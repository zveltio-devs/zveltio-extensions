import type { RouteHandler } from '@zveltio/sdk/extension';
import { SETTINGS, twilioSignature } from './sms.js';

// What a route still does: Twilio's status callback, whose URL, method and form
// Twilio dictates (ADR 0039). Declared in the manifest `routes` as public; the
// engine mounts it, resolves the tenant and admits it without a session.
// Sending, the log and the templates are the data API and the `send` action.

type Row = Record<string, any>;

const answer = (body: unknown, status: number) => Response.json(body, { status });

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * POST /webhook/twilio — authenticated by the X-Twilio-Signature HMAC under the
 * tenant's auth token. The tenant is the request's (its subdomain, else the
 * default one), and the signed URL names it. The settings are read with
 * `host.own` (the extension as itself, read only, audited) in the request's
 * tenant transaction, which admits that tenant's row only; the token never goes
 * into a response. The report itself is recorded by the `deliveryStatus` job.
 */
export const twilioStatus: RouteHandler = async (request, { host }) => {
  const signature = request.headers.get('x-twilio-signature') ?? '';
  if (!signature) return answer({ error: 'Missing X-Twilio-Signature' }, 400);
  const form = await request.formData().catch(() => null);
  if (!form) return answer({ error: 'Invalid form data' }, 400);
  const params: [string, string][] = [];
  form.forEach((v, k) => {
    if (typeof v === 'string') params.push([k, v]);
  });
  const field = (k: string) => params.find(([n]) => n === k)?.[1];
  const { enqueue, own } = host;
  if (!own || !enqueue) throw new Error('sms: the Twilio callback needs data:system');

  const { records } = await own.list(SETTINGS, { limit: 1, count: 'none' });
  const s = (records as Row[])[0];
  // The same answer as a bad signature: an unsigned caller learns nothing
  // about which tenants have Twilio configured.
  if (!s?.twilio_auth_token) return answer({ error: 'Invalid signature' }, 403);
  // Behind a proxy the request URL is not the one Twilio signed: the
  // configured public URL is.
  const url = s.twilio_webhook_url ? String(s.twilio_webhook_url) : request.url;
  const expected = await twilioSignature(String(s.twilio_auth_token), url, params);
  if (!sameText(expected, signature)) return answer({ error: 'Invalid signature' }, 403);
  const sid = field('MessageSid');
  const status = field('MessageStatus');
  if (!sid || !status) return answer({ error: 'Missing MessageSid or MessageStatus' }, 400);
  const error = field('ErrorCode');
  await enqueue('deliveryStatus', { sid, status, ...(error ? { error } : {}) });
  return answer({ received: true }, 200);
};
