import compression from 'compression';
import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { assertSafeExternalUrl, rewriteHlsManifest } from './lib/ssrf.mjs';
import { addonResourceUrl, fetchAddonJson, sanitizeAddonResponse } from './lib/addons.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');

const GITHUB_REPO = 'felipesses/OwnTV';
const APK_TV_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/NexusTV.apk`;
const APK_MOBILE_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/NexusTV-Mobile.apk`;

const EPG_PRIMARY_GZ_URL = `https://github.com/${GITHUB_REPO}/releases/download/epg-latest/epg-br.xml.gz`;
const EPG_FALLBACK_XML_URL = 'https://raw.githubusercontent.com/marcoshimselfxd/EPG-Scrapper-BR/main/epg.xml';
const EPG_CACHE_PATH = '/tmp/nexustv-epg-br.xml.gz';
const EPG_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas

const DEFAULT_IPTV_UA = 'VLC/3.0.20 LibVLC/3.0.20';
const MAX_REDIRECTS = 10;

const app = express();
app.disable('x-powered-by');

// Cabeçalhos CORS amplos para todas as rotas /api/*
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

// Compress JSON, HTML, JS, CSS, XML — skip binary video streams (/api/stream)
app.use(
  compression({
    filter: (req, res) => {
      if (req.path.startsWith('/api/stream') || req.path.endsWith('.gz')) {
        return false;
      }
      return compression.filter(req, res);
    },
  })
);

async function safeFetchWithRedirects(targetUrl, options = {}, maxRedirects = MAX_REDIRECTS) {
  let currentUrl = targetUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await assertSafeExternalUrl(currentUrl);
    const resp = await fetch(validated.toString(), {
      ...options,
      redirect: 'manual',
    });
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const loc = resp.headers.get('location');
      if (!loc) return { resp, finalUrl: validated.toString() };
      // Drain redirect body so sockets don't leak
      try {
        await resp.body?.cancel();
      } catch {
        // ignore
      }
      currentUrl = new URL(loc, validated).toString();
      continue;
    }
    return { resp, finalUrl: validated.toString() };
  }
  throw new Error('Limite de redirecionamentos excedido.');
}

// Add-ons never use the unrestricted generic stream proxy. JSON requests are bounded,
// same-origin, and pass only protocol-specific paths to a pinned HTTPS connection.
let addonInFlight = 0;
const addonRequests = new Map();
app.post('/api/addons', (req,res,next)=>express.json({limit:'8kb'})(req,res,err=>{
  if(err){res.removeHeader('Access-Control-Allow-Origin');return res.status(400).json({error:'Solicitação inválida.'});}
  next();
}), async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  res.removeHeader('Access-Control-Allow-Origin');
  const origin=req.headers.origin;
  if(req.headers['sec-fetch-site']==='cross-site' || (origin && ![`https://${req.headers.host}`,`http://${req.headers.host}`].includes(origin))) return res.status(403).json({error:'Origem não permitida.'});
  const now=Date.now();
  for(const [key,value] of addonRequests) if(now-value.start>60000) addonRequests.delete(key);
  const ip=req.ip || 'unknown'; const rate=addonRequests.get(ip)||{start:now,count:0};
  if(rate.count>=60 || addonInFlight>=12 || addonRequests.size>=1000&&!addonRequests.has(ip)) return res.status(429).json({error:'Muitas solicitações. Tente novamente.'});
  rate.count++; addonRequests.set(ip,rate); addonInFlight++;
  try {
    const b=req.body||{};
    const url=addonResourceUrl(b.manifestUrl,b.resource,b.type,b.id,b.extra||{});
    const data=await fetchAddonJson(url);
    res.json(sanitizeAddonResponse(b.resource,data));
  } catch {
    res.status(502).json({error:'Não foi possível consultar o add-on. Confira a URL e a configuração.'});
  } finally {addonInFlight--;}
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'NexusTV',
    locale: 'pt-BR',
    downloads: {
      tvApk: APK_TV_URL,
      mobileApk: APK_MOBILE_URL,
    },
  });
});

// Shortcuts amigáveis para TV / Downloader e Celular Android
app.get('/download/tv.apk', (_req, res) => {
  res.redirect(302, APK_TV_URL);
});

app.get('/download/mobile.apk', (_req, res) => {
  res.redirect(302, APK_MOBILE_URL);
});

// Endpoint integrado do Guia EPG Brasil (compactado em GZIP com fallback automático)
async function getOrRefreshBrasilEpgGz() {
  try {
    const st = await fsp.stat(EPG_CACHE_PATH);
    if (st.size > 10_000 && Date.now() - st.mtimeMs < EPG_CACHE_TTL_MS) {
      return await fsp.readFile(EPG_CACHE_PATH);
    }
  } catch {
    // Cache miss
  }

  // 1) Tenta buscar o epg-br.xml.gz otimizado da nossa release epg-latest
  try {
    const primaryResp = await fetch(EPG_PRIMARY_GZ_URL, {
      headers: { 'User-Agent': 'NexusTV-CloudRun-EPG/1.0' },
      signal: AbortSignal.timeout(25_000),
    });
    if (primaryResp.ok) {
      const buf = Buffer.from(await primaryResp.arrayBuffer());
      if (buf.length > 10_000 && buf[0] === 0x1f && buf[1] === 0x8b) {
        await fsp.writeFile(EPG_CACHE_PATH, buf).catch(() => {});
        return buf;
      }
    }
  } catch {
    // Fallback para o repositório upstream EPG-Scrapper-BR
  }

  // 2) Fallback: baixa o XML direto do EPG-Scrapper-BR e compacta em GZIP on-the-fly
  const fallbackResp = await fetch(EPG_FALLBACK_XML_URL, {
    headers: { 'User-Agent': 'NexusTV-CloudRun-EPG/1.0' },
    signal: AbortSignal.timeout(35_000),
  });
  if (!fallbackResp.ok) {
    throw new Error(`Falha ao obter EPG Brasil upstream (HTTP ${fallbackResp.status})`);
  }
  const rawBuf = Buffer.from(await fallbackResp.arrayBuffer());
  const gzBuf = zlib.gzipSync(rawBuf, { level: 6 });
  await fsp.writeFile(EPG_CACHE_PATH, gzBuf).catch(() => {});
  return gzBuf;
}

app.get('/api/epg/br.xml.gz', async (_req, res) => {
  try {
    const gzBuf = await getOrRefreshBrasilEpgGz();
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(gzBuf);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Erro ao carregar EPG Brasil.' });
  }
});

app.get('/api/epg/br.xml', async (_req, res) => {
  try {
    const gzBuf = await getOrRefreshBrasilEpgGz();
    const xmlBuf = zlib.gunzipSync(gzBuf);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(xmlBuf);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Erro ao descompactar EPG Brasil.' });
  }
});

// Proxy stateless para APIs Xtream Codes (player_api.php), listas M3U/M3U8 e feeds XMLTV
app.get('/api/proxy', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).json({ error: 'Parâmetro url é obrigatório.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  req.on('close', () => controller.abort());

  try {
    const customUa = typeof req.headers['x-iptv-ua'] === 'string' ? req.headers['x-iptv-ua'] : DEFAULT_IPTV_UA;
    const headers = {
      'User-Agent': customUa,
      Accept: '*/*',
    };
    if (typeof req.headers['x-iptv-referer'] === 'string' && req.headers['x-iptv-referer']) {
      headers.Referer = req.headers['x-iptv-referer'];
    }

    const { resp } = await safeFetchWithRedirects(rawUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    res.status(resp.status);
    const ct = resp.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);

    if (!resp.body) {
      return res.end();
    }
    Readable.fromWeb(resp.body).pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      const msg = err instanceof Error ? err.message : 'Falha ao conectar na fonte IPTV.';
      const status = msg.includes('bloquead') || msg.includes('inválida') ? 403 : 502;
      res.status(status).json({ error: msg });
    }
  } finally {
    clearTimeout(timeout);
  }
});

// Proxy stateless de streaming de mídia (HLS .m3u8 com reescrita de segmentos, MPEG-TS .ts e VOD MP4/MKV com Range)
async function handleStreamProxy(req, res) {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).json({ error: 'Parâmetro url é obrigatório.' });
  }

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const customUa =
      (typeof req.query.ua === 'string' && req.query.ua) ||
      (typeof req.headers['x-iptv-ua'] === 'string' && req.headers['x-iptv-ua']) ||
      DEFAULT_IPTV_UA;
    const headers = {
      'User-Agent': customUa,
      Accept: '*/*',
    };
    if (req.headers.range) {
      headers.Range = req.headers.range;
    }
    const customReferer =
      (typeof req.query.referer === 'string' && req.query.referer) ||
      (typeof req.headers['x-iptv-referer'] === 'string' && req.headers['x-iptv-referer']);
    if (customReferer) {
      headers.Referer = customReferer;
    }

    const { resp, finalUrl } = await safeFetchWithRedirects(rawUrl, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      signal: controller.signal,
    });

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const urlPath = new URL(finalUrl).pathname.toLowerCase();
    const isDefinitelyBinaryMedia =
      contentType.startsWith('video/') ||
      contentType.startsWith('audio/') ||
      urlPath.endsWith('.ts') ||
      urlPath.endsWith('.m4s') ||
      urlPath.endsWith('.mp4') ||
      urlPath.endsWith('.mkv');
    const looksLikeHls =
      !isDefinitelyBinaryMedia &&
      (urlPath.endsWith('.m3u8') ||
        urlPath.endsWith('.m3u') ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegurl'));

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);

    if (req.method === 'HEAD') {
      res.status(resp.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const v = resp.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      return res.end();
    }

    if (looksLikeHls && resp.ok) {
      const text = await resp.text();
      if (text.trimStart().startsWith('#EXTM3U')) {
        const rewritten = rewriteHlsManifest(text, finalUrl);
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        return res.send(rewritten);
      }
      res.status(resp.status);
      if (contentType) res.setHeader('Content-Type', contentType);
      return res.send(text);
    }

    res.status(resp.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = resp.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!resp.headers.get('content-type') && urlPath.endsWith('.ts')) {
      res.setHeader('Content-Type', 'video/mp2t');
    }

    if (!resp.body) {
      return res.end();
    }

    res.flushHeaders?.();
    const nodeStream = Readable.fromWeb(resp.body, { highWaterMark: 256 * 1024 });
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      const msg = err instanceof Error ? err.message : 'Erro ao abrir stream.';
      const status = msg.includes('bloquead') || msg.includes('inválida') ? 403 : 502;
      res.status(status).json({ error: msg });
    }
  }
}

app.get('/api/stream', handleStreamProxy);
app.head('/api/stream', handleStreamProxy);

// Assets estáticos do PWA (Vite dist/)
if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      setHeaders: (res, filePath) => {
        if (
          filePath.endsWith('sw.js') ||
          filePath.endsWith('manifest.webmanifest') ||
          filePath.endsWith('index.html')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json');
        }
      },
    })
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/download/')) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`NexusTV PWA & Proxy ativo em http://localhost:${port}`);
});
