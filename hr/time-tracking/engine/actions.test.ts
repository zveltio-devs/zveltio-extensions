// The time-tracking actions over an in-memory data API: the filter operators
// they use (eq, gte), `expect` on update, and paging; invoicing's actions run on
// the same data, as the engine runs them for `host.actions.run`. The engine's own data API
// and its checks are tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from "bun:test";
import { ActionRefusal, todayIn } from "@zveltio/sdk/extension";
import { invoicingActions } from "../../../finance/invoicing/engine/actions";
import { timeTrackingActions as a } from "./actions";

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
	timesheets: { status: "draft" },
};

function fakeHost() {
	const tables: Record<string, Row[]> = {};
	let seq = 0;
	const rows = (c: string) => (tables[c] ??= []);
	const match = (r: Row, filter: Row) =>
		Object.entries(filter).every(([k, cond]) => {
			if (cond === null || typeof cond !== "object") return r[k] === cond;
			const [op, v] = Object.entries(cond)[0] as [string, unknown];
			const x = r[k] as string;
			if (op === "in") return (v as unknown[]).includes(r[k]);
			if (op === "lte") return x <= (v as string);
			if (op === "gte") return x >= (v as string);
			throw new Error(`op ${op}`);
		});
	const host = {
		timezone: "UTC",
		enqueue: async () => "",
		collections: {
			read: async (c: string, id: string) =>
				rows(c).find((r) => r.id === id) ?? null,
			list: async (
				c: string,
				q: { filter?: Row; sort?: string; limit?: number; page?: number } = {},
			) => {
				let out = rows(c).filter((r) => match(r, q.filter ?? {}));
				if (q.sort)
					out = [...out].sort((x, y) =>
						String(x[q.sort!]).localeCompare(String(y[q.sort!])),
					);
				const lim = q.limit ?? 100;
				const from = ((q.page ?? 1) - 1) * lim;
				return { records: out.slice(from, from + lim) };
			},
			insert: async (c: string, data: Row) => {
				// As the engine: a required text sent empty is missing.
				if (data.task_description === "")
					throw new ActionRefusal(422, "validation_failed", "task_description is required");
				const row = {
					id: `00000000-0000-0000-0000-${String(++seq).padStart(12, "0")}`,
					...DEFAULTS[c],
					...data,
				};
				rows(c).push(row);
				return row;
			},
			update: async (
				c: string,
				id: string,
				data: Row,
				opts?: { expect?: Record<string, unknown[]> },
			) => {
				const row = rows(c).find((r) => r.id === id);
				if (!row) throw new ActionRefusal(404, "not_found", "");
				for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
					if (!vs.map(String).includes(String(row[k])))
						throw new ActionRefusal(409, "precondition_failed", k);
				}
				return Object.assign(row, data);
			},
			delete: async (c: string, id: string) => {
				tables[c] = rows(c).filter((r) => r.id !== id);
			},
		},
		// What the engine does for `host.actions.run`: invoicing's own action, on this data.
		actions: {
			run: async (extension: string, action: string, input: unknown) => {
				expect(extension).toBe("finance/invoicing");
				return invoicingActions[action](input, host as never);
			},
		},
	};
	return { host, rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
	const e = await p.then(
		() => null,
		(err) => err,
	);
	expect(e).toBeInstanceOf(ActionRefusal);
	expect((e as ActionRefusal).code).toBe(code);
};

const EMP = "10000000-0000-0000-0000-000000000001";

async function setup() {
	const f = fakeHost();
	const project = await f.host.collections.insert("time_projects", {
		name: "Site",
		hourly_rate: 100,
	});
	return { ...f, project };
}

describe("hr/time-tracking actions", () => {
	it("logTime snapshots the project rate", async () => {
		const { host, project } = await setup();
		const e = await a.logTime(
			{
				employee_id: EMP,
				project_id: project.id,
				date: "2026-08-17",
				duration_minutes: 90,
			},
			host,
		);
		expect(e).toMatchObject({ hourly_rate: 100, duration_minutes: 90 });
		project.hourly_rate = 200;
		await refusal(
			a.logTime(
				{
					employee_id: EMP,
					project_id: "nope",
					date: "2026-08-17",
					duration_minutes: 5,
				},
				host,
			),
			"project_not_found",
		);
	});

	it("a timer restarts on a new project and stops into an entry", async () => {
		const { host, rows, project } = await setup();
		const other = await host.collections.insert("time_projects", {
			name: "Other",
			hourly_rate: 50,
		});
		await a.startTimer({ employee_id: EMP, project_id: project.id }, host);
		await a.startTimer(
			{ employee_id: EMP, project_id: other.id, task_description: "x" },
			host,
		);
		expect(rows("active_timers")).toHaveLength(1);
		rows("active_timers")[0].started_at = new Date(
			Date.now() - 30 * 60_000,
		).toISOString();
		const e = await a.stopTimer({ employee_id: EMP }, host);
		expect(e).toMatchObject({
			project_id: other.id,
			hourly_rate: 50,
			duration_minutes: 30,
			task_description: "x",
		});
		expect(rows("active_timers")).toHaveLength(0);
		await refusal(a.stopTimer({ employee_id: EMP }, host), "no_timer");
	});

	it("a timer started without a description becomes an entry", async () => {
		const { host, rows, project } = await setup();
		await a.startTimer({ employee_id: EMP, project_id: project.id }, host);
		rows("active_timers")[0].started_at = new Date(Date.now() - 5 * 60_000).toISOString();
		await a.stopTimer({ employee_id: EMP }, host);
		expect(rows("time_entries")[0]).toMatchObject({ duration_minutes: 5 });
	});

	it("a timer under a minute is discarded", async () => {
		const { host, rows, project } = await setup();
		await a.startTimer({ employee_id: EMP, project_id: project.id }, host);
		expect(await a.stopTimer({ employee_id: EMP }, host)).toEqual({
			discarded: true,
		});
		expect(rows("time_entries")).toHaveLength(0);
	});

	it("computeTimesheet totals the week and refuses once submitted", async () => {
		const { host, project } = await setup();
		for (const [date, m] of [
			["2026-08-16", 60],
			["2026-08-17", 90],
			["2026-08-23", 30],
			["2026-08-24", 60],
		] as const) {
			await a.logTime(
				{ employee_id: EMP, project_id: project.id, date, duration_minutes: m },
				host,
			);
		}
		const s = await a.computeTimesheet(
			{ employee_id: EMP, week_start: "2026-08-17" },
			host,
		);
		expect(s).toMatchObject({
			week_end: "2026-08-23",
			total_hours: 2,
			status: "draft",
		});
		await a.logTime(
			{
				employee_id: EMP,
				project_id: project.id,
				date: "2026-08-18",
				duration_minutes: 30,
			},
			host,
		);
		expect(
			await a.computeTimesheet(
				{ employee_id: EMP, week_start: "2026-08-17" },
				host,
			),
		).toMatchObject({ total_hours: 2.5 });
		(s as Row).status = "submitted";
		await refusal(
			a.computeTimesheet({ employee_id: EMP, week_start: "2026-08-17" }, host),
			"timesheet_not_draft",
		);
	});
});

describe("billable, names and days", () => {
	it("time is billable unless said otherwise, and never on a project that is not", async () => {
		const { host, project } = await setup();
		const log = (extra: Row = {}) =>
			a.logTime({ employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 10, ...extra }, host) as Promise<Row>;
		expect((await log()).is_billable).toBe(true);
		const internal = await log({ not_billable: true });
		expect(internal.is_billable).toBe(false);
		expect("not_billable" in internal).toBe(false);
		project.is_billable = false;
		expect((await log()).is_billable).toBe(false);
	});

	it("a timer keeps that it is not billable, whose it is, and the tenant's date", async () => {
		const { host, rows, project } = await setup();
		(host.collections as Row).read = async (c: string, id: string) =>
			c === "employees" ? { first_name: "Ana", last_name: "Pop" } : (rows(c).find((r) => r.id === id) ?? null);
		await a.startTimer({ employee_id: EMP, project_id: project.id, not_billable: true }, host);
		rows("active_timers")[0].started_at = new Date(Date.now() - 5 * 60_000).toISOString();
		const zone = "Pacific/Kiritimati";
		const e = await a.stopTimer({ employee_id: EMP }, { ...host, timezone: zone } as never);
		expect(e).toMatchObject({ employee_name: "Ana Pop", is_billable: false, date: todayIn(zone) });
	});

	it("who may not read employees still logs time; another failure is not hidden", async () => {
		const { host, rows, project } = await setup();
		let status = 403;
		(host.collections as Row).read = async (c: string, id: string) => {
			if (c === "employees") throw Object.assign(new Error("no"), { status });
			return rows(c).find((r) => r.id === id) ?? null;
		};
		const entry = { employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 10 };
		expect("employee_name" in ((await a.logTime(entry, host)) as Row)).toBe(false);
		status = 500;
		await expect(a.logTime(entry, host)).rejects.toThrow("no");
	});
});

describe("a timesheet's way", () => {
	it("any day of the week gives the same timesheet, Monday to Sunday", async () => {
		const { host, rows } = await setup();
		for (const week_start of ["2026-08-17", "2026-08-20", "2026-08-23"]) await a.computeTimesheet({ employee_id: EMP, week_start }, host);
		expect(rows("timesheets")).toHaveLength(1);
		expect(rows("timesheets")[0]).toMatchObject({ week_start: "2026-08-17", week_end: "2026-08-23" });
	});

	it("approves what was submitted; rejected, it is corrected and submitted again", async () => {
		const { host, project } = await setup();
		const log = () => a.logTime({ employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 60 }, host);
		const s = (await a.computeTimesheet({ employee_id: EMP, week_start: "2026-08-17" }, host)) as Row;
		await refusal(a.approveTimesheet({ id: s.id }, host), "precondition_failed");
		await log();
		expect(await a.submitTimesheet({ id: s.id }, host)).toMatchObject({ status: "submitted", total_hours: 1 });
		await log();
		await refusal(a.approveTimesheet({ id: s.id }, host), "timesheet_out_of_date");
		await a.rejectTimesheet({ id: s.id, reason: "an hour more" }, host);
		await refusal(a.submitTimesheet({ id: s.id }, host), "precondition_failed");
		expect(await a.recomputeTimesheet({ id: s.id }, host)).toMatchObject({ status: "draft", total_hours: 2 });
		await a.submitTimesheet({ id: s.id }, host);
		expect(await a.approveTimesheet({ id: s.id }, host)).toMatchObject({ status: "approved", rejection_reason: null });
	});
});

describe("invoiceEntries", () => {
	async function billable() {
		const f = await setup();
		f.project.client_id = (await f.host.collections.insert("partners", { name: "Client SRL", type: "company", tax_id: "14399840", vat_payer: true, country: "RO" })).id;
		await f.host.collections.insert("document_series", {
			doc_type: "invoice",
			series: "INV",
			next_number: 1,
			padding: 3,
			is_default: true,
		});
		const e1 = await a.logTime(
			{
				employee_id: EMP,
				project_id: f.project.id,
				date: "2026-08-18",
				duration_minutes: 90,
				is_billed: false,
				task_description: "Build",
			},
			f.host,
		);
		const e2 = await a.logTime(
			{
				employee_id: EMP,
				project_id: f.project.id,
				date: "2026-08-19",
				duration_minutes: 30,
				is_billed: false,
			},
			f.host,
		);
		return { ...f, ids: [e1.id, e2.id] as string[] };
	}

	it("bills the hours once, at the rate each entry carries", async () => {
		const { host, rows, project, ids } = await billable();
		const inv = await a.invoiceEntries(
			{ project_id: project.id, entry_ids: ids },
			host,
		);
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
			a.invoiceEntries({ project_id: project.id, entry_ids: ids }, host),
			"entry_not_billable",
		);
	});

	it("without entries named, bills the project's hours up to the day, with its tax code", async () => {
		const { host, rows, project } = await billable();
		await a.logTime({ employee_id: EMP, project_id: project.id, date: "2026-08-18", duration_minutes: 60, not_billable: true }, host);
		for (const e of rows("time_entries")) e.is_billed ??= false;
		const first = await a.invoiceEntries({ project_id: project.id, until: "2026-08-18" }, host);
		expect(first).toMatchObject({ subtotal: 150, client_tax_id: "RO14399840" });
		expect(await a.invoiceEntries({ project_id: project.id }, host)).toMatchObject({ subtotal: 50 });
		await refusal(a.invoiceEntries({ project_id: project.id }, host), "nothing_to_bill");
	});

	it("three 20-minute entries bill one full hour", async () => {
		const f = await setup();
		f.project.client_id = (await f.host.collections.insert("partners", { name: "C", type: "individual" })).id;
		await f.host.collections.insert("document_series", {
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
					await a.logTime(
						{
							employee_id: EMP,
							project_id: f.project.id,
							date,
							duration_minutes: 20,
							is_billed: false,
						},
						f.host,
					)
				).id as string,
			);
		}
		expect(
			await a.invoiceEntries(
				{ project_id: f.project.id, entry_ids: ids },
				f.host,
			),
		).toMatchObject({ subtotal: 100 });
	});

	it("two invoices for the same hours: the second fails", async () => {
		const { host, rows, project, ids } = await billable();
		const read = host.collections.read;
		// Both read the entries unbilled; the other one marks them billed first.
		host.collections.read = async (c: string, id: string) => {
			const r = await read(c, id);
			const copy = r && { ...r };
			if (c === "time_entries" && r) r.is_billed = true;
			return copy;
		};
		await refusal(
			a.invoiceEntries({ project_id: project.id, entry_ids: ids }, host),
			"precondition_failed",
		);
		expect(rows("time_entries").some((e) => e.invoice_id)).toBe(false);
	});
});
