// The documents of one month, as the hand-over gives them: invoices issued and
// received, money in and out, and what a person should look at first. Read
// through the data API as the caller; amounts are whole cents.
import type { ExtensionAction } from '@zveltio/sdk/extension';
import { type Document, type Line, type Money, type Party, settle } from './saga.js';

export type Host = Parameters<ExtensionAction>[1];
export type Row = Record<string, unknown>;

const PAGE = 500;
export const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
export const day = (v: unknown) => text(v).slice(0, 10);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const cents = (v: unknown) => Math.round(num(v) * 100);

export async function all(host: Host, collection: string, filter: Row, limit = PAGE): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const { records } = await host.collections.list(collection, { filter, limit, page, sort: 'id', count: 'none' });
    if (!Array.isArray(records)) throw new Error(`The data API listed ${collection} without records.`);
    out.push(...records);
    if (records.length < limit) return out;
  }
}

/** `read` of a collection whose extension may not be installed: `none` then. */
async function installed<T>(read: Promise<T>, none: T): Promise<T> {
  try {
    return await read;
  } catch (err) {
    if ((err as { status?: number }).status === 404) return none;
    throw err;
  }
}
const some = (host: Host, collection: string, filter: Row) => installed(all(host, collection, filter), []);

/** By `field`, `chunk` values at a time: fewer where a record carries a whole file. */
async function among(host: Host, collection: string, field: string, values: Iterable<unknown>, chunk = 100): Promise<Row[]> {
  const ids = [...new Set([...values].map(text))].filter(Boolean);
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += chunk) out.push(...(await some(host, collection, { [field]: { in: ids.slice(i, i + chunk) } })));
  return out;
}

export const first = (host: Host, collection: string): Promise<Row | undefined> =>
  installed(
    host.collections.list(collection, { sort: 'created_at', order: 'asc', limit: 1, count: 'none' }).then((r) => (r.records as Row[])[0]),
    undefined,
  );

const by = (rows: Row[], field: string) => new Map(rows.map((r) => [text(r[field]), r]));

export type NoteKind =
  | 'draft_invoice'
  | 'cancelled'
  | 'not_in_efactura'
  | 'only_in_efactura'
  | 'not_approved'
  | 'no_document'
  | 'unreadable'
  | 'no_tax_code'
  | 'no_exchange_rate'
  | 'came_late';
export type Note = { note: NoteKind; date?: string; number?: string; partner?: string; /** Cents. */ amount?: number };

/** A document with what the registers say beside the lines. */
export type Booked = Document & { credit: boolean; net: number; vat: number; total: number; /** Lei for one unit of the currency; none when it is missing. */ exchange: number | null };
export type Payment = Money & { partner: string; method: string };
export type Month = {
  issued: Booked[];
  received: Booked[];
  receipts: Payment[];
  payments: Payment[];
  notes: Note[];
  /** The e-Factura files, by the name they get. */
  files: { name: string; bytes: string | Uint8Array }[];
};
export type Accounts = { bank: string; cash: string; card: string };

const chargesVat = (regime: unknown) => !regime || regime === 'standard' || regime === 'vat_on_collection';

type RawLine = Omit<Line, 'vat'>;
type Group = { rate: number; base: number; vat: number };

/**
 * The lines so that they add up to what the document says for each VAT rate: a
 * cent of rounding goes on the last line, and more than that (a discount on the
 * whole invoice, say) is a line of its own.
 */
export function linesOf(raw: RawLine[], breakdown: unknown, totals: { net: number; vat: number }, charged = true): Line[] {
  const groups = new Map<number, Group>();
  for (const b of Array.isArray(breakdown) ? (breakdown as Row[]) : []) {
    const rate = charged ? num(b.rate) : 0;
    const g = groups.get(rate) ?? { rate, base: 0, vat: 0 };
    groups.set(rate, { rate, base: g.base + cents(b.base), vat: g.vat + cents(b.vat) });
  }
  if (!groups.size) {
    // No breakdown (a credit note, an older record): the lines themselves say it, and the totals settle it.
    for (const l of raw) {
      const g = groups.get(l.rate) ?? { rate: l.rate, base: 0, vat: 0 };
      groups.set(l.rate, { rate: l.rate, base: g.base + l.net, vat: g.vat + Math.round((l.net * l.rate) / 100) });
    }
    if (!groups.size) groups.set(0, { rate: totals.net ? Math.round((totals.vat / totals.net) * 100) : 0, base: 0, vat: 0 });
    const g = [...groups.values()];
    const nets = settle(g.map((x) => x.base), totals.net);
    const vats = settle(g.map((x) => x.vat), totals.vat);
    g.forEach((x, i) => groups.set(x.rate, { ...x, base: nets[i] as number, vat: vats[i] as number }));
  }
  return [...groups.values()].flatMap((g) => {
    const own = raw.filter((l) => l.rate === g.rate);
    const off = g.base - own.reduce((s, l) => s + l.net, 0);
    if (!own.length || Math.abs(off) > own.length) own.push({ description: 'Diferență până la totalul facturii', unit: 'buc', quantity: 1, price: off / 100, net: off, rate: g.rate });
    const nets = settle(own.map((l) => l.net), g.base);
    const vats = settle(nets.map((net) => Math.round((net * g.rate) / 100)), g.vat);
    return own.map((l, i) => ({ ...l, net: nets[i] as number, vat: vats[i] as number }));
  });
}

const grouped = (rows: Row[], field: string) => {
  const m = new Map<string, Row[]>();
  for (const r of [...rows].sort((a, b) => num(a.sort_order) - num(b.sort_order))) m.set(text(r[field]), [...(m.get(text(r[field])) ?? []), r]);
  return m;
};

const party = (r: Row, prefix: string): Party => ({
  name: text(r[`${prefix}_name`]),
  tax_id: text(r[`${prefix}_tax_id`]),
  reg_no: text(r[`${prefix}_reg_no`]),
  country: text(r[`${prefix}_country`]),
  county: text(r[`${prefix}_county`]),
  city: text(r[`${prefix}_city`]),
  address: text(r[`${prefix}_address`]),
  iban: text(r[`${prefix}_iban`]),
  bank: text(r[`${prefix}_bank`]),
});
export const ownParty = (c: Row): Party => ({
  name: text(c.legal_name) || text(c.name),
  tax_id: text(c.tax_id),
  reg_no: text(c.reg_no),
  country: text(c.country),
  county: text(c.county),
  city: text(c.city),
  address: text(c.address),
  iban: text(c.iban),
  bank: text(c.bank),
});

const exchangeOf = (r: Row) => (currencyOf(r) === 'RON' ? 1 : num(r.exchange_rate) || null);
const currencyOf = (r: Row) => text(r.currency) || 'RON';
const sumsOf = (r: Row, vat: 'tax_amount' | 'vat_total', sign = 1) => ({ net: sign * cents(r.subtotal), vat: sign * cents(r[vat]), total: sign * cents(r.total) });

/** A file name from a document's number: letters, digits, dots and dashes. */
export const fileName = (v: string) => v.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\w.-]+/g, '-').replace(/^[.-]+|-+$/g, '') || 'document';

/**
 * The month `from`..`to`. `earlier` are the hand-overs of other months: what
 * was recorded after its own month was handed over is said here.
 */
export async function monthOf(host: Host, own: Party, accounts: Accounts, from: string, to: string, earlier: Row[]): Promise<Month> {
  const notes: Note[] = [];
  const files = new Map<string, string | Uint8Array>();
  const put = (folder: string, name: string, ext: string, bytes: string | Uint8Array) => {
    let path = `${folder}/${fileName(name)}.${ext}`;
    for (let i = 2; files.has(path); i++) path = `${folder}/${fileName(name)}_${i}.${ext}`;
    files.set(path, bytes);
  };
  // One operator per field reaches the data API, so the end of the month is applied here.
  const inMonth = async (collection: string, field: string) => (await some(host, collection, { [field]: { gte: from } })).filter((r) => day(r[field]) <= to);
  const order = (a: Row, b: Row) => day(a.issue_date).localeCompare(day(b.issue_date)) || text(a.number).localeCompare(text(b.number), undefined, { numeric: true });
  const about = (r: Row, partner: string): Omit<Note, 'note'> => ({ date: day(r.issue_date), number: text(r.number), partner, amount: cents(r.total) });

  // Issued: invoices, and credit notes with the parties of the invoice they correct.
  const sold = (await inMonth('invoices', 'issue_date')).filter((i) => i.doc_type === 'invoice').sort(order);
  for (const i of sold) {
    if (i.status === 'draft') notes.push({ note: 'draft_invoice', ...about(i, text(i.client_name)) });
    if (i.status === 'cancelled') notes.push({ note: 'cancelled', ...about(i, text(i.client_name)) });
  }
  const invoices = sold.filter((i) => i.status !== 'draft' && i.status !== 'cancelled');
  const back = (await inMonth('credit_notes', 'issue_date')).sort(order);
  for (const n of back) if (n.status === 'draft') notes.push({ note: 'draft_invoice', ...about(n, text(n.client_name)) });
  const creditNotes = back.filter((n) => n.status !== 'draft');
  const originals = by(await among(host, 'invoices', 'id', creditNotes.map((n) => n.original_invoice_id)), 'id');
  const loose = by(await among(host, 'partners', 'id', creditNotes.filter((n) => !n.original_invoice_id).map((n) => n.client_id)), 'id');
  const soldLines = grouped(await among(host, 'invoice_lines', 'invoice_id', invoices.map((i) => i.id)), 'invoice_id');
  const noteLines = grouped(await among(host, 'credit_note_lines', 'credit_note_id', creditNotes.map((n) => n.id)), 'credit_note_id');

  const issued: Booked[] = [];
  /** Who an invoice without a tax code may be of: a person, or one e-Factura is not for. */
  const free = new Set<string>();
  for (const [r, credit] of [...invoices.map((i) => [i, false] as const), ...creditNotes.map((n) => [n, true] as const)]) {
    const src = credit ? originals.get(text(r.original_invoice_id)) : r;
    const p = credit && !src ? loose.get(text(r.client_id)) : undefined;
    const client: Party = src ? party(src, 'client') : p ? { ...ownParty(p), reg_no: text(p.registration_no) } : { name: '' };
    client.name ||= text(r.client_name);
    const regime = src?.vat_regime;
    const charged = credit || chargesVat(regime);
    const sums = sumsOf(r, 'tax_amount', credit ? -1 : 1);
    const keep = 1 - num(r.discount_percent) / 100;
    const raw = ((credit ? noteLines : soldLines).get(text(r.id)) ?? []).map((l) => {
      const quantity = num(l.quantity) * (credit ? -1 : 1);
      const price = num(l.unit_price) * keep;
      return { description: text(l.description), unit: text(l.unit), quantity, price, net: Math.round(quantity * price * 100), rate: charged ? num(l.tax_rate) : 0 };
    });
    const abroad = (client.country || 'RO').toUpperCase() !== 'RO';
    if (abroad && !chargesVat(regime)) free.add(text(r.id));
    if (!client.tax_id && (src?.client_type ?? p?.type) !== 'individual') notes.push({ note: 'no_tax_code', ...about(r, client.name) });
    // The seller as the invoice names it, but with the firm's own code: SAGA tells a sale by it.
    const seller = src && text(src.seller_name) ? { ...party(src, 'seller'), tax_id: own.tax_id } : own;
    issued.push({
      id: text(r.id),
      number: text(r.number),
      date: day(r.issue_date),
      due: day(r.due_date),
      currency: currencyOf(r),
      // A note keeps no rate; the invoice's stands when it is of the same currency.
      exchange: exchangeOf(r) ?? (src && currencyOf(src) === currencyOf(r) ? exchangeOf(src) : null),
      supplier: seller,
      client,
      reverse: regime === 'reverse_charge',
      on_payment: regime === 'vat_on_collection',
      lines: linesOf(raw, r.vat_breakdown, sums, charged),
      credit,
      ...sums,
    });
  }

  // Their e-Factura XML. What a firm that never used e-Factura has not sent is not said for each invoice.
  if (await first(host, 'efactura_invoices')) {
    const sent = new Map<string, Row>();
    for (const [field, of] of [['source_invoice_id', invoices], ['source_credit_note_id', creditNotes]] as const)
      for (const e of await among(host, 'efactura_invoices', field, of.map((r) => r.id))) sent.set(text(e[field]), e);
    for (const d of issued) {
      if (!free.has(d.id) && sent.get(d.id)?.status !== 'accepted' && sent.get(d.id)?.status !== 'left_out')
        notes.push({ note: 'not_in_efactura', date: d.date, number: d.number, partner: d.client.name, amount: d.total });
    }
    const alone = (await inMonth('efactura_invoices', 'invoice_date')).filter((e) => !e.source_invoice_id && !e.source_credit_note_id && ['submitted', 'accepted'].includes(text(e.status)));
    for (const e of alone) notes.push({ note: 'only_in_efactura', date: day(e.invoice_date), number: text(e.invoice_number), partner: text(e.buyer_name), amount: cents(e.total) });
    const named = by([...sent.values(), ...alone], 'id');
    for (const f of await among(host, 'efactura_files', 'invoice_id', named.keys(), 20)) {
      const e = named.get(text(f.invoice_id));
      if (e && text(f.xml)) put('efactura/emise', text(e.invoice_number), 'xml', text(f.xml));
    }
  }

  // Received. An invoice is the accountant's whether or not the firm has approved it yet; a refused one is not.
  const bought = (await inMonth('purchase_invoices', 'issue_date')).filter((i) => i.status !== 'rejected').sort(order);
  const boughtLines = grouped(await among(host, 'purchase_lines', 'invoice_id', bought.map((i) => i.id)), 'invoice_id');
  const received: Booked[] = bought.map((r) => {
    const supplier = party(r, 'supplier');
    if (r.status === 'received') notes.push({ note: 'not_approved', ...about(r, supplier.name) });
    if (r.source === 'manual') notes.push({ note: 'no_document', ...about(r, supplier.name) });
    if (!supplier.tax_id) notes.push({ note: 'no_tax_code', ...about(r, supplier.name) });
    const ls = boughtLines.get(text(r.id)) ?? [];
    const sums = sumsOf(r, 'vat_total');
    return {
      id: text(r.id),
      number: text(r.number),
      date: day(r.issue_date),
      due: day(r.due_date),
      currency: currencyOf(r),
      exchange: exchangeOf(r),
      supplier,
      client: own,
      reverse: ls.some((l) => l.vat_category === 'AE'),
      on_payment: r.vat_on_collection === true,
      lines: linesOf(
        ls.map((l) => ({ description: text(l.description), unit: text(l.unit), quantity: num(l.quantity), price: num(l.unit_price), net: cents(l.net_amount), rate: num(l.vat_rate) })),
        r.vat_breakdown,
        sums,
      ),
      credit: r.doc_type === 'credit_note',
      ...sums,
    };
  });
  const archives = by(bought.filter((r) => r.efactura_id), 'efactura_id');
  for (const m of await among(host, 'efactura_messages', 'anaf_id', archives.keys(), 20)) {
    const r = archives.get(text(m.anaf_id));
    if (r && text(m.archive)) put('efactura/primite', `${text(r.supplier_name).slice(0, 40)}_${text(r.number)}`, 'zip', Uint8Array.from(atob(text(m.archive)), (c) => c.charCodeAt(0)));
  }
  for (const p of await some(host, 'purchase_problems', {})) notes.push({ note: 'unreadable', partner: text(p.details).slice(0, 200) });

  for (const d of [...issued, ...received]) {
    if (d.exchange === null) notes.push({ note: 'no_exchange_rate', date: d.date, number: d.number, partner: d.client === own ? d.supplier.name : d.client.name, amount: d.total });
  }

  // Money in and out. A credit note set against an invoice, and an offset, move none.
  const money = async (collection: string, invoicesOf: string, side: 'client' | 'supplier', what: string, noMoney: string): Promise<Payment[]> => {
    const rows = (await inMonth(collection, 'payment_date')).filter((p) => p.payment_method !== noMoney);
    const docs = by(await among(host, invoicesOf, 'id', rows.map((p) => p.invoice_id)), 'id');
    return rows
      .map((p) => {
        const d = docs.get(text(p.invoice_id)) ?? {};
        const partner = text(d[`${side}_name`]);
        const method = text(p.payment_method);
        return {
          date: day(p.payment_date),
          number: text(p.reference),
          amount: cents(p.amount),
          account: method === 'cash' ? accounts.cash : method === 'card' ? accounts.card : accounts.bank,
          text: `${what} factura ${text(d.number)}, ${partner}`,
          document_id: text(p.invoice_id),
          document_number: text(d.number),
          tax_id: text(d[`${side}_tax_id`]),
          currency: text(p.currency) || currencyOf(d),
          partner,
          method,
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  };
  const receipts = await money('invoice_payments', 'invoices', 'client', 'Încasare', 'credit_note');
  const payments = await money('purchase_payments', 'purchase_invoices', 'supplier', 'Plată', 'offset');

  // Recorded after the month of its date was handed over: that month is prepared again.
  const handed = new Map(earlier.map((h) => [day(h.period_start).slice(0, 7), Date.parse(text(h.prepared_at))]));
  for (const [collection, who] of [['purchase_invoices', 'supplier_name'], ['invoices', 'client_name']] as const) {
    for (const r of handed.size ? await some(host, collection, { created_at: { gte: from } }) : []) {
      const at = handed.get(day(r.issue_date).slice(0, 7));
      if (at && day(r.issue_date) < from && Date.parse(text(r.created_at)) > at && !['draft', 'rejected'].includes(text(r.status)) && (collection !== 'invoices' || r.doc_type === 'invoice'))
        notes.push({ note: 'came_late', ...about(r, text(r[who])) });
    }
  }

  return { issued, received, receipts, payments, notes, files: [...files].map(([name, bytes]) => ({ name, bytes })) };
}
