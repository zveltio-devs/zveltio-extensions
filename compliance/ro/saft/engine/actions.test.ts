// The actions over the SDK's test host: what is read, kept and refused. What
// the file says is tested in `d406.test.ts`.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { nums } from '../../../../testing/seed';
import { month } from '../testing/month';
import { saftActions } from './actions';
import type { Row } from './codes';

const at = (path: string) => new URL(path, import.meta.url);
const files = { files: { write: { name: 'd406.xml', maxBytes: 9e6 } } };

function firm(over: { company?: Row; details?: Row; rows?: Record<string, Row[]>; change?: (r: ReturnType<typeof month>) => void } = {}) {
  const r = month();
  over.change?.(r);
  const split = (prefix: string) => [...r.paid].filter(([k]) => k.startsWith(prefix)).map(([, p]) => p);
  const lines = (prefix: string, field: string) =>
    [...r.documentLines].filter(([k]) => k.startsWith(`${prefix}:`)).flatMap(([k, of]) => of.map((l, i) => ({ ...l, [field]: k.split(':')[1], sort_order: i })));
  return testHost({
    dir: at('..'),
    actions: saftActions,
    with: ['../../../../masterdata/', '../../../../finance/invoicing/', '../../../../finance/purchases/', '../../../../finance/accounting/', '../../../../operations/assets/', '../../../../operations/inventory/'].map((dir) => ({ dir: at(dir) })),
    rows: {
      accounts: r.accounts,
      journal_entries: r.entries,
      journal_lines: r.lines,
      posted_documents: r.posted,
      posting_accounts: [...r.purposes].map(([purpose, account_id]) => ({ purpose, account_id })),
      invoices: [...r.invoices.values()],
      invoice_lines: lines('invoices', 'invoice_id'),
      invoice_payments: split('invoice_payments'),
      credit_notes: [...r.creditNotes.values()],
      credit_note_lines: lines('credit_notes', 'credit_note_id'),
      purchase_invoices: [...r.purchases.values()],
      purchase_lines: lines('purchase_invoices', 'invoice_id'),
      purchase_payments: split('purchase_payments'),
      products: [...r.products.values()],
      partners: [...r.partners.values()],
      company_profile: [{ singleton: 'company', name: 'Firma', legal_name: 'Firma SRL', tax_id: 'RO18547290', vat_payer: true, city: 'Cluj-Napoca', county: 'Cluj', country: 'RO', phone: '0264', iban: 'RO49 AAAA 1B31 0075 9384 0000', ...over.company }],
      tax_details: [{ singleton: 'details', last_name: 'Pop', first_name: 'Ana', return_kind: 'monthly', ...over.details }],
      ...over.rows,
    },
  } as Parameters<typeof testHost>[0]);
}
type T = ReturnType<typeof firm>;
const run = async (t: T, name: string, input: Row) => (await t.action(name, input, name === 'download' ? files : undefined)) as Row;
const code = (p: Promise<unknown>) => p.then(() => 'done', (e) => e.code);
const march = { year: 2026, month: 3 };

describe('generate', () => {
  it('reads a ledger longer than a page to its end', async () => {
    const before = firm();
    const balance = (t: T) => /AccountID>5121<.*?ClosingDebitBalance>([\d.]+)</.exec(t.rows('saft_files')[0]?.xml as string)?.[1];
    await run(before, 'generate', march);
    const t = firm({
      change: (r) => {
        const id = (code: string) => r.accounts.find((a) => a.code === code)?.id;
        for (let k = 0; k < 1201; k++) {
          const entry_id = `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
          r.entries.push({ id: entry_id, date: '2026-01-10', description: 'x', reference: `L-${k}`, status: 'posted' });
          r.lines.push({ id: `${entry_id}d`, entry_id, account_id: id('5121'), debit: 1, credit: 0 }, { id: `${entry_id}c`, entry_id, account_id: id('1012'), debit: 0, credit: 1 });
        }
      },
    });
    await run(t, 'generate', march);
    expect(Number(balance(t)) - Number(balance(before))).toBe(1201);
  });
  it('names the chart of the details for returns; a non-profit registered for VAT has its own', async () => {
    const basis = async (chart: string | null, vat_payer = true) => {
      const t = firm({ details: { chart }, company: { vat_payer } });
      await run(t, 'generate', vat_payer ? march : { ...march, kind: 'quarterly' });
      return /TaxAccountingBasis>(\w+)</.exec(t.rows('saft_files')[0]?.xml as string)?.[1];
    };
    expect([await basis(null), await basis('ONG'), await basis('ONG', false), await basis('IFRS')]).toEqual(['A', 'ONGE', 'ONG', 'IFRS']);
  });
  it('makes the file of the month, and the same one again until it is filed', async () => {
    const t = firm();
    const a = await run(t, 'generate', march);
    expect(nums(a)).toMatchObject({ kind: 'monthly', period_start: '2026-03-01', period_end: '2026-03-31', status: 'draft', entries_count: 15, sales_count: 4, purchases_count: 4, payments_count: 6, notes_count: 0, file_name: 'D406_18547290_2026-03.xml' });
    expect((await run(t, 'generate', march)).id).toBe(a.id);
    expect(t.rows('saft_files')).toHaveLength(1);
    const xml = t.rows('saft_files')[0]?.xml as string;
    expect(xml).toContain('<Name>Firma SRL</Name>');
    expect(xml).toContain('<IBANNumber>RO49AAAA1B31007593840000</IBANNumber>');
    expect(xml).toContain('<HeaderComment>L</HeaderComment>');

    expect(await run(t, 'download', { id: a.id })).toHaveProperty('file');
    expect(await run(t, 'recordFiling', { id: a.id, anaf_ref: '123' })).toMatchObject({ status: 'filed', anaf_ref: '123' });
    expect(await code(run(t, 'refresh', { id: a.id }))).toBe('export_filed');
    expect(await code(run(t, 'remove', { id: a.id }))).toBe('export_filed');
    // A correction is a whole new file for the same period.
    const again = await run(t, 'generate', march);
    expect(again.id).not.toBe(a.id);
    expect(await run(t, 'remove', { id: again.id })).toEqual({ id: again.id });
  });

  it('a quarter for a firm that files its VAT so, or none', async () => {
    const t = firm({ company: { vat_payer: false } });
    expect(await run(t, 'generate', march)).toMatchObject({ kind: 'quarterly', period_start: '2026-01-01', file_name: 'D406_18547290_2026-01_T.xml' });
    expect(t.rows('saft_files')[0]?.xml as string).toContain('<HeaderComment>T</HeaderComment>');
    expect(await code(run(t, 'generate', { year: 2026, month: 2 }))).toBe('bad_period');
    expect(await run(firm({ details: { return_kind: 'quarterly' } }), 'generate', march)).toMatchObject({ kind: 'quarterly' });
  });

  it('says what is not booked, what is a draft and what the books ask to check', async () => {
    const t = firm({
      change: (r) => {
        const row = (key: string) => r.posted.find((p) => p.key === key) as Row;
        Object.assign(row('invoices:i2'), { entry_id: null, status: 'problem' });
        row('purchase_invoices:b4').to_check = 'reverse_charge';
        r.entries.push({ id: 'draft', date: '2026-03-30', description: 'Salarii', reference: 'S1', status: 'draft' });
      },
    });
    const a = await run(t, 'generate', march);
    expect(t.rows('saft_notes').filter((n) => ['not_posted', 'posting_check', 'drafts'].includes(String(n.note))).map((n) => [n.note, n.document_number, n.amount])).toEqual([
      ['not_posted', 'F3', 242],
      ['posting_check', 'EU-9', 40],
      ['drafts', 'S1', null],
    ]);
    expect(Number(a.notes_count)).toBe(t.rows('saft_notes').length);
  });

  it('refuses what the file cannot be made from', async () => {
    expect(await code(run(firm({ rows: { company_profile: [] } }), 'generate', march))).toBe('company_missing');
    await expect(run(firm({ company: { tax_id: '123', phone: null }, details: { last_name: '' } }), 'generate', march)).rejects.toThrow("a valid tax code (CUI), the phone, the contact's last name");
    expect(await code(run(firm({ rows: { journal_entries: [] } }), 'generate', march))).toBe('nothing_booked');
    expect(await code(run(firm(), 'generate', { year: 2099, month: 1 }))).toBe('future_period');
    expect(await code(run(firm({ rows: { accounts: [] } }), 'generate', march))).toBe('account_not_readable');
  });
});

describe('the files of assets and of stocks', () => {
  const van = { id: '00000000-0000-4000-8000-0000000000a1', code: 'MF-1', name: 'Dubă', category: 'vehicle', purchase_date: '2025-12-10', purchase_cost: 60000, useful_life_years: 5, status: 'active', catalogue_code: '2.3.2.1.1' };
  const period = (id: string, period_date: string, is_posted: boolean) => ({ id: `00000000-0000-4000-8000-0000000000b${id}`, asset_id: van.id, period_date, amount: 1000, is_posted });

  it('makes the file of the assets of a year, apart from the month', async () => {
    const t = firm({ rows: { assets: [van], asset_depreciation: [period('1', '2026-01-31', true), period('2', '2026-02-28', false)] } });
    const monthly = await run(t, 'generate', march);
    const a = await run(t, 'generateAssets', { year: 2026 });
    expect(nums(a)).toMatchObject({ kind: 'assets', period_start: '2026-01-01', period_end: '2026-12-31', entries_count: 1, file_name: 'D406_18547290_2026_active.xml' });
    expect(a.id).not.toBe(monthly.id);
    expect(t.rows('saft_notes').filter((n) => n.export_id === a.id).map((n) => n.note)).toEqual(['asset_account', 'depreciation_due']);
    const xml = t.rows('saft_files').find((f) => f.export_id === a.id)?.xml as string;
    expect(xml).toContain('<HeaderComment>A</HeaderComment>');
    expect(xml).toContain('<AssetID>MF-1</AssetID>');
    expect((await run(t, 'refresh', { id: a.id })).id).toBe(a.id);
    expect((await run(t, 'generateAssets', { year: 2026 })).id).toBe(a.id);
  });

  it('makes the file of the stocks between two days', async () => {
    const product = '00000000-0000-4000-8000-0000000000c1';
    const warehouse = '00000000-0000-4000-8000-0000000000c2';
    const moved = (id: string, created_at: string, type: string, quantity: number) => ({ id: `00000000-0000-4000-8000-0000000000d${id}`, created_at, type, quantity, product_id: product, warehouse_id: warehouse, unit_cost: 4, avg_cost_after: 4 });
    const t = firm({ rows: { products: [{ id: product, sku: 'CUP', name: 'Cană', unit: 'buc' }], warehouses: [{ id: warehouse, name: 'Depozit' }], stock_movements: [moved('1', '2026-02-10T09:00:00Z', 'in', 10), moved('2', '2026-03-05T09:00:00Z', 'out', 4), moved('3', '2026-04-05T09:00:00Z', 'out', 1)] } });
    const days = { from: '2026-03-01', to: '2026-03-31' };
    const a = await run(t, 'generateStocks', days);
    expect(nums(a)).toMatchObject({ kind: 'stocks', ...{ period_start: days.from, period_end: days.to }, entries_count: 1, notes_count: 0, file_name: 'D406_18547290_2026-03-01_2026-03-31_stocuri.xml' });
    const xml = t.rows('saft_files')[0]?.xml as string;
    expect(xml).toContain('<HeaderComment>C</HeaderComment>');
    expect(xml).toContain('<OpeningStockQuantity>10</OpeningStockQuantity>');
    expect(xml).toContain('<ClosingStockQuantity>6</ClosingStockQuantity>');
    expect((await run(t, 'refresh', { id: a.id })).id).toBe(a.id);
  });

  it('refuses a file with nothing in it, which ANAF does not take', async () => {
    const t = firm();
    expect(await code(run(t, 'generateAssets', { year: 2026 }))).toBe('no_assets');
    expect(await code(run(t, 'generateStocks', { from: '2026-03-01', to: '2026-03-31' }))).toBe('no_stock');
    expect(await code(run(t, 'generateStocks', { from: '2026-03-31', to: '2026-03-01' }))).toBe('bad_period');
    expect(await code(run(t, 'generateAssets', { year: 2099 }))).toBe('future_period');
  });
});

it('download: refuses a file that was not made', async () => {
  const t = firm();
  expect(await code(run(t, 'download', { id: '00000000-0000-4000-8000-000000000999' }))).toBe('not_generated');
});
