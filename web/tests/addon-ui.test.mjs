import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {directPlaybackAttempts} from '../src/lib/addonPlayback.ts';
test('Add-ons expose an installation form and direct-only playback avoids proxy and guessed URLs',async()=>{
 const server=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'});
 try {
   const {AddonSources}=await server.ssrLoadModule('/src/components/AddonSources.tsx');
   assert.match(renderToStaticMarkup(createElement(AddonSources,{scope:'fixture:default',onPlay(){}})),/manifest\.json/);
   const url='https://media.example.org/test.mp4';
   const tries=directPlaybackAttempts(url,'auto',()=>true);
   assert.equal(tries.length,3);
   assert.ok(tries.every(a=>a.rawUrl===url&&!a.viaProxy));
 } finally{await server.close();}
});
