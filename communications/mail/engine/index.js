// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  errors;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message, errors) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/mail.ts
var ACCOUNTS = "mail_accounts";
var FOLDERS = "mail_folders";
var MESSAGES = "mail_messages";
var ATTACHMENTS = "mail_attachments";
var DRAFTS = "mail_drafts";
var IDENTITIES = "mail_identities";
var SIGNATURES = "mail_signatures";
var CONTACTS = "mail_contacts";
var STALE_MS = 15 * 60000;
var written = (a) => {
  const name = (a.name ?? "").replace(/[,;<>"]/g, " ").replace(/\s+/g, " ").trim();
  return name ? `${name} <${a.address}>` : a.address;
};
function recipients(v) {
  const to = [];
  const bad = [];
  for (const text of (Array.isArray(v) ? v : []).flatMap((x) => String(x).split(/[,;]/)).map((x) => x.trim())) {
    if (!text)
      continue;
    const m = text.match(/^(?:([^<>]*)<\s*([^<>\s@]+@[^<>\s@]+)\s*>|([^<>\s@]+@[^<>\s@]+))$/);
    if (!m) {
      bad.push(text);
      continue;
    }
    const name = m[1]?.replaceAll('"', "").trim();
    to.push({ address: m[2] ?? m[3], ...name ? { name } : {} });
  }
  return { to, bad };
}
var othersMailbox = (updated) => !!updated.created_by && updated.created_by !== updated.updated_by;

// engine/actions.ts
async function account(host, id) {
  const a = await host.collections.read(ACCOUNTS, id);
  if (!a)
    throw new ActionRefusal(404, "account_not_found", "No such mail account.");
  if (!a.is_active)
    throw new ActionRefusal(409, "account_inactive", "The mail account is inactive.");
  return a;
}
async function folder(host, id) {
  const f = await host.collections.read(FOLDERS, id);
  if (!f)
    throw new ActionRefusal(404, "folder_not_found", "No such folder.");
  return f;
}
async function messagesByAccount(host, ids) {
  const out = new Map;
  for (const id of new Set(ids)) {
    const m = await host.collections.read(MESSAGES, id);
    if (!m)
      throw new ActionRefusal(404, "message_not_found", `No such message: ${id}.`);
    const list = out.get(String(m.account_id)) ?? [];
    list.push(m);
    out.set(String(m.account_id), list);
  }
  return out;
}
var sync = async (input, host) => {
  const { account_id } = input;
  const a = await account(host, account_id);
  const updated = Date.parse(String(a.updated_at ?? ""));
  if ((a.sync_status === "queued" || a.sync_status === "syncing") && Date.now() - updated < STALE_MS) {
    return { queued: false, sync_status: a.sync_status };
  }
  const taken = await host.collections.update(ACCOUNTS, a.id, { sync_status: "queued" }, { expect: { sync_status: [String(a.sync_status)] } });
  if (othersMailbox(taken)) {
    throw new ActionRefusal(409, "not_your_mailbox", "Only the person who added this mailbox can start its sync. It is also read by itself every five minutes.");
  }
  await host.enqueue("sync", { account_id: a.id });
  return { queued: true, sync_status: "queued" };
};
var send = async (input, host) => {
  const { draft_id } = input;
  const d = await host.collections.read(DRAFTS, draft_id);
  if (!d)
    throw new ActionRefusal(404, "draft_not_found", "No such draft.");
  if (d.send_status !== "draft" && d.send_status !== "failed") {
    throw new ActionRefusal(409, "draft_sending", "This draft is already being sent.");
  }
  const lists = [d.to_recipients, d.cc_recipients, d.bcc_recipients].map(recipients);
  const bad = lists.flatMap((l) => l.bad);
  if (bad.length)
    throw new ActionRefusal(422, "bad_recipient", `Not an e-mail address: ${bad.join(", ")}.`);
  if (!lists.some((l) => l.to.length))
    throw new ActionRefusal(422, "no_recipient", "Add at least one recipient.");
  await account(host, String(d.account_id));
  await host.collections.update(DRAFTS, d.id, { send_status: "queued", send_error: null }, { expect: { send_status: [String(d.send_status)] } });
  const attached = Array.isArray(d.attachments) && d.attachments.length > 0;
  await enqueueWithFiles(host, "send", { draft_id: d.id }, attached, "$files.read with the ids of the draft's attachments");
  return { queued: true };
};
async function enqueueWithFiles(host, job, input, files, what) {
  try {
    return await host.enqueue(job, input, files ? { files: true } : undefined);
  } catch (err) {
    if (files && /carried no \$files/.test(String(err?.message))) {
      throw new ActionRefusal(400, "files_required", `Hand ${what}.`);
    }
    throw err;
  }
}
var fetchAttachment = async (input, host) => {
  const { attachment_id } = input;
  const a = await host.collections.read(ATTACHMENTS, attachment_id);
  if (!a)
    throw new ActionRefusal(404, "attachment_not_found", "No such attachment.");
  if (a.file_id)
    return { queued: false, file_id: a.file_id };
  const updated = Date.parse(String(a.updated_at ?? ""));
  if (a.fetch_status === "queued" && Date.now() - updated < STALE_MS)
    return { queued: false, fetch_status: "queued" };
  const m = await host.collections.read(MESSAGES, String(a.message_id));
  if (!m)
    throw new ActionRefusal(404, "message_not_found", "No such message.");
  await account(host, String(m.account_id));
  await host.collections.update(ATTACHMENTS, a.id, { fetch_status: "queued", fetch_error: null }, { expect: { fetch_status: [a.fetch_status ?? null] } });
  const file_id = await enqueueWithFiles(host, "fetchAttachment", { attachment_id: a.id }, true, "$files.write with the attachment's name and size");
  return { queued: true, file_id };
};
var openAttachment = async (input, host) => {
  const a = await host.collections.read(ATTACHMENTS, input.attachment_id);
  if (!a)
    throw new ActionRefusal(404, "attachment_not_found", "No such attachment.");
  if (!a.file_id)
    throw new ActionRefusal(409, "attachment_not_fetched", "Download the attachment from the server first.");
  return { file: String(a.file_id) };
};
var compose = (draft) => ({ view: "mail.compose", params: { id: String(draft.id) } });
async function start(host, accountId) {
  const first = async (coll, filter) => (await host.collections.list(coll, { filter, limit: 1 })).records?.[0];
  const identity = await first(IDENTITIES, { account_id: { eq: accountId }, is_default: { eq: true } });
  const sig = identity?.signature_id ? await host.collections.read(SIGNATURES, String(identity.signature_id)) : await first(SIGNATURES, { is_default: { eq: true } });
  const html = sig?.body_html ? String(sig.body_html) : sig?.body_text ? `<p>${escape(sig.body_text).replace(/\r?\n/g, "<br>")}</p>` : "";
  return { identity: identity ? { identity_id: identity.id } : {}, signature: html };
}
async function accountOr(host, id) {
  if (id)
    return account(host, id);
  const { records } = await host.collections.list(ACCOUNTS, { filter: { is_active: { eq: true } }, sort: "created_at", order: "asc", limit: 100 });
  const a = records?.find((x) => x.is_default) ?? records?.[0];
  if (!a)
    throw new ActionRefusal(409, "no_account", "Add a mail account first.");
  return a;
}
var newDraft = async (input, host) => {
  const i = input;
  const a = await accountOr(host, i.account_id);
  const { identity, signature } = await start(host, String(a.id));
  const body = i.text || signature ? `<p>${escape(i.text).replace(/\r?\n/g, "<br>")}</p>${signature}` : "";
  return compose(await host.collections.insert(DRAFTS, {
    account_id: a.id,
    ...identity,
    ...i.to?.length && { to_recipients: i.to },
    ...i.subject && { subject: i.subject },
    ...body && { body_html: body },
    ...i.attachments?.length && { attachments: i.attachments }
  }));
};
var escape = (v) => String(v ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]);
var addresses = (v) => (Array.isArray(v) ? v : []).filter((a) => !!a && typeof a.address === "string");
var who = (m) => m.from_name ? `${m.from_name} <${m.from_address}>` : String(m.from_address ?? "");
var reply = async (input, host) => {
  const { message_id, mode } = input;
  const m = await host.collections.read(MESSAGES, message_id);
  if (!m)
    throw new ActionRefusal(404, "message_not_found", "No such message.");
  const a = await account(host, String(m.account_id));
  const forward = mode === "forward";
  const subject = String(m.subject ?? "");
  const quoted = m.body_html ? String(m.body_html) : `<pre>${escape(m.body_text)}</pre>`;
  const { identity, signature } = await start(host, String(a.id));
  const draft = {
    account_id: a.id,
    ...identity,
    original_message_id: m.id,
    subject: (forward ? /^fwd?:/i : /^re:/i).test(subject) ? subject : `${forward ? "Fwd" : "Re"}: ${subject}`,
    body_html: forward ? `<p></p>${signature}<p>---------- Forwarded message ----------<br>From: ${escape(who(m))}<br>Date: ${escape(m.received_at)}<br>Subject: ${escape(subject)}</p>${quoted}` : `<p></p>${signature}<p>${escape(who(m))} wrote:</p><blockquote>${quoted}</blockquote>`
  };
  if (forward) {
    const { records } = await host.collections.list(ATTACHMENTS, { filter: { message_id: { eq: m.id } }, limit: 100 });
    const files = (records ?? []).filter((x) => x.file_id && !x.is_inline);
    if (files.length)
      draft.attachments = files.map((x) => ({ id: String(x.file_id), name: String(x.filename), size: x.size ?? undefined, type: x.mime_type ?? undefined }));
    const missing = (records ?? []).filter((x) => !x.file_id && !x.is_inline);
    if (missing.length)
      draft.body_html = `<p>[Not attached, because not downloaded: ${missing.map((x) => escape(x.filename)).join(", ")}]</p>${draft.body_html}`;
  } else {
    const own = String(a.email_address ?? "").toLowerCase();
    const to = m.reply_to ? [{ address: String(m.reply_to) }] : m.from_address ? [{ address: String(m.from_address), ...m.from_name ? { name: String(m.from_name) } : {} }] : [];
    draft.to_recipients = to.map(written);
    if (mode === "reply_all") {
      const seen = new Set([own, ...to.map((x) => x.address.toLowerCase())]);
      draft.cc_recipients = [...addresses(m.to_addresses), ...addresses(m.cc_addresses)].filter((x) => {
        const k = x.address.toLowerCase();
        return !seen.has(k) && !!seen.add(k);
      }).map(written);
    }
    draft.in_reply_to = m.message_id ?? null;
    draft.references_header = [m.references_header, m.message_id].filter(Boolean).join(" ") || null;
  }
  return compose(await host.collections.insert(DRAFTS, draft));
};
var setFlags = async (input, host) => {
  const i = input;
  const change = {};
  if (typeof i.is_read === "boolean")
    change.is_read = i.is_read;
  if (typeof i.is_starred === "boolean")
    change.is_starred = i.is_starred;
  if (!Object.keys(change).length)
    throw new ActionRefusal(422, "nothing_to_change", "Give is_read, is_starred or both.");
  for (const [accountId, msgs] of await messagesByAccount(host, i.message_ids)) {
    for (const m of msgs)
      await host.collections.update(MESSAGES, m.id, change);
    await host.enqueue("apply", { account_id: accountId, op: "flags", message_ids: msgs.map((m) => m.id), ...change });
  }
  return { ok: true };
};
var trustSender = async (input, host) => {
  const m = await host.collections.read(MESSAGES, input.message_id);
  if (!m)
    throw new ActionRefusal(404, "message_not_found", "No such message.");
  if (!m.from_address)
    throw new ActionRefusal(422, "no_sender", "The message names no sender.");
  const { updated_by: me } = await host.collections.update(MESSAGES, m.id, { is_read: true });
  const filter = { email_address: { eq: m.from_address }, created_by: { eq: me } };
  const { records } = await host.collections.list(CONTACTS, { filter, limit: 1 });
  if (records?.[0])
    await host.collections.update(CONTACTS, records[0].id, { show_images: true });
  else
    await host.collections.insert(CONTACTS, { email_address: m.from_address, display_name: m.from_name ?? null, show_images: true });
  return { ok: true };
};
var moveMessages = async (input, host) => {
  const i = input;
  const target = await folder(host, i.folder_id);
  const groups = await messagesByAccount(host, i.message_ids);
  if (groups.size !== 1 || !groups.has(String(target.account_id))) {
    throw new ActionRefusal(422, "other_account", "Messages move only between folders of their own account.");
  }
  await account(host, String(target.account_id));
  await host.enqueue("apply", { account_id: target.account_id, op: "move", message_ids: i.message_ids, folder_id: target.id });
  return { queued: true };
};
var deleteMessages = async (input, host) => {
  const i = input;
  for (const [accountId, msgs] of await messagesByAccount(host, i.message_ids)) {
    await account(host, accountId);
    await host.enqueue("apply", { account_id: accountId, op: "delete", message_ids: msgs.map((m) => m.id) });
  }
  return { queued: true };
};
var createFolder = async (input, host) => {
  const i = input;
  const a = await account(host, i.account_id);
  await host.enqueue("apply", { account_id: a.id, op: "createFolder", name: i.name.trim() });
  return { queued: true };
};
async function ownFolder(host, id) {
  const f = await folder(host, id);
  if (f.type === "inbox")
    throw new ActionRefusal(409, "folder_inbox", "The inbox cannot be renamed or deleted.");
  await account(host, String(f.account_id));
  return f;
}
var renameFolder = async (input, host) => {
  const i = input;
  const f = await ownFolder(host, i.folder_id);
  await host.enqueue("apply", { account_id: f.account_id, op: "renameFolder", folder_id: f.id, name: i.name.trim() });
  return { queued: true };
};
var deleteFolder = async (input, host) => {
  const f = await ownFolder(host, input.folder_id);
  await host.enqueue("apply", { account_id: f.account_id, op: "deleteFolder", folder_id: f.id });
  return { queued: true };
};
var mailActions = { sync, send, fetchAttachment, openAttachment, newDraft, reply, setFlags, trustSender, moveMessages, deleteMessages, createFolder, renameFolder, deleteFolder };

// engine/index.ts
var extension = {
  actions: mailActions
};
var index_default = extension;
export {
  index_default as default
};
