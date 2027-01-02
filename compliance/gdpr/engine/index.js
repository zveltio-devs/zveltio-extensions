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
// engine/actions.ts
var CONSENTS = "gdpr_consent_records";
var REQUESTS = "gdpr_subject_requests";
var DECISIONS = "gdpr_request_decisions";
var RESPONSE_DAYS = 30;
var NEXT = {
  pending: ["in_progress", "completed", "rejected", "withdrawn"],
  in_progress: ["completed", "rejected", "withdrawn"],
  completed: [],
  rejected: [],
  withdrawn: []
};
var busy = (err) => err.code === "precondition_failed";
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace("_", " ")}.`);
  return row;
}
async function move(host, collection, id, field, from, data) {
  try {
    return await host.collections.update(collection, id, data, {
      expect: { [field]: [from == null ? null : String(from)] }
    });
  } catch (err) {
    if (busy(err)) {
      throw new ActionRefusal(409, "record_busy", "The record was changed by another request; reload and try again.");
    }
    throw err;
  }
}
var giveConsent = async (input, host) => {
  const d = input;
  return host.collections.insert(CONSENTS, {
    purpose: d.purpose,
    subject: d.subject ?? null,
    granted: d.granted,
    processing_activity_id: d.processing_activity_id ?? null,
    source: d.source ?? "web",
    expires_at: d.expires_at ?? null
  });
};
var withdrawConsent = async (input, host) => {
  const { id } = input;
  const consent = await load(host, CONSENTS, id, "consent");
  if (consent.withdrawn_at != null) {
    throw new ActionRefusal(409, "already_withdrawn", "This consent is already withdrawn.");
  }
  return move(host, CONSENTS, id, "withdrawn_at", null, {
    granted: false,
    withdrawn_at: new Date().toISOString()
  });
};
var submitRequest = async (input, host) => {
  const d = input;
  const due = new Date(`${todayIn(host.timezone)}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + RESPONSE_DAYS);
  return host.collections.insert(REQUESTS, {
    request_type: d.request_type,
    subject: d.subject ?? null,
    description: d.description ?? null,
    status: "pending",
    due_date: due.toISOString().slice(0, 10)
  });
};
var withdrawRequest = async (input, host) => {
  const { id } = input;
  const request = await load(host, REQUESTS, id, "request");
  const from = String(request.status);
  if (!NEXT[from]?.includes("withdrawn")) {
    throw new ActionRefusal(409, "invalid_transition", `A ${from} request cannot become withdrawn.`);
  }
  return move(host, REQUESTS, id, "status", from, { status: "withdrawn" });
};
var setRequestStatus = async (input, host) => {
  const d = input;
  const request = await load(host, REQUESTS, d.id, "request");
  const from = String(request.status);
  if (!NEXT[from]?.includes(d.status)) {
    throw new ActionRefusal(409, "invalid_transition", `A ${from} request cannot become ${d.status}.`);
  }
  if (d.status === "rejected" && !d.notes?.trim()) {
    throw new ActionRefusal(400, "reason_required", "A rejected request records the reason (GDPR Art. 12(4)).");
  }
  const updated = await move(host, REQUESTS, d.id, "status", from, {
    status: d.status,
    completed_at: d.status === "completed" ? new Date().toISOString() : null
  }).catch((err) => {
    if (err.code !== "row_level_security_violation")
      throw err;
    throw new ActionRefusal(403, "decider_is_member", "You are a member of this tenant, and a member changes only their own requests. Ask an administrator to give you another grade (viewer) beside the role that decides requests.");
  });
  await host.collections.insert(DECISIONS, {
    request_id: d.id,
    from_status: from,
    to_status: d.status,
    notes: d.notes ?? null
  });
  return updated;
};
var gdprActions = {
  giveConsent,
  withdrawConsent,
  submitRequest,
  withdrawRequest,
  setRequestStatus
};

// engine/index.ts
var extension = {
  actions: gdprActions
};
var engine_default = extension;
export {
  engine_default as default
};
