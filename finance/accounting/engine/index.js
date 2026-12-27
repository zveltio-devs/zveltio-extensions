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
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function named(host, lines) {
  const ids = async (collection, what, refs) => {
    const codes = [...new Set(refs.filter((r) => !!r && !UUID.test(r)).map((r) => r.trim()))];
    const found = codes.length ? await all(host, collection, { code: { in: codes } }) : [];
    const byCode = new Map(found.map((r) => [String(r.code), String(r.id)]));
    const missing = codes.filter((c) => !byCode.has(c));
    if (missing.length)
      throw new ActionRefusal(400, `${what}_not_found`, `No ${what.replace("_", " ")} with the code ${missing.join(", ")}.`);
    return (ref) => byCode.get(ref.trim()) ?? ref;
  };
  const account = await ids("accounts", "account", lines.map((l) => l.account_id));
  const centre = await ids("cost_centers", "cost_center", lines.map((l) => l.cost_center_id));
  return lines.map((l) => ({ ...l, account_id: account(l.account_id), ...l.cost_center_id && { cost_center_id: centre(l.cost_center_id) } }));
}
async function rated(host, lines, date) {
  const newest = async (from, to) => {
    const filter = { from_currency: from, to_currency: to, date: { lte: date } };
    const { records } = await host.collections.list("exchange_rates", { filter, limit: 1, sort: "date", order: "desc", count: "none" });
    const r = records?.[0];
    return r && Number(r.rate) > 0 ? { rate: Number(r.rate), date: day(r.date) } : null;
  };
  const found = new Map;
  const out = [];
  for (const l of lines) {
    const currency = (l.currency ?? "RON").toUpperCase();
    if (currency === "RON") {
      out.push({ ...l, currency });
      continue;
    }
    let rate = l.exchange_rate ?? found.get(currency);
    if (!rate) {
      const direct = await newest(currency, "RON");
      const inverse = await newest("RON", currency);
      if (direct && (!inverse || direct.date >= inverse.date))
        rate = direct.rate;
      else if (inverse)
        rate = Math.round(1e6 / inverse.rate) / 1e6;
      else
        throw new ActionRefusal(400, "rate_not_found", `No exchange rate from ${currency} to RON on or before ${date}; record one, or give the line its rate.`);
      found.set(currency, rate);
    }
    out.push({ ...l, currency, exchange_rate: rate, amount_foreign: l.amount_foreign ?? money(Math.round(Math.max(cents(l.debit), cents(l.credit)) / rate)) });
  }
  return out;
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
var createEntry = async (input, host) => {
  const d = input;
  balanced(d.lines);
  const lines = await rated(host, await named(host, d.lines), d.date);
  const fy = await openYear(host, d.date);
  const entry = await host.collections.insert(E, {
    date: d.date,
    description: d.description,
    reference: d.reference ?? null,
    fiscal_year_id: fy
  });
  await writeLines(host, entry.id, lines);
  return entry;
};
var postEntry = async (input, host) => {
  const { id } = input;
  const e = await load(host, E, id, "entry");
  if (e.status !== "draft")
    throw new ActionRefusal(409, "entry_not_draft", "Only a draft is posted.");
  balanced(await all(host, L, { entry_id: id }));
  await openYear(host, day(e.date));
  return host.collections.update(E, id, { status: "posted" }, { expect: { status: ["draft"] } });
};
var voidEntry = async (input, host) => {
  const { id } = input;
  const e = await load(host, E, id, "entry");
  if (e.status !== "posted")
    throw new ActionRefusal(409, "entry_not_posted", "Only a posted entry is voided.");
  return takeBack(host, e, todayIn(host.timezone));
};
async function takeBack(host, e, date) {
  const id = String(e.id);
  const fy = await openYear(host, date);
  const original = await host.collections.update(E, id, { status: "voided" }, { expect: { status: ["posted"] } });
  const reversal = await host.collections.insert(E, {
    date,
    description: `VOID: ${e.description}`,
    reference: `VOID-${e.reference ?? e.id}`,
    fiscal_year_id: fy
  });
  const lines = (await all(host, L, { entry_id: id })).map((l) => ({ ...l, debit: Number(l.credit), credit: Number(l.debit), amount_foreign: undefined }));
  await writeLines(host, reversal.id, lines);
  return { reversal: await host.collections.update(E, reversal.id, { status: "posted" }), original };
}
var deleteEntry = async (input, host) => {
  const { id } = input;
  const e = await load(host, E, id, "entry");
  if (e.status !== "draft")
    throw new ActionRefusal(409, "entry_not_draft", "Only a draft is deleted; void a posted entry.");
  await host.collections.delete(E, id);
  return { id };
};
var updateDraft = async (input, host) => {
  const d = input;
  const e = await load(host, E, d.id, "entry");
  if (e.status !== "draft")
    throw new ActionRefusal(409, "entry_not_draft", "Only a draft is edited; void a posted entry.");
  if (d.lines)
    balanced(d.lines);
  const date = d.date ?? day(e.date);
  const lines = d.lines && await rated(host, await named(host, d.lines), date);
  const entry = await host.collections.update(E, d.id, {
    status: "draft",
    date,
    fiscal_year_id: await openYear(host, date),
    ...d.description !== undefined && { description: d.description },
    ...d.reference !== undefined && { reference: d.reference }
  }, { expect: { status: ["draft"] } });
  if (lines) {
    for (const l of await all(host, L, { entry_id: d.id }))
      await host.collections.delete(L, String(l.id));
    await writeLines(host, d.id, lines);
  }
  return entry;
};
var closeFiscalYear = async (input, host) => {
  const { id } = input;
  const fy = await load(host, "fiscal_years", id, "fiscal_year");
  if (fy.status !== "open")
    throw new ActionRefusal(409, "year_not_open", "This fiscal year is already closed.");
  const drafts = await all(host, E, { status: "draft", date: { gte: day(fy.start_date) } });
  if (drafts.some((e) => day(e.date) <= day(fy.end_date))) {
    throw new ActionRefusal(409, "drafts_in_year", "Post or delete every draft entry in the year before closing it.");
  }
  return host.collections.update("fiscal_years", id, { status: "closed", closed_at: new Date().toISOString() }, { expect: { status: ["open"] } });
};
var createRecurring = async (input, host) => {
  const d = input;
  balanced(d.lines);
  if (d.end_date && d.end_date < d.next_run_date)
    throw new ActionRefusal(400, "bad_schedule", "A template ends on or after its first run.");
  const lines = await named(host, d.lines);
  const rec = await host.collections.insert("recurring_journals", {
    description: d.description,
    reference: d.reference ?? null,
    frequency: d.frequency,
    next_run_date: d.next_run_date,
    end_date: d.end_date ?? null,
    automatic: d.automatic ?? "by_hand"
  });
  for (const l of lines) {
    await host.collections.insert("recurring_journal_lines", {
      recurring_id: rec.id,
      account_id: l.account_id,
      debit: money(cents(l.debit)),
      credit: money(cents(l.credit)),
      description: l.description ?? null,
      cost_center_id: l.cost_center_id ?? null
    });
  }
  return rec;
};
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
var runRecurring = async (input, host) => (await runTemplate(host, input.id)).entry;
var automateRecurring = async (input, host) => {
  const { id, automatic } = input;
  return host.collections.update("recurring_journals", id, { automatic, last_error: null });
};
async function bookedLines(host, q) {
  const entries = (await all(host, E, {
    status: { in: ["posted", "voided"] },
    ...q.from && { date: { gte: q.from } },
    ...q.fiscal_year_id && { fiscal_year_id: q.fiscal_year_id }
  })).filter((e) => !q.to || day(e.date) <= q.to);
  const dates = new Map(entries.map((e) => [e.id, day(e.date)]));
  const ids = [...dates.keys()];
  const lines = [];
  for (let i = 0;i < ids.length; i += 100) {
    lines.push(...await all(host, L, { entry_id: { in: ids.slice(i, i + 100) } }));
  }
  return lines.map((l) => ({ ...l, date: dates.get(l.entry_id) }));
}
function byAccount(lines) {
  const m = new Map;
  for (const l of lines) {
    const t = m.get(l.account_id) ?? { debit: 0, credit: 0 };
    t.debit += cents(l.debit);
    t.credit += cents(l.credit);
    m.set(l.account_id, t);
  }
  return m;
}
var accounts = (host) => all(host, "accounts", {});
var CREDIT_NORMAL = new Set(["liability", "equity", "revenue"]);
var trialBalance = async (input, host) => {
  const q = input;
  const sums = byAccount(await bookedLines(host, { to: q.as_of, fiscal_year_id: q.fiscal_year_id }));
  let debit = 0;
  let credit = 0;
  const rows = (await accounts(host)).filter((a) => a.is_active !== false || sums.has(a.id)).sort((a, b) => String(a.code).localeCompare(String(b.code))).map((a) => {
    const t = sums.get(a.id) ?? { debit: 0, credit: 0 };
    debit += Number(t.debit);
    credit += Number(t.credit);
    return { id: a.id, code: a.code, name: a.name, type: a.type, total_debit: money(t.debit), total_credit: money(t.credit), balance: money(t.debit - t.credit) };
  });
  return { rows, totals: { total_debit: money(debit), total_credit: money(credit), balance: money(debit - credit) } };
};
var SECTIONS = ["asset", "liability", "equity", "revenue", "expense"];
var bySection = (a, b) => SECTIONS.indexOf(a.type) - SECTIONS.indexOf(b.type) || String(a.code).localeCompare(String(b.code));
var profitAndLoss = async (input, host) => {
  const q = input;
  const today = todayIn(host.timezone);
  const from = q.from ?? `${today.slice(0, 4)}-01-01`;
  const to = q.to ?? today;
  let lines = await bookedLines(host, { from, to });
  if (q.cost_center_id)
    lines = lines.filter((l) => l.cost_center_id === q.cost_center_id);
  const sums = byAccount(lines);
  let revenue = 0;
  let expenses = 0;
  const rows = (await accounts(host)).filter((a) => (a.type === "revenue" || a.type === "expense") && sums.has(a.id)).sort(bySection).map((a) => {
    const t = sums.get(a.id);
    const amount = a.type === "expense" ? t.debit - t.credit : t.credit - t.debit;
    if (a.type === "expense")
      expenses += amount;
    else
      revenue += amount;
    return { code: a.code, name: a.name, type: a.type, amount: money(amount) };
  });
  return { rows, totals: { from, to, revenue: money(revenue), expenses: money(expenses), net: money(revenue - expenses) } };
};
var balanceSheet = async (input, host) => {
  const { as_of } = input;
  const sums = byAccount(await bookedLines(host, { to: as_of }));
  const all = await accounts(host);
  const bal = (a) => {
    const t = sums.get(a.id) ?? { debit: 0, credit: 0 };
    return t.debit - t.credit;
  };
  const total = (type) => all.filter((a) => a.type === type).reduce((s, a) => s + bal(a), 0);
  const result = -(total("revenue") + total("expense"));
  const assets = total("asset");
  const liabilities = -total("liability");
  const equity = -total("equity") + result;
  const rows = all.filter((a) => ["asset", "liability", "equity"].includes(a.type) && (a.is_active !== false || sums.has(a.id))).sort(bySection).map((a) => ({ type: a.type, code: a.code, name: a.name, balance: money(CREDIT_NORMAL.has(a.type) ? 0 - bal(a) : bal(a)) }));
  const difference = assets - (liabilities + equity);
  return {
    rows,
    totals: {
      assets: money(assets),
      liabilities: money(liabilities),
      equity: money(equity),
      period_result: money(result),
      liabilities_and_equity: money(liabilities + equity),
      difference: money(difference),
      balanced: difference === 0
    }
  };
};
var budgetVsActual = async (input, host) => {
  const { fiscal_year_id } = input;
  const lines = await bookedLines(host, { fiscal_year_id });
  const byId = new Map((await accounts(host)).map((a) => [a.id, a]));
  const rows = (await all(host, "budgets", { fiscal_year_id })).map((b) => {
    const month = b.month == null ? null : Number(b.month);
    const actual = lines.filter((l) => l.account_id === b.account_id && (month === null || Number(l.date.slice(5, 7)) === month)).reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
    const a = byId.get(b.account_id);
    const sign = CREDIT_NORMAL.has(a?.type) ? -1 : 1;
    return { account_id: b.account_id, code: a?.code, name: a?.name, type: a?.type, month, budget: Number(b.amount), actual: money(sign * actual), difference: money(cents(b.amount) - sign * actual) };
  }).sort((x, y) => String(x.code).localeCompare(String(y.code)) || (x.month ?? 0) - (y.month ?? 0));
  return { rows };
};
var xml = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);
var generateD300 = async (input, host) => {
  const { period_from, period_to } = input;
  if (period_from > period_to)
    throw new ActionRefusal(400, "bad_period", "A period starts before it ends.");
  const sums = byAccount(await bookedLines(host, { from: period_from, to: period_to }));
  const vat = (await accounts(host)).filter((a) => /^442[67]/.test(String(a.code)) && sums.has(a.id)).sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const body = vat.map((a) => {
    const t = sums.get(a.id);
    const amount = String(a.code).startsWith("4426") ? t.debit - t.credit : t.credit - t.debit;
    return `<Account code="${xml(a.code)}" name="${xml(a.name)}" amount="${money(amount)}"/>`;
  }).join(`
  `);
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<Declaration xmlns="mfp:anaf:dgti:d300:declaratie:v2">
  <Declarant/>
  <Period from="${xml(period_from)}" to="${xml(period_to)}"/>
  ${body}
</Declaration>`;
  return host.collections.insert("tax_reports", { type: "D300", period_from, period_to, xml_content: content });
};
var accountingActions = {
  createEntry,
  postEntry,
  voidEntry,
  deleteEntry,
  updateDraft,
  closeFiscalYear,
  createRecurring,
  runRecurring,
  automateRecurring,
  trialBalance,
  profitAndLoss,
  balanceSheet,
  budgetVsActual,
  generateD300
};

// engine/entries.ts
var PURPOSES = {
  customers: ["4111", "Clien\u021Bi", "asset"],
  advances: ["419", "Clien\u021Bi - creditori", "liability"],
  sales_goods: ["707", "Venituri din v\xE2nzarea m\u0103rfurilor", "revenue"],
  sales_services: ["704", "Venituri din servicii prestate", "revenue"],
  suppliers: ["401", "Furnizori", "liability"],
  purchases: ["628", "Alte cheltuieli cu serviciile executate de ter\u021Bi", "expense"],
  vat_collected: ["4427", "TVA colectat\u0103", "liability"],
  vat_deductible: ["4426", "TVA deductibil\u0103", "asset"],
  vat_pending: ["4428", "TVA neexigibil\u0103", "liability"],
  bank: ["5121", "Conturi la b\u0103nci \xEEn lei", "asset"],
  bank_currency: ["5124", "Conturi la b\u0103nci \xEEn valut\u0103", "asset"],
  cash: ["5311", "Casa \xEEn lei", "asset"],
  cash_currency: ["5314", "Casa \xEEn valut\u0103", "asset"],
  card: ["5125", "Sume \xEEn curs de decontare", "asset"],
  cheques: ["5112", "Cecuri de \xEEncasat", "asset"],
  clearing: ["473", "Decont\u0103ri din opera\u021Biuni \xEEn curs de clarificare", "asset"],
  rate_loss: ["6651", "Diferen\u021Be nefavorabile de curs valutar", "expense"],
  rate_gain: ["7651", "Diferen\u021Be favorabile de curs valutar", "revenue"],
  rounding_loss: ["6588", "Alte cheltuieli de exploatare", "expense"],
  rounding_gain: ["7588", "Alte venituri din exploatare", "revenue"]
};
var EU = new Set("AT BE BG HR CY CZ DK EE FI FR DE EL GR HU IE IT LV LT LU MT NL PL PT SK SI ES SE XI".split(" "));

// engine/documents.ts
var DOCS = "posted_documents";
var SETTINGS = "posting_settings";
var ACCOUNTS = "posting_accounts";
var SUPPLIERS = "supplier_accounts";
var records = (res) => res.records ?? [];
async function settings(host) {
  return records(await host.collections.list(SETTINGS, { limit: 1, count: "none" }))[0];
}
var COMMON = [
  ["371", "M\u0103rfuri", "asset"],
  ["3021", "Materiale auxiliare", "asset"],
  ["303", "Materiale de natura obiectelor de inventar", "asset"],
  ["409", "Furnizori - debitori", "asset"],
  ["6022", "Cheltuieli privind combustibilii", "expense"],
  ["604", "Cheltuieli privind materialele nestocate", "expense"],
  ["605", "Cheltuieli privind utilit\u0103\u021Bile", "expense"],
  ["611", "Cheltuieli cu \xEEntre\u021Binerea \u0219i repara\u021Biile", "expense"],
  ["612", "Cheltuieli cu redeven\u021Bele, loca\u021Biile de gestiune \u0219i chiriile", "expense"],
  ["613", "Cheltuieli cu primele de asigurare", "expense"],
  ["622", "Cheltuieli privind comisioanele \u0219i onorariile", "expense"],
  ["623", "Cheltuieli de protocol, reclam\u0103 \u0219i publicitate", "expense"],
  ["624", "Cheltuieli cu transportul de bunuri \u0219i personal", "expense"],
  ["626", "Cheltuieli po\u0219tale \u0219i taxe de telecomunica\u021Bii", "expense"],
  ["627", "Cheltuieli cu serviciile bancare \u0219i asimilate", "expense"]
];
var startPosting = async (input, host) => {
  const { from } = input;
  const wanted = [...Object.values(PURPOSES).map((p) => [...p]), ...COMMON];
  const byCode = new Map((await all(host, "accounts", { code: { in: wanted.map(([code]) => code) } })).map((a) => [String(a.code), String(a.id)]));
  for (const [code, name, type] of wanted) {
    if (!byCode.has(code))
      byCode.set(code, String((await host.collections.insert("accounts", { code, name, type })).id));
  }
  const chosen = new Set((await all(host, ACCOUNTS, {})).map((r) => String(r.purpose)));
  for (const purpose of Object.keys(PURPOSES)) {
    if (!chosen.has(purpose))
      await host.collections.insert(ACCOUNTS, { purpose, account_id: byCode.get(PURPOSES[purpose][0]) });
  }
  const s = await settings(host);
  if (s)
    await host.collections.update(SETTINGS, String(s.id), { post_from: from, checked_on: null });
  else
    await host.collections.insert(SETTINGS, { singleton: "posting", post_from: from });
  return { job: await enqueue(host) };
};
var enqueue = (host) => host.enqueue("postDocuments", {});
var stopPosting = async (_input, host) => {
  const s = await settings(host);
  if (!s?.post_from)
    throw new ActionRefusal(409, "not_started", "Documents are not being posted.");
  return host.collections.update(SETTINGS, String(s.id), { post_from: null });
};
var postDocuments = async (_input, host) => {
  if (!(await settings(host))?.post_from)
    throw new ActionRefusal(409, "not_started", "Say first from which day documents are posted.");
  return { job: await enqueue(host) };
};
async function posted(host, id) {
  const row = await host.collections.read(DOCS, id);
  if (!row)
    throw new ActionRefusal(404, "document_not_found", "No such document.");
  return row;
}
var setPurchaseAccount = async (input, host) => {
  const { id, account_id, remember } = input;
  const row = await posted(host, id);
  if (row.kind !== "purchase")
    throw new ActionRefusal(409, "not_a_purchase", "Only a supplier invoice has an account to choose.");
  const account = await host.collections.read("accounts", account_id);
  if (!account)
    throw new ActionRefusal(404, "account_not_found", "No such account.");
  if (remember !== false && row.supplier_id) {
    const rule = records(await host.collections.list(SUPPLIERS, { filter: { supplier_id: row.supplier_id }, limit: 1, count: "none" }))[0];
    if (rule)
      await host.collections.update(SUPPLIERS, String(rule.id), { account_id });
    else
      await host.collections.insert(SUPPLIERS, { supplier_id: row.supplier_id, supplier_name: row.partner, account_id });
  }
  const to_check = row.to_check === "account" ? null : row.to_check ?? null;
  if (row.account_id === account_id || !row.entry_id)
    return host.collections.update(DOCS, id, { account_id, to_check });
  const e = await host.collections.read(E, String(row.entry_id));
  if (e?.status !== "posted")
    throw new ActionRefusal(409, "entry_not_posted", "The entry of this invoice was voided by hand; book it by hand too.");
  const date = day(e.date);
  const fy = await openYear(host, date);
  const lines = (await all(host, "journal_lines", { entry_id: e.id })).map((l) => ({
    ...l,
    debit: Number(l.debit),
    credit: Number(l.credit),
    exchange_rate: Number(l.exchange_rate ?? 1),
    amount_foreign: l.amount_foreign == null ? undefined : Number(l.amount_foreign),
    account_id: l.account_id === row.account_id ? account_id : String(l.account_id)
  }));
  await takeBack(host, e, date);
  const again = await host.collections.insert(E, { date, description: e.description, reference: e.reference ?? null, fiscal_year_id: fy });
  await writeLines(host, String(again.id), lines);
  await host.collections.update(E, String(again.id), { status: "posted" }, { expect: { status: ["draft"] } });
  return host.collections.update(DOCS, id, { account_id, to_check, entry_id: again.id }, { expect: { entry_id: [String(row.entry_id)] } });
};
var confirmDocument = async (input, host) => {
  const { id } = input;
  await posted(host, id);
  return host.collections.update(DOCS, id, { to_check: null });
};
var documentActions = {
  startPosting,
  stopPosting,
  postDocuments,
  setPurchaseAccount,
  confirmDocument
};

// engine/index.ts
var extension = {
  name: "finance/accounting",
  category: "finance",
  mountStrategy: "subapp",
  actions: { ...accountingActions, ...documentActions },
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
