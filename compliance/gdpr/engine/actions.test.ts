// The GDPR actions over an in-memory data API. What the data API checks (the
// rules on each collection, `writtenBy`, `expect`) is tested in the engine; this
// proves what each action reads and what it writes.
import { describe, expect, it, setSystemTime } from 'bun:test';
import { uid } from '../../../testing/seed';
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { gdprActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost(rows: Record<string, Row[]> = {}, beforeWrite?: TestHostOptions['beforeWrite']) {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a, rows, timezone: 'Europe/Bucharest', beforeWrite });
  return { host, rows: host.rows };
}

describe('consents', () => {
  it('records a consent and withdraws it once', async () => {
    const { host, rows } = fakeHost();
    const c = (await host.action('giveConsent', { purpose: 'newsletter', granted: true })) as Row;
    expect(c).toMatchObject({ purpose: 'newsletter', granted: true, source: 'web', processing_activity_id: null });
    const w = (await host.action('withdrawConsent', { id: c.id })) as Row;
    expect(w.granted).toBe(false);
    expect(typeof w.withdrawn_at).toBe('string');
    await expect(host.action('withdrawConsent', { id: c.id })).rejects.toMatchObject({ code: 'already_withdrawn' });
    expect(rows('gdpr_consent_records')).toHaveLength(1);
  });

  it('refuses a consent it cannot read', async () => {
    const { host } = fakeHost();
    await expect(host.action('withdrawConsent', { id: uid('nope') })).rejects.toMatchObject({ code: 'consent_not_found' });
  });
});

describe('subject requests', () => {
  it('is due 30 days after the tenant’s today, pending', async () => {
    // 23:30 UTC on 31 Jan is already 1 Feb in Bucharest: the due date counts from there.
    setSystemTime(new Date('2027-01-31T23:30:00Z'));
    try {
      const { host } = fakeHost();
      const r = (await host.action('submitRequest', { request_type: 'access' })) as Row;
      expect(r).toMatchObject({ request_type: 'access', status: 'pending', due_date: '2027-03-03' });
    } finally {
      setSystemTime();
    }
  });

  it('records each status change as a decision, and completion time', async () => {
    const { host, rows } = fakeHost();
    const r = (await host.action('submitRequest', { request_type: 'erasure' })) as Row;
    await host.action('setRequestStatus', { id: r.id, status: 'in_progress' });
    const done = (await host.action('setRequestStatus', { id: r.id, status: 'completed', notes: 'erased' })) as Row;
    expect(done.status).toBe('completed');
    expect(typeof done.completed_at).toBe('string');
    expect(rows('gdpr_request_decisions').map((d) => [d.from_status, d.to_status, d.notes])).toEqual([
      ['pending', 'in_progress', null],
      ['in_progress', 'completed', 'erased'],
    ]);
  });

  it('names the person staff record it for, and refuses a rejection without a reason', async () => {
    const { host, rows } = fakeHost();
    const r = (await host.action('submitRequest', { request_type: 'access', subject: 'Ana Pop' })) as Row;
    expect(r.subject).toBe('Ana Pop');
    for (const notes of [undefined, '  ']) {
      await expect(host.action('setRequestStatus', { id: r.id, status: 'rejected', notes })).rejects.toMatchObject({ code: 'reason_required' });
    }
    expect(rows('gdpr_request_decisions')).toEqual([]);
    const done = (await host.action('setRequestStatus', { id: r.id, status: 'rejected', notes: 'No such person here.' })) as Row;
    expect(done.status).toBe('rejected');
    const c = (await host.action('giveConsent', { purpose: 'newsletter', granted: true, subject: 'Ana Pop' })) as Row;
    expect(c.subject).toBe('Ana Pop');
  });

  it('refuses a change out of a closed request, and to the same status', async () => {
    const { host, rows } = fakeHost({
      gdpr_subject_requests: [
        { id: uid('r1'), status: 'rejected' },
        { id: uid('r2'), status: 'in_progress' },
      ],
    });
    await expect(host.action('setRequestStatus', { id: uid('r1'), status: 'completed' })).rejects.toMatchObject({
      code: 'invalid_transition',
    });
    await expect(host.action('setRequestStatus', { id: uid('r2'), status: 'in_progress' })).rejects.toMatchObject({
      code: 'invalid_transition',
    });
    expect(rows('gdpr_request_decisions')).toEqual([]);
  });

  it('refuses when another request changed the status first', async () => {
    const { host, rows } = fakeHost({ gdpr_subject_requests: [{ id: uid('r1'), status: 'pending' }] }, (w) => {
      if (w.op === 'update') w.rows('gdpr_subject_requests')[0]!.status = 'withdrawn';
    });
    await expect(host.action('setRequestStatus', { id: uid('r1'), status: 'completed' })).rejects.toMatchObject({
      code: 'record_busy',
    });
    expect(rows('gdpr_request_decisions')).toEqual([]);
  });
});
