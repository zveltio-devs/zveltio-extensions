// Supplier invoices from the e-Factura to the last payment, over the SDK's test
// host: the extension's own manifest and collections decide what it may reach.
import { describe, expect, it } from 'bun:test';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { nums } from '../../../testing/seed';
import { generateUBLXML } from '../../../compliance/ro/efactura/engine/ubl-generator';
import { inventoryActions } from '../../../operations/inventory/engine/actions';
import { purchaseActions as actions } from './actions';
import { Unreadable, invoiceXml } from './archive';
import jobs from './jobs';
import { readInvoice, taxId } from './ubl';
import { parseXml, text } from './xml';

type Row = Record<string, any>;

const crc = (b: Uint8Array) => Bun.hash.crc32(b);
/** A ZIP as ANAF packs one: deflated entries and a central directory. */
function zip(files: Record<string, string>, method = 8): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const raw = Buffer.from(body);
    const data = method === 8 ? Buffer.from(Bun.deflateSync(raw)) : raw;
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(method, 4);
    head.writeUInt32LE(crc(raw), 10);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(Buffer.byteLength(name), 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), head, Buffer.from(name), data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, tail, Buffer.from(name)]));
    parts.push(local);
    offset += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(central.length, 4);
  end.writeUInt16LE(central.length, 6);
  end.writeUInt32LE(dir.length, 8);
  end.writeUInt32LE(offset, 12);
  return new Uint8Array(Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06', 'latin1'), end]));
}

const cbc = (name: string, value: unknown, attrs = '') => (value === undefined ? '' : `<cbc:${name}${attrs}>${value}</cbc:${name}>`);
/** An e-Factura as suppliers' programs write one, with what a case changes. */
function efactura(o: Row = {}): string {
  const root = o.root ?? 'Invoice';
  const cur = o.currency ?? 'RON';
  const c = ` currencyID="${cur}"`;
  const kind = root === 'CreditNote' ? 'Credited' : 'Invoiced';
  return `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<!-- made by a supplier -->
<ns4:${root} xmlns:ns4="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cbc="b" xmlns:cac="a">
${cbc('ID', o.number ?? 'FCT 0012')}${cbc('IssueDate', o.issued ?? '2026-12-10')}${root === 'Invoice' ? cbc('DueDate', o.due ?? '2027-01-09') : ''}
${cbc(root === 'Invoice' ? 'InvoiceTypeCode' : 'CreditNoteTypeCode', o.type ?? (root === 'Invoice' ? 380 : 381))}
${cbc('Note', 'Cablu &amp; conectori &#537;i <![CDATA[<manoper\u0103>]]>')}
${cbc('DocumentCurrencyCode', cur)}
${o.period ? `<cac:InvoicePeriod>${cbc('DescriptionCode', o.period)}</cac:InvoicePeriod>` : ''}
${o.corrects ? `<cac:BillingReference><cac:InvoiceDocumentReference>${cbc('ID', o.corrects)}</cac:InvoiceDocumentReference></cac:BillingReference>` : ''}
<cac:AccountingSupplierParty><cac:Party>
<cac:PostalAddress>${cbc('StreetName', 'Str. Fabricii 4')}${cbc('CityName', 'Cluj-Napoca')}${cbc('CountrySubentity', 'RO-CJ')}<cac:Country>${cbc('IdentificationCode', o.country ?? 'RO')}</cac:Country></cac:PostalAddress>
${o.vat === null ? '' : `<cac:PartyTaxScheme>${cbc('CompanyID', o.vat ?? 'RO14399840')}<cac:TaxScheme>${cbc('ID', 'VAT')}</cac:TaxScheme></cac:PartyTaxScheme>`}
<cac:PartyLegalEntity>${cbc('RegistrationName', o.name ?? 'Dante International SA')}${cbc('CompanyID', o.legal ?? 'J40/372/2002')}</cac:PartyLegalEntity>
<cac:Contact>${cbc('Telephone', 'int. 12')}${cbc('ElectronicMail', 'facturi@furnizor.ro')}</cac:Contact>
</cac:Party></cac:AccountingSupplierParty>
<cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity>${cbc('RegistrationName', 'Firma Noastra SRL')}${cbc('CompanyID', '1590082')}</cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
<cac:PaymentMeans>${cbc('PaymentMeansCode', 30)}<cac:PayeeFinancialAccount>${cbc('ID', 'RO49 AAAA 1B31 0075 9384 0000')}</cac:PayeeFinancialAccount></cac:PaymentMeans>
${o.ron ? `<cac:TaxTotal>${cbc('TaxAmount', o.ron, ' currencyID="RON"')}</cac:TaxTotal>` : ''}
<cac:TaxTotal>${cbc('TaxAmount', '31.50', c)}
<cac:TaxSubtotal>${cbc('TaxableAmount', '100.00', c)}${cbc('TaxAmount', '21.00', c)}<cac:TaxCategory>${cbc('ID', 'S')}${cbc('Percent', 21)}</cac:TaxCategory></cac:TaxSubtotal>
<cac:TaxSubtotal>${cbc('TaxableAmount', '95.45', c)}${cbc('TaxAmount', '10.50', c)}<cac:TaxCategory>${cbc('ID', 'S')}${cbc('Percent', 11)}</cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
<cac:LegalMonetaryTotal>${cbc('TaxExclusiveAmount', '195.45', c)}${cbc('TaxInclusiveAmount', o.total ?? '226.95', c)}${cbc('PrepaidAmount', o.prepaid, c)}${cbc('PayableAmount', o.payable ?? '226.95', c)}</cac:LegalMonetaryTotal>
<cac:${root}Line>${cbc('ID', 1)}${cbc(`${kind}Quantity`, 200, ' unitCode="MTR"')}${cbc('LineExtensionAmount', '100.00', c)}<cac:Item>${cbc('Name', 'Cablu UTP')}<cac:SellersItemIdentification>${cbc('ID', 'UTP-6')}</cac:SellersItemIdentification><cac:ClassifiedTaxCategory>${cbc('ID', 'S')}${cbc('Percent', 21)}</cac:ClassifiedTaxCategory></cac:Item><cac:Price>${cbc('PriceAmount', 50, c)}${cbc('BaseQuantity', 100)}</cac:Price></cac:${root}Line>
<cac:${root}Line>${cbc('ID', 2)}${cbc(`${kind}Quantity`, 1, ' unitCode="H87"')}${cbc('LineExtensionAmount', '95.45', c)}<cac:Item>${cbc('Name', 'Carte')}<cac:ClassifiedTaxCategory>${cbc('ID', 'S')}${cbc('Percent', 11)}</cac:ClassifiedTaxCategory></cac:Item><cac:Price>${cbc('PriceAmount', 95.45, c)}</cac:Price></cac:${root}Line>
</ns4:${root}>`;
}

const archive = (xml: string) => Buffer.from(zip({ 'semnatura_5001.xml': '<Signature/>', '5001.xml': xml })).toString('base64');
const MASTER = { dir: new URL('../../../masterdata/', import.meta.url) };
const world = (rows: Row = {}, more: Partial<TestHostOptions> = {}) =>
  testHost({ dir: new URL('..', import.meta.url), actions, jobs, with: [MASTER], rows, ...more } as TestHostOptions);
const message = (anaf_id: string, xml: string, extra: Row = {}) => ({
  anaf_id,
  tip: 'FACTURA PRIMITA',
  detalii: `Factura cu id_incarcare=${anaf_id} emisa de cif_emitent=14399840`,
  archive: archive(xml),
  downloaded_at: '2026-12-27T10:00:00Z',
  ...extra,
});
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
  return 'accepted';
};

describe('the archive and its XML', () => {
  it('finds the invoice beside the signature, deflated or stored, or takes the XML itself', async () => {
    const files = { 'semnatura_1.xml': '<Signature/>', '1.xml': '<Invoice/>' };
    expect(await invoiceXml(zip(files))).toBe('<Invoice/>');
    expect(await invoiceXml(zip(files, 0))).toBe('<Invoice/>');
    expect(await invoiceXml(new TextEncoder().encode('<Invoice/>'))).toBe('<Invoice/>');
  });

  it('refuses an archive that is damaged, holds no invoice, or unpacks without end', async () => {
    const whole = zip({ '1.xml': efactura() });
    for (const bad of [whole.slice(0, 300), zip({ 'semnatura_1.xml': '<a/>' }), zip({ '1.xml': ' '.repeat(21 * 1024 * 1024) })]) {
      expect(invoiceXml(bad)).rejects.toBeInstanceOf(Unreadable);
    }
    // The last entry's data overwritten: the directory is whole, the content does not inflate.
    const spoiled = whole.slice();
    spoiled.fill(0xff, 40, 200);
    expect(invoiceXml(spoiled)).rejects.toBeInstanceOf(Unreadable);
  });

  it('reads text as written and refuses what is not plain XML', () => {
    const x = parseXml('<a:r><b k="x &gt; > y">1 &lt; 2 &#x219; <![CDATA[& <c>]]></b><b/></a:r>');
    expect(text(x, 'b')).toBe('1 < 2 ș & <c>');
    expect(x.children[0]!.attrs.k).toBe('x > > y');
    for (const bad of ['', 'text', '<a>', '<a></b>', '<a/><b/>', '<a', '<a>\0</a>', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>']) {
      expect(() => parseXml(bad)).toThrow(Unreadable);
    }
  });
});

describe('what an e-Factura says', () => {
  it('is read as the supplier wrote it', () => {
    const { head, supplier, lines } = readInvoice(efactura({ period: 432 }));
    expect(head).toMatchObject({
      doc_type: 'invoice', number: 'FCT 0012', issue_date: '2026-12-10', due_date: '2027-01-09', currency: 'RON', vat_on_collection: true,
      subtotal: 195.45, vat_total: 31.5, vat_total_ron: null, total: 226.95, payable: 226.95, notes: 'Cablu & conectori și <manoperă>',
      buyer_tax_id: '1590082',
    });
    expect(head.vat_breakdown.map((b) => [b.rate, b.base, b.vat])).toEqual([[21, 100, 21], [11, 95.45, 10.5]]);
    expect(supplier).toMatchObject({ tax_id: '14399840', vat_payer: true, registration_no: 'J40/372/2002', county: 'CJ', iban: 'RO49AAAA1B31007593840000' });
    expect(lines[0]).toEqual({ description: 'Cablu UTP', item_code: 'UTP-6', quantity: 200, unit: 'MTR', unit_price: 0.5, vat_category: 'S', vat_rate: 21, net_amount: 100 });
  });

  it('keeps a credit note negative, under either of its forms', () => {
    for (const o of [{ root: 'CreditNote' }, { type: 381 }]) {
      const { head, lines } = readInvoice(efactura({ ...o, corrects: 'FCT 0001' }));
      expect(head).toMatchObject({ doc_type: 'credit_note', total: -226.95, payable: -226.95, prepaid: 0, vat_total: -31.5, original_ref: 'FCT 0001' });
      expect(lines.map((l) => [l.quantity, l.net_amount])).toEqual([[-200, -100], [-1, -95.45]]);
    }
  });

  it('takes the VAT in the invoice currency, and the one in lei beside it', () => {
    expect(readInvoice(efactura({ currency: 'EUR', ron: '160.32' })).head).toMatchObject({ vat_total: 31.5, vat_total_ron: 160.32 });
  });

  it('knows a supplier not registered for VAT, and one from abroad', () => {
    expect(readInvoice(efactura({ vat: null, legal: '14399840' })).supplier).toMatchObject({ tax_id: '14399840', vat_payer: false });
    expect(readInvoice(efactura({ vat: '14399840' })).supplier).toMatchObject({ tax_id: '14399840', vat_payer: false });
    expect(readInvoice(efactura({ vat: 'DE 123456789', country: 'DE' })).supplier).toMatchObject({ tax_id: 'DE123456789', vat_payer: true });
    expect(readInvoice(efactura({ vat: 'RO14399841' })).supplier.tax_id).toBeNull();
    expect([taxId('000'), taxId('RO 1590082'), taxId('123456789', 'AT')]).toEqual([null, '1590082', 'AT123456789']);
  });

  it('refuses another document, and one without its number, date, total or supplier', () => {
    for (const xml of ['<Order/>', efactura({ number: '' }), efactura({ issued: '2026-02-30' }), efactura({ total: 'x' }), efactura({ name: '' })]) {
      expect(() => readInvoice(xml)).toThrow(Unreadable);
    }
  });

  it('reads back what our own e-Factura writes', () => {
    const party = (p: string) => ({ [`${p}_name`]: `${p} SRL`, [`${p}_address`]: 'Str. 1', [`${p}_city`]: 'Cluj-Napoca', [`${p}_county`]: 'CJ' });
    const line = { description: 'Montaj <camere>', quantity: 3, unit: 'H87', unit_price: 33.335, vat_rate: 21, vat_amount: 21, line_total: 121.01 };
    const xml = generateUBLXML({
      invoice_number: 'A-1', invoice_date: '2026-12-01', due_date: '2026-12-31', currency: 'RON', vat_regime: 'standard',
      ...party('seller'), seller_cui: 'RO14399840', ...party('buyer'), buyer_cui: '1590082', lines: [line], subtotal: 100.01, vat_total: 21, total: 121.01,
    } as unknown as Parameters<typeof generateUBLXML>[0]);
    const { head, supplier, lines } = readInvoice(xml);
    expect(head).toMatchObject({ number: 'A-1', issue_date: '2026-12-01', due_date: '2026-12-31', total: 121.01, vat_total: 21, payable: 121.01 });
    expect(supplier).toMatchObject({ name: 'seller SRL', tax_id: '14399840', vat_payer: true, county: 'CJ' });
    expect(lines).toMatchObject([{ description: 'Montaj <camere>', quantity: 3, net_amount: 100.01, vat_rate: 21 }]);
  });
});

describe('receive', () => {
  it('records each received invoice once, with its partner', async () => {
    const t = world({
      efactura_messages: [
        message('1', efactura()),
        message('2', efactura({ number: 'FCT 0013' })),
        message('3', efactura({ number: 'X' }), { tip: 'FACTURA TRIMISA' }),
        message('4', efactura({ number: 'Y' }), { archive: null, downloaded_at: null }),
      ],
    });
    await t.job('receive', {});
    await t.job('receive', {});
    const invoices = t.rows('purchase_invoices') as Row[];
    expect(invoices.map((i) => [i.number, i.status, i.source, i.efactura_id])).toEqual([
      ['FCT 0012', 'received', 'efactura', '1'],
      ['FCT 0013', 'received', 'efactura', '2'],
    ]);
    const partners = t.rows('partners') as Row[];
    expect(partners).toHaveLength(1);
    // "int. 12" is no phone number: left out, or the partner would be refused.
    expect(partners[0]).toMatchObject({ tax_id: '14399840', is_supplier: true, is_customer: false, vat_payer: true, county: 'CJ', email: 'facturi@furnizor.ro', phone: null });
    expect(invoices.every((i) => i.supplier_id === partners[0]!.id && i.supplier_tax_id === 'RO14399840')).toBe(true);
    expect(t.rows('purchase_lines')).toHaveLength(4);
  });

  it('ties it to the partner already known, now a supplier too, and changes nothing else of it', async () => {
    const t = world({ partners: [{ name: 'Dante', tax_id: '14399840', city: 'Voluntari' }], efactura_messages: [message('1', efactura())] });
    await t.job('receive', {});
    expect(t.rows('partners')).toMatchObject([{ name: 'Dante', city: 'Voluntari', is_customer: true, is_supplier: true }]);
    expect(t.rows('purchase_invoices')).toMatchObject([{ supplier_id: t.rows('partners')[0]!.id, supplier_city: 'Cluj-Napoca' }]);
  });

  it('lists the one it cannot read, holds back nothing, and tries it again when asked', async () => {
    const t = world({ efactura_messages: [message('1', '<Order/>'), message('2', efactura())] });
    await t.job('receive', {});
    expect(t.rows('purchase_problems')).toMatchObject([{ efactura_id: '1', problem: 'This is not an invoice but "Order".' }]);
    expect(t.rows('purchase_invoices')).toHaveLength(1);
    await t.job('receive', { again: true });
    expect(t.rows('purchase_problems')).toHaveLength(1);
  });

  it('completes the invoice typed by hand before its e-Factura came', async () => {
    const t = world({ partners: [{ name: 'Dante', tax_id: '14399840' }], efactura_messages: [message('1', efactura({ due: '' }))] });
    const typed = (await t.action('createInvoice', {
      supplier_id: t.rows('partners')[0]!.id, number: 'FCT 0012', issue_date: '2026-12-10', due_date: '2027-02-01', lines: [{ description: 'Cablu', unit_price: 1, vat_rate: 21 }],
    })) as Row;
    expect(nums(typed)).toMatchObject({ total: 1.21, source: 'manual' });
    await t.job('receive', {});
    expect(t.rows('purchase_invoices')).toMatchObject([{ id: typed.id, total: 226.95, efactura_id: '1', source: 'efactura', due_date: '2027-02-01' }]);
    expect(t.rows('purchase_lines')).toHaveLength(2);
  });

  it('gives the invoice read from a file its id at ANAF, and keeps what a person changed on it', async () => {
    const t = world({ efactura_messages: [message('1', efactura({ vat: 'RO1', legal: 'x' })), message('2', efactura({ number: 'B' })), message('3', efactura({ number: 'C' }))], partners: [{ name: 'Ana' }] });
    const file = async (o: Row) => {
      const read = { id: crypto.randomUUID(), name: 'factura.xml', contentType: 'text/xml', bytes: new TextEncoder().encode(efactura(o)) };
      return (await t.action('importFile', { file: read.id }, { files: { read: [read] } })) as Row;
    };
    const a = await file({ vat: 'RO1', legal: 'x' });
    await t.action('editInvoice', { id: a.id, supplier_id: t.rows('partners')[0]!.id });
    const b = await file({ number: 'B' });
    await t.action('approve', { id: b.id });
    const c = await file({ number: 'C', total: '300.00' });
    await t.job('receive', {});
    expect(t.rows('purchase_invoices')).toMatchObject([
      { id: a.id, efactura_id: '1', source: 'efactura', supplier_id: t.rows('partners')[0]!.id },
      { id: b.id, efactura_id: '2', source: 'efactura', status: 'approved' },
      { id: c.id, efactura_id: null, source: 'file', total: 300 },
    ]);
    // The file says another total than ANAF: a person settles it.
    expect(t.rows('purchase_problems')).toMatchObject([{ efactura_id: '3' }]);
    expect(await refusal(file({ number: 'B' }))).toBe('already_recorded');
    expect(t.rows('purchase_lines')).toHaveLength(6);
  });

  it('leaves to a person an approved invoice whose e-Factura says another total, and the same invoice sent twice', async () => {
    const t = world({ partners: [{ name: 'Dante', tax_id: '14399840' }], efactura_messages: [message('1', efactura()), message('2', efactura({ number: 'B' })), message('3', efactura({ number: 'B' }))] });
    const typed = (await t.action('createInvoice', { supplier_id: t.rows('partners')[0]!.id, number: 'FCT 0012', issue_date: '2026-12-10', lines: [{ description: 'Cablu', unit_price: 1, vat_rate: 0 }] })) as Row;
    await t.action('approve', { id: typed.id });
    await t.job('receive', {});
    expect((t.rows('purchase_problems') as Row[]).map((p) => p.efactura_id)).toEqual(['1', '3']);
    expect((t.rows('purchase_invoices') as Row[]).map((i) => i.total)).toEqual([1, 226.95]);
  });
});

describe('from check to payment', () => {
  const received = async (o: Row = {}) => {
    const t = world({ efactura_messages: [message('1', efactura(o))] });
    await t.job('receive', {});
    return { t, id: String(t.rows('purchase_invoices')[0]!.id), now: () => t.rows('purchase_invoices')[0] as Row };
  };

  it('is approved, paid in parts, and owed again when a payment is deleted', async () => {
    const { t, id, now } = await received();
    expect(await refusal(t.action('recordPayment', { id }))).toBe('wrong_status');
    await t.action('approve', { id });
    await t.action('recordPayment', { id, amount: 100 });
    expect(now()).toMatchObject({ status: 'partially_paid', amount_paid: 100 });
    expect(await refusal(t.action('recordPayment', { id, amount: 126.96 }))).toBe('exceeds_outstanding');
    expect(await refusal(t.action('recordPayment', { id, amount: -1 }))).toBe('exceeds_outstanding');
    await t.action('recordPayment', { id });
    expect(now()).toMatchObject({ status: 'paid', amount_paid: 226.95 });
    expect(now().paid_at).toBeTruthy();
    expect(await refusal(t.action('reject', { id, reason: 'x' }))).toBe('wrong_status');
    for (const p of [...t.rows('purchase_payments')] as Row[]) await t.action('deletePayment', { id: p.id });
    expect(now()).toMatchObject({ status: 'approved', amount_paid: 0, paid_at: null });
  });

  it('uses a credit note with a negative payment, and settles at once what was prepaid', async () => {
    const credit = await received({ root: 'CreditNote' });
    await credit.t.action('approve', { id: credit.id });
    expect(await refusal(credit.t.action('recordPayment', { id: credit.id, amount: 5 }))).toBe('exceeds_outstanding');
    await credit.t.action('recordPayment', { id: credit.id, amount: -226.95, payment_method: 'offset' });
    expect(credit.now().status).toBe('paid');
    const prepaid = await received({ prepaid: '226.95', payable: '0.00' });
    await prepaid.t.action('approve', { id: prepaid.id });
    expect(prepaid.now().status).toBe('paid');
  });

  it('needs its partner before approval when the tax code says none', async () => {
    const { t, id, now } = await received({ vat: 'RO1', legal: 'x' });
    expect(now().supplier_id).toBeNull();
    expect(await refusal(t.action('approve', { id }))).toBe('supplier_needed');
    const t2 = world({ partners: [{ name: 'Ana' }], efactura_messages: [message('1', efactura({ vat: 'RO1', legal: 'x' }))] });
    await t2.job('receive', {});
    const inv = t2.rows('purchase_invoices')[0]!.id;
    await t2.action('editInvoice', { id: inv, supplier_id: t2.rows('partners')[0]!.id });
    await t2.action('approve', { id: inv });
    expect(t2.rows('purchase_invoices')).toMatchObject([{ status: 'approved', supplier_name: 'Dante International SA' }]);
  });

  it('refuses with a reason and reopens; one from ANAF is never deleted', async () => {
    const { t, id, now } = await received();
    await t.action('reject', { id, reason: 'Nu am comandat' });
    expect(now()).toMatchObject({ status: 'rejected', rejection_reason: 'Nu am comandat' });
    expect(await refusal(t.action('deleteInvoice', { id }))).toBe('from_anaf');
    await t.action('reopen', { id });
    expect(now()).toMatchObject({ status: 'received', rejection_reason: null });
  });
});

describe('by hand', () => {
  it('computes the VAT by rate, the term from the partner, and refuses the same invoice twice', async () => {
    const t = world({ partners: [{ name: 'Hetzner', legal_name: 'Hetzner Online GmbH', tax_id: 'DE812871812', country: 'DE', vat_payer: true, payment_terms: 14 }] });
    const input = {
      supplier_id: t.rows('partners')[0]!.id, number: 'R1', issue_date: '2026-12-25', currency: 'EUR',
      lines: [{ description: 'VPS', quantity: 3, unit_price: 3.333, vat_rate: 19 }, { description: 'IP', unit_price: 0.5, vat_rate: 19 }, { description: 'x', unit_price: 2, vat_rate: 0 }],
    };
    expect(nums(await t.action('createInvoice', input))).toMatchObject({
      supplier_name: 'Hetzner Online GmbH', supplier_tax_id: 'DE812871812', due_date: '2027-01-08', subtotal: 12.5, vat_total: 2, total: 14.5, payable: 14.5,
    });
    expect(await refusal(t.action('createInvoice', input))).toBe('already_recorded');
    expect(nums(await t.action('createInvoice', { ...input, doc_type: 'credit_note' }))).toMatchObject({ total: -14.5 });
    const [first] = t.rows('purchase_invoices') as Row[];
    await t.action('deleteInvoice', { id: first!.id });
    expect(t.rows('purchase_invoices')).toHaveLength(1);
  });
});

describe('products and stock', () => {
  const INVENTORY = { dir: new URL('../../../operations/inventory/', import.meta.url), actions: inventoryActions };
  const stocked = (rows: Row = {}) =>
    world(
      {
        products: [
          { id: P1, sku: 'UTP', name: 'Cablu', unit: 'm', kind: 'product', is_active: true },
          { id: P2, sku: 'RJ45', name: 'Mufe', unit: 'buc', kind: 'product', is_active: true },
        ],
        warehouses: [{ id: W1, name: 'Central', is_active: true }],
        ...rows,
      },
      { with: [MASTER, INVENTORY] },
    );
  const P1 = '00000000-0000-4000-8000-0000000000a1';
  const P2 = '00000000-0000-4000-8000-0000000000a2';
  const W1 = '00000000-0000-4000-8000-0000000000b1';
  const lineOf = (t: ReturnType<typeof stocked>, invoice: Row) => (t.rows('purchase_lines') as Row[]).filter((l) => l.invoice_id === invoice.id);
  const read = async (t: ReturnType<typeof stocked>, o: Row) => {
    const file = { id: '00000000-0000-4000-8000-0000000000f1', name: 'f.xml', mimetype: 'text/xml', size: 1, bytes: new TextEncoder().encode(efactura(o)) };
    return (await t.action('importFile', { file: file.id }, { files: { read: [file] } })) as Row;
  };

  it('remembers the product a supplier’s item is, and takes the goods in once, at what they cost', async () => {
    const t = stocked();
    const first = await read(t, {});
    expect(await refusal(t.action('intoStock', { id: first.id }))).toBe('nothing_to_stock');
    const [cable] = lineOf(t, first);
    await t.action('setLineProduct', { id: cable!.id, product_id: P1, units: 2 });
    expect(await t.action('intoStock', { id: first.id })).toEqual({ moved: 1, warehouse: 'Central' });
    expect(t.rows('stock_levels')).toMatchObject([{ product_id: P1, quantity: 400 }]);
    expect(t.rows('stock_movements')).toMatchObject([{ type: 'in', quantity: 400, unit_cost: 0.25, reference: 'Dante International SA: FCT 0012' }]);
    expect(await refusal(t.action('intoStock', { id: first.id }))).toBe('nothing_to_stock');
    expect(await refusal(t.action('setLineProduct', { id: cable!.id, product_id: P2 }))).toBe('in_stock');

    const next = await read(t, { number: 'FCT 0013' });
    expect(lineOf(t, next)).toMatchObject([{ product_id: P1, stock_quantity: 400 }, { description: 'Carte' }]);
    await t.action('setLineProduct', { id: lineOf(t, next)[0]!.id });
    expect(lineOf(t, next)[0]).toMatchObject({ product_id: null, stock_quantity: null });
    expect(t.rows('purchase_items')).toHaveLength(0);
  });

  it('does not take in twice goods of an invoice typed before its e-Factura, or received on their order', async () => {
    const supplier = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Dante', legal_name: 'Dante International SA', tax_id: '14399840', is_supplier: true };
    const t = stocked({ partners: [supplier] });
    const line = { description: 'Cablu', quantity: 100, unit_price: 1, vat_rate: 21 };
    const typed = { supplier_id: supplier.id, number: 'FCT 0012', issue_date: '2026-12-10' };
    expect(await refusal(t.action('createInvoice', { ...typed, lines: [{ ...line, product: 'nope' }] }))).toBe('product_not_found');
    const inv = (await t.action('createInvoice', { ...typed, lines: [{ ...line, product: 'UTP' }] })) as Row;
    await t.action('intoStock', { id: inv.id, warehouse: 'central' });
    await read(t, {});
    const lines = lineOf(t, inv);
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.stocked_at)).toBe(true);
    expect(t.rows('stock_levels')).toMatchObject([{ quantity: 100 }]);
  });
});
