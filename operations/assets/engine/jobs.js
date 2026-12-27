// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");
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
var MAX_LATE = 500;
async function maintenanceDue(host) {
  const late = await host.collections.list("asset_maintenance", {
    filter: { status: "scheduled", scheduled_date: { lt: todayIn(host.timezone) } },
    sort: "scheduled_date",
    order: "asc",
    limit: MAX_LATE,
    count: "none"
  });
  const rows = late.records;
  for (const m of rows) {
    await host.collections.update("asset_maintenance", m.id, { status: "overdue" }, { expect: { status: ["scheduled"] } });
  }
  return { overdue: rows.length };
}

// engine/jobs.ts
var maintenance = async (_input, host) => {
  await maintenanceDue(host);
};
var jobs_default = { maintenance };
export {
  jobs_default as default
};
