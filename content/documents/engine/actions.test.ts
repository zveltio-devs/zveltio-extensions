// `generate` over an in-memory data API, PDF renderer and file store. What the
// data API checks (grants, the unique template key, `expect`'s row lock) is
// tested in the engine; this proves what the action reads, writes and answers.
import { describe, expect, it } from 'bun:test';
import { documentActions as a } from './actions';

type Row = Record<string, unknown>;
const year = new Date().getFullYear();

function fakeHost(opts: { failPdf?: boolean; seq?: Row; staleReads?: number } = {}) {
  const templates: Row[] = [
    {
      id: 't1',
      name: 'Offer',
      html_body: '<h1>{{name}}</h1>{{_document_number}}',
      is_active: true,
    },
    { id: 'old', name: 'Old', html_body: '<p/>', is_active: false },
  ];
  const seqs: Row[] = opts.seq ? [{ id: 's1', template_id: 't1', ...opts.seq }] : [];
  const docs: Row[] = [];
  const put: unknown[] = [];
  let stale = opts.staleReads ?? 0;
  const host = {
    collections: {
      read: async (_c: string, id: string) => templates.find((t) => t.id === id) ?? null,
      list: async () => ({ records: seqs.map((s) => ({ ...s })) }),
      insert: async (c: string, data: Row) => {
        const row = {
          id: `${c}-1`,
          ...(c === 'document_number_sequences' ? { prefix: 'DOC' } : {}),
          ...data,
        };
        (c === 'generated_documents' ? docs : seqs).push(row);
        return row;
      },
      update: async (
        _c: string,
        _id: string,
        data: Row,
        o?: { expect?: Record<string, unknown[]> },
      ) => {
        const row = seqs[0]!;
        if (stale-- > 0) {
          row.next_number = Number(row.next_number) + 1; // another request took it
          throw Object.assign(new Error('changed'), { code: 'precondition_failed' });
        }
        for (const [k, vs] of Object.entries(o?.expect ?? {})) {
          if (!vs.includes((row[k] ?? null) as never))
            throw Object.assign(new Error('changed'), { code: 'precondition_failed' });
        }
        return Object.assign(row, data);
      },
    },
    pdf: {
      render: async (html: string) => {
        if (opts.failPdf) throw new Error('renderer down');
        return new TextEncoder().encode(`%PDF ${html}`);
      },
    },
    files: {
      put: async (_b: Uint8Array, o: unknown) => {
        put.push(o);
        return { id: 'file-1' };
      },
    },
  };
  return { host: host as never, docs, seqs, put };
}

describe('generate', () => {
  it('starts the numbering on first use, records the document and stores the PDF', async () => {
    const { host, docs, seqs, put } = fakeHost();
    const out = (await a.generate(
      { template_id: 't1', variables_data: { name: '<b>x' }, expires_hours: 1 },
      host,
    )) as Row;
    expect(out.file).toBe('file-1');
    expect(seqs[0]).toMatchObject({ template_id: 't1', next_number: 2, reset_year: year });
    expect(docs[0]).toMatchObject({
      template_id: 't1',
      template_name: 'Offer',
      document_number: `DOC-${year}-0001`,
    });
    expect(docs[0]!.expires_at).toBeString();
    expect((docs[0]!.variables_used as Row)._document_number).toBe(`DOC-${year}-0001`);
    expect(put).toEqual([{ contentType: 'application/pdf' }]);
  });

  it('html answers the document and the escaped html, and stores no file', async () => {
    const { host, put } = fakeHost({
      seq: { prefix: 'DOC', next_number: 7, year_reset: true, reset_year: year },
    });
    const out = (await a.generate(
      { template_id: 't1', variables_data: { name: '<b>x' }, output_format: 'html' },
      host,
    )) as Row;
    expect(out.html).toBe(`<h1>&lt;b&gt;x</h1>DOC-${year}-0007`);
    expect((out.document as Row).document_number).toBe(`DOC-${year}-0007`);
    expect(out.file).toBeUndefined();
    expect(put).toHaveLength(0);
  });

  it('numbers without the year when the sequence does not reset, and restarts a stale year', async () => {
    const plain = fakeHost({ seq: { prefix: 'INV', next_number: 3, year_reset: false } });
    expect(
      ((await a.generate({ template_id: 't1', output_format: 'html' }, plain.host)) as Row)
        .document,
    ).toMatchObject({ document_number: 'INV-0003' });
    const old = fakeHost({
      seq: { prefix: 'INV', next_number: 40, year_reset: true, reset_year: year - 1 },
    });
    await a.generate({ template_id: 't1', output_format: 'html' }, old.host);
    expect(old.docs[0]!.document_number).toBe(`INV-${year}-0001`);
    expect(old.seqs[0]).toMatchObject({ next_number: 2, reset_year: year });
  });

  it('reads again when another request took the number, and gives up after five tries', async () => {
    const seq = { prefix: 'DOC', next_number: 1, year_reset: false, reset_year: year };
    const one = fakeHost({ seq, staleReads: 1 });
    await a.generate({ template_id: 't1', output_format: 'html' }, one.host);
    expect(one.docs[0]!.document_number).toBe('DOC-0002');
    const busy = fakeHost({ seq, staleReads: 99 });
    await expect(
      a.generate({ template_id: 't1', output_format: 'html' }, busy.host),
    ).rejects.toMatchObject({ status: 409 });
    expect(busy.docs).toHaveLength(0);
  });

  it('refuses a missing template (404) and an inactive one (400) before taking a number', async () => {
    const { host, seqs } = fakeHost();
    await expect(a.generate({ template_id: 'nope' }, host)).rejects.toMatchObject({ status: 404 });
    await expect(a.generate({ template_id: 'old' }, host)).rejects.toMatchObject({ status: 400 });
    expect(seqs).toHaveLength(0);
  });

  it('a failed PDF throws, so the request rolls back the document and the number', async () => {
    const { host, put } = fakeHost({ failPdf: true });
    await expect(a.generate({ template_id: 't1' }, host)).rejects.toThrow('renderer down');
    expect(put).toHaveLength(0);
  });

  it('pdf on an engine without host.pdf fails plainly; html still works', async () => {
    const { host } = fakeHost();
    delete (host as { pdf?: unknown }).pdf;
    await expect(a.generate({ template_id: 't1' }, host)).rejects.toThrow('host.pdf');
    await a.generate({ template_id: 't1', output_format: 'html' }, host);
  });
});
