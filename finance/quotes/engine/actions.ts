import {
	ActionRefusal,
	type ExtensionAction,
	todayIn,
} from "@zveltio/sdk/extension";

// What quotes does beyond plain edits, as actions (`POST /ext/finance/quotes/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API: a refusal rolls back everything the action wrote, the claimed
// number included. Numbers and invoices are invoicing's: its actions run here
// through the engine (`host.actions.run`, manifest `calls`), in the same
// transaction, so one place decides how a number is claimed and an invoice is
// totalled. Sending, accepting, rejecting and the internal approval are
// plain edits of `status` and `approval_status`; the status rule on `quotes`
// keeps the order. Who may do what is the engine's rules, not this file's.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const INVOICING = "finance/invoicing";

/** An action of invoicing, run by the engine; without invoicing the engine answers 404. */
function invoicing(host: Host, action: string, input: Row): Promise<unknown> {
	if (!host.actions)
		throw new ActionRefusal(
			409,
			"engine_too_old",
			"This engine cannot run another extension's action.",
		);
	return host.actions.run(INVOICING, action, input);
}

const Q = "quotes";
const QL = "quote_lines";
// Romania's standard VAT rate since 1 August 2025 (Legea 141/2025), for a line that states none.
const STANDARD_VAT = 21;
const round2 = (x: number) => Math.round(x * 100) / 100;

function addDays(iso: string, days: number): string {
	const d = new Date(`${iso}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

type LineIn = {
	product?: string;
	description?: string;
	quantity?: number;
	unit_price?: number;
	tax_rate?: number;
	discount?: number;
	sort_order?: number;
};

type QuoteIn = Row & {
	title: string;
	client_id?: string;
	client_name?: string;
	valid_until?: string;
	valid_days?: number;
	discount_percent?: number;
	series?: string;
	lines: LineIn[];
};

const HEADER = [
	"currency",
	"tax_rate",
	"notes",
	"terms",
	"footer_notes",
	"po_number",
];

/**
 * Whether the firm charges VAT, as invoicing's company profile says (Cod fiscal
 * art. 310): a quote names the price its invoice will. Someone who may not read
 * the profile still writes quotes, at the rates they state.
 */
async function chargesVat(host: Host): Promise<boolean> {
	const res = await host.collections
		.list("company_profile", { sort: "created_at", order: "asc", limit: 1, count: "none" })
		.catch((err) => {
			if ((err as { status?: number }).status === 403) return { records: [] };
			throw err;
		});
	return (res.records as Row[])[0]?.vat_payer !== false;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A line that names a product, by its code or id, takes from it what the caller leaves out. */
async function fromProduct(host: Host, { product: key, ...given }: LineIn, currency: string) {
	const l = { ...given, description: given.description || undefined };
	if (!key) {
		if (!l.description) throw new ActionRefusal(400, "line_empty", "A line has a description or a product.");
		return { ...l, product_id: null, description: l.description };
	}
	const p = UUID.test(key)
		? await host.collections.read("products", key)
		: ((await host.collections.list("products", { filter: { sku: key }, limit: 1, count: "none" })).records as Row[])[0];
	if (!p?.is_active) throw new ActionRefusal(404, "product_not_found", `There is no active product "${key}".`);
	if (l.unit_price === undefined && p.currency !== currency)
		throw new ActionRefusal(409, "product_currency", `${p.name} is priced in ${p.currency}, the quote is in ${currency}: state the line's price.`);
	return {
		...l,
		product_id: String(p.id),
		description: l.description ?? String(p.name),
		unit_price: l.unit_price ?? Number(p.sale_price),
		tax_rate: l.tax_rate ?? Number(p.tax_rate),
	};
}

/** A quote and its lines, its totals computed from them and its number claimed from a `quote` series. */
const createQuote: ExtensionAction = async (input, host) => {
	const d = input as QuoteIn;
	const disc = d.discount_percent ?? 0;
	const partner = d.client_id ? await host.collections.read("partners", d.client_id) : null;
	if (d.client_id && !partner) throw new ActionRefusal(404, "client_not_found", "No such client.");
	const client_name = d.client_name || partner?.legal_name || partner?.name;
	if (!client_name) throw new ActionRefusal(422, "client_required", "Pick the client, or name a one-off one.");
	const withVat = await chargesVat(host);
	const named: Awaited<ReturnType<typeof fromProduct>>[] = [];
	for (const l of d.lines) named.push(await fromProduct(host, l, (d.currency as string) || "RON"));
	const lines = named.map((l, i) => {
		const quantity = l.quantity ?? 1;
		const unit_price = l.unit_price ?? 0;
		const tax_rate = withVat ? (l.tax_rate ?? (d.tax_rate as number | undefined) ?? STANDARD_VAT) : 0;
		const discount = l.discount ?? 0;
		const net = quantity * unit_price * (1 - discount / 100);
		const base = net * (1 - disc / 100);
		const vat = round2((base * tax_rate) / 100);
		return {
			product_id: l.product_id,
			description: l.description,
			quantity,
			unit_price,
			tax_rate,
			discount,
			net,
			base,
			vat,
			sort_order: l.sort_order ?? i,
		};
	});
	const gross = lines.reduce((s, x) => s + x.net, 0);
	const subtotal = lines.reduce((s, x) => s + x.base, 0);
	const tax = lines.reduce((s, x) => s + x.vat, 0);
	const issue = todayIn(host.timezone);

	const claimed = (await invoicing(host, "claimQuoteNumber", {
		...(d.series && { series: d.series }),
	})) as { number: string };
	const quote = await host.collections.insert(Q, {
		...Object.fromEntries(
			HEADER.filter((k) => d[k] !== undefined && d[k] !== "").map((k) => [
				k,
				d[k],
			]),
		),
		...(!withVat && { tax_rate: 0 }),
		number: claimed.number,
		title: d.title,
		client_id: partner?.id ?? null,
		client_name,
		client_email: d.client_email || partner?.email || null,
		issue_date: issue,
		valid_until: d.valid_until || addDays(issue, d.valid_days ?? 30),
		discount_percent: disc,
		discount_amount: round2(gross - subtotal),
		subtotal: round2(subtotal),
		tax_amount: round2(tax),
		total: round2(subtotal + tax),
	});
	for (const x of lines) {
		await host.collections.insert(QL, {
			quote_id: quote.id,
			product_id: x.product_id,
			description: x.description,
			quantity: x.quantity,
			unit_price: x.unit_price,
			tax_rate: x.tax_rate,
			discount: x.discount,
			total: round2(x.base + x.vat),
			sort_order: x.sort_order,
		});
	}
	return quote;
};

/**
 * An accepted quote becomes an invoice, through invoicing's own `createInvoice`:
 * a number from the invoice series, the seller copied, the VAT rules checked.
 * The quote records the invoice only if nobody did since it was read
 * (`expect`), so a second conversion running alongside fails and rolls back
 * its invoice and its number: a customer is never billed twice for one quote.
 */
const convertToInvoice: ExtensionAction = async (input, host) => {
	const d = input as {
		id: string;
		series?: string;
		exchange_rate?: number;
		due_days?: number;
		client_tax_id?: string;
	};
	const q = await host.collections.read(Q, d.id);
	if (!q) throw new ActionRefusal(404, "quote_not_found", "No such quote.");
	if (q.status !== "accepted")
		throw new ActionRefusal(
			409,
			"quote_not_accepted",
			"Only an accepted quote becomes an invoice.",
		);
	if (q.converted_to_invoice_id)
		throw new ActionRefusal(
			409,
			"quote_converted",
			"This quote is already invoiced.",
		);

	const lines: Row[] = [];
	for (let page = 1; ; page++) {
		const res = await host.collections.list(QL, {
			filter: { quote_id: d.id },
			sort: "sort_order",
			order: "asc",
			limit: 500,
			page,
			count: "none",
		});
		const rows = (res.records as Row[]) ?? [];
		lines.push(...rows);
		if (rows.length < 500) break;
	}
	const inv = (await invoicing(host, "createInvoice", {
			client_id: q.client_id ?? undefined,
			client_name: q.client_name,
			client_email: q.client_email ?? undefined,
			// The partner's own unless given: a quote does not carry it, an invoice to a company must (Cod fiscal art. 319).
			client_tax_id: d.client_tax_id,
			currency: q.currency,
			exchange_rate: d.exchange_rate,
			series: d.series,
			due_days: d.due_days,
			discount_percent: Number(q.discount_percent ?? 0),
			notes: q.notes ?? undefined,
			footer_notes: q.footer_notes ?? undefined,
			po_number: q.po_number ?? undefined,
			// An invoice line has no discount of its own: it is folded into the unit price.
			lines: lines.map((l) => ({
				product: l.product_id ?? undefined,
				description: String(l.description),
				quantity: Number(l.quantity),
				// Six decimals, not two: a rounded unit price would move the total by a cent.
				unit_price:
					Math.round(
						Number(l.unit_price) * (1 - Number(l.discount ?? 0) / 100) * 1e6,
					) / 1e6,
				tax_rate: Number(l.tax_rate),
				sort_order: Number(l.sort_order),
				metadata: { quote_id: d.id },
			})),
	})) as Row;
	await host.collections.update(
		Q,
		d.id,
		{ converted_to_invoice_id: inv.id },
		{ expect: { status: ["accepted"], converted_to_invoice_id: [null] } },
	);
	return inv;
};

/** Quotes one run expires at most: a job makes at most 1,000 data API calls. */
const MAX_EXPIRED = 500;

/** Sent quotes whose validity has passed become expired. The engine runs it every hour (`jobs.ts`). */
export async function expireQuotes(host: Pick<Host, "collections" | "timezone">) {
	const late = await host.collections.list("quotes", {
		filter: { status: "sent", valid_until: { lt: todayIn(host.timezone) } },
		sort: "valid_until",
		order: "asc",
		limit: MAX_EXPIRED,
		count: "none",
	});
	const quotes = late.records as { id: string }[];
	for (const q of quotes)
		await host.collections.update("quotes", q.id, { status: "expired" }, { expect: { status: ["sent"] } });
	return { expired: quotes.length };
}

/**
 * A draft of one line, with a title and a value, begun from another extension's
 * screen (a CRM deal). The rest is written on the quote itself.
 */
const quickQuote: ExtensionAction = async (input, host) => {
	const { title, client_id, currency, amount } = input as {
		title: string;
		client_id: string;
		currency?: string;
		amount?: number | string | null;
	};
	const unit_price = Number(amount || 0);
	if (!(unit_price >= 0)) throw new ActionRefusal(422, "bad_amount", "The value is a number, not below zero.");
	return createQuote(
		{ title, client_id, ...(currency && { currency }), lines: [{ description: title, quantity: 1, unit_price }] },
		host,
	);
};

export const quotesActions: Record<string, ExtensionAction> = {
	createQuote,
	quickQuote,
	convertToInvoice,
};
