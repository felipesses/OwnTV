import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Link2, Play, RefreshCw, Search, Tv } from 'lucide-react';
import type { EpgDataset, EpgProgramme, LiveChannel } from '../types/iptv';
import { buildEpgIndex, getNowAndNext, resolveChannelEpgId } from '../services/iptv/epgBrasil';
import { floorHalfHour, guideWindow, programmeProgress } from '../lib/uiLayout';

interface EpgGuideViewProps {channels:LiveChannel[];epgDataset:EpgDataset|null;epgLoading:boolean;epgError:string|null;manualOverrides:Record<string,string>;onRefreshEpg:()=>void;onPlayChannel:(channel:LiveChannel)=>void;onAssignManualEpg:(channelKey:string,epgChannelId:string)=>void;}
const STEP=30*60_000, WINDOW=6*STEP, BATCH=42;
const fmtHour=(ms:number)=>new Date(ms).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
const fmtDay=(ms:number)=>new Date(ms).toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'});
const programmeKey=(ch:string,p:EpgProgramme)=>`${ch}:${p.start}:${p.stop}:${p.title}`;

export const EpgGuideView: React.FC<EpgGuideViewProps> = ({channels,epgDataset,epgLoading,epgError,manualOverrides,onRefreshEpg,onPlayChannel,onAssignManualEpg}) => {
  const [nowMs,setNowMs]=useState(Date.now());
  const [start,setStart]=useState(()=>floorHalfHour(Date.now()));
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('Todas');
  const [onlyMatched,setOnlyMatched]=useState(false);
  const [limit,setLimit]=useState(BATCH);
  const [selected,setSelected]=useState<{channelKey:string;key?:string}|null>(null);
  const [linkingChannel,setLinkingChannel]=useState<LiveChannel|null>(null);
  const [guideSearch,setGuideSearch]=useState('');
  const end=start+WINDOW;
  useEffect(()=>{const t=window.setInterval(()=>setNowMs(Date.now()),30_000);return()=>window.clearInterval(t);},[]);
  const epgIndex=useMemo(()=>epgDataset?buildEpgIndex(epgDataset):null,[epgDataset]);
  const categories=useMemo(()=>['Todas',...new Set(channels.map(c=>c.category).filter(c=>c!=='Todas'))],[channels]);
  const mapped=useMemo(()=>channels.map(channel=>({channel,epgId:epgIndex?resolveChannelEpgId(channel,epgIndex,manualOverrides):null})),[channels,epgIndex,manualOverrides]);
  const matchedCount=useMemo(()=>mapped.reduce((n,row)=>n+(row.epgId?1:0),0),[mapped]);
  const matching=useMemo(()=>{
    const q=query.trim().toLocaleLowerCase('pt-BR');
    return mapped.filter(({channel,epgId})=>{
      if(category!=='Todas'&&channel.category!==category)return false;
      if(onlyMatched&&!epgId)return false;
      if(!q||`${channel.name} ${channel.category}`.toLocaleLowerCase('pt-BR').includes(q))return true;
      return (epgId&&epgDataset?.programmesByChannel[epgId]||[]).some(p=>p.start<end&&p.stop>start&&p.title.toLocaleLowerCase('pt-BR').includes(q));
    });
  },[mapped,category,onlyMatched,query,epgDataset,start,end]);
  const displayed=useMemo(()=>matching.slice(0,limit).map(row=>({...row,blocks:guideWindow((row.epgId&&epgDataset?.programmesByChannel[row.epgId])||[],start,end)})),[matching,limit,epgDataset,start,end]);
  const current=displayed.find(row=>row.channel.key===selected?.channelKey)||displayed[0];
  const currentProgramme=current?.blocks.find(b=>programmeKey(current.channel.key,b.programme)===selected?.key)?.programme || (current?getNowAndNext(epgDataset,current.epgId,Math.max(start,Math.min(nowMs,end-1))).now:undefined) || current?.blocks[0]?.programme;
  const guideChannels=useMemo(()=>{
    if(!epgDataset)return [];
    const q=guideSearch.trim().toLocaleLowerCase('pt-BR');
    return epgDataset.channels.filter(c=>epgDataset.programmesByChannel[c.id]?.length&&(!q||c.id.toLocaleLowerCase('pt-BR').includes(q)||c.displayNames.some(n=>n.toLocaleLowerCase('pt-BR').includes(q)))).slice(0,120);
  },[epgDataset,guideSearch]);
  const nowPosition=nowMs>=start&&nowMs<end?(nowMs-start)/WINDOW*100:null;
  const jumpNow=()=>{setStart(floorHalfHour(Date.now()));setSelected(null);};
  const changeWindow=(offset:number)=>{setStart(v=>v+offset);setSelected(null);};
  const changeFilter=()=>{setLimit(BATCH);setSelected(null);};
  return <section className="epg-page" aria-label="Guia de programação">
    <div className="guide-title"><div><p className="eyebrow">Guia EPG Brasil</p><h1>Guia de programação</h1><p className="muted-text">{epgDataset?`${matchedCount} canais da sua lista vinculados · ${epgDataset.channels.length} na grade brasileira`:'Atualize o EPG Brasil para ver a programação.'}</p></div><button className="cinema-primary" onClick={onRefreshEpg} disabled={epgLoading}><RefreshCw className={epgLoading?'animate-spin':''} size={18}/>{epgLoading?'Atualizando…':'Atualizar EPG'}</button></div>
    {epgError&&<p role="alert" className="guide-error">{epgError}</p>}
    {current&&<div className="guide-details"><div className="guide-art">{current.channel.logo?<img src={current.channel.logo} alt=""/>:<Tv size={50}/>}<span>{current.channel.name}</span></div><div className="guide-detail-info"><p className="eyebrow">{currentProgramme&&currentProgramme.start<=nowMs&&currentProgramme.stop>nowMs?'Agora no ar':'Programação'}</p><h2>{currentProgramme?.title||current.channel.name}</h2>{currentProgramme&&<><p>{fmtHour(currentProgramme.start)} – {fmtHour(currentProgramme.stop)} {currentProgramme.rating?`· ${currentProgramme.rating}`:''}</p>{currentProgramme.start<=nowMs&&currentProgramme.stop>nowMs&&<div className="programme-progress"><span style={{width:`${programmeProgress(currentProgramme,nowMs)}%`}}/></div>}<p className="programme-description">{currentProgramme.desc||currentProgramme.subTitle||''}</p></>}{!currentProgramme&&<p className="muted-text">Sem programação disponível neste horário.</p>}<div className="guide-detail-actions"><button className="cinema-primary" onClick={()=>onPlayChannel(current.channel)}><Play size={17} fill="currentColor"/> Assistir canal ao vivo</button>{epgDataset&&<button className="cinema-secondary" onClick={()=>{setLinkingChannel(current.channel);setGuideSearch(current.channel.name.split(' ')[0]||'')}}><Link2 size={17}/> Vincular EPG</button>}</div></div></div>}
    <div className="guide-toolbar"><label className="nexus-search"><Search size={18}/><input aria-label="Buscar no guia" type="search" placeholder="Buscar canal ou programa" value={query} onChange={e=>{setQuery(e.target.value);changeFilter()}}/></label><label className="guide-select"><span>Categoria</span><select value={category} onChange={e=>{setCategory(e.target.value);changeFilter()}}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label className="guide-match"><input type="checkbox" checked={onlyMatched} onChange={e=>{setOnlyMatched(e.target.checked);changeFilter()}}/> Apenas com guia</label></div>
    <div className="guide-period"><button className="cinema-secondary" aria-label="Dia anterior" onClick={()=>changeWindow(-24*60*60_000)}><ChevronLeft size={18}/> Dia</button><button className="cinema-secondary" aria-label="Horário anterior" onClick={()=>changeWindow(-WINDOW)}><ChevronLeft size={18}/></button><strong>{fmtDay(start)} · {fmtHour(start)}</strong><button className="cinema-primary" onClick={jumpNow}>Agora</button><button className="cinema-secondary" aria-label="Próximo horário" onClick={()=>changeWindow(WINDOW)}><ChevronRight size={18}/></button><button className="cinema-secondary" aria-label="Próximo dia" onClick={()=>changeWindow(24*60*60_000)}>Dia <ChevronRight size={18}/></button></div>
    {!displayed.length ? <div className="ui-empty"><CalendarClock size={36}/><h2>{channels.length?'Nenhum canal encontrado':'Nenhum canal carregado'}</h2><p>{channels.length?'Ajuste os filtros para mostrar a programação.':'Adicione uma fonte IPTV para explorar o guia.'}</p></div> : <div className="guide-scroll" role="region" aria-label="Grade de horários, deslize para ver mais" tabIndex={0}><div className="guide-grid"><div className="guide-row guide-header"><div className="guide-channel">Canal</div><div className="guide-time-axis">{Array.from({length:6},(_,i)=><span key={i} style={{left:`${i/6*100}%`}}>{fmtHour(start+i*STEP)}</span>)}{nowPosition!==null&&<b className="guide-now-label" style={{left:`${nowPosition}%`}}>{fmtHour(nowMs)}</b>}</div></div>{displayed.map(row=><div className="guide-row" key={row.channel.key}><button className={`guide-channel guide-channel-button ${current?.channel.key===row.channel.key?'guide-selected':''}`} onClick={()=>setSelected({channelKey:row.channel.key})} aria-label={`Ver programação de ${row.channel.name}`}>{row.channel.logo?<img src={row.channel.logo} alt="" loading="lazy"/>:<Tv size={23}/>}<span>{row.channel.name}</span></button><div className="guide-track">{!row.blocks.length?<span className="guide-no-programme">Sem programação neste horário</span>:row.blocks.map(({programme,left,width},i)=>{const key=programmeKey(row.channel.key,programme);const isSelected=current?.channel.key===row.channel.key&&currentProgramme===programme;return <button key={`${key}:${i}`} title={`${programme.title} · ${fmtHour(programme.start)} – ${fmtHour(programme.stop)}`} className={`guide-programme ${isSelected?'guide-selected':''} ${programme.start<=nowMs&&programme.stop>nowMs?'guide-on-air':''}`} style={{left:`${left}%`,width:`${width}%`}} onClick={()=>setSelected({channelKey:row.channel.key,key})}><strong>{programme.title}</strong><small>{fmtHour(programme.start)} – {fmtHour(programme.stop)}</small></button>})}{nowPosition!==null&&<span className="guide-now-line" style={{left:`${nowPosition}%`}}/>}</div></div>)}</div></div>}
    {matching.length>limit&&<button className="cinema-secondary load-more" onClick={()=>setLimit(v=>v+BATCH)}>Mostrar mais {matching.length-limit} canais</button>}
    {linkingChannel&&epgDataset&&<div className="cinema-dialog-backdrop" role="presentation"><section className="guide-link-dialog" role="dialog" aria-modal="true" aria-label={`Atribuir EPG para ${linkingChannel.name}`}><h2>Atribuir EPG para: {linkingChannel.name}</h2><p className="muted-text">Escolha o canal correspondente na grade brasileira.</p><label className="nexus-search"><Search size={17}/><input autoFocus aria-label="Pesquisar canal no Guia Brasil" value={guideSearch} onChange={e=>setGuideSearch(e.target.value)} placeholder="Pesquisar canal"/></label><div className="guide-link-list">{guideChannels.map(gc=><button key={gc.id} onClick={()=>{onAssignManualEpg(linkingChannel.key,gc.id);setLinkingChannel(null)}}><strong>{gc.displayNames[0]||gc.id}</strong><span>{epgDataset.programmesByChannel[gc.id]?.length||0} programas</span></button>)}{guideChannels.length===0&&<p>Nenhum canal correspondente.</p>}</div><button className="cinema-secondary" onClick={()=>setLinkingChannel(null)}>Cancelar</button></section></div>}
  </section>;
};
