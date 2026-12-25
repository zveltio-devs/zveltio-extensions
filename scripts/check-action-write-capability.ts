#!/usr/bin/env bun
/**
 * An action that writes needs the `data:write` capability in its manifest.
 *
 * What was broken: an action writes through `host.collections`, and the engine
 * runs each write as the caller's data API call only when the extension holds
 * `data:write` (`callerData` in the engine's `lib/extensions/actions.ts`).
 * Without it the write throws and the action answers 500. Six extensions shipped
 * that way: content/pages (fixed in pages 2.14.0), ai, communications/mail,
 * developer/api-docs, integrations/api-connector and sms. Their unit tests
 * passed, because the fake host the tests use does not check capabilities; only
 * a running engine showed it.
 *
 * The rule needs nothing but the manifest. An action can write only the
 * collections its `writes` lists (the engine refuses any other), so a non-empty
 * `writes` is a write, and it needs `data:write` in `permissions`. Jobs are not
 * held to it: a job writes as its own principal, without the capability.
 *
 * The same shape for what the source calls: `host.files` answers 403
 * `capability_required` without `files`, and `host.pdf` without `documents`.
 * compliance/ro/efactura shipped without `files`, so no XML, PDF or ANAF archive
 * could be downloaded.
 *
 * Exit 1 on any extension that breaks it.
 */

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

interface Manifest {
  name: string;
  permissions?: string[];
  actions?: { name: string; writes?: string[] }[];
}

/** The `host` members an extension may call only while it holds a capability. */
const MEMBERS: Record<string, string> = { files: 'files', pdf: 'documents' };

const manifests = execFileSync('git', ['ls-files', '*manifest.json'], { encoding: 'utf8' }).trim().split('\n');
const errors: string[] = [];
for (const m of manifests) {
  const { name, permissions, actions } = JSON.parse(readFileSync(m, 'utf8')) as Manifest;
  const engine = m.replace(/manifest\.json$/, 'engine/*.ts');
  const source = execFileSync('git', ['ls-files', engine], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !f.endsWith('.test.ts'))
    .map((f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))
    .join('\n');
  for (const [member, capability] of Object.entries(MEMBERS)) {
    if (new RegExp(`\\bhost!?\\??\\.${member}\\b`).test(source) && !permissions?.includes(capability)) {
      errors.push(`${name}: calls host.${member} but ${m} has no "${capability}" in "permissions" — every call would answer 403`);
    }
  }
  if (permissions?.includes('data:write')) continue;
  const writing = (actions ?? []).filter((a) => (a.writes ?? []).length > 0).map((a) => a.name);
  if (writing.length) {
    errors.push(`${name}: action(s) ${writing.join(', ')} declare "writes" but ${m} has no "data:write" in "permissions" — every write would answer 500`);
  }
}
for (const e of errors) console.error(`✗ ${e}`);
if (errors.length) process.exit(1);
console.log(`✓ every action that writes has data:write, every host.files and host.pdf its capability (${manifests.length} manifests)`);
