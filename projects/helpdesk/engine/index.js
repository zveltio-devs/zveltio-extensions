// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  errors;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message, errors) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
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
// engine/escalation.ts
var OPEN = ["open", "in_progress", "pending_customer"];
var PAGE = 500;
var MAX = 200;
var MAX_PAGES = 10;
function matching(rule, now) {
  const filter = { is_merged: false };
  if (rule.condition_type === "sla_breach") {
    Object.assign(filter, { sla_due_at: { lt: new Date(now).toISOString() }, sla_breached: false, status: { in: OPEN } });
  } else {
    const cutoff = new Date(now - Number(rule.condition_hours) * 3600000).toISOString();
    Object.assign(filter, { status: { in: ["open", "in_progress"] }, created_at: { lt: cutoff } });
    if (rule.condition_type === "no_response")
      filter.first_response_at = { null: true };
    else
      filter.resolved_at = { null: true };
  }
  if (rule.priority)
    filter.priority = rule.priority;
  if (rule.category_id)
    filter.category_id = rule.category_id;
  return filter;
}
async function due(collections, rule, now, max) {
  const filter = matching(rule, now);
  const out = [];
  for (let page = 1;page <= MAX_PAGES && out.length < max; page++) {
    const { records } = await collections.list("tickets", { filter, sort: "id", limit: PAGE, page, count: "none" });
    const tickets = records;
    if (tickets.length) {
      const fired = await collections.list("ticket_escalations", {
        filter: { rule_id: rule.id, ticket_id: { in: tickets.map((t) => t.id) } },
        limit: PAGE,
        count: "none"
      });
      const done = new Set(fired.records.map((e) => e.ticket_id));
      out.push(...tickets.filter((t) => !done.has(t.id)));
    }
    if (tickets.length < PAGE)
      break;
  }
  return out.slice(0, max);
}
async function runEscalations(collections) {
  const now = Date.now();
  const rules = await collections.list("escalation_rules", { filter: { is_active: true }, sort: "id", limit: 100, count: "none" });
  let escalated = 0;
  for (const rule of rules.records) {
    if (escalated >= MAX)
      break;
    for (const t of await due(collections, rule, now, MAX - escalated)) {
      await collections.insert("ticket_escalations", {
        ticket_id: t.id,
        rule_id: rule.id,
        reason: `${String(rule.condition_type)} after ${String(rule.condition_hours)}h`,
        notify_email: rule.action_notify_email ?? null
      });
      const patch = {};
      if (rule.action_assign_to)
        patch.assignee_id = rule.action_assign_to;
      if (rule.action_priority)
        patch.priority = rule.action_priority;
      if (rule.condition_type === "sla_breach")
        patch.sla_breached = true;
      if (Object.keys(patch).length)
        await collections.update("tickets", t.id, patch);
      escalated++;
    }
  }
  return { escalated };
}

// engine/actions.ts
var T = "tickets";
var M = "ticket_messages";
var IN_PROGRESS = { status: "in_progress", resolved_at: null, closed_at: null };
async function load(host, id) {
  const row = await host.collections.read(T, id);
  if (!row)
    throw new ActionRefusal(404, "ticket_not_found", "No such ticket.");
  return row;
}
async function records(host, collection, filter, limit = 500) {
  const page = await host.collections.list(collection, { filter, limit, sort: "id", count: "none" });
  return page.records ?? [];
}
var open = async (input, host) => {
  const given = input;
  const customer = given.customer_id ? await host.collections.read("partners", given.customer_id) : null;
  if (given.customer_id && !customer)
    throw new ActionRefusal(404, "customer_not_found", "No such customer.");
  const requester_email = given.requester_email || customer?.email;
  if (!requester_email)
    throw new ActionRefusal(400, "requester_required", "Give the e-mail of who asks, or pick a customer that has one.");
  const requester_name = given.requester_name || customer?.contact_name || customer?.name;
  const d = { ...given, requester_email: String(requester_email), ...requester_name ? { requester_name: String(requester_name) } : {} };
  const last = await host.collections.list(T, { sort: "number", order: "desc", limit: 1, count: "none" });
  const lastNumber = String(last.records[0]?.number ?? "TKT-00000");
  const number = `TKT-${String((Number.parseInt(lastNumber.slice(4), 10) || 0) + 1).padStart(5, "0")}`;
  const after = (hours) => hours == null ? null : new Date(Date.now() + Number(hours) * 3600000).toISOString();
  let sla_due_at = null;
  let response_due_at = null;
  let priority = d.priority;
  if (d.category_id) {
    const cat = await host.collections.read("ticket_categories", d.category_id);
    if (!cat)
      throw new ActionRefusal(404, "category_not_found", "No such category.");
    sla_due_at = after(cat.sla_hours);
    response_due_at = after(cat.sla_response_hours);
    priority ??= cat.default_priority;
  }
  const ticket = await host.collections.insert(T, { ...d, ...priority && { priority }, number, sla_due_at, response_due_at });
  await host.collections.insert(M, {
    ticket_id: ticket.id,
    author_name: d.requester_name ?? null,
    author_email: d.requester_email,
    content: d.description,
    is_internal: false
  });
  return ticket;
};
var reply = async (input, host) => {
  const d = input;
  const ticket = await load(host, d.id);
  if (ticket.is_merged)
    throw new ActionRefusal(409, "ticket_merged", "This ticket was merged into another one.");
  if (d.is_internal && d.from_requester) {
    throw new ActionRefusal(400, "internal_from_requester", "A message from the requester is not an internal note.");
  }
  let content = d.content?.trim() ?? "";
  if (d.canned_response_id) {
    const canned = await host.collections.read("canned_responses", d.canned_response_id);
    if (!canned)
      throw new ActionRefusal(404, "canned_response_not_found", "No such canned response.");
    content = [String(canned.content), content].filter(Boolean).join(`

`);
  }
  if (!content)
    throw new ActionRefusal(400, "message_empty", "Write the message or choose a canned response.");
  const requester = d.from_requester ? { author_name: ticket.requester_name ?? null, author_email: ticket.requester_email } : {};
  const message = await host.collections.insert(M, {
    ticket_id: d.id,
    author_name: d.author_name ?? null,
    author_email: d.author_email ?? null,
    ...requester,
    content,
    is_internal: d.is_internal ?? false
  });
  if (d.is_internal)
    return message;
  const patch = {};
  if (d.from_requester) {
    if (ticket.status === "pending_customer" || ticket.status === "resolved")
      Object.assign(patch, IN_PROGRESS);
  } else {
    if (ticket.first_response_at == null)
      patch.first_response_at = new Date().toISOString();
    if (ticket.status === "open")
      patch.status = "in_progress";
  }
  if (Object.keys(patch).length) {
    await host.collections.update(T, d.id, patch, {
      expect: { status: [ticket.status], ..."first_response_at" in patch && { first_response_at: [null] } }
    });
  }
  return message;
};
var awaitCustomer = async (input, host) => {
  const { id } = input;
  await load(host, id);
  return host.collections.update(T, id, { status: "pending_customer" }, { expect: { status: ["open", "in_progress"], is_merged: [false] } });
};
var reopen = async (input, host) => {
  const { id } = input;
  const ticket = await load(host, id);
  if (ticket.is_merged)
    throw new ActionRefusal(409, "ticket_merged", "This ticket was merged into another one.");
  if (OPEN.includes(ticket.status))
    throw new ActionRefusal(409, "ticket_open", "This ticket is still open.");
  return host.collections.update(T, id, IN_PROGRESS, { expect: { status: ["resolved", "closed"], is_merged: [false] } });
};
var rate = async (input, host) => {
  const { id, ...csat } = input;
  const ticket = await load(host, id);
  if (OPEN.includes(ticket.status))
    throw new ActionRefusal(409, "ticket_open", "A ticket is rated once it is resolved.");
  const [had] = await records(host, "ticket_csat", { ticket_id: id }, 1);
  return had ? host.collections.update("ticket_csat", had.id, csat) : host.collections.insert("ticket_csat", { ticket_id: id, ...csat });
};
var resolve = async (input, host) => {
  const { id } = input;
  const ticket = await load(host, id);
  if (ticket.is_merged || !OPEN.includes(ticket.status)) {
    throw new ActionRefusal(409, "ticket_not_open", `A ${String(ticket.status)} ticket cannot be resolved.`);
  }
  return host.collections.update(T, id, { status: "resolved", resolved_at: new Date().toISOString() }, { expect: { status: OPEN, is_merged: [false] } });
};
var close = async (input, host) => {
  const { id } = input;
  const ticket = await load(host, id);
  if (ticket.status === "closed")
    throw new ActionRefusal(409, "ticket_closed", "This ticket is already closed.");
  return host.collections.update(T, id, { status: "closed", closed_at: new Date().toISOString() }, { expect: { status: [...OPEN, "resolved"] } });
};
var merge = async (input, host) => {
  const { id, into_ticket_id, reason } = input;
  if (id === into_ticket_id)
    throw new ActionRefusal(400, "merge_into_itself", "A ticket cannot be merged into itself.");
  const source = await load(host, id);
  const target = await load(host, into_ticket_id);
  if (source.is_merged || target.is_merged) {
    throw new ActionRefusal(409, "ticket_merged", "A merged ticket cannot be merged again or merged into.");
  }
  for (let batch = await records(host, M, { ticket_id: id });batch.length; batch = await records(host, M, { ticket_id: id })) {
    for (const m of batch)
      await host.collections.update(M, m.id, { ticket_id: into_ticket_id });
  }
  await host.collections.update(T, id, { is_merged: true, merged_into_id: into_ticket_id, status: "closed", closed_at: new Date().toISOString() }, { expect: { is_merged: [false] } });
  await host.collections.insert(M, {
    ticket_id: into_ticket_id,
    author_name: "System",
    content: `Ticket ${String(source.number)} was merged into this ticket.${reason ? ` ${reason}` : ""}`,
    is_internal: true
  });
  return { merged: id, into: into_ticket_id };
};
var escalate = (_input, host) => runEscalations(host.collections);
var helpdeskActions = { open, reply, awaitCustomer, resolve, reopen, close, rate, merge, escalate };

// engine/index.ts
var extension = {
  actions: helpdeskActions
};
var engine_default = extension;
export {
  engine_default as default
};
