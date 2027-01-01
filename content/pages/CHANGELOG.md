# Changelog

## 2.20.2 (2027-01-02)

- Removes three Studio components nothing used.

## 2.20.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 2.20.0 (2027-01-01)

- feat: a page taken off the site and published again keeps its old addresses. Each publish writes them in its revision, so this works for a page published at least once with this version
- feat: a record page (one that shows a record of a collection) names the same record in the other languages, as other pages do (`alternates` of `loadPage`)
- feat: `loadAddress` (`client/`) answers what is at a path of the site: a page whose slug has `/` in it, a record page with its record, or where either moved
- feat: `useServerSanitizer` and `HTML_RULES` (`client/`): a site drawn on a server keeps the headings, links and lists of authored text in its first answer, where it had only the words
- fix: `sitemap.xml` no longer lists the bare address of a record page, which is a 404

## 2.19.2 (2027-01-01)

- fix: a link that opens in the same tab keeps only `nofollow` of its `rel`, and one that opens another keeps `noopener noreferrer`, as before. A shared section could hold a link whose `rel="opener"` let the page it opens reach back

## 2.19.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 2.19.0 (2026-12-29)

- feat: a data block may have a search box (`search_text`, the text shown in it). It searches the collection as the visitor, over every page of the list and not only the one shown; without that text there is no box, as before

## 2.18.0 (2026-12-28)

- feat: the sites, pages, publications, revisions, sections and menus are views of the current format (`zveltio.view/2`): every list is searched and paged, instead of showing the first 500 records, and says which site a page and a publication belong to; pages are narrowed to pages or pop-ups. Making and changing a site or a page is a screen of its own, and a site's form also has the menu's position and the page path
- feat: action `unpublish` (`execute` on `page_publications`) takes a page off the site, from its row under **Published**; its draft and its revisions stay. Deleting the publication through the data API does the same, as before
- **Translation of** offers pop-ups too: the current format has no condition on what a picker offers
- A section is made in the page builder, by saving a block as one; the list renames it, moves it to another site and deletes it

## 2.17.0 (2026-12-27)

- feat: a page that is published at a new address keeps the ones it had (`former_slugs` of `page_publications`), and a visitor who follows an old link is taken to it. `movedTo` answers where to; Zveltio's own site host asks it and answers 301. A page that takes an old address over is shown there instead. Needs nothing new from the operator: whoever reads the published pages follows their old addresses
- feat: a page can be the translation of another ("Translation of", `translation_of`). Each published language of a page then names the others to search engines (`hreflang`), in the page's head (`alternates` of `loadPage`) and in `sitemap.xml`, and the page the others translate is the one for every other language (`x-default`). `publish` refuses a second page of the group in the same language
- a page published before this version names its translations once it is published again
- docs: a guide (`README.md`)

## 2.16.1 (2026-12-27)

- fix: the rules of `page_sections` read an attribute's value to its closing quote, so they take only the markup the sanitizer returns. Sections saved in Studio are not affected: `saveSection` sanitizes them

## 2.16.0 (2026-12-26)

- feat: reusable sections (ADR 0078 slice d). A block of a page, with everything in it, is saved once in the new collection `page_sections` and placed on any page of the site, or before and after every page of a layout; editing the section changes every page that holds it at once, with nothing to publish again. In Studio: select a block and "Save as a reusable section"; the library's Sections tab places it
- A page holds a section by reference, the block `{ "type": "section", "content": { "section_id": "…" } }`, and `loadPage` reads the section as the visitor. `page_sections` is withheld from the default role grants, like the other collections: a site whose visitors may not read it shows its pages without their sections, so give the `public` role (or a portal's roles) read on it as on `page_layouts`
- New action `saveSection` (`execute` on `page_sections`): checks the blocks against the page model and sanitizes them, as `publish` does. A section is drawn as it was written, so the collection's validation rules refuse, on every other way in, the markup the sanitizer would strip. A section holds no other section, nests at most 4 levels deep and is at most 30000 characters
- `{{field}}` in a section is not filled from the record of the page around it: a section reads the same everywhere. A data block in it still fills its own cards
- `renameField` follows a renamed field in the sections too, and answers how many it changed (`sections`)

## 2.15.0 (2026-12-26)

- feat: after a field of a collection is renamed, "Follow a renamed field" on the Pages screen (action `renameField`) writes its new name in every draft, published page, revision and layout that uses it; until now each block had to be corrected by hand
- fix: on a record page, the cards of a data block showed the page's own record in every card instead of their own rows

## 2.14.6 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.14.5 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.14.4 (2026-12-25)

- fix: a site whose display name was left blank in Studio published pages with no name in the header and footer; the site's own name is used

## 2.14.3 (2026-12-24)

- fix: restoring a revision whose page had a layout answered 500 on a running engine: `restoreRevision` checks that the layout still exists, and the manifest did not list `page_layouts` in its `reads`

## 2.14.2 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.14.1 (2026-12-23)

- The calendar view and the page renderer no longer use the template forms svelte 5.62 deprecates: `{@const}` becomes `{const x = $derived(...)}` and `class:` folds into the `class` attribute. Nothing changes on screen. Paired with the engine's svelte 5.62 bump (zveltio#2162), whose Studio and client hold synced copies of these files
- requires engine 3.0.0-beta.111 (unchanged)

## 2.14.0 (2026-12-22)

- A block's colours can be the theme's (ADR 0077 slice f). `backgroundColor` and `textColor` in `style`, `style_tablet` and `style_desktop` take a theme colour by name (`primary`, `base-200`, any of `THEME_COLORS`), drawn as the theme has it, in light and in dark. A CSS colour of the author's own still works; the notations are the same as before
- `borderRadius` also takes one of the theme's corners by name: `selector`, `field` or `box`. `publish` refuses any other text there (`invalid_style`)
- The page draws colours and corners with `cssColor` and `cssRadius` of `@zveltio/sdk/theme`, as the editor's canvas does; the extension's own copy of the colour check is gone. A pixel corner is now held to 0 to 1000 on the page, as it was on the canvas
- Fixed: `publish`, `restoreRevision` and `seed` failed with a 500 on a running engine. They write through `host.collections`, which needs the `data:write` capability, and the manifest did not declare it. It does now, so installing asks the administrator to approve it
- requires engine 3.0.0-beta.111 (unchanged)

## 2.13.0 (2026-12-14)

- feat!: the text field `pages.layout` is gone, not deprecated: nothing read it, and `pages.layout_id` (2.11.0) names a page's layout. `publish` no longer copies it into the publication, `restoreRevision` no longer puts it back, and `seed` no longer writes it. An instance that already has the column refuses this update until its database is reset: an extension cannot drop a field yet
- requires engine 3.0.0-beta.111 (unchanged)

## 2.12.0 (2026-12-14)

- The frame reaches the page (ADR 0078 slice b). `loadPage` returns `frame` (the site's `header` and `footer` with every key filled, and the `main` / `footer` menus) and `layout` (the layout the page names, else its site's default, else the built-in one), read through the `@zveltio/sdk/page` readers every front end shares. `@zveltio/ui`'s `SiteFrame` draws them. New `loadLayout`. A layout of another site is not used, and a visitor who may not read `page_layouts` gets the built-in layout
- `publish` snapshots `layout_id` into the publication, so a visitor never reads the draft for it; `restoreRevision` puts it back while that layout still exists
- The header's call to action has a shape: `cta` is `{ "label", "url" }` and nothing else. The label has 1 to 80 characters and is not only spaces; the url has up to 2048 characters and is a path on the site (`/contact`), an `#anchor`, an http(s) address, `mailto:` or `tel:`. A new `page_sites` rule refuses any other `cta` at write
- A menu item with no label, or with neither a `slug` nor a `url`, is no longer handed to the renderer
- requires engine 3.0.0-beta.111 (unchanged)

## 2.11.0 (2026-12-14)

- The site's frame is data (ADR 0078 slice a, schema only; nothing draws it yet). `page_sites.header` and `footer` are `json` fields of closed choices, checked on every write: `arrangement` `inline` | `centered` | `stacked`, `width` `narrow` | `normal` | `wide` | `full`, `logo` and `menu` true or false; a header also takes `sticky` (true or false) and `mobile`, how it looks on a phone, one of four: `same` (as on a desktop), `compact` (logo and menu button in one slim bar), `burger` (the menu behind a button) or `hidden`. A key left out takes the front end's default; the logo, menu and call to action content come from the site and its `main` / `footer` menus
- New collection `page_layouts`: one row per layout of a site (`site_id`, `name`, `is_default`, `show_header`, `width` `inherit` | `narrow` | `normal` | `wide` | `full`, `sidebar` `none` | `left` | `right`, `sections_before` / `sections_after` as block lists). A site's default is its row with `is_default` true. Like the other collections it is withheld from the default role grants (`defaultGrants: false`)
- `pages.layout_id` references a layout (nullable, set to null when the layout is deleted). The old text `pages.layout` stays and is still written and snapshotted; a page with no `layout_id` takes its site's default layout. Existing pages need no change
- requires engine 3.0.0-beta.111 (unchanged)

## 2.10.1 (2026-12-14)

- Text was escaped twice. A write scrubbed `text` and `caption` as HTML, but a heading, a call to action, an icon box and an image or video caption draw them as text, so an author's `&` reached the visitor as `&amp;`. They are no longer scrubbed. Rows already stored with `&amp;` in those fields keep it until they are saved again with the plain character
- A record bound into a data block's item template had the same fault in `items`: a tab or accordion title and a stats value or label were HTML-escaped, then escaped again when drawn. Only a panel's `content` and a `columns` entry are escaped now
- requires engine 3.0.0-beta.111 (unchanged)

## 2.10.0 (2026-12-14)

- New action `seed` (ADR 0077 i): `{ site_id }` adds one draft page to the site for each ready-made page of `@zveltio/sdk/page` (`home`, `about`, `services`, `contact`, `landing`), built from its ready-made parts with English text. A slug the site already has is left alone, so a second run adds nothing; `home` becomes the homepage only when the site has none. Nothing is published. Studio's site list has an "Add sample pages" row action for it
- requires engine 3.0.0-beta.111 (unchanged)

## 2.9.0 (2026-12-14)

- Five new blocks (ADR 0077 h), drawn by `@zveltio/ui`'s `PageBlock` on the public page and in the editor: `tabs` and `accordion` (`items` of `{ title, content }`, content HTML; an accordion may set `open_first`), `icon_box` (`icon`, `title`, `text`, `href`, `align`, `size`, `color`), `counter` (`value`, `prefix`, `suffix`, `label`, `duration`; counts up as it scrolls into view, the final figure without script or with reduced motion) and `countdown` (`target`, an ISO date-time, `label`, `expired_text`; drawn in the reader's clock and language once the page is in the browser)
- `publish` accepts the new types (the page model in the engine part comes from `@zveltio/sdk/page`)
- A write scrubs the `content` of every `items` entry that is an object (the panels of `tabs` and `accordion`) as HTML, as it already did for the HTML strings of `columns`
- requires engine 3.0.0-beta.111 (unchanged)

## 2.8.0 (2026-12-14)

- feat!: `page_sites.primary_color` and `secondary_color` are gone, not deprecated: Zveltio has no production install to keep them for. A site is drawn with its own `theme`, else the tenant's (or the instance's) theme unchanged. `siteTheme(base, site)` no longer reads the two colours, `loadPage`'s `site` no longer carries `primary_color`, and Studio's site form no longer shows it. An instance that already has the two columns refuses this update until its database is reset: an extension cannot drop a field yet
- requires engine 3.0.0-beta.111 (unchanged)

## 2.7.0 (2026-12-14)

- A site can carry its own theme (ADR 0077 d1): `page_sites.theme`, a `json` field in the theme shape of ADR 0076 (`colors`, an optional `dark: { colors }`, `scheme`, `radius`, `font`, `density`). A site with a theme is drawn with it alone; a site without one takes the tenant's theme, else the instance's, as before. The engine adds the column when the update is applied
- `primary_color` and `secondary_color` are deprecated. They are still read, laid over the tenant's theme, but only for a site without its own theme; their removal waits for the next major version. Studio labels them so and shows the theme field below them
- The client entry exports `siteTheme(base, site)`, the theme a host draws a site with, and `ownTheme(site)`. `loadPage`'s `site` carries `theme` (the site's own, or `null`). A front end draws the result with `@zveltio/ui`'s `themeVars` / `themeStyle`, which drop any value that is not a colour, a length or a known name
- requires engine 3.0.0-beta.111 (unchanged)

## 2.6.0 (2026-12-14)

- The public renderer draws every leaf block with `@zveltio/ui`'s `PageBlock` (ADR 0077 d), the component the editor's canvas mounts, so what an author sees is what a visitor gets. `BlockRenderer` keeps the page's own parts: the twelve-column grid, per-size styling, motion, the record binding, containers and collection lists. Unknown types still show the "Unsupported block" placeholder. A front end importing the renderer now needs `@zveltio/ui` installed, beside `@zveltio/sdk`
- Visible changes, from the kit's components: buttons and boxes use the theme's radius (`rounded-box`), a hero's image has an empty `alt` (it is decorative; the title is the heading), and an icon's label is hidden from screen readers (the icon carries it as its accessible name). A hero's background and text colour and a divider's colour are drawn only in the theme notation the editor's colour picker writes (`#rgb`, `#rrggbb`, `#rrggbbaa`, `oklch(L C H)`); a hand-typed `red`, `rgb()` or `var(--brand)` there is no longer drawn on the public page, as the editor's canvas already did not draw it. A block's own background and text colour (Style) are unchanged
- `GET /vocabulary` also returns `iconPaths`, the icon set as name to SVG path, so the editor's canvas draws icons
- requires engine 3.0.0-beta.111 (unchanged)

## 2.5.0 (2026-12-14)

- `publish` checks the page's blocks against the page model (`validateBlocks` from `@zveltio/sdk/page`, ADR 0077) and refuses a page that fails with `422 invalid_blocks`, naming the first problem by JSON Pointer (`/blocks/1/type: Unknown block type "marquee".`). Nothing is published and no revision is kept. Pages stored before the model still publish: legacy block types, numeric strings and unset values are accepted
- The renderer reads the block vocabulary, the breakpoints and the style and width keys from `@zveltio/sdk/page` instead of its own copies: `client/block-types.ts` is gone and `client/responsive.ts` no longer exports `BREAKPOINTS`, `styleKey` or `spanKey`. The client entry still exports `BLOCK_TYPES`, `LEGACY_BLOCK_TYPES`, `ALL_BLOCK_TYPES` and `BlockType`, now re-exported from the SDK, so a front end importing the renderer needs `@zveltio/sdk` installed
- requires engine 3.0.0-beta.111 (unchanged; the model is bundled into the engine part)

## 2.4.1 (2026-12-10)

- A block's background and text colour take the notations a theme uses, `var(--brand)`, `oklch()`, `color-mix()`, `light-dark()` and the other colour functions, nested, as long as every call is a colour function and no character can end the declaration. The page refused them and dropped the colour while the Studio preview drew it. `url()`, `;` and unbalanced calls are still refused
- requires engine 3.0.0-beta.111 (unchanged)

## 2.4.0 (2026-11-28)

- `GET /vocabulary` is a declared route (`access: "caller"`) instead of a Hono route mounted by `register()`, so the extension no longer needs to run inline (ADR 0062 step 4). Same path, same response
- requires engine 3.0.0-beta.111 (unchanged)

## 2.3.3 (2026-11-24)

- Re-packed with no source change: the bundle freshness hash now also covers the files the engine bundle imports from outside `engine/` (`client/icons.ts`, `client/motion.ts`), so the recorded hash changes
- requires engine 3.0.0-beta.111 (unchanged)

## 2.3.2 (2026-11-19)

- A collection list that failed to load showed `HTTP 4xx` instead of the engine's message: it read the legacy `error` field, and the engine answers with a problem document whose message is `detail`. It now reads `detail`, then `error`
- requires engine 3.0.0-beta.111 (unchanged)

## 2.3.1 (2026-11-19)

- Security: the public renderer put author-typed link targets (`cta_url`, `button_url`, a button's `href`/`url`, an image's `link`) straight into `href`, and a video block's `url` into `<iframe src>`. Svelte does not filter either and the engine scrubs only the HTML fields, so `javascript:…` ran in a visitor's browser. Each now goes through `safeHref` (same-site paths, `#`, `?`, http(s), mailto, tel; anything else becomes `#`; `//host` and `/\host` refused) or `safeFrameSrc` (http(s) only, else no frame), both exported from `client/sanitize.ts`
- requires engine 3.0.0-beta.111 (unchanged)

## 2.3.0 (2026-11-13)

- The page builder is no longer extension code (ADR 0042 decision 9). Its canvas is a Studio front-end package that Studio draws for the view `pages.builder`; the extension ships that view, a form over `pages` (title, slug, `blocks` as JSON, Save, Publish), which any other front end draws, and which Studio draws when it has no canvas. Same page path, `/admin/pages/builder/:id`. Removed: `studio/pages/builder`, the builder components and their `studio/src/lib` helpers, the `content.pages.b.*` messages (now Studio's `pageBuilder.*`). The block-vocabulary and breakpoint checks against the canvas moved with it into Studio
- requires engine 3.0.0-beta.111 (unchanged); the canvas needs a Studio from the release after this one

## 2.2.0 (2026-11-13)

- `GET /sitemap.xml` and `GET /robots.txt` are declared routes (ADR 0039): the manifest's `routes` names them, public, and the engine serves them with the plain handlers `sitemap` and `robots`. Same URLs and output. The sitemap reads through `host.collections` as the `public` role (ADR 0020); when `public` may not read, the answer is the data API's refusal as a problem document, where it was an empty body with that status
- requires engine 3.0.0-beta.111

## 2.1.1 (2026-11-03)

- fix: the builder's image picker reads the engine's storage (`/api/storage`) and links a file by its `url` or `/files/<storage_path>`; it called `/ext/content/media/files`, which content/media 2.0.0 no longer serves

## 2.1.0 (2026-11-03)

- feat: `/sitemap.xml` and `/robots.txt` are back as public routes. The sitemap lists the published, indexable pages of the active sites (`?site=<slug>` names one) that the anonymous visitor may read: it reads through `ctx.internals.listRecords`, which in a public route reads as the tenant's `public` role (ADR 0020), so the operator's grants and row rules on `page_sites` and `page_publications` decide what is listed; until `public` may read them it answers the data API's refusal. Needs 3.0.0-beta.99

## 2.0.1 (2026-11-03)

- fix: the data-block filter hint said a filter on a column the collection does not have is ignored; the data API refuses it (400) and the block shows the error

## 2.0.0 (2026-11-03)

- feat!: sites, pages, publications, revisions and menus are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations, and every hand-written `/ext/content/pages/sites|pages|cms` route is gone — read and write through `/api/data/<collection>`
- feat!: the site reads `page_publications`, never the draft: the `publish` action writes a sanitized snapshot of a page and keeps a revision; `restoreRevision` puts a revision back into the draft; deleting a publication takes the page off the site
- feat!: no authorization in the extension. A site's `is_public`, `access_roles` and `public_collections`, and a page's `auth_required` and `allowed_roles`, are gone: the operator grants the `public` role (anonymous visitors, ADR 0017) or a portal's roles `read` on `page_publications`, `page_sites`, `page_menus` and on each collection a data block shows
- feat!: data blocks and record pages read their rows from the data API as the visitor (`client/query.ts`); a host loads a page with `loadPage` and the menus with `loadMenus` (`client/load.ts`)
- feat!: `/sitemap.xml` and `/robots.txt` are gone for now: a public route has no caller to read the data API as, so the sitemap cannot list only what visitors may read; it returns with an engine change that reads as the `public` role there
- feat!: a page is live while it has a publication (a page's `is_active` is gone); a site's `is_active` switches the whole site off for hosts that load through `loadPage`/`loadSite`
- feat!: dropped, with no screen using them: A/B variants and their tracking, page metrics and their tracking, SEO scores, redirects, saved templates and the block-type table (the catalogue is `client/block-types.ts`)
- requires engine 3.0.0-beta.97

## 1.1.15 (2026-10-27)

- feat(content/pages): refuse page slugs, site slugs and base paths under reserved paths (#266)

## 1.1.14 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.1.13 (2026-10-18)

- fix(pages): pass the acting principal to getColumnAccess, not its id (#229)

## 1.1.12 (2026-10-14)

- feat(pages): not_contains, starts_with and ends_with in the page-builder filter (#209)
- fix(pages): name the columns a data block and a record page read, never * (1.1.12) (#219)

## 1.1.11 (2026-10-07)

- fix(pages): read the registry, the catalog and the role through the engine (1.1.11) (#197)

## 1.1.10 (2026-09-30)

- fix(export,pages): a hidden column is no longer a filter, sort or search key (#158)

## 1.1.9 (2026-09-25)

- fix(content/pages): a failed role lookup read the viewer as "public" (#142)

## 1.1.8 (2026-09-24)

- fix: type the ctx.internals call sites that had been reaching through `any` (#140)
- fix(content/pages): a failed row-rule lookup rendered every row it hides (#141)

## 1.1.7 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.1.6 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.1.5 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.1.4 (2026-09-10)

- fix(content/pages): the editor gate says which admin it means, and is now tested
- fix(pages): pass the acting user so a god is not masked in portals (#101)

## 1.1.3 (2026-09-05)

- fix(content/pages): the sitemap interpolated record data into XML

## 1.1.2 (2026-09-05)

- fix(content/pages): both public write routes accepted anything

## 1.1.1 (2026-09-05)

- fix(content/pages): record data reached an href unescaped

## 1.1.0 (2026-09-05)

- fix(content/pages): an unresolved tenant became the root tenant

## 1.0.9 (2026-09-05)

- fix(content/pages): the client sanitizer let unclosed tags through on SSR

## 1.0.8 (2026-09-05)

- fix(content/pages): two authorisation defects on the read paths

## 1.0.7 (2026-09-05)

- Merge pull request #79 from zveltio-devs/feat/ext-i18n-on-wire
- fix(pdf-viewer): două prop-uri inventate, și descrierea corectată
- fix(auth): SAML SSO could not complete a login in either flow

## 1.0.6 (2026-09-03)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(jsonb): 45 de scrieri pe coloane jsonb stocau text JSON, nu valoarea

## 1.0.5 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.4 (2026-08-25)

- feat(sdui): pages + traceability master data (nested routes)
- feat(pages): ship Tier-3 block builder at /admin/pages/builder/:id
- fix: `return` dintr-o tranzacție COMITE — patru locuri unde greșisem

## 1.0.3 (2026-08-19)

- fix(pages): declare tenant_id on the tables, not only inside the RLS loop

## 1.0.2 (2026-08-19)

- fix(pages): every company but the first opened the builder to an empty library

## 1.0.1 (2026-08-18)

- feat(pages): popups, motion, icons — and JSON that was stored as text
- feat(pages): a page can be the page OF one record
- feat(pages): a record page decides which rows have an address
- fix(pages): scope every site and page query, and hold it with a test
- fix(pages): a block created through the API had no id, so half its features were unreachable
- fix(pages): the canvas showed a grey box where the visitor sees a button

## 1.0.0 (2026-08-16)

- feat(pages)!: portals and page-builder become one extension
