// The accounting actions on `testHost`. The engine's own data API and its
// checks are tested in the engine; this proves what the actions ask of it.
import { afterAll, beforeAll, describe, expect, it, setSystemTime } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed } from '../../../testing/seed';
import { ActionRefusal, todayIn } from '@zveltio/sdk/extension';
import { accountingActions as a, advance } from './actions';
import jobs from './jobs';

type Row = Record<string, unknown>;

function fakeHost() {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a, jobs });
  return { host, rows: host.rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

async function books() {
  const f = fakeHost();
  const acc = async (code: string, name: string, type: string) => String((seed(f.host, 'accounts', { code, name, type })).id);
  const ids = {
    bank: await acc('5121', 'Bank', 'asset'),
    capital: await acc('1012', 'Capital', 'equity'),
    sales: await acc('704', 'Sales', 'revenue'),
    rent: await acc('612', 'Rent', 'expense'),
    vat: await acc('4427', 'VAT <collected> & "due"', 'liability'),
  };
  const fy = String((seed(f.host, 'fiscal_years', { year: 2026, start_date: '2026-01-01', end_date: '2026-12-31' })).id);
  const entry = async (date: string, lines: [string, number, number][]) => {
    const e = (await f.host.action('createEntry', { date, description: 'x', lines: lines.map(([account_id, debit, credit]) => ({ account_id, debit, credit })) })) as Row;
    await f.host.action('postEntry', { id: e.id });
    return String(e.id);
  };
  return { ...f, ids, fy, entry };
}

// The dates below are of 2026, and a void or a rate is dated today.
beforeAll(() => void setSystemTime(new Date('2026-12-28T12:00:00Z')));
afterAll(() => void setSystemTime());

describe('journal entries', () => {
  it('a draft is balanced in whole cents, and takes the open year', async () => {
    const { host, ids, fy, rows } = await books();
    const L = (debit: number, credit: number, account_id = ids.bank) => ({ account_id, debit, credit });
    await refusal(host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [L(10, 0), L(0, 9.99, ids.sales)] }), 'unbalanced');
    await refusal(host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [L(10.005, 0), L(10.005, 0), L(0, 20.01, ids.sales)] }), 'bad_amount');
    await refusal(host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [L(0, 0), L(0, 0, ids.sales)] }), 'empty_entry');
    const e = (await host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [L(0.1, 0), L(0.2, 0), L(0, 0.3, ids.sales)] })) as Row;
    expect(e).toMatchObject({ status: 'draft', fiscal_year_id: fy });
    expect(rows('journal_lines')).toHaveLength(3);
  });

  it('a line in another currency takes the newest rate on or before its date; with none it is refused', async () => {
    const { host, ids, rows } = await books();
    const rate = (from_currency: string, to_currency: string, r: number, date: string) =>
      seed(host, 'exchange_rates', { from_currency, to_currency, rate: r, date });
    const entry = (date: string, extra: Row, currency = 'eur') =>
      host.action('createEntry', { date, description: 'x', lines: [{ account_id: ids.bank, debit: 100, currency, ...extra }, { account_id: ids.sales, credit: 100 }] });
    await refusal(entry('2026-02-01', {}), 'rate_not_found');
    expect(rows('journal_entries')).toHaveLength(0);
    await rate('EUR', 'RON', 4, '2026-01-10');
    await rate('EUR', 'RON', 5, '2026-01-31');
    await rate('EUR', 'RON', 8, '2026-02-02');
    const line = () => rows('journal_lines').at(-2);
    await entry('2026-02-01', {});
    expect(line()).toMatchObject({ currency: 'EUR', exchange_rate: 5, amount_foreign: 20 });
    expect(rows('journal_lines').at(-1)).toMatchObject({ currency: 'RON', exchange_rate: 1, amount_foreign: null });
    // What the line says is kept.
    await entry('2026-02-01', { exchange_rate: 4.5, amount_foreign: 22.2 });
    expect(line()).toMatchObject({ exchange_rate: 4.5, amount_foreign: 22.2 });
    // A rate recorded the other way round.
    await rate('RON', 'USD', 0.25, '2026-01-01');
    await entry('2026-02-01', {}, 'USD');
    expect(line()).toMatchObject({ exchange_rate: 4, amount_foreign: 25 });
    // New lines of a draft are rated at its new date.
    const e = rows('journal_entries').at(-1)!;
    await host.action('updateDraft', { id: e.id, date: '2026-02-03', lines: [{ account_id: ids.bank, debit: 80, currency: 'EUR' }, { account_id: ids.sales, credit: 80 }] });
    expect(line()).toMatchObject({ exchange_rate: 8, amount_foreign: 10 });
  });

  it('a line names its account and cost centre by code; an unknown code is refused and writes nothing', async () => {
    const { host, ids, rows } = await books();
    const cc = (seed(host, 'cost_centers', { code: 'BUC', name: 'x' })) as Row;
    const code = (id: string) => String(rows('accounts').find((r) => r.id === id)!.code);
    const lines = [{ account_id: ` ${code(ids.bank)}`, debit: 5, cost_center_id: 'BUC' }, { account_id: ids.sales, credit: 5 }];
    await host.action('createEntry', { date: '2026-02-01', description: 'x', lines });
    expect(rows('journal_lines').map((l) => [l.account_id, l.cost_center_id])).toEqual([[ids.bank, cc.id], [ids.sales, null]]);
    await host.action('createRecurring', { description: 'x', frequency: 'monthly', next_run_date: '2026-02-01', lines });
    expect(rows('recurring_journal_lines')[0].account_id).toBe(ids.bank);
    await refusal(host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [{ account_id: '9999', debit: 5 }, lines[1]] }), 'account_not_found');
    await refusal(host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [{ ...lines[0], cost_center_id: 'NO' }, lines[1]] }), 'cost_center_not_found');
    expect(rows('journal_entries')).toHaveLength(1);
  });

  it('a line names its partner by tax code, by name or by id, and its reversal names it too', async () => {
    const { host, ids, rows } = await books();
    const insert = async (over: Row) => (seed(host, 'partners', over)) as Row;
    const client = await insert({ name: 'Client SRL', tax_id: 'RO14399840' });
    await insert({ name: 'Ion Pop', tax_id: null });
    await insert({ name: 'Ion Pop', tax_id: null });
    const entry = (partner: string) => host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 5, partner }, { account_id: ids.sales, credit: 5 }] });
    for (const ref of ['14399840', 'RO 14399840', 'Client SRL']) await entry(ref);
    expect(rows('journal_lines').filter((l) => l.partner_id === client.id && l.partner === 'Client SRL')).toHaveLength(3);
    await refusal(entry('Ion Pop'), 'partner_not_clear');
    await refusal(entry('Nimeni'), 'partner_not_found');
    const [e] = rows('journal_entries');
    await host.action('postEntry', { id: e?.id });
    await host.action('voidEntry', { id: e?.id });
    expect(rows('journal_lines').filter((l) => l.partner_id === client.id)).toHaveLength(4);
  });

  it('VAT booked by hand says what it is for, on its own account, with the base its rate makes', async () => {
    const { host, ids, rows } = await books();
    const lines = [{ account_id: ids.bank, debit: 121 }, { account_id: ids.sales, credit: 100 }, { account_id: ids.vat, credit: 21, vat_kind: 'sold_21' }];
    await host.action('createEntry', { date: '2026-02-01', description: 'x', lines });
    expect(rows('journal_lines').map((l) => [l.vat_kind, l.vat_base])).toEqual([[null, null], [null, null], ['sold_21', 100]]);
    await refusal(host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [lines[0], lines[1], { ...lines[2], vat_kind: 'bought_21' }] }), 'vat_account');
  });

  it('posting reads the stored lines again', async () => {
    const { host, ids, rows } = await books();
    const e = (await host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 5 }, { account_id: ids.sales, credit: 5 }] })) as Row;
    rows('journal_lines')[0].debit = 6; // a line changed under the draft
    await refusal(host.action('postEntry', { id: e.id }), 'unbalanced');
    rows('journal_lines')[0].debit = 5;
    expect(await host.action('postEntry', { id: e.id })).toMatchObject({ status: 'posted' });
    await refusal(host.action('postEntry', { id: e.id }), 'entry_not_draft');
    await refusal(host.action('deleteEntry', { id: e.id }), 'entry_not_draft');
  });

  it('a void reverses every line today and marks the original once', async () => {
    const { host, ids, entry, rows } = await books();
    const id = await entry('2026-03-01', [[ids.bank, 100, 0], [ids.sales, 0, 100]]);
    const v = (await host.action('voidEntry', { id })) as { reversal: Row; original: Row };
    expect(v.original.status).toBe('voided');
    expect(v.reversal).toMatchObject({ status: 'posted', reference: `VOID-${id}` });
    expect(rows('journal_lines').filter((l) => l.entry_id === v.reversal.id).map((l) => [l.debit, l.credit])).toEqual([
      [100, 0],
      [0, 100],
    ]);
    await refusal(host.action('voidEntry', { id }), 'entry_not_posted');
  });

  it('a draft is edited with its lines replaced whole and balanced; a posted entry is not', async () => {
    const { host, ids, rows } = await books();
    const e = (await host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }] })) as Row;
    const three = [
      { account_id: ids.bank, debit: 2 },
      { account_id: ids.rent, debit: 1 },
      { account_id: ids.sales, credit: 3 },
    ];
    await refusal(host.action('updateDraft', { id: e.id, lines: [{ account_id: ids.bank, debit: 2 }, { account_id: ids.sales, credit: 1 }] }), 'unbalanced');
    expect(await host.action('updateDraft', { id: e.id, description: 'y', lines: three })).toMatchObject({ status: 'draft', description: 'y' });
    expect(rows('journal_lines').map((l) => [l.account_id, l.debit, l.credit])).toEqual([
      [ids.bank, 2, 0],
      [ids.rent, 1, 0],
      [ids.sales, 0, 3],
    ]);
    await host.action('postEntry', { id: e.id });
    await refusal(host.action('updateDraft', { id: e.id, description: 'z' }), 'entry_not_draft');
    expect(rows('journal_lines')).toHaveLength(3);
  });

  it('a draft is deleted', async () => {
    const { host, ids, rows } = await books();
    const e = (await host.action('createEntry', { date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }] })) as Row;
    await host.action('deleteEntry', { id: e.id });
    expect(rows('journal_entries')).toHaveLength(0);
  });
});

describe('fiscal years', () => {
  it('a year with a draft in it does not close; a closed year takes no entry', async () => {
    const { host, ids, fy, entry, c } = await books();
    seed(host, 'journal_entries', { date: '2027-03-01', description: 'next year draft' }); // after the year: not in it
    const draft = seed(host, 'journal_entries', { date: '2026-05-01', description: 'draft' });
    await refusal(host.action('closeFiscalYear', { id: fy }), 'drafts_in_year');
    await host.action('deleteEntry', { id: draft.id });
    const id = await entry('2026-06-01', [[ids.bank, 1, 0], [ids.sales, 0, 1]]);
    expect(await host.action('closeFiscalYear', { id: fy })).toMatchObject({ status: 'closed' });
    await refusal(host.action('closeFiscalYear', { id: fy }), 'year_not_open');
    await refusal(host.action('createEntry', { date: '2026-07-01', description: 'x', lines: [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }] }), 'year_closed');
    await refusal(host.action('voidEntry', { id }), 'year_closed');
  });
});

describe('fiscal years overlap and storno', () => {
  it('refuses a date two years cover', async () => {
    const { host, ids, c } = await books();
    seed(host, 'fiscal_years', { year: 2027, start_date: '2026-07-01', end_date: '2027-06-30' });
    const lines = [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }];
    await refusal(host.action('createEntry', { date: '2026-08-01', description: 'x', lines }), 'overlapping_years');
    expect(await host.action('createEntry', { date: '2026-03-01', description: 'x', lines })).toMatchObject({ status: 'draft' });
  });

  it('voids an entry of a closed year with a reversal in the open year', async () => {
    const f = fakeHost();
    const acc = async (code: string, type: string) => String((seed(f.host, 'accounts', { code, name: code, type })).id);
    const bank = await acc('5121', 'asset');
    const sales = await acc('704', 'revenue');
    const now = Number(todayIn('UTC').slice(0, 4));
    const old = seed(f.host, 'fiscal_years', { year: now - 1, start_date: `${now - 1}-01-01`, end_date: `${now - 1}-12-31` });
    const open = seed(f.host, 'fiscal_years', { year: now, start_date: `${now}-01-01`, end_date: `${now}-12-31` });
    const e = (await f.host.action('createEntry', { date: `${now - 1}-06-01`, description: 'x', lines: [{ account_id: bank, debit: 5 }, { account_id: sales, credit: 5 }] })) as Row;
    await f.host.action('postEntry', { id: e.id });
    await f.host.action('closeFiscalYear', { id: old.id });
    const { reversal, original } = (await f.host.action('voidEntry', { id: e.id })) as { reversal: Row; original: Row };
    expect(original).toMatchObject({ status: 'voided' });
    expect(reversal).toMatchObject({ status: 'posted', fiscal_year_id: open.id });
    expect(String(reversal.date).slice(0, 10)).toBe(todayIn('UTC'));
  });
});

describe('recurring', () => {
  it('a run books the due date once and moves the schedule on', async () => {
    const { host, ids, rows } = await books();
    const r = (await host.action('createRecurring', { description: 'Rent', frequency: 'monthly', next_run_date: '2026-01-31', end_date: '2026-03-15', lines: [{ account_id: ids.rent, debit: 500 }, { account_id: ids.bank, credit: 500 }] })) as Row;
    const e = (await host.action('runRecurring', { id: r.id })) as Row;
    expect(e).toMatchObject({ status: 'draft', date: '2026-01-31' });
    expect(rows('recurring_journals')[0]).toMatchObject({ next_run_date: '2026-02-28', last_run_date: '2026-01-31', is_active: true });
    await host.action('runRecurring', { id: r.id });
    expect(rows('recurring_journals')[0]).toMatchObject({ is_active: false });
    await refusal(host.action('runRecurring', { id: r.id }), 'template_inactive');
    expect(rows('journal_lines')).toHaveLength(4);
  });

  it('a template keeps the cost centre of a line, and its entries carry it', async () => {
    const { host, ids, rows } = await books();
    const cc = (seed(host, 'cost_centers', { code: 'BUC', name: 'x' })) as Row;
    const lines = [{ account_id: ids.rent, debit: 500, cost_center_id: 'BUC' }, { account_id: ids.bank, credit: 500 }];
    const r = (await host.action('createRecurring', { description: 'Rent', frequency: 'monthly', next_run_date: '2026-01-31', lines })) as Row;
    await host.action('runRecurring', { id: r.id });
    expect(rows('journal_lines').map((l) => l.cost_center_id)).toEqual([null, cc.id]);
  });

  it('the scheduled run books what is due from the templates that ask for it, and says why it could not', async () => {
    const { host, ids, rows } = await books();
    const year = todayIn('UTC').slice(0, 4);
    const today = todayIn('UTC');
    const back = new Date(Date.parse(today) - 14 * 86_400_000).toISOString().slice(0, 10);
    if (!rows('fiscal_years').some((y) => y.year === Number(year))) seed(host, 'fiscal_years', { year: Number(year), start_date: `${year}-01-01`, end_date: `${year}-12-31` });
    const make = async (description: string, automatic: string | undefined, next_run_date: string) =>
      (await host.action('createRecurring', { description, frequency: 'weekly', next_run_date, automatic, lines: [{ account_id: ids.rent, debit: 5 }, { account_id: ids.bank, credit: 5 }] })) as Row;
    await make('by hand', undefined, back);
    await make('drafts', 'draft', today);
    const post = await make('posts', 'post', back);
    await make('later', 'post', advance(today, 'daily'));
    const closed = (seed(host, 'fiscal_years', { year: 2001, start_date: '2001-01-01', end_date: '2001-12-31', status: 'closed' })) as Row;
    const stuck = await make('stuck', 'post', '2001-05-05');
    await host.job('recurring');
    expect(rows('journal_entries')).toHaveLength(4);
    const of = (d: string) => rows('journal_entries').filter((e) => e.description === d);
    expect(of('drafts').map((e) => [e.date, e.status])).toEqual([[today, 'draft']]);
    // One entry per missed week, today's included.
    expect(of('posts').map((e) => [e.date, e.status])).toEqual([back, advance(back, 'weekly'), today].map((x) => [x, 'posted']));
    expect(rows('recurring_journals').find((r) => r.id === post.id)).toMatchObject({ next_run_date: advance(today, 'weekly'), last_error: null });
    expect(of('stuck')).toEqual([]);
    expect(rows('recurring_journals').find((r) => r.id === stuck.id)).toMatchObject({ next_run_date: '2001-05-05', last_error: 'Fiscal year 2001 is closed; date the entry outside it.' });
    await host.job('recurring');
    expect(rows('journal_entries')).toHaveLength(4);
    // Turned off, it is left alone and its message goes.
    await host.action('automateRecurring', { id: stuck.id, automatic: 'by_hand' });
    closed.status = 'open';
    await host.job('recurring');
    expect(rows('journal_entries')).toHaveLength(4);
    expect(rows('recurring_journals').find((r) => r.id === stuck.id)).toMatchObject({ last_error: null });
  });

  it('advance', () => {
    expect(advance('2026-12-31', 'daily')).toBe('2027-01-01');
    expect(advance('2026-02-25', 'weekly')).toBe('2026-03-04');
    expect(advance('2026-11-15', 'quarterly')).toBe('2027-02-15');
    expect(advance('2024-02-29', 'yearly')).toBe('2025-02-28');
    expect(advance('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(advance('2026-11-30', 'quarterly')).toBe('2027-02-28');
  });
});

describe('reports', () => {
  it('trial balance, P&L and balance sheet count booked lines, a void from its date, drafts never', async () => {
    const { host, ids, entry, rows } = await books();
    await entry('2026-01-02', [[ids.bank, 1000, 0], [ids.capital, 0, 1000]]);
    await entry('2026-02-01', [[ids.bank, 300.1, 0], [ids.sales, 0, 300.1]]);
    await entry('2026-03-01', [[ids.rent, 100.05, 0], [ids.bank, 0, 100.05]]);
    const later = await entry('2026-09-01', [[ids.bank, 50, 0], [ids.sales, 0, 50]]);
    const voided = await entry('2026-02-10', [[ids.bank, 7, 0], [ids.sales, 0, 7]]);
    await host.action('voidEntry', { id: voided });
    seed(host, 'journal_entries', { date: '2026-02-01', description: 'draft' });

    const tb = (await host.action('trialBalance', { as_of: '2026-06-30' })) as { rows: Row[]; totals: Row };
    expect(tb.totals).toMatchObject({ total_debit: 1407.15, total_credit: 1407.15, balance: 0 });
    expect(tb.rows.find((r) => r.code === '5121')).toMatchObject({ total_debit: 1307.1, total_credit: 100.05, balance: 1207.05 });
    expect(tb.rows.find((r) => r.code === '704')).toMatchObject({ balance: -307.1 });

    const pl = (await host.action('profitAndLoss', { from: '2026-01-01', to: '2026-06-30' })) as { rows: Row[]; totals: Row };
    expect(pl.rows.map((r) => [r.type, r.amount])).toEqual([['revenue', 307.1], ['expense', 100.05]]);
    expect(pl.totals).toMatchObject({ revenue: 307.1, expenses: 100.05, net: 207.05 });

    const bs = (await host.action('balanceSheet', { as_of: '2026-12-31' })) as { rows: Row[]; totals: Row };
    expect(bs.rows.map((r) => [r.code, r.type, r.balance])).toEqual([['5121', 'asset', 1250.05], ['4427', 'liability', 0], ['1012', 'equity', 1000]]);
    expect(bs.totals).toMatchObject({ assets: 1250.05, equity: 1250.05, period_result: 250.05, balanced: true });
    rows('accounts')[0].is_active = false; // the bank, deactivated with a balance
    const tb2 = (await host.action('trialBalance', {})) as { rows: Row[] };
    const foot = (k: string) => tb2.rows.reduce((s, r) => s + Math.round(Number(r[k]) * 100), 0);
    expect(foot('total_debit')).toBe(foot('total_credit'));
    expect(later).toBeString();
  });

  it('budget vs actual per month', async () => {
    const { host, ids, fy, entry, c } = await books();
    await entry('2026-03-01', [[ids.rent, 400, 0], [ids.bank, 0, 400]]);
    await entry('2026-04-01', [[ids.rent, 450, 0], [ids.bank, 0, 450]]);
    seed(host, 'budgets', { fiscal_year_id: fy, account_id: ids.rent, month: 3, amount: '500.00' });
    seed(host, 'budgets', { fiscal_year_id: fy, account_id: ids.rent, month: null, amount: '6000.00' });
    await entry('2026-03-05', [[ids.bank, 900, 0], [ids.sales, 0, 900]]);
    seed(host, 'budgets', { fiscal_year_id: fy, account_id: ids.sales, month: 3, amount: '1000.00' });
    const r = (await host.action('budgetVsActual', { fiscal_year_id: fy })) as { rows: Row[] };
    expect(r.rows.map((b) => [b.month, b.budget, b.actual, b.difference])).toEqual([
      [null, 6000, 850, 5150],
      [3, 500, 400, 100],
      [3, 1000, 900, 100],
    ]);
  });
});
