// The VAT return (form 300, OPANAF 174/2026) from its parts: the rows in whole
// lei, the sums the form asks for, and the XML of ANAF's schema v12. No reads.
// ANAF's own validator (D300Validator J12.0.1) is what it was checked with; the
// names of the attributes are the schema's, which kept the rows' old numbers.
import type { Part } from './vat.js';

/** The rows a document or a person can fill, as printed on the form, with their attributes in the schema. */
export const ROWS: Record<string, { base?: string; vat?: string; label: string }> = {
  '1': { base: 'R1_1', label: 'Livrări intracomunitare de bunuri, scutite conform art. 294 alin. (2) lit. a) și d)' },
  '2': { base: 'R2_1', label: 'Regularizări livrări intracomunitare scutite' },
  '3': { base: 'R3_1', label: 'Livrări/prestări cu locul în afara României, din care:' },
  '3.1': { base: 'R3_1_1', label: 'Prestări de servicii intracomunitare taxabile la beneficiar' },
  '4': { base: 'R4_1', label: 'Regularizări privind prestările de servicii intracomunitare' },
  '5': { base: 'R5_1', vat: 'R5_2', label: 'Achiziții intracomunitare de bunuri (taxare inversă), din care:' },
  '5.1': { base: 'R5_1_1', vat: 'R5_1_2', label: 'de la furnizori înregistrați în scopuri de TVA în alt stat membru' },
  '6': { base: 'R6_1', vat: 'R6_2', label: 'Regularizări privind achizițiile intracomunitare de bunuri' },
  '7': { base: 'R7_1', vat: 'R7_2', label: 'Alte achiziții pentru care beneficiarul datorează TVA (taxare inversă), din care:' },
  '7.1': { base: 'R7_1_1', vat: 'R7_1_2', label: 'Achiziții de servicii intracomunitare' },
  '8': { base: 'R8_1', vat: 'R8_2', label: 'Regularizări privind achizițiile de servicii intracomunitare' },
  '9': { base: 'R9_1', vat: 'R9_2', label: 'Livrări de bunuri și prestări de servicii, cota 21%' },
  '10': { base: 'R10_1', vat: 'R10_2', label: 'Livrări de bunuri și prestări de servicii, cota 11%' },
  '11': { base: 'R11_1', vat: 'R11_2', label: 'Livrări de bunuri, cota 9% (art. III din Legea nr. 141/2025)' },
  '12': { base: 'R12_1', vat: 'R12_2', label: 'Achiziții supuse măsurilor de simplificare (taxare inversă), din care:' },
  '12.1': { base: 'R12_1_1', vat: 'R12_1_2', label: 'cota 21%' },
  '12.2': { base: 'R12_2_1', vat: 'R12_2_2', label: 'cota 11%' },
  '13': { base: 'R13_1', label: 'Livrări/prestări supuse măsurilor de simplificare (taxare inversă)' },
  '14': { base: 'R14_1', label: 'Livrări/prestări scutite cu drept de deducere, altele decât rd. 1-3' },
  '15': { base: 'R15_1', label: 'Livrări/prestări scutite fără drept de deducere' },
  '16': { base: 'R16_1', vat: 'R16_2', label: 'Regularizări taxă colectată' },
  '17': { base: 'R64_1', vat: 'R64_2', label: 'Vânzări la distanță și servicii electronice către persoane neimpozabile din UE' },
  '18': { base: 'R65_1', vat: 'R65_2', label: 'Regularizări privind vânzările de la rd. 17' },
  '19': { base: 'R17_1', vat: 'R17_2', label: 'TOTAL TAXĂ COLECTATĂ' },
  '20': { base: 'R18_1', vat: 'R18_2', label: 'Achiziții intracomunitare de bunuri (ca la rd. 5), din care:' },
  '20.1': { base: 'R18_1_1', vat: 'R18_1_2', label: 'ca la rd. 5.1' },
  '21': { base: 'R19_1', vat: 'R19_2', label: 'Regularizări (ca la rd. 6)' },
  '22': { base: 'R20_1', vat: 'R20_2', label: 'Alte achiziții cu taxare inversă (ca la rd. 7), din care:' },
  '22.1': { base: 'R20_1_1', vat: 'R20_1_2', label: 'ca la rd. 7.1' },
  '23': { base: 'R21_1', vat: 'R21_2', label: 'Regularizări (ca la rd. 8)' },
  '24': { base: 'R22_1', vat: 'R22_2', label: 'Achiziții de bunuri și servicii, cota 21%' },
  '25': { base: 'R23_1', vat: 'R23_2', label: 'Achiziții de bunuri și servicii, cota 11%' },
  '26': { base: 'R25_1', vat: 'R25_2', label: 'Achiziții supuse măsurilor de simplificare (ca la rd. 12), din care:' },
  '26.1': { base: 'R25_1_1', vat: 'R25_1_2', label: 'ca la rd. 12.1' },
  '26.2': { base: 'R25_2_1', vat: 'R25_2_2', label: 'ca la rd. 12.2' },
  '27': { vat: 'R43_2', label: 'Compensația în cotă forfetară pentru produse agricole' },
  '28': { vat: 'R44_2', label: 'Regularizări privind compensația în cotă forfetară' },
  '29': { base: 'R26_1', label: 'Achiziții scutite de taxă sau neimpozabile, din care:' },
  '29.1': { base: 'R26_1_1', label: 'Achiziții de servicii intracomunitare scutite' },
  '30': { base: 'R27_1', vat: 'R27_2', label: 'TOTAL TAXĂ DEDUCTIBILĂ' },
  '31': { vat: 'R28_2', label: 'SUB-TOTAL TAXĂ DEDUSĂ' },
  '32': { vat: 'R29_2', label: 'TVA restituită cumpărătorilor străini' },
  '33': { base: 'R30_1', vat: 'R30_2', label: 'Regularizări taxă dedusă' },
  '34': { vat: 'R31_2', label: 'Ajustări conform pro-rata / ajustări de taxă' },
  '35': { vat: 'R32_2', label: 'TOTAL TAXĂ DEDUSĂ' },
  '36': { vat: 'R33_2', label: 'Suma negativă a TVA în perioada de raportare' },
  '37': { vat: 'R34_2', label: 'Taxa de plată în perioada de raportare' },
  '38': { vat: 'R35_2', label: 'Soldul TVA de plată din decontul precedent, neachitat' },
  '39': { vat: 'R36_2', label: 'Diferențe de TVA de plată stabilite de organele fiscale' },
  '40': { vat: 'R37_2', label: 'TVA de plată cumulat' },
  '41': { vat: 'R38_2', label: 'Soldul sumei negative din perioada precedentă, nesolicitat la rambursare' },
  '42': { vat: 'R39_2', label: 'Diferențe negative de TVA stabilite de organele fiscale' },
  '43': { vat: 'R40_2', label: 'Suma negativă a TVA cumulată' },
  '44': { vat: 'R41_2', label: 'Sold TVA de plată la sfârșitul perioadei' },
  '45': { vat: 'R42_2', label: 'Soldul sumei negative de TVA la sfârșitul perioadei' },
};

/** Rows the form fills from others: the purchase side repeats what reverse charge owes. */
const MIRROR: Record<string, string> = { '20': '5', '20.1': '5.1', '21': '6', '22': '7', '22.1': '7.1', '23': '8', '26': '12', '26.1': '12.1', '26.2': '12.2' };
const COLLECTED = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18'];
const DEDUCTIBLE = ['20', '21', '22', '23', '24', '25', '26', '27', '28'];
const SUMS = new Set(['19', '30', '35', '36', '37', '40', '43', '44', '45', ...Object.keys(MIRROR)]);
/** The rows a person may add to or take from: the rest follow from them. */
export const ADJUSTABLE = Object.keys(ROWS).filter((r) => !SUMS.has(r));

export interface Amounts {
  base: number;
  vat: number;
}
export interface Line extends Amounts {
  row: string;
  label: string;
}

/** Whole lei, half away from zero. */
const lei = (cents: number) => Math.sign(cents) * Math.round(Math.abs(cents) / 100) || 0;

/** Every row of the return, in whole lei. `adjustments` are in lei, as a person writes them. */
export function returnRows(o: {
  parts: Part[];
  adjustments: (Amounts & { row: string })[];
  proRata: number;
  unpaid: number;
  carried: number;
}): Record<string, Amounts> {
  const cents: Record<string, Amounts> = {};
  const add = (row: string, base: number, vat: number) => {
    const had = cents[row] ?? { base: 0, vat: 0 };
    cents[row] = { base: had.base + base, vat: had.vat + vat };
  };
  for (const p of o.parts) {
    if (p.row) add(p.row, p.base, p.vat);
    if (p.row === '16' && p.of === '12') add('33', p.base, p.vat);
  }
  const typed: Record<string, Amounts> = {};
  for (const a of o.adjustments) {
    const had = typed[a.row] ?? { base: 0, vat: 0 };
    typed[a.row] = { base: had.base + a.base, vat: had.vat + a.vat };
  }
  const r: Record<string, Amounts> = {};
  for (const row of Object.keys(ROWS)) {
    const c = cents[row] ?? { base: 0, vat: 0 };
    const t = typed[row] ?? { base: 0, vat: 0 };
    r[row] = { base: lei(c.base) + t.base, vat: lei(c.vat) + t.vat };
  }
  const at = (row: string) => r[row] as Amounts;
  for (const [row, of] of Object.entries(MIRROR)) r[row] = { ...at(of) };
  const total = (rows: string[]): Amounts => rows.reduce((s, row) => ({ base: s.base + at(row).base, vat: s.vat + at(row).vat }), { base: 0, vat: 0 });
  const only = (vat: number): Amounts => ({ base: 0, vat });

  r['19'] = total(COLLECTED);
  r['30'] = total(DEDUCTIBLE);
  // What cars and the like leave out comes off before the pro-rata; a person's change to row 31 is on top of it.
  const typed31 = typed['31']?.vat ?? 0;
  r['31'] = only(Math.round(((at('30').vat + at('31').vat - typed31) * o.proRata) / 100) + typed31);
  r['35'] = total(['31', '32', '33', '34']);
  r['35'].base = 0;
  r['36'] = only(Math.max(at('35').vat - at('19').vat, 0));
  r['37'] = only(Math.max(at('19').vat - at('35').vat, 0));
  r['38'] = only(at('38').vat + o.unpaid);
  r['40'] = only(at('37').vat + at('38').vat + at('39').vat);
  r['41'] = only(at('41').vat + o.carried);
  r['43'] = only(at('36').vat + at('41').vat + at('42').vat);
  r['44'] = only(Math.max(at('40').vat - at('43').vat, 0));
  r['45'] = only(Math.max(at('43').vat - at('40').vat, 0));
  return r;
}

export type Kind = 'L' | 'T' | 'S' | 'A';
const CODE: Record<Kind, string> = { L: '301', T: '302', S: '303', A: '304' };

const two = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/**
 * The days a return covers, by the month it is filed for; null when that kind
 * has no return for that month. A quarterly return for a quarter's second month
 * is the one an intra-Community purchase asks for (OPANAF 174/2026, annex 2, e).
 */
export function periodOf(kind: Kind, year: number, month: number): { from: string; to: string } | null {
  const months = kind === 'L' ? 1 : kind === 'T' ? (month % 3 === 0 ? 3 : month % 3 === 2 ? 2 : 0) : kind === 'S' ? (month % 6 === 0 ? 6 : 0) : month === 12 ? 12 : 0;
  return months ? { from: iso(year, month - months + 1, 1), to: iso(year, month + 1, 0) } : null;
}

/** The payment's record number: its last two digits are the sum of the others. */
export function evidenceNumber(kind: Kind, year: number, month: number): string {
  const due = iso(year, month + 1, 25);
  const head = `10${CODE[kind]}01${two(month)}${two(year % 100)}25${due.slice(5, 7)}${due.slice(2, 4)}0000`;
  return head + two([...head].reduce((s, d) => s + Number(d), 0) % 100);
}

export interface Declarant {
  last_name: string;
  first_name: string;
  role: string;
  cui: string;
  name: string;
  address: string;
  phone?: string;
  email?: string;
  bank: string;
  iban: string;
  caen: string;
}
export interface Waits extends Amounts {
  recentBase: number;
  recentVat: number;
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch] as string);

/** The file ANAF takes, in the attributes' order of its schema. */
export function returnXml(o: {
  kind: Kind;
  year: number;
  month: number;
  declarant: Declarant;
  rows: Record<string, Amounts>;
  proRata: number;
  refund: boolean;
  grain: boolean;
  phones: boolean;
  chips: boolean;
  consoles: boolean;
  sales: Waits;
  purchases: Waits;
}): string {
  const d = o.declarant;
  const yes = (v: boolean) => (v ? 'D' : 'N');
  const amounts: [string, number][] = [];
  for (const [row, names] of Object.entries(ROWS)) {
    const a = o.rows[row] as Amounts;
    // The sums are always there; another row only when it has something to say.
    const said = SUMS.has(row) && !(row in MIRROR);
    if (names.base && (said || a.base || a.vat)) amounts.push([names.base, a.base]);
    if (names.vat && (said || a.base || a.vat)) amounts.push([names.vat, a.vat]);
  }
  const waits = (w: Waits, k: string): [string, number][] =>
    w.base || w.vat ? [[`valoare_${k}`, lei(w.base)], [`valoare_${k}1`, lei(w.recentBase)], [`tva_${k}`, lei(w.vat)], [`tva_${k}1`, lei(w.recentVat)]] : [];
  const attributes: [string, unknown][] = [
    ['luna', o.month],
    ['an', o.year],
    ['depusReprezentant', 0],
    ['bifa_interne', 0],
    ['temei', 0],
    ['nume_declar', d.last_name.slice(0, 75)],
    ['prenume_declar', d.first_name.slice(0, 75)],
    ['functie_declar', d.role.slice(0, 50)],
    ['cui', d.cui],
    ['den', d.name.slice(0, 200)],
    ['adresa', d.address.slice(0, 1000)],
    ...(d.phone ? [['telefon', d.phone.replace(/[^\d+]/g, '').slice(0, 15)] as [string, unknown]] : []),
    ...(d.email ? [['mail', d.email.slice(0, 200)] as [string, unknown]] : []),
    ['banca', d.bank.replace(/[,#]/g, ' ').slice(0, 50)],
    ['cont', d.iban.replace(/[\s,#]/g, '').slice(0, 50)],
    ['caen', d.caen],
    ['tip_decont', o.kind],
    ['pro_rata', o.proRata],
    ['bifa_cereale', yes(o.grain)],
    ['bifa_mob', yes(o.phones)],
    ['bifa_disp', yes(o.chips)],
    ['bifa_cons', yes(o.consoles)],
    ['solicit_ramb', yes(o.refund)],
    ['nr_evid', evidenceNumber(o.kind, o.year, o.month)],
    ['totalPlata_A', amounts.reduce((s, [, v]) => s + v, 0)],
    ...amounts,
    ...waits(o.sales, 'a'),
    ...waits(o.purchases, 'b'),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<declaratie300 xmlns="mfp:anaf:dgti:d300:declaratie:v12" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="mfp:anaf:dgti:d300:declaratie:v12 D300.xsd"
${attributes.map(([k, v]) => `  ${k}="${esc(v)}"`).join('\n')}/>
`;
}
