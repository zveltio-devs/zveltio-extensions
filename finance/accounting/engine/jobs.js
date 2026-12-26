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
var E = "journal_entries";
var L = "journal_lines";
var PAGE = 500;
var cents = (v) => Math.round(Number(v ?? 0) * 100);
var money = (c) => c / 100;
var day = (v) => String(v ?? "").slice(0, 10);
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace("_", " ")}.`);
  return row;
}
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: "id", count: "none" });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
function balanced(lines) {
  if (lines.length < 2)
    throw new ActionRefusal(400, "too_few_lines", "An entry has at least two lines.");
  let d = 0;
  let c = 0;
  for (const l of lines) {
    const ld = Number(l.debit ?? 0);
    const lc = Number(l.credit ?? 0);
    if (ld < 0 || lc < 0 || Math.abs(ld * 100 - Math.round(ld * 100)) > 0.000001 || Math.abs(lc * 100 - Math.round(lc * 100)) > 0.000001) {
      throw new ActionRefusal(400, "bad_amount", "A debit or credit is a positive amount in whole cents.");
    }
    d += cents(ld);
    c += cents(lc);
  }
  if (d !== c)
    throw new ActionRefusal(409, "unbalanced", "Debits and credits must be equal.");
  if (d === 0)
    throw new ActionRefusal(409, "empty_entry", "An entry moves an amount.");
}
async function openYear(host, date) {
  const years = (await all(host, "fiscal_years", { start_date: { lte: date } })).filter((y) => day(y.end_date) >= date);
  if (years.length > 1) {
    throw new ActionRefusal(409, "overlapping_years", `Fiscal years ${years.map((y) => y.year).join(" and ")} both cover ${date}; correct their dates first.`);
  }
  const closed = years.find((y) => y.status === "closed");
  if (closed)
    throw new ActionRefusal(409, "year_closed", `Fiscal year ${closed.year} is closed; date the entry outside it.`);
  return years[0]?.id ?? null;
}
async function writeLines(host, entryId, lines) {
  for (const l of lines) {
    await host.collections.insert(L, {
      entry_id: entryId,
      account_id: l.account_id,
      debit: money(cents(l.debit)),
      credit: money(cents(l.credit)),
      description: l.description ?? null,
      currency: l.currency ?? "RON",
      exchange_rate: l.exchange_rate ?? 1,
      amount_foreign: l.amount_foreign ?? null,
      cost_center_id: l.cost_center_id ?? null
    });
  }
}
function advance(date, frequency) {
  const [y, m, d] = date.split("-").map(Number);
  const days = frequency === "daily" ? 1 : frequency === "weekly" ? 7 : 0;
  if (days)
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  const t = m - 1 + (frequency === "monthly" ? 1 : frequency === "quarterly" ? 3 : 12);
  const last = new Date(Date.UTC(y, t + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, t, Math.min(d, last))).toISOString().slice(0, 10);
}
async function runTemplate(host, id) {
  const r = await load(host, "recurring_journals", id, "template");
  if (!r.is_active)
    throw new ActionRefusal(409, "template_inactive", "This template is inactive.");
  const date = day(r.next_run_date);
  const lines = await all(host, "recurring_journal_lines", { recurring_id: id });
  balanced(lines);
  const fy = await openYear(host, date);
  const next = advance(date, String(r.frequency));
  const is_active = !(r.end_date && next > day(r.end_date));
  await host.collections.update("recurring_journals", id, { next_run_date: next, last_run_date: date, is_active, last_error: null }, { expect: { next_run_date: [r.next_run_date] } });
  const entry = await host.collections.insert(E, { date, description: r.description, reference: r.reference ?? null, fiscal_year_id: fy });
  await writeLines(host, entry.id, lines.map((l) => ({ account_id: l.account_id, debit: Number(l.debit), credit: Number(l.credit), description: l.description, cost_center_id: l.cost_center_id })));
  return { entry, next: is_active ? next : null, lines: lines.length };
}
var RUN_CALLS = 700;
async function runDue(host) {
  const today = todayIn(host.timezone);
  const due = await all(host, "recurring_journals", { is_active: true, automatic: { in: ["draft", "post"] }, next_run_date: { lte: today } });
  let calls = 0;
  let made = 0;
  for (const t of due) {
    const id = String(t.id);
    for (let next = day(t.next_run_date);next && next <= today; ) {
      if (calls >= RUN_CALLS)
        return { made };
      try {
        const run = await runTemplate(host, id);
        if (t.automatic === "post")
          await host.collections.update(E, run.entry.id, { status: "posted" }, { expect: { status: ["draft"] } });
        calls += 6 + run.lines;
        made++;
        next = run.next;
      } catch (err) {
        calls += 4;
        if (err.code === "precondition_failed")
          break;
        if (!(err instanceof ActionRefusal))
          throw err;
        if (t.last_error !== err.message)
          await host.collections.update("recurring_journals", id, { last_error: err.message });
        break;
      }
    }
  }
  return { made };
}
var CREDIT_NORMAL = new Set(["liability", "equity", "revenue"]);

// engine/jobs.ts
var recurring = async (_input, host) => {
  await runDue(host);
};
var jobs_default = { recurring };
export {
  jobs_default as default
};
