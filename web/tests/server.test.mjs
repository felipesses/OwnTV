import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeExternalUrl, isPrivateOrReservedIp, rewriteHlsManifest } from '../lib/ssrf.mjs';

test('isPrivateOrReservedIp bloqueia loopback e metadata cloud sem restringir IPTV público', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('0.0.0.0'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
  assert.equal(isPrivateOrReservedIp('100.64.0.1'), false);
});

test('assertSafeExternalUrl rejeita localhost e protocolos não-HTTP', async () => {
  await assert.rejects(() => assertSafeExternalUrl('http://localhost:8080/test'));
  await assert.rejects(() => assertSafeExternalUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(() => assertSafeExternalUrl('file:///etc/passwd'));
});

test('rewriteHlsManifest reescreve segmentos relativos e URI em tags #EXT-X-KEY', () => {
  const sample = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key"',
    '#EXTINF:6.0,',
    'seg_001.ts',
    '#EXTINF:6.0,',
    'https://cdn.exemplo.com/live/seg_002.ts',
  ].join('\n');

  const out = rewriteHlsManifest(sample, 'http://iptv.exemplo.com:8080/hls/canal1.m3u8');
  assert.match(
    out,
    /URI="\/api\/stream\?url=http%3A%2F%2Fiptv\.exemplo\.com%3A8080%2Fhls%2Fkeys%2Fenc\.key"/
  );
  assert.match(out, /^\/api\/stream\?url=http%3A%2F%2Fiptv\.exemplo\.com%3A8080%2Fhls%2Fseg_001\.ts$/m);
  assert.match(out, /^\/api\/stream\?url=https%3A%2F%2Fcdn\.exemplo\.com%2Flive%2Fseg_002\.ts$/m);
});
