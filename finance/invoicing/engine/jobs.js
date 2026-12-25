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
var I = "invoices";
var PAGE = 500;
var records = (res) => res.records ?? [];
async function passDue(host) {
  const late = records(await host.collections.list(I, {
    filter: { status: "sent", due_date: { lt: todayIn(host.timezone) } },
    sort: "due_date",
    limit: PAGE,
    count: "none"
  }));
  for (const r of late)
    await host.collections.update(I, String(r.id), { status: "overdue" }, { expect: { status: ["sent"] } });
  return { marked: late.length };
}

// engine/jobs.ts
var overdue = async (_input, host) => {
  await passDue(host);
};
var jobs_default = { overdue };
export {
  jobs_default as default
};
