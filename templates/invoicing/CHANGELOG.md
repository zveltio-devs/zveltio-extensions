# Changelog

## 1.1.3 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 1.1.2 (2026-12-27)

- docs: a user's guide, `README.md`

## 1.1.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 1.1.0 (2026-12-24)

- feat: collections, fields and choices have labels in nine languages (en, ro, de, fr, es, it, hu, nl, pl), declared in the schema files (ADR 0073), so lists, forms and filters show them; the page and its tabs are translated too. Before, every language saw field names such as `Ticket Status`
- requires engine 3.0.0-beta.141

## 1.0.0 (2026-11-14)

- feat: the engine's built-in `invoicing` template as an extension (ADR 0049): its 4 collections are declared in `schema/collections/` and created by the engine when the extension is enabled; read and write them through `/api/data/<collection>`
- the template's starter rows and its install-time name prefix are not carried over: the collections start empty and keep their names
- one page, a `zveltio.view/2` tabs view with a list per collection
