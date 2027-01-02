// What a medical certificate pays (OUG 158/2005, OUG 91/2025), and how the
// amount is taxed. Pure: amounts in whole lei, days as `YYYY-MM-DD`.
import { span, workingDays } from './calendar.js';

interface Code {
  /** Of the daily average; code 01 goes by the length of the illness instead. */
  percent: number;
  /** The health fund bears it from the first day; else the employer bears the first five. */
  fund?: true;
  /** Not income for the tax: art. 62 letter c of the Fiscal Code. */
  untaxed?: true;
  /** Owes the health contribution, since August 2025. */
  cass?: true;
  /** No day is taken off (the exceptions to OUG 91/2025). */
  whole?: true;
  /** A work accident or an occupational disease the pension house confirmed (Law 346/2002): only the tax is owed on it. */
  accident?: true;
}

/** The indemnity codes a certificate can carry. Shorter hours (10) and other work (11) are declared elsewhere or otherwise. */
export const CODES: Record<string, Code> = {
  '01': { percent: 0, cass: true },
  '02': { percent: 80, accident: true, whole: true },
  '03': { percent: 80, accident: true, whole: true },
  '04': { percent: 80, accident: true, whole: true },
  '05': { percent: 100 },
  '06': { percent: 100 },
  '07': { percent: 75, fund: true, cass: true },
  '08': { percent: 85, fund: true, untaxed: true, whole: true },
  '09': { percent: 85, fund: true, untaxed: true },
  '12': { percent: 100 },
  '13': { percent: 75 },
  '14': { percent: 100 },
  '15': { percent: 75, fund: true, untaxed: true, whole: true },
  '16': { percent: 100 },
  '17': { percent: 85, fund: true, untaxed: true, whole: true },
  '51': { percent: 100, fund: true, whole: true },
  '91': { percent: 85, fund: true, untaxed: true },
  '92': { percent: 85, fund: true, untaxed: true },
};

const HOSPITAL = '2';

export interface Certificate {
  from: string;
  to: string;
  issued: string;
  code: string;
  /** Who prescribed it: 1 family doctor, 2 hospital, 3 outpatient, 4 health house, 5 expert commission. */
  place: string;
  national_programme: boolean;
  /** A medical and surgical emergency. */
  emergency?: boolean;
  /** Instead of the one the code gives. */
  percent: number | null;
  /** The average daily income of the last six months. */
  daily: number;
}

export interface Paid {
  percent: number;
  /** A working day is taken off this certificate. */
  cut: boolean;
  /** Working days borne by the employer and by the fund, and how many of them are paid. */
  employer_days: number;
  employer_paid_days: number;
  fund_days: number;
  fund_paid_days: number;
  employer_amount: number;
  fund_amount: number;
}

/** What a certificate pays in an illness that began on `start` and is known to last until `end`. */
export function pays(c: Certificate, start: string, end: string): Paid {
  const rule = CODES[c.code]!;
  const length = span(start, end);
  const percent = c.percent ?? (c.code === '01' ? (length <= 7 ? 55 : length <= 14 ? 65 : 75) : rule.accident && c.emergency ? 100 : rule.percent);
  const cuts = c.issued >= '2026-02-01' && c.issued <= '2027-12-31' && !rule.whole && !c.national_programme && c.place !== HOSPITAL;
  const days = workingDays(c.from, c.to);
  // The employer bears the first five calendar days of the illness; the second to the sixth where the first is not paid;
  // the first three of a work accident.
  const employer_days = rule.fund ? 0 : days.filter((d) => span(start, d) <= (rule.accident ? 3 : cuts ? 6 : 5)).length;
  const fund_days = days.length - employer_days;
  // One day for the whole illness: the first working one.
  const cut = cuts && days.length > 0 && workingDays(start, days[0]!).length === 1;
  const employer_paid_days = employer_days - (cut && employer_days > 0 ? 1 : 0);
  const fund_paid_days = fund_days - (cut && employer_days === 0 ? 1 : 0);
  const amount = (n: number) => Math.round((c.daily * n * percent) / 100);
  return { percent, cut, employer_days, employer_paid_days, fund_days, fund_paid_days, employer_amount: amount(employer_paid_days), fund_amount: amount(fund_paid_days) };
}
