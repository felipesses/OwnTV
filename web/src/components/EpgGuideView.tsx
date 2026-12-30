import React, { useMemo, useState } from 'react';
import { CalendarClock, Link2, Play, RefreshCw, Search, Tv } from 'lucide-react';
import type { EpgDataset, LiveChannel } from '../types/iptv';
import { buildEpgIndex, getNowAndNext, resolveChannelEpgId } from '../services/iptv/epgBrasil';

interface EpgGuideViewProps {
  channels: LiveChannel[];
  epgDataset: EpgDataset | null;
  epgLoading: boolean;
  epgError: string | null;
  manualOverrides: Record<string, string>;
  onRefreshEpg: () => void;
  onPlayChannel: (channel: LiveChannel) => void;
  onAssignManualEpg: (channelKey: string, epgChannelId: string) => void;
}

function fmtHour(ms: number): string {
  return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const EpgGuideView: React.FC<EpgGuideViewProps> = ({
  channels,
  epgDataset,
  epgLoading,
  epgError,
  manualOverrides,
  onRefreshEpg,
  onPlayChannel,
  onAssignManualEpg,
}) => {
  const [query, setQuery] = useState('');
  const [onlyMatched, setOnlyMatched] = useState(false);
  const [linkingChannel, setLinkingChannel] = useState<LiveChannel | null>(null);
  const [guideSearch, setGuideSearch] = useState('');

  const epgIndex = useMemo(() => (epgDataset ? buildEpgIndex(epgDataset) : null), [epgDataset]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{
      channel: LiveChannel;
      epgId: string | null;
      now?: ReturnType<typeof getNowAndNext>['now'];
      next?: ReturnType<typeof getNowAndNext>['next'];
    }> = [];

    for (const ch of channels) {
      const epgId = epgIndex ? resolveChannelEpgId(ch, epgIndex, manualOverrides) : null;
      if (onlyMatched && !epgId) continue;
      const { now, next } = getNowAndNext(epgDataset, epgId);
      if (q) {
        const hay = `${ch.name} ${ch.category} ${now?.title || ''} ${next?.title || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      list.push({ channel: ch, epgId, now, next });
      if (list.length >= 120) break;
    }
    return list;
  }, [channels, epgDataset, epgIndex, manualOverrides, onlyMatched, query]);

  const filteredGuideChannels = useMemo(() => {
    if (!epgDataset) return [];
    const q = guideSearch.trim().toLowerCase();
    return epgDataset.channels
      .filter((c) => {
        if (!epgDataset.programmesByChannel[c.id]?.length) return false;
        if (!q) return true;
        return c.id.toLowerCase().includes(q) || c.displayNames.some((d) => d.toLowerCase().includes(q));
      })
      .slice(0, 60);
  }, [epgDataset, guideSearch]);

  const matchedCount = useMemo(() => {
    if (!epgIndex) return 0;
    let count = 0;
    for (const ch of channels) {
      if (resolveChannelEpgId(ch, epgIndex, manualOverrides)) count++;
    }
    return count;
  }, [channels, epgIndex, manualOverrides]);

  return (
    <div className="space-y-5">
      <div className="stage-glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-lg font-bold text-[#FFF6EE]">Guia de Programação (EPG Brasil)</h2>
          </div>
          <p className="mt-0.5 text-xs text-white/65">
            {epgDataset
              ? `${epgDataset.sourceLabel} · ${epgDataset.channels.length} canais na grade · ${matchedCount} canais da sua lista vinculados`
              : 'Carregue o Guia EPG Brasil em 1 clique para ver o que está passando agora e a seguir.'}
          </p>
        </div>
        <button
          onClick={onRefreshEpg}
          disabled={epgLoading}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-black transition hover:bg-amber-400 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${epgLoading ? 'animate-spin' : ''}`} />
          {epgLoading ? 'Atualizando guia...' : 'Atualizar EPG Brasil'}
        </button>
      </div>

      {epgError && (
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
          {epgError}
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar canal ou programa em exibição..."
            className="w-full rounded-xl border border-white/10 bg-[#141824] py-2.5 pl-9 pr-4 text-sm text-white placeholder:text-white/40 outline-none focus:border-amber-400"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-[#141824] px-3.5 py-2.5 text-xs font-medium text-white/80">
          <input
            type="checkbox"
            checked={onlyMatched}
            onChange={(e) => setOnlyMatched(e.target.checked)}
            className="accent-amber-500"
          />
          Mostrar apenas canais com guia
        </label>
      </div>

      {channels.length === 0 ? (
        <div className="stage-card rounded-2xl p-8 text-center">
          <Tv className="mx-auto mb-3 h-10 w-10 text-white/30" />
          <h3 className="font-display text-base font-bold text-white">Nenhum canal carregado</h3>
          <p className="mt-1 text-sm text-white/60">
            Adicione uma fonte Xtream Codes ou lista M3U na aba Fontes para visualizar a programação dos seus canais.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {rows.map(({ channel, epgId, now, next }) => {
            const pct =
              now && now.stop > now.start
                ? Math.min(100, Math.max(0, ((Date.now() - now.start) / (now.stop - now.start)) * 100))
                : 0;
            return (
              <div
                key={channel.key}
                className="stage-card flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {channel.logo ? (
                    <img
                      src={channel.logo}
                      alt={channel.name}
                      loading="lazy"
                      className="h-12 w-12 shrink-0 rounded-xl bg-white/5 object-contain p-1.5"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/5 text-amber-400">
                      <Tv className="h-5 w-5" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate font-semibold text-[#FFF6EE]">{channel.name}</h3>
                      <span className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-white/55">
                        {channel.category}
                      </span>
                      {epgId && (
                        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          Guia: {epgId}
                        </span>
                      )}
                    </div>

                    {now ? (
                      <div className="mt-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-semibold text-amber-300">
                            {fmtHour(now.start)} – {fmtHour(now.stop)} · {now.title}
                          </span>
                          {now.rating && (
                            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold">
                              {now.rating}
                            </span>
                          )}
                        </div>
                        {now.desc && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-white/60">{now.desc}</p>
                        )}
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div className="h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-white/45">
                        Sem programação vinculada no momento.
                      </p>
                    )}

                    {next && (
                      <p className="mt-1.5 truncate text-xs text-white/55">
                        A seguir ({fmtHour(next.start)}): <span className="text-white/80">{next.title}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {epgDataset && (
                    <button
                      onClick={() => {
                        setLinkingChannel(channel);
                        setGuideSearch(channel.name.split(' ')[0] || '');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:border-amber-400/50 hover:text-white"
                      title="Atribuir canal do Guia manualmente"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Atribuir EPG
                    </button>
                  )}
                  <button
                    onClick={() => onPlayChannel(channel)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-500 hover:text-black"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Assistir
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal para atribuição manual de canal EPG */}
      {linkingChannel && epgDataset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="stage-glass w-full max-w-lg rounded-2xl p-5 shadow-2xl">
            <h3 className="font-display text-base font-bold text-white">
              Atribuir EPG para: {linkingChannel.name}
            </h3>
            <p className="mt-1 text-xs text-white/60">
              Escolha o canal correspondente na grade brasileira (EPG-Scrapper-BR).
            </p>
            <input
              type="search"
              value={guideSearch}
              onChange={(e) => setGuideSearch(e.target.value)}
              placeholder="Pesquisar canal no Guia Brasil..."
              className="mt-3 w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
            />
            <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {filteredGuideChannels.map((gc) => (
                <button
                  key={gc.id}
                  onClick={() => {
                    onAssignManualEpg(linkingChannel.key, gc.id);
                    setLinkingChannel(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-white/5 bg-white/5 px-3 py-2 text-left text-sm text-white hover:border-amber-400/50 hover:bg-amber-500/15"
                >
                  <span className="truncate font-medium">{gc.id}</span>
                  <span className="text-xs text-white/50">
                    {epgDataset.programmesByChannel[gc.id]?.length || 0} programas
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setLinkingChannel(null)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-white/80 hover:text-white"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
