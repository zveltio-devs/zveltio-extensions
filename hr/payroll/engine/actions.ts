import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';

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
const PAGE = 500;

/** The figures of a `payroll_rates` row: rates and percentages in percent, amounts in lei. */
const FIGURES = [
  'minimum_wage',
  'cas_employee',
  'cass_employee',
  'income_tax',
  'cas_employer',
  'cam_employer',
  'sick_leave_rate',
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

/** The average working days in a month, which turn a monthly salary into a daily one. */
const WORKING_DAYS = 21.75;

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

const firstDay = (p: Row) => `${p.year}-${String(p.month).padStart(2, '0')}-01`;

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

interface CalcInput extends Person {
  gross: number;
  /** Instead of the one the law's scale gives. */
  personal_deduction?: number;
  sick_leave_amount?: number;
  meal_vouchers?: number;
  overtime_amount?: number;
  night_shift_bonus?: number;
  taxable_bonuses?: number;
  /** Paid as they are: no contributions, no tax. */
  untaxed_bonuses?: number;
  deductions?: number;
}

/** One month's Romanian payslip from the gross and its additions. */
export function computeRO(input: CalcInput, rates: Rates) {
  const {
    gross,
    sick_leave_amount = 0,
    meal_vouchers = 0,
    overtime_amount = 0,
    night_shift_bonus = 0,
    taxable_bonuses = 0,
    untaxed_bonuses = 0,
    deductions = 0,
  } = input;
  const total_gross = gross + overtime_amount + night_shift_bonus + taxable_bonuses;
  // Vouchers are income of the month where they are taxed as such.
  const income = total_gross + (rates.meal_vouchers_income_tax ? meal_vouchers : 0);
  const { basic_deduction: basic, extra_deduction: extra } = personalDeduction(income, input, rates);
  const personal_deduction = input.personal_deduction ?? basic + extra;
  const pct = (base: number, rate: number) => (base * rate) / 100;
  const cas_employee = pct(total_gross, rates.cas_employee);
  const cass_salary = pct(total_gross, rates.cass_employee);
  const cass_vouchers = rates.meal_vouchers_cass ? pct(meal_vouchers, rates.cass_employee) : 0;
  const cass_employee = cass_salary + cass_vouchers;
  const taxed_vouchers = rates.meal_vouchers_income_tax ? meal_vouchers - cass_vouchers : 0;
  const taxable_income = Math.max(0, total_gross - cas_employee - cass_salary + taxed_vouchers - personal_deduction);
  const income_tax = pct(taxable_income, rates.income_tax);
  const net_salary =
    total_gross - cas_employee - cass_employee - income_tax + meal_vouchers + sick_leave_amount + untaxed_bonuses - deductions;
  const cas_employer = pct(total_gross, rates.cas_employer);
  const cam = pct(total_gross, rates.cam_employer);
  return {
    gross_salary: gross,
    cas_employee: cents(cas_employee),
    cass_employee: cents(cass_employee),
    basic_deduction: basic,
    extra_deduction: extra,
    personal_deduction,
    taxable_income: cents(taxable_income),
    income_tax: cents(income_tax),
    net_salary: cents(net_salary),
    cas_employer: cents(cas_employer),
    cam: cents(cam),
    total_employer_cost: cents(total_gross + cas_employer + cam),
  };
}

/** An employee's terms: the active contract's, else those kept in their private details (`own`). */
async function terms(host: Host, emp: Row, own: Row = {}) {
  const [c] = await all(host, 'employment_contracts', { employee_id: emp.id, status: 'active' });
  return {
    employee_id: emp.id as string,
    employee_name: `${emp.first_name} ${emp.last_name}`,
    salary: n(c?.salary ?? own.salary),
    salary_period: (c?.salary_period as string) ?? 'month',
    weekly_hours: n(c?.weekly_hours ?? 40) || 40,
    national_id: own.national_id ?? '',
    hire_date: c?.start_date ?? emp.hire_date ?? '',
    end_date: c?.end_date ?? emp.end_date ?? '',
    contract_type: c?.contract_type ?? '',
    position_id: c?.position_id ?? emp.position_id ?? '',
    main_workplace: own.main_workplace !== false,
    dependents: n(own.dependents),
    school_children: n(own.school_children),
    birth_date: day(own.birth_date),
  };
}

/** Who is paid: active, not a contractor, no suspended contract. */
async function subjects(host: Host) {
  const suspended = new Set((await all(host, 'employment_contracts', { status: 'suspended' })).map((c) => c.employee_id));
  const own = new Map((await all(host, 'employee_private', {})).map((p) => [p.employee_id, p]));
  const out = [];
  for (const e of await all(host, 'employees', { status: 'active' })) {
    if (e.employment_type === 'contractor' || suspended.has(e.id)) continue;
    out.push(await terms(host, e, own.get(e.id)));
  }
  return out.sort((a, b) => a.employee_name.localeCompare(b.employee_name));
}

async function termsOf(host: Host, employee_id: string) {
  const [own] = await all(host, 'employee_private', { employee_id });
  return terms(host, await load(host, 'employees', employee_id, 'employee'), own);
}

async function openPeriod(host: Host, id: string) {
  const p = await load(host, PER, id, 'period');
  if (p.status !== 'open' && p.status !== 'calculated') {
    throw new ActionRefusal(409, 'period_locked', 'This period is approved or closed.');
  }
  return p;
}

const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + n(r[k]), 0);

/** Every subject's payslip for the period, from their terms and what was recorded for them in it. */
async function payslips(host: Host, p: Row) {
  const period_id = p.id as string;
  const rates = await periodRates(host, p);
  const of = async (c: string) => all(host, c, { period_id });
  const [sick, vouchers, overtime, existing] = await Promise.all([
    of(SICK),
    of(VOUCHERS),
    of(OVERTIME),
    of(ENT),
  ]);
  const mine = (rows: Row[], id: string) => rows.filter((r) => r.employee_id === id);
  const slips: { employee_id: string; entry?: Row; row: Row }[] = [];
  const skipped: { employee: string; reason: string }[] = [];
  for (const emp of await subjects(host)) {
    if (emp.salary_period !== 'month') {
      skipped.push({ employee: emp.employee_name, reason: `salary_period=${emp.salary_period}` });
      continue;
    }
    const entry = existing.find((e) => e.employee_id === emp.employee_id);
    const adjs = entry ? await all(host, 'payroll_adjustments', { entry_id: entry.id }) : [];
    const bonuses = (taxable: boolean) => adjs.filter((a) => a.type === 'bonus' && (a.taxable !== false) === taxable);
    const ot = mine(overtime, emp.employee_id);
    const figures = {
      sick_leave_days: sum(mine(sick, emp.employee_id), 'days'),
      sick_leave_amount: cents(sum(mine(sick, emp.employee_id), 'amount')),
      meal_vouchers_amount: cents(mine(vouchers, emp.employee_id).reduce((s, v) => s + n(v.quantity) * n(v.face_value), 0)),
      overtime_amount: cents(sum(ot.filter((o) => !o.is_night_shift), 'amount')),
      night_shift_bonus: cents(sum(ot.filter((o) => o.is_night_shift), 'amount')),
      taxable_bonuses: cents(sum(bonuses(true), 'amount')),
      untaxed_bonuses: cents(sum(bonuses(false), 'amount')),
      deductions: cents(sum(adjs.filter((a) => a.type === 'deduction' || a.type === 'advance'), 'amount')),
    };
    // The days on sick leave are paid by the indemnity, not by the salary as well.
    const gross = cents(Math.max(0, emp.salary - (emp.salary / WORKING_DAYS) * figures.sick_leave_days));
    const person = {
      main_workplace: emp.main_workplace,
      dependents: emp.dependents,
      school_children: emp.school_children,
      age: emp.birth_date ? yearsBetween(emp.birth_date, firstDay(p)) : null,
    };
    const calc = computeRO({ gross, ...figures, ...person, meal_vouchers: figures.meal_vouchers_amount }, rates);
    // The rates this payslip was computed with: a closed period keeps its own figures when the rates change.
    const row = {
      ...figures,
      ...calc,
      employee_name: emp.employee_name,
      dependents: emp.dependents,
      cas_employee_rate: rates.cas_employee,
      cass_employee_rate: rates.cass_employee,
      income_tax_rate: rates.income_tax,
      cas_employer_rate: rates.cas_employer,
      cam_rate: rates.cam_employer,
      meal_vouchers_cass: rates.meal_vouchers_cass,
      meal_vouchers_income_tax: rates.meal_vouchers_income_tax,
    };
    slips.push({ employee_id: emp.employee_id, entry, row });
  }
  return { slips, skipped };
}

/**
 * Write every subject's payslip for the period. Running it again recomputes the
 * drafts, so what was recorded afterwards counts. Monthly salaries only; the
 * rest are reported as skipped.
 */
const generatePayroll: ExtensionAction = async (input, host) => {
  const { period_id } = input as { period_id: string };
  const p = await openPeriod(host, period_id);
  const { slips, skipped } = await payslips(host, p);
  for (const { employee_id, entry, row } of slips) {
    if (entry) await host.collections.update(ENT, entry.id as string, row, { expect: { status: ['draft'] } });
    else await host.collections.insert(ENT, { ...row, period_id, employee_id });
  }
  await host.collections.update(PER, period_id, { status: 'calculated' }, { expect: { status: [p.status as string] } });
  return { generated: slips.length, skipped };
};

/** Whether the payslip still says what would be computed now. */
const isCurrent = (entry: Row | undefined, row: Row) =>
  entry !== undefined && Object.entries(row).every(([k, v]) => (typeof v === 'number' ? cents(n(entry[k])) === cents(v) : entry[k] === v));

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
    const old = (await payslips(host, p)).slips.filter(({ entry, row }) => !isCurrent(entry, row));
    if (old.length > 0) {
      const names = old.map(({ row }) => row.employee_name).join(', ');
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

/** Sick leave at the period's `sick_leave_rate` of the average daily gross; `days` are working days. */
const recordSickLeave: ExtensionAction = async (input, host) => {
  const d = input as Row & { period_id: string; employee_id: string; days: number };
  const rates = await periodRates(host, await openPeriod(host, d.period_id));
  const t = await termsOf(host, d.employee_id);
  return host.collections.insert(SICK, { ...d, employee_name: t.employee_name, amount: cents(((t.salary / WORKING_DAYS) * d.days * rates.sick_leave_rate) / 100) });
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

const xml = (v: unknown) =>
  String(v ?? '').replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The period's D112 declaration, stored in `payroll_exports`. */
const exportD112: ExtensionAction = async (input, host) => {
  const { period_id } = input as { period_id: string };
  const p = await load(host, PER, period_id, 'period');
  const own = new Map((await all(host, 'employee_private', {})).map((r) => [r.employee_id, r]));
  const lines = [];
  for (const e of await all(host, ENT, { period_id })) {
    const gross = n(e.gross_salary) + n(e.overtime_amount) + n(e.night_shift_bonus) + n(e.taxable_bonuses);
    lines.push(`
    <Declarant>
      <CIF>${xml(own.get(e.employee_id)?.national_id)}</CIF>
      <Nume>${xml(e.employee_name)}</Nume>
      <VenBrut>${gross.toFixed(2)}</VenBrut>
      <CASAngajat>${n(e.cas_employee).toFixed(2)}</CASAngajat>
      <CASSAngajat>${n(e.cass_employee).toFixed(2)}</CASSAngajat>
      <ImpozitVenit>${n(e.income_tax).toFixed(2)}</ImpozitVenit>
      <CASAngajator>${n(e.cas_employer).toFixed(2)}</CASAngajator>
      <CAM>${n(e.cam).toFixed(2)}</CAM>
      <NetPlata>${n(e.net_salary).toFixed(2)}</NetPlata>
    </Declarant>`);
  }
  const file_content = `<?xml version="1.0" encoding="UTF-8"?>
<D112 xmlns="mfp:anaf:dgti:d112:declaratie:v3">
  <Antet>
    <PerioadaRaportare>${p.year}-${String(p.month).padStart(2, '0')}</PerioadaRaportare>
    <TipDeclaratie>N</TipDeclaratie>
  </Antet>
  <Declaranti>${lines.join('')}
  </Declaranti>
</D112>`;
  return host.collections.insert('payroll_exports', { period_id, type: 'd112', file_content });
};

// A cell a spreadsheet would run as a formula is prefixed so it stays text; as the engine's `csvCell`.
const csv = (v: unknown) => {
  const raw = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** The paid employees' contract register as CSV, stored in `payroll_exports`. */
const exportRevisal: ExtensionAction = async (_input, host) => {
  const rows = (await subjects(host)).map((e) => {
    const cut = e.employee_name.lastIndexOf(' ');
    const first = cut === -1 ? e.employee_name : e.employee_name.slice(0, cut);
    const last = cut === -1 ? '' : e.employee_name.slice(cut + 1);
    return [e.national_id, last, first, day(e.hire_date), e.position_id, e.salary, e.contract_type, day(e.end_date)].map(csv).join(',');
  });
  const file_content = ['CNP,Nume,Prenume,DataAngajare,FunctieId,Salariu,ContractTip,DataSfarsit', ...rows].join('\n');
  return host.collections.insert('payroll_exports', { type: 'revisal', file_content });
};

/** A payslip for a figure, at the rates in force on `date` (today when left out); nothing is written. */
const simulate: ExtensionAction = async (input, host) => {
  const { date, ...d } = input as CalcInput & { gross_salary: number; date?: string };
  const rates = await ratesOn(host, date ?? new Date().toISOString().slice(0, 10));
  return { ...computeRO({ ...d, gross: d.gross_salary }, rates), rates };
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
  removeSickLeave: remove(SICK),
  removeOvertime: remove(OVERTIME),
  removeMealVouchers: remove(VOUCHERS),
  exportD112,
  exportRevisal,
  simulate,
};
