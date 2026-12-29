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
// engine/time.ts
var WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
function localTime(at, zone) {
  const text = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" }).format(at);
  return { day: text.slice(0, 10), hour: text.slice(11, 16) };
}
function instant(day, hour, zone) {
  const wanted = Date.parse(`${day}T${hour}:00Z`);
  let at = wanted;
  for (let i = 0;i < 2; i++) {
    const read = localTime(new Date(at), zone);
    at += wanted - Date.parse(`${read.day}T${read.hour}:00Z`);
  }
  return new Date(at);
}
function hoursOn(rows, day) {
  const at = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return rows.filter((r) => {
    const from = WEEK.indexOf(String(r.first_day));
    const to = WEEK.indexOf(String(r.last_day));
    return from <= to ? from <= at && at <= to : at >= from || at <= to;
  });
}

// engine/booking.ts
var rows = async (c, collection, filter) => (await c.list(collection, { filter, limit: 500, count: "none" })).records;
var bookedBetween = (c, resource, from, to) => rows(c, "appointments", { resource_id: resource, status: { neq: "cancelled" }, starts_at: { lt: to.toISOString() }, ends_at: { gt: from.toISOString() } });
async function openOn(c, resource, day) {
  const off = await rows(c, "appointment_closures", { starts_on: { lte: day }, ends_on: { gte: day } });
  if (off.some((o) => !o.resource_id || o.resource_id === resource))
    return [];
  return hoursOn(await rows(c, "appointment_hours", { resource_id: resource }), day);
}
async function offered(c, resource_id, service_id) {
  const resource = await c.read("appointment_resources", resource_id);
  const service = await c.read("appointment_services", service_id);
  if (!resource || !service || resource.active === false || service.active === false)
    return null;
  return { resource, service, minutes: Number(service.minutes) };
}
async function freeTimes(c, zone, resource, minutes, day, now = new Date) {
  const free = [];
  const length = minutes * 60000;
  for (const h of await openOn(c, resource, day)) {
    const closes = instant(day, String(h.closes), zone);
    let at = instant(day, String(h.opens), zone).getTime();
    const taken = await bookedBetween(c, resource, new Date(at), closes);
    while (at + length <= closes.getTime()) {
      const over = taken.filter((a) => Date.parse(String(a.starts_at)) < at + length && Date.parse(String(a.ends_at)) > at);
      if (over.length) {
        at = Math.max(...over.map((a) => Date.parse(String(a.ends_at))));
        continue;
      }
      if (at > now.getTime())
        free.push(new Date(at));
      at += length;
    }
  }
  return free.sort((a, b) => a.getTime() - b.getTime());
}
async function takeTurn(c, resource) {
  for (let attempt = 1;; attempt++) {
    const turn = Number((await c.read("appointment_resources", resource))?.turn ?? 0);
    try {
      await c.update("appointment_resources", resource, { turn: turn + 1 }, { expect: { turn: [turn] } });
      return;
    } catch (error) {
      if (error.code !== "precondition_failed" || attempt === 10)
        throw error;
    }
  }
}
async function claim(c, zone, slot, client, moving) {
  const what = await offered(c, slot.resource_id, slot.service_id);
  if (!what)
    throw new ActionRefusal(404, "not_bookable", "This cannot be booked.");
  const start = new Date(slot.starts_at);
  const length = what.minutes * 60000;
  const end = new Date(start.getTime() + length);
  if (start.getTime() <= Date.now())
    throw new ActionRefusal(422, "in_the_past", "This time has passed.");
  const from = localTime(start, zone);
  const to = localTime(end, zone);
  const open = await openOn(c, slot.resource_id, from.day);
  if (from.day !== to.day || !open.some((h) => from.hour >= String(h.opens) && to.hour <= String(h.closes))) {
    throw new ActionRefusal(422, "closed", "It is closed at this time. See Working hours and Days off.");
  }
  await takeTurn(c, slot.resource_id);
  if ((await bookedBetween(c, slot.resource_id, start, end)).some((a) => a.id !== moving)) {
    throw new ActionRefusal(409, "taken", "This time is already booked.");
  }
  return { title: `${from.hour} ${client}: ${what.service.name}, ${what.resource.name}`, starts_at: start.toISOString(), ends_at: end.toISOString() };
}
async function makeBooking(c, zone, b) {
  const time = await claim(c, zone, b, b.client_name);
  return c.insert("appointments", {
    resource_id: b.resource_id,
    service_id: b.service_id,
    ...time,
    client_name: b.client_name,
    client_email: b.client_email || null,
    client_phone: b.client_phone || null,
    notes: b.notes || null
  });
}
var settingsOf = async (c) => (await c.list("appointment_settings", { limit: 1, count: "none" })).records[0] ?? {};

// engine/actions.ts
var book = async (input, host) => {
  const made = await makeBooking(host.collections, host.timezone, input);
  return { id: made.id };
};
var move = async (input, host) => {
  const { id, resource_id, starts_at } = input;
  const a = await host.collections.read("appointments", id);
  if (!a)
    throw new ActionRefusal(404, "appointment_not_found", "No such appointment.");
  const time = await claim(host.collections, host.timezone, { resource_id, service_id: String(a.service_id), starts_at }, String(a.client_name), id);
  await host.collections.update("appointments", id, { resource_id, ...time, reminder: "due" }, { expect: { status: ["booked"] } });
  return { id };
};
var setStatus = async (input, host) => {
  const { id, status } = input;
  await host.collections.update("appointments", id, { status }, { expect: { status: ["booked"] } });
  return { id };
};

// engine/routes.ts
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
var EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
var INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
var refuse = (status, error) => Response.json({ error }, { status });
var OFF = () => refuse(404, "Online booking is off.");
var text = (value, most) => typeof value === "string" && value.trim() ? value.trim().slice(0, most) : null;
var services = async (_request, { host }) => {
  const own = host.own;
  if (!(await settingsOf(own)).online)
    return OFF();
  const active = async (collection) => (await own.list(collection, { filter: { active: true }, sort: "name", order: "asc", limit: 500, count: "none" })).records;
  return Response.json({
    services: (await active("appointment_services")).map((s) => ({ id: s.id, name: s.name, minutes: s.minutes, price: s.price ?? null })),
    resources: (await active("appointment_resources")).map((r) => ({ id: r.id, name: r.name }))
  });
};
var free = async (request, { host }) => {
  const own = host.own;
  const settings = await settingsOf(own);
  if (!settings.online || !settings.zone)
    return OFF();
  const query = new URL(request.url).searchParams;
  const [resource, service, day] = ["resource", "service", "day"].map((k) => query.get(k) ?? "");
  if (!UUID.test(resource) || !UUID.test(service) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    return refuse(400, "resource, service and day (2027-01-15) are needed.");
  }
  const what = await offered(own, resource, service);
  if (!what)
    return refuse(404, "This cannot be booked.");
  const last = Date.now() + Number(settings.days_ahead ?? 60) * 86400000;
  const times = await freeTimes(own, String(settings.zone), resource, what.minutes, day);
  return Response.json({ free: times.filter((t) => t.getTime() <= last).map((t) => t.toISOString()) });
};
var bookFromWebsite = async (request, { host }) => {
  if (!(await settingsOf(host.own)).online)
    return OFF();
  const body = await request.json().catch(() => null) ?? {};
  const email = text(body.client_email, 254);
  const name = text(body.client_name, 120);
  const starts = String(body.starts_at);
  if (!UUID.test(String(body.resource_id)) || !UUID.test(String(body.service_id)) || !INSTANT.test(starts) || Number.isNaN(Date.parse(starts)) || !name || !email || !EMAIL.test(email)) {
    return refuse(400, "resource_id, service_id, starts_at, client_name and client_email are needed.");
  }
  await host.enqueue?.("bookOnline", {
    resource_id: body.resource_id,
    service_id: body.service_id,
    starts_at: new Date(starts).toISOString(),
    client_name: name,
    client_email: email.toLowerCase(),
    client_phone: text(body.client_phone, 40),
    notes: text(body.notes, 1000)
  });
  return Response.json({ received: true }, { status: 202 });
};

// engine/index.ts
var extension = {
  name: "operations/appointments",
  category: "operations",
  mountStrategy: "subapp",
  actions: { book, move, setStatus },
  routes: { services, free, bookFromWebsite },
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
