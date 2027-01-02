# Form Builder

Forms, checklists and inspections: made once, answered as often as needed.

## Making a form

**Forms → New form**: name it, add its fields in the table below and save. Each
field has a label, which people read, and a key, which names its answer (`email`,
`brakes_ok`). Do not change the key of a field that has been answered: the answers
it has stay under the old one. Say which fields are required. A field can have a
weight, and the form a pass threshold, when the answers give a score. Only an
active form takes answers.

New fields go to the end. To move one, open the form and change its **Position**.

## Two ways to answer

- **Once, whole**: a contact form or a survey on your own site. The site sends the
  answers to `POST /ext/forms/actions/submit` with the form's slug. The form is not
  drawn for you here: your page reads its fields from the collection `form_fields`
  (in the order of `position`). Who may send it is set under **Permissions**: the key
  your page uses needs `read` on `forms` and `form_fields`, `execute` and `create` on
  `form_submissions`, and `create` on `form_answers`. It needs no `read` on the
  answers, so it cannot see what others sent.
- **Attached to a record**: a checklist on a vehicle, an order, a site. **Attach to
  record**, under **Responses**, starts a response, which is then filled in field by field, by one person
  or several, each answer with its notes, person and due date. Completion and score
  follow. Open the response to answer it.

## Repeating ones

A recurrence attaches the form to its record again, from daily to quarterly. It is
looked at every ten minutes. For this an administrator approves the capability the
extension asks for, on its card in **Marketplace**.

Deleting a response deletes its answers too, for a correction or a request to
erase someone's data.
