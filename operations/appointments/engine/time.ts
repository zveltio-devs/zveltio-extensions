// Days and hours in the firm's time zone. An appointment is an instant; the
// working hours are what the clock on the firm's wall says.

export const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** The day and the hour an instant falls on in a zone: `2026-12-28`, `14:30`. */
export function localTime(at: Date, zone: string): { day: string; hour: string } {
  const text = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format(at);
  return { day: text.slice(0, 10), hour: text.slice(11, 16) };
}

/** The instant a zone's clock reads this day and hour. An hour the clock skips in spring is the one after it. */
export function instant(day: string, hour: string, zone: string): Date {
  const wanted = Date.parse(`${day}T${hour}:00Z`);
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const read = localTime(new Date(at), zone);
    at += wanted - Date.parse(`${read.day}T${read.hour}:00Z`);
  }
  return new Date(at);
}

export interface Hours {
  first_day: unknown;
  last_day: unknown;
  opens: unknown;
  closes: unknown;
}

/** The working hours that hold on a day; `sat` to `mon` goes over the end of the week. */
export function hoursOn<H extends Hours>(rows: H[], day: string): H[] {
  const at = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return rows.filter((r) => {
    const from = WEEK.indexOf(String(r.first_day));
    const to = WEEK.indexOf(String(r.last_day));
    return from <= to ? from <= at && at <= to : at >= from || at <= to;
  });
}
