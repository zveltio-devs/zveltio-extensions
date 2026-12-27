import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';

// What the asset register does beyond plain edits, as actions
// (`POST /ext/operations/assets/actions/<name>`). The engine runs each as the
// caller, inside the request transaction, through the data API
// (`host.collections`): a refusal rolls back everything the action wrote.
// An asset's cost, life, method, value, location and disposal, its
// depreciation schedule, revaluations and transfers are written only here
// (`writtenBy`); its name, code, serial, maintenance and insurance are plain
// edits through `/api/data`. A depreciation is posted to the ledger
// through accounting's `createEntry` and `postEntry` (`host.actions.run`,
// manifest `calls`), in the same transaction. Who may do what is the engine's
// rules on these collections, not this file's.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const ASSETS = 'assets';
const SCHEDULE = 'asset_depreciation';
const TRIES = 5;
/** Rows asked for at once; the data API gives at most 500. */
const PAGE = 500;

const n = (v: unknown) => Number(v ?? 0);
const round2 = (v: number) => Math.round(v * 100) / 100;
const busy = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';
/** A `date` may come back as an ISO timestamp; the day is what counts. */
const day = (v: unknown) => String(v).slice(0, 10);

async function load(host: Host, id: string) {
  const row = await host.collections.read(ASSETS, id);
  if (!row) throw new ActionRefusal(404, 'asset_not_found', 'No such asset.');
  return row;
}

async function active(host: Host, id: string) {
  const a = await load(host, id);
  if (a.status !== 'active') throw new ActionRefusal(409, 'asset_disposed', 'The asset is disposed.');
  return a;
}

/**
 * Write `change(asset)` only if nobody changed the asset's value, depreciation,
 * location or status since it was read: a posting and a revaluation at once
 * cannot both start from the same value.
 */
async function change(host: Host, id: string, patch: (a: Row) => Row) {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const a = await active(host, id);
    try {
      return await host.collections.update(ASSETS, id, patch(a), {
        expect: {
          status: ['active'],
          current_value: [String(a.current_value)],
          accumulated_depreciation: [String(a.accumulated_depreciation)],
          location: [(a.location as string | null) ?? null],
        },
      });
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw new ActionRefusal(409, 'asset_busy', 'The asset is being changed by other requests; try again.');
}

/** A posted journal entry in accounting, run by the engine in this transaction. */
async function post(host: Host, entry: { date: string; description: string; reference: string; lines: Row[] }) {
  if (!host.actions) throw new ActionRefusal(409, 'engine_too_old', "This engine cannot run another extension's action.");
  const created = (await host.actions.run('finance/accounting', 'createEntry', entry)) as Row;
  await host.actions.run('finance/accounting', 'postEntry', { id: created.id });
  return created;
}

type Period = { period_date: string; amount: number; book_value_after: number };

/** `total` over `parts` periods, to the cent: the last one takes what rounding left. */
const spread = (total: number, parts: number) => {
  const each = round2(total / parts);
  return Array.from({ length: parts }, (_, i) => (i < parts - 1 ? each : round2(total - each * (parts - 1))));
};

/**
 * What the asset loses in each period of its useful life; the last lands
 * exactly on the residual value. Declining balance is double the straight-line
 * rate, switching to straight line on what is left once that writes down more.
 * Yearly, a period ends on the anniversary of the purchase. Monthly, a year's
 * amount is spread over its twelve months, the first being the month after the
 * purchase, and a period ends with its month.
 */
export function schedule(d: { purchase_date: string; purchase_cost: number; residual_value: number; useful_life_years: number; depreciation_method: string; depreciation_period: string }) {
  const rows: Period[] = [];
  const start = new Date(`${day(d.purchase_date)}T00:00:00Z`);
  let book = d.purchase_cost;
  for (let year = 1; year <= d.useful_life_years; year++) {
    const left = d.useful_life_years - year + 1;
    let amount =
      d.depreciation_method === 'straight_line'
        ? round2((d.purchase_cost - d.residual_value) / d.useful_life_years)
        : round2(Math.max((book * 2) / d.useful_life_years, (book - d.residual_value) / left));
    if (year === d.useful_life_years || book - amount < d.residual_value) amount = round2(Math.max(book - d.residual_value, 0));
    if (d.depreciation_period === 'monthly') {
      spread(amount, 12).forEach((part, i) => {
        book = round2(book - part);
        // Day 0 of the month after: the last day of the period's month.
        const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + (year - 1) * 12 + i + 2, 0));
        rows.push({ period_date: end.toISOString().slice(0, 10), amount: part, book_value_after: book });
      });
      continue;
    }
    const end = new Date(start);
    end.setUTCFullYear(start.getUTCFullYear() + year);
    book = round2(book - amount);
    rows.push({ period_date: end.toISOString().slice(0, 10), amount, book_value_after: book });
  }
  return rows;
}

const createAsset: ExtensionAction = async (input, host) => {
  const d = input as Row & { purchase_date: string; purchase_cost: number; useful_life_years: number; residual_value?: number; depreciation_method?: string; depreciation_period?: string };
  const residual_value = round2(d.residual_value ?? 0);
  if (residual_value >= d.purchase_cost) {
    throw new ActionRefusal(400, 'residual_too_high', 'The residual value is below the purchase cost.');
  }
  const depreciation_method = d.depreciation_method ?? 'straight_line';
  const depreciation_period = d.depreciation_period ?? 'monthly';
  const purchase_cost = round2(d.purchase_cost);
  const asset = await host.collections.insert(ASSETS, {
    ...d,
    residual_value,
    depreciation_method,
    depreciation_period,
    purchase_cost,
    current_value: purchase_cost,
  });
  // An asset without its schedule never depreciates: there is no period to post.
  for (const row of schedule({ ...d, purchase_cost, residual_value, depreciation_method, depreciation_period })) {
    await host.collections.insert(SCHEDULE, { asset_id: asset.id, ...row });
  }
  return asset;
};

/** Every row a filter matches, page by page. */
async function all(host: Host, collection: string, filter: Row, sort: string) {
  const rows: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, sort, order: 'asc', limit: PAGE, page, count: 'none' });
    const got = (res.records as Row[]) ?? [];
    rows.push(...got);
    if (got.length < PAGE) return rows;
  }
}

/** An asset's unposted periods, oldest first. */
const unposted = (host: Host, assetId: unknown, more: Row = {}) => all(host, SCHEDULE, { asset_id: assetId, is_posted: false, ...more }, 'period_date');

const hasAccounts = (a: Row) => !!a.depreciation_account_id && !!a.accumulated_dep_account_id;

async function postPeriod(host: Host, dep: Row, journalDate?: string) {
  const assetId = String(dep.asset_id);
  const a = await active(host, assetId);
  if (!hasAccounts(a)) {
    throw new ActionRefusal(409, 'accounts_missing', `${a.name} needs a depreciation and an accumulated depreciation account.`);
  }
  const amount = n(dep.amount);
  // Claimed under the precondition first, so the same period is never posted twice.
  await host.collections.update(SCHEDULE, String(dep.id), { is_posted: true }, { expect: { is_posted: [false] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, 'period_posted', 'That period is already posted.') : err;
  });
  // A period a revaluation left with nothing to lose is closed without an entry.
  if (!amount) return null;
  const entry = await post(host, {
    date: journalDate ?? day(dep.period_date),
    description: `Depreciation: ${a.name}`,
    reference: `DEP-${dep.id}`,
    lines: [
      { account_id: a.depreciation_account_id, debit: amount, credit: 0, description: 'Depreciation expense' },
      { account_id: a.accumulated_dep_account_id, debit: 0, credit: amount, description: 'Accumulated depreciation' },
    ],
  });
  await host.collections.update(SCHEDULE, String(dep.id), { journal_entry_id: entry.id });
  await change(host, assetId, (x) => ({
    accumulated_depreciation: round2(n(x.accumulated_depreciation) + amount),
    // Down by the amount, not to the schedule's book value: a revaluation stands.
    current_value: round2(n(x.current_value) - amount),
  }));
  return entry;
}

/** One period of the schedule, by its id. */
const postDepreciation: ExtensionAction = async (input, host) => {
  const d = input as { id: string; journal_date?: string };
  const dep = await host.collections.read(SCHEDULE, d.id);
  if (!dep) throw new ActionRefusal(404, 'period_not_found', 'The asset has no depreciation for that period.');
  if (dep.is_posted) throw new ActionRefusal(409, 'period_posted', 'That period is already posted.');
  return postPeriod(host, dep, d.journal_date);
};

/** Periods one run posts: each is a journal entry, and they all commit together. */
const RUN = 200;

/**
 * The month's work: every period that ended by `until`, of the assets in use,
 * each posted on its own date. An asset without its accounts stops the run,
 * named, unless the caller says to leave such assets out.
 */
const postDepreciationUntil: ExtensionAction = async (input, host) => {
  const d = input as { until: string; skip_without_accounts?: boolean };
  const due: Row[] = [];
  const missing: string[] = [];
  for (const a of await all(host, ASSETS, { status: 'active' }, 'code')) {
    if (due.length >= RUN) break;
    const rows = await unposted(host, a.id, { period_date: { lte: d.until } });
    if (!rows.length) continue;
    if (hasAccounts(a)) due.push(...rows);
    else missing.push(`${a.name} (${a.code})`);
  }
  if (missing.length && !d.skip_without_accounts) {
    throw new ActionRefusal(409, 'accounts_missing', `No depreciation accounts: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);
  }
  if (!due.length) throw new ActionRefusal(409, 'nothing_due', 'Every period up to that date is posted.');
  const run = due.slice(0, RUN);
  for (const dep of run) await postPeriod(host, dep);
  // At the limit there may be more: the caller runs it again.
  return { posted: run.length, more: due.length >= RUN };
};

/** The ledger accounts an asset is posted to; one left out stays as it is. */
const setAssetAccounts: ExtensionAction = async (input, host) => {
  const { id, ...accounts } = input as { id: string } & Row;
  if (!Object.keys(accounts).length) throw new ActionRefusal(400, 'nothing_to_set', 'Pick at least one account.');
  await active(host, id);
  return host.collections.update(ASSETS, id, accounts);
};

/**
 * Disposal takes the asset off the books. With an asset account set, the
 * ledger closes it at cost: the accumulated depreciation and, for what was not
 * yet depreciated, the loss account are debited, the asset account credited.
 * What a sale brings in is invoiced, not posted here. Without an asset account
 * the asset is disposed in the register only.
 */
const disposeAsset: ExtensionAction = async (input, host) => {
  const d = input as { id: string; disposal_date: string; disposal_value?: number; reason?: string };
  const a = await active(host, d.id);
  if (a.asset_account_id && (!a.accumulated_dep_account_id || !a.disposal_loss_account_id)) {
    throw new ActionRefusal(409, 'accounts_missing', 'Closing the asset needs its accumulated depreciation and disposal loss accounts.');
  }
  let closed: Row = a;
  const disposed = await change(host, d.id, (x) => {
    closed = x;
    return {
      status: 'disposed',
      disposed_at: d.disposal_date,
      disposal_value: round2(d.disposal_value ?? 0),
      disposal_reason: d.reason ?? null,
      current_value: 0,
    };
  });
  if (!closed.asset_account_id) return disposed;
  const cost = n(closed.purchase_cost);
  const depreciated = n(closed.accumulated_depreciation);
  const lines = [
    { account_id: closed.accumulated_dep_account_id, debit: depreciated, credit: 0, description: 'Accumulated depreciation' },
    { account_id: closed.disposal_loss_account_id, debit: round2(cost - depreciated), credit: 0, description: 'Net book value written off' },
    { account_id: closed.asset_account_id, debit: 0, credit: cost, description: 'Asset at cost' },
  ].filter((l) => l.debit > 0 || l.credit > 0);
  const entry = await post(host, {
    date: d.disposal_date,
    description: `Disposal: ${closed.name}`,
    reference: `DISP-${d.id}`,
    lines,
  });
  return host.collections.update(ASSETS, d.id, { disposal_entry_id: entry.id });
};

const transferAsset: ExtensionAction = async (input, host) => {
  const d = input as { id: string; to_location: string; transfer_date: string; reason?: string };
  // The move and its record are one act: no asset somewhere without a trail.
  let from: unknown = null;
  await change(host, d.id, (a) => {
    from = a.location ?? null;
    return { location: d.to_location };
  });
  return host.collections.insert('asset_transfers', {
    asset_id: d.id,
    from_location: from,
    to_location: d.to_location,
    transfer_date: d.transfer_date,
    reason: d.reason ?? null,
  });
};

const revalueAsset: ExtensionAction = async (input, host) => {
  const d = input as { id: string; revaluation_date: string; new_value: number; method?: string; notes?: string };
  // The revaluation is the reason for the new value: both, or neither.
  let previous = 0;
  let residual = 0;
  await change(host, d.id, (a) => {
    previous = n(a.current_value);
    residual = n(a.residual_value);
    return { current_value: round2(d.new_value) };
  });
  // From here the asset loses its new value, down to the residual one, over the
  // periods left. Without this it would end above or below the residual value.
  const left = await unposted(host, d.id);
  let book = round2(d.new_value);
  const amounts = left.length ? spread(Math.max(book - residual, 0), left.length) : [];
  for (const [i, dep] of left.entries()) {
    book = round2(book - amounts[i]);
    await host.collections.update(SCHEDULE, String(dep.id), { amount: amounts[i], book_value_after: book }, { expect: { is_posted: [false] } });
  }
  return host.collections.insert('asset_revaluations', {
    asset_id: d.id,
    revaluation_date: d.revaluation_date,
    previous_value: previous,
    new_value: round2(d.new_value),
    method: d.method ?? 'market',
    notes: d.notes ?? null,
  });
};

/** Maintenance one run marks at most: a job makes at most 1,000 data API calls. */
const MAX_LATE = 500;

/** Scheduled maintenance whose date has passed becomes overdue. The engine runs it every hour (`jobs.ts`). */
export async function maintenanceDue(host: Pick<Host, 'collections' | 'timezone'>) {
  const late = await host.collections.list('asset_maintenance', {
    filter: { status: 'scheduled', scheduled_date: { lt: todayIn(host.timezone) } },
    sort: 'scheduled_date',
    order: 'asc',
    limit: MAX_LATE,
    count: 'none',
  });
  const rows = late.records as { id: string }[];
  for (const m of rows) {
    await host.collections.update('asset_maintenance', m.id, { status: 'overdue' }, { expect: { status: ['scheduled'] } });
  }
  return { overdue: rows.length };
}

export const assetsActions: Record<string, ExtensionAction> = {
  createAsset,
  postDepreciation,
  postDepreciationUntil,
  setAssetAccounts,
  disposeAsset,
  transferAsset,
  revalueAsset,
};
