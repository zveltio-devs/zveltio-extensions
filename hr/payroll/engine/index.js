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
// engine/actions.ts
var PER = "payroll_periods";
var ENT = "payroll_entries";
var SICK = "payroll_sick_leave";
var VOUCHERS = "payroll_meal_vouchers";
var OVERTIME = "payroll_overtime";
var PAGE = 500;
var FIGURES = [
  "minimum_wage",
  "cas_employee",
  "cass_employee",
  "income_tax",
  "cas_employer",
  "cam_employer",
  "sick_leave_rate",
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
var WORKING_DAYS = 21.75;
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
var firstDay = (p) => `${p.year}-${String(p.month).padStart(2, "0")}-01`;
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
    meal_vouchers = 0,
    overtime_amount = 0,
    night_shift_bonus = 0,
    taxable_bonuses = 0,
    untaxed_bonuses = 0,
    deductions = 0
  } = input;
  const total_gross = gross + overtime_amount + night_shift_bonus + taxable_bonuses;
  const income = total_gross + (rates.meal_vouchers_income_tax ? meal_vouchers : 0);
  const { basic_deduction: basic, extra_deduction: extra } = personalDeduction(income, input, rates);
  const personal_deduction = input.personal_deduction ?? basic + extra;
  const pct = (base, rate) => base * rate / 100;
  const cas_employee = pct(total_gross, rates.cas_employee);
  const cass_salary = pct(total_gross, rates.cass_employee);
  const cass_vouchers = rates.meal_vouchers_cass ? pct(meal_vouchers, rates.cass_employee) : 0;
  const cass_employee = cass_salary + cass_vouchers;
  const taxed_vouchers = rates.meal_vouchers_income_tax ? meal_vouchers - cass_vouchers : 0;
  const taxable_income = Math.max(0, total_gross - cas_employee - cass_salary + taxed_vouchers - personal_deduction);
  const income_tax = pct(taxable_income, rates.income_tax);
  const net_salary = total_gross - cas_employee - cass_employee - income_tax + meal_vouchers + sick_leave_amount + untaxed_bonuses - deductions;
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
    total_employer_cost: cents(total_gross + cas_employer + cam)
  };
}
async function terms(host, emp, own = {}) {
  const [c] = await all(host, "employment_contracts", { employee_id: emp.id, status: "active" });
  return {
    employee_id: emp.id,
    employee_name: `${emp.first_name} ${emp.last_name}`,
    salary: n(c?.salary ?? own.salary),
    salary_period: c?.salary_period ?? "month",
    weekly_hours: n(c?.weekly_hours ?? 40) || 40,
    national_id: own.national_id ?? "",
    hire_date: c?.start_date ?? emp.hire_date ?? "",
    end_date: c?.end_date ?? emp.end_date ?? "",
    contract_type: c?.contract_type ?? "",
    position_id: c?.position_id ?? emp.position_id ?? "",
    main_workplace: own.main_workplace !== false,
    dependents: n(own.dependents),
    school_children: n(own.school_children),
    birth_date: day(own.birth_date)
  };
}
async function subjects(host) {
  const suspended = new Set((await all(host, "employment_contracts", { status: "suspended" })).map((c) => c.employee_id));
  const own = new Map((await all(host, "employee_private", {})).map((p) => [p.employee_id, p]));
  const out = [];
  for (const e of await all(host, "employees", { status: "active" })) {
    if (e.employment_type === "contractor" || suspended.has(e.id))
      continue;
    out.push(await terms(host, e, own.get(e.id)));
  }
  return out.sort((a, b) => a.employee_name.localeCompare(b.employee_name));
}
async function termsOf(host, employee_id) {
  const [own] = await all(host, "employee_private", { employee_id });
  return terms(host, await load(host, "employees", employee_id, "employee"), own);
}
async function openPeriod(host, id) {
  const p = await load(host, PER, id, "period");
  if (p.status !== "open" && p.status !== "calculated") {
    throw new ActionRefusal(409, "period_locked", "This period is approved or closed.");
  }
  return p;
}
var sum = (rows, k) => rows.reduce((s, r) => s + n(r[k]), 0);
async function payslips(host, p) {
  const period_id = p.id;
  const rates = await periodRates(host, p);
  const of = async (c) => all(host, c, { period_id });
  const [sick, vouchers, overtime, existing] = await Promise.all([
    of(SICK),
    of(VOUCHERS),
    of(OVERTIME),
    of(ENT)
  ]);
  const mine = (rows, id) => rows.filter((r) => r.employee_id === id);
  const slips = [];
  const skipped = [];
  for (const emp of await subjects(host)) {
    if (emp.salary_period !== "month") {
      skipped.push({ employee: emp.employee_name, reason: `salary_period=${emp.salary_period}` });
      continue;
    }
    const entry = existing.find((e) => e.employee_id === emp.employee_id);
    const adjs = entry ? await all(host, "payroll_adjustments", { entry_id: entry.id }) : [];
    const bonuses = (taxable) => adjs.filter((a) => a.type === "bonus" && a.taxable !== false === taxable);
    const ot = mine(overtime, emp.employee_id);
    const figures = {
      sick_leave_days: sum(mine(sick, emp.employee_id), "days"),
      sick_leave_amount: cents(sum(mine(sick, emp.employee_id), "amount")),
      meal_vouchers_amount: cents(mine(vouchers, emp.employee_id).reduce((s, v) => s + n(v.quantity) * n(v.face_value), 0)),
      overtime_amount: cents(sum(ot.filter((o) => !o.is_night_shift), "amount")),
      night_shift_bonus: cents(sum(ot.filter((o) => o.is_night_shift), "amount")),
      taxable_bonuses: cents(sum(bonuses(true), "amount")),
      untaxed_bonuses: cents(sum(bonuses(false), "amount")),
      deductions: cents(sum(adjs.filter((a) => a.type === "deduction" || a.type === "advance"), "amount"))
    };
    const gross = cents(Math.max(0, emp.salary - emp.salary / WORKING_DAYS * figures.sick_leave_days));
    const person = {
      main_workplace: emp.main_workplace,
      dependents: emp.dependents,
      school_children: emp.school_children,
      age: emp.birth_date ? yearsBetween(emp.birth_date, firstDay(p)) : null
    };
    const calc = computeRO({ gross, ...figures, ...person, meal_vouchers: figures.meal_vouchers_amount }, rates);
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
      meal_vouchers_income_tax: rates.meal_vouchers_income_tax
    };
    slips.push({ employee_id: emp.employee_id, entry, row });
  }
  return { slips, skipped };
}
var generatePayroll = async (input, host) => {
  const { period_id } = input;
  const p = await openPeriod(host, period_id);
  const { slips, skipped } = await payslips(host, p);
  for (const { employee_id, entry, row } of slips) {
    if (entry)
      await host.collections.update(ENT, entry.id, row, { expect: { status: ["draft"] } });
    else
      await host.collections.insert(ENT, { ...row, period_id, employee_id });
  }
  await host.collections.update(PER, period_id, { status: "calculated" }, { expect: { status: [p.status] } });
  return { generated: slips.length, skipped };
};
var isCurrent = (entry, row) => entry !== undefined && Object.entries(row).every(([k, v]) => typeof v === "number" ? cents(n(entry[k])) === cents(v) : entry[k] === v);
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
    const old = (await payslips(host, p)).slips.filter(({ entry, row }) => !isCurrent(entry, row));
    if (old.length > 0) {
      const names = old.map(({ row }) => row.employee_name).join(", ");
      throw new ActionRefusal(409, "payslips_out_of_date", `Something changed since the payslips were computed (${names}). Generate them again, then approve.`);
    }
  }
  return advance(host, id, "calculated", "approved", "approved_at", ["draft", { status: "approved" }]);
};
var payPeriod = async (input, host) => advance(host, input.id, "approved", "closed", "paid_at", [
  "approved",
  { paid_at: new Date().toISOString() }
]);
var recordSickLeave = async (input, host) => {
  const d = input;
  const rates = await periodRates(host, await openPeriod(host, d.period_id));
  const t = await termsOf(host, d.employee_id);
  return host.collections.insert(SICK, { ...d, employee_name: t.employee_name, amount: cents(t.salary / WORKING_DAYS * d.days * rates.sick_leave_rate / 100) });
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
var xml = (v) => String(v ?? "").replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
var exportD112 = async (input, host) => {
  const { period_id } = input;
  const p = await load(host, PER, period_id, "period");
  const own = new Map((await all(host, "employee_private", {})).map((r) => [r.employee_id, r]));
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
    <PerioadaRaportare>${p.year}-${String(p.month).padStart(2, "0")}</PerioadaRaportare>
    <TipDeclaratie>N</TipDeclaratie>
  </Antet>
  <Declaranti>${lines.join("")}
  </Declaranti>
</D112>`;
  return host.collections.insert("payroll_exports", { period_id, type: "d112", file_content });
};
var csv = (v) => {
  const raw = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^[+-]?\d+(\.\d+)?$/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};
var exportRevisal = async (_input, host) => {
  const rows = (await subjects(host)).map((e) => {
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
  return { ...computeRO({ ...d, gross: d.gross_salary }, rates), rates };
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
  removeSickLeave: remove(SICK),
  removeOvertime: remove(OVERTIME),
  removeMealVouchers: remove(VOUCHERS),
  exportD112,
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
