// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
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
// engine/actions.ts
var ASSETS = "assets";
var SCHEDULE = "asset_depreciation";
var TRIES = 5;
var PAGE = 500;
var n = (v) => Number(v ?? 0);
var round2 = (v) => Math.round(v * 100) / 100;
var busy = (err) => err.code === "precondition_failed";
var day = (v) => String(v).slice(0, 10);
async function load(host, id) {
  const row = await host.collections.read(ASSETS, id);
  if (!row)
    throw new ActionRefusal(404, "asset_not_found", "No such asset.");
  return row;
}
async function active(host, id) {
  const a = await load(host, id);
  if (a.status !== "active")
    throw new ActionRefusal(409, "asset_disposed", "The asset is disposed.");
  return a;
}
async function change(host, id, patch) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const a = await active(host, id);
    try {
      return await host.collections.update(ASSETS, id, patch(a), {
        expect: {
          status: ["active"],
          current_value: [String(a.current_value)],
          accumulated_depreciation: [String(a.accumulated_depreciation)],
          location: [a.location ?? null]
        }
      });
    } catch (err) {
      if (!busy(err))
        throw err;
    }
  }
  throw new ActionRefusal(409, "asset_busy", "The asset is being changed by other requests; try again.");
}
async function post(host, entry) {
  if (!host.actions)
    throw new ActionRefusal(409, "engine_too_old", "This engine cannot run another extension's action.");
  const created = await host.actions.run("finance/accounting", "createEntry", entry);
  await host.actions.run("finance/accounting", "postEntry", { id: created.id });
  return created;
}
var spread = (total, parts) => {
  const each = round2(total / parts);
  return Array.from({ length: parts }, (_, i) => i < parts - 1 ? each : round2(total - each * (parts - 1)));
};
function schedule(d) {
  const rows = [];
  const start = new Date(`${day(d.purchase_date)}T00:00:00Z`);
  let book = d.purchase_cost;
  for (let year = 1;year <= d.useful_life_years; year++) {
    const left = d.useful_life_years - year + 1;
    let amount = d.depreciation_method === "straight_line" ? round2((d.purchase_cost - d.residual_value) / d.useful_life_years) : round2(Math.max(book * 2 / d.useful_life_years, (book - d.residual_value) / left));
    if (year === d.useful_life_years || book - amount < d.residual_value)
      amount = round2(Math.max(book - d.residual_value, 0));
    if (d.depreciation_period === "monthly") {
      spread(amount, 12).forEach((part, i) => {
        book = round2(book - part);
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
var createAsset = async (input, host) => {
  const d = input;
  const residual_value = round2(d.residual_value ?? 0);
  if (residual_value >= d.purchase_cost) {
    throw new ActionRefusal(400, "residual_too_high", "The residual value is below the purchase cost.");
  }
  const depreciation_method = d.depreciation_method ?? "straight_line";
  const depreciation_period = d.depreciation_period ?? "monthly";
  const purchase_cost = round2(d.purchase_cost);
  const asset = await host.collections.insert(ASSETS, {
    ...d,
    residual_value,
    depreciation_method,
    depreciation_period,
    purchase_cost,
    current_value: purchase_cost
  });
  for (const row of schedule({ ...d, purchase_cost, residual_value, depreciation_method, depreciation_period })) {
    await host.collections.insert(SCHEDULE, { asset_id: asset.id, ...row });
  }
  return asset;
};
async function all(host, collection, filter, sort) {
  const rows = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, sort, order: "asc", limit: PAGE, page, count: "none" });
    const got = res.records ?? [];
    rows.push(...got);
    if (got.length < PAGE)
      return rows;
  }
}
var unposted = (host, assetId, more = {}) => all(host, SCHEDULE, { asset_id: assetId, is_posted: false, ...more }, "period_date");
var hasAccounts = (a) => !!a.depreciation_account_id && !!a.accumulated_dep_account_id;
async function postPeriod(host, dep, journalDate) {
  const assetId = String(dep.asset_id);
  const a = await active(host, assetId);
  if (!hasAccounts(a)) {
    throw new ActionRefusal(409, "accounts_missing", `${a.name} needs a depreciation and an accumulated depreciation account.`);
  }
  const amount = n(dep.amount);
  await host.collections.update(SCHEDULE, String(dep.id), { is_posted: true }, { expect: { is_posted: [false] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, "period_posted", "That period is already posted.") : err;
  });
  if (!amount)
    return null;
  const entry = await post(host, {
    date: journalDate ?? day(dep.period_date),
    description: `Depreciation: ${a.name}`,
    reference: `DEP-${dep.id}`,
    lines: [
      { account_id: a.depreciation_account_id, debit: amount, credit: 0, description: "Depreciation expense" },
      { account_id: a.accumulated_dep_account_id, debit: 0, credit: amount, description: "Accumulated depreciation" }
    ]
  });
  await host.collections.update(SCHEDULE, String(dep.id), { journal_entry_id: entry.id });
  await change(host, assetId, (x) => ({
    accumulated_depreciation: round2(n(x.accumulated_depreciation) + amount),
    current_value: round2(n(x.current_value) - amount)
  }));
  return entry;
}
var postDepreciation = async (input, host) => {
  const d = input;
  const dep = await host.collections.read(SCHEDULE, d.id);
  if (!dep)
    throw new ActionRefusal(404, "period_not_found", "The asset has no depreciation for that period.");
  if (dep.is_posted)
    throw new ActionRefusal(409, "period_posted", "That period is already posted.");
  return postPeriod(host, dep, d.journal_date);
};
var RUN = 200;
var postDepreciationUntil = async (input, host) => {
  const d = input;
  const due = [];
  const missing = [];
  for (const a of await all(host, ASSETS, { status: "active" }, "code")) {
    if (due.length >= RUN)
      break;
    const rows = await unposted(host, a.id, { period_date: { lte: d.until } });
    if (!rows.length)
      continue;
    if (hasAccounts(a))
      due.push(...rows);
    else
      missing.push(`${a.name} (${a.code})`);
  }
  if (missing.length && !d.skip_without_accounts) {
    throw new ActionRefusal(409, "accounts_missing", `No depreciation accounts: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "\u2026" : ""}`);
  }
  if (!due.length)
    throw new ActionRefusal(409, "nothing_due", "Every period up to that date is posted.");
  const run = due.slice(0, RUN);
  for (const dep of run)
    await postPeriod(host, dep);
  return { posted: run.length, more: due.length >= RUN };
};
var setAssetAccounts = async (input, host) => {
  const { id, ...accounts } = input;
  if (!Object.keys(accounts).length)
    throw new ActionRefusal(400, "nothing_to_set", "Pick at least one account.");
  await active(host, id);
  return host.collections.update(ASSETS, id, accounts);
};
var disposeAsset = async (input, host) => {
  const d = input;
  const a = await active(host, d.id);
  if (a.asset_account_id && (!a.accumulated_dep_account_id || !a.disposal_loss_account_id)) {
    throw new ActionRefusal(409, "accounts_missing", "Closing the asset needs its accumulated depreciation and disposal loss accounts.");
  }
  let closed = a;
  const disposed = await change(host, d.id, (x) => {
    closed = x;
    return {
      status: "disposed",
      disposed_at: d.disposal_date,
      disposal_value: round2(d.disposal_value ?? 0),
      disposal_reason: d.reason ?? null,
      current_value: 0
    };
  });
  if (!closed.asset_account_id)
    return disposed;
  const cost = n(closed.purchase_cost);
  const depreciated = n(closed.accumulated_depreciation);
  const lines = [
    { account_id: closed.accumulated_dep_account_id, debit: depreciated, credit: 0, description: "Accumulated depreciation" },
    { account_id: closed.disposal_loss_account_id, debit: round2(cost - depreciated), credit: 0, description: "Net book value written off" },
    { account_id: closed.asset_account_id, debit: 0, credit: cost, description: "Asset at cost" }
  ].filter((l) => l.debit > 0 || l.credit > 0);
  const entry = await post(host, {
    date: d.disposal_date,
    description: `Disposal: ${closed.name}`,
    reference: `DISP-${d.id}`,
    lines
  });
  return host.collections.update(ASSETS, d.id, { disposal_entry_id: entry.id });
};
var transferAsset = async (input, host) => {
  const d = input;
  let from = null;
  await change(host, d.id, (a) => {
    from = a.location ?? null;
    return { location: d.to_location };
  });
  return host.collections.insert("asset_transfers", {
    asset_id: d.id,
    from_location: from,
    to_location: d.to_location,
    transfer_date: d.transfer_date,
    reason: d.reason ?? null
  });
};
var revalueAsset = async (input, host) => {
  const d = input;
  let previous = 0;
  let residual = 0;
  await change(host, d.id, (a) => {
    previous = n(a.current_value);
    residual = n(a.residual_value);
    return { current_value: round2(d.new_value) };
  });
  const left = await unposted(host, d.id);
  let book = round2(d.new_value);
  const amounts = left.length ? spread(Math.max(book - residual, 0), left.length) : [];
  for (const [i, dep] of left.entries()) {
    book = round2(book - amounts[i]);
    await host.collections.update(SCHEDULE, String(dep.id), { amount: amounts[i], book_value_after: book }, { expect: { is_posted: [false] } });
  }
  return host.collections.insert("asset_revaluations", {
    asset_id: d.id,
    revaluation_date: d.revaluation_date,
    previous_value: previous,
    new_value: round2(d.new_value),
    method: d.method ?? "market",
    notes: d.notes ?? null
  });
};
var assetsActions = {
  createAsset,
  postDepreciation,
  postDepreciationUntil,
  setAssetAccounts,
  disposeAsset,
  transferAsset,
  revalueAsset
};

// engine/index.ts
var extension = {
  name: "operations/assets",
  category: "operations",
  mountStrategy: "subapp",
  actions: assetsActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
