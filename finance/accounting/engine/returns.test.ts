// The VAT return, over the SDK's test host. The amounts are worked out by hand
// from OPANAF 174/2026, annex 2. The XML of the first test was also passed
// through ANAF's validator (D300Validator J12.0.1, offline): no error, no warning.
import { describe, expect, it } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { nums } from '../../../testing/seed';
import { accountingActions } from './actions';
import { ADJUSTABLE, evidenceNumber, periodOf, returnRows } from './d300';
import { documentActions } from './documents';
import { default as jobs } from './jobs';
import { returnActions } from './returns';
import { corrections } from './vat';

type Row = Record<string, any>;
const at = (path: string) => new URL(path, import.meta.url);
const uid = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
const GOODS = uid(900);

function firm(rows: Record<string, Row[]>, profile: Row = {}) {
  const others = ['../../../masterdata/', '../../invoicing/', '../../purchases/'].map((dir) => ({ dir: at(dir) }));
  const t = testHost({
    dir: at('..'),
    actions: { ...accountingActions, ...documentActions, ...returnActions },
    jobs,
    with: others,
    rows: {
      fiscal_years: [{ year: 2026, start_date: '2026-01-01', end_date: '2026-12-31', status: 'open' }],
      company_profile: [
        { singleton: 'company', name: 'Firma Noastra & Fiii SRL', tax_id: '14399840', vat_payer: true, vat_on_collection: false, address: 'Str. Lungă 1', city: 'Brașov', county: 'BV', bank: 'Banca, SA', iban: 'RO49 AAAA 1B31 0075 9384 0000', phone: '0722 000 000', email: 'a@b.ro', ...profile },
      ],
      tax_details: [{ singleton: 'details', last_name: 'Pop', first_name: 'Ana', role: 'Administrator', caen: '4321', return_kind: 'monthly', pro_rata: 100 }],
      products: [{ id: GOODS, sku: 'CAM', name: 'Cameră', kind: 'product', unit: 'buc', sale_price: 100, currency: 'RON', tax_rate: 21, is_active: true }],
      ...rows,
    },
  } as TestHostOptions);
  return t;
}
const inv = (k: number, over: Row = {}): Row => ({
  id: uid(k), number: `F-${k}`, doc_type: 'invoice', status: 'sent', client_name: `Client ${k}`, issue_date: '2026-02-10', due_date: '2026-03-10',
  currency: 'RON', subtotal: 1000, tax_amount: 210, total: 1210, amount_paid: 0, vat_regime: 'standard', vat_breakdown: [{ rate: 21, base: 1000, vat: 210 }], ...over,
});
const free = (k: number, base: number, over: Row): Row => inv(k, { subtotal: base, tax_amount: 0, total: base, vat_breakdown: [{ rate: 21, base, vat: 0 }], ...over });
const bill = (k: number, over: Row = {}): Row => ({
  id: uid(k), number: `P-${k}`, doc_type: 'invoice', status: 'approved', source: 'manual', supplier_name: `Furnizor ${k}`, supplier_country: 'RO', issue_date: '2026-02-05',
  vat_on_collection: false, currency: 'RON', subtotal: 400, vat_total: 84, total: 484, prepaid: 0, payable: 484, amount_paid: 0, vat_breakdown: [{ category: 'S', rate: 21, base: 400, vat: 84 }], ...over,
});
const abroad = (k: number, base: number, over: Row): Row => bill(k, { subtotal: base, vat_total: 0, total: base, payable: base, vat_breakdown: [{ category: null, rate: 0, base, vat: 0 }], ...over });

const run = async (t: ReturnType<typeof firm>, name: string, input: Row = {}) => (await t.action(name, input, name === 'downloadD300' ? { files: { write: { name: 'd300', maxBytes: 9e6 } } } : undefined)) as Row;
/** The return's rows that hold something, as `{ '9': [base, vat] }`. */
const shown = (r: Row) => Object.fromEntries((r.rows as Row[]).filter((x) => x.base || x.vat).map((x) => [x.row, [x.base, x.vat]]));
const code = async (p: Promise<unknown>) => p.then(() => 'done', (e) => e.code);

describe('the rows of a return', () => {
  it('every kind of document, the sums, the file', async () => {
    const t = firm({
      invoices: [
        inv(1),
        inv(2, { subtotal: 300, tax_amount: 33, total: 333, vat_breakdown: [{ rate: 11, base: 300, vat: 33 }] }),
        inv(3, { issue_date: '2026-03-04', delivery_date: '2026-02-27' }), // delivered in the period, invoiced after it
        inv(4, { issue_date: '2026-03-01' }),
        inv(5, { status: 'cancelled' }),
        free(6, 500, { vat_regime: 'reverse_charge' }),
        free(7, 700, { vat_regime: 'exempt', client_country: 'DE', vat_exemption_reason: 'art. 294 alin. (2) lit. a) Cod fiscal' }),
        free(8, 80, { vat_regime: 'non_taxable', client_country: 'FR' }),
        free(9, 90, { vat_regime: 'exempt', vat_exemption_reason: 'art. 292 alin. (1) Cod fiscal' }),
        free(10, 110, { vat_regime: 'exempt', vat_exemption_reason: 'art. 294 alin. (1) lit. a) Cod fiscal' }),
        inv(11, { currency: 'EUR', exchange_rate: 5.1, subtotal: 100, tax_amount: 21, tax_amount_ron: 107.1, total: 121, vat_breakdown: [{ rate: 21, base: 100, vat: 21 }] }),
      ],
      credit_notes: [{ id: uid(20), number: 'NC-1', original_invoice_id: uid(1), client_name: 'Client 1', reason: 'x', issue_date: '2026-02-20', currency: 'RON', subtotal: 100, tax_amount: 21, total: 121, status: 'issued', applied_amount: 0 }],
      credit_note_lines: [{ id: uid(21), credit_note_id: uid(20), description: 'x', quantity: 1, unit_price: 100, tax_rate: 21, total: 121, sort_order: 0 }],
      purchase_invoices: [
        bill(30),
        bill(31, { subtotal: 100, vat_total: 11, total: 111, payable: 111, vat_breakdown: [{ category: 'S', rate: 11, base: 100, vat: 11 }] }),
        bill(32, { doc_type: 'credit_note', subtotal: -40, vat_total: -8.4, total: -48.4, payable: -48.4, vat_breakdown: [{ category: 'S', rate: 21, base: -40, vat: -8.4 }] }),
        bill(33, { subtotal: 200, vat_total: 0, total: 200, payable: 200, vat_breakdown: [{ category: 'AE', rate: 0, base: 200, vat: 0 }] }),
        bill(34, { subtotal: 60, vat_total: 0, total: 60, payable: 60, vat_breakdown: [{ category: 'O', rate: 0, base: 60, vat: 0 }] }),
        bill(35, { status: 'received' }),
        abroad(36, 1000, { supplier_country: 'DE', vat_breakdown: [{ category: 'K', rate: 0, base: 1000, vat: 0 }] }),
        abroad(37, 100, { supplier_country: 'IE' }),
        abroad(38, 50, { supplier_country: 'US' }),
      ],
    });
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(nums(r)).toMatchObject({ status: 'draft', kind: 'monthly' });
    const order = (r.rows as Row[]).map((x) => Number(x.row));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(shown(r)).toEqual({
      '1': [700, 0],
      '3': [80, 0],
      '3.1': [80, 0],
      '5': [1000, 210],
      '5.1': [1000, 210],
      '7': [150, 32],
      '7.1': [100, 21],
      '9': [2410, 506], // 1000 - 100 + 1000 + 510
      '10': [300, 33],
      '12': [200, 42],
      '12.1': [200, 42],
      '13': [500, 0],
      '14': [110, 0],
      '15': [90, 0],
      '19': [5540, 823],
      '20': [1000, 210],
      '20.1': [1000, 210],
      '22': [150, 32],
      '22.1': [100, 21],
      '24': [360, 76],
      '25': [100, 11],
      '26': [200, 42],
      '26.1': [200, 42],
      '29': [60, 0],
      '30': [1810, 371],
      '31': [0, 371],
      '35': [0, 371],
      '37': [0, 452],
      '40': [0, 452],
      '44': [0, 452],
    });
    expect(t.rows('tax_report_notes').map((x) => [x.note, x.document_number]).sort()).toEqual([
      ['goods_or_services', 'P-36'],
      ['goods_or_services', 'P-37'],
      ['goods_or_services', 'P-38'],
      ['not_in_books', 'P-38'],
      ['reverse_charge', 'P-33'],
    ]);
    const { rows } = await run(t, 'd300Documents', { id: r.id });
    expect((rows as Row[]).filter((x) => x.row.startsWith('9.')).map((x) => [x.document_number, x.base, x.vat])).toEqual([
      ['F-1', 1000, 210], ['F-11', 510, 107.1], ['NC-1', -100, -21], ['F-3', 1000, 210],
    ]);

    const { file } = await run(t, 'downloadD300', { id: r.id });
    expect(file).toBeString();
    const xml = String(t.rows('tax_reports')[0]!.xml_content);
    expect(xml).toContain('den="Firma Noastra &amp; Fiii SRL"');
    expect(xml).toContain('banca="Banca  SA"');
    expect(xml).toContain('cont="RO49AAAA1B31007593840000"');
    expect(xml).toContain('R41_2="452"');
    if (process.env.D300_OUT) writeFileSync(`${process.env.D300_OUT}/full.xml`, xml);
  });

  it('VAT on collection: due with the money, what waits is in rows A and B', async () => {
    const t = firm(
      {
        invoices: [inv(1, { vat_regime: 'vat_on_collection', issue_date: '2025-06-01' }), inv(2, { vat_regime: 'vat_on_collection' })],
        invoice_payments: [
          { id: uid(50), invoice_id: uid(1), amount: 605, currency: 'RON', payment_date: '2026-02-12', payment_method: 'transfer' },
          { id: uid(51), invoice_id: uid(2), amount: 121, currency: 'RON', payment_date: '2026-03-12', payment_method: 'transfer' },
        ],
        purchase_invoices: [bill(30), bill(31)],
        purchase_payments: [{ id: uid(60), invoice_id: uid(30), amount: 484, currency: 'RON', payment_date: '2026-02-20', payment_method: 'transfer' }],
      },
      { vat_on_collection: true },
    );
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(shown(r)).toMatchObject({ '9': [500, 105], '24': [400, 84], '44': [0, 21] });
    expect(r.waiting).toEqual({
      sales: { base: 150000, vat: 31500, recentBase: 100000, recentVat: 21000 },
      purchases: { base: 40000, vat: 8400, recentBase: 40000, recentVat: 8400 },
    });
    await run(t, 'downloadD300', { id: r.id });
    const xml = String(t.rows('tax_reports')[0]!.xml_content);
    expect(xml).toContain('valoare_a="1500"');
    expect(xml).toContain('tva_b1="84"');
    if (process.env.D300_OUT) writeFileSync(`${process.env.D300_OUT}/cash.xml`, xml);
  });
});

describe('a return after another', () => {
  it('what was filed stays; what changed since goes into the rows for corrections', async () => {
    const t = firm({ invoices: [inv(1, { issue_date: '2026-01-10' }), inv(2, { issue_date: '2026-01-11' })], purchase_invoices: [bill(30, { issue_date: '2026-01-05', subtotal: 9000, vat_total: 1890, total: 10890, payable: 10890, vat_breakdown: [{ category: 'S', rate: 21, base: 9000, vat: 1890 }] })] });
    const jan = await run(t, 'generateD300', { year: 2026, month: 1 });
    expect(nums(jan)).toMatchObject({ to_pay: 0, to_recover: 1470 });
    expect(await code(run(t, 'recordD300Filing', { id: jan.id }))).toBe('not_downloaded');
    await run(t, 'downloadD300', { id: jan.id });
    await run(t, 'recordD300Filing', { id: jan.id, anaf_ref: 'INTERNT-1' });
    for (const [name, input] of [['recalculateD300', {}], ['adjustD300', { row: '9', vat: 1, reason: 'x' }], ['deleteD300', {}]] as [string, Row][]) {
      expect(await code(run(t, name, { id: jan.id, ...input }))).toBe('return_filed');
    }
    expect(await code(run(t, 'generateD300', { year: 2026, month: 1 }))).toBe('already_filed');
    expect(await code(run(t, 'generateD300', { year: 2026, month: 3, kind: 'quarterly' }))).toBe('already_filed');

    // Nothing changed: February has only its own, and the negative sum carried on.
    const feb = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(shown(feb)).toEqual({ '41': [0, 1470], '43': [0, 1470], '45': [0, 1470] });
    // Cancelled, recorded late, and a purchase of January that came in February.
    t.rows('invoices')[1]!.status = 'cancelled';
    t.rows('invoices').push(inv(3, { issue_date: '2026-01-31' }));
    t.rows('purchase_invoices').push(bill(31, { issue_date: '2026-01-30' }), bill(32, { issue_date: '2026-01-30', subtotal: 100, vat_total: 0, total: 100, payable: 100, vat_breakdown: [{ category: 'AE', rate: 0, base: 100, vat: 0 }] }));
    const again = await run(t, 'recalculateD300', { id: feb.id });
    expect(again.id).toBe(feb.id);
    // 16: F-2 out, F-3 in, reverse charge in; 33 takes the reverse charge back.
    expect(shown(again)).toMatchObject({ '16': [100, 21], '33': [500, 105], '19': [100, 21], '35': [0, 105] });
    expect(t.rows('tax_report_notes').filter((x) => x.report_id === feb.id && x.note === 'late')).toHaveLength(4);
    await run(t, 'downloadD300', { id: feb.id });
    if (process.env.D300_OUT) writeFileSync(`${process.env.D300_OUT}/late.xml`, String(t.rows('tax_reports').find((x) => x.id === feb.id)!.xml_content));
    await run(t, 'recordD300Filing', { id: feb.id });
    await run(t, 'recordD300Answer', { id: feb.id, answer: 'accepted' });

    // Corrected once, not every month.
    const mar = await run(t, 'generateD300', { year: 2026, month: 3 });
    expect(shown(mar)['16']).toBeUndefined();
    expect(shown(mar)['33']).toBeUndefined();
    // A month nobody filed is said, and its documents are not taken for corrections.
    t.rows('invoices').push(inv(4, { issue_date: '2026-03-10' }));
    const apr = await run(t, 'generateD300', { year: 2026, month: 4 });
    expect(shown(apr)['16']).toBeUndefined();
    expect(t.rows('tax_report_notes').filter((x) => x.report_id === apr.id).map((x) => x.note)).toEqual(['previous_missing']);
  });

  it('a rejected return declared nothing; the period is prepared again', async () => {
    const t = firm({ invoices: [inv(1)] });
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    await run(t, 'downloadD300', { id: r.id });
    await run(t, 'recordD300Filing', { id: r.id });
    await run(t, 'recordD300Answer', { id: r.id, answer: 'rejected' });
    const again = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(again.id).not.toBe(r.id);
    expect(shown(again)['9']).toEqual([1000, 210]);
  });

  it('services from the Union are corrected in row 8, goods in row 6', () => {
    const p = (row: string, base: number, vat: number) => ({ key: 'k', date: '2026-01-02', number: '1', partner: 'x', row, base, vat });
    const rows = (now: Row[]) => corrections(now as never, []).map((x) => [x.of, x.row]);
    expect(rows([p('7', 100, 21), p('7.1', 100, 21)])).toEqual([['7', ''], ['7.1', '8']]);
    expect(rows([p('7', 100, 21)])).toEqual([['7', '7']]);
    expect(rows([p('5', 100, 21), p('5.1', 100, 21)])).toEqual([['5', '6'], ['5.1', '']]);
  });
});

describe('what a person decides', () => {
  it('a change by hand, the balances, the refund', async () => {
    const t = firm({ purchase_invoices: [bill(30, { subtotal: 50000, vat_total: 10500, total: 60500, payable: 60500, vat_breakdown: [{ category: 'S', rate: 21, base: 50000, vat: 10500 }] })] });
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    // Half of a car's VAT is not taken back: row 31.
    const less = await run(t, 'adjustD300', { id: r.id, row: '31', vat: -500, reason: 'Autoturism, art. 298' });
    expect(nums(less)).toMatchObject({ to_recover: 10000, deducted: 10000 });
    expect(await code(run(t, 'adjustD300', { id: r.id, row: '19', vat: 1, reason: 'x' }))).toBe('invalid_input');
    expect(await code(run(t, 'adjustD300', { id: r.id, row: '13', vat: 1, reason: 'x' }))).toBe('no_such_column');
    const back = await run(t, 'setD300Options', { id: r.id, refund: true, carried_vat: 100, phones: true });
    expect(nums(back)).toMatchObject({ refund: true, to_recover: 10100 });
    await run(t, 'downloadD300', { id: r.id });
    const xml = String(t.rows('tax_reports')[0]!.xml_content);
    expect(xml).toContain('solicit_ramb="D"');
    expect(xml).toContain('bifa_mob="D"');
    if (process.env.D300_OUT) writeFileSync(`${process.env.D300_OUT}/refund.xml`, xml);
    // The file is of what was computed: a change takes it away.
    const undone = await run(t, 'removeAdjustment', { id: t.rows('tax_report_adjustments')[0]!.id });
    expect(nums(undone)).toMatchObject({ to_recover: 10600, xml_content: null });
    expect(await code(run(t, 'setD300Options', { id: r.id, unpaid_vat: 0, carried_vat: 0, pro_rata: 10, refund: true }))).toBe('refund_too_small');
  });

  it('refuses what it cannot make', async () => {
    expect(await code(run(firm({}, { vat_payer: false }), 'generateD300', { year: 2026, month: 1 }))).toBe('not_vat_registered');
    expect(await code(run(firm({ company_profile: [] }), 'generateD300', { year: 2026, month: 1 }))).toBe('company_missing');
    const t = firm({ tax_details: [] });
    expect(await code(run(t, 'generateD300', { year: 2026, month: 1, kind: 'quarterly' }))).toBe('bad_period');
    const r = await run(t, 'generateD300', { year: 2026, month: 1 });
    expect(await code(run(t, 'downloadD300', { id: r.id }))).toBe('details_missing');
  });

  it('VAT taken back by half: whole in row 24, less in row 31, before the pro-rata, and with the money when it waits', async () => {
    for (const vat_on_collection of [false, true]) {
      const t = firm({ purchase_invoices: [bill(30), bill(31)], purchase_payments: [{ id: uid(60), invoice_id: uid(30), amount: 484, currency: 'RON', payment_date: '2026-02-20', payment_method: 'transfer' }] }, { vat_on_collection });
      await t.action('startPosting', { from: '2026-01-01' });
      await t.job('postDocuments');
      const fuel = t.rows('accounts').find((a) => a.code === '6022')!.id;
      const doc = t.rows('posted_documents').find((p) => p.key === `purchase_invoices:${uid(30)}`)!;
      await t.action('setPurchaseAccount', { id: doc.id, account_id: fuel, deduct: 'half' });
      await t.job('postDocuments');
      const r = await run(t, 'generateD300', { year: 2026, month: 2 });
      const [base, vat] = vat_on_collection ? [400, 84] : [800, 168];
      expect(shown(r)).toMatchObject({ '24': [base, vat], '30': [base, vat], '31': [0, vat - 42], '35': [0, vat - 42] });
      expect(Number(r.books_deductible)).toBe(vat - 42);
      expect(t.rows('tax_report_notes').map((x) => x.note)).not.toContain('books_differ');
      expect(shown(await run(t, 'setD300Options', { id: r.id, pro_rata: 50 }))).toMatchObject({ '31': [0, (vat - 42) / 2] });
    }
  });

  it('a reverse charge at 11% is in its own row, and an EU purchase owes VAT at 11%', async () => {
    const t = firm({
      purchase_invoices: [
        bill(33, { subtotal: 200, vat_total: 0, total: 200, payable: 200, vat_breakdown: [{ category: 'AE', rate: 0, base: 200, vat: 0 }] }),
        abroad(36, 1000, { supplier_country: 'DE', vat_breakdown: [{ category: 'K', rate: 0, base: 1000, vat: 0 }] }),
      ],
    });
    await t.action('startPosting', { from: '2026-01-01' });
    await t.job('postDocuments');
    const goods = t.rows('accounts').find((a) => a.code === '371')!.id;
    for (const k of [33, 36]) {
      const doc = t.rows('posted_documents').find((p) => p.key === `purchase_invoices:${uid(k)}`)!;
      await t.action('setPurchaseAccount', { id: doc.id, account_id: goods, reduced: true });
    }
    await t.job('postDocuments');
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(shown(r)).toMatchObject({ '5': [1000, 110], '5.1': [1000, 110], '12': [200, 22], '12.2': [200, 22], '20': [1000, 110], '26': [200, 22], '26.2': [200, 22] });
    expect(shown(r)['12.1']).toBeUndefined();
    expect(t.rows('tax_report_notes').map((x) => x.note)).not.toContain('books_differ');
  });

  it('VAT booked by hand is in the row it names: the till, a customs declaration, and one taken back', async () => {
    const t = firm({});
    await t.action('startPosting', { from: '2026-01-01' });
    const id = Object.fromEntries(t.rows('accounts').map((a) => [a.code, a.id]));
    const book = async (date: string, lines: Row[]) => {
      const e = (await t.action('createEntry', { date, description: 'x', reference: 'N', lines })) as Row;
      await t.action('postEntry', { id: e.id });
      return e.id;
    };
    await book('2026-02-03', [
      { account_id: id['5311'], debit: 232 }, { account_id: id['707'], credit: 200 },
      { account_id: id['4427'], credit: 21, vat_kind: 'sold_21' }, { account_id: id['4427'], credit: 11, vat_kind: 'sold_11' },
    ]);
    const customs = await book('2026-02-04', [{ account_id: id['4426'], debit: 2100, vat_kind: 'import_21', vat_base: 10001 }, { account_id: id['5121'], credit: 2100 }]);
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(shown(r)).toMatchObject({ '9': [100, 21], '10': [100, 11], '24': [10001, 2100] });
    expect(t.rows('tax_report_notes').map((x) => x.note)).not.toContain('books_differ');
    await t.action('voidEntry', { id: customs });
    const back = t.rows('journal_entries').find((e) => String(e.reference).startsWith('VOID-'))!;
    const [year, month] = String(back.date).split('-').map(Number);
    expect(shown(await run(t, 'generateD300', { year, month }))['24']).toEqual([-10001, -2100]);
  });

  it('is compared with the books, without the entry that closes the VAT accounts', async () => {
    const t = firm({ invoices: [inv(1)], purchase_invoices: [bill(30)] });
    await t.action('startPosting', { from: '2026-01-01' });
    await t.job('postDocuments');
    const r = await run(t, 'generateD300', { year: 2026, month: 2 });
    expect(nums(r)).toMatchObject({ books_collected: 210, books_deductible: 84 });
    expect(t.rows('tax_report_notes').map((x) => x.note)).not.toContain('books_differ');
    const id = Object.fromEntries(t.rows('accounts').map((a) => [a.code, a.id]));
    const due = uid(70);
    t.rows('accounts').push({ id: due, code: '4423', name: 'TVA de plată', type: 'liability', is_active: true });
    const book = async (lines: Row[]) => {
      const e = await t.action('createEntry', { date: '2026-02-28', description: 'x', lines });
      await t.action('postEntry', { id: (e as Row).id });
    };
    await book([{ account_id: id['4427'], debit: 210 }, { account_id: id['4426'], credit: 84 }, { account_id: due, credit: 126 }]);
    expect(nums(await run(t, 'recalculateD300', { id: r.id }))).toMatchObject({ books_collected: 210, books_deductible: 84 });
    await book([{ account_id: id['5311'], debit: 21 }, { account_id: id['4427'], credit: 21 }]);
    await run(t, 'recalculateD300', { id: r.id });
    expect(t.rows('tax_report_notes').map((x) => [x.note, x.amount])).toContainEqual(['books_differ', 21]);
  });
});

it('the manifest offers every row that can be changed', async () => {
  const manifest = await Bun.file(at('../manifest.json')).json();
  const adjust = manifest.actions.find((a: Row) => a.name === 'adjustD300');
  expect([...adjust.input.properties.row.enum].sort()).toEqual([...ADJUSTABLE].sort());
});

it('periods and the payment number', () => {
  expect(periodOf('T', 2026, 3)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
  expect(periodOf('T', 2026, 5)).toEqual({ from: '2026-04-01', to: '2026-05-31' });
  expect(periodOf('T', 2026, 4)).toBeNull();
  expect(periodOf('S', 2026, 6)).toEqual({ from: '2026-01-01', to: '2026-06-30' });
  expect(periodOf('A', 2026, 12)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  // The form's own example, and a December that is due the next year.
  expect(evidenceNumber('L', 2011, 1)).toBe('10301010111250211000020');
  expect(evidenceNumber('L', 2026, 12)).toStartWith('10301011226250127');
  const zero = returnRows({ parts: [], adjustments: [], proRata: 100, unpaid: 0, carried: 0 });
  expect(Object.values(zero).every((a) => a.base === 0 && a.vat === 0)).toBe(true);
});
