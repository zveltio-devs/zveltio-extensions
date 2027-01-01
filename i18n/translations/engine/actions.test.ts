// The approve action over the SDK's test host: what it reads and what it writes.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';
import { translationsActions as a } from './actions';

const setup = () => testHost({ dir: new URL('..', import.meta.url), actions: a });

describe('approve', () => {
  it('records the value as it reads now and its last writer', async () => {
    const host = setup();
    const one = seed(host, 'i18n_translations', { value: 'Salut', created_by: 'u1', updated_by: 'u2' }).id;
    const two = seed(host, 'i18n_translations', { value: 'Bună', created_by: 'u3', updated_by: null }).id;
    await host.action('approve', { id: one });
    await host.action('approve', { id: two });
    expect(host.rows('i18n_approvals')).toMatchObject([
      { translation_id: one, value: 'Salut', translation_author: 'u2' },
      { translation_id: two, value: 'Bună', translation_author: 'u3' },
    ]);
  });

  it('refuses a translation it cannot read', async () => {
    const host = setup();
    await expect(host.action('approve', { id: uid('nope') })).rejects.toMatchObject({ code: 'translation_not_found' });
    expect(host.rows('i18n_approvals')).toEqual([]);
  });
});
