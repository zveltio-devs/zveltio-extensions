// The rates the National Bank of Romania publishes, for the currencies a firm
// chose. Each banking day's are kept once, under the day the bank gives them;
// a rate a person typed for that day stays.
import { ActionRefusal, type ExtensionAction, type ExtensionJob, todayIn } from '@zveltio/sdk/extension';
import { type Row, all, day } from './actions.js';

const SETTINGS = 'posting_settings';
const RATES = 'exchange_rates';
const BNR = 'https://curs.bnr.ro';
/** The bank's day ends in its own time zone, whatever the firm's. */
const ZONE = 'Europe/Bucharest';
/** The hour after which a banking day's rates are there. */
const PUBLISHED = 13;
/** Rates one run writes, under the engine's 1,000 calls; the next run takes the days that remain. */
const WRITTEN = 600;

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The newest day whose rates can be there: a weekend has none, a holiday is not known. */
export function expected(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' }).format(now));
  let d = todayIn(ZONE, now);
  if (hour < PUBLISHED) d = shift(d, -1);
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = shift(d, -1);
  return d;
}

export interface DayRates {
  date: string;
  /** Lei for one unit: the bank gives some currencies by the hundred. */
  rates: Map<string, number>;
}

/** The days of one of the bank's files, the oldest first. */
export function readRates(xml: string): DayRates[] {
  const days = [...xml.matchAll(/<Cube\s+date="(\d{4}-\d{2}-\d{2})"[^>]*>([\s\S]*?)<\/Cube>/g)].map(([, date, body]) => {
    const rates = new Map<string, number>();
    for (const [, attrs, value] of (body as string).matchAll(/<Rate\s([^>]*)>\s*([\d.]+)\s*<\/Rate>/g)) {
      const currency = /currency="([A-Z]{3})"/.exec(attrs as string)?.[1];
      const by = Number(/multiplier="(\d+)"/.exec(attrs as string)?.[1] ?? 1);
      const rate = Number((Number(value) / by).toFixed(6));
      if (currency && rate > 0) rates.set(currency, rate);
    }
    return { date: date as string, rates };
  });
  if (!days.length) throw new Error(`The BNR's file holds no rates: ${xml.slice(0, 200)}`);
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

/** Every hour: the days not here yet, up to the last one the bank published. */
export const bnrRates: ExtensionJob = async (_input, host) => {
  const s = ((await host.collections.list(SETTINGS, { limit: 1, count: 'none' })).records as Row[])[0];
  if (!s?.bnr_currencies || !s.bnr_until) return;
  const until = day(s.bnr_until);
  const now = new Date();
  if (until >= expected(now)) return;
  if (!host.fetch) throw new Error('This engine runs jobs without fetch.');

  // Ten banking days are more than ten days; further back there is a file for each year.
  const near = until >= shift(todayIn(ZONE, now), -10);
  const year = shift(until, 1).slice(0, 4);
  const res = await host.fetch(`${BNR}/${near ? 'nbrfxrates10days.xml' : `files/xml/years/nbrfxrates${year}.xml`}`);
  const text = await res.text();
  if (!res.ok) throw new Error(`The BNR answered ${res.status}: ${text.slice(0, 200)}`);
  const days = readRates(text).filter((d) => d.date > until);

  const wanted = String(s.bnr_currencies).split(', ');
  const save = (bnr_until: string) => host.collections.update(SETTINGS, String(s.id), { bnr_until });
  if (days.length) {
    const here = new Set(
      (await all(host, RATES, { date: { gte: days[0]?.date, lte: days.at(-1)?.date } })).flatMap((r) =>
        r.to_currency === 'RON' ? [`${r.from_currency}:${day(r.date)}`] : r.from_currency === 'RON' ? [`${r.to_currency}:${day(r.date)}`] : [],
      ),
    );
    let written = 0;
    for (const [i, d] of days.entries()) {
      if (written >= WRITTEN) return void (await save(days[i - 1]?.date as string));
      for (const c of wanted) {
        const rate = d.rates.get(c);
        if (rate === undefined || here.has(`${c}:${d.date}`)) continue;
        await host.collections.insert(RATES, { from_currency: c, to_currency: 'RON', rate, date: d.date, source: 'BNR' });
        written++;
      }
    }
    const last = days.at(-1) as DayRates;
    const missing = wanted.filter((c) => !last.rates.has(c));
    if (missing.length) console.error(`[accounting] the BNR gives no rate for ${missing.join(', ')}`);
  }
  // A year that is over holds nothing more, whatever its last banking day was.
  if (!near && year < todayIn(ZONE, now).slice(0, 4)) await save(`${year}-12-31`);
  else if (days.length) await save(days.at(-1)?.date as string);
};

/** The currencies whose rates the BNR gives from a day on; none, and no more are brought. */
const chooseRates: ExtensionAction = async (input, host) => {
  const { currencies, from } = input as { currencies?: string; from?: string };
  const chosen = [...new Set((currencies ?? '').toUpperCase().split(/[\s,;]+/).filter((c) => c && c !== 'RON'))];
  const wrong = chosen.find((c) => !/^[A-Z]{3}$/.test(c));
  if (wrong) throw new ActionRefusal(400, 'bad_currency', `"${wrong}" is not the three letters of a currency, such as EUR.`);
  const today = todayIn(ZONE);
  const start = from ?? `${today.slice(0, 4)}-01-01`;
  // The bank's yearly files begin in 2005.
  if (start < '2005-01-03' || start > today) throw new ActionRefusal(400, 'bad_day', 'Choose a day from 2005 until today.');
  const s = ((await host.collections.list(SETTINGS, { limit: 1, count: 'none' })).records as Row[])[0];
  const data = { bnr_currencies: chosen.join(', ') || null, bnr_until: chosen.length ? shift(start, -1) : null };
  if (s) await host.collections.update(SETTINGS, String(s.id), data);
  else await host.collections.insert(SETTINGS, { singleton: 'posting', ...data });
  return chosen.length ? { job: await host.enqueue('bnrRates', {}) } : {};
};

export const bnrActions = { chooseRates };
