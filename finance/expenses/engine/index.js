// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/dates.ts
function todayIn(timeZone, now = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/actions.ts
var R = "expense_reports";
var ENTRIES = ["expenses", "mileage_entries", "per_diem_entries"];
var PAGE = 500;
var n = (v) => Number(v ?? 0);
var round2 = (x) => Math.round(x * 100) / 100;
var dayRate = (p) => round2(n(p.rate) * n(p.day_percent ?? 100) / 100);
async function load(host, id) {
  const row = await host.collections.read(R, id);
  if (!row)
    throw new ActionRefusal(404, "report_not_found", "No such expense report.");
  return row;
}
async function entries(host, collection, reportId) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter: { report_id: reportId }, limit: PAGE, page, sort: "id", count: "none" });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
async function totals(host, reportId) {
  const sum = (rows, f) => round2(rows.reduce((s, r) => s + round2(f(r)), 0));
  const expenses = await entries(host, "expenses", reportId);
  const value = (e) => n(e.amount) * n(e.exchange_rate ?? 1);
  const total_amount = sum(expenses, value);
  const owed = sum(expenses.filter((e) => e.is_reimbursable !== false), value);
  const mileage_total = sum(await entries(host, "mileage_entries", reportId), (m) => n(m.distance_km) * n(m.rate_per_km));
  const per_diem_total = sum(await entries(host, "per_diem_entries", reportId), (p) => dayRate(p) - n(p.meals_deducted));
  return { total_amount, mileage_total, per_diem_total, grand_total: round2(owed + mileage_total + per_diem_total) };
}
async function holdDraft(host, id, change = {}) {
  const r = await load(host, id);
  if (r.status !== "draft")
    throw new ActionRefusal(409, "report_not_draft", "Only a draft is edited; a submitted report is frozen with its entries.");
  return host.collections.update(R, id, { ...change, status: "draft" }, { expect: { status: ["draft"] } });
}
var createReport = async (input, host) => {
  const d = input;
  return host.collections.insert(R, { title: d.title, claimant: d.claimant || null, ...d.currency !== undefined && { currency: d.currency }, notes: d.notes || null });
};
var updateDraft = async (input, host) => {
  const { id, ...change } = input;
  const r = await holdDraft(host, id, change.currency === undefined ? change : {});
  if (change.currency === undefined)
    return r;
  if (change.currency !== r.currency) {
    for (const c of ENTRIES) {
      if ((await entries(host, c, id)).length) {
        throw new ActionRefusal(409, "report_has_entries", `The report's entries are counted in ${r.currency}; take them out to change its currency.`);
      }
    }
  }
  return host.collections.update(R, id, change, { expect: { status: ["draft"] } });
};
var deleteDraft = async (input, host) => {
  const { id } = input;
  await holdDraft(host, id);
  await host.collections.delete(R, id);
  return { id };
};
async function add(host, collection, entry) {
  const row = await host.collections.insert(collection, entry);
  await host.collections.update(R, entry.report_id, await totals(host, entry.report_id));
  return row;
}
var addExpense = async (input, host) => {
  const { not_reimbursable, ...d } = input;
  const r = await holdDraft(host, d.report_id);
  const currency = d.currency || String(r.currency);
  if (currency !== r.currency && !d.exchange_rate) {
    throw new ActionRefusal(400, "exchange_rate_required", `An expense in ${currency} on a report in ${r.currency} records its exchange rate.`);
  }
  return add(host, "expenses", {
    ...d,
    currency,
    exchange_rate: currency === r.currency ? 1 : d.exchange_rate,
    is_reimbursable: !not_reimbursable
  });
};
var addMileage = async (input, host) => {
  const d = input;
  await holdDraft(host, d.report_id);
  return add(host, "mileage_entries", d);
};
var addPerDiem = async (input, host) => {
  const { is_abroad, ...d } = input;
  const day_percent = d.day_percent ?? 100;
  if (n(d.meals_deducted) > dayRate({ ...d, day_percent }))
    throw new ActionRefusal(400, "meals_exceed_rate", "The meals deducted are at most the per diem.");
  const r = await holdDraft(host, d.report_id);
  return add(host, "per_diem_entries", { ...d, day_percent, partial_day: day_percent < 100, currency: r.currency, is_domestic: !is_abroad });
};
var removeEntry = async (input, host) => {
  const { id, collection } = input;
  const e = await host.collections.read(collection, id);
  if (!e)
    throw new ActionRefusal(404, "entry_not_found", "No such entry.");
  const report = String(e.report_id);
  await holdDraft(host, report);
  await host.collections.delete(collection, id);
  await host.collections.update(R, report, await totals(host, report));
  return { id };
};
var recalculate = async (input, host) => {
  const { id } = input;
  const r = await load(host, id);
  if (r.status !== "draft")
    throw new ActionRefusal(409, "report_not_draft", "Only a draft is recalculated; a submitted report keeps its totals.");
  return host.collections.update(R, id, await totals(host, id), { expect: { status: ["draft"] } });
};
var submit = async (input, host) => {
  const { id } = input;
  const r = await load(host, id);
  if (r.status !== "draft")
    throw new ActionRefusal(409, "report_not_draft", "Only a draft is submitted.");
  const t = await totals(host, id);
  if (t.grand_total <= 0 && t.total_amount <= 0)
    throw new ActionRefusal(409, "report_empty", "A report with nothing to claim is not submitted.");
  return host.collections.update(R, id, { ...t, status: "submitted", submitted_at: new Date().toISOString(), rejection_reason: null }, { expect: { status: ["draft"] } });
};
var approve = async (input, host) => {
  const { id } = input;
  const r = await load(host, id);
  if (r.status !== "submitted")
    throw new ActionRefusal(409, "report_not_submitted", "Only a submitted report is approved.");
  return host.collections.update(R, id, { status: "approved", approved_at: new Date().toISOString() }, { expect: { status: ["submitted"] } });
};
var reject = async (input, host) => {
  const { id, reason } = input;
  const r = await load(host, id);
  if (r.status !== "submitted")
    throw new ActionRefusal(409, "report_not_submitted", "Only a submitted report is rejected.");
  return host.collections.update(R, id, { status: "rejected", rejection_reason: reason }, { expect: { status: ["submitted"] } });
};
var reopen = async (input, host) => {
  const { id } = input;
  const r = await load(host, id);
  if (r.status !== "rejected")
    throw new ActionRefusal(409, "report_not_rejected", "Only a rejected report is opened again.");
  return host.collections.update(R, id, { status: "draft" }, { expect: { status: ["rejected"] } });
};
var reimburse = async (input, host) => {
  const d = input;
  const r = await load(host, d.id);
  if (r.status !== "approved")
    throw new ActionRefusal(409, "report_not_approved", "Only an approved report is reimbursed.");
  const outstanding = round2(n(r.grand_total) - n(r.reimbursed_amount));
  const amount = round2(d.amount ?? outstanding);
  if (amount <= 0 || amount > outstanding) {
    throw new ActionRefusal(409, "exceeds_outstanding", `A reimbursement is more than 0 and at most the outstanding ${outstanding}.`);
  }
  const paid = round2(n(r.reimbursed_amount) + amount);
  const full = paid >= n(r.grand_total);
  const report = await host.collections.update(R, d.id, { reimbursed_amount: paid, ...full && { status: "reimbursed", reimbursed_at: new Date().toISOString() } }, { expect: { reimbursed_amount: [String(r.reimbursed_amount)], status: ["approved"] } });
  const reimbursement = await host.collections.insert("expense_reimbursements", {
    report_id: d.id,
    amount,
    currency: r.currency,
    payment_date: d.payment_date ?? todayIn(host.timezone),
    payment_method: d.payment_method ?? "transfer",
    reference: d.reference ?? null,
    notes: d.notes ?? null
  });
  return { reimbursement, report };
};
var expensesActions = {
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
  reimburse
};

// engine/index.ts
var extension = {
  name: "finance/expenses",
  category: "finance",
  mountStrategy: "subapp",
  actions: expensesActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
