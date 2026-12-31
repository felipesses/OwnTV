import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const channel = { key:'ch-1', sourceId:'fixture', streamId:'1', name:'Canal de teste', category:'Categoria 41',logo:'',tvgId:'demo',tvgName:'demo',streamUrl:'https://example.invalid/test.m3u8' };
const movie = { key:'m-1',sourceId:'fixture',streamId:'2',name:'Filme de teste',category:'Aventura',poster:'',streamUrl:'https://example.invalid/movie.mp4',year:'2026',plot:'Sinopse de teste' };
const recent = {id:'h1',profileId:'default',itemKey:'m-1',section:'movie',title:'Filme de teste',posterUrl:'',streamUrl:movie.streamUrl,positionSec:300,durationSec:3600,updatedAt:1};
const now=Date.now();
const epg={updatedAt:now,sourceLabel:'Fixture',channels:[{id:'demo',displayNames:['demo']}],programmesByChannel:{demo:[{channelId:'demo',title:'Programa atual de teste',start:now-60000,stop:now+3600000},{channelId:'demo',title:'Próximo programa de teste',start:now+3600000,stop:now+7200000}]}};
const noop=()=>{};

test('mockup-inspired views render actual supplied catalog and no invented channels',async()=>{
 const server=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'});
 try {
  const Home=(await server.ssrLoadModule('/src/components/CinematicHome.tsx')).default;
  const Live=(await server.ssrLoadModule('/src/components/LiveTvStage.tsx')).default;
  const { EpgGuideView }=await server.ssrLoadModule('/src/components/EpgGuideView.tsx');
  const {buildEpgIndex}=await server.ssrLoadModule('/src/services/iptv/epgBrasil.ts');
  const callbacks={onAddSource:noop,onGuide:noop,onBrowse:noop,onMovie:noop,onMovieDetails:noop,onSeries:noop,onChannel:noop,onResume:noop,onFavorite:noop};
  const empty=renderToStaticMarkup(createElement(Home,{...callbacks,movies:[],series:[],channels:[],recent:[],favorites:[],query:''}));
  assert.match(empty,/A sua TV começa aqui/);assert.match(empty,/Catálogos de add-ons/);assert.doesNotMatch(empty,/Além do Horizonte|Horizonte News/);
  const home=renderToStaticMarkup(createElement(Home,{...callbacks,movies:[movie],series:[],channels:[channel],recent:[recent],favorites:[],query:''}));
  assert.match(home,/Filme de teste/);assert.match(home,/Continuar assistindo/);assert.match(home,/55 min restantes/);assert.match(home,/Canal de teste/);
  const cats=['Todas',...Array.from({length:50},(_,i)=>`Categoria ${i+1}`)];
  const live=renderToStaticMarkup(createElement(Live,{channels:[channel],categories:cats,selectedCategory:'Todas',onSelectCategory:noop,visibleLimit:60,onMore:noop,favoriteKeys:new Set(),onFavorite:noop,epg,epgIndex:buildEpgIndex(epg),manualOverrides:{},onPreview:noop,onAddSource:noop,onGuide:noop,hasSources:true}));
  assert.match(live,/Categoria 50/);assert.match(live,/Canal de teste/);assert.match(live,/Programa atual de teste/);assert.doesNotMatch(live,/<video/);
  const guide=renderToStaticMarkup(createElement(EpgGuideView,{channels:[channel],epgDataset:epg,epgLoading:false,epgError:null,manualOverrides:{},onRefreshEpg:noop,onPlayChannel:noop,onAssignManualEpg:noop}));
  assert.match(guide,/guide-programme/);assert.match(guide,/Programa atual de teste/);assert.match(guide,/Próximo programa de teste/);assert.match(guide,/Vincular EPG/);
 } finally{await server.close();}
});
