// One request to a payment provider or a courier, from a job, and its answer.
import type { JobHost } from '@zveltio/sdk/extension';

type Row = Record<string, unknown>;

/** What the other side refused, with its status and, where it gives one, its code. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: unknown,
  ) {
    super(message);
  }
}

/** An error as it is written on a payment or a parcel. */
export const said = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 1000);

async function reach(host: JobHost, url: string, init: RequestInit): Promise<Response> {
  if (!host.fetch) throw new Error('This engine runs jobs without fetch.');
  return host.fetch(url, init).catch((err) => {
    // The engine lets a job reach a host only once an administrator approved it.
    throw said(err).startsWith('[egress]') ? new Error(`The store may not reach ${new URL(url).host} yet: approve it in Studio, on the store's card in the Marketplace.`) : err;
  });
}

/** The reason in an answer that refuses, wherever this one puts it. */
function reason(body: unknown, text: string): string {
  const b = (body && typeof body === 'object' ? body : {}) as Row;
  const inner = b.error && typeof b.error === 'object' ? (b.error as Row).message : b.error;
  const words = [inner, b.message, b.Message, typeof body === 'string' ? body : null].find((x) => typeof x === 'string' && x);
  return String(words ?? text).slice(0, 300);
}

/** The answer as JSON, or as the text it came as; a refusal is thrown with its words. */
export async function ask(host: JobHost, who: string, url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await reach(host, url, init);
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: some answer a bare word.
  }
  if (!res.ok) throw new Refused(`${who} answered ${res.status}: ${reason(body, text)}`, res.status, ((body as Row | null)?.error as Row | undefined)?.code);
  return body;
}

/** Whether these bytes are a PDF, and not an error page with a good status. */
export const isPdf = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 4)) === '%PDF';

/** A PDF, checked. */
export async function askPdf(host: JobHost, who: string, url: string, init: RequestInit): Promise<Uint8Array> {
  const res = await reach(host, url, init);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!res.ok || !isPdf(bytes)) throw new Error(`${who} did not give the label (${res.status}).`);
  return bytes;
}
