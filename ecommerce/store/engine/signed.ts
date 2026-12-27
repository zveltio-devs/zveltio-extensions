// Whether a payment provider's notice is the provider's: anyone may post to the
// two webhooks, so nothing in a body counts until this says yes.
//
// Adapted from uhlaka-extensions `stripe/index.ts` and `netopia/index.ts` (MIT, see NOTICE.md).
import { createHash, createHmac, createPublicKey, timingSafeEqual, verify } from 'node:crypto';

type Row = Record<string, unknown>;

/** How far a Stripe notice's time may be from now, as Stripe's own libraries allow. */
const TOLERANCE_SECONDS = 300;

/** Stripe's signature: HMAC-SHA256 of `<t>.<body>` under the webhook's signing secret, in one of the header's `v1`. */
export function stripeSigned(header: string, body: string, secret: string, now = Date.now()): boolean {
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const mac = createHmac('sha256', secret).update(`${t}.${body}`).digest();
  return parts.some(([k, v]) => {
    const given = k === 'v1' ? Buffer.from(v ?? '', 'hex') : null;
    return given?.length === mac.length && timingSafeEqual(given, mac);
  });
}

/**
 * Whether NETOPIA sent this notice: its `Verification-token` is a JWT signed
 * RS512 with the key the shop saved (a public key or NETOPIA's `.cer`), for this
 * point of sale, whose `sub` is the body's SHA-512 in base64.
 */
export function netopiaSigned(token: string, body: string, s: Row, now = Date.now()): boolean {
  try {
    const [head, payload, signature] = token.split('.');
    if (!head || !payload || !signature) return false;
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Row;
    if (read(head).alg !== 'RS512') return false;
    const saved = String(s.netopia_public_key ?? '').trim();
    const key = createPublicKey(saved.startsWith('-----') ? saved : `-----BEGIN PUBLIC KEY-----\n${saved}\n-----END PUBLIC KEY-----`);
    if (!verify('sha512', Buffer.from(`${head}.${payload}`), key, Buffer.from(signature, 'base64url'))) return false;
    const claims = read(payload);
    if (claims.iss !== 'NETOPIA Payments' || !s.netopia_signature) return false;
    if (![claims.aud].flat().includes(s.netopia_signature)) return false;
    if (typeof claims.exp === 'number' && claims.exp * 1000 < now) return false;
    return claims.sub === createHash('sha512').update(body).digest('base64');
  } catch {
    return false;
  }
}
