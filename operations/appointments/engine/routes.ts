import type { RouteHandler } from '@zveltio/sdk/extension';
import { type Reads, type Row, freeTimes, offered, settingsOf } from './booking.js';

// What a website asks, without a sign-in, once the firm turned online booking
// on: what is offered, when it is free, and a booking. None of it says who
// booked what. The answer to a booking goes to the client by e-mail.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const refuse = (status: number, error: string) => Response.json({ error }, { status });
const OFF = () => refuse(404, 'Online booking is off.');
const text = (value: unknown, most: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : null);

/** `GET /services`: what can be booked, and with whom. */
export const services: RouteHandler = async (_request, { host }) => {
  const own = host.own as Reads;
  if (!(await settingsOf(own)).online) return OFF();
  const active = async (collection: string) =>
    (await own.list(collection, { filter: { active: true }, sort: 'name', order: 'asc', limit: 500, count: 'none' })).records as Row[];
  return Response.json({
    services: (await active('appointment_services')).map((s) => ({ id: s.id, name: s.name, minutes: s.minutes, price: s.price ?? null })),
    resources: (await active('appointment_resources')).map((r) => ({ id: r.id, name: r.name })),
  });
};

/** `GET /free?resource=…&service=…&day=2027-01-15`: the times it can start. */
export const free: RouteHandler = async (request, { host }) => {
  const own = host.own as Reads;
  const settings = await settingsOf(own);
  if (!settings.online || !settings.zone) return OFF();
  const query = new URL(request.url).searchParams;
  const [resource, service, day] = ['resource', 'service', 'day'].map((k) => query.get(k) ?? '') as [string, string, string];
  if (!UUID.test(resource) || !UUID.test(service) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    return refuse(400, 'resource, service and day (2027-01-15) are needed.');
  }
  const what = await offered(own, resource, service);
  if (!what) return refuse(404, 'This cannot be booked.');
  const last = Date.now() + Number(settings.days_ahead ?? 60) * 86_400_000;
  const times = await freeTimes(own, String(settings.zone), resource, what.minutes, day);
  return Response.json({ free: times.filter((t) => t.getTime() <= last).map((t) => t.toISOString()) });
};

/** `POST /book`. A website cannot write: it asks, and `bookOnline` books. */
export const bookFromWebsite: RouteHandler = async (request, { host }) => {
  if (!(await settingsOf(host.own as Reads)).online) return OFF();
  const body = ((await request.json().catch(() => null)) ?? {}) as Row;
  const email = text(body.client_email, 254);
  const name = text(body.client_name, 120);
  const starts = String(body.starts_at);
  if (!UUID.test(String(body.resource_id)) || !UUID.test(String(body.service_id)) || !INSTANT.test(starts) || Number.isNaN(Date.parse(starts)) || !name || !email || !EMAIL.test(email)) {
    return refuse(400, 'resource_id, service_id, starts_at, client_name and client_email are needed.');
  }
  await host.enqueue?.('bookOnline', {
    resource_id: body.resource_id,
    service_id: body.service_id,
    starts_at: new Date(starts).toISOString(),
    client_name: name,
    client_email: email.toLowerCase(),
    client_phone: text(body.client_phone, 40),
    notes: text(body.notes, 1000),
  });
  return Response.json({ received: true }, { status: 202 });
};
