// The BNR's rates over the SDK's test host; the files stand in for the bank's.
import { afterAll, beforeAll, describe, expect, it, setSystemTime } from 'bun:test';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { bnrActions, expected, readRates } from './bnr';
import jobs from './jobs';

const file = (days: Record<string, Record<string, string>>) =>
  `<?xml version="1.0" encoding="utf-8"?><DataSet xmlns="https://www.bnr.ro/xsd"><Header><PublishingDate>2026-12-28</PublishingDate></Header><Body><OrigCurrency>RON</OrigCurrency>${Object.entries(days)
    .map(([d, r]) => `<Cube date="${d}">${Object.entries(r).map(([c, v]) => `<Rate currency="${c}"${c === 'HUF' ? ' multiplier="100"' : ''}>${v}</Rate>`).join('\n')}</Cube>`)
    .join('')}</Body></DataSet>`;

const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const LAST = '2025';

function bank(files: Record<string, string>, rates: Record<string, unknown>[] = []) {
  const asked: string[] = [];
  const books = testHost({
    dir: new URL('..', import.meta.url),
    actions: bnrActions,
    jobs,
    rows: { exchange_rates: rates },
    fetch: async (url: unknown) => {
      asked.push(String(url));
      const body = files[String(url).replace('https://curs.bnr.ro/', '')];
      return new Response(body ?? 'no', { status: body ? 200 : 404 });
    },
  } as unknown as TestHostOptions);
  const kept = () => books.rows('exchange_rates').map((r) => `${String(r.date).slice(0, 10)} ${r.from_currency} ${Number(r.rate)} ${r.source}`).sort();
  return { books, asked, kept, settings: () => books.rows('posting_settings')[0] as Record<string, unknown> };
}

// The dates below are of 2026, and a void or a rate is dated today.
beforeAll(() => void setSystemTime(new Date('2026-12-28T12:00:00Z')));
afterAll(() => void setSystemTime());

describe('the BNR’s rates', () => {
  it('reads a day, and gives one unit of what is quoted by the hundred', () => {
    const [d] = readRates(file({ '2026-12-28': { EUR: '5.0913', HUF: '1.3201' } }));
    expect(d?.date).toBe('2026-12-28');
    expect([...(d?.rates ?? [])]).toEqual([['EUR', 5.0913], ['HUF', 0.013201]]);
    expect(() => readRates('<html>maintenance</html>')).toThrow('no rates');
  });

  it('waits for 13:00 in Bucharest, and for no weekend', () => {
    expect(expected(new Date('2026-12-28T10:59:00Z'))).toBe('2026-12-25');
    expect(expected(new Date('2026-12-28T11:00:00Z'))).toBe('2026-12-28');
    expect(expected(new Date('2026-12-27T15:00:00Z'))).toBe('2026-12-25');
  });

  it('brings the chosen currencies from a day on, year by year, and keeps what a person typed', async () => {
    const near = { [ago(3)]: { EUR: '5.2', USD: '4.5' }, [ago(2)]: { EUR: '5.3', USD: '4.6' } };
    const w = bank(
      { [`files/xml/years/nbrfxrates${LAST}.xml`]: file({ [`${LAST}-01-10`]: { EUR: '5', USD: '4' }, [`${LAST}-12-30`]: { EUR: '5.1', HUF: '1.3' } }), 'nbrfxrates10days.xml': file(near) },
      [{ from_currency: 'EUR', to_currency: 'RON', rate: 5.09, date: `${LAST}-12-30`, source: 'manual' }],
    );
    await w.books.action('chooseRates', { currencies: 'eur; huf', from: `${LAST}-06-01` });
    expect(w.settings()).toMatchObject({ bnr_currencies: 'EUR, HUF' });
    await w.books.runQueued();
    expect(w.kept()).toEqual([`${LAST}-12-30 EUR 5.09 manual`, `${LAST}-12-30 HUF 0.013 BNR`]);
    expect(String(w.settings().bnr_until).slice(0, 10)).toBe(`${LAST}-12-31`);

    Object.assign(w.settings(), { bnr_until: ago(4), bnr_currencies: 'EUR' });
    await w.books.job('bnrRates');
    await w.books.job('bnrRates');
    expect(w.kept().filter((r) => r.startsWith(ago(3)) || r.startsWith(ago(2)))).toEqual([`${ago(3)} EUR 5.2 BNR`, `${ago(2)} EUR 5.3 BNR`]);
    expect(String(w.settings().bnr_until).slice(0, 10)).toBe(ago(2));
  });

  it('asks the bank for nothing until chosen, once stopped, or when all is here', async () => {
    const w = bank({});
    await w.books.job('bnrRates');
    await w.books.action('chooseRates', { currencies: 'EUR' });
    Object.assign(w.settings(), { bnr_until: ago(0) });
    await w.books.runQueued();
    await w.books.action('chooseRates', { currencies: '' });
    await w.books.job('bnrRates');
    expect(w.asked).toEqual([]);
    expect(w.settings().bnr_currencies ?? null).toBeNull();
  });

  it('refuses what is not a currency, and a day the bank has no file for', async () => {
    const w = bank({});
    await expect(w.books.action('chooseRates', { currencies: 'EURO' })).rejects.toMatchObject({ code: 'bad_currency' });
    await expect(w.books.action('chooseRates', { currencies: 'EUR', from: '1999-01-01' })).rejects.toMatchObject({ code: 'bad_day' });
  });
});
