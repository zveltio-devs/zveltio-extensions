#!/usr/bin/env bun
/**
 * Gate: an extension's `studio/` holds data only (engine ADR 0042, ADR 0109).
 *
 * A page is a view (`studio/schemas/*.json`) that each front end draws, and its
 * words are `studio/messages/*.json`. Nothing else there is read by anything:
 * Studio compiles no extension code, so a component or a page left in it would
 * ship in the archive and never run.
 *
 * Exit 1 on any other tracked or new file under a `studio/` directory.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const args = ['ls-files', '--cached', '--others', '--exclude-standard'];
const listed = execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const inStudio = [...new Set(listed.split('\n'))].filter((f) => /(^|\/)studio\//.test(f));
if (inStudio.length === 0) {
  console.error('[studio-data-only] FAIL: no studio/ file found; the gate looked at nothing.');
  process.exit(1);
}
const other = inStudio.filter(
  (f) => !/\/studio\/(schemas|messages)\/.+\.json$/.test(f) && existsSync(root + f),
);
if (other.length) {
  console.error(`[studio-data-only] FAIL: ${other.length} file(s) under studio/ are neither a view nor a catalogue:`);
  for (const f of other) console.error(`  ${f}`);
  console.error('A screen is a view; one that needs code is a front-end package (docs/extensions/ui-model.md in the engine).');
  process.exit(1);
}
console.log(`[studio-data-only] OK: ${inStudio.length} files, all views or catalogues.`);
