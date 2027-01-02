import {
  ActionRefusal,
  type ExtensionJob,
  type ActionHost,
  type ExtensionAction,
  type HostCollections,
  type RouteHandler,
  todayIn,
} from '@zveltio/sdk/extension';

// The document library: a document keeps its address while its file is replaced.
// The document owns its files (`file`, `earlier`; engine ADR 0061), so the
// engine deletes a version nobody holds any more. An address is a row of NAMES,
// the current one and the older ones alike, so one address is one document.
// Who may read, add or publish is the engine's to decide, and a visitor gets a
// file only through the engine's own door (ADR 0106), which `address` leads to.

type Row = Record<string, unknown>;
interface FileValue {
  id: string;
  name: string;
  size?: number;
  type?: string;
}

const DOCS = 'cloud_documents';
const NAMES = 'cloud_document_names';
const HISTORY = 'cloud_document_versions';
const UPLOADS = 'cloud_document_uploads';
/** Versions kept behind the current one. */
const KEEP = 10;
/** An action is handed 32 files at most. */
const MOST = 30;

const LETTERS: Record<string, string> = { ł: 'l', đ: 'd', ø: 'o', ß: 'ss', æ: 'ae', œ: 'oe' };

/** What a file name is in an address: `Hotărâre nr. 5.PDF` is `hotarare-nr-5.pdf`. */
export function addressOf(fileName: string): string {
  const plain = fileName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[łđøßæœ]/g, (c) => LETTERS[c]!);
  const [, stem, kind] = /^(.*?)(\.[a-z0-9]{1,10})?$/s.exec(plain)!;
  const base = stem!.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 100).replace(/^-+|-+$/g, '');
  return `${base || 'document'}${kind ?? ''}`;
}

const split = (address: string) => {
  const dot = address.lastIndexOf('.');
  return dot > 0 ? [address.slice(0, dot), address.slice(dot)] : [address, ''];
};
const titleOf = (fileName: string) =>
  fileName.replace(/\.[A-Za-z0-9]{1,10}$/, '').replace(/[_\s]+/g, ' ').trim().slice(0, 300) || fileName;
const filesOf = (value: unknown): FileValue[] =>
  (Array.isArray(value) ? value : value ? [value] : []) as FileValue[];
const idsOf = (value: unknown) => new Set(filesOf(value).map((f) => f.id));

const rows = async (c: Pick<HostCollections, 'list'>, collection: string, filter: Row, sort = 'created_at') =>
  (await c.list(collection, { filter, sort, order: 'desc', limit: 200, count: 'none' })).records as Row[];

const holder = async (c: Pick<HostCollections, 'list'>, address: string) =>
  (await rows(c, NAMES, { name: address }))[0]?.document_id as string | undefined;

async function documentOf(c: HostCollections, id: string): Promise<Row> {
  const doc = await c.read(DOCS, id);
  if (!doc) throw new ActionRefusal(404, 'document_not_found', 'No such document.');
  return doc;
}

/** `address`, or the first numbered one no other document has. */
async function freeAddress(c: HostCollections, address: string, own?: string): Promise<string> {
  const [base, kind] = split(address);
  for (let n = 1; n <= 50; n++) {
    const tried = n === 1 ? address : `${base}-${n}${kind}`;
    const by = await holder(c, tried);
    if (!by || by === own) return tried;
  }
  throw new ActionRefusal(409, 'address_taken', `Too many documents are called ${address}. Rename the file.`);
}

/** The address leads to the document from now on; the ones it had still do. */
async function claim(c: HostCollections, address: string, document: string) {
  if ((await holder(c, address)) === document) return;
  await c.insert(NAMES, { name: address, document_id: document });
}

/** A file handed to the action, opened to whoever may read its document. Its bytes are not read: thirty would not fit. */
async function take(host: ActionHost, id: string): Promise<FileValue> {
  if (!host.files?.share) {
    throw new ActionRefusal(409, 'engine_too_old', 'The document library needs an engine newer than 3.0.0-beta.155.');
  }
  const { name, size, contentType } = await host.files.share(id);
  return { id, name, size, type: contentType };
}

interface About {
  title: string;
  category_id?: string | null;
  number?: string | null;
  document_date?: string | null;
  issuer?: string | null;
  description?: string | null;
}

async function create(host: ActionHost, file: FileValue, address: string, about: About, publish: boolean) {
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
    ...(publish ? { status: 'published', published_on: todayIn(host.timezone) } : {}),
  });
  await claim(c, address, String(doc.id));
  await c.insert(HISTORY, { document_id: doc.id, version: 1, file, origin: 'new' });
  return doc;
}

/**
 * The document's files after `current` became the one it shows: the KEEP newest
 * others stay behind it. Only files the document already held are kept, whatever
 * the history says.
 */
async function hold(c: HostCollections, doc: Row, current: { file: FileValue; version: number }, extra: Row = {}) {
  const held = new Set([...idsOf(doc.file), ...idsOf(doc.earlier)]);
  const past = (await rows(c, HISTORY, { document_id: doc.id }, 'version')).filter((v) => {
    const id = filesOf(v.file)[0]?.id;
    return Number(v.version) !== current.version && id && held.has(id);
  });
  // `expect`: of two people at once, the second is told (409) and nothing is lost.
  await c.update(
    DOCS,
    String(doc.id),
    {
      file: current.file,
      earlier: past.slice(0, KEEP).map((v) => filesOf(v.file)[0]!),
      version: current.version,
      ...extra,
    },
    { expect: { version: [doc.version as number] } },
  );
  // The line stays in the history, without the file the engine has just deleted.
  for (const v of past.slice(KEEP)) await c.update(HISTORY, String(v.id), { file: null });
}

/** A new file on a document. The address stays, but for the kind of file (`.xls` to `.xlsx`). */
async function replace(host: ActionHost, doc: Row, file: FileValue, note?: string | null) {
  const c = host.collections;
  const newest = Number((await rows(c, HISTORY, { document_id: doc.id }, 'version'))[0]?.version ?? 0);
  const [base, was] = split(String(doc.name));
  const kind = split(addressOf(file.name))[1] || was;
  const address = kind === was ? String(doc.name) : await freeAddress(c, `${base}${kind}`, String(doc.id));
  await claim(c, address, String(doc.id));
  await hold(c, doc, { file, version: newest + 1 }, { name: address });
  await c.insert(HISTORY, { document_id: doc.id, version: newest + 1, file, origin: 'replaces', note: note || null });
}

export const addDocument: ExtensionAction = async (input, host) => {
  const { file, publish, title, ...about } = input as { file: string; publish?: boolean; title?: string | null } & Omit<About, 'title'>;
  const taken = await take(host, file);
  const address = await freeAddress(host.collections, addressOf(taken.name));
  const doc = await create(host, taken, address, { ...about, title: title?.trim() || titleOf(taken.name) }, publish === true);
  return { id: doc.id, name: address };
};

export const replaceDocument: ExtensionAction = async (input, host) => {
  const { id, file, note } = input as { id: string; file: string; note?: string | null };
  const doc = await documentOf(host.collections, id);
  await replace(host, doc, await take(host, file), note);
  return { id };
};

/** An earlier version is the current one again; the one it replaces stays behind it. */
export const restoreDocument: ExtensionAction = async (input, host) => {
  const c = host.collections;
  const version = await c.read(HISTORY, (input as { version_id: string }).version_id);
  if (!version) throw new ActionRefusal(404, 'version_not_found', 'No such version.');
  const doc = await documentOf(c, String(version.document_id));
  if (Number(version.version) === Number(doc.version)) return { id: doc.id };
  const file = filesOf(version.file)[0];
  if (!file || !idsOf(doc.earlier).has(file.id)) {
    throw new ActionRefusal(409, 'version_gone', 'The file of this version is no longer kept.');
  }
  const [base, was] = split(String(doc.name));
  const kind = split(addressOf(file.name))[1] || was;
  const address = kind === was ? String(doc.name) : await freeAddress(c, `${base}${kind}`, String(doc.id));
  await claim(c, address, String(doc.id));
  await hold(c, doc, { file, version: Number(version.version) }, { name: address });
  return { id: doc.id };
};

export const publishDocument: ExtensionAction = async (input, host) => {
  const doc = await documentOf(host.collections, (input as { id: string }).id);
  await host.collections.update(
    DOCS,
    String(doc.id),
    { status: 'published', published_on: doc.published_on ?? todayIn(host.timezone) },
    { expect: { status: ['draft', 'withdrawn'] } },
  );
  return { id: doc.id };
};

export const withdrawDocument: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await documentOf(host.collections, id);
  await host.collections.update(DOCS, id, { status: 'withdrawn' }, { expect: { status: ['published'] } });
  return { id };
};

/** Another address; the ones the document had keep leading to it. */
export const renameDocument: ExtensionAction = async (input, host) => {
  const { id, name } = input as { id: string; name: string };
  const c = host.collections;
  const doc = await documentOf(c, id);
  const [, kind] = split(String(doc.name));
  const wanted = addressOf(kind && !name.toLowerCase().endsWith(kind) ? `${name}${kind}` : name);
  const by = await holder(c, wanted);
  if (by && by !== id) throw new ActionRefusal(409, 'address_taken', `${wanted} leads to another document.`);
  await claim(c, wanted, id);
  await c.update(DOCS, id, { name: wanted });
  return { id, name: wanted };
};

interface Planned {
  file: FileValue;
  address: string;
  document?: Row;
}

/** What each file of an upload will be, by its name: a new version of `document`, or a new document. */
async function plan(c: HostCollections, upload: Row): Promise<Planned[]> {
  const seen = new Set<string>();
  const out: Planned[] = [];
  for (const file of filesOf(upload.files)) {
    if (!file.name) throw new ActionRefusal(422, 'file_without_name', 'Each file needs its name.');
    const address = addressOf(file.name);
    const by = await holder(c, address);
    const document = by ? await c.read(DOCS, by) : null;
    if (by && !document) throw new ActionRefusal(409, 'address_taken', `${address} leads to a document you cannot open.`);
    // An older address of a document is still that document.
    const key = by ?? address;
    if (seen.has(key)) throw new ActionRefusal(422, 'same_name_twice', `${file.name} would be added twice. Take one out.`);
    seen.add(key);
    out.push({ file, address, ...(document ? { document } : {}) });
  }
  return out;
}

async function uploadOf(c: HostCollections, id: string): Promise<Row> {
  const upload = await c.read(UPLOADS, id);
  if (!upload) throw new ActionRefusal(404, 'upload_not_found', 'No such upload.');
  const many = filesOf(upload.files).length;
  if (many === 0) throw new ActionRefusal(422, 'no_files', 'Choose at least one file.');
  if (many > MOST) throw new ActionRefusal(422, 'too_many_files', `At most ${MOST} files at a time.`);
  return upload;
}

/** The upload is saved: show what it will do. */
export const checkUpload: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await plan(host.collections, await uploadOf(host.collections, id));
  return { view: 'cloud.documentsCheck', params: { id } };
};

export const previewUpload: ExtensionAction = async (input, host) => {
  const planned = await plan(host.collections, await uploadOf(host.collections, (input as { id: string }).id));
  return {
    rows: planned.map((p) => ({
      file_name: p.file.name,
      origin: p.document ? 'replaces' : 'new',
      title: p.document?.title ?? titleOf(p.file.name),
      name: p.document?.name ?? p.address,
    })),
  };
};

export const confirmUpload: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const c = host.collections;
  const upload = await uploadOf(c, id);
  // Once: a second press would make each file a version again.
  await c.update(UPLOADS, id, { added: true }, { expect: { added: [false] } });
  // Read again: another person may have added one of these since the list was shown.
  const planned = await plan(c, upload);
  for (const p of planned) {
    const file = await take(host, p.file.id);
    if (p.document) await replace(host, p.document, file);
    else await create(host, file, p.address, { title: titleOf(p.file.name), category_id: upload.category_id as string | null }, upload.publish === true);
  }
  return { view: 'cloud.home' };
};

/**
 * `GET /d/:name`: the document's fixed address, for a visitor. It gives no file:
 * it sends the visitor to the record's own, where the engine asks whether they
 * may read it. A name nobody has and a document not published answer alike.
 */
export const address: RouteHandler = async (_request, { params, host }) => {
  const own = host.own as Pick<HostCollections, 'list' | 'read'>;
  const id = await holder(own, String(params.name).toLowerCase());
  const doc = id ? await own.read(DOCS, id) : null;
  if (doc?.status !== 'published') return Response.json({ error: 'No such document.' }, { status: 404 });
  return new Response(null, {
    status: 302,
    headers: { location: `/api/data/${DOCS}/${id}/files/file`, 'cache-control': 'no-store' },
  });
};

export const libraryActions = {
  addDocument,
  replaceDocument,
  restoreDocument,
  publishDocument,
  withdrawDocument,
  renameDocument,
  checkUpload,
  previewUpload,
  confirmUpload,
};
export const libraryRoutes = { address };

/** Every night: an upload is a list of files to confirm, of no use a day later. */
const clearUploads: ExtensionJob = async (_input, host) => {
  const before = new Date(Date.now() - 86_400_000).toISOString();
  for (const old of await rows(host.collections, UPLOADS, { created_at: { lt: before } })) {
    await host.collections.delete(UPLOADS, String(old.id));
  }
};
export const libraryJobs = { clearUploads };
