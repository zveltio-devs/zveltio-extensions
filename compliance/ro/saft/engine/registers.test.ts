// The files of assets and of stocks, from records worked out by hand. Both were
// put through ANAF's validator (D406Validator J2.2.18, offline): no error.
// To do it again: D406_OUT=<dir> bun test registers.test.ts
import { describe, expect, it } from 'bun:test';
import { type Row, day } from './codes';
import { type Company, assetsXml, stocksXml } from './d406';
import { assetsOf, balancesOf, stocksOf } from './registers';

const OWN = '0018547290';
const company: Company = { cui: '18547290', name: 'Firma SRL', address: 'Str. Lungă 1', city: 'Cluj-Napoca', county: 'Cluj', country: 'RO', first_name: 'Ana', last_name: 'Pop', phone: '0264' };
const accounts: Row[] = [
  { id: 'cars', code: '2133', name: 'Mijloace de transport', type: 'asset' },
  { id: 'worn', code: '2813', name: 'Amortizarea instalațiilor și mijloacelor de transport', type: 'asset' },
  { id: 'wear', code: '6811', name: 'Cheltuieli cu amortizarea', type: 'expense' },
  { id: 'goods', code: '371', name: 'Mărfuri', type: 'asset' },
  { id: 'owed', code: '401', name: 'Furnizori', type: 'liability' },
];
const entry = (id: string, date: string, debit: string, credit: string, amount: number) => ({
  entry: { id, date, status: 'posted' },
  lines: [{ id: `${id}a`, entry_id: id, account_id: debit, debit: amount, credit: 0 }, { id: `${id}b`, entry_id: id, account_id: credit, debit: 0, credit: amount }],
});
const books = (from: string, to: string, list: ReturnType<typeof entry>[]) => balancesOf({ from, to, own: OWN, accounts, entries: list.map((e) => e.entry), lines: list.flatMap((e) => e.lines) });
const save = async (name: string, xml: string) => {
  if (process.env.D406_OUT) await Bun.write(`${process.env.D406_OUT}/${name}.xml`, xml);
};

describe('the assets of a year', () => {
  const [from, to] = ['2026-01-01', '2026-12-31'];
  const asset = (over: Row): Row => ({ status: 'active', category: 'vehicle', depreciation_method: 'straight_line', useful_life_years: 5, asset_account_id: 'cars', catalogue_code: '2.3.2.1.1.', ...over });
  const lost = (asset_id: string, period_date: string, amount: number, is_posted = true): Row => ({ id: `${asset_id}-${period_date}`, asset_id, period_date, amount, is_posted, journal_entry_id: is_posted ? 'e2' : null });
  const got = assetsOf({
    from,
    to,
    accounts,
    balances: books(from, to, [entry('e1', '2025-03-01', 'cars', 'owed', 60000), entry('e2', '2026-01-31', 'wear', 'worn', 1000)]),
    assets: [
      asset({ id: 'van', code: 'MF-1', name: 'Dubă', purchase_date: '2025-03-01', purchase_cost: 60000 }),
      asset({ id: 'car', code: 'MF-2', name: 'Autoturism', purchase_date: '2026-02-10', purchase_cost: 30000 }),
      asset({ id: 'old', code: 'MF-3', name: 'Camion', purchase_date: '2024-01-01', purchase_cost: 10000, status: 'disposed', disposed_at: '2026-06-30', disposal_value: 5000 }),
      asset({ id: 'desk', code: 'MF-4', name: 'Birou', category: 'furniture', purchase_date: '2026-03-01', purchase_cost: 3000, asset_account_id: null, catalogue_code: null, useful_life_years: 9 }),
      asset({ id: 'gone', code: 'MF-5', name: 'Vândut demult', purchase_date: '2020-01-01', purchase_cost: 10000, status: 'disposed', disposed_at: '2025-05-05' }),
      asset({ id: 'next', code: 'MF-6', name: 'Din anul următor', purchase_date: '2027-01-02', purchase_cost: 10000 }),
    ],
    depreciation: [lost('van', '2025-12-31', 9000), lost('van', '2026-01-31', 1000), lost('van', '2026-02-28', 1000, false), lost('old', '2025-12-31', 4000)],
    revaluations: [
      { id: 'r1', asset_id: 'van', revaluation_date: '2026-07-01', previous_value: 50000, new_value: 52000 },
      { id: 'r2', asset_id: 'car', revaluation_date: '2026-08-01', previous_value: 30000, new_value: 29500 },
    ],
    transfers: [{ id: 't1', asset_id: 'car', from_location: 'Cluj', to_location: 'Brașov', transfer_date: '2026-09-01' }],
  });
  const of = (code: string) => got.assets.find((a) => a.code === code);

  it('says what each is worth when the year begins and ends, and why it changed', () => {
    expect(got.assets.map((a) => a.code)).toEqual(['MF-1', 'MF-2', 'MF-3', 'MF-4']);
    expect(of('MF-1')).toMatchObject({ costBegin: 6000000, costEnd: 6000000, begin: 5100000, depreciation: 100000, up: 200000, down: 0, accumulated: 1000000, end: 5200000 });
    expect(of('MF-2')).toMatchObject({ costBegin: 0, costEnd: 3000000, added: 3000000, begin: 0, up: 0, down: 50000, end: 2950000 });
    expect(of('MF-3')).toMatchObject({ costBegin: 1000000, costEnd: 0, begin: 600000, disposed: 600000, accumulated: 0, end: 0 });
    // Value at the start, with what came, less what went and was lost, is the value at the end.
    for (const a of got.assets) expect(a.begin + a.added - a.disposed - a.depreciation + a.up - a.down).toBe(a.end);
  });

  it('lists what happened in the year, each with its code', () => {
    expect(got.moves.map((m) => [m.date, m.asset, m.type, m.amount])).toEqual([
      ['2026-01-31', 'MF-1', '30', 100000],
      ['2026-02-10', 'MF-2', '10', 3000000],
      ['2026-03-01', 'MF-4', '10', 300000],
      ['2026-06-30', 'MF-3', '20', 500000],
      ['2026-07-01', 'MF-1', '70', 200000],
      ['2026-08-01', 'MF-2', '60', 50000],
      ['2026-09-01', 'MF-2', '40', 0],
    ]);
  });

  it('says what a person should fill in, and stands on an account of its kind meanwhile', () => {
    expect(of('MF-4')).toMatchObject({ account: '214', group: 'mobilier' });
    expect(got.notes.map((n) => [n.note, n.number, n.amount])).toEqual([['depreciation_due', 'MF-1', 100000], ['asset_account', 'MF-4', undefined], ['asset_group', 'MF-4', undefined]]);
  });

  it('is a D406 of a year, with nothing of the other files', async () => {
    const xml = assetsXml({ company, from, to, created: '2027-01-20', books: got });
    await save('d406-assets', xml);
    expect(xml).toContain('<HeaderComment>A</HeaderComment>');
    expect(xml).toContain('<NumberOfAssetTransactions>7</NumberOfAssetTransactions>');
    expect(xml).toContain('<GeneralLedgerEntries></GeneralLedgerEntries>');
    await save('d406-assets-none', assetsXml({ company, from, to, created: '2027-01-20', books: { ...got, assets: [], moves: [] } }));
  });
});

describe('the stocks of a period', () => {
  const [from, to] = ['2026-03-01', '2026-03-31'];
  const move = (id: string, date: string, type: string, quantity: number, over: Row = {}): Row & { date: string } => ({
    id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`, date, type, quantity, product_id: 'cup', warehouse_id: 'main', unit_cost: 4, avg_cost_after: 4, ...over,
  });
  const got = stocksOf({
    from,
    own: OWN,
    account: '371',
    balances: books(from, to, [entry('e1', '2026-02-10', 'goods', 'owed', 40), entry('e2', '2026-03-05', 'goods', 'owed', 30)]),
    moves: [
      move('1', '2026-02-10', 'in', 10),
      move('2', '2026-03-05', 'in', 5, { unit_cost: 6, avg_cost_after: 4.67, po_line_id: 'l1', reference: 'PO-1' }),
      move('3', '2026-03-06', 'out', 4, { unit_cost: 4.67, avg_cost_after: 4.67, reference: 'pos:POS-1' }),
      move('4', '2026-03-07', 'transfer', 3, { unit_cost: 4.67, avg_cost_after: 4.67, destination_warehouse_id: 'shop' }),
      move('5', '2026-03-08', 'return', 1, { unit_cost: 4.67, avg_cost_after: 4.67 }),
      move('6', '2026-03-09', 'adjustment', 2, { product_id: 'pen', unit_cost: null, avg_cost_after: null, note: 'inventar' }),
    ],
    products: new Map<string, Row>([['cup', { sku: 'CUP', name: 'Cană', unit: 'buc' }], ['pen', { sku: 'PIX', name: 'Pix', unit: 'buc' }]]),
    warehouses: new Map<string, Row>([['main', { name: 'Depozit' }], ['shop', { name: 'Depozit' }]]),
    costs: new Map(),
    supplierOf: (m) => (m.po_line_id ? { id: 's1', name: 'Furnizor SRL', tax_id: 'RO14399840', country: 'RO' } : undefined),
  });

  it('counts each product in each warehouse, at the average cost', () => {
    expect(got.stock.map((x) => [x.product, x.openingQuantity, x.opening, x.closingQuantity, x.closing])).toEqual([
      ['CUP', 10, 4000, 9, 4203],
      ['PIX', 0, 0, 2, 0],
      ['CUP', 0, 0, 3, 1401],
    ]);
    expect(new Set(got.stock.map((x) => x.warehouse)).size).toBe(2);
    expect(got.notes).toEqual([{ note: 'stock_cost', number: 'PIX', partner: 'Pix' }]);
  });

  it('lists each movement of the period with its code, its warehouses and its supplier', () => {
    expect(got.moves.map((m) => [day(m.date), m.type, m.sign, m.value, m.supplier])).toEqual([
      ['2026-03-05', '10', 1, 3000, '0014399840'],
      ['2026-03-06', '30', -1, 1868, undefined],
      ['2026-03-07', '80', 0, 1401, undefined],
      ['2026-03-08', '40', 1, 467, undefined],
      ['2026-03-09', '110', 1, 0, undefined],
    ]);
    expect([got.moves[2]?.from, got.moves[2]?.to]).toEqual(['Depozit', 'Depozit shop']);
  });

  it('is a D406 on request, with nothing of the other files', async () => {
    const xml = stocksXml({ company, from, to, created: '2026-04-20', books: got });
    await save('d406-stocks', xml);
    expect(xml).toContain('<HeaderComment>C</HeaderComment>');
    expect(xml).toContain('<NumberOfMovementLines>5</NumberOfMovementLines><TotalQuantityReceived>8</TotalQuantityReceived><TotalQuantityIssued>4</TotalQuantityIssued>');
    await save('d406-stocks-still', stocksXml({ company, from, to, created: '2026-04-20', books: { ...got, moves: [] } }));
  });
});
