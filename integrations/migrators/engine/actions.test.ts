// The actions over the SDK's test host: what they record and queue.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { nums, seed, uid } from '../../../testing/seed';

// The packed file, as the engine loads it.
const ext = (await import(new URL('index.js', import.meta.url).pathname)).default;

function setup() {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: ext.actions });
  return { host, connection_id: seed(host, 'migrator_connections', { name: 'N', source: 'notion' }).id };
}

describe('actions', () => {
  it('fetch records a pending fetch with the source and its limit, and queues it', async () => {
    const { host, connection_id } = setup();
    const f = (await host.action('fetch', { connection_id, object: 'db1', limit: 1000 })) as { id: string };
    expect(nums(f)).toMatchObject({ connection_id, source: 'notion', object: 'db1', row_limit: 1000, status: 'pending' });
    expect(host.queued).toMatchObject([{ job: 'fetch', input: { id: f.id } }]);
  });

  it('discover queues the connection', async () => {
    const { host, connection_id } = setup();
    await host.action('discover', { connection_id });
    expect(host.queued).toMatchObject([{ job: 'discover', input: { id: connection_id } }]);
  });

  it('refuses a connection the caller cannot see', async () => {
    const { host } = setup();
    await expect(host.action('fetch', { connection_id: uid('x'), object: 'o' })).rejects.toMatchObject({ status: 404 });
    await expect(host.action('discover', { connection_id: uid('x') })).rejects.toMatchObject({ status: 404 });
  });
});
