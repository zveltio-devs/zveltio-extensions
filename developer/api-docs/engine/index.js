// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");
// /zveltio-extension/packages/sdk/src/extension/dates.ts
function todayIn(timeZone, now = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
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
// engine/spec.ts
function buildSpec(collections, baseUrl) {
  const FORMATS = {
    email: ["string", "email"],
    url: ["string", "uri"],
    decimal: ["number"],
    number: ["number"],
    float: ["number"],
    integer: ["integer"],
    boolean: ["boolean"],
    date: ["string", "date"],
    datetime: ["string", "date-time"],
    uuid: ["string", "uuid"],
    reference: ["string", "uuid"],
    file: ["string", "uuid"]
  };
  const idParam = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
  const ref = (t) => ({ $ref: `#/components/schemas/${t}` });
  const body = (t) => ({ required: true, content: { "application/json": { schema: ref(t) } } });
  const paths = {};
  const schemas = {};
  const tags = [];
  for (const col of collections) {
    const tag = col.display_name || col.name;
    const typeName = col.name.charAt(0).toUpperCase() + col.name.slice(1);
    const properties = {
      id: { type: "string", format: "uuid", readOnly: true },
      created_at: { type: "string", format: "date-time", readOnly: true },
      updated_at: { type: "string", format: "date-time", readOnly: true }
    };
    const required = [];
    for (const f of col.fields) {
      const [type, format] = FORMATS[f.type] ?? ["string"];
      const shape = f.type === "json" ? {} : f.type === "tags" ? { type: "array", items: { type: "string" } } : { type, ...format ? { format } : {} };
      properties[f.name] = {
        ...shape,
        ...f.description ? { description: f.description } : {},
        ...f.readonly ? { readOnly: true } : {}
      };
      if (f.required)
        required.push(f.name);
    }
    schemas[typeName] = { type: "object", properties, ...required.length ? { required } : {} };
    tags.push({ name: tag });
    paths[`/api/data/${col.name}`] = {
      get: {
        summary: `List ${tag}`,
        tags: [tag],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
          { name: "sort", in: "query", schema: { type: "string" } },
          { name: "order", in: "query", schema: { type: "string", enum: ["asc", "desc"] } }
        ],
        responses: {
          "200": {
            description: "Records",
            content: {
              "application/json": {
                schema: { type: "object", properties: { records: { type: "array", items: ref(typeName) } } }
              }
            }
          }
        }
      },
      post: {
        summary: `Create ${tag}`,
        tags: [tag],
        requestBody: body(typeName),
        responses: { "201": { description: "Created" }, "403": { description: "Not permitted" } }
      }
    };
    paths[`/api/data/${col.name}/{id}`] = {
      get: {
        summary: `Get ${tag}`,
        tags: [tag],
        parameters: [idParam],
        responses: { "200": { description: "Record" }, "404": { description: "Not found" } }
      },
      patch: {
        summary: `Update ${tag}`,
        tags: [tag],
        parameters: [idParam],
        requestBody: body(typeName),
        responses: { "200": { description: "Updated" }, "404": { description: "Not found" } }
      },
      delete: {
        summary: `Delete ${tag}`,
        tags: [tag],
        parameters: [idParam],
        responses: { "200": { description: "Deleted" }, "404": { description: "Not found" } }
      }
    };
  }
  return {
    openapi: "3.0.3",
    info: {
      title: "Zveltio data API",
      version: "1.0.0",
      description: "The collections you can read, as the data API serves them to you."
    },
    servers: [{ url: baseUrl }],
    security: [{ cookieAuth: [] }, { bearerAuth: [] }],
    tags,
    paths,
    components: {
      schemas,
      securitySchemes: {
        cookieAuth: { type: "apiKey", in: "cookie", name: "better-auth.session_token" },
        bearerAuth: { type: "http", scheme: "bearer" }
      }
    }
  };
}
function buildPostman(spec) {
  return {
    info: {
      name: spec.info.title,
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
    },
    item: Object.entries(spec.paths).map(([path, methods]) => ({
      name: path,
      item: Object.entries(methods).map(([method, op]) => ({
        name: op.summary,
        request: {
          method: method.toUpperCase(),
          url: { raw: `{{baseUrl}}${path.replace(/\{(\w+)\}/g, ":$1")}` },
          header: [{ key: "Content-Type", value: "application/json" }]
        }
      }))
    })),
    variable: [{ key: "baseUrl", value: "" }]
  };
}

// engine/actions.ts
var C = "apidoc_changelogs";
async function publish(input, host) {
  const { id } = input;
  return host.collections.update(C, id, { is_published: true, published_at: todayIn(host.timezone) }, { expect: { is_published: [false] } });
}
async function unpublish(input, host) {
  const { id } = input;
  return host.collections.update(C, id, { is_published: false }, { expect: { is_published: [true] } });
}
async function spec(host) {
  const { collections } = await host.collections.catalog();
  return buildSpec(collections, "/");
}
async function json(host, doc) {
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const bytes = new TextEncoder().encode(JSON.stringify(doc, null, 2));
  return { file: (await host.files.put(bytes, { contentType: "application/json" })).id };
}
async function openapi(_input, host) {
  return json(host, await spec(host));
}
async function postman(_input, host) {
  return json(host, buildPostman(await spec(host)));
}
var apiDocsActions = { publish, unpublish, openapi, postman };

// engine/index.ts
var extension = {
  name: "developer/api-docs",
  category: "developer",
  actions: apiDocsActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
