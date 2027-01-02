// The export against a REAL engine (`onEngine`): the engine's own `/ext/*` chain
// in front of the packed bundle, and the action route as the engine mounts it.
// What only the real chain can show: rows and columns are the ones
// `GET /api/data` gives this caller (`reads: ["*"]`, ADR 0047), the export pages
// past the data API's 500-row ceiling, and the result is the one file the
// request's `$files.write` named (ADR 0052).
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { readXlsx } from '@zveltio/sdk/xlsx';
import { onEngine } from '../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const ENGINE = join(
  import.meta.dir,
  '..',
  '..',
  '..',
  '..',
  'zveltio',
  'packages',
  'engine',
  'src',
);
const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const C = `exp_${Date.now()}`;
const ROWS = 620;

d('data/export — what the data API gives the caller, and no more', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  let member = { cookie: '', userId: '' };
  let outsider = { cookie: '', userId: '' };

  /** Runs the action, then reads the file it stored from the media table and the storage driver. */
  const run = async (
    input: Record<string, unknown>,
    cookie = member.cookie,
    files: unknown = { write: { name: 'export.out', maxBytes: 33554432 } },
  ) => {
    const res = await e.app.request('/ext/data/export/actions/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ collection: C, ...input, $files: files }),
    });
    if (res.status !== 200)
      return { status: res.status, text: '', body: await res.json().catch(() => null) };
    const { result } = (await res.json()) as { result: { file: string } };
    const [row] = await e.harness.asEveryTenant(e.db, (trx: Any) =>
      trx.selectFrom('zv_media_files').selectAll().where('id', '=', result.file).execute(),
    );
    const { getStorage } = (await import(join(ENGINE, 'lib', 'storage', 'index.js'))) as Any;
    const stored = await getStorage().get(row.storage_path);
    return {
      status: 200,
      bytes: stored.bytes,
      text: new TextDecoder().decode(stored.bytes),
      type: row.mimetype as string,
      result,
    };
  };
  const json = async (input: Record<string, unknown>) =>
    JSON.parse((await run({ format: 'json', ...input })).text);

  beforeAll(async () => {
    e = await onEngine(import.meta.dir);
    const { sql, db } = e;
    const data = (await import(
      join(
        import.meta.dir,
        '..',
        '..',
        '..',
        '..',
        'zveltio',
        'packages',
        'engine',
        'src',
        'lib',
        'data',
        'index.js',
      )
    )) as Any;
    const text = (name: string) => ({
      name,
      type: 'text',
      required: false,
      unique: false,
      indexed: false,
    });
    await data.DDLManager.createCollection(db, {
      name: C,
      fields: [text('label'), text('secret')],
    });
    for (let i = 0; i < 100; i++) {
      if ((await sql`SELECT to_regclass(${`zvd_${C}`}) AS t`.execute(db)).rows[0].t) break;
      await Bun.sleep(100);
    }
    await sql`INSERT INTO ${sql.table(`zvd_${C}`)} (label, secret)
              SELECT 'row-' || lpad(n::text, 4, '0'), 's' FROM generate_series(1, ${ROWS}) n`.execute(
      db,
    );
    const exportGrant = { collection: 'data_export_templates', actions: ['execute'] };
    member = await e.harness.createMemberSession(e.engineApp, db, {
      grants: [{ collection: C, actions: ['read'] }, exportGrant],
    });
    outsider = await e.harness.createMemberSession(e.engineApp, db, { grants: [exportGrant] });
    await sql`INSERT INTO zvd_column_permissions (collection_name, column_name, role, can_read, can_write)
              VALUES (${C}, 'secret', 'member', false, false)`.execute(db);
  }, 120_000);

  afterAll(async () => {
    if (!e) return;
    await e.db
      .deleteFrom('zvd_column_permissions')
      .where('collection_name', '=', C)
      .execute()
      .catch(() => undefined);
    await e.harness.dropTestCollection(e.db, C).catch(() => undefined);
    await e.done();
  });

  it('pages past the data API ceiling, without the column the caller may not read', async () => {
    const body = await json({ limit: 600, sort: 'label', order: 'asc' });
    expect(body.count).toBe(600);
    expect(new Set(body.records.map((r: Any) => r.label)).size).toBe(600);
    expect(body.records[599].label).toBe('row-0600');
    expect(body.records.some((r: Any) => r.secret !== undefined && r.secret !== null)).toBe(false);
  });

  it('says when the export stops at its limit, and a full export repeats and drops nothing', async () => {
    expect((await json({ limit: 600 })).truncated).toBe(true);
    // Sorted on a column that is null on some rows: a keyset cursor skipped them.
    await e.sql`UPDATE ${e.sql.table(`zvd_${C}`)} SET label = NULL WHERE label < 'row-0300'`.execute(
      e.db,
    );
    const all = await json({ limit: ROWS, sort: 'label', order: 'desc' });
    expect(all.truncated).toBe(false);
    expect(new Set(all.records.map((r: Any) => r.id)).size).toBe(ROWS);
  });

  it('CSV keeps the named fields, filtered by the data API', async () => {
    const res = await run({
      format: 'csv',
      fields: 'label',
      filter: JSON.stringify({ label: { eq: 'row-0307' } }),
    });
    expect(res.type).toContain('text/csv');
    expect(res.text.trim().split(/\r?\n/)).toEqual(['"label"', '"row-0307"']);
  });

  it('CSV with no rows still names the requested columns; fields can be null', async () => {
    const none = JSON.stringify({ label: { eq: 'no-such-row' } });
    expect((await run({ format: 'csv', fields: 'label,id', filter: none })).text).toBe(
      '"label","id"\n',
    );
    expect(JSON.parse((await run({ format: 'json', fields: null, filter: none })).text).count).toBe(
      0,
    );
  });

  it('CSV cells never start a spreadsheet formula; a number keeps its sign', async () => {
    const table = e.sql.table(`zvd_${C}`);
    await e.sql`INSERT INTO ${table} (label, secret)
                VALUES ('=HYPERLINK("https://evil.example","x")', 'f'), ('-42', 'f')`.execute(e.db);
    try {
      const csv = async (label: string) =>
        (
          await run({
            format: 'csv',
            fields: 'label',
            filter: JSON.stringify({ label: { eq: label } }),
          })
        ).text;
      expect(await csv('=HYPERLINK("https://evil.example","x")')).toBe(
        '"label"\n"\'=HYPERLINK(""https://evil.example"",""x"")"\n',
      );
      expect(await csv('-42')).toBe('"label"\n"-42"\n');
    } finally {
      await e.sql`DELETE FROM ${table} WHERE secret = 'f'`.execute(e.db);
    }
  });

  it('CSV starts with a byte order mark, once', async () => {
    const { bytes } = await run({ format: 'csv', fields: 'label', limit: 1 });
    expect([...(bytes as Uint8Array).slice(0, 4)]).toEqual([0xef, 0xbb, 0xbf, 0x22]);
  });

  it('Excel holds numbers, dates and times of their kind, on the clock of the organization', async () => {
    const T = `${C}_t`;
    const { sql, db } = e;
    const data = (await import(join(ENGINE, 'lib', 'data', 'index.js'))) as Any;
    const field = (name: string, type: string) => ({ name, type, required: false, unique: false, indexed: false });
    await data.DDLManager.createCollection(db, {
      name: T,
      fields: [field('phone', 'text'), field('sum', 'money'), field('qty', 'integer'), field('day', 'date'), field('at', 'datetime'), field('ok', 'boolean')],
    });
    for (let i = 0; i < 100; i++) {
      if ((await sql`SELECT to_regclass(${`zvd_${T}`}) AS t`.execute(db)).rows[0].t) break;
      await Bun.sleep(100);
    }
    try {
      const reader = await e.harness.createMemberSession(e.engineApp, db, {
        grants: [
          { collection: T, actions: ['read'] },
          { collection: 'data_export_templates', actions: ['execute'] },
        ],
      });
      const excel = async (fields?: string) => {
        const res = await run({ collection: T, format: 'xlsx', sort: 'phone', ...(fields ? { fields } : {}) }, reader.cookie, { write: { name: 'export.xlsx', maxBytes: 33554432 } });
        expect([res.status, res.type]).toEqual([200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
        return readXlsx(res.bytes as Uint8Array, { maxBytes: 1e7 });
      };
      // With no rows, the titles are the fields the caller may read.
      expect((await excel())[0]).toEqual(expect.arrayContaining(['phone', 'sum', 'qty', 'day', 'at', 'ok']));
      await sql`INSERT INTO ${sql.table(`zvd_${T}`)} (phone, sum, qty, day, at, ok) VALUES
        ('0722000111', 10.50, 3, '2026-02-28', '2026-07-01T21:30:00Z', true),
        ('=1+1', -0.07, NULL, NULL, NULL, false)`.execute(db);
      const names = 'phone,sum,qty,day,at,ok';
      expect(await excel(names)).toEqual([
        names.split(','),
        ['0722000111', 10.5, 3, { date: '2026-02-28' }, { dateTime: '2026-07-01T21:30:00' }, true],
        ['=1+1', -0.07, null, null, null, false],
      ]);
      const created = (await excel('created_at'))[1]?.[0];
      expect(created).toEqual({ dateTime: expect.stringMatching(/^20\d\d-/) });
      await sql`UPDATE ${sql.table(`zvd_${T}`)} SET phone = repeat('x', 40000) WHERE qty = 3`.execute(db);
      const res = await run({ collection: T, format: 'xlsx' }, reader.cookie);
      expect([res.status, (res.body as Any).code]).toEqual([422, 'text_too_long']);
      expect((res.body as Any).detail).toStartWith('phone ');
    } finally {
      await e.harness.dropTestCollection(db, T).catch(() => undefined);
    }
  });

  it('refuses a column that does not exist or that the caller may not read', async () => {
    for (const field of ['lable', 'secret']) {
      const res = await run({ format: 'csv', fields: `label,${field}`, limit: 1 });
      expect([res.status, (res.body as Any).code]).toEqual([400, 'unknown_field']);
      expect((res.body as Any).detail).toContain(field);
    }
  });

  it('NDJSON is one object per line', async () => {
    const res = await run({ format: 'ndjson', limit: 3, sort: 'label', order: 'asc' });
    expect(res.type).toContain('ndjson');
    expect(res.text.split('\n').map((l) => JSON.parse(l).label)).toEqual([
      'row-0300',
      'row-0301',
      'row-0302',
    ]);
  });

  it('a caller without read gets the data API refusal', async () => {
    expect((await run({ format: 'json' }, outsider.cookie)).status).toBe(403);
  });

  it('refuses a request that names no file to write', async () => {
    const res = await run({ format: 'json' }, member.cookie, {});
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
