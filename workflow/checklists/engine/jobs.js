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
var T = "checklist_templates";
var TI = "checklist_template_items";
var C = "checklists";
var CI = "checklist_items";
var R = "checklist_recurrences";
var PAGE = 500;
var MAX_ROWS = 400;
var lostRace = (err) => err?.code === "precondition_failed";
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, {
      filter,
      sort: "id",
      limit: PAGE,
      page,
      count: "none"
    });
    const rows = res.records ?? [];
    out.push(...rows);
    if (rows.length < PAGE)
      return out;
  }
}
async function get(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}
var byOrder = (a, b) => Number(a.order_idx) - Number(b.order_idx);
async function createChecklist(host, d) {
  const checklist = await host.collections.insert(C, {
    template_id: d.template?.id ?? null,
    collection: d.collection,
    record_id: d.record_id,
    name: d.name
  });
  const items = d.template ? (await all(host, TI, { template_id: String(d.template.id) })).sort(byOrder) : d.items ?? [];
  const created = [];
  for (const [i, item] of items.entries()) {
    created.push(await host.collections.insert(CI, {
      checklist_id: checklist.id,
      template_item_id: d.template ? item.id : null,
      label: item.label,
      description: item.description ?? null,
      required: item.required ?? false,
      order_idx: item.order_idx ?? i,
      ...!d.template && {
        due_at: item.due_at ?? null,
        assignee_user_id: item.assignee_user_id ?? null
      }
    }));
  }
  return { ...checklist, items: created };
}
function usable(template, collection) {
  if (template.is_active === false)
    throw new ActionRefusal(409, "template_inactive", "This template is no longer in use.");
  if (template.collection && template.collection !== collection)
    throw new ActionRefusal(409, "template_collection_mismatch", `This template is for ${template.collection}.`);
}
function nextRun(at, frequency) {
  const d = new Date(at);
  if (frequency === "daily" || frequency === "weekly") {
    d.setUTCDate(d.getUTCDate() + (frequency === "daily" ? 1 : 7));
    return d;
  }
  const months = frequency === "quarterly" ? 3 : 1;
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
async function runDue(host) {
  const now = new Date;
  const due = await all(host, R, {
    is_active: true,
    next_run_at: { lte: now.toISOString() }
  });
  const created = [];
  const skipped = [];
  let rows = 0;
  for (const schedule of due) {
    if (rows >= MAX_ROWS)
      break;
    const id = String(schedule.id);
    const locked = await host.collections.update(R, id, { is_active: true }, { expect: { is_active: [true] } }).then(() => true, (err) => {
      if (lostRace(err))
        return false;
      throw err;
    });
    if (!locked)
      continue;
    const s = await get(host, R, id, "schedule");
    if (Date.parse(String(s.next_run_at)) > now.getTime())
      continue;
    const template = await host.collections.read(T, String(s.template_id));
    try {
      if (!template)
        throw new ActionRefusal(404, "template_not_found", "No such template.");
      usable(template, String(s.collection));
    } catch (err) {
      skipped.push({ schedule_id: id, error: err.code });
      continue;
    }
    const checklist = await createChecklist(host, {
      collection: String(s.collection),
      record_id: String(s.record_id),
      name: `${template.name} (${todayIn(host.timezone)})`,
      template
    });
    rows += checklist.items.length + 4;
    let next = nextRun(new Date(String(s.next_run_at)), s.frequency);
    while (next <= now)
      next = nextRun(next, s.frequency);
    await host.collections.update(R, id, {
      last_run_at: now.toISOString(),
      next_run_at: next.toISOString()
    });
    created.push({ schedule_id: id, checklist_id: checklist.id });
  }
  return { triggered: created.length, created, skipped };
}

// engine/jobs.ts
var recurrences = async (_input, host) => {
  await runDue(host);
};
var jobs_default = { recurrences };
export {
  jobs_default as default
};
