import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CalendarClock,
  Clapperboard,
  Clock,
  Download,
  ExternalLink,
  Film,
  Heart,
  Home,
  LogIn,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Trash2,
  Tv,
  UserPlus,
} from 'lucide-react';
import {
  auth,
  getStandaloneBrowserUrl,
  isEmbeddedPreview,
  signInWithGoogle,
  signOutGoogle,
} from './services/firebase';
import {
  deleteCloudFavorite,
  deleteCloudPlaylist,
  deleteCloudProfile,
  ensureUserProfileId,
  saveCloudPlaylist,
  saveCloudProfile,
  saveCloudWatchProgress,
  subscribeUserCloudData,
  toggleCloudFavorite,
} from './services/cloudSync';
import {
  deleteCatalogCache,
  loadCatalogCache,
  loadEpgCache,
  loadEpgManualOverrides,
  saveCatalogCache,
  saveEpgCache,
  saveEpgManualOverrides,
} from './services/storage/catalogDb';
import { fetchM3uFromUrl, parseM3uText } from './services/iptv/m3uParser';
import { syncXtreamCatalog, verifyXtreamCredentials } from './services/iptv/xtreamClient';
import {
  buildEpgIndex,
  fetchBrasilEpgDataset,
  getNowAndNext,
  resolveChannelEpgId,
} from './services/iptv/epgBrasil';
import type {
  EpgDataset,
  FavoriteItem,
  LiveChannel,
  PlayableItem,
  PlaylistSource,
  Profile,
  SeriesEpisode,
  SeriesItem,
  VodMovie,
  WatchProgress,
} from './types/iptv';
import { VideoPlayer } from './components/VideoPlayer';
import { EpgGuideView } from './components/EpgGuideView';
import { AddSourceModal } from './components/AddSourceModal';
import { InstallDevicesModal } from './components/InstallDevicesModal';
import { SeriesModal } from './components/SeriesModal';

type NavTab = 'home' | 'live' | 'guide' | 'movies' | 'series' | 'favorites' | 'sources';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const AVATAR_COLORS = ['#F59E0B', '#38BDF8', '#10B981', '#F43F5E', '#A855F7', '#FB923C'];

export function App() {
  const [tab, setTab] = useState<NavTab>('home');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authPopupNotice, setAuthPopupNotice] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('default');
  const [playlists, setPlaylists] = useState<PlaylistSource[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [history, setHistory] = useState<WatchProgress[]>([]);

  // Catálogo carregado em memória + cache IndexedDB
  const [liveChannels, setLiveChannels] = useState<LiveChannel[]>([]);
  const [movies, setMovies] = useState<VodMovie[]>([]);
  const [series, setSeries] = useState<SeriesItem[]>([]);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // EPG Brasil
  const [epgDataset, setEpgDataset] = useState<EpgDataset | null>(null);
  const [epgLoading, setEpgLoading] = useState(false);
  const [epgError, setEpgError] = useState<string | null>(null);
  const [epgOverrides, setEpgOverrides] = useState<Record<string, string>>({});

  // Filtros e paginação de catálogo
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [visibleLimit, setVisibleLimit] = useState(60);

  // Modais e player
  const [playingItem, setPlayingItem] = useState<PlayableItem | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);
  const [showAddSource, setShowAddSource] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');

  // PWA install prompt
  const [deferredInstall, setDeferredInstall] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstall(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Carrega cache local de EPG e mapeamentos manuais ao abrir
  useEffect(() => {
    loadEpgManualOverrides().then(setEpgOverrides).catch(() => {});
    loadEpgCache()
      .then((cached) => {
        if (cached) setEpgDataset(cached);
      })
      .catch(() => {});
  }, []);

  // Listener de autenticação e sincronização em tempo real
  useEffect(() => {
    let unsubCloud: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      unsubCloud?.();
      unsubCloud = null;
      if (!u) {
        setProfiles([]);
        setPlaylists([]);
        setFavorites([]);
        setHistory([]);
        return;
      }
      setAuthPopupNotice(null);
      unsubCloud = subscribeUserCloudData(u.uid, {
        onProfiles: (list) => {
          setProfiles(list);
          if (list.length > 0) {
            setActiveProfileId((curr) => (list.some((p) => p.id === curr) ? curr : list[0].id));
          }
        },
        onPlaylists: (list) => {
          setPlaylists(list);
        },
        onFavorites: setFavorites,
        onHistory: setHistory,
        onError: (err) => {
          setErrorBanner(`Erro de sincronização: ${err.message}`);
        },
      });
    });

    return () => {
      unsubAuth();
      unsubCloud?.();
    };
  }, []);

  // Carrega catálogos salvos no IndexedDB sempre que a lista de fontes sincronizadas mudar
  useEffect(() => {
    let active = true;
    const hydrateFromCache = async () => {
      if (playlists.length === 0) return;
      const allLive: LiveChannel[] = [];
      const allMovies: VodMovie[] = [];
      const allSeries: SeriesItem[] = [];
      for (const pl of playlists) {
        const cached = await loadCatalogCache(pl.id);
        if (cached) {
          allLive.push(...cached.live);
          allMovies.push(...cached.movies);
          allSeries.push(...cached.series);
        }
      }
      if (active && (allLive.length > 0 || allMovies.length > 0 || allSeries.length > 0)) {
        setLiveChannels(allLive);
        setMovies(allMovies);
        setSeries(allSeries);
      }
    };
    hydrateFromCache().catch(() => {});
    return () => {
      active = false;
    };
  }, [playlists]);

  const ensureAuthenticated = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    try {
      setAuthPopupNotice(null);
      const signed = await signInWithGoogle();
      return signed;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        isEmbeddedPreview() ||
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setAuthPopupNotice(
          'O pop-up de login do Google foi bloqueado nesta janela incorporada. Abra o NexusTV em uma nova aba do navegador para entrar.'
        );
      } else {
        setErrorBanner(err instanceof Error ? err.message : 'Não foi possível entrar com o Google.');
      }
      return null;
    }
  }, []);

  const refreshBrasilEpg = useCallback(async () => {
    setEpgLoading(true);
    setEpgError(null);
    try {
      const dataset = await fetchBrasilEpgDataset();
      setEpgDataset(dataset);
      await saveEpgCache(dataset);
      setStatusBanner(`Guia EPG Brasil atualizado (${dataset.channels.length} canais carregados).`);
    } catch (err) {
      setEpgError(err instanceof Error ? err.message : 'Falha ao atualizar o Guia EPG Brasil.');
    } finally {
      setEpgLoading(false);
    }
  }, []);

  const syncSourceCatalog = useCallback(
    async (source: PlaylistSource) => {
      setSyncingSourceId(source.id);
      setErrorBanner(null);
      try {
        const res =
          source.kind === 'xtream'
            ? await syncXtreamCatalog(source)
            : await fetchM3uFromUrl(source.serverUrl, source.id);
        await saveCatalogCache({
          sourceId: source.id,
          syncedAt: Date.now(),
          live: res.live,
          movies: res.movies,
          series: res.series,
        });
        setLiveChannels((prev) => [...prev.filter((c) => c.sourceId !== source.id), ...res.live]);
        setMovies((prev) => [...prev.filter((m) => m.sourceId !== source.id), ...res.movies]);
        setSeries((prev) => [...prev.filter((s) => s.sourceId !== source.id), ...res.series]);
        setStatusBanner(
          `Fonte "${source.name}" sincronizada: ${res.live.length} canais, ${res.movies.length} filmes e ${res.series.length} séries.`
        );
        if (source.useBrasilEpg && !epgDataset) {
          refreshBrasilEpg();
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Erro ao sincronizar catálogo.');
      } finally {
        setSyncingSourceId(null);
      }
    },
    [epgDataset, refreshBrasilEpg]
  );

  const handleAddXtream = async (payload: {
    name: string;
    serverUrl: string;
    username: string;
    password: string;
    useBrasilEpg: boolean;
  }) => {
    const signed = await ensureAuthenticated();
    if (!signed) throw new Error('Entre com sua conta Google para salvar sua lista com segurança.');

    const authInfo = await verifyXtreamCredentials(payload.serverUrl, payload.username, payload.password);
    const now = Date.now();
    const profileId = await ensureUserProfileId(activeProfileId);
    setActiveProfileId(profileId);

    const tempId = `${signed.uid}_pl_${now}`;
    const newSource: PlaylistSource = {
      id: tempId,
      ownerId: signed.uid,
      profileId,
      name: payload.name,
      kind: 'xtream',
      serverUrl: payload.serverUrl,
      username: payload.username,
      password: payload.password,
      epgUrl: authInfo.epgUrl,
      useBrasilEpg: payload.useBrasilEpg,
      createdAt: now,
      updatedAt: now,
    };
    const savedId = await saveCloudPlaylist(newSource);
    await syncSourceCatalog({ ...newSource, id: savedId });
    setTab('live');
  };

  const handleAddM3uUrl = async (payload: {
    name: string;
    url: string;
    epgUrl: string;
    useBrasilEpg: boolean;
  }) => {
    const signed = await ensureAuthenticated();
    if (!signed) throw new Error('Entre com sua conta Google para salvar sua lista com segurança.');

    const now = Date.now();
    const profileId = await ensureUserProfileId(activeProfileId);
    setActiveProfileId(profileId);

    const tempId = `${signed.uid}_m3u_${now}`;
    const newSource: PlaylistSource = {
      id: tempId,
      ownerId: signed.uid,
      profileId,
      name: payload.name,
      kind: 'm3u',
      serverUrl: payload.url,
      username: '',
      password: '',
      epgUrl: payload.epgUrl,
      useBrasilEpg: payload.useBrasilEpg,
      createdAt: now,
      updatedAt: now,
    };
    const savedId = await saveCloudPlaylist(newSource);
    await syncSourceCatalog({ ...newSource, id: savedId });
    setTab('live');
  };

  const handleAddM3uFile = async (payload: {
    name: string;
    fileContent: string;
    useBrasilEpg: boolean;
  }) => {
    const localSourceId = `arquivo_${Date.now()}`;
    const parsed = parseM3uText(payload.fileContent, localSourceId);
    await saveCatalogCache({
      sourceId: localSourceId,
      syncedAt: Date.now(),
      live: parsed.live,
      movies: parsed.movies,
      series: parsed.series,
    });
    setLiveChannels((prev) => [...prev, ...parsed.live]);
    setMovies((prev) => [...prev, ...parsed.movies]);
    setSeries((prev) => [...prev, ...parsed.series]);
    setStatusBanner(
      `Arquivo "${payload.name}" carregado: ${parsed.live.length} canais, ${parsed.movies.length} filmes e ${parsed.series.length} séries.`
    );
    if (payload.useBrasilEpg && !epgDataset) {
      refreshBrasilEpg();
    }
    setTab('live');
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProfileName.trim();
    if (!trimmed) return;
    const signed = await ensureAuthenticated();
    if (!signed) return;
    const now = Date.now();
    const color = AVATAR_COLORS[profiles.length % AVATAR_COLORS.length];
    const savedId = await saveCloudProfile({
      id: `${signed.uid}_prof_${now}`,
      ownerId: signed.uid,
      name: trimmed,
      avatarColor: color,
      createdAt: now,
      updatedAt: now,
    });
    setActiveProfileId(savedId);
    setNewProfileName('');
    setStatusBanner(`Perfil "${trimmed}" criado.`);
  };

  const handleToggleFavorite = async (item: PlayableItem) => {
    const signed = await ensureAuthenticated();
    if (!signed) return;
    const profileId = await ensureUserProfileId(activeProfileId);
    setActiveProfileId(profileId);
    await toggleCloudFavorite({
      id: '',
      ownerId: signed.uid,
      profileId,
      itemKey: item.key,
      section: item.section,
      title: item.title,
      posterUrl: item.posterUrl,
      streamUrl: item.streamUrl,
      categoryName: item.categoryName,
      tvgId: item.tvgId,
      createdAt: Date.now(),
    });
  };

  const handleSaveProgress = useCallback(
    (positionSec: number, durationSec: number) => {
      if (!playingItem || !auth.currentUser) return;
      saveCloudWatchProgress({
        id: '',
        ownerId: auth.currentUser.uid,
        profileId: activeProfileId,
        itemKey: playingItem.key,
        section: playingItem.section,
        title: playingItem.title,
        posterUrl: playingItem.posterUrl,
        streamUrl: playingItem.streamUrl,
        positionSec,
        durationSec,
        updatedAt: Date.now(),
      }).catch(() => {});
    },
    [playingItem, activeProfileId]
  );

  const handleAssignManualEpg = async (channelKey: string, epgChannelId: string) => {
    const next = { ...epgOverrides, [channelKey]: epgChannelId };
    setEpgOverrides(next);
    await saveEpgManualOverrides(next);
    setStatusBanner(`Guia vinculado manualmente para "${epgChannelId}".`);
  };

  const handleInstallPwa = async () => {
    if (!deferredInstall) return;
    await deferredInstall.prompt();
    await deferredInstall.userChoice;
    setDeferredInstall(null);
  };

  const epgIndex = useMemo(() => (epgDataset ? buildEpgIndex(epgDataset) : null), [epgDataset]);

  const favoriteKeys = useMemo(
    () => new Set(favorites.filter((f) => f.profileId === activeProfileId || !activeProfileId).map((f) => f.itemKey)),
    [favorites, activeProfileId]
  );

  const categoriesForTab = useMemo(() => {
    const set = new Set<string>(['Todas']);
    if (tab === 'live') liveChannels.forEach((c) => set.add(c.category));
    if (tab === 'movies') movies.forEach((m) => set.add(m.category));
    if (tab === 'series') series.forEach((s) => set.add(s.category));
    return Array.from(set);
  }, [tab, liveChannels, movies, series]);

  useEffect(() => {
    setSelectedCategory('Todas');
    setVisibleLimit(60);
  }, [tab]);

  const filteredLive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveChannels.filter((c) => {
      if (selectedCategory !== 'Todas' && c.category !== selectedCategory) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [liveChannels, selectedCategory, searchQuery]);

  const filteredMovies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movies.filter((m) => {
      if (selectedCategory !== 'Todas' && m.category !== selectedCategory) return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [movies, selectedCategory, searchQuery]);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return series.filter((s) => {
      if (selectedCategory !== 'Todas' && s.category !== selectedCategory) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [series, selectedCategory, searchQuery]);

  const openChannel = (ch: LiveChannel) => {
    setPlayingItem({
      key: ch.key,
      section: 'live',
      title: ch.name,
      posterUrl: ch.logo,
      streamUrl: ch.streamUrl,
      fallbackUrl: ch.fallbackUrl,
      categoryName: ch.category,
      tvgId: ch.tvgId,
    });
  };

  const openMovie = (m: VodMovie) => {
    const prev = history.find((h) => h.itemKey === m.key);
    setPlayingItem({
      key: m.key,
      section: 'movie',
      title: m.name,
      posterUrl: m.poster,
      streamUrl: m.streamUrl,
      categoryName: m.category,
      tvgId: '',
      startAtSec: prev?.positionSec,
    });
  };

  const openEpisode = (s: SeriesItem, ep: SeriesEpisode) => {
    const key = `${s.key}:s${ep.season}e${ep.episodeNum}`;
    const prev = history.find((h) => h.itemKey === key);
    setSelectedSeries(null);
    setPlayingItem({
      key,
      section: 'series',
      title: `${s.name} — T${String(ep.season).padStart(2, '0')}E${String(ep.episodeNum).padStart(2, '0')}`,
      subtitle: ep.title,
      posterUrl: ep.poster || s.poster,
      streamUrl: ep.streamUrl,
      categoryName: s.category,
      tvgId: '',
      startAtSec: prev?.positionSec,
    });
  };

  const activePlayerEpg = useMemo(() => {
    if (!playingItem || playingItem.section !== 'live' || !epgIndex) return {};
    const ch = liveChannels.find((c) => c.key === playingItem.key);
    if (!ch) return {};
    const epgId = resolveChannelEpgId(ch, epgIndex, epgOverrides);
    return getNowAndNext(epgDataset, epgId);
  }, [playingItem, epgIndex, liveChannels, epgOverrides, epgDataset]);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Início', icon: Home },
    { id: 'live', label: 'TV Ao Vivo', icon: Tv },
    { id: 'guide', label: 'Guia EPG', icon: CalendarClock },
    { id: 'movies', label: 'Filmes', icon: Film },
    { id: 'series', label: 'Séries', icon: Clapperboard },
    { id: 'favorites', label: 'Favoritos', icon: Heart },
    { id: 'sources', label: 'Fontes', icon: Settings },
  ];

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      {/* Barra lateral (Desktop / Tablet) */}
      <aside className="stage-glass hidden w-60 shrink-0 flex-col justify-between border-r border-white/10 p-4 md:flex">
        <div>
          {/* Wordmark NexusTV */}
          <div className="mb-6 flex items-center gap-2.5 px-2">
            <img src="/favicon.svg" alt="NexusTV" className="h-9 w-9 rounded-xl" />
            <div className="font-display text-xl font-extrabold tracking-tight">
              <span className="text-[#FFF6EE]">nexus</span>
              <span className="text-amber-400">tv</span>
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                      : 'text-white/75 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-4">
          <button
            onClick={() => setShowInstallModal(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs font-bold text-amber-300 transition hover:bg-amber-500/20"
          >
            <Smartphone className="h-4 w-4" />
            Baixar TV &amp; Android
          </button>

          {authReady &&
            (user ? (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-white">
                    {user.displayName || 'Conta conectada'}
                  </div>
                  <div className="truncate text-[11px] text-white/50">{user.email}</div>
                </div>
                <button
                  onClick={() => signOutGoogle()}
                  title="Sair da conta"
                  className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => ensureAuthenticated()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
              >
                <LogIn className="h-4 w-4" />
                Entrar com Google
              </button>
            ))}
        </div>
      </aside>

      {/* Conteúdo principal */}
      <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
        {/* Cabeçalho */}
        <header className="stage-glass sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 md:px-6">
          <div className="flex items-center gap-2.5 md:hidden">
            <img src="/favicon.svg" alt="NexusTV" className="h-8 w-8 rounded-lg" />
            <span className="font-display text-lg font-extrabold">
              <span className="text-[#FFF6EE]">nexus</span>
              <span className="text-amber-400">tv</span>
            </span>
          </div>

          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar canais, filmes ou séries..."
              className="w-full rounded-xl border border-white/10 bg-[#121622] py-2 pl-9 pr-3 text-sm text-white placeholder:text-white/40 outline-none focus:border-amber-400"
            />
          </div>

          <div className="flex items-center gap-2">
            {deferredInstall && (
              <button
                onClick={handleInstallPwa}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-black hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                Instalar App
              </button>
            )}
            <button
              onClick={() => setShowInstallModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/85 hover:text-white md:hidden"
            >
              <Download className="h-3.5 w-3.5" />
              APKs
            </button>
            <button
              onClick={() => setShowAddSource(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-black transition hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" />
              Adicionar Fonte
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 md:p-6">
          {/* Avisos */}
          {authPopupNotice && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/15 p-4 text-xs text-amber-100"
            >
              <span>{authPopupNotice}</span>
              <a
                href={getStandaloneBrowserUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 font-bold text-black"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir no navegador para entrar
              </a>
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-200"
            >
              <span>{errorBanner}</span>
              <button onClick={() => setErrorBanner(null)} className="font-bold underline">
                Fechar
              </button>
            </div>
          )}

          {statusBanner && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              <span>{statusBanner}</span>
              <button onClick={() => setStatusBanner(null)} className="font-bold underline">
                OK
              </button>
            </div>
          )}

          {/* ABA INÍCIO */}
          {tab === 'home' && (
            <div className="space-y-6">
              {/* Banner Principal */}
              <section className="stage-card relative overflow-hidden rounded-3xl p-6 md:p-8">
                <div className="relative z-10 max-w-2xl space-y-3">
                  <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-300">
                    🇧🇷 100% em Português Brasileiro · Web, Android e Android TV
                  </span>
                  <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#FFF6EE] md:text-4xl">
                    Sua TV, filmes e guia de programação em qualquer tela.
                  </h1>
                  <p className="text-sm leading-relaxed text-white/70">
                    Conecte seu servidor Xtream Codes ou lista M3U/M3U8, sincronize favoritos entre dispositivos e aproveite o Guia EPG Brasil de 5 dias pronto em um clique.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      onClick={() => setShowAddSource(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-black hover:bg-amber-400"
                    >
                      <Plus className="h-4 w-4" />
                      Adicionar Lista IPTV
                    </button>
                    <button
                      onClick={() => {
                        setTab('guide');
                        if (!epgDataset) refreshBrasilEpg();
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
                    >
                      <CalendarClock className="h-4 w-4 text-amber-400" />
                      Abrir Guia EPG Brasil
                    </button>
                    <button
                      onClick={() => setShowInstallModal(true)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
                    >
                      <Download className="h-4 w-4 text-sky-400" />
                      Instalar na TV / Android
                    </button>
                  </div>
                </div>
              </section>

              {/* Resumo rápido */}
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <button onClick={() => setTab('live')} className="stage-card rounded-2xl p-4 text-left">
                  <Tv className="h-5 w-5 text-amber-400" />
                  <div className="mt-2 font-display text-2xl font-bold text-white">{liveChannels.length}</div>
                  <div className="text-xs text-white/60">Canais Ao Vivo</div>
                </button>
                <button onClick={() => setTab('movies')} className="stage-card rounded-2xl p-4 text-left">
                  <Film className="h-5 w-5 text-sky-400" />
                  <div className="mt-2 font-display text-2xl font-bold text-white">{movies.length}</div>
                  <div className="text-xs text-white/60">Filmes</div>
                </button>
                <button onClick={() => setTab('series')} className="stage-card rounded-2xl p-4 text-left">
                  <Clapperboard className="h-5 w-5 text-purple-400" />
                  <div className="mt-2 font-display text-2xl font-bold text-white">{series.length}</div>
                  <div className="text-xs text-white/60">Séries</div>
                </button>
                <button onClick={() => setTab('guide')} className="stage-card rounded-2xl p-4 text-left">
                  <CalendarClock className="h-5 w-5 text-emerald-400" />
                  <div className="mt-2 font-display text-2xl font-bold text-white">
                    {epgDataset ? epgDataset.channels.length : 'BR'}
                  </div>
                  <div className="text-xs text-white/60">
                    {epgDataset ? 'Canais no Guia EPG' : 'EPG Brasil Pronto'}
                  </div>
                </button>
              </section>

              {/* Continuar assistindo */}
              {history.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-400" />
                    <h2 className="font-display text-base font-bold text-white">Continuar Assistindo</h2>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {history.slice(0, 8).map((h) => (
                      <button
                        key={h.id}
                        onClick={() =>
                          setPlayingItem({
                            key: h.itemKey,
                            section: h.section,
                            title: h.title,
                            posterUrl: h.posterUrl,
                            streamUrl: h.streamUrl,
                            categoryName: 'Recente',
                            tvgId: '',
                            startAtSec: h.positionSec,
                          })
                        }
                        className="stage-card flex items-center gap-3 rounded-2xl p-3 text-left"
                      >
                        {h.posterUrl ? (
                          <img src={h.posterUrl} alt={h.title} className="h-12 w-12 rounded-xl object-cover" />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                            <Play className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-white">{h.title}</div>
                          <div className="text-xs text-white/55">
                            {h.durationSec > 0
                              ? `${Math.floor(h.positionSec / 60)} min assistidos`
                              : 'Assistido recentemente'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Favoritos rápidos */}
              {favorites.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Heart className="h-4 w-4 fill-amber-400 text-amber-400" />
                    <h2 className="font-display text-base font-bold text-white">Seus Favoritos</h2>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                    {favorites.slice(0, 12).map((fav) => (
                      <button
                        key={fav.id}
                        onClick={() =>
                          setPlayingItem({
                            key: fav.itemKey,
                            section: fav.section,
                            title: fav.title,
                            posterUrl: fav.posterUrl,
                            streamUrl: fav.streamUrl,
                            categoryName: fav.categoryName,
                            tvgId: fav.tvgId,
                          })
                        }
                        className="stage-card flex flex-col items-center gap-2 rounded-2xl p-3 text-center"
                      >
                        {fav.posterUrl ? (
                          <img
                            src={fav.posterUrl}
                            alt={fav.title}
                            className="h-14 w-14 rounded-xl bg-white/5 object-contain p-1"
                          />
                        ) : (
                          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/5 text-amber-400">
                            <Tv className="h-6 w-6" />
                          </div>
                        )}
                        <span className="line-clamp-2 text-xs font-semibold text-white">{fav.title}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* FILTRO DE CATEGORIAS (LIVE / MOVIES / SERIES) */}
          {(tab === 'live' || tab === 'movies' || tab === 'series') && categoriesForTab.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {categoriesForTab.slice(0, 40).map((cat) => (
                <button
                  key={cat}
                  onClick={() => {
                    setSelectedCategory(cat);
                    setVisibleLimit(60);
                  }}
                  className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    selectedCategory === cat
                      ? 'bg-amber-500 text-black'
                      : 'border border-white/10 bg-white/5 text-white/75 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* ABA TV AO VIVO */}
          {tab === 'live' && (
            <div className="space-y-4">
              {filteredLive.length === 0 ? (
                <div className="stage-card rounded-2xl p-10 text-center">
                  <Tv className="mx-auto mb-3 h-10 w-10 text-white/30" />
                  <h3 className="font-display text-base font-bold text-white">Nenhum canal encontrado</h3>
                  <p className="mt-1 text-sm text-white/60">
                    Adicione uma fonte Xtream Codes ou lista M3U para começar a assistir.
                  </p>
                  <button
                    onClick={() => setShowAddSource(true)}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-black"
                  >
                    <Plus className="h-4 w-4" />
                    Adicionar Fonte
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredLive.slice(0, visibleLimit).map((ch) => {
                      const epgId = epgIndex ? resolveChannelEpgId(ch, epgIndex, epgOverrides) : null;
                      const { now } = getNowAndNext(epgDataset, epgId);
                      const isFav = favoriteKeys.has(ch.key);
                      return (
                        <div
                          key={ch.key}
                          className="stage-card flex items-center justify-between gap-3 rounded-2xl p-3.5"
                        >
                          <button
                            onClick={() => openChannel(ch)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            {ch.logo ? (
                              <img
                                src={ch.logo}
                                alt={ch.name}
                                loading="lazy"
                                className="h-12 w-12 shrink-0 rounded-xl bg-white/5 object-contain p-1"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/5 text-amber-400">
                                <Tv className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-bold text-[#FFF6EE]">{ch.name}</div>
                              <div className="truncate text-xs text-amber-300/90">
                                {now ? now.title : ch.category}
                              </div>
                            </div>
                          </button>
                          <button
                            onClick={() =>
                              handleToggleFavorite({
                                key: ch.key,
                                section: 'live',
                                title: ch.name,
                                posterUrl: ch.logo,
                                streamUrl: ch.streamUrl,
                                categoryName: ch.category,
                                tvgId: ch.tvgId,
                              })
                            }
                            className={`rounded-lg p-2 ${
                              isFav ? 'text-amber-400' : 'text-white/35 hover:text-white'
                            }`}
                            title="Favoritar canal"
                          >
                            <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {filteredLive.length > visibleLimit && (
                    <div className="flex justify-center">
                      <button
                        onClick={() => setVisibleLimit((v) => v + 60)}
                        className="rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-bold text-white hover:bg-white/10"
                      >
                        Carregar mais canais ({filteredLive.length - visibleLimit} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ABA GUIA EPG BRASIL */}
          {tab === 'guide' && (
            <EpgGuideView
              channels={liveChannels}
              epgDataset={epgDataset}
              epgLoading={epgLoading}
              epgError={epgError}
              manualOverrides={epgOverrides}
              onRefreshEpg={refreshBrasilEpg}
              onPlayChannel={openChannel}
              onAssignManualEpg={handleAssignManualEpg}
            />
          )}

          {/* ABA FILMES */}
          {tab === 'movies' && (
            <div className="space-y-4">
              {filteredMovies.length === 0 ? (
                <div className="stage-card rounded-2xl p-10 text-center text-sm text-white/60">
                  Nenhum filme disponível nesta categoria.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                    {filteredMovies.slice(0, visibleLimit).map((m) => (
                      <button
                        key={m.key}
                        onClick={() => openMovie(m)}
                        className="stage-card group overflow-hidden rounded-2xl text-left"
                      >
                        <div className="relative aspect-[2/3] w-full bg-white/5">
                          {m.poster ? (
                            <img
                              src={m.poster}
                              alt={m.name}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/25">
                              <Film className="h-8 w-8" />
                            </div>
                          )}
                          {m.rating && (
                            <span className="absolute right-2 top-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              ★ {m.rating}
                            </span>
                          )}
                        </div>
                        <div className="p-2.5">
                          <div className="line-clamp-2 text-xs font-bold text-white">{m.name}</div>
                          <div className="mt-0.5 truncate text-[11px] text-white/50">{m.category}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                  {filteredMovies.length > visibleLimit && (
                    <div className="flex justify-center">
                      <button
                        onClick={() => setVisibleLimit((v) => v + 60)}
                        className="rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-bold text-white hover:bg-white/10"
                      >
                        Carregar mais filmes
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ABA SÉRIES */}
          {tab === 'series' && (
            <div className="space-y-4">
              {filteredSeries.length === 0 ? (
                <div className="stage-card rounded-2xl p-10 text-center text-sm text-white/60">
                  Nenhuma série disponível nesta categoria.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                    {filteredSeries.slice(0, visibleLimit).map((s) => (
                      <button
                        key={s.key}
                        onClick={() => setSelectedSeries(s)}
                        className="stage-card group overflow-hidden rounded-2xl text-left"
                      >
                        <div className="relative aspect-[2/3] w-full bg-white/5">
                          {s.poster ? (
                            <img
                              src={s.poster}
                              alt={s.name}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/25">
                              <Clapperboard className="h-8 w-8" />
                            </div>
                          )}
                        </div>
                        <div className="p-2.5">
                          <div className="line-clamp-2 text-xs font-bold text-white">{s.name}</div>
                          <div className="mt-0.5 truncate text-[11px] text-white/50">{s.category}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                  {filteredSeries.length > visibleLimit && (
                    <div className="flex justify-center">
                      <button
                        onClick={() => setVisibleLimit((v) => v + 60)}
                        className="rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-bold text-white hover:bg-white/10"
                      >
                        Carregar mais séries
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ABA FAVORITOS */}
          {tab === 'favorites' && (
            <div className="space-y-4">
              <h2 className="font-display text-lg font-bold text-white">Meus Favoritos</h2>
              {favorites.length === 0 ? (
                <div className="stage-card rounded-2xl p-10 text-center text-sm text-white/60">
                  Você ainda não favoritou nenhum canal, filme ou série. Toque no ícone de coração para salvar seus preferidos.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {favorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="stage-card flex items-center justify-between gap-3 rounded-2xl p-3.5"
                    >
                      <button
                        onClick={() =>
                          setPlayingItem({
                            key: fav.itemKey,
                            section: fav.section,
                            title: fav.title,
                            posterUrl: fav.posterUrl,
                            streamUrl: fav.streamUrl,
                            categoryName: fav.categoryName,
                            tvgId: fav.tvgId,
                          })
                        }
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        {fav.posterUrl ? (
                          <img
                            src={fav.posterUrl}
                            alt={fav.title}
                            className="h-12 w-12 rounded-xl bg-white/5 object-contain p-1"
                          />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/5 text-amber-400">
                            <Heart className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-white">{fav.title}</div>
                          <div className="truncate text-xs text-white/55">{fav.categoryName}</div>
                        </div>
                      </button>
                      <button
                        onClick={() => deleteCloudFavorite(fav.id)}
                        className="rounded-lg p-2 text-white/40 hover:bg-red-500/20 hover:text-red-300"
                        title="Remover favorito"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ABA FONTES & PERFIS */}
          {tab === 'sources' && (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Fontes IPTV */}
              <section className="stage-card space-y-4 rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-base font-bold text-white">Minhas Fontes IPTV</h2>
                    <p className="text-xs text-white/55">Gerencie suas conexões Xtream Codes e listas M3U.</p>
                  </div>
                  <button
                    onClick={() => setShowAddSource(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-black hover:bg-amber-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nova Fonte
                  </button>
                </div>

                {playlists.length === 0 ? (
                  <p className="rounded-xl bg-white/5 p-4 text-xs text-white/60">
                    Nenhuma fonte salva na sua conta ainda. Clique em "Nova Fonte" para configurar Xtream Codes ou M3U.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {playlists.map((pl) => (
                      <div
                        key={pl.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-bold text-white">{pl.name}</span>
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                              {pl.kind}
                            </span>
                          </div>
                          <div className="truncate text-xs text-white/50">{pl.serverUrl}</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            onClick={() => syncSourceCatalog(pl)}
                            disabled={syncingSourceId === pl.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${syncingSourceId === pl.id ? 'animate-spin' : ''}`}
                            />
                            Sincronizar
                          </button>
                          <button
                            onClick={async () => {
                              await deleteCloudPlaylist(pl.id);
                              await deleteCatalogCache(pl.id);
                              setLiveChannels((prev) => prev.filter((c) => c.sourceId !== pl.id));
                              setMovies((prev) => prev.filter((m) => m.sourceId !== pl.id));
                              setSeries((prev) => prev.filter((s) => s.sourceId !== pl.id));
                            }}
                            className="rounded-lg p-1.5 text-white/45 hover:bg-red-500/20 hover:text-red-300"
                            title="Remover fonte"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Perfis */}
              <section className="stage-card space-y-4 rounded-2xl p-5">
                <div>
                  <h2 className="font-display text-base font-bold text-white">Perfis &amp; Sincronização</h2>
                  <p className="text-xs text-white/55">
                    Crie perfis separados para manter favoritos e histórico organizados.
                  </p>
                </div>

                <form onSubmit={handleCreateProfile} className="flex gap-2">
                  <input
                    type="text"
                    value={newProfileName}
                    onChange={(e) => setNewProfileName(e.target.value)}
                    placeholder="Nome do novo perfil (ex.: Sala, Infantil)..."
                    className="flex-1 rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2 text-xs text-white outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-500 hover:text-black"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Criar
                  </button>
                </form>

                <div className="space-y-2">
                  {profiles.map((p) => {
                    const active = p.id === activeProfileId;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between rounded-xl border p-3 ${
                          active
                            ? 'border-amber-500/50 bg-amber-500/10'
                            : 'border-white/10 bg-black/25'
                        }`}
                      >
                        <button
                          onClick={() => setActiveProfileId(p.id)}
                          className="flex items-center gap-3 text-left"
                        >
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-black"
                            style={{ backgroundColor: p.avatarColor }}
                          >
                            {p.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div>
                            <div className="text-sm font-bold text-white">{p.name}</div>
                            <div className="text-[11px] text-white/55">
                              {active ? 'Perfil ativo' : 'Clique para alternar'}
                            </div>
                          </div>
                        </button>
                        {profiles.length > 1 && (
                          <button
                            onClick={() => deleteCloudProfile(p.id)}
                            className="rounded-lg p-1.5 text-white/45 hover:bg-red-500/20 hover:text-red-300"
                            title="Excluir perfil"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Navegação inferior (Mobile) */}
      <nav className="stage-glass fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-white/10 px-1 py-1.5 md:hidden">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold ${
                active ? 'text-amber-400' : 'text-white/60'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modais */}
      {showAddSource && (
        <AddSourceModal
          onClose={() => setShowAddSource(false)}
          onSubmitXtream={handleAddXtream}
          onSubmitM3uUrl={handleAddM3uUrl}
          onSubmitM3uFile={handleAddM3uFile}
        />
      )}

      {showInstallModal && (
        <InstallDevicesModal
          canInstallPwa={Boolean(deferredInstall)}
          onInstallPwa={handleInstallPwa}
          onClose={() => setShowInstallModal(false)}
        />
      )}

      {selectedSeries && (
        <SeriesModal
          series={selectedSeries}
          source={playlists.find((p) => p.id === selectedSeries.sourceId)}
          onClose={() => setSelectedSeries(null)}
          onPlayEpisode={(ep) => openEpisode(selectedSeries, ep)}
        />
      )}

      {playingItem && (
        <VideoPlayer
          item={playingItem}
          isFavorite={favoriteKeys.has(playingItem.key)}
          nowProgramme={activePlayerEpg.now}
          nextProgramme={activePlayerEpg.next}
          onToggleFavorite={() => handleToggleFavorite(playingItem)}
          onClose={() => setPlayingItem(null)}
          onProgress={handleSaveProgress}
        />
      )}
    </div>
  );
}

export default App;
