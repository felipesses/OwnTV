type Engine='native'|'hls'|'mpegts';
// Keep the supplied URL unchanged and never route add-on media through the server proxy.
export function directPlaybackAttempts(url:string, preference:'auto'|Engine, supported:(engine:Engine)=>boolean) {
  const order:Engine[] = preference==='auto' ? (/\.m3u8?(?:\?|$)/i.test(url)?['hls','native']:['native','hls','mpegts']) : [preference];
  const engines=order.filter(supported);
  return (engines.length?engines:['native'] as Engine[]).map(engine=>({engine,rawUrl:url,viaProxy:false,label:engine.toUpperCase()}));
}
