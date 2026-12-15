import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';
import { renderTemplate } from './lib/doc-template.js';

// Generated documents, their numbering and their signatures are declared
// collections served by the data API. `generate` issues a document: the
// template (`content/document-templates`) is read, the number is taken and the
// document is recorded through `host.collections` as the caller. An action is
// one transaction: a refused write or a failed PDF keeps no document and takes
// no number. Nothing here decides who may do it.
//
// A signature is a row of `document_signatures`, created by the signer through
// the data API, so the engine stamps who signed (ADR 0015).

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const TEMPLATES = 'document_templates';
const DOCS = 'generated_documents';
const SEQUENCES = 'document_number_sequences';

const conflict = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';

/**
 * The template's next number, `PREFIX-YEAR-0001` (or `PREFIX-0001` without the
 * yearly reset). The sequence row is created on first use. The update expects
 * the number it read: the engine locks the row and compares, so a concurrent
 * issue waits for the first one's commit, finds the number taken and reads
 * again. Two first uses of one template still meet the unique `template_id`:
 * the second fails with 409 and the request rolls back.
 */
async function nextNumber(host: Host, templateId: string): Promise<string> {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 5; attempt++) {
    const list = await host.collections.list(SEQUENCES, {
      limit: 1,
      filter: { template_id: { eq: templateId } },
    });
    const seq = (list.records as Row[])[0];
    if (!seq) {
      const created = await host.collections.insert(SEQUENCES, {
        template_id: templateId,
        next_number: 2,
        reset_year: year,
      });
      return `${created.prefix}-${year}-0001`;
    }
    const reset = Boolean(seq.year_reset) && Number(seq.reset_year) !== year;
    const n = reset ? 1 : Number(seq.next_number);
    try {
      await host.collections.update(
        SEQUENCES,
        String(seq.id),
        { next_number: n + 1, reset_year: year },
        {
          expect: {
            next_number: [seq.next_number as number],
            reset_year: [(seq.reset_year ?? null) as number | null],
          },
        },
      );
    } catch (err) {
      if (conflict(err)) continue;
      throw err;
    }
    const padded = String(n).padStart(4, '0');
    return seq.year_reset ? `${seq.prefix}-${year}-${padded}` : `${seq.prefix}-${padded}`;
  }
  throw new ActionRefusal(
    409,
    'numbering_busy',
    'Could not take a number: the sequence kept changing, try again.',
  );
}

type GenerateInput = {
  template_id: string;
  variables_data?: Record<string, unknown>;
  source_record_id?: string;
  source_collection?: string;
  output_format?: 'pdf' | 'html';
  expires_hours?: number;
};

/**
 * Number and record a document from a template. `html` answers `{ document, html }`;
 * `pdf` (the default) stores the PDF as a file of the caller's own (ADR 0052) —
 * the request's `$files.write` names it — and answers `{ document, file }`.
 */
const generate: ExtensionAction = async (input, host) => {
  const data = input as GenerateInput;
  const format = data.output_format ?? 'pdf';
  // Present from engine 3.0.0-beta.147; the manifest asks for later.
  if (format === 'pdf' && (!host.pdf || !host.files))
    throw new Error('This engine gives actions no host.pdf or host.files.');
  const template = await host.collections.read(TEMPLATES, data.template_id);
  if (!template) throw new ActionRefusal(404, 'template_not_found', 'No such template.');
  if (!template.is_active)
    throw new ActionRefusal(400, 'template_inactive', 'Template is not active.');

  const documentNumber = await nextNumber(host, String(template.id));
  const variables = {
    ...(data.variables_data ?? {}),
    _document_number: documentNumber,
    _generated_at: new Date().toLocaleDateString('ro-RO'),
  };
  const html = renderTemplate(String(template.html_body ?? ''), variables);
  const document = await host.collections.insert(DOCS, {
    template_id: template.id,
    template_name: template.name,
    document_number: documentNumber,
    source_collection: data.source_collection ?? null,
    source_record_id: data.source_record_id ?? null,
    variables_used: variables,
    expires_at: data.expires_hours
      ? new Date(Date.now() + data.expires_hours * 3_600_000).toISOString()
      : null,
  });
  if (format === 'html') return { document, html };

  const pdf = await host.pdf!.render(html);
  const stored = await host.files!.put(pdf, { contentType: 'application/pdf' });
  return { document, file: stored.id };
};

export const documentActions = { generate };
