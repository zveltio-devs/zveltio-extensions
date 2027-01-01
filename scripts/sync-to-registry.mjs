#!/usr/bin/env node
/**
 * sync-to-registry.mjs
 *
 * Two-phase sync of every extension in this repo to the central registry:
 *
 *   1. POST /api/admin/sync-official  — upserts metadata (name, version, …)
 *   2. POST /api/admin/upload-package/:name — uploads the ZIP package to R2
 *
 * Without phase 2, extensions appear in the marketplace catalog but Install/Enable
 * fail because the engine has nothing to download.
 *
 * The script ships the engine/index.js bundle THAT IS COMMITTED in this repo.
 * It does NOT re-bundle here. Reason: a plain `bun build --bundle --minify
 * --target=bun` resolves hono/zod-style packages to their `.d.ts` exports
 * condition (Bun bug), producing a broken bundle that hashes differently from
 * the committed one and trips engine-side integrity.engineSha256 verification.
 * The canonical packer (@zveltio/cli `extension pack`) uses a custom Bun.build
 * plugin to work around that. Run it locally before pushing instead of
 * re-doing the work here without the plugin.
 *
 * Usage:
 *   node scripts/sync-to-registry.mjs --version 1.1.0 [--no-upload] [--only=name1,name2]
 *
 * Env vars (required):
 *   REGISTRY_URL          e.g. https://registry.zveltio.com
 *   REGISTRY_SYNC_TOKEN   bearer token configured as SYNC_TOKEN in Cloudflare
 *
 * Tools required:
 *   - `zip` command on PATH (or set ZIP=path/to/zip)
 */

import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, rmSync } from 'fs';
import { join, dirname, relative } from 'path';
import { tmpdir } from 'os';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// ── Args ─────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const versionArg = args.find((a) => a.startsWith('--version='))?.split('=')[1]
  ?? args[args.indexOf('--version') + 1];
const noUpload = args.includes('--no-upload');
const onlyArg = args.find((a) => a.startsWith('--only='))?.split('=')[1] ?? '';
const onlySet = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;

const version = versionArg
  ?? process.env.VERSION
  ?? JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

const registryUrl = process.env.REGISTRY_URL;
const syncToken = process.env.REGISTRY_SYNC_TOKEN;

if (!registryUrl) { console.error('ERROR: REGISTRY_URL env var is required'); process.exit(1); }
if (!syncToken)   { console.error('ERROR: REGISTRY_SYNC_TOKEN env var is required'); process.exit(1); }

const ZIP = process.env.ZIP || 'zip';

// ── Discover manifests ───────────────────────────────────────────────────────
function findManifests(dir, depth = 0) {
  if (depth > 4) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.') || entry === 'node_modules' || entry === 'scripts' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...findManifests(full, depth + 1));
    else if (entry === 'manifest.json') out.push(full);
  }
  return out;
}

// Extensions promoted to engine core — never publish these to the registry.
const CORE_EXTENSIONS = new Set([
  'analytics/insights',
  'developer/saved-queries',
  'developer/schema-branches',
  'operations/backup',
]);

const manifestPaths = findManifests(ROOT);
console.log(`Found ${manifestPaths.length} manifest files`);

const extensions = [];
for (const p of manifestPaths) {
  let m;
  try { m = JSON.parse(readFileSync(p, 'utf8')); }
  catch (e) { console.warn(`  skip ${p}: ${e.message}`); continue; }

  if (!m.name) { console.warn(`  skip ${p}: missing name`); continue; }
  if (CORE_EXTENSIONS.has(m.name)) { console.log(`  skip ${m.name} (promoted to engine core)`); continue; }
  if (onlySet && !onlySet.has(m.name)) continue;

  // Sanity check: name must equal slug-from-path. Surface the inconsistency
  // loudly rather than silently uploading garbage to the registry.
  const expectedSlug = relative(ROOT, dirname(p)).replaceAll('\\', '/');
  if (m.name !== expectedSlug) {
    console.error(`  ✗ ${p}: name="${m.name}" but path slug="${expectedSlug}" — run normalize-manifests.mjs`);
    process.exit(1);
  }

  extensions.push({
    dir: dirname(p),
    name: m.name,
    package: m.package ?? '',
    displayName: m.displayName ?? m.name,
    description: m.description ?? '',
    category: m.category ?? 'general',
    version: m.version ?? version,
    zveltioMinVersion: m.zveltioMinVersion ?? '1.0.0',
    zveltioMaxVersion: m.zveltioMaxVersion,
    maturity: m.maturity,
    // Served by the registry to the engine's "what's new" (check-changelogs.ts keeps it current).
    changelog: existsSync(join(dirname(p), 'CHANGELOG.md')) ? readFileSync(join(dirname(p), 'CHANGELOG.md'), 'utf8') : undefined,
    // Needed for build step
    contributes: m.contributes ?? {},
    peerDependencies: m.peerDependencies ?? {},
  });
}

if (extensions.length === 0) {
  console.error('No valid extensions to sync — aborting');
  process.exit(1);
}

console.log(`Syncing ${extensions.length} extensions at version ${version} to ${registryUrl}\n`);

// ── Phase 1: metadata ────────────────────────────────────────────────────────
console.log('— Phase 1: upsert metadata via /api/admin/sync-official');
const meta = extensions.map(({ dir: _d, contributes: _c, peerDependencies: _p, ...rest }) => rest);
const metaRes = await fetch(`${registryUrl}/api/admin/sync-official`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${syncToken}` },
  body: JSON.stringify({ version, extensions: meta, prune: true }),
});
const metaData = await metaRes.json().catch(() => ({}));
if (!metaRes.ok) {
  console.error(`  Registry returned ${metaRes.status}:`, JSON.stringify(metaData));
  process.exit(1);
}
console.log(`  synced ${metaData.synced} extension records`);
if (metaData.pruned?.length) console.log(`  pruned orphans: ${metaData.pruned.join(', ')}`);
if (metaData.errors?.length) console.warn(`  errors:`, metaData.errors);

if (noUpload) {
  console.log('\n--no-upload set; skipping package upload phase');
  process.exit(0);
}

// ── Phase 2: build + package + upload ZIPs ───────────────────────────────────
console.log('\n— Phase 2: build + package + upload ZIPs via /api/admin/upload-package/:name');

// Verify `zip` is available
const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', [ZIP], { encoding: 'utf8' });
if (which.status !== 0) {
  console.error(`ERROR: '${ZIP}' command not found on PATH. Install Info-ZIP, set ZIP=path/to/zip, or pass --no-upload.`);
  process.exit(1);
}

let uploaded = 0;
const uploadErrors = [];

for (const ext of extensions) {
  // Sanity-check the committed bundle matches the committed
  // manifest.integrity.engineSha256 BEFORE uploading. If they disagree,
  // the engine will reject the extension at enable-time with a hash
  // mismatch — fail here with a clear message instead.
  if (ext.contributes.engine !== false) {
    const bundlePath = join(ext.dir, 'engine', 'index.js');
    const manifestPath = join(ext.dir, 'manifest.json');
    if (!existsSync(bundlePath)) {
      console.error(`  ✗ ${ext.name}: engine/index.js missing — run \`bunx @zveltio/cli extension pack --dir ${ext.dir}\` before sync`);
      uploadErrors.push(`${ext.name}: missing bundle`);
      continue;
    }
    const { createHash } = await import('node:crypto');
    const actualHash = createHash('sha256').update(readFileSync(bundlePath)).digest('hex');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const declared = manifest?.integrity?.engineSha256;
    if (declared && declared !== actualHash) {
      console.error(
        `  ✗ ${ext.name}: manifest engineSha256 (${declared.slice(0, 12)}…) ≠ bundle hash (${actualHash.slice(0, 12)}…) — re-pack before sync`,
      );
      uploadErrors.push(`${ext.name}: hash drift`);
      continue;
    }
  }

  const tmp = mkdtempSync(join(tmpdir(), 'zveltio-pkg-'));
  const zipPath = join(tmp, 'package.zip');

  // Build a clean ZIP of the extension dir contents (NO top-level folder),
  // excluding node_modules, .git, dist, *.log, etc. engine/index.js — the
  // canonical committed bundle whose hash matches the manifest — is included.
  const zipArgs = [
    '-r', '-q', zipPath, '.',
    '-x', 'node_modules/*', '-x', '.git/*', '-x', 'dist/*', '-x', '*.log', '-x', '.DS_Store',
    // check-version-bumped.ts mirrors this list: keep the two in step.
    // Served by the registry from the metadata phase; in the archive it would
    // change the bytes of versions engines already pinned (installed_sha256).
    '-x', 'CHANGELOG.md',
  ];
  const zr = spawnSync(ZIP, zipArgs, { cwd: ext.dir, encoding: 'utf8' });

  if (zr.status !== 0) {
    const msg = (zr.stderr || zr.stdout || '').trim();
    console.error(`  ✗ ${ext.name}: zip failed — ${msg}`);
    uploadErrors.push(`${ext.name}: zip failed`);
    rmSync(tmp, { recursive: true, force: true });
    continue;
  }

  if (!existsSync(zipPath)) {
    console.error(`  ✗ ${ext.name}: zip produced no file`);
    uploadErrors.push(`${ext.name}: no zip output`);
    rmSync(tmp, { recursive: true, force: true });
    continue;
  }

  const bytes = readFileSync(zipPath);
  rmSync(tmp, { recursive: true, force: true });

  // Trust-chain header (alpha.124): send the publisher-computed
  // archive hash so the registry verifies the upload bytes match
  // before accepting. Mismatch = MITM/proxy mutation in transit.
  const { createHash } = await import('node:crypto');
  const publisherArchiveSha = createHash('sha256').update(bytes).digest('hex');

  const url = `${registryUrl}/api/admin/upload-package/${encodeURIComponent(ext.name)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/zip',
      'Authorization': `Bearer ${syncToken}`,
      'X-Manifest-Archive-Sha256': publisherArchiveSha,
    },
    body: bytes,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error(`  ✗ ${ext.name}: upload ${res.status} — ${body.slice(0, 160)}`);
    uploadErrors.push(`${ext.name}: ${res.status}`);
    continue;
  }

  const j = await res.json().catch(() => ({}));
  // The registry keeps a version's stored bytes when only zip metadata
  // (mtimes) differs, and answers 409 for other contents under that version.
  if (j.unchanged) {
    console.log(`  = ${ext.name}  ${j.version} unchanged — stored archive kept`);
    continue;
  }
  console.log(`  ✓ ${ext.name}  (${(bytes.length / 1024).toFixed(1)} KB → ${j.storage_key ?? 'r2'})`);
  uploaded++;
}

console.log(`\nUploaded ${uploaded}/${extensions.length} packages.`);
if (uploadErrors.length) {
  console.warn('Upload errors:', uploadErrors);
  process.exit(1);
}
