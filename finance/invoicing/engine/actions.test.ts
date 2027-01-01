// The invoicing actions over an in-memory data API: the filter operators they
// use (eq, in), `expect` on update, and paging. The engine's own data API and
// its checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal, todayIn } from '@zveltio/sdk/extension';
import { invoicingActions as a, documentHtml, isValidCnp, isValidCui, runDue } from './actions';
import jobs from './jobs';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  invoices: { status: 'draft', amount_paid: 0 },
  credit_notes: { status: 'draft', applied_amount: 0 },
};

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  let busy = 0;
  const printed: string[] = [];
  const rows = (c: string) => (tables[c] ??= []);
  const match = (r: Row, filter: Row) =>
    Object.entries(filter).every(([k, cond]) => {
      if (cond === null || typeof cond !== 'object') return r[k] === cond;
      const [op, v] = Object.entries(cond)[0] as [string, unknown];
      if (op === 'in') return (v as unknown[]).includes(r[k]);
      if (op === 'neq') return r[k] !== v;
      if (op === 'lt') return r[k] != null && String(r[k]) < String(v);
      throw new Error(`op ${op}`);
    });
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    pdf: { render: async (html: string) => new TextEncoder().encode(html) },
    files: { put: async (b: Uint8Array) => ({ id: `file-${printed.push(new TextDecoder().decode(b))}` }) },
    collections: {
      read: async (c: string, id: string) => {
        const r = rows(c).find((x) => x.id === id);
        return r ? { ...r } : null;
      },
      list: async (c: string, q: { filter?: Row; sort?: string; order?: 'asc' | 'desc'; limit?: number; page?: number } = {}) => {
        let out = rows(c).filter((r) => match(r, q.filter ?? {}));
        if (q.sort) out = [...out].sort((x, y) => String(x[q.sort!]).localeCompare(String(y[q.sort!]), 'en', { numeric: true }));
        // As the data API: without `order`, descending.
        if (q.sort && q.order !== 'asc') out.reverse();
        const lim = q.limit ?? 100;
        const from = ((q.page ?? 1) - 1) * lim;
        return { records: out.slice(from, from + lim).map((r) => ({ ...r })) };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `00000000-0000-0000-0000-${String(++seq).padStart(12, '0')}`, created_at: String(seq).padStart(6, '0'), ...DEFAULTS[c], ...data };
        if (c === 'company_profile' && rows(c).some((r) => r.singleton === row.singleton)) throw new Error('unique: singleton');
        rows(c).push(row);
        return { ...row };
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id);
        if (!row) throw new ActionRefusal(404, 'not_found', '');
        // A concurrent claim that lands between this read and this write.
        if (c === 'document_series' && busy > 0) {
          busy--;
          row.next_number = Number(row.next_number) + 1;
        }
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.map(String).includes(String(row[k]))) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return { ...Object.assign(row, data) };
      },
      delete: async (c: string, id: string) => {
        tables[c] = rows(c).filter((r) => r.id !== id);
      },
    },
  };
  return { host, rows, printed, contend: (n: number) => (busy = n) };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

async function setup() {
  const f = fakeHost();
  await f.host.collections.insert('document_series', { doc_type: 'invoice', series: 'INV', next_number: 7, padding: 4, is_default: true });
  await f.host.collections.insert('document_series', { doc_type: 'invoice', series: 'OLD', next_number: 1, padding: 2, is_default: false });
  await f.host.collections.insert('document_series', { doc_type: 'credit_note', series: 'CN', next_number: 1, padding: 3, is_default: true });
  await f.host.collections.insert('company_profile', { name: 'Acme', legal_name: 'Acme SRL', tax_id: '14399840', country: 'RO', iban: 'RO49AAAA1B31007593840000' });
  return f;
}

const BASE = {
  client_name: 'Client SRL',
  due_date: '2026-11-30',
  issue_date: '2026-10-30',
  lines: [
    { description: 'Consulting', quantity: 2, unit_price: 100, tax_rate: 19 },
    { description: 'Produce', quantity: 1, unit_price: 50, tax_rate: 9 },
  ],
};

/** Create and send: the number is claimed when a draft is sent. */
async function issue(host: unknown, input: Row) {
  const inv = (await a.createInvoice(input, host as never)) as Row;
  return (await a.sendInvoice({ id: inv.id }, host as never)) as Row;
}

describe('createInvoice', () => {
  it('a line with no rate takes the invoice\'s, or the standard one', async () => {
    const { host } = await setup();
    const lines = [{ description: 'x', quantity: 1, unit_price: 100 }];
    const std = (await a.createInvoice({ ...BASE, lines }, host as never)) as Row;
    const own = (await a.createInvoice({ ...BASE, tax_rate: 11, lines }, host as never)) as Row;
    expect([std.tax_rate, std.total]).toEqual([21, 121]);
    expect([own.tax_rate, own.total]).toEqual([11, 111]);
  });

  it('drafts without a number, snapshots the seller and totals the lines per rate', async () => {
    const { host, rows } = await setup();
    const inv = (await a.createInvoice({ ...BASE, discount_percent: 10 }, host as never)) as Row;
    expect(inv.number).toBeUndefined();
    expect(rows('document_series')[0].next_number).toBe(7);
    expect(((await a.sendInvoice({ id: inv.id }, host as never)) as Row).number).toBe('INV-0007');
    expect(inv.seller_name).toBe('Acme SRL');
    expect(inv.subtotal).toBe(225);
    expect(inv.discount_amount).toBe(25);
    expect(inv.tax_amount).toBe(38.25); // 180 × 19% + 45 × 9%
    expect(inv.total).toBe(263.25);
    expect(inv.vat_breakdown).toEqual([
      { rate: 19, base: 180, vat: 34.2 },
      { rate: 9, base: 45, vat: 4.05 },
    ]);
    expect(rows('invoice_lines').map((l) => l.total)).toEqual([214.2, 49.05]);
    expect(rows('document_series')[0].next_number).toBe(8);
  });

  it('numbers from a named series, and blank form fields are not values', async () => {
    const { host } = await setup();
    const inv = await issue(host, { ...BASE, series: 'OLD', client_email: '', due_date: '', due_days: 14 });
    expect(inv.number).toBe('OLD-01');
    expect(inv.client_email).toBeNull();
    expect(inv.due_date).toBe('2026-11-13');
  });

  it('reads the series again when a concurrent claim moved it', async () => {
    const { host, contend } = await setup();
    contend(1);
    expect((await issue(host, BASE)).number).toBe('INV-0008');
  });

  it('charges no VAT under reverse charge, and keeps the line rates', async () => {
    const { host } = await setup();
    const inv = (await a.createInvoice({ ...BASE, vat_regime: 'reverse_charge' }, host as never)) as Row;
    expect(inv.tax_amount).toBe(0);
    expect(inv.total).toBe(250);
  });

  it('a firm that is not registered for VAT charges none, and its documents say why', async () => {
    const { host, rows, printed } = await setup();
    const reason = 'Regim special de scutire, art. 310 din Codul fiscal';
    Object.assign(rows('company_profile')[0], { vat_payer: false, vat_exemption_reason: reason });
    const inv = (await a.createInvoice({ ...BASE, tax_rate: 21 }, host as never)) as Row;
    expect(inv).toMatchObject({ vat_regime: 'not_registered', vat_exemption_reason: reason, tax_rate: 0, tax_amount: 0, total: 250 });
    expect(rows('invoice_lines').map((l) => l.tax_rate)).toEqual([0, 0]);
    await refusal(a.createInvoice({ ...BASE, vat_regime: 'standard' }, host as never), 'seller_not_vat_registered');
    await a.renderInvoice({ id: inv.id }, host as never);
    expect(printed.at(-1)).toContain(`Neplătitor de TVA — ${reason}`);
    const lines = [{ description: 'x', unit_price: 100, tax_rate: 21 }];
    for (const original_invoice_id of [inv.id, undefined]) {
      const cn = (await a.createCreditNote({ client_name: 'C', reason: 'Retur', original_invoice_id, lines }, host as never)) as Row;
      expect(cn).toMatchObject({ tax_amount: 0, total: 100 });
      await a.renderCreditNote({ id: cn.id }, host as never);
      expect(printed.at(-1)).toContain(`Neplătitor de TVA — ${reason}`);
    }
  });

  it('VAT on collection is the regime of a firm that says so, unless the invoice names another', async () => {
    const { host, rows } = await setup();
    rows('company_profile')[0].vat_on_collection = true;
    expect(await a.createInvoice({ ...BASE, vat_regime: '' }, host as never)).toMatchObject({ vat_regime: 'vat_on_collection', total: 292.5 });
    expect(await a.createInvoice({ ...BASE, vat_regime: 'standard' }, host as never)).toMatchObject({ vat_regime: 'standard' });
  });

  it('a credit note gives back no VAT when its invoice charged none', async () => {
    const { host } = await setup();
    const inv = (await a.createInvoice({ ...BASE, vat_regime: 'reverse_charge' }, host as never)) as Row;
    const cn = await a.createCreditNote({ reason: 'Retur', original_invoice_id: inv.id, lines: [{ description: 'x', unit_price: 100 }] }, host as never);
    expect(cn).toMatchObject({ tax_amount: 0, total: 100 });
  });

  it('a private person may have their CNP on the invoice, a company may not', async () => {
    const { host } = await setup();
    const inv = await a.createInvoice({ ...BASE, client_type: 'individual', client_tax_id: '9000101000003' }, host as never);
    expect(inv).toMatchObject({ client_tax_id: '9000101000003' });
    await refusal(a.createInvoice({ ...BASE, client_type: 'individual', client_tax_id: '9000101000004' }, host as never), 'client_tax_id_invalid');
    await refusal(a.createInvoice({ ...BASE, client_type: 'company', client_tax_id: '9000101000003' }, host as never), 'client_tax_id_invalid');
  });

  it('refuses what an invoice may not be', async () => {
    const { host, rows } = await setup();
    await refusal(a.createInvoice({ ...BASE, client_type: 'company' }, host as never), 'client_tax_id_required');
    await refusal(a.createInvoice({ ...BASE, client_tax_id: 'RO14399841' }, host as never), 'client_tax_id_invalid');
    await refusal(a.createInvoice({ ...BASE, vat_regime: 'exempt' }, host as never), 'exemption_reason_required');
    await refusal(a.createInvoice({ ...BASE, currency: 'EUR' }, host as never), 'exchange_rate_required');
    await refusal(a.createInvoice({ ...BASE, doc_type: 'delivery_note' }, host as never), 'delegate_required');
    await refusal(a.createInvoice({ ...BASE, doc_type: 'proforma' }, host as never), 'no_series');
    expect(rows('document_series')[0].next_number).toBe(7);
    // A foreign buyer's code is not held to the Romanian check digit.
    await a.createInvoice({ ...BASE, client_tax_id: 'DE123456789', client_country: 'DE' }, host as never);
  });
});

describe('sendInvoice and deleteDraft', () => {
  it('a draft is sent once, and a deleted draft leaves no gap in the series', async () => {
    const { host, rows } = await setup();
    const gone = (await a.createInvoice(BASE, host as never)) as Row;
    expect(await a.deleteDraft({ id: gone.id }, host as never)).toEqual({ deleted: gone.id });
    expect(rows('invoices')).toHaveLength(0);
    const inv = await issue(host, BASE);
    expect(inv).toMatchObject({ status: 'sent', number: 'INV-0007', series: 'INV' });
    await refusal(a.sendInvoice({ id: inv.id }, host as never), 'invoice_not_draft');
    await refusal(a.deleteDraft({ id: inv.id }, host as never), 'invoice_not_draft');
    expect(rows('invoices')).toHaveLength(1);
  });

  it('a draft numbered before 2.1.0 keeps its number', async () => {
    const { host, rows } = await setup();
    const old = await host.collections.insert('invoices', { doc_type: 'invoice', number: 'INV-0003', series: 'INV' });
    expect(await a.sendInvoice({ id: old.id }, host as never)).toMatchObject({ number: 'INV-0003', status: 'sent' });
    expect(rows('document_series')[0].next_number).toBe(7);
  });

  it('cancels an unpaid invoice, never a paid or cancelled one', async () => {
    const { host, rows } = await setup();
    const inv = await issue(host, BASE);
    expect(await a.cancelInvoice({ id: inv.id }, host as never)).toMatchObject({ status: 'cancelled' });
    await refusal(a.cancelInvoice({ id: inv.id }, host as never), 'precondition_failed');
    rows('invoices')[0].status = 'paid';
    await refusal(a.cancelInvoice({ id: inv.id }, host as never), 'precondition_failed');
    await refusal(a.cancelInvoice({ id: '00000000-0000-0000-0000-999999999999' }, host as never), 'invoice_not_found');
  });
});

describe('series', () => {
  it('a new series counts from its start number', async () => {
    const { host } = await setup();
    await a.createSeries({ doc_type: 'invoice', series: 'NEW', next_number: 41, padding: '', is_default: false }, host as never);
    expect(await issue(host, { ...BASE, series: 'NEW' })).toMatchObject({ number: 'NEW-41', series: 'NEW' });
  });

  it('claims quote numbers, from the quote series only', async () => {
    const { host } = await setup();
    await refusal(a.claimQuoteNumber({}, host as never), 'no_series');
    await host.collections.insert('document_series', { doc_type: 'quote', series: 'Q', next_number: 5, padding: 3, is_default: true });
    expect(await a.claimQuoteNumber({ series: '' }, host as never)).toEqual({ number: 'Q-005', series: 'Q' });
    expect(await a.claimQuoteNumber({}, host as never)).toEqual({ number: 'Q-006', series: 'Q' });
  });
});

describe('payments and credit notes', () => {
  async function sent() {
    const f = await setup();
    const inv = await issue(f.host, { ...BASE, lines: [{ description: 'x', quantity: 1, unit_price: 100, tax_rate: 19 }] });
    return { ...f, id: String(inv.id) };
  }

  it('a payment adds to the balance; without an amount it settles the rest', async () => {
    const { host, rows, id } = await sent();
    await refusal(a.recordPayment({ id, amount: 200 }, host as never), 'exceeds_outstanding');
    const first = (await a.recordPayment({ id, amount: 19 }, host as never)) as { invoice: Row };
    expect(first.invoice.status).toBe('partially_paid');
    const rest = (await a.recordPayment({ id }, host as never)) as { invoice: Row; payment: Row };
    expect(rest.payment.amount).toBe(100);
    expect(rest.invoice.status).toBe('paid');
    expect(rest.invoice.paid_at).toBeString();
    expect(rows('invoice_payments')).toHaveLength(2);
    await refusal(a.recordPayment({ id }, host as never), 'invoice_not_payable');
  });

  it('a draft takes no payment', async () => {
    const { host } = await setup();
    const inv = (await a.createInvoice(BASE, host as never)) as Row;
    await refusal(a.recordPayment({ id: inv.id }, host as never), 'invoice_not_payable');
  });

  it("a credit note takes its client from the invoice it corrects, and is refused with neither", async () => {
    const { host, id } = await sent();
    const lines = [{ description: 'x', unit_price: 10 }];
    const cn = (await a.createCreditNote({ client_name: '', reason: 'Return', original_invoice_id: id, lines }, host as never)) as Row;
    expect(cn.client_name).toBe(BASE.client_name);
    await refusal(a.createCreditNote({ reason: 'Return', lines }, host as never), 'client_required');
  });

  it('a credit note credits at most what is outstanding, and keeps the rest for another invoice', async () => {
    const { host, rows, id } = await sent();
    const cn = (await a.createCreditNote(
      { client_name: 'Client SRL', reason: 'Return', original_invoice_id: id, lines: [{ description: 'x', quantity: 2, unit_price: 100 }] },
      host as never,
    )) as Row;
    expect(cn.number).toBeUndefined();
    expect(cn.total).toBe(238);
    await refusal(a.applyCreditNote({ id: cn.id, invoice_id: id }, host as never), 'credit_note_not_issued');
    expect(await a.issueCreditNote({ id: cn.id }, host as never)).toMatchObject({ status: 'issued', number: 'CN-001' });
    await refusal(a.issueCreditNote({ id: cn.id }, host as never), 'credit_note_not_draft');
    expect(await a.applyCreditNote({ id: cn.id, invoice_id: id }, host as never)).toEqual({
      applied_amount: 119,
      credit_note_left: 119,
      invoice_status: 'paid',
    });
    expect(rows('credit_notes')[0]).toMatchObject({ status: 'partially_applied', applied_amount: 119 });
    expect(rows('invoice_payments')[0]).toMatchObject({ invoice_id: id, amount: 119, payment_method: 'credit_note', reference: 'CN-001', credit_note_id: cn.id });
    await refusal(a.applyCreditNote({ id: cn.id, invoice_id: id }, host as never), 'invoice_not_payable');
    const other = await issue(host, { ...BASE, lines: [{ description: 'y', quantity: 1, unit_price: 200, tax_rate: 19 }] });
    expect(await a.applyCreditNote({ id: cn.id, invoice_id: other.id }, host as never)).toMatchObject({ applied_amount: 119, credit_note_left: 0, invoice_status: 'partially_paid' });
    expect(rows('credit_notes')[0].status).toBe('applied');
    await refusal(a.applyCreditNote({ id: cn.id, invoice_id: other.id }, host as never), 'credit_note_not_issued');
    const eur = await issue(host, { ...BASE, currency: 'EUR', exchange_rate: 5 });
    const cn2 = (await a.createCreditNote({ client_name: 'C', reason: 'R', lines: [{ description: 'x' }] }, host as never)) as Row;
    await a.issueCreditNote({ id: cn2.id }, host as never);
    await refusal(a.applyCreditNote({ id: cn2.id, invoice_id: eur.id }, host as never), 'currency_mismatch');
  });
});

describe('documents from documents', () => {
  it('a proforma converts once, into a draft invoice with its lines', async () => {
    const { host, rows } = await setup();
    await host.collections.insert('document_series', { doc_type: 'proforma', series: 'PF', next_number: 1, padding: 3, is_default: true });
    const pf = await issue(host, { ...BASE, doc_type: 'proforma' });
    expect(pf.number).toBe('PF-001');
    const inv = (await a.convertProforma({ id: pf.id }, host as never)) as Row;
    expect(inv).toMatchObject({ doc_type: 'invoice', status: 'draft', converted_from_id: pf.id, total: pf.total });
    expect(((await a.sendInvoice({ id: inv.id }, host as never)) as Row).number).toBe('INV-0007');
    expect(rows('invoice_lines').filter((l) => l.invoice_id === inv.id)).toHaveLength(2);
    await refusal(a.convertProforma({ id: pf.id }, host as never), 'already_converted');
    await refusal(a.convertProforma({ id: inv.id }, host as never), 'not_a_proforma');
  });

  describe('advances on a proforma', () => {
    const lines = [
      { description: 'Mașină', quantity: 2, unit_price: 500, tax_rate: 21 },
      { description: 'Carte', quantity: 1, unit_price: 100, tax_rate: 11 },
    ];
    const proforma = async (over: Row = {}) => {
      const s = await setup();
      await s.host.collections.insert('document_series', { doc_type: 'proforma', series: 'PF', next_number: 1, padding: 3, is_default: true });
      const pf = await issue(s.host, { ...BASE, lines, doc_type: 'proforma', ...over });
      return { ...s, pf, advance: (more: Row) => a.createAdvance({ id: pf.id, ...more }, s.host as never) as Promise<Row> };
    };

    it('an advance has the VAT of each rate, and the final invoice takes it off', async () => {
      const { host, rows, pf, advance } = await proforma();
      expect(pf.total).toBe(1321);
      const adv = await advance({ percent: 30 });
      expect(adv).toMatchObject({ doc_type: 'invoice', status: 'draft', advance_for_id: pf.id, subtotal: 330, tax_amount: 66.3, total: 396.3 });
      expect(rows('invoice_lines').filter((l) => l.invoice_id === adv.id)).toMatchObject([
        { description: expect.stringContaining('PF-001'), unit_price: 300, tax_rate: 21, advance: true },
        { unit_price: 30, tax_rate: 11, advance: true },
      ]);
      await refusal(a.convertProforma({ id: pf.id }, host as never), 'advance_draft');
      const sent = (await a.sendInvoice({ id: adv.id }, host as never)) as Row;
      const final = (await a.convertProforma({ id: pf.id }, host as never)) as Row;
      expect(final).toMatchObject({ subtotal: 770, tax_amount: 154.7, total: 924.7, converted_from_id: pf.id });
      const off = rows('invoice_lines').filter((l) => l.invoice_id === final.id && l.advance);
      expect(off).toMatchObject([
        { description: expect.stringContaining(String(sent.number)), quantity: -1, unit_price: 300 },
        { quantity: -1, unit_price: 30 },
      ]);
      await refusal(a.cancelInvoice({ id: adv.id }, host as never), 'advance_taken_off');
      await refusal(advance({ percent: 10 }), 'already_converted');
    });

    it('takes no more than is left, by percent or by amount, and only on an issued one in lei', async () => {
      const { host, pf, advance } = await proforma();
      await a.sendInvoice({ id: (await advance({ amount: 1000 })).id }, host as never);
      await refusal(advance({ amount: 321.01 }), 'advance_too_large');
      await refusal(advance({}), 'advance_amount');
      await refusal(advance({ amount: 1, percent: 1 }), 'advance_amount');
      // The rest, too: nothing is left to pay on the final invoice, and issuing it closes it.
      await a.sendInvoice({ id: (await advance({ amount: 321 })).id }, host as never);
      const final = (await a.convertProforma({ id: pf.id }, host as never)) as Row;
      expect(final.subtotal).toBe(0);
      expect(Math.abs(Number(final.total))).toBeLessThanOrEqual(0.01);
      const draft = (await a.createInvoice({ ...BASE, doc_type: 'proforma' }, host as never)) as Row;
      await refusal(a.createAdvance({ id: draft.id, percent: 10 }, host as never), 'proforma_not_issued');
    });

    it('a whole advance leaves nothing to pay, a credited one is not taken off, and a discount goes into the prices', async () => {
      const { host, rows, pf, advance } = await proforma({ discount_percent: 10 });
      const credited = (await a.sendInvoice({ id: (await advance({ percent: 50 })).id }, host as never)) as Row;
      const cn = (await a.createCreditNote(
        { original_invoice_id: credited.id, reason: 'R', lines: [{ description: 'x', unit_price: 450, tax_rate: 21 }, { description: 'y', unit_price: 45, tax_rate: 11 }] },
        host as never,
      )) as Row;
      await a.issueCreditNote({ id: cn.id }, host as never);
      await a.sendInvoice({ id: (await advance({ percent: 100 })).id }, host as never);
      const final = (await a.convertProforma({ id: pf.id }, host as never)) as Row;
      expect(final).toMatchObject({ discount_percent: 0, total: 0, tax_amount: 0 });
      expect(rows('invoice_lines').filter((l) => l.invoice_id === final.id).map((l) => [l.quantity, l.unit_price])).toEqual([[2, 450], [1, 90], [-1, 900], [-1, 90]]);
      expect(await a.sendInvoice({ id: final.id }, host as never)).toMatchObject({ status: 'paid' });
    });
  });

  it('a recurring invoice generates the next period in its own series', async () => {
    const { host } = await setup();
    const inv = (await a.createInvoice({ ...BASE, series: 'OLD', issue_date: '2026-11-01', due_date: '2026-11-30', recurring_interval: 'quarterly' }, host as never)) as Row;
    await refusal(a.generateNext({ id: inv.id }, host as never), 'invoice_not_issued');
    await a.sendInvoice({ id: inv.id }, host as never);
    const next = (await a.generateNext({ id: inv.id }, host as never)) as Row;
    expect(next).toMatchObject({ series: 'OLD', issue_date: '2027-02-01', due_date: '2027-03-02', status: 'draft', generated_from_id: inv.id });
    await refusal(a.generateNext({ id: inv.id }, host as never), 'already_generated');
    expect(((await a.sendInvoice({ id: next.id }, host as never)) as Row).number).toBe('OLD-02');
    const jan = (await a.createInvoice({ ...BASE, issue_date: '2027-01-31', due_date: '2027-02-10', recurring_interval: 'monthly' }, host as never)) as Row;
    await host.collections.update('invoices', String(jan.id), { status: 'sent' });
    expect(await a.generateNext({ id: jan.id }, host as never)).toMatchObject({ issue_date: '2027-02-28', due_date: '2027-03-10' });
    const once = (await a.createInvoice(BASE, host as never)) as Row;
    await refusal(a.generateNext({ id: once.id }, host as never), 'not_recurring');
  });

  it('makes the next invoice with the firm as it is now: its bank account and its VAT registration', async () => {
    const { host, rows } = await setup();
    const change = (x: Row) => a.saveCompany(x, host as never);
    await change({ name: 'Mic SRL', iban: 'RO49AAAA1B31007593840000', vat_payer: false, vat_exemption_reason: 'art. 310' });
    const today = todayIn('UTC');
    const issue_date = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`.replace('02-29', '02-28');
    const make = async () => {
      const inv = (await a.createInvoice({ ...BASE, discount_percent: 10, lines: [{ description: 'Abonament', quantity: 2, unit_price: 50, tax_rate: 21 }], issue_date, recurring_interval: 'yearly', automatic: 'issue' }, host as never)) as Row;
      return (await a.sendInvoice({ id: inv.id }, host as never)) as Row;
    };
    const nextOf = (r: Row) => rows('invoices').find((x) => x.generated_from_id === r.id) as Row;
    const lineOf = (r: Row) => rows('invoice_lines').find((l) => l.invoice_id === r.id);

    const free = await make();
    expect(free).toMatchObject({ total: 90, vat_regime: 'not_registered' });
    await change({ vat_payer: true, iban: 'RO09BCYP0000001234567890' });
    await runDue(host as never);
    expect(nextOf(free)).toMatchObject({
      status: 'draft', seller_iban: 'RO09BCYP0000001234567890', vat_regime: 'standard', vat_exemption_reason: null,
      tax_rate: 21, subtotal: 90, discount_amount: 10, tax_amount: 18.9, total: 108.9, vat_breakdown: [{ rate: 21, base: 90, vat: 18.9 }],
    });
    expect(lineOf(nextOf(free))).toMatchObject({ tax_rate: 21, total: 108.9, description: 'Abonament' });

    const taxed = await make();
    await change({ vat_payer: false });
    await runDue(host as never);
    expect(nextOf(taxed)).toMatchObject({ status: 'draft', vat_regime: 'not_registered', vat_exemption_reason: 'art. 310', tax_rate: 0, tax_amount: 0, total: 90 });
    expect(lineOf(nextOf(taxed))).toMatchObject({ tax_rate: 0, total: 90 });
  });

  it('makes the next invoice on its date, and issues it only when that is safe unseen', async () => {
    const { host, rows } = await setup();
    const today = todayIn('UTC');
    // A day every month has, a year back: yearly invoices fall due on the day itself.
    const lastYear = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`.replace('02-29', '02-28');
    const make = async (extra: Row) => {
      const inv = (await a.createInvoice({ ...BASE, issue_date: lastYear, recurring_interval: 'yearly', ...extra }, host as never)) as Row;
      return (await a.sendInvoice({ id: inv.id }, host as never)) as Row;
    };
    const nextOf = (r: Row) => rows('invoices').filter((x) => x.generated_from_id === r.id);
    const hand = await make({});
    const draft = await make({ automatic: 'draft' });
    const issue = await make({ automatic: 'issue' });
    const euro = await make({ automatic: 'issue', currency: 'EUR', exchange_rate: 5 });
    const late = await make({ automatic: 'issue', issue_date: '2020-01-10' });
    const early = await make({ automatic: 'issue', issue_date: today });
    expect(await runDue(host as never)).toEqual({ made: 4, issued: today.endsWith('02-29') ? 0 : 1 });
    expect([hand, early].flatMap(nextOf)).toEqual([]);
    expect(nextOf(draft)).toMatchObject([{ status: 'draft', automatic: 'draft' }]);
    expect(nextOf(euro)).toMatchObject([{ status: 'draft', automatic: 'issue' }]);
    expect(nextOf(late)).toMatchObject([{ status: 'draft', issue_date: '2021-01-10' }]);
    if (!today.endsWith('02-29')) expect(nextOf(issue)).toMatchObject([{ status: 'sent', issue_date: today, automatic: 'issue' }]);
    expect(rows('invoices').find((r) => r.id === issue.id)).toMatchObject({ automatic: 'by_hand' });
    // The choice moved on, so nothing is made twice, nor again after a draft is deleted.
    await a.deleteDraft({ id: nextOf(draft)[0].id }, host as never);
    await jobs.recurring({}, host as never);
    expect(nextOf(draft)).toEqual([]);
    expect(rows('invoices')).toHaveLength(9);

    await refusal(a.automateNext({ id: euro.id, automatic: 'draft' }, host as never), 'already_generated');
    const once = (await a.createInvoice(BASE, host as never)) as Row;
    await refusal(a.automateNext({ id: once.id, automatic: 'issue' }, host as never), 'not_recurring');
    expect(await a.automateNext({ id: early.id, automatic: 'by_hand' }, host as never)).toMatchObject({ automatic: 'by_hand' });
  });

  it('e-mails what the clock issued, once, and says why one did not go', async () => {
    const { host, rows } = await setup();
    const today = todayIn('UTC');
    const lastMonth = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
    const issue_date = `${lastMonth.toISOString().slice(0, 7)}-${today.slice(8)}`;
    const queued = async (x: Row = {}) =>
      host.collections.insert('invoices', { doc_type: 'invoice', status: 'sent', number: 'INV-9', issue_date: today, total: 10, currency: 'RON', client_email: 'c@x.test', email_status: 'queued', ...x });
    const inv = (await a.createInvoice({ ...BASE, issue_date, recurring_interval: 'monthly', client_email: 'c@x.test' }, host as never)) as Row;
    await a.sendInvoice({ id: inv.id }, host as never);
    await a.automateNext({ id: inv.id, automatic: 'send' }, host as never);
    // The 29th to the 31st have no such day in every month: the next one is then not due today.
    if (new Date(`${issue_date}T00:00:00Z`).toISOString().slice(0, 10) === issue_date) {
      await jobs.recurring({}, host as never);
      expect(rows('invoices').find((r) => r.generated_from_id === inv.id)).toMatchObject({ status: 'sent', automatic: 'send', email_status: 'queued' });
      await a.cancelInvoice({ id: rows('invoices').find((r) => r.generated_from_id === inv.id)?.id }, host as never);
      expect(rows('invoices').find((r) => r.generated_from_id === inv.id)).toMatchObject({ status: 'cancelled', email_status: null });
    }

    const good = await queued({ number: 'INV/0010', language: 'en' });
    const nobody = await queued({ client_email: null });
    const refused = await queued({ client_email: 'no@x.test' });
    const cut = await queued({ email_status: 'sending', emailed_at: '2026-01-01T00:00:00.000Z' });
    const busy = await queued({ email_status: 'sending', emailed_at: new Date().toISOString() });
    const cancelled = await queued({ status: 'cancelled' });
    const out: Row[] = [];
    const h = {
      ...host,
      mail: {
        send: async (m: Row) => {
          // Claimed before it is sent.
          expect(rows('invoices').some((r) => r.email_status === 'sending' && r.client_email === (m.to as string[])[0])).toBe(true);
          if ((m.to as string[])[0] === 'no@x.test') throw new Error('550 no such mailbox');
          out.push(m);
        },
      },
    };
    const state = (r: Row) => rows('invoices').find((x) => x.id === r.id);
    await jobs.emails({}, h as never);
    await jobs.emails({}, h as never);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ to: ['c@x.test'], attachments: [{ filename: 'INV-0010.pdf', contentType: 'application/pdf' }] });
    expect(String(out[0].text)).toStartWith('Hello,');
    expect(new TextDecoder().decode((out[0].attachments as { content: Uint8Array }[])[0].content)).toContain('INV/0010');
    expect(state(good)).toMatchObject({ email_status: 'sent', email_error: null });
    expect(state(nobody)).toMatchObject({ email_status: 'no_address' });
    expect(state(refused)).toMatchObject({ email_status: 'failed', email_error: '550 no such mailbox' });
    expect(state(cut)).toMatchObject({ email_status: 'unknown' });
    expect(state(busy)).toMatchObject({ email_status: 'sending' });
    expect(state(cancelled)).toMatchObject({ email_status: 'queued' });

    await refusal(a.retryEmail({ id: good.id }, h as never), 'email_not_failed');
    await refusal(a.retryEmail({ id: nobody.id, client_email: '' }, h as never), 'no_client_email');
    await a.retryEmail({ id: nobody.id, client_email: 'new@x.test' }, h as never);
    await jobs.emails({}, h as never);
    expect(out[1]).toMatchObject({ to: ['new@x.test'] });
    const once = (await a.createInvoice({ ...BASE, recurring_interval: 'monthly', client_email: '' }, host as never)) as Row;
    await refusal(a.automateNext({ id: once.id, automatic: 'send' }, host as never), 'no_client_email');
  });

  it('marks sent invoices past due overdue', async () => {
    const { host, rows } = await setup();
    const late = (await a.createInvoice({ ...BASE, due_date: '2020-01-01' }, host as never)) as Row;
    const notYet = (await a.createInvoice({ ...BASE, due_date: '2999-01-01' }, host as never)) as Row;
    for (const r of [late, notYet]) await host.collections.update('invoices', String(r.id), { status: 'sent' });
    expect(await a.markOverdue({}, host as never)).toEqual({ marked: 1 });
    expect(rows('invoices').map((r) => r.status)).toEqual(['overdue', 'sent']);
    await host.collections.update('invoices', String(late.id), { status: 'sent' });
    await jobs.overdue({}, host as never);
    expect(rows('invoices').map((r) => r.status)).toEqual(['overdue', 'sent']);
  });

  it('prints a document in its language, or once in another', async () => {
    const { host, printed } = await setup();
    const inv = (await a.createInvoice({ ...BASE, language: 'en' }, host as never)) as Row;
    await a.renderInvoice({ id: inv.id }, host as never);
    expect(printed[0]).toContain('<html lang="en">');
    expect(printed[0]).toContain('DRAFT, not numbered');
    // No Romanian word is left behind.
    expect(printed[0]).not.toMatch(/[ăâîșț]|Data |Furnizor|Descriere|TVA|CUI/i);
    await a.renderInvoice({ id: inv.id, language: 'de' }, host as never);
    expect(printed[1]).toContain('RECHNUNG');
    await a.sendInvoice({ id: inv.id }, host as never);
    const cn = (await a.createCreditNote({ original_invoice_id: inv.id, reason: 'Return', lines: [{ description: 'Consulting', unit_price: 100, tax_rate: 19 }] }, host as never)) as Row;
    await a.renderCreditNote({ id: cn.id }, host as never);
    expect(printed[2]).toContain('CREDIT NOTE');
    expect(printed[2]).toMatch(/Reason: Return\. Corrects invoice .* of /);
  });

  it('hands an issued invoice to the Mail extension, in its language', async () => {
    const { host, printed } = await setup();
    const sent: unknown[][] = [];
    const answer = { view: 'mail.compose', params: { id: 'd1' } };
    const h = { ...host, actions: { run: async (...call: unknown[]) => (sent.push(call), answer) } };
    const draft = (await a.createInvoice({ ...BASE, client_email: 'c@x.test', language: 'en' }, h as never)) as Row;
    await refusal(a.emailInvoice({ id: draft.id }, h as never), 'invoice_not_issued');
    await a.sendInvoice({ id: draft.id }, h as never);
    expect(await a.emailInvoice({ id: draft.id }, h as never)).toMatchObject({ view: { collection: 'mail_drafts', filter: [{ field: 'id', op: 'eq', value: 'd1' }] } });
    expect(printed).toHaveLength(1);
    expect(sent[0].slice(0, 2)).toEqual(['communications/mail', 'newDraft']);
    expect(sent[0][2]).toEqual({
      to: ['c@x.test'],
      subject: 'INVOICE INV-0007, Acme SRL',
      text: 'Hello,\n\nPlease find attached: INVOICE INV-0007\nIssue date: 2026-10-30\nTOTAL DUE: 292.50 RON\nDue date: 2026-11-30\n\nKind regards,\nAcme SRL',
      attachments: [{ id: 'file-1', name: 'INV-0007.pdf', type: 'application/pdf' }],
    });
    const none = { ...h, actions: { run: async () => Promise.reject(Object.assign(new Error('absent'), { status: 404 })) } };
    await refusal(a.emailInvoice({ id: draft.id }, none as never), 'mail_missing');
  });

  it('prints an invoice and a credit note, escaping what was typed', async () => {
    const { host, printed } = await setup();
    const inv = (await a.createInvoice({ ...BASE, client_name: '<script>x</script>', client_address: 'Str. Lungă 1' }, host as never)) as Row;
    expect(await a.renderInvoice({ id: inv.id }, host as never)).toEqual({ file: 'file-1' });
    expect(printed[0]).toContain('&lt;script&gt;');
    expect(printed[0]).not.toContain('<script>');
    expect(printed[0]).toContain('Acme SRL');
    expect(printed[0]).toContain('CIORNĂ');
    await a.sendInvoice({ id: inv.id }, host as never);
    const cn = (await a.createCreditNote({ original_invoice_id: inv.id, reason: 'Retur', lines: [{ description: 'Consulting', unit_price: 100, tax_rate: 19 }] }, host as never)) as Row;
    await a.issueCreditNote({ id: cn.id }, host as never);
    await a.renderCreditNote({ id: cn.id }, host as never);
    for (const text of ['NOTĂ DE CREDIT', 'nr. CN-001', 'Str. Lungă 1', 'Acme SRL', 'Corectează factura INV-0007 din 2026-10-30', 'TOTAL CREDITAT']) {
      expect(printed[1]).toContain(text);
    }
    expect(printed[1]).not.toContain('Scadență');
    expect(documentHtml({ doc_type: 'proforma', number: 'P-1' }, [])).toContain('FACTURĂ PROFORMĂ');
  });

  it('prints the lines in the order they were typed', async () => {
    const { host, printed } = await setup();
    const lines = ['Prima', 'A doua', 'A treia'].map((description) => ({ description, unit_price: 1 }));
    const inv = (await a.createInvoice({ ...BASE, lines }, host as never)) as Row;
    await a.renderInvoice({ id: inv.id }, host as never);
    expect(printed[0].match(/Prima|A doua|A treia/g)).toEqual(['Prima', 'A doua', 'A treia']);
  });

  it('a line takes from its product what it leaves out', async () => {
    const { host, rows } = await setup();
    const p = await host.collections.insert('products', { sku: 'ORA', name: 'Consultanță', unit: 'oră', sale_price: 200, currency: 'RON', tax_rate: 21, is_active: true });
    await host.collections.insert('products', { sku: 'OLD', name: 'Retired', currency: 'RON', is_active: false });
    const make = (line: Row, more: Row = {}) => a.createInvoice({ ...BASE, ...more, lines: [line] }, host as never);
    expect(((await make({ product: 'ORA', quantity: 2 })) as Row).total).toBe(484);
    expect(rows('invoice_lines').at(-1)).toMatchObject({ product_id: p.id, description: 'Consultanță', unit: 'oră', unit_price: 200, tax_rate: 21 });
    await make({ product: 'ORA', description: 'Analiză', unit_price: 150 });
    expect(rows('invoice_lines').at(-1)).toMatchObject({ product_id: p.id, description: 'Analiză', unit_price: 150, tax_rate: 21 });
    await refusal(make({ product: 'OLD' }), 'product_not_found');
    await refusal(make({ quantity: 1 }), 'line_empty');
    await refusal(make({ product: 'ORA' }, { currency: 'EUR', exchange_rate: 5 }), 'product_currency');
  });

  it('copies the partner it is made out to, and keeps the copy', async () => {
    const { host, rows } = await setup();
    const { client_name: _, due_date: __, ...form } = BASE;
    const add = (p: Row) => host.collections.insert('partners', { country: 'RO', type: 'company', payment_terms: 15, ...p });
    const firm = await add({ name: 'Alfa', legal_name: 'Alfa SRL', tax_id: '14399840', vat_payer: true, city: 'Cluj', email: 'a@alfa.test' });
    const inv = (await a.createInvoice({ ...form, client_id: firm.id, client_email: '', client_city: 'Turda' }, host as never)) as Row;
    expect(inv).toMatchObject({ client_id: firm.id, client_type: 'company', client_name: 'Alfa SRL', client_tax_id: 'RO14399840', client_city: 'Turda', client_email: 'a@alfa.test', due_date: '2026-11-14' });
    await host.collections.update('partners', String(firm.id), { name: 'Beta', legal_name: null });
    expect(rows('invoices').find((i) => i.id === inv.id)?.client_name).toBe('Alfa SRL');
    const noCode = await add({ name: 'Gama SRL' });
    await refusal(a.createInvoice({ ...form, client_id: noCode.id }, host as never), 'client_tax_id_required');
    const person = await add({ name: 'Ana Pop', type: 'individual' });
    expect(await a.createInvoice({ ...form, client_id: person.id }, host as never)).toMatchObject({ client_type: 'individual', client_name: 'Ana Pop', client_tax_id: null });
    const abroad = await add({ name: 'Delta GmbH', tax_id: 'DE123456789', vat_payer: true, country: 'DE' });
    expect(await a.createInvoice({ ...form, client_id: abroad.id }, host as never)).toMatchObject({ client_tax_id: 'DE123456789', client_country: 'DE' });
    await refusal(a.createInvoice(form, host as never), 'client_required');
    const note = (client_id: unknown, original_invoice_id?: unknown) => a.createCreditNote({ client_id, original_invoice_id, reason: 'x', lines: [{ description: 'y', unit_price: 1 }] }, host as never);
    expect(await note(person.id)).toMatchObject({ client_id: person.id, client_name: 'Ana Pop' });
    await refusal(note(person.id, inv.id), 'client_mismatch');
  });
});

describe('saveCompany', () => {
  it('edits the one profile, or creates it', async () => {
    const { host, rows } = fakeHost();
    await a.saveCompany({ name: 'A', tax_id: '' }, host as never);
    await a.saveCompany({ id: 'ignored', name: 'B', city: 'Cluj' }, host as never);
    expect(rows('company_profile')).toHaveLength(1);
    expect(rows('company_profile')[0]).toMatchObject({ name: 'B', city: 'Cluj', tax_id: null });
  });

  it('two concurrent first saves leave one profile', async () => {
    const { host, rows } = fakeHost();
    await Promise.all([a.saveCompany({ name: 'A' }, host as never), a.saveCompany({ name: 'B' }, host as never)]);
    expect(rows('company_profile')).toHaveLength(1);
  });
});

it('isValidCnp', () => {
  expect(isValidCnp('9000101000003')).toBe(true);
  expect(isValidCnp('9000101000004')).toBe(false);
  expect(isValidCnp('14399840')).toBe(false);
});

it('isValidCui', () => {
  expect(isValidCui('14399840')).toBe(true);
  expect(isValidCui('RO 18547290')).toBe(true);
  expect(isValidCui('14399841')).toBe(false);
  expect(isValidCui('1')).toBe(false);
});
