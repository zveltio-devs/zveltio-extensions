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
var CLOSED = ["won", "lost"];
async function deal(host, id) {
  const d = await host.collections.read("deals", id);
  if (!d)
    throw new ActionRefusal(404, "deal_not_found", "No such deal.");
  return d;
}
var moveDeal = async (input, host) => {
  const { id, stage, lost_reason } = input;
  const d = await deal(host, id);
  const closed = CLOSED.includes(stage);
  return host.collections.update("deals", id, {
    stage,
    closed_on: !closed ? null : d.stage === stage && d.closed_on ? d.closed_on : todayIn(host.timezone),
    lost_reason: stage === "lost" ? lost_reason || (d.lost_reason ?? null) : null
  });
};
var completeActivity = async (input, host) => {
  const { id } = input;
  const a = await host.collections.read("crm_activities", id);
  if (!a)
    throw new ActionRefusal(404, "activity_not_found", "No such activity.");
  if (a.done_at)
    throw new ActionRefusal(409, "already_done", "This activity is already done.");
  return host.collections.update("crm_activities", id, { done_at: new Date().toISOString() }, { expect: { done_at: [null] } });
};
var crmActions = { moveDeal, completeActivity };

// engine/index.ts
var extension = {
  name: "crm",
  category: "business",
  mountStrategy: "subapp",
  actions: crmActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
