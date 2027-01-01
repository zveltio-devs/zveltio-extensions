// A supplier invoice read from its e-Factura, recorded: the job takes ANAF's
// messages, a person hands a file, both end here.
import { type ActionHost, ActionRefusal, type ExtensionJob } from '@zveltio/sdk/extension';
import { Unreadable, invoiceXml } from './archive.js';
import { type ReadInvoice, type ReadSupplier, readInvoice } from './ubl.js';

export type Row = Record<string, unknown>;
/** What an action and a job both have. */
export type Data = Pick<ActionHost, 'collections' | 'timezone'>;

export const INVOICES = 'purchase_invoices';
export const LINES = 'purchase_lines';
export const PAYMENTS = 'purchase_payments';
export const PROBLEMS = 'purchase_problems';
export const PARTNERS = 'partners';
/** Which product a supplier's item is, as a person last said (`setLineProduct`). */
export const ITEMS = 'purchase_items';
/** `compliance/ro/efactura`'s messages: an optional dependency. */
const MESSAGES = 'efactura_messages';

export const records = (res: Row) => (res.records as Row[]) ?? [];

/**
 * The partner an invoice comes from, by tax code; one met for the first time
 * becomes a partner. Someone the invoice gives no valid tax code for is left to
 * a person: a name alone would tie the invoice to the wrong firm.
 */
export async function supplierId(host: Data, s: ReadSupplier): Promise<string | null> {
  if (!s.tax_id) return null;
  const known = records(await host.collections.list(PARTNERS, { filter: { tax_id: s.tax_id }, limit: 1, count: 'none' }))[0];
  if (known) {
    if (!known.is_supplier) await host.collections.update(PARTNERS, String(known.id), { is_supplier: true });
    return String(known.id);
  }
  const { email, phone, ...rest } = s;
  const made = await host.collections.insert(PARTNERS, {
    ...rest,
    legal_name: s.name,
    is_supplier: true,
    is_customer: false,
    // What does not look like one would refuse the partner, and with it the invoice.
    ...(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : {}),
    ...(phone && /^\+?[\d\s().-]{6,20}$/.test(phone) ? { phone } : {}),
  });
  return String(made.id);
}

/** What the invoice says of its supplier, kept on it (ADR 0101, 6). */
export const supplierCopy = (s: ReadSupplier): Row => ({
  supplier_name: s.name,
  supplier_tax_id: s.tax_id && s.vat_payer && s.country === 'RO' ? `RO${s.tax_id}` : s.tax_id,
  supplier_reg_no: s.registration_no,
  supplier_address: s.address,
  supplier_city: s.city,
  supplier_county: s.county,
  supplier_country: s.country,
  supplier_iban: s.iban,
});

/** The same document, if it is here: a supplier uses a number once a day at most. */
export async function sameDocument(host: Data, of: Row): Promise<Row | undefined> {
  const filter = {
    number: of.number,
    issue_date: of.issue_date,
    doc_type: of.doc_type,
    ...(of.supplier_id ? { supplier_id: of.supplier_id } : { supplier_name: of.supplier_name }),
  };
  return records(await host.collections.list(INVOICES, { filter, limit: 1, count: 'none' }))[0];
}

/** What a supplier's item is known by: their code, or its name where they give none. */
export const itemOf = (line: Row): string => String(line.item_code || line.description).slice(0, 500);

/** To the four decimals stock keeps. */
export const qty = (v: number): number => Math.round(v * 1e4) / 1e4;

/** The lines with the product each was tied to before, from the same supplier. */
export async function withProducts(host: Data, supplierId: unknown, lines: Row[]): Promise<Row[]> {
  const items = [...new Set(lines.filter((l) => !l.product_id).map(itemOf))];
  if (!supplierId || !items.length) return lines;
  const known = new Map<string, Row>();
  // The names go in a query: a few at a time.
  for (let i = 0; i < items.length; i += 50) {
    const filter = { supplier_id: supplierId, item: { in: items.slice(i, i + 50) } };
    for (const k of records(await host.collections.list(ITEMS, { filter, limit: 50, count: 'none' }))) known.set(String(k.item), k);
  }
  return lines.map((l) => {
    const k = l.product_id ? undefined : known.get(itemOf(l));
    return k ? { ...l, product_id: k.product_id, stock_quantity: qty(Number(l.quantity) * Number(k.units)) } : l;
  });
}

export async function insertLines(host: Data, invoiceId: unknown, lines: Row[]): Promise<void> {
  for (const [sort_order, l] of lines.entries()) await host.collections.insert(LINES, { invoice_id: invoiceId, sort_order, ...l });
}

/** Deletes an invoice's lines; answers when their goods went into stock, if they did. */
async function dropLines(host: Data, invoiceId: string): Promise<unknown> {
  let stocked: unknown = null;
  for (;;) {
    const ls = records(await host.collections.list(LINES, { filter: { invoice_id: invoiceId }, limit: 500, count: 'none' }));
    for (const l of ls) {
      stocked ??= l.stocked_at;
      await host.collections.delete(LINES, String(l.id));
    }
    if (ls.length < 500) return stocked;
  }
}

/**
 * Record what was read. An invoice someone typed before its e-Factura came is
 * the same invoice: the e-Factura completes it, unless it was already decided
 * on with another total, which a person settles. One read from a file is that
 * e-Factura already: ANAF's message only gives it its id, and what a person
 * changed on it since stays.
 */
export async function recordRead(host: Data, inv: ReadInvoice, from: Row): Promise<Row> {
  const supplier_id = await supplierId(host, inv.supplier);
  const row: Row = { ...inv.head, ...supplierCopy(inv.supplier), supplier_id, ...from };
  const same = await sameDocument(host, row);
  const lines = await withProducts(host, supplier_id, inv.lines as unknown as Row[]);
  if (!same) {
    const made = await host.collections.insert(INVOICES, row);
    try {
      await insertLines(host, made.id, lines);
    } catch (err) {
      // The job goes on past a refusal, in the same transaction: no invoice stays without its lines.
      await host.collections.delete(INVOICES, String(made.id));
      throw err;
    }
    return made;
  }
  const id = String(same.id);
  if (same.source !== 'manual' && !(same.source === 'file' && from.efactura_id)) {
    throw new ActionRefusal(409, 'already_recorded', `Invoice ${same.number} of ${same.supplier_name} is already recorded.`);
  }
  if (same.source === 'manual' && same.status === 'received') {
    // Goods taken in from what was typed are not taken in again from the e-Factura's lines.
    const stocked_at = await dropLines(host, id);
    await insertLines(host, id, stocked_at ? lines.map((l) => ({ ...l, stocked_at })) : lines);
    // The term a person set stands where the invoice states none.
    return host.collections.update(INVOICES, id, { ...row, due_date: row.due_date ?? same.due_date }, { expect: { status: ['received'] } });
  }
  if (Number(same.total) !== inv.head.total || same.currency !== inv.head.currency) {
    throw new ActionRefusal(
      409,
      'recorded_otherwise',
      `Invoice ${same.number} of ${same.supplier_name} is recorded with a total of ${same.total} ${same.currency}; its e-Factura says ${inv.head.total} ${inv.head.currency}.`,
    );
  }
  return host.collections.update(INVOICES, id, from);
}

export const readFile = async (bytes: Uint8Array): Promise<ReadInvoice> => readInvoice(await invoiceXml(bytes));

const PAGE = 500;
/** A run has 60 seconds; past this the rest waits for the next one. */
const RUN_MS = 35_000;

/** `values` that a record of `collection` already holds in `field`. */
async function present(host: Data, collection: string, field: string, values: string[]): Promise<Set<string>> {
  if (!values.length) return new Set();
  const found = records(
    await host.collections.list(collection, { filter: { [field]: { in: values } }, fields: `id,${field}`, limit: PAGE, count: 'none' }),
  );
  return new Set(found.map((r) => String(r[field])));
}

/**
 * Every invoice ANAF brought from a supplier (`compliance/ro/efactura` fetches
 * them) that is not here yet. One that cannot be recorded is listed with the
 * reason and holds back nothing; `again` tries those once more.
 */
export const receive: ExtensionJob = async (input, host) => {
  const { again } = input as { again?: boolean };
  const until = Date.now() + RUN_MS;
  for (let page = 1; ; page++) {
    let found: Row[];
    try {
      found = records(
        await host.collections.list(MESSAGES, {
          filter: { tip: 'FACTURA PRIMITA', downloaded_at: { not_null: true } },
          fields: 'id,anaf_id',
          sort: 'created_at',
          order: 'asc',
          limit: PAGE,
          page,
          count: 'none',
        }),
      );
    } catch (err) {
      // e-Factura is not installed.
      if ((err as { status?: number }).status === 404) return;
      throw err;
    }
    const ids = found.map((m) => String(m.anaf_id));
    const here = await present(host, INVOICES, 'efactura_id', ids);
    const known = again ? here : new Set([...here, ...(await present(host, PROBLEMS, 'efactura_id', ids))]);
    for (const m of found) {
      if (known.has(String(m.anaf_id))) continue;
      if (Date.now() > until) return;
      await take(host, String(m.id));
    }
    if (found.length < PAGE) return;
  }
};

async function take(host: Data, messageId: string): Promise<void> {
  const m = await host.collections.read(MESSAGES, messageId);
  if (!m || typeof m.archive !== 'string') return;
  const efactura_id = String(m.anaf_id);
  const listed = records(await host.collections.list(PROBLEMS, { filter: { efactura_id }, limit: 1, count: 'none' }))[0];
  try {
    const bytes = Uint8Array.from(atob(m.archive), (c) => c.charCodeAt(0));
    await recordRead(host, await readFile(bytes), { source: 'efactura', efactura_id });
    if (listed) await host.collections.delete(PROBLEMS, String(listed.id));
  } catch (err) {
    // The document's own fault, or a rule of the data. Anything else is ours: the run fails and is tried again.
    const status = (err as { status?: number }).status ?? 500;
    if (!(err instanceof Unreadable) && status >= 500) throw err;
    const problem = (err as Error).message.slice(0, 1000);
    if (listed) await host.collections.update(PROBLEMS, String(listed.id), { problem });
    else await host.collections.insert(PROBLEMS, { efactura_id, details: m.detalii ?? null, problem });
  }
}
