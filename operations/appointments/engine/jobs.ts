import type { ExtensionJob, JobHost } from '@zveltio/sdk/extension';
import { type Client, type Row, type Slot, makeBooking, settingsOf } from './booking.js';
import { message } from './words.js';

/** E-mails one run sends; the next one takes the rest. */
const MAILS = 50;
/** Requests of one address in a day: more would let a stranger fill somebody's inbox, and the calendar. */
const A_DAY = 5;
const DAY = 86_400_000;
const REFUSED = ['not_bookable', 'in_the_past', 'closed', 'taken'];

/** One transaction: the booking and what to tell the client. A job that sends mail has none, so `answer` sends it. */
const bookOnline: ExtensionJob = async (input, host) => {
  const b = input as unknown as Slot & Client;
  const today = await host.collections.list('appointment_requests', {
    filter: { client_email: b.client_email, created_at: { gt: new Date(Date.now() - DAY).toISOString() } },
    limit: A_DAY,
    count: 'none',
  });
  if ((today.records as Row[]).length >= A_DAY) return;
  const settings = await settingsOf(host.collections);
  let refused: string | null = null;
  if (Date.parse(b.starts_at) > Date.now() + Number(settings.days_ahead ?? 60) * DAY) refused = 'too_far';
  else {
    try {
      await makeBooking(host.collections, host.timezone, b);
    } catch (error) {
      // Anything else is not the client's to read: the run fails and is tried again.
      const code = String((error as { code?: unknown }).code);
      if (!REFUSED.includes(code)) throw error;
      refused = code;
    }
  }
  await host.collections.insert('appointment_requests', { client_name: b.client_name, client_email: b.client_email, starts_at: b.starts_at, refused });
};

/** Each e-mail is claimed before it goes, so nobody is written to twice; one that did not go says so. */
async function send(host: JobHost, collection: string, id: string, field: string, to: unknown, mail: { subject: string; text: string }): Promise<boolean> {
  try {
    await host.collections.update(collection, id, { [field]: 'sending' }, { expect: { [field]: ['due'] } });
  } catch (error) {
    if ((error as { code?: unknown }).code === 'precondition_failed') return false;
    throw error;
  }
  let outcome = 'sent';
  try {
    await host.mail.send({ to: [String(to)], ...mail });
  } catch (error) {
    console.error(`[appointments] an e-mail did not go: ${(error as Error).message}`);
    outcome = 'failed';
  }
  await host.collections.update(collection, id, { [field]: outcome });
  return outcome === 'sent';
}

/** Every minute: the answers to what the website asked for, and a word to the firm about each new booking. */
const answer: ExtensionJob = async (_input, host) => {
  const { records } = await host.collections.list('appointment_requests', { filter: { answer: 'due' }, sort: 'created_at', order: 'asc', limit: MAILS, count: 'none' });
  const settings = await settingsOf(host.collections);
  // A public route is not told the firm's time zone, and `/free` needs it.
  if (settings.id && settings.zone !== host.timezone) await host.collections.update('appointment_settings', String(settings.id), { zone: host.timezone });
  for (const r of records as Row[]) {
    const mail = message(settings, r.refused ? 'refused' : 'booked', host.timezone, r);
    await send(host, 'appointment_requests', String(r.id), 'answer', r.client_email, mail);
    if (settings.notify_email && !r.refused) {
      await host.mail
        .send({ to: [String(settings.notify_email)], ...message(settings, 'online', host.timezone, r) })
        .catch((error) => console.error(`[appointments] the firm was not told of a booking: ${(error as Error).message}`));
    }
  }
};

/** Tells who comes soon. A booking made later than its reminder would have gone needs none. */
const remind: ExtensionJob = async (_input, host) => {
  const settings = await settingsOf(host.collections);
  const ahead = Number(settings.remind_hours ?? 24) * 3_600_000;
  if (!ahead) return;
  const now = Date.now();
  const { records } = await host.collections.list('appointments', {
    filter: {
      status: 'booked',
      reminder: 'due',
      client_email: { not_null: true },
      starts_at: { gt: new Date(now).toISOString(), lte: new Date(now + ahead).toISOString() },
    },
    sort: 'starts_at',
    order: 'asc',
    limit: 500,
    count: 'none',
  });
  const due = (records as Row[]).filter((a) => Date.parse(String(a.created_at)) < Date.parse(String(a.starts_at)) - ahead);
  for (const a of due.slice(0, MAILS)) {
    await send(host, 'appointments', String(a.id), 'reminder', a.client_email, message(settings, 'reminder', host.timezone, a));
  }
};

export default { bookOnline, answer, remind };
