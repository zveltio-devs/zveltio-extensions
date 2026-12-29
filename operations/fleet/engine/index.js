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
var recordService = async (input, host) => {
  const { vehicle_id, km, total, notes, visited_on } = input;
  const vehicle = await host.collections.read("fleet_vehicles", vehicle_id);
  if (!vehicle)
    throw new ActionRefusal(404, "vehicle_not_found", "No such vehicle.");
  const today = todayIn(host.timezone);
  const on = visited_on || today;
  if (on > today)
    throw new ActionRefusal(422, "in_the_future", "A visit is recorded on its day or after it.");
  const next = async (when, order) => {
    const { records } = await host.collections.list("fleet_services", { filter: { vehicle_id, visited_on: { [when]: on } }, sort: "km", order, limit: 1, count: "none" });
    return records[0];
  };
  const read = Number(vehicle.last_km ?? 0);
  const least = Math.max(Number((await next("lte", "desc"))?.km ?? 0), on === today ? read : 0);
  if (km < least)
    throw new ActionRefusal(422, "km_too_low", `The odometer already read ${least} km.`);
  const later = await next("gt", "asc");
  if (later && km > Number(later.km))
    throw new ActionRefusal(422, "km_too_high", `The odometer read ${later.km} km at a later visit.`);
  const visit = await host.collections.insert("fleet_services", { vehicle_id, visited_on: on, km, total: total ?? null, notes: notes || null });
  if (km > read)
    await host.collections.update("fleet_vehicles", vehicle_id, { last_km: km });
  return { id: visit.id };
};
var renewPaper = async (input, host) => {
  const { id, valid_until, number, cost } = input;
  const paper = await host.collections.read("fleet_papers", id);
  if (!paper)
    throw new ActionRefusal(404, "paper_not_found", "No such paper.");
  if (valid_until <= String(paper.valid_until).slice(0, 10)) {
    throw new ActionRefusal(422, "not_later", "The new paper must be valid longer than the old one.");
  }
  await host.collections.update("fleet_papers", id, { state: "replaced" }, { expect: { state: ["valid", "expiring", "expired"] } });
  const made = await host.collections.insert("fleet_papers", { vehicle_id: paper.vehicle_id, kind: paper.kind, valid_until, number: number || null, cost: cost ?? null });
  return { id: made.id };
};

// engine/index.ts
var extension = {
  name: "operations/fleet",
  category: "operations",
  mountStrategy: "subapp",
  actions: { recordService, renewPaper },
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
