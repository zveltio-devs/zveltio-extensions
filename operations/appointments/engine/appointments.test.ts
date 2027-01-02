// The appointments over the SDK's test host, whose firm is in UTC.
import { describe, expect, it } from 'bun:test';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { book, move, setStatus } from './actions';
import { freeTimes } from './booking';
import jobs from './jobs.ts';
import { hoursOn, instant, localTime } from './time';
import { message } from './words';

const ANA = '0b6f1c1e-7a50-4a5e-9f43-0d5b1a2c3d4e';
const DAN = '3b6f1c1e-7a50-4a5e-9f43-0d5b1a2c3d4e';
const CUT = '1b6f1c1e-7a50-4a5e-9f43-0d5b1a2c3d4e';
/** The next Monday at least a week away. */
const MON = (() => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d;
})();
const day = (n: number) => new Date(MON.getTime() + n * 86_400_000).toISOString().slice(0, 10);
const at = (hour: string, n = 0) => `${day(n)}T${hour}:00.000Z`;
const wants = (hour: string, more = {}) => ({ resource_id: ANA, service_id: CUT, starts_at: at(hour), client_name: 'Eva', client_email: 'eva@example.com', ...more });
const hours = (id: string, first_day: string, last_day: string, opens: string, closes: string, resource_id = ANA) => ({ id, resource_id, first_day, last_day, opens, closes });

const salon = (more: Record<string, Record<string, unknown>[]> = {}) =>
  testHost({
    dir: new URL('..', import.meta.url),
    actions: { book, move, setStatus },
    jobs,
    rows: {
      appointment_resources: [{ id: ANA, name: 'Ana', turn: 0, active: true }, { id: DAN, name: 'Dan', turn: 0, active: true }],
      appointment_services: [{ id: CUT, name: 'Cut', minutes: 30, active: true }],
      appointment_hours: [hours('1', 'mon', 'fri', '09:00', '12:00'), hours('2', 'mon', 'fri', '13:00', '17:00'), hours('3', 'mon', 'sun', '00:00', '23:59', DAN)],
      ...more,
    },
  } as unknown as TestHostOptions);
const refusal = (t: ReturnType<typeof salon>, input: unknown) => t.action('book', input).then(() => 'booked', (e) => (e as { code?: string }).code);

describe('a booking', () => {
  it('takes a time once', async () => {
    const t = salon();
    expect(await refusal(t, wants('10:00'))).toBe('booked');
    expect(await refusal(t, wants('10:15'))).toBe('taken');
    expect(await refusal(t, wants('10:30'))).toBe('booked');
    expect(await refusal(t, wants('10:15', { resource_id: DAN }))).toBe('booked');
    expect(t.rows('appointments')).toHaveLength(3);
  });

  it('keeps to the working hours, the break and the days off', async () => {
    const t = salon({ appointment_closures: [{ id: '1', starts_on: day(1), ends_on: day(2), resource_id: null }, { id: '2', starts_on: day(3), ends_on: day(3), resource_id: DAN }] });
    expect(await refusal(t, wants('08:30'))).toBe('closed');
    expect(await refusal(t, wants('11:45'))).toBe('closed');
    expect(await refusal(t, wants('16:45'))).toBe('closed');
    expect(await refusal(t, wants('10:00', { starts_at: at('10:00', 5) }))).toBe('closed');
    expect(await refusal(t, wants('10:00', { starts_at: at('10:00', 2) }))).toBe('closed');
    expect(await refusal(t, wants('10:00', { starts_at: at('10:00', 3), resource_id: DAN }))).toBe('closed');
    expect(await refusal(t, wants('10:00', { starts_at: at('10:00', 3) }))).toBe('booked');
    expect(await refusal(t, wants('10:00', { starts_at: '2020-01-06T10:00:00Z' }))).toBe('in_the_past');
  });

  it('is refused for what is not offered any more', async () => {
    const t = salon();
    Object.assign(t.rows('appointment_services')[0] as object, { active: false });
    expect(await refusal(t, wants('10:00'))).toBe('not_bookable');
  });

  it('moves, over its own time too, and is reminded of again', async () => {
    const t = salon();
    const { id } = (await t.action('book', wants('10:00'))) as { id: string };
    await t.action('book', wants('11:00'));
    Object.assign(t.rows('appointments')[0] as object, { reminder: 'sent' });
    await t.action('move', { id, resource_id: ANA, starts_at: at('10:15') });
    expect(t.rows('appointments')[0]).toMatchObject({ title: '10:15 Eva: Cut, Ana', starts_at: at('10:15'), ends_at: at('10:45'), reminder: 'due' });
    await expect(t.action('move', { id, resource_id: ANA, starts_at: at('10:45') })).rejects.toMatchObject({ code: 'taken' });
    await t.action('setStatus', { id, status: 'cancelled' });
    await expect(t.action('move', { id, resource_id: ANA, starts_at: at('09:00') })).rejects.toMatchObject({ code: 'precondition_failed' });
    expect(await refusal(t, wants('10:15'))).toBe('booked');
  });
});

describe('the clock', () => {
  it('reads the wall of the firm, in winter and in summer', () => {
    const zone = 'Europe/Bucharest';
    expect(instant('2027-01-15', '09:00', zone).toISOString()).toBe('2027-01-15T07:00:00.000Z');
    expect(instant('2027-07-15', '09:00', zone).toISOString()).toBe('2027-07-15T06:00:00.000Z');
    expect(localTime(new Date('2027-01-15T22:30:00Z'), zone)).toEqual({ day: '2027-01-16', hour: '00:30' });
  });

  it('counts days over the end of the week', () => {
    const rows = [hours('1', 'sat', 'mon', '09:00', '12:00'), hours('2', 'tue', 'tue', '09:00', '12:00')];
    const on = (d: string) => hoursOn(rows, d).map((r) => r.id);
    expect([on('2027-01-09'), on('2027-01-11'), on('2027-01-12'), on('2027-01-13')]).toEqual([['1'], ['1'], ['2'], []]);
  });

  it('gives the free times around what is booked', async () => {
    const list = async (collection: string) => ({
      records:
        collection === 'appointment_hours' ? [hours('1', 'mon', 'fri', '09:00', '11:00')]
        : collection === 'appointments' ? [{ starts_at: at('09:15'), ends_at: at('09:45') }]
        : [],
    });
    const free = await freeTimes({ list, read: async () => null } as never, 'UTC', ANA, 30, day(0));
    expect(free.map((f) => f.toISOString().slice(11, 16))).toEqual(['09:45', '10:15']);
  });
});

describe('the website', () => {
  const settings = [{ id: 's', online: true, days_ahead: 60, notify_email: 'desk@example.com', language: 'en', signature: 'Salon Ana', remind_hours: 24 }];

  it('is answered by e-mail, and the firm is told of what was booked', async () => {
    const t = salon({ appointment_settings: settings });
    await t.job('bookOnline', wants('10:00'));
    await t.job('bookOnline', wants('10:00', { client_email: 'ion@example.com' }));
    await t.job('answer', {});
    await t.job('answer', {});
    expect(t.rows('appointment_requests').map((r) => [r.refused ?? null, r.answer])).toEqual([[null, 'sent'], ['taken', 'sent']]);
    expect(t.mail.map((m) => String(m.to)).sort()).toEqual(['desk@example.com', 'eva@example.com', 'ion@example.com']);
    expect(t.mail.find((m) => String(m.to) === 'ion@example.com')?.text).toContain('could not be booked: the time is already taken.\n\nSalon Ana');
    expect(t.rows('appointment_settings')[0]?.zone).toBeTruthy();
  });

  it('books no further ahead than the firm allows', async () => {
    const t = salon({ appointment_settings: [{ ...settings[0], days_ahead: 1 }] });
    await t.job('bookOnline', wants('10:00'));
    expect([t.rows('appointments').length, t.rows('appointment_requests')[0]?.refused]).toEqual([0, 'too_far']);
  });

  it('cannot fill an inbox or the calendar: five requests a day for an address', async () => {
    const t = salon({ appointment_settings: settings, appointment_requests: [1, 2, 3, 4, 5].map((i) => ({ id: String(i), client_email: 'eva@example.com', created_at: new Date().toISOString(), answer: 'sent' })) });
    await t.job('bookOnline', wants('10:00'));
    expect([t.rows('appointments').length, t.rows('appointment_requests').length]).toEqual([0, 5]);
  });
});

describe('a reminder', () => {
  const soon = (more = {}) => ({ id: '9', title: 'Eva', resource_id: ANA, service_id: CUT, ends_at: new Date(Date.now() + 6 * 3_600_000).toISOString(), client_name: 'Eva', client_email: 'eva@example.com', status: 'booked', reminder: 'due', starts_at: new Date(Date.now() + 5 * 3_600_000).toISOString(), created_at: new Date(Date.now() - 9 * 86_400_000).toISOString(), ...more });

  it('goes once, and to nobody who booked just now or cancelled', async () => {
    const t = salon({ appointments: [soon(), soon({ id: '8', created_at: new Date().toISOString() }), soon({ id: '7', status: 'cancelled' }), soon({ id: '6', client_email: null })] });
    await t.job('remind', {});
    await t.job('remind', {});
    expect(t.mail).toHaveLength(1);
    expect(t.rows('appointments').map((a) => a.reminder)).toEqual(['sent', 'due', 'due', 'due']);
  });

  it('is off at zero hours', async () => {
    const t = salon({ appointments: [soon()], appointment_settings: [{ id: 's', remind_hours: 0 }] });
    await t.job('remind', {});
    expect(t.mail).toHaveLength(0);
  });
});

it('writes in every language, and puts no word of a name in the sentence', () => {
  const about = { starts_at: '2027-01-15T07:00:00Z', client_name: '{when}', refused: 'closed' };
  expect(message({ language: 'ro' }, 'booked', 'Europe/Bucharest', about).text).toBe('Programarea este confirmată: vineri, 15 ianuarie 2027 la 09:00.');
  expect(message({ language: 'ro' }, 'online', 'UTC', about).text).toStartWith('{when}: ');
  for (const language of ['en', 'ro', 'de', 'fr', 'es', 'it', 'hu', 'nl', 'pl']) {
    expect(message({ language }, 'refused', 'UTC', about).text).not.toMatch(/[{}]|undefined|: $/);
  }
});
