import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';
import { monthEnd, monthStart, workingDays } from './calendar.js';
import { type Employer, type Leave, type Slip, add, d112Xml, whole } from './d112.js';
import { CODES, type Certificate, pays } from './sick.js';

// What payroll does beyond plain edits, as actions (`POST /ext/hr/payroll/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): the collections' permissions, column
// rules, revisions, flows and audit are a PATCH's own, and a throw rolls back
// everything the action wrote. Periods and rates are plain edits through
// `/api/data`; payslips and what they are computed from are written only here
// (`writtenBy: actions`), so an approved period stays as it was approved. Employment terms are read from
// `hr/employees`' collections.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const PER = 'payroll_periods';
const ENT = 'payroll_entries';
const SICK = 'payroll_sick_leave';
const VOUCHERS = 'payroll_meal_vouchers';
const OVERTIME = 'payroll_overtime';
const EMPLOYER = 'payroll_employer';
const PEOPLE = 'payroll_people';
const PAGE = 500;

/** The figures of a `payroll_rates` row: rates and percentages in percent, amounts in lei. */
const FIGURES = [
  'minimum_wage',
  'untaxed_amount',
  'untaxed_income_limit',
  'cas_employee',
  'cass_employee',
  'income_tax',
  'cas_employer',
  'cas_particular',
  'cas_special',
  'cam_employer',
  'meal_voucher_value',
  'personal_deduction_base',
  'deduction_percent_1',
  'deduction_percent_2',
  'deduction_percent_3',
  'deduction_percent_4',
  'deduction_income_limit',
  'deduction_step',
  'deduction_step_percent',
  'deduction_young_age',
  'deduction_young_percent',
  'deduction_child_amount',
] as const;

/** What the law sets, as a `payroll_rates` row holds it. */
export type Rates = Record<(typeof FIGURES)[number], number> & {
  /** Meal vouchers count towards the health contribution. */
  meal_vouchers_cass: boolean;
  /** Meal vouchers are taxed as income. */
  meal_vouchers_income_tax: boolean;
};

const n = (v: unknown) => Number(v ?? 0);
const cents = (v: number) => Math.round(v * 100) / 100;

/** A date as the data API answers it (an ISO timestamp), cut to its day. */
const day = (v: unknown) => String(v ?? '').slice(0, 10);

async function load(host: Host, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}

async function all(host: Host, collection: string, filter: Row): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: 'id', count: 'none' });
    const recs = (res.records as Row[]) ?? [];
    out.push(...recs);
    if (recs.length < PAGE) return out;
  }
}

/** The rates in force on a day (`YYYY-MM-DD`): the `payroll_rates` row with the latest start up to it. */
async function ratesOn(host: Host, on: string): Promise<Rates> {
  const res = await host.collections.list('payroll_rates', {
    filter: { valid_from: { lte: on } },
    sort: 'valid_from',
    order: 'desc',
    limit: 1,
    count: 'none',
  });
  const r = ((res.records as Row[]) ?? [])[0];
  if (!r) throw new ActionRefusal(409, 'no_rates', `No payroll rates are in force on ${on}. Add them under Payroll rates.`);
  return {
    ...(Object.fromEntries(FIGURES.map((k) => [k, n(r[k])])) as Record<(typeof FIGURES)[number], number>),
    meal_vouchers_cass: r.meal_vouchers_cass === true,
    meal_vouchers_income_tax: r.meal_vouchers_income_tax === true,
  };
}

const firstDay = (p: Row) => monthStart(n(p.year), n(p.month));
const lastDay = (p: Row) => monthEnd(n(p.year), n(p.month));

/** A period is paid at the rates in force on its first day. */
const periodRates = (host: Host, p: Row) => ratesOn(host, firstDay(p));

/** What the personal deduction depends on, of the employee. */
interface Person {
  /** The deduction is granted at the main workplace only. */
  main_workplace?: boolean;
  dependents?: number;
  /** Children in school for whom this employee, not the other parent, claims the deduction. */
  school_children?: number;
  /** In whole years; `null` when the date of birth is not known. */
  age?: number | null;
}

/**
 * The personal deduction of art. 77 of the Fiscal Code, in whole lei. The basic
 * one is a percentage of the minimum wage by the number of dependents; it falls
 * by a step for each 50 lei the month's gross income is above the minimum wage,
 * and past the limit there is none. The additional ones are for the young, up to
 * the same limit, and for each child in school, at any income.
 */
export function personalDeduction(income: number, person: Person, rates: Rates) {
  if (person.main_workplace === false) return { basic_deduction: 0, extra_deduction: 0 };
  const above = Math.max(0, cents(income - rates.minimum_wage));
  const within = above <= rates.deduction_income_limit;
  const scale = [
    rates.personal_deduction_base,
    rates.deduction_percent_1,
    rates.deduction_percent_2,
    rates.deduction_percent_3,
    rates.deduction_percent_4,
  ];
  const percent = scale[Math.min(person.dependents ?? 0, 4)] - Math.ceil(above / rates.deduction_step) * rates.deduction_step_percent;
  const young = within && person.age != null && person.age < rates.deduction_young_age ? rates.deduction_young_percent : 0;
  const ofWage = (p: number) => Math.round(cents((rates.minimum_wage * p) / 100));
  return {
    basic_deduction: within ? ofWage(Math.max(0, percent)) : 0,
    extra_deduction: ofWage(young) + (person.school_children ?? 0) * rates.deduction_child_amount,
  };
}

/** Whole years between two dates (`YYYY-MM-DD`). */
const yearsBetween = (from: string, to: string) =>
  Number(to.slice(0, 4)) - Number(from.slice(0, 4)) - (to.slice(5) < from.slice(5) ? 1 : 0);

/** What the same person's other payslip of the month already owes. */
interface Before {
  cas_base: number;
  cas: number;
  cass_base: number;
  cass: number;
  sick: number;
}

interface CalcInput extends Person {
  gross: number;
  /** The payslips before this one: contributions are rounded, and compared with the minimum, for the person. */
  before?: Before;
  /** Earned on the person's other contracts at the main workplace: the deduction goes by all of it. */
  other_income?: number;
  /** The deduction is given on the person's first payslip. */
  no_deduction?: boolean;
  /** What a work accident pays, all of it and the employer's part, within `sick_leave_amount`: no contributions, only tax and CAM on the employer's part. */
  accident?: number;
  accident_employer?: number;
  /** What the employer owes to the pension fund for particular or special working conditions, in percent. */
  cas_employer_rate?: number;
  /** Instead of the one the law's scale gives. */
  personal_deduction?: number;
  /** The indemnities of the month; `sick_taxed` and `sick_cass` say how much of them owes tax and the health contribution. */
  sick_leave_amount?: number;
  sick_taxed?: number;
  sick_cass?: number;
  meal_vouchers?: number;
  overtime_amount?: number;
  night_shift_bonus?: number;
  taxable_bonuses?: number;
  /** Paid as they are: no contributions, no tax. */
  untaxed_bonuses?: number;
  deductions?: number;
  /** The part of the minimum wage that owes neither contributions nor tax. */
  untaxed_minimum?: number;
  /** Contributions are owed at least on these; the employer bears the difference. 0 where the rule does not apply. */
  minimum_cas?: number;
  minimum_cass?: number;
}

/**
 * One month's Romanian payslip from the gross and its additions. Contributions,
 * bases and tax are whole lei, as declaration 112 has them, so what is withheld
 * is what is declared.
 */
export function computeRO(input: CalcInput, rates: Rates) {
  const {
    gross,
    sick_leave_amount = 0,
    sick_taxed = sick_leave_amount,
    sick_cass = sick_leave_amount,
    meal_vouchers = 0,
    overtime_amount = 0,
    night_shift_bonus = 0,
    taxable_bonuses = 0,
    untaxed_bonuses = 0,
    deductions = 0,
    untaxed_minimum = 0,
    minimum_cas = 0,
    minimum_cass = 0,
    before = { cas_base: 0, cas: 0, cass_base: 0, cass: 0, sick: 0 },
    accident = 0,
    accident_employer = 0,
    cas_employer_rate = 0,
  } = input;
  const total_gross = gross + overtime_amount + night_shift_bonus + taxable_bonuses;
  // Vouchers are income of the month where they are taxed as such.
  const income = total_gross + sick_taxed + (rates.meal_vouchers_income_tax ? meal_vouchers : 0);
  const { basic_deduction: basic, extra_deduction: extra } = input.no_deduction
    ? { basic_deduction: 0, extra_deduction: 0 }
    : personalDeduction(income + (input.other_income ?? 0), input, rates);
  const personal_deduction = input.personal_deduction ?? basic + extra;
  const owed = (base: number, rate: number) => whole((base * rate) / 100);
  const cas_base = Math.max(0, Math.round(cents(total_gross)) - untaxed_minimum);
  const cass_salary = cas_base + sick_cass;
  const cass_base = cass_salary + (rates.meal_vouchers_cass ? Math.round(meal_vouchers) : 0);
  const cas_total = cas_base + sick_leave_amount - accident;
  const { cas_base: cas_before, cass_base: cass_before } = before;
  const cas_employee = owed(cas_before + cas_total, rates.cas_employee) - before.cas;
  const cass_employee = owed(cass_before + cass_base, rates.cass_employee) - before.cass;
  // Only what is withheld from taxed income lowers the tax.
  const cas_taxed = Math.min(cas_employee, owed(cas_base + sick_taxed - accident, rates.cas_employee));
  const cass_taxed = rates.meal_vouchers_income_tax ? cass_employee : Math.min(cass_employee, owed(cass_salary, rates.cass_employee));
  const taxed = cas_base + sick_taxed + (rates.meal_vouchers_income_tax ? Math.round(meal_vouchers) : 0);
  const taxable_income = Math.max(0, taxed - cas_taxed - cass_taxed - personal_deduction);
  const income_tax = owed(taxable_income, rates.income_tax);
  const net_salary =
    total_gross - cas_employee - cass_employee - income_tax + meal_vouchers + sick_leave_amount + untaxed_bonuses - deductions;
  // Whether the base is raised goes by the salary, without the indemnities, as ANAF's check does;
  // what was withheld from the indemnities still counts towards the difference.
  const earned = before.cas_base - before.sick + cas_base;
  const raised = (base: number, least: number) => (base > 0 && base < least ? least : 0);
  const difference = (base: number, rate: number, withheld: number) => Math.max(0, owed(base, rate) - withheld);
  const minimum_cas_base = raised(earned, minimum_cas);
  const minimum_cass_base = raised(sick_leave_amount > 0 || input.before ? earned : cass_base, minimum_cass);
  const cas_difference = minimum_cas_base ? difference(minimum_cas_base, rates.cas_employee, before.cas + cas_employee) : 0;
  const cass_difference = minimum_cass_base ? difference(minimum_cass_base, rates.cass_employee, before.cass + cass_employee) : 0;
  const cas_employer = (cas_total * cas_employer_rate) / 100;
  const cam = ((cas_base + accident_employer) * rates.cam_employer) / 100;
  return {
    gross_salary: gross,
    untaxed_minimum,
    cas_base,
    cass_base,
    cas_employee,
    cass_employee,
    minimum_cas_base,
    minimum_cass_base,
    cas_difference,
    cass_difference,
    basic_deduction: basic,
    extra_deduction: extra,
    personal_deduction,
    taxable_income,
    income_tax,
    net_salary: cents(net_salary),
    cas_employer: cents(cas_employer),
    cam: cents(cam),
    total_employer_cost: cents(total_gross + cas_employer + cam + cas_difference + cass_difference),
  };
}

/** Hours a day of a contract, as the declaration counts them: 8 is full time. */
const dayHours = (weekly: number) => (weekly >= 40 ? 8 : Math.min(7, Math.max(1, Math.round(weekly / 5))));

/** An employee's terms: the contract's, else those kept in their private details (`own`). */
function terms(emp: Row, own: Row = {}, c?: Row) {
  return {
    employee_id: emp.id as string,
    employee_name: `${emp.first_name} ${emp.last_name}`,
    /** The contract; without one, the employee's own id, so that a payslip is always for something. */
    contract_id: (c?.id ?? emp.id) as string,
    salary: n(c?.salary ?? own.salary),
    salary_period: (c?.salary_period as string) ?? 'month',
    weekly_hours: n(c?.weekly_hours ?? 40) || 40,
    national_id: own.national_id ?? '',
    hire_date: day(c?.start_date ?? emp.hire_date),
    end_date: day(c?.end_date ?? c?.ended_at ?? emp.end_date),
    contract_type: c?.contract_type ?? '',
    position_id: c?.position_id ?? emp.position_id ?? '',
    main_workplace: own.main_workplace !== false,
    dependents: n(own.dependents),
    school_children: n(own.school_children),
    birth_date: day(own.birth_date),
  };
}

/** Every contract between two days, with the days on which it is suspended: a person may have several. */
async function subjects(host: Host, from: string, to: string) {
  const contracts = await all(host, 'employment_contracts', { status: { in: ['active', 'suspended', 'ended'] } });
  const suspensions = await all(host, 'contract_suspensions', {});
  const own = new Map((await all(host, 'employee_private', {})).map((p) => [p.employee_id, p]));
  const out = [];
  for (const e of await all(host, 'employees', {})) {
    if (e.employment_type === 'contractor') continue;
    const mine = contracts.filter((c) => c.employee_id === e.id);
    const here = mine.filter((c) => day(c.start_date) <= to && (!day(c.end_date ?? c.ended_at) || day(c.end_date ?? c.ended_at) >= from));
    // Without any contract, the private details of an active employee are the terms.
    for (const c of mine.length > 0 ? here : e.status === 'active' ? [undefined] : []) {
      const t = terms(e, own.get(e.id), c);
      if ((t.end_date && t.end_date < from) || t.hire_date > to) continue;
      const off = suspensions.filter((s) => s.contract_id === c?.id).map((s) => [day(s.start_date), day(s.end_date) || to] as const);
      if (c?.status === 'suspended' && off.length === 0) off.push([from, to]);
      out.push({ ...t, off });
    }
  }
  return out.sort((a, b) => a.employee_name.localeCompare(b.employee_name));
}

async function termsOf(host: Host, employee_id: string) {
  const [own] = await all(host, 'employee_private', { employee_id });
  const [c] = await all(host, 'employment_contracts', { employee_id, status: 'active' });
  return terms(await load(host, 'employees', employee_id, 'employee'), own, c);
}

async function openPeriod(host: Host, id: string) {
  const p = await load(host, PER, id, 'period');
  if (p.status !== 'open' && p.status !== 'calculated') {
    throw new ActionRefusal(409, 'period_locked', 'This period is approved or closed.');
  }
  return p;
}

const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + n(r[k]), 0);

type Subject = Awaited<ReturnType<typeof subjects>>[number];

/** The working conditions as declaration 112 tells them apart: `particular`, or a code of its nomenclature 7. */
const conditionsOf = (v: unknown) => {
  const code = String(v ?? '');
  if (code === '' || code === 'normal') return { kind: 'normal', code: null } as const;
  if (code === 'particular') return { kind: 'particular', code: null } as const;
  return { kind: code === '11' || code === '19' ? 'particular' : 'special', code } as const;
};

/** Every contract's payslip for the period, from its terms and what was recorded for the person in it. */
async function payslips(host: Host, p: Row) {
  const period_id = p.id as string;
  const rates = await periodRates(host, p);
  const of = async (c: string) => all(host, c, { period_id });
  const [sick, vouchers, overtime, existing] = await Promise.all([of(SICK), of(VOUCHERS), of(OVERTIME), of(ENT)]);
  const people = new Map((await all(host, PEOPLE, {})).map((x) => [x.employee_id, x]));
  const offices = new Map((await all(host, 'payroll_offices', {})).map((x) => [x.id, x]));
  const [employer] = await all(host, EMPLOYER, {});
  const mine = (rows: Row[], id: string) => rows.filter((r) => r.employee_id === id);
  const month = workingDays(firstDay(p), lastDay(p));
  const slips: { employee_id: string; contract_id: string; entry?: Row; row: Row }[] = [];
  const skipped: { employee: string; reason: string }[] = [];
  const persons = new Map<string, Subject[]>();
  for (const s of await subjects(host, firstDay(p), lastDay(p))) {
    if (s.salary_period === 'month') persons.set(s.employee_id, [...(persons.get(s.employee_id) ?? []), s]);
    else skipped.push({ employee: s.employee_name, reason: `salary_period=${s.salary_period}` });
  }
  for (const [employee_id, contracts] of persons) {
    const leaves = mine(sick, employee_id);
    const ill = new Set(leaves.flatMap((l) => workingDays(day(l.from_date), day(l.to_date))));
    const timed = contracts.map((emp) => {
      const employed = month.filter((d) => d >= emp.hire_date && (!emp.end_date || d <= emp.end_date) && !ill.has(d));
      const worked = employed.filter((d) => !emp.off.some(([from, to]) => d >= from && d <= to));
      return { emp, employed, worked, full: dayHours(emp.weekly_hours) === 8 };
    });
    // The main contract comes first: the one with the most hours, then the most days, then the oldest, then the best paid.
    timed.sort(
      (a, b) =>
        b.emp.weekly_hours - a.emp.weekly_hours ||
        b.worked.length - a.worked.length ||
        a.emp.hire_date.localeCompare(b.emp.hire_date) ||
        b.emp.salary - a.emp.salary ||
        a.emp.contract_id.localeCompare(b.emp.contract_id),
    );
    const withDays = timed.filter((x) => x.worked.length > 0);
    const paid = withDays.length > 0 ? withDays : leaves.length > 0 ? timed.slice(0, 1) : [];
    const first = paid[0];
    if (!first) {
      skipped.push({ employee: contracts[0]!.employee_name, reason: 'no_days' });
      continue;
    }
    // One contract after the other is one workplace; one beside the other is a second one, without the deduction.
    const after = (x: Subject) => (x.end_date && x.end_date < first.emp.hire_date) || (first.emp.end_date && x.hire_date > first.emp.end_date);
    const atMain = (x: (typeof paid)[number]) => x.emp.main_workplace && (x === first || Boolean(after(x.emp)));
    const extra = people.get(employee_id);
    const exemption = (extra?.minimum_base_exemption as string | undefined) || null;
    const conditions = conditionsOf(extra?.working_conditions).kind;
    const cas_employer_rate = conditions === 'normal' ? rates.cas_employer : conditions === 'particular' ? rates.cas_particular : rates.cas_special;
    const accidents = leaves.filter((l) => CODES[l.code as string]?.accident);
    const indemnity = (rows: Row[]) => rows.reduce((t, l) => t + n(l.amount), 0);
    // The days of part-time contracts alone: on them contributions are owed at least on the minimum wage.
    const fullDays = new Set(paid.filter((x) => x.full).flatMap((x) => x.worked));
    const partDays = new Set(paid.filter((x) => !x.full).flatMap((x) => x.worked.filter((d) => !fullDays.has(d)))).size;
    const parts = [];
    for (const x of paid) {
      const entry = existing.find((e) => e.contract_id === x.emp.contract_id);
      const adjs = entry ? await all(host, 'payroll_adjustments', { entry_id: entry.id }) : [];
      const bonuses = (taxable: boolean) => adjs.filter((a) => a.type === 'bonus' && (a.taxable !== false) === taxable);
      // What is recorded for the person, not for a contract, is on the main one.
      const own = (rows: Row[]) => (x === first ? mine(rows, employee_id) : []);
      const ot = own(overtime);
      const figures = {
        sick_leave_days: sum(own(sick), 'days'),
        sick_leave_amount: indemnity(own(sick)),
        meal_vouchers_amount: cents(own(vouchers).reduce((s, v) => s + n(v.quantity) * n(v.face_value), 0)),
        overtime_amount: cents(sum(ot.filter((o) => !o.is_night_shift), 'amount')),
        night_shift_bonus: cents(sum(ot.filter((o) => o.is_night_shift), 'amount')),
        taxable_bonuses: cents(sum(bonuses(true), 'amount')),
        untaxed_bonuses: cents(sum(bonuses(false), 'amount')),
        deductions: cents(sum(adjs.filter((a) => a.type === 'deduction' || a.type === 'advance'), 'amount')),
      };
      // The salary is for the days worked, leave included; the days on sick leave are paid by the indemnity.
      const gross = cents((x.emp.salary * x.worked.length) / month.length);
      parts.push({ x, entry, figures, gross, earned: add(gross, figures.overtime_amount, figures.night_shift_bonus, figures.taxable_bonuses) });
    }
    const earned = add(...parts.map((q) => q.earned), indemnity(leaves));
    let before: Before | undefined;
    for (const [i, { x, entry, figures, gross }] of parts.entries()) {
      const { emp, worked } = x;
      const last = i === parts.length - 1;
      const main_workplace = atMain(x);
      // OUG 89/2025, art. III: a full-time contract at the minimum wage, up to a gross income, for the part of the month worked.
      const free = x.full && main_workplace && cents(emp.salary) === cents(rates.minimum_wage) && earned <= rates.untaxed_income_limit;
      const least = (days: number) => (!last || exemption || partDays === 0 ? 0 : Math.round(((rates.minimum_wage - rates.untaxed_amount) * days) / month.length));
      const calc = computeRO(
        {
          gross,
          ...figures,
          before,
          main_workplace,
          dependents: emp.dependents,
          school_children: emp.school_children,
          age: emp.birth_date ? yearsBetween(emp.birth_date, firstDay(p)) : null,
          no_deduction: i > 0,
          other_income: cents(parts.reduce((t, q) => t + (q.x !== x && atMain(q.x) ? q.earned : 0), 0)),
          meal_vouchers: figures.meal_vouchers_amount,
          sick_taxed: i > 0 ? 0 : indemnity(leaves.filter((l) => !CODES[l.code as string]?.untaxed)),
          sick_cass: i > 0 ? 0 : indemnity(leaves.filter((l) => CODES[l.code as string]?.cass)),
          accident: i > 0 ? 0 : indemnity(accidents),
          accident_employer: i > 0 ? 0 : sum(accidents, 'employer_amount'),
          cas_employer_rate,
          untaxed_minimum: free ? Math.round((rates.untaxed_amount * worked.length) / month.length) : 0,
          // Art. 146 (5^6) and 168 (6^1) of the Fiscal Code: CAS on the days worked and those on sick leave, CASS on those worked.
          minimum_cas: least(add(partDays, fullDays.size > 0 ? 0 : sum(leaves, 'days'))),
          minimum_cass: least(partDays),
        },
        rates,
      );
      const so = before ?? { cas_base: 0, cas: 0, cass_base: 0, cass: 0, sick: 0 };
      const sick = figures.sick_leave_amount - (i > 0 ? 0 : indemnity(accidents));
      const plus = (a: number, b: number) => a + b;
      before = {
        cas_base: plus(so.cas_base, plus(calc.cas_base, sick)),
        cas: plus(so.cas, calc.cas_employee),
        cass_base: plus(so.cass_base, calc.cass_base),
        cass: plus(so.cass, calc.cass_employee),
        sick: plus(so.sick, sick),
      };
      // The rates and the terms this payslip was computed with: a closed period keeps its own when they change.
      const row = {
        ...figures,
        ...calc,
        employee_name: emp.employee_name,
        base_salary: cents(emp.salary),
        day_hours: dayHours(emp.weekly_hours),
        month_days: month.length,
        worked_days: worked.length,
        suspended_days: x.employed.length - worked.length,
        hired_on: emp.hire_date || firstDay(p),
        left_on: emp.end_date && emp.end_date <= lastDay(p) ? emp.end_date : null,
        main_workplace,
        pensioner: extra?.pensioner === true,
        minimum_base_exemption: exemption,
        working_conditions: (extra?.working_conditions as string | undefined) || 'normal',
        office_tax_id: (offices.get(extra?.office_id)?.tax_id as string | undefined) ?? null,
        health_house: (extra?.health_house as string | undefined) || (employer?.health_house as string | undefined) || null,
        dependents: emp.dependents,
        child_deduction: i > 0 ? 0 : Math.min(calc.extra_deduction, emp.school_children * rates.deduction_child_amount),
        cas_employee_rate: rates.cas_employee,
        cass_employee_rate: rates.cass_employee,
        income_tax_rate: rates.income_tax,
        cas_employer_rate,
        cam_rate: rates.cam_employer,
        meal_vouchers_cass: rates.meal_vouchers_cass,
        meal_vouchers_income_tax: rates.meal_vouchers_income_tax,
      };
      slips.push({ employee_id, contract_id: emp.contract_id, entry, row });
    }
  }
  const kept = new Set(slips.map((s) => s.entry?.id));
  skipped.sort((a, b) => a.employee.localeCompare(b.employee));
  return { slips, skipped, gone: existing.filter((e) => !kept.has(e.id)) };
}

/**
 * Write every contract's payslip for the period. Running it again recomputes the
 * drafts, so what was recorded afterwards counts; the draft of somebody who has
 * no day in the month any more is taken out. Monthly salaries only; the rest are
 * reported as skipped.
 */
const generatePayroll: ExtensionAction = async (input, host) => {
  const { period_id } = input as { period_id: string };
  const p = await openPeriod(host, period_id);
  const { slips, skipped, gone } = await payslips(host, p);
  for (const e of gone) await host.collections.delete(ENT, e.id as string);
  for (const { employee_id, contract_id, entry, row } of slips) {
    if (entry) await host.collections.update(ENT, entry.id as string, row, { expect: { status: ['draft'] } });
    else await host.collections.insert(ENT, { ...row, period_id, employee_id, contract_id });
  }
  await host.collections.update(PER, period_id, { status: 'calculated' }, { expect: { status: [p.status as string] } });
  return { generated: slips.length, skipped };
};

/** Whether the payslip still says what would be computed now. */
const isCurrent = (entry: Row | undefined, row: Row) =>
  entry !== undefined &&
  Object.entries(row).every(([k, v]) => {
    if (typeof v === 'number') return cents(n(entry[k])) === cents(v);
    // A date comes back from the data API as a timestamp.
    return (k.endsWith('_on') && entry[k] ? day(entry[k]) : (entry[k] ?? null)) === v;
  });

/**
 * Move a period one step and its entries with it: approving a calculated
 * period approves its draft entries; paying an approved one stamps them paid.
 */
async function advance(host: Host, id: string, from: string, to: string, stamp: string, entries: [string, Row]) {
  const p = await load(host, PER, id, 'period');
  if (p.status !== from) throw new ActionRefusal(409, 'period_not_ready', `Only a ${from} period can become ${to}.`);
  for (const e of await all(host, ENT, { period_id: id, status: entries[0] })) {
    await host.collections.update(ENT, e.id as string, entries[1]);
  }
  return host.collections.update(PER, id, { status: to, [stamp]: new Date().toISOString() }, { expect: { status: [from] } });
}

/** Refused while a payslip is out of date: sick leave recorded after the calculation would be left unpaid. */
const approvePeriod: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const p = await load(host, PER, id, 'period');
  if (p.status === 'calculated') {
    const { slips, gone } = await payslips(host, p);
    const old = [...slips.filter(({ entry, row }) => !isCurrent(entry, row)).map(({ row }) => row), ...gone];
    if (old.length > 0) {
      const names = old.map((row) => row.employee_name).join(', ');
      throw new ActionRefusal(409, 'payslips_out_of_date', `Something changed since the payslips were computed (${names}). Generate them again, then approve.`);
    }
  }
  return advance(host, id, 'calculated', 'approved', 'approved_at', ['draft', { status: 'approved' }]);
};

const payPeriod: ExtensionAction = async (input, host) =>
  advance(host, (input as { id: string }).id, 'approved', 'closed', 'paid_at', [
    'approved',
    { paid_at: new Date().toISOString() },
  ]);

const certificate = (r: Row): Certificate => ({
  from: day(r.from_date),
  to: day(r.to_date),
  issued: day(r.issued_on),
  code: r.code as string,
  place: r.place as string,
  national_programme: r.national_programme === true,
  emergency: Boolean(r.emergency_code),
  percent: r.own_percent == null ? null : n(r.own_percent),
  daily: n(r.daily_income),
});

/** The certificates of one illness: the first one and those that continue it, in order. */
async function illness(host: Host, c: Row): Promise<Row[]> {
  const first = c.initial_number ? [c.initial_series, c.initial_number] : [c.series, c.number];
  const all_ = await all(host, SICK, { employee_id: c.employee_id });
  return all_
    .filter((r) => (r.series === first[0] && r.number === first[1]) || (r.initial_series === first[0] && r.initial_number === first[1]))
    .sort((a, b) => day(a.from_date).localeCompare(day(b.from_date)));
}

/**
 * Work out what the illness's certificates in this period pay. Its length sets
 * the percentage of code 01 for all of it, so a longer illness raises earlier
 * certificates too: those of this period are written again, and the difference
 * for those of an earlier one goes on the first certificate here (from July
 * 2026 the earlier month is not declared again).
 */
async function price(host: Host, period_id: string, rows: Row[]) {
  if (rows.length === 0) return;
  const start = day(rows[0]!.initial_from) || day(rows[0]!.from_date);
  const here = rows.filter((r) => r.period_id === period_id);
  const last = here.at(-1);
  if (!last) return;
  const end = day(last.to_date);
  const earlier = rows.filter((r) => r.period_id !== period_id && day(r.from_date) < day(last.from_date));
  const owed = { employer: 0, fund: 0 };
  for (const r of earlier) {
    if (r.code !== '01') continue;
    const now = pays(certificate(r), start, end);
    owed.employer = add(owed.employer, now.employer_amount, -n(r.employer_amount), -n(r.previous_employer));
    owed.fund = add(owed.fund, now.fund_amount, -n(r.fund_amount), -n(r.previous_fund));
  }
  for (const [i, r] of here.entries()) {
    const now = pays(certificate(r), start, end);
    const previous = i === 0 && r.code === '01' ? owed : { employer: 0, fund: 0 };
    await host.collections.update(SICK, r.id as string, {
      ...now,
      days: add(now.employer_days, now.fund_days),
      previous_employer: previous.employer,
      previous_fund: previous.fund,
      amount: add(now.employer_amount, now.fund_amount, previous.employer, previous.fund),
    });
  }
}

/** The six months before the period, from its payslips: the income, up to `limit` a month, and the days. */
async function lastSixMonths(host: Host, p: Row, employee_id: string, limit: number) {
  const index = (x: Row) => n(x.year) * 12 + n(x.month);
  const before = (await all(host, PER, {})).filter((x) => index(x) < index(p) && index(x) >= index(p) - 6);
  const ids = new Set(before.map((x) => x.id));
  const entries = (await all(host, ENT, { employee_id })).filter((e) => ids.has(e.period_id));
  const months = [...ids].map((id) => entries.filter((e) => e.period_id === id)).filter((of) => of.length > 0);
  if (months.length !== 6) return null;
  const monthly = (e: Row) => n(e.gross_salary) + n(e.overtime_amount) + n(e.night_shift_bonus) + n(e.taxable_bonuses) + n(e.sick_leave_amount);
  return {
    income: Math.round(months.reduce((t, of) => t + Math.min(of.reduce((m, e) => m + monthly(e), 0), limit), 0)),
    // Contracts side by side share their days.
    income_days: months.reduce((t, of) => t + Math.min(sum(of, 'worked_days') + sum(of, 'sick_leave_days'), n(of[0]!.month_days) || Infinity), 0),
  };
}

/**
 * A medical certificate, as it is written. Its days and amounts are worked out
 * from its dates, its code and the income of the last six months, which come
 * from the payslips here, from the certificate it continues, or by hand.
 */
const recordSickLeave: ExtensionAction = async (input, host) => {
  const d = input as Row & { period_id: string; employee_id: string; from_date: string; to_date: string; series: string; number: string };
  const p = await openPeriod(host, d.period_id);
  if (d.from_date > d.to_date || d.from_date < firstDay(p) || d.to_date > lastDay(p)) {
    throw new ActionRefusal(400, 'dates_outside_period', 'A certificate begins and ends in the month it is declared in.');
  }
  if (['09', '91', '92', '17'].includes(d.code as string) && !d.patient_id) {
    throw new ActionRefusal(400, 'patient_required', 'This code needs the personal number of the child or patient cared for.');
  }
  const accident = CODES[d.code as string]?.accident === true;
  if ((!accident && (d.code === '06') !== Boolean(d.emergency_code)) || ['05', '51'].includes(d.code as string) !== Boolean(d.contagious_code)) {
    throw new ActionRefusal(400, 'illness_code', 'Code 06 needs the emergency code (02 to 04 may have it), 05 and 51 the code of the infectious disease, the others neither.');
  }
  // Group A has 36 diseases; those with isolation are 25.
  if (n(d.contagious_code) > (d.code === '51' ? 25 : 36)) throw new ActionRefusal(400, 'illness_code', 'The list of these infectious diseases has no such code.');
  const known = await all(host, SICK, { employee_id: d.employee_id });
  if (known.some((r) => r.series === d.series && r.number === d.number)) throw new ActionRefusal(409, 'already_recorded', 'This certificate is recorded already.');
  if (known.some((r) => day(r.from_date) <= d.to_date && day(r.to_date) >= d.from_date)) {
    throw new ActionRefusal(409, 'certificate_overlaps', 'Another certificate covers some of these days.');
  }
  const first = d.initial_number ? known.find((r) => r.series === d.initial_series && r.number === d.initial_number) : undefined;
  const initial_from = first ? day(first.initial_from) || day(first.from_date) : d.initial_from;
  if (d.initial_number && (!initial_from || !d.initial_series)) {
    throw new ActionRefusal(400, 'initial_from_required', 'Give the series and the first day of the certificate this one continues: it is not recorded here.');
  }
  const { income, income_days, percent, ...given } = d as Row;
  const rates = await periodRates(host, p);
  // A work accident goes by the whole income (Law 346/2002), an illness by up to 12 minimum wages a month.
  const limit = accident ? Infinity : 12 * rates.minimum_wage;
  const base =
    income !== undefined && income_days !== undefined
      ? { income: Math.min(n(income), 6 * limit), income_days: n(income_days) }
      : first
        ? { income: n(first.income), income_days: n(first.income_days) }
        : await lastSixMonths(host, p, d.employee_id, limit);
  if (!base) {
    throw new ActionRefusal(409, 'income_required', 'The last six months are not all in Payroll: give the income and the days of those months.');
  }
  const { employee_name } = await termsOf(host, d.employee_id);
  const row = (await host.collections.insert(SICK, {
    ...given,
    ...base,
    initial_from: d.initial_number ? initial_from : null,
    own_percent: percent ?? null,
    employee_name,
    daily_income: base.income_days > 0 ? cents(base.income / base.income_days) : 0,
  })) as Row;
  await price(host, d.period_id, await illness(host, row));
  return load(host, SICK, row.id as string, 'certificate');
};

/** Take out a certificate; the others of the illness are worked out again. */
const removeSickLeave: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const row = await load(host, SICK, id, 'certificate');
  await openPeriod(host, row.period_id as string);
  await host.collections.delete(SICK, id);
  await price(host, row.period_id as string, await illness(host, row));
  return { removed: id };
};

/** Overtime at the hourly gross (weekly hours × 52 / 12 a month) times the multiplier. */
const recordOvertime: ExtensionAction = async (input, host) => {
  const d = input as Row & { period_id: string; employee_id: string; hours: number; rate_multiplier?: number };
  await openPeriod(host, d.period_id);
  const t = await termsOf(host, d.employee_id);
  const mult = d.rate_multiplier ?? 1.75;
  const hourly = t.salary / ((t.weekly_hours * 52) / 12);
  return host.collections.insert(OVERTIME, { ...d, employee_name: t.employee_name, rate_multiplier: mult, amount: cents(hourly * d.hours * mult) });
};

/** The month's meal vouchers of an employee, at the rates' `meal_voucher_value`; said again, it replaces what was recorded. */
const recordMealVouchers: ExtensionAction = async (input, host) => {
  const d = input as Row & { period_id: string; employee_id: string; quantity: number; face_value?: number };
  const rates = await periodRates(host, await openPeriod(host, d.period_id));
  const { employee_name } = await termsOf(host, d.employee_id);
  const row = { ...d, employee_name, face_value: d.face_value ?? rates.meal_voucher_value };
  const [had] = await all(host, VOUCHERS, { period_id: d.period_id, employee_id: d.employee_id });
  return had ? host.collections.update(VOUCHERS, had.id as string, row) : host.collections.insert(VOUCHERS, row);
};

/** A bonus, a deduction or an advance on one payslip; it counts once the payslips are generated again. */
const recordAdjustment: ExtensionAction = async (input, host) => {
  const { tax_free, ...d } = input as Row & { entry_id: string; tax_free?: boolean };
  const entry = await load(host, ENT, d.entry_id, 'payslip');
  await openPeriod(host, entry.period_id as string);
  return host.collections.insert('payroll_adjustments', {
    ...d,
    taxable: !tax_free,
    period_id: entry.period_id,
    employee_name: entry.employee_name,
  });
};

/** Take out a row recorded for a period, while the period is still worked on. */
const remove =
  (collection: string): ExtensionAction =>
  async (input, host) => {
    const { id } = input as { id: string };
    const row = await load(host, collection, id, 'row');
    await openPeriod(host, row.period_id as string);
    await host.collections.delete(collection, id);
    return { removed: id };
  };

const text = (v: unknown) => String(v ?? '').trim();

/** A certificate as declaration 112 has it. */
const leaveOf = (l: Row): Leave => ({
  series: text(l.series),
  number: text(l.number),
  initial_series: text(l.initial_series) || null,
  initial_number: text(l.initial_number) || null,
  initial_from: day(l.initial_from) || null,
  issued_on: day(l.issued_on),
  from_date: day(l.from_date),
  to_date: day(l.to_date),
  code: text(l.code),
  place: text(l.place),
  emergency_code: text(l.emergency_code) || null,
  contagious_code: text(l.contagious_code) || null,
  patient_id: text(l.patient_id) || null,
  diagnosis: l.code === '15' ? 'RM' : text(l.diagnosis),
  national_programme: l.national_programme === true,
  cut: l.cut === true,
  percent: n(l.percent),
  income: n(l.income),
  income_days: n(l.income_days),
  daily: n(l.daily_income),
  employer_days: n(l.employer_days),
  employer_paid_days: n(l.employer_paid_days),
  fund_days: n(l.fund_days),
  fund_paid_days: n(l.fund_paid_days),
  employer_amount: n(l.employer_amount),
  fund_amount: n(l.fund_amount),
  previous_employer: n(l.previous_employer),
  previous_fund: n(l.previous_fund),
});

/** The month's declaration 112, as the XML that ANAF takes, for a person to file. It is kept in `payroll_exports` as it was handed out. */
const downloadD112: ExtensionAction = async (input, host) => {
  const { period_id, rectifies } = input as { period_id: string; rectifies?: boolean };
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const p = await load(host, PER, period_id, 'period');
  if (p.status !== 'approved' && p.status !== 'closed') throw new ActionRefusal(409, 'period_not_ready', 'Approve the period first: the declaration is made of what was approved.');
  if (firstDay(p) < '2026-07-01') throw new ActionRefusal(409, 'form_too_old', 'The form is the one in use from July 2026.');
  const [e] = await all(host, EMPLOYER, {});
  const tax_id = text(e?.tax_id).replace(/^RO/i, '').replace(/\s/g, '');
  const missing = ['name', 'address', 'caen', 'health_house', 'last_name', 'first_name', 'role'].filter((k) => !text(e?.[k]));
  if (!/^[1-9]\d{1,12}$/.test(tax_id)) missing.unshift('tax_id');
  if (missing.length > 0) throw new ActionRefusal(409, 'employer_details_missing', `Fill in the employer's details for declaration 112: ${missing.join(', ')}.`);

  const entries = (await all(host, ENT, { period_id })).sort((a, b) => text(a.employee_name).localeCompare(text(b.employee_name)));
  if (entries.length === 0) throw new ActionRefusal(409, 'no_payslips', 'This period has no payslips.');
  const own = new Map((await all(host, 'employee_private', {})).map((r) => [r.employee_id, r]));
  const people = new Map((await all(host, 'employees', {})).map((r) => [r.id, r]));
  const sick = await all(host, SICK, { period_id });
  const refuse = (code: string, why: string, rows: Row[]) => {
    if (rows.length > 0) throw new ActionRefusal(409, code, `${why}: ${rows.map((r) => r.employee_name).join(', ')}.`);
  };
  refuse('national_id_missing', 'The personal number (CNP) is missing or wrong', entries.filter((r) => !validCnp(text(own.get(r.employee_id)?.national_id))));
  refuse(
    'rates_not_declarable',
    "Declaration 112 is made at 25% CAS, 10% CASS, 10% tax and 2.25% CAM, and 4% or 8% of the employer's for particular or special conditions; these payslips have other rates",
    entries.filter((r) => n(r.cas_employee_rate) !== 25 || n(r.cass_employee_rate) !== 10 || n(r.income_tax_rate) !== 10 || n(r.cam_rate) !== 2.25 || n(r.cas_employer_rate) !== { normal: 0, particular: 4, special: 8 }[conditionsOf(r.working_conditions).kind]),
  );
  // Certificates are the person's: they are on the one payslip that has their days.
  const bearer = new Map<unknown, Row>();
  for (const r of entries) if (n(r.sick_leave_days) > n(bearer.get(r.employee_id)?.sick_leave_days ?? -1)) bearer.set(r.employee_id, r);
  const slips = entries.map((r): Slip => {
    const who = people.get(r.employee_id);
    const child = n(r.child_deduction);
    const papers = bearer.get(r.employee_id) === r ? sick.filter((l) => l.employee_id === r.employee_id).map(leaveOf) : [];
    return {
      national_id: text(own.get(r.employee_id)?.national_id),
      last_name: text(who?.last_name),
      first_name: text(who?.first_name),
      hired_on: day(r.hired_on),
      left_on: day(r.left_on) || null,
      health_house: text(r.health_house) || text(e?.health_house),
      main_workplace: r.main_workplace !== false,
      pensioner: r.pensioner === true,
      exemption: text(r.minimum_base_exemption) || null,
      below_minimum: n(r.minimum_cas_base) > 0 || n(r.minimum_cass_base) > 0,
      base_salary: n(r.base_salary),
      day_hours: n(r.day_hours),
      worked_days: n(r.worked_days),
      suspended_days: n(r.suspended_days),
      month_days: n(r.month_days),
      conditions: conditionsOf(r.working_conditions),
      office: text(r.office_tax_id).replace(/\D/g, '') || null,
      gross: n(r.gross_salary) + n(r.overtime_amount) + n(r.night_shift_bonus) + n(r.taxable_bonuses),
      bonuses: n(r.night_shift_bonus) + n(r.taxable_bonuses),
      vouchers: n(r.meal_vouchers_amount),
      untaxed_bonuses: n(r.untaxed_bonuses),
      untaxed_minimum: n(r.untaxed_minimum),
      cas_base: n(r.cas_base),
      cass_base: n(r.cass_base),
      cas: n(r.cas_employee),
      cass: n(r.cass_employee),
      minimum_cas_base: n(r.minimum_cas_base),
      minimum_cass_base: n(r.minimum_cass_base),
      cas_difference: n(r.cas_difference),
      cass_difference: n(r.cass_difference),
      dependents: n(r.dependents),
      basic_deduction: n(r.basic_deduction),
      young_deduction: n(r.extra_deduction) - child,
      child_deduction: child,
      taxable_income: n(r.taxable_income),
      income_tax: n(r.income_tax),
      net: n(r.net_salary),
      sick: papers.filter((l) => !CODES[l.code]?.accident),
      accidents: papers.filter((l) => CODES[l.code]?.accident),
    };
  });
  const employer = { ...Object.fromEntries(Object.entries(e!).map(([k, v]) => [k, text(v)])), tax_id } as unknown as Employer;
  const file_content = d112Xml(employer, { year: n(p.year), month: n(p.month) }, slips, rectifies === true);
  await host.collections.insert('payroll_exports', { period_id, type: 'd112', file_content });
  const stored = await host.files.put(new TextEncoder().encode(file_content), { contentType: 'application/xml' });
  return { file: stored.id };
};

/** The check digit of a personal number, a foreigner's (first digit 7 to 9) included. */
function validCnp(cnp: string): boolean {
  if (!/^[1-9]\d{12}$/.test(cnp)) return false;
  const control = [...'279146358279'].reduce((t, w, i) => t + Number(w) * Number(cnp[i]), 0) % 11;
  return (control === 10 ? 1 : control) === Number(cnp[12]);
}

// A cell a spreadsheet would run as a formula is prefixed so it stays text; as the engine's `csvCell`.
const csv = (v: unknown) => {
  const raw = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** The paid employees' contract register as CSV, stored in `payroll_exports`. */
const exportRevisal: ExtensionAction = async (_input, host) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = (await subjects(host, today, today)).map((e) => {
    const cut = e.employee_name.lastIndexOf(' ');
    const first = cut === -1 ? e.employee_name : e.employee_name.slice(0, cut);
    const last = cut === -1 ? '' : e.employee_name.slice(cut + 1);
    return [e.national_id, last, first, day(e.hire_date), e.position_id, e.salary, e.contract_type, day(e.end_date)].map(csv).join(',');
  });
  const file_content = ['CNP,Nume,Prenume,DataAngajare,FunctieId,Salariu,ContractTip,DataSfarsit', ...rows].join('\n');
  return host.collections.insert('payroll_exports', { type: 'revisal', file_content });
};

/** A full month's payslip for a figure, at the rates in force on `date` (today when left out); nothing is written. */
const simulate: ExtensionAction = async (input, host) => {
  const { date, ...d } = input as CalcInput & { gross_salary: number; date?: string };
  const rates = await ratesOn(host, date ?? new Date().toISOString().slice(0, 10));
  const gross = d.gross_salary;
  const earned = gross + (d.overtime_amount ?? 0) + (d.night_shift_bonus ?? 0) + (d.taxable_bonuses ?? 0);
  const untaxed_minimum = cents(gross) === cents(rates.minimum_wage) && earned <= rates.untaxed_income_limit ? rates.untaxed_amount : 0;
  return { ...computeRO({ ...d, gross, untaxed_minimum }, rates), rates };
};

export const payrollActions = {
  generatePayroll,
  approvePeriod,
  payPeriod,
  recordSickLeave,
  recordOvertime,
  recordMealVouchers,
  recordAdjustment,
  removeAdjustment: remove('payroll_adjustments'),
  removeSickLeave,
  removeOvertime: remove(OVERTIME),
  removeMealVouchers: remove(VOUCHERS),
  downloadD112,
  exportRevisal,
  simulate,
};
