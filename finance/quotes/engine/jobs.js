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
async function expireQuotes(host) {
  const late = await host.collections.list("quotes", {
    filter: { status: "sent", valid_until: { lt: todayIn(host.timezone) } },
    sort: "valid_until",
    order: "asc",
    limit: MAX_EXPIRED,
    count: "none"
  });
  const quotes = late.records;
  for (const q of quotes)
    await host.collections.update("quotes", q.id, { status: "expired" }, { expect: { status: ["sent"] } });
  return { expired: quotes.length };
}

// engine/jobs.ts
var expiry = async (_input, host) => {
  await expireQuotes(host);
};
var jobs_default = { expiry };
export {
  jobs_default as default
};
