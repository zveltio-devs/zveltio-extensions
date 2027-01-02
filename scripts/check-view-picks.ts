#!/usr/bin/env bun
/**
 * A view never asks a person to type a record's id.
 *
 * What was broken: an action input that holds a record's id (`format: "uuid"`)
 * is drawn as a plain text box unless the button or form names, in `pick`, the
 * collection to choose from. Nine extensions shipped such boxes: a new
 * subscriber asked for the plan's id, a stock movement for the product's and
 * the warehouse's, a hire for the department's. Nobody knows those ids, and
 * `extension validate` accepts the view, so nothing said it.
 *
 * The rule: every `uuid` input of an action that a button's `prompt` or an
 * action form's `fields` asks for has a `pick`. An id that no collection holds
 * is listed in EXCEPTIONS with its reason; an entry nothing uses any more fails.
 *
 * Exit 1 on any view that breaks it.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

interface Manifest {
  name: string;
  actions?: { name: string; input?: { properties?: Record<string, { format?: string }> } }[];
}

/** `<extension> <action>.<input>`: why it cannot be picked. */
const EXCEPTIONS: Record<string, string> = {
  'storage/cloud addFileVersion.file_id': 'a stored file is not a record of a collection',
  'forms attach.record_id':
    'a record of whichever collection the `collection` input names; `pick` takes one fixed collection',
  'workflow/checklists attachChecklist.record_id':
    'a record of whichever collection the `collection` input names; `pick` takes one fixed collection',
};

const ls = (pattern: string) =>
  execFileSync('git', ['ls-files', pattern], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);

const errors: string[] = [];
const used = new Set<string>();
let asked = 0;

for (const file of ls('*manifest.json')) {
  const { name, actions } = JSON.parse(readFileSync(file, 'utf8')) as Manifest;
  const inputs = new Map((actions ?? []).map((a) => [a.name, a.input?.properties ?? {}]));

  const walk = (node: unknown, view: string): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, view);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    if (typeof o.action === 'string') {
      const names = [...((o.prompt as unknown[]) ?? []), ...((o.fields as unknown[]) ?? [])].map((f) =>
        typeof f === 'string' ? f : String((f as { field?: string }).field),
      );
      for (const input of names) {
        if (inputs.get(o.action)?.[input]?.format !== 'uuid') continue;
        asked++;
        if (input in ((o.pick as object) ?? {})) continue;
        const key = `${name} ${o.action}.${input}`;
        if (key in EXCEPTIONS) used.add(key);
        else errors.push(`${view}: "${o.action}" asks for "${input}", a record's id, with no "pick" naming its collection`);
      }
    }
    for (const v of Object.values(o)) walk(v, view);
  };

  for (const view of ls(`${dirname(file)}/studio/schemas/*.json`)) {
    walk(JSON.parse(readFileSync(view, 'utf8')), view);
  }
}

for (const key of Object.keys(EXCEPTIONS)) {
  if (!used.has(key)) errors.push(`EXCEPTIONS: "${key}" is no longer needed, remove it`);
}
for (const e of errors) console.error(`✗ ${e}`);
if (errors.length) process.exit(1);
console.log(`✓ every record id a view asks for is picked from a list (${asked} inputs)`);
