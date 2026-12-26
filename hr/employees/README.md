# HR

Employees, departments, positions, contracts, documents, benefits, onboarding and reviews.

## Who sees and does what

Nothing to set up; the extension declares it.

- **Every colleague** reads the directory: name, e-mail, phone, department, position, manager, status and employment dates.
- **An administrator** also reads and changes the rest: salary, identity number, address, bank account, contracts, reviews, documents, benefits, emergency contacts. Only they add, import, edit and terminate employees, and change departments, positions, salary ranges and review cycles.

## An HR role

Give the role, on Studio's Permissions page or with `POST /api/permissions/policies`:

| Collection | Actions |
|---|---|
| `employee_private` | `read`, `create`, `update`, `execute` |
| `employees` | `read`, `create`, `update` |
| `salary_history`, `employment_contracts`, `contract_amendments`, `contract_suspensions`, `performance_reviews`, `employee_emergency_contacts` | `read`, `create`, `update`, `execute` |
| `employee_documents`, `employee_benefits` | `read`, `create`, `update`, `delete` |
| `position_pay` | `read`, `create`, `update`, `delete` |
| `departments`, `job_positions`, `performance_cycles` | `read`, `create`, `update` |

`execute` on `employee_private` is what opens hiring, importing, editing and terminating, and changing departments, positions and review cycles. Deleting an employee, a department or a position also needs `delete` on that collection.

## Importing employees

"Import from a file", on the employees list, takes a CSV saved as UTF-8 ("CSV UTF-8" in Excel), separated by commas, semicolons or tabs, with at most 500 employees:

```csv
Prenume;Nume;Email;Data angajării;Departament;Poziție;Manager;Salariu
Dan;Ene;dan@firma.ro;01.02.2026;Producție;Șef de secție;;8000
Ana;Pop;ana@firma.ro;05.01.2026;Producție;Operator;dan@firma.ro;6000
```

- A column is the field's name (`hire_date`) or its label in any of Zveltio's languages. First name, last name, e-mail and hire date are required. A column that is no field of an employee is refused, not skipped.
- A date is `2026-01-05` or `05.01.2026`; a number has no thousands separator.
- A department or a position that does not exist is made. A manager is an e-mail or an employee number, already recorded or in the same file.
- Employees without an employee number get the next one.
- One wrong row stops the whole import, and the answer names every row to correct. An e-mail already recorded is refused, so the same file cannot be imported twice.

Payroll and leave are their own extensions. For payroll, add `read`, `create`, `update` and `execute` on the `payroll_*` collections; for leave, see the README of `hr/leave`, which also asks for a grade other than `member`.
