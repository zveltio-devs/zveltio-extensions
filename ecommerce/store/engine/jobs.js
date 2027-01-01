// engine/ask.ts
class Refused extends Error {
  status;
  code;
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
var said = (err) => (err instanceof Error ? err.message : String(err)).slice(0, 1000);
async function reach(host, url, init) {
  if (!host.fetch)
    throw new Error("This engine runs jobs without fetch.");
  return host.fetch(url, init).catch((err) => {
    throw said(err).startsWith("[egress]") ? new Error(`The store may not reach ${new URL(url).host} yet: approve it in Studio, on the store's card in the Marketplace.`) : err;
  });
}
function reason(body, text) {
  const b = body && typeof body === "object" ? body : {};
  const inner = b.error && typeof b.error === "object" ? b.error.message : b.error;
  const words = [inner, b.message, b.Message, typeof body === "string" ? body : null].find((x) => typeof x === "string" && x);
  return String(words ?? text).slice(0, 300);
}
async function ask(host, who, url, init = {}) {
  const res = await reach(host, url, init);
  const text = await res.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok)
    throw new Refused(`${who} answered ${res.status}: ${reason(body, text)}`, res.status, body?.error?.code);
  return body;
}
var isPdf = (bytes) => String.fromCharCode(...bytes.subarray(0, 4)) === "%PDF";
async function askPdf(host, who, url, init) {
  const res = await reach(host, url, init);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!res.ok || !isPdf(bytes))
    throw new Error(`${who} did not give the label (${res.status}).`);
  return bytes;
}

// engine/payments.ts
var PAYMENTS = "ec_payments";
var PAYMENT_SETTINGS = "ec_payment_settings";
var STARTING_MINUTES = 5;
var OPEN_MINUTES = 40;
var openUntil = (payment) => new Date(Date.parse(String(payment.expires_at)) + (OPEN_MINUTES - STARTING_MINUTES) * 60000).toISOString();
var round2 = (v) => Math.round(v * 100) / 100;
var WHOLE = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
var stripeAmount = (amount, currency) => Math.round(WHOLE.has(currency.toUpperCase()) ? amount : amount * 100);
function form(values, prefix = "") {
  const out = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null)
      continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object")
      out.push(...form(value, name));
    else
      out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
  }
  return out;
}
function stripeSession(payment, order, back) {
  const currency = String(payment.currency);
  const metadata = { payment: payment.id, order: order.order_number };
  return {
    mode: "payment",
    payment_method_types: ["card"],
    success_url: back,
    cancel_url: back,
    client_reference_id: payment.id,
    customer_email: order.customer_email,
    expires_at: Math.floor(Date.parse(openUntil(payment)) / 1000),
    metadata,
    payment_intent_data: { metadata },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: currency.toLowerCase(),
          unit_amount: stripeAmount(Number(payment.amount), currency),
          product_data: { name: String(order.order_number) }
        }
      }
    ]
  };
}
function sessionOutcome(session) {
  const intent = typeof session.payment_intent === "string" ? { intent_id: session.payment_intent } : {};
  if (session.payment_status === "paid")
    return { state: "paid", ...intent };
  return session.status === "expired" ? { state: "expired" } : null;
}
var ROMANIA = 642;
function names(full) {
  const words = full.trim().split(/\s+/).filter(Boolean);
  return { firstName: words[0] ?? "-", lastName: words.slice(1).join(" ") || words[0] || "-" };
}
function netopiaStart(s, payment, order, back, now) {
  const bill = order.billing_address ?? {};
  const at = bill.city || bill.street ? bill : order.shipping_address ?? {};
  const text = (v) => String(v ?? "").trim() || "-";
  const address = {
    email: order.customer_email,
    phone: text(at.phone),
    ...names(String(order.customer_name ?? "")),
    city: text(at.city),
    country: ROMANIA,
    countryName: "Romania",
    state: text(at.region),
    postalCode: text(at.postal_code),
    details: text(at.street)
  };
  const amount = round2(Number(payment.amount));
  return {
    config: {
      emailTemplate: "",
      notifyUrl: `${String(s.site_url).replace(/\/+$/, "")}/ext/ecommerce/store/webhook/netopia`,
      redirectUrl: back,
      cancelUrl: back,
      language: "ro"
    },
    payment: { options: { installments: 0, bonus: 0 }, instrument: null, data: {} },
    order: {
      ntpID: "",
      posSignature: s.netopia_signature,
      dateTime: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
      description: String(order.order_number),
      orderID: payment.reference,
      amount,
      currency: payment.currency,
      billing: address,
      shipping: address,
      products: [{ name: String(order.order_number), code: "-", category: "-", price: amount, vat: 0 }],
      installments: { selected: 0, available: [0] },
      data: {}
    }
  };
}

// engine/couriers.ts
var PARCELS = "ec_parcels";
var LOCKERS = "ec_lockers";
var QUOTES = "ec_delivery_quotes";
var COURIER_SETTINGS = "ec_courier_settings";
var rows = (v) => Array.isArray(v) ? v : [];
var dataOf = (v) => v?.data;
var brief = (v) => JSON.stringify(v ?? null).slice(0, 300);
function townKey(name) {
  const plain = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^(bucuresti)?(sector(ul)?[1-6])?$/.test(plain) && plain ? "bucuresti" : plain;
}
var goesBack = (words) => /retur|\bse intoarce|refuz|refused/.test(words.replace(/\b(fara|retur\w*( de)?) (retur|ramburs|document)\w*/g, ""));
var handedOver = (words) => /^(coletul |colet |expeditia |comanda )?((a fost|este) )?(livrat|livrata|confirmat)( cu succes| destinatarului| la destinatar| catre destinatar)?( \(?confirmat\)?)?[ .!]*$/.test(words);
var plain = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
var PAGE = 100;
var PAGES_MAX = 30;
async function findInPages(who, page, key, match) {
  const seen = new Set;
  for (let n = 1;n <= PAGES_MAX; n++) {
    const list = await page(n);
    const found = list.find((r) => key(r) && match(r));
    if (found)
      return key(found);
    const before = seen.size;
    for (const r of list)
      seen.add(key(r));
    if (seen.size === before)
      return "";
  }
  throw new Error(`${who} lists too many AWBs to look through.`);
}
function once(get) {
  let given;
  return () => {
    given ??= get().catch((err) => {
      given = undefined;
      throw err;
    });
    return given;
  };
}
function priceIn(who, value, answer) {
  const price = Math.round(Number(value) * 100) / 100;
  if (!(price > 0))
    throw new Error(`${who} gave no price: ${brief(answer)}`);
  return price;
}
function samedayPickup(answer) {
  const points = rows(dataOf(answer));
  const point = points.find((p) => p.defaultPickupPoint === true) ?? points[0];
  if (!point?.id)
    throw new Error("Sameday has no pick-up point for this account.");
  const people = rows(point.contactPersons);
  const person = people.find((p) => p.defaultContactPerson === true) ?? people[0];
  return { point: String(point.id), person: String(person?.id ?? "") };
}
function samedayServices(answer) {
  const list = rows(dataOf(answer));
  const find = (code, name) => list.find((x) => String(x.serviceCode ?? "").toUpperCase() === code) ?? list.find((x) => name.test(String(x.name ?? "")));
  const home = find("24", /^24\s*h/i);
  if (!home?.id)
    throw new Error("Sameday has no 24H service on this account.");
  return { home: String(home.id), locker: String(find("LN", /locker/i)?.id ?? "") };
}
function samedayWhere(answer) {
  const a = answer ?? {};
  const history = rows(a.expeditionHistory);
  const words = history.map((h) => `${plain(h.statusLabel)} ${plain(h.status)}`);
  if (history.some((h) => goesBack(plain(h.statusLabel)) || goesBack(plain(h.status))))
    return "returned";
  if (a.expeditionSummary?.delivered === true)
    return "delivered";
  return words.some((w) => !/emis|creat|asteptare/.test(w)) ? "moving" : "waiting";
}
function sameday(host, s) {
  const base = s.sameday_demo === true || s.sameday_demo === "true" ? "https://sameday-api.demo.zitec.com" : "https://api.sameday.ro";
  const token = once(async () => {
    const answer = await ask(host, "Sameday", `${base}/api/authenticate`, {
      method: "POST",
      headers: { "x-auth-username": String(s.sameday_username), "x-auth-password": String(s.sameday_password), "content-type": "application/x-www-form-urlencoded" },
      body: "remember_me=1"
    });
    if (!answer?.token)
      throw new Error("Sameday did not let the store in: check the user and password.");
    return String(answer.token);
  });
  const get = async (path) => ask(host, "Sameday", `${base}${path}`, { headers: { "x-auth-token": await token(), accept: "application/json" } });
  const status = async (awb) => get(`/api/client/awb/${encodeURIComponent(awb)}/status`);
  const post = async (path, values) => await ask(host, "Sameday", `${base}${path}`, {
    method: "POST",
    headers: { "x-auth-token": await token(), accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: form(values).join("&")
  });
  const parcelOf = async (p) => {
    const { point, person } = samedayPickup(await get("/api/client/pickup-points"));
    const service = samedayServices(await get("/api/client/services"));
    if (p.locker && !service.locker)
      throw new Error("Sameday has no locker service on this account.");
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
      parcels: { 0: { weight } }
    };
  };
  return {
    async lockers() {
      return rows(dataOf(await get("/api/client/lockers"))).map((l) => ({ id: String(l.lockerId ?? l.id ?? ""), name: String(l.name ?? ""), town: String(l.city ?? ""), address: String(l.address ?? "") }));
    },
    async find(reference) {
      let awb = "";
      try {
        awb = String((await get(`/api/client/awb/${encodeURIComponent(reference)}`))?.awbNumber ?? "");
      } catch (err) {
        if (err instanceof Refused && err.status === 404)
          return "";
        throw err;
      }
      if (!awb)
        throw new Error("Sameday did not say which AWB it has.");
      return (await status(awb))?.expeditionSummary?.canceled === true ? "" : awb;
    },
    async create(p) {
      const answer = await post("/api/awb", {
        ...await parcelOf(p),
        awbRecipient: {
          name: p.to.name,
          phoneNumber: p.to.phone,
          email: p.to.email,
          personType: 0,
          cityString: p.to.town,
          countyString: p.to.county,
          address: p.to.street,
          postalCode: p.to.postcode || null
        },
        clientInternalReference: p.reference,
        observation: p.content
      });
      if (!answer?.awbNumber)
        throw new Error(`Sameday did not make the AWB: ${brief(answer)}`);
      return String(answer.awbNumber);
    },
    label: async (awb) => askPdf(host, "Sameday", `${base}/api/awb/download/${encodeURIComponent(awb)}`, { headers: { "x-auth-token": await token() } }),
    where: async (awb) => samedayWhere(await status(awb)),
    async price(t) {
      const answer = await post("/api/awb/estimate-cost", {
        ...await parcelOf(t),
        awbRecipient: { name: "Client", phoneNumber: "0700000000", personType: 0, cityString: t.town, countyString: t.county, address: "-", postalCode: t.postcode || null }
      });
      return priceIn("Sameday", answer?.amount, answer);
    },
    sure: true
  };
}
var CARGUS = "https://urgentcargus.azure-api.net/api";
var STANDARD = 34;
var SHIP_AND_GO = 38;
function cargusWhere(answer) {
  const first = rows(answer)[0];
  const events = rows(first?.Event);
  const words = [...events.map((e) => String(e.Description ?? "")), String(first?.Status ?? "")].map(plain);
  if (words.some(goesBack))
    return "returned";
  if (words.some(handedOver))
    return "delivered";
  return events.length ? "moving" : "waiting";
}
function cargus(host, s) {
  const key = { "ocp-apim-subscription-key": String(s.cargus_api_key), "content-type": "application/json", accept: "application/json" };
  const token = once(async () => {
    const answer = await ask(host, "Cargus", `${CARGUS}/LoginUser`, { method: "POST", headers: key, body: JSON.stringify({ UserName: s.cargus_username, Password: s.cargus_password }) });
    if (typeof answer !== "string" || !answer)
      throw new Error("Cargus did not let the store in: check the user and password.");
    return answer;
  });
  const call = async (path, body) => ask(host, "Cargus", `${CARGUS}${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...key, authorization: `Bearer ${await token()}` },
    ...body ? { body: JSON.stringify(body) } : {}
  });
  const own = Number(String(s.cargus_location ?? "").trim());
  const pickup = async () => {
    const found = rows(await call("/PickupLocations")).find((l) => Number(l.LocationId) > 0 && (!(own > 0) || Number(l.LocationId) === own));
    if (!found)
      throw new Error("Cargus has no pick-up point for this account.");
    return found;
  };
  const location = async () => own > 0 ? own : Number((await pickup()).LocationId);
  return {
    async lockers() {
      return rows(await call("/PudoPoints")).map((p) => ({
        id: String(p.Id ?? ""),
        name: String(p.Name ?? ""),
        town: String(p.City ?? ""),
        address: String(p.Address ?? "") || [p.StreetName, p.StreetNo].filter(Boolean).join(" ")
      }));
    },
    async find(reference, days) {
      const us = (day) => `${day.slice(5)}-${day.slice(0, 4)}`;
      const last = new Date(Date.parse(days[0]) + 86400000).toISOString().slice(0, 10);
      const page = async (n) => {
        const answer = await call(`/Awbs/GetByDate?${new URLSearchParams({ FromDate: us(days.at(-1)), ToDate: us(last), pageNumber: String(n), itemsPerPage: String(PAGE) })}`) || [];
        if (!Array.isArray(answer))
          throw new Error(`Cargus did not list its AWBs: ${brief(answer)}`);
        return answer;
      };
      const gone = /anulat|[sșş]ters|cancel|delet/i;
      return findInPages("Cargus", page, (a) => String(a.BarCode ?? ""), (a) => a.CustomString === reference && !gone.test(String(a.Status ?? "")));
    },
    async create(p) {
      const weight = Math.max(1, Math.ceil(p.weight));
      const answer = await call("/Awbs", {
        Sender: { LocationId: await location() },
        Recipient: {
          Name: p.to.name,
          ContactPerson: p.to.name,
          CountyName: p.to.county,
          LocalityName: p.to.town,
          AddressText: p.to.street,
          PostalCode: p.to.postcode,
          PhoneNumber: p.to.phone,
          Email: p.to.email
        },
        Parcels: 1,
        Envelopes: 0,
        TotalWeight: weight,
        ServiceId: p.locker ? SHIP_AND_GO : STANDARD,
        ...p.locker ? { DeliveryPudoPoint: Number(p.locker) || p.locker } : {},
        DeclaredValue: 0,
        CashRepayment: p.cod,
        BankRepayment: 0,
        OtherRepayment: "",
        OpenPackage: false,
        ShipmentPayer: 1,
        Observations: p.order_number,
        PackageContent: p.content,
        CustomString: p.reference,
        ParcelCodes: [{ Code: "0", Type: 1, Weight: weight, Length: 10, Width: 10, Height: 10 }]
      });
      const awb = typeof answer === "number" || typeof answer === "string" ? String(answer) : "";
      if (!/^\d{6,}$/.test(awb))
        throw new Error(`Cargus did not make the AWB: ${brief(answer)}`);
      return awb;
    },
    async label(awb) {
      const answer = await call(`/AwbDocuments?${new URLSearchParams({ barCodes: JSON.stringify([awb]), type: "PDF", format: "1" })}`);
      const bytes = typeof answer === "string" && /^[\w+/=\s]+$/.test(answer) ? Uint8Array.from(atob(answer), (c) => c.charCodeAt(0)) : new Uint8Array;
      if (!isPdf(bytes))
        throw new Error("Cargus did not give the label.");
      return bytes;
    },
    async price(t) {
      const from = await pickup();
      const answer = await call("/ShippingCalculation", {
        FromLocalityId: Number(from.LocalityId) || 0,
        FromCountyName: String(from.CountyName ?? ""),
        FromLocalityName: String(from.LocalityName ?? ""),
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
        OtherRepayment: "",
        OpenPackage: false,
        ShipmentPayer: 1
      });
      return priceIn("Cargus", answer?.Subtotal, answer);
    },
    where: async (awb) => cargusWhere(await call(`/AwbTrace?${new URLSearchParams({ barCode: JSON.stringify([awb]) })}`)),
    sure: false
  };
}
var FAN = "https://api.fancourier.ro";
var FAN_BACK = new Set(["S6", "S7", "S15", "S16", "S33", "S43"]);
function fanWhere(answer) {
  const all = rows(rows(dataOf(answer))[0]?.events);
  const code = (e) => String(e.id ?? "").toUpperCase();
  const events = all.slice(all.findLastIndex((e) => code(e) === "S35") + 1);
  const ids = events.map(code);
  if (ids.some((i) => FAN_BACK.has(i)) || events.some((e) => /retur/.test(plain(e.name))))
    return "returned";
  if (ids.includes("S2"))
    return "delivered";
  return all.length ? "moving" : "waiting";
}
function fancourier(host, s) {
  const clientId = String(s.fancourier_client_id);
  const token = once(async () => {
    const query = new URLSearchParams({ username: String(s.fancourier_username), password: String(s.fancourier_password) });
    const given = dataOf(await ask(host, "FAN Courier", `${FAN}/login?${query}`, { method: "POST" }))?.token;
    if (!given)
      throw new Error("FAN Courier did not let the store in: check the user and password.");
    return String(given);
  });
  const headers = async () => ({ authorization: `Bearer ${await token()}`, accept: "application/json" });
  const get = async (path, query) => ask(host, "FAN Courier", `${FAN}${path}?${new URLSearchParams(query)}`, { headers: await headers() });
  return {
    async lockers(town, county) {
      const answer = await get("/reports/pickup-points", { type: "fanbox", "filters[county]": county, "filters[locality]": town });
      return rows(dataOf(answer)).map((p) => {
        const a = p.address ?? {};
        return { id: String(p.id ?? ""), name: String(p.name ?? ""), town: String(a.locality ?? ""), address: [a.street, a.streetNo].filter(Boolean).join(" ") };
      });
    },
    async find(reference, days) {
      const info = (a) => a.info ?? {};
      for (const date of days) {
        const page = async (n) => {
          const answer = await get("/reports/awb", { clientId, date, perPage: String(PAGE), page: String(n) });
          const list = dataOf(answer);
          if (!Array.isArray(list))
            throw new Error(`FAN Courier did not list its AWBs: ${brief(answer)}`);
          return list;
        };
        const awb = await findInPages("FAN Courier", page, (a) => String(info(a).awbNumber ?? ""), (a) => info(a).costCenter === reference);
        if (awb)
          return awb;
      }
      return "";
    },
    async create(p) {
      const shipment = {
        info: {
          service: p.locker ? "FANbox" : p.cod ? "Cont Colector" : "Standard",
          packages: { parcel: 1, envelope: 0 },
          weight: Math.max(1, Math.ceil(p.weight)),
          payment: "sender",
          ...p.cod ? { cod: p.cod, declaredValue: p.cod } : {},
          content: p.content,
          observation: p.order_number,
          costCenter: p.reference
        },
        recipient: {
          name: p.to.name,
          contactPerson: p.to.name,
          phone: p.to.phone,
          email: p.to.email,
          address: { county: p.to.county, locality: p.to.town, street: p.to.street, streetNo: "", zipCode: p.to.postcode },
          ...p.locker ? { pickupLocation: p.locker } : {}
        }
      };
      const answer = await ask(host, "FAN Courier", `${FAN}/intern-awb`, {
        method: "POST",
        headers: { ...await headers(), "content-type": "application/json" },
        body: JSON.stringify({ clientId, shipments: [shipment] })
      });
      const made = rows(answer?.response)[0];
      if (!made?.awbNumber) {
        const words = `FAN Courier did not make the AWB: ${brief(made?.errors ?? answer)}`;
        throw made?.errors ? new Refused(words, 200) : new Error(words);
      }
      return String(made.awbNumber);
    },
    label: async (awb) => askPdf(host, "FAN Courier", `${FAN}/awb/label?${new URLSearchParams({ clientId, "awbs[]": awb, pdf: "1" })}`, { headers: await headers() }),
    async price(t) {
      const answer = await get("/reports/awb/internal-tariff", {
        clientId,
        "info[service]": t.locker ? "FANbox" : t.cod ? "Cont Colector" : "Standard",
        "info[payment]": "sender",
        "info[weight]": String(Math.max(1, Math.ceil(t.weight))),
        "info[packages][parcel]": "1",
        "info[packages][envelope]": "0",
        "info[dimensions][length]": "10",
        "info[dimensions][width]": "10",
        "info[dimensions][height]": "10",
        ...t.cod ? { "info[declaredValue]": String(t.cod) } : {},
        "recipient[county]": t.county,
        "recipient[locality]": t.town
      });
      return priceIn("FAN Courier", dataOf(answer)?.costNoVAT, answer);
    },
    where: async (awb) => fanWhere(await get("/reports/awb/tracking", { clientId, "awb[]": awb })),
    sure: true
  };
}
var MAKERS = {
  sameday: { needs: ["sameday_username", "sameday_password"], of: sameday },
  cargus: { needs: ["cargus_api_key", "cargus_username", "cargus_password"], of: cargus },
  fancourier: { needs: ["fancourier_username", "fancourier_password", "fancourier_client_id"], of: fancourier }
};
var TITLES = { sameday: "Sameday", cargus: "Cargus", fancourier: "FAN Courier" };
function courierOf(host, s, name) {
  if (MAKERS[name].needs.some((k) => !s[k]))
    throw new Error(`The ${TITLES[name]} account is not filled in: do it in Courier settings.`);
  return MAKERS[name].of(host, s);
}

// engine/parcels.ts
var ORDERS = "ec_orders";
var HOUR = 3600000;
var DAY = 24 * HOUR;
var FIND_DAYS = 7;
var LOOK_MS = 3 * HOUR;
var LOOK_FOR_MS = 30 * DAY;
var PER_RUN = 40;
var PAGE2 = 500;
var text = (v) => String(v ?? "").trim();
var yes = (v) => v === true || v === "true";
var inTime = (ms) => new Date(Date.now() + ms).toISOString();
async function settingsOf(host) {
  const { records } = await host.collections.list(COURIER_SETTINGS, { limit: 1, count: "none" });
  return records[0] ?? {};
}
function daysOf(since, now = Date.now()) {
  const day = (at) => new Date(at).toLocaleDateString("sv-SE", { timeZone: "Europe/Bucharest" });
  const first = day(Number.isFinite(Date.parse(since)) ? Date.parse(since) : 0);
  const today = Date.parse(day(now));
  return Array.from({ length: FIND_DAYS + 1 }, (_, i) => new Date(today - i * DAY).toISOString().slice(0, 10)).filter((d, i) => i === 0 || d >= first);
}
var notMade = (err) => err instanceof Refused && err.status < 500 && err.status !== 408;
var attempted = (parcel) => ({ expect: { state: ["making"], tries: [Number(parcel.tries)] } });
var makeAwb = async (input, host) => {
  const { parcel_id, tries } = input;
  const parcel = await host.collections.read(PARCELS, parcel_id);
  if (parcel?.state !== "making" || Number(parcel.tries) !== tries)
    return;
  let courier;
  let awb = "";
  let unsure = yes(parcel.unsure);
  try {
    const order = await host.collections.read(ORDERS, String(parcel.order_id));
    if (!order)
      throw new Error("The order is gone.");
    const locker = parcel.locker_id ? await host.collections.read(LOCKERS, String(parcel.locker_id)) : null;
    if (parcel.locker_id && !locker)
      throw new Error("The locker is gone from the list: choose another.");
    courier = courierOf(host, await settingsOf(host), parcel.courier);
    const reference = String(parcel.reference);
    const at = order.shipping_address ?? {};
    awb = await courier.find(reference, daysOf(String(parcel.created_at)));
    if (!awb) {
      unsure = false;
      awb = await courier.create({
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
          postcode: text(at.postal_code)
        }
      }).catch((err) => {
        unsure = !notMade(err);
        throw err;
      });
    }
  } catch (err) {
    await host.collections.update(PARCELS, parcel_id, { state: "failed", error: said(err), unsure }, attempted(parcel));
    return;
  }
  await host.collections.update(PARCELS, parcel_id, { state: "made", awb, error: null, unsure: false, next_look_at: inTime(LOOK_MS) }, attempted(parcel));
  await host.collections.update(ORDERS, String(parcel.order_id), { tracking_number: awb });
  await label(host, courier, { ...parcel, awb });
};
async function label(host, courier, parcel) {
  if (!host.files)
    return;
  const { files } = host;
  const got = await (async () => ({ label: (await files.put(await courier.label(String(parcel.awb)))).id, error: null }))().catch((err) => err.code === "file_not_granted" ? null : { error: said(err) });
  if (got)
    await host.collections.update(PARCELS, String(parcel.id), got);
}
var fetchLabel = async (input, host) => {
  const parcel = await host.collections.read(PARCELS, input.parcel_id);
  if (!parcel?.awb)
    return;
  try {
    await label(host, courierOf(host, await settingsOf(host), parcel.courier), parcel);
  } catch (err) {
    await host.collections.update(PARCELS, String(parcel.id), { error: said(err) });
  }
};
async function moved(host, parcel, where, sure) {
  const next = where === "moving" ? "sent" : where === "waiting" ? String(parcel.state) : where;
  let error = null;
  if (next !== parcel.state) {
    const order = await host.collections.read(ORDERS, String(parcel.order_id));
    const before = ["pending", "processing", ...next === "delivered" ? ["shipped"] : []];
    const patch = {};
    if (next !== "returned" && order && before.includes(String(order.status)))
      patch.status = next === "delivered" ? "delivered" : "shipped";
    if (next === "delivered" && Number(parcel.cod) > 0 && order?.payment_status === "unpaid") {
      if (sure)
        patch.payment_status = "paid";
      else
        error = `Delivered, says ${TITLES[parcel.courier]}. When you have the cash from them, press "The money came" on the order.`;
    }
    if (Object.keys(patch).length) {
      await host.collections.update(ORDERS, String(order.id), patch, { expect: { status: [String(order.status)], payment_status: [String(order.payment_status)] } });
    }
  }
  const back = next === "returned" && parcel.courier !== "fancourier";
  const done = next === "delivered" || back || Date.now() - Date.parse(String(parcel.created_at)) > LOOK_FOR_MS;
  await host.collections.update(PARCELS, String(parcel.id), { state: next, error, next_look_at: done ? null : inTime(LOOK_MS) }, { expect: { state: [String(parcel.state)] } });
}
var followParcels = async (input, host) => {
  const { parcel_id } = input;
  const { records } = await host.collections.list(PARCELS, {
    filter: { state: { in: ["made", "sent", "returned"] }, ...parcel_id ? { id: parcel_id } : { next_look_at: { lte: new Date().toISOString() } } },
    sort: "next_look_at",
    order: "asc",
    limit: PER_RUN,
    count: "none"
  });
  const due = records;
  if (!due.length)
    return;
  const s = await settingsOf(host);
  const couriers = new Map;
  for (const parcel of due) {
    const name = parcel.courier;
    try {
      const courier = couriers.get(name) ?? courierOf(host, s, name);
      couriers.set(name, courier);
      await moved(host, parcel, await courier.where(String(parcel.awb)), courier.sure);
    } catch (err) {
      await host.collections.update(PARCELS, String(parcel.id), { error: said(err), next_look_at: inTime(LOOK_MS) });
    }
  }
};
var listLockers = async (input, host) => {
  const { courier, town, county } = input;
  const key = townKey(town);
  const asked = key === "bucuresti" ? ["Bucuresti", "Bucuresti"] : [town, county ?? ""];
  const found = (await courierOf(host, await settingsOf(host), courier).lockers(asked[0], asked[1])).filter((l) => l.id && townKey(l.town) === key);
  const had = new Map;
  for (let page = 1;; page++) {
    const { records } = await host.collections.list(LOCKERS, { filter: { courier, town_key: key }, limit: PAGE2, page, sort: "id", count: "none" });
    for (const r of records)
      had.set(String(r.external_id), r);
    if (records.length < PAGE2)
      break;
  }
  const seen_at = new Date().toISOString();
  for (const l of found) {
    const row = { name: l.name || l.id, address: l.address, town: l.town, is_active: true, seen_at };
    const old = had.get(l.id);
    had.delete(l.id);
    if (old)
      await host.collections.update(LOCKERS, String(old.id), row);
    else
      await host.collections.insert(LOCKERS, { ...row, courier, external_id: l.id, reference: `${courier}:${l.id}`, town_key: key });
  }
  for (const gone of had.values())
    if (yes(gone.is_active))
      await host.collections.update(LOCKERS, String(gone.id), { is_active: false });
};
var askPrice = async (input, host) => {
  const { quote_id } = input;
  const quote = await host.collections.read(QUOTES, quote_id);
  if (quote?.state !== "asking")
    return;
  const answer = await (async () => {
    const locker = quote.locker_id ? await host.collections.read(LOCKERS, String(quote.locker_id)) : null;
    const town = quote.town_key === "bucuresti" ? "Bucuresti" : text(quote.town);
    const price = await courierOf(host, await settingsOf(host), quote.courier).price({
      weight: Number(quote.weight),
      cod: Number(quote.cod ?? 0),
      locker: text(locker?.external_id),
      town,
      county: town === "Bucuresti" ? "Bucuresti" : text(quote.county),
      postcode: text(quote.postal_code)
    });
    return { state: "ready", price, error: null };
  })().catch((err) => ({ state: "failed", error: said(err) }));
  await host.collections.update(QUOTES, quote_id, answer, { expect: { state: ["asking"] } });
  const { records } = await host.collections.list(QUOTES, { filter: { expires_at: { lte: inTime(-DAY) } }, limit: 50, count: "none" });
  for (const old of records)
    await host.collections.delete(QUOTES, String(old.id));
};
var parcelJobs = { makeAwb, fetchLabel, followParcels, listLockers, askPrice };

// engine/stock.ts
var PAGE3 = 500;
var CHUNK = 200;
var n = (v) => Number(v ?? 0);
async function all(host, collection, filter = {}) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE3, page, sort: "id", count: "none" });
    const records = res.records;
    out.push(...records);
    if (records.length < PAGE3)
      return out;
  }
}
async function among(host, collection, field, ids) {
  const out = [];
  for (let i = 0;i < ids.length; i += CHUNK)
    out.push(...await all(host, collection, { [field]: { in: ids.slice(i, i + CHUNK) } }));
  return out;
}
var suppliers = (host) => all(host, "warehouses", { for_shop: true, is_active: true }).catch((err) => {
  if (err.status === 404)
    return [];
  throw err;
});
var add = (to, key, by) => to.set(String(key), (to.get(String(key)) ?? 0) + by);
var followStock = async (_input, host) => {
  const warehouses = await suppliers(host);
  const which = warehouses.length ? {} : { in_warehouse: true };
  const listings = await all(host, "ec_products", which);
  const variants = await all(host, "ec_product_variants", which);
  if (!listings.length && !variants.length)
    return;
  const kept = new Set(warehouses.length ? (await all(host, "stock_items")).map((i) => String(i.product_id)) : []);
  const waiting = (await all(host, "ec_orders", { status: { in: ["pending", "processing"] } })).filter((o) => !o.goods_out_at);
  const ordered = new Map;
  const items = await among(host, "ec_order_items", "order_id", waiting.map((o) => String(o.id)));
  for (const i of items)
    add(ordered, i.variant_id ?? i.product_id, n(i.quantity));
  const held = new Map;
  for (const l of await among(host, "stock_levels", "warehouse_id", warehouses.map((w) => String(w.id))))
    add(held, l.product_id, n(l.quantity));
  const offer = async (collection, row, product) => {
    const in_warehouse = kept.has(String(product));
    const stock_qty = in_warehouse ? Math.floor((held.get(String(product)) ?? 0) - (ordered.get(String(row.id)) ?? 0)) : n(row.stock_qty);
    if (stock_qty === n(row.stock_qty) && in_warehouse === (row.in_warehouse === true))
      return;
    await host.collections.update(collection, String(row.id), { stock_qty, in_warehouse }, { expect: { stock_qty: [String(row.stock_qty)] } }).catch((err) => {
      if (err.code !== "precondition_failed")
        throw err;
    });
  };
  for (const p of listings)
    await offer("ec_products", p, p.product_id);
  for (const v of variants)
    await offer("ec_product_variants", v, v.variant_id);
};

// engine/jobs.ts
var ORDERS2 = "ec_orders";
var STRIPE = "https://api.stripe.com/v1";
var NETOPIA = "https://secure.mobilpay.ro/pay";
var NETOPIA_TEST = "https://secure.sandbox.netopia-payments.com";
var PER_RUN2 = 40;
var SILENT_MS = 24 * 3600000;
var yes2 = (v) => v === true || v === "true";
async function settingsOf2(host) {
  const { records } = await host.collections.list(PAYMENT_SETTINGS, { limit: 1, count: "none" });
  return records[0] ?? {};
}
function stripe(host, s, method, path, body, idempotency) {
  if (!s.stripe_secret_key)
    throw new Error("Stripe has no secret key yet: save it in the payment settings.");
  return ask(host, "Stripe", `${STRIPE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${String(s.stripe_secret_key)}`,
      "Stripe-Version": "2024-06-20",
      ...body ? { "Content-Type": "application/x-www-form-urlencoded" } : {},
      ...idempotency ? { "Idempotency-Key": idempotency } : {}
    },
    ...body ? { body: form(body).join("&") } : {}
  });
}
async function atProvider(host, payment) {
  const s = await settingsOf2(host);
  const order = await host.collections.read(ORDERS2, String(payment.order_id));
  if (!order)
    throw new Error("The order is gone.");
  const back = String(payment.return_url || s.site_url || "");
  if (!back)
    throw new Error("There is no address to bring the buyer back to: save the address of this site in the payment settings.");
  if (payment.provider === "stripe") {
    const session = await stripe(host, s, "POST", "/checkout/sessions", stripeSession(payment, order, back), String(payment.id));
    if (!session.id || !session.url)
      throw new Error("Stripe gave no payment page.");
    return { pay_url: String(session.url), external_id: String(session.id) };
  }
  if (!s.netopia_api_key || !s.netopia_signature || !s.netopia_public_key || !s.site_url) {
    throw new Error("NETOPIA needs its API key, the signature and public key of the point of sale, and the address of this site: save them in the payment settings.");
  }
  const started = await ask(host, "NETOPIA", `${yes2(s.netopia_sandbox) ? NETOPIA_TEST : NETOPIA}/payment/card/start`, {
    method: "POST",
    headers: { Authorization: String(s.netopia_api_key), "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(netopiaStart(s, payment, order, back, Date.now()))
  });
  const p = started.payment ?? {};
  const url = p.paymentURL || (started.customerAction ?? {}).url;
  if (!url)
    throw new Error(`NETOPIA gave no payment page: ${(started.error ?? {}).message ?? "no reason said"}`);
  return { pay_url: String(url), external_id: String(p.ntpID ?? "") };
}
var openPayment = async (input, host) => {
  const { payment_id } = input;
  const payment = await host.collections.read(PAYMENTS, payment_id);
  if (payment?.state !== "starting")
    return;
  if (Date.parse(String(payment.expires_at)) < Date.now()) {
    await host.collections.update(PAYMENTS, payment_id, { state: "expired" }, { expect: { state: ["starting"] } });
    return;
  }
  const opened = await atProvider(host, payment).then((at) => ({ state: "open", error: null, expires_at: openUntil(payment), ...at }), (err) => ({ state: "failed", error: said(err) }));
  await host.collections.update(PAYMENTS, payment_id, opened, { expect: { state: ["starting"] } });
};
async function settle(host, o) {
  const payment = await host.collections.read(PAYMENTS, o.payment_id);
  if (!payment)
    return;
  const state = String(payment.state);
  const write = (data) => host.collections.update(PAYMENTS, o.payment_id, data, { expect: { state: [state] } });
  const intent = o.intent_id ? { intent_id: o.intent_id } : {};
  if (o.state === "failed" || o.state === "expired") {
    if (state === "starting" || state === "open")
      await write({ state: o.state });
    return;
  }
  const order = await host.collections.read(ORDERS2, String(payment.order_id));
  const onOrder = (data) => host.collections.update(ORDERS2, String(payment.order_id), data, {
    expect: { payment_status: [String(order?.payment_status)], status: [String(order?.status)] }
  });
  if (o.state === "refunded") {
    if (state === "refunded")
      return;
    if (yes2(payment.for_order))
      await onOrder({ payment_status: "refunded", status: "refunded" });
    await write({ state: "refunded", error: null, ...intent });
    return;
  }
  if (state === "paid" || state === "refunding" || state === "refunded")
    return;
  let error = null;
  if (yes2(payment.for_order)) {
    if (order?.payment_status === "unpaid")
      await onOrder({ payment_status: "paid" });
  } else if (order?.status === "cancelled" || order?.status === "refunded")
    error = `The order was already ${order.status}: give this money back.`;
  else if (order?.payment_status !== "unpaid")
    error = "The order was already paid: give this money back.";
  else {
    await write({ for_order: true });
    await onOrder({ payment_status: "paid" });
  }
  await write({ state: "paid", paid_at: new Date().toISOString(), error, ...intent });
}
var settlePayment = (input, host) => settle(host, input);
var checkPayments = async (input, host) => {
  const { payment_id } = input;
  const open = async (filter) => {
    const { records } = await host.collections.list(PAYMENTS, {
      filter: { state: "open", ...filter, ...payment_id ? { id: payment_id } : {} },
      sort: "created_at",
      order: "asc",
      limit: PER_RUN2,
      count: "none"
    });
    return records;
  };
  const failures = [];
  for (const p of await open({ provider: "netopia", expires_at: { lte: new Date(Date.now() - SILENT_MS).toISOString() } })) {
    await settle(host, { payment_id: String(p.id), state: "expired" }).catch((err) => failures.push(`${String(p.reference)}: ${said(err)}`));
  }
  const asked = await open({ provider: "stripe" });
  const s = asked.length ? await settingsOf2(host) : {};
  for (const p of asked) {
    try {
      const at = sessionOutcome(await stripe(host, s, "GET", `/checkout/sessions/${encodeURIComponent(String(p.external_id))}`));
      if (at)
        await settle(host, { payment_id: String(p.id), ...at });
    } catch (err) {
      failures.push(`${String(p.reference)}: ${said(err)}`);
    }
  }
  if (failures.length)
    throw new Error(failures.join("; ").slice(0, 1000));
};
var refundPayment = async (input, host) => {
  const { payment_id } = input;
  const payment = await host.collections.read(PAYMENTS, payment_id);
  if (payment?.state !== "refunding")
    return;
  try {
    await stripe(host, await settingsOf2(host), "POST", "/refunds", { payment_intent: payment.intent_id, metadata: { payment: payment_id } });
  } catch (err) {
    if (err.code !== "charge_already_refunded") {
      await host.collections.update(PAYMENTS, payment_id, { state: "paid", error: said(err) }, { expect: { state: ["refunding"] } });
      const order = yes2(payment.for_order) ? await host.collections.read(ORDERS2, String(payment.order_id)) : null;
      if (order?.payment_status === "refunded")
        await host.collections.update(ORDERS2, String(order.id), { payment_status: "paid" });
      return;
    }
  }
  await settle(host, { payment_id, state: "refunded" });
};
var jobs_default = { openPayment, settlePayment, checkPayments, refundPayment, followStock, ...parcelJobs };
export {
  jobs_default as default
};
