// The actions over the SDK's test host: what a month holds, what is said about
// it, and that the file adds up to the cent.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { nums } from '../../../../testing/seed';
import { handoverActions } from './actions';
import type { Row } from './month';

const at = (path: string) => new URL(path, import.meta.url);
const files = { files: { write: { name: 'luna.zip', maxBytes: 9e6 } } };
const client = { client_name: 'Client & Fiii SRL', client_tax_id: 'RO14399840', client_type: 'company', client_city: 'Iași', client_country: 'RO' };
const seller = { seller_name: 'Firma SRL', seller_tax_id: 'RO18547290' };
const supplier = { supplier_name: 'Furnizor SA', supplier_tax_id: 'RO1590082', supplier_country: 'RO' };

function firm(over: Record<string, Row[]> = {}) {
  return testHost({
    dir: at('..'),
    actions: handoverActions,
    with: ['../../../../masterdata/', '../../../../finance/invoicing/', '../../../../finance/purchases/', '../../efactura/'].map((dir) => ({ dir: at(dir) })),
    rows: {
      company_profile: [{ singleton: 'company', name: 'Firma', legal_name: 'Firma SRL', tax_id: 'RO18547290', city: 'Cluj-Napoca', country: 'RO' }],
      invoices: [
        // Three lines whose VAT, taken line by line, is a cent off the invoice's, with a discount.
        { id: 'i1', number: 'F-1', doc_type: 'invoice', status: 'paid', issue_date: '2026-03-05', due_date: '2026-04-04', currency: 'RON', vat_regime: 'standard', discount_percent: 10, subtotal: 27.27, tax_amount: 5.73, total: 33, vat_breakdown: [{ rate: 21, base: 27.27, vat: 5.73 }], ...client, ...seller },
        { id: 'i2', number: 'F-2', doc_type: 'invoice', status: 'sent', issue_date: '2026-03-31', currency: 'EUR', exchange_rate: 5, vat_regime: 'reverse_charge', subtotal: 100, tax_amount: 0, total: 100, vat_breakdown: [{ rate: 21, base: 100, vat: 0 }], ...client, ...seller },
        { id: 'i3', number: 'F-0', doc_type: 'invoice', status: 'sent', issue_date: '2026-02-28', currency: 'RON', vat_regime: 'standard', subtotal: 10, tax_amount: 2.1, total: 12.1, ...client, ...seller },
        { id: 'i4', number: null, doc_type: 'invoice', status: 'draft', issue_date: '2026-03-09', subtotal: 1, tax_amount: 0, total: 1, ...client },
        { id: 'i5', number: 'P-1', doc_type: 'proforma', status: 'sent', issue_date: '2026-03-09', subtotal: 1, tax_amount: 0, total: 1, ...client },
        { id: 'i6', number: 'F-3', doc_type: 'invoice', status: 'sent', issue_date: '2026-04-01', subtotal: 1, tax_amount: 0, total: 1, ...client },
      ],
      invoice_lines: [
        ...[1, 2, 3].map((n) => ({ id: `l${n}`, invoice_id: 'i1', description: `Articol ${n}`, quantity: 1, unit: 'buc', unit_price: 10.1, tax_rate: 21, total: 9.09, sort_order: n })),
        { id: 'l4', invoice_id: 'i2', description: 'Cereale', quantity: 4, unit: 't', unit_price: 25, tax_rate: 21, total: 100, sort_order: 0 },
      ],
      invoice_payments: [
        { id: 'p1', invoice_id: 'i1', amount: 33, currency: 'RON', payment_date: '2026-03-10', payment_method: 'transfer', reference: 'OP 7' },
        { id: 'p2', invoice_id: 'i3', amount: 2.1, currency: 'RON', payment_date: '2026-03-11', payment_method: 'cash' },
        { id: 'p3', invoice_id: 'i3', amount: 10, currency: 'RON', payment_date: '2026-03-12', payment_method: 'credit_note' },
      ],
      credit_notes: [{ id: 'n1', number: 'S-1', status: 'applied', original_invoice_id: 'i3', client_name: client.client_name, reason: 'Retur', issue_date: '2026-03-12', currency: 'RON', subtotal: 8.26, tax_amount: 1.73, total: 9.99 }],
      credit_note_lines: [{ id: 'nl', credit_note_id: 'n1', description: 'Retur', quantity: 1, unit_price: 8.26, tax_rate: 21, total: 8.26, sort_order: 0 }],
      purchase_invoices: [
        // A discount on the whole invoice: the lines say 120, the invoice 100.
        { id: 'b1', number: 'FZ/12', doc_type: 'invoice', source: 'efactura', status: 'approved', issue_date: '2026-03-15', currency: 'RON', subtotal: 100, vat_total: 21, total: 121, payable: 121, vat_breakdown: [{ category: 'S', rate: 21, base: 100, vat: 21 }], efactura_id: '900', ...supplier },
        { id: 'b2', number: '77', doc_type: 'invoice', source: 'manual', status: 'received', issue_date: '2026-03-16', currency: 'RON', subtotal: 5, vat_total: 0, total: 5, payable: 5, supplier_name: 'Ioana' },
        { id: 'b3', number: '78', doc_type: 'invoice', source: 'manual', status: 'rejected', issue_date: '2026-03-16', currency: 'RON', subtotal: 5, vat_total: 0, total: 5, payable: 5, ...supplier },
      ],
      purchase_lines: [{ id: 'bl', invoice_id: 'b1', description: 'Hârtie', quantity: 12, unit: 'top', unit_price: 10, vat_category: 'S', vat_rate: 21, net_amount: 120, sort_order: 0 }],
      purchase_payments: [
        { id: 'q1', invoice_id: 'b1', amount: 121, currency: 'RON', payment_date: '2026-03-20', payment_method: 'card' },
        { id: 'q2', invoice_id: 'b1', amount: 1, currency: 'RON', payment_date: '2026-03-20', payment_method: 'offset' },
      ],
      efactura_invoices: [{ id: 'e1', invoice_number: 'F-1', invoice_date: '2026-03-05', status: 'accepted', source_invoice_id: 'i1' }],
      efactura_files: [{ id: 'ef', invoice_id: 'e1', xml: '<Invoice/>' }],
      efactura_messages: [{ id: 'm1', anaf_id: '900', tip: 'FACTURA PRIMITA', archive: btoa('PK-arhiva') }],
      purchase_problems: [{ id: 'x1', efactura_id: '901', details: 'Factura 5 de la X', problem: 'fără cod' }],
      ...over,
    },
  } as Parameters<typeof testHost>[0]);
}
type T = ReturnType<typeof firm>;
const run = async (t: T, name: string, input: Row) => (await t.action(name, input, name === 'download' ? files : undefined)) as Row;
const code = (p: Promise<unknown>) => p.then(() => 'done', (e) => e.code);
const march = { year: 2026, month: 3 };
const kinds = (t: T) => t.rows('handover_notes').map((n) => `${n.note} ${n.document_number ?? n.partner}`).sort();

const FEB = '11111111-1111-4111-8111-111111111111';

describe('prepare', () => {
  it('counts the month and says what to look at; the same month is one hand-over', async () => {
    const t = firm();
    const a = await run(t, 'prepare', march);
    expect(nums(a)).toMatchObject({ period_start: '2026-03-01', period_end: '2026-03-31', issued_count: 3, received_count: 2, receipts_count: 2, payments_count: 1, notes_count: 7, file_name: 'contabil_18547290_2026-03.zip' });
    expect(kinds(t)).toEqual(['draft_invoice Client & Fiii SRL', 'no_document 77', 'no_tax_code 77', 'not_approved 77', 'not_in_efactura F-2', 'not_in_efactura S-1', 'unreadable Factura 5 de la X']);
    expect((await run(t, 'prepare', march)).id).toBe(a.id);
    expect(t.rows('handover_notes')).toHaveLength(7);
  });

  it('says what was recorded after its month was handed over, until that month is prepared again', async () => {
    const t = firm({
      accountant_handovers: [{ id: FEB, period_start: '2026-02-01', period_end: '2026-02-28', prepared_at: '2026-03-03T10:00:00Z' }],
      purchase_invoices: [{ id: 'late', number: 'L-1', doc_type: 'invoice', source: 'efactura', status: 'approved', issue_date: '2026-02-20', created_at: '2026-03-06T10:00:00Z', currency: 'RON', subtotal: 1, vat_total: 0, total: 1, payable: 1, ...supplier }],
    });
    await run(t, 'prepare', march);
    expect(kinds(t)).toContain('came_late L-1');
    await run(t, 'refresh', { id: FEB });
    await run(t, 'prepare', march);
    expect(kinds(t)).not.toContain('came_late L-1');
  });

  it('is refused without the firm, without its tax code, and before the month begins', async () => {
    expect(await code(run(firm({ company_profile: [] }), 'prepare', march))).toBe('company_missing');
    expect(await code(run(firm({ company_profile: [{ singleton: 'company', name: 'F' }] }), 'prepare', march))).toBe('tax_code_missing');
    expect(await code(run(firm(), 'prepare', { year: 2099, month: 1 }))).toBe('future_period');
  });
});

/** What a ZIP holds, read by its own list at the end. */
export async function unzip(z: Uint8Array): Promise<Map<string, Uint8Array>> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const out = new Map<string, Uint8Array>();
  let o = v.getUint32(z.length - 6, true);
  for (let i = v.getUint16(z.length - 12, true); i > 0; i--) {
    const name = v.getUint16(o + 28, true);
    const from = v.getUint32(o + 42, true);
    const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
    const data = z.slice(start, start + v.getUint32(o + 20, true));
    out.set(new TextDecoder().decode(z.subarray(o + 46, o + 46 + name)), v.getUint16(o + 10, true) ? new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : data);
    o += 46 + name;
  }
  return out;
}

describe('download', () => {
  it('packs the registers, the SAGA files and the e-Factura documents', async () => {
    const t = firm();
    const { id } = await run(t, 'prepare', march);
    await run(t, 'download', { id: id as string });
    const bytes = t.stored[0]?.bytes as Uint8Array;
    if (process.env.KEEP_ZIP) await Bun.write(process.env.KEEP_ZIP, bytes);
    const z = await unzip(bytes);
    const read = (n: string) => new TextDecoder().decode(z.get(n));
    expect([...z.keys()].sort()).toEqual([
      'citeste-ma.txt', 'efactura/emise/F-1.xml', 'efactura/primite/Furnizor-SA_FZ-12.zip', 'registre.xlsx',
      'saga/F_18547290_iesiri_31-03-2026.xml', 'saga/F_18547290_intrari_31-03-2026.xml', 'saga/I_31-03-2026.xml', 'saga/P_31-03-2026.xml',
    ]);
    expect(read('efactura/primite/Furnizor-SA_FZ-12.zip')).toBe('PK-arhiva');

    const values = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>(.*?)</${tag}>`, 'g'))].map((m) => m[1]);
    const out = read('saga/F_18547290_iesiri_31-03-2026.xml');
    expect(values(out, 'FacturaNumar')).toEqual(['F-1', 'F-2', 'S-1']);
    expect(values(out, 'ClientNume')[0]).toBe('Client &amp; Fiii SRL');
    expect(values(out, 'FacturaData')).toEqual(['05.03.2026', '31.03.2026', '12.03.2026']);
    // 5.73 in all, though each line's own VAT is 1.91.
    expect(values(out, 'TVA')).toEqual(['1.91', '1.91', '1.91', '0.00', '-1.73']);
    expect(values(out, 'Valoare')).toEqual(['9.09', '9.09', '9.09', '100.00', '-8.26']);
    expect(values(out, 'FacturaTaxareInversa')).toEqual(['Nu', 'Da', 'Nu']);
    expect(values(out, 'FacturaMoneda')).toEqual(['EUR']);
    const into = read('saga/F_18547290_intrari_31-03-2026.xml');
    expect(values(into, 'ClientCIF')).toEqual(['RO18547290', 'RO18547290']);
    // The discount of the whole invoice is a line, so the file says 100 and 21.
    expect(values(into, 'Valoare')).toEqual(['120.00', '-20.00', '5.00']);
    expect(values(into, 'TVA')).toEqual(['25.20', '-4.20', '0.00']);
    expect(values(read('saga/I_31-03-2026.xml'), 'Cont')).toEqual(['5121', '5311']);
    expect(values(read('saga/P_31-03-2026.xml'), 'Suma')).toEqual(['121.00']);

    const book = await unzip(z.get('registre.xlsx') as Uint8Array);
    const sheet = new TextDecoder().decode(book.get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('<c r="A2" s="3"><v>46086</v></c>');
    // 100 EUR at 5: 500 lei.
    expect(sheet).toContain('<c r="N3" s="2"><v>500</v></c>');
  });

  it('uses the accounts the firm chose', async () => {
    const t = firm({ handover_settings: [{ singleton: 'settings', bank_account: '5121.02', cash_account: '5311', card_account: '5125' }] });
    const { id } = await run(t, 'prepare', march);
    await run(t, 'download', { id: id as string });
    const z = await unzip(t.stored[0]?.bytes as Uint8Array);
    expect(new TextDecoder().decode(z.get('saga/I_31-03-2026.xml'))).toContain('<Cont>5121.02</Cont>');
  });
});
