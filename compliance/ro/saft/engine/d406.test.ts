// The file from documents to XML. The two months of `testing/month.ts` were
// checked with ANAF's validator (D406Validator J2.2.18 of 16.02.2026, offline) and its schema
// 2.4.9: no error, but for account 999.1, which the notes name. What is asserted here is what that validator does not look at:
// ANAF's published consistency tests, and which code goes on which line.
import { describe, expect, it } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { company, month } from '../testing/month';
import { type Books, booksOf } from './books';
import { type Row, TAX_CODES, basisOf, boughtAbroad, countyCode, cuiOf, inChart, partnerCode, soldAt, unitCode, untaxed } from './codes';
import { d406Xml } from './d406';

const xmlOf = (books: Books) => d406Xml({ company, quarterly: false, from: '2026-03-01', to: '2026-03-31', created: '2026-04-10', books });
// To put them through the validator again: D406_OUT=<dir> bun test d406.test.ts
if (process.env.D406_OUT) {
  for (const hard of [false, true]) writeFileSync(`${process.env.D406_OUT}/d406-${hard ? 'hard' : 'plain'}.xml`, xmlOf(booksOf(month(hard))));
  writeFileSync(`${process.env.D406_OUT}/d406-reduced.xml`, xmlOf(booksOf(month(true, true))));
}

const sum = (list: number[]) => list.reduce((s, x) => s + x, 0);
const lines = (b: Books) => b.journals.flatMap((j) => j.entries).flatMap((t) => t.lines);
const codes = (b: Books, number: string) => [...b.sales, ...b.purchases].find((i) => i.number === number)?.lines.map((l) => [l.account, l.tax.code, l.amount.lei, l.tax.amount]);

describe("ANAF's consistency tests", () => {
  for (const hard of [false, true]) {
    it(hard ? 'a month with everything that goes wrong' : 'a plain month', () => {
      const b = booksOf(month(hard));
      const at = (l: { side: string; amount: { lei: number } }) => (l.side === 'D' ? 1 : -1) * l.amount.lei;
      // 12, 13 and 16: what is owed and owned balance, before and after, and so does every entry.
      expect([sum(b.accounts.map((a) => a.opening)), sum(b.accounts.map((a) => a.closing))]).toEqual([0, 0]);
      for (const t of b.journals.flatMap((j) => j.entries)) expect([t.id, sum(t.lines.map(at))]).toEqual([t.id, 0]);
      // 15: a balance moves by what is in the file, of an account and of a partner.
      for (const a of b.accounts) expect([a.account, a.opening + sum(lines(b).filter((l) => l.account === a.account).map(at))]).toEqual([a.account, a.closing]);
      for (const p of b.customers) expect(p.opening + sum(lines(b).filter((l) => l.customer === p.code && l.account === p.account).map(at))).toBe(p.closing);
      for (const p of b.suppliers) expect(p.opening + sum(lines(b).filter((l) => l.supplier === p.code && l.account === p.account).map(at))).toBe(p.closing);
      for (const l of lines(b)) {
        for (const t of l.taxes) {
          // 4 to 6: none on the VAT accounts. 2 and 20: elsewhere the rate of the code over the sum, to the cent.
          if (l.account.startsWith('442')) expect(t.amount).toBe(0);
          else if (t.code !== '000000') expect(Math.abs(t.amount - (l.amount.lei * (TAX_CODES[t.code] as [number, string])[0]) / 100)).toBeLessThanOrEqual(1);
          else expect(t.amount).toBe(0);
        }
      }
      for (const l of [...b.sales, ...b.purchases].flatMap((i) => i.lines)) {
        if (l.tax.code !== '000000') expect(Math.abs(l.tax.amount - (l.amount.lei * (TAX_CODES[l.tax.code] as [number, string])[0]) / 100)).toBeLessThanOrEqual(1);
      }
    });
  }
});

describe('a plain month', () => {
  const b = booksOf(month());
  it('sales, line by line, each with its code', () => {
    expect(codes(b, 'F2')).toEqual([['707', '310344', 20000, 4200], ['704', '310344', 10000, 2100], ['704', '310351', 10000, 1100]]);
    expect(codes(b, 'F3')).toEqual([['704', '310350', 20000, 4200]]);
    expect(codes(b, 'F4')).toEqual([['704', '310307', 50000, 0]]);
    expect(b.sales.find((i) => i.number === 'F1')).toBeUndefined();
    expect(b.sales.find((i) => i.number === 'F4')?.lines[0]?.amount).toEqual({ lei: 50000, currency: 'EUR', foreign: 10000 });
  });
  it('a credit note takes back, with a minus, and names its invoice', () => {
    const n = b.sales.find((i) => i.number === 'NC1');
    expect([n?.type, n?.corrects, n?.net, n?.gross]).toEqual(['381', 'F2', -10000, -12100]);
  });
  it('purchases: two rates, on collection, taken back, owed by the buyer', () => {
    expect(codes(b, 'A-1')).toEqual([['371', '301104', 10000, 2100], ['371', '301105', 5000, 550]]);
    expect(codes(b, 'A-2')).toEqual([['622', '301305', 10000, 2100]]);
    expect(codes(b, 'A-3')).toEqual([['371', '301104', -2000, -420]]);
    expect(codes(b, 'EU-9')).toEqual([['622', '300704', 20000, 4200]]);
    expect(b.purchases.find((i) => i.number === 'EU-9')?.gross).toBe(20000);
  });
  it('payments: who, how, and nothing for money between own accounts', () => {
    expect(b.payments.map((p) => [p.reference, p.method, p.mechanism, p.lines.map((l) => `${l.side} ${l.account} ${l.amount.lei}`).join()])).toEqual([
      ['OP 77', '03', '42', 'C 4111 12100'],
      ['F2', '01', '10', 'C 4111 20000'],
      ['OP 5', '03', '42', 'D 401 17650'],
      ['F3', '03', '48', 'C 4111 12100'],
      ['A-2', '01', '10', 'D 401 6050'],
      ['EXT 3', '03', '42', 'D 627 1250'],
    ]);
    expect(b.payments.at(-1)?.lines[0]).toMatchObject({ customer: '0018547290', supplier: '0018547290' });
  });
  it('VAT on collection falls due with the money, under the code of its rate', () => {
    const paid = lines(b).filter((l) => l.document === 'F3' && l.account.startsWith('442') && l.amount.lei === 2100);
    expect(paid.map((l) => [l.account, l.side, l.taxes.map((t) => t.code).join()])).toEqual([['4428', 'D', '310350'], ['4427', 'C', '310344']]);
  });
  it('partners with their balances', () => {
    expect(b.customers.map((c) => [c.code, c.opening, c.closing])).toEqual([['0014399840', 12100, 47400 - 20000 - 12100], ['01DE129273398', 0, 50000], ['04C2', 0, 12100]]);
    expect(b.suppliers.map((c) => [c.code, c.opening, c.closing])).toEqual([['001590082', 0, -(12100 - 6050 - 2420)], ['01FI20774740', 0, -20000]]);
  });
  it('nothing to look at', () => expect(b.notes).toEqual([]));
});

describe('a month with everything that goes wrong', () => {
  const b = booksOf(month(true));
  it('says what a person should look at', () => {
    expect(b.notes.map((n) => `${n.note} ${n.number ?? n.partner}`)).toEqual([
      'earlier_period F0', 'exemption F7', 'import X2', 'foreign_vat X3', 'no_partner NC 1', 'vat_by_hand BF 1', 'vat_by_hand Casa 1', 'account_code 999.1',
      'partner_code Maria Ionescu', 'partner_address Maria Ionescu', 'partner_code Greșit SRL',
      // Named on a line and no longer among the partners.
      'partner_code Furnizor vechi', 'partner_address Furnizor vechi', 'partner_code Hôtel SARL',
    ]);
  });
  it('an amount booked by hand is in the balance of the partner its line names', () => {
    const [customer, supplier] = lines(b).filter((l) => l.document === 'NC 4');
    expect([customer?.customer, customer?.supplier]).toEqual(['0014399840', '0']);
    expect(b.suppliers.find((s) => s.name === 'Furnizor vechi')).toMatchObject({ code: supplier?.supplier, account: '401', opening: 0, closing: -3000 });
  });
  it('VAT booked by hand has the code of what it is for, on its line and on its base', () => {
    const booked = (number: string) => lines(b).filter((l) => l.document === number).map((l) => `${l.account} ${l.amount.lei} ${l.taxes[0]?.code} ${l.taxes[0]?.amount}`);
    expect(booked('Z 1')).toEqual(['5311 23200 000000 0', '707 10000 310344 2100', '704 10000 310351 1100', '4427 2100 310344 0', '4427 1100 310351 0']);
    expect(booked('Casa 1')).toEqual(['5311 7280 000000 0', '704 3000 000000 0', '4427 750 000000 0', '707 2000 310344 420', '4427 420 310344 0', '707 1000 310351 110', '4427 110 310351 0']);
    expect(booked('Decont 1')).toEqual([
      '5311 29750 000000 0', '4281 29750 000000 0',
      '6022 10000 301104 2100', '635 2100 000000 0', '6022 10000 000000 0', '4426 2100 301104 0', '604 5000 301105 550', '4426 550 301105 0', '4281 29750 000000 0',
    ]);
    expect(b.payments.filter((p) => p.description.includes('Decont 1')).map((p) => p.lines.map((l) => [l.account, l.side, l.amount.lei]))).toEqual([[['4281', 'D', 29750]]]);
    expect(booked('DVI 1')).toEqual(['4426 2100 301204 0', '5121 2100 000000 0']);
  });
  it('an advance is on 419 with the code of its rate, and the final invoice takes it off', () => {
    expect(codes(b, 'F9')).toEqual([['419', '310344', 10000, 2100]]);
    expect(codes(b, 'F10')).toEqual([['707', '310344', 20000, 4200], ['704', '310344', 5000, 1050], ['419', '310344', -10000, -2100]]);
    expect(b.sales.find((i) => i.number === 'F10')?.gross).toBe(18150);
  });
  it('VAT that is not all taken back has its own codes, and is a line of its own in the books', () => {
    expect(codes(b, 'X5')).toEqual([['622', '341305', 5000, 1050], ['622', '391305', 5000, 1050]]);
    expect(codes(b, 'X6')).toEqual([['2133', '341104', 55000, 11550], ['2133', '391104', 55000, 11550], ['622', '351104', 10000, 2100], ['622', '308302', 10000, 0]]);
    expect(b.purchases.find((i) => i.number === 'X6')).toMatchObject({ account: '404', net: 130000, gross: 155200 });
    const booked = (number: string) => lines(b).filter((l) => l.document === number).map((l) => `${l.side} ${l.account} ${l.amount.lei} ${l.taxes[0]?.code}`);
    expect(booked('X5')).toEqual([
      'D 622 5000 341305', 'D 622 5000 391305', 'D 635 1050 000000', 'D 4428 1050 341305', 'C 401 12100 000000',
      'C 5311 6050 000000', 'D 401 6050 000000', 'C 4428 525 341305', 'D 4426 525 341104',
    ]);
    expect(booked('X6')).toContain('D 2133 11550 000000');
  });
  it('an invoice taken back leaves the invoices and stays in the journal, with its partner and codes', () => {
    expect(b.sales.some((i) => ['F0', 'F5'].includes(i.number))).toBe(false);
    const back = lines(b).filter((l) => l.document === 'F0');
    expect(back.map((l) => [l.account, l.side, l.amount.lei, l.customer, l.taxes[0]?.code, l.taxes[0]?.amount])).toEqual([
      ['4111', 'C', 12100, '0014399840', '000000', 0],
      ['704', 'D', 10000, '0018547290', '310344', 2100],
      ['4427', 'D', 2100, '0018547290', '310344', 0],
    ]);
  });
  it('codes of what comes from abroad, of a storno, of a reverse charge and of the VAT closed', () => {
    expect(['F7', 'F8', 'X1', 'X2', 'X3', 'X4'].map((n) => codes(b, n)?.[0]?.slice(1))).toEqual([
      ['310326', 10000, 0], ['310344', -3333, -700], ['300204', 10000, 2100], ['000000', 10000, 0], ['000000', 12000, 0], ['300906', 10000, 2100],
    ]);
    expect(lines(b).filter((l) => l.document === 'NC 2').map((l) => l.taxes[0]?.code)).toEqual(['380200', '000000', '380200']);
  });
  it('an analytic account is a whole number, and text has nothing XML refuses', () => {
    expect(b.accounts.some((a) => a.account === '411101')).toBe(true);
    const xml = xmlOf(b);
    expect(xml).toContain('Lucrare &lt;1&gt; &amp; „ghilimele”');
    expect(xml).not.toMatch(/[\u0000-\u0008]/);
  });
});

it('what the buyer owes at 11% has its own codes', () => {
  const b = booksOf(month(true, true));
  expect(['X1', 'X4'].map((n) => codes(b, n)?.[0]?.slice(1))).toEqual([['300205', 10000, 1100], ['300907', 10000, 1100]]);
  expect([boughtAbroad('DE', false, true), boughtAbroad('US', false, true), boughtAbroad('US', true, true)]).toEqual(['300705', '300505', '000000']);
});

it('a product bought is listed, with its tariff code', () => {
  const r = month();
  const line = [...r.documentLines].find(([k]) => k.startsWith('purchase_invoices:'))?.[1][0] as Row;
  line.product_id = 'bought';
  r.products.set('bought', { id: 'bought', sku: 'CAM-9', name: 'Cameră', kind: 'product', unit: 'buc', nc_code: '85258900' });
  const b = booksOf(r);
  expect(b.products.find((p) => p.code === 'CAM-9')).toEqual({ code: 'CAM-9', goods: true, name: 'Cameră', unit: 'H87', nc: '85258900' });
  expect(xmlOf(b)).toMatch(/<[a-zA-Z:]*ProductCommodityCode>85258900</);
});

it('accounts are those of the chart the books are kept by, and the file names it', () => {
  expect([inChart('731'), inChart('731', 'ONG'), inChart('118', 'IFRS'), inChart('371', 'NORMA39')]).toEqual([false, true, true, false]);
  expect([basisOf(null), basisOf('IFRS'), basisOf('toString')]).toEqual(['A', 'IFRS', 'A']);
  const r = { ...month(), basis: 'NORMA39' as const };
  expect(booksOf(r).notes.filter((n) => n.note === 'account_code').map((n) => n.number)).toContain('371');
  const xml = d406Xml({ company: { ...company, basis: 'ONGE' }, quarterly: false, from: '2026-03-01', to: '2026-03-31', created: '2026-04-10', books: booksOf(month()) });
  expect(xml).toMatch(/TaxAccountingBasis>ONGE</);
});

it('a firm that is not registered for VAT writes no VAT code', () => {
  const r = month();
  for (const i of r.invoices.values()) i.vat_regime = 'not_registered';
  for (const p of r.posted) p.firm_vat = 'none';
  const b = booksOf(r);
  expect(new Set([...b.sales, ...b.purchases].filter((i) => i.type === '380').flatMap((i) => i.lines.map((l) => l.tax.code)))).toEqual(new Set(['000000']));
});

it('partner codes, by where a partner is and what it has', () => {
  const code = (country: string, taxId?: string, individual = false) => partnerCode({ id: 'ab-1', name: 'X', country, taxId, individual });
  expect(code('RO', 'RO 14399840')).toEqual({ code: '0014399840', sure: true });
  expect(code('RO', '14399841')).toEqual({ code: '04AB1', sure: false });
  expect(code('RO', undefined, true)).toEqual({ code: '04AB1', sure: true });
  expect(code('RO', '1960101123456', true).code).toBe('031960101123456');
  expect(code('GR', 'EL123456789').code).toBe('01EL123456789');
  expect(code('DE')).toEqual({ code: '05DEAB1', sure: false });
  expect(code('US', '12-345')).toEqual({ code: '02US12345', sure: true });
  expect(code('CN').code).toBe('06CNAB1');
  expect([cuiOf('RO18547290'), cuiOf('18547291'), cuiOf('')]).toEqual(['18547290', null, null]);
});

it('counties, units and codes of sale', () => {
  expect(['Cluj', 'CJ', 'județul Argeș', 'București', 'Sector 3', 'RO-SM', 'Ohio'].map(countyCode)).toEqual(['RO-CJ', 'RO-CJ', 'RO-AG', 'RO-B', 'RO-B', 'RO-SM', '']);
  expect(['buc.', 'Ore', 'H87', 'cutie', ''].map(unitCode)).toEqual(['H87', 'HUR', 'H87', 'C62', 'C62']);
  expect([soldAt(9, '2026-02-01', false), soldAt(19, '2026-02-01', false), soldAt(24, '2026-02-01', false)]).toEqual(['310357', '310317', undefined]);
  expect(untaxed('exempt', 'art. 294 alin. (2) lit. a)', 'DE', true)).toEqual({ code: '310301' });
  expect(untaxed('exempt', 'art. 294 alin. (1) lit. a)', 'US', true)).toEqual({ code: '310313' });
  expect(untaxed('exempt', 'art. 292', 'RO', false)).toEqual({ code: '310326' });
  expect(untaxed('reverse_charge', '', 'RO', true)).toEqual({ code: '310312' });
});
