// The D406 file itself: ANAF's SAF-T schema 2.4.9, in its order of elements.
// Three files come from it: what is reported each month or quarter, the assets of
// a year, and the stocks ANAF asks for. Each leaves empty what is the others'.
import { type Amount, type Balance, type Books, type Invoice, type Party, type Product, type Tax, total } from './books.js';
import type { AssetBooks, StockBooks } from './registers.js';
import { MOVEMENTS, NO_TAX, TAX_CODES, UNIT_NAMES, countyCode, natureOf } from './codes.js';

const NAMESPACE = 'mfp:anaf:dgti:d406:declaratie:v1';

export interface Company {
  cui: string;
  name: string;
  address: string;
  city: string;
  county: string;
  country: string;
  first_name: string;
  last_name: string;
  phone: string;
  email?: string;
  iban?: string;
  /** `TaxAccountingBasis`: the chart the books are kept by. */
  basis?: string;
}

// Only what XML 1.0 allows, and no line breaks: a description is one line in the file.
const clean = (v: unknown) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string);

type Node = string | false | undefined | null | Node[];
const flat = (n: Node): string => (Array.isArray(n) ? n.map(flat).join('') : n || '');
/** An element that holds others. */
const el = (name: string, ...inner: Node[]) => `<${name}>${flat(inner)}</${name}>`;
/** An element that holds text, at most `max` characters of it; `or` stands where there is none. */
const tx = (name: string, value: unknown, max: number, or = '-') => `<${name}>${esc([...(clean(value) || or)].slice(0, max).join('').trim())}</${name}>`;
const optional = (name: string, value: unknown, max: number) => clean(value) && tx(name, value, max);

const CODE = 9;
const SHORT = 18;
const MIDDLE1 = 35;
const MIDDLE2 = 70;
const LONG = 256;

const lei = (c: number) => (c / 100).toFixed(2);
const num = (name: string, value: string | number) => `<${name}>${value}</${name}>`;

const amount = (name: string, a: Amount) =>
  el(
    name,
    num('Amount', lei(a.lei)),
    num('CurrencyCode', a.currency ?? 'RON'),
    num('CurrencyAmount', lei(a.foreign ?? a.lei)),
    a.foreign ? num('ExchangeRate', (a.lei / a.foreign).toFixed(4)) : '',
  );

const tax = (t: Tax, name = 'TaxInformation') =>
  el(
    name,
    num('TaxType', t.code === NO_TAX ? '000' : '300'),
    num('TaxCode', t.code),
    t.code !== NO_TAX && t.base !== 0 && [num('TaxPercentage', TAX_CODES[t.code]?.[0] ?? 0), num('TaxBase', lei(t.base))],
    amount('TaxAmount', { lei: t.amount }),
  );

/** A balance on the side it stands; none stands where the account's nature puts it. */
const balance = (which: 'Opening' | 'Closing', v: number, credit: boolean) =>
  v > 0 || (v === 0 && !credit) ? num(`${which}DebitBalance`, lei(v)) : num(`${which}CreditBalance`, lei(-v));
const balances = (b: Balance, credit: boolean) => [balance('Opening', b.opening, credit), balance('Closing', b.closing, credit)];

const address = (name: string, a: { street?: string; city?: string; county?: string; country: string }) =>
  el(name, optional('StreetName', a.street, MIDDLE2), tx('City', a.city, MIDDLE1), a.country === 'RO' && countyCode(a.county) && num('Region', countyCode(a.county)), num('Country', a.country === 'EL' ? 'GR' : a.country));

const partner = (list: 'Customer' | 'Supplier', p: Party & Balance) =>
  el(
    list,
    el('CompanyStructure', tx('RegistrationNumber', p.code, MIDDLE1), tx('Name', p.name, LONG), address('Address', p)),
    tx(`${list}ID`, p.code, MIDDLE1),
    tx('AccountID', p.account, MIDDLE2),
    balances(p, list === 'Supplier'),
  );

const invoice = (i: Invoice, side: 'C' | 'D') => {
  const totals = new Map<string, Tax>();
  for (const { tax: t } of i.lines) {
    const had = totals.get(t.code) ?? { code: t.code, base: 0, amount: 0 };
    totals.set(t.code, { code: t.code, base: total([had.base, t.base]), amount: total([had.amount, t.amount]) });
  }
  const who = side === 'C' ? 'Customer' : 'Supplier';
  return el(
    'Invoice',
    tx('InvoiceNo', i.number, MIDDLE2),
    el(`${who}Info`, tx(`${who}ID`, i.party.code, MIDDLE1), address('BillingAddress', i.party)),
    tx('AccountID', i.account, MIDDLE2),
    num('InvoiceDate', i.date),
    num('InvoiceType', i.type),
    num('SelfBillingIndicator', '0'),
    num('GLPostingDate', i.posted),
    tx('TransactionID', i.entry, MIDDLE2),
    i.lines.map((l, k) =>
      el(
        'InvoiceLine',
        num('LineNumber', k + 1),
        tx('AccountID', l.account, MIDDLE2),
        num('GoodsServicesID', l.goods ? '01' : '02'),
        optional('ProductCode', l.product, MIDDLE2),
        num('Quantity', Number(l.quantity.toFixed(6))),
        num('InvoiceUOM', l.unit),
        num('UOMToUOMBaseConversionFactor', 1),
        num('UnitPrice', lei(l.quantity ? l.amount.lei / l.quantity : l.amount.lei)),
        num('TaxPointDate', i.taxPoint),
        i.type === '381' && i.corrects && el('References', el('CreditNote', tx('Reference', i.corrects, MIDDLE1))),
        tx('Description', l.description, LONG),
        amount('InvoiceLineAmount', l.amount),
        num('DebitCreditIndicator', side),
        tax(l.tax),
      ),
    ),
    el('InvoiceDocumentTotals', [...totals.values()].map((t) => tax(t, 'TaxInformationTotals')), num('NetTotal', lei(i.net)), num('GrossTotal', lei(i.gross))),
  );
};

const totals = (count: number, debit: number, credit: number) => [num('NumberOfEntries', count), num('TotalDebit', lei(debit)), num('TotalCredit', lei(credit))];
const sum = <T>(list: T[], of: (x: T) => number) => total(list.map(of));

/** What the file reports: a month (L), a quarter (T), the assets of a year (A), or the stocks ANAF asked for (C). */
export type Report = 'L' | 'T' | 'A' | 'C';
export interface Made {
  company: Company;
  from: string;
  to: string;
  created: string;
}

const header = ({ company: c, from, to, created }: Made, report: Report) =>
  el(
    'Header',
    num('AuditFileVersion', '2.0'),
    num('AuditFileCountry', 'RO'),
    countyCode(c.county) && num('AuditFileRegion', countyCode(c.county)),
    num('AuditFileDateCreated', created),
    num('SoftwareCompanyName', 'Zveltio'),
    num('SoftwareID', 'Zveltio'),
    num('SoftwareVersion', '3.0'),
    el(
      'Company',
      tx('RegistrationNumber', c.cui, MIDDLE1),
      tx('Name', c.name, LONG),
      address('Address', { street: c.address, city: c.city, county: c.county, country: c.country }),
      el('Contact', el('ContactPerson', tx('FirstName', c.first_name, MIDDLE1), tx('LastName', c.last_name, MIDDLE2)), tx('Telephone', c.phone, SHORT), optional('Email', c.email, MIDDLE2)),
      el('BankAccount', c.iban ? num('IBANNumber', c.iban) : num('BankAccountNumber', 'Fara cont bancar')),
    ),
    num('DefaultCurrencyCode', 'RON'),
    el('SelectionCriteria', num('SelectionStartDate', from), num('SelectionEndDate', to)),
    num('HeaderComment', report),
    num('SegmentIndex', 1),
    num('TotalSegmentsInsequence', 1),
    num('TaxAccountingBasis', c.basis ?? 'A'),
  );

const ledgerAccounts = (list: Books['accounts']) =>
  el(
    'GeneralLedgerAccounts',
    list.map((a) => el('Account', tx('AccountID', a.account, MIDDLE2), tx('AccountDescription', a.name, LONG), num('AccountType', a.nature), balances(a, natureOf('', a.type) === 'Pasiv'))),
  );

const NO_TAX_NAME = 'Fără relevanță pentru taxe';
const taxEntry = (type: string, description: string, list: string[]) =>
  list.length > 0 &&
  el(
    'TaxTableEntry',
    num('TaxType', type),
    tx('Description', description, LONG),
    list.map((x) => el('TaxCodeDetails', num('TaxCode', x), tx('Description', TAX_CODES[x]?.[1] ?? description, LONG), num('TaxPercentage', TAX_CODES[x]?.[0] ?? 0), num('BaseRate', 1), num('Country', 'RO'))),
  );

const unitTable = (units: Iterable<string>) => el('UOMTable', [...new Set(units)].sort().map((u) => el('UOMTableEntry', num('UnitOfMeasure', u), tx('Description', UNIT_NAMES[u], LONG))));

const productTable = (list: Product[]) =>
  el(
    'Products',
    list.map((p) =>
      el(
        'Product',
        tx('ProductCode', p.code, MIDDLE2),
        num('GoodsServicesID', p.goods ? '01' : '02'),
        tx('Description', p.name, LONG),
        num('ProductCommodityCode', p.nc ?? '0'),
        num('UOMBase', p.unit),
        num('UOMStandard', p.unit),
        num('UOMToUOMBaseConversionFactor', 1),
      ),
    ),
  );

const auditFile = (...body: string[]) => `<?xml version="1.0" encoding="UTF-8"?>\n<AuditFile xmlns="${NAMESPACE}">${body.join('\n')}</AuditFile>\n`;

export function d406Xml(o: Made & { quarterly: boolean; books: Books }): string {
  const { books: b } = o;
  const entries = b.journals.flatMap((j) => j.entries);
  const codes = new Set([...entries.flatMap((t) => t.lines.flatMap((l) => l.taxes)), ...[...b.sales, ...b.purchases].flatMap((i) => i.lines.map((l) => l.tax))].map((t) => t.code));
  codes.add(NO_TAX);
  const units = [...b.products.map((p) => p.unit), ...[...b.sales, ...b.purchases].flatMap((i) => i.lines.map((l) => l.unit))];
  const side = (s: 'D' | 'C') => sum(entries, (t) => sum(t.lines, (l) => (l.side === s ? l.amount.lei : 0)));
  const paid = (s: 'D' | 'C') => sum(b.payments, (p) => sum(p.lines, (l) => (l.side === s ? l.amount.lei : 0)));
  const vat = [...codes].filter((x) => x !== NO_TAX).sort();
  let record = 0;

  const body = [
    header(o, o.quarterly ? 'T' : 'L'),
    el(
      'MasterFiles',
      ledgerAccounts(b.accounts),
      el('Customers', b.customers.map((p) => partner('Customer', p))),
      el('Suppliers', b.suppliers.map((p) => partner('Supplier', p))),
      el('TaxTable', taxEntry('000', NO_TAX_NAME, [NO_TAX]), taxEntry('300', 'Taxa pe valoarea adăugată', vat)),
      unitTable(units),
      el('AnalysisTypeTable'),
      el('MovementTypeTable'),
      productTable(b.products),
      el('Owners'),
      el('Assets'),
    ),
    el(
      'GeneralLedgerEntries',
      totals(entries.length, side('D'), side('C')),
      b.journals.map((j) =>
        el(
          'Journal',
          num('JournalID', j.id),
          tx('Description', j.name, LONG),
          num('Type', j.id),
          j.entries.map((t) =>
            el(
              'Transaction',
              tx('TransactionID', t.id, MIDDLE2),
              num('Period', Number(t.date.slice(5, 7))),
              num('PeriodYear', t.date.slice(0, 4)),
              num('TransactionDate', t.date),
              tx('Description', t.description, LONG),
              num('SystemEntryDate', t.entered),
              num('GLPostingDate', t.date),
              tx('CustomerID', t.customer, MIDDLE1),
              tx('SupplierID', t.supplier, MIDDLE1),
              t.lines.map((l) =>
                el(
                  'TransactionLine',
                  num('RecordID', ++record),
                  tx('AccountID', l.account, MIDDLE2),
                  optional('SourceDocumentID', l.document, MIDDLE1),
                  tx('CustomerID', l.customer, MIDDLE1),
                  tx('SupplierID', l.supplier, MIDDLE1),
                  tx('Description', l.description, LONG),
                  amount(l.side === 'D' ? 'DebitAmount' : 'CreditAmount', l.amount),
                  l.taxes.map((x) => tax(x)),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    el(
      'SourceDocuments',
      el('SalesInvoices', totals(b.sales.length, 0, sum(b.sales, (i) => i.net)), b.sales.map((i) => invoice(i, 'C'))),
      el('PurchaseInvoices', totals(b.purchases.length, sum(b.purchases, (i) => i.net), 0), b.purchases.map((i) => invoice(i, 'D'))),
      el(
        'Payments',
        totals(b.payments.length, paid('D'), paid('C')),
        b.payments.map((p) =>
          el(
            'Payment',
            tx('PaymentRefNo', p.reference, MIDDLE1),
            tx('TransactionID', p.entry, MIDDLE2),
            num('TransactionDate', p.date),
            num('PaymentMethod', p.method),
            tx('Description', p.description, LONG),
            p.lines.map((l, k) =>
              el(
                'PaymentLine',
                num('LineNumber', k + 1),
                optional('SourceDocumentID', l.document, MIDDLE1),
                tx('AccountID', l.account, MIDDLE2),
                tx('CustomerID', l.customer, MIDDLE1),
                tx('SupplierID', l.supplier, MIDDLE1),
                num('DebitCreditIndicator', l.side),
                amount('PaymentLineAmount', l.amount),
                tax({ code: NO_TAX, base: 0, amount: 0 }),
              ),
            ),
            el('PaymentSettlement', num('PaymentMechanism', p.mechanism)),
          ),
        ),
      ),
      el('MovementOfGoods'),
    ),
  ];
  return auditFile(...body);
}

/** Sections of the other files, which ANAF's validator asks for even so. */
const empty = (...names: string[]) => names.map((n) => el(n));

/** The assets of a year: what each is worth, and what happened to it. */
export function assetsXml(o: Made & { books: AssetBooks }): string {
  const { accounts, assets, moves } = o.books;
  return auditFile(
    header(o, 'A'),
    el(
      'MasterFiles',
      ledgerAccounts(accounts),
      empty('Customers', 'Suppliers', 'TaxTable', 'UOMTable', 'AnalysisTypeTable', 'MovementTypeTable', 'Products', 'Owners'),
      el(
        'Assets',
        assets.map((a) =>
          el(
            'Asset',
            tx('AssetID', a.code, MIDDLE1),
            tx('AccountID', a.account, MIDDLE2),
            tx('Description', a.name, LONG),
            num('DateOfAcquisition', a.acquired),
            num('StartUpDate', a.acquired),
            el(
              'Valuations',
              el(
                'Valuation',
                num('AssetValuationType', VALUATION),
                tx('ValuationClass', a.group, SHORT),
                num('AcquisitionAndProductionCostsBegin', lei(a.costBegin)),
                num('AcquisitionAndProductionCostsEnd', lei(a.costEnd)),
                num('InvestmentSupport', lei(0)),
                num('AssetLifeYear', a.years),
                num('AssetAddition', lei(a.added)),
                num('Transfers', lei(0)),
                num('AssetDisposal', lei(a.disposed)),
                num('BookValueBegin', lei(a.begin)),
                tx('DepreciationMethod', a.method, MIDDLE1),
                num('DepreciationPercentage', (100 / a.years).toFixed(2)),
                num('DepreciationForPeriod', lei(a.depreciation)),
                num('AppreciationForPeriod', lei(a.up)),
                el(
                  'ExtraordinaryDepreciationsForPeriod',
                  el('ExtraordinaryDepreciationForPeriod', tx('ExtraordinaryDepreciationMethod', a.down ? 'reevaluare' : '0', MIDDLE1), num('ExtraordinaryDepreciationAmountForPeriod', lei(a.down))),
                ),
                num('AccumulatedDepreciation', lei(a.accumulated)),
                num('BookValueEnd', lei(a.end)),
              ),
            ),
          ),
        ),
      ),
    ),
    el('GeneralLedgerEntries'),
    el(
      'SourceDocuments',
      empty('SalesInvoices', 'PurchaseInvoices', 'Payments', 'MovementOfGoods'),
      el(
        'AssetTransactions',
        num('NumberOfAssetTransactions', moves.length),
        moves.map((m) =>
          el(
            'AssetTransaction',
            tx('AssetTransactionID', m.id, MIDDLE2),
            tx('AssetID', m.asset, MIDDLE1),
            num('AssetTransactionType', m.type),
            tx('Description', m.description, LONG),
            num('AssetTransactionDate', m.date),
            tx('TransactionID', m.entry, MIDDLE2, '0'),
            el(
              'AssetTransactionValuations',
              el(
                'AssetTransactionValuation',
                num('AssetValuationType', VALUATION),
                num('AcquisitionAndProductionCostsOnTransaction', lei(m.cost)),
                num('BookValueOnTransaction', lei(m.book)),
                num('AssetTransactionAmount', lei(m.amount)),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
const VALUATION = 'contabil';

/** The stocks of a period, by warehouse, and each movement of them. */
export function stocksXml(o: Made & { books: StockBooks }): string {
  const { accounts, products, stock, moves, owner, account } = o.books;
  const nc = new Map(products.map((p) => [p.code, p.nc]));
  const qty = (name: string, q: number) => num(name, Number(q.toFixed(6)));
  const received = moves.reduce((s, m) => s + (m.sign > 0 ? m.quantity : 0), 0);
  const issued = moves.reduce((s, m) => s + (m.sign < 0 ? m.quantity : 0), 0);
  return auditFile(
    header(o, 'C'),
    el(
      'MasterFiles',
      ledgerAccounts(accounts),
      empty('Customers', 'Suppliers'),
      el('TaxTable', taxEntry('000', NO_TAX_NAME, [NO_TAX])),
      unitTable(products.map((p) => p.unit)),
      empty('AnalysisTypeTable'),
      el('MovementTypeTable', [...new Set(moves.map((m) => m.type))].sort().map((t) => el('MovementTypeTableEntry', num('MovementType', t), tx('Description', MOVEMENTS[t], LONG)))),
      productTable(products),
      stock.length > 0 &&
        el(
          'PhysicalStock',
          stock.map((x) =>
            el(
              'PhysicalStockEntry',
              tx('WarehouseID', x.warehouse, MIDDLE1),
              tx('ProductCode', x.product, MIDDLE2),
              num('ProductType', 'marfa'),
              num('StockAccountCommodityCode', nc.get(x.product) ?? '0'),
              num('OwnerID', owner),
              num('UOMPhysicalStock', x.unit),
              num('UOMToUOMBaseConversionFactor', 1),
              num('UnitPrice', lei(x.price)),
              qty('OpeningStockQuantity', x.openingQuantity),
              num('OpeningStockValue', lei(x.opening)),
              qty('ClosingStockQuantity', x.closingQuantity),
              num('ClosingStockValue', lei(x.closing)),
              el('StockCharacteristics', num('StockCharacteristic', '0'), num('StockCharacteristicValue', '0')),
            ),
          ),
        ),
      el(
        'Owners',
        el('Owner', el('CompanyStructure', tx('RegistrationNumber', owner, MIDDLE1), tx('Name', o.company.name, LONG), address('Address', { street: o.company.address, city: o.company.city, county: o.company.county, country: o.company.country })), num('OwnerID', owner), num('AccountID', account)),
      ),
      empty('Assets'),
    ),
    el('GeneralLedgerEntries'),
    el(
      'SourceDocuments',
      empty('SalesInvoices', 'PurchaseInvoices', 'Payments'),
      el(
        'MovementOfGoods',
        // ANAF's validator takes the counts only with a movement after them.
        moves.length > 0 && [num('NumberOfMovementLines', moves.length), qty('TotalQuantityReceived', received), qty('TotalQuantityIssued', issued)],
        moves.map((m) =>
          el(
            'StockMovement',
            tx('MovementReference', m.id, MIDDLE1),
            num('MovementDate', m.date),
            num('MovementType', m.type),
            m.document && el('DocumentReference', num('DocumentType', 'document'), tx('DocumentNumber', m.document, MIDDLE1)),
            el(
              'StockMovementLine',
              num('LineNumber', 1),
              num('AccountID', account),
              num('CustomerID', m.supplier ? '0' : owner),
              num('SupplierID', m.supplier ?? '0'),
              m.to && el('ShipTo', tx('WarehouseID', m.to, MIDDLE1)),
              m.from && el('ShipFrom', tx('WarehouseID', m.from, MIDDLE1)),
              tx('ProductCode', m.product, MIDDLE2),
              qty('Quantity', m.quantity),
              num('UnitOfMeasure', m.unit),
              num('UOMToUOMPhysicalStockConversionFactor', 1),
              num('BookValue', lei(m.value)),
              num('MovementSubType', m.type),
              optional('MovementComments', m.note, LONG),
            ),
          ),
        ),
      ),
    ),
  );
}
