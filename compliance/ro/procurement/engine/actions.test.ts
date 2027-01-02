// The procurement actions over an in-memory data API: equality and `in`
// filters, `expect` on update and paging. The engine's own data API and its
// checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { testHost, type TestHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { reading, seed } from '../../../../testing/seed';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { procurementActions as a } from './actions';
import jobs from './jobs';

type Row = Record<string, unknown>;

function fakeHost(pdf?: TestHostOptions['pdf']) {
  const host = reading(testHost({ dir: new URL('..', import.meta.url), actions: a, jobs, pdf }));
  return { host, rows: host.rows };
}

const run = (name: string, input: unknown, host: Pick<TestHost, 'action'>, options?: Parameters<TestHost['action']>[2]) => host.action(name, input, options) as Promise<Row>;

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

it('prints an order and a reception note', async () => {
  const printed: string[] = [];
  const { host, order, rows } = await setup((html) => (printed.push(html), new Uint8Array()));
  const files = { files: { write: { name: 'doc.pdf', maxBytes: 1000 } } };
  const o = (await order({ description: 'Hârtie <A4>' })) as Row;
  const { file } = await run('printOrder', { id: o.id }, host, files);
  expect(file).toBe(host.stored[0]!.id);
  for (const said of ['CIORNĂ, neaprobată', 'Hârtie &lt;A4&gt;', 'Furnizor SRL', 'CUI: RO123', 'CUI: ....']) expect(printed[0]).toContain(said);

  seed(host, 'company_profile', { name: 'Acme', legal_name: 'Acme SRL', tax_id: '9', vat_payer: true, address: 'Str. Lungă 1', city: 'Iași' });
  await run('approveOrder', { id: o.id }, host);
  const line = rows('procurement_order_lines')[0];
  const items = [{ description: line.description, ordered_qty: 10, received_qty: 7.5, unit_price: 2 }];
  const note = await run('createReceptionNote', { number: 'NIR-1', date: '2026-11-03', order_id: o.id, supplier_document: 'Factura 77', items }, host);
  await run('printReceptionNote', { id: note.id }, host, files);
  for (const said of ['CIORNĂ, neconfirmată', 'din 03.11.2026', 'Acme SRL', 'CUI: RO9', 'Str. Lungă 1, Iași', 'Factura 77', `Comanda: ${o.number}`, '>-2.5<', '15.00']) expect(printed[1]).toContain(said);

  // Invoicing is not installed, or its details are closed to the caller.
  const closed: typeof a.printOrder = (input, h) => {
    const list: typeof h.collections.list = (c, q) => {
      if (c === 'company_profile') throw Object.assign(new Error('closed'), { status: 403 });
      return h.collections.list(c, q);
    };
    return a.printOrder(input, { ...h, collections: { ...h.collections, list } });
  };
  const other = testHost({
    dir: new URL('..', import.meta.url),
    actions: { printOrder: closed },
    rows: { procurement_orders: rows('procurement_orders'), procurement_order_lines: rows('procurement_order_lines') },
    pdf: (html) => (printed.push(html), new Uint8Array()),
  });
  await run('printOrder', { id: o.id }, other, files);
  expect(printed[2]).toContain('CUI: ....');
});

async function setup(pdf?: TestHostOptions['pdf']) {
  const f = fakeHost(pdf);
  const supplier = seed(f.host, 'partners', { name: 'Furnizor', legal_name: 'Furnizor SRL', tax_id: '123', vat_payer: true, is_active: true });
  const order = (extra: Row = {}) =>
    run(
      'createOrder',
      {
        number: `PO-${Math.random()}`,
        date: '2026-03-15',
        supplier_id: supplier.id,
        description: 'Hârtie',
        items: [
          { description: 'A4', quantity: 3, unit_price: 10.1, vat_rate: 21 },
          { description: 'A3', quantity: 1, unit_price: 0.05, vat_rate: 21 },
        ],
        currency: 'RON',
        ...extra,
      },
      f.host,
    );
  return { ...f, supplier, order };
}

describe('compliance/ro/procurement actions', () => {
  it('createOrder computes totals in cents and snapshots the supplier', async () => {
    const { rows, order } = await setup();
    const o = await order({ supplier_name: 'ignored' });
    expect(o).toMatchObject({ subtotal: 30.35, vat_total: 6.37, total: 36.72, supplier_name: 'Furnizor SRL', supplier_cui: 'RO123', status: 'draft' });
    expect(rows('procurement_order_lines').map((l) => [l.order_id, l.position, l.description, l.unit, l.total, l.vat])).toEqual([
      [o.id, 0, 'A4', 'BUC', 30.3, 6.36],
      [o.id, 1, 'A3', 'BUC', 0.05, 0.01],
    ]);
  });

  it('a line names a product, which goes on to the reception note', async () => {
    const { host, rows, order } = await setup();
    const p = seed(host, 'products', { sku: 'A4-80', name: 'Hârtie A4', unit: 'top' });
    const line = { quantity: 2, unit_price: 10, vat_rate: 21 };
    await refusal(order({ items: [{ ...line, product: 'nope' }] }), 'product_not_found');
    await refusal(order({ items: [line] }), 'description_required');
    const o = await order({ items: [{ ...line, product: 'A4-80' }] });
    expect(rows('procurement_order_lines').at(-1)).toMatchObject({ product_id: p.id, description: 'Hârtie A4', unit: 'top' });
    await run('approveOrder', { id: o.id }, host);
    await run('createReceptionNote', { number: 'N', date: '2026-03-20', order_id: o.id }, host);
    expect(rows('procurement_reception_lines')).toMatchObject([{ product_id: p.id, description: 'Hârtie A4', received_qty: 2 }]);
  });

  it('ties the supplier’s invoices that name the order, or the one given, each once', async () => {
    const { host, rows, order, supplier } = await setup();
    const o = await order({ number: 'C-7' });
    await refusal(run('linkInvoices', { id: o.id }, host), 'order_not_approved');
    await run('approveOrder', { id: o.id }, host);
    await refusal(run('linkInvoices', { id: o.id }, host), 'invoice_not_found');
    const invoice = (d: Row) => seed(host, 'purchase_invoices', { supplier_id: supplier.id, status: 'received', issue_date: '2026-03-21', total: 10, currency: 'RON', ...d });
    await invoice({ number: 'F1', order_ref: 'C-7' });
    await invoice({ number: 'F2', order_ref: null });
    await invoice({ number: 'F3', order_ref: 'C-7', supplier_id: 'other' });
    await invoice({ number: 'F4', order_ref: 'C-7', status: 'rejected' });
    expect(await run('linkInvoices', { id: o.id }, host)).toEqual({ linked: 1 });
    expect(await run('linkInvoices', { id: o.id }, host)).toEqual({ linked: 0 });
    expect(await run('linkInvoices', { id: o.id, number: 'F2' }, host)).toEqual({ linked: 1 });
    await refusal(run('linkInvoices', { id: o.id, number: 'F3' }, host), 'invoice_not_found');
    expect(rows('procurement_order_invoices').map((r) => r.number)).toEqual(['F1', 'F2']);
    await run('unlinkInvoice', { id: rows('procurement_order_invoices')[0].id }, host);
    expect(rows('procurement_order_invoices')).toHaveLength(1);
  });

  it('createOrder needs a supplier and refuses an inactive one', async () => {
    const { supplier, order, rows } = await setup();
    await refusal(order({ supplier_id: undefined }), 'supplier_required');
    expect((await order({ supplier_id: undefined, supplier_name: 'X', supplier_cui: 'RO9' })).supplier_cui).toBe('RO9');
    const byCui = await order({ supplier_id: undefined, supplier_name: 'typed', supplier_cui: 'RO123' });
    expect(byCui).toMatchObject({ supplier_id: supplier.id, supplier_name: 'Furnizor SRL' });
    rows('partners')[0]!.is_active = false;
    await refusal(order(), 'supplier_inactive');
    await refusal(order({ supplier_id: undefined, supplier_name: 'typed', supplier_cui: 'RO123' }), 'supplier_inactive');
  });

  it('an order moves draft, approved, received; cancel only before receipt', async () => {
    const { host, rows, order } = await setup();
    const o = await order();
    rows('procurement_orders')[0]!.created_by = 'u_author';
    await refusal(run('receiveOrder', { id: o.id }, host), 'order_not_approved');
    expect((await run('approveOrder', { id: o.id }, host)).status).toBe('approved');
    await refusal(run('approveOrder', { id: o.id }, host), 'order_not_draft');
    await refusal(run('deleteDraft', { id: o.id }, host), 'order_not_draft');
    expect((await run('receiveOrder', { id: o.id }, host)).received_at).toBeString();
    await refusal(run('cancelOrder', { id: o.id, reason: 'x' }, host), 'order_not_cancellable');
    const second = await order();
    rows('procurement_orders')[1]!.created_by = 'u_author';
    const c = await run('cancelOrder', { id: second.id, reason: 'buget' }, host);
    expect(c).toMatchObject({ status: 'cancelled', cancellation_reason: 'buget' });
    // Each decision is a row of the collection both actions are gated on, and
    // names the order's author, so a row rule can keep them from deciding it.
    expect(rows('procurement_order_decisions').map((d) => [d.order_id, d.decision, d.reason, d.order_author])).toEqual([
      [o.id, 'approved', null, 'u_author'],
      [c.id, 'cancelled', 'buget', 'u_author'],
    ]);
    await refusal(run('approveOrder', { id: crypto.randomUUID() }, host), 'order_not_found');
  });

  it('deleteDraft removes only a draft', async () => {
    const { host, rows, order } = await setup();
    const o = await order();
    await run('deleteDraft', { id: o.id }, host);
    expect(rows('procurement_orders')).toHaveLength(0);
  });

  it('a reception note takes the approved order supplier and is confirmed once', async () => {
    const { host, rows, order } = await setup();
    const o = await order();
    const items = [{ description: 'A4', ordered_qty: 3, received_qty: 2, unit_price: 10.1 }];
    await refusal(run('createReceptionNote', { number: 'NIR-1', date: '2026-03-20', order_id: o.id, items }, host), 'order_not_approved');
    await run('approveOrder', { id: o.id }, host);
    const n = await run('createReceptionNote', { number: 'NIR-1', date: '2026-03-20', order_id: o.id, supplier_name: 'other', items }, host);
    expect(n).toMatchObject({ supplier_name: 'Furnizor SRL', currency: 'RON', total_value: 20.2, status: 'draft' });
    expect((await run('confirmReceptionNote', { id: n.id }, host)).status).toBe('confirmed');
    await refusal(run('confirmReceptionNote', { id: n.id }, host), 'note_not_draft');
    await refusal(run('createReceptionNote', { number: 'NIR-2', date: '2026-03-20', items }, host), 'supplier_required');
    // Without items, all that the order names was received.
    const whole = await run('createReceptionNote', { number: 'NIR-3', date: '2026-03-20', order_id: o.id }, host);
    expect(whole.total_value).toBe(30.35);
    expect(rows('procurement_reception_lines').filter((l) => l.note_id === whole.id).map((l) => [l.description, l.ordered_qty, l.received_qty])).toEqual([
      ['A4', 3, 3],
      ['A3', 1, 1],
    ]);
    await refusal(run('createReceptionNote', { number: 'NIR-4', date: '2026-03-20', supplier_name: 'X' }, host), 'items_required');
  });

  it('evaluateSupplier replaces the same period', async () => {
    const { host, rows, supplier } = await setup();
    const ev = (q: number) => run('evaluateSupplier', { supplier_id: supplier.id, period: '2026-Q1', quality_score: q, delivery_score: 4, price_score: 4 }, host);
    expect((await ev(5)).overall_score).toBe(4.33);
    expect((await ev(1)).overall_score).toBe(3);
    expect(rows('procurement_supplier_evaluations')).toHaveLength(1);
  });

  it('budgetReport charges approved and received orders to their line', async () => {
    const { host, order } = await setup();
    const line = seed(host, 'procurement_budget_lines', { code: '20.01', name: 'Furnituri', year: 2026, allocated: '100.00', currency: 'RON' });
    seed(host, 'procurement_budget_lines', { code: '10.01', name: 'Salarii', year: 2025, allocated: '5' });
    const o = await order({ budget_line_id: line.id });
    await order({ budget_line_id: line.id }); // a draft spends nothing
    await run('approveOrder', { id: o.id }, host);
    const { data } = (await run('budgetReport', { year: 2026 }, host)) as unknown as { data: Row[] };
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ code: 20.01, spent: 36.72, remaining: 63.28 });
    expect(await run('budgetRemaining', { id: line.id }, host)).toBe(63.28 as never);
    await refusal(order({ budget_line_id: line.id, currency: 'EUR' }), 'budget_currency');
  });

  it('spendingReport sums a year per currency', async () => {
    const { host, order } = await setup();
    for (const extra of [{}, { currency: 'EUR' }, { date: '2025-12-31' }, { category: 'IT' }]) {
      const o = await order(extra);
      await run('approveOrder', { id: o.id }, host);
    }
    await order(); // draft
    const by = async (by: string) => ((await run('spendingReport', { by, year: 2026 }, host)) as unknown as { rows: Row[] }).rows;
    expect(await by('month')).toEqual([
      { month: '2026-03', currency: 'RON', total: 73.44, count: 2 },
      { month: '2026-03', currency: 'EUR', total: 36.72, count: 1 },
    ]);
    expect(await by('category')).toHaveLength(3);
    expect(await by('supplier')).toEqual([
      { supplier_name: 'Furnizor SRL', supplier_cui: 'RO123', currency: 'RON', total: 73.44, count: 2 },
      { supplier_name: 'Furnizor SRL', supplier_cui: 'RO123', currency: 'EUR', total: 36.72, count: 1 },
    ]);
  });
});

describe('the hourly job', () => {
  it('expires an active contract past its end date, and no other', async () => {
    const { host, rows } = fakeHost();
    const add = (status: string, end_date: string | null, auto_renew = false) =>
      seed(host, 'procurement_contracts', { number: `C-${rows('procurement_contracts').length}`, title: 'C', status, end_date, auto_renew });
    await add('active', '2020-01-31');
    await add('active', '2020-01-31', true);
    await add('active', '2999-01-31');
    await add('active', null);
    await add('draft', '2020-01-31');
    await host.job('contracts');
    expect(rows('procurement_contracts').map((c) => c.status)).toEqual(['expired', 'active', 'active', 'active', 'draft']);
  });
});
