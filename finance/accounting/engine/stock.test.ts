// The cost of goods on a REAL engine (`onEngine`), both PACKED: Inventory's
// actions record what left the stock and at what cost, and the job
// `postDocuments` reads another extension's movements and posts the day that is over.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { onEngine } from '../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

/** Products stay in the database after the test: each run has its own. */
const SKU = `CUP-${Date.now()}`;
const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;

d('finance/accounting posts the cost of what leaves operations/inventory', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  let cookie = '';

  const post = async (path: string, body: unknown) => {
    const app = path.startsWith('/ext/') ? e.app : e.engineApp;
    const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    const answer = (await res.json()) as Any;
    expect([path, res.status < 300, answer.errors ?? answer.detail]).toEqual([path, true, undefined]);
    return answer.record ?? answer.result ?? answer.data ?? answer;
  };
  const rows = async (q: Any) => (await q.execute(e.db)).rows as Any[];

  beforeAll(async () => {
    e = await onEngine(import.meta.dir, { beside: ['operations/inventory'] });
    cookie = await e.harness.createGodSession(e.engineApp, e.db);
  }, 180_000);
  afterAll(async () => {
    await e?.done();
  });

  it('a sale and a return of yesterday are one entry, 607 = 371', async () => {
    const product = await post('/api/data/products', { name: 'Cup', sku: SKU, sale_price: 10 });
    const warehouse = await post('/api/data/warehouses', { name: 'Main' });
    const move = (type: string, quantity: number, more = {}) =>
      post('/ext/operations/inventory/actions/moveStock', { product_id: product.id, warehouse_id: warehouse.id, type, quantity, ...more });
    await move('in', 10, { unit_cost: 4.5 });
    await move('out', 3);
    await move('return', 1);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    // Movements are written by actions alone, so the day passes here in the table itself.
    await rows(e.sql`UPDATE zvd_stock_movements SET created_at = ${`${yesterday}T12:00:00Z`}::timestamptz WHERE product_id = ${product.id}`);
    for (const year of new Set([yesterday, new Date().toISOString()].map((x) => Number(x.slice(0, 4))))) {
      await post('/api/data/fiscal_years', { year, start_date: `${year}-01-01`, end_date: `${year}-12-31` });
    }
    // It queues the job, which the engine runs in its own job runner.
    await post('/ext/finance/accounting/actions/startPosting', { from: yesterday, stock_cost: true });

    const posted = () => rows(e.sql`SELECT * FROM zvd_posted_documents WHERE kind = 'cost_of_goods'`);
    for (const end = Date.now() + 40_000; Date.now() < end && !(await posted()).length; ) await Bun.sleep(250);
    const [doc, ...more] = await posted();
    expect(more).toEqual([]);
    expect(doc).toMatchObject({ status: 'posted', problem: null });
    const lines = await rows(e.sql`SELECT a.code, l.debit, l.credit FROM zvd_journal_lines l JOIN zvd_accounts a ON a.id = l.account_id WHERE l.entry_id = ${doc.entry_id} ORDER BY a.code DESC`);
    expect(lines.map((l) => [l.code, Number(l.debit), Number(l.credit)])).toEqual([
      ['607', 9, 0],
      ['371', 0, 9],
    ]);
  }, 60_000);
});
