// The jobs that ask the couriers (ADR 0022): make a parcel's AWB, fetch its
// label, follow it until it is delivered, and list a town's lockers. Each write
// is its own transaction.
import type { ExtensionJob, JobHost } from '@zveltio/sdk/extension';
import { Refused, said } from './ask.js';
import { COURIER_SETTINGS, type Courier, type CourierName, LOCKERS, PARCELS, QUOTES, TITLES, type Where, courierOf, townKey } from './couriers.js';

type Row = Record<string, unknown>;

const ORDERS = 'ec_orders';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How far back an AWB whose answer was lost is looked for. */
const FIND_DAYS = 7;
/** How often a parcel is asked about, and for how long. */
const LOOK_MS = 3 * HOUR;
const LOOK_FOR_MS = 30 * DAY;
/** A run may ask at most 50 times, signing in included. */
const PER_RUN = 40;
const PAGE = 500;

const text = (v: unknown) => String(v ?? '').trim();
const yes = (v: unknown) => v === true || v === 'true';
const inTime = (ms: number) => new Date(Date.now() + ms).toISOString();

async function settingsOf(host: JobHost): Promise<Row> {
  const { records } = await host.collections.list(COURIER_SETTINGS, { limit: 1, count: 'none' });
  return (records as Row[])[0] ?? {};
}

/** The days an AWB may have been made in: from `since` to today, Romania's, at most FIND_DAYS back; newest first. */
export function daysOf(since: string, now = Date.now()): string[] {
  const day = (at: number) => new Date(at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Bucharest' });
  const first = day(Number.isFinite(Date.parse(since)) ? Date.parse(since) : 0);
  const today = Date.parse(day(now));
  return Array.from({ length: FIND_DAYS + 1 }, (_, i) => new Date(today - i * DAY).toISOString().slice(0, 10)).filter((d, i) => i === 0 || d >= first);
}

/** Whether the courier said that it did not make the AWB. No answer in time, or one that makes no sense, does not say it. */
const notMade = (err: unknown) => err instanceof Refused && err.status < 500 && err.status !== 408;

const attempted = (parcel: Row) => ({ expect: { state: ['making'], tries: [Number(parcel.tries)] } });

/**
 * Make the AWB of the parcel `sendParcel` recorded. The courier is asked first
 * whether it has one with this parcel's reference, made at a try whose answer
 * was lost: that one is taken over. When the courier cannot say, none is made.
 * `tries` is the press this run is for: a later press has its own.
 */
const makeAwb: ExtensionJob = async (input, host) => {
  const { parcel_id, tries } = input as { parcel_id: string; tries: number };
  const parcel = await host.collections.read(PARCELS, parcel_id);
  if (parcel?.state !== 'making' || Number(parcel.tries) !== tries) return;
  let courier: Courier;
  let awb = '';
  // Whether an AWB may stand at the courier that the store does not know of; true from an earlier try until the courier says there is none.
  let unsure = yes(parcel.unsure);
  try {
    const order = await host.collections.read(ORDERS, String(parcel.order_id));
    if (!order) throw new Error('The order is gone.');
    const locker = parcel.locker_id ? await host.collections.read(LOCKERS, String(parcel.locker_id)) : null;
    if (parcel.locker_id && !locker) throw new Error('The locker is gone from the list: choose another.');
    courier = courierOf(host, await settingsOf(host), parcel.courier as CourierName);
    const reference = String(parcel.reference);
    const at = (order.shipping_address ?? {}) as Row;
    awb = await courier.find(reference, daysOf(String(parcel.created_at)));
    if (!awb) {
      unsure = false;
      awb = await courier
        .create({
          reference,
          order_number: String(order.order_number),
          weight: Number(parcel.weight),
          cod: Number(parcel.cod ?? 0),
          locker: text(locker?.external_id),
          content: text(parcel.content),
          to: {
            name: text(order.customer_name),
            phone: text(parcel.phone),
            email: text(order.customer_email),
            street: text(at.street),
            town: text(at.city),
            county: text(at.region),
            postcode: text(at.postal_code),
          },
        })
        .catch((err) => {
          unsure = !notMade(err);
          throw err;
        });
    }
  } catch (err) {
    await host.collections.update(PARCELS, parcel_id, { state: 'failed', error: said(err), unsure }, attempted(parcel));
    return;
  }
  await host.collections.update(PARCELS, parcel_id, { state: 'made', awb, error: null, unsure: false, next_look_at: inTime(LOOK_MS) }, attempted(parcel));
  await host.collections.update(ORDERS, String(parcel.order_id), { tracking_number: awb });
  await label(host, courier, { ...parcel, awb });
};

/** Store an AWB's label for the person who asked; a label that does not come leaves the AWB as it is, and says why. */
async function label(host: JobHost, courier: Courier, parcel: Row): Promise<void> {
  if (!host.files) return;
  const { files } = host;
  const got = await (async () => ({ label: (await files.put(await courier.label(String(parcel.awb)))).id, error: null }))().catch((err) =>
    // A caller that handed no place for a file (a shop's site) asks for no label.
    (err as { code?: unknown }).code === 'file_not_granted' ? null : { error: said(err) },
  );
  if (got) await host.collections.update(PARCELS, String(parcel.id), got);
}

const fetchLabel: ExtensionJob = async (input, host) => {
  const parcel = await host.collections.read(PARCELS, (input as { parcel_id: string }).parcel_id);
  if (!parcel?.awb) return;
  try {
    await label(host, courierOf(host, await settingsOf(host), parcel.courier as CourierName), parcel);
  } catch (err) {
    await host.collections.update(PARCELS, String(parcel.id), { error: said(err) });
  }
};

/** What the courier says of a parcel, written on it and on its order. The order goes first: a run cut short says it again. */
async function moved(host: JobHost, parcel: Row, where: Where, sure: boolean): Promise<void> {
  const next = where === 'moving' ? 'sent' : where === 'waiting' ? String(parcel.state) : where;
  let error: string | null = null;
  if (next !== parcel.state) {
    const order = await host.collections.read(ORDERS, String(parcel.order_id));
    const before = ['pending', 'processing', ...(next === 'delivered' ? ['shipped'] : [])];
    const patch: Row = {};
    if (next !== 'returned' && order && before.includes(String(order.status))) patch.status = next === 'delivered' ? 'delivered' : 'shipped';
    // The courier hands over the cash it took at the door; where only words say so, a person looks for the money.
    if (next === 'delivered' && Number(parcel.cod) > 0 && order?.payment_status === 'unpaid') {
      if (sure) patch.payment_status = 'paid';
      else error = `Delivered, says ${TITLES[parcel.courier as CourierName]}. When you have the cash from them, press "The money came" on the order.`;
    }
    if (Object.keys(patch).length) {
      await host.collections.update(ORDERS, String(order!.id), patch, { expect: { status: [String(order!.status)], payment_status: [String(order!.payment_status)] } });
    }
  }
  // FAN Courier may take a refused parcel out again, so it is still asked about that one.
  const back = next === 'returned' && parcel.courier !== 'fancourier';
  const done = next === 'delivered' || back || Date.now() - Date.parse(String(parcel.created_at)) > LOOK_FOR_MS;
  await host.collections.update(PARCELS, String(parcel.id), { state: next, error, next_look_at: done ? null : inTime(LOOK_MS) }, { expect: { state: [String(parcel.state)] } });
}

/** Ask where the parcels under way are: every half hour those whose turn came, or one when someone asks. */
const followParcels: ExtensionJob = async (input, host) => {
  const { parcel_id } = input as { parcel_id?: string };
  const { records } = await host.collections.list(PARCELS, {
    filter: { state: { in: ['made', 'sent', 'returned'] }, ...(parcel_id ? { id: parcel_id } : { next_look_at: { lte: new Date().toISOString() } }) },
    sort: 'next_look_at',
    order: 'asc',
    limit: PER_RUN,
    count: 'none',
  });
  const due = records as Row[];
  if (!due.length) return;
  const s = await settingsOf(host);
  const couriers = new Map<CourierName, Courier>();
  for (const parcel of due) {
    const name = parcel.courier as CourierName;
    try {
      const courier = couriers.get(name) ?? courierOf(host, s, name);
      couriers.set(name, courier);
      await moved(host, parcel, await courier.where(String(parcel.awb)), courier.sure);
    } catch (err) {
      // One that cannot be asked about does not hold back the others, and waits its turn again.
      await host.collections.update(PARCELS, String(parcel.id), { error: said(err), next_look_at: inTime(LOOK_MS) });
    }
  }
};

/** Bring a courier's lockers in a town: new ones added, changed ones corrected, the ones gone switched off. */
const listLockers: ExtensionJob = async (input, host) => {
  const { courier, town, county } = input as { courier: CourierName; town: string; county?: string };
  const key = townKey(town);
  // FAN Courier filters by name, and knows no sectors as towns.
  const asked = key === 'bucuresti' ? ['Bucuresti', 'Bucuresti'] : [town, county ?? ''];
  const found = (await courierOf(host, await settingsOf(host), courier).lockers(asked[0]!, asked[1]!)).filter((l) => l.id && townKey(l.town) === key);
  const had = new Map<string, Row>();
  for (let page = 1; ; page++) {
    const { records } = await host.collections.list(LOCKERS, { filter: { courier, town_key: key }, limit: PAGE, page, sort: 'id', count: 'none' });
    for (const r of records as Row[]) had.set(String(r.external_id), r);
    if ((records as Row[]).length < PAGE) break;
  }
  const seen_at = new Date().toISOString();
  for (const l of found) {
    const row = { name: l.name || l.id, address: l.address, town: l.town, is_active: true, seen_at };
    const old = had.get(l.id);
    had.delete(l.id);
    if (old) await host.collections.update(LOCKERS, String(old.id), row);
    else await host.collections.insert(LOCKERS, { ...row, courier, external_id: l.id, reference: `${courier}:${l.id}`, town_key: key });
  }
  for (const gone of had.values()) if (yes(gone.is_active)) await host.collections.update(LOCKERS, String(gone.id), { is_active: false });
};

/** Ask a courier what the delivery `askDeliveryPrice` recorded costs; and take out the questions of the days before. */
const askPrice: ExtensionJob = async (input, host) => {
  const { quote_id } = input as { quote_id: string };
  const quote = await host.collections.read(QUOTES, quote_id);
  if (quote?.state !== 'asking') return;
  const answer = await (async () => {
    const locker = quote.locker_id ? await host.collections.read(LOCKERS, String(quote.locker_id)) : null;
    // FAN Courier and the others know Bucharest, and no sectors as towns.
    const town = quote.town_key === 'bucuresti' ? 'Bucuresti' : text(quote.town);
    const price = await courierOf(host, await settingsOf(host), quote.courier as CourierName).price({
      weight: Number(quote.weight),
      cod: Number(quote.cod ?? 0),
      locker: text(locker?.external_id),
      town,
      county: town === 'Bucuresti' ? 'Bucuresti' : text(quote.county),
      postcode: text(quote.postal_code),
    });
    return { state: 'ready', price, error: null };
  })().catch((err) => ({ state: 'failed', error: said(err) }));
  await host.collections.update(QUOTES, quote_id, answer, { expect: { state: ['asking'] } });
  const { records } = await host.collections.list(QUOTES, { filter: { expires_at: { lte: inTime(-DAY) } }, limit: 50, count: 'none' });
  for (const old of records as Row[]) await host.collections.delete(QUOTES, String(old.id));
};

export const parcelJobs = { makeAwb, fetchLabel, followParcels, listLockers, askPrice };
