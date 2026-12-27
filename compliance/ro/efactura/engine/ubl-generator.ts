/**
 * UBL 2.1 XML Invoice Generator for Romanian e-Factura (ANAF)
 * Compliant with RO_CIUS profile (EN 16931)
 */

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  vat_rate: number;
  vat_amount: number;
  line_total: number;
}

export interface InvoiceData {
  invoice_number: string;
  invoice_date: string;
  due_date?: string;
  currency: string;
  /** Lei for one unit of `currency`; needed for any currency but the leu. */
  exchange_rate?: number;
  /** `standard` when left out. */
  vat_regime?: string;
  /** The legal basis of an invoice without VAT, in words. */
  vat_exemption_reason?: string;

  seller_name: string;
  seller_cui: string;
  seller_reg_com?: string;
  seller_address?: string;
  seller_city?: string;
  seller_county?: string;
  seller_country?: string;
  seller_iban?: string;
  seller_bank?: string;

  /** The invoice this one corrects or reverses, which ANAF wants named. */
  corrects_number?: string;
  corrects_date?: string;

  buyer_name: string;
  /** `company` when left out. */
  buyer_type?: string;
  buyer_cui?: string;
  buyer_address?: string;
  buyer_city?: string;
  buyer_county?: string;
  buyer_country?: string;

  lines: InvoiceLine[];

  subtotal: number;
  vat_total: number;
  total: number;
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * `YYYY-MM-DD`, the only date form UBL accepts.
 *
 * This was `d.split('T')[0]`, typed as a string. Postgres hands `date` and
 * `timestamptz` columns back as JavaScript Date objects, which have no `split`,
 * so generating the XML for any invoice loaded out of the database threw
 * "d.split is not a function" and returned a 500.
 *
 * Nothing exercised this with a real row. The XML is a precondition for
 * submitting, and submitting was faked — it never read the XML it demanded — so
 * the generator only ever ran against the literal strings its tests handed it.
 */
function formatDate(d: string | Date | null | undefined): string {
  if (!d) return '';
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  return String(d).split('T')[0];
}

/**
 * The VAT identifier, prefixed with the country code exactly once.
 *
 * `PartyTaxScheme/CompanyID` must carry the VAT number in EU form — "RO" and
 * the digits. The template hardcoded `RO${cui}`, but a Romanian CUI is
 * routinely stored WITH its prefix already (it is how it appears on every
 * document and in every registry), so a company whose tax_id reads
 * "RO44556677" was sent to ANAF as "RORO44556677". Both parties, every
 * invoice.
 *
 * `PartyLegalEntity/CompanyID` is a different field — the registration
 * identifier, not the VAT one — which is why it is left as stored.
 */
function vatId(cui: string | null | undefined, country?: string): string {
  const v = String(cui ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!v) return '';
  // A foreign number that names its own country keeps it; Greece's prefix is not its ISO code.
  const of = (country || 'RO').toUpperCase();
  const prefix = of === 'GR' ? 'EL' : of;
  return v.startsWith(prefix) ? v : `${prefix}${v}`;
}

/** What stands for the buyer's tax code when a private person gives none (OUG 120/2021, art. 10^1). */
const NO_TAX_CODE = '0'.repeat(13);

/**
 * Whether the buyer is a private person: one who gives no tax code, or gives
 * their personal numeric code (CNP). A sole trader has a company's code and is
 * a business buyer.
 */
export function isPrivatePerson(inv: { buyer_type?: string | null; buyer_cui?: string | null }): boolean {
  const code = String(inv.buyer_cui ?? '').trim();
  return code ? /^\d{13}$/.test(code) : inv.buyer_type === 'individual';
}

/**
 * The buyer's VAT number, empty for one who has none. A Romanian code is a VAT
 * number only when written with "RO"; a reverse charge is between registered
 * firms, so there it is one either way.
 */
function buyerVatId(inv: InvoiceData): string {
  if (inv.vat_regime === 'not_registered' || isPrivatePerson(inv)) return '';
  const romanian = (inv.buyer_country || 'RO').toUpperCase() === 'RO';
  if (romanian && inv.vat_regime !== 'reverse_charge' && !/^\s*RO/i.test(inv.buyer_cui ?? '')) return '';
  return vatId(inv.buyer_cui, inv.buyer_country);
}

/** Whether an invoice under this VAT regime charges VAT. */
export const chargesVat = (regime?: string | null) => !regime || regime === 'standard' || regime === 'vat_on_collection';

/**
 * The VAT category (UNTDID 5305) of a line. A seller who is not registered for
 * VAT files under O, which allows no rate and no VAT number on the invoice;
 * reverse charge is AE, and a registered seller's supply without VAT is E.
 */
function vatCategory(regime: string | undefined, rate: number): { id: string; percent?: number } {
  if (regime === 'not_registered') return { id: 'O' };
  if (regime === 'reverse_charge') return { id: 'AE', percent: 0 };
  if (!chargesVat(regime)) return { id: 'E', percent: 0 };
  return rate === 0 ? { id: 'Z', percent: 0 } : { id: 'S', percent: rate };
}

/** The codes the standard has for why there is no VAT; an exemption (E) says it in words. */
const REASON_CODES: Record<string, string> = { O: 'VATEX-EU-O', AE: 'VATEX-EU-AE' };

/** At least two decimals, and as many as six: a price after a discount seldom ends at the second. */
const price = (n: number) => n.toFixed(6).replace(/0{1,4}$/, '');

const round2 = (n: number) => Math.round(n * 100) / 100;


/**
 * A UN/ECE Recommendation 20 unit code, which is the only thing UBL accepts.
 *
 * ANAF's validator rejected this with BR-CL-23: the `unitCode` attribute must
 * come from a fixed code list, and the generator was passing through whatever
 * the invoice line said — "buc", "tona", "luna". Those are how a person writes
 * a unit, not how the standard encodes one, so every invoice failed on every
 * line.
 *
 * Romanian spellings map to their codes; anything already a valid-looking code
 * is passed through uppercased; anything unrecognised falls back to C62 (the
 * dimensionless "one"), which is what the standard offers for "a unit of
 * something we did not classify" and is preferable to emitting a value the
 * schema will refuse.
 */
const UNIT_CODES: Record<string, string> = {
  buc: 'H87', bucata: 'H87', bucati: 'H87', piece: 'H87', pcs: 'H87',
  kg: 'KGM', kilogram: 'KGM',
  g: 'GRM', gram: 'GRM',
  t: 'TNE', to: 'TNE', tona: 'TNE', tone: 'TNE', tonne: 'TNE',
  l: 'LTR', litru: 'LTR', litri: 'LTR', litre: 'LTR',
  ml: 'MLT',
  m: 'MTR', metru: 'MTR', metri: 'MTR',
  km: 'KMT',
  mp: 'MTK', m2: 'MTK',
  mc: 'MTQ', m3: 'MTQ',
  ora: 'HUR', ore: 'HUR', h: 'HUR', hour: 'HUR',
  zi: 'DAY', zile: 'DAY', day: 'DAY',
  luna: 'MON', luni: 'MON', month: 'MON',
  an: 'ANN', ani: 'ANN', year: 'ANN',
  set: 'SET', pereche: 'PR', cursa: 'C62', serviciu: 'C62',
};

function unitCode(unit: string | null | undefined): string {
  const raw = String(unit ?? '').trim();
  if (!raw) return 'C62';
  const mapped = UNIT_CODES[raw.toLowerCase().replace(/[.\s]/g, '')];
  if (mapped) return mapped;
  // Already a code (letters/digits, up to 3 chars) — trust it rather than
  // discard a caller who knows the list better than this table does.
  return /^[A-Z0-9]{1,3}$/i.test(raw) ? raw.toUpperCase() : 'C62';
}

/**
 * A postal address block, or nothing when there is no street to put in it.
 *
 * BR-08, BR-10, BR-RO-081/082 and BR-RO-091/092 all require the address and its
 * city, for BOTH parties. The generator emitted at most a StreetName and no
 * city, and only when an address happened to be present — so the element was
 * either absent or incomplete on every document.
 */
/**
 * The county as ISO 3166-2:RO, which is what BR-RO-110/111 demand.
 *
 * When the country is RO, ANAF requires the country subdivision to be a code —
 * "RO-B" for Bucharest, "RO-CJ" for Cluj — not the name people actually type
 * into a form. So the name is mapped, diacritics and all, and anything already
 * in code form passes through.
 *
 * An unmapped value is returned as-is rather than dropped: the validator will
 * then say plainly that the subdivision is wrong, which is a better failure
 * than an element quietly missing and a rule failing for a reason that does not
 * mention it.
 */
const COUNTY_CODES: Record<string, string> = {
  alba: 'AB', arad: 'AR', arges: 'AG', bacau: 'BC', bihor: 'BH',
  'bistrita-nasaud': 'BN', bistritanasaud: 'BN', botosani: 'BT', braila: 'BR',
  brasov: 'BV', bucuresti: 'B', 'municipiul bucuresti': 'B', buzau: 'BZ',
  calarasi: 'CL', 'caras-severin': 'CS', carasseverin: 'CS', cluj: 'CJ',
  constanta: 'CT', covasna: 'CV', dambovita: 'DB', dolj: 'DJ', galati: 'GL',
  giurgiu: 'GR', gorj: 'GJ', harghita: 'HR', hunedoara: 'HD', ialomita: 'IL',
  iasi: 'IS', ilfov: 'IF', maramures: 'MM', mehedinti: 'MH', mures: 'MS',
  neamt: 'NT', olt: 'OT', prahova: 'PH', salaj: 'SJ', 'satu mare': 'SM',
  satumare: 'SM', sibiu: 'SB', suceava: 'SV', teleorman: 'TR', timis: 'TM',
  tulcea: 'TL', valcea: 'VL', vaslui: 'VS', vrancea: 'VN',
};

function countySubdivision(county: string | null | undefined, country?: string): string {
  const raw = String(county ?? '').trim();
  if (!raw) return '';
  if (/^RO-[A-Z]{1,2}$/i.test(raw)) return raw.toUpperCase();
  if ((country || 'RO').toUpperCase() !== 'RO') return raw;
  const key = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0219/g, 's')
    .replace(/\u021b/g, 't')
    .trim();
  // The licence-plate code alone, as people write it: "CJ".
  if (Object.values(COUNTY_CODES).includes(raw.toUpperCase())) return `RO-${raw.toUpperCase()}`;
  const code = COUNTY_CODES[key] ?? COUNTY_CODES[key.replace(/[\s-]/g, '')];
  return code ? `RO-${code}` : raw;
}

/**
 * The city as ANAF wants it, which for Bucharest is not a city name.
 *
 * BR-RO-100/101: when the subdivision is RO-B, the locality (BT-37 / BT-52)
 * must come from the SECTOR-RO code list — "SECTOR1" through "SECTOR6" — and
 * "Bucuresti" is rejected. People write "Sector 1", "sectorul 1", "S1", so
 * those are normalised here rather than turned into a rule somebody has to
 * remember while typing an address.
 *
 * A Bucharest address with no sector at all is left exactly as entered. Picking
 * a sector on someone's behalf would put a wrong address on a fiscal document;
 * letting the validator say "this must be a SECTOR code" is the honest outcome.
 */
function cityName(city: string | null | undefined, subdivision: string): string {
  const raw = String(city ?? '').trim();
  if (!raw || subdivision.toUpperCase() !== 'RO-B') return raw;
  const m = raw.match(/(?:sector(?:ul)?\s*|^s)\s*([1-6])$/i);
  return m ? `SECTOR${m[1]}` : raw;
}

function postalAddress(street?: string, city?: string, county?: string, country?: string): string {
  if (!street && !city) return '';
  const sub = countySubdivision(county, country);
  const locality = cityName(city, sub);
  return `<cac:PostalAddress>` +
    (street ? `<cbc:StreetName>${escapeXml(street)}</cbc:StreetName>` : '') +
    (locality ? `<cbc:CityName>${escapeXml(locality)}</cbc:CityName>` : '') +
    (sub ? `<cbc:CountrySubentity>${escapeXml(sub)}</cbc:CountrySubentity>` : '') +
    `<cac:Country><cbc:IdentificationCode>${escapeXml(country || 'RO')}</cbc:IdentificationCode></cac:Country>` +
    `</cac:PostalAddress>`;
}

/**
 * What ANAF's validator would refuse in the two addresses, by field, empty when
 * nothing: a street and a city for both parties, a county code for a party in
 * Romania, and a sector for one in Bucharest.
 */
export function addressProblems(inv: InvoiceData): string[] {
  const party = (who: 'seller' | 'buyer') => {
    const country = (inv[`${who}_country`] || 'RO').toUpperCase();
    const sub = countySubdivision(inv[`${who}_county`], country);
    const city = cityName(inv[`${who}_city`], sub);
    const out: string[] = [];
    if (!inv[`${who}_address`]?.trim()) out.push(`${who}_address is missing`);
    if (!city) out.push(`${who}_city is missing`);
    if (country !== 'RO') return out;
    if (!sub) out.push(`${who}_county is missing`);
    else if (!/^RO-[A-Z]{1,2}$/.test(sub)) out.push(`${who}_county is not a county of Romania`);
    else if (sub === 'RO-B' && city && !/^SECTOR[1-6]$/.test(city)) out.push(`${who}_city must name the sector in Bucharest, "Sector 1" to "Sector 6"`);
    return out;
  };
  return [...party('seller'), ...party('buyer')];
}

/** What is missing about the VAT and the currency for ANAF to take the invoice, empty when nothing. */
export function vatProblems(inv: InvoiceData): string[] {
  const out: string[] = [];
  const regime = inv.vat_regime;
  if (regime === 'exempt' || regime === 'non_taxable') {
    if (!inv.vat_exemption_reason?.trim()) out.push('vat_exemption_reason must state the legal basis for charging no VAT');
    if ((inv.buyer_country || 'RO').toUpperCase() !== 'RO') {
      out.push('a supply without VAT to a buyer outside Romania (an export, an intra-Community supply or a service taxed abroad) is not filed in e-Factura');
    }
  }
  if (regime === 'reverse_charge' && (isPrivatePerson(inv) || !inv.buyer_cui?.trim())) {
    out.push('buyer_cui must be the tax code of a firm: a reverse charge names who pays the VAT');
  } else if (!inv.buyer_cui?.trim() && !isPrivatePerson(inv)) {
    out.push('buyer_cui is missing: a firm is named by its tax code; for a private person choose "Person" as the type of buyer');
  }
  if (inv.currency !== 'RON' && !((inv.exchange_rate ?? 0) > 0)) out.push('exchange_rate is missing: the VAT is stated in lei too');
  return out;
}

export function generateUBLXML(invoice: InvoiceData): string {
  const lines = invoice.lines;

  // Escaped once, used everywhere: the currency is interpolated into ATTRIBUTE
  // positions (`currencyID="…"`) all over the document, and it is caller-
  // controlled — a `"/><…` value was an XML injection into a fiscal document
  // until the schema constrained it to three letters and this escape was added.
  const currency = escapeXml(invoice.currency);

  const regime = invoice.vat_regime;
  // Category O is only for a seller without a VAT number, and forbids the buyer's too (BR-O-02).
  const registered = regime !== 'not_registered';
  const buyerVat = buyerVatId(invoice);
  const buyerCode = invoice.buyer_cui?.trim() || (isPrivatePerson(invoice) ? NO_TAX_CODE : '');

  // In another currency, the VAT total is stated in lei as well (BR-RO-030).
  const foreign = invoice.currency !== 'RON';

  // Group VAT by rate
  const vatGroups = new Map<number, { taxable: number; vat: number }>();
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
          ${percent === undefined ? '' : `<cbc:Percent>${percent}</cbc:Percent>`}
          ${REASON_CODES[id] ? `<cbc:TaxExemptionReasonCode>${REASON_CODES[id]}</cbc:TaxExemptionReasonCode>` : ''}
          ${why && !chargesVat(regime) ? `<cbc:TaxExemptionReason>${escapeXml(why)}</cbc:TaxExemptionReason>` : ''}
          <cac:TaxScheme>
            <cbc:ID>VAT</cbc:ID>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>`;
  })
    .join('\n');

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
          ${percent === undefined ? '' : `<cbc:Percent>${percent}</cbc:Percent>`}
          <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
        </cac:ClassifiedTaxCategory>
      </cac:Item>
      <cac:Price>
        <cbc:PriceAmount currencyID="${currency}">${price(line.unit_price)}</cbc:PriceAmount>
      </cac:Price>
    </cac:InvoiceLine>`;
  }).join('\n');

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
  ${invoice.due_date ? `<cbc:DueDate>${formatDate(invoice.due_date)}</cbc:DueDate>` : ''}
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  ${regime === 'vat_on_collection' ? '<cbc:Note>TVA la încasare</cbc:Note>' : ''}
  <cbc:DocumentCurrencyCode>${currency}</cbc:DocumentCurrencyCode>
  ${foreign ? '<cbc:TaxCurrencyCode>RON</cbc:TaxCurrencyCode>' : ''}
  ${invoice.corrects_number ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${escapeXml(invoice.corrects_number)}</cbc:ID>${invoice.corrects_date ? `<cbc:IssueDate>${formatDate(invoice.corrects_date)}</cbc:IssueDate>` : ''}</cac:InvoiceDocumentReference></cac:BillingReference>` : ''}

  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName>
        <cbc:Name>${escapeXml(invoice.seller_name)}</cbc:Name>
      </cac:PartyName>
      ${postalAddress(invoice.seller_address, invoice.seller_city, invoice.seller_county, invoice.seller_country)}
      ${registered ? `<cac:PartyTaxScheme><cbc:CompanyID>${escapeXml(vatId(invoice.seller_cui, invoice.seller_country))}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ''}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(invoice.seller_name)}</cbc:RegistrationName>
        <cbc:CompanyID>${escapeXml(registered ? invoice.seller_cui : invoice.seller_cui.replace(/^\s*RO\s*/i, ''))}</cbc:CompanyID>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>

  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyName>
        <cbc:Name>${escapeXml(invoice.buyer_name)}</cbc:Name>
      </cac:PartyName>
      ${postalAddress(invoice.buyer_address, invoice.buyer_city, invoice.buyer_county, invoice.buyer_country)}
      ${buyerVat ? `<cac:PartyTaxScheme><cbc:CompanyID>${escapeXml(buyerVat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ''}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(invoice.buyer_name)}</cbc:RegistrationName>
        ${buyerCode ? `<cbc:CompanyID>${escapeXml(buyerCode)}</cbc:CompanyID>` : ''}
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>

  ${invoice.seller_iban ? `<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>${escapeXml(invoice.seller_iban.replace(/\s+/g, ''))}</cbc:ID><cbc:Name>${escapeXml(invoice.seller_name)}</cbc:Name></cac:PayeeFinancialAccount></cac:PaymentMeans>` : ''}

  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${currency}">${invoice.vat_total.toFixed(2)}</cbc:TaxAmount>
    ${taxSubtotals}
  </cac:TaxTotal>
  ${foreign ? `<cac:TaxTotal><cbc:TaxAmount currencyID="RON">${round2(invoice.vat_total * (invoice.exchange_rate ?? 0)).toFixed(2)}</cbc:TaxAmount></cac:TaxTotal>` : ''}

  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${currency}">${invoice.subtotal.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${currency}">${invoice.subtotal.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${currency}">${invoice.total.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${currency}">${invoice.total.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

  ${invoiceLines}
</Invoice>`;
}
