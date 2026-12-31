import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';

const MAX_BODY = 2 * 1024 * 1024;
const types = new Set(['movie', 'series']);
const str = (v, n = 500) => typeof v === 'string' ? v.slice(0, n) : '';
const list = (v) => Array.isArray(v) ? v : [];
const publicV4 = (ip) => {
  if (!net.isIPv4(ip)) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 && !(a===100 && b>=64 && b<=127) &&
    !(a===169 && b===254) && !(a===172 && b>=16 && b<=31) && !(a===192 && (b===168 || b===0 || (b===88 && c===99))) &&
    !(a===198 && (b===18 || b===19 || (b===51 && c===100))) && !(a===203 && b===0 && c===113);
};
export function externalUrl(raw, httpsOnly = true) {
  if (typeof raw !== 'string' || raw.length > 4096) throw Error('URL inválida.');
  const u = new URL(raw);
  if (!(httpsOnly ? u.protocol === 'https:' : ['https:','http:'].includes(u.protocol)) || u.username || u.password || u.hash ||
      u.port || /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid)\.?$/i.test(u.hostname) || !u.hostname.includes('.') || net.isIP(u.hostname.replace(/^\[|\]$/g,'')) && !publicV4(u.hostname)) throw Error('URL não permitida.');
  return u;
}
export function manifestUrl(raw) {
  const u = externalUrl(raw);
  if (!u.pathname.endsWith('/manifest.json') || u.search || /%(?:2f|5c|00)/i.test(u.pathname)) throw Error('Informe um manifest.json HTTPS válido, sem parâmetros de consulta.');
  return u;
}
export function addonResourceUrl(raw, resource, type, id, extra = {}) {
  const u = manifestUrl(raw);
  if (resource === 'manifest') return u;
  if (!['catalog','meta','stream'].includes(resource) || !types.has(type) || typeof id !== 'string' || !id || id.length > 300 || /[\/\\\x00-\x1f]/.test(id)) throw Error('Recurso inválido.');
  const extras = [];
  if (resource === 'catalog') {
    if (typeof extra.search === 'string' && extra.search.trim()) extras.push('search=' + encodeURIComponent(extra.search.trim().slice(0,150)));
    if (Number.isInteger(extra.skip) && extra.skip >= 0 && extra.skip <= 10000) extras.push('skip=' + extra.skip);
    if (typeof extra.genre === 'string' && extra.genre) extras.push('genre=' + encodeURIComponent(extra.genre.slice(0,100)));
  }
  u.pathname = u.pathname.slice(0,-'manifest.json'.length) + resource + '/' + encodeURIComponent(type) + '/' + encodeURIComponent(id) + (extras.length ? '/' + extras.join('&') : '') + '.json';
  return u;
}
export async function resolvePublic4(u, lookup = dns.lookup) {
  const records = await lookup(u.hostname, { all: true, verbatim: true });
  const v4 = records.filter(r => r.family === 4);
  if (!v4.length || v4.some(r => !publicV4(r.address))) throw Error('Destino não público.');
  return v4[0].address;
}
// Pin the validated IPv4 address to the TLS request, preventing a second DNS lookup.
export async function fetchAddonJson(url, deadline = Date.now()+12000, hops = 0) {
  const u = externalUrl(url.toString());
  const remaining = deadline-Date.now();
  if (remaining <= 0 || hops > 3) throw Error('Tempo ou limite de redirecionamento excedido.');
  let dnsTimer;
  const ip = await Promise.race([resolvePublic4(u),new Promise((_,reject)=>{dnsTimer=setTimeout(()=>reject(Error('Tempo excedido.')),remaining)})]).finally(()=>clearTimeout(dnsTimer));
  const result = await new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>request.destroy(Error('Tempo excedido.')),Math.max(1,deadline-Date.now()));
    const request = https.request(u, { method:'GET', agent:false, family:4, lookup:(_h, options, cb)=>options?.all ? cb(null,[{address:ip,family:4}]) : cb(null,ip,4),
      headers:{Accept:'application/json','Accept-Encoding':'identity','User-Agent':'NexusTV-Addon/1.0'} }, response=>{
      const done = () => clearTimeout(timer);
      if ([301,302,303,307,308].includes(response.statusCode)) { response.destroy(); done(); return resolve({redirect:response.headers.location}); }
      if (response.statusCode !== 200 || response.headers['content-encoding'] && response.headers['content-encoding']!=='identity') { response.destroy(); done(); return reject(Error('Resposta inválida do add-on.')); }
      let size=0; const chunks=[];
      response.on('data',chunk=>{size+=chunk.length;if(size>MAX_BODY) request.destroy(Error('Resposta excede o limite.'));else chunks.push(chunk);});
      response.on('error',err=>{done();reject(err);});
      response.on('end',()=>{done();try {resolve({data:JSON.parse(Buffer.concat(chunks).toString('utf8'))});} catch {reject(Error('JSON inválido.'));}});
    });
    request.on('error',err=>{clearTimeout(timer);reject(err);}); request.end();
  });
  if ('redirect' in result) {
    const next = validateAddonRedirect(u,result.redirect);
    return fetchAddonJson(next,deadline,hops+1);
  }
  return result.data;
}
function safeImage(raw) { try {const u=externalUrl(raw);return u.toString();} catch { return ''; } }
function meta(v) {
  if (!v || !types.has(v.type) || !str(v.id,300) || !str(v.name)) return null;
  return {id:str(v.id,300),type:v.type,name:str(v.name),description:str(v.description,2000),poster:safeImage(v.poster),releaseInfo:str(v.releaseInfo,100),
    videos:list(v.videos).slice(0,1000).filter(e=>e&&str(e.id,300)).map(e=>({id:str(e.id,300),title:str(e.title)||str(e.name)||'Episódio',season:Number.isInteger(e.season)?e.season:undefined,episode:Number.isInteger(e.episode)?e.episode:undefined}))};
}
export function validateAddonRedirect(source, location) {
  const next = externalUrl(new URL(location,source).toString());
  if (next.origin!==source.origin) throw Error('Redirecionamento externo não permitido.');
  return next;
}
export function sanitizeAddonResponse(resource, raw) {
  if (!raw || typeof raw !== 'object') throw Error('Resposta inválida do add-on.');
  if (resource==='manifest') {
    const supported=list(raw.resources).map(r=>typeof r==='string'?r:r?.name);
    if (!str(raw.id)||!str(raw.name)||!supported.includes('catalog')||!supported.includes('stream')) throw Error('Manifesto não oferece catálogo e reprodução.');
    const catalogs=list(raw.catalogs).filter(c=>c&&types.has(c.type)&&str(c.id,300)).slice(0,30).map(c=>({id:str(c.id,300),name:str(c.name)||str(c.id),type:c.type,extra:list(c.extra).filter(e=>e&&['search','skip','genre'].includes(e.name)).map(e=>({name:e.name,isRequired:e.isRequired===true,options:list(e.options).filter(o=>typeof o==='string').slice(0,100)})),unsupportedRequired:list(c.extra).some(e=>e?.isRequired===true&&!['search','skip','genre'].includes(e.name))}));
    if(!catalogs.length) throw Error('Nenhum catálogo de filmes ou séries compatível.');
    return {id:str(raw.id),name:str(raw.name),version:str(raw.version,50),description:str(raw.description,2000),catalogs,meta:supported.includes('meta'),configurationRequired:raw.behaviorHints?.configurationRequired===true};
  }
  if(resource==='catalog') return {metas:list(raw.metas).slice(0,200).map(meta).filter(Boolean)};
  if(resource==='meta') return {meta:meta(raw.meta)};
  if(resource==='stream') return {streams:list(raw.streams).slice(0,50).filter(s=>s&&typeof s.url==='string'&&!s.infoHash&&!s.ytId&&!s.externalUrl&&!s.nzbUrl&&!s.behaviorHints?.proxyHeaders&&!s.behaviorHints?.notWebReady).flatMap(s=>{try{const parsed=externalUrl(s.url,false);if(parsed.pathname.toLowerCase().endsWith(".torrent"))return [];const url=parsed.toString();return [{url,title:str(s.title)||str(s.name)||'Reprodução direta'}]}catch{return []}})};
  throw Error('Recurso inválido.');
}
