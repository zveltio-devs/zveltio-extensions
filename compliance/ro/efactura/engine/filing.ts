// Which invoices still have to reach ANAF, by when, and which go by themselves.
// The scheduled jobs run it (`watch`, `warn` in jobs.ts).

import { ActionRefusal, todayIn } from '@zveltio/sdk/extension';
import { type Data, EDITABLE, day, draftCreditNote, draftInvoice, num, prepareXml } from './actions.js';
import { INVOICES, SETTINGS } from './anaf.js';
import { addDays, fileBy, isWorkingDay, standing } from './deadline.js';

// biome-ignore lint/suspicious/noExplicitAny: rows of the data API
type Row = Record<string, any>;
export type ToFile = Row[];

/** How far back a run looks for issued documents: what is older was drafted by an earlier one. */
const LOOK_BACK_DAYS = 60;
/** Documents one run drafts; the rest waits an hour. */
const DRAFTED = 40;
/** An unfiled invoice; `submitting` is one whose upload nobody knows the outcome of. */
const OPEN = [...EDITABLE, 'submitting'];
const DEFAULT_DAYS = 3;

async function all(host: Data, collection: string, filter: Row, sort: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const { records } = await host.collections.list(collection, { filter, sort, order: 'asc', limit: 500, page, count: 'none' });
    out.push(...(records as Row[]));
    if ((records as Row[]).length < 500) return out;
  }
}

/** Documents of `finance/invoicing`; none when it is not installed. */
async function issuedSince(host: Data, collection: string, filter: Row): Promise<Row[]> {
  try {
    return await all(host, collection, filter, 'issue_date');
  } catch (err) {
    if ((err as { status?: number }).status === 404) return [];
    throw err;
  }
}

/** The rows of `collection` among `ids`, by id. */
async function byId(host: Data, collection: string, field: string, ids: string[]): Promise<Map<string, Row>> {
  const found = new Map<string, Row>();
  for (let i = 0; i < ids.length; i += 100) {
    const { records } = await host.collections.list(collection, { filter: { [field]: { in: ids.slice(i, i + 100) } }, limit: 100, count: 'none' });
    for (const r of records as Row[]) found.set(String(r[field]), r);
  }
  return found;
}

const refused = (err: unknown): err is ActionRefusal => err instanceof ActionRefusal;
const moved = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';

/**
 * Draft what was issued and has no e-Factura yet, then mark each unfiled
 * invoice by its deadline. Only documents dated from `watch_from` on, which
 * the first run sets to that day: what was issued before was filed in another
 * way. Answers the unfiled invoices, oldest first.
 */
export async function watchInvoices(host: Data, s: Row): Promise<ToFile> {
  const today = todayIn(host.timezone);
  if (!s.watch_from) await host.collections.update(SETTINGS, s.id, { watch_from: today });
  const from = s.watch_from ? day(s.watch_from) : today;
  const recent = [from, addDays(today, -LOOK_BACK_DAYS)].sort()[1];

  const invoices = (await issuedSince(host, 'invoices', { issue_date: { gte: recent } })).filter(
    (i) => i.number && (i.doc_type || 'invoice') === 'invoice' && !['draft', 'cancelled'].includes(i.status),
  );
  const notes = (await issuedSince(host, 'credit_notes', { issue_date: { gte: recent } })).filter(
    (n) => n.number && n.original_invoice_id && ['issued', 'partially_applied', 'applied'].includes(n.status),
  );
  let left = DRAFTED;
  for (const [field, docs, draft] of [
    ['source_invoice_id', invoices, draftInvoice],
    ['source_credit_note_id', notes, draftCreditNote],
  ] as const) {
    const known = await byId(host, INVOICES, field, docs.map((d) => String(d.id)));
    for (const doc of docs) {
      if (known.has(String(doc.id)) || left === 0) continue;
      try {
        await draft(host, doc);
        left--;
      } catch (err) {
        // Not filed in e-Factura (a supply without VAT to a buyer abroad), or drafted by a person meanwhile.
        if (!refused(err) && (err as { status?: number }).status !== 409) throw err;
      }
    }
  }

  const open = await all(host, INVOICES, { status: { in: OPEN }, invoice_date: { gte: from } }, 'invoice_date');
  const sources = await byId(host, 'invoices', 'id', open.flatMap((i) => (i.source_invoice_id ? [String(i.source_invoice_id)] : []))).catch((err) => {
    if ((err as { status?: number }).status === 404) return new Map<string, Row>();
    throw err;
  });
  const waiting: Row[] = [];
  for (const inv of open) {
    const cancelled = sources.get(String(inv.source_invoice_id))?.status === 'cancelled' && inv.status !== 'submitting';
    const by = fileBy(day(inv.invoice_date));
    const want: Row = cancelled ? { status: 'left_out', deadline: null, problem: null } : { file_by: by, deadline: standing(by, today) };
    const same = cancelled ? false : day(inv.file_by) === by && inv.deadline === want.deadline;
    if (!same) {
      try {
        await host.collections.update(INVOICES, String(inv.id), want, { expect: { status: [String(inv.status)] } });
      } catch (err) {
        if (moved(err)) continue;
        throw err;
      }
    }
    if (!cancelled) waiting.push({ ...inv, ...want });
  }
  return waiting;
}

/**
 * Whether an unfiled invoice goes by itself now, with its XML made: old enough,
 * and finished. Finished is one issued in invoicing, a storno, or one whose XML
 * a person generated; a draft typed by hand may be half done. One ANAF refused
 * waits for a person. What holds an invoice back is kept on it (`problem`).
 */
export async function readyToSend(host: Data, s: Row, inv: Row): Promise<boolean> {
  const issuedHere = inv.source_invoice_id || inv.source_credit_note_id || inv.storno_of;
  if (inv.status !== 'xml_generated' && !(inv.status === 'draft' && issuedHere)) return false;
  const days = s.send_after_days === null || s.send_after_days === undefined ? DEFAULT_DAYS : num(s.send_after_days);
  if (addDays(day(inv.invoice_date), days) > todayIn(host.timezone)) return false;
  let problem: string;
  let shown = inv.problem;
  try {
    const now = await prepareXml(host, String(inv.id));
    const src = inv.source_invoice_id
      ? await host.collections.read('invoices', String(inv.source_invoice_id))
      : inv.source_credit_note_id
        ? await host.collections.read('credit_notes', String(inv.source_credit_note_id))
        : null;
    // A draft cut short while it was written, or changed since: a person looks at it first.
    if (!src || Math.abs(Math.abs(num(now.total)) - num(src.total)) <= 0.02) return true;
    // Making the XML cleared what the row said.
    shown = null;
    problem = `Its total is ${num(now.total).toFixed(2)}, and the issued document's is ${num(src.total).toFixed(2)}. Check it and send it by hand.`;
  } catch (err) {
    if (moved(err)) return false;
    if (!refused(err)) throw err;
    problem = err.message;
  }
  if (shown !== problem) await host.collections.update(INVOICES, String(inv.id), { problem });
  return false;
}

const LISTED = 30;

/** The morning message, or null when there is nothing to say. In Romanian: it is about a duty to ANAF. */
export async function warning(host: Data, s: Row): Promise<{ subject: string; text: string } | null> {
  const today = todayIn(host.timezone);
  if (!isWorkingDay(today)) return null;
  const rows = (await all(host, INVOICES, { status: { in: OPEN }, deadline: { in: ['soon', 'late'] } }, 'file_by')) as Row[];
  if (!rows.length) return null;
  const late = rows.filter((r) => day(r.file_by) < today).length;
  const ro = (d: unknown) => day(d).split('-').reverse().join('.');
  const lines = rows.slice(0, LISTED).map((r) => {
    const passed = day(r.file_by) < today ? 'termen depășit' : 'termen';
    return `- ${r.invoice_number}, ${r.buyer_name}: ${passed} ${ro(r.file_by)}${r.status === 'rejected' ? ', refuzată de ANAF' : r.problem ? ', are date de completat' : ''}`;
  });
  if (rows.length > LISTED) lines.push(`- și încă ${rows.length - LISTED}`);
  const expired = s.last_error ? '\n\nLegătura cu ANAF are o problemă. Verific-o în pagina de conectare e-Factura.' : '';
  return {
    subject: late ? `e-Factura: facturi netrimise ${rows.length}, cu termenul depășit ${late}` : `e-Factura: facturi de trimis la ANAF, ${rows.length}`,
    text: `Facturi netrimise la ANAF, cu termenul legal de 5 zile lucrătoare aproape sau depășit:\n\n${lines.join('\n')}${expired}\n`,
  };
}
