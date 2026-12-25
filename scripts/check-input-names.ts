#!/usr/bin/env bun
/**
 * What a view asks for has a name in the user's language.
 *
 * What was broken: an action's input without a `title` is drawn with its own
 * name in words, so a Romanian user was asked for "Reason Code" or
 * "Unit Price", in 28 extensions. `extension validate` cannot tell a
 * message key from text, so it reports neither a missing title nor a misspelt key.
 *
 * The rule: every input a button's `prompt` or an action form asks for, and
 * every column of a table of lines among them, has a label in the view or a
 * `title` that is a message key: the extension's own (`studio/messages/en.json`)
 * or Studio's (`common.*`).
 *
 * Exit 1 on any view that breaks it.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

interface Input {
  type?: string;
  title?: string;
  properties?: Record<string, Input>;
  items?: Input;
}

/** The place of a line is its place in the table; nobody is meant to fill it in. */
const UNNAMED = new Set(['sort_order']);

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const ls = (pattern: string) =>
  execFileSync('git', ['ls-files', pattern], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);

const core = read(join(import.meta.dir, '../../zveltio/packages/studio/messages/core/en.json'));
const errors = new Set<string>();
let asked = 0;

for (const file of ls('*manifest.json')) {
  const { name, actions } = read(file) as { name: string; actions?: { name: string; input?: Input }[] };
  const inputs = new Map((actions ?? []).map((a) => [a.name, a.input?.properties ?? {}]));
  const views = ls(`${dirname(file)}/studio/schemas/*.json`);
  if (!views.length) continue;
  const messages = { ...core, ...read(join(dirname(file), 'studio/messages/en.json')) };

  const check = (what: string, input: Input) => {
    asked++;
    if (!input.title) errors.add(`${name}: ${what} has no "title"`);
    else if (!(input.title in messages)) errors.add(`${name}: ${what} is titled "${input.title}", which is no message`);
  };

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const properties = typeof o.action === 'string' ? inputs.get(o.action) : undefined;
    if (properties) {
      const sections = (o.sections as { fields: unknown[] }[] | undefined)?.flatMap((x) => x.fields);
      const fields = (o.fields ?? sections ?? (o.type === 'form' ? Object.keys(properties) : [])) as unknown[];
      for (const f of [...(Array.isArray(o.prompt) ? o.prompt : []), ...fields]) {
        const { field, label } = (typeof f === 'string' ? { field: f } : f) as { field: string; label?: string };
        const input = properties[field];
        if (!input) continue;
        if (!label) check(`${o.action}.${field}`, input);
        for (const [column, c] of Object.entries(input.items?.properties ?? {})) {
          if (c.type === 'object' || c.type === 'array' || UNNAMED.has(column)) continue;
          check(`${o.action}.${field}[].${column}`, c);
        }
      }
    }
    Object.values(o).forEach(walk);
  };
  for (const v of views) walk(read(v));
}

for (const e of errors) console.error(`✗ ${e}`);
if (errors.size) process.exit(1);
console.log(`✓ every input a view asks for has a name that is a message (${asked} inputs)`);
