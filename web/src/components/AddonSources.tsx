import React,{useState,useRef,useEffect} from 'react';
import {Plus,Trash2,Play,Search,ArrowLeft,Loader2} from 'lucide-react';
import type {PlayableItem} from '../types/iptv';
import {addonStorageKey} from '../lib/addonStorage';
type Kind='movie'|'series';
interface Extra {name:string;isRequired:boolean;options:string[]}
interface Catalog {id:string;type:Kind;name:string;extra:Extra[];unsupportedRequired:boolean}
interface Manifest {id:string;name:string;version:string;description:string;catalogs:Catalog[];meta:boolean;configurationRequired:boolean}
interface Addon {url:string;manifest:Manifest}
interface Entry {id:string;type:Kind;name:string;description:string;poster:string;releaseInfo:string;videos?:{id:string;title:string;season?:number;episode?:number}[]}
interface Stream {url:string;title:string}
async function get<T>(manifestUrl:string,resource:string,type?:Kind,id?:string,extra?:object,signal?:AbortSignal):Promise<T> {
  const response=await fetch('/api/addons',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({manifestUrl,resource,type,id,extra}),signal});
  if(!response.ok) throw Error('Não foi possível acessar o add-on. Verifique a URL, a configuração ou tente mais tarde.');
  return response.json();
}
const field='w-full rounded-xl border border-white/15 bg-[#0D1018] px-3 py-2 text-sm text-white';
const button='cinema-secondary';
export function AddonSources({scope,onPlay}:{scope:string;onPlay:(item:PlayableItem)=>void}){
  const storageKey=addonStorageKey(scope);
  const [addons,setAddons]=useState<Addon[]>(()=>{try{return JSON.parse(localStorage.getItem(storageKey)||'[]')}catch{return []}});
  const [url,setUrl]=useState('');
  const [approved,setApproved]=useState(false);
  const [addon,setAddon]=useState<Addon>();
  const [catalog,setCatalog]=useState<Catalog>();
  const [entries,setEntries]=useState<Entry[]>([]);
  const [detail,setDetail]=useState<Entry>();
  const [streams,setStreams]=useState<Stream[]>([]);
  const [streamEntry,setStreamEntry]=useState<{id:string;title:string}>();
  const [query,setQuery]=useState('');
  const [genre,setGenre]=useState('');
  const [offset,setOffset]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function request<T>(fn:(s:AbortSignal)=>Promise<T>, accept:(result:T)=>void){
    active.current?.abort();const c=new AbortController();active.current=c;setBusy(true);setError('');
    try{const value=await fn(c.signal);if(!c.signal.aborted)accept(value)}catch{if(!c.signal.aborted)setError('Não foi possível concluir. Confira a configuração do add-on e tente novamente.')}finally{if(!c.signal.aborted)setBusy(false);}
  }
  function store(next:Addon[]){try{localStorage.setItem(storageKey,JSON.stringify(next));setAddons(next)}catch{setError('Não foi possível salvar no navegador.');}}
  function reset(){active.current?.abort();setBusy(false);setAddon(undefined);setCatalog(undefined);setEntries([]);setDetail(undefined);setStreamEntry(undefined);setStreams([]);setError('');}
  function install(e:React.FormEvent){e.preventDefault();if(!approved||addons.length>=20)return;
    const candidate=url.trim();request(s=>get<Manifest>(candidate,'manifest',undefined,undefined,undefined,s),manifest=>{
      if(manifest.configurationRequired){setError('Este manifesto exige configuração. Use a URL HTTPS de manifesto já configurada fornecida pelo add-on.');return;}
      store([...addons.filter(a=>a.url!==candidate),{url:candidate,manifest}]);setUrl('');setApproved(false);
    });
  }
  function loadCatalog(a:Addon,c:Catalog,start=0,q=query,g=genre){
    if(c.unsupportedRequired || c.extra.some(e=>e.isRequired&&((e.name==='search'&&!q.trim())||(e.name==='genre'&&!g)))){setError('Preencha os filtros obrigatórios para consultar este catálogo.');return;}
    const supported=(name:string)=>c.extra.some(e=>e.name===name);
    request(s=>get<{metas:Entry[]}>(a.url,'catalog',c.type,c.id,{search:supported('search')?q:undefined,genre:supported('genre')?g:undefined,skip:supported('skip')?start:undefined},s),result=>{
      setEntries(old=>start?[...old,...result.metas.filter(m=>!old.some(o=>o.id===m.id))]:result.metas);setOffset(start+result.metas.length);setHasMore(supported('skip')&&start+result.metas.length<=10000&&result.metas.some(m=>!start||!entries.some(old=>old.id===m.id)));
    });
  }
  function selectCatalog(c:Catalog){if(!addon)return;setCatalog(c);setEntries([]);setDetail(undefined);setStreamEntry(undefined);setStreams([]);setQuery('');setGenre('');setOffset(0);setHasMore(false);loadCatalog(addon,c,0,'','');}
  function open(entry:Entry){if(!addon)return;setDetail(entry);setStreamEntry(undefined);setStreams([]);if(addon.manifest.meta)request(s=>get<{meta:Entry|null}>(addon.url,'meta',entry.type,entry.id,undefined,s),result=>{if(result.meta)setDetail(result.meta)});}
  function resolve(entry:Entry,id=entry.id,title=entry.name){if(!addon)return;setStreams([]);setStreamEntry({id,title});request(s=>get<{streams:Stream[]}>(addon.url,'stream',entry.type,id,undefined,s),result=>setStreams(result.streams));}
  const hasSearch=catalog?.extra.some(e=>e.name==='search');
  const genreExtra=catalog?.extra.find(e=>e.name==='genre');
  const genres=genreExtra?.options||[];
  const shown=hasSearch?entries:entries.filter(e=>e.name.toLowerCase().includes(query.toLowerCase()));
  return <section className="stage-card rounded-2xl p-5 space-y-4 lg:col-span-2">
    <h2 className="font-display text-base font-bold text-white">Add-ons compatíveis com Stremio</h2>
    <p className="text-xs text-white/60">Adicione um manifesto HTTPS de sua confiança, para mídia autorizada. Apenas reprodução HTTP(S) direta; sem torrents. As consultas do manifesto não seguem redirecionamentos a outros domínios. Os add-ons ficam neste navegador, separados por conta e perfil, sem sincronizar URLs de configuração, histórico ou favoritos.</p>
    <form className="space-y-2" onSubmit={install}>
      <label className="block text-xs text-white/70" htmlFor="addon-url">URL do manifest.json</label>
      <div className="flex gap-2"><input id="addon-url" className={field} value={url} onChange={e=>{setUrl(e.target.value);setApproved(false)}} type="url" required placeholder="https://addon.exemplo/manifest.json" autoComplete="off"/><button className={button} disabled={busy||!approved||addons.length>=20}><Plus size={16}/> Instalar</button></div>
      <label className="flex gap-2 text-xs text-white/70"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> Confio neste add-on e tenho autorização para reproduzir seu conteúdo.</label>
    </form>
    <div className="flex flex-wrap gap-2">{addons.map(a=><div key={a.url} className="flex items-center gap-1"><button className={button} onClick={()=>{reset();setAddon(a)}}>{a.manifest.name}</button><button className={button} aria-label={'Remover '+a.manifest.name} onClick={()=>{if(addon?.url===a.url)reset();store(addons.filter(x=>x.url!==a.url))}}><Trash2 size={16}/></button></div>)}</div>
    {addon&&<><div className="flex items-center gap-2"><button className={button} onClick={reset}><ArrowLeft size={16}/> Add-ons</button><h3 className="font-bold text-white">{addon.manifest.name}</h3></div>
      <div className="flex flex-wrap gap-2">{addon.manifest.catalogs.map(c=><button key={c.type+':'+c.id} className={button} disabled={busy} onClick={()=>selectCatalog(c)}>{c.name} · {c.type==='movie'?'Filmes':'Séries'}</button>)}</div>
      {catalog&&<><form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();setDetail(undefined);setStreams([]);loadCatalog(addon,catalog,0);}}><input aria-label="Pesquisar catálogo" className={field} value={query} onChange={e=>setQuery(e.target.value)} placeholder={hasSearch?'Pesquisar em todo catálogo':'Filtrar resultados carregados'}/>{genreExtra&&genres.length>0&&<select aria-label="Gênero" className={field} value={genre} onChange={e=>setGenre(e.target.value)}><option value="">Todos os gêneros</option>{genres.map(g=><option key={g}>{g}</option>)}</select>}{genreExtra&&!genres.length&&<input aria-label="Gênero" className={field} value={genre} onChange={e=>setGenre(e.target.value)} placeholder="Gênero"/>}<button disabled={busy||!hasSearch&&!genreExtra} className={button}><Search size={16}/> Consultar</button></form>
        {!detail&&<><div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">{shown.map(e=><button className="rounded-xl border border-white/10 overflow-hidden bg-black/30 text-left hover:border-amber-400" key={e.id} onClick={()=>open(e)}>{e.poster?<img src={e.poster} referrerPolicy="no-referrer" alt="" className="aspect-[2/3] w-full object-cover" loading="lazy"/>:<div className="aspect-[2/3] bg-white/5 grid place-items-center"><Play size={25}/></div>}<span className="block text-sm font-bold text-white p-2">{e.name}</span></button>)}</div>{!busy&&!shown.length&&<p className="text-white/60 text-sm">Nenhum título carregado.</p>}{hasMore&&<button className={button} disabled={busy} onClick={()=>loadCatalog(addon,catalog,offset)}>Carregar mais</button>}</>}
        {detail&&<div className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-3"><button className={button} onClick={()=>{active.current?.abort();setBusy(false);setDetail(undefined);setStreams([])}}><ArrowLeft size={16}/> Catálogo</button><h3 className="font-bold text-lg">{detail.name}</h3><p className="text-sm text-white/70">{detail.description||'Sinopse não disponível.'}</p>
          {detail.type==='movie'?<button className="cinema-primary" disabled={busy} onClick={()=>resolve(detail)}><Play size={16}/> Consultar reprodução</button>:<div className="flex flex-wrap gap-2">{detail.videos?.map(v=><button key={v.id} className={button} disabled={busy} onClick={()=>resolve(detail,v.id,v.title)}>{v.season!==undefined?'T'+v.season+' E'+(v.episode??'?')+' · ':''}{v.title}</button>)}{!detail.videos?.length&&!busy&&<p>O add-on não disponibilizou os episódios.</p>}</div>}
          {streamEntry&&<><h4 className="text-sm font-bold">Opções de reprodução direta</h4>{!streams.length&&!busy&&<p className="text-white/60 text-xs">Nenhuma opção HTTP(S) compatível sem configuração adicional.</p>}{streams.map((stream,i)=><button className={button} key={i} onClick={()=>onPlay({key:'addon:'+addon.manifest.id+':'+streamEntry.id,section:detail.type,title:detail.name+(detail.type==='series'?' — '+streamEntry.title:''),posterUrl:'',streamUrl:stream.url,categoryName:addon.manifest.name,tvgId:'',directOnly:true})}><Play size={16}/> {stream.title}</button>)}</>}
        </div>}
      </>}
    </>}
    {busy&&<p className="text-xs text-white/70 flex gap-2"><Loader2 className="animate-spin" size={16}/> Consultando o add-on…</p>}
    {error&&<p role="alert" className="rounded-lg p-3 bg-red-500/10 text-red-200 text-xs">{error}</p>}
  </section>
}
