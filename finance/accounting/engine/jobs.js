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

// engine/entries.ts
var PURPOSES = {
  customers: ["4111", "Clienți", "asset"],
  advances: ["419", "Clienți - creditori", "liability"],
  sales_goods: ["707", "Venituri din vânzarea mărfurilor", "revenue"],
  sales_services: ["704", "Venituri din servicii prestate", "revenue"],
  suppliers: ["401", "Furnizori", "liability"],
  stock: ["371", "Mărfuri", "asset"],
  cost_of_goods: ["607", "Cheltuieli privind mărfurile", "expense"],
  purchases: ["628", "Alte cheltuieli cu serviciile executate de terți", "expense"],
  vat_collected: ["4427", "TVA colectată", "liability"],
  vat_deductible: ["4426", "TVA deductibilă", "asset"],
  vat_pending: ["4428", "TVA neexigibilă", "liability"],
  bank: ["5121", "Conturi la bănci în lei", "asset"],
  bank_currency: ["5124", "Conturi la bănci în valută", "asset"],
  cash: ["5311", "Casa în lei", "asset"],
  cash_currency: ["5314", "Casa în valută", "asset"],
  card: ["5125", "Sume în curs de decontare", "asset"],
  cheques: ["5112", "Cecuri de încasat", "asset"],
  clearing: ["473", "Decontări din operațiuni în curs de clarificare", "asset"],
  rate_loss: ["6651", "Diferențe nefavorabile de curs valutar", "expense"],
  rate_gain: ["7651", "Diferențe favorabile de curs valutar", "revenue"],
  rounding_loss: ["6588", "Alte cheltuieli de exploatare", "expense"],
  rounding_gain: ["7588", "Alte venituri din exploatare", "revenue"]
};
var STANDARD_VAT = 21;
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
    description: `Notă de credit ${text(n.number)}, ${text(n.client_name)}`,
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
function saleEntries({ invoice: i, lines, notes, payments }, rateAt) {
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
  const goods = lines.reduce((s, l) => s + (l.goods ? l.base : 0), 0);
  const services = lines.reduce((s, l) => s + (l.goods ? 0 : l.base), 0);
  const parts = [["sales_goods", goods], ["sales_services", services]];
  const kept = parts.filter(([, w]) => w !== 0);
  const revenue = kept.length && goods + services !== 0 ? kept : [["sales_services", 1]];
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
        ...share(lei - vat, revenue).map(([p, amount]) => ({ to: p, amount: -amount })),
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
  for (const { n, p } of moves) {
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
      description: `Încasare factura ${number}, ${partner}`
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
  return out;
}
function purchaseEntries({ invoice: i, payments }, firm, rateAt) {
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
  const waits = vat !== 0 && (firm === "cash" || Boolean(i.vat_on_collection));
  const breakdown = Array.isArray(i.vat_breakdown) ? i.vat_breakdown : [];
  const reversed = breakdown.filter((b) => b.category === "AE" || b.category === "K").reduce((s, b) => s + toCents(b.base), 0);
  const fromEu = country !== "RO" && EU.has(country) && stated === 0 ? total : 0;
  const self = firm === "none" ? 0 : times(Math.round((reversed || fromEu) * STANDARD_VAT / 100), r);
  const check = self ? "reverse_charge" : country !== "RO" || reversed ? "foreign_vat" : prepaid !== 0 || !small ? "amounts" : undefined;
  const base = { currency, number, partner };
  const credit = i.doc_type === "credit_note";
  const named = `${credit ? "notă de credit" : "factură"} furnizor ${number}, ${partner}`;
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
        { to: "purchases", amount: totalLei - vat },
        { to: waits ? "vat_pending" : "vat_deductible", amount: vat },
        { to: "vat_deductible", amount: self },
        { to: "vat_collected", amount: -self },
        { to: owedLei > totalLei ? "rounding_loss" : "rounding_gain", amount: owedLei - totalLei },
        { to: "suppliers", amount: -owedLei, ...currency === "RON" ? {} : { foreign: owed } }
      ]),
      ...check ? { check } : {},
      ...rate ? {} : { problem: noRate(currency, date) }
    }
  ];
  const balance = new Balance(payable, times(payable, r), waits ? vat : 0, r);
  for (const p of [...payments].sort(byDate("payment_date"))) {
    const amount = toCents(p.amount);
    const paidOn = day2(p.payment_date);
    const today = currency === "RON" ? 1 : rateAt(currency, paidOn);
    out.push({
      ...base,
      key: `purchase_payments:${p.id}`,
      kind: "payment",
      date: paidOn,
      total: amount,
      rate: today ?? 1,
      description: `Plată ${named}`,
      lines: settlement({
        way: "out",
        amount,
        currency,
        rate: today,
        closed: balance.settle(amount),
        money: moneyIn(p.payment_method, PAID, currency),
        partner: "suppliers"
      }),
      ...rate && today ? {} : { problem: noRate(currency, rate ? paidOn : date) }
    });
  }
  return out;
}
var COSTED = ["out", "return", "adjustment"];
function goodsEntry(date, moves, costOf, nameOf) {
  let cost = 0;
  const missing = new Set;
  for (const m of moves) {
    const unit = m.unit_cost == null ? costOf(String(m.product_id)) : Number(m.unit_cost);
    if (unit === null)
      missing.add(nameOf(String(m.product_id)));
    else
      cost += (m.type === "out" ? 1 : -1) * Number(m.quantity) * unit;
  }
  const amount = toCents(cost);
  return {
    key: `stock_movements:${date}`,
    kind: "cost_of_goods",
    date,
    number: "",
    partner: "",
    total: amount,
    currency: "RON",
    rate: 1,
    description: `Descărcare de gestiune ${date}`,
    lines: amount === 0 ? [] : [{ to: "cost_of_goods", amount }, { to: "stock", amount: -amount }],
    ...missing.size ? { problem: `Fill in the cost price, in Inventory, of: ${[...missing].sort().join(", ")}.`.slice(0, 500) } : {}
  };
}

// engine/documents.ts
var DOCS = "posted_documents";
var SETTINGS = "posting_settings";
var ACCOUNTS = "posting_accounts";
var SUPPLIERS = "supplier_accounts";
var MOVES = "stock_movements";
var RUN_CALLS2 = 700;
var RUN_MS = 35000;
var RATE_DAYS = 7;
var records = (res) => res.records ?? [];
async function settings(host) {
  return records(await host.collections.list(SETTINGS, { limit: 1, count: "none" }))[0];
}
var shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
async function installed(read) {
  try {
    return await read;
  } catch (err) {
    if (err.status === 404)
      return null;
    throw err;
  }
}
var spent = (run) => run.calls >= RUN_CALLS2 || Date.now() > run.until;
async function firmVat(run) {
  if (run.firm === undefined) {
    const found = await installed(run.host.collections.list("company_profile", { sort: "created_at", order: "asc", limit: 1, count: "none" }));
    const c = found && records(found)[0];
    run.firm = !c ? null : c.vat_payer === false ? "none" : c.vat_on_collection ? "cash" : "normal";
    run.calls++;
  }
  return run.firm;
}
async function ratesFor(run, currency, dates) {
  const newest = async (from, to, date) => {
    const filter = { from_currency: from, to_currency: to, date: { lte: date } };
    const r = records(await run.host.collections.list("exchange_rates", { filter, limit: 1, sort: "date", order: "desc", count: "none" }))[0];
    run.calls++;
    return r && Number(r.rate) > 0 && day(r.date) >= shift(date, -RATE_DAYS) ? { rate: Number(r.rate), date: day(r.date) } : null;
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
var currencyOf = (r) => String(r.currency ?? "RON");
function ledger(run, e, purchases) {
  return e.lines.map((l) => {
    const account = l.to === "purchases" && purchases || run.accounts.get(l.to);
    if (!account)
      throw new ActionRefusal(409, "account_not_chosen", `Choose the account for "${l.to}" (${PURPOSES[l.to][0]}) in Accounts for documents.`);
    return {
      account_id: account,
      debit: money(Math.max(l.amount, 0)),
      credit: money(Math.max(-l.amount, 0)),
      ...l.foreign ? { currency: e.currency, exchange_rate: e.rate, amount_foreign: money(Math.abs(l.foreign)) } : {}
    };
  });
}
async function takeBackPosted(run, entryId, cancelled) {
  const e = await run.host.collections.read(E, String(entryId));
  run.calls++;
  if (!e || e.status !== "posted")
    return;
  const own = day(e.date);
  let on = cancelled && run.today > own ? run.today : own;
  if (on === own) {
    await openYear(run.host, own).catch((err) => {
      if (!(err instanceof ActionRefusal))
        throw err;
      on = run.today;
    });
  }
  await takeBack(run.host, e, on);
  run.calls += 10;
}
async function settle(run, root) {
  const { host } = run;
  const rows = await all(host, DOCS, { root: root.key });
  run.calls++;
  const known = new Map(rows.map((r) => [String(r.key), r]));
  const supplier = root.doc.supplier_id ? String(root.doc.supplier_id) : null;
  let problems = false;
  for (const e of root.entries) {
    const row = known.get(e.key);
    if (e.lines.length === 0 && !e.problem || e.date < run.from && !row?.entry_id)
      continue;
    known.delete(e.key);
    const fingerprint = JSON.stringify([e.date, e.number, e.currency, e.rate, e.lines]);
    const head = {
      key: e.key,
      root: root.key,
      kind: e.kind,
      document_date: e.date,
      document_number: e.number,
      partner: e.partner,
      amount: money(e.total),
      currency: e.currency,
      ...e.kind === "purchase" ? { supplier_id: supplier, firm_vat: root.firm } : {}
    };
    const save = async (data) => {
      run.calls++;
      return row ? host.collections.update(DOCS, String(row.id), data) : host.collections.insert(DOCS, { ...head, ...data });
    };
    if (row?.entry_id && row.fingerprint === fingerprint && !e.problem) {
      if (row.status !== "posted")
        await save({ status: "posted", problem: null });
      continue;
    }
    try {
      if (e.problem)
        throw new ActionRefusal(409, "no_rate", e.problem);
      let chosen = row?.account_id ?? null;
      let guessed = false;
      if (e.kind === "purchase" && !chosen) {
        const rule = supplier && records(await host.collections.list(SUPPLIERS, { filter: { supplier_id: supplier }, limit: 1, count: "none" }))[0];
        run.calls++;
        if (rule)
          chosen = String(rule.account_id);
        else
          guessed = true;
      }
      const lines = ledger(run, e, chosen);
      balanced(lines);
      const fy = await openYear(host, e.date);
      run.calls++;
      if (row?.entry_id)
        await takeBackPosted(run, row.entry_id, false);
      const entry = await post(run, e, lines, fy);
      await save({
        ...head,
        status: "posted",
        problem: null,
        entry_id: entry,
        fingerprint,
        to_check: e.check ?? (guessed ? "account" : null),
        ...e.kind === "purchase" ? { account_id: chosen ?? run.accounts.get("purchases") } : {}
      });
    } catch (err) {
      if (!(err instanceof ActionRefusal))
        throw err;
      problems = true;
      if (row?.status !== "problem" || row.problem !== err.message)
        await save({ status: "problem", problem: err.message, ...row ? {} : { fingerprint: null } });
    }
  }
  for (const [key, row] of known) {
    if (row.status === "not_posted")
      continue;
    try {
      if (row.entry_id)
        await takeBackPosted(run, row.entry_id, key === root.key && root.doc.status === "cancelled");
    } catch (err) {
      if (!(err instanceof ActionRefusal))
        throw err;
      problems = true;
      if (row.problem !== err.message)
        await host.collections.update(DOCS, String(row.id), { status: "problem", problem: err.message });
      continue;
    }
    if (key === root.key)
      await host.collections.update(DOCS, String(row.id), { status: "not_posted", entry_id: null, fingerprint: null, problem: null, to_check: null });
    else
      await host.collections.delete(DOCS, String(row.id));
    run.calls++;
  }
  const marks = new Map([[root.key, root.seen], ...root.notes ?? []]);
  for (const row of await all(host, DOCS, { root: root.key })) {
    const seen = problems ? null : marks.get(String(row.key));
    marks.delete(String(row.key));
    if (seen === undefined || (row.seen ?? null) === seen)
      continue;
    await host.collections.update(DOCS, String(row.id), { seen });
    run.calls++;
  }
  run.calls++;
  if (!marks.has(root.key))
    return;
  const { doc } = root;
  await host.collections.insert(DOCS, {
    key: root.key,
    root: root.key,
    kind: root.key.startsWith("purchase") ? "purchase" : root.key.startsWith("credit") ? "credit_note" : "sale",
    document_date: day(doc.issue_date),
    document_number: doc.number ?? null,
    partner: doc.client_name ?? doc.supplier_name ?? null,
    amount: Number(doc.total ?? 0),
    currency: currencyOf(doc),
    status: "not_posted",
    seen: problems ? null : root.seen
  });
  run.calls++;
}
async function post(run, e, lines, fy) {
  const { host } = run;
  const entry = await host.collections.insert(E, { date: e.date, description: e.description.slice(0, 2000), reference: e.number || null, fiscal_year_id: fy });
  const id = String(entry.id);
  await writeLines(host, id, lines);
  await host.collections.update(E, id, { status: "posted" }, { expect: { status: ["draft"] } });
  run.calls += 2 + lines.length;
  return id;
}
async function document(run, collection, id) {
  if (collection === MOVES)
    return goodsDay(run, id, (await goodsSince(run, id, id)).days.get(id) ?? []);
  const { host } = run;
  const c = host.collections;
  const doc = await c.read(collection, id);
  run.calls++;
  if (!doc)
    return;
  const seen = `${doc.updated_at}|${run.from}`;
  const key = `${collection}:${id}`;
  if (collection === "purchase_invoices") {
    const approved = ["approved", "partially_paid", "paid"].includes(String(doc.status));
    const payments = await all(host, "purchase_payments", { invoice_id: id });
    const before = records(await c.list(DOCS, { filter: { key }, limit: 1, count: "none" }))[0];
    run.calls += 2;
    const firm = before?.entry_id && before.firm_vat || await firmVat(run);
    if (!firm && approved) {
      const problem = "Fill in the company details in Invoicing: whether the firm is registered for VAT decides how its purchases are posted.";
      const entry = purchaseEntries({ invoice: doc, payments: [] }, "none", () => null)[0];
      return settle(run, { key, seen, doc, entries: [{ ...entry, problem }] });
    }
    const rateAt = await ratesFor(run, currencyOf(doc), [day(doc.issue_date), ...payments.map((p) => day(p.payment_date))]);
    const entries = approved ? purchaseEntries({ invoice: doc, payments }, firm ?? "none", rateAt) : [];
    return settle(run, { key, seen, doc, entries, firm: firm ?? undefined });
  }
  if (collection === "credit_notes") {
    const rateAt = await ratesFor(run, currencyOf(doc), [day(doc.issue_date)]);
    return settle(run, { key, seen, doc, entries: [looseNote(doc, rateAt)] });
  }
  const [lines, payments, notes] = [
    await all(host, "invoice_lines", { invoice_id: id }),
    await all(host, "invoice_payments", { invoice_id: id }),
    await all(host, "credit_notes", { original_invoice_id: id, status: { in: ["issued", "partially_applied", "applied"] } })
  ];
  const named = [...new Set(lines.map((l) => l.product_id).filter(Boolean).map(String))];
  const products = named.length ? await installed(all(host, "products", { id: { in: named } })) : [];
  run.calls += 4;
  const goods = new Set((products ?? []).filter((p) => p.kind === "product").map((p) => String(p.id)));
  const rateAt = await ratesFor(run, currencyOf(doc), payments.filter((p) => p.payment_method !== "credit_note").map((p) => day(p.payment_date)));
  const sale = {
    invoice: doc,
    lines: lines.map((l) => ({ base: Number(l.quantity ?? 0) * Number(l.unit_price ?? 0), goods: goods.has(String(l.product_id)) })),
    notes,
    payments
  };
  return settle(run, {
    key,
    seen,
    doc,
    entries: saleEntries(sale, rateAt),
    notes: new Map(notes.map((n) => [`credit_notes:${n.id}`, `${n.updated_at}|${run.from}`]))
  });
}
function idle(collection, d, from) {
  if (d.status === "received" || d.status === "rejected")
    return true;
  const old = day(d.issue_date) < from;
  if (collection === "credit_notes")
    return old;
  const unpaid = Number(d.amount_paid ?? 0) === 0;
  if (unpaid)
    return old || d.status === "cancelled" || d.doc_type === "proforma";
  return old && Boolean(d.paid_at) && day(d.paid_at) < from;
}
var SCAN = {
  invoices: {
    filter: { status: { neq: "draft" }, doc_type: { in: ["invoice", "proforma"] } },
    fields: "id,updated_at,issue_date,status,doc_type,amount_paid,paid_at"
  },
  credit_notes: { filter: { status: { neq: "draft" } }, fields: "id,updated_at,issue_date,status,original_invoice_id" },
  purchase_invoices: { filter: {}, fields: "id,updated_at,issue_date,status,doc_type,amount_paid,paid_at" }
};
async function changed(run, collection, since) {
  const { host } = run;
  const { filter, fields } = SCAN[collection];
  const f = { ...filter, ...since ? { updated_at: { gte: `${since}T00:00:00.000Z` } } : {} };
  run.calls++;
  if (!await installed(host.collections.list(collection, { limit: 1, count: "none" })))
    return true;
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter: f, fields, sort: "created_at", order: "asc", limit: 500, page, count: "none" });
    run.calls++;
    const found = records(res);
    const keys = found.map((d) => `${collection}:${d.id}`);
    const rows = keys.length ? records(await host.collections.list(DOCS, { filter: { key: { in: keys } }, limit: 500, count: "none" })) : [];
    run.calls++;
    const known = new Map(rows.map((r) => [String(r.key), r]));
    for (const d of found) {
      const row = known.get(`${collection}:${d.id}`);
      if (row ? !row.seen || row.seen === `${d.updated_at}|${run.from}` : idle(collection, d, run.from))
        continue;
      if (spent(run))
        return false;
      if (d.original_invoice_id)
        await document(run, "invoices", String(d.original_invoice_id));
      else
        await document(run, collection, String(d.id));
    }
    if (found.length < 500)
      return true;
  }
}
async function goodsSince(run, from, to) {
  const days = new Map;
  const filter = { type: { in: COSTED }, created_at: { gte: `${shift(from, -1)}T00:00:00.000Z` } };
  const fields = "id,created_at,product_id,type,quantity,unit_cost";
  let last = "";
  for (let page = 1;; page++) {
    const found = records(await run.host.collections.list(MOVES, { filter, fields, sort: "created_at", order: "asc", limit: 500, page, count: "none" }));
    run.calls++;
    for (const m of found) {
      last = todayIn(run.host.timezone, new Date(String(m.created_at)));
      if (last >= from && last <= to)
        days.set(last, [...days.get(last) ?? [], m]);
    }
    if (found.length < 500 || last > to)
      return { days, whole: to };
    if (spent(run)) {
      days.delete(last);
      return { days, whole: shift(last, -1) };
    }
  }
}
async function goodsDay(run, date, moves) {
  const { host } = run;
  const unknown = [...new Set(moves.filter((m) => m.unit_cost == null).map((m) => String(m.product_id)))];
  const items = unknown.length ? await all(host, "stock_items", { product_id: { in: unknown } }) : [];
  const products = unknown.length ? await all(host, "products", { id: { in: unknown } }) : [];
  run.calls += 2;
  const costs = new Map(items.map((i) => [String(i.product_id), i.avg_cost != null ? Number(i.avg_cost) : Number(i.cost_price ?? 0) || null]));
  const names = new Map(products.map((p) => [String(p.id), String(p.name)]));
  const entry = goodsEntry(date, moves, (id) => costs.get(id) ?? null, (id) => names.get(id) ?? id);
  await settle(run, { key: entry.key, seen: date, doc: {}, entries: [entry] });
}
async function postGoods(run, s) {
  if (!s.stock_cost)
    return;
  const until = shift(todayIn(run.host.timezone, new Date(Date.now() - 600000)), -1);
  const next = s.stock_day ? shift(day(s.stock_day), 1) : run.from;
  const from = next > run.from ? next : run.from;
  if (from > until || !await installed(run.host.collections.list(MOVES, { limit: 1, count: "none" })))
    return;
  const read = await goodsSince(run, from, until);
  const posted = new Set((await all(run.host, DOCS, { kind: "cost_of_goods" })).map((r) => String(r.key)));
  run.calls += 2;
  let done = read.whole;
  for (const [date, moves] of [...read.days].sort(([a], [b]) => a.localeCompare(b))) {
    if (spent(run)) {
      done = shift(date, -1);
      break;
    }
    if (!posted.has(`${MOVES}:${date}`))
      await goodsDay(run, date, moves);
  }
  if (done >= from)
    await run.host.collections.update(SETTINGS, String(s.id), { stock_day: done });
}
async function postAll(host) {
  const s = await settings(host);
  if (!s?.post_from)
    return;
  const accounts = new Map((await all(host, ACCOUNTS, {})).filter((r) => r.account_id).map((r) => [String(r.purpose), String(r.account_id)]));
  const run = {
    host,
    from: day(s.post_from),
    today: todayIn(host.timezone),
    accounts,
    rates: new Map,
    calls: 3,
    until: Date.now() + RUN_MS
  };
  const now = new Date().toISOString().slice(0, 10);
  const since = s.checked_on ? shift(day(s.checked_on), -1) : null;
  for (const collection of Object.keys(SCAN))
    if (!await changed(run, collection, since))
      return;
  if (day(s.checked_on) !== now)
    await host.collections.update(SETTINGS, String(s.id), { checked_on: now });
  await postGoods(run, s);
  const again = new Set((await all(host, DOCS, { status: "problem" })).map((r) => String(r.root)));
  for (const root of again) {
    if (spent(run))
      return;
    const [collection, id] = root.split(":");
    if (collection === MOVES && !s.stock_cost)
      continue;
    await document(run, collection, id);
  }
}
var postDocumentsJob = async (_input, host) => {
  await postAll(host);
};

// engine/jobs.ts
var recurring = async (_input, host) => {
  await runDue(host);
};
var jobs_default = { recurring, postDocuments: postDocumentsJob };
export {
  jobs_default as default
};
