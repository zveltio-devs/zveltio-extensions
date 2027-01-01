// `generate` over the SDK's test host: what it reads, what it writes and what it
// hands back.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';
import { documentTemplateActions as a, pdfOptions, populatePlaceholders } from './actions';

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
  const files = { files: { write: { name: 'offer.pdf', maxBytes: 10_000 } } };
  function setup(template: Record<string, unknown> = {}, failPdf = false) {
    const options: unknown[] = [];
    const generate: typeof a.generate = (input, h) =>
      a.generate(input, { ...h, pdf: { render: (html, o) => (options.push(o), h.pdf!.render(html, o)) } });
    const host = testHost({
      dir: new URL('..', import.meta.url),
      actions: { ...a, generate },
      pdf: (html) => {
        if (failPdf) throw new Error('renderer down');
        return new TextEncoder().encode(`%PDF ${html}`);
      },
    });
    const { id } = seed(host, 'document_templates', {
      name: 'Offer',
      html_body: '<h1>{{client.name}}</h1>{{missing}}',
      is_active: true,
      pdf_options: { page_size: 'A5', orientation: 'landscape', margin: 20, title: 'x' },
      ...template,
    });
    return { host, id, options, renders: () => host.rows('document_renders') };
  }

  it('renders the filled template, logs the render, stores the PDF and answers its id', async () => {
    const { host, id, options, renders } = setup();
    const variables = { client: { name: 'Acme <img src=x>' } };
    const out = await host.action('generate', { id, variables }, files);
    expect(out).toEqual({ file: host.stored[0]!.id });
    expect(renders()).toMatchObject([{ template_id: id, variables }]);
    expect(options).toEqual([{ pageSize: 'A5', orientation: 'landscape', margin: 20 }]);
    expect(host.stored).toMatchObject([{ contentType: 'application/pdf' }]);
    expect(new TextDecoder().decode(host.stored[0]!.bytes)).toBe('%PDF <h1>Acme &lt;img src=x&gt;</h1>');
  });

  it('without variables renders with none', async () => {
    const { host, id, renders } = setup();
    await host.action('generate', { id }, files);
    expect(renders()[0]!.variables).toEqual({});
  });

  it('refuses a missing template with 404 and an inactive one with 400, logging nothing', async () => {
    const { host, id, renders } = setup({ is_active: false });
    await expect(host.action('generate', { id: uid('nope') }, files)).rejects.toMatchObject({ status: 404 });
    await expect(host.action('generate', { id }, files)).rejects.toMatchObject({ status: 400 });
    expect(renders()).toHaveLength(0);
  });

  it('a failed render leaves no render row and no file', async () => {
    const { host, id, renders } = setup({}, true);
    await expect(host.action('generate', { id }, files)).rejects.toThrow('renderer down');
    expect(renders()).toHaveLength(0);
    expect(host.stored).toHaveLength(0);
  });

  it('refuses plainly on an engine without host.pdf', async () => {
    await expect(a.generate({ id: uid('t') }, { files: {} } as never)).rejects.toThrow('host.pdf');
  });
});
