// The banking actions over the SDK's test host, which answers as the data API does;
// invoicing's actions run on the same records.
import { describe, expect, it } from "bun:test";
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';
import { ActionRefusal } from "@zveltio/sdk/extension";
import { invoicingActions } from "../../invoicing/engine/actions";
import { bankingActions as a, categorize } from "./actions";

type Row = Record<string, unknown>;

function fakeHost() {
	const host = testHost({ dir: new URL('..', import.meta.url), actions: a, with: [{ dir: new URL('../../invoicing', import.meta.url), actions: invoicingActions }] });
	return { host, rows: host.rows };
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
	const acc = seed(f.host, "bank_accounts", {
		name: "Main",
		bank_name: "Bank",
		iban: "RO49AAAA1B31007593840000",
		opening_balance: 1000,
		balance: 0,
	});
	const id = String(acc.id);
	return { ...f, id };
}

/** The statement the person handed the action. */
const handed = (name: string, bytes: Uint8Array) => ({
	files: { read: [{ id: uid("f"), name, contentType: "text/plain", bytes }] },
});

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
		const format = seed(host, "bank_csv_formats", {
			name: "Bank",
			date_column: "data",
			description_column: "Detalii",
			debit_column: "Plati",
			credit_column: "Încasări",
			encoding: "windows-1250",
		});
		// "Plăți" and "Încasări" as Windows-1250 writes them.
		const bytes = Uint8Array.from(csv, (c) => ({ ă: 0xe3, ț: 0xfe, Î: 0xce })[c] ?? c.charCodeAt(0));
		const files = handed("ianuarie.csv", bytes);
		const run = () => host.action('importCSV', { account_id: id, format_id: format.id, file: uid("f") }, files);
		expect(await run()).toMatchObject({ imported: 2, skipped: 0 });
		expect(await run()).toMatchObject({ imported: 0, skipped: 2 });
		expect(rows("bank_transactions")).toMatchObject([
			{ date: "2026-01-05", type: "debit", amount: 1250.5, description: "Chirie" },
			{ date: "2026-01-06", type: "credit", amount: 3000, description: "Încasare" },
		]);
		expect(rows("bank_imports")[0]).toMatchObject({ source: "csv", filename: "ianuarie.csv", rows_imported: 2 });
		expect(rows("bank_accounts")[0].balance).toBe(2749.5);
		Object.assign(rows("bank_csv_formats")[0], { encoding: "utf-8" });
		await refusal(run(), "csv_encoding");
	});

	it("refuses a format without an amount, and a file it does not fit", async () => {
		const { host, rows, id } = await setup();
		const format = seed(host, "bank_csv_formats", { date_column: "Data", description_column: "Detalii" });
		const run = (content: string) => host.action('importCSV', { account_id: id, format_id: format.id, content });
		await refusal(run(csv), "format_incomplete");
		Object.assign(rows("bank_csv_formats")[0], { amount_column: "Suma" });
		await refusal(run(csv), "csv_unreadable");
		await refusal(run("Data;Detalii;Suma\n"), "csv_empty");
		expect(rows("bank_transactions")).toHaveLength(0);
	});
});

describe("import", () => {
	it("imports a statement once, categorizes it and settles the balance", async () => {
		const { host, rows, id } = await setup();
		seed(host, "bank_rules", {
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
			await host.action('importTransactions', { account_id: id, transactions: tx }),
		).toMatchObject({ imported: 2, skipped: 0 });
		expect(
			await host.action('importTransactions', { account_id: id, transactions: tx }),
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
		seed(host, "bank_rules", rule);
		await host.action('importTransactions', statement);
		expect(rows("bank_transactions")[0]).toMatchObject({ type: "debit" });
		expect(rows("bank_accounts")[0].balance).toBe(990);
		// The line is still the statement's own: importing it again finds it.
		expect(
			await host.action('importTransactions', statement),
		).toMatchObject({ imported: 0, skipped: 1 });
		rows("bank_rules")[0].type_override = "credit";
		expect(
			await host.action('recategorize', { account_id: id }),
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
			await host.action('importTransactions', statement),
		).toMatchObject({ imported: 2, skipped: 0 });
		expect(
			await host.action('importTransactions', statement),
		).toMatchObject({ imported: 0, skipped: 2 });
		expect(rows("bank_accounts")[0].balance).toBe(996);
	});

	it("reads an MT940 statement from its file, Latin-1 too", async () => {
		const { host, rows, id } = await setup();
		const bytes = Buffer.from(MT940.replace("Bank fee", "Gebühr"), "latin1");
		expect(
			await host.action('importMT940', { account_id: id, file: uid("f") }, handed("octombrie.sta", bytes)),
		).toMatchObject({ imported: 2 });
		expect(rows("bank_imports")[0].filename).toBe("octombrie.sta");
		expect(rows("bank_transactions")[1].description).toContain("Gebühr");
		await refusal(
			host.action('importMT940', { account_id: id }),
			"statement_required",
		);
	});

	it("refuses an MT940 statement with a line it cannot read", async () => {
		const { host, rows, id } = await setup();
		await expect(host.action('importMT940', { account_id: id, content: `${MT940}\n:61:garbage` })).rejects.toBeInstanceOf(ActionRefusal);
		expect(rows("bank_transactions")).toHaveLength(0);
	});
});

describe("reconcile", () => {
	it("a credit linked to an invoice pays it", async () => {
		const { host, rows, id } = await setup();
		const inv = seed(host, "invoices", {
			status: "sent",
			amount_paid: 0,
			client_name: "Client SRL",
			issue_date: "2026-10-01",
			due_date: "2026-10-31",
			total: 150,
			currency: "RON",
		});
		const tx = (await host.action('addTransaction', {
				account_id: id,
				date: "2026-10-30",
				type: "credit",
				amount: 150,
				description: "x",
				reference: "R1",
			})) as Row;
		await host.action('reconcile', { transaction_id: tx.id, linked_type: "invoice", linked_id: inv.id });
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
			host.action('reconcile', { transaction_id: tx.id, linked_type: "invoice", linked_id: inv.id }),
			"already_reconciled",
		);
		await refusal(
			host.action('reconcile', { transaction_id: tx.id, linked_type: "manual" }),
			"already_reconciled",
		);
	});

	it("refuses a debit against an invoice", async () => {
		const { host, id } = await setup();
		const tx = (await host.action('addTransaction', {
				account_id: id,
				date: "2026-10-30",
				type: "debit",
				amount: 5,
				description: "x",
			})) as Row;
		await refusal(
			host.action('reconcile', { transaction_id: tx.id, linked_type: "invoice", linked_id: uid("i") }),
			"not_a_credit",
		);
	});
});

it("snapshotBalance keeps one row a day", async () => {
	const { host, rows, id } = await setup();
	await host.action('snapshotBalance', { account_id: id });
	await host.action('snapshotBalance', { account_id: id });
	expect(rows("bank_balance_history")).toHaveLength(1);
	expect(Number(rows("bank_balance_history")[0].balance)).toBe(1000);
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
