// The hand-over against a REAL engine (`onEngine`), beside the collections of
// Invoicing. What only the real chain can show: the filters reach the data API,
// an extension that is not installed (supplier invoices, e-Factura) is no error,
// the package becomes the caller's own file, and a caller who may not read
// invoices gets none of them.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { onEngine } from '../../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const ENGINE = join(import.meta.dir, '../../../../../zveltio/packages/engine/src');
const extension = (name: string) => {
  const dir = join(import.meta.dir, '../../../..', name);
  return { name, dir, manifest: JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { collections: string[]; integrity?: { schemaSha256?: string } } };
};
const BESIDE = ['masterdata', 'finance/invoicing'].map(extension);
// Not installed here; their own tests, run before on the same database, leave their collections behind.
const ABSENT = ['finance/purchases', 'compliance/ro/efactura'].map(extension);

const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;

d('compliance/ro/handover — a month, prepared and downloaded', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  const drop = async (extensions: typeof BESIDE) => {
    for (const x of [...extensions].reverse()) {
      await e.sql`DELETE FROM zvd_relations WHERE source_collection IN (${e.sql.join(x.manifest.collections)})`.execute(e.db);
      await e.sql`DELETE FROM zv_validation_rules WHERE collection IN (${e.sql.join(x.manifest.collections)})`.execute(e.db);
      for (const c of [...x.manifest.collections].reverse()) await e.harness.dropTestCollection(e.db, c);
    }
  };
  let member = { cookie: '', userId: '' };
  let outsider = { cookie: '', userId: '' };

  const run = async (who: { cookie: string }, action: string, body: unknown) => {
    const res = await e.app.request(`/ext/compliance/ro/handover/actions/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: who.cookie },
      body: JSON.stringify(body),
    });
    return { status: res.status as number, body: (await res.json()) as Any };
  };

  beforeAll(async () => {
    e = await onEngine(import.meta.dir);
    await drop(ABSENT);
    const { applyDeclaredCollections, readDeclaredCollections } = await import(join(ENGINE, 'lib/extensions/declared-collections.js'));
    for (const x of BESIDE) await applyDeclaredCollections(e.db, x.name, await readDeclaredCollections(x.name, x.dir, x.manifest.collections, x.manifest.integrity?.schemaSha256), true);
    const own = [
      { collection: 'accountant_handovers', actions: ['read', 'create', 'update', 'delete', 'execute'] },
      ...['handover_notes', 'handover_settings'].map((collection) => ({ collection, actions: ['read', 'create', 'delete'] })),
      { collection: 'company_profile', actions: ['read'] },
    ];
    member = await e.harness.createMemberSession(e.engineApp, e.db, {
      grants: [...own, ...['invoices', 'invoice_lines', 'invoice_payments', 'credit_notes', 'credit_note_lines', 'partners'].map((collection) => ({ collection, actions: ['read'] }))],
    });
    outsider = await e.harness.createMemberSession(e.engineApp, e.db, { grants: own });
    await e.sql`INSERT INTO zvd_company_profile (name, tax_id, city, country) VALUES ('Firma SRL', 'RO18547290', 'Cluj-Napoca', 'RO')`.execute(e.db);
    const [{ id }] = (
      await e.sql`INSERT INTO zvd_invoices (number, doc_type, status, client_name, client_tax_id, client_type, issue_date, due_date, currency, vat_regime, subtotal, tax_amount, total, vat_breakdown)
                VALUES ('F-1', 'invoice', 'sent', 'Client SRL', '14399840', 'company', '2026-03-31', '2026-04-30', 'RON', 'standard', 100, 21, 121, '[{"rate":21,"base":100,"vat":21}]'::jsonb) RETURNING id`.execute(e.db)
    ).rows;
    await e.sql`INSERT INTO zvd_invoice_lines (invoice_id, description, quantity, unit, unit_price, tax_rate, total, sort_order) VALUES (${id}, 'Montaj', 2, 'ora', 50, 21, 100, 0)`.execute(e.db);
    await e.sql`INSERT INTO zvd_invoice_payments (invoice_id, amount, currency, payment_date, payment_method) VALUES (${id}, 121, 'RON', '2026-04-02', 'transfer')`.execute(e.db);
  }, 180_000);

  afterAll(async () => {
    if (!e) return;
    await drop(BESIDE);
    await e.done();
  }, 120_000);

  it('prepares the month from what is installed, and one hand-over a month', async () => {
    const made = await run(member, 'prepare', { year: 2026, month: 3 });
    expect(made).toMatchObject({ status: 200, body: { result: { issued_count: 1, received_count: 0, receipts_count: 0, notes_count: 0 } } });
    const april = await run(member, 'prepare', { year: 2026, month: 4 });
    // The invoice was recorded before March was handed over, so April says nothing of it.
    expect(april.body.result).toMatchObject({ issued_count: 0, receipts_count: 1, notes_count: 0 });
    expect((await run(member, 'prepare', { year: 2026, month: 3 })).body.result.id).toBe(made.body.result.id);
  }, 60_000);

  it('downloads it as a file of the caller', async () => {
    const { id, file_name } = (await run(member, 'prepare', { year: 2026, month: 3 })).body.result;
    expect((await run(member, 'download', { id })).status).toBe(403);
    const { status, body } = await run(member, 'download', { id, $files: { write: { name: file_name, maxBytes: 1 << 20 } } });
    expect(status).toBe(200);
    const got = await e.engineApp.request(`/api/storage/${body.result.file}`, { headers: { cookie: member.cookie } });
    expect(got.status).toBe(200);
  }, 60_000);

  it('gives no invoice to a caller who may not read them', async () => {
    expect((await run(outsider, 'prepare', { year: 2026, month: 3 })).status).toBe(403);
  }, 60_000);
});
