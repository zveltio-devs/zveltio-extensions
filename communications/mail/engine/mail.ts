// Names shared by the actions and the jobs.

export const ACCOUNTS = 'mail_accounts';
export const FOLDERS = 'mail_folders';
export const MESSAGES = 'mail_messages';
export const ATTACHMENTS = 'mail_attachments';
export const DRAFTS = 'mail_drafts';
export const IDENTITIES = 'mail_identities';
export const FILTERS = 'mail_filters';
export const CONDITIONS = 'mail_filter_conditions';
export const SIGNATURES = 'mail_signatures';
export const CONTACTS = 'mail_contacts';

/** The tcp egress slot an operator binds to the IMAP and SMTP `host:port`s (ADR 0026). */
export const SLOT = 'mail';

/** A sync left `queued` or `syncing` this long ago is taken to have died, and may be queued again. */
export const STALE_MS = 15 * 60_000;

/** Messages one action may touch: one job's host-call budget has to cover them. */
export const MAX_IDS = 200;

export interface Recipient {
  address: string;
  name?: string;
}

/** An address as a draft's recipients hold it: `Name <address>`, or the address alone. A name keeps no comma: commas part recipients. */
export const written = (a: Recipient): string => {
  const name = (a.name ?? '').replace(/[,;<>"]/g, ' ').replace(/\s+/g, ' ').trim();
  return name ? `${name} <${a.address}>` : a.address;
};

/** What a draft's recipients say, and the ones that are no e-mail address. */
export function recipients(v: unknown): { to: Recipient[]; bad: string[] } {
  const to: Recipient[] = [];
  const bad: string[] = [];
  for (const text of (Array.isArray(v) ? v : []).flatMap((x) => String(x).split(/[,;]/)).map((x) => x.trim())) {
    if (!text) continue;
    const m = text.match(/^(?:([^<>]*)<\s*([^<>\s@]+@[^<>\s@]+)\s*>|([^<>\s@]+@[^<>\s@]+))$/);
    if (!m) {
      bad.push(text);
      continue;
    }
    const name = m[1]?.replaceAll('"', '').trim();
    to.push({ address: (m[2] ?? m[3])!, ...(name ? { name } : {}) });
  }
  return { to, bad };
}

/** Whether the account, as the caller's own update answered it, was added by somebody else. */
export const othersMailbox = (updated: Record<string, unknown>): boolean =>
  !!updated.created_by && updated.created_by !== updated.updated_by;
