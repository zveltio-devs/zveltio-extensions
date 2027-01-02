# Changelog

## 1.1.4 (2027-01-01)

- chore: its tests run on the test host of the SDK

## 1.1.3 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 1.1.2 (2026-12-27)

- docs: a user's guide, `README.md`

## 1.1.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 1.1.0 (2026-12-24)

- feat: the action `seed` writes the reference rows the built-in template carried, as the caller: locality types, legal acts, register statuses, risk classes, control topics, request templates, 35 unit types, the bakery checklist and its scoring; and the 42 counties, where the template had two. A row already there is left as it is, so running it again adds only what is missing. The template's made-up operators, inspections and samples are not carried over
- feat: a Unit types tab, with the button that runs it
- permission `data:write`; requires engine 3.0.0-beta.149

## 1.0.0 (2026-11-14)

- feat: the engine's built-in `ansvsa` template as an extension (ADR 0049): its 64 collections are declared in `schema/collections/` and created by the engine when the extension is enabled; read and write them through `/api/data/<collection>`
- the template's starter rows and its install-time name prefix are not carried over: the collections start empty and keep their names
- one page, a `zveltio.view/2` tabs view with a list per main collection
