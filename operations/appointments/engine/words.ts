import type { Row } from './booking.js';

// The e-mails a client receives, in the language the settings name.

interface Words {
  booked: [subject: string, text: string];
  refused: [subject: string, text: string];
  reminder: [subject: string, text: string];
  online: [subject: string, text: string];
  why: Record<string, string>;
}

const WORDS: Record<string, Words> = {
  en: {
    booked: ['Your appointment is booked', 'Your appointment is booked: {when}.'],
    refused: ['Your appointment could not be booked', 'Your appointment for {when} could not be booked: {why}'],
    reminder: ['Reminder of your appointment', 'You have an appointment: {when}.'],
    online: ['New online booking', '{client}: {when}.'],
    why: { taken: 'the time is already taken.', closed: 'we are closed then.', in_the_past: 'the time has passed.', too_far: 'it is too far ahead.', not_bookable: 'it is no longer offered.' },
  },
  ro: {
    booked: ['Programarea este confirmată', 'Programarea este confirmată: {when}.'],
    refused: ['Programarea nu a putut fi făcută', 'Programarea pentru {when} nu a putut fi făcută: {why}'],
    reminder: ['Reamintire: programarea dumneavoastră', 'Aveți o programare: {when}.'],
    online: ['Rezervare nouă de pe site', '{client}: {when}.'],
    why: { taken: 'ora este deja ocupată.', closed: 'la acea oră este închis.', in_the_past: 'ora a trecut.', too_far: 'data este prea îndepărtată.', not_bookable: 'nu se mai oferă.' },
  },
  de: {
    booked: ['Ihr Termin ist gebucht', 'Ihr Termin ist gebucht: {when}.'],
    refused: ['Ihr Termin konnte nicht gebucht werden', 'Ihr Termin am {when} konnte nicht gebucht werden: {why}'],
    reminder: ['Erinnerung an Ihren Termin', 'Sie haben einen Termin: {when}.'],
    online: ['Neue Online-Buchung', '{client}: {when}.'],
    why: { taken: 'die Zeit ist bereits belegt.', closed: 'wir haben dann geschlossen.', in_the_past: 'die Zeit ist vorbei.', too_far: 'der Tag liegt zu weit in der Zukunft.', not_bookable: 'es wird nicht mehr angeboten.' },
  },
  fr: {
    booked: ['Votre rendez-vous est confirmé', 'Votre rendez-vous est confirmé : {when}.'],
    refused: ['Votre rendez-vous n’a pas pu être pris', 'Votre rendez-vous du {when} n’a pas pu être pris : {why}'],
    reminder: ['Rappel de votre rendez-vous', 'Vous avez un rendez-vous : {when}.'],
    online: ['Nouvelle réservation en ligne', '{client} : {when}.'],
    why: { taken: 'l’heure est déjà prise.', closed: 'nous sommes fermés à ce moment.', in_the_past: 'l’heure est passée.', too_far: 'la date est trop lointaine.', not_bookable: 'ce n’est plus proposé.' },
  },
  es: {
    booked: ['Su cita está confirmada', 'Su cita está confirmada: {when}.'],
    refused: ['No se pudo reservar su cita', 'No se pudo reservar su cita para el {when}: {why}'],
    reminder: ['Recordatorio de su cita', 'Tiene una cita: {when}.'],
    online: ['Nueva reserva en línea', '{client}: {when}.'],
    why: { taken: 'la hora ya está ocupada.', closed: 'a esa hora está cerrado.', in_the_past: 'la hora ya pasó.', too_far: 'la fecha es demasiado lejana.', not_bookable: 'ya no se ofrece.' },
  },
  it: {
    booked: ['Il suo appuntamento è confermato', 'Il suo appuntamento è confermato: {when}.'],
    refused: ['Non è stato possibile prenotare', 'Non è stato possibile prenotare per {when}: {why}'],
    reminder: ['Promemoria del suo appuntamento', 'Ha un appuntamento: {when}.'],
    online: ['Nuova prenotazione online', '{client}: {when}.'],
    why: { taken: 'l’orario è già occupato.', closed: 'a quell’ora è chiuso.', in_the_past: 'l’orario è passato.', too_far: 'la data è troppo lontana.', not_bookable: 'non è più offerto.' },
  },
  hu: {
    booked: ['Az időpontját lefoglaltuk', 'Az időpontját lefoglaltuk: {when}.'],
    refused: ['Az időpontot nem sikerült lefoglalni', 'A kért időpontot ({when}) nem sikerült lefoglalni: {why}'],
    reminder: ['Emlékeztető az időpontjáról', 'Önnek időpontja van: {when}.'],
    online: ['Új online foglalás', '{client}: {when}.'],
    why: { taken: 'az időpont már foglalt.', closed: 'akkor zárva vagyunk.', in_the_past: 'az időpont elmúlt.', too_far: 'a nap túl távoli.', not_bookable: 'már nem elérhető.' },
  },
  nl: {
    booked: ['Uw afspraak is geboekt', 'Uw afspraak is geboekt: {when}.'],
    refused: ['Uw afspraak kon niet worden geboekt', 'Uw afspraak op {when} kon niet worden geboekt: {why}'],
    reminder: ['Herinnering aan uw afspraak', 'U hebt een afspraak: {when}.'],
    online: ['Nieuwe online boeking', '{client}: {when}.'],
    why: { taken: 'de tijd is al bezet.', closed: 'we zijn dan gesloten.', in_the_past: 'de tijd is voorbij.', too_far: 'de dag ligt te ver vooruit.', not_bookable: 'het wordt niet meer aangeboden.' },
  },
  pl: {
    booked: ['Wizyta została zarezerwowana', 'Wizyta została zarezerwowana: {when}.'],
    refused: ['Nie udało się zarezerwować wizyty', 'Nie udało się zarezerwować wizyty ({when}): {why}'],
    reminder: ['Przypomnienie o wizycie', 'Przypominamy o wizycie: {when}.'],
    online: ['Nowa rezerwacja online', '{client}: {when}.'],
    why: { taken: 'termin jest już zajęty.', closed: 'wtedy jest zamknięte.', in_the_past: 'termin minął.', too_far: 'termin jest zbyt odległy.', not_bookable: 'nie ma już tej oferty.' },
  },
};

/** One e-mail about a time. `why` is the code a request was refused with. */
export function message(
  settings: Row,
  kind: 'booked' | 'refused' | 'reminder' | 'online',
  zone: string,
  about: Row,
): { subject: string; text: string } {
  const lang = Object.hasOwn(WORDS, String(settings.language)) ? String(settings.language) : 'en';
  const w = WORDS[lang] as Words;
  const when = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { timeZone: zone, dateStyle: 'full', timeStyle: 'short' }).format(new Date(String(about.starts_at)));
  const [subject, body] = w[kind];
  // One pass over the sentence, so a name that holds `{when}` stays as it was typed.
  const words: Record<string, string> = { when, why: w.why[String(about.refused)] ?? '', client: String(about.client_name ?? '') };
  const text = body.replace(/\{(\w+)\}/g, (_, k: string) => words[k] ?? '');
  return { subject, text: settings.signature && kind !== 'online' ? `${text}\n\n${settings.signature}` : text };
}
