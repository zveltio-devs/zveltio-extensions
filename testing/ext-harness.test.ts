// The harness hands an extension the ENGINE's helpers for what #858 took off
// `ctx.db`: the identity and tenant-facts members of `ctx.internals`, tenant
// entry, and `ctx.DDLManager`'s catalogue reads. Before, the first threw as an
// unrecorded member, `withTenantIsolation` never ran its callback, and every
// DDLManager read answered `undefined` — so no extension moved off raw SQL could
// be tested on the path it moved to.
import { describe, expect, it } from 'bun:test';
import { join } from 'path';
import { mountForTest } from './ext-harness';

const d = process.env.TEST_DATABASE_URL && process.env.BETTER_AUTH_SECRET ? describe : describe.skip;
const ENGINE = join(import.meta.dir, '..', 'content', 'documents', 'engine');
const DEFAULT_TENANT = '00000000-0000-0000-0000-000000000001';

d('ext-harness: the engine helpers behind ctx', () => {
  it('ctx.internals.isSingleTenantInstance is the engine’s', async () => {
    const { app, ctx } = await mountForTest(ENGINE);
    app.get('/__single', async (c: any) => c.json({ single: await ctx.internals.isSingleTenantInstance() }));
    const res = await app.request('/__single');
    expect(res.status).toBe(200);
    expect(typeof ((await res.json()) as { single: unknown }).single).toBe('boolean');
  });

  it('withTenantIsolation enters the tenant and hands its callback a retired handle (ADR 0062)', async () => {
    const { app, ctx } = await mountForTest(ENGINE);
    app.get('/__enter', async (c: any) =>
      c.json(
        await ctx.internals.withTenantIsolation(DEFAULT_TENANT, async (trx: any) => {
          try {
            trx.selectFrom('user');
            return 'reached';
          } catch (e) {
            return (e as Error).message;
          }
        }),
      ),
    );
    const res = await app.request('/__enter');
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toContain('retired (ADR 0062)');
  });

  it('entering another tenant needs tenant:enter, as in the engine', async () => {
    const { ctx } = await mountForTest(ENGINE);
    await expect(
      ctx.internals.withTenantIsolation('00000000-0000-0000-0000-0000000000ff', async () => 1),
    ).rejects.toThrow(/tenant:enter/);
  });

  it('ctx.db, ctx.adminDb and ctx.reqDb(c) refuse on first use, as in the engine (ADR 0062)', async () => {
    const { ctx } = await mountForTest(ENGINE);
    for (const h of [ctx.db, ctx.adminDb, ctx.reqDb({} as never)]) {
      expect(() => h.selectFrom('zvd_x')).toThrow(/retired \(ADR 0062\)/);
    }
  });
});
