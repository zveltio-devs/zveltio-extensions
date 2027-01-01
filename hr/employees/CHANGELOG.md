# Changelog

## 5.0.2 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 5.0.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 5.0.0 (2026-12-26)

- feat: `importEmployees` hires everybody in a CSV file, or nobody and names every row to correct. A column is the field's name or its label in any of the nine languages; departments and positions that do not exist are made, and a manager is an e-mail or an employee number. Only who may hire may import
- feat!: departments, positions and review cycles are changed by administrators and HR only, through the new `add…` and `edit…` actions; any colleague could. Colleagues still read them
- feat!: a position's lowest and highest salary were readable by every colleague. They move to `position_pay`, which has no default access, with a "Salary ranges" tab. An installed 4.x cannot be upgraded in place, because the engine does not drop a field an extension stops declaring

## 4.0.0 (2026-12-26)

- feat!: only administrators add, change and terminate employees, until a role is given access to `employee_private`. Any member of the company could terminate a colleague. Employees are written only by the actions (`writtenBy: "actions"`), so a plain edit through the data API answers 409; colleagues still read name, contact, department and dates
- feat: `editEmployee` changes an employee's details and opens with the stored ones; it replaces the edit form
- feat: `removeEmployee` deletes one recorded by mistake; one who had a contract is terminated instead. `removeDepartment` and `removePosition` replace the plain deletes, which would change employees behind the actions' back
- docs: README with what each person sees and how to set up an HR role

## 3.0.0 (2026-12-26)

- feat!: what is private about an employee is readable by administrators only, until they give a role access. The salary, currency, identity and tax numbers, bank account, address, date of birth, gender, notes and what the personal deduction depends on leave `employees` for a new collection, `employee_private`, one row per employee; name, e-mail, phone, department, position and dates stay where colleagues read them. Any member of the company could read all of it
- feat!: contracts, amendments, suspensions, salary history, reviews, documents, benefits and emergency contacts get no default access either (`defaultGrants: false`), and neither do the actions gated on them
- feat: the employee's page has a "Personal and pay details" panel, which replaces the separate deduction form. The salary and its currency there are written only by the actions, so every figure has its row in the salary history
- feat!: `setSalary` is gated on `salary_history`, not on `employees`
- An HR role needs read, create, update and execute on these collections. Hiring without a salary or personal details still works without them; an installed 2.x cannot be upgraded in place, because the engine does not change a collection's default access after it is created

## 2.6.0 (2026-12-25)

- feat: a new salary and a contract's amendment open with what is stored. An amendment records only the terms that differ from the contract's, and an emptied end date makes the contract open-ended

## 2.5.2 (2026-12-25)

- feat: long inputs are typed in a text area: `setSalary.reason`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 2.5.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.5.0 (2026-12-25)

- feat: an employee has a page in Studio: contracts, salary history, documents, benefits, onboarding tasks, emergency contacts and reviews. Documents, benefits, onboarding tasks and the salary history had no screen
- feat: an employee's document holds the uploaded file, deleted with the document; before, only a link could be typed. The link stays, no longer required
- feat: an employment contract has a page with its amendments and suspensions
- feat: a form changes an employee's personal details (e-mail, phone, address, identity number, bank account, department, manager). Studio had no way to change them after hiring. Salary and status still change only through their own actions there

## 2.4.2 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.4.1 (2026-12-25)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.0 (2026-12-25)

- feat: an employee's row opens what the personal deduction depends on: whether this is their main workplace, the date of birth, the persons in their care (`dependents`) and the children in school for whom they claim the deduction (`school_children`). `hr/payroll` 2.1.0 reads them

## 2.3.0 (2026-12-24)

- feat: contracts, reviews, review cycles, emergency contacts, departments and positions have their own tabs in Studio. Contracts can be signed, amended, suspended, resumed and ended there, and reviews submitted and acknowledged; until now those actions existed only in the API
- feat: an employee's row sets the salary and adds an emergency contact
- fix: the employee list shows the last name too
- fix: a contract suspended with a planned end date can be resumed; it was refused as not suspended, for good
- feat!: `amendContract` takes the changed terms as inputs of their own (`salary`, `currency`, `weekly_hours`, `position_id`, `department_id`, `end_date`), not inside a `changes` object, so a form can ask for them. An amendment that changes nothing is refused (400 `nothing_changed`)

## 2.2.1 (2026-12-24)

- fix: hiring picks the department and the position from the list instead of asking for their ids

## 2.2.0 (2026-11-28)

- feat: the list filter by status again: quick filters above the rows (`facets`, DR-45), one button per status
- requires engine 3.0.0-beta.133

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: an employee shows the first name only, and the status filter is gone (search stays)
- requires engine 3.0.0-beta.111

## 2.0.0 (2026-10-30)

- feat!: employees, departments, job positions, employment contracts with their amendments and suspensions, salary history, documents, benefits, emergency contacts, onboarding tasks, review cycles and reviews are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/hr/employees/*` routes are gone — plain reads and edits go through `/api/data/<collection>`; the rest is the actions `hire`, `terminate`, `setSalary`, `addEmergencyContact`, `submitReview`, `acknowledgeReview`, `signContract`, `amendContract`, `suspendContract`, `resumeContract` and `endContract` (`POST /ext/hr/employees/actions/<name>`)
- feat!: the `hr/employees.*` services, the `employee.*` events, `/stats`, `/org-chart` and the department head count are gone; the national-ID check through `compliance/ro/documents` is gone
- feat!: employee numbers are `EMP-000001` (six digits); `setSalary` refuses an employee with a live contract (amend the contract)
- fix: a closed review cycle and an ended contract stay that way (validation rules), and a rating is from 1 to 5
- requires engine 3.0.0-beta.92

## 1.2.1 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.2.0 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

## 1.1.12 (2026-10-08)

- feat: declare the extensions whose services six extensions call (#205)

## 1.1.11 (2026-10-07)

- fix(hr/employees,ecommerce/store): retries read Bun.SQL's SQLSTATE; ecommerce JSON columns store JSON (#177)

## 1.1.10 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.1.9 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.1.8 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.1.7 (2026-09-14)

- fix: no bundle may carry the packing machine's filesystem layout (#120)

## 1.1.6 (2026-09-13)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(hr/employees): stop 500ing on malformed ids and racing hires (#106)

## 1.1.5 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.1.4 (2026-08-25)

- fix(employees): contract, salariu și angajat se scriu împreună

## 1.1.3 (2026-08-16)

- fix(hr,byod): the contract routes had no gate, and any schema could be imported

## 1.1.2 (2026-08-12)

- refactor(hr): identity and authorisation move to the module that owns them

## 1.1.1 (2026-08-11)

- refactor(payroll): read employment from the module that owns it

## 1.1.0 (2026-08-11)

- feat(hr): the employment contract becomes an entity

## 1.0.3 (2026-08-11)

- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.2 (2026-08-11)

- fix(hr): an employee whose manager left vanished from the org chart
- refactor(hr,ro): the country brings the rule, HR only holds the column

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate hr/employees to declarative schema
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(manifests): declare which resources are confidential
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(hr): a CNP that cannot belong to anyone was accepted

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
