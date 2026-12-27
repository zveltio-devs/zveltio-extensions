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

/** Someone with certificates. */
function sectionB(s: Slip): string {
  const jobless = s.pensioner ? 0 : s.cas_base;
  const sick = sickTotal(s);
  const days = sum(s.sick, (l) => add(l.employer_days, l.fund_days));
  const paid = sum(s.sick, (l) => add(l.employer_paid_days, l.fund_paid_days));
  const untaxed = s.untaxed_minimum;
  return [
    tag('asiguratB1', {
      B1_1: kind(s),
      B1_sal1: Math.round(s.base_salary),
      B1_sal2: Math.round(add(s.gross, s.vouchers, sick)),
      B1_2: s.pensioner ? 1 : 0,
      B1_3: contract(s),
      B1_4: 8,
      B1_5: s.cas_base,
      B1_6: s.worked_days * s.day_hours,
      B1_7: add(s.suspended_days, days) * s.day_hours,
      B1_10: jobless,
      B1_15: s.worked_days,
    }),
    tag('asiguratB2', { B2_2: s.worked_days, B2_5: s.cas_base, B2_5P: s.minimum_cas_base, B2_5S: untaxed, B2_5C: untaxed > 0 ? add(s.cas_base, untaxed) : 0 }),
    tag('asiguratB3', {
      B3_1: paid,
      B3_6: paid,
      B3_7: sick,
      B3_7C: untaxed > 0 ? sick : 0,
      B3_7D: sum(s.sick, (l) => add(l.previous_employer, l.previous_fund)),
      B3_12: sum(s.sick, fromEmployer),
      B3_13: sum(s.sick, fromFund),
    }),
    tag('asiguratB4', {
      B4_1: s.worked_days,
      B4_3: jobless,
      B4_5: s.cass_base,
      B4_6: s.cass,
      B4_7: add(s.cas_base, sick),
      B4_8: s.cas,
      B4_7P: s.minimum_cas_base,
      B4_8P: whole(s.minimum_cas_base * 0.25),
      B4_5P: s.minimum_cass_base,
      B4_6P: whole(s.minimum_cass_base * 0.1),
      B4_7S: untaxed,
      B4_7C: untaxed > 0 ? add(s.cas_base, sick, untaxed) : 0,
      B4_8D: s.cas_difference,
      B4_6D: s.cass_difference,
      B4_14: s.cas_base,
    }),
    ...s.sick.map((l) =>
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

function person(s: Slip, i: number): string {
  const sick = sickTotal(s);
  const gross = Math.round(add(s.gross, s.vouchers, s.untaxed_bonuses, sick));
  const partial = s.day_hours < 8;
  const extra = add(s.young_deduction, s.child_deduction);
  const deduction = add(s.basic_deduction, extra);
  const main = s.main_workplace;
  const contributions = add(s.cas, s.cass);
  return tag(
    'asigurat',
    {
      cnpAsig: s.national_id,
      idAsig: i + 1,
      numeAsig: s.last_name,
      prenAsig: s.first_name,
      dataAng: date(s.hired_on),
      dataSf: date(s.left_on),
      casaSn: s.health_house,
      asigCI: 1,
      asigSO: s.pensioner ? 2 : 1,
      asigExc: partial && s.exemption ? 1 : s.below_minimum ? 2 : null,
      motivExc: partial ? s.exemption : null,
      Timp_E3: s.income_tax,
    },
    [
      s.sick.length > 0 ? sectionB(s) : sectionA(s),
      main
        ? tag('asiguratE1', {
            E1_1: gross,
            E1_2: contributions,
            E1_3: s.dependents,
            E1_4: deduction,
            E1_41: s.basic_deduction,
            E1_42: extra,
            E1_421: s.young_deduction,
            E1_422: s.child_deduction,
            E1_5: 0,
            E1_6: s.taxable_income,
            E1_7: s.income_tax,
          })
        : tag('asiguratE2', { E2_1: gross, E2_2: contributions, E2_3: s.taxable_income, E2_4: s.income_tax }),
      tag('asiguratE3', {
        E3_1: s.sick.length > 0 ? 'B' : 'A',
        E3_2: kind(s),
        E3_3: main ? 1 : 2,
        E3_4: 'P',
        E3_8: gross,
        E3_61: Math.round(s.bonuses),
        E3_60: Math.round(s.vouchers),
        E3_10: Math.round(s.vouchers),
        E3_69: Math.round(s.untaxed_bonuses),
        E3_9: contributions,
        E3_19: 0,
        E3_11: main ? s.dependents : 0,
        E3_12: deduction,
        E3_121: s.basic_deduction,
        E3_122: extra,
        E3_1221: s.young_deduction,
        E3_1222: s.child_deduction,
        E3_13: 0,
        E3_14: s.taxable_income,
        E3_15: s.income_tax,
        E3_16: Math.round(s.net),
      }),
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
  const cam = sum(slips, (s) => s.cas_base);
  const tax = sum(slips, (s) => s.income_tax);
  const owed: [string, string, number][] = [
    ['602', '5503XXXXXX', tax],
    ['412', '5503XXXXXX', sum(slips, (s) => s.cas)],
    ['432', '5503XXXXXX', sum(slips, (s) => s.cass)],
    ['480', '20470300XX', whole(cam * 0.0225)],
    ['458', '5503XXXXXX', sum(slips, (s) => s.cas_difference)],
    ['459', '5503XXXXXX', sum(slips, (s) => s.cass_difference)],
  ];
  const due = owed.filter(([code, , amount]) => amount > 0 || code === '602');
  const earned = sum(slips, (s) => add(s.cas_base, s.untaxed_minimum));
  const sick = sum(slips, sickTotal);
  const fund = sum(all, fromFund);
  const insured = slips.length;
  const body = [
    ...due.map(([code, budget, amount]) => tag('angajatorA', { A_codOblig: code, A_codBugetar: budget, A_datorat: amount, A_deductibil: 0, A_scutit: 0, A_plata: amount })),
    tag('angajatorB', {
      B_cnp: slips.filter((s) => !s.pensioner).length,
      B_sanatate: insured,
      B_pensie: slips.filter((s) => s.cas > 0).length,
      B_sal: insured,
      B_brutSalarii: sum(slips, (s) => s.cass_base),
    }),
    tag('angajatorC1', { C1_11: earned, C1_12: sick, C1_T1: earned, C1_T2: sick, C1_T: 0, C1_T3: 0 }),
    all.length > 0 ? tag('angajatorC2', { ...leaveTotals(all), C2_T6: fund, C2_10: fund, C2_140: fund }) : '',
    tag('angajatorC4', { C4_baza: cam, C4_ct: whole(cam * 0.0225) }),
    tag('angajatorF1', { F1_suma: tax, F1_suma_ded: 0, F1_suma_scut: 0, F1_deplata: tax }),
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
    head + slips.map(person).join(''),
  )}\n`;
}

