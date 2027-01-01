// A record there before the test, for a `testHost` already made: with an id and
// the collection's own defaults, as the host gives a record an action inserts.
import { readFileSync } from 'node:fs';
import type { ExtensionAction, HostCollections } from '@zveltio/sdk/extension';
import type { TestHost, TestRow } from '@zveltio/sdk/testing';

const defaults = new Map<string, TestRow>();
/** `<collection>.<field>` → the collection its link points at. */
const targets = new Map<string, string>();
for (const file of new Bun.Glob('**/schema/collections/*.json').scanSync(new URL('..', import.meta.url).pathname)) {
  if (file.includes('node_modules')) continue;
  const c = JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  defaults.set(c.name, Object.fromEntries(c.fields.map((f: TestRow) => [f.name, f.defaultValue ?? null])));
  for (const r of c.relations ?? []) if (r.type === 'm2o') targets.set(`${c.name}.${r.field}`, r.target);
}

export function seed(host: Pick<TestHost, 'rows'>, collection: string, row: TestRow): TestRow & { id: string } {
  const known = defaults.get(collection);
  if (!known) throw new Error(`no extension declares the collection "${collection}"`);
  const made = { id: crypto.randomUUID() as string, created_at: new Date().toISOString(), ...structuredClone(known), ...row };
  host.rows(collection).push(made);
  return made;
}

/** An id for a name, the same every time: an action's input takes only UUIDs. */
export const uid = (name: string) => {
  const hex = new Bun.CryptoHasher('sha1').update(name).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

/**
 * An answer with its numbers written as text read as numbers, a code such as `tax_id` left as it is. No new test
 * needs it: the data API answers numbers (text only past the digits a number holds), and it reads a code such as
 * `20.01` as a number too. Take it out of an extension's tests when that extension next changes.
 */
// biome-ignore lint/suspicious/noExplicitAny: whatever an action answers
export const nums = (v: unknown): any =>
  Array.isArray(v)
    ? v.map(nums)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k.endsWith('_id') ? x : nums(x)]))
      : typeof v === 'string' && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v)
        ? Number(v)
        : v;

/** A `testHost` whose actions answer through `nums`. */
// biome-ignore lint/suspicious/noExplicitAny: whatever an action answers
export const reading = (host: TestHost): Omit<TestHost, 'action'> & { action: (...a: Parameters<TestHost['action']>) => Promise<any> } =>
  Object.create(host, { action: { value: async (...a: Parameters<TestHost['action']>) => nums(await host.action(...a)) } });

/** Gives every record of these collections an author, `u_<collection>`, as the engine stamps one. */
export const author = (host: Pick<TestHost, 'rows'>, ...collections: string[]) => {
  for (const c of collections) for (const r of host.rows(c)) r.created_by ??= `u_${c}`;
};

/** The same actions, seeing and writing through `change`: what this caller may not read, or another request does in between. */
export const through = <A extends Record<string, ExtensionAction>>(actions: A, change: (c: HostCollections) => Partial<HostCollections>) =>
  Object.fromEntries(
    Object.entries(actions).map(([name, run]) => [name, (input, h) => run(input, { ...h, collections: { ...h.collections, ...change(h.collections) } })]),
  ) as Record<string, ExtensionAction>;

/** A record as it stands now, after an action too: a refused one puts back copies. */
export const live = (host: Pick<TestHost, 'rows'>, collection: string, id: unknown): TestRow => {
  const now = () => host.rows(collection).find((r) => r.id === id) ?? {};
  return new Proxy({}, {
    get: (_, k) => Reflect.get(now(), k),
    set: (_, k, v) => Reflect.set(now(), k, v),
    has: (_, k) => Reflect.has(now(), k),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor: (_, k) => Reflect.getOwnPropertyDescriptor(now(), k),
  });
};

/** `expand` of links to one record, which a `testHost` refuses, for `through`: each name in it gives `<field>_expanded`. */
export const expanding = (c: HostCollections): Partial<HostCollections> => ({
  async list(collection, q = {}) {
    const { expand, ...rest } = q;
    const answer = await c.list(collection, rest);
    for (const field of expand?.split(',') ?? []) {
      const target = targets.get(`${collection}.${field}`);
      if (!target) throw new Error(`"${collection}.${field}" is no link to one record`);
      for (const r of answer.records as TestRow[]) r[`${field}_expanded`] = r[field] ? await c.read(target, String(r[field])) : null;
    }
    return answer;
  },
});
