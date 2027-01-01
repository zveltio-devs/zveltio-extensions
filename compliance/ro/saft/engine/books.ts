// What the file says, worked out from the ledger and from the documents behind
// its entries. The ledger leads: every amount is one that is booked, so the
// sections agree with each other and with the trial balance. The documents add
// what the ledger does not know: the partner, the VAT rate of each part of a
// sum, the lines of the invoice, and how it was paid. No reads, no writes.
import {
  EU,
  NO_TAX,
  type NoteKind,
  PAID_BY,
  type Row,
  TAX_CODES,
  type Deduct,
  notTaken,
  type Who,
  boughtAbroad,
  boughtFor,
  byHand,
  boughtAt,
  day,
  dueCode,
  inChart,
  reversedAt,
  type Basis,
  isGoods,
  natureOf,
  partnerCode,
  soldAt,
  text,
  unitCode,
  untaxed,
} from './codes.js';

/** Whole cents, half away from zero. */
export const cents = (v: unknown): number => {
  const x = Number(v ?? 0) * 100;
  return Math.sign(x) * Math.round(Math.abs(x) + 1e-6) || 0;
};

/** The sum of cents: every amount here is a number already, never a decimal as the data API gives it. */
export const total = (of: number[]) => of.reduce((s, x) => s + x, 0);

/** `whole` shared by weight, to the cent: the last share takes what rounding left. */
function share(whole: number, weights: number[]): number[] {
  const sum = total(weights);
  let left = whole;
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : sum === 0 ? 0 : Math.round((whole * w) / sum);
    left -= part;
    return part;
  });
}

export interface Amount {
  /** Cents of lei. */
  lei: number;
  currency?: string;
  foreign?: number;
}
export interface Tax {
  code: string;
  base: number;
  amount: number;
}
export interface Party extends Who {
  code: string;
}
export interface Balance {
  account: string;
  /** Cents, a debit positive. */
  opening: number;
  closing: number;
}
export interface LedgerLine {
  account: string;
  document: string;
  customer: string;
  supplier: string;
  description: string;
  side: 'D' | 'C';
  amount: Amount;
  taxes: Tax[];
}
export interface Transaction {
  id: string;
  date: string;
  entered: string;
  description: string;
  customer: string;
  supplier: string;
  lines: LedgerLine[];
}
export interface InvoiceLine {
  account: string;
  goods: boolean;
  product?: string;
  description: string;
  quantity: number;
  unit: string;
  amount: Amount;
  tax: Tax;
}
export interface Invoice {
  number: string;
  party: Party;
  account: string;
  date: string;
  taxPoint: string;
  /** 380 an invoice, 381 one that takes back. */
  type: '380' | '381';
  corrects?: string;
  entry: string;
  posted: string;
  lines: InvoiceLine[];
  net: number;
  gross: number;
}
export interface Payment {
  reference: string;
  entry: string;
  date: string;
  method: string;
  mechanism: string;
  description: string;
  lines: { document: string; account: string; customer: string; supplier: string; side: 'D' | 'C'; amount: Amount }[];
}
export interface Product {
  code: string;
  goods: boolean;
  name: string;
  unit: string;
  /** Its code in the Combined Nomenclature, eight digits. */
  nc?: string;
}
export interface Note {
  note: NoteKind;
  date?: string;
  number?: string;
  partner?: string;
  amount?: number;
}
export interface Books {
  accounts: (Balance & { name: string; nature: string; type: string })[];
  customers: (Party & Balance)[];
  suppliers: (Party & Balance)[];
  products: Product[];
  journals: { id: string; name: string; entries: Transaction[] }[];
  sales: Invoice[];
  purchases: Invoice[];
  payments: Payment[];
  notes: Note[];
}

export interface Records {
  /** The chart the books are kept by; the general one when it is not said. */
  basis?: Basis;
  from: string;
  to: string;
  /** The firm's own code: `00` and its CUI. */
  own: string;
  accounts: Row[];
  /** Posted and voided entries up to the end of the period, with their lines. */
  entries: Row[];
  lines: Row[];
  posted: Row[];
  /** The accounts documents are posted to, by purpose. */
  purposes: Map<string, string>;
  invoices: Map<string, Row>;
  creditNotes: Map<string, Row>;
  purchases: Map<string, Row>;
  /** Lines of the documents that have an entry in the period, by the document's key. */
  documentLines: Map<string, Row[]>;
  /** The parts a purchase was divided in, by the document's key. */
  parts: Map<string, Row[]>;
  /** Payments of the period, by their key. */
  paid: Map<string, Row>;
  products: Map<string, Row>;
  partners: Map<string, Row>;
}

/** Accounts that are kept by partner: 401, 403 to 405, 408, 409 for suppliers; 411, 413, 418, 419 for customers. */
const sideOf = (account: string) => (/^40[134589]/.test(account) ? 'supplier' : /^41[1389]/.test(account) ? 'customer' : null);
const isVat = (account: string) => /^442[678]/.test(account);
/** Banks, cash and money on its way. */
const isMoney = (account: string) => /^(511|512|531|541)/.test(account);
/** What stands beside a payment and is not paid to anybody: VAT falling due, rate differences, transfers between own accounts. */
const beside = (account: string) => /^(442|665|765|581)/.test(account);

type Kind = 'sale' | 'credit_note' | 'receipt' | 'purchase' | 'payment' | 'revaluation' | 'till' | 'expenses' | 'payroll';
const KIND_OF: [RegExp, Kind][] = [
  [/^Factura /, 'sale'],
  [/^Notă de credit /, 'credit_note'],
  [/^(Încasare|Avans) /, 'receipt'],
  [/^Primire /, 'purchase'],
  [/^Plată /, 'payment'],
  [/^Reevaluare /, 'revaluation'],
];

/** One line of a document: what it is, and what part of the document's base it has. */
interface Item {
  code: string;
  rate: number;
  weight: number;
  goods?: boolean;
  /** An advance, or one taken off: its base is on 419. */
  advance?: boolean;
  /** The account of this part of a purchase, when it was divided. */
  account?: string;
  product?: string;
  description: string;
  quantity: number;
  unit: string;
}
/** A document as the file needs it. */
interface Doc {
  key: string;
  kind: 'sale' | 'credit_note' | 'purchase';
  row: Row;
  party: Party;
  items: Item[];
}
/** A part of what is booked on an account, for one line of a document. */
interface Piece {
  item: Item;
  account: string;
  amount: number;
  tax: number;
}

/** Owed by the buyer: the VAT is not on the invoice, it is the rate of its base. */
const owedByBuyer = (code: string) => /^3[0459](020[45]|050[45]|070[45]|090[67])$/.test(code);
/** The line of VAT that is not taken back, as `finance/accounting` words it. */
const isLost = (l: Row) => l.description === 'TVA nedeductibilă';

export function booksOf(r: Records): Books {
  const notes: Note[] = [];
  const seen = new Set<string>();
  const note = (n: Note) => {
    const id = `${n.note}|${n.number ?? ''}|${n.partner ?? ''}|${n.date ?? ''}`;
    if (!seen.has(id)) notes.push(n);
    seen.add(id);
  };
  const account = new Map(r.accounts.map((a) => [text(a.id), a]));
  // An account in the file is a whole number, so 4111.01 is written 411101.
  const codeOf = (id: unknown) => text(account.get(text(id))?.code).replace(/\D/g, '');

  // ── Partners ──
  const parties = new Map<string, Party>();
  const partyOf = (w: Who): Party => {
    const { code, sure } = partnerCode(w);
    const party = { ...w, code };
    // The newest document says how a partner is called and where it is.
    parties.set(code, party);
    if (!sure) unsure.add(code);
    return party;
  };
  const unsure = new Set<string>();
  const country = (v: unknown) => (text(v) || 'RO').toUpperCase().slice(0, 2);
  const byKey = new Map<string, Party>();
  const rootParty = (root: string): Party | null => {
    const had = byKey.get(root);
    if (had) return had;
    const [collection, id] = root.split(':') as [string, string];
    const o = collection === 'invoices' ? r.invoices.get(id) : collection === 'credit_notes' ? r.creditNotes.get(id) : r.purchases.get(id);
    if (!o) return null;
    let w: Who;
    if (collection === 'purchase_invoices') {
      w = { id: text(o.supplier_id), name: text(o.supplier_name), taxId: o.supplier_tax_id, city: text(o.supplier_city), county: text(o.supplier_county), country: country(o.supplier_country) };
    } else {
      const i = collection === 'invoices' ? o : r.invoices.get(text(o.original_invoice_id));
      const p = r.partners.get(text(o.client_id));
      w = i
        ? {
            id: text(i.client_id),
            name: text(i.client_name),
            taxId: i.client_tax_id,
            individual: i.client_type === 'individual',
            city: text(i.client_city),
            county: text(i.client_county),
            country: country(i.client_country),
          }
        : { id: text(o.client_id), name: text(o.client_name), taxId: p?.tax_id, individual: p?.type === 'individual', city: text(p?.city), county: text(p?.county), country: country(p?.country) };
    }
    const party = partyOf(w);
    byKey.set(root, party);
    return party;
  };

  /** The partner a person named on a line booked by hand. */
  const lineParty = (l: Row): Party | null => {
    const id = text(l.partner_id);
    if (!id) return null;
    const had = byKey.get(id);
    if (had) return had;
    const p = r.partners.get(id);
    const party = partyOf({ id, name: text(p?.name ?? l.partner), taxId: p?.tax_id, individual: p?.type === 'individual', city: text(p?.city), county: text(p?.county), country: country(p?.country) });
    byKey.set(id, party);
    return party;
  };

  // ── Which document an entry is of ──
  const byEntry = new Map(r.posted.filter((p) => p.entry_id).map((p) => [text(p.entry_id), p]));
  const byNumber = new Map<string, Row[]>();
  for (const p of r.posted) byNumber.set(text(p.document_number), [...(byNumber.get(text(p.document_number)) ?? []), p]);
  /** An entry taken back is no longer named by its document's row: its number and its partner still say whose it was. */
  const origin = (e: Row): { kind: Kind; key: string; root: string } | null => {
    const own = byEntry.get(text(e.id));
    if (own) return { kind: own.kind as Kind, key: text(own.key), root: text(own.root) };
    const reference = text(e.reference).replace(/^VOID-/, '');
    if (e.status !== 'voided' && !text(e.reference).startsWith('VOID-')) return null;
    const description = text(e.description).replace(/^VOID: /, '');
    const kind = KIND_OF.find(([re]) => re.test(description))?.[1];
    const found = (byNumber.get(reference) ?? []).filter((p) => p.partner && description.endsWith(text(p.partner)));
    const row = found.find((p) => p.kind === kind) ?? found[0];
    if (!row || !kind) return null;
    return { kind, key: row.kind === kind ? text(row.key) : text(row.root), root: text(row.root) };
  };

  // ── Documents, line by line ──
  const docs = new Map<string, Doc | null>();
  const products = new Map<string, Product>();
  const breakdown = (o: Row) => (Array.isArray(o.vat_breakdown) ? (o.vat_breakdown as Row[]) : []);

  const saleItems = (key: string, i: Row): Item[] => {
    const charged = i.vat_regime == null || i.vat_regime === 'standard' || i.vat_regime === 'vat_on_collection';
    const on = day(i.issue_date);
    const about = { date: on, number: text(i.number), partner: text(i.client_name), amount: cents(i.total) };
    const code = (rate: number, goods: boolean): string => {
      if (!charged) {
        const u = untaxed(text(i.vat_regime), text(i.vat_exemption_reason), country(i.client_country), goods);
        if (u.note) note({ note: u.note, ...about });
        return u.code;
      }
      if (rate === 0) {
        note({ note: 'zero_rate', ...about });
        return '310326';
      }
      return soldAt(rate, on, i.vat_regime === 'vat_on_collection') ?? NO_TAX;
    };
    const lines = r.documentLines.get(key) ?? [];
    if (!lines.length) {
      return breakdown(i).map((b) => ({ code: code(Number(b.rate ?? 0), false), rate: charged ? Number(b.rate ?? 0) : 0, weight: cents(b.base), description: about.number, quantity: 1, unit: 'C62' }));
    }
    return lines.map((l) => {
      const p = r.products.get(text(l.product_id));
      const goods = p?.kind === 'product';
      const unit = unitCode(l.unit ?? p?.unit);
      const rate = charged ? Number(l.tax_rate ?? 0) : 0;
      return {
        code: code(rate, goods),
        rate,
        weight: cents(Number(l.quantity ?? 0) * Number(l.unit_price ?? 0)),
        goods,
        advance: Boolean(l.advance),
        product: named(l.product_id),
        description: text(l.description),
        quantity: Number(l.quantity ?? 0),
        unit,
      };
    });
  };

  /** A product a line names, put in the file's list. */
  const named = (id: unknown): string | undefined => {
    const p = r.products.get(text(id));
    const code = p && (text(p.sku) || text(p.id));
    if (!p || !code) return undefined;
    products.set(code, { code, goods: p.kind === 'product', name: text(p.name), unit: unitCode(p.unit), nc: text(p.nc_code) || undefined });
    return code;
  };

  const noteItems = (key: string, n: Row): Item[] => {
    const i = r.invoices.get(text(n.original_invoice_id));
    const charged = !i || i.vat_regime == null || i.vat_regime === 'standard' || i.vat_regime === 'vat_on_collection';
    const lines = r.documentLines.get(key) ?? [];
    return (lines.length ? lines : [{ quantity: 1, unit_price: n.subtotal, tax_rate: Number(n.tax_amount) ? 21 : 0, description: n.reason }]).map((l) => {
      const rate = charged ? Number(l.tax_rate ?? 0) : 0;
      const code = !charged
        ? untaxed(text(i?.vat_regime), text(i?.vat_exemption_reason), country(i?.client_country), false).code
        : rate === 0
          ? '310326'
          : (soldAt(rate, day(i?.issue_date ?? n.issue_date), i?.vat_regime === 'vat_on_collection') ?? NO_TAX);
      return { code, rate, weight: cents(Number(l.quantity ?? 1) * Number(l.unit_price ?? 0)), description: text(l.description), quantity: -Number(l.quantity ?? 1), unit: 'C62' };
    });
  };

  /** `bought` is the account of what was bought, and `deducted` whether the firm takes the VAT back. */
  const purchaseItems = (key: string, i: Row, bought: string, row: Row | undefined): Item[] => {
    const firm = text(row?.firm_vat);
    const from = country(i.supplier_country);
    const about = { date: day(i.issue_date), number: text(i.number), partner: text(i.supplier_name), amount: cents(i.total) };
    const cash = firm === 'cash' || i.vat_on_collection === true;
    const code = (rate: number, category: string, account: string, reduced: boolean): string => {
      if (firm === 'none') return NO_TAX;
      if (from !== 'RO') {
        if (cents(i.vat_total) !== 0) {
          note({ note: 'foreign_vat', ...about });
          return NO_TAX;
        }
        const goods = category === 'K' || isGoods(account);
        if (goods && !EU.has(from)) note({ note: 'import', ...about });
        return boughtAbroad(from, goods, reduced);
      }
      if (category === 'AE' || category === 'K') return reversedAt(reduced);
      return rate === 0 ? '308302' : (boughtAt(rate, cash) ?? NO_TAX);
    };
    const lines = r.documentLines.get(key) ?? [];
    const parts = r.parts.get(key) ?? [];
    const whole = { account: undefined as string | undefined, deduct: (row?.deduct ?? 'full') as Deduct, reduced: row?.reduced === true };
    const line = new Map(lines.map((l) => [text(l.id), l]));
    const of = parts.length
      ? parts.map((p) => {
          const l = line.get(text(p.line_id));
          const [weight, all] = [cents(p.amount), cents(l?.net_amount)];
          return {
            rate: Number(p.vat_rate ?? 0), category: text(l?.vat_category), weight, description: text(p.description),
            quantity: l && all ? (Number(l.quantity ?? 1) * weight) / all : 1, unit: unitCode(l?.unit), account: text(p.account_id), deduct: (p.deduct ?? 'full') as Deduct, reduced: p.reduced === true, product: named(l?.product_id),
          };
        })
      : lines.length
      ? lines.map((l) => ({ ...whole, rate: Number(l.vat_rate ?? 0), category: text(l.vat_category), weight: cents(l.net_amount), description: text(l.description), quantity: Number(l.quantity ?? 1), unit: unitCode(l.unit), product: named(l.product_id) }))
      : breakdown(i).map((b) => ({ ...whole, rate: Number(b.rate ?? 0), category: text(b.category), weight: cents(b.base), description: about.number, quantity: 1, unit: 'C62', product: undefined }));
    return of.flatMap(({ rate, category, deduct, reduced, ...x }) => {
      const at = x.account ? codeOf(x.account) : bought;
      const codes = boughtFor(code(rate, category, at, reduced), deduct);
      return codes.map((c) => ({ ...x, weight: x.weight / codes.length, quantity: x.quantity / codes.length, code: c, rate: TAX_CODES[c]?.[0] ?? 0, goods: isGoods(at) }));
    });
  };

  const docOf = (key: string, bought: string): Doc | null => {
    if (docs.has(key)) return docs.get(key) as Doc | null;
    const [collection, id] = key.split(':') as [string, string];
    const party = rootParty(key);
    let doc: Doc | null = null;
    if (party && collection === 'invoices') {
      const row = r.invoices.get(id) as Row;
      doc = { key, kind: 'sale', row, party, items: saleItems(key, row) };
    } else if (party && collection === 'credit_notes') {
      const row = r.creditNotes.get(id) as Row;
      doc = { key, kind: 'credit_note', row, party, items: noteItems(key, row) };
    } else if (party && collection === 'purchase_invoices') {
      const row = r.purchases.get(id) as Row;
      doc = { key, kind: 'purchase', row, party, items: purchaseItems(key, row, bought, r.posted.find((p) => p.key === key)) };
    }
    docs.set(key, doc);
    return doc;
  };

  // ── The ledger ──
  const linesOf = new Map<string, Row[]>();
  for (const l of r.lines) {
    const list = linesOf.get(text(l.entry_id));
    if (list) list.push(l);
    else linesOf.set(text(l.entry_id), [l]);
  }
  const balances = new Map<string, Balance>();
  const partnerBalances = { customer: new Map<string, Balance & { code: string }>(), supplier: new Map<string, Balance & { code: string }>() };
  const move = <T extends Balance>(m: Map<string, T>, key: string, blank: T, amount: number, before: boolean) => {
    const b = m.get(key) ?? blank;
    if (before) b.opening += amount;
    b.closing += amount;
    m.set(key, b);
  };
  const net = (l: Row) => cents(l.debit) - cents(l.credit);
  const amountOf = (l: Row): Amount => {
    const lei = Math.abs(net(l));
    const currency = text(l.currency) || 'RON';
    return currency !== 'RON' && Number(l.amount_foreign) ? { lei, currency, foreign: Math.abs(cents(l.amount_foreign)) } : { lei };
  };

  const journals: Books['journals'] = [
    { id: 'VZ', name: 'Jurnal de vânzări', entries: [] },
    { id: 'CU', name: 'Jurnal de cumpărări', entries: [] },
    { id: 'TR', name: 'Jurnal de trezorerie', entries: [] },
    { id: 'DI', name: 'Operațiuni diverse', entries: [] },
  ];
  const sales: Invoice[] = [];
  const purchases: Invoice[] = [];
  const payments: Payment[] = [];

  /** What is booked for a document, divided over its lines. */
  const piecesOf = (doc: Doc, lines: Row[]): Map<Row, Piece[]> => {
    const out = new Map<Row, Piece[]>();
    const advance = (l: Row) => doc.kind !== 'purchase' && codeOf(l.account_id).startsWith('419');
    const plain = lines.filter((l) => (!sideOf(codeOf(l.account_id)) || advance(l)) && !isVat(codeOf(l.account_id)) && !isLost(l));
    const divided = new Set(doc.items.map((i) => i.account).filter(Boolean));
    // A supplier's invoice has one such line, unless it was divided, beside a cent or two of rounding.
    const base =
      doc.kind !== 'purchase' ? plain : divided.size ? plain.filter((l) => divided.has(text(l.account_id))) : plain.sort((a, b) => Math.abs(net(b)) - Math.abs(net(a))).slice(0, 1);
    const sign = doc.kind === 'purchase' ? 1 : -1;
    const goodsAccount = r.purposes.get('sales_goods');
    const apart = doc.kind === 'sale' && new Set(base.map((l) => text(l.account_id))).size > 1;
    for (const l of base) {
      const own = divided.size ? doc.items.filter((i) => i.account === text(l.account_id)) : apart ? doc.items.filter((i) => (advance(l) ? i.advance : !i.advance && (i.goods === true) === (text(l.account_id) === goodsAccount))) : doc.items;
      const items = own.length ? own : doc.items;
      const amounts = share(sign * net(l), items.map((i) => i.weight));
      out.set(l, items.map((item, k) => ({ item, account: codeOf(l.account_id), amount: amounts[k] as number, tax: 0 })));
    }
    const all = [...out.values()].flat();
    for (const p of all) if (owedByBuyer(p.item.code)) p.tax = Math.round((p.amount * p.item.rate) / 100);
    // The VAT that is booked, less what a buyer owes on both sides of the ledger.
    const vat = sign * total(lines.filter((l) => isVat(codeOf(l.account_id)) || isLost(l)).map((l) => net(l)));
    const taxed = all.filter((p) => p.item.rate && !owedByBuyer(p.item.code));
    share(vat, taxed.map((p) => p.amount * p.item.rate)).forEach((t, k) => {
      (taxed[k] as Piece).tax = t;
    });
    return out;
  };

  /**
   * VAT a person booked, and said what it is for: its code goes on its line and
   * on the line of its base, which is the one of that amount, or all that is
   * left when there is one kind of VAT. A customs declaration has no such line:
   * the goods are on the supplier's invoice.
   */
  const handVat = (lines: Row[], on: string): Map<Row, { code: string; tax: number }> => {
    const found = new Map<Row, { code: string; tax: number }>();
    const vats = lines.filter((l) => l.vat_kind);
    const bases = lines.filter((l) => !isVat(codeOf(l.account_id)) && !sideOf(codeOf(l.account_id)) && !isMoney(codeOf(l.account_id)));
    for (const v of vats) {
      const code = byHand(text(v.vat_kind), on);
      if (!code) continue;
      found.set(v, { code, tax: 0 });
      const left = bases.filter((l) => !found.has(l));
      const base = cents(v.vat_base);
      const one = left.find((l) => Math.abs(net(l)) === base);
      const of = one ? [one] : vats.length === 1 && Math.abs(Math.abs(total(left.map(net))) - base) <= 2 ? left : [];
      share(Math.abs(net(v)), of.map((l) => Math.abs(net(l)))).forEach((tax, k) => found.set(of[k] as Row, { code, tax }));
    }
    return found;
  };

  const entries = [...r.entries].sort((a, b) => day(a.date).localeCompare(day(b.date)) || text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id)));
  for (const e of entries) {
    const date = day(e.date);
    const lines = linesOf.get(text(e.id)) ?? [];
    const from = origin(e);
    const party = from && rootParty(from.root);
    const before = date < r.from;
    for (const l of lines) {
      const code = codeOf(l.account_id);
      move(balances, code, { account: code, opening: 0, closing: 0 }, net(l), before);
      const side = sideOf(code);
      const of = side && (party ?? lineParty(l));
      if (side && of) move(partnerBalances[side], `${of.code}|${code}`, { code: of.code, account: code, opening: 0, closing: 0 }, net(l), before);
    }
    if (before || date > r.to || !lines.length) continue;

    const taken = e.status === 'voided' || text(e.reference).startsWith('VOID-');
    const number = text(e.reference).replace(/^VOID-/, '');
    const bought = lines.map((l) => codeOf(l.account_id)).find((c) => !sideOf(c) && !isVat(c)) ?? '';
    const isDoc = from && (from.kind === 'sale' || from.kind === 'credit_note' || from.kind === 'purchase');
    const doc = from && docOf(isDoc ? from.key : from.root, bought);
    const pieces = doc && isDoc ? piecesOf(doc, lines) : new Map<Row, Piece[]>();
    const codes = [...new Set((doc?.items ?? []).filter((i) => i.rate && !notTaken(i.code)).map((i) => i.code))];
    // What a till sold and what employees spent say their VAT the same way: there is no invoice to read it from.
    const till = from?.kind === 'till';
    const says = till || from?.kind === 'expenses';
    const hand = from && !says ? new Map<Row, { code: string; tax: number }>() : handVat(lines, date);
    const closing = !from && lines.some((l) => /^442[34]/.test(codeOf(l.account_id)));

    const out: LedgerLine[] = [];
    for (const l of lines) {
      const code = codeOf(l.account_id);
      const kept = sideOf(code);
      const who = { customer: r.own, supplier: r.own };
      const of = kept && (party ?? lineParty(l));
      if (kept && of) {
        who.customer = kept === 'customer' ? of.code : '0';
        who.supplier = kept === 'supplier' ? of.code : '0';
      } else if (kept) note({ note: 'no_partner', date, number: number || undefined, partner: text(e.description).slice(0, 120), amount: Math.abs(net(l)) });
      const amount = amountOf(l);
      const common = { account: code, document: number, ...who, description: text(l.description) || text(e.description), side: net(l) < 0 || (net(l) === 0 && cents(l.credit)) ? ('C' as const) : ('D' as const) };
      const split = pieces.get(l);
      if (split) {
        const sign = Math.sign(total(split.map((p) => p.amount))) || 1;
        const by = new Map<string, { base: number; tax: number }>();
        for (const p of split) {
          const had = by.get(p.item.code) ?? { base: 0, tax: 0 };
          had.base = total([had.base, sign * p.amount]);
          had.tax = total([had.tax, sign * p.tax]);
          by.set(p.item.code, had);
        }
        for (const [tax, x] of by) if (x.base !== 0) out.push({ ...common, amount: by.size === 1 ? amount : { lei: x.base }, taxes: [{ code: tax, base: x.base, amount: x.tax }] });
        continue;
      }
      let own = [NO_TAX];
      const mine = hand.get(l);
      if (mine) {
        out.push({ ...common, amount, taxes: [{ code: mine.code, base: isVat(code) ? 0 : amount.lei, amount: mine.tax }] });
        continue;
      }
      if (isVat(code)) {
        // The amount stays 0 on the VAT accounts (ANAF's consistency tests 4 to 6): it is on the line of its base.
        if (codes.length) own = [...new Set(codes.map((c) => (code.startsWith('4428') ? c : dueCode(c))))];
        else if (closing) own = ['380200'];
        else if (!from || says) note({ note: 'vat_by_hand', date, number: number || undefined, partner: text(e.description).slice(0, 120), amount: Math.abs(net(l)) });
      }
      out.push({ ...common, amount, taxes: own.map((c) => ({ code: c, base: 0, amount: 0 })) });
    }

    const money = lines.filter((l) => isMoney(codeOf(l.account_id)));
    const settles = from ? from.kind === 'receipt' || from.kind === 'payment' : money.length > 0;
    const sold = from?.kind === 'sale' || from?.kind === 'credit_note';
    (journals[sold || till ? 0 : from?.kind === 'purchase' ? 1 : settles ? 2 : 3] as Books['journals'][number]).entries.push({
      id: text(e.id),
      date,
      entered: day(e.created_at) || date,
      description: text(e.description),
      customer: party && from?.root.startsWith('purchase') !== true ? party.code : party ? '0' : r.own,
      supplier: party && from?.root.startsWith('purchase') ? party.code : party ? '0' : r.own,
      lines: out,
    });
    if (taken) {
      if (isDoc && doc && text(e.reference).startsWith('VOID-') && day(doc.row.issue_date) < r.from) {
        note({ note: 'earlier_period', date: day(doc.row.issue_date), number, partner: doc.party.name, amount: total(lines.map((l) => Math.max(net(l), 0))) });
      }
      continue;
    }

    if (isDoc && doc) {
      const row = doc.row;
      const partner = lines.find((l) => sideOf(codeOf(l.account_id)) && !codeOf(l.account_id).startsWith('419'));
      const all = [...pieces.values()].flat().filter((p) => p.amount !== 0 || p.item.weight !== 0);
      const base = total(all.map((p) => p.amount));
      const tax = total(all.map((p) => (owedByBuyer(p.item.code) ? 0 : p.tax)));
      const foreign = partner ? amountOf(partner) : { lei: 0 };
      const rate = foreign.foreign ? foreign.lei / foreign.foreign : 0;
      const issued = day(row.issue_date);
      const delivered = doc.kind === 'sale' ? day(row.delivery_date) : day(row.vat_date);
      const invoice: Invoice = {
        number: text(row.number) || number,
        party: doc.party,
        account: partner ? codeOf(partner.account_id) : '',
        date: issued,
        taxPoint: delivered && (delivered < issued || doc.kind === 'purchase') ? delivered : issued,
        type: base < 0 ? '381' : '380',
        corrects: doc.kind === 'credit_note' ? text(r.invoices.get(text(row.original_invoice_id))?.number) || undefined : doc.kind === 'purchase' ? text(row.original_ref) || undefined : undefined,
        entry: text(e.id),
        posted: date,
        lines: all.map((p) => {
          const whole = total(all.filter((x) => x.item === p.item).map((x) => x.amount));
          return {
            account: p.account,
            goods: p.item.goods === true,
            product: p.item.product,
            description: p.item.description || text(e.description),
            // A line booked on two accounts has its quantity divided as its amount is.
            quantity: whole && whole !== p.amount ? (p.item.quantity * p.amount) / whole : p.item.quantity,
            unit: p.item.unit,
            amount: rate ? { lei: p.amount, currency: foreign.currency, foreign: Math.round(p.amount / rate) } : { lei: p.amount },
            tax: { code: p.item.code, base: p.amount, amount: p.tax },
          };
        }),
        net: base,
        gross: total([base, tax]),
      };
      if (invoice.lines.length) (doc.kind === 'purchase' ? purchases : sales).push(invoice);
    }

    if (settles) {
      const paid = from && r.paid.get(from.key);
      const at = money.map((l) => codeOf(l.account_id));
      const how = paid ? text(paid.payment_method) : at.some((c) => /^53[12]/.test(c)) ? 'cash' : at.some((c) => c.startsWith('5125')) ? 'card' : 'transfer';
      const [method, mechanism] = PAID_BY[how] ?? (PAID_BY.other as [string, string]);
      // Money between the firm's own accounts pays nobody.
      const to = lines.filter((l) => (party ? sideOf(codeOf(l.account_id)) : !isMoney(codeOf(l.account_id)) && !beside(codeOf(l.account_id))));
      if (to.length) {
        payments.push({
          reference: text(paid?.reference) || number || text(e.id).replace(/-/g, ''),
          entry: text(e.id),
          date,
          method,
          mechanism,
          description: text(e.description),
          lines: to.map((l) => {
            const code = codeOf(l.account_id);
            const of = sideOf(code) && (party ?? lineParty(l));
            const kept = of ? sideOf(code) : null;
            return {
              document: number,
              account: code,
              customer: kept === 'customer' ? (of as Party).code : kept ? '0' : r.own,
              supplier: kept === 'supplier' ? (of as Party).code : kept ? '0' : r.own,
              side: net(l) < 0 ? ('C' as const) : ('D' as const),
              amount: amountOf(l),
            };
          }),
        });
      }
    }
  }

  const listed = (m: Map<string, Balance & { code: string }>, used: Set<string>) =>
    [...m.values()]
      .filter((b) => b.opening !== 0 || b.closing !== 0 || used.has(`${b.code}|${b.account}`))
      .sort((a, b) => a.code.localeCompare(b.code) || a.account.localeCompare(b.account))
      .map((b) => ({ ...(parties.get(b.code) as Party), ...b }));
  const used = { customer: new Set<string>(), supplier: new Set<string>() };
  for (const t of journals.flatMap((j) => j.entries)) {
    for (const l of t.lines) {
      const side = sideOf(l.account);
      if (side && l[side] !== r.own) used[side].add(`${l[side]}|${l.account}`);
    }
  }
  const chart = new Map([...r.accounts].reverse().map((a) => [codeOf(a.id), a]));
  for (const code of balances.keys()) if (!inChart(code, r.basis)) note({ note: 'account_code', number: text(chart.get(code)?.code), partner: text(chart.get(code)?.name) });
  const customers = listed(partnerBalances.customer, used.customer);
  const suppliers = listed(partnerBalances.supplier, used.supplier);
  for (const p of new Map([...customers, ...suppliers].map((x) => [x.code, x])).values()) {
    if (unsure.has(p.code)) note({ note: 'partner_code', partner: p.name });
    if (!p.city) note({ note: 'partner_address', partner: p.name });
  }

  return {
    accounts: [...balances]
      .map(([code, b]) => ({ ...b, name: text(chart.get(code)?.name), type: text(chart.get(code)?.type), nature: natureOf(code, text(chart.get(code)?.type)) }))
      .sort((a, b) => a.account.localeCompare(b.account)),
    customers,
    suppliers,
    products: [...products.values()].sort((a, b) => a.code.localeCompare(b.code)),
    journals: journals.filter((j) => j.entries.length),
    sales,
    purchases,
    payments,
    notes,
  };
}
