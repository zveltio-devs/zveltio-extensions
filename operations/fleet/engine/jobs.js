// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");
// /zveltio-extension/packages/sdk/src/extension/dates.ts
function todayIn(timeZone, now = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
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
// schema/collections/fleet_papers.json
var fleet_papers_default = {
  name: "fleet_papers",
  displayName: "Vehicle papers",
  translations: {
    ro: {
      displayName: "Acte vehicul"
    },
    de: {
      displayName: "Fahrzeugpapiere"
    },
    fr: {
      displayName: "Papiers des véhicules"
    },
    es: {
      displayName: "Documentos de vehículos"
    },
    it: {
      displayName: "Documenti dei veicoli"
    },
    hu: {
      displayName: "Járműokmányok"
    },
    nl: {
      displayName: "Voertuigpapieren"
    },
    pl: {
      displayName: "Dokumenty pojazdów"
    }
  },
  fields: [
    {
      name: "vehicle_id",
      type: "m2o",
      label: "Vehicle",
      options: {
        related_collection: "fleet_vehicles"
      },
      required: true,
      translations: {
        ro: {
          label: "Vehicul"
        },
        de: {
          label: "Fahrzeug"
        },
        fr: {
          label: "Véhicule"
        },
        es: {
          label: "Vehículo"
        },
        it: {
          label: "Veicolo"
        },
        hu: {
          label: "Jármű"
        },
        nl: {
          label: "Voertuig"
        },
        pl: {
          label: "Pojazd"
        }
      }
    },
    {
      name: "kind",
      type: "enum",
      label: "Paper",
      required: true,
      options: {
        values: [
          "inspection",
          "liability",
          "hull",
          "vignette",
          "tachograph",
          "extinguisher",
          "other"
        ]
      },
      translations: {
        en: {
          values: {
            inspection: "Technical inspection",
            liability: "Liability insurance",
            hull: "Own damage insurance",
            vignette: "Road vignette",
            tachograph: "Tachograph check",
            extinguisher: "Fire extinguisher",
            other: "Other"
          }
        },
        ro: {
          label: "Act",
          values: {
            inspection: "ITP",
            liability: "RCA",
            hull: "CASCO",
            vignette: "Rovinietă",
            tachograph: "Verificare tahograf",
            extinguisher: "Stingător",
            other: "Altul"
          }
        },
        de: {
          label: "Dokument",
          values: {
            inspection: "Hauptuntersuchung",
            liability: "Haftpflichtversicherung",
            hull: "Kaskoversicherung",
            vignette: "Vignette",
            tachograph: "Tachographenprüfung",
            extinguisher: "Feuerlöscher",
            other: "Anderes"
          }
        },
        fr: {
          label: "Document",
          values: {
            inspection: "Contrôle technique",
            liability: "Assurance responsabilité civile",
            hull: "Assurance tous risques",
            vignette: "Vignette",
            tachograph: "Contrôle du tachygraphe",
            extinguisher: "Extincteur",
            other: "Autre"
          }
        },
        es: {
          label: "Documento",
          values: {
            inspection: "Inspección técnica",
            liability: "Seguro de responsabilidad civil",
            hull: "Seguro a todo riesgo",
            vignette: "Viñeta",
            tachograph: "Revisión del tacógrafo",
            extinguisher: "Extintor",
            other: "Otro"
          }
        },
        it: {
          label: "Documento",
          values: {
            inspection: "Revisione",
            liability: "Assicurazione RC auto",
            hull: "Assicurazione kasko",
            vignette: "Vignetta",
            tachograph: "Controllo del tachigrafo",
            extinguisher: "Estintore",
            other: "Altro"
          }
        },
        hu: {
          label: "Okmány",
          values: {
            inspection: "Műszaki vizsga",
            liability: "Kötelező biztosítás",
            hull: "Casco biztosítás",
            vignette: "Autópálya-matrica",
            tachograph: "Tachográf-ellenőrzés",
            extinguisher: "Tűzoltó készülék",
            other: "Egyéb"
          }
        },
        nl: {
          label: "Document",
          values: {
            inspection: "Technische keuring",
            liability: "WA-verzekering",
            hull: "Cascoverzekering",
            vignette: "Vignet",
            tachograph: "Tachograafkeuring",
            extinguisher: "Brandblusser",
            other: "Overig"
          }
        },
        pl: {
          label: "Dokument",
          values: {
            inspection: "Badanie techniczne",
            liability: "Ubezpieczenie OC",
            hull: "Ubezpieczenie AC",
            vignette: "Winieta",
            tachograph: "Kontrola tachografu",
            extinguisher: "Gaśnica",
            other: "Inny"
          }
        }
      }
    },
    {
      name: "number",
      type: "text",
      label: "Number",
      translations: {
        ro: {
          label: "Număr"
        },
        de: {
          label: "Nummer"
        },
        fr: {
          label: "Numéro"
        },
        es: {
          label: "Número"
        },
        it: {
          label: "Numero"
        },
        hu: {
          label: "Szám"
        },
        nl: {
          label: "Nummer"
        },
        pl: {
          label: "Numer"
        }
      }
    },
    {
      name: "valid_until",
      type: "date",
      label: "Valid until",
      required: true,
      indexed: true,
      translations: {
        ro: {
          label: "Valabil până la"
        },
        de: {
          label: "Gültig bis"
        },
        fr: {
          label: "Valable jusqu'au"
        },
        es: {
          label: "Válido hasta"
        },
        it: {
          label: "Valido fino al"
        },
        hu: {
          label: "Érvényes eddig"
        },
        nl: {
          label: "Geldig tot"
        },
        pl: {
          label: "Ważne do"
        }
      }
    },
    {
      name: "cost",
      type: "money",
      label: "Cost",
      translations: {
        ro: {
          label: "Cost"
        },
        de: {
          label: "Kosten"
        },
        fr: {
          label: "Coût"
        },
        es: {
          label: "Coste"
        },
        it: {
          label: "Costo"
        },
        hu: {
          label: "Költség"
        },
        nl: {
          label: "Kosten"
        },
        pl: {
          label: "Koszt"
        }
      }
    },
    {
      name: "file",
      type: "file",
      label: "File",
      ownsFile: true,
      translations: {
        ro: {
          label: "Fișier"
        },
        de: {
          label: "Datei"
        },
        fr: {
          label: "Fichier"
        },
        es: {
          label: "Archivo"
        },
        it: {
          label: "File"
        },
        hu: {
          label: "Fájl"
        },
        nl: {
          label: "Bestand"
        },
        pl: {
          label: "Plik"
        }
      }
    },
    {
      name: "state",
      type: "enum",
      label: "State",
      required: true,
      defaultValue: "valid",
      writtenBy: "actions",
      indexed: true,
      options: {
        values: [
          "valid",
          "expiring",
          "expired",
          "replaced"
        ]
      },
      translations: {
        en: {
          values: {
            valid: "Valid",
            expiring: "Expires soon",
            expired: "Expired",
            replaced: "Replaced"
          }
        },
        ro: {
          label: "Stare",
          values: {
            valid: "Valabil",
            expiring: "Expiră curând",
            expired: "Expirat",
            replaced: "Înlocuit"
          }
        },
        de: {
          label: "Zustand",
          values: {
            valid: "Gültig",
            expiring: "Läuft bald ab",
            expired: "Abgelaufen",
            replaced: "Ersetzt"
          }
        },
        fr: {
          label: "État",
          values: {
            valid: "Valable",
            expiring: "Expire bientôt",
            expired: "Expiré",
            replaced: "Remplacé"
          }
        },
        es: {
          label: "Estado",
          values: {
            valid: "Válido",
            expiring: "Caduca pronto",
            expired: "Caducado",
            replaced: "Sustituido"
          }
        },
        it: {
          label: "Stato",
          values: {
            valid: "Valido",
            expiring: "In scadenza",
            expired: "Scaduto",
            replaced: "Sostituito"
          }
        },
        hu: {
          label: "Állapot",
          values: {
            valid: "Érvényes",
            expiring: "Hamarosan lejár",
            expired: "Lejárt",
            replaced: "Lecserélve"
          }
        },
        nl: {
          label: "Toestand",
          values: {
            valid: "Geldig",
            expiring: "Verloopt binnenkort",
            expired: "Verlopen",
            replaced: "Vervangen"
          }
        },
        pl: {
          label: "Stan",
          values: {
            valid: "Ważny",
            expiring: "Wkrótce wygasa",
            expired: "Wygasł",
            replaced: "Zastąpiony"
          }
        }
      }
    },
    {
      name: "warned_on",
      type: "date",
      label: "Warned on",
      writtenBy: "actions",
      translations: {
        ro: {
          label: "Avertizat la"
        },
        de: {
          label: "Gewarnt am"
        },
        fr: {
          label: "Averti le"
        },
        es: {
          label: "Avisado el"
        },
        it: {
          label: "Avvisato il"
        },
        hu: {
          label: "Figyelmeztetve"
        },
        nl: {
          label: "Gewaarschuwd op"
        },
        pl: {
          label: "Ostrzeżono dnia"
        }
      }
    }
  ],
  validation: [
    {
      field: "cost",
      rule: "min",
      config: {
        value: 0
      },
      message: "A paper does not cost a negative amount."
    }
  ],
  relations: [
    {
      name: "fleet_papers_vehicle_id",
      type: "m2o",
      field: "vehicle_id",
      target: "fleet_vehicles",
      targetField: "id",
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
      metadata: {}
    }
  ]
};

// engine/words.ts
var WORDS = {
  en: { subject: (n) => `Vehicle papers that expire: ${n}`, expiring: "expires on", expired: "expired on" },
  ro: { subject: (n) => `Acte auto care expiră: ${n}`, expiring: "expiră la", expired: "a expirat la" },
  de: { subject: (n) => `Ablaufende Fahrzeugpapiere: ${n}`, expiring: "läuft ab am", expired: "abgelaufen am" },
  fr: { subject: (n) => `Papiers de véhicules qui expirent : ${n}`, expiring: "expire le", expired: "expiré le" },
  es: { subject: (n) => `Documentos de vehículos que caducan: ${n}`, expiring: "caduca el", expired: "caducó el" },
  it: { subject: (n) => `Documenti dei veicoli in scadenza: ${n}`, expiring: "scade il", expired: "scaduto il" },
  hu: { subject: (n) => `Lejáró járműokmányok: ${n}`, expiring: "lejár:", expired: "lejárt:" },
  nl: { subject: (n) => `Voertuigpapieren die verlopen: ${n}`, expiring: "verloopt op", expired: "verlopen op" },
  pl: { subject: (n) => `Wygasające dokumenty pojazdów: ${n}`, expiring: "wygasa", expired: "wygasł" }
};
function warning(language, due) {
  const lang = Object.hasOwn(WORDS, String(language)) ? String(language) : "en";
  const w = WORDS[lang];
  const names = (fleet_papers_default.fields.find((f) => f.name === "kind")?.translations)[lang]?.values ?? {};
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" });
  return {
    subject: w.subject(due.length),
    text: due.map((d) => `${d.plate}: ${names[d.kind] ?? d.kind}, ${d.expired ? w.expired : w.expiring} ${date.format(new Date(d.day))}`).join(`
`)
  };
}

// engine/jobs.ts
var PAPERS = "fleet_papers";
var AT_ONCE = 200;
var day = (value) => String(value).slice(0, 10);
var shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
var find = async (host, filter) => (await host.collections.list(PAPERS, { filter, sort: "valid_until", order: "asc", limit: AT_ONCE, count: "none" })).records;
var checkPapers = async (_input, host) => {
  const today = todayIn(host.timezone);
  const settings = (await host.collections.list("fleet_settings", { limit: 1, count: "none" })).records[0];
  const soon = shift(today, Number(settings?.warn_days ?? 30));
  const marks = [
    ["expired", { state: { in: ["valid", "expiring"] }, valid_until: { lt: today } }],
    ["expiring", { state: { in: ["valid", "expired"] }, valid_until: { gte: today, lte: soon } }],
    ["valid", { state: { in: ["expiring", "expired"] }, valid_until: { gt: soon } }]
  ];
  let left = AT_ONCE;
  for (const [state, filter] of marks) {
    for (const paper of (await find(host, filter)).slice(0, left)) {
      left--;
      await host.collections.update(PAPERS, String(paper.id), { state, warned_on: null }, { expect: { state: [String(paper.state)] } }).catch((err) => {
        if (err.code !== "precondition_failed")
          throw err;
      });
    }
  }
  if (!settings?.notify_email)
    return;
  const vehicles = new Map;
  const told = [];
  const sold = (await host.collections.list("fleet_vehicles", { filter: { status: "sold" }, limit: 500, count: "none" })).records;
  const untold = { state: { in: ["expiring", "expired"] }, warned_on: { null: true } };
  if (sold.length)
    untold.vehicle_id = { not_in: sold.map((v) => v.id) };
  for (const paper of await find(host, untold)) {
    const id = String(paper.vehicle_id);
    if (!vehicles.has(id))
      vehicles.set(id, await host.collections.read("fleet_vehicles", id));
    if (vehicles.get(id) && vehicles.get(id)?.status !== "sold")
      told.push(paper);
  }
  if (!told.length)
    return;
  const message = warning(settings.language, told.map((p) => ({ plate: String(vehicles.get(String(p.vehicle_id))?.plate), kind: String(p.kind), day: day(p.valid_until), expired: p.state === "expired" })));
  await host.mail.send({ to: [String(settings.notify_email)], ...message });
  for (const paper of told)
    await host.collections.update(PAPERS, String(paper.id), { warned_on: today });
};
var jobs_default = { checkPapers };
export {
  jobs_default as default
};
