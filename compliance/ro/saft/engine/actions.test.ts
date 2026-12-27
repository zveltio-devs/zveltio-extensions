// The actions over the SDK's test host: what is read, kept and refused. What
// the file says is tested in `d406.test.ts`.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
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
    with: ['../../../../masterdata/', '../../../../finance/invoicing/', '../../../../finance/purchases/', '../../../../finance/accounting/'].map((dir) => ({ dir: at(dir) })),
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
  it('makes the file of the month, and the same one again until it is filed', async () => {
    const t = firm();
    const a = await run(t, 'generate', march);
    expect(a).toMatchObject({ kind: 'monthly', period_start: '2026-03-01', period_end: '2026-03-31', status: 'draft', entries_count: 15, sales_count: 4, purchases_count: 4, payments_count: 6, notes_count: 0, file_name: 'D406_18547290_2026-03.xml' });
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
    expect(a.notes_count).toBe(t.rows('saft_notes').length);
  });

  it('refuses what the file cannot be made from', async () => {
    expect(await code(run(firm({ rows: { company_profile: [] } }), 'generate', march))).toBe('company_missing');
    await expect(run(firm({ company: { tax_id: '123', phone: null }, details: { last_name: '' } }), 'generate', march)).rejects.toThrow("a valid tax code (CUI), the phone, the contact's last name");
    expect(await code(run(firm({ rows: { journal_entries: [] } }), 'generate', march))).toBe('nothing_booked');
    expect(await code(run(firm(), 'generate', { year: 2099, month: 1 }))).toBe('future_period');
    expect(await code(run(firm({ rows: { accounts: [] } }), 'generate', march))).toBe('account_not_readable');
  });
});

it('download: refuses a file that was not made', async () => {
  const t = firm();
  expect(await code(run(t, 'download', { id: '00000000-0000-4000-8000-000000000999' }))).toBe('not_generated');
});
