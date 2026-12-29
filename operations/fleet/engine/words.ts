import papers from '../schema/collections/fleet_papers.json';

/** What the warning says, in the language the settings name. The papers have the names the screens give them. */
const WORDS: Record<string, { subject: (n: number) => string; expiring: string; expired: string }> = {
  en: { subject: (n) => `Vehicle papers that expire: ${n}`, expiring: 'expires on', expired: 'expired on' },
  ro: { subject: (n) => `Acte auto care expiră: ${n}`, expiring: 'expiră la', expired: 'a expirat la' },
  de: { subject: (n) => `Ablaufende Fahrzeugpapiere: ${n}`, expiring: 'läuft ab am', expired: 'abgelaufen am' },
  fr: { subject: (n) => `Papiers de véhicules qui expirent : ${n}`, expiring: 'expire le', expired: 'expiré le' },
  es: { subject: (n) => `Documentos de vehículos que caducan: ${n}`, expiring: 'caduca el', expired: 'caducó el' },
  it: { subject: (n) => `Documenti dei veicoli in scadenza: ${n}`, expiring: 'scade il', expired: 'scaduto il' },
  hu: { subject: (n) => `Lejáró járműokmányok: ${n}`, expiring: 'lejár:', expired: 'lejárt:' },
  nl: { subject: (n) => `Voertuigpapieren die verlopen: ${n}`, expiring: 'verloopt op', expired: 'verlopen op' },
  pl: { subject: (n) => `Wygasające dokumenty pojazdów: ${n}`, expiring: 'wygasa', expired: 'wygasł' },
};

export interface Due {
  plate: string;
  kind: string;
  /** `2027-01-15` */
  day: string;
  expired: boolean;
}

export function warning(language: unknown, due: Due[]): { subject: string; text: string } {
  const lang = Object.hasOwn(WORDS, String(language)) ? String(language) : 'en';
  const w = WORDS[lang] as (typeof WORDS)[string];
  const names = (papers.fields.find((f) => f.name === 'kind')?.translations as Record<string, { values?: Record<string, string> }>)[lang]?.values ?? {};
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' });
  return {
    subject: w.subject(due.length),
    text: due.map((d) => `${d.plate}: ${names[d.kind] ?? d.kind}, ${d.expired ? w.expired : w.expiring} ${date.format(new Date(d.day))}`).join('\n'),
  };
}
