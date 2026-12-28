// What the shop offers of the goods a warehouse keeps (ADR 0103): the
// warehouses of Inventory that supply the shop (`for_shop`), less what is
// ordered and still in them. Inventory is optional: without it, without such a
// warehouse, or for a product it does not count, the number typed in the shop
// stands.
import type { ExtensionJob, JobHost } from '@zveltio/sdk/extension';

type Row = Record<string, unknown>;

const PAGE = 500;
/** Ids in one filter: they go in one statement. */
const CHUNK = 200;

const n = (v: unknown) => Number(v ?? 0);

async function all(host: JobHost, collection: string, filter: Row = {}): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: 'id', count: 'none' });
    const records = res.records as Row[];
    out.push(...records);
    if (records.length < PAGE) return out;
  }
}

async function among(host: JobHost, collection: string, field: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await all(host, collection, { [field]: { in: ids.slice(i, i + CHUNK) } })));
  return out;
}

/** The warehouses that supply the shop; none where Inventory is not installed. */
const suppliers = (host: JobHost) =>
  all(host, 'warehouses', { for_shop: true, is_active: true }).catch((err) => {
    if ((err as { status?: unknown }).status === 404) return [];
    throw err;
  });

const add = (to: Map<string, number>, key: unknown, by: number) => to.set(String(key), (to.get(String(key)) ?? 0) + by);

export const followStock: ExtensionJob = async (_input, host) => {
  const warehouses = await suppliers(host);

  // What the shop offers is read before the orders and the levels, and written
  // only if no sale changed it since: a sale made meanwhile is seen by the next run.
  // With no warehouse left to follow, what followed one is the shop's to count again.
  const which = warehouses.length ? {} : { in_warehouse: true };
  const listings = await all(host, 'ec_products', which);
  const variants = await all(host, 'ec_product_variants', which);
  if (!listings.length && !variants.length) return;
  const kept = new Set(warehouses.length ? (await all(host, 'stock_items')).map((i) => String(i.product_id)) : []);

  // Orders before levels: goods that leave in between are counted short until the next run, never twice for sale.
  const waiting = (await all(host, 'ec_orders', { status: { in: ['pending', 'processing'] } })).filter((o) => !o.goods_out_at);
  const ordered = new Map<string, number>();
  const items = await among(host, 'ec_order_items', 'order_id', waiting.map((o) => String(o.id)));
  for (const i of items) add(ordered, i.variant_id ?? i.product_id, n(i.quantity));

  const held = new Map<string, number>();
  for (const l of await among(host, 'stock_levels', 'warehouse_id', warehouses.map((w) => String(w.id)))) add(held, l.product_id, n(l.quantity));

  const offer = async (collection: string, row: Row, product: unknown) => {
    const in_warehouse = kept.has(String(product));
    // Whole pieces: the shop does not sell half of one.
    const stock_qty = in_warehouse ? Math.floor((held.get(String(product)) ?? 0) - (ordered.get(String(row.id)) ?? 0)) : n(row.stock_qty);
    if (stock_qty === n(row.stock_qty) && in_warehouse === (row.in_warehouse === true)) return;
    await host.collections.update(collection, String(row.id), { stock_qty, in_warehouse }, { expect: { stock_qty: [String(row.stock_qty)] } }).catch((err) => {
      if ((err as { code?: unknown }).code !== 'precondition_failed') throw err;
    });
  };
  for (const p of listings) await offer('ec_products', p, p.product_id);
  for (const v of variants) await offer('ec_product_variants', v, v.variant_id);
};
