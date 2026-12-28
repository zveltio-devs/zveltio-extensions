// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/calendar.ts
var DAY = 86400000;
var at = (day) => Date.parse(`${day}T00:00:00Z`);
var iso = (t) => new Date(t).toISOString().slice(0, 10);
function easter(year) {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  return iso(Date.UTC(year, month - 1, (d + e + 114) % 31 + 1) + 13 * DAY);
}
var known = new Map;
function holidays(year) {
  let set = known.get(year);
  if (!set) {
    const fixed = ["01-01", "01-02", "01-06", "01-07", "01-24", "05-01", "06-01", "08-15", "11-30", "12-01", "12-25", "12-26"];
    const sunday = at(easter(year));
    set = new Set([...fixed.map((d) => `${year}-${d}`), ...[-2, 0, 1, 49, 50].map((n) => iso(sunday + n * DAY))]);
    known.set(year, set);
  }
  return set;
}
var span = (from, to) => Math.round((at(to) - at(from)) / DAY) + 1;
function workingDays(from, to) {
  const out = [];
  for (let t = at(from);t <= at(to); t += DAY) {
    const weekday = new Date(t).getUTCDay();
    const day = iso(t);
    if (weekday > 0 && weekday < 6 && !holidays(Number(day.slice(0, 4))).has(day))
      out.push(day);
  }
  return out;
}
var monthStart = (year, month) => `${year}-${String(month).padStart(2, "0")}-01`;
var monthEnd = (year, month) => iso(Date.UTC(year, month, 0));

// engine/d112.ts
var whole = (v) => v > 0 ? Math.max(1, Math.round(Math.round(v * 1e6) / 1e6)) : 0;
var esc = (v) => String(v).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
var tag = (name, attrs, inside = "") => {
  const list = Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
  return inside ? `<${name}${list}>${inside}</${name}>` : `<${name}${list}/>`;
};
var date = (iso) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : null;
var add = (...amounts) => amounts.reduce((s, a) => s + a, 0);
var sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
var fromEmployer = (l) => add(l.employer_amount, l.previous_employer);
var fromFund = (l) => add(l.fund_amount, l.previous_fund);
var sickTotal = (s) => sum(s.sick, (l) => add(fromEmployer(l), fromFund(l)));
var hurtTotal = (s) => sum(s.accidents, (l) => add(fromEmployer(l), fromFund(l)));
var paidDays = (l) => add(l.employer_paid_days, l.fund_paid_days);
var camBase = (s) => add(s.cas_base, sum(s.accidents, fromEmployer));
var kind = (s) => s.untaxed_minimum > 0 ? 51 : 1;
var contract = (s) => s.day_hours >= 8 ? "N" : `P${s.day_hours}`;
function sectionA(s) {
  const jobless = s.pensioner ? 0 : s.cas_base;
  return tag("asiguratA", {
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
    A_13C: s.untaxed_minimum > 0 ? add(s.cas_base, s.untaxed_minimum) : 0
  });
}
var column = (s, normal, particular, special, value) => ({ [{ normal, particular, special }[s.conditions.kind]]: value });
function sectionB(slips) {
  const s = slips[0];
  const all = slips.flatMap((x) => x.sick);
  const hurt = slips.flatMap((x) => x.accidents);
  const sick = sum(all, (l) => add(fromEmployer(l), fromFund(l)));
  const paid = sum(all, paidDays);
  const accidentDays = sum(hurt, paidDays);
  const base = sum(slips, (x) => x.cas_base);
  const untaxed = sum(slips, (x) => x.untaxed_minimum);
  const jobless = s.pensioner ? 0 : base;
  const worked = Math.min(sum(slips, (x) => x.worked_days), s.month_days - sum([...all, ...hurt], (l) => add(l.employer_days, l.fund_days)));
  const cas_least = sum(slips, (x) => x.minimum_cas_base);
  const cass_least = sum(slips, (x) => x.minimum_cass_base);
  return [
    ...slips.map((x) => tag("asiguratB1", {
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
      B1_15: x.worked_days
    })),
    tag("asiguratB2", {
      B2_1: s.conditions.code?.padStart(2, "0"),
      ...column(s, "B2_2", "B2_3", "B2_4", worked),
      ...column(s, "B2_5", "B2_6", "B2_7", base),
      ...column(s, "B2_5P", "B2_6P", "B2_7P", cas_least),
      ...column(s, "B2_5S", "B2_6S", "B2_7S", untaxed),
      ...column(s, "B2_5C", "B2_6C", "B2_7C", untaxed > 0 ? add(base, untaxed) : 0)
    }),
    all.length + hurt.length > 0 ? tag("asiguratB3", {
      ...column(s, "B3_1", "B3_2", "B3_3", add(paid, accidentDays)),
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
      B3_13: sum(all, fromFund)
    }) : "",
    tag("asiguratB4", {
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
      B4_14: sum(slips, camBase)
    }),
    ...all.map((l) => tag("asiguratD", {
      Data_CMI: date(l.initial_from),
      D_1: l.series,
      D_2: l.number,
      D_3: l.initial_series,
      D_4: l.initial_number,
      D_5: date(l.issued_on),
      D_6: date(l.from_date),
      D_7: date(l.to_date),
      D_8: ["09", "91", "92"].includes(l.code) ? l.patient_id : null,
      D_8a: l.code === "17" ? l.patient_id : null,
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
      D_28: l.code === "01" ? l.percent : null
    }))
  ].join("");
}
function person(slips, i) {
  const s = slips.find((x) => x.main_workplace) ?? slips[0];
  const inA = slips.length === 1 && s.sick.length + s.accidents.length === 0 && s.conditions.kind === "normal";
  const gross = (x) => Math.round(add(x.gross, x.vouchers, x.untaxed_bonuses, sickTotal(x), hurtTotal(x)));
  const contributions = (x) => add(x.cas, x.cass);
  const extra = (x) => add(x.young_deduction, x.child_deduction);
  const partial = slips.every((x) => x.day_hours < 8);
  const main = slips.filter((x) => x.main_workplace);
  const other = slips.filter((x) => !x.main_workplace);
  const left = slips.map((x) => x.left_on);
  return tag("asigurat", {
    cnpAsig: s.national_id,
    idAsig: i + 1,
    numeAsig: s.last_name,
    prenAsig: s.first_name,
    dataAng: date(slips.map((x) => x.hired_on).sort()[0]),
    dataSf: left.includes(null) ? null : date(left.sort().at(-1)),
    casaSn: s.health_house,
    asigCI: 1,
    asigSO: s.pensioner ? 2 : 1,
    asigExc: partial && s.exemption ? 1 : slips.some((x) => x.below_minimum) ? 2 : null,
    motivExc: partial ? s.exemption : null,
    Timp_E3: sum(slips, (x) => x.income_tax)
  }, [
    inA ? sectionA(s) : sectionB(slips),
    main.length > 0 ? tag("asiguratE1", {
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
      E1_7: sum(main, (x) => x.income_tax)
    }) : "",
    other.length > 0 ? tag("asiguratE2", { E2_1: sum(other, gross), E2_2: sum(other, contributions), E2_3: sum(other, (x) => x.taxable_income), E2_4: sum(other, (x) => x.income_tax) }) : "",
    ...slips.map((x) => tag("asiguratE3", {
      E3_1: inA ? "A" : "B",
      E3_2: kind(x),
      E3_3: x.main_workplace ? 1 : 2,
      E3_4: "P",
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
      E3_16: Math.round(x.net)
    }))
  ].join(""));
}
function leaveTotals(all) {
  const out = {};
  const group = (key, codes, shape) => {
    const rows = all.filter(typeof codes === "function" ? codes : (l) => codes.includes(l.code));
    out[`${key}1`] = rows.length;
    out[`${key}2`] = sum(rows, (l) => add(l.employer_paid_days, l.fund_paid_days));
    if (shape === "full")
      out[`${key}3`] = sum(rows, (l) => l.employer_paid_days);
    out[`${key}4`] = sum(rows, (l) => l.fund_paid_days);
    if (shape === "full")
      out[`${key}5`] = sum(rows, fromEmployer);
    out[`${key}6`] = sum(rows, fromFund);
    return rows;
  };
  group("C2_1", ["01", "05", "51", "06", "12", "13", "14", "16"], "full");
  group("C2_11", (l) => l.code === "51" || l.code === "05" && l.contagious_code === "35", "full");
  for (const [key, percent] of [["C2_12", 55], ["C2_13", 65], ["C2_14", 75]])
    group(key, (l) => l.code === "01" && l.percent === percent, "full");
  out.C2_155 = sum(all, (l) => l.previous_employer);
  out.C2_156 = sum(all, (l) => l.previous_fund);
  group("C2_2", ["07"], "full");
  group("C2_21", ["07"], "full");
  group("C2_3", ["08"], "fund");
  group("C2_4", ["09", "91", "92"], "fund");
  for (const k of ["1", "2", "4", "6"])
    out[`C2_4${k}a`] = sum(all.filter((l) => l.code === "17"), (l) => k === "1" ? 1 : k === "6" ? fromFund(l) : l.fund_paid_days);
  group("C2_5", ["15"], "fund");
  return out;
}
function d112Xml(employer, period, slips, rectifies) {
  const all = slips.flatMap((s) => s.sick);
  const hurt = slips.flatMap((s) => s.accidents);
  const people = [...slips.reduce((m, s) => m.set(s.national_id, [...m.get(s.national_id) ?? [], s]), new Map).values()];
  const count = (f) => people.filter((p) => p.some(f)).length;
  const cam = sum(slips, camBase);
  const offices = [...new Set(slips.map((s) => s.office))].filter((o) => o !== null).sort();
  const taxOf = (office) => sum(slips.filter((s) => s.office === office), (s) => s.income_tax);
  const tax = sum(slips, (s) => s.income_tax);
  const byKind = (k) => slips.filter((s) => s.conditions.kind === k);
  const earnedIn = (k) => sum(byKind(k), (s) => add(s.cas_base, s.untaxed_minimum));
  const sickIn = (k) => sum(byKind(k), sickTotal);
  const employerCas = (k, rate) => whole(sum(byKind(k), (s) => add(s.cas_base, sickTotal(s))) * rate);
  const particular = employerCas("particular", 0.04);
  const special = employerCas("special", 0.08);
  const owed = [
    ["602", "5503XXXXXX", tax],
    ["412", "5503XXXXXX", sum(slips, (s) => s.cas)],
    ["432", "5503XXXXXX", sum(slips, (s) => s.cass)],
    ["480", "20470300XX", whole(cam * 0.0225)],
    ["481", "5503XXXXXX", particular],
    ["482", "5503XXXXXX", special],
    ["458", "5503XXXXXX", sum(slips, (s) => s.cas_difference)],
    ["459", "5503XXXXXX", sum(slips, (s) => s.cass_difference)]
  ];
  const due = owed.filter(([code, , amount]) => amount > 0 || code === "602");
  const fund = sum(all, fromFund);
  const insured = people.length;
  const pension = sum(hurt, fromFund);
  const accidents = new Set(hurt.map((l) => `${l.initial_series ?? l.series} ${l.initial_number ?? l.number}`)).size;
  const body = [
    ...due.map(([code, budget, amount]) => tag("angajatorA", { A_codOblig: code, A_codBugetar: budget, A_datorat: amount, A_deductibil: 0, A_scutit: 0, A_plata: amount })),
    tag("angajatorB", {
      B_cnp: count((s) => !s.pensioner),
      B_sanatate: insured,
      B_pensie: count((s) => s.cas > 0),
      B_sal: insured,
      B_brutSalarii: sum(slips, (s) => s.cass_base)
    }),
    tag("angajatorC1", {
      C1_11: earnedIn("normal"),
      C1_12: sickIn("normal"),
      C1_21: earnedIn("particular"),
      C1_22: sickIn("particular"),
      C1_31: earnedIn("special"),
      C1_32: sickIn("special"),
      C1_T1: sum(slips, (s) => add(s.cas_base, s.untaxed_minimum)),
      C1_T2: sum(slips, sickTotal),
      C1_T: 0,
      C1_T3: add(particular, special),
      C1_7: pension
    }),
    all.length > 0 ? tag("angajatorC2", { ...leaveTotals(all), C2_T6: fund, C2_10: fund, C2_140: fund }) : "",
    hurt.length > 0 ? tag("angajatorC3", { C3_11: accidents, C3_12: sum(hurt, paidDays), C3_13: sum(slips, hurtTotal), C3_14: pension, C3_total: sum(slips, hurtTotal), C3_suma: pension }) : "",
    tag("angajatorC4", { C4_baza: cam, C4_ct: whole(cam * 0.0225) }),
    tag("angajatorF1", { F1_suma: taxOf(null), F1_suma_ded: 0, F1_suma_scut: 0, F1_deplata: taxOf(null) }),
    ...offices.map((o, i) => tag("angajatorF2", { F2_cif: o, F2_id: i + 1, F2_suma: taxOf(o), F2_suma_ded: 0, F2_suma_scut: 0, F2_deplata: taxOf(o) }))
  ].join("");
  const head = tag("angajator", {
    cif: employer.tax_id,
    rgCom: employer.reg_no,
    caen: employer.caen,
    den: employer.name,
    adrFisc: employer.address,
    telFisc: employer.phone,
    mailFisc: employer.email,
    casaAng: employer.health_house,
    datCAM: 1,
    totalPlata_A: sum(due, ([, , amount]) => amount)
  }, body);
  return `<?xml version="1.0" encoding="UTF-8"?>
${tag("declaratieUnica", {
    xmlns: "mfp:anaf:dgti:declaratie_unica:declaratie:v7",
    luna_r: period.month,
    an_r: period.year,
    d_rec: rectifies ? 1 : 0,
    nume_declar: employer.last_name,
    prenume_declar: employer.first_name,
    functie_declar: employer.role
  }, head + people.map(person).join(""))}
`;
}

// engine/sick.ts
var CODES = {
  "01": { percent: 0, cass: true },
  "02": { percent: 80, accident: true, whole: true },
  "03": { percent: 80, accident: true, whole: true },
  "04": { percent: 80, accident: true, whole: true },
  "05": { percent: 100 },
  "06": { percent: 100 },
  "07": { percent: 75, fund: true, cass: true },
  "08": { percent: 85, fund: true, untaxed: true, whole: true },
  "09": { percent: 85, fund: true, untaxed: true },
  "12": { percent: 100 },
  "13": { percent: 75 },
  "14": { percent: 100 },
  "15": { percent: 75, fund: true, untaxed: true, whole: true },
  "16": { percent: 100 },
  "17": { percent: 85, fund: true, untaxed: true, whole: true },
  "51": { percent: 100, fund: true, whole: true },
  "91": { percent: 85, fund: true, untaxed: true },
  "92": { percent: 85, fund: true, untaxed: true }
};
var HOSPITAL = "2";
function pays(c, start, end) {
  const rule = CODES[c.code];
  const length = span(start, end);
  const percent = c.percent ?? (c.code === "01" ? length <= 7 ? 55 : length <= 14 ? 65 : 75 : rule.accident && c.emergency ? 100 : rule.percent);
  const cuts = c.issued >= "2026-02-01" && c.issued <= "2027-12-31" && !rule.whole && !c.national_programme && c.place !== HOSPITAL;
  const days = workingDays(c.from, c.to);
  const employer_days = rule.fund ? 0 : days.filter((d) => span(start, d) <= (rule.accident ? 3 : cuts ? 6 : 5)).length;
  const fund_days = days.length - employer_days;
  const cut = cuts && days.length > 0 && workingDays(start, days[0]).length === 1;
  const employer_paid_days = employer_days - (cut && employer_days > 0 ? 1 : 0);
  const fund_paid_days = fund_days - (cut && employer_days === 0 ? 1 : 0);
  const amount = (n) => Math.round(c.daily * n * percent / 100);
  return { percent, cut, employer_days, employer_paid_days, fund_days, fund_paid_days, employer_amount: amount(employer_paid_days), fund_amount: amount(fund_paid_days) };
}

// engine/actions.ts
var PER = "payroll_periods";
var ENT = "payroll_entries";
var SICK = "payroll_sick_leave";
var VOUCHERS = "payroll_meal_vouchers";
var OVERTIME = "payroll_overtime";
var EMPLOYER = "payroll_employer";
var PEOPLE = "payroll_people";
var PAGE = 500;
var FIGURES = [
  "minimum_wage",
  "untaxed_amount",
  "untaxed_income_limit",
  "cas_employee",
  "cass_employee",
  "income_tax",
  "cas_employer",
  "cas_particular",
  "cas_special",
  "cam_employer",
  "meal_voucher_value",
  "personal_deduction_base",
  "deduction_percent_1",
  "deduction_percent_2",
  "deduction_percent_3",
  "deduction_percent_4",
  "deduction_income_limit",
  "deduction_step",
  "deduction_step_percent",
  "deduction_young_age",
  "deduction_young_percent",
  "deduction_child_amount"
];
var n = (v) => Number(v ?? 0);
var cents = (v) => Math.round(v * 100) / 100;
var day = (v) => String(v ?? "").slice(0, 10);
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: "id", count: "none" });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
async function ratesOn(host, on) {
  const res = await host.collections.list("payroll_rates", {
    filter: { valid_from: { lte: on } },
    sort: "valid_from",
    order: "desc",
    limit: 1,
    count: "none"
  });
  const r = (res.records ?? [])[0];
  if (!r)
    throw new ActionRefusal(409, "no_rates", `No payroll rates are in force on ${on}. Add them under Payroll rates.`);
  return {
    ...Object.fromEntries(FIGURES.map((k) => [k, n(r[k])])),
    meal_vouchers_cass: r.meal_vouchers_cass === true,
    meal_vouchers_income_tax: r.meal_vouchers_income_tax === true
  };
}
var firstDay = (p) => monthStart(n(p.year), n(p.month));
var lastDay = (p) => monthEnd(n(p.year), n(p.month));
var periodRates = (host, p) => ratesOn(host, firstDay(p));
function personalDeduction(income, person, rates) {
  if (person.main_workplace === false)
    return { basic_deduction: 0, extra_deduction: 0 };
  const above = Math.max(0, cents(income - rates.minimum_wage));
  const within = above <= rates.deduction_income_limit;
  const scale = [
    rates.personal_deduction_base,
    rates.deduction_percent_1,
    rates.deduction_percent_2,
    rates.deduction_percent_3,
    rates.deduction_percent_4
  ];
  const percent = scale[Math.min(person.dependents ?? 0, 4)] - Math.ceil(above / rates.deduction_step) * rates.deduction_step_percent;
  const young = within && person.age != null && person.age < rates.deduction_young_age ? rates.deduction_young_percent : 0;
  const ofWage = (p) => Math.round(cents(rates.minimum_wage * p / 100));
  return {
    basic_deduction: within ? ofWage(Math.max(0, percent)) : 0,
    extra_deduction: ofWage(young) + (person.school_children ?? 0) * rates.deduction_child_amount
  };
}
var yearsBetween = (from, to) => Number(to.slice(0, 4)) - Number(from.slice(0, 4)) - (to.slice(5) < from.slice(5) ? 1 : 0);
function computeRO(input, rates) {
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
    cas_employer_rate = 0
  } = input;
  const total_gross = gross + overtime_amount + night_shift_bonus + taxable_bonuses;
  const income = total_gross + sick_taxed + (rates.meal_vouchers_income_tax ? meal_vouchers : 0);
  const { basic_deduction: basic, extra_deduction: extra } = input.no_deduction ? { basic_deduction: 0, extra_deduction: 0 } : personalDeduction(income + (input.other_income ?? 0), input, rates);
  const personal_deduction = input.personal_deduction ?? basic + extra;
  const owed = (base, rate) => whole(base * rate / 100);
  const cas_base = Math.max(0, Math.round(cents(total_gross)) - untaxed_minimum);
  const cass_salary = cas_base + sick_cass;
  const cass_base = cass_salary + (rates.meal_vouchers_cass ? Math.round(meal_vouchers) : 0);
  const cas_total = cas_base + sick_leave_amount - accident;
  const { cas_base: cas_before, cass_base: cass_before } = before;
  const cas_employee = owed(cas_before + cas_total, rates.cas_employee) - before.cas;
  const cass_employee = owed(cass_before + cass_base, rates.cass_employee) - before.cass;
  const cas_taxed = Math.min(cas_employee, owed(cas_base + sick_taxed - accident, rates.cas_employee));
  const cass_taxed = rates.meal_vouchers_income_tax ? cass_employee : Math.min(cass_employee, owed(cass_salary, rates.cass_employee));
  const taxed = cas_base + sick_taxed + (rates.meal_vouchers_income_tax ? Math.round(meal_vouchers) : 0);
  const taxable_income = Math.max(0, taxed - cas_taxed - cass_taxed - personal_deduction);
  const income_tax = owed(taxable_income, rates.income_tax);
  const net_salary = total_gross - cas_employee - cass_employee - income_tax + meal_vouchers + sick_leave_amount + untaxed_bonuses - deductions;
  const earned = before.cas_base - before.sick + cas_base;
  const raised = (base, least) => base > 0 && base < least ? least : 0;
  const difference = (base, rate, withheld) => Math.max(0, owed(base, rate) - withheld);
  const minimum_cas_base = raised(earned, minimum_cas);
  const minimum_cass_base = raised(sick_leave_amount > 0 || input.before ? earned : cass_base, minimum_cass);
  const cas_difference = minimum_cas_base ? difference(minimum_cas_base, rates.cas_employee, before.cas + cas_employee) : 0;
  const cass_difference = minimum_cass_base ? difference(minimum_cass_base, rates.cass_employee, before.cass + cass_employee) : 0;
  const cas_employer = cas_total * cas_employer_rate / 100;
  const cam = (cas_base + accident_employer) * rates.cam_employer / 100;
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
    total_employer_cost: cents(total_gross + cas_employer + cam + cas_difference + cass_difference)
  };
}
var dayHours = (weekly) => weekly >= 40 ? 8 : Math.min(7, Math.max(1, Math.round(weekly / 5)));
function terms(emp, own = {}, c) {
  return {
    employee_id: emp.id,
    employee_name: `${emp.first_name} ${emp.last_name}`,
    contract_id: c?.id ?? emp.id,
    salary: n(c?.salary ?? own.salary),
    salary_period: c?.salary_period ?? "month",
    weekly_hours: n(c?.weekly_hours ?? 40) || 40,
    national_id: own.national_id ?? "",
    hire_date: day(c?.start_date ?? emp.hire_date),
    end_date: day(c?.end_date ?? c?.ended_at ?? emp.end_date),
    contract_type: c?.contract_type ?? "",
    position_id: c?.position_id ?? emp.position_id ?? "",
    main_workplace: own.main_workplace !== false,
    dependents: n(own.dependents),
    school_children: n(own.school_children),
    birth_date: day(own.birth_date)
  };
}
async function subjects(host, from, to) {
  const contracts = await all(host, "employment_contracts", { status: { in: ["active", "suspended", "ended"] } });
  const suspensions = await all(host, "contract_suspensions", {});
  const own = new Map((await all(host, "employee_private", {})).map((p) => [p.employee_id, p]));
  const out = [];
  for (const e of await all(host, "employees", {})) {
    if (e.employment_type === "contractor")
      continue;
    const mine = contracts.filter((c) => c.employee_id === e.id);
    const here = mine.filter((c) => day(c.start_date) <= to && (!day(c.end_date ?? c.ended_at) || day(c.end_date ?? c.ended_at) >= from));
    for (const c of mine.length > 0 ? here : e.status === "active" ? [undefined] : []) {
      const t = terms(e, own.get(e.id), c);
      if (t.end_date && t.end_date < from || t.hire_date > to)
        continue;
      const off = suspensions.filter((s) => s.contract_id === c?.id).map((s) => [day(s.start_date), day(s.end_date) || to]);
      if (c?.status === "suspended" && off.length === 0)
        off.push([from, to]);
      out.push({ ...t, off });
    }
  }
  return out.sort((a, b) => a.employee_name.localeCompare(b.employee_name));
}
async function termsOf(host, employee_id) {
  const [own] = await all(host, "employee_private", { employee_id });
  const [c] = await all(host, "employment_contracts", { employee_id, status: "active" });
  return terms(await load(host, "employees", employee_id, "employee"), own, c);
}
async function openPeriod(host, id) {
  const p = await load(host, PER, id, "period");
  if (p.status !== "open" && p.status !== "calculated") {
    throw new ActionRefusal(409, "period_locked", "This period is approved or closed.");
  }
  return p;
}
var sum2 = (rows, k) => rows.reduce((s, r) => s + n(r[k]), 0);
var conditionsOf = (v) => {
  const code = String(v ?? "");
  if (code === "" || code === "normal")
    return { kind: "normal", code: null };
  if (code === "particular")
    return { kind: "particular", code: null };
  return { kind: code === "11" || code === "19" ? "particular" : "special", code };
};
async function payslips(host, p) {
  const period_id = p.id;
  const rates = await periodRates(host, p);
  const of = async (c) => all(host, c, { period_id });
  const [sick, vouchers, overtime, existing] = await Promise.all([of(SICK), of(VOUCHERS), of(OVERTIME), of(ENT)]);
  const people = new Map((await all(host, PEOPLE, {})).map((x) => [x.employee_id, x]));
  const offices = new Map((await all(host, "payroll_offices", {})).map((x) => [x.id, x]));
  const [employer] = await all(host, EMPLOYER, {});
  const mine = (rows, id) => rows.filter((r) => r.employee_id === id);
  const month = workingDays(firstDay(p), lastDay(p));
  const slips = [];
  const skipped = [];
  const persons = new Map;
  for (const s of await subjects(host, firstDay(p), lastDay(p))) {
    if (s.salary_period === "month")
      persons.set(s.employee_id, [...persons.get(s.employee_id) ?? [], s]);
    else
      skipped.push({ employee: s.employee_name, reason: `salary_period=${s.salary_period}` });
  }
  for (const [employee_id, contracts] of persons) {
    const leaves = mine(sick, employee_id);
    const ill = new Set(leaves.flatMap((l) => workingDays(day(l.from_date), day(l.to_date))));
    const timed = contracts.map((emp) => {
      const employed = month.filter((d) => d >= emp.hire_date && (!emp.end_date || d <= emp.end_date) && !ill.has(d));
      const worked = employed.filter((d) => !emp.off.some(([from, to]) => d >= from && d <= to));
      return { emp, employed, worked, full: dayHours(emp.weekly_hours) === 8 };
    });
    timed.sort((a, b) => b.emp.weekly_hours - a.emp.weekly_hours || b.worked.length - a.worked.length || a.emp.hire_date.localeCompare(b.emp.hire_date) || b.emp.salary - a.emp.salary || a.emp.contract_id.localeCompare(b.emp.contract_id));
    const withDays = timed.filter((x) => x.worked.length > 0);
    const paid = withDays.length > 0 ? withDays : leaves.length > 0 ? timed.slice(0, 1) : [];
    const first = paid[0];
    if (!first) {
      skipped.push({ employee: contracts[0].employee_name, reason: "no_days" });
      continue;
    }
    const after = (x) => x.end_date && x.end_date < first.emp.hire_date || first.emp.end_date && x.hire_date > first.emp.end_date;
    const atMain = (x) => x.emp.main_workplace && (x === first || Boolean(after(x.emp)));
    const extra = people.get(employee_id);
    const exemption = extra?.minimum_base_exemption || null;
    const conditions = conditionsOf(extra?.working_conditions).kind;
    const cas_employer_rate = conditions === "normal" ? rates.cas_employer : conditions === "particular" ? rates.cas_particular : rates.cas_special;
    const accidents = leaves.filter((l) => CODES[l.code]?.accident);
    const indemnity = (rows) => rows.reduce((t, l) => t + n(l.amount), 0);
    const fullDays = new Set(paid.filter((x) => x.full).flatMap((x) => x.worked));
    const partDays = new Set(paid.filter((x) => !x.full).flatMap((x) => x.worked.filter((d) => !fullDays.has(d)))).size;
    const parts = [];
    for (const x of paid) {
      const entry = existing.find((e) => e.contract_id === x.emp.contract_id);
      const adjs = entry ? await all(host, "payroll_adjustments", { entry_id: entry.id }) : [];
      const bonuses = (taxable) => adjs.filter((a) => a.type === "bonus" && a.taxable !== false === taxable);
      const own = (rows) => x === first ? mine(rows, employee_id) : [];
      const ot = own(overtime);
      const figures = {
        sick_leave_days: sum2(own(sick), "days"),
        sick_leave_amount: indemnity(own(sick)),
        meal_vouchers_amount: cents(own(vouchers).reduce((s, v) => s + n(v.quantity) * n(v.face_value), 0)),
        overtime_amount: cents(sum2(ot.filter((o) => !o.is_night_shift), "amount")),
        night_shift_bonus: cents(sum2(ot.filter((o) => o.is_night_shift), "amount")),
        taxable_bonuses: cents(sum2(bonuses(true), "amount")),
        untaxed_bonuses: cents(sum2(bonuses(false), "amount")),
        deductions: cents(sum2(adjs.filter((a) => a.type === "deduction" || a.type === "advance"), "amount"))
      };
      const gross = cents(x.emp.salary * x.worked.length / month.length);
      parts.push({ x, entry, figures, gross, earned: add(gross, figures.overtime_amount, figures.night_shift_bonus, figures.taxable_bonuses) });
    }
    const earned = add(...parts.map((q) => q.earned), indemnity(leaves));
    let before;
    for (const [i, { x, entry, figures, gross }] of parts.entries()) {
      const { emp, worked } = x;
      const last = i === parts.length - 1;
      const main_workplace = atMain(x);
      const free = x.full && main_workplace && cents(emp.salary) === cents(rates.minimum_wage) && earned <= rates.untaxed_income_limit;
      const least = (days) => !last || exemption || partDays === 0 ? 0 : Math.round((rates.minimum_wage - rates.untaxed_amount) * days / month.length);
      const calc = computeRO({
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
        sick_taxed: i > 0 ? 0 : indemnity(leaves.filter((l) => !CODES[l.code]?.untaxed)),
        sick_cass: i > 0 ? 0 : indemnity(leaves.filter((l) => CODES[l.code]?.cass)),
        accident: i > 0 ? 0 : indemnity(accidents),
        accident_employer: i > 0 ? 0 : sum2(accidents, "employer_amount"),
        cas_employer_rate,
        untaxed_minimum: free ? Math.round(rates.untaxed_amount * worked.length / month.length) : 0,
        minimum_cas: least(add(partDays, fullDays.size > 0 ? 0 : sum2(leaves, "days"))),
        minimum_cass: least(partDays)
      }, rates);
      const so = before ?? { cas_base: 0, cas: 0, cass_base: 0, cass: 0, sick: 0 };
      const sick = figures.sick_leave_amount - (i > 0 ? 0 : indemnity(accidents));
      const plus = (a, b) => a + b;
      before = {
        cas_base: plus(so.cas_base, plus(calc.cas_base, sick)),
        cas: plus(so.cas, calc.cas_employee),
        cass_base: plus(so.cass_base, calc.cass_base),
        cass: plus(so.cass, calc.cass_employee),
        sick: plus(so.sick, sick)
      };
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
        working_conditions: extra?.working_conditions || "normal",
        office_tax_id: offices.get(extra?.office_id)?.tax_id ?? null,
        health_house: extra?.health_house || employer?.health_house || null,
        dependents: emp.dependents,
        child_deduction: i > 0 ? 0 : Math.min(calc.extra_deduction, emp.school_children * rates.deduction_child_amount),
        cas_employee_rate: rates.cas_employee,
        cass_employee_rate: rates.cass_employee,
        income_tax_rate: rates.income_tax,
        cas_employer_rate,
        cam_rate: rates.cam_employer,
        meal_vouchers_cass: rates.meal_vouchers_cass,
        meal_vouchers_income_tax: rates.meal_vouchers_income_tax
      };
      slips.push({ employee_id, contract_id: emp.contract_id, entry, row });
    }
  }
  const kept = new Set(slips.map((s) => s.entry?.id));
  skipped.sort((a, b) => a.employee.localeCompare(b.employee));
  return { slips, skipped, gone: existing.filter((e) => !kept.has(e.id)) };
}
var generatePayroll = async (input, host) => {
  const { period_id } = input;
  const p = await openPeriod(host, period_id);
  const { slips, skipped, gone } = await payslips(host, p);
  for (const e of gone)
    await host.collections.delete(ENT, e.id);
  for (const { employee_id, contract_id, entry, row } of slips) {
    if (entry)
      await host.collections.update(ENT, entry.id, row, { expect: { status: ["draft"] } });
    else
      await host.collections.insert(ENT, { ...row, period_id, employee_id, contract_id });
  }
  await host.collections.update(PER, period_id, { status: "calculated" }, { expect: { status: [p.status] } });
  return { generated: slips.length, skipped };
};
var isCurrent = (entry, row) => entry !== undefined && Object.entries(row).every(([k, v]) => {
  if (typeof v === "number")
    return cents(n(entry[k])) === cents(v);
  return (k.endsWith("_on") && entry[k] ? day(entry[k]) : entry[k] ?? null) === v;
});
async function advance(host, id, from, to, stamp, entries) {
  const p = await load(host, PER, id, "period");
  if (p.status !== from)
    throw new ActionRefusal(409, "period_not_ready", `Only a ${from} period can become ${to}.`);
  for (const e of await all(host, ENT, { period_id: id, status: entries[0] })) {
    await host.collections.update(ENT, e.id, entries[1]);
  }
  return host.collections.update(PER, id, { status: to, [stamp]: new Date().toISOString() }, { expect: { status: [from] } });
}
var approvePeriod = async (input, host) => {
  const { id } = input;
  const p = await load(host, PER, id, "period");
  if (p.status === "calculated") {
    const { slips, gone } = await payslips(host, p);
    const old = [...slips.filter(({ entry, row }) => !isCurrent(entry, row)).map(({ row }) => row), ...gone];
    if (old.length > 0) {
      const names = old.map((row) => row.employee_name).join(", ");
      throw new ActionRefusal(409, "payslips_out_of_date", `Something changed since the payslips were computed (${names}). Generate them again, then approve.`);
    }
  }
  return advance(host, id, "calculated", "approved", "approved_at", ["draft", { status: "approved" }]);
};
var payPeriod = async (input, host) => advance(host, input.id, "approved", "closed", "paid_at", [
  "approved",
  { paid_at: new Date().toISOString() }
]);
var certificate = (r) => ({
  from: day(r.from_date),
  to: day(r.to_date),
  issued: day(r.issued_on),
  code: r.code,
  place: r.place,
  national_programme: r.national_programme === true,
  emergency: Boolean(r.emergency_code),
  percent: r.own_percent == null ? null : n(r.own_percent),
  daily: n(r.daily_income)
});
async function illness(host, c) {
  const first = c.initial_number ? [c.initial_series, c.initial_number] : [c.series, c.number];
  const all_ = await all(host, SICK, { employee_id: c.employee_id });
  return all_.filter((r) => r.series === first[0] && r.number === first[1] || r.initial_series === first[0] && r.initial_number === first[1]).sort((a, b) => day(a.from_date).localeCompare(day(b.from_date)));
}
async function price(host, period_id, rows) {
  if (rows.length === 0)
    return;
  const start = day(rows[0].initial_from) || day(rows[0].from_date);
  const here = rows.filter((r) => r.period_id === period_id);
  const last = here.at(-1);
  if (!last)
    return;
  const end = day(last.to_date);
  const earlier = rows.filter((r) => r.period_id !== period_id && day(r.from_date) < day(last.from_date));
  const owed = { employer: 0, fund: 0 };
  for (const r of earlier) {
    if (r.code !== "01")
      continue;
    const now = pays(certificate(r), start, end);
    owed.employer = add(owed.employer, now.employer_amount, -n(r.employer_amount), -n(r.previous_employer));
    owed.fund = add(owed.fund, now.fund_amount, -n(r.fund_amount), -n(r.previous_fund));
  }
  for (const [i, r] of here.entries()) {
    const now = pays(certificate(r), start, end);
    const previous = i === 0 && r.code === "01" ? owed : { employer: 0, fund: 0 };
    await host.collections.update(SICK, r.id, {
      ...now,
      days: add(now.employer_days, now.fund_days),
      previous_employer: previous.employer,
      previous_fund: previous.fund,
      amount: add(now.employer_amount, now.fund_amount, previous.employer, previous.fund)
    });
  }
}
async function lastSixMonths(host, p, employee_id, limit) {
  const index = (x) => n(x.year) * 12 + n(x.month);
  const before = (await all(host, PER, {})).filter((x) => index(x) < index(p) && index(x) >= index(p) - 6);
  const ids = new Set(before.map((x) => x.id));
  const entries = (await all(host, ENT, { employee_id })).filter((e) => ids.has(e.period_id));
  const months = [...ids].map((id) => entries.filter((e) => e.period_id === id)).filter((of) => of.length > 0);
  if (months.length !== 6)
    return null;
  const monthly = (e) => n(e.gross_salary) + n(e.overtime_amount) + n(e.night_shift_bonus) + n(e.taxable_bonuses) + n(e.sick_leave_amount);
  return {
    income: Math.round(months.reduce((t, of) => t + Math.min(of.reduce((m, e) => m + monthly(e), 0), limit), 0)),
    income_days: months.reduce((t, of) => t + Math.min(sum2(of, "worked_days") + sum2(of, "sick_leave_days"), n(of[0].month_days) || Infinity), 0)
  };
}
var recordSickLeave = async (input, host) => {
  const d = input;
  const p = await openPeriod(host, d.period_id);
  if (d.from_date > d.to_date || d.from_date < firstDay(p) || d.to_date > lastDay(p)) {
    throw new ActionRefusal(400, "dates_outside_period", "A certificate begins and ends in the month it is declared in.");
  }
  if (["09", "91", "92", "17"].includes(d.code) && !d.patient_id) {
    throw new ActionRefusal(400, "patient_required", "This code needs the personal number of the child or patient cared for.");
  }
  const accident = CODES[d.code]?.accident === true;
  if (!accident && d.code === "06" !== Boolean(d.emergency_code) || ["05", "51"].includes(d.code) !== Boolean(d.contagious_code)) {
    throw new ActionRefusal(400, "illness_code", "Code 06 needs the emergency code (02 to 04 may have it), 05 and 51 the code of the infectious disease, the others neither.");
  }
  if (n(d.contagious_code) > (d.code === "51" ? 25 : 36))
    throw new ActionRefusal(400, "illness_code", "The list of these infectious diseases has no such code.");
  const known = await all(host, SICK, { employee_id: d.employee_id });
  if (known.some((r) => r.series === d.series && r.number === d.number))
    throw new ActionRefusal(409, "already_recorded", "This certificate is recorded already.");
  if (known.some((r) => day(r.from_date) <= d.to_date && day(r.to_date) >= d.from_date)) {
    throw new ActionRefusal(409, "certificate_overlaps", "Another certificate covers some of these days.");
  }
  const first = d.initial_number ? known.find((r) => r.series === d.initial_series && r.number === d.initial_number) : undefined;
  const initial_from = first ? day(first.initial_from) || day(first.from_date) : d.initial_from;
  if (d.initial_number && (!initial_from || !d.initial_series)) {
    throw new ActionRefusal(400, "initial_from_required", "Give the series and the first day of the certificate this one continues: it is not recorded here.");
  }
  const { income, income_days, percent, ...given } = d;
  const rates = await periodRates(host, p);
  const limit = accident ? Infinity : 12 * rates.minimum_wage;
  const base = income !== undefined && income_days !== undefined ? { income: Math.min(n(income), 6 * limit), income_days: n(income_days) } : first ? { income: n(first.income), income_days: n(first.income_days) } : await lastSixMonths(host, p, d.employee_id, limit);
  if (!base) {
    throw new ActionRefusal(409, "income_required", "The last six months are not all in Payroll: give the income and the days of those months.");
  }
  const { employee_name } = await termsOf(host, d.employee_id);
  const row = await host.collections.insert(SICK, {
    ...given,
    ...base,
    initial_from: d.initial_number ? initial_from : null,
    own_percent: percent ?? null,
    employee_name,
    daily_income: base.income_days > 0 ? cents(base.income / base.income_days) : 0
  });
  await price(host, d.period_id, await illness(host, row));
  return load(host, SICK, row.id, "certificate");
};
var removeSickLeave = async (input, host) => {
  const { id } = input;
  const row = await load(host, SICK, id, "certificate");
  await openPeriod(host, row.period_id);
  await host.collections.delete(SICK, id);
  await price(host, row.period_id, await illness(host, row));
  return { removed: id };
};
var recordOvertime = async (input, host) => {
  const d = input;
  await openPeriod(host, d.period_id);
  const t = await termsOf(host, d.employee_id);
  const mult = d.rate_multiplier ?? 1.75;
  const hourly = t.salary / (t.weekly_hours * 52 / 12);
  return host.collections.insert(OVERTIME, { ...d, employee_name: t.employee_name, rate_multiplier: mult, amount: cents(hourly * d.hours * mult) });
};
var recordMealVouchers = async (input, host) => {
  const d = input;
  const rates = await periodRates(host, await openPeriod(host, d.period_id));
  const { employee_name } = await termsOf(host, d.employee_id);
  const row = { ...d, employee_name, face_value: d.face_value ?? rates.meal_voucher_value };
  const [had] = await all(host, VOUCHERS, { period_id: d.period_id, employee_id: d.employee_id });
  return had ? host.collections.update(VOUCHERS, had.id, row) : host.collections.insert(VOUCHERS, row);
};
var recordAdjustment = async (input, host) => {
  const { tax_free, ...d } = input;
  const entry = await load(host, ENT, d.entry_id, "payslip");
  await openPeriod(host, entry.period_id);
  return host.collections.insert("payroll_adjustments", {
    ...d,
    taxable: !tax_free,
    period_id: entry.period_id,
    employee_name: entry.employee_name
  });
};
var remove = (collection) => async (input, host) => {
  const { id } = input;
  const row = await load(host, collection, id, "row");
  await openPeriod(host, row.period_id);
  await host.collections.delete(collection, id);
  return { removed: id };
};
var text = (v) => String(v ?? "").trim();
var leaveOf = (l) => ({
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
  diagnosis: l.code === "15" ? "RM" : text(l.diagnosis),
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
  previous_fund: n(l.previous_fund)
});
var downloadD112 = async (input, host) => {
  const { period_id, rectifies } = input;
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const p = await load(host, PER, period_id, "period");
  if (p.status !== "approved" && p.status !== "closed")
    throw new ActionRefusal(409, "period_not_ready", "Approve the period first: the declaration is made of what was approved.");
  if (firstDay(p) < "2026-07-01")
    throw new ActionRefusal(409, "form_too_old", "The form is the one in use from July 2026.");
  const [e] = await all(host, EMPLOYER, {});
  const tax_id = text(e?.tax_id).replace(/^RO/i, "").replace(/\s/g, "");
  const missing = ["name", "address", "caen", "health_house", "last_name", "first_name", "role"].filter((k) => !text(e?.[k]));
  if (!/^[1-9]\d{1,12}$/.test(tax_id))
    missing.unshift("tax_id");
  if (missing.length > 0)
    throw new ActionRefusal(409, "employer_details_missing", `Fill in the employer's details for declaration 112: ${missing.join(", ")}.`);
  const entries = (await all(host, ENT, { period_id })).sort((a, b) => text(a.employee_name).localeCompare(text(b.employee_name)));
  if (entries.length === 0)
    throw new ActionRefusal(409, "no_payslips", "This period has no payslips.");
  const own = new Map((await all(host, "employee_private", {})).map((r) => [r.employee_id, r]));
  const people = new Map((await all(host, "employees", {})).map((r) => [r.id, r]));
  const sick = await all(host, SICK, { period_id });
  const refuse = (code, why, rows) => {
    if (rows.length > 0)
      throw new ActionRefusal(409, code, `${why}: ${rows.map((r) => r.employee_name).join(", ")}.`);
  };
  refuse("national_id_missing", "The personal number (CNP) is missing or wrong", entries.filter((r) => !validCnp(text(own.get(r.employee_id)?.national_id))));
  refuse("rates_not_declarable", "Declaration 112 is made at 25% CAS, 10% CASS, 10% tax and 2.25% CAM, and 4% or 8% of the employer's for particular or special conditions; these payslips have other rates", entries.filter((r) => n(r.cas_employee_rate) !== 25 || n(r.cass_employee_rate) !== 10 || n(r.income_tax_rate) !== 10 || n(r.cam_rate) !== 2.25 || n(r.cas_employer_rate) !== { normal: 0, particular: 4, special: 8 }[conditionsOf(r.working_conditions).kind]));
  const bearer = new Map;
  for (const r of entries)
    if (n(r.sick_leave_days) > n(bearer.get(r.employee_id)?.sick_leave_days ?? -1))
      bearer.set(r.employee_id, r);
  const slips = entries.map((r) => {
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
      office: text(r.office_tax_id).replace(/\D/g, "") || null,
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
      accidents: papers.filter((l) => CODES[l.code]?.accident)
    };
  });
  const employer = { ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, text(v)])), tax_id };
  const file_content = d112Xml(employer, { year: n(p.year), month: n(p.month) }, slips, rectifies === true);
  await host.collections.insert("payroll_exports", { period_id, type: "d112", file_content });
  const stored = await host.files.put(new TextEncoder().encode(file_content), { contentType: "application/xml" });
  return { file: stored.id };
};
function validCnp(cnp) {
  if (!/^[1-9]\d{12}$/.test(cnp))
    return false;
  const control = [..."279146358279"].reduce((t, w, i) => t + Number(w) * Number(cnp[i]), 0) % 11;
  return (control === 10 ? 1 : control) === Number(cnp[12]);
}
var csv = (v) => {
  const raw = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};
var exportRevisal = async (_input, host) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = (await subjects(host, today, today)).map((e) => {
    const cut = e.employee_name.lastIndexOf(" ");
    const first = cut === -1 ? e.employee_name : e.employee_name.slice(0, cut);
    const last = cut === -1 ? "" : e.employee_name.slice(cut + 1);
    return [e.national_id, last, first, day(e.hire_date), e.position_id, e.salary, e.contract_type, day(e.end_date)].map(csv).join(",");
  });
  const file_content = ["CNP,Nume,Prenume,DataAngajare,FunctieId,Salariu,ContractTip,DataSfarsit", ...rows].join(`
`);
  return host.collections.insert("payroll_exports", { type: "revisal", file_content });
};
var simulate = async (input, host) => {
  const { date, ...d } = input;
  const rates = await ratesOn(host, date ?? new Date().toISOString().slice(0, 10));
  const gross = d.gross_salary;
  const earned = gross + (d.overtime_amount ?? 0) + (d.night_shift_bonus ?? 0) + (d.taxable_bonuses ?? 0);
  const untaxed_minimum = cents(gross) === cents(rates.minimum_wage) && earned <= rates.untaxed_income_limit ? rates.untaxed_amount : 0;
  return { ...computeRO({ ...d, gross, untaxed_minimum }, rates), rates };
};
var payrollActions = {
  generatePayroll,
  approvePeriod,
  payPeriod,
  recordSickLeave,
  recordOvertime,
  recordMealVouchers,
  recordAdjustment,
  removeAdjustment: remove("payroll_adjustments"),
  removeSickLeave,
  removeOvertime: remove(OVERTIME),
  removeMealVouchers: remove(VOUCHERS),
  downloadD112,
  exportRevisal,
  simulate
};

// engine/index.ts
var extension = {
  name: "hr/payroll",
  category: "hr",
  mountStrategy: "subapp",
  actions: payrollActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
