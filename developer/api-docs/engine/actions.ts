import { type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { buildPostman, buildSpec, type ReadableCollection } from './spec.js';

// Publishing a changelog entry stamps the day it went public, as 1.x did on
// `POST /changelogs/:id/publish`. Both fields are written only by these actions
// (`writtenBy`, ADR 0013), so a published entry always carries its date. Who may
// publish is the engine's rule on `apidoc_changelogs` (`execute`).

type Host = Parameters<ExtensionAction>[1];

const C = 'apidoc_changelogs';

async function publish(input: unknown, host: Host) {
  const { id } = input as { id: string };
  return host.collections.update(
    C,
    id,
    { is_published: true, published_at: todayIn(host.timezone) },
    { expect: { is_published: [false] } },
  );
}

/** Takes the entry off the public list; its date stays until it is published again. */
async function unpublish(input: unknown, host: Host) {
  const { id } = input as { id: string };
  return host.collections.update(C, id, { is_published: false }, { expect: { is_published: [true] } });
}

// The two documents describe what the CALLER may read: the engine's catalogue
// (`GET /api/data` as the caller), never every collection's definition. The
// server is relative: the file does not know the address the caller used.
async function spec(host: Host) {
  const { collections } = (await host.collections.catalog()) as { collections: ReadableCollection[] };
  return buildSpec(collections, '/');
}

async function json(host: Host, doc: unknown) {
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  const bytes = new TextEncoder().encode(JSON.stringify(doc, null, 2));
  return { file: (await host.files.put(bytes, { contentType: 'application/json' })).id };
}

/** The OpenAPI 3 document of the data API, as the caller may use it. */
async function openapi(_input: unknown, host: Host) {
  return json(host, await spec(host));
}

/** The same, as a Postman collection; `{{baseUrl}}` is left for the caller to set. */
async function postman(_input: unknown, host: Host) {
  return json(host, buildPostman(await spec(host)));
}

export const apiDocsActions: Record<string, ExtensionAction> = { publish, unpublish, openapi, postman };
