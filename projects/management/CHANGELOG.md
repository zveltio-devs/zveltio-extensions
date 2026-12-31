# Changelog

## 3.0.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.0 (2026-12-27)

- feat!: a project's client is a partner picked from the new extension Partners and products (`masterdata`), which Projects now requires; before, `client_id` and `client_type` were texts nothing checked, and no screen showed them. The list and the project's page show the client
- there is no upgrade from 2.x: remove the extension with its data and install it again

## 2.2.2 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.2.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.2.0 (2026-12-25)

- feat: a project has its own page: tasks, milestones, members, its own fields and files, each added, changed and deleted there; a task's page adds subtasks, comments, dependencies, field values and files. Until now only projects and tasks had a form, and a project could not be changed after it was created
- feat: projects and tasks can be edited, filtered by status and searched
- feat: every field, status, priority and role is named in the user's language, in forms, lists and filters (the collections carry their labels)
- chore: the view of the Projects page is `zveltio.view/2`; messages nothing used are gone

## 2.1.2 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.1.1 (2026-12-24)

- fix: the kanban's project list names its Name column in the user's language

## 2.1.0 (2026-11-12)

- feat: the Kanban page is a `zveltio.view/2` view (ADR 0042): projects on the left, the selected project's tasks in one column per status; dragging a card patches its status through the data API as the signed-in user. The extension ships no Svelte code
- the per-column "add task" box is gone: create tasks on the Projects page
- requires engine 3.0.0-beta.112 (Studio draws `board`)

## 2.0.0 (2026-10-29)

- feat!: the data lives in ten declared collections (`schema/collections/`), created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/projects/management/*` routes are gone — read and write projects, milestones, tasks, comments and the rest through `/api/data/<collection>`
- feat: the Projects page and the kanban board use the data API; the board is translated
- feat: a member, a dependency, a custom field name and a custom value are each unique per project or task again (composite `indexes`), and `schema/` is under the manifest integrity hash
- requires engine 3.0.0-beta.92

## 1.0.7 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.6 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.5 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.4 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.3 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.2 (2026-08-25)

- feat(projects,billing): ship Studio pages as SDUI
- feat: Tier-3 GraphQL playground, edge IDE, kanban, spatial explore
- fix: decontarea, locala implicită, proprietarul proiectului, trecerea de zonă

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(alpha.68): studio/pages for all extensions + studio.pages in manifests
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- test(review): every extension pressed on a virgin database; nothing unverified left

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
