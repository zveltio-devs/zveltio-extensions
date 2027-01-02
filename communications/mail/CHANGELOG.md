# Changelog

## 5.1.3 (2027-01-02)

- fix: a long subject, a long list of recipients or a long file name is sent over several header lines. It went out as one line, which over 998 characters the mail standard forbids and a server may refuse
- fix: a forwarded message names the attachments it does not carry, because they were not downloaded; they were left out without a word

## 5.1.2 (2027-01-01)

- chore: a needless conversion removed. The note of 5.1.1 about the size of a forwarded attachment was wrong and is taken out: it was a number before too

## 5.1.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 5.1.0 (2027-01-01)

- feat: images from the internet in a message can be shown: of that message, or from then on of everybody it came from ("Always show from this sender"). They stay blocked until asked, because they tell the sender the message was opened. A contact's new "Always show images" takes the choice back
- feat: To, Cc and Bcc offer the contacts while you type
- feat: a draft's identities are those of its own account, and selected messages are moved to a folder of the account being read; both lists mixed every account's
- Needs the engine after 3.0.0-beta.158

## 5.0.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 5.0.1 (2026-12-27)

- fix: a new message, when no account is the default, is written from the account added first; it took the one added last

## 5.0.0 (2026-12-26)

- **Breaking:** a member reads only the messages, folders and attachments of the mailboxes they added; every colleague could read them all. An administrator still reads all of them. The sync on the clock now runs in the name of each mailbox's owner, so what it stores is theirs. Needs engine 3.0.0-beta.153
- **Breaking:** `sync` on somebody else's mailbox is refused (`not_your_mailbox`): what it read would have belonged to whoever pressed it. The clock reads every mailbox each five minutes
- Folders and messages stored by the clock before this version belong to nobody. An hourly job removes them, and the next sync reads the newest 50 messages of each such folder again; nothing is touched on the mail server. A filter that moved messages into such a folder needs it picked again

## 4.0.0 (2026-12-26)

- feat: a member reads and changes only the mail accounts, drafts, identities, signatures, contacts and filters they made; every colleague could read and change them all, and send, answer, move or delete from anyone's account. An administrator still reads all of them
- fix: no account was ever synced: the sync asked the data API for 1,000 rows at once, which refuses more than 500
- docs: README: who sees what, a mailbox a team shares, and what is still open to colleagues (received messages, their folders and attachments)

## 3.2.0 (2026-12-26)

- feat: `newDraft` takes recipients, a subject, a text and attachments, so another extension can hand a person a message ready to be read and sent; without `account_id` it uses the default account
- fix: a draft that was saved could not be found again; a Drafts tab lists them, each opening where it is written

## 3.1.0 (2026-12-25)

- feat: renaming a folder opens with its name

## 3.0.0 (2026-12-25)

- **Breaking:** a draft's recipients are the fields `to_recipients`, `cc_recipients` and `bcc_recipients`: addresses separated by commas, each `Name <address>` or the address alone. The form asked for a JSON list before. `to_addresses`, `cc_addresses` and `bcc_addresses` of a draft are no longer read; a draft left unsent needs its recipients entered again. `send` refuses text that is no e-mail address and says which; it used to leave it out of the message without a word
- **Breaking:** a filter's conditions are records (`mail_filter_conditions`: a part of the message, a condition and a value) and what it does are its own fields: mark as read, star, move to a folder picked from the list, delete, skip the filters after it. `mail_filters.conditions` and `actions`, two JSON texts typed by hand, are no longer read: enter existing filters again
- feat: a filter has a page of its own, with its conditions as a table
- feat: selected messages are moved to another folder from the inbox (`moveMessages` had no button)
- feat: a new message, a reply and a forward start from the account's default identity, with that identity's signature, else the default signature. Signatures were saved and never used
- fix: To and Cc of a received message are shown as names and addresses (`to_text`, `cc_text`), not as JSON. Messages synchronised before this version show them empty; the lists are still in `to_addresses` and `cc_addresses`

## 2.3.7 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language
- fix: `mail_messages.from_name` has a label of its own; it read the same as the field beside it

## 2.3.6 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.3.5 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.3.4 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.3.3 (2026-12-24)

- fix: the inbox, the conversation and the draft form name their fields in the user's language; the sender, date, attachment type and size, the identity and the send status drew the raw field names

## 2.3.2 (2026-12-23)

- Fixed: `sync`, `send`, `fetchAttachment`, `newDraft`, `reply` and `setFlags` failed with a 500 on a running engine. They write through `host.collections`, which needs the `data:write` capability, and the manifest did not declare it. It does now, so installing or updating asks the administrator to approve it. The unit tests did not catch it: their host does not check capabilities
- Rebuilt with the current `@zveltio/sdk` and the dependency versions the lockfile now pins (the bundled `sanitize-html` and `domutils` code moved); no change of its own

## 2.3.1 (2026-11-30)

- Tests only: `engine/jobs.test.ts` runs the packed `jobs.js` through the engine's Bun job runner (ADR 0062 d6: Deno removed). No runtime change.

## 2.3.0 (2026-11-17)

- feat: mail syncs in the background. The job `syncAll` runs on the engine's clock every five minutes (the manifest's `schedule`, ADR 0048 decision 1), in every tenant where Mail is active: it syncs the active accounts synced longest ago, up to four a run (one run's relayed streams), skipping one a sync already holds unless that sync died (15 minutes). The `sync` action still syncs one account at once
- a background sync reads new messages and flags as the `sync` action does; a message synced before 2.2.0 still has no `thread_id`
- requires engine 3.0.0-beta.126 (`jobs[].schedule`)

## 2.2.0 (2026-11-13)

- feat: the Inbox is three `zveltio.view/2` views (ADR 0042 slice 5) instead of Svelte code: `mail.inbox` (accounts, folders, messages, the message), `mail.compose` (a draft) and `mail.thread` (a conversation). The extension ships no Studio code any more; `MailInbox.svelte` and its sanitizer are gone, and Studio draws the message body inert itself (sanitised, in a sandboxed frame, remote images blocked)
- feat: `mail_messages.body_html` and `mail_drafts.body_html` are `richtext`, `mail_drafts.attachments` is a `file` field with several values (`{ id, name, size, type }`); the update retypes them in place and keeps every value
- feat: `mail_messages.thread_id`: the conversation a message belongs to (the first message its References name, else the one it answers, else itself), set by the sync; messages synced before 2.2.0 have none until they are synced again
- feat: the actions `reply` (`mode` `reply`, `reply_all` or `forward`) and `newDraft` create a draft and answer its compose view; `openAttachment` answers a downloaded attachment as a file
- feat: `send` reads attachments as a `file` field's value (a 2.1.0 draft's `{ file_id, filename, mime_type }` still works) and, for a draft written as rich text, sends the text of its HTML as the text part
- the 2.1.0 inbox's "show remote images" switch and its folder picker for "move" are not in the views: remote images stay blocked (ADR 0042 decision 10), and `moveMessages` is run through the action
- requires engine 3.0.0-beta.117 (`busyWhen`, `onOpen`, `files`, `fallback`, the `richtext` and `file` editors, and the in-place retype)

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.0.0 (2026-11-09)

Ported to the extension model (RFC v3). Needs engine 3.0.0-beta.109 (the TCP
relay, ADR 0026 amendment, and the file grants of ADR 0032).

- feat!: accounts, folders, messages, attachments, drafts, identities,
  signatures, filters and contacts are the collections `mail_accounts`,
  `mail_folders`, `mail_messages`, `mail_attachments`, `mail_drafts`,
  `mail_identities`, `mail_signatures`, `mail_filters` and `mail_contacts`,
  declared in `schema/collections/`, created and owned by the engine and served
  by the data API; no SQL migrations. The 1.x tables (`zv_mail_*`) are no longer
  read or written, their rows are not carried over, and they are left in place:
  add the accounts again, and the first sync reads the mail back from the server.
- feat!: the extension talks to a mail server only from jobs in the engine's
  Deno runner (`sync`, `send`, `apply`), over streams the engine relays to a
  `host:port` an operator bound to the tcp slot `mail`. Until the operator binds
  the IMAP and SMTP `host:port` of an account, its sync answers "No mail server
  is allowed yet" and reaches nothing. imapflow, mailparser and nodemailer are
  gone: the IMAP and SMTP clients are this extension's own, over the relay.
- feat!: the hand-written `/ext/communications/mail/*` routes are gone. Plain
  edits are the data API; the rest are the actions `sync`, `send`, `setFlags`,
  `moveMessages`, `deleteMessages`, `createFolder`, `renameFolder` and
  `deleteFolder` (`POST /ext/communications/mail/actions/<name>`), each gated on
  `execute` on its collection. An action records what was asked and queues the
  job; the job's outcome is on the row (`mail_accounts.sync_status` and
  `sync_error`, `mail_drafts.send_status` and `send_error`).
- feat!: who sees which mailbox is the engine's rules. Mail is private to its
  owner only with the operator's row rules `* created_by eq user_id` on the
  `mail_*` collections; a job writes as the user whose action queued it
  (ADR 0028), so the rows it creates carry that user. Passwords are `secret`
  fields: the data API never returns them.
- fix: a message's HTML is sanitized when it is stored, not only in Studio:
  every reader of `mail_messages.body_html` (the data API, an export) gets inert
  HTML. 1.x served it raw (HIGH).
- feat!: a mail client, not a mirror (ADR 0032). A sync keeps headers, flags
  and the text and HTML body in the collections, as a cache for the list,
  search and opening a message, and fetches no attachment: a
  `mail_attachments` row holds its name, type, size and where it is on the
  server (the message's folder and UID, the MIME `section` and transfer
  `encoding` from BODYSTRUCTURE), and `file_id` stays empty. Downloading is the
  action `fetchAttachment`: Studio calls it with
  `$files.write = { name, maxBytes: size }`, and its job fetches that one part
  (`BODY.PEEK[<section>]`), stores it as the user's own file and records its id
  in `file_id` (`fetch_status` / `fetch_error` say how it went); Studio then
  serves it through `/api/storage`. A name `/api/storage/upload` refuses
  (`.eml`, `.ics`, no extension...) cannot be downloaded this way.
- feat!: sending an attachment: Studio uploads it from the device through
  `/api/storage/upload` as the user, the draft lists its id in `attachments`,
  and `send` is called with `$files.read` set to those ids; the job reads only
  those files, and one that is gone or no longer readable fails the send. Once
  the draft is sent Studio deletes those uploads; a send that never completes
  leaves them in the user's files.
- feat!: no background sync. A job is queued by a user's action, so mail is
  fetched when the inbox is open (on open, every 5 minutes, and on Sync), not
  while nobody looks; filters run at that sync. A sync stops at its budget (850
  collection calls, 48 MiB read) and says so in `sync_more`; Studio continues it.
  A folder's first sync imports its newest 50 messages.
- feat!: sending saves a draft and queues it; the job sends it, files a copy in
  Sent (except on Gmail and Microsoft 365, which file their own), remembers the
  recipients as contacts and deletes the draft. A send whose server never
  confirmed the message is marked failed with "it may have been delivered", and
  is not retried.
- feat!: dropped: OAuth2 sign-in (Gmail, Outlook), Sieve upload of filters,
  read receipts sent on request, `.eml` download, quota, AI summarize and reply
  (the `ai` extension), `/stats`, `/search` (the data API's `search`) and the
  admin settings. Filters run locally at sync with `mark_read`, `mark_starred`,
  `move` and `delete`.

## 1.2.12 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 1.2.11 (2026-11-08)

- `ai` is an optional dependency, no longer a required one: AI is opt-in
  (ADR 0027), and mail installs without it. AI compose and summarize answer 503
  until mail is ported to the extension model: ai 2.0 no longer offers the
  `ai.providers` service they call.

## 1.2.10 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.2.9 (2026-10-22)

- fix(ai,mail,validation): a firm with no AI provider answers 503 again (#254)

## 1.2.8 (2026-10-21)

- fix(mail): read the own tenant's config, defaults when it has none (#248)

## 1.2.7 (2026-10-15)

- fix(mail): mail-poll runs once per tenant (B02) (#221)

## 1.2.6 (2026-10-07)

- fix(mail): one failing filter action no longer aborts the sync (1.2.6) (#193)

## 1.2.5 (2026-09-30)

- fix(deps): clear bun audit — nodemailer 10 for mail, minimist and uuid overrides (#157)

## 1.2.4 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.2.3 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.2.2 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.2.1 (2026-09-14)

- fix(communications/mail): max_messages_sync is not wired — the numbers disagree
- fix: no bundle may carry the packing machine's filesystem layout (#120)

## 1.2.0 (2026-09-06)

- chore(communications/mail): 1.2.0 — repack, because the harness mounts the bundle

## 1.1.0 (2026-09-05)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(mail): move the mail configuration into the extension's own table

## 1.0.18 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.17 (2026-08-26)

- fix(mail): un filtru care pică nu le mai dărâmă pe cele de după

## 1.0.16 (2026-08-25)

- feat(sdui): reduced Tier-3 for forms, byod, media, ai, mail
- feat(mail): Tier-3 inbox at /admin/mail/inbox
- fix(mail): contul implicit, semnătura implicită și atașamentele

## 1.0.15 (2026-08-21)

- fix(mail): the bulk actions never reached the mail server (#42)

## 1.0.14 (2026-08-20)

- fix(communications/mail): filter actions reach the server, and mail arrives on its own

## 1.0.13 (2026-08-20)

- chore(communications/mail): repack after the hono bump

## 1.0.12 (2026-08-20)

- feat(communications/mail): the OAuth2 flow the schema was waiting for

## 1.0.11 (2026-08-20)

- feat(communications/mail): attachments are stored, and can be downloaded

## 1.0.10 (2026-08-20)

- fix(communications/mail): delete reaches the mail server, and refuses rather than diverge

## 1.0.9 (2026-08-20)

- fix(communications/mail): read and star now reach the IMAP server

## 1.0.8 (2026-08-20)

- fix(communications/mail): a first sync recorded mail it had never fetched

## 1.0.7 (2026-08-20)

- feat(communications/mail): filters actually run — the missing call, and the server that proved it

## 1.0.6 (2026-08-20)

- fix(communications/mail): stop answering 201 for a filter that will never run

## 1.0.5 (2026-08-19)

- fix(studio pages): seven dialogs that trapped no focus and ignored Escape

## 1.0.4 (2026-08-15)

- fix(mail): a colleague could read, rewrite and delete anyone's drafts and filters

## 1.0.3 (2026-08-12)

- fix(mail): decrypt the stored password before using it as the IMAP password

## 1.0.2 (2026-08-11)

- fix(mail,traceability): `::jsonb` on a string parameter is a no-op

## 1.0.1 (2026-08-06)

- feat: mail extension — studio pages + consolidated migrations
- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(alpha.68): studio/pages for all extensions + studio.pages in manifests
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: pack the 5 Phase 1 pilot extensions
- fix: bundle hash de-sync — gitattributes + re-pack 5 pilots
- mail: bundlePeers=true — inline imapflow/mailparser/nodemailer
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- fix(security): mail extension — bump nodemailer peer ^6.9.0 → ^9.0.0
- refactor(extensions): delegate crypto to the host keyring
- fix(extensions): repack — the shipped bundles did not match their source
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(ai,mail,traceability): tenant isolation, a guard that covered everything, and two raw-SQL paths
- chore: bump every extension changed this round so the fixes can reach an install

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
