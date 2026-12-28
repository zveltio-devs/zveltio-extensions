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
// engine/deadline.ts
var DAY = 86400000;
var at = (date) => Date.parse(`${date}T00:00:00Z`);
var iso = (ms) => new Date(ms).toISOString().slice(0, 10);
var addDays = (date, days) => iso(at(date) + days * DAY);
function easter(year) {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  return Date.UTC(year, month - 1, (d + e + 114) % 31 + 1) + 13 * DAY;
}
var FIXED = ["01-01", "01-02", "01-06", "01-07", "01-24", "05-01", "06-01", "08-15", "11-30", "12-01", "12-25", "12-26"];
var MOVING = [-2, 0, 1, 49, 50];
function isWorkingDay(date) {
  const weekday = new Date(at(date)).getUTCDay();
  if (weekday === 0 || weekday === 6 || FIXED.includes(date.slice(5)))
    return false;
  return !MOVING.includes((at(date) - easter(Number(date.slice(0, 4)))) / DAY);
}
function addWorkingDays(date, days) {
  let d = date;
  for (let left = days;left > 0; ) {
    d = addDays(d, 1);
    if (isWorkingDay(d))
      left--;
  }
  return d;
}
var fileBy = (invoiceDate) => addWorkingDays(invoiceDate, 5);

// engine/anaf.ts
var ANAF_IDP = "https://logincert.anaf.ro/anaf-oauth2/v1";
var INVOICES = "efactura_invoices";
var LINES = "efactura_lines";
var FILES = "efactura_files";
var MESSAGES = "efactura_messages";
var SETTINGS = "efactura_settings";
function fromBase64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function authorizeUrl(clientId, redirectUri, state) {
  const url = new URL(`${ANAF_IDP}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("token_content_type", "jwt");
  url.searchParams.set("state", state);
  return url.toString();
}

// engine/ubl-generator.ts
function escapeXml(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function formatDate(d) {
  if (!d)
    return "";
  if (d instanceof Date)
    return d.toISOString().slice(0, 10);
  return String(d).split("T")[0];
}
function vatId(cui, country) {
  const v = String(cui ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!v)
    return "";
  const of = (country || "RO").toUpperCase();
  const prefix = of === "GR" ? "EL" : of;
  return v.startsWith(prefix) ? v : `${prefix}${v}`;
}
var NO_TAX_CODE = "0".repeat(13);
function isPrivatePerson(inv) {
  const code = String(inv.buyer_cui ?? "").trim();
  return code ? /^\d{13}$/.test(code) : inv.buyer_type === "individual";
}
function buyerVatId(inv) {
  if (inv.vat_regime === "not_registered" || isPrivatePerson(inv))
    return "";
  const romanian = (inv.buyer_country || "RO").toUpperCase() === "RO";
  if (romanian && inv.vat_regime !== "reverse_charge" && !/^\s*RO/i.test(inv.buyer_cui ?? ""))
    return "";
  return vatId(inv.buyer_cui, inv.buyer_country);
}
var chargesVat = (regime) => !regime || regime === "standard" || regime === "vat_on_collection";
function vatCategory(regime, rate) {
  if (regime === "not_registered")
    return { id: "O" };
  if (regime === "reverse_charge")
    return { id: "AE", percent: 0 };
  if (!chargesVat(regime))
    return { id: "E", percent: 0 };
  return rate === 0 ? { id: "Z", percent: 0 } : { id: "S", percent: rate };
}
var REASON_CODES = { O: "VATEX-EU-O", AE: "VATEX-EU-AE" };
var price = (n) => n.toFixed(6).replace(/0{1,4}$/, "");
var round2 = (n) => Math.round(n * 100) / 100;
var UNIT_CODES = {
  buc: "H87",
  bucata: "H87",
  bucati: "H87",
  piece: "H87",
  pcs: "H87",
  kg: "KGM",
  kilogram: "KGM",
  g: "GRM",
  gram: "GRM",
  t: "TNE",
  to: "TNE",
  tona: "TNE",
  tone: "TNE",
  tonne: "TNE",
  l: "LTR",
  litru: "LTR",
  litri: "LTR",
  litre: "LTR",
  ml: "MLT",
  m: "MTR",
  metru: "MTR",
  metri: "MTR",
  km: "KMT",
  mp: "MTK",
  m2: "MTK",
  mc: "MTQ",
  m3: "MTQ",
  ora: "HUR",
  ore: "HUR",
  h: "HUR",
  hour: "HUR",
  zi: "DAY",
  zile: "DAY",
  day: "DAY",
  luna: "MON",
  luni: "MON",
  month: "MON",
  an: "ANN",
  ani: "ANN",
  year: "ANN",
  set: "SET",
  pereche: "PR",
  cursa: "C62",
  serviciu: "C62"
};
function unitCode(unit) {
  const raw = String(unit ?? "").trim();
  if (!raw)
    return "C62";
  const mapped = UNIT_CODES[raw.toLowerCase().replace(/[.\s]/g, "")];
  if (mapped)
    return mapped;
  return /^[A-Z0-9]{1,3}$/i.test(raw) ? raw.toUpperCase() : "C62";
}
var COUNTY_CODES = {
  alba: "AB",
  arad: "AR",
  arges: "AG",
  bacau: "BC",
  bihor: "BH",
  "bistrita-nasaud": "BN",
  bistritanasaud: "BN",
  botosani: "BT",
  braila: "BR",
  brasov: "BV",
  bucuresti: "B",
  "municipiul bucuresti": "B",
  buzau: "BZ",
  calarasi: "CL",
  "caras-severin": "CS",
  carasseverin: "CS",
  cluj: "CJ",
  constanta: "CT",
  covasna: "CV",
  dambovita: "DB",
  dolj: "DJ",
  galati: "GL",
  giurgiu: "GR",
  gorj: "GJ",
  harghita: "HR",
  hunedoara: "HD",
  ialomita: "IL",
  iasi: "IS",
  ilfov: "IF",
  maramures: "MM",
  mehedinti: "MH",
  mures: "MS",
  neamt: "NT",
  olt: "OT",
  prahova: "PH",
  salaj: "SJ",
  "satu mare": "SM",
  satumare: "SM",
  sibiu: "SB",
  suceava: "SV",
  teleorman: "TR",
  timis: "TM",
  tulcea: "TL",
  valcea: "VL",
  vaslui: "VS",
  vrancea: "VN"
};
function countySubdivision(county, country) {
  const raw = String(county ?? "").trim();
  if (!raw)
    return "";
  if (/^RO-[A-Z]{1,2}$/i.test(raw))
    return raw.toUpperCase();
  if ((country || "RO").toUpperCase() !== "RO")
    return raw;
  const key = raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0219/g, "s").replace(/\u021b/g, "t").trim();
  if (Object.values(COUNTY_CODES).includes(raw.toUpperCase()))
    return `RO-${raw.toUpperCase()}`;
  const code = COUNTY_CODES[key] ?? COUNTY_CODES[key.replace(/[\s-]/g, "")];
  return code ? `RO-${code}` : raw;
}
function cityName(city, subdivision) {
  const raw = String(city ?? "").trim();
  if (!raw || subdivision.toUpperCase() !== "RO-B")
    return raw;
  const m = raw.match(/(?:sector(?:ul)?\s*|^s)\s*([1-6])$/i);
  return m ? `SECTOR${m[1]}` : raw;
}
function postalAddress(street, city, county, country) {
  if (!street && !city)
    return "";
  const sub = countySubdivision(county, country);
  const locality = cityName(city, sub);
  return `<cac:PostalAddress>` + (street ? `<cbc:StreetName>${escapeXml(street)}</cbc:StreetName>` : "") + (locality ? `<cbc:CityName>${escapeXml(locality)}</cbc:CityName>` : "") + (sub ? `<cbc:CountrySubentity>${escapeXml(sub)}</cbc:CountrySubentity>` : "") + `<cac:Country><cbc:IdentificationCode>${escapeXml(country || "RO")}</cbc:IdentificationCode></cac:Country>` + `</cac:PostalAddress>`;
}
function addressProblems(inv) {
  const party = (who) => {
    const country = (inv[`${who}_country`] || "RO").toUpperCase();
    const sub = countySubdivision(inv[`${who}_county`], country);
    const city = cityName(inv[`${who}_city`], sub);
    const out = [];
    if (!inv[`${who}_address`]?.trim())
      out.push(`${who}_address is missing`);
    if (!city)
      out.push(`${who}_city is missing`);
    if (country !== "RO")
      return out;
    if (!sub)
      out.push(`${who}_county is missing`);
    else if (!/^RO-[A-Z]{1,2}$/.test(sub))
      out.push(`${who}_county is not a county of Romania`);
    else if (sub === "RO-B" && city && !/^SECTOR[1-6]$/.test(city))
      out.push(`${who}_city must name the sector in Bucharest, "Sector 1" to "Sector 6"`);
    return out;
  };
  return [...party("seller"), ...party("buyer")];
}
function vatProblems(inv) {
  const out = [];
  const regime = inv.vat_regime;
  if (regime === "exempt" || regime === "non_taxable") {
    if (!inv.vat_exemption_reason?.trim())
      out.push("vat_exemption_reason must state the legal basis for charging no VAT");
    if ((inv.buyer_country || "RO").toUpperCase() !== "RO") {
      out.push("a supply without VAT to a buyer outside Romania (an export, an intra-Community supply or a service taxed abroad) is not filed in e-Factura");
    }
  }
  if (regime === "reverse_charge" && (isPrivatePerson(inv) || !inv.buyer_cui?.trim())) {
    out.push("buyer_cui must be the tax code of a firm: a reverse charge names who pays the VAT");
  } else if (!inv.buyer_cui?.trim() && !isPrivatePerson(inv)) {
    out.push('buyer_cui is missing: a firm is named by its tax code; for a private person choose "Person" as the type of buyer');
  }
  if (inv.currency !== "RON" && !((inv.exchange_rate ?? 0) > 0))
    out.push("exchange_rate is missing: the VAT is stated in lei too");
  return out;
}
function generateUBLXML(invoice) {
  const lines = invoice.lines;
  const currency = escapeXml(invoice.currency);
  const regime = invoice.vat_regime;
  const registered = regime !== "not_registered";
  const buyerVat = buyerVatId(invoice);
  const buyerCode = invoice.buyer_cui?.trim() || (isPrivatePerson(invoice) ? NO_TAX_CODE : "");
  const foreign = invoice.currency !== "RON";
  const vatGroups = new Map;
  for (const line of lines) {
    const rate = chargesVat(regime) ? line.vat_rate : 0;
    const group = vatGroups.get(rate) ?? { taxable: 0, vat: 0 };
    group.taxable += Number(line.line_total) - Number(line.vat_amount);
    group.vat += Number(line.vat_amount);
    vatGroups.set(rate, group);
  }
  const taxSubtotals = [...vatGroups].map(([rate, amounts]) => {
    const { id, percent } = vatCategory(regime, rate);
    const why = invoice.vat_exemption_reason?.trim();
    return `
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="${currency}">${amounts.taxable.toFixed(2)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="${currency}">${amounts.vat.toFixed(2)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:ID>${id}</cbc:ID>
          ${percent === undefined ? "" : `<cbc:Percent>${percent}</cbc:Percent>`}
          ${REASON_CODES[id] ? `<cbc:TaxExemptionReasonCode>${REASON_CODES[id]}</cbc:TaxExemptionReasonCode>` : ""}
          ${why && !chargesVat(regime) ? `<cbc:TaxExemptionReason>${escapeXml(why)}</cbc:TaxExemptionReason>` : ""}
          <cac:TaxScheme>
            <cbc:ID>VAT</cbc:ID>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>`;
  }).join(`
`);
  const invoiceLines = lines.map((line, i) => {
    const { id, percent } = vatCategory(regime, line.vat_rate);
    return `
    <cac:InvoiceLine>
      <cbc:ID>${i + 1}</cbc:ID>
      <cbc:InvoicedQuantity unitCode="${unitCode(line.unit)}">${line.quantity}</cbc:InvoicedQuantity>
      <cbc:LineExtensionAmount currencyID="${currency}">${(line.line_total - line.vat_amount).toFixed(2)}</cbc:LineExtensionAmount>
      <cac:Item>
        <cbc:Description>${escapeXml(line.description)}</cbc:Description>
        <cbc:Name>${escapeXml(line.description)}</cbc:Name>
        <cac:ClassifiedTaxCategory>
          <cbc:ID>${id}</cbc:ID>
          ${percent === undefined ? "" : `<cbc:Percent>${percent}</cbc:Percent>`}
          <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
        </cac:ClassifiedTaxCategory>
      </cac:Item>
      <cac:Price>
        <cbc:PriceAmount currencyID="${currency}">${price(line.unit_price)}</cbc:PriceAmount>
      </cac:Price>
    </cac:InvoiceLine>`;
  }).join(`
`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice
  xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">

  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${escapeXml(invoice.invoice_number)}</cbc:ID>
  <cbc:IssueDate>${formatDate(invoice.invoice_date)}</cbc:IssueDate>
  ${invoice.due_date ? `<cbc:DueDate>${formatDate(invoice.due_date)}</cbc:DueDate>` : ""}
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  ${regime === "vat_on_collection" ? "<cbc:Note>TVA la \xEEncasare</cbc:Note>" : ""}
  <cbc:DocumentCurrencyCode>${currency}</cbc:DocumentCurrencyCode>
  ${foreign ? "<cbc:TaxCurrencyCode>RON</cbc:TaxCurrencyCode>" : ""}
  ${invoice.corrects_number ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${escapeXml(invoice.corrects_number)}</cbc:ID>${invoice.corrects_date ? `<cbc:IssueDate>${formatDate(invoice.corrects_date)}</cbc:IssueDate>` : ""}</cac:InvoiceDocumentReference></cac:BillingReference>` : ""}

  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName>
        <cbc:Name>${escapeXml(invoice.seller_name)}</cbc:Name>
      </cac:PartyName>
      ${postalAddress(invoice.seller_address, invoice.seller_city, invoice.seller_county, invoice.seller_country)}
      ${registered ? `<cac:PartyTaxScheme><cbc:CompanyID>${escapeXml(vatId(invoice.seller_cui, invoice.seller_country))}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ""}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(invoice.seller_name)}</cbc:RegistrationName>
        <cbc:CompanyID>${escapeXml(registered ? invoice.seller_cui : invoice.seller_cui.replace(/^\s*RO\s*/i, ""))}</cbc:CompanyID>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>

  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyName>
        <cbc:Name>${escapeXml(invoice.buyer_name)}</cbc:Name>
      </cac:PartyName>
      ${postalAddress(invoice.buyer_address, invoice.buyer_city, invoice.buyer_county, invoice.buyer_country)}
      ${buyerVat ? `<cac:PartyTaxScheme><cbc:CompanyID>${escapeXml(buyerVat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ""}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(invoice.buyer_name)}</cbc:RegistrationName>
        ${buyerCode ? `<cbc:CompanyID>${escapeXml(buyerCode)}</cbc:CompanyID>` : ""}
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>

  ${invoice.seller_iban ? `<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>${escapeXml(invoice.seller_iban.replace(/\s+/g, ""))}</cbc:ID><cbc:Name>${escapeXml(invoice.seller_name)}</cbc:Name></cac:PayeeFinancialAccount></cac:PaymentMeans>` : ""}

  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${currency}">${invoice.vat_total.toFixed(2)}</cbc:TaxAmount>
    ${taxSubtotals}
  </cac:TaxTotal>
  ${foreign ? `<cac:TaxTotal><cbc:TaxAmount currencyID="RON">${round2(invoice.vat_total * (invoice.exchange_rate ?? 0)).toFixed(2)}</cbc:TaxAmount></cac:TaxTotal>` : ""}

  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${currency}">${invoice.subtotal.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${currency}">${invoice.subtotal.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${currency}">${invoice.total.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${currency}">${invoice.total.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

  ${invoiceLines}
</Invoice>`;
}

// engine/actions.ts
var num = (v) => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
var day = (v) => String(v ?? "").slice(0, 10);
var round22 = (n) => Math.round(n * 100) / 100;
var rate6 = (n) => Math.round(n * 1e6) / 1e6;
var opt = (v) => v === null || v === undefined || v === "" ? undefined : String(v);
async function invoice(host, id) {
  const inv = await host.collections.read(INVOICES, id);
  if (!inv)
    throw new ActionRefusal(404, "invoice_not_found", "No such e-Factura invoice.");
  return inv;
}
async function fileOf(host, invoiceId) {
  const { records } = await host.collections.list(FILES, { filter: { invoice_id: invoiceId }, limit: 1, count: "none" });
  return records[0] ?? null;
}
async function linesOf(host, invoiceId) {
  const all = [];
  for (let page = 1;; page++) {
    const { records } = await host.collections.list(LINES, {
      filter: { invoice_id: invoiceId },
      sort: "position",
      order: "asc",
      limit: 500,
      page,
      count: "none"
    });
    all.push(...records);
    if (records.length < 500)
      return all;
  }
}
function amounts(l) {
  const net = round22(num(l.quantity) * num(l.unit_price));
  const vat_amount = round22(net * num(l.vat_rate) / 100);
  return { vat_amount, line_total: round22(net + vat_amount) };
}
function sums(ls) {
  const vat_total = round22(ls.reduce((s, l) => s + num(l.vat_amount), 0));
  const total = round22(ls.reduce((s, l) => s + num(l.line_total), 0));
  return { subtotal: round22(total - vat_total), vat_total, total };
}
var differs = (a, b) => a === null || a === undefined || Math.abs(num(a) - b) > 0.011;
async function settle(host, inv) {
  const ls = await linesOf(host, inv.id);
  for (const l of ls) {
    const vat_rate = chargesVat(inv.vat_regime) ? num(l.vat_rate) : 0;
    const a = { vat_rate, ...amounts({ ...l, vat_rate }) };
    if (vat_rate === num(l.vat_rate) && !differs(l.vat_amount, a.vat_amount) && !differs(l.line_total, a.line_total))
      continue;
    await host.collections.update(LINES, l.id, a);
    Object.assign(l, a);
  }
  const now = sums(ls);
  if (round22(num(inv.subtotal)) !== now.subtotal || round22(num(inv.vat_total)) !== now.vat_total || round22(num(inv.total)) !== now.total) {
    await host.collections.update(INVOICES, String(inv.id), now, { expect: { status: EDITABLE } });
  }
  return { lines: ls, sums: now };
}
async function insertLines(host, invoiceId, ls) {
  for (const [position, l] of ls.entries())
    await host.collections.insert(LINES, { invoice_id: invoiceId, position, ...l });
}
function xmlLines(ls) {
  if (ls.length === 0)
    throw new ActionRefusal(422, "no_lines", "An invoice needs at least one line.");
  return ls.map((l) => ({
    description: String(l.description),
    quantity: num(l.quantity),
    unit: String(l.unit || "H87"),
    unit_price: num(l.unit_price),
    vat_rate: num(l.vat_rate),
    vat_amount: num(l.vat_amount),
    line_total: num(l.line_total)
  }));
}
function toInvoiceData(inv, ls) {
  return {
    invoice_number: String(inv.invoice_number),
    invoice_date: day(inv.invoice_date),
    due_date: inv.due_date ? day(inv.due_date) : undefined,
    currency: String(inv.currency || "RON"),
    exchange_rate: num(inv.exchange_rate) || undefined,
    vat_regime: opt(inv.vat_regime),
    vat_exemption_reason: opt(inv.vat_exemption_reason),
    seller_name: String(inv.seller_name),
    seller_cui: String(inv.seller_cui),
    seller_reg_com: opt(inv.seller_reg_com),
    seller_address: opt(inv.seller_address),
    seller_city: opt(inv.seller_city),
    seller_county: opt(inv.seller_county),
    seller_country: opt(inv.seller_country),
    seller_iban: opt(inv.seller_iban),
    seller_bank: opt(inv.seller_bank),
    corrects_number: opt(inv.corrects_number),
    corrects_date: inv.corrects_date ? day(inv.corrects_date) : undefined,
    buyer_name: String(inv.buyer_name),
    buyer_type: opt(inv.buyer_type),
    buyer_cui: opt(inv.buyer_cui),
    buyer_address: opt(inv.buyer_address),
    buyer_city: opt(inv.buyer_city),
    buyer_county: opt(inv.buyer_county),
    buyer_country: opt(inv.buyer_country),
    lines: xmlLines(ls),
    subtotal: num(inv.subtotal),
    vat_total: num(inv.vat_total),
    total: num(inv.total)
  };
}
var EDITABLE = ["draft", "xml_generated", "rejected"];
async function prepareXml(host, id) {
  const inv = await invoice(host, id);
  if (inv.status === "left_out")
    throw new ActionRefusal(409, "left_out", "This invoice is not filed from here; bring it back first.");
  if (!EDITABLE.includes(inv.status)) {
    throw new ActionRefusal(409, "already_submitted", "This invoice went to ANAF; its XML is the one filed.");
  }
  const now = await settle(host, inv);
  const data = toInvoiceData({ ...inv, ...now.sums }, now.lines);
  const problems = addressProblems(data);
  if (problems.length)
    throw new ActionRefusal(422, "address_incomplete", `ANAF would refuse this invoice: ${problems.join("; ")}.`);
  const vat = vatProblems(data);
  if (vat.length)
    throw new ActionRefusal(422, "vat_incomplete", `This invoice cannot be filed as it is: ${vat.join("; ")}.`);
  if (data.total > 0 && !data.due_date) {
    throw new ActionRefusal(422, "due_date_missing", "ANAF would refuse this invoice: due_date is missing, and an amount to pay needs a term.");
  }
  const xml = generateUBLXML(data);
  const file = await fileOf(host, id);
  if (file)
    await host.collections.update(FILES, file.id, { xml, pdf: null });
  else
    await host.collections.insert(FILES, { invoice_id: id, xml });
  return host.collections.update(INVOICES, id, { status: "xml_generated", problem: null }, { expect: { status: EDITABLE } });
}
var generateXml = (input, host) => prepareXml(host, input.id);
var computeTotals = async (input, host) => {
  const { id } = input;
  const inv = await invoice(host, id);
  if (!EDITABLE.includes(inv.status)) {
    throw new ActionRefusal(409, "already_submitted", "This invoice went to ANAF; it is corrected by a storno.");
  }
  return (await settle(host, inv)).sums;
};
var submit = async (input, host) => {
  const { id } = input;
  const inv = await invoice(host, id);
  if (inv.status !== "xml_generated") {
    throw new ActionRefusal(409, "not_ready", "Generate the XML first; an invoice is sent once.");
  }
  const file = await fileOf(host, id);
  if (!file?.xml || file.xml !== generateUBLXML(toInvoiceData(inv, await linesOf(host, id)))) {
    throw new ActionRefusal(409, "changed_since_xml", "The invoice changed since its XML was generated; generate it again.");
  }
  const claimed = await host.collections.update(INVOICES, id, { status: "submitting", anaf_response: null }, { expect: { status: ["xml_generated"] } });
  await host.enqueue("submit", { id });
  return claimed;
};
var checkStatus = async (input, host) => {
  const { id } = input;
  const inv = await invoice(host, id);
  if (!inv.anaf_index)
    throw new ActionRefusal(409, "not_submitted", "This invoice has no ANAF upload index.");
  return { job: await host.enqueue("checkStatus", { id }) };
};
var renderPdf = async (input, host) => {
  const { id } = input;
  await invoice(host, id);
  if (!(await fileOf(host, id))?.xml)
    throw new ActionRefusal(409, "no_xml", "Generate the XML first.");
  return { job: await host.enqueue("renderPdf", { id }) };
};
async function correctionsOf(host, number) {
  const { records } = await host.collections.list(INVOICES, { filter: { corrects_number: String(number) }, limit: 500, count: "none" });
  return records;
}
var storno = async (input, host) => {
  const { id, reason } = input;
  const o = await invoice(host, id);
  if (!["submitted", "accepted"].includes(o.status)) {
    throw new ActionRefusal(409, "not_filed", "Only a submitted or accepted invoice is reversed by storno.");
  }
  const { records } = await host.collections.list(INVOICES, { filter: { storno_of: id }, limit: 1, count: "none" });
  if (records.length)
    throw new ActionRefusal(409, "storno_exists", "This invoice already has a storno.");
  const note = (await correctionsOf(host, o.invoice_number)).find((c) => c.source_credit_note_id);
  if (note) {
    throw new ActionRefusal(409, "credit_note_exists", `Credit note ${note.invoice_number} already corrects this invoice; what is left is given back by another credit note.`);
  }
  const keep = [
    "currency",
    "exchange_rate",
    "vat_regime",
    "vat_exemption_reason",
    "seller_name",
    "seller_cui",
    "seller_reg_com",
    "seller_address",
    "seller_city",
    "seller_county",
    "seller_country",
    "seller_iban",
    "seller_bank",
    "buyer_name",
    "buyer_type",
    "buyer_cui",
    "buyer_address",
    "buyer_city",
    "buyer_county",
    "buyer_country"
  ];
  const ls = xmlLines(await linesOf(host, id)).map((l) => ({
    ...l,
    quantity: -l.quantity,
    vat_amount: -l.vat_amount,
    line_total: -l.line_total
  }));
  const reversed = await host.collections.insert(INVOICES, {
    ...Object.fromEntries(keep.map((k) => [k, o[k]])),
    invoice_number: `STORNO-${o.invoice_number}`,
    invoice_date: todayIn(host.timezone),
    file_by: fileBy(todayIn(host.timezone)),
    subtotal: -num(o.subtotal),
    vat_total: -num(o.vat_total),
    total: -num(o.total),
    corrects_number: o.invoice_number,
    corrects_date: day(o.invoice_date),
    storno_of: id,
    storno_reason: reason
  });
  await insertLines(host, reversed.id, ls);
  return reversed;
};
async function issued(host, collection, id, number) {
  try {
    if (id)
      return await host.collections.read(collection, id);
    const { records } = await host.collections.list(collection, { filter: { number: number?.trim() }, limit: 1, count: "none" });
    return records[0] ?? null;
  } catch (err) {
    if (err.status === 404) {
      throw new ActionRefusal(404, "invoicing_not_installed", "finance/invoicing is not installed.");
    }
    throw err;
  }
}
async function draftedFrom(host, field, id) {
  const { records } = await host.collections.list(INVOICES, { filter: { [field]: id }, limit: 1, count: "none" });
  return records[0];
}
async function issuedLines(host, collection, field, id) {
  const ls = [];
  for (let page = 1;; page++) {
    const { records } = await host.collections.list(collection, {
      filter: { [field]: id },
      sort: "sort_order",
      order: "asc",
      limit: 500,
      page,
      count: "none"
    });
    ls.push(...records);
    if (records.length < 500)
      return ls;
  }
}
function issuedUnder(src) {
  if (["exempt", "non_taxable"].includes(src.vat_regime) && (src.client_country || "RO").toUpperCase() !== "RO") {
    throw new ActionRefusal(422, "not_filed_here", "A supply without VAT to a buyer outside Romania is not filed in e-Factura.");
  }
  return {
    exchange_rate: src.exchange_rate ?? null,
    vat_regime: src.vat_regime || "standard",
    vat_exemption_reason: src.vat_exemption_reason ?? null,
    seller_name: src.seller_name,
    seller_cui: src.seller_tax_id,
    seller_reg_com: src.seller_reg_no ?? null,
    seller_address: src.seller_address ?? null,
    seller_city: src.seller_city ?? null,
    seller_county: src.seller_county ?? null,
    seller_country: src.seller_country || "RO",
    seller_iban: src.seller_iban ?? null,
    seller_bank: src.seller_bank ?? null,
    buyer_name: src.client_name,
    buyer_type: src.client_type || "company",
    buyer_cui: src.client_tax_id ?? null,
    buyer_address: src.client_address ?? null,
    buyer_city: src.client_city ?? null,
    buyer_county: src.client_county ?? null,
    buyer_country: src.client_country || "RO"
  };
}
var fromInvoice = async (input, host) => {
  const { invoice_id, number } = input;
  if (!invoice_id && !number?.trim())
    throw new ActionRefusal(422, "invoice_needed", "Say which invoice: its number.");
  const src = await issued(host, "invoices", invoice_id, number);
  if (!src)
    throw new ActionRefusal(404, "invoice_not_found", "No such invoice.");
  return draftInvoice(host, src);
};
async function draftInvoice(host, src) {
  const done = await draftedFrom(host, "source_invoice_id", src.id);
  if (done)
    return done;
  if (!src.number)
    throw new ActionRefusal(409, "invoice_not_issued", "A draft invoice has no number yet; send it first.");
  if (src.status === "cancelled")
    throw new ActionRefusal(409, "invoice_cancelled", "This invoice is cancelled.");
  if (src.doc_type && src.doc_type !== "invoice") {
    throw new ActionRefusal(409, "not_a_tax_invoice", "Only an invoice is filed with ANAF, not a proforma or a delivery note.");
  }
  const discount = num(src.discount_percent);
  const parties = issuedUnder(src);
  const ls = await issuedLines(host, "invoice_lines", "invoice_id", src.id);
  const drafted = await host.collections.insert(INVOICES, {
    ...parties,
    source_invoice_id: src.id,
    invoice_number: String(src.number),
    invoice_date: day(src.issue_date),
    file_by: fileBy(day(src.issue_date)),
    due_date: src.due_date ? day(src.due_date) : null,
    currency: src.currency || "RON",
    subtotal: num(src.subtotal),
    vat_total: num(src.tax_amount),
    total: num(src.total)
  });
  await insertLines(host, drafted.id, ls.map((l) => {
    const unit_price = rate6(num(l.unit_price) * (1 - discount / 100));
    return {
      description: String(l.description),
      quantity: num(l.quantity),
      unit: String(l.unit || "H87"),
      unit_price,
      vat_rate: chargesVat(src.vat_regime) ? num(l.tax_rate) : 0,
      vat_amount: chargesVat(src.vat_regime) ? round22(num(l.quantity) * num(l.unit_price) * (1 - discount / 100) * num(l.tax_rate) / 100) : 0,
      line_total: num(l.total)
    };
  }));
  return drafted;
}
var fromCreditNote = async (input, host) => {
  const { credit_note_id, number } = input;
  if (!credit_note_id && !number?.trim())
    throw new ActionRefusal(422, "credit_note_needed", "Say which credit note: its number.");
  const cn = await issued(host, "credit_notes", credit_note_id, number);
  if (!cn)
    throw new ActionRefusal(404, "credit_note_not_found", "No such credit note.");
  return draftCreditNote(host, cn);
};
async function draftCreditNote(host, cn) {
  const done = await draftedFrom(host, "source_credit_note_id", cn.id);
  if (done)
    return done;
  if (!cn.number || !["issued", "partially_applied", "applied"].includes(cn.status)) {
    throw new ActionRefusal(409, "credit_note_not_issued", "Only an issued credit note is filed with ANAF.");
  }
  const src = cn.original_invoice_id ? await issued(host, "invoices", String(cn.original_invoice_id)) : null;
  if (!src?.number) {
    throw new ActionRefusal(409, "corrects_nothing", "This credit note names no issued invoice, and ANAF asks which one it corrects.");
  }
  const storno = (await correctionsOf(host, src.number)).find((c) => c.storno_of);
  if (storno) {
    throw new ActionRefusal(409, "storno_exists", `Invoice ${src.number} is already reversed in full by ${storno.invoice_number}; a credit note would take it back twice.`);
  }
  const parties = issuedUnder(src);
  const units = new Map((await issuedLines(host, "invoice_lines", "invoice_id", src.id)).map((l) => [String(l.description).trim(), l.unit]));
  const ls = (await issuedLines(host, "credit_note_lines", "credit_note_id", cn.id)).map((l) => {
    const line = {
      description: String(l.description),
      quantity: -num(l.quantity),
      unit: String(units.get(String(l.description).trim()) || "H87"),
      unit_price: num(l.unit_price),
      vat_rate: chargesVat(src.vat_regime) ? num(l.tax_rate) : 0
    };
    return { ...line, ...amounts(line) };
  });
  const drafted = await host.collections.insert(INVOICES, {
    ...parties,
    source_credit_note_id: cn.id,
    invoice_number: String(cn.number),
    invoice_date: day(cn.issue_date),
    file_by: fileBy(day(cn.issue_date)),
    currency: cn.currency || "RON",
    corrects_number: String(src.number),
    corrects_date: day(src.issue_date),
    storno_reason: cn.reason ?? null,
    ...(cn.currency || "RON") === (src.currency || "RON") ? {} : { exchange_rate: null },
    ...sums(ls)
  });
  await insertLines(host, drafted.id, ls);
  return drafted;
}
var verify = async (input, host) => {
  const { id } = input;
  if (!await host.collections.read(SETTINGS, id))
    throw new ActionRefusal(404, "settings_not_found", "No such settings row.");
  return { job: await host.enqueue("connect", { settings_id: id }) };
};
var STATE_TTL_MS = 10 * 60000;
function sameText(a, b) {
  if (a.length !== b.length)
    return false;
  let d = 0;
  for (let i = 0;i < a.length; i++)
    d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
var startSignIn = async (input, host) => {
  const { id } = input;
  const s = await host.collections.read(SETTINGS, id);
  if (!s)
    throw new ActionRefusal(404, "settings_not_found", "No such settings row.");
  if (!s.client_id || !s.callback_url) {
    throw new ActionRefusal(422, "not_configured", "Save the ANAF client id, secret and callback URL first.");
  }
  const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
  const written = await host.collections.update(SETTINGS, id, {
    oauth_state: state,
    oauth_state_expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
    oauth_started_by: null
  });
  await host.collections.update(SETTINGS, id, { oauth_started_by: written.updated_by });
  return { redirect: authorizeUrl(String(s.client_id), String(s.callback_url), state) };
};
var finishSignIn = async (input, host) => {
  const { id, code, state } = input;
  const s = await host.collections.read(SETTINGS, id);
  const live = s?.oauth_state_expires_at && Date.parse(String(s.oauth_state_expires_at)) > Date.now();
  const startedBy = s?.oauth_started_by;
  if (!s || !live || typeof startedBy !== "string" || typeof s.oauth_state !== "string" || !sameText(s.oauth_state, state)) {
    throw new ActionRefusal(409, "sign_in_unknown", "This sign-in was not started here, or it expired. Start it again.");
  }
  const spent = await host.collections.update(SETTINGS, id, { oauth_state: null, oauth_state_expires_at: null, oauth_started_by: null }, { expect: { oauth_started_by: [startedBy] } });
  if (spent.updated_by !== startedBy) {
    throw new ActionRefusal(409, "sign_in_not_yours", "This sign-in was started by someone else. Start your own.");
  }
  return { job: await host.enqueue("connect", { settings_id: id, code }) };
};
var syncMessages = async (input, host) => {
  const { days = 30, filter } = input;
  return { job: await host.enqueue("syncMessages", filter ? { days, filter } : { days }) };
};
var downloadMessage = async (input, host) => {
  const { id } = input;
  if (!await host.collections.read(MESSAGES, id))
    throw new ActionRefusal(404, "message_not_found", "No such message.");
  return { job: await host.enqueue("downloadMessage", { id }) };
};
var SELLER = {
  seller_name: "seller_name",
  seller_cui: "seller_cif",
  seller_reg_com: "seller_reg_com",
  seller_address: "seller_address",
  seller_city: "seller_city",
  seller_county: "seller_county",
  seller_iban: "seller_iban",
  seller_bank: "seller_bank"
};
var SELLER_NEEDED = ["seller_name", "seller_cui", "seller_address", "seller_city", "seller_county"];
var createInvoice = async (input, host) => {
  const { lines: typed, ...head } = input;
  const saved = (await host.collections.list(SETTINGS, { limit: 1, count: "none" })).records[0] ?? {};
  head.vat_regime ||= saved.vat_regime || "standard";
  head.buyer_type ||= "company";
  if (head.vat_regime === "not_registered")
    head.vat_exemption_reason ||= saved.vat_exemption_reason ?? undefined;
  if (SELLER_NEEDED.some((f) => !head[f])) {
    for (const [field, from] of Object.entries(SELLER))
      head[field] ||= saved[from] ?? undefined;
    const missing = SELLER_NEEDED.filter((f) => !head[f]);
    if (missing.length) {
      throw new ActionRefusal(422, "seller_missing", `Fill in the seller here, or once in the ANAF connection's settings: ${missing.join(", ")}.`);
    }
  }
  const ls = typed.map((l) => {
    const line = {
      description: String(l.description),
      quantity: num(l.quantity ?? 1),
      unit: String(l.unit || "H87"),
      unit_price: num(l.unit_price),
      vat_rate: chargesVat(head.vat_regime) ? num(l.vat_rate) : 0
    };
    return { ...line, ...amounts(line) };
  });
  const inv = await host.collections.insert(INVOICES, { ...head, file_by: fileBy(day(head.invoice_date)), ...sums(ls) });
  await insertLines(host, inv.id, ls);
  return inv;
};
var deleteDraft = async (input, host) => {
  const { id } = input;
  const inv = await invoice(host, id);
  if (inv.status !== "draft")
    throw new ActionRefusal(409, "not_draft", "Only a draft is deleted; a filed invoice is corrected by a storno.");
  await host.collections.update(INVOICES, id, { status: "draft" }, { expect: { status: ["draft"] } });
  await host.collections.delete(INVOICES, id);
  return { deleted: id };
};
var leaveOut = async (input, host) => {
  const { id } = input;
  await invoice(host, id);
  return host.collections.update(INVOICES, id, { status: "left_out", deadline: null, problem: null }, { expect: { status: EDITABLE } });
};
var bringBack = async (input, host) => {
  const { id } = input;
  await invoice(host, id);
  return host.collections.update(INVOICES, id, { status: "draft" }, { expect: { status: ["left_out"] } });
};
var DOCUMENTS = {
  xml: { field: "xml", type: "application/xml", missing: "Generate the XML first." },
  pdf: { field: "pdf", type: "application/pdf", missing: "Render the PDF first." },
  archive: { field: "archive", type: "application/zip", missing: "ANAF's answer is not downloaded yet." }
};
var download = async (input, host) => {
  const { id, document } = input;
  const doc = DOCUMENTS[document];
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const value = (await fileOf(host, id))?.[doc.field];
  if (typeof value !== "string" || value === "")
    throw new ActionRefusal(404, "not_stored", doc.missing);
  const bytes = document === "xml" ? new TextEncoder().encode(value) : fromBase64(value);
  return { file: (await host.files.put(bytes, { contentType: doc.type })).id };
};
var messageArchive = async (input, host) => {
  const { id } = input;
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const m = await host.collections.read(MESSAGES, id);
  if (!m)
    throw new ActionRefusal(404, "message_not_found", "No such message.");
  if (typeof m.archive !== "string" || m.archive === "") {
    throw new ActionRefusal(404, "not_stored", "Fetch the archive from ANAF first.");
  }
  return { file: (await host.files.put(fromBase64(m.archive), { contentType: "application/zip" })).id };
};
var efacturaActions = {
  createInvoice,
  computeTotals,
  deleteDraft,
  leaveOut,
  bringBack,
  download,
  messageArchive,
  generateXml,
  submit,
  checkStatus,
  renderPdf,
  storno,
  fromInvoice,
  fromCreditNote,
  verify,
  startSignIn,
  finishSignIn,
  syncMessages,
  downloadMessage
};

// engine/routes.ts
var FINISH_PAGE = "/admin/compliance/ro/efactura/connection";
var oauthCallback = async (request) => {
  const query = new URL(request.url).searchParams;
  const refused = query.get("error");
  if (refused) {
    return new Response(`ANAF refused the sign-in: ${refused.slice(0, 200)}`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=UTF-8" }
    });
  }
  const next = new URL(FINISH_PAGE, request.url);
  for (const k of ["code", "state"]) {
    const v = query.get(k);
    if (v)
      next.searchParams.set(k, v);
  }
  return new Response(null, { status: 302, headers: { Location: next.toString(), "Cache-Control": "no-store" } });
};

// engine/index.ts
var extension = {
  name: "compliance/ro/efactura",
  category: "compliance",
  mountStrategy: "subapp",
  actions: efacturaActions,
  routes: { oauthCallback },
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
