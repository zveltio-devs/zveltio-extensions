// A bank's CSV statement, read by the format its user described: which column
// holds what, how a day and an amount are written. The separator and the row
// of the headings are found, not asked for: banks put the account's own lines
// above them.

type Row = Record<string, unknown>;

export type CsvLine = {
	date: string;
	type: "credit" | "debit";
	amount: number;
	description: string;
	reference: string | null;
	counterparty_name: string | null;
};

const key = (s: unknown) =>
	String(s ?? "")
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();

/** RFC 4180: a quoted cell may hold the separator, `""` and line breaks. Each row keeps its line in the file. */
function cells(
	text: string,
	separator: string,
): { line: number; row: string[] }[] {
	const rows = [{ line: 1, row: [] as string[] }];
	let cell = "";
	let quoted = false;
	let line = 1;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === "\n") line++;
		if (quoted) {
			if (c !== '"') cell += c;
			else if (text[i + 1] === '"') cell += text[++i];
			else quoted = false;
		} else if (c === '"' && !cell.trim()) {
			cell = "";
			quoted = true;
		} else if (c === separator || c === "\n") {
			rows[rows.length - 1].row.push(cell.trim());
			cell = "";
			if (c === "\n") rows.push({ line, row: [] });
		} else cell += c;
	}
	rows[rows.length - 1].row.push(cell.trim());
	return rows;
}

/** "ianuarie", "ian." and "Jan" are the first month: the names of Zveltio's nine languages. */
const MONTHS = new Map<string, number>();
for (const locale of ["en", "ro", "de", "fr", "es", "it", "hu", "nl", "pl"]) {
	for (const month of ["long", "short"] as const) {
		const f = new Intl.DateTimeFormat(locale, {
			day: "numeric",
			month,
			timeZone: "UTC",
		});
		for (let m = 0; m < 12; m++) {
			const name = f
				.formatToParts(Date.UTC(2026, m, 15))
				.find((p) => p.type === "month")?.value;
			const k = key(name).replace(/\.$/, "");
			if (/^\p{L}+$/u.test(k) && !MONTHS.has(k)) MONTHS.set(k, m + 1);
		}
	}
}

/** The day a cell names, or null. A year written first is read first, whatever the format says. */
export function dayOf(text: string, order: string): string | null {
	const named = /^(\d{1,2})[ .-]+(\p{L}+)\.?[ .,-]+(\d{4})\b/u.exec(text);
	const parts = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?!\d)/.exec(text);
	let [y, m, d] = [0, 0, 0];
	if (named) {
		[y, m, d] = [Number(named[3]), MONTHS.get(key(named[2])) ?? 0, Number(named[1])];
	} else if (parts) {
		const [a, b, c] = parts.slice(1).map(Number);
		if (parts[1].length === 4 || order === "ymd") [y, m, d] = [a, b, c];
		else [y, m, d] = order === "mdy" ? [c, a, b] : [c, b, a];
		if (y < 100) y += 2000;
	}
	if (!y) return null;
	const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
	const at = new Date(`${day}T00:00:00Z`);
	return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day
		? day
		: null;
}

/** The amount a cell holds: 0 when it is empty, null when it is not one. */
export function amountOf(text: string, decimal: string): number | null {
	let s = text
		.replace(/[\s\u00a0\u202f'’]/g, "")
		.replace(/^\p{L}{3}(?=.*\d)|(?<=\d)\p{L}{3}$/gu, "")
		.replace(/\u2212/g, "-");
	if (!s) return 0;
	// Only whole groups of three are thousands: "1.23" is not 123.
	const [group, point] = decimal === "point" ? [",", "."] : [".", ","];
	const [whole, cents, ...rest] = s.split(point);
	if (rest.length) return null;
	const g = `\\${group}`;
	if (!new RegExp(`^[+-]?(\\d+|\\d{1,3}(${g}\\d{3})+)$`).test(whole)) return null;
	if (cents !== undefined && !/^\d{1,2}$/.test(cents)) return null;
	s = whole.replaceAll(group, "");
	return Number(cents === undefined ? s : `${s}.${cents}`);
}

const COLUMNS = [
	"date_column",
	"description_column",
	"amount_column",
	"debit_column",
	"credit_column",
	"reference_column",
	"counterparty_column",
] as const;

/** Every transaction of the file, or what stands in the way of reading it whole. */
export function readCsv(
	text: string,
	format: Row,
): { lines: CsvLine[]; problems: string[] } {
	const wanted = COLUMNS.filter((c) => key(format[c]));
	const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	let missing = wanted.map((c) => String(format[c]));
	let found: { rows: ReturnType<typeof cells>; at: Row } | null = null;
	for (const separator of [";", ",", "\t", "|"]) {
		const rows = cells(clean, separator);
		for (const [i, { row }] of rows.entries()) {
			const names = row.map(key);
			const absent = wanted.filter((c) => !names.includes(key(format[c])));
			if (absent.length < missing.length)
				missing = absent.map((c) => String(format[c]));
			if (absent.length) continue;
			const at = Object.fromEntries(
				wanted.map((c) => [c, names.indexOf(key(format[c]))]),
			);
			found = { rows: rows.slice(i + 1), at };
			break;
		}
		if (found) break;
	}
	if (!found)
		return {
			lines: [],
			problems: [`the file has no column named ${missing.map((c) => `"${c}"`).join(", ")}`],
		};

	const { rows, at } = found;
	const lines: CsvLine[] = [];
	const problems: string[] = [];
	const decimal = String(format.decimal_sign ?? "comma");
	for (const { line, row } of rows) {
		const cell = (c: (typeof COLUMNS)[number]) =>
			(at[c] === undefined ? "" : (row[at[c] as number] ?? "")).replace(/\s+/g, " ");
		const written = cell("date_column");
		const date = dayOf(written, String(format.date_order ?? "dmy"));
		const said = cell("description_column");
		const [amount, debit, credit] = (
			["amount_column", "debit_column", "credit_column"] as const
		).map((c) => amountOf(cell(c), decimal));
		if (!date) {
			// Some banks go on with a description on the rows below it.
			const none = amount === 0 && debit === 0 && credit === 0;
			if (!written && none) {
				const last = lines.at(-1);
				if (said && last) last.description = `${last.description} ${said}`.trim();
				continue;
			}
			// A balance or a total under the transactions: words where a day would be.
			if (written && !/\d/.test(written)) continue;
			if (none) continue;
			problems.push(`line ${line}: "${written}" is not a date`);
			continue;
		}
		if (amount === null || debit === null || credit === null) {
			problems.push(`line ${line}: the amount cannot be read`);
			continue;
		}
		// Some banks write money out with a minus in its own column too.
		const moved = Math.round((amount + Math.abs(credit) - Math.abs(debit)) * 100) / 100;
		if (!moved || (debit && credit)) {
			problems.push(`line ${line}: it has no single amount`);
			continue;
		}
		const who = cell("counterparty_column") || null;
		const reference = cell("reference_column") || null;
		lines.push({
			date,
			type: moved > 0 ? "credit" : "debit",
			amount: Math.abs(moved),
			description: said,
			reference,
			counterparty_name: who,
		});
	}
	for (const l of lines) l.description ||= l.counterparty_name ?? l.reference ?? "—";
	return { lines, problems };
}
