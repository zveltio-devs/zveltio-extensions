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
// /zveltio-extension/packages/sdk/src/extension/dates.ts
function todayIn(timeZone, now = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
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
// engine/library.ts
var DOCS = "cloud_documents";
var NAMES = "cloud_document_names";
var HISTORY = "cloud_document_versions";
var UPLOADS = "cloud_document_uploads";
var KEEP = 10;
var MOST = 30;
var LETTERS = { \u{142}: "l", \u{111}: "d", \u{f8}: "o", \u{df}: "ss", \u{e6}: "ae", \u{153}: "oe" };
function addressOf(fileName) {
  const plain = fileName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[\u0142\u0111\u00F8\u00DF\u00E6\u0153]/g, (c) => LETTERS[c]);
  const [, stem, kind] = /^(.*?)(\.[a-z0-9]{1,10})?$/s.exec(plain);
  const base = stem.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").slice(0, 100).replace(/^-+|-+$/g, "");
  return `${base || "document"}${kind ?? ""}`;
}
var split = (address) => {
  const dot = address.lastIndexOf(".");
  return dot > 0 ? [address.slice(0, dot), address.slice(dot)] : [address, ""];
};
var titleOf = (fileName) => fileName.replace(/\.[A-Za-z0-9]{1,10}$/, "").replace(/[_\s]+/g, " ").trim().slice(0, 300) || fileName;
var filesOf = (value) => Array.isArray(value) ? value : value ? [value] : [];
var idsOf = (value) => new Set(filesOf(value).map((f) => f.id));
var rows = async (c, collection, filter, sort = "created_at") => (await c.list(collection, { filter, sort, order: "desc", limit: 200, count: "none" })).records;
var holder = async (c, address) => (await rows(c, NAMES, { name: address }))[0]?.document_id;
async function documentOf(c, id) {
  const doc = await c.read(DOCS, id);
  if (!doc)
    throw new ActionRefusal(404, "document_not_found", "No such document.");
  return doc;
}
async function freeAddress(c, address, own) {
  const [base, kind] = split(address);
  for (let n = 1;n <= 50; n++) {
    const tried = n === 1 ? address : `${base}-${n}${kind}`;
    const by = await holder(c, tried);
    if (!by || by === own)
      return tried;
  }
  throw new ActionRefusal(409, "address_taken", `Too many documents are called ${address}. Rename the file.`);
}
async function claim(c, address, document) {
  if (await holder(c, address) === document)
    return;
  await c.insert(NAMES, { name: address, document_id: document });
}
async function take(host, id) {
  if (!host.files?.share) {
    throw new ActionRefusal(409, "engine_too_old", "The document library needs an engine newer than 3.0.0-beta.155.");
  }
  const { name, size, contentType } = await host.files.share(id);
  return { id, name, size, type: contentType };
}
async function create(host, file, address, about, publish) {
  const c = host.collections;
  const doc = await c.insert(DOCS, {
    title: about.title,
    category_id: about.category_id || null,
    number: about.number || null,
    document_date: about.document_date || null,
    issuer: about.issuer || null,
    description: about.description || null,
    file,
    name: address,
    version: 1,
    ...publish ? { status: "published", published_on: todayIn(host.timezone) } : {}
  });
  await claim(c, address, String(doc.id));
  await c.insert(HISTORY, { document_id: doc.id, version: 1, file, origin: "new" });
  return doc;
}
async function hold(c, doc, current, extra = {}) {
  const held = new Set([...idsOf(doc.file), ...idsOf(doc.earlier)]);
  const past = (await rows(c, HISTORY, { document_id: doc.id }, "version")).filter((v) => {
    const id = filesOf(v.file)[0]?.id;
    return Number(v.version) !== current.version && id && held.has(id);
  });
  await c.update(DOCS, String(doc.id), {
    file: current.file,
    earlier: past.slice(0, KEEP).map((v) => filesOf(v.file)[0]),
    version: current.version,
    ...extra
  }, { expect: { version: [doc.version] } });
  for (const v of past.slice(KEEP))
    await c.update(HISTORY, String(v.id), { file: null });
}
async function replace(host, doc, file, note) {
  const c = host.collections;
  const newest = Number((await rows(c, HISTORY, { document_id: doc.id }, "version"))[0]?.version ?? 0);
  const [base, was] = split(String(doc.name));
  const kind = split(addressOf(file.name))[1] || was;
  const address = kind === was ? String(doc.name) : await freeAddress(c, `${base}${kind}`, String(doc.id));
  await claim(c, address, String(doc.id));
  await hold(c, doc, { file, version: newest + 1 }, { name: address });
  await c.insert(HISTORY, { document_id: doc.id, version: newest + 1, file, origin: "replaces", note: note || null });
}
var addDocument = async (input, host) => {
  const { file, publish, title, ...about } = input;
  const taken = await take(host, file);
  const address = await freeAddress(host.collections, addressOf(taken.name));
  const doc = await create(host, taken, address, { ...about, title: title?.trim() || titleOf(taken.name) }, publish === true);
  return { id: doc.id, name: address };
};
var replaceDocument = async (input, host) => {
  const { id, file, note } = input;
  const doc = await documentOf(host.collections, id);
  await replace(host, doc, await take(host, file), note);
  return { id };
};
var restoreDocument = async (input, host) => {
  const c = host.collections;
  const version = await c.read(HISTORY, input.version_id);
  if (!version)
    throw new ActionRefusal(404, "version_not_found", "No such version.");
  const doc = await documentOf(c, String(version.document_id));
  if (Number(version.version) === Number(doc.version))
    return { id: doc.id };
  const file = filesOf(version.file)[0];
  if (!file || !idsOf(doc.earlier).has(file.id)) {
    throw new ActionRefusal(409, "version_gone", "The file of this version is no longer kept.");
  }
  const [base, was] = split(String(doc.name));
  const kind = split(addressOf(file.name))[1] || was;
  const address = kind === was ? String(doc.name) : await freeAddress(c, `${base}${kind}`, String(doc.id));
  await claim(c, address, String(doc.id));
  await hold(c, doc, { file, version: Number(version.version) }, { name: address });
  return { id: doc.id };
};
var publishDocument = async (input, host) => {
  const doc = await documentOf(host.collections, input.id);
  await host.collections.update(DOCS, String(doc.id), { status: "published", published_on: doc.published_on ?? todayIn(host.timezone) }, { expect: { status: ["draft", "withdrawn"] } });
  return { id: doc.id };
};
var withdrawDocument = async (input, host) => {
  const { id } = input;
  await documentOf(host.collections, id);
  await host.collections.update(DOCS, id, { status: "withdrawn" }, { expect: { status: ["published"] } });
  return { id };
};
var renameDocument = async (input, host) => {
  const { id, name } = input;
  const c = host.collections;
  const doc = await documentOf(c, id);
  const [, kind] = split(String(doc.name));
  const wanted = addressOf(kind && !name.toLowerCase().endsWith(kind) ? `${name}${kind}` : name);
  const by = await holder(c, wanted);
  if (by && by !== id)
    throw new ActionRefusal(409, "address_taken", `${wanted} leads to another document.`);
  await claim(c, wanted, id);
  await c.update(DOCS, id, { name: wanted });
  return { id, name: wanted };
};
async function plan(c, upload) {
  const seen = new Set;
  const out = [];
  for (const file of filesOf(upload.files)) {
    if (!file.name)
      throw new ActionRefusal(422, "file_without_name", "Each file needs its name.");
    const address = addressOf(file.name);
    const by = await holder(c, address);
    const document = by ? await c.read(DOCS, by) : null;
    if (by && !document)
      throw new ActionRefusal(409, "address_taken", `${address} leads to a document you cannot open.`);
    const key = by ?? address;
    if (seen.has(key))
      throw new ActionRefusal(422, "same_name_twice", `${file.name} would be added twice. Take one out.`);
    seen.add(key);
    out.push({ file, address, ...document ? { document } : {} });
  }
  return out;
}
async function uploadOf(c, id) {
  const upload = await c.read(UPLOADS, id);
  if (!upload)
    throw new ActionRefusal(404, "upload_not_found", "No such upload.");
  const many = filesOf(upload.files).length;
  if (many === 0)
    throw new ActionRefusal(422, "no_files", "Choose at least one file.");
  if (many > MOST)
    throw new ActionRefusal(422, "too_many_files", `At most ${MOST} files at a time.`);
  return upload;
}
var checkUpload = async (input, host) => {
  const { id } = input;
  await plan(host.collections, await uploadOf(host.collections, id));
  return { view: "cloud.documentsCheck", params: { id } };
};
var previewUpload = async (input, host) => {
  const planned = await plan(host.collections, await uploadOf(host.collections, input.id));
  return {
    rows: planned.map((p) => ({
      file_name: p.file.name,
      origin: p.document ? "replaces" : "new",
      title: p.document?.title ?? titleOf(p.file.name),
      name: p.document?.name ?? p.address
    }))
  };
};
var confirmUpload = async (input, host) => {
  const { id } = input;
  const c = host.collections;
  const upload = await uploadOf(c, id);
  await c.update(UPLOADS, id, { added: true }, { expect: { added: [false] } });
  const planned = await plan(c, upload);
  for (const p of planned) {
    const file = await take(host, p.file.id);
    if (p.document)
      await replace(host, p.document, file);
    else
      await create(host, file, p.address, { title: titleOf(p.file.name), category_id: upload.category_id }, upload.publish === true);
  }
  return { view: "cloud.home" };
};
var address = async (_request, { params, host }) => {
  const own = host.own;
  const id = await holder(own, String(params.name).toLowerCase());
  const doc = id ? await own.read(DOCS, id) : null;
  if (doc?.status !== "published")
    return Response.json({ error: "No such document." }, { status: 404 });
  return new Response(null, {
    status: 302,
    headers: { location: `/api/data/${DOCS}/${id}/files/file`, "cache-control": "no-store" }
  });
};
var libraryActions = {
  addDocument,
  replaceDocument,
  restoreDocument,
  publishDocument,
  withdrawDocument,
  renameDocument,
  checkUpload,
  previewUpload,
  confirmUpload
};
var libraryRoutes = { address };

// engine/retention.ts
var PROBLEMS = new Set(["folder_not_found", "invalid_rule"]);
var applyRetention = async (_input, host) => {
  await host.enqueue("retention", {});
  return { queued: true };
};
var retentionActions = { applyRetention };

// engine/versions.ts
var VERSIONS = "cloud_file_versions";
var KEEP_VERSIONS = 20;
async function versionsOf(collections, fileId) {
  const { records } = await collections.list(VERSIONS, {
    filter: { file_id: fileId },
    sort: "version",
    order: "desc",
    limit: 500,
    count: "none"
  });
  return records;
}
async function addVersion(collections, fileId, versionFileId, note, owns = false) {
  const versions = await versionsOf(collections, fileId);
  if (versions.length === 0) {
    versions.push(await collections.insert(VERSIONS, { file_id: fileId, version: 1, version_file_id: fileId }));
  }
  const row = await collections.insert(VERSIONS, {
    file_id: fileId,
    version: Number(versions[0].version) + 1,
    version_file_id: versionFileId,
    ...owns ? { stored: { id: versionFileId } } : {},
    note
  });
  return { row, versions: [row, ...versions] };
}
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var restoreVersion = async (input, host) => {
  const { version_id } = input;
  const old = UUID.test(version_id) ? await host.collections.read(VERSIONS, version_id) : null;
  if (!old)
    throw new ActionRefusal(404, "version_not_found", "No such version.");
  const { row } = await addVersion(host.collections, String(old.file_id), String(old.version_file_id), `Restored from version ${old.version}`);
  return row;
};
var refused = (err) => {
  const status = err.status;
  return typeof status === "number" && status < 500;
};
var addFileVersion = async (input, host) => {
  const { file_id, file, note } = input;
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  await host.files.read(file);
  const named = async (field) => (await host.collections.list(VERSIONS, { filter: { [field]: file }, limit: 1, count: "none" })).records.length > 0;
  const owns = file.toLowerCase() !== file_id.toLowerCase() && !await named("version_file_id") && !await named("file_id");
  const { row, versions } = await addVersion(host.collections, file_id, file, note || null, owns);
  const kept = new Set(versions.slice(0, KEEP_VERSIONS).map((v) => v.version_file_id));
  for (const old of versions.slice(KEEP_VERSIONS).reverse()) {
    if (kept.has(old.version_file_id))
      continue;
    try {
      await host.collections.delete(VERSIONS, String(old.id));
    } catch (err) {
      if (refused(err))
        break;
      throw err;
    }
  }
  return row;
};
var cloudActions = { restoreVersion, addFileVersion };

// engine/index.ts
var extension = {
  actions: { ...cloudActions, ...retentionActions, ...libraryActions },
  routes: libraryRoutes
};
var index_default = extension;
export {
  index_default as default
};
