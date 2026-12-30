import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  AlertTriangle,
  Heart,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Radio,
  RefreshCw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { EpgProgramme, PlayableItem } from '../types/iptv';

interface VideoPlayerProps {
  item: PlayableItem;
  isFavorite: boolean;
  nowProgramme?: EpgProgramme;
  nextProgramme?: EpgProgramme;
  onToggleFavorite: () => void;
  onClose: () => void;
  onProgress?: (positionSec: number, durationSec: number) => void;
}

type EngineMode = 'hls' | 'mpegts' | 'native';
type EnginePreference = 'auto' | EngineMode;

interface PlaybackAttempt {
  engine: EngineMode;
  rawUrl: string;
  viaProxy: boolean;
  label: string;
}

const VOD_EXT_RE = /\.(mp4|mkv|webm|mov|m4v|avi)(\?.*)?$/i;
const TS_EXT_RE = /\.ts(\?.*)?$/i;
const HLS_EXT_RE = /\.m3u8?(\?.*)?$/i;

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function toAbsoluteStreamUrl(rawUrl: string, viaProxy: boolean): string {
  if (!rawUrl) return '';
  if (!viaProxy) return rawUrl;
  const path = `/api/stream?url=${encodeURIComponent(rawUrl)}`;
  try {
    return new URL(path, window.location.origin).toString();
  } catch {
    return path;
  }
}

function buildPlaybackAttempts(
  item: PlayableItem,
  useProxy: boolean,
  preferredEngine: EnginePreference
): PlaybackAttempt[] {
  const attempts: PlaybackAttempt[] = [];
  const seen = new Set<string>();

  const push = (engine: EngineMode, rawUrl: string, viaProxy: boolean, label: string) => {
    if (!rawUrl) return;
    if (engine === 'hls' && !Hls.isSupported()) return;
    if (engine === 'mpegts' && !mpegts.isSupported()) return;
    const key = `${engine}|${viaProxy ? 'p' : 'd'}|${rawUrl}`;
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push({ engine, rawUrl, viaProxy, label });
  };

  const primary = item.streamUrl;
  const fallback = item.fallbackUrl || '';
  const isTs = TS_EXT_RE.test(primary);
  const isHls = HLS_EXT_RE.test(primary);
  const isVod = VOD_EXT_RE.test(primary);

  // Muitos servidores Xtream/IPTV entregam tanto .ts quanto .m3u8 no mesmo endpoint
  const tsAsHls = isTs ? primary.replace(/\.ts(\?.*)?$/i, '.m3u8$1') : '';
  const hlsAsTs = isHls ? primary.replace(/\.m3u8(\?.*)?$/i, '.ts$1') : '';

  if (preferredEngine !== 'auto') {
    const manualUrl = preferredEngine === 'hls' && isTs && tsAsHls ? tsAsHls : primary;
    push(preferredEngine, manualUrl, useProxy, preferredEngine.toUpperCase());
    if (manualUrl !== primary) {
      push(preferredEngine, primary, useProxy, `${preferredEngine.toUpperCase()} (original)`);
    }
    if (fallback) {
      push(preferredEngine, fallback, useProxy, `${preferredEngine.toUpperCase()} (alternativo)`);
    }
    return attempts;
  }

  if (isVod) {
    push('native', primary, useProxy, 'Nativo');
    push('hls', primary, useProxy, 'HLS');
    push('mpegts', primary, useProxy, 'MPEG-TS');
  } else if (isTs) {
    // Em navegadores, tentar HLS (.m3u8) ou MPEG-TS (sem worker) garante máxima compatibilidade
    if (tsAsHls) {
      push('hls', tsAsHls, useProxy, 'HLS');
    }
    push('mpegts', primary, useProxy, 'MPEG-TS');
    push('hls', primary, useProxy, 'HLS (direto)');
    push('native', primary, useProxy, 'Nativo');
  } else if (isHls || item.section === 'live') {
    push('hls', primary, useProxy, 'HLS');
    if (fallback) {
      push('mpegts', fallback, useProxy, 'MPEG-TS');
    }
    if (hlsAsTs) {
      push('mpegts', hlsAsTs, useProxy, 'MPEG-TS');
    }
    push('mpegts', primary, useProxy, 'MPEG-TS');
    push('native', primary, useProxy, 'Nativo');
  } else {
    push('native', primary, useProxy, 'Nativo');
    push('hls', primary, useProxy, 'HLS');
    push('mpegts', primary, useProxy, 'MPEG-TS');
  }

  // Se o túnel falhar e a fonte original for HTTPS, tenta conexão direta automaticamente
  if (useProxy && primary.startsWith('https://')) {
    push(isVod ? 'native' : 'hls', primary, false, 'Conexão direta');
  }

  if (attempts.length === 0) {
    push('native', primary, useProxy, 'Nativo');
  }

  return attempts;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  item,
  isFavorite,
  nowProgramme,
  nextProgramme,
  onToggleFavorite,
  onClose,
  onProgress,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tsRef = useRef<mpegts.Player | null>(null);

  const [useProxy, setUseProxy] = useState(true);
  const [enginePreference, setEnginePreference] = useState<EnginePreference>('auto');
  const [attemptIndex, setAttemptIndex] = useState(0);
  const [engineUsed, setEngineUsed] = useState<EngineMode>('hls');
  const [statusLabel, setStatusLabel] = useState('HLS');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [qualityLevels, setQualityLevels] = useState<Array<{ index: number; label: string }>>([]);
  const [currentLevel, setCurrentLevel] = useState<number>(-1);
  const [reloadNonce, setReloadNonce] = useState(0);

  const attempts = useMemo(
    () => buildPlaybackAttempts(item, useProxy, enginePreference),
    [item, useProxy, enginePreference]
  );

  const currentAttempt = attempts[Math.min(attemptIndex, Math.max(0, attempts.length - 1))];

  useEffect(() => {
    setAttemptIndex(0);
    setErrorMsg(null);
  }, [item.key, useProxy, enginePreference, reloadNonce]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !currentAttempt) return;

    let cancelled = false;
    let advanced = false;
    let mediaRecoveryCount = 0;

    const cleanup = () => {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // ignore
        }
        hlsRef.current = null;
      }
      if (tsRef.current) {
        try {
          tsRef.current.pause();
          tsRef.current.unload();
          tsRef.current.detachMediaElement();
          tsRef.current.destroy();
        } catch {
          // ignore
        }
        tsRef.current = null;
      }
      video.onloadedmetadata = null;
      video.removeAttribute('src');
      video.load();
    };

    const advanceOrFail = (reason: string) => {
      if (cancelled || advanced) return;
      advanced = true;
      if (attemptIndex + 1 < attempts.length) {
        setAttemptIndex((idx) => idx + 1);
        return;
      }
      setLoading(false);
      setErrorMsg(reason);
    };

    cleanup();
    setLoading(true);
    setErrorMsg(null);
    setQualityLevels([]);
    setCurrentLevel(-1);
    setEngineUsed(currentAttempt.engine);
    setStatusLabel(currentAttempt.label);

    const activeEngine = currentAttempt.engine;
    const playUrl = toAbsoluteStreamUrl(currentAttempt.rawUrl, currentAttempt.viaProxy);

    try {
      if (activeEngine === 'mpegts' && mpegts.isSupported()) {
        const player = mpegts.createPlayer(
          {
            type: 'mpegts',
            isLive: item.section === 'live',
            url: playUrl,
          },
          {
            enableWorker: false,
            enableStashBuffer: true,
            stashInitialSize: 64,
            lazyLoad: false,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: 25,
            autoCleanupMinBackwardDuration: 12,
            liveBufferLatencyChasing: false,
          }
        );
        tsRef.current = player;
        player.attachMediaElement(video);
        player.on(mpegts.Events.ERROR, (errorType, errorDetail) => {
          advanceOrFail(
            `Não foi possível reproduzir este canal em MPEG-TS (${String(errorType)}: ${String(errorDetail)}).`
          );
        });
        player.load();
        const playPromise = player.play();
        if (playPromise && typeof (playPromise as Promise<void>).catch === 'function') {
          (playPromise as Promise<void>).catch(() => {});
        }
      } else if (activeEngine === 'hls' && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          progressive: true,
          lowLatencyMode: false,
          startFragPrefetch: true,
          liveSyncDurationCount: 5,
          liveMaxLatencyDurationCount: 10,
          maxBufferLength: 60,
          maxMaxBufferLength: 120,
          backBufferLength: 30,
          maxBufferHole: 1.0,
          highBufferWatchdogPeriod: 3,
          nudgeMaxRetry: 10,
          manifestLoadingTimeOut: 12_000,
          levelLoadingTimeOut: 12_000,
          fragLoadingTimeOut: 25_000,
          manifestLoadingMaxRetry: 1,
          fragLoadingMaxRetry: 4,
          fragLoadingRetryDelay: 500,
        });
        hlsRef.current = hls;
        hls.loadSource(playUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          if (cancelled) return;
          const levels = data.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`,
          }));
          setQualityLevels(levels);
          if (item.startAtSec && item.startAtSec > 5 && item.section !== 'live') {
            video.currentTime = item.startAtSec;
          }
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (cancelled || !data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryCount < 3) {
            mediaRecoveryCount += 1;
            hls.recoverMediaError();
            return;
          }
          const detail = data.response?.code
            ? `HTTP ${data.response.code}`
            : String(data.details || data.type);
          advanceOrFail(`Não foi possível abrir o fluxo HLS (${detail}).`);
        });
      } else {
        video.src = playUrl;
        video.onloadedmetadata = () => {
          if (item.startAtSec && item.startAtSec > 5 && item.section !== 'live') {
            video.currentTime = item.startAtSec;
          }
        };
        video.play().catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar reprodutor.';
      advanceOrFail(msg);
    }

    let waitingTimer: number | null = null;
    const clearWaitingTimer = () => {
      if (waitingTimer !== null) {
        window.clearTimeout(waitingTimer);
        waitingTimer = null;
      }
    };
    const onReady = () => {
      clearWaitingTimer();
      if (!cancelled) setLoading(false);
    };
    const onWaiting = () => {
      clearWaitingTimer();
      waitingTimer = window.setTimeout(() => {
        if (!cancelled) setLoading(true);
      }, 450);
    };
    const onError = () => {
      if (activeEngine === 'native') {
        advanceOrFail('Formato de mídia não suportado pelo navegador ou servidor indisponível.');
      }
    };

    video.addEventListener('playing', onReady);
    video.addEventListener('canplay', onReady);
    video.addEventListener('timeupdate', onReady);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('error', onError);

    return () => {
      cancelled = true;
      clearWaitingTimer();
      video.removeEventListener('playing', onReady);
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('timeupdate', onReady);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('error', onError);
      cleanup();
    };
  }, [currentAttempt, attemptIndex, attempts.length, item.key, item.section, item.startAtSec, reloadNonce]);

  // Salva progresso periodicamente (a cada 12s)
  useEffect(() => {
    if (!onProgress) return;
    const timer = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused || Number.isNaN(v.currentTime)) return;
      const dur = Number.isFinite(v.duration) ? v.duration : 0;
      onProgress(v.currentTime, dur);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [onProgress]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  };

  const handleQualityChange = (idx: number) => {
    setCurrentLevel(idx);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = idx;
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col bg-[#06070B]/98 backdrop-blur-xl"
    >
      {/* Barra superior */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/50 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          {item.posterUrl ? (
            <img
              src={item.posterUrl}
              alt={item.title}
              className="h-10 w-10 rounded-lg bg-white/5 object-contain p-1"
            />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400">
              <Radio className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {item.section === 'live' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-red-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
                  Ao Vivo
                </span>
              )}
              <h2 className="truncate font-display text-base font-bold text-[#FFF6EE] sm:text-lg">
                {item.title}
              </h2>
            </div>
            <p className="truncate text-xs text-white/60">
              {nowProgramme
                ? `Agora: ${nowProgramme.title} (${formatClock(nowProgramme.start)} – ${formatClock(nowProgramme.stop)})`
                : item.subtitle || item.categoryName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={enginePreference}
            onChange={(e) => setEnginePreference(e.target.value as EnginePreference)}
            aria-label="Motor de reprodução"
            title="Escolher motor de vídeo"
            className="rounded-lg border border-white/15 bg-[#121622] px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-amber-400"
          >
            <option value="auto">Motor: Auto ({engineUsed.toUpperCase()})</option>
            <option value="hls">Motor: HLS</option>
            <option value="mpegts">Motor: MPEG-TS</option>
            <option value="native">Motor: Nativo</option>
          </select>

          <button
            onClick={() => setUseProxy((v) => !v)}
            title="Alternar túnel HTTPS compatível com servidores HTTP sem CORS"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              useProxy
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {useProxy ? 'Túnel Ativo' : 'Conexão Direta'}
          </button>

          {qualityLevels.length > 1 && (
            <select
              value={currentLevel}
              onChange={(e) => handleQualityChange(Number(e.target.value))}
              aria-label="Qualidade do vídeo"
              className="rounded-lg border border-white/15 bg-[#121622] px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-amber-400"
            >
              <option value={-1}>Qualidade: Auto</option>
              {qualityLevels.map((q) => (
                <option key={q.index} value={q.index}>
                  {q.label}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={onToggleFavorite}
            className={`rounded-lg border p-2 transition ${
              isFavorite
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-400'
                : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
            }`}
            title={isFavorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
          >
            <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          <button
            onClick={() => {
              const v = videoRef.current;
              if (v) {
                v.muted = !v.muted;
                setMuted(v.muted);
              }
            }}
            className="rounded-lg border border-white/10 bg-white/5 p-2 text-white/70 hover:text-white"
            title={muted ? 'Ativar som' : 'Silenciar'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            onClick={togglePiP}
            className="hidden rounded-lg border border-white/10 bg-white/5 p-2 text-white/70 hover:text-white sm:inline-flex"
            title="Janela flutuante (Picture-in-Picture)"
          >
            <PictureInPicture2 className="h-4 w-4" />
          </button>

          <button
            onClick={toggleFullscreen}
            className="rounded-lg border border-white/10 bg-white/5 p-2 text-white/70 hover:text-white"
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            onClick={onClose}
            className="rounded-lg border border-white/15 bg-white/10 p-2 text-white hover:bg-red-500/30"
            title="Fechar reprodutor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Área do vídeo */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        <video
          ref={videoRef}
          controls
          playsInline
          autoPlay
          className="h-full max-h-full w-full object-contain"
        />

        {loading && !errorMsg && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/45">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-amber-500/30 border-t-amber-400" />
            <span className="text-sm font-medium text-white/80">
              Conectando transmissão ({statusLabel})...
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="absolute inset-x-4 mx-auto max-w-lg rounded-2xl border border-red-500/40 bg-[#141118]/95 p-6 text-center shadow-2xl"
          >
            <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-400" />
            <h3 className="font-display text-lg font-bold text-white">Falha ao reproduzir</h3>
            <p className="mt-2 text-sm text-white/70">{errorMsg}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-black hover:bg-amber-400"
              >
                <RefreshCw className="h-4 w-4" />
                Tentar novamente
              </button>
              <button
                onClick={() => setUseProxy((v) => !v)}
                className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15"
              >
                {useProxy ? 'Testar conexão direta' : 'Usar túnel compatível'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Rodapé com grade EPG Agora / A seguir */}
      {(nowProgramme || nextProgramme) && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 bg-[#0D1018] px-5 py-3 text-xs">
          {nowProgramme && (
            <div className="min-w-0 flex-1">
              <span className="font-bold uppercase tracking-wider text-amber-400">Agora · </span>
              <span className="font-semibold text-white">{nowProgramme.title}</span>
              {nowProgramme.desc && (
                <p className="mt-0.5 line-clamp-1 text-white/60">{nowProgramme.desc}</p>
              )}
            </div>
          )}
          {nextProgramme && (
            <div className="shrink-0 text-white/70">
              <span className="font-semibold text-white/90">A seguir ({formatClock(nextProgramme.start)}): </span>
              {nextProgramme.title}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
