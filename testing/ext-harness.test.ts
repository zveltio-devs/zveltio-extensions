// An extension's context refuses here what it refuses in the engine.
import { describe, expect, it } from 'bun:test';
import { join } from 'path';
import { mountForTest } from './ext-harness';

const d = process.env.TEST_DATABASE_URL && process.env.BETTER_AUTH_SECRET ? describe : describe.skip;
const ENGINE = join(import.meta.dir, '..', 'content', 'documents', 'engine');

d('ext-harness: the engine helpers behind ctx', () => {
  it('ctx.db, ctx.adminDb and ctx.reqDb(c) refuse on first use, as in the engine (ADR 0062)', async () => {
    const { ctx } = await mountForTest(ENGINE);
    for (const h of [ctx.db, ctx.adminDb, ctx.reqDb({} as never)]) {
      expect(() => h.selectFrom('zvd_x')).toThrow(/retired \(ADR 0062\)/);
    }
  });
});
