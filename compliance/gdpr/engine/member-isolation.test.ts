// Members of one tenant against a REAL engine (`onEngine`), on a fresh install
// of what the extension declares (ADR 0058 decision 3, amended): the owner-only
// row rule `tenant_member: created_by eq user_id` on the consents and the
// subject requests, and `gdpr_request_decisions` withheld from the default
// grants. The only operator step is the one a real operator takes: a DPO role
// granted on the decisions. What only the real chain can show: a member neither
// reads nor withdraws another member's consent, no member decides a request,
// the DPO does, and a caller's own-rows read holds only their rows.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { onEngine } from '../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ENGINE = join(import.meta.dir, '..', '..', '..', '..', 'zveltio', 'packages', 'engine', 'src');
/** What the README tells an operator to grant the role that decides requests. */
const DPO_GRANTS = [
  ['gdpr_request_decisions', 'execute'],
  ['gdpr_request_decisions', 'create'],
  ['gdpr_request_decisions', 'read'],
  ['gdpr_subject_requests', 'read'],
  ['gdpr_subject_requests', 'update'],
];

d('compliance/gdpr — one member cannot act on another member’s records', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  const s = { a: { cookie: '', userId: '' }, b: { cookie: '', userId: '' }, dpo: { cookie: '', userId: '' }, memberDpo: { cookie: '', userId: '' } };

  const run = (action: string, body: unknown, cookie: string) =>
    e.app.request(`/ext/compliance/gdpr/actions/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    });
  const result = async (res: Response) => ((await res.json()) as { result: Any }).result;
  const ids = async (collection: string, cookie: string) =>
    ((await (await e.engineApp.request(`/api/data/${collection}`, { headers: { cookie } })).json()) as Any).records.map(
      (r: Any) => r.id,
    );
  const consent = async (id: string) =>
    (await e.sql`SELECT granted, withdrawn_at FROM zvd_gdpr_consent_records WHERE id = ${id}`.execute(e.db)).rows[0];
  const status = async (id: string) =>
    (await e.sql`SELECT status FROM zvd_gdpr_subject_requests WHERE id = ${id}`.execute(e.db)).rows[0].status;

  beforeAll(async () => {
    e = await onEngine(import.meta.dir);
    const { grantTenantMembership } = (await import(join(ENGINE, 'lib', 'identity.js'))) as Any;
    const { DEFAULT_TENANT_ID } = (await import(join(ENGINE, 'lib', 'tenancy', 'tenant-manager.js'))) as Any;
    const member = async (grade: 'member' | 'viewer') => {
      const u = await e.harness.createMemberSession(e.engineApp, e.db, { grants: [] });
      await grantTenantMembership(e.db, { id: DEFAULT_TENANT_ID, slug: null }, u.userId, grade, { reopen: true });
      return u;
    };
    s.a = await member('member');
    s.b = await member('member');
    // The DPO is not a `tenant_member` (the declared rule would bind them): a
    // viewer holding the operator's `gdpr_dpo` role.
    s.dpo = await member('viewer');
    s.memberDpo = await member('member');
    const god = await e.harness.createGodSession(e.engineApp, e.db);
    const admin = (path: string, body: unknown) =>
      e.engineApp.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: god },
        body: JSON.stringify(body),
      });
    for (const [resource, action] of DPO_GRANTS) {
      expect((await admin('/api/permissions/policies', { subject: 'gdpr_dpo', resource, action })).status).toBe(200);
    }
    expect((await admin('/api/permissions/policies', { subject: 'gdpr_dpo', resource: 'data', action: 'view_all' })).status).toBe(200);
    for (const who of [s.dpo, s.memberDpo]) {
      expect((await admin('/api/permissions/roles', { userId: who.userId, role: 'gdpr_dpo' })).status).toBe(200);
    }
  }, 120_000);

  afterAll(async () => {
    if (e) await e.done();
  });

  it('a member neither reads nor withdraws another member’s consent; their own, yes', async () => {
    const mine = await result(await run('giveConsent', { purpose: 'newsletter', granted: true }, s.a.cookie));
    expect(mine.created_by).toBe(s.a.userId);
    await run('giveConsent', { purpose: 'profiling', granted: true }, s.b.cookie);

    expect(await ids('gdpr_consent_records', s.b.cookie)).not.toContain(mine.id);
    const res = await run('withdrawConsent', { id: mine.id }, s.b.cookie);
    expect(res.status).toBe(404);
    expect((await consent(mine.id)).withdrawn_at).toBeNull();

    expect((await run('withdrawConsent', { id: mine.id }, s.a.cookie)).status).toBe(200);
    expect(await consent(mine.id)).toMatchObject({ granted: false });
  });

  it('no member decides a request, their own included; the DPO decides any', async () => {
    const req = await result(await run('submitRequest', { request_type: 'erasure' }, s.a.cookie));
    expect(await ids('gdpr_subject_requests', s.b.cookie)).not.toContain(req.id);
    expect(await ids('gdpr_subject_requests', s.a.cookie)).toContain(req.id);

    expect((await run('setRequestStatus', { id: req.id, status: 'completed' }, s.b.cookie)).status).toBe(403);
    expect((await run('setRequestStatus', { id: req.id, status: 'rejected' }, s.a.cookie)).status).toBe(403);
    expect(await status(req.id)).toBe('pending');

    const done = await run('setRequestStatus', { id: req.id, status: 'completed', notes: 'erased' }, s.dpo.cookie);
    expect(done.status).toBe(200);
    expect(await status(req.id)).toBe('completed');
    const decisions = await e.sql`SELECT created_by, to_status FROM zvd_gdpr_request_decisions
                                   WHERE request_id = ${req.id}`.execute(e.db);
    expect(decisions.rows).toEqual([{ created_by: s.dpo.userId, to_status: 'completed' }]);
  });

  it('a member takes back their own open request, no one else’s', async () => {
    const req = await result(await run('submitRequest', { request_type: 'objection' }, s.b.cookie));
    expect((await run('withdrawRequest', { id: req.id }, s.a.cookie)).status).toBe(404);
    expect((await run('withdrawRequest', { id: req.id }, s.b.cookie)).status).toBe(200);
    expect(await status(req.id)).toBe('withdrawn');
    expect((await run('withdrawRequest', { id: req.id }, s.b.cookie)).status).toBe(409);
  });

  it('a DPO who is a plain member too is told why they cannot decide', async () => {
    const req = await result(await run('submitRequest', { request_type: 'access' }, s.b.cookie));
    const res = await run('setRequestStatus', { id: req.id, status: 'completed' }, s.memberDpo.cookie);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('decider_is_member');
    expect(await status(req.id)).toBe('pending');
  });

  it('the Art. 15 read of their own rows: the data API filtered on created_by, no one else’s', async () => {
    const theirs = await result(await run('giveConsent', { purpose: 'theirs', granted: true }, s.b.cookie));
    const theirReq = await result(await run('submitRequest', { request_type: 'access' }, s.b.cookie));
    const own = async (collection: string, who: { cookie: string; userId: string }) =>
      (
        (await (
          await e.engineApp.request(`/api/data/${collection}?created_by[eq]=${who.userId}&limit=500`, {
            headers: { cookie: who.cookie },
          })
        ).json()) as Any
      ).records as Any[];
    // The DPO reads every member's requests; their own filter still answers only their own.
    for (const who of [s.a, s.dpo]) {
      const consents = await own('gdpr_consent_records', who);
      const requests = await own('gdpr_subject_requests', who);
      for (const row of [...consents, ...requests]) expect(row.created_by).toBe(who.userId);
      expect(consents.map((r) => r.id)).not.toContain(theirs.id);
      expect(requests.map((r) => r.id)).not.toContain(theirReq.id);
    }
    expect((await own('gdpr_consent_records', s.a)).map((r) => r.purpose).sort()).toEqual(['newsletter']);
    expect((await own('gdpr_subject_requests', s.a)).map((r) => r.request_type)).toEqual(['erasure']);
  });
});
