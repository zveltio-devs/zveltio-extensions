// Declaration 112 as ANAF takes it: the XML of schema v7 (Common Order
// 605/95/928/2314 of 2026, in use from July 2026). Pure: every amount is in
// whole lei, and every total is the sum of what is declared for the people.

type Attrs = Record<string, string | number | null | undefined>;

export interface Employer {
  tax_id: string;
  reg_no?: string;
  caen: string;
  name: string;
  address: string;
  phone?: string;
  email?: string;
  health_house: string;
  last_name: string;
  first_name: string;
  role: string;
}

export interface Slip {
  national_id: string;
  last_name: string;
  first_name: string;
  hired_on: string;
  left_on: string | null;
  health_house: string;
  main_workplace: boolean;
  pensioner: boolean;
  /** Why the contributions are not raised to the minimum wage: `1` to `5` of art. 146 (5^7), or nothing. */
  exemption: string | null;
  /** The base would be raised to the minimum: says which answer the declaration needs. */
  below_minimum: boolean;
  base_salary: number;
  /** Hours a day in the contract; 8 is full time. */
  day_hours: number;
  worked_days: number;
  suspended_days: number;
  /** The working days of the month. */
  month_days: number;
  conditions: Conditions;
  /** The secondary office that pays the tax, by its own tax code. */
  office: string | null;
  /** Salary, overtime, bonuses. */
  gross: number;
  bonuses: number;
  vouchers: number;
  untaxed_bonuses: number;
  /** The part of the minimum wage free of contributions and tax. */
  untaxed_minimum: number;
  /** What the salary owes contributions on, without the indemnities. */
  cas_base: number;
  cass_base: number;
  cas: number;
  cass: number;
  minimum_cas_base: number;
  minimum_cass_base: number;
  cas_difference: number;
  cass_difference: number;
  dependents: number;
  basic_deduction: number;
  young_deduction: number;
  child_deduction: number;
  taxable_income: number;
  income_tax: number;
  net: number;
  sick: Leave[];
  /** Work accidents and occupational diseases that the pension house confirmed. */
  accidents: Leave[];
}

/** Working conditions: normal, `particular` or a code of nomenclature 7. */
export interface Conditions {
  kind: 'normal' | 'particular' | 'special';
  code: string | null;
}

export interface Leave {
  series: string;
  number: string;
  initial_series: string | null;
  initial_number: string | null;
  initial_from: string | null;
  issued_on: string;
  from_date: string;
  to_date: string;
  code: string;
  place: string;
  emergency_code: string | null;
  contagious_code: string | null;
  patient_id: string | null;
  diagnosis: string;
  national_programme: boolean;
  cut: boolean;
  percent: number;
  income: number;
  income_days: number;
  daily: number;
  employer_days: number;
  employer_paid_days: number;
  fund_days: number;
  fund_paid_days: number;
  employer_amount: number;
  fund_amount: number;
  previous_employer: number;
  previous_fund: number;
}

/** A contribution in whole lei: rounded, and never under 1 leu when something is owed. */
export const whole = (v: number) => (v > 0 ? Math.max(1, Math.round(Math.round(v * 1e6) / 1e6)) : 0);

const esc = (v: unknown) => String(v).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tag = (name: string, attrs: Attrs, inside = '') => {
  const list = Object.entries(attrs)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
  return inside ? `<${name}${list}>${inside}</${name}>` : `<${name}${list}/>`;
};
const date = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : null);
/** The sum of a few amounts. */
export const add = (...amounts: number[]) => amounts.reduce((s, a) => s + a, 0);
const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);

/** A person's certificates paid by the employer and by the fund, last month's differences included. */
const fromEmployer = (l: Leave) => add(l.employer_amount, l.previous_employer);
const fromFund = (l: Leave) => add(l.fund_amount, l.previous_fund);
const sickTotal = (s: Slip) => sum(s.sick, (l) => add(fromEmployer(l), fromFund(l)));

/** What a work accident pays: it owes neither CAS nor CASS. */
const hurtTotal = (s: Slip) => sum(s.accidents, (l) => add(fromEmployer(l), fromFund(l)));
const paidDays = (l: Leave) => add(l.employer_paid_days, l.fund_paid_days);
/** The employer owes CAM on its part of a work accident too. */
const camBase = (s: Slip) => add(s.cas_base, sum(s.accidents, fromEmployer));

const kind = (s: Slip) => (s.untaxed_minimum > 0 ? 51 : 1);
const contract = (s: Slip) => (s.day_hours >= 8 ? 'N' : `P${s.day_hours}`);

/** Someone who worked without a certificate in the month. */
function sectionA(s: Slip): string {
  const jobless = s.pensioner ? 0 : s.cas_base;
  return tag('asiguratA', {
    A_1: kind(s),
    A_sal1: Math.round(s.base_salary),
    A_sal2: Math.round(add(s.gross, s.vouchers)),
    A_2: s.pensioner ? 1 : 0,
    A_3: contract(s),
    A_4: 8,
    A_5: s.cas_base,
    A_6: s.worked_days * s.day_hours,
    A_7: s.suspended_days * s.day_hours,
    A_8: s.worked_days,
    A_9: jobless,
    A_11: s.cass_base,
    A_12: s.cass,
    A_13: s.cas_base,
    A_14: s.cas,
    A_13P: s.minimum_cas_base,
    A_14P: whole(s.minimum_cas_base * 0.25),
    A_11P: s.minimum_cass_base,
    A_12P: whole(s.minimum_cass_base * 0.1),
    A_14D: s.cas_difference,
    A_12D: s.cass_difference,
    A_13S: s.untaxed_minimum,
    A_13C: s.untaxed_minimum > 0 ? add(s.cas_base, s.untaxed_minimum) : 0,
  });
}

/** The one of three columns that the working conditions of a person fill. */
const column = (s: Slip, normal: string, particular: string, special: string, value: number): Attrs => ({ [{ normal, particular, special }[s.conditions.kind]]: value });

/** Someone with certificates, with several contracts in the month or in particular or special conditions. */
function sectionB(slips: Slip[]): string {
  const s = slips[0]!;
  const all = slips.flatMap((x) => x.sick);
  const hurt = slips.flatMap((x) => x.accidents);
  const sick = sum(all, (l) => add(fromEmployer(l), fromFund(l)));
  const paid = sum(all, paidDays);
  const accidentDays = sum(hurt, paidDays);
  const base = sum(slips, (x) => x.cas_base);
  const untaxed = sum(slips, (x) => x.untaxed_minimum);
  const jobless = s.pensioner ? 0 : base;
  // Contracts side by side share their days: together not more than the month has.
  const worked = Math.min(sum(slips, (x) => x.worked_days), s.month_days - sum([...all, ...hurt], (l) => add(l.employer_days, l.fund_days)));
  const cas_least = sum(slips, (x) => x.minimum_cas_base);
  const cass_least = sum(slips, (x) => x.minimum_cass_base);
  return [
    ...slips.map((x) =>
      tag('asiguratB1', {
        B1_1: kind(x),
        B1_sal1: Math.round(x.base_salary),
        B1_sal2: Math.round(add(x.gross, x.vouchers, sickTotal(x), hurtTotal(x))),
        B1_2: x.pensioner ? 1 : 0,
        B1_3: contract(x),
        B1_4: 8,
        B1_5: camBase(x),
        B1_6: x.worked_days * x.day_hours,
        B1_7: add(x.suspended_days, sum([...x.sick, ...x.accidents], (l) => add(l.employer_days, l.fund_days))) * x.day_hours,
        B1_10: x.pensioner ? 0 : x.cas_base,
        B1_15: x.worked_days,
      }),
    ),
    tag('asiguratB2', {
      B2_1: s.conditions.code?.padStart(2, '0'),
      ...column(s, 'B2_2', 'B2_3', 'B2_4', worked),
      ...column(s, 'B2_5', 'B2_6', 'B2_7', base),
      ...column(s, 'B2_5P', 'B2_6P', 'B2_7P', cas_least),
      ...column(s, 'B2_5S', 'B2_6S', 'B2_7S', untaxed),
      ...column(s, 'B2_5C', 'B2_6C', 'B2_7C', untaxed > 0 ? add(base, untaxed) : 0),
    }),
    all.length + hurt.length > 0
      ? tag('asiguratB3', {
          ...column(s, 'B3_1', 'B3_2', 'B3_3', add(paid, accidentDays)),
          B3_4: sum(hurt, (l) => l.fund_paid_days),
          B3_6: paid,
          B3_7: sick,
          B3_7C: untaxed > 0 ? sick : 0,
          B3_7D: sum(all, (l) => add(l.previous_employer, l.previous_fund)),
          B3_8: accidentDays,
          B3_9: sum(hurt, fromFund),
          B3_10: sum(hurt, fromEmployer),
          B3_11: sum(slips, hurtTotal),
          B3_12: sum(all, fromEmployer),
          B3_13: sum(all, fromFund),
        })
      : '',
    tag('asiguratB4', {
      B4_1: worked,
      B4_3: jobless,
      B4_5: sum(slips, (x) => x.cass_base),
      B4_6: sum(slips, (x) => x.cass),
      B4_7: add(base, sick),
      B4_8: sum(slips, (x) => x.cas),
      B4_7P: cas_least,
      B4_8P: whole(cas_least * 0.25),
      B4_5P: cass_least,
      B4_6P: whole(cass_least * 0.1),
      B4_7S: untaxed,
      B4_7C: untaxed > 0 ? add(base, sick, untaxed) : 0,
      B4_8D: sum(slips, (x) => x.cas_difference),
      B4_6D: sum(slips, (x) => x.cass_difference),
      B4_14: sum(slips, camBase),
    }),
    ...all.map((l) =>
      tag('asiguratD', {
        Data_CMI: date(l.initial_from),
        D_1: l.series,
        D_2: l.number,
        D_3: l.initial_series,
        D_4: l.initial_number,
        D_5: date(l.issued_on),
        D_6: date(l.from_date),
        D_7: date(l.to_date),
        D_8: ['09', '91', '92'].includes(l.code) ? l.patient_id : null,
        D_8a: l.code === '17' ? l.patient_id : null,
        D_9: l.code,
        D_9a: l.national_programme ? 1 : null,
        D_9b: l.cut ? 1 : null,
        D_10: l.place,
        D_11: l.emergency_code,
        D_12: l.contagious_code,
        D_14a: l.employer_days,
        D_14: l.employer_paid_days,
        D_15a: l.fund_days,
        D_15: l.fund_paid_days,
        D_16a: add(l.employer_days, l.fund_days),
        D_16: add(l.employer_paid_days, l.fund_paid_days),
        D_17: l.income,
        D_18: l.income_days,
        D_19: l.daily.toFixed(2),
        D_20: fromEmployer(l),
        D_20a: l.previous_employer,
        D_21: fromFund(l),
        D_21a: l.previous_fund,
        D_23: l.diagnosis,
        D_28: l.code === '01' ? l.percent : null,
      }),
    ),
  ].join('');
}

/** A person's payslips of the month, one for each contract. */
function person(slips: Slip[], i: number): string {
  const s = slips.find((x) => x.main_workplace) ?? slips[0]!;
  const inA = slips.length === 1 && s.sick.length + s.accidents.length === 0 && s.conditions.kind === 'normal';
  const gross = (x: Slip) => Math.round(add(x.gross, x.vouchers, x.untaxed_bonuses, sickTotal(x), hurtTotal(x)));
  const contributions = (x: Slip) => add(x.cas, x.cass);
  const extra = (x: Slip) => add(x.young_deduction, x.child_deduction);
  const partial = slips.every((x) => x.day_hours < 8);
  const main = slips.filter((x) => x.main_workplace);
  const other = slips.filter((x) => !x.main_workplace);
  const left = slips.map((x) => x.left_on);
  return tag(
    'asigurat',
    {
      cnpAsig: s.national_id,
      idAsig: i + 1,
      numeAsig: s.last_name,
      prenAsig: s.first_name,
      dataAng: date(slips.map((x) => x.hired_on).sort()[0]!),
      dataSf: left.includes(null) ? null : date(left.sort().at(-1)!),
      casaSn: s.health_house,
      asigCI: 1,
      asigSO: s.pensioner ? 2 : 1,
      asigExc: partial && s.exemption ? 1 : slips.some((x) => x.below_minimum) ? 2 : null,
      motivExc: partial ? s.exemption : null,
      Timp_E3: sum(slips, (x) => x.income_tax),
    },
    [
      inA ? sectionA(s) : sectionB(slips),
      main.length > 0
        ? tag('asiguratE1', {
            E1_1: sum(main, gross),
            E1_2: sum(main, contributions),
            E1_3: Math.max(...main.map((x) => x.dependents)),
            E1_4: sum(main, (x) => add(x.basic_deduction, extra(x))),
            E1_41: sum(main, (x) => x.basic_deduction),
            E1_42: sum(main, extra),
            E1_421: sum(main, (x) => x.young_deduction),
            E1_422: sum(main, (x) => x.child_deduction),
            E1_5: 0,
            E1_6: sum(main, (x) => x.taxable_income),
            E1_7: sum(main, (x) => x.income_tax),
          })
        : '',
      other.length > 0 ? tag('asiguratE2', { E2_1: sum(other, gross), E2_2: sum(other, contributions), E2_3: sum(other, (x) => x.taxable_income), E2_4: sum(other, (x) => x.income_tax) }) : '',
      ...slips.map((x) =>
        tag('asiguratE3', {
          E3_1: inA ? 'A' : 'B',
          E3_2: kind(x),
          E3_3: x.main_workplace ? 1 : 2,
          E3_4: 'P',
          E3_8: gross(x),
          E3_61: Math.round(x.bonuses),
          E3_60: Math.round(x.vouchers),
          E3_10: Math.round(x.vouchers),
          E3_69: Math.round(x.untaxed_bonuses),
          E3_9: contributions(x),
          E3_19: 0,
          E3_11: x.main_workplace ? x.dependents : 0,
          E3_12: add(x.basic_deduction, extra(x)),
          E3_121: x.basic_deduction,
          E3_122: extra(x),
          E3_1221: x.young_deduction,
          E3_1222: x.child_deduction,
          E3_13: 0,
          E3_14: x.taxable_income,
          E3_15: x.income_tax,
          E3_16: Math.round(x.net),
        }),
      ),
    ].join(''),
  );
}

/** The employer's table of indemnities: a group of codes, as cases, days and amounts. */
function leaveTotals(all: Leave[]): Attrs {
  const out: Attrs = {};
  const group = (key: string, codes: string[] | ((l: Leave) => boolean), shape: 'full' | 'fund') => {
    const rows = all.filter(typeof codes === 'function' ? codes : (l) => codes.includes(l.code));
    out[`${key}1`] = rows.length;
    out[`${key}2`] = sum(rows, (l) => add(l.employer_paid_days, l.fund_paid_days));
    if (shape === 'full') out[`${key}3`] = sum(rows, (l) => l.employer_paid_days);
    out[`${key}4`] = sum(rows, (l) => l.fund_paid_days);
    if (shape === 'full') out[`${key}5`] = sum(rows, fromEmployer);
    out[`${key}6`] = sum(rows, fromFund);
    return rows;
  };
  group('C2_1', ['01', '05', '51', '06', '12', '13', '14', '16'], 'full');
  group('C2_11', (l) => l.code === '51' || (l.code === '05' && l.contagious_code === '35'), 'full');
  for (const [key, percent] of [['C2_12', 55], ['C2_13', 65], ['C2_14', 75]] as const) group(key, (l) => l.code === '01' && l.percent === percent, 'full');
  out.C2_155 = sum(all, (l) => l.previous_employer);
  out.C2_156 = sum(all, (l) => l.previous_fund);
  group('C2_2', ['07'], 'full');
  group('C2_21', ['07'], 'full');
  group('C2_3', ['08'], 'fund');
  group('C2_4', ['09', '91', '92'], 'fund');
  for (const k of ['1', '2', '4', '6']) out[`C2_4${k}a`] = sum(all.filter((l) => l.code === '17'), (l) => (k === '1' ? 1 : k === '6' ? fromFund(l) : l.fund_paid_days));
  group('C2_5', ['15'], 'fund');
  return out;
}

/** The declaration of a month. `rectifies`: it replaces one already filed. */
export function d112Xml(employer: Employer, period: { year: number; month: number }, slips: Slip[], rectifies: boolean): string {
  const all = slips.flatMap((s) => s.sick);
  const hurt = slips.flatMap((s) => s.accidents);
  const people = [...slips.reduce((m, s) => m.set(s.national_id, [...(m.get(s.national_id) ?? []), s]), new Map<string, Slip[]>()).values()];
  const count = (f: (s: Slip) => boolean) => people.filter((p) => p.some(f)).length;
  const cam = sum(slips, camBase);
  const offices = [...new Set(slips.map((s) => s.office))].filter((o) => o !== null).sort();
  const taxOf = (office: string | null) => sum(slips.filter((s) => s.office === office), (s) => s.income_tax);
  const tax = sum(slips, (s) => s.income_tax);
  const byKind = (k: Conditions['kind']) => slips.filter((s) => s.conditions.kind === k);
  /** What was earned, and the indemnities, of those in the same conditions. */
  const earnedIn = (k: Conditions['kind']) => sum(byKind(k), (s) => add(s.cas_base, s.untaxed_minimum));
  const sickIn = (k: Conditions['kind']) => sum(byKind(k), sickTotal);
  const employerCas = (k: Conditions['kind'], rate: number) => whole(sum(byKind(k), (s) => add(s.cas_base, sickTotal(s))) * rate);
  const particular = employerCas('particular', 0.04);
  const special = employerCas('special', 0.08);
  const owed: [string, string, number][] = [
    ['602', '5503XXXXXX', tax],
    ['412', '5503XXXXXX', sum(slips, (s) => s.cas)],
    ['432', '5503XXXXXX', sum(slips, (s) => s.cass)],
    ['480', '20470300XX', whole(cam * 0.0225)],
    ['481', '5503XXXXXX', particular],
    ['482', '5503XXXXXX', special],
    ['458', '5503XXXXXX', sum(slips, (s) => s.cas_difference)],
    ['459', '5503XXXXXX', sum(slips, (s) => s.cass_difference)],
  ];
  const due = owed.filter(([code, , amount]) => amount > 0 || code === '602');
  const fund = sum(all, fromFund);
  const insured = people.length;
  const pension = sum(hurt, fromFund);
  const accidents = new Set(hurt.map((l) => `${l.initial_series ?? l.series} ${l.initial_number ?? l.number}`)).size;
  const body = [
    ...due.map(([code, budget, amount]) => tag('angajatorA', { A_codOblig: code, A_codBugetar: budget, A_datorat: amount, A_deductibil: 0, A_scutit: 0, A_plata: amount })),
    tag('angajatorB', {
      B_cnp: count((s) => !s.pensioner),
      B_sanatate: insured,
      B_pensie: count((s) => s.cas > 0),
      B_sal: insured,
      B_brutSalarii: sum(slips, (s) => s.cass_base),
    }),
    tag('angajatorC1', {
      C1_11: earnedIn('normal'),
      C1_12: sickIn('normal'),
      C1_21: earnedIn('particular'),
      C1_22: sickIn('particular'),
      C1_31: earnedIn('special'),
      C1_32: sickIn('special'),
      C1_T1: sum(slips, (s) => add(s.cas_base, s.untaxed_minimum)),
      C1_T2: sum(slips, sickTotal),
      C1_T: 0,
      C1_T3: add(particular, special),
      C1_7: pension,
    }),
    all.length > 0 ? tag('angajatorC2', { ...leaveTotals(all), C2_T6: fund, C2_10: fund, C2_140: fund }) : '',
    hurt.length > 0
      ? tag('angajatorC3', { C3_11: accidents, C3_12: sum(hurt, paidDays), C3_13: sum(slips, hurtTotal), C3_14: pension, C3_total: sum(slips, hurtTotal), C3_suma: pension })
      : '',
    tag('angajatorC4', { C4_baza: cam, C4_ct: whole(cam * 0.0225) }),
    tag('angajatorF1', { F1_suma: taxOf(null), F1_suma_ded: 0, F1_suma_scut: 0, F1_deplata: taxOf(null) }),
    ...offices.map((o, i) => tag('angajatorF2', { F2_cif: o, F2_id: i + 1, F2_suma: taxOf(o), F2_suma_ded: 0, F2_suma_scut: 0, F2_deplata: taxOf(o) })),
  ].join('');
  const head = tag(
    'angajator',
    {
      cif: employer.tax_id,
      rgCom: employer.reg_no,
      caen: employer.caen,
      den: employer.name,
      adrFisc: employer.address,
      telFisc: employer.phone,
      mailFisc: employer.email,
      casaAng: employer.health_house,
      datCAM: 1,
      totalPlata_A: sum(due, ([, , amount]) => amount),
    },
    body,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${tag(
    'declaratieUnica',
    {
      xmlns: 'mfp:anaf:dgti:declaratie_unica:declaratie:v7',
      luna_r: period.month,
      an_r: period.year,
      d_rec: rectifies ? 1 : 0,
      nume_declar: employer.last_name,
      prenume_declar: employer.first_name,
      functie_declar: employer.role,
    },
    head + people.map(person).join(''),
  )}\n`;
}

