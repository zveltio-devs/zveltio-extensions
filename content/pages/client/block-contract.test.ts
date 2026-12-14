/**
 * The gate that was missing.
 *
 * Four block vocabularies drifted apart over three months and nothing noticed,
 * because no test ever put two of them side by side. This does. It reads the
 * builder's library, the renderer's source and the migration's seed off disk and
 * fails if a block can be AUTHORED but not DRAWN — which is the exact shape of
 * the defect: `hero`, `richtext` and `collection_list` were addable from the
 * block picker and rendered as "Unsupported block" to every visitor.
 *
 * Source text rather than a rendered component on purpose: it needs no Svelte
 * toolchain to run in the extension repo's `bun test`. The builder's library
 * and canvas are Studio's page-builder package now (ADR 0042 decision 9); its
 * own test holds them to this list.
 */

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { ALL_BLOCK_TYPES } from '@zveltio/sdk/page';
import { HTML_KEYS, URL_KEYS } from './bind.js';

const HERE = import.meta.dir;
const read = (p: string) => Bun.file(join(HERE, p)).text();

/**
 * The leaves are drawn by the kit's `PageBlock` (ADR 0077 d), which the renderer
 * mounts: the vocabulary and both sinks below live there now. Read from the
 * engine checkout beside this repository, the one CI clones with the paired
 * branch and the one `tsconfig.json` already resolves `@zveltio/*` against.
 */
const PAGE_BLOCK = join(HERE, '../../../../zveltio/packages/ui/src/blocks/PageBlock.svelte');
const readPageBlock = () => Bun.file(PAGE_BLOCK).text();

/** `c.<prop>` references in an expression, following `$derived` consts it names. */
function contentProps(expr: string, src: string, seen = new Set<string>()): string[] {
  const out = [...expr.matchAll(/\bc\.([a-zA-Z_][a-zA-Z0-9_]*)/g)].map((m) => m[1]);
  for (const id of expr.matchAll(/\b([a-z][a-zA-Z0-9]*)\b/g)) {
    const name = id[1];
    if (seen.has(name)) continue;
    seen.add(name);
    const def = src.match(new RegExp(`const ${name} = \\$derived\\(([\\s\\S]*?)\\);\\n`));
    if (def) out.push(...contentProps(def[1], src, seen));
  }
  return out;
}

describe('block vocabulary', () => {
  test('the renderer draws every type, legacy included', async () => {
    const src = (await read('./BlockRenderer.svelte')) + (await readPageBlock());
    // `block.type === 'x'` — the only way the renderer and `PageBlock` dispatch.
    const handled = new Set(
      [...src.matchAll(/block\.type === '([a-z_]+)'/g)].map((m) => m[1]),
    );

    const undrawn = ALL_BLOCK_TYPES.filter((t) => !handled.has(t));
    expect(undrawn).toEqual([]);
  });
});

describe('the curated icon set', () => {
  test('every icon is a path, and the picker offers exactly those', async () => {
    const { ICONS, ICON_NAMES } = await import('./icons.js');
    expect(ICON_NAMES.length).toBeGreaterThan(20);
    expect(new Set(ICON_NAMES)).toEqual(new Set(Object.keys(ICONS)));
    for (const [name, d] of Object.entries(ICONS)) {
      // A path, not markup: the renderer puts it in a `d` attribute.
      expect(typeof d).toBe('string');
      expect(d.length).toBeGreaterThan(5);
      expect(d).not.toContain('<');
    }
  });
});

describe('motion settings', () => {
  test('clamps values a mistyped form could produce', async () => {
    const { motionAttrs } = await import('./motion.js');
    // 30 seconds of delay is a block that never appears.
    const out = motionAttrs({ motion: { type: 'fade', duration: 99999, delay: 99999 } });
    expect(out.style).toContain('--zv-anim-dur:3000ms');
    expect(out.style).toContain('--zv-anim-delay:2000ms');
  });

  test('an unknown animation contributes no class', async () => {
    const { motionAttrs } = await import('./motion.js');
    expect(motionAttrs({ motion: { type: 'explode' } }).class).toBe('');
    expect(motionAttrs({}).class).toBe('');
  });

  test('sticky is a class plus a clamped offset', async () => {
    const { motionAttrs } = await import('./motion.js');
    const out = motionAttrs({ motion: { sticky: true, stickyOffset: 9999 } });
    expect(out.class).toContain('zv-sticky');
    expect(out.style).toContain('--zv-sticky-top:400px');
  });
});

/**
 * The other list that has to agree with the renderer — and the one that matters
 * for safety rather than for drawing.
 *
 * `bind.ts` escapes a record's value only when it lands in a property the
 * renderer hands to `{@html}`. Which properties those are is `HTML_KEYS`, and its
 * header says it "is kept in step with BlockRenderer" — by hand, across two
 * files, with nothing checking.
 *
 * The failure this guards is not "a block draws wrong". It is: someone adds an
 * `{@html}` for a new property, forgets this list, and a record value — a
 * customer's name, an imported row — reaches a visitor's browser unescaped. The
 * page sanitiser cannot catch it, because the template is scrubbed when it is
 * STORED and the value is substituted afterwards.
 *
 * Read off the renderer's source for the same reason as the tests above: all the
 * sources are on disk here and none of this needs a Svelte toolchain.
 */
describe('the escaping list tracks the renderer', () => {
  test('every property handed to {@html} is in HTML_KEYS', async () => {
    // The renderer's own markup has no `{@html}` left: every HTML sink is a
    // `sanitize(…)` call in `PageBlock`, whose result `RichText` draws with
    // `{@html}`. So the sinks are those calls, and the properties behind them.
    expect(await read('./BlockRenderer.svelte')).not.toMatch(/\{@html\s/);
    const src = await readPageBlock();
    const calls = [...src.matchAll(/\bsanitize\(([^)]*\)?)\)/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);

    const referenced = new Set<string>();
    for (const expr of calls) {
      const props = contentProps(expr, src);
      // `{#each list(c.items) as col}` … `sanitize(str(col))` names the loop
      // variable: attribute it to the nearest preceding each-block.
      if (props.length === 0) {
        const before = src.slice(0, src.indexOf(expr));
        const nearest = [...before.matchAll(/#each\s+list\(c\.([a-zA-Z_][a-zA-Z0-9_]*)\)/g)].at(-1);
        expect(nearest, `no c.<prop> and no enclosing each for: sanitize(${expr})`).toBeDefined();
        props.push(nearest![1]);
      }
      for (const p of props) referenced.add(p);
    }

    const unescaped = [...referenced].filter((k) => !HTML_KEYS.has(k)).sort();
    expect(
      unescaped,
      `these reach {@html} but bind.ts will not escape a record value substituted into them`,
    ).toEqual([]);
  });

  test('every property bound to an href or src is in URL_KEYS', async () => {
    // The same drift, on the sink that took longer to notice. A record value in
    // an `href` is not escaped by Svelte and not seen by any sanitiser; if the
    // renderer grows a URL attribute this list does not name, a `javascript:`
    // URL from a record reaches a visitor's browser.
    const pageBlock = await readPageBlock();
    const src = (await read('./BlockRenderer.svelte')) + pageBlock +
      (await read('./HeroSection.svelte')) +
      (await read('./CTASection.svelte'));

    const bound = new Set<string>();
    // `PageBlock` hands URLs to the kit's components under their own prop names
    // (`imageUrl`, a video's `url`) and as an action's second argument.
    for (const m of pageBlock.matchAll(/\b(?:imageUrl|url)=\{([^}]*)\}/g)) {
      for (const p of contentProps(m[1], pageBlock)) bound.add(p);
    }
    for (const m of pageBlock.matchAll(/\baction\(c\.[a-z_]+, c\.([a-z_]+)/g)) bound.add(m[1]);
    for (const m of src.matchAll(/\b(?:href|src)=\{([^}]*)\}/g)) {
      const resolved = contentProps(m[1], pageBlock);
      if (resolved.length > 0) {
        for (const p of resolved) bound.add(p);
        continue;
      }
      const expr = m[1];
      for (const ref of expr.matchAll(/\bc\.([a-zA-Z_][a-zA-Z0-9_]*)/g)) bound.add(ref[1]);
      // `<img {src}>` where `{@const src = c.url ?? c.src}`, and the plain
      // `href={cta_url}` destructured in the small section components.
      if (!expr.includes('c.')) {
        for (const bare of expr.matchAll(/\b([a-z_][a-z0-9_]*)\b/g)) {
          const name = bare[1];
          if (name !== 'undefined' && name !== 'null') bound.add(name);
        }
      }
    }
    expect(bound.size).toBeGreaterThan(0);

    // `src` resolves through a local const; the properties behind it are what
    // matter and both are already named.
    bound.delete('src');
    bound.add('url');
    // `img` is a gallery loop variable over `c.images`, and the attribute is
    // `img.url` — the property is `url`, already named above. The nested case is
    // covered because guardUrl runs at every level.
    bound.delete('img');

    const unguarded = [...bound].filter((k) => !URL_KEYS.has(k)).sort();
    expect(
      unguarded,
      'these reach an href/src but bind.ts will not run safeUrl on a record value in them',
    ).toEqual([]);
  });

  test('HTML_KEYS lists nothing the renderer does not render as HTML', async () => {
    // The other direction. An extra key is not a hole, but it escapes values that
    // then show a visitor `&lt;img&gt;` where the record says `<img>` — the
    // display bug bind.ts's header says the narrow list exists to avoid.
    const src = (await read('./BlockRenderer.svelte')) + (await readPageBlock());
    const text = src + (await read('./TextSection.svelte'));
    for (const key of HTML_KEYS) {
      expect(text, `HTML_KEYS has "${key}" but no {@html} mentions it`).toContain(key);
    }
  });
});
