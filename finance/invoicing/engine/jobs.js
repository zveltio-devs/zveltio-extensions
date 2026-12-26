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
var I = "invoices";
var L = "invoice_lines";
var PAGE = 500;
var PAYABLE = ["sent", "overdue", "partially_paid"];
var n = (v) => Number(v ?? 0);
var day = (v) => v ? String(v).slice(0, 10) : "";
var records = (res) => res.records ?? [];
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace("_", " ")}.`);
  return row;
}
async function all(host, collection, filter, sort = "id") {
  const out = [];
  for (let page = 1;; page++) {
    const recs = records(await host.collections.list(collection, { filter, limit: PAGE, page, sort, count: "none" }));
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function addMonths(iso, months) {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}
async function findSeries(host, docType, series) {
  const found = records(await host.collections.list("document_series", {
    filter: { doc_type: docType, ...series && { series } },
    limit: 100,
    count: "none"
  })).sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || String(a.created_at).localeCompare(String(b.created_at)));
  const s = found[0];
  if (!s) {
    throw new ActionRefusal(400, "no_series", series ? `There is no ${docType} series "${series}".` : `No ${docType} series is configured.`);
  }
  return s;
}
async function claimNumber(host, docType, series) {
  for (let attempt = 0;attempt < 5; attempt++) {
    const s = await findSeries(host, docType, series);
    const next = n(s.next_number);
    try {
      await host.collections.update("document_series", String(s.id), { next_number: next + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if (err.code === "precondition_failed")
        continue;
      throw err;
    }
    return { number: `${s.series}-${String(next).padStart(n(s.padding) || 1, "0")}`, series: String(s.series) };
  }
  throw new ActionRefusal(409, "series_busy", "The series is being used by other requests; try again.");
}
var PARTY = [
  "client_id",
  "client_type",
  "client_name",
  "client_email",
  "client_address",
  "client_tax_id",
  "client_reg_no",
  "client_city",
  "client_county",
  "client_country",
  "seller_name",
  "seller_tax_id",
  "seller_reg_no",
  "seller_address",
  "seller_city",
  "seller_county",
  "seller_country",
  "seller_iban",
  "seller_bank"
];
var AMOUNTS = [
  "currency",
  "subtotal",
  "tax_rate",
  "tax_amount",
  "total",
  "discount_amount",
  "discount_percent",
  "vat_breakdown",
  "vat_regime",
  "vat_exemption_reason",
  "exchange_rate",
  "exchange_date",
  "tax_amount_ron",
  "notes",
  "footer_notes",
  "po_number",
  "language"
];
var pick = (row, keys) => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));
async function copyLines(host, from, to) {
  const lines = await all(host, L, { invoice_id: from }, "sort_order");
  for (const l of lines) {
    await host.collections.insert(L, {
      invoice_id: to,
      ...pick(l, ["description", "quantity", "unit", "unit_price", "tax_rate", "total", "sort_order"]),
      metadata: l.metadata ?? {}
    });
  }
  return lines.length;
}
async function passDue(host) {
  const late = records(await host.collections.list(I, {
    filter: { status: "sent", due_date: { lt: todayIn(host.timezone) } },
    sort: "due_date",
    limit: PAGE,
    count: "none"
  }));
  for (const r of late)
    await host.collections.update(I, String(r.id), { status: "overdue" }, { expect: { status: ["sent"] } });
  return { marked: late.length };
}
function nextIssue(i) {
  const months = { monthly: 1, quarterly: 3, yearly: 12 }[String(i.recurring_interval)];
  return months ? addMonths(day(i.issue_date), months) : null;
}
async function makeNext(host, id) {
  const i = await load(host, I, id, "invoice");
  const issue = nextIssue(i);
  if (!issue)
    throw new ActionRefusal(409, "not_recurring", "This invoice does not recur.");
  if (i.status === "draft" || i.status === "cancelled") {
    throw new ActionRefusal(409, "invoice_not_issued", "Only an issued invoice generates the next one.");
  }
  await host.collections.update(I, id, { status: i.status, automatic: "by_hand" }, { expect: { status: [String(i.status)] } });
  const next = records(await host.collections.list(I, { filter: { generated_from_id: id, status: { neq: "cancelled" } }, limit: 1, count: "none" }))[0];
  if (next)
    throw new ActionRefusal(409, "already_generated", `The next invoice exists already: ${next.number ?? `a draft for ${day(next.issue_date)}`}.`);
  const term = Math.round((Date.parse(day(i.due_date)) - Date.parse(day(i.issue_date))) / 86400000);
  const inv = await host.collections.insert(I, {
    ...pick(i, [...PARTY, ...AMOUNTS, "recurring_interval"]),
    automatic: i.automatic ?? "by_hand",
    series: i.series ?? null,
    doc_type: i.doc_type,
    issue_date: issue,
    due_date: addDays(issue, term),
    generated_from_id: id
  });
  return { invoice: inv, lines: await copyLines(host, id, String(inv.id)) };
}
async function issueDraft(host, id) {
  const inv = await load(host, I, id, "invoice");
  if (inv.status !== "draft")
    throw new ActionRefusal(409, "invoice_not_draft", "Only a draft is sent.");
  const claimed = inv.number ? { number: inv.number, series: inv.series } : await claimNumber(host, String(inv.doc_type), inv.series ? String(inv.series) : undefined);
  return host.collections.update(I, id, { status: "sent", number: claimed.number, series: claimed.series }, { expect: { status: ["draft"] } });
}
var RUN_CALLS = 700;
async function runDue(host) {
  const today = todayIn(host.timezone);
  const last = await all(host, I, { automatic: { in: ["draft", "issue"] }, status: { in: [...PAYABLE, "paid"] } }, "issue_date");
  let calls = 0;
  let made = 0;
  let issued = 0;
  for (const i of last) {
    const date = nextIssue(i);
    if (!date || date > today)
      continue;
    if (calls >= RUN_CALLS)
      break;
    const next = await makeNext(host, String(i.id)).catch((err) => {
      if (err instanceof ActionRefusal || err.code === "precondition_failed")
        return null;
      throw err;
    });
    if (!next) {
      calls += 3;
      continue;
    }
    made++;
    calls += 10 + next.lines;
    if (i.automatic !== "issue" || date !== today || next.invoice.currency !== "RON")
      continue;
    try {
      await issueDraft(host, String(next.invoice.id));
      issued++;
    } catch (err) {
      if (!(err instanceof ActionRefusal))
        throw err;
    }
  }
  return { made, issued };
}

// engine/jobs.ts
var overdue = async (_input, host) => {
  await passDue(host);
};
var recurring = async (_input, host) => {
  await runDue(host);
};
var jobs_default = { overdue, recurring };
export {
  jobs_default as default
};
