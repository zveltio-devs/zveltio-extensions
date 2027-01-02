import { createHash } from "node:crypto";
import {
	ActionRefusal,
	type ExtensionAction,
	todayIn,
} from "@zveltio/sdk/extension";
import { readCsv } from "./csv.js";
import { parseMT940 } from "./mt940.js";

// What banking does beyond plain edits, as actions (`POST /ext/finance/banking/actions/<name>`).
// Accounts, rules and cash-flow entries are plain edits through `/api/data`.
// The engine runs each action as the caller, inside the request transaction,
// through the data API: a refusal rolls back everything it wrote. A reconciled
// credit pays its invoice through invoicing's own `recordPayment`, which the
// engine runs here (`host.actions.run`, manifest `calls`) in the same
// transaction. Who may do what is the engine's rules on these collections, not
// this file's.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const A = "bank_accounts";
const T = "bank_transactions";
const PAGE = 500;
const n = (v: unknown) => Number(v ?? 0);
const round2 = (x: number) => Math.round(x * 100) / 100;

async function all(
	host: Host,
	collection: string,
	filter: Row,
	sort = "id",
): Promise<Row[]> {
	const out: Row[] = [];
	for (let page = 1; ; page++) {
		const res = await host.collections.list(collection, {
			filter,
			sort,
			limit: PAGE,
			page,
			count: "none",
		});
		const rows = (res.records as Row[]) ?? [];
		out.push(...rows);
		if (rows.length < PAGE) return out;
	}
}

async function account(host: Host, id: string): Promise<Row> {
	const row = await host.collections.read(A, id);
	if (!row)
		throw new ActionRefusal(404, "account_not_found", "No such bank account.");
	return row;
}

/**
 * The account, its row locked until the action commits (a write of the value
 * just read): a second import on the same account waits here, so its balance
 * is summed after the first one's transactions are visible.
 */
async function lockAccount(host: Host, id: string): Promise<Row> {
	const acc = await account(host, id);
	await host.collections.update(A, id, { balance: acc.balance });
	return acc;
}

type TxIn = {
	date: string;
	type: "credit" | "debit";
	amount: number;
	description: string;
	reference?: string | null;
	counterparty_name?: string | null;
};

/**
 * What the first active rule that matches gives a transaction: its category,
 * and its type where the rule sets one. Account rules and global ones, highest
 * priority first.
 */
export function categorize(
	rules: Row[],
	tx: Row,
): { category: string; type?: string } | null {
	const sorted = [...rules]
		.filter((r) => r.is_active !== false)
		.sort(
			(a, b) =>
				n(b.priority) - n(a.priority) ||
				String(a.created_at).localeCompare(String(b.created_at)),
		);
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
				...(rule.type_override ? { type: String(rule.type_override) } : {}),
			};
	}
	return null;
}

async function rulesFor(host: Host, accountId: string): Promise<Row[]> {
	const [own, global] = await Promise.all([
		all(host, "bank_rules", { account_id: accountId }),
		// `{ account_id: null }` is `= NULL` in the data API: it matches nothing.
		all(host, "bank_rules", { account_id: { null: true } }),
	]);
	return [...own, ...global];
}

/**
 * The same statement line imported twice is one transaction: its fingerprint is
 * unique. `nth` counts the identical lines before it in the same statement (two
 * equal card fees on one day are two transactions), so importing the statement
 * again finds each of them.
 */
export function fingerprint(accountId: string, t: TxIn, nth = 0): string {
	return createHash("sha256")
		.update(
			[
				accountId,
				String(t.date),
				t.type,
				String(t.amount),
				t.description ?? "",
				t.reference ?? "",
				...(nth ? [String(nth)] : []),
			].join("\u0000"),
		)
		.digest("hex");
}

/**
 * The account's balance, recomputed from its opening balance and every
 * transaction — never an increment, so a transaction written straight through
 * the data API is counted the next time any banking action runs.
 */
async function settleBalance(host: Host, accountId: string): Promise<Row> {
	const acc = await account(host, accountId);
	const moved = (await all(host, T, { account_id: accountId })).reduce(
		(s, t) =>
			s + Math.round(n(t.amount) * 100) * (t.type === "credit" ? 1 : -1),
		0,
	);
	return host.collections.update(A, accountId, {
		balance: round2(n(acc.opening_balance) + moved / 100),
	});
}

async function importRows(
	host: Host,
	accountId: string,
	source: string,
	filename: string | undefined,
	txs: TxIn[],
) {
	await lockAccount(host, accountId);
	const rules = await rulesFor(host, accountId);
	const imp = await host.collections.insert("bank_imports", {
		account_id: accountId,
		source,
		filename: filename ?? null,
		rows_imported: 0,
	});
	let imported = 0;
	const repeats = new Map<string, number>();
	for (const t of txs) {
		const line = fingerprint(accountId, t);
		const nth = repeats.get(line) ?? 0;
		repeats.set(line, nth + 1);
		const hash = fingerprint(accountId, t, nth);
		const seen = await host.collections.list(T, {
			filter: { import_hash: hash },
			limit: 1,
			count: "none",
		});
		if (((seen.records as Row[]) ?? []).length) continue;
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
			import_hash: hash,
		});
		imported++;
	}
	await host.collections.update("bank_imports", String(imp.id), {
		rows_imported: imported,
		rows_skipped: txs.length - imported,
	});
	await settleBalance(host, accountId);
	return {
		import_id: imp.id,
		total: txs.length,
		imported,
		skipped: txs.length - imported,
	};
}

const addTransaction: ExtensionAction = async (input, host) => {
	const d = input as TxIn & { account_id: string; category?: string };
	await lockAccount(host, d.account_id);
	// A category typed by hand is the user's own reading of the line: no rule is asked.
	const ruled = d.category
		? null
		: categorize(await rulesFor(host, d.account_id), d);
	const tx = await host.collections.insert(T, {
		account_id: d.account_id,
		date: d.date,
		type: ruled?.type ?? d.type,
		amount: d.amount,
		description: d.description,
		reference: d.reference ?? null,
		counterparty_name: d.counterparty_name ?? null,
		category: d.category ?? ruled?.category ?? null,
		auto_categorized: Boolean(ruled),
	});
	await settleBalance(host, d.account_id);
	return tx;
};

const importTransactions: ExtensionAction = async (input, host) => {
	const d = input as {
		account_id: string;
		source?: string;
		filename?: string;
		transactions: TxIn[];
	};
	return importRows(
		host,
		d.account_id,
		d.source ?? "csv",
		d.filename,
		d.transactions,
	);
};

/** Bytes as text: UTF-8, or Latin-1 when they are not valid UTF-8. */
function text(bytes: Uint8Array): string {
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder("latin1").decode(bytes);
	}
}

/** An MT940 statement, all of it or nothing: a line left unread would leave the balance wrong with no trace. */
const importMT940: ExtensionAction = async (input, host) => {
	const d = input as {
		account_id: string;
		content?: string;
		file?: string;
		filename?: string;
	};
	if ((d.content === undefined) === (d.file === undefined))
		throw new ActionRefusal(
			400,
			"statement_required",
			"Name the statement once: its text, or its file.",
		);
	let { content, filename } = d;
	if (d.file) {
		if (!host.files) throw new Error("This engine gives actions no host.files.");
		const file = await host.files.read(d.file);
		// Some banks write MT940 in Latin-1; its bytes are not always UTF-8.
		content = text(file.bytes);
		filename ??= file.name;
	}
	const parsed = parseMT940(content as string);
	if (parsed.unparsed.length) {
		throw new ActionRefusal(
			400,
			"mt940_unparsed",
			`Statement lines that could not be read: ${parsed.unparsed.length}. Nothing was imported.`,
		);
	}
	if (!parsed.transactions.length)
		throw new ActionRefusal(
			400,
			"mt940_empty",
			"The statement holds no transactions.",
		);
	return importRows(
		host,
		d.account_id,
		"mt940",
		filename,
		parsed.transactions,
	);
};

/** One request does it all, inside its time limit. */
const MAX_LINES = 3000;
/** How many lines one refusal names. */
const MAX_PROBLEMS = 20;

/** A CSV statement, read by the format its bank uses (`bank_csv_formats`): all of it or nothing, like MT940. */
const importCSV: ExtensionAction = async (input, host) => {
	const d = input as {
		account_id: string;
		format_id: string;
		content?: string;
		file?: string;
		filename?: string;
	};
	if ((d.content === undefined) === (d.file === undefined))
		throw new ActionRefusal(
			400,
			"statement_required",
			"Name the statement once: its text, or its file.",
		);
	const format = await host.collections.read("bank_csv_formats", d.format_id);
	if (!format)
		throw new ActionRefusal(404, "format_not_found", "No such CSV format.");
	if (!format.amount_column && !format.debit_column && !format.credit_column)
		throw new ActionRefusal(
			409,
			"format_incomplete",
			"This format names no column for the amount: one for the amount, or one for money out and one for money in.",
		);
	let { content, filename } = d;
	if (d.file) {
		if (!host.files) throw new Error("This engine gives actions no host.files.");
		const file = await host.files.read(d.file);
		const encoding = String(format.encoding ?? "utf-8");
		try {
			content = new TextDecoder(encoding, { fatal: true }).decode(file.bytes);
		} catch {
			throw new ActionRefusal(
				422,
				"csv_encoding",
				`The file is not ${encoding} text. Change the text encoding of this format.`,
			);
		}
		filename ??= file.name;
	}
	const { lines, problems } = readCsv(content as string, format);
	if (problems.length) {
		const more =
			problems.length > MAX_PROBLEMS
				? `; and ${problems.length - MAX_PROBLEMS} more`
				: "";
		throw new ActionRefusal(
			422,
			"csv_unreadable",
			`Nothing was imported: ${problems.slice(0, MAX_PROBLEMS).join("; ")}${more}`,
		);
	}
	if (!lines.length)
		throw new ActionRefusal(
			422,
			"csv_empty",
			"The statement holds no transactions.",
		);
	if (lines.length > MAX_LINES)
		throw new ActionRefusal(
			422,
			"csv_too_long",
			`Import at most ${MAX_LINES} transactions at once: ask the bank for a shorter period.`,
		);
	return importRows(host, d.account_id, "csv", filename, lines);
};

const recategorize: ExtensionAction = async (input, host) => {
	const d = input as { account_id: string };
	await lockAccount(host, d.account_id);
	const rules = await rulesFor(host, d.account_id);
	let updated = 0;
	let turned = false;
	for (const tx of await all(host, T, {
		account_id: d.account_id,
		is_reconciled: false,
	})) {
		const ruled = categorize(rules, tx);
		if (!ruled) continue;
		const type = ruled.type ?? tx.type;
		if (ruled.category === tx.category && type === tx.type) continue;
		await host.collections.update(T, String(tx.id), {
			category: ruled.category,
			type,
			auto_categorized: true,
		});
		turned ||= type !== tx.type;
		updated++;
	}
	if (turned) await settleBalance(host, d.account_id);
	return { updated };
};

/**
 * A transaction matched to what it paid. Linked to an invoice, a credit
 * records the payment on it through invoicing's own `recordPayment` in the
 * same transaction: an invoice that cannot take it (not issued, or less
 * outstanding than the credit) refuses the whole reconciliation, instead of a
 * reconciled line whose invoice still reads unpaid.
 */
const reconcile: ExtensionAction = async (input, host) => {
	const d = input as {
		transaction_id: string;
		linked_type?: "invoice" | "expense" | "manual";
		linked_id?: string;
		notes?: string;
	};
	const linked = d.linked_type ?? "manual";
	const tx = await host.collections.read(T, d.transaction_id);
	if (!tx)
		throw new ActionRefusal(
			404,
			"transaction_not_found",
			"No such transaction.",
		);
	if (linked === "invoice" && !d.linked_id)
		throw new ActionRefusal(
			400,
			"invoice_required",
			"An invoice reconciliation names the invoice.",
		);
	if (linked === "invoice" && tx.type !== "credit")
		throw new ActionRefusal(
			409,
			"not_a_credit",
			"Only money received pays an invoice.",
		);
	const existing = (
		await all(host, "bank_reconciliations", {
			transaction_id: d.transaction_id,
		})
	)[0];
	// A payment recorded on an invoice is not taken back by relinking the line, so a line that paid one stays put.
	if (existing?.linked_type === "invoice") {
		throw new ActionRefusal(
			409,
			"already_reconciled",
			"This transaction already paid an invoice.",
		);
	}
	const data = {
		linked_type: linked,
		linked_id: d.linked_id ?? null,
		matched_amount: n(tx.amount),
		notes: d.notes ?? null,
	};
	const rec = existing
		? await host.collections.update(
				"bank_reconciliations",
				String(existing.id),
				data,
			)
		: await host.collections.insert("bank_reconciliations", {
				transaction_id: d.transaction_id,
				...data,
			});
	await host.collections.update(T, d.transaction_id, { is_reconciled: true });
	let invoice: unknown = null;
	if (linked === "invoice") {
		if (!host.actions)
			throw new ActionRefusal(
				409,
				"engine_too_old",
				"This engine cannot run another extension's action.",
			);
		invoice = await host.actions.run("finance/invoicing", "recordPayment", {
			id: d.linked_id,
			amount: n(tx.amount),
			payment_date: String(tx.date).slice(0, 10),
			payment_method: "transfer",
			...(tx.reference ? { reference: String(tx.reference) } : {}),
			...(d.notes ? { notes: d.notes } : {}),
		});
	}
	return { reconciliation: rec, invoice };
};

/** Today's balance, one row per account and day. */
const snapshotBalance: ExtensionAction = async (input, host) => {
	const d = input as { account_id: string };
	const acc = await settleBalance(host, d.account_id);
	const day = todayIn(host.timezone);
	const prior = (
		await all(host, "bank_balance_history", {
			account_id: d.account_id,
			snapshot_date: day,
		})
	)[0];
	return prior
		? host.collections.update("bank_balance_history", String(prior.id), {
				balance: acc.balance,
			})
		: host.collections.insert("bank_balance_history", {
				account_id: d.account_id,
				snapshot_date: day,
				balance: acc.balance,
			});
};

const refreshBalance: ExtensionAction = async (input, host) =>
	settleBalance(host, (input as { id: string }).id);

export const bankingActions: Record<string, ExtensionAction> = {
	addTransaction,
	importTransactions,
	importMT940,
	importCSV,
	recategorize,
	reconcile,
	snapshotBalance,
	refreshBalance,
};
