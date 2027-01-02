// The `execute` action over the SDK's test host: what it records and queues.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';

// The packed file, as the engine loads it.
const ext = (await import(new URL('index.js', import.meta.url).pathname)).default;

function setup(connection = true, endpoint = true) {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: ext.actions });
  const connection_id = seed(host, 'connector_connections', { name: 'K', is_active: connection }).id;
  return { host, endpoint_id: seed(host, 'connector_endpoints', { name: 'E', connection_id, is_active: endpoint }).id };
}

describe('execute', () => {
  it('records a pending call and queues it', async () => {
    const { host, endpoint_id } = setup();
    const c = (await host.action('execute', { endpoint_id, query_params: { q: '1' }, body: { a: 1 } })) as { id: string };
    expect(c).toMatchObject({
      endpoint_id,
      status: 'pending',
      path_params: {},
      query_params: { q: '1' },
      request_headers: {},
      request_body: { a: 1 },
    });
    expect(host.queued).toMatchObject([{ job: 'call', input: { id: c.id } }]);
  });

  it('refuses an unknown or inactive endpoint, and queues nothing', async () => {
    await expect(setup().host.action('execute', { endpoint_id: uid('nope') })).rejects.toMatchObject({ status: 404 });
    for (const { host, endpoint_id } of [setup(true, false), setup(false, true)]) {
      await expect(host.action('execute', { endpoint_id })).rejects.toMatchObject({ status: 409 });
      expect(host.queued).toHaveLength(0);
    }
  });
});
