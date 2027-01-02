# Pages (`content/pages`)

A public website, or the pages of a signed-in portal, made of blocks in Studio.
An author edits a draft; nothing changes for visitors until **Publish**.

## The first site

1. **Pages → All sites → New site.** Give it a name and a slug, and switch it on
   (**Active**). An inactive site is shown to nobody.
2. On the site's row, press **Add sample pages**: Home, About, Services, Contact
   and Landing, as drafts.
3. **Pages** tab: open a page in the builder, change it, save it, then publish it.
   Its address, language, kind and search texts are under **Settings** on its row.
4. Let visitors read it. The collections are closed by default, so until you
   grant it a visitor sees the sign-in page. In **Permissions**, give the role
   `public` the right `read` on `page_sites`, `page_publications`,
   `page_menus`, `page_layouts` and `page_sections`. For a portal, give it to the
   members' role instead. Never give `public` anything on `pages` or
   `page_revisions`: those are the drafts.

The page marked **Homepage** answers at `/`, every other one at `/<slug>`. The
menus `main` and `footer` are in the **Menus** tab.

## Changing a page's address

Change the slug and publish again. The page remembers the addresses it had, and
a visitor who follows an old link gets a permanent redirect (301) to the new one.

- Going back to an old address works, and makes no loop.
- If another page takes the old address, that page is shown there.
- A page taken off the site (**Unpublish**) answers at none of its addresses. Publish it
  again and the old ones lead to it again.
- Links written inside your own pages and menus are not changed. They keep
  working through the redirect, but it is better to correct them.

## A page in more than one language

Make a page for each language, on the same site, each with its own slug and
**Language** (`ro`, `en`, `pt-BR`). In every one but the main language's, choose
the main page under **Translation of**. Then publish them all.

Each of them then tells search engines where the others are (`hreflang`), in the
page and in the sitemap, so a person searching in English is shown the English
page. A visitor whose language you do not have is sent to the main page. A page
hidden from search engines is left out.

A page that shows a record of a collection (a record page) is at
`/<slug>/<record>`, for example `/product/chair`. Its translation is another
record page of the same collection, paired the same way; each then names the
other at the same record. A record the other page's conditions leave out is not
named there.

## Search engines

- `/ext/content/pages/sitemap.xml` lists the published pages of the active sites;
  `?site=<slug>` names one site. Give this address to Google Search Console.
  Record pages are not in it: search engines find them by the links to them.
- **Hide from search engines** on a page keeps it out of the sitemap and marks it `noindex`.
- **Meta title** and **Meta description** on a page are what search results show.

## When something was changed by mistake

Every publish keeps a revision (**Revisions** tab). **Restore** puts it back into
the draft; publish to show it.

After an administrator renames a field of a collection, run **Follow a renamed
field**, so the pages that show that field keep showing it.

## For developers

- `loadAddress(fetch, path, { site })` (`client/`) answers what is at a path of the
  site: `{ page }`, `{ moved }` (the path to answer a 301 with) or `null` for a 404.
  A page's slug may hold `/`, so give it the whole path. `loadPage`, `movedTo`,
  `loadSite` and `loadMenus` are the parts. All read the data API as the visitor.
- A site drawn on a server gives `safeHtml` a sanitizer once, in a module only the
  server loads (SvelteKit: `hooks.server.ts`). Without it the first answer has the
  words of a rich text and no headings or links:
  `useServerSanitizer((html) => sanitizeHtml(html, HTML_RULES))`, with the library
  `sanitize-html`.
- Actions: `publish`, `unpublish`, `restoreRevision`, `seed`, `saveSection`, `renameField`, at
  `POST /ext/content/pages/actions/<name>`. Who may run each is the engine's
  rules on the collections.
- Sections, layouts and themes: `docs/engine/sdk.md` in the `zveltio` repository.
