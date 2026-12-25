#!/usr/bin/env bun
/**
 * An action or a job lists every collection it reaches.
 *
 * What was broken: the engine lets `host.collections` read only what the
 * action's manifest entry lists in `reads`, and write only what it lists in
 * `writes`; anything else throws and the action answers 500. The till
 * (operations/pos) shipped that way: `checkout` locks its session by writing
 * it, `pos_sessions` was not in `writes`, so no sale ever went through. The
 * unit tests passed, because their fake host does not read the manifest.
 *
 * The rule: starting from each action and job, follow the functions it calls
 * and collect the collections its `host.collections` calls name, also when a
 * helper takes the name as an argument. Each must be in `reads` (`read`,
 * `list`) or `writes` (`insert`, `update`, `delete`), or the list has `"*"`.
 * `host.actions.run` is held to `calls` in the same way.
 *
 * The input is held to its schema too. An `enqueue` or `host.actions.run` whose
 * input is written out as an object names no key the receiving job or action
 * does not take, and leaves out none it requires: the API connector handed its
 * `receive` job a `delivery_key` the schema did not list, so every signed
 * webhook answered 500.
 *
 * A name that comes from data cannot be read from the source; the last line
 * says how many such calls there are.
 *
 * Exit 1 on any action or job that breaks it.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

interface Entry {
  name: string;
  reads?: string[];
  writes?: string[];
  calls?: string[];
  input?: { properties?: Record<string, unknown>; required?: string[]; additionalProperties?: unknown };
}
type Kind = 'reads' | 'writes' | 'calls';
type Names = ReadonlySet<string>;
type Bindings = ReadonlyMap<ts.Symbol, Names>;

const KIND: Record<string, Kind> = { read: 'reads', list: 'reads', insert: 'writes', update: 'writes', delete: 'writes' };
const NONE: Names = new Set();

const manifests = execFileSync('git', ['ls-files', '*manifest.json'], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .map((path) => ({ dir: dirname(path), manifest: JSON.parse(readFileSync(path, 'utf8')) as { name: string; actions?: Entry[]; jobs?: Entry[] } }));

const sources = (['actions', 'jobs'] as const).flatMap((kind) =>
  manifests
    .filter(({ manifest }) => manifest[kind]?.length)
    .map(({ dir, manifest }) => ({ kind, name: manifest.name, entries: manifest[kind] as Entry[], index: resolve(dir, 'engine/index.ts'), runner: resolve(dir, 'engine/jobs.ts') })),
);
const program = ts.createProgram(
  [...new Set(sources.flatMap((s) => [s.index, s.runner]))].filter((f) => existsSync(f)),
  { allowImportingTsExtensions: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noEmit: true, skipLibCheck: true, strict: true, target: ts.ScriptTarget.ESNext, types: [] },
);
const checker = program.getTypeChecker();

/** The declaration a name stands for, through imports. */
function declarationOf(node: ts.Node): { symbol: ts.Symbol; node?: ts.Declaration } | null {
  let symbol =
    node.parent && ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  return symbol ? { symbol, node: symbol.valueDeclaration } : null;
}

/** The function a call or a table entry runs, or null when it is not in this repository. */
function functionOf(node: ts.Node | undefined): ts.SignatureDeclaration | null {
  if (!node || node.getSourceFile().isDeclarationFile) return null;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return functionOf(node.expression);
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node;
  if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) return functionOf(node.initializer);
  if (ts.isShorthandPropertyAssignment(node)) return functionOf(declarationOf(node.name)?.node);
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    const d = declarationOf(ts.isIdentifier(node) ? node : node.name);
    return d?.node && d.node !== node ? functionOf(d.node) : null;
  }
  return null;
}

/** The strings an expression can be, as far as the source says. */
function namesOf(node: ts.Expression, bound: Bindings): Names {
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) return namesOf(node.expression, bound);
  if (ts.isConditionalExpression(node)) return new Set([...namesOf(node.whenTrue, bound), ...namesOf(node.whenFalse, bound)]);
  if (ts.isIdentifier(node)) {
    const known = bound.get(declarationOf(node)?.symbol as ts.Symbol);
    if (known) return known;
  }
  const type = checker.getTypeAtLocation(node);
  const parts = type.isUnion() ? type.types : [type];
  return parts.every((t) => t.isStringLiteral()) ? new Set(parts.map((t) => (t as ts.StringLiteralType).value)) : NONE;
}

let unread = 0;

/** Every collection (and action) that running `fn` reaches. */
function reach(fn: ts.SignatureDeclaration, bound: Bindings, seen: Set<string>, found: Map<Kind, Set<string>>): void {
  const key = `${fn.getSourceFile().fileName}:${fn.pos}:${[...bound.values()].map((v) => [...v].sort().join('|')).join(',')}`;
  if (seen.has(key)) return;
  seen.add(key);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) call(node);
    // A helper handed over by name (`rows.map(load)`) runs too, with arguments the source does not show.
    else if (ts.isIdentifier(node) && node.parent && ts.isCallExpression(node.parent) && node.parent.arguments.includes(node)) {
      const passed = functionOf(node);
      if (passed) reach(passed, new Map(), seen, found);
    }
    node.forEachChild(visit);
  };
  const call = (node: ts.CallExpression): void => {
    const callee = node.expression;
    if (ts.isPropertyAccessExpression(callee)) {
      const on = callee.expression.getText();
      const [first, second] = node.arguments;
      const kind = /(^|\.)collections$/.test(on) ? KIND[callee.name.text] : undefined;
      if (kind && first) {
        const names = namesOf(first, bound);
        if (!names.size) unread++;
        for (const name of names) found.get(kind)?.add(name);
        return;
      }
      if (/(^|\.)actions[!?]?$/.test(on) && callee.name.text === 'run' && first && second) {
        for (const e of namesOf(first, bound)) for (const a of namesOf(second, bound)) found.get('calls')?.add(`${e}.${a}`);
        return;
      }
    }
    const target = functionOf(callee);
    if (!target) return;
    const next = new Map<ts.Symbol, Names>(bound);
    target.parameters.forEach((p, i) => {
      const symbol = ts.isIdentifier(p.name) ? checker.getSymbolAtLocation(p.name) : undefined;
      const arg = node.arguments[i];
      const names = arg ? namesOf(arg, bound) : NONE;
      if (symbol && names.size) next.set(symbol, names);
    });
    reach(target, next, seen, found);
  };
  if ('body' in fn && fn.body) visit(fn.body as ts.Node);
}

/**
 * The functions of an extension under `kind`, by name: those `engine/index.ts`
 * registers, and for jobs the default export of `engine/jobs.ts`, which the
 * engine's Deno runner loads.
 */
function registered(index: ts.SourceFile, runner: ts.SourceFile | undefined, kind: 'actions' | 'jobs'): Map<string, ts.SignatureDeclaration[]> {
  const out = new Map<string, ts.SignatureDeclaration[]>();
  /** A wrapped one, `settled(async (input, host) => …)`, is the wrapper and what it wraps. */
  const functions = (node: ts.Node | undefined): ts.SignatureDeclaration[] => {
    const fn = functionOf(node);
    if (fn || !node) return fn ? [fn] : [];
    if (ts.isCallExpression(node)) return [node.expression, ...node.arguments].flatMap(functions);
    if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) return functions(node.initializer);
    if (ts.isIdentifier(node) || ts.isShorthandPropertyAssignment(node)) {
      const d = declarationOf(ts.isIdentifier(node) ? node : node.name)?.node;
      return d && d !== node ? functions(d) : [];
    }
    return [];
  };
  const table = (node: ts.Node | undefined): void => {
    if (!node) return;
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return table(node.expression);
    if (ts.isVariableDeclaration(node)) return table(node.initializer);
    if (ts.isIdentifier(node)) return table(declarationOf(node)?.node);
    if (!ts.isObjectLiteralExpression(node)) return;
    for (const p of node.properties) {
      if (ts.isSpreadAssignment(p)) table(p.expression);
      else if (p.name) {
        const fns = functions(p);
        if (fns.length) out.set((p.name as ts.Identifier).text, fns);
      }
    }
  };
  const find = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && (node.name as ts.Identifier).text === kind) table(node.initializer);
    else if (ts.isShorthandPropertyAssignment(node) && node.name.text === kind) table(declarationOf(node.name)?.node);
    node.forEachChild(find);
  };
  find(index);
  if (kind === 'jobs') runner?.forEachChild((node) => ts.isExportAssignment(node) && table(node.expression));
  return out;
}

const errors: string[] = [];
let checked = 0;
for (const { kind, name, entries, index, runner } of sources) {
  const file = program.getSourceFile(index);
  const fns = file ? registered(file, program.getSourceFile(runner), kind) : new Map<string, ts.SignatureDeclaration[]>();
  for (const entry of entries) {
    const what = `${name}: ${kind.slice(0, -1)} "${entry.name}"`;
    const roots = fns.get(entry.name);
    if (!roots) {
      errors.push(`${what} is in the manifest, and this check does not find its function in engine/index.ts or engine/jobs.ts`);
      continue;
    }
    checked++;
    const found = new Map<Kind, Set<string>>([['reads', new Set()], ['writes', new Set()], ['calls', new Set()]]);
    for (const fn of roots) reach(fn, new Map(), new Set(), found);
    for (const [list, names] of found) {
      const declared = new Set(entry[list] ?? []);
      if (declared.has('*')) continue;
      const missing = [...names].filter((c) => !declared.has(c)).sort();
      if (missing.length) errors.push(`${what} reaches ${missing.join(', ')}, which its "${list}" does not list — the engine refuses it and the ${kind.slice(0, -1)} fails`);
    }
  }
}
/** What is wrong with `input`, an object written out in the source, for `entry`'s schema. */
function mismatch(input: ts.Expression | undefined, entry: Entry): string | null {
  if (!input || !ts.isObjectLiteralExpression(input)) return null;
  const type = checker.getTypeAtLocation(input);
  const keys = type.getProperties().map((p) => p.name);
  const takes = entry.input?.properties ?? {};
  const unknown = entry.input?.additionalProperties === false ? keys.filter((k) => !(k in takes)) : [];
  const missing = (entry.input?.required ?? []).filter((k) => !keys.includes(k));
  if (unknown.length) return `passes ${unknown.join(', ')}, which its input does not take`;
  // A spread of a loosely typed object may carry the missing key.
  const open = input.properties.some(ts.isSpreadAssignment);
  return missing.length && !open ? `leaves out ${missing.join(', ')}, which its input requires` : null;
}

const roots = manifests.map((m) => ({ ...m, root: `${resolve(m.dir)}/` }));
let handed = 0;
for (const file of program.getSourceFiles()) {
  const own = file.isDeclarationFile ? undefined : roots.find((r) => file.fileName.startsWith(r.root));
  if (!own) continue;
  const visit = (node: ts.Node): void => {
    node.forEachChild(visit);
    if (!ts.isCallExpression(node)) return;
    const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText();
    const ran = callee === 'run' && /(^|\.)actions[!?]?$/.test((node.expression as ts.PropertyAccessExpression).expression?.getText() ?? '');
    if (callee !== 'enqueue' && !ran) return;
    const [first, second, third] = node.arguments;
    const [name] = first ? namesOf(ran ? (second as ts.Expression) : first, new Map()) : [];
    const [target] = ran && first ? namesOf(first, new Map()) : [];
    const entry = ran
      ? manifests.find((m) => m.manifest.name === target)?.manifest.actions?.find((a) => a.name === name)
      : own.manifest.jobs?.find((j) => j.name === name);
    if (!name) return;
    const at = `${file.fileName.slice(process.cwd().length + 1)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    if (!entry) {
      errors.push(`${at} runs "${ran ? `${target}.${name}` : name}", which no manifest declares`);
      return;
    }
    handed++;
    const wrong = mismatch(ran ? third : second, entry);
    if (wrong) errors.push(`${at} runs "${name}" and ${wrong} — the engine refuses it`);
  };
  visit(file);
}

for (const e of errors) console.error(`✗ ${e}`);
if (errors.length) process.exit(1);
console.log(`✓ ${checked} actions and jobs list every collection they reach (${unread} calls name one that comes from data); ${handed} calls hand a job or an action what it takes`);
