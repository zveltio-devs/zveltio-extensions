// The payroll actions over an in-memory data API: the filters they use (eq),
// `expect` on update, and paging. The figures are checked by hand. The engine's own data API
// and its checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { computeRO, payrollActions as a, personalDeduction } from './actions';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  payroll_periods: { status: 'open' },
  payroll_entries: { status: 'draft' },
};

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const match = (r: Row, filter: Row) =>
    Object.entries(filter).every(([k, cond]) => {
      if (cond === null || typeof cond !== 'object') return r[k] === cond;
      const [op, v] = Object.entries(cond)[0] as [string, unknown];
      const x = r[k] as string;
      if (op === 'in') return (v as unknown[]).includes(r[k]);
      if (op === 'lte') return x <= (v as string);
      if (op === 'gte') return x >= (v as string);
      throw new Error(`op ${op}`);
    });
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    collections: {
      read: async (c: string, id: string) => rows(c).find((r) => r.id === id) ?? null,
      list: async (c: string, q: { filter?: Row; sort?: string; order?: string; limit?: number; page?: number } = {}) => {
        let out = rows(c).filter((r) => match(r, q.filter ?? {}));
        if (q.sort) out = [...out].sort((x, y) => String(x[q.sort!]).localeCompare(String(y[q.sort!])));
        if (q.order === 'desc') out.reverse();
        const lim = q.limit ?? 100;
        const from = ((q.page ?? 1) - 1) * lim;
        return { records: out.slice(from, from + lim) };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `00000000-0000-0000-0000-${String(++seq).padStart(12, '0')}`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return row;
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id);
        if (!row) throw new ActionRefusal(404, 'not_found', '');
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.map(String).includes(String(row[k]))) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return Object.assign(row, data);
      },
      delete: async (c: string, id: string) => {
        tables[c] = rows(c).filter((r) => r.id !== id);
      },
    },
  };
  return { host, rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(ActionRefusal);
  expect((e as ActionRefusal).code).toBe(code);
};

const RATES = {
  valid_from: '2026-01-01T00:00:00.000Z',
  cas_employee: 25,
  cass_employee: 10,
  income_tax: 10,
  cas_employer: 0,
  cas_particular: 4,
  cas_special: 8,
  cam_employer: 2.25,
  meal_voucher_value: 40,
  minimum_wage: 4325,
  untaxed_amount: 200,
  untaxed_income_limit: 4600,
  personal_deduction_base: 20,
  deduction_percent_1: 25,
  deduction_percent_2: 30,
  deduction_percent_3: 35,
  deduction_percent_4: 45,
  deduction_income_limit: 2000,
  deduction_step: 50,
  deduction_step_percent: 0.5,
  deduction_young_age: 26,
  deduction_young_percent: 15,
  deduction_child_amount: 100,
  meal_vouchers_cass: false,
  meal_vouchers_income_tax: false,
};

const EMP = '10000000-0000-0000-0000-000000000001';

/** Three days of an ordinary illness, on the income of 36,000 lei in 125 days. */
const sick = (period: Row) => ({
  period_id: period.id, employee_id: EMP, series: 'AB', number: '0000001', code: '01', issued_on: '2026-08-03', from_date: '2026-08-03', to_date: '2026-08-05', place: '1', diagnosis: '487', income: 36000, income_days: 125,
});

async function setup() {
  const f = fakeHost();
  const r = f.rows;
  r('employees').push(
    { id: EMP, first_name: 'Ana', last_name: 'Pop', status: 'active', employment_type: 'full_time' },
    { id: 'c', first_name: 'Ion', last_name: 'Contractor', status: 'active', employment_type: 'contractor' },
    { id: 's', first_name: 'Dan', last_name: 'Suspended', status: 'active', employment_type: 'full_time' },
    { id: 'h', first_name: 'Eva', last_name: 'Hourly', status: 'active', employment_type: 'part_time' },
  );
  r('employee_private').push(
    { employee_id: EMP, salary: 5000, national_id: '<1>' },
    { employee_id: 'h', salary: 50 },
  );
  r('employment_contracts').push(
    { id: 'k1', employee_id: EMP, status: 'active', salary: 6000, salary_period: 'month', weekly_hours: 40, contract_type: 'indefinite', position_id: 'p1', start_date: '2026-01-05T00:00:00.000Z' },
    { id: 'k2', employee_id: 's', status: 'suspended', salary: 9000, salary_period: 'month', start_date: '2026-01-05T00:00:00.000Z' },
    { id: 'k3', employee_id: 'h', status: 'active', salary: 50, salary_period: 'hour', start_date: '2026-01-05T00:00:00.000Z' },
  );
  r('payroll_rates').push({ id: 'r1', ...RATES });
  const period = await f.host.collections.insert('payroll_periods', { year: 2026, month: 8 });
  return { ...f, period };
}

describe('hr/payroll actions', () => {
  it('computeRO follows the rates it is given', () => {
    expect(computeRO({ gross: 6000, cas_employer_rate: 4 }, RATES)).toMatchObject({
      cas_employee: 1500,
      cass_employee: 600,
      personal_deduction: 130, // 3 percent of 4325: 1675 above the minimum wage
      taxable_income: 3770,
      income_tax: 377,
      net_salary: 3523,
      cas_employer: 240,
      cam: 135,
      total_employer_cost: 6375,
    });
  });

  it('generatePayroll pays monthly subjects from the contract and recomputes with adjustments', async () => {
    const { host, rows, period } = await setup();
    await host.collections.insert('payroll_meal_vouchers', { period_id: period.id, employee_id: EMP, quantity: 20, face_value: 40 });
    const res = await a.generatePayroll({ period_id: period.id }, host);
    expect(res).toEqual({ generated: 1, skipped: [{ employee: 'Dan Suspended', reason: 'no_days' }, { employee: 'Eva Hourly', reason: 'salary_period=hour' }] });
    const [e] = rows('payroll_entries');
    expect(e).toMatchObject({ employee_id: EMP, gross_salary: 6000, meal_vouchers_amount: 800, net_salary: 4323, cas_employee_rate: 25 });
    expect(period.status).toBe('calculated');

    await host.collections.insert('payroll_adjustments', { entry_id: e.id, type: 'bonus', amount: 1000 });
    await host.collections.insert('payroll_adjustments', { entry_id: e.id, type: 'advance', amount: 500 });
    await a.generatePayroll({ period_id: period.id }, host);
    expect(rows('payroll_entries')).toHaveLength(1);
    expect(rows('payroll_entries')[0]).toMatchObject({ taxable_bonuses: 1000, deductions: 500, cas_employee: 1750 });
  });

  it('the personal deduction follows the scale of art. 77 of the Fiscal Code', () => {
    const at = (income: number, person = {}) => personalDeduction(income, person, RATES);
    // Up to the minimum wage: 20, 25, 30, 35 and 45 percent of it.
    expect([0, 1, 2, 3, 4, 7].map((dependents) => at(4325, { dependents }).basic_deduction)).toEqual([865, 1081, 1298, 1514, 1946, 1946]);
    expect(at(1000).basic_deduction).toBe(865);
    // Rows of the table: +1 to +50 is 19.5, +51 to +100 is 19, +851 to +900 is 11, +1951 to +2000 is 0 and 5.
    expect(at(4326).basic_deduction).toBe(843);
    expect(at(4375).basic_deduction).toBe(843);
    expect(at(4376).basic_deduction).toBe(822);
    expect(at(5225).basic_deduction).toBe(476);
    expect(at(6325).basic_deduction).toBe(0);
    expect(at(6325, { dependents: 1 }).basic_deduction).toBe(216);
    expect(at(6326, { dependents: 4 }).basic_deduction).toBe(0);
    // The young, up to the same limit; children in school at any income; nothing at a second workplace.
    expect(at(4325, { age: 25 }).extra_deduction).toBe(649);
    expect(at(4325, { age: 26 }).extra_deduction).toBe(0);
    expect(at(9000, { age: 25, school_children: 2 })).toEqual({ basic_deduction: 0, extra_deduction: 200 });
    expect(at(4325, { main_workplace: false, dependents: 2, school_children: 1 })).toEqual({ basic_deduction: 0, extra_deduction: 0 });
  });

  it('the net of the minimum wage is the published one', () => {
    // CAS 1031 and CASS 413 on 4125, tax 182 on 4125 - 1031 - 413 - 865 = 1816.
    expect(computeRO({ gross: 4325, untaxed_minimum: 200 }, RATES)).toMatchObject({ cas_employee: 1031, cass_employee: 413, income_tax: 182, net_salary: 2699, cam: 92.81 });
    // Without the facility: 1081, 433 and 195.
    expect(computeRO({ gross: 4325 }, RATES).net_salary).toBe(2616);
  });

  it('a payslip counts the dependents, the children in school and the age on the first day', async () => {
    const { host, rows, period } = await setup();
    rows('employment_contracts')[0].salary = 4325;
    Object.assign(rows('employee_private')[0], { dependents: 2, school_children: 1, birth_date: '2000-08-02T00:00:00.000Z' });
    await a.generatePayroll({ period_id: period.id }, host);
    expect(rows('payroll_entries')[0]).toMatchObject({ dependents: 2, basic_deduction: 1298, extra_deduction: 749, personal_deduction: 2047 });
  });

  it('meal vouchers owe CASS and income tax where the rates say so', () => {
    const v = { gross: 6000, meal_vouchers: 800 };
    // CASS 600 + 80; 6800 is past the deduction's limit; tax on 6000 - 1500 - 600 + (800 - 80) = 4620.
    expect(computeRO(v, { ...RATES, meal_vouchers_cass: true, meal_vouchers_income_tax: true })).toMatchObject({
      cass_employee: 680,
      personal_deduction: 0,
      taxable_income: 4620,
      income_tax: 462,
      net_salary: 4158,
    });
    // CASS on the vouchers alone does not lower the tax on the salary.
    expect(computeRO(v, { ...RATES, meal_vouchers_cass: true })).toMatchObject({ cass_employee: 680, taxable_income: 3770, income_tax: 377 });
  });

  it('a period is paid at the rates in force on its first day', async () => {
    const { host, rows, period } = await setup();
    rows('payroll_rates').push(
      { id: 'r2', ...RATES, valid_from: '2026-08-15T00:00:00.000Z', cas_employee: 30 },
      { id: 'r3', ...RATES, valid_from: '2027-01-01T00:00:00.000Z', cas_employee: 20 },
    );
    await a.generatePayroll({ period_id: period.id }, host);
    expect(rows('payroll_entries')[0]).toMatchObject({ cas_employee: 1500, cas_employee_rate: 25 });
    const february = await host.collections.insert('payroll_periods', { year: 2027, month: 2 });
    await a.generatePayroll({ period_id: february.id }, host);
    expect(rows('payroll_entries')[1]).toMatchObject({ cas_employee: 1200, cas_employee_rate: 20 });
    expect((await a.simulate({ gross_salary: 1000, date: '2026-09-01' }, host)).cas_employee).toBe(300);
  });

  it('without rates in force nothing is computed', async () => {
    const { host, rows } = await setup();
    const past = await host.collections.insert('payroll_periods', { year: 2025, month: 12 });
    await refusal(a.generatePayroll({ period_id: past.id }, host), 'no_rates');
    expect(rows('payroll_entries')).toHaveLength(0);
    expect(past.status).toBe('open');
  });

  it('approve then pay move the period and its entries; a locked period refuses', async () => {
    const { host, rows, period } = await setup();
    await refusal(a.approvePeriod({ id: period.id }, host), 'period_not_ready');
    await a.generatePayroll({ period_id: period.id }, host);
    await a.approvePeriod({ id: period.id }, host);
    expect(rows('payroll_entries')[0].status).toBe('approved');
    await refusal(a.generatePayroll({ period_id: period.id }, host), 'period_locked');
    await refusal(a.recordOvertime({ period_id: period.id, employee_id: EMP, hours: 2 }, host), 'period_locked');
    await a.payPeriod({ id: period.id }, host);
    expect(period.status).toBe('closed');
    expect(rows('payroll_entries')[0].paid_at).toBeString();
  });

  it('overtime is priced from the terms', async () => {
    const { host, period } = await setup();
    const o = await a.recordOvertime({ period_id: period.id, employee_id: EMP, hours: 4 }, host);
    expect(o).toMatchObject({ rate_multiplier: 1.75, amount: 242.31 }); // 6000 / 173.33 × 4 × 1.75
  });

  it('days on sick leave are paid by the indemnity instead of the salary', async () => {
    const { host, rows, period } = await setup();
    await a.recordSickLeave(sick(period), host);
    await a.generatePayroll({ period_id: period.id }, host);
    // August has 21 working days: 6000 × 18 / 21 = 5142.86. Three days of illness, one not paid: 288 × 2 × 55% = 316.8.
    // CAS on 5143 + 317, CASS too (code 01); the deduction at 5459.86 is 8.5% of 4325; the tax on 5460 - 1365 - 546 - 368.
    expect(rows('payroll_entries')[0]).toMatchObject({
      gross_salary: 5142.86, worked_days: 18, month_days: 21, sick_leave_days: 3, sick_leave_amount: 317,
      cas_employee: 1365, cass_employee: 546, personal_deduction: 368, income_tax: 318, net_salary: 3230.86,
    });
  });

  it('Revisal neutralises formulas', async () => {
    const { host, rows } = await setup();
    rows('employee_private')[0].national_id = '=cmd';
    const r = await a.exportRevisal({}, host);
    expect(r.file_content).toContain(`"'=cmd","Pop","Ana","2026-01-05","p1","6000","indefinite",""`);
  });

  it('meal vouchers take the value of the rates, and are replaced when said again', async () => {
    const { host, rows, period } = await setup();
    await a.recordMealVouchers({ period_id: period.id, employee_id: EMP, quantity: 20 }, host);
    await a.recordMealVouchers({ period_id: period.id, employee_id: EMP, quantity: 18 }, host);
    expect(rows('payroll_meal_vouchers')).toHaveLength(1);
    expect(rows('payroll_meal_vouchers')[0]).toMatchObject({ quantity: 18, face_value: 40, employee_name: 'Ana Pop' });
  });

  it('a bonus that is not taxed reaches the net as it is', async () => {
    const { host, rows, period } = await setup();
    await a.generatePayroll({ period_id: period.id }, host);
    const [e] = rows('payroll_entries');
    await a.recordAdjustment({ entry_id: e.id, type: 'bonus', amount: 300, tax_free: true, description: 'Crăciun' }, host);
    await a.generatePayroll({ period_id: period.id }, host);
    expect(e).toMatchObject({ taxable_bonuses: 0, untaxed_bonuses: 300, income_tax: 377, net_salary: 3823 });
  });

  it('a period is not approved while a payslip is out of date', async () => {
    const { host, rows, period } = await setup();
    await a.generatePayroll({ period_id: period.id }, host);
    await a.recordSickLeave(sick(period), host);
    await refusal(a.approvePeriod({ id: period.id }, host), 'payslips_out_of_date');
    expect(period.status).toBe('calculated');
    await a.generatePayroll({ period_id: period.id }, host);
    await a.approvePeriod({ id: period.id }, host);
    expect(period.status).toBe('approved');
    await refusal(a.recordMealVouchers({ period_id: period.id, employee_id: EMP, quantity: 1 }, host), 'period_locked');
    await refusal(a.recordAdjustment({ entry_id: rows('payroll_entries')[0].id, type: 'bonus', amount: 1, description: 'x' }, host), 'period_locked');
  });

  it('a recorded row is taken out while the period is worked on, and kept once it is approved', async () => {
    const { host, rows, period } = await setup();
    const voucher = (await a.recordMealVouchers({ period_id: period.id, employee_id: EMP, quantity: 5 }, host)) as Row;
    await a.recordSickLeave(sick(period), host);
    const overtime = (await a.recordOvertime({ period_id: period.id, employee_id: EMP, hours: 2 }, host)) as Row;
    await a.generatePayroll({ period_id: period.id }, host);
    await a.removeOvertime({ id: overtime.id }, host);
    expect(rows('payroll_overtime')).toHaveLength(0);
    await a.generatePayroll({ period_id: period.id }, host);
    await a.approvePeriod({ id: period.id }, host);
    await refusal(a.removeMealVouchers({ id: voucher.id }, host), 'period_locked');
    await refusal(a.removeSickLeave({ id: rows('payroll_sick_leave')[0].id }, host), 'period_locked');
  });
});
