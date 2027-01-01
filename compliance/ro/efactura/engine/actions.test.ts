// The actions over the SDK's test host, which answers as the data API does: what
// each action asks of it, what it writes and what it queues. Nothing here
// reaches ANAF: a queued job is only looked at.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, through, uid } from '../../../../testing/seed';
import { efacturaActions } from './actions';

// biome-ignore lint/suspicious/noExplicitAny: rows of the data API
type Row = Record<string, any>;
type Tables = Record<string, Row[]>;
type Host = ReturnType<typeof fakeHost>['host'];

const at = (path: string) => new URL(path, import.meta.url);
/** What the test host's answers hold as exact numbers, as text. */
const NUMBERS = /^(subtotal|total|position|quantity|unit_price|.*_total|vat_rate|vat_amount)$/;
const LINK = /^(id|deleted|storno_of|.*(?<!tax)_id)$/;
const UUID = /^[0-9a-f]{8}-/;

/**
 * A test host over `tables`, which the tests read and change between actions.
 * In them a record has a short id, and exact numbers are numbers.
 */
function fakeHost(tables: Tables) {
  const names = new Map<string, string>();
  const each = (v: unknown, change: (key: string, x: unknown) => unknown): any =>
    Array.isArray(v)
      ? v.map((x) => each(x, change))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x && typeof x === 'object' ? each(x, change) : change(k, x)]))
        : v;
  const inward = (v: unknown) =>
    each(v, (k, x) => {
      if (!LINK.test(k) || typeof x !== 'string' || UUID.test(x)) return x;
      names.set(uid(x), x);
      return uid(x);
    });
  const outward = (v: unknown) =>
    each(v, (k, x) => (LINK.test(k) ? (names.get(String(x)) ?? x) : NUMBERS.test(k) && x !== null && x !== undefined ? Number(x) : x));
  const made = testHost({
    dir: at('..'),
    // Invoicing may be absent: the engine then answers 404 for its collections.
    actions: through(efacturaActions, (c) => ({
      read: async (name, id) => {
        if (name === 'invoices' && !(name in tables)) throw Object.assign(new Error('no such collection'), { status: 404 });
        return c.read(name, id);
      },
    })),
    with: [{ dir: at('../../../../masterdata/') }, { dir: at('../../../../finance/invoicing/') }],
    timezone: 'Europe/Bucharest',
  });
  const files = { files: { write: { name: 'document', maxBytes: 1_000_000 } } };
  const run = async (name: string, input: Row): Promise<Row> => {
    for (const [c, rows] of Object.entries(tables)) {
      made.rows(c).length = 0;
      for (const r of rows) seed(made, c, inward(r));
    }
    try {
      return outward(await made.action(name, inward(input), files));
    } finally {
      for (const c of new Set([...Object.keys(tables), 'efactura_invoices', 'efactura_lines', 'efactura_files'])) tables[c] = outward(made.rows(c));
    }
  };
  return {
    host: { run, stored: made.stored },
    get queued() {
      return made.queued.map(({ job, input }) => ({ job, input: outward(input) }));
    },
  };
}
const A = new Proxy({} as Record<string, (input: Row, host: Host) => Promise<Row>>, {
  get: (_, name) => (input: Row, host: Host) => host.run(String(name), input),
});

const draft = (extra: Row = {}): Row => ({
  id: 'i1',
  status: 'draft',
  invoice_number: 'F-7',
  invoice_date: '2026-11-06',
  due_date: '2026-12-06',
  currency: 'RON',
  seller_name: 'Seller SRL',
  seller_cui: '18547290',
  seller_address: 'Str. Lungă 1',
  seller_city: 'Brașov',
  seller_county: 'Brașov',
  buyer_name: 'Buyer & Co',
  buyer_cui: 'RO14399840',
  buyer_address: 'Str. Mică 2',
  buyer_city: 'Sector 3',
  buyer_county: 'București',
  subtotal: '100.00',
  vat_total: '19.00',
  total: '119.00',
  ...extra,
});

const work = (extra: Row = {}): Row => ({
  id: 'l1',
  invoice_id: 'i1',
  position: 0,
  description: 'Work',
  quantity: '2',
  unit: 'H87',
  unit_price: '50',
  vat_rate: '19',
  vat_amount: '19.00',
  line_total: '119.00',
  ...extra,
});

describe('generateXml', () => {
  it('writes the UBL into one file row and marks the invoice', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft()], efactura_files: [], efactura_lines: [work()] };
    const { host } = fakeHost(t);
    await A.generateXml({ id: 'i1' }, host);
    await A.generateXml({ id: 'i1' }, host);
    expect(t.efactura_files).toHaveLength(1);
    expect(t.efactura_files[0].xml).toContain('<cbc:ID>F-7</cbc:ID>');
    expect(t.efactura_files[0].xml).toContain('Buyer &amp; Co');
    expect(t.efactura_invoices[0].status).toBe('xml_generated');
  });

  it('names what the VAT or the currency still needs, and drops a rate the regime does not charge', async () => {
    const make = async (extra: Row) => {
      const t: Record<string, Row[]> = { efactura_invoices: [draft(extra)], efactura_files: [], efactura_lines: [work()] };
      return { t, err: await A.generateXml({ id: 'i1' }, fakeHost(t).host).then(() => null, (e) => e) };
    };
    for (const extra of [{ vat_regime: 'exempt' }, { vat_regime: 'reverse_charge', buyer_cui: null }, { currency: 'EUR' }, { vat_regime: 'exempt', vat_exemption_reason: 'x', buyer_country: 'DE' }]) {
      const { t, err } = await make(extra);
      expect(err).toMatchObject({ code: 'vat_incomplete' });
      expect(t.efactura_files).toHaveLength(0);
    }
    const { t, err } = await make({ vat_regime: 'exempt', vat_exemption_reason: 'art. 292' });
    expect(err).toBeNull();
    expect(t.efactura_lines[0]).toMatchObject({ vat_rate: 0, vat_amount: 0, line_total: 100 });
    expect(t.efactura_invoices[0]).toMatchObject({ subtotal: 100, vat_total: 0, total: 100 });
  });

  it('an invoice typed by hand takes the VAT regime saved with the connection', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [], efactura_lines: [], efactura_settings: [{ vat_regime: 'not_registered', vat_exemption_reason: 'art. 310' }] };
    const { id: _id, status: _status, subtotal: _s, vat_total: _v, total: _t, ...head } = draft();
    const typed = { ...head, vat_regime: '', lines: [{ description: 'x', unit_price: 100, vat_rate: 21 }] };
    expect(await A.createInvoice(typed, fakeHost(t).host)).toMatchObject({ vat_regime: 'not_registered', vat_exemption_reason: 'art. 310', vat_total: 0, total: 100 });
    expect(t.efactura_lines[0]).toMatchObject({ vat_rate: 0, vat_amount: 0 });
  });

  it('writes the lines in their order', async () => {
    const t: Record<string, Row[]> = {
      efactura_invoices: [draft()],
      efactura_files: [],
      efactura_lines: [work({ description: 'Prima' }), work({ id: 'l2', position: 1, description: 'A doua' })],
    };
    await A.generateXml({ id: 'i1' }, fakeHost(t).host);
    expect(String(t.efactura_files[0].xml).match(/(?<=<cbc:Name>)(Prima|A doua)/g)).toEqual(['Prima', 'A doua']);
  });

  it('names what ANAF would refuse in the addresses, and writes no XML', async () => {
    const refused = async (extra: Row) => {
      const t: Record<string, Row[]> = { efactura_invoices: [draft(extra)], efactura_files: [], efactura_lines: [work()] };
      const err = await A.generateXml({ id: 'i1' }, fakeHost(t).host).then(() => null, (e) => e);
      expect(t.efactura_files).toHaveLength(0);
      expect(err).toMatchObject({ code: 'address_incomplete' });
      return String(err.message);
    };
    expect(await refused({ seller_city: null, buyer_address: ' ' })).toMatch(/seller_city is missing.*buyer_address is missing/);
    expect(await refused({ buyer_county: null })).toContain('buyer_county is missing');
    expect(await refused({ seller_county: 'Atlantida' })).toContain('seller_county is not a county');
    expect(await refused({ buyer_city: 'București' })).toContain('buyer_city must name the sector');
  });

  it('asks for the term of an amount to pay, and of nothing else', async () => {
    const make = (extra: Row, line: Row = {}) => {
      const t: Record<string, Row[]> = { efactura_invoices: [draft({ due_date: null, ...extra })], efactura_files: [], efactura_lines: [work(line)] };
      return A.generateXml({ id: 'i1' }, fakeHost(t).host);
    };
    await expect(make({})).rejects.toMatchObject({ code: 'due_date_missing' });
    expect(await make({ subtotal: '-100', vat_total: '-19', total: '-119' }, { quantity: '-2', vat_amount: '-19', line_total: '-119' })).toMatchObject({ status: 'xml_generated' });
  });

  it('a buyer abroad needs no county', async () => {
    const t: Record<string, Row[]> = {
      efactura_invoices: [draft({ buyer_city: 'Wien', buyer_county: null, buyer_country: 'AT' })],
      efactura_files: [], efactura_lines: [work()],
    };
    await A.generateXml({ id: 'i1' }, fakeHost(t).host);
    expect(t.efactura_files[0].xml).toContain('<cbc:CityName>Wien</cbc:CityName>');
  });

  it('a regenerated XML drops the PDF rendered from the old one', async () => {
    const t: Record<string, Row[]> = {
      efactura_invoices: [draft({ status: 'xml_generated' })],
      efactura_files: [{ id: 'f1', invoice_id: 'i1', xml: '<old/>', pdf: 'JVBERi0=' }],
      efactura_lines: [work()],
    };
    await A.generateXml({ id: 'i1' }, fakeHost(t).host);
    expect(t.efactura_files[0].pdf).toBeNull();
  });

  it('refuses a filed invoice and one without lines', async () => {
    const filed = { efactura_invoices: [draft({ status: 'submitted' })], efactura_files: [], efactura_lines: [work()] };
    await expect(A.generateXml({ id: 'i1' }, fakeHost(filed).host)).rejects.toMatchObject({ code: 'already_submitted' });
    const empty = { efactura_invoices: [draft()], efactura_files: [] };
    await expect(A.generateXml({ id: 'i1' }, fakeHost(empty).host)).rejects.toMatchObject({ code: 'no_lines' });
  });
});

describe('submit', () => {
  it('claims xml_generated as submitting and queues one upload', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft()], efactura_files: [], efactura_lines: [work()] };
    const h = fakeHost(t);
    const { host } = h;
    await A.generateXml({ id: 'i1' }, host);
    await A.submit({ id: 'i1' }, host);
    expect(t.efactura_invoices[0].status).toBe('submitting');
    expect(h.queued).toEqual([{ job: 'submit', input: { id: 'i1' } }]);
    // The second click finds it submitting: refused, nothing queued.
    await expect(A.submit({ id: 'i1' }, host)).rejects.toMatchObject({ code: 'not_ready' });
    expect(h.queued).toHaveLength(1);
  });

  it('refuses an invoice edited since its XML was generated', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft()], efactura_files: [], efactura_lines: [work()] };
    const h = fakeHost(t);
    const { host } = h;
    await A.generateXml({ id: 'i1' }, host);
    t.efactura_invoices[0].buyer_name = 'Someone else';
    await expect(A.submit({ id: 'i1' }, host)).rejects.toMatchObject({ code: 'changed_since_xml' });
    expect(h.queued).toHaveLength(0);
  });

  it('a rejected (nok) invoice is corrected and generated again', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft({ status: 'rejected' })], efactura_files: [], efactura_lines: [work()] };
    await A.generateXml({ id: 'i1' }, fakeHost(t).host);
    expect(t.efactura_invoices[0].status).toBe('xml_generated');
  });

  it('refuses a draft without XML', async () => {
    const h = fakeHost({ efactura_invoices: [draft()] });
    const { host } = h;
    await expect(A.submit({ id: 'i1' }, host)).rejects.toMatchObject({ code: 'not_ready' });
    expect(h.queued).toHaveLength(0);
  });
});

describe('storno', () => {
  it('a negated draft naming the original, once', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft({ status: 'accepted' })], efactura_lines: [work()] };
    const { host } = fakeHost(t);
    const s = (await A.storno({ id: 'i1', reason: 'wrong buyer' }, host)) as Row;
    expect(s).toMatchObject({
      invoice_number: 'STORNO-F-7',
      storno_of: 'i1',
      corrects_number: 'F-7',
      corrects_date: '2026-11-06',
      storno_reason: 'wrong buyer',
      total: -119,
      buyer_name: 'Buyer & Co',
    });
    expect(t.efactura_lines[1]).toMatchObject({ invoice_id: s.id, quantity: -2, vat_amount: -19, line_total: -119, unit_price: 50 });
    expect(s.invoice_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(A.storno({ id: 'i1', reason: 'again' }, host)).rejects.toMatchObject({ code: 'storno_exists' });
  });

  it('refuses an invoice that a credit note already corrects', async () => {
    const note = draft({ id: 'n1', invoice_number: 'NC-1', corrects_number: 'F-7', source_credit_note_id: 'c1', total: '-10' });
    const { host } = fakeHost({ efactura_invoices: [draft({ status: 'accepted' }), note], efactura_lines: [work()] });
    await expect(A.storno({ id: 'i1', reason: 'x' }, host)).rejects.toMatchObject({ code: 'credit_note_exists' });
  });

  it('refuses an invoice ANAF never had', async () => {
    const { host } = fakeHost({ efactura_invoices: [draft({ status: 'xml_generated' })] });
    await expect(A.storno({ id: 'i1', reason: 'x' }, host)).rejects.toMatchObject({ code: 'not_filed' });
  });
});

describe('fromInvoice', () => {
  const issued = {
    id: 'v1',
    number: 'FCT-0007',
    status: 'sent',
    issue_date: '2026-11-05',
    due_date: '2026-12-05',
    currency: 'RON',
    seller_name: 'Seller SRL',
    seller_tax_id: 'RO18547290',
    seller_city: 'Cluj-Napoca',
    seller_county: 'CJ',
    client_name: 'Client SA',
    client_tax_id: '14399840',
    subtotal: '100.00',
    tax_amount: '19.00',
    total: '119.00',
  };
  const lines = [
    { id: 'l1', invoice_id: 'v1', description: 'Work', quantity: '2', unit: 'H87', unit_price: '50', tax_rate: '19', total: '119' },
  ];

  it("drafts the issued invoice with the seller details it was issued under, once", async () => {
    const t: Record<string, Row[]> = { invoices: [issued], invoice_lines: lines, efactura_invoices: [] };
    const { host } = fakeHost(t);
    const d = (await A.fromInvoice({ invoice_id: 'v1' }, host)) as Row;
    expect(d).toMatchObject({
      source_invoice_id: 'v1',
      invoice_number: 'FCT-0007',
      seller_cui: 'RO18547290',
      seller_county: 'CJ',
      buyer_name: 'Client SA',
      buyer_cui: '14399840',
      total: 119,
    });
    expect(t.efactura_lines).toMatchObject([
      { id: expect.any(String), invoice_id: d.id, position: 0, description: 'Work', quantity: 2, unit: 'H87', unit_price: 50, vat_rate: 19, vat_amount: 19, line_total: 119 },
    ]);
    expect(await A.fromInvoice({ invoice_id: 'v1' }, host)).toEqual(d);
    expect(await A.fromInvoice({ number: ' FCT-0007 ' }, host)).toEqual(d);
    expect(t.efactura_invoices).toHaveLength(1);
  });

  it('keeps the VAT regime, the currency and the discount, and the XML follows', async () => {
    const filed = async (extra: Row, line: Row) => {
      const t: Record<string, Row[]> = {
        invoices: [{ ...issued, seller_address: 'Str. 1', client_address: 'Str. 2', client_city: 'Iași', client_county: 'IS', ...extra }],
        invoice_lines: [{ id: 'x', invoice_id: 'v1', sort_order: 0, description: 'Work', quantity: '3', unit: 'H87', ...line }],
        efactura_invoices: [],
        efactura_lines: [],
        efactura_files: [],
      };
      const { host } = fakeHost(t);
      const d = (await A.fromInvoice({ invoice_id: 'v1' }, host)) as Row;
      await A.generateXml({ id: d.id }, host);
      return { d: t.efactura_invoices[0], line: t.efactura_lines[0], xml: String(t.efactura_files[0].xml) };
    };
    // Invoicing keeps the goods' own rate on a line under reverse charge.
    const ae = await filed({ vat_regime: 'reverse_charge' }, { unit_price: '50', tax_rate: '21', total: '150' });
    expect(ae.line).toMatchObject({ vat_rate: 0, vat_amount: 0, line_total: 150 });
    expect(ae.xml).toContain('VATEX-EU-AE');
    const none = await filed({ vat_regime: 'not_registered', vat_exemption_reason: 'art. 310' }, { unit_price: '50', tax_rate: '0', total: '150' });
    expect(none.xml).toContain('<cbc:TaxExemptionReason>art. 310</cbc:TaxExemptionReason>');
    const cut = await filed({ discount_percent: '10', currency: 'EUR', exchange_rate: '5.09' }, { unit_price: '33.33', tax_rate: '21', total: '108.89' });
    expect(cut.line).toMatchObject({ unit_price: 29.997, vat_rate: 21, vat_amount: 18.9, line_total: 108.89 });
    expect(cut.d).toMatchObject({ subtotal: 89.99, vat_total: 18.9, total: 108.89 });
    // The VAT is the one the invoice states, to the cent.
    const cent = await filed({ discount_percent: '10' }, { quantity: '1', unit_price: '0.55', tax_rate: '11', total: '0.55' });
    expect(cent.d).toMatchObject({ subtotal: 0.5, vat_total: 0.05, total: 0.55 });
    expect(cut.xml).toContain('<cbc:TaxAmount currencyID="RON">96.20</cbc:TaxAmount>');
    expect(cut.xml).toContain('>29.997</cbc:PriceAmount>');
  });

  it('refuses a draft invoice, and says when invoicing is not installed', async () => {
    for (const [extra, code] of [
      [{ doc_type: 'proforma' }, 'not_a_tax_invoice'],
      [{ vat_regime: 'exempt', client_country: 'DE' }, 'not_filed_here'],
    ] as const) {
      const t = { invoices: [{ ...issued, ...extra }], invoice_lines: [], efactura_invoices: [] };
      await expect(A.fromInvoice({ invoice_id: 'v1' }, fakeHost(t).host)).rejects.toMatchObject({ code });
    }
    const drafted = { invoices: [{ ...issued, number: null }], invoice_lines: [], efactura_invoices: [] };
    await expect(A.fromInvoice({ invoice_id: 'v1' }, fakeHost(drafted).host)).rejects.toMatchObject({
      code: 'invoice_not_issued',
    });
    await expect(A.fromInvoice({ invoice_id: 'v1' }, fakeHost({ efactura_invoices: [] }).host)).rejects.toMatchObject({
      code: 'invoicing_not_installed',
    });
    const none = { invoices: [issued], efactura_invoices: [] };
    await expect(A.fromInvoice({ number: 'X-1' }, fakeHost(none).host)).rejects.toMatchObject({ code: 'invoice_not_found' });
    await expect(A.fromInvoice({}, fakeHost(none).host)).rejects.toMatchObject({ code: 'invoice_needed' });
  });
});

describe('fromCreditNote', () => {
  const tables = (note: Row = {}, invoice: Row = {}): Record<string, Row[]> => ({
    credit_notes: [{ id: 'c1', number: 'NC-3', status: 'applied', original_invoice_id: 'v1', reason: 'one camera returned', issue_date: '2026-11-20', currency: 'RON', ...note }],
    credit_note_lines: [{ id: 'cl', credit_note_id: 'c1', sort_order: 0, description: 'Camera', quantity: '1', unit_price: '50', tax_rate: '21', total: '60.5' }],
    invoice_lines: [{ id: 'il', invoice_id: 'v1', sort_order: 0, description: 'Cable ', quantity: '30', unit: 'm', unit_price: '2', tax_rate: '21', total: '72.6' }],
    invoices: [{ id: 'v1', number: 'FCT-7', issue_date: '2026-11-05', currency: 'RON', seller_name: 'S', seller_cui: '18547290', seller_tax_id: '18547290', client_name: 'Ana Pop', client_type: 'individual', client_address: 'Str. 2', ...invoice }],
    efactura_invoices: [],
    efactura_lines: [],
  });

  it('drafts a negative invoice that names the one it corrects, once', async () => {
    const t = tables();
    const { host } = fakeHost(t);
    const d = (await A.fromCreditNote({ number: 'NC-3' }, host)) as Row;
    expect(d).toMatchObject({ invoice_number: 'NC-3', corrects_number: 'FCT-7', corrects_date: '2026-11-05', buyer_type: 'individual', buyer_address: 'Str. 2', vat_total: -10.5, total: -60.5 });
    expect(t.efactura_lines[0]).toMatchObject({ quantity: -1, unit_price: 50, vat_amount: -10.5, line_total: -60.5 });
    expect(await A.fromCreditNote({ credit_note_id: 'c1' }, host)).toEqual(d);
    expect(t.efactura_invoices).toHaveLength(1);
  });

  it("takes a line's unit from the invoice, and pieces for one the invoice does not have", async () => {
    const t = tables();
    t.credit_note_lines.push({ id: 'c2', credit_note_id: 'c1', sort_order: 1, description: 'Cable', quantity: '10', unit_price: '2', tax_rate: '21', total: '24.2' });
    await A.fromCreditNote({ number: 'NC-3' }, fakeHost(t).host);
    expect(t.efactura_lines.map((l) => l.unit)).toEqual(['H87', 'm']);
  });

  it('refuses to correct an invoice already reversed in full', async () => {
    const t = tables();
    t.efactura_invoices.push({ id: 's1', invoice_number: 'STORNO-FCT-7', corrects_number: 'FCT-7', storno_of: 'e1' });
    await expect(A.fromCreditNote({ number: 'NC-3' }, fakeHost(t).host)).rejects.toMatchObject({ code: 'storno_exists' });
    expect(t.efactura_invoices).toHaveLength(1);
  });

  it('gives back no VAT when the invoice charged none', async () => {
    const d = (await A.fromCreditNote({ number: 'NC-3' }, fakeHost(tables({}, { vat_regime: 'not_registered' })).host)) as Row;
    expect(d).toMatchObject({ vat_regime: 'not_registered', vat_total: 0, total: -50 });
  });

  it('refuses a draft note and one that corrects no invoice', async () => {
    await expect(A.fromCreditNote({ number: 'NC-3' }, fakeHost(tables({ status: 'draft' })).host)).rejects.toMatchObject({ code: 'credit_note_not_issued' });
    await expect(A.fromCreditNote({ number: 'NC-3' }, fakeHost(tables({ original_invoice_id: null })).host)).rejects.toMatchObject({ code: 'corrects_nothing' });
  });
});

describe('leaveOut / bringBack', () => {
  it('an invoice filed in another way is not filed from here until it is brought back', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft({ deadline: 'late' })], efactura_lines: [work()], efactura_files: [] };
    const { host } = fakeHost(t);
    await A.leaveOut({ id: 'i1' }, host);
    expect(t.efactura_invoices[0]).toMatchObject({ status: 'left_out', deadline: null });
    await expect(A.generateXml({ id: 'i1' }, host)).rejects.toMatchObject({ code: 'left_out' });
    await A.bringBack({ id: 'i1' }, host);
    await A.generateXml({ id: 'i1' }, host);
    expect(t.efactura_invoices[0].status).toBe('xml_generated');
  });

  it('one that went to ANAF cannot be left out', async () => {
    await expect(A.leaveOut({ id: 'i1' }, fakeHost({ efactura_invoices: [draft({ status: 'submitted' })] }).host)).rejects.toMatchObject({ status: 409 });
  });
});

describe('the ANAF actions queue their job', () => {
  it('checkStatus needs an upload index; syncMessages defaults to 30 days', async () => {
    const t = { efactura_invoices: [draft({ status: 'submitted', anaf_index: '77' }), draft({ id: 'i2' })] };
    const h = fakeHost(t);
    const { host } = h;
    await A.checkStatus({ id: 'i1' }, host);
    await expect(A.checkStatus({ id: 'i2' }, host)).rejects.toMatchObject({ code: 'not_submitted' });
    await A.syncMessages({}, host);
    expect(h.queued).toEqual([
      { job: 'checkStatus', input: { id: 'i1' } },
      { job: 'syncMessages', input: { days: 30 } },
    ]);
  });
});

describe('startSignIn / finishSignIn', () => {
  const settings = (extra: Row = {}): Row => ({ id: 's1', client_id: 'cid', callback_url: 'https://x.test/cb', ...extra });

  it('starts nothing without the client id and callback URL', async () => {
    const { host } = fakeHost({ efactura_settings: [settings({ callback_url: null })] });
    await expect(A.startSignIn({ id: 's1' }, host)).rejects.toMatchObject({ status: 422 });
  });

  it('refuses an expired state, or one with no starter, before writing anything', async () => {
    const state = 'a'.repeat(48);
    const past = new Date(Date.now() - 1000).toISOString();
    const future = new Date(Date.now() + 60_000).toISOString();
    for (const extra of [
      { oauth_state: state, oauth_state_expires_at: past, oauth_started_by: 'u1' },
      { oauth_state: state, oauth_state_expires_at: future, oauth_started_by: null },
    ]) {
      const t = { efactura_settings: [settings(extra)] };
      const h = fakeHost(t);
      const { host } = h;
      await expect(A.finishSignIn({ id: 's1', code: 'c', state }, host)).rejects.toMatchObject({ status: 409 });
      expect(h.queued).toEqual([]);
      expect(t.efactura_settings[0].oauth_state).toBe(state);
    }
  });
});

describe('createInvoice', () => {
  it('computes each line and the sums from what was typed, gross line totals', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [] };
    const { host } = fakeHost(t);
    const row = (await A.createInvoice(
      {
        invoice_number: 'F-9',
        invoice_date: '2026-11-20',
        seller_name: 'S',
        seller_cui: '1',
        seller_address: 'A',
        seller_city: 'Cluj',
        seller_county: 'CJ',
        buyer_name: 'B',
        buyer_address: 'X',
        buyer_city: 'Cluj',
        lines: [
          { description: 'Work', quantity: 2, unit_price: 50, vat_rate: 19 },
          { description: 'Book', unit_price: 10.05, vat_rate: 5 },
        ],
      },
      host,
    )) as Row;
    const at = (position: number) => ({ id: expect.any(String), invoice_id: row.id, position });
    expect(t.efactura_lines).toMatchObject([
      { ...at(0), description: 'Work', quantity: 2, unit: 'H87', unit_price: 50, vat_rate: 19, vat_amount: 19, line_total: 119 },
      { ...at(1), description: 'Book', quantity: 1, unit: 'H87', unit_price: 10.05, vat_rate: 5, vat_amount: 0.5, line_total: 10.55 },
    ]);
    expect([row.subtotal, row.vat_total, row.total]).toEqual([110.05, 19.5, 129.55]);
    expect(row.invoice_number).toBe('F-9');
  });

  it('takes a seller left out from the settings, and says what neither has', async () => {
    const input = { invoice_number: 'F-9', invoice_date: '2026-11-20', buyer_name: 'B', buyer_address: 'X', buyer_city: 'Cluj', lines: [{ description: 'x', unit_price: 1 }] };
    const saved = { id: 's1', seller_name: 'Seller SRL', seller_cif: '18547290', seller_address: 'A', seller_city: 'Cluj', seller_county: 'CJ' };
    const row = (await A.createInvoice({ ...input }, fakeHost({ efactura_settings: [saved] }).host)) as Row;
    expect(row).toMatchObject({ seller_name: 'Seller SRL', seller_cui: '18547290', seller_county: 'CJ' });
    await expect(
      A.createInvoice({ ...input }, fakeHost({ efactura_settings: [{ ...saved, seller_city: null }] }).host),
    ).rejects.toMatchObject({ code: 'seller_missing', message: expect.stringContaining('seller_city') });
  });
});

describe('computeTotals', () => {
  it('computes an edited or added line and the sums again, and leaves a rounding cent alone', async () => {
    const t: Record<string, Row[]> = {
      efactura_invoices: [draft()],
      efactura_lines: [
        work({ quantity: '3' }),
        work({ id: 'l2', position: 1, description: 'New', quantity: '1', unit_price: '10', vat_amount: null, line_total: null }),
        work({ id: 'l3', position: 2, quantity: '1', unit_price: '0.55', vat_rate: '19', vat_amount: '0.11', line_total: '0.66' }),
      ],
    };
    expect(await A.computeTotals({ id: 'i1' }, fakeHost(t).host)).toEqual({ subtotal: 160.55, vat_total: 30.51, total: 191.06 });
    expect(t.efactura_lines.map((l) => Number(l.line_total))).toEqual([178.5, 11.9, 0.66]);
    expect(t.efactura_invoices[0]).toMatchObject({ subtotal: 160.55, vat_total: 30.51, total: 191.06 });
  });

  it('refuses an invoice that went to ANAF', async () => {
    const t = { efactura_invoices: [draft({ status: 'accepted' })], efactura_lines: [work({ quantity: '9' })] };
    await expect(A.computeTotals({ id: 'i1' }, fakeHost(t).host)).rejects.toMatchObject({ code: 'already_submitted' });
  });

  it('an XML generated after a line changed carries the new sums', async () => {
    const t: Record<string, Row[]> = { efactura_invoices: [draft()], efactura_files: [], efactura_lines: [work({ quantity: '4' })] };
    const { host } = fakeHost(t);
    await A.generateXml({ id: 'i1' }, host);
    expect(t.efactura_files[0].xml).toContain('<cbc:PayableAmount currencyID="RON">238.00</cbc:PayableAmount>');
    t.efactura_lines[0].description = 'Other work';
    await expect(A.submit({ id: 'i1' }, host)).rejects.toMatchObject({ code: 'changed_since_xml' });
  });
});

describe('download / messageArchive', () => {
  const withFiles = (tables: Tables) => {
    const { host } = fakeHost(tables);
    return {
      host,
      put: () => host.stored.map(({ bytes, contentType }) => ({ bytes: new TextDecoder().decode(bytes), contentType })),
      id: (n: number) => host.stored[n]?.id,
    };
  };
  const b64 = (s: string) => Buffer.from(s).toString('base64');

  it('hands the XML as text and the PDF and archive decoded, as { file }', async () => {
    const t = withFiles({ efactura_files: [{ id: 'f1', invoice_id: 'i1', xml: '<Invoice/>', pdf: b64('%PDF-1.4') }] });
    expect(await A.download({ id: 'i1', document: 'xml' }, t.host)).toEqual({ file: t.id(0) });
    expect(await A.download({ id: 'i1', document: 'pdf' }, t.host)).toEqual({ file: t.id(1) });
    expect(t.put()).toEqual([
      { bytes: '<Invoice/>', contentType: 'application/xml' },
      { bytes: '%PDF-1.4', contentType: 'application/pdf' },
    ]);
  });

  it('refuses 404 a document not stored yet, and stores nothing', async () => {
    const t = withFiles({ efactura_files: [{ id: 'f1', invoice_id: 'i1', xml: '<Invoice/>' }] });
    await expect(A.download({ id: 'i1', document: 'archive' }, t.host)).rejects.toMatchObject({ status: 404 });
    await expect(A.download({ id: 'i2', document: 'xml' }, t.host)).rejects.toMatchObject({ status: 404 });
    expect(t.put()).toEqual([]);
  });

  it("hands a message's archive once fetched, 404 before", async () => {
    const t = withFiles({ efactura_messages: [{ id: 'm1', archive: b64('PK') }, { id: 'm2', archive: null }] });
    expect(await A.messageArchive({ id: 'm1' }, t.host)).toEqual({ file: t.id(0) });
    expect(t.put()).toEqual([{ bytes: 'PK', contentType: 'application/zip' }]);
    await expect(A.messageArchive({ id: 'm2' }, t.host)).rejects.toMatchObject({ status: 404 });
    await expect(A.messageArchive({ id: 'm3' }, t.host)).rejects.toMatchObject({ status: 404 });
  });
});

describe('deleteDraft', () => {
  it('deletes a draft and refuses 409 a generated or filed invoice', async () => {
    const tables = { efactura_invoices: [draft(), draft({ id: 'i2', status: 'accepted' })] };
    const { host } = fakeHost(tables);
    expect(await A.deleteDraft({ id: 'i1' }, host)).toEqual({ deleted: 'i1' });
    await expect(A.deleteDraft({ id: 'i2' }, host)).rejects.toMatchObject({ status: 409 });
    expect(tables.efactura_invoices.map((r) => r.id)).toEqual(['i2']);
  });
});
