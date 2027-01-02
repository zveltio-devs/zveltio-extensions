// The VAT return (D300) a person prepares, checks and files. It is worked out
// from the documents (`vat.ts`), kept as a draft with the documents behind each
// row, and downloaded as the XML that ANAF takes. Nothing is sent from here: a
// person files it in SPV and records that here. What was filed stays as it was;
// a document changed later corrects the next return.
import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { type Host, type Row, VAT_KINDS, all, bookedLines, day, load, money } from './actions.js';
import { type Amounts, type Kind, type Line, ROWS, type Waits, periodOf, returnRows, returnXml } from './d300.js';
import { boughtOf, installed, ratesFor } from './documents.js';
import { type FirmVat, toCents } from './entries.js';
import { type Noted, type Part, type Parts, corrections, noteParts, noteRates, purchaseParts, saleParts } from './vat.js';

const REPORTS = 'tax_reports';
const ADJUSTMENTS = 'tax_report_adjustments';
const NOTES = 'tax_report_notes';
const DETAILS = 'tax_details';
const FILED = ['submitted', 'accepted'];
/** More than a person reads one by one; the first ones say what is wrong. */
const MAX_NOTES = 150;
/** A negative sum of 5,000 lei or less is carried on, not given back (Cod fiscal art. 303 alin. (7)). */
const REFUND_OVER = 5000;
/** Each row is rounded to whole lei, so the books may differ by a few. */
const ROUNDING = 5;

const KINDS: Record<string, Kind> = { monthly: 'L', quarterly: 'T', semiannual: 'S', annual: 'A' };
const n = (v: unknown) => Number(v ?? 0);
const text = (v: unknown) => String(v ?? '').trim();
const first = async (host: Host, collection: string): Promise<Row | undefined> =>
  ((await host.collections.list(collection, { sort: 'created_at', order: 'asc', limit: 1, count: 'none' })).records as Row[])[0];

async function company(host: Host): Promise<Row> {
  const c = await installed(first(host, 'company_profile'));
  if (!c) throw new ActionRefusal(409, 'company_missing', 'Fill in the company details in Invoicing first: the return names the firm.');
  if (c.vat_payer === false) throw new ActionRefusal(409, 'not_vat_registered', 'The company details say that the firm is not registered for VAT, so it files no D300.');
  return c;
}

const by = (rows: Row[], key: string) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = text(r[key]);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
};

async function among(host: Host, collection: string, field: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...(await all(host, collection, { [field]: { in: ids.slice(i, i + 100) } })));
  return out;
}

/**
 * What every document adds to the returns, whatever its day: an earlier return
 * is compared with what its documents say now, and VAT on collection waits for years.
 *
 * ponytail: every document is read on each run; a mark per document of what was declared is the upgrade if a firm outgrows it.
 */
async function everyPart(host: Host): Promise<Parts> {
  const run = { host, rates: new Map<string, number | null>(), calls: 0 };
  const out: Parts = { parts: [], notes: [], waiting: [] };
  const take = (p: Parts) => {
    for (const x of p.parts) out.parts.push(x);
    out.notes.push(...p.notes);
    out.waiting.push(...p.waiting);
  };

  const invoices = (await installed(all(host, 'invoices', { status: { neq: 'draft' }, doc_type: { in: ['invoice', 'proforma'] } }))) ?? [];
  const received = by((await installed(all(host, 'invoice_payments', {}))) ?? [], 'invoice_id');
  const creditNotes = (await installed(all(host, 'credit_notes', { status: { in: ['issued', 'partially_applied', 'applied'] } }))) ?? [];
  const notesOf = by(creditNotes, 'original_invoice_id');
  const noteLines = by(await among(host, 'credit_note_lines', 'credit_note_id', creditNotes.map((c) => text(c.id))), 'credit_note_id');
  const ratesOf = (c: Row) => noteRates(noteLines.get(text(c.id)) ?? [], { subtotal: toCents(c.subtotal), vat: toCents(c.tax_amount) });
  // Goods or services matters only where the invoice charges no VAT.
  const untaxed = invoices.filter((i) => ['reverse_charge', 'exempt', 'non_taxable'].includes(text(i.vat_regime)));
  const lines = by(await among(host, 'invoice_lines', 'invoice_id', untaxed.map((i) => text(i.id))), 'invoice_id');
  const named = [...new Set([...lines.values()].flat().map((l) => text(l.product_id)).filter(Boolean))];
  const goods = new Set(((await installed(among(host, 'products', 'id', named))) ?? []).filter((p) => p.kind === 'product').map((p) => text(p.id)));

  for (const invoice of invoices) {
    const id = text(invoice.id);
    const payments = received.get(id) ?? [];
    const notes = notesOf.get(id) ?? [];
    const rateAt = await ratesFor(run, text(invoice.currency) || 'RON', payments.filter((p) => p.payment_method !== 'credit_note').map((p) => day(p.payment_date)));
    take(
      saleParts(
        {
          invoice,
          lines: (lines.get(id) ?? []).map((l) => ({ base: n(l.quantity) * n(l.unit_price), goods: goods.has(text(l.product_id)), advance: Boolean(l.advance) })),
          notes,
          payments,
          noteRates: new Map(notes.map((c) => [text(c.id), ratesOf(c)])),
        },
        rateAt,
      ),
    );
  }
  for (const c of notesOf.get('') ?? []) take(noteParts(c, ratesOf(c), await ratesFor(run, text(c.currency) || 'RON', [day(c.issue_date)])));

  // VAT booked by hand that says what it is for: a customs declaration, a day at the till. Its reversal takes it back on its own day.
  const byHand = await all(host, 'journal_lines', { vat_kind: { in: Object.keys(VAT_KINDS) } });
  const entries = new Map((await among(host, 'journal_entries', 'id', [...new Set(byHand.map((l) => text(l.entry_id)))])).map((e) => [text(e.id), e]));
  for (const l of byHand) {
    const e = entries.get(text(l.entry_id));
    const kind = VAT_KINDS[text(l.vat_kind)];
    if (!kind || !e || e.status === 'draft') continue;
    const net = toCents(l.debit) - toCents(l.credit);
    const vat = kind.on === '4427' ? -net : net;
    out.parts.push({ key: `journal_lines:${l.id}`, date: day(e.date), number: text(e.reference), partner: text(l.partner) || text(e.description).slice(0, 120), row: kind.row, base: Math.sign(vat) * toCents(l.vat_base), vat });
  }

  const bought = (await installed(all(host, 'purchase_invoices', { status: { in: ['approved', 'partially_paid', 'paid'] } }))) ?? [];
  const paid = by((await installed(all(host, 'purchase_payments', {}))) ?? [], 'invoice_id');
  const posted = new Map((await all(host, 'posted_documents', { kind: 'purchase' })).map((p) => [text(p.key), p]));
  const codes = new Map((await all(host, 'accounts', {})).map((a) => [text(a.id), text(a.code)]));
  const splits = by(await all(host, 'purchase_parts', {}), 'document_id');
  const c = await company(host);
  const now: FirmVat = c.vat_on_collection ? 'cash' : 'normal';
  for (const invoice of bought) {
    const payments = paid.get(text(invoice.id)) ?? [];
    const p = posted.get(`purchase_invoices:${invoice.id}`);
    const code = codes.get(text(p?.account_id));
    const rateAt = await ratesFor(run, text(invoice.currency) || 'RON', [day(invoice.issue_date), ...payments.map((x) => day(x.payment_date))]);
    take(purchaseParts({ invoice, payments, bought: boughtOf(p, splits.get(text(p?.id)) ?? [], codes) }, (p?.firm_vat as FirmVat | null) ?? now, rateAt, code ? { code, chosen: p?.to_check !== 'account' } : null));
  }
  return out;
}

const NAMELESS = { key: '', date: '', number: '', partner: '' };

/** The VAT accounts over the period, without the entry that closes them into what is owed. */
async function booked(host: Host, from: string, to: string): Promise<{ collected: number; deductible: number } | null> {
  const s = await first(host, 'posting_settings');
  if (!s?.post_from || day(s.post_from) > from) return null;
  const codes = new Map((await all(host, 'accounts', {})).map((a) => [text(a.id), text(a.code)]));
  const lines = await bookedLines(host, { from, to });
  const closing = new Set(lines.filter((l) => /^442[34]/.test(codes.get(text(l.account_id)) ?? '')).map((l) => l.entry_id));
  const sum = (code: string) =>
    lines.filter((l) => !closing.has(l.entry_id) && codes.get(text(l.account_id))?.startsWith(code)).reduce((s, l) => s + toCents(l.debit) - toCents(l.credit), 0);
  return { collected: -sum('4427'), deductible: sum('4426') };
}

const filedReturns = async (host: Host) =>
  (await all(host, REPORTS, { type: 'D300', status: { in: FILED } })).sort((a, b) => day(a.period_from).localeCompare(day(b.period_from)));

const months = (date: string, back: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back + 1, 1)).toISOString().slice(0, 10);
};

/** Work a draft out again from the documents, a person's adjustments and choices. */
async function compute(host: Host, report: Row): Promise<Row> {
  const id = text(report.id);
  const from = day(report.period_from);
  const to = day(report.period_to);
  const inside = (date: string) => date >= from && date <= to;
  const [every, filed, details, books] = [await everyPart(host), await filedReturns(host), await first(host, DETAILS), await booked(host, from, to)];

  // Only days that a filed return covers are compared: a month nobody filed is owed a return of its own.
  const covered = (date: string) => filed.some((f) => date >= day(f.period_from) && date <= day(f.period_to));
  const declared = filed.flatMap((f) => (Array.isArray(f.documents) ? (f.documents as Part[]) : []));
  const late = filed.length ? corrections(every.parts.filter((p) => covered(p.date)), declared) : [];
  const parts = [...every.parts.filter((p) => inside(p.date)), ...late];

  const notes: { note: string; date: string; number: string; partner: string; amount: number }[] = every.notes.filter((x: Noted) => inside(x.date));
  for (const p of late.filter((x) => x.row)) notes.push({ ...p, note: 'late', amount: p.vat || p.base });

  const before = filed.filter((f) => day(f.period_to) < from).at(-1);
  if (before && new Date(Date.parse(`${day(before.period_to)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) !== from) {
    notes.unshift({ ...NAMELESS, note: 'previous_missing', date: day(before.period_to), amount: 0 });
  }
  if (before && n(before.to_pay) > 0 && report.unpaid_vat == null) notes.unshift({ ...NAMELESS, note: 'previous_balance', amount: toCents(before.to_pay) });

  const adjustments = (await all(host, ADJUSTMENTS, { report_id: id })).map((a) => ({ row: text(a.row), base: n(a.base), vat: n(a.vat) }));
  const proRata = report.pro_rata == null ? n(details?.pro_rata ?? 100) : n(report.pro_rata);
  const rows = returnRows({
    parts,
    adjustments,
    proRata,
    unpaid: Math.round(n(report.unpaid_vat)),
    carried: Math.round(report.carried_vat == null ? (before && before.refund !== true ? n(before.to_recover) : 0) : n(report.carried_vat)),
  });
  const at = (row: string) => rows[row] as Amounts;
  if (books) {
    // The books hold on 4426 only what is taken back.
    const lost = money(parts.reduce((s, p) => s + (p.row === '31' ? p.vat : 0), 0));
    const off = Math.max(Math.abs(money(books.collected) - at('19').vat), Math.abs(money(books.deductible) - at('30').vat - lost));
    if (off > ROUNDING) notes.unshift({ ...NAMELESS, note: 'books_differ', amount: toCents(off) });
  }

  const recent = months(to, 6);
  const waits = (side: string): Waits => {
    const w = { base: 0, vat: 0, recentBase: 0, recentVat: 0 };
    for (const x of every.waiting.filter((y) => y.side === side)) {
      for (const m of x.moves.filter((y) => y.date <= to)) {
        w.base += m.base;
        w.vat += m.vat;
        if (x.date >= recent) {
          w.recentBase += m.base;
          w.recentVat += m.vat;
        }
      }
    }
    return w;
  };

  for (const old of await all(host, NOTES, { report_id: id })) await host.collections.delete(NOTES, text(old.id));
  for (const x of notes.slice(0, MAX_NOTES)) {
    await host.collections.insert(NOTES, {
      report_id: id,
      note: x.note,
      document_date: x.date || null,
      document_number: x.number || null,
      partner: x.partner || null,
      amount: x.amount ? money(x.amount) : null,
    });
  }
  const saved: Line[] = Object.entries(rows)
    .filter(([row, a]) => a.base || a.vat || ['19', '30', '35', '44', '45'].includes(row))
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([row, a]) => ({ row, label: ROWS[row]?.label ?? '', ...a }));
  return host.collections.update(
    REPORTS,
    id,
    {
      status: 'draft',
      pro_rata: proRata,
      refund: report.refund === true && at('45').vat > REFUND_OVER,
      collected: at('19').vat,
      deducted: at('35').vat,
      to_pay: at('44').vat,
      to_recover: at('45').vat,
      books_collected: books ? money(books.collected) : null,
      books_deductible: books ? money(books.deductible) : null,
      notes_count: notes.length,
      rows: saved,
      documents: parts,
      waiting: { sales: waits('sales'), purchases: waits('purchases') },
      // A file downloaded before is no longer this return.
      xml_content: null,
      file_name: null,
    },
    { expect: { status: ['draft'] } },
  );
}

async function draft(host: Host, id: string): Promise<Row> {
  const r = await load(host, REPORTS, id, 'return');
  if (r.type !== 'D300') throw new ActionRefusal(409, 'not_a_d300', 'This is not a VAT return.');
  if (r.status !== 'draft') throw new ActionRefusal(409, 'return_filed', 'A return that was filed stays as it is; correct it in the next one.');
  return r;
}

/** The return of a period, as a draft; one already begun is worked out again. */
const generateD300: ExtensionAction = async (input, host) => {
  const d = input as { year: number; month: number; kind?: string };
  await company(host);
  const kind = d.kind || text((await first(host, DETAILS))?.return_kind) || 'monthly';
  const code = KINDS[kind] as Kind;
  const period = periodOf(code, d.year, d.month);
  if (!period) throw new ActionRefusal(400, 'bad_period', 'A quarterly return is for months 3, 6, 9 and 12 (or 2, 5, 8 and 11 after an intra-Community purchase), a half-yearly one for 6 and 12, a yearly one for 12.');
  if (period.from < '2026-01-01') throw new ActionRefusal(409, 'older_form', 'The form in use since January 2026 is the one made here; an earlier period has another.');
  if (period.from > todayIn(host.timezone)) throw new ActionRefusal(400, 'future_period', 'This period has not begun.');
  const same = (await all(host, REPORTS, { type: 'D300', status: { in: ['draft', ...FILED] } })).filter((r) => day(r.period_from) <= period.to && day(r.period_to) >= period.from);
  if (same.some((r) => FILED.includes(text(r.status)))) throw new ActionRefusal(409, 'already_filed', 'A return that covers this period was filed; what changed since goes into the next one.');
  const begun = same.find((r) => day(r.period_from) === period.from && day(r.period_to) === period.to);
  const report =
    begun ??
    (await host.collections.insert(REPORTS, { type: 'D300', kind, period_from: period.from, period_to: period.to }));
  return compute(host, report);
};

const recalculateD300: ExtensionAction = async (input, host) => compute(host, await draft(host, (input as { id: string }).id));

/** What the documents do not say: refund, balances, pro-rata, and the goods the form asks about. */
const setD300Options: ExtensionAction = async (input, host) => {
  const { id, ...options } = input as Row & { id: string };
  await draft(host, id);
  const given = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const done = await compute(host, await host.collections.update(REPORTS, id, given, { expect: { status: ['draft'] } }));
  if (options.refund === true && done.refund !== true) throw new ActionRefusal(409, 'refund_too_small', `A refund is asked for over ${REFUND_OVER} lei (row 45).`);
  return done;
};

const adjustD300: ExtensionAction = async (input, host) => {
  const d = input as { id: string; row: string; base?: number; vat?: number; reason: string };
  const report = await draft(host, d.id);
  // The manifest lists the rows that can be changed.
  const row = ROWS[d.row]!;
  if (!d.base && !d.vat) throw new ActionRefusal(400, 'nothing_to_add', 'Give the base, the VAT, or both.');
  if ((d.base && !row.base) || (d.vat && !row.vat)) throw new ActionRefusal(400, 'no_such_column', `Row ${d.row} has only ${row.base ? 'a base' : 'VAT'}.`);
  await host.collections.insert(ADJUSTMENTS, { report_id: d.id, row: d.row, base: d.base ?? 0, vat: d.vat ?? 0, reason: d.reason });
  return compute(host, report);
};

const removeAdjustment: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const a = await load(host, ADJUSTMENTS, id, 'adjustment');
  const report = await draft(host, text(a.report_id));
  await host.collections.delete(ADJUSTMENTS, id);
  return compute(host, report);
};

const d300Rows: ExtensionAction = async (input, host) => {
  const r = await load(host, REPORTS, (input as { id: string }).id, 'return');
  return { rows: Array.isArray(r.rows) ? r.rows : [] };
};

/** The documents behind each row: the sales and purchases journals of the period. */
const d300Documents: ExtensionAction = async (input, host) => {
  const r = await load(host, REPORTS, (input as { id: string }).id, 'return');
  const parts = (Array.isArray(r.documents) ? (r.documents as Part[]) : []).filter((p) => p.row);
  return {
    rows: parts
      .sort((a, b) => Number(a.row) - Number(b.row) || a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
      .map((p) => ({ row: `${p.row}. ${ROWS[p.row]?.label ?? ''}`, document_date: p.date, document_number: p.number, partner: p.partner, base: money(p.base), vat: money(p.vat) })),
  };
};

/** The XML that ANAF takes, as a file of the caller. The same bytes are kept: they are what was filed. */
const downloadD300: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const report = await load(host, REPORTS, id, 'return');
  let xml = report.xml_content;
  if (report.status === 'draft') {
    const c = await company(host);
    const t = await first(host, DETAILS);
    const cui = text(c.tax_id).replace(/^RO/i, '').replace(/\s/g, '');
    const address = [c.address, c.city, c.county].map(text).filter(Boolean).join(', ');
    const needs: [string, unknown, RegExp][] = [
      ['the tax code', cui, /^[1-9]\d{1,9}$/],
      ['the address', address, /./],
      ['the bank', text(c.bank), /./],
      ['the account (IBAN)', text(c.iban), /./],
      ["the declarant's last name", text(t?.last_name), /./],
      ["the declarant's first name", text(t?.first_name), /./],
      ["the declarant's role", text(t?.role), /./],
      ['the CAEN code of the main activity (four digits)', text(t?.caen), /^\d{4}$/],
    ];
    const missing = needs.filter(([, v, ok]) => !ok.test(String(v))).map(([what]) => what);
    if (missing.length) throw new ActionRefusal(409, 'details_missing', `The return still needs ${missing.join(', ')}: fill in the company details in Invoicing and the details for returns here.`);
    const to = day(report.period_to);
    const rows: Record<string, Amounts> = Object.fromEntries(Object.keys(ROWS).map((row) => [row, { base: 0, vat: 0 }]));
    for (const l of (report.rows as Line[] | null) ?? []) rows[l.row] = { base: n(l.base), vat: n(l.vat) };
    const waiting = report.waiting as { sales: Waits; purchases: Waits };
    xml = returnXml({
      kind: KINDS[text(report.kind)] as Kind,
      year: Number(to.slice(0, 4)),
      month: Number(to.slice(5, 7)),
      declarant: {
        last_name: text(t?.last_name),
        first_name: text(t?.first_name),
        role: text(t?.role),
        cui,
        name: text(c.legal_name) || text(c.name),
        address,
        phone: text(c.phone) || undefined,
        email: text(c.email) || undefined,
        bank: text(c.bank),
        iban: text(c.iban),
        caen: text(t?.caen),
      },
      rows,
      proRata: n(report.pro_rata ?? 100),
      refund: report.refund === true,
      grain: report.grain === true,
      phones: report.phones === true,
      chips: report.chips === true,
      consoles: report.consoles === true,
      ...waiting,
    });
    await host.collections.update(REPORTS, id, { xml_content: xml, file_name: `D300_${cui}_${to.slice(0, 7)}.xml` }, { expect: { status: ['draft'] } });
  }
  if (typeof xml !== 'string') throw new ActionRefusal(404, 'no_file', 'This return has no file.');
  const stored = await host.files.put(new TextEncoder().encode(xml), { contentType: 'application/xml' });
  return { file: stored.id };
};

/** A person filed it: from here on it is what was declared. */
const recordD300Filing: ExtensionAction = async (input, host) => {
  const { id, anaf_ref } = input as { id: string; anaf_ref?: string };
  const r = await draft(host, id);
  if (!r.xml_content) throw new ActionRefusal(409, 'not_downloaded', 'Download the file first: what is recorded as filed is that file.');
  return host.collections.update(REPORTS, id, { status: 'submitted', submitted_at: new Date().toISOString(), anaf_ref: anaf_ref || null }, { expect: { status: ['draft'] } });
};

const recordD300Answer: ExtensionAction = async (input, host) => {
  const { id, answer, anaf_ref } = input as { id: string; answer: string; anaf_ref?: string };
  const r = await load(host, REPORTS, id, 'return');
  if (r.status !== 'submitted') throw new ActionRefusal(409, 'return_not_filed', 'Only a filed return has an answer.');
  return host.collections.update(REPORTS, id, { status: answer, ...(anaf_ref ? { anaf_ref } : {}) }, { expect: { status: ['submitted'] } });
};

const deleteD300: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await draft(host, id);
  await host.collections.delete(REPORTS, id);
  return { id };
};

export const returnActions: Record<string, ExtensionAction> = {
  generateD300,
  recalculateD300,
  setD300Options,
  adjustD300,
  removeAdjustment,
  d300Rows,
  d300Documents,
  downloadD300,
  recordD300Filing,
  recordD300Answer,
  deleteD300,
};
