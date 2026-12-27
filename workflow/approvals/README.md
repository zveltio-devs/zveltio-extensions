# Approval Workflows

A record that must be approved, in one step or several, before it goes on.

1. **Workflows → create**: a name and the collection it is for.
2. **Steps**: in order, each with whose turn it is and, if you want, the hours it may
   take.
3. **Requests → New request** on a record. It waits at the first step.
4. **Approve** sends it to the next step, and the last one approves it. **Reject** ends
   it, with a comment. Several can be decided at once.

**Mark overdue** flags the requests past their time. It does not run by itself: press
it, or call it from a flow on a timer.

## Good to know

- **The role or person on a step says whose turn it is; it is not checked.** Who may
  decide at all is set under **Permissions**, on the approval decisions.
- The record itself is not locked or changed. To do something once it is approved,
  make a flow on the approval requests.
