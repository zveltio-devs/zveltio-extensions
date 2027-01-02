// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/library.ts
var UPLOADS = "cloud_document_uploads";
var rows = async (c, collection, filter, sort = "created_at") => (await c.list(collection, { filter, sort, order: "desc", limit: 200, count: "none" })).records;
var clearUploads = async (_input, host) => {
  const before = new Date(Date.now() - 86400000).toISOString();
  for (const old of await rows(host.collections, UPLOADS, { created_at: { lt: before } })) {
    await host.collections.delete(UPLOADS, String(old.id));
  }
};
var libraryJobs = { clearUploads };

// engine/retention.ts
var RULES = "cloud_retention_policies";
var RUNS = "cloud_retention_runs";
var MAX_BATCHES = 10;
var PAGE = 60;
var PROBLEMS = new Set(["folder_not_found", "invalid_rule"]);
async function forget(host, collection, field, ids) {
  const { records } = await host.collections.list(collection, {
    filter: { [field]: { in: ids } },
    limit: PAGE,
    count: "none"
  });
  for (const r of records)
    await host.collections.delete(collection, r.id);
}
async function report(host, rule, problem) {
  const { records } = await host.collections.list(RUNS, {
    filter: { rule_id: rule.id },
    sort: "created_at",
    order: "desc",
    limit: 1,
    count: "none"
  });
  if (records[0]?.problem === problem)
    return;
  await host.collections.insert(RUNS, { rule_id: rule.id, deleted_files: 0, problem });
}
var applyRules = async (_input, host) => {
  if (!host.files)
    throw new Error("This engine gives jobs no host.files.");
  const { records } = await host.collections.list(RULES, {
    filter: { is_active: true },
    sort: "created_at",
    order: "asc",
    limit: 200,
    count: "none"
  });
  let batches = 0;
  for (const rule of records) {
    if (!rule.folder_path || !rule.delete_after_days) {
      await report(host, rule, "incomplete");
      continue;
    }
    let deleted = 0;
    let more = true;
    while (more && batches < MAX_BATCHES) {
      batches++;
      let out;
      try {
        out = await host.files.expire({
          folder: rule.folder_path,
          olderThanDays: Number(rule.delete_after_days),
          ...rule.file_extension ? { extension: rule.file_extension.replace(/^\./, "") } : {}
        });
      } catch (err) {
        const code = err.code;
        if (typeof code !== "string" || !PROBLEMS.has(code))
          throw err;
        await report(host, rule, code);
        break;
      }
      deleted += out.ids.length;
      more = out.more;
      if (out.ids.length > 0) {
        await forget(host, "cloud_file_versions", "version_file_id", out.ids);
        await forget(host, "cloud_favorites", "file_id", out.ids);
      }
    }
    if (deleted > 0)
      await host.collections.insert(RUNS, { rule_id: rule.id, deleted_files: deleted });
  }
};
var retentionJobs = { retention: applyRules };

// engine/jobs.ts
var jobs_default = { ...retentionJobs, ...libraryJobs };
export {
  jobs_default as default
};
