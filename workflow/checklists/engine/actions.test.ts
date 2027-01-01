// The checklists actions on `testHost`. The engine's own data API and its checks are
// tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from "bun:test";
import { type TestHost, testHost } from '@zveltio/sdk/testing';
import { reading, seed, uid } from '../../../testing/seed';
import { ActionRefusal } from "@zveltio/sdk/extension";
import jobs from "./jobs";
import { checklistsActions as a, nextRun, weightedScore } from "./actions";

type Row = Record<string, unknown>;

function fakeHost() {
	const host = reading(testHost({ dir: new URL("..", import.meta.url), actions: a, jobs }));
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

const REC = uid("vehicle");

async function setup() {
	const f = fakeHost();
	const t = seed(f.host, "checklist_templates", { name: "Inspection", collection: "vehicles" });
	const req = seed(f.host, "checklist_template_items", { template_id: t.id, label: "Brakes", required: true, order_idx: 1 });
	const opt = seed(f.host, "checklist_template_items", { template_id: t.id, label: "Wipers", required: false, order_idx: 2 });
	const scheme = seed(f.host, "checklist_scoring_schemes", {
		template_id: t.id,
		name: "safety",
		method: "weighted_completion",
		pass_threshold: 50,
		is_active: true,
	});
	return { ...f, t, req, opt, scheme };
}

const attach = (host: Pick<TestHost, "action">, template_id: string) =>
	host.action('attachChecklist', { collection: "vehicles", record_id: REC, name: "Monthly", template_id }) as Promise<Row & { items: Row[] }>;

describe("attachChecklist", () => {
	it("copies the template's items in order, linked for scoring", async () => {
		const { host, t, req, opt } = await setup();
		const cl = await attach(host, String(t.id));
		expect(cl.items.map((i) => [i.label, i.template_item_id])).toEqual([
			["Brakes", req.id],
			["Wipers", opt.id],
		]);
	});

	it("refuses another collection's template, an inactive one, and template plus items", async () => {
		const { host, t, rows } = await setup();
		await refusal(
			host.action('attachChecklist', { collection: "people", record_id: REC, name: "x", template_id: t.id }),
			"template_collection_mismatch",
		);
		await refusal(
			host.action('attachChecklist', { collection: "vehicles", record_id: REC, name: "x", template_id: t.id, items: [] }),
			"template_or_items",
		);
		rows("checklist_templates")[0].is_active = false;
		await refusal(attach(host, String(t.id)), "template_inactive");
	});
});

describe("ticking", () => {
	it("completes on the last required item, reopens on untick, and rescores every change", async () => {
		const { host, rows, t, req, opt, scheme } = await setup();
		await host.action('setSchemeWeights', { id: scheme.id, weights: [{ template_item_id: req.id, weight: 3 }, { template_item_id: opt.id, weight: 1 }] });
		const cl = await attach(host, String(t.id));
		const [brakes, wipers] = cl.items;

		await host.action('updateItem', { id: brakes.id, checked: true });
		const done = rows("checklists")[0];
		expect(done.completed_at).toBeTruthy();
		expect(Number(done.time_to_complete_minutes)).toBeGreaterThanOrEqual(1);
		expect(rows("checklist_scores")).toHaveLength(1);
		expect(rows("checklist_scores")[0]).toMatchObject({ score: 75, passed: true, scheme_name: "safety" });

		// An optional item ticked after completion still moves the score, on the same row.
		await host.action('updateItem', { id: wipers.id, checked: true, notes: "new blades" });
		expect(rows("checklist_scores")).toHaveLength(1);
		expect(rows("checklist_scores")[0].score).toBe(100);
		expect(rows("checklist_items")[1]).toMatchObject({ notes: "new blades", checked: true });

		await host.action('checkItems', { item_ids: [brakes.id, wipers.id], checked: false });
		expect(rows("checklists")[0].completed_at).toBeNull();
		expect(rows("checklist_items").every((i) => !i.checked && i.checked_at === null)).toBe(true);
		expect(rows("checklist_scores")[0]).toMatchObject({ score: 0, passed: false });
	});

	it("refuses a bulk tick naming a missing item before writing anything", async () => {
		const { host, rows, t } = await setup();
		const cl = await attach(host, String(t.id));
		await refusal(
			host.action('checkItems', { item_ids: [cl.items[0].id, uid("nope")], checked: true }),
			"item_not_found",
		);
		expect(rows("checklist_items").some((i) => i.checked)).toBe(false);
	});
});

describe("setSchemeWeights", () => {
	it("replaces the set and refuses another template's item", async () => {
		const { host, rows, req, opt, scheme } = await setup();
		await host.action('setSchemeWeights', { id: scheme.id, weights: [{ template_item_id: req.id, weight: 2 }] });
		await host.action('setSchemeWeights', { id: scheme.id, weights: [{ template_item_id: opt.id, weight: 1 }] });
		expect(rows("checklist_scheme_weights").map((w) => w.template_item_id)).toEqual([opt.id]);
		await refusal(
			host.action('setSchemeWeights', { id: scheme.id, weights: [{ template_item_id: scheme.id, weight: 1 }] }),
			"item_not_in_template",
		);
	});
});

describe("setItemWeight", () => {
	it("gives, changes and takes out one item's weight, and refuses another template's item", async () => {
		const { host, rows, req, opt, scheme } = await setup();
		const set = (template_item_id: unknown, weight: number) =>
			host.action('setItemWeight', { id: scheme.id, template_item_id, weight });
		const weights = () => rows("checklist_scheme_weights").map((w) => [w.template_item_id, w.weight]);
		await set(req.id, 3);
		await set(opt.id, 1);
		await set(opt.id, 2);
		expect(weights()).toEqual([[req.id, 3], [opt.id, 2]]);
		await set(req.id, 0);
		expect(weights()).toEqual([[opt.id, 2]]);
		const other = seed(host, "checklist_template_items", { template_id: uid("other"), label: "x" });
		await refusal(set(other.id, 1), "item_not_in_template");
	});
});

describe("runDueRecurrences", () => {
	it("runs from the clock, and leaves the rest to the next run once it has written enough", async () => {
		const { host, rows, t } = await setup();
		for (let i = 0; i < 80; i++)
			seed(host, "checklist_recurrences", {
				template_id: t.id, collection: "vehicles", record_id: REC, frequency: "daily",
				next_run_at: new Date(Date.now() - 1000).toISOString(),
			});
		await host.job("recurrences");
		const first = rows("checklists").length;
		expect(first).toBeGreaterThan(50);
		expect(first).toBeLessThan(80);
		await host.job("recurrences");
		expect(rows("checklists")).toHaveLength(80);
	});


	it("creates one linked checklist per due schedule and moves it past now", async () => {
		const { host, rows, t, req } = await setup();
		seed(host, "checklist_recurrences", {
			template_id: t.id,
			collection: "vehicles",
			record_id: REC,
			frequency: "daily",
			next_run_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
		});
		const out = (await host.action('runDueRecurrences', {})) as { triggered: number };
		expect(out.triggered).toBe(1);
		// Linked to the template item: 1.x left recurring checklists unscorable.
		expect(rows("checklist_items")[0].template_item_id).toBe(req.id);
		expect(Date.parse(String(rows("checklist_recurrences")[0].next_run_at))).toBeGreaterThan(Date.now());
		expect(((await host.action('runDueRecurrences', {})) as { triggered: number }).triggered).toBe(0);
	});
});

describe("helpers", () => {
	it("nextRun clamps month ends", () => {
		expect(nextRun(new Date("2026-01-31T08:00:00Z"), "monthly").toISOString()).toBe("2026-02-28T08:00:00.000Z");
		expect(nextRun(new Date("2026-11-30T08:00:00Z"), "quarterly").toISOString()).toBe("2027-02-28T08:00:00.000Z");
		expect(nextRun(new Date("2026-11-01T08:00:00Z"), "weekly").toISOString()).toBe("2026-11-08T08:00:00.000Z");
	});

	it("weightedScore leaves unweighted items out and scores nothing it does not cover", () => {
		const items = [
			{ template_item_id: "a", checked: true, label: "A" },
			{ template_item_id: "b", checked: false, label: "B" },
		];
		expect(weightedScore(items, new Map([["a", 1]]), null)?.score).toBe(100);
		expect(weightedScore(items, new Map(), 50)).toBeNull();
	});
});

describe("review cases", () => {
	it("a note on a list with no required item does not complete it", async () => {
		const { host, rows } = fakeHost();
		const cl = (await host.action('attachChecklist', { collection: "vehicles", record_id: REC, name: "Ad hoc", items: [{ label: "Optional" }] })) as Row & { items: Row[] };
		await host.action('updateItem', { id: cl.items[0].id, notes: "later" });
		expect(rows("checklists")[0].completed_at).toBeNull();
	});

	it("a schedule on an inactive template is skipped, reported and stays due", async () => {
		const { host, rows, t } = await setup();
		rows("checklist_templates")[0].is_active = false;
		const due = new Date(Date.now() - 1000).toISOString();
		seed(host, "checklist_recurrences", {
			template_id: t.id,
			collection: "vehicles",
			record_id: REC,
			frequency: "weekly",
			next_run_at: due,
		});
		const out = (await host.action('runDueRecurrences', {})) as { triggered: number; skipped: Row[] };
		expect(out.triggered).toBe(0);
		expect(out.skipped[0].error).toBe("template_inactive");
		expect(rows("checklist_recurrences")[0].next_run_at).toBe(due);
		expect(rows("checklists")).toHaveLength(0);
	});
});
