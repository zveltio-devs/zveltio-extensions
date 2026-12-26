// The banking actions over an in-memory data API: equality and null filters,
// `expect` on update and paging; invoicing's actions run on the same data, as
// the engine runs them for `host.actions.run`. The engine's own data API and its checks are
// tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from "bun:test";
import { ActionRefusal } from "@zveltio/sdk/extension";
import { invoicingActions } from "../../invoicing/engine/actions";
import { bankingActions as a, categorize } from "./actions";

const DEFAULTS: Record<string, Record<string, unknown>> = {
	bank_transactions: { is_reconciled: false },
	invoices: { status: "sent", amount_paid: 0 },
};

type Row = Record<string, unknown>;

function fakeHost() {
	const tables: Record<string, Row[]> = {};
	let seq = 0;
	const rows = (c: string) => (tables[c] ??= []);
	const host = {
		timezone: "UTC",
		enqueue: async () => "",
		collections: {
			read: async (c: string, id: string) => {
				const r = rows(c).find((x) => x.id === id);
				return r ? { ...r } : null;
			},
			list: async (
				c: string,
				q: { filter?: Row; sort?: string; limit?: number; page?: number } = {},
			) => {
				let out = rows(c).filter((r) =>
					Object.entries(q.filter ?? {}).every(([k, v]) =>
						// The engine's: an empty field is `{ null: true }`; a plain null matches nothing.
						(v as Row | null)?.null === true ? r[k] == null : v !== null && r[k] === v,
					),
				);
				if (q.sort)
					out = [...out].sort((x, y) =>
						String(x[q.sort!]).localeCompare(String(y[q.sort!]), "en", {
							numeric: true,
						}),
					);
				const lim = q.limit ?? 100;
				const from = ((q.page ?? 1) - 1) * lim;
				return { records: out.slice(from, from + lim).map((r) => ({ ...r })) };
			},
			insert: async (c: string, data: Row) => {
				const row = {
					...DEFAULTS[c],
					id: `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`,
					created_at: String(seq).padStart(6, "0"),
					...data,
				};
				rows(c).push(row);
				return { ...row };
			},
			update: async (
				c: string,
				id: string,
				data: Row,
				opts?: { expect?: Record<string, unknown[]> },
			) => {
				const row = rows(c).find((r) => r.id === id);
				if (!row) throw new ActionRefusal(404, "not_found", "");
				for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
					const met = vs.some((v) =>
						v === null ? row[k] == null : String(row[k]) === String(v),
					);
					if (!met) throw new ActionRefusal(409, "precondition_failed", k);
				}
				return { ...Object.assign(row, data) };
			},
			delete: async () => {},
		},
		// What the engine does for `host.actions.run`: invoicing's own action, on this data.
		actions: {
			run: async (extension: string, action: string, input: unknown) => {
				expect(extension).toBe("finance/invoicing");
				return invoicingActions[action](input, host as never);
			},
		},
	};
	return { host, rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
	const err = await p.then(
		() => null,
		(e) => e,
	);
	expect(err).toBeInstanceOf(ActionRefusal);
	expect((err as { code: string }).code).toBe(code);
};

async function setup() {
	const f = fakeHost();
	const acc = await f.host.collections.insert("bank_accounts", {
		name: "Main",
		opening_balance: 1000,
		balance: 0,
	});
	const id = String(acc.id);
	return { ...f, id };
}

const MT940 = [
	":20:STMT",
	":61:2610301030C150,00NTRFREF1//X",
	":86:Client SRL invoice",
	":61:2610301030D20,50NTRFREF2//Y",
	":86:Bank fee",
].join("\n");

describe("import a CSV", () => {
	const csv = "Data;Detalii;Plăți;Încasări\n05.01.2026;Chirie;1.250,50;\n06.01.2026;Încasare;;3.000,00\n";

	it("by its bank's format, once", async () => {
		const { host, rows, id } = await setup();
		const format = await host.collections.insert("bank_csv_formats", {
			name: "Bank",
			date_column: "data",
			description_column: "Detalii",
			debit_column: "Plati",
			credit_column: "Încasări",
			encoding: "windows-1250",
		});
		// "Plăți" and "Încasări" as Windows-1250 writes them.
		const bytes = Uint8Array.from(csv, (c) => ({ ă: 0xe3, ț: 0xfe, Î: 0xce })[c] ?? c.charCodeAt(0));
		const files = { read: async () => ({ bytes, name: "ianuarie.csv" }) };
		const run = () => a.importCSV({ account_id: id, format_id: format.id, file: "f" }, { ...host, files } as never);
		expect(await run()).toMatchObject({ imported: 2, skipped: 0 });
		expect(await run()).toMatchObject({ imported: 0, skipped: 2 });
		expect(rows("bank_transactions")).toMatchObject([
			{ date: "2026-01-05", type: "debit", amount: 1250.5, description: "Chirie" },
			{ date: "2026-01-06", type: "credit", amount: 3000, description: "Încasare" },
		]);
		expect(rows("bank_imports")[0]).toMatchObject({ source: "csv", filename: "ianuarie.csv", rows_imported: 2 });
		expect(rows("bank_accounts")[0].balance).toBe(2749.5);
		await host.collections.update("bank_csv_formats", format.id, { encoding: "utf-8" });
		await refusal(run(), "csv_encoding");
	});

	it("refuses a format without an amount, and a file it does not fit", async () => {
		const { host, rows, id } = await setup();
		const format = await host.collections.insert("bank_csv_formats", { date_column: "Data", description_column: "Detalii" });
		const run = (content: string) => a.importCSV({ account_id: id, format_id: format.id, content }, host as never);
		await refusal(run(csv), "format_incomplete");
		await host.collections.update("bank_csv_formats", format.id, { amount_column: "Suma" });
		await refusal(run(csv), "csv_unreadable");
		await refusal(run("Data;Detalii;Suma\n"), "csv_empty");
		expect(rows("bank_transactions")).toHaveLength(0);
	});
});

describe("import", () => {
	it("imports a statement once, categorizes it and settles the balance", async () => {
		const { host, rows, id } = await setup();
		await host.collections.insert("bank_rules", {
			account_id: null,
			name: "fees",
			match_field: "description",
			match_operator: "contains",
			match_value: "fee",
			category: "fees",
			priority: 0,
		});
		const tx = [
			{
				date: "2026-10-30",
				type: "credit",
				amount: 150,
				description: "Client SRL invoice",
			},
			{
				date: "2026-10-30",
				type: "debit",
				amount: 20.5,
				description: "Bank fee",
			},
		];
		expect(
			await a.importTransactions(
				{ account_id: id, transactions: tx },
				host as never,
			),
		).toMatchObject({ imported: 2, skipped: 0 });
		expect(
			await a.importTransactions(
				{ account_id: id, transactions: tx },
				host as never,
			),
		).toMatchObject({ imported: 0, skipped: 2 });
		expect(rows("bank_transactions").map((t) => t.category)).toEqual([
			null,
			"fees",
		]);
		expect(rows("bank_accounts")[0].balance).toBe(1129.5);
	});

	it("records the type a rule sets, on import and when categorised again", async () => {
		const { host, rows, id } = await setup();
		const rule = {
			account_id: null,
			name: "card",
			match_field: "description",
			match_operator: "contains",
			match_value: "card",
			category: "card",
			type_override: "debit",
			priority: 0,
		};
		const statement = {
			account_id: id,
			transactions: [
				{ date: "2026-10-30", type: "credit", amount: 10, description: "Card" },
			],
		};
		await host.collections.insert("bank_rules", rule);
		await a.importTransactions(statement, host as never);
		expect(rows("bank_transactions")[0]).toMatchObject({ type: "debit" });
		expect(rows("bank_accounts")[0].balance).toBe(990);
		// The line is still the statement's own: importing it again finds it.
		expect(
			await a.importTransactions(statement, host as never),
		).toMatchObject({ imported: 0, skipped: 1 });
		rows("bank_rules")[0].type_override = "credit";
		expect(
			await a.recategorize({ account_id: id }, host as never),
		).toEqual({ updated: 1 });
		expect(rows("bank_accounts")[0].balance).toBe(1010);
	});

	it("counts two identical lines of one statement as two, and none of them again", async () => {
		const { host, rows, id } = await setup();
		const fee = {
			date: "2026-10-30",
			type: "debit",
			amount: 2,
			description: "Card fee",
		};
		const statement = { account_id: id, transactions: [fee, fee] };
		expect(
			await a.importTransactions(statement, host as never),
		).toMatchObject({ imported: 2, skipped: 0 });
		expect(
			await a.importTransactions(statement, host as never),
		).toMatchObject({ imported: 0, skipped: 2 });
		expect(rows("bank_accounts")[0].balance).toBe(996);
	});

	it("reads an MT940 statement from its file, Latin-1 too", async () => {
		const { host, rows, id } = await setup();
		const bytes = Buffer.from(MT940.replace("Bank fee", "Gebühr"), "latin1");
		const files = {
			read: async (f: string) => {
				expect(f).toBe("f1");
				return { bytes, name: "octombrie.sta" };
			},
		};
		expect(
			await a.importMT940({ account_id: id, file: "f1" }, {
				...host,
				files,
			} as never),
		).toMatchObject({ imported: 2 });
		expect(rows("bank_imports")[0].filename).toBe("octombrie.sta");
		expect(rows("bank_transactions")[1].description).toContain("Gebühr");
		await refusal(
			a.importMT940({ account_id: id }, host as never),
			"statement_required",
		);
	});

	it("refuses an MT940 statement with a line it cannot read", async () => {
		const { host, rows, id } = await setup();
		const err = await a
			.importMT940(
				{ account_id: id, content: `${MT940}\n:61:garbage` },
				host as never,
			)
			.catch((e) => e);
		expect(err).toBeInstanceOf(ActionRefusal);
		expect(rows("bank_transactions")).toHaveLength(0);
	});
});

describe("reconcile", () => {
	it("a credit linked to an invoice pays it", async () => {
		const { host, rows, id } = await setup();
		const inv = await host.collections.insert("invoices", {
			total: 150,
			currency: "RON",
		});
		const tx = await a.addTransaction(
			{
				account_id: id,
				date: "2026-10-30",
				type: "credit",
				amount: 150,
				description: "x",
				reference: "R1",
			},
			host as never,
		);
		await a.reconcile(
			{ transaction_id: tx.id, linked_type: "invoice", linked_id: inv.id },
			host as never,
		);
		expect(rows("invoices")[0]).toMatchObject({
			status: "paid",
			amount_paid: 150,
		});
		expect(rows("invoice_payments")[0]).toMatchObject({
			amount: 150,
			reference: "R1",
			payment_date: "2026-10-30",
		});
		expect(rows("bank_transactions")[0].is_reconciled).toBe(true);
		await refusal(
			a.reconcile(
				{ transaction_id: tx.id, linked_type: "invoice", linked_id: inv.id },
				host as never,
			),
			"already_reconciled",
		);
		await refusal(
			a.reconcile(
				{ transaction_id: tx.id, linked_type: "manual" },
				host as never,
			),
			"already_reconciled",
		);
	});

	it("refuses a debit against an invoice", async () => {
		const { host, id } = await setup();
		const tx = await a.addTransaction(
			{
				account_id: id,
				date: "2026-10-30",
				type: "debit",
				amount: 5,
				description: "x",
			},
			host as never,
		);
		await refusal(
			a.reconcile(
				{ transaction_id: tx.id, linked_type: "invoice", linked_id: "i" },
				host as never,
			),
			"not_a_credit",
		);
	});
});

it("snapshotBalance keeps one row a day", async () => {
	const { host, rows, id } = await setup();
	await a.snapshotBalance({ account_id: id }, host as never);
	await a.snapshotBalance({ account_id: id }, host as never);
	expect(rows("bank_balance_history")).toHaveLength(1);
	expect(rows("bank_balance_history")[0].balance).toBe(1000);
});

it("categorize: priority first, a bad regex matches nothing", () => {
	const r = (
		category: string,
		match_operator: string,
		match_value: string,
		priority = 0,
	) => ({
		category,
		match_field: "description",
		match_operator,
		match_value,
		priority,
	});
	expect(
		categorize(
			[
				r("a", "regex", "("),
				r("b", "contains", "x", 1),
				r("c", "contains", "x", 5),
			],
			{ description: "X" },
		),
	).toEqual({ category: "c" });
	expect(categorize([r("a", "regex", "(")], { description: "(" })).toBeNull();
});
