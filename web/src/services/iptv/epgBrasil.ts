import type { EpgChannel, EpgDataset, EpgProgramme, LiveChannel } from '../../types/iptv';

// Tabela de equivalências espelhada do EPG-Scrapper-BR para maximizar auto-match de listas BR
const EQUIVALENCIAS: Record<string, string> = {
  AGROMAIS: 'AGRO',
  GLOBOSAT: 'GLOBOSAT',
  AMCBRASIL: 'AMC',
  DISCOVERY: 'DISCOVERYCHANNEL',
  DISCOVERYSCIENE: 'DISCOVERYSCIENCE',
  DUMDUM: 'ZOOMOO',
  ZOOMOOKIDS: 'ZOOMOO',
  ESPN1: 'ESPN',
  ESPNBRASIL: 'ESPN',
  FILMARTS: 'FILMARTES',
  FOXNEWSCHANNEL: 'FOXNEWS',
  FOODNETWORKHDBRASIL: 'FOODNETWORK',
  CARTOONNETWORKBRAZIL: 'CARTOONNETWORK',
  H2: 'HISTORY2',
  INVESTIGACAODISCOVERY: 'DISCOVERYINVESTIGACAO',
  ID: 'DISCOVERYINVESTIGACAO',
  JPNEWS: 'JOVEMPANNEWS',
  LIFETIMEBRAZIL: 'LIFETIME',
  MAXPRIMEE: 'MAXPRIME',
  MUSICBOXBRAZIL: 'MUSICBOXBRASIL',
  PARAMOUNTNETWORK: 'PARAMOUNTCHANNEL',
  PREMIEREHD2: 'PREMIERE2',
  PREMIEREHD4: 'PREMIERE4',
  PREMIEREHD5: 'PREMIERE5',
  PREMIEREFC: 'PREMIERE',
  PREMIERECLUBES: 'PREMIERE',
  PREMIERE1: 'PREMIERE',
  PRIMEBOXBRASIL: 'PRIMEBOXBRAZIL',
  SICTV: 'SIC',
  SYFY: 'USA',
  USABR: 'USA',
  USAHD: 'USA',
  USANETWORK: 'USA',
  TRACEBRAZUCA: 'TRACEBRASIL',
  UNIVERSAL: 'UNIVERSALTV',
  UNIVERSALCHANNEL: 'UNIVERSALTV',
  WARNERCHANNEL: 'WARNER',
  WARNERBROSTV: 'WARNER',
  EENTERTAINMENTTELEVISION: 'E',
  HISTORYCHANNEL: 'HISTORY',
  DISCOVERYHDTHEATER: 'DISCOVERYTHEATER',
  TCMTURNERCLASSIC: 'TCM',
  TRAVELBOXBRAZIL: 'TRAVELBOXBRASIL',
  VIVA: 'GLOBOPLAYNOVELAS',
  CANALVIVA: 'GLOBOPLAYNOVELAS',
  SONY: 'SONYCHANNEL',
  PREMIERE5BRAZIL: 'PREMIERE5',
};

export function normalizeChannelName(raw: string): string {
  if (!raw) return '';
  let n = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  // Remove prefixos comuns de listas BR como "BR | ", "[BR]", "BRA:", "PT|"
  n = n.replace(/^(BR|BRA|BRASIL|PT)\s*[:|\-\]]\s*/i, '');
  // Remove sufixos de qualidade/codec
  n = n.replace(/\s*\[?(BR|PT|FHD|HD|4K|UHD|SD|HEVC|H265|H\.265|H264|60FPS|BACKUP|ALT|LEG|DUB)\]?\s*$/g, '');
  n = n.replace(/\.BR$/g, '');
  n = n.replace(/[^A-Z0-9]/g, '');
  return EQUIVALENCIAS[n] || n;
}

export function parseXmltvTimestamp(raw: string): number {
  // Ex: "20261230220000 -0300" ou "20261230220000"
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-]\d{4}))?/);
  if (!m) return 0;
  const [, yr, mo, dy, hr, mi, sc, tz] = m;
  const tzIso = tz ? `${tz.slice(0, 3)}:${tz.slice(3)}` : '-03:00';
  return Date.parse(`${yr}-${mo}-${dy}T${hr}:${mi}:${sc}${tzIso}`);
}

export function parseXmltvDocument(xmlText: string, sourceLabel: string): EpgDataset {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const channels: EpgChannel[] = [];
  const channelNodes = doc.getElementsByTagName('channel');
  for (let i = 0; i < channelNodes.length; i++) {
    const node = channelNodes[i];
    const id = node.getAttribute('id')?.trim() || '';
    if (!id) continue;
    const dnNodes = node.getElementsByTagName('display-name');
    const displayNames: string[] = [];
    for (let j = 0; j < dnNodes.length; j++) {
      const txt = dnNodes[j].textContent?.trim();
      if (txt && !displayNames.includes(txt)) displayNames.push(txt);
    }
    if (displayNames.length === 0) displayNames.push(id);
    const iconEl = node.getElementsByTagName('icon')[0];
    const logo = iconEl?.getAttribute('src')?.trim() || undefined;
    channels.push({ id, displayNames, logo });
  }

  // Guarda janela relevante: 6 horas atrás até 48 horas à frente para manter o IndexedDB ultrarrápido
  const now = Date.now();
  const windowStart = now - 6 * 3600_000;
  const windowEnd = now + 48 * 3600_000;

  const programmesByChannel: Record<string, EpgProgramme[]> = {};
  const progNodes = doc.getElementsByTagName('programme');
  for (let i = 0; i < progNodes.length; i++) {
    const node = progNodes[i];
    const channelId = node.getAttribute('channel')?.trim() || '';
    if (!channelId) continue;
    const start = parseXmltvTimestamp(node.getAttribute('start') || '');
    const stop = parseXmltvTimestamp(node.getAttribute('stop') || '');
    if (!start || !stop || stop < windowStart || start > windowEnd) continue;

    const title = node.getElementsByTagName('title')[0]?.textContent?.trim() || 'Sem título';
    const subTitle = node.getElementsByTagName('sub-title')[0]?.textContent?.trim() || undefined;
    const desc = node.getElementsByTagName('desc')[0]?.textContent?.trim() || undefined;
    const category = node.getElementsByTagName('category')[0]?.textContent?.trim() || undefined;
    const ratingEl = node.getElementsByTagName('rating')[0];
    const rating = ratingEl?.getElementsByTagName('value')[0]?.textContent?.trim() || undefined;

    if (!programmesByChannel[channelId]) {
      programmesByChannel[channelId] = [];
    }
    programmesByChannel[channelId].push({
      channelId,
      start,
      stop,
      title,
      subTitle,
      desc,
      category,
      rating,
    });
  }

  for (const list of Object.values(programmesByChannel)) {
    list.sort((a, b) => a.start - b.start);
  }

  return {
    updatedAt: Date.now(),
    sourceLabel,
    channels,
    programmesByChannel,
  };
}

async function gunzipResponse(resp: Response): Promise<string> {
  if (typeof DecompressionStream !== 'undefined' && resp.body) {
    const ds = new DecompressionStream('gzip');
    const decompressed = resp.body.pipeThrough(ds);
    return await new Response(decompressed).text();
  }
  // Fallback para navegadores antigos: usa endpoint XML descomprimido no servidor
  const xmlResp = await fetch('/api/epg/br.xml');
  if (!xmlResp.ok) throw new Error('Falha ao baixar EPG Brasil XML.');
  return await xmlResp.text();
}

export async function fetchBrasilEpgDataset(): Promise<EpgDataset> {
  const resp = await fetch('/api/epg/br.xml.gz');
  if (!resp.ok) {
    throw new Error(`Não foi possível carregar o Guia EPG Brasil (HTTP ${resp.status}).`);
  }
  const xmlText = await gunzipResponse(resp);
  return parseXmltvDocument(xmlText, 'EPG Brasil Integrado (5 dias)');
}

export async function fetchCustomEpgDataset(url: string, label: string): Promise<EpgDataset> {
  const resp = await fetch(`/api/proxy?url=${encodeURIComponent(url.trim())}`);
  if (!resp.ok) {
    throw new Error(`Falha ao baixar EPG personalizado (HTTP ${resp.status}).`);
  }
  const isGz = url.toLowerCase().endsWith('.gz') || (resp.headers.get('content-type') || '').includes('gzip');
  const xmlText = isGz ? await gunzipResponse(resp) : await resp.text();
  return parseXmltvDocument(xmlText, label || 'EPG Personalizado');
}

export interface EpgIndex {
  byExactId: Map<string, string>;
  byNormalized: Map<string, string>;
}

export function buildEpgIndex(dataset: EpgDataset): EpgIndex {
  const byExactId = new Map<string, string>();
  const byNormalized = new Map<string, string>();

  for (const ch of dataset.channels) {
    if (!dataset.programmesByChannel[ch.id]?.length) continue;
    byExactId.set(ch.id.toLowerCase(), ch.id);
    const normId = normalizeChannelName(ch.id);
    if (normId && !byNormalized.has(normId)) byNormalized.set(normId, ch.id);
    for (const dn of ch.displayNames) {
      const normDn = normalizeChannelName(dn);
      if (normDn && !byNormalized.has(normDn)) byNormalized.set(normDn, ch.id);
    }
  }
  return { byExactId, byNormalized };
}

export function resolveChannelEpgId(
  channel: LiveChannel,
  index: EpgIndex,
  manualOverrides: Record<string, string>
): string | null {
  if (manualOverrides[channel.key]) return manualOverrides[channel.key];
  if (channel.tvgId) {
    const exact = index.byExactId.get(channel.tvgId.toLowerCase());
    if (exact) return exact;
    const normTvg = normalizeChannelName(channel.tvgId);
    if (normTvg && index.byNormalized.has(normTvg)) return index.byNormalized.get(normTvg)!;
  }
  const normName = normalizeChannelName(channel.name);
  if (normName && index.byNormalized.has(normName)) {
    return index.byNormalized.get(normName)!;
  }
  if (channel.tvgName) {
    const normTvgName = normalizeChannelName(channel.tvgName);
    if (normTvgName && index.byNormalized.has(normTvgName)) {
      return index.byNormalized.get(normTvgName)!;
    }
  }
  return null;
}

export function getNowAndNext(
  dataset: EpgDataset | null,
  epgChannelId: string | null,
  nowMs = Date.now()
): { now?: EpgProgramme; next?: EpgProgramme } {
  if (!dataset || !epgChannelId) return {};
  const list = dataset.programmesByChannel[epgChannelId];
  if (!list || list.length === 0) return {};

  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p.start <= nowMs && p.stop > nowMs) {
      return { now: p, next: list[i + 1] };
    }
    if (p.start > nowMs) {
      return { next: p };
    }
  }
  return {};
}
