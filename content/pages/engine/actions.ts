import { ActionRefusal, type ExtensionAction, isReservedPath } from '@zveltio/sdk/extension';
import { type BlockIssue, READY_PAGE_MESSAGES, READY_PAGES, instantiatePage, validateBlocks, validateSection } from '@zveltio/sdk/page';
import { ADDRESS, formerAddresses, groupedAddresses, languageTag } from '../client/addresses.js';
import { NAME, type Rename, renameInBlocks, renameInPage } from './rename-field.js';
import { normalizeBlocks, sanitizeBlocksForWrite } from './sanitize.js';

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

/** Refuses blocks that do not follow the page model, naming the first problem. */
function requireSound(issues: BlockIssue[], whose: string): void {
  const [first] = issues;
  if (!first) return;
  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
  throw new ActionRefusal(
    422,
    'invalid_blocks',
    `The ${whose}'s blocks do not follow the page model: ${first.pointer}: ${first.detail}${more}`,
  );
}

/**
 * The page a page and its translations meet on: the one it translates, or
 * itself. Two published pages of one group in one language would each claim to
 * be that language's page, so the second is refused.
 */
async function translationGroup(host: Host, page: Row): Promise<string> {
  const id = String(page.id);
  const main = page.translation_of ? await host.collections.read('pages', String(page.translation_of)) : null;
  if (main && main.site_id !== page.site_id) {
    throw new ActionRefusal(400, 'translation_other_site', 'A page can only be the translation of a page of the same site.');
  }
  const group = String(main ? (main.translation_of ?? main.id) : id);
  const language = languageTag(page.locale);
  const others = await host.collections.list('page_publications', {
    filter: { translation_group: group, site_id: page.site_id },
    limit: 100,
    count: 'none',
  });
  const taken = ((others.records as Row[]) ?? []).find(
    (o) => o.page_id !== id && language !== null && languageTag((o.content as Row | null)?.locale) === language,
  );
  if (taken) {
    throw new ActionRefusal(409, 'language_taken', `"${taken.title}" is already this page in the language ${language}. Give one of them another language.`);
  }
  return group;
}

/** The addresses a page had on `site_id`, oldest first, `at` being where it was last. */
function addressesLeft(at: Row | null | undefined, site_id: unknown, now: string): string | null {
  // An address of another site is not this site's to answer.
  if (!at || at.site_id !== site_id) return null;
  return groupedAddresses([...formerAddresses(at.former_slugs), String(at.slug)].filter((s) => s !== now));
}

/**
 * Where a page that is not published now was published last, from its latest
 * revision. Someone who may publish but not read the revisions publishes the
 * page without its old addresses.
 */
async function lastAddress(host: Host, page_id: string): Promise<Row | null> {
  try {
    const list = await host.collections.list('page_revisions', { filter: { page_id }, limit: 1, sort: 'created_at', order: 'desc', count: 'none' });
    const [latest] = (list.records as Row[]) ?? [];
    return ((latest?.content as Row | null)?.address as Row | undefined) ?? null;
  } catch (err) {
    if ((err as { status?: unknown }).status === 403) return null;
    throw err;
  }
}

/**
 * Publish a page: what the public reads is `page_publications`, a snapshot
 * made here, never the draft in `pages`. The blocks are checked against the
 * page model (`validateBlocks`, `@zveltio/sdk/page`, ADR 0077) and a page that
 * fails is refused with 422 naming the first problem, so a block the renderer
 * cannot draw never reaches the public. They are then sanitized on the way in,
 * because they reach `{@html}`. Each publish also keeps a revision, which
 * `restoreRevision` puts back into the draft.
 *
 * A page published at another address than before keeps the old one in
 * `former_slugs`, so a visitor who follows an old link is taken to the page
 * (`movedTo`, `client/load.ts`). The revision keeps them too, so a page taken
 * off the site and published again still has them. A translation is grouped with the page it
 * translates, so each language's page can name the others to a search engine.
 */
const publish: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const page = await one(host, 'pages', id, 'page');
  const slug = String(page.slug);
  if (!ADDRESS.test(slug) || isReservedPath(slug)) {
    throw new ActionRefusal(
      400,
      'reserved_slug',
      'The slug must be lowercase letters, digits, "-" and "/", and not start with a path the engine reserves (api, ext, admin, app, auth, …).',
    );
  }
  const blocks = page.blocks ?? [];
  requireSound(validateBlocks(blocks, '/blocks'), 'page');
  const parent = page.parent_id ? await host.collections.read('pages', String(page.parent_id)) : null;

  const group = await translationGroup(host, page);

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
    translation_group: group,
    content,
    published_at: new Date().toISOString(),
  };

  const existing = await first(host, 'page_publications', { page_id: id });
  const former_slugs = addressesLeft(existing ?? (await lastAddress(host, id)), page.site_id, slug);
  const publication = existing
    ? await host.collections.update('page_publications', String(existing.id), { ...snapshot, former_slugs })
    : await host.collections.insert('page_publications', { page_id: id, ...snapshot, former_slugs });
  await host.collections.insert('page_revisions', { page_id: id, content: { ...content, address: { site_id: page.site_id, slug, former_slugs } } });
  return publication;
};

/**
 * The size of a section's blocks as JSON. Its validation rules are evaluated on
 * every write within the engine's 50 ms; this takes about a fifth of it, and is
 * far above a section made by hand.
 */
const SECTION_MAX_LENGTH = 30_000;

/**
 * Save a reusable section (ADR 0078 d): a new one of `site_id`, or the one `id`
 * names. A page holds it by reference and reads it live, so this write is what
 * a visitor sees next: the blocks are checked and sanitized here, as `publish`
 * does for a page. The collection's own rules refuse the same content written
 * any other way (`section-rules.ts`).
 */
const saveSection: ExtensionAction = async (input, host) => {
  const { id, site_id, name, blocks } = input as { id?: string; site_id?: string; name: string; blocks: unknown[] };
  if (!id && !site_id) {
    throw new ActionRefusal(400, 'site_required', 'A new section names the site it belongs to (site_id).');
  }
  if (!name.trim()) throw new ActionRefusal(400, 'name_required', 'A section needs a name.');
  requireSound(validateSection(blocks, '/blocks'), 'section');
  if (JSON.stringify(blocks).length > SECTION_MAX_LENGTH) {
    throw new ActionRefusal(422, 'section_too_large', `A section holds at most ${SECTION_MAX_LENGTH} characters.`);
  }
  const row = { name: name.trim(), blocks: normalizeBlocks(sanitizeBlocksForWrite(blocks)) };
  if (!id) return host.collections.insert('page_sections', { site_id, ...row });
  await one(host, 'page_sections', id, 'section');
  return host.collections.update('page_sections', id, row);
};

/** Takes a published page off the site; its draft and its revisions stay, and with them its old addresses. */
const unpublish: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await one(host, 'page_publications', id, 'publication');
  await host.collections.delete('page_publications', id);
  return { unpublished: id };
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
 * published, the revisions (so a restore does not bring the old name back),
 * the layouts' sections and the reusable sections. A field of another collection with the same name is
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
  const count = { pages: 0, publications: 0, revisions: 0, layouts: 0, sections: 0 };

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
  for await (const row of every(host, 'page_sections')) {
    // Nor has a section: it reads the same on every page that holds it.
    const blocks = renameInBlocks(row.blocks, r, null);
    if (!changed(row.blocks, blocks)) continue;
    await host.collections.update('page_sections', String(row.id), { blocks });
    count.sections++;
  }
  if (Object.values(count).every((n) => n === 0)) {
    throw new ActionRefusal(404, 'field_not_used', `No page uses the field ${r.from} of ${r.collection}.`);
  }
  return count;
};

export const pagesActions: Record<string, ExtensionAction> = { publish, unpublish, restoreRevision, seed, renameField, saveSection };
