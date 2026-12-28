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
// engine/sms.ts
var SETTINGS = "sms_settings";
var TEMPLATES = "sms_templates";
var MESSAGES = "sms_messages";
function interpolate(template, variables) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => variables[key] ?? "");
}
async function twilioSignature(authToken, url, params) {
  const sorted = [...params].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const payload = url + sorted.map(([k, v]) => k + v).join("");
  const enc = new TextEncoder;
  const key = await crypto.subtle.importKey("raw", enc.encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, [
    "sign"
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payload)));
  return btoa(String.fromCharCode(...mac));
}

// engine/actions.ts
var send = async (input, host) => {
  const i = input;
  let body = i.body?.trim() ? i.body : "";
  let provider = i.provider;
  if (i.template_id) {
    const t = await host.collections.read(TEMPLATES, i.template_id);
    if (!t)
      throw new ActionRefusal(404, "template_not_found", "No such SMS template.");
    body = interpolate(String(t.body), i.variables ?? {});
    provider ??= t.provider;
  }
  if (!body)
    throw new ActionRefusal(422, "body_required", "Write the message or pick a template.");
  const message = await host.collections.insert(MESSAGES, {
    provider: provider ?? "twilio",
    to_number: i.to,
    body,
    status: "pending"
  });
  await host.enqueue("deliver", { id: message.id });
  return message;
};
var smsActions = { send };

// engine/routes.ts
var answer = (body, status) => Response.json(body, { status });
function sameText(a, b) {
  if (a.length !== b.length)
    return false;
  let d = 0;
  for (let i = 0;i < a.length; i++)
    d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
var twilioStatus = async (request, { host }) => {
  const signature = request.headers.get("x-twilio-signature") ?? "";
  if (!signature)
    return answer({ error: "Missing X-Twilio-Signature" }, 400);
  const form = await request.formData().catch(() => null);
  if (!form)
    return answer({ error: "Invalid form data" }, 400);
  const params = [];
  form.forEach((v, k) => {
    if (typeof v === "string")
      params.push([k, v]);
  });
  const field = (k) => params.find(([n]) => n === k)?.[1];
  const { enqueue, own } = host;
  if (!own || !enqueue)
    throw new Error("sms: the Twilio callback needs data:system");
  const { records } = await own.list(SETTINGS, { limit: 1, count: "none" });
  const s = records[0];
  if (!s?.twilio_auth_token)
    return answer({ error: "Invalid signature" }, 403);
  const url = s.twilio_webhook_url ? String(s.twilio_webhook_url) : request.url;
  const expected = await twilioSignature(String(s.twilio_auth_token), url, params);
  if (!sameText(expected, signature))
    return answer({ error: "Invalid signature" }, 403);
  const sid = field("MessageSid");
  const status = field("MessageStatus");
  if (!sid || !status)
    return answer({ error: "Missing MessageSid or MessageStatus" }, 400);
  const error = field("ErrorCode");
  await enqueue("deliveryStatus", { sid, status, ...error ? { error } : {} });
  return answer({ received: true }, 200);
};

// engine/index.ts
var extension = {
  name: "sms",
  category: "sms",
  mountStrategy: "subapp",
  actions: smsActions,
  routes: { twilioStatus },
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
