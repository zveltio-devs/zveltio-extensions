# Mail

Mail accounts read over IMAP and sent over SMTP: messages, drafts, filters, signatures.

## Who sees what

Nothing to set up; the extension declares it.

- **A member** reads and changes only what they made: accounts, drafts, identities, signatures, contacts and filters. What acts through an account (sending, answering, moving, deleting) works only on their own.
- **An administrator** reads everyone's, and changes them too, unless they also hold `tenant_member`.
- **Still open to colleagues: received messages, their folders and attachments.** Most are written by the sync on the clock, which acts for nobody, so the engine cannot tell whose they are. To close them in the meantime, take `read` on `mail_messages`, `mail_folders` and `mail_attachments` away from `tenant_member` on Studio's Permissions page, and give it to a role held only by those who may read every mailbox.

## A mailbox a team shares

One person adds the account. The others need a role with `read`, `update` and `execute` on `mail_accounts`, and `read`, `create`, `update`, `delete` and `execute` on the other `mail_*` collections, and they **must not hold `tenant_member`** in that company: the rule that shows a member only their own binds everyone who holds it. Give them another grade, `viewer` for example, plus the role. They then see every account of the company, not only the shared one.
