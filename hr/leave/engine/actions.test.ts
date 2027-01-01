// The leave actions on `testHost`. The engine's own data API and its checks are
// tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { reading, seed, through, uid } from '../../../testing/seed';
import { ActionRefusal, type HostCollections } from '@zveltio/sdk/extension';
import { leaveActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost() {
  // What the caller may not read: set in a test.
  let change: (c: HostCollections) => Partial<HostCollections> = () => ({});
  const host = reading(testHost({ dir: new URL('..', import.meta.url), actions: through(a, (c) => change(c)) }));
  return { host, rows: host.rows, see: (f: typeof change) => void (change = f) };
}

/** A caller whose row rules show no leave request. */
const noRequests = (c: HostCollections): Partial<HostCollections> => ({
  list: async (name, q) => (name === 'leave_requests' ? { records: [] } : c.list(name, q)) as never,
});

const refusal = async (p: Promise<unknown>, code: string) => {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(ActionRefusal);
  expect((e as ActionRefusal).code).toBe(code);
};

const EMP = uid('ana');

/** One active employee, one leave type and its 2026 balance. */
async function setup(requires_approval = true) {
  const f = fakeHost();
  f.rows('employees').push({ id: EMP, status: 'active', first_name: 'Ana', last_name: 'Pop' }, { id: uid('gone'), status: 'terminated' });
  const type = seed(f.host, 'leave_types', {
    name: 'Annual',
    code: 'CO',
    days_per_year: 21,
    requires_approval,
    max_carry_days: 5,
    carryover_expiry_months: 3,
  });
  await f.host.action('initBalances', { year: 2026 });
  const balance = () => f.rows('leave_balances').find((b) => b.year === 2026)!;
  const left = async () => ((await f.host.action('daysLeft', { year: 2026 })) as { rows: Row[] }).rows[0];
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
    expect(await host.action('initBalances', { year: 2026 })).toEqual({ created: 0 });
  });

  it('requestLeave counts weekdays less holidays and holds them pending', async () => {
    const { host, rows, type, left } = await setup();
    seed(host, 'public_holidays', { date: '2026-08-15', name: 'Sat holiday' });
    seed(host, 'public_holidays', { date: '2026-08-19', name: 'Wed holiday' });
    const r = await host.action('requestLeave', week(type));
    expect(r).toMatchObject({ status: 'pending', working_days: 4 });
    expect(await left()).toMatchObject({ pending_days: 4, used_days: 0 });
    await refusal(host.action('requestLeave', week(type, { start_date: '2026-08-21', end_date: '2026-08-24' })), 'leave_overlaps');
    expect(rows('leave_requests')).toHaveLength(1);
  });

  it('requestLeave refuses a bad range, a weekend, a long half day and an overdraft', async () => {
    const { host, type } = await setup();
    await refusal(host.action('requestLeave', week(type, { end_date: '2026-08-16' })), 'invalid_range');
    await refusal(host.action('requestLeave', week(type, { start_date: '2026-08-22' })), 'no_working_days');
    await refusal(host.action('requestLeave', week(type, { is_half_day: true })), 'invalid_half_day');
    await refusal(host.action('requestLeave', week(type, { end_date: '2026-09-30' })), 'insufficient_balance');
    await refusal(host.action('requestLeave', week(type, { start_date: '2027-01-04', end_date: '2027-01-04' })), 'balance_missing');
  });

  it('a half day costs half a day; a type without approval is used at once', async () => {
    const { host, type, left } = await setup(false);
    const r = await host.action('requestLeave', week(type, { end_date: '2026-08-17', is_half_day: true }));
    expect(r).toMatchObject({ status: 'approved', working_days: 0.5 });
    expect(await left()).toMatchObject({ used_days: 0.5, pending_days: 0 });
  });

  it('approve moves pending to used; reject and cancel give the days back', async () => {
    const { host, rows, type, left } = await setup();
    const r = await host.action('requestLeave', week(type));
    await host.action('approveRequest', { id: r.id });
    expect(await left()).toMatchObject({ used_days: 5, pending_days: 0 });
    await refusal(host.action('approveRequest', { id: r.id }), 'request_not_pending');
    await host.action('cancelRequest', { id: r.id });
    expect(await left()).toMatchObject({ used_days: 0, pending_days: 0 });
    await refusal(host.action('cancelRequest', { id: r.id }), 'request_closed');

    const r2 = await host.action('requestLeave', week(type));
    await host.action('rejectRequest', { id: r2.id, reason: 'busy' });
    expect(await left()).toMatchObject({ used_days: 0, pending_days: 0 });
  });

  it('colleagues see the absence, never the type or the reason', async () => {
    const { host, rows, type } = await setup();
    const r = await host.action('requestLeave', week(type, { reason: 'surgery' }));
    const [away] = rows('leave_absences');
    expect(away).toMatchObject({ request_id: r.id, employee_id: EMP, employee_name: 'Ana Pop', start_date: '2026-08-17', status: 'pending' });
    expect(JSON.stringify(away)).not.toContain('surgery');
    expect(JSON.stringify(away)).not.toContain(type.id as string);
    await host.action('approveRequest', { id: r.id });
    expect(away.status).toBe('approved');
    expect(rows('leave_decisions')).toMatchObject([{ request_id: r.id, decision: 'approved' }]);
    await host.action('cancelRequest', { id: r.id });
    expect(away.status).toBe('cancelled');
  });

  it('who does not see a request is given no figure for that employee, and cannot carry over', async () => {
    const { host, type, left, see } = await setup();
    await host.action('requestLeave', week(type));
    see(noRequests);
    expect(await left()).toBeUndefined();
    await refusal(host.action('carryOver', { from_year: 2026 }), 'requests_hidden');
  });

  it('an approval counts the requests the one who filed it could not see', async () => {
    const { host, type, see } = await setup();
    await host.action('requestLeave', week(type));
    see(noRequests);
    const r = await host.action('requestLeave', week(type, { start_date: '2026-09-01', end_date: '2026-09-28' })); // 20 days
    see(() => ({}));
    await refusal(host.action('approveRequest', { id: r.id }), 'insufficient_balance');
  });

  it('carryOver carries what is left, capped, and is repeatable', async () => {
    const { host, rows, type } = await setup();
    const r = await host.action('requestLeave', week(type));
    await host.action('approveRequest', { id: r.id });
    expect(await host.action('carryOver', { from_year: 2026 })).toEqual({ processed: 1 });
    expect(await host.action('carryOver', { from_year: 2026 })).toEqual({ processed: 1 });
    const next = rows('leave_balances').filter((b) => b.year === 2027);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ allocated_days: 21, carried_over_days: 5, carryover_expires_at: '2027-04-01' });
  });

  it('carried days expire: only those taken before count from then on', async () => {
    const { host, rows, type, balance } = await setup(false);
    Object.assign(balance(), { allocated_days: 3, carried_over_days: 5, carryover_expires_at: '2026-04-01' });
    const on = (start_date: string, end_date = start_date) => host.action('requestLeave', week(type, { start_date, end_date }));
    await on('2026-03-30', '2026-03-31'); // 2 of the 5 carried
    await on('2026-04-06', '2026-04-08'); // the year's own 3
    await refusal(on('2026-04-09'), 'insufficient_balance');
    // Still before the expiry: the other carried days are there.
    await on('2026-03-23', '2026-03-25');
    await refusal(on('2026-04-09'), 'insufficient_balance');
    // Nothing expired is carried into the next year.
    balance().allocated_days = 4;
    await host.action('carryOver', { from_year: 2026 });
    expect(rows('leave_balances').find((b) => b.year === 2027)).toMatchObject({ carried_over_days: 1 });
  });

  it('says whose the request and the balance are, unless employees may not be read', async () => {
    const { host, rows, type, see } = await setup();
    expect(rows('leave_balances')[0]).toMatchObject({ employee_name: 'Ana Pop' });
    expect(await host.action('requestLeave', week(type))).toMatchObject({ employee_name: 'Ana Pop' });
    see((c) => ({
      read: async (name, id) => {
        if (name === 'employees') throw Object.assign(new Error('no'), { status: 403 });
        return c.read(name, id) as never;
      },
    }));
    const r = await host.action('requestLeave', week(type, { start_date: '2026-08-24', end_date: '2026-08-24' }));
    expect((r as Row).employee_name).toBeNull();
  });
});
