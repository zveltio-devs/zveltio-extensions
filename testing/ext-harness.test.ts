// The harness hands an extension the ENGINE's helpers for what #858 took off
// `ctx.db`: the identity and tenant-facts members of `ctx.internals` and
// `ctx.DDLManager`'s catalogue reads. Before, the first threw as an unrecorded
// member and every DDLManager read answered `undefined` — so no extension moved
// off raw SQL could be tested on the path it moved to.
import { describe, expect, it } from 'bun:test';
import { join } from 'path';
import { mountForTest } from './ext-harness';

const d = process.env.TEST_DATABASE_URL && process.env.BETTER_AUTH_SECRET ? describe : describe.skip;
const ENGINE = join(import.meta.dir, '..', 'content', 'documents', 'engine');

d('ext-harness: the engine helpers behind ctx', () => {
  it('ctx.internals.isSingleTenantInstance is the engine’s', async () => {
    const { app, ctx } = await mountForTest(ENGINE);
    app.get('/__single', async (c: any) => c.json({ single: await ctx.internals.isSingleTenantInstance() }));
    const res = await app.request('/__single');
    expect(res.status).toBe(200);
    expect(typeof ((await res.json()) as { single: unknown }).single).toBe('boolean');
  });

  it('ctx.db, ctx.adminDb and ctx.reqDb(c) refuse on first use, as in the engine (ADR 0062)', async () => {
    const { ctx } = await mountForTest(ENGINE);
    for (const h of [ctx.db, ctx.adminDb, ctx.reqDb({} as never)]) {
      expect(() => h.selectFrom('zvd_x')).toThrow(/retired \(ADR 0062\)/);
    }
  });
});
