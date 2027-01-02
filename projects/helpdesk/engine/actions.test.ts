// The ticket actions on `testHost`. The engine's own data API and its checks are tested in the
// engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { live, seed, uid } from '../../../testing/seed';
import { helpdeskActions as a } from './actions';
import { helpdeskJobs } from './escalation';

type Row = Record<string, unknown>;

function fakeHost() {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a, jobs: helpdeskJobs });
  /** Opens a ticket and answers it as it stands from then on. */
  const open = async (input: Row) => live(host, 'tickets', ((await host.action('open', input)) as Row).id);
  return { host, rows: host.rows, open };
}

const ticket = { title: 'Printer', description: 'It jams', requester_email: 'a@b.ro' };

describe('helpdesk actions', () => {
  it('open takes who asks from the customer, unless they are named', async () => {
    const { host, rows } = fakeHost();
    const { requester_email: _, ...bare } = ticket;
    const firm = seed(host, 'partners', { name: 'Alfa', contact_name: 'Ana', email: 'ana@alfa.test' });
    const silent = seed(host, 'partners', { name: 'Beta' });
    expect((await host.action('open', { ...bare, customer_id: firm.id })) as Row).toMatchObject({ customer_id: firm.id, requester_email: 'ana@alfa.test', requester_name: 'Ana' });
    expect(rows('ticket_messages').at(-1)).toMatchObject({ author_email: 'ana@alfa.test', author_name: 'Ana' });
    expect((await host.action('open', { ...ticket, customer_id: silent.id })) as Row).toMatchObject({ requester_email: 'a@b.ro', requester_name: 'Beta' });
    await expect(host.action('open', { ...bare, customer_id: silent.id })).rejects.toMatchObject({ code: 'requester_required' });
    await expect(host.action('open', { ...bare, customer_id: uid('nope') })).rejects.toMatchObject({ code: 'customer_not_found' });
  });

  it('open numbers tickets, starts the SLA clock and writes the first message', async () => {
    const { host, rows, open } = fakeHost();
    const cat = seed(host, 'ticket_categories', { name: 'HW', sla_hours: 2, sla_response_hours: 1, default_priority: 'high' });
    const t1 = await open(ticket);
    const t2 = await open({ ...ticket, category_id: cat.id });
    expect([t1.number, t2.number]).toEqual(['TKT-00001', 'TKT-00002']);
    expect(t1.sla_due_at).toBeNull();
    expect(t1.response_due_at).toBeNull();
    // The category's priority, unless the caller names one.
    expect(t2.priority).toBe('high');
    expect((await host.action('open', { ...ticket, category_id: cat.id, priority: 'low' })) as Row).toMatchObject({ priority: 'low' });
    const due = Date.parse(String(t2.sla_due_at)) - Date.now();
    expect(due).toBeGreaterThan(7_190_000);
    expect(due).toBeLessThanOrEqual(7_200_000);
    expect(Date.parse(String(t2.sla_due_at)) - Date.parse(String(t2.response_due_at))).toBeCloseTo(3_600_000, -2);
    expect(rows('ticket_messages').map((m) => [m.ticket_id, m.content])).toEqual([
      [t1.id, 'It jams'],
      [t2.id, 'It jams'],
      [expect.anything(), 'It jams'],
    ]);
    await expect(host.action('open', { ...ticket, category_id: uid('nope') })).rejects.toMatchObject({ status: 404 });
  });

  it('a public reply stamps the first response once and moves an open ticket on; an internal note does not', async () => {
    const { host, open } = fakeHost();
    const t = await open(ticket);
    await host.action('reply', { id: t.id, content: 'note', is_internal: true });
    expect([t.status, t.first_response_at]).toEqual(['open', null]);
    await host.action('reply', { id: t.id, content: 'on it' });
    const first = t.first_response_at;
    expect(t.status).toBe('in_progress');
    expect(first).toBeString();
    await host.action('reply', { id: t.id, content: 'again' });
    expect(t.first_response_at).toBe(first);
    await expect(host.action('reply', { id: crypto.randomUUID(), content: 'x' })).rejects.toMatchObject({ status: 404 });
  });

  it('resolve and close stamp their time and refuse a ticket past them', async () => {
    const { host, open } = fakeHost();
    const t = await open(ticket);
    await host.action('resolve', { id: t.id });
    expect(t.status).toBe('resolved');
    expect(t.resolved_at).toBeString();
    await expect(host.action('resolve', { id: t.id })).rejects.toMatchObject({ status: 409 });
    await host.action('close', { id: t.id });
    expect(t.closed_at).toBeString();
    await expect(host.action('close', { id: t.id })).rejects.toMatchObject({ status: 409 });
  });

  it('merge moves every message, closes the source as merged and notes it on the target', async () => {
    const { host, rows, open } = fakeHost();
    const src = await open(ticket);
    const dst = await open({ ...ticket, title: 'Same printer' });
    for (let i = 0; i < 3; i++) await host.action('reply', { id: src.id, content: `m${i}` });
    await expect(host.action('merge', { id: src.id, into_ticket_id: src.id })).rejects.toMatchObject({ status: 400 });
    await host.action('merge', { id: src.id, into_ticket_id: dst.id, reason: 'duplicate' });
    expect(rows('ticket_messages').filter((m) => m.ticket_id === src.id)).toEqual([]);
    expect(rows('ticket_messages').filter((m) => m.ticket_id === dst.id)).toHaveLength(6);
    expect([src.is_merged, src.merged_into_id, src.status]).toEqual([true, dst.id, 'closed']);
    expect(rows('ticket_messages').at(-1)).toMatchObject({
      ticket_id: dst.id,
      is_internal: true,
      content: 'Ticket TKT-00001 was merged into this ticket. duplicate',
    });
    await expect(host.action('merge', { id: src.id, into_ticket_id: dst.id })).rejects.toMatchObject({ status: 409 });
    await expect(host.action('reply', { id: src.id, content: 'x' })).rejects.toMatchObject({ status: 409 });
  });

  it('escalate fires each rule once per matching ticket and applies its actions', async () => {
    const { host, open } = fakeHost();
    const old = new Date(Date.now() - 5 * 3_600_000).toISOString();
    const silent = await open(ticket);
    const answered = await open(ticket);
    const fresh = await open(ticket);
    const late = await open(ticket);
    Object.assign(fresh, { created_at: new Date().toISOString() });
    Object.assign(silent, { created_at: old });
    Object.assign(answered, { created_at: old, first_response_at: old });
    Object.assign(late, { sla_due_at: old, first_response_at: old });
    seed(host, 'escalation_rules', {
      name: 'quiet', is_active: true, condition_hours: 4, condition_type: 'no_response',
      action_assign_to: uid('boss'), action_priority: 'high',
    });
    seed(host, 'escalation_rules', { name: 'sla', is_active: true, condition_hours: 1, condition_type: 'sla_breach' });
    seed(host, 'escalation_rules', { name: 'off', is_active: false, condition_hours: 1, condition_type: 'no_response' });

    expect(await host.action('escalate', {})).toEqual({ escalated: 2 });
    expect([silent.assignee_id, silent.priority]).toEqual([uid('boss'), 'high']);
    expect(late.sla_breached).toBe(true);
    expect([answered.assignee_id, fresh.assignee_id]).toEqual([null, null]);
    expect(await host.action('escalate', {})).toEqual({ escalated: 0 });
  });

  it('the clock escalates as the button does, 200 tickets a run, past the ones a rule has fired for', async () => {
    const { host, rows } = fakeHost();
    const old = new Date(Date.now() - 5 * 3_600_000).toISOString();
    const rule = seed(host, 'escalation_rules', { name: 'quiet', is_active: true, condition_hours: 4, condition_type: 'no_response' });
    for (let i = 0; i < 810; i++) {
      const t = seed(host, 'tickets', { number: `T${i}`, title: 't', description: 'd', requester_email: 'a@b.ro', created_at: old });
      if (i < 600) seed(host, 'ticket_escalations', { ticket_id: t.id, rule_id: rule.id });
    }
    const run = () => host.job('escalation');
    await run();
    expect(rows('ticket_escalations')).toHaveLength(800);
    await run();
    await run();
    expect(rows('ticket_escalations')).toHaveLength(810);
  });

  it('a rule for a category or a priority fires only there, whatever its condition', async () => {
    const { host, rows, open } = fakeHost();
    const old = new Date(Date.now() - 5 * 3_600_000).toISOString();
    const cat = seed(host, 'ticket_categories', { name: 'HW', sla_hours: 2 });
    const hw = await open({ ...ticket, category_id: cat.id, priority: 'high' });
    const hwLow = await open({ ...ticket, category_id: cat.id, priority: 'low' });
    const other = await open({ ...ticket, priority: 'high' });
    for (const t of [hw, hwLow, other]) Object.assign(t, { created_at: old, sla_due_at: old });
    for (const condition_type of ['no_resolution', 'sla_breach']) {
      seed(host, 'escalation_rules', {
        name: condition_type, is_active: true, condition_hours: 1, condition_type, category_id: cat.id, priority: 'high', action_notify_email: 'boss@x.ro',
      });
    }
    expect(await host.action('escalate', {})).toEqual({ escalated: 2 });
    expect(rows('ticket_escalations').map((e) => [e.ticket_id, e.notify_email])).toEqual([[hw.id, 'boss@x.ro'], [hw.id, 'boss@x.ro']]);
  });

  it('the requester\'s answer is no response, and brings a waiting or resolved ticket back', async () => {
    const { host, rows, open } = fakeHost();
    const t = await open({ ...ticket, requester_name: 'Ana' });
    await host.action('reply', { id: t.id, content: 'still broken', from_requester: true });
    expect([t.status, t.first_response_at]).toEqual(['open', null]);
    expect(rows('ticket_messages').at(-1)).toMatchObject({ author_name: 'Ana', author_email: 'a@b.ro' });
    await host.action('awaitCustomer', { id: t.id });
    expect(t.status).toBe('pending_customer');
    await host.action('reply', { id: t.id, content: 'here', from_requester: true });
    expect(t.status).toBe('in_progress');
    await host.action('resolve', { id: t.id });
    await host.action('reply', { id: t.id, content: 'no', from_requester: true });
    expect(t).toMatchObject({ status: 'in_progress', resolved_at: null });
    await expect(host.action('reply', { id: t.id, content: 'x', from_requester: true, is_internal: true })).rejects.toMatchObject({ code: 'internal_from_requester' });
  });

  it('a canned response is the message, with what is typed after it; an empty one is refused', async () => {
    const { host, rows, open } = fakeHost();
    const t = await open(ticket);
    const c = seed(host, 'canned_responses', { name: 'hello', content: 'Hello.' });
    await host.action('reply', { id: t.id, canned_response_id: c.id, content: 'Try now.' });
    expect(rows('ticket_messages').at(-1)?.content).toBe('Hello.\n\nTry now.');
    await expect(host.action('reply', { id: t.id, content: '  ' })).rejects.toMatchObject({ code: 'message_empty' });
  });

  it('a closed ticket is reopened, unless merged, and rated once it is resolved', async () => {
    const { host, rows, open } = fakeHost();
    const t = await open(ticket);
    await expect(host.action('rate', { id: t.id, rating: 5 })).rejects.toMatchObject({ code: 'ticket_open' });
    await expect(host.action('reopen', { id: t.id })).rejects.toMatchObject({ code: 'ticket_open' });
    await host.action('close', { id: t.id });
    await host.action('rate', { id: t.id, rating: 2 });
    await host.action('rate', { id: t.id, rating: 5, comment: 'better' });
    expect(rows('ticket_csat')).toHaveLength(1);
    expect(rows('ticket_csat')[0]).toMatchObject({ rating: 5, comment: 'better' });
    expect(await host.action('reopen', { id: t.id })).toMatchObject({ status: 'in_progress', closed_at: null });
    const other = await open(ticket);
    await host.action('merge', { id: t.id, into_ticket_id: other.id });
    await expect(host.action('reopen', { id: t.id })).rejects.toMatchObject({ code: 'ticket_merged' });
  });
});
