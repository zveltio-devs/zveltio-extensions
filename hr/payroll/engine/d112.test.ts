// Declaration 112, over the SDK's test host. The files of the first test were
// also passed through ANAF's validator (D112Validator, offline): no error.
// The figures are worked out by hand from the texts in force in autumn 2026.
import { describe, expect, it } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { nums } from '../../../testing/seed';
import { payrollActions } from './actions';
import { easter, workingDays } from './calendar';
import { pays } from './sick';

type Row = Record<string, any>;
const uid = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
/** A valid personal number for test person `k`. */
const cnp = (k: number, year = 90, first = 1) => {
  const n = `${first}${year}0101${'40'}${String(k).padStart(3, '0')}`;
  const c = [...'279146358279'].reduce((t, w, i) => t + Number(w) * Number(n[i]), 0) % 11;
  return n + (c === 10 ? 1 : c);
};
const SEPTEMBER = uid(9);
const OCTOBER = uid(10);

interface Person {
  name: string;
  salary: number;
  hours?: number;
  own?: Row;
  contract?: Row;
  extra?: Row;
  /** A second contract. */
  also?: Row;
}

function firm(people: Person[], rates: Row = {}, employer: Row = {}) {
  const id = (k: number) => uid(100 + k);
  const t = testHost({
    dir: new URL('..', import.meta.url),
    actions: payrollActions,
    with: [{ dir: new URL('../../employees/', import.meta.url) }],
    rows: {
      employees: people.map((p, k) => ({ id: id(k), first_name: 'Ion & Ana', last_name: p.name, email: `p${k}@example.ro`, status: 'active', employment_type: 'full_time', hire_date: '2024-01-08' })),
      employee_private: people.map((p, k) => ({ id: uid(200 + k), employee_id: id(k), national_id: cnp(k + 1), birth_date: '1990-01-01', ...p.own })),
      employment_contracts: people.flatMap((p, k) =>
        [p.contract ?? {}, ...(p.also ? [p.also] : [])].map((over, i) => ({
          id: uid(300 + k + i * 50), contract_number: `C${k}-${i}`, employee_id: id(k), status: 'active', contract_type: 'indefinite', salary: p.salary, salary_period: 'month',
          currency: 'RON', weekly_hours: p.hours ?? 40, start_date: '2024-01-08', ...over,
        })),
      ),
      payroll_offices: [{ id: uid(800), name: 'Punct de lucru Cluj', tax_id: 'RO18547290' }, { id: uid(801), name: 'Punct de lucru Iași', tax_id: '1590082' }],
      payroll_people: people.flatMap((p, k) => (p.extra ? [{ id: uid(400 + k), employee_id: id(k), pensioner: false, ...p.extra }] : [])),
      payroll_employer: [
        { singleton: 'employer', name: 'Firma "Noastră" & Fiii SRL', tax_id: 'RO 14399840', reg_no: 'J2026000123456', caen: '4321', address: 'Str. Lungă 1, Brașov', phone: '0722000000', email: 'a@b.ro', health_house: 'BV', last_name: 'Pop', first_name: 'Ana', role: 'Administrator', ...employer },
      ],
      payroll_rates: [
        {
          valid_from: '2026-07-01', cas_employee: 25, cass_employee: 10, income_tax: 10, cas_employer: 0, cas_particular: 4, cas_special: 8, cam_employer: 2.25, meal_voucher_value: 40, minimum_wage: 4325, untaxed_amount: 200, untaxed_income_limit: 4600,
          deduction_income_limit: 2000, deduction_step: 50, deduction_step_percent: 0.5, personal_deduction_base: 20, deduction_percent_1: 25, deduction_percent_2: 30, deduction_percent_3: 35, deduction_percent_4: 45,
          deduction_young_percent: 15, deduction_young_age: 26, deduction_child_amount: 100, meal_vouchers_cass: true, meal_vouchers_income_tax: true, ...rates,
        },
      ],
      payroll_periods: [{ id: SEPTEMBER, year: 2026, month: 9, status: 'open' }, { id: OCTOBER, year: 2026, month: 10, status: 'open' }],
    },
  } as TestHostOptions);
  const run = async (name: string, input: Row) => (await t.action(name, input, name === 'downloadD112' ? { files: { write: { name: 'D112.xml', maxBytes: 16777216 } } } : undefined)) as Row;
  return {
    t,
    run,
    slip: (k: number, period = SEPTEMBER) => t.rows('payroll_entries').find((e) => e.employee_id === id(k) && e.period_id === period) as Row,
    sick: (k: number, series: string, code: string, from: string, to: string, over: Row = {}) =>
      run('recordSickLeave', {
        period_id: from < '2026-10' ? SEPTEMBER : OCTOBER, employee_id: id(k), series: series.slice(0, 2), number: series.slice(2), code, from_date: from, to_date: to, issued_on: from, place: '1', diagnosis: '487',
        ...(over.initial_number ? {} : { income: 36000, income_days: 125 }), ...over,
      }),
    file: async (period: string, name?: string) => {
      await run('approvePeriod', { id: period });
      await run('downloadD112', { period_id: period });
      const xml = t.rows('payroll_exports').at(-1)!.file_content as string;
      if (name && process.env.D112_OUT) writeFileSync(`${process.env.D112_OUT}/${name}.xml`, xml);
      return xml;
    },
  };
}
const attrs = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag} ([^>]*?)/?>`, 'g'))].map((m) => Object.fromEntries([...m[1]!.matchAll(/([\w]+)="([^"]*)"/g)].map((a) => [a[1]!, a[2]!])));
const code = async (p: Promise<unknown>) => p.then(() => 'done', (e) => e.code);

const EVERYONE: Person[] = [
  { name: 'Normal', salary: 6000, own: { dependents: 2, school_children: 1 } }, // 0
  { name: 'Minim', salary: 4325, own: { birth_date: '2003-05-01' } },
  { name: 'Parțial', salary: 2200, hours: 20 },
  { name: 'Student', salary: 2200, hours: 20, own: { birth_date: '2005-05-01' }, extra: { minimum_base_exemption: '1' } },
  { name: 'Pensionar', salary: 5000, extra: { pensioner: true } },
  { name: 'Pensionar parțial', salary: 1500, hours: 10, extra: { pensioner: true, minimum_base_exemption: '4' } }, // 5
  { name: 'A doua', salary: 3000, hours: 20, own: { main_workplace: false }, extra: { minimum_base_exemption: '5', health_house: 'CV' } },
  { name: 'Bolnav', salary: 6000 },
  { name: 'Mamă', salary: 6000, own: { national_id: cnp(9, 92, 2) } },
  { name: 'Copil', salary: 6000 },
  { name: 'Spital', salary: 6000 }, // 10
  { name: 'Nou', salary: 4325, contract: { start_date: '2026-09-14' } },
  { name: 'Plecat', salary: 6000, contract: { status: 'ended', end_date: '2026-09-11' } },
  { name: 'Suspendat', salary: 6000 },
  { name: 'Parțial bolnav', salary: 2200, hours: 20 },
  { name: 'Carantină', salary: 6000 }, // 15
  { name: 'Risc', salary: 6000, own: { national_id: cnp(17, 92, 2) } },
  { name: 'Oncologic', salary: 6000 },
  { name: 'Izolat', salary: 6000 },
  { name: 'Minim bolnav', salary: 4325 },
  { name: 'Greu', salary: 6000 }, // 20
  { name: 'Urgență', salary: 6000 },
  { name: 'Parțial, bază mare', salary: 2200, hours: 20 },
];

describe('declaration 112', () => {
  it('every kind of person and certificate, over two months', async () => {
    const f = firm(EVERYONE);
    f.t.rows('contract_suspensions').push({ id: uid(500), contract_id: uid(313), start_date: '2026-09-21', end_date: '2026-09-25', reason_code: 'unpaid' });
    const S = { period_id: SEPTEMBER };
    await f.run('recordMealVouchers', { ...S, employee_id: uid(100), quantity: 20 });
    await f.run('recordMealVouchers', { ...S, employee_id: uid(102), quantity: 20 });
    await f.sick(7, 'AB0000001', '01', '2026-09-28', '2026-09-30'); // 3 days, continued in October
    await f.sick(8, 'AB0000002', '08', '2026-09-01', '2026-09-30', { place: '2' });
    await f.sick(9, 'AB0000003', '09', '2026-09-07', '2026-09-11', { patient_id: cnp(77, 20, 5) });
    await f.sick(10, 'AB0000004', '14', '2026-09-07', '2026-09-18', { place: '2', national_programme: true });
    await f.sick(14, 'AB0000005', '01', '2026-09-07', '2026-09-11');
    await f.sick(15, 'AB0000006', '07', '2026-09-07', '2026-09-11');
    await f.sick(16, 'AB0000007', '15', '2026-09-07', '2026-09-11');
    await f.sick(17, 'AB0000008', '17', '2026-09-07', '2026-09-11', { patient_id: cnp(78) });
    await f.sick(18, 'AB0000009', '51', '2026-09-07', '2026-09-11', { contagious_code: '24' });
    await f.sick(19, 'AB0000010', '01', '2026-09-07', '2026-09-11');
    await f.sick(20, 'AB0000011', '91', '2026-09-07', '2026-09-11', { patient_id: cnp(77, 20, 5) });
    await f.sick(21, 'AB0000012', '06', '2026-09-07', '2026-09-11', { emergency_code: '1' });
    await f.sick(22, 'AB0000015', '12', '2026-09-01', '2026-09-18', { income: 120000 });
    expect(await f.run('generatePayroll', S)).toEqual({ generated: 23, skipped: [] });
    const september = await f.file(SEPTEMBER, 'september');

    await f.sick(7, 'AB0000013', '01', '2026-10-01', '2026-10-09', { initial_series: 'AB', initial_number: '0000001' });
    await f.sick(7, 'AB0000014', '01', '2026-10-10', '2026-10-16', { initial_series: 'AB', initial_number: '0000001' });
    await f.run('generatePayroll', { period_id: OCTOBER });
    const october = await f.file(OCTOBER, 'october');

    expect(attrs(september, 'asigurat')).toHaveLength(23);
    expect(attrs(october, 'asigurat')).toHaveLength(22); // who left in September is gone
    expect(september).toContain('den="Firma &#34;Noastră&#34; &#38; Fiii SRL"');
    expect(october).toContain('Data_CMI="28.09.2026"');

    // What every total is made of, recomputed from the people.
    for (const xml of [september, october]) {
      const owed = Object.fromEntries(attrs(xml, 'angajatorA').map((a) => [a.A_codOblig, Number(a.A_datorat)]));
      const total = (tag: string, key: string) => attrs(xml, tag).reduce((t, a) => t + Number(a[key] ?? 0), 0);
      expect(owed['602']).toBe(total('asiguratE3', 'E3_15'));
      expect(owed['412']).toBe(total('asiguratA', 'A_14') + total('asiguratB4', 'B4_8'));
      expect(owed['432']).toBe(total('asiguratA', 'A_12') + total('asiguratB4', 'B4_6'));
      expect(owed['480']).toBe(Math.round((total('asiguratA', 'A_5') + total('asiguratB4', 'B4_14')) * 0.0225));
    }
  });

  it('several contracts of one person, particular and special conditions, offices, work accidents', async () => {
    const f = firm([
      { name: 'Alături', salary: 6000, own: { dependents: 1 }, also: { salary: 2001, weekly_hours: 20 } }, // 0
      { name: 'Schimbat', salary: 4325, contract: { status: 'ended', end_date: '2026-09-11' }, also: { salary: 7001, start_date: '2026-09-14' } },
      { name: 'Două jumătăți', salary: 1501, hours: 20, also: { salary: 1403, weekly_hours: 20 } },
      { name: 'Deosebite', salary: 6000, extra: { working_conditions: 'particular', office_id: uid(800) } },
      { name: 'Miner', salary: 8000, extra: { working_conditions: '1', office_id: uid(801) } },
      { name: 'Miner bolnav', salary: 8000, extra: { working_conditions: '1', office_id: uid(801) } }, // 5
      { name: 'Accidentat', salary: 6000 },
      { name: 'Accident și boală', salary: 6000 },
      { name: 'Bolnav alături', salary: 6000, also: { salary: 2001, weekly_hours: 20 } },
      { name: 'Accident lung', salary: 6000 },
    ]);
    await f.sick(5, 'AB0000001', '01', '2026-09-07', '2026-09-11');
    // Thursday to the Wednesday after: the employer bears Thursday to Saturday, the pension fund three working days.
    const hurt = await f.sick(6, 'AB0000002', '03', '2026-09-10', '2026-09-16');
    expect(nums(hurt)).toMatchObject({ percent: 80, cut: false, employer_days: 2, fund_days: 3, employer_amount: 461, fund_amount: 691, amount: 1152 });
    expect(nums(await f.sick(7, 'AB0000003', '02', '2026-09-10', '2026-09-11', { emergency_code: '1' }))).toMatchObject({ percent: 100, employer_amount: 576 });
    await f.sick(7, 'AB0000004', '01', '2026-09-21', '2026-09-25');
    await f.sick(8, 'AB0000005', '01', '2026-09-07', '2026-09-11');
    await f.sick(9, 'AB0000006', '04', '2026-09-01', '2026-09-15');
    await f.sick(9, 'AB0000007', '04', '2026-09-16', '2026-09-30', { initial_series: 'AB', initial_number: '0000006' });
    expect(await f.run('generatePayroll', { period_id: SEPTEMBER })).toEqual({ generated: 14, skipped: [] });
    const of = (k: number) => f.t.rows('payroll_entries').filter((e) => e.employee_id === uid(100 + k)).sort((a, b) => Number(b.gross_salary) - Number(a.gross_salary)) as Row[];

    // One beside the other: the second is no main workplace and has no deduction. CAS is 25% of 8,001 together.
    expect(of(0).map((e) => [e.main_workplace, e.cas_employee, e.cass_employee, e.personal_deduction])).toEqual([[true, 1500, 600, 346], [false, 500, 200, 0]]);
    // One after the other: the same workplace, one deduction, by the income of both.
    expect(of(1).map((e) => [e.main_workplace, e.worked_days, e.left_on && String(e.left_on).slice(0, 10)])).toEqual([[true, 13, null], [true, 9, '2026-09-11']]);
    // Two halves under the minimum wage: the difference goes by both, 1031 - 726 and 413 - 290.
    expect(of(2).map((e) => [e.cas_employee, e.minimum_cas_base, e.cas_difference, e.cass_difference])).toEqual([[375, 0, 0, 0], [351, 4125, 305, 123]]);
    expect(of(3)[0]).toMatchObject({ cas_employer: 240, office_tax_id: 'RO18547290' });
    // What an accident pays owes no contributions, only tax; CAM on the employer's part.
    expect(of(6)[0]).toMatchObject({ sick_leave_days: 5, sick_leave_amount: 1152, cas_base: 4636, cas_employee: 1159, cass_employee: 464, cam: 114.68 });

    const xml = await f.file(SEPTEMBER, 'contracts');
    const [c1] = attrs(xml, 'angajatorC1');
    expect(c1).toMatchObject({ C1_21: '6000', C1_22: '0', C1_7: attrs(xml, 'angajatorC3')[0]!.C3_14 });
    expect(attrs(xml, 'angajatorC3')[0]).toMatchObject({ C3_11: '3' });
    expect(attrs(xml, 'angajatorF2').map((a) => a.F2_cif)).toEqual(['1590082', '18547290']);
    expect(attrs(xml, 'asigurat')).toHaveLength(10);
    expect(attrs(xml, 'asiguratD').map((a) => a.D_9)).toEqual(['01', '01', '01']);
    const owed = Object.fromEntries(attrs(xml, 'angajatorA').map((a) => [a.A_codOblig, Number(a.A_datorat)]));
    expect(owed['481']).toBe(240);
    const tax = (tag: string, key: string) => attrs(xml, tag).reduce((t, a) => t + Number(a[key]), 0);
    expect(owed['602']).toBe(tax('angajatorF1', 'F1_suma') + tax('angajatorF2', 'F2_suma'));
  });

  it('the minimum wage: 200 lei free, for the part of the month worked, up to 4,600 lei gross', async () => {
    const f = firm([
      { name: 'Minim', salary: 4325 },
      { name: 'Nou', salary: 4325, contract: { start_date: '2026-09-14' } },
      { name: 'Peste', salary: 4325 },
      { name: 'Altundeva', salary: 4325, own: { main_workplace: false } },
    ]);
    await f.run('recordOvertime', { period_id: SEPTEMBER, employee_id: uid(102), hours: 8 }); // 349.35
    await f.run('generatePayroll', { period_id: SEPTEMBER });
    // The net everyone publishes for the minimum wage from July 2026.
    expect(f.slip(0)).toMatchObject({ untaxed_minimum: 200, cas_base: 4125, cas_employee: 1031, cass_employee: 413, personal_deduction: 865, income_tax: 182, net_salary: 2699 });
    // 13 of the 22 working days: 4325 × 13 / 22 = 2555.68 and 200 × 13 / 22 = 118.
    expect(f.slip(1)).toMatchObject({ worked_days: 13, gross_salary: 2555.68, untaxed_minimum: 118, cas_base: 2438 });
    expect(f.slip(2)).toMatchObject({ untaxed_minimum: 0, cas_base: 4674 });
    expect(f.slip(3)).toMatchObject({ untaxed_minimum: 0, personal_deduction: 0 });
    const xml = await f.file(SEPTEMBER);
    expect(attrs(xml, 'asiguratA').map((a) => [a.A_1, a.A_13, a.A_13S, a.A_13C])).toEqual([
      ['1', '4325', '0', '0'],
      ['51', '4125', '200', '4325'],
      ['51', '2438', '118', '2556'],
      ['1', '4674', '0', '0'],
    ]);
  });

  it('part time under the minimum wage: the employer pays the difference, unless the person is excepted', async () => {
    const f = firm([
      { name: 'Parțial', salary: 2200, hours: 20 },
      { name: 'Student', salary: 2200, hours: 20, extra: { minimum_base_exemption: '1' } },
      { name: 'Peste', salary: 4200, hours: 20 },
    ]);
    await f.run('generatePayroll', { period_id: SEPTEMBER });
    // On 4125: 1031 - 550 and 413 - 220. Nothing more is withheld from the person.
    expect(f.slip(0)).toMatchObject({ cas_employee: 550, cass_employee: 220, minimum_cas_base: 4125, cas_difference: 481, cass_difference: 193, net_salary: 1373 });
    expect(f.slip(0).total_employer_cost).toBe(2200 + 49.5 + 481 + 193);
    expect(f.slip(1)).toMatchObject({ minimum_cas_base: 0, cas_difference: 0, net_salary: 1373 });
    expect(f.slip(2)).toMatchObject({ minimum_cas_base: 0, cas_difference: 0 });
    const xml = await f.file(SEPTEMBER);
    expect(attrs(xml, 'angajatorA').slice(-2).map((a) => [a.A_codOblig, a.A_plata])).toEqual([['458', '481'], ['459', '193']]);
    expect(attrs(xml, 'asigurat').map((a) => [a.numeAsig, a.asigExc, a.motivExc])).toEqual([['Parțial', '2', undefined], ['Peste', undefined, undefined], ['Student', '1', '1']]);
  });

  it('an illness that goes on raises what the earlier certificates pay', async () => {
    const f = firm([{ name: 'Bolnav', salary: 6000 }]);
    // Daily 288. Three working days, the first not paid, at 55%: 2 × 288 × 55% = 317.
    const first = await f.sick(0, 'AB0000001', '01', '2026-09-28', '2026-09-30');
    expect(nums(first)).toMatchObject({ days: 3, percent: 55, cut: true, employer_days: 3, employer_paid_days: 2, employer_amount: 317, fund_amount: 0, amount: 317 });
    await f.run('generatePayroll', { period_id: SEPTEMBER });
    await f.file(SEPTEMBER);
    // 12 days in all: 65%. The employer bears up to the sixth day (1 to 3 October), the fund the five working days after it.
    // The September days at 65% are 374, so 57 more.
    const second = await f.sick(0, 'AB0000002', '01', '2026-10-01', '2026-10-09', { initial_series: 'AB', initial_number: '0000001' });
    expect(nums(second)).toMatchObject({ percent: 65, cut: false, employer_days: 2, fund_days: 5, employer_amount: 374, fund_amount: 936, previous_employer: 57, previous_fund: 0, amount: 1367 });
    // 19 days in all: 75%, for October's first certificate too, and 432 - 317 for September.
    const third = await f.sick(0, 'AB0000003', '01', '2026-10-10', '2026-10-16', { initial_series: 'AB', initial_number: '0000001' });
    expect(nums(third)).toMatchObject({ percent: 75, employer_days: 0, fund_days: 5, fund_amount: 1080, previous_employer: 0, amount: 1080 });
    const now = () => f.t.rows('payroll_sick_leave').find((r) => r.number === '0000002') as Row;
    expect(now()).toMatchObject({ percent: 75, employer_amount: 432, fund_amount: 1080, previous_employer: 115, amount: 1627 });
    // September stays as it was approved; without the third certificate October goes back.
    expect(f.t.rows('payroll_sick_leave').find((r) => r.number === '0000001')).toMatchObject({ percent: 55, amount: 317 });
    await f.run('removeSickLeave', { id: third.id });
    expect(now()).toMatchObject({ percent: 65, previous_employer: 57, amount: 1367 });
  });

  it('the average comes from the last six payslips; what cannot be known is asked for', async () => {
    const f = firm([{ name: 'Bolnav', salary: 6000 }]);
    const paper = { income: undefined, income_days: undefined };
    expect(await code(f.sick(0, 'AB0000001', '01', '2026-10-05', '2026-10-07', paper))).toBe('income_required');
    for (let k = 4; k <= 9; k++) {
      const id = k === 9 ? SEPTEMBER : uid(600 + k);
      if (k < 9) f.t.rows('payroll_periods').push({ id, year: 2026, month: k, status: 'closed' });
      f.t.rows('payroll_entries').push({ id: uid(700 + k), period_id: id, employee_id: uid(100), employee_name: 'Bolnav', gross_salary: k === 4 ? 90000 : 6000, worked_days: 20, sick_leave_days: 0, status: 'paid' });
    }
    // 90,000 counts as 12 minimum wages, 51,900.
    expect(nums(await f.sick(0, 'AB0000001', '01', '2026-10-05', '2026-10-07', paper))).toMatchObject({ income: 81900, income_days: 120, daily_income: 682.5 });
    const refused = (series: string, c: string, from: string, to: string, over: Row = {}) => code(f.sick(0, series, c, from, to, over));
    expect(await refused('AB0000001', '01', '2026-10-12', '2026-10-13')).toBe('already_recorded');
    expect(await refused('AB0000002', '01', '2026-10-07', '2026-10-08')).toBe('certificate_overlaps');
    expect(await refused('AB0000002', '01', '2026-10-28', '2026-11-03')).toBe('dates_outside_period');
    expect(await refused('AB0000002', '09', '2026-10-12', '2026-10-13')).toBe('patient_required');
    expect(await refused('AB0000002', '06', '2026-10-12', '2026-10-13')).toBe('illness_code');
    expect(await refused('AB0000002', '51', '2026-10-12', '2026-10-13', { contagious_code: '35' })).toBe('illness_code');
    expect(await refused('AB0000002', '01', '2026-10-12', '2026-10-13', { initial_series: 'ZZ', initial_number: '1' })).toBe('initial_from_required');
  });

  it('refuses what it cannot declare', async () => {
    const f = firm([{ name: 'Fără CNP', salary: 6000, own: { national_id: '1900101400011' } }], {}, { tax_id: 'x' });
    const file = () => code(f.run('downloadD112', { period_id: SEPTEMBER }));
    await f.run('generatePayroll', { period_id: SEPTEMBER });
    expect(await file()).toBe('period_not_ready');
    await f.run('approvePeriod', { id: SEPTEMBER });
    expect(await file()).toBe('employer_details_missing');
    f.t.rows('payroll_employer')[0]!.tax_id = '14399840';
    expect(await file()).toBe('national_id_missing');
    f.t.rows('employee_private')[0]!.national_id = cnp(1);
    f.t.rows('payroll_entries')[0]!.cas_employer_rate = 4;
    expect(await file()).toBe('rates_not_declarable');
    f.t.rows('payroll_entries')[0]!.cas_employer_rate = 0;
    await f.run('downloadD112', { period_id: SEPTEMBER, rectifies: true });
    expect(f.t.rows('payroll_exports').at(-1)!.file_content).toContain('d_rec="1"');
  });

  it('a person who left has no payslip any more, and the period says so before it is approved', async () => {
    const f = firm([{ name: 'Pleacă', salary: 6000 }, { name: 'Rămâne', salary: 6000 }]);
    await f.run('generatePayroll', { period_id: OCTOBER });
    Object.assign(f.t.rows('employment_contracts')[0]!, { status: 'ended', end_date: '2026-09-30' });
    expect(await code(f.run('approvePeriod', { id: OCTOBER }))).toBe('payslips_out_of_date');
    expect(await f.run('generatePayroll', { period_id: OCTOBER })).toMatchObject({ generated: 1 });
    expect(f.t.rows('payroll_entries')).toHaveLength(1);
  });
});

describe('certificates and working days', () => {
  it('the working days are those ANAF counts', () => {
    const days = [18, 20, 22, 20, 20, 21, 23, 21, 22, 22, 20, 21];
    expect(days.map((_, m) => workingDays(`2026-${String(m + 1).padStart(2, '0')}-01`, new Date(Date.UTC(2026, m + 1, 0)).toISOString().slice(0, 10)).length)).toEqual(days);
    expect([2025, 2026, 2027].map(easter)).toEqual(['2025-04-20', '2026-04-12', '2027-05-02']);
  });

  it('no day is taken off where the law says so', () => {
    const c = { from: '2026-09-07', to: '2026-09-18', issued: '2026-09-07', code: '01', place: '1', national_programme: false, percent: null, daily: 300 };
    const paid = (over: object) => {
      const p = pays({ ...c, ...over }, c.from, c.to);
      return [p.percent, p.cut, p.employer_days, p.employer_paid_days, p.fund_days, p.fund_paid_days];
    };
    expect(paid({})).toEqual([65, true, 5, 4, 5, 5]);
    expect(paid({ place: '2' })).toEqual([65, false, 5, 5, 5, 5]);
    expect(paid({ code: '14', national_programme: true })).toEqual([100, false, 5, 5, 5, 5]);
    expect(paid({ code: '08' })).toEqual([85, false, 0, 0, 10, 10]);
    expect(paid({ code: '09' })).toEqual([85, true, 0, 0, 10, 9]);
    expect(paid({ issued: '2026-01-30' })).toEqual([65, false, 5, 5, 5, 5]);
    expect(paid({ percent: 75 })[0]).toBe(75);
  });
});
