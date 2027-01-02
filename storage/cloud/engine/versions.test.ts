// A new version is a stored file the caller uploaded and hands the action
// (`$files.read`, ADR 0052), recorded as a history row as the caller — on the
// engine's real `/ext/*` chain (`onEngine`). Each member holds per-user grants on
// `cloud_file_versions`, so the engine's rules, not this extension, decide what
// is written and what is pruned.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { onEngine } from '../../../testing/ext-harness';

const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const BASE = '/ext/storage/cloud';
const V = 'cloud_file_versions';

d('storage/cloud — file versions', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  const tag = `cloudv-${Date.now()}`;
  const who: Record<'writer' | 'pruner' | 'reader', { cookie: string; userId: string }> = {} as never;

  beforeAll(async () => {
    e = await onEngine(import.meta.dir);
    const member = (actions: string[]) =>
      e.harness.createMemberSession(e.engineApp, e.db, { grants: [{ collection: V, actions }] });
    who.writer = await member(['read', 'create', 'execute']);
    who.pruner = await member(['read', 'create', 'delete', 'execute']);
    who.reader = await member(['read', 'execute']);
  }, 120_000);

  afterAll(async () => {
    if (!e) return;
    const users = Object.values(who).map((u) => u.userId);
    await e.harness.asEveryTenant(e.db, (trx: any) =>
      e.sql`DELETE FROM zv_media_files WHERE created_by IN (${e.sql.join(users)})`.execute(trx),
    );
    await e.done();
  });

  const act = (u: { cookie: string }, action: string, body: unknown) =>
    e.app.request(`${BASE}/actions/${action}`, {
      method: 'POST',
      headers: { cookie: u.cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  /** Upload `name` as `u`, then hand it to `addFileVersion` as a version of `fileId`. */
  const upload = async (u: { cookie: string }, fileId: string, name: string, hand = true) => {
    const file = await original(u, name);
    return act(u, 'addFileVersion', { file_id: fileId, file, ...(hand ? { $files: { read: [file] } } : {}) });
  };
  /** A file of `u`'s, through the engine's own `/api/storage/upload`. */
  const original = async (u: { cookie: string }, name = `${tag}-orig.txt`) => {
    const form = new FormData();
    form.append('file', new File([`bytes of ${name}`], name, { type: 'text/plain' }));
    const res = await e.engineApp.request('/api/storage/upload', {
      method: 'POST',
      headers: { cookie: u.cookie },
      body: form,
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { file: { id: string } }).file.id;
  };
  const history = (fileId: string) =>
    e.harness.asEveryTenant(e.db, (trx: any) =>
      e.sql`SELECT id, version::int AS version, version_file_id, created_by FROM zvd_${e.sql.raw(V)}
             WHERE file_id = ${fileId} ORDER BY version`.execute(trx),
    ).then((r: any) => r.rows as Array<{ id: string; version: number; version_file_id: string; created_by: string }>);
  const fileRow = (id: string) =>
    e.harness.asEveryTenant(e.db, (trx: any) =>
      e.sql`SELECT created_by, visibility FROM zv_media_files WHERE id = ${id}`.execute(trx),
    ).then((r: any) => r.rows[0] as { created_by: string; visibility: string } | undefined);
  const named = (name: string) =>
    e.harness.asEveryTenant(e.db, (trx: any) =>
      e.sql`SELECT id FROM zv_media_files WHERE original_name = ${name}`.execute(trx),
    ).then((r: any) => r.rows.length as number);

  it('records the handed file as the version after version 1, as the caller', async () => {
    const fileId = await original(who.writer);
    const res = await upload(who.writer, fileId, `${tag}-v2.txt`);
    expect(res.status).toBe(200);
    const rows = await history(fileId);
    expect(rows.map((r) => r.version)).toEqual([1, 2]);
    expect(rows[0]!.version_file_id).toBe(fileId);
    expect(rows.every((r) => r.created_by === who.writer.userId)).toBe(true);
    expect(await fileRow(rows[1]!.version_file_id)).toEqual({ created_by: who.writer.userId, visibility: 'personal' });
  });

  it('refuses a file the request did not hand it, and records nothing', async () => {
    const fileId = await original(who.writer);
    const res = await upload(who.writer, fileId, `${tag}-unhanded.txt`, false);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('file_not_granted');
    expect(await history(fileId)).toEqual([]);
  });

  it('records nothing when the caller may not create a history row', async () => {
    const fileId = crypto.randomUUID();
    expect((await upload(who.reader, fileId, `${tag}-refused.txt`)).status).toBe(403);
    expect(await history(fileId)).toEqual([]);
  });

  it('restores an older version as a new one pointing at its file', async () => {
    const fileId = await original(who.writer);
    await upload(who.writer, fileId, `${tag}-r2.txt`);
    const [v1] = await history(fileId);
    const res = await act(who.writer, 'restoreVersion', { version_id: v1!.id });
    expect(res.status).toBe(200);
    const rows = await history(fileId);
    expect(rows.map((r) => [r.version, r.version_file_id])).toEqual([
      [1, fileId],
      [2, rows[1]!.version_file_id],
      [3, fileId],
    ]);
  });

  it('prunes past 20 versions only as far as the caller may delete', async () => {
    for (const u of [who.writer, who.pruner]) {
      const fileId = await original(u);
      for (let i = 2; i <= 22; i++) {
        expect((await upload(u, fileId, `${tag}-${u.userId}-p${i}.txt`)).status).toBe(200);
      }
      const rows = await history(fileId);
      if (u === who.writer) {
        // No delete on the collection: nothing goes.
        expect(rows.map((r) => r.version)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
        continue;
      }
      expect(rows.map((r) => r.version)).toEqual(Array.from({ length: 20 }, (_, i) => i + 3));
      // Version 1 is the file itself: its row goes, the file stays. Version 2's file goes with it.
      expect(await fileRow(fileId)).toBeDefined();
      expect(await named(`${tag}-${u.userId}-p2.txt`)).toBe(0);
      expect(await named(`${tag}-${u.userId}-p3.txt`)).toBe(1);
    }
  }, 120_000);

  it('never owns the original, handed as its own new version', async () => {
    const u = who.pruner;
    const fileId = await original(u);
    const handed = { file_id: fileId, file: fileId, $files: { read: [fileId] } };
    expect((await act(u, 'addFileVersion', handed)).status).toBe(200);
    const v2 = (await history(fileId))[1]!;
    const gone = await e.engineApp.request(`/api/data/${V}/${v2.id}`, { method: 'DELETE', headers: { cookie: u.cookie } });
    expect(gone.ok).toBe(true);
    expect(await fileRow(fileId)).toBeDefined();
  });

  it('owns a file no other version names, so deleting one version takes no file of another', async () => {
    const u = who.pruner;
    const give = (fileId: string, file: string) => act(u, 'addFileVersion', { file_id: fileId, file, $files: { read: [file] } });
    const drop = (id: string) =>
      e.engineApp.request(`/api/data/${V}/${id}`, { method: 'DELETE', headers: { cookie: u.cookie } });
    // `other` has a history of its own; `twice` is given two times.
    const [fileId, other, twice] = [await original(u), await original(u), await original(u)];
    await upload(u, other, `${tag}-o2.txt`);
    for (const f of [other, twice, twice]) expect((await give(fileId, f)).status).toBe(200);
    const [, v2, , v4] = await history(fileId);
    for (const v of [v2!, v4!]) expect((await drop(v.id)).ok).toBe(true);
    expect(await fileRow(other)).toBeDefined();
    expect(await fileRow(twice)).toBeDefined();
  });

  it('keeps an old version while one restored from it is kept', async () => {
    const u = who.pruner;
    const fileId = await original(u);
    await upload(u, fileId, `${tag}-k2.txt`);
    const v2 = (await history(fileId))[1]!;
    expect((await act(u, 'restoreVersion', { version_id: v2.id })).status).toBe(200);
    for (let i = 4; i <= 22; i++) await upload(u, fileId, `${tag}-k${i}.txt`);
    // 3 (restored from 2) is among the last 20, so 2 and its file stay; 1 goes.
    expect((await history(fileId)).map((r) => r.version)).toEqual(Array.from({ length: 21 }, (_, i) => i + 2));
    expect(await fileRow(v2.version_file_id)).toBeDefined();
    // 3 goes now, and 2, which no kept version names any more, with it.
    await upload(u, fileId, `${tag}-k23.txt`);
    expect((await history(fileId)).map((r) => r.version)).toEqual(Array.from({ length: 20 }, (_, i) => i + 4));
    expect(await named(`${tag}-k2.txt`)).toBe(0);
  }, 120_000);
});
