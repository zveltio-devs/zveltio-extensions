// `generate` over the SDK's test host: what it reads, writes and answers.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';
import { documentActions as a } from './actions';

type Row = Record<string, unknown>;
const year = new Date().getFullYear();
const t1 = uid('t1');
const old = uid('old');
const files = { files: { write: { name: 'doc.pdf', maxBytes: 10_000 } } };

/** `staleReads`: how many times another request takes the number first. */
function fakeHost(opts: { failPdf?: boolean; seq?: Row; staleReads?: number } = {}) {
  let stale = opts.staleReads ?? 0;
  const host = testHost({
    dir: new URL('..', import.meta.url),
    actions: a,
    with: [{ dir: new URL('../../document-templates', import.meta.url) }],
    pdf: (html) => {
      if (opts.failPdf) throw new Error('renderer down');
      return new TextEncoder().encode(`%PDF ${html}`);
    },
    beforeWrite: ({ op, collection, rows }) => {
      if (op !== 'update' || collection !== 'document_number_sequences' || stale-- <= 0) return;
      const row = rows(collection)[0]!;
      row.next_number = Number(row.next_number) + 1;
    },
  });
  seed(host, 'document_templates', { id: t1, name: 'Offer', html_body: '<h1>{{name}}</h1>{{_document_number}}', is_active: true });
  seed(host, 'document_templates', { id: old, name: 'Old', html_body: '<p/>', is_active: false });
  if (opts.seq) seed(host, 'document_number_sequences', { template_id: t1, ...opts.seq });
  return {
    host,
    generate: (input: Row) => host.action('generate', input, files) as Promise<Row>,
    docs: () => host.rows('generated_documents'),
    seqs: () => host.rows('document_number_sequences'),
  };
}

describe('generate', () => {
  it('starts the numbering on first use, records the document and stores the PDF', async () => {
    const { host, generate, docs, seqs } = fakeHost();
    const out = await generate({ template_id: t1, variables_data: { name: '<b>x' }, expires_hours: 1 });
    expect(out.file).toBe(host.stored[0]!.id);
    expect(seqs()).toMatchObject([{ template_id: t1, next_number: 2, reset_year: year }]);
    expect(docs()).toMatchObject([{ template_id: t1, template_name: 'Offer', document_number: `DOC-${year}-0001` }]);
    expect(docs()[0]!.expires_at).toBeString();
    expect((docs()[0]!.variables_used as Row)._document_number).toBe(`DOC-${year}-0001`);
    expect(host.stored).toMatchObject([{ contentType: 'application/pdf' }]);
  });

  it('html answers the document and the escaped html, and stores no file', async () => {
    const { host, generate } = fakeHost({ seq: { prefix: 'DOC', next_number: 7, year_reset: true, reset_year: year } });
    const out = await generate({ template_id: t1, variables_data: { name: '<b>x' }, output_format: 'html' });
    expect(out.html).toBe(`<h1>&lt;b&gt;x</h1>DOC-${year}-0007`);
    expect((out.document as Row).document_number).toBe(`DOC-${year}-0007`);
    expect(out.file).toBeUndefined();
    expect(host.stored).toHaveLength(0);
  });

  it('numbers without the year when the sequence does not reset, and restarts a stale year', async () => {
    const plain = fakeHost({ seq: { prefix: 'INV', next_number: 3, year_reset: false } });
    expect((await plain.generate({ template_id: t1, output_format: 'html' })).document).toMatchObject({ document_number: 'INV-0003' });
    const last = fakeHost({ seq: { prefix: 'INV', next_number: 40, year_reset: true, reset_year: year - 1 } });
    await last.generate({ template_id: t1, output_format: 'html' });
    expect(last.docs()[0]!.document_number).toBe(`INV-${year}-0001`);
    expect(last.seqs()[0]).toMatchObject({ next_number: 2, reset_year: year });
  });

  it('reads again when another request took the number, and gives up after five tries', async () => {
    const seq = { prefix: 'DOC', next_number: 1, year_reset: false, reset_year: year };
    const one = fakeHost({ seq, staleReads: 1 });
    await one.generate({ template_id: t1, output_format: 'html' });
    expect(one.docs()[0]!.document_number).toBe('DOC-0002');
    const busy = fakeHost({ seq, staleReads: 99 });
    await expect(busy.generate({ template_id: t1, output_format: 'html' })).rejects.toMatchObject({ status: 409 });
    expect(busy.docs()).toHaveLength(0);
  });

  it('refuses a missing template (404) and an inactive one (400) before taking a number', async () => {
    const { generate, seqs } = fakeHost();
    await expect(generate({ template_id: uid('nope') })).rejects.toMatchObject({ status: 404 });
    await expect(generate({ template_id: old })).rejects.toMatchObject({ status: 400 });
    expect(seqs()).toHaveLength(0);
  });

  it('a failed PDF leaves no document, no number and no file', async () => {
    const { host, generate, docs, seqs } = fakeHost({ failPdf: true });
    await expect(generate({ template_id: t1 })).rejects.toThrow('renderer down');
    expect([docs(), seqs(), host.stored]).toEqual([[], [], []]);
  });

  it('pdf on an engine without host.pdf fails plainly', async () => {
    await expect(a.generate({ template_id: t1 }, { files: {} } as never)).rejects.toThrow('host.pdf');
  });
});
