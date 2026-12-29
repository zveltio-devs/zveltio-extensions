import { type ExtensionJob, type JobHost, todayIn } from '@zveltio/sdk/extension';
import { warning } from './words.js';

type Row = Record<string, unknown>;

const PAPERS = 'fleet_papers';
/** Papers one run marks, and tells of: with the vehicles read, under the engine's 1,000 calls. The next run takes the rest. */
const AT_ONCE = 200;

const day = (value: unknown) => String(value).slice(0, 10);
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const find = async (host: JobHost, filter: Row) =>
  (await host.collections.list(PAPERS, { filter, sort: 'valid_until', order: 'asc', limit: AT_ONCE, count: 'none' })).records as Row[];

/**
 * Each morning: every paper says how close its end is, and one e-mail tells of
 * those not told of yet, once when the end is near and once when it has passed.
 * A paper is marked as told after the e-mail went, so a mail server that is
 * down delays the warning and loses nothing.
 */
const checkPapers: ExtensionJob = async (_input, host) => {
  const today = todayIn(host.timezone);
  const settings = ((await host.collections.list('fleet_settings', { limit: 1, count: 'none' })).records as Row[])[0];
  const soon = shift(today, Number(settings?.warn_days ?? 30));

  // A date corrected by hand takes the paper back to where it belongs.
  const marks: [string, Row][] = [
    ['expired', { state: { in: ['valid', 'expiring'] }, valid_until: { lt: today } }],
    ['expiring', { state: { in: ['valid', 'expired'] }, valid_until: { gte: today, lte: soon } }],
    ['valid', { state: { in: ['expiring', 'expired'] }, valid_until: { gt: soon } }],
  ];
  let left = AT_ONCE;
  for (const [state, filter] of marks) {
    for (const paper of (await find(host, filter)).slice(0, left)) {
      left--;
      await host.collections
        .update(PAPERS, String(paper.id), { state, warned_on: null }, { expect: { state: [String(paper.state)] } })
        .catch((err) => {
          // Renewed since it was read.
          if ((err as { code?: unknown }).code !== 'precondition_failed') throw err;
        });
    }
  }

  if (!settings?.notify_email) return;
  const vehicles = new Map<string, Row | null>();
  const told: Row[] = [];
  // The papers of sold vehicles are never told of, so they would stay first in this list and hold back the others.
  // ponytail: 500 sold vehicles at most (one page); a filter on the vehicle's status once `testHost` follows a relation.
  const sold = (await host.collections.list('fleet_vehicles', { filter: { status: 'sold' }, limit: 500, count: 'none' })).records as Row[];
  const untold: Row = { state: { in: ['expiring', 'expired'] }, warned_on: { null: true } };
  if (sold.length) untold.vehicle_id = { not_in: sold.map((v) => v.id) };
  for (const paper of await find(host, untold)) {
    const id = String(paper.vehicle_id);
    if (!vehicles.has(id)) vehicles.set(id, await host.collections.read('fleet_vehicles', id));
    if (vehicles.get(id) && vehicles.get(id)?.status !== 'sold') told.push(paper);
  }
  if (!told.length) return;
  const message = warning(
    settings.language,
    told.map((p) => ({ plate: String(vehicles.get(String(p.vehicle_id))?.plate), kind: String(p.kind), day: day(p.valid_until), expired: p.state === 'expired' })),
  );
  await host.mail.send({ to: [String(settings.notify_email)], ...message });
  for (const paper of told) await host.collections.update(PAPERS, String(paper.id), { warned_on: today });
};

export default { checkPapers };
