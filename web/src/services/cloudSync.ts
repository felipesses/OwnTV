import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { FavoriteItem, PlaylistSource, Profile, WatchProgress } from '../types/iptv';

function makeSafeDocId(uid: string, rawKey: string): string {
  const cleaned = rawKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return `${uid}_${cleaned}`;
}

export function sanitizeOptionalHttpUrl(raw: string | undefined | null): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) {
    trimmed = `https:${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    return parsed.toString().slice(0, 2048);
  } catch {
    return '';
  }
}

export function sanitizeRequiredHttpUrl(raw: string): string {
  let trimmed = (raw || '').trim();
  if (trimmed && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    trimmed = `http://${trimmed}`;
  }
  const clean = sanitizeOptionalHttpUrl(trimmed);
  if (!clean) {
    throw new Error('Informe uma URL HTTP ou HTTPS válida com domínio ou IP.');
  }
  return clean;
}

/**
 * Guarantees that the authenticated user has at least one persisted `/profiles/{profileId}`
 * document in Firestore without overwriting `createdAt` on an existing profile.
 */
export async function ensureUserProfileId(preferredProfileId?: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login com o Google para salvar na nuvem.');

  if (preferredProfileId && preferredProfileId.startsWith(`${user.uid}_`)) {
    const prefRef = doc(db, 'profiles', preferredProfileId);
    const prefSnap = await getDoc(prefRef).catch(() => null);
    if (prefSnap?.exists() && prefSnap.data()?.ownerId === user.uid) {
      return prefSnap.id;
    }
  }

  const snap = await getDocs(query(collection(db, 'profiles'), where('ownerId', '==', user.uid)));
  if (!snap.empty) {
    return snap.docs[0].id;
  }

  const defaultId = `${user.uid}_principal`;
  const now = Date.now();
  const path = `profiles/${defaultId}`;
  try {
    await setDoc(doc(db, 'profiles', defaultId), {
      ownerId: user.uid,
      name: 'Principal',
      avatarColor: '#F59E0B',
      createdAt: now,
      updatedAt: now,
    });
    return defaultId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeUserCloudData(
  uid: string,
  callbacks: {
    onProfiles: (items: Profile[]) => void;
    onPlaylists: (items: PlaylistSource[]) => void;
    onFavorites: (items: FavoriteItem[]) => void;
    onHistory: (items: WatchProgress[]) => void;
    onError?: (err: Error) => void;
  }
): () => void {
  const unsubs: Unsubscribe[] = [];

  const handleErr = (op: OperationType, path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  unsubs.push(
    onSnapshot(
      query(collection(db, 'profiles'), where('ownerId', '==', uid)),
      (snap) => {
        const list: Profile[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Profile, 'id'>),
        }));
        list.sort((a, b) => a.createdAt - b.createdAt);
        callbacks.onProfiles(list);
      },
      handleErr(OperationType.LIST, 'profiles')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'playlists'), where('ownerId', '==', uid)),
      (snap) => {
        const list: PlaylistSource[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PlaylistSource, 'id'>),
        }));
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        callbacks.onPlaylists(list);
      },
      handleErr(OperationType.LIST, 'playlists')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'favorites'), where('ownerId', '==', uid)),
      (snap) => {
        const list: FavoriteItem[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<FavoriteItem, 'id'>),
        }));
        list.sort((a, b) => b.createdAt - a.createdAt);
        callbacks.onFavorites(list);
      },
      handleErr(OperationType.LIST, 'favorites')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'watchHistory'), where('ownerId', '==', uid)),
      (snap) => {
        const list: WatchProgress[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WatchProgress, 'id'>),
        }));
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        callbacks.onHistory(list);
      },
      handleErr(OperationType.LIST, 'watchHistory')
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function saveCloudProfile(profile: Profile): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login com o Google para salvar na nuvem.');
  const docId = profile.id.startsWith(`${user.uid}_`) ? profile.id : makeSafeDocId(user.uid, profile.id);
  const ref = doc(db, 'profiles', docId);
  const path = `profiles/${docId}`;
  try {
    const existing = await getDoc(ref);
    const createdAt = existing.exists()
      ? Number(existing.data()?.createdAt ?? profile.createdAt ?? Date.now())
      : profile.createdAt || Date.now();
    await setDoc(ref, {
      ownerId: user.uid,
      name: profile.name.trim().slice(0, 60) || 'Principal',
      avatarColor: /^#[0-9a-fA-F]{6}$/.test(profile.avatarColor) ? profile.avatarColor : '#F59E0B',
      createdAt,
      updatedAt: Date.now(),
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudProfile(profileId: string): Promise<void> {
  const path = `profiles/${profileId}`;
  try {
    await deleteDoc(doc(db, 'profiles', profileId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCloudPlaylist(source: PlaylistSource): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login com o Google para salvar na nuvem.');
  const verifiedProfileId = await ensureUserProfileId(source.profileId);
  const docId = source.id.startsWith(`${user.uid}_`) ? source.id : makeSafeDocId(user.uid, source.id);
  const ref = doc(db, 'playlists', docId);
  const path = `playlists/${docId}`;
  try {
    const existing = await getDoc(ref);
    const createdAt = existing.exists()
      ? Number(existing.data()?.createdAt ?? source.createdAt ?? Date.now())
      : source.createdAt || Date.now();
    await setDoc(ref, {
      ownerId: user.uid,
      profileId: existing.exists() ? String(existing.data()?.profileId ?? verifiedProfileId) : verifiedProfileId,
      name: source.name.trim().slice(0, 80) || 'Minha Lista',
      kind: source.kind === 'm3u' ? 'm3u' : 'xtream',
      serverUrl: sanitizeRequiredHttpUrl(source.serverUrl),
      username: source.username.trim().slice(0, 256),
      password: source.password.trim().slice(0, 256),
      epgUrl: sanitizeOptionalHttpUrl(source.epgUrl),
      useBrasilEpg: Boolean(source.useBrasilEpg),
      createdAt,
      updatedAt: Date.now(),
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudPlaylist(playlistId: string): Promise<void> {
  const path = `playlists/${playlistId}`;
  try {
    await deleteDoc(doc(db, 'playlists', playlistId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Toggles a favorite directly against Firestore using its deterministic ID, preventing
 * `createdAt` overwrite collisions when an unauthenticated visitor signs in to favorite.
 */
export async function toggleCloudFavorite(fav: FavoriteItem): Promise<'added' | 'removed'> {
  const user = auth.currentUser;
  if (!user) throw new Error('Faça login com o Google para salvar favoritos na nuvem.');
  const verifiedProfileId = await ensureUserProfileId(fav.profileId);
  const docId = makeSafeDocId(user.uid, `${verifiedProfileId}_${fav.itemKey}`);
  const ref = doc(db, 'favorites', docId);
  const path = `favorites/${docId}`;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await deleteDoc(ref);
      return 'removed';
    }
    await setDoc(ref, {
      ownerId: user.uid,
      profileId: verifiedProfileId,
      itemKey: fav.itemKey.trim().slice(0, 512),
      section: fav.section,
      title: fav.title.trim().slice(0, 240) || 'Sem título',
      posterUrl: sanitizeOptionalHttpUrl(fav.posterUrl),
      streamUrl: sanitizeOptionalHttpUrl(fav.streamUrl),
      categoryName: (fav.categoryName || 'Geral').trim().slice(0, 120),
      tvgId: (fav.tvgId || '').trim().slice(0, 160),
      createdAt: Date.now(),
    });
    return 'added';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudFavorite(favoriteId: string): Promise<void> {
  const path = `favorites/${favoriteId}`;
  try {
    await deleteDoc(doc(db, 'favorites', favoriteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCloudWatchProgress(progress: WatchProgress): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const verifiedProfileId = await ensureUserProfileId(progress.profileId);
  const docId = makeSafeDocId(user.uid, `${verifiedProfileId}_${progress.itemKey}`);
  const ref = doc(db, 'watchHistory', docId);
  const path = `watchHistory/${docId}`;
  try {
    await setDoc(ref, {
      ownerId: user.uid,
      profileId: verifiedProfileId,
      itemKey: progress.itemKey.trim().slice(0, 512),
      section: progress.section,
      title: progress.title.trim().slice(0, 240) || 'Sem título',
      posterUrl: sanitizeOptionalHttpUrl(progress.posterUrl),
      streamUrl: sanitizeOptionalHttpUrl(progress.streamUrl),
      positionSec: Math.max(0, Math.floor(progress.positionSec || 0)),
      durationSec: Math.max(0, Math.floor(progress.durationSec || 0)),
      updatedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
