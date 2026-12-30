import { openDB, type IDBPDatabase } from 'idb';
import type { EpgDataset, LiveChannel, SeriesItem, VodMovie } from '../../types/iptv';

const DB_NAME = 'nexustv_catalog_v1';
const DB_VERSION = 1;

interface CatalogBundle {
  sourceId: string;
  syncedAt: number;
  live: LiveChannel[];
  movies: VodMovie[];
  series: SeriesItem[];
}

interface EpgManualMap {
  id: string;
  overrides: Record<string, string>;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('catalogs')) {
          db.createObjectStore('catalogs', { keyPath: 'sourceId' });
        }
        if (!db.objectStoreNames.contains('epg')) {
          db.createObjectStore('epg', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('epgOverrides')) {
          db.createObjectStore('epgOverrides', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveCatalogCache(bundle: CatalogBundle): Promise<void> {
  const db = await getDb();
  await db.put('catalogs', bundle);
}

export async function loadCatalogCache(sourceId: string): Promise<CatalogBundle | undefined> {
  const db = await getDb();
  return db.get('catalogs', sourceId);
}

export async function deleteCatalogCache(sourceId: string): Promise<void> {
  const db = await getDb();
  await db.delete('catalogs', sourceId);
}

export async function saveEpgCache(dataset: EpgDataset): Promise<void> {
  const db = await getDb();
  await db.put('epg', { id: 'br_default', ...dataset });
}

export async function loadEpgCache(): Promise<EpgDataset | undefined> {
  const db = await getDb();
  const row = await db.get('epg', 'br_default');
  if (!row) return undefined;
  return {
    updatedAt: row.updatedAt,
    sourceLabel: row.sourceLabel,
    channels: row.channels || [],
    programmesByChannel: row.programmesByChannel || {},
  };
}

export async function saveEpgManualOverrides(overrides: Record<string, string>): Promise<void> {
  const db = await getDb();
  const payload: EpgManualMap = { id: 'manual_map', overrides };
  await db.put('epgOverrides', payload);
}

export async function loadEpgManualOverrides(): Promise<Record<string, string>> {
  const db = await getDb();
  const row = (await db.get('epgOverrides', 'manual_map')) as EpgManualMap | undefined;
  return row?.overrides || {};
}
