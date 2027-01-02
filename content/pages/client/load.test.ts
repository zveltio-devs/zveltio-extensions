import { describe, expect, test } from 'bun:test';
import { DEFAULT_FOOTER, DEFAULT_HEADER, DEFAULT_LAYOUT } from '@zveltio/sdk/page';
import { loadAddress, loadMenus, loadPage, loadSite, movedTo, ownTheme, siteTheme } from './load.js';
import { filterJson, listUrl } from './query.js';

/** A data API double: `collection -> rows`, filtered by equality (a scalar, or an `eq` operator). */
function api(data: Record<string, Record<string, unknown>[]>, status = 200): typeof fetch {
  return (async (input: string) => {
    const url = new URL(input, 'http://x');
    const collection = url.pathname.split('/').pop() as string;
    const filter = JSON.parse(url.searchParams.get('filter') ?? '{}');
    const records = (data[collection] ?? []).filter((r) =>
      Object.entries(filter).every(([k, v]) =>
        v && typeof v === 'object'
          ? (!('eq' in v) || r[k] === v.eq) && (!('in' in v) || (v.in as unknown[]).includes(r[k])) &&
            (!('contains' in v) || String(r[k] ?? '').includes(v.contains as string))
          : r[k] === v,
      ),
    );
    return new Response(JSON.stringify(status === 200 ? { records } : { error: 'Forbidden' }), { status });
  }) as unknown as typeof fetch;
}

const site = { id: 's1', name: 'Shop', site_name: 'The Shop', slug: 'shop', is_active: true };
const pub = (over: Record<string, unknown>) => ({
  id: 'p', page_id: 'pg', site_id: 's1', kind: 'page', slug: 'about', title: 'About', is_homepage: false,
  content: { blocks: [{ type: 'text' }] }, ...over,
});

describe('listUrl', () => {
  test('a block becomes one data API read', () => {
    const url = listUrl({ collection: 'products', limit: 500, sort_field: 'name', sort_dir: 'asc',
      filters: [{ field: 'price', op: 'gt', value: 5 }, { field: 'sku', op: 'not_null' }] }, 2);
    const q = new URL(url as string, 'http://x').searchParams;
    expect(q.get('limit')).toBe('100');
    expect(q.get('page')).toBe('2');
    expect(q.get('order')).toBe('asc');
    expect(JSON.parse(q.get('filter') as string)).toEqual({ price: { gt: 5 }, sku: { not_null: true } });
  });

  test('a name that is not a collection or field name asks nothing', () => {
    expect(listUrl({ collection: '../users' })).toBeNull();
    expect(new URL(listUrl({ collection: 'docs' }, 1, ' preț & taxe ')!, 'http://x').searchParams.get('search')).toBe('preț & taxe');
    expect(listUrl({ collection: 'docs' }, 1, ' ')).not.toContain('search');
    expect(filterJson([{ field: 'a b', op: 'eq', value: 1 }])).toBeNull();
  });
});

describe('movedTo', () => {
  const f = api({
    page_publications: [
      pub({ slug: 'about-us', former_slugs: '|about|who|' }),
      pub({ id: 'h', slug: 'start', is_homepage: true, former_slugs: '|home-old|' }),
    ],
    page_sites: [site],
  });

  test('an address a page had leads to where it is', async () => {
    expect(await movedTo(f, 'about')).toEqual({ slug: 'about-us', is_homepage: false });
    expect(await movedTo(f, 'who', { site: 'shop' })).toEqual({ slug: 'about-us', is_homepage: false });
    expect(await movedTo(f, 'home-old')).toEqual({ slug: 'start', is_homepage: true });
  });

  test('no page had it, only part of it matches, or it is no address: nothing', async () => {
    for (const slug of ['never', 'abou', 'about|who', '']) expect(await movedTo(f, slug)).toBeNull();
    expect(await movedTo(f, 'about', { site: 'other' })).toBeNull();
    expect(await movedTo(api({}, 403), 'about')).toBeNull();
  });
});

describe('alternates', () => {
  const lang = (page_id: string, slug: string, locale: unknown, over = {}) =>
    pub({ id: page_id, page_id, slug, translation_group: 'pg', content: { blocks: [], locale }, ...over });
  const at = async (pubs: Record<string, unknown>[], slug = 'about') =>
    (await loadPage(api({ page_publications: pubs, page_sites: [site] }), slug))?.alternates;

  test('a page names each language it is published in, itself among them, and the main one for the rest', async () => {
    const pubs = [lang('pg', 'about', 'ro'), lang('p2', 'about-en', 'en'), lang('p3', 'x', 'not a language'), lang('p4', 'y', 'de', { is_noindex: true })];
    const all = [
      { language: 'ro', slug: 'about', is_homepage: false },
      { language: 'en', slug: 'about-en', is_homepage: false },
      { language: 'x-default', slug: 'about', is_homepage: false },
    ];
    expect(await at(pubs)).toEqual(all);
    expect(await at(pubs, 'about-en')).toEqual(all);
    expect(await at(pubs, 'y')).toEqual([]);
  });

  test('a page in one language names none, and so does one published before translations were grouped', async () => {
    expect(await at([lang('pg', 'about', 'ro')])).toEqual([]);
    expect(await at([pub({}), pub({ id: 'q', slug: 'b' })])).toEqual([]);
  });
});

describe('a record page', () => {
  const recordPage = (page_id: string, slug: string, locale: string, over = {}, pubOver = {}) =>
    pub({ id: page_id, page_id, slug, translation_group: 'pg', ...pubOver,
      content: { blocks: [], locale, record_collection: 'products', record_field: 'key', ...over } });
  const data = {
    page_sites: [site],
    page_publications: [
      recordPage('pg', 'shop/produs', 'ro', {}, { former_slugs: '|articol|' }),
      recordPage('p2', 'product', 'en', { record_field: 'key_en' }),
      recordPage('p3', 'produkt', 'de', { record_filter: [{ field: 'in_de', op: 'eq', value: true }] }),
      recordPage('p4', 'produit', 'fr', { record_collection: 'others' }),
      recordPage('p5', 'tutti', 'it', { record_collection: null }),
    ],
    products: [
      { id: 'r1', key: 'scaun', key_en: 'Chair & co', in_de: false },
      { id: 'r2', key: 'masa', key_en: null, in_de: true },
    ],
  };
  const f = api(data);

  test('names the same record on the page of each other language that shows it', async () => {
    const at = (slug: string, recordKey: string) => loadPage(f, slug, { recordKey }).then((p) => p?.alternates);
    const both = [
      { language: 'ro', slug: 'shop/produs/scaun', is_homepage: false },
      { language: 'en', slug: 'product/Chair%20%26%20co', is_homepage: false },
      { language: 'x-default', slug: 'shop/produs/scaun', is_homepage: false },
    ];
    expect(await at('shop/produs', 'scaun')).toEqual(both);
    expect(await at('product', 'Chair & co')).toEqual(both);
    expect((await at('shop/produs', 'masa'))?.map((a) => a.slug)).toEqual(['shop/produs/masa', 'produkt/masa', 'shop/produs/masa']);
  });

  test('is not the translation of a page that shows none', async () => {
    expect((await loadPage(f, 'tutti'))?.alternates).toEqual([]);
  });

  test('loadAddress finds a page, a record page with its key, and where either moved', async () => {
    const at = async (path: string) => {
      const found = await loadAddress(f, path, { site: 'shop' });
      return found && ('page' in found ? [found.page.page.slug, found.page.record?.id ?? null] : found);
    };
    expect(await at('tutti')).toEqual(['tutti', null]);
    expect(await at('shop/produs/scaun')).toEqual(['shop/produs', 'r1']);
    expect(await at('product/Chair & co')).toEqual(['product', 'r1']);
    expect(await at('articol/scaun')).toEqual({ moved: 'shop/produs/scaun' });
    for (const none of ['', 'shop/produs', 'shop/produs/nimic', 'articol/nimic', 'tutti/x', 'x/', '/x', 'app.js', 'a/b/c']) expect(await at(none)).toBeNull();
  });

  test('a page whose own address has the shape of a record goes first', async () => {
    const g = api({ ...data, page_publications: [...data.page_publications, pub({ slug: 'product/Chair'.toLowerCase(), former_slugs: '|old/one|' })] });
    expect(await loadAddress(g, 'product/chair')).toMatchObject({ page: { page: { slug: 'product/chair' }, record: null } });
    expect(await loadAddress(g, 'old/one')).toEqual({ moved: 'product/chair' });
  });
});

describe('loadPage', () => {
  test('the homepage is the flagged publication, with site branding and its popups', async () => {
    const f = api({
      page_publications: [
        pub({ is_homepage: true, slug: 'start' }),
        pub({ id: 'x', kind: 'popup', slug: 'promo', content: { popup_config: { targets: ['other'] }, blocks: [] } }),
        pub({ id: 'y', kind: 'popup', slug: 'hello', content: { popup_config: {}, blocks: [] } }),
      ],
      page_sites: [site],
    });
    const out = await loadPage(f, '');
    expect(out?.page.slug).toBe('start');
    expect(out?.site?.name).toBe('The Shop');
    expect(out?.popups.map((p) => p.id)).toEqual(['y']);
  });

  test('a display name left blank falls back to the name of the site', async () => {
    const f = api({ page_publications: [pub({})], page_sites: [{ ...site, site_name: '' }] });
    expect((await loadPage(f, 'about'))?.site?.name).toBe('Shop');
  });

  test('a record page needs its record, and a plain page refuses a key', async () => {
    const f = api({
      page_publications: [pub({ slug: 'product', content: { record_collection: 'products', record_field: 'sku', blocks: [] } }), pub({})],
      page_sites: [site],
      products: [{ sku: 'A1', name: 'Anvil' }],
    });
    expect((await loadPage(f, 'product', { recordKey: 'A1' }))?.record?.name).toBe('Anvil');
    expect(await loadPage(f, 'product', { recordKey: 'B2' })).toBeNull();
    expect(await loadPage(f, 'product')).toBeNull();
    expect(await loadPage(f, 'about', { recordKey: 'A1' })).toBeNull();
  });

  test('what the visitor may not read is not found', async () => {
    expect(await loadPage(api({ page_publications: [pub({})] }, 403), 'about')).toBeNull();
    expect(await loadPage(api({ page_publications: [pub({})], page_sites: [] }), 'about', { site: 'shop' })).toBeNull();
  });
});

describe('reusable sections (ADR 0078 d)', () => {
  const id = (n: number) => `5d6b7c1e-0000-4000-8000-00000000000${n}`;
  const ref = (n: number) => ({ id: `ref${n}`, type: 'section', content: { section_id: id(n) } });
  const row = (n: number, site_id = 's1') => ({ id: id(n), site_id, blocks: [{ id: 'h', type: 'heading', content: { text: `S${n}` } }] });
  const data = {
    page_sites: [site],
    page_layouts: [{ id: 'l1', site_id: 's1', name: 'L', is_default: true, sections_before: [ref(2)], sections_after: [] }],
    page_publications: [
      pub({ content: { blocks: [ref(1), { id: 'c', type: 'container', content: { children: [ref(1), ref(3), ref(4)] } }] } }),
      pub({ id: 'y', kind: 'popup', slug: 'hello', content: { popup_config: {}, blocks: [ref(2)] } }),
    ],
    // 3 is another site's; 4 is gone.
    page_sections: [row(1), row(2), row(3, 's2')],
  };
  const texts = (blocks: unknown) => [...JSON.stringify(blocks).matchAll(/"text":"(S\d)"/g)].map((m) => m[1]);

  test('are read live into the page, its layout and its popups; one of another site or gone is left out', async () => {
    const seen: string[] = [];
    const base = api(data);
    const out = await loadPage((async (u: string) => (seen.push(u), base(u))) as typeof fetch, 'about');
    expect(texts(out?.blocks)).toEqual(['S1', 'S1']);
    expect((out?.blocks[1] as { content: { children: unknown[] } }).content.children).toHaveLength(1);
    expect(texts(out?.layout.sections_before)).toEqual(['S2']);
    expect(texts(out?.popups[0]?.blocks)).toEqual(['S2']);
    expect(seen.filter((u) => u.includes('/page_sections'))).toHaveLength(1);
  });

  test('a page that holds none asks for none, and one that may not be read leaves the page standing', async () => {
    const seen: string[] = [];
    const base = api({ page_publications: [pub({})], page_sites: [site] });
    await loadPage((async (u: string) => (seen.push(u), base(u))) as typeof fetch, 'about');
    expect(seen.some((u) => u.includes('page_sections'))).toBe(false);
    const out = await loadPage(api({ ...data, page_sections: [] }), 'about');
    expect(out?.blocks).toEqual([{ id: 'c', type: 'container', content: { children: [] } }]);
  });
});

test('loadMenus reads main and footer, drops items with nothing to link, empty when unreadable', async () => {
  const f = api({ page_menus: [{ menu_key: 'main', items: [{ label: 'Home', slug: 'home' }, { label: 'Odd', href: '/' }] }] });
  expect(await loadMenus(f)).toEqual({ main: [{ label: 'Home', slug: 'home', external: false }], footer: [] });
  expect(await loadMenus(api({}, 403))).toEqual({ main: [], footer: [] });
});

test('loadSite nests published pages under their parent, and is null for an unreadable site', async () => {
  const f = api({
    page_sites: [site],
    page_publications: [
      pub({ page_id: 'a', slug: 'docs', title: 'Docs', sort_order: 0 }),
      pub({ page_id: 'b', slug: 'docs/start', title: 'Start', parent_slug: 'docs', sort_order: 1 }),
      pub({ page_id: 'c', slug: 'promo', kind: 'popup' }),
    ],
  });
  const out = await loadSite(f, 'shop');
  expect(out?.site.id).toBe('s1');
  expect(out?.nav.map((n) => [n.slug, n.children.map((c) => c.slug)])).toEqual([['docs', ['docs/start']]]);
  expect(await loadSite(api({ page_sites: [] }), 'shop')).toBeNull();
});

test("a record page's key joins the author's filter on the same field, and a site switched off is not drawn", async () => {
  const seen: string[] = [];
  const base = api({
    page_publications: [pub({ slug: 'p', content: { record_collection: 'products', record_field: 'sku',
      record_filter: [{ field: 'sku', op: 'neq', value: 'HIDDEN' }], blocks: [] } })],
    page_sites: [site],
    products: [{ sku: 'A1' }],
  });
  const f = (async (u: string, i?: RequestInit) => (seen.push(u), base(u, i))) as typeof fetch;
  await loadPage(f, 'p', { recordKey: 'A1' });
  const products = new URL(seen.find((u) => u.includes('/products')) as string, 'http://x');
  expect(JSON.parse(products.searchParams.get('filter') as string)).toEqual({ sku: { neq: 'HIDDEN', eq: 'A1' } });
  expect(await loadPage(api({ page_publications: [pub({})], page_sites: [{ ...site, is_active: false }] }), 'about')).toBeNull();
});

describe('siteTheme (ADR 0077 d1)', () => {
  const tenant = { font: 'serif' as const, colors: { primary: '#111111', accent: '#222222' } };
  const own = { colors: { primary: '#0055aa', 'primary-content': '#ffffff' }, dark: { colors: { primary: '#88bbff' } } };

  test('a site with its own theme is drawn with it alone', () => {
    expect(siteTheme(tenant, { theme: own })).toEqual(own);
  });

  test('a site without one takes the tenant theme unchanged', () => {
    expect(siteTheme(tenant, { theme: null })).toBe(tenant);
    expect(siteTheme(tenant, {})).toBe(tenant);
    expect(siteTheme(tenant, null)).toBe(tenant);
    expect(siteTheme(undefined, {})).toBeNull();
  });

  test('a theme stored as text is read; anything that is not an object is no theme', () => {
    expect(ownTheme({ theme: JSON.stringify(own) })).toEqual(own);
    for (const theme of ['{not json', '[]', [], {}, 'x', 3, true, null, undefined]) {
      expect(ownTheme({ theme })).toBeNull();
    }
    expect(siteTheme(tenant, { theme: '{not json' })).toBe(tenant);
  });

  test('loadPage carries the site theme', async () => {
    const data = await loadPage(api({ page_publications: [pub({})], page_sites: [{ ...site, theme: own }] }), 'about');
    expect(data?.site.theme).toEqual(own);
    const none = await loadPage(api({ page_publications: [pub({})], page_sites: [site] }), 'about');
    expect(none?.site.theme).toBeNull();
  });
});

describe('the site frame (ADR 0078)', () => {
  const layouts = [
    { id: 'l1', site_id: 's1', name: 'Plain', is_default: true, show_header: true, width: 'normal', sidebar: 'none', sections_before: [], sections_after: [] },
    { id: 'l2', site_id: 's1', name: 'Docs', is_default: false, show_header: false, width: 'wide', sidebar: 'left', sections_before: [{ id: 'b', type: 'divider', content: {} }], sections_after: [] },
    { id: 'l3', site_id: 's2', name: 'Other site', is_default: false, show_header: true, width: 'full', sidebar: 'right', sections_before: [], sections_after: [] },
  ];
  const header = { arrangement: 'centered', sticky: false, cta: { label: 'Call us', url: 'tel:+40' } };

  test("the page carries its site's header, footer and menus, every key filled", async () => {
    const f = api({
      page_publications: [pub({})],
      page_sites: [{ ...site, header, footer: { menu: false } }],
      page_menus: [{ menu_key: 'footer', items: [{ label: 'Terms', slug: 'terms' }] }],
    });
    const out = await loadPage(f, 'about');
    expect(out?.frame.header).toEqual({ ...DEFAULT_HEADER, arrangement: 'centered', sticky: false, cta: { label: 'Call us', url: 'tel:+40' } });
    expect(out?.frame.footer).toEqual({ ...DEFAULT_FOOTER, menu: false });
    expect(out?.frame.menus).toEqual({ main: [], footer: [{ label: 'Terms', slug: 'terms', external: false }] });
  });

  test('the layout the page names, else the site default, else the built-in one', async () => {
    const page = (layout_id?: string) => pub({ content: { blocks: [], layout_id } });
    const named = await loadPage(api({ page_publications: [page('l2')], page_sites: [site], page_layouts: layouts }), 'about');
    expect(named?.layout).toMatchObject({ id: 'l2', show_header: false, width: 'wide', sidebar: 'left' });
    expect(named?.layout.sections_before).toHaveLength(1);
    const fallback = await loadPage(api({ page_publications: [page()], page_sites: [site], page_layouts: layouts }), 'about');
    expect(fallback?.layout.id).toBe('l1');
    // Another site's layout is not this page's: the site default stands.
    const foreign = await loadPage(api({ page_publications: [page('l3')], page_sites: [site], page_layouts: layouts }), 'about');
    expect(foreign?.layout.id).toBe('l1');
    const none = await loadPage(api({ page_publications: [page('l2')], page_sites: [site] }), 'about');
    expect(none?.layout).toEqual(DEFAULT_LAYOUT);
  });
});
