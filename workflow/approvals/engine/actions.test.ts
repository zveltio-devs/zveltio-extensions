// The approvals actions on `testHost`. The engine's own data API and its
// checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from "bun:test";
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';
import { ActionRefusal } from "@zveltio/sdk/extension";
import { approvalsActions as a } from "./actions";

type Row = Record<string, unknown>;

function fakeHost() {
	const host = testHost({ dir: new URL('..', import.meta.url), actions: a });
	return { host, rows: host.rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
	const err = await p.then(
		() => null,
		(e) => e,
	);
	expect(err).toBeInstanceOf(ActionRefusal);
	expect((err as { code: string }).code).toBe(code);
};

async function setup() {
	const f = fakeHost();
	const wf = seed(f.host, "approval_workflows", { name: "Spend", collection: "expenses", is_active: true });
	// Inserted out of order: the request follows step_order.
	const s2 = seed(f.host, "approval_steps", { workflow_id: wf.id, step_order: 2, name: "Finance" });
	const s1 = seed(f.host, "approval_steps", { workflow_id: wf.id, step_order: 1, name: "Manager", deadline_hours: 24 });
	const open = () =>
		f.host.action('requestApproval', { workflow_id: wf.id, collection: "expenses", record_id: uid("e1") }) as Promise<Row>;
	return { ...f, wf, s1, s2, open };
}

describe("requestApproval", () => {
	it("opens at the first step with its deadline", async () => {
		const { open, s1 } = await setup();
		const rq = await open();
		expect(rq).toMatchObject({ status: "pending", current_step_id: s1.id, priority: "normal" });
		expect(Date.parse(String(rq.sla_due_at))).toBeGreaterThan(Date.now() + 23 * 3_600_000);
	});

	it("refuses another collection, an inactive workflow and one without steps", async () => {
		const { host, rows, wf } = await setup();
		await refusal(host.action('requestApproval', { workflow_id: wf.id, collection: "leave", record_id: uid("x") }), "workflow_collection_mismatch");
		rows("approval_steps").length = 0;
		await refusal(host.action('requestApproval', { workflow_id: wf.id, collection: "expenses", record_id: uid("x") }), "workflow_has_no_steps");
		rows("approval_workflows")[0].is_active = false;
		await refusal(host.action('requestApproval', { workflow_id: wf.id, collection: "expenses", record_id: uid("x") }), "workflow_inactive");
	});
});

describe("decide", () => {
	it("moves step by step, records each decision, and approves after the last", async () => {
		const { host, rows, open, s2 } = await setup();
		const rq = await open();
		const mid = (await host.action('decide', { id: rq.id, decision: "approved" })) as Row;
		expect(mid).toMatchObject({ status: "pending", current_step_id: s2.id, sla_due_at: null });
		const done = (await host.action('decide', { id: rq.id, decision: "approved", comment: "ok" })) as Row;
		expect(done).toMatchObject({ status: "approved", current_step_id: null });
		expect(rows("approval_decisions").map((d) => d.step_name)).toEqual(["Manager", "Finance"]);
		await refusal(host.action('decide', { id: rq.id, decision: "approved" }), "request_not_pending");
	});

	it("a rejection ends the request with its reason", async () => {
		const { host, open } = await setup();
		const rq = await open();
		expect(await host.action('decide', { id: rq.id, decision: "rejected", comment: "too much" })).toMatchObject({
			status: "rejected",
			rejection_reason: "too much",
		});
	});

	it("decideMany reports what it could not decide and decides the rest", async () => {
		const { host, open } = await setup();
		const r1 = await open();
		const r2 = await open();
		await host.action('cancel', { id: r2.id });
		const out = (await host.action('decideMany', { ids: [r1.id, r2.id, uid("nope")], decision: "rejected" })) as Row;
		expect(out).toMatchObject({ succeeded: 1, failed: 2 });
		expect((out.results as Row[]).map((r) => r.error ?? "ok")).toEqual(["ok", "request_not_pending", "request_not_found"]);
	});
});

describe("cancel and markOverdue", () => {
	it("cancels only a pending request", async () => {
		const { host, open } = await setup();
		const rq = await open();
		expect(await host.action('cancel', { id: rq.id })).toMatchObject({ status: "cancelled" });
		await refusal(host.action('cancel', { id: rq.id }), "request_not_pending");
	});

	it("flags a pending request past its deadline once", async () => {
		const { host, rows, open } = await setup();
		await open();
		rows("approval_requests")[0].sla_due_at = new Date(Date.now() - 1000).toISOString();
		rows("approval_requests")[0].sla_breached = false;
		expect(await host.action('markOverdue', {})).toEqual({ newly_breached: 1 });
		expect(await host.action('markOverdue', {})).toEqual({ newly_breached: 0 });
	});
});
