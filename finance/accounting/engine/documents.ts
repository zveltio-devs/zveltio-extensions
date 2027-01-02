// Invoices into the books by themselves: what `finance/invoicing` issued, what
// `finance/purchases` approved, and the money on both. The job compares each
// document with what it posted for it (`posted_documents`) and settles the
// difference: a new one is posted, a changed or withdrawn one is taken back with
// a reversal and posted again as it is now. What left the stock of
// `operations/inventory` is posted at its cost, a day at a time, and a till of
// `operations/pos` when it is closed, and what employees spent (`finance/expenses`)
// and the salaries of a month (`hr/payroll`) when they are approved. None of them
// knows of it; a firm that installed only one gets that one's entries.
import { ActionRefusal, type ExtensionAction, type ExtensionJob, todayIn } from '@zveltio/sdk/extension';
import { E, type Host, L, type Line, type Row, all, balanced, day, money, openYear, takeBack, writeLines } from './actions.js';
import {
  type Bought,
  COSTED,
  type Deduct,
  type Entry,
  type FirmVat,
  type Months,
  PURPOSES,
  type Purpose,
  type RateAt,
  balanceEntry,
  claimEntries,
  payrollEntries,
  goodsEntry,
  looseNote,
  monthEnds,
  purchaseEntries,
  revaluedOn,
  saleEntries,
  tillEntry,
  toCents,
} from './entries.js';

const DOCS = 'posted_documents';
const SETTINGS = 'posting_settings';
const ACCOUNTS = 'posting_accounts';
const SUPPLIERS = 'supplier_accounts';
const PARTS = 'purchase_parts';
/** A row with this mark is settled again though its document did not change. */
const AGAIN = 'again';
const MOVES = 'stock_movements';
const TILLS = 'pos_sessions';
const CLAIMS = 'expense_reports';
const MONTHS = 'payroll_periods';
/** What nothing but its own row tells has changed. */
const BY_ROW = new Set([CLAIMS, MONTHS]);
/** What is posted only when asked for, by the setting that asks. */
const ASKED: Record<string, string> = { [MOVES]: 'stock_cost', [TILLS]: 'till', [CLAIMS]: 'expenses', [MONTHS]: 'payroll' };
const off = (s: Row, collection: string) => collection in ASKED && !s[ASKED[collection] as string];

/** The data API calls one run may make, under the engine's 1,000, and its time; the rest waits for the next run. */
const RUN_CALLS = 700;
const RUN_MS = 35_000;
/** The BNR publishes no rate on days off; one older than this is another week's. */
const RATE_DAYS = 7;

const records = (res: Row) => (res.records as Row[]) ?? [];

async function settings(host: Host): Promise<Row | undefined> {
  return records(await host.collections.list(SETTINGS, { limit: 1, count: 'none' }))[0];
}

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** `read` of another extension's records, or null where that extension is not installed. */
export async function installed<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    if ((err as { status?: number }).status === 404) return null;
    throw err;
  }
}

interface Run {
  host: Host;
  from: string;
  today: string;
  /** What is revalued, to the last day of the last month that is over. */
  months: Months;
  accounts: Map<string, string>;
  /** The chart's numbers by account, read when a purchase needs them. */
  codes?: Map<string, string>;
  /** Set when purchases need it: how the firm stands with VAT, or null while its details are not filled in. */
  firm?: FirmVat | null;
  rates: Map<string, number | null>;
  calls: number;
  until: number;
}

const spent = (run: Run) => run.calls >= RUN_CALLS || Date.now() > run.until;

async function firmVat(run: Run): Promise<FirmVat | null> {
  if (run.firm === undefined) {
    const found = await installed(run.host.collections.list('company_profile', { sort: 'created_at', order: 'asc', limit: 1, count: 'none' }));
    const c = found && records(found)[0];
    run.firm = !c ? null : c.vat_payer === false ? 'none' : c.vat_on_collection ? 'cash' : 'normal';
    run.calls++;
  }
  return run.firm;
}

/** The rates a document's days need, read before its entries are worked out. */
export async function ratesFor(run: Pick<Run, 'host' | 'rates' | 'calls'>, currency: string, dates: string[]): Promise<RateAt> {
  const newest = async (from: string, to: string, date: string) => {
    const filter = { from_currency: from, to_currency: to, date: { lte: date } };
    const r = records(await run.host.collections.list('exchange_rates', { filter, limit: 1, sort: 'date', order: 'desc', count: 'none' }))[0];
    run.calls++;
    return r && Number(r.rate) > 0 && day(r.date) >= shift(date, -RATE_DAYS) ? { rate: Number(r.rate), date: day(r.date) } : null;
  };
  if (currency !== 'RON') {
    for (const date of new Set(dates)) {
      if (run.rates.has(`${currency}:${date}`)) continue;
      const direct = await newest(currency, 'RON', date);
      const inverse = direct?.date === date ? null : await newest('RON', currency, date);
      const rate = direct && (!inverse || direct.date >= inverse.date) ? direct.rate : inverse ? Math.round(1e6 / inverse.rate) / 1e6 : null;
      run.rates.set(`${currency}:${date}`, rate);
    }
  }
  return (c, date) => run.rates.get(`${c}:${date}`) ?? null;
}

const currencyOf = (r: Row) => String(r.currency ?? 'RON');

/** A document changed, or, in another currency, a month passed while it was not paid. */
function markOf(run: Run, collection: string, d: Row): string {
  const open = collection !== 'credit_notes' && currencyOf(d) !== 'RON' && (!d.paid_at || day(d.paid_at) >= `${run.months.until.slice(0, 7)}-01`);
  return `${d.updated_at}|${run.from}${open ? `|${run.months.until}` : ''}`;
}

/** What a document is known by before anything is posted for it. */
interface Root {
  key: string;
  /** Changes whenever the document does, or the day posting starts from. */
  seen: string;
  doc: Row;
  entries: Entry[];
  /** The same mark for the credit notes settled with an invoice, by their row's key. */
  notes?: Map<string, string>;
  /** Kept from the first posting: a firm that registers for VAT later does not change what it bought before. */
  firm?: FirmVat;
  choice?: Choice;
}

/** Where a supplier's invoice goes: what a person chose for it, else the supplier's rule, else nothing. */
interface Choice {
  account_id: string | null;
  deduct: Deduct;
  /** The VAT the firm owes on it is at 11%. */
  reduced: boolean;
}

/** The ledger lines of an entry, each on its account; refused while one of its accounts is not chosen. */
function ledger(run: Run, e: Entry, purchases?: string | null): Line[] {
  return e.lines.map((l) => {
    const account = l.account ?? ((l.to === 'purchases' && purchases) || run.accounts.get(l.to));
    if (!account) throw new ActionRefusal(409, 'account_not_chosen', `Choose the account for "${l.to}" (${PURPOSES[l.to][0]}) in Accounts for documents.`);
    return {
      account_id: account,
      debit: money(Math.max(l.amount, 0)),
      credit: money(Math.max(-l.amount, 0)),
      ...(l.note ? { description: l.note } : {}),
      ...(l.vat ? { vat_kind: l.vat.kind, vat_base: money(Math.abs(l.vat.base)) } : {}),
      ...(l.foreign !== undefined ? { currency: e.currency, exchange_rate: e.rate, amount_foreign: money(Math.abs(l.foreign)) } : {}),
    };
  });
}

/**
 * Take back what a document's row posted, on the entry's own day, or today when
 * its year is closed since or the document itself was cancelled today. One a
 * person voided already is left as it is. Refuses before it writes.
 */
async function takeBackPosted(run: Run, entryId: unknown, cancelled: boolean): Promise<void> {
  const e = await run.host.collections.read(E, String(entryId));
  run.calls++;
  if (!e || e.status !== 'posted') return;
  const own = day(e.date);
  let on = cancelled && run.today > own ? run.today : own;
  if (on === own) {
    await openYear(run.host, own).catch((err) => {
      if (!(err instanceof ActionRefusal)) throw err;
      on = run.today;
    });
  }
  await takeBack(run.host, e, on);
  run.calls += 10;
}

/** Bring what is posted for one document to what it asks for now. */
async function settle(run: Run, root: Root): Promise<void> {
  const { host } = run;
  const rows = await all(host, DOCS, { root: root.key });
  run.calls++;
  const known = new Map(rows.map((r) => [String(r.key), r]));
  const supplier = root.doc.supplier_id ? String(root.doc.supplier_id) : null;
  let problems = false;

  for (const e of root.entries) {
    const row = known.get(e.key);
    if ((e.lines.length === 0 && !e.problem) || (e.date < run.from && !row?.entry_id)) continue;
    known.delete(e.key);
    const fingerprint = JSON.stringify([e.date, e.number, e.currency, e.rate, e.lines]);
    const head: Row = {
      key: e.key,
      root: root.key,
      kind: e.kind,
      document_date: e.date,
      document_number: e.number,
      partner: e.partner,
      amount: money(e.total),
      currency: e.currency,
      ...(e.kind === 'purchase' ? { supplier_id: supplier, firm_vat: root.firm } : {}),
    };
    const save = async (data: Row) => {
      run.calls++;
      return row ? host.collections.update(DOCS, String(row.id), data) : host.collections.insert(DOCS, { ...head, ...data });
    };
    if (row?.entry_id && row.fingerprint === fingerprint && !e.problem) {
      if (row.status !== 'posted') await save({ status: 'posted', problem: null });
      continue;
    }
    try {
      if (e.problem) throw new ActionRefusal(409, 'no_rate', e.problem);
      // Nothing chosen: the general account, to be looked at.
      const chosen = e.kind === 'purchase' ? (root.choice?.account_id ?? null) : null;
      const guessed = e.kind === 'purchase' && !chosen;
      const lines = ledger(run, e, chosen);
      balanced(lines);
      const fy = await openYear(host, e.date);
      run.calls++;
      if (row?.entry_id) await takeBackPosted(run, row.entry_id, false);
      const entry = await post(run, e, lines, fy);
      await save({
        ...head,
        status: 'posted',
        problem: null,
        entry_id: entry,
        fingerprint,
        to_check: e.check ?? (guessed ? 'account' : null),
        ...(e.kind === 'purchase' ? { account_id: chosen ?? run.accounts.get('purchases'), deduct: root.choice?.deduct ?? 'full', reduced: root.choice?.reduced ?? false } : {}),
      });
    } catch (err) {
      // Every refusal comes before the first write, so the run goes on with the rest.
      if (!(err instanceof ActionRefusal)) throw err;
      problems = true;
      if (row?.status !== 'problem' || row.problem !== err.message) await save({ status: 'problem', problem: err.message, ...(row ? {} : { fingerprint: null }) });
    }
  }

  // Not asked for any more: a payment deleted, an invoice cancelled or sent back to be checked.
  for (const [key, row] of known) {
    if (row.status === 'not_posted') continue;
    try {
      if (row.entry_id) await takeBackPosted(run, row.entry_id, key === root.key && root.doc.status === 'cancelled');
    } catch (err) {
      if (!(err instanceof ActionRefusal)) throw err;
      problems = true;
      if (row.problem !== err.message) await host.collections.update(DOCS, String(row.id), { status: 'problem', problem: err.message });
      continue;
    }
    if (key === root.key) await host.collections.update(DOCS, String(row.id), { status: 'not_posted', entry_id: null, fingerprint: null, problem: null, to_check: null });
    else await host.collections.delete(DOCS, String(row.id));
    run.calls++;
  }

  // Each document's row says how it was when it was settled, so the next run passes it by until it changes.
  const marks = new Map([[root.key, root.seen], ...(root.notes ?? [])]);
  for (const row of await all(host, DOCS, { root: root.key })) {
    const seen = problems ? null : marks.get(String(row.key));
    marks.delete(String(row.key));
    if (seen === undefined || (row.seen ?? null) === seen) continue;
    await host.collections.update(DOCS, String(row.id), { seen });
    run.calls++;
  }
  run.calls++;
  if (!marks.has(root.key)) return;
  const { doc } = root;
  await host.collections.insert(DOCS, {
    key: root.key,
    root: root.key,
    kind: root.key.startsWith(TILLS) ? 'till' : root.key.startsWith(CLAIMS) ? 'expenses' : root.key.startsWith(MONTHS) ? 'payroll' : root.key.startsWith('purchase') ? 'purchase' : root.key.startsWith('credit') ? 'credit_note' : 'sale',
    document_date: day(doc.issue_date),
    document_number: doc.number ?? null,
    partner: doc.client_name ?? doc.supplier_name ?? null,
    amount: Number(doc.total ?? 0),
    currency: currencyOf(doc),
    status: 'not_posted',
    // One of its payments could not be posted: that row is tried again, and this one with it.
    seen: problems ? null : root.seen,
  });
  run.calls++;
}

async function post(run: Run, e: Entry, lines: Line[], fy: string | null): Promise<string> {
  const { host } = run;
  const entry = await host.collections.insert(E, { date: e.date, description: e.description.slice(0, 2000), reference: e.number || null, fiscal_year_id: fy });
  const id = String(entry.id);
  await writeLines(host, id, lines);
  await host.collections.update(E, id, { status: 'posted' }, { expect: { status: ['draft'] } });
  run.calls += 2 + lines.length;
  return id;
}

/** The parts of a supplier's invoice, each with its account and how much of its VAT is taken back; one, unless a person divided it. */
export function boughtOf(row: Row | undefined, parts: Row[], codes: Map<string, string>): Bought[] {
  if (!parts.length) return [{ base: 1, rate: 1, deduct: (row?.deduct as Deduct | null) ?? 'full', reduced: row?.reduced === true, code: codes.get(String(row?.account_id)) }];
  const inOrder = [...parts].sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || String(a.id).localeCompare(String(b.id)));
  return inOrder.map((p) => ({
    account: String(p.account_id),
    code: codes.get(String(p.account_id)),
    base: toCents(p.amount),
    rate: Number(p.vat_rate ?? 0),
    deduct: (p.deduct as Deduct | null) ?? 'full',
    reduced: p.reduced === true,
  }));
}

async function boughtFor(run: Run, doc: Row, row: Row | undefined, approved: boolean): Promise<{ choice: Choice; bought: Bought[] }> {
  const { host } = run;
  if (!approved && !row) return { choice: { account_id: null, deduct: 'full', reduced: false }, bought: boughtOf(undefined, [], new Map()) };
  const parts = row ? await all(host, PARTS, { document_id: row.id }) : [];
  // Sent back to be corrected: its lines may change, so it is divided again.
  if (!approved) for (const p of parts) await host.collections.delete(PARTS, String(p.id));
  let from = row?.account_id ? row : undefined;
  if (!from && doc.supplier_id) from = records(await host.collections.list(SUPPLIERS, { filter: { supplier_id: doc.supplier_id }, limit: 1, count: 'none' }))[0];
  run.codes ??= new Map((await all(host, 'accounts', {})).map((a) => [String(a.id), String(a.code)]));
  run.calls += 3 + (approved ? 0 : parts.length);
  const choice = { account_id: from ? String(from.account_id) : null, deduct: (from?.deduct as Deduct | null) ?? 'full', reduced: from?.reduced === true };
  return { choice, bought: boughtOf(choice, approved ? parts : [], run.codes) };
}

/** What a closed till sold. Its sales and refunds are final, so it is settled once. */
async function till(run: Run, id: string): Promise<void> {
  const { host } = run;
  const session = await host.collections.read(TILLS, id);
  run.calls++;
  if (!session?.closed_at) return;
  const date = todayIn(host.timezone, new Date(String(session.closed_at)));
  const orders = await all(host, 'pos_orders', { session_id: id, status: 'paid' });
  const lines = new Map<string, Row[]>();
  const ids = orders.map((o) => String(o.id));
  for (let i = 0; i < ids.length; i += 200) {
    for (const l of await all(host, 'pos_order_lines', { order_id: { in: ids.slice(i, i + 200) } })) lines.set(String(l.order_id), [...(lines.get(String(l.order_id)) ?? []), l]);
    run.calls += 2;
  }
  const named = [...new Set([...lines.values()].flat().map((l) => l.product_id).filter(Boolean).map(String))];
  const services = new Set<string>();
  for (let i = 0; i < named.length; i += 200) {
    for (const p of await all(host, 'products', { id: { in: named.slice(i, i + 200) }, kind: 'service' })) services.add(String(p.id));
    run.calls++;
  }
  run.calls += 1 + Math.ceil(orders.length / 500);
  const entry = tillEntry({
    session,
    date,
    orders: orders.map((order) => ({ order, lines: lines.get(String(order.id)) ?? [] })),
    service: (l) => services.has(String(l.product_id)),
    registered: (await firmVat(run)) !== 'none',
  });
  return settle(run, { key: entry.key, seen: markOf(run, TILLS, session), doc: { issue_date: date, number: session.name }, entries: [entry] });
}

/** An approved expense report with what was paid back on it. What was approved stays as it is, so only the payments change. */
async function claim(run: Run, id: string): Promise<void> {
  const { host } = run;
  const report = await host.collections.read(CLAIMS, id);
  run.calls++;
  if (!report?.approved_at) return;
  const of = (collection: string) => all(host, collection, { report_id: id });
  const [expenses, trips, perDiem, paid] = [await of('expenses'), await of('mileage_entries'), await of('per_diem_entries'), await of('expense_reimbursements')];
  run.calls += 4;
  const date = todayIn(host.timezone, new Date(String(report.approved_at)));
  const firm = await firmVat(run);
  const rateAt = await ratesFor(run, currencyOf(report), [date, ...paid.map((p) => day(p.payment_date))]);
  const entries = claimEntries({ report, date, expenses, trips, perDiem, paid, registered: firm && firm !== 'none' }, rateAt);
  const doc = { issue_date: date, number: String(report.title).slice(0, 100), client_name: report.claimant, total: report.grand_total, currency: report.currency };
  return settle(run, { key: `${CLAIMS}:${id}`, seen: `${report.updated_at}|${run.from}`, doc, entries });
}

/** An approved month of **Payroll**: what was approved stays as it is, so only its payment comes after. */
async function payroll(run: Run, id: string): Promise<void> {
  const { host } = run;
  const period = await host.collections.read(MONTHS, id);
  run.calls++;
  if (!period?.approved_at) return;
  const of = (collection: string) => all(host, collection, { period_id: id });
  const [slips, leaves, changes] = [await of('payroll_entries'), await of('payroll_sick_leave'), await of('payroll_adjustments')];
  run.calls += 3 + Math.ceil(slips.length / 500);
  const people = new Set(slips.map((s) => s.employee_id));
  const ids = new Set(slips.map((s) => s.id));
  const sum = (rows: Row[], ...fields: string[]) => rows.reduce((t, r) => t + fields.reduce((s, f) => s + toCents(r[f]), 0), 0);
  const date = new Date(Date.UTC(Number(period.year), Number(period.month), 0)).toISOString().slice(0, 10);
  const entries = payrollEntries({
    period,
    date,
    paidOn: period.paid_at ? todayIn(host.timezone, new Date(String(period.paid_at))) : null,
    slips,
    fund: sum(leaves.filter((l) => people.has(l.employee_id)), 'fund_amount', 'previous_fund'),
    advances: sum(changes.filter((c) => c.type === 'advance' && ids.has(c.entry_id)), 'amount'),
  });
  const [month] = entries as [Entry];
  return settle(run, { key: month.key, seen: `${period.updated_at}|${run.from}`, doc: { issue_date: date, number: month.number, total: month.total / 100 }, entries });
}

/** One invoice, credit note or supplier invoice, read whole and settled. */
async function document(run: Run, collection: string, id: string): Promise<void> {
  if (collection === MOVES) return goodsDay(run, id, (await goodsSince(run, id, id)).days.get(id) ?? []);
  if (collection === TILLS) return till(run, id);
  if (collection === CLAIMS) return claim(run, id);
  if (collection === MONTHS) return payroll(run, id);
  const { host } = run;
  const c = host.collections;
  const doc = await c.read(collection, id);
  run.calls++;
  if (!doc) return;
  const seen = markOf(run, collection, doc);
  const ends = currencyOf(doc) === 'RON' ? [] : revaluedOn(day(doc.issue_date), run.months);
  const key = `${collection}:${id}`;

  if (collection === 'purchase_invoices') {
    const approved = ['approved', 'partially_paid', 'paid'].includes(String(doc.status));
    const payments = await all(host, 'purchase_payments', { invoice_id: id });
    const before = records(await c.list(DOCS, { filter: { key }, limit: 1, count: 'none' }))[0];
    run.calls += 2;
    const firm = (before?.entry_id && (before.firm_vat as FirmVat)) || (await firmVat(run));
    const { choice, bought } = await boughtFor(run, doc, before, approved);
    if (!firm && approved) {
      const problem = 'Fill in the company details in Invoicing: whether the firm is registered for VAT decides how its purchases are posted.';
      const entry = purchaseEntries({ invoice: doc, payments: [] }, 'none', () => null)[0] as Entry;
      return settle(run, { key, seen, doc, entries: [{ ...entry, problem }] });
    }
    const rateAt = await ratesFor(run, currencyOf(doc), [day(doc.issue_date), ...payments.map((p) => day(p.payment_date)), ...ends]);
    const entries = approved ? purchaseEntries({ invoice: doc, payments, bought }, firm ?? 'none', rateAt, run.months) : [];
    return settle(run, { key, seen, doc, entries, firm: firm ?? undefined, choice });
  }

  if (collection === 'credit_notes') {
    const rateAt = await ratesFor(run, currencyOf(doc), [day(doc.issue_date)]);
    return settle(run, { key, seen, doc, entries: [looseNote(doc, rateAt)] });
  }

  const [lines, payments, notes] = [
    await all(host, 'invoice_lines', { invoice_id: id }),
    await all(host, 'invoice_payments', { invoice_id: id }),
    await all(host, 'credit_notes', { original_invoice_id: id, status: { in: ['issued', 'partially_applied', 'applied'] } }),
  ];
  const named = [...new Set(lines.map((l) => l.product_id).filter(Boolean).map(String))];
  const products = named.length ? await installed(all(host, 'products', { id: { in: named } })) : [];
  run.calls += 4;
  const goods = new Set((products ?? []).filter((p) => p.kind === 'product').map((p) => String(p.id)));
  const rateAt = await ratesFor(run, currencyOf(doc), [...payments.filter((p) => p.payment_method !== 'credit_note').map((p) => day(p.payment_date)), ...ends]);
  const sale = {
    invoice: doc,
    lines: lines.map((l) => ({ base: Number(l.quantity ?? 0) * Number(l.unit_price ?? 0), goods: goods.has(String(l.product_id)), advance: Boolean(l.advance) })),
    notes,
    payments,
  };
  return settle(run, {
    key,
    seen,
    doc,
    entries: saleEntries(sale, rateAt, run.months),
    notes: new Map(notes.map((n) => [`credit_notes:${n.id}`, `${n.updated_at}|${run.from}`])),
  });
}

/** Whether a document that has nothing posted has nothing to post: most of what a firm issued before the start. */
function idle(collection: string, d: Row, from: string, timezone: string): boolean {
  if (collection === TILLS) return todayIn(timezone, new Date(String(d.closed_at))) < from;
  if (collection === CLAIMS) return Boolean(d.reimbursed_at) && todayIn(timezone, new Date(String(d.reimbursed_at))) < from;
  if (collection === MONTHS) return Boolean(d.paid_at) && todayIn(timezone, new Date(String(d.paid_at))) < from;
  if (d.status === 'received' || d.status === 'rejected') return true;
  const old = day(d.issue_date) < from;
  if (collection === 'credit_notes') return old;
  const unpaid = Number(d.amount_paid ?? 0) === 0;
  // Still owed in another currency: it is revalued each month since the start.
  if (unpaid && currencyOf(d) !== 'RON' && d.status !== 'cancelled' && d.doc_type !== 'proforma') return false;
  if (unpaid) return old || d.status === 'cancelled' || d.doc_type === 'proforma';
  return old && Boolean(d.paid_at) && day(d.paid_at) < from;
}

const SCAN: Record<string, { filter: Row; fields: string }> = {
  invoices: {
    filter: { status: { neq: 'draft' }, doc_type: { in: ['invoice', 'proforma'] } },
    fields: 'id,updated_at,issue_date,status,doc_type,currency,amount_paid,paid_at',
  },
  credit_notes: { filter: { status: { neq: 'draft' } }, fields: 'id,updated_at,issue_date,status,original_invoice_id' },
  purchase_invoices: { filter: {}, fields: 'id,updated_at,issue_date,status,doc_type,currency,amount_paid,paid_at' },
  [TILLS]: { filter: { status: 'closed' }, fields: 'id,updated_at,closed_at' },
  [CLAIMS]: { filter: { status: { in: ['approved', 'reimbursed'] } }, fields: 'id,updated_at,reimbursed_at' },
  [MONTHS]: { filter: { status: { in: ['approved', 'closed'] } }, fields: 'id,updated_at,paid_at' },
};

/** Settle what changed in one collection since a day; false when the run has to stop before the end. */
async function changed(run: Run, collection: string, since: string | null): Promise<boolean> {
  const { host } = run;
  const { filter, fields } = SCAN[collection] as { filter: Row; fields: string };
  const f = { ...filter, ...(since ? { updated_at: { gte: `${since}T00:00:00.000Z` } } : {}) };
  // Asked without naming fields: 3.0.0-beta.155 and before answer that those of a missing collection are unknown.
  run.calls++;
  if (!(await installed(host.collections.list(collection, { limit: 1, count: 'none' })))) return true;
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter: f, fields, sort: 'created_at', order: 'asc', limit: 500, page, count: 'none' });
    run.calls++;
    const found = records(res);
    const keys = found.map((d) => `${collection}:${d.id}`);
    const rows = keys.length ? records(await host.collections.list(DOCS, { filter: { key: { in: keys } }, limit: 500, count: 'none' })) : [];
    run.calls++;
    const known = new Map(rows.map((r) => [String(r.key), r]));
    for (const d of found) {
      const row = known.get(`${collection}:${d.id}`);
      // One with a problem is tried again after everything new.
      if (row ? !row.seen || row.seen === (BY_ROW.has(collection) ? `${d.updated_at}|${run.from}` : markOf(run, collection, d)) : idle(collection, d, run.from, host.timezone)) continue;
      if (spent(run)) return false;
      // A note on an invoice is settled with it: the note changes what is open there.
      if (d.original_invoice_id) await document(run, 'invoices', String(d.original_invoice_id));
      else await document(run, collection, String(d.id));
    }
    if (found.length < 500) return true;
  }
}

/** Revalue the money kept in other currencies at each of these month ends, from what the books hold on its accounts. */
async function postBalances(run: Run, ends: string[]): Promise<void> {
  const { host } = run;
  const purposes = (['bank_currency', 'cash_currency'] as const).filter((p) => run.accounts.has(p));
  const lines = ends.length ? await all(host, L, { account_id: { in: [...new Set(purposes.map((p) => run.accounts.get(p)))] } }) : [];
  if (!lines.length) return;
  const ids = [...new Set(lines.map((l) => String(l.entry_id)))];
  const dates = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    for (const e of await all(host, E, { id: { in: ids.slice(i, i + 200) } })) if (e.status !== 'draft') dates.set(String(e.id), day(e.date));
    run.calls++;
  }
  const rows = new Map((await all(host, DOCS, { kind: 'revaluation' })).map((r) => [String(r.key), r]));
  run.calls += 2 + Math.ceil(lines.length / 500);
  for (const purpose of purposes) {
    const own = lines
      .filter((l) => l.account_id === run.accounts.get(purpose) && dates.has(String(l.entry_id)) && currencyOf(l) !== 'RON')
      .map((l) => {
        const lei = toCents(l.debit) - toCents(l.credit);
        return { entry: String(l.entry_id), date: dates.get(String(l.entry_id)) as string, currency: currencyOf(l), lei, foreign: Math.sign(lei) * toCents(l.amount_foreign) };
      });
    for (const currency of new Set(own.map((l) => l.currency))) {
      const kept = own.filter((l) => l.currency === currency);
      for (const end of ends) {
        const before = rows.get(`balances:${purpose}:${currency}:${end}`);
        const held = { foreign: 0, lei: 0 };
        for (const l of kept) {
          if (l.date > end || l.entry === before?.entry_id) continue;
          held.foreign += l.foreign;
          held.lei += l.lei;
        }
        const entry = balanceEntry(purpose, currency, end, held, await ratesFor(run, currency, held.foreign ? [end] : []));
        if (!entry.lines.length && !entry.problem && !before) continue;
        await settle(run, { key: entry.key, seen: end, doc: {}, entries: [entry] });
        // The next month end starts from this one.
        for (const l of kept) if (l.entry === before?.entry_id) l.lei = 0;
        kept.push({ entry: '', date: end, currency, lei: entry.lines[0]?.amount ?? 0, foreign: 0 });
      }
    }
  }
}

/** What moved in stock on each day from `from` to `to`, in the firm's zone, and the last day read whole: a run may stop before `to`. */
async function goodsSince(run: Run, from: string, to: string): Promise<{ days: Map<string, Row[]>; whole: string }> {
  const days = new Map<string, Row[]>();
  // The day before, in UTC: the firm's day may begin on it.
  const filter = { type: { in: COSTED }, created_at: { gte: `${shift(from, -1)}T00:00:00.000Z` } };
  const fields = 'id,created_at,product_id,type,quantity,unit_cost';
  let last = '';
  for (let page = 1; ; page++) {
    const found = records(await run.host.collections.list(MOVES, { filter, fields, sort: 'created_at', order: 'asc', limit: 500, page, count: 'none' }));
    run.calls++;
    for (const m of found) {
      last = todayIn(run.host.timezone, new Date(String(m.created_at)));
      if (last >= from && last <= to) days.set(last, [...(days.get(last) ?? []), m]);
    }
    if (found.length < 500 || last > to) return { days, whole: to };
    if (spent(run)) {
      days.delete(last);
      return { days, whole: shift(last, -1) };
    }
  }
}

/** Post what the goods that left the stock on one day cost. */
async function goodsDay(run: Run, date: string, moves: Row[]): Promise<void> {
  const { host } = run;
  const unknown = [...new Set(moves.filter((m) => m.unit_cost == null).map((m) => String(m.product_id)))];
  const items = unknown.length ? await all(host, 'stock_items', { product_id: { in: unknown } }) : [];
  const products = unknown.length ? await all(host, 'products', { id: { in: unknown } }) : [];
  run.calls += 2;
  const costs = new Map(items.map((i) => [String(i.product_id), i.avg_cost != null ? Number(i.avg_cost) : Number(i.cost_price ?? 0) || null]));
  const names = new Map(products.map((p) => [String(p.id), String(p.name)]));
  const entry = goodsEntry(
    date,
    moves,
    (id) => costs.get(id) ?? null,
    (id) => names.get(id) ?? id,
  );
  await settle(run, { key: entry.key, seen: date, doc: {}, entries: [entry] });
}

/**
 * Each day that is over, once: the entry of a day still open would be taken back
 * with every sale. A day already posted stays as it is when posting starts again.
 */
async function postGoods(run: Run, s: Row): Promise<void> {
  if (!s.stock_cost) return;
  // A sale begun before midnight may be written a little after it.
  const until = shift(todayIn(run.host.timezone, new Date(Date.now() - 600_000)), -1);
  const next = s.stock_day ? shift(day(s.stock_day), 1) : run.from;
  const from = next > run.from ? next : run.from;
  if (from > until || !(await installed(run.host.collections.list(MOVES, { limit: 1, count: 'none' })))) return;
  const read = await goodsSince(run, from, until);
  const posted = new Set((await all(run.host, DOCS, { kind: 'cost_of_goods' })).map((r) => String(r.key)));
  run.calls += 2;
  let done = read.whole;
  for (const [date, moves] of [...read.days].sort(([a], [b]) => a.localeCompare(b))) {
    if (spent(run)) {
      done = shift(date, -1);
      break;
    }
    if (!posted.has(`${MOVES}:${date}`)) await goodsDay(run, date, moves);
  }
  if (done >= from) await run.host.collections.update(SETTINGS, String(s.id), { stock_day: done });
}

/**
 * What was posted for a document that is not there any more is taken back, today.
 * A deleted record tells nobody, so each posted one is looked up, once a day.
 * False when the run has to stop before the end.
 */
async function withdrawDeleted(run: Run, s: Row): Promise<boolean> {
  const { host } = run;
  for (const collection of Object.keys(SCAN)) {
    if (off(s, collection)) continue;
    run.calls++;
    // Its extension was removed: the books keep what it posted.
    if (!(await installed(host.collections.list(collection, { limit: 1, count: 'none' })))) continue;
    const gone: Row[] = [];
    for (let page = 1; ; page++) {
      const filter = { key: { starts_with: `${collection}:` }, status: { in: ['posted', 'problem'] } };
      const rows = records(await host.collections.list(DOCS, { filter, fields: 'id,key,root,document_date', sort: 'id', limit: 500, page, count: 'none' }));
      const ids = rows.map((r) => String(r.key).slice(collection.length + 1));
      const found = ids.length ? records(await host.collections.list(collection, { filter: { id: { in: ids } }, fields: 'id', limit: 500, count: 'none' })) : [];
      run.calls += 2;
      const there = new Set(found.map((d) => String(d.id)));
      gone.push(...rows.filter((_, i) => !there.has(ids[i] as string)));
      if (rows.length < 500) break;
    }
    for (const row of gone) {
      if (spent(run)) return false;
      const root = String(row.root);
      if (root !== row.key) {
        // A credit note settled with its invoice: that one is settled again without it.
        const [c, id] = root.split(':') as [string, string];
        await document(run, c, id);
        continue;
      }
      const notes = (await all(host, DOCS, { root })).map((r) => String(r.key)).filter((k) => k !== root && k.startsWith('credit_notes:'));
      await settle(run, { key: root, seen: 'deleted', doc: { status: 'cancelled', issue_date: row.document_date }, entries: [] });
      // Its credit notes are still there, and now stand by themselves.
      for (const key of notes) await document(run, 'credit_notes', key.slice('credit_notes:'.length));
    }
  }
  return true;
}

/** Post every document that is new or changed; then try again those that could not be posted. */
export async function postAll(host: Host): Promise<void> {
  const s = await settings(host);
  if (!s?.post_from) return;
  const accounts = new Map((await all(host, ACCOUNTS, {})).filter((r) => r.account_id).map((r) => [String(r.purpose), String(r.account_id)]));
  const from = day(s.post_from);
  const today = todayIn(host.timezone);
  const until = shift(`${today.slice(0, 7)}-01`, -1);
  const run: Run = {
    host,
    from,
    today,
    months: { from, until },
    accounts,
    rates: new Map(),
    calls: 3,
    until: Date.now() + RUN_MS,
  };
  const now = new Date().toISOString().slice(0, 10);
  // A day's overlap: a change made in a long transaction is written with the time that one began.
  // Once a month is over, everything is looked at: what is owed in another currency changed without being touched.
  const revalued = s.month_end ? day(s.month_end) : null;
  const since = s.checked_on && revalued === until ? shift(day(s.checked_on), -1) : null;
  for (const collection of Object.keys(SCAN)) {
    if (off(s, collection)) continue;
    if (!(await changed(run, collection, since))) return;
  }
  if (day(s.checked_on) !== now || revalued !== until) {
    if (!(await withdrawDeleted(run, s))) return;
    // The last month again each day: a bank statement may be posted into it after it is over.
    await postBalances(run, monthEnds(revalued && revalued >= from ? revalued : from, until));
    await host.collections.update(SETTINGS, String(s.id), { checked_on: now, month_end: until });
  }
  await postGoods(run, s);
  const again = new Set([...(await all(host, DOCS, { status: 'problem' })), ...(await all(host, DOCS, { seen: AGAIN }))].map((r) => String(r.root)));
  // From the first one that waits for its rate: those after it start from it.
  const waiting = [...again].filter((root) => root.startsWith('balances:')).map((root) => root.slice(-10)).sort();
  if (waiting[0]) await postBalances(run, monthEnds(waiting[0], until));
  for (const root of again) {
    if (root.startsWith('balances:')) continue;
    if (spent(run)) return;
    const [collection, id] = root.split(':') as [string, string];
    if (off(s, collection)) continue;
    await document(run, collection, id);
  }
}

export const postDocumentsJob: ExtensionJob = async (_input, host) => {
  await postAll(host);
};

// ── What a person does ─────────────────────────────────────────

/** Accounts a supplier's invoice is often posted to, so that one can be picked at once. */
const COMMON: [string, string, string][] = [
  ['2131', 'Echipamente tehnologice (mașini, utilaje și instalații de lucru)', 'asset'],
  ['2133', 'Mijloace de transport', 'asset'],
  ['214', 'Mobilier, aparatură birotică, echipamente de protecție a valorilor umane și materiale și alte active corporale', 'asset'],
  ['3021', 'Materiale auxiliare', 'asset'],
  ['303', 'Materiale de natura obiectelor de inventar', 'asset'],
  ['409', 'Furnizori - debitori', 'asset'],
  ['6022', 'Cheltuieli privind combustibilii', 'expense'],
  ['604', 'Cheltuieli privind materialele nestocate', 'expense'],
  ['605', 'Cheltuieli privind utilitățile', 'expense'],
  ['611', 'Cheltuieli cu întreținerea și reparațiile', 'expense'],
  ['612', 'Cheltuieli cu redevențele, locațiile de gestiune și chiriile', 'expense'],
  ['613', 'Cheltuieli cu primele de asigurare', 'expense'],
  ['622', 'Cheltuieli privind comisioanele și onorariile', 'expense'],
  ['623', 'Cheltuieli de protocol, reclamă și publicitate', 'expense'],
  ['624', 'Cheltuieli cu transportul de bunuri și personal', 'expense'],
  ['626', 'Cheltuieli poștale și taxe de telecomunicații', 'expense'],
  ['627', 'Cheltuieli cu serviciile bancare și asimilate', 'expense'],
];

/**
 * Start posting from a day on. The accounts the entries need are added where
 * the chart lacks them, with their names in Romania's general chart; one that
 * is there, and an account already chosen for a purpose, stay as they are.
 */
const startPosting: ExtensionAction = async (input, host) => {
  const { from, stock_cost, till, expenses, payroll } = input as { from: string; stock_cost?: boolean; till?: boolean; expenses?: boolean; payroll?: boolean };
  const wanted: [string, string, string][] = [...Object.values(PURPOSES).map((p) => [...p] as [string, string, string]), ...COMMON];
  const byCode = new Map((await all(host, 'accounts', { code: { in: wanted.map(([code]) => code) } })).map((a) => [String(a.code), String(a.id)]));
  for (const [code, name, type] of wanted) {
    if (!byCode.has(code)) byCode.set(code, String((await host.collections.insert('accounts', { code, name, type })).id));
  }
  const chosen = new Set((await all(host, ACCOUNTS, {})).map((r) => String(r.purpose)));
  for (const purpose of Object.keys(PURPOSES) as Purpose[]) {
    if (!chosen.has(purpose)) await host.collections.insert(ACCOUNTS, { purpose, account_id: byCode.get(PURPOSES[purpose][0]) });
  }
  const s = await settings(host);
  // `checked_on`, `stock_day` and `month_end` empty: everything is looked at again from the new day.
  const goods = { stock_day: null, month_end: null, ...(stock_cost === undefined ? {} : { stock_cost }), ...(till === undefined ? {} : { till }), ...(expenses === undefined ? {} : { expenses }), ...(payroll === undefined ? {} : { payroll }) };
  if (s) await host.collections.update(SETTINGS, String(s.id), { post_from: from, checked_on: null, ...goods });
  else await host.collections.insert(SETTINGS, { singleton: 'posting', post_from: from, ...goods });
  return { job: await enqueue(host) };
};

const enqueue = (host: Host) => (host as Parameters<ExtensionAction>[1]).enqueue('postDocuments', {});

/** What is posted stays; nothing more is, until it is started again. */
const stopPosting: ExtensionAction = async (_input, host) => {
  const s = await settings(host);
  if (!s?.post_from) throw new ActionRefusal(409, 'not_started', 'Documents are not being posted.');
  return host.collections.update(SETTINGS, String(s.id), { post_from: null });
};

const postDocuments: ExtensionAction = async (_input, host) => {
  if (!(await settings(host))?.post_from) throw new ActionRefusal(409, 'not_started', 'Say first from which day documents are posted.');
  return { job: await enqueue(host) };
};

async function posted(host: Host, id: string): Promise<Row> {
  const row = await host.collections.read(DOCS, id);
  if (!row) throw new ActionRefusal(404, 'document_not_found', 'No such document.');
  return row;
}

/** A supplier's invoice in the books, whose accounts may be chosen: posting is on, and its entry was not voided by hand. */
async function purchaseRow(host: Host, id: string): Promise<Row> {
  const row = await posted(host, id);
  if (row.kind !== 'purchase') throw new ActionRefusal(409, 'not_a_purchase', 'Only a supplier invoice has an account to choose.');
  if (!(await settings(host))?.post_from) throw new ActionRefusal(409, 'not_started', 'Say first from which day documents are posted.');
  if (row.entry_id) {
    const e = await host.collections.read(E, String(row.entry_id));
    if (e?.status !== 'posted') throw new ActionRefusal(409, 'entry_not_posted', 'The entry of this invoice was voided by hand; book it by hand too.');
    await openYear(host, day(e.date));
  }
  return row;
}

/** Its entry is taken back and posted again on the same day, by the job. */
async function postAgain(host: Host, id: string, data: Row = {}): Promise<Row> {
  const row = await host.collections.update(DOCS, id, { ...data, fingerprint: null, seen: AGAIN });
  await enqueue(host);
  return row;
}

async function account(host: Host, id: string): Promise<void> {
  if (!(await host.collections.read('accounts', id))) throw new ActionRefusal(404, 'account_not_found', 'No such account.');
}

/** Another account for a supplier's invoice, and how much of its VAT is taken back; the supplier's next invoices go there too. */
const setPurchaseAccount: ExtensionAction = async (input, host) => {
  const { id, account_id, remember, deduct = 'full', reduced = false } = input as { id: string; account_id: string; remember?: boolean; deduct?: Deduct; reduced?: boolean };
  const row = await purchaseRow(host, id);
  await account(host, account_id);
  if (remember !== false && row.supplier_id) {
    const rule = records(await host.collections.list(SUPPLIERS, { filter: { supplier_id: row.supplier_id }, limit: 1, count: 'none' }))[0];
    if (rule) await host.collections.update(SUPPLIERS, String(rule.id), { account_id, deduct, reduced });
    else await host.collections.insert(SUPPLIERS, { supplier_id: row.supplier_id, supplier_name: row.partner, account_id, deduct, reduced });
  }
  // One account for all of it: no longer divided.
  for (const p of await all(host, PARTS, { document_id: id })) await host.collections.delete(PARTS, String(p.id));
  return postAgain(host, id, { account_id, deduct, reduced });
};

/** A supplier's invoice by its lines, each then with an account of its own (`setPurchasePart`). What is posted stays until one changes. */
const splitPurchase: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const row = await purchaseRow(host, id);
  if (!row.account_id) throw new ActionRefusal(409, 'account_not_chosen', 'Choose the account of the whole invoice first.');
  if ((await all(host, PARTS, { document_id: id })).length) throw new ActionRefusal(409, 'already_split', 'This invoice is already divided by its lines.');
  const lines = (await all(host, 'purchase_lines', { invoice_id: String(row.root).split(':')[1] })).filter((l) => toCents(l.net_amount) !== 0);
  lines.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
  if (!lines.length) throw new ActionRefusal(409, 'no_lines', 'This invoice has no lines to divide it by.');
  for (const [sort_order, l] of lines.entries()) {
    await host.collections.insert(PARTS, {
      document_id: id, line_id: l.id, description: l.description, amount: l.net_amount, vat_rate: l.vat_rate ?? 0, account_id: row.account_id, deduct: row.deduct ?? 'full', reduced: row.reduced === true, sort_order,
    });
  }
  return { parts: lines.length };
};

/** The account of one part, and how much of its VAT is taken back. With a smaller amount, the rest stays as it was, as a part of its own. */
const setPurchasePart: ExtensionAction = async (input, host) => {
  const { id, account_id, deduct = 'full', reduced = false, amount } = input as { id: string; account_id: string; deduct?: Deduct; reduced?: boolean; amount?: number };
  const part = await host.collections.read(PARTS, id);
  if (!part) throw new ActionRefusal(404, 'part_not_found', 'No such part.');
  await purchaseRow(host, String(part.document_id));
  await account(host, account_id);
  const whole = toCents(part.amount);
  const taken = amount == null ? whole : toCents(amount);
  if (Math.sign(taken) !== Math.sign(whole) || Math.abs(taken) > Math.abs(whole)) throw new ActionRefusal(400, 'part_too_large', `Give at most the ${money(whole)} of this part.`);
  if (taken !== whole) {
    const { document_id, line_id, description, vat_rate, sort_order } = part;
    await host.collections.insert(PARTS, { document_id, line_id, description, vat_rate, sort_order, account_id: part.account_id, deduct: part.deduct, reduced: part.reduced === true, amount: money(whole - taken) });
  }
  await host.collections.update(PARTS, id, { account_id, deduct, reduced, amount: money(taken) });
  await postAgain(host, String(part.document_id));
  return { id };
};

/** A person looked at the entry and it is right. */
const confirmDocument: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await posted(host, id);
  return host.collections.update(DOCS, id, { to_check: null });
};

export const documentActions: Record<string, ExtensionAction> = {
  startPosting,
  stopPosting,
  postDocuments,
  setPurchaseAccount,
  splitPurchase,
  setPurchasePart,
  confirmDocument,
};
