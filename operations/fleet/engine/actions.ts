import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';

// What the fleet does beyond plain edits. Vehicles and papers are entered
// through the data API; a visit to the workshop also moves the odometer, and a
// renewed paper leaves the old one in the history, so those two are actions.

type Row = Record<string, unknown>;

/** A visit to the workshop, and what the odometer read at it. */
export const recordService: ExtensionAction = async (input, host) => {
  const { vehicle_id, km, total, notes, visited_on } = input as { vehicle_id: string; km: number; total?: number | null; notes?: string | null; visited_on?: string | null };
  const vehicle = await host.collections.read('fleet_vehicles', vehicle_id);
  if (!vehicle) throw new ActionRefusal(404, 'vehicle_not_found', 'No such vehicle.');
  const today = todayIn(host.timezone);
  const on = visited_on || today;
  if (on > today) throw new ActionRefusal(422, 'in_the_future', 'A visit is recorded on its day or after it.');

  // An older visit may be entered late, so it is held against its neighbours, and one of today against the odometer too.
  const next = async (when: 'lte' | 'gt', order: 'asc' | 'desc') => {
    const { records } = await host.collections.list('fleet_services', { filter: { vehicle_id, visited_on: { [when]: on } }, sort: 'km', order, limit: 1, count: 'none' });
    return (records as Row[])[0];
  };
  const read = Number(vehicle.last_km ?? 0);
  const least = Math.max(Number((await next('lte', 'desc'))?.km ?? 0), on === today ? read : 0);
  if (km < least) throw new ActionRefusal(422, 'km_too_low', `The odometer already read ${least} km.`);
  const later = await next('gt', 'asc');
  if (later && km > Number(later.km)) throw new ActionRefusal(422, 'km_too_high', `The odometer read ${later.km} km at a later visit.`);

  const visit = await host.collections.insert('fleet_services', { vehicle_id, visited_on: on, km, total: total ?? null, notes: notes || null });
  if (km > read) await host.collections.update('fleet_vehicles', vehicle_id, { last_km: km });
  return { id: visit.id };
};

/** The old paper stays in the history; a new one takes its place. */
export const renewPaper: ExtensionAction = async (input, host) => {
  const { id, valid_until, number, cost } = input as { id: string; valid_until: string; number?: string | null; cost?: number | null };
  const paper = await host.collections.read('fleet_papers', id);
  if (!paper) throw new ActionRefusal(404, 'paper_not_found', 'No such paper.');
  if (valid_until <= String(paper.valid_until).slice(0, 10)) {
    throw new ActionRefusal(422, 'not_later', 'The new paper must be valid longer than the old one.');
  }
  await host.collections.update('fleet_papers', id, { state: 'replaced' }, { expect: { state: ['valid', 'expiring', 'expired'] } });
  const made = await host.collections.insert('fleet_papers', { vehicle_id: paper.vehicle_id, kind: paper.kind, valid_until, number: number || null, cost: cost ?? null });
  return { id: made.id };
};
