// The rules of `page_sections.blocks` (ADR 0078 d), evaluated by the engine's
// own evaluator. A section is drawn as it was written, so what these rules let
// through is what a visitor's browser gets.
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { READY_PAGES, SECTION_MAX_DEPTH, instantiatePage, validateSection } from '@zveltio/sdk/page';
import { normalizeBlocks, sanitizeBlocksForWrite, scrubHtml } from './sanitize';
import { SECTION_RULES } from './section-rules';

const ENGINE = join(import.meta.dir, '../../../../zveltio/packages/engine/src');
const file = JSON.parse(readFileSync(join(import.meta.dir, '../schema/collections/page_sections.json'), 'utf8'));

async function accepts(value: unknown): Promise<boolean> {
  const { evaluateExpressionRule } = await import(join(ENGINE, 'lib/validation-engine.js'));
  // `refused` (the engine cannot evaluate the rule) refuses the write too.
  return file.validation.every(
    (v: { config: { expression: string } }) =>
      evaluateExpressionRule(v.config.expression, value, 'json').status === 'passed',
  );
}

const rich = (content: unknown) => [{ id: 'b', type: 'richtext', content: { content } }];
/** `block` inside `n` containers. */
const nested = (block: object, n: number): object[] =>
  n === 0 ? [block] : [{ type: 'container', content: { children: nested(block, n - 1) } }];

/** Markup as authors, pasted pages and attackers write it. */
const MARKUP = [
  'a < b & c > d',
  'plain',
  '<p>one<br>two</p><hr/>',
  '<h1 class="big red">T</h1><h7>no</h7>',
  '<p style="color: red; text-align:center">x</p>',
  '<p style="color: rgba(1, 2, 3, .5); background-color:#fff; font-weight: 700">x</p>',
  '<p style="background-image:url(https://evil.example/x)">x</p>',
  '<p style="color:url(x);position:fixed">x</p>',
  '<a href="/contact" title="a &quot;q&quot; &lt;b&gt;">x</a>',
  '<a href="contact?a=1&b=2#c:d">x</a>',
  '<a href="a&b/c">x</a>',
  '<a target="_blank" href="https://x.example/?q=a:b" class="btn">x</a>',
  '<a rel="nofollow" target="_blank" href="//x.example" title="t">x</a>',
  '<a href="mailto:a@b.c">x</a><a href="TEL:+40">y</a>',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="java&#10;script:alert(1)">x</a>',
  '<a href="javascript&#58;alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href=" javascript:alert(1)">x</a>',
  '<img src="data:image/svg+xml,x" alt="">',
  '<img src="/a.png" alt="A" width="10" height="20" loading="lazy">',
  '<img src=x onerror=alert(1)>',
  '<img src="x" onerror=alert(1)>',
  '<a href="" onclick=alert(1)>x</a>',
  '<a href="/x?a#b" onclick=alert(1)>x</a>',
  '<a href="https://x.example/" onclick=alert(1)>x</a>',
  '<img src="x"onerror="alert(1)">',
  '<img src=x onerror=alert(1)',
  '<svg onload=alert(1)>',
  '<scr<script>ipt>alert(1)</scr</script>ipt>',
  '<SCRIPT>alert(1)</SCRIPT>',
  '<iframe src="https://evil.example"></iframe>',
  '<!-- c --><p>x</p>',
  '<p title="</p><script>alert(1)</script>">x</p>',
  "<p title='a\"b'>x</p>",
  '<table><thead><tr><th scope="col" colspan="2">h</th></tr></thead><tbody><tr><td rowspan="2">c</td></tr></tbody></table>',
  '<ul><li>1</li></ul><ol><li>2</li></ol><blockquote>q</blockquote><pre><code>c</code></pre>',
  '<figure><img src="https://x.example/a.png"><figcaption>f</figcaption></figure>',
  '<sub>1</sub><sup>2</sup><small>s</small><mark>m</mark><del>d</del><ins>i</ins><u>u</u><s>s</s><b>b</b><i>i</i><em>e</em>',
  '<form action="/x"><button>b</button></form>',
  '<style>p{}</style><base href="//evil"><link rel="stylesheet" href="x"><meta http-equiv="refresh">',
];

it('the collection holds the rules as they are written here', () => {
  expect(file.validation).toEqual(JSON.parse(JSON.stringify(SECTION_RULES)));
});

describe('markup', () => {
  it('takes everything the sanitizer returns', async () => {
    for (const html of MARKUP) {
      const clean = scrubHtml(html);
      expect({ clean, ok: await accepts(rich(clean)) }).toEqual({ clean, ok: true });
    }
  });

  it('refuses what the sanitizer would strip', async () => {
    const lost = MARKUP.filter((h) => /script|onerror|onload|onclick|url\(|data:|iframe|<!--|<form|<style|<h7/i.test(h));
    expect(lost.length).toBeGreaterThan(15);
    for (const html of lost) expect({ html, ok: await accepts(rich(html)) }).toEqual({ html, ok: false });
  });

  it('refuses a target that keeps window.opener', async () => {
    expect(await accepts(rich('<a href="/" target="_blank">x</a>'))).toBe(false);
    expect(await accepts(rich('<a href="/" target="_blank" rel="noopener noreferrer">x</a>'))).toBe(true);
    // Of two `rel` the browser reads the first.
    expect(await accepts(rich('<a rel="opener" href="/" target="_blank" rel="noopener noreferrer">x</a>'))).toBe(false);
    expect(await accepts(rich(scrubHtml('<a rel="opener nofollow" href="/">x</a><a rel="opener" href="/">y</a>')))).toBe(true);
  });

  it('looks in every field drawn as HTML, at every depth, and in an item template', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    for (const content of [
      { content: bad },
      { html: bad },
      { code: bad },
      { items: [bad] },
      { items: [{ title: 't', content: 'ok' }, { title: 't', content: bad }] },
      { html: [bad] },
    ]) {
      for (let depth = 0; depth < SECTION_MAX_DEPTH; depth++) {
        expect(await accepts(nested({ type: 'embed', content }, depth))).toBe(false);
      }
      const card = { type: 'collection_list', content: { item_template: { type: 'embed', content } } };
      expect(await accepts([card])).toBe(false);
    }
  });

  it('leaves text that is not drawn as HTML alone', async () => {
    expect(await accepts([{ type: 'heading', content: { text: '5 < 6 <script>' } }])).toBe(true);
    expect(await accepts([{ type: 'stats', content: { items: [{ value: '<5', label: 'x' }] } }])).toBe(true);
  });
});

describe('shape', () => {
  it('takes an empty section and every ready-made page', async () => {
    expect(await accepts([])).toBe(true);
    for (const p of READY_PAGES) {
      expect(await accepts(normalizeBlocks(sanitizeBlocksForWrite(instantiatePage(p.id))))).toBe(true);
    }
  });

  it('refuses blocks that are no list, a section in a section, and too much nesting, as validateSection does', async () => {
    const leaf = { type: 'spacer', content: {} };
    const ref = { type: 'section', content: { section_id: crypto.randomUUID() } };
    expect(await accepts({ type: 'hero' })).toBe(false);
    for (let depth = 0; depth <= SECTION_MAX_DEPTH; depth++) {
      const fits = depth < SECTION_MAX_DEPTH;
      expect(await accepts(nested(leaf, depth))).toBe(fits);
      expect(validateSection(nested(leaf, depth)).length === 0).toBe(fits);
      expect(await accepts(nested(ref, depth))).toBe(false);
      expect(validateSection(nested(ref, depth))).not.toEqual([]);
    }
  });
});

it('a section as large as saveSection takes is judged within the time the engine gives a rule', async () => {
  const html = '<p class="x">Some words here, and <strong>more</strong> of them.</p>'.repeat(430);
  expect(html.length).toBeGreaterThan(28_000);
  expect(await accepts(rich(html))).toBe(true);
  expect(await accepts(Array.from({ length: 400 }, () => rich('<p>Hi</p>')[0]))).toBe(true);
});
