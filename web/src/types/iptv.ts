export type SourceKind = 'xtream' | 'm3u';
export type MediaSection = 'live' | 'movie' | 'series';

export interface Profile {
  id: string;
  ownerId?: string;
  name: string;
  avatarColor: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistSource {
  id: string;
  ownerId?: string;
  profileId: string;
  name: string;
  kind: SourceKind;
  serverUrl: string;
  username: string;
  password: string;
  epgUrl: string;
  useBrasilEpg: boolean;
  createdAt: number;
  updatedAt: number;
  lastSyncedAt?: number;
  stats?: {
    liveCount: number;
    movieCount: number;
    seriesCount: number;
  };
}

export interface LiveChannel {
  key: string;
  sourceId: string;
  streamId: string;
  name: string;
  category: string;
  logo: string;
  tvgId: string;
  tvgName: string;
  streamUrl: string;
  fallbackUrl?: string;
  catchup?: boolean;
}

export interface VodMovie {
  key: string;
  sourceId: string;
  streamId: string;
  name: string;
  category: string;
  poster: string;
  streamUrl: string;
  rating?: string;
  year?: string;
  plot?: string;
  extension?: string;
}

export interface SeriesItem {
  key: string;
  sourceId: string;
  seriesId: string;
  name: string;
  category: string;
  poster: string;
  rating?: string;
  plot?: string;
  releaseDate?: string;
}

export interface SeriesEpisode {
  id: string;
  season: number;
  episodeNum: number;
  title: string;
  streamUrl: string;
  poster?: string;
  plot?: string;
  duration?: string;
}

export interface EpgProgramme {
  channelId: string;
  start: number;
  stop: number;
  title: string;
  subTitle?: string;
  desc?: string;
  category?: string;
  rating?: string;
}

export interface EpgChannel {
  id: string;
  displayNames: string[];
  logo?: string;
}

export interface EpgDataset {
  updatedAt: number;
  sourceLabel: string;
  channels: EpgChannel[];
  programmesByChannel: Record<string, EpgProgramme[]>;
}

export interface FavoriteItem {
  id: string;
  ownerId?: string;
  profileId: string;
  itemKey: string;
  section: MediaSection;
  title: string;
  posterUrl: string;
  streamUrl: string;
  categoryName: string;
  tvgId: string;
  createdAt: number;
}

export interface WatchProgress {
  id: string;
  ownerId?: string;
  profileId: string;
  itemKey: string;
  section: MediaSection;
  title: string;
  posterUrl: string;
  streamUrl: string;
  positionSec: number;
  durationSec: number;
  updatedAt: number;
}

export interface PlayableItem {
  key: string;
  section: MediaSection;
  title: string;
  subtitle?: string;
  posterUrl: string;
  streamUrl: string;
  fallbackUrl?: string;
  categoryName: string;
  tvgId: string;
  startAtSec?: number;
  directOnly?: boolean;
}
