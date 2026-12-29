// The cost of goods, a till's sales and an expense report on a REAL engine (`onEngine`), all PACKED:
// the actions of Inventory, POS and Expenses record them, and the job `postDocuments`
// reads another extension's records and posts the day that is over, the till once closed, the report once approved.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { onEngine } from '../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

/** Products stay in the database after the test: each run has its own. */
const SKU = `CUP-${Date.now()}`;
const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;

d('finance/accounting posts what leaves operations/inventory, what operations/pos sells and what finance/expenses pays back', () => {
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
    e = await onEngine(import.meta.dir, { beside: ['operations/inventory', 'operations/pos', 'finance/expenses', 'finance/invoicing'] });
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
    // The job closes a day ten minutes after midnight (`postGoods`): until then the last day over is the one before.
    const yesterday = new Date(Date.now() - 86_400_000 - 600_000).toISOString().slice(0, 10);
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

  it('a till is one entry once it is closed, less the points its customer used', async () => {
    const till = await post('/ext/operations/pos/actions/openSession', { name: `Till ${SKU}`, opening_float: 50 });
    const customer = await post('/api/data/partners', { name: `Buyer ${SKU}`, is_customer: true });
    const sell = (more: Any) => post('/ext/operations/pos/actions/checkout', { session_id: till.id, customer_id: customer.id, ...more });
    await sell({ lines: [{ product_name: 'Lamp', quantity: 10, unit_price: 100, tax_rate: 21 }], payment_method: 'card' });
    await sell({ lines: [{ product_name: 'Bread', quantity: 3, unit_price: 5, tax_rate: 11 }], redeem_points: 111 });
    await post('/ext/operations/pos/actions/closeSession', { id: till.id, closing_float: 65.54 });
    await post('/ext/finance/accounting/actions/startPosting', { from: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), till: true });

    const posted = () => rows(e.sql`SELECT * FROM zvd_posted_documents WHERE key = ${`pos_sessions:${till.id}`}`);
    for (const end = Date.now() + 40_000; Date.now() < end && !(await posted()).length; ) await Bun.sleep(250);
    const [doc] = await posted();
    expect(doc).toMatchObject({ kind: 'till', status: 'posted', problem: null });
    const lines = await rows(
      e.sql`SELECT a.code, l.debit, l.credit, l.vat_kind, l.vat_base FROM zvd_journal_lines l JOIN zvd_accounts a ON a.id = l.account_id WHERE l.entry_id = ${doc.entry_id}`,
    );
    expect(lines.map((l) => [l.code, Number(l.debit) - Number(l.credit), l.vat_kind, l.vat_base === null ? null : Number(l.vat_base)]).sort()).toEqual([
      ['4427', -1.54, 'sold_11', 14],
      ['4427', -210, 'sold_21', 1000],
      ['5125', 1210, null, null],
      ['5311', 15.54, null, null],
      ['707', -1000, null, null],
      ['707', -14, null, null],
    ]);
  }, 60_000);

  it('an approved expense report and its reimbursement are an entry each', async () => {
    const act = (name: string, body: Any) => post(`/ext/finance/expenses/actions/${name}`, body);
    const today = new Date().toISOString().slice(0, 10);
    // Whether the firm is registered decides on the VAT.
    await post('/api/data/company_profile', { name: 'Firma Noastra SRL', vat_payer: true });
    const { id } = await act('createReport', { title: `Trip ${SKU}`, claimant: 'Ana Pop' });
    await act('addExpense', { report_id: id, date: today, category: 'supplies', description: 'Paper', amount: 121, tax_amount: 21 });
    await act('addMileage', { report_id: id, date: today, from_location: 'A', to_location: 'B', distance_km: 10, rate_per_km: 1.5 });
    await act('submit', { id });
    await act('approve', { id });
    await act('reimburse', { id, payment_method: 'cash' });
    await post('/ext/finance/accounting/actions/startPosting', { from: today, expenses: true });

    const posted = () => rows(e.sql`SELECT * FROM zvd_posted_documents WHERE root = ${`expense_reports:${id}`} ORDER BY kind`);
    for (const end = Date.now() + 40_000; Date.now() < end && (await posted()).length < 2; ) await Bun.sleep(250);
    const docs = await posted();
    expect(docs.map((x) => [x.kind, x.status, x.problem])).toEqual([['expenses', 'posted', null], ['payment', 'posted', null]]);
    const lines = await rows(
      e.sql`SELECT a.code, sum(l.debit - l.credit) AS net FROM zvd_journal_lines l JOIN zvd_accounts a ON a.id = l.account_id WHERE l.entry_id IN (${docs[0].entry_id}, ${docs[1].entry_id}) GROUP BY a.code ORDER BY a.code`,
    );
    expect(lines.map((l) => [l.code, Number(l.net)])).toEqual([['4281', 0], ['4426', 21], ['5311', -136], ['604', 100], ['625', 15]]);
  }, 60_000);
});
