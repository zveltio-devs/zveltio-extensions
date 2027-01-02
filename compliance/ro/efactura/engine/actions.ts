import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { fileBy } from './deadline.js';
import { FILES, INVOICES, LINES, MESSAGES, SETTINGS, authorizeUrl, fromBase64 } from './anaf.js';
import { addressProblems, chargesVat, type InvoiceData, type InvoiceLine, generateUBLXML, vatProblems } from './ubl-generator.js';

// The engine runs every action as the caller, through the data API, in the
// request's transaction. What goes to ANAF is a job (`jobs.ts`): an action
// only moves the invoice to the state the job starts from and enqueues it.

type Host = Parameters<ExtensionAction>[1];
/** What an action and a job share. */
export type Data = Pick<Host, 'collections' | 'timezone'>;
type Row = Record<string, any>;

export const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
export const day = (v: unknown) => String(v ?? '').slice(0, 10);
const round2 = (n: number) => Math.round(n * 100) / 100;
const rate6 = (n: number) => Math.round(n * 1e6) / 1e6;
const opt = (v: unknown) => (v === null || v === undefined || v === '' ? undefined : String(v));

async function invoice(host: Data, id: string): Promise<Row> {
  const inv = await host.collections.read(INVOICES, id);
  if (!inv) throw new ActionRefusal(404, 'invoice_not_found', 'No such e-Factura invoice.');
  return inv;
}

async function fileOf(host: Data, invoiceId: string): Promise<Row | null> {
  const { records } = await host.collections.list(FILES, { filter: { invoice_id: invoiceId }, limit: 1, count: 'none' });
  return (records as Row[])[0] ?? null;
}

/** The invoice's lines, in their order. */
async function linesOf(host: Data, invoiceId: string): Promise<Row[]> {
  const all: Row[] = [];
  for (let page = 1; ; page++) {
    const { records } = await host.collections.list(LINES, {
      filter: { invoice_id: invoiceId },
      sort: 'position',
      order: 'asc',
      limit: 500,
      page,
      count: 'none',
    });
    all.push(...(records as Row[]));
    if ((records as Row[]).length < 500) return all;
  }
}

/** What a line comes to: its VAT, and its total with VAT. */
function amounts(l: Row): { vat_amount: number; line_total: number } {
  const net = round2(num(l.quantity) * num(l.unit_price));
  const vat_amount = round2((net * num(l.vat_rate)) / 100);
  return { vat_amount, line_total: round2(net + vat_amount) };
}

function sums(ls: Row[]): { subtotal: number; vat_total: number; total: number } {
  const vat_total = round2(ls.reduce((s, l) => s + num(l.vat_amount), 0));
  const total = round2(ls.reduce((s, l) => s + num(l.line_total), 0));
  return { subtotal: round2(total - vat_total), vat_total, total };
}

/** A cent either way is another program's rounding, kept: `fromInvoice` copies what was issued. */
const differs = (a: unknown, b: number) => a === null || a === undefined || Math.abs(num(a) - b) > 0.011;

/**
 * Bring the amounts in line with what a person changed: a line whose VAT or
 * total no longer follows from its quantity, price and rate is computed again,
 * and so are the invoice's sums. Under a regime without VAT the lines carry no
 * rate either. Answers the lines and sums as they now stand.
 */
async function settle(host: Data, inv: Row): Promise<{ lines: Row[]; sums: ReturnType<typeof sums> }> {
  const ls = await linesOf(host, inv.id);
  for (const l of ls) {
    const vat_rate = chargesVat(inv.vat_regime) ? num(l.vat_rate) : 0;
    const a = { vat_rate, ...amounts({ ...l, vat_rate }) };
    if (vat_rate === num(l.vat_rate) && !differs(l.vat_amount, a.vat_amount) && !differs(l.line_total, a.line_total)) continue;
    await host.collections.update(LINES, l.id, a);
    Object.assign(l, a);
  }
  const now = sums(ls);
  if (round2(num(inv.subtotal)) !== now.subtotal || round2(num(inv.vat_total)) !== now.vat_total || round2(num(inv.total)) !== now.total) {
    await host.collections.update(INVOICES, String(inv.id), now, { expect: { status: EDITABLE } });
  }
  return { lines: ls, sums: now };
}

async function insertLines(host: Data, invoiceId: unknown, ls: InvoiceLine[]): Promise<void> {
  for (const [position, l] of ls.entries()) await host.collections.insert(LINES, { invoice_id: invoiceId, position, ...l });
}

function xmlLines(ls: Row[]): InvoiceLine[] {
  if (ls.length === 0) throw new ActionRefusal(422, 'no_lines', 'An invoice needs at least one line.');
  return ls.map((l) => ({
    description: String(l.description),
    quantity: num(l.quantity),
    unit: String(l.unit || 'H87'),
    unit_price: num(l.unit_price),
    vat_rate: num(l.vat_rate),
    vat_amount: num(l.vat_amount),
    line_total: num(l.line_total),
  }));
}

function toInvoiceData(inv: Row, ls: Row[]): InvoiceData {
  return {
    invoice_number: String(inv.invoice_number),
    invoice_date: day(inv.invoice_date),
    due_date: inv.due_date ? day(inv.due_date) : undefined,
    currency: String(inv.currency || 'RON'),
    exchange_rate: num(inv.exchange_rate) || undefined,
    vat_regime: opt(inv.vat_regime),
    vat_exemption_reason: opt(inv.vat_exemption_reason),
    seller_name: String(inv.seller_name),
    seller_cui: String(inv.seller_cui),
    seller_reg_com: opt(inv.seller_reg_com),
    seller_address: opt(inv.seller_address),
    seller_city: opt(inv.seller_city),
    seller_county: opt(inv.seller_county),
    seller_country: opt(inv.seller_country),
    seller_iban: opt(inv.seller_iban),
    seller_bank: opt(inv.seller_bank),
    corrects_number: opt(inv.corrects_number),
    corrects_date: inv.corrects_date ? day(inv.corrects_date) : undefined,
    buyer_name: String(inv.buyer_name),
    buyer_type: opt(inv.buyer_type),
    buyer_cui: opt(inv.buyer_cui),
    buyer_address: opt(inv.buyer_address),
    buyer_city: opt(inv.buyer_city),
    buyer_county: opt(inv.buyer_county),
    buyer_country: opt(inv.buyer_country),
    lines: xmlLines(ls),
    subtotal: num(inv.subtotal),
    vat_total: num(inv.vat_total),
    total: num(inv.total),
  };
}

// `rejected` is ANAF's nok: the invoice did not reach the buyer, so it is corrected and sent again.
export const EDITABLE = ['draft', 'xml_generated', 'rejected'];

/** The UBL 2.1 XML (CIUS-RO) of the invoice as it stands, into its file row. */
export async function prepareXml(host: Data, id: string): Promise<Row> {
  const inv = await invoice(host, id);
  if (inv.status === 'left_out') throw new ActionRefusal(409, 'left_out', 'This invoice is not filed from here; bring it back first.');
  if (!EDITABLE.includes(inv.status)) {
    throw new ActionRefusal(409, 'already_submitted', 'This invoice went to ANAF; its XML is the one filed.');
  }
  const now = await settle(host, inv);
  const data = toInvoiceData({ ...inv, ...now.sums }, now.lines);
  // ANAF refuses these after the upload; said here, while the invoice is still easy to correct.
  const problems = addressProblems(data);
  if (problems.length) throw new ActionRefusal(422, 'address_incomplete', `ANAF would refuse this invoice: ${problems.join('; ')}.`);
  const vat = vatProblems(data);
  if (vat.length) throw new ActionRefusal(422, 'vat_incomplete', `This invoice cannot be filed as it is: ${vat.join('; ')}.`);
  if (data.total > 0 && !data.due_date) {
    // BR-CO-25; the XML states no payment terms (BT-20), which is the other way to meet it.
    throw new ActionRefusal(422, 'due_date_missing', 'ANAF would refuse this invoice: due_date is missing, and an amount to pay needs a term.');
  }
  const xml = generateUBLXML(data);
  const file = await fileOf(host, id);
  // A new XML makes the PDF rendered from the old one wrong.
  if (file) await host.collections.update(FILES, file.id, { xml, pdf: null });
  else await host.collections.insert(FILES, { invoice_id: id, xml });
  return host.collections.update(INVOICES, id, { status: 'xml_generated', problem: null }, { expect: { status: EDITABLE } });
}

const generateXml: ExtensionAction = (input, host) => prepareXml(host, (input as { id: string }).id);

/** After the header or the lines were edited: the lines' amounts and the invoice's sums, computed again. */
const computeTotals: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await invoice(host, id);
  if (!EDITABLE.includes(inv.status)) {
    throw new ActionRefusal(409, 'already_submitted', 'This invoice went to ANAF; it is corrected by a storno.');
  }
  return (await settle(host, inv)).sums;
};

/**
 * Claim the invoice for one upload (`xml_generated` to `submitting`, checked on
 * the locked row, so a second click waits and is refused) and queue it.
 */
const submit: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await invoice(host, id);
  if (inv.status !== 'xml_generated') {
    throw new ActionRefusal(409, 'not_ready', 'Generate the XML first; an invoice is sent once.');
  }
  // The XML is what goes to ANAF: an invoice edited since it was generated would
  // file a document that disagrees with its record.
  const file = await fileOf(host, id);
  if (!file?.xml || file.xml !== generateUBLXML(toInvoiceData(inv, await linesOf(host, id)))) {
    throw new ActionRefusal(409, 'changed_since_xml', 'The invoice changed since its XML was generated; generate it again.');
  }
  const claimed = await host.collections.update(
    INVOICES,
    id,
    { status: 'submitting', anaf_response: null },
    { expect: { status: ['xml_generated'] } },
  );
  await host.enqueue('submit', { id });
  return claimed;
};

const checkStatus: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await invoice(host, id);
  if (!inv.anaf_index) throw new ActionRefusal(409, 'not_submitted', 'This invoice has no ANAF upload index.');
  return { job: await host.enqueue('checkStatus', { id }) };
};

const renderPdf: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await invoice(host, id);
  if (!(await fileOf(host, id))?.xml) throw new ActionRefusal(409, 'no_xml', 'Generate the XML first.');
  return { job: await host.enqueue('renderPdf', { id }) };
};

/** The documents here that take back an invoice, whole or in part: its storno, or credit notes. */
async function correctionsOf(host: Data, number: unknown): Promise<Row[]> {
  const { records } = await host.collections.list(INVOICES, { filter: { corrects_number: String(number) }, limit: 500, count: 'none' });
  return records as Row[];
}

/**
 * The storno of a filed invoice: a new draft with every quantity and amount
 * negated, naming the original. One per original (`storno_of` is unique): a
 * wrong storno is corrected by a further document, not a second storno.
 */
const storno: ExtensionAction = async (input, host) => {
  const { id, reason } = input as { id: string; reason: string };
  const o = await invoice(host, id);
  if (!['submitted', 'accepted'].includes(o.status)) {
    throw new ActionRefusal(409, 'not_filed', 'Only a submitted or accepted invoice is reversed by storno.');
  }
  const { records } = await host.collections.list(INVOICES, { filter: { storno_of: id }, limit: 1, count: 'none' });
  if ((records as Row[]).length) throw new ActionRefusal(409, 'storno_exists', 'This invoice already has a storno.');
  const note = (await correctionsOf(host, o.invoice_number)).find((c) => c.source_credit_note_id);
  if (note) {
    throw new ActionRefusal(409, 'credit_note_exists', `Credit note ${note.invoice_number} already corrects this invoice; what is left is given back by another credit note.`);
  }
  const keep = [
    'currency',
    'exchange_rate',
    'vat_regime',
    'vat_exemption_reason',
    'seller_name',
    'seller_cui',
    'seller_reg_com',
    'seller_address',
    'seller_city',
    'seller_county',
    'seller_country',
    'seller_iban',
    'seller_bank',
    'buyer_name',
    'buyer_type',
    'buyer_cui',
    'buyer_address',
    'buyer_city',
    'buyer_county',
    'buyer_country',
  ];
  const ls = xmlLines(await linesOf(host, id)).map((l) => ({
    ...l,
    quantity: -l.quantity,
    vat_amount: -l.vat_amount,
    line_total: -l.line_total,
  }));
  const reversed = await host.collections.insert(INVOICES, {
    ...Object.fromEntries(keep.map((k) => [k, o[k]])),
    invoice_number: `STORNO-${o.invoice_number}`,
    invoice_date: todayIn(host.timezone),
    file_by: fileBy(todayIn(host.timezone)),
    subtotal: -num(o.subtotal),
    vat_total: -num(o.vat_total),
    total: -num(o.total),
    corrects_number: o.invoice_number,
    corrects_date: day(o.invoice_date),
    storno_of: id,
    storno_reason: reason,
  });
  await insertLines(host, reversed.id, ls);
  return reversed;
};

/** An issued document of `finance/invoicing` (an optional dependency), by its id or its number; null when there is none. */
export async function issued(host: Data, collection: string, id?: string, number?: string): Promise<Row | null> {
  try {
    if (id) return await host.collections.read(collection, id);
    const { records } = await host.collections.list(collection, { filter: { number: number?.trim() }, limit: 1, count: 'none' });
    return (records as Row[])[0] ?? null;
  } catch (err) {
    if ((err as { status?: number }).status === 404) {
      throw new ActionRefusal(404, 'invoicing_not_installed', 'finance/invoicing is not installed.');
    }
    throw err;
  }
}

/** The draft already made from a document, if there is one. */
async function draftedFrom(host: Data, field: string, id: unknown): Promise<Row | undefined> {
  const { records } = await host.collections.list(INVOICES, { filter: { [field]: id }, limit: 1, count: 'none' });
  return (records as Row[])[0];
}

/** The lines of a document of `finance/invoicing`, in their order. */
async function issuedLines(host: Data, collection: string, field: string, id: unknown): Promise<Row[]> {
  const ls: Row[] = [];
  for (let page = 1; ; page++) {
    const { records } = await host.collections.list(collection, {
      filter: { [field]: id },
      sort: 'sort_order',
      order: 'asc',
      limit: 500,
      page,
      count: 'none',
    });
    ls.push(...(records as Row[]));
    if ((records as Row[]).length < 500) return ls;
  }
}

/** The seller, the buyer and the VAT regime an invoice was issued under. */
function issuedUnder(src: Row): Row {
  // An export and an intra-Community supply are outside e-Factura, and so is a service taxed abroad.
  if (['exempt', 'non_taxable'].includes(src.vat_regime) && (src.client_country || 'RO').toUpperCase() !== 'RO') {
    throw new ActionRefusal(422, 'not_filed_here', 'A supply without VAT to a buyer outside Romania is not filed in e-Factura.');
  }
  return {
    exchange_rate: src.exchange_rate ?? null,
    vat_regime: src.vat_regime || 'standard',
    vat_exemption_reason: src.vat_exemption_reason ?? null,
    seller_name: src.seller_name,
    seller_cui: src.seller_tax_id,
    seller_reg_com: src.seller_reg_no ?? null,
    seller_address: src.seller_address ?? null,
    seller_city: src.seller_city ?? null,
    seller_county: src.seller_county ?? null,
    seller_country: src.seller_country || 'RO',
    seller_iban: src.seller_iban ?? null,
    seller_bank: src.seller_bank ?? null,
    buyer_name: src.client_name,
    buyer_type: src.client_type || 'company',
    buyer_cui: src.client_tax_id ?? null,
    buyer_address: src.client_address ?? null,
    buyer_city: src.client_city ?? null,
    buyer_county: src.client_county ?? null,
    buyer_country: src.client_country || 'RO',
  };
}

/**
 * A draft from an issued `finance/invoicing` invoice, with the seller details
 * the invoice was issued under. Once per invoice: a second call answers the
 * draft the first one made. A person names the invoice by its number, a
 * program by its id.
 */
const fromInvoice: ExtensionAction = async (input, host) => {
  const { invoice_id, number } = input as { invoice_id?: string; number?: string };
  if (!invoice_id && !number?.trim()) throw new ActionRefusal(422, 'invoice_needed', 'Say which invoice: its number.');
  const src = await issued(host, 'invoices', invoice_id, number);
  if (!src) throw new ActionRefusal(404, 'invoice_not_found', 'No such invoice.');
  return draftInvoice(host, src);
};

export async function draftInvoice(host: Data, src: Row): Promise<Row> {
  const done = await draftedFrom(host, 'source_invoice_id', src.id);
  if (done) return done;
  if (!src.number) throw new ActionRefusal(409, 'invoice_not_issued', 'A draft invoice has no number yet; send it first.');
  if (src.status === 'cancelled') throw new ActionRefusal(409, 'invoice_cancelled', 'This invoice is cancelled.');
  if (src.doc_type && src.doc_type !== 'invoice') {
    throw new ActionRefusal(409, 'not_a_tax_invoice', 'Only an invoice is filed with ANAF, not a proforma or a delivery note.');
  }
  const discount = num(src.discount_percent);
  const parties = issuedUnder(src);
  const ls = await issuedLines(host, 'invoice_lines', 'invoice_id', src.id);
  const drafted = await host.collections.insert(INVOICES, {
    ...parties,
    source_invoice_id: src.id,
    invoice_number: String(src.number),
    invoice_date: day(src.issue_date),
    file_by: fileBy(day(src.issue_date)),
    due_date: src.due_date ? day(src.due_date) : null,
    currency: src.currency || 'RON',
    subtotal: num(src.subtotal),
    vat_total: num(src.tax_amount),
    total: num(src.total),
  });
  await insertLines(
    host,
    drafted.id,
    ls.map((l) => {
      // The price after the discount: the standard's net price, so the line's sum follows from it.
      const unit_price = rate6(num(l.unit_price) * (1 - discount / 100));
      return {
        description: String(l.description),
        quantity: num(l.quantity),
        unit: String(l.unit || 'H87'),
        unit_price,
        vat_rate: chargesVat(src.vat_regime) ? num(l.tax_rate) : 0,
        // As invoicing computed it: a difference of the rounded total would move a cent.
        vat_amount: chargesVat(src.vat_regime) ? round2((num(l.quantity) * num(l.unit_price) * (1 - discount / 100) * num(l.tax_rate)) / 100) : 0,
        line_total: num(l.total),
      };
    }),
  );
  return drafted;
}

/**
 * A draft from an issued credit note of `finance/invoicing`: an invoice with
 * negative quantities that names the one it corrects, which is how ANAF's guide
 * asks for a reversal, whole or in part. The note keeps no address, so the
 * parties are those of the corrected invoice. Once per note.
 */
const fromCreditNote: ExtensionAction = async (input, host) => {
  const { credit_note_id, number } = input as { credit_note_id?: string; number?: string };
  if (!credit_note_id && !number?.trim()) throw new ActionRefusal(422, 'credit_note_needed', 'Say which credit note: its number.');
  const cn = await issued(host, 'credit_notes', credit_note_id, number);
  if (!cn) throw new ActionRefusal(404, 'credit_note_not_found', 'No such credit note.');
  return draftCreditNote(host, cn);
};

export async function draftCreditNote(host: Data, cn: Row): Promise<Row> {
  const done = await draftedFrom(host, 'source_credit_note_id', cn.id);
  if (done) return done;
  if (!cn.number || !['issued', 'partially_applied', 'applied'].includes(cn.status)) {
    throw new ActionRefusal(409, 'credit_note_not_issued', 'Only an issued credit note is filed with ANAF.');
  }
  const src = cn.original_invoice_id ? await issued(host, 'invoices', String(cn.original_invoice_id)) : null;
  if (!src?.number) {
    throw new ActionRefusal(409, 'corrects_nothing', 'This credit note names no issued invoice, and ANAF asks which one it corrects.');
  }
  const storno = (await correctionsOf(host, src.number)).find((c) => c.storno_of);
  if (storno) {
    throw new ActionRefusal(409, 'storno_exists', `Invoice ${src.number} is already reversed in full by ${storno.invoice_number}; a credit note would take it back twice.`);
  }
  const parties = issuedUnder(src);
  // A note's line keeps no unit; the invoice's line of the same name has it.
  const units = new Map((await issuedLines(host, 'invoice_lines', 'invoice_id', src.id)).map((l) => [String(l.description).trim(), l.unit]));
  const ls = (await issuedLines(host, 'credit_note_lines', 'credit_note_id', cn.id)).map((l) => {
    const line = {
      description: String(l.description),
      quantity: -num(l.quantity),
      unit: String(units.get(String(l.description).trim()) || 'H87'),
      unit_price: num(l.unit_price),
      vat_rate: chargesVat(src.vat_regime) ? num(l.tax_rate) : 0,
    };
    return { ...line, ...amounts(line) };
  });
  const drafted = await host.collections.insert(INVOICES, {
    ...parties,
    source_credit_note_id: cn.id,
    invoice_number: String(cn.number),
    invoice_date: day(cn.issue_date),
    file_by: fileBy(day(cn.issue_date)),
    currency: cn.currency || 'RON',
    corrects_number: String(src.number),
    corrects_date: day(src.issue_date),
    storno_reason: cn.reason ?? null,
    // The invoice's rate is of its own currency.
    ...((cn.currency || 'RON') === (src.currency || 'RON') ? {} : { exchange_rate: null }),
    ...sums(ls),
  });
  await insertLines(host, drafted.id, ls);
  return drafted;
}

/** Check the stored token (refreshing it) against ANAF's hello service. */
const verify: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  if (!(await host.collections.read(SETTINGS, id))) throw new ActionRefusal(404, 'settings_not_found', 'No such settings row.');
  return { job: await host.enqueue('connect', { settings_id: id }) };
};

/** How long a sign-in started with `startSignIn` may take to come back. */
const STATE_TTL_MS = 10 * 60_000;

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * "Connect to ANAF": a single-use state on the settings row, and the browser
 * sent to ANAF's authorize page (ADR 0061 d1). Who may update the row may start.
 * The state is bound to who started: the engine stamps the row's `updated_by`
 * with the caller, and that is kept in `oauth_started_by`, which only these
 * actions write (`writtenBy`), so nobody plants a state in someone else's name.
 */
const startSignIn: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const s = await host.collections.read(SETTINGS, id);
  if (!s) throw new ActionRefusal(404, 'settings_not_found', 'No such settings row.');
  if (!s.client_id || !s.callback_url) {
    throw new ActionRefusal(422, 'not_configured', 'Save the ANAF client id, secret and callback URL first.');
  }
  const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  const written = await host.collections.update(SETTINGS, id, {
    oauth_state: state,
    oauth_state_expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
    oauth_started_by: null,
  });
  await host.collections.update(SETTINGS, id, { oauth_started_by: written.updated_by });
  return { redirect: authorizeUrl(String(s.client_id), String(s.callback_url), state) };
};

/**
 * ANAF's redirect, carried back by the front end: `code` and `state` from the
 * callback URL. The state is spent once, before it expires, and only by the
 * person who started the sign-in — what the browser cookie of 2.x guaranteed:
 * a callback link someone else started (login CSRF), or someone else's ANAF
 * answer to a sign-in you started, connects nothing. Then `connect` trades the
 * code for tokens.
 */
const finishSignIn: ExtensionAction = async (input, host) => {
  const { id, code, state } = input as { id: string; code: string; state: string };
  const s = await host.collections.read(SETTINGS, id);
  const live = s?.oauth_state_expires_at && Date.parse(String(s.oauth_state_expires_at)) > Date.now();
  const startedBy = s?.oauth_started_by;
  if (!s || !live || typeof startedBy !== 'string' || typeof s.oauth_state !== 'string' || !sameText(s.oauth_state, state)) {
    throw new ActionRefusal(409, 'sign_in_unknown', 'This sign-in was not started here, or it expired. Start it again.');
  }
  // Spent on the row locked for the write: a second finish of the same state waits, then finds it gone.
  const spent = await host.collections.update(
    SETTINGS,
    id,
    { oauth_state: null, oauth_state_expires_at: null, oauth_started_by: null },
    { expect: { oauth_started_by: [startedBy] } },
  );
  // The engine stamped `updated_by` with this caller: the person finishing is the one who started.
  if (spent.updated_by !== startedBy) {
    throw new ActionRefusal(409, 'sign_in_not_yours', 'This sign-in was started by someone else. Start your own.');
  }
  return { job: await host.enqueue('connect', { settings_id: id, code }) };
};

const syncMessages: ExtensionAction = async (input, host) => {
  const { days = 30, filter } = input as { days?: number; filter?: string };
  return { job: await host.enqueue('syncMessages', filter ? { days, filter } : { days }) };
};

const downloadMessage: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  if (!(await host.collections.read(MESSAGES, id))) throw new ActionRefusal(404, 'message_not_found', 'No such message.');
  return { job: await host.enqueue('downloadMessage', { id }) };
};

/** The seller's fields, and what each is called in the settings that stand in for one left out. */
const SELLER = {
  seller_name: 'seller_name',
  seller_cui: 'seller_cif',
  seller_reg_com: 'seller_reg_com',
  seller_address: 'seller_address',
  seller_city: 'seller_city',
  seller_county: 'seller_county',
  seller_iban: 'seller_iban',
  seller_bank: 'seller_bank',
} as const;
const SELLER_NEEDED = ['seller_name', 'seller_cui', 'seller_address', 'seller_city', 'seller_county'] as const;

/**
 * A draft entered by hand. A line carries what a person types; its VAT and its
 * total (with VAT, as `fromInvoice` stores it), and the invoice's sums, are
 * computed here, so they cannot disagree. A seller and a VAT regime left out
 * are the ones saved with the ANAF connection.
 */
const createInvoice: ExtensionAction = async (input, host) => {
  const { lines: typed, ...head } = input as Row & { lines: Row[] };
  const saved = ((await host.collections.list(SETTINGS, { limit: 1, count: 'none' })).records as Row[])[0] ?? {};
  head.vat_regime ||= saved.vat_regime || 'standard';
  head.buyer_type ||= 'company';
  if (head.vat_regime === 'not_registered') head.vat_exemption_reason ||= saved.vat_exemption_reason ?? undefined;
  if (SELLER_NEEDED.some((f) => !head[f])) {
    for (const [field, from] of Object.entries(SELLER)) head[field] ||= saved[from] ?? undefined;
    const missing = SELLER_NEEDED.filter((f) => !head[f]);
    if (missing.length) {
      throw new ActionRefusal(
        422,
        'seller_missing',
        `Fill in the seller here, or once in the ANAF connection's settings: ${missing.join(', ')}.`,
      );
    }
  }
  const ls = typed.map((l) => {
    const line = {
      description: String(l.description),
      quantity: num(l.quantity ?? 1),
      unit: String(l.unit || 'H87'),
      unit_price: num(l.unit_price),
      vat_rate: chargesVat(head.vat_regime) ? num(l.vat_rate) : 0,
    };
    return { ...line, ...amounts(line) };
  });
  const inv = await host.collections.insert(INVOICES, { ...head, file_by: fileBy(day(head.invoice_date)), ...sums(ls) });
  await insertLines(host, inv.id, ls);
  return inv;
};

/**
 * Delete a draft, and only a draft: a filed invoice keeps its record, its XML
 * and ANAF's answer. The status is checked on the locked row.
 */
const deleteDraft: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const inv = await invoice(host, id);
  if (inv.status !== 'draft') throw new ActionRefusal(409, 'not_draft', 'Only a draft is deleted; a filed invoice is corrected by a storno.');
  await host.collections.update(INVOICES, id, { status: 'draft' }, { expect: { status: ['draft'] } });
  await host.collections.delete(INVOICES, id);
  return { deleted: id };
};

/**
 * An invoice that is not filed from here, because another program filed it or
 * it needs no filing: no deadline, no warning, never sent by itself. Its row
 * stays, so its document is not drafted again. `bringBack` undoes it.
 */
const leaveOut: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await invoice(host, id);
  return host.collections.update(INVOICES, id, { status: 'left_out', deadline: null, problem: null }, { expect: { status: EDITABLE } });
};

const bringBack: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await invoice(host, id);
  return host.collections.update(INVOICES, id, { status: 'draft' }, { expect: { status: ['left_out'] } });
};

const DOCUMENTS = {
  xml: { field: 'xml', type: 'application/xml', missing: 'Generate the XML first.' },
  pdf: { field: 'pdf', type: 'application/pdf', missing: 'Render the PDF first.' },
  archive: { field: 'archive', type: 'application/zip', missing: "ANAF's answer is not downloaded yet." },
} as const;

/**
 * A stored document of the invoice, as the one file the request's
 * `$files.write` names: the result `{ file }` is what a front end offers to
 * save. The XML is kept as text, the PDF and ANAF's archive as base64.
 */
const download: ExtensionAction = async (input, host) => {
  const { id, document } = input as { id: string; document: keyof typeof DOCUMENTS };
  const doc = DOCUMENTS[document];
  // Present from engine 3.0.0-beta.123; the manifest asks for later.
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const value = (await fileOf(host, id))?.[doc.field];
  if (typeof value !== 'string' || value === '') throw new ActionRefusal(404, 'not_stored', doc.missing);
  const bytes = document === 'xml' ? new TextEncoder().encode(value) : fromBase64(value);
  return { file: (await host.files.put(bytes, { contentType: doc.type })).id };
};

/** ANAF's archive of one message (`downloadMessage` fetches it), as `{ file }`. */
const messageArchive: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const m = await host.collections.read(MESSAGES, id);
  if (!m) throw new ActionRefusal(404, 'message_not_found', 'No such message.');
  if (typeof m.archive !== 'string' || m.archive === '') {
    throw new ActionRefusal(404, 'not_stored', 'Fetch the archive from ANAF first.');
  }
  return { file: (await host.files.put(fromBase64(m.archive), { contentType: 'application/zip' })).id };
};

export const efacturaActions = {
  createInvoice,
  computeTotals,
  deleteDraft,
  leaveOut,
  bringBack,
  download,
  messageArchive,
  generateXml,
  submit,
  checkStatus,
  renderPdf,
  storno,
  fromInvoice,
  fromCreditNote,
  verify,
  startSignIn,
  finishSignIn,
  syncMessages,
  downloadMessage,
};
