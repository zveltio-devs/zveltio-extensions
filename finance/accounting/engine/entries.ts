// The entries an invoice, its credit notes and its payments ask for, worked out
// from the documents alone: no reads, no writes. Amounts are whole cents, a
// debit positive and a credit negative, so a reversal is its invoice with the
// sign changed. Each line names what it stands for; `documents.ts` finds the account.
//
// The rules are Romanian (OMFP 1802/2014, Codul fiscal art. 282, 297, 307, 331),
// and so are the entries' words: Legea contabilității 82/1991 art. 4 keeps the
// books in Romanian and in lei.

export type Row = Record<string, unknown>;

/** What a line stands for. The operator ties each to an account (`posting_accounts`). */
export const PURPOSES = {
  customers: ['4111', 'Clienți', 'asset'],
  advances: ['419', 'Clienți - creditori', 'liability'],
  sales_goods: ['707', 'Venituri din vânzarea mărfurilor', 'revenue'],
  sales_services: ['704', 'Venituri din servicii prestate', 'revenue'],
  suppliers: ['401', 'Furnizori', 'liability'],
  asset_suppliers: ['404', 'Furnizori de imobilizări', 'liability'],
  stock: ['371', 'Mărfuri', 'asset'],
  cost_of_goods: ['607', 'Cheltuieli privind mărfurile', 'expense'],
  purchases: ['628', 'Alte cheltuieli cu serviciile executate de terți', 'expense'],
  employees: ['4281', 'Alte datorii în legătură cu personalul', 'liability'],
  travel: ['625', 'Cheltuieli cu deplasări, detașări și transferări', 'expense'],
  protocol: ['623', 'Cheltuieli de protocol, reclamă și publicitate', 'expense'],
  fuel: ['6022', 'Cheltuieli privind combustibilii', 'expense'],
  supplies: ['604', 'Cheltuieli privind materialele nestocate', 'expense'],
  salaries: ['641', 'Cheltuieli cu salariile personalului', 'expense'],
  salaries_owed: ['421', 'Personal - salarii datorate', 'liability'],
  sick_pay: ['6458', 'Alte cheltuieli privind asigurările și protecția socială', 'expense'],
  sick_fund: ['4382', 'Alte creanțe sociale', 'asset'],
  sick_owed: ['423', 'Personal - ajutoare materiale datorate', 'liability'],
  meal_vouchers: ['6422', 'Cheltuieli cu tichetele acordate salariaților', 'expense'],
  vouchers_held: ['5328', 'Alte valori', 'asset'],
  pension: ['4315', 'Contribuția de asigurări sociale', 'liability'],
  health: ['4316', 'Contribuția de asigurări sociale de sănătate', 'liability'],
  salary_tax: ['444', 'Impozitul pe venituri de natura salariilor', 'liability'],
  salary_advances: ['425', 'Avansuri acordate personalului', 'asset'],
  withheld: ['427', 'Rețineri din salarii datorate terților', 'liability'],
  pension_cost: ['6451', 'Cheltuieli privind contribuția unității la asigurările sociale', 'expense'],
  health_cost: ['6453', 'Cheltuieli privind contribuția angajatorului pentru asigurările sociale de sănătate', 'expense'],
  work_insurance_cost: ['646', 'Cheltuieli privind contribuția asiguratorie pentru muncă', 'expense'],
  work_insurance: ['436', 'Contribuția asiguratorie pentru muncă', 'liability'],
  vat_collected: ['4427', 'TVA colectată', 'liability'],
  vat_deductible: ['4426', 'TVA deductibilă', 'asset'],
  vat_pending: ['4428', 'TVA neexigibilă', 'liability'],
  vat_not_deducted: ['635', 'Cheltuieli cu alte impozite, taxe și vărsăminte asimilate', 'expense'],
  bank: ['5121', 'Conturi la bănci în lei', 'asset'],
  bank_currency: ['5124', 'Conturi la bănci în valută', 'asset'],
  cash: ['5311', 'Casa în lei', 'asset'],
  cash_currency: ['5314', 'Casa în valută', 'asset'],
  card: ['5125', 'Sume în curs de decontare', 'asset'],
  cheques: ['5112', 'Cecuri de încasat', 'asset'],
  clearing: ['473', 'Decontări din operațiuni în curs de clarificare', 'asset'],
  rate_loss: ['6651', 'Diferențe nefavorabile de curs valutar', 'expense'],
  rate_gain: ['7651', 'Diferențe favorabile de curs valutar', 'revenue'],
  rounding_loss: ['6588', 'Alte cheltuieli de exploatare', 'expense'],
  rounding_gain: ['7588', 'Alte venituri din exploatare', 'revenue'],
} as const;
export type Purpose = keyof typeof PURPOSES;

/** What a person should look at, though the entry is posted. */
export type Check = 'account' | 'reverse_charge' | 'foreign_vat' | 'advance' | 'amounts' | 'vat_timing' | 'till_vat' | 'receipt_vat';
/** How the firm itself stands with VAT: not registered, registered, on collection. */
export type FirmVat = 'none' | 'normal' | 'cash';
export type Kind = 'sale' | 'credit_note' | 'receipt' | 'purchase' | 'payment' | 'cost_of_goods' | 'revaluation' | 'till' | 'expenses' | 'payroll';

export interface Line {
  to: Purpose;
  /** Cents of lei: a debit is positive, a credit negative. */
  amount: number;
  /** Cents of the document's own currency, when it is not lei. */
  foreign?: number;
  /** An account chosen for this line alone, before the one of its purpose. */
  account?: string;
  note?: string;
  /** What the VAT is for, as on a line booked by hand (`VAT_KINDS`), and what it is of, in cents: the return reads both. */
  vat?: { kind: string; base: number };
}

/** How much of the VAT of what was bought is taken back: all, half (cars, Cod fiscal art. 298) or none. */
export type Deduct = 'full' | 'half' | 'none';
const LOST: Record<Deduct, number> = { full: 0, half: 0.5, none: 1 };
/** How D406 knows the line: the VAT that is part of the cost. */
export const NOT_DEDUCTED = 'TVA nedeductibilă';

/** A part of a supplier's invoice, on an account of its own. */
export interface Bought {
  account?: string;
  /** That account's number, once it is known. */
  code?: string;
  /** Without VAT, in the invoice's currency. */
  base: number;
  rate: number;
  deduct: Deduct;
  /** Where the buyer owes the VAT: at 11%, not at the standard rate. */
  reduced?: boolean;
}

export interface Entry {
  key: string;
  kind: Kind;
  date: string;
  number: string;
  partner: string;
  /** Cents of the document's currency. */
  total: number;
  currency: string;
  rate: number;
  description: string;
  lines: Line[];
  check?: Check;
  /** VAT the firm does not take back: the invoice's, and what it owes itself by reverse charge. */
  lost?: { vat: number; self: number };
  /** Why it cannot be posted: there is no rate for its day. */
  problem?: string;
}

/** Lei for one unit of a currency on a day, or null while nobody recorded it. */
export type RateAt = (currency: string, date: string) => number | null;

// The standard rate since 1 August 2025 (Legea 141/2025), for a buyer who owes the VAT the invoice leaves out.
export const STANDARD_VAT = 21;
export const REDUCED_VAT = 11;
/** `of` cents that the buyer owes VAT on, by the rate it is owed at: what the invoice leaves without VAT, by its parts. */
export function byOwnRate(of: number, bought: Bought[]): [rate: number, base: number][] {
  const own = bought.some((b) => b.rate === 0 && b.base !== 0) ? bought.filter((b) => b.rate === 0) : bought;
  const out = new Map<number, number>();
  for (const [b, part] of share(of, own.map((b) => [b, b.base]))) {
    const rate = b.reduced ? REDUCED_VAT : STANDARD_VAT;
    out.set(rate, (out.get(rate) ?? 0) + part);
  }
  return [...out].sort(([a], [b]) => b - a);
}
export const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE EL GR HU IE IT LV LT LU MT NL PL PT SK SI ES SE XI'.split(' '));

/** Whole cents, half away from zero: 1.005 is 101, and a credit note rounds as its invoice does. */
export const toCents = (v: unknown): number => {
  const x = Number(v ?? 0) * 100;
  return Math.sign(x) * Math.round(Math.abs(x) + 1e-6) || 0;
};
export const times = (cents: number, rate: number) => toCents((cents * rate) / 100);
const day = (v: unknown) => String(v ?? '').slice(0, 10);
const text = (v: unknown) => String(v ?? '').trim();

/** `total` shared by weight, to the cent: the last share takes what rounding left. */
export function share<T>(total: number, of: [T, number][]): [T, number][] {
  const sum = of.reduce((s, [, w]) => s + w, 0);
  let left = total;
  return of.map(([what, w], i) => {
    const part = i === of.length - 1 || sum === 0 ? left : Math.round((total * w) / sum);
    left -= part;
    return [what, part];
  });
}

/**
 * What is still open on an invoice, moved on by each settlement: the amount in
 * its currency, the same at the invoice's rate, and the VAT that waits for the
 * money. The settlement that closes it takes all that is left of each.
 */
class Balance {
  constructor(
    private open: number,
    private lei: number,
    private pending: number,
    private rate: number,
  ) {}

  get openAmount(): number {
    return this.open;
  }

  settle(amount: number): { lei: number; vat: number } {
    const same = Math.sign(this.open) === Math.sign(amount);
    const covers = !same ? 0 : Math.abs(amount) >= Math.abs(this.open) ? this.open : amount;
    const part = (x: number) => (covers === 0 ? 0 : covers === this.open ? x : Math.round((x * covers) / this.open));
    const vat = part(this.pending);
    // What goes past the balance (a credit note took it first) is at the invoice's own rate.
    const lei = part(this.lei) + times(amount - covers, this.rate);
    this.open -= amount;
    this.lei -= lei;
    this.pending -= vat;
    return { lei, vat };
  }

  /** A credit note takes from the invoice; its VAT comes first out of what is not due yet (Cod fiscal art. 282 alin. (10)). */
  reduce(amount: number, lei: number, vat: number): number {
    const fromPending = Math.min(vat, Math.max(this.pending, 0));
    this.open -= amount;
    this.lei -= lei;
    this.pending -= fromPending;
    return fromPending;
  }

  /** What is open at another rate: how many lei it is worth more. */
  revalue(rateAt: () => number | null): number | null {
    const rate = this.open === 0 ? 0 : rateAt();
    if (rate === null) return null;
    const more = times(this.open, rate) - this.lei;
    this.lei += more;
    return more;
  }
}

/** The months to revalue: from the day posting starts to the last day of the last month that is over. */
export interface Months {
  from: string;
  until: string;
}
/** The last day of the month a date is in. */
export const monthEnd = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).toISOString().slice(0, 10);
/** The month ends from `from` to `until`. */
export function monthEnds(from: string, until: string): string[] {
  const out: string[] = [];
  for (let end = monthEnd(from); end <= until; ) {
    out.push(end);
    const next = new Date(`${end}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    end = monthEnd(next.toISOString().slice(0, 10));
  }
  return out;
}
/** The days a document in another currency is revalued on: the one before posting starts is in the opening balances already. */
export function revaluedOn(issued: string, { from, until }: Months): string[] {
  const ends = monthEnds(issued, until);
  return ends.slice(Math.max(0, ends.filter((e) => e < from).length - 1));
}

/**
 * At the end of each month what is owed in another currency is worth its rate of
 * that day, and the difference is income or expense (OMFP 1802/2014). Each entry
 * is worked out before the first movement after its day, so a payment later
 * settles against the last of them.
 */
function revaluation(balance: Balance, o: { currency: string; number: string; partner: string; key: string; way: 'in' | 'out'; owner?: Purpose; issued: string; months?: Months; rateAt: RateAt }, out: Entry[]) {
  const ends = o.currency !== 'RON' && o.months ? revaluedOn(o.issued, o.months) : [];
  let gap: string | null = null;
  return (before?: string) => {
    while (ends[0] && (!before || ends[0] < before)) {
      const date = ends.shift() as string;
      const amount = balance.openAmount;
      const more = balance.revalue(() => o.rateAt(o.currency, date));
      // Without the rate the opening balance was drawn up at, what came since is not known.
      if (more === null && date < (o.months as Months).from) gap = date;
      if (more === 0 && !gap) continue;
      const sign = o.way === 'in' ? 1 : -1;
      const gain = sign * (more ?? 0);
      out.push({
        key: `revaluation:${o.key}:${date}`,
        kind: 'revaluation',
        date,
        number: o.number,
        partner: o.partner,
        total: amount,
        currency: o.currency,
        rate: o.rateAt(o.currency, date) ?? 1,
        description: `Reevaluare ${o.way === 'in' ? 'factura' : 'factură furnizor'} ${o.number}, ${o.partner}`,
        lines: drop0([
          { to: o.owner ?? 'customers', amount: gain },
          { to: gain > 0 ? 'rate_gain' : 'rate_loss', amount: -gain },
        ]),
        ...(more === null || gap ? { problem: noRate(o.currency, gap ?? date) } : {}),
      });
    }
  };
}

const byDate = (field: string) => (a: Row, b: Row) =>
  day(a[field]).localeCompare(day(b[field])) || text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id));

/** The rates the VAT return has a row for. */
const SOLD: Record<number, string> = { 21: 'sold_21', 11: 'sold_11', 9: 'sold_9' };

const RECEIVED: Record<string, Purpose> = { transfer: 'bank', cash: 'cash', card: 'card', check: 'cheques' };
const PAID: Record<string, Purpose> = { transfer: 'bank', cash: 'cash', card: 'bank' };
/** Where the money is. A set-off, or a method that says nothing, waits in the clearing account for its other half. */
function moneyIn(method: unknown, of: Record<string, Purpose>, currency: string): Purpose {
  const to = of[text(method)] ?? 'clearing';
  if (currency === 'RON' || (to !== 'bank' && to !== 'cash')) return to;
  return to === 'bank' ? 'bank_currency' : 'cash_currency';
}

const drop0 = (lines: Line[]) => lines.filter((l) => l.amount !== 0);

/** One payment: the money, the partner's account at the invoice's rate, the rate difference, and the VAT that falls due. */
function settlement(o: {
  way: 'in' | 'out';
  amount: number;
  currency: string;
  rate: number | null;
  closed: { lei: number; vat: number };
  money: Purpose;
  partner: Purpose;
}): Line[] {
  const sign = o.way === 'in' ? 1 : -1;
  const lei = o.currency === 'RON' ? o.amount : times(o.amount, o.rate ?? 0);
  const foreign = o.currency === 'RON' ? {} : { foreign: o.amount };
  // More lei received than the invoice was booked at is a gain; more paid is a loss.
  const gain = sign * (lei - o.closed.lei);
  return drop0([
    { to: o.money, amount: sign * lei, ...foreign },
    { to: o.partner, amount: -sign * o.closed.lei, ...foreign },
    { to: gain > 0 ? 'rate_gain' : 'rate_loss', amount: -gain },
    { to: 'vat_pending', amount: sign * o.closed.vat },
    { to: o.way === 'in' ? 'vat_collected' : 'vat_deductible', amount: -sign * o.closed.vat },
  ]);
}

const noRate = (currency: string, date: string) =>
  `No exchange rate from ${currency} to RON for ${date}: record it in Exchange rates.`;

export interface Sale {
  invoice: Row;
  /** What each line adds to the invoice's base, and whether it sells goods, or is an advance or takes one off. */
  lines: { base: number; goods: boolean; advance?: boolean }[];
  notes: Row[];
  payments: Row[];
}

const creditNote = (n: Row, to: { revenue: [Purpose, number][]; rate: number; pending: number }): Entry => {
  const currency = text(n.currency) || 'RON';
  const total = toCents(n.total);
  const lei = times(total, to.rate);
  const vat = times(toCents(n.tax_amount), to.rate);
  return {
    key: `credit_notes:${n.id}`,
    kind: 'credit_note',
    date: day(n.issue_date),
    number: text(n.number),
    partner: text(n.client_name),
    total,
    currency,
    rate: to.rate,
    description: `Notă de credit ${text(n.number)}, ${text(n.client_name)}`,
    lines: drop0([
      ...share(lei - vat, to.revenue).map(([p, amount]) => ({ to: p, amount })),
      { to: 'vat_pending', amount: to.pending },
      { to: 'vat_collected', amount: vat - to.pending },
      { to: 'customers', amount: -lei, ...(currency === 'RON' ? {} : { foreign: total }) },
    ]),
  };
};

/** A credit note that names no invoice, at the rate of its day. */
export function looseNote(n: Row, rateAt: RateAt): Entry {
  const currency = text(n.currency) || 'RON';
  const rate = currency === 'RON' ? 1 : rateAt(currency, day(n.issue_date));
  const e = creditNote(n, { revenue: [['sales_services', 1]], rate: rate ?? 1, pending: 0 });
  return rate ? e : { ...e, problem: noRate(currency, e.date) };
}

/**
 * An issued invoice with its credit notes and the money received on it. A
 * proforma sells nothing: what is paid on it is an advance. A cancelled invoice
 * asks for no entry; money already received on it stays received.
 */
export function saleEntries({ invoice: i, lines, notes, payments }: Sale, rateAt: RateAt, months?: Months): Entry[] {
  const currency = text(i.currency) || 'RON';
  const rate = currency === 'RON' ? 1 : Number(i.exchange_rate) || 1;
  const number = text(i.number);
  const partner = text(i.client_name);
  const sells = i.doc_type === 'invoice' && i.status !== 'cancelled';
  const total = toCents(i.total);
  const lei = times(total, rate);
  const charged = i.vat_regime == null || i.vat_regime === 'standard' || i.vat_regime === 'vat_on_collection';
  const cash = i.vat_regime === 'vat_on_collection';
  const vat = !charged ? 0 : currency !== 'RON' && i.tax_amount_ron != null ? toCents(i.tax_amount_ron) : times(toCents(i.tax_amount), rate);

  const sold = lines.filter((l) => !l.advance);
  const goods = sold.reduce((s, l) => s + (l.goods ? l.base : 0), 0);
  const services = sold.reduce((s, l) => s + (l.goods ? 0 : l.base), 0);
  // An advance is owed to the client until the goods are: its base waits in 419, and the final invoice takes it out.
  const advances = lines.filter((l) => l.advance);
  const onlyAdvance = advances.length > 0 && sold.length === 0;
  const advanced = onlyAdvance ? 0 : times(toCents(advances.reduce((s, l) => s + l.base, 0) * (1 - Number(i.discount_percent ?? 0) / 100)), rate);
  const parts: [Purpose, number][] = [['sales_goods', goods], ['sales_services', services]];
  const kept = parts.filter(([, w]) => w !== 0);
  // Weights that cancel out (goods returned against a service) cannot share a sum.
  const revenue: [Purpose, number][] = onlyAdvance ? [['advances', 1]] : kept.length && goods + services !== 0 ? kept : [['sales_services', 1]];

  const out: Entry[] = [];
  const base = { currency, number, partner };
  if (sells) {
    out.push({
      ...base,
      key: `invoices:${i.id}`,
      kind: 'sale',
      date: day(i.issue_date),
      total,
      rate,
      description: `Factura ${number}, ${partner}`,
      lines: drop0([
        { to: 'customers', amount: lei, ...(currency === 'RON' ? {} : { foreign: total }) },
        ...share(lei - vat - advanced, revenue).map(([p, amount]) => ({ to: p, amount: -amount })),
        { to: 'advances', amount: -advanced },
        { to: cash ? 'vat_pending' : 'vat_collected', amount: -vat },
      ]),
      // A reversal of an invoice on collection: how much of its VAT was already due is not on the document.
      ...(cash && total < 0 ? { check: 'vat_timing' as const } : {}),
    });
  }

  const balance = new Balance(total, lei, sells && cash ? vat : 0, rate);
  const moves = [
    ...notes.map((n) => ({ n, date: n.issue_date, created_at: n.created_at, id: n.id })),
    ...payments.map((p) => ({ p, date: p.payment_date, created_at: p.created_at, id: p.id })),
  ].sort(byDate('date')) as { n?: Row; p?: Row }[];
  const own = new Set(notes.map((n) => text(n.id)));
  const revalue = revaluation(balance, { ...base, key: `invoices:${i.id}`, way: 'in', issued: day(i.issue_date), months: sells ? months : undefined, rateAt }, out);
  for (const { n, p } of moves) {
    revalue(day(n ? n.issue_date : p?.payment_date));
    if (n) {
      const total = toCents(n.total);
      const vat = times(toCents(n.tax_amount), rate);
      const pending = balance.reduce(total, times(total, rate), vat);
      out.push(creditNote(n, { revenue, rate, pending }));
      continue;
    }
    if (!p) continue;
    // The note was taken off when it was issued.
    if (p.payment_method === 'credit_note' && own.has(text(p.credit_note_id))) continue;
    const amount = toCents(p.amount);
    const date = day(p.payment_date);
    const closed = balance.settle(amount);
    const receipt = {
      ...base,
      key: `invoice_payments:${p.id}`,
      kind: 'receipt' as const,
      date,
      total: amount,
      rate,
      description: `Încasare factura ${number}, ${partner}`,
    };
    if (p.payment_method === 'credit_note') {
      // Another invoice's note settles this one: no money moves, but the VAT falls due.
      if (closed.vat) out.push({ ...receipt, lines: [{ to: 'vat_pending', amount: closed.vat }, { to: 'vat_collected', amount: -closed.vat }] });
      continue;
    }
    const today = currency === 'RON' ? 1 : rateAt(currency, date);
    const advance = i.doc_type === 'proforma';
    out.push({
      ...receipt,
      ...(advance ? { description: `Avans pe proforma ${number}, ${partner}`, check: 'advance' as const } : {}),
      rate: today ?? rate,
      lines: settlement({
        way: 'in',
        amount,
        currency,
        rate: today,
        // An advance is worth what the bank received.
        closed: advance ? { lei: times(amount, today ?? 0), vat: 0 } : closed,
        money: moneyIn(p.payment_method, RECEIVED, currency),
        partner: advance ? 'advances' : 'customers',
      }),
      ...(today ? {} : { problem: noRate(currency, date) }),
    });
  }
  revalue();
  return out;
}

/** A supplier's invoice or credit note (kept negative) with what was paid on it. */
export function purchaseEntries(
  { invoice: i, payments, bought = [{ base: 1, rate: 1, deduct: 'full' }] }: { invoice: Row; payments: Row[]; bought?: Bought[] },
  firm: FirmVat,
  rateAt: RateAt,
  months?: Months,
): Entry[] {
  const currency = text(i.currency) || 'RON';
  const date = day(i.issue_date);
  const number = text(i.number);
  const partner = text(i.supplier_name);
  const country = (text(i.supplier_country) || 'RO').toUpperCase();
  const stated = toCents(i.vat_total);
  // The rate the invoice states, by itself or through its VAT in lei; else the day's.
  const rate =
    currency === 'RON' ? 1 : Number(i.exchange_rate) || (stated && Number(i.vat_total_ron) ? Number(i.vat_total_ron) / Number(i.vat_total) : 0) || rateAt(currency, date);
  const r = rate ?? 0;
  const vatLei = currency !== 'RON' && i.vat_total_ron != null ? toCents(i.vat_total_ron) : times(stated, r);
  const total = toCents(i.total);
  const payable = toCents(i.payable ?? i.total);
  const prepaid = toCents(i.prepaid);
  // What the supplier rounded the total by, so that paying the invoice closes its account.
  const rounding = payable - (total - prepaid);
  const small = Math.abs(rounding) <= 100;
  const owed = total + (small ? rounding : 0);
  const totalLei = times(total, r);
  const owedLei = times(owed, r);

  // VAT is taken back only by a firm registered for it, and only Romanian VAT; any other is part of the cost.
  const deducts = firm !== 'none' && country === 'RO';
  const vat = deducts ? vatLei : 0;
  const breakdown = (Array.isArray(i.vat_breakdown) ? i.vat_breakdown : []) as Row[];
  const reversed = breakdown.filter((b) => b.category === 'AE' || b.category === 'K').reduce((s, b) => s + toCents(b.base), 0);
  const fromEu = country !== 'RO' && EU.has(country) && stated === 0 ? total : 0;
  const self = firm === 'none' ? 0 : times(Math.round(byOwnRate(reversed || fromEu, bought).reduce((s, [rate, part]) => s + part * rate, 0) / 100), r);

  // Each part's cost, and the VAT on it that is not taken back.
  const some = (weights: number[]) => (weights.some((w) => w !== 0) ? weights : bought.map((b) => b.base));
  const spread = (whole: number, weights: number[]) => share(whole, some(weights).map((w, k) => [k, w])).map(([, part]) => part);
  const costs = spread(totalLei - vat, bought.map((b) => b.base * (deducts ? 1 : 1 + b.rate / 100)));
  const vats = spread(vat, bought.map((b) => b.base * b.rate));
  const own = bought.map((b) => b.base * (b.reduced ? REDUCED_VAT : STANDARD_VAT));
  const owes = spread(self, bought.some((b) => b.rate === 0 && b.base !== 0) ? own.map((w, k) => (bought[k]?.rate === 0 ? w : 0)) : own);
  const lost = { vat: 0, self: 0 };
  const cost: Line[] = [];
  const add = ({ amount, ...l }: Line) => {
    const same = cost.find((c) => c.to === l.to && c.account === l.account && c.note === l.note);
    if (same) same.amount += amount;
    else cost.push({ amount, ...l });
  };
  bought.forEach((b, k) => {
    const own = b.account ? { account: b.account } : {};
    add({ to: 'purchases', amount: costs[k] as number, ...own });
    const ofVat = Math.round((vats[k] as number) * LOST[b.deduct]);
    const ofSelf = Math.round((owes[k] as number) * LOST[b.deduct]);
    lost.vat += ofVat;
    lost.self += ofSelf;
    // In the cost of assets and stocks (OMFP 1802/2014, cost of acquisition); of anything else, an expense by itself.
    const inCost = /^[23]/.test(b.code ?? '');
    add({ to: inCost ? 'purchases' : 'vat_not_deducted', amount: ofVat + ofSelf, ...(inCost ? own : {}), note: NOT_DEDUCTED });
  });
  const taken = vat - lost.vat;
  const waits = taken !== 0 && (firm === 'cash' || Boolean(i.vat_on_collection));
  // Owed for assets when most of it is for assets.
  const main = bought.reduce((a, b) => (Math.abs(b.base) > Math.abs(a.base) ? b : a));
  const owner: Purpose = /^2/.test(main.code ?? '') ? 'asset_suppliers' : 'suppliers';

  const check: Check | undefined = self
    ? 'reverse_charge'
    : country !== 'RO' || reversed
      ? 'foreign_vat'
      : prepaid !== 0 || !small
        ? 'amounts'
        : undefined;
  const base = { currency, number, partner };
  const credit = i.doc_type === 'credit_note';
  const named = `${credit ? 'notă de credit' : 'factură'} furnizor ${number}, ${partner}`;
  const out: Entry[] = [
    {
      ...base,
      key: `purchase_invoices:${i.id}`,
      kind: 'purchase',
      date,
      total,
      rate: r || 1,
      description: `Primire ${named}`,
      lines: drop0([
        ...cost,
        { to: waits ? 'vat_pending' : 'vat_deductible', amount: taken },
        { to: 'vat_deductible', amount: self - lost.self },
        { to: 'vat_collected', amount: -self },
        { to: owedLei > totalLei ? 'rounding_loss' : 'rounding_gain', amount: owedLei - totalLei },
        { to: owner, amount: -owedLei, ...(currency === 'RON' ? {} : { foreign: owed }) },
      ]),
      ...(check ? { check } : {}),
      ...(lost.vat || lost.self ? { lost } : {}),
      ...(rate ? {} : { problem: noRate(currency, date) }),
    },
  ];
  const balance = new Balance(payable, times(payable, r), waits ? taken : 0, r);
  const revalue = revaluation(balance, { ...base, key: `purchase_invoices:${i.id}`, way: 'out', owner, issued: date, months: rate ? months : undefined, rateAt }, out);
  for (const p of [...payments].sort(byDate('payment_date'))) {
    const amount = toCents(p.amount);
    const paidOn = day(p.payment_date);
    revalue(paidOn);
    const today = currency === 'RON' ? 1 : rateAt(currency, paidOn);
    out.push({
      ...base,
      key: `purchase_payments:${p.id}`,
      kind: 'payment',
      date: paidOn,
      total: amount,
      rate: today ?? 1,
      description: `Plată ${named}`,
      lines: settlement({
        way: 'out',
        amount,
        currency,
        rate: today,
        closed: balance.settle(amount),
        money: moneyIn(p.payment_method, PAID, currency),
        partner: owner,
      }),
      ...(rate && today ? {} : { problem: noRate(currency, rate ? paidOn : date) }),
    });
  }
  revalue();
  return out;
}

/** Money kept in another currency, at the rate of a month's last day. */
export function balanceEntry(purpose: 'bank_currency' | 'cash_currency', currency: string, date: string, held: { foreign: number; lei: number }, rateAt: RateAt): Entry {
  const rate = held.foreign === 0 ? 0 : rateAt(currency, date);
  const more = rate === null ? 0 : times(held.foreign, rate) - held.lei;
  return {
    key: `balances:${purpose}:${currency}:${date}`,
    kind: 'revaluation',
    date,
    number: '',
    partner: '',
    total: held.foreign,
    currency,
    rate: rate || 1,
    description: `Reevaluare ${purpose === 'bank_currency' ? 'disponibil la bancă' : 'casă'} în ${currency} la ${date}`,
    lines: more === 0 ? [] : [{ to: purpose, amount: more, foreign: 0 }, { to: more > 0 ? 'rate_gain' : 'rate_loss', amount: -more }],
    ...(rate === null ? { problem: noRate(currency, date) } : {}),
  };
}

/** What moved in stock and changes what the goods sold cost; the rest is a transfer, or a purchase its invoice posts. */
export const COSTED = ['out', 'return', 'adjustment'];

/**
 * A day's goods out of stock at what they cost, less what customers returned and
 * what a count found over. `costOf` answers for a movement recorded without a
 * cost: what the product costs now, or null while nobody said.
 */
export function goodsEntry(date: string, moves: Row[], costOf: (product: string) => number | null, nameOf: (product: string) => string): Entry {
  let cost = 0;
  const missing = new Set<string>();
  for (const m of moves) {
    const unit = m.unit_cost == null ? costOf(String(m.product_id)) : Number(m.unit_cost);
    if (unit === null) missing.add(nameOf(String(m.product_id)));
    else cost += (m.type === 'out' ? 1 : -1) * Number(m.quantity) * unit;
  }
  const amount = toCents(cost);
  return {
    key: `stock_movements:${date}`,
    kind: 'cost_of_goods',
    date,
    number: '',
    partner: '',
    total: amount,
    currency: 'RON',
    rate: 1,
    description: `Descărcare de gestiune ${date}`,
    lines: amount === 0 ? [] : [{ to: 'cost_of_goods', amount }, { to: 'stock', amount: -amount }],
    ...(missing.size ? { problem: `Fill in the cost price, in Inventory, of: ${[...missing].sort().join(', ')}.`.slice(0, 500) } : {}),
  };
}

export interface Till {
  /** The session, with the firm's day it was closed on. */
  session: Row;
  date: string;
  /** Its orders with their lines; one refunded is left out, since a refund is given while the till is open. */
  orders: { order: Row; lines: Row[] }[];
  /** Whether a line is a service; what names no product is goods. */
  service: (line: Row) => boolean;
  /** A firm that is not registered has no VAT to look at. */
  registered: boolean;
}

/**
 * What a till sold until it was closed (its Z report): the money by how it was
 * paid, the income and its VAT by rate. A discount for loyalty points lowers
 * the price, so the base and the VAT of each line of its order (Cod fiscal art. 286).
 */
export function tillEntry({ session, date, orders, service, registered }: Till): Entry {
  const money = new Map<Purpose, number>();
  const sold = new Map<string, { to: Purpose; rate: number; base: number; vat: number }>();
  for (const { order, lines } of orders) {
    if (order.status !== 'paid') continue;
    const to = moneyIn(order.payment_method, RECEIVED, 'RON');
    money.set(to, (money.get(to) ?? 0) + toCents(order.total));
    const discount = toCents(order.loyalty_discount);
    for (const [l, off] of share(discount, lines.map((l) => [l, toCents(l.total)]))) {
      const rate = Number(l.tax_rate ?? 0);
      const whole = toCents(l.total);
      // As the till worked it out: a line is rounded without VAT, then its VAT.
      const net = toCents(Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount ?? 0) / 100));
      const offVat = Math.round((off * rate) / (100 + rate));
      const of: Purpose = service(l) ? 'sales_services' : 'sales_goods';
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
    kind: 'till',
    date,
    number: name,
    partner: '',
    total: [...money.values()].reduce((s, x) => s + x, 0),
    currency: 'RON',
    rate: 1,
    description: `Vânzări casa de marcat ${name ? `${name}, ` : ''}${date}`,
    lines: drop0([
      ...[...money].map(([to, amount]) => ({ to, amount })),
      ...groups.flatMap((g): Line[] => {
        const kind = SOLD[g.rate];
        return [
          { to: g.to, amount: -g.base },
          { to: 'vat_collected', amount: -g.vat, ...(kind ? { vat: { kind, base: g.base } } : {}) },
        ];
      }),
    ]),
    ...(unknown ? { check: 'till_vat' } : {}),
  };
}

export interface Claim {
  report: Row;
  /** The firm's day it was approved on. */
  date: string;
  expenses: Row[];
  trips: Row[];
  perDiem: Row[];
  paid: Row[];
  /** Whether the firm is registered for VAT, or null while its details are not filled in. */
  registered: boolean | null;
}

const SPENT: Record<string, Purpose> = { travel: 'travel', meals: 'travel', accommodation: 'travel', entertainment: 'protocol', fuel: 'fuel', supplies: 'supplies' };

/** The rate of a receipt's VAT, when it is all at one the firm takes back. */
const rateOf = (whole: number, vat: number) => [21, 11].find((r) => Math.abs(vat - (whole * r) / (100 + r)) <= 2);

/**
 * An approved expense report, and what was paid back on it: the costs, and what
 * the firm owes the employee (4281). What the firm paid itself waits in the
 * clearing account for its line in the bank statement. VAT is taken back from
 * receipts in lei, half of it for fuel (Cod fiscal art. 298).
 */
export function claimEntries({ report: r, date, expenses, trips, perDiem, paid, registered }: Claim, rateAt: RateAt): Entry[] {
  const currency = text(r.currency) || 'RON';
  const partner = text(r.claimant);
  const number = text(r.title).slice(0, 100);
  const costs: Line[] = [];
  let own = 0;
  let asked = false;
  const add = ({ amount, ...l }: Line) => {
    const same = costs.find((c) => c.to === l.to && c.note === l.note && c.vat?.kind === l.vat?.kind && !c.vat === !l.vat);
    if (!same) return costs.push({ amount, ...l });
    same.amount += amount;
    if (same.vat && l.vat) same.vat.base += l.vat.base;
  };
  // A cost and the VAT on it are kept by rate, so that the VAT is on the line of its base.
  const taken = new Map<string, { to: Purpose; kind: string; base: number; vat: number }>();
  for (const e of expenses) {
    const whole = toCents(Number(e.amount ?? 0) * Number(e.exchange_rate ?? 1));
    const vat = toCents(e.tax_amount);
    const to = SPENT[text(e.category)] ?? 'purchases';
    if (e.is_reimbursable === false) own += whole;
    if (vat !== 0 && registered !== false) asked = true;
    const rate = registered && vat !== 0 && currency === 'RON' && (text(e.currency) || 'RON') === 'RON' ? rateOf(whole, vat) : undefined;
    if (!rate) {
      add({ to, amount: whole });
      continue;
    }
    const lost = to === 'fuel' ? vat - Math.round(vat / 2) : 0;
    const lostBase = to === 'fuel' ? whole - vat - Math.round((whole - vat) / 2) : 0;
    if (lost) {
      add({ to, amount: lostBase, note: NOT_DEDUCTED });
      add({ to: 'vat_not_deducted', amount: lost, note: NOT_DEDUCTED });
    }
    const kind = `bought_${rate}`;
    const had = taken.get(`${to}:${kind}`) ?? { to, kind, base: 0, vat: 0 };
    had.base += whole - vat - lostBase;
    had.vat += vat - lost;
    taken.set(`${to}:${kind}`, had);
  }
  const road = trips.reduce((s, m) => s + toCents(Number(m.distance_km) * Number(m.rate_per_km)), 0);
  const days = perDiem.reduce((s, p) => s + toCents(toCents((Number(p.rate) * Number(p.day_percent ?? 100)) / 100) / 100 - Number(p.meals_deducted ?? 0)), 0);
  if (road + days) add({ to: 'travel', amount: road + days });
  for (const t of taken.values()) {
    costs.push({ to: t.to, amount: t.base }, { to: 'vat_deductible', amount: t.vat, vat: { kind: t.kind, base: t.base } });
  }

  const total = costs.reduce((s, { amount }) => s + amount, 0);
  const rate = currency === 'RON' ? 1 : rateAt(currency, date);
  const totalLei = times(total, rate ?? 0);
  const owedLei = times(total - own, rate ?? 0);
  const base = { currency, number, partner };
  const named = `${number}${partner ? `, ${partner}` : ''}`;
  const out: Entry[] = [
    {
      ...base,
      key: `expense_reports:${r.id}`,
      kind: 'expenses',
      date,
      total,
      rate: rate || 1,
      description: `Decont ${named}`,
      lines: drop0([
        ...share(totalLei, costs.map((l) => [l, l.amount])).map(([l, amount]) => ({ ...l, amount })),
        { to: 'employees', amount: -owedLei, ...(currency === 'RON' ? {} : { foreign: total - own }) },
        { to: 'clearing', amount: owedLei - totalLei },
      ]),
      ...(asked ? { check: 'receipt_vat' } : {}),
      ...(!rate
        ? { problem: noRate(currency, date) }
        : asked && registered === null
          ? { problem: 'Fill in the company details in Invoicing: whether the firm is registered for VAT decides how its expenses are posted.' }
          : {}),
    },
  ];
  const balance = new Balance(total - own, owedLei, 0, rate ?? 0);
  for (const p of [...paid].sort(byDate('payment_date'))) {
    const amount = toCents(p.amount);
    const paidOn = day(p.payment_date);
    const today = currency === 'RON' ? 1 : rateAt(currency, paidOn);
    out.push({
      ...base,
      key: `expense_reimbursements:${p.id}`,
      kind: 'payment',
      date: paidOn,
      total: amount,
      rate: today ?? 1,
      description: `Plată decont ${named}`,
      lines: settlement({ way: 'out', amount, currency, rate: today, closed: balance.settle(amount), money: moneyIn(p.payment_method, PAID, currency), partner: 'employees' }),
      ...(rate && today ? {} : { problem: noRate(currency, rate ? paidOn : date) }),
    });
  }
  return out;
}

export interface Payroll {
  period: Row;
  /** The last day of the month, and the day the salaries were marked as paid, by the firm's calendar. */
  date: string;
  paidOn: string | null;
  slips: Row[];
  /** What the health fund gives back of the sick leave, and the advances among the deductions, for the month. */
  fund: number;
  advances: number;
}

/**
 * A month of salaries, as one entry of totals, without names.
 * What is withheld from a person is taken from the salary and from the sick
 * leave by their share, so that 421 and 423 are left with what is paid. Meal
 * vouchers are given, not paid: they leave 5328, where their purchase put them.
 */
export function payrollEntries({ period: p, date, paidOn, slips, fund, advances }: Payroll): Entry[] {
  const sum = { salary: 0, sick: 0, net: 0, sickNet: 0, vouchers: 0, pension: 0, health: 0, tax: 0, deductions: 0, employerPension: 0, employerHealth: 0, insurance: 0 };
  for (const s of slips) {
    const salary = ['gross_salary', 'overtime_amount', 'night_shift_bonus', 'taxable_bonuses', 'untaxed_bonuses'].reduce((t, k) => t + toCents(s[k]), 0);
    const sick = toCents(s.sick_leave_amount);
    const [pension, health, tax, deductions] = [toCents(s.cas_employee), toCents(s.cass_employee), toCents(s.income_tax), toCents(s.deductions)];
    const [, ofSick] = share(pension + health + tax + deductions, [['salary', salary], ['sick', sick]]).map(([, part]) => part) as [number, number];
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
  // Whole cents from here on.
  const { salary, sick, net, sickNet, vouchers, pension, health, tax, deductions, employerPension, employerHealth, insurance } = sum;
  const number = `${String(p.month).padStart(2, '0')}/${p.year}`;
  const base = { number, partner: '', currency: 'RON', rate: 1 };
  const fromSick = sick - sickNet;
  const taken = pension + health + tax + deductions;
  const out: Entry[] = [
    {
      ...base,
      key: `payroll_periods:${p.id}`,
      kind: 'payroll',
      date,
      total: salary + sick + vouchers,
      description: `Salarii ${number}`,
      lines: drop0([
        { to: 'salaries', amount: salary },
        { to: 'salaries_owed', amount: -salary },
        { to: 'sick_pay', amount: sick - fund },
        { to: 'sick_fund', amount: fund },
        { to: 'sick_owed', amount: -sick },
        { to: 'meal_vouchers', amount: vouchers },
        { to: 'vouchers_held', amount: -vouchers },
        { to: 'salaries_owed', amount: taken - fromSick, note: 'Rețineri' },
        { to: 'sick_owed', amount: fromSick, note: 'Rețineri' },
        { to: 'pension', amount: -pension },
        { to: 'health', amount: -health },
        { to: 'salary_tax', amount: -tax },
        { to: 'salary_advances', amount: -advances },
        { to: 'withheld', amount: advances - deductions },
        { to: 'pension_cost', amount: employerPension },
        { to: 'pension', amount: -employerPension, note: 'Angajator' },
        { to: 'health_cost', amount: employerHealth },
        { to: 'health', amount: -employerHealth, note: 'Angajator' },
        { to: 'work_insurance_cost', amount: insurance },
        { to: 'work_insurance', amount: -insurance },
      ]),
    },
  ];
  if (paidOn) {
    out.push({
      ...base,
      key: `payroll_paid:${p.id}`,
      kind: 'payment',
      date: paidOn,
      total: net,
      description: `Plată salarii ${number}`,
      lines: drop0([
        { to: 'salaries_owed', amount: net - sickNet },
        { to: 'sick_owed', amount: sickNet },
        { to: 'bank', amount: -net },
      ]),
    });
  }
  return out;
}
