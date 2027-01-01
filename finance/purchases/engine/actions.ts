import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { Unreadable } from './archive.js';
import {
  type Data,
  INVOICES,
  ITEMS,
  LINES,
  PARTNERS,
  PAYMENTS,
  type Row,
  insertLines,
  itemOf,
  qty,
  readFile,
  recordRead,
  records,
  sameDocument,
  withProducts,
} from './record.js';

// What a person does with a supplier's invoice. The engine runs each action as
// the caller, inside the request's transaction, through the data API; who may
// do what is the engine's rules on these collections. The collections are
// written only here and by the job (`writtenBy: "actions"`), so an invoice's
// status, its payments and what is left to pay cannot disagree.

const n = (v: unknown) => Number(v ?? 0);
/** To the cent, half away from zero: a credit note is its invoice with the sign changed, and 1.995 is 2. */
const round2 = (x: number) => (Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-6)) / 100 || 0;
/** Without the blanks a form sends for every field left empty. */
const filled = (d: Row): Row => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== '' && v != null));

async function invoice(host: Data, id: string): Promise<Row> {
  const inv = await host.collections.read(INVOICES, id);
  if (!inv) throw new ActionRefusal(404, 'invoice_not_found', 'No such supplier invoice.');
  return inv;
}

/** The status changes only from the one it was read in, checked on the locked row. */
const move = (host: Data, inv: Row, data: Row) =>
  host.collections.update(INVOICES, String(inv.id), data, { expect: { status: [String(inv.status)] } });

function only(inv: Row, statuses: string[], why: string) {
  if (!statuses.includes(String(inv.status))) throw new ActionRefusal(409, 'wrong_status', why);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** What a person's invoice says of the partner it is from. */
async function fromPartner(host: Data, id: string): Promise<{ copy: Row; terms: number }> {
  const p = await host.collections.read(PARTNERS, id);
  if (!p) throw new ActionRefusal(404, 'supplier_not_found', 'No such partner.');
  if (!p.is_supplier) await host.collections.update(PARTNERS, id, { is_supplier: true });
  const romanian = String(p.country ?? 'RO') === 'RO';
  return {
    terms: n(p.payment_terms),
    copy: {
      supplier_id: id,
      supplier_name: p.legal_name || p.name,
      supplier_tax_id: p.tax_id && p.vat_payer && romanian ? `RO${p.tax_id}` : (p.tax_id ?? null),
      supplier_reg_no: p.registration_no ?? null,
      supplier_address: p.address ?? null,
      supplier_city: p.city ?? null,
      supplier_county: p.county ?? null,
      supplier_country: p.country ?? 'RO',
      supplier_iban: p.iban ?? null,
    },
  };
}

/** Every line of an invoice. */
async function linesOf(host: Data, invoice_id: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const found = records(await host.collections.list(LINES, { filter: { invoice_id }, sort: 'id', limit: 500, page, count: 'none' }));
    out.push(...found);
    if (found.length < 500) return out;
  }
}

/** The products typed lines name by their SKU. */
async function bySku(host: Data, lines: Row[]): Promise<Map<string, unknown>> {
  const skus = [...new Set(lines.filter((l) => l.product).map((l) => String(l.product).trim()))];
  const found = skus.length ? records(await host.collections.list('products', { filter: { sku: { in: skus } }, limit: 500, count: 'none' })) : [];
  const ids = new Map(found.map((p) => [String(p.sku), p.id]));
  const missing = skus.filter((s) => !ids.has(s));
  if (missing.length) throw new ActionRefusal(400, 'product_not_found', `No product with the SKU ${missing.join(', ')}.`);
  return ids;
}

/**
 * An invoice entered by hand: from abroad, or on paper. The amounts follow from
 * the lines; a credit note's are typed as printed and kept negative.
 */
const createInvoice: ExtensionAction = async (input, host) => {
  const { lines: typed, ...rest } = input as Row & { lines: Row[] };
  const d = filled(rest);
  const { copy, terms } = await fromPartner(host, String(d.supplier_id));
  const credit = d.doc_type === 'credit_note';
  const sign = credit ? -1 : 1;
  const products = await bySku(host, typed);
  const lines = typed.map(filled).map((l) => {
    const quantity = sign * n(l.quantity ?? 1);
    return {
      description: String(l.description),
      quantity,
      unit: l.unit ?? null,
      unit_price: n(l.unit_price),
      vat_rate: n(l.vat_rate),
      net_amount: round2(quantity * n(l.unit_price)),
      ...(l.product ? { product_id: products.get(String(l.product).trim()), stock_quantity: qty(quantity) } : {}),
    };
  });
  const rates = new Map<number, number>();
  for (const l of lines) rates.set(l.vat_rate, round2((rates.get(l.vat_rate) ?? 0) + n(l.net_amount)));
  const vat_breakdown = [...rates]
    .sort(([a], [b]) => b - a)
    .map(([rate, base]) => ({ category: null, rate, base, vat: round2((base * rate) / 100), reason: null }));
  const subtotal = round2(vat_breakdown.reduce((s, b) => s + b.base, 0));
  const vat_total = round2(vat_breakdown.reduce((s, b) => s + b.vat, 0));
  const total = round2(subtotal + vat_total);
  const row: Row = {
    ...copy,
    ...Object.fromEntries(['currency', 'exchange_rate', 'vat_on_collection', 'notes'].filter((k) => k in d).map((k) => [k, d[k]])),
    doc_type: credit ? 'credit_note' : 'invoice',
    source: 'manual',
    number: String(d.number).trim(),
    issue_date: d.issue_date,
    due_date: d.due_date ?? addDays(String(d.issue_date), terms),
    subtotal,
    vat_total,
    total,
    payable: total,
    vat_breakdown,
  };
  if (await sameDocument(host, row)) {
    throw new ActionRefusal(409, 'already_recorded', `Invoice ${row.number} of ${row.supplier_name} is already recorded.`);
  }
  const made = await host.collections.insert(INVOICES, row);
  await insertLines(host, made.id, await withProducts(host, copy.supplier_id, lines));
  return made;
};

/** An e-Factura saved from SPV, as ANAF's archive or its XML, for a firm not connected to ANAF. */
const importFile: ExtensionAction = async (input, host) => {
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const file = await host.files.read((input as { file: string }).file);
  try {
    return await recordRead(host, await readFile(file.bytes), { source: 'file' });
  } catch (err) {
    if (err instanceof Unreadable) throw new ActionRefusal(422, 'unreadable', err.message);
    throw err;
  }
};

const receive: ExtensionAction = async (_input, host) => ({ job: await host.enqueue('receive', { again: true }) });

/** What a person may set on a received invoice; what the supplier wrote stays as written. */
const editInvoice: ExtensionAction = async (input, host) => {
  const { id, ...rest } = input as Row & { id: string };
  const inv = await invoice(host, id);
  only(inv, ['received', 'approved', 'partially_paid'], 'A paid or refused invoice is not changed.');
  const { supplier_id, ...data } = filled(rest);
  if (supplier_id && supplier_id !== inv.supplier_id) {
    only(inv, ['received'], 'The supplier is set before the invoice is approved.');
    await fromPartner(host, String(supplier_id));
    data.supplier_id = supplier_id;
    const same = await sameDocument(host, { ...inv, supplier_id });
    if (same) throw new ActionRefusal(409, 'already_recorded', `Invoice ${inv.number} of this supplier is already recorded.`);
  }
  if (!Object.keys(data).length) return inv;
  const after = await move(host, inv, data);
  if (data.supplier_id) {
    const lines = (await linesOf(host, id)).filter((l) => !l.product_id);
    for (const l of (await withProducts(host, supplier_id, lines)).filter((l) => l.product_id)) {
      await host.collections.update(LINES, String(l.id), { product_id: l.product_id, stock_quantity: l.stock_quantity });
    }
  }
  return after;
};

/**
 * Which product a line is, and how many stock units one invoiced unit holds (a
 * box of 12). It is remembered for the supplier's next invoices; without a
 * product, the line is none and it is forgotten.
 */
const setLineProduct: ExtensionAction = async (input, host) => {
  const d = filled(input as Row);
  const line = await host.collections.read(LINES, String(d.id));
  if (!line) throw new ActionRefusal(404, 'line_not_found', 'No such line.');
  if (line.stocked_at) throw new ActionRefusal(409, 'in_stock', 'These goods are in stock already; correct them with a stock movement.');
  const inv = await invoice(host, String(line.invoice_id));
  const product_id = d.product_id ?? null;
  if (product_id && !(await host.collections.read('products', String(product_id)))) {
    throw new ActionRefusal(404, 'product_not_found', 'No such product.');
  }
  const units = n(d.units ?? 1);
  const after = await host.collections.update(
    LINES,
    String(line.id),
    { product_id, stock_quantity: product_id ? qty(n(line.quantity) * units) : null },
    { expect: { stocked_at: [null] } },
  );
  if (inv.supplier_id) {
    const key = { supplier_id: inv.supplier_id, item: itemOf(line) };
    const known = records(await host.collections.list(ITEMS, { filter: key, limit: 1, count: 'none' }))[0];
    if (!product_id) {
      if (known) await host.collections.delete(ITEMS, String(known.id));
    } else if (known) await host.collections.update(ITEMS, String(known.id), { product_id, units });
    else await host.collections.insert(ITEMS, { ...key, product_id, units });
  }
  return after;
};

/**
 * The goods of an invoice into Inventory, each line once, at what it cost in
 * lei. A line that is no product, or one already in stock, stays as it is.
 */
const intoStock: ExtensionAction = async (input, host) => {
  const { id, warehouse } = filled(input as Row);
  const inv = await invoice(host, String(id));
  only(inv, ['received', 'approved', 'partially_paid', 'paid'], 'The goods of a refused invoice do not go into stock.');
  if (inv.doc_type !== 'invoice') throw new ActionRefusal(409, 'credit_note', 'Goods given back leave the stock with a movement in Inventory.');
  const goods = (await linesOf(host, String(id)))
    .filter((l) => l.product_id && !l.stocked_at && n(l.stock_quantity) > 0)
    .sort((a, b) => n(a.sort_order) - n(b.sort_order));
  if (!goods.length) throw new ActionRefusal(409, 'nothing_to_stock', 'Say first which product each line is; the lines already in stock do not go in again.');
  const rate = inv.currency === 'RON' ? 1 : n(inv.exchange_rate);
  if (!rate) throw new ActionRefusal(409, 'exchange_rate', `The invoice is in ${inv.currency}: set its exchange rate first, stock is valued in lei.`);
  // The lines first: a second press waits on them, then finds them in stock.
  const stocked_at = new Date().toISOString();
  for (const l of [...goods].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    await host.collections.update(LINES, String(l.id), { stocked_at }, { expect: { stocked_at: [null] } });
  }
  const lines = goods.map((l) => ({
    product_id: String(l.product_id),
    quantity: qty(n(l.stock_quantity)),
    unit_cost: Math.round(((n(l.net_amount) * rate) / n(l.stock_quantity)) * 1e4) / 1e4,
  }));
  const gone = new ActionRefusal(409, 'inventory_missing', 'Stock is kept by the extension Inventory (5.2.0 or newer), which is not active here.');
  if (!host.actions) throw gone;
  return host.actions
    .run('operations/inventory', 'takeIn', {
      reference: `${inv.supplier_name}: ${inv.number}`.slice(0, 200),
      ...(inv.order_ref ? { order: String(inv.order_ref).slice(0, 200) } : {}),
      ...(warehouse ? { warehouse } : {}),
      lines,
    })
    .catch((err) => {
      if ((err as { status?: unknown }).status === 404 && (err as { code?: unknown }).code === 'not_found') throw gone;
      throw err;
    });
};

const statusFor = (inv: Row, paid: number) =>
  paid === round2(n(inv.payable)) ? 'paid' : paid === 0 ? 'approved' : 'partially_paid';

/** The firm owes it: from here it can be paid, and later posted to accounting. */
const approve: ExtensionAction = async (input, host) => {
  const inv = await invoice(host, (input as { id: string }).id);
  only(inv, ['received'], 'Only an invoice waiting to be checked is approved.');
  if (!inv.supplier_id) throw new ActionRefusal(422, 'supplier_needed', 'Say first which partner this invoice is from.');
  const status = statusFor(inv, 0);
  const now = new Date().toISOString();
  return move(host, inv, { status, approved_at: now, ...(status === 'paid' ? { paid_at: now } : {}) });
};

const reject: ExtensionAction = async (input, host) => {
  const { id, reason } = input as { id: string; reason: string };
  const inv = await invoice(host, id);
  only(inv, ['received', 'approved'], 'An invoice with payments is not refused; delete the payments first.');
  return move(host, inv, { status: 'rejected', rejection_reason: reason, approved_at: null });
};

const reopen: ExtensionAction = async (input, host) => {
  const inv = await invoice(host, (input as { id: string }).id);
  only(inv, ['approved', 'rejected'], 'Only an approved or refused invoice without payments goes back to be checked.');
  return move(host, inv, { status: 'received', rejection_reason: null, approved_at: null });
};

/** Money paid, or a credit note used: without `amount`, all that is left. */
const recordPayment: ExtensionAction = async (input, host) => {
  const d = filled(input as Row);
  const inv = await invoice(host, String(d.id));
  only(inv, ['approved', 'partially_paid'], 'Only an approved invoice is paid.');
  const left = round2(n(inv.payable) - n(inv.amount_paid));
  const amount = round2(n(d.amount ?? left));
  if (amount === 0 || Math.sign(amount) !== Math.sign(left) || Math.abs(amount) > Math.abs(left)) {
    throw new ActionRefusal(409, 'exceeds_outstanding', `A payment is at most the ${left} left, with the same sign.`);
  }
  const paid = round2(n(inv.amount_paid) + amount);
  const status = statusFor(inv, paid);
  const after = await host.collections.update(
    INVOICES,
    String(inv.id),
    { amount_paid: paid, status, paid_at: status === 'paid' ? new Date().toISOString() : null },
    { expect: { amount_paid: [String(inv.amount_paid)], status: [String(inv.status)] } },
  );
  const payment = await host.collections.insert(PAYMENTS, {
    invoice_id: inv.id,
    amount,
    currency: inv.currency,
    payment_date: d.payment_date ?? todayIn(host.timezone),
    payment_method: d.payment_method ?? 'transfer',
    reference: d.reference ?? null,
  });
  return { payment, invoice: after };
};

const deletePayment: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const p = await host.collections.read(PAYMENTS, id);
  if (!p) throw new ActionRefusal(404, 'payment_not_found', 'No such payment.');
  const inv = await invoice(host, String(p.invoice_id));
  const paid = round2(n(inv.amount_paid) - n(p.amount));
  // First the invoice: a second delete of the same payment waits on its row, then finds the amount moved.
  const after = await host.collections.update(
    INVOICES,
    String(inv.id),
    { amount_paid: paid, status: statusFor(inv, paid), paid_at: null },
    { expect: { amount_paid: [String(inv.amount_paid)] } },
  );
  await host.collections.delete(PAYMENTS, id);
  return after;
};

/** Entered by mistake. One that came through ANAF is refused instead, or it would come again. */
const deleteInvoice: ExtensionAction = async (input, host) => {
  const inv = await invoice(host, (input as { id: string }).id);
  if (inv.efactura_id) throw new ActionRefusal(409, 'from_anaf', 'An invoice received through ANAF is refused, not deleted.');
  only(inv, ['received', 'rejected'], 'Only an invoice not approved yet is deleted.');
  await move(host, inv, { status: inv.status });
  await host.collections.delete(INVOICES, String(inv.id));
  return { deleted: inv.id };
};

export const purchaseActions = {
  createInvoice,
  importFile,
  receive,
  editInvoice,
  setLineProduct,
  intoStock,
  approve,
  reject,
  reopen,
  recordPayment,
  deletePayment,
  deleteInvoice,
};
