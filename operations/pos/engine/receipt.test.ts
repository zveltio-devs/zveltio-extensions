// The receipt a till prints: its text over plain rows, and on a REAL engine (`onEngine`), PACKED, the stored PDF,
// for an administrator and for a cashier.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { onEngine } from '../../../testing/ext-harness';
import { receiptHtml } from './receipt';

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;

const ORDER = {
  number: 'POS-000007',
  status: 'paid',
  created_at: '2026-12-29T10:05:00.000Z',
  payment_method: 'cash',
  customer_name: 'Ana <b>',
  subtotal: '1019.00',
  tax_amount: '212.17',
  loyalty_discount: '1.17',
  loyalty_points_earned: 1230,
  total: '1230.00',
};
const LINES = [
  { product_name: 'Lamp', quantity: '10.000', unit_price: '100.00', tax_rate: '21.00', discount: '0.00', total: '1210.00' },
  { product_name: 'Bread & salt', quantity: '4', unit_price: '5', tax_rate: '11', discount: '5', total: '21.09' },
];

describe('receiptHtml', () => {
  const html = (language?: string, more = {}) => receiptHtml({ ...ORDER, ...more }, LINES, { legal_name: 'Firma SRL', tax_id: 'RO1', city: 'Cluj' }, 'Europe/Bucharest', language, 'RON');

  it('says what was sold, the VAT of each rate, how it was paid and that it is no fiscal receipt', () => {
    const ro = html();
    for (const text of ['Firma SRL', 'CUI: RO1', 'BON POS-000007', '12:05', '10 x 100,00 + TVA 21%', '4 x 5,00 -5% + TVA 11%', '1.230,00 RON', 'numerar', 'Acesta nu este un bon fiscal.']) {
      expect(ro).toContain(text);
    }
    expect(ro).toMatch(/TVA 21%<\/td><td align="right">210,00/);
    expect(ro).toMatch(/TVA 11%<\/td><td align="right">2,09/);
    expect(ro).toContain('Ana &lt;b&gt;');
    expect(ro).toContain('Bread &amp; salt');
    expect(ro).not.toContain('RAMBURSAT');
    expect(html('ro', { status: 'refunded' })).toContain('RAMBURSAT');
  });

  it('is in the language asked for, with that language’s numbers', () => {
    const en = html('en');
    expect(en).toContain('1,230.00 RON');
    expect(en).toContain('This is not a fiscal receipt.');
    expect(en).not.toMatch(/TVA|numerar|Total fără/);
    expect(html('xx')).toContain('<html lang="ro">');
  });
});

const d = process.env.TEST_DATABASE_URL ? describe : describe.skip;

d('operations/pos prints a sale', () => {
  let e: Awaited<ReturnType<typeof onEngine>>;
  let god = '';

  const post = async (path: string, body: unknown, cookie = god, files?: Any) => {
    const app = path.startsWith('/ext/') ? e.app : e.engineApp;
    const res = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(files ? { ...(body as Any), $files: files } : body),
    });
    return { status: res.status as number, body: (await res.json()) as Any };
  };
  const act = (name: string, body: unknown, cookie?: string, files?: Any) => post(`/ext/operations/pos/actions/${name}`, body, cookie, files);
  const RECEIPT = { write: { name: 'receipt.pdf', maxBytes: 1048576 } };

  beforeAll(async () => {
    e = await onEngine(import.meta.dir, { beside: ['operations/inventory', 'finance/invoicing'] });
    god = await e.harness.createGodSession(e.engineApp, e.db);
  }, 180_000);
  afterAll(async () => {
    await e?.done();
  });

  it('as a PDF of the person who prints, its lines in the order they were rung up', async () => {
    await post('/api/data/company_profile', { name: 'Firma Noastră SRL', tax_id: '14399840' });
    expect((await act('openSession', { name: 'Till' })).status).toBeLessThan(300);
    const names = ['Ștrudel', 'Bread', 'Milk', 'Apple', 'Juice'];
    const sold = await act('checkout', { lines: names.map((product_name) => ({ product_name, quantity: 2, unit_price: 5, tax_rate: 11 })) });
    const { id } = sold.body.result;
    const lines = (await e.sql`SELECT product_name FROM zvd_pos_order_lines WHERE order_id = ${id} ORDER BY position`.execute(e.db)).rows as Any[];
    expect(lines.map((l) => l.product_name)).toEqual(names);

    const cashier = await e.harness.createMemberSession(e.engineApp, e.db, {
      grants: [
        { collection: 'pos_orders', actions: ['read', 'execute'] },
        { collection: 'pos_order_lines', actions: ['read'] },
      ],
    });
    for (const cookie of [god, cashier.cookie]) {
      const printed = await act('printReceipt', { id }, cookie, RECEIPT);
      expect([printed.status, printed.body.detail]).toEqual([200, undefined]);
      const [file] = (await e.sql`SELECT mimetype, size FROM zv_media_files WHERE id = ${printed.body.result.file}`.execute(e.db)).rows as Any[];
      expect(file.mimetype).toBe('application/pdf');
      expect(Number(file.size)).toBeGreaterThan(1000);
    }
    expect((await act('printReceipt', { id: crypto.randomUUID() }, god, RECEIPT)).status).toBe(404);
  }, 60_000);
});
