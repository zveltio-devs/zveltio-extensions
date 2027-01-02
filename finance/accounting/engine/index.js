// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  errors;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message, errors) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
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
var VAT_KINDS = {
  sold_21: { on: "4427", rate: 21, row: "9" },
  sold_11: { on: "4427", rate: 11, row: "10" },
  sold_9: { on: "4427", rate: 9, row: "11" },
  bought_21: { on: "4426", rate: 21, row: "24" },
  bought_11: { on: "4426", rate: 11, row: "25" },
  import_21: { on: "4426", rate: 21, row: "24" },
  import_11: { on: "4426", rate: 11, row: "25" }
};
async function forVat(host, lines) {
  if (!lines.some((l) => l.vat_kind))
    return lines;
  const codes = new Map((await all(host, "accounts", { id: { in: lines.map((l) => l.account_id) } })).map((a) => [String(a.id), String(a.code)]));
  return lines.map((l) => {
    const kind = l.vat_kind ? VAT_KINDS[l.vat_kind] : undefined;
    if (!kind)
      return { ...l, vat_kind: null, vat_base: null };
    if (!codes.get(l.account_id)?.startsWith(kind.on))
      throw new ActionRefusal(400, "vat_account", `This kind of VAT is booked on ${kind.on}: put it on the line of that account.`);
    const vat = Math.max(cents(l.debit), cents(l.credit));
    return { ...l, vat_base: Math.abs(l.vat_base ?? money(Math.round(vat * 100 / kind.rate))) };
  });
}
async function partnerOf(host, ref) {
  const code = ref.trim().replace(/^RO\s*/i, "");
  const by = UUID.test(ref) ? [{ id: ref }] : [.../^\d+$/.test(code) ? [{ tax_id: { in: [ref.trim(), code, `RO${code}`] } }] : [], { name: ref.trim() }];
  for (const filter of by) {
    const found = await all(host, "partners", filter).catch((err) => {
      if (err.status === 404)
        return [];
      throw err;
    });
    if (found.length > 1)
      throw new ActionRefusal(409, "partner_not_clear", `More than one partner is called ${ref}: give its tax code.`);
    if (found[0])
      return { partner_id: String(found[0].id), partner: String(found[0].name) };
  }
  throw new ActionRefusal(400, "partner_not_found", `No partner with the tax code or the name ${ref}.`);
}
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
  const partners = new Map;
  for (const l of lines)
    if (l.partner && !partners.has(l.partner))
      partners.set(l.partner, await partnerOf(host, l.partner));
  const out = lines.map((l) => ({
    ...l,
    account_id: account(l.account_id),
    ...l.cost_center_id && { cost_center_id: centre(l.cost_center_id) },
    ...l.partner && partners.get(l.partner)
  }));
  return forVat(host, out);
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
      cost_center_id: l.cost_center_id ?? null,
      partner_id: l.partner_id ?? null,
      partner: l.partner ?? null,
      vat_kind: l.vat_kind ?? null,
      vat_base: l.vat_base ?? null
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
  const lines = (await all(host, L, { entry_id: id })).map((l) => ({ ...l, debit: Number(l.credit), credit: Number(l.debit), amount_foreign: l.amount_foreign == null ? undefined : Number(l.amount_foreign) }));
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
      cost_center_id: l.cost_center_id ?? null,
      partner_id: l.partner_id ?? null,
      partner: l.partner ?? null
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
  await writeLines(host, entry.id, lines.map((l) => ({ account_id: l.account_id, debit: Number(l.debit), credit: Number(l.credit), description: l.description, cost_center_id: l.cost_center_id, partner_id: l.partner_id, partner: l.partner })));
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
  budgetVsActual
};

// engine/bnr.ts
var SETTINGS = "posting_settings";
var ZONE = "Europe/Bucharest";
var shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
var chooseRates = async (input, host) => {
  const { currencies, from } = input;
  const chosen = [...new Set((currencies ?? "").toUpperCase().split(/[\s,;]+/).filter((c) => c && c !== "RON"))];
  const wrong = chosen.find((c) => !/^[A-Z]{3}$/.test(c));
  if (wrong)
    throw new ActionRefusal(400, "bad_currency", `"${wrong}" is not the three letters of a currency, such as EUR.`);
  const today = todayIn(ZONE);
  const start = from ?? `${today.slice(0, 4)}-01-01`;
  if (start < "2005-01-03" || start > today)
    throw new ActionRefusal(400, "bad_day", "Choose a day from 2005 until today.");
  const s = (await host.collections.list(SETTINGS, { limit: 1, count: "none" })).records[0];
  const data = { bnr_currencies: chosen.join(", ") || null, bnr_until: chosen.length ? shift(start, -1) : null };
  if (s)
    await host.collections.update(SETTINGS, String(s.id), data);
  else
    await host.collections.insert(SETTINGS, { singleton: "posting", ...data });
  return chosen.length ? { job: await host.enqueue("bnrRates", {}) } : {};
};
var bnrActions = { chooseRates };

// engine/entries.ts
var PURPOSES = {
  customers: ["4111", "Clien\u021Bi", "asset"],
  advances: ["419", "Clien\u021Bi - creditori", "liability"],
  sales_goods: ["707", "Venituri din v\xE2nzarea m\u0103rfurilor", "revenue"],
  sales_services: ["704", "Venituri din servicii prestate", "revenue"],
  suppliers: ["401", "Furnizori", "liability"],
  asset_suppliers: ["404", "Furnizori de imobiliz\u0103ri", "liability"],
  stock: ["371", "M\u0103rfuri", "asset"],
  cost_of_goods: ["607", "Cheltuieli privind m\u0103rfurile", "expense"],
  purchases: ["628", "Alte cheltuieli cu serviciile executate de ter\u021Bi", "expense"],
  employees: ["4281", "Alte datorii \xEEn leg\u0103tur\u0103 cu personalul", "liability"],
  travel: ["625", "Cheltuieli cu deplas\u0103ri, deta\u0219\u0103ri \u0219i transfer\u0103ri", "expense"],
  protocol: ["623", "Cheltuieli de protocol, reclam\u0103 \u0219i publicitate", "expense"],
  fuel: ["6022", "Cheltuieli privind combustibilii", "expense"],
  supplies: ["604", "Cheltuieli privind materialele nestocate", "expense"],
  salaries: ["641", "Cheltuieli cu salariile personalului", "expense"],
  salaries_owed: ["421", "Personal - salarii datorate", "liability"],
  sick_pay: ["6458", "Alte cheltuieli privind asigur\u0103rile \u0219i protec\u021Bia social\u0103", "expense"],
  sick_fund: ["4382", "Alte crean\u021Be sociale", "asset"],
  sick_owed: ["423", "Personal - ajutoare materiale datorate", "liability"],
  meal_vouchers: ["6422", "Cheltuieli cu tichetele acordate salaria\u021Bilor", "expense"],
  vouchers_held: ["5328", "Alte valori", "asset"],
  pension: ["4315", "Contribu\u021Bia de asigur\u0103ri sociale", "liability"],
  health: ["4316", "Contribu\u021Bia de asigur\u0103ri sociale de s\u0103n\u0103tate", "liability"],
  salary_tax: ["444", "Impozitul pe venituri de natura salariilor", "liability"],
  salary_advances: ["425", "Avansuri acordate personalului", "asset"],
  withheld: ["427", "Re\u021Bineri din salarii datorate ter\u021Bilor", "liability"],
  pension_cost: ["6451", "Cheltuieli privind contribu\u021Bia unit\u0103\u021Bii la asigur\u0103rile sociale", "expense"],
  health_cost: ["6453", "Cheltuieli privind contribu\u021Bia angajatorului pentru asigur\u0103rile sociale de s\u0103n\u0103tate", "expense"],
  work_insurance_cost: ["646", "Cheltuieli privind contribu\u021Bia asiguratorie pentru munc\u0103", "expense"],
  work_insurance: ["436", "Contribu\u021Bia asiguratorie pentru munc\u0103", "liability"],
  vat_collected: ["4427", "TVA colectat\u0103", "liability"],
  vat_deductible: ["4426", "TVA deductibil\u0103", "asset"],
  vat_pending: ["4428", "TVA neexigibil\u0103", "liability"],
  vat_not_deducted: ["635", "Cheltuieli cu alte impozite, taxe \u0219i v\u0103rs\u0103minte asimilate", "expense"],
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
var LOST = { full: 0, half: 0.5, none: 1 };
var NOT_DEDUCTED = "TVA nedeductibil\u0103";
var STANDARD_VAT = 21;
var REDUCED_VAT = 11;
function byOwnRate(of, bought) {
  const own = bought.some((b) => b.rate === 0 && b.base !== 0) ? bought.filter((b) => b.rate === 0) : bought;
  const out = new Map;
  for (const [b, part] of share(of, own.map((b) => [b, b.base]))) {
    const rate = b.reduced ? REDUCED_VAT : STANDARD_VAT;
    out.set(rate, (out.get(rate) ?? 0) + part);
  }
  return [...out].sort(([a], [b]) => b - a);
}
var EU = new Set("AT BE BG HR CY CZ DK EE FI FR DE EL GR HU IE IT LV LT LU MT NL PL PT SK SI ES SE XI".split(" "));
var toCents = (v) => {
  const x = Number(v ?? 0) * 100;
  return Math.sign(x) * Math.round(Math.abs(x) + 0.000001) || 0;
};
var times = (cents, rate) => toCents(cents * rate / 100);
var day2 = (v) => String(v ?? "").slice(0, 10);
var text = (v) => String(v ?? "").trim();
function share(total, of) {
  const sum = of.reduce((s, [, w]) => s + w, 0);
  let left = total;
  return of.map(([what, w], i) => {
    const part = i === of.length - 1 || sum === 0 ? left : Math.round(total * w / sum);
    left -= part;
    return [what, part];
  });
}

class Balance {
  open;
  lei;
  pending;
  rate;
  constructor(open, lei, pending, rate) {
    this.open = open;
    this.lei = lei;
    this.pending = pending;
    this.rate = rate;
  }
  get openAmount() {
    return this.open;
  }
  settle(amount) {
    const same = Math.sign(this.open) === Math.sign(amount);
    const covers = !same ? 0 : Math.abs(amount) >= Math.abs(this.open) ? this.open : amount;
    const part = (x) => covers === 0 ? 0 : covers === this.open ? x : Math.round(x * covers / this.open);
    const vat = part(this.pending);
    const lei = part(this.lei) + times(amount - covers, this.rate);
    this.open -= amount;
    this.lei -= lei;
    this.pending -= vat;
    return { lei, vat };
  }
  reduce(amount, lei, vat) {
    const fromPending = Math.min(vat, Math.max(this.pending, 0));
    this.open -= amount;
    this.lei -= lei;
    this.pending -= fromPending;
    return fromPending;
  }
  revalue(rateAt) {
    const rate = this.open === 0 ? 0 : rateAt();
    if (rate === null)
      return null;
    const more = times(this.open, rate) - this.lei;
    this.lei += more;
    return more;
  }
}
var monthEnd = (date) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).toISOString().slice(0, 10);
function monthEnds(from, until) {
  const out = [];
  for (let end = monthEnd(from);end <= until; ) {
    out.push(end);
    const next = new Date(`${end}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    end = monthEnd(next.toISOString().slice(0, 10));
  }
  return out;
}
function revaluedOn(issued, { from, until }) {
  const ends = monthEnds(issued, until);
  return ends.slice(Math.max(0, ends.filter((e) => e < from).length - 1));
}
function revaluation(balance, o, out) {
  const ends = o.currency !== "RON" && o.months ? revaluedOn(o.issued, o.months) : [];
  let gap = null;
  return (before) => {
    while (ends[0] && (!before || ends[0] < before)) {
      const date = ends.shift();
      const amount = balance.openAmount;
      const more = balance.revalue(() => o.rateAt(o.currency, date));
      if (more === null && date < o.months.from)
        gap = date;
      if (more === 0 && !gap)
        continue;
      const sign = o.way === "in" ? 1 : -1;
      const gain = sign * (more ?? 0);
      out.push({
        key: `revaluation:${o.key}:${date}`,
        kind: "revaluation",
        date,
        number: o.number,
        partner: o.partner,
        total: amount,
        currency: o.currency,
        rate: o.rateAt(o.currency, date) ?? 1,
        description: `Reevaluare ${o.way === "in" ? "factura" : "factur\u0103 furnizor"} ${o.number}, ${o.partner}`,
        lines: drop0([
          { to: o.owner ?? "customers", amount: gain },
          { to: gain > 0 ? "rate_gain" : "rate_loss", amount: -gain }
        ]),
        ...more === null || gap ? { problem: noRate(o.currency, gap ?? date) } : {}
      });
    }
  };
}
var byDate = (field) => (a, b) => day2(a[field]).localeCompare(day2(b[field])) || text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id));
var RECEIVED = { transfer: "bank", cash: "cash", card: "card", check: "cheques" };
var PAID = { transfer: "bank", cash: "cash", card: "bank" };
function moneyIn(method, of, currency) {
  const to = of[text(method)] ?? "clearing";
  if (currency === "RON" || to !== "bank" && to !== "cash")
    return to;
  return to === "bank" ? "bank_currency" : "cash_currency";
}
var drop0 = (lines) => lines.filter((l) => l.amount !== 0);
function settlement(o) {
  const sign = o.way === "in" ? 1 : -1;
  const lei = o.currency === "RON" ? o.amount : times(o.amount, o.rate ?? 0);
  const foreign = o.currency === "RON" ? {} : { foreign: o.amount };
  const gain = sign * (lei - o.closed.lei);
  return drop0([
    { to: o.money, amount: sign * lei, ...foreign },
    { to: o.partner, amount: -sign * o.closed.lei, ...foreign },
    { to: gain > 0 ? "rate_gain" : "rate_loss", amount: -gain },
    { to: "vat_pending", amount: sign * o.closed.vat },
    { to: o.way === "in" ? "vat_collected" : "vat_deductible", amount: -sign * o.closed.vat }
  ]);
}
var noRate = (currency, date) => `No exchange rate from ${currency} to RON for ${date}: record it in Exchange rates.`;
var creditNote = (n, to) => {
  const currency = text(n.currency) || "RON";
  const total = toCents(n.total);
  const lei = times(total, to.rate);
  const vat = times(toCents(n.tax_amount), to.rate);
  return {
    key: `credit_notes:${n.id}`,
    kind: "credit_note",
    date: day2(n.issue_date),
    number: text(n.number),
    partner: text(n.client_name),
    total,
    currency,
    rate: to.rate,
    description: `Not\u0103 de credit ${text(n.number)}, ${text(n.client_name)}`,
    lines: drop0([
      ...share(lei - vat, to.revenue).map(([p, amount]) => ({ to: p, amount })),
      { to: "vat_pending", amount: to.pending },
      { to: "vat_collected", amount: vat - to.pending },
      { to: "customers", amount: -lei, ...currency === "RON" ? {} : { foreign: total } }
    ])
  };
};
function looseNote(n, rateAt) {
  const currency = text(n.currency) || "RON";
  const rate = currency === "RON" ? 1 : rateAt(currency, day2(n.issue_date));
  const e = creditNote(n, { revenue: [["sales_services", 1]], rate: rate ?? 1, pending: 0 });
  return rate ? e : { ...e, problem: noRate(currency, e.date) };
}
function saleEntries({ invoice: i, lines, notes, payments }, rateAt, months) {
  const currency = text(i.currency) || "RON";
  const rate = currency === "RON" ? 1 : Number(i.exchange_rate) || 1;
  const number = text(i.number);
  const partner = text(i.client_name);
  const sells = i.doc_type === "invoice" && i.status !== "cancelled";
  const total = toCents(i.total);
  const lei = times(total, rate);
  const charged = i.vat_regime == null || i.vat_regime === "standard" || i.vat_regime === "vat_on_collection";
  const cash = i.vat_regime === "vat_on_collection";
  const vat = !charged ? 0 : currency !== "RON" && i.tax_amount_ron != null ? toCents(i.tax_amount_ron) : times(toCents(i.tax_amount), rate);
  const sold = lines.filter((l) => !l.advance);
  const goods = sold.reduce((s, l) => s + (l.goods ? l.base : 0), 0);
  const services = sold.reduce((s, l) => s + (l.goods ? 0 : l.base), 0);
  const advances = lines.filter((l) => l.advance);
  const onlyAdvance = advances.length > 0 && sold.length === 0;
  const advanced = onlyAdvance ? 0 : times(toCents(advances.reduce((s, l) => s + l.base, 0) * (1 - Number(i.discount_percent ?? 0) / 100)), rate);
  const parts = [["sales_goods", goods], ["sales_services", services]];
  const kept = parts.filter(([, w]) => w !== 0);
  const revenue = onlyAdvance ? [["advances", 1]] : kept.length && goods + services !== 0 ? kept : [["sales_services", 1]];
  const out = [];
  const base = { currency, number, partner };
  if (sells) {
    out.push({
      ...base,
      key: `invoices:${i.id}`,
      kind: "sale",
      date: day2(i.issue_date),
      total,
      rate,
      description: `Factura ${number}, ${partner}`,
      lines: drop0([
        { to: "customers", amount: lei, ...currency === "RON" ? {} : { foreign: total } },
        ...share(lei - vat - advanced, revenue).map(([p, amount]) => ({ to: p, amount: -amount })),
        { to: "advances", amount: -advanced },
        { to: cash ? "vat_pending" : "vat_collected", amount: -vat }
      ]),
      ...cash && total < 0 ? { check: "vat_timing" } : {}
    });
  }
  const balance = new Balance(total, lei, sells && cash ? vat : 0, rate);
  const moves = [
    ...notes.map((n) => ({ n, date: n.issue_date, created_at: n.created_at, id: n.id })),
    ...payments.map((p) => ({ p, date: p.payment_date, created_at: p.created_at, id: p.id }))
  ].sort(byDate("date"));
  const own = new Set(notes.map((n) => text(n.id)));
  const revalue = revaluation(balance, { ...base, key: `invoices:${i.id}`, way: "in", issued: day2(i.issue_date), months: sells ? months : undefined, rateAt }, out);
  for (const { n, p } of moves) {
    revalue(day2(n ? n.issue_date : p?.payment_date));
    if (n) {
      const total = toCents(n.total);
      const vat = times(toCents(n.tax_amount), rate);
      const pending = balance.reduce(total, times(total, rate), vat);
      out.push(creditNote(n, { revenue, rate, pending }));
      continue;
    }
    if (!p)
      continue;
    if (p.payment_method === "credit_note" && own.has(text(p.credit_note_id)))
      continue;
    const amount = toCents(p.amount);
    const date = day2(p.payment_date);
    const closed = balance.settle(amount);
    const receipt = {
      ...base,
      key: `invoice_payments:${p.id}`,
      kind: "receipt",
      date,
      total: amount,
      rate,
      description: `\xCEncasare factura ${number}, ${partner}`
    };
    if (p.payment_method === "credit_note") {
      if (closed.vat)
        out.push({ ...receipt, lines: [{ to: "vat_pending", amount: closed.vat }, { to: "vat_collected", amount: -closed.vat }] });
      continue;
    }
    const today = currency === "RON" ? 1 : rateAt(currency, date);
    const advance = i.doc_type === "proforma";
    out.push({
      ...receipt,
      ...advance ? { description: `Avans pe proforma ${number}, ${partner}`, check: "advance" } : {},
      rate: today ?? rate,
      lines: settlement({
        way: "in",
        amount,
        currency,
        rate: today,
        closed: advance ? { lei: times(amount, today ?? 0), vat: 0 } : closed,
        money: moneyIn(p.payment_method, RECEIVED, currency),
        partner: advance ? "advances" : "customers"
      }),
      ...today ? {} : { problem: noRate(currency, date) }
    });
  }
  revalue();
  return out;
}
function purchaseEntries({ invoice: i, payments, bought = [{ base: 1, rate: 1, deduct: "full" }] }, firm, rateAt, months) {
  const currency = text(i.currency) || "RON";
  const date = day2(i.issue_date);
  const number = text(i.number);
  const partner = text(i.supplier_name);
  const country = (text(i.supplier_country) || "RO").toUpperCase();
  const stated = toCents(i.vat_total);
  const rate = currency === "RON" ? 1 : Number(i.exchange_rate) || (stated && Number(i.vat_total_ron) ? Number(i.vat_total_ron) / Number(i.vat_total) : 0) || rateAt(currency, date);
  const r = rate ?? 0;
  const vatLei = currency !== "RON" && i.vat_total_ron != null ? toCents(i.vat_total_ron) : times(stated, r);
  const total = toCents(i.total);
  const payable = toCents(i.payable ?? i.total);
  const prepaid = toCents(i.prepaid);
  const rounding = payable - (total - prepaid);
  const small = Math.abs(rounding) <= 100;
  const owed = total + (small ? rounding : 0);
  const totalLei = times(total, r);
  const owedLei = times(owed, r);
  const deducts = firm !== "none" && country === "RO";
  const vat = deducts ? vatLei : 0;
  const breakdown = Array.isArray(i.vat_breakdown) ? i.vat_breakdown : [];
  const reversed = breakdown.filter((b) => b.category === "AE" || b.category === "K").reduce((s, b) => s + toCents(b.base), 0);
  const fromEu = country !== "RO" && EU.has(country) && stated === 0 ? total : 0;
  const self = firm === "none" ? 0 : times(Math.round(byOwnRate(reversed || fromEu, bought).reduce((s, [rate, part]) => s + part * rate, 0) / 100), r);
  const some = (weights) => weights.some((w) => w !== 0) ? weights : bought.map((b) => b.base);
  const spread = (whole, weights) => share(whole, some(weights).map((w, k) => [k, w])).map(([, part]) => part);
  const costs = spread(totalLei - vat, bought.map((b) => b.base * (deducts ? 1 : 1 + b.rate / 100)));
  const vats = spread(vat, bought.map((b) => b.base * b.rate));
  const own = bought.map((b) => b.base * (b.reduced ? REDUCED_VAT : STANDARD_VAT));
  const owes = spread(self, bought.some((b) => b.rate === 0 && b.base !== 0) ? own.map((w, k) => bought[k]?.rate === 0 ? w : 0) : own);
  const lost = { vat: 0, self: 0 };
  const cost = [];
  const add = ({ amount, ...l }) => {
    const same = cost.find((c) => c.to === l.to && c.account === l.account && c.note === l.note);
    if (same)
      same.amount += amount;
    else
      cost.push({ amount, ...l });
  };
  bought.forEach((b, k) => {
    const own = b.account ? { account: b.account } : {};
    add({ to: "purchases", amount: costs[k], ...own });
    const ofVat = Math.round(vats[k] * LOST[b.deduct]);
    const ofSelf = Math.round(owes[k] * LOST[b.deduct]);
    lost.vat += ofVat;
    lost.self += ofSelf;
    const inCost = /^[23]/.test(b.code ?? "");
    add({ to: inCost ? "purchases" : "vat_not_deducted", amount: ofVat + ofSelf, ...inCost ? own : {}, note: NOT_DEDUCTED });
  });
  const taken = vat - lost.vat;
  const waits = taken !== 0 && (firm === "cash" || Boolean(i.vat_on_collection));
  const main = bought.reduce((a, b) => Math.abs(b.base) > Math.abs(a.base) ? b : a);
  const owner = /^2/.test(main.code ?? "") ? "asset_suppliers" : "suppliers";
  const check = self ? "reverse_charge" : country !== "RO" || reversed ? "foreign_vat" : prepaid !== 0 || !small ? "amounts" : undefined;
  const base = { currency, number, partner };
  const credit = i.doc_type === "credit_note";
  const named = `${credit ? "not\u0103 de credit" : "factur\u0103"} furnizor ${number}, ${partner}`;
  const out = [
    {
      ...base,
      key: `purchase_invoices:${i.id}`,
      kind: "purchase",
      date,
      total,
      rate: r || 1,
      description: `Primire ${named}`,
      lines: drop0([
        ...cost,
        { to: waits ? "vat_pending" : "vat_deductible", amount: taken },
        { to: "vat_deductible", amount: self - lost.self },
        { to: "vat_collected", amount: -self },
        { to: owedLei > totalLei ? "rounding_loss" : "rounding_gain", amount: owedLei - totalLei },
        { to: owner, amount: -owedLei, ...currency === "RON" ? {} : { foreign: owed } }
      ]),
      ...check ? { check } : {},
      ...lost.vat || lost.self ? { lost } : {},
      ...rate ? {} : { problem: noRate(currency, date) }
    }
  ];
  const balance = new Balance(payable, times(payable, r), waits ? taken : 0, r);
  const revalue = revaluation(balance, { ...base, key: `purchase_invoices:${i.id}`, way: "out", owner, issued: date, months: rate ? months : undefined, rateAt }, out);
  for (const p of [...payments].sort(byDate("payment_date"))) {
    const amount = toCents(p.amount);
    const paidOn = day2(p.payment_date);
    revalue(paidOn);
    const today = currency === "RON" ? 1 : rateAt(currency, paidOn);
    out.push({
      ...base,
      key: `purchase_payments:${p.id}`,
      kind: "payment",
      date: paidOn,
      total: amount,
      rate: today ?? 1,
      description: `Plat\u0103 ${named}`,
      lines: settlement({
        way: "out",
        amount,
        currency,
        rate: today,
        closed: balance.settle(amount),
        money: moneyIn(p.payment_method, PAID, currency),
        partner: owner
      }),
      ...rate && today ? {} : { problem: noRate(currency, rate ? paidOn : date) }
    });
  }
  revalue();
  return out;
}

// engine/documents.ts
var DOCS = "posted_documents";
var SETTINGS2 = "posting_settings";
var ACCOUNTS = "posting_accounts";
var SUPPLIERS = "supplier_accounts";
var PARTS = "purchase_parts";
var AGAIN = "again";
var MOVES = "stock_movements";
var TILLS = "pos_sessions";
var CLAIMS = "expense_reports";
var MONTHS = "payroll_periods";
var BY_ROW = new Set([CLAIMS, MONTHS]);
var ASKED = { [MOVES]: "stock_cost", [TILLS]: "till", [CLAIMS]: "expenses", [MONTHS]: "payroll" };
var RATE_DAYS = 7;
var records = (res) => res.records ?? [];
async function settings(host) {
  return records(await host.collections.list(SETTINGS2, { limit: 1, count: "none" }))[0];
}
var shift2 = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
async function installed(read) {
  try {
    return await read;
  } catch (err) {
    if (err.status === 404)
      return null;
    throw err;
  }
}
async function ratesFor(run, currency, dates) {
  const newest = async (from, to, date) => {
    const filter = { from_currency: from, to_currency: to, date: { lte: date } };
    const r = records(await run.host.collections.list("exchange_rates", { filter, limit: 1, sort: "date", order: "desc", count: "none" }))[0];
    run.calls++;
    return r && Number(r.rate) > 0 && day(r.date) >= shift2(date, -RATE_DAYS) ? { rate: Number(r.rate), date: day(r.date) } : null;
  };
  if (currency !== "RON") {
    for (const date of new Set(dates)) {
      if (run.rates.has(`${currency}:${date}`))
        continue;
      const direct = await newest(currency, "RON", date);
      const inverse = direct?.date === date ? null : await newest("RON", currency, date);
      const rate = direct && (!inverse || direct.date >= inverse.date) ? direct.rate : inverse ? Math.round(1e6 / inverse.rate) / 1e6 : null;
      run.rates.set(`${currency}:${date}`, rate);
    }
  }
  return (c, date) => run.rates.get(`${c}:${date}`) ?? null;
}
function boughtOf(row, parts, codes) {
  if (!parts.length)
    return [{ base: 1, rate: 1, deduct: row?.deduct ?? "full", reduced: row?.reduced === true, code: codes.get(String(row?.account_id)) }];
  const inOrder = [...parts].sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || String(a.id).localeCompare(String(b.id)));
  return inOrder.map((p) => ({
    account: String(p.account_id),
    code: codes.get(String(p.account_id)),
    base: toCents(p.amount),
    rate: Number(p.vat_rate ?? 0),
    deduct: p.deduct ?? "full",
    reduced: p.reduced === true
  }));
}
var SCAN = {
  invoices: {
    filter: { status: { neq: "draft" }, doc_type: { in: ["invoice", "proforma"] } },
    fields: "id,updated_at,issue_date,status,doc_type,currency,amount_paid,paid_at"
  },
  credit_notes: { filter: { status: { neq: "draft" } }, fields: "id,updated_at,issue_date,status,original_invoice_id" },
  purchase_invoices: { filter: {}, fields: "id,updated_at,issue_date,status,doc_type,currency,amount_paid,paid_at" },
  [TILLS]: { filter: { status: "closed" }, fields: "id,updated_at,closed_at" },
  [CLAIMS]: { filter: { status: { in: ["approved", "reimbursed"] } }, fields: "id,updated_at,reimbursed_at" },
  [MONTHS]: { filter: { status: { in: ["approved", "closed"] } }, fields: "id,updated_at,paid_at" }
};
var COMMON = [
  ["2131", "Echipamente tehnologice (ma\u0219ini, utilaje \u0219i instala\u021Bii de lucru)", "asset"],
  ["2133", "Mijloace de transport", "asset"],
  ["214", "Mobilier, aparatur\u0103 birotic\u0103, echipamente de protec\u021Bie a valorilor umane \u0219i materiale \u0219i alte active corporale", "asset"],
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
  const { from, stock_cost, till, expenses, payroll } = input;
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
  const goods = { stock_day: null, month_end: null, ...stock_cost === undefined ? {} : { stock_cost }, ...till === undefined ? {} : { till }, ...expenses === undefined ? {} : { expenses }, ...payroll === undefined ? {} : { payroll } };
  if (s)
    await host.collections.update(SETTINGS2, String(s.id), { post_from: from, checked_on: null, ...goods });
  else
    await host.collections.insert(SETTINGS2, { singleton: "posting", post_from: from, ...goods });
  return { job: await enqueue(host) };
};
var enqueue = (host) => host.enqueue("postDocuments", {});
var stopPosting = async (_input, host) => {
  const s = await settings(host);
  if (!s?.post_from)
    throw new ActionRefusal(409, "not_started", "Documents are not being posted.");
  return host.collections.update(SETTINGS2, String(s.id), { post_from: null });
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
async function purchaseRow(host, id) {
  const row = await posted(host, id);
  if (row.kind !== "purchase")
    throw new ActionRefusal(409, "not_a_purchase", "Only a supplier invoice has an account to choose.");
  if (!(await settings(host))?.post_from)
    throw new ActionRefusal(409, "not_started", "Say first from which day documents are posted.");
  if (row.entry_id) {
    const e = await host.collections.read(E, String(row.entry_id));
    if (e?.status !== "posted")
      throw new ActionRefusal(409, "entry_not_posted", "The entry of this invoice was voided by hand; book it by hand too.");
    await openYear(host, day(e.date));
  }
  return row;
}
async function postAgain(host, id, data = {}) {
  const row = await host.collections.update(DOCS, id, { ...data, fingerprint: null, seen: AGAIN });
  await enqueue(host);
  return row;
}
async function account(host, id) {
  if (!await host.collections.read("accounts", id))
    throw new ActionRefusal(404, "account_not_found", "No such account.");
}
var setPurchaseAccount = async (input, host) => {
  const { id, account_id, remember, deduct = "full", reduced = false } = input;
  const row = await purchaseRow(host, id);
  await account(host, account_id);
  if (remember !== false && row.supplier_id) {
    const rule = records(await host.collections.list(SUPPLIERS, { filter: { supplier_id: row.supplier_id }, limit: 1, count: "none" }))[0];
    if (rule)
      await host.collections.update(SUPPLIERS, String(rule.id), { account_id, deduct, reduced });
    else
      await host.collections.insert(SUPPLIERS, { supplier_id: row.supplier_id, supplier_name: row.partner, account_id, deduct, reduced });
  }
  for (const p of await all(host, PARTS, { document_id: id }))
    await host.collections.delete(PARTS, String(p.id));
  return postAgain(host, id, { account_id, deduct, reduced });
};
var splitPurchase = async (input, host) => {
  const { id } = input;
  const row = await purchaseRow(host, id);
  if (!row.account_id)
    throw new ActionRefusal(409, "account_not_chosen", "Choose the account of the whole invoice first.");
  if ((await all(host, PARTS, { document_id: id })).length)
    throw new ActionRefusal(409, "already_split", "This invoice is already divided by its lines.");
  const lines = (await all(host, "purchase_lines", { invoice_id: String(row.root).split(":")[1] })).filter((l) => toCents(l.net_amount) !== 0);
  lines.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
  if (!lines.length)
    throw new ActionRefusal(409, "no_lines", "This invoice has no lines to divide it by.");
  for (const [sort_order, l] of lines.entries()) {
    await host.collections.insert(PARTS, {
      document_id: id,
      line_id: l.id,
      description: l.description,
      amount: l.net_amount,
      vat_rate: l.vat_rate ?? 0,
      account_id: row.account_id,
      deduct: row.deduct ?? "full",
      reduced: row.reduced === true,
      sort_order
    });
  }
  return { parts: lines.length };
};
var setPurchasePart = async (input, host) => {
  const { id, account_id, deduct = "full", reduced = false, amount } = input;
  const part = await host.collections.read(PARTS, id);
  if (!part)
    throw new ActionRefusal(404, "part_not_found", "No such part.");
  await purchaseRow(host, String(part.document_id));
  await account(host, account_id);
  const whole = toCents(part.amount);
  const taken = amount == null ? whole : toCents(amount);
  if (Math.sign(taken) !== Math.sign(whole) || Math.abs(taken) > Math.abs(whole))
    throw new ActionRefusal(400, "part_too_large", `Give at most the ${money(whole)} of this part.`);
  if (taken !== whole) {
    const { document_id, line_id, description, vat_rate, sort_order } = part;
    await host.collections.insert(PARTS, { document_id, line_id, description, vat_rate, sort_order, account_id: part.account_id, deduct: part.deduct, reduced: part.reduced === true, amount: money(whole - taken) });
  }
  await host.collections.update(PARTS, id, { account_id, deduct, reduced, amount: money(taken) });
  await postAgain(host, String(part.document_id));
  return { id };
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
  splitPurchase,
  setPurchasePart,
  confirmDocument
};

// engine/d300.ts
var ROWS = {
  "1": { base: "R1_1", label: "Livr\u0103ri intracomunitare de bunuri, scutite conform art. 294 alin. (2) lit. a) \u0219i d)" },
  "2": { base: "R2_1", label: "Regulariz\u0103ri livr\u0103ri intracomunitare scutite" },
  "3": { base: "R3_1", label: "Livr\u0103ri/prest\u0103ri cu locul \xEEn afara Rom\xE2niei, din care:" },
  "3.1": { base: "R3_1_1", label: "Prest\u0103ri de servicii intracomunitare taxabile la beneficiar" },
  "4": { base: "R4_1", label: "Regulariz\u0103ri privind prest\u0103rile de servicii intracomunitare" },
  "5": { base: "R5_1", vat: "R5_2", label: "Achizi\u021Bii intracomunitare de bunuri (taxare invers\u0103), din care:" },
  "5.1": { base: "R5_1_1", vat: "R5_1_2", label: "de la furnizori \xEEnregistra\u021Bi \xEEn scopuri de TVA \xEEn alt stat membru" },
  "6": { base: "R6_1", vat: "R6_2", label: "Regulariz\u0103ri privind achizi\u021Biile intracomunitare de bunuri" },
  "7": { base: "R7_1", vat: "R7_2", label: "Alte achizi\u021Bii pentru care beneficiarul datoreaz\u0103 TVA (taxare invers\u0103), din care:" },
  "7.1": { base: "R7_1_1", vat: "R7_1_2", label: "Achizi\u021Bii de servicii intracomunitare" },
  "8": { base: "R8_1", vat: "R8_2", label: "Regulariz\u0103ri privind achizi\u021Biile de servicii intracomunitare" },
  "9": { base: "R9_1", vat: "R9_2", label: "Livr\u0103ri de bunuri \u0219i prest\u0103ri de servicii, cota 21%" },
  "10": { base: "R10_1", vat: "R10_2", label: "Livr\u0103ri de bunuri \u0219i prest\u0103ri de servicii, cota 11%" },
  "11": { base: "R11_1", vat: "R11_2", label: "Livr\u0103ri de bunuri, cota 9% (art. III din Legea nr. 141/2025)" },
  "12": { base: "R12_1", vat: "R12_2", label: "Achizi\u021Bii supuse m\u0103surilor de simplificare (taxare invers\u0103), din care:" },
  "12.1": { base: "R12_1_1", vat: "R12_1_2", label: "cota 21%" },
  "12.2": { base: "R12_2_1", vat: "R12_2_2", label: "cota 11%" },
  "13": { base: "R13_1", label: "Livr\u0103ri/prest\u0103ri supuse m\u0103surilor de simplificare (taxare invers\u0103)" },
  "14": { base: "R14_1", label: "Livr\u0103ri/prest\u0103ri scutite cu drept de deducere, altele dec\xE2t rd. 1-3" },
  "15": { base: "R15_1", label: "Livr\u0103ri/prest\u0103ri scutite f\u0103r\u0103 drept de deducere" },
  "16": { base: "R16_1", vat: "R16_2", label: "Regulariz\u0103ri tax\u0103 colectat\u0103" },
  "17": { base: "R64_1", vat: "R64_2", label: "V\xE2nz\u0103ri la distan\u021B\u0103 \u0219i servicii electronice c\u0103tre persoane neimpozabile din UE" },
  "18": { base: "R65_1", vat: "R65_2", label: "Regulariz\u0103ri privind v\xE2nz\u0103rile de la rd. 17" },
  "19": { base: "R17_1", vat: "R17_2", label: "TOTAL TAX\u0102 COLECTAT\u0102" },
  "20": { base: "R18_1", vat: "R18_2", label: "Achizi\u021Bii intracomunitare de bunuri (ca la rd. 5), din care:" },
  "20.1": { base: "R18_1_1", vat: "R18_1_2", label: "ca la rd. 5.1" },
  "21": { base: "R19_1", vat: "R19_2", label: "Regulariz\u0103ri (ca la rd. 6)" },
  "22": { base: "R20_1", vat: "R20_2", label: "Alte achizi\u021Bii cu taxare invers\u0103 (ca la rd. 7), din care:" },
  "22.1": { base: "R20_1_1", vat: "R20_1_2", label: "ca la rd. 7.1" },
  "23": { base: "R21_1", vat: "R21_2", label: "Regulariz\u0103ri (ca la rd. 8)" },
  "24": { base: "R22_1", vat: "R22_2", label: "Achizi\u021Bii de bunuri \u0219i servicii, cota 21%" },
  "25": { base: "R23_1", vat: "R23_2", label: "Achizi\u021Bii de bunuri \u0219i servicii, cota 11%" },
  "26": { base: "R25_1", vat: "R25_2", label: "Achizi\u021Bii supuse m\u0103surilor de simplificare (ca la rd. 12), din care:" },
  "26.1": { base: "R25_1_1", vat: "R25_1_2", label: "ca la rd. 12.1" },
  "26.2": { base: "R25_2_1", vat: "R25_2_2", label: "ca la rd. 12.2" },
  "27": { vat: "R43_2", label: "Compensa\u021Bia \xEEn cot\u0103 forfetar\u0103 pentru produse agricole" },
  "28": { vat: "R44_2", label: "Regulariz\u0103ri privind compensa\u021Bia \xEEn cot\u0103 forfetar\u0103" },
  "29": { base: "R26_1", label: "Achizi\u021Bii scutite de tax\u0103 sau neimpozabile, din care:" },
  "29.1": { base: "R26_1_1", label: "Achizi\u021Bii de servicii intracomunitare scutite" },
  "30": { base: "R27_1", vat: "R27_2", label: "TOTAL TAX\u0102 DEDUCTIBIL\u0102" },
  "31": { vat: "R28_2", label: "SUB-TOTAL TAX\u0102 DEDUS\u0102" },
  "32": { vat: "R29_2", label: "TVA restituit\u0103 cump\u0103r\u0103torilor str\u0103ini" },
  "33": { base: "R30_1", vat: "R30_2", label: "Regulariz\u0103ri tax\u0103 dedus\u0103" },
  "34": { vat: "R31_2", label: "Ajust\u0103ri conform pro-rata / ajust\u0103ri de tax\u0103" },
  "35": { vat: "R32_2", label: "TOTAL TAX\u0102 DEDUS\u0102" },
  "36": { vat: "R33_2", label: "Suma negativ\u0103 a TVA \xEEn perioada de raportare" },
  "37": { vat: "R34_2", label: "Taxa de plat\u0103 \xEEn perioada de raportare" },
  "38": { vat: "R35_2", label: "Soldul TVA de plat\u0103 din decontul precedent, neachitat" },
  "39": { vat: "R36_2", label: "Diferen\u021Be de TVA de plat\u0103 stabilite de organele fiscale" },
  "40": { vat: "R37_2", label: "TVA de plat\u0103 cumulat" },
  "41": { vat: "R38_2", label: "Soldul sumei negative din perioada precedent\u0103, nesolicitat la rambursare" },
  "42": { vat: "R39_2", label: "Diferen\u021Be negative de TVA stabilite de organele fiscale" },
  "43": { vat: "R40_2", label: "Suma negativ\u0103 a TVA cumulat\u0103" },
  "44": { vat: "R41_2", label: "Sold TVA de plat\u0103 la sf\xE2r\u0219itul perioadei" },
  "45": { vat: "R42_2", label: "Soldul sumei negative de TVA la sf\xE2r\u0219itul perioadei" }
};
var MIRROR = { "20": "5", "20.1": "5.1", "21": "6", "22": "7", "22.1": "7.1", "23": "8", "26": "12", "26.1": "12.1", "26.2": "12.2" };
var COLLECTED = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18"];
var DEDUCTIBLE = ["20", "21", "22", "23", "24", "25", "26", "27", "28"];
var SUMS = new Set(["19", "30", "35", "36", "37", "40", "43", "44", "45", ...Object.keys(MIRROR)]);
var ADJUSTABLE = Object.keys(ROWS).filter((r) => !SUMS.has(r));
var lei = (cents) => Math.sign(cents) * Math.round(Math.abs(cents) / 100) || 0;
function returnRows(o) {
  const cents = {};
  const add = (row, base, vat) => {
    const had = cents[row] ?? { base: 0, vat: 0 };
    cents[row] = { base: had.base + base, vat: had.vat + vat };
  };
  for (const p of o.parts) {
    if (p.row)
      add(p.row, p.base, p.vat);
    if (p.row === "16" && p.of === "12")
      add("33", p.base, p.vat);
  }
  const typed = {};
  for (const a of o.adjustments) {
    const had = typed[a.row] ?? { base: 0, vat: 0 };
    typed[a.row] = { base: had.base + a.base, vat: had.vat + a.vat };
  }
  const r = {};
  for (const row of Object.keys(ROWS)) {
    const c = cents[row] ?? { base: 0, vat: 0 };
    const t = typed[row] ?? { base: 0, vat: 0 };
    r[row] = { base: lei(c.base) + t.base, vat: lei(c.vat) + t.vat };
  }
  const at = (row) => r[row];
  for (const [row, of] of Object.entries(MIRROR))
    r[row] = { ...at(of) };
  const total = (rows) => rows.reduce((s, row) => ({ base: s.base + at(row).base, vat: s.vat + at(row).vat }), { base: 0, vat: 0 });
  const only = (vat) => ({ base: 0, vat });
  r["19"] = total(COLLECTED);
  r["30"] = total(DEDUCTIBLE);
  const typed31 = typed["31"]?.vat ?? 0;
  r["31"] = only(Math.round((at("30").vat + at("31").vat - typed31) * o.proRata / 100) + typed31);
  r["35"] = total(["31", "32", "33", "34"]);
  r["35"].base = 0;
  r["36"] = only(Math.max(at("35").vat - at("19").vat, 0));
  r["37"] = only(Math.max(at("19").vat - at("35").vat, 0));
  r["38"] = only(at("38").vat + o.unpaid);
  r["40"] = only(at("37").vat + at("38").vat + at("39").vat);
  r["41"] = only(at("41").vat + o.carried);
  r["43"] = only(at("36").vat + at("41").vat + at("42").vat);
  r["44"] = only(Math.max(at("40").vat - at("43").vat, 0));
  r["45"] = only(Math.max(at("43").vat - at("40").vat, 0));
  return r;
}
var CODE = { L: "301", T: "302", S: "303", A: "304" };
var two = (n) => String(n).padStart(2, "0");
var iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
function periodOf(kind, year, month) {
  const months = kind === "L" ? 1 : kind === "T" ? month % 3 === 0 ? 3 : month % 3 === 2 ? 2 : 0 : kind === "S" ? month % 6 === 0 ? 6 : 0 : month === 12 ? 12 : 0;
  return months ? { from: iso(year, month - months + 1, 1), to: iso(year, month + 1, 0) } : null;
}
function evidenceNumber(kind, year, month) {
  const due = iso(year, month + 1, 25);
  const head = `10${CODE[kind]}01${two(month)}${two(year % 100)}25${due.slice(5, 7)}${due.slice(2, 4)}0000`;
  return head + two([...head].reduce((s, d) => s + Number(d), 0) % 100);
}
var esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);
function returnXml(o) {
  const d = o.declarant;
  const yes = (v) => v ? "D" : "N";
  const amounts = [];
  for (const [row, names] of Object.entries(ROWS)) {
    const a = o.rows[row];
    const said = SUMS.has(row) && !(row in MIRROR);
    if (names.base && (said || a.base || a.vat))
      amounts.push([names.base, a.base]);
    if (names.vat && (said || a.base || a.vat))
      amounts.push([names.vat, a.vat]);
  }
  const waits = (w, k) => w.base || w.vat ? [[`valoare_${k}`, lei(w.base)], [`valoare_${k}1`, lei(w.recentBase)], [`tva_${k}`, lei(w.vat)], [`tva_${k}1`, lei(w.recentVat)]] : [];
  const attributes = [
    ["luna", o.month],
    ["an", o.year],
    ["depusReprezentant", 0],
    ["bifa_interne", 0],
    ["temei", 0],
    ["nume_declar", d.last_name.slice(0, 75)],
    ["prenume_declar", d.first_name.slice(0, 75)],
    ["functie_declar", d.role.slice(0, 50)],
    ["cui", d.cui],
    ["den", d.name.slice(0, 200)],
    ["adresa", d.address.slice(0, 1000)],
    ...d.phone ? [["telefon", d.phone.replace(/[^\d+]/g, "").slice(0, 15)]] : [],
    ...d.email ? [["mail", d.email.slice(0, 200)]] : [],
    ["banca", d.bank.replace(/[,#]/g, " ").slice(0, 50)],
    ["cont", d.iban.replace(/[\s,#]/g, "").slice(0, 50)],
    ["caen", d.caen],
    ["tip_decont", o.kind],
    ["pro_rata", o.proRata],
    ["bifa_cereale", yes(o.grain)],
    ["bifa_mob", yes(o.phones)],
    ["bifa_disp", yes(o.chips)],
    ["bifa_cons", yes(o.consoles)],
    ["solicit_ramb", yes(o.refund)],
    ["nr_evid", evidenceNumber(o.kind, o.year, o.month)],
    ["totalPlata_A", amounts.reduce((s, [, v]) => s + v, 0)],
    ...amounts,
    ...waits(o.sales, "a"),
    ...waits(o.purchases, "b")
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<declaratie300 xmlns="mfp:anaf:dgti:d300:declaratie:v12" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="mfp:anaf:dgti:d300:declaratie:v12 D300.xsd"
${attributes.map(([k, v]) => `  ${k}="${esc(v)}"`).join(`
`)}/>
`;
}

// engine/vat.ts
var text2 = (v) => String(v ?? "").trim();
var day3 = (v) => String(v ?? "").slice(0, 10);
var sumOf = (e, to) => e.lines.reduce((s, l) => s + (l.to === to ? l.amount : 0), 0);
var portion = (of, part, whole) => whole === 0 ? 0 : Math.round(of * part / whole);
var SOLD = { 21: "9", 11: "10" };
var soldAt = (rate, on) => SOLD[rate] ?? (rate === 9 && day3(on) >= "2025-08-01" ? "11" : "16");
var BOUGHT = { 21: "24", 11: "25" };
var rates = (breakdown) => (Array.isArray(breakdown) ? breakdown : []).map((b) => ({ rate: Number(b.rate ?? 0), base: toCents(b.base), vat: toCents(b.vat) }));
function inLei(of, rate, vat) {
  if (rate === 1 && of.reduce((s, r) => s + r.vat, 0) === vat)
    return of;
  const vats = share(vat, of.map((r) => [r, r.vat]));
  return vats.map(([r, v]) => ({ rate: r.rate, base: times(r.base, rate), vat: v }));
}
function untaxed(i, goods) {
  const country = (text2(i.client_country) || "RO").toUpperCase();
  const abroad = country !== "RO";
  const inEu = abroad && EU.has(country);
  const outside = inEu && !goods ? ["3", "3.1"] : ["3"];
  if (i.vat_regime === "reverse_charge")
    return { rows: abroad ? outside : ["13"] };
  if (i.vat_regime === "non_taxable")
    return abroad ? { rows: outside } : { rows: [], note: "exemption" };
  const why = text2(i.vat_exemption_reason).toLowerCase();
  if (/\b294\b/.test(why) && /alin\.?\s*\(?2\)?/.test(why)) {
    return { rows: [/lit\.?\s*[bc]\b/.test(why) ? "3" : "1"] };
  }
  if (/\b29[456]\b/.test(why))
    return { rows: ["14"] };
  if (/\b292\b/.test(why))
    return { rows: ["15"] };
  return { rows: [inEu && goods ? "1" : "15"], note: "exemption" };
}
var partOf = (e, date, row, base, vat) => ({
  key: e.key,
  date,
  number: e.number,
  partner: e.partner,
  row,
  base,
  vat
});
var noted = (note, e) => ({ note, key: e.key, date: e.date, number: e.number, partner: e.partner, amount: e.total });
function saleParts(s, rateAt) {
  const { invoice: i } = s;
  const out = { parts: [], notes: [], waiting: [] };
  if (i.vat_regime === "not_registered")
    return out;
  const entries = saleEntries(s, rateAt);
  const charged = i.vat_regime == null || i.vat_regime === "standard" || i.vat_regime === "vat_on_collection";
  const goods = s.lines.reduce((t, l) => t + (l.goods ? l.base : 0), 0) !== 0;
  const country = (text2(i.client_country) || "RO").toUpperCase();
  const issued = entries.find((e) => e.kind === "sale");
  const whole = issued ? inLei(rates(i.vat_breakdown), issued.rate, -sumOf(issued, "vat_collected") - sumOf(issued, "vat_pending")) : [];
  const vatWhole = whole.reduce((t, r) => t + r.vat, 0);
  const waiting = { side: "sales", date: day3(i.issue_date), moves: [] };
  for (const e of entries) {
    if (e.problem)
      out.notes.push(noted("no_rate", e));
    if (e.check === "advance")
      out.notes.push(noted("advance", e));
    if (e.check === "vat_timing")
      out.notes.push(noted("vat_timing", e));
    if (e.kind === "receipt") {
      const due = -sumOf(e, "vat_collected");
      if (due === 0)
        continue;
      for (const [r, vat] of share(due, whole.filter((x) => x.vat !== 0).map((x) => [x, x.vat]))) {
        out.parts.push(partOf(e, e.date, soldAt(r.rate, i.issue_date), portion(r.base, vat, r.vat), vat));
      }
      waiting.moves.push({ date: e.date, base: -portion(whole.reduce((t, r) => t + (r.vat ? r.base : 0), 0), due, vatWhole), vat: -due });
      continue;
    }
    const note = e.kind === "credit_note";
    const by = note ? s.noteRates.get(e.key.slice("credit_notes:".length)) ?? [] : whole;
    const collected = -sumOf(e, "vat_collected");
    const pending = -sumOf(e, "vat_pending");
    const delivered = day3(i.delivery_date);
    const date = !note && delivered && delivered < e.date ? delivered : e.date;
    if (!charged) {
      const { rows, note: look } = untaxed(i, goods);
      const base = -(sumOf(e, "sales_goods") + sumOf(e, "sales_services") + sumOf(e, "advances"));
      for (const row of rows)
        out.parts.push(partOf(e, date, row, base, 0));
      if (look && !note)
        out.notes.push(noted(look, e));
      continue;
    }
    if (!note && country !== "RO")
      out.notes.push(noted("foreign_client", e));
    const lei = note ? inLei(by, note ? e.rate : 1, collected + pending) : by;
    for (const r of lei) {
      if (r.rate === 0) {
        if (r.base !== 0) {
          out.parts.push(partOf(e, date, "15", r.base, 0));
          out.notes.push(noted("zero_rate", e));
        }
        continue;
      }
      const vat = portion(r.vat, collected, collected + pending);
      if (vat !== 0 || pending === 0 && r.base !== 0)
        out.parts.push(partOf(e, date, soldAt(r.rate, i.issue_date), portion(r.base, collected, collected + pending) || (pending === 0 ? r.base : 0), vat));
    }
    if (pending !== 0) {
      const taxed = lei.reduce((t, r) => t + (r.rate ? r.base : 0), 0);
      waiting.moves.push({ date: e.date, base: portion(taxed, pending, collected + pending), vat: pending });
    }
  }
  if (waiting.moves.length)
    out.waiting.push(waiting);
  return out;
}
function noteParts(n, by, rateAt) {
  const e = looseNote(n, rateAt);
  const parts = inLei(by, e.rate, -sumOf(e, "vat_collected")).filter((r) => r.base !== 0).map((r) => partOf(e, e.date, r.rate === 0 ? "15" : soldAt(r.rate, n.issue_date), r.base, r.vat));
  return { parts, notes: e.problem ? [noted("no_rate", e)] : [], waiting: [] };
}
function noteRates(lines, total) {
  const by = new Map;
  for (const l of lines)
    by.set(Number(l.tax_rate ?? 0), (by.get(Number(l.tax_rate ?? 0)) ?? 0) + toCents(Number(l.quantity ?? 1) * Number(l.unit_price ?? 0)));
  const bases = share(total.subtotal, [...by]);
  const vats = share(total.vat, [...by].map(([rate, base]) => [rate, base * rate]));
  return bases.map(([rate, base], k) => ({ rate, base: -base, vat: -(vats[k]?.[1] ?? 0) }));
}
var isGoods = (code) => /^(2|3|409[1-3]|60[1-46-8])/.test(code);
function purchaseParts(o, firm, rateAt, account) {
  const out = { parts: [], notes: [], waiting: [] };
  if (firm === "none")
    return out;
  const { invoice: i, bought = [{ base: 1, rate: 1, deduct: "full" }] } = o;
  const [e, ...paid] = purchaseEntries(o, firm, rateAt);
  if (e.problem) {
    out.notes.push(noted("no_rate", e));
    return out;
  }
  const country = (text2(i.supplier_country) || "RO").toUpperCase();
  const date = day3(i.vat_date) || e.date;
  const lost = e.lost ?? { vat: 0, self: 0 };
  const less = (of, on, vat) => {
    if (vat !== 0)
      out.parts.push(partOf(of, on, "31", 0, -vat));
  };
  const breakdown = Array.isArray(i.vat_breakdown) ? i.vat_breakdown : [];
  if (country !== "RO") {
    if (toCents(i.vat_total) !== 0)
      return out;
    const lei = times(toCents(i.total), e.rate);
    const known = breakdown.some((b) => b.category === "K") ? true : account ? isGoods(account.code) : null;
    const goods = known ?? false;
    const inEu = EU.has(country);
    if (known === null || !account?.chosen)
      out.notes.push(noted("goods_or_services", e));
    if (goods && !inEu) {
      out.notes.push(noted("import", e));
      return out;
    }
    const owed = -sumOf(e, "vat_collected") || byOwnRate(lei, bought).reduce((s, [rate, part]) => s + times(part, rate / 100), 0);
    if (sumOf(e, "vat_collected") === 0)
      out.notes.push(noted("not_in_books", e));
    for (const row of goods ? ["5", "5.1"] : inEu ? ["7", "7.1"] : ["7"])
      out.parts.push(partOf(e, date, row, lei, owed));
    less(e, date, lost.self);
    return out;
  }
  const own = sumOf(e, "vat_deductible") + sumOf(e, "vat_collected") + sumOf(e, "vat_pending") + lost.vat + lost.self;
  const by = inLei(rates(breakdown), e.rate, own);
  const waits = sumOf(e, "vat_pending") !== 0;
  const taxed = by.filter((r) => r.vat !== 0);
  breakdown.forEach((b, k) => {
    const r = by[k];
    if (r.vat !== 0) {
      if (!waits)
        out.parts.push(partOf(e, date, BOUGHT[r.rate] ?? "33", r.base, r.vat));
    } else if (b.category === "AE" || b.category === "K") {
      for (const [rate, part] of byOwnRate(r.base, bought)) {
        for (const row of ["12", rate === STANDARD_VAT ? "12.1" : "12.2"])
          out.parts.push(partOf(e, date, row, part, times(part, rate / 100)));
      }
      out.notes.push(noted("reverse_charge", e));
    } else if (r.base !== 0)
      out.parts.push(partOf(e, date, "29", r.base, 0));
  });
  less(e, date, lost.self + (waits ? 0 : lost.vat));
  if (!waits)
    return out;
  const taken = own - lost.vat;
  const waiting = { side: "purchases", date: e.date, moves: [{ date: e.date, base: taxed.reduce((t, r) => t + r.base, 0), vat: own }] };
  for (const p of paid) {
    const back = sumOf(p, "vat_deductible");
    if (back === 0)
      continue;
    const due = portion(own, back, taken);
    less(p, p.date, due - back);
    for (const [r, vat] of share(due, taxed.map((x) => [x, x.vat]))) {
      out.parts.push(partOf(p, p.date, BOUGHT[r.rate] ?? "33", portion(r.base, vat, r.vat), vat));
    }
    waiting.moves.push({ date: p.date, base: -portion(taxed.reduce((t, r) => t + r.base, 0), due, own), vat: -due });
  }
  out.waiting.push(waiting);
  return out;
}
var CORRECTED = {
  "1": "2",
  "3.1": "4",
  "5": "6",
  "5.1": null,
  "7.1": "8",
  "9": "16",
  "10": "16",
  "11": "16",
  "12": "16",
  "12.1": null,
  "24": "33",
  "25": "33",
  "31": "33"
};
function corrections(now, declared) {
  const left = new Map;
  const add = (p, sign) => {
    const of = p.of ?? p.row;
    const id = `${p.key}|${of}`;
    const had = left.get(id);
    left.set(id, { ...had ?? { ...p, row: of }, base: (had?.base ?? 0) + sign * p.base, vat: (had?.vat ?? 0) + sign * p.vat });
  };
  for (const p of declared)
    add(p, -1);
  for (const p of now)
    add(p, 1);
  const changed = [...left.values()].filter((p) => p.base !== 0 || p.vat !== 0);
  const out = [];
  for (const p of changed) {
    const { row: of, of: _, ...rest } = p;
    const twin = of === "3" ? "3.1" : of === "7" ? "7.1" : null;
    if (twin && changed.some((q) => q.key === p.key && q.row === twin)) {
      out.push({ ...rest, of, row: "" });
      continue;
    }
    out.push({ ...rest, of, row: of in CORRECTED ? CORRECTED[of] ?? "" : of });
  }
  return out;
}

// engine/returns.ts
var REPORTS = "tax_reports";
var ADJUSTMENTS = "tax_report_adjustments";
var NOTES = "tax_report_notes";
var DETAILS = "tax_details";
var FILED = ["submitted", "accepted"];
var MAX_NOTES = 150;
var REFUND_OVER = 5000;
var ROUNDING = 5;
var KINDS = { monthly: "L", quarterly: "T", semiannual: "S", annual: "A" };
var n = (v) => Number(v ?? 0);
var text3 = (v) => String(v ?? "").trim();
var first = async (host, collection) => (await host.collections.list(collection, { sort: "created_at", order: "asc", limit: 1, count: "none" })).records[0];
async function company(host) {
  const c = await installed(first(host, "company_profile"));
  if (!c)
    throw new ActionRefusal(409, "company_missing", "Fill in the company details in Invoicing first: the return names the firm.");
  if (c.vat_payer === false)
    throw new ActionRefusal(409, "not_vat_registered", "The company details say that the firm is not registered for VAT, so it files no D300.");
  return c;
}
var by = (rows, key) => {
  const m = new Map;
  for (const r of rows) {
    const k = text3(r[key]);
    const list = m.get(k);
    if (list)
      list.push(r);
    else
      m.set(k, [r]);
  }
  return m;
};
async function among(host, collection, field, ids) {
  const out = [];
  for (let i = 0;i < ids.length; i += 100)
    out.push(...await all(host, collection, { [field]: { in: ids.slice(i, i + 100) } }));
  return out;
}
async function everyPart(host) {
  const run = { host, rates: new Map, calls: 0 };
  const out = { parts: [], notes: [], waiting: [] };
  const take = (p) => {
    for (const x of p.parts)
      out.parts.push(x);
    out.notes.push(...p.notes);
    out.waiting.push(...p.waiting);
  };
  const invoices = await installed(all(host, "invoices", { status: { neq: "draft" }, doc_type: { in: ["invoice", "proforma"] } })) ?? [];
  const received = by(await installed(all(host, "invoice_payments", {})) ?? [], "invoice_id");
  const creditNotes = await installed(all(host, "credit_notes", { status: { in: ["issued", "partially_applied", "applied"] } })) ?? [];
  const notesOf = by(creditNotes, "original_invoice_id");
  const noteLines = by(await among(host, "credit_note_lines", "credit_note_id", creditNotes.map((c) => text3(c.id))), "credit_note_id");
  const ratesOf = (c) => noteRates(noteLines.get(text3(c.id)) ?? [], { subtotal: toCents(c.subtotal), vat: toCents(c.tax_amount) });
  const untaxed = invoices.filter((i) => ["reverse_charge", "exempt", "non_taxable"].includes(text3(i.vat_regime)));
  const lines = by(await among(host, "invoice_lines", "invoice_id", untaxed.map((i) => text3(i.id))), "invoice_id");
  const named = [...new Set([...lines.values()].flat().map((l) => text3(l.product_id)).filter(Boolean))];
  const goods = new Set((await installed(among(host, "products", "id", named)) ?? []).filter((p) => p.kind === "product").map((p) => text3(p.id)));
  for (const invoice of invoices) {
    const id = text3(invoice.id);
    const payments = received.get(id) ?? [];
    const notes = notesOf.get(id) ?? [];
    const rateAt = await ratesFor(run, text3(invoice.currency) || "RON", payments.filter((p) => p.payment_method !== "credit_note").map((p) => day(p.payment_date)));
    take(saleParts({
      invoice,
      lines: (lines.get(id) ?? []).map((l) => ({ base: n(l.quantity) * n(l.unit_price), goods: goods.has(text3(l.product_id)), advance: Boolean(l.advance) })),
      notes,
      payments,
      noteRates: new Map(notes.map((c) => [text3(c.id), ratesOf(c)]))
    }, rateAt));
  }
  for (const c of notesOf.get("") ?? [])
    take(noteParts(c, ratesOf(c), await ratesFor(run, text3(c.currency) || "RON", [day(c.issue_date)])));
  const byHand = await all(host, "journal_lines", { vat_kind: { in: Object.keys(VAT_KINDS) } });
  const entries = new Map((await among(host, "journal_entries", "id", [...new Set(byHand.map((l) => text3(l.entry_id)))])).map((e) => [text3(e.id), e]));
  for (const l of byHand) {
    const e = entries.get(text3(l.entry_id));
    const kind = VAT_KINDS[text3(l.vat_kind)];
    if (!kind || !e || e.status === "draft")
      continue;
    const net = toCents(l.debit) - toCents(l.credit);
    const vat = kind.on === "4427" ? -net : net;
    out.parts.push({ key: `journal_lines:${l.id}`, date: day(e.date), number: text3(e.reference), partner: text3(l.partner) || text3(e.description).slice(0, 120), row: kind.row, base: Math.sign(vat) * toCents(l.vat_base), vat });
  }
  const bought = await installed(all(host, "purchase_invoices", { status: { in: ["approved", "partially_paid", "paid"] } })) ?? [];
  const paid = by(await installed(all(host, "purchase_payments", {})) ?? [], "invoice_id");
  const posted = new Map((await all(host, "posted_documents", { kind: "purchase" })).map((p) => [text3(p.key), p]));
  const codes = new Map((await all(host, "accounts", {})).map((a) => [text3(a.id), text3(a.code)]));
  const splits = by(await all(host, "purchase_parts", {}), "document_id");
  const c = await company(host);
  const now = c.vat_on_collection ? "cash" : "normal";
  for (const invoice of bought) {
    const payments = paid.get(text3(invoice.id)) ?? [];
    const p = posted.get(`purchase_invoices:${invoice.id}`);
    const code = codes.get(text3(p?.account_id));
    const rateAt = await ratesFor(run, text3(invoice.currency) || "RON", [day(invoice.issue_date), ...payments.map((x) => day(x.payment_date))]);
    take(purchaseParts({ invoice, payments, bought: boughtOf(p, splits.get(text3(p?.id)) ?? [], codes) }, p?.firm_vat ?? now, rateAt, code ? { code, chosen: p?.to_check !== "account" } : null));
  }
  return out;
}
var NAMELESS = { key: "", date: "", number: "", partner: "" };
async function booked(host, from, to) {
  const s = await first(host, "posting_settings");
  if (!s?.post_from || day(s.post_from) > from)
    return null;
  const codes = new Map((await all(host, "accounts", {})).map((a) => [text3(a.id), text3(a.code)]));
  const lines = await bookedLines(host, { from, to });
  const closing = new Set(lines.filter((l) => /^442[34]/.test(codes.get(text3(l.account_id)) ?? "")).map((l) => l.entry_id));
  const sum = (code) => lines.filter((l) => !closing.has(l.entry_id) && codes.get(text3(l.account_id))?.startsWith(code)).reduce((s, l) => s + toCents(l.debit) - toCents(l.credit), 0);
  return { collected: -sum("4427"), deductible: sum("4426") };
}
var filedReturns = async (host) => (await all(host, REPORTS, { type: "D300", status: { in: FILED } })).sort((a, b) => day(a.period_from).localeCompare(day(b.period_from)));
var months = (date, back) => {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back + 1, 1)).toISOString().slice(0, 10);
};
async function compute(host, report) {
  const id = text3(report.id);
  const from = day(report.period_from);
  const to = day(report.period_to);
  const inside = (date) => date >= from && date <= to;
  const [every, filed, details, books] = [await everyPart(host), await filedReturns(host), await first(host, DETAILS), await booked(host, from, to)];
  const covered = (date) => filed.some((f) => date >= day(f.period_from) && date <= day(f.period_to));
  const declared = filed.flatMap((f) => Array.isArray(f.documents) ? f.documents : []);
  const late = filed.length ? corrections(every.parts.filter((p) => covered(p.date)), declared) : [];
  const parts = [...every.parts.filter((p) => inside(p.date)), ...late];
  const notes = every.notes.filter((x) => inside(x.date));
  for (const p of late.filter((x) => x.row))
    notes.push({ ...p, note: "late", amount: p.vat || p.base });
  const before = filed.filter((f) => day(f.period_to) < from).at(-1);
  if (before && new Date(Date.parse(`${day(before.period_to)}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) !== from) {
    notes.unshift({ ...NAMELESS, note: "previous_missing", date: day(before.period_to), amount: 0 });
  }
  if (before && n(before.to_pay) > 0 && report.unpaid_vat == null)
    notes.unshift({ ...NAMELESS, note: "previous_balance", amount: toCents(before.to_pay) });
  const adjustments = (await all(host, ADJUSTMENTS, { report_id: id })).map((a) => ({ row: text3(a.row), base: n(a.base), vat: n(a.vat) }));
  const proRata = report.pro_rata == null ? n(details?.pro_rata ?? 100) : n(report.pro_rata);
  const rows = returnRows({
    parts,
    adjustments,
    proRata,
    unpaid: Math.round(n(report.unpaid_vat)),
    carried: Math.round(report.carried_vat == null ? before && before.refund !== true ? n(before.to_recover) : 0 : n(report.carried_vat))
  });
  const at = (row) => rows[row];
  if (books) {
    const lost = money(parts.reduce((s, p) => s + (p.row === "31" ? p.vat : 0), 0));
    const off = Math.max(Math.abs(money(books.collected) - at("19").vat), Math.abs(money(books.deductible) - at("30").vat - lost));
    if (off > ROUNDING)
      notes.unshift({ ...NAMELESS, note: "books_differ", amount: toCents(off) });
  }
  const recent = months(to, 6);
  const waits = (side) => {
    const w = { base: 0, vat: 0, recentBase: 0, recentVat: 0 };
    for (const x of every.waiting.filter((y) => y.side === side)) {
      for (const m of x.moves.filter((y) => y.date <= to)) {
        w.base += m.base;
        w.vat += m.vat;
        if (x.date >= recent) {
          w.recentBase += m.base;
          w.recentVat += m.vat;
        }
      }
    }
    return w;
  };
  for (const old of await all(host, NOTES, { report_id: id }))
    await host.collections.delete(NOTES, text3(old.id));
  for (const x of notes.slice(0, MAX_NOTES)) {
    await host.collections.insert(NOTES, {
      report_id: id,
      note: x.note,
      document_date: x.date || null,
      document_number: x.number || null,
      partner: x.partner || null,
      amount: x.amount ? money(x.amount) : null
    });
  }
  const saved = Object.entries(rows).filter(([row, a]) => a.base || a.vat || ["19", "30", "35", "44", "45"].includes(row)).sort(([a], [b]) => Number(a) - Number(b)).map(([row, a]) => ({ row, label: ROWS[row]?.label ?? "", ...a }));
  return host.collections.update(REPORTS, id, {
    status: "draft",
    pro_rata: proRata,
    refund: report.refund === true && at("45").vat > REFUND_OVER,
    collected: at("19").vat,
    deducted: at("35").vat,
    to_pay: at("44").vat,
    to_recover: at("45").vat,
    books_collected: books ? money(books.collected) : null,
    books_deductible: books ? money(books.deductible) : null,
    notes_count: notes.length,
    rows: saved,
    documents: parts,
    waiting: { sales: waits("sales"), purchases: waits("purchases") },
    xml_content: null,
    file_name: null
  }, { expect: { status: ["draft"] } });
}
async function draft(host, id) {
  const r = await load(host, REPORTS, id, "return");
  if (r.type !== "D300")
    throw new ActionRefusal(409, "not_a_d300", "This is not a VAT return.");
  if (r.status !== "draft")
    throw new ActionRefusal(409, "return_filed", "A return that was filed stays as it is; correct it in the next one.");
  return r;
}
var generateD300 = async (input, host) => {
  const d = input;
  await company(host);
  const kind = d.kind || text3((await first(host, DETAILS))?.return_kind) || "monthly";
  const code = KINDS[kind];
  const period = periodOf(code, d.year, d.month);
  if (!period)
    throw new ActionRefusal(400, "bad_period", "A quarterly return is for months 3, 6, 9 and 12 (or 2, 5, 8 and 11 after an intra-Community purchase), a half-yearly one for 6 and 12, a yearly one for 12.");
  if (period.from < "2026-01-01")
    throw new ActionRefusal(409, "older_form", "The form in use since January 2026 is the one made here; an earlier period has another.");
  if (period.from > todayIn(host.timezone))
    throw new ActionRefusal(400, "future_period", "This period has not begun.");
  const same = (await all(host, REPORTS, { type: "D300", status: { in: ["draft", ...FILED] } })).filter((r) => day(r.period_from) <= period.to && day(r.period_to) >= period.from);
  if (same.some((r) => FILED.includes(text3(r.status))))
    throw new ActionRefusal(409, "already_filed", "A return that covers this period was filed; what changed since goes into the next one.");
  const begun = same.find((r) => day(r.period_from) === period.from && day(r.period_to) === period.to);
  const report = begun ?? await host.collections.insert(REPORTS, { type: "D300", kind, period_from: period.from, period_to: period.to });
  return compute(host, report);
};
var recalculateD300 = async (input, host) => compute(host, await draft(host, input.id));
var setD300Options = async (input, host) => {
  const { id, ...options } = input;
  await draft(host, id);
  const given = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const done = await compute(host, await host.collections.update(REPORTS, id, given, { expect: { status: ["draft"] } }));
  if (options.refund === true && done.refund !== true)
    throw new ActionRefusal(409, "refund_too_small", `A refund is asked for over ${REFUND_OVER} lei (row 45).`);
  return done;
};
var adjustD300 = async (input, host) => {
  const d = input;
  const report = await draft(host, d.id);
  const row = ROWS[d.row];
  if (!d.base && !d.vat)
    throw new ActionRefusal(400, "nothing_to_add", "Give the base, the VAT, or both.");
  if (d.base && !row.base || d.vat && !row.vat)
    throw new ActionRefusal(400, "no_such_column", `Row ${d.row} has only ${row.base ? "a base" : "VAT"}.`);
  await host.collections.insert(ADJUSTMENTS, { report_id: d.id, row: d.row, base: d.base ?? 0, vat: d.vat ?? 0, reason: d.reason });
  return compute(host, report);
};
var removeAdjustment = async (input, host) => {
  const { id } = input;
  const a = await load(host, ADJUSTMENTS, id, "adjustment");
  const report = await draft(host, text3(a.report_id));
  await host.collections.delete(ADJUSTMENTS, id);
  return compute(host, report);
};
var d300Rows = async (input, host) => {
  const r = await load(host, REPORTS, input.id, "return");
  return { rows: Array.isArray(r.rows) ? r.rows : [] };
};
var d300Documents = async (input, host) => {
  const r = await load(host, REPORTS, input.id, "return");
  const parts = (Array.isArray(r.documents) ? r.documents : []).filter((p) => p.row);
  return {
    rows: parts.sort((a, b) => Number(a.row) - Number(b.row) || a.date.localeCompare(b.date) || a.number.localeCompare(b.number)).map((p) => ({ row: `${p.row}. ${ROWS[p.row]?.label ?? ""}`, document_date: p.date, document_number: p.number, partner: p.partner, base: money(p.base), vat: money(p.vat) }))
  };
};
var downloadD300 = async (input, host) => {
  const { id } = input;
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const report = await load(host, REPORTS, id, "return");
  let xml = report.xml_content;
  if (report.status === "draft") {
    const c = await company(host);
    const t = await first(host, DETAILS);
    const cui = text3(c.tax_id).replace(/^RO/i, "").replace(/\s/g, "");
    const address = [c.address, c.city, c.county].map(text3).filter(Boolean).join(", ");
    const needs = [
      ["the tax code", cui, /^[1-9]\d{1,9}$/],
      ["the address", address, /./],
      ["the bank", text3(c.bank), /./],
      ["the account (IBAN)", text3(c.iban), /./],
      ["the declarant's last name", text3(t?.last_name), /./],
      ["the declarant's first name", text3(t?.first_name), /./],
      ["the declarant's role", text3(t?.role), /./],
      ["the CAEN code of the main activity (four digits)", text3(t?.caen), /^\d{4}$/]
    ];
    const missing = needs.filter(([, v, ok]) => !ok.test(String(v))).map(([what]) => what);
    if (missing.length)
      throw new ActionRefusal(409, "details_missing", `The return still needs ${missing.join(", ")}: fill in the company details in Invoicing and the details for returns here.`);
    const to = day(report.period_to);
    const rows = Object.fromEntries(Object.keys(ROWS).map((row) => [row, { base: 0, vat: 0 }]));
    for (const l of report.rows ?? [])
      rows[l.row] = { base: n(l.base), vat: n(l.vat) };
    const waiting = report.waiting;
    xml = returnXml({
      kind: KINDS[text3(report.kind)],
      year: Number(to.slice(0, 4)),
      month: Number(to.slice(5, 7)),
      declarant: {
        last_name: text3(t?.last_name),
        first_name: text3(t?.first_name),
        role: text3(t?.role),
        cui,
        name: text3(c.legal_name) || text3(c.name),
        address,
        phone: text3(c.phone) || undefined,
        email: text3(c.email) || undefined,
        bank: text3(c.bank),
        iban: text3(c.iban),
        caen: text3(t?.caen)
      },
      rows,
      proRata: n(report.pro_rata ?? 100),
      refund: report.refund === true,
      grain: report.grain === true,
      phones: report.phones === true,
      chips: report.chips === true,
      consoles: report.consoles === true,
      ...waiting
    });
    await host.collections.update(REPORTS, id, { xml_content: xml, file_name: `D300_${cui}_${to.slice(0, 7)}.xml` }, { expect: { status: ["draft"] } });
  }
  if (typeof xml !== "string")
    throw new ActionRefusal(404, "no_file", "This return has no file.");
  const stored = await host.files.put(new TextEncoder().encode(xml), { contentType: "application/xml" });
  return { file: stored.id };
};
var recordD300Filing = async (input, host) => {
  const { id, anaf_ref } = input;
  const r = await draft(host, id);
  if (!r.xml_content)
    throw new ActionRefusal(409, "not_downloaded", "Download the file first: what is recorded as filed is that file.");
  return host.collections.update(REPORTS, id, { status: "submitted", submitted_at: new Date().toISOString(), anaf_ref: anaf_ref || null }, { expect: { status: ["draft"] } });
};
var recordD300Answer = async (input, host) => {
  const { id, answer, anaf_ref } = input;
  const r = await load(host, REPORTS, id, "return");
  if (r.status !== "submitted")
    throw new ActionRefusal(409, "return_not_filed", "Only a filed return has an answer.");
  return host.collections.update(REPORTS, id, { status: answer, ...anaf_ref ? { anaf_ref } : {} }, { expect: { status: ["submitted"] } });
};
var deleteD300 = async (input, host) => {
  const { id } = input;
  await draft(host, id);
  await host.collections.delete(REPORTS, id);
  return { id };
};
var returnActions = {
  generateD300,
  recalculateD300,
  setD300Options,
  adjustD300,
  removeAdjustment,
  d300Rows,
  d300Documents,
  downloadD300,
  recordD300Filing,
  recordD300Answer,
  deleteD300
};

// engine/index.ts
var extension = {
  actions: { ...accountingActions, ...documentActions, ...returnActions, ...bnrActions }
};
var engine_default = extension;
export {
  engine_default as default
};
