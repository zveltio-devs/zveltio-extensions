# Changelog

## 5.5.5 (2027-01-01)

- fix: the subject of the filing reminder reads well for one invoice too
- chore: leaves out texts no screen shows any more

## 5.5.4 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 5.5.3 (2026-12-28)

- fix: a company with more than 500 messages at ANAF in the period asked for gets them. ANAF's plain list answers such a period with an error, so neither its messages nor its supplier invoices came in; the list is now read page by page, up to 4000 messages at a time

## 5.5.2 (2026-12-28)

- fix: an invoice with an amount to pay and no due date is refused before the XML is written, with the reason; ANAF refused it after the upload (BR-CO-25)
- fix: one invoice is no longer taken back twice. A storno is refused when a credit note already corrects the invoice, and a credit note when a storno already reversed it
- fix: a line of a credit note is filed with the unit of the invoice's line of the same name, not always in pieces

## 5.5.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 5.5.0 (2026-12-27)

- feat: an invoice not filed yet shows the last day it can reach ANAF in time, five working days after its date, and whether that is soon or past. The new tab "To send" lists them. An invoice or a credit note issued in invoicing is drafted there by itself every hour, so one nobody thought of is seen too
- feat: with an address in "Warn at this e-mail address", a message each working morning lists the invoices close to their deadline or past it. The administrator approves the new capability `mail:send` at update
- feat: "Send invoices to ANAF by itself", off until someone turns it on, sends an issued invoice the chosen number of days after its date, 0 to 5. Only with ANAF's real system as the target. One with something missing, one ANAF refused and a draft typed by hand wait for a person, and what holds an invoice back is written on it
- feat: "Do not file from here" is for an invoice filed in another way; it gets no warning and is never sent
- only invoices dated from "Follow invoices issued from" on are followed. It is filled with the day of the first run, and can be changed

## 5.4.0 (2026-12-27)

- feat: an invoice to a private person can be filed. "Type of buyer" says whether the buyer is a firm or a person; for a person who gives no tax code the XML carries the thirteen zeros the law asks for, and it is sent to ANAF's own service for private persons
- feat: an issued credit note of invoicing is drafted as an e-Factura from Studio by its number (`fromCreditNote`), whole or partial, once
- fix: a reversal names the invoice it corrects, by number and date (`corrects_number`, `corrects_date`), which ANAF's guide requires; it named none
- fix: a Romanian buyer whose tax code is written without "RO" is not filed as registered for VAT
- fix: an invoice to a firm without a tax code is refused before the XML is written; ANAF refused it after the upload
- fix: ANAF is told when the buyer is outside Romania
- an XML generated before this version is generated again before it is sent

## 5.3.0 (2026-12-27)

- feat: an invoice a supplier sent arrives whole. Its archive is fetched from ANAF by itself, every hour and whenever the messages are read by hand, for what records supplier invoices
- fix: ANAF's explanation of a download it cannot give was kept as if it were the archive
- fix: with more than 50 invoices waiting for ANAF's verdict, an hourly run made too many requests and never reached the messages. It asks about 20 at a time, the one asked about longest ago first

## 5.2.0 (2026-12-27)

- feat: ANAF's answers arrive by themselves. Every hour, once connected, the invoices sent and not yet judged are asked about, so one that ANAF refused shows it the same day, and new messages (invoices from suppliers, errors) are listed. Sending an invoice stays a person's step
- a connection that has expired says so on the ANAF connection page

## 5.1.0 (2026-12-27)

- feat: an e-Factura has a VAT regime (`vat_regime`) and its legal basis (`vat_exemption_reason`): standard, VAT on collection, reverse charge, exempt, not taxable, or a seller not registered for VAT. A supply without VAT was filed as zero-rated, with a VAT number for a firm that has none
- feat: an issued invoice under any of these, with a discount, or in another currency is drafted from invoicing; all three were refused. A discount is taken into the unit price, and an invoice in another currency states its VAT in lei as well (`exchange_rate`)
- feat: the ANAF connection page keeps the firm's own VAT regime and legal basis, used for invoices entered by hand that name none
- what the VAT regime or the currency still needs is said before the XML is written
- fix: the seller's IBAN is filed as the account to pay into; it stood where the standard ignores it
- fix: a foreign buyer's VAT number no longer gets "RO" in front, and a unit price keeps up to six decimals
- fix: a county is taken by its code alone ("CJ") as well as by its name
- an XML generated before this version is generated again before it is sent
- not yet: an exempt supply to a buyer outside Romania (export, intra-Community)

## 5.0.1 (2026-12-27)

- fix: the lines of an e-Factura go to ANAF, and are drafted from an invoice, in their order; they were read last to first

## 5.0.0 (2026-12-25)

- feat: an e-Factura has a page: its parties, its lines, its sums, ANAF's answer in full and its storno; the list had no way to read a line or why ANAF refused
- feat: a draft, or an invoice ANAF refused, is corrected in a form with a table of lines; the lines could only be changed as raw JSON, with the sums computed by hand
- feat!: the lines are records of `efactura_lines`; `efactura_invoices.lines` is no longer read or written, and the sums (`subtotal`, `vat_total`, `total`) are written only by the actions. `computeTotals` computes them again, and `generateXml` does it before writing the XML
- feat: the e-Factura of an issued invoice is drafted from Studio by the invoice's number (`fromInvoice` takes `number` or `invoice_id`)
- feat: the seller is saved once on the ANAF connection page, which the invoice list now opens and which has a save button of its own, and used for every invoice entered by hand that names none
- fix: the button that generates the XML and the one that downloads it had the same name

## 4.0.9 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 4.0.8 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 4.0.7 (2026-12-24)

- fix: an invoice entered by hand can be accepted by ANAF. The form did not ask for the city and county of the seller and the buyer, which ANAF requires, so every such invoice was refused after the upload. `createInvoice` takes `seller_city`, `seller_county`, `buyer_city`, `buyer_county` and `buyer_country`; both addresses and cities and the seller's county are required
- fix: `generateXml` names what is missing or wrong in the addresses (422 `address_incomplete`), before anything is sent
- fix: Studio offers to edit an invoice, and to generate the XML of a rejected one again. A rejected invoice could not be corrected there
- fix: an invoice's XML and PDF, ANAF's archive and a message's archive can be downloaded. The extension did not declare the `files` capability, so every download was refused with 403 `capability_required`. The administrator approves the new capability at update

## 4.0.6 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 4.0.5 (2026-12-21)

- Tests only: the test loads a signed copy of the extension as a worker (`workerFixtures.loadDir`), as engine ADR 0062 step 6c deletes in-process loading and `_setInlineForTests`. No runtime change.

## 4.0.4 (2026-12-20)

- Tests only: the test calls `finalizeExtensionLoad` without the retired extension-roles set, as engine ADR 0062 step 6b drops that parameter. No runtime change.

## 4.0.3 (2026-11-30)

- Tests only: `engine/jobs.test.ts` runs the packed `jobs.js` through the engine's Bun job runner (ADR 0062 d6: Deno removed). No runtime change.

## 4.0.2 (2026-11-28)

- test: the OAuth test loads the extension in process under the engine's test-only override, as engine ADR 0062 d1 makes every extension off the engine's inline list a worker; no runtime change

## 4.0.1 (2026-11-21)

- test: the OAuth test accepts the engine's `enc:v2` field envelope (ADR 0059) as well as `enc:v1` for `oauth_state`; no runtime change

## 4.0.0 (2026-11-20)

- feat!: the binary download routes are gone: `GET /invoices/:id/pdf`, `GET /invoices/:id/archive` and `GET /messages/:id/archive` answer 404. The documents are the actions `download` (`{ id, document: "xml" | "pdf" | "archive" }`) and `messageArchive` (`{ id }`), which store the document as the caller's own file, named by the request's `$files.write`, and answer `{ file }` (ADR 0052); a document not stored yet is refused 404 `not_stored`. `GET /oauth/callback` is the only route left
- feat: a draft is entered with the action `createInvoice`: the header and the lines a person types (description, quantity, unit, unit price, VAT rate); each line's VAT and total and the invoice's sums are computed, not typed. A draft is no longer edited in place: delete it and enter it again, or generate the XML from it as it is
- feat: the e-Factura page is a view/2 page (`studio/schemas/efactura.json`): tabs **Invoices** (generate XML, XML, send, check status, render PDF, PDF, ANAF archive, storno, delete a draft through the new action `deleteDraft`, which refuses 409 any other status) and **Messages** (sync from ANAF, fetch archive, ANAF archive); **New invoice** is a view/2 action form (`studio/schemas/invoice-new.json`). The status filter of the 3.x list is gone; the list searches and sorts
- requires engine 3.0.0-beta.130, as before

## 3.0.0 (2026-11-20)

- feat!: "Connect to ANAF" is the action `startSignIn`, which answers `{ "redirect": <ANAF authorize URL> }` (ADR 0061 d1); `GET /oauth/start` and its `zv_efactura_oauth` cookie are gone. A view/2 front end follows the redirect; a link to `/oauth/start` answers 404
- feat!: ANAF's callback (`GET /oauth/callback`, same URL to register with ANAF) no longer spends the state or queues `connect`: it forwards `code` and `state` to the Studio page **ANAF connection** (`/admin/compliance/ro/efactura/connection`), where **Finish connecting** runs the action `finishSignIn`. The job `connect` is no longer queued from a public route (`fromPublicRoutes` dropped)
- fix: the state is bound to the person who started the sign-in, not to a browser: `startSignIn` keeps the caller the engine stamped (`updated_by`) in `oauth_started_by`, and `finishSignIn` spends the state only when the engine stamps the same caller on the spending write. A callback someone else started (login CSRF), or someone else's ANAF answer to a sign-in you started, connects nothing. Single use, ten minutes, the firm's own row, as before
- fix: `oauth_state`, `oauth_state_expires_at` and the new `oauth_started_by` are written only by this extension's actions (`writtenBy`); before, anyone allowed to edit the settings could set a state through the data API
- feat: the connection settings are a view/2 page (`studio/schemas/connection.json`): the singleton settings form with **Connect to ANAF**, **Finish connecting** (shown while a sign-in is open) and **Test connection**; the tab left the view/1 page
- requires engine 3.0.0-beta.130 (the `redirect` action result, ADR 0061)

## 2.1.1 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 2.1.0 (2026-11-13)

- The ANAF OAuth callback (`GET /oauth/callback`) is a declared route (ADR 0039): the manifest's `routes` names it, public, and the engine serves it with the plain handler `oauthCallback`. Same URL, state and cookie checks, and answers. The settings are read in the request's tenant transaction, so another tenant's state is not found (same 400 as before). `/oauth/start` and the downloads stay the caller's routes
- requires engine 3.0.0-beta.111

## 2.0.0 (2026-11-06)

- feat!: invoices, their files (XML, ANAF's PDF, ANAF's signed answer archive), ANAF's messages and the connection are the collections `efactura_invoices`, `efactura_files`, `efactura_messages` and `efactura_settings`, declared in `schema/collections/` and created and owned by the engine; no SQL migrations
- feat!: every call to ANAF is a job in the engine's Deno runner (ADR 0022): `connect`, `submit`, `checkStatus`, `renderPdf`, `syncMessages`, `downloadMessage`, each reaching only the ANAF hosts its manifest `egress` names (`logincert.anaf.ro`, `api.anaf.ro`, `webservicesp.anaf.ro`), and only once an administrator approves them (`POST /api/marketplace/compliance/ro/efactura/approve-capabilities`)
- feat!: the ANAF client secret and the token pair are `secret` fields (ADR 0024): written through the data API, read back only by this extension; nobody reads them through the product, god included
- feat!: the hand-written `/ext/compliance/ro/efactura` CRUD, settings and ANAF proxy routes are gone — read and write through `/api/data/<collection>`; building the XML, submitting, checking the state, rendering the PDF, storno, drafting from a `finance/invoicing` invoice, testing the connection and fetching messages are the actions `generateXml`, `submit`, `checkStatus`, `renderPdf`, `storno`, `fromInvoice`, `verify`, `syncMessages`, `downloadMessage`
- feat!: the `efactura` resource and the `efactura:submit` / `efactura:settings` checks are gone; who may do what is the engine's rules on the collections
- feat: the ANAF sign-in works end to end: `GET /oauth/start` sends the browser to ANAF with a single-use state, and ANAF's redirect lands on the public `GET /oauth/callback` (register `https://YOUR-DOMAIN/ext/compliance/ro/efactura/oauth/callback` with ANAF); an expiring token is refreshed by the job that needs it
- feat: ANAF's message list is kept as rows, each message's archive downloadable; an accepted or rejected invoice keeps ANAF's signed answer
- feat: `fromInvoice` drafts the e-Factura of an issued `finance/invoicing` invoice (an optional dependency, 2.3.0 or later), once per invoice; invoicing 2.x emits no `invoice.created`, so the 1.x automatic draft had stopped happening
- feat: a `nok` (rejected) invoice is corrected and generated again; `submit` refuses an invoice edited since its XML was generated
- fix: `fromInvoice` refuses a proforma or delivery note, a special VAT regime, a discount and a non-RON invoice, which the UBL generator cannot express yet, instead of filing them wrong
- fix: a sign-in finishes only in the browser that started it (an HttpOnly cookie holds its state), so a callback link someone else started connects nothing
- fix: a submission is never retried, and a lost ANAF answer leaves the invoice `submitting` instead of guessing — a second filing of the same invoice is corrected only by storno
- gone: the status log (the collection's revisions record each change and who made it), the daily statistics, the qualified-certificate path and password (no ANAF call used them), the unused buyer CUI type, payment method, payment reference and reverse-charge columns, the `compliance/ro/efactura.submissions.lookup` and `generateXml` services, and `/batch-submit`, which only ever answered 501
- the 1.x `zv_efactura_*` tables are not adopted; a 1.x installation keeps them untouched
- requires engine 3.0.0-beta.103 (a Deno runner, see the engine's ADR 0022)

## 1.1.1 (2026-10-21)

- fix(extensions): read and write the own tenant's config row, not the caller's read reach (#249)

## 1.1.0 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

## 1.0.8 (2026-09-12)

- fix(efactura): gate the ANAF connection on a tenant admin, not the bare admin form (#104)

## 1.0.7 (2026-09-12)

- Merge pull request #79 from zveltio-devs/feat/ext-i18n-on-wire
- fix(pdf-viewer): două prop-uri inventate, și descrierea corectată
- fix(efactura): escape the currency code and unwrap string invoice lines (#103)

## 1.0.6 (2026-09-03)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(jsonb): 45 de scrieri pe coloane jsonb stocau text JSON, nu valoarea

## 1.0.5 (2026-08-26)

- fix(efactura): depunerea nu mai poate fi trimisă de două ori — și nu mai pica pe răspuns

## 1.0.4 (2026-08-25)

- feat(sms,efactura): ship Studio pages as SDUI schemas
- fix(efactura): depunerea la ANAF și stornarea

## 1.0.3 (2026-08-19)

- fix(extensions): the last 29 failures that rendered as successes — and one they hid

## 1.0.2 (2026-08-19)

- fix(studio pages): seven dialogs that trapped no focus and ignored Escape

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: add studio.pages to manifests + remove invalid peerDeps
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(efactura): stop reporting submissions that never happened, and emit valid UBL
- fix(invoicing,efactura): declare the migrations, or a fresh install gets none
- feat(efactura): a real ANAF client, on the endpoints from their specification
- fix(tenancy): 60 unique keys the second company on an instance collided with
- feat(quality): remove the score, keep the thresholds anyone can defend
- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
