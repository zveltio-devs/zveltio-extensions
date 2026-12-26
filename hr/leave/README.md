# Leave

Requests, balances, leave types and public holidays, with an approval step.

## Who sees what

Nothing to set up; the extension declares it.

- **A member** files requests and reads the ones they filed, with the days they have left. A request somebody else filed for them is not among them.
- **Every colleague** sees who is away and when (`leave_absences`), not the kind of leave or the reason.
- **An administrator** sees every request, approves and rejects.

## A role that handles leave (HR, a team lead)

Give the role, on Studio's Permissions page or with `POST /api/permissions/policies`:

| Collection | Actions |
|---|---|
| `leave_decisions` | `read`, `create`, `execute` |
| `leave_requests` | `read`, `create`, `update`, `execute` |
| `leave_absences` | `read`, `create`, `update` |
| `leave_balances` | `read`, `create`, `update`, `execute` |
| `leave_types`, `public_holidays`, `employees` | `read` |

The person **must not hold `tenant_member`** in that company: the rule that shows a member only their own requests binds everyone who holds it, whatever else they hold. Give them another grade, `viewer` for example, plus the role.
