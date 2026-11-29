import { describe, expect, it } from 'bun:test';
import { buildPostman, buildSpec } from './spec.js';

const readable = [
  {
    name: 'invoices',
    display_name: 'Invoices',
    fields: [
      { name: 'number', type: 'text', required: true },
      { name: 'total', type: 'decimal', readonly: true },
      { name: 'labels', type: 'tags' },
      { name: 'meta', type: 'json' },
    ],
  },
];

describe('developer/api-docs spec', () => {
  it('documents exactly the collections and fields it is given', () => {
    const spec = buildSpec(readable, 'https://x.test');
    expect(Object.keys(spec.paths).sort()).toEqual(['/api/data/invoices', '/api/data/invoices/{id}']);
    const props = spec.components.schemas.Invoices.properties;
    expect(Object.keys(props).sort()).toEqual(['created_at', 'id', 'labels', 'meta', 'number', 'total', 'updated_at']);
    expect(props.total).toEqual({ type: 'number', readOnly: true });
    expect(props.labels).toEqual({ type: 'array', items: { type: 'string' } });
    expect(props.meta).toEqual({});
    expect(spec.components.schemas.Invoices.required).toEqual(['number']);
    expect(buildSpec([], 'https://x.test').paths).toEqual({});
  });

  it('leaves the Postman base URL to the caller', () => {
    const postman = buildPostman(buildSpec(readable, '/'));
    expect(postman.variable).toEqual([{ key: 'baseUrl', value: '' }]);
    expect(postman.item[1].item[0].request.url.raw).toBe('{{baseUrl}}/api/data/invoices/:id');
  });
});
