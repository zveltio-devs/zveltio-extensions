# zveltio-extensions

[![Built with Claude](https://img.shields.io/badge/Built%20with-Claude-D97757)](https://claude.com/claude-code)

Official Zveltio extensions. Each extension is a self-contained folder with an `engine/` backend and optionally a `studio/` frontend.

## Structure

```
<category>/<extension-name>/
  engine/
    index.ts          — extension entry point (implements ZveltioExtension)
    routes.ts         — Hono route handlers (optional)
    migrations/       — SQL migration files
    lib/              — shared helpers
  studio/             — Admin UI panels for the Zveltio Studio (optional)
    src/
    package.json
  client/             — End-user Svelte 5 components for apps built on Zveltio (optional)
    index.ts          — named exports for all components
    *.svelte          — components
  manifest.json       — extension metadata (contributes.client = true if client/ exists)
```

### Client components

Extensions that ship with `client/` provide ready-to-use Svelte 5 components
for end-user applications. Import them directly:

```svelte
<script>
  import { FileUpload } from 'zveltio-extensions/storage/cloud/client';
  import { MapPicker }  from 'zveltio-extensions/geospatial/postgis/client';
  import { HeroSection, GridSection } from 'zveltio-extensions/content/pages/client';
</script>
```

| Extension | Client components |
|---|---|
| `storage/cloud` | `FileUpload` |
| `geospatial/postgis` | `MapPicker` |
| `content/pages` | `HeroSection`, `GridSection`, `CTASection`, `TextSection`, … |

## Categories

> **Note:** AI, Flows, and Multi-tenancy are **core engine features** — they are built into Zveltio and not available as separate extensions. The `ai` extension here exposes the public API surface only.

| Category | Extensions |
|---|---|
| `ai` | `ai` (public API for the built-in AI engine) |
| `analytics` | `quality` |
| `auth` | `scim` |
| `billing` | `billing` |
| `communications` | `mail` |
| `compliance` | `gdpr`, `ro/documents`, `ro/efactura`, `ro/etransport`, `ro/handover`, `ro/procurement`, `ro/saft` |
| `content` | `document-templates`, `documents`, `drafts`, `media`, `pages`, `pdf-viewer` |
| `business` | `crm`, `masterdata` (partners and products, shared by the others) |
| `data` | `export`, `import` |
| `developer` | `api-docs`, `byod`, `database` |
| `ecommerce` | `store` |
| `finance` | `accounting`, `banking`, `expenses`, `invoicing`, `purchases`, `quotes`, `subscriptions` |
| `forms` | `forms` |
| `geospatial` | `postgis` |
| `hr` | `employees`, `leave`, `payroll`, `time-tracking` |
| `i18n` | `translations` |
| `integrations` | `api-connector` |
| `operations` | `appointments`, `assets`, `fleet`, `inventory`, `pos`, `traceability` |
| `projects` | `helpdesk`, `management` |
| `sms` | `sms` |
| `storage` | `cloud` |
| `templates` | `ansvsa`, `helpdesk`, `inventory`, `invoicing`, `project` (starter apps: collections and a page, no code) |
| `workflow` | `approvals`, `checklists` |

**Catalog size:** 59 official extensions across 23 categories.

Admin Studio pages are **views** (`zveltio.view/2`) unless listed in [STUDIO-DEFERRED.md](./STUDIO-DEFERRED.md).

## Using in Zveltio

Set the `EXTENSIONS_DIR` environment variable to point to this repository:

```env
EXTENSIONS_DIR=/path/to/zveltio-extensions
```

The engine will load extensions from `$EXTENSIONS_DIR/<category>/<name>/engine/index.ts`.

An unsigned directory never runs, in development or test either (engine ADR 0056
amendment 2026-11-21). Sign this checkout with a test key of your own, from the
engine repository, and put the entry it prints on the engine's
`REGISTRY_PUBLIC_KEYS_JSON`; sign again after each change:

```bash
zveltio keys generate --id dev-registry          # once
bun scripts/sign-as-registry.ts ../zveltio-extensions --key-id dev-registry
```

See the engine's `docs/extensions/signatures.md#a-first-party-source-checkout`.

## Development

```bash
# Install dependencies (peer deps from zveltio core)
bun install

# Typecheck all extensions
bun run typecheck
```

Extensions depend on `@zveltio/sdk` (for `ZveltioExtension` type) and are loaded at runtime by the Zveltio engine.

## Licence

The first-party extensions in this repository are licensed under the GNU Affero
General Public License v3.0 only ([LICENSE](LICENSE)), copyright © 2026 Liviu
Marian Iordache. A commercial licence is available for those who cannot accept the
AGPL. Your own extensions are not affected: an extension that uses only the
Zveltio extension interface may be under any licence (Zveltio Extension
Exception). Scope, exception and FAQ:
[zveltio/LICENSING.md](https://github.com/zveltio-devs/zveltio/blob/master/LICENSING.md).
Contributions are accepted under the
[Contributor License Agreement](https://github.com/zveltio-devs/zveltio/blob/master/CLA.md).
