// The `chat` action over the SDK's test host: what it records and queues.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../testing/seed';

// The packed file, as the engine loads it.
const ext = (await import(new URL('index.js', import.meta.url).pathname)).default;

const setup = () => {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: ext.actions });
  const conversation_id = seed(host, 'ai_conversations', { title: 'A' }).id;
  return { host, conversation_id, said: () => host.rows('ai_messages').map((m) => [m.conversation_id, m.role, m.content, m.status]) };
};

describe('chat', () => {
  it('records the question and a pending answer, and queues the answer', async () => {
    const { host, conversation_id, said } = setup();
    const a = (await host.action('chat', { conversation_id, content: 'Hi' })) as { id: string };
    expect(said()).toEqual([
      [conversation_id, 'user', 'Hi', 'done'],
      [conversation_id, 'assistant', '', 'pending'],
    ]);
    expect(a.id).toBe(host.rows('ai_messages')[1].id);
    expect(host.queued).toMatchObject([{ job: 'complete', input: { id: a.id } }]);
  });

  it('begins a conversation named after the first words, and answers its id', async () => {
    const { host } = setup();
    const a = (await host.action('chat', { content: ` ${'word '.repeat(30)}` })) as { conversation_id: string };
    const made = host.rows('ai_conversations')[1];
    expect(made.title).toBe('word '.repeat(12));
    expect(a.conversation_id).toBe(made.id);
    expect(host.rows('ai_messages').map((m) => m.conversation_id)).toEqual([made.id, made.id]);
  });

  it('refuses a conversation the caller cannot read, or one still being answered', async () => {
    const { host, conversation_id } = setup();
    await expect(host.action('chat', { conversation_id: uid('nope'), content: 'x' })).rejects.toMatchObject({ status: 404 });
    seed(host, 'ai_messages', { conversation_id, role: 'assistant', content: '', status: 'pending' });
    await expect(host.action('chat', { conversation_id, content: 'x' })).rejects.toMatchObject({ status: 409 });
    expect(host.rows('ai_messages')).toHaveLength(1);
    expect(host.queued).toHaveLength(0);
  });
});
