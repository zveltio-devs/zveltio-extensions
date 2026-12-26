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
var escalation = async (_input, host) => {
  await runEscalations(host.collections);
};
var helpdeskJobs = { escalation };

// engine/jobs.ts
var jobs_default = helpdeskJobs;
export {
  jobs_default as default
};
