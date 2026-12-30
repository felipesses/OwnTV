import type { LiveChannel, SeriesItem, VodMovie } from '../../types/iptv';

const MOVIE_EXT_RE = /\.(mp4|mkv|avi|mov|m4v|webm)(\?.*)?$/i;
const SERIES_NAME_RE = /\bS\d{1,2}\s*E\d{1,3}\b|\bT\d{1,2}\s*E\d{1,3}\b|\b\d{1,2}x\d{1,3}\b/i;

function extractAttr(extinfLine: string, attrName: string): string {
  const re = new RegExp(`${attrName}="([^"]*)"`, 'i');
  const m = extinfLine.match(re);
  return m ? m[1].trim() : '';
}

export interface ParsedM3uCatalog {
  live: LiveChannel[];
  movies: VodMovie[];
  series: SeriesItem[];
  detectedEpgUrl: string;
}

export function parseM3uText(content: string, sourceId: string): ParsedM3uCatalog {
  const lines = content.split(/\r?\n/);
  const live: LiveChannel[] = [];
  const movies: VodMovie[] = [];
  const seriesMap = new Map<string, SeriesItem>();
  let detectedEpgUrl = '';

  let pendingMeta: {
    title: string;
    logo: string;
    tvgId: string;
    tvgName: string;
    group: string;
    catchup: boolean;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    if (raw.startsWith('#EXTM3U')) {
      detectedEpgUrl =
        extractAttr(raw, 'url-tvg') ||
        extractAttr(raw, 'x-tvg-url') ||
        extractAttr(raw, 'tvg-url') ||
        detectedEpgUrl;
      continue;
    }

    if (raw.startsWith('#EXTINF:')) {
      const commaIdx = raw.lastIndexOf(',');
      const title = commaIdx >= 0 ? raw.slice(commaIdx + 1).trim() : 'Canal sem nome';
      const logo = extractAttr(raw, 'tvg-logo');
      const tvgId = extractAttr(raw, 'tvg-id');
      const tvgName = extractAttr(raw, 'tvg-name') || title;
      const group = extractAttr(raw, 'group-title') || 'Geral';
      const catchup = Boolean(extractAttr(raw, 'catchup') || extractAttr(raw, 'catchup-days'));
      pendingMeta = { title: title || tvgName || 'Sem título', logo, tvgId, tvgName, group, catchup };
      continue;
    }

    if (raw.startsWith('#')) {
      continue;
    }

    if (!pendingMeta) {
      pendingMeta = {
        title: `Stream ${live.length + movies.length + 1}`,
        logo: '',
        tvgId: '',
        tvgName: '',
        group: 'Geral',
        catchup: false,
      };
    }

    const url = raw;
    const meta = pendingMeta;
    pendingMeta = null;

    const lowerGroup = meta.group.toLowerCase();
    const isMovie =
      MOVIE_EXT_RE.test(url) ||
      url.includes('/movie/') ||
      lowerGroup.includes('filme') ||
      lowerGroup.includes('vod') ||
      lowerGroup.includes('cinema');

    const isSeries =
      url.includes('/series/') ||
      SERIES_NAME_RE.test(meta.title) ||
      lowerGroup.includes('série') ||
      lowerGroup.includes('serie');

    if (isSeries) {
      const baseTitle = meta.title.replace(SERIES_NAME_RE, '').replace(/[-–:|]+$/, '').trim() || meta.title;
      const sKey = `${sourceId}:m3u:series:${baseTitle.toLowerCase()}`;
      if (!seriesMap.has(sKey)) {
        seriesMap.set(sKey, {
          key: sKey,
          sourceId,
          seriesId: url,
          name: baseTitle,
          category: meta.group,
          poster: meta.logo,
        });
      }
      // Also expose episode directly in movies list for direct M3U playback
      movies.push({
        key: `${sourceId}:m3u:ep:${movies.length}`,
        sourceId,
        streamId: String(movies.length),
        name: meta.title,
        category: meta.group,
        poster: meta.logo,
        streamUrl: url,
      });
    } else if (isMovie) {
      movies.push({
        key: `${sourceId}:m3u:vod:${movies.length}`,
        sourceId,
        streamId: String(movies.length),
        name: meta.title,
        category: meta.group,
        poster: meta.logo,
        streamUrl: url,
      });
    } else {
      live.push({
        key: `${sourceId}:m3u:live:${live.length}`,
        sourceId,
        streamId: String(live.length),
        name: meta.title,
        category: meta.group,
        logo: meta.logo,
        tvgId: meta.tvgId,
        tvgName: meta.tvgName,
        streamUrl: url,
        catchup: meta.catchup,
      });
    }
  }

  return {
    live,
    movies,
    series: Array.from(seriesMap.values()),
    detectedEpgUrl,
  };
}

export async function fetchM3uFromUrl(url: string, sourceId: string): Promise<ParsedM3uCatalog> {
  const proxied = `/api/proxy?url=${encodeURIComponent(url.trim())}`;
  const resp = await fetch(proxied);
  if (!resp.ok) {
    let reason = `HTTP ${resp.status}`;
    try {
      const errJson = await resp.json();
      if (errJson?.error) reason = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(`Não foi possível baixar a lista M3U (${reason}).`);
  }
  const text = await resp.text();
  if (!text.trim()) {
    throw new Error('A lista M3U retornou vazia.');
  }
  return parseM3uText(text, sourceId);
}
