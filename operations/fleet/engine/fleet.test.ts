// The fleet's actions and its clock job over the SDK's test host.
import { describe, expect, it } from 'bun:test';
import { type TestHostOptions, testHost } from '@zveltio/sdk/testing';
import { recordService, renewPaper } from './actions';
import jobs from './jobs.ts';
import { warning } from './words';

const CAR = '0b6f1c1e-7a50-4a5e-9f43-0d5b1a2c3d4e';
const SOLD = '1b6f1c1e-7a50-4a5e-9f43-0d5b1a2c3d4e';
const PAPER = '2b6f1c1e-7a50-4a5e-9f43-0d5b1a2c3d4e';
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const fleet = (papers: Record<string, unknown>[] = [], settings: Record<string, unknown> = { notify_email: 'boss@example.com', warn_days: 30, language: 'en' }) =>
  testHost({
    dir: new URL('..', import.meta.url),
    actions: { recordService, renewPaper },
    jobs,
    rows: {
      fleet_vehicles: [
        { id: CAR, plate: 'B-1', last_km: 1000, status: 'active' },
        { id: SOLD, plate: 'B-2', last_km: 5, status: 'sold' },
      ],
      fleet_papers: papers,
      fleet_settings: [settings],
    },
  } as unknown as TestHostOptions);
const paper = (id: string, n: number, more = {}) => ({ id, vehicle_id: CAR, kind: 'inspection', valid_until: day(n), state: 'valid', ...more });
const states = (t: ReturnType<typeof fleet>) => t.rows('fleet_papers').map((p) => p.state);

describe('the papers', () => {
  it('are told of once when the end is near and once when it has passed', async () => {
    const t = fleet([paper('1', 10), paper('2', -2, { kind: 'hull' }), paper('3', 200)]);
    await t.job('checkPapers', {});
    await t.job('checkPapers', {});
    expect(states(t)).toEqual(['expiring', 'expired', 'valid']);
    expect(t.mail).toHaveLength(1);
    expect(t.mail[0]?.subject).toBe('Vehicle papers that expire: 2');
    expect(t.mail[0]?.text).toContain('B-1: Own damage insurance, expired on');

    Object.assign(t.rows('fleet_papers')[0] as object, { valid_until: day(-1) });
    await t.job('checkPapers', {});
    expect(t.mail).toHaveLength(2);
    expect(t.mail[1]?.text).toContain('Technical inspection, expired on');
  });

  it('of a sold vehicle are not told of, nor those already renewed', async () => {
    const t = fleet([paper('1', 1, { vehicle_id: SOLD }), paper('2', 1, { state: 'replaced' })]);
    await t.job('checkPapers', {});
    expect(t.mail).toHaveLength(0);
  });

  it('of sold vehicles do not hold back the others, however many', async () => {
    const t = fleet([...Array.from({ length: 200 }, (_, i) => paper(`s${i}`, -400, { vehicle_id: SOLD, state: 'expired' })), paper('1', 10)]);
    await t.job('checkPapers', {});
    expect(t.mail.map((m) => m.text)).toEqual([expect.stringMatching(/^B-1: .*$/)]);
  });

  it('wait for an address, and are told of once there is one', async () => {
    const t = fleet([paper('1', 10)], { warn_days: 30 });
    await t.job('checkPapers', {});
    expect([states(t), t.mail.length]).toEqual([['expiring'], 0]);
    Object.assign(t.rows('fleet_settings')[0] as object, { notify_email: 'boss@example.com' });
    await t.job('checkPapers', {});
    expect(t.mail).toHaveLength(1);
  });

  it('go back to valid when the day is corrected', async () => {
    const t = fleet([paper('1', 300, { state: 'expired', warned_on: day(-1) })]);
    await t.job('checkPapers', {});
    expect(t.rows('fleet_papers')[0]).toMatchObject({ state: 'valid', warned_on: null });
  });

  it('are renewed by a new one, and the old one stays', async () => {
    const t = fleet([paper(PAPER, 5)]);
    await expect(t.action('renewPaper', { id: PAPER, valid_until: day(5) })).rejects.toMatchObject({ code: 'not_later' });
    await t.action('renewPaper', { id: PAPER, valid_until: day(370), number: 'RO-7', cost: 120 });
    expect(t.rows('fleet_papers')).toMatchObject([{ state: 'replaced' }, { vehicle_id: CAR, kind: 'inspection', number: 'RO-7', valid_until: day(370) }]);
    await expect(t.action('renewPaper', { id: PAPER, valid_until: day(400) })).rejects.toMatchObject({ code: 'precondition_failed' });
  });

  it('have their names in every language', () => {
    const due = [{ plate: 'B-1', kind: 'inspection', day: '2027-01-15', expired: false }];
    expect(warning('ro', due)).toEqual({ subject: 'Acte auto care expiră: 1', text: 'B-1: ITP, expiră la 15 ianuarie 2027' });
    expect(new Set(['en', 'ro', 'de', 'fr', 'es', 'it', 'hu', 'nl', 'pl'].map((l) => warning(l, due).subject)).size).toBe(9);
    expect(warning(null, due).subject).toBe('Vehicle papers that expire: 1');
  });
});

describe('a visit to the workshop', () => {
  const km = (t: ReturnType<typeof fleet>) => t.rows('fleet_vehicles')[0]?.last_km;

  it('moves the odometer, and never back', async () => {
    const t = fleet();
    await expect(t.action('recordService', { vehicle_id: CAR, km: 10 })).rejects.toMatchObject({ code: 'km_too_low' });
    await t.action('recordService', { vehicle_id: CAR, km: 1200, total: 350.5, notes: 'Oil' });
    expect(km(t)).toBe(1200);
  });

  it('may be entered late, between its neighbours', async () => {
    const t = fleet();
    await t.action('recordService', { vehicle_id: CAR, km: 1200 });
    await t.action('recordService', { vehicle_id: CAR, km: 800, visited_on: day(-60) });
    expect(km(t)).toBe(1200);
    await expect(t.action('recordService', { vehicle_id: CAR, km: 700, visited_on: day(-30) })).rejects.toMatchObject({ code: 'km_too_low' });
    await expect(t.action('recordService', { vehicle_id: CAR, km: 1300, visited_on: day(-30) })).rejects.toMatchObject({ code: 'km_too_high' });
    await expect(t.action('recordService', { vehicle_id: CAR, km: 1300, visited_on: day(3) })).rejects.toMatchObject({ code: 'in_the_future' });
  });
});
