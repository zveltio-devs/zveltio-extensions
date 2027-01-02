// The actions over the SDK's test host, with the collections of masterdata beside.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { crmActions } from './actions';

type Row = Record<string, unknown>;
const at = (path: string) => new URL(path, import.meta.url);
const D = '11111111-1111-4111-8111-111111111111';
const today = new Date().toISOString().slice(0, 10);

const crm = (deal: Row = {}) =>
  testHost({
    dir: at('..'),
    actions: crmActions,
    with: [{ dir: at('../../masterdata/') }],
    rows: {
      deals: [{ id: D, title: 'Montaj', stage: 'new', amount: 1500, currency: 'EUR', ...deal }],
      crm_activities: [{ id: D, subject: 'Sună', kind: 'call' }],
    },
  } as Parameters<typeof testHost>[0]);
const code = (p: Promise<unknown>) => p.then(() => 'done', (e) => e.code);

describe('moveDeal', () => {
  it('closes a won or lost deal today, and opens it again', async () => {
    const t = crm();
    expect(await t.action('moveDeal', { id: D, stage: 'lost', lost_reason: 'Preț' })).toMatchObject({ stage: 'lost', closed_on: today, lost_reason: 'Preț' });
    expect(await t.action('moveDeal', { id: D, stage: 'won' })).toMatchObject({ closed_on: today, lost_reason: null });
    expect(await t.action('moveDeal', { id: D, stage: 'negotiation' })).toMatchObject({ stage: 'negotiation', closed_on: null });
  });

  it('keeps the day a deal was won when it is moved to where it is', async () => {
    const t = crm({ stage: 'won', closed_on: '2026-01-05' });
    expect(await t.action('moveDeal', { id: D, stage: 'won' })).toMatchObject({ closed_on: '2026-01-05' });
  });
});

it('an activity is done once', async () => {
  const t = crm();
  expect(((await t.action('completeActivity', { id: D })) as Row).done_at).toBeTruthy();
  expect(await code(t.action('completeActivity', { id: D }))).toBe('already_done');
});
