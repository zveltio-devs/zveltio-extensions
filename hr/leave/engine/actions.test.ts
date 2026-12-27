// The leave actions over an in-memory data API: the filter operators they use
// (eq, in, lte, gte), `expect` on update, and paging. The engine's own data API
// and its checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { leaveActions as a } from './actions';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  leave_balances: { allocated_days: 0, carried_over_days: 0 },
  leave_requests: { status: 'pending', is_half_day: false },
};

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const match = (r: Row, filter: Row) =>
    Object.entries(filter).every(([k, cond]) => {
      if (cond === null || typeof cond !== 'object') return r[k] === cond;
      const [op, v] = Object.entries(cond)[0] as [string, unknown];
      const x = r[k] as string;
      if (op === 'in') return (v as unknown[]).includes(r[k]);
      if (op === 'lte') return x <= (v as string);
      if (op === 'gte') return x >= (v as string);
      throw new Error(`op ${op}`);
    });
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    collections: {
      read: async (c: string, id: string) => rows(c).find((r) => r.id === id) ?? null,
      list: async (c: string, q: { filter?: Row; sort?: string; order?: 'asc' | 'desc'; limit?: number; page?: number } = {}) => {
        let out = rows(c).filter((r) => match(r, q.filter ?? {}));
        // As the data API: without `order`, descending.
        if (q.sort) out = [...out].sort((x, y) => String(x[q.sort!]).localeCompare(String(y[q.sort!])) * (q.order === 'asc' ? 1 : -1));
        const lim = q.limit ?? 100;
        const from = ((q.page ?? 1) - 1) * lim;
        return { records: out.slice(from, from + lim) };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `00000000-0000-0000-0000-${String(++seq).padStart(12, '0')}`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return row;
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id);
        if (!row) throw new ActionRefusal(404, 'not_found', '');
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.map(String).includes(String(row[k]))) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return Object.assign(row, data);
      },
      delete: async () => {},
    },
  };
  return { host, rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(ActionRefusal);
  expect((e as ActionRefusal).code).toBe(code);
};

const EMP = '10000000-0000-0000-0000-000000000001';

/** One active employee, one leave type and its 2026 balance. */
async function setup(requires_approval = true) {
  const f = fakeHost();
  f.rows('employees').push({ id: EMP, status: 'active', first_name: 'Ana', last_name: 'Pop' }, { id: 'gone', status: 'terminated' });
  const type = await f.host.collections.insert('leave_types', {
    name: 'Annual',
    code: 'CO',
    days_per_year: 21,
    requires_approval,
    max_carry_days: 5,
    carryover_expiry_months: 3,
  });
  await a.initBalances({ year: 2026 }, f.host);
  const balance = () => f.rows('leave_balances').find((b) => b.year === 2026)!;
  const left = async () => ((await a.daysLeft({ year: 2026 }, f.host)) as { rows: Row[] }).rows[0];
  return { ...f, type, balance, left };
}

// 2026-08-17 is a Monday; 2026-08-21 a Friday.
const week = (type: Row, extra: Row = {}) => ({
  employee_id: EMP,
  leave_type_id: type.id,
  start_date: '2026-08-17',
  end_date: '2026-08-23',
  ...extra,
});

describe('hr/leave actions', () => {
  it('initBalances allocates each active employee once per type', async () => {
    const { host, rows, balance } = await setup();
    expect(rows('leave_balances')).toHaveLength(1);
    expect(balance()).toMatchObject({ employee_id: EMP, allocated_days: 21 });
    expect(await a.initBalances({ year: 2026 }, host)).toEqual({ created: 0 });
  });

  it('requestLeave counts weekdays less holidays and holds them pending', async () => {
    const { host, rows, type, left } = await setup();
    await host.collections.insert('public_holidays', { date: '2026-08-15', name: 'Sat holiday' });
    await host.collections.insert('public_holidays', { date: '2026-08-19', name: 'Wed holiday' });
    const r = await a.requestLeave(week(type), host);
    expect(r).toMatchObject({ status: 'pending', working_days: 4 });
    expect(await left()).toMatchObject({ pending_days: 4, used_days: 0 });
    await refusal(a.requestLeave(week(type, { start_date: '2026-08-21', end_date: '2026-08-24' }), host), 'leave_overlaps');
    expect(rows('leave_requests')).toHaveLength(1);
  });

  it('requestLeave refuses a bad range, a weekend, a long half day and an overdraft', async () => {
    const { host, type } = await setup();
    await refusal(a.requestLeave(week(type, { end_date: '2026-08-16' }), host), 'invalid_range');
    await refusal(a.requestLeave(week(type, { start_date: '2026-08-22' }), host), 'no_working_days');
    await refusal(a.requestLeave(week(type, { is_half_day: true }), host), 'invalid_half_day');
    await refusal(a.requestLeave(week(type, { end_date: '2026-09-30' }), host), 'insufficient_balance');
    await refusal(a.requestLeave(week(type, { start_date: '2027-01-04', end_date: '2027-01-04' }), host), 'balance_missing');
  });

  it('a half day costs half a day; a type without approval is used at once', async () => {
    const { host, type, left } = await setup(false);
    const r = await a.requestLeave(week(type, { end_date: '2026-08-17', is_half_day: true }), host);
    expect(r).toMatchObject({ status: 'approved', working_days: 0.5 });
    expect(await left()).toMatchObject({ used_days: 0.5, pending_days: 0 });
  });

  it('approve moves pending to used; reject and cancel give the days back', async () => {
    const { host, rows, type, left } = await setup();
    const r = await a.requestLeave(week(type), host);
    await a.approveRequest({ id: r.id }, host);
    expect(await left()).toMatchObject({ used_days: 5, pending_days: 0 });
    await refusal(a.approveRequest({ id: r.id }, host), 'request_not_pending');
    await a.cancelRequest({ id: r.id }, host);
    expect(await left()).toMatchObject({ used_days: 0, pending_days: 0 });
    await refusal(a.cancelRequest({ id: r.id }, host), 'request_closed');

    const r2 = await a.requestLeave(week(type), host);
    await a.rejectRequest({ id: r2.id, reason: 'busy' }, host);
    expect(await left()).toMatchObject({ used_days: 0, pending_days: 0 });
  });

  it('colleagues see the absence, never the type or the reason', async () => {
    const { host, rows, type } = await setup();
    const r = await a.requestLeave(week(type, { reason: 'surgery' }), host);
    const [away] = rows('leave_absences');
    expect(away).toMatchObject({ request_id: r.id, employee_id: EMP, employee_name: 'Ana Pop', start_date: '2026-08-17', status: 'pending' });
    expect(JSON.stringify(away)).not.toContain('surgery');
    expect(JSON.stringify(away)).not.toContain(type.id as string);
    await a.approveRequest({ id: r.id }, host);
    expect(away.status).toBe('approved');
    expect(rows('leave_decisions')).toMatchObject([{ request_id: r.id, decision: 'approved' }]);
    await a.cancelRequest({ id: r.id }, host);
    expect(away.status).toBe('cancelled');
  });

  it('who does not see a request is given no figure for that employee, and cannot carry over', async () => {
    const { host, type, left } = await setup();
    await a.requestLeave(week(type), host);
    const list = host.collections.list;
    host.collections.list = async (c, q) => (c === 'leave_requests' ? { records: [] } : list(c, q));
    expect(await left()).toBeUndefined();
    await refusal(a.carryOver({ from_year: 2026 }, host), 'requests_hidden');
  });

  it('an approval counts the requests the one who filed it could not see', async () => {
    const { host, type } = await setup();
    const list = host.collections.list;
    await a.requestLeave(week(type), host);
    host.collections.list = async (c, q) => (c === 'leave_requests' ? { records: [] } : list(c, q));
    const r = await a.requestLeave(week(type, { start_date: '2026-09-01', end_date: '2026-09-28' }), host); // 20 days
    host.collections.list = list;
    await refusal(a.approveRequest({ id: r.id }, host), 'insufficient_balance');
  });

  it('carryOver carries what is left, capped, and is repeatable', async () => {
    const { host, rows, type } = await setup();
    const r = await a.requestLeave(week(type), host);
    await a.approveRequest({ id: r.id }, host);
    expect(await a.carryOver({ from_year: 2026 }, host)).toEqual({ processed: 1 });
    expect(await a.carryOver({ from_year: 2026 }, host)).toEqual({ processed: 1 });
    const next = rows('leave_balances').filter((b) => b.year === 2027);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ allocated_days: 21, carried_over_days: 5, carryover_expires_at: '2027-04-01' });
  });

  it('carried days expire: only those taken before count from then on', async () => {
    const { host, rows, type, balance } = await setup(false);
    Object.assign(balance(), { allocated_days: 3, carried_over_days: 5, carryover_expires_at: '2026-04-01' });
    const on = (start_date: string, end_date = start_date) => a.requestLeave(week(type, { start_date, end_date }), host);
    await on('2026-03-30', '2026-03-31'); // 2 of the 5 carried
    await on('2026-04-06', '2026-04-08'); // the year's own 3
    await refusal(on('2026-04-09'), 'insufficient_balance');
    // Still before the expiry: the other carried days are there.
    await on('2026-03-23', '2026-03-25');
    await refusal(on('2026-04-09'), 'insufficient_balance');
    // Nothing expired is carried into the next year.
    balance().allocated_days = 4;
    await a.carryOver({ from_year: 2026 }, host);
    expect(rows('leave_balances').find((b) => b.year === 2027)).toMatchObject({ carried_over_days: 1 });
  });

  it('says whose the request and the balance are, unless employees may not be read', async () => {
    const { host, rows, type } = await setup();
    expect(rows('leave_balances')[0]).toMatchObject({ employee_name: 'Ana Pop' });
    expect(await a.requestLeave(week(type), host)).toMatchObject({ employee_name: 'Ana Pop' });
    const read = host.collections.read;
    host.collections.read = async (c: string, id: string) => {
      if (c === 'employees') throw Object.assign(new Error('no'), { status: 403 });
      return read(c, id);
    };
    const r = await a.requestLeave(week(type, { start_date: '2026-08-24', end_date: '2026-08-24' }), host);
    expect('employee_name' in (r as Row)).toBe(false);
  });
});
