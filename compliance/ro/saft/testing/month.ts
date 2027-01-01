// A month of documents for the tests. The ledger is made by `finance/accounting`'s
// own rules (`entries.ts`), so what is tested is the pair as it runs: the same
// invoices, posted there and reported here.
import { boughtOf } from '../../../../finance/accounting/engine/documents';
import { type Entry, PURPOSES, purchaseEntries, saleEntries, tillEntry, claimEntries, payrollEntries } from '../../../../finance/accounting/engine/entries';
import type { Records } from '../engine/books';
import type { Row } from '../engine/codes';
import type { Company } from '../engine/d406';

export const company: Company = {
  cui: '18547290', name: 'Firma & Fiii SRL', address: 'Str. Lungă 1', city: 'Cluj-Napoca', county: 'Cluj', country: 'RO',
  first_name: 'Ana', last_name: 'Pop', phone: '0264123456', iban: 'RO49AAAA1B31007593840000',
};
const vat = (...of: [number, number, string?][]) => of.map(([rate, base, category]) => ({ rate, base, vat: category === 'AE' ? 0 : Math.round(base * rate) / 100, category: category ?? (rate ? 'S' : 'E') }));

/** A month of documents, posted as `finance/accounting` posts them. */
export function month(hard = false, reduced = false): Records {
  const accounts: Row[] = Object.entries(PURPOSES).map(([p, [code, name, type]]) => ({ id: p, code, name, type }));
  accounts.push({ id: 'goods', code: '371', name: 'Mărfuri', type: 'asset' }, { id: 'fees', code: '622', name: 'Comisioane și onorarii', type: 'expense' });
  accounts.push({ id: 'capital', code: '1012', name: 'Capital subscris vărsat', type: 'equity' }, { id: 'bankfee', code: '627', name: 'Servicii bancare', type: 'expense' }, { id: 'due', code: '4423', name: 'TVA de plată', type: 'liability' });
  const r: Records = {
    from: '2026-03-01', to: '2026-03-31', own: '0018547290', accounts, entries: [], lines: [], posted: [], purposes: new Map(Object.keys(PURPOSES).map((p) => [p, p])),
    invoices: new Map(), creditNotes: new Map(), purchases: new Map(), documentLines: new Map(), parts: new Map(), paid: new Map(),
    products: new Map([['p1', { id: 'p1', sku: 'CAM-1', name: 'Cameră', kind: 'product', unit: 'buc' }], ['p2', { id: 'p2', sku: '', name: 'Montaj', kind: 'service', unit: 'ora' }]]),
    partners: new Map([['c1', { id: 'c1', name: 'Client SRL', tax_id: 'RO14399840', city: 'Iași', county: 'Iași', country: 'RO', type: 'company' }]]),
  };
  const book = (date: string, description: string, reference: string, lines: Row[], extra: Row = {}) => {
    const id = `e${r.entries.length + 1}`;
    r.entries.push({ id, date, description, reference, status: 'posted', created_at: `${date}T10:00:00Z`, ...extra });
    lines.forEach((l, k) => r.lines.push({ id: `${id}-${k}`, entry_id: id, description: null, currency: 'RON', ...l }));
    return id;
  };
  const post = (root: string, entries: Entry[], purchases = 'fees', firm = 'normal') => {
    for (const e of entries) {
      const lines = e.lines.map((l) => ({
        account_id: l.account ?? (l.to === 'purchases' ? purchases : l.to),
        ...(l.note ? { description: l.note } : {}),
        ...(l.vat ? { vat_kind: l.vat.kind, vat_base: l.vat.base / 100 } : {}),
        debit: Math.max(l.amount, 0) / 100,
        credit: Math.max(-l.amount, 0) / 100,
        ...(l.foreign ? { currency: e.currency, amount_foreign: Math.abs(l.foreign) / 100 } : {}),
      }));
      const entry_id = lines.length ? book(e.date, e.description, e.number, lines) : null;
      r.posted.push({ key: e.key, root, kind: e.kind, document_date: e.date, document_number: e.number, partner: e.partner, amount: e.total / 100, currency: e.currency, status: 'posted', entry_id, account_id: purchases, firm_vat: firm });
    }
  };
  const sale = (i: Row, lines: Row[], payments: Row[] = [], notes: [Row, Row[]][] = []) => {
    r.invoices.set(i.id as string, i);
    r.documentLines.set(`invoices:${i.id}`, lines);
    for (const p of payments) r.paid.set(`invoice_payments:${p.id}`, p);
    for (const [n, l] of notes) {
      r.creditNotes.set(n.id as string, n);
      r.documentLines.set(`credit_notes:${n.id}`, l);
    }
    const kinds = lines.map((l) => ({ base: Number(l.quantity) * Number(l.unit_price), goods: r.products.get(l.product_id as string)?.kind === 'product', advance: Boolean(l.advance) }));
    post(`invoices:${i.id}`, saleEntries({ invoice: i, lines: kinds, notes: notes.map(([n]) => n), payments }, () => 5));
  };
  const buy = (i: Row, lines: Row[], payments: Row[] = [], account = 'fees', how: { parts?: Row[]; deduct?: string; reduced?: boolean } = {}) => {
    r.purchases.set(i.id as string, i);
    r.documentLines.set(`purchase_invoices:${i.id}`, lines);
    for (const p of payments) r.paid.set(`purchase_payments:${p.id}`, p);
    post(`purchase_invoices:${i.id}`, purchaseEntries({ invoice: i, payments, bought: boughtOf({ account_id: account, ...how }, how.parts ?? [], new Map(accounts.map((a) => [a.id as string, a.code as string]))) }, 'normal', () => 5), account);
    if (how.parts) r.parts.set(`purchase_invoices:${i.id}`, how.parts);
    if (how.reduced) (r.posted.find((p) => p.key === `purchase_invoices:${i.id}`) as Row).reduced = true;
    if (how.deduct) (r.posted.find((p) => p.key === `purchase_invoices:${i.id}`) as Row).deduct = how.deduct;
  };
  const c1 = { client_id: 'c1', client_name: 'Client SRL', client_tax_id: 'RO14399840', client_type: 'company', client_city: 'Iași', client_county: 'Iași', client_country: 'RO', doc_type: 'invoice', status: 'sent', currency: 'RON', vat_regime: 'standard' };

  book('2026-01-05', 'Vărsare capital', 'OP 1', [{ account_id: 'bank', debit: 10000, credit: 0 }, { account_id: 'capital', debit: 0, credit: 10000 }]);
  // Issued before the month and paid in it.
  sale({ ...c1, id: 'i0', number: 'F1', issue_date: '2026-02-10', subtotal: 100, tax_amount: 21, total: 121, vat_breakdown: vat([21, 100]) }, [{ product_id: 'p2', description: 'Montaj', quantity: 1, unit: 'ora', unit_price: 100, tax_rate: 21 }], [
    { id: 'r0', amount: 121, payment_date: '2026-03-04', payment_method: 'transfer', reference: 'OP 77' },
  ]);
  // Goods and services at two rates, partly taken back.
  sale(
    { ...c1, id: 'i1', number: 'F2', issue_date: '2026-03-05', subtotal: 400, tax_amount: 74, total: 474, vat_breakdown: vat([21, 300], [11, 100]) },
    [
      { product_id: 'p1', description: 'Cameră', quantity: 2, unit: 'buc', unit_price: 100, tax_rate: 21 },
      { product_id: 'p2', description: 'Montaj', quantity: 1, unit: 'ora', unit_price: 100, tax_rate: 21 },
      { product_id: null, description: 'Carte tehnică', quantity: 4, unit: 'buc', unit_price: 25, tax_rate: 11 },
    ],
    [{ id: 'r1', amount: 200, payment_date: '2026-03-06', payment_method: 'cash' }],
    [[{ id: 'n1', number: 'NC1', original_invoice_id: 'i1', client_id: 'c1', client_name: 'Client SRL', reason: 'Retur', issue_date: '2026-03-20', currency: 'RON', subtotal: 100, tax_amount: 21, total: 121, status: 'issued' }, [{ description: 'Retur cameră', quantity: 1, unit_price: 100, tax_rate: 21 }]]],
  );
  // To a person, on collection, half paid.
  sale({ ...c1, id: 'i2', number: 'F3', client_id: 'c2', client_name: 'Ion Popescu', client_tax_id: null, client_type: 'individual', client_city: 'Turda', client_county: 'CJ', issue_date: '2026-03-08', vat_regime: 'vat_on_collection', subtotal: 200, tax_amount: 42, total: 242, vat_breakdown: vat([21, 200]) }, [{ product_id: 'p2', description: 'Montaj', quantity: 2, unit: 'ora', unit_price: 100, tax_rate: 21 }], [
    { id: 'r2', amount: 121, payment_date: '2026-03-12', payment_method: 'card' },
  ]);
  // Services to a firm in the Union, in euro.
  sale({ ...c1, id: 'i3', number: 'F4', client_id: 'c3', client_name: 'Kunde GmbH', client_tax_id: 'DE129273398', client_city: 'Berlin', client_county: '', client_country: 'DE', issue_date: '2026-03-15', currency: 'EUR', exchange_rate: 5, vat_regime: 'reverse_charge', subtotal: 100, tax_amount: 0, total: 100, vat_breakdown: vat([0, 100]) }, [{ product_id: 'p2', description: 'Proiectare', quantity: 1, unit: 'ora', unit_price: 100, tax_rate: 0 }]);

  const s1 = { supplier_id: 's1', supplier_name: 'Furnizor SA', supplier_tax_id: 'RO1590082', supplier_city: 'București', supplier_county: 'București', supplier_country: 'RO', doc_type: 'invoice', status: 'approved', currency: 'RON', vat_on_collection: false };
  buy({ ...s1, id: 'b1', number: 'A-1', issue_date: '2026-03-03', subtotal: 150, vat_total: 26.5, total: 176.5, vat_breakdown: vat([21, 100], [11, 50]) }, [
    { description: 'Camere', quantity: 5, unit: 'H87', net_amount: 100, vat_category: 'S', vat_rate: 21 },
    { description: 'Cărți', quantity: 2, unit: 'H87', net_amount: 50, vat_category: 'S', vat_rate: 11 },
  ], [{ id: 'q1', amount: 176.5, payment_date: '2026-03-10', payment_method: 'transfer', reference: 'OP 5' }], 'goods');
  buy({ ...s1, id: 'b2', number: 'A-2', issue_date: '2026-03-11', vat_on_collection: true, subtotal: 100, vat_total: 21, total: 121, vat_breakdown: vat([21, 100]) }, [{ description: 'Consultanță', quantity: 1, unit: 'C62', net_amount: 100, vat_category: 'S', vat_rate: 21 }], [{ id: 'q2', amount: 60.5, payment_date: '2026-03-18', payment_method: 'cash' }]);
  buy({ ...s1, id: 'b3', number: 'A-3', doc_type: 'credit_note', original_ref: 'A-1', issue_date: '2026-03-13', subtotal: -20, vat_total: -4.2, total: -24.2, vat_breakdown: vat([21, -20]) }, [{ description: 'Discount', quantity: -1, unit: 'C62', net_amount: -20, vat_category: 'S', vat_rate: 21 }], [], 'goods');
  buy({ ...s1, id: 'b4', number: 'EU-9', supplier_id: 's2', supplier_name: 'Hosting Oy', supplier_tax_id: 'FI20774740', supplier_city: 'Helsinki', supplier_county: '', supplier_country: 'FI', currency: 'EUR', exchange_rate: 5, issue_date: '2026-03-14', subtotal: 40, vat_total: 0, total: 40, vat_breakdown: vat([0, 40, 'AE']) }, [{ description: 'Server', quantity: 1, unit: 'MON', net_amount: 40, vat_category: 'AE', vat_rate: 0 }]);

  if (hard) hardCases({ r, book, post, sale, buy, c1, s1, reduced });
  book('2026-03-31', 'Comision bancar', 'EXT 3', [{ account_id: 'bankfee', debit: 12.5, credit: 0 }, { account_id: 'bank', debit: 0, credit: 12.5 }]);
  book('2026-03-31', 'Depunere numerar', 'FV 1', [{ account_id: 'bank', debit: 50, credit: 0 }, { account_id: 'cash', debit: 0, credit: 50 }]);
  return r;
}

/** What goes wrong in a real month: entries taken back, sums booked by hand, partners without a code, goods from abroad. */
// biome-ignore lint/suspicious/noExplicitAny: the helpers of `month`
function hardCases({ r, book, post, sale, buy, c1, s1, reduced }: any): void {
  // The reversal of what a document had posted, as `finance/accounting` writes it; `on` is the day of the reversal.
  const takeBack = (key: string, on: string) => {
    const p = r.posted.find((x: Row) => x.key === key);
    const e = r.entries.find((x: Row) => x.id === p.entry_id);
    const lines = r.lines.filter((l: Row) => l.entry_id === e.id);
    e.status = 'voided';
    book(on, `VOID: ${e.description}`, `VOID-${e.reference}`, lines.map((l: Row) => ({ account_id: l.account_id, debit: l.credit, credit: l.debit })));
    Object.assign(p, { entry_id: null, status: 'not_posted' });
  };
  const line = (rate: number, price = 100) => [{ product_id: 'p2', description: 'Lucrare\u0007 <1> & „ghilimele”', quantity: 1, unit: 'cutie', unit_price: price, tax_rate: rate }];
  // An invoice of February cancelled in March, and one of March cancelled the same day.
  sale({ ...c1, id: 'h1', number: 'F0', issue_date: '2026-02-20', status: 'cancelled_later', subtotal: 100, tax_amount: 21, total: 121 }, line(21));
  takeBack('invoices:h1', '2026-03-02');
  sale({ ...c1, id: 'h2', number: 'F5', issue_date: '2026-03-16', subtotal: 100, tax_amount: 11, total: 111 }, line(11));
  takeBack('invoices:h2', '2026-03-16');
  // A person with a CNP and no town; a firm whose code is wrong; an exempt sale; a storno.
  sale({ ...c1, id: 'h3', number: 'F6', client_id: 'c4', client_name: 'Maria Ionescu', client_type: 'individual', client_tax_id: '1960101123451', client_city: '', client_county: '', issue_date: '2026-03-17', subtotal: 100, tax_amount: 9, total: 109 }, line(9));
  sale({ ...c1, id: 'h4', number: 'F7', client_id: 'c5', client_name: 'Greșit SRL', client_tax_id: 'RO123', issue_date: '2026-03-17', vat_regime: 'exempt', vat_exemption_reason: 'Scutit', subtotal: 100, tax_amount: 0, total: 100 }, line(0));
  sale({ ...c1, id: 'h5', number: 'F8', issue_date: '2026-03-18', subtotal: -33.33, tax_amount: -7, total: -40.33 }, [{ product_id: 'p1', description: 'Storno', quantity: -1, unit: 'buc', unit_price: 33.33, tax_rate: 21 }]);
  // An advance on a proforma, and the final invoice that takes it off.
  const advance = (quantity: number) => ({ product_id: null, description: 'Avans', quantity, unit: 'buc', unit_price: 100, tax_rate: 21, advance: true });
  sale({ ...c1, id: 'h10', number: 'F9', issue_date: '2026-03-18', subtotal: 100, tax_amount: 21, total: 121 }, [advance(1)]);
  sale({ ...c1, id: 'h11', number: 'F10', issue_date: '2026-03-25', subtotal: 150, tax_amount: 31.5, total: 181.5 }, [
    { product_id: 'p1', description: 'Cameră', quantity: 2, unit: 'buc', unit_price: 100, tax_rate: 21 }, ...line(21, 50), advance(-1),
  ]);
  // Fuel with half of its VAT taken back, on collection and half paid; an invoice for a car, its insurance and a gift.
  const s6 = { ...s1, supplier_id: 's6', supplier_name: 'Auto SRL', supplier_tax_id: 'RO14399840', supplier_city: 'Cluj-Napoca', supplier_county: 'Cluj' };
  buy({ ...s6, id: 'h12', number: 'X5', issue_date: '2026-03-20', vat_on_collection: true, subtotal: 100, vat_total: 21, total: 121, vat_breakdown: vat([21, 100]) }, [{ description: 'Motorină', quantity: 14, unit: 'LTR', net_amount: 100, vat_category: 'S', vat_rate: 21 }], [{ id: 'h12p', amount: 60.5, payment_date: '2026-03-21', payment_method: 'cash' }], 'fees', { deduct: 'half' });
  r.accounts.push({ id: 'car', code: '2133', name: 'Mijloace de transport', type: 'asset' });
  buy(
    { ...s6, id: 'h13', number: 'X6', issue_date: '2026-03-20', subtotal: 1300, vat_total: 252, total: 1552, vat_breakdown: vat([21, 1200], [0, 100]) },
    [{ id: 'l1', description: 'Autoturism', quantity: 1, unit: 'H87', net_amount: 1200, vat_category: 'S', vat_rate: 21 }, { id: 'l2', description: 'Asigurare', quantity: 1, unit: 'C62', net_amount: 100, vat_category: 'E', vat_rate: 0 }],
    [],
    'fees',
    {
      parts: [
        { id: 'a', line_id: 'l1', description: 'Autoturism', amount: 1100, vat_rate: 21, account_id: 'car', deduct: 'half', sort_order: 0 },
        { id: 'b', line_id: 'l1', description: 'Autoturism', amount: 100, vat_rate: 21, account_id: 'fees', deduct: 'none', sort_order: 1 },
        { id: 'c', line_id: 'l2', description: 'Asigurare', amount: 100, vat_rate: 0, account_id: 'fees', deduct: 'full', sort_order: 2 },
      ],
    },
  );
  // Bought abroad: goods in the Union, goods from elsewhere, and with another country's VAT.
  const abroad = { ...s1, vat_total: 0 };
  buy({ ...abroad, id: 'h6', number: 'X1', supplier_id: 's3', supplier_name: 'Ware GmbH', supplier_tax_id: 'DE811569869', supplier_city: 'Köln', supplier_country: 'DE', issue_date: '2026-03-19', subtotal: 100, total: 100 }, [{ description: 'Senzor', quantity: 1, unit: 'H87', net_amount: 100, vat_category: 'K', vat_rate: 0 }], [], 'goods', { reduced });
  buy({ ...abroad, id: 'h7', number: 'X2', supplier_id: 's4', supplier_name: 'Shenzhen Ltd', supplier_tax_id: null, supplier_city: 'Shenzhen', supplier_country: 'CN', issue_date: '2026-03-19', subtotal: 100, total: 100 }, [{ description: 'Senzor', quantity: 1, unit: 'H87', net_amount: 100, vat_category: 'O', vat_rate: 0 }], [], 'goods');
  buy({ ...s1, id: 'h8', number: 'X3', supplier_id: 's5', supplier_name: 'Hôtel SARL', supplier_tax_id: null, supplier_city: 'Paris', supplier_country: 'FR', issue_date: '2026-03-19', subtotal: 100, vat_total: 20, total: 120 }, [{ description: 'Cazare', quantity: 1, unit: 'DAY', net_amount: 100, vat_category: 'S', vat_rate: 20 }]);
  // A domestic reverse charge, and an invoice set off instead of paid.
  buy({ ...s1, id: 'h9', number: 'X4', issue_date: '2026-03-21', subtotal: 100, vat_total: 0, total: 100, vat_breakdown: vat([0, 100, 'AE']) }, [{ description: 'Cupru', quantity: 1, unit: 'KGM', net_amount: 100, vat_category: 'AE', vat_rate: 0 }], [{ id: 'h9p', amount: 100, payment_date: '2026-03-22', payment_method: 'offset' }], 'goods', { reduced });
  // By hand: a customer's balance, VAT, the VAT closed at the end of the month, and an account that is not in the chart.
  r.accounts.push({ id: 'odd', code: '999.1', name: 'Altele', type: 'asset' }, { id: 'sub', code: '4111.01', name: 'Clienți vechi', type: 'asset' });
  book('2026-03-23', 'Preluare sold client', 'NC 1', [{ account_id: 'sub', debit: 70, credit: 0 }, { account_id: 'capital', debit: 0, credit: 70 }]);
  book('2026-03-23', 'Preluare solduri', 'NC 4', [{ account_id: 'customers', debit: 30, credit: 0, partner_id: 'c1', partner: 'Client SRL' }, { account_id: 'suppliers', debit: 0, credit: 30, partner_id: 'gone', partner: 'Furnizor vechi' }]);
  book('2026-03-24', 'Raport Z', 'Z 1', [
    { account_id: 'cash', debit: 232, credit: 0 }, { account_id: 'sales_goods', debit: 0, credit: 100 }, { account_id: 'sales_services', debit: 0, credit: 100 },
    { account_id: 'vat_collected', debit: 0, credit: 21, vat_kind: 'sold_21', vat_base: 100 }, { account_id: 'vat_collected', debit: 0, credit: 11, vat_kind: 'sold_11', vat_base: 100 },
  ]);
  // A till that was closed: sales at two rates, and a service.
  post('pos_sessions:t1', [
    tillEntry({
      session: { id: 't1', name: 'Casa 1' },
      date: '2026-03-25',
      orders: [{ order: { status: 'paid', payment_method: 'cash', total: 72.8 }, lines: [
        { quantity: 1, unit_price: 20, tax_rate: 21, total: 24.2 }, { quantity: 1, unit_price: 10, tax_rate: 11, total: 11.1 }, { product_id: 'fit', quantity: 1, unit_price: 30, tax_rate: 25, total: 37.5 },
      ] }],
      service: (l: Row) => l.product_id === 'fit',
      registered: true,
    }),
  ]);
  // What an employee spent, with half of the VAT on fuel, paid back.
  post('expense_reports:x1', claimEntries({
    report: { id: 'x1', title: 'Decont 1', claimant: 'Ana Pop' },
    date: '2026-03-26',
    expenses: [{ category: 'fuel', amount: 242, tax_amount: 42 }, { category: 'supplies', amount: 55.5, tax_amount: 5.5 }],
    trips: [],
    perDiem: [],
    paid: [{ id: 'x1p', amount: 297.5, payment_date: '2026-03-27', payment_method: 'cash' }],
    registered: true,
  }, () => null));
  // The salaries of the month, and what was paid of them.
  const slips = [{ gross_salary: 5000, sick_leave_amount: 600, cas_employee: 1400, cass_employee: 560, income_tax: 364, meal_vouchers_amount: 400, deductions: 300, cas_difference: 25, cam: 112.5 }];
  post('payroll_periods:m1', payrollEntries({ period: { id: 'm1', year: 2026, month: 3 }, date: '2026-03-31', paidOn: '2026-03-31', slips, fund: 20_000, advances: 10_000 }));
  book('2026-03-24', 'DVI', 'DVI 1', [{ account_id: 'vat_deductible', debit: 21, credit: 0, vat_kind: 'import_21', vat_base: 100 }, { account_id: 'bank', debit: 0, credit: 21 }]);
  book('2026-03-23', 'Alt cont', 'NC 3', [{ account_id: 'odd', debit: 1, credit: 0 }, { account_id: 'odd', debit: 0, credit: 1 }]);
  book('2026-03-24', 'Bon fiscal', 'BF 1', [{ account_id: 'fees', debit: 100, credit: 0 }, { account_id: 'vat_deductible', debit: 21, credit: 0 }, { account_id: 'cash', debit: 0, credit: 121 }]);
  book('2026-03-31', 'Închidere TVA', 'NC 2', [{ account_id: 'vat_collected', debit: 50, credit: 0 }, { account_id: 'due', debit: 0, credit: 29 }, { account_id: 'vat_deductible', debit: 0, credit: 21 }]);
}
