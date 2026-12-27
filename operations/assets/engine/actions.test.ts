// The asset actions over an in-memory data API that answers like the engine's:
// decimals come back as strings, and `expect` guards an update. The engine's own
// data API and its checks are tested in the engine; this proves what the
// actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { assetsActions as a, schedule } from './actions';
import jobs from './jobs';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  assets: { status: 'active', location: null, accumulated_depreciation: 0 },
  asset_depreciation: { is_posted: false },
};

const out = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v]));

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  const runs: { extension: string; action: string; input: Row }[] = [];
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const match = (r: Row, filter: Row = {}) =>
    Object.entries(filter).every(([k, v]) => {
      if (!v || typeof v !== 'object') return r[k] === v;
      const { lte, lt } = v as { lte?: string; lt?: string };
      return r[k] != null && (lt === undefined ? String(r[k]) <= String(lte) : String(r[k]) < lt);
    });
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    actions: {
      run: async (extension: string, action: string, input: Row) => {
        runs.push({ extension, action, input });
        return { id: `je-${runs.length}` };
      },
    },
    collections: {
      read: async (c: string, id: string) => {
        const r = rows(c).find((x) => x.id === id);
        return r ? out(r) : null;
      },
      list: async (c: string, q: { filter?: Row; sort?: string; order?: 'asc' | 'desc'; limit: number; page?: number }) => ({
        records: rows(c)
          .filter((r) => match(r, q.filter))
          // As the data API: without `order`, descending.
          .sort((x, y) => String(x[q.sort!]).localeCompare(String(y[q.sort!])) * (q.order === 'asc' ? 1 : -1))
          .slice(((q.page ?? 1) - 1) * q.limit, (q.page ?? 1) * q.limit)
          .map(out),
      }),
      insert: async (c: string, data: Row) => {
        const row = { id: `id-${++seq}`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return out(row);
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id)!;
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.map(String).includes(String(row[k]))) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return out(Object.assign(row, data));
      },
      delete: async () => {},
    },
  };
  return { host: host as never, rows, runs };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

const base = { code: 'A1', name: 'Van', purchase_date: '2024-02-29', purchase_cost: 1000, useful_life_years: 3, depreciation_period: 'yearly' };

describe('schedule', () => {
  it('ends on the residual value, one period a year', () => {
    const sl = schedule({ ...base, residual_value: 100, depreciation_method: 'straight_line' });
    expect(sl.map((r) => r.amount)).toEqual([300, 300, 300]);
    expect(sl.at(-1)!.book_value_after).toBe(100);
    expect(sl.map((r) => r.period_date)).toEqual(['2025-03-01', '2026-03-01', '2027-03-01']);
    const db = schedule({ ...base, residual_value: 0, depreciation_method: 'declining_balance' });
    expect(db.map((r) => r.amount)).toEqual([666.67, 222.22, 111.11]);
    expect(db.at(-1)!.book_value_after).toBe(0);
    // Life 5: double declining until straight line on the rest writes down more.
    const d5 = schedule({ ...base, useful_life_years: 5, residual_value: 0, depreciation_method: 'declining_balance' });
    expect(d5.map((r) => r.amount)).toEqual([400, 240, 144, 108, 108]);
  });

  it('by month starts the month after the purchase and spreads each year to the cent', () => {
    const m = schedule({ ...base, depreciation_period: 'monthly', residual_value: 100, depreciation_method: 'straight_line' });
    expect(m).toHaveLength(36);
    expect([m[0].period_date, m[10].period_date, m[11].period_date, m[35].period_date]).toEqual(['2024-03-31', '2025-01-31', '2025-02-28', '2027-02-28']);
    expect([m[0].amount, m[11].book_value_after, m[35].book_value_after]).toEqual([25, 700, 100]);
    const db = schedule({ ...base, purchase_date: '2024-01-31', depreciation_period: 'monthly', residual_value: 0, depreciation_method: 'declining_balance' });
    expect([db[0].period_date, db[0].amount, db[11].book_value_after, db[35].book_value_after]).toEqual(['2024-02-29', 55.56, 333.33, 0]);
  });
});

describe('assets', () => {
  it('creates the asset with its schedule and posts a period to the ledger once', async () => {
    const { host, rows, runs } = fakeHost();
    await refusal(a.createAsset({ ...base, residual_value: 1000 }, host), 'residual_too_high');
    const asset = (await a.createAsset({ ...base, residual_value: 100 }, host)) as Row;
    expect(asset.current_value).toBe('1000');
    expect(rows('asset_depreciation')).toHaveLength(3);

    const post = { id: rows('asset_depreciation')[0].id };
    await refusal(a.postDepreciation(post, host), 'accounts_missing');
    Object.assign(rows('assets')[0], { depreciation_account_id: 'e', accumulated_dep_account_id: 'c' });
    await a.postDepreciation(post, host);
    expect(runs.map((r) => r.action)).toEqual(['createEntry', 'postEntry']);
    expect(runs[0].input.lines).toEqual([
      { account_id: 'e', debit: 300, credit: 0, description: 'Depreciation expense' },
      { account_id: 'c', debit: 0, credit: 300, description: 'Accumulated depreciation' },
    ]);
    expect(runs[1].input).toEqual({ id: 'je-1' });
    const x = rows('assets')[0];
    expect([x.accumulated_depreciation, x.current_value]).toEqual([300, 700]);
    expect(rows('asset_depreciation')[0]).toMatchObject({ is_posted: true, journal_entry_id: 'je-1' });
    await refusal(a.postDepreciation(post, host), 'period_posted');
    await refusal(a.postDepreciation({ id: 'nope' }, host), 'period_not_found');
  });

  it('posts every period due by a date, for the assets that have accounts', async () => {
    const { host, rows, runs } = fakeHost();
    const accounts = { depreciation_account_id: 'e', accumulated_dep_account_id: 'c' };
    const m = { ...base, depreciation_period: 'monthly', purchase_cost: 3600 };
    await a.createAsset({ ...m, ...accounts }, host);
    const bare = (await a.createAsset({ ...m, code: 'A2', name: 'Desk' }, host)) as Row;
    await refusal(a.postDepreciationUntil({ until: '2024-05-31' }, host), 'accounts_missing');
    expect(runs).toHaveLength(0);
    expect(await a.postDepreciationUntil({ until: '2024-05-31', skip_without_accounts: true }, host)).toEqual({ posted: 3, more: false });
    expect(runs.filter((r) => r.action === 'createEntry').map((r) => r.input.date)).toEqual(['2024-03-31', '2024-04-30', '2024-05-31']);
    expect(rows('assets')[0]).toMatchObject({ accumulated_depreciation: 300, current_value: 3300 });
    expect(rows('assets')[1].accumulated_depreciation).toBe(0);
    await refusal(a.setAssetAccounts({ id: bare.id }, host), 'nothing_to_set');
    await a.setAssetAccounts({ id: bare.id, ...accounts }, host);
    expect(await a.postDepreciationUntil({ until: '2024-05-31' }, host)).toEqual({ posted: 3, more: false });
    await refusal(a.postDepreciationUntil({ until: '2024-05-31' }, host), 'nothing_due');
    // 33 periods are left on each: one run stays within its limit only by count, not by asset.
    expect(await a.postDepreciationUntil({ until: '2030-01-01' }, host)).toEqual({ posted: 66, more: false });
    expect(rows('assets').map((x) => x.current_value)).toEqual([0, 0]);
  });

  it('spreads a revalued asset over the periods left, down to its residual value', async () => {
    const { host, rows } = fakeHost();
    const asset = (await a.createAsset({ ...base, residual_value: 100, depreciation_account_id: 'e', accumulated_dep_account_id: 'c' }, host)) as Row;
    await a.postDepreciation({ id: rows('asset_depreciation')[0].id }, host);
    await a.revalueAsset({ id: asset.id, revaluation_date: '2025-06-01', new_value: 1000.01 }, host);
    expect(rows('asset_depreciation').map((r) => [r.amount, r.book_value_after])).toEqual([
      [300, 700],
      [450.01, 550],
      [450, 100],
    ]);
    await a.postDepreciationUntil({ until: '2027-03-01' }, host);
    expect(rows('assets')[0].current_value).toBe(100);
    // Written down below the residual value: nothing is left to lose, and no entry is booked.
    const low = (await a.createAsset({ ...base, code: 'A3', residual_value: 100, depreciation_account_id: 'e', accumulated_dep_account_id: 'c' }, host)) as Row;
    await a.revalueAsset({ id: low.id, revaluation_date: '2024-06-01', new_value: 50 }, host);
    expect(await a.postDepreciationUntil({ until: '2027-03-01' }, host)).toEqual({ posted: 3, more: false });
    expect(rows('assets')[1]).toMatchObject({ current_value: 50, accumulated_depreciation: 0 });
  });

  it('records transfers and revaluations with the value they replaced, and stops at disposal', async () => {
    const { host, rows } = fakeHost();
    const asset = (await a.createAsset({ ...base, location: 'HQ' }, host)) as Row;
    await a.transferAsset({ id: asset.id, to_location: 'Depot', transfer_date: '2025-01-01' }, host);
    expect(rows('asset_transfers')[0]).toMatchObject({ from_location: 'HQ', to_location: 'Depot' });
    await a.revalueAsset({ id: asset.id, revaluation_date: '2025-01-02', new_value: 1200 }, host);
    expect(rows('asset_revaluations')[0]).toMatchObject({ previous_value: 1000, new_value: 1200 });
    await a.disposeAsset({ id: asset.id, disposal_date: '2025-02-01', disposal_value: 50 }, host);
    expect(rows('assets')[0]).toMatchObject({ status: 'disposed', current_value: 0, disposal_value: 50 });
    await refusal(a.transferAsset({ id: asset.id, to_location: 'X', transfer_date: '2025-03-01' }, host), 'asset_disposed');
    await refusal(a.disposeAsset({ id: 'nope', disposal_date: '2025-03-01' }, host), 'asset_not_found');
  });

  it('closes a disposed asset in the ledger at cost when it has an asset account', async () => {
    const { host, rows, runs } = fakeHost();
    const asset = (await a.createAsset({ ...base, depreciation_account_id: 'e', accumulated_dep_account_id: 'c', asset_account_id: 'f' }, host)) as Row;
    await refusal(a.disposeAsset({ id: asset.id, disposal_date: '2025-04-01' }, host), 'accounts_missing');
    rows('assets')[0].disposal_loss_account_id = 'l';
    await a.postDepreciation({ id: rows('asset_depreciation')[0].id }, host);
    await a.disposeAsset({ id: asset.id, disposal_date: '2025-04-01' }, host);
    expect(runs.map((r) => r.action)).toEqual(['createEntry', 'postEntry', 'createEntry', 'postEntry']);
    expect(runs[2].input.lines).toEqual([
      { account_id: 'c', debit: 333.33, credit: 0, description: 'Accumulated depreciation' },
      { account_id: 'l', debit: 666.67, credit: 0, description: 'Net book value written off' },
      { account_id: 'f', debit: 0, credit: 1000, description: 'Asset at cost' },
    ]);
    expect(rows('assets')[0]).toMatchObject({ status: 'disposed', disposal_entry_id: 'je-3' });
  });
});

describe('the hourly job', () => {
  it('marks scheduled maintenance whose date has passed, and no other', async () => {
    const { host, rows } = fakeHost();
    const add = (status: string, scheduled_date: string | null) => host.collections.insert('asset_maintenance', { status, scheduled_date });
    await add('scheduled', '2020-01-31');
    await add('scheduled', '2999-01-31');
    await add('scheduled', null);
    await add('completed', '2020-01-31');
    await jobs.maintenance({}, host as never);
    expect(rows('asset_maintenance').map((m) => m.status)).toEqual(['overdue', 'scheduled', 'scheduled', 'completed']);
  });
});
