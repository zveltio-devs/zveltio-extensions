// How long an invoice may wait before ANAF must have it: five working days
// after its date (OUG 120/2021 art. 10 (7), as amended by OUG 89/2025). The day
// of issue does not count, nor do weekends and Romania's public holidays (Codul
// muncii art. 139). Dates are `YYYY-MM-DD`, with no time and no zone.

const DAY = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (date: string, days: number) => iso(at(date) + days * DAY);

/** Orthodox Easter Sunday: Meeus' Julian rule, moved to the Gregorian calendar (1900 to 2099). */
function easter(year: number): number {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  return Date.UTC(year, month - 1, ((d + e + 114) % 31) + 1) + 13 * DAY;
}

const FIXED = ['01-01', '01-02', '01-06', '01-07', '01-24', '05-01', '06-01', '08-15', '11-30', '12-01', '12-25', '12-26'];
/** Good Friday, Easter and its Monday, Pentecost and its Monday, in days from Easter Sunday. */
const MOVING = [-2, 0, 1, 49, 50];

export function isWorkingDay(date: string): boolean {
  const weekday = new Date(at(date)).getUTCDay();
  if (weekday === 0 || weekday === 6 || FIXED.includes(date.slice(5))) return false;
  return !MOVING.includes((at(date) - easter(Number(date.slice(0, 4)))) / DAY);
}

export function addWorkingDays(date: string, days: number): string {
  let d = date;
  for (let left = days; left > 0; ) {
    d = addDays(d, 1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

/** The last day on which an invoice of this date is filed in time. */
export const fileBy = (invoiceDate: string) => addWorkingDays(invoiceDate, 5);

/** Where an invoice not filed yet stands today: `soon` when two working days or fewer are left. */
export function standing(by: string, today: string): 'in_time' | 'soon' | 'late' {
  if (by < today) return 'late';
  return by <= addWorkingDays(today, 2) ? 'soon' : 'in_time';
}
