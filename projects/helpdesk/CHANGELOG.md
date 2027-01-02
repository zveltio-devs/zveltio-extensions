# Changelog

## 2.6.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 2.6.0 (2027-01-01)

- feat: a ticket names its customer from Partners and products, whose e-mail and contact are who asks when nobody else is named. Now needs **Partners and products**

## 2.5.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 2.5.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 2.5.0 (2026-12-25)

- feat: escalation rules run by themselves, every ten minutes; they ran only from the button or for a scheduler with an API key. The button stays. Needs the `data:system` capability, which an administrator approves
- fix: a rule reaches a new ticket behind more than 500 it has already fired for; it read one page and never got past it. A run escalates at most 200 tickets, the rest go in the next

## 2.4.0 (2026-12-25)

- feat: a ticket says by when it must be answered (`response_due_at`), from its category's hours to answer. The category asked for them and nothing used them

## 2.3.3 (2026-12-25)

- feat: long inputs are typed in a text area: `open.description`, `reply.content`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 2.3.2 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.3.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.3.0

- feat: a ticket opens on its own page, with its messages, escalations and rating. Studio could answer a ticket and never showed the conversation
- feat: categories, canned responses and escalation rules are kept in Studio, and `escalate` runs from a button; they could be written only through the API
- feat: `reply` takes a canned response, and records the requester's own answer (`from_requester`), which brings back a ticket that waited for them or was resolved
- feat: `awaitCustomer`, `reopen` and `rate`; `merge` and `close` have their buttons
- feat: an escalation records whom its rule asks to tell (`notify_email`), so a flow on `ticket_escalations` can send the mail; the rule's address was read by nothing
- fix: an escalation rule for a category fired for every category, unless its condition was `no_response`, and one for `sla_breach` ignored its priority too

## 2.2.3 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.2.2 (2026-12-24)

- fix: a ticket opened in a category takes the category's default priority when none is given; it was always medium

## 2.2.1 (2026-12-24)

- fix: a new ticket picks its category from the list instead of asking for its id

## 2.2.0 (2026-11-28)

- feat: the list filter by status again: quick filters above the rows (`facets`, DR-45), one button per status
- requires engine 3.0.0-beta.133

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: the tickets status filter is gone (search stays)
- requires engine 3.0.0-beta.111

## 2.0.0 (2026-10-30)

- feat!: tickets, messages, categories, canned responses, CSAT, escalation rules and the escalation log are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/projects/helpdesk/*` routes are gone — plain reads and edits go through `/api/data/<collection>`; a ticket's life is the actions `open`, `reply`, `resolve`, `close`, `merge` and `escalate` (`POST /ext/projects/helpdesk/actions/<name>`)
- feat!: `/stats` and the categories' open-ticket count are gone
- fix: an escalation rule fires once per ticket (the old `ON CONFLICT DO NOTHING` had no key to conflict on, so every run escalated again); a merged ticket refuses a reply
- requires engine 3.0.0-beta.92

## 1.0.8 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.7 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.6 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.5 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.4 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.3 (2026-08-25)

- feat(helpdesk): ship Studio page as SDUI schema
- fix(helpdesk): fuziunea de tichete nu mai poate pierde conversația

## 1.0.2 (2026-08-21)

- fix: four defects a second reviewer found — payroll, helpdesk, inventory, graphql (#40)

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
- fix(tenancy): 60 unique keys the second company on an instance collided with
- test(review): every extension pressed on a virgin database; nothing unverified left

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
