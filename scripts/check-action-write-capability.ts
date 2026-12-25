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
 * Exit 1 on any extension that breaks it.
 */

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

interface Manifest {
  name: string;
  permissions?: string[];
  actions?: { name: string; writes?: string[] }[];
}

const manifests = execFileSync('git', ['ls-files', '*manifest.json'], { encoding: 'utf8' }).trim().split('\n');
const errors: string[] = [];
for (const m of manifests) {
  const { name, permissions, actions } = JSON.parse(readFileSync(m, 'utf8')) as Manifest;
  if (permissions?.includes('data:write')) continue;
  const writing = (actions ?? []).filter((a) => (a.writes ?? []).length > 0).map((a) => a.name);
  if (writing.length) {
    errors.push(`${name}: action(s) ${writing.join(', ')} declare "writes" but ${m} has no "data:write" in "permissions" — every write would answer 500`);
  }
}
for (const e of errors) console.error(`✗ ${e}`);
if (errors.length) process.exit(1);
console.log(`✓ every action that writes has data:write (${manifests.length} manifests)`);
