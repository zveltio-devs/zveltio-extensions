# Changelog

## 4.1.3 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 4.1.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 4.1.1 (2026-12-28)

- docs: the README says that **Accounting** 4.9.0 can post an approved month

## 4.1.0 (2026-12-28)

- feat: every contract of a person in the month has its payslip. One after the other they are one workplace, one beside the other the second is not the main one; the deduction is given once, and contributions are rounded and compared with the minimum wage for the person. Until now only the newest contract was paid
- feat: particular and special working conditions (`payroll_people.working_conditions`), with the employer's 4% or 8% CAS. The rates have `cas_particular` and `cas_special` beside `cas_employer`, which is now for normal conditions
- feat: secondary offices with their own tax code (`payroll_offices`): their people's income tax is declared on them
- feat: work accidents and occupational diseases that the pension house confirmed (codes 02, 03, 04): 80% of the average, or 100% for an emergency; the employer bears the first three days, the pension fund the rest. They owe the income tax, and CAM on the employer's part
- all of these are in declaration 112, and ANAF's validator accepts it

## 4.0.2 (2026-12-27)

- requires engine 3.0.0-beta.154. On an engine before it, with Valkey, a list inside an action could miss a record the same action had just written: a medical certificate could be recorded without its amounts. Certificates recorded with no amount are to be removed and recorded again

## 4.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 4.0.0 (2026-12-27)

- feat!: declaration 112 is the file ANAF takes (schema v7, in use from July 2026), made from an approved period and downloaded from its page. `exportD112`, whose XML no declaration used, is gone; `downloadD112` replaces it. Nothing is sent: a person files it
- feat!: contributions, their bases and the income tax are whole lei, as they are declared, so a payslip withholds what the declaration says
- feat!: a sick leave is the medical certificate, with its series, number, code and dates. `recordSickLeave` works out the working days, who bears them, the percentage and the day not paid since February 2026; `days` alone is no longer taken. A longer illness raises the earlier certificates, and the difference for an earlier month is paid in this one. The rate `sick_leave_rate` is gone
- feat: the 200 lei of the minimum wage that owe nothing (`untaxed_amount`, up to `untaxed_income_limit`), for the part of the month worked. The rates must be entered again each time the law changes them
- feat: part-time contributions are raised to the minimum wage at the employer's cost, unless the person is excepted (`payroll_people`)
- feat: the salary follows the working days between hiring and leaving, less the days on which the contract is suspended; who has no day in the month gets no payslip, and a payslip left from before is taken out
- feat: `payroll_employer`, what the declaration says of the employer, and `payroll_people`, what it asks of a person: health insurance house, pensioner, exception from the minimum base

## 3.0.1 (2026-12-27)

- the Revisal CSV says before it is made that Revisal closed on 1 January 2026 and that REGES-Online does not take the file

## 3.0.0 (2026-12-26)

- feat!: payroll is readable by administrators only, until they give a role access: payslips, periods, rates, adjustments, sick leave, overtime, meal vouchers and exports get no default access (`defaultGrants: false`), and neither do their actions. Any member of the company could read everyone's payslips and run the payroll
- feat!: the salary, the identity number and what the personal deduction depends on are read from `employee_private`, so `hr/employees` 3.0.0 is required. Whoever runs the payroll needs read access to it, to `employees` and to `employment_contracts`; without it the action is refused, never computed on zeros

## 2.3.0 (2026-12-25)

- fix: what an approved or paid period was computed from can no longer be deleted, nor its payslips edited: the payslip stayed and nothing said why it had that figure. Payslips, adjustments, sick leave, overtime and meal vouchers are written only by the actions (`writtenBy: "actions"`), and so are a period's status and its approval and payment times: a period could be approved with payslips out of date by editing its status
- feat: `removeAdjustment`, `removeSickLeave`, `removeOvertime` and `removeMealVouchers` take out a row while the period is open or calculated; the Delete buttons of a period use them
- fix: the adjustment type `other` is gone: no payslip counted it, and no action could record it

## 2.2.2 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.2.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.2.0 (2026-12-25)

- feat: a period opens on its own page in Studio: its payslips, and the sick leave, overtime, meal vouchers, bonuses and deductions recorded for it, which until now only the API could record. Each can be deleted and recorded again
- feat: actions `recordMealVouchers` (one row an employee, said again it replaces the first) and `recordAdjustment` (`tax_free` for a bonus free of contributions and tax); both refuse an approved period. The value of a voucher is `payroll_rates.meal_voucher_value`, by date like the other rates
- fix: a period could be approved with payslips computed before the last sick leave, bonus or salary change, which then went unpaid. `approvePeriod` answers 409 `payslips_out_of_date` and names the people; generate again, then approve
- fix: a bonus marked as not taxable (`payroll_adjustments.taxable`) was taxed like the others. It is paid as it is, in `payroll_entries.untaxed_bonuses`
- fix: the Revisal button says CSV, which is what it writes

## 2.1.0 (2026-12-25)

- feat: what the law sets is typed in Studio, in the new tab Payroll rates, and each set applies from a date (`payroll_rates.valid_from`). A period is paid at the rates in force on its first day, so a change made for next year leaves this year's payslips as they are; until now the row edited last applied to every period
- feat: `payroll_rates` also holds the sick leave percentage (`sick_leave_rate`) and whether meal vouchers count for CASS and are taxed; each payslip keeps the values it was computed with
- feat!: `personal_deduction_base` is the percentage without dependents, no longer an amount. Rates are percentages (`25`, `2.25`), not fractions, here and on the payslips. Without rates in force, `generatePayroll`, `recordSickLeave` and `simulate` answer 409 `no_rates`: figures written in the code are no longer used in silence. A `payroll_rates` row made before this version has no date and holds fractions: delete it before the update, which otherwise stops and changes nothing. `simulate` takes a `date`
- feat: the personal deduction is computed as art. 77 of the Fiscal Code has it, not one figure for everybody: a percentage of the minimum wage by dependents, which falls as the income rises and ends 2,000 lei above that wage, plus the additional ones for the young and for children in school. The minimum wage, the percentages, the steps, the limit, the age and the amounts are fields of `payroll_rates`; what depends on the person is on the employee (`hr/employees` 2.4.0)
- fix: a new row starts from today's law: the employer pays no CAS (4% is for particular working conditions only), and meal vouchers owe 10% CASS and 10% income tax.
- feat: the payroll screen is a view with two tabs, periods with their payslips and the rates; a period offers only the steps its status allows
- fix: the payslip columns no longer name a rate in their titles ("CAS 25%")

## 2.0.2 (2026-12-24)

- fix: a payslip no longer pays the days on sick leave twice. The indemnity was added to a full month's salary; the salary now leaves out `salary / 21.75` for each of those working days
- fix: the Revisal export writes dates as `2026-01-05`, not as a timestamp, the job position's id under `FunctieId` (it was the contract's id) and the contract type under `ContractTip` (it was the salary period)

## 2.0.1 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.0.0 (2026-10-30)

- feat!: periods, payslips, adjustments, sick leave, meal vouchers, overtime, rates and exports are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/hr/payroll/*` routes are gone — plain reads and edits (periods, rates, meal vouchers, adjustments) go through `/api/data/<collection>`; the rest is the actions `generatePayroll`, `approvePeriod`, `payPeriod`, `recordSickLeave`, `recordOvertime`, `exportD112`, `exportRevisal` and `simulate` (`POST /ext/hr/payroll/actions/<name>`)
- feat!: who may approve or pay a period is the engine's rules on these collections; the `payroll:approve`/`payroll:pay` verbs and the `hr/employees.employment` service calls are gone; terms are read from `hr/employees`' `employees` and `employment_contracts`
- feat!: D112 and Revisal exports are stored in `payroll_exports` and read through the data API instead of being downloaded; `/stats`, period totals, `other_benefits` and the employer CASS columns (always 0) are gone
- fix: `generatePayroll` recomputes a calculated period's drafts, so adjustments (which hang off an entry) count; before, a period was generated once and adjustments never reached the payslip
- fix: names in the D112 XML are escaped; a period moves only open → calculated → approved → closed (transition rule)
- requires engine 3.0.0-beta.92 and `hr/employees` 2.0.0

## 1.1.15 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.1.14 (2026-10-21)

- fix(extensions): scope natural-key lookups and writes to the own tenant (#250)

## 1.1.13 (2026-10-21)

- fix(extensions): read and write the own tenant's config row, not the caller's read reach (#249)

## 1.1.12 (2026-10-08)

- fix: type the ctx.internals call sites that had been reaching through `any` (#140)
- feat: first-party services move into their extension's namespace (#206)

## 1.1.11 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.1.10 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.1.9 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.1.8 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.1.7 (2026-08-25)

- fix: `return` dintr-o tranzacție COMITE — patru locuri unde greșisem

## 1.1.6 (2026-08-25)

- fix(payroll): rularea, aprobarea și plata sunt tot-sau-nimic

## 1.1.5 (2026-08-21)

- fix(payroll): a backtick in an SQL comment broke every engine PR (#41)

## 1.1.4 (2026-08-21)

- fix: four defects a second reviewer found — payroll, helpdesk, inventory, graphql (#40)

## 1.1.3 (2026-08-19)

- fix(payroll,invoicing): a database error paid people at the wrong rates

## 1.1.2 (2026-08-12)

- fix: every SDUI create form now posts what its API accepts

## 1.1.1 (2026-08-11)

- fix(payroll): answer 503 when hr/employees is absent, instead of throwing

## 1.1.0 (2026-08-11)

- refactor(payroll): read employment from the module that owns it

## 1.0.2 (2026-08-11)

- fix(accounting,pos,invoicing,payroll): routes that decide, behind no question

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate hr/payroll to declarative master-detail schema
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- fix(security): CSV cells cannot execute; harness gets real host crypto
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(manifests): declare which resources are confidential
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(extensions): user ids in uuid columns, and two things a used database hid
- feat(payroll): statutory rates become data, and a payslip records what it used

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
