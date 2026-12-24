/**
 * The rows an ANSVSA office starts from: the counties, the classes and statuses
 * of the register, the unit types of Annex 9 and the bakery checklist. They came
 * with the engine's built-in template and were lost when it became this
 * extension. The template's example operators, inspections and samples are not
 * here: they were made up.
 */

/** One reference collection. `_key` names a row for the `@key` of later rows; neither is stored. */
export interface Reference {
  collection: string;
  /** The fields that say two rows are the same one. */
  key: string[];
  rows: Record<string, unknown>[];
}

export const REFERENCE: Reference[] = [
  {
    "collection": "ansvsa_counties",
    "key": [
      "name"
    ],
    "rows": [
      {
        "name": "Alba"
      },
      {
        "name": "Arad"
      },
      {
        "name": "Argeș"
      },
      {
        "name": "Bacău"
      },
      {
        "name": "Bihor"
      },
      {
        "name": "Bistrița-Năsăud"
      },
      {
        "name": "Botoșani"
      },
      {
        "name": "Brașov"
      },
      {
        "name": "Brăila"
      },
      {
        "name": "București"
      },
      {
        "name": "Buzău"
      },
      {
        "name": "Caraș-Severin"
      },
      {
        "name": "Călărași"
      },
      {
        "name": "Cluj"
      },
      {
        "name": "Constanța"
      },
      {
        "name": "Covasna"
      },
      {
        "name": "Dâmbovița"
      },
      {
        "name": "Dolj"
      },
      {
        "name": "Galați"
      },
      {
        "name": "Giurgiu"
      },
      {
        "name": "Gorj"
      },
      {
        "name": "Harghita"
      },
      {
        "name": "Hunedoara"
      },
      {
        "name": "Ialomița"
      },
      {
        "name": "Iași"
      },
      {
        "name": "Ilfov"
      },
      {
        "name": "Maramureș"
      },
      {
        "name": "Mehedinți"
      },
      {
        "name": "Mureș"
      },
      {
        "name": "Neamț"
      },
      {
        "name": "Olt"
      },
      {
        "name": "Prahova"
      },
      {
        "name": "Satu Mare"
      },
      {
        "name": "Sălaj"
      },
      {
        "name": "Sibiu"
      },
      {
        "name": "Suceava"
      },
      {
        "name": "Teleorman"
      },
      {
        "name": "Timiș"
      },
      {
        "name": "Tulcea"
      },
      {
        "name": "Vaslui"
      },
      {
        "name": "Vâlcea"
      },
      {
        "name": "Vrancea"
      }
    ]
  },
  {
    "collection": "ansvsa_locality_types",
    "key": [
      "name"
    ],
    "rows": [
      {
        "name": "Municipiu"
      },
      {
        "name": "Oraș"
      },
      {
        "name": "Comună"
      }
    ]
  },
  {
    "collection": "ansvsa_legal_act_types",
    "key": [
      "type_name"
    ],
    "rows": [
      {
        "_key": "ordin",
        "type_name": "Ordin"
      },
      {
        "type_name": "Hotărâre de Guvern"
      }
    ]
  },
  {
    "collection": "ansvsa_legal_acts",
    "key": [
      "act_number",
      "act_date"
    ],
    "rows": [
      {
        "_key": "ord_111",
        "act_type": "@ordin",
        "act_number": "111",
        "act_date": "2008-12-16",
        "act_name": "Ordin ANSVSA privind aprobarea Normei sanitare veterinare și pentru siguranța alimentelor"
      }
    ]
  },
  {
    "collection": "ansvsa_legal_entity_types",
    "key": [
      "name"
    ],
    "rows": [
      {
        "name": "Societate cu răspundere limitată",
        "abbreviation": "SRL"
      },
      {
        "name": "Persoană fizică autorizată",
        "abbreviation": "PFA"
      }
    ]
  },
  {
    "collection": "ansvsa_registered_unit_statuses",
    "key": [
      "status_code"
    ],
    "rows": [
      {
        "status_code": "ACTIV",
        "status_description": "Unitate activă / autorizată"
      },
      {
        "status_code": "SUSPENDAT",
        "status_description": "Activitate suspendată"
      },
      {
        "status_code": "RADIAT",
        "status_description": "Radiat din registru"
      }
    ]
  },
  {
    "collection": "ansvsa_risk_classes",
    "key": [
      "code"
    ],
    "rows": [
      {
        "name": "Risc mic",
        "code": "III",
        "inspection_frequency_months": 24,
        "description": "Unitate cu risc mic"
      },
      {
        "name": "Risc mediu",
        "code": "II",
        "inspection_frequency_months": 12,
        "description": "Unitate cu risc mediu"
      },
      {
        "name": "Risc mare",
        "code": "I",
        "inspection_frequency_months": 6,
        "description": "Unitate cu risc mare"
      }
    ]
  },
  {
    "collection": "ansvsa_control_topics",
    "key": [
      "topic_name"
    ],
    "rows": [
      {
        "topic_name": "Igienă generală",
        "description": "Condiții de igienă a spațiilor și personalului"
      },
      {
        "topic_name": "Plan HACCP",
        "description": "Existența și aplicarea planului HACCP"
      },
      {
        "topic_name": "Trasabilitate",
        "description": "Trasabilitatea produselor și materiilor prime"
      }
    ]
  },
  {
    "collection": "ansvsa_approval_activities",
    "key": [
      "activity_name"
    ],
    "rows": [
      {
        "activity_name": "Procesare carne",
        "description": "Procesare și ambalare produse din carne",
        "legal_act": "@ord_111"
      },
      {
        "activity_name": "Vânzare directă produse primare",
        "description": "Vânzare directă de la producător",
        "legal_act": "@ord_111"
      }
    ]
  },
  {
    "collection": "ansvsa_request_templates",
    "key": [
      "template_name"
    ],
    "rows": [
      {
        "template_name": "autorizare",
        "full_name_ro": "Cerere de autorizare sanitar-veterinară",
        "ordin_group": "Ordin 111/2008",
        "legal_act": "@ord_111",
        "detail_table_name": "ansvsa_req_authorization_details"
      },
      {
        "template_name": "comert",
        "full_name_ro": "Cerere de înregistrare activitate de comerț",
        "ordin_group": "Ordin 111/2008",
        "legal_act": "@ord_111",
        "detail_table_name": "ansvsa_req_commerce_details"
      },
      {
        "template_name": "transport",
        "full_name_ro": "Cerere de autorizare mijloc de transport",
        "ordin_group": "Ordin 111/2008",
        "legal_act": "@ord_111",
        "detail_table_name": "ansvsa_req_transport_details"
      }
    ]
  },
  {
    "collection": "ansvsa_notifiable_diseases",
    "key": [
      "code"
    ],
    "rows": [
      {
        "name": "Pesta porcină africană",
        "code": "PPA",
        "category": "A",
        "species_affected": "Suine",
        "description": "Boală notificabilă cu restricții de mișcare."
      }
    ]
  },
  {
    "collection": "ansvsa_scoring_configs",
    "key": [
      "version_name"
    ],
    "rows": [
      {
        "version_name": "Versiunea 1.0 — Inițial",
        "valid_from": "2025-01-01",
        "points_a": 4,
        "points_ar": 3,
        "points_nc_m": 2,
        "points_nc_s": 1,
        "points_nc_mj": 0,
        "threshold_conform": 90.0,
        "threshold_conform_obs": 75.0,
        "threshold_neconform": 50.0,
        "is_current": true,
        "description": "Configurația inițială a scorului de conformitate ANSVSA."
      }
    ]
  },
  {
    "collection": "ansvsa_unit_types",
    "key": [
      "code"
    ],
    "rows": [
      {
        "_key": "ut_brut",
        "code": "BRUT",
        "name": "Brutărie",
        "subtitle": "Fabricare pâine, produse de panificație proaspete și specialități",
        "annex9_ref": "IV.1",
        "is_active": true
      },
      {
        "code": "MORA",
        "name": "Morărit",
        "subtitle": "Unitate specializată de măcinare a cerealelor",
        "annex9_ref": "III.1",
        "is_active": true
      },
      {
        "code": "MALT",
        "name": "Fabricare malț",
        "subtitle": "Germinare orz și cereale pentru obținerea malțului",
        "annex9_ref": "V.7",
        "is_active": true
      },
      {
        "code": "BERE",
        "name": "Fabricare bere",
        "subtitle": "Unitate de brasaj, fermentare și îmbuteliere bere",
        "annex9_ref": "V.6",
        "is_active": true
      },
      {
        "code": "VIN",
        "name": "Fabricare vin",
        "subtitle": "Unitate de vinificație — vinuri liniștite, spumante, licoroase",
        "annex9_ref": "V.3",
        "is_active": true
      },
      {
        "code": "DIST",
        "name": "Băuturi alcoolice distilate",
        "subtitle": "Distilate din fructe, vin, cereale — țuică, palincă, whisky, gin, vodcă",
        "annex9_ref": "V.1",
        "is_active": true
      },
      {
        "code": "PAST",
        "name": "Paste făinoase",
        "subtitle": "Fabricare macaroane, tăiței, cuscus și produse similare",
        "annex9_ref": "IV.5",
        "is_active": true
      },
      {
        "code": "FRLE",
        "name": "Prelucrare/conservare fructe-legume",
        "subtitle": "Conserve, congelare, uscare, sucuri, gemuri, murături",
        "annex9_ref": "I.8-I.10",
        "is_active": true
      },
      {
        "code": "ULEI",
        "name": "Fabricare uleiuri vegetale",
        "subtitle": "Uleiuri brute (presare mecanică) și uleiuri rafinate",
        "annex9_ref": "II.1, II.3",
        "is_active": true
      },
      {
        "code": "AMBA",
        "name": "Ambalare produse alimentare",
        "subtitle": "Preambalare, re-ambalare și etichetare produse alimentare",
        "annex9_ref": "VI.1",
        "is_active": true
      },
      {
        "code": "DEPA",
        "name": "Depozit alimentar",
        "subtitle": "Depozit produse alimentare de origine non-animală",
        "annex9_ref": "VI.3",
        "is_active": true
      },
      {
        "code": "DEPS",
        "name": "Depozit semințe de consum",
        "subtitle": "Depozitare cereale, semințe oleaginoase și semințe pentru consum",
        "annex9_ref": "VI.2",
        "is_active": true
      },
      {
        "code": "DEPF",
        "name": "Depozit fructe-legume",
        "subtitle": "Depozit ambiant, refrigerat și frigorific CA pentru fructe și legume",
        "annex9_ref": "VI.4",
        "is_active": true
      },
      {
        "code": "REST",
        "name": "Restaurant/bistro/pensiune",
        "subtitle": "Unitate de alimentație publică cu meniu complet",
        "annex9_ref": "Alimentație publică",
        "is_active": true
      },
      {
        "code": "FAST",
        "name": "Fast-food/pizzerie/kebab",
        "subtitle": "Unitate de alimentație publică cu produse prăjite și grill",
        "annex9_ref": "Alimentație publică",
        "is_active": true
      },
      {
        "code": "CATE",
        "name": "Catering/cantină",
        "subtitle": "Alimentație colectivă, cantina școlară/spitalicească/corporativă",
        "annex9_ref": "Alimentație publică",
        "is_active": true
      },
      {
        "code": "AMBU",
        "name": "Alimentație ambulantă",
        "subtitle": "Food truck, stand temporar, chioșc alimentar",
        "annex9_ref": "VI.12",
        "is_active": true
      },
      {
        "code": "SUPE",
        "name": "Supermarket/magazin alimentar",
        "subtitle": "Comercializare cu amănuntul produse alimentare",
        "annex9_ref": "VI.10, VI.5",
        "is_active": true
      },
      {
        "code": "COFE",
        "name": "Cofetărie și patiserie",
        "subtitle": "Produse cu creme, frișcă și produse de patiserie perisabile",
        "annex9_ref": "IV.1",
        "is_active": true
      },
      {
        "code": "CART",
        "name": "Cartofi/chips/snacks",
        "subtitle": "Chips, cartofi prăjiți, piure deshidratat, făină de cartofi",
        "annex9_ref": "I.1-I.5",
        "is_active": true
      },
      {
        "code": "BAUR",
        "name": "Băuturi răcoritoare și ape",
        "subtitle": "Ape minerale, ape de izvor, băuturi răcoritoare nealcoolice",
        "annex9_ref": "V.8",
        "is_active": true
      },
      {
        "code": "CIOC",
        "name": "Ciocolată și produse zaharoase",
        "subtitle": "Ciocolată, praline, bomboane, gumă de mestecat",
        "annex9_ref": "IV.4",
        "is_active": true
      },
      {
        "code": "BISC",
        "name": "Biscuiți/wafers/crackers",
        "subtitle": "Produse de panificație uscate, snacks dulci și sărate",
        "annex9_ref": "IV.2",
        "is_active": true
      },
      {
        "code": "COND",
        "name": "Condimente/sosuri/maioneză",
        "subtitle": "Condimente, sosuri, ketchup, maioneză, muștar, oțet",
        "annex9_ref": "IV.8",
        "is_active": true
      },
      {
        "code": "INGH",
        "name": "Înghețată",
        "subtitle": "Fabricare înghețată pe bază de lapte și non-lactată",
        "annex9_ref": "VI.8",
        "is_active": true
      },
      {
        "code": "CAFE",
        "name": "Cafea și ceai",
        "subtitle": "Prăjire cafea, măcinare, cafea solubilă, ambalare ceai și plante",
        "annex9_ref": "IV.6-IV.7",
        "is_active": true
      },
      {
        "code": "SUGA",
        "name": "Alimente sugari și suplimente",
        "subtitle": "Formule sugari, alimente dietetice, FSMP, suplimente alimentare",
        "annex9_ref": "IV.9-IV.10",
        "is_active": true
      },
      {
        "code": "BAR",
        "name": "Bar/cafenea/ceainărie",
        "subtitle": "Bar, cafenea, ceainărie, stand gogoși, floricele, sucuri",
        "annex9_ref": "VI.12",
        "is_active": true
      },
      {
        "code": "PIAT",
        "name": "Piața agroalimentară",
        "subtitle": "Piața agroalimentară și piața angro de legume-fructe",
        "annex9_ref": "VI.9",
        "is_active": true
      },
      {
        "code": "CIDRU",
        "name": "Cidru/mied/băuturi fermentate",
        "subtitle": "Cidru, mied, vermut și alte băuturi fermentate nondistilate",
        "annex9_ref": "V.4-V.5",
        "is_active": true
      },
      {
        "code": "CEMD",
        "name": "Cereale mic dejun",
        "subtitle": "Corn flakes, granola, muesli, extrudate, premixuri panificație",
        "annex9_ref": "III.4-III.5",
        "is_active": true
      },
      {
        "code": "TRAN",
        "name": "Transport alimente",
        "subtitle": "Mijloace de transport produse alimentare de origine non-animală",
        "annex9_ref": "VI.7",
        "is_active": true
      },
      {
        "code": "MARG",
        "name": "Margarină și grăsimi",
        "subtitle": "Margarină, grăsimi tartinabile, grăsimi de gătit combinate",
        "annex9_ref": "II.5-II.7",
        "is_active": true
      },
      {
        "code": "AMID",
        "name": "Amidon/glucoză/gluten",
        "subtitle": "Amidon alimentar, glucoză, maltoză, sirop glucoză, gluten vital",
        "annex9_ref": "III.6-III.8",
        "is_active": true
      },
      {
        "code": "CIUP",
        "name": "Ciuperci",
        "subtitle": "Producție, procesare și comercializare ciuperci cultivate și sălbatice",
        "annex9_ref": "IV.13",
        "is_active": true
      }
    ]
  },
  {
    "collection": "ansvsa_checklist_sections",
    "key": [
      "unit_type",
      "title"
    ],
    "rows": [
      {
        "_key": "BRUT_S1",
        "unit_type": "@ut_brut",
        "title": "1. DOCUMENTAȚIE ȘI AUTORIZARE",
        "order_index": 1
      },
      {
        "_key": "BRUT_S2",
        "unit_type": "@ut_brut",
        "title": "2. SPAȚII, FLUXURI ȘI DOTĂRI",
        "order_index": 2
      },
      {
        "_key": "BRUT_S3",
        "unit_type": "@ut_brut",
        "title": "3. ECHIPAMENTE ȘI DOTĂRI TEHNICE",
        "order_index": 3
      },
      {
        "_key": "BRUT_S4",
        "unit_type": "@ut_brut",
        "title": "4. MATERII PRIME ȘI RECEPȚIE",
        "order_index": 4
      },
      {
        "_key": "BRUT_S5",
        "unit_type": "@ut_brut",
        "title": "5. PROCESUL DE PRODUCȚIE",
        "order_index": 5
      },
      {
        "_key": "BRUT_S6",
        "unit_type": "@ut_brut",
        "title": "6. IGIENA PERSONALULUI",
        "order_index": 6
      },
      {
        "_key": "BRUT_S7",
        "unit_type": "@ut_brut",
        "title": "7. PRODUSE FINITE, ETICHETARE ȘI DEPOZITARE",
        "order_index": 7
      },
      {
        "_key": "BRUT_S8",
        "unit_type": "@ut_brut",
        "title": "8. CURĂȚENIE, DDD ȘI AUTOCONTROL",
        "order_index": 8
      }
    ]
  },
  {
    "collection": "ansvsa_checklist_items",
    "key": [
      "code"
    ],
    "rows": [
      {
        "code": "BRUT-01-01",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S1",
        "requirement": "Autorizație sanitară-veterinară în vigoare, afișată vizibil, concordantă cu activitățile desfășurate",
        "guide_note": "Nr., data, activitățile autorizate vs. activitățile găsite în teren. Sortimentele fabricate trebuie să fie acoperite de autorizație.",
        "nc_severity": "Mj",
        "order_index": 1,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-01-02",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S1",
        "requirement": "Plan HACCP elaborat, actualizat și implementat efectiv; CCP-urile specifice brutăriei identificate",
        "guide_note": "CCP-uri obligatorii: temperatura de coacere (min. 90°C centru produs), recepția făinii, igienizare. Verifică înregistrările de monitorizare — completate, semnate, fără lacune sistematice.",
        "nc_severity": "S",
        "order_index": 2,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-01-05",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S1",
        "requirement": "Contract DDD valid cu firmă autorizată ANSVSA; buletine de tratament recente; harta capcanelor",
        "guide_note": "Firma autorizată ANSVSA, valabilitatea contractului, tipurile de tratamente, ultimele buletine și harta fizică a capcanelor.",
        "nc_severity": "S",
        "order_index": 5,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-02-01",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S2",
        "requirement": "Starea clădirii: pereți, tavane, podele impermeabile, fără fisuri, igrasie sau mucegai vizibil",
        "guide_note": "Inspecție pe zone: recepție MP, sală producție, sală coacere, depozit PF. Consemnează deficiențele concrete pe zone.",
        "nc_severity": "M",
        "order_index": 1,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-02-02",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S2",
        "requirement": "Flux tehnologic: principiul marșului înainte respectat — fără încrucișări fluxuri murdare/curate",
        "guide_note": "MP brută → preparare → coacere → răcire → expediere. Încrucișările de fluxuri = risc contaminare încrucișată.",
        "nc_severity": "S",
        "order_index": 2,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-03-02",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S3",
        "requirement": "Termometru de sondă calibrat (buletin de calibrare valabil) disponibil în producție — esențial pentru monitorizarea CCP",
        "guide_note": "Fără termometru calibrat = imposibil de monitorizat CCP temperatura de coacere.",
        "nc_severity": "Mj",
        "order_index": 2,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-04-03",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S4",
        "requirement": "Depozitare făină: uscată (<65% HR), pe rafturi/paleți, FIFO respectat, separată STRICT de substanțele de curățenie",
        "guide_note": "Substanțe de curățenie depozitate cu alimentele = NECONFORMITATE MAJORĂ.",
        "nc_severity": "Mj",
        "order_index": 3,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-05-01",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S5",
        "requirement": "Temperatura de coacere — CCP: min. 90°C în centrul produsului; verificată cu termometrul de sondă; înregistrată per lot",
        "guide_note": "Temperatura în CENTRUL produsului, nu la suprafață. Înregistrările disponibile și semnate pentru ultimele loturi.",
        "nc_severity": "Mj",
        "order_index": 1,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-05-05",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S5",
        "requirement": "Management alergeni: separare strictă linie cu gluten față de linia fără gluten (dacă se fabrică ambele categorii)",
        "guide_note": "Produse fără gluten: analize de verificare (< 20 mg/kg — Reg. CE 41/2009). Linie separată sau curățare validată cu analize.",
        "nc_severity": "Mj",
        "order_index": 5,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-06-01",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S6",
        "requirement": "Fișe de aptitudine medicală valabile pentru tot personalul din producție și depozitare",
        "guide_note": "Data ultimului examen medical per angajat. Fără personal fără aviz medical în producție = NECONFORMITATE MAJORĂ.",
        "nc_severity": "Mj",
        "order_index": 1,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-07-02",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S7",
        "requirement": "Etichetare conformă Reg. 1169/2011: GLUTEN evidențiat tipografic (alergen major); toate informațiile obligatorii prezente",
        "guide_note": "Gluten = alergen major obligatoriu declarat și evidențiat. Verifică: denumire, ingrediente, gramaj, termen, producător, lot.",
        "nc_severity": "Mj",
        "order_index": 2,
        "is_active": true,
        "valid_from": "2025-01-01"
      },
      {
        "code": "BRUT-08-03",
        "unit_type": "@ut_brut",
        "section": "@BRUT_S8",
        "requirement": "Harta capcanelor DDD corelată cu capcanele fizice; fără semne de infestare activă în producție sau depozite",
        "guide_note": "Excremente de rozătoare, insecte vii în zone de producție sau produse finite = NECONFORMITATE MAJORĂ.",
        "nc_severity": "Mj",
        "order_index": 3,
        "is_active": true,
        "valid_from": "2025-01-01"
      }
    ]
  }
];
