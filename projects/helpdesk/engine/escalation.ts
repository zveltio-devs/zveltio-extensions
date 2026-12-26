import type { ExtensionJob, JobHost } from '@zveltio/sdk/extension';

type Row = Record<string, unknown>;
/** The data API of a request or of a job: the same calls. */
type Collections = Pick<JobHost['collections'], 'list' | 'insert' | 'update'>;

/** The statuses of a ticket nobody has finished. */
export const OPEN = ['open', 'in_progress', 'pending_customer'];
const PAGE = 500;
/** Tickets of one run, so it stays inside the 1,000 data API calls of a job. The rest go in the next. */
const MAX = 200;
/** Pages looked through per rule: the tickets it fired for already still match it. */
const MAX_PAGES = 10;

/** The open tickets a rule is about. */
function matching(rule: Row, now: number): Row {
  const filter: Row = { is_merged: false };
  if (rule.condition_type === 'sla_breach') {
    Object.assign(filter, { sla_due_at: { lt: new Date(now).toISOString() }, sla_breached: false, status: { in: OPEN } });
  } else {
    const cutoff = new Date(now - Number(rule.condition_hours) * 3_600_000).toISOString();
    Object.assign(filter, { status: { in: ['open', 'in_progress'] }, created_at: { lt: cutoff } });
    if (rule.condition_type === 'no_response') filter.first_response_at = { null: true };
    else filter.resolved_at = { null: true };
  }
  if (rule.priority) filter.priority = rule.priority;
  if (rule.category_id) filter.category_id = rule.category_id;
  return filter;
}

/** The first tickets, at most `max`, a rule is about and has not fired for. */
async function due(collections: Collections, rule: Row, now: number, max: number): Promise<Row[]> {
  const filter = matching(rule, now);
  const out: Row[] = [];
  for (let page = 1; page <= MAX_PAGES && out.length < max; page++) {
    const { records } = await collections.list('tickets', { filter, sort: 'id', limit: PAGE, page, count: 'none' });
    const tickets = records as Row[];
    if (tickets.length) {
      const fired = await collections.list('ticket_escalations', {
        filter: { rule_id: rule.id, ticket_id: { in: tickets.map((t) => t.id) } },
        limit: PAGE,
        count: 'none',
      });
      const done = new Set((fired.records as Row[]).map((e) => e.ticket_id));
      out.push(...tickets.filter((t) => !done.has(t.id)));
    }
    if (tickets.length < PAGE) break;
  }
  return out.slice(0, max);
}

/**
 * Run every active escalation rule over the open tickets it matches. A rule
 * fires once per ticket: the escalation record is its memory, and the unique
 * key on (ticket, rule) backs that up. A run commits as one, so a failed one
 * changes nothing and is safe to repeat.
 */
export async function runEscalations(collections: Collections): Promise<{ escalated: number }> {
  const now = Date.now();
  const rules = await collections.list('escalation_rules', { filter: { is_active: true }, sort: 'id', limit: 100, count: 'none' });
  let escalated = 0;
  for (const rule of rules.records as Row[]) {
    if (escalated >= MAX) break;
    // Read before any is written: a write takes its ticket out of the pages.
    for (const t of await due(collections, rule, now, MAX - escalated)) {
      await collections.insert('ticket_escalations', {
        ticket_id: t.id,
        rule_id: rule.id,
        reason: `${String(rule.condition_type)} after ${String(rule.condition_hours)}h`,
        notify_email: rule.action_notify_email ?? null,
      });
      const patch: Row = {};
      if (rule.action_assign_to) patch.assignee_id = rule.action_assign_to;
      if (rule.action_priority) patch.priority = rule.action_priority;
      if (rule.condition_type === 'sla_breach') patch.sla_breached = true;
      if (Object.keys(patch).length) await collections.update('tickets', t.id as string, patch);
      escalated++;
    }
  }
  return { escalated };
}

const escalation: ExtensionJob = async (_input, host) => {
  await runEscalations(host.collections);
};

export const helpdeskJobs = { escalation };
