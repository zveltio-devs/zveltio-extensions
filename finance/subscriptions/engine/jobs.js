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
var S = "subscribers";
var I = "subscription_invoices";
var PAGE = 500;
var MAX_ENDS = 300;
var day = (v) => String(v).slice(0, 10);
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
var updateSubscriber = (host, s, data) => host.collections.update(S, String(s.id), data, {
  expect: { status: [String(s.status)] }
});
async function endCancelled(host) {
  const today = todayIn(host.timezone);
  const due = await host.collections.list(S, {
    filter: { cancel_at_period_end: true, current_period_start: { lte: today } },
    sort: "current_period_end",
    order: "asc",
    limit: MAX_ENDS,
    count: "none"
  });
  let ended = 0;
  for (const s of due.records) {
    const start = day(s.current_period_start);
    const over = day(s.current_period_end) <= today || s.status === "trialing" || (await all(host, I, { subscriber_id: s.id })).some((inv) => day(inv.period_end) === start);
    if (!over)
      continue;
    await updateSubscriber(host, s, {
      status: "cancelled",
      cancel_at_period_end: false,
      cancelled_at: new Date().toISOString()
    });
    ended++;
  }
  return { ended };
}

// engine/jobs.ts
var cancellations = async (_input, host) => {
  await endCancelled(host);
};
var jobs_default = { cancellations };
export {
  jobs_default as default
};
