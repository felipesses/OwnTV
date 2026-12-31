import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowRight as ArrowRightIcon,
  CalendarClock,
  Clapperboard,
  Clock,
  Download,
  ExternalLink,
  Ellipsis,
  Layers,
  UserRound,
  X,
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
import { AddonSources } from './components/AddonSources';
import { InstallDevicesModal } from './components/InstallDevicesModal';
import { SeriesModal } from './components/SeriesModal';
import CinematicHome from './components/CinematicHome';
import CategoryFilter from './components/CategoryFilter';
import LiveTvStage from './components/LiveTvStage';
import { scopedProfile } from './lib/uiLayout';
import { useRemoteNavigation } from './lib/remoteNavigation';

type NavTab = 'home' | 'live' | 'guide' | 'movies' | 'series' | 'favorites' | 'sources' | 'addons' | 'more';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function safeSourceLabel(raw: string) { try { return new URL(raw).hostname; } catch { return 'Fonte cadastrada'; } }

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
  const [inlinePlayback, setInlinePlayback] = useState(false);
  const [selectedMovie, setSelectedMovie] = useState<VodMovie | null>(null);
  useEffect(() => { if (!selectedMovie) return; const close = (event: KeyboardEvent) => { if (event.key === "Escape") setSelectedMovie(null); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [selectedMovie]);
  const closePlayer = () => { setPlayingItem(null); setInlinePlayback(false); };
  const addonScope = (user?.uid || 'guest') + ':' + activeProfileId;
  useEffect(()=>{setPlayingItem(old=>old?.directOnly?null:old)},[addonScope]);
  useEffect(() => { if (inlinePlayback && tab !== 'live') { setPlayingItem(null); setInlinePlayback(false); } }, [tab, inlinePlayback]);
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
    if (item.directOnly) return;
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
      if (!playingItem || playingItem.directOnly || !auth.currentUser) return;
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

  const profileFavorites = useMemo(() => scopedProfile(favorites, activeProfileId), [favorites, activeProfileId]);
  const profileHistory = useMemo(() => scopedProfile(history, activeProfileId).sort((a,b) => b.updatedAt-a.updatedAt), [history, activeProfileId]);
  const favoriteKeys = useMemo(() => new Set(profileFavorites.map(f => f.itemKey)), [profileFavorites]);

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

  const [showFavoriteChannels, setShowFavoriteChannels] = useState(false);
  useEffect(() => { setShowFavoriteChannels(false); }, [tab]);
  const filteredLive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveChannels.filter((c) => {
      if (showFavoriteChannels && !favoriteKeys.has(c.key)) return false;
      if (selectedCategory !== 'Todas' && c.category !== selectedCategory) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [liveChannels, selectedCategory, searchQuery, showFavoriteChannels, favoriteKeys]);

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

  const openChannel = (ch: LiveChannel, inline = false) => {
    setInlinePlayback(inline);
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
    const prev = profileHistory.find((h) => h.itemKey === m.key);
    setSelectedMovie(null);
    setInlinePlayback(false);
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
    const prev = profileHistory.find((h) => h.itemKey === key);
    setInlinePlayback(false);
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

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string; size?: number }> }> = [
    { id: 'home', label: 'Início', icon: Home },
    { id: 'live', label: 'TV Ao Vivo', icon: Tv },
    { id: 'guide', label: 'Guia EPG', icon: CalendarClock },
    { id: 'movies', label: 'Filmes', icon: Film },
    { id: 'series', label: 'Séries', icon: Clapperboard },
    { id: 'favorites', label: 'Favoritos', icon: Heart },
    { id: 'sources', label: 'Fontes', icon: Settings },
    { id: 'addons', label: 'Add-ons', icon: Layers },
  ];

  const openResume = (h: WatchProgress) => {
    setInlinePlayback(false);
    const ch = h.section === 'live' ? liveChannels.find(c => c.key === h.itemKey) : undefined;
    if (ch) { openChannel(ch); return; }
    setPlayingItem({ key:h.itemKey, section:h.section, title:h.title, posterUrl:h.posterUrl, streamUrl:h.streamUrl, categoryName:'Recente', tvgId:'', startAtSec:h.positionSec });
  };
  const openFavorite = (f: FavoriteItem) => {
    setInlinePlayback(false);
    const ch = f.section === 'live' ? liveChannels.find(c => c.key === f.itemKey) : undefined;
    if (ch) { openChannel(ch); return; }
    setPlayingItem({ key:f.itemKey, section:f.section, title:f.title, posterUrl:f.posterUrl, streamUrl:f.streamUrl, categoryName:f.categoryName, tvgId:f.tvgId, startAtSec:profileHistory.find(h=>h.itemKey===f.itemKey)?.positionSec });
  };
  const selectCategory = (cat: string) => { setSelectedCategory(cat); setVisibleLimit(60); };
  const navigate = (next: NavTab) => { setTab(next); if (next !== 'live' && inlinePlayback) closePlayer(); };
  const isInline = Boolean(playingItem && inlinePlayback && tab === 'live' && playingItem.section === 'live');
  useRemoteNavigation(Boolean(showAddSource || showInstallModal || selectedSeries || selectedMovie || (playingItem && !isInline)));
  const playerView = playingItem ? <VideoPlayer item={playingItem} embedded={isInline} isFavorite={favoriteKeys.has(playingItem.key)} nowProgramme={activePlayerEpg.now} nextProgramme={activePlayerEpg.next} onToggleFavorite={()=>handleToggleFavorite(playingItem)} onClose={closePlayer} onProgress={playingItem.directOnly?undefined:handleSaveProgress}/> : null;
  const mobileNav = [
    {id:'home' as NavTab,label:'Início', icon:Home, active:tab==='home'},
    {id:'live' as NavTab,label:'Ao vivo',icon:Tv,active:tab==='live'},
    {id:'guide' as NavTab,label:'Guia',icon:CalendarClock,active:tab==='guide'},
    {id:'movies' as NavTab,label:'Biblioteca',icon:Clapperboard,active:['movies','series','favorites'].includes(tab)},
    {id:'more' as NavTab,label:'Mais',icon:Ellipsis,active:['more','sources','addons'].includes(tab)},
  ];
  return (
    <div className="nexus-shell" data-remote-root>
      <aside className="nexus-rail" aria-label="Menu principal">
        <button className="rail-brand" onClick={()=>navigate('home')} aria-label="NexusTV, início"><img src="/favicon.svg" alt=""/></button>
        <nav>{navItems.map(item=>{const Icon=item.icon; const active=tab===item.id;return <button key={item.id} className={`rail-button ${active?'rail-active':''}`} onClick={()=>navigate(item.id)} aria-label={item.label} aria-current={active?'page':undefined} title={item.label}><Icon size={23}/><span className="rail-tooltip">{item.label}</span></button>})}</nav>
        <div className="rail-footer"><button className="rail-button" onClick={()=>setShowInstallModal(true)} title="Baixar para TV e Android" aria-label="Baixar para TV e Android"><Download size={21}/></button><button className="rail-button" onClick={()=>user?navigate('sources'):ensureAuthenticated()} title={user?'Minha conta':'Entrar com Google'} aria-label={user?'Minha conta':'Entrar com Google'}><UserRound size={21}/></button></div>
      </aside>

      {/* Conteúdo principal */}
      <div className="nexus-body">
        <header className="nexus-header"><button className="nexus-wordmark" onClick={()=>navigate('home')} aria-label="NexusTV, início"><img src="/favicon.svg" alt=""/><span>nexus<b>tv</b></span></button>
          <label className="nexus-search"><Search size={20}/><input type="search" aria-label="Buscar canais, filmes ou séries" value={searchQuery} onChange={e=>{setSearchQuery(e.target.value);setVisibleLimit(60);if (!['home','live','movies','series'].includes(tab)) navigate('home')}} placeholder={tab==='live'?'Buscar canal...':tab==='movies'?'Buscar filme...':tab==='series'?'Buscar série...':'Buscar canais, filmes ou séries...'}/></label>
          <div className="header-actions">{deferredInstall&&<button className="header-pill" onClick={handleInstallPwa} aria-label="Instalar app"><Download size={19}/><span>Instalar</span></button>}<button className="header-pill" onClick={()=>navigate('sources')} aria-label="Minhas fontes"><Layers size={20}/><span>Minhas fontes</span></button><button className="header-account" aria-label={user?'Minha conta':'Entrar com Google'} title={user?'Minha conta':'Entrar com Google'} onClick={()=>user?navigate('sources'):ensureAuthenticated()}><UserRound size={24}/></button></div>
        </header>
        <main className="nexus-main">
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

          {tab === 'home' && <CinematicHome movies={movies} series={series} channels={liveChannels} recent={profileHistory} favorites={profileFavorites} query={searchQuery} onAddSource={()=>setShowAddSource(true)} onGuide={()=>navigate('guide')} onBrowse={navigate} onMovie={openMovie} onMovieDetails={setSelectedMovie} onSeries={setSelectedSeries} onChannel={ch=>{navigate('live');openChannel(ch,true)}} onResume={openResume} onFavorite={openFavorite}/>}
          {['movies','series','favorites'].includes(tab) && <div className="library-switcher"><button className={tab==='movies'?'selected':''} onClick={()=>navigate('movies')}>Filmes</button><button className={tab==='series'?'selected':''} onClick={()=>navigate('series')}>Séries</button><button className={tab==='favorites'?'selected':''} onClick={()=>navigate('favorites')}>Favoritos</button></div>}
          {(tab==='movies'||tab==='series') && <CategoryFilter key={tab} categories={categoriesForTab} selected={selectedCategory} onSelect={selectCategory} compact/>}
          {tab==='live' && <><div className="live-fav-filter"><button className={!showFavoriteChannels?'selected':''} onClick={()=>{setShowFavoriteChannels(false);setSelectedCategory('Todas')}}>Todos os canais</button><button className={showFavoriteChannels?'selected':''} onClick={()=>{setShowFavoriteChannels(true);setSelectedCategory('Todas');setVisibleLimit(60)}}><Heart size={16}/> Favoritos</button></div><LiveTvStage channels={filteredLive} categories={categoriesForTab} selectedCategory={selectedCategory} onSelectCategory={selectCategory} visibleLimit={visibleLimit} onMore={()=>setVisibleLimit(v=>v+60)} favoriteKeys={favoriteKeys} onFavorite={ch=>handleToggleFavorite({key:ch.key,section:'live',title:ch.name,posterUrl:ch.logo,streamUrl:ch.streamUrl,categoryName:ch.category,tvgId:ch.tvgId})} epg={epgDataset} epgIndex={epgIndex} manualOverrides={epgOverrides} playingKey={isInline?playingItem?.key:undefined} playingChannel={isInline?liveChannels.find(c=>c.key===playingItem?.key):undefined} preview={isInline?playerView:undefined} onPreview={ch=>openChannel(ch,true)} onAddSource={()=>setShowAddSource(true)} onGuide={()=>navigate('guide')} hasSources={liveChannels.length>0}/></>}

          {/* ABA GUIA EPG BRASIL */}
          {tab === 'guide' && (
            <EpgGuideView
              channels={liveChannels}
              epgDataset={epgDataset}
              epgLoading={epgLoading}
              epgError={epgError}
              manualOverrides={epgOverrides}
              onRefreshEpg={refreshBrasilEpg}
              onPlayChannel={ch=>openChannel(ch)}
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
                  <div className="library-grid">
                    {filteredMovies.slice(0, visibleLimit).map((m) => (
                      <button
                        key={m.key}
                        onClick={() => setSelectedMovie(m)}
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
                  <div className="library-grid">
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
              {profileFavorites.length === 0 ? (
                <div className="stage-card rounded-2xl p-10 text-center text-sm text-white/60">
                  Você ainda não favoritou nenhum canal, filme ou série. Toque no ícone de coração para salvar seus preferidos.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {profileFavorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="stage-card flex items-center justify-between gap-3 rounded-2xl p-3.5"
                    >
                      <button
                        onClick={() => openFavorite(fav)}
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

          {tab === 'more' && <div className="more-page"><h1>Mais</h1><p>Personalize seu NexusTV e gerencie a biblioteca.</p><div className="more-grid"><button onClick={()=>navigate('favorites')}><Heart/><span>Favoritos</span><ArrowRightIcon/></button><button onClick={()=>navigate('sources')}><Layers/><span>Fontes e perfis</span><ArrowRightIcon/></button><button onClick={()=>navigate('addons')}><Layers/><span>Add-ons</span><ArrowRightIcon/></button><button onClick={()=>setShowAddSource(true)}><Plus/><span>Adicionar fonte</span><ArrowRightIcon/></button><button onClick={()=>setShowInstallModal(true)}><Smartphone/><span>Instalar na TV e Android</span><ArrowRightIcon/></button>{authReady&&<button onClick={()=>user?signOutGoogle():ensureAuthenticated()}>{user?<LogOut/>:<LogIn/>}<span>{user?'Sair da conta':'Entrar com Google'}</span><ArrowRightIcon/></button>}</div></div>}

          {/* ABA FONTES & PERFIS */}
          {tab === 'addons' && authReady && <AddonSources key={addonScope} scope={addonScope} onPlay={item=>{setInlinePlayback(false);setPlayingItem(item)}}/>}
          {tab === 'sources' && (
            <div className="grid gap-6 lg:grid-cols-2">
              {authReady&&<AddonSources key={addonScope} scope={addonScope} onPlay={item=>{setInlinePlayback(false);setPlayingItem(item)}}/>}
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
                          <div className="truncate text-xs text-white/50">{safeSourceLabel(pl.serverUrl)}</div>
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
                  {authReady && <div className="account-panel">{user?<><span>Conta: {user.displayName || user.email || 'Conectada'}</span><button className="cinema-secondary" onClick={()=>signOutGoogle()}><LogOut size={16}/> Sair</button></>:<button className="cinema-secondary" onClick={()=>ensureAuthenticated()}><LogIn size={16}/> Entrar com Google</button>}</div>}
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

      <nav className="nexus-mobile-nav" aria-label="Navegação inferior">{mobileNav.map(n=>{const Icon=n.icon;return <button key={n.id} onClick={()=>navigate(n.id)} className={n.active?'mobile-nav-active':''} aria-current={n.active?'page':undefined}><Icon size={23}/><span>{n.label}</span></button>})}</nav>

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

      {selectedMovie && <div className="cinema-dialog-backdrop" role="presentation"><section className="movie-dialog" role="dialog" aria-modal="true" aria-label={`Detalhes de ${selectedMovie.name}`}><button className="movie-close" aria-label="Fechar detalhes" onClick={()=>setSelectedMovie(null)}><X size={24}/></button>{selectedMovie.poster&&<img src={selectedMovie.poster} alt="" className="movie-detail-art"/>}<div className="movie-detail-content"><p className="eyebrow">Filme</p><h2>{selectedMovie.name}</h2><p className="hero-meta">{selectedMovie.year} · {selectedMovie.category} {selectedMovie.rating?`· ★ ${selectedMovie.rating}`:''}</p><p>{selectedMovie.plot||'Sinopse não disponível.'}</p><div className="hero-actions"><button className="cinema-primary" autoFocus onClick={()=>openMovie(selectedMovie)}><Play size={18} fill="currentColor"/> Assistir</button><button className="cinema-secondary" onClick={()=>handleToggleFavorite({key:selectedMovie.key,section:'movie',title:selectedMovie.name,posterUrl:selectedMovie.poster,streamUrl:selectedMovie.streamUrl,categoryName:selectedMovie.category,tvgId:''})}><Heart size={18} fill={favoriteKeys.has(selectedMovie.key)?'currentColor':'none'}/> {favoriteKeys.has(selectedMovie.key)?'Favorito':'Favoritar'}</button></div></div></section></div>}
      {!isInline && playerView}
    </div>
  );
}

export default App;
