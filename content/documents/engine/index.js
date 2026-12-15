// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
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
// engine/lib/doc-template.ts
function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function renderTemplate(template, variables) {
  return template.replace(/\{\{([^}]+)\}\}/g, (_match, key) => {
    const value = variables[key.trim()];
    if (value === null || value === undefined)
      return "";
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return escapeHtml(new Date(value).toLocaleDateString("ro-RO"));
    }
    if (typeof value === "number")
      return escapeHtml(value.toLocaleString("ro-RO"));
    return escapeHtml(String(value));
  });
}

// engine/actions.ts
var TEMPLATES = "document_templates";
var DOCS = "generated_documents";
var SEQUENCES = "document_number_sequences";
var conflict = (err) => err.code === "precondition_failed";
async function nextNumber(host, templateId) {
  const year = new Date().getFullYear();
  for (let attempt = 0;attempt < 5; attempt++) {
    const list = await host.collections.list(SEQUENCES, {
      limit: 1,
      filter: { template_id: { eq: templateId } }
    });
    const seq = list.records[0];
    if (!seq) {
      const created = await host.collections.insert(SEQUENCES, {
        template_id: templateId,
        next_number: 2,
        reset_year: year
      });
      return `${created.prefix}-${year}-0001`;
    }
    const reset = Boolean(seq.year_reset) && Number(seq.reset_year) !== year;
    const n = reset ? 1 : Number(seq.next_number);
    try {
      await host.collections.update(SEQUENCES, String(seq.id), { next_number: n + 1, reset_year: year }, {
        expect: {
          next_number: [seq.next_number],
          reset_year: [seq.reset_year ?? null]
        }
      });
    } catch (err) {
      if (conflict(err))
        continue;
      throw err;
    }
    const padded = String(n).padStart(4, "0");
    return seq.year_reset ? `${seq.prefix}-${year}-${padded}` : `${seq.prefix}-${padded}`;
  }
  throw new ActionRefusal(409, "numbering_busy", "Could not take a number: the sequence kept changing, try again.");
}
var generate = async (input, host) => {
  const data = input;
  const format = data.output_format ?? "pdf";
  if (format === "pdf" && (!host.pdf || !host.files))
    throw new Error("This engine gives actions no host.pdf or host.files.");
  const template = await host.collections.read(TEMPLATES, data.template_id);
  if (!template)
    throw new ActionRefusal(404, "template_not_found", "No such template.");
  if (!template.is_active)
    throw new ActionRefusal(400, "template_inactive", "Template is not active.");
  const documentNumber = await nextNumber(host, String(template.id));
  const variables = {
    ...data.variables_data ?? {},
    _document_number: documentNumber,
    _generated_at: new Date().toLocaleDateString("ro-RO")
  };
  const html = renderTemplate(String(template.html_body ?? ""), variables);
  const document = await host.collections.insert(DOCS, {
    template_id: template.id,
    template_name: template.name,
    document_number: documentNumber,
    source_collection: data.source_collection ?? null,
    source_record_id: data.source_record_id ?? null,
    variables_used: variables,
    expires_at: data.expires_hours ? new Date(Date.now() + data.expires_hours * 3600000).toISOString() : null
  });
  if (format === "html")
    return { document, html };
  const pdf = await host.pdf.render(html);
  const stored = await host.files.put(pdf, { contentType: "application/pdf" });
  return { document, file: stored.id };
};
var documentActions = { generate };

// engine/index.ts
var extension = {
  name: "content/documents",
  category: "content",
  mountStrategy: "subapp",
  actions: documentActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
