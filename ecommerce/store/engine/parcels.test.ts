// Parcels end to end short of the couriers (see `testing/shop.ts`). What stands
// in for Sameday, Cargus and FAN Courier answers as their documentation and
// uhlaka's extensions say; none of it was tried with a real account.
import { describe, expect, it } from 'bun:test';
import { ORDER, type Route, type Row, shop as open } from '../../../testing/shop';
import { cargusWhere, fanWhere, findInPages, samedayWhere, townKey } from './couriers';
import { daysOf } from './parcels';

const ACCOUNTS = {
  sameday_username: 'u',
  sameday_password: 'p',
  cargus_api_key: 'k',
  cargus_username: 'u',
  cargus_password: 'p',
  fancourier_client_id: '7',
  fancourier_username: 'u',
  fancourier_password: 'p',
};
const PDF = new TextEncoder().encode('%PDF-1.4 label');
const none: Route = () => ({ status: 404, body: { message: 'Not found' } });

/** The stand-ins, with every AWB asked for by its reference in `made`. */
function couriers(made: Row[] = [], over: Record<string, Route> = {}): Record<string, Route> {
  return {
    'POST /api/authenticate': () => ({ body: { token: 'T' } }),
    'GET /api/client/pickup-points': () => ({ body: { data: [{ id: 5, defaultPickupPoint: true, contactPersons: [{ id: 9 }] }] } }),
    'GET /api/client/services': () => ({ body: { data: [{ id: 7, serviceCode: '24' }, { id: 15, serviceCode: 'LN' }] } }),
    'POST /api/awb': ({ body }) => {
      made.push(Object.fromEntries(new URLSearchParams(body)));
      return { body: { awbNumber: `1ONB${made.length}` } };
    },
    'GET /api/awb/download/1ONB1': () => ({ body: PDF }),
    'POST /api/LoginUser': () => ({ body: 'T' }),
    'GET /api/PickupLocations': () => ({ body: [{ LocationId: 3 }] }),
    'GET /api/Awbs/GetByDate': () => ({ body: made.map((m, i) => ({ BarCode: `80000${i + 1}`, CustomString: m.CustomString, Status: m.Status })) }),
    'POST /api/Awbs': ({ body }) => {
      made.push(JSON.parse(body));
      return { body: `80000${made.length}` };
    },
    'GET /api/AwbDocuments': () => ({ body: Buffer.from(PDF).toString('base64') }),
    'POST /login': () => ({ body: { data: { token: 'T' } } }),
    'GET /reports/awb': () => ({ body: { data: made.map((m, i) => ({ info: { awbNumber: 7000 + i, costCenter: m.info.costCenter } })) } }),
    'POST /intern-awb': ({ body }) => {
      made.push(JSON.parse(body).shipments[0]);
      return { body: { response: [{ awbNumber: 6999 + made.length }] } };
    },
    'GET /awb/label': () => ({ body: PDF }),
    ...over,
  };
}

/** Sameday, which is asked for one reference by its address. */
const askedFor = (s: { put: unknown }, stands: Record<string, Route>, reference: string, answer: Route) => {
  stands[`GET /api/client/awb/${reference}`] = answer;
  return s;
};
const shop = (stands: Record<string, Route>, settings: Row = ACCOUNTS) => {
  const s = open(stands, { ec_courier_settings: settings });
  s.table('ec_orders').set(s.order.id, { ...s.order_(), shipping_address: { ...ORDER.shipping_address, phone: '0722000000' } });
  const parcel = (id: string) => s.table('ec_parcels').get(id)!;
  return { ...s, parcel };
};
const refusal = (p: Promise<unknown>) => p.then(() => null, (e) => e.code);

describe('an AWB', () => {
  it('is made once at Sameday, and a second press answers the same parcel', async () => {
    const made: Row[] = [];
    const stands = couriers(made);
    const s = shop(stands);
    s.put('ec_products', { id: 'p1', weight: '0.35' });
    s.put('ec_order_items', { order_id: s.order.id, product_id: 'p1', product_name: 'Cameră', quantity: 2 });
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'sameday', cash_on_delivery: true });
    askedFor(s, stands, p.reference, none);
    expect((await s.act('sendParcel', { order_id: s.order.id, courier: 'cargus' })).id).toBe(p.id);
    expect(s.queued).toHaveLength(1);
    await s.drain();
    expect(s.parcel(p.id)).toMatchObject({ state: 'made', awb: '1ONB1', label: 'file-1', error: null });
    expect(s.order_().tracking_number).toBe('1ONB1');
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      pickupPoint: '5',
      contactPerson: '9',
      service: '7',
      packageWeight: '0.7',
      cashOnDelivery: '120.5',
      clientInternalReference: p.reference,
      observation: '2 x Cameră',
      'awbRecipient[phoneNumber]': '0722000000',
      'awbRecipient[cityString]': 'Brașov',
    });
    expect((await s.act('sendParcel', { order_id: s.order.id, courier: 'sameday' })).id).toBe(p.id);
    expect(s.queued).toEqual([]);
    expect(await s.act('openLabel', { id: p.id })).toEqual({ file: 'file-1' });
  }, 30_000);

  it.each(['cargus', 'fancourier'])('whose answer was lost is found again at %s, not made twice', async (courier) => {
    const made: Row[] = [];
    const stands = couriers(made);
    const path = courier === 'cargus' ? 'POST /api/Awbs' : 'POST /intern-awb';
    const make = stands[path]!;
    stands[path] = (req) => {
      make(req);
      return { status: 504, body: { message: 'Gateway timeout' } };
    };
    const s = shop(stands);
    const p = await s.act('sendParcel', { order_id: s.order.id, courier });
    await s.drain();
    expect(s.parcel(p.id)).toMatchObject({ state: 'failed', unsure: true });
    expect(await refusal(s.act('sendParcel', { order_id: s.order.id, courier: 'sameday' }))).toBe('parcel_open');
    expect(s.parcel(p.id).error).toContain('answered 504: Gateway timeout');
    const again = await s.act('sendParcel', { order_id: s.order.id, courier });
    expect(again).toMatchObject({ id: p.id, reference: p.reference, tries: 2 });
    await s.drain();
    expect(made).toHaveLength(1);
    expect(s.parcel(p.id)).toMatchObject({ state: 'made', awb: courier === 'cargus' ? '800001' : '7000', label: 'file-1' });
  }, 30_000);

  it('is not made while the courier cannot say whether it has one', async () => {
    const made: Row[] = [];
    const s = shop(couriers(made, { 'GET /reports/awb': () => ({ status: 500, body: 'down' }) }));
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'fancourier' });
    await s.drain();
    expect(made).toEqual([]);
    expect(s.parcel(p.id)).toMatchObject({ state: 'failed', error: 'FAN Courier answered 500: down' });
  }, 30_000);

  it('the courier refused to make may be asked of another', async () => {
    const s = shop(couriers([], { 'POST /api/Awbs': () => ({ status: 400, body: { message: 'Unknown town' } }) }));
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'cargus' });
    await s.drain();
    expect(s.parcel(p.id)).toMatchObject({ state: 'failed', unsure: false });
    expect((await s.act('sendParcel', { order_id: s.order.id, courier: 'fancourier' })).id).not.toBe(p.id);
  }, 30_000);

  it('is made by the last press only', async () => {
    const made: Row[] = [];
    const s = shop(couriers(made));
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'cargus' });
    s.table('ec_parcels').set(p.id, { ...p, updated_at: new Date(Date.now() - 3_600_000).toISOString() });
    expect(await refusal(s.act('sendParcel', { order_id: s.order.id, courier: 'sameday' }))).toBe('parcel_open');
    await s.act('sendParcel', { order_id: s.order.id, courier: 'cargus' });
    expect(s.queued.map((q) => q.input.tries)).toEqual([1, 2]);
    await s.drain();
    expect(made).toHaveLength(1);
  }, 30_000);

  it('cancelled at the courier may be made again, as another', async () => {
    const made: Row[] = [];
    const s = shop(couriers(made));
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'cargus' });
    await s.drain();
    await s.act('dropParcel', { id: p.id });
    expect(s.order_().tracking_number).toBeNull();
    const q = await s.act('sendParcel', { order_id: s.order.id, courier: 'fancourier' });
    expect(q.id).not.toBe(p.id);
    expect(q.reference).not.toBe(p.reference);
  }, 30_000);

  it('stays when its label does not come, and the label is asked for again', async () => {
    const s = shop(couriers([], { 'GET /awb/label': () => ({ body: 'no label yet' }) }));
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'fancourier' });
    await s.drain();
    expect(s.parcel(p.id)).toMatchObject({ state: 'made', awb: '7000', error: 'FAN Courier did not give the label (200).' });
    expect(await refusal(s.act('openLabel', { id: p.id }))).toBe('no_label');
    await s.act('getLabel', { id: p.id });
    expect(s.queued).toMatchObject([{ job: 'fetchLabel', files: true }]);
  }, 30_000);

  it('says what the account lacks', async () => {
    const s = shop({}, {});
    const p = await s.act('sendParcel', { order_id: s.order.id, courier: 'sameday' });
    await s.drain();
    expect(s.parcel(p.id).error).toBe('The Sameday account is not filled in: do it in Courier settings.');
  }, 30_000);
});

describe('what is not sent', () => {
  it('an order without the address, from abroad, or with cash to collect twice', async () => {
    const s = shop({});
    const send = (row: Row, input: Row = {}) => {
      const o = s.put('ec_orders', { ...s.order_(), id: crypto.randomUUID(), ...row });
      return refusal(s.act('sendParcel', { order_id: o.id, courier: 'sameday', ...input }));
    };
    const at = s.order_().shipping_address;
    expect(await send({ shipping_address: { ...at, phone: '' } })).toBe('address_incomplete');
    expect(await send({ shipping_address: { ...at, phone: '' } }, { phone: '0733' })).toBeNull();
    expect(await send({ shipping_address: { ...at, city: ' ' } })).toBe('address_incomplete');
    expect(await send({ shipping_address: { ...at, country: 'HU' } })).toBe('address_abroad');
    expect(await send({ payment_status: 'paid' }, { cash_on_delivery: true })).toBe('order_paid');
    expect(await send({ currency: 'EUR' }, { cash_on_delivery: true })).toBe('cash_currency');
    expect(await send({ status: 'cancelled' })).toBe('order_status');
    expect(await send({}, { courier: undefined })).toBe('courier_needed');
  });
});

describe('lockers', () => {
  const answer = (list: Row[]): Route => () => ({ body: { data: list } });
  const BOX = { lockerId: 1, name: 'easybox Gara', city: 'Bucuresti', address: 'Calea Griviței 1' };

  it("bring a town's, whatever its spelling, and switch off the ones gone", async () => {
    const stands = couriers([], { 'GET /api/client/lockers': answer([BOX, { ...BOX, lockerId: 2 }, { ...BOX, lockerId: 3, city: 'Cluj-Napoca' }]) });
    const s = shop(stands);
    expect(await s.act('findLockers', { courier: 'sameday', town: 'Sector 3' })).toMatchObject({ town_key: 'bucuresti', ready: false });
    await s.drain();
    const list = () => [...s.table('ec_lockers').values()].map((l) => [l.external_id, l.is_active]);
    expect(list()).toEqual([['1', true], ['2', true]]);
    expect(await s.act('findLockers', { courier: 'sameday', town: 'Bucureşti' })).toMatchObject({ ready: true });
    expect(s.queued).toEqual([]);
    stands['GET /api/client/lockers'] = answer([BOX]);
    await s.run('listLockers', { courier: 'sameday', town: 'București' });
    expect(list()).toEqual([['1', true], ['2', false]]);
  }, 30_000);

  it('are where the parcel goes, with the courier they belong to', async () => {
    const made: Row[] = [];
    const s = shop(couriers(made));
    const locker = s.put('ec_lockers', { courier: 'cargus', external_id: '44', name: 'Ship & Go 44' });
    s.table('ec_orders').set(s.order.id, { ...s.order_(), locker_id: locker.id });
    expect(await refusal(s.act('sendParcel', { order_id: s.order.id, courier: 'sameday' }))).toBe('locker_of_another');
    await s.act('sendParcel', { order_id: s.order.id });
    await s.drain();
    expect(made[0]).toMatchObject({ ServiceId: 38, DeliveryPudoPoint: 44 });
  }, 30_000);
});

describe('a parcel under way', () => {
  const underWay = (order: Row, parcel: Row, events: Row[]) => {
    const stands = couriers([], { 'GET /reports/awb/tracking': () => ({ body: { data: [{ events }] } }) });
    const s = { ...shop(stands), stands };
    s.table('ec_orders').set(s.order.id, { ...s.order_(), ...order });
    const p = s.put('ec_parcels', { order_id: s.order.id, courier: 'fancourier', awb: '7000', state: 'made', cod: 0, next_look_at: new Date(Date.now() - 1).toISOString(), ...parcel });
    return { ...s, p };
  };

  it('taken by the courier, its order is shipped; delivered, the cash collected pays it', async () => {
    const s = underWay({}, { cod: '120.50' }, [{ id: 'H1', name: 'Preluat' }]);
    await s.run('followParcels');
    expect(s.parcel(s.p.id).state).toBe('sent');
    expect(s.order_()).toMatchObject({ status: 'shipped', payment_status: 'unpaid' });
    await s.run('followParcels');
    expect(s.seen).toHaveLength(2);
    const d = underWay({ status: 'shipped' }, { state: 'sent', cod: '120.50' }, [{ id: 'S2', name: 'Livrat' }]);
    await d.act('checkParcel', { id: d.p.id });
    await d.drain();
    expect(d.parcel(d.p.id)).toMatchObject({ state: 'delivered', next_look_at: null });
    expect(d.order_()).toMatchObject({ status: 'delivered', payment_status: 'paid' });
  }, 30_000);

  it('refused, then taken out again and delivered, is followed to the end', async () => {
    const events: Row[] = [{ id: 'S6' }];
    const s = underWay({ status: 'shipped' }, { state: 'sent' }, events);
    await s.run('followParcels');
    expect(s.parcel(s.p.id).state).toBe('returned');
    expect(s.parcel(s.p.id).next_look_at).toBeTruthy();
    events.push({ id: 'S35' }, { id: 'S2' });
    await s.act('checkParcel', { id: s.p.id });
    await s.drain();
    expect(s.parcel(s.p.id)).toMatchObject({ state: 'delivered', next_look_at: null });
    expect(s.order_().status).toBe('delivered');
  }, 30_000);

  it('delivered with nothing to collect, leaves the payment as it was', async () => {
    const s = underWay({}, {}, [{ id: 'S2' }]);
    await s.run('followParcels');
    expect(s.order_()).toMatchObject({ status: 'delivered', payment_status: 'unpaid' });
  }, 30_000);

  it('delivered by words alone, leaves the cash for a person to see', async () => {
    const s = underWay({ status: 'shipped' }, { courier: 'cargus', state: 'sent', cod: '120.50' }, []);
    s.stands['GET /api/AwbTrace'] = () => ({ body: [{ Event: [{ Description: 'Livrat la destinatar' }] }] });
    await s.run('followParcels');
    expect(s.parcel(s.p.id)).toMatchObject({ state: 'delivered', next_look_at: null });
    expect(s.parcel(s.p.id).error).toContain('The money came');
    expect(s.order_()).toMatchObject({ status: 'delivered', payment_status: 'unpaid' });
    await s.act('recordPaid', { id: s.order.id });
    expect(s.order_().payment_status).toBe('paid');
    expect(await refusal(s.act('recordPaid', { id: s.order.id }))).toBe('order_paid');
  }, 30_000);

  it('that came back lets an unpaid order be cancelled, or sent again', async () => {
    const s = underWay({ status: 'shipped' }, { state: 'sent' }, [{ id: 'S6' }]);
    expect(await refusal(s.act('cancelOrder', { id: s.order.id }))).toBe('order_status');
    await s.run('followParcels');
    expect(s.parcel(s.p.id).state).toBe('returned');
    expect(s.order_().status).toBe('shipped');
    expect((await s.act('sendParcel', { order_id: s.order.id, courier: 'fancourier' })).id).not.toBe(s.p.id);
    s.table('ec_parcels').delete([...s.table('ec_parcels').keys()].at(-1)!);
    await s.act('cancelOrder', { id: s.order.id });
    expect(s.order_().status).toBe('cancelled');
  }, 30_000);

  it('the courier is silent about waits its turn, and holds back no other', async () => {
    const s = underWay({}, {}, [{ id: 'S2' }]);
    const bad = s.put('ec_parcels', { ...s.p, id: crypto.randomUUID(), courier: 'cargus', awb: '1' });
    s.table('ec_parcels').set(s.p.id, s.table('ec_parcels').get(s.p.id)!);
    await s.run('followParcels');
    expect(s.parcel(bad.id)).toMatchObject({ state: 'made' });
    expect(s.parcel(bad.id).error).toBeTruthy();
    expect(Date.parse(s.parcel(bad.id).next_look_at)).toBeGreaterThan(Date.now());
    expect(s.parcel(s.p.id).state).toBe('delivered');
  }, 30_000);
});

describe('what the couriers say', () => {
  it('is read the same way for all three', () => {
    expect([[{ statusLabel: 'AWB Emis' }], [{ statusLabel: 'Ridicat' }], [{ statusLabel: 'Colet livrat' }], [{ statusLabel: 'Coletul se întoarce la expeditor' }]].map((expeditionHistory) => samedayWhere({ expeditionHistory }))).toEqual(['waiting', 'moving', 'moving', 'returned']);
    expect(samedayWhere({ expeditionSummary: { delivered: true }, expeditionHistory: [{ statusLabel: 'Livrat cu succes' }] })).toBe('delivered');
    expect([[], [{ Event: [{ Description: 'Preluat' }] }], [{ Event: [{ Description: 'Confirmat' }] }], [{ Event: [{ Description: 'Returnat' }] }]].map(cargusWhere)).toEqual(['waiting', 'moving', 'delivered', 'returned']);
    expect([{}, { data: [{ events: [{ id: 'C0' }] }] }, { data: [{ events: [{ id: 's2' }] }] }, { data: [{ events: [{ id: 'S7' }] }] }].map(fanWhere)).toEqual(['waiting', 'moving', 'delivered', 'returned']);
  });

  it('a parcel that came back, or was not delivered, is never taken for delivered', () => {
    const cargus = (...said: string[]) => cargusWhere([{ Event: said.map((Description) => ({ Description })) }]);
    for (const w of ['Coletul nu a fost livrat', 'Nelivrat', 'Coletul va fi livrat azi', 'Livrat în easybox', 'Nu s-a livrat: destinatar absent', 'Ridicare confirmată', 'Neconfirmat']) expect([w, cargus(w)]).toEqual([w, 'moving']);
    for (const w of ['Returul a fost livrat la expeditor', 'Returnat expeditorului', 'Retur: refuz plată ramburs', 'Refuz primire']) expect([w, cargus('Livrat', w)]).toEqual([w, 'returned']);
    for (const w of ['Livrat', 'Coletul a fost livrat', 'Livrat la destinatar (confirmat)', 'Confirmat']) expect([w, cargus('Preluat', w, 'Retur ramburs')]).toEqual([w, 'delivered']);
    expect(samedayWhere({ expeditionSummary: { delivered: true }, expeditionHistory: [{ status: 'Returul a fost livrat la expeditor' }] })).toBe('returned');
    expect(samedayWhere({ expeditionHistory: [{ statusLabel: 'Coletul nu a fost livrat' }] })).toBe('moving');
    const fan = (...events: Row[]) => fanWhere({ data: [{ events }] });
    expect([fan({ id: 'S6' }, { id: 'S2' }), fan({ id: 'S43', name: 'Retur' }, { id: 'S2' }), fan({ id: 'S15' }), fan({ id: 'S3', name: 'Livrat' })]).toEqual(['returned', 'returned', 'returned', 'moving']);
    const again = [{ id: 'S6' }, { id: 'S35' }];
    expect([fan(...again), fan(...again, { id: 'S2' }), fan(...again, { id: 'S43' }, { id: 'S2' })]).toEqual(['moving', 'delivered', 'returned']);
  });

  it('is read to the last page, and no further', async () => {
    const pages = [[{ a: '1' }], [{ a: '2' }], [{ a: '2' }]];
    const read = (want: string) => findInPages('X', async (n) => pages[n - 1] ?? [], (r) => String(r.a), (r) => r.a === want);
    expect(await read('2')).toBe('2');
    expect(await read('3')).toBe('');
    let n = 0;
    expect(findInPages('X', async () => [{ a: String(n++) }], (r) => String(r.a), () => false)).rejects.toThrow('too many');
  });

  it('is asked for the days since the parcel was given, in Romania', () => {
    const now = Date.parse('2026-12-27T22:30:00Z');
    expect(daysOf('2026-12-27T10:00:00Z', now)).toEqual(['2026-12-28', '2026-12-27']);
    expect(daysOf('2026-01-01T00:00:00Z', now)).toHaveLength(8);
    expect(townKey('Târgu Mureş')).toBe('targumures');
    expect(townKey('București, Sectorul 4')).toBe('bucuresti');
  });
});

describe('the price of a delivery', () => {
  const PRICES: Record<string, Route> = {
    'POST /api/awb/estimate-cost': () => ({ body: { amount: 17.856, currency: 'RON', time: 24 } }),
    'GET /api/PickupLocations': () => ({ body: [{ LocationId: 3, LocalityId: 150, CountyName: 'Brasov', LocalityName: 'Brasov' }] }),
    'POST /api/ShippingCalculation': () => ({ body: { Subtotal: 21.5, Tax: 4.52, GrandTotal: 26.02 } }),
    'GET /reports/awb/internal-tariff': () => ({ body: { status: 'success', data: { costNoVAT: 19.2, vat: 4.03, total: 23.23 } } }),
  };
  const lines = [{ product_id: 'MUG', quantity: 2 }];
  const to = { shipping_city: 'Cluj-Napoca', shipping_region: 'Cluj' };
  const buyer = { customer_email: 'ana@example.ro', customer_name: 'Ana', lines };
  const priced = (courier: string, over: Record<string, Route> = {}) => {
    const s = shop(couriers([], { ...PRICES, ...over }));
    const p = s.put('products', { sku: 'MUG', name: 'Mug', currency: 'RON', is_active: true });
    s.put('ec_products', { product_id: p.id, sku: 'MUG', slug: 'mug', status: 'active', price: '50', weight: '0.35', track_inventory: false });
    const zone = s.put('ec_shipping_zones', { name: 'Romania', countries: [], regions: [], is_active: true });
    const rate = s.put('ec_shipping_rates', { zone_id: zone.id, name: 'Courier', type: 'courier', courier, price: '25', is_active: true });
    return { ...s, rate, quote: (id: string) => s.table('ec_delivery_quotes').get(id)! };
  };

  it.each([
    ['sameday', 17.86],
    ['cargus', 21.5],
    ['fancourier', 19.2],
  ])('is asked of %s, and is what the buyer pays', async (courier, price) => {
    const s = priced(courier as string);
    const q = await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to });
    expect(q).toMatchObject({ state: 'asking', weight: 0.7, cod: 0, town_key: 'clujnapoca' });
    expect((await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to })).id).toBe(q.id);
    expect(s.queued).toHaveLength(1);
    expect(await refusal(s.act('checkout', { ...buyer, ...to, shipping_rate_id: s.rate.id, quote_id: q.id }))).toBe('delivery_quote');
    await s.drain();
    expect(s.quote(q.id)).toMatchObject({ state: 'ready', price, error: null });
    const o = await s.act('checkout', { ...buyer, ...to, shipping_rate_id: s.rate.id, quote_id: q.id });
    expect(o).toMatchObject({ shipping_cost: price, courier });
  }, 30_000);

  it('is not good for another town, a heavier cart, or after it expired', async () => {
    const s = priced('sameday');
    const q = await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to });
    await s.drain();
    const order = (over: Row) => refusal(s.act('checkout', { ...buyer, ...to, shipping_rate_id: s.rate.id, quote_id: q.id, ...over }));
    expect(await order({ shipping_city: 'Turda' })).toBe('delivery_quote');
    expect(await order({ lines: [{ product_id: 'MUG', quantity: 3 }] })).toBe('delivery_quote');
    s.table('ec_delivery_quotes').set(q.id, { ...s.quote(q.id), expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await order({})).toBe('delivery_quote');
    const again = await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to });
    expect(again.id).not.toBe(q.id);
  }, 30_000);

  it('that does not come leaves the price of the rate, and says why', async () => {
    const s = priced('cargus', { 'POST /api/ShippingCalculation': () => ({ status: 400, body: { message: 'Unknown locality' } }) });
    const old = s.put('ec_delivery_quotes', { state: 'ready', expires_at: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    const q = await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to });
    await s.drain();
    expect(s.quote(q.id)).toMatchObject({ state: 'failed', error: 'Cargus answered 400: Unknown locality' });
    expect(s.quote(old.id)).toBeUndefined();
    expect((await s.act('checkout', { ...buyer, ...to, shipping_rate_id: s.rate.id })).shipping_cost).toBe(25);
    expect((await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to })).id).not.toBe(q.id);
  }, 30_000);

  it('to a locker is asked for that locker, of its own courier', async () => {
    const s = priced('sameday');
    const locker = s.put('ec_lockers', { name: 'easybox', courier: 'sameday', external_id: '88', town: 'Cluj-Napoca', town_key: 'clujnapoca', is_active: true });
    const other = s.put('ec_lockers', { name: 'FANbox', courier: 'fancourier', external_id: 'F1', town: 'Cluj-Napoca', town_key: 'clujnapoca', is_active: true });
    expect(await refusal(s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, locker_id: other.id }))).toBe('locker_of_another');
    const q = await s.act('askDeliveryPrice', { shipping_rate_id: s.rate.id, lines, ...to, locker_id: locker.id, cash_on_delivery: true });
    await s.drain();
    const asked = Object.fromEntries(new URLSearchParams(s.seen.find((r) => r.url.endsWith('/estimate-cost'))!.body));
    expect(asked).toMatchObject({ service: '15', lockerLastMile: '88', cashOnDelivery: '100', packageWeight: '0.7' });
    const o = { ...buyer, ...to, shipping_rate_id: s.rate.id, quote_id: q.id };
    expect(await refusal(s.act('checkout', o))).toBe('delivery_quote');
    expect((await s.act('checkout', { ...o, locker_id: locker.id })).shipping_cost).toBe(17.86);
  }, 30_000);
});
