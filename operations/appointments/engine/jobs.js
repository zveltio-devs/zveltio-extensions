// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/time.ts
var WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
function localTime(at, zone) {
  const text = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" }).format(at);
  return { day: text.slice(0, 10), hour: text.slice(11, 16) };
}
function hoursOn(rows, day) {
  const at = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return rows.filter((r) => {
    const from = WEEK.indexOf(String(r.first_day));
    const to = WEEK.indexOf(String(r.last_day));
    return from <= to ? from <= at && at <= to : at >= from || at <= to;
  });
}

// engine/booking.ts
var rows = async (c, collection, filter) => (await c.list(collection, { filter, limit: 500, count: "none" })).records;
var bookedBetween = (c, resource, from, to) => rows(c, "appointments", { resource_id: resource, status: { neq: "cancelled" }, starts_at: { lt: to.toISOString() }, ends_at: { gt: from.toISOString() } });
async function openOn(c, resource, day) {
  const off = await rows(c, "appointment_closures", { starts_on: { lte: day }, ends_on: { gte: day } });
  if (off.some((o) => !o.resource_id || o.resource_id === resource))
    return [];
  return hoursOn(await rows(c, "appointment_hours", { resource_id: resource }), day);
}
async function offered(c, resource_id, service_id) {
  const resource = await c.read("appointment_resources", resource_id);
  const service = await c.read("appointment_services", service_id);
  if (!resource || !service || resource.active === false || service.active === false)
    return null;
  return { resource, service, minutes: Number(service.minutes) };
}
async function takeTurn(c, resource) {
  for (let attempt = 1;; attempt++) {
    const turn = Number((await c.read("appointment_resources", resource))?.turn ?? 0);
    try {
      await c.update("appointment_resources", resource, { turn: turn + 1 }, { expect: { turn: [turn] } });
      return;
    } catch (error) {
      if (error.code !== "precondition_failed" || attempt === 10)
        throw error;
    }
  }
}
async function claim(c, zone, slot, client, moving) {
  const what = await offered(c, slot.resource_id, slot.service_id);
  if (!what)
    throw new ActionRefusal(404, "not_bookable", "This cannot be booked.");
  const start = new Date(slot.starts_at);
  const length = what.minutes * 60000;
  const end = new Date(start.getTime() + length);
  if (start.getTime() <= Date.now())
    throw new ActionRefusal(422, "in_the_past", "This time has passed.");
  const from = localTime(start, zone);
  const to = localTime(end, zone);
  const open = await openOn(c, slot.resource_id, from.day);
  if (from.day !== to.day || !open.some((h) => from.hour >= String(h.opens) && to.hour <= String(h.closes))) {
    throw new ActionRefusal(422, "closed", "It is closed at this time. See Working hours and Days off.");
  }
  await takeTurn(c, slot.resource_id);
  if ((await bookedBetween(c, slot.resource_id, start, end)).some((a) => a.id !== moving)) {
    throw new ActionRefusal(409, "taken", "This time is already booked.");
  }
  return { title: `${from.hour} ${client}: ${what.service.name}, ${what.resource.name}`, starts_at: start.toISOString(), ends_at: end.toISOString() };
}
async function makeBooking(c, zone, b) {
  const time = await claim(c, zone, b, b.client_name);
  return c.insert("appointments", {
    resource_id: b.resource_id,
    service_id: b.service_id,
    ...time,
    client_name: b.client_name,
    client_email: b.client_email || null,
    client_phone: b.client_phone || null,
    notes: b.notes || null
  });
}
var settingsOf = async (c) => (await c.list("appointment_settings", { limit: 1, count: "none" })).records[0] ?? {};

// engine/words.ts
var WORDS = {
  en: {
    booked: ["Your appointment is booked", "Your appointment is booked: {when}."],
    refused: ["Your appointment could not be booked", "Your appointment for {when} could not be booked: {why}"],
    reminder: ["Reminder of your appointment", "You have an appointment: {when}."],
    online: ["New online booking", "{client}: {when}."],
    why: { taken: "the time is already taken.", closed: "we are closed then.", in_the_past: "the time has passed.", too_far: "it is too far ahead.", not_bookable: "it is no longer offered." }
  },
  ro: {
    booked: ["Programarea este confirmată", "Programarea este confirmată: {when}."],
    refused: ["Programarea nu a putut fi făcută", "Programarea pentru {when} nu a putut fi făcută: {why}"],
    reminder: ["Reamintire: programarea dumneavoastră", "Aveți o programare: {when}."],
    online: ["Rezervare nouă de pe site", "{client}: {when}."],
    why: { taken: "ora este deja ocupată.", closed: "la acea oră este închis.", in_the_past: "ora a trecut.", too_far: "data este prea îndepărtată.", not_bookable: "nu se mai oferă." }
  },
  de: {
    booked: ["Ihr Termin ist gebucht", "Ihr Termin ist gebucht: {when}."],
    refused: ["Ihr Termin konnte nicht gebucht werden", "Ihr Termin am {when} konnte nicht gebucht werden: {why}"],
    reminder: ["Erinnerung an Ihren Termin", "Sie haben einen Termin: {when}."],
    online: ["Neue Online-Buchung", "{client}: {when}."],
    why: { taken: "die Zeit ist bereits belegt.", closed: "wir haben dann geschlossen.", in_the_past: "die Zeit ist vorbei.", too_far: "der Tag liegt zu weit in der Zukunft.", not_bookable: "es wird nicht mehr angeboten." }
  },
  fr: {
    booked: ["Votre rendez-vous est confirmé", "Votre rendez-vous est confirmé : {when}."],
    refused: ["Votre rendez-vous n’a pas pu être pris", "Votre rendez-vous du {when} n’a pas pu être pris : {why}"],
    reminder: ["Rappel de votre rendez-vous", "Vous avez un rendez-vous : {when}."],
    online: ["Nouvelle réservation en ligne", "{client} : {when}."],
    why: { taken: "l’heure est déjà prise.", closed: "nous sommes fermés à ce moment.", in_the_past: "l’heure est passée.", too_far: "la date est trop lointaine.", not_bookable: "ce n’est plus proposé." }
  },
  es: {
    booked: ["Su cita está confirmada", "Su cita está confirmada: {when}."],
    refused: ["No se pudo reservar su cita", "No se pudo reservar su cita para el {when}: {why}"],
    reminder: ["Recordatorio de su cita", "Tiene una cita: {when}."],
    online: ["Nueva reserva en línea", "{client}: {when}."],
    why: { taken: "la hora ya está ocupada.", closed: "a esa hora está cerrado.", in_the_past: "la hora ya pasó.", too_far: "la fecha es demasiado lejana.", not_bookable: "ya no se ofrece." }
  },
  it: {
    booked: ["Il suo appuntamento è confermato", "Il suo appuntamento è confermato: {when}."],
    refused: ["Non è stato possibile prenotare", "Non è stato possibile prenotare per {when}: {why}"],
    reminder: ["Promemoria del suo appuntamento", "Ha un appuntamento: {when}."],
    online: ["Nuova prenotazione online", "{client}: {when}."],
    why: { taken: "l’orario è già occupato.", closed: "a quell’ora è chiuso.", in_the_past: "l’orario è passato.", too_far: "la data è troppo lontana.", not_bookable: "non è più offerto." }
  },
  hu: {
    booked: ["Az időpontját lefoglaltuk", "Az időpontját lefoglaltuk: {when}."],
    refused: ["Az időpontot nem sikerült lefoglalni", "A kért időpontot ({when}) nem sikerült lefoglalni: {why}"],
    reminder: ["Emlékeztető az időpontjáról", "Önnek időpontja van: {when}."],
    online: ["Új online foglalás", "{client}: {when}."],
    why: { taken: "az időpont már foglalt.", closed: "akkor zárva vagyunk.", in_the_past: "az időpont elmúlt.", too_far: "a nap túl távoli.", not_bookable: "már nem elérhető." }
  },
  nl: {
    booked: ["Uw afspraak is geboekt", "Uw afspraak is geboekt: {when}."],
    refused: ["Uw afspraak kon niet worden geboekt", "Uw afspraak op {when} kon niet worden geboekt: {why}"],
    reminder: ["Herinnering aan uw afspraak", "U hebt een afspraak: {when}."],
    online: ["Nieuwe online boeking", "{client}: {when}."],
    why: { taken: "de tijd is al bezet.", closed: "we zijn dan gesloten.", in_the_past: "de tijd is voorbij.", too_far: "de dag ligt te ver vooruit.", not_bookable: "het wordt niet meer aangeboden." }
  },
  pl: {
    booked: ["Wizyta została zarezerwowana", "Wizyta została zarezerwowana: {when}."],
    refused: ["Nie udało się zarezerwować wizyty", "Nie udało się zarezerwować wizyty ({when}): {why}"],
    reminder: ["Przypomnienie o wizycie", "Przypominamy o wizycie: {when}."],
    online: ["Nowa rezerwacja online", "{client}: {when}."],
    why: { taken: "termin jest już zajęty.", closed: "wtedy jest zamknięte.", in_the_past: "termin minął.", too_far: "termin jest zbyt odległy.", not_bookable: "nie ma już tej oferty." }
  }
};
function message(settings, kind, zone, about) {
  const lang = Object.hasOwn(WORDS, String(settings.language)) ? String(settings.language) : "en";
  const w = WORDS[lang];
  const when = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { timeZone: zone, dateStyle: "full", timeStyle: "short" }).format(new Date(String(about.starts_at)));
  const [subject, body] = w[kind];
  const words = { when, why: w.why[String(about.refused)] ?? "", client: String(about.client_name ?? "") };
  const text = body.replace(/\{(\w+)\}/g, (_, k) => words[k] ?? "");
  return { subject, text: settings.signature && kind !== "online" ? `${text}

${settings.signature}` : text };
}

// engine/jobs.ts
var MAILS = 50;
var A_DAY = 5;
var DAY = 86400000;
var REFUSED = ["not_bookable", "in_the_past", "closed", "taken"];
var bookOnline = async (input, host) => {
  const b = input;
  const today = await host.collections.list("appointment_requests", {
    filter: { client_email: b.client_email, created_at: { gt: new Date(Date.now() - DAY).toISOString() } },
    limit: A_DAY,
    count: "none"
  });
  if (today.records.length >= A_DAY)
    return;
  const settings = await settingsOf(host.collections);
  let refused = null;
  if (Date.parse(b.starts_at) > Date.now() + Number(settings.days_ahead ?? 60) * DAY)
    refused = "too_far";
  else {
    try {
      await makeBooking(host.collections, host.timezone, b);
    } catch (error) {
      const code = String(error.code);
      if (!REFUSED.includes(code))
        throw error;
      refused = code;
    }
  }
  await host.collections.insert("appointment_requests", { client_name: b.client_name, client_email: b.client_email, starts_at: b.starts_at, refused });
};
async function send(host, collection, id, field, to, mail) {
  try {
    await host.collections.update(collection, id, { [field]: "sending" }, { expect: { [field]: ["due"] } });
  } catch (error) {
    if (error.code === "precondition_failed")
      return false;
    throw error;
  }
  let outcome = "sent";
  try {
    await host.mail.send({ to: [String(to)], ...mail });
  } catch (error) {
    console.error(`[appointments] an e-mail did not go: ${error.message}`);
    outcome = "failed";
  }
  await host.collections.update(collection, id, { [field]: outcome });
  return outcome === "sent";
}
var answer = async (_input, host) => {
  const { records } = await host.collections.list("appointment_requests", { filter: { answer: "due" }, sort: "created_at", order: "asc", limit: MAILS, count: "none" });
  const settings = await settingsOf(host.collections);
  if (settings.id && settings.zone !== host.timezone)
    await host.collections.update("appointment_settings", String(settings.id), { zone: host.timezone });
  for (const r of records) {
    const mail = message(settings, r.refused ? "refused" : "booked", host.timezone, r);
    await send(host, "appointment_requests", String(r.id), "answer", r.client_email, mail);
    if (settings.notify_email && !r.refused) {
      await host.mail.send({ to: [String(settings.notify_email)], ...message(settings, "online", host.timezone, r) }).catch((error) => console.error(`[appointments] the firm was not told of a booking: ${error.message}`));
    }
  }
};
var remind = async (_input, host) => {
  const settings = await settingsOf(host.collections);
  const ahead = Number(settings.remind_hours ?? 24) * 3600000;
  if (!ahead)
    return;
  const now = Date.now();
  const { records } = await host.collections.list("appointments", {
    filter: {
      status: "booked",
      reminder: "due",
      client_email: { not_null: true },
      starts_at: { gt: new Date(now).toISOString(), lte: new Date(now + ahead).toISOString() }
    },
    sort: "starts_at",
    order: "asc",
    limit: 500,
    count: "none"
  });
  const due = records.filter((a) => Date.parse(String(a.created_at)) < Date.parse(String(a.starts_at)) - ahead);
  for (const a of due.slice(0, MAILS)) {
    await send(host, "appointments", String(a.id), "reminder", a.client_email, message(settings, "reminder", host.timezone, a));
  }
};
var jobs_default = { bookOnline, answer, remind };
export {
  jobs_default as default
};
