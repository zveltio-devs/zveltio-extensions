import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';
import { type Client, type Slot, claim, makeBooking } from './booking.js';

export const book: ExtensionAction = async (input, host) => {
  const made = await makeBooking(host.collections, host.timezone, input as unknown as Slot & Client);
  return { id: made.id };
};

/** Another time, or another person or room. The client is reminded of the new time. */
export const move: ExtensionAction = async (input, host) => {
  const { id, resource_id, starts_at } = input as { id: string; resource_id: string; starts_at: string };
  const a = await host.collections.read('appointments', id);
  if (!a) throw new ActionRefusal(404, 'appointment_not_found', 'No such appointment.');
  const time = await claim(host.collections, host.timezone, { resource_id, service_id: String(a.service_id), starts_at }, String(a.client_name), id);
  await host.collections.update('appointments', id, { resource_id, ...time, reminder: 'due' }, { expect: { status: ['booked'] } });
  return { id };
};

export const setStatus: ExtensionAction = async (input, host) => {
  const { id, status } = input as { id: string; status: string };
  await host.collections.update('appointments', id, { status }, { expect: { status: ['booked'] } });
  return { id };
};
