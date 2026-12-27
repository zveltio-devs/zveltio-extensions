import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';

// What leave does beyond plain edits, as actions (`POST /ext/hr/leave/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): the collections' permissions, column
// rules, revisions, flows and audit are a PATCH's own, and a throw rolls back
// everything the action wrote. Leave types and public holidays are plain edits
// through `/api/data`. Who may request, approve or cancel for whom is the
// engine's rules on these collections, not this file's.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const R = 'leave_requests';
const B = 'leave_balances';
// What every colleague may see of a request: who is away and when, never the type or the reason.
const A = 'leave_absences';
const D = 'leave_decisions';
const LIVE = { in: ['pending', 'approved'] };
const PAGE = 500;

async function load(host: Host, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}

const nameOf = (e: Row) => `${e.first_name} ${e.last_name}`;

/**
 * Who it is, kept beside the id so a list says it. The employee's record is read
 * as the caller: one who may request leave and not read employees leaves it empty.
 */
async function named(host: Host, employee_id: string): Promise<Row> {
  try {
    const e = await host.collections.read('employees', employee_id);
    return e ? { employee_name: nameOf(e) } : {};
  } catch (err) {
    if ((err as { status?: number }).status === 403) return {};
    throw err;
  }
}

/** Every record the filter matches, page by page. */
async function all(host: Host, collection: string, filter: Row): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: 'id', count: 'none' });
    const recs = (res.records as Row[]) ?? [];
    out.push(...recs);
    if (recs.length < PAGE) return out;
  }
}

/** A calendar date's year, read from the string: a typed date has no timezone (see `workingDays`). */
const yearOf = (iso: string) => Number.parseInt(iso.slice(0, 4), 10);
const day = (v: unknown) => String(v).slice(0, 10);
const n = (v: unknown) => Number(v ?? 0);

/**
 * Weekdays in [start, end] that are not public holidays. Walked in UTC on
 * purpose: `new Date('2026-08-17')` is UTC midnight, and reading its weekday in
 * local time asks about the previous day west of UTC — a US-hosted instance
 * then refused a Monday and charged a Saturday.
 */
export async function workingDays(host: Host, start: string, end: string): Promise<number> {
  const after = await host.collections.list('public_holidays', {
    filter: { date: { gte: start } },
    sort: 'date',
    order: 'asc',
    limit: PAGE,
    count: 'none',
  });
  const holidays = new Set(((after.records as Row[]) ?? []).map((h) => day(h.date)).filter((d) => d <= end));
  let days = 0;
  const cur = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  for (; cur <= last; cur.setUTCDate(cur.getUTCDate() + 1)) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6 && !holidays.has(cur.toISOString().slice(0, 10))) days++;
  }
  return days;
}

interface Usage {
  used_days: number;
  pending_days: number;
  left_days: number;
}

/**
 * What of a balance is used, awaits approval and is left for leave that starts
 * on `on`, from the requests charged to it. Carried days are used first; from
 * the day they expire, only those taken by leave that started before it count.
 */
function usage(b: Row, requests: Row[], on: string): Usage {
  const mine = requests.filter(
    (r) => r.employee_id === b.employee_id && r.leave_type_id === b.leave_type_id && yearOf(day(r.start_date)) === n(b.year),
  );
  const days = (rs: Row[]) => rs.reduce((sum, r) => sum + n(r.working_days), 0);
  let carried = n(b.carried_over_days);
  const expires = b.carryover_expires_at == null ? null : day(b.carryover_expires_at);
  if (carried > 0 && expires && on >= expires) {
    carried = Math.min(carried, days(mine.filter((r) => day(r.start_date) < expires)));
  }
  const used_days = days(mine.filter((r) => r.status === 'approved'));
  const pending_days = days(mine.filter((r) => r.status === 'pending'));
  return { used_days, pending_days, left_days: n(b.allocated_days) + carried - used_days - pending_days };
}

/** The live requests of a year the caller may read: a member's own, all of them for who handles leave. */
const requestsOf = async (host: Host, year: number, filter: Row = {}) =>
  (await all(host, R, { ...filter, status: LIVE, start_date: { gte: `${year}-01-01` } })).filter((r) => yearOf(day(r.start_date)) === year);

/**
 * The employees whose requests of a year the caller does not see in full: they
 * have an absence with no request to it. Their days left cannot be told, and a
 * figure computed from what is visible would be wrong.
 */
async function hidden(host: Host, year: number, requests: Row[]): Promise<Set<unknown>> {
  const seen = new Set(requests.map((r) => r.id));
  const absences = await all(host, A, { status: LIVE, start_date: { gte: `${year}-01-01` } });
  return new Set(absences.filter((a) => yearOf(day(a.start_date)) === year && !seen.has(a.request_id)).map((a) => a.employee_id));
}

async function balanceOf(host: Host, employee_id: unknown, leave_type_id: unknown, year: number) {
  const res = await host.collections.list(B, { filter: { employee_id, leave_type_id, year }, limit: 1, count: 'none' });
  return ((res.records as Row[]) ?? [])[0] ?? null;
}

/** The request's absence says the same status, without the type and the reason. */
async function setStatus(host: Host, r: Row, data: Row & { status: string }) {
  const id = r.id as string;
  const row = await host.collections.update(R, id, data, { expect: { status: [r.status as string] } });
  for (const a of await all(host, A, { request_id: id })) await host.collections.update(A, a.id as string, { status: data.status });
  return row;
}

const requestLeave: ExtensionAction = async (input, host) => {
  const d = input as Row & {
    employee_id: string;
    leave_type_id: string;
    start_date: string;
    end_date: string;
    is_half_day?: boolean;
  };
  if (d.end_date < d.start_date) throw new ActionRefusal(400, 'invalid_range', 'The end date is before the start date.');
  if (d.is_half_day && d.start_date !== d.end_date) {
    throw new ActionRefusal(400, 'invalid_half_day', 'A half day is a single day.');
  }
  const type = await load(host, 'leave_types', d.leave_type_id, 'leave_type');
  const overlap = await host.collections.list(A, {
    filter: {
      employee_id: d.employee_id,
      status: LIVE,
      start_date: { lte: d.end_date },
      end_date: { gte: d.start_date },
    },
    limit: 1,
    count: 'none',
  });
  if ((overlap.records as Row[])?.length) {
    throw new ActionRefusal(409, 'leave_overlaps', 'This employee already has leave in that range.');
  }
  const whole = await workingDays(host, d.start_date, d.end_date);
  const days = d.is_half_day && whole ? 0.5 : whole;
  if (days === 0) throw new ActionRefusal(400, 'no_working_days', 'There are no working days in that range.');
  const year = yearOf(d.start_date);
  const b = await balanceOf(host, d.employee_id, d.leave_type_id, year);
  if (!b) throw new ActionRefusal(409, 'balance_missing', 'There is no balance for this leave type and year.');
  // Counts the requests the caller sees; the approval counts them all.
  if (usage(b, await requestsOf(host, year, { employee_id: d.employee_id }), d.start_date).left_days < days) throw new ActionRefusal(409, 'insufficient_balance', 'Not enough leave left.');
  const status = type.requires_approval ? 'pending' : 'approved';
  const who = await named(host, d.employee_id);
  const row = await host.collections.insert(R, {
    ...d,
    ...who,
    working_days: days,
    status,
    ...(status === 'approved' && { approved_at: new Date().toISOString() }),
  });
  await host.collections.insert(A, {
    request_id: row.id,
    employee_id: d.employee_id,
    ...who,
    start_date: d.start_date,
    end_date: d.end_date,
    ...(d.is_half_day !== undefined && { is_half_day: d.is_half_day }),
    ...(d.half_day_period !== undefined && { half_day_period: d.half_day_period }),
    status,
  });
  return row;
};

/** Approving counts every request of the employee: whoever filed it may not have seen them all. */
const approveRequest: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const r = await load(host, R, id, 'request');
  if (r.status !== 'pending') throw new ActionRefusal(409, 'request_not_pending', 'Only a pending request can be approved.');
  const start = day(r.start_date);
  const b = await balanceOf(host, r.employee_id, r.leave_type_id, yearOf(start));
  if (!b) throw new ActionRefusal(409, 'balance_missing', 'The balance this request is charged to is gone.');
  // ponytail: two approvals of one employee in the same instant both pass; a lock on the balance would close it.
  if (usage(b, await requestsOf(host, yearOf(start), { employee_id: r.employee_id }), start).left_days < 0) {
    throw new ActionRefusal(409, 'insufficient_balance', 'Not enough leave left.');
  }
  const row = await setStatus(host, r, { status: 'approved', approved_at: new Date().toISOString() });
  await host.collections.insert(D, { request_id: id, decision: 'approved' });
  return row;
};

const rejectRequest: ExtensionAction = async (input, host) => {
  const { id, reason } = input as { id: string; reason: string };
  const r = await load(host, R, id, 'request');
  if (r.status !== 'pending') throw new ActionRefusal(409, 'request_not_pending', 'Only a pending request can be rejected.');
  const row = await setStatus(host, r, { status: 'rejected', rejection_reason: reason });
  await host.collections.insert(D, { request_id: id, decision: 'rejected', reason });
  return row;
};

const cancelRequest: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const r = await load(host, R, id, 'request');
  if (r.status !== 'pending' && r.status !== 'approved') {
    throw new ActionRefusal(409, 'request_closed', 'Only a pending or approved request can be cancelled.');
  }
  return setStatus(host, r, { status: 'cancelled' });
};

/** Change what a balance allows: the days of the year and those carried into it. */
const setBalance: ExtensionAction = async (input, host) => {
  const { id, ...d } = input as Row & { id: string };
  await load(host, B, id, 'balance');
  return host.collections.update(B, id, d);
};

/** Each balance of the year with what is used, awaits approval and is left; those the caller cannot count are left out. */
const daysLeft: ExtensionAction = async (input, host) => {
  const today = todayIn(host.timezone);
  const { year = yearOf(today) } = input as { year?: number };
  const requests = await requestsOf(host, year);
  const unseen = await hidden(host, year, requests);
  const types = new Map((await all(host, 'leave_types', {})).map((t) => [t.id, t.name]));
  const rows = (await all(host, B, { year }))
    .filter((b) => !unseen.has(b.employee_id))
    .map((b) => ({
      id: b.id,
      employee_name: b.employee_name,
      leave_type: types.get(b.leave_type_id),
      allocated_days: n(b.allocated_days),
      carried_over_days: n(b.carried_over_days),
      ...usage(b, requests, today),
    }))
    .sort((a, b) => String(a.employee_name).localeCompare(String(b.employee_name)) || String(a.leave_type).localeCompare(String(b.leave_type)));
  return { rows };
};

/** The employees a balance job covers: the ones named, or every active one. */
async function activeEmployees(host: Host, ids?: string[]) {
  return all(host, 'employees', { status: 'active', ...(ids?.length && { id: { in: ids } }) });
}

/** One balance per active employee and leave type for the year, allocated from the type; existing ones are kept. */
const initBalances: ExtensionAction = async (input, host) => {
  const { year, employee_ids } = input as { year: number; employee_ids?: string[] };
  const types = await all(host, 'leave_types', {});
  const have = new Set((await all(host, B, { year })).map((b) => `${b.employee_id}/${b.leave_type_id}`));
  let created = 0;
  for (const e of await activeEmployees(host, employee_ids)) {
    for (const t of types) {
      if (have.has(`${e.id}/${t.id}`)) continue;
      await host.collections.insert(B, { employee_id: e.id, employee_name: nameOf(e), leave_type_id: t.id, year, allocated_days: n(t.days_per_year) });
      created++;
    }
  }
  return { created };
};

/**
 * What is left of each active employee's balance in `from_year`, up to the
 * type's `max_carry_days`, becomes the next year's carried days, expiring
 * `carryover_expiry_months` into it. Running it again sets the same figure.
 * A balance it opens has the type's yearly days too: `initBalances` skips a
 * balance that exists, so it would never get them.
 */
const carryOver: ExtensionAction = async (input, host) => {
  const { from_year, employee_ids } = input as { from_year: number; employee_ids?: string[] };
  const to = from_year + 1;
  const types = new Map((await all(host, 'leave_types', {})).map((t) => [t.id, t]));
  const active = new Map((await activeEmployees(host, employee_ids)).map((e) => [e.id, nameOf(e)]));
  const requests = await requestsOf(host, from_year);
  if ((await hidden(host, from_year, requests)).size) {
    throw new ActionRefusal(403, 'requests_hidden', 'You do not see every leave request of that year, so the unused days cannot be counted.');
  }
  let processed = 0;
  for (const b of await all(host, B, { year: from_year })) {
    const t = types.get(b.leave_type_id);
    if (!active.has(b.employee_id) || !t || n(t.max_carry_days) <= 0) continue;
    const left = usage(b, requests, `${from_year}-12-31`).left_days;
    if (!(left > 0)) continue;
    const expires = new Date(Date.UTC(to, n(t.carryover_expiry_months), 1)).toISOString().slice(0, 10);
    const carry = { carried_over_days: Math.min(left, n(t.max_carry_days)), carryover_expires_at: expires };
    const next = await balanceOf(host, b.employee_id, b.leave_type_id, to);
    if (next) await host.collections.update(B, next.id as string, carry);
    else await host.collections.insert(B, { employee_id: b.employee_id, employee_name: active.get(b.employee_id), leave_type_id: b.leave_type_id, year: to, allocated_days: n(t.days_per_year), ...carry });
    processed++;
  }
  return { processed };
};

export const leaveActions = {
  requestLeave,
  approveRequest,
  rejectRequest,
  cancelRequest,
  initBalances,
  carryOver,
  setBalance,
  daysLeft,
};
