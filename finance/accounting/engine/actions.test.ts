// The accounting actions over an in-memory data API that answers like the
// engine's: a `date` comes back as an ISO timestamp, a filter applies one
// operator per field, and `expect` guards an update. The engine's own data API
// and its checks are tested in the engine; this proves what the actions ask of it.
import { afterAll, beforeAll, describe, expect, it, setSystemTime } from 'bun:test';
import { ActionRefusal, todayIn } from '@zveltio/sdk/extension';
import { accountingActions as a, advance, runDue } from './actions';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  journal_entries: { status: 'draft' },
  fiscal_years: { status: 'open' },
  accounts: { is_active: true },
  recurring_journals: { is_active: true },
};

const out = (r: Row) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00.000Z` : v]));

function matches(r: Row, filter: Row) {
  return Object.entries(filter).every(([k, cond]) => {
    if (cond === null || typeof cond !== 'object') return r[k] === cond;
    // The engine reads the first operator of a field and drops the rest.
    const [op, v] = Object.entries(cond as Row)[0];
    const x = r[k] as string;
    if (op === 'in') return (v as unknown[]).includes(x);
    if (op === 'gte') return x >= (v as string).slice(0, 10);
    if (op === 'lte') return x <= (v as string).slice(0, 10);
    throw new Error(`fake: op ${op}`);
  });
}

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    collections: {
      read: async (c: string, id: string) => {
        const r = rows(c).find((x) => x.id === id);
        return r ? out(r) : null;
      },
      list: async (c: string, q: { filter?: Row; limit?: number; page?: number; sort?: string; order?: string } = {}) => {
        const hit = rows(c).filter((r) => matches(r, q.filter ?? {}));
        if (q.order === 'desc') hit.sort((x, y) => String(y[q.sort!]).localeCompare(String(x[q.sort!])));
        const lim = q.limit ?? 100;
        const from = ((q.page ?? 1) - 1) * lim;
        return { records: hit.slice(from, from + lim).map(out) };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return out(row);
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id)!;
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          // The engine compares the record as a GET answers it: a date is a timestamp.
          if (!vs.map(String).includes(String(out(row)[k]))) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return out(Object.assign(row, data));
      },
      delete: async (c: string, id: string) => {
        tables[c] = rows(c).filter((r) => r.id !== id);
        if (c === 'journal_entries') tables.journal_lines = rows('journal_lines').filter((l) => l.entry_id !== id);
      },
    },
  };
  return { host: host as never, rows, c: host.collections };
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
  const acc = async (code: string, name: string, type: string) => String((await f.c.insert('accounts', { code, name, type })).id);
  const ids = {
    bank: await acc('5121', 'Bank', 'asset'),
    capital: await acc('1012', 'Capital', 'equity'),
    sales: await acc('704', 'Sales', 'revenue'),
    rent: await acc('612', 'Rent', 'expense'),
    vat: await acc('4427', 'VAT <collected> & "due"', 'liability'),
  };
  const fy = String((await f.c.insert('fiscal_years', { year: 2026, start_date: '2026-01-01', end_date: '2026-12-31' })).id);
  const entry = async (date: string, lines: [string, number, number][]) => {
    const e = (await a.createEntry(
      { date, description: 'x', lines: lines.map(([account_id, debit, credit]) => ({ account_id, debit, credit })) },
      f.host,
    )) as Row;
    await a.postEntry({ id: e.id }, f.host);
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
    await refusal(a.createEntry({ date: '2026-02-01', description: 'x', lines: [L(10, 0), L(0, 9.99, ids.sales)] }, host), 'unbalanced');
    await refusal(a.createEntry({ date: '2026-02-01', description: 'x', lines: [L(10.005, 0), L(10.005, 0), L(0, 20.01, ids.sales)] }, host), 'bad_amount');
    await refusal(a.createEntry({ date: '2026-02-01', description: 'x', lines: [L(0, 0), L(0, 0, ids.sales)] }, host), 'empty_entry');
    const e = (await a.createEntry({ date: '2026-02-01', description: 'x', lines: [L(0.1, 0), L(0.2, 0), L(0, 0.3, ids.sales)] }, host)) as Row;
    expect(e).toMatchObject({ status: 'draft', fiscal_year_id: fy });
    expect(rows('journal_lines')).toHaveLength(3);
  });

  it('a line in another currency takes the newest rate on or before its date; with none it is refused', async () => {
    const { host, ids, rows } = await books();
    const rate = (from_currency: string, to_currency: string, r: number, date: string) =>
      host.collections.insert('exchange_rates', { from_currency, to_currency, rate: r, date });
    const entry = (date: string, extra: Row, currency = 'eur') =>
      a.createEntry({ date, description: 'x', lines: [{ account_id: ids.bank, debit: 100, currency, ...extra }, { account_id: ids.sales, credit: 100 }] }, host);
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
    await a.updateDraft({ id: e.id, date: '2026-02-03', lines: [{ account_id: ids.bank, debit: 80, currency: 'EUR' }, { account_id: ids.sales, credit: 80 }] }, host);
    expect(line()).toMatchObject({ exchange_rate: 8, amount_foreign: 10 });
  });

  it('a line names its account and cost centre by code; an unknown code is refused and writes nothing', async () => {
    const { host, ids, rows } = await books();
    const cc = (await host.collections.insert('cost_centers', { code: 'BUC', name: 'x' })) as Row;
    const code = (id: string) => String(rows('accounts').find((r) => r.id === id)!.code);
    const lines = [{ account_id: ` ${code(ids.bank)}`, debit: 5, cost_center_id: 'BUC' }, { account_id: ids.sales, credit: 5 }];
    await a.createEntry({ date: '2026-02-01', description: 'x', lines }, host);
    expect(rows('journal_lines').map((l) => [l.account_id, l.cost_center_id])).toEqual([[ids.bank, cc.id], [ids.sales, null]]);
    await a.createRecurring({ description: 'x', frequency: 'monthly', next_run_date: '2026-02-01', lines }, host);
    expect(rows('recurring_journal_lines')[0].account_id).toBe(ids.bank);
    await refusal(a.createEntry({ date: '2026-02-01', description: 'x', lines: [{ account_id: '9999', debit: 5 }, lines[1]] }, host), 'account_not_found');
    await refusal(a.createEntry({ date: '2026-02-01', description: 'x', lines: [{ ...lines[0], cost_center_id: 'NO' }, lines[1]] }, host), 'cost_center_not_found');
    expect(rows('journal_entries')).toHaveLength(1);
  });

  it('a line names its partner by tax code, by name or by id, and its reversal names it too', async () => {
    const { host, ids, rows } = await books();
    const insert = async (over: Row) => (await host.collections.insert('partners', over)) as Row;
    const client = await insert({ name: 'Client SRL', tax_id: 'RO14399840' });
    await insert({ name: 'Ion Pop', tax_id: null });
    await insert({ name: 'Ion Pop', tax_id: null });
    const entry = (partner: string) => a.createEntry({ date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 5, partner }, { account_id: ids.sales, credit: 5 }] }, host);
    for (const ref of ['14399840', 'RO 14399840', 'Client SRL']) await entry(ref);
    expect(rows('journal_lines').filter((l) => l.partner_id === client.id && l.partner === 'Client SRL')).toHaveLength(3);
    await refusal(entry('Ion Pop'), 'partner_not_clear');
    await refusal(entry('Nimeni'), 'partner_not_found');
    const [e] = rows('journal_entries');
    await a.postEntry({ id: e?.id }, host);
    await a.voidEntry({ id: e?.id }, host);
    expect(rows('journal_lines').filter((l) => l.partner_id === client.id)).toHaveLength(4);
  });

  it('VAT booked by hand says what it is for, on its own account, with the base its rate makes', async () => {
    const { host, ids, rows } = await books();
    const lines = [{ account_id: ids.bank, debit: 121 }, { account_id: ids.sales, credit: 100 }, { account_id: ids.vat, credit: 21, vat_kind: 'sold_21' }];
    await a.createEntry({ date: '2026-02-01', description: 'x', lines }, host);
    expect(rows('journal_lines').map((l) => [l.vat_kind, l.vat_base])).toEqual([[null, null], [null, null], ['sold_21', 100]]);
    await refusal(a.createEntry({ date: '2026-02-01', description: 'x', lines: [lines[0], lines[1], { ...lines[2], vat_kind: 'bought_21' }] }, host), 'vat_account');
  });

  it('posting reads the stored lines again', async () => {
    const { host, ids, rows } = await books();
    const e = (await a.createEntry({ date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 5 }, { account_id: ids.sales, credit: 5 }] }, host)) as Row;
    rows('journal_lines')[0].debit = 6; // a line changed under the draft
    await refusal(a.postEntry({ id: e.id }, host), 'unbalanced');
    rows('journal_lines')[0].debit = 5;
    expect(await a.postEntry({ id: e.id }, host)).toMatchObject({ status: 'posted' });
    await refusal(a.postEntry({ id: e.id }, host), 'entry_not_draft');
    await refusal(a.deleteEntry({ id: e.id }, host), 'entry_not_draft');
  });

  it('a void reverses every line today and marks the original once', async () => {
    const { host, ids, entry, rows } = await books();
    const id = await entry('2026-03-01', [[ids.bank, 100, 0], [ids.sales, 0, 100]]);
    const v = (await a.voidEntry({ id }, host)) as { reversal: Row; original: Row };
    expect(v.original.status).toBe('voided');
    expect(v.reversal).toMatchObject({ status: 'posted', reference: `VOID-${id}` });
    expect(rows('journal_lines').filter((l) => l.entry_id === v.reversal.id).map((l) => [l.debit, l.credit])).toEqual([
      [0, 100],
      [100, 0],
    ]);
    await refusal(a.voidEntry({ id }, host), 'entry_not_posted');
  });

  it('a draft is edited with its lines replaced whole and balanced; a posted entry is not', async () => {
    const { host, ids, rows } = await books();
    const e = (await a.createEntry({ date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }] }, host)) as Row;
    const three = [
      { account_id: ids.bank, debit: 2 },
      { account_id: ids.rent, debit: 1 },
      { account_id: ids.sales, credit: 3 },
    ];
    await refusal(a.updateDraft({ id: e.id, lines: [{ account_id: ids.bank, debit: 2 }, { account_id: ids.sales, credit: 1 }] }, host), 'unbalanced');
    expect(await a.updateDraft({ id: e.id, description: 'y', lines: three }, host)).toMatchObject({ status: 'draft', description: 'y' });
    expect(rows('journal_lines').map((l) => [l.account_id, l.debit, l.credit])).toEqual([
      [ids.bank, 2, 0],
      [ids.rent, 1, 0],
      [ids.sales, 0, 3],
    ]);
    await a.postEntry({ id: e.id }, host);
    await refusal(a.updateDraft({ id: e.id, description: 'z' }, host), 'entry_not_draft');
    expect(rows('journal_lines')).toHaveLength(3);
  });

  it('a draft is deleted with its lines', async () => {
    const { host, ids, rows } = await books();
    const e = (await a.createEntry({ date: '2026-02-01', description: 'x', lines: [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }] }, host)) as Row;
    await a.deleteEntry({ id: e.id }, host);
    expect(rows('journal_entries')).toHaveLength(0);
    expect(rows('journal_lines')).toHaveLength(0);
  });
});

describe('fiscal years', () => {
  it('a year with a draft in it does not close; a closed year takes no entry', async () => {
    const { host, ids, fy, entry, c } = await books();
    await c.insert('journal_entries', { date: '2027-03-01', description: 'next year draft' }); // after the year: not in it
    const draft = await c.insert('journal_entries', { date: '2026-05-01', description: 'draft' });
    await refusal(a.closeFiscalYear({ id: fy }, host), 'drafts_in_year');
    await a.deleteEntry({ id: draft.id }, host);
    const id = await entry('2026-06-01', [[ids.bank, 1, 0], [ids.sales, 0, 1]]);
    expect(await a.closeFiscalYear({ id: fy }, host)).toMatchObject({ status: 'closed' });
    await refusal(a.closeFiscalYear({ id: fy }, host), 'year_not_open');
    await refusal(a.createEntry({ date: '2026-07-01', description: 'x', lines: [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }] }, host), 'year_closed');
    await refusal(a.voidEntry({ id }, host), 'year_closed');
  });
});

describe('fiscal years overlap and storno', () => {
  it('refuses a date two years cover', async () => {
    const { host, ids, c } = await books();
    await c.insert('fiscal_years', { year: 2027, start_date: '2026-07-01', end_date: '2027-06-30' });
    const lines = [{ account_id: ids.bank, debit: 1 }, { account_id: ids.sales, credit: 1 }];
    await refusal(a.createEntry({ date: '2026-08-01', description: 'x', lines }, host), 'overlapping_years');
    expect(await a.createEntry({ date: '2026-03-01', description: 'x', lines }, host)).toMatchObject({ status: 'draft' });
  });

  it('voids an entry of a closed year with a reversal in the open year', async () => {
    const f = fakeHost();
    const acc = async (code: string, type: string) => String((await f.c.insert('accounts', { code, name: code, type })).id);
    const bank = await acc('5121', 'asset');
    const sales = await acc('704', 'revenue');
    const now = Number(todayIn('UTC').slice(0, 4));
    const old = await f.c.insert('fiscal_years', { year: now - 1, start_date: `${now - 1}-01-01`, end_date: `${now - 1}-12-31` });
    const open = await f.c.insert('fiscal_years', { year: now, start_date: `${now}-01-01`, end_date: `${now}-12-31` });
    const e = (await a.createEntry(
      { date: `${now - 1}-06-01`, description: 'x', lines: [{ account_id: bank, debit: 5 }, { account_id: sales, credit: 5 }] },
      f.host,
    )) as Row;
    await a.postEntry({ id: e.id }, f.host);
    await a.closeFiscalYear({ id: old.id }, f.host);
    const { reversal, original } = (await a.voidEntry({ id: e.id }, f.host)) as { reversal: Row; original: Row };
    expect(original).toMatchObject({ status: 'voided' });
    expect(reversal).toMatchObject({ status: 'posted', fiscal_year_id: open.id });
    expect(String(reversal.date).slice(0, 10)).toBe(todayIn('UTC'));
  });
});

describe('recurring', () => {
  it('a run books the due date once and moves the schedule on', async () => {
    const { host, ids, rows } = await books();
    const r = (await a.createRecurring(
      { description: 'Rent', frequency: 'monthly', next_run_date: '2026-01-31', end_date: '2026-03-15', lines: [{ account_id: ids.rent, debit: 500 }, { account_id: ids.bank, credit: 500 }] },
      host,
    )) as Row;
    const e = (await a.runRecurring({ id: r.id }, host)) as Row;
    expect(e).toMatchObject({ status: 'draft', date: '2026-01-31T00:00:00.000Z' });
    expect(rows('recurring_journals')[0]).toMatchObject({ next_run_date: '2026-02-28', last_run_date: '2026-01-31', is_active: true });
    await a.runRecurring({ id: r.id }, host);
    expect(rows('recurring_journals')[0]).toMatchObject({ is_active: false });
    await refusal(a.runRecurring({ id: r.id }, host), 'template_inactive');
    expect(rows('journal_lines')).toHaveLength(4);
  });

  it('a template keeps the cost centre of a line, and its entries carry it', async () => {
    const { host, ids, rows } = await books();
    const cc = (await host.collections.insert('cost_centers', { code: 'BUC', name: 'x' })) as Row;
    const lines = [{ account_id: ids.rent, debit: 500, cost_center_id: 'BUC' }, { account_id: ids.bank, credit: 500 }];
    const r = (await a.createRecurring({ description: 'Rent', frequency: 'monthly', next_run_date: '2026-01-31', lines }, host)) as Row;
    await a.runRecurring({ id: r.id }, host);
    expect(rows('journal_lines').map((l) => l.cost_center_id)).toEqual([cc.id, null]);
  });

  it('the scheduled run books what is due from the templates that ask for it, and says why it could not', async () => {
    const { host, ids, rows, c } = await books();
    const year = todayIn('UTC').slice(0, 4);
    const today = todayIn('UTC');
    const back = new Date(Date.parse(today) - 14 * 86_400_000).toISOString().slice(0, 10);
    if (!rows('fiscal_years').some((y) => y.year === Number(year))) await c.insert('fiscal_years', { year: Number(year), start_date: `${year}-01-01`, end_date: `${year}-12-31` });
    const make = async (description: string, automatic: string | undefined, next_run_date: string) =>
      (await a.createRecurring({ description, frequency: 'weekly', next_run_date, automatic, lines: [{ account_id: ids.rent, debit: 5 }, { account_id: ids.bank, credit: 5 }] }, host)) as Row;
    await make('by hand', undefined, back);
    await make('drafts', 'draft', today);
    const post = await make('posts', 'post', back);
    await make('later', 'post', advance(today, 'daily'));
    const closed = (await c.insert('fiscal_years', { year: 2001, start_date: '2001-01-01', end_date: '2001-12-31', status: 'closed' })) as Row;
    const stuck = await make('stuck', 'post', '2001-05-05');
    expect(await runDue(host)).toEqual({ made: 4 });
    const of = (d: string) => rows('journal_entries').filter((e) => e.description === d);
    expect(of('drafts').map((e) => [e.date, e.status])).toEqual([[today, 'draft']]);
    // One entry per missed week, today's included.
    expect(of('posts').map((e) => [e.date, e.status])).toEqual([back, advance(back, 'weekly'), today].map((x) => [x, 'posted']));
    expect(rows('recurring_journals').find((r) => r.id === post.id)).toMatchObject({ next_run_date: advance(today, 'weekly'), last_error: null });
    expect(of('stuck')).toEqual([]);
    expect(rows('recurring_journals').find((r) => r.id === stuck.id)).toMatchObject({ next_run_date: '2001-05-05', last_error: 'Fiscal year 2001 is closed; date the entry outside it.' });
    expect(await runDue(host)).toEqual({ made: 0 });
    // Turned off, it is left alone and its message goes.
    await a.automateRecurring({ id: stuck.id, automatic: 'by_hand' }, host);
    await c.update('fiscal_years', String(closed.id), { status: 'open' });
    expect(await runDue(host)).toEqual({ made: 0 });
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
    const { host, ids, entry, c, rows } = await books();
    await entry('2026-01-02', [[ids.bank, 1000, 0], [ids.capital, 0, 1000]]);
    await entry('2026-02-01', [[ids.bank, 300.1, 0], [ids.sales, 0, 300.1]]);
    await entry('2026-03-01', [[ids.rent, 100.05, 0], [ids.bank, 0, 100.05]]);
    const later = await entry('2026-09-01', [[ids.bank, 50, 0], [ids.sales, 0, 50]]);
    const voided = await entry('2026-02-10', [[ids.bank, 7, 0], [ids.sales, 0, 7]]);
    await a.voidEntry({ id: voided }, host);
    await c.insert('journal_entries', { date: '2026-02-01', description: 'draft' });

    const tb = (await a.trialBalance({ as_of: '2026-06-30' }, host)) as { rows: Row[]; totals: Row };
    expect(tb.totals).toMatchObject({ total_debit: 1407.15, total_credit: 1407.15, balance: 0 });
    expect(tb.rows.find((r) => r.code === '5121')).toMatchObject({ total_debit: 1307.1, total_credit: 100.05, balance: 1207.05 });
    expect(tb.rows.find((r) => r.code === '704')).toMatchObject({ balance: -307.1 });

    const pl = (await a.profitAndLoss({ from: '2026-01-01', to: '2026-06-30' }, host)) as { rows: Row[]; totals: Row };
    expect(pl.rows.map((r) => [r.type, r.amount])).toEqual([['revenue', 307.1], ['expense', 100.05]]);
    expect(pl.totals).toMatchObject({ revenue: 307.1, expenses: 100.05, net: 207.05 });

    const bs = (await a.balanceSheet({ as_of: '2026-12-31' }, host)) as { rows: Row[]; totals: Row };
    expect(bs.rows.map((r) => [r.code, r.type, r.balance])).toEqual([['5121', 'asset', 1250.05], ['4427', 'liability', 0], ['1012', 'equity', 1000]]);
    expect(bs.totals).toMatchObject({ assets: 1250.05, equity: 1250.05, period_result: 250.05, balanced: true });
    rows('accounts')[0].is_active = false; // the bank, deactivated with a balance
    const tb2 = (await a.trialBalance({}, host)) as { rows: Row[] };
    const foot = (k: string) => tb2.rows.reduce((s, r) => s + Math.round(Number(r[k]) * 100), 0);
    expect(foot('total_debit')).toBe(foot('total_credit'));
    expect(later).toBeString();
  });

  it('budget vs actual per month', async () => {
    const { host, ids, fy, entry, c } = await books();
    await entry('2026-03-01', [[ids.rent, 400, 0], [ids.bank, 0, 400]]);
    await entry('2026-04-01', [[ids.rent, 450, 0], [ids.bank, 0, 450]]);
    await c.insert('budgets', { fiscal_year_id: fy, account_id: ids.rent, month: 3, amount: '500.00' });
    await c.insert('budgets', { fiscal_year_id: fy, account_id: ids.rent, month: null, amount: '6000.00' });
    await entry('2026-03-05', [[ids.bank, 900, 0], [ids.sales, 0, 900]]);
    await c.insert('budgets', { fiscal_year_id: fy, account_id: ids.sales, month: 3, amount: '1000.00' });
    const r = (await a.budgetVsActual({ fiscal_year_id: fy }, host)) as { rows: Row[] };
    expect(r.rows.map((b) => [b.month, b.budget, b.actual, b.difference])).toEqual([
      [null, 6000, 850, 5150],
      [3, 500, 400, 100],
      [3, 1000, 900, 100],
    ]);
  });
});
