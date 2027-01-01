import { ActionRefusal, type ExtensionAction, type JobHost, todayIn } from '@zveltio/sdk/extension';
import { WORDS, type Words } from './words.js';

// What invoicing does beyond plain edits, as actions (`POST /ext/finance/invoicing/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): the collections' permissions, column
// rules, revisions, flows and audit are a PATCH's own, and a throw rolls back
// everything the action wrote — a number claimed from a series included, so a
// refused invoice leaves no hole in the numbering. A draft has no number: it
// takes one when it is sent (`sendInvoice`), and only a draft is deleted
// (`deleteDraft`), so the series stays continuous. A status, number, series,
// paid amount, payment and series counter are written only here
// (`writtenBy: "actions"`): quotes, banking and time-tracking reach them by
// running these actions (`host.actions.run`), never by importing this file.
// The company profile, reminders and a series' name, padding and
// default are plain edits through `/api/data`; the status rule on `invoices`
// keeps a paid or cancelled invoice that way. Who may do what is the engine's
// rules on these collections, not this file's.

type Host = Parameters<ExtensionAction>[1];
/** What an action and a scheduled job (`jobs.ts`) both have. */
type Data = Pick<Host, 'collections' | 'timezone'>;
type Row = Record<string, unknown>;

const I = 'invoices';
const L = 'invoice_lines';
const CN = 'credit_notes';
const PAGE = 500;
// Romania's standard VAT rate since 1 August 2025 (Legea 141/2025), for a line that states none.
const STANDARD_VAT = 21;
const PAYABLE = ['sent', 'overdue', 'partially_paid'];

const n = (v: unknown) => Number(v ?? 0);
const round2 = (x: number) => Math.round(x * 100) / 100;
const day = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const records = (res: Row) => (res.records as Row[]) ?? [];

/** A form's blank fields, dropped: the Studio sends `''` for every field left empty. */
function blankless<T extends Row>(d: T): T {
  const out = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== '' && v != null)) as T;
  if (Array.isArray(d.lines)) (out as Row).lines = d.lines.map((l) => blankless(l as Row));
  return out;
}

async function load(host: Data, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace('_', ' ')}.`);
  return row;
}

/** Every record the filter matches, page by page, in ascending order (a list without `order` is descending). */
async function all(host: Data, collection: string, filter: Row, sort = 'id'): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const recs = records(await host.collections.list(collection, { filter, limit: PAGE, page, sort, order: 'asc', count: 'none' }));
    out.push(...recs);
    if (recs.length < PAGE) return out;
  }
}

/** A calendar date `days` later, in UTC: a typed date has no timezone. */
function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Months later, on the same day or the target month's last: 31 Jan + 1 month is 28/29 Feb, not 3 Mar. */
function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/**
 * A Romanian tax code's check digit (ANAF): the digits before the last,
 * weighted 7,5,3,2,1,7,5,3,2 right-aligned, times 10, mod 11, 10 counts as 0.
 * The `RO` prefix marks VAT registration, not identity, and is ignored.
 */
export function isValidCui(value: string): boolean {
  const digits = String(value).trim().toUpperCase().replace(/^RO/, '').replace(/\s/g, '');
  if (!/^\d{2,10}$/.test(digits)) return false;
  const padded = digits.slice(0, -1).padStart(9, '0');
  const key = '753217532';
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(padded[i]) * Number(key[i]);
  return ((sum * 10) % 11) % 10 === Number(digits.slice(-1));
}

/** A personal numeric code (CNP): 13 digits, the last one a check digit (weights 279146358279, mod 11, 10 counts as 1). */
export function isValidCnp(value: string): boolean {
  const cnp = String(value).trim();
  if (!/^[1-9]\d{12}$/.test(cnp)) return false;
  const key = '279146358279';
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(cnp[i]) * Number(key[i]);
  const rest = sum % 11;
  return (rest === 10 ? 1 : rest) === Number(cnp[12]);
}

/** The named series of a document type, else its default, else its oldest. */
async function findSeries(host: Data, docType: string, series?: string) {
  const found = records(
    await host.collections.list('document_series', {
      filter: { doc_type: docType, ...(series && { series }) },
      limit: 100,
      count: 'none',
    }),
  ).sort(
    (a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || String(a.created_at).localeCompare(String(b.created_at)),
  );
  const s = found[0];
  if (!s) {
    throw new ActionRefusal(
      400,
      'no_series',
      series ? `There is no ${docType} series "${series}".` : `No ${docType} series is configured.`,
    );
  }
  return s;
}

/**
 * Claim the next number of a series: the named one, else the type's default,
 * else its oldest. Cod fiscal art. 319 alin. (20) lit. a) wants the numbering
 * continuous per issuer. The counter moves only if nobody moved it since it
 * was read (`expect`); a concurrent claim waits on the row, fails the
 * precondition, and this reads again — so two invoices never share a number,
 * and a refusal later in the action rolls the claim back with everything else.
 */
async function claimNumber(host: Data, docType: string, series?: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const s = await findSeries(host, docType, series);
    const next = n(s.next_number);
    try {
      await host.collections.update('document_series', String(s.id), { next_number: next + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if ((err as { code?: unknown }).code === 'precondition_failed') continue;
      throw err;
    }
    return { number: `${s.series}-${String(next).padStart(n(s.padding) || 1, '0')}`, series: String(s.series) };
  }
  throw new ActionRefusal(409, 'series_busy', 'The series is being used by other requests; try again.');
}

/** The tenant's one company profile, or undefined while nobody has saved it. */
const company = async (host: Data) =>
  records(await host.collections.list('company_profile', { sort: 'created_at', order: 'asc', limit: 1, count: 'none' }))[0];

/** Whether an invoice under this VAT regime charges VAT. */
const chargesVat = (regime: unknown) => regime === 'standard' || regime === 'vat_on_collection';

/** The issuing company as it is now; copied onto the invoice so a later edit does not rewrite it. */
function seller(c: Row | undefined): Row {
  if (!c) return { seller_country: 'RO' };
  return {
    seller_name: c.legal_name || c.name,
    seller_tax_id: c.tax_id ?? null,
    seller_reg_no: c.reg_no ?? null,
    seller_address: c.address ?? null,
    seller_city: c.city ?? null,
    seller_county: c.county ?? null,
    seller_country: c.country ?? 'RO',
    seller_iban: c.iban ?? null,
    seller_bank: c.bank ?? null,
  };
}

const COMPANY = [
  'name', 'legal_name', 'tax_id', 'reg_no', 'vat_payer', 'vat_on_collection', 'vat_exemption_reason', 'address', 'city', 'county', 'country',
  'iban', 'bank', 'share_capital', 'email', 'phone', 'website', 'logo_url',
];

/**
 * The company profile is one record per tenant: the settings page saves the
 * whole form here, which edits the record or creates the first one. The tax
 * code's check digit is the collection's own validation rule.
 */
const saveCompany: ExtensionAction = async (input, host) => {
  const d = input as Row;
  const data = Object.fromEntries(COMPANY.filter((k) => k in d).map((k) => [k, d[k] === '' ? null : d[k]]));
  const row = await company(host);
  if (row) return host.collections.update('company_profile', String(row.id), data);
  // `singleton` is unique: a concurrent first save loses the insert and updates the winner's row.
  return host.collections.insert('company_profile', { ...data, singleton: 'company' }).catch(async (err) => {
    const won = await company(host);
    if (!won) throw err;
    return host.collections.update('company_profile', String(won.id), data);
  });
};

const PARTY = [
  'client_id', 'client_type', 'client_name', 'client_email', 'client_address', 'client_tax_id', 'client_reg_no',
  'client_city', 'client_county', 'client_country', 'seller_name', 'seller_tax_id', 'seller_reg_no',
  'seller_address', 'seller_city', 'seller_county', 'seller_country', 'seller_iban', 'seller_bank',
];
const AMOUNTS = [
  'currency', 'subtotal', 'tax_rate', 'tax_amount', 'total', 'discount_amount', 'discount_percent', 'vat_breakdown',
  'vat_regime', 'vat_exemption_reason', 'exchange_rate', 'exchange_date', 'tax_amount_ron', 'notes', 'footer_notes', 'po_number', 'language',
];
const LINE = ['product_id', 'description', 'quantity', 'unit', 'unit_price', 'tax_rate', 'total', 'sort_order', 'advance'];
const pick = (row: Row, keys: string[]) => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));

async function copyLines(host: Data, from: string, to: string): Promise<number> {
  const lines = await all(host, L, { invoice_id: from }, 'sort_order');
  for (const l of lines) {
    await host.collections.insert(L, {
      invoice_id: to,
      ...pick(l, LINE),
      metadata: l.metadata ?? {},
    });
  }
  return lines.length;
}

type LineIn = {
  description?: string;
  quantity?: number;
  unit?: string;
  unit_price?: number;
  tax_rate?: number;
  sort_order?: number;
  metadata?: Row;
  product?: string;
  advance?: boolean;
};

/** A line with its product, if it has one, looked up. */
type Named = Omit<LineIn, 'product'> & { product_id: string | null; description: string };

type InvoiceIn = Row & {
  client_id?: string;
  client_type?: string;
  client_name?: string;
  client_tax_id?: string;
  client_country?: string;
  doc_type?: string;
  series?: string;
  issue_date?: string;
  due_date?: string;
  due_days?: number;
  vat_regime?: string;
  vat_exemption_reason?: string;
  currency?: string;
  exchange_rate?: number;
  delegate_name?: string;
  discount_percent?: number;
  tax_rate?: number;
  lines: LineIn[];
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * What an invoice states about its client, where the caller says nothing else:
 * copied from the partner, so a later change of the partner leaves the issued
 * document as it was. A partner registered for VAT is named by its VAT code.
 */
async function clientOf(host: Host, id: string): Promise<Row> {
  const p = await load(host, 'partners', id, 'client');
  const foreign = String(p.country ?? 'RO').toUpperCase() !== 'RO';
  return {
    client_type: p.type === 'individual' ? 'individual' : 'company',
    client_name: p.legal_name || p.name,
    client_tax_id: p.tax_id && p.vat_payer && !foreign && /^\d/.test(String(p.tax_id)) ? `RO${p.tax_id}` : p.tax_id,
    client_reg_no: p.registration_no,
    client_address: p.address,
    client_city: p.city,
    client_county: p.county,
    client_country: p.country,
    client_email: p.email,
    // The data API sends a whole number as text too, and a day plus "15" is another month.
    due_days: p.payment_terms == null ? undefined : Number(p.payment_terms),
  };
}

/**
 * A line that names a product, by its code or id, takes from it what the
 * caller leaves out. The product's price is in its own currency, so it fits only
 * an invoice in that currency.
 */
async function fromProduct(host: Host, { product: key, ...l }: LineIn, currency: string): Promise<Named> {
  if (key) {
    const item = UUID.test(key)
      ? await host.collections.read('products', key)
      : records(await host.collections.list('products', { filter: { sku: key }, limit: 1, count: 'none' }))[0];
    // A retired product still bills what was agreed on it: a line with its price, as an accepted quote's.
    if (!item || (!item.is_active && l.unit_price === undefined)) throw new ActionRefusal(404, 'product_not_found', `There is no active product "${key}".`);
    if (l.unit_price === undefined && item.currency !== currency) {
      throw new ActionRefusal(409, 'product_currency', `${item.name} is priced in ${item.currency}, the invoice is in ${currency}: state the line's price.`);
    }
    return {
      ...l,
      product_id: String(item.id),
      description: l.description ?? String(item.name),
      unit: l.unit ?? (item.unit as string),
      unit_price: l.unit_price ?? n(item.sale_price),
      tax_rate: l.tax_rate ?? n(item.tax_rate),
    };
  }
  if (!l.description) throw new ActionRefusal(400, 'line_empty', 'A line has a description or a product.');
  return { ...l, product_id: null, description: l.description };
}

/**
 * Lines with their amounts, and the invoice's totals. Reverse charge and
 * exemption charge no VAT; the line rates still describe the goods.
 */
function priced<T extends { quantity: number; unit_price: number; tax_rate: number }>(
  of: T[],
  { discount, charged, exchangeRate }: { discount: number; charged: boolean; exchangeRate?: number | null },
) {
  const lines = of.map((l) => {
    const base = l.quantity * l.unit_price * (1 - discount / 100);
    return { ...l, base, vat: charged ? round2((base * l.tax_rate) / 100) : 0 };
  });
  const gross = lines.reduce((s, x) => s + x.quantity * x.unit_price, 0);
  const subtotal = lines.reduce((s, x) => s + x.base, 0);
  const tax = lines.reduce((s, x) => s + x.vat, 0);
  // The taxable base per rate, grouped from the lines so it cannot disagree with them.
  const byRate = new Map<number, { rate: number; base: number; vat: number }>();
  for (const x of lines) {
    const e = byRate.get(x.tax_rate) ?? { rate: x.tax_rate, base: 0, vat: 0 };
    e.base += x.base;
    e.vat += x.vat;
    byRate.set(x.tax_rate, e);
  }
  return {
    lines,
    sums: {
      discount_amount: round2(gross - subtotal),
      subtotal: round2(subtotal),
      tax_amount: round2(tax),
      total: round2(subtotal + tax),
      tax_amount_ron: exchangeRate ? round2(tax * exchangeRate) : null,
      vat_breakdown: [...byRate.values()]
        .sort((a, b) => b.rate - a.rate)
        .map((e) => ({ rate: e.rate, base: round2(e.base), vat: round2(e.vat) })),
    },
  };
}

const createInvoice: ExtensionAction = async (input, host) => {
  const given = blankless(input as InvoiceIn);
  const d: InvoiceIn = given.client_id ? { ...blankless(await clientOf(host, given.client_id)), ...given } : given;
  if (!d.client_name) throw new ActionRefusal(422, 'client_required', 'Pick the client, or name a one-off one.');
  const docType = d.doc_type ?? 'invoice';
  const firm = await company(host);
  // A firm that is not registered for VAT charges none on anything it sells (Cod fiscal art. 310).
  const registered = firm?.vat_payer !== false;
  if (!registered && d.vat_regime) {
    throw new ActionRefusal(409, 'seller_not_vat_registered', 'The company profile says that the firm is not registered for VAT: its invoices carry none, so leave the VAT regime empty.');
  }
  const regime = d.vat_regime ?? (!registered ? 'not_registered' : firm?.vat_on_collection ? 'vat_on_collection' : 'standard');
  const reason = d.vat_exemption_reason ?? (registered ? null : (firm?.vat_exemption_reason ?? null));
  const currency = d.currency ?? 'RON';
  if (d.client_type === 'company' && !d.client_tax_id) {
    throw new ActionRefusal(400, 'client_tax_id_required', 'An invoice to a company names its tax code (Cod fiscal art. 319).');
  }
  // Only Romanian codes: a foreign buyer's identifier follows its own country's rules.
  const roClient = !d.client_country || d.client_country.toUpperCase() === 'RO';
  // A private person may ask for their CNP on the invoice; a company is never known by one.
  const personal = d.client_type !== 'company' && isValidCnp(d.client_tax_id ?? '');
  if (d.client_tax_id && roClient && !personal && !isValidCui(d.client_tax_id)) {
    throw new ActionRefusal(400, 'client_tax_id_invalid', `"${d.client_tax_id}" is not a valid Romanian tax code: the check digit does not match.`);
  }
  if (regime === 'exempt' && !d.vat_exemption_reason) {
    throw new ActionRefusal(400, 'exemption_reason_required', 'An exempt invoice states the legal basis of the exemption (Cod fiscal art. 319).');
  }
  if (currency !== 'RON' && !d.exchange_rate) {
    throw new ActionRefusal(400, 'exchange_rate_required', `An invoice in ${currency} records its exchange rate to RON (Cod fiscal art. 290).`);
  }
  if (docType === 'delivery_note' && !d.delegate_name) {
    throw new ActionRefusal(400, 'delegate_required', 'A delivery note names who carries the goods.');
  }

  const issue = d.issue_date ?? todayIn(host.timezone);
  const due = d.due_date ?? addDays(issue, d.due_days ?? 30);
  const disc = d.discount_percent ?? 0;
  const named: Named[] = [];
  for (const l of d.lines) named.push(await fromProduct(host, l, currency));
  const { lines, sums } = priced(
    named.map((l, i) => ({
      l,
      quantity: l.quantity ?? 1,
      unit_price: l.unit_price ?? 0,
      tax_rate: registered ? (l.tax_rate ?? d.tax_rate ?? STANDARD_VAT) : 0,
      sort_order: l.sort_order ?? i,
    })),
    { discount: disc, charged: chargesVat(regime), exchangeRate: d.exchange_rate },
  );

  // The series must exist now; its number is claimed when the draft is sent.
  await findSeries(host, docType, d.series);
  const inv = await host.collections.insert(I, {
    ...pick(d, PARTY.filter((k) => k.startsWith('client_'))),
    ...seller(firm),
    ...pick(d, ['delegate_name', 'delegate_id_card', 'delegate_vehicle', 'delivery_date', 'exchange_date', 'notes', 'footer_notes', 'po_number', 'recurring_interval', 'language']),
    vat_exemption_reason: reason,
    automatic: d.automatic ?? 'by_hand',
    series: d.series ?? null,
    doc_type: docType,
    issue_date: issue,
    due_date: due,
    currency,
    vat_regime: regime,
    exchange_rate: d.exchange_rate ?? null,
    tax_rate: registered ? (d.tax_rate ?? STANDARD_VAT) : 0,
    discount_percent: disc,
    ...sums,
  });
  for (const x of lines) {
    await host.collections.insert(L, {
      invoice_id: inv.id,
      product_id: x.l.product_id,
      description: x.l.description,
      quantity: x.quantity,
      unit: x.l.unit ?? null,
      unit_price: x.unit_price,
      tax_rate: x.tax_rate,
      total: round2(x.base + x.vat),
      sort_order: x.sort_order,
      advance: x.l.advance ?? false,
      metadata: x.l.metadata ?? {},
    });
  }
  return inv;
};

/**
 * Money received against an issued invoice: the payment row and the invoice's
 * balance together. Without `amount`, the whole outstanding balance. The
 * balance moves only if nobody else moved it since it was read (`expect`), so
 * two payments landing together cannot both pass a check against the same
 * stale figure.
 */
const recordPayment: ExtensionAction = async (input, host) => {
  const d = input as { id: string; amount?: number; payment_date?: string; payment_method?: string; reference?: string; notes?: string };
  const inv = await load(host, I, d.id, 'invoice');
  if (!PAYABLE.includes(String(inv.status))) {
    throw new ActionRefusal(409, 'invoice_not_payable', 'Only a sent, overdue or partly paid invoice takes a payment.');
  }
  const outstanding = round2(n(inv.total) - n(inv.amount_paid));
  const amount = round2(d.amount ?? outstanding);
  if (amount <= 0 || amount > outstanding) {
    throw new ActionRefusal(409, 'exceeds_outstanding', `A payment is more than 0 and at most the outstanding ${outstanding}.`);
  }
  const paid = round2(n(inv.amount_paid) + amount);
  const full = paid >= n(inv.total);
  const invoice = await host.collections.update(
    I,
    d.id,
    { amount_paid: paid, status: full ? 'paid' : 'partially_paid', ...(full && { paid_at: new Date().toISOString() }) },
    { expect: { amount_paid: [String(inv.amount_paid)], status: [String(inv.status)] } },
  );
  const payment = await host.collections.insert('invoice_payments', {
    invoice_id: d.id,
    amount,
    currency: inv.currency,
    payment_date: d.payment_date ?? todayIn(host.timezone),
    payment_method: d.payment_method ?? 'transfer',
    reference: d.reference ?? null,
    notes: d.notes ?? null,
  });
  return { payment, invoice };
};

/**
 * Sent invoices past their due date become overdue, the longest due first. The
 * engine runs it every hour (`jobs.ts`); as an action it is the same, now.
 */
export async function passDue(host: Data) {
  const late = records(
    await host.collections.list(I, {
      filter: { status: 'sent', due_date: { lt: todayIn(host.timezone) } },
      sort: 'due_date',
      order: 'asc',
      limit: PAGE,
      count: 'none',
    }),
  );
  for (const r of late) await host.collections.update(I, String(r.id), { status: 'overdue' }, { expect: { status: ['sent'] } });
  return { marked: late.length };
}

const markOverdue: ExtensionAction = (_input, host) => passDue(host);

/** The invoice a proforma was converted into, if it was. */
const converted = async (host: Data, id: string): Promise<Row | undefined> =>
  records(await host.collections.list(I, { filter: { converted_from_id: id }, limit: 1, count: 'none' }))[0];

/** The advance invoices of a proforma that stand, each with the part of it that its credit notes left. */
async function advancesOf(host: Data, id: string): Promise<{ inv: Row; left: number }[]> {
  const out: { inv: Row; left: number }[] = [];
  for (const inv of await all(host, I, { advance_for_id: id, status: { neq: 'cancelled' } }, 'issue_date')) {
    const notes = await all(host, CN, { original_invoice_id: inv.id, status: { in: ['issued', 'partially_applied', 'applied'] } });
    const credited = notes.reduce((s, c) => s + n(c.total), 0);
    out.push({ inv, left: n(inv.total) ? Math.max(0, 1 - credited / n(inv.total)) : 0 });
  }
  return out;
}

/**
 * An invoice for part of a proforma, paid before the goods or the work: VAT is
 * due on an advance when it is received (Cod fiscal art. 282 alin. (2) lit. b)),
 * so it needs an invoice of its own. One line for each VAT rate of the
 * proforma, in proportion. The final invoice takes it off (`convertProforma`).
 */
const createAdvance: ExtensionAction = async (input, host) => {
  const { id, percent, amount } = blankless(input as { id: string; percent?: number; amount?: number });
  const p = await load(host, I, id, 'invoice');
  if (p.doc_type !== 'proforma') throw new ActionRefusal(409, 'not_a_proforma', 'An advance is invoiced on a proforma.');
  if (p.status === 'draft' || p.status === 'cancelled') throw new ActionRefusal(409, 'proforma_not_issued', 'Issue the proforma first: the advance names its number.');
  if (p.currency !== 'RON') {
    throw new ActionRefusal(409, 'advance_currency', 'An advance in another currency is taken off at the rate of its own day: make its invoice by hand, with lines marked as an advance.');
  }
  // As a conversion does: two advances at once, or one beside a conversion, take turns.
  await host.collections.update(I, id, { status: p.status }, { expect: { status: [String(p.status)] } });
  const done = await converted(host, id);
  if (done) throw new ActionRefusal(409, 'already_converted', `Already converted to ${done.number ?? 'a draft invoice'}.`);
  const total = n(p.total);
  const before = await advancesOf(host, id);
  const open = round2(before.reduce((s, a) => s - n(a.inv.total) * a.left, total));
  if ((amount === undefined) === (percent === undefined)) throw new ActionRefusal(400, 'advance_amount', 'Say how much the advance is: a percentage of the proforma, or an amount with VAT.');
  const asked = amount ?? round2((total * n(percent)) / 100);
  if (asked <= 0 || asked > open) throw new ActionRefusal(409, 'advance_too_large', `An advance is more than 0 and at most the ${open} not invoiced yet.`);
  const charged = chargesVat(p.vat_regime);
  const w = WORDS[String(p.language)] ?? (WORDS.ro as Words);
  // All that is left takes each rate's base to its end, so no cent stays on the final invoice.
  const taken = new Map<number, number>();
  for (const { inv, left } of asked === open ? before : []) {
    for (const b of (inv.vat_breakdown as Row[] | null) ?? []) taken.set(n(b.rate), (taken.get(n(b.rate)) ?? 0) + round2(n(b.base) * left));
  }
  const { lines, sums } = priced(
    ((p.vat_breakdown as { rate: number; base: number; vat: number }[] | null) ?? []).map((b, i) => ({
      quantity: 1,
      unit_price:
        asked === open ? round2(n(b.base) - (taken.get(n(b.rate)) ?? 0)) : round2((asked * (n(b.base) + n(b.vat))) / total / (charged ? 1 + n(b.rate) / 100 : 1)),
      tax_rate: n(b.rate),
      sort_order: i,
    })),
    { discount: 0, charged },
  );
  const today = todayIn(host.timezone);
  const inv = await host.collections.insert(I, {
    ...pick(p, [...PARTY, ...AMOUNTS]),
    ...sums,
    discount_percent: 0,
    doc_type: 'invoice',
    issue_date: today,
    due_date: day(p.due_date) > today ? p.due_date : today,
    advance_for_id: id,
  });
  for (const { base, vat, ...l } of lines) {
    await host.collections.insert(L, { ...l, invoice_id: inv.id, description: `${w.advance_on} ${p.number}`, total: round2(base + vat), advance: true, metadata: {} });
  }
  return inv;
};

/**
 * A proforma requests payment and records no supply. Converting copies it into
 * a draft invoice, numbered from the invoice series when sent, and remembers
 * its source. The advances invoiced on it are taken off, each line of theirs
 * with its own VAT.
 */
const convertProforma: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const p = await load(host, I, id, 'invoice');
  if (p.doc_type !== 'proforma') throw new ActionRefusal(409, 'not_a_proforma', 'Only a proforma converts to an invoice.');
  // A same-value write locks the proforma until commit, so a concurrent
  // conversion waits here and then sees this one's invoice.
  await host.collections.update(I, id, { status: p.status }, { expect: { status: [String(p.status)] } });
  const done = await converted(host, id);
  if (done) throw new ActionRefusal(409, 'already_converted', `Already converted to ${done.number ?? done.id}.`);
  const advances = await advancesOf(host, id);
  if (advances.some((a) => a.inv.status === 'draft')) {
    throw new ActionRefusal(409, 'advance_draft', 'An advance invoice on this proforma is still a draft: issue it, or delete it.');
  }
  const off: Row[] = [];
  const w = WORDS[String(p.language)] ?? (WORDS.ro as Words);
  for (const { inv, left } of advances) {
    if (left === 0) continue;
    for (const l of await all(host, L, { invoice_id: inv.id }, 'sort_order')) {
      off.push({ description: `${w.advance_off} ${inv.number}, ${day(inv.issue_date)}`, quantity: -1, unit_price: round2(n(l.unit_price) * left), tax_rate: n(l.tax_rate), advance: true });
    }
  }
  if (off.length) return lessAdvances(host, p, off);
  const inv = await host.collections.insert(I, {
    ...pick(p, [...PARTY, ...AMOUNTS, 'delivery_date', 'due_date']),
    doc_type: 'invoice',
    issue_date: todayIn(host.timezone),
    converted_from_id: id,
  });
  await copyLines(host, id, String(inv.id));
  return inv;
};

/** A proforma's draft invoice with advances taken off. A discount goes into the prices: the advances were agreed after it. */
async function lessAdvances(host: Host, p: Row, off: Row[]): Promise<Row> {
  const kept = (await all(host, L, { invoice_id: p.id }, 'sort_order')).map((l) => ({
    ...pick(l, LINE),
    quantity: n(l.quantity),
    unit_price: n(l.unit_price) * (1 - n(p.discount_percent) / 100),
    tax_rate: n(l.tax_rate),
    metadata: l.metadata ?? {},
  }));
  const { lines, sums } = priced([...kept, ...off.map((l) => ({ ...l, quantity: n(l.quantity), unit_price: n(l.unit_price), tax_rate: n(l.tax_rate), metadata: {} }))], {
    discount: 0,
    charged: chargesVat(p.vat_regime),
  });
  const inv = await host.collections.insert(I, {
    ...pick(p, [...PARTY, ...AMOUNTS, 'delivery_date', 'due_date']),
    ...sums,
    discount_percent: 0,
    doc_type: 'invoice',
    issue_date: todayIn(host.timezone),
    converted_from_id: p.id,
  });
  for (const [i, { base, vat, ...l }] of lines.entries()) {
    await host.collections.insert(L, { ...l, invoice_id: inv.id, sort_order: i, total: round2(base + vat) });
  }
  return inv;
}

/** The date of the invoice after this one, or null when it does not recur. */
function nextIssue(i: Row): string | null {
  const months = { monthly: 1, quarterly: 3, yearly: 12 }[String(i.recurring_interval)];
  return months ? addMonths(day(i.issue_date), months) : null;
}

/**
 * The next invoice of a recurring one: same client, lines and series, issued one
 * interval after it and due in as many days. Each invoice has one next: a second
 * call is refused, unless that next was deleted or cancelled. What makes the one
 * after it (`automatic`) moves on to the new invoice, so only the last of a
 * chain is looked at, and a next one that a person deletes is not made again.
 *
 * The seller is the company as it is now, its bank account included. When the
 * firm was registered for VAT since, or left it, the amounts follow
 * (`repriced`): without VAT, or with the standard rate on every line.
 */
async function makeNext(host: Data, id: string): Promise<{ invoice: Row; lines: number; repriced: boolean }> {
  const i = await load(host, I, id, 'invoice');
  const issue = nextIssue(i);
  if (!issue) throw new ActionRefusal(409, 'not_recurring', 'This invoice does not recur.');
  if (i.status === 'draft' || i.status === 'cancelled') {
    throw new ActionRefusal(409, 'invoice_not_issued', 'Only an issued invoice generates the next one.');
  }
  // Writing the row takes its lock, so two calls at once cannot both find no next invoice.
  await host.collections.update(I, id, { status: i.status, automatic: 'by_hand' }, { expect: { status: [String(i.status)] } });
  const next = records(await host.collections.list(I, { filter: { generated_from_id: id, status: { neq: 'cancelled' } }, limit: 1, count: 'none' }))[0];
  if (next) throw new ActionRefusal(409, 'already_generated', `The next invoice exists already: ${next.number ?? `a draft for ${day(next.issue_date)}`}.`);
  const term = Math.round((Date.parse(day(i.due_date)) - Date.parse(day(i.issue_date))) / 86_400_000);
  const firm = await company(host);
  const registered = firm?.vat_payer !== false;
  const repriced = Boolean(firm) && registered === (i.vat_regime === 'not_registered');
  const rate = registered ? STANDARD_VAT : 0;
  const lines = (await all(host, L, { invoice_id: id }, 'sort_order')).map((l) => ({
    ...pick(l, LINE),
    metadata: l.metadata ?? {},
    quantity: n(l.quantity),
    unit_price: n(l.unit_price),
    tax_rate: repriced ? rate : n(l.tax_rate),
  }));
  const again = priced(lines, { discount: n(i.discount_percent), charged: registered, exchangeRate: i.exchange_rate ? n(i.exchange_rate) : null });
  const inv = await host.collections.insert(I, {
    ...pick(i, [...PARTY, ...AMOUNTS, 'recurring_interval']),
    ...(firm && seller(firm)),
    ...(repriced && {
      ...again.sums,
      tax_rate: rate,
      vat_regime: registered ? (firm?.vat_on_collection ? 'vat_on_collection' : 'standard') : 'not_registered',
      vat_exemption_reason: registered ? null : (firm?.vat_exemption_reason ?? null),
    }),
    automatic: i.automatic ?? 'by_hand',
    series: i.series ?? null,
    doc_type: i.doc_type,
    issue_date: issue,
    due_date: addDays(issue, term),
    generated_from_id: id,
  });
  for (const { base, vat, ...l } of again.lines) {
    await host.collections.insert(L, { ...l, invoice_id: inv.id, ...(repriced && { total: round2(base + vat) }) });
  }
  return { invoice: inv, lines: lines.length, repriced };
}

const generateNext: ExtensionAction = async (input, host) => (await makeNext(host, (input as { id: string }).id)).invoice;

/** Whether the engine makes the next invoice of a recurring one, and whether it issues it. */
const automateNext: ExtensionAction = async (input, host) => {
  const { id, automatic } = input as { id: string; automatic: string };
  const i = await load(host, I, id, 'invoice');
  if (automatic !== 'by_hand') {
    if (!nextIssue(i)) throw new ActionRefusal(409, 'not_recurring', 'This invoice does not recur.');
    const next = records(await host.collections.list(I, { filter: { generated_from_id: id, status: { neq: 'cancelled' } }, limit: 1, count: 'none' }))[0];
    if (next) throw new ActionRefusal(409, 'already_generated', `The next invoice exists already: ${next.number ?? `a draft for ${day(next.issue_date)}`}. Choose it there.`);
  }
  if (automatic === 'send' && !i.client_email) {
    throw new ActionRefusal(409, 'no_client_email', "The client has no e-mail address on this invoice, so the next one cannot be sent.");
  }
  return host.collections.update(I, id, { automatic });
};

/**
 * Issue a draft: it takes the next number of its series (the one named at
 * create, else its type's default) and becomes `sent`. The status moves only
 * from draft (`expect`), so a draft is numbered once.
 */
async function issueDraft(host: Data, id: string, also: Row = {}): Promise<Row> {
  const inv = await load(host, I, id, 'invoice');
  if (inv.status !== 'draft') throw new ActionRefusal(409, 'invoice_not_draft', 'Only a draft is sent.');
  // A draft numbered at create (1.x, 2.0.0) keeps its number.
  const claimed = inv.number
    ? { number: inv.number, series: inv.series }
    : await claimNumber(host, String(inv.doc_type), inv.series ? String(inv.series) : undefined);
  const sent = await host.collections.update(
    I,
    id,
    { status: 'sent', number: claimed.number, series: claimed.series, ...also },
    { expect: { status: ['draft'] } },
  );
  // Its advances covered all of it: nothing is left to pay.
  if (inv.doc_type !== 'invoice' || !inv.converted_from_id || n(inv.total) !== 0) return sent;
  return host.collections.update(I, id, { status: 'paid', paid_at: new Date().toISOString() }, { expect: { status: ['sent'] } });
}

const sendInvoice: ExtensionAction = (input, host) => issueDraft(host, (input as { id: string }).id);

/** The data API calls one scheduled run may make, under the engine's 1,000: the rest waits an hour. */
const RUN_CALLS = 700;

/**
 * The next invoice of every recurring one that asks for it (`automatic`), on
 * its issue date. It is issued for `issue` and `send`, and stays a draft for a person when
 * issuing it unseen would be wrong: its date has passed, so its number would
 * follow later ones; it is in another currency, whose rate is the old one's;
 * the firm's VAT registration changed, so the client pays another amount; or its
 * series is gone. A draft holds the chain until it is sent. For `send` the
 * issued one also waits for `sendQueued`, which e-mails it.
 */
export async function runDue(host: Data) {
  const today = todayIn(host.timezone);
  const last = await all(host, I, { automatic: { in: ['draft', 'issue', 'send'] }, status: { in: [...PAYABLE, 'paid'] } }, 'issue_date');
  let calls = 0;
  let made = 0;
  let issued = 0;
  for (const i of last) {
    const date = nextIssue(i);
    if (!date || date > today) continue;
    if (calls >= RUN_CALLS) break;
    const next = await makeNext(host, String(i.id)).catch((err) => {
      // Made or changed by someone else since it was read.
      if (err instanceof ActionRefusal || (err as { code?: unknown }).code === 'precondition_failed') return null;
      throw err;
    });
    if (!next) {
      calls += 3;
      continue;
    }
    made++;
    calls += 11 + next.lines;
    if (i.automatic === 'draft' || date !== today || next.invoice.currency !== 'RON' || next.repriced) continue;
    try {
      await issueDraft(host, String(next.invoice.id), i.automatic === 'send' ? { email_status: 'queued' } : {});
      issued++;
    } catch (err) {
      // No series to number it from: the refusal came before any write.
      if (!(err instanceof ActionRefusal)) throw err;
    }
  }
  return { made, issued };
}

/**
 * Delete a draft, never an issued document: a draft holds no number, so the
 * series keeps no gap. The same-value write locks the row as a draft, so a
 * concurrent send cannot slip in between the check and the delete.
 */
const deleteDraft: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await load(host, I, id, 'invoice');
  if (inv.status !== 'draft') throw new ActionRefusal(409, 'invoice_not_draft', 'Only a draft is deleted; cancel an issued invoice.');
  await host.collections.update(I, id, { status: 'draft' }, { expect: { status: ['draft'] } });
  await host.collections.delete(I, id);
  return { deleted: id };
};

/** Cancel an invoice not yet paid; the status rule refuses a paid or cancelled one. */
const cancelInvoice: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await load(host, I, id, 'invoice');
  const final = inv.advance_for_id ? await converted(host, String(inv.advance_for_id)) : undefined;
  if (final && final.status !== 'cancelled') {
    throw new ActionRefusal(409, 'advance_taken_off', `This advance is taken off ${final.number ?? 'a draft invoice'}: cancel or delete that one first.`);
  }
  return host.collections.update(I, id, { status: 'cancelled', ...(inv.email_status === 'queued' ? { email_status: null } : {}) }, { expect: { status: ['draft', ...PAYABLE] } });
};

/** A new series, counting from `next_number` (a series carried over from another system starts past 1). */
const createSeries: ExtensionAction = async (input, host) => host.collections.insert('document_series', blankless(input as Row));

/**
 * The next quote number, for `finance/quotes` (`host.actions.run`): a quote
 * series lives here with the others. Only quotes: an invoice or credit note
 * takes its number when it is issued, so its series keeps no gap.
 */
const claimQuoteNumber: ExtensionAction = async (input, host) => {
  const { series } = input as { series?: string };
  return claimNumber(host, 'quote', series || undefined);
};

const createCreditNote: ExtensionAction = async (input, host) => {
  const d = blankless(input as Row) as {
    original_invoice_id?: string;
    client_id?: string;
    client_name?: string;
    client_email?: string;
    reason: string;
    issue_date?: string;
    currency?: string;
    lines: { description: string; quantity?: number; unit_price?: number; tax_rate?: number }[];
  };
  const original = d.original_invoice_id ? await load(host, I, d.original_invoice_id, 'invoice') : null;
  if (original?.client_id && d.client_id && original.client_id !== d.client_id) {
    throw new ActionRefusal(409, 'client_mismatch', 'The invoice the note corrects is of another client.');
  }
  const client = original ?? (d.client_id ? await clientOf(host, d.client_id) : null);
  const client_name = d.client_name ?? client?.client_name;
  if (!client_name) throw new ActionRefusal(422, 'client_required', 'Name the client, or the invoice the note corrects.');
  // A note gives back the VAT its invoice charged, whatever the standard rate is by now.
  // One that charged none, or a firm that charges none, gives none back.
  const withVat = original ? chargesVat(original.vat_regime ?? 'standard') : (await company(host))?.vat_payer !== false;
  const charged = original?.vat_breakdown as { rate: number }[] | undefined;
  const rate = charged?.length === 1 ? n(charged[0].rate) : n(original?.tax_rate ?? STANDARD_VAT);
  const lines = d.lines.map((l) => {
    const quantity = l.quantity ?? 1;
    const unit_price = l.unit_price ?? 0;
    const tax_rate = withVat ? (l.tax_rate ?? rate) : 0;
    return { description: l.description, quantity, unit_price, tax_rate, base: quantity * unit_price };
  });
  const subtotal = lines.reduce((s, l) => s + l.base, 0);
  const tax = lines.reduce((s, l) => s + (l.base * l.tax_rate) / 100, 0);
  // The series must exist now; the note's number is claimed when it is issued.
  await findSeries(host, 'credit_note');
  const cn = await host.collections.insert(CN, {
    original_invoice_id: d.original_invoice_id ?? null,
    client_id: original?.client_id ?? d.client_id ?? null,
    client_name,
    client_email: d.client_email ?? client?.client_email ?? null,
    reason: d.reason,
    issue_date: d.issue_date ?? todayIn(host.timezone),
    currency: d.currency ?? original?.currency ?? 'RON',
    subtotal: round2(subtotal),
    tax_amount: round2(tax),
    total: round2(subtotal + tax),
  });
  let sort = 0;
  for (const l of lines) {
    await host.collections.insert('credit_note_lines', {
      credit_note_id: cn.id,
      description: l.description,
      quantity: l.quantity,
      unit_price: l.unit_price,
      tax_rate: l.tax_rate,
      total: round2(l.base * (1 + l.tax_rate / 100)),
      sort_order: sort++,
    });
  }
  return cn;
};

/**
 * Issue a draft credit note: it takes the next number of the credit note series
 * and becomes `issued`, so a deleted draft leaves no gap. Only from draft
 * (`expect`), so a note is numbered once; a draft numbered before 2.2.0 keeps
 * its number.
 */
const issueCreditNote: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const cn = await load(host, CN, id, 'credit_note');
  if (cn.status !== 'draft') throw new ActionRefusal(409, 'credit_note_not_draft', 'Only a draft credit note is issued.');
  const number = cn.number ?? (await claimNumber(host, 'credit_note')).number;
  return host.collections.update(CN, id, { status: 'issued', number }, { expect: { status: ['draft'] } });
};

/**
 * An issued credit note against an issued invoice's balance, in the same
 * currency: what is left of the note, at most what is outstanding. The rest
 * stays on the note (`partially_applied`) for another invoice. Each
 * application is a `credit_note` payment on the invoice naming the note. Note
 * and invoice move only if nobody moved them since they were read (`expect`),
 * so one note never credits more than its total.
 */
const applyCreditNote: ExtensionAction = async (input, host) => {
  const { id, invoice_id } = input as { id: string; invoice_id: string };
  const cn = await load(host, CN, id, 'credit_note');
  if (cn.status !== 'issued' && cn.status !== 'partially_applied') {
    throw new ActionRefusal(409, 'credit_note_not_issued', 'Only an issued credit note with a balance left can be applied.');
  }
  const inv = await load(host, I, invoice_id, 'invoice');
  if (!PAYABLE.includes(String(inv.status))) {
    throw new ActionRefusal(409, 'invoice_not_payable', 'A credit note applies to a sent, overdue or partly paid invoice.');
  }
  if (cn.currency !== inv.currency) {
    throw new ActionRefusal(409, 'currency_mismatch', `The credit note is in ${cn.currency}, the invoice in ${inv.currency}.`);
  }
  const used = n(cn.applied_amount);
  const applied = round2(Math.min(n(cn.total) - used, n(inv.total) - n(inv.amount_paid)));
  if (applied <= 0) throw new ActionRefusal(409, 'nothing_to_apply', 'Nothing is left to credit.');
  const left = round2(n(cn.total) - used - applied);
  await host.collections.update(
    CN,
    id,
    { applied_amount: round2(used + applied), status: left > 0 ? 'partially_applied' : 'applied' },
    { expect: { status: [String(cn.status)], applied_amount: [String(cn.applied_amount)] } },
  );
  const paid = round2(n(inv.amount_paid) + applied);
  const full = paid >= n(inv.total);
  const invoice = await host.collections.update(
    I,
    invoice_id,
    { amount_paid: paid, status: full ? 'paid' : 'partially_paid', ...(full && { paid_at: new Date().toISOString() }) },
    { expect: { amount_paid: [String(inv.amount_paid)], status: [String(inv.status)] } },
  );
  await host.collections.insert('invoice_payments', {
    invoice_id,
    amount: applied,
    currency: inv.currency,
    payment_date: todayIn(host.timezone),
    payment_method: 'credit_note',
    reference: cn.number,
    credit_note_id: id,
  });
  return { applied_amount: applied, credit_note_left: left, invoice_status: invoice.status };
};

/** HTML-escape: every value printed on the invoice is free text somebody typed. */
export function esc(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const titleOf = (doc: Row, w: Words) =>
  ({ proforma: w.proforma, delivery_note: w.delivery_note, credit_note: w.credit_note })[String(doc.doc_type)] ?? w.invoice;
const numberOf = (doc: Row, w: Words) => (doc.number ? `${doc.series ? `${w.series} ${doc.series} ` : ''}${w.no} ${doc.number}` : w.draft);

/** A document as printed (Cod fiscal art. 319 alin. (20)). A draft says that it is one: it has no number yet. */
export function documentHtml(inv: Row, lines: Row[], language: unknown = inv.language): string {
  const lang = String(language) in WORDS ? String(language) : 'ro';
  const w = WORDS[lang];
  const breakdown = (Array.isArray(inv.vat_breakdown) ? inv.vat_breakdown : []) as Row[];
  const cur = esc(inv.currency);
  const money = (v: unknown) => `${n(v).toFixed(2)} ${cur}`;
  const regimeNote =
    inv.vat_regime === 'reverse_charge' ? w.reverse_charge
    : inv.vat_regime === 'vat_on_collection' ? w.vat_on_collection
    : inv.vat_regime === 'exempt' ? w.exempt
    : inv.vat_regime === 'non_taxable' ? w.non_taxable
    : inv.vat_regime === 'not_registered' ? w.not_registered
    : '';
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8">
<style>body{font-family:Arial,sans-serif;margin:40px;color:#222;font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{padding:7px 10px;border:1px solid #ddd;text-align:left}
th{background:#f5f5f5}.total-row{font-weight:bold;background:#fafafa}
.parties{display:flex;gap:40px;margin-top:24px}.party{flex:1}
.party h3{margin:0 0 6px;font-size:12px;text-transform:uppercase;color:#666}
.num{text-align:right}.dates{text-align:right}
.regime{margin-top:14px;padding:8px 10px;border-left:3px solid #444;background:#f7f7f7}
.vat-table{width:auto;min-width:320px}</style></head>
<body>
<div style="display:flex;justify-content:space-between;align-items:flex-start">
  <div><h1 style="margin:0">${titleOf(inv, w)}</h1>
    <div style="font-size:16px">${esc(numberOf(inv, w))}</div></div>
  <div class="dates">
    <strong>${w.issued}:</strong> ${esc(day(inv.issue_date))}<br>
    ${inv.delivery_date ? `<strong>${w.delivered}:</strong> ${esc(day(inv.delivery_date))}<br>` : ''}
    ${inv.due_date ? `<strong>${w.due}:</strong> ${esc(day(inv.due_date))}` : ''}
  </div>
</div>
<div class="parties">
  <div class="party">
    <h3>${w.seller}</h3>
    <strong>${esc(inv.seller_name ?? '—')}</strong><br>
    ${inv.seller_tax_id ? `${w.tax_id}: ${esc(inv.seller_tax_id)}<br>` : ''}
    ${inv.seller_reg_no ? `${w.reg_no}: ${esc(inv.seller_reg_no)}<br>` : ''}
    ${inv.seller_address ? `${esc(inv.seller_address)}<br>` : ''}
    ${inv.seller_iban ? `IBAN: ${esc(inv.seller_iban)}<br>` : ''}
    ${inv.seller_bank ? `${w.bank}: ${esc(inv.seller_bank)}` : ''}
  </div>
  <div class="party">
    <h3>${w.client}</h3>
    <strong>${esc(inv.client_name)}</strong><br>
    ${inv.client_tax_id ? `${w.tax_id}: ${esc(inv.client_tax_id)}<br>` : ''}
    ${inv.client_reg_no ? `${w.reg_no}: ${esc(inv.client_reg_no)}<br>` : ''}
    ${inv.client_address ? `${esc(inv.client_address)}<br>` : ''}
    ${inv.client_email ? `${esc(inv.client_email)}<br>` : ''}
    ${inv.po_number ? `${w.order}: ${esc(inv.po_number)}` : ''}
  </div>
</div>
${inv.delegate_name ? `<p>${w.delegate}: ${esc(inv.delegate_name)}${inv.delegate_id_card ? `, ${w.id_card} ${esc(inv.delegate_id_card)}` : ''}${inv.delegate_vehicle ? `, ${w.vehicle} ${esc(inv.delegate_vehicle)}` : ''}</p>` : ''}
<table>
  <thead><tr><th>${w.description}</th><th>${w.unit}</th><th class="num" align="right">${w.quantity}</th><th class="num" align="right">${w.price}</th><th class="num" align="right">${w.vat} %</th><th class="num" align="right">${w.line_total}</th></tr></thead>
  <tbody>
  ${lines.map((l) => `<tr><td>${esc(l.description)}</td><td>${esc(l.unit)}</td><td class="num" align="right">${esc(l.quantity)}</td><td class="num" align="right">${money(l.unit_price)}</td><td class="num" align="right">${esc(l.tax_rate)}%</td><td class="num" align="right">${money(l.total)}</td></tr>`).join('')}
  </tbody>
</table>
${breakdown.length > 0 && inv.vat_regime !== 'not_registered' ? `<table class="vat-table">
  <thead><tr><th>${w.vat_rate}</th><th class="num" align="right">${w.base}</th><th class="num" align="right">${w.vat}</th></tr></thead>
  <tbody>${breakdown.map((b) => `<tr><td>${esc(b.rate)}%</td><td class="num" align="right">${money(b.base)}</td><td class="num" align="right">${money(b.vat)}</td></tr>`).join('')}</tbody>
</table>` : ''}
<table style="width:auto;min-width:320px;margin-left:auto">
  <tr><td>${w.subtotal}</td><td class="num" align="right">${money(inv.subtotal)}</td></tr>
  ${n(inv.discount_amount) > 0 ? `<tr><td>${w.discount} (${esc(inv.discount_percent)}%)</td><td class="num" align="right">-${money(inv.discount_amount)}</td></tr>` : ''}
  <tr><td>${w.vat}</td><td class="num" align="right">${money(inv.tax_amount)}</td></tr>
  <tr class="total-row"><td>${inv.doc_type === 'credit_note' ? w.credited : w.to_pay}</td><td class="num" align="right">${money(inv.total)}</td></tr>
</table>
${inv.exchange_rate ? `<p>${w.rate}: 1 ${cur} = ${esc(inv.exchange_rate)} RON${inv.exchange_date ? ` ${w.rate_on} ${esc(day(inv.exchange_date))}` : ''}${inv.tax_amount_ron ? ` · ${w.vat_ron}: ${n(inv.tax_amount_ron).toFixed(2)} RON` : ''}</p>` : ''}
${regimeNote ? `<div class="regime">${regimeNote}${inv.vat_exemption_reason ? ` — ${esc(inv.vat_exemption_reason)}` : ''}</div>` : ''}
${inv.notes ? `<p><strong>${w.notes}:</strong> ${esc(inv.notes)}</p>` : ''}
${inv.footer_notes ? `<p style="font-size:11px;color:#666">${esc(inv.footer_notes)}</p>` : ''}
</body></html>`;
}

const pdfOf = (host: Pick<JobHost, 'pdf'>, doc: Row, lines: Row[], language: unknown) =>
  host.pdf.render(documentHtml(doc, lines, language), { pageSize: 'A4', margin: 40 });

/** The document as a stored PDF. Answered as it is, it is the file the front end hands to the person. */
async function print(host: Host, doc: Row, lines: Row[], language: unknown): Promise<{ file: string }> {
  if (!host.pdf || !host.files) throw new Error('This engine gives actions no host.pdf or host.files.');
  const pdf = await pdfOf({ pdf: host.pdf }, doc, lines, language);
  return { file: (await host.files.put(pdf, { contentType: 'application/pdf' })).id };
}

const renderInvoice: ExtensionAction = async (input, host) => {
  const { id, language } = input as { id: string; language?: string };
  const inv = await load(host, I, id, 'invoice');
  return print(host, inv, await all(host, L, { invoice_id: id }, 'sort_order'), language ?? inv.language);
};

/** What an issued document's e-mail says to its client, in the document's language, and its PDF's name. */
function messageOf(inv: Row): { subject: string; text: string; filename: string } {
  const w = WORDS[String(inv.language)] ?? WORDS.ro;
  const name = `${titleOf(inv, w)} ${inv.number}`;
  const text = [
    w.hello,
    '',
    `${w.attached} ${name}`,
    `${w.issued}: ${day(inv.issue_date)}`,
    ...(inv.doc_type === 'delivery_note' ? [] : [`${w.to_pay}: ${n(inv.total).toFixed(2)} ${inv.currency}`]),
    ...(inv.due_date && inv.doc_type !== 'delivery_note' ? [`${w.due}: ${day(inv.due_date)}`] : []),
    '',
    w.regards,
    String(inv.seller_name ?? ''),
  ].join('\n');
  return {
    subject: inv.seller_name ? `${name}, ${inv.seller_name}` : name,
    text,
    filename: `${String(inv.number).replace(/[^\p{L}\p{N}._-]+/gu, '-')}.pdf`,
  };
}

/**
 * An issued document as a message to its client, left among the Mail
 * extension's drafts with the PDF attached and a text in the document's
 * language. Nothing is sent here: the person reads the draft and sends it from
 * there (a view opens only its own extension's pages, ADR 0047).
 */
const emailInvoice: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await load(host, I, id, 'invoice');
  if (inv.status === 'draft' || inv.status === 'cancelled') {
    throw new ActionRefusal(409, 'invoice_not_issued', 'Only an issued invoice is sent to its client.');
  }
  if (!host.actions) throw new Error('This engine gives actions no host.actions.');
  const { file } = await print(host, inv, await all(host, L, { invoice_id: id }, 'sort_order'), inv.language);
  const { subject, text, filename } = messageOf(inv);
  try {
    const made = (await host.actions.run('communications/mail', 'newDraft', {
      ...(inv.client_email ? { to: [String(inv.client_email)] } : {}),
      subject,
      text,
      attachments: [{ id: file, name: filename, type: 'application/pdf' }],
    })) as { params: { id: string } };
    return {
      view: {
        type: 'list',
        collection: 'mail_drafts',
        title: 'invoicing.emailReady',
        filter: [{ field: 'id', op: 'eq', value: made.params.id }],
        fields: ['to_recipients', 'subject'],
      },
    };
  } catch (err) {
    if ((err as { status?: unknown }).status !== 404) throw err;
    throw new ActionRefusal(409, 'mail_missing', 'Install and turn on the Mail extension to send invoices by e-mail.');
  }
};

/** A credit note names both parties as its invoice did, in its language; one without an invoice, the firm as it is now. */
const renderCreditNote: ExtensionAction = async (input, host) => {
  const { id, language } = input as { id: string; language?: string };
  const cn = await load(host, CN, id, 'credit_note');
  const original = cn.original_invoice_id ? await host.collections.read(I, String(cn.original_invoice_id)) : null;
  const firm = original ? undefined : await company(host);
  const parties = original
    ? pick(original, [...PARTY, 'vat_regime', 'vat_exemption_reason'])
    : { ...seller(firm), ...(firm?.vat_payer === false && { vat_regime: 'not_registered', vat_exemption_reason: firm.vat_exemption_reason }) };
  const spoken = String(language ?? original?.language ?? 'ro');
  const w = WORDS[spoken] ?? WORDS.ro;
  const reason = [`${w.reason}: ${cn.reason}`, original?.number && `${w.corrects} ${original.number} ${w.corrects_of} ${day(original.issue_date)}`];
  return print(
    host,
    { ...parties, ...cn, doc_type: 'credit_note', notes: reason.filter(Boolean).join('. ') },
    await all(host, 'credit_note_lines', { credit_note_id: id }, 'sort_order'),
    spoken,
  );
};

/** Messages one run sends, under the engine's 50: the rest waits an hour. */
const RUN_MAILS = 40;
/** A run ends well within this, so a message still "sending" after it was cut short. */
const CUT_SHORT_MS = 30 * 60_000;

/**
 * E-mail every invoice that waits for it (`email_status: queued`) to its
 * client, with the PDF, through the engine's mail server. Each is claimed
 * before it is sent and its outcome is written after, so no two runs send the
 * same one. One whose run was cut short in between may have gone or not: it
 * becomes `unknown`, and a person decides (`retryEmail`).
 */
export async function sendQueued(host: Data & Pick<JobHost, 'pdf' | 'mail'>) {
  for (const i of await all(host, I, { email_status: 'sending' })) {
    if (Date.now() - Date.parse(String(i.emailed_at)) < CUT_SHORT_MS) continue;
    await host.collections.update(I, String(i.id), { email_status: 'unknown' }, { expect: { email_status: ['sending'] } });
  }
  const issued = [...PAYABLE, 'paid'];
  const waiting = records(
    await host.collections.list(I, { filter: { email_status: 'queued', status: { in: issued } }, sort: 'issue_date', order: 'asc', limit: RUN_MAILS, count: 'none' }),
  );
  if (!waiting.length) return { sent: 0, failed: 0 };
  const company = records(await host.collections.list('company_profile', { sort: 'created_at', order: 'asc', limit: 1, count: 'none' }))[0];
  let sent = 0;
  let failed = 0;
  for (const { id } of waiting as { id: string }[]) {
    let inv: Row;
    try {
      inv = await host.collections.update(
        I,
        id,
        { email_status: 'sending', emailed_at: new Date().toISOString(), email_error: null },
        { expect: { email_status: ['queued'], status: issued } },
      );
    } catch (err) {
      // Cancelled or claimed since it was read.
      if ((err as { code?: unknown }).code === 'precondition_failed') continue;
      throw err;
    }
    let outcome: Row = { email_status: 'sent' };
    if (!inv.client_email) outcome = { email_status: 'no_address' };
    else {
      try {
        const { subject, text, filename } = messageOf(inv);
        const content = await pdfOf(host, inv, await all(host, L, { invoice_id: id }, 'sort_order'), inv.language);
        await host.mail.send({
          to: [String(inv.client_email)],
          subject,
          text,
          ...(company?.email ? { replyTo: String(company.email) } : {}),
          attachments: [{ filename, contentType: 'application/pdf', content }],
        });
      } catch (err) {
        outcome = { email_status: 'failed', email_error: (err instanceof Error ? err.message : String(err)).slice(0, 500) };
      }
    }
    await host.collections.update(I, id, outcome, { expect: { email_status: ['sending'] } });
    if (outcome.email_status === 'sent') sent++;
    else failed++;
  }
  return { sent, failed };
}

/** Put an e-mail that did not go, or may not have, back in the queue, to the address on the invoice or a corrected one. */
const retryEmail: ExtensionAction = async (input, host) => {
  const { id, client_email } = blankless(input as Row) as { id: string; client_email?: string };
  const inv = await load(host, I, id, 'invoice');
  if (!client_email && !inv.client_email) throw new ActionRefusal(409, 'no_client_email', 'Give the address to send the invoice to.');
  if (!['failed', 'no_address', 'unknown'].includes(String(inv.email_status))) {
    throw new ActionRefusal(409, 'email_not_failed', 'Only an e-mail that did not go is sent again.');
  }
  return host.collections.update(
    I,
    id,
    { email_status: 'queued', email_error: null, ...(client_email ? { client_email } : {}) },
    { expect: { email_status: [String(inv.email_status)], status: [...PAYABLE, 'paid'] } },
  );
};

export const invoicingActions: Record<string, ExtensionAction> = {
  saveCompany,
  createInvoice,
  recordPayment,
  markOverdue,
  createAdvance,
  convertProforma,
  generateNext,
  automateNext,
  sendInvoice,
  deleteDraft,
  cancelInvoice,
  createSeries,
  claimQuoteNumber,
  createCreditNote,
  issueCreditNote,
  applyCreditNote,
  renderInvoice,
  emailInvoice,
  retryEmail,
  renderCreditNote,
};
