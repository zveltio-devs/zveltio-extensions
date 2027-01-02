// What each document adds to the VAT return (form 300), and when. The amounts
// that fall due are read from the document's own entries (`entries.ts`), so the
// return and the books cannot disagree about a cent; what the entries do not
// say, the base and the rate, comes from the document. No reads, no writes.
//
// The rows and what goes in them: OPANAF 174/2026, annex 2.
import { type Bought, EU, type Entry, type FirmVat, type RateAt, type Row, type Sale, STANDARD_VAT, byOwnRate, looseNote, purchaseEntries, saleEntries, share, times, toCents } from './entries.js';

/** What a person should look at before the return is filed. */
export type Note =
  | 'no_rate'
  | 'advance'
  | 'vat_timing'
  | 'exemption'
  | 'foreign_client'
  | 'zero_rate'
  | 'goods_or_services'
  | 'import'
  | 'not_in_books'
  | 'reverse_charge';

/** One document's part in one row of the return, in cents of lei. */
export interface Part {
  key: string;
  /** When the VAT falls due (Cod fiscal art. 282). */
  date: string;
  number: string;
  partner: string;
  /** The row of the form; a correction of an earlier return is moved to its own row by `corrections`. */
  row: string;
  /** The row it was first due in, when `row` is a row for corrections. */
  of?: string;
  base: number;
  vat: number;
}
export interface Noted {
  note: Note;
  key: string;
  date: string;
  number: string;
  partner: string;
  amount: number;
}
/** VAT that waits for the money: rows A and B of the return. */
export interface Waiting {
  side: 'sales' | 'purchases';
  date: string;
  /** The movements of what waits: the document itself, then each payment and credit note. */
  moves: { date: string; base: number; vat: number }[];
}
export interface Parts {
  parts: Part[];
  notes: Noted[];
  waiting: Waiting[];
}

const text = (v: unknown) => String(v ?? '').trim();
const day = (v: unknown) => String(v ?? '').slice(0, 10);
const sumOf = (e: Entry, to: string) => e.lines.reduce((s, l) => s + (l.to === to ? l.amount : 0), 0);
/** `of` cents in the proportion `part` has to `whole`. */
const portion = (of: number, part: number, whole: number) => (whole === 0 ? 0 : Math.round((of * part) / whole));

/** A sale by its rate. The rates before August 2025, and 9% but for the homes of Legea 141/2025 art. III, have only the row for corrections. */
const SOLD: Record<number, string> = { 21: '9', 11: '10' };
const soldAt = (rate: number, on: unknown) => SOLD[rate] ?? (rate === 9 && day(on) >= '2025-08-01' ? '11' : '16');
const BOUGHT: Record<number, string> = { 21: '24', 11: '25' };

interface Rate {
  rate: number;
  base: number;
  vat: number;
}
const rates = (breakdown: unknown): Rate[] =>
  (Array.isArray(breakdown) ? (breakdown as Row[]) : []).map((b) => ({ rate: Number(b.rate ?? 0), base: toCents(b.base), vat: toCents(b.vat) }));

/** The amounts by rate in lei: the VAT sums to what the entry posted, to the cent. */
function inLei(of: Rate[], rate: number, vat: number): Rate[] {
  if (rate === 1 && of.reduce((s, r) => s + r.vat, 0) === vat) return of;
  const vats = share(vat, of.map((r) => [r, r.vat]));
  return vats.map(([r, v]) => ({ rate: r.rate, base: times(r.base, rate), vat: v }));
}

/** Where a sale without VAT goes, by its regime, its client's country and the article it names. */
function untaxed(i: Row, goods: boolean): { rows: string[]; note?: Note } {
  const country = (text(i.client_country) || 'RO').toUpperCase();
  const abroad = country !== 'RO';
  const inEu = abroad && EU.has(country);
  const outside = inEu && !goods ? ['3', '3.1'] : ['3'];
  if (i.vat_regime === 'reverse_charge') return { rows: abroad ? outside : ['13'] };
  if (i.vat_regime === 'non_taxable') return abroad ? { rows: outside } : { rows: [], note: 'exemption' };
  const why = text(i.vat_exemption_reason).toLowerCase();
  if (/\b294\b/.test(why) && /alin\.?\s*\(?2\)?/.test(why)) {
    // Letters a) and d) are row 1; b) and c), new vehicles and excise goods, row 3.
    return { rows: [/lit\.?\s*[bc]\b/.test(why) ? '3' : '1'] };
  }
  if (/\b29[456]\b/.test(why)) return { rows: ['14'] };
  if (/\b292\b/.test(why)) return { rows: ['15'] };
  return { rows: [inEu && goods ? '1' : '15'], note: 'exemption' };
}

const partOf = (e: Entry, date: string, row: string, base: number, vat: number): Part => ({
  key: e.key,
  date,
  number: e.number,
  partner: e.partner,
  row,
  base,
  vat,
});
const noted = (note: Note, e: Entry): Noted => ({ note, key: e.key, date: e.date, number: e.number, partner: e.partner, amount: e.total });

/** An issued invoice, its credit notes with their lines by rate, and the money on it. */
export function saleParts(s: Sale & { noteRates: Map<string, Rate[]> }, rateAt: RateAt): Parts {
  const { invoice: i } = s;
  const out: Parts = { parts: [], notes: [], waiting: [] };
  // Sold before the firm was registered: not in its returns.
  if (i.vat_regime === 'not_registered') return out;
  const entries = saleEntries(s, rateAt);
  const charged = i.vat_regime == null || i.vat_regime === 'standard' || i.vat_regime === 'vat_on_collection';
  const goods = s.lines.reduce((t, l) => t + (l.goods ? l.base : 0), 0) !== 0;
  const country = (text(i.client_country) || 'RO').toUpperCase();
  const issued = entries.find((e) => e.kind === 'sale');
  const whole = issued ? inLei(rates(i.vat_breakdown), issued.rate, -sumOf(issued, 'vat_collected') - sumOf(issued, 'vat_pending')) : [];
  const vatWhole = whole.reduce((t, r) => t + r.vat, 0);
  const waiting: Waiting = { side: 'sales', date: day(i.issue_date), moves: [] };

  for (const e of entries) {
    if (e.problem) out.notes.push(noted('no_rate', e));
    if (e.check === 'advance') out.notes.push(noted('advance', e));
    if (e.check === 'vat_timing') out.notes.push(noted('vat_timing', e));
    if (e.kind === 'receipt') {
      const due = -sumOf(e, 'vat_collected');
      if (due === 0) continue;
      for (const [r, vat] of share(due, whole.filter((x) => x.vat !== 0).map((x) => [x, x.vat]))) {
        out.parts.push(partOf(e, e.date, soldAt(r.rate, i.issue_date), portion(r.base, vat, r.vat), vat));
      }
      waiting.moves.push({ date: e.date, base: -portion(whole.reduce((t, r) => t + (r.vat ? r.base : 0), 0), due, vatWhole), vat: -due });
      continue;
    }
    const note = e.kind === 'credit_note';
    const by = note ? (s.noteRates.get(e.key.slice('credit_notes:'.length)) ?? []) : whole;
    const collected = -sumOf(e, 'vat_collected');
    const pending = -sumOf(e, 'vat_pending');
    // Goods delivered before their invoice owe their VAT from the delivery (art. 282 alin. (1) and (2)).
    const delivered = day(i.delivery_date);
    const date = !note && delivered && delivered < e.date ? delivered : e.date;
    if (!charged) {
      const { rows, note: look } = untaxed(i, goods);
      const base = -(sumOf(e, 'sales_goods') + sumOf(e, 'sales_services') + sumOf(e, 'advances'));
      for (const row of rows) out.parts.push(partOf(e, date, row, base, 0));
      if (look && !note) out.notes.push(noted(look, e));
      continue;
    }
    if (!note && country !== 'RO') out.notes.push(noted('foreign_client', e));
    const lei = note ? inLei(by, note ? e.rate : 1, collected + pending) : by;
    for (const r of lei) {
      if (r.rate === 0) {
        // No VAT and no reason for it on the invoice.
        if (r.base !== 0) {
          out.parts.push(partOf(e, date, '15', r.base, 0));
          out.notes.push(noted('zero_rate', e));
        }
        continue;
      }
      const vat = portion(r.vat, collected, collected + pending);
      if (vat !== 0 || (pending === 0 && r.base !== 0)) out.parts.push(partOf(e, date, soldAt(r.rate, i.issue_date), portion(r.base, collected, collected + pending) || (pending === 0 ? r.base : 0), vat));
    }
    if (pending !== 0) {
      const taxed = lei.reduce((t, r) => t + (r.rate ? r.base : 0), 0);
      waiting.moves.push({ date: e.date, base: portion(taxed, pending, collected + pending), vat: pending });
    }
  }
  if (waiting.moves.length) out.waiting.push(waiting);
  return out;
}

/** A credit note that names no invoice. */
export function noteParts(n: Row, by: Rate[], rateAt: RateAt): Parts {
  const e = looseNote(n, rateAt);
  const parts = inLei(by, e.rate, -sumOf(e, 'vat_collected'))
    .filter((r) => r.base !== 0)
    .map((r) => partOf(e, e.date, r.rate === 0 ? '15' : soldAt(r.rate, n.issue_date), r.base, r.vat));
  return { parts, notes: e.problem ? [noted('no_rate', e)] : [], waiting: [] };
}

/** A credit note's amounts by rate, from its lines, in its currency and taken off (negative). */
export function noteRates(lines: Row[], total: { subtotal: number; vat: number }): Rate[] {
  const by = new Map<number, number>();
  for (const l of lines) by.set(Number(l.tax_rate ?? 0), (by.get(Number(l.tax_rate ?? 0)) ?? 0) + toCents(Number(l.quantity ?? 1) * Number(l.unit_price ?? 0)));
  const bases = share(total.subtotal, [...by]);
  const vats = share(total.vat, [...by].map(([rate, base]) => [rate, base * rate]));
  return bases.map(([rate, base], k) => ({ rate, base: -base, vat: -(vats[k]?.[1] ?? 0) }));
}

/** What an account says of what was bought: goods in classes 2 and 3 and as materials, else a service. */
export const isGoods = (code: string) => /^(2|3|409[1-3]|60[1-46-8])/.test(code);

/** A supplier's invoice or credit note, with what was paid on it. */
export function purchaseParts(o: { invoice: Row; payments: Row[]; bought?: Bought[] }, firm: FirmVat, rateAt: RateAt, account: { code: string; chosen: boolean } | null): Parts {
  const out: Parts = { parts: [], notes: [], waiting: [] };
  if (firm === 'none') return out;
  const { invoice: i, bought = [{ base: 1, rate: 1, deduct: 'full' }] } = o;
  const [e, ...paid] = purchaseEntries(o, firm, rateAt) as [Entry, ...Entry[]];
  if (e.problem) {
    out.notes.push(noted('no_rate', e));
    return out;
  }
  const country = (text(i.supplier_country) || 'RO').toUpperCase();
  const date = day(i.vat_date) || e.date;
  const lost = e.lost ?? { vat: 0, self: 0 };
  // The rows of what was bought hold all of its VAT; what is not taken back comes off row 31 (OPANAF 174/2026: "taxa efectiv dedusă").
  const less = (of: Entry, on: string, vat: number) => {
    if (vat !== 0) out.parts.push(partOf(of, on, '31', 0, -vat));
  };
  const breakdown = (Array.isArray(i.vat_breakdown) ? i.vat_breakdown : []) as Row[];

  if (country !== 'RO') {
    // Another country's VAT is part of the cost, and in no row.
    if (toCents(i.vat_total) !== 0) return out;
    const lei = times(toCents(i.total), e.rate);
    const known = breakdown.some((b) => b.category === 'K') ? true : account ? isGoods(account.code) : null;
    const goods = known ?? false;
    const inEu = EU.has(country);
    if (known === null || !account?.chosen) out.notes.push(noted('goods_or_services', e));
    if (goods && !inEu) {
      // Its VAT is in the customs declaration, not on the invoice.
      out.notes.push(noted('import', e));
      return out;
    }
    const owed = -sumOf(e, 'vat_collected') || byOwnRate(lei, bought).reduce((s, [rate, part]) => s + times(part, rate / 100), 0);
    if (sumOf(e, 'vat_collected') === 0) out.notes.push(noted('not_in_books', e));
    for (const row of goods ? ['5', '5.1'] : inEu ? ['7', '7.1'] : ['7']) out.parts.push(partOf(e, date, row, lei, owed));
    less(e, date, lost.self);
    return out;
  }

  const own = sumOf(e, 'vat_deductible') + sumOf(e, 'vat_collected') + sumOf(e, 'vat_pending') + lost.vat + lost.self;
  const by = inLei(rates(breakdown), e.rate, own);
  const waits = sumOf(e, 'vat_pending') !== 0;
  const taxed = by.filter((r) => r.vat !== 0);
  breakdown.forEach((b, k) => {
    const r = by[k] as Rate;
    if (r.vat !== 0) {
      if (!waits) out.parts.push(partOf(e, date, BOUGHT[r.rate] ?? '33', r.base, r.vat));
    } else if (b.category === 'AE' || b.category === 'K') {
      for (const [rate, part] of byOwnRate(r.base, bought)) {
        for (const row of ['12', rate === STANDARD_VAT ? '12.1' : '12.2']) out.parts.push(partOf(e, date, row, part, times(part, rate / 100)));
      }
      out.notes.push(noted('reverse_charge', e));
    } else if (r.base !== 0) out.parts.push(partOf(e, date, '29', r.base, 0));
  });
  less(e, date, lost.self + (waits ? 0 : lost.vat));
  if (!waits) return out;
  const taken = own - lost.vat;
  const waiting: Waiting = { side: 'purchases', date: e.date, moves: [{ date: e.date, base: taxed.reduce((t, r) => t + r.base, 0), vat: own }] };
  for (const p of paid) {
    const back = sumOf(p, 'vat_deductible');
    if (back === 0) continue;
    const due = portion(own, back, taken);
    less(p, p.date, due - back);
    for (const [r, vat] of share(due, taxed.map((x) => [x, x.vat]))) {
      out.parts.push(partOf(p, p.date, BOUGHT[r.rate] ?? '33', portion(r.base, vat, r.vat), vat));
    }
    waiting.moves.push({ date: p.date, base: -portion(taxed.reduce((t, r) => t + r.base, 0), due, own), vat: -due });
  }
  out.waiting.push(waiting);
  return out;
}

/** Where a change to what an earlier return declared goes. A row not here corrects itself. */
const CORRECTED: Record<string, string | null> = {
  '1': '2',
  '3.1': '4',
  '5': '6',
  '5.1': null,
  '7.1': '8',
  '9': '16',
  '10': '16',
  '11': '16',
  // Owed in 16 and taken back in 33: `d300.ts` writes both.
  '12': '16',
  '12.1': null,
  '24': '33',
  '25': '33',
  // What the pro-rata lets through is not worked out again for a period already filed.
  '31': '33',
};

/**
 * What the documents of periods already filed say now, less what was declared
 * for them: an invoice recorded late, or changed or cancelled since. `now` holds
 * the parts dated in filed periods, `declared` every part of the filed returns.
 */
export function corrections(now: Part[], declared: Part[]): Part[] {
  const left = new Map<string, Part>();
  const add = (p: Part, sign: 1 | -1) => {
    const of = p.of ?? p.row;
    const id = `${p.key}|${of}`;
    const had = left.get(id);
    left.set(id, { ...(had ?? { ...p, row: of }), base: (had?.base ?? 0) + sign * p.base, vat: (had?.vat ?? 0) + sign * p.vat });
  };
  for (const p of declared) add(p, -1);
  for (const p of now) add(p, 1);
  const changed = [...left.values()].filter((p) => p.base !== 0 || p.vat !== 0);
  const out: Part[] = [];
  for (const p of changed) {
    const { row: of, of: _, ...rest } = p;
    // Services to and from the Union have a row of their own for corrections, outside rows 3 and 7.
    const twin = of === '3' ? '3.1' : of === '7' ? '7.1' : null;
    if (twin && changed.some((q) => q.key === p.key && q.row === twin)) {
      out.push({ ...rest, of, row: '' });
      continue;
    }
    out.push({ ...rest, of, row: of in CORRECTED ? (CORRECTED[of] ?? '') : of });
  }
  return out;
}
