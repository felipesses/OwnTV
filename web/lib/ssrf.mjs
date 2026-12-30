import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

export function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const normalized = ip.toLowerCase().trim();

  // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIp(v4);
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 cloud metadata / link-local
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    return false;
  }

  return false;
}

const dnsSafetyCache = new Map();
const DNS_CACHE_TTL_MS = 10 * 60 * 1000;

export async function assertSafeExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL inválida.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas protocolos HTTP e HTTPS são permitidos.');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.internal')) {
    throw new Error('Endereço de destino bloqueado por política de segurança.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Endereço local ou de metadados não permitido.');
    }
    return parsed;
  }

  const cached = dnsSafetyCache.get(host);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.blocked) {
      throw new Error('O domínio resolve para um endereço local bloqueado.');
    }
    return parsed;
  }

  // Only reject if DNS explicitly resolves to loopback or cloud metadata;
  // do not block on transient DNS quirks or CDN/CGNAT IPs.
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    const blocked = (records || []).some((rec) => isPrivateOrReservedIp(rec.address));
    if (dnsSafetyCache.size > 2000) {
      dnsSafetyCache.clear();
    }
    dnsSafetyCache.set(host, { blocked, expiresAt: Date.now() + DNS_CACHE_TTL_MS });
    if (blocked) {
      throw new Error('O domínio resolve para um endereço local bloqueado.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('bloquead')) {
      throw err;
    }
  }
  return parsed;
}

export function rewriteHlsManifest(manifestText, baseUrl) {
  const lines = manifestText.split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      // Rewrite URI="..." inside tags such as #EXT-X-KEY or #EXT-X-MEDIA or #EXT-X-MAP
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, uriValue) => {
          try {
            const abs = new URL(uriValue, baseUrl).toString();
            return `URI="/api/stream?url=${encodeURIComponent(abs)}"`;
          } catch {
            return _match;
          }
        });
      }

      // Non-comment line = segment or variant playlist URL
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        return `/api/stream?url=${encodeURIComponent(abs)}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}
