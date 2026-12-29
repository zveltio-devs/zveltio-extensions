#!/usr/bin/env bun
/**
 * Gate: an extension carries no authorization and reaches nothing past the
 * declared model (ADR 0056 d2, ADR 0062 d4; extension API v2, entry 3).
 *
 * An extension uses host collections, actions and the data API as the caller,
 * and nothing else: the engine's rules decide who may do what. The names below
 * are the raw handles the declared model replaced: `ctx.db`,
 * `ctx.registerPublicRoute`, the authorization helpers the wave retired
 * (`checkPermission`, `getUserRoles`, `permissionGate`) and each
 * `ctx.internals.<method>`. Every extension runs as a worker, where none of them
 * exists, so there are no exceptions.
 *
 * The manifest side is the engine's: its schema refuses `resources`,
 * `sensitiveResources` and an action gated on somebody else's collection, and
 * `validate-all-extensions.ts` runs every manifest through it.
 *
 * Lexical: it sees `ctx.db`, a destructure from `ctx`, and
 * `internals.<method>` under that name. A handle renamed on the way
 * (`const h = ctx; h.db`) passes unseen. Hygiene gate, not a boundary: the
 * boundary is the worker, where these handles do not exist.
 *
 * Usage: bun scripts/check-extension-authorization.ts [root]
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.argv[2] ?? process.cwd();

/**
 * Strip comments so a docstring ABOUT permissions is not mistaken for one.
 *
 * Line-anchored on purpose. The obvious version — `/\/\*[\s\S]*?\*\//g` —
 * treats the `/*` inside a route pattern as the start of a block comment:
 * `app.use('/admin/*', guard(ctx, 'store'))` begins a "comment" at
 * `/*` that runs to the next `*​/` somewhere below, swallowing the very call
 * being looked for. It reported `ecommerce/store` as having no authorization
 * when the line was three characters from the match, and would have done the
 * same to every extension using a wildcard path.
 *
 * A comment in this codebase starts its line. A string literal does not, so
 * requiring the delimiter at the start of a line separates them without
 * needing a parser.
 */
function stripComments(src: string): string {
  const out: string[] = [];
  let inBlock = false;
  for (const line of src.split('\n')) {
    const trimmed = line.trimStart();
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlock = true;
      continue;
    }
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) continue;
    out.push(line);
  }
  return out.join('\n');
}

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const full = join(dir, name);
    let st: ReturnType<typeof statSync>;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(full, out);
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

/**
 * Every directory holding a manifest.json next to an engine/ directory, at any
 * depth. A fixed two-level walk missed `compliance/ro/*` — the gate never read
 * efactura, saft, etransport and the other Romanian extensions.
 */
function findExtensions(root: string, depth = 0, found: string[] = []): string[] {
  if (depth > 4) return found;
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch {
    return found;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const dir = join(root, name);
    try {
      if (!statSync(dir).isDirectory()) continue;
      statSync(join(dir, 'manifest.json'));
      statSync(join(dir, 'engine'));
      found.push(dir);
    } catch {
      /* not an extension */
    }
    findExtensions(dir, depth + 1, found);
  }
  return found;
}

const REACH_MEMBERS = new Set(['db', 'checkPermission', 'getUserRoles', 'registerPublicRoute']);

/** The raw handles one extension's engine code reaches for. */
function reachOf(code: string): Set<string> {
  const found = new Set<string>();
  for (const m of code.matchAll(/\bctx\.([A-Za-z_$][\w$]*)/g)) {
    if (REACH_MEMBERS.has(m[1])) found.add(m[1]);
  }
  for (const m of code.matchAll(/\{([^{}]*)\}\s*=\s*ctx\b/g)) {
    for (const part of m[1].split(',')) {
      const name = part.split(':')[0].trim();
      if (REACH_MEMBERS.has(name)) found.add(name);
    }
  }
  if (/\bpermissionGate\s*\(/.test(code)) found.add('permissionGate');
  for (const m of code.matchAll(/\binternals\.([A-Za-z_$][\w$]*)/g)) found.add(`internals.${m[1]}`);
  return found;
}

const findings: string[] = [];
const extensions = findExtensions(ROOT).sort();
for (const extDir of extensions) {
  const code = walk(join(extDir, 'engine'))
    .map((file) => stripComments(readFileSync(file, 'utf8')))
    .join('\n');
  const reach = [...reachOf(code)].sort();
  if (reach.length > 0) findings.push(`${relative(ROOT, extDir) || extDir}: ${reach.join(', ')}`);
}

// A walk that found nothing checked nothing.
if (extensions.length === 0) findings.push(`no extension found under ${ROOT}`);

if (findings.length > 0) {
  console.error(
    `\n❌ extension-authorization: ${findings.length} extension(s) reach past the declared model.\n`,
  );
  for (const f of findings) console.error(`  ${f}`);
  console.error(
    '\n  Use host collections, actions and the data API as the caller. The handles\n' +
      '  above do not exist where extensions run (ADR 0062), and permissions are\n' +
      "  the engine's: gate an action on one of the extension's own collections.\n",
  );
  process.exit(1);
}

console.log(`✅ extension-authorization: ${extensions.length} extensions stay in the declared model.`);
