import type http from 'node:http';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Client address. X-Forwarded-For is only trusted when the request comes from the local reverse proxy (Caddy). */
export function clientIp(req: http.IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  const fromProxy = LOOPBACK.has(req.socket.remoteAddress ?? '');
  if (fromProxy && typeof xff === 'string') return (xff.split(',')[0] ?? '').trim();
  return req.socket.remoteAddress ?? 'unknown';
}
