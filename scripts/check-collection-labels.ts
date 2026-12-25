#!/usr/bin/env bun
/**
 * Every collection, field and choice an extension declares is named in each of
 * Studio's languages (ADR 0073).
 *
 * What was broken: the collection files carried no `label` or `translations`,
 * so a generated form, a filter, a badge and the data browser drew the names
 * they are stored under: "Hire Date", "part_time", "pending_customer".
 *
 * The rule, per file in `schema/collections/`: the collection has a
 * `displayName`, each field a `label` and each choice an English name; and
 * `translations` holds all of them in every other language. Studio's messages
 * say which languages there are.
 *
 * Exit 1 on any file that breaks it.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type ByLocale = Record<string, { displayName?: string; label?: string; values?: Record<string, string> }>;
interface Field {
  name: string;
  label?: string;
  options?: { values?: unknown[] };
  translations?: ByLocale;
}
interface Collection {
  name: string;
  displayName?: string;
  translations?: ByLocale;
  fields: Field[];
}

const locales = readdirSync(join(import.meta.dir, '../../zveltio/packages/studio/messages'))
  .filter((f) => f.endsWith('.json') && f !== 'en.json')
  .map((f) => f.slice(0, -'.json'.length));

/** A code (`EUR`, `PATCH`, `D300`) reads the same in every language. */
const CODE = /^[A-Z][A-Z0-9]+$/;

/** Not translated yet: a template in Romanian for one Romanian authority. */
const TO_DO = 'templates/ansvsa/';

const files = execFileSync('git', ['ls-files', '*schema/collections/*.json'], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter((f) => f && !f.startsWith(TO_DO));
const errors: string[] = [];
let fields = 0;

for (const file of files) {
  const c = JSON.parse(readFileSync(file, 'utf8')) as Collection;
  const need = (what: string, text: unknown) => {
    if (typeof text !== 'string' || !text.trim()) errors.push(`${file}: ${what}`);
  };
  need('no "displayName"', c.displayName);
  for (const l of locales) need(`no name in "${l}"`, c.translations?.[l]?.displayName);
  for (const f of c.fields) {
    fields++;
    need(`"${f.name}" has no "label"`, f.label);
    for (const l of locales) need(`"${f.name}" has no label in "${l}"`, f.translations?.[l]?.label);
    for (const v of f.options?.values ?? []) {
      if (CODE.test(String(v))) continue;
      for (const l of ['en', ...locales]) {
        need(`choice "${v}" of "${f.name}" has no name in "${l}"`, f.translations?.[l]?.values?.[String(v)]);
      }
    }
  }
}

if (errors.length) {
  for (const e of errors.slice(0, 40)) console.error(`✗ ${e}`);
  if (errors.length > 40) console.error(`… and ${errors.length - 40} more`);
  process.exit(1);
}
console.log(`✓ every declared collection, field and choice is named in ${locales.length + 1} languages (${files.length} collections, ${fields} fields)`);
