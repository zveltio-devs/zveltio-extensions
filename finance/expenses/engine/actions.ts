import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';

// What expenses does beyond plain edits, as actions (`POST /ext/finance/expenses/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): the collections' permissions, column
// rules, revisions, flows and audit are a PATCH's own, and a throw rolls back
// everything the action wrote. Reports and their expenses, mileage and per
// diem entries are written only here (`writtenBy: "actions"`): a draft is
// edited, a submitted report is frozen with its entries. Who may file,
// approve or reimburse whose report is the engine's rules on these
// collections, not this file's.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const R = 'expense_reports';
const ENTRIES = ['expenses', 'mileage_entries', 'per_diem_entries'];
const PAGE = 500;

const n = (v: unknown) => Number(v ?? 0);
const round2 = (x: number) => Math.round(x * 100) / 100;
/** What a day pays before meals: the whole rate, or the share of it (`day_percent`) a partial day is paid. */
const dayRate = (p: Row) => round2((n(p.rate) * n(p.day_percent ?? 100)) / 100);

async function load(host: Host, id: string) {
  const row = await host.collections.read(R, id);
  if (!row) throw new ActionRefusal(404, 'report_not_found', 'No such expense report.');
  return row;
}

/** Every record of a report's entries, page by page. */
async function entries(host: Host, collection: string, reportId: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter: { report_id: reportId }, limit: PAGE, page, sort: 'id', count: 'none' });
    const recs = (res.records as Row[]) ?? [];
    out.push(...recs);
    if (recs.length < PAGE) return out;
  }
}

/**
 * The report's totals from its entries, in cents: expenses at their exchange
 * rate, mileage as distance × rate, per diem as the
 * share of the day that is paid, net of the meals deducted.
 * `grand_total` is what is owed back: an expense the company paid itself is in
 * `total_amount` and not in it.
 */
export async function totals(host: Host, reportId: string) {
  const sum = (rows: Row[], f: (r: Row) => number) => round2(rows.reduce((s, r) => s + round2(f(r)), 0));
  const expenses = await entries(host, 'expenses', reportId);
  const value = (e: Row) => n(e.amount) * n(e.exchange_rate ?? 1);
  const total_amount = sum(expenses, value);
  const owed = sum(
    expenses.filter((e) => e.is_reimbursable !== false),
    value,
  );
  const mileage_total = sum(await entries(host, 'mileage_entries', reportId), (m) => n(m.distance_km) * n(m.rate_per_km));
  const per_diem_total = sum(await entries(host, 'per_diem_entries', reportId), (p) => dayRate(p) - n(p.meals_deducted));
  return { total_amount, mileage_total, per_diem_total, grand_total: round2(owed + mileage_total + per_diem_total) };
}

/**
 * A draft held for the rest of the request: its status is rewritten only while
 * it is still a draft (`expect`), which locks the row, so a concurrent submit
 * waits for this change or this change waits for it and is refused.
 */
async function holdDraft(host: Host, id: string, change: Row = {}) {
  const r = await load(host, id);
  if (r.status !== 'draft') throw new ActionRefusal(409, 'report_not_draft', 'Only a draft is edited; a submitted report is frozen with its entries.');
  return host.collections.update(R, id, { ...change, status: 'draft' }, { expect: { status: ['draft'] } });
}

const createReport: ExtensionAction = async (input, host) => {
  const d = input as { title: string; claimant?: string; currency?: string; notes?: string };
  return host.collections.insert(R, { title: d.title, claimant: d.claimant || null, ...(d.currency !== undefined && { currency: d.currency }), notes: d.notes || null });
};

/** A draft's title, claimant, currency or notes changed. The currency is what its entries are counted in: with entries, it stays. */
const updateDraft: ExtensionAction = async (input, host) => {
  const { id, ...change } = input as { id: string; title?: string; claimant?: string; currency?: string; notes?: string };
  const r = await holdDraft(host, id, change.currency === undefined ? change : {});
  if (change.currency === undefined) return r;
  if (change.currency !== r.currency) {
    for (const c of ENTRIES) {
      if ((await entries(host, c, id)).length) {
        throw new ActionRefusal(409, 'report_has_entries', `The report's entries are counted in ${r.currency}; take them out to change its currency.`);
      }
    }
  }
  return host.collections.update(R, id, change, { expect: { status: ['draft'] } });
};

/** A draft removed, its entries with it. */
const deleteDraft: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await holdDraft(host, id);
  await host.collections.delete(R, id);
  return { id };
};

/** An entry added to a held draft, and the draft's totals with it. */
async function add(host: Host, collection: string, entry: Row & { report_id: string }) {
  const row = await host.collections.insert(collection, entry);
  await host.collections.update(R, entry.report_id, await totals(host, entry.report_id));
  return row;
}

/** An expense added to a draft. In another currency than the report's, it says at what rate. */
const addExpense: ExtensionAction = async (input, host) => {
  const { not_reimbursable, ...d } = input as Row & { report_id: string; currency?: string; exchange_rate?: number; not_reimbursable?: boolean };
  const r = await holdDraft(host, d.report_id);
  const currency = d.currency || String(r.currency);
  if (currency !== r.currency && !d.exchange_rate) {
    throw new ActionRefusal(400, 'exchange_rate_required', `An expense in ${currency} on a report in ${r.currency} records its exchange rate.`);
  }
  return add(host, 'expenses', {
    ...d,
    currency,
    exchange_rate: currency === r.currency ? 1 : d.exchange_rate,
    is_reimbursable: !not_reimbursable,
  });
};

/** A trip by car added to a draft: distance × rate, in the report's currency. */
const addMileage: ExtensionAction = async (input, host) => {
  const d = input as Row & { report_id: string };
  await holdDraft(host, d.report_id);
  return add(host, 'mileage_entries', d);
};

/** A day's per diem added to a draft, in the report's currency. A partial day says what share of the rate it is paid. */
const addPerDiem: ExtensionAction = async (input, host) => {
  const { is_abroad, ...d } = input as Row & { report_id: string; rate: number; day_percent?: number; meals_deducted?: number; is_abroad?: boolean };
  const day_percent = d.day_percent ?? 100;
  if (n(d.meals_deducted) > dayRate({ ...d, day_percent })) throw new ActionRefusal(400, 'meals_exceed_rate', 'The meals deducted are at most the per diem.');
  const r = await holdDraft(host, d.report_id);
  return add(host, 'per_diem_entries', { ...d, day_percent, partial_day: day_percent < 100, currency: r.currency, is_domestic: !is_abroad });
};

/** An entry taken out of a draft, and the draft's totals with it. */
const removeEntry: ExtensionAction = async (input, host) => {
  const { id, collection } = input as { id: string; collection: string };
  const e = await host.collections.read(collection, id);
  if (!e) throw new ActionRefusal(404, 'entry_not_found', 'No such entry.');
  const report = String(e.report_id);
  await holdDraft(host, report);
  await host.collections.delete(collection, id);
  await host.collections.update(R, report, await totals(host, report));
  return { id };
};

/** A draft's totals, read again from its entries. */
const recalculate: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const r = await load(host, id);
  if (r.status !== 'draft') throw new ActionRefusal(409, 'report_not_draft', 'Only a draft is recalculated; a submitted report keeps its totals.');
  return host.collections.update(R, id, await totals(host, id), { expect: { status: ['draft'] } });
};

/** Hand a draft in: its totals are computed now and frozen with it. */
const submit: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const r = await load(host, id);
  if (r.status !== 'draft') throw new ActionRefusal(409, 'report_not_draft', 'Only a draft is submitted.');
  const t = await totals(host, id);
  if (t.grand_total <= 0 && t.total_amount <= 0) throw new ActionRefusal(409, 'report_empty', 'A report with nothing to claim is not submitted.');
  return host.collections.update(
    R,
    id,
    { ...t, status: 'submitted', submitted_at: new Date().toISOString(), rejection_reason: null },
    { expect: { status: ['draft'] } },
  );
};

const approve: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const r = await load(host, id);
  if (r.status !== 'submitted') throw new ActionRefusal(409, 'report_not_submitted', 'Only a submitted report is approved.');
  return host.collections.update(R, id, { status: 'approved', approved_at: new Date().toISOString() }, { expect: { status: ['submitted'] } });
};

const reject: ExtensionAction = async (input, host) => {
  const { id, reason } = input as { id: string; reason: string };
  const r = await load(host, id);
  if (r.status !== 'submitted') throw new ActionRefusal(409, 'report_not_submitted', 'Only a submitted report is rejected.');
  return host.collections.update(R, id, { status: 'rejected', rejection_reason: reason }, { expect: { status: ['submitted'] } });
};

/** A rejected report becomes a draft again, to be corrected and handed in; it keeps the reason until then. */
const reopen: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const r = await load(host, id);
  if (r.status !== 'rejected') throw new ActionRefusal(409, 'report_not_rejected', 'Only a rejected report is opened again.');
  return host.collections.update(R, id, { status: 'draft' }, { expect: { status: ['rejected'] } });
};

/**
 * Money paid back against an approved report: the payment row and the
 * report's balance together. Without `amount`, the whole outstanding balance.
 * The balance moves only if nobody moved it since it was read (`expect`), so
 * two payments landing together cannot both pass against the same figure.
 */
const reimburse: ExtensionAction = async (input, host) => {
  const d = input as { id: string; amount?: number; payment_date?: string; payment_method?: string; reference?: string; notes?: string };
  const r = await load(host, d.id);
  if (r.status !== 'approved') throw new ActionRefusal(409, 'report_not_approved', 'Only an approved report is reimbursed.');
  const outstanding = round2(n(r.grand_total) - n(r.reimbursed_amount));
  const amount = round2(d.amount ?? outstanding);
  if (amount <= 0 || amount > outstanding) {
    throw new ActionRefusal(409, 'exceeds_outstanding', `A reimbursement is more than 0 and at most the outstanding ${outstanding}.`);
  }
  const paid = round2(n(r.reimbursed_amount) + amount);
  const full = paid >= n(r.grand_total);
  const report = await host.collections.update(
    R,
    d.id,
    { reimbursed_amount: paid, ...(full && { status: 'reimbursed', reimbursed_at: new Date().toISOString() }) },
    { expect: { reimbursed_amount: [String(r.reimbursed_amount)], status: ['approved'] } },
  );
  const reimbursement = await host.collections.insert('expense_reimbursements', {
    report_id: d.id,
    amount,
    currency: r.currency,
    payment_date: d.payment_date ?? todayIn(host.timezone),
    payment_method: d.payment_method ?? 'transfer',
    reference: d.reference ?? null,
    notes: d.notes ?? null,
  });
  return { reimbursement, report };
};

export const expensesActions: Record<string, ExtensionAction> = {
  createReport,
  updateDraft,
  deleteDraft,
  addExpense,
  addMileage,
  addPerDiem,
  removeEntry,
  recalculate,
  submit,
  approve,
  reject,
  reopen,
  reimburse,
};
