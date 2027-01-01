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
// engine/words.ts
var ro = {
  invoice: "FACTUR\u0102",
  proforma: "FACTUR\u0102 PROFORM\u0102",
  delivery_note: "AVIZ DE \xCENSO\u021AIRE A M\u0102RFII",
  credit_note: "NOT\u0102 DE CREDIT",
  series: "Seria",
  no: "nr.",
  draft: "CIORN\u0102, f\u0103r\u0103 num\u0103r",
  issued: "Data emiterii",
  delivered: "Data livr\u0103rii",
  due: "Scaden\u021B\u0103",
  seller: "Furnizor",
  client: "Client",
  tax_id: "CUI",
  reg_no: "Nr. Reg. Com.",
  bank: "Banca",
  order: "Nr. comand\u0103",
  delegate: "Delegat",
  id_card: "act identitate",
  vehicle: "mijloc de transport",
  description: "Descriere",
  unit: "U.M.",
  quantity: "Cantitate",
  price: "Pre\u021B unitar",
  vat: "TVA",
  line_total: "Total cu TVA",
  vat_rate: "Cot\u0103 TVA",
  base: "Baz\u0103 impozabil\u0103",
  subtotal: "Subtotal",
  discount: "Reducere",
  to_pay: "TOTAL DE PLAT\u0102",
  credited: "TOTAL CREDITAT",
  rate: "Curs valutar",
  rate_on: "la data de",
  vat_ron: "TVA \xEEn lei",
  reverse_charge: "Taxare invers\u0103 (art. 331 Cod fiscal)",
  vat_on_collection: "TVA la \xEEncasare",
  exempt: "Scutit de TVA",
  non_taxable: "Opera\u021Biune neimpozabil\u0103",
  not_registered: "Nepl\u0103titor de TVA",
  notes: "Note",
  reason: "Motiv",
  corrects: "Corecteaz\u0103 factura",
  corrects_of: "din",
  advance_on: "Avans conform proformei",
  advance_off: "Regularizare avans, factura",
  hello: "Bun\u0103 ziua,",
  attached: "Ata\u0219at g\u0103si\u021Bi documentul:",
  regards: "Cu stim\u0103,"
};
var WORDS = {
  ro,
  en: {
    invoice: "INVOICE",
    proforma: "PRO FORMA INVOICE",
    delivery_note: "DELIVERY NOTE",
    credit_note: "CREDIT NOTE",
    series: "Series",
    no: "no.",
    draft: "DRAFT, not numbered",
    issued: "Issue date",
    delivered: "Delivery date",
    due: "Due date",
    seller: "Seller",
    client: "Customer",
    tax_id: "Tax ID",
    reg_no: "Trade register no.",
    bank: "Bank",
    order: "Order no.",
    delegate: "Delegate",
    id_card: "identity card",
    vehicle: "vehicle",
    description: "Description",
    unit: "Unit",
    quantity: "Quantity",
    price: "Unit price",
    vat: "VAT",
    line_total: "Total incl. VAT",
    vat_rate: "VAT rate",
    base: "Taxable amount",
    subtotal: "Subtotal",
    discount: "Discount",
    to_pay: "TOTAL DUE",
    credited: "TOTAL CREDITED",
    rate: "Exchange rate",
    rate_on: "on",
    vat_ron: "VAT in lei",
    reverse_charge: "Reverse charge (Romanian Fiscal Code, art. 331)",
    vat_on_collection: "VAT on collection (cash accounting)",
    exempt: "VAT exempt",
    non_taxable: "Outside the scope of VAT",
    not_registered: "Seller not registered for VAT",
    notes: "Notes",
    reason: "Reason",
    corrects: "Corrects invoice",
    corrects_of: "of",
    advance_on: "Advance on pro forma",
    advance_off: "Less advance, invoice",
    hello: "Hello,",
    attached: "Please find attached:",
    regards: "Kind regards,"
  },
  de: {
    invoice: "RECHNUNG",
    proforma: "PROFORMARECHNUNG",
    delivery_note: "LIEFERSCHEIN",
    credit_note: "GUTSCHRIFT",
    series: "Serie",
    no: "Nr.",
    draft: "ENTWURF, ohne Nummer",
    issued: "Rechnungsdatum",
    delivered: "Lieferdatum",
    due: "F\xE4llig am",
    seller: "Verk\xE4ufer",
    client: "Kunde",
    tax_id: "Steuernummer",
    reg_no: "Handelsregisternummer",
    bank: "Bank",
    order: "Bestellnummer",
    delegate: "Abholer",
    id_card: "Ausweis",
    vehicle: "Fahrzeug",
    description: "Beschreibung",
    unit: "Einheit",
    quantity: "Menge",
    price: "Einzelpreis",
    vat: "MwSt.",
    line_total: "Gesamt inkl. MwSt.",
    vat_rate: "Steuersatz",
    base: "Bemessungsgrundlage",
    subtotal: "Zwischensumme",
    discount: "Rabatt",
    to_pay: "ZU ZAHLEN",
    credited: "GUTGESCHRIEBEN",
    rate: "Wechselkurs",
    rate_on: "vom",
    vat_ron: "MwSt. in Lei",
    reverse_charge: "Steuerschuldnerschaft des Leistungsempf\xE4ngers (rum\xE4nisches Steuergesetzbuch, Art. 331)",
    vat_on_collection: "Besteuerung nach vereinnahmten Entgelten",
    exempt: "Umsatzsteuerfrei",
    non_taxable: "Nicht steuerbarer Umsatz",
    not_registered: "Verk\xE4ufer nicht umsatzsteuerpflichtig",
    notes: "Anmerkungen",
    reason: "Grund",
    corrects: "Berichtigt die Rechnung",
    corrects_of: "vom",
    advance_on: "Anzahlung zur Proforma",
    advance_off: "Abz\xFCglich Anzahlung, Rechnung",
    hello: "Guten Tag,",
    attached: "anbei erhalten Sie:",
    regards: "Mit freundlichen Gr\xFC\xDFen"
  },
  fr: {
    invoice: "FACTURE",
    proforma: "FACTURE PRO FORMA",
    delivery_note: "BON DE LIVRAISON",
    credit_note: "AVOIR",
    series: "S\xE9rie",
    no: "n\xB0",
    draft: "BROUILLON, sans num\xE9ro",
    issued: "Date d'\xE9mission",
    delivered: "Date de livraison",
    due: "\xC9ch\xE9ance",
    seller: "Vendeur",
    client: "Client",
    tax_id: "N\xB0 d'identification fiscale",
    reg_no: "N\xB0 du registre du commerce",
    bank: "Banque",
    order: "N\xB0 de commande",
    delegate: "D\xE9l\xE9gu\xE9",
    id_card: "pi\xE8ce d'identit\xE9",
    vehicle: "v\xE9hicule",
    description: "D\xE9signation",
    unit: "Unit\xE9",
    quantity: "Quantit\xE9",
    price: "Prix unitaire",
    vat: "TVA",
    line_total: "Total TTC",
    vat_rate: "Taux de TVA",
    base: "Base d'imposition",
    subtotal: "Sous-total",
    discount: "Remise",
    to_pay: "TOTAL \xC0 PAYER",
    credited: "TOTAL CR\xC9DIT\xC9",
    rate: "Taux de change",
    rate_on: "au",
    vat_ron: "TVA en lei",
    reverse_charge: "Autoliquidation (Code fiscal roumain, art. 331)",
    vat_on_collection: "TVA sur les encaissements",
    exempt: "Exon\xE9r\xE9 de TVA",
    non_taxable: "Op\xE9ration hors champ de la TVA",
    not_registered: "Vendeur non assujetti \xE0 la TVA",
    notes: "Remarques",
    reason: "Motif",
    corrects: "Corrige la facture",
    corrects_of: "du",
    advance_on: "Acompte sur la pro forma",
    advance_off: "Moins acompte, facture",
    hello: "Bonjour,",
    attached: "Veuillez trouver ci-joint :",
    regards: "Cordialement,"
  },
  es: {
    invoice: "FACTURA",
    proforma: "FACTURA PROFORMA",
    delivery_note: "ALBAR\xC1N",
    credit_note: "NOTA DE CR\xC9DITO",
    series: "Serie",
    no: "n.\xBA",
    draft: "BORRADOR, sin n\xFAmero",
    issued: "Fecha de emisi\xF3n",
    delivered: "Fecha de entrega",
    due: "Vencimiento",
    seller: "Vendedor",
    client: "Cliente",
    tax_id: "NIF",
    reg_no: "N.\xBA de registro mercantil",
    bank: "Banco",
    order: "N.\xBA de pedido",
    delegate: "Delegado",
    id_card: "documento de identidad",
    vehicle: "veh\xEDculo",
    description: "Descripci\xF3n",
    unit: "Unidad",
    quantity: "Cantidad",
    price: "Precio unitario",
    vat: "IVA",
    line_total: "Total con IVA",
    vat_rate: "Tipo de IVA",
    base: "Base imponible",
    subtotal: "Subtotal",
    discount: "Descuento",
    to_pay: "TOTAL A PAGAR",
    credited: "TOTAL ABONADO",
    rate: "Tipo de cambio",
    rate_on: "a fecha de",
    vat_ron: "IVA en lei",
    reverse_charge: "Inversi\xF3n del sujeto pasivo (C\xF3digo Fiscal rumano, art. 331)",
    vat_on_collection: "R\xE9gimen especial del criterio de caja",
    exempt: "Exento de IVA",
    non_taxable: "Operaci\xF3n no sujeta a IVA",
    not_registered: "Vendedor no sujeto a IVA",
    notes: "Notas",
    reason: "Motivo",
    corrects: "Corrige la factura",
    corrects_of: "de",
    advance_on: "Anticipo sobre la proforma",
    advance_off: "Menos anticipo, factura",
    hello: "Buenos d\xEDas:",
    attached: "Adjuntamos el documento:",
    regards: "Un saludo,"
  },
  it: {
    invoice: "FATTURA",
    proforma: "FATTURA PROFORMA",
    delivery_note: "DOCUMENTO DI TRASPORTO",
    credit_note: "NOTA DI CREDITO",
    series: "Serie",
    no: "n.",
    draft: "BOZZA, senza numero",
    issued: "Data di emissione",
    delivered: "Data di consegna",
    due: "Scadenza",
    seller: "Fornitore",
    client: "Cliente",
    tax_id: "Codice fiscale",
    reg_no: "N. registro imprese",
    bank: "Banca",
    order: "N. ordine",
    delegate: "Delegato",
    id_card: "documento d'identit\xE0",
    vehicle: "veicolo",
    description: "Descrizione",
    unit: "U.M.",
    quantity: "Quantit\xE0",
    price: "Prezzo unitario",
    vat: "IVA",
    line_total: "Totale IVA inclusa",
    vat_rate: "Aliquota IVA",
    base: "Imponibile",
    subtotal: "Subtotale",
    discount: "Sconto",
    to_pay: "TOTALE DA PAGARE",
    credited: "TOTALE ACCREDITATO",
    rate: "Tasso di cambio",
    rate_on: "al",
    vat_ron: "IVA in lei",
    reverse_charge: "Inversione contabile (Codice fiscale rumeno, art. 331)",
    vat_on_collection: "IVA per cassa",
    exempt: "Esente IVA",
    non_taxable: "Operazione fuori campo IVA",
    not_registered: "Venditore non soggetto IVA",
    notes: "Note",
    reason: "Motivo",
    corrects: "Rettifica la fattura",
    corrects_of: "del",
    advance_on: "Acconto sulla proforma",
    advance_off: "Meno acconto, fattura",
    hello: "Buongiorno,",
    attached: "in allegato trova il documento:",
    regards: "Cordiali saluti,"
  },
  hu: {
    invoice: "SZ\xC1MLA",
    proforma: "PROFORMA SZ\xC1MLA",
    delivery_note: "SZ\xC1LL\xCDT\xD3LEV\xC9L",
    credit_note: "J\xD3V\xC1\xCDR\xD3 SZ\xC1MLA",
    series: "Sorozat",
    no: "sz.",
    draft: "PISZKOZAT, sz\xE1m n\xE9lk\xFCl",
    issued: "Ki\xE1ll\xEDt\xE1s d\xE1tuma",
    delivered: "Teljes\xEDt\xE9s d\xE1tuma",
    due: "Fizet\xE9si hat\xE1rid\u0151",
    seller: "Elad\xF3",
    client: "Vev\u0151",
    tax_id: "Ad\xF3sz\xE1m",
    reg_no: "C\xE9gjegyz\xE9ksz\xE1m",
    bank: "Bank",
    order: "Rendel\xE9ssz\xE1m",
    delegate: "\xC1tvev\u0151",
    id_card: "igazolv\xE1ny",
    vehicle: "j\xE1rm\u0171",
    description: "Megnevez\xE9s",
    unit: "M.e.",
    quantity: "Mennyis\xE9g",
    price: "Egys\xE9g\xE1r",
    vat: "\xC1FA",
    line_total: "Brutt\xF3 \xF6sszeg",
    vat_rate: "\xC1FA-kulcs",
    base: "Ad\xF3alap",
    subtotal: "R\xE9sz\xF6sszeg",
    discount: "Kedvezm\xE9ny",
    to_pay: "FIZETEND\u0150",
    credited: "J\xD3V\xC1\xCDRT \xD6SSZEG",
    rate: "\xC1rfolyam",
    rate_on: "d\xE1tum:",
    vat_ron: "\xC1FA lejben",
    reverse_charge: "Ford\xEDtott ad\xF3z\xE1s (rom\xE1n ad\xF3t\xF6rv\xE9nyk\xF6nyv 331. cikk)",
    vat_on_collection: "P\xE9nzforgalmi elsz\xE1mol\xE1s",
    exempt: "\xC1FA-mentes",
    non_taxable: "\xC1FA hat\xE1ly\xE1n k\xEDv\xFCli \xFCgylet",
    not_registered: "Nem \xE1faalany elad\xF3",
    notes: "Megjegyz\xE9sek",
    reason: "Indok",
    corrects: "A k\xF6vetkez\u0151 sz\xE1ml\xE1t jav\xEDtja:",
    corrects_of: "kelte:",
    advance_on: "El\u0151leg a proforma alapj\xE1n:",
    advance_off: "El\u0151leg levon\xE1sa, sz\xE1mla",
    hello: "Tisztelt \xDCgyfel\xFCnk!",
    attached: "Mell\xE9kelten k\xFCldj\xFCk:",
    regards: "\xDCdv\xF6zlettel,"
  },
  nl: {
    invoice: "FACTUUR",
    proforma: "PRO-FORMAFACTUUR",
    delivery_note: "PAKBON",
    credit_note: "CREDITNOTA",
    series: "Serie",
    no: "nr.",
    draft: "CONCEPT, zonder nummer",
    issued: "Factuurdatum",
    delivered: "Leverdatum",
    due: "Vervaldatum",
    seller: "Verkoper",
    client: "Klant",
    tax_id: "Btw-/fiscaal nummer",
    reg_no: "Handelsregisternummer",
    bank: "Bank",
    order: "Bestelnummer",
    delegate: "Afhaler",
    id_card: "identiteitsbewijs",
    vehicle: "voertuig",
    description: "Omschrijving",
    unit: "Eenheid",
    quantity: "Aantal",
    price: "Stukprijs",
    vat: "Btw",
    line_total: "Totaal incl. btw",
    vat_rate: "Btw-tarief",
    base: "Maatstaf van heffing",
    subtotal: "Subtotaal",
    discount: "Korting",
    to_pay: "TE BETALEN",
    credited: "TOTAAL GECREDITEERD",
    rate: "Wisselkoers",
    rate_on: "op",
    vat_ron: "Btw in lei",
    reverse_charge: "Btw verlegd (Roemeens belastingwetboek, art. 331)",
    vat_on_collection: "Kasstelsel",
    exempt: "Vrijgesteld van btw",
    non_taxable: "Buiten de werkingssfeer van de btw",
    not_registered: "Verkoper niet btw-plichtig",
    notes: "Opmerkingen",
    reason: "Reden",
    corrects: "Corrigeert factuur",
    corrects_of: "van",
    advance_on: "Voorschot op pro forma",
    advance_off: "Min voorschot, factuur",
    hello: "Goedendag,",
    attached: "In de bijlage vindt u:",
    regards: "Met vriendelijke groet,"
  },
  pl: {
    invoice: "FAKTURA",
    proforma: "FAKTURA PRO FORMA",
    delivery_note: "DOW\xD3D DOSTAWY",
    credit_note: "NOTA KREDYTOWA",
    series: "Seria",
    no: "nr",
    draft: "SZKIC, bez numeru",
    issued: "Data wystawienia",
    delivered: "Data dostawy",
    due: "Termin p\u0142atno\u015Bci",
    seller: "Sprzedawca",
    client: "Nabywca",
    tax_id: "Numer podatkowy",
    reg_no: "Nr w rejestrze handlowym",
    bank: "Bank",
    order: "Nr zam\xF3wienia",
    delegate: "Odbieraj\u0105cy",
    id_card: "dokument to\u017Csamo\u015Bci",
    vehicle: "pojazd",
    description: "Opis",
    unit: "J.m.",
    quantity: "Ilo\u015B\u0107",
    price: "Cena jednostkowa",
    vat: "VAT",
    line_total: "Warto\u015B\u0107 brutto",
    vat_rate: "Stawka VAT",
    base: "Podstawa opodatkowania",
    subtotal: "Suma cz\u0119\u015Bciowa",
    discount: "Rabat",
    to_pay: "DO ZAP\u0141ATY",
    credited: "KWOTA KREDYTOWANA",
    rate: "Kurs wymiany",
    rate_on: "z dnia",
    vat_ron: "VAT w lejach",
    reverse_charge: "Odwrotne obci\u0105\u017Cenie (rumu\u0144ski kodeks podatkowy, art. 331)",
    vat_on_collection: "Metoda kasowa",
    exempt: "Zwolnione z VAT",
    non_taxable: "Czynno\u015B\u0107 niepodlegaj\u0105ca VAT",
    not_registered: "Sprzedawca nieb\u0119d\u0105cy podatnikiem VAT",
    notes: "Uwagi",
    reason: "Pow\xF3d",
    corrects: "Koryguje faktur\u0119",
    corrects_of: "z dnia",
    advance_on: "Zaliczka do pro formy",
    advance_off: "Minus zaliczka, faktura",
    hello: "Dzie\u0144 dobry,",
    attached: "w za\u0142\u0105czniku przesy\u0142amy dokument:",
    regards: "Z powa\u017Caniem,"
  }
};

// engine/actions.ts
var I = "invoices";
var L = "invoice_lines";
var CN = "credit_notes";
var PAGE = 500;
var STANDARD_VAT = 21;
var PAYABLE = ["sent", "overdue", "partially_paid"];
var n = (v) => Number(v ?? 0);
var round2 = (x) => Math.round(x * 100) / 100;
var day = (v) => v ? String(v).slice(0, 10) : "";
var records = (res) => res.records ?? [];
function blankless(d) {
  const out = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== "" && v != null));
  if (Array.isArray(d.lines))
    out.lines = d.lines.map((l) => blankless(l));
  return out;
}
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace("_", " ")}.`);
  return row;
}
async function all(host, collection, filter, sort = "id") {
  const out = [];
  for (let page = 1;; page++) {
    const recs = records(await host.collections.list(collection, { filter, limit: PAGE, page, sort, order: "asc", count: "none" }));
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function addMonths(iso, months) {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}
function isValidCui(value) {
  const digits = String(value).trim().toUpperCase().replace(/^RO/, "").replace(/\s/g, "");
  if (!/^\d{2,10}$/.test(digits))
    return false;
  const padded = digits.slice(0, -1).padStart(9, "0");
  const key = "753217532";
  let sum = 0;
  for (let i = 0;i < 9; i++)
    sum += Number(padded[i]) * Number(key[i]);
  return sum * 10 % 11 % 10 === Number(digits.slice(-1));
}
function isValidCnp(value) {
  const cnp = String(value).trim();
  if (!/^[1-9]\d{12}$/.test(cnp))
    return false;
  const key = "279146358279";
  let sum = 0;
  for (let i = 0;i < 12; i++)
    sum += Number(cnp[i]) * Number(key[i]);
  const rest = sum % 11;
  return (rest === 10 ? 1 : rest) === Number(cnp[12]);
}
async function findSeries(host, docType, series) {
  const found = records(await host.collections.list("document_series", {
    filter: { doc_type: docType, ...series && { series } },
    limit: 100,
    count: "none"
  })).sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || String(a.created_at).localeCompare(String(b.created_at)));
  const s = found[0];
  if (!s) {
    throw new ActionRefusal(400, "no_series", series ? `There is no ${docType} series "${series}".` : `No ${docType} series is configured.`);
  }
  return s;
}
async function claimNumber(host, docType, series) {
  for (let attempt = 0;attempt < 5; attempt++) {
    const s = await findSeries(host, docType, series);
    const next = n(s.next_number);
    try {
      await host.collections.update("document_series", String(s.id), { next_number: next + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if (err.code === "precondition_failed")
        continue;
      throw err;
    }
    return { number: `${s.series}-${String(next).padStart(n(s.padding) || 1, "0")}`, series: String(s.series) };
  }
  throw new ActionRefusal(409, "series_busy", "The series is being used by other requests; try again.");
}
var company = async (host) => records(await host.collections.list("company_profile", { sort: "created_at", order: "asc", limit: 1, count: "none" }))[0];
var chargesVat = (regime) => regime === "standard" || regime === "vat_on_collection";
function seller(c) {
  if (!c)
    return { seller_country: "RO" };
  return {
    seller_name: c.legal_name || c.name,
    seller_tax_id: c.tax_id ?? null,
    seller_reg_no: c.reg_no ?? null,
    seller_address: c.address ?? null,
    seller_city: c.city ?? null,
    seller_county: c.county ?? null,
    seller_country: c.country ?? "RO",
    seller_iban: c.iban ?? null,
    seller_bank: c.bank ?? null
  };
}
var COMPANY = [
  "name",
  "legal_name",
  "tax_id",
  "reg_no",
  "vat_payer",
  "vat_on_collection",
  "vat_exemption_reason",
  "address",
  "city",
  "county",
  "country",
  "iban",
  "bank",
  "share_capital",
  "email",
  "phone",
  "website",
  "logo_url"
];
var saveCompany = async (input, host) => {
  const d = input;
  const data = Object.fromEntries(COMPANY.filter((k) => (k in d)).map((k) => [k, d[k] === "" ? null : d[k]]));
  const row = await company(host);
  if (row)
    return host.collections.update("company_profile", String(row.id), data);
  return host.collections.insert("company_profile", { ...data, singleton: "company" }).catch(async (err) => {
    const won = await company(host);
    if (!won)
      throw err;
    return host.collections.update("company_profile", String(won.id), data);
  });
};
var PARTY = [
  "client_id",
  "client_type",
  "client_name",
  "client_email",
  "client_address",
  "client_tax_id",
  "client_reg_no",
  "client_city",
  "client_county",
  "client_country",
  "seller_name",
  "seller_tax_id",
  "seller_reg_no",
  "seller_address",
  "seller_city",
  "seller_county",
  "seller_country",
  "seller_iban",
  "seller_bank"
];
var AMOUNTS = [
  "currency",
  "subtotal",
  "tax_rate",
  "tax_amount",
  "total",
  "discount_amount",
  "discount_percent",
  "vat_breakdown",
  "vat_regime",
  "vat_exemption_reason",
  "exchange_rate",
  "exchange_date",
  "tax_amount_ron",
  "notes",
  "footer_notes",
  "po_number",
  "language"
];
var LINE = ["product_id", "description", "quantity", "unit", "unit_price", "tax_rate", "total", "sort_order", "advance"];
var pick = (row, keys) => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));
async function copyLines(host, from, to) {
  const lines = await all(host, L, { invoice_id: from }, "sort_order");
  for (const l of lines) {
    await host.collections.insert(L, {
      invoice_id: to,
      ...pick(l, LINE),
      metadata: l.metadata ?? {}
    });
  }
  return lines.length;
}
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function clientOf(host, id) {
  const p = await load(host, "partners", id, "client");
  const foreign = String(p.country ?? "RO").toUpperCase() !== "RO";
  return {
    client_type: p.type === "individual" ? "individual" : "company",
    client_name: p.legal_name || p.name,
    client_tax_id: p.tax_id && p.vat_payer && !foreign && /^\d/.test(String(p.tax_id)) ? `RO${p.tax_id}` : p.tax_id,
    client_reg_no: p.registration_no,
    client_address: p.address,
    client_city: p.city,
    client_county: p.county,
    client_country: p.country,
    client_email: p.email,
    due_days: p.payment_terms == null ? undefined : Number(p.payment_terms)
  };
}
async function fromProduct(host, { product: key, ...l }, currency) {
  if (key) {
    const item = UUID.test(key) ? await host.collections.read("products", key) : records(await host.collections.list("products", { filter: { sku: key }, limit: 1, count: "none" }))[0];
    if (!item || !item.is_active && l.unit_price === undefined)
      throw new ActionRefusal(404, "product_not_found", `There is no active product "${key}".`);
    if (l.unit_price === undefined && item.currency !== currency) {
      throw new ActionRefusal(409, "product_currency", `${item.name} is priced in ${item.currency}, the invoice is in ${currency}: state the line's price.`);
    }
    return {
      ...l,
      product_id: String(item.id),
      description: l.description ?? String(item.name),
      unit: l.unit ?? item.unit,
      unit_price: l.unit_price ?? n(item.sale_price),
      tax_rate: l.tax_rate ?? n(item.tax_rate)
    };
  }
  if (!l.description)
    throw new ActionRefusal(400, "line_empty", "A line has a description or a product.");
  return { ...l, product_id: null, description: l.description };
}
function priced(of, { discount, charged, exchangeRate }) {
  const lines = of.map((l) => {
    const base = l.quantity * l.unit_price * (1 - discount / 100);
    return { ...l, base, vat: charged ? round2(base * l.tax_rate / 100) : 0 };
  });
  const gross = lines.reduce((s, x) => s + x.quantity * x.unit_price, 0);
  const subtotal = lines.reduce((s, x) => s + x.base, 0);
  const tax = lines.reduce((s, x) => s + x.vat, 0);
  const byRate = new Map;
  for (const x of lines) {
    const e = byRate.get(x.tax_rate) ?? { rate: x.tax_rate, base: 0, vat: 0 };
    e.base += x.base;
    e.vat += x.vat;
    byRate.set(x.tax_rate, e);
  }
  return {
    lines,
    sums: {
      discount_amount: round2(gross - subtotal),
      subtotal: round2(subtotal),
      tax_amount: round2(tax),
      total: round2(subtotal + tax),
      tax_amount_ron: exchangeRate ? round2(tax * exchangeRate) : null,
      vat_breakdown: [...byRate.values()].sort((a, b) => b.rate - a.rate).map((e) => ({ rate: e.rate, base: round2(e.base), vat: round2(e.vat) }))
    }
  };
}
var createInvoice = async (input, host) => {
  const given = blankless(input);
  const d = given.client_id ? { ...blankless(await clientOf(host, given.client_id)), ...given } : given;
  if (!d.client_name)
    throw new ActionRefusal(422, "client_required", "Pick the client, or name a one-off one.");
  const docType = d.doc_type ?? "invoice";
  const firm = await company(host);
  const registered = firm?.vat_payer !== false;
  if (!registered && d.vat_regime) {
    throw new ActionRefusal(409, "seller_not_vat_registered", "The company profile says that the firm is not registered for VAT: its invoices carry none, so leave the VAT regime empty.");
  }
  const regime = d.vat_regime ?? (!registered ? "not_registered" : firm?.vat_on_collection ? "vat_on_collection" : "standard");
  const reason = d.vat_exemption_reason ?? (registered ? null : firm?.vat_exemption_reason ?? null);
  const currency = d.currency ?? "RON";
  if (d.client_type === "company" && !d.client_tax_id) {
    throw new ActionRefusal(400, "client_tax_id_required", "An invoice to a company names its tax code (Cod fiscal art. 319).");
  }
  const roClient = !d.client_country || d.client_country.toUpperCase() === "RO";
  const personal = d.client_type !== "company" && isValidCnp(d.client_tax_id ?? "");
  if (d.client_tax_id && roClient && !personal && !isValidCui(d.client_tax_id)) {
    throw new ActionRefusal(400, "client_tax_id_invalid", `"${d.client_tax_id}" is not a valid Romanian tax code: the check digit does not match.`);
  }
  if (regime === "exempt" && !d.vat_exemption_reason) {
    throw new ActionRefusal(400, "exemption_reason_required", "An exempt invoice states the legal basis of the exemption (Cod fiscal art. 319).");
  }
  if (currency !== "RON" && !d.exchange_rate) {
    throw new ActionRefusal(400, "exchange_rate_required", `An invoice in ${currency} records its exchange rate to RON (Cod fiscal art. 290).`);
  }
  if (docType === "delivery_note" && !d.delegate_name) {
    throw new ActionRefusal(400, "delegate_required", "A delivery note names who carries the goods.");
  }
  const issue = d.issue_date ?? todayIn(host.timezone);
  const due = d.due_date ?? addDays(issue, d.due_days ?? 30);
  const disc = d.discount_percent ?? 0;
  const named = [];
  for (const l of d.lines)
    named.push(await fromProduct(host, l, currency));
  const { lines, sums } = priced(named.map((l, i) => ({
    l,
    quantity: l.quantity ?? 1,
    unit_price: l.unit_price ?? 0,
    tax_rate: registered ? l.tax_rate ?? d.tax_rate ?? STANDARD_VAT : 0,
    sort_order: l.sort_order ?? i
  })), { discount: disc, charged: chargesVat(regime), exchangeRate: d.exchange_rate });
  await findSeries(host, docType, d.series);
  const inv = await host.collections.insert(I, {
    ...pick(d, PARTY.filter((k) => k.startsWith("client_"))),
    ...seller(firm),
    ...pick(d, ["delegate_name", "delegate_id_card", "delegate_vehicle", "delivery_date", "exchange_date", "notes", "footer_notes", "po_number", "recurring_interval", "language"]),
    vat_exemption_reason: reason,
    automatic: d.automatic ?? "by_hand",
    series: d.series ?? null,
    doc_type: docType,
    issue_date: issue,
    due_date: due,
    currency,
    vat_regime: regime,
    exchange_rate: d.exchange_rate ?? null,
    tax_rate: registered ? d.tax_rate ?? STANDARD_VAT : 0,
    discount_percent: disc,
    ...sums
  });
  for (const x of lines) {
    await host.collections.insert(L, {
      invoice_id: inv.id,
      product_id: x.l.product_id,
      description: x.l.description,
      quantity: x.quantity,
      unit: x.l.unit ?? null,
      unit_price: x.unit_price,
      tax_rate: x.tax_rate,
      total: round2(x.base + x.vat),
      sort_order: x.sort_order,
      advance: x.l.advance ?? false,
      metadata: x.l.metadata ?? {}
    });
  }
  return inv;
};
var recordPayment = async (input, host) => {
  const d = input;
  const inv = await load(host, I, d.id, "invoice");
  if (!PAYABLE.includes(String(inv.status))) {
    throw new ActionRefusal(409, "invoice_not_payable", "Only a sent, overdue or partly paid invoice takes a payment.");
  }
  const outstanding = round2(n(inv.total) - n(inv.amount_paid));
  const amount = round2(d.amount ?? outstanding);
  if (amount <= 0 || amount > outstanding) {
    throw new ActionRefusal(409, "exceeds_outstanding", `A payment is more than 0 and at most the outstanding ${outstanding}.`);
  }
  const paid = round2(n(inv.amount_paid) + amount);
  const full = paid >= n(inv.total);
  const invoice = await host.collections.update(I, d.id, { amount_paid: paid, status: full ? "paid" : "partially_paid", ...full && { paid_at: new Date().toISOString() } }, { expect: { amount_paid: [String(inv.amount_paid)], status: [String(inv.status)] } });
  const payment = await host.collections.insert("invoice_payments", {
    invoice_id: d.id,
    amount,
    currency: inv.currency,
    payment_date: d.payment_date ?? todayIn(host.timezone),
    payment_method: d.payment_method ?? "transfer",
    reference: d.reference ?? null,
    notes: d.notes ?? null
  });
  return { payment, invoice };
};
async function passDue(host) {
  const late = records(await host.collections.list(I, {
    filter: { status: "sent", due_date: { lt: todayIn(host.timezone) } },
    sort: "due_date",
    order: "asc",
    limit: PAGE,
    count: "none"
  }));
  for (const r of late)
    await host.collections.update(I, String(r.id), { status: "overdue" }, { expect: { status: ["sent"] } });
  return { marked: late.length };
}
var markOverdue = (_input, host) => passDue(host);
var converted = async (host, id) => records(await host.collections.list(I, { filter: { converted_from_id: id }, limit: 1, count: "none" }))[0];
async function advancesOf(host, id) {
  const out = [];
  for (const inv of await all(host, I, { advance_for_id: id, status: { neq: "cancelled" } }, "issue_date")) {
    const notes = await all(host, CN, { original_invoice_id: inv.id, status: { in: ["issued", "partially_applied", "applied"] } });
    const credited = notes.reduce((s, c) => s + n(c.total), 0);
    out.push({ inv, left: n(inv.total) ? Math.max(0, 1 - credited / n(inv.total)) : 0 });
  }
  return out;
}
var createAdvance = async (input, host) => {
  const { id, percent, amount } = blankless(input);
  const p = await load(host, I, id, "invoice");
  if (p.doc_type !== "proforma")
    throw new ActionRefusal(409, "not_a_proforma", "An advance is invoiced on a proforma.");
  if (p.status === "draft" || p.status === "cancelled")
    throw new ActionRefusal(409, "proforma_not_issued", "Issue the proforma first: the advance names its number.");
  if (p.currency !== "RON") {
    throw new ActionRefusal(409, "advance_currency", "An advance in another currency is taken off at the rate of its own day: make its invoice by hand, with lines marked as an advance.");
  }
  await host.collections.update(I, id, { status: p.status }, { expect: { status: [String(p.status)] } });
  const done = await converted(host, id);
  if (done)
    throw new ActionRefusal(409, "already_converted", `Already converted to ${done.number ?? "a draft invoice"}.`);
  const total = n(p.total);
  const before = await advancesOf(host, id);
  const open = round2(before.reduce((s, a) => s - n(a.inv.total) * a.left, total));
  if (amount === undefined === (percent === undefined))
    throw new ActionRefusal(400, "advance_amount", "Say how much the advance is: a percentage of the proforma, or an amount with VAT.");
  const asked = amount ?? round2(total * n(percent) / 100);
  if (asked <= 0 || asked > open)
    throw new ActionRefusal(409, "advance_too_large", `An advance is more than 0 and at most the ${open} not invoiced yet.`);
  const charged = chargesVat(p.vat_regime);
  const w = WORDS[String(p.language)] ?? WORDS.ro;
  const taken = new Map;
  for (const { inv, left } of asked === open ? before : []) {
    for (const b of inv.vat_breakdown ?? [])
      taken.set(n(b.rate), (taken.get(n(b.rate)) ?? 0) + round2(n(b.base) * left));
  }
  const { lines, sums } = priced((p.vat_breakdown ?? []).map((b, i) => ({
    quantity: 1,
    unit_price: asked === open ? round2(n(b.base) - (taken.get(n(b.rate)) ?? 0)) : round2(asked * (n(b.base) + n(b.vat)) / total / (charged ? 1 + n(b.rate) / 100 : 1)),
    tax_rate: n(b.rate),
    sort_order: i
  })), { discount: 0, charged });
  const today = todayIn(host.timezone);
  const inv = await host.collections.insert(I, {
    ...pick(p, [...PARTY, ...AMOUNTS]),
    ...sums,
    discount_percent: 0,
    doc_type: "invoice",
    issue_date: today,
    due_date: day(p.due_date) > today ? p.due_date : today,
    advance_for_id: id
  });
  for (const { base, vat, ...l } of lines) {
    await host.collections.insert(L, { ...l, invoice_id: inv.id, description: `${w.advance_on} ${p.number}`, total: round2(base + vat), advance: true, metadata: {} });
  }
  return inv;
};
var convertProforma = async (input, host) => {
  const { id } = input;
  const p = await load(host, I, id, "invoice");
  if (p.doc_type !== "proforma")
    throw new ActionRefusal(409, "not_a_proforma", "Only a proforma converts to an invoice.");
  await host.collections.update(I, id, { status: p.status }, { expect: { status: [String(p.status)] } });
  const done = await converted(host, id);
  if (done)
    throw new ActionRefusal(409, "already_converted", `Already converted to ${done.number ?? done.id}.`);
  const advances = await advancesOf(host, id);
  if (advances.some((a) => a.inv.status === "draft")) {
    throw new ActionRefusal(409, "advance_draft", "An advance invoice on this proforma is still a draft: issue it, or delete it.");
  }
  const off = [];
  const w = WORDS[String(p.language)] ?? WORDS.ro;
  for (const { inv, left } of advances) {
    if (left === 0)
      continue;
    for (const l of await all(host, L, { invoice_id: inv.id }, "sort_order")) {
      off.push({ description: `${w.advance_off} ${inv.number}, ${day(inv.issue_date)}`, quantity: -1, unit_price: round2(n(l.unit_price) * left), tax_rate: n(l.tax_rate), advance: true });
    }
  }
  if (off.length)
    return lessAdvances(host, p, off);
  const inv = await host.collections.insert(I, {
    ...pick(p, [...PARTY, ...AMOUNTS, "delivery_date", "due_date"]),
    doc_type: "invoice",
    issue_date: todayIn(host.timezone),
    converted_from_id: id
  });
  await copyLines(host, id, String(inv.id));
  return inv;
};
async function lessAdvances(host, p, off) {
  const kept = (await all(host, L, { invoice_id: p.id }, "sort_order")).map((l) => ({
    ...pick(l, LINE),
    quantity: n(l.quantity),
    unit_price: n(l.unit_price) * (1 - n(p.discount_percent) / 100),
    tax_rate: n(l.tax_rate),
    metadata: l.metadata ?? {}
  }));
  const { lines, sums } = priced([...kept, ...off.map((l) => ({ ...l, quantity: n(l.quantity), unit_price: n(l.unit_price), tax_rate: n(l.tax_rate), metadata: {} }))], {
    discount: 0,
    charged: chargesVat(p.vat_regime)
  });
  const inv = await host.collections.insert(I, {
    ...pick(p, [...PARTY, ...AMOUNTS, "delivery_date", "due_date"]),
    ...sums,
    discount_percent: 0,
    doc_type: "invoice",
    issue_date: todayIn(host.timezone),
    converted_from_id: p.id
  });
  for (const [i, { base, vat, ...l }] of lines.entries()) {
    await host.collections.insert(L, { ...l, invoice_id: inv.id, sort_order: i, total: round2(base + vat) });
  }
  return inv;
}
function nextIssue(i) {
  const months = { monthly: 1, quarterly: 3, yearly: 12 }[String(i.recurring_interval)];
  return months ? addMonths(day(i.issue_date), months) : null;
}
async function makeNext(host, id) {
  const i = await load(host, I, id, "invoice");
  const issue = nextIssue(i);
  if (!issue)
    throw new ActionRefusal(409, "not_recurring", "This invoice does not recur.");
  if (i.status === "draft" || i.status === "cancelled") {
    throw new ActionRefusal(409, "invoice_not_issued", "Only an issued invoice generates the next one.");
  }
  await host.collections.update(I, id, { status: i.status, automatic: "by_hand" }, { expect: { status: [String(i.status)] } });
  const next = records(await host.collections.list(I, { filter: { generated_from_id: id, status: { neq: "cancelled" } }, limit: 1, count: "none" }))[0];
  if (next)
    throw new ActionRefusal(409, "already_generated", `The next invoice exists already: ${next.number ?? `a draft for ${day(next.issue_date)}`}.`);
  const term = Math.round((Date.parse(day(i.due_date)) - Date.parse(day(i.issue_date))) / 86400000);
  const firm = await company(host);
  const registered = firm?.vat_payer !== false;
  const repriced = Boolean(firm) && registered === (i.vat_regime === "not_registered");
  const rate = registered ? STANDARD_VAT : 0;
  const lines = (await all(host, L, { invoice_id: id }, "sort_order")).map((l) => ({
    ...pick(l, LINE),
    metadata: l.metadata ?? {},
    quantity: n(l.quantity),
    unit_price: n(l.unit_price),
    tax_rate: repriced ? rate : n(l.tax_rate)
  }));
  const again = priced(lines, { discount: n(i.discount_percent), charged: registered, exchangeRate: i.exchange_rate ? n(i.exchange_rate) : null });
  const inv = await host.collections.insert(I, {
    ...pick(i, [...PARTY, ...AMOUNTS, "recurring_interval"]),
    ...firm && seller(firm),
    ...repriced && {
      ...again.sums,
      tax_rate: rate,
      vat_regime: registered ? firm?.vat_on_collection ? "vat_on_collection" : "standard" : "not_registered",
      vat_exemption_reason: registered ? null : firm?.vat_exemption_reason ?? null
    },
    automatic: i.automatic ?? "by_hand",
    series: i.series ?? null,
    doc_type: i.doc_type,
    issue_date: issue,
    due_date: addDays(issue, term),
    generated_from_id: id
  });
  for (const { base, vat, ...l } of again.lines) {
    await host.collections.insert(L, { ...l, invoice_id: inv.id, ...repriced && { total: round2(base + vat) } });
  }
  return { invoice: inv, lines: lines.length, repriced };
}
var generateNext = async (input, host) => (await makeNext(host, input.id)).invoice;
var automateNext = async (input, host) => {
  const { id, automatic } = input;
  const i = await load(host, I, id, "invoice");
  if (automatic !== "by_hand") {
    if (!nextIssue(i))
      throw new ActionRefusal(409, "not_recurring", "This invoice does not recur.");
    const next = records(await host.collections.list(I, { filter: { generated_from_id: id, status: { neq: "cancelled" } }, limit: 1, count: "none" }))[0];
    if (next)
      throw new ActionRefusal(409, "already_generated", `The next invoice exists already: ${next.number ?? `a draft for ${day(next.issue_date)}`}. Choose it there.`);
  }
  if (automatic === "send" && !i.client_email) {
    throw new ActionRefusal(409, "no_client_email", "The client has no e-mail address on this invoice, so the next one cannot be sent.");
  }
  return host.collections.update(I, id, { automatic });
};
async function issueDraft(host, id, also = {}) {
  const inv = await load(host, I, id, "invoice");
  if (inv.status !== "draft")
    throw new ActionRefusal(409, "invoice_not_draft", "Only a draft is sent.");
  const claimed = inv.number ? { number: inv.number, series: inv.series } : await claimNumber(host, String(inv.doc_type), inv.series ? String(inv.series) : undefined);
  const sent = await host.collections.update(I, id, { status: "sent", number: claimed.number, series: claimed.series, ...also }, { expect: { status: ["draft"] } });
  if (inv.doc_type !== "invoice" || !inv.converted_from_id || n(inv.total) !== 0)
    return sent;
  return host.collections.update(I, id, { status: "paid", paid_at: new Date().toISOString() }, { expect: { status: ["sent"] } });
}
var sendInvoice = (input, host) => issueDraft(host, input.id);
var deleteDraft = async (input, host) => {
  const { id } = input;
  const inv = await load(host, I, id, "invoice");
  if (inv.status !== "draft")
    throw new ActionRefusal(409, "invoice_not_draft", "Only a draft is deleted; cancel an issued invoice.");
  await host.collections.update(I, id, { status: "draft" }, { expect: { status: ["draft"] } });
  await host.collections.delete(I, id);
  return { deleted: id };
};
var cancelInvoice = async (input, host) => {
  const { id } = input;
  const inv = await load(host, I, id, "invoice");
  const final = inv.advance_for_id ? await converted(host, String(inv.advance_for_id)) : undefined;
  if (final && final.status !== "cancelled") {
    throw new ActionRefusal(409, "advance_taken_off", `This advance is taken off ${final.number ?? "a draft invoice"}: cancel or delete that one first.`);
  }
  return host.collections.update(I, id, { status: "cancelled", ...inv.email_status === "queued" ? { email_status: null } : {} }, { expect: { status: ["draft", ...PAYABLE] } });
};
var createSeries = async (input, host) => host.collections.insert("document_series", blankless(input));
var claimQuoteNumber = async (input, host) => {
  const { series } = input;
  return claimNumber(host, "quote", series || undefined);
};
var createCreditNote = async (input, host) => {
  const d = blankless(input);
  const original = d.original_invoice_id ? await load(host, I, d.original_invoice_id, "invoice") : null;
  if (original?.client_id && d.client_id && original.client_id !== d.client_id) {
    throw new ActionRefusal(409, "client_mismatch", "The invoice the note corrects is of another client.");
  }
  const client = original ?? (d.client_id ? await clientOf(host, d.client_id) : null);
  const client_name = d.client_name ?? client?.client_name;
  if (!client_name)
    throw new ActionRefusal(422, "client_required", "Name the client, or the invoice the note corrects.");
  const withVat = original ? chargesVat(original.vat_regime ?? "standard") : (await company(host))?.vat_payer !== false;
  const charged = original?.vat_breakdown;
  const rate = charged?.length === 1 ? n(charged[0].rate) : n(original?.tax_rate ?? STANDARD_VAT);
  const lines = d.lines.map((l) => {
    const quantity = l.quantity ?? 1;
    const unit_price = l.unit_price ?? 0;
    const tax_rate = withVat ? l.tax_rate ?? rate : 0;
    return { description: l.description, quantity, unit_price, tax_rate, base: quantity * unit_price };
  });
  const subtotal = lines.reduce((s, l) => s + l.base, 0);
  const tax = lines.reduce((s, l) => s + l.base * l.tax_rate / 100, 0);
  await findSeries(host, "credit_note");
  const cn = await host.collections.insert(CN, {
    original_invoice_id: d.original_invoice_id ?? null,
    client_id: original?.client_id ?? d.client_id ?? null,
    client_name,
    client_email: d.client_email ?? client?.client_email ?? null,
    reason: d.reason,
    issue_date: d.issue_date ?? todayIn(host.timezone),
    currency: d.currency ?? original?.currency ?? "RON",
    subtotal: round2(subtotal),
    tax_amount: round2(tax),
    total: round2(subtotal + tax)
  });
  let sort = 0;
  for (const l of lines) {
    await host.collections.insert("credit_note_lines", {
      credit_note_id: cn.id,
      description: l.description,
      quantity: l.quantity,
      unit_price: l.unit_price,
      tax_rate: l.tax_rate,
      total: round2(l.base * (1 + l.tax_rate / 100)),
      sort_order: sort++
    });
  }
  return cn;
};
var issueCreditNote = async (input, host) => {
  const { id } = input;
  const cn = await load(host, CN, id, "credit_note");
  if (cn.status !== "draft")
    throw new ActionRefusal(409, "credit_note_not_draft", "Only a draft credit note is issued.");
  const number = cn.number ?? (await claimNumber(host, "credit_note")).number;
  return host.collections.update(CN, id, { status: "issued", number }, { expect: { status: ["draft"] } });
};
var applyCreditNote = async (input, host) => {
  const { id, invoice_id } = input;
  const cn = await load(host, CN, id, "credit_note");
  if (cn.status !== "issued" && cn.status !== "partially_applied") {
    throw new ActionRefusal(409, "credit_note_not_issued", "Only an issued credit note with a balance left can be applied.");
  }
  const inv = await load(host, I, invoice_id, "invoice");
  if (!PAYABLE.includes(String(inv.status))) {
    throw new ActionRefusal(409, "invoice_not_payable", "A credit note applies to a sent, overdue or partly paid invoice.");
  }
  if (cn.currency !== inv.currency) {
    throw new ActionRefusal(409, "currency_mismatch", `The credit note is in ${cn.currency}, the invoice in ${inv.currency}.`);
  }
  const used = n(cn.applied_amount);
  const applied = round2(Math.min(n(cn.total) - used, n(inv.total) - n(inv.amount_paid)));
  if (applied <= 0)
    throw new ActionRefusal(409, "nothing_to_apply", "Nothing is left to credit.");
  const left = round2(n(cn.total) - used - applied);
  await host.collections.update(CN, id, { applied_amount: round2(used + applied), status: left > 0 ? "partially_applied" : "applied" }, { expect: { status: [String(cn.status)], applied_amount: [String(cn.applied_amount)] } });
  const paid = round2(n(inv.amount_paid) + applied);
  const full = paid >= n(inv.total);
  const invoice = await host.collections.update(I, invoice_id, { amount_paid: paid, status: full ? "paid" : "partially_paid", ...full && { paid_at: new Date().toISOString() } }, { expect: { amount_paid: [String(inv.amount_paid)], status: [String(inv.status)] } });
  await host.collections.insert("invoice_payments", {
    invoice_id,
    amount: applied,
    currency: inv.currency,
    payment_date: todayIn(host.timezone),
    payment_method: "credit_note",
    reference: cn.number,
    credit_note_id: id
  });
  return { applied_amount: applied, credit_note_left: left, invoice_status: invoice.status };
};
function esc(value) {
  if (value === null || value === undefined)
    return "";
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
var titleOf = (doc, w) => ({ proforma: w.proforma, delivery_note: w.delivery_note, credit_note: w.credit_note })[String(doc.doc_type)] ?? w.invoice;
var numberOf = (doc, w) => doc.number ? `${doc.series ? `${w.series} ${doc.series} ` : ""}${w.no} ${doc.number}` : w.draft;
function documentHtml(inv, lines, language = inv.language) {
  const lang = String(language) in WORDS ? String(language) : "ro";
  const w = WORDS[lang];
  const breakdown = Array.isArray(inv.vat_breakdown) ? inv.vat_breakdown : [];
  const cur = esc(inv.currency);
  const money = (v) => `${n(v).toFixed(2)} ${cur}`;
  const regimeNote = inv.vat_regime === "reverse_charge" ? w.reverse_charge : inv.vat_regime === "vat_on_collection" ? w.vat_on_collection : inv.vat_regime === "exempt" ? w.exempt : inv.vat_regime === "non_taxable" ? w.non_taxable : inv.vat_regime === "not_registered" ? w.not_registered : "";
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8">
<style>body{font-family:Arial,sans-serif;margin:40px;color:#222;font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{padding:7px 10px;border:1px solid #ddd;text-align:left}
th{background:#f5f5f5}.total-row{font-weight:bold;background:#fafafa}
.parties{display:flex;gap:40px;margin-top:24px}.party{flex:1}
.party h3{margin:0 0 6px;font-size:12px;text-transform:uppercase;color:#666}
.num{text-align:right}.dates{text-align:right}
.regime{margin-top:14px;padding:8px 10px;border-left:3px solid #444;background:#f7f7f7}
.vat-table{width:auto;min-width:320px}</style></head>
<body>
<div style="display:flex;justify-content:space-between;align-items:flex-start">
  <div><h1 style="margin:0">${titleOf(inv, w)}</h1>
    <div style="font-size:16px">${esc(numberOf(inv, w))}</div></div>
  <div class="dates">
    <strong>${w.issued}:</strong> ${esc(day(inv.issue_date))}<br>
    ${inv.delivery_date ? `<strong>${w.delivered}:</strong> ${esc(day(inv.delivery_date))}<br>` : ""}
    ${inv.due_date ? `<strong>${w.due}:</strong> ${esc(day(inv.due_date))}` : ""}
  </div>
</div>
<div class="parties">
  <div class="party">
    <h3>${w.seller}</h3>
    <strong>${esc(inv.seller_name ?? "\u2014")}</strong><br>
    ${inv.seller_tax_id ? `${w.tax_id}: ${esc(inv.seller_tax_id)}<br>` : ""}
    ${inv.seller_reg_no ? `${w.reg_no}: ${esc(inv.seller_reg_no)}<br>` : ""}
    ${inv.seller_address ? `${esc(inv.seller_address)}<br>` : ""}
    ${inv.seller_iban ? `IBAN: ${esc(inv.seller_iban)}<br>` : ""}
    ${inv.seller_bank ? `${w.bank}: ${esc(inv.seller_bank)}` : ""}
  </div>
  <div class="party">
    <h3>${w.client}</h3>
    <strong>${esc(inv.client_name)}</strong><br>
    ${inv.client_tax_id ? `${w.tax_id}: ${esc(inv.client_tax_id)}<br>` : ""}
    ${inv.client_reg_no ? `${w.reg_no}: ${esc(inv.client_reg_no)}<br>` : ""}
    ${inv.client_address ? `${esc(inv.client_address)}<br>` : ""}
    ${inv.client_email ? `${esc(inv.client_email)}<br>` : ""}
    ${inv.po_number ? `${w.order}: ${esc(inv.po_number)}` : ""}
  </div>
</div>
${inv.delegate_name ? `<p>${w.delegate}: ${esc(inv.delegate_name)}${inv.delegate_id_card ? `, ${w.id_card} ${esc(inv.delegate_id_card)}` : ""}${inv.delegate_vehicle ? `, ${w.vehicle} ${esc(inv.delegate_vehicle)}` : ""}</p>` : ""}
<table>
  <thead><tr><th>${w.description}</th><th>${w.unit}</th><th class="num" align="right">${w.quantity}</th><th class="num" align="right">${w.price}</th><th class="num" align="right">${w.vat} %</th><th class="num" align="right">${w.line_total}</th></tr></thead>
  <tbody>
  ${lines.map((l) => `<tr><td>${esc(l.description)}</td><td>${esc(l.unit)}</td><td class="num" align="right">${esc(l.quantity)}</td><td class="num" align="right">${money(l.unit_price)}</td><td class="num" align="right">${esc(l.tax_rate)}%</td><td class="num" align="right">${money(l.total)}</td></tr>`).join("")}
  </tbody>
</table>
${breakdown.length > 0 && inv.vat_regime !== "not_registered" ? `<table class="vat-table">
  <thead><tr><th>${w.vat_rate}</th><th class="num" align="right">${w.base}</th><th class="num" align="right">${w.vat}</th></tr></thead>
  <tbody>${breakdown.map((b) => `<tr><td>${esc(b.rate)}%</td><td class="num" align="right">${money(b.base)}</td><td class="num" align="right">${money(b.vat)}</td></tr>`).join("")}</tbody>
</table>` : ""}
<table style="width:auto;min-width:320px;margin-left:auto">
  <tr><td>${w.subtotal}</td><td class="num" align="right">${money(inv.subtotal)}</td></tr>
  ${n(inv.discount_amount) > 0 ? `<tr><td>${w.discount} (${esc(inv.discount_percent)}%)</td><td class="num" align="right">-${money(inv.discount_amount)}</td></tr>` : ""}
  <tr><td>${w.vat}</td><td class="num" align="right">${money(inv.tax_amount)}</td></tr>
  <tr class="total-row"><td>${inv.doc_type === "credit_note" ? w.credited : w.to_pay}</td><td class="num" align="right">${money(inv.total)}</td></tr>
</table>
${inv.exchange_rate ? `<p>${w.rate}: 1 ${cur} = ${esc(inv.exchange_rate)} RON${inv.exchange_date ? ` ${w.rate_on} ${esc(day(inv.exchange_date))}` : ""}${inv.tax_amount_ron ? ` \xB7 ${w.vat_ron}: ${n(inv.tax_amount_ron).toFixed(2)} RON` : ""}</p>` : ""}
${regimeNote ? `<div class="regime">${regimeNote}${inv.vat_exemption_reason ? ` \u2014 ${esc(inv.vat_exemption_reason)}` : ""}</div>` : ""}
${inv.notes ? `<p><strong>${w.notes}:</strong> ${esc(inv.notes)}</p>` : ""}
${inv.footer_notes ? `<p style="font-size:11px;color:#666">${esc(inv.footer_notes)}</p>` : ""}
</body></html>`;
}
var pdfOf = (host, doc, lines, language) => host.pdf.render(documentHtml(doc, lines, language), { pageSize: "A4", margin: 40 });
async function print(host, doc, lines, language) {
  if (!host.pdf || !host.files)
    throw new Error("This engine gives actions no host.pdf or host.files.");
  const pdf = await pdfOf({ pdf: host.pdf }, doc, lines, language);
  return { file: (await host.files.put(pdf, { contentType: "application/pdf" })).id };
}
var renderInvoice = async (input, host) => {
  const { id, language } = input;
  const inv = await load(host, I, id, "invoice");
  return print(host, inv, await all(host, L, { invoice_id: id }, "sort_order"), language ?? inv.language);
};
function messageOf(inv) {
  const w = WORDS[String(inv.language)] ?? WORDS.ro;
  const name = `${titleOf(inv, w)} ${inv.number}`;
  const text = [
    w.hello,
    "",
    `${w.attached} ${name}`,
    `${w.issued}: ${day(inv.issue_date)}`,
    ...inv.doc_type === "delivery_note" ? [] : [`${w.to_pay}: ${n(inv.total).toFixed(2)} ${inv.currency}`],
    ...inv.due_date && inv.doc_type !== "delivery_note" ? [`${w.due}: ${day(inv.due_date)}`] : [],
    "",
    w.regards,
    String(inv.seller_name ?? "")
  ].join(`
`);
  return {
    subject: inv.seller_name ? `${name}, ${inv.seller_name}` : name,
    text,
    filename: `${String(inv.number).replace(/[^\p{L}\p{N}._-]+/gu, "-")}.pdf`
  };
}
var emailInvoice = async (input, host) => {
  const { id } = input;
  const inv = await load(host, I, id, "invoice");
  if (inv.status === "draft" || inv.status === "cancelled") {
    throw new ActionRefusal(409, "invoice_not_issued", "Only an issued invoice is sent to its client.");
  }
  if (!host.actions)
    throw new Error("This engine gives actions no host.actions.");
  const { file } = await print(host, inv, await all(host, L, { invoice_id: id }, "sort_order"), inv.language);
  const { subject, text, filename } = messageOf(inv);
  try {
    const made = await host.actions.run("communications/mail", "newDraft", {
      ...inv.client_email ? { to: [String(inv.client_email)] } : {},
      subject,
      text,
      attachments: [{ id: file, name: filename, type: "application/pdf" }]
    });
    return {
      view: {
        type: "list",
        collection: "mail_drafts",
        title: "invoicing.emailReady",
        filter: [{ field: "id", op: "eq", value: made.params.id }],
        fields: ["to_recipients", "subject"]
      }
    };
  } catch (err) {
    if (err.status !== 404)
      throw err;
    throw new ActionRefusal(409, "mail_missing", "Install and turn on the Mail extension to send invoices by e-mail.");
  }
};
var renderCreditNote = async (input, host) => {
  const { id, language } = input;
  const cn = await load(host, CN, id, "credit_note");
  const original = cn.original_invoice_id ? await host.collections.read(I, String(cn.original_invoice_id)) : null;
  const firm = original ? undefined : await company(host);
  const parties = original ? pick(original, [...PARTY, "vat_regime", "vat_exemption_reason"]) : { ...seller(firm), ...firm?.vat_payer === false && { vat_regime: "not_registered", vat_exemption_reason: firm.vat_exemption_reason } };
  const spoken = String(language ?? original?.language ?? "ro");
  const w = WORDS[spoken] ?? WORDS.ro;
  const reason = [`${w.reason}: ${cn.reason}`, original?.number && `${w.corrects} ${original.number} ${w.corrects_of} ${day(original.issue_date)}`];
  return print(host, { ...parties, ...cn, doc_type: "credit_note", notes: reason.filter(Boolean).join(". ") }, await all(host, "credit_note_lines", { credit_note_id: id }, "sort_order"), spoken);
};
var CUT_SHORT_MS = 30 * 60000;
var retryEmail = async (input, host) => {
  const { id, client_email } = blankless(input);
  const inv = await load(host, I, id, "invoice");
  if (!client_email && !inv.client_email)
    throw new ActionRefusal(409, "no_client_email", "Give the address to send the invoice to.");
  if (!["failed", "no_address", "unknown"].includes(String(inv.email_status))) {
    throw new ActionRefusal(409, "email_not_failed", "Only an e-mail that did not go is sent again.");
  }
  return host.collections.update(I, id, { email_status: "queued", email_error: null, ...client_email ? { client_email } : {} }, { expect: { email_status: [String(inv.email_status)], status: [...PAYABLE, "paid"] } });
};
var invoicingActions = {
  saveCompany,
  createInvoice,
  recordPayment,
  markOverdue,
  createAdvance,
  convertProforma,
  generateNext,
  automateNext,
  sendInvoice,
  deleteDraft,
  cancelInvoice,
  createSeries,
  claimQuoteNumber,
  createCreditNote,
  issueCreditNote,
  applyCreditNote,
  renderInvoice,
  emailInvoice,
  retryEmail,
  renderCreditNote
};

// engine/index.ts
var extension = {
  actions: invoicingActions
};
var engine_default = extension;
export {
  engine_default as default
};
