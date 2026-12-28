// The shop and Inventory on a REAL engine (`onEngine`), both PACKED: a product's
// variants point at it, the store's actions run Inventory's as their caller, the
// job `followStock` reads another extension's collections, and whoever may
// not move stock sends no order that takes some.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { onEngine } from '../../../testing/ext-harness';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const ENGINE = join(import.meta.dir, '../../../../zveltio/packages/engine/src');
/** Products stay in the database after the test: each run has its own. */
const SKU = `MUG-${Date.now()}`;
const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;

d('ecommerce/store sells from the warehouse of operations/inventory', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  const god = { cookie: '' };
  let clerk = { cookie: '' };
  const id: Record<string, string> = {};

  const post = async (who: { cookie: string }, path: string, body: unknown, method = 'POST') => {
    const app = path.startsWith('/ext/') ? e.app : e.engineApp;
    const res = await app.request(path, { method, headers: { 'content-type': 'application/json', cookie: who.cookie }, body: JSON.stringify(body) });
    return { status: res.status as number, body: (await res.json()) as Any };
  };
  const make = async (collection: string, row: unknown): Promise<string> => {
    const { status, body } = await post(god, `/api/data/${collection}`, row);
    expect([collection, status, body.errors ?? body.detail]).toEqual([collection, 201, undefined]);
    return (body.record ?? body.data ?? body).id;
  };
  const store = (who: { cookie: string }, action: string, input: unknown) => post(who, `/ext/ecommerce/store/actions/${action}`, input);
  const one = async (q: Any) => (await q.execute(e.db)).rows[0];
  const offered = async () => {
    const l = await one(e.sql`SELECT stock_qty, in_warehouse FROM zvd_ec_products WHERE id = ${id.listing}`);
    const v = await one(e.sql`SELECT stock_qty, in_warehouse FROM zvd_ec_product_variants WHERE id = ${id.variant}`);
    return [l, v].map((r) => [Number(r.stock_qty), r.in_warehouse]);
  };
  const held = async (product: string) => Number((await one(e.sql`SELECT quantity FROM zvd_stock_levels WHERE product_id = ${product}`)).quantity);

  /** The scheduled job, queued now: its runs are the engine's own, in its job runner. */
  const follow = async (until: () => Promise<boolean>) => {
    const { enqueueJob } = await import(join(ENGINE, 'lib/extensions/jobs.js'));
    const { withTenantIsolation, DEFAULT_TENANT_ID } = await import(join(ENGINE, 'lib/tenancy/index.js'));
    const { id: user } = await one(e.sql`SELECT id FROM "user" LIMIT 1`);
    await withTenantIsolation(DEFAULT_TENANT_ID, (trx: Any) =>
      enqueueJob('ecommerce/store', { trx, tenantId: DEFAULT_TENANT_ID, user: { id: user, role: 'god' } }, { name: 'test', enqueues: new Set(['followStock']) }, 'followStock', {}),
    );
    for (const end = Date.now() + 40_000; Date.now() < end; await Bun.sleep(250)) if (await until()) return;
    throw new Error(`followStock changed nothing: ${JSON.stringify(await offered())}`);
  };

  beforeAll(async () => {
    e = await onEngine(import.meta.dir, { beside: ['operations/inventory'] });
    god.cookie = await e.harness.createGodSession(e.engineApp, e.db);
    clerk = await e.harness.createMemberSession(e.engineApp, e.db, {
      grants: ['ec_orders', 'ec_order_items', 'ec_products', 'ec_product_variants', 'products'].map((collection) => ({ collection, actions: ['read', 'update', 'execute'] })),
    });
    id.mug = await make('products', { name: 'Mug', sku: SKU, sale_price: 10 });
    id.red = await make('products', { name: 'Mug, red', sku: `${SKU}-R`, sale_price: 12, variant_of: id.mug, attributes: { colour: 'red' } });
    id.warehouse = await make('warehouses', { name: 'Main', for_shop: true });
    for (const [product_id, quantity] of [[id.mug, 5], [id.red, 3]]) {
      const moved = await post(god, '/ext/operations/inventory/actions/moveStock', { product_id, warehouse_id: id.warehouse, type: 'in', quantity, unit_cost: 4 });
      expect(moved.status).toBe(200);
    }
    const listed = await store(god, 'listProduct', { product_id: id.mug });
    expect(listed.status).toBe(200);
    id.listing = listed.body.result.id;
    id.variant = (await one(e.sql`SELECT id FROM zvd_ec_product_variants WHERE variant_id = ${id.red}`)).id;
    expect((await post(god, `/api/data/ec_products/${id.listing}`, { status: 'active' }, 'PATCH')).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    await e?.done();
  }, 120_000);

  it('offers what the warehouse has, takes an order, and sends its goods from there', async () => {
    await follow(async () => (await offered())[1]![1] === true);
    expect(await offered()).toEqual([[5, true], [3, true]]);

    const lines = [{ product_id: SKU, quantity: 2 }, { product_id: `${SKU}-R`, quantity: 1 }];
    const order = await store(god, 'checkout', { customer_email: 'ana@example.ro', customer_name: 'Ana', lines });
    expect([order.status, Number(order.body.result?.subtotal)]).toEqual([200, 32]);
    expect([await offered(), await held(id.mug!)]).toEqual([[[3, true], [2, true]], 5]);

    // Who sends goods out of the warehouse needs the right to move its stock; nothing of a refused step stays.
    const input = { id: order.body.result.id, status: 'shipped' };
    expect((await store(clerk, 'advanceOrder', input)).status).toBe(403);
    expect((await one(e.sql`SELECT status FROM zvd_ec_orders WHERE id = ${input.id}`)).status).toBe('pending');

    expect((await store(god, 'advanceOrder', input)).status).toBe(200);
    expect([await held(id.mug!), await held(id.red!)]).toEqual([3, 2]);
    await post(god, `/api/data/ec_orders/${input.id}`, { payment_status: 'paid' }, 'PATCH');
    expect((await store(god, 'refundOrder', { id: input.id, restock: true })).status).toBe(200);
    expect([await held(id.mug!), await held(id.red!), await offered()]).toEqual([5, 3, [[5, true], [3, true]]]);
  }, 90_000);

  it('gives the count back to the shop when no warehouse supplies it', async () => {
    expect((await post(god, `/api/data/warehouses/${id.warehouse}`, { for_shop: false }, 'PATCH')).status).toBe(200);
    await follow(async () => (await offered())[1]![1] === false);
    expect(await offered()).toEqual([[5, false], [3, false]]);
  }, 60_000);

  it('goes on where Inventory is not installed', async () => {
    const { DDLManager } = await import(join(ENGINE, 'lib/data/index.js'));
    for (const c of ['stock_movements', 'purchase_order_lines', 'purchase_orders', 'product_batches', 'stock_levels', 'stock_items', 'warehouses']) {
      await e.harness.dropTestCollection(e.db, c);
      // A drop by SQL is not told to the engine's list of collections.
      DDLManager.invalidateCache(c);
    }
    await e.sql`UPDATE zvd_ec_product_variants SET in_warehouse = true`.execute(e.db);
    await follow(async () => (await offered())[1]![1] === false);
    expect(await offered()).toEqual([[5, false], [3, false]]);
  }, 60_000);
});
