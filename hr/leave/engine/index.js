// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/dates.ts
function todayIn(timeZone, now = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/actions.ts
var R = "leave_requests";
var B = "leave_balances";
var A = "leave_absences";
var D = "leave_decisions";
var LIVE = { in: ["pending", "approved"] };
var PAGE = 500;
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}
var nameOf = (e) => `${e.first_name} ${e.last_name}`;
async function named(host, employee_id) {
  try {
    const e = await host.collections.read("employees", employee_id);
    return e ? { employee_name: nameOf(e) } : {};
  } catch (err) {
    if (err.status === 403)
      return {};
    throw err;
  }
}
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: "id", count: "none" });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
var yearOf = (iso) => Number.parseInt(iso.slice(0, 4), 10);
var day = (v) => String(v).slice(0, 10);
var n = (v) => Number(v ?? 0);
async function workingDays(host, start, end) {
  const after = await host.collections.list("public_holidays", {
    filter: { date: { gte: start } },
    sort: "date",
    order: "asc",
    limit: PAGE,
    count: "none"
  });
  const holidays = new Set((after.records ?? []).map((h) => day(h.date)).filter((d) => d <= end));
  let days = 0;
  const cur = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  for (;cur <= last; cur.setUTCDate(cur.getUTCDate() + 1)) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6 && !holidays.has(cur.toISOString().slice(0, 10)))
      days++;
  }
  return days;
}
function usage(b, requests, on) {
  const mine = requests.filter((r) => r.employee_id === b.employee_id && r.leave_type_id === b.leave_type_id && yearOf(day(r.start_date)) === n(b.year));
  const days = (rs) => rs.reduce((sum, r) => sum + n(r.working_days), 0);
  let carried = n(b.carried_over_days);
  const expires = b.carryover_expires_at == null ? null : day(b.carryover_expires_at);
  if (carried > 0 && expires && on >= expires) {
    carried = Math.min(carried, days(mine.filter((r) => day(r.start_date) < expires)));
  }
  const used_days = days(mine.filter((r) => r.status === "approved"));
  const pending_days = days(mine.filter((r) => r.status === "pending"));
  return { used_days, pending_days, left_days: n(b.allocated_days) + carried - used_days - pending_days };
}
var requestsOf = async (host, year, filter = {}) => (await all(host, R, { ...filter, status: LIVE, start_date: { gte: `${year}-01-01` } })).filter((r) => yearOf(day(r.start_date)) === year);
async function hidden(host, year, requests) {
  const seen = new Set(requests.map((r) => r.id));
  const absences = await all(host, A, { status: LIVE, start_date: { gte: `${year}-01-01` } });
  return new Set(absences.filter((a) => yearOf(day(a.start_date)) === year && !seen.has(a.request_id)).map((a) => a.employee_id));
}
async function balanceOf(host, employee_id, leave_type_id, year) {
  const res = await host.collections.list(B, { filter: { employee_id, leave_type_id, year }, limit: 1, count: "none" });
  return (res.records ?? [])[0] ?? null;
}
async function setStatus(host, r, data) {
  const id = r.id;
  const row = await host.collections.update(R, id, data, { expect: { status: [r.status] } });
  for (const a of await all(host, A, { request_id: id }))
    await host.collections.update(A, a.id, { status: data.status });
  return row;
}
var requestLeave = async (input, host) => {
  const d = input;
  if (d.end_date < d.start_date)
    throw new ActionRefusal(400, "invalid_range", "The end date is before the start date.");
  if (d.is_half_day && d.start_date !== d.end_date) {
    throw new ActionRefusal(400, "invalid_half_day", "A half day is a single day.");
  }
  const type = await load(host, "leave_types", d.leave_type_id, "leave_type");
  const overlap = await host.collections.list(A, {
    filter: {
      employee_id: d.employee_id,
      status: LIVE,
      start_date: { lte: d.end_date },
      end_date: { gte: d.start_date }
    },
    limit: 1,
    count: "none"
  });
  if (overlap.records?.length) {
    throw new ActionRefusal(409, "leave_overlaps", "This employee already has leave in that range.");
  }
  const whole = await workingDays(host, d.start_date, d.end_date);
  const days = d.is_half_day && whole ? 0.5 : whole;
  if (days === 0)
    throw new ActionRefusal(400, "no_working_days", "There are no working days in that range.");
  const year = yearOf(d.start_date);
  const b = await balanceOf(host, d.employee_id, d.leave_type_id, year);
  if (!b)
    throw new ActionRefusal(409, "balance_missing", "There is no balance for this leave type and year.");
  if (usage(b, await requestsOf(host, year, { employee_id: d.employee_id }), d.start_date).left_days < days)
    throw new ActionRefusal(409, "insufficient_balance", "Not enough leave left.");
  const status = type.requires_approval ? "pending" : "approved";
  const who = await named(host, d.employee_id);
  const row = await host.collections.insert(R, {
    ...d,
    ...who,
    working_days: days,
    status,
    ...status === "approved" && { approved_at: new Date().toISOString() }
  });
  await host.collections.insert(A, {
    request_id: row.id,
    employee_id: d.employee_id,
    ...who,
    start_date: d.start_date,
    end_date: d.end_date,
    ...d.is_half_day !== undefined && { is_half_day: d.is_half_day },
    ...d.half_day_period !== undefined && { half_day_period: d.half_day_period },
    status
  });
  return row;
};
var approveRequest = async (input, host) => {
  const { id } = input;
  const r = await load(host, R, id, "request");
  if (r.status !== "pending")
    throw new ActionRefusal(409, "request_not_pending", "Only a pending request can be approved.");
  const start = day(r.start_date);
  const b = await balanceOf(host, r.employee_id, r.leave_type_id, yearOf(start));
  if (!b)
    throw new ActionRefusal(409, "balance_missing", "The balance this request is charged to is gone.");
  if (usage(b, await requestsOf(host, yearOf(start), { employee_id: r.employee_id }), start).left_days < 0) {
    throw new ActionRefusal(409, "insufficient_balance", "Not enough leave left.");
  }
  const row = await setStatus(host, r, { status: "approved", approved_at: new Date().toISOString() });
  await host.collections.insert(D, { request_id: id, decision: "approved" });
  return row;
};
var rejectRequest = async (input, host) => {
  const { id, reason } = input;
  const r = await load(host, R, id, "request");
  if (r.status !== "pending")
    throw new ActionRefusal(409, "request_not_pending", "Only a pending request can be rejected.");
  const row = await setStatus(host, r, { status: "rejected", rejection_reason: reason });
  await host.collections.insert(D, { request_id: id, decision: "rejected", reason });
  return row;
};
var cancelRequest = async (input, host) => {
  const { id } = input;
  const r = await load(host, R, id, "request");
  if (r.status !== "pending" && r.status !== "approved") {
    throw new ActionRefusal(409, "request_closed", "Only a pending or approved request can be cancelled.");
  }
  return setStatus(host, r, { status: "cancelled" });
};
var setBalance = async (input, host) => {
  const { id, ...d } = input;
  await load(host, B, id, "balance");
  return host.collections.update(B, id, d);
};
var daysLeft = async (input, host) => {
  const today = todayIn(host.timezone);
  const { year = yearOf(today) } = input;
  const requests = await requestsOf(host, year);
  const unseen = await hidden(host, year, requests);
  const types = new Map((await all(host, "leave_types", {})).map((t) => [t.id, t.name]));
  const rows = (await all(host, B, { year })).filter((b) => !unseen.has(b.employee_id)).map((b) => ({
    id: b.id,
    employee_name: b.employee_name,
    leave_type: types.get(b.leave_type_id),
    allocated_days: n(b.allocated_days),
    carried_over_days: n(b.carried_over_days),
    ...usage(b, requests, today)
  })).sort((a, b) => String(a.employee_name).localeCompare(String(b.employee_name)) || String(a.leave_type).localeCompare(String(b.leave_type)));
  return { rows };
};
async function activeEmployees(host, ids) {
  return all(host, "employees", { status: "active", ...ids?.length && { id: { in: ids } } });
}
var initBalances = async (input, host) => {
  const { year, employee_ids } = input;
  const types = await all(host, "leave_types", {});
  const have = new Set((await all(host, B, { year })).map((b) => `${b.employee_id}/${b.leave_type_id}`));
  let created = 0;
  for (const e of await activeEmployees(host, employee_ids)) {
    for (const t of types) {
      if (have.has(`${e.id}/${t.id}`))
        continue;
      await host.collections.insert(B, { employee_id: e.id, employee_name: nameOf(e), leave_type_id: t.id, year, allocated_days: n(t.days_per_year) });
      created++;
    }
  }
  return { created };
};
var carryOver = async (input, host) => {
  const { from_year, employee_ids } = input;
  const to = from_year + 1;
  const types = new Map((await all(host, "leave_types", {})).map((t) => [t.id, t]));
  const active = new Map((await activeEmployees(host, employee_ids)).map((e) => [e.id, nameOf(e)]));
  const requests = await requestsOf(host, from_year);
  if ((await hidden(host, from_year, requests)).size) {
    throw new ActionRefusal(403, "requests_hidden", "You do not see every leave request of that year, so the unused days cannot be counted.");
  }
  let processed = 0;
  for (const b of await all(host, B, { year: from_year })) {
    const t = types.get(b.leave_type_id);
    if (!active.has(b.employee_id) || !t || n(t.max_carry_days) <= 0)
      continue;
    const left = usage(b, requests, `${from_year}-12-31`).left_days;
    if (!(left > 0))
      continue;
    const expires = new Date(Date.UTC(to, n(t.carryover_expiry_months), 1)).toISOString().slice(0, 10);
    const carry = { carried_over_days: Math.min(left, n(t.max_carry_days)), carryover_expires_at: expires };
    const next = await balanceOf(host, b.employee_id, b.leave_type_id, to);
    if (next)
      await host.collections.update(B, next.id, carry);
    else
      await host.collections.insert(B, { employee_id: b.employee_id, employee_name: active.get(b.employee_id), leave_type_id: b.leave_type_id, year: to, allocated_days: n(t.days_per_year), ...carry });
    processed++;
  }
  return { processed };
};
var leaveActions = {
  requestLeave,
  approveRequest,
  rejectRequest,
  cancelRequest,
  initBalances,
  carryOver,
  setBalance,
  daysLeft
};

// engine/index.ts
var extension = {
  name: "hr/leave",
  category: "hr",
  mountStrategy: "subapp",
  actions: leaveActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
