import React, { useMemo, useState } from 'react';
import { ArrowRight, Clapperboard, Film, Heart, Play, Plus, Radio, Tv, Search, Layers } from 'lucide-react';
import type { FavoriteItem, LiveChannel, SeriesItem, VodMovie, WatchProgress } from '../types/iptv';
import { formatMinutes, progressPercent } from '../lib/uiLayout';

interface Props {
  movies: VodMovie[]; series: SeriesItem[]; channels: LiveChannel[];
  recent: WatchProgress[]; favorites: FavoriteItem[]; query: string;
  onAddSource: () => void; onGuide: () => void; onBrowse: (section: 'movies' | 'series' | 'live' | 'favorites' | 'addons') => void;
  onMovie: (movie: VodMovie) => void; onMovieDetails: (movie: VodMovie) => void;
  onSeries: (series: SeriesItem) => void; onChannel: (channel: LiveChannel) => void;
  onResume: (item: WatchProgress) => void; onFavorite: (item: FavoriteItem) => void;
}

function Rail({ title, children, onMore }: { title: string; children: React.ReactNode; onMore?: () => void }) {
  return <section className="cinema-rail"><div className="rail-heading"><h2>{title}</h2>{onMore && <button className="rail-more" onClick={onMore} aria-label={`Ver todos: ${title}`}><span>Ver todos</span><ArrowRight size={19}/></button>}</div><div className="rail-scroll">{children}</div></section>;
}
function Art({ src, title, channel = false }: { src?: string; title: string; channel?: boolean }) {
  return src ? <img src={src} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} className={channel ? 'contain-art' : 'cover-art'}/> : <div role="img" aria-label={title} className="art-placeholder">{channel ? <Tv size={30}/> : <Film size={30}/>}</div>;
}
export default function CinematicHome(p: Props) {
  const [heroIndex, setHeroIndex] = useState(0);
  const heroes = useMemo(() => {
    const catalog: Array<{ kind: 'movie'; item: VodMovie } | { kind: 'series'; item: SeriesItem }> = [];
    for (const m of p.movies.slice(0, 8)) catalog.push({ kind: 'movie', item: m });
    for (const s of p.series.slice(0, 4)) catalog.push({ kind: 'series', item: s });
    return [...catalog.filter(h => h.item.poster), ...catalog.filter(h => !h.item.poster)].slice(0, 6);
  }, [p.movies, p.series]);
  const hero = heroes[heroIndex % Math.max(1, heroes.length)];
  const hasContent = p.movies.length + p.series.length + p.channels.length > 0;
  const q = p.query.trim().toLocaleLowerCase('pt-BR');
  const movies = q ? p.movies.filter(m => `${m.name} ${m.category}`.toLocaleLowerCase('pt-BR').includes(q)) : p.movies;
  const series = q ? p.series.filter(s => `${s.name} ${s.category}`.toLocaleLowerCase('pt-BR').includes(q)) : p.series;
  const channels = q ? p.channels.filter(c => `${c.name} ${c.category}`.toLocaleLowerCase('pt-BR').includes(q)) : p.channels;
  const recent = p.recent.filter(x => x.section !== 'live').slice(0, 16);
  const favChannels = p.favorites.filter(x => x.section === 'live');
  const favOther = p.favorites.filter(x => x.section !== 'live');
  return <div className="cinematic-home">
    {!q && (hero ? <section className="cinema-hero" aria-label="Destaque do seu catálogo">
      {hero.item.poster && <img key={hero.item.key} className="hero-backdrop" alt="" src={hero.item.poster} decoding="async" onError={e => { e.currentTarget.style.display='none'; }}/>}
      <div className="hero-shade"/>
      <div className="hero-content"><p className="eyebrow">Destaque · {hero.kind === 'movie' ? 'Filmes' : 'Séries'}</p>
        <h1>{hero.item.name}</h1><div className="hero-meta"><span>{hero.kind === 'movie' ? hero.item.year : hero.item.releaseDate?.slice(0,4)}</span><span>{hero.item.category}</span>{hero.item.rating && <strong>★ {hero.item.rating}</strong>}</div>
        {hero.item.plot && <p className="hero-description">{hero.item.plot}</p>}
        <div className="hero-actions"><button className="cinema-primary" onClick={() => hero.kind === 'movie' ? p.onMovie(hero.item) : p.onSeries(hero.item)}><Play size={20} fill="currentColor"/> {hero.kind === 'movie' ? 'Assistir' : 'Ver episódios'}</button><button className="cinema-secondary" onClick={() => hero.kind === 'movie' ? p.onMovieDetails(hero.item) : p.onSeries(hero.item)}>Mais detalhes</button></div>
        <div className="hero-dots" aria-label="Selecionar destaque">{heroes.map((h,i) => <button key={h.item.key} onClick={() => setHeroIndex(i)} aria-label={`Destaque ${i+1}: ${h.item.name}`} aria-pressed={i===heroIndex % heroes.length} />)}</div>
      </div>
    </section> : <section className="cinema-hero empty-hero"><div className="hero-shade"/><div className="hero-orb" aria-hidden="true"><Play fill="currentColor"/></div><div className="hero-content"><p className="eyebrow">NexusTV · Seu entretenimento, do seu jeito</p><h1>{hasContent ? 'O que vamos assistir?' : 'A sua TV começa aqui.'}</h1><p className="hero-description">{hasContent ? 'Explore os canais das suas fontes com o guia de programação integrado.' : 'Adicione uma fonte IPTV de sua preferência para reunir TV ao vivo, filmes e séries em uma única experiência.'}</p><div className="hero-actions"><button className="cinema-primary" onClick={hasContent ? () => p.onBrowse('live') : p.onAddSource}>{hasContent ? <Tv size={20}/> : <Plus size={20}/>} {hasContent ? 'TV ao vivo' : 'Adicionar fonte'}</button><button className="cinema-secondary" onClick={p.onGuide}>Guia EPG Brasil</button></div></div></section>)}
    {q && <h1 className="search-title"><Search size={24}/> Resultados para “{p.query}”</h1>}
    {!q && recent.length > 0 && <Rail title="Continuar assistindo">{recent.map(h => <button key={h.id} className="media-tile wide-tile" onClick={() => p.onResume(h)}><div className="tile-art"><Art src={h.posterUrl} title={h.title}/><div className="tile-progress"><span style={{width:`${progressPercent(h.positionSec,h.durationSec)}%`}}/></div></div><strong>{h.title}</strong><span>{h.durationSec > h.positionSec ? `${formatMinutes(h.durationSec-h.positionSec)} restantes` : 'Assistido recentemente'}</span></button>)}</Rail>}
    {!q && favChannels.length > 0 && <Rail title="Canais favoritos" onMore={() => p.onBrowse('favorites')}>{favChannels.slice(0,20).map(f => <button key={f.id} className="channel-tile" onClick={() => p.onFavorite(f)}><div className="channel-art"><Art src={f.posterUrl} title={f.title} channel/></div><strong>{f.title}</strong></button>)}</Rail>}
    {!q && favOther.length > 0 && <Rail title="Minha lista" onMore={() => p.onBrowse('favorites')}>{favOther.slice(0,16).map(f => <button key={f.id} className="media-tile poster-tile" onClick={()=>p.onFavorite(f)}><div className="tile-art"><Art src={f.posterUrl} title={f.title}/></div><strong>{f.title}</strong></button>)}</Rail>}
    {channels.length > 0 && <Rail title={q?'Canais encontrados':'TV ao vivo'} onMore={()=>p.onBrowse('live')}>{channels.slice(0,20).map(c => <button key={c.key} className="channel-tile" onClick={()=>p.onChannel(c)}><div className="channel-art"><Art src={c.logo} title={c.name} channel/></div><strong>{c.name}</strong></button>)}</Rail>}
    {movies.length > 0 && <Rail title={q?'Filmes encontrados':'Filmes da sua biblioteca'} onMore={()=>p.onBrowse('movies')}>{movies.slice(0,20).map(m => <button key={m.key} className="media-tile poster-tile" onClick={()=>p.onMovieDetails(m)}><div className="tile-art"><Art src={m.poster} title={m.name}/>{m.rating&&<span className="tile-badge">★ {m.rating}</span>}</div><strong>{m.name}</strong><span>{m.year || m.category}</span></button>)}</Rail>}
    {series.length > 0 && <Rail title={q?'Séries encontradas':'Séries da sua biblioteca'} onMore={()=>p.onBrowse('series')}>{series.slice(0,20).map(s => <button key={s.key} className="media-tile poster-tile" onClick={()=>p.onSeries(s)}><div className="tile-art"><Art src={s.poster} title={s.name}/>{s.rating&&<span className="tile-badge">★ {s.rating}</span>}</div><strong>{s.name}</strong><span>{s.releaseDate?.slice(0,4)||s.category}</span></button>)}</Rail>}
    {q && !movies.length && !series.length && !channels.length && <div className="ui-empty"><Search size={36}/><h2>Nenhum resultado</h2><p>Tente outro nome ou categoria.</p></div>}
    {!q && <section className="cinema-rail"><div className="rail-heading"><h2>Catálogos de add-ons</h2><button className="rail-more" onClick={()=>p.onBrowse('addons')}><span>Explorar add-ons</span><ArrowRight size={19}/></button></div><button className="cinema-secondary" onClick={()=>p.onBrowse('addons')}><Layers size={20}/> Fontes e catálogos de add-ons</button></section>}
    {!q && !hasContent && <section className="home-empty-actions"><button onClick={()=>p.onBrowse('live')}><Radio/><span>TV ao vivo</span></button><button onClick={()=>p.onBrowse('movies')}><Film/><span>Filmes</span></button><button onClick={()=>p.onBrowse('series')}><Clapperboard/><span>Séries</span></button><button onClick={()=>p.onBrowse('favorites')}><Heart/><span>Favoritos</span></button></section>}
  </div>;
}
