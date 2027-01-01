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

// engine/bnr.ts
var SETTINGS = "posting_settings";
var RATES = "exchange_rates";
var BNR = "https://curs.bnr.ro";
var ZONE = "Europe/Bucharest";
var PUBLISHED = 13;
var WRITTEN = 600;
var shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
function expected(now) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" }).format(now));
  let d = todayIn(ZONE, now);
  if (hour < PUBLISHED)
    d = shift(d, -1);
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()))
    d = shift(d, -1);
  return d;
}
function readRates(xml) {
  const days = [...xml.matchAll(/<Cube\s+date="(\d{4}-\d{2}-\d{2})"[^>]*>([\s\S]*?)<\/Cube>/g)].map(([, date, body]) => {
    const rates = new Map;
    for (const [, attrs, value] of body.matchAll(/<Rate\s([^>]*)>\s*([\d.]+)\s*<\/Rate>/g)) {
      const currency = /currency="([A-Z]{3})"/.exec(attrs)?.[1];
      const by = Number(/multiplier="(\d+)"/.exec(attrs)?.[1] ?? 1);
      const rate = Number((Number(value) / by).toFixed(6));
      if (currency && rate > 0)
        rates.set(currency, rate);
    }
    return { date, rates };
  });
  if (!days.length)
    throw new Error(`The BNR's file holds no rates: ${xml.slice(0, 200)}`);
  return days.sort((a, b) => a.date.localeCompare(b.date));
}
var bnrRates = async (_input, host) => {
  const s = (await host.collections.list(SETTINGS, { limit: 1, count: "none" })).records[0];
  if (!s?.bnr_currencies || !s.bnr_until)
    return;
  const until = day(s.bnr_until);
  const now = new Date;
  if (until >= expected(now))
    return;
  if (!host.fetch)
    throw new Error("This engine runs jobs without fetch.");
  const near = until >= shift(todayIn(ZONE, now), -10);
  const year = shift(until, 1).slice(0, 4);
  const res = await host.fetch(`${BNR}/${near ? "nbrfxrates10days.xml" : `files/xml/years/nbrfxrates${year}.xml`}`);
  const text = await res.text();
  if (!res.ok)
    throw new Error(`The BNR answered ${res.status}: ${text.slice(0, 200)}`);
  const days = readRates(text).filter((d) => d.date > until);
  const wanted = String(s.bnr_currencies).split(", ");
  const save = (bnr_until) => host.collections.update(SETTINGS, String(s.id), { bnr_until });
  if (days.length) {
    const here = new Set((await all(host, RATES, { date: { gte: days[0]?.date, lte: days.at(-1)?.date } })).flatMap((r) => r.to_currency === "RON" ? [`${r.from_currency}:${day(r.date)}`] : r.from_currency === "RON" ? [`${r.to_currency}:${day(r.date)}`] : []));
    let written = 0;
    for (const [i, d] of days.entries()) {
      if (written >= WRITTEN)
        return void await save(days[i - 1]?.date);
      for (const c of wanted) {
        const rate = d.rates.get(c);
        if (rate === undefined || here.has(`${c}:${d.date}`))
          continue;
        await host.collections.insert(RATES, { from_currency: c, to_currency: "RON", rate, date: d.date, source: "BNR" });
        written++;
      }
    }
    const last = days.at(-1);
    const missing = wanted.filter((c) => !last.rates.has(c));
    if (missing.length)
      console.error(`[accounting] the BNR gives no rate for ${missing.join(", ")}`);
  }
  if (!near && year < todayIn(ZONE, now).slice(0, 4))
    await save(`${year}-12-31`);
  else if (days.length)
    await save(days.at(-1)?.date);
};

// engine/entries.ts
var PURPOSES = {
  customers: ["4111", "Clienți", "asset"],
  advances: ["419", "Clienți - creditori", "liability"],
  sales_goods: ["707", "Venituri din vânzarea mărfurilor", "revenue"],
  sales_services: ["704", "Venituri din servicii prestate", "revenue"],
  suppliers: ["401", "Furnizori", "liability"],
  asset_suppliers: ["404", "Furnizori de imobilizări", "liability"],
  stock: ["371", "Mărfuri", "asset"],
  cost_of_goods: ["607", "Cheltuieli privind mărfurile", "expense"],
  purchases: ["628", "Alte cheltuieli cu serviciile executate de terți", "expense"],
  employees: ["4281", "Alte datorii în legătură cu personalul", "liability"],
  travel: ["625", "Cheltuieli cu deplasări, detașări și transferări", "expense"],
  protocol: ["623", "Cheltuieli de protocol, reclamă și publicitate", "expense"],
  fuel: ["6022", "Cheltuieli privind combustibilii", "expense"],
  supplies: ["604", "Cheltuieli privind materialele nestocate", "expense"],
  salaries: ["641", "Cheltuieli cu salariile personalului", "expense"],
  salaries_owed: ["421", "Personal - salarii datorate", "liability"],
  sick_pay: ["6458", "Alte cheltuieli privind asigurările și protecția socială", "expense"],
  sick_fund: ["4382", "Alte creanțe sociale", "asset"],
  sick_owed: ["423", "Personal - ajutoare materiale datorate", "liability"],
  meal_vouchers: ["6422", "Cheltuieli cu tichetele acordate salariaților", "expense"],
  vouchers_held: ["5328", "Alte valori", "asset"],
  pension: ["4315", "Contribuția de asigurări sociale", "liability"],
  health: ["4316", "Contribuția de asigurări sociale de sănătate", "liability"],
  salary_tax: ["444", "Impozitul pe venituri de natura salariilor", "liability"],
  salary_advances: ["425", "Avansuri acordate personalului", "asset"],
  withheld: ["427", "Rețineri din salarii datorate terților", "liability"],
  pension_cost: ["6451", "Cheltuieli privind contribuția unității la asigurările sociale", "expense"],
  health_cost: ["6453", "Cheltuieli privind contribuția angajatorului pentru asigurările sociale de sănătate", "expense"],
  work_insurance_cost: ["646", "Cheltuieli privind contribuția asiguratorie pentru muncă", "expense"],
  work_insurance: ["436", "Contribuția asiguratorie pentru muncă", "liability"],
  vat_collected: ["4427", "TVA colectată", "liability"],
  vat_deductible: ["4426", "TVA deductibilă", "asset"],
  vat_pending: ["4428", "TVA neexigibilă", "liability"],
  vat_not_deducted: ["635", "Cheltuieli cu alte impozite, taxe și vărsăminte asimilate", "expense"],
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
var LOST = { full: 0, half: 0.5, none: 1 };
var NOT_DEDUCTED = "TVA nedeductibilă";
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
        description: `Reevaluare ${o.way === "in" ? "factura" : "factură furnizor"} ${o.number}, ${o.partner}`,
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
var SOLD = { 21: "sold_21", 11: "sold_11", 9: "sold_9" };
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
      description: `Plată ${named}`,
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
function balanceEntry(purpose, currency, date, held, rateAt) {
  const rate = held.foreign === 0 ? 0 : rateAt(currency, date);
  const more = rate === null ? 0 : times(held.foreign, rate) - held.lei;
  return {
    key: `balances:${purpose}:${currency}:${date}`,
    kind: "revaluation",
    date,
    number: "",
    partner: "",
    total: held.foreign,
    currency,
    rate: rate || 1,
    description: `Reevaluare ${purpose === "bank_currency" ? "disponibil la bancă" : "casă"} în ${currency} la ${date}`,
    lines: more === 0 ? [] : [{ to: purpose, amount: more, foreign: 0 }, { to: more > 0 ? "rate_gain" : "rate_loss", amount: -more }],
    ...rate === null ? { problem: noRate(currency, date) } : {}
  };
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
function tillEntry({ session, date, orders, service, registered }) {
  const money = new Map;
  const sold = new Map;
  for (const { order, lines } of orders) {
    if (order.status !== "paid")
      continue;
    const to = moneyIn(order.payment_method, RECEIVED, "RON");
    money.set(to, (money.get(to) ?? 0) + toCents(order.total));
    const discount = toCents(order.loyalty_discount);
    for (const [l, off] of share(discount, lines.map((l) => [l, toCents(l.total)]))) {
      const rate = Number(l.tax_rate ?? 0);
      const whole = toCents(l.total);
      const net = toCents(Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount ?? 0) / 100));
      const offVat = Math.round(off * rate / (100 + rate));
      const of = service(l) ? "sales_services" : "sales_goods";
      const had = sold.get(`${of}:${rate}`) ?? { to: of, rate, base: 0, vat: 0 };
      had.base += net - (off - offVat);
      had.vat += whole - net - offVat;
      sold.set(`${of}:${rate}`, had);
    }
  }
  const groups = [...sold.values()].sort((a, b) => b.rate - a.rate || a.to.localeCompare(b.to));
  const name = text(session.name);
  const unknown = registered && groups.some((g) => !SOLD[g.rate] && (g.base !== 0 || g.vat !== 0));
  return {
    key: `pos_sessions:${session.id}`,
    kind: "till",
    date,
    number: name,
    partner: "",
    total: [...money.values()].reduce((s, x) => s + x, 0),
    currency: "RON",
    rate: 1,
    description: `Vânzări casa de marcat ${name ? `${name}, ` : ""}${date}`,
    lines: drop0([
      ...[...money].map(([to, amount]) => ({ to, amount })),
      ...groups.flatMap((g) => {
        const kind = SOLD[g.rate];
        return [
          { to: g.to, amount: -g.base },
          { to: "vat_collected", amount: -g.vat, ...kind ? { vat: { kind, base: g.base } } : {} }
        ];
      })
    ]),
    ...unknown ? { check: "till_vat" } : {}
  };
}
var SPENT = { travel: "travel", meals: "travel", accommodation: "travel", entertainment: "protocol", fuel: "fuel", supplies: "supplies" };
var rateOf = (whole, vat) => [21, 11].find((r) => Math.abs(vat - whole * r / (100 + r)) <= 2);
function claimEntries({ report: r, date, expenses, trips, perDiem, paid, registered }, rateAt) {
  const currency = text(r.currency) || "RON";
  const partner = text(r.claimant);
  const number = text(r.title).slice(0, 100);
  const costs = [];
  let own = 0;
  let asked = false;
  const add = ({ amount, ...l }) => {
    const same = costs.find((c) => c.to === l.to && c.note === l.note && c.vat?.kind === l.vat?.kind && !c.vat === !l.vat);
    if (!same)
      return costs.push({ amount, ...l });
    same.amount += amount;
    if (same.vat && l.vat)
      same.vat.base += l.vat.base;
  };
  const taken = new Map;
  for (const e of expenses) {
    const whole = toCents(Number(e.amount ?? 0) * Number(e.exchange_rate ?? 1));
    const vat = toCents(e.tax_amount);
    const to = SPENT[text(e.category)] ?? "purchases";
    if (e.is_reimbursable === false)
      own += whole;
    if (vat !== 0 && registered !== false)
      asked = true;
    const rate = registered && vat !== 0 && currency === "RON" && (text(e.currency) || "RON") === "RON" ? rateOf(whole, vat) : undefined;
    if (!rate) {
      add({ to, amount: whole });
      continue;
    }
    const lost = to === "fuel" ? vat - Math.round(vat / 2) : 0;
    const lostBase = to === "fuel" ? whole - vat - Math.round((whole - vat) / 2) : 0;
    if (lost) {
      add({ to, amount: lostBase, note: NOT_DEDUCTED });
      add({ to: "vat_not_deducted", amount: lost, note: NOT_DEDUCTED });
    }
    const kind = `bought_${rate}`;
    const had = taken.get(`${to}:${kind}`) ?? { to, kind, base: 0, vat: 0 };
    had.base += whole - vat - lostBase;
    had.vat += vat - lost;
    taken.set(`${to}:${kind}`, had);
  }
  const road = trips.reduce((s, m) => s + toCents(Number(m.distance_km) * Number(m.rate_per_km)), 0);
  const days = perDiem.reduce((s, p) => s + toCents(toCents(Number(p.rate) * Number(p.day_percent ?? 100) / 100) / 100 - Number(p.meals_deducted ?? 0)), 0);
  if (road + days)
    add({ to: "travel", amount: road + days });
  for (const t of taken.values()) {
    costs.push({ to: t.to, amount: t.base }, { to: "vat_deductible", amount: t.vat, vat: { kind: t.kind, base: t.base } });
  }
  const total = costs.reduce((s, { amount }) => s + amount, 0);
  const rate = currency === "RON" ? 1 : rateAt(currency, date);
  const totalLei = times(total, rate ?? 0);
  const owedLei = times(total - own, rate ?? 0);
  const base = { currency, number, partner };
  const named = `${number}${partner ? `, ${partner}` : ""}`;
  const out = [
    {
      ...base,
      key: `expense_reports:${r.id}`,
      kind: "expenses",
      date,
      total,
      rate: rate || 1,
      description: `Decont ${named}`,
      lines: drop0([
        ...share(totalLei, costs.map((l) => [l, l.amount])).map(([l, amount]) => ({ ...l, amount })),
        { to: "employees", amount: -owedLei, ...currency === "RON" ? {} : { foreign: total - own } },
        { to: "clearing", amount: owedLei - totalLei }
      ]),
      ...asked ? { check: "receipt_vat" } : {},
      ...!rate ? { problem: noRate(currency, date) } : asked && registered === null ? { problem: "Fill in the company details in Invoicing: whether the firm is registered for VAT decides how its expenses are posted." } : {}
    }
  ];
  const balance = new Balance(total - own, owedLei, 0, rate ?? 0);
  for (const p of [...paid].sort(byDate("payment_date"))) {
    const amount = toCents(p.amount);
    const paidOn = day2(p.payment_date);
    const today = currency === "RON" ? 1 : rateAt(currency, paidOn);
    out.push({
      ...base,
      key: `expense_reimbursements:${p.id}`,
      kind: "payment",
      date: paidOn,
      total: amount,
      rate: today ?? 1,
      description: `Plată decont ${named}`,
      lines: settlement({ way: "out", amount, currency, rate: today, closed: balance.settle(amount), money: moneyIn(p.payment_method, PAID, currency), partner: "employees" }),
      ...rate && today ? {} : { problem: noRate(currency, rate ? paidOn : date) }
    });
  }
  return out;
}
function payrollEntries({ period: p, date, paidOn, slips, fund, advances }) {
  const sum = { salary: 0, sick: 0, net: 0, sickNet: 0, vouchers: 0, pension: 0, health: 0, tax: 0, deductions: 0, employerPension: 0, employerHealth: 0, insurance: 0 };
  for (const s of slips) {
    const salary = ["gross_salary", "overtime_amount", "night_shift_bonus", "taxable_bonuses", "untaxed_bonuses"].reduce((t, k) => t + toCents(s[k]), 0);
    const sick = toCents(s.sick_leave_amount);
    const [pension, health, tax, deductions] = [toCents(s.cas_employee), toCents(s.cass_employee), toCents(s.income_tax), toCents(s.deductions)];
    const [, ofSick] = share(pension + health + tax + deductions, [["salary", salary], ["sick", sick]]).map(([, part]) => part);
    sum.salary += salary;
    sum.sick += sick;
    sum.sickNet += sick - ofSick;
    sum.net += salary + sick - pension - health - tax - deductions;
    sum.vouchers += toCents(s.meal_vouchers_amount);
    sum.pension += pension;
    sum.health += health;
    sum.tax += tax;
    sum.deductions += deductions;
    sum.employerPension += toCents(s.cas_employer) + toCents(s.cas_difference);
    sum.employerHealth += toCents(s.cass_difference);
    sum.insurance += toCents(s.cam);
  }
  const { salary, sick, net, sickNet, vouchers, pension, health, tax, deductions, employerPension, employerHealth, insurance } = sum;
  const number = `${String(p.month).padStart(2, "0")}/${p.year}`;
  const base = { number, partner: "", currency: "RON", rate: 1 };
  const fromSick = sick - sickNet;
  const taken = pension + health + tax + deductions;
  const out = [
    {
      ...base,
      key: `payroll_periods:${p.id}`,
      kind: "payroll",
      date,
      total: salary + sick + vouchers,
      description: `Salarii ${number}`,
      lines: drop0([
        { to: "salaries", amount: salary },
        { to: "salaries_owed", amount: -salary },
        { to: "sick_pay", amount: sick - fund },
        { to: "sick_fund", amount: fund },
        { to: "sick_owed", amount: -sick },
        { to: "meal_vouchers", amount: vouchers },
        { to: "vouchers_held", amount: -vouchers },
        { to: "salaries_owed", amount: taken - fromSick, note: "Rețineri" },
        { to: "sick_owed", amount: fromSick, note: "Rețineri" },
        { to: "pension", amount: -pension },
        { to: "health", amount: -health },
        { to: "salary_tax", amount: -tax },
        { to: "salary_advances", amount: -advances },
        { to: "withheld", amount: advances - deductions },
        { to: "pension_cost", amount: employerPension },
        { to: "pension", amount: -employerPension, note: "Angajator" },
        { to: "health_cost", amount: employerHealth },
        { to: "health", amount: -employerHealth, note: "Angajator" },
        { to: "work_insurance_cost", amount: insurance },
        { to: "work_insurance", amount: -insurance }
      ])
    }
  ];
  if (paidOn) {
    out.push({
      ...base,
      key: `payroll_paid:${p.id}`,
      kind: "payment",
      date: paidOn,
      total: net,
      description: `Plată salarii ${number}`,
      lines: drop0([
        { to: "salaries_owed", amount: net - sickNet },
        { to: "sick_owed", amount: sickNet },
        { to: "bank", amount: -net }
      ])
    });
  }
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
var off = (s, collection) => (collection in ASKED) && !s[ASKED[collection]];
var RUN_CALLS2 = 700;
var RUN_MS = 35000;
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
var currencyOf = (r) => String(r.currency ?? "RON");
function markOf(run, collection, d) {
  const open = collection !== "credit_notes" && currencyOf(d) !== "RON" && (!d.paid_at || day(d.paid_at) >= `${run.months.until.slice(0, 7)}-01`);
  return `${d.updated_at}|${run.from}${open ? `|${run.months.until}` : ""}`;
}
function ledger(run, e, purchases) {
  return e.lines.map((l) => {
    const account = l.account ?? (l.to === "purchases" && purchases || run.accounts.get(l.to));
    if (!account)
      throw new ActionRefusal(409, "account_not_chosen", `Choose the account for "${l.to}" (${PURPOSES[l.to][0]}) in Accounts for documents.`);
    return {
      account_id: account,
      debit: money(Math.max(l.amount, 0)),
      credit: money(Math.max(-l.amount, 0)),
      ...l.note ? { description: l.note } : {},
      ...l.vat ? { vat_kind: l.vat.kind, vat_base: money(Math.abs(l.vat.base)) } : {},
      ...l.foreign !== undefined ? { currency: e.currency, exchange_rate: e.rate, amount_foreign: money(Math.abs(l.foreign)) } : {}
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
      const chosen = e.kind === "purchase" ? root.choice?.account_id ?? null : null;
      const guessed = e.kind === "purchase" && !chosen;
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
        ...e.kind === "purchase" ? { account_id: chosen ?? run.accounts.get("purchases"), deduct: root.choice?.deduct ?? "full", reduced: root.choice?.reduced ?? false } : {}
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
    kind: root.key.startsWith(TILLS) ? "till" : root.key.startsWith(CLAIMS) ? "expenses" : root.key.startsWith(MONTHS) ? "payroll" : root.key.startsWith("purchase") ? "purchase" : root.key.startsWith("credit") ? "credit_note" : "sale",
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
async function boughtFor(run, doc, row, approved) {
  const { host } = run;
  if (!approved && !row)
    return { choice: { account_id: null, deduct: "full", reduced: false }, bought: boughtOf(undefined, [], new Map) };
  const parts = row ? await all(host, PARTS, { document_id: row.id }) : [];
  if (!approved)
    for (const p of parts)
      await host.collections.delete(PARTS, String(p.id));
  let from = row?.account_id ? row : undefined;
  if (!from && doc.supplier_id)
    from = records(await host.collections.list(SUPPLIERS, { filter: { supplier_id: doc.supplier_id }, limit: 1, count: "none" }))[0];
  run.codes ??= new Map((await all(host, "accounts", {})).map((a) => [String(a.id), String(a.code)]));
  run.calls += 3 + (approved ? 0 : parts.length);
  const choice = { account_id: from ? String(from.account_id) : null, deduct: from?.deduct ?? "full", reduced: from?.reduced === true };
  return { choice, bought: boughtOf(choice, approved ? parts : [], run.codes) };
}
async function till(run, id) {
  const { host } = run;
  const session = await host.collections.read(TILLS, id);
  run.calls++;
  if (!session?.closed_at)
    return;
  const date = todayIn(host.timezone, new Date(String(session.closed_at)));
  const orders = await all(host, "pos_orders", { session_id: id, status: "paid" });
  const lines = new Map;
  const ids = orders.map((o) => String(o.id));
  for (let i = 0;i < ids.length; i += 200) {
    for (const l of await all(host, "pos_order_lines", { order_id: { in: ids.slice(i, i + 200) } }))
      lines.set(String(l.order_id), [...lines.get(String(l.order_id)) ?? [], l]);
    run.calls += 2;
  }
  const named = [...new Set([...lines.values()].flat().map((l) => l.product_id).filter(Boolean).map(String))];
  const services = new Set;
  for (let i = 0;i < named.length; i += 200) {
    for (const p of await all(host, "products", { id: { in: named.slice(i, i + 200) }, kind: "service" }))
      services.add(String(p.id));
    run.calls++;
  }
  run.calls += 1 + Math.ceil(orders.length / 500);
  const entry = tillEntry({
    session,
    date,
    orders: orders.map((order) => ({ order, lines: lines.get(String(order.id)) ?? [] })),
    service: (l) => services.has(String(l.product_id)),
    registered: await firmVat(run) !== "none"
  });
  return settle(run, { key: entry.key, seen: markOf(run, TILLS, session), doc: { issue_date: date, number: session.name }, entries: [entry] });
}
async function claim(run, id) {
  const { host } = run;
  const report = await host.collections.read(CLAIMS, id);
  run.calls++;
  if (!report?.approved_at)
    return;
  const of = (collection) => all(host, collection, { report_id: id });
  const [expenses, trips, perDiem, paid] = [await of("expenses"), await of("mileage_entries"), await of("per_diem_entries"), await of("expense_reimbursements")];
  run.calls += 4;
  const date = todayIn(host.timezone, new Date(String(report.approved_at)));
  const firm = await firmVat(run);
  const rateAt = await ratesFor(run, currencyOf(report), [date, ...paid.map((p) => day(p.payment_date))]);
  const entries = claimEntries({ report, date, expenses, trips, perDiem, paid, registered: firm && firm !== "none" }, rateAt);
  const doc = { issue_date: date, number: String(report.title).slice(0, 100), client_name: report.claimant, total: report.grand_total, currency: report.currency };
  return settle(run, { key: `${CLAIMS}:${id}`, seen: `${report.updated_at}|${run.from}`, doc, entries });
}
async function payroll(run, id) {
  const { host } = run;
  const period = await host.collections.read(MONTHS, id);
  run.calls++;
  if (!period?.approved_at)
    return;
  const of = (collection) => all(host, collection, { period_id: id });
  const [slips, leaves, changes] = [await of("payroll_entries"), await of("payroll_sick_leave"), await of("payroll_adjustments")];
  run.calls += 3 + Math.ceil(slips.length / 500);
  const people = new Set(slips.map((s) => s.employee_id));
  const ids = new Set(slips.map((s) => s.id));
  const sum = (rows, ...fields) => rows.reduce((t, r) => t + fields.reduce((s, f) => s + toCents(r[f]), 0), 0);
  const date = new Date(Date.UTC(Number(period.year), Number(period.month), 0)).toISOString().slice(0, 10);
  const entries = payrollEntries({
    period,
    date,
    paidOn: period.paid_at ? todayIn(host.timezone, new Date(String(period.paid_at))) : null,
    slips,
    fund: sum(leaves.filter((l) => people.has(l.employee_id)), "fund_amount", "previous_fund"),
    advances: sum(changes.filter((c) => c.type === "advance" && ids.has(c.entry_id)), "amount")
  });
  const [month] = entries;
  return settle(run, { key: month.key, seen: `${period.updated_at}|${run.from}`, doc: { issue_date: date, number: month.number, total: month.total / 100 }, entries });
}
async function document(run, collection, id) {
  if (collection === MOVES)
    return goodsDay(run, id, (await goodsSince(run, id, id)).days.get(id) ?? []);
  if (collection === TILLS)
    return till(run, id);
  if (collection === CLAIMS)
    return claim(run, id);
  if (collection === MONTHS)
    return payroll(run, id);
  const { host } = run;
  const c = host.collections;
  const doc = await c.read(collection, id);
  run.calls++;
  if (!doc)
    return;
  const seen = markOf(run, collection, doc);
  const ends = currencyOf(doc) === "RON" ? [] : revaluedOn(day(doc.issue_date), run.months);
  const key = `${collection}:${id}`;
  if (collection === "purchase_invoices") {
    const approved = ["approved", "partially_paid", "paid"].includes(String(doc.status));
    const payments = await all(host, "purchase_payments", { invoice_id: id });
    const before = records(await c.list(DOCS, { filter: { key }, limit: 1, count: "none" }))[0];
    run.calls += 2;
    const firm = before?.entry_id && before.firm_vat || await firmVat(run);
    const { choice, bought } = await boughtFor(run, doc, before, approved);
    if (!firm && approved) {
      const problem = "Fill in the company details in Invoicing: whether the firm is registered for VAT decides how its purchases are posted.";
      const entry = purchaseEntries({ invoice: doc, payments: [] }, "none", () => null)[0];
      return settle(run, { key, seen, doc, entries: [{ ...entry, problem }] });
    }
    const rateAt = await ratesFor(run, currencyOf(doc), [day(doc.issue_date), ...payments.map((p) => day(p.payment_date)), ...ends]);
    const entries = approved ? purchaseEntries({ invoice: doc, payments, bought }, firm ?? "none", rateAt, run.months) : [];
    return settle(run, { key, seen, doc, entries, firm: firm ?? undefined, choice });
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
  const rateAt = await ratesFor(run, currencyOf(doc), [...payments.filter((p) => p.payment_method !== "credit_note").map((p) => day(p.payment_date)), ...ends]);
  const sale = {
    invoice: doc,
    lines: lines.map((l) => ({ base: Number(l.quantity ?? 0) * Number(l.unit_price ?? 0), goods: goods.has(String(l.product_id)), advance: Boolean(l.advance) })),
    notes,
    payments
  };
  return settle(run, {
    key,
    seen,
    doc,
    entries: saleEntries(sale, rateAt, run.months),
    notes: new Map(notes.map((n) => [`credit_notes:${n.id}`, `${n.updated_at}|${run.from}`]))
  });
}
function idle(collection, d, from, timezone) {
  if (collection === TILLS)
    return todayIn(timezone, new Date(String(d.closed_at))) < from;
  if (collection === CLAIMS)
    return Boolean(d.reimbursed_at) && todayIn(timezone, new Date(String(d.reimbursed_at))) < from;
  if (collection === MONTHS)
    return Boolean(d.paid_at) && todayIn(timezone, new Date(String(d.paid_at))) < from;
  if (d.status === "received" || d.status === "rejected")
    return true;
  const old = day(d.issue_date) < from;
  if (collection === "credit_notes")
    return old;
  const unpaid = Number(d.amount_paid ?? 0) === 0;
  if (unpaid && currencyOf(d) !== "RON" && d.status !== "cancelled" && d.doc_type !== "proforma")
    return false;
  if (unpaid)
    return old || d.status === "cancelled" || d.doc_type === "proforma";
  return old && Boolean(d.paid_at) && day(d.paid_at) < from;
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
      if (row ? !row.seen || row.seen === (BY_ROW.has(collection) ? `${d.updated_at}|${run.from}` : markOf(run, collection, d)) : idle(collection, d, run.from, host.timezone))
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
async function postBalances(run, ends) {
  const { host } = run;
  const purposes = ["bank_currency", "cash_currency"].filter((p) => run.accounts.has(p));
  const lines = ends.length ? await all(host, L, { account_id: { in: [...new Set(purposes.map((p) => run.accounts.get(p)))] } }) : [];
  if (!lines.length)
    return;
  const ids = [...new Set(lines.map((l) => String(l.entry_id)))];
  const dates = new Map;
  for (let i = 0;i < ids.length; i += 200) {
    for (const e of await all(host, E, { id: { in: ids.slice(i, i + 200) } }))
      if (e.status !== "draft")
        dates.set(String(e.id), day(e.date));
    run.calls++;
  }
  const rows = new Map((await all(host, DOCS, { kind: "revaluation" })).map((r) => [String(r.key), r]));
  run.calls += 2 + Math.ceil(lines.length / 500);
  for (const purpose of purposes) {
    const own = lines.filter((l) => l.account_id === run.accounts.get(purpose) && dates.has(String(l.entry_id)) && currencyOf(l) !== "RON").map((l) => {
      const lei = toCents(l.debit) - toCents(l.credit);
      return { entry: String(l.entry_id), date: dates.get(String(l.entry_id)), currency: currencyOf(l), lei, foreign: Math.sign(lei) * toCents(l.amount_foreign) };
    });
    for (const currency of new Set(own.map((l) => l.currency))) {
      const kept = own.filter((l) => l.currency === currency);
      for (const end of ends) {
        const before = rows.get(`balances:${purpose}:${currency}:${end}`);
        const held = { foreign: 0, lei: 0 };
        for (const l of kept) {
          if (l.date > end || l.entry === before?.entry_id)
            continue;
          held.foreign += l.foreign;
          held.lei += l.lei;
        }
        const entry = balanceEntry(purpose, currency, end, held, await ratesFor(run, currency, held.foreign ? [end] : []));
        if (!entry.lines.length && !entry.problem && !before)
          continue;
        await settle(run, { key: entry.key, seen: end, doc: {}, entries: [entry] });
        for (const l of kept)
          if (l.entry === before?.entry_id)
            l.lei = 0;
        kept.push({ entry: "", date: end, currency, lei: entry.lines[0]?.amount ?? 0, foreign: 0 });
      }
    }
  }
}
async function goodsSince(run, from, to) {
  const days = new Map;
  const filter = { type: { in: COSTED }, created_at: { gte: `${shift2(from, -1)}T00:00:00.000Z` } };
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
      return { days, whole: shift2(last, -1) };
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
  const until = shift2(todayIn(run.host.timezone, new Date(Date.now() - 600000)), -1);
  const next = s.stock_day ? shift2(day(s.stock_day), 1) : run.from;
  const from = next > run.from ? next : run.from;
  if (from > until || !await installed(run.host.collections.list(MOVES, { limit: 1, count: "none" })))
    return;
  const read = await goodsSince(run, from, until);
  const posted = new Set((await all(run.host, DOCS, { kind: "cost_of_goods" })).map((r) => String(r.key)));
  run.calls += 2;
  let done = read.whole;
  for (const [date, moves] of [...read.days].sort(([a], [b]) => a.localeCompare(b))) {
    if (spent(run)) {
      done = shift2(date, -1);
      break;
    }
    if (!posted.has(`${MOVES}:${date}`))
      await goodsDay(run, date, moves);
  }
  if (done >= from)
    await run.host.collections.update(SETTINGS2, String(s.id), { stock_day: done });
}
async function withdrawDeleted(run, s) {
  const { host } = run;
  for (const collection of Object.keys(SCAN)) {
    if (off(s, collection))
      continue;
    run.calls++;
    if (!await installed(host.collections.list(collection, { limit: 1, count: "none" })))
      continue;
    const gone = [];
    for (let page = 1;; page++) {
      const filter = { key: { starts_with: `${collection}:` }, status: { in: ["posted", "problem"] } };
      const rows = records(await host.collections.list(DOCS, { filter, fields: "id,key,root,document_date", sort: "id", limit: 500, page, count: "none" }));
      const ids = rows.map((r) => String(r.key).slice(collection.length + 1));
      const found = ids.length ? records(await host.collections.list(collection, { filter: { id: { in: ids } }, fields: "id", limit: 500, count: "none" })) : [];
      run.calls += 2;
      const there = new Set(found.map((d) => String(d.id)));
      gone.push(...rows.filter((_, i) => !there.has(ids[i])));
      if (rows.length < 500)
        break;
    }
    for (const row of gone) {
      if (spent(run))
        return false;
      const root = String(row.root);
      if (root !== row.key) {
        const [c, id] = root.split(":");
        await document(run, c, id);
        continue;
      }
      const notes = (await all(host, DOCS, { root })).map((r) => String(r.key)).filter((k) => k !== root && k.startsWith("credit_notes:"));
      await settle(run, { key: root, seen: "deleted", doc: { status: "cancelled", issue_date: row.document_date }, entries: [] });
      for (const key of notes)
        await document(run, "credit_notes", key.slice("credit_notes:".length));
    }
  }
  return true;
}
async function postAll(host) {
  const s = await settings(host);
  if (!s?.post_from)
    return;
  const accounts = new Map((await all(host, ACCOUNTS, {})).filter((r) => r.account_id).map((r) => [String(r.purpose), String(r.account_id)]));
  const from = day(s.post_from);
  const today = todayIn(host.timezone);
  const until = shift2(`${today.slice(0, 7)}-01`, -1);
  const run = {
    host,
    from,
    today,
    months: { from, until },
    accounts,
    rates: new Map,
    calls: 3,
    until: Date.now() + RUN_MS
  };
  const now = new Date().toISOString().slice(0, 10);
  const revalued = s.month_end ? day(s.month_end) : null;
  const since = s.checked_on && revalued === until ? shift2(day(s.checked_on), -1) : null;
  for (const collection of Object.keys(SCAN)) {
    if (off(s, collection))
      continue;
    if (!await changed(run, collection, since))
      return;
  }
  if (day(s.checked_on) !== now || revalued !== until) {
    if (!await withdrawDeleted(run, s))
      return;
    await postBalances(run, monthEnds(revalued && revalued >= from ? revalued : from, until));
    await host.collections.update(SETTINGS2, String(s.id), { checked_on: now, month_end: until });
  }
  await postGoods(run, s);
  const again = new Set([...await all(host, DOCS, { status: "problem" }), ...await all(host, DOCS, { seen: AGAIN })].map((r) => String(r.root)));
  const waiting = [...again].filter((root) => root.startsWith("balances:")).map((root) => root.slice(-10)).sort();
  if (waiting[0])
    await postBalances(run, monthEnds(waiting[0], until));
  for (const root of again) {
    if (root.startsWith("balances:"))
      continue;
    if (spent(run))
      return;
    const [collection, id] = root.split(":");
    if (off(s, collection))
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
var jobs_default = { recurring, postDocuments: postDocumentsJob, bnrRates };
export {
  jobs_default as default
};
