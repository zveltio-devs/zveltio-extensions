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
var P = "time_projects";
var E = "time_entries";
var T = "active_timers";
var S = "timesheets";
var PAGE = 500;
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}
async function named(host, employee_id) {
  try {
    const e = await host.collections.read("employees", employee_id);
    return e ? { employee_name: `${e.first_name} ${e.last_name}` } : {};
  } catch (err) {
    if (err.status === 403)
      return {};
    throw err;
  }
}
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, {
      filter,
      limit: PAGE,
      page,
      sort: "id",
      count: "none"
    });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
async function timerOf(host, employee_id) {
  const res = await host.collections.list(T, {
    filter: { employee_id },
    limit: 1,
    count: "none"
  });
  return (res.records ?? [])[0] ?? null;
}
async function insertEntry(host, d, billable) {
  const project = await load(host, P, d.project_id, "project");
  return host.collections.insert(E, {
    ...d,
    is_billable: billable && project.is_billable !== false,
    hourly_rate: project.hourly_rate
  });
}
var logTime = async (input, host) => {
  const { not_billable, ...d } = input;
  return insertEntry(host, { ...d, ...await named(host, d.employee_id) }, !not_billable);
};
var startTimer = async (input, host) => {
  const { not_billable, ...d } = input;
  await load(host, P, d.project_id, "project");
  const running = await timerOf(host, d.employee_id);
  if (running)
    await host.collections.delete(T, running.id);
  return host.collections.insert(T, {
    ...d,
    ...await named(host, d.employee_id),
    is_billable: !not_billable,
    started_at: new Date().toISOString()
  });
};
var stopTimer = async (input, host) => {
  const { employee_id } = input;
  const t = await timerOf(host, employee_id);
  if (!t)
    throw new ActionRefusal(409, "no_timer", "This employee has no running timer.");
  await host.collections.delete(T, t.id);
  const end = new Date;
  const duration_minutes = Math.round((end.getTime() - new Date(t.started_at).getTime()) / 60000);
  if (duration_minutes < 1)
    return { discarded: true };
  return insertEntry(host, {
    employee_id,
    ...t.employee_name ? { employee_name: t.employee_name } : {},
    project_id: t.project_id,
    ...t.task_description ? { task_description: t.task_description } : {},
    notes: t.notes ?? null,
    date: todayIn(host.timezone, end),
    start_time: t.started_at,
    end_time: end.toISOString(),
    duration_minutes
  }, t.is_billable !== false);
};
var plusDays = (day, n) => {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
async function weekHours(host, employee_id, week_start) {
  const last = plusDays(week_start, 6);
  const entries = await all(host, E, {
    employee_id,
    date: { gte: week_start }
  });
  const minutes = entries.filter((e) => String(e.date).slice(0, 10) <= last).reduce((sum, e) => sum + Number(e.duration_minutes), 0);
  return Math.round(minutes / 60 * 100) / 100;
}
var hoursOf = (host, sheet) => weekHours(host, String(sheet.employee_id), String(sheet.week_start).slice(0, 10));
async function recompute(host, sheet) {
  if (sheet.status !== "draft" && sheet.status !== "rejected")
    throw new ActionRefusal(409, "timesheet_not_draft", "Only a draft or a rejected timesheet is recomputed.");
  return host.collections.update(S, sheet.id, { total_hours: await hoursOf(host, sheet), status: "draft" }, { expect: { status: [sheet.status] } });
}
var computeTimesheet = async (input, host) => {
  const { employee_id, week_start: day } = input;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const week_start = plusDays(day, -((weekday + 6) % 7));
  const [sheet] = await all(host, S, { employee_id, week_start });
  if (!sheet)
    return host.collections.insert(S, {
      employee_id,
      ...await named(host, employee_id),
      week_start,
      week_end: plusDays(week_start, 6),
      total_hours: await weekHours(host, employee_id, week_start)
    });
  return recompute(host, sheet);
};
var recomputeTimesheet = async (input, host) => recompute(host, await load(host, S, input.id, "timesheet"));
var submitTimesheet = async (input, host) => {
  const { id } = input;
  const sheet = await load(host, S, id, "timesheet");
  return host.collections.update(S, id, {
    status: "submitted",
    total_hours: await hoursOf(host, sheet)
  }, { expect: { status: ["draft"] } });
};
var approveTimesheet = async (input, host) => {
  const { id } = input;
  const sheet = await load(host, S, id, "timesheet");
  const now = await hoursOf(host, sheet);
  if (sheet.status === "submitted" && now !== Number(sheet.total_hours))
    throw new ActionRefusal(409, "timesheet_out_of_date", `The timesheet says ${Number(sheet.total_hours)} hours and ${now} are logged. Reject it, so that it is submitted again.`);
  return host.collections.update(S, id, { status: "approved", rejection_reason: null }, { expect: { status: ["submitted"] } });
};
var rejectTimesheet = async (input, host) => {
  const { id, reason } = input;
  await load(host, S, id, "timesheet");
  return host.collections.update(S, id, { status: "rejected", rejection_reason: reason }, { expect: { status: ["submitted"] } });
};
var invoiceEntries = async (input, host) => {
  const d = input;
  const project = await load(host, P, d.project_id, "project");
  const entries = d.entry_ids ? [] : (await all(host, E, {
    project_id: d.project_id,
    is_billable: true,
    is_billed: false
  })).filter((e) => !d.until || String(e.date).slice(0, 10) <= d.until).sort((x, y) => String(x.date).localeCompare(String(y.date)));
  if (!d.entry_ids && !entries.length)
    throw new ActionRefusal(409, "nothing_to_bill", "The project has no billable hours left to invoice.");
  for (const id of new Set(d.entry_ids ?? [])) {
    const e = await load(host, E, id, "entry");
    if (e.project_id !== d.project_id || !e.is_billable || e.is_billed) {
      throw new ActionRefusal(409, "entry_not_billable", `Entry ${id} is not billable, already billed, or of another project.`);
    }
    entries.push(e);
  }
  const client_name = d.client_name || project.client_name;
  if (!client_name)
    throw new ActionRefusal(400, "client_required", "The project names no client; give client_name.");
  if (!host.actions)
    throw new ActionRefusal(409, "engine_too_old", "This engine cannot run another extension's action.");
  const inv = await host.actions.run("finance/invoicing", "createInvoice", {
    client_name,
    ...(d.client_tax_id || project.client_tax_id) && {
      client_tax_id: d.client_tax_id || project.client_tax_id
    },
    currency: project.currency ?? "RON",
    ...d.invoice_date && { issue_date: d.invoice_date },
    ...d.due_days !== undefined && { due_days: d.due_days },
    ...d.series && { series: d.series },
    ...d.exchange_rate && { exchange_rate: d.exchange_rate },
    ...d.notes && { notes: d.notes },
    lines: entries.map((e, i) => ({
      description: String(e.task_description || "Time entry"),
      quantity: Math.round(Number(e.duration_minutes) / 60 * 1e6) / 1e6,
      unit: "h",
      unit_price: Number(e.hourly_rate ?? project.hourly_rate ?? 0),
      sort_order: i,
      metadata: { time_entry_id: e.id }
    }))
  });
  for (const e of entries) {
    await host.collections.update(E, String(e.id), { is_billed: true, invoice_id: inv.id }, { expect: { is_billed: [false] } });
  }
  return inv;
};
var timeTrackingActions = {
  logTime,
  startTimer,
  stopTimer,
  computeTimesheet,
  recomputeTimesheet,
  submitTimesheet,
  approveTimesheet,
  rejectTimesheet,
  invoiceEntries
};

// engine/index.ts
var extension = {
  name: "hr/time-tracking",
  category: "hr",
  mountStrategy: "subapp",
  actions: timeTrackingActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
