// The D406 a person prepares, checks and files. It is worked out from the
// ledger of `finance/accounting` and the documents behind it (`books.ts`), kept
// with what a person should look at first, and downloaded as the XML that ANAF
// takes. Nothing is sent from here: a person signs and files it, and records
// that here. The engine runs each action as its caller, through the data API,
// so what goes into the file is what the caller may read.
import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { type Note, type Records, booksOf, cents } from './books.js';
import { type Basis, type Row, basisOf, cuiOf, day, inChart, text } from './codes.js';
import { assetsXml, d406Xml, stocksXml } from './d406.js';
import { assetsOf, balancesOf, stocksOf } from './registers.js';

type Host = Parameters<ExtensionAction>[1];

const C = 'saft_exports';
const FILES = 'saft_files';
const NOTES = 'saft_notes';
const PAGE = 500;
/** More than a person reads one by one; the first ones say what is wrong. */
const MAX_NOTES = 150;
const NAMED: Record<string, (from: string, to: string) => string> = {
  quarterly: (from) => `${from.slice(0, 7)}_T`,
  assets: (from) => `${from.slice(0, 4)}_active`,
  stocks: (from, to) => `${from}_${to}_stocuri`,
};

async function all(host: Host, collection: string, filter: Row): Promise<Row[]> {
  const out: Row[] = [];
  for (let after = ''; ; after = text(out.at(-1)?.id)) {
    // From the last one on, not by page number: a page deep in a long ledger costs what the first does.
    const from = after && !('id' in filter) ? { ...filter, id: { gt: after } } : filter;
    const page = from === filter ? out.length / PAGE + 1 : 1;
    const { records } = await host.collections.list(collection, { filter: from, limit: PAGE, page, sort: 'id', order: 'asc', count: 'none' });
    if (!Array.isArray(records)) throw new Error(`The data API listed ${collection} without records.`);
    out.push(...records);
    if (records.length < PAGE) return out;
  }
}

/** `all` of an extension that may not be installed: none then. */
async function installed(read: Promise<Row[]>): Promise<Row[]> {
  try {
    return await read;
  } catch (err) {
    if ((err as { status?: number }).status === 404) return [];
    throw err;
  }
}

async function among(host: Host, collection: string, field: string, values: Iterable<string>): Promise<Row[]> {
  const ids = [...new Set(values)].filter(Boolean);
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...(await installed(all(host, collection, { [field]: { in: ids.slice(i, i + 100) } }))));
  return out;
}

/** The lines of the ledger's entries: read whole and in order, which takes fewer requests than asking for them by entry. */
async function linesOf(host: Host, entries: Row[]): Promise<Row[]> {
  const ids = new Set(entries.map((e) => text(e.id)));
  return (await all(host, 'journal_lines', {})).filter((l) => ids.has(text(l.entry_id)));
}

const first = async (host: Host, collection: string): Promise<Row | undefined> =>
  ((await host.collections.list(collection, { sort: 'created_at', order: 'asc', limit: 1, count: 'none' })).records as Row[])[0];

const byId = (rows: Row[]) => new Map(rows.map((r) => [text(r.id), r]));
const grouped = (rows: Row[], key: (r: Row) => string) => {
  const m = new Map<string, Row[]>();
  for (const r of rows.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return m;
};

const iso = (year: number, month: number, date: number) => new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);

/** The firm as the header names it; refused while something the file must have is missing. */
async function company(host: Host) {
  let c: Row | undefined;
  try {
    c = await first(host, 'company_profile');
  } catch (err) {
    if ((err as { status?: number }).status !== 404) throw err;
  }
  if (!c) throw new ActionRefusal(409, 'company_missing', 'Fill in the company details in Invoicing first: the file names the firm.');
  const t = await first(host, 'tax_details');
  const cui = cuiOf(c.tax_id);
  const needs: [string, unknown][] = [
    ['a valid tax code (CUI)', cui],
    ['the town', text(c.city)],
    ['the phone', text(c.phone)],
    ["the contact's last name", text(t?.last_name)],
    ["the contact's first name", text(t?.first_name)],
  ];
  const missing = needs.filter(([, v]) => !v).map(([what]) => what);
  if (missing.length) throw new ActionRefusal(409, 'details_missing', `The file still needs ${missing.join(', ')}: fill in the company details in Invoicing and the details for returns in Accounting.`);
  const basis = basisOf(t?.chart);
  return {
    vat: c.vat_payer !== false,
    basis,
    kind: text(t?.return_kind),
    header: {
      cui: cui as string,
      name: text(c.legal_name) || text(c.name),
      address: text(c.address),
      city: text(c.city),
      county: text(c.county),
      country: (text(c.country) || 'RO').toUpperCase(),
      first_name: text(t?.first_name),
      last_name: text(t?.last_name),
      phone: text(c.phone),
      email: text(c.email) || undefined,
      // A non-profit registered for VAT has a value of its own.
      basis: basis === 'ONG' && c.vat_payer !== false ? 'ONGE' : basis,
      iban: text(c.iban).replace(/\s/g, '').toUpperCase() || undefined,
    },
  };
}

/**
 * Everything the file is worked out from, and the notes that only the raw
 * records can give: what is not booked, and what waits for a person.
 *
 * The whole ledger up to the period is read for the opening balances, so that an entry added late to
 * an earlier year is in them: 6 seconds for 50,000 entries (measured 2027-01-01).
 */
async function records(host: Host, own: string, from: string, to: string): Promise<{ records: Records; notes: Note[] }> {
  const upTo = (await all(host, 'journal_entries', {})).filter((e) => day(e.date) <= to);
  const entries = upTo.filter((e) => e.status === 'posted' || e.status === 'voided');
  const lines = await linesOf(host, entries);
  const accounts = await all(host, 'accounts', {});
  const known = byId(accounts);
  if (lines.some((l) => !known.has(text(l.account_id)))) throw new ActionRefusal(422, 'account_not_readable', 'Some lines post to accounts you may not read, so the file would not be whole.');
  const posted = await all(host, 'posted_documents', {});
  const invoices = await installed(all(host, 'invoices', { status: { neq: 'draft' } }));
  const creditNotes = await installed(all(host, 'credit_notes', { status: { neq: 'draft' } }));
  const purchases = await installed(all(host, 'purchase_invoices', {}));

  // The lines of the documents that the period's entries are of; an entry taken back is found by its number.
  const inside = (d: unknown) => day(d) >= from && day(d) <= to;
  const now = entries.filter((e) => inside(e.date));
  const ids = new Set(now.map((e) => text(e.id)));
  const numbers = new Set(now.map((e) => text(e.reference).replace(/^VOID-/, '')).filter(Boolean));
  const touched = posted.filter((p) => ids.has(text(p.entry_id)) || numbers.has(text(p.document_number)));
  const of = (collection: string, field: 'root' | 'key') =>
    touched.map((p) => text(p[field]).split(':') as [string, string]).filter(([c]) => c === collection).map(([, id]) => id);
  const soldLines = await among(host, 'invoice_lines', 'invoice_id', of('invoices', 'root'));
  const noteLines = await among(host, 'credit_note_lines', 'credit_note_id', of('credit_notes', 'key'));
  const boughtLines = await among(host, 'purchase_lines', 'invoice_id', of('purchase_invoices', 'root'));
  const divided = await among(host, 'purchase_parts', 'document_id', touched.filter((p) => p.kind === 'purchase').map((p) => text(p.id)));
  const keys = new Map(touched.map((p) => [text(p.id), text(p.key)]));
  const received = await among(host, 'invoice_payments', 'id', of('invoice_payments', 'key'));
  const paid = await among(host, 'purchase_payments', 'id', of('purchase_payments', 'key'));
  const loose = creditNotes.filter((n) => !n.original_invoice_id).map((n) => text(n.client_id));

  const notes: Note[] = [];
  const about = (d: Row): Omit<Note, 'note'> => ({ date: day(d.issue_date), number: text(d.number), partner: text(d.client_name ?? d.supplier_name), amount: cents(d.total) });
  const row = new Map(posted.map((p) => [text(p.key), p]));
  for (const [collection, docs] of [
    ['invoices', invoices.filter((i) => i.doc_type === 'invoice' && i.status !== 'cancelled')],
    ['credit_notes', creditNotes],
    ['purchase_invoices', purchases.filter((i) => ['approved', 'partially_paid', 'paid', 'received'].includes(text(i.status)))],
  ] as const) {
    for (const d of docs) if (inside(d.issue_date) && !row.get(`${collection}:${d.id}`)?.entry_id) notes.push({ note: 'not_posted', ...about(d) });
  }
  for (const p of posted) {
    if (!inside(p.document_date)) continue;
    const it = { date: day(p.document_date), number: text(p.document_number), partner: text(p.partner), amount: cents(p.amount) };
    if (p.status === 'problem' && ['receipt', 'payment', 'revaluation', 'cost_of_goods', 'till', 'expenses', 'payroll'].includes(text(p.kind))) notes.push({ note: 'not_posted', ...it });
    else if (p.to_check) notes.push({ note: 'posting_check', ...it });
  }
  for (const e of upTo) if (e.status === 'draft' && inside(e.date)) notes.push({ note: 'drafts', date: day(e.date), number: text(e.reference), partner: text(e.description).slice(0, 120) });

  return {
    notes,
    records: {
      from,
      to,
      own,
      accounts,
      entries,
      lines,
      posted,
      purposes: new Map((await all(host, 'posting_accounts', {})).map((a) => [text(a.purpose), text(a.account_id)])),
      invoices: byId(invoices),
      creditNotes: byId(creditNotes),
      purchases: byId(purchases),
      documentLines: new Map([
        ...grouped(soldLines, (l) => `invoices:${l.invoice_id}`),
        ...grouped(noteLines, (l) => `credit_notes:${l.credit_note_id}`),
        ...grouped(boughtLines, (l) => `purchase_invoices:${l.invoice_id}`),
      ]),
      parts: grouped(divided, (p) => keys.get(text(p.document_id)) as string),
      paid: new Map([...received.map((p) => [`invoice_payments:${p.id}`, p] as const), ...paid.map((p) => [`purchase_payments:${p.id}`, p] as const)]),
      products: byId(await among(host, 'products', 'id', [...soldLines, ...boughtLines].map((l) => text(l.product_id)))),
      partners: byId(await among(host, 'partners', 'id', [...loose, ...lines.map((l) => text(l.partner_id)).filter(Boolean)])),
    },
  };
}

type Company = Awaited<ReturnType<typeof company>>;
type Maker = (host: Host, c: Company, from: string, to: string) => Promise<Made>;
interface Made {
  xml: string;
  notes: Note[];
  counts: Row;
}

/** What is booked up to the end of a period, for a file that says balances alone. */
async function ledger(host: Host, own: string, from: string, to: string) {
  const entries = (await all(host, 'journal_entries', {})).filter((e) => day(e.date) <= to && (e.status === 'posted' || e.status === 'voided'));
  const lines = await linesOf(host, entries);
  const accounts = await all(host, 'accounts', {});
  return { accounts, balances: balancesOf({ from, to, own, accounts, entries, lines }) };
}

const unknownAccounts = (balances: { account: string; name: string }[], basis: Basis): Note[] =>
  balances.filter((a) => !inChart(a.account, basis)).map((a) => ({ note: 'account_code', number: a.account, partner: a.name }));

/** The assets of a year, from the register of `operations/assets`. */
async function makeAssets(host: Host, c: Company, from: string, to: string): Promise<Made> {
  const assets = await installed(all(host, 'assets', {}));
  if (!assets.length) throw new ActionRefusal(409, 'no_assets', 'The register of Fixed Assets is empty: there is no file to make.');
  const { accounts, balances } = await ledger(host, `00${c.header.cui}`, from, to);
  const books = assetsOf({
    basis: c.basis,
    from,
    to,
    accounts,
    balances,
    assets,
    depreciation: await all(host, 'asset_depreciation', { period_date: { lte: to } }),
    revaluations: await all(host, 'asset_revaluations', { revaluation_date: { lte: to } }),
    transfers: await all(host, 'asset_transfers', { transfer_date: { gte: from, lte: to } }),
  });
  return {
    xml: assetsXml({ company: c.header, from, to, created: todayIn(host.timezone), books }),
    notes: [...unknownAccounts(balances, c.basis), ...books.notes],
    counts: { entries_count: books.moves.length },
  };
}

/** The stocks of a period, from the movements of `operations/inventory`. */
async function makeStocks(host: Host, c: Company, from: string, to: string): Promise<Made> {
  const own = `00${c.header.cui}`;
  const found = (await installed(all(host, 'stock_movements', {}))).map((m) => ({ ...m, date: todayIn(host.timezone, new Date(String(m.created_at))) }) as Row & { date: string });
  const moves = found.filter((m) => m.date <= to).sort((a, b) => text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id)));
  if (!moves.length) throw new ActionRefusal(409, 'no_stock', 'Nothing moved in Inventory up to the end of this period: there is no file to make.');
  const { accounts, balances } = await ledger(host, own, from, to);
  const products = await among(host, 'products', 'id', moves.map((m) => text(m.product_id)));
  const kept = (await all(host, 'posting_accounts', { purpose: 'stock' }))[0]?.account_id;
  const orderLines = byId(await among(host, 'purchase_order_lines', 'id', moves.filter((m) => m.date >= from).map((m) => text(m.po_line_id))));
  const orders = byId(await among(host, 'purchase_orders', 'id', [...orderLines.values()].map((l) => text(l.po_id))));
  const partners = byId(await among(host, 'partners', 'id', [...orders.values()].map((o) => text(o.supplier_id))));
  const items = await among(host, 'stock_items', 'product_id', products.map((p) => text(p.id)));
  const books = stocksOf({
    from,
    own,
    balances,
    account: text(byId(accounts).get(text(kept))?.code).replace(/\D/g, '') || '371',
    moves,
    products: byId(products),
    warehouses: byId(await all(host, 'warehouses', {})),
    costs: new Map(items.map((i) => [text(i.product_id), Number(i.avg_cost ?? i.cost_price ?? 0)])),
    supplierOf: (m) => partners.get(text(orders.get(text(orderLines.get(text(m.po_line_id))?.po_id))?.supplier_id)),
  });
  if (!books.stock.length) throw new ActionRefusal(409, 'no_stock', 'There was no stock in this period: there is no file to make.');
  return {
    xml: stocksXml({ company: c.header, from, to, created: todayIn(host.timezone), books }),
    notes: [...unknownAccounts(balances, c.basis), ...books.notes],
    counts: { entries_count: books.moves.length },
  };
}

/** What each period files: the ledger, and the documents behind it. */
const makeBooks =
  (quarterly: boolean): Maker =>
  async (host, c, from, to) => {
    const read = await records(host, `00${c.header.cui}`, from, to);
    if (!read.records.entries.length) throw new ActionRefusal(409, 'nothing_booked', 'Nothing is booked up to the end of this period. Start posting documents in Accounting first.');
    const books = booksOf({ ...read.records, basis: c.basis });
    return {
      xml: d406Xml({ company: c.header, quarterly, from, to, created: todayIn(host.timezone), books }),
      notes: [...read.notes, ...books.notes],
      counts: { entries_count: books.journals.flatMap((j) => j.entries).length, sales_count: books.sales.length, purchases_count: books.purchases.length, payments_count: books.payments.length },
    };
  };

/** Work a draft out again: its file, its counts and what to look at. */
async function compute(host: Host, exp: Row, make: Maker): Promise<Row> {
  const id = text(exp.id);
  const from = day(exp.period_start);
  const to = day(exp.period_end);
  const c = await company(host);
  const { xml, notes, counts } = await make(host, c, from, to);

  // The XML lives in `saft_files`, one row per export, so listing exports does not carry it.
  const [file] = await all(host, FILES, { export_id: id });
  if (file) await host.collections.update(FILES, text(file.id), { xml });
  else await host.collections.insert(FILES, { export_id: id, xml });
  for (const old of await all(host, NOTES, { export_id: id })) await host.collections.delete(NOTES, text(old.id));
  for (const x of notes.slice(0, MAX_NOTES)) {
    await host.collections.insert(NOTES, {
      export_id: id,
      note: x.note,
      document_date: x.date || null,
      document_number: x.number || null,
      partner: x.partner || null,
      amount: x.amount ? x.amount / 100 : null,
    });
  }
  return host.collections.update(
    C,
    id,
    {
      ...counts,
      notes_count: notes.length,
      file_name: `D406_${c.header.cui}_${NAMED[text(exp.kind)]?.(from, to) ?? from.slice(0, 7)}.xml`,
    },
    { expect: { status: ['draft'] } },
  );
}

async function load(host: Host, id: string): Promise<Row> {
  const exp = await host.collections.read(C, id);
  if (!exp) throw new ActionRefusal(404, 'export_not_found', 'No such file.');
  return exp;
}
async function draft(host: Host, id: string): Promise<Row> {
  const exp = await load(host, id);
  if (exp.status !== 'draft') throw new ActionRefusal(409, 'export_filed', 'A file that was filed stays as it is; make another one for the period to correct it.');
  return exp;
}

/** The file of a month or a quarter; one begun and not filed is worked out again, and one filed is corrected by a new one. */
const generate: ExtensionAction = async (input, host) => {
  const { year, month, ...d } = input as { year: number; month: number; kind?: string };
  const c = await company(host);
  // The file follows the VAT return; a firm that is not registered for VAT files each quarter.
  const kind = d.kind || (c.vat && (!c.kind || c.kind === 'monthly') ? 'monthly' : 'quarterly');
  if (kind === 'quarterly' && month % 3) throw new ActionRefusal(400, 'bad_period', 'A quarterly file is for months 3, 6, 9 and 12.');
  const from = iso(year, kind === 'quarterly' ? month - 2 : month, 1);
  const to = iso(year, month + 1, 0);
  if (from > todayIn(host.timezone)) throw new ActionRefusal(400, 'future_period', 'This period has not begun.');
  return begin(host, kind, from, to, makeBooks(kind === 'quarterly'));
};

/** The same file again while it is a draft, else a new one. */
async function begin(host: Host, kind: string, from: string, to: string, make: Maker): Promise<Row> {
  const same = (e: Row) => day(e.period_start) === from && day(e.period_end) === to && (['assets', 'stocks'].includes(kind) ? e.kind === kind : !['assets', 'stocks'].includes(text(e.kind)));
  const begun = (await all(host, C, { status: 'draft' })).find(same);
  return compute(host, begun ?? (await host.collections.insert(C, { kind, period_start: from, period_end: to, status: 'draft' })), make);
}

/** The file of the firm's assets, once a year. */
const generateAssets: ExtensionAction = async (input, host) => {
  const { year } = input as { year: number };
  if (iso(year, 1, 1) > todayIn(host.timezone)) throw new ActionRefusal(400, 'future_period', 'This period has not begun.');
  return begin(host, 'assets', iso(year, 1, 1), iso(year, 12, 31), makeAssets);
};

/** The file of the firm's stocks, for the days ANAF asks about. */
const generateStocks: ExtensionAction = async (input, host) => {
  const { from, to } = input as { from: string; to: string };
  if (from > to) throw new ActionRefusal(400, 'bad_period', 'The period ends before it begins.');
  if (from > todayIn(host.timezone)) throw new ActionRefusal(400, 'future_period', 'This period has not begun.');
  return begin(host, 'stocks', from, to, makeStocks);
};

const refresh: ExtensionAction = async (input, host) => {
  const exp = await draft(host, (input as { id: string }).id);
  return compute(host, exp, exp.kind === 'assets' ? makeAssets : exp.kind === 'stocks' ? makeStocks : makeBooks(exp.kind === 'quarterly'));
};

/**
 * Hand the caller the XML as a stored file of their own (ADR 0052): the
 * request's `$files.write` names it, and the result `{ file }` is what a front
 * end offers to save. Nothing is worked out again.
 */
const download: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const [file] = await all(host, FILES, { export_id: id });
  if (typeof file?.xml !== 'string') throw new ActionRefusal(404, 'not_generated', 'This file has not been made yet.');
  const stored = await host.files.put(new TextEncoder().encode(file.xml), { contentType: 'application/xml' });
  return { file: stored.id };
};

/** A person filed it: from here on it is what was declared. */
const recordFiling: ExtensionAction = async (input, host) => {
  const { id, anaf_ref } = input as { id: string; anaf_ref?: string };
  await draft(host, id);
  return host.collections.update(C, id, { status: 'filed', filed_at: new Date().toISOString(), anaf_ref: anaf_ref || null }, { expect: { status: ['draft'] } });
};

const remove: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await draft(host, id);
  await host.collections.delete(C, id);
  return { id };
};

export const saftActions = { generate, generateAssets, generateStocks, refresh, download, recordFiling, remove };
