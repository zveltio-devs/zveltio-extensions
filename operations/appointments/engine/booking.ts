import { ActionRefusal, type HostCollections } from '@zveltio/sdk/extension';
import { type Hours, hoursOn, instant, localTime } from './time.js';

export type Row = Record<string, unknown>;
/** What the actions, the jobs and a public route's own reads (`host.own`) all have. */
export type Reads = Pick<HostCollections, 'list' | 'read'>;

export interface Client {
  client_name: string;
  client_email?: string | null;
  client_phone?: string | null;
  notes?: string | null;
}
export interface Slot {
  resource_id: string;
  service_id: string;
  starts_at: string;
}

const rows = async (c: Reads, collection: string, filter: Row) =>
  (await c.list(collection, { filter, limit: 500, count: 'none' })).records as Row[];

/** What is booked with a person or a room between two instants. */
export const bookedBetween = (c: Reads, resource: string, from: Date, to: Date) =>
  rows(c, 'appointments', { resource_id: resource, status: { neq: 'cancelled' }, starts_at: { lt: to.toISOString() }, ends_at: { gt: from.toISOString() } });

/** The hours of a person or a room on a day; none on a day off, theirs or everybody's. */
export async function openOn(c: Reads, resource: string, day: string): Promise<(Row & Hours)[]> {
  const off = await rows(c, 'appointment_closures', { starts_on: { lte: day }, ends_on: { gte: day } });
  if (off.some((o) => !o.resource_id || o.resource_id === resource)) return [];
  return hoursOn((await rows(c, 'appointment_hours', { resource_id: resource })) as (Row & Hours)[], day);
}

/** The person or room and the service, when both can be booked. */
export async function offered(c: Reads, resource_id: string, service_id: string): Promise<{ resource: Row; service: Row; minutes: number } | null> {
  const resource = await c.read('appointment_resources', resource_id);
  const service = await c.read('appointment_services', service_id);
  if (!resource || !service || resource.active === false || service.active === false) return null;
  return { resource, service, minutes: Number(service.minutes) };
}

/** The times a service can start on a day: one after another from each opening, around what is booked. */
export async function freeTimes(c: Reads, zone: string, resource: string, minutes: number, day: string, now = new Date()): Promise<Date[]> {
  const free: Date[] = [];
  const length = minutes * 60_000;
  for (const h of await openOn(c, resource, day)) {
    const closes = instant(day, String(h.closes), zone);
    let at = instant(day, String(h.opens), zone).getTime();
    const taken = await bookedBetween(c, resource, new Date(at), closes);
    while (at + length <= closes.getTime()) {
      const over = taken.filter((a) => Date.parse(String(a.starts_at)) < at + length && Date.parse(String(a.ends_at)) > at);
      if (over.length) {
        at = Math.max(...over.map((a) => Date.parse(String(a.ends_at))));
        continue;
      }
      if (at > now.getTime()) free.push(new Date(at));
      at += length;
    }
  }
  return free.sort((a, b) => a.getTime() - b.getTime());
}

/**
 * Two bookings at once both find the time free. The turn is the lock: it holds
 * the row of the person or room until this transaction ends, so the next one
 * waits, reads the new turn and finds the time taken.
 */
async function takeTurn(c: HostCollections, resource: string) {
  for (let attempt = 1; ; attempt++) {
    const turn = Number((await c.read('appointment_resources', resource))?.turn ?? 0);
    try {
      await c.update('appointment_resources', resource, { turn: turn + 1 }, { expect: { turn: [turn] } });
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== 'precondition_failed' || attempt === 10) throw error;
    }
  }
}

/**
 * The start and the end of a time that is free, held until this transaction ends, and what the calendar shows there. `moving` is the appointment that leaves its own.
 */
export async function claim(c: HostCollections, zone: string, slot: Slot, client: string, moving?: string): Promise<{ title: string; starts_at: string; ends_at: string }> {
  const what = await offered(c, slot.resource_id, slot.service_id);
  if (!what) throw new ActionRefusal(404, 'not_bookable', 'This cannot be booked.');
  const start = new Date(slot.starts_at);
  const length = what.minutes * 60_000;
  const end = new Date(start.getTime() + length);
  if (start.getTime() <= Date.now()) throw new ActionRefusal(422, 'in_the_past', 'This time has passed.');
  const from = localTime(start, zone);
  const to = localTime(end, zone);
  const open = await openOn(c, slot.resource_id, from.day);
  if (from.day !== to.day || !open.some((h) => from.hour >= String(h.opens) && to.hour <= String(h.closes))) {
    throw new ActionRefusal(422, 'closed', 'It is closed at this time. See Working hours and Days off.');
  }
  await takeTurn(c, slot.resource_id);
  if ((await bookedBetween(c, slot.resource_id, start, end)).some((a) => a.id !== moving)) {
    throw new ActionRefusal(409, 'taken', 'This time is already booked.');
  }
  return { title: `${from.hour} ${client}: ${what.service.name}, ${what.resource.name}`, starts_at: start.toISOString(), ends_at: end.toISOString() };
}

export async function makeBooking(c: HostCollections, zone: string, b: Slot & Client): Promise<Row> {
  const time = await claim(c, zone, b, b.client_name);
  return c.insert('appointments', {
    resource_id: b.resource_id,
    service_id: b.service_id,
    ...time,
    client_name: b.client_name,
    client_email: b.client_email || null,
    client_phone: b.client_phone || null,
    notes: b.notes || null,
  });
}

export const settingsOf = async (c: Reads): Promise<Row> =>
  ((await c.list('appointment_settings', { limit: 1, count: 'none' })).records as Row[])[0] ?? {};
