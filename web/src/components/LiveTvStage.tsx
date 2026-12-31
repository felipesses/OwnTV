import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Heart, Play, Plus, Radio, Tv } from 'lucide-react';
import type { EpgDataset, LiveChannel } from '../types/iptv';
import { getNowAndNext, resolveChannelEpgId, type EpgIndex } from '../services/iptv/epgBrasil';
import { programmeProgress } from '../lib/uiLayout';
import CategoryFilter from './CategoryFilter';

interface Props {
  channels: LiveChannel[]; categories: string[]; selectedCategory: string; onSelectCategory: (x: string) => void;
  visibleLimit: number; onMore: () => void; favoriteKeys: Set<string>; onFavorite: (x: LiveChannel) => void;
  epg: EpgDataset | null; epgIndex: EpgIndex | null; manualOverrides: Record<string,string>;
  playingKey?: string; playingChannel?: LiveChannel; preview?: React.ReactNode; onPreview: (x: LiveChannel) => void; onAddSource: () => void; onGuide: () => void;
  hasSources: boolean;
}
const hour = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
export default function LiveTvStage(p: Props) {
  const [now,setNow]=useState(Date.now());
  const [selectedKey,setSelectedKey]=useState('');
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),30_000); return()=>window.clearInterval(t);},[]);
  const selected = p.playingChannel || p.channels.find(c=>c.key===p.playingKey) || p.channels.find(c=>c.key===selectedKey) || p.channels[0];
  const rows = useMemo(()=>p.channels.slice(0,p.visibleLimit).map(ch=>({ch,...getNowAndNext(p.epg,p.epgIndex?resolveChannelEpgId(ch,p.epgIndex,p.manualOverrides):null,now)})),[p.channels,p.visibleLimit,p.epg,p.epgIndex,p.manualOverrides,now]);
  const current = selected ? getNowAndNext(p.epg,p.epgIndex?resolveChannelEpgId(selected,p.epgIndex,p.manualOverrides):null,now) : {};
  return <section className="live-stage"><div className="live-heading"><h1>TV ao vivo</h1><span>{p.channels.length} canais</span><button className="cinema-secondary" onClick={p.onGuide}>Guia EPG <ArrowRight size={17}/></button></div>
    <div className="live-layout">
      <CategoryFilter key="live-cats" categories={p.categories} selected={p.selectedCategory} onSelect={p.onSelectCategory}/>
      <div className="live-list" aria-label="Lista de canais">
        {p.channels.length === 0 ? <div className="ui-empty"><Tv size={35}/><h2>Nenhum canal encontrado</h2><p>{p.hasSources?'Verifique os filtros ou tente outra categoria.':'Adicione sua própria fonte para assistir.'}</p>{!p.hasSources&&<button onClick={p.onAddSource} className="cinema-primary"><Plus size={18}/> Adicionar fonte</button>}</div> : rows.map(({ch,now:programme},idx)=>{
          const active=selected?.key===ch.key;const pct=programmeProgress(programme,now);
          return <div className={`live-row ${active?'live-row-active':''}`} key={ch.key}><button onFocus={()=>setSelectedKey(ch.key)} onClick={()=>{setSelectedKey(ch.key);p.onPreview(ch)}} className="channel-row-button" aria-label={`Assistir ${ch.name}`} aria-current={active?'true':undefined}><span className="channel-number">{String(idx+1).padStart(2,'0')}</span><span className="live-logo">{ch.logo?<img src={ch.logo} alt="" loading="lazy" onError={e=>{e.currentTarget.style.display='none'}}/>:<Tv size={24}/>}</span><span className="live-row-info"><strong>{ch.name}</strong><span>{programme?.title || ch.category}</span>{programme&&<span className="mini-progress"><i style={{width:`${pct}%`}}/></span>}</span></button><button className={`row-favorite ${p.favoriteKeys.has(ch.key)?'is-fav':''}`} title={p.favoriteKeys.has(ch.key)?'Remover dos favoritos':'Favoritar'} aria-label={`${p.favoriteKeys.has(ch.key)?'Remover dos favoritos':'Favoritar'} ${ch.name}`} onClick={()=>p.onFavorite(ch)}><Heart size={19} fill={p.favoriteKeys.has(ch.key)?'currentColor':'none'}/></button></div>
        })}
        {p.channels.length>p.visibleLimit&&<button className="cinema-secondary load-more" onClick={p.onMore}>Carregar mais ({p.channels.length-p.visibleLimit})</button>}
      </div>
      <aside className="live-preview" aria-label="Prévia do canal e programação">
        {p.preview || <div className="preview-placeholder"><div className="preview-placeholder-art">{selected?.logo?<img src={selected.logo} alt=""/>:<Radio size={44}/>}</div><span>{selected?.name || 'Sua TV ao vivo'}</span>{selected&&<button className="cinema-primary" onClick={()=>p.onPreview(selected)}><Play size={19} fill="currentColor"/> Assistir</button>}</div>}
        {selected&&<div className="programme-panel"><div className="eyebrow">{current.now ? 'EM EXIBIÇÃO' : 'CANAL SELECIONADO'}</div><h2>{current.now?.title || selected.name}</h2>{current.now&&<><p>{hour(current.now.start)} – {hour(current.now.stop)}</p><div className="programme-progress"><span style={{width:`${programmeProgress(current.now,now)}%`}}/></div>{current.now.desc&&<p className="programme-description">{current.now.desc}</p>}</>}{!current.now&&<p className="muted-text">Sem programação vinculada agora.</p>}{current.next&&<div className="next-programme"><strong>A seguir</strong><div><b>{current.next.title}</b><span>{hour(current.next.start)} – {hour(current.next.stop)}</span></div></div>}</div>}
      </aside>
    </div>
  </section>;
}
