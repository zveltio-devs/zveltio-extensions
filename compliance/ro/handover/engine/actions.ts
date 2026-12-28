// What the firm hands its outside accountant each month, prepared from the
// documents that are already here and downloaded as one file. Nothing is sent
// from here. The engine runs each action as its caller, through the data API,
// so the package holds what the caller may read.
import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { type Accounts, type Host, type Month, type Row, all, day, first, monthOf, ownParty, text } from './month.js';
import { handoverZip } from './package.js';

const C = 'accountant_handovers';
const NOTES = 'handover_notes';
/** More than a person reads one by one; the workbook has them all. */
const MAX_NOTES = 150;

const iso = (year: number, month: number, date: number) => new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);

async function company(host: Host) {
  const c = await first(host, 'company_profile');
  if (!c) throw new ActionRefusal(409, 'company_missing', 'Fill in the company details in Invoicing first: the files name the firm.');
  const own = ownParty(c);
  const cui = text(own.tax_id).toUpperCase().replace(/^RO|[\s.-]/g, '');
  if (!cui) throw new ActionRefusal(409, 'tax_code_missing', "Fill in the firm's tax code (CUI) in Invoicing, Company: SAGA tells sales from purchases by it.");
  return { own, cui };
}

/** The month as it is now: its counts and what to look at are kept on the hand-over, and `month` goes into the file. */
async function compute(host: Host, h: Row): Promise<{ row: Row; month: Month; firm: { name: string; cui: string } }> {
  const id = text(h.id);
  const { own, cui } = await company(host);
  const s = await first(host, 'handover_settings');
  const accounts: Accounts = { bank: text(s?.bank_account) || '5121', cash: text(s?.cash_account) || '5311', card: text(s?.card_account) || '5125' };
  const earlier = (await all(host, C, {})).filter((o) => day(o.period_start) < day(h.period_start));
  const month = await monthOf(host, own, accounts, day(h.period_start), day(h.period_end), earlier);
  for (const old of await all(host, NOTES, { handover_id: id })) await host.collections.delete(NOTES, text(old.id));
  for (const x of month.notes.slice(0, MAX_NOTES)) {
    await host.collections.insert(NOTES, {
      handover_id: id,
      note: x.note,
      document_date: x.date || null,
      document_number: x.number || null,
      partner: x.partner || null,
      amount: x.amount === undefined ? null : x.amount / 100,
    });
  }
  const row = await host.collections.update(C, id, {
    issued_count: month.issued.length,
    received_count: month.received.length,
    receipts_count: month.receipts.length,
    payments_count: month.payments.length,
    notes_count: month.notes.length,
    file_name: `contabil_${cui}_${day(h.period_start).slice(0, 7)}.zip`,
    prepared_at: new Date().toISOString(),
  });
  return { row, month, firm: { name: own.name, cui } };
}

async function load(host: Host, id: string): Promise<Row> {
  const h = await host.collections.read(C, id);
  if (!h) throw new ActionRefusal(404, 'handover_not_found', 'No such hand-over.');
  return h;
}

/** The hand-over of a month; the one a month already has is worked out again. */
const prepare: ExtensionAction = async (input, host) => {
  const { year, month } = input as { year: number; month: number };
  const from = iso(year, month, 1);
  if (from > todayIn(host.timezone)) throw new ActionRefusal(400, 'future_period', 'This month has not begun.');
  await company(host);
  const [known] = await all(host, C, { period_start: from });
  return (await compute(host, known ?? (await host.collections.insert(C, { period_start: from, period_end: iso(year, month + 1, 0) })))).row;
};

const refresh: ExtensionAction = async (input, host) => (await compute(host, await load(host, (input as { id: string }).id))).row;

/**
 * Hand the caller the package as a stored file of their own (ADR 0052): the
 * request's `$files.write` names it. It is made from the documents as they are
 * now, so what the screen counts is what the file holds.
 */
const download: ExtensionAction = async (input, host) => {
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const { row, month, firm } = await compute(host, await load(host, (input as { id: string }).id));
  const bytes = await handoverZip(month, firm, day(row.period_end));
  return { file: (await host.files.put(bytes, { contentType: 'application/zip' })).id };
};

const remove: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await load(host, id);
  await host.collections.delete(C, id);
  return { id };
};

export const handoverActions = { prepare, refresh, download, remove };
