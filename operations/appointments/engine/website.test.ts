// Online booking on a REAL engine (`onEngine`), the bundle PACKED: the public
// routes, the job they queue, and two bookings of one time at the same moment.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { onEngine } from '../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ENGINE = join(import.meta.dir, '../../../../zveltio/packages/engine/src');
const EXT = '/ext/operations/appointments';
const DAY = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

d('operations/appointments takes bookings from a website', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  let cookie = '';
  let ana: Any;
  let cut: Any;
  let settings: Any;

  const send = async (path: string, body?: unknown, headers: Record<string, string> = {}, method = body ? 'POST' : 'GET') => {
    const app = path.startsWith('/ext/') ? e.app : e.engineApp;
    const res = await app.request(path, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status as number, body: (await res.json().catch(() => null)) as Any };
  };
  const make = async (collection: string, body: unknown) => {
    const { status, body: b } = await send(`/api/data/${collection}`, body, { cookie });
    expect([collection, status < 300, b.errors]).toEqual([collection, true, undefined]);
    return b.record ?? b.data ?? b;
  };
  const rows = async (q: Any) => (await q.execute(e.db)).rows as Any[];
  const requests = (email: string) => rows(e.sql`SELECT * FROM zvd_appointment_requests WHERE client_email = ${email}`);
  const asked = async (email: string) => {
    for (let i = 0; i < 200 && !(await requests(email)).length; i++) await Bun.sleep(100);
    return requests(email);
  };
  const wants = (hour: string, email: string) => ({ resource_id: ana.id, service_id: cut.id, starts_at: `${DAY}T${hour}:00Z`, client_name: 'Eva', client_email: email });

  beforeAll(async () => {
    e = await onEngine(import.meta.dir);
    cookie = await e.harness.createGodSession(e.engineApp, e.db);
    ana = await make('appointment_resources', { name: 'Ana' });
    cut = await make('appointment_services', { name: 'Cut', minutes: 30, price: 80 });
    await make('appointment_hours', { resource_id: ana.id, first_day: 'mon', last_day: 'sun', opens: '09:00', closes: '11:00' });
    // What README.md asks of the administrator (engine ADR 0102): the job books for a stranger, who may not read these.
    const { putFieldPermit } = await import(join(ENGINE, 'lib/data/index.js'));
    for (const field of ['resource_id', 'service_id']) await putFieldPermit(e.db, { collection_name: 'appointments', field_name: field, permit: 'link_unreadable' });
  }, 180_000);
  afterAll(async () => {
    await e?.done();
  });

  it('says nothing and books nothing until it is turned on', async () => {
    expect((await send(`${EXT}/services`)).status).toBe(404);
    expect((await send(`${EXT}/free?resource=${ana.id}&service=${cut.id}&day=${DAY}`)).status).toBe(404);
    expect((await send(`${EXT}/book`, wants('09:00', 'early@example.com'))).status).toBe(404);
  });

  it('gives the services and the free times, and never who came', async () => {
    settings = await make('appointment_settings', { online: true, language: 'en' });
    // The minute's job writes it on a running engine.
    await rows(e.sql`UPDATE zvd_appointment_settings SET zone = 'UTC' WHERE id = ${settings.id}::uuid`);
    const offer = await send(`${EXT}/services`);
    expect(offer.body.services).toMatchObject([{ id: cut.id, name: 'Cut', minutes: 30 }]);
    expect(offer.body.resources).toEqual([{ id: ana.id, name: 'Ana' }]);

    const staff = await send(`${EXT}/actions/book`, wants('09:30', 'secret@example.com'), { cookie });
    expect(staff.status).toBe(200);
    const free = await send(`${EXT}/free?resource=${ana.id}&service=${cut.id}&day=${DAY}`);
    expect(free.body).toEqual({ free: ['09:00', '10:00', '10:30'].map((h) => `${DAY}T${h}:00.000Z`) });
    expect((await send(`${EXT}/free?resource=x&service=&day=soon`)).status).toBe(400);
    // The lists themselves stay closed to a visitor.
    expect((await send('/api/data/appointments')).status).toBeGreaterThanOrEqual(400);
  });

  it('lets a colleague who administers nothing book and move', async () => {
    const { grantTenantMembership } = await import(join(ENGINE, 'lib/identity.js'));
    const { DEFAULT_TENANT_ID } = await import(join(ENGINE, 'lib/tenancy/tenant-manager.js'));
    const u = await e.harness.createMemberSession(e.engineApp, e.db, { grants: [] });
    await grantTenantMembership(e.db, { id: DEFAULT_TENANT_ID, slug: null }, u.userId, 'member', { reopen: true });
    const made = await send(`${EXT}/actions/book`, wants('09:00', 'own@example.com'), { cookie: u.cookie });
    expect([made.status, made.body.detail]).toEqual([200, undefined]);
    const moved = await send(`${EXT}/actions/move`, { id: made.body.result.id, resource_id: ana.id, starts_at: `${DAY}T10:30:00Z` }, { cookie: u.cookie });
    expect([moved.status, moved.body.detail]).toEqual([200, undefined]);
  });

  it('books through the job, and gives one time to one of two who ask at once', async () => {
    const answers = await Promise.all(['one@example.com', 'two@example.com'].map((m) => send(`${EXT}/book`, wants('10:00', m))));
    expect(answers.map((a) => a.status)).toEqual([202, 202]);
    const both = [...(await asked('one@example.com')), ...(await asked('two@example.com'))];
    expect(both.map((r) => String(r.refused)).sort()).toEqual(['null', 'taken']);
    expect(await rows(e.sql`SELECT id FROM zvd_appointments WHERE starts_at = ${`${DAY}T10:00:00Z`}::timestamptz`)).toHaveLength(1);
    expect((await send(`${EXT}/book`, { ...wants('09:00', 'x@example.com'), client_name: ' ' })).status).toBe(400);
  }, 60_000);
});
