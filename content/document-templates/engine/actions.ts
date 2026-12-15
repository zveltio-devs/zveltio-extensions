import { ActionRefusal, type ExtensionAction, type PdfRenderOptions } from '@zveltio/sdk/extension';

// Templates and their render log are declared collections served by the data
// API; template history is the engine's record revisions (`/api/revisions`).
// `generate` renders a PDF: the template is read and the render is logged
// through `host.collections` as the caller, so who may generate is who may
// read the template and create in `document_renders`. Nothing here decides it.
// An action is one transaction: a failed render rolls the render row back.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const TEMPLATES = 'document_templates';
const RENDERS = 'document_renders';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * `{{key}}` and `{{a.b}}` from the variables, HTML-escaped; a missing value
 * renders empty. 1.x inserted values raw, so a caller's variable could add
 * markup — an `<img src>` the PDF renderer would fetch — to the document.
 */
export function populatePlaceholders(template: string, variables: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+(?:\.\w+)*)\}\}/g, (_match, key: string) => {
    let value: unknown = variables;
    for (const k of key.split('.')) {
      value = (value as Record<string, unknown> | null | undefined)?.[k];
      if (value === undefined || value === null) return '';
    }
    const text = value instanceof Date ? value.toLocaleDateString('ro-RO') : String(value);
    return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
  });
}

/** Only the page settings `host.pdf.render` takes; the engine refuses any other key. 1.x stored `page_size`. */
export function pdfOptions(raw: unknown): Row {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Row;
  const out: Row = {};
  const pageSize = o.pageSize ?? o.page_size;
  if (pageSize != null) out.pageSize = pageSize;
  if (o.orientation != null) out.orientation = o.orientation;
  if (o.margin != null) out.margin = o.margin;
  return out;
}

/**
 * Render the template with the variables into a stored PDF of the caller's own
 * (ADR 0052): the request's `$files.write` names it, and the result `{ file }`
 * is what a front end offers to save.
 */
const generate: ExtensionAction = async (input, host) => {
  const { id, variables = {} } = input as { id: string; variables?: Record<string, unknown> };
  // Present from engine 3.0.0-beta.147; the manifest asks for later.
  if (!host.pdf || !host.files)
    throw new Error('This engine gives actions no host.pdf or host.files.');
  const template = await host.collections.read(TEMPLATES, id);
  if (!template) throw new ActionRefusal(404, 'template_not_found', 'No such template.');
  if (!template.is_active)
    throw new ActionRefusal(400, 'template_inactive', 'Template is not active.');

  // Logged before the PDF is made, so a caller who may not log a render gets no document.
  await host.collections.insert(RENDERS, { template_id: template.id, variables });
  const html = populatePlaceholders(String(template.html_body), variables);
  const pdf = await host.pdf.render(html, pdfOptions(template.pdf_options) as PdfRenderOptions);
  const stored = await host.files.put(pdf, { contentType: 'application/pdf' });
  return { file: stored.id };
};

export const documentTemplateActions = { generate };
