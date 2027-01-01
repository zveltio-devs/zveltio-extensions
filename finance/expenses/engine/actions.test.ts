// The expenses actions over an in-memory data API: `expect` on update and
// paging. The engine's own data API and its checks are tested in the engine;
// this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { reading, seed, uid } from '../../../testing/seed';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { expensesActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost() {
  const host = reading(testHost({ dir: new URL('..', import.meta.url), actions: a }));
  return { host, rows: host.rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

const spent = { date: '2026-11-02', description: 'Train' };

async function report() {
  const f = fakeHost();
  const r = seed(f.host, 'expense_reports', { title: 'Cluj trip' });
  const id = String(r.id);
  seed(f.host, 'expenses', { report_id: id, amount: 100, exchange_rate: 1 });
  seed(f.host, 'expenses', { report_id: id, amount: 10, exchange_rate: 4.975 });
  seed(f.host, 'mileage_entries', { report_id: id, distance_km: 120.5, rate_per_km: 0.25 });
  seed(f.host, 'per_diem_entries', { report_id: id, rate: 50, meals_deducted: 15 });
  return { ...f, id };
}

describe('expense report life', () => {
  it('submit freezes the totals from the entries', async () => {
    const { host, id } = await report();
    const r = (await host.action('submit', { id })) as Row;
    expect(r).toMatchObject({ status: 'submitted', total_amount: 149.75, mileage_total: 30.13, per_diem_total: 35, grand_total: 214.88 });
    expect(r.submitted_at).toBeString();
    await refusal(host.action('submit', { id }), 'report_not_draft');
    await refusal(host.action('recalculate', { id }), 'report_not_draft');
  });

  it('an empty report is not submitted', async () => {
    const { host } = fakeHost();
    const r = seed(host, 'expense_reports', { title: 'x' });
    expect(await host.action('recalculate', { id: r.id })).toMatchObject({ grand_total: 0 });
    await refusal(host.action('submit', { id: r.id }), 'report_empty');
  });

  it('approve and reject decide a submitted report only', async () => {
    const { host, id, rows } = await report();
    await refusal(host.action('approve', { id }), 'report_not_submitted');
    await host.action('submit', { id });
    expect(await host.action('reject', { id, reason: 'No receipts' })).toMatchObject({ status: 'rejected', rejection_reason: 'No receipts' });
    await refusal(host.action('approve', { id }), 'report_not_submitted');
    rows('expense_reports')[0].status = 'submitted';
    expect(await host.action('approve', { id })).toMatchObject({ status: 'approved' });
  });

  it('reimbursement pays at most the outstanding balance, then closes the report', async () => {
    const { host, id, rows } = await report();
    await host.action('submit', { id });
    await refusal(host.action('reimburse', { id }), 'report_not_approved');
    await host.action('approve', { id });
    await refusal(host.action('reimburse', { id, amount: 300 }), 'exceeds_outstanding');
    const part = (await host.action('reimburse', { id, amount: 100 })) as { report: Row };
    expect(part.report).toMatchObject({ status: 'approved', reimbursed_amount: 100 });
    const rest = (await host.action('reimburse', { id })) as { report: Row; reimbursement: Row };
    expect(rest.reimbursement).toMatchObject({ amount: 114.88, currency: 'RON', payment_method: 'transfer' });
    expect(rest.report.status).toBe('reimbursed');
    expect(rows('expense_reimbursements')).toHaveLength(2);
    await refusal(host.action('reimburse', { id }), 'report_not_approved');
  });
});

describe('a draft is edited only while it is a draft', () => {
  it('creates, edits and deletes a draft report', async () => {
    const { host, rows } = fakeHost();
    const r = (await host.action('createReport', { title: 'Iasi', notes: '' })) as Row;
    expect(r).toMatchObject({ title: 'Iasi', status: 'draft', currency: 'RON', notes: null });
    expect(await host.action('updateDraft', { id: r.id, currency: 'EUR' })).toMatchObject({ currency: 'EUR', status: 'draft' });
    expect(await host.action('deleteDraft', { id: r.id })).toEqual({ id: r.id });
    expect(rows('expense_reports')).toHaveLength(0);
  });

  it('adds and removes entries on a draft only', async () => {
    const { host, id, rows } = await report();
    const e = (await host.action('addExpense', { ...spent, report_id: id, amount: 5 })) as Row;
    expect(e).toMatchObject({ report_id: id, currency: 'RON', exchange_rate: 1, is_reimbursable: true });
    expect(rows('expense_reports')[0].grand_total).toBe(219.88);
    await host.action('removeEntry', { id: e.id, collection: 'expenses' });
    expect(rows('expenses')).toHaveLength(2);
    expect(rows('expense_reports')[0].grand_total).toBe(214.88);
    await refusal(host.action('removeEntry', { id: uid('nope'), collection: 'expenses' }), 'entry_not_found');

    await host.action('submit', { id });
    const kept = String(rows('mileage_entries')[0].id);
    await refusal(host.action('addExpense', { ...spent, report_id: id, amount: 1 }), 'report_not_draft');
    await refusal(host.action('removeEntry', { id: kept, collection: 'mileage_entries' }), 'report_not_draft');
    await refusal(host.action('updateDraft', { id, title: 'x' }), 'report_not_draft');
    await refusal(host.action('deleteDraft', { id }), 'report_not_draft');
    expect(rows('mileage_entries')).toHaveLength(1);
  });

  it('counts what is owed in the report\'s currency, without what the company paid', async () => {
    const { host, rows } = fakeHost();
    const { id: report_id } = (await host.action('createReport', { title: 'Wien', claimant: 'Ana Pop' })) as Row;
    await host.action('addExpense', { ...spent, report_id, amount: 100 });
    await refusal(host.action('addExpense', { ...spent, report_id, amount: 10, currency: 'EUR' }), 'exchange_rate_required');
    await host.action('addExpense', { ...spent, report_id, amount: 10, currency: 'EUR', exchange_rate: 5 });
    await host.action('addExpense', { ...spent, report_id, amount: 400, not_reimbursable: true });
    await host.action('addMileage', { report_id, date: '2026-11-02', from_location: 'Iasi', to_location: 'Wien', distance_km: 100, rate_per_km: 0.8 });
    await refusal(host.action('addPerDiem', { report_id, date: '2026-11-02', destination: 'Wien', rate: 50, meals_deducted: 60 }), 'meals_exceed_rate');
    await host.action('addPerDiem', { report_id, date: '2026-11-02', destination: 'Wien', rate: 50, meals_deducted: 10, is_abroad: true });
    expect(rows('expense_reports')[0]).toMatchObject({ claimant: 'Ana Pop', total_amount: 550, mileage_total: 80, per_diem_total: 40, grand_total: 270 });
    expect(rows('per_diem_entries')[0]).toMatchObject({ currency: 'RON', is_domestic: false });
    // Half a day of 35 is 17.5, less a meal of 7.5; the meals are held to what the day pays.
    await refusal(host.action('addPerDiem', { report_id, date: '2026-11-02', destination: 'Wien', rate: 35, day_percent: 50, meals_deducted: 20 }), 'meals_exceed_rate');
    await host.action('addPerDiem', { report_id, date: '2026-11-02', destination: 'Wien', rate: 35, day_percent: 50, meals_deducted: 7.5 });
    expect(rows('expense_reports')[0]).toMatchObject({ per_diem_total: 50, grand_total: 280 });
    expect(rows('per_diem_entries').map((e) => e.partial_day)).toEqual([false, true]);
    await refusal(host.action('updateDraft', { id: report_id, currency: 'EUR' }), 'report_has_entries');
    expect(await host.action('updateDraft', { id: report_id, currency: 'RON', title: 'Viena' })).toMatchObject({ title: 'Viena' });
  });

  it('a rejected report is corrected and handed in again', async () => {
    const { host, id } = await report();
    await refusal(host.action('reopen', { id }), 'report_not_rejected');
    await host.action('submit', { id });
    await host.action('reject', { id, reason: 'No receipt' });
    expect(await host.action('reopen', { id })).toMatchObject({ status: 'draft', rejection_reason: 'No receipt' });
    expect(await host.action('submit', { id })).toMatchObject({ status: 'submitted', rejection_reason: null });
  });
});
