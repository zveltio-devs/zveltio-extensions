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
var MAX_EXPIRED = 500;
async function expireContracts(host) {
  const res = await host.collections.list("procurement_contracts", {
    filter: { status: "active", auto_renew: false, end_date: { lt: todayIn(host.timezone) } },
    sort: "end_date",
    order: "asc",
    limit: MAX_EXPIRED,
    count: "none"
  });
  const late = res.records ?? [];
  for (const c of late) {
    await host.collections.update("procurement_contracts", String(c.id), { status: "expired" }, { expect: { status: ["active"] } });
  }
  return { expired: late.length };
}

// engine/jobs.ts
var contracts = async (_input, host) => {
  await expireContracts(host);
};
var jobs_default = { contracts };
export {
  jobs_default as default
};
