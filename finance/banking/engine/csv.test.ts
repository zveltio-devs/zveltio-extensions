import { describe, expect, it } from "bun:test";
import { amountOf, dayOf, readCsv } from "./csv";

const format = {
	date_column: "Data",
	description_column: "Detalii tranzacție",
	debit_column: "Debit",
	credit_column: "Credit",
};

describe("a bank's CSV", () => {
	it("finds the headings under the account's lines, and joins a description that goes on below", () => {
		const { lines, problems } = readCsv(
			[
				"\uFEFFTitular cont:;SC Exemplu SRL;;",
				"Data;Detalii tranzactie;Debit;Credit",
				'05 ianuarie 2026;"Plată; chirie";-1.250,50;0,00',
				";Beneficiar: Imobil SRL;;",
				"06.01.2026;Încasare;;3.000,00",
				";;;",
				"Sold final;;;1.749,50",
			].join("\r\n"),
			format,
		);
		expect(problems).toEqual([]);
		expect(lines).toEqual([
			{ date: "2026-01-05", type: "debit", amount: 1250.5, description: "Plată; chirie Beneficiar: Imobil SRL", reference: null, counterparty_name: null },
			{ date: "2026-01-06", type: "credit", amount: 3000, description: "Încasare", reference: null, counterparty_name: null },
		]);
	});

	it("reads one signed amount, with a month first and a decimal point", () => {
		const { lines } = readCsv('Date,Text,Amount,Payee\n01/05/2026,,"-1,250.50",Landlord', {
			date_column: "Date",
			description_column: "Text",
			amount_column: "Amount",
			counterparty_column: "Payee",
			date_order: "mdy",
			decimal_sign: "point",
		});
		expect(lines).toMatchObject([{ date: "2026-01-05", type: "debit", amount: 1250.5, description: "Landlord" }]);
	});

	it("names what it cannot read", () => {
		expect(readCsv("Data;Debit;Credit\n", format).problems).toEqual(['the file has no column named "Detalii tranzacție"']);
		const head = "Data;Detalii tranzacție;Debit;Credit";
		expect(readCsv(`${head}\n31.02.2026;a;1,00;\n01.02.2026;b;1.23;\n01.02.2026;c;1;2\n01.02.2026;d;;\n;e;5;`, format).problems).toEqual([
			'line 2: "31.02.2026" is not a date',
			"line 3: the amount cannot be read",
			"line 4: it has no single amount",
			"line 5: it has no single amount",
			'line 6: "" is not a date',
		]);
	});

	it("days and amounts", () => {
		expect(["5.1.26", "2026-01-05 10:22:00", "05-ian.-2026", "5 Jan 2026"].map((d) => dayOf(d, "dmy"))).toEqual(Array(4).fill("2026-01-05"));
		expect(["1 250,5", "1.250,50 RON", "+1250,50"].map((a) => amountOf(a, "comma"))).toEqual(Array(3).fill(1250.5));
		expect(["1,250", "1.25", "12.34,5", "abc"].map((a) => amountOf(a, "comma"))).toEqual([null, null, null, null]);
	});
});
