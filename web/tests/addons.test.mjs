import test from 'node:test';
import assert from 'node:assert/strict';
import { manifestUrl, addonResourceUrl, externalUrl, resolvePublic4, validateAddonRedirect, sanitizeAddonResponse } from '../lib/addons.mjs';
import { addonStorageKey } from '../src/lib/addonStorage.ts';
test('manifest HTTPS path and configured prefix; rejects embedded credentials, private IP and traversal',()=>{
  const host='https://addons.example.org/opaque-config/manifest.json';
  assert.equal(manifestUrl(host).toString(),host);
  assert.throws(()=>manifestUrl('http://addons.example.org/manifest.json'));
  assert.throws(()=>manifestUrl('https://login:secret@addons.example.org/manifest.json'));
  assert.throws(()=>manifestUrl('https://addons.example.org/manifest.json?token=secret'));
  for(const host of ['127.0.0.1','10.1.2.3','172.16.0.1','192.168.0.1','169.254.169.254','100.64.0.1','node.internal'])assert.throws(()=>manifestUrl('https://'+host+'/manifest.json'));
  assert.throws(()=>addonResourceUrl(host,'catalog','movie','../private'));
});
test('resource URLs use only catalog/meta/stream protocol paths and encode extras',()=>{
  const host='https://addons.example.org/config/manifest.json';
  const url=addonResourceUrl(host,'catalog','movie','top',{search:'a/b',skip:100,genre:'Science Fiction'}).toString();
  assert.equal(url,'https://addons.example.org/config/catalog/movie/top/search=a%2Fb&skip=100&genre=Science%20Fiction.json');
  assert.equal(addonResourceUrl(host,'stream','series','tt1:1:2').pathname,'/config/stream/series/tt1%3A1%3A2.json');
  assert.throws(()=>addonResourceUrl(host,'unlisted','movie','top'));
});
test('DNS must supply only public IPv4 records, resolves once; redirect same HTTPS origin only',async()=>{
  const url=manifestUrl('https://addons.example.org/manifest.json');
  await assert.rejects(resolvePublic4(url,async()=>[{family:4,address:'10.0.0.1'}]));
  await assert.rejects(resolvePublic4(url,async()=>[{family:4,address:'8.8.8.8'},{family:4,address:'127.0.0.1'}]));
  await assert.rejects(resolvePublic4(url,async()=>{throw Error('DNS fail')}));
  assert.equal(await resolvePublic4(url,async()=>[{family:4,address:'8.8.8.8'}]),'8.8.8.8');
  assert.throws(()=>validateAddonRedirect(url,'https://evil.example.org/manifest.json'));
  assert.throws(()=>validateAddonRedirect(url,'http://addons.example.org/manifest.json'));
  assert.equal(validateAddonRedirect(url,'/configured/manifest.json').pathname,'/configured/manifest.json');
});
test('manifest catalog metadata and direct streams only; excludes credentials/torrents/header-dependent streams',()=>{
  const m=sanitizeAddonResponse('manifest',{id:'a',name:'Synthetic',resources:['catalog','stream','meta'],catalogs:[{id:'all',type:'movie',extra:[{name:'skip'},{name:'genre',options:['Drama']}]},{id:'x',type:'tv'}]});
  assert.equal(m.catalogs.length,1);
  assert.equal(m.meta,true);
  assert.throws(()=>sanitizeAddonResponse('manifest',{id:'a',name:'Synthetic',resources:['catalog'],catalogs:[]}));
  const c=sanitizeAddonResponse('catalog',{metas:[{id:'one',name:'Public-domain fixture',type:'movie'}]});
  assert.equal(c.metas[0].name,'Public-domain fixture');
  const result=sanitizeAddonResponse('stream',{streams:[{url:'https://media.example.org/fixture.mp4'},{infoHash:'x',url:'https://media.example.org/fixture.mp4'},{url:'https://media.example.org/fixture.mp4',behaviorHints:{proxyHeaders:{request:{Authorization:'secret'}}}},{url:'https://media.example.org/fixture.mp4',behaviorHints:{notWebReady:true}},{url:'https://u:p@media.example.org/one.mp4'},{url:'magnet:?xt=x'},{url:'https://media.example.org/test.torrent'},{url:'https://media.example.org/fixture.mp4',nzbUrl:'x'},{url:'http://127.0.0.1/x'}]});
  assert.equal(result.streams.length,1);
  assert.equal(result.streams[0].url,'https://media.example.org/fixture.mp4');
});
test('different accounts and different profiles are isolated in storage keys',()=>{
  assert.notEqual(addonStorageKey('alice:profile1'),addonStorageKey('bob:profile1'));
  assert.notEqual(addonStorageKey('alice:profile1'),addonStorageKey('alice:profile2'));
  assert.notEqual(addonStorageKey('guest:default'),addonStorageKey('alice:default'));
});
