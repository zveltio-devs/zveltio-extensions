# Form Builder

Forms, checklists and inspections: made once, answered as often as needed.

## Making a form

**Forms → New form**, then **Edit**: add the fields, drag them into order and say
which are required. A field can have a weight, and the form a pass threshold, when
the answers give a score. Only an active form takes answers.

## Two ways to answer

- **Once, whole**: a contact form or a survey on your own site. The site sends the
  answers to `POST /ext/forms/actions/submit` with the form's slug. The form is not
  drawn for you here, and who may send it is set under **Permissions**.
- **Attached to a record**: a checklist on a vehicle, an order, a site. **Attach to
  record** starts a response, which is then filled in field by field, by one person
  or several, each answer with its notes, person and due date. Completion and score
  follow.

## Repeating ones

A recurrence attaches the form to its record again, from daily to quarterly. It is
looked at every ten minutes. For this an administrator approves the capability the
extension asks for, on its card in **Marketplace**.

Deleting a response deletes its answers too, for a correction or a request to
erase someone's data.
