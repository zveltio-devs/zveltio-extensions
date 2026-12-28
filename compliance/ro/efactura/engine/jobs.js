// engine/anaf.ts
var ANAF_IDP = "https://logincert.anaf.ro/anaf-oauth2/v1";
var ANAF_PUBLIC = "https://webservicesp.anaf.ro/prod/FCTEL/rest";
var ANAF_HELLO = "https://api.anaf.ro/TestOauth/jaxrs/hello?name=zveltio";
var anafApi = (env) => `https://api.anaf.ro/${env === "prod" ? "prod" : "test"}/FCTEL/rest`;
var INVOICES = "efactura_invoices";
var LINES = "efactura_lines";
var FILES = "efactura_files";
var MESSAGES = "efactura_messages";
var SETTINGS = "efactura_settings";
var RECEIVED = "FACTURA PRIMITA";
var filingCif = (v) => String(v ?? "").trim().replace(/^RO/i, "");
function xmlAttr(xml, name) {
  return new RegExp(`${name}\\s*=\\s*"([^"]+)"`, "i").exec(xml)?.[1] ?? null;
}
function toBase64(bytes) {
  let s = "";
  for (let i = 0;i < bytes.length; i += 32768)
    s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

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
function standing(by, today) {
  if (by < today)
    return "late";
  return by <= addWorkingDays(today, 2) ? "soon" : "in_time";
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
  ${regime === "vat_on_collection" ? "<cbc:Note>TVA la încasare</cbc:Note>" : ""}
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
async function correctionsOf(host, number) {
  const { records } = await host.collections.list(INVOICES, { filter: { corrects_number: String(number) }, limit: 500, count: "none" });
  return records;
}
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
var STATE_TTL_MS = 10 * 60000;

// engine/filing.ts
var LOOK_BACK_DAYS = 60;
var DRAFTED = 40;
var OPEN = [...EDITABLE, "submitting"];
var DEFAULT_DAYS = 3;
async function all(host, collection, filter, sort) {
  const out = [];
  for (let page = 1;; page++) {
    const { records } = await host.collections.list(collection, { filter, sort, order: "asc", limit: 500, page, count: "none" });
    out.push(...records);
    if (records.length < 500)
      return out;
  }
}
async function issuedSince(host, collection, filter) {
  try {
    return await all(host, collection, filter, "issue_date");
  } catch (err) {
    if (err.status === 404)
      return [];
    throw err;
  }
}
async function byId(host, collection, field, ids) {
  const found = new Map;
  for (let i = 0;i < ids.length; i += 100) {
    const { records } = await host.collections.list(collection, { filter: { [field]: { in: ids.slice(i, i + 100) } }, limit: 100, count: "none" });
    for (const r of records)
      found.set(String(r[field]), r);
  }
  return found;
}
var refused = (err) => err instanceof ActionRefusal;
var moved = (err) => err.code === "precondition_failed";
async function watchInvoices(host, s) {
  const today = todayIn(host.timezone);
  if (!s.watch_from)
    await host.collections.update(SETTINGS, s.id, { watch_from: today });
  const from = s.watch_from ? day(s.watch_from) : today;
  const recent = [from, addDays(today, -LOOK_BACK_DAYS)].sort()[1];
  const invoices = (await issuedSince(host, "invoices", { issue_date: { gte: recent } })).filter((i) => i.number && (i.doc_type || "invoice") === "invoice" && !["draft", "cancelled"].includes(i.status));
  const notes = (await issuedSince(host, "credit_notes", { issue_date: { gte: recent } })).filter((n) => n.number && n.original_invoice_id && ["issued", "partially_applied", "applied"].includes(n.status));
  let left = DRAFTED;
  for (const [field, docs, draft] of [
    ["source_invoice_id", invoices, draftInvoice],
    ["source_credit_note_id", notes, draftCreditNote]
  ]) {
    const known = await byId(host, INVOICES, field, docs.map((d) => String(d.id)));
    for (const doc of docs) {
      if (known.has(String(doc.id)) || left === 0)
        continue;
      try {
        await draft(host, doc);
        left--;
      } catch (err) {
        if (!refused(err) && err.status !== 409)
          throw err;
      }
    }
  }
  const open = await all(host, INVOICES, { status: { in: OPEN }, invoice_date: { gte: from } }, "invoice_date");
  const sources = await byId(host, "invoices", "id", open.flatMap((i) => i.source_invoice_id ? [String(i.source_invoice_id)] : [])).catch((err) => {
    if (err.status === 404)
      return new Map;
    throw err;
  });
  const waiting = [];
  for (const inv of open) {
    const cancelled = sources.get(String(inv.source_invoice_id))?.status === "cancelled" && inv.status !== "submitting";
    const by = fileBy(day(inv.invoice_date));
    const want = cancelled ? { status: "left_out", deadline: null, problem: null } : { file_by: by, deadline: standing(by, today) };
    const same = cancelled ? false : day(inv.file_by) === by && inv.deadline === want.deadline;
    if (!same) {
      try {
        await host.collections.update(INVOICES, String(inv.id), want, { expect: { status: [String(inv.status)] } });
      } catch (err) {
        if (moved(err))
          continue;
        throw err;
      }
    }
    if (!cancelled)
      waiting.push({ ...inv, ...want });
  }
  return waiting;
}
async function readyToSend(host, s, inv) {
  const issuedHere = inv.source_invoice_id || inv.source_credit_note_id || inv.storno_of;
  if (inv.status !== "xml_generated" && !(inv.status === "draft" && issuedHere))
    return false;
  const days = s.send_after_days === null || s.send_after_days === undefined ? DEFAULT_DAYS : num(s.send_after_days);
  if (addDays(day(inv.invoice_date), days) > todayIn(host.timezone))
    return false;
  let problem;
  let shown = inv.problem;
  try {
    const now = await prepareXml(host, String(inv.id));
    const src = inv.source_invoice_id ? await host.collections.read("invoices", String(inv.source_invoice_id)) : inv.source_credit_note_id ? await host.collections.read("credit_notes", String(inv.source_credit_note_id)) : null;
    if (!src || Math.abs(Math.abs(num(now.total)) - num(src.total)) <= 0.02)
      return true;
    shown = null;
    problem = `Its total is ${num(now.total).toFixed(2)}, and the issued document's is ${num(src.total).toFixed(2)}. Check it and send it by hand.`;
  } catch (err) {
    if (moved(err))
      return false;
    if (!refused(err))
      throw err;
    problem = err.message;
  }
  if (shown !== problem)
    await host.collections.update(INVOICES, String(inv.id), { problem });
  return false;
}
var LISTED = 30;
async function warning(host, s) {
  const today = todayIn(host.timezone);
  if (!isWorkingDay(today))
    return null;
  const rows = await all(host, INVOICES, { status: { in: OPEN }, deadline: { in: ["soon", "late"] } }, "file_by");
  if (!rows.length)
    return null;
  const late = rows.filter((r) => day(r.file_by) < today).length;
  const ro = (d) => day(d).split("-").reverse().join(".");
  const lines = rows.slice(0, LISTED).map((r) => {
    const passed = day(r.file_by) < today ? "termen depășit" : "termen";
    return `- ${r.invoice_number}, ${r.buyer_name}: ${passed} ${ro(r.file_by)}${r.status === "rejected" ? ", refuzată de ANAF" : r.problem ? ", are date de completat" : ""}`;
  });
  if (rows.length > LISTED)
    lines.push(`- și încă ${rows.length - LISTED}`);
  const expired = s.last_error ? `

Legătura cu ANAF are o problemă. Verific-o în pagina de conectare e-Factura.` : "";
  return {
    subject: late ? `e-Factura: termen depășit la ${late} din ${rows.length} facturi netrimise` : `e-Factura: ${rows.length} facturi de trimis la ANAF`,
    text: `Facturi netrimise la ANAF, cu termenul legal de 5 zile lucrătoare aproape sau depășit:

${lines.join(`
`)}${expired}
`
  };
}

// engine/jobs.ts
class Settled extends Error {
}
function fetchOf(host) {
  if (!host.fetch)
    throw new Error("This engine runs jobs without fetch; e-Factura needs 3.0.0-beta.103 or later.");
  return host.fetch;
}
async function settingsOf(host) {
  const { records } = await host.collections.list(SETTINGS, { limit: 1, count: "none" });
  const s = records[0];
  if (!s)
    throw new Settled("e-Factura is not configured: save the ANAF connection first.");
  return s;
}
async function fileOf2(host, invoiceId) {
  const { records } = await host.collections.list(FILES, { filter: { invoice_id: invoiceId }, limit: 1, count: "none" });
  return records[0] ?? null;
}
var fail = (host, s, msg) => host.collections.update(SETTINGS, s.id, { last_error: msg.slice(0, 1000) });
async function tokenRequest(host, s, params) {
  if (!s.client_id || !s.client_secret) {
    await fail(host, s, "The ANAF client id or secret is not saved.");
    throw new Settled("The ANAF client id or secret is not saved.");
  }
  const res = await fetchOf(host)(`${ANAF_IDP}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      ...params,
      client_id: String(s.client_id),
      client_secret: String(s.client_secret),
      token_content_type: "jwt"
    }).toString()
  });
  const text = await res.text();
  if (!res.ok) {
    const msg = `ANAF refused the token request (${res.status}): ${text.slice(0, 400)}`;
    await fail(host, s, msg);
    throw new Settled(msg);
  }
  const p = JSON.parse(text);
  if (!p.access_token)
    throw new Settled("ANAF answered the token request without an access token.");
  await host.collections.update(SETTINGS, s.id, {
    access_token: p.access_token,
    ...p.refresh_token ? { refresh_token: p.refresh_token } : {},
    token_expires_at: p.expires_in ? new Date(Date.now() + Number(p.expires_in) * 1000).toISOString() : null,
    last_error: null
  });
  return p.access_token;
}
async function bearer(host, s) {
  if (!s.access_token)
    throw new Settled("Not connected to ANAF: connect on the e-Factura connection tab first.");
  const expires = s.token_expires_at ? Date.parse(String(s.token_expires_at)) : Number.POSITIVE_INFINITY;
  if (expires - Date.now() > 5 * 60000)
    return String(s.access_token);
  if (!s.refresh_token)
    throw new Settled("The ANAF token has expired and there is no refresh token: connect again.");
  return tokenRequest(host, s, { grant_type: "refresh_token", refresh_token: String(s.refresh_token) });
}
var settled = (job) => async (input, host) => {
  try {
    await job(input, host);
  } catch (err) {
    if (!(err instanceof Settled))
      throw err;
    console.error(`[efactura] ${err.message}`);
  }
};
var connect = settled(async (input, host) => {
  const { settings_id, code } = input;
  const s = await host.collections.read(SETTINGS, settings_id);
  if (!s)
    throw new Settled("The settings row is gone.");
  let token;
  try {
    token = code ? await tokenRequest(host, s, { grant_type: "authorization_code", code, redirect_uri: String(s.callback_url ?? "") }) : await bearer(host, s);
  } catch (err) {
    if (err instanceof Settled)
      await fail(host, s, err.message);
    throw err;
  }
  const res = await fetchOf(host)(ANAF_HELLO, { headers: { Authorization: `Bearer ${token}` } });
  const text = await res.text();
  await host.collections.update(SETTINGS, s.id, res.ok ? { last_verified_at: new Date().toISOString(), last_error: null } : { last_error: `ANAF's hello check answered ${res.status}: ${text.slice(0, 300)}` });
});
var submit = settled(async (input, host) => {
  const { id } = input;
  const inv = await host.collections.read(INVOICES, id);
  if (!inv || inv.status !== "submitting")
    return;
  const expect = { status: ["submitting"] };
  const back = (anaf_response) => host.collections.update(INVOICES, id, { status: "xml_generated", anaf_response }, { expect });
  let s;
  let file;
  let cif;
  let token;
  try {
    file = await fileOf2(host, id);
    if (!file?.xml)
      throw new Settled("No XML was generated for this invoice.");
    s = await settingsOf(host);
    cif = filingCif(s.seller_cif || inv.seller_cui);
    if (!cif)
      throw new Settled("No filing CIF is configured.");
    token = await bearer(host, s);
  } catch (err) {
    await back(err.message);
    throw err;
  }
  let status;
  let body;
  const service = isPrivatePerson(inv) ? "uploadb2c" : "upload";
  const abroad = String(inv.buyer_country || "RO").toUpperCase() !== "RO" ? "&extern=DA" : "";
  try {
    const res = await fetchOf(host)(`${anafApi(s.environment)}/${service}?standard=UBL&cif=${encodeURIComponent(cif)}${abroad}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/xml" },
      body: String(file.xml)
    });
    status = res.status;
    body = await res.text();
  } catch (err) {
    await host.collections.update(INVOICES, id, {
      anaf_response: `Upload outcome unknown: ${err.message}. Check the ANAF message list before sending ` + "again: a second filing of the same invoice is corrected only by storno."
    }, { expect });
    return;
  }
  if (status < 200 || status >= 300) {
    return void await back(`ANAF refused the upload (HTTP ${status}): ${body.slice(0, 2000)}`);
  }
  const index = xmlAttr(body, "index_incarcare");
  if (!index) {
    await host.collections.update(INVOICES, id, { anaf_response: `Upload outcome unknown (no upload index in ANAF's answer): ${body.slice(0, 1800)}` }, { expect });
    return;
  }
  await host.collections.update(INVOICES, id, { status: "submitted", deadline: null, anaf_index: index, anaf_response: body.slice(0, 2000), submitted_at: new Date().toISOString() }, { expect });
});
var checkStatus = settled(async (input, host) => {
  const inv = await host.collections.read(INVOICES, input.id);
  if (!inv?.anaf_index)
    return;
  const s = await settingsOf(host);
  await verdict(host, anafApi(s.environment), await bearer(host, s), inv);
});
async function verdict(host, api, token, inv) {
  const id = String(inv.id);
  const res = await fetchOf(host)(`${api}/stareMesaj?id_incarcare=${encodeURIComponent(String(inv.anaf_index))}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(`ANAF's state query answered ${res.status}: ${text.slice(0, 300)}`);
  const stare = xmlAttr(text, "stare");
  const downloadId = xmlAttr(text, "id_descarcare");
  const final = stare === "ok" || stare === "nok";
  await host.collections.update(INVOICES, id, {
    anaf_state: stare ?? text.slice(0, 200),
    anaf_response: text.slice(0, 2000),
    ...downloadId ? { anaf_download_id: downloadId } : {},
    ...final && ["submitted", "accepted", "rejected"].includes(inv.status) ? { status: stare === "ok" ? "accepted" : "rejected" } : {}
  });
  if (!final || !downloadId)
    return;
  const archive = await download(host, api, token, downloadId);
  const file = await fileOf2(host, id);
  if (file)
    await host.collections.update(FILES, file.id, { archive });
}
async function download(host, api, token, downloadId) {
  const res = await fetchOf(host)(`${api}/descarcare?id=${encodeURIComponent(downloadId)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok)
    throw new Error(`ANAF refused the download (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75) {
    throw new Error(`ANAF gave no archive: ${new TextDecoder().decode(bytes.subarray(0, 300))}`);
  }
  return toBase64(bytes);
}
var renderPdf = settled(async (input, host) => {
  const { id } = input;
  const file = await fileOf2(host, id);
  if (!file?.xml)
    throw new Settled("Generate the XML first.");
  const res = await fetchOf(host)(`${ANAF_PUBLIC}/transformare/FACT1`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: String(file.xml)
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.includes("pdf")) {
    throw new Settled(`ANAF could not render the PDF (${res.status}): ${new TextDecoder().decode(bytes).slice(0, 300)}`);
  }
  await host.collections.update(FILES, file.id, { pdf: toBase64(bytes) });
});
var syncMessages = settled(async (input, host) => {
  const { days, filter } = input;
  const s = await settingsOf(host);
  const cif = filingCif(s.seller_cif);
  if (!cif)
    throw new Settled("No filing CIF is configured.");
  const token = await bearer(host, s);
  await listMessages(host, s, cif, token, days, filter);
  await fetchReceived(host, s, token);
});
var PAGES = 8;
async function listMessages(host, s, cif, token, days, filter) {
  const now = Date.now();
  const range = `startTime=${now - days * 86400000 + 300000}&endTime=${now - 60000}`;
  for (let page = 1, pages = 1;page <= pages; page++) {
    let url = `${anafApi(s.environment)}/listaMesajePaginatieFactura?${range}&cif=${encodeURIComponent(cif)}&pagina=${page}`;
    if (filter)
      url += `&filtru=${filter}`;
    const res = await fetchOf(host)(url, { headers: { Authorization: `Bearer ${token}` } });
    const text = await res.text();
    if (!res.ok)
      throw new Error(`ANAF's message list answered ${res.status}: ${text.slice(0, 300)}`);
    const body = JSON.parse(text);
    if (body.eroare && !/nu exista mesaje/i.test(body.eroare))
      throw new Settled(`ANAF: ${body.eroare}`);
    await saveMessages(host, (body.mesaje ?? []).filter((m) => m?.id));
    const total = Number(body.numar_total_pagini) || 1;
    pages = Math.min(total, PAGES);
    if (page === PAGES && total > PAGES) {
      console.error(`[efactura] ANAF lists ${total} pages of messages, ${PAGES} were read: ask for fewer days`);
    }
  }
}
async function saveMessages(host, mesaje) {
  for (let i = 0;i < mesaje.length; i += 100) {
    const chunk = mesaje.slice(i, i + 100);
    const { records } = await host.collections.list(MESSAGES, {
      filter: { anaf_id: { in: chunk.map((m) => String(m.id)) } },
      limit: 100,
      count: "none"
    });
    const known = new Set(records.map((r) => r.anaf_id));
    for (const m of chunk) {
      if (known.has(String(m.id)))
        continue;
      await host.collections.insert(MESSAGES, {
        anaf_id: String(m.id),
        tip: m.tip ?? null,
        cif: m.cif ?? null,
        data_creare: m.data_creare ?? null,
        id_solicitare: m.id_solicitare ?? null,
        detalii: m.detalii ?? null
      });
    }
  }
}
var KEPT_DAYS = 60;
var FETCHED = 40;
async function fetchReceived(host, s, token) {
  const since = new Date(Date.now() - KEPT_DAYS * 86400000).toISOString().slice(0, 10).replaceAll("-", "");
  const { records } = await host.collections.list(MESSAGES, {
    filter: { tip: RECEIVED, downloaded_at: { null: true }, data_creare: { gte: since } },
    fields: "id,anaf_id",
    sort: "data_creare",
    order: "asc",
    limit: FETCHED,
    count: "none"
  });
  for (const m of records) {
    try {
      const archive = await download(host, anafApi(s.environment), token, String(m.anaf_id));
      await host.collections.update(MESSAGES, String(m.id), { archive, downloaded_at: new Date().toISOString() });
    } catch (err) {
      console.error(`[efactura] message ${m.anaf_id}: ${err.message}`);
    }
  }
}
var receive = settled(async (_input, host) => {
  const { records } = await host.collections.list(SETTINGS, { limit: 1, count: "none" });
  const s = records[0];
  if (s?.access_token)
    await fetchReceived(host, s, await bearer(host, s));
});
var FOLLOWED = 20;
var FOLLOW_DAYS = 7;
var follow = async (_input, host) => {
  const { records } = await host.collections.list(SETTINGS, { limit: 1, count: "none" });
  const s = records[0];
  if (!s?.access_token)
    return;
  let token;
  try {
    token = await bearer(host, s);
  } catch (err) {
    if (!(err instanceof Settled))
      throw err;
    if (s.last_error !== err.message)
      await fail(host, s, err.message);
    return;
  }
  const waiting = await host.collections.list(INVOICES, {
    filter: { status: "submitted" },
    sort: "updated_at",
    order: "asc",
    limit: FOLLOWED,
    count: "none"
  });
  for (const inv of waiting.records) {
    if (!inv.anaf_index)
      continue;
    await verdict(host, anafApi(s.environment), token, inv).catch((err) => console.error(`[efactura] ${inv.invoice_number}: ${err.message}`));
  }
  const cif = filingCif(s.seller_cif);
  if (cif)
    await settled(() => listMessages(host, s, cif, token, FOLLOW_DAYS))({}, host);
};
var downloadMessage = settled(async (input, host) => {
  const { id } = input;
  const m = await host.collections.read(MESSAGES, id);
  if (!m)
    return;
  const s = await settingsOf(host);
  const token = await bearer(host, s);
  const archive = await download(host, anafApi(s.environment), token, String(m.anaf_id));
  await host.collections.update(MESSAGES, id, { archive, downloaded_at: new Date().toISOString() });
});
var SENT = 20;
var watch = async (_input, host) => {
  const { records } = await host.collections.list(SETTINGS, { limit: 1, count: "none" });
  const s = records[0];
  if (!s?.access_token)
    return;
  const waiting = await watchInvoices(host, s);
  if (!s.auto_send || s.environment !== "prod")
    return;
  let sent = 0;
  for (const inv of waiting) {
    if (sent >= SENT)
      return;
    if (!await readyToSend(host, s, inv))
      continue;
    try {
      await bearer(host, await settingsOf(host));
    } catch (err) {
      if (!(err instanceof Settled))
        throw err;
      if (s.last_error !== err.message)
        await fail(host, s, err.message);
      return;
    }
    try {
      await host.collections.update(INVOICES, inv.id, { status: "submitting", anaf_response: null }, { expect: { status: ["xml_generated"] } });
    } catch (err) {
      if (err.code === "precondition_failed")
        continue;
      throw err;
    }
    sent++;
    await submit({ id: inv.id }, host);
  }
};
var warn = async (_input, host) => {
  const { records } = await host.collections.list(SETTINGS, { limit: 1, count: "none" });
  const s = records[0];
  if (!s?.access_token || !s.warn_email)
    return;
  const message = await warning(host, s);
  if (message)
    await host.mail.send({ to: [String(s.warn_email)], ...message });
};
var jobs_default = { connect, submit, checkStatus, renderPdf, syncMessages, downloadMessage, follow, receive, watch, warn };
export {
  jobs_default as default
};
