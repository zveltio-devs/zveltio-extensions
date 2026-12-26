import type { ExtensionAction, ExtensionJob, JobHost } from '@zveltio/sdk/extension';

// Retention rules delete stored files of a folder past an age. A rule does
// nothing until someone turns it on (`is_active`). The engine finds and deletes
// the files (`host.files.expire`, ADR 0091); this decides which rules run, and
// takes out the rows here that pointed at a deleted file.

const RULES = 'cloud_retention_policies';
const RUNS = 'cloud_retention_runs';
/** `expire` calls of a night, 500 files each: the rest go the next night. */
const MAX_BATCHES = 10;
/** Pages of rows deleted per batch, so a night stays inside the engine's 1,000 calls. */
const PAGE = 60;
/** What a refused rule records, by the engine's code; any other error fails the run. */
const PROBLEMS = new Set(['folder_not_found', 'invalid_rule']);

interface Rule {
  id: string;
  folder_path: string | null;
  file_extension: string | null;
  delete_after_days: number | null;
}

/** Take out up to PAGE rows of `collection` whose `field` names a deleted file. */
async function forget(host: JobHost, collection: string, field: string, ids: string[]) {
  const { records } = (await host.collections.list(collection, {
    filter: { [field]: { in: ids } },
    limit: PAGE,
    count: 'none',
  })) as { records: { id: string }[] };
  for (const r of records) await host.collections.delete(collection, r.id);
}

/** Record a refusal once, not every night it repeats. */
async function report(host: JobHost, rule: Rule, problem: string) {
  const { records } = (await host.collections.list(RUNS, {
    filter: { rule_id: rule.id },
    sort: 'created_at',
    order: 'desc',
    limit: 1,
    count: 'none',
  })) as { records: { problem: string | null }[] };
  if (records[0]?.problem === problem) return;
  await host.collections.insert(RUNS, { rule_id: rule.id, deleted_files: 0, problem });
}

const applyRules: ExtensionJob = async (_input, host) => {
  if (!host.files) throw new Error('This engine gives jobs no host.files.');
  const { records } = (await host.collections.list(RULES, {
    filter: { is_active: true },
    sort: 'created_at',
    order: 'asc',
    limit: 200,
    count: 'none',
  })) as { records: Rule[] };
  let batches = 0;
  for (const rule of records) {
    if (!rule.folder_path || !rule.delete_after_days) {
      await report(host, rule, 'incomplete');
      continue;
    }
    let deleted = 0;
    let more = true;
    while (more && batches < MAX_BATCHES) {
      batches++;
      let out: { ids: string[]; more: boolean };
      try {
        out = await host.files.expire({
          folder: rule.folder_path,
          olderThanDays: Number(rule.delete_after_days),
          ...(rule.file_extension ? { extension: rule.file_extension.replace(/^\./, '') } : {}),
        });
      } catch (err) {
        const code = (err as { code?: unknown }).code;
        if (typeof code !== 'string' || !PROBLEMS.has(code)) throw err;
        await report(host, rule, code);
        break;
      }
      deleted += out.ids.length;
      more = out.more;
      if (out.ids.length > 0) {
        await forget(host, 'cloud_file_versions', 'version_file_id', out.ids);
        await forget(host, 'cloud_favorites', 'file_id', out.ids);
      }
    }
    if (deleted > 0) await host.collections.insert(RUNS, { rule_id: rule.id, deleted_files: deleted });
  }
};

/** The night's work, now. */
const applyRetention: ExtensionAction = async (_input, host) => {
  await host.enqueue('retention', {});
  return { queued: true };
};

export const retentionJobs = { retention: applyRules };
export const retentionActions = { applyRetention };
