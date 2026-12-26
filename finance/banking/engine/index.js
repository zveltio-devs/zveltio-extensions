// @bun
// engine/actions.ts
import { createHash } from "crypto";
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
// engine/csv.ts
var key = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
function cells(text, separator) {
  const rows = [{ line: 1, row: [] }];
  let cell = "";
  let quoted = false;
  let line = 1;
  for (let i = 0;i < text.length; i++) {
    const c = text[i];
    if (c === `
`)
      line++;
    if (quoted) {
      if (c !== '"')
        cell += c;
      else if (text[i + 1] === '"')
        cell += text[++i];
      else
        quoted = false;
    } else if (c === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (c === separator || c === `
`) {
      rows[rows.length - 1].row.push(cell.trim());
      cell = "";
      if (c === `
`)
        rows.push({ line, row: [] });
    } else
      cell += c;
  }
  rows[rows.length - 1].row.push(cell.trim());
  return rows;
}
var MONTHS = new Map;
for (const locale of ["en", "ro", "de", "fr", "es", "it", "hu", "nl", "pl"]) {
  for (const month of ["long", "short"]) {
    const f = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month,
      timeZone: "UTC"
    });
    for (let m = 0;m < 12; m++) {
      const name = f.formatToParts(Date.UTC(2026, m, 15)).find((p) => p.type === "month")?.value;
      const k = key(name).replace(/\.$/, "");
      if (/^\p{L}+$/u.test(k) && !MONTHS.has(k))
        MONTHS.set(k, m + 1);
    }
  }
}
function dayOf(text, order) {
  const named = /^(\d{1,2})[ .-]+(\p{L}+)\.?[ .,-]+(\d{4})\b/u.exec(text);
  const parts = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?!\d)/.exec(text);
  let [y, m, d] = [0, 0, 0];
  if (named) {
    [y, m, d] = [Number(named[3]), MONTHS.get(key(named[2])) ?? 0, Number(named[1])];
  } else if (parts) {
    const [a, b, c] = parts.slice(1).map(Number);
    if (parts[1].length === 4 || order === "ymd")
      [y, m, d] = [a, b, c];
    else
      [y, m, d] = order === "mdy" ? [c, a, b] : [c, b, a];
    if (y < 100)
      y += 2000;
  }
  if (!y)
    return null;
  const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? day : null;
}
function amountOf(text, decimal) {
  let s = text.replace(/[\s\u00a0\u202f'\u2019]/g, "").replace(/^\p{L}{3}(?=.*\d)|(?<=\d)\p{L}{3}$/gu, "").replace(/\u2212/g, "-");
  if (!s)
    return 0;
  const [group, point] = decimal === "point" ? [",", "."] : [".", ","];
  const [whole, cents, ...rest] = s.split(point);
  if (rest.length)
    return null;
  const g = `\\${group}`;
  if (!new RegExp(`^[+-]?(\\d+|\\d{1,3}(${g}\\d{3})+)$`).test(whole))
    return null;
  if (cents !== undefined && !/^\d{1,2}$/.test(cents))
    return null;
  s = whole.replaceAll(group, "");
  return Number(cents === undefined ? s : `${s}.${cents}`);
}
var COLUMNS = [
  "date_column",
  "description_column",
  "amount_column",
  "debit_column",
  "credit_column",
  "reference_column",
  "counterparty_column"
];
function readCsv(text, format) {
  const wanted = COLUMNS.filter((c) => key(format[c]));
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, `
`);
  let missing = wanted.map((c) => String(format[c]));
  let found = null;
  for (const separator of [";", ",", "\t", "|"]) {
    const rows = cells(clean, separator);
    for (const [i, { row }] of rows.entries()) {
      const names = row.map(key);
      const absent = wanted.filter((c) => !names.includes(key(format[c])));
      if (absent.length < missing.length)
        missing = absent.map((c) => String(format[c]));
      if (absent.length)
        continue;
      const at = Object.fromEntries(wanted.map((c) => [c, names.indexOf(key(format[c]))]));
      found = { rows: rows.slice(i + 1), at };
      break;
    }
    if (found)
      break;
  }
  if (!found)
    return {
      lines: [],
      problems: [`the file has no column named ${missing.map((c) => `"${c}"`).join(", ")}`]
    };
  const { rows, at } = found;
  const lines = [];
  const problems = [];
  const decimal = String(format.decimal_sign ?? "comma");
  for (const { line, row } of rows) {
    const cell = (c) => (at[c] === undefined ? "" : row[at[c]] ?? "").replace(/\s+/g, " ");
    const written = cell("date_column");
    const date = dayOf(written, String(format.date_order ?? "dmy"));
    const said = cell("description_column");
    const [amount, debit, credit] = ["amount_column", "debit_column", "credit_column"].map((c) => amountOf(cell(c), decimal));
    if (!date) {
      const none = amount === 0 && debit === 0 && credit === 0;
      if (!written && none) {
        const last = lines.at(-1);
        if (said && last)
          last.description = `${last.description} ${said}`.trim();
        continue;
      }
      if (written && !/\d/.test(written))
        continue;
      if (none)
        continue;
      problems.push(`line ${line}: "${written}" is not a date`);
      continue;
    }
    if (amount === null || debit === null || credit === null) {
      problems.push(`line ${line}: the amount cannot be read`);
      continue;
    }
    const moved = Math.round((amount + Math.abs(credit) - Math.abs(debit)) * 100) / 100;
    if (!moved || debit && credit) {
      problems.push(`line ${line}: it has no single amount`);
      continue;
    }
    const who = cell("counterparty_column") || null;
    const reference = cell("reference_column") || null;
    lines.push({
      date,
      type: moved > 0 ? "credit" : "debit",
      amount: Math.abs(moved),
      description: said,
      reference,
      counterparty_name: who
    });
  }
  for (const l of lines)
    l.description ||= l.counterparty_name ?? l.reference ?? "\u2014";
  return { lines, problems };
}

// engine/mt940.ts
var MT940_LINE = /^:61:(\d{6})(\d{4})?(RC|RD|C|D)([A-Z])?(\d+,\d*)([NSF]\w{0,3})(.*)?$/;
function parseMT940(text) {
  const lines = text.replace(/\r\n/g, `
`).split(`
`);
  const transactions = [];
  const unparsed = [];
  let i = 0;
  while (i < lines.length) {
    const line = (lines[i] ?? "").trim();
    if (!line.startsWith(":61:")) {
      i++;
      continue;
    }
    const match = line.match(MT940_LINE);
    if (!match) {
      unparsed.push(line);
      i++;
      continue;
    }
    const [, ymd, , mark, , rawAmount, , rest] = match;
    const yy = ymd.slice(0, 2);
    const year = Number.parseInt(yy, 10) < 50 ? `20${yy}` : `19${yy}`;
    const date = `${year}-${ymd.slice(2, 4)}-${ymd.slice(4, 6)}`;
    const reversal = mark === "RC" || mark === "RD";
    const credit = mark === "C" || mark === "RD";
    const amount = Number.parseFloat(rawAmount.replace(",", ".").replace(/\.$/, ""));
    let description = "";
    let j = i + 1;
    if ((lines[j] ?? "").startsWith(":86:")) {
      description = (lines[j] ?? "").slice(4).trim();
      j++;
      while (j < lines.length && !(lines[j] ?? "").trimStart().startsWith(":")) {
        description += ` ${(lines[j] ?? "").trim()}`;
        j++;
      }
      description = description.trim();
    }
    transactions.push({
      date,
      type: credit ? "credit" : "debit",
      amount,
      description,
      reference: (rest ?? "").trim(),
      reversal
    });
    i = j;
  }
  return { transactions, unparsed };
}

// engine/actions.ts
var A = "bank_accounts";
var T = "bank_transactions";
var PAGE = 500;
var n = (v) => Number(v ?? 0);
var round2 = (x) => Math.round(x * 100) / 100;
async function all(host, collection, filter, sort = "id") {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, {
      filter,
      sort,
      limit: PAGE,
      page,
      count: "none"
    });
    const rows = res.records ?? [];
    out.push(...rows);
    if (rows.length < PAGE)
      return out;
  }
}
async function account(host, id) {
  const row = await host.collections.read(A, id);
  if (!row)
    throw new ActionRefusal(404, "account_not_found", "No such bank account.");
  return row;
}
async function lockAccount(host, id) {
  const acc = await account(host, id);
  await host.collections.update(A, id, { balance: acc.balance });
  return acc;
}
function categorize(rules, tx) {
  const sorted = [...rules].filter((r) => r.is_active !== false).sort((a, b) => n(b.priority) - n(a.priority) || String(a.created_at).localeCompare(String(b.created_at)));
  for (const rule of sorted) {
    const field = String(tx[String(rule.match_field)] ?? "").toLowerCase();
    const raw = String(rule.match_value);
    const value = raw.toLowerCase();
    let hit = false;
    switch (rule.match_operator) {
      case "contains":
        hit = field.includes(value);
        break;
      case "equals":
        hit = field === value;
        break;
      case "starts_with":
        hit = field.startsWith(value);
        break;
      case "ends_with":
        hit = field.endsWith(value);
        break;
      case "regex":
        try {
          hit = new RegExp(raw, "i").test(field);
        } catch {
          hit = false;
        }
        break;
      case "gt":
        hit = Number.parseFloat(field) > Number.parseFloat(raw);
        break;
      case "lt":
        hit = Number.parseFloat(field) < Number.parseFloat(raw);
        break;
    }
    if (hit)
      return {
        category: String(rule.category),
        ...rule.type_override ? { type: String(rule.type_override) } : {}
      };
  }
  return null;
}
async function rulesFor(host, accountId) {
  const [own, global] = await Promise.all([
    all(host, "bank_rules", { account_id: accountId }),
    all(host, "bank_rules", { account_id: { null: true } })
  ]);
  return [...own, ...global];
}
function fingerprint(accountId, t, nth = 0) {
  return createHash("sha256").update([
    accountId,
    String(t.date),
    t.type,
    String(t.amount),
    t.description ?? "",
    t.reference ?? "",
    ...nth ? [String(nth)] : []
  ].join("\x00")).digest("hex");
}
async function settleBalance(host, accountId) {
  const acc = await account(host, accountId);
  const moved = (await all(host, T, { account_id: accountId })).reduce((s, t) => s + Math.round(n(t.amount) * 100) * (t.type === "credit" ? 1 : -1), 0);
  return host.collections.update(A, accountId, {
    balance: round2(n(acc.opening_balance) + moved / 100)
  });
}
async function importRows(host, accountId, source, filename, txs) {
  await lockAccount(host, accountId);
  const rules = await rulesFor(host, accountId);
  const imp = await host.collections.insert("bank_imports", {
    account_id: accountId,
    source,
    filename: filename ?? null,
    rows_imported: 0
  });
  let imported = 0;
  const repeats = new Map;
  for (const t of txs) {
    const line = fingerprint(accountId, t);
    const nth = repeats.get(line) ?? 0;
    repeats.set(line, nth + 1);
    const hash = fingerprint(accountId, t, nth);
    const seen = await host.collections.list(T, {
      filter: { import_hash: hash },
      limit: 1,
      count: "none"
    });
    if ((seen.records ?? []).length)
      continue;
    const ruled = categorize(rules, t);
    await host.collections.insert(T, {
      account_id: accountId,
      import_id: imp.id,
      date: t.date,
      type: ruled?.type ?? t.type,
      amount: t.amount,
      description: t.description,
      reference: t.reference ?? null,
      counterparty_name: t.counterparty_name ?? null,
      category: ruled?.category ?? null,
      auto_categorized: Boolean(ruled),
      import_hash: hash
    });
    imported++;
  }
  await host.collections.update("bank_imports", String(imp.id), {
    rows_imported: imported,
    rows_skipped: txs.length - imported
  });
  await settleBalance(host, accountId);
  return {
    import_id: imp.id,
    total: txs.length,
    imported,
    skipped: txs.length - imported
  };
}
var addTransaction = async (input, host) => {
  const d = input;
  await lockAccount(host, d.account_id);
  const ruled = d.category ? null : categorize(await rulesFor(host, d.account_id), d);
  const tx = await host.collections.insert(T, {
    account_id: d.account_id,
    date: d.date,
    type: ruled?.type ?? d.type,
    amount: d.amount,
    description: d.description,
    reference: d.reference ?? null,
    counterparty_name: d.counterparty_name ?? null,
    category: d.category ?? ruled?.category ?? null,
    auto_categorized: Boolean(ruled)
  });
  await settleBalance(host, d.account_id);
  return tx;
};
var importTransactions = async (input, host) => {
  const d = input;
  return importRows(host, d.account_id, d.source ?? "csv", d.filename, d.transactions);
};
function text(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}
var importMT940 = async (input, host) => {
  const d = input;
  if (d.content === undefined === (d.file === undefined))
    throw new ActionRefusal(400, "statement_required", "Name the statement once: its text, or its file.");
  let { content, filename } = d;
  if (d.file) {
    if (!host.files)
      throw new Error("This engine gives actions no host.files.");
    const file = await host.files.read(d.file);
    content = text(file.bytes);
    filename ??= file.name;
  }
  const parsed = parseMT940(content);
  if (parsed.unparsed.length) {
    throw new ActionRefusal(400, "mt940_unparsed", `${parsed.unparsed.length} statement line(s) could not be read; nothing was imported.`);
  }
  if (!parsed.transactions.length)
    throw new ActionRefusal(400, "mt940_empty", "The statement holds no transactions.");
  return importRows(host, d.account_id, "mt940", filename, parsed.transactions);
};
var MAX_LINES = 3000;
var MAX_PROBLEMS = 20;
var importCSV = async (input, host) => {
  const d = input;
  if (d.content === undefined === (d.file === undefined))
    throw new ActionRefusal(400, "statement_required", "Name the statement once: its text, or its file.");
  const format = await host.collections.read("bank_csv_formats", d.format_id);
  if (!format)
    throw new ActionRefusal(404, "format_not_found", "No such CSV format.");
  if (!format.amount_column && !format.debit_column && !format.credit_column)
    throw new ActionRefusal(409, "format_incomplete", "This format names no column for the amount: one for the amount, or one for money out and one for money in.");
  let { content, filename } = d;
  if (d.file) {
    if (!host.files)
      throw new Error("This engine gives actions no host.files.");
    const file = await host.files.read(d.file);
    const encoding = String(format.encoding ?? "utf-8");
    try {
      content = new TextDecoder(encoding, { fatal: true }).decode(file.bytes);
    } catch {
      throw new ActionRefusal(422, "csv_encoding", `The file is not ${encoding} text. Change the text encoding of this format.`);
    }
    filename ??= file.name;
  }
  const { lines, problems } = readCsv(content, format);
  if (problems.length) {
    const more = problems.length > MAX_PROBLEMS ? `; and ${problems.length - MAX_PROBLEMS} more` : "";
    throw new ActionRefusal(422, "csv_unreadable", `Nothing was imported: ${problems.slice(0, MAX_PROBLEMS).join("; ")}${more}`);
  }
  if (!lines.length)
    throw new ActionRefusal(422, "csv_empty", "The statement holds no transactions.");
  if (lines.length > MAX_LINES)
    throw new ActionRefusal(422, "csv_too_long", `Import at most ${MAX_LINES} transactions at once: ask the bank for a shorter period.`);
  return importRows(host, d.account_id, "csv", filename, lines);
};
var recategorize = async (input, host) => {
  const d = input;
  await lockAccount(host, d.account_id);
  const rules = await rulesFor(host, d.account_id);
  let updated = 0;
  let turned = false;
  for (const tx of await all(host, T, {
    account_id: d.account_id,
    is_reconciled: false
  })) {
    const ruled = categorize(rules, tx);
    if (!ruled)
      continue;
    const type = ruled.type ?? tx.type;
    if (ruled.category === tx.category && type === tx.type)
      continue;
    await host.collections.update(T, String(tx.id), {
      category: ruled.category,
      type,
      auto_categorized: true
    });
    turned ||= type !== tx.type;
    updated++;
  }
  if (turned)
    await settleBalance(host, d.account_id);
  return { updated };
};
var reconcile = async (input, host) => {
  const d = input;
  const linked = d.linked_type ?? "manual";
  const tx = await host.collections.read(T, d.transaction_id);
  if (!tx)
    throw new ActionRefusal(404, "transaction_not_found", "No such transaction.");
  if (linked === "invoice" && !d.linked_id)
    throw new ActionRefusal(400, "invoice_required", "An invoice reconciliation names the invoice.");
  if (linked === "invoice" && tx.type !== "credit")
    throw new ActionRefusal(409, "not_a_credit", "Only money received pays an invoice.");
  const existing = (await all(host, "bank_reconciliations", {
    transaction_id: d.transaction_id
  }))[0];
  if (existing?.linked_type === "invoice") {
    throw new ActionRefusal(409, "already_reconciled", "This transaction already paid an invoice.");
  }
  const data = {
    linked_type: linked,
    linked_id: d.linked_id ?? null,
    matched_amount: n(tx.amount),
    notes: d.notes ?? null
  };
  const rec = existing ? await host.collections.update("bank_reconciliations", String(existing.id), data) : await host.collections.insert("bank_reconciliations", {
    transaction_id: d.transaction_id,
    ...data
  });
  await host.collections.update(T, d.transaction_id, { is_reconciled: true });
  let invoice = null;
  if (linked === "invoice") {
    if (!host.actions)
      throw new ActionRefusal(409, "engine_too_old", "This engine cannot run another extension's action.");
    invoice = await host.actions.run("finance/invoicing", "recordPayment", {
      id: d.linked_id,
      amount: n(tx.amount),
      payment_date: String(tx.date).slice(0, 10),
      payment_method: "transfer",
      ...tx.reference ? { reference: String(tx.reference) } : {},
      ...d.notes ? { notes: d.notes } : {}
    });
  }
  return { reconciliation: rec, invoice };
};
var snapshotBalance = async (input, host) => {
  const d = input;
  const acc = await settleBalance(host, d.account_id);
  const day = todayIn(host.timezone);
  const prior = (await all(host, "bank_balance_history", {
    account_id: d.account_id,
    snapshot_date: day
  }))[0];
  return prior ? host.collections.update("bank_balance_history", String(prior.id), {
    balance: acc.balance
  }) : host.collections.insert("bank_balance_history", {
    account_id: d.account_id,
    snapshot_date: day,
    balance: acc.balance
  });
};
var refreshBalance = async (input, host) => settleBalance(host, input.id);
var bankingActions = {
  addTransaction,
  importTransactions,
  importMT940,
  importCSV,
  recategorize,
  reconcile,
  snapshotBalance,
  refreshBalance
};

// engine/index.ts
var extension = {
  name: "finance/banking",
  category: "finance",
  mountStrategy: "subapp",
  actions: bankingActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
