// Sameday, Cargus and FAN Courier: how each one's API is asked for lockers, an
// AWB, its label and where the parcel is. `parcels.ts` runs these in jobs.
// Money is in lei, weights in kilograms.
//
// Adapted from uhlaka-extensions `courier/courier.ts`, `sameday/index.ts`,
// `cargus/index.ts` and `fancourier/index.ts` (MIT, see NOTICE.md).
import type { JobHost } from '@zveltio/sdk/extension';
import { Refused, ask, askPdf, isPdf } from './ask.js';
import { form } from './payments.js';

type Row = Record<string, unknown>;

export const PARCELS = 'ec_parcels';
export const LOCKERS = 'ec_lockers';
export const QUOTES = 'ec_delivery_quotes';
export const COURIER_SETTINGS = 'ec_courier_settings';

export type CourierName = 'sameday' | 'cargus' | 'fancourier';

/** Where a parcel is: not taken yet, on its way, delivered, or sent back. */
export type Where = 'waiting' | 'moving' | 'delivered' | 'returned';

export interface Locker {
  id: string;
  name: string;
  town: string;
  address: string;
}

export interface Parcel {
  /** Written on the AWB, and on no other: what `find` looks for. */
  reference: string;
  order_number: string;
  weight: number;
  /** Cash to collect; 0 for none. */
  cod: number;
  /** The locker it goes to, by the courier's id; '' for the buyer's door. */
  locker: string;
  content: string;
  to: { name: string; phone: string; email: string; street: string; town: string; county: string; postcode: string };
}

/** What a delivery is priced by. */
export interface Trip {
  weight: number;
  cod: number;
  /** The locker it goes to, by the courier's id; '' for the buyer's door. */
  locker: string;
  town: string;
  county: string;
  postcode: string;
}

/** One courier, signed in with the shop's account. Each call may throw: what the courier said is in the error. */
export interface Courier {
  /** The lockers of a town. */
  lockers(town: string, county: string): Promise<Locker[]>;
  /**
   * The AWB the courier already has with this reference, or '' for none; a
   * cancelled one is none. Throws when the courier cannot say, so that a
   * second AWB is never made on a guess. `days` are the days to look in, for a
   * courier that lists its AWBs by day: Romania's, `YYYY-MM-DD`, newest first.
   */
  find(reference: string, days: string[]): Promise<string>;
  /** Makes the AWB: its number. */
  create(parcel: Parcel): Promise<string>;
  /** The AWB's label, a PDF. */
  label(awb: string): Promise<Uint8Array>;
  where(awb: string): Promise<Where>;
  /** What a delivery costs the shop, in lei without VAT. */
  price(trip: Trip): Promise<number>;
  /** Whether its `delivered` is the courier's own code or flag, enough to say that the cash was taken; words are not. */
  sure: boolean;
}

const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const dataOf = (v: unknown) => (v as { data?: unknown } | null)?.data;
const brief = (v: unknown) => JSON.stringify(v ?? null).slice(0, 300);

/**
 * A town's name without diacritics, case or spaces, so that `Bucureşti` and
 * `bucuresti` are one; Bucharest's sectors are Bucharest.
 */
export function townKey(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return /^(bucuresti)?(sector(ul)?[1-6])?$/.test(plain) && plain ? 'bucuresti' : plain;
}

/** Words that say a parcel is on its way back, or was refused; the cash or the papers sent back are not the parcel. */
const goesBack = (words: string) => /retur|\bse intoarce|refuz|refused/.test(words.replace(/\b(fara|retur\w*( de)?) (retur|ramburs|document)\w*/g, ''));

/**
 * Words that say a parcel was handed to the buyer, and nothing else: "nu a fost
 * livrat", "va fi livrat" or "livrat in easybox" are not that.
 */
export const handedOver = (words: string) =>
  /^(coletul |colet |expeditia |comanda )?((a fost|este) )?(livrat|livrata|confirmat)( cu succes| destinatarului| la destinatar| catre destinatar)?( \(?confirmat\)?)?[ .!]*$/.test(words);

/** A courier's words, without diacritics or case. */
const plain = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** How many AWBs are asked for at once, and the most pages read before giving up. */
const PAGE = 100;
const PAGES_MAX = 30;

/**
 * Reads a courier's list page by page until one row is the AWB looked for. It
 * ends at an empty page, or one that only repeats what was read: a courier may
 * give fewer in a page than it was asked for, so a short page is not the last.
 */
export async function findInPages(who: string, page: (n: number) => Promise<Row[]>, key: (row: Row) => string, match: (row: Row) => boolean): Promise<string> {
  const seen = new Set<string>();
  for (let n = 1; n <= PAGES_MAX; n++) {
    const list = await page(n);
    const found = list.find((r) => key(r) && match(r));
    if (found) return key(found);
    const before = seen.size;
    for (const r of list) seen.add(key(r));
    if (seen.size === before) return '';
  }
  throw new Error(`${who} lists too many AWBs to look through.`);
}

/** Asked once for a run, and again only after it failed. */
function once<T>(get: () => Promise<T>): () => Promise<T> {
  let given: Promise<T> | undefined;
  return () => {
    given ??= get().catch((err) => {
      given = undefined;
      throw err;
    });
    return given;
  };
}

/** A price as a courier gives it; none, or nothing, is no answer. */
function priceIn(who: string, value: unknown, answer: unknown): number {
  const price = Math.round(Number(value) * 100) / 100;
  if (!(price > 0)) throw new Error(`${who} gave no price: ${brief(answer)}`);
  return price;
}

// ── Sameday ──────────────────────────────────────────────────────────────────

/** The account's default pick-up point and its contact person: where the courier comes for parcels. */
export function samedayPickup(answer: unknown): { point: string; person: string } {
  const points = rows(dataOf(answer));
  const point = points.find((p) => p.defaultPickupPoint === true) ?? points[0];
  if (!point?.id) throw new Error('Sameday has no pick-up point for this account.');
  const people = rows(point.contactPersons);
  const person = people.find((p) => p.defaultContactPerson === true) ?? people[0];
  return { point: String(point.id), person: String(person?.id ?? '') };
}

/** The account's services for the door (24H) and for an easybox (Locker NextDay). */
export function samedayServices(answer: unknown): { home: string; locker: string } {
  const list = rows(dataOf(answer));
  const find = (code: string, name: RegExp) => list.find((x) => String(x.serviceCode ?? '').toUpperCase() === code) ?? list.find((x) => name.test(String(x.name ?? '')));
  const home = find('24', /^24\s*h/i);
  if (!home?.id) throw new Error('Sameday has no 24H service on this account.');
  return { home: String(home.id), locker: String(find('LN', /locker/i)?.id ?? '') };
}

/** Delivered is Sameday's own flag, never its words; a return is asked first, because what came back was handed over too. */
export function samedayWhere(answer: unknown): Where {
  const a = (answer ?? {}) as { expeditionSummary?: Row; expeditionHistory?: unknown };
  const history = rows(a.expeditionHistory);
  const words = history.map((h) => `${plain(h.statusLabel)} ${plain(h.status)}`);
  if (history.some((h) => goesBack(plain(h.statusLabel)) || goesBack(plain(h.status)))) return 'returned';
  if (a.expeditionSummary?.delivered === true) return 'delivered';
  // Anything past the AWB being issued.
  return words.some((w) => !/emis|creat|asteptare/.test(w)) ? 'moving' : 'waiting';
}

function sameday(host: JobHost, s: Row): Courier {
  const base = s.sameday_demo === true || s.sameday_demo === 'true' ? 'https://sameday-api.demo.zitec.com' : 'https://api.sameday.ro';
  const token = once(async () => {
    const answer = (await ask(host, 'Sameday', `${base}/api/authenticate`, {
      method: 'POST',
      headers: { 'x-auth-username': String(s.sameday_username), 'x-auth-password': String(s.sameday_password), 'content-type': 'application/x-www-form-urlencoded' },
      body: 'remember_me=1',
    })) as Row | null;
    if (!answer?.token) throw new Error('Sameday did not let the store in: check the user and password.');
    return String(answer.token);
  });
  const get = async (path: string) => ask(host, 'Sameday', `${base}${path}`, { headers: { 'x-auth-token': await token(), accept: 'application/json' } });
  const status = async (awb: string) => get(`/api/client/awb/${encodeURIComponent(awb)}/status`);
  const post = async (path: string, values: Record<string, unknown>) =>
    (await ask(host, 'Sameday', `${base}${path}`, {
      method: 'POST',
      headers: { 'x-auth-token': await token(), accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: form(values).join('&'),
    })) as Row | null;
  /** What an AWB and its price are both asked with. */
  const parcelOf = async (p: { weight: number; cod: number; locker: string }) => {
    const { point, person } = samedayPickup(await get('/api/client/pickup-points'));
    const service = samedayServices(await get('/api/client/services'));
    if (p.locker && !service.locker) throw new Error('Sameday has no locker service on this account.');
    const weight = Math.max(0.1, Math.ceil(p.weight * 10) / 10);
    return {
      pickupPoint: point,
      contactPerson: person || null,
      packageType: 0,
      packageNumber: 1,
      packageWeight: weight,
      service: p.locker ? service.locker : service.home,
      awbPayment: 1,
      cashOnDelivery: p.cod,
      insuredValue: 0,
      thirdPartyPickup: 0,
      lockerLastMile: p.locker || null,
      parcels: { 0: { weight } },
    };
  };
  return {
    async lockers() {
      return rows(dataOf(await get('/api/client/lockers'))).map((l) => ({ id: String(l.lockerId ?? l.id ?? ''), name: String(l.name ?? ''), town: String(l.city ?? ''), address: String(l.address ?? '') }));
    },
    /** Sameday finds an AWB by the reference it was made with, and answers 404 for none. */
    async find(reference) {
      let awb = '';
      try {
        awb = String(((await get(`/api/client/awb/${encodeURIComponent(reference)}`)) as Row | null)?.awbNumber ?? '');
      } catch (err) {
        if (err instanceof Refused && err.status === 404) return '';
        throw err;
      }
      if (!awb) throw new Error('Sameday did not say which AWB it has.');
      return ((await status(awb)) as { expeditionSummary?: Row } | null)?.expeditionSummary?.canceled === true ? '' : awb;
    },
    async create(p) {
      const answer = await post('/api/awb', {
        ...(await parcelOf(p)),
        awbRecipient: {
          name: p.to.name,
          phoneNumber: p.to.phone,
          email: p.to.email,
          personType: 0,
          cityString: p.to.town,
          countyString: p.to.county,
          address: p.to.street,
          postalCode: p.to.postcode || null,
        },
        clientInternalReference: p.reference,
        observation: p.content,
      });
      if (!answer?.awbNumber) throw new Error(`Sameday did not make the AWB: ${brief(answer)}`);
      return String(answer.awbNumber);
    },
    label: async (awb) => askPdf(host, 'Sameday', `${base}/api/awb/download/${encodeURIComponent(awb)}`, { headers: { 'x-auth-token': await token() } }),
    where: async (awb) => samedayWhere(await status(awb)),
    async price(t) {
      // Asked before the buyer has said who they are: Sameday prices by the place, and wants a name all the same.
      const answer = await post('/api/awb/estimate-cost', {
        ...(await parcelOf(t)),
        awbRecipient: { name: 'Client', phoneNumber: '0700000000', personType: 0, cityString: t.town, countyString: t.county, address: '-', postalCode: t.postcode || null },
      });
      return priceIn('Sameday', answer?.amount, answer);
    },
    sure: true,
  };
}

// ── Cargus ───────────────────────────────────────────────────────────────────

const CARGUS = 'https://urgentcargus.azure-api.net/api';
/** Cargus's services: Standard to the door, Ship & Go to a locker. */
const STANDARD = 34;
const SHIP_AND_GO = 38;

/** Cargus sends words alone: only the plain ones for a parcel handed over count, and they never say that the cash was taken. */
export function cargusWhere(answer: unknown): Where {
  const first = rows(answer)[0];
  const events = rows(first?.Event);
  const words = [...events.map((e) => String(e.Description ?? '')), String(first?.Status ?? '')].map(plain);
  if (words.some(goesBack)) return 'returned';
  if (words.some(handedOver)) return 'delivered';
  return events.length ? 'moving' : 'waiting';
}

function cargus(host: JobHost, s: Row): Courier {
  const key = { 'ocp-apim-subscription-key': String(s.cargus_api_key), 'content-type': 'application/json', accept: 'application/json' };
  const token = once(async () => {
    const answer = await ask(host, 'Cargus', `${CARGUS}/LoginUser`, { method: 'POST', headers: key, body: JSON.stringify({ UserName: s.cargus_username, Password: s.cargus_password }) });
    if (typeof answer !== 'string' || !answer) throw new Error('Cargus did not let the store in: check the user and password.');
    return answer;
  });
  const call = async (path: string, body?: unknown) =>
    ask(host, 'Cargus', `${CARGUS}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...key, authorization: `Bearer ${await token()}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const own = Number(String(s.cargus_location ?? '').trim());
  /** The pick-up point the parcels leave from: the one in the settings, or the account's first. */
  const pickup = async () => {
    const found = rows(await call('/PickupLocations')).find((l) => Number(l.LocationId) > 0 && (!(own > 0) || Number(l.LocationId) === own));
    if (!found) throw new Error('Cargus has no pick-up point for this account.');
    return found;
  };
  const location = async () => (own > 0 ? own : Number((await pickup()).LocationId));
  return {
    async lockers() {
      return rows(await call('/PudoPoints')).map((p) => ({
        id: String(p.Id ?? ''),
        name: String(p.Name ?? ''),
        town: String(p.City ?? ''),
        address: String(p.Address ?? '') || [p.StreetName, p.StreetNo].filter(Boolean).join(' '),
      }));
    },
    /** Cargus lists the AWBs of a period, each with the reference it was made with. */
    async find(reference, days) {
      const us = (day: string) => `${day.slice(5)}-${day.slice(0, 4)}`;
      // To tomorrow: the documentation does not say that the last day is whole.
      const last = new Date(Date.parse(days[0]!) + 86_400_000).toISOString().slice(0, 10);
      const page = async (n: number) => {
        const answer = (await call(`/Awbs/GetByDate?${new URLSearchParams({ FromDate: us(days.at(-1)!), ToDate: us(last), pageNumber: String(n), itemsPerPage: String(PAGE) })}`)) || [];
        if (!Array.isArray(answer)) throw new Error(`Cargus did not list its AWBs: ${brief(answer)}`);
        return answer as Row[];
      };
      const gone = /anulat|[sșş]ters|cancel|delet/i;
      return findInPages('Cargus', page, (a) => String(a.BarCode ?? ''), (a) => a.CustomString === reference && !gone.test(String(a.Status ?? '')));
    },
    async create(p) {
      const weight = Math.max(1, Math.ceil(p.weight));
      const answer = await call('/Awbs', {
        Sender: { LocationId: await location() },
        Recipient: {
          Name: p.to.name,
          ContactPerson: p.to.name,
          CountyName: p.to.county,
          LocalityName: p.to.town,
          AddressText: p.to.street,
          PostalCode: p.to.postcode,
          PhoneNumber: p.to.phone,
          Email: p.to.email,
        },
        Parcels: 1,
        Envelopes: 0,
        TotalWeight: weight,
        ServiceId: p.locker ? SHIP_AND_GO : STANDARD,
        ...(p.locker ? { DeliveryPudoPoint: Number(p.locker) || p.locker } : {}),
        DeclaredValue: 0,
        CashRepayment: p.cod,
        BankRepayment: 0,
        OtherRepayment: '',
        OpenPackage: false,
        ShipmentPayer: 1,
        Observations: p.order_number,
        PackageContent: p.content,
        CustomString: p.reference,
        ParcelCodes: [{ Code: '0', Type: 1, Weight: weight, Length: 10, Width: 10, Height: 10 }],
      });
      // Cargus answers the AWB's number alone.
      const awb = typeof answer === 'number' || typeof answer === 'string' ? String(answer) : '';
      if (!/^\d{6,}$/.test(awb)) throw new Error(`Cargus did not make the AWB: ${brief(answer)}`);
      return awb;
    },
    /** The PDF in base64, as a JSON string. */
    async label(awb) {
      const answer = await call(`/AwbDocuments?${new URLSearchParams({ barCodes: JSON.stringify([awb]), type: 'PDF', format: '1' })}`);
      const bytes = typeof answer === 'string' && /^[\w+/=\s]+$/.test(answer) ? Uint8Array.from(atob(answer), (c) => c.charCodeAt(0)) : new Uint8Array();
      if (!isPdf(bytes)) throw new Error('Cargus did not give the label.');
      return bytes;
    },
    async price(t) {
      const from = await pickup();
      const answer = (await call('/ShippingCalculation', {
        FromLocalityId: Number(from.LocalityId) || 0,
        FromCountyName: String(from.CountyName ?? ''),
        FromLocalityName: String(from.LocalityName ?? ''),
        ToLocalityId: 0,
        ToCountyName: t.county,
        ToLocalityName: t.town,
        Parcels: 1,
        Envelopes: 0,
        TotalWeight: Math.max(1, Math.ceil(t.weight)),
        ServiceId: t.locker ? SHIP_AND_GO : STANDARD,
        DeclaredValue: 0,
        CashRepayment: t.cod,
        BankRepayment: 0,
        OtherRepayment: '',
        OpenPackage: false,
        ShipmentPayer: 1,
      })) as Row | null;
      return priceIn('Cargus', answer?.Subtotal, answer);
    },
    where: async (awb) => cargusWhere(await call(`/AwbTrace?${new URLSearchParams({ barCode: JSON.stringify([awb]) })}`)),
    sure: false,
  };
}

// ── FAN Courier ──────────────────────────────────────────────────────────────

const FAN = 'https://api.fancourier.ro';

/**
 * FAN Courier's events (its API's documentation, 13.08.2025): S6 the parcel was
 * refused, S7 its transport, S15 the cash to pay; S16, S33 and S43 are returns.
 * S35 is a parcel sent out again: what came before it no longer counts.
 */
const FAN_BACK = new Set(['S6', 'S7', 'S15', 'S16', 'S33', 'S43']);

/** From its events, oldest first: sent back, delivered (S2, by its code alone), taken (any other), or waiting. */
export function fanWhere(answer: unknown): Where {
  const all = rows(rows(dataOf(answer))[0]?.events);
  const code = (e: Row) => String(e.id ?? '').toUpperCase();
  const events = all.slice(all.findLastIndex((e) => code(e) === 'S35') + 1);
  const ids = events.map(code);
  if (ids.some((i) => FAN_BACK.has(i)) || events.some((e) => /retur/.test(plain(e.name)))) return 'returned';
  if (ids.includes('S2')) return 'delivered';
  return all.length ? 'moving' : 'waiting';
}

function fancourier(host: JobHost, s: Row): Courier {
  const clientId = String(s.fancourier_client_id);
  const token = once(async () => {
    const query = new URLSearchParams({ username: String(s.fancourier_username), password: String(s.fancourier_password) });
    const given = (dataOf(await ask(host, 'FAN Courier', `${FAN}/login?${query}`, { method: 'POST' })) as Row | undefined)?.token;
    if (!given) throw new Error('FAN Courier did not let the store in: check the user and password.');
    return String(given);
  });
  const headers = async () => ({ authorization: `Bearer ${await token()}`, accept: 'application/json' });
  const get = async (path: string, query: Record<string, string>) => ask(host, 'FAN Courier', `${FAN}${path}?${new URLSearchParams(query)}`, { headers: await headers() });
  return {
    async lockers(town, county) {
      const answer = await get('/reports/pickup-points', { type: 'fanbox', 'filters[county]': county, 'filters[locality]': town });
      return rows(dataOf(answer)).map((p) => {
        const a = (p.address ?? {}) as Row;
        return { id: String(p.id ?? ''), name: String(p.name ?? ''), town: String(a.locality ?? ''), address: [a.street, a.streetNo].filter(Boolean).join(' ') };
      });
    },
    /** FAN Courier lists the AWBs of a day, each with the cost centre it was made with; a deleted one leaves the list. */
    async find(reference, days) {
      const info = (a: Row) => (a.info ?? {}) as Row;
      for (const date of days) {
        const page = async (n: number) => {
          const answer = await get('/reports/awb', { clientId, date, perPage: String(PAGE), page: String(n) });
          const list = dataOf(answer);
          if (!Array.isArray(list)) throw new Error(`FAN Courier did not list its AWBs: ${brief(answer)}`);
          return list as Row[];
        };
        const awb = await findInPages('FAN Courier', page, (a) => String(info(a).awbNumber ?? ''), (a) => info(a).costCenter === reference);
        if (awb) return awb;
      }
      return '';
    },
    async create(p) {
      const shipment = {
        info: {
          service: p.locker ? 'FANbox' : p.cod ? 'Cont Colector' : 'Standard',
          packages: { parcel: 1, envelope: 0 },
          weight: Math.max(1, Math.ceil(p.weight)),
          payment: 'sender',
          ...(p.cod ? { cod: p.cod, declaredValue: p.cod } : {}),
          content: p.content,
          observation: p.order_number,
          costCenter: p.reference,
        },
        recipient: {
          name: p.to.name,
          contactPerson: p.to.name,
          phone: p.to.phone,
          email: p.to.email,
          address: { county: p.to.county, locality: p.to.town, street: p.to.street, streetNo: '', zipCode: p.to.postcode },
          ...(p.locker ? { pickupLocation: p.locker } : {}),
        },
      };
      const answer = (await ask(host, 'FAN Courier', `${FAN}/intern-awb`, {
        method: 'POST',
        headers: { ...(await headers()), 'content-type': 'application/json' },
        body: JSON.stringify({ clientId, shipments: [shipment] }),
      })) as Row | null;
      const made = rows(answer?.response)[0];
      if (!made?.awbNumber) {
        const words = `FAN Courier did not make the AWB: ${brief(made?.errors ?? answer)}`;
        // Its own errors say that none was made; an answer without them does not.
        throw made?.errors ? new Refused(words, 200) : new Error(words);
      }
      return String(made.awbNumber);
    },
    label: async (awb) => askPdf(host, 'FAN Courier', `${FAN}/awb/label?${new URLSearchParams({ clientId, 'awbs[]': awb, pdf: '1' })}`, { headers: await headers() }),
    async price(t) {
      const answer = await get('/reports/awb/internal-tariff', {
        clientId,
        'info[service]': t.locker ? 'FANbox' : t.cod ? 'Cont Colector' : 'Standard',
        'info[payment]': 'sender',
        'info[weight]': String(Math.max(1, Math.ceil(t.weight))),
        'info[packages][parcel]': '1',
        'info[packages][envelope]': '0',
        'info[dimensions][length]': '10',
        'info[dimensions][width]': '10',
        'info[dimensions][height]': '10',
        ...(t.cod ? { 'info[declaredValue]': String(t.cod) } : {}),
        'recipient[county]': t.county,
        'recipient[locality]': t.town,
      });
      return priceIn('FAN Courier', (dataOf(answer) as Row | undefined)?.costNoVAT, answer);
    },
    where: async (awb) => fanWhere(await get('/reports/awb/tracking', { clientId, 'awb[]': awb })),
    sure: true,
  };
}

const MAKERS: Record<CourierName, { needs: string[]; of: (host: JobHost, s: Row) => Courier }> = {
  sameday: { needs: ['sameday_username', 'sameday_password'], of: sameday },
  cargus: { needs: ['cargus_api_key', 'cargus_username', 'cargus_password'], of: cargus },
  fancourier: { needs: ['fancourier_username', 'fancourier_password', 'fancourier_client_id'], of: fancourier },
};

export const TITLES: Record<CourierName, string> = { sameday: 'Sameday', cargus: 'Cargus', fancourier: 'FAN Courier' };

/** The courier, signed in with the account in the settings. */
export function courierOf(host: JobHost, s: Row, name: CourierName): Courier {
  if (MAKERS[name].needs.some((k) => !s[k])) throw new Error(`The ${TITLES[name]} account is not filled in: do it in Courier settings.`);
  return MAKERS[name].of(host, s);
}
