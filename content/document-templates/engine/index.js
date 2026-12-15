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
// engine/actions.ts
var TEMPLATES = "document_templates";
var RENDERS = "document_renders";
var ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
function populatePlaceholders(template, variables) {
  return template.replace(/\{\{(\w+(?:\.\w+)*)\}\}/g, (_match, key) => {
    let value = variables;
    for (const k of key.split(".")) {
      value = value?.[k];
      if (value === undefined || value === null)
        return "";
    }
    const text = value instanceof Date ? value.toLocaleDateString("ro-RO") : String(value);
    return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
  });
}
function pdfOptions(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const out = {};
  const pageSize = o.pageSize ?? o.page_size;
  if (pageSize != null)
    out.pageSize = pageSize;
  if (o.orientation != null)
    out.orientation = o.orientation;
  if (o.margin != null)
    out.margin = o.margin;
  return out;
}
var generate = async (input, host) => {
  const { id, variables = {} } = input;
  if (!host.pdf || !host.files)
    throw new Error("This engine gives actions no host.pdf or host.files.");
  const template = await host.collections.read(TEMPLATES, id);
  if (!template)
    throw new ActionRefusal(404, "template_not_found", "No such template.");
  if (!template.is_active)
    throw new ActionRefusal(400, "template_inactive", "Template is not active.");
  await host.collections.insert(RENDERS, { template_id: template.id, variables });
  const html = populatePlaceholders(String(template.html_body), variables);
  const pdf = await host.pdf.render(html, pdfOptions(template.pdf_options));
  const stored = await host.files.put(pdf, { contentType: "application/pdf" });
  return { file: stored.id };
};
var documentTemplateActions = { generate };

// engine/index.ts
var extension = {
  name: "content/document-templates",
  category: "content",
  mountStrategy: "subapp",
  actions: documentTemplateActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
