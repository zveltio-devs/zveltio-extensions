# Content Drafts

Changes to a record that wait for somebody's approval before they are published.

A draft holds the new content of one record of any collection. It is written by your
app or site through the API; here it is reviewed and published.

- **Approve** or **Reject**, with a note. Every decision stays in the list.
- **Snapshot** keeps the draft as it is now, as a numbered version.
- **Publish** writes the draft into the record as it stands, approved or not, as the
  person who presses it: they need the right to change that record.
- **Publish selected** publishes all of them, or none if one is refused.
- **Publish due** publishes the approved ones whose planned time has passed, with the
  content that was approved, not a later edit. Nothing
  does this by itself: press it, or call it from a flow on a timer.

Comments can point at one field and be a suggestion, a request or a remark.
