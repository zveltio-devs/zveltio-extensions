import { ActionRefusal, todayIn, type ExtensionAction } from "@zveltio/sdk/extension";

// What time tracking does beyond plain edits, as actions
// (`POST /ext/hr/time-tracking/actions/<name>`). The engine runs each as the
// caller, inside the request transaction, through the data API
// (`host.collections`): the collections' permissions, column rules, revisions,
// flows and audit are a PATCH's own, and a throw rolls back everything the
// action wrote. Projects are plain edits; a timesheet's status follows its
// transition rule. Billed
// hours become an invoice through invoicing's own `createInvoice`, which the
// engine runs here (`host.actions.run`, manifest `calls`) in the same transaction.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const P = "time_projects";
const E = "time_entries";
const T = "active_timers";
const S = "timesheets";
const PAGE = 500;

async function load(host: Host, collection: string, id: string, what: string) {
	const row = await host.collections.read(collection, id);
	if (!row)
		throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
	return row;
}

/**
 * Who it is, kept beside the id so a list says it. The employee's record is read
 * as the caller: one who may log time and not read employees leaves it empty.
 */
async function named(host: Host, employee_id: string) {
	try {
		const e = await host.collections.read("employees", employee_id);
		return e ? { employee_name: `${e.first_name} ${e.last_name}` } : {};
	} catch (err) {
		if ((err as { status?: number }).status === 403) return {};
		throw err;
	}
}

/** Every record of the filter. */
async function all(host: Host, collection: string, filter: Row) {
	const out: Row[] = [];
	for (let page = 1; ; page++) {
		const res = await host.collections.list(collection, {
			filter,
			limit: PAGE,
			page,
			sort: "id",
			count: "none",
		});
		const recs = (res.records as Row[]) ?? [];
		out.push(...recs);
		if (recs.length < PAGE) return out;
	}
}

async function timerOf(host: Host, employee_id: string) {
	const res = await host.collections.list(T, {
		filter: { employee_id },
		limit: 1,
		count: "none",
	});
	return ((res.records as Row[]) ?? [])[0] ?? null;
}

/**
 * An entry carries the project's rate at the time it was logged, so a later rate
 * change does not reprice it. Time on a project that is not billable is not either.
 */
async function insertEntry(
	host: Host,
	d: Row & { project_id: string },
	billable: boolean,
) {
	const project = await load(host, P, d.project_id, "project");
	return host.collections.insert(E, {
		...d,
		is_billable: billable && project.is_billable !== false,
		hourly_rate: project.hourly_rate,
	});
}

const logTime: ExtensionAction = async (input, host) => {
	const { not_billable, ...d } = input as Row & {
		employee_id: string;
		project_id: string;
		not_billable?: boolean;
	};
	return insertEntry(
		host,
		{ ...d, ...(await named(host, d.employee_id)) },
		!not_billable,
	);
};

/** One running timer per employee: starting another restarts it on the new project. */
const startTimer: ExtensionAction = async (input, host) => {
	const { not_billable, ...d } = input as Row & {
		employee_id: string;
		project_id: string;
		not_billable?: boolean;
	};
	await load(host, P, d.project_id, "project");
	// Restarted is a new timer, not an edit: what is not given falls back to the
	// collection's default, and the data API refuses an empty `task_description`.
	const running = await timerOf(host, d.employee_id);
	if (running) await host.collections.delete(T, running.id as string);
	return host.collections.insert(T, {
		...d,
		...(await named(host, d.employee_id)),
		is_billable: !not_billable,
		started_at: new Date().toISOString(),
	});
};

/** The running timer becomes a time entry for today; under a minute it is discarded. */
const stopTimer: ExtensionAction = async (input, host) => {
	const { employee_id } = input as { employee_id: string };
	const t = await timerOf(host, employee_id);
	if (!t)
		throw new ActionRefusal(
			409,
			"no_timer",
			"This employee has no running timer.",
		);
	await host.collections.delete(T, t.id as string);
	const end = new Date();
	const duration_minutes = Math.round(
		(end.getTime() - new Date(t.started_at as string).getTime()) / 60_000,
	);
	if (duration_minutes < 1) return { discarded: true };
	return insertEntry(
		host,
		{
		employee_id,
		...(t.employee_name ? { employee_name: t.employee_name } : {}),
		project_id: t.project_id as string,
		...(t.task_description ? { task_description: t.task_description } : {}),
		notes: t.notes ?? null,
		date: todayIn(host.timezone, end),
		start_time: t.started_at,
		end_time: end.toISOString(),
		duration_minutes,
		},
		t.is_billable !== false,
	);
};

const plusDays = (day: string, n: number) => {
	const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
};

/** Hours logged by the employee in the week that starts that day. */
async function weekHours(host: Host, employee_id: string, week_start: string) {
	const last = plusDays(week_start, 6);
	const entries = await all(host, E, {
		employee_id,
		date: { gte: week_start },
	});
	const minutes = entries
		.filter((e) => String(e.date).slice(0, 10) <= last)
		.reduce((sum, e) => sum + Number(e.duration_minutes), 0);
	return Math.round((minutes / 60) * 100) / 100;
}

const hoursOf = (host: Host, sheet: Row) =>
	weekHours(
		host,
		String(sheet.employee_id),
		String(sheet.week_start).slice(0, 10),
	);

async function recompute(host: Host, sheet: Row) {
	if (sheet.status !== "draft" && sheet.status !== "rejected")
		throw new ActionRefusal(
			409,
			"timesheet_not_draft",
			"Only a draft or a rejected timesheet is recomputed.",
		);
	return host.collections.update(
		S,
		sheet.id as string,
		{ total_hours: await hoursOf(host, sheet), status: "draft" },
		{ expect: { status: [sheet.status] } },
	);
}

/**
 * The timesheet of the week (Monday to Sunday) that holds the given day, with
 * its hours from the employee's entries. Computed again while it is a draft; a
 * rejected one becomes a draft again, to be corrected and submitted.
 */
const computeTimesheet: ExtensionAction = async (input, host) => {
	const { employee_id, week_start: day } = input as {
		employee_id: string;
		week_start: string;
	};
	const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
	const week_start = plusDays(day, -((weekday + 6) % 7));
	const [sheet] = await all(host, S, { employee_id, week_start });
	if (!sheet)
		return host.collections.insert(S, {
			employee_id,
			...(await named(host, employee_id)),
			week_start,
			week_end: plusDays(week_start, 6),
			total_hours: await weekHours(host, employee_id, week_start),
		});
	return recompute(host, sheet);
};

/** The same, from the timesheet itself. */
const recomputeTimesheet: ExtensionAction = async (input, host) =>
	recompute(
		host,
		await load(host, S, (input as { id: string }).id, "timesheet"),
	);

/** Submitted with the hours logged up to now. */
const submitTimesheet: ExtensionAction = async (input, host) => {
	const { id } = input as { id: string };
	const sheet = await load(host, S, id, "timesheet");
	return host.collections.update(
		S,
		id,
		{
			status: "submitted",
			total_hours: await hoursOf(host, sheet),
		},
		{ expect: { status: ["draft"] } },
	);
};

/** Approves the hours that were submitted: time logged, or deleted, since then is refused. */
const approveTimesheet: ExtensionAction = async (input, host) => {
	const { id } = input as { id: string };
	const sheet = await load(host, S, id, "timesheet");
	const now = await hoursOf(host, sheet);
	if (sheet.status === "submitted" && now !== Number(sheet.total_hours))
		throw new ActionRefusal(
			409,
			"timesheet_out_of_date",
			`The timesheet says ${Number(sheet.total_hours)} hours and ${now} are logged. Reject it, so that it is submitted again.`,
		);
	return host.collections.update(
		S,
		id,
		{ status: "approved", rejection_reason: null },
		{ expect: { status: ["submitted"] } },
	);
};

const rejectTimesheet: ExtensionAction = async (input, host) => {
	const { id, reason } = input as { id: string; reason: string };
	await load(host, S, id, "timesheet");
	return host.collections.update(
		S,
		id,
		{ status: "rejected", rejection_reason: reason },
		{ expect: { status: ["submitted"] } },
	);
};

/**
 * Billable, unbilled entries of one project (those named, or all of them, up to
 * the day `until`) become one invoice, through
 * invoicing's own `createInvoice` (`finance/invoicing`, an optional
 * dependency: without it the engine answers 404). Each entry is marked billed
 * only if it still is not (`expect`), so two invoices running together for the
 * same hours fail one of them, rolling back its invoice and its number.
 */
const invoiceEntries: ExtensionAction = async (input, host) => {
	const d = input as {
		project_id: string;
		entry_ids?: string[];
		until?: string;
		invoice_date?: string;
		due_days?: number;
		client_name?: string;
		client_tax_id?: string;
		notes?: string;
		series?: string;
		exchange_rate?: number;
	};
	const project = await load(host, P, d.project_id, "project");
	const entries: Row[] = d.entry_ids
		? []
		: (
				await all(host, E, {
					project_id: d.project_id,
					is_billable: true,
					is_billed: false,
				})
			)
				.filter((e) => !d.until || String(e.date).slice(0, 10) <= d.until)
				.sort((x, y) => String(x.date).localeCompare(String(y.date)));
	if (!d.entry_ids && !entries.length)
		throw new ActionRefusal(
			409,
			"nothing_to_bill",
			"The project has no billable hours left to invoice.",
		);
	for (const id of new Set(d.entry_ids ?? [])) {
		const e = await load(host, E, id, "entry");
		if (e.project_id !== d.project_id || !e.is_billable || e.is_billed) {
			throw new ActionRefusal(
				409,
				"entry_not_billable",
				`Entry ${id} is not billable, already billed, or of another project.`,
			);
		}
		entries.push(e);
	}
	const client_name = d.client_name || (project.client_name as string | null);
	if (!client_name)
		throw new ActionRefusal(
			400,
			"client_required",
			"The project names no client; give client_name.",
		);
	if (!host.actions)
		throw new ActionRefusal(
			409,
			"engine_too_old",
			"This engine cannot run another extension's action.",
		);
	const inv = (await host.actions.run("finance/invoicing", "createInvoice", {
			client_name,
			...((d.client_tax_id || project.client_tax_id) && {
				client_tax_id: d.client_tax_id || project.client_tax_id,
			}),
			currency: project.currency ?? "RON",
			...(d.invoice_date && { issue_date: d.invoice_date }),
			...(d.due_days !== undefined && { due_days: d.due_days }),
			...(d.series && { series: d.series }),
			...(d.exchange_rate && { exchange_rate: d.exchange_rate }),
			...(d.notes && { notes: d.notes }),
			lines: entries.map((e, i) => ({
				description: String(e.task_description || "Time entry"),
				// Six decimals: hours rounded to two would bill three 20-minute entries as 0.99 h.
				quantity: Math.round((Number(e.duration_minutes) / 60) * 1e6) / 1e6,
				unit: "h",
				unit_price: Number(e.hourly_rate ?? project.hourly_rate ?? 0),
				sort_order: i,
				metadata: { time_entry_id: e.id },
			})),
	})) as Row;
	for (const e of entries) {
		await host.collections.update(
			E,
			String(e.id),
			{ is_billed: true, invoice_id: inv.id },
			{ expect: { is_billed: [false] } },
		);
	}
	return inv;
};

export const timeTrackingActions = {
	logTime,
	startTimer,
	stopTimer,
	computeTimesheet,
	recomputeTimesheet,
	submitTimesheet,
	approveTimesheet,
	rejectTimesheet,
	invoiceEntries,
};
