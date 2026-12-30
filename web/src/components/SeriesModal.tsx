import React, { useEffect, useState } from 'react';
import { Loader2, Play, X } from 'lucide-react';
import type { PlaylistSource, SeriesEpisode, SeriesItem } from '../types/iptv';
import { fetchXtreamSeriesEpisodes } from '../services/iptv/xtreamClient';

interface SeriesModalProps {
  series: SeriesItem;
  source: PlaylistSource | undefined;
  onClose: () => void;
  onPlayEpisode: (ep: SeriesEpisode) => void;
}

export const SeriesModal: React.FC<SeriesModalProps> = ({
  series,
  source,
  onClose,
  onPlayEpisode,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [plot, setPlot] = useState(series.plot || '');
  const [episodes, setEpisodes] = useState<SeriesEpisode[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        if (source?.kind === 'xtream') {
          const res = await fetchXtreamSeriesEpisodes(source, series.seriesId);
          if (!active) return;
          setEpisodes(res.episodes);
          if (res.info?.plot) setPlot(res.info.plot);
          if (res.episodes.length > 0) setSelectedSeason(res.episodes[0].season);
        } else {
          // M3U direct fallback
          setEpisodes([
            {
              id: series.key,
              season: 1,
              episodeNum: 1,
              title: series.name,
              streamUrl: series.seriesId,
              poster: series.poster,
            },
          ]);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Erro ao carregar episódios.');
      } finally {
        if (active) setLoading(false);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [series, source]);

  const seasons = Array.from(new Set(episodes.map((e) => e.season))).sort((a, b) => a - b);
  const visibleEpisodes = episodes.filter((e) => e.season === selectedSeason);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="stage-glass flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-start gap-4 border-b border-white/10 p-5">
          {series.poster && (
            <img
              src={series.poster}
              alt={series.name}
              className="h-28 w-20 shrink-0 rounded-xl object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#FFF6EE]">{series.name}</h2>
              <button
                onClick={onClose}
                className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-amber-300">{series.category}</p>
            {plot && <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-white/70">{plot}</p>}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-white/70">
              <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
              Carregando temporadas e episódios...
            </div>
          ) : error ? (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
              {error}
            </div>
          ) : (
            <>
              {seasons.length > 1 && (
                <div className="mb-4 flex flex-wrap gap-2">
                  {seasons.map((s) => (
                    <button
                      key={s}
                      onClick={() => setSelectedSeason(s)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                        selectedSeason === s
                          ? 'bg-amber-500 text-black'
                          : 'border border-white/10 bg-white/5 text-white/75 hover:text-white'
                      }`}
                    >
                      Temporada {s}
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                {visibleEpisodes.map((ep) => (
                  <button
                    key={ep.id}
                    onClick={() => onPlayEpisode(ep)}
                    className="stage-card flex w-full items-center justify-between gap-3 rounded-xl p-3 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-white">
                        T{String(ep.season).padStart(2, '0')}E{String(ep.episodeNum).padStart(2, '0')} · {ep.title}
                      </div>
                      {ep.plot && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-white/60">{ep.plot}</p>
                      )}
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-300">
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Assistir
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
