import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { orderHtml, receptionHtml } from './print';

// What procurement does beyond plain edits, as actions
// (`POST /ext/compliance/ro/procurement/actions/<name>`). The engine runs each as
// the caller, inside the request transaction, through the data API
// (`host.collections`): the collections' permissions, column rules, revisions,
// flows and audit are a PATCH's own, and a throw rolls back everything the
// action wrote. Orders, reception notes (NIR) and supplier evaluations are
// written only here (`writtenBy: "actions"`): their totals are computed from
// their lines, and an order or a note moves only along its status. Suppliers,
// contracts and budget lines are plain collections. Who may approve, receive or
// cancel an order is the engine's rules on these collections, not this file's:
// approving and cancelling write a row of `procurement_order_decisions` and are
// gated on that collection, so the operator can let one role buy and another
// decide (ADR 0015). A decision names the order's author (`order_author`), so
// the row rule `order_author neq user_id` keeps anyone from deciding their own
// order (ADR 0016).

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const O = 'procurement_orders';
const N = 'procurement_reception_notes';
const S = 'partners';
const E = 'procurement_supplier_evaluations';
const B = 'procurement_budget_lines';
const D = 'procurement_order_decisions';
const OL = 'procurement_order_lines';
const NL = 'procurement_reception_lines';
const OI = 'procurement_order_invoices';
const PAGE = 500;
/** An order counts as money spent once approved. */
const SPENT = ['approved', 'received'];

const cents = (x: number) => Math.round(x * 100);
const money = (c: number) => c / 100;

async function load(host: Host, collection: string, id: string, code: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, code, `No such ${what}.`);
  return row;
}

/** Every record matching `filter`, page by page. */
async function all(host: Host, collection: string, filter: Row): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: 'id', count: 'none' });
    const recs = (res.records as Row[]) ?? [];
    out.push(...recs);
    if (recs.length < PAGE) return out;
  }
}

/** A partner's CUI as a document writes it: with RO in front where it is registered for VAT. */
const cuiOf = (p: Row) => (p.vat_payer && /^\d/.test(String(p.tax_id ?? '')) ? `RO${p.tax_id}` : (p.tax_id as string | null));

/**
 * The supplier's name and CUI as of now, kept on the document for history. The
 * CUI of a partner is that supplier, so an inactive one is refused either way.
 */
async function supplierOf(host: Host, d: { supplier_id?: string; supplier_name?: string; supplier_cui?: string }) {
  let s: Row | null | undefined = null;
  if (d.supplier_id) s = await load(host, S, d.supplier_id, 'supplier_not_found', 'supplier');
  else if (d.supplier_cui) [s] = (await host.collections.list(S, { filter: { tax_id: d.supplier_cui.replace(/^\s*RO|\s/gi, '') }, limit: 1 })).records as Row[];
  if (s) {
    if (s.is_active === false) throw new ActionRefusal(409, 'supplier_inactive', 'An inactive supplier takes no new orders.');
    const supplier_cui = cuiOf(s) || d.supplier_cui;
    if (!supplier_cui) throw new ActionRefusal(409, 'supplier_cui_missing', `${s.name} has no CUI: add it to the partner first.`);
    return { supplier_id: s.id, supplier_name: s.legal_name || s.name, supplier_cui };
  }
  if (!d.supplier_name || !d.supplier_cui)
    throw new ActionRefusal(400, 'supplier_required', 'Name a registered supplier, or give the supplier name and CUI.');
  return { supplier_name: d.supplier_name, supplier_cui: d.supplier_cui };
}

/**
 * Move a document from one status to the next. The row is rewritten only while
 * it still holds a `from` status (`expect`), which locks it, so two decisions
 * landing together cannot both pass.
 */
async function move(host: Host, collection: string, id: string, from: string[], change: Row, code: string, message: string) {
  const r = await load(host, collection, id, collection === O ? 'order_not_found' : 'note_not_found', collection === O ? 'order' : 'reception note');
  if (!from.includes(String(r.status))) throw new ActionRefusal(409, code, message);
  return host.collections.update(collection, id, change, { expect: { status: from } });
}

/** Each line with the product its SKU names; the product says what the line left out. */
async function withProducts<T extends { product?: string; description?: string; unit?: string }>(host: Host, items: T[]) {
  const skus = [...new Set(items.flatMap((i) => i.product?.trim() || []))];
  const bySku = new Map((skus.length ? await all(host, 'products', { sku: { in: skus } }) : []).map((p) => [String(p.sku), p]));
  return items.map(({ product, ...i }, at) => {
    const sku = product?.trim();
    const p = sku ? bySku.get(sku) : undefined;
    if (sku && !p) throw new ActionRefusal(400, 'product_not_found', `No product with the SKU ${sku}.`);
    const description = i.description || p?.name;
    if (!description) throw new ActionRefusal(400, 'description_required', `Line ${at + 1}: name a product, or describe what it is.`);
    return { ...i, description: String(description), unit: i.unit || (p?.unit as string) || 'BUC', ...(p ? { product_id: p.id } : {}) };
  });
}

type OrderItem = { product?: string; description?: string; quantity: number; unit?: string; unit_price: number; vat_rate: number };

/** A draft order and its lines; the line totals, subtotal, VAT and total are computed here, in cents. */
const createOrder: ExtensionAction = async (input, host) => {
  const { items, supplier_id, supplier_name, supplier_cui, ...d } = input as Row & {
    items: OrderItem[];
    supplier_id?: string;
    supplier_name?: string;
    supplier_cui?: string;
  };
  const currency = String(d.currency ?? 'RON');
  if (d.budget_line_id) {
    const b = await load(host, B, String(d.budget_line_id), 'budget_line_not_found', 'budget line');
    // What an order takes from its line is a plain sum, so both are in one currency.
    if (b.currency !== currency) throw new ActionRefusal(409, 'budget_currency', `Budget line ${b.code} is in ${b.currency}, the order in ${currency}.`);
  }
  let subtotal = 0;
  let vat = 0;
  const lines = (await withProducts(host, items)).map((i) => {
    const net = cents(i.quantity * i.unit_price);
    const tax = Math.round((net * i.vat_rate) / 100);
    subtotal += net;
    vat += tax;
    return { ...i, total: money(net), vat: money(tax) };
  });
  const order = await host.collections.insert(O, {
    ...d,
    currency,
    ...(await supplierOf(host, { supplier_id, supplier_name, supplier_cui })),
    subtotal: money(subtotal),
    vat_total: money(vat),
    total: money(subtotal + vat),
    status: 'draft',
  });
  for (const [position, l] of lines.entries()) await host.collections.insert(OL, { order_id: order.id, position, ...l });
  return order;
};

/** A draft order removed; an approved order is cancelled instead, so the record stays. */
const deleteDraft: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await move(host, O, id, ['draft'], { status: 'draft' }, 'order_not_draft', 'Only a draft order is deleted; cancel an approved one.');
  await host.collections.delete(O, id);
  return { id };
};

const approveOrder: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const order = await move(host, O, id, ['draft'], { status: 'approved', approved_at: new Date().toISOString() }, 'order_not_draft', 'Only a draft order is approved.');
  await host.collections.insert(D, { order_id: id, decision: 'approved', order_author: order.created_by });
  return order;
};

const receiveOrder: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  return move(host, O, id, ['approved'], { status: 'received', received_at: new Date().toISOString() }, 'order_not_approved', 'Only an approved order is received.');
};

const cancelOrder: ExtensionAction = async (input, host) => {
  const { id, reason } = input as { id: string; reason: string };
  const order = await move(
    host,
    O,
    id,
    ['draft', 'approved'],
    { status: 'cancelled', cancellation_reason: reason, cancelled_at: new Date().toISOString() },
    'order_not_cancellable',
    'Only a draft or approved order is cancelled.',
  );
  await host.collections.insert(D, { order_id: id, decision: 'cancelled', reason, order_author: order.created_by });
  return order;
};

/**
 * The supplier's invoices for an order, from Supplier invoices: the one with the
 * number given, or those that name the order. Only this supplier's, and none refused.
 */
const linkInvoices: ExtensionAction = async (input, host) => {
  const d = input as { id: string; number?: string };
  const o = await load(host, O, d.id, 'order_not_found', 'order');
  if (!SPENT.includes(String(o.status))) throw new ActionRefusal(409, 'order_not_approved', 'Invoices are tied only to an approved order.');
  const number = d.number?.trim();
  const found = await all(host, 'purchase_invoices', {
    ...(number ? { number } : { order_ref: o.number }),
    ...(o.supplier_id ? { supplier_id: o.supplier_id } : { supplier_tax_id: o.supplier_cui }),
  }).catch((err) => {
    if ((err as { status?: unknown }).status !== 404) throw err;
    throw new ActionRefusal(409, 'purchases_missing', 'Supplier invoices are kept by the extension of that name, which is not active here.');
  });
  const invoices = found.filter((i) => i.status !== 'rejected');
  if (!invoices.length) {
    throw new ActionRefusal(404, 'invoice_not_found', number ? `No invoice ${number} from ${o.supplier_name}.` : `No invoice from ${o.supplier_name} names order ${o.number}; give its number.`);
  }
  const tied = new Set((await all(host, OI, { order_id: o.id })).map((t) => t.invoice_id));
  const fresh = invoices.filter((i) => !tied.has(i.id));
  for (const i of fresh) {
    await host.collections.insert(OI, { order_id: o.id, invoice_id: i.id, number: i.number, issue_date: i.issue_date, total: i.total, currency: i.currency });
  }
  return { linked: fresh.length };
};

const unlinkInvoice: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await load(host, OI, id, 'invoice_not_found', 'tied invoice');
  await host.collections.delete(OI, id);
  return { id };
};

type NoteItem = { product?: string; product_id?: unknown; description?: string; ordered_qty: number; received_qty: number; unit?: string; unit_price: number };

/**
 * A draft reception note (NIR); its value is what was received, at the unit
 * price. Against an order, the supplier and currency are the order's, and the
 * order must have been approved; without items, it received all that was ordered.
 */
const createReceptionNote: ExtensionAction = async (input, host) => {
  const { items, order_id, supplier_id, supplier_name, ...d } = input as Row & {
    items?: NoteItem[];
    order_id?: string;
    supplier_id?: string;
    supplier_name?: string;
  };
  let from: Row;
  if (order_id) {
    const o = await load(host, O, order_id, 'order_not_found', 'order');
    if (!SPENT.includes(String(o.status))) throw new ActionRefusal(409, 'order_not_approved', 'Goods are received only against an approved order.');
    from = { order_id, supplier_id: o.supplier_id ?? null, supplier_name: o.supplier_name, currency: o.currency };
  } else if (supplier_id) {
    const s = await load(host, S, supplier_id, 'supplier_not_found', 'supplier');
    from = { supplier_id, supplier_name: s.legal_name || s.name };
  } else if (supplier_name) {
    from = { supplier_name };
  } else {
    throw new ActionRefusal(400, 'supplier_required', 'Name an order, a registered supplier or the supplier name.');
  }
  const received: NoteItem[] =
    items ??
    (order_id ? await all(host, OL, { order_id }) : [])
      .sort(byPosition)
      .map((l) => ({ ...(l.product_id ? { product_id: l.product_id } : {}), description: String(l.description), ordered_qty: Number(l.quantity), received_qty: Number(l.quantity), unit: l.unit as string, unit_price: Number(l.unit_price) }));
  if (received.length === 0) throw new ActionRefusal(400, 'items_required', 'State what was received, or name the order it came from.');
  let total = 0;
  const lines = (await withProducts(host, received)).map((i) => {
    const c = cents(i.received_qty * i.unit_price);
    total += c;
    return { ...i, total: money(c) };
  });
  const note = await host.collections.insert(N, { ...d, ...from, total_value: money(total), status: 'draft' });
  for (const [position, l] of lines.entries()) await host.collections.insert(NL, { note_id: note.id, position, ...l });
  return note;
};

const confirmReceptionNote: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  return move(host, N, id, ['draft'], { status: 'confirmed', confirmed_at: new Date().toISOString() }, 'note_not_draft', 'A reception note is confirmed once.');
};

/**
 * The firm that buys, from invoicing's company details, or null: invoicing is
 * optional, and the caller may not be let to read it. The document then leaves
 * the place to be filled in by hand.
 */
async function buyer(host: Host): Promise<Row | null> {
  try {
    const [c] = (await host.collections.list('company_profile', { limit: 1 })).records as Row[];
    if (!c) return null;
    const address = [c.address, c.city, c.county].filter(Boolean).join(', ');
    return { name: c.legal_name || c.name, cui: c.tax_id && `${c.vat_payer ? 'RO' : ''}${c.tax_id}`, reg_com: c.reg_no, address, phone: c.phone, email: c.email };
  } catch (err) {
    if (![403, 404].includes(Number((err as { status?: unknown }).status))) throw err;
    return null;
  }
}

async function print(host: Host, html: string) {
  if (!host.pdf || !host.files) throw new Error('This engine gives actions no host.pdf or host.files.');
  const pdf = await host.pdf.render(html, { pageSize: 'A4', margin: 40 });
  return { file: (await host.files.put(pdf, { contentType: 'application/pdf' })).id };
}

const byPosition = (x: Row, y: Row) => Number(x.position) - Number(y.position);

/** The supplier's name and CUI are the ones the order keeps; where to write to them is as registered now. */
const printOrder: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const order = await load(host, O, id, 'order_not_found', 'order');
  const known = order.supplier_id ? await host.collections.read(S, String(order.supplier_id)) : null;
  const address = [known?.address, known?.city, known?.county].filter(Boolean).join(', ');
  const supplier = { ...known, address, reg_com: known?.registration_no, name: order.supplier_name, cui: order.supplier_cui };
  return print(host, orderHtml(order, (await all(host, OL, { order_id: id })).sort(byPosition), await buyer(host), supplier));
};

const printReceptionNote: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const note = await load(host, N, id, 'note_not_found', 'reception note');
  const order = note.order_id ? await host.collections.read(O, String(note.order_id)) : null;
  return print(host, receptionHtml(note, (await all(host, NL, { note_id: id })).sort(byPosition), order, await buyer(host)));
};

/** A supplier's scores for a period, replacing that period's earlier ones. */
const evaluateSupplier: ExtensionAction = async (input, host) => {
  const d = input as { supplier_id: string; period: string; quality_score: number; delivery_score: number; price_score: number; notes?: string };
  await load(host, S, d.supplier_id, 'supplier_not_found', 'supplier');
  const row = {
    ...d,
    notes: d.notes ?? null,
    overall_score: Math.round(((Number(d.quality_score) + Number(d.delivery_score) + Number(d.price_score)) / 3) * 100) / 100,
  };
  const [prev] = await all(host, E, { supplier_id: d.supplier_id, period: d.period });
  return prev ? host.collections.update(E, String(prev.id), row) : host.collections.insert(E, row);
};

/** What is left of a budget line once its approved and received orders are paid. */
const budgetRemaining: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const line = await load(host, B, id, 'budget_line_not_found', 'budget line');
  const orders = await all(host, O, { budget_line_id: id, status: { in: SPENT } });
  return money(orders.reduce((left, o) => left - cents(Number(o.total)), cents(Number(line.allocated))));
};

/** Each budget line with what approved and received orders charged to it. */
const budgetReport: ExtensionAction = async (input, host) => {
  const { year } = input as { year?: number };
  const lines = await all(host, B, year === undefined ? {} : { year });
  const spent = new Map<string, number>();
  for (const o of await all(host, O, { status: { in: SPENT } }))
    if (o.budget_line_id) spent.set(String(o.budget_line_id), (spent.get(String(o.budget_line_id)) ?? 0) + cents(Number(o.total)));
  const data = lines
    .map((l): Row => {
      const s = spent.get(String(l.id)) ?? 0;
      return { ...l, spent: money(s), remaining: money(cents(Number(l.allocated)) - s) };
    })
    .sort((x, y) => String(x.code).localeCompare(String(y.code)));
  return { data };
};

/**
 * A year's approved and received orders, summed `by` category, month or
 * supplier (the 20 largest). Sums are per currency: RON and EUR are not added.
 */
const spendingReport: ExtensionAction = async (input, host) => {
  const d = input as { by: 'category' | 'month' | 'supplier'; year?: number; supplier_id?: string };
  const year = d.year ?? Number(todayIn(host.timezone).slice(0, 4));
  const orders = await all(host, O, {
    status: { in: SPENT },
    date: { starts_with: String(year) },
    ...(d.supplier_id && { supplier_id: d.supplier_id }),
  });
  const group = (key: (o: Row) => Row) => {
    const m = new Map<string, Row & { total: number; count: number }>();
    for (const o of orders) {
      const k = { ...key(o), currency: o.currency };
      const id = JSON.stringify(k);
      const g = m.get(id) ?? { ...k, total: 0, count: 0 };
      g.total += cents(Number(o.total));
      g.count++;
      m.set(id, g);
    }
    return [...m.values()].map((g): Row & { total: number } => ({ ...g, total: money(g.total) }));
  };
  const byTotal = (x: { total: number }, y: { total: number }) => y.total - x.total;
  const rows = {
    category: () => group((o) => ({ category: o.category ?? null })).sort(byTotal),
    month: () => group((o) => ({ month: String(o.date).slice(0, 7) })).sort((x, y) => String(x.month).localeCompare(String(y.month))),
    supplier: () => group((o) => ({ supplier_name: o.supplier_name, supplier_cui: o.supplier_cui })).sort(byTotal).slice(0, 20),
  }[d.by]();
  return { rows, totals: { year } };
};

/** Contracts one run expires at most: a job makes at most 1,000 data API calls. */
const MAX_EXPIRED = 500;

/**
 * Active contracts whose end date has passed become expired; one that renews
 * by itself stays active. The engine runs it every hour (`jobs.ts`).
 */
export async function expireContracts(host: Pick<Host, 'collections' | 'timezone'>) {
  const res = await host.collections.list('procurement_contracts', {
    filter: { status: 'active', auto_renew: false, end_date: { lt: todayIn(host.timezone) } },
    sort: 'end_date',
    order: 'asc',
    limit: MAX_EXPIRED,
    count: 'none',
  });
  const late = (res.records as Row[]) ?? [];
  for (const c of late) {
    await host.collections.update('procurement_contracts', String(c.id), { status: 'expired' }, { expect: { status: ['active'] } });
  }
  return { expired: late.length };
}

export const procurementActions: Record<string, ExtensionAction> = {
  createOrder,
  deleteDraft,
  approveOrder,
  receiveOrder,
  cancelOrder,
  linkInvoices,
  unlinkInvoice,
  createReceptionNote,
  confirmReceptionNote,
  printOrder,
  printReceptionNote,
  evaluateSupplier,
  budgetRemaining,
  budgetReport,
  spendingReport,
};
