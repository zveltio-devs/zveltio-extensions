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
  invoice: "FACTURĂ",
  proforma: "FACTURĂ PROFORMĂ",
  delivery_note: "AVIZ DE ÎNSOȚIRE A MĂRFII",
  credit_note: "NOTĂ DE CREDIT",
  series: "Seria",
  no: "nr.",
  draft: "CIORNĂ, fără număr",
  issued: "Data emiterii",
  delivered: "Data livrării",
  due: "Scadență",
  seller: "Furnizor",
  client: "Client",
  tax_id: "CUI",
  reg_no: "Nr. Reg. Com.",
  bank: "Banca",
  order: "Nr. comandă",
  delegate: "Delegat",
  id_card: "act identitate",
  vehicle: "mijloc de transport",
  description: "Descriere",
  unit: "U.M.",
  quantity: "Cantitate",
  price: "Preț unitar",
  vat: "TVA",
  line_total: "Total cu TVA",
  vat_rate: "Cotă TVA",
  base: "Bază impozabilă",
  subtotal: "Subtotal",
  discount: "Reducere",
  to_pay: "TOTAL DE PLATĂ",
  credited: "TOTAL CREDITAT",
  rate: "Curs valutar",
  rate_on: "la data de",
  vat_ron: "TVA în lei",
  reverse_charge: "Taxare inversă (art. 331 Cod fiscal)",
  vat_on_collection: "TVA la încasare",
  exempt: "Scutit de TVA",
  non_taxable: "Operațiune neimpozabilă",
  not_registered: "Neplătitor de TVA",
  notes: "Note",
  reason: "Motiv",
  corrects: "Corectează factura",
  corrects_of: "din",
  advance_on: "Avans conform proformei",
  advance_off: "Regularizare avans, factura",
  hello: "Bună ziua,",
  attached: "Atașat găsiți documentul:",
  regards: "Cu stimă,"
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
    due: "Fällig am",
    seller: "Verkäufer",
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
    reverse_charge: "Steuerschuldnerschaft des Leistungsempfängers (rumänisches Steuergesetzbuch, Art. 331)",
    vat_on_collection: "Besteuerung nach vereinnahmten Entgelten",
    exempt: "Umsatzsteuerfrei",
    non_taxable: "Nicht steuerbarer Umsatz",
    not_registered: "Verkäufer nicht umsatzsteuerpflichtig",
    notes: "Anmerkungen",
    reason: "Grund",
    corrects: "Berichtigt die Rechnung",
    corrects_of: "vom",
    advance_on: "Anzahlung zur Proforma",
    advance_off: "Abzüglich Anzahlung, Rechnung",
    hello: "Guten Tag,",
    attached: "anbei erhalten Sie:",
    regards: "Mit freundlichen Grüßen"
  },
  fr: {
    invoice: "FACTURE",
    proforma: "FACTURE PRO FORMA",
    delivery_note: "BON DE LIVRAISON",
    credit_note: "AVOIR",
    series: "Série",
    no: "n°",
    draft: "BROUILLON, sans numéro",
    issued: "Date d'émission",
    delivered: "Date de livraison",
    due: "Échéance",
    seller: "Vendeur",
    client: "Client",
    tax_id: "N° d'identification fiscale",
    reg_no: "N° du registre du commerce",
    bank: "Banque",
    order: "N° de commande",
    delegate: "Délégué",
    id_card: "pièce d'identité",
    vehicle: "véhicule",
    description: "Désignation",
    unit: "Unité",
    quantity: "Quantité",
    price: "Prix unitaire",
    vat: "TVA",
    line_total: "Total TTC",
    vat_rate: "Taux de TVA",
    base: "Base d'imposition",
    subtotal: "Sous-total",
    discount: "Remise",
    to_pay: "TOTAL À PAYER",
    credited: "TOTAL CRÉDITÉ",
    rate: "Taux de change",
    rate_on: "au",
    vat_ron: "TVA en lei",
    reverse_charge: "Autoliquidation (Code fiscal roumain, art. 331)",
    vat_on_collection: "TVA sur les encaissements",
    exempt: "Exonéré de TVA",
    non_taxable: "Opération hors champ de la TVA",
    not_registered: "Vendeur non assujetti à la TVA",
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
    delivery_note: "ALBARÁN",
    credit_note: "NOTA DE CRÉDITO",
    series: "Serie",
    no: "n.º",
    draft: "BORRADOR, sin número",
    issued: "Fecha de emisión",
    delivered: "Fecha de entrega",
    due: "Vencimiento",
    seller: "Vendedor",
    client: "Cliente",
    tax_id: "NIF",
    reg_no: "N.º de registro mercantil",
    bank: "Banco",
    order: "N.º de pedido",
    delegate: "Delegado",
    id_card: "documento de identidad",
    vehicle: "vehículo",
    description: "Descripción",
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
    reverse_charge: "Inversión del sujeto pasivo (Código Fiscal rumano, art. 331)",
    vat_on_collection: "Régimen especial del criterio de caja",
    exempt: "Exento de IVA",
    non_taxable: "Operación no sujeta a IVA",
    not_registered: "Vendedor no sujeto a IVA",
    notes: "Notas",
    reason: "Motivo",
    corrects: "Corrige la factura",
    corrects_of: "de",
    advance_on: "Anticipo sobre la proforma",
    advance_off: "Menos anticipo, factura",
    hello: "Buenos días:",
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
    id_card: "documento d'identità",
    vehicle: "veicolo",
    description: "Descrizione",
    unit: "U.M.",
    quantity: "Quantità",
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
    invoice: "SZÁMLA",
    proforma: "PROFORMA SZÁMLA",
    delivery_note: "SZÁLLÍTÓLEVÉL",
    credit_note: "JÓVÁÍRÓ SZÁMLA",
    series: "Sorozat",
    no: "sz.",
    draft: "PISZKOZAT, szám nélkül",
    issued: "Kiállítás dátuma",
    delivered: "Teljesítés dátuma",
    due: "Fizetési határidő",
    seller: "Eladó",
    client: "Vevő",
    tax_id: "Adószám",
    reg_no: "Cégjegyzékszám",
    bank: "Bank",
    order: "Rendelésszám",
    delegate: "Átvevő",
    id_card: "igazolvány",
    vehicle: "jármű",
    description: "Megnevezés",
    unit: "M.e.",
    quantity: "Mennyiség",
    price: "Egységár",
    vat: "ÁFA",
    line_total: "Bruttó összeg",
    vat_rate: "ÁFA-kulcs",
    base: "Adóalap",
    subtotal: "Részösszeg",
    discount: "Kedvezmény",
    to_pay: "FIZETENDŐ",
    credited: "JÓVÁÍRT ÖSSZEG",
    rate: "Árfolyam",
    rate_on: "dátum:",
    vat_ron: "ÁFA lejben",
    reverse_charge: "Fordított adózás (román adótörvénykönyv 331. cikk)",
    vat_on_collection: "Pénzforgalmi elszámolás",
    exempt: "ÁFA-mentes",
    non_taxable: "ÁFA hatályán kívüli ügylet",
    not_registered: "Nem áfaalany eladó",
    notes: "Megjegyzések",
    reason: "Indok",
    corrects: "A következő számlát javítja:",
    corrects_of: "kelte:",
    advance_on: "Előleg a proforma alapján:",
    advance_off: "Előleg levonása, számla",
    hello: "Tisztelt Ügyfelünk!",
    attached: "Mellékelten küldjük:",
    regards: "Üdvözlettel,"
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
    delivery_note: "DOWÓD DOSTAWY",
    credit_note: "NOTA KREDYTOWA",
    series: "Seria",
    no: "nr",
    draft: "SZKIC, bez numeru",
    issued: "Data wystawienia",
    delivered: "Data dostawy",
    due: "Termin płatności",
    seller: "Sprzedawca",
    client: "Nabywca",
    tax_id: "Numer podatkowy",
    reg_no: "Nr w rejestrze handlowym",
    bank: "Bank",
    order: "Nr zamówienia",
    delegate: "Odbierający",
    id_card: "dokument tożsamości",
    vehicle: "pojazd",
    description: "Opis",
    unit: "J.m.",
    quantity: "Ilość",
    price: "Cena jednostkowa",
    vat: "VAT",
    line_total: "Wartość brutto",
    vat_rate: "Stawka VAT",
    base: "Podstawa opodatkowania",
    subtotal: "Suma częściowa",
    discount: "Rabat",
    to_pay: "DO ZAPŁATY",
    credited: "KWOTA KREDYTOWANA",
    rate: "Kurs wymiany",
    rate_on: "z dnia",
    vat_ron: "VAT w lejach",
    reverse_charge: "Odwrotne obciążenie (rumuński kodeks podatkowy, art. 331)",
    vat_on_collection: "Metoda kasowa",
    exempt: "Zwolnione z VAT",
    non_taxable: "Czynność niepodlegająca VAT",
    not_registered: "Sprzedawca niebędący podatnikiem VAT",
    notes: "Uwagi",
    reason: "Powód",
    corrects: "Koryguje fakturę",
    corrects_of: "z dnia",
    advance_on: "Zaliczka do pro formy",
    advance_off: "Minus zaliczka, faktura",
    hello: "Dzień dobry,",
    attached: "w załączniku przesyłamy dokument:",
    regards: "Z poważaniem,"
  }
};

// engine/actions.ts
var I = "invoices";
var L = "invoice_lines";
var PAGE = 500;
var STANDARD_VAT = 21;
var PAYABLE = ["sent", "overdue", "partially_paid"];
var n = (v) => Number(v ?? 0);
var round2 = (x) => Math.round(x * 100) / 100;
var day = (v) => v ? String(v).slice(0, 10) : "";
var records = (res) => res.records ?? [];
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
var RUN_CALLS = 700;
async function runDue(host) {
  const today = todayIn(host.timezone);
  const last = await all(host, I, { automatic: { in: ["draft", "issue", "send"] }, status: { in: [...PAYABLE, "paid"] } }, "issue_date");
  let calls = 0;
  let made = 0;
  let issued = 0;
  for (const i of last) {
    const date = nextIssue(i);
    if (!date || date > today)
      continue;
    if (calls >= RUN_CALLS)
      break;
    const next = await makeNext(host, String(i.id)).catch((err) => {
      if (err instanceof ActionRefusal || err.code === "precondition_failed")
        return null;
      throw err;
    });
    if (!next) {
      calls += 3;
      continue;
    }
    made++;
    calls += 11 + next.lines;
    if (i.automatic === "draft" || date !== today || next.invoice.currency !== "RON" || next.repriced)
      continue;
    try {
      await issueDraft(host, String(next.invoice.id), i.automatic === "send" ? { email_status: "queued" } : {});
      issued++;
    } catch (err) {
      if (!(err instanceof ActionRefusal))
        throw err;
    }
  }
  return { made, issued };
}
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
    <strong>${esc(inv.seller_name ?? "—")}</strong><br>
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
${inv.exchange_rate ? `<p>${w.rate}: 1 ${cur} = ${esc(inv.exchange_rate)} RON${inv.exchange_date ? ` ${w.rate_on} ${esc(day(inv.exchange_date))}` : ""}${inv.tax_amount_ron ? ` · ${w.vat_ron}: ${n(inv.tax_amount_ron).toFixed(2)} RON` : ""}</p>` : ""}
${regimeNote ? `<div class="regime">${regimeNote}${inv.vat_exemption_reason ? ` — ${esc(inv.vat_exemption_reason)}` : ""}</div>` : ""}
${inv.notes ? `<p><strong>${w.notes}:</strong> ${esc(inv.notes)}</p>` : ""}
${inv.footer_notes ? `<p style="font-size:11px;color:#666">${esc(inv.footer_notes)}</p>` : ""}
</body></html>`;
}
var pdfOf = (host, doc, lines, language) => host.pdf.render(documentHtml(doc, lines, language), { pageSize: "A4", margin: 40 });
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
var RUN_MAILS = 40;
var CUT_SHORT_MS = 30 * 60000;
async function sendQueued(host) {
  for (const i of await all(host, I, { email_status: "sending" })) {
    if (Date.now() - Date.parse(String(i.emailed_at)) < CUT_SHORT_MS)
      continue;
    await host.collections.update(I, String(i.id), { email_status: "unknown" }, { expect: { email_status: ["sending"] } });
  }
  const issued = [...PAYABLE, "paid"];
  const waiting = records(await host.collections.list(I, { filter: { email_status: "queued", status: { in: issued } }, sort: "issue_date", order: "asc", limit: RUN_MAILS, count: "none" }));
  if (!waiting.length)
    return { sent: 0, failed: 0 };
  const company = records(await host.collections.list("company_profile", { sort: "created_at", order: "asc", limit: 1, count: "none" }))[0];
  let sent = 0;
  let failed = 0;
  for (const { id } of waiting) {
    let inv;
    try {
      inv = await host.collections.update(I, id, { email_status: "sending", emailed_at: new Date().toISOString(), email_error: null }, { expect: { email_status: ["queued"], status: issued } });
    } catch (err) {
      if (err.code === "precondition_failed")
        continue;
      throw err;
    }
    let outcome = { email_status: "sent" };
    if (!inv.client_email)
      outcome = { email_status: "no_address" };
    else {
      try {
        const { subject, text, filename } = messageOf(inv);
        const content = await pdfOf(host, inv, await all(host, L, { invoice_id: id }, "sort_order"), inv.language);
        await host.mail.send({
          to: [String(inv.client_email)],
          subject,
          text,
          ...company?.email ? { replyTo: String(company.email) } : {},
          attachments: [{ filename, contentType: "application/pdf", content }]
        });
      } catch (err) {
        outcome = { email_status: "failed", email_error: (err instanceof Error ? err.message : String(err)).slice(0, 500) };
      }
    }
    await host.collections.update(I, id, outcome, { expect: { email_status: ["sending"] } });
    if (outcome.email_status === "sent")
      sent++;
    else
      failed++;
  }
  return { sent, failed };
}

// engine/jobs.ts
var overdue = async (_input, host) => {
  await passDue(host);
};
var recurring = async (_input, host) => {
  await runDue(host);
};
var emails = async (_input, host) => {
  await sendQueued(host);
};
var jobs_default = { overdue, recurring, emails };
export {
  jobs_default as default
};
