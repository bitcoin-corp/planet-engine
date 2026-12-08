/**
 * Who a connection comes from, for the per-network caps.
 *
 * Behind a reverse proxy on the same box, every socket's own address is loopback and the player's address arrives in
 * X-Real-IP. That header is believed ONLY from loopback (the proxy): from anywhere else it's a client's own claim and is
 * ignored. A loopback socket with no header (a local test, or a proxy not sending it) has no network at all, so the
 * per-network cap doesn't apply to it; the relay-wide caps still do.
 *
 * A network is the address's /24 (IPv4) or /64 (IPv6): one household or one cloud box gets the same bucket.
 */
import net from 'node:net';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export const isLoopback = (addr) => LOOPBACK.has(addr ?? '');

/** The player's address: X-Real-IP from nginx (loopback only), else the socket's own; null for loopback with no header. */
export function clientIp(remote, header) {
  if (isLoopback(remote)) {
    const h = typeof header === 'string' ? header.split(',')[0].trim() : '';
    return h && net.isIP(h) && !isLoopback(h) ? h : null;
  }
  return remote && net.isIP(remote) ? remote : null;
}

/** Eight 16-bit groups of an IPv6 address (net.isIP has already said it's one). */
function groups6(ip) {
  const [head, tail = ''] = ip.includes('::') ? ip.split('::') : [ip, null];
  const part = (s) => (s ? s.split(':') : []);
  const h = part(head);
  const t = tail === null ? [] : part(tail);
  // An embedded IPv4 tail (::ffff:1.2.3.4 and the like) counts as two groups
  const v4 = (arr) => arr.flatMap((g) => (g.includes('.') ? ['v4a', 'v4b'] : [g]));
  const hh = v4(h);
  const tt = v4(t);
  const fill = tail === null ? [] : Array(8 - hh.length - tt.length).fill('0');
  return [...hh, ...fill, ...tt].map((g) => (g.startsWith('v4') ? g : g.toLowerCase().padStart(4, '0')));
}

/** The address's network: "4:a.b.c" for an IPv4 /24 (IPv4-mapped IPv6 included), "6:xxxx:xxxx:xxxx:xxxx" for an IPv6 /64. */
export function ipBucket(ip) {
  if (!ip) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const v4 = mapped ? mapped[1] : net.isIPv4(ip) ? ip : null;
  if (v4) return `4:${v4.split('.').slice(0, 3).join('.')}`;
  if (!net.isIPv6(ip)) return null;
  return `6:${groups6(ip).slice(0, 4).join(':')}`;
}
