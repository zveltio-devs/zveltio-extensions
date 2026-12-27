/**
 * The currency is caller-controlled and lands in XML attribute positions all
 * over the document. Before the escape (and the three-letter schema
 * constraint), a `" /><…` currency value was an XML injection into a fiscal
 * document — measured through POST / + /:id/generate-xml: the marker string
 * came back verbatim in the generated UBL.
 *
 * Unit-level, no database: the generator is a pure function of InvoiceData.
 */
import { describe, expect, it } from 'bun:test';
import { generateUBLXML, vatProblems } from './ubl-generator';

const base = {
  invoice_number: 'INV-1',
  invoice_date: '2026-09-08',
  seller_name: 'Seller',
  seller_cui: '12345678',
  buyer_name: 'Buyer',
  lines: [
    { description: 'Work', quantity: 1, unit: 'H87', unit_price: 100, vat_rate: 19, vat_amount: 19, line_total: 119 },
  ],
  subtotal: 100,
  vat_total: 19,
  total: 119,
};

describe('ubl-generator — currency is escaped everywhere it appears', () => {
  it('does not pass an injection through, even if a poisoned row reaches it', () => {
    const evil = 'RON"/><cbc:ID>INJECTED</cbc:ID><cbc:X x="';
    const xml = generateUBLXML({ ...base, currency: evil });
    // The MARKUP is neutralised: no live element from the payload survives.
    // (Escaping cannot remove the text "INJECTED" itself — `&lt;cbc:ID&gt;`
    // still contains it — so assert on the tag form, not the word.)
    expect(xml).not.toContain('<cbc:ID>INJECTED</cbc:ID>');
    expect(xml).not.toContain(evil);
    expect(xml).toContain('&quot;');
  });

  it('keeps a normal ISO code exactly as given', () => {
    const xml = generateUBLXML({ ...base, currency: 'EUR' });
    expect(xml).toContain('currencyID="EUR"');
    expect(xml).toContain('<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>');
  });
});

// What ANAF's own rules (EN 16931 1.3.17, CIUS-RO 1.0.9) ask of each regime; every shape below was run through them.
describe('ubl-generator: VAT regimes', () => {
  const free = { ...base, currency: 'RON', buyer_cui: '14399840', seller_cui: 'RO18547290', lines: [{ ...base.lines[0], vat_amount: 0, line_total: 100 }], vat_total: 0, total: 100 };
  const categories = (xml: string) => [...xml.matchAll(/<cac:(?:Classified)?TaxCategory>\s*<cbc:ID>(\w+)<\/cbc:ID>\s*(?:<cbc:Percent>(\d+))?/g)].map((m) => [m[1], m[2]]);

  it('a seller not registered for VAT: category O, no rate and no VAT number of either party', () => {
    const xml = generateUBLXML({ ...free, vat_regime: 'not_registered', vat_exemption_reason: 'art. 310' });
    expect(categories(xml)).toEqual([['O', undefined], ['O', undefined]]);
    expect(xml).toContain('VATEX-EU-O');
    expect(xml).not.toContain('PartyTaxScheme');
    expect(xml).toContain('<cbc:CompanyID>18547290</cbc:CompanyID>');
  });

  it('reverse charge is AE, an exemption E with its reason, both at 0', () => {
    expect(categories(generateUBLXML({ ...free, vat_regime: 'reverse_charge' }))).toEqual([['AE', '0'], ['AE', '0']]);
    const xml = generateUBLXML({ ...free, vat_regime: 'exempt', vat_exemption_reason: 'art. 292' });
    expect(categories(xml)).toEqual([['E', '0'], ['E', '0']]);
    expect(xml).toContain('<cbc:TaxExemptionReason>art. 292</cbc:TaxExemptionReason>');
  });

  it('VAT on collection charges VAT and says so', () => {
    const xml = generateUBLXML({ ...base, currency: 'RON', vat_regime: 'vat_on_collection' });
    expect(xml).toContain('<cbc:Note>TVA la încasare</cbc:Note>');
    expect(categories(xml)[0]).toEqual(['S', '19']);
  });

  it('states the VAT in lei too for another currency, and the account the buyer pays into', () => {
    const xml = generateUBLXML({ ...base, currency: 'EUR', exchange_rate: 5.09, seller_iban: 'RO49 AAAA 1B31 0075 9384 0000' });
    expect(xml).toContain('<cbc:TaxCurrencyCode>RON</cbc:TaxCurrencyCode>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="RON">96.71</cbc:TaxAmount>');
    expect(xml).toContain('<cac:PayeeFinancialAccount><cbc:ID>RO49AAAA1B31007593840000</cbc:ID>');
  });

  it('takes a county by its code alone', () => {
    expect(generateUBLXML({ ...base, currency: 'RON', seller_address: 'Str. 1', seller_city: 'Cluj', seller_county: 'cj' })).toContain('<cbc:CountrySubentity>RO-CJ<');
  });

  it("a foreign buyer's VAT number keeps its own country", () => {
    const vat = (buyer_cui: string, buyer_country: string) => generateUBLXML({ ...base, currency: 'RON', buyer_cui, buyer_country }).match(/AccountingCustomerParty>[\s\S]*?<cac:PartyTaxScheme><cbc:CompanyID>([^<]+)/)?.[1];
    expect([vat('DE129273398', 'DE'), vat('129273398', 'DE'), vat('RO14399840', 'RO'), vat('094259216', 'GR')]).toEqual(['DE129273398', 'DE129273398', 'RO14399840', 'EL094259216']);
  });

  it('a private person without a code is thirteen zeros, and never a VAT number', () => {
    const party = (extra: object) => generateUBLXML({ ...base, currency: 'RON', ...extra }).match(/<cac:AccountingCustomerParty>[\s\S]*<\/cac:AccountingCustomerParty>/)![0];
    const none = party({ buyer_type: 'individual', buyer_cui: undefined });
    expect(none).toContain('<cbc:CompanyID>0000000000000</cbc:CompanyID>');
    expect(none).not.toContain('PartyTaxScheme');
    expect(party({ buyer_cui: '1800101221144' })).not.toContain('PartyTaxScheme');
    // A Romanian firm that is not registered for VAT: its code carries no "RO".
    expect(party({ buyer_cui: '14399840', buyer_country: 'RO' })).not.toContain('PartyTaxScheme');
    expect(party({ buyer_cui: '14399840', buyer_country: 'RO', vat_regime: 'reverse_charge' })).toContain('<cbc:CompanyID>RO14399840<');
  });

  it('a firm must have a tax code, and a reverse charge must have a firm', () => {
    expect(vatProblems({ ...base, currency: 'RON', buyer_cui: undefined })).toHaveLength(1);
    expect(vatProblems({ ...base, currency: 'RON', buyer_cui: undefined, buyer_type: 'individual' })).toEqual([]);
    expect(vatProblems({ ...free, vat_regime: 'reverse_charge', buyer_cui: undefined, buyer_type: 'individual' })).toHaveLength(1);
  });

  it('names the invoice it corrects', () => {
    expect(generateUBLXML({ ...base, currency: 'RON', corrects_number: 'F-1', corrects_date: '2026-11-01' })).toContain('<cac:InvoiceDocumentReference><cbc:ID>F-1</cbc:ID><cbc:IssueDate>2026-11-01</cbc:IssueDate>');
  });
});
