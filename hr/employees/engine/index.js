// @bun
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
// schema/collections/employees.json
var employees_default = {
  name: "employees",
  displayName: "Employees",
  translations: {
    ro: { displayName: "Angaja\u021Bi" },
    de: { displayName: "Mitarbeiter" },
    fr: { displayName: "Salari\xE9s" },
    es: { displayName: "Empleados" },
    it: { displayName: "Dipendenti" },
    hu: { displayName: "Munkav\xE1llal\xF3k" },
    nl: { displayName: "Medewerkers" },
    pl: { displayName: "Pracownicy" }
  },
  writtenBy: "actions",
  fields: [
    {
      name: "employee_number",
      type: "text",
      label: "Employee number",
      unique: true,
      required: true,
      translations: {
        ro: { label: "Marc\u0103" },
        de: { label: "Personalnummer" },
        fr: { label: "Matricule" },
        es: { label: "N\xFAmero de empleado" },
        it: { label: "Matricola" },
        hu: { label: "T\xF6rzssz\xE1m" },
        nl: { label: "Personeelsnummer" },
        pl: { label: "Numer pracownika" }
      }
    },
    {
      name: "user_id",
      type: "text",
      label: "User",
      indexed: true,
      translations: {
        ro: { label: "Utilizator" },
        de: { label: "Benutzer" },
        fr: { label: "Utilisateur" },
        es: { label: "Usuario" },
        it: { label: "Utente" },
        hu: { label: "Felhaszn\xE1l\xF3" },
        nl: { label: "Gebruiker" },
        pl: { label: "U\u017Cytkownik" }
      }
    },
    {
      name: "first_name",
      type: "text",
      label: "First name",
      required: true,
      translations: {
        ro: { label: "Prenume" },
        de: { label: "Vorname" },
        fr: { label: "Pr\xE9nom" },
        es: { label: "Nombre" },
        it: { label: "Nome" },
        hu: { label: "Keresztn\xE9v" },
        nl: { label: "Voornaam" },
        pl: { label: "Imi\u0119" }
      }
    },
    {
      name: "last_name",
      type: "text",
      label: "Last name",
      required: true,
      translations: {
        ro: { label: "Nume" },
        de: { label: "Nachname" },
        fr: { label: "Nom" },
        es: { label: "Apellido" },
        it: { label: "Cognome" },
        hu: { label: "Vezet\xE9kn\xE9v" },
        nl: { label: "Achternaam" },
        pl: { label: "Nazwisko" }
      }
    },
    {
      name: "email",
      type: "email",
      label: "Email",
      required: true,
      translations: {
        ro: { label: "Email" },
        de: { label: "E-Mail" },
        fr: { label: "E-mail" },
        es: { label: "Correo electr\xF3nico" },
        it: { label: "E-mail" },
        hu: { label: "E-mail" },
        nl: { label: "E-mail" },
        pl: { label: "E-mail" }
      }
    },
    {
      name: "work_email",
      type: "email",
      label: "Work email",
      translations: {
        ro: { label: "Email de serviciu" },
        de: { label: "Gesch\xE4ftliche E-Mail" },
        fr: { label: "E-mail professionnel" },
        es: { label: "Correo del trabajo" },
        it: { label: "E-mail di lavoro" },
        hu: { label: "Munkahelyi e-mail" },
        nl: { label: "Werk-e-mail" },
        pl: { label: "E-mail s\u0142u\u017Cbowy" }
      }
    },
    {
      name: "phone",
      type: "phone",
      label: "Phone",
      translations: {
        ro: { label: "Telefon" },
        de: { label: "Telefon" },
        fr: { label: "T\xE9l\xE9phone" },
        es: { label: "Tel\xE9fono" },
        it: { label: "Telefono" },
        hu: { label: "Telefon" },
        nl: { label: "Telefoon" },
        pl: { label: "Telefon" }
      }
    },
    {
      name: "department_id",
      type: "m2o",
      label: "Department",
      indexed: true,
      options: { related_collection: "departments" },
      translations: {
        ro: { label: "Departament" },
        de: { label: "Abteilung" },
        fr: { label: "D\xE9partement" },
        es: { label: "Departamento" },
        it: { label: "Reparto" },
        hu: { label: "Oszt\xE1ly" },
        nl: { label: "Afdeling" },
        pl: { label: "Dzia\u0142" }
      }
    },
    {
      name: "position_id",
      type: "m2o",
      label: "Position",
      options: { related_collection: "job_positions" },
      translations: {
        ro: { label: "Pozi\u021Bie" },
        de: { label: "Position" },
        fr: { label: "Poste" },
        es: { label: "Puesto" },
        it: { label: "Posizione" },
        hu: { label: "Beoszt\xE1s" },
        nl: { label: "Functie" },
        pl: { label: "Stanowisko" }
      }
    },
    {
      name: "manager_id",
      type: "m2o",
      label: "Manager",
      indexed: true,
      options: { related_collection: "employees" },
      translations: {
        ro: { label: "Manager" },
        de: { label: "Vorgesetzter" },
        fr: { label: "Responsable" },
        es: { label: "Responsable" },
        it: { label: "Responsabile" },
        hu: { label: "Vezet\u0151" },
        nl: { label: "Manager" },
        pl: { label: "Kierownik" }
      }
    },
    {
      name: "hire_date",
      type: "date",
      label: "Hire date",
      required: true,
      translations: {
        ro: { label: "Data angaj\u0103rii" },
        de: { label: "Einstellungsdatum" },
        fr: { label: "Date d'embauche" },
        es: { label: "Fecha de contrataci\xF3n" },
        it: { label: "Data di assunzione" },
        hu: { label: "Felv\xE9tel d\xE1tuma" },
        nl: { label: "Datum in dienst" },
        pl: { label: "Data zatrudnienia" }
      }
    },
    {
      name: "end_date",
      type: "date",
      label: "End date",
      translations: {
        ro: { label: "Data de sf\xE2r\u0219it" },
        de: { label: "Enddatum" },
        fr: { label: "Date de fin" },
        es: { label: "Fecha de fin" },
        it: { label: "Data di fine" },
        hu: { label: "Z\xE1r\xF3 d\xE1tum" },
        nl: { label: "Einddatum" },
        pl: { label: "Data zako\u0144czenia" }
      }
    },
    {
      name: "probation_end_date",
      type: "date",
      label: "Probation ends on",
      translations: {
        ro: { label: "Sf\xE2r\u0219itul perioadei de prob\u0103" },
        de: { label: "Probezeit endet am" },
        fr: { label: "Fin de la p\xE9riode d'essai" },
        es: { label: "Fin del periodo de prueba" },
        it: { label: "Fine del periodo di prova" },
        hu: { label: "Pr\xF3baid\u0151 v\xE9ge" },
        nl: { label: "Einde proeftijd" },
        pl: { label: "Koniec okresu pr\xF3bnego" }
      }
    },
    {
      name: "employment_type",
      type: "enum",
      label: "Employment type",
      required: true,
      defaultValue: "full_time",
      options: { values: ["full_time", "part_time", "contractor", "intern"] },
      translations: {
        en: { values: { full_time: "Full time", part_time: "Part time", contractor: "Contractor", intern: "Intern" } },
        ro: { label: "Tip de angajare", values: { full_time: "Norm\u0103 \xEEntreag\u0103", part_time: "Timp par\u021Bial", contractor: "Colaborator", intern: "Stagiar" } },
        de: { label: "Besch\xE4ftigungsart", values: { full_time: "Vollzeit", part_time: "Teilzeit", contractor: "Freier Mitarbeiter", intern: "Praktikant" } },
        fr: { label: "Type de contrat", values: { full_time: "Temps plein", part_time: "Temps partiel", contractor: "Prestataire", intern: "Stagiaire" } },
        es: { label: "Tipo de empleo", values: { full_time: "Tiempo completo", part_time: "Tiempo parcial", contractor: "Aut\xF3nomo", intern: "Becario" } },
        it: { label: "Tipo di impiego", values: { full_time: "Tempo pieno", part_time: "Tempo parziale", contractor: "Collaboratore", intern: "Tirocinante" } },
        hu: { label: "Foglalkoztat\xE1s t\xEDpusa", values: { full_time: "Teljes munkaid\u0151", part_time: "R\xE9szmunkaid\u0151", contractor: "Megb\xEDzott", intern: "Gyakornok" } },
        nl: { label: "Dienstverband", values: { full_time: "Voltijd", part_time: "Deeltijd", contractor: "Freelancer", intern: "Stagiair" } },
        pl: { label: "Rodzaj zatrudnienia", values: { full_time: "Pe\u0142ny etat", part_time: "Niepe\u0142ny etat", contractor: "Wsp\xF3\u0142pracownik", intern: "Sta\u017Cysta" } }
      }
    },
    {
      name: "status",
      type: "enum",
      label: "Status",
      required: true,
      indexed: true,
      defaultValue: "active",
      options: { values: ["active", "inactive", "on_leave", "terminated"] },
      translations: {
        en: { values: { active: "Active", inactive: "Inactive", on_leave: "On leave", terminated: "Left" } },
        ro: { label: "Status", values: { active: "Activ", inactive: "Inactiv", on_leave: "\xCEn concediu", terminated: "Plecat" } },
        de: { label: "Status", values: { active: "Aktiv", inactive: "Inaktiv", on_leave: "Im Urlaub", terminated: "Ausgeschieden" } },
        fr: { label: "Statut", values: { active: "Actif", inactive: "Inactif", on_leave: "En cong\xE9", terminated: "Parti" } },
        es: { label: "Estado", values: { active: "Activo", inactive: "Inactivo", on_leave: "De permiso", terminated: "Baja" } },
        it: { label: "Stato", values: { active: "Attivo", inactive: "Inattivo", on_leave: "In congedo", terminated: "Cessato" } },
        hu: { label: "\xC1llapot", values: { active: "Akt\xEDv", inactive: "Inakt\xEDv", on_leave: "Szabads\xE1gon", terminated: "Kil\xE9pett" } },
        nl: { label: "Status", values: { active: "Actief", inactive: "Inactief", on_leave: "Met verlof", terminated: "Uit dienst" } },
        pl: { label: "Status", values: { active: "Aktywny", inactive: "Nieaktywny", on_leave: "Na urlopie", terminated: "Zwolniony" } }
      }
    },
    {
      name: "avatar_url",
      type: "url",
      label: "Picture",
      translations: {
        ro: { label: "Fotografie" },
        de: { label: "Bild" },
        fr: { label: "Photo" },
        es: { label: "Foto" },
        it: { label: "Foto" },
        hu: { label: "K\xE9p" },
        nl: { label: "Foto" },
        pl: { label: "Zdj\u0119cie" }
      }
    }
  ],
  relations: [
    {
      name: "employees_department_id",
      type: "m2o",
      field: "department_id",
      target: "departments",
      targetField: "id",
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
      metadata: {}
    },
    {
      name: "employees_position_id",
      type: "m2o",
      field: "position_id",
      target: "job_positions",
      targetField: "id",
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
      metadata: {}
    },
    {
      name: "employees_manager_id",
      type: "m2o",
      field: "manager_id",
      target: "employees",
      targetField: "id",
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
      metadata: {}
    }
  ]
};
// schema/collections/employee_private.json
var employee_private_default = {
  name: "employee_private",
  displayName: "Personal and pay details",
  translations: {
    ro: { displayName: "Date personale \u0219i de plat\u0103" },
    de: { displayName: "Pers\xF6nliche und Gehaltsdaten" },
    fr: { displayName: "Donn\xE9es personnelles et de paie" },
    es: { displayName: "Datos personales y de n\xF3mina" },
    it: { displayName: "Dati personali e retributivi" },
    hu: { displayName: "Szem\xE9lyes \xE9s b\xE9radatok" },
    nl: { displayName: "Persoons- en loongegevens" },
    pl: { displayName: "Dane osobowe i p\u0142acowe" }
  },
  defaultGrants: false,
  fields: [
    {
      name: "employee_id",
      type: "m2o",
      label: "Employee",
      required: true,
      unique: true,
      options: { related_collection: "employees" },
      translations: {
        ro: { label: "Angajat" },
        de: { label: "Mitarbeiter" },
        fr: { label: "Employ\xE9" },
        es: { label: "Empleado" },
        it: { label: "Dipendente" },
        hu: { label: "Alkalmazott" },
        nl: { label: "Werknemer" },
        pl: { label: "Pracownik" }
      }
    },
    {
      name: "birth_date",
      type: "date",
      label: "Date of birth",
      translations: {
        ro: { label: "Data na\u0219terii" },
        de: { label: "Geburtsdatum" },
        fr: { label: "Date de naissance" },
        es: { label: "Fecha de nacimiento" },
        it: { label: "Data di nascita" },
        hu: { label: "Sz\xFClet\xE9si d\xE1tum" },
        nl: { label: "Geboortedatum" },
        pl: { label: "Data urodzenia" }
      }
    },
    {
      name: "gender",
      type: "enum",
      label: "Gender",
      options: { values: ["m", "f", "other"] },
      translations: {
        en: { values: { m: "Male", f: "Female", other: "Other" } },
        ro: { label: "Sex", values: { m: "Masculin", f: "Feminin", other: "Altele" } },
        de: { label: "Geschlecht", values: { m: "M\xE4nnlich", f: "Weiblich", other: "Sonstiges" } },
        fr: { label: "Sexe", values: { m: "Homme", f: "Femme", other: "Autre" } },
        es: { label: "Sexo", values: { m: "Hombre", f: "Mujer", other: "Otro" } },
        it: { label: "Sesso", values: { m: "Maschio", f: "Femmina", other: "Altro" } },
        hu: { label: "Nem", values: { m: "F\xE9rfi", f: "N\u0151", other: "Egy\xE9b" } },
        nl: { label: "Geslacht", values: { m: "Man", f: "Vrouw", other: "Overig" } },
        pl: { label: "P\u0142e\u0107", values: { m: "M\u0119\u017Cczyzna", f: "Kobieta", other: "Inne" } }
      }
    },
    {
      name: "national_id",
      type: "text",
      label: "Personal number",
      translations: {
        ro: { label: "CNP" },
        de: { label: "Personenkennziffer" },
        fr: { label: "Num\xE9ro d'identit\xE9" },
        es: { label: "N\xFAmero de identidad" },
        it: { label: "Codice fiscale" },
        hu: { label: "Szem\xE9lyi sz\xE1m" },
        nl: { label: "Persoonsnummer" },
        pl: { label: "PESEL" }
      }
    },
    {
      name: "tax_id",
      type: "text",
      label: "Tax ID",
      translations: {
        ro: { label: "CUI" },
        de: { label: "USt-IdNr." },
        fr: { label: "N\xB0 TVA" },
        es: { label: "NIF" },
        it: { label: "P. IVA" },
        hu: { label: "Ad\xF3sz\xE1m" },
        nl: { label: "Btw-nummer" },
        pl: { label: "NIP" }
      }
    },
    {
      name: "address",
      type: "textarea",
      label: "Address",
      translations: {
        ro: { label: "Adres\u0103" },
        de: { label: "Adresse" },
        fr: { label: "Adresse" },
        es: { label: "Direcci\xF3n" },
        it: { label: "Indirizzo" },
        hu: { label: "C\xEDm" },
        nl: { label: "Adres" },
        pl: { label: "Adres" }
      }
    },
    {
      name: "salary",
      type: "decimal",
      label: "Salary",
      writtenBy: "actions",
      translations: {
        ro: { label: "Salariu" },
        de: { label: "Gehalt" },
        fr: { label: "Salaire" },
        es: { label: "Salario" },
        it: { label: "Stipendio" },
        hu: { label: "Fizet\xE9s" },
        nl: { label: "Salaris" },
        pl: { label: "Wynagrodzenie" }
      }
    },
    {
      name: "currency",
      type: "text",
      label: "Currency",
      required: true,
      defaultValue: "RON",
      writtenBy: "actions",
      translations: {
        ro: { label: "Moned\u0103" },
        de: { label: "W\xE4hrung" },
        fr: { label: "Devise" },
        es: { label: "Moneda" },
        it: { label: "Valuta" },
        hu: { label: "P\xE9nznem" },
        nl: { label: "Valuta" },
        pl: { label: "Waluta" }
      }
    },
    {
      name: "main_workplace",
      type: "boolean",
      label: "Main workplace",
      required: true,
      defaultValue: true,
      translations: {
        ro: { label: "Loc de munc\u0103 principal" },
        de: { label: "Hauptarbeitsplatz" },
        fr: { label: "Lieu de travail principal" },
        es: { label: "Lugar de trabajo principal" },
        it: { label: "Luogo di lavoro principale" },
        hu: { label: "F\u0151 munkahely" },
        nl: { label: "Hoofdwerkplek" },
        pl: { label: "G\u0142\xF3wne miejsce pracy" }
      }
    },
    {
      name: "dependents",
      type: "integer",
      label: "Persons in care",
      required: true,
      defaultValue: 0,
      translations: {
        ro: { label: "Persoane \xEEn \xEEntre\u021Binere" },
        de: { label: "Unterhaltsberechtigte Personen" },
        fr: { label: "Personnes \xE0 charge" },
        es: { label: "Personas a cargo" },
        it: { label: "Persone a carico" },
        hu: { label: "Eltartottak" },
        nl: { label: "Personen ten laste" },
        pl: { label: "Osoby na utrzymaniu" }
      }
    },
    {
      name: "school_children",
      type: "integer",
      label: "Children in school, claimed here",
      required: true,
      defaultValue: 0,
      translations: {
        ro: { label: "Copii la \u0219coal\u0103, cu deducerea cerut\u0103 aici" },
        de: { label: "Schulkinder, hier geltend gemacht" },
        fr: { label: "Enfants scolaris\xE9s, d\xE9clar\xE9s ici" },
        es: { label: "Hijos escolarizados, solicitados aqu\xED" },
        it: { label: "Figli a scuola, richiesti qui" },
        hu: { label: "Iskol\xE1s gyermekek, itt \xE9rv\xE9nyes\xEDtve" },
        nl: { label: "Schoolgaande kinderen, hier opgegeven" },
        pl: { label: "Dzieci w szkole, zg\u0142oszone tutaj" }
      }
    },
    {
      name: "iban",
      type: "text",
      label: "IBAN",
      translations: {
        ro: { label: "IBAN" },
        de: { label: "IBAN" },
        fr: { label: "IBAN" },
        es: { label: "IBAN" },
        it: { label: "IBAN" },
        hu: { label: "IBAN" },
        nl: { label: "IBAN" },
        pl: { label: "IBAN" }
      }
    },
    {
      name: "bank_name",
      type: "text",
      label: "Bank",
      translations: {
        ro: { label: "Banc\u0103" },
        de: { label: "Bank" },
        fr: { label: "Banque" },
        es: { label: "Banco" },
        it: { label: "Banca" },
        hu: { label: "Bank" },
        nl: { label: "Bank" },
        pl: { label: "Bank" }
      }
    },
    {
      name: "notes",
      type: "textarea",
      label: "Notes",
      translations: {
        ro: { label: "Note" },
        de: { label: "Notizen" },
        fr: { label: "Notes" },
        es: { label: "Notas" },
        it: { label: "Note" },
        hu: { label: "Jegyzetek" },
        nl: { label: "Notities" },
        pl: { label: "Notatki" }
      }
    }
  ],
  relations: [
    {
      name: "employee_private_employee_id",
      type: "m2o",
      field: "employee_id",
      target: "employees",
      targetField: "id",
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
      metadata: {}
    }
  ],
  validation: [
    {
      field: "dependents",
      rule: "range",
      config: { min: 0, max: 30 },
      message: "A number of persons, from 0 to 30."
    },
    {
      field: "school_children",
      rule: "range",
      config: { min: 0, max: 30 },
      message: "A number of persons, from 0 to 30."
    },
    { field: "salary", rule: "min", config: { value: 0 }, message: "A salary is not negative." }
  ]
};

// engine/people.ts
var NOT_IN_A_FILE = ["user_id", "end_date", "status", "avatar_url", "employee_id", "main_workplace"];
var FIELDS = [...employees_default.fields, ...employee_private_default.fields].filter((f) => !NOT_IN_A_FILE.includes(f.name));
var REQUIRED = ["first_name", "last_name", "email", "hire_date"];
var key = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
var COLUMNS = new Map;
for (const f of FIELDS) {
  const names = [f.name, f.name.replace(/_id$/, ""), f.label, ...Object.values(f.translations ?? {}).map((t) => t.label ?? "")];
  for (const n of names)
    if (n && !COLUMNS.has(key(n)))
      COLUMNS.set(key(n), f);
}
function cells(text, separator) {
  const rows = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0;i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"')
        cell += c;
      else if (text[i + 1] === '"')
        cell += text[++i];
      else
        quoted = false;
    } else if (c === '"')
      quoted = true;
    else if (c === separator || c === `
`) {
      rows[rows.length - 1].push(cell.trim());
      cell = "";
      if (c === `
`)
        rows.push([]);
    } else
      cell += c;
  }
  rows[rows.length - 1].push(cell.trim());
  return rows;
}
function choice(f, text) {
  const values = f.options?.values ?? [];
  return values.find((v) => key(v) === key(text) || Object.values(f.translations ?? {}).some((t) => key(t.values?.[v] ?? "") === key(text)));
}
function valueOf(f, text) {
  if (f.type === "date") {
    const [, d, m, y] = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text) ?? [];
    const day = y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : text.slice(0, 10);
    const at = new Date(`${day}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? day : undefined;
  }
  if (f.type === "decimal")
    return /^\d+([.,]\d{1,2})?$/.test(text) ? Number(text.replace(",", ".")) : undefined;
  if (f.type === "integer")
    return /^\d+$/.test(text) ? Number(text) : undefined;
  if (f.type === "enum")
    return choice(f, text);
  return text;
}
function readPeople(text) {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, `
`);
  const head = clean.split(`
`, 1)[0];
  const separator = [";", "\t", ","].reduce((a, b) => head.split(b).length > head.split(a).length ? b : a);
  const [names, ...rows] = cells(clean, separator);
  const columns = names.map((n) => COLUMNS.get(key(n)));
  const problems = names.filter((n, i) => n && !columns[i]).map((n) => `the column "${n}" is not one of an employee's`);
  const found = columns.flatMap((f) => f ? [f.name] : []);
  problems.push(...REQUIRED.filter((r) => !found.includes(r)).map((r) => `the column ${r} is missing`));
  problems.push(...found.filter((n, i) => found.indexOf(n) !== i).map((n) => `two columns are ${n}`));
  if (problems.length)
    return { people: [], problems };
  const people = [];
  for (const [i, row] of rows.entries()) {
    if (!row.some(Boolean))
      continue;
    const line = i + 2;
    const values = {};
    for (const [c, f] of columns.entries()) {
      const cell = row[c] ?? "";
      if (!f || !cell)
        continue;
      const value = valueOf(f, cell);
      if (value === undefined)
        problems.push(`row ${line}: ${f.name} cannot be "${cell}"`);
      else
        values[f.name] = value;
    }
    for (const r of REQUIRED)
      if (!columns.some((f, c) => f?.name === r && row[c]))
        problems.push(`row ${line}: ${r} is empty`);
    people.push({ line, values });
  }
  return { people, problems };
}

// engine/actions.ts
var E = "employees";
var P = "employee_private";
var K = "employment_contracts";
var LIVE = ["active", "suspended"];
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what.replace(" ", "_")}_not_found`, `No such ${what}.`);
  return row;
}
async function records(host, collection, filter, limit = 500) {
  const page = await host.collections.list(collection, { filter, limit, sort: "id", count: "none" });
  return page.records ?? [];
}
function sameTerm(name, asked, held) {
  if ((asked ?? null) === null || (held ?? null) === null)
    return (asked ?? null) === (held ?? null);
  if (typeof asked === "number")
    return asked === Number(held);
  return name === "end_date" ? String(asked) === String(held).slice(0, 10) : asked === held;
}
var PRIVATE = [
  "birth_date",
  "gender",
  "national_id",
  "tax_id",
  "address",
  "salary",
  "currency",
  "iban",
  "bank_name",
  "notes"
];
async function setPrivate(host, employee_id, values) {
  const [row] = await records(host, P, { employee_id }, 1);
  return row ? host.collections.update(P, row.id, values) : host.collections.insert(P, { employee_id, ...values });
}
async function project(host, contract) {
  if (contract.status !== "active")
    return;
  const emp = await load(host, E, contract.employee_id, "employee");
  await host.collections.update(E, emp.id, {
    hire_date: contract.start_date,
    end_date: contract.end_date ?? null,
    probation_end_date: contract.probation_end_date ?? null,
    position_id: contract.position_id ?? emp.position_id ?? null,
    department_id: contract.department_id ?? emp.department_id ?? null,
    ...emp.status === "terminated" && { status: "active" }
  });
  await setPrivate(host, emp.id, { salary: contract.salary ?? null, currency: contract.currency });
}
async function nextNumber(host) {
  const last = await host.collections.list(E, {
    filter: { employee_number: { starts_with: "EMP-" } },
    sort: "employee_number",
    order: "desc",
    limit: 1,
    count: "none"
  });
  const held = Number.parseInt(String(last.records[0]?.employee_number ?? "").slice(4), 10) || 0;
  for (let n = held + 1;; n++) {
    const employee_number = `EMP-${String(n).padStart(6, "0")}`;
    if (!(await records(host, E, { employee_number }, 1)).length)
      return employee_number;
  }
}
var hire = async (input, host) => {
  const { salary_type = "gross", ...all } = input;
  const own = Object.entries(all).filter(([k]) => PRIVATE.includes(k));
  const d = Object.fromEntries(Object.entries(all).filter(([k]) => !PRIVATE.includes(k)));
  const employee_number = d.employee_number ?? await nextNumber(host);
  const emp = await host.collections.insert(E, { ...d, employee_number, status: "active" });
  if (own.length)
    await host.collections.insert(P, { employee_id: emp.id, ...Object.fromEntries(own) });
  if (all.salary != null) {
    await host.collections.insert("salary_history", {
      employee_id: emp.id,
      effective_date: d.hire_date,
      salary: all.salary,
      salary_type,
      ...all.currency !== undefined && { currency: all.currency }
    });
  }
  return emp;
};
var MAX_PEOPLE = 500;
var MAX_PROBLEMS = 50;
var importEmployees = async (input, host) => {
  const d = input;
  if (d.file === undefined === (d.text === undefined)) {
    throw new ActionRefusal(400, "one_source", "Send the employees once: a file's id, or its text.");
  }
  let text = d.text ?? "";
  if (d.file) {
    if (!host.files)
      throw new Error("This engine gives actions no host.files.");
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode((await host.files.read(d.file)).bytes);
    } catch (err) {
      if (!(err instanceof TypeError))
        throw err;
      throw new ActionRefusal(422, "not_utf8", 'This file is not UTF-8 text. Save the sheet as "CSV UTF-8" and try again.');
    }
  }
  const { people, problems } = readPeople(text);
  const refuse = () => {
    if (!problems.length)
      return;
    const more = problems.length > MAX_PROBLEMS ? `; and ${problems.length - MAX_PROBLEMS} more` : "";
    throw new ActionRefusal(422, "invalid_rows", `Nobody was imported: ${problems.slice(0, MAX_PROBLEMS).join("; ")}${more}`);
  };
  refuse();
  if (!people.length)
    throw new ActionRefusal(422, "no_rows", "The file has no employees.");
  if (people.length > MAX_PEOPLE)
    throw new ActionRefusal(422, "too_many_rows", `Import at most ${MAX_PEOPLE} employees at once.`);
  const made = { departments: 0, job_positions: 0 };
  const known = new Map;
  const named = async (collection, field, name, more = {}) => {
    const k = `${collection}:${String(name).toLowerCase()}`;
    let id = known.get(k);
    if (!id) {
      const [held] = await records(host, collection, { [field]: name }, 1);
      if (!held)
        made[collection]++;
      id = String((held ?? await host.collections.insert(collection, { [field]: name, ...more })).id);
      known.set(k, id);
    }
    return id;
  };
  const managers = [];
  for (const { line, values } of people) {
    const before = problems.length;
    const { department_id: department, position_id: position, manager_id: manager, ...own } = values;
    for (const k of ["email", "employee_number"]) {
      if (own[k] !== undefined && (await records(host, E, { [k]: own[k] }, 1)).length) {
        problems.push(`row ${line}: an employee with ${k} ${own[k]} is already recorded`);
      }
    }
    if (problems.length > before)
      continue;
    try {
      const department_id = department && await named("departments", "name", department);
      const position_id = position && await named("job_positions", "title", position, department_id ? { department_id } : {});
      const emp = await hire({ ...own, ...department_id && { department_id }, ...position_id && { position_id } }, host);
      if (manager)
        managers.push({ line, id: String(emp.id), manager: String(manager) });
    } catch (err) {
      const { status, errors, message } = err;
      if (status !== 422)
        throw err;
      const said = errors?.map((e) => `${(e.pointer ?? "").slice(1)}: ${e.detail}`).join(", ");
      problems.push(`row ${line}: ${said || message}`);
    }
  }
  refuse();
  for (const { line, id, manager } of managers) {
    const [held] = await records(host, E, { [manager.includes("@") ? "email" : "employee_number"]: manager }, 1);
    if (!held)
      problems.push(`row ${line}: nobody recorded or in the file is the manager ${manager}`);
    else if (held.id === id)
      problems.push(`row ${line}: an employee is not their own manager`);
    else if (!problems.length)
      await host.collections.update(E, id, { manager_id: held.id });
  }
  refuse();
  return { imported: people.length, departments_added: made.departments, positions_added: made.job_positions };
};
var editEmployee = async (input, host) => {
  const { id, ...d } = input;
  const emp = await load(host, E, id, "employee");
  if (d.manager_id === id)
    throw new ActionRefusal(400, "own_manager", "An employee is not their own manager.");
  if (d.status !== undefined && emp.status === "terminated") {
    throw new ActionRefusal(409, "employee_terminated", "This employee has left. A new contract brings them back.");
  }
  return host.collections.update(E, id, d);
};
var removeEmployee = async (input, host) => {
  const { id } = input;
  await load(host, E, id, "employee");
  if ((await records(host, K, { employee_id: id }, 1)).length) {
    throw new ActionRefusal(409, "has_contract", "This employee has a contract, which is kept. End the employment instead.");
  }
  await host.collections.delete(E, id);
  return { removed: id };
};
var add = (collection) => (input, host) => host.collections.insert(collection, input);
var edit = (collection, what) => async (input, host) => {
  const { id, ...d } = input;
  await load(host, collection, id, what);
  if (d.parent_id === id)
    throw new ActionRefusal(400, "own_parent", "A department is not part of itself.");
  return host.collections.update(collection, id, d);
};
var remove = (collection, what) => async (input, host) => {
  const { id } = input;
  await load(host, collection, id, what);
  await host.collections.delete(collection, id);
  return { removed: id };
};
var terminate = async (input, host) => {
  const { id, end_date, reason } = input;
  const emp = await load(host, E, id, "employee");
  if (emp.status === "terminated")
    throw new ActionRefusal(409, "employee_terminated", "This employee is already terminated.");
  const left = await host.collections.update(E, id, { status: "terminated", end_date }, { expect: { status: [emp.status] } });
  if (reason)
    await setPrivate(host, id, { notes: reason });
  return left;
};
var setSalary = async (input, host) => {
  const { id, ...d } = input;
  await load(host, E, id, "employee");
  if ((await records(host, K, { employee_id: id, status: { in: LIVE } }, 1)).length) {
    throw new ActionRefusal(409, "contract_live", "This employee has an active contract: amend it to change the salary.");
  }
  const [held] = await records(host, P, { employee_id: id }, 1);
  const currency = d.currency ?? held?.currency;
  const pay = { salary: d.salary, ...currency !== undefined && { currency } };
  const row = await host.collections.insert("salary_history", { employee_id: id, ...d, ...pay });
  await setPrivate(host, id, pay);
  return row;
};
var addEmergencyContact = async (input, host) => {
  const { employee_id, ...d } = input;
  await load(host, E, employee_id, "employee");
  if (d.is_primary) {
    for (const c of await records(host, "employee_emergency_contacts", { employee_id, is_primary: true })) {
      await host.collections.update("employee_emergency_contacts", c.id, { is_primary: false });
    }
  }
  return host.collections.insert("employee_emergency_contacts", { employee_id, ...d });
};
var submitReview = async (input, host) => {
  const { id, ...d } = input;
  const review = await load(host, "performance_reviews", id, "review");
  if (review.status !== "pending")
    throw new ActionRefusal(409, "review_not_pending", "Only a pending review can be submitted.");
  return host.collections.update("performance_reviews", id, { ...d, status: "submitted", submitted_at: new Date().toISOString() }, { expect: { status: ["pending"] } });
};
var acknowledgeReview = async (input, host) => {
  const { id } = input;
  const review = await load(host, "performance_reviews", id, "review");
  if (review.status !== "submitted")
    throw new ActionRefusal(409, "review_not_submitted", "Only a submitted review can be acknowledged.");
  return host.collections.update("performance_reviews", id, { status: "acknowledged", acknowledged_at: new Date().toISOString() }, { expect: { status: ["submitted"] } });
};
var signContract = async (input, host) => {
  const d = input;
  if (d.contract_type === "fixed_term" && !d.end_date) {
    throw new ActionRefusal(400, "end_date_required", "A fixed-term contract needs an end date.");
  }
  if (d.end_date && d.end_date < d.start_date) {
    throw new ActionRefusal(400, "end_before_start", "The end date is before the start date.");
  }
  await load(host, E, d.employee_id, "employee");
  if ((await records(host, K, { employee_id: d.employee_id, status: { in: LIVE } }, 1)).length) {
    throw new ActionRefusal(409, "contract_live", "This employee already has an active contract. End it, or amend it.");
  }
  const contract = await host.collections.insert(K, { ...d, status: "active" });
  await project(host, contract);
  return contract;
};
var amendContract = async (input, host) => {
  const { id, amendment_number, effective_date, reason, signed_at, ...terms } = input;
  const contract = await load(host, K, id, "contract");
  if (contract.status === "ended")
    throw new ActionRefusal(409, "contract_ended", "An ended contract cannot be amended.");
  const changes = Object.fromEntries(Object.entries(terms).filter(([k, v]) => !sameTerm(k, v, contract[k])));
  if (!Object.keys(changes).length)
    throw new ActionRefusal(400, "nothing_changed", "An amendment changes at least one term of the contract.");
  await host.collections.insert("contract_amendments", {
    contract_id: id,
    amendment_number,
    effective_date,
    changes,
    ...reason && { reason },
    ...signed_at !== undefined && { signed_at }
  });
  const updated = await host.collections.update(K, id, changes, { expect: { status: [contract.status] } });
  if (changes.salary !== undefined) {
    await host.collections.insert("salary_history", {
      employee_id: contract.employee_id,
      effective_date,
      salary: changes.salary,
      currency: changes.currency ?? contract.currency,
      reason: `Amendment ${amendment_number}${reason ? ` \u2014 ${reason}` : ""}`
    });
  }
  await project(host, updated);
  return updated;
};
var suspendContract = async (input, host) => {
  const { id, ...d } = input;
  const contract = await load(host, K, id, "contract");
  if (contract.status !== "active")
    throw new ActionRefusal(409, "contract_not_active", "Only an active contract can be suspended.");
  await host.collections.update(K, id, { status: "suspended" }, { expect: { status: ["active"] } });
  return host.collections.insert("contract_suspensions", { contract_id: id, ...d });
};
var resumeContract = async (input, host) => {
  const { id, end_date } = input;
  const contract = await load(host, K, id, "contract");
  if (contract.status !== "suspended")
    throw new ActionRefusal(409, "contract_not_suspended", "This contract is not suspended.");
  const page = await host.collections.list("contract_suspensions", { filter: { contract_id: id }, sort: "created_at", order: "desc", limit: 1, count: "none" });
  const [last] = page.records ?? [];
  if (last)
    await host.collections.update("contract_suspensions", last.id, { end_date });
  return host.collections.update(K, id, { status: "active" }, { expect: { status: ["suspended"] } });
};
var endContract = async (input, host) => {
  const { id, ended_at, end_reason_code, notes } = input;
  const contract = await load(host, K, id, "contract");
  if (contract.status === "ended")
    throw new ActionRefusal(409, "contract_ended", "This contract has already ended.");
  const ended = await host.collections.update(K, id, { status: "ended", ended_at, end_date: contract.end_date ?? ended_at, end_reason_code: end_reason_code ?? null, end_notes: notes ?? null }, { expect: { status: [contract.status] } });
  const employee_id = contract.employee_id;
  if (!(await records(host, K, { employee_id, status: { in: LIVE } }, 1)).length) {
    await host.collections.update(E, employee_id, { status: "terminated", end_date: ended_at });
  }
  return ended;
};
var employeesActions = {
  hire,
  importEmployees,
  editEmployee,
  addDepartment: add("departments"),
  editDepartment: edit("departments", "department"),
  addPosition: add("job_positions"),
  editPosition: edit("job_positions", "position"),
  addCycle: add("performance_cycles"),
  editCycle: edit("performance_cycles", "review cycle"),
  removeEmployee,
  removeDepartment: remove("departments", "department"),
  removePosition: remove("job_positions", "position"),
  terminate,
  setSalary,
  addEmergencyContact,
  submitReview,
  acknowledgeReview,
  signContract,
  amendContract,
  suspendContract,
  resumeContract,
  endContract
};

// engine/index.ts
var extension = {
  name: "hr/employees",
  category: "hr",
  mountStrategy: "subapp",
  actions: employeesActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
