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
// engine/actions.ts
var INVOICING = "finance/invoicing";
function invoicing(host, action, input) {
  if (!host.actions)
    throw new ActionRefusal(409, "engine_too_old", "This engine cannot run another extension's action.");
  return host.actions.run(INVOICING, action, input);
}
var Q = "quotes";
var QL = "quote_lines";
var STANDARD_VAT = 21;
var round2 = (x) => Math.round(x * 100) / 100;
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
var HEADER = [
  "currency",
  "tax_rate",
  "notes",
  "terms",
  "footer_notes",
  "po_number"
];
async function chargesVat(host) {
  const res = await host.collections.list("company_profile", { sort: "created_at", order: "asc", limit: 1, count: "none" }).catch((err) => {
    if (err.status === 403)
      return { records: [] };
    throw err;
  });
  return res.records[0]?.vat_payer !== false;
}
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function fromProduct(host, { product: key, ...given }, currency) {
  const l = { ...given, description: given.description || undefined };
  if (!key) {
    if (!l.description)
      throw new ActionRefusal(400, "line_empty", "A line has a description or a product.");
    return { ...l, product_id: null, description: l.description };
  }
  const p = UUID.test(key) ? await host.collections.read("products", key) : (await host.collections.list("products", { filter: { sku: key }, limit: 1, count: "none" })).records[0];
  if (!p?.is_active)
    throw new ActionRefusal(404, "product_not_found", `There is no active product "${key}".`);
  if (l.unit_price === undefined && p.currency !== currency)
    throw new ActionRefusal(409, "product_currency", `${p.name} is priced in ${p.currency}, the quote is in ${currency}: state the line's price.`);
  return {
    ...l,
    product_id: String(p.id),
    description: l.description ?? String(p.name),
    unit_price: l.unit_price ?? Number(p.sale_price),
    tax_rate: l.tax_rate ?? Number(p.tax_rate)
  };
}
var createQuote = async (input, host) => {
  const d = input;
  const disc = d.discount_percent ?? 0;
  const partner = d.client_id ? await host.collections.read("partners", d.client_id) : null;
  if (d.client_id && !partner)
    throw new ActionRefusal(404, "client_not_found", "No such client.");
  const client_name = d.client_name || partner?.legal_name || partner?.name;
  if (!client_name)
    throw new ActionRefusal(422, "client_required", "Pick the client, or name a one-off one.");
  const withVat = await chargesVat(host);
  const named = [];
  for (const l of d.lines)
    named.push(await fromProduct(host, l, d.currency || "RON"));
  const lines = named.map((l, i) => {
    const quantity = l.quantity ?? 1;
    const unit_price = l.unit_price ?? 0;
    const tax_rate = withVat ? l.tax_rate ?? d.tax_rate ?? STANDARD_VAT : 0;
    const discount = l.discount ?? 0;
    const net = quantity * unit_price * (1 - discount / 100);
    const base = net * (1 - disc / 100);
    const vat = round2(base * tax_rate / 100);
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
      sort_order: l.sort_order ?? i
    };
  });
  const gross = lines.reduce((s, x) => s + x.net, 0);
  const subtotal = lines.reduce((s, x) => s + x.base, 0);
  const tax = lines.reduce((s, x) => s + x.vat, 0);
  const issue = todayIn(host.timezone);
  const claimed = await invoicing(host, "claimQuoteNumber", {
    ...d.series && { series: d.series }
  });
  const quote = await host.collections.insert(Q, {
    ...Object.fromEntries(HEADER.filter((k) => d[k] !== undefined && d[k] !== "").map((k) => [
      k,
      d[k]
    ])),
    ...!withVat && { tax_rate: 0 },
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
    total: round2(subtotal + tax)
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
      sort_order: x.sort_order
    });
  }
  return quote;
};
var convertToInvoice = async (input, host) => {
  const d = input;
  const q = await host.collections.read(Q, d.id);
  if (!q)
    throw new ActionRefusal(404, "quote_not_found", "No such quote.");
  if (q.status !== "accepted")
    throw new ActionRefusal(409, "quote_not_accepted", "Only an accepted quote becomes an invoice.");
  if (q.converted_to_invoice_id)
    throw new ActionRefusal(409, "quote_converted", "This quote is already invoiced.");
  const lines = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(QL, {
      filter: { quote_id: d.id },
      sort: "sort_order",
      order: "asc",
      limit: 500,
      page,
      count: "none"
    });
    const rows = res.records ?? [];
    lines.push(...rows);
    if (rows.length < 500)
      break;
  }
  const inv = await invoicing(host, "createInvoice", {
    client_id: q.client_id ?? undefined,
    client_name: q.client_name,
    client_email: q.client_email ?? undefined,
    client_tax_id: d.client_tax_id,
    currency: q.currency,
    exchange_rate: d.exchange_rate,
    series: d.series,
    due_days: d.due_days,
    discount_percent: Number(q.discount_percent ?? 0),
    notes: q.notes ?? undefined,
    footer_notes: q.footer_notes ?? undefined,
    po_number: q.po_number ?? undefined,
    lines: lines.map((l) => ({
      product: l.product_id ?? undefined,
      description: String(l.description),
      quantity: Number(l.quantity),
      unit_price: Math.round(Number(l.unit_price) * (1 - Number(l.discount ?? 0) / 100) * 1e6) / 1e6,
      tax_rate: Number(l.tax_rate),
      sort_order: Number(l.sort_order),
      metadata: { quote_id: d.id }
    }))
  });
  await host.collections.update(Q, d.id, { converted_to_invoice_id: inv.id }, { expect: { status: ["accepted"], converted_to_invoice_id: [null] } });
  return inv;
};
var quickQuote = async (input, host) => {
  const { title, client_id, currency, amount } = input;
  const unit_price = Number(amount || 0);
  if (!(unit_price >= 0))
    throw new ActionRefusal(422, "bad_amount", "The value is a number, not below zero.");
  return createQuote({ title, client_id, ...currency && { currency }, lines: [{ description: title, quantity: 1, unit_price }] }, host);
};
var quotesActions = {
  createQuote,
  quickQuote,
  convertToInvoice
};

// engine/index.ts
var extension = {
  name: "finance/quotes",
  category: "finance",
  mountStrategy: "subapp",
  actions: quotesActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
