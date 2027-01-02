// The draft actions over an in-memory data API. What the data API checks (the
// rules on each collection, `writtenBy`, `expect`, the unique version key) is
// tested in the engine; this proves what each action reads and what it writes.
import { describe, expect, it } from 'bun:test';
import { nums, uid } from '../../../testing/seed';
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { draftActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost(rows: Record<string, Row[]> = {}, beforeWrite?: TestHostOptions['beforeWrite']) {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a, rows, timezone: 'Europe/Bucharest', beforeWrite });
  return { host, rows: host.rows };
}

const draft = (extra: Row = {}): Row => ({
  id: uid('d1'),
  review_status: 'draft',
  published_at: null,
  created_by: 'author-1',
  draft_data: { title: 'v2' },
  target_collection: 'pages',
  record_id: uid('r1'),
  ...extra,
});

describe('reviewDraft', () => {
  it('approves the draft as it is once locked, not as first read', async () => {
    // The author's edit commits while this request waits for the row lock.
    const { host, rows } = fakeHost({ content_drafts: [draft()] }, (w) => {
      if (w.op === 'update') w.rows('content_drafts')[0]!.draft_data = { title: 'v3' };
    });
    await host.action('reviewDraft', { id: uid('d1'), decision: 'approved' });
    expect(rows('content_drafts')[0]!.approved_data).toMatchObject({ data: { title: 'v3' } });
  });

  it('records the decision with the author and moves review_status', async () => {
    const { host, rows } = fakeHost({ content_drafts: [draft()] });
    const d = (await host.action('reviewDraft', { id: uid('d1'), decision: 'approved', note: 'ok' })) as Row;
    expect(d).toMatchObject({ draft_id: uid('d1'), decision: 'approved', note: 'ok', draft_author: 'author-1' });
    expect(rows('content_drafts')[0]).toMatchObject({
      review_status: 'approved',
      approved_data: { target_collection: 'pages', record_id: uid('r1'), data: { title: 'v2' } },
    });
  });

  it('refuses a published draft, a missing one, and a draft changed meanwhile', async () => {
    const published = fakeHost({ content_drafts: [draft({ published_at: '2026-11-01T00:00:00Z' })] });
    await expect(published.host.action('reviewDraft', { id: uid('d1'), decision: 'approved' })).rejects.toMatchObject({ code: 'already_published' });
    await expect(fakeHost().host.action('reviewDraft', { id: uid('nope'), decision: 'approved' })).rejects.toMatchObject({ code: 'draft_not_found' });
    const raced = fakeHost({ content_drafts: [draft()] }, (w) => {
      if (w.op === 'update') w.rows('content_drafts')[0]!.review_status = 'rejected';
    });
    await expect(raced.host.action('reviewDraft', { id: uid('d1'), decision: 'approved' })).rejects.toMatchObject({ code: 'record_busy' });
    expect(raced.rows('content_draft_decisions')).toHaveLength(0);
  });
});

describe('snapshotDraft', () => {
  it('numbers each snapshot after the last one of the same draft', async () => {
    const { host, rows } = fakeHost({
      content_drafts: [draft()],
      content_draft_snapshots: [{ id: uid('s0'), draft_id: uid('other'), version: 7 }],
    });
    expect(nums(await host.action('snapshotDraft', { id: uid('d1') }))).toMatchObject({ version: 1, snapshot_data: { title: 'v2' } });
    expect(nums(await host.action('snapshotDraft', { id: uid('d1'), description: 'b' }))).toMatchObject({ version: 2, description: 'b' });
    expect(rows('content_draft_snapshots')).toHaveLength(3);
    expect(rows('content_drafts')[0]!.snapshot_count).toBe(2);
  });

  it('numbers from the draft count, not from the snapshots the caller sees', async () => {
    // Versions 3-5 are hidden from this caller by a row rule; the count is not.
    const { host } = fakeHost({
      content_drafts: [draft({ snapshot_count: 5 })],
      content_draft_snapshots: [{ id: uid('s2'), draft_id: uid('d1'), version: 2 }],
    });
    expect(nums(await host.action('snapshotDraft', { id: uid('d1') }))).toMatchObject({ version: 6 });
  });

  it('refuses, busy, when another snapshot took the number first', async () => {
    const { host } = fakeHost({ content_drafts: [draft({ snapshot_count: 1 })] }, (w) => {
      w.rows('content_drafts')[0]!.snapshot_count = 2;
    });
    await expect(host.action('snapshotDraft', { id: uid('d1') })).rejects.toMatchObject({ code: 'snapshot_busy' });
  });
});
