// @bun
// engine/reference.ts
var REFERENCE = [
  {
    collection: "ansvsa_counties",
    key: [
      "name"
    ],
    rows: [
      {
        name: "Alba"
      },
      {
        name: "Arad"
      },
      {
        name: "Arge\u0219"
      },
      {
        name: "Bac\u0103u"
      },
      {
        name: "Bihor"
      },
      {
        name: "Bistri\u021Ba-N\u0103s\u0103ud"
      },
      {
        name: "Boto\u0219ani"
      },
      {
        name: "Bra\u0219ov"
      },
      {
        name: "Br\u0103ila"
      },
      {
        name: "Bucure\u0219ti"
      },
      {
        name: "Buz\u0103u"
      },
      {
        name: "Cara\u0219-Severin"
      },
      {
        name: "C\u0103l\u0103ra\u0219i"
      },
      {
        name: "Cluj"
      },
      {
        name: "Constan\u021Ba"
      },
      {
        name: "Covasna"
      },
      {
        name: "D\xE2mbovi\u021Ba"
      },
      {
        name: "Dolj"
      },
      {
        name: "Gala\u021Bi"
      },
      {
        name: "Giurgiu"
      },
      {
        name: "Gorj"
      },
      {
        name: "Harghita"
      },
      {
        name: "Hunedoara"
      },
      {
        name: "Ialomi\u021Ba"
      },
      {
        name: "Ia\u0219i"
      },
      {
        name: "Ilfov"
      },
      {
        name: "Maramure\u0219"
      },
      {
        name: "Mehedin\u021Bi"
      },
      {
        name: "Mure\u0219"
      },
      {
        name: "Neam\u021B"
      },
      {
        name: "Olt"
      },
      {
        name: "Prahova"
      },
      {
        name: "Satu Mare"
      },
      {
        name: "S\u0103laj"
      },
      {
        name: "Sibiu"
      },
      {
        name: "Suceava"
      },
      {
        name: "Teleorman"
      },
      {
        name: "Timi\u0219"
      },
      {
        name: "Tulcea"
      },
      {
        name: "Vaslui"
      },
      {
        name: "V\xE2lcea"
      },
      {
        name: "Vrancea"
      }
    ]
  },
  {
    collection: "ansvsa_locality_types",
    key: [
      "name"
    ],
    rows: [
      {
        name: "Municipiu"
      },
      {
        name: "Ora\u0219"
      },
      {
        name: "Comun\u0103"
      }
    ]
  },
  {
    collection: "ansvsa_legal_act_types",
    key: [
      "type_name"
    ],
    rows: [
      {
        _key: "ordin",
        type_name: "Ordin"
      },
      {
        type_name: "Hot\u0103r\xE2re de Guvern"
      }
    ]
  },
  {
    collection: "ansvsa_legal_acts",
    key: [
      "act_number",
      "act_date"
    ],
    rows: [
      {
        _key: "ord_111",
        act_type: "@ordin",
        act_number: "111",
        act_date: "2008-12-16",
        act_name: "Ordin ANSVSA privind aprobarea Normei sanitare veterinare \u0219i pentru siguran\u021Ba alimentelor"
      }
    ]
  },
  {
    collection: "ansvsa_legal_entity_types",
    key: [
      "name"
    ],
    rows: [
      {
        name: "Societate cu r\u0103spundere limitat\u0103",
        abbreviation: "SRL"
      },
      {
        name: "Persoan\u0103 fizic\u0103 autorizat\u0103",
        abbreviation: "PFA"
      }
    ]
  },
  {
    collection: "ansvsa_registered_unit_statuses",
    key: [
      "status_code"
    ],
    rows: [
      {
        status_code: "ACTIV",
        status_description: "Unitate activ\u0103 / autorizat\u0103"
      },
      {
        status_code: "SUSPENDAT",
        status_description: "Activitate suspendat\u0103"
      },
      {
        status_code: "RADIAT",
        status_description: "Radiat din registru"
      }
    ]
  },
  {
    collection: "ansvsa_risk_classes",
    key: [
      "code"
    ],
    rows: [
      {
        name: "Risc mic",
        code: "III",
        inspection_frequency_months: 24,
        description: "Unitate cu risc mic"
      },
      {
        name: "Risc mediu",
        code: "II",
        inspection_frequency_months: 12,
        description: "Unitate cu risc mediu"
      },
      {
        name: "Risc mare",
        code: "I",
        inspection_frequency_months: 6,
        description: "Unitate cu risc mare"
      }
    ]
  },
  {
    collection: "ansvsa_control_topics",
    key: [
      "topic_name"
    ],
    rows: [
      {
        topic_name: "Igien\u0103 general\u0103",
        description: "Condi\u021Bii de igien\u0103 a spa\u021Biilor \u0219i personalului"
      },
      {
        topic_name: "Plan HACCP",
        description: "Existen\u021Ba \u0219i aplicarea planului HACCP"
      },
      {
        topic_name: "Trasabilitate",
        description: "Trasabilitatea produselor \u0219i materiilor prime"
      }
    ]
  },
  {
    collection: "ansvsa_approval_activities",
    key: [
      "activity_name"
    ],
    rows: [
      {
        activity_name: "Procesare carne",
        description: "Procesare \u0219i ambalare produse din carne",
        legal_act: "@ord_111"
      },
      {
        activity_name: "V\xE2nzare direct\u0103 produse primare",
        description: "V\xE2nzare direct\u0103 de la produc\u0103tor",
        legal_act: "@ord_111"
      }
    ]
  },
  {
    collection: "ansvsa_request_templates",
    key: [
      "template_name"
    ],
    rows: [
      {
        template_name: "autorizare",
        full_name_ro: "Cerere de autorizare sanitar-veterinar\u0103",
        ordin_group: "Ordin 111/2008",
        legal_act: "@ord_111",
        detail_table_name: "ansvsa_req_authorization_details"
      },
      {
        template_name: "comert",
        full_name_ro: "Cerere de \xEEnregistrare activitate de comer\u021B",
        ordin_group: "Ordin 111/2008",
        legal_act: "@ord_111",
        detail_table_name: "ansvsa_req_commerce_details"
      },
      {
        template_name: "transport",
        full_name_ro: "Cerere de autorizare mijloc de transport",
        ordin_group: "Ordin 111/2008",
        legal_act: "@ord_111",
        detail_table_name: "ansvsa_req_transport_details"
      }
    ]
  },
  {
    collection: "ansvsa_notifiable_diseases",
    key: [
      "code"
    ],
    rows: [
      {
        name: "Pesta porcin\u0103 african\u0103",
        code: "PPA",
        category: "A",
        species_affected: "Suine",
        description: "Boal\u0103 notificabil\u0103 cu restric\u021Bii de mi\u0219care."
      }
    ]
  },
  {
    collection: "ansvsa_scoring_configs",
    key: [
      "version_name"
    ],
    rows: [
      {
        version_name: "Versiunea 1.0 \u2014 Ini\u021Bial",
        valid_from: "2025-01-01",
        points_a: 4,
        points_ar: 3,
        points_nc_m: 2,
        points_nc_s: 1,
        points_nc_mj: 0,
        threshold_conform: 90,
        threshold_conform_obs: 75,
        threshold_neconform: 50,
        is_current: true,
        description: "Configura\u021Bia ini\u021Bial\u0103 a scorului de conformitate ANSVSA."
      }
    ]
  },
  {
    collection: "ansvsa_unit_types",
    key: [
      "code"
    ],
    rows: [
      {
        _key: "ut_brut",
        code: "BRUT",
        name: "Brut\u0103rie",
        subtitle: "Fabricare p\xE2ine, produse de panifica\u021Bie proaspete \u0219i specialit\u0103\u021Bi",
        annex9_ref: "IV.1",
        is_active: true
      },
      {
        code: "MORA",
        name: "Mor\u0103rit",
        subtitle: "Unitate specializat\u0103 de m\u0103cinare a cerealelor",
        annex9_ref: "III.1",
        is_active: true
      },
      {
        code: "MALT",
        name: "Fabricare mal\u021B",
        subtitle: "Germinare orz \u0219i cereale pentru ob\u021Binerea mal\u021Bului",
        annex9_ref: "V.7",
        is_active: true
      },
      {
        code: "BERE",
        name: "Fabricare bere",
        subtitle: "Unitate de brasaj, fermentare \u0219i \xEEmbuteliere bere",
        annex9_ref: "V.6",
        is_active: true
      },
      {
        code: "VIN",
        name: "Fabricare vin",
        subtitle: "Unitate de vinifica\u021Bie \u2014 vinuri lini\u0219tite, spumante, licoroase",
        annex9_ref: "V.3",
        is_active: true
      },
      {
        code: "DIST",
        name: "B\u0103uturi alcoolice distilate",
        subtitle: "Distilate din fructe, vin, cereale \u2014 \u021Buic\u0103, palinc\u0103, whisky, gin, vodc\u0103",
        annex9_ref: "V.1",
        is_active: true
      },
      {
        code: "PAST",
        name: "Paste f\u0103inoase",
        subtitle: "Fabricare macaroane, t\u0103i\u021Bei, cuscus \u0219i produse similare",
        annex9_ref: "IV.5",
        is_active: true
      },
      {
        code: "FRLE",
        name: "Prelucrare/conservare fructe-legume",
        subtitle: "Conserve, congelare, uscare, sucuri, gemuri, mur\u0103turi",
        annex9_ref: "I.8-I.10",
        is_active: true
      },
      {
        code: "ULEI",
        name: "Fabricare uleiuri vegetale",
        subtitle: "Uleiuri brute (presare mecanic\u0103) \u0219i uleiuri rafinate",
        annex9_ref: "II.1, II.3",
        is_active: true
      },
      {
        code: "AMBA",
        name: "Ambalare produse alimentare",
        subtitle: "Preambalare, re-ambalare \u0219i etichetare produse alimentare",
        annex9_ref: "VI.1",
        is_active: true
      },
      {
        code: "DEPA",
        name: "Depozit alimentar",
        subtitle: "Depozit produse alimentare de origine non-animal\u0103",
        annex9_ref: "VI.3",
        is_active: true
      },
      {
        code: "DEPS",
        name: "Depozit semin\u021Be de consum",
        subtitle: "Depozitare cereale, semin\u021Be oleaginoase \u0219i semin\u021Be pentru consum",
        annex9_ref: "VI.2",
        is_active: true
      },
      {
        code: "DEPF",
        name: "Depozit fructe-legume",
        subtitle: "Depozit ambiant, refrigerat \u0219i frigorific CA pentru fructe \u0219i legume",
        annex9_ref: "VI.4",
        is_active: true
      },
      {
        code: "REST",
        name: "Restaurant/bistro/pensiune",
        subtitle: "Unitate de alimenta\u021Bie public\u0103 cu meniu complet",
        annex9_ref: "Alimenta\u021Bie public\u0103",
        is_active: true
      },
      {
        code: "FAST",
        name: "Fast-food/pizzerie/kebab",
        subtitle: "Unitate de alimenta\u021Bie public\u0103 cu produse pr\u0103jite \u0219i grill",
        annex9_ref: "Alimenta\u021Bie public\u0103",
        is_active: true
      },
      {
        code: "CATE",
        name: "Catering/cantin\u0103",
        subtitle: "Alimenta\u021Bie colectiv\u0103, cantina \u0219colar\u0103/spitaliceasc\u0103/corporativ\u0103",
        annex9_ref: "Alimenta\u021Bie public\u0103",
        is_active: true
      },
      {
        code: "AMBU",
        name: "Alimenta\u021Bie ambulant\u0103",
        subtitle: "Food truck, stand temporar, chio\u0219c alimentar",
        annex9_ref: "VI.12",
        is_active: true
      },
      {
        code: "SUPE",
        name: "Supermarket/magazin alimentar",
        subtitle: "Comercializare cu am\u0103nuntul produse alimentare",
        annex9_ref: "VI.10, VI.5",
        is_active: true
      },
      {
        code: "COFE",
        name: "Cofet\u0103rie \u0219i patiserie",
        subtitle: "Produse cu creme, fri\u0219c\u0103 \u0219i produse de patiserie perisabile",
        annex9_ref: "IV.1",
        is_active: true
      },
      {
        code: "CART",
        name: "Cartofi/chips/snacks",
        subtitle: "Chips, cartofi pr\u0103ji\u021Bi, piure deshidratat, f\u0103in\u0103 de cartofi",
        annex9_ref: "I.1-I.5",
        is_active: true
      },
      {
        code: "BAUR",
        name: "B\u0103uturi r\u0103coritoare \u0219i ape",
        subtitle: "Ape minerale, ape de izvor, b\u0103uturi r\u0103coritoare nealcoolice",
        annex9_ref: "V.8",
        is_active: true
      },
      {
        code: "CIOC",
        name: "Ciocolat\u0103 \u0219i produse zaharoase",
        subtitle: "Ciocolat\u0103, praline, bomboane, gum\u0103 de mestecat",
        annex9_ref: "IV.4",
        is_active: true
      },
      {
        code: "BISC",
        name: "Biscui\u021Bi/wafers/crackers",
        subtitle: "Produse de panifica\u021Bie uscate, snacks dulci \u0219i s\u0103rate",
        annex9_ref: "IV.2",
        is_active: true
      },
      {
        code: "COND",
        name: "Condimente/sosuri/maionez\u0103",
        subtitle: "Condimente, sosuri, ketchup, maionez\u0103, mu\u0219tar, o\u021Bet",
        annex9_ref: "IV.8",
        is_active: true
      },
      {
        code: "INGH",
        name: "\xCEnghe\u021Bat\u0103",
        subtitle: "Fabricare \xEEnghe\u021Bat\u0103 pe baz\u0103 de lapte \u0219i non-lactat\u0103",
        annex9_ref: "VI.8",
        is_active: true
      },
      {
        code: "CAFE",
        name: "Cafea \u0219i ceai",
        subtitle: "Pr\u0103jire cafea, m\u0103cinare, cafea solubil\u0103, ambalare ceai \u0219i plante",
        annex9_ref: "IV.6-IV.7",
        is_active: true
      },
      {
        code: "SUGA",
        name: "Alimente sugari \u0219i suplimente",
        subtitle: "Formule sugari, alimente dietetice, FSMP, suplimente alimentare",
        annex9_ref: "IV.9-IV.10",
        is_active: true
      },
      {
        code: "BAR",
        name: "Bar/cafenea/ceain\u0103rie",
        subtitle: "Bar, cafenea, ceain\u0103rie, stand gogo\u0219i, floricele, sucuri",
        annex9_ref: "VI.12",
        is_active: true
      },
      {
        code: "PIAT",
        name: "Pia\u021Ba agroalimentar\u0103",
        subtitle: "Pia\u021Ba agroalimentar\u0103 \u0219i pia\u021Ba angro de legume-fructe",
        annex9_ref: "VI.9",
        is_active: true
      },
      {
        code: "CIDRU",
        name: "Cidru/mied/b\u0103uturi fermentate",
        subtitle: "Cidru, mied, vermut \u0219i alte b\u0103uturi fermentate nondistilate",
        annex9_ref: "V.4-V.5",
        is_active: true
      },
      {
        code: "CEMD",
        name: "Cereale mic dejun",
        subtitle: "Corn flakes, granola, muesli, extrudate, premixuri panifica\u021Bie",
        annex9_ref: "III.4-III.5",
        is_active: true
      },
      {
        code: "TRAN",
        name: "Transport alimente",
        subtitle: "Mijloace de transport produse alimentare de origine non-animal\u0103",
        annex9_ref: "VI.7",
        is_active: true
      },
      {
        code: "MARG",
        name: "Margarin\u0103 \u0219i gr\u0103simi",
        subtitle: "Margarin\u0103, gr\u0103simi tartinabile, gr\u0103simi de g\u0103tit combinate",
        annex9_ref: "II.5-II.7",
        is_active: true
      },
      {
        code: "AMID",
        name: "Amidon/glucoz\u0103/gluten",
        subtitle: "Amidon alimentar, glucoz\u0103, maltoz\u0103, sirop glucoz\u0103, gluten vital",
        annex9_ref: "III.6-III.8",
        is_active: true
      },
      {
        code: "CIUP",
        name: "Ciuperci",
        subtitle: "Produc\u021Bie, procesare \u0219i comercializare ciuperci cultivate \u0219i s\u0103lbatice",
        annex9_ref: "IV.13",
        is_active: true
      }
    ]
  },
  {
    collection: "ansvsa_checklist_sections",
    key: [
      "unit_type",
      "title"
    ],
    rows: [
      {
        _key: "BRUT_S1",
        unit_type: "@ut_brut",
        title: "1. DOCUMENTA\u021AIE \u0218I AUTORIZARE",
        order_index: 1
      },
      {
        _key: "BRUT_S2",
        unit_type: "@ut_brut",
        title: "2. SPA\u021AII, FLUXURI \u0218I DOT\u0102RI",
        order_index: 2
      },
      {
        _key: "BRUT_S3",
        unit_type: "@ut_brut",
        title: "3. ECHIPAMENTE \u0218I DOT\u0102RI TEHNICE",
        order_index: 3
      },
      {
        _key: "BRUT_S4",
        unit_type: "@ut_brut",
        title: "4. MATERII PRIME \u0218I RECEP\u021AIE",
        order_index: 4
      },
      {
        _key: "BRUT_S5",
        unit_type: "@ut_brut",
        title: "5. PROCESUL DE PRODUC\u021AIE",
        order_index: 5
      },
      {
        _key: "BRUT_S6",
        unit_type: "@ut_brut",
        title: "6. IGIENA PERSONALULUI",
        order_index: 6
      },
      {
        _key: "BRUT_S7",
        unit_type: "@ut_brut",
        title: "7. PRODUSE FINITE, ETICHETARE \u0218I DEPOZITARE",
        order_index: 7
      },
      {
        _key: "BRUT_S8",
        unit_type: "@ut_brut",
        title: "8. CUR\u0102\u021AENIE, DDD \u0218I AUTOCONTROL",
        order_index: 8
      }
    ]
  },
  {
    collection: "ansvsa_checklist_items",
    key: [
      "code"
    ],
    rows: [
      {
        code: "BRUT-01-01",
        unit_type: "@ut_brut",
        section: "@BRUT_S1",
        requirement: "Autoriza\u021Bie sanitar\u0103-veterinar\u0103 \xEEn vigoare, afi\u0219at\u0103 vizibil, concordant\u0103 cu activit\u0103\u021Bile desf\u0103\u0219urate",
        guide_note: "Nr., data, activit\u0103\u021Bile autorizate vs. activit\u0103\u021Bile g\u0103site \xEEn teren. Sortimentele fabricate trebuie s\u0103 fie acoperite de autoriza\u021Bie.",
        nc_severity: "Mj",
        order_index: 1,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-01-02",
        unit_type: "@ut_brut",
        section: "@BRUT_S1",
        requirement: "Plan HACCP elaborat, actualizat \u0219i implementat efectiv; CCP-urile specifice brut\u0103riei identificate",
        guide_note: "CCP-uri obligatorii: temperatura de coacere (min. 90\xB0C centru produs), recep\u021Bia f\u0103inii, igienizare. Verific\u0103 \xEEnregistr\u0103rile de monitorizare \u2014 completate, semnate, f\u0103r\u0103 lacune sistematice.",
        nc_severity: "S",
        order_index: 2,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-01-05",
        unit_type: "@ut_brut",
        section: "@BRUT_S1",
        requirement: "Contract DDD valid cu firm\u0103 autorizat\u0103 ANSVSA; buletine de tratament recente; harta capcanelor",
        guide_note: "Firma autorizat\u0103 ANSVSA, valabilitatea contractului, tipurile de tratamente, ultimele buletine \u0219i harta fizic\u0103 a capcanelor.",
        nc_severity: "S",
        order_index: 5,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-02-01",
        unit_type: "@ut_brut",
        section: "@BRUT_S2",
        requirement: "Starea cl\u0103dirii: pere\u021Bi, tavane, podele impermeabile, f\u0103r\u0103 fisuri, igrasie sau mucegai vizibil",
        guide_note: "Inspec\u021Bie pe zone: recep\u021Bie MP, sal\u0103 produc\u021Bie, sal\u0103 coacere, depozit PF. Consemneaz\u0103 deficien\u021Bele concrete pe zone.",
        nc_severity: "M",
        order_index: 1,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-02-02",
        unit_type: "@ut_brut",
        section: "@BRUT_S2",
        requirement: "Flux tehnologic: principiul mar\u0219ului \xEEnainte respectat \u2014 f\u0103r\u0103 \xEEncruci\u0219\u0103ri fluxuri murdare/curate",
        guide_note: "MP brut\u0103 \u2192 preparare \u2192 coacere \u2192 r\u0103cire \u2192 expediere. \xCEncruci\u0219\u0103rile de fluxuri = risc contaminare \xEEncruci\u0219at\u0103.",
        nc_severity: "S",
        order_index: 2,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-03-02",
        unit_type: "@ut_brut",
        section: "@BRUT_S3",
        requirement: "Termometru de sond\u0103 calibrat (buletin de calibrare valabil) disponibil \xEEn produc\u021Bie \u2014 esen\u021Bial pentru monitorizarea CCP",
        guide_note: "F\u0103r\u0103 termometru calibrat = imposibil de monitorizat CCP temperatura de coacere.",
        nc_severity: "Mj",
        order_index: 2,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-04-03",
        unit_type: "@ut_brut",
        section: "@BRUT_S4",
        requirement: "Depozitare f\u0103in\u0103: uscat\u0103 (<65% HR), pe rafturi/pale\u021Bi, FIFO respectat, separat\u0103 STRICT de substan\u021Bele de cur\u0103\u021Benie",
        guide_note: "Substan\u021Be de cur\u0103\u021Benie depozitate cu alimentele = NECONFORMITATE MAJOR\u0102.",
        nc_severity: "Mj",
        order_index: 3,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-05-01",
        unit_type: "@ut_brut",
        section: "@BRUT_S5",
        requirement: "Temperatura de coacere \u2014 CCP: min. 90\xB0C \xEEn centrul produsului; verificat\u0103 cu termometrul de sond\u0103; \xEEnregistrat\u0103 per lot",
        guide_note: "Temperatura \xEEn CENTRUL produsului, nu la suprafa\u021B\u0103. \xCEnregistr\u0103rile disponibile \u0219i semnate pentru ultimele loturi.",
        nc_severity: "Mj",
        order_index: 1,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-05-05",
        unit_type: "@ut_brut",
        section: "@BRUT_S5",
        requirement: "Management alergeni: separare strict\u0103 linie cu gluten fa\u021B\u0103 de linia f\u0103r\u0103 gluten (dac\u0103 se fabric\u0103 ambele categorii)",
        guide_note: "Produse f\u0103r\u0103 gluten: analize de verificare (< 20 mg/kg \u2014 Reg. CE 41/2009). Linie separat\u0103 sau cur\u0103\u021Bare validat\u0103 cu analize.",
        nc_severity: "Mj",
        order_index: 5,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-06-01",
        unit_type: "@ut_brut",
        section: "@BRUT_S6",
        requirement: "Fi\u0219e de aptitudine medical\u0103 valabile pentru tot personalul din produc\u021Bie \u0219i depozitare",
        guide_note: "Data ultimului examen medical per angajat. F\u0103r\u0103 personal f\u0103r\u0103 aviz medical \xEEn produc\u021Bie = NECONFORMITATE MAJOR\u0102.",
        nc_severity: "Mj",
        order_index: 1,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-07-02",
        unit_type: "@ut_brut",
        section: "@BRUT_S7",
        requirement: "Etichetare conform\u0103 Reg. 1169/2011: GLUTEN eviden\u021Biat tipografic (alergen major); toate informa\u021Biile obligatorii prezente",
        guide_note: "Gluten = alergen major obligatoriu declarat \u0219i eviden\u021Biat. Verific\u0103: denumire, ingrediente, gramaj, termen, produc\u0103tor, lot.",
        nc_severity: "Mj",
        order_index: 2,
        is_active: true,
        valid_from: "2025-01-01"
      },
      {
        code: "BRUT-08-03",
        unit_type: "@ut_brut",
        section: "@BRUT_S8",
        requirement: "Harta capcanelor DDD corelat\u0103 cu capcanele fizice; f\u0103r\u0103 semne de infestare activ\u0103 \xEEn produc\u021Bie sau depozite",
        guide_note: "Excremente de roz\u0103toare, insecte vii \xEEn zone de produc\u021Bie sau produse finite = NECONFORMITATE MAJOR\u0102.",
        nc_severity: "Mj",
        order_index: 3,
        is_active: true,
        valid_from: "2025-01-01"
      }
    ]
  }
];

// engine/actions.ts
var keyOf = (row, key) => JSON.stringify(key.map((k) => String(row[k]).replace(/^(\d{4}-\d\d-\d\d)T.*/, "$1")));
async function stored(host, collection, key, rows) {
  const found = new Map;
  const page = await host.collections.list(collection, {
    filter: { [key[0]]: { in: [...new Set(rows.map((r) => r[key[0]]))] } },
    limit: 500,
    sort: "id",
    count: "none"
  });
  for (const row of page.records ?? [])
    found.set(keyOf(row, key), row.id);
  return found;
}
var seed = async (_input, host) => {
  const ids = new Map;
  let created = 0;
  let kept = 0;
  for (const { collection, key, rows } of REFERENCE) {
    const named = rows.map(({ _key, ...row }) => ({
      name: _key,
      row: Object.fromEntries(Object.entries(row).map(([k, v]) => [
        k,
        typeof v === "string" && v.startsWith("@") ? ids.get(v.slice(1)) : v
      ]))
    }));
    const have = await stored(host, collection, key, named.map((n) => n.row));
    for (const { name, row } of named) {
      let id = have.get(keyOf(row, key));
      if (id === undefined) {
        ({ id } = await host.collections.insert(collection, row));
        created++;
      } else {
        kept++;
      }
      if (name)
        ids.set(name, id);
    }
  }
  return { created, kept };
};
var ansvsaActions = { seed };

// engine/index.ts
var extension = {
  name: "templates/ansvsa",
  category: "templates",
  actions: ansvsaActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
