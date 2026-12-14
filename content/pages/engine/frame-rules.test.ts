// The site frame's validation rules (ADR 0078), evaluated by the engine's own
// evaluator: what a write of `page_sites.header` / `footer` is refused for.
// Every rule on a field must pass for the write to pass.
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { headerCta } from '@zveltio/sdk/page';

const ENGINE = join(import.meta.dir, '../../../../zveltio/packages/engine/src');
const file = JSON.parse(readFileSync(join(import.meta.dir, '../schema/collections/page_sites.json'), 'utf8'));
const rules = (field: string): string[] =>
  file.validation.filter((v: { field: string }) => v.field === field).map((v: { config: { expression: string } }) => v.config.expression);

async function accepts(field: string, value: unknown): Promise<boolean> {
  const { evaluateExpressionRule } = await import(join(ENGINE, 'lib/validation-engine.js'));
  const outcomes = rules(field).map((e) => evaluateExpressionRule(e, value, 'json').status);
  // A rule the engine cannot evaluate refuses the write with a "misconfigured" message: none may.
  expect(outcomes).not.toContain('refused');
  return outcomes.every((s: string) => s === 'passed');
}

const GOOD_CTAS = [
  { label: 'Contact us', url: '/contact' },
  { label: 'Home', url: '/' },
  { label: 'Offer', url: '#offer' },
  { label: 'Shop', url: 'https://shop.example' },
  { label: 'Shop', url: 'HTTP://shop.example' },
  { label: 'Write', url: 'mailto:hello@example.com' },
  { label: 'Call', url: 'tel:+40700000000' },
  { label: 'x'.repeat(80), url: '/' },
];

const BAD_CTAS: unknown[] = [
  'Contact us',
  ['Contact us', '/contact'],
  {},
  { label: 'Go' },
  { url: '/' },
  { label: '', url: '/' },
  { label: '   ', url: '/' },
  { label: 'x'.repeat(81), url: '/' },
  { label: 3, url: '/' },
  { label: 'Go', url: 5 },
  { label: 'Go', url: '' },
  { label: 'Go', url: 'contact' },
  { label: 'Go', url: '//evil.example' },
  { label: 'Go', url: '/\\evil.example' },
  { label: 'Go', url: 'javascript:alert(1)' },
  { label: 'Go', url: 'data:text/html,x' },
  { label: 'Go', url: `/${'a'.repeat(2048)}` },
  { label: 'Go', url: '/', variant: 'ghost' },
];

describe('page_sites.header', () => {
  it('takes no header, an empty one, and every closed choice', async () => {
    expect(await accepts('header', null)).toBe(true);
    expect(await accepts('header', {})).toBe(true);
    expect(
      await accepts('header', { arrangement: 'stacked', width: 'full', logo: false, menu: true, sticky: false, mobile: 'compact', cta: null }),
    ).toBe(true);
    expect(await accepts('header', { mobile: 'sideways' })).toBe(false);
  });

  it('takes a call to action of a label and a link a visitor can follow', async () => {
    for (const cta of GOOD_CTAS) {
      expect(await accepts('header', { cta })).toBe(true);
      // The front ends' reader keeps what the rule keeps.
      expect(headerCta(cta)).not.toBeNull();
    }
  });

  it('refuses any other call to action', async () => {
    for (const cta of BAD_CTAS) {
      expect(await accepts('header', { cta })).toBe(false);
    }
  });
});

describe('page_sites.footer', () => {
  it('takes the closed choices and nothing else', async () => {
    expect(await accepts('footer', null)).toBe(true);
    expect(await accepts('footer', { arrangement: 'centered', width: 'narrow', logo: true, menu: false })).toBe(true);
    expect(await accepts('footer', { width: 'huge' })).toBe(false);
  });
});
