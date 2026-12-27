// Everything that talks to a mail server. Each job runs in the engine's Deno
// runner (ADR 0022) with no permissions; the IMAP and SMTP connections are
// streams the engine relays to a host:port the operator bound to the `mail`
// slot (ADR 0026 amendment). Every collection call is its own transaction and
// acts as the extension on the job's declared collections, authored by the
// user whose action queued the job (ADR 0028).

import type { ExtensionJob, JobHost, JobTcpStream } from '@zveltio/sdk/extension';
import { Imap, encodeMailbox, type Fetched, type Folder } from './lib/imap.js';
import { sendMail, SmtpError } from './lib/smtp.js';
import { buildMessage, decodeTransfer, htmlText, parseListed, partText, splitParts, type Address, type Parsed, type PartRef } from './lib/mime.js';
import { ACCOUNTS, ATTACHMENTS, CONDITIONS, CONTACTS, DRAFTS, FILTERS, FOLDERS, IDENTITIES, MESSAGES, othersMailbox, recipients, SLOT, STALE_MS, written } from './mail.js';

type Row = Record<string, any>;

/** Collection calls a run makes before it stops and leaves the rest to the next sync (the engine allows 1,000). */
const CALL_BUDGET = 850;
/** The most rows one list call may ask for: the data API refuses more. */
const PAGE = 500;
/** Bytes a sync reads before it stops (the relay allows 64 MiB a run). */
const BYTE_BUDGET = 48 * 1024 * 1024;
/** Above this a message's text parts are not fetched: it is stored from its header alone. */
const MAX_TEXT = 5 * 1024 * 1024;
/** A folder's first sync imports its newest messages only. */
const FIRST_SYNC = 50;
/** Local messages per folder whose flags a sync reconciles with the server. */
const RECONCILE = 500;
/** Folders that only mirror others (Gmail's All Mail, Starred, Important): synced, every message would be twice. */
const VIRTUAL = ['\\all', '\\flagged', '\\important'];

const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 2000);
const isPrecondition = (err: unknown) => /precondition/i.test(message(err)) || (err as { status?: number })?.status === 409;

/** The job's collection calls, counted against the run's budget. */
class Run {
  calls = 0;
  /** Bytes read over the run's earlier connections (`syncAll` syncs several accounts). */
  bytes = 0;
  constructor(readonly host: JobHost) {}
  private get c() {
    this.calls++;
    return this.host.collections;
  }
  get spent(): boolean {
    return this.calls >= CALL_BUDGET;
  }
  read(coll: string, id: string) {
    return this.c.read(coll, id) as Promise<Row | null>;
  }
  /** Every row, or with `limit` the first ones; the data API answers at most `PAGE` a call. */
  async rows(coll: string, filter: Row, { limit, ...extra }: Row = {}): Promise<Row[]> {
    const out: Row[] = [];
    for (let page = 1; ; page++) {
      const res = await this.c.list(coll, { filter, sort: 'id', count: 'none', ...extra, limit: limit ?? PAGE, page });
      const got = (res.records ?? []) as Row[];
      out.push(...got);
      if (limit || got.length < PAGE) return out;
    }
  }
  insert(coll: string, data: Row) {
    return this.c.insert(coll, data) as Promise<Row>;
  }
  update(coll: string, id: string, data: Row, expect?: Record<string, (string | boolean | null)[]>) {
    return this.c.update(coll, id, data, expect ? { expect } : undefined) as Promise<Row>;
  }
  delete(coll: string, id: string) {
    return this.c.delete(coll, id);
  }
}

// ── Connections ──────────────────────────────────────────────────────────────

async function open(run: Run, kind: 'imap' | 'smtp', acct: Row): Promise<JobTcpStream> {
  const egress = run.host.egress;
  if (!egress?.connect) throw new Error('This engine cannot relay a mail connection; Mail needs 3.0.0-beta.109 or later.');
  if (!(await egress.slot(SLOT)).length) {
    throw new Error('No mail server is allowed yet: an operator binds the "mail" slot to the IMAP and SMTP host:port of this account.');
  }
  return egress.connect(SLOT, {
    host: String(acct[`${kind}_host`]).trim().toLowerCase(),
    port: Number(acct[`${kind}_port`]),
    tls: acct[`${kind}_tls`] as 'implicit' | 'starttls' | 'none',
  });
}

async function imapOf(run: Run, acct: Row): Promise<Imap> {
  const c = await Imap.open(await open(run, 'imap', acct), acct.imap_tls);
  await c.login(String(acct.imap_user), String(acct.imap_password ?? ''));
  return c;
}

// ── Folders ──────────────────────────────────────────────────────────────────

const ORDER = ['inbox', 'sent', 'drafts', 'archive', 'other', 'spam', 'trash'];

export function folderType(f: Pick<Folder, 'path' | 'name' | 'flags'>): string {
  if (f.path.toUpperCase() === 'INBOX') return 'inbox';
  const flags = f.flags.map((x) => x.toLowerCase());
  const special: Array<[string, string]> = [
    ['\\sent', 'sent'],
    ['\\drafts', 'drafts'],
    ['\\trash', 'trash'],
    ['\\junk', 'spam'],
    ['\\archive', 'archive'],
  ];
  for (const [flag, type] of special) if (flags.includes(flag)) return type;
  const n = f.name.toLowerCase();
  if (/^(sent|sent items|sent mail|sent messages|trimise)$/.test(n)) return 'sent';
  if (/^(drafts?|ciorne)$/.test(n)) return 'drafts';
  if (/^(trash|deleted|deleted items|deleted messages|bin|gunoi|coș de gunoi)$/.test(n)) return 'trash';
  if (/^(spam|junk|junk e-mail|junk email)$/.test(n)) return 'spam';
  if (/^(archive|archives|arhivă|arhiva)$/.test(n)) return 'archive';
  return 'other';
}

/** The server's folders as rows: new ones added, vanished ones removed (their messages with them). */
async function syncFolders(run: Run, imap: Imap, acct: Row): Promise<Row[]> {
  const remote = (await imap.list()).filter((f) => !f.flags.some((x) => VIRTUAL.includes(x.toLowerCase())));
  const local = await run.rows(FOLDERS, { account_id: acct.id });
  const byPath = new Map(local.map((r) => [String(r.path), r]));
  const paths = new Set(remote.map((f) => f.path));
  for (const r of local) {
    if (!paths.has(String(r.path))) {
      await run.delete(FOLDERS, r.id);
      byPath.delete(String(r.path));
    }
  }
  for (const f of remote) {
    if (!byPath.has(f.path)) {
      byPath.set(f.path, await run.insert(FOLDERS, { account_id: acct.id, name: f.name, path: f.path, type: folderType(f) }));
    }
  }
  return [...byPath.values()].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
}

// ── Filters ──────────────────────────────────────────────────────────────────

/** A `mail_filters` record, with its conditions and the path its `move_to_id` names. */
export interface Filter extends Row {
  conditions: Row[];
  moveTo?: string;
}

interface Verdict {
  read?: boolean;
  star?: boolean;
  moveTo?: string;
  delete?: boolean;
}

/** What the account's active filters decide for a new message (`mail_filters` with their `conditions`, in `sort_order`). */
export function judge(filters: Filter[], p: Parsed, size: number): Verdict {
  const v: Verdict = {};
  for (const f of filters) {
    if (!f.conditions.length || !f.conditions.every((c) => matches(c, p, size))) continue;
    if (f.mark_read) v.read = true;
    if (f.mark_starred) v.star = true;
    if (f.moveTo) v.moveTo = f.moveTo;
    if (f.delete_message) v.delete = true;
    if (f.stop_after) return v;
  }
  return v;
}

/** The account's active filters, each with its conditions and the path of the folder it moves to. */
async function filtersOf(run: Run, acct: Row, folders: Row[]): Promise<Filter[]> {
  const filters = await run.rows(FILTERS, { account_id: acct.id, is_active: true }, { sort: 'sort_order', order: 'asc' });
  const paths = new Map(folders.map((f) => [f.id, String(f.path)]));
  const out: Filter[] = [];
  for (const f of filters) {
    out.push({ ...f, conditions: await run.rows(CONDITIONS, { filter_id: f.id }), moveTo: paths.get(f.move_to_id) });
  }
  return out;
}

function matches(c: Row, p: Parsed, size: number): boolean {
  const value = String(c.value ?? '').toLowerCase();
  if (c.part === 'size') {
    const n = Number(c.value);
    if (!Number.isFinite(n)) return false;
    return c.operator === 'greater_than' ? size > n : c.operator === 'less_than' ? size < n : false;
  }
  const hay = (
    c.part === 'from'
      ? `${p.from.name ?? ''} <${p.from.address}>`
      : c.part === 'to'
        ? [...p.to, ...p.cc].map((a) => `${a.name ?? ''} <${a.address}>`).join(', ')
        : c.part === 'subject'
          ? (p.subject ?? '')
          : c.part === 'body'
            ? (p.text ?? '')
            : null
  )?.toLowerCase();
  if (hay === null || hay === undefined || !value) return false;
  switch (c.operator) {
    case 'contains':
      return hay.includes(value);
    case 'is':
      return hay === value || (c.part === 'from' && p.from.address.toLowerCase() === value);
    case 'begins_with':
      return hay.startsWith(value);
    case 'ends_with':
      return hay.endsWith(value) || (c.part === 'from' && p.from.address.toLowerCase().endsWith(value));
    default:
      return false;
  }
}

// ── Messages ─────────────────────────────────────────────────────────────────

const has = (m: Fetched, flag: string) => m.flags.some((f) => f.toLowerCase() === flag);

/**
 * The conversation a message belongs to: the first message its References
 * name (the thread's root), else the one it answers, else itself. Every reply
 * that keeps its References therefore lands on the root's Message-ID.
 */
export function threadOf(p: Pick<Parsed, 'messageId' | 'inReplyTo' | 'references'>): string | null {
  return p.references?.match(/<[^<>\s]+>/)?.[0] || p.inReplyTo?.trim() || p.messageId || null;
}

async function insertMessage(run: Run, acct: Row, folder: Row, m: Fetched, p: Parsed, parts: PartRef[], v: Verdict, headerOnly: boolean) {
  const date = m.internalDate ? Date.parse(m.internalDate) : Number.NaN;
  let row: Row;
  try {
    row = await run.insert(MESSAGES, {
      account_id: acct.id,
      folder_id: folder.id,
      uid: m.uid,
      message_id: p.messageId,
      in_reply_to: p.inReplyTo,
      references_header: p.references,
      thread_id: threadOf(p),
      from_address: p.from.address || null,
      from_name: p.from.name ?? null,
      to_addresses: p.to,
      to_text: p.to.map(written).join(', ') || null,
      cc_addresses: p.cc,
      cc_text: p.cc.map(written).join(', ') || null,
      reply_to: p.replyTo,
      subject: p.subject,
      body_text: headerOnly ? `(This message's text is over ${MAX_TEXT / 1048576} MiB; open it in your mail server's webmail.)` : p.text,
      body_html: headerOnly ? null : p.html,
      snippet: p.snippet,
      priority: p.priority,
      is_read: has(m, '\\seen') || v.read === true,
      is_starred: has(m, '\\flagged') || v.star === true,
      has_attachments: parts.some((a) => !a.inline),
      read_receipt_requested: p.readReceipt,
      size: m.size,
      sent_at: p.date,
      received_at: Number.isFinite(date) ? new Date(date).toISOString() : (p.date ?? new Date().toISOString()),
    });
  } catch (err) {
    // A run that died after this insert left the row; the unique (folder, uid) refuses the second.
    const [dup] = await run.rows(MESSAGES, { folder_id: folder.id, uid: m.uid }, { limit: 1 });
    if (dup) return;
    throw err;
  }
  // Where each attachment is, not its bytes: `fetchAttachment` reads one part
  // from the server when its user asks (ADR 0032).
  for (const a of parts) {
    if (run.spent) break;
    await run.insert(ATTACHMENTS, {
      message_id: row.id,
      filename: a.filename,
      mime_type: a.mimeType,
      size: a.size,
      content_id: a.contentId,
      is_inline: a.inline,
      section: a.section,
      encoding: a.encoding,
      file_id: null,
    });
  }
}

/**
 * One folder: drop local copies when UIDVALIDITY changed, reconcile flags and
 * deletions of the newest local messages, then import what arrived. Answers
 * whether work was left for the next run.
 */
async function syncFolder(run: Run, imap: Imap, acct: Row, folder: Row, filters: Filter[]): Promise<boolean> {
  const sel = await imap.select(String(folder.path));
  const validity = String(sel.uidValidity);
  let lastUid = Number(folder.last_uid) || 0;
  if (folder.uid_validity && folder.uid_validity !== validity) {
    // The old UIDs now name other messages: the copies go and the folder is read again.
    for (;;) {
      const old = await run.rows(MESSAGES, { folder_id: folder.id }, { limit: 100 });
      if (!old.length) break;
      for (const r of old) {
        if (run.spent) return true;
        await run.delete(MESSAGES, r.id);
      }
    }
    lastUid = 0;
  }

  const server = await imap.flags();
  const onServer = new Map(server.map((m) => [m.uid, m]));
  const local = await run.rows(MESSAGES, { folder_id: folder.id }, { sort: 'uid', order: 'desc', limit: RECONCILE });
  let more = false;
  for (const r of local) {
    if (run.spent) return true;
    const s = onServer.get(Number(r.uid));
    if (!s) {
      await run.delete(MESSAGES, r.id);
      continue;
    }
    const read = has(s, '\\seen');
    const star = has(s, '\\flagged');
    if (read !== Boolean(r.is_read) || star !== Boolean(r.is_starred)) {
      await run.update(MESSAGES, r.id, { is_read: read, is_starred: star });
    }
  }

  let fresh = await imap.headers(lastUid + 1);
  if (lastUid === 0) fresh = fresh.slice(-FIRST_SYNC);
  const rules = folder.type === 'inbox' ? filters : [];
  for (const m of fresh) {
    if (run.spent || run.bytes + imap.bytesIn > BYTE_BUDGET) {
      more = true;
      break;
    }
    const listed = await imap.structure(m.uid);
    if (listed) {
      // The header, and the text of the body parts; attachments stay on the server.
      const { text, html, attachments } = splitParts(listed.leaves);
      const body = [text, html].filter((l) => l !== null);
      const headerOnly = body.reduce((n, l) => n + l.size, 0) > MAX_TEXT;
      const got = headerOnly ? new Map<string, Uint8Array>() : await imap.parts(m.uid, body.map((l) => l.section));
      const textOf = (l: typeof text) => (l && got.has(l.section) ? partText(got.get(l.section)!, l) : null);
      const p = await parseListed(listed.header, textOf(text), textOf(html));
      const v = judge(rules, p, m.size);
      if (v.delete) {
        await imap.expunge([m.uid]);
      } else if (v.moveTo && v.moveTo !== folder.path) {
        // The target folder's sync imports it, with its new UID.
        await imap.move([m.uid], encodeMailbox(v.moveTo));
      } else {
        const add = [...(v.read && !has(m, '\\seen') ? ['\\Seen'] : []), ...(v.star && !has(m, '\\flagged') ? ['\\Flagged'] : [])];
        if (add.length) await imap.store([m.uid], '+', add);
        await insertMessage(run, acct, folder, m, p, attachments, v, headerOnly);
      }
    }
    lastUid = m.uid;
  }

  await run.update(FOLDERS, folder.id, {
    uid_validity: validity,
    last_uid: lastUid,
    total_count: server.length,
    unread_count: server.filter((m) => !has(m, '\\seen')).length,
  });
  return more;
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

/** Move the account from `from` to `syncing`; false when another run took it first. */
async function claim(run: Run, acct: Row, from: string): Promise<boolean> {
  try {
    await run.update(ACCOUNTS, acct.id, { sync_status: 'syncing' }, { sync_status: [from] });
    return true;
  } catch (err) {
    if (isPrecondition(err)) return false;
    throw err;
  }
}

/** Read every folder of an account this run claimed, and leave it `idle` or `error`. */
async function syncAccount(run: Run, acct: Row): Promise<void> {
  let imap: Imap | null = null;
  try {
    if (!acct.is_active) throw new Error('The account is inactive.');
    imap = await imapOf(run, acct);
    const folders = await syncFolders(run, imap, acct);
    const filters = await filtersOf(run, acct, folders);
    let more = false;
    for (const f of folders) {
      if (run.spent || run.bytes + imap.bytesIn > BYTE_BUDGET) {
        more = true;
        break;
      }
      if (await syncFolder(run, imap, acct, f, filters)) more = true;
    }
    await run.update(ACCOUNTS, acct.id, { sync_status: 'idle', sync_error: null, sync_more: more, last_sync_at: new Date().toISOString() });
  } catch (err) {
    await run.update(ACCOUNTS, acct.id, { sync_status: 'error', sync_error: message(err), sync_more: false });
  } finally {
    run.bytes += imap?.bytesIn ?? 0;
    await imap?.logout();
  }
}

/** Read every folder of one account. Queued by the `sync` action, which moved the account to `queued`. */
const sync: ExtensionJob = async (input, host) => {
  const run = new Run(host);
  const acct = await run.read(ACCOUNTS, (input as { account_id: string }).account_id);
  // Not there, or another run took it, or it was never queued.
  if (!acct || !(await claim(run, acct, 'queued'))) return;
  await syncAccount(run, acct);
};

/** Accounts one `syncAll` run syncs: each opens one IMAP stream, and a run may open four. */
export const ACCOUNTS_PER_RUN = 4;

/**
 * The accounts a scheduled sync takes, least recently synced first (never synced
 * before all): active, and not being synced, unless that run died (`STALE_MS`).
 */
export function dueAccounts(accounts: Row[], now: number): Row[] {
  const busy = (a: Row) =>
    (a.sync_status === 'queued' || a.sync_status === 'syncing') && now - Date.parse(String(a.updated_at ?? '')) < STALE_MS;
  const last = (a: Row) => (a.last_sync_at ? Date.parse(String(a.last_sync_at)) : 0);
  return accounts.filter((a) => a.is_active && !busy(a)).sort((a, b) => last(a) - last(b));
}

/**
 * The engine's clock (the manifest's `schedule`, every five minutes), once for
 * each person who added an account, as them (`scheduleFor`, ADR 0093): the run
 * sees their accounts only, and what it stores is theirs. It syncs the least
 * recently synced, as many as one run's streams and budget allow; the next run
 * takes the rest.
 */
const syncAll: ExtensionJob = async (_input, host) => {
  const run = new Run(host);
  const due = dueAccounts(await run.rows(ACCOUNTS, { is_active: true }), Date.now());
  for (const acct of due.slice(0, ACCOUNTS_PER_RUN)) {
    if (run.spent || run.bytes > BYTE_BUDGET) break;
    if (await claim(run, acct, String(acct.sync_status))) await syncAccount(run, acct);
  }
};

/**
 * The clock, hourly, as nobody: remove what the sync stored before 5.0.0, when
 * the clock's runs had no author. A folder that is nobody's, or holds a message
 * that is, goes with all its messages; its owner cannot see it, and the next
 * sync reads it again as theirs.
 */
const dropUnowned: ExtensionJob = async (_input, host) => {
  const run = new Run(host);
  const unowned = { created_by: { null: true } };
  while (!run.spent) {
    const folders = await run.rows(FOLDERS, unowned, { limit: 100, fields: 'id' });
    const messages = await run.rows(MESSAGES, unowned, { limit: PAGE, fields: 'id,folder_id' });
    const ids = new Set([...folders.map((f) => String(f.id)), ...messages.map((m) => String(m.folder_id))]);
    if (!ids.size) return;
    for (const id of ids) await run.delete(FOLDERS, id);
  }
};

/** Hosts whose SMTP files the sent copy itself; appending would keep it twice. */
const SAVES_SENT = /(^|\.)(gmail\.com|googlemail\.com|office365\.com|outlook\.com)$/i;

/** Send one draft, then copy it into Sent and delete it. Queued by the `send` action (`queued`). */
const send: ExtensionJob = async (input, host) => {
  const run = new Run(host);
  const draft = await run.read(DRAFTS, (input as { draft_id: string }).draft_id);
  if (!draft) return;
  try {
    await run.update(DRAFTS, draft.id, { send_status: 'sending', send_error: null }, { send_status: ['queued'] });
  } catch (err) {
    if (isPrecondition(err)) return;
    throw err;
  }
  let raw!: Uint8Array;
  let acct!: Row;
  try {
    acct = (await run.read(ACCOUNTS, String(draft.account_id)))!;
    if (!acct?.is_active) throw new Error('The account is gone or inactive.');
    const ident = draft.identity_id ? await run.read(IDENTITIES, String(draft.identity_id)) : null;
    const from: Address = { address: String(ident?.email_address ?? acct.email_address) };
    const name = ident?.display_name ?? acct.display_name;
    if (name) from.name = String(name);
    const to = recipients(draft.to_recipients).to;
    const cc = recipients(draft.cc_recipients).to;
    const bcc = recipients(draft.bcc_recipients).to;
    if (!to.length && !cc.length && !bcc.length) throw new Error('The draft has no recipient.');

    // The files its user handed this send in `$files.read` (ADR 0032), and no others.
    const attached = Array.isArray(draft.attachments) ? (draft.attachments as Row[]) : [];
    const files = host.files;
    if (attached.length && !files) throw new Error('This engine cannot hand a job its files; attachments need 3.0.0-beta.109 or later.');
    const attachments = [];
    for (const a of attached) {
      // A `file` field's value is `{ id, name, size, type }`; a draft from 2.1.0
      // holds `{ file_id, filename, mime_type }`.
      const id = String(a.id ?? a.file_id);
      const name = String(a.name ?? a.filename ?? id);
      const f = await files!.get(id).catch((err) => {
        throw new Error(`The attachment ${name} was not handed to this send: ${message(err)}`);
      });
      if (!f) throw new Error(`The attachment ${name} is gone, or no longer yours to read.`);
      attachments.push({ filename: String(a.name || a.filename || f.name), mimeType: String(a.type || a.mime_type || f.contentType), content: f.bytes });
    }

    ({ raw } = buildMessage({
      from,
      to,
      cc,
      bcc,
      replyTo: ident?.reply_to ?? null,
      subject: String(draft.subject ?? ''),
      // Written in the rich text editor, a draft has no text part of its own.
      text: String(draft.body_text || (draft.body_html ? htmlText(String(draft.body_html)) : '')),
      html: draft.body_html ? String(draft.body_html) : null,
      inReplyTo: draft.in_reply_to ?? null,
      references: draft.references_header ?? null,
      priority: draft.priority,
      readReceipt: draft.request_read_receipt === true,
      attachments,
    }));
    const user = String(acct.smtp_user || acct.imap_user || '');
    const password = String(acct.smtp_password || acct.imap_password || '');
    await sendMail(
      await open(run, 'smtp', acct),
      acct.smtp_tls,
      user ? { user, password } : null,
      { from: from.address, to: [...to, ...cc, ...bcc].map((a) => a.address) },
      raw,
    );
  } catch (err) {
    const why =
      err instanceof SmtpError && err.unknownOutcome
        ? `${message(err)}. It may have been delivered: check the recipient or Sent before sending it again.`
        : message(err);
    await run.update(DRAFTS, draft.id, { send_status: 'failed', send_error: why });
    return;
  }

  // Delivered. What follows must not make it look unsent: each step on its own.
  if (!SAVES_SENT.test(String(acct.smtp_host))) {
    let imap: Imap | null = null;
    try {
      const [sent] = await run.rows(FOLDERS, { account_id: acct.id, type: 'sent' }, { limit: 1 });
      if (sent) {
        imap = await imapOf(run, acct);
        await imap.append(String(sent.path), ['\\Seen'], raw);
      }
    } catch {
      // The copy in Sent is a convenience; the message itself went.
    } finally {
      await imap?.logout();
    }
  }
  try {
    for (const a of [...recipients(draft.to_recipients).to, ...recipients(draft.cc_recipients).to].slice(0, 20)) {
      const [known] = await run.rows(CONTACTS, { email_address: a.address }, { limit: 1 });
      if (!known) await run.insert(CONTACTS, { email_address: a.address, display_name: a.name ?? null });
    }
  } catch {
    // Remembering recipients is a convenience too.
  }
  await run.delete(DRAFTS, draft.id);
};

interface ApplyInput {
  account_id: string;
  op: 'flags' | 'move' | 'delete' | 'createFolder' | 'renameFolder' | 'deleteFolder';
  message_ids?: string[];
  is_read?: boolean;
  is_starred?: boolean;
  folder_id?: string;
  name?: string;
}

/** Whether the run's user added the account: what they store from it is then its owner's. Else the clock's next sync stores it. */
async function owns(run: Run, acct: Row): Promise<boolean> {
  return !othersMailbox(await run.update(ACCOUNTS, acct.id, { sync_error: acct.sync_error ?? null }));
}

/** Carry a change the user made in Zveltio to the mail server. Queued by the message and folder actions. */
const apply: ExtensionJob = async (input, host) => {
  const i = input as ApplyInput;
  const run = new Run(host);
  const acct = await run.read(ACCOUNTS, i.account_id);
  if (!acct) return;
  let imap: Imap | null = null;
  try {
    imap = await imapOf(run, acct);
    const folderOf = new Map<string, Row | null>();
    const folder = async (id: string) => {
      if (!folderOf.has(id)) {
        const f = await run.read(FOLDERS, id);
        folderOf.set(id, f && f.account_id === acct.id ? f : null);
      }
      return folderOf.get(id) ?? null;
    };

    if (i.op === 'createFolder' || i.op === 'renameFolder' || i.op === 'deleteFolder') {
      const name = String(i.name ?? '').trim();
      if (i.op === 'createFolder') {
        await imap.create(encodeMailbox(name));
      } else {
        const f = await folder(String(i.folder_id));
        if (!f) return;
        if (i.op === 'deleteFolder') {
          await imap.remove(String(f.path));
          await run.delete(FOLDERS, f.id);
          return;
        }
        const delim = (await imap.list()).find((x) => x.path === f.path)?.delimiter ?? '';
        const parent = delim && String(f.path).includes(delim) ? String(f.path).slice(0, String(f.path).lastIndexOf(delim) + 1) : '';
        const path = parent + encodeMailbox(name);
        await imap.rename(String(f.path), path);
        // Same messages, same UIDs where the server keeps UIDVALIDITY; a sync checks it.
        await run.update(FOLDERS, f.id, { path, name });
      }
      if (await owns(run, acct)) await syncFolders(run, imap, acct);
      return;
    }

    const groups = new Map<string, Row[]>();
    for (const id of i.message_ids ?? []) {
      const m = await run.read(MESSAGES, id);
      if (!m || m.account_id !== acct.id) continue;
      const list = groups.get(String(m.folder_id)) ?? [];
      list.push(m);
      groups.set(String(m.folder_id), list);
    }
    const [trash] = i.op === 'delete' ? await run.rows(FOLDERS, { account_id: acct.id, type: 'trash' }, { limit: 1 }) : [];
    const target = i.op === 'move' ? await folder(String(i.folder_id)) : (trash ?? null);
    if (i.op === 'move' && !target) throw new Error('The target folder is gone.');

    for (const [folderId, msgs] of groups) {
      const f = await folder(folderId);
      if (!f) continue;
      const uids = msgs.map((m) => Number(m.uid));
      await imap.select(String(f.path));
      if (i.op === 'flags') {
        for (const [field, flag] of [['is_read', '\\Seen'], ['is_starred', '\\Flagged']] as const) {
          if (typeof i[field] === 'boolean') await imap.store(uids, i[field] ? '+' : '-', [flag]);
        }
        continue;
      }
      if (i.op === 'move' || (target && target.id !== f.id)) await imap.move(uids, String(target!.path));
      else await imap.expunge(uids);
      for (const m of msgs) await run.delete(MESSAGES, m.id);
    }
    // Moved messages have new UIDs there: import them now rather than at the next sync.
    if (target && i.op !== 'flags' && (await owns(run, acct))) await syncFolder(run, imap, acct, (await run.read(FOLDERS, target.id))!, []);
  } catch (err) {
    await run.update(ACCOUNTS, acct.id, { sync_error: message(err) });
  } finally {
    await imap?.logout();
  }
};

/**
 * Download one attachment: its part, fetched from the server, stored as the one
 * file its user asked for in `$files.write` (ADR 0032), and its id recorded on
 * the row. Queued by the `fetchAttachment` action (`fetch_status` `queued`).
 * A retried run's put answers the file an earlier attempt stored.
 */
const fetchAttachment: ExtensionJob = async (input, host) => {
  const run = new Run(host);
  const att = await run.read(ATTACHMENTS, (input as { attachment_id: string }).attachment_id);
  if (!att || att.file_id) return;
  let imap: Imap | null = null;
  try {
    const msg = await run.read(MESSAGES, String(att.message_id));
    const folder = msg && (await run.read(FOLDERS, String(msg.folder_id)));
    const acct = msg && (await run.read(ACCOUNTS, String(msg.account_id)));
    if (!msg || !folder) throw new Error('The message is gone.');
    if (!acct?.is_active) throw new Error('The account is gone or inactive.');
    if (!host.files) throw new Error('This engine cannot hand a job its files; downloads need 3.0.0-beta.109 or later.');
    imap = await imapOf(run, acct);
    const sel = await imap.select(String(folder.path));
    // Another UIDVALIDITY: the UID now names another message.
    if (String(sel.uidValidity) !== String(folder.uid_validity)) throw new Error('The folder changed on the mail server: sync, then try again.');
    const raw = (await imap.parts(Number(msg.uid), [String(att.section)])).get(String(att.section));
    if (!raw) throw new Error('The message is no longer on the mail server.');
    const file = await host.files.put(decodeTransfer(raw, String(att.encoding ?? '')));
    await run.update(ATTACHMENTS, att.id, { file_id: file.id, fetch_status: null, fetch_error: null });
  } catch (err) {
    await run.update(ATTACHMENTS, att.id, { fetch_status: 'failed', fetch_error: message(err) });
  } finally {
    await imap?.logout();
  }
};

export default { sync, syncAll, dropUnowned, send, apply, fetchAttachment };
