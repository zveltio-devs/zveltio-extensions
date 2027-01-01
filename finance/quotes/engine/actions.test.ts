// The quotes actions on `testHost`, with invoicing's own actions on the same
// data, as the engine runs them for `host.actions.run`. The engine's own data
// API and its checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from "bun:test";
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { reading, seed } from '../../../testing/seed';
import { ActionRefusal } from "@zveltio/sdk/extension";
import { invoicingActions } from "../../invoicing/engine/actions";
import { quotesActions as a } from "./actions";
import jobs from "./jobs";

type Row = Record<string, unknown>;

function fakeHost(beforeWrite?: TestHostOptions["beforeWrite"]) {
	const invoicing = { dir: new URL("../../invoicing", import.meta.url), actions: invoicingActions };
	const host = reading(testHost({ dir: new URL("..", import.meta.url), actions: a, jobs, with: [invoicing], beforeWrite }));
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

async function setup(beforeWrite?: TestHostOptions["beforeWrite"]) {
	const f = fakeHost(beforeWrite);
	seed(f.host, "document_series", {
		doc_type: "quote",
		series: "QUO",
		next_number: 3,
		padding: 4,
		is_default: true,
	});
	seed(f.host, "document_series", {
		doc_type: "invoice",
		series: "INV",
		next_number: 7,
		padding: 4,
		is_default: true,
	});
	return f;
}

const QUOTE = {
	title: "Website",
	client_name: "Client SRL",
	discount_percent: 10,
	lines: [
		{
			description: "Design",
			quantity: 2,
			unit_price: 100,
			tax_rate: 19,
			discount: 50,
		},
		{ description: "Hosting", quantity: 1, unit_price: 50, tax_rate: 9 },
	],
};

describe("createQuote", () => {
	it("names no VAT for a firm that is not registered, nor does its invoice", async () => {
		const { host, rows } = await setup();
		seed(host, "company_profile", { name: "Mic SRL", vat_payer: false });
		const q = (await host.action('createQuote', { ...QUOTE, tax_rate: 21 })) as Row;
		expect(q).toMatchObject({ tax_rate: 0, tax_amount: 0, total: 135 });
		expect(rows("quote_lines").map((l) => l.tax_rate)).toEqual([0, 0]);
		rows("quotes")[0]!.status = "accepted";
		expect(await host.action('convertToInvoice', { id: q.id })).toMatchObject({ vat_regime: "not_registered", total: 135 });
	});

	it("claims a quote number and totals the lines", async () => {
		const { host, rows } = await setup();
		const q = await host.action('createQuote', QUOTE);
		// net 100 + 50 = 150; less 10 % = 135; VAT 90*19 % + 45*9 % = 17.10 + 4.05
		expect(q).toMatchObject({
			number: "QUO-0003",
			subtotal: 135,
			discount_amount: 15,
			tax_amount: 21.15,
			total: 156.15,
		});
		expect(rows("quote_lines").map((l) => l.total)).toEqual([107.1, 49.05]);
		expect(rows("document_series")[0].next_number).toBe(4);
	});

	it("refuses without a quote series", async () => {
		const { host } = fakeHost();
		await refusal(host.action('createQuote', QUOTE), "no_series");
	});
});

describe("convertToInvoice", () => {
	async function accepted(beforeWrite?: TestHostOptions["beforeWrite"]) {
		const f = await setup(beforeWrite);
		const q = await f.host.action('createQuote', QUOTE);
		f.rows("quotes")[0]!.status = "accepted";
		return { ...f, q };
	}

	it("invoices an accepted quote once, its line discounts folded into the price", async () => {
		const { host, rows, q } = await accepted();
		const inv = await host.action('convertToInvoice', { id: q.id });
		expect(inv).toMatchObject({
			client_name: "Client SRL",
			subtotal: 135,
			total: 156.15,
		});
		expect(rows("invoice_lines").map((l) => l.unit_price)).toEqual([50, 50]);
		expect(rows("quotes")[0].converted_to_invoice_id).toBe(inv.id);
		await refusal(
			host.action('convertToInvoice', { id: q.id }),
			"quote_converted",
		);
	});

	it("quotes a partner and a product, and invoices both as picked, the product retired since", async () => {
		const { host, rows } = await setup();
		const c = seed(host, "partners", { name: "Alfa", legal_name: "Alfa SRL", type: "company", tax_id: "14399840", country: "RO", email: "a@alfa.test", payment_terms: 10 });
		const p = seed(host, "products", { sku: "CAM", name: "Camera", unit: "buc", sale_price: 300, currency: "RON", tax_rate: 21, is_active: true });
		const q = (await host.action('createQuote', { title: "t", client_id: c.id, lines: [{ product: "CAM", quantity: 2 }] })) as Row;
		expect(q).toMatchObject({ client_id: c.id, client_name: "Alfa SRL", client_email: "a@alfa.test", total: 726 });
		rows("quotes")[0]!.status = "accepted";
		Object.assign(p, { is_active: false, sale_price: 999 });
		expect(await host.action('convertToInvoice', { id: q.id })).toMatchObject({ client_id: c.id, client_tax_id: "14399840", total: 726 });
		expect(rows("invoice_lines")[0]).toMatchObject({ product_id: p.id, description: "Camera", unit: "buc" });
		await refusal(host.action('createQuote', { ...QUOTE, lines: [{ product: "CAM" }] }), "product_not_found");
		await refusal(host.action('createQuote', { ...QUOTE, client_name: undefined }), "client_required");
	});

	it("a line discount does not move the invoice total by a cent", async () => {
		const { host, rows } = await setup();
		const q = await host.action('createQuote', {
				title: "t",
				client_name: "c",
				tax_rate: 9,
				lines: [
					{ description: "x", quantity: 3, unit_price: 33.33, discount: 10 },
				],
			});
		rows("quotes")[0]!.status = "accepted";
		const inv = await host.action('convertToInvoice', { id: q.id });
		expect([inv.subtotal, inv.total]).toEqual([q.subtotal, q.total]);
		expect(q.tax_amount).toBe(8.1);
	});

	it("refuses a quote that is not accepted", async () => {
		const { host } = await setup();
		const q = await host.action('createQuote', QUOTE);
		await refusal(
			host.action('convertToInvoice', { id: q.id }),
			"quote_not_accepted",
		);
	});

	it("a conversion that lost the race fails, so its invoice rolls back", async () => {
		// Both read the quote unconverted; the other one records its invoice first.
		const { host, q } = await accepted((w) => {
			if (w.op === "update" && w.collection === "quotes") w.rows("quotes")[0]!.converted_to_invoice_id = "other";
		});
await expect(host.action('convertToInvoice', { id: q.id })).rejects.toMatchObject({ code: "precondition_failed" });
	});
});

it("begins a draft of one line from a title and a value", async () => {
	const { host } = await setup();
	const partner = seed(host, "partners", { name: "Client SRL", is_customer: true });
	const of = (amount: unknown) => host.action('quickQuote', { title: "Montaj", client_id: partner.id, currency: "EUR", amount }) as Promise<Row>;
	expect(await of("1500.50")).toMatchObject({ title: "Montaj", client_name: "Client SRL", currency: "EUR", subtotal: 1500.5 });
	expect(await of(null)).toMatchObject({ subtotal: 0 });
	await refusal(of(-1), "bad_amount");
});

describe("the hourly job", () => {
	it("expires a sent quote whose validity has passed, and no other", async () => {
		const { host, rows } = fakeHost();
		const add = (status: string, valid_until: string | null) => seed(host, "quotes", { number: crypto.randomUUID(), title: "t", client_name: "c", issue_date: "2020-01-01", status, valid_until });
		await add("sent", "2020-01-31");
		await add("sent", "2999-01-31");
		await add("sent", null);
		await add("draft", "2020-01-31");
		await host.job("expiry");
		expect(rows("quotes").map((q) => q.status)).toEqual(["expired", "sent", "sent", "draft"]);
	});
});
