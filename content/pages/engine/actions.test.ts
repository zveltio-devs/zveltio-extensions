// The actions over an in-memory data API. What the data API checks (the rules
// on each collection, `writtenBy`) is tested in the engine; this proves what
// each action reads and writes.
import { describe, expect, it } from 'bun:test';
import { pagesActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost(seed: Record<string, Row[]>) {
  const db: Record<string, Row[]> = structuredClone(seed);
  let n = 0;
  const host = {
    timezone: 'Europe/Bucharest',
    collections: {
      read: async (c: string, id: string) => db[c]?.find((r) => r.id === id) ?? null,
      list: async (c: string, q: { filter?: Row; order?: string }) => {
        const records = (db[c] ?? []).filter((r) => Object.entries(q.filter ?? {}).every(([k, v]) => r[k] === v));
        return { records: q.order === 'desc' ? records.reverse() : records };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `${c}-${++n}`, ...data };
        (db[c] ??= []).push(row);
        return row;
      },
      update: async (c: string, id: string, data: Row) => {
        const row = db[c]?.find((r) => r.id === id) as Row;
        Object.assign(row, data);
        return row;
      },
      delete: async (c: string, id: string) => {
        db[c] = (db[c] ?? []).filter((r) => r.id !== id);
      },
    },
  };
  return { host: host as never, db };
}

const page = {
  id: 'p1', site_id: 's1', parent_id: 'p0', slug: 'about', title: 'About', kind: 'page',
  locale: 'ro', is_homepage: false, is_noindex: false, sort_order: 2, meta: {}, popup_config: {}, record_filter: [],
  blocks: [{ id: 'b1', type: 'richtext', content: { html: '<p>hi</p><script>alert(1)</script>' } }],
};

it('the manifest declares the capability the actions write with', async () => {
  // Without it the engine refuses every `host.collections` write of an action;
  // the fake host below has no such gate, so nothing else here would notice.
  const manifest = await Bun.file(new URL('../manifest.json', import.meta.url)).json();
  expect(manifest.permissions).toContain('data:write');
});

describe('publish', () => {
  it('writes a sanitized snapshot and a revision, and updates the snapshot on a second publish', async () => {
    const { host, db } = fakeHost({ pages: [page, { id: 'p0', slug: 'company' }] });
    await a.publish({ id: 'p1' }, host);
    await a.publish({ id: 'p1' }, host);
    expect(db.page_publications).toHaveLength(1);
    const pub = db.page_publications![0]!;
    expect(pub).toMatchObject({ page_id: 'p1', site_id: 's1', slug: 'about', parent_slug: 'company', sort_order: 2 });
    expect(JSON.stringify(pub.content)).not.toContain('<script');
    expect(db.page_revisions).toHaveLength(2);
  });

  it("snapshots the page's layout, so a visitor never reads the draft for it", async () => {
    const { host, db } = fakeHost({ pages: [{ ...page, layout_id: 'l1' }, { ...page, id: 'p2', slug: 'team' }] });
    await a.publish({ id: 'p1' }, host);
    await a.publish({ id: 'p2' }, host);
    expect((db.page_publications![0]!.content as Row).layout_id).toBe('l1');
    expect((db.page_publications![1]!.content as Row).layout_id).toBeNull();
  });

  it('keeps the address a page had, and forgets one the page goes back to', async () => {
    const { host, db } = fakeHost({ pages: [{ ...page }] });
    const at = async (slug: string) => {
      db.pages![0]!.slug = slug;
      await a.publish({ id: 'p1' }, host);
      return db.page_publications![0]!.former_slugs;
    };
    expect(await at('about')).toBeNull();
    expect(await at('about')).toBeNull();
    expect(await at('about-us')).toBe('|about|');
    expect(await at('company')).toBe('|about|about-us|');
    expect(await at('about')).toBe('|about-us|company|');
    // The addresses of the site it leaves are not the other site's.
    db.pages![0]!.site_id = 's2';
    expect(await at('team')).toBeNull();
  });

  it('gives a page taken off the site its old addresses back when it is published again', async () => {
    const { host, db } = fakeHost({ pages: [{ ...page }] });
    const at = async (slug: string) => {
      db.pages![0]!.slug = slug;
      return (await a.publish({ id: 'p1' }, host)) as Row;
    };
    await at('about');
    const { id } = await at('about-us');
    await a.unpublish({ id: String(id) }, host);
    expect((await at('company')).former_slugs).toBe('|about|about-us|');
    // Deleted through the data API, without the action: the same.
    db.page_publications = [];
    expect((await at('company')).former_slugs).toBe('|about|about-us|');
    db.page_publications = [];
    db.pages![0]!.site_id = 's2';
    expect((await at('team')).former_slugs).toBeNull();
  });

  it('publishes for someone who may not read the revisions, and no other failure is hidden', async () => {
    for (const [status, done] of [[403, true], [500, false]] as const) {
      const { host, db } = fakeHost({ pages: [{ ...page }] });
      const c = (host as { collections: { list: (c: string, q: object) => Promise<unknown> } }).collections;
      const list = c.list;
      c.list = async (name, q) => {
        if (name === 'page_revisions') throw Object.assign(new Error('refused'), { status });
        return list(name, q);
      };
      await a.publish({ id: 'p1' }, host).catch(() => {});
      expect((db.page_publications ?? []).length === 1).toBe(done);
    }
  });

  it('groups a translation with the page it translates, and refuses a second one in a language', async () => {
    const en = { ...page, id: 'p2', slug: 'about-en', locale: 'en', translation_of: 'p1' };
    const { host, db } = fakeHost({
      pages: [page, en, { ...en, id: 'p3', slug: 'about-de', locale: 'de', translation_of: 'p2' }, { ...en, id: 'p4', slug: 'about-en2' }, { ...en, id: 'p5', slug: 'x', site_id: 's2' }],
    });
    for (const id of ['p1', 'p2', 'p3', 'p2']) await a.publish({ id }, host);
    expect(db.page_publications!.map((p) => p.translation_group)).toEqual(['p1', 'p1', 'p1']);
    await expect(a.publish({ id: 'p4' }, host)).rejects.toMatchObject({ status: 409, code: 'language_taken' });
    await expect(a.publish({ id: 'p5' }, host)).rejects.toMatchObject({ status: 400, code: 'translation_other_site' });
    expect(db.page_publications).toHaveLength(3);
  });

  it('refuses a slug under a reserved path', async () => {
    const { host, db } = fakeHost({ pages: [{ ...page, slug: 'api/x' }] });
    await expect(a.publish({ id: 'p1' }, host)).rejects.toMatchObject({ status: 400 });
    expect(db.page_publications).toBeUndefined();
  });

  it('refuses blocks the page model rejects, naming the first problem, and writes nothing', async () => {
    const blocks = [
      { id: 'b1', type: 'richtext', content: {} },
      { id: 'b2', type: 'marquee' },
      { id: 'b3', type: 'image', col_span: 13 },
    ];
    const { host, db } = fakeHost({ pages: [{ ...page, blocks }] });
    const refused = a.publish({ id: 'p1' }, host);
    await expect(refused).rejects.toMatchObject({ status: 422, code: 'invalid_blocks' });
    await expect(refused).rejects.toThrow('/blocks/1/type: Unknown block type "marquee". (and 1 more)');
    expect(db.page_publications).toBeUndefined();
    expect(db.page_revisions).toBeUndefined();
  });

  it('refuses blocks that are not a list', async () => {
    const { host } = fakeHost({ pages: [{ ...page, blocks: { type: 'hero' } }] });
    await expect(a.publish({ id: 'p1' }, host)).rejects.toMatchObject({ status: 422, code: 'invalid_blocks' });
  });

  it('publishes a page stored before the model: legacy types, numeric strings, no blocks', async () => {
    const legacy = [
      { type: 'heading', content: { text: 'Hi' }, col_span: '6', style: { paddingTop: '8' } },
      { id: 'c', type: 'container', content: { children: [{ type: 'html', content: { html: '<b>x</b>' } }] } },
    ];
    const { host, db } = fakeHost({ pages: [{ ...page, blocks: legacy }, { ...page, id: 'p2', blocks: null }] });
    await a.publish({ id: 'p1' }, host);
    await a.publish({ id: 'p2' }, host);
    expect(db.page_publications).toHaveLength(2);
  });

  it('refuses a page that is not there', async () => {
    const { host } = fakeHost({ pages: [] });
    await expect(a.publish({ id: 'nope' }, host)).rejects.toMatchObject({ status: 404 });
  });
});

describe('unpublish', () => {
  it('takes the page off the site and keeps its draft and its revisions; an unknown one is refused', async () => {
    const { host, db } = fakeHost({ pages: [page] });
    await a.publish({ id: 'p1' }, host);
    const id = db.page_publications![0]!.id as string;
    expect(await a.unpublish({ id }, host)).toEqual({ unpublished: id });
    expect(db.page_publications).toHaveLength(0);
    expect(db.pages).toHaveLength(1);
    expect(db.page_revisions).toHaveLength(1);
    await expect(a.unpublish({ id }, host)).rejects.toMatchObject({ status: 404 });
  });
});

describe('restoreRevision', () => {
  it("puts the revision's content back into the draft", async () => {
    const { host, db } = fakeHost({
      pages: [{ ...page, blocks: [] }],
      page_revisions: [{ id: 'r1', page_id: 'p1', content: { blocks: [{ type: 'text' }], meta: { a: 1 } } }],
    });
    await a.restoreRevision({ id: 'r1' }, host);
    expect(db.pages![0]).toMatchObject({ blocks: [{ type: 'text' }], meta: { a: 1 } });
  });

  it('puts its layout back while the layout exists, else leaves the page on the site default', async () => {
    const { host, db } = fakeHost({
      pages: [{ ...page, layout_id: 'l9' }],
      page_layouts: [{ id: 'l1', site_id: 's1', name: 'Docs' }],
      page_revisions: [
        { id: 'r1', page_id: 'p1', content: { blocks: [], layout_id: 'l1' } },
        { id: 'r2', page_id: 'p1', content: { blocks: [], layout_id: 'gone' } },
      ],
    });
    await a.restoreRevision({ id: 'r1' }, host);
    expect(db.pages![0]!.layout_id).toBe('l1');
    await a.restoreRevision({ id: 'r2' }, host);
    expect(db.pages![0]!.layout_id).toBeNull();
  });
});

describe('seed', () => {
  const site = { id: 's1', name: 'Site', slug: 'site' };

  it('adds one draft per ready-made page, Home as the homepage, each publishable', async () => {
    const { host, db } = fakeHost({ page_sites: [site] });
    const out = (await a.seed({ site_id: 's1' }, host)) as { created: Row[]; skipped: string[] };
    expect(out.created.map((r) => r.slug)).toEqual(['home', 'about', 'services', 'contact', 'landing']);
    expect(out.skipped).toEqual([]);
    const pages = db.pages!;
    expect(pages.map((p) => [p.title, p.is_homepage])).toEqual([
      ['Home', true], ['About', false], ['Services', false], ['Contact', false], ['Landing', false],
    ]);
    expect(pages.every((p) => p.site_id === 's1' && p.kind === 'page' && (p.blocks as unknown[]).length > 0)).toBe(true);
    expect(JSON.stringify(pages[0]!.blocks)).toContain('A clear headline for what you offer');
    for (const p of pages) await a.publish({ id: String(p.id) }, host);
    expect(db.page_publications).toHaveLength(5);
  });

  it('leaves the slugs the site has, adds nothing on a second run, keeps an existing homepage', async () => {
    const mine = { id: 'm1', site_id: 's1', slug: 'about', title: 'Mine', is_homepage: false };
    const start = { id: 'm2', site_id: 's1', slug: 'start', title: 'Start', is_homepage: true };
    const { host, db } = fakeHost({ page_sites: [site], pages: [mine, start] });
    const first = (await a.seed({ site_id: 's1' }, host)) as { created: Row[]; skipped: string[] };
    expect(first.skipped).toEqual(['about']);
    expect(db.pages!.find((p) => p.slug === 'about')).toEqual(mine);
    expect(db.pages!.find((p) => p.slug === 'home')!.is_homepage).toBe(false);
    const again = (await a.seed({ site_id: 's1' }, host)) as { created: Row[]; skipped: string[] };
    expect(again.created).toEqual([]);
    expect(db.pages).toHaveLength(6);
  });

  it('only looks at the pages of its own site', async () => {
    const other = { id: 'o1', site_id: 's2', slug: 'home', is_homepage: true };
    const { host, db } = fakeHost({ page_sites: [site], pages: [other] });
    await a.seed({ site_id: 's1' }, host);
    expect(db.pages!.filter((p) => p.site_id === 's1')).toHaveLength(5);
    expect(db.pages!.find((p) => p.site_id === 's1' && p.slug === 'home')!.is_homepage).toBe(true);
  });

  it('refuses a site that is not there and writes nothing', async () => {
    const { host, db } = fakeHost({});
    await expect(a.seed({ site_id: 'nope' }, host)).rejects.toMatchObject({ status: 404 });
    expect(db.pages).toBeUndefined();
  });
});

describe('saveSection', () => {
  const S1 = '5d6b7c1e-0000-4000-8000-000000000001';
  const blocks = [{ type: 'richtext', content: { content: '<p>hi</p><script>alert(1)</script>' } }];

  it('adds a section of the site, sanitized and with an id on every block', async () => {
    const { host, db } = fakeHost({ page_sections: [] });
    await a.saveSection({ site_id: 's1', name: '  Offer ', blocks }, host);
    const [row] = db.page_sections as any[];
    expect(row).toMatchObject({ site_id: 's1', name: 'Offer' });
    expect(row.blocks[0].content.content).toBe('<p>hi</p>');
    expect(row.blocks[0].id).toBeString();
  });

  it('changes the one it is given, which stays on its site', async () => {
    const { host, db } = fakeHost({ page_sections: [{ id: S1, site_id: 's1', name: 'Offer', blocks: [] }] });
    await a.saveSection({ id: S1, site_id: 's2', name: 'Offer 2', blocks }, host);
    expect(db.page_sections).toHaveLength(1);
    expect(db.page_sections![0]).toMatchObject({ site_id: 's1', name: 'Offer 2' });
    await expect(a.saveSection({ id: 'gone', name: 'x', blocks }, host)).rejects.toMatchObject({ status: 404 });
  });

  it('refuses a section in a section, blocks off the model, no site, no name, and too much', async () => {
    const { host, db } = fakeHost({ page_sections: [] });
    const save = (over: Row) => a.saveSection({ site_id: 's1', name: 'x', blocks, ...over }, host);
    const inner = [{ type: 'container', content: { children: [{ type: 'section', content: { section_id: S1 } }] } }];
    await expect(save({ blocks: inner })).rejects.toThrow('/blocks/0/content/children/0/type: A section does not hold');
    await expect(save({ blocks: [{ type: 'marquee' }] })).rejects.toMatchObject({ status: 422, code: 'invalid_blocks' });
    await expect(save({ site_id: undefined })).rejects.toMatchObject({ code: 'site_required' });
    await expect(save({ name: '  ' })).rejects.toMatchObject({ code: 'name_required' });
    const large = [{ type: 'richtext', content: { content: 'x'.repeat(30_000) } }];
    await expect(save({ blocks: large })).rejects.toMatchObject({ code: 'section_too_large' });
    expect(db.page_sections).toEqual([]);
  });
});

it('publish keeps a section as a reference, and refuses one that names none', async () => {
  const ref = { id: 'x', type: 'section', content: { section_id: '5d6b7c1e-0000-4000-8000-000000000001' } };
  const { host, db } = fakeHost({ pages: [{ ...page, blocks: [ref] }, { ...page, id: 'p2', blocks: [{ type: 'section', content: {} }] }] });
  await a.publish({ id: 'p1' }, host);
  expect((db.page_publications![0]!.content as Row).blocks).toEqual([ref]);
  await expect(a.publish({ id: 'p2' }, host)).rejects.toThrow('/blocks/0/content/section_id');
});

describe('renameField', () => {
  const list = (collection: string, template: string) => ({
    id: 'l', type: 'collection_list',
    content: {
      collection, fields: ['name', 'price'], display_fields: 'price,name', sort_field: 'price',
      filters: [{ field: 'price', op: 'gt', value: 1 }],
      item_template: { id: 't', type: 'button', content: { label: template } },
    },
  });
  const seed = () => ({
    pages: [
      {
        ...page, record_collection: 'products', record_field: 'price',
        record_filter: [{ field: 'price', op: 'gt', value: 0 }],
        blocks: [{ id: 'c', type: 'container', content: { children: [
          { id: 'h', type: 'richtext', content: { html: '<p>{{ price }} {{price_old}} price</p>' } },
          list('services', '{{price}}'),
        ] } }],
      },
      { ...page, id: 'p2', record_collection: null, record_field: null, blocks: [list('products', '{{price}}')] },
      { ...page, id: 'p3', record_collection: 'services', record_field: 'price', blocks: [list('services', '{{price}}')] },
    ],
    page_publications: [{ id: 'pub', content: { blocks: [list('products', '{{price}}')], record_collection: null } }],
    page_revisions: [{ id: 'rev', content: { blocks: [list('products', '{{price}}')], record_collection: null } }],
    page_layouts: [{ id: 'l1', sections_before: [list('products', '{{price}}')], sections_after: [] }],
    page_sections: [{ id: 'sec', name: 'Prices', blocks: [list('products', '{{price}}')] }],
  });
  const rename = { collection: 'products', from: 'price', to: 'unit_price' };

  it('writes the new name everywhere a page names the field, and only there', async () => {
    const before = seed();
    const { host, db } = fakeHost(before);
    expect(await a.renameField(rename, host)).toEqual({ pages: 2, publications: 1, revisions: 1, layouts: 1, sections: 1 });

    const [record, plain, other] = db.pages as any[];
    expect(record.record_field).toBe('unit_price');
    expect(record.record_filter[0].field).toBe('unit_price');
    const [html, services] = record.blocks[0].content.children;
    expect(html.content.html).toBe('<p>{{ unit_price }} {{price_old}} price</p>');
    // A list of another collection on that page keeps its own `price`, in its template too.
    expect(services).toEqual(list('services', '{{price}}'));

    const renamed = plain.blocks[0].content;
    expect(renamed).toMatchObject({
      fields: ['name', 'unit_price'], display_fields: 'unit_price,name', sort_field: 'unit_price',
      filters: [{ field: 'unit_price', op: 'gt', value: 1 }],
      item_template: { content: { label: '{{unit_price}}' } },
    });
    expect(other).toEqual(before.pages[2]);
    expect((db.page_publications![0]!.content as any).blocks[0].content).toEqual(renamed);
    expect((db.page_revisions![0]!.content as any).blocks[0].content).toEqual(renamed);
    expect((db.page_layouts![0] as any).sections_before[0].content).toEqual(renamed);
    expect((db.page_sections![0] as any).blocks[0].content).toEqual(renamed);
  });

  it('a record page that names no field is addressed by `slug`, and follows its rename', async () => {
    const { host, db } = fakeHost({ pages: [{ ...page, record_collection: 'products', record_field: null }] });
    await a.renameField({ collection: 'products', from: 'slug', to: 'handle' }, host);
    expect(db.pages![0]!.record_field).toBe('handle');
  });

  it('refuses a name no page uses, and one that is not a name', async () => {
    const { host, db } = fakeHost(seed());
    await expect(a.renameField({ ...rename, from: 'colour' }, host)).rejects.toMatchObject({ code: 'field_not_used' });
    await expect(a.renameField({ ...rename, from: '.*' }, host)).rejects.toMatchObject({ code: 'invalid_name' });
    expect(db.pages).toEqual(seed().pages);
  });
});
