# HR

Employees, departments, positions, contracts, documents, benefits, onboarding and reviews.

## Who sees and does what

Nothing to set up; the extension declares it.

- **Every colleague** reads the directory: name, e-mail, phone, department, position, manager, status and employment dates.
- **An administrator** also reads and changes the rest: salary, identity number, address, bank account, contracts, reviews, documents, benefits, emergency contacts. Only they add, edit and terminate employees.

## An HR role

Give the role, on Studio's Permissions page or with `POST /api/permissions/policies`:

| Collection | Actions |
|---|---|
| `employee_private` | `read`, `create`, `update`, `execute` |
| `employees` | `read`, `create`, `update` |
| `salary_history`, `employment_contracts`, `contract_amendments`, `contract_suspensions`, `performance_reviews`, `employee_emergency_contacts` | `read`, `create`, `update`, `execute` |
| `employee_documents`, `employee_benefits` | `read`, `create`, `update`, `delete` |
| `departments`, `job_positions` | `read`, `create`, `update` |

`execute` on `employee_private` is what opens hiring, editing and terminating. Deleting an employee, a department or a position also needs `delete` on that collection.

Payroll and leave are their own extensions. For payroll, add `read`, `create`, `update` and `execute` on the `payroll_*` collections; for leave, see the README of `hr/leave`, which also asks for a grade other than `member`.
