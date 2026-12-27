// Romanian working days: what a month's salary, a certificate and the D112 are counted in.

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Orthodox Easter Sunday (Meeus), on the civil calendar: 13 days ahead of the Julian one until 2099. */
export function easter(year: number): string {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  return iso(Date.UTC(year, month - 1, ((d + e + 114) % 31) + 1) + 13 * DAY);
}

const known = new Map<number, Set<string>>();
/** The legal holidays of art. 139 of the Labour Code. */
export function holidays(year: number): Set<string> {
  let set = known.get(year);
  if (!set) {
    const fixed = ['01-01', '01-02', '01-06', '01-07', '01-24', '05-01', '06-01', '08-15', '11-30', '12-01', '12-25', '12-26'];
    const sunday = at(easter(year));
    // Good Friday, Easter and Pentecost, each with its Monday.
    set = new Set([...fixed.map((d) => `${year}-${d}`), ...[-2, 0, 1, 49, 50].map((n) => iso(sunday + n * DAY))]);
    known.set(year, set);
  }
  return set;
}

/** Calendar days from one day to another, both counted. */
export const span = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY) + 1;

/** The working days from one day to another, both included: Monday to Friday, without the legal holidays. */
export function workingDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = at(from); t <= at(to); t += DAY) {
    const weekday = new Date(t).getUTCDay();
    const day = iso(t);
    if (weekday > 0 && weekday < 6 && !holidays(Number(day.slice(0, 4))).has(day)) out.push(day);
  }
  return out;
}

export const monthStart = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`;
export const monthEnd = (year: number, month: number) => iso(Date.UTC(year, month, 0));
