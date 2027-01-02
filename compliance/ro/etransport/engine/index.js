// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  errors;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message, errors) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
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
var C = "etransport_declarations";
async function load(host, id) {
  const row = await host.collections.read(C, id);
  if (!row)
    throw new ActionRefusal(404, "declaration_not_found", "No such declaration.");
  return row;
}
async function described(host, goods) {
  const skus = [...new Set(goods.flatMap((g) => g.product?.trim() || []))];
  const found = skus.length ? await host.collections.list("products", { filter: { sku: { in: skus } }, limit: 500, count: "none" }) : { records: [] };
  const bySku = new Map(found.records.map((p) => [String(p.sku), p]));
  return goods.map(({ product, ...g }, i) => {
    const sku = product?.trim();
    const p = sku ? bySku.get(sku) : undefined;
    if (sku && !p)
      throw new ActionRefusal(400, "product_not_found", `No product with the SKU ${sku}.`);
    const description = g.description || p?.name;
    if (!description)
      throw new ActionRefusal(400, "description_required", `Line ${i + 1}: name a product, or say what the goods are.`);
    const tariff = g.tariff_code || p?.nc_code;
    return { ...g, description, ...tariff ? { tariff_code: tariff } : {}, ...g.unit || p?.unit ? { unit: g.unit || p?.unit } : {}, ...p ? { product_id: p.id } : {} };
  });
}
var create = async (input, host) => {
  const { goods, ...rest } = input;
  const total = goods.reduce((sum, g) => sum + (g.weight_kg ?? 0), 0);
  return host.collections.insert(C, {
    ...rest,
    goods: await described(host, goods),
    total_weight_kg: Math.round(total * 1000) / 1000,
    status: "draft"
  });
};
var recordUit = async (input, host) => {
  const { id, uit, note } = input;
  const row = await load(host, id);
  if (row.status !== "draft") {
    throw new ActionRefusal(409, "declaration_not_draft", `A ${String(row.status)} declaration already has its UIT or is closed.`);
  }
  return host.collections.update(C, id, {
    uit: uit.trim(),
    status: "declared",
    anaf_response: { source: "manual", recorded_at: new Date().toISOString(), note: note ?? null }
  }, { expect: { status: ["draft"] } });
};
var complete = async (input, host) => {
  const { id } = input;
  const row = await load(host, id);
  if (row.status !== "declared" && row.status !== "in_transit") {
    throw new ActionRefusal(409, "declaration_not_open", `A ${String(row.status)} declaration cannot be completed.`);
  }
  return host.collections.update(C, id, { status: "completed" }, { expect: { status: ["declared", "in_transit"] } });
};
var cancel = async (input, host) => {
  const { id } = input;
  const row = await load(host, id);
  if (row.status === "completed" || row.status === "cancelled") {
    throw new ActionRefusal(409, "declaration_closed", `A ${String(row.status)} declaration cannot be cancelled.`);
  }
  return host.collections.update(C, id, { status: "cancelled" }, { expect: { status: ["draft", "declared", "in_transit"] } });
};
var etransportActions = { create, recordUit, complete, cancel };

// engine/index.ts
var extension = {
  actions: etransportActions
};
var engine_default = extension;
export {
  engine_default as default
};
