// The document library on a REAL engine (`onEngine`), the bundle PACKED: the
// fixed address a visitor opens, the versions behind it, and several files at once.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { onEngine } from '../../../testing/ext-harness';
import { addressOf } from './library';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ENGINE = join(import.meta.dir, '../../../../zveltio/packages/engine/src');
const EXT = '/ext/storage/cloud';
const TODAY = new Date().toISOString().slice(0, 10);

describe('the address of a file', () => {
  it('is its name, safe and the same for the same name', () => {
    expect(addressOf('Hotărâre nr. 5.PDF')).toBe('hotarare-nr-5.pdf');
    expect(addressOf('Łódź_Straße (2027).xlsx')).toBe('lodz-strasse-2027.xlsx');
    expect(addressOf('Решение 5.pdf')).not.toBe(addressOf('Приказ 5.pdf'));
    expect(addressOf('../../etc/passwd')).toBe('etc-passwd');
    expect(addressOf('???.pdf')).toBe('document.pdf');
    expect(addressOf('README')).toBe('readme');
  });
});

d('storage/cloud: the document library', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  let god = '';
  let ana: Any;
  let dan: Any;
  const users: string[] = [];

  const send = async (path: string, cookie: string, body?: unknown, method = body ? 'POST' : 'GET') => {
    const res = await (path.startsWith('/ext/') ? e.app : e.engineApp).request(path, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status as number, body: (await res.json().catch(() => null)) as Any };
  };
  const upload = async (cookie: string, name: string, text: string) => {
    const form = new FormData();
    form.append('file', new File([text], name, { type: 'text/plain' }));
    const res = await e.engineApp.request('/api/storage/upload', { method: 'POST', headers: { cookie }, body: form });
    expect(res.status).toBe(201);
    return ((await res.json()) as Any).file.id as string;
  };
  const act = (cookie: string, action: string, body: Any, files: string[] = []) =>
    send(`${EXT}/actions/${action}`, cookie, { ...body, ...(files.length ? { $files: { read: files } } : {}) });
  const ok = async (p: Promise<{ status: number; body: Any }>) => {
    const r = await p;
    expect([r.status, r.body?.detail ?? r.body?.error]).toEqual([200, undefined]);
    return r.body.result;
  };
  const add = async (cookie: string, name: string, text: string, more: Any = {}) => {
    const file = await upload(cookie, name, text);
    return ok(act(cookie, 'addDocument', { file, ...more }, [file]));
  };
  const put = async (cookie: string, id: string, name: string, text: string) => {
    const file = await upload(cookie, name, text);
    return act(cookie, 'replaceDocument', { id, file }, [file]);
  };
  const doc = async (id: string) => (await send(`/api/data/cloud_documents/${id}`, god)).body;
  const versions = async (id: string) =>
    (await send(`/api/data/cloud_document_versions?sort=version&order=asc&filter=${encodeURIComponent(JSON.stringify({ document_id: id }))}`, god)).body.records as Any[];
  /** What a visitor with no session gets at the fixed address: the text, or the status that stopped them. */
  const visit = async (name: string): Promise<string | number> => {
    const first = await e.app.request(`${EXT}/d/${name}`, { redirect: 'manual' });
    if (first.status !== 302) return first.status;
    expect(first.headers.get('cache-control')).toBe('no-store');
    const second = await e.engineApp.request(first.headers.get('location')!);
    if (second.status !== 302) return second.status;
    const to = new URL(second.headers.get('location')!);
    const file = await e.engineApp.request(to.pathname + to.search);
    return file.status === 200 ? file.text() : file.status;
  };
  const stored = async (id: string) =>
    (await e.harness.asEveryTenant(e.db, (trx: Any) => e.sql`SELECT id FROM zv_media_files WHERE id = ${id}`.execute(trx))).rows.length as number;

  beforeAll(async () => {
    e = await onEngine(import.meta.dir);
    god = await e.harness.createGodSession(e.engineApp, e.db);
    const { grantTenantMembership } = await import(join(ENGINE, 'lib/identity.js'));
    const { DEFAULT_TENANT_ID } = await import(join(ENGINE, 'lib/tenancy/tenant-manager.js'));
    const member = async () => {
      const u = await e.harness.createMemberSession(e.engineApp, e.db, { grants: [] });
      await grantTenantMembership(e.db, { id: DEFAULT_TENANT_ID, slug: null }, u.userId, 'member', { reopen: true });
      users.push(u.userId);
      return u;
    };
    ana = await member();
    dan = await member();
  }, 180_000);
  afterAll(async () => {
    if (!e) return;
    const { getEnforcer, DEFAULT_TENANT_ID } = await import(join(ENGINE, 'lib/tenancy/index.js'));
    await (await getEnforcer()).removePolicy('public', DEFAULT_TENANT_ID, 'cloud_documents', 'read');
    await e.done();
  });

  it('opens nothing to a visitor until the administrator does what README.md says', async () => {
    const made = await add(ana.cookie, 'Lista de prețuri.txt', 'v1', { publish: true });
    expect(made.name).toBe('lista-de-preturi.txt');
    expect(await doc(made.id)).toMatchObject({ title: 'Lista de prețuri', file: { name: 'Lista de prețuri.txt', size: 2 }, status: 'published', published_on: TODAY, version: 1 });
    expect(await visit('lista-de-preturi.txt')).toBeGreaterThanOrEqual(401);

    const { getEnforcer, DEFAULT_TENANT_ID, invalidateAllPermissionCaches } = await import(join(ENGINE, 'lib/tenancy/index.js'));
    const { putFieldPermit } = await import(join(ENGINE, 'lib/data/index.js'));
    await (await getEnforcer()).addPolicy('public', DEFAULT_TENANT_ID, 'cloud_documents', 'read');
    await invalidateAllPermissionCaches();
    expect(await visit('lista-de-preturi.txt')).toBe(404);
    await putFieldPermit(e.db, { collection_name: 'cloud_documents', field_name: 'file', permit: 'open_file' });
    const rule = await send('/api/admin/rls', god, { collection: 'cloud_documents', role: 'public', filter_field: 'status', filter_op: 'eq', filter_value_source: 'static:published' });
    expect([rule.status < 300, rule.body]).toEqual([true, rule.body]);
    expect(await visit('lista-de-preturi.txt')).toBe('v1');
    expect(await visit('LISTA-DE-PRETURI.txt')).toBe('v1');
  });

  it('keeps the address through new versions, a colleague’s too, and brings one back', async () => {
    const { id } = await add(ana.cookie, 'Tarife.txt', 'one', { publish: true });
    await ok(put(dan.cookie, id, 'orice alt nume.txt', 'two') as Any);
    expect(await visit('tarife.txt')).toBe('two');
    const [first, second] = await versions(id);
    expect([first.version, first.origin, second.version, second.origin]).toEqual([1, 'new', 2, 'replaces']);
    // The version left behind is not a visitor's.
    const old = await e.engineApp.request(`/api/data/cloud_documents/${id}/files/earlier`);
    expect(old.status).toBe(404);
    expect((await e.engineApp.request(`/api/data/cloud_documents/${id}/files/file?file=${first.file.id}`)).status).toBe(404);

    await ok(act(dan.cookie, 'restoreDocument', { version_id: first.id }) as Any);
    expect(await visit('tarife.txt')).toBe('one');
    expect(await stored(second.file.id)).toBe(1);
    // The next one is numbered after the newest, not after the one brought back.
    await ok(put(ana.cookie, id, 'x.txt', 'three') as Any);
    expect((await versions(id)).map((v) => v.version)).toEqual([1, 2, 3]);
    expect(await visit('tarife.txt')).toBe('three');
  });

  it('leads old addresses to the document after a rename and after another kind of file', async () => {
    const { id } = await add(ana.cookie, 'Buget 2026.txt', 'b1', { publish: true });
    await ok(act(ana.cookie, 'renameDocument', { id, name: 'Bugetul firmei' }) as Any);
    await ok(put(ana.cookie, id, 'nou.csv', 'b2') as Any);
    expect((await doc(id)).name).toBe('bugetul-firmei.csv');
    for (const n of ['buget-2026.txt', 'bugetul-firmei.txt', 'bugetul-firmei.csv']) expect(await visit(n)).toBe('b2');
    // Its own old address is still its own; another document's is refused.
    await ok(act(ana.cookie, 'renameDocument', { id, name: 'bugetul-firmei.csv' }) as Any);
    const other = await add(ana.cookie, 'Buget 2026.txt', 'other');
    expect(other.name).toBe('buget-2026-2.txt');
    expect((await act(ana.cookie, 'renameDocument', { id: other.id, name: 'buget 2026' })).status).toBe(409);
  });

  it('stops answering when the document is a draft, withdrawn or deleted', async () => {
    const { id } = await add(ana.cookie, 'Anunt.txt', 'a');
    expect(await visit('anunt.txt')).toBe(404);
    await ok(act(ana.cookie, 'publishDocument', { id }) as Any);
    expect(await visit('anunt.txt')).toBe('a');
    await ok(act(ana.cookie, 'withdrawDocument', { id }) as Any);
    expect(await visit('anunt.txt')).toBe(404);
    expect((await e.engineApp.request(`/api/data/cloud_documents/${id}/files/file`)).status).toBeGreaterThanOrEqual(403);
    const file = (await doc(id)).file.id;
    expect((await send(`/api/data/cloud_documents/${id}`, god, undefined, 'DELETE')).status).toBeLessThan(300);
    expect(await stored(file)).toBe(0);
    // The name is free again.
    expect((await add(ana.cookie, 'Anunt.txt', 'b')).name).toBe('anunt.txt');
  });

  it('keeps ten versions behind the current one, and deletes the files of the others', async () => {
    const { id } = await add(ana.cookie, 'Des.txt', '1');
    const first = (await doc(id)).file.id;
    for (let n = 2; n <= 12; n++) await ok(put(ana.cookie, id, 'Des.txt', String(n)) as Any);
    const lines = await versions(id);
    expect(lines.map((v) => Boolean(v.file))).toEqual([false, ...Array(11).fill(true)]);
    expect((await act(ana.cookie, 'restoreDocument', { version_id: lines[0].id })).status).toBe(409);
    expect((await doc(id)).earlier).toHaveLength(10);
    expect(await stored(first)).toBe(0);
  }, 60_000);

  it('gives one of two who replace at once, and loses neither the document nor its file', async () => {
    const { id } = await add(ana.cookie, 'Curse.txt', '0');
    const both = await Promise.all([put(ana.cookie, id, 'a.txt', 'A'), put(dan.cookie, id, 'b.txt', 'B')]);
    expect(both.map((r) => r.status).filter((s) => s !== 200 && s !== 409)).toEqual([]);
    expect(both.some((r) => r.status === 200)).toBe(true);
    expect((await doc(id)).version).toBe((await versions(id)).at(-1)!.version);
  });

  it('writes the file, the status and the address through its actions alone', async () => {
    const { id } = await add(ana.cookie, 'Inchis.txt', 'x');
    const file = await upload(ana.cookie, 'y.txt', 'y');
    for (const body of [{ status: 'published' }, { file: { id: file } }, { name: 'tarife.txt' }]) {
      expect((await send(`/api/data/cloud_documents/${id}`, god, body, 'PATCH')).status).toBe(409);
    }
    // A stranger's private file cannot be put in the library.
    expect((await act(dan.cookie, 'addDocument', { file }, [file])).status).toBe(404);
    expect((await act(ana.cookie, 'addDocument', { file })).status).toBe(403);
  });

  describe('several files at once', () => {
    const batch = async (cookie: string, files: [string, string][], more: Any = {}) => {
      const ids: string[] = [];
      for (const [name, text] of files) ids.push(await upload(cookie, name, text));
      const made = await send('/api/data/cloud_document_uploads', cookie, { files: ids.map((id, i) => ({ id, name: files[i]![0] })), ...more });
      expect([made.status, made.body.errors]).toEqual([201, undefined]);
      const row = made.body.record ?? made.body.data ?? made.body;
      return { id: row.id as string, ids };
    };

    it('shows what is new and what replaces, then does it', async () => {
      const cat = (await send('/api/data/cloud_document_categories', ana.cookie, { name: 'Hotărâri' })).body;
      const category_id = (cat.record ?? cat.data ?? cat).id;
      const { id: known } = await add(ana.cookie, 'Hotarare 1.txt', 'h1', { publish: true });
      const { id, ids } = await batch(ana.cookie, [['Hotărâre 1.txt', 'h1 nou'], ['Hotărâre 2.txt', 'h2']], { category_id, publish: true });
      expect(await ok(act(ana.cookie, 'checkUpload', { id }) as Any)).toEqual({ view: 'cloud.documentsCheck', params: { id } });
      const shown = await ok(act(ana.cookie, 'previewUpload', { id }) as Any);
      expect(shown.rows.map((r: Any) => [r.origin, r.name])).toEqual([['replaces', 'hotarare-1.txt'], ['new', 'hotarare-2.txt']]);
      expect(await visit('hotarare-1.txt')).toBe('h1');
      // A colleague cannot confirm it: the files are still private to who uploaded them.
      expect((await act(dan.cookie, 'confirmUpload', { id }, ids)).status).toBe(404);

      await ok(act(ana.cookie, 'confirmUpload', { id }, ids) as Any);
      expect(await visit('hotarare-1.txt')).toBe('h1 nou');
      expect(await visit('hotarare-2.txt')).toBe('h2');
      expect((await doc(known)).version).toBe(2);
      // A second press adds nothing.
      expect((await act(ana.cookie, 'confirmUpload', { id }, ids)).status).toBe(409);
      expect((await doc(known)).version).toBe(2);
      // A category that holds a document is not deleted.
      expect((await send(`/api/data/cloud_document_categories/${category_id}`, god, undefined, 'DELETE')).status).toBe(422);
    });

    it('refuses two files of one name, and adds none when one cannot be added', async () => {
      const twice = await batch(ana.cookie, [['Raport.txt', '1'], ['raport.txt', '2']]);
      expect((await act(ana.cookie, 'checkUpload', { id: twice.id })).status).toBe(422);
      const { id, ids } = await batch(ana.cookie, [['Prima.txt', '1'], ['A doua.txt', '2']]);
      expect((await act(ana.cookie, 'confirmUpload', { id }, ids.slice(0, 1))).status).toBe(403);
      expect((await send(`/api/data/cloud_document_names?filter=${encodeURIComponent('{"name":"prima.txt"}')}`, god)).body.records).toEqual([]);
    });

    it('clears yesterday’s uploads at night', async () => {
      const a = await batch(ana.cookie, [['Uitat.txt', '1']]);
      const b = await batch(dan.cookie, [['Azi.txt', '1']]);
      await e.sql`UPDATE zvd_cloud_document_uploads SET created_at = now() - interval '2 days' WHERE id = ${a.id}::uuid`.execute(e.db);
      const { libraryJobs } = await import('./library');
      const left = async () => (await e.sql`SELECT id FROM zvd_cloud_document_uploads WHERE id IN (${a.id}::uuid, ${b.id}::uuid)`.execute(e.db)).rows.map((r: Any) => r.id);
      const collections = {
        list: async (c: string, q: Any) => (await send(`/api/data/${c}?filter=${encodeURIComponent(JSON.stringify(q.filter))}&limit=200`, god)).body,
        delete: (c: string, id: string) => send(`/api/data/${c}/${id}`, god, undefined, 'DELETE'),
      };
      await libraryJobs.clearUploads({}, { collections } as Any);
      expect(await left()).toEqual([b.id]);
    });
  });

  it('has addresses and a history that only its actions write, and that go with it', async () => {
    const { id } = await add(god, 'tariff.txt', 'TARIFF', { publish: true });
    const other = await add(god, 'another.txt', 'ANOTHER', { publish: true });
    const of = async (collection: string) =>
      (await send(`/api/data/${collection}?filter=${encodeURIComponent(JSON.stringify({ document_id: id }))}`, god)).body.records as Any[];
    const [name] = await of('cloud_document_names');
    const [version] = await of('cloud_document_versions');
    const moved = await send(`/api/data/cloud_document_names/${name.id}`, god, { document_id: other.id }, 'PATCH');
    const rewritten = await send(`/api/data/cloud_document_versions/${version.id}`, god, { version: 9 }, 'PATCH');
    const made = await send('/api/data/cloud_document_names', god, { name: 'mine.txt', document_id: id });
    expect([moved, rewritten, made].map((r) => [r.status, r.body.code])).toEqual(Array(3).fill([409, 'written_by_actions']));
    expect((await send(`/api/data/cloud_documents/${id}`, god, undefined, 'DELETE')).status).toBe(200);
    expect([await of('cloud_document_names'), await of('cloud_document_versions')]).toEqual([[], []]);
  });
});
