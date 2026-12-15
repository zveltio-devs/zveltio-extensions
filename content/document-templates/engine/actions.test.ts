// `generate` over an in-memory data API, PDF renderer and file store. What the
// data API checks (rules, grants, the unique keys) is tested in the engine;
// this proves what the action reads, what it writes and what it hands back.
import { describe, expect, it } from 'bun:test';
import { documentTemplateActions as a, pdfOptions, populatePlaceholders } from './actions';

type Row = Record<string, unknown>;

function fakeHost(templates: Row[], opts: { failPdf?: boolean } = {}) {
  const renders: Row[] = [];
  const rendered: { html: string; options: unknown }[] = [];
  const put: { bytes: Uint8Array; options: unknown }[] = [];
  const host = {
    collections: {
      read: async (c: string, id: string) =>
        c === 'document_templates' ? (templates.find((t) => t.id === id) ?? null) : null,
      insert: async (c: string, data: Row) => {
        if (c !== 'document_renders') throw new Error(`unexpected insert into ${c}`);
        renders.push(data);
        return { id: `r${renders.length}`, ...data };
      },
    },
    pdf: {
      render: async (html: string, options?: unknown) => {
        if (opts.failPdf) throw new Error('renderer down');
        rendered.push({ html, options });
        return new TextEncoder().encode(`%PDF ${html}`);
      },
    },
    files: {
      put: async (bytes: Uint8Array, options: unknown) => {
        put.push({ bytes, options });
        return { id: 'file-1' };
      },
    },
  };
  return { host: host as never, renders, rendered, put };
}

const offer = {
  id: 't1',
  name: 'Offer',
  html_body: '<h1>{{client.name}}</h1>{{missing}}',
  is_active: true,
  pdf_options: { page_size: 'A5', orientation: 'landscape', margin: 20, title: 'x' },
};

describe('populatePlaceholders', () => {
  it('escapes values, walks dotted keys and renders a missing one empty', () => {
    expect(populatePlaceholders('{{a.b}}|{{x}}', { a: { b: '<img src=x>' } })).toBe(
      '&lt;img src=x&gt;|',
    );
  });
});

describe('pdfOptions', () => {
  it('keeps only the page settings, accepting 1.x page_size', () => {
    expect(
      pdfOptions({
        page_size: 'A5',
        orientation: 'landscape',
        margin: 20,
        title: 'x',
        format: 'A4',
      }),
    ).toEqual({
      pageSize: 'A5',
      orientation: 'landscape',
      margin: 20,
    });
    expect(pdfOptions(null)).toEqual({});
  });
});

describe('generate', () => {
  it('renders the filled template, logs the render, stores the PDF and answers its id', async () => {
    const { host, renders, rendered, put } = fakeHost([offer]);
    const out = await a.generate(
      { id: 't1', variables: { client: { name: 'Acme <img src=x>' } } },
      host,
    );
    expect(out).toEqual({ file: 'file-1' });
    expect(renders).toEqual([
      { template_id: 't1', variables: { client: { name: 'Acme <img src=x>' } } },
    ]);
    expect(rendered).toEqual([
      {
        html: '<h1>Acme &lt;img src=x&gt;</h1>',
        options: { pageSize: 'A5', orientation: 'landscape', margin: 20 },
      },
    ]);
    expect(put[0]!.options).toEqual({ contentType: 'application/pdf' });
  });

  it('without variables renders with none', async () => {
    const { host, renders } = fakeHost([offer]);
    await a.generate({ id: 't1' }, host);
    expect(renders[0]!.variables).toEqual({});
  });

  it('refuses a missing template with 404 and an inactive one with 400, logging nothing', async () => {
    const { host, renders } = fakeHost([{ ...offer, id: 'old', is_active: false }]);
    await expect(a.generate({ id: 'nope' }, host)).rejects.toMatchObject({ status: 404 });
    await expect(a.generate({ id: 'old' }, host)).rejects.toMatchObject({ status: 400 });
    expect(renders).toHaveLength(0);
  });

  it('a failed render throws, so the request rolls back the render row and stores no file', async () => {
    const { host, put } = fakeHost([offer], { failPdf: true });
    await expect(a.generate({ id: 't1' }, host)).rejects.toThrow('renderer down');
    expect(put).toHaveLength(0);
  });

  it('refuses plainly on an engine without host.pdf', async () => {
    const { host } = fakeHost([offer]);
    delete (host as { pdf?: unknown }).pdf;
    await expect(a.generate({ id: 't1' }, host)).rejects.toThrow('host.pdf');
  });
});
