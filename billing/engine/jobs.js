// engine/lib/stripe-client.ts
var STATUSES = new Set([
  "incomplete",
  "incomplete_expired",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused"
]);
var SUBSCRIPTIONS = "billing_subscriptions";
var PLANS = "billing_plans";
var at = (s) => typeof s === "number" ? new Date(s * 1000).toISOString() : null;
async function first(host, collection, filter) {
  const res = await host.collections.list(collection, { filter, limit: 1, count: "none" });
  return (res.records ?? [])[0] ?? null;
}
var newer = (row, when) => row.last_event_at == null || new Date(row.last_event_at) <= new Date(when);
var unchangedSince = (row) => ({ expect: { last_event_at: [row.last_event_at ?? null] } });
var EVENTS = "billing_webhook_events";
async function applyStripeEvent(event, host) {
  if (await first(host, EVENTS, { event_id: event.id }))
    return;
  await applyEffect(event, host);
  try {
    await host.collections.insert(EVENTS, { event_id: event.id, event_type: event.type, payload: event });
  } catch (err) {
    if (err.status !== 409)
      throw err;
  }
}
async function applyEffect(event, host) {
  const obj = event.data.object;
  const when = new Date(event.created * 1000).toISOString();
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const status = event.type === "customer.subscription.deleted" ? "canceled" : String(obj.status);
      if (typeof obj.id !== "string" || !STATUSES.has(status))
        return;
      const item = obj.items?.data?.[0];
      const start = at(obj.current_period_start ?? item?.current_period_start);
      const end = at(obj.current_period_end ?? item?.current_period_end);
      const price = typeof item?.price?.id === "string" ? item.price.id : null;
      const plan = price ? await first(host, PLANS, { stripe_price_id: price }) : null;
      const row = await first(host, SUBSCRIPTIONS, { stripe_subscription_id: obj.id });
      const change = { status, last_event_at: when };
      if (plan)
        change.plan_id = plan.id;
      if (start)
        change.current_period_start = start;
      if (end)
        change.current_period_end = end;
      if (!row) {
        await host.collections.insert(SUBSCRIPTIONS, { stripe_subscription_id: obj.id, ...change });
      } else if (newer(row, when)) {
        await host.collections.update(SUBSCRIPTIONS, row.id, change, unchangedSince(row));
      }
      return;
    }
    case "invoice.payment_succeeded":
    case "invoice.payment_failed": {
      const sub = obj.subscription ?? obj.parent?.subscription_details?.subscription;
      if (typeof sub !== "string")
        return;
      const row = await first(host, SUBSCRIPTIONS, { stripe_subscription_id: sub });
      if (!row)
        throw new Error(`subscription ${sub} is not recorded yet; retrying ${event.id}`);
      if (row.status === "canceled" || !newer(row, when))
        return;
      const status = event.type === "invoice.payment_succeeded" ? "active" : "past_due";
      await host.collections.update(SUBSCRIPTIONS, row.id, { status, last_event_at: when }, unchangedSince(row));
      return;
    }
  }
}

// engine/jobs.ts
var applyEvent = (input, host) => applyStripeEvent(input, host);
var jobs_default = { applyEvent };
export {
  jobs_default as default
};
