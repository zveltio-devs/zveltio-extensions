// The time-tracking actions on `testHost`, with invoicing's own actions on the
// same data, as the engine runs them for `host.actions.run`. The engine's own data API
// and its checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from "bun:test";
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { reading, seed, through, uid } from '../../../testing/seed';
import { ActionRefusal, type HostCollections, todayIn } from "@zveltio/sdk/extension";
import { invoicingActions } from "../../../finance/invoicing/engine/actions";
import { timeTrackingActions as a } from "./actions";

type Row = Record<string, unknown>;

function fakeHost(o: Partial<TestHostOptions> = {}) {
	// What the caller may not read: set in a test.
	let change: (c: HostCollections) => Partial<HostCollections> = () => ({});
	const invoicing = { dir: new URL("../../../finance/invoicing", import.meta.url), actions: invoicingActions };
	const host = reading(testHost({ dir: new URL("..", import.meta.url), actions: through(a, (c) => change(c)), with: [invoicing], ...o }));
	return { host, rows: host.rows, see: (f: typeof change) => void (change = f) };
}

const refusal = async (p: Promise<unknown>, code: string) => {
	const e = await p.then(
		() => null,
		(err) => err,
	);
	// The action's own refusal, or the data API's.
	expect((e as ActionRefusal | null)?.code).toBe(code);
};

const EMP = uid("ana");

async function setup(o: Partial<TestHostOptions> = {}) {
	const f = fakeHost(o);
	const project = seed(f.host, "time_projects", {
		name: "Site",
		hourly_rate: 100,
	});
	return { ...f, project };
}

describe("hr/time-tracking actions", () => {
	it("logTime snapshots the project rate", async () => {
		const { host, project } = await setup();
		const e = await host.action('logTime', {
				employee_id: EMP,
				project_id: project.id,
				date: "2026-08-17",
				duration_minutes: 90,
			});
		expect(e).toMatchObject({ hourly_rate: 100, duration_minutes: 90 });
		project.hourly_rate = 200;
		await refusal(
			host.action('logTime', {
					employee_id: EMP,
					project_id: uid("nope"),
					date: "2026-08-17",
					duration_minutes: 5,
				}),
			"project_not_found",
		);
	});

	it("a timer restarts on a new project and stops into an entry", async () => {
		const { host, rows, project } = await setup();
		const other = seed(host, "time_projects", {
			name: "Other",
			hourly_rate: 50,
		});
		await host.action('startTimer', { employee_id: EMP, project_id: project.id });
		await host.action('startTimer', { employee_id: EMP, project_id: other.id, task_description: "x" });
		expect(rows("active_timers")).toHaveLength(1);
		rows("active_timers")[0].started_at = new Date(
			Date.now() - 30 * 60_000,
		).toISOString();
		const e = await host.action('stopTimer', { employee_id: EMP });
		expect(e).toMatchObject({
			project_id: other.id,
			hourly_rate: 50,
			duration_minutes: 30,
			task_description: "x",
		});
		expect(rows("active_timers")).toHaveLength(0);
		await refusal(host.action('stopTimer', { employee_id: EMP }), "no_timer");
	});

	it("a timer started without a description becomes an entry", async () => {
		const { host, rows, project } = await setup();
		await host.action('startTimer', { employee_id: EMP, project_id: project.id });
		rows("active_timers")[0].started_at = new Date(Date.now() - 5 * 60_000).toISOString();
		await host.action('stopTimer', { employee_id: EMP });
		expect(rows("time_entries")[0]).toMatchObject({ duration_minutes: 5 });
	});

	it("a timer under a minute is discarded", async () => {
		const { host, rows, project } = await setup();
		await host.action('startTimer', { employee_id: EMP, project_id: project.id });
		expect(await host.action('stopTimer', { employee_id: EMP })).toEqual({
			discarded: true,
		});
		expect(rows("time_entries")).toHaveLength(0);
	});

	it("computeTimesheet totals the week and refuses once submitted", async () => {
		const { host, rows, project } = await setup();
		for (const [date, m] of [
			["2026-08-16", 60],
			["2026-08-17", 90],
			["2026-08-23", 30],
			["2026-08-24", 60],
		] as const) {
			await host.action('logTime', { employee_id: EMP, project_id: project.id, date, duration_minutes: m });
		}
		const s = await host.action('computeTimesheet', { employee_id: EMP, week_start: "2026-08-17" });
		expect(s).toMatchObject({
			week_end: "2026-08-23",
			total_hours: 2,
			status: "draft",
		});
		await host.action('logTime', {
				employee_id: EMP,
				project_id: project.id,
				date: "2026-08-18",
				duration_minutes: 30,
			});
		expect(
			await host.action('computeTimesheet', { employee_id: EMP, week_start: "2026-08-17" }),
		).toMatchObject({ total_hours: 2.5 });
		rows("timesheets")[0]!.status = "submitted";
		await refusal(
			host.action('computeTimesheet', { employee_id: EMP, week_start: "2026-08-17" }),
			"timesheet_not_draft",
		);
	});
});

describe("billable, names and days", () => {
	it("time is billable unless said otherwise, and never on a project that is not", async () => {
		const { host, project } = await setup();
		const log = (extra: Row = {}) =>
			host.action('logTime', { employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 10, ...extra }) as Promise<Row>;
		expect((await log()).is_billable).toBe(true);
		const internal = await log({ not_billable: true });
		expect(internal.is_billable).toBe(false);
		project.is_billable = false;
		expect((await log()).is_billable).toBe(false);
	});

	it("a timer keeps that it is not billable, whose it is, and the tenant's date", async () => {
		const zone = "Pacific/Kiritimati";
		const { host, rows, project } = await setup({ timezone: zone });
		rows("employees").push({ id: EMP, first_name: "Ana", last_name: "Pop" });
		await host.action('startTimer', { employee_id: EMP, project_id: project.id, not_billable: true });
		rows("active_timers")[0].started_at = new Date(Date.now() - 5 * 60_000).toISOString();
		const e = await host.action('stopTimer', { employee_id: EMP });
		expect(e).toMatchObject({ employee_name: "Ana Pop", is_billable: false, date: todayIn(zone) });
	});

	it("who may not read employees still logs time; another failure is not hidden", async () => {
		const { host, project, see } = await setup();
		let status = 403;
		see((c) => ({
			read: async (name, id) => {
				if (name === "employees") throw Object.assign(new Error("no"), { status });
				return c.read(name, id) as never;
			},
		}));
		const entry = { employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 10 };
		expect(((await host.action('logTime', entry)) as Row).employee_name).toBeNull();
		status = 500;
		await expect(host.action('logTime', entry)).rejects.toThrow("no");
	});
});

describe("a timesheet's way", () => {
	it("any day of the week gives the same timesheet, Monday to Sunday", async () => {
		const { host, rows } = await setup();
		for (const week_start of ["2026-08-17", "2026-08-20", "2026-08-23"]) await host.action('computeTimesheet', { employee_id: EMP, week_start });
		expect(rows("timesheets")).toHaveLength(1);
		expect(rows("timesheets")[0]).toMatchObject({ week_start: "2026-08-17", week_end: "2026-08-23" });
	});

	it("approves what was submitted; rejected, it is corrected and submitted again", async () => {
		const { host, project } = await setup();
		const log = () => host.action('logTime', { employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 60 });
		const s = (await host.action('computeTimesheet', { employee_id: EMP, week_start: "2026-08-17" })) as Row;
		await refusal(host.action('approveTimesheet', { id: s.id }), "precondition_failed");
		await log();
		expect(await host.action('submitTimesheet', { id: s.id })).toMatchObject({ status: "submitted", total_hours: 1 });
		await log();
		await refusal(host.action('approveTimesheet', { id: s.id }), "timesheet_out_of_date");
		await host.action('rejectTimesheet', { id: s.id, reason: "an hour more" });
		await refusal(host.action('submitTimesheet', { id: s.id }), "precondition_failed");
		expect(await host.action('recomputeTimesheet', { id: s.id })).toMatchObject({ status: "draft", total_hours: 2 });
		await host.action('submitTimesheet', { id: s.id });
		expect(await host.action('approveTimesheet', { id: s.id })).toMatchObject({ status: "approved", rejection_reason: null });
	});
});

describe("invoiceEntries", () => {
	async function billable(o: Partial<TestHostOptions> = {}) {
		const f = await setup(o);
		f.project.client_id = (seed(f.host, "partners", { name: "Client SRL", type: "company", tax_id: "14399840", vat_payer: true, country: "RO" })).id;
		seed(f.host, "document_series", {
			doc_type: "invoice",
			series: "INV",
			next_number: 1,
			padding: 3,
			is_default: true,
		});
		const e1 = await f.host.action('logTime', {
				employee_id: EMP,
				project_id: f.project.id,
				date: "2026-08-18",
				duration_minutes: 90,
				task_description: "Build",
			});
		const e2 = await f.host.action('logTime', {
				employee_id: EMP,
				project_id: f.project.id,
				date: "2026-08-19",
				duration_minutes: 30,
			});
		return { ...f, ids: [e1.id, e2.id] as string[] };
	}

	it("bills the hours once, at the rate each entry carries", async () => {
		const { host, rows, project, ids } = await billable();
		const inv = await host.action('invoiceEntries', { project_id: project.id, entry_ids: ids });
		expect(inv).toMatchObject({
			client_name: "Client SRL",
			subtotal: 200,
		});
		expect(
			rows("invoice_lines").map((l) => [
				l.description,
				l.quantity,
				l.unit_price,
			]),
		).toEqual([
			["Build", 1.5, 100],
			["Time entry", 0.5, 100],
		]);
		expect(
			rows("time_entries").every((e) => e.is_billed && e.invoice_id === inv.id),
		).toBe(true);
		await refusal(
			host.action('invoiceEntries', { project_id: project.id, entry_ids: ids }),
			"entry_not_billable",
		);
	});

	it("without entries named, bills the project's hours up to the day, with its tax code", async () => {
		const { host, project } = await billable();
		await host.action('logTime', { employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 60, not_billable: true });
		const first = await host.action('invoiceEntries', { project_id: project.id, until: "2026-08-18" });
		expect(first).toMatchObject({ subtotal: 150, client_tax_id: "RO14399840" });
		expect(await host.action('invoiceEntries', { project_id: project.id })).toMatchObject({ subtotal: 50 });
		await refusal(host.action('invoiceEntries', { project_id: project.id }), "nothing_to_bill");
	});

	it("three 20-minute entries bill one full hour", async () => {
		const f = await setup();
		f.project.client_id = (seed(f.host, "partners", { name: "C", type: "individual" })).id;
		seed(f.host, "document_series", {
			doc_type: "invoice",
			series: "INV",
			next_number: 1,
			padding: 3,
			is_default: true,
		});
		const ids: string[] = [];
		for (const date of ["2026-08-18", "2026-08-19", "2026-08-20"]) {
			ids.push(
				(
					await f.host.action('logTime', {
							employee_id: EMP,
							project_id: f.project.id,
							date,
							duration_minutes: 20,
						})
				).id as string,
			);
		}
		expect(
			await f.host.action('invoiceEntries', { project_id: f.project.id, entry_ids: ids }),
		).toMatchObject({ subtotal: 100 });
	});

	it("two invoices for the same hours: the second fails", async () => {
		// Both read the entries unbilled; the other one marks them billed first.
		const { host, rows, project, ids } = await billable({
			beforeWrite: (w) => {
				if (w.op === "update" && w.collection === "time_entries") for (const e of w.rows("time_entries")) e.is_billed = true;
			},
		});
		await expect(host.action('invoiceEntries', { project_id: project.id, entry_ids: ids })).rejects.toMatchObject({ code: "precondition_failed" });
		expect(rows("time_entries").some((e) => e.invoice_id)).toBe(false);
	});
});
