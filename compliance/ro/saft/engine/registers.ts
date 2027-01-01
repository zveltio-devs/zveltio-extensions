// The two D406 files that are not of a month: the assets of a year, from the
// register of `operations/assets`, and the stocks of a period, from the
// movements of `operations/inventory`. Amounts are whole cents. No reads, no writes.
import { type Books, type Note, type Product, type Records, booksOf, cents } from './books.js';
import { ASSET_MOVES, type Basis, type Row, day, inChart, partnerCode, text, unitCode } from './codes.js';

/** The ledger's balances alone: these files hold no entries. */
export function balancesOf(r: Pick<Records, 'from' | 'to' | 'own' | 'accounts' | 'entries' | 'lines'>): Books['accounts'] {
  const none = new Map<string, never>();
  return booksOf({ ...r, posted: [], purposes: none, invoices: none, creditNotes: none, purchases: none, documentLines: none, parts: none, paid: none, products: none, partners: none }).accounts;
}

const digits = (code: unknown) => text(code).replace(/\D/g, '');

export interface Asset {
  code: string;
  name: string;
  account: string;
  acquired: string;
  /** Its place in the catalogue of HG 2139/2004, or its kind while nobody said it. */
  group: string;
  years: number;
  method: string;
  costBegin: number;
  costEnd: number;
  added: number;
  disposed: number;
  begin: number;
  depreciation: number;
  up: number;
  down: number;
  accumulated: number;
  end: number;
}
export interface AssetMove {
  id: string;
  asset: string;
  type: string;
  description: string;
  date: string;
  entry: string;
  cost: number;
  book: number;
  amount: number;
}
export interface AssetBooks {
  accounts: Books['accounts'];
  assets: Asset[];
  moves: AssetMove[];
  notes: Note[];
}

/** Where an asset is kept when its account was not chosen. */
const KEPT_ON: Record<string, string> = { building: '212', equipment: '2131', vehicle: '2133', furniture: '214', software: '208', land: '2111', other: '214' };
const GROUP: Record<string, string> = { building: 'constructii', equipment: 'echipamente', vehicle: 'transport', furniture: 'mobilier', software: 'programe', land: 'terenuri', other: 'altele' };

export function assetsOf(r: { basis?: Basis; from: string; to: string; accounts: Row[]; balances: Books['accounts']; assets: Row[]; depreciation: Row[]; revaluations: Row[]; transfers: Row[] }): AssetBooks {
  const codes = new Map(r.accounts.map((a) => [text(a.id), digits(a.code)]));
  const of = (rows: Row[], id: unknown) => rows.filter((x) => x.asset_id === id);
  const assets: Asset[] = [];
  const moves: AssetMove[] = [];
  const notes: Note[] = [];
  for (const a of [...r.assets].sort((x, y) => text(x.code).localeCompare(text(y.code)))) {
    const acquired = day(a.purchase_date);
    const gone = a.status === 'disposed' ? day(a.disposed_at) : null;
    if (acquired > r.to || (gone && gone < r.from)) continue;
    const cost = cents(a.purchase_cost);
    const left = gone !== null && gone <= r.to;
    // What the books say of it: a period of the schedule counts once it is posted.
    const posted = of(r.depreciation, a.id).filter((x) => x.is_posted && day(x.period_date) <= r.to);
    const changes = of(r.revaluations, a.id).filter((x) => day(x.revaluation_date) <= r.to);
    const lost = (on: (d: string) => boolean) => posted.reduce((s, x) => s + (on(day(x.period_date)) ? cents(x.amount) : 0), 0);
    const step = (x: Row) => cents(x.new_value) - cents(x.previous_value);
    const changed = (on: (d: string) => boolean) => changes.reduce((s, x) => s + (on(day(x.revaluation_date)) ? step(x) : 0), 0);
    /** Its value in the books before a day, or at the end of it. */
    const worth = (date: string, whole = false) => {
      const on = (d: string) => d < date || (whole && d === date);
      return on(acquired) ? cost - lost(on) + changed(on) : 0;
    };
    const inside = (d: string) => d >= r.from && d <= r.to;
    const about = { number: text(a.code), partner: text(a.name) };
    const account = codes.get(text(a.asset_account_id)) ?? '';
    if (!account || !inChart(account, r.basis)) notes.push({ note: 'asset_account', ...about });
    if (!text(a.catalogue_code)) notes.push({ note: 'asset_group', ...about });
    const due = of(r.depreciation, a.id).filter((x) => !x.is_posted && day(x.period_date) <= (left ? (gone as string) : r.to) && cents(x.amount) !== 0);
    if (due.length) notes.push({ note: 'depreciation_due', date: day(due[0]?.period_date), ...about, amount: due.reduce((s, x) => s + cents(x.amount), 0) });

    const ups = changes.filter((x) => inside(day(x.revaluation_date)));
    assets.push({
      code: text(a.code),
      name: text(a.name),
      account: account || (KEPT_ON[text(a.category)] ?? '214'),
      acquired,
      group: text(a.catalogue_code) || (GROUP[text(a.category)] ?? 'altele'),
      years: Number(a.useful_life_years) || 1,
      method: a.depreciation_method === 'declining_balance' ? 'degresiva' : 'liniara',
      costBegin: acquired < r.from ? cost : 0,
      costEnd: left ? 0 : cost,
      added: inside(acquired) ? cost : 0,
      disposed: left ? worth(gone as string, true) : 0,
      begin: worth(r.from),
      depreciation: lost(inside),
      up: ups.reduce((s, x) => s + Math.max(step(x), 0), 0),
      down: ups.reduce((s, x) => s + Math.max(-step(x), 0), 0),
      accumulated: left ? 0 : lost(() => true),
      end: left ? 0 : worth(r.to, true),
    });
    const move = (type: string, date: string, id: unknown, description: string, amount: number, entry: unknown = '') =>
      inside(date) && moves.push({ id: text(id), asset: text(a.code), type, description, date, entry: text(entry), cost, book: worth(date, true), amount });
    move(ASSET_MOVES.bought, acquired, `${a.id}-in`, 'Achiziție', cost);
    for (const x of posted) if (cents(x.amount) !== 0) move(ASSET_MOVES.depreciation, day(x.period_date), x.id, 'Amortizare', cents(x.amount), x.journal_entry_id);
    for (const x of changes) if (step(x) !== 0) move(step(x) > 0 ? ASSET_MOVES.up : ASSET_MOVES.down, day(x.revaluation_date), x.id, 'Reevaluare', Math.abs(step(x)));
    for (const x of of(r.transfers, a.id)) move(ASSET_MOVES.moved, day(x.transfer_date), x.id, `Transfer: ${text(x.from_location) || '-'} → ${text(x.to_location)}`, 0);
    if (left) move(cents(a.disposal_value) ? ASSET_MOVES.sold : ASSET_MOVES.scrapped, gone as string, `${a.id}-out`, text(a.disposal_reason) || 'Scoatere din evidență', cents(a.disposal_value), a.disposal_entry_id);
  }
  moves.sort((x, y) => x.date.localeCompare(y.date) || x.asset.localeCompare(y.asset));
  return { accounts: r.balances, assets, moves, notes };
}

export interface Stock {
  warehouse: string;
  product: string;
  unit: string;
  price: number;
  openingQuantity: number;
  opening: number;
  closingQuantity: number;
  closing: number;
}
export interface StockMove {
  id: string;
  date: string;
  type: string;
  /** Into the firm's stock, out of it, or between its warehouses. */
  sign: 1 | -1 | 0;
  document: string;
  product: string;
  unit: string;
  quantity: number;
  value: number;
  from?: string;
  to?: string;
  supplier?: string;
  note: string;
}
export interface StockBooks {
  accounts: Books['accounts'];
  products: Product[];
  stock: Stock[];
  moves: StockMove[];
  owner: string;
  /** Where goods are kept in the books. */
  account: string;
  notes: Note[];
}

const KIND: Record<string, [type: string, sign: 1 | -1 | 0]> = { in: ['10', 1], out: ['30', -1], return: ['40', 1], transfer: ['80', 0], adjustment: ['110', 1] };

/** `moves` are every movement up to the end of the period, with the firm's day in `date`, in the order they were made. */
export function stocksOf(r: {
  from: string;
  own: string;
  balances: Books['accounts'];
  account: string;
  moves: (Row & { date: string })[];
  products: Map<string, Row>;
  warehouses: Map<string, Row>;
  /** Each product's cost price, for a movement recorded without one. */
  costs: Map<string, number>;
  /** The supplier of a movement that received an order. */
  supplierOf: (move: Row) => Row | undefined;
}): StockBooks {
  const notes: Note[] = [];
  const held = new Map<string, { product: string; warehouse: string; opening: number; closing: number }>();
  const average = { opening: new Map<string, number>(), closing: new Map<string, number>() };
  const names = new Map<string, string>();
  const nameOf = (id: string) => {
    const had = names.get(id);
    if (had) return had;
    // Two warehouses may have one name: the second says its id too.
    const name = text(r.warehouses.get(id)?.name) || id;
    const own = [...names.values()].includes(name) ? `${name.slice(0, 26)} ${id.slice(0, 8)}` : name;
    names.set(id, own);
    return own;
  };
  const codeOf = (id: string) => {
    const p = r.products.get(id);
    return text(p?.sku) || id;
  };
  const unitOf = (id: string) => unitCode(r.products.get(id)?.unit);
  const uncosted = new Set<string>();
  const moves: StockMove[] = [];
  for (const m of r.moves) {
    const [type, sign] = KIND[text(m.type)] ?? ['180', 1];
    const product = text(m.product_id);
    const quantity = Number(m.quantity);
    const put = (warehouse: string, q: number) => {
      const key = `${warehouse}|${product}`;
      const h = held.get(key) ?? { product, warehouse, opening: 0, closing: 0 };
      if (m.date < r.from) h.opening += q;
      h.closing += q;
      held.set(key, h);
    };
    const here = text(m.warehouse_id);
    const there = text(m.destination_warehouse_id);
    put(here, sign === 0 ? -quantity : sign * quantity);
    if (sign === 0 && there) put(there, quantity);
    const cost = m.unit_cost != null ? Number(m.unit_cost) : (r.costs.get(product) ?? 0);
    if (!cost) uncosted.add(product);
    const after = m.avg_cost_after != null ? Number(m.avg_cost_after) : cost;
    if (after) {
      if (m.date < r.from) average.opening.set(product, after);
      average.closing.set(product, after);
    }
    if (m.date < r.from) continue;
    const who = r.supplierOf(m);
    moves.push({
      id: text(m.id).replace(/-/g, ''),
      date: m.date,
      type,
      sign,
      document: text(m.reference),
      product: codeOf(product),
      unit: unitOf(product),
      quantity,
      value: cents(quantity * cost),
      ...(sign > 0 ? { to: nameOf(here) } : { from: nameOf(here) }),
      ...(sign === 0 && there ? { to: nameOf(there) } : {}),
      ...(who ? { supplier: partnerCode({ id: text(who.id), name: text(who.name), taxId: text(who.tax_id), city: '', county: '', country: (text(who.country) || 'RO').toUpperCase() }).code } : {}),
      note: text(m.note),
    });
  }
  for (const id of uncosted) notes.push({ note: 'stock_cost', number: codeOf(id), partner: text(r.products.get(id)?.name) });
  const used = new Set<string>();
  const stock: Stock[] = [];
  for (const h of held.values()) {
    if (Math.abs(h.opening) < 1e-9 && Math.abs(h.closing) < 1e-9 && !r.moves.some((m) => m.date >= r.from && m.product_id === h.product && [m.warehouse_id, m.destination_warehouse_id].includes(h.warehouse))) continue;
    const at = (when: 'opening' | 'closing') => average[when].get(h.product) ?? r.costs.get(h.product) ?? 0;
    used.add(h.product);
    stock.push({
      warehouse: nameOf(h.warehouse),
      product: codeOf(h.product),
      unit: unitOf(h.product),
      price: cents(at('closing')),
      openingQuantity: h.opening,
      opening: cents(h.opening * at('opening')),
      closingQuantity: h.closing,
      closing: cents(h.closing * at('closing')),
    });
  }
  stock.sort((a, b) => a.warehouse.localeCompare(b.warehouse) || a.product.localeCompare(b.product));
  return {
    accounts: r.balances,
    products: [...used].map((id) => ({ code: codeOf(id), goods: true, name: text(r.products.get(id)?.name), unit: unitOf(id), nc: text(r.products.get(id)?.nc_code) || undefined })).sort((a, b) => a.code.localeCompare(b.code)),
    stock,
    moves,
    owner: r.own,
    account: r.account,
    notes,
  };
}
