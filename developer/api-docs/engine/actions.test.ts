// The publish actions over an in-memory data API. What the data API checks (the
// rules on `apidoc_changelogs`, `writtenBy`, `expect`) is tested in the engine;
// this proves what each action writes and the precondition it sends.
import { describe, expect, it } from 'bun:test';
import { apiDocsActions as a } from './actions';

function fakeHost() {
  const calls: unknown[][] = [];
  const host = {
    timezone: 'Europe/Bucharest',
    enqueue: async () => '',
    files: {
      put: async (bytes: Uint8Array, opts: unknown) => {
        calls.push(['put', JSON.parse(new TextDecoder().decode(bytes)), opts]);
        return { id: 'f1' };
      },
    },
    collections: {
      catalog: async () => ({
        collections: [{ name: 'invoices', fields: [{ name: 'number', type: 'text' }] }],
      }),
      update: async (...args: unknown[]) => {
        calls.push(args);
        return {};
      },
    },
  };
  return { host: host as never, calls };
}

describe('publish', () => {
  it('stamps today in the tenant zone, only on an unpublished entry', async () => {
    const { host, calls } = fakeHost();
    await a.publish({ id: 'c1' }, host);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());
    expect(calls).toEqual([
      ['apidoc_changelogs', 'c1', { is_published: true, published_at: today }, { expect: { is_published: [false] } }],
    ]);
  });
});

describe('unpublish', () => {
  it('clears the flag, only on a published entry', async () => {
    const { host, calls } = fakeHost();
    await a.unpublish({ id: 'c1' }, host);
    expect(calls).toEqual([
      ['apidoc_changelogs', 'c1', { is_published: false }, { expect: { is_published: [true] } }],
    ]);
  });
});

describe('openapi / postman', () => {
  it('stores a document of the catalogue the caller reads, and returns its file', async () => {
    const { host, calls } = fakeHost();
    expect(await a.openapi({}, host)).toEqual({ file: 'f1' });
    const [, spec, opts] = calls[0] as [string, { paths: object; servers: unknown }, unknown];
    expect(Object.keys(spec.paths).sort()).toEqual(['/api/data/invoices', '/api/data/invoices/{id}']);
    expect(spec.servers).toEqual([{ url: '/' }]);
    expect(opts).toEqual({ contentType: 'application/json' });
    expect(await a.postman({}, host)).toEqual({ file: 'f1' });
    expect((calls[1] as [string, { item: unknown[] }])[1].item).toHaveLength(2);
  });
});
