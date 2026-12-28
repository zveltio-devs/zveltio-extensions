// A shop for the store's tests: its actions over an in-memory data API, its
// PACKED webhooks, and its PACKED jobs in the engine's own job runner, each
// request checked against the job's manifest `egress` and each collection
// against its `reads` and `writes`. The other side (a payment provider, a
// courier) answers as a test scripts it.
import { beforeAll, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { storeActions } from '../ecommerce/store/engine/actions';
import { inventoryActions } from '../operations/inventory/engine/actions';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;
export type Row = Record<string, Any>;

const STORE = join(import.meta.dir, '../ecommerce/store');
const ENGINE = join(import.meta.dir, '../../zveltio/packages/engine/src');
const manifest = JSON.parse(readFileSync(join(STORE, 'manifest.json'), 'utf8'));
const code = new Uint8Array(readFileSync(join(STORE, 'engine/jobs.js')));
const { routes } = (await import(join(STORE, 'engine/index.js'))).default;

let runJobProcess: (r: Any) => Promise<void>;
beforeAll(async () => {
  process.env.ZVELTIO_EXT_TRANSPORT = 'process';
  ({ runJobProcess } = await import(join(ENGINE, 'lib/extensions/job-runner.ts')));
}, 120_000);

export const ORDER = {
  order_number: 'ORD-7',
  customer_email: 'ana@example.ro',
  customer_name: 'Ana Maria Pop',
  status: 'pending',
  payment_status: 'unpaid',
  currency: 'RON',
  total: '120.50',
  shipping_address: { street: 'Str. Lungă 1', city: 'Brașov', region: 'BV', postal_code: '500001', country: 'RO' },
};

export type Route = (req: { headers: Headers; body: string }) => { status?: number; body: unknown };

/** A file's bytes, where an answer is no JSON. */
const bytesOf = (body: unknown) => (body instanceof Uint8Array ? body : Buffer.from(JSON.stringify(body)));

/** A filter as the data API reads it, for the operators the store uses. */
const fits = (value: Any, want: Any) =>
  want && typeof want === 'object' ? (want.in ? want.in.includes(value) : value != null && value <= want.lte) : value === want;


const missing = (method: string, url: URL): Route => {
  throw new Error(`no stand-in for ${method} ${url.pathname}`);
};

/** One shop: its records, what was queued, and the providers as `provider` scripts them. */
export function shop(provider: Record<string, Route> = {}, settings: Record<string, Row> = {}) {
  const store: Record<string, Map<string, Row>> = {};
  const table = (c: string) => (store[c] ??= new Map());
  const queued: { job: string; input: Row; files: boolean }[] = [];
  const seen: { url: string; headers: Headers; body: string }[] = [];
  const put = (c: string, row: Row) => {
    const now = new Date().toISOString();
    const r = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...row };
    table(c).set(r.id, r);
    return r;
  };
  /** Collections of an extension that is not installed. */
  const absent = new Set<string>();
  const data: Record<string, (...a: Any[]) => Any> = {
    read: (c, id) => table(c).get(id) ?? null,
    list: (c, q) => {
      if (absent.has(c)) throw Object.assign(new Error(`No collection "${c}".`), { status: 404 });
      const found = [...table(c).values()].filter((r) => Object.entries(q?.filter ?? {}).every(([k, v]) => fits(r[k], v)));
      // Kept in the order they came: the last one is the newest.
      return { records: (q?.order === 'desc' ? found.reverse() : found).slice(0, q?.limit) };
    },
    insert: (c, row) => put(c, row),
    delete: (c, id) => table(c).delete(id),
    update: (c, id, row, opts) => {
      const was = table(c).get(id)!;
      for (const [f, vs] of Object.entries((opts?.expect ?? {}) as Record<string, Any[]>)) {
        if (!vs.map(String).includes(String(was[f]))) throw Object.assign(new Error('precondition failed'), { status: 409, code: 'precondition_failed' });
      }
      const next = { ...was, ...row };
      table(c).set(id, next);
      return next;
    },
  };
  const collections = Object.fromEntries(Object.entries(data).map(([k, f]) => [k, async (...a: Any[]) => f(...a)]));
  const enqueue = async (job: string, input: Row, options?: { files?: true }) => {
    queued.push({ job, input, files: !!options?.files });
    return 'j';
  };
  for (const [collection, row] of Object.entries(settings)) put(collection, { scope: 'tenant', ...row });
  /** Inventory beside the shop, on the same data, as the engine runs its actions for a calling one. */
  const actions = (name: string) => ({
    run: async (extension: string, action: string, input: unknown) => {
      expect(manifest.actions.find((a: Row) => a.name === name).calls).toContain(`${extension}.${action}`);
      if (absent.has('warehouses')) throw Object.assign(new Error(`No action "${extension}.${action}" is available.`), { status: 404, code: 'not_found' });
      return inventoryActions[action]!(input, { collections, enqueue, timezone: 'UTC' } as never);
    },
  });
  const act = (name: string, input: Row) => storeActions[name]!(input, { collections, enqueue, timezone: 'UTC', actions: actions(name) } as never) as Promise<Row>;
  const hear = (name: string, body: string, headers: Record<string, string>) =>
    routes[name](new Request('https://shop.example.ro/x', { method: 'POST', body, headers }), { params: {}, host: { own: collections, enqueue } }) as Promise<Response>;
  async function run(job: string, input: Row = {}, files = false) {
    const def = manifest.jobs.find((j: Row) => j.name === job);
    const call = async (name: string, a: Any[]) => {
      if (name.startsWith('collections.')) {
        const verb = name.slice(12);
        expect(verb === 'read' || verb === 'list' ? def.reads : def.writes).toContain(a[0]);
        return data[verb]!(...a);
      }
      if (name === 'files.put') {
        if (!files) throw Object.assign(new Error('no file'), { status: 403, code: 'file_not_granted' });
        return { id: 'file-1', name: 'awb.pdf', size: 1 };
      }
      if (name !== 'fetch') throw new Error(`unexpected host call ${name}`);
      const url = new URL(a[0].url);
      expect(def.egress).toContain(url.host);
      const req = { url: a[0].url, headers: new Headers(a[0].headers), body: a[0].body ? Buffer.from(a[0].body, 'base64').toString() : '' };
      seen.push(req);
      const answer = (provider[`${a[0].method} ${url.pathname}`] ?? missing(a[0].method, url))(req);
      return {
        url: req.url,
        redirected: false,
        status: answer.status ?? 200,
        statusText: '',
        headers: [['content-type', 'application/json']],
        body: Buffer.from(bytesOf(answer.body)).toString('base64'),
      };
    };
    await runJobProcess({ extName: manifest.name, code, job, input, timezone: 'UTC', memoryMb: def.memoryMb ?? 128, timeoutSeconds: 30, call });
  }
  /** What the actions and the webhooks queued, run in turn. */
  const drain = async () => {
    for (let j = queued.shift(); j; j = queued.shift()) await run(j.job, j.input, j.files);
  };
  const order = put('ec_orders', ORDER);
  return { put, table, absent, queued, seen, act, hear, run, drain, order, order_: () => table('ec_orders').get(order.id)!, payment: (id: string) => table('ec_payments').get(id)! };
}
