// The forms actions over the SDK's test host, which answers as the data API does.
import { describe, expect, it } from "bun:test";
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../testing/seed';
import { ActionRefusal } from "@zveltio/sdk/extension";
import { answers, formsActions as a, nextRun, score } from "./actions";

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

const REC = uid("record");
const CONTACT = [
	{ key: "email", label: "Email", required: true },
	{ key: "note", label: "Note" },
];
const INSPECTION = [
	{ key: "brakes", label: "Brakes", type: "checkbox", required: true, weight: 3, assignee: "u1" },
	{ key: "lights", label: "Lights", type: "checkbox", weight: 1 },
	{ key: "remarks", label: "Remarks" },
];

async function setup() {
	const f = fakeHost();
	const { host } = f;
	const contact = seed(host, "forms", { name: "Contact", slug: "contact" });
	const inspection = seed(host, "forms", {
		name: "Inspection",
		slug: "inspection",
		collection: "vehicles",
		pass_threshold: 75,
	});
	const setFields = async (form: Row, fields: Row[]) => {
		f.rows("form_fields").splice(0, Infinity, ...f.rows("form_fields").filter((r) => r.form_id !== form.id));
		// Stored last to first: the order is `position`, not the insert.
		for (const [position, field] of [...fields.entries()].reverse())
			seed(host, "form_fields", { ...field, form_id: form.id, position });
	};
	await setFields(contact, CONTACT);
	await setFields(inspection, INSPECTION);
	return { ...f, contact, inspection, setFields };
}

describe("submit", () => {
	it("keeps only the form's fields, one answer row each, closed at once", async () => {
		const { host, rows } = await setup();
		const { submission_id } = (await host.action('submit', { slug: "contact", data: { email: "a@b.c", is_admin: true } })) as Row;
		const [sub] = rows("form_submissions");
		expect(sub).toMatchObject({ id: submission_id, data: { email: "a@b.c" }, time_to_complete_minutes: 0, score: null });
		expect(sub.completed_at).toBeTruthy();
		expect(rows("form_answers").map((r) => [r.field_id, r.value])).toEqual([["email", '"a@b.c"']]);
		await refusal(host.action('answer', { submission_id, answers: { note: "x" } }), "submission_closed");
	});

	it("refuses an inactive form, and a missing required answer", async () => {
		const { host, rows } = await setup();
		await refusal(host.action('submit', { slug: "inspection", data: { brakes: true } }), "form_for_records");
		rows("forms")[0].active = false;
		await refusal(host.action('submit', { slug: "contact", data: { email: "a@b.c" } }), "form_not_found");
		expect(() => answers(CONTACT, { email: "", note: "x" })).toThrow("Missing required fields: Email");
		expect(() => answers(INSPECTION, { brakes: false })).toThrow("Missing required fields: Brakes");
	});
});

describe("a response attached to a record", () => {
	it("starts with an empty answer per field carrying the field's assignee", async () => {
		const { host, rows, inspection } = await setup();
		await host.action('attach', { form_id: inspection.id, collection: "vehicles", record_id: REC });
		expect(rows("form_submissions")[0]).toMatchObject({ name: "Inspection", collection: "vehicles", record_id: REC });
		expect(rows("form_answers").map((r) => [r.field_id, r.value, r.assignee_user_id])).toEqual([
			["brakes", null, "u1"],
			["lights", null, null],
			["remarks", null, null],
		]);
	});

	it("is complete at once when the form has no required field", async () => {
		const { host, rows, contact, setFields } = await setup();
		await setFields(contact, [{ key: "note", label: "Note" }]);
		await host.action('attach', { form_id: contact.id, collection: "vehicles", record_id: REC });
		expect(rows("form_submissions")[0].completed_at).toBeTruthy();
	});

	it("refuses a form for another collection, or no longer in use", async () => {
		const { host, rows, inspection } = await setup();
		await refusal(host.action('attach', { form_id: inspection.id, collection: "drivers", record_id: REC }), "form_collection_mismatch");
		rows("forms")[1].active = false;
		await refusal(host.action('attach', { form_id: inspection.id, collection: "vehicles", record_id: REC }), "form_inactive");
	});

	it("completes once every required field is answered, reopens when one is emptied, and scores the weights", async () => {
		const { host, rows, inspection } = await setup();
		const sub = (await host.action('attach', { form_id: inspection.id, collection: "vehicles", record_id: REC })) as Row;
		await host.action('answer', { submission_id: sub.id, answers: { lights: true, remarks: "ok" } });
		let s = rows("form_submissions")[0];
		expect(s).toMatchObject({ score: 25, passed: false, data: { brakes: null, lights: true, remarks: "ok" } });
		expect(s.completed_at).toBeNull();
		s.created_at = new Date(Date.now() - 60_000).toISOString();

		await host.action('answer', { submission_id: sub.id, answers: { brakes: true } });
		s = rows("form_submissions")[0];
		expect(s).toMatchObject({ score: 100, passed: true });
		expect(s.completed_at).toBeTruthy();
		expect(s.time_to_complete_minutes).toBe(1);
		expect(s.score_snapshot).toMatchObject({ earned: 4, possible: 4, pass_threshold: 75 });

		const brakes = rows("form_answers").find((r) => r.field_id === "brakes") as Row;
		await host.action('updateAnswer', { id: brakes.id, value: false });
		s = rows("form_submissions")[0];
		expect(s).toMatchObject({ completed_at: null, time_to_complete_minutes: null, score: 25 });
		expect((rows("form_answers").find((r) => r.field_id === "brakes") as Row).answered_at).toBeNull();
	});

	it("a note moves nothing; a stray field is refused; a field added later gets its row", async () => {
		const { host, rows, inspection, setFields } = await setup();
		const sub = (await host.action('attach', { form_id: inspection.id, collection: "vehicles", record_id: REC })) as Row;
		const lights = rows("form_answers").find((r) => r.field_id === "lights") as Row;
		await host.action('updateAnswer', { id: lights.id, notes: "bulb dim", time_spent_minutes: 5 });
		expect(rows("form_submissions")[0].score).toBe(0);
		expect(rows("form_answers").find((r) => r.id === lights.id)).toMatchObject({ notes: "bulb dim", time_spent_minutes: 5 });

		await refusal(host.action('answer', { submission_id: sub.id, answers: { is_admin: true } }), "field_not_in_form");
		await setFields(inspection, [...INSPECTION, { key: "tyres", label: "Tyres", type: "checkbox" }]);
		await host.action('answer', { submission_id: sub.id, answers: { tyres: true } });
		expect(rows("form_answers").filter((r) => r.field_id === "tyres")).toHaveLength(1);
	});

	it("deleteSubmission removes a response; an unknown one is refused", async () => {
		const { host, rows, inspection } = await setup();
		const sub = (await host.action('attach', { form_id: inspection.id, collection: "vehicles", record_id: REC })) as Row;
		await host.action('deleteSubmission', { id: sub.id });
		expect(rows("form_submissions")).toHaveLength(0);
		await refusal(host.action('deleteSubmission', { id: sub.id }), "submission_not_found");
	});
});

describe("score", () => {
	it("is null when no field has a weight, and has no verdict without a threshold", () => {
		expect(score(CONTACT, {}, 50).score).toBeNull();
		expect(score(INSPECTION, { brakes: true }, null)).toMatchObject({ score: 75, passed: null });
	});
});

describe("runDueRecurrences", () => {
	it("attaches one response per due schedule, moves it past now, and skips a form for another collection", async () => {
		const { host, rows, inspection } = await setup();
		const past = new Date(Date.now() - 20 * 86_400_000).toISOString();
		seed(host, "form_recurrences", { form_id: inspection.id, collection: "vehicles", record_id: REC, frequency: "weekly", next_run_at: past });
		const bad = seed(host, "form_recurrences", { form_id: inspection.id, collection: "drivers", record_id: REC, frequency: "daily", next_run_at: past });
		const out = (await host.action('runDueRecurrences', {})) as { triggered: number; skipped: Row[] };
		expect(out.triggered).toBe(1);
		expect(out.skipped).toEqual([{ schedule_id: bad.id, error: "form_collection_mismatch" }]);
		expect(rows("form_submissions")).toHaveLength(1);
		expect(Date.parse(String(rows("form_recurrences")[0].next_run_at))).toBeGreaterThan(Date.now());
		expect((await host.action('runDueRecurrences', {})) as Row).toMatchObject({ triggered: 0 });
	});

	it("nextRun keeps a month-end date on the last day of a shorter month", () => {
		expect(nextRun(new Date("2026-01-31T09:00:00Z"), "monthly").toISOString()).toBe("2026-02-28T09:00:00.000Z");
		expect(nextRun(new Date("2026-11-30T09:00:00Z"), "quarterly").toISOString()).toBe("2027-02-28T09:00:00.000Z");
		// A month end stays one: no drift to the 28th.
		let d = new Date("2026-01-31T09:00:00Z");
		const ends = [];
		for (let i = 0; i < 3; i++) ends.push((d = nextRun(d, "monthly")).toISOString().slice(0, 10));
		expect(ends).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
		expect(nextRun(new Date("2026-03-15T09:00:00Z"), "monthly").toISOString().slice(0, 10)).toBe("2026-04-15");
	});
});
