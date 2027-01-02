# Mail

Mail accounts read over IMAP and sent over SMTP: messages, drafts, filters, signatures.

## Who sees what

Nothing to set up; the extension declares it.

- **A member** reads and changes only what is theirs: the accounts they added with their messages, folders and attachments, and the drafts, identities, signatures, contacts and filters they made. What acts through an account (sending, answering, moving, deleting) works only on their own.
- **An administrator** reads everyone's, and changes them too, unless they also hold `tenant_member`.
- **The sync** runs every five minutes in the name of the person who added the mailbox. Nobody else can start it: what it reads belongs to whoever it runs for. It stops for a blocked account and for someone who left the company.

## Images in a message

Images a message loads from the internet tell its sender that it was opened, when and from where. They are blocked until the reader asks:

- **Show images** loads those of the message being read, this once.
- **Always show from this sender** remembers the choice on the sender's contact (made if missing), in "Always show images". Untick it there to ask again. The choice is each person's own.

It goes by the address the message names, and anyone can write a false one: use it for senders whose opens you do not mind reporting.

## A mailbox a team shares

One person adds the account. The others need a role with `read`, `update` and `execute` on `mail_accounts`, and `read`, `create`, `update`, `delete` and `execute` on the other `mail_*` collections, and they **must not hold `tenant_member`** in that company: the rule that shows a member only their own binds everyone who holds it. Give them another grade, `viewer` for example, plus the role. They then see every account of the company, not only the shared one. New messages arrive through the owner's sync, every five minutes.
