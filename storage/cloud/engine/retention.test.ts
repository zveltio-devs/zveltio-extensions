// Which rules run, what a run records and what it takes out, over an in-memory
// data API. What `host.files.expire` deletes is tested in the engine
// (ext-job-expire.test.ts).
import { describe, expect, it } from 'bun:test';
import { retentionJobs } from './retention';

type Row = Record<string, any>;

function fake(rules: Row[], expire: (rule: Row, call: number) => { ids: string[]; more: boolean }) {
  const db: Record<string, Row[]> = {
    cloud_retention_policies: rules,
    cloud_retention_runs: [],
    cloud_file_versions: [
      { id: 'v1', file_id: 'f1', version_file_id: 'f1' },
      { id: 'v2', file_id: 'f1', version_file_id: 'new' },
    ],
    cloud_favorites: [
      { id: 'a', file_id: 'f1' },
      { id: 'b', file_id: 'kept' },
    ],
  };
  const asked: Row[] = [];
  const host = {
    collections: {
      list: async (c: string, q: Row) => {
        const hit = (r: Row) =>
          Object.entries(q.filter as Row).every(([k, v]) => (v?.in ? v.in.includes(r[k]) : r[k] === v));
        const records = db[c]!.filter(hit);
        return { records: (q.order === 'desc' ? records.reverse() : records).slice(0, q.limit) };
      },
      insert: async (c: string, data: Row) => void db[c]!.push(data),
      delete: async (c: string, id: string) => {
        db[c] = db[c]!.filter((r) => r.id !== id);
      },
    },
    files: {
      expire: async (rule: Row) => {
        asked.push(rule);
        return expire(rule, asked.length);
      },
    },
  };
  return { db, asked, run: () => retentionJobs.retention({}, host as never) };
}
const rule = (o: Row = {}) => ({
  id: 'r1',
  folder_path: 'Scans',
  file_extension: null,
  delete_after_days: 30,
  is_active: true,
  ...o,
});
const refuse = (code: string) => () => {
  throw Object.assign(new Error(code), { code });
};

describe('the retention job', () => {
  it('runs active rules only, and records what each deleted', async () => {
    const f = fake([rule({ file_extension: '.pdf' }), rule({ id: 'off', is_active: false })], () => ({
      ids: ['f1', 'f2'],
      more: false,
    }));
    await f.run();
    expect(f.asked).toEqual([{ folder: 'Scans', olderThanDays: 30, extension: 'pdf' }]);
    expect(f.db.cloud_retention_runs).toEqual([{ rule_id: 'r1', deleted_files: 2 }]);
    expect(f.db.cloud_file_versions!.map((r) => r.id)).toEqual(['v2']);
    expect(f.db.cloud_favorites!.map((r) => r.id)).toEqual(['b']);
  });

  it('asks again while there is more, up to ten calls a night, and records one row', async () => {
    const f = fake([rule()], (_r, n) => ({ ids: [`x${n}`], more: true }));
    await f.run();
    expect(f.asked.length).toBe(10);
    expect(f.db.cloud_retention_runs).toEqual([{ rule_id: 'r1', deleted_files: 10 }]);
  });

  it('records nothing for a night with nothing to delete', async () => {
    const f = fake([rule()], () => ({ ids: [], more: false }));
    await f.run();
    expect(f.db.cloud_retention_runs).toEqual([]);
  });

  it('records a missing folder once, and still runs the next rule', async () => {
    const f = fake([rule(), rule({ id: 'r2', folder_path: 'Old' })], (r) =>
      r.folder === 'Scans' ? refuse('folder_not_found')() : { ids: ['f9'], more: false },
    );
    await f.run();
    await f.run();
    const rows = f.db.cloud_retention_runs!;
    expect(rows.filter((r) => r.problem)).toEqual([
      { rule_id: 'r1', deleted_files: 0, problem: 'folder_not_found' },
    ]);
    expect(rows.filter((r) => r.rule_id === 'r2').length).toBe(2);
  });

  it('never runs a rule without a folder or an age', async () => {
    const f = fake([rule({ folder_path: null }), rule({ id: 'r2', delete_after_days: null })], () => ({
      ids: ['f1'],
      more: false,
    }));
    await f.run();
    expect(f.asked).toEqual([]);
    expect(f.db.cloud_retention_runs!.map((r) => r.problem)).toEqual(['incomplete', 'incomplete']);
  });

  it('fails on any other error, so the engine rolls the night back', async () => {
    const f = fake([rule()], refuse('capability_required'));
    await expect(f.run()).rejects.toThrow('capability_required');
  });
});
