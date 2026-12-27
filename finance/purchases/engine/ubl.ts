// A supplier's invoice as its e-Factura states it (UBL 2.1, CIUS-RO). It reads
// what the supplier wrote and computes nothing over it: the VAT a buyer deducts
// is the VAT on the invoice, cents included.
import { Unreadable } from './archive.js';
import { all, type Node, parseXml, text } from './xml.js';

export interface ReadLine {
  description: string;
  item_code: string | null;
  quantity: number;
  unit: string | null;
  unit_price: number;
  vat_category: string | null;
  vat_rate: number;
  net_amount: number;
}

export interface ReadSupplier {
  name: string;
  /** As `masterdata` keeps it: a Romanian code without `RO`. Null when the invoice states none that is valid. */
  tax_id: string | null;
  vat_payer: boolean;
  registration_no: string | null;
  address: string | null;
  city: string | null;
  county: string | null;
  country: string;
  iban: string | null;
  email: string | null;
  phone: string | null;
}

export interface ReadInvoice {
  supplier: ReadSupplier;
  lines: ReadLine[];
  head: {
    doc_type: 'invoice' | 'credit_note';
    number: string;
    issue_date: string;
    due_date: string | null;
    vat_date: string | null;
    vat_on_collection: boolean;
    currency: string;
    subtotal: number;
    vat_total: number;
    vat_total_ron: number | null;
    total: number;
    prepaid: number;
    payable: number;
    vat_breakdown: { category: string | null; rate: number; base: number; vat: number; reason: string | null }[];
    buyer_name: string | null;
    buyer_tax_id: string | null;
    order_ref: string | null;
    original_ref: string | null;
    payment_ref: string | null;
    notes: string | null;
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** A Romanian tax code's check digit, as `partners.tax_id` checks it. */
export function isCui(digits: string): boolean {
  if (!/^\d{2,10}$/.test(digits) || Number(digits) === 0) return false;
  const padded = digits.slice(0, -1).padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(padded[i]) * Number('753217532'[i]);
  return ((sum * 10) % 11) % 10 === Number(digits.slice(-1));
}

/** A tax code as `masterdata` keeps it, or null when it would refuse it. */
export function taxId(raw: string | null | undefined, country = 'RO'): string | null {
  const code = String(raw ?? '').toUpperCase().replace(/[\s.-]/g, '');
  const digits = code.replace(/^RO/, '');
  if (country === 'RO') return isCui(digits) ? digits : null;
  const foreign = /^[A-Z]{2}/.test(code) ? code : `${country}${code}`;
  return !foreign.startsWith('RO') && /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(foreign) ? foreign : null;
}

function amount(node: Node | undefined, path: string): number | null {
  const t = text(node, path);
  if (t === null) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Unreadable(`${path} is not a number: "${t.slice(0, 40)}".`);
  return n;
}

function date(node: Node, path: string): string | null {
  const t = text(node, path);
  if (t === null) return null;
  // A zone may follow the date (`2026-12-27+02:00`); the day is the one written.
  const day = /^\d{4}-\d{2}-\d{2}/.exec(t)?.[0];
  if (!day || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Unreadable(`${path} is not a date: "${t.slice(0, 40)}".`);
  }
  return day;
}

function supplierOf(party: Node | undefined, root: Node): ReadSupplier {
  const name = text(party, 'PartyLegalEntity/RegistrationName') ?? text(party, 'PartyName/Name');
  if (!name) throw new Unreadable('The invoice does not name its supplier.');
  const country = (text(party, 'PostalAddress/Country/IdentificationCode') ?? 'RO').toUpperCase();
  const schemes = all(party, 'PartyTaxScheme');
  const vat = schemes.filter((s) => text(s, 'TaxScheme/ID') === 'VAT').map((s) => text(s, 'CompanyID'));
  // A firm not registered for VAT has its code under another scheme, or as its legal identifier.
  const legal = text(party, 'PartyLegalEntity/CompanyID');
  const others = [...schemes.map((s) => text(s, 'CompanyID')), legal, text(party, 'PartyIdentification/ID')];
  return {
    name,
    tax_id: [...vat, ...others].map((c) => taxId(c, country)).find(Boolean) ?? null,
    vat_payer: vat.some((c) => c && (country !== 'RO' || /^\s*RO/i.test(c))),
    registration_no: legal && /^[JFC]\s*\d/i.test(legal) ? legal : null,
    address: [text(party, 'PostalAddress/StreetName'), text(party, 'PostalAddress/AdditionalStreetName')].filter(Boolean).join(', ') || null,
    city: text(party, 'PostalAddress/CityName'),
    county: text(party, 'PostalAddress/CountrySubentity')?.replace(/^RO-/i, '') ?? null,
    country: /^[A-Z]{2}$/.test(country) ? country : 'RO',
    iban: text(root, 'PaymentMeans/PayeeFinancialAccount/ID')?.replace(/\s/g, '') ?? null,
    email: text(party, 'Contact/ElectronicMail'),
    phone: text(party, 'Contact/Telephone'),
  };
}

export function readInvoice(xml: string): ReadInvoice {
  const root = parseXml(xml);
  if (root.name !== 'Invoice' && root.name !== 'CreditNote') throw new Unreadable(`This is not an invoice but "${root.name}".`);
  const need = <T>(value: T | null, what: string): T => {
    if (value === null) throw new Unreadable(`The invoice states no ${what}.`);
    return value;
  };
  const credit = root.name === 'CreditNote' || text(root, 'InvoiceTypeCode') === '381';
  // A credit note lists what it gives back as positive amounts; kept negative, so what a supplier is owed is a sum.
  const signed = (x: number) => (credit && x !== 0 ? -x : x);
  const currency = need(text(root, 'DocumentCurrencyCode'), 'currency').toUpperCase();

  const totals = all(root, 'LegalMonetaryTotal')[0];
  const total = need(amount(totals, 'TaxInclusiveAmount'), 'total');
  const taxes = all(root, 'TaxTotal');
  const inCurrency = (c: string) => taxes.find((t) => all(t, 'TaxAmount')[0]?.attrs.currencyID?.toUpperCase() === c);
  const tax = inCurrency(currency) ?? taxes[0];
  const vat = amount(tax, 'TaxAmount') ?? 0;
  const prepaid = amount(totals, 'PrepaidAmount') ?? 0;

  const lines = all(root, root.name === 'CreditNote' ? 'CreditNoteLine' : 'InvoiceLine').map((l): ReadLine => {
    const quantities = all(l, root.name === 'CreditNote' ? 'CreditedQuantity' : 'InvoicedQuantity');
    const name = text(l, 'Item/Name');
    const more = text(l, 'Item/Description');
    return {
      description: [name, more === name ? null : more].filter(Boolean).join(': ') || '-',
      item_code: text(l, 'Item/SellersItemIdentification/ID') ?? text(l, 'Item/StandardItemIdentification/ID'),
      quantity: signed(amount(l, quantities[0]?.name ?? 'InvoicedQuantity') ?? 1),
      unit: quantities[0]?.attrs.unitCode ?? null,
      // The price may be for several units (`BaseQuantity`).
      unit_price: (amount(l, 'Price/PriceAmount') ?? 0) / (amount(l, 'Price/BaseQuantity') || 1),
      vat_category: text(l, 'Item/ClassifiedTaxCategory/ID'),
      vat_rate: amount(l, 'Item/ClassifiedTaxCategory/Percent') ?? 0,
      net_amount: signed(need(amount(l, 'LineExtensionAmount'), 'amount on a line')),
    };
  });
  const buyer = all(root, 'AccountingCustomerParty/Party')[0];

  return {
    supplier: supplierOf(all(root, 'AccountingSupplierParty/Party')[0], root),
    lines,
    head: {
      doc_type: credit ? 'credit_note' : 'invoice',
      number: need(text(root, 'ID'), 'number'),
      issue_date: need(date(root, 'IssueDate'), 'date'),
      due_date: date(root, 'DueDate') ?? date(root, 'PaymentMeans/PaymentDueDate'),
      vat_date: date(root, 'TaxPointDate'),
      // 432: the VAT falls due when the invoice is paid (VAT on collection).
      vat_on_collection: text(root, 'InvoicePeriod/DescriptionCode') === '432',
      currency,
      subtotal: signed(amount(totals, 'TaxExclusiveAmount') ?? round2(total - vat)),
      vat_total: signed(vat),
      vat_total_ron: currency === 'RON' ? null : ((x) => (x === null ? null : signed(x)))(amount(inCurrency('RON'), 'TaxAmount')),
      total: signed(total),
      prepaid: signed(prepaid),
      payable: signed(amount(totals, 'PayableAmount') ?? round2(total - prepaid)),
      vat_breakdown: all(tax, 'TaxSubtotal').map((s) => ({
        category: text(s, 'TaxCategory/ID'),
        rate: amount(s, 'TaxCategory/Percent') ?? 0,
        base: signed(amount(s, 'TaxableAmount') ?? 0),
        vat: signed(amount(s, 'TaxAmount') ?? 0),
        reason: text(s, 'TaxCategory/TaxExemptionReason') ?? text(s, 'TaxCategory/TaxExemptionReasonCode'),
      })),
      buyer_name: text(buyer, 'PartyLegalEntity/RegistrationName') ?? text(buyer, 'PartyName/Name'),
      buyer_tax_id: text(buyer, 'PartyTaxScheme/CompanyID') ?? text(buyer, 'PartyLegalEntity/CompanyID'),
      order_ref: text(root, 'OrderReference/ID'),
      original_ref: text(root, 'BillingReference/InvoiceDocumentReference/ID'),
      payment_ref: text(root, 'PaymentMeans/PaymentID'),
      notes: all(root, 'Note').map((n) => n.text.trim()).filter(Boolean).join('\n') || null,
    },
  };
}
