// The `send` action over the SDK's test host: what it records and queues.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../testing/seed';

// The packed file, as the engine loads it.
const ext = (await import(new URL('index.js', import.meta.url).pathname)).default;

const setup = () => testHost({ dir: new URL('..', import.meta.url), actions: ext.actions });

describe('send', () => {
  it('records a pending message and queues deliver', async () => {
    const host = setup();
    const m = (await host.action('send', { to: '+40700000001', body: 'Hi' })) as { id: string };
    expect(m).toMatchObject({ provider: 'twilio', to_number: '+40700000001', body: 'Hi', status: 'pending' });
    expect(host.queued).toMatchObject([{ job: 'deliver', input: { id: m.id } }]);
  });

  it("fills a template's placeholders and takes its provider", async () => {
    const host = setup();
    const template_id = seed(host, 'sms_templates', { name: 'Code', body: 'Hello {{name}}, code {{code}}{{missing}}', provider: 'vonage' }).id;
    const m = await host.action('send', { to: '+40700000001', template_id, variables: { name: 'Ana', code: '42' } });
    expect(m).toMatchObject({ provider: 'vonage', body: 'Hello Ana, code 42' });
  });

  it('refuses an unknown template and an empty message', async () => {
    await expect(setup().action('send', { to: '+40700000001', template_id: uid('nope') })).rejects.toMatchObject({ status: 404 });
    await expect(setup().action('send', { to: '+40700000001', body: '  ' })).rejects.toMatchObject({ status: 422 });
  });
});
