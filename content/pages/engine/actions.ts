import { ActionRefusal, type ExtensionAction, isReservedPath } from '@zveltio/sdk/extension';
import { READY_PAGE_MESSAGES, READY_PAGES, instantiatePage, validateBlocks } from '@zveltio/sdk/page';
import { NAME, type Rename, renameInBlocks, renameInPage } from './rename-field.js';
import { sanitizeBlocksForWrite } from './sanitize.js';

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

async function one(host: Host, collection: string, id: string, what: string): Promise<Row> {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}

async function first(host: Host, collection: string, filter: Row): Promise<Row | null> {
  const page = await host.collections.list(collection, { filter, limit: 1, sort: 'id', count: 'none' });
  return ((page.records as Row[]) ?? [])[0] ?? null;
}

/**
 * Publish a page: what the public reads is `page_publications`, a snapshot
 * made here, never the draft in `pages`. The blocks are checked against the
 * page model (`validateBlocks`, `@zveltio/sdk/page`, ADR 0077) and a page that
 * fails is refused with 422 naming the first problem, so a block the renderer
 * cannot draw never reaches the public. They are then sanitized on the way in,
 * because they reach `{@html}`. Each publish also keeps a revision, which
 * `restoreRevision` puts back into the draft.
 */
const publish: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const page = await one(host, 'pages', id, 'page');
  const slug = String(page.slug);
  if (!/^[a-z0-9/-]+$/.test(slug) || isReservedPath(slug)) {
    throw new ActionRefusal(
      400,
      'reserved_slug',
      'The slug must be lowercase letters, digits, "-" and "/", and not start with a path the engine reserves (api, ext, admin, app, auth, …).',
    );
  }
  const blocks = page.blocks ?? [];
  const issues = validateBlocks(blocks, '/blocks');
  if (issues.length > 0) {
    const [firstIssue] = issues;
    const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
    throw new ActionRefusal(
      422,
      'invalid_blocks',
      `The page's blocks do not follow the page model: ${firstIssue.pointer}: ${firstIssue.detail}${more}`,
    );
  }
  const parent = page.parent_id ? await host.collections.read('pages', String(page.parent_id)) : null;

  const content = {
    blocks: sanitizeBlocksForWrite(blocks as unknown[]),
    meta: page.meta ?? {},
    layout_id: page.layout_id ?? null,
    description: page.description ?? null,
    locale: page.locale,
    popup_config: page.popup_config ?? {},
    record_collection: page.record_collection ?? null,
    record_field: page.record_field ?? null,
    record_filter: page.record_filter ?? [],
    meta_title: page.meta_title ?? null,
    meta_description: page.meta_description ?? null,
    og_image: page.og_image ?? null,
  };
  const snapshot = {
    site_id: page.site_id,
    slug,
    kind: page.kind,
    title: page.title,
    icon: page.icon ?? null,
    parent_slug: parent?.slug ?? null,
    is_homepage: page.is_homepage,
    is_noindex: page.is_noindex,
    sort_order: page.sort_order,
    content,
    published_at: new Date().toISOString(),
  };

  const existing = await first(host, 'page_publications', { page_id: id });
  const publication = existing
    ? await host.collections.update('page_publications', String(existing.id), snapshot)
    : await host.collections.insert('page_publications', { page_id: id, ...snapshot });
  await host.collections.insert('page_revisions', { page_id: id, content });
  return publication;
};

/** Put a revision's content back into its page's draft. Publishing is a separate step. */
const restoreRevision: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const revision = await one(host, 'page_revisions', id, 'revision');
  const c = (revision.content ?? {}) as Row;
  // A layout deleted since that publish is not put back: the page takes its site's default.
  const layout = c.layout_id ? await host.collections.read('page_layouts', String(c.layout_id)) : null;
  return host.collections.update('pages', String(revision.page_id), {
    blocks: Array.isArray(c.blocks) ? c.blocks : [],
    meta: c.meta ?? {},
    layout_id: layout ? layout.id : null,
    description: c.description ?? null,
    ...(c.locale ? { locale: c.locale } : {}),
    popup_config: c.popup_config ?? {},
    record_collection: c.record_collection ?? null,
    record_field: c.record_field ?? null,
    record_filter: c.record_filter ?? [],
    meta_title: c.meta_title ?? null,
    meta_description: c.meta_description ?? null,
    og_image: c.og_image ?? null,
  });
};

/**
 * Sample pages for a site (ADR 0077 decision 6): one draft for each ready-made
 * page of `@zveltio/sdk/page` (Home, About, Services, Contact, Landing), made
 * of its ready-made parts, so a new site has something to edit and publish.
 * The text is the English text of the parts. A slug the site already has is
 * left alone, so running it twice adds nothing; Home becomes the homepage
 * only when the site has none. Nothing is published: the author reads the
 * drafts and publishes what they keep.
 */
const seed: ExtensionAction = async (input, host) => {
  const { site_id } = input as { site_id: string };
  await one(host, 'page_sites', site_id, 'site');
  const hasHomepage = (await first(host, 'pages', { site_id, is_homepage: true })) !== null;

  const created: Row[] = [];
  const skipped: string[] = [];
  for (const [index, ready] of READY_PAGES.entries()) {
    const slug = ready.id;
    if (await first(host, 'pages', { site_id, slug })) {
      skipped.push(slug);
      continue;
    }
    const row = await host.collections.insert('pages', {
      site_id,
      title: READY_PAGE_MESSAGES[ready.label] ?? slug,
      slug,
      kind: 'page',
      description: READY_PAGE_MESSAGES[ready.description] ?? null,
      locale: 'en',
      blocks: instantiatePage(ready.id),
      meta: {},
      popup_config: {},
      record_filter: [],
      is_noindex: false,
      is_homepage: slug === 'home' && !hasHomepage,
      sort_order: index,
    });
    created.push({ id: row.id, slug });
  }
  return { created, skipped };
};

const PAGE = 100;

/** Every row of one of the extension's own collections. */
async function* every(host: Host, collection: string): AsyncGenerator<Row> {
  for (let page = 1; ; page++) {
    const body = await host.collections.list(collection, { page, limit: PAGE, sort: 'id', count: 'none' });
    const records = (body.records as Row[]) ?? [];
    yield* records;
    if (records.length < PAGE) return;
  }
}

/**
 * Follow a field an operator renamed. Pages name fields of other collections
 * as text (a record page's address and conditions, a data block's columns,
 * conditions and order, `{{field}}` in a template), so after a rename they show
 * nothing in its place. This writes the new name in every draft, what is
 * published, the revisions (so a restore does not bring the old name back) and
 * the layouts' sections. A field of another collection with the same name is
 * left alone. When nothing uses the old name it answers 404 and writes nothing.
 */
const renameField: ExtensionAction = async (input, host) => {
  const r = input as Rename;
  for (const [key, value] of Object.entries({ collection: r.collection, from: r.from, to: r.to })) {
    if (!NAME.test(value)) {
      throw new ActionRefusal(400, 'invalid_name', `${key} must be a name in lowercase letters, digits and "_".`);
    }
  }
  const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const count = { pages: 0, publications: 0, revisions: 0, layouts: 0 };

  for await (const row of every(host, 'pages')) {
    const { blocks, record_field, record_filter } = renameInPage(row, r);
    const patch = Object.fromEntries(
      Object.entries({ blocks, record_field, record_filter }).filter(([k, v]) => changed(row[k], v)),
    );
    if (Object.keys(patch).length === 0) continue;
    await host.collections.update('pages', String(row.id), patch);
    count.pages++;
  }
  for (const [collection, key] of [
    ['page_publications', 'publications'],
    ['page_revisions', 'revisions'],
  ] as const) {
    for await (const row of every(host, collection)) {
      const content = renameInPage((row.content ?? {}) as Row, r);
      if (!changed(row.content ?? {}, content)) continue;
      await host.collections.update(collection, String(row.id), { content });
      count[key]++;
    }
  }
  for await (const row of every(host, 'page_layouts')) {
    // A layout is drawn around every page, so its sections have no record of their own.
    const patch = Object.fromEntries(
      ['sections_before', 'sections_after']
        .map((k) => [k, renameInBlocks(row[k], r, null)] as const)
        .filter(([k, v]) => changed(row[k], v)),
    );
    if (Object.keys(patch).length === 0) continue;
    await host.collections.update('page_layouts', String(row.id), patch);
    count.layouts++;
  }
  if (Object.values(count).every((n) => n === 0)) {
    throw new ActionRefusal(404, 'field_not_used', `No page uses the field ${r.from} of ${r.collection}.`);
  }
  return count;
};

export const pagesActions: Record<string, ExtensionAction> = { publish, restoreRevision, seed, renameField };
