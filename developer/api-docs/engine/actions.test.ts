// The publish and export actions over the SDK's test host: what each writes, when
// it is refused, and the file it stores.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, through } from '../../../testing/seed';
import { apiDocsActions as a } from './actions';

/** What the caller may read, which a test host does not say. */
const catalog = async () => ({ collections: [{ name: 'invoices', fields: [{ name: 'number', type: 'text' }] }] }) as never;
const setup = () =>
  testHost({ dir: new URL('..', import.meta.url), actions: through(a, () => ({ catalog })), timezone: 'Europe/Bucharest' });
const entry = (host: ReturnType<typeof setup>, is_published: boolean) =>
  seed(host, 'apidoc_changelogs', { version: '1.0.0', title: 'First', changes: 'x', is_published }).id;

describe('publish', () => {
  it('stamps today in the tenant zone, only on an unpublished entry', async () => {
    const host = setup();
    const id = entry(host, false);
    await host.action('publish', { id });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());
    expect(host.rows('apidoc_changelogs')).toMatchObject([{ is_published: true, published_at: today }]);
    await expect(host.action('publish', { id })).rejects.toMatchObject({ code: 'precondition_failed' });
  });
});

describe('unpublish', () => {
  it('clears the flag, only on a published entry', async () => {
    const host = setup();
    const id = entry(host, true);
    await host.action('unpublish', { id });
    expect(host.rows('apidoc_changelogs')).toMatchObject([{ is_published: false }]);
    await expect(host.action('unpublish', { id })).rejects.toMatchObject({ code: 'precondition_failed' });
  });
});

describe('openapi / postman', () => {
  it('stores a document of the catalogue the caller reads, and returns its file', async () => {
    const host = setup();
    const files = { write: { name: 'api.json', maxBytes: 1_000_000 } };
    const made = async (action: string) => {
      const answer = await host.action(action, {}, { files });
      const file = host.stored.at(-1)!;
      expect(answer).toEqual({ file: file.id });
      expect(file.contentType).toBe('application/json');
      return JSON.parse(new TextDecoder().decode(file.bytes));
    };
    const spec = await made('openapi');
    expect(Object.keys(spec.paths).sort()).toEqual(['/api/data/invoices', '/api/data/invoices/{id}']);
    expect(spec.servers).toEqual([{ url: '/' }]);
    expect((await made('postman')).item).toHaveLength(2);
  });
});
