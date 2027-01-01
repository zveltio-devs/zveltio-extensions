// The invoicing actions over the SDK's test host, which answers as the data API does.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal, type ExtensionJob, type JobHost, todayIn } from '@zveltio/sdk/extension';
import { testHost } from '@zveltio/sdk/testing';
import { reading, seed, uid } from '../../../testing/seed';
import { invoicingActions, documentHtml, isValidCnp, isValidCui, runDue } from './actions';
import jobs from './jobs';

type Row = Record<string, unknown>;
type Mailed = Parameters<JobHost['mail']['send']>[0];

const at = (path: string) => new URL(path, import.meta.url);
const files = { files: { write: { name: 'document.pdf', maxBytes: 1_000_000 } } };

/** `mail`: what Mail's own `newDraft` answers, where Mail is installed. */
function fakeHost(mail?: (input: Row) => unknown) {
  let busy = 0;
  let made: unknown;
  const printed: string[] = [];
  const hooks: { send?: (m: Mailed) => Promise<void> } = {};
  const recurring: ExtensionJob = async (_input, h) => void (made = await runDue(h));
  const emails: ExtensionJob = (input, h) => jobs.emails(input, { ...h, mail: { send: (m) => (hooks.send ?? h.mail.send)(m) } });
  const made_ = reading(
    testHost({
      dir: at('..'),
      actions: invoicingActions,
      jobs: { ...jobs, recurring, emails },
      with: [
        { dir: at('../../../masterdata/') },
        ...(mail ? [{ dir: at('../../../communications/mail/'), actions: { newDraft: async (input: unknown) => mail(input as Row) } }] : []),
      ],
      pdf: (html) => {
        printed.push(html);
        return new TextEncoder().encode(html);
      },
      // A concurrent claim that lands between a read of the series and its write.
      beforeWrite: ({ op, collection, rows }) => {
        if (op !== 'update' || collection !== 'document_series' || busy <= 0) return;
        busy--;
        for (const r of rows(collection)) r.next_number = Number(r.next_number) + 1;
      },
    }),
  );
  /** An action that may store one document. */
  const act = (name: string, input: Row = {}) => made_.action(name, input, files) as Promise<Row>;
  const due = async () => {
    await made_.job('recurring');
    return made;
  };
  return { host: made_, act, due, hooks, rows: made_.rows, printed, contend: (n: number) => (busy = n) };
}

const refusal = (p: Promise<unknown>, code: string) => expect(p).rejects.toMatchObject({ code });

async function setup(mail?: (input: Row) => unknown) {
  const f = fakeHost(mail);
  seed(f.host, 'document_series', { doc_type: 'invoice', series: 'INV', next_number: 7, padding: 4, is_default: true });
  seed(f.host, 'document_series', { doc_type: 'invoice', series: 'OLD', next_number: 1, padding: 2, is_default: false });
  seed(f.host, 'document_series', { doc_type: 'credit_note', series: 'CN', next_number: 1, padding: 3, is_default: true });
  seed(f.host, 'company_profile', { name: 'Acme', legal_name: 'Acme SRL', tax_id: '14399840', country: 'RO', iban: 'RO49AAAA1B31007593840000' });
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
async function issue(act: (name: string, input?: Row) => Promise<Row>, input: Row) {
  const inv = (await act('createInvoice', input)) as Row;
  return (await act('sendInvoice', { id: inv.id })) as Row;
}

describe('createInvoice', () => {
  it('a line with no rate takes the invoice\'s, or the standard one', async () => {
    const { act } = await setup();
    const lines = [{ description: 'x', quantity: 1, unit_price: 100 }];
    const std = (await act('createInvoice', { ...BASE, lines })) as Row;
    const own = (await act('createInvoice', { ...BASE, tax_rate: 11, lines })) as Row;
    expect([std.tax_rate, std.total]).toEqual([21, 121]);
    expect([own.tax_rate, own.total]).toEqual([11, 111]);
  });

  it('drafts without a number, snapshots the seller and totals the lines per rate', async () => {
    const { act, rows } = await setup();
    const inv = (await act('createInvoice', { ...BASE, discount_percent: 10 })) as Row;
    expect(inv.number).toBeNull();
    expect(rows('document_series')[0].next_number).toBe(7);
    expect(((await act('sendInvoice', { id: inv.id })) as Row).number).toBe('INV-0007');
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
    const { act } = await setup();
    const inv = await issue(act, { ...BASE, series: 'OLD', client_email: '', due_date: undefined, due_days: 14 });
    expect(inv.number).toBe('OLD-01');
    expect(inv.client_email).toBeNull();
    expect(inv.due_date).toBe('2026-11-13');
  });

  it('reads the series again when a concurrent claim moved it', async () => {
    const { act, contend } = await setup();
    contend(1);
    expect((await issue(act, BASE)).number).toBe('INV-0008');
  });

  it('charges no VAT under reverse charge, and keeps the line rates', async () => {
    const { act } = await setup();
    const inv = (await act('createInvoice', { ...BASE, vat_regime: 'reverse_charge' })) as Row;
    expect(inv.tax_amount).toBe(0);
    expect(inv.total).toBe(250);
  });

  it('a firm that is not registered for VAT charges none, and its documents say why', async () => {
    const { act, rows, printed } = await setup();
    const reason = 'Regim special de scutire, art. 310 din Codul fiscal';
    Object.assign(rows('company_profile')[0], { vat_payer: false, vat_exemption_reason: reason });
    const inv = (await act('createInvoice', { ...BASE, tax_rate: 21 })) as Row;
    expect(inv).toMatchObject({ vat_regime: 'not_registered', vat_exemption_reason: reason, tax_rate: 0, tax_amount: 0, total: 250 });
    expect(rows('invoice_lines').map((l) => l.tax_rate)).toEqual([0, 0]);
    await refusal(act('createInvoice', { ...BASE, vat_regime: 'standard' }), 'seller_not_vat_registered');
    await act('renderInvoice', { id: inv.id });
    expect(printed.at(-1)).toContain(`Neplătitor de TVA — ${reason}`);
    const lines = [{ description: 'x', unit_price: 100, tax_rate: 21 }];
    for (const original_invoice_id of [inv.id, undefined]) {
      const cn = (await act('createCreditNote', { client_name: 'C', reason: 'Retur', original_invoice_id, lines })) as Row;
      expect(cn).toMatchObject({ tax_amount: 0, total: 100 });
      await act('renderCreditNote', { id: cn.id });
      expect(printed.at(-1)).toContain(`Neplătitor de TVA — ${reason}`);
    }
  });

  it('VAT on collection is the regime of a firm that says so, unless the invoice names another', async () => {
    const { act, rows } = await setup();
    rows('company_profile')[0].vat_on_collection = true;
    expect(await act('createInvoice', { ...BASE, vat_regime: '' })).toMatchObject({ vat_regime: 'vat_on_collection', total: 292.5 });
    expect(await act('createInvoice', { ...BASE, vat_regime: 'standard' })).toMatchObject({ vat_regime: 'standard' });
  });

  it('a credit note gives back no VAT when its invoice charged none', async () => {
    const { act } = await setup();
    const inv = (await act('createInvoice', { ...BASE, vat_regime: 'reverse_charge' })) as Row;
    const cn = await act('createCreditNote', { reason: 'Retur', original_invoice_id: inv.id, lines: [{ description: 'x', unit_price: 100 }] });
    expect(cn).toMatchObject({ tax_amount: 0, total: 100 });
  });

  it('a private person may have their CNP on the invoice, a company may not', async () => {
    const { act } = await setup();
    const inv = await act('createInvoice', { ...BASE, client_type: 'individual', client_tax_id: '9000101000003' });
    expect(inv).toMatchObject({ client_tax_id: '9000101000003' });
    await refusal(act('createInvoice', { ...BASE, client_type: 'individual', client_tax_id: '9000101000004' }), 'client_tax_id_invalid');
    await refusal(act('createInvoice', { ...BASE, client_type: 'company', client_tax_id: '9000101000003' }), 'client_tax_id_invalid');
  });

  it('refuses what an invoice may not be', async () => {
    const { act, rows } = await setup();
    await refusal(act('createInvoice', { ...BASE, client_type: 'company' }), 'client_tax_id_required');
    await refusal(act('createInvoice', { ...BASE, client_tax_id: 'RO14399841' }), 'client_tax_id_invalid');
    await refusal(act('createInvoice', { ...BASE, vat_regime: 'exempt' }), 'exemption_reason_required');
    await refusal(act('createInvoice', { ...BASE, currency: 'EUR' }), 'exchange_rate_required');
    await refusal(act('createInvoice', { ...BASE, doc_type: 'delivery_note' }), 'delegate_required');
    await refusal(act('createInvoice', { ...BASE, doc_type: 'proforma' }), 'no_series');
    expect(rows('document_series')[0].next_number).toBe(7);
    // A foreign buyer's code is not held to the Romanian check digit.
    await act('createInvoice', { ...BASE, client_tax_id: 'DE123456789', client_country: 'DE' });
  });
});

describe('sendInvoice and deleteDraft', () => {
  it('a draft is sent once, and a deleted draft leaves no gap in the series', async () => {
    const { act, rows } = await setup();
    const gone = (await act('createInvoice', BASE)) as Row;
    expect(await act('deleteDraft', { id: gone.id })).toEqual({ deleted: gone.id });
    expect(rows('invoices')).toHaveLength(0);
    const inv = await issue(act, BASE);
    expect(inv).toMatchObject({ status: 'sent', number: 'INV-0007', series: 'INV' });
    await refusal(act('sendInvoice', { id: inv.id }), 'invoice_not_draft');
    await refusal(act('deleteDraft', { id: inv.id }), 'invoice_not_draft');
    expect(rows('invoices')).toHaveLength(1);
  });

  it('a draft numbered before 2.1.0 keeps its number', async () => {
    const { host, act, rows } = await setup();
    const old = seed(host, 'invoices', { client_name: 'C', issue_date: '2026-10-30', due_date: '2026-11-30', doc_type: 'invoice', number: 'INV-0003', series: 'INV' });
    expect(await act('sendInvoice', { id: old.id })).toMatchObject({ number: 'INV-0003', status: 'sent' });
    expect(rows('document_series')[0].next_number).toBe(7);
  });

  it('cancels an unpaid invoice, never a paid or cancelled one', async () => {
    const { act, rows } = await setup();
    const inv = await issue(act, BASE);
    expect(await act('cancelInvoice', { id: inv.id })).toMatchObject({ status: 'cancelled' });
    await refusal(act('cancelInvoice', { id: inv.id }), 'precondition_failed');
    rows('invoices')[0].status = 'paid';
    await refusal(act('cancelInvoice', { id: inv.id }), 'precondition_failed');
    await refusal(act('cancelInvoice', { id: uid('none') }), 'invoice_not_found');
  });
});

describe('series', () => {
  it('a new series counts from its start number', async () => {
    const { act } = await setup();
    await act('createSeries', { doc_type: 'invoice', series: 'NEW', next_number: 41, padding: 1, is_default: false });
    expect(await issue(act, { ...BASE, series: 'NEW' })).toMatchObject({ number: 'NEW-41', series: 'NEW' });
  });

  it('claims quote numbers, from the quote series only', async () => {
    const { host, act } = await setup();
    await refusal(act('claimQuoteNumber', {}), 'no_series');
    seed(host, 'document_series', { doc_type: 'quote', series: 'Q', next_number: 5, padding: 3, is_default: true });
    expect(await act('claimQuoteNumber', { series: '' })).toEqual({ number: 'Q-005', series: 'Q' });
    expect(await act('claimQuoteNumber', {})).toEqual({ number: 'Q-006', series: 'Q' });
  });
});

describe('payments and credit notes', () => {
  async function sent() {
    const f = await setup();
    const inv = await issue(f.act, { ...BASE, lines: [{ description: 'x', quantity: 1, unit_price: 100, tax_rate: 19 }] });
    return { ...f, id: String(inv.id) };
  }

  it('a payment adds to the balance; without an amount it settles the rest', async () => {
    const { act, rows, id } = await sent();
    await refusal(act('recordPayment', { id, amount: 200 }), 'exceeds_outstanding');
    const first = (await act('recordPayment', { id, amount: 19 })) as { invoice: Row };
    expect(first.invoice.status).toBe('partially_paid');
    const rest = (await act('recordPayment', { id })) as { invoice: Row; payment: Row };
    expect(rest.payment.amount).toBe(100);
    expect(rest.invoice.status).toBe('paid');
    expect(rest.invoice.paid_at).toBeString();
    expect(rows('invoice_payments')).toHaveLength(2);
    await refusal(act('recordPayment', { id }), 'invoice_not_payable');
  });

  it('a draft takes no payment', async () => {
    const { act } = await setup();
    const inv = (await act('createInvoice', BASE)) as Row;
    await refusal(act('recordPayment', { id: inv.id }), 'invoice_not_payable');
  });

  it("a credit note takes its client from the invoice it corrects, and is refused with neither", async () => {
    const { act, id } = await sent();
    const lines = [{ description: 'x', unit_price: 10 }];
    const cn = (await act('createCreditNote', { reason: 'Return', original_invoice_id: id, lines })) as Row;
    expect(cn.client_name).toBe(BASE.client_name);
    await refusal(act('createCreditNote', { reason: 'Return', lines }), 'client_required');
  });

  it('a credit note credits at most what is outstanding, and keeps the rest for another invoice', async () => {
    const { act, rows, id } = await sent();
    const cn = (await act('createCreditNote', { client_name: 'Client SRL', reason: 'Return', original_invoice_id: id, lines: [{ description: 'x', quantity: 2, unit_price: 100 }] })) as Row;
    expect(cn.number).toBeNull();
    expect(cn.total).toBe(238);
    await refusal(act('applyCreditNote', { id: cn.id, invoice_id: id }), 'credit_note_not_issued');
    expect(await act('issueCreditNote', { id: cn.id })).toMatchObject({ status: 'issued', number: 'CN-001' });
    await refusal(act('issueCreditNote', { id: cn.id }), 'credit_note_not_draft');
    expect(await act('applyCreditNote', { id: cn.id, invoice_id: id })).toEqual({
      applied_amount: 119,
      credit_note_left: 119,
      invoice_status: 'paid',
    });
    expect(rows('credit_notes')[0]).toMatchObject({ status: 'partially_applied', applied_amount: 119 });
    expect(rows('invoice_payments')[0]).toMatchObject({ invoice_id: id, amount: 119, payment_method: 'credit_note', reference: 'CN-001', credit_note_id: cn.id });
    await refusal(act('applyCreditNote', { id: cn.id, invoice_id: id }), 'invoice_not_payable');
    const other = await issue(act, { ...BASE, lines: [{ description: 'y', quantity: 1, unit_price: 200, tax_rate: 19 }] });
    expect(await act('applyCreditNote', { id: cn.id, invoice_id: other.id })).toMatchObject({ applied_amount: 119, credit_note_left: 0, invoice_status: 'partially_paid' });
    expect(rows('credit_notes')[0].status).toBe('applied');
    await refusal(act('applyCreditNote', { id: cn.id, invoice_id: other.id }), 'credit_note_not_issued');
    const eur = await issue(act, { ...BASE, currency: 'EUR', exchange_rate: 5 });
    const cn2 = (await act('createCreditNote', { client_name: 'C', reason: 'R', lines: [{ description: 'x' }] })) as Row;
    await act('issueCreditNote', { id: cn2.id });
    await refusal(act('applyCreditNote', { id: cn2.id, invoice_id: eur.id }), 'currency_mismatch');
  });
});

describe('documents from documents', () => {
  it('a proforma converts once, into a draft invoice with its lines', async () => {
    const { host, act, rows } = await setup();
    seed(host, 'document_series', { doc_type: 'proforma', series: 'PF', next_number: 1, padding: 3, is_default: true });
    const pf = await issue(act, { ...BASE, doc_type: 'proforma' });
    expect(pf.number).toBe('PF-001');
    const inv = (await act('convertProforma', { id: pf.id })) as Row;
    expect(inv).toMatchObject({ doc_type: 'invoice', status: 'draft', converted_from_id: pf.id, total: pf.total });
    expect(((await act('sendInvoice', { id: inv.id })) as Row).number).toBe('INV-0007');
    expect(rows('invoice_lines').filter((l) => l.invoice_id === inv.id)).toHaveLength(2);
    await refusal(act('convertProforma', { id: pf.id }), 'already_converted');
    await refusal(act('convertProforma', { id: inv.id }), 'not_a_proforma');
  });

  describe('advances on a proforma', () => {
    const lines = [
      { description: 'Mașină', quantity: 2, unit_price: 500, tax_rate: 21 },
      { description: 'Carte', quantity: 1, unit_price: 100, tax_rate: 11 },
    ];
    const proforma = async (over: Row = {}) => {
      const s = await setup();
      seed(s.host, 'document_series', { doc_type: 'proforma', series: 'PF', next_number: 1, padding: 3, is_default: true });
      const pf = await issue(s.act, { ...BASE, lines, doc_type: 'proforma', ...over });
      return { ...s, pf, advance: (more: Row) => s.act('createAdvance', { id: pf.id, ...more }) };
    };

    it('an advance has the VAT of each rate, and the final invoice takes it off', async () => {
      const { act, rows, pf, advance } = await proforma();
      expect(pf.total).toBe(1321);
      const adv = await advance({ percent: 30 });
      expect(adv).toMatchObject({ doc_type: 'invoice', status: 'draft', advance_for_id: pf.id, subtotal: 330, tax_amount: 66.3, total: 396.3 });
      // Copies: the matchers stay in what they are compared with.
      expect(structuredClone(rows('invoice_lines')).filter((l) => l.invoice_id === adv.id)).toMatchObject([
        { description: expect.stringContaining('PF-001'), unit_price: 300, tax_rate: 21, advance: true },
        { unit_price: 30, tax_rate: 11, advance: true },
      ]);
      await refusal(act('convertProforma', { id: pf.id }), 'advance_draft');
      const sent = (await act('sendInvoice', { id: adv.id })) as Row;
      const final = (await act('convertProforma', { id: pf.id })) as Row;
      expect(final).toMatchObject({ subtotal: 770, tax_amount: 154.7, total: 924.7, converted_from_id: pf.id });
      const off = structuredClone(rows('invoice_lines')).filter((l) => l.invoice_id === final.id && l.advance);
      expect(off).toMatchObject([
        { description: expect.stringContaining(String(sent.number)), quantity: -1, unit_price: 300 },
        { quantity: -1, unit_price: 30 },
      ]);
      await refusal(act('cancelInvoice', { id: adv.id }), 'advance_taken_off');
      await refusal(advance({ percent: 10 }), 'already_converted');
    });

    it('takes no more than is left, by percent or by amount, and only on an issued one in lei', async () => {
      const { act, pf, advance } = await proforma();
      await act('sendInvoice', { id: (await advance({ amount: 1000 })).id });
      await refusal(advance({ amount: 321.01 }), 'advance_too_large');
      await refusal(advance({}), 'advance_amount');
      await refusal(advance({ amount: 1, percent: 1 }), 'advance_amount');
      // The rest, too: nothing is left to pay on the final invoice, and issuing it closes it.
      await act('sendInvoice', { id: (await advance({ amount: 321 })).id });
      const final = (await act('convertProforma', { id: pf.id })) as Row;
      expect(final.subtotal).toBe(0);
      expect(Math.abs(Number(final.total))).toBeLessThanOrEqual(0.01);
      const draft = (await act('createInvoice', { ...BASE, doc_type: 'proforma' })) as Row;
      await refusal(act('createAdvance', { id: draft.id, percent: 10 }), 'proforma_not_issued');
    });

    it('a whole advance leaves nothing to pay, a credited one is not taken off, and a discount goes into the prices', async () => {
      const { act, rows, pf, advance } = await proforma({ discount_percent: 10 });
      const credited = (await act('sendInvoice', { id: (await advance({ percent: 50 })).id })) as Row;
      const cn = (await act('createCreditNote', { original_invoice_id: credited.id, reason: 'R', lines: [{ description: 'x', unit_price: 450, tax_rate: 21 }, { description: 'y', unit_price: 45, tax_rate: 11 }] })) as Row;
      await act('issueCreditNote', { id: cn.id });
      await act('sendInvoice', { id: (await advance({ percent: 100 })).id });
      const final = (await act('convertProforma', { id: pf.id })) as Row;
      expect(final).toMatchObject({ discount_percent: 0, total: 0, tax_amount: 0 });
      expect(rows('invoice_lines').filter((l) => l.invoice_id === final.id).map((l) => [l.quantity, l.unit_price])).toEqual([[2, 450], [1, 90], [-1, 900], [-1, 90]]);
      expect(await act('sendInvoice', { id: final.id })).toMatchObject({ status: 'paid' });
    });
  });

  it('a recurring invoice generates the next period in its own series', async () => {
    const { act, rows } = await setup();
    const inv = (await act('createInvoice', { ...BASE, series: 'OLD', issue_date: '2026-11-01', due_date: '2026-11-30', recurring_interval: 'quarterly' })) as Row;
    await refusal(act('generateNext', { id: inv.id }), 'invoice_not_issued');
    await act('sendInvoice', { id: inv.id });
    const next = (await act('generateNext', { id: inv.id })) as Row;
    expect(next).toMatchObject({ series: 'OLD', issue_date: '2027-02-01', due_date: '2027-03-02', status: 'draft', generated_from_id: inv.id });
    await refusal(act('generateNext', { id: inv.id }), 'already_generated');
    expect(((await act('sendInvoice', { id: next.id })) as Row).number).toBe('OLD-02');
    const jan = (await act('createInvoice', { ...BASE, issue_date: '2027-01-31', due_date: '2027-02-10', recurring_interval: 'monthly' })) as Row;
    Object.assign(rows('invoices').find((x) => x.id === jan.id)!, { status: 'sent' });
    expect(await act('generateNext', { id: jan.id })).toMatchObject({ issue_date: '2027-02-28', due_date: '2027-03-10' });
    const once = (await act('createInvoice', BASE)) as Row;
    await refusal(act('generateNext', { id: once.id }), 'not_recurring');
  });

  it('makes the next invoice with the firm as it is now: its bank account and its VAT registration', async () => {
    const { act, due, rows } = await setup();
    const change = (x: Row) => act('saveCompany', { name: 'Mic SRL', ...x });
    await change({ name: 'Mic SRL', iban: 'RO49AAAA1B31007593840000', vat_payer: false, vat_exemption_reason: 'art. 310' });
    const today = todayIn('UTC');
    const issue_date = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`.replace('02-29', '02-28');
    const make = async () => {
      const inv = (await act('createInvoice', { ...BASE, discount_percent: 10, lines: [{ description: 'Abonament', quantity: 2, unit_price: 50, tax_rate: 21 }], issue_date, recurring_interval: 'yearly', automatic: 'issue' })) as Row;
      return (await act('sendInvoice', { id: inv.id })) as Row;
    };
    const nextOf = (r: Row) => rows('invoices').find((x) => x.generated_from_id === r.id) as Row;
    const lineOf = (r: Row) => rows('invoice_lines').find((l) => l.invoice_id === r.id);

    const free = await make();
    expect(free).toMatchObject({ total: 90, vat_regime: 'not_registered' });
    await change({ vat_payer: true, iban: 'RO09BCYP0000001234567890' });
    await due();
    expect(nextOf(free)).toMatchObject({
      status: 'draft', seller_iban: 'RO09BCYP0000001234567890', vat_regime: 'standard', vat_exemption_reason: null,
      tax_rate: 21, subtotal: 90, discount_amount: 10, tax_amount: 18.9, total: 108.9, vat_breakdown: [{ rate: 21, base: 90, vat: 18.9 }],
    });
    expect(lineOf(nextOf(free))).toMatchObject({ tax_rate: 21, total: 108.9, description: 'Abonament' });

    const taxed = await make();
    await change({ vat_payer: false });
    await due();
    expect(nextOf(taxed)).toMatchObject({ status: 'draft', vat_regime: 'not_registered', vat_exemption_reason: 'art. 310', tax_rate: 0, tax_amount: 0, total: 90 });
    expect(lineOf(nextOf(taxed))).toMatchObject({ tax_rate: 0, total: 90 });
  });

  it('makes the next invoice on its date, and issues it only when that is safe unseen', async () => {
    const { host, act, due, rows } = await setup();
    const today = todayIn('UTC');
    // A day every month has, a year back: yearly invoices fall due on the day itself.
    const lastYear = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`.replace('02-29', '02-28');
    const make = async (extra: Row) => {
      const inv = (await act('createInvoice', { ...BASE, issue_date: lastYear, recurring_interval: 'yearly', ...extra })) as Row;
      return (await act('sendInvoice', { id: inv.id })) as Row;
    };
    const nextOf = (r: Row) => rows('invoices').filter((x) => x.generated_from_id === r.id);
    const hand = await make({});
    const draft = await make({ automatic: 'draft' });
    const issue = await make({ automatic: 'issue' });
    const euro = await make({ automatic: 'issue', currency: 'EUR', exchange_rate: 5 });
    const late = await make({ automatic: 'issue', issue_date: '2020-01-10' });
    const early = await make({ automatic: 'issue', issue_date: today });
    expect(await due()).toEqual({ made: 4, issued: today.endsWith('02-29') ? 0 : 1 });
    expect([hand, early].flatMap(nextOf)).toEqual([]);
    expect(nextOf(draft)).toMatchObject([{ status: 'draft', automatic: 'draft' }]);
    expect(nextOf(euro)).toMatchObject([{ status: 'draft', automatic: 'issue' }]);
    expect(nextOf(late)).toMatchObject([{ status: 'draft', issue_date: '2021-01-10' }]);
    if (!today.endsWith('02-29')) expect(nextOf(issue)).toMatchObject([{ status: 'sent', issue_date: today, automatic: 'issue' }]);
    expect(rows('invoices').find((x) => x.id === issue.id)).toMatchObject({ automatic: 'by_hand' });
    // The choice moved on, so nothing is made twice, nor again after a draft is deleted.
    await act('deleteDraft', { id: nextOf(draft)[0].id });
    await host.job('recurring');
    expect(nextOf(draft)).toEqual([]);
    expect(rows('invoices')).toHaveLength(9);

    await refusal(act('automateNext', { id: euro.id, automatic: 'draft' }), 'already_generated');
    const once = (await act('createInvoice', BASE)) as Row;
    await refusal(act('automateNext', { id: once.id, automatic: 'issue' }), 'not_recurring');
    expect(await act('automateNext', { id: early.id, automatic: 'by_hand' })).toMatchObject({ automatic: 'by_hand' });
  });

  it('e-mails what the clock issued, once, and says why one did not go', async () => {
    const { host, act, due, hooks, rows } = await setup();
    const today = todayIn('UTC');
    const lastMonth = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
    const issue_date = `${lastMonth.toISOString().slice(0, 7)}-${today.slice(8)}`;
    let n = 0;
    const queued = async (x: Row = {}) =>
      seed(host, 'invoices', { client_name: 'C', issue_date: '2026-10-30', due_date: '2026-11-30', doc_type: 'invoice', status: 'sent', number: `INV-9${n++}`, issue_date: today, total: 10, currency: 'RON', client_email: 'c@x.test', email_status: 'queued', ...x });
    const inv = (await act('createInvoice', { ...BASE, issue_date, recurring_interval: 'monthly', client_email: 'c@x.test' })) as Row;
    await act('sendInvoice', { id: inv.id });
    await act('automateNext', { id: inv.id, automatic: 'send' });
    // The 29th to the 31st have no such day in every month: the next one is then not due today.
    if (new Date(`${issue_date}T00:00:00Z`).toISOString().slice(0, 10) === issue_date) {
      await host.job('recurring');
      expect(rows('invoices').find((r) => r.generated_from_id === inv.id)).toMatchObject({ status: 'sent', automatic: 'send', email_status: 'queued' });
      await act('cancelInvoice', { id: rows('invoices').find((r) => r.generated_from_id === inv.id)?.id });
      expect(rows('invoices').find((r) => r.generated_from_id === inv.id)).toMatchObject({ status: 'cancelled', email_status: null });
    }

    const good = await queued({ number: 'INV/0010', language: 'en' });
    const nobody = await queued({ client_email: null });
    const refused = await queued({ client_email: 'no@x.test' });
    const cut = await queued({ email_status: 'sending', emailed_at: '2026-01-01T00:00:00.000Z' });
    const busy = await queued({ email_status: 'sending', emailed_at: new Date().toISOString() });
    const cancelled = await queued({ status: 'cancelled' });
    const out: Row[] = [];
    hooks.send = async (m) => {
      const [to] = [m.to].flat();
      // Claimed before it is sent.
      expect(rows('invoices').some((r) => r.email_status === 'sending' && r.client_email === to)).toBe(true);
      if (to === 'no@x.test') throw new Error('550 no such mailbox');
      out.push(m as unknown as Row);
    };
    const state = (r: Row) => rows('invoices').find((x) => x.id === r.id);
    await host.job('emails');
    await host.job('emails');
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

    await refusal(act('retryEmail', { id: good.id }), 'email_not_failed');
    await refusal(act('retryEmail', { id: nobody.id, client_email: '' }), 'no_client_email');
    await act('retryEmail', { id: nobody.id, client_email: 'new@x.test' });
    await host.job('emails');
    expect(out[1]).toMatchObject({ to: ['new@x.test'] });
    const once = (await act('createInvoice', { ...BASE, recurring_interval: 'monthly', client_email: '' })) as Row;
    await refusal(act('automateNext', { id: once.id, automatic: 'send' }), 'no_client_email');
  });

  it('marks sent invoices past due overdue', async () => {
    const { host, act, rows } = await setup();
    const late = (await act('createInvoice', { ...BASE, due_date: '2020-01-01' })) as Row;
    const notYet = (await act('createInvoice', { ...BASE, due_date: '2999-01-01' })) as Row;
    for (const r of [late, notYet]) Object.assign(rows('invoices').find((x) => x.id === r.id)!, { status: 'sent' });
    expect(await act('markOverdue', {})).toEqual({ marked: 1 });
    expect(rows('invoices').map((r) => r.status)).toEqual(['overdue', 'sent']);
    Object.assign(rows('invoices').find((x) => x.id === late.id)!, { status: 'sent' });
    await host.job('overdue');
    expect(rows('invoices').map((r) => r.status)).toEqual(['overdue', 'sent']);
  });

  it('prints a document in its language, or once in another', async () => {
    const { act, printed } = await setup();
    const inv = (await act('createInvoice', { ...BASE, language: 'en' })) as Row;
    await act('renderInvoice', { id: inv.id });
    expect(printed[0]).toContain('<html lang="en">');
    expect(printed[0]).toContain('DRAFT, not numbered');
    // No Romanian word is left behind.
    expect(printed[0]).not.toMatch(/[ăâîșț]|Data |Furnizor|Descriere|TVA|CUI/i);
    await act('renderInvoice', { id: inv.id, language: 'de' });
    expect(printed[1]).toContain('RECHNUNG');
    await act('sendInvoice', { id: inv.id });
    const cn = (await act('createCreditNote', { original_invoice_id: inv.id, reason: 'Return', lines: [{ description: 'Consulting', unit_price: 100, tax_rate: 19 }] })) as Row;
    await act('renderCreditNote', { id: cn.id });
    expect(printed[2]).toContain('CREDIT NOTE');
    expect(printed[2]).toMatch(/Reason: Return\. Corrects invoice .* of /);
  });

  it('hands an issued invoice to the Mail extension, in its language', async () => {
    const sent: Row[] = [];
    const answer = { view: 'mail.compose', params: { id: 'd1' } };
    const { host, act, printed } = await setup((input) => (sent.push(input), answer));
    const draft = (await act('createInvoice', { ...BASE, client_email: 'c@x.test', language: 'en' })) as Row;
    await refusal(act('emailInvoice', { id: draft.id }), 'invoice_not_issued');
    await act('sendInvoice', { id: draft.id });
    expect(await act('emailInvoice', { id: draft.id })).toMatchObject({ view: { collection: 'mail_drafts', filter: [{ field: 'id', op: 'eq', value: 'd1' }] } });
    expect(printed).toHaveLength(1);
    expect(sent[0]).toEqual({
      to: ['c@x.test'],
      subject: 'INVOICE INV-0007, Acme SRL',
      text: 'Hello,\n\nPlease find attached: INVOICE INV-0007\nIssue date: 2026-10-30\nTOTAL DUE: 292.50 RON\nDue date: 2026-11-30\n\nKind regards,\nAcme SRL',
      attachments: [{ id: host.stored[0].id, name: 'INV-0007.pdf', type: 'application/pdf' }],
    });
    const none = await setup();
    await refusal(none.act('emailInvoice', { id: (await issue(none.act, { ...BASE, client_email: 'c@x.test' })).id }), 'mail_missing');
  });

  it('prints an invoice and a credit note, escaping what was typed', async () => {
    const { host, act, printed } = await setup();
    const inv = (await act('createInvoice', { ...BASE, client_name: '<script>x</script>', client_address: 'Str. Lungă 1' })) as Row;
    expect(await act('renderInvoice', { id: inv.id })).toMatchObject({ file: host.stored[0].id });
    expect(printed[0]).toContain('&lt;script&gt;');
    expect(printed[0]).not.toContain('<script>');
    expect(printed[0]).toContain('Acme SRL');
    expect(printed[0]).toContain('CIORNĂ');
    await act('sendInvoice', { id: inv.id });
    const cn = (await act('createCreditNote', { original_invoice_id: inv.id, reason: 'Retur', lines: [{ description: 'Consulting', unit_price: 100, tax_rate: 19 }] })) as Row;
    await act('issueCreditNote', { id: cn.id });
    await act('renderCreditNote', { id: cn.id });
    for (const text of ['NOTĂ DE CREDIT', 'nr. CN-001', 'Str. Lungă 1', 'Acme SRL', 'Corectează factura INV-0007 din 2026-10-30', 'TOTAL CREDITAT']) {
      expect(printed[1]).toContain(text);
    }
    expect(printed[1]).not.toContain('Scadență');
    expect(documentHtml({ doc_type: 'proforma', number: 'P-1' }, [])).toContain('FACTURĂ PROFORMĂ');
  });

  it('prints the lines in the order they were typed', async () => {
    const { act, printed } = await setup();
    const lines = ['Prima', 'A doua', 'A treia'].map((description) => ({ description, unit_price: 1 }));
    const inv = (await act('createInvoice', { ...BASE, lines })) as Row;
    await act('renderInvoice', { id: inv.id });
    expect(printed[0].match(/Prima|A doua|A treia/g)).toEqual(['Prima', 'A doua', 'A treia']);
  });

  it('a line takes from its product what it leaves out', async () => {
    const { host, act, rows } = await setup();
    const p = seed(host, 'products', { sku: 'ORA', name: 'Consultanță', unit: 'oră', sale_price: 200, currency: 'RON', tax_rate: 21, is_active: true });
    seed(host, 'products', { sku: 'OLD', name: 'Retired', currency: 'RON', is_active: false });
    const make = (line: Row, more: Row = {}) => act('createInvoice', { ...BASE, ...more, lines: [line] });
    expect(((await make({ product: 'ORA', quantity: 2 })) as Row).total).toBe(484);
    expect(rows('invoice_lines').at(-1)).toMatchObject({ product_id: p.id, description: 'Consultanță', unit: 'oră', unit_price: 200, tax_rate: 21 });
    await make({ product: 'ORA', description: 'Analiză', unit_price: 150 });
    expect(rows('invoice_lines').at(-1)).toMatchObject({ product_id: p.id, description: 'Analiză', unit_price: 150, tax_rate: 21 });
    await refusal(make({ product: 'OLD' }), 'product_not_found');
    await refusal(make({ quantity: 1 }), 'line_empty');
    await refusal(make({ product: 'ORA' }, { currency: 'EUR', exchange_rate: 5 }), 'product_currency');
  });

  it('copies the partner it is made out to, and keeps the copy', async () => {
    const { host, act, rows } = await setup();
    const { client_name: _, due_date: __, ...form } = BASE;
    const add = (p: Row) => seed(host, 'partners', { country: 'RO', type: 'company', payment_terms: 15, ...p });
    const firm = await add({ name: 'Alfa', legal_name: 'Alfa SRL', tax_id: '14399840', vat_payer: true, city: 'Cluj', email: 'a@alfa.test' });
    const inv = (await act('createInvoice', { ...form, client_id: firm.id, client_email: '', client_city: 'Turda' })) as Row;
    expect(inv).toMatchObject({ client_id: firm.id, client_type: 'company', client_name: 'Alfa SRL', client_tax_id: 'RO14399840', client_city: 'Turda', client_email: 'a@alfa.test', due_date: '2026-11-14' });
    Object.assign(rows('partners').find((x) => x.id === firm.id)!, { name: 'Beta', legal_name: null });
    expect(rows('invoices').find((i) => i.id === inv.id)?.client_name).toBe('Alfa SRL');
    const noCode = await add({ name: 'Gama SRL' });
    await refusal(act('createInvoice', { ...form, client_id: noCode.id }), 'client_tax_id_required');
    const person = await add({ name: 'Ana Pop', type: 'individual' });
    expect(await act('createInvoice', { ...form, client_id: person.id })).toMatchObject({ client_type: 'individual', client_name: 'Ana Pop', client_tax_id: null });
    const abroad = await add({ name: 'Delta GmbH', tax_id: 'DE123456789', vat_payer: true, country: 'DE' });
    expect(await act('createInvoice', { ...form, client_id: abroad.id })).toMatchObject({ client_tax_id: 'DE123456789', client_country: 'DE' });
    await refusal(act('createInvoice', form), 'client_required');
    const note = (client_id: unknown, original_invoice_id?: unknown) => act('createCreditNote', { client_id, original_invoice_id, reason: 'x', lines: [{ description: 'y', unit_price: 1 }] });
    expect(await note(person.id)).toMatchObject({ client_id: person.id, client_name: 'Ana Pop' });
    await refusal(note(person.id, inv.id), 'client_mismatch');
  });
});

describe('saveCompany', () => {
  it('edits the one profile, or creates it', async () => {
    const { act, rows } = fakeHost();
    await act('saveCompany', { name: 'A', tax_id: '' });
    await act('saveCompany', { id: 'ignored', name: 'B', city: 'Cluj' });
    expect(rows('company_profile')).toHaveLength(1);
    expect(rows('company_profile')[0]).toMatchObject({ name: 'B', city: 'Cluj', tax_id: null });
  });

  it('two concurrent first saves leave one profile', async () => {
    const { act, rows } = fakeHost();
    await Promise.all([act('saveCompany', { name: 'A' }), act('saveCompany', { name: 'B' })]);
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
