// Invoices into the books, over the SDK's test host: the manifests and
// collections of accounting, invoicing, purchases and masterdata decide what
// is reached. The amounts are worked out by hand from the Romanian rules.
import { describe, expect, it } from 'bun:test';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { accountingActions } from './actions';
import { documentActions } from './documents';
import { purchaseEntries, saleEntries, toCents } from './entries';
import jobs from './jobs';

type Row = Record<string, any>;
const at = (path: string) => new URL(path, import.meta.url);
const YEAR = { year: 2026, start_date: '2026-01-01', end_date: '2026-12-31', status: 'open' };

/** Accounting beside the three extensions it reads, over the same records. */
function firm(profile: Row | null, rows: Record<string, Row[]>) {
  const others = ['../../../masterdata/', '../../invoicing/', '../../purchases/', '../../../operations/inventory/', '../../../operations/pos/', '../../expenses/', '../../../hr/payroll/'].map((dir) => ({ dir: at(dir) }));
  const all: Record<string, Row[]> = {
    fiscal_years: [YEAR],
    company_profile: profile ? [{ singleton: 'company', name: 'Firma Noastra SRL', vat_payer: true, vat_on_collection: false, ...profile }] : [],
    partners: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Furnizor SRL', country: 'RO', vat_payer: true, tax_id: '14399840', is_supplier: true }],
    products: [{ id: 'bbbbbbbb-0000-4000-8000-000000000001', sku: 'CAM', name: 'Cameră', kind: 'product', sale_price: 100, currency: 'RON', tax_rate: 21, is_active: true }],
    ...rows,
  };
  return testHost({ dir: at('..'), actions: { ...accountingActions, ...documentActions }, jobs, with: others, rows: all } as TestHostOptions);
}

const SUPPLIER = 'aaaaaaaa-0000-4000-8000-000000000001';
const doc = (over: Row = {}): Row => ({
  id: 'i1', number: 'FCT-1', doc_type: 'invoice', status: 'sent', client_name: 'Client SRL', issue_date: '2026-03-10',
  currency: 'RON', subtotal: 100, tax_amount: 21, total: 121, vat_regime: 'standard', ...over,
});
const bill = (over: Row = {}): Row => ({
  id: 'p1', number: 'F 7', doc_type: 'invoice', status: 'approved', supplier_id: SUPPLIER, supplier_name: 'Furnizor SRL', supplier_country: 'RO',
  issue_date: '2026-03-10', currency: 'RON', subtotal: 100, vat_total: 21, total: 121, prepaid: 0, payable: 121,
  vat_breakdown: [{ category: 'S', rate: 21, base: 100, vat: 21 }], ...over,
});
const pay = (amount: number, over: Row = {}): Row => ({ id: `m${amount}`, amount, payment_date: '2026-04-02', payment_method: 'transfer', ...over });
const none = () => null;
/** An entry as `{ purpose: lei }`, a debit positive; every one of them balances. */
const lines = (e?: { lines: { to: string; amount: number }[] }) => {
  expect(e?.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
  return Object.fromEntries((e?.lines ?? []).map((l) => [l.to, l.amount / 100]));
};
const sale = (over: Row, more: { payments?: Row[]; notes?: Row[]; lines?: { base: number; goods: boolean }[] } = {}, rate: (c: string, d: string) => number | null = none) =>
  saleEntries({ invoice: doc(over), lines: [{ base: 100, goods: false }], notes: [], payments: [], ...more }, rate);

describe('what a sale posts', () => {
  it('an invoice with VAT, goods apart from services, then its receipt', () => {
    const [e, r] = sale({}, { payments: [pay(121)], lines: [{ base: 70, goods: true }, { base: 30, goods: false }] });
    expect(lines(e)).toEqual({ customers: 121, sales_goods: -70, sales_services: -30, vat_collected: -21 });
    expect(e).toMatchObject({ key: 'invoices:i1', date: '2026-03-10', description: 'Factura FCT-1, Client SRL' });
    expect(lines(r)).toEqual({ bank: 121, customers: -121 });
  });

  it('a firm not registered, an exemption and a reverse charge carry no VAT', () => {
    for (const vat_regime of ['not_registered', 'exempt', 'non_taxable', 'reverse_charge']) {
      expect(lines(sale({ vat_regime, tax_amount: 0, total: 100 })[0])).toEqual({ customers: 100, sales_services: -100 });
    }
  });

  it('VAT on collection falls due with the money, to the last cent', () => {
    const [e, a, b, c] = sale(
      { vat_regime: 'vat_on_collection' },
      { payments: [pay(40, { payment_method: 'cash' }), pay(41, { payment_date: '2026-04-03' }), pay(40.001, { id: 'z', payment_date: '2026-04-04' })] },
    );
    expect(lines(e)).toEqual({ customers: 121, sales_services: -100, vat_pending: -21 });
    expect(lines(a)).toEqual({ cash: 40, customers: -40, vat_pending: 6.94, vat_collected: -6.94 });
    expect(toCents(lines(a).vat_pending! + lines(b).vat_pending! + lines(c).vat_pending!)).toBe(2100);
  });

  it('a credit note takes its VAT first from what is not due yet, then from what was', () => {
    const note = (over: Row) => ({ id: 'n1', number: 'NC-1', client_name: 'Client SRL', currency: 'RON', total: 60.5, tax_amount: 10.5, issue_date: '2026-05-01', ...over });
    const cash = { vat_regime: 'vat_on_collection' };
    const [, half] = sale(cash, { notes: [note({})] });
    expect(lines(half)).toEqual({ sales_services: 50, vat_pending: 10.5, customers: -60.5 });
    // 100 of 121 received: 17.36 of the VAT is due, 3.64 still waits.
    const [, , mixed] = sale(cash, { notes: [note({})], payments: [pay(100)] });
    expect(lines(mixed)).toEqual({ sales_services: 50, vat_pending: 3.64, vat_collected: 6.86, customers: -60.5 });
    // The rest paid after the note brings all of what waits.
    const [, , rest] = sale(cash, { notes: [note({})], payments: [pay(60.5, { payment_date: '2026-06-01' })] });
    expect(lines(rest)).toEqual({ bank: 60.5, customers: -60.5, vat_pending: 10.5, vat_collected: -10.5 });
    // Applied to its own invoice it moves nothing more; to another one, that one's VAT falls due.
    expect(sale(cash, { notes: [note({})], payments: [pay(60.5, { payment_method: 'credit_note', credit_note_id: 'n1' })] })).toHaveLength(2);
    const [, other] = sale(cash, { payments: [pay(60.5, { payment_method: 'credit_note', credit_note_id: 'n9' })] });
    expect(lines(other)).toEqual({ vat_pending: 10.5, vat_collected: -10.5 });
  });

  it('an advance invoice waits in 419 with its VAT collected, and the final one takes it out', () => {
    const line = (base: number, goods: boolean, advance = false) => ({ base, goods, advance });
    const [advance] = sale({ subtotal: 30, tax_amount: 6.3, total: 36.3 }, { lines: [line(30, false, true)] });
    expect(lines(advance)).toEqual({ customers: 36.3, advances: -30, vat_collected: -6.3 });
    const [final] = sale({ subtotal: 70, tax_amount: 14.7, total: 84.7 }, { lines: [line(60, true), line(40, false), line(-30, false, true)] });
    expect(lines(final)).toEqual({ customers: 84.7, sales_goods: -60, sales_services: -40, advances: 30, vat_collected: -14.7 });
    // All of it was paid in advance: the income is still booked.
    const [nothing] = sale({ subtotal: 0, tax_amount: 0, total: 0 }, { lines: [line(100, true), line(-100, false, true)] });
    expect(lines(nothing)).toEqual({ sales_goods: -100, advances: 100 });
    // Its credit note gives the advance back.
    const [, note] = sale({ subtotal: 30, tax_amount: 6.3, total: 36.3 }, { lines: [line(30, false, true)], notes: [{ id: 'n1', number: 'NC-1', currency: 'RON', total: 36.3, tax_amount: 6.3, issue_date: '2026-04-01' }] });
    expect(lines(note)).toEqual({ advances: 30, vat_collected: 6.3, customers: -36.3 });
  });

  it('an invoice on several accounts: assets go to 404 with the VAT that is not taken back in their cost', () => {
    const invoice = bill({ subtotal: 1000, vat_total: 210, total: 1210, payable: 1210, vat_on_collection: true, vat_breakdown: [{ category: 'S', rate: 21, base: 1000, vat: 210 }] });
    const bought = [
      { account: 'car', code: '2133', base: 80000, rate: 21, deduct: 'half' as const },
      { account: 'fuel', code: '6022', base: 20000, rate: 21, deduct: 'none' as const },
    ];
    const [e, half] = purchaseEntries({ invoice, payments: [pay(605)], bought }, 'normal', none);
    expect(e?.lines.map((l) => [l.to, l.account, l.amount / 100])).toEqual([
      ['purchases', 'car', 800], ['purchases', 'car', 84], ['purchases', 'fuel', 200], ['vat_not_deducted', undefined, 42], ['vat_pending', undefined, 84], ['asset_suppliers', undefined, -1210],
    ]);
    expect(lines(half)).toEqual({ asset_suppliers: 605, bank: -605, vat_pending: -42, vat_deductible: 42 });
    // Owed by the buyer: all of it is collected, half of it is taken back.
    const reversed = bill({ vat_total: 0, total: 100, payable: 100, vat_breakdown: [{ category: 'AE', rate: 0, base: 100, vat: 0 }] });
    const [r] = purchaseEntries({ invoice: reversed, payments: [], bought: [{ base: 1, rate: 0, deduct: 'half' }] }, 'normal', none);
    expect(lines(r)).toEqual({ purchases: 100, vat_not_deducted: 10.5, vat_deductible: 10.5, vat_collected: -21, suppliers: -100 });
    // At 11% for what the person marked, beside the rest at 21%.
    const [m] = purchaseEntries({ invoice: reversed, payments: [], bought: [{ base: 60, rate: 0, deduct: 'full' }, { base: 40, rate: 0, deduct: 'half', reduced: true }] }, 'normal', none);
    expect(lines(m)).toEqual({ purchases: 100, vat_not_deducted: 2.2, vat_deductible: 14.8, vat_collected: -17, suppliers: -100 });
    // A firm that is not registered takes nothing back: each part costs its VAT too.
    const [n] = purchaseEntries({ invoice, payments: [], bought }, 'none', none);
    expect(n?.lines.map((l) => [l.account, l.amount / 100])).toEqual([['car', 968], ['fuel', 242], [undefined, -1210]]);
  });

  it('what is owed in another currency is revalued at each month end, and a payment settles against the last', () => {
    const rates: Record<string, number> = { '2026-03-31': 5.1, '2026-04-30': 4.9, '2026-05-10': 5.2 };
    const at = (_: string, d: string) => rates[d] ?? null;
    const invoice = doc({ currency: 'EUR', exchange_rate: 5, vat_regime: 'exempt', tax_amount: 0, total: 100 });
    const months = { from: '2026-01-01', until: '2026-05-31' };
    const goods = [{ base: 100, goods: false }];
    const [, march, april, paid, ...more] = saleEntries({ invoice, lines: goods, notes: [], payments: [pay(100, { payment_date: '2026-05-10' })] }, at, months);
    expect(march).toMatchObject({ key: 'revaluation:invoices:i1:2026-03-31', date: '2026-03-31', total: 10000, currency: 'EUR', rate: 5.1 });
    expect(lines(march)).toEqual({ customers: 10, rate_gain: -10 });
    expect(lines(april)).toEqual({ customers: -20, rate_loss: 20 });
    expect(lines(paid)).toEqual({ bank_currency: 520, customers: -490, rate_gain: -30 });
    expect(more).toEqual([]);

    // A supplier is owed more lei: a loss.
    const [, owed] = purchaseEntries({ invoice: bill({ currency: 'EUR', exchange_rate: 5 }), payments: [] }, 'none', at, { ...months, until: '2026-03-31' });
    expect(lines(owed)).toEqual({ suppliers: -12.1, rate_loss: 12.1 });

    // A credit note is booked at the invoice's rate; the month end takes back what revaluing had added.
    const note = { id: 'n1', number: 'NC-1', currency: 'EUR', total: 100, tax_amount: 0, issue_date: '2026-04-05' };
    const [, , , after] = saleEntries({ invoice, lines: goods, notes: [note], payments: [] }, at, { ...months, until: '2026-04-30' });
    expect(lines(after)).toEqual({ customers: -10, rate_loss: 10 });
  });

  it('an invoice older than the start is revalued from the opening balance, whose rate it needs', () => {
    const invoice = doc({ currency: 'EUR', exchange_rate: 5, vat_regime: 'exempt', tax_amount: 0, total: 100, issue_date: '2025-10-10' });
    const run = (rates: Record<string, number>) =>
      saleEntries({ invoice, lines: [], notes: [], payments: [] }, (_, d) => rates[d] ?? null, { from: '2026-01-01', until: '2026-01-31' }).slice(1);
    const [opening, january] = run({ '2025-12-31': 5.1, '2026-01-31': 5.15 });
    expect([opening?.date, january?.date]).toEqual(['2025-12-31', '2026-01-31']);
    expect(lines(january)).toEqual({ customers: 5, rate_gain: -5 });
    expect(run({ '2026-01-31': 5.15 }).at(-1)?.problem).toContain('2025-12-31');
  });

  it('money past the balance stays with the client, not in the exchange differences', () => {
    const note = { id: 'n1', number: 'NC-1', currency: 'RON', total: 121, tax_amount: 21, issue_date: '2026-03-11' };
    expect(lines(sale({}, { notes: [note], payments: [pay(121)] })[2])).toEqual({ bank: 121, customers: -121 });
  });

  it('a reversal is the invoice with the sign changed', () => {
    expect(lines(sale({ subtotal: -100, tax_amount: -21, total: -121 })[0])).toEqual({ customers: -121, sales_services: 100, vat_collected: 21 });
  });

  it('a cancelled invoice asks for nothing, but keeps the money received; a proforma takes advances', () => {
    expect(sale({ status: 'cancelled' })).toEqual([]);
    expect(lines(sale({ status: 'cancelled' }, { payments: [pay(20)] })[0])).toEqual({ bank: 20, customers: -20 });
    const [advance] = sale({ doc_type: 'proforma' }, { payments: [pay(121)] });
    expect(lines(advance)).toEqual({ bank: 121, advances: -121 });
    expect(advance?.check).toBe('advance');
  });

  it('in euro: the invoice at its rate, the receipt at the day’s, the difference apart', () => {
    const eur = { currency: 'EUR', exchange_rate: 5, tax_amount_ron: 105 };
    const [e, r] = sale(eur, { payments: [pay(121)] }, () => 5.1);
    expect(lines(e)).toEqual({ customers: 605, sales_services: -500, vat_collected: -105 });
    expect(lines(r)).toEqual({ bank_currency: 617.1, customers: -605, rate_gain: -12.1 });
    expect(lines(sale(eur, { payments: [pay(121)] }, () => 4.9)[1])).toEqual({ bank_currency: 592.9, customers: -605, rate_loss: 12.1 });
    expect(sale(eur, { payments: [pay(121)] })[1]?.problem).toContain('2026-04-02');
  });
});

describe('what a purchase posts', () => {
  const buy = (over: Row, firm: 'none' | 'normal' | 'cash' = 'normal', payments: Row[] = [], rate: (c: string, d: string) => number | null = none) =>
    purchaseEntries({ invoice: bill(over), payments }, firm, rate);

  it('VAT is taken back by a firm registered for it, and part of the cost for one that is not', () => {
    expect(lines(buy({})[0])).toEqual({ purchases: 100, vat_deductible: 21, suppliers: -121 });
    expect(lines(buy({}, 'none')[0])).toEqual({ purchases: 121, suppliers: -121 });
  });

  it('VAT on collection, the supplier’s or the firm’s own, is deducted when it is paid', () => {
    for (const [over, firm] of [[{ vat_on_collection: true }, 'normal'], [{}, 'cash']] as const) {
      const [e, a, b] = buy(over, firm, [pay(60.5), pay(60.5, { id: 'b', payment_date: '2026-05-01' })]);
      expect(lines(e)).toEqual({ purchases: 100, vat_pending: 21, suppliers: -121 });
      expect(lines(a)).toEqual({ bank: -60.5, suppliers: 60.5, vat_pending: -10.5, vat_deductible: 10.5 });
      expect(lines(b)).toEqual(lines(a));
    }
    expect(lines(buy({ vat_on_collection: true }, 'none', [pay(121)])[1])).toEqual({ bank: -121, suppliers: 121 });
  });

  it('a credit note, kept negative, is the invoice with the sign changed', () => {
    const back = { doc_type: 'credit_note', subtotal: -100, vat_total: -21, total: -121, payable: -121, vat_on_collection: true };
    const [e, r] = buy(back, 'normal', [pay(-121, { payment_method: 'offset' })]);
    expect(lines(e)).toEqual({ purchases: -100, vat_pending: -21, suppliers: 121 });
    expect(lines(r)).toEqual({ clearing: 121, suppliers: -121, vat_pending: 21, vat_deductible: -21 });
  });

  it('a reverse charge is owed and taken back at once, and shown to a person', () => {
    const ae = { vat_total: 0, total: 100, payable: 100, vat_breakdown: [{ category: 'AE', rate: 0, base: 100, vat: 0 }] };
    const [e] = buy(ae);
    expect(e?.lines.map((l) => [l.to, l.amount])).toEqual([['purchases', 10000], ['vat_deductible', 2100], ['vat_collected', -2100], ['suppliers', -10000]]);
    expect(e?.check).toBe('reverse_charge');
    expect(buy({ ...ae, supplier_country: 'DE', vat_breakdown: [] })[0]?.check).toBe('reverse_charge');
    for (const [over, firm] of [[ae, 'none'], [{ ...ae, supplier_country: 'US', vat_breakdown: [] }, 'normal']] as const) {
      expect(lines(buy(over, firm)[0])).toEqual({ purchases: 100, suppliers: -100 });
      expect(buy(over, firm)[0]?.check).toBe('foreign_vat');
    }
    // German VAT is not deducted in Romania.
    expect(lines(buy({ supplier_country: 'DE' })[0])).toEqual({ purchases: 121, suppliers: -121 });
  });

  it('the supplier’s rounding is posted, so that paying closes its account', () => {
    expect(lines(buy({ total: 121.03, vat_total: 21.03, payable: 121 })[0])).toEqual({ purchases: 100, vat_deductible: 21.03, rounding_gain: -0.03, suppliers: -121 });
    expect(buy({ prepaid: 21, payable: 100 })[0]?.check).toBe('amounts');
  });

  it('in euro: the rate of the invoice, of its VAT in lei, or of its day', () => {
    const eur = { currency: 'EUR', vat_total_ron: 105 };
    const [e, p] = buy(eur, 'normal', [pay(121)], () => 5.1);
    expect(lines(e)).toEqual({ purchases: 500, vat_deductible: 105, suppliers: -605 });
    expect(lines(p)).toEqual({ bank_currency: -617.1, suppliers: 605, rate_loss: 12.1 });
    expect(lines(buy({ currency: 'EUR' }, 'normal', [], () => 5)[0])).toEqual({ purchases: 500, vat_deductible: 105, suppliers: -605 });
    expect(buy({ currency: 'EUR' })[0]?.problem).toContain('EUR');
  });
});

describe('the job', () => {
  const stamp = { created_at: '2026-03-10T08:00:00.000Z', updated_at: '2026-03-10T08:00:00.000Z' };
  const I = '11111111-0000-4000-8000-000000000001';
  const P = '22222222-0000-4000-8000-000000000001';
  async function world(profile: Row | null = {}, rows: Record<string, Row[]> = {}, from = '2026-01-01') {
    const books = firm(profile, rows);
    await books.action('startPosting', { from });
    await books.runQueued();
    const code = new Map(books.rows('accounts').map((a) => [a.id, a.code as string]));
    /** What the books hold, by account code: every posted and voided entry. */
    const ledger = () => {
      const t: Record<string, number> = {};
      const booked = new Set(books.rows('journal_entries').filter((e) => e.status !== 'draft').map((e) => e.id));
      for (const l of books.rows('journal_lines')) {
        const c = code.get(l.account_id) ?? String(l.account_id);
        if (booked.has(l.entry_id)) t[c] = (t[c] ?? 0) + toCents(l.debit) - toCents(l.credit);
      }
      return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== 0).map(([k, v]) => [k, v / 100]));
    };
    const document = (key: string) => books.rows('posted_documents').find((d) => d.key === key) as Row;
    let tick = 0;
    /** As the engine stamps a change. */
    const touch = (c: string, id: string, data: Row) => {
      tick++;
      Object.assign(books.rows(c).find((r) => r.id === id) as Row, data, { updated_at: new Date(Date.now() + tick * 1000).toISOString() });
    };
    return { books, ledger, document, touch, run: () => books.job('postDocuments'), code };
  }
  const invoice = (over: Row = {}) => ({ ...doc({ id: I, amount_paid: 0, ...over }), ...stamp });
  const purchase = (over: Row = {}) => ({ ...bill({ id: P, amount_paid: 0, source: 'manual', ...over }), ...stamp });
  /** A record made after the last run. */
  const fresh = () => ({ created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  const line = { invoice_id: I, description: 'Montaj', quantity: 1, unit_price: 100, tax_rate: 21, total: 121, sort_order: 0 };

  it('the start adds the accounts that are missing, keeps those there, and posts', async () => {
    const w = await world({}, { invoices: [invoice()], invoice_lines: [line], accounts: [{ id: 'cccccccc-0000-4000-8000-000000000001', code: '4111', name: 'Clienții mei', type: 'asset', is_active: true }] });
    expect(w.books.rows('accounts').filter((a) => a.code === '4111')).toHaveLength(1);
    expect(w.ledger()).toEqual({ 4111: 121, 704: -100, 4427: -21 });
    expect(w.document(`invoices:${I}`)).toMatchObject({ status: 'posted', kind: 'sale', to_check: null });
    await w.books.action('startPosting', { from: '2026-01-01' });
    expect(new Set(w.books.rows('accounts').map((a) => a.code)).size).toBe(w.books.rows('accounts').length);
  });

  it('run again it posts nothing twice', async () => {
    const w = await world({}, { invoices: [invoice()], invoice_lines: [line], purchase_invoices: [purchase()] });
    const n = w.books.rows('journal_entries').length;
    expect(n).toBe(2);
    await w.run();
    w.touch('invoices', I, { notes: 'x' });
    await w.run();
    expect(w.books.rows('journal_entries')).toHaveLength(n);
  });

  it('before the start nothing is posted, but money received after it is', async () => {
    const w = await world({}, { invoices: [invoice({ amount_paid: 121, status: 'paid', paid_at: '2026-04-02T10:00:00.000Z' })], invoice_lines: [line], invoice_payments: [{ ...pay(121), id: 'dddddddd-0000-4000-8000-000000000001', invoice_id: I, currency: 'RON' }] }, '2026-04-01');
    expect(w.ledger()).toEqual({ 5121: 121, 4111: -121 });
    expect(w.document(`invoices:${I}`).status).toBe('not_posted');
  });

  it('a cancelled invoice and a changed one are taken back', async () => {
    const w = await world({}, { invoices: [invoice()], invoice_lines: [line] });
    w.touch('invoices', I, { subtotal: 200, tax_amount: 42, total: 242 });
    await w.run();
    expect(w.ledger()).toEqual({ 4111: 242, 704: -200, 4427: -42 });
    w.touch('invoices', I, { status: 'cancelled' });
    await w.run();
    expect(w.ledger()).toEqual({});
    expect(w.document(`invoices:${I}`)).toMatchObject({ status: 'not_posted', entry_id: null });
  });

  it('a deleted payment and an approval withdrawn are taken back, and approved again posted again', async () => {
    const paid = { ...pay(121), id: 'dddddddd-0000-4000-8000-000000000002', invoice_id: P, currency: 'RON' };
    const w = await world({}, { purchase_invoices: [purchase({ status: 'paid', amount_paid: 121 })], purchase_payments: [paid] });
    expect(w.ledger()).toEqual({ 628: 100, 4426: 21, 5121: -121 });
    w.books.rows('purchase_payments').length = 0;
    w.touch('purchase_invoices', P, { status: 'approved', amount_paid: 0 });
    await w.run();
    expect(w.ledger()).toEqual({ 628: 100, 4426: 21, 401: -121 });
    w.touch('purchase_invoices', P, { status: 'received' });
    await w.run();
    w.touch('purchase_invoices', P, { status: 'approved' });
    await w.run();
    expect(w.ledger()).toEqual({ 628: 100, 4426: 21, 401: -121 });
  });

  it('a deleted invoice is taken back with its payment by the next day; its credit note stays, by itself', async () => {
    const N = '33333333-0000-4000-8000-000000000003';
    const note = { id: N, number: 'NC-1', client_name: 'Client SRL', reason: 'x', status: 'issued', currency: 'RON', subtotal: 50, tax_amount: 10.5, total: 60.5, issue_date: '2026-05-01', applied_amount: 0, original_invoice_id: I, ...stamp };
    const paid = { ...pay(121), id: 'dddddddd-0000-4000-8000-000000000003', invoice_id: I, currency: 'RON' };
    const w = await world({}, { invoices: [invoice({ status: 'paid', amount_paid: 121 })], invoice_lines: [line], invoice_payments: [paid], credit_notes: [note], purchase_invoices: [purchase()] });
    const before = w.books.rows('journal_entries').length;
    for (const c of ['invoices', 'invoice_lines', 'invoice_payments']) w.books.rows(c).length = 0;
    // As the database leaves it.
    w.books.rows('credit_notes')[0]!.original_invoice_id = null;
    const tomorrow = () => Object.assign(w.books.rows('posting_settings')[0] as Row, { checked_on: '2026-01-01' });
    tomorrow();
    await w.run();
    expect(w.ledger()).toEqual({ 628: 100, 4426: 21, 401: -121, 704: 50, 4427: 10.5, 4111: -60.5 });
    expect(w.document(`invoices:${I}`)).toMatchObject({ status: 'not_posted', entry_id: null });
    expect(w.document(`credit_notes:${N}`)).toMatchObject({ root: `credit_notes:${N}`, status: 'posted' });
    // Three taken back, and the note again: once.
    const after = w.books.rows('journal_entries').length;
    expect(after).toBe(before + 4);
    tomorrow();
    await w.run();
    expect(w.books.rows('journal_entries')).toHaveLength(after);
  });

  it('a credit note deleted from its invoice is taken back', async () => {
    const note = { id: '33333333-0000-4000-8000-000000000004', number: 'NC-1', client_name: 'Client SRL', reason: 'x', status: 'issued', currency: 'RON', subtotal: 50, tax_amount: 10.5, total: 60.5, issue_date: '2026-05-01', applied_amount: 0, original_invoice_id: I, ...stamp };
    const w = await world({}, { invoices: [invoice()], invoice_lines: [line], credit_notes: [note] });
    expect(w.ledger()).toEqual({ 4111: 60.5, 704: -50, 4427: -10.5 });
    w.books.rows('credit_notes').length = 0;
    Object.assign(w.books.rows('posting_settings')[0] as Row, { checked_on: '2026-01-01' });
    await w.run();
    expect(w.ledger()).toEqual({ 4111: 121, 704: -100, 4427: -21 });
  });

  it('an account chosen for one invoice moves it and goes for the supplier’s next', async () => {
    const w = await world({}, { purchase_invoices: [purchase()] });
    const row = w.document(`purchase_invoices:${P}`);
    expect(row.to_check).toBe('account');
    const fuel = [...w.code].find(([, c]) => c === '6022')?.[0];
    await w.books.action('setPurchaseAccount', { id: row.id, account_id: fuel });
    await w.books.runQueued();
    expect(w.ledger()).toEqual({ 6022: 100, 4426: 21, 401: -121 });
    expect(w.document(`purchase_invoices:${P}`).to_check).toBeNull();
    const next = '22222222-0000-4000-8000-000000000002';
    w.books.rows('purchase_invoices').push({ ...purchase({ id: next, number: 'F 8' }), ...fresh() });
    await w.run();
    expect(w.document(`purchase_invoices:${next}`)).toMatchObject({ to_check: null, account_id: fuel });
    await w.run();
    expect(w.ledger()).toEqual({ 6022: 200, 4426: 42, 401: -242 });
  });

  it('VAT taken back by half, for one invoice and the supplier’s next', async () => {
    const w = await world({}, { purchase_invoices: [purchase()] });
    const fuel = [...w.code].find(([, c]) => c === '6022')?.[0];
    await w.books.action('setPurchaseAccount', { id: w.document(`purchase_invoices:${P}`).id, account_id: fuel, deduct: 'half' });
    await w.books.runQueued();
    expect(w.ledger()).toEqual({ 6022: 100, 635: 10.5, 4426: 10.5, 401: -121 });
    w.books.rows('purchase_invoices').push({ ...purchase({ id: '22222222-0000-4000-8000-000000000002', number: 'F 8' }), ...fresh() });
    await w.run();
    expect(w.ledger()).toEqual({ 6022: 200, 635: 21, 4426: 21, 401: -242 });
    const entries = w.books.rows('journal_entries').length;
    await w.run();
    expect(w.books.rows('journal_entries')).toHaveLength(entries);
  });

  it('an invoice divided by its lines, and a line in two; reopened, it is whole again', async () => {
    const lines = [
      { id: '77777777-0000-4000-8000-000000000001', invoice_id: P, description: 'Laptop', net_amount: 80, vat_rate: 21, sort_order: 0 },
      { id: '77777777-0000-4000-8000-000000000002', invoice_id: P, description: 'Motorină', net_amount: 20, vat_rate: 21, sort_order: 1 },
    ];
    const w = await world({}, { purchase_invoices: [purchase()], purchase_lines: lines });
    const { id } = w.document(`purchase_invoices:${P}`);
    const of = (code: string) => [...w.code].find(([, c]) => c === code)?.[0];
    await w.books.action('splitPurchase', { id });
    await expect(w.books.action('splitPurchase', { id })).rejects.toMatchObject({ code: 'already_split' });
    const part = (description: string) => w.books.rows('purchase_parts').find((p) => p.description === description) as Row;
    await expect(w.books.action('setPurchasePart', { id: part('Laptop').id, account_id: of('303'), amount: 80.01 })).rejects.toMatchObject({ code: 'part_too_large' });
    await w.books.action('setPurchasePart', { id: part('Motorină').id, account_id: of('6022'), deduct: 'half' });
    await w.books.action('setPurchasePart', { id: part('Laptop').id, account_id: of('303'), deduct: 'none', amount: 50 });
    await w.books.runQueued();
    expect(w.ledger()).toEqual({ 303: 60.5, 628: 30, 6022: 20, 635: 2.1, 4426: 8.4, 401: -121 });
    expect(w.document(`purchase_invoices:${P}`)).toMatchObject({ status: 'posted', to_check: null });
    w.touch('purchase_invoices', P, { status: 'received' });
    await w.run();
    expect(w.books.rows('purchase_parts')).toHaveLength(0);
    expect(w.ledger()).toEqual({});
  });

  it('what cannot be posted says why, holds back nothing, and is posted once it can be', async () => {
    const P2 = '22222222-0000-4000-8000-000000000003';
    const w = await world({}, { purchase_invoices: [purchase({ currency: 'EUR' }), purchase({ id: P2, number: 'F 9' })] });
    expect(w.document(`purchase_invoices:${P}`)).toMatchObject({ status: 'problem' });
    expect(w.document(`purchase_invoices:${P2}`).status).toBe('posted');
    w.books.rows('exchange_rates').push({ id: 'eeeeeeee-0000-4000-8000-000000000001', from_currency: 'EUR', to_currency: 'RON', rate: 5, date: '2026-03-01' });
    await w.run();
    expect(w.document(`purchase_invoices:${P}`).status).toBe('problem');
    w.books.rows('exchange_rates').push({ id: 'eeeeeeee-0000-4000-8000-000000000002', from_currency: 'EUR', to_currency: 'RON', rate: 5, date: '2026-03-09' });
    await w.run();
    expect(w.document(`purchase_invoices:${P}`)).toMatchObject({ status: 'posted', problem: null });
    expect(w.ledger()).toEqual({ 628: 600, 4426: 126, 401: -726 });
  });

  it('a closed year refuses; purchases wait until the firm says how it stands with VAT', async () => {
    const closed = await world({}, { invoices: [invoice()], invoice_lines: [line], fiscal_years: [{ ...YEAR, status: 'closed' }] });
    expect(closed.document(`invoices:${I}`).problem).toContain('2026');
    const w = await world(null, { purchase_invoices: [purchase()] });
    expect(w.document(`purchase_invoices:${P}`).status).toBe('problem');
    w.books.rows('company_profile').push({ id: 'ffffffff-0000-4000-8000-000000000001', singleton: 'company', name: 'F', vat_payer: false });
    await w.run();
    expect(w.ledger()).toEqual({ 628: 121, 401: -121 });
    // Registered since: what was bought before stays as it was posted.
    Object.assign(w.books.rows('company_profile')[0] as Row, { vat_payer: true });
    w.touch('purchase_invoices', P, { notes: 'x' });
    await w.run();
    expect(w.ledger()).toEqual({ 628: 121, 401: -121 });
  });

  it('a credit note is settled with its invoice, and one without an invoice by itself', async () => {
    const note = (id: string, over: Row) => ({ id, number: 'NC-1', client_name: 'Client SRL', reason: 'x', status: 'issued', currency: 'RON', subtotal: 50, tax_amount: 10.5, total: 60.5, issue_date: '2026-05-01', applied_amount: 0, ...fresh(), ...over });
    const A = '33333333-0000-4000-8000-000000000001';
    const w = await world({}, { invoices: [invoice()], invoice_lines: [line] });
    w.books.rows('credit_notes').push(note(A, { original_invoice_id: I }), note('33333333-0000-4000-8000-000000000002', { original_invoice_id: null }));
    await w.run();
    expect(w.ledger()).toEqual({});
    expect(w.document(`credit_notes:${A}`)).toMatchObject({ root: `invoices:${I}`, status: 'posted' });
    const n = w.books.rows('journal_entries').length;
    await w.run();
    expect(w.books.rows('journal_entries')).toHaveLength(n);
  });

  it('more documents than one run takes are posted over the next ones, each once', async () => {
    const id = (i: number) => `44444444-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const many = Array.from({ length: 120 }, (_, i) => invoice({ id: id(i), number: `FCT-${i}` }));
    const w = await world({}, { invoices: many, invoice_lines: many.map((m) => ({ ...line, invoice_id: m.id })) });
    const first = w.books.rows('journal_entries').length;
    expect(first).toBeGreaterThan(20);
    expect(first).toBeLessThan(120);
    for (let i = 0; i < 6; i++) await w.run();
    expect(w.books.rows('journal_entries')).toHaveLength(120);
  });

  it('a month that is over revalues what is open and the bank account, once, and again when a payment comes late', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
    const on = (d: number) => `${end.slice(0, 8)}${String(d).padStart(2, '0')}`;
    const year = Number(end.slice(0, 4));
    const rate = (n: number, date: string, value: number) => ({ id: `eeeeeeee-0000-4000-8000-00000000000${n}`, from_currency: 'EUR', to_currency: 'RON', rate: value, date });
    const rows = {
      fiscal_years: [{ ...YEAR, year, start_date: `${year}-01-01`, end_date: `${year}-12-31` }],
      invoices: [invoice({ currency: 'EUR', exchange_rate: 5, vat_regime: 'exempt', tax_amount: 0, total: 100, issue_date: on(1), amount_paid: 40 })],
      invoice_payments: [{ ...pay(40, { id: '77777777-0000-4000-8000-000000000001', payment_date: on(2) }), invoice_id: I, ...stamp }],
      exchange_rates: [rate(1, on(2), 5)],
    };
    const w = await world({}, rows, on(1));
    // The rate of the month's last day is not there yet, unless its last week holds that of the 2nd.
    expect(w.document(`balances:bank_currency:EUR:${end}`)).toMatchObject({ status: 'problem' });
    w.books.rows('exchange_rates').push(rate(2, end, 5.1));
    await w.run();
    const revalued = { 5124: 204, 4111: 306, 704: -500, 7651: -10 };
    expect(w.ledger()).toEqual(revalued);
    expect(w.document(`balances:bank_currency:EUR:${end}`)).toMatchObject({ status: 'posted', kind: 'revaluation', amount: 40, currency: 'EUR' });
    const entries = w.books.rows('journal_entries').length;
    await w.run();
    expect(w.books.rows('journal_entries')).toHaveLength(entries);

    // Ten more came that month, typed in after it was over; the next day finds it.
    w.books.rows('invoice_payments').push({ ...pay(10, { id: '77777777-0000-4000-8000-000000000002', payment_date: on(3) }), invoice_id: I, ...fresh() });
    w.touch('invoices', I, { amount_paid: 50 });
    Object.assign(w.books.rows('posting_settings')[0] as Row, { checked_on: end });
    await w.run();
    expect(w.ledger()).toEqual({ 5124: 255, 4111: 255, 704: -500, 7651: -10 });
  });

  describe('goods that left the stock', () => {
    const CAM = 'bbbbbbbb-0000-4000-8000-000000000001';
    const PEN = 'bbbbbbbb-0000-4000-8000-000000000002';
    const DAY = '2026-03-10';
    let n = 0;
    const move = (type: string, quantity: number, unit_cost: number | null, at = `${DAY}T10:00:00.000Z`, product_id = CAM): Row => ({
      id: `55555555-0000-4000-8000-${String(++n).padStart(12, '0')}`, type, quantity, unit_cost, product_id, warehouse_id: P, created_at: at, updated_at: at,
    });
    const goods = async (moves: Row[], rows: Record<string, Row[]> = {}, stock_cost = true) => {
      const w = await world({}, { stock_movements: moves, ...rows });
      await w.books.action('startPosting', { from: '2026-01-01', stock_cost });
      await w.books.runQueued();
      return w;
    };

    it('posts a day at what the goods cost, less returns and what a count found; a purchase and a transfer are not its', async () => {
      const w = await goods([
        move('in', 10, 4), move('transfer', 3, 4), move('out', 2, 4), move('out', 1, 4.335), move('return', 1, 4), move('adjustment', 1, 2),
      ]);
      expect(w.ledger()).toEqual({ 607: 6.34, 371: -6.34 });
      expect(w.document(`stock_movements:${DAY}`)).toMatchObject({ kind: 'cost_of_goods', status: 'posted', amount: 6.34, to_check: null });
      expect(w.books.rows('posting_settings')[0].stock_day > DAY).toBe(true);
      const entries = w.books.rows('journal_entries').length;
      await w.run();
      // Started again with the products dearer: what is posted stays.
      await w.books.action('startPosting', { from: '2026-02-01' });
      await w.books.runQueued();
      expect(w.books.rows('journal_entries')).toHaveLength(entries);
    });

    it("counts in the firm's days, and leaves out today, what is before the start, and all of it unless asked", async () => {
      const zone = Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date());
      const w = await goods([move('out', 1, 4, `${zone}T00:00:00.000Z`), move('out', 1, 4, '2025-12-30T10:00:00.000Z'), move('out', 1, 7)]);
      expect(w.ledger()).toEqual({ 607: 7, 371: -7 });
      expect((await goods([move('out', 1, 7)], {}, false)).ledger()).toEqual({});
    });

    it('a product nobody costed waits with its name until its cost price is filled in', async () => {
      const w = await goods([move('out', 2, null, undefined, PEN), move('out', 1, 4)], {
        products: [{ id: PEN, sku: 'PIX', name: 'Pix', kind: 'product', sale_price: 5, currency: 'RON', tax_rate: 21, is_active: true }],
        stock_items: [{ id: '66666666-0000-4000-8000-000000000001', product_id: PEN, cost_price: 0, avg_cost: null }],
      });
      expect(w.ledger()).toEqual({});
      expect(w.document(`stock_movements:${DAY}`)).toMatchObject({ status: 'problem', problem: 'Fill in the cost price, in Inventory, of: Pix.' });
      Object.assign(w.books.rows('stock_items')[0] as Row, { cost_price: 3 });
      await w.run();
      expect(w.ledger()).toEqual({ 607: 10, 371: -10 });
      expect(w.document(`stock_movements:${DAY}`)).toMatchObject({ status: 'posted', problem: null });
    });
  });

  describe('what a till sold', () => {
    const CAM = 'bbbbbbbb-0000-4000-8000-000000000001';
    const WORK = 'bbbbbbbb-0000-4000-8000-000000000003';
    const id = (k: number) => `99999999-0000-4000-8000-${String(k).padStart(12, '0')}`;
    const ordered = (k: number, over: Row): Row => ({ id: id(k), session_id: id(1), number: `POS-${k}`, status: 'paid', payment_method: 'cash', loyalty_discount: 0, ...over });
    const sold = (k: number, order: number, over: Row): Row => ({ id: id(k), order_id: id(order), product_name: 'X', quantity: 1, discount: 0, tax_rate: 21, product_id: null, ...over });
    const rows = (over: Row = {}): Record<string, Row[]> => ({
      products: [
        { id: CAM, sku: 'CAM', name: 'Cameră', kind: 'product', sale_price: 100, currency: 'RON', tax_rate: 21, is_active: true },
        { id: WORK, sku: 'MON', name: 'Montaj', kind: 'service', sale_price: 50, currency: 'RON', tax_rate: 21, is_active: true },
      ],
      // Closed on the 11th in UTC.
      pos_sessions: [{ id: id(1), name: 'Casa 1', status: 'closed', opening_float: 100, closed_at: '2026-03-11T19:00:00.000Z', created_at: '2026-03-11T06:00:00.000Z', updated_at: '2026-03-11T19:00:00.000Z', ...over }],
      pos_orders: [
        ordered(2, { subtotal: 200, tax_amount: 42, loyalty_discount: 24.2, total: 217.8 }),
        ordered(3, { subtotal: 60, tax_amount: 11.6, total: 71.6, payment_method: 'card' }),
        ordered(4, { subtotal: 100, tax_amount: 21, total: 121, status: 'refunded' }),
      ],
      pos_order_lines: [
        sold(5, 2, { quantity: 2, unit_price: 100, total: 242, product_id: CAM }),
        sold(6, 3, { product_name: 'Pâine', unit_price: 10, tax_rate: 11, total: 11.1 }),
        sold(7, 3, { unit_price: 50, total: 60.5, product_id: WORK }),
        sold(8, 4, { unit_price: 100, total: 121, product_id: CAM }),
      ],
    });
    const tills = async (r = rows(), till = true, profile: Row = {}) => {
      const w = await world(profile, r);
      await w.books.action('startPosting', { from: '2026-01-01', till });
      await w.books.runQueued();
      return w;
    };

    it('is one entry when the till is closed: the money, the income by rate less the points, and VAT the return reads', async () => {
      const w = await tills();
      expect(w.ledger()).toEqual({ 5311: 217.8, 5125: 71.6, 707: -190, 704: -50, 4427: -49.4 });
      expect(w.document(`pos_sessions:${id(1)}`)).toMatchObject({ kind: 'till', status: 'posted', amount: 289.4, document_date: '2026-03-11', document_number: 'Casa 1', to_check: null });
      const vat = w.books.rows('journal_lines').filter((l) => l.vat_kind);
      expect(vat.map((l) => [l.vat_kind, l.vat_base, l.credit])).toEqual([['sold_21', 180, 37.8], ['sold_21', 50, 10.5], ['sold_11', 10, 1.1]]);
      const entries = w.books.rows('journal_entries').length;
      await w.run();
      expect(w.books.rows('journal_entries')).toHaveLength(entries);
    });

    it('waits for the till to close, and is left alone before the start or unless asked', async () => {
      expect((await tills(rows({ status: 'open', closed_at: null }))).ledger()).toEqual({});
      expect((await tills(rows({ closed_at: '2025-12-31T19:00:00.000Z' }))).ledger()).toEqual({});
      expect((await tills(rows(), false)).ledger()).toEqual({});
    });

    it('a sale without VAT is to be looked at by a firm that is registered; a till that sold nothing has no entry', async () => {
      const free = { ...rows(), pos_orders: [ordered(2, { subtotal: 10, tax_amount: 0, total: 10 })], pos_order_lines: [sold(5, 2, { unit_price: 10, tax_rate: 0, total: 10 })] };
      const w = await tills(free);
      expect(w.ledger()).toEqual({ 5311: 10, 707: -10 });
      expect(w.document(`pos_sessions:${id(1)}`).to_check).toBe('till_vat');
      expect((await tills(free, true, { vat_payer: false })).document(`pos_sessions:${id(1)}`).to_check).toBeNull();
      const none = await tills({ ...rows(), pos_orders: [], pos_order_lines: [] });
      expect(none.ledger()).toEqual({});
      expect(none.document(`pos_sessions:${id(1)}`)).toMatchObject({ kind: 'till', status: 'not_posted' });
    });
  });

  describe('what employees spent', () => {
    const id = (k: number) => `88888888-0000-4000-8000-${String(k).padStart(12, '0')}`;
    const report = (over: Row = {}): Row => ({
      id: id(1), title: 'Cluj', claimant: 'Ana Pop', status: 'approved', currency: 'RON', approved_at: '2026-03-12T10:00:00.000Z', grand_total: 374, reimbursed_amount: 0,
      created_at: '2026-03-12T06:00:00.000Z', updated_at: '2026-03-12T10:00:00.000Z', ...over,
    });
    const spent = (k: number, over: Row): Row => ({ id: id(k), report_id: id(1), date: '2026-03-10', currency: 'RON', exchange_rate: 1, tax_amount: 0, is_reimbursable: true, ...over });
    const trip = (over: Row = {}): Record<string, Row[]> => ({
      expense_reports: [report(over)],
      expenses: [
        spent(2, { category: 'fuel', amount: 121, tax_amount: 21 }),
        spent(3, { category: 'meals', amount: 55.5, tax_amount: 5.5 }),
        spent(4, { category: 'accommodation', amount: 200, is_reimbursable: false }),
        spent(5, { category: 'other', amount: 30, tax_amount: 3 }),
      ],
      mileage_entries: [{ id: id(6), report_id: id(1), date: '2026-03-10', from_location: 'Brașov', to_location: 'Cluj', distance_km: 100, rate_per_km: 1.2, vehicle_type: 'personal' }],
      per_diem_entries: [{ id: id(7), report_id: id(1), date: '2026-03-10', destination: 'Cluj', rate: 57.5, currency: 'RON', is_domestic: true, day_percent: 100, partial_day: false, meals_deducted: 10 }],
    });
    const claims = async (rows = trip(), profile: Row | null = {}, expenses = true) => {
      const w = await world(profile, rows);
      await w.books.action('startPosting', { from: '2026-01-01', expenses });
      await w.books.runQueued();
      return w;
    };

    it('is posted when the report is approved: costs, VAT by its rate and half of it for fuel, and what the employee is owed until paid', async () => {
      const w = await claims();
      expect(w.ledger()).toEqual({ 6022: 100, 635: 10.5, 4426: 16, 625: 417.5, 628: 30, 473: -200, 4281: -374 });
      expect(w.document(`expense_reports:${id(1)}`)).toMatchObject({ kind: 'expenses', status: 'posted', amount: 574, partner: 'Ana Pop', document_date: '2026-03-12', to_check: 'receipt_vat' });
      expect(w.books.rows('journal_lines').filter((l) => l.vat_kind).map((l) => [l.vat_kind, l.vat_base, l.debit]).sort()).toEqual([['bought_11', 50, 5.5], ['bought_21', 50, 10.5]]);
      w.books.rows('expense_reimbursements').push({ id: id(8), report_id: id(1), amount: 374, currency: 'RON', payment_date: '2026-03-20', payment_method: 'transfer', ...fresh() });
      w.touch('expense_reports', id(1), { status: 'reimbursed', reimbursed_amount: 374, reimbursed_at: '2026-03-20T10:00:00.000Z' });
      await w.run();
      expect(w.ledger()).toMatchObject({ 5121: -374, 473: -200 });
      expect(w.ledger()[4281]).toBeUndefined();
      const entries = w.books.rows('journal_entries').length;
      expect(entries).toBe(2);
      await w.run();
      expect(w.books.rows('journal_entries')).toHaveLength(entries);
    });

    it('a firm that is not registered takes no VAT back, and one that has not said waits', async () => {
      const w = await claims(trip(), { vat_payer: false });
      expect(w.ledger()).toEqual({ 6022: 121, 625: 423, 628: 30, 473: -200, 4281: -374 });
      expect(w.document(`expense_reports:${id(1)}`).to_check).toBeNull();
      expect((await claims(trip(), null)).document(`expense_reports:${id(1)}`)).toMatchObject({ status: 'problem' });
    });

    it('waits to be approved, and is left alone unless asked', async () => {
      expect((await claims(trip({ status: 'submitted', approved_at: null }))).ledger()).toEqual({});
      expect((await claims(trip(), {}, false)).ledger()).toEqual({});
    });

    it('in another currency, the rate of the day it was approved, and the difference when it is paid back', async () => {
      const w = await claims({
        expense_reports: [report({ currency: 'EUR', grand_total: 100 })],
        expenses: [spent(2, { category: 'accommodation', amount: 100, currency: 'EUR', tax_amount: 9 })],
        exchange_rates: [
          { id: id(20), from_currency: 'EUR', to_currency: 'RON', date: '2026-03-12', rate: 5 },
          { id: id(21), from_currency: 'EUR', to_currency: 'RON', date: '2026-03-20', rate: 5.1 },
        ],
        expense_reimbursements: [{ id: id(8), report_id: id(1), amount: 100, currency: 'EUR', payment_date: '2026-03-20', payment_method: 'transfer', ...fresh() }],
      });
      expect(w.ledger()).toMatchObject({ 625: 500, 5124: -510, 6651: 10 });
      expect(w.ledger()[4281]).toBeUndefined();
    });
  });

  describe('salaries', () => {
    const id = (k: number) => `99999999-0000-4000-8000-${String(k).padStart(12, '0')}`;
    const month = (over: Row = {}): Row => ({ id: id(1), year: 2026, month: 2, status: 'approved', approved_at: '2026-03-02T10:00:00.000Z', created_at: '2026-02-01T06:00:00.000Z', updated_at: '2026-03-02T10:00:00.000Z', ...over });
    const slip = (k: number, over: Row): Row => ({ id: id(k), period_id: id(1), employee_id: id(k + 10), contract_id: id(k + 20), employee_name: `P${k}`, status: 'approved', ...over });
    const paid = (over: Row = {}): Record<string, Row[]> => ({
      payroll_periods: [month(over)],
      payroll_entries: [
        slip(2, { gross_salary: 5000, overtime_amount: 200, cas_employee: 1300, cass_employee: 540, income_tax: 316, meal_vouchers_amount: 400, deductions: 600, cam: 117, net_salary: 2844 }),
        slip(3, { gross_salary: 3000, sick_leave_amount: 1000, cas_employee: 1000, cass_employee: 400, income_tax: 200, cas_employer: 160, cas_difference: 25, cass_difference: 10, cam: 67.5, net_salary: 2400 }),
      ],
      payroll_sick_leave: [{ id: id(4), period_id: id(1), employee_id: id(13), fund_amount: 300, previous_fund: 100, employer_amount: 600, amount: 1000 }],
      payroll_adjustments: [{ id: id(5), period_id: id(1), entry_id: id(2), type: 'advance', amount: 500 }, { id: id(6), period_id: id(1), entry_id: id(2), type: 'deduction', amount: 100 }],
    });
    const salaries = async (rows = paid(), payroll = true) => {
      const w = await world({}, rows);
      await w.books.action('startPosting', { from: '2026-01-01', payroll });
      await w.books.runQueued();
      return w;
    };

    it('are one entry of the month, on its last day, and 421 and 423 are left with what is to be paid', async () => {
      const w = await salaries();
      expect(w.ledger()).toEqual({
        641: 8200, 421: -4244, 6458: 600, 4382: 400, 423: -600, 6422: 400, 5328: -400,
        4315: -2485, 4316: -950, 444: -516, 425: -500, 427: -100, 6451: 185, 6453: 10, 646: 184.5, 436: -184.5,
      });
      expect(w.document(`payroll_periods:${id(1)}`)).toMatchObject({ kind: 'payroll', status: 'posted', document_date: '2026-02-28', document_number: '02/2026', amount: 9600 });
      w.touch('payroll_periods', id(1), { status: 'closed', paid_at: '2026-03-10T10:00:00.000Z' });
      await w.run();
      expect(w.ledger()).toMatchObject({ 5121: -4844 });
      expect([w.ledger()[421], w.ledger()[423]]).toEqual([undefined, undefined]);
      expect(w.books.rows('journal_entries').map((e) => e.date).sort()).toEqual(['2026-02-28', '2026-03-10']);
      await w.run();
      expect(w.books.rows('journal_entries')).toHaveLength(2);
    });

    it('wait to be approved, and are left alone unless asked', async () => {
      expect((await salaries(paid({ status: 'calculated', approved_at: null }))).ledger()).toEqual({});
      expect((await salaries(paid(), false)).ledger()).toEqual({});
    });
  });

  it('stopped, it posts nothing', async () => {
    const w = await world();
    await w.books.action('stopPosting', {});
    w.books.rows('invoices').push({ ...invoice(), ...fresh() });
    await w.run();
    expect(w.ledger()).toEqual({});
    await expect(w.books.action('postDocuments', {})).rejects.toMatchObject({ code: 'not_started' });
  });
});
