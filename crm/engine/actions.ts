import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';

// What the CRM does beyond a plain edit. The engine runs each action as the
// caller, in the request's transaction, through the data API: the collections'
// permissions, revisions and flows are those of any other write.
type Row = Record<string, unknown>;

const CLOSED = ['won', 'lost'];

async function deal(host: Parameters<ExtensionAction>[1], id: string): Promise<Row> {
  const d = await host.collections.read('deals', id);
  if (!d) throw new ActionRefusal(404, 'deal_not_found', 'No such deal.');
  return d;
}

/**
 * Take a deal to another stage. Won and lost close it, on today's date in the
 * tenant's time zone; any other stage opens it again, so the numbers by month
 * follow the stage. The reason is kept for a lost deal only.
 */
const moveDeal: ExtensionAction = async (input, host) => {
  const { id, stage, lost_reason } = input as { id: string; stage: string; lost_reason?: string };
  const d = await deal(host, id);
  const closed = CLOSED.includes(stage);
  return host.collections.update('deals', id, {
    stage,
    closed_on: !closed ? null : d.stage === stage && d.closed_on ? d.closed_on : todayIn(host.timezone),
    lost_reason: stage === 'lost' ? lost_reason || (d.lost_reason ?? null) : null,
  });
};

/** An activity is done once; of two people who press it, the second is told. */
const completeActivity: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const a = await host.collections.read('crm_activities', id);
  if (!a) throw new ActionRefusal(404, 'activity_not_found', 'No such activity.');
  if (a.done_at) throw new ActionRefusal(409, 'already_done', 'This activity is already done.');
  return host.collections.update('crm_activities', id, { done_at: new Date().toISOString() }, { expect: { done_at: [null] } });
};

export const crmActions = { moveDeal, completeActivity };
