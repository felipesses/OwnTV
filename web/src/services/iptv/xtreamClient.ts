import type { LiveChannel, PlaylistSource, SeriesEpisode, SeriesItem, VodMovie } from '../../types/iptv';

function normalizeServerBase(raw: string): string {
  let clean = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  return clean;
}

async function fetchXtreamJson<T>(url: string): Promise<T> {
  const resp = await fetch(`/api/proxy?url=${encodeURIComponent(url)}`);
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const err = await resp.json();
      if (err?.error) detail = err.error;
    } catch {
      // ignore
    }
    throw new Error(`Falha ao comunicar com o servidor Xtream (${detail}).`);
  }
  return (await resp.json()) as T;
}

function buildApiUrl(base: string, username: string, password: string, action?: string, extra = ''): string {
  const u = encodeURIComponent(username.trim());
  const p = encodeURIComponent(password.trim());
  const act = action ? `&action=${encodeURIComponent(action)}` : '';
  return `${base}/player_api.php?username=${u}&password=${p}${act}${extra}`;
}

export interface XtreamAuthInfo {
  status: string;
  expDate?: string;
  activeCons?: string;
  maxConnections?: string;
  epgUrl: string;
}

export async function verifyXtreamCredentials(
  serverUrl: string,
  username: string,
  password: string
): Promise<XtreamAuthInfo> {
  const base = normalizeServerBase(serverUrl);
  const data = await fetchXtreamJson<{
    user_info?: {
      auth?: number;
      status?: string;
      exp_date?: string;
      active_cons?: string;
      max_connections?: string;
    };
  }>(buildApiUrl(base, username, password));

  if (!data?.user_info || Number(data.user_info.auth) === 0) {
    throw new Error('Usuário ou senha Xtream inválidos.');
  }
  return {
    status: data.user_info.status || 'Active',
    expDate: data.user_info.exp_date,
    activeCons: data.user_info.active_cons,
    maxConnections: data.user_info.max_connections,
    epgUrl: `${base}/xmltv.php?username=${encodeURIComponent(username.trim())}&password=${encodeURIComponent(password.trim())}`,
  };
}

export async function syncXtreamCatalog(source: PlaylistSource): Promise<{
  live: LiveChannel[];
  movies: VodMovie[];
  series: SeriesItem[];
}> {
  const base = normalizeServerBase(source.serverUrl);
  const { username, password } = source;

  await verifyXtreamCredentials(base, username, password);

  const [liveCats, liveStreams, vodCats, vodStreams, seriesCats, seriesList] = await Promise.all([
    fetchXtreamJson<Array<{ category_id: string; category_name: string }>>(
      buildApiUrl(base, username, password, 'get_live_categories')
    ).catch(() => []),
    fetchXtreamJson<
      Array<{
        stream_id: number | string;
        name: string;
        category_id?: string;
        stream_icon?: string;
        epg_channel_id?: string;
        tv_archive?: number;
      }>
    >(buildApiUrl(base, username, password, 'get_live_streams')).catch(() => []),
    fetchXtreamJson<Array<{ category_id: string; category_name: string }>>(
      buildApiUrl(base, username, password, 'get_vod_categories')
    ).catch(() => []),
    fetchXtreamJson<
      Array<{
        stream_id: number | string;
        name: string;
        category_id?: string;
        stream_icon?: string;
        container_extension?: string;
        rating?: string | number;
      }>
    >(buildApiUrl(base, username, password, 'get_vod_streams')).catch(() => []),
    fetchXtreamJson<Array<{ category_id: string; category_name: string }>>(
      buildApiUrl(base, username, password, 'get_series_categories')
    ).catch(() => []),
    fetchXtreamJson<
      Array<{
        series_id: number | string;
        name: string;
        category_id?: string;
        cover?: string;
        rating?: string | number;
        plot?: string;
        releaseDate?: string;
      }>
    >(buildApiUrl(base, username, password, 'get_series')).catch(() => []),
  ]);

  const liveCatMap = new Map(liveCats.map((c) => [String(c.category_id), c.category_name]));
  const vodCatMap = new Map(vodCats.map((c) => [String(c.category_id), c.category_name]));
  const seriesCatMap = new Map(seriesCats.map((c) => [String(c.category_id), c.category_name]));

  const encU = encodeURIComponent(username.trim());
  const encP = encodeURIComponent(password.trim());

  const live: LiveChannel[] = (Array.isArray(liveStreams) ? liveStreams : []).map((ch) => {
    const sid = String(ch.stream_id);
    return {
      key: `${source.id}:live:${sid}`,
      sourceId: source.id,
      streamId: sid,
      name: ch.name || `Canal ${sid}`,
      category: liveCatMap.get(String(ch.category_id || '')) || 'TV Ao Vivo',
      logo: ch.stream_icon || '',
      tvgId: ch.epg_channel_id || '',
      tvgName: ch.name || '',
      streamUrl: `${base}/live/${encU}/${encP}/${sid}.m3u8`,
      fallbackUrl: `${base}/live/${encU}/${encP}/${sid}.ts`,
      catchup: Number(ch.tv_archive) === 1,
    };
  });

  const movies: VodMovie[] = (Array.isArray(vodStreams) ? vodStreams : []).map((m) => {
    const sid = String(m.stream_id);
    const ext = (m.container_extension || 'mp4').replace(/^\./, '');
    return {
      key: `${source.id}:movie:${sid}`,
      sourceId: source.id,
      streamId: sid,
      name: m.name || `Filme ${sid}`,
      category: vodCatMap.get(String(m.category_id || '')) || 'Filmes',
      poster: m.stream_icon || '',
      streamUrl: `${base}/movie/${encU}/${encP}/${sid}.${ext}`,
      rating: m.rating ? String(m.rating) : undefined,
      extension: ext,
    };
  });

  const series: SeriesItem[] = (Array.isArray(seriesList) ? seriesList : []).map((s) => {
    const sid = String(s.series_id);
    return {
      key: `${source.id}:series:${sid}`,
      sourceId: source.id,
      seriesId: sid,
      name: s.name || `Série ${sid}`,
      category: seriesCatMap.get(String(s.category_id || '')) || 'Séries',
      poster: s.cover || '',
      rating: s.rating ? String(s.rating) : undefined,
      plot: s.plot || undefined,
      releaseDate: s.releaseDate || undefined,
    };
  });

  return { live, movies, series };
}

export async function fetchXtreamSeriesEpisodes(
  source: PlaylistSource,
  seriesId: string
): Promise<{ info?: { plot?: string; genre?: string; cast?: string }; episodes: SeriesEpisode[] }> {
  const base = normalizeServerBase(source.serverUrl);
  const data = await fetchXtreamJson<{
    info?: { plot?: string; genre?: string; cast?: string };
    episodes?: Record<
      string,
      Array<{
        id: string | number;
        episode_num: number | string;
        title?: string;
        container_extension?: string;
        info?: { movie_image?: string; plot?: string; duration?: string };
      }>
    >;
  }>(buildApiUrl(base, source.username, source.password, 'get_series_info', `&series_id=${encodeURIComponent(seriesId)}`));

  const encU = encodeURIComponent(source.username.trim());
  const encP = encodeURIComponent(source.password.trim());
  const episodes: SeriesEpisode[] = [];

  if (data?.episodes) {
    for (const [seasonKey, list] of Object.entries(data.episodes)) {
      const seasonNum = Number(seasonKey) || 1;
      for (const ep of list || []) {
        const ext = (ep.container_extension || 'mp4').replace(/^\./, '');
        episodes.push({
          id: String(ep.id),
          season: seasonNum,
          episodeNum: Number(ep.episode_num) || 1,
          title: ep.title || `Episódio ${ep.episode_num}`,
          streamUrl: `${base}/series/${encU}/${encP}/${ep.id}.${ext}`,
          poster: ep.info?.movie_image,
          plot: ep.info?.plot,
          duration: ep.info?.duration,
        });
      }
    }
  }
  episodes.sort((a, b) => a.season - b.season || a.episodeNum - b.episodeNum);
  return { info: data?.info, episodes };
}
