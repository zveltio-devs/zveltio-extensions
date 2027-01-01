// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  errors;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message, errors) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.name = "ActionRefusal";
  }
}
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
// engine/codes.ts
var text = (v) => String(v ?? "").trim();
var day = (v) => String(v ?? "").slice(0, 10);
var NO_TAX = "000000";
var TAX_CODES = {
  310301: [0, "Livr\u0103ri intracomunitare de bunuri, scutite"],
  310303: [0, "Livr\u0103ri intracomunitare de bunuri, scutite conform art. 294 alin. (2) lit. b) \u0219i c)"],
  310304: [0, "Livrare de bunuri cu locul livr\u0103rii \xEEn afara Rom\xE2niei"],
  310305: [0, "Prestare de servicii cu locul prest\u0103rii \xEEn afara UE"],
  310307: [0, "Prest\u0103ri de servicii intracomunitare (B2B)"],
  310312: [0, "Livr\u0103ri \u0219i prest\u0103ri supuse m\u0103surilor de simplificare (taxare invers\u0103)"],
  310313: [0, "Livr\u0103ri de bunuri scutite cu drept de deducere (exporturi)"],
  310314: [0, "Livr\u0103ri \u0219i prest\u0103ri scutite cu drept de deducere, altele dec\xE2t exporturile"],
  310317: [19, "Regulariz\u0103ri tax\u0103 colectat\u0103 19%"],
  310318: [9, "Regulariz\u0103ri tax\u0103 colectat\u0103 9%"],
  310319: [5, "Regulariz\u0103ri tax\u0103 colectat\u0103 5%"],
  310324: [0, "Opera\u021Biuni care nu intr\u0103 \xEEn sfera de aplicare a TVA"],
  310326: [0, "Livr\u0103ri \u0219i prest\u0103ri scutite f\u0103r\u0103 drept de deducere"],
  310335: [19, "Livr\u0103ri \u0219i prest\u0103ri cu TVA la \xEEncasare 19%"],
  310336: [9, "Livr\u0103ri \u0219i prest\u0103ri cu TVA la \xEEncasare 9%"],
  310337: [5, "Livr\u0103ri \u0219i prest\u0103ri cu TVA la \xEEncasare 5%"],
  310344: [21, "Livr\u0103ri \u0219i prest\u0103ri taxabile cu 21%"],
  310350: [21, "Livr\u0103ri \u0219i prest\u0103ri cu TVA la \xEEncasare 21%"],
  310351: [11, "Livr\u0103ri \u0219i prest\u0103ri taxabile cu 11%"],
  310354: [11, "Livr\u0103ri \u0219i prest\u0103ri cu TVA la \xEEncasare 11%"],
  310357: [9, "Livr\u0103ri de locuin\u021Be taxabile cu 9%"],
  310358: [9, "Livr\u0103ri de locuin\u021Be cu TVA la \xEEncasare 9%"],
  300204: [21, "Achizi\u021Bii intracomunitare de bunuri 21%"],
  300205: [11, "Achizi\u021Bii intracomunitare de bunuri 11%"],
  300504: [21, "Achizi\u021Bii de servicii din afara UE, taxare invers\u0103 21%"],
  300505: [11, "Achizi\u021Bii de servicii din afara UE, taxare invers\u0103 11%"],
  300704: [21, "Achizi\u021Bii de servicii intracomunitare 21%"],
  300705: [11, "Achizi\u021Bii de servicii intracomunitare 11%"],
  300906: [21, "Achizi\u021Bii supuse m\u0103surilor de simplificare 21%"],
  300907: [11, "Achizi\u021Bii supuse m\u0103surilor de simplificare 11%"],
  301101: [19, "Achizi\u021Bii taxabile cu 19%"],
  301102: [9, "Achizi\u021Bii taxabile cu 9%"],
  301103: [5, "Achizi\u021Bii taxabile cu 5%"],
  301104: [21, "Achizi\u021Bii taxabile cu 21%"],
  301105: [11, "Achizi\u021Bii taxabile cu 11%"],
  301204: [21, "Achizi\u021Bii de bunuri din import 21%"],
  301205: [11, "Achizi\u021Bii de bunuri din import 11%"],
  301301: [19, "Achizi\u021Bii cu TVA la \xEEncasare 19%"],
  301302: [9, "Achizi\u021Bii cu TVA la \xEEncasare 9%"],
  301303: [5, "Achizi\u021Bii cu TVA la \xEEncasare 5%"],
  301305: [21, "Achizi\u021Bii cu TVA la \xEEncasare 21%"],
  301306: [11, "Achizi\u021Bii cu TVA la \xEEncasare 11%"],
  308302: [0, "Achizi\u021Bii scutite de tax\u0103 sau neimpozabile"],
  380200: [0, "Not\u0103 \xEEnchidere TVA"]
};
var byHand = (kind, on) => {
  const [what, rate] = kind.split("_");
  if (what === "sold")
    return soldAt(Number(rate), on, false);
  if (what === "bought")
    return boughtAt(Number(rate), false);
  return { import_21: "301204", import_11: "301205" }[kind];
};
var boughtFor = (code, deduct) => !code.startsWith("30") || deduct === "full" ? [code] : (deduct === "half" ? ["34", "39"] : ["35"]).map((series) => series + code.slice(2));
var notTaken = (code) => /^3[59]/.test(code);
for (const [code, [rate, what]] of Object.entries(TAX_CODES)) {
  if (!code.startsWith("30") || rate === 0)
    continue;
  TAX_CODES[`34${code.slice(2)}`] = [rate, `${what}, deductibil 50%`];
  TAX_CODES[`39${code.slice(2)}`] = [rate, `${what}, nedeductibil 50%`];
  TAX_CODES[`35${code.slice(2)}`] = [rate, `${what}, nedeductibil`];
}
var SOLD = { 21: "310344", 11: "310351", 19: "310317", 9: "310318", 5: "310319" };
var SOLD_CASH = { 21: "310350", 11: "310354", 19: "310335", 9: "310336", 5: "310337" };
var soldAt = (rate, on, cash) => rate === 9 && on >= "2025-08-01" ? cash ? "310358" : "310357" : (cash ? SOLD_CASH : SOLD)[rate];
var BOUGHT = { 21: "301104", 11: "301105", 19: "301101", 9: "301102", 5: "301103" };
var BOUGHT_CASH = { 21: "301305", 11: "301306", 19: "301301", 9: "301302", 5: "301303" };
var boughtAt = (rate, cash) => (cash ? BOUGHT_CASH : BOUGHT)[rate];
var dueCode = (code) => {
  if (/^3[459]/.test(code))
    return code.slice(0, 2) + dueCode(`30${code.slice(2)}`).slice(2);
  for (const [cash, due] of [
    [SOLD_CASH, SOLD],
    [BOUGHT_CASH, BOUGHT]
  ]) {
    const rate = Object.keys(cash).find((r) => cash[Number(r)] === code);
    if (rate)
      return due[Number(rate)];
  }
  return code === "310358" ? "310357" : code;
};
var EU = new Set("AT BE BG HR CY CZ DK EE FI FR DE EL GR HU IE IT LV LT LU MT NL PL PT SK SI ES SE XI".split(" "));
var boughtAbroad = (country, goods, reduced) => EU.has(country) ? goods ? reduced ? "300205" : "300204" : reduced ? "300705" : "300704" : goods ? NO_TAX : reduced ? "300505" : "300504";
var reversedAt = (reduced) => reduced ? "300907" : "300906";
function untaxed(regime, reason, country, goods) {
  const abroad = country !== "RO";
  const inEu = abroad && EU.has(country);
  const outside = goods ? "310304" : inEu ? "310307" : "310305";
  if (regime === "not_registered")
    return { code: NO_TAX };
  if (regime === "reverse_charge")
    return { code: abroad ? outside : "310312" };
  if (regime === "non_taxable")
    return { code: abroad ? outside : "310324" };
  const why = reason.toLowerCase();
  if (/\b294\b/.test(why) && /alin\.?\s*\(?2\)?/.test(why))
    return { code: /lit\.?\s*[bc]\b/.test(why) ? "310303" : "310301" };
  if (/\b294\b/.test(why) && /alin\.?\s*\(?1\)?/.test(why) && /lit\.?\s*[ab]\b/.test(why))
    return { code: "310313" };
  if (/\b29[456]\b/.test(why))
    return { code: "310314" };
  if (/\b292\b/.test(why))
    return { code: "310326" };
  return { code: inEu && goods ? "310301" : "310326", note: "exemption" };
}
var isGoods = (account) => /^(2|3|409[1-3]|60[1-46-8])/.test(account);
var CHARTS = {
  A: "101 103 104 105 106 107 108 109 117 121 129 141 149 151 161 162 166 167 168 169 " + "201 203 205 206 207 208 211 212 213 214 215 216 217 223 224 227 231 235 261 262 263 264 265 266 267 269 280 281 290 291 293 296 " + "301 302 303 308 321 322 323 326 327 328 331 332 341 345 346 347 348 351 354 356 357 358 361 368 371 378 381 388 391 392 393 394 395 396 397 398 " + "401 403 404 405 408 409 411 413 418 419 421 423 424 425 426 427 428 431 436 437 438 441 442 444 445 446 447 448 451 453 455 456 457 458 461 462 463 466 467 471 472 473 475 478 481 482 490 491 495 496 " + "501 505 506 507 508 509 511 512 518 519 531 532 541 542 581 591 595 596 598 " + "601 602 603 604 605 606 607 608 609 611 612 613 614 615 616 617 618 621 622 623 624 625 626 627 628 635 641 642 643 644 645 646 651 652 654 655 658 663 664 665 666 667 668 681 686 691 694 695 697 698 " + "701 702 703 704 705 706 707 708 709 711 712 721 722 725 741 751 754 755 758 761 762 764 765 766 767 768 781 786 794 " + "801 802 803 804 805 806 807 808 809 891 892 " + "901 902 903 921 922 923 924 925 931 933",
  IFRS: "101 102 103 104 105 106 107 108 109 117 118 121 129 141 149 151 161 162 166 167 168 169 203 205 206 207 208 211 212 213 214 215 216 218 223 224 227 231 235 241 " + "251 261 262 263 264 265 266 267 269 280 281 284 285 290 291 293 294 295 296 301 302 303 308 311 321 322 323 326 327 328 331 332 341 345 346 347 348 351 354 356 " + "357 358 361 368 371 378 381 388 391 392 393 394 395 396 397 398 401 403 404 405 406 408 409 411 413 418 419 421 422 423 424 425 426 427 428 431 436 437 438 441 " + "442 444 445 446 447 448 451 453 455 456 457 458 461 462 463 464 465 466 467 471 472 473 474 475 476 478 481 482 490 491 494 495 496 505 506 507 508 509 511 512 " + "518 519 531 532 541 542 581 595 596 598 601 602 603 604 605 606 607 608 609 611 612 613 614 615 616 617 618 621 622 623 624 625 626 627 628 635 641 642 643 644 " + "645 646 651 652 653 654 655 656 657 658 661 662 663 664 665 666 667 668 681 685 686 691 692 693 694 695 697 698 701 702 703 704 705 706 707 708 709 711 712 713 " + "721 722 725 741 751 753 754 755 756 757 758 761 762 763 764 765 766 767 768 781 786 792 794 801 802 803 804 805 806 807 808 809 891 892 901 902 903 921 922 923 " + "924 925 931 933",
  ONG: "101 105 106 107 113 114 115 116 117 121 129 151 162 166 167 168 169 201 203 205 207 208 211 212 213 214 215 217 223 224 227 231 261 262 265 267 269 280 281 290 " + "291 293 296 301 302 303 308 321 322 323 326 327 328 331 332 341 345 346 347 348 351 354 356 357 358 361 368 371 378 381 388 391 392 393 394 395 396 397 398 401 " + "403 404 405 408 409 411 413 418 419 421 422 423 424 425 426 427 428 431 436 437 438 441 442 444 445 446 447 448 451 453 458 461 462 471 472 473 475 481 482 485 " + "490 491 495 496 501 506 508 509 511 512 518 519 531 532 541 542 550 581 591 596 598 601 602 603 604 605 606 607 608 609 611 612 613 614 615 616 617 618 621 622 " + "623 624 625 626 627 628 635 641 642 644 645 646 652 653 654 655 656 657 658 663 664 665 666 667 668 681 686 691 695 698 701 702 703 704 705 706 707 708 709 711 " + "712 721 722 731 732 733 734 735 736 737 738 741 754 755 758 761 762 764 765 766 767 768 781 786 791 798 801 802 803 805 807 808 891 892 901 902 903 921 922 923 " + "924 925 931 933",
  NORMA39: "101 102 103 104 105 106 107 108 109 117 118 121 129 141 149 151 161 162 166 167 168 169 203 205 207 208 211 212 213 214 215 223 224 231 235 241 251 261 262 263 " + "264 265 267 269 280 281 282 284 290 291 292 293 294 296 302 303 308 311 322 323 332 351 392 394 395 401 403 404 405 406 408 409 411 413 418 419 421 422 423 424 " + "425 426 427 428 431 437 438 441 442 444 445 446 447 448 451 452 455 456 457 458 461 462 471 472 473 475 478 481 482 491 494 495 496 503 505 506 507 508 509 511 " + "512 518 519 531 532 541 542 581 591 593 595 596 597 598 602 603 604 605 609 611 612 613 614 621 622 623 624 625 626 627 628 635 641 642 643 644 645 652 653 654 " + "655 656 657 658 661 663 664 665 666 667 668 681 685 686 691 692 698 704 705 706 708 711 721 722 725 741 753 754 755 756 757 758 761 762 763 764 765 766 767 768 " + "781 786 792 801 802 803 805 807 808 821 822 823 824 825 841 844 846 851 891 892",
  NORMA36: "101 102 103 104 105 106 107 108 109 117 121 129 141 149 151 161 162 166 167 168 169 201 203 205 207 208 211 212 213 214 215 231 235 261 262 263 264 265 267 269 " + "280 281 290 291 293 296 302 303 392 401 408 409 411 412 413 414 415 418 419 421 422 423 424 425 426 427 428 431 436 437 438 441 442 443 444 445 446 447 448 451 " + "453 455 456 457 458 461 462 463 464 465 471 472 473 475 481 482 491 495 496 501 505 506 508 509 511 512 531 532 541 542 581 591 595 596 598 602 603 605 609 611 " + "612 613 614 615 621 622 623 624 625 626 627 628 633 635 641 642 643 644 645 646 652 654 655 656 658 663 664 665 666 667 668 681 686 691 698 704 705 706 707 709 " + "721 722 725 741 754 755 758 761 762 764 765 766 767 768 781 786 801 802 803 805 807 808 809 836 891 892",
  NORMA14: "101 103 104 105 106 107 108 109 117 121 129 141 149 150 151 161 162 166 167 168 169 201 203 205 207 208 211 212 213 214 223 224 231 261 263 264 265 267 269 270 " + "279 280 281 290 291 293 296 302 303 322 323 392 401 403 404 405 408 409 411 413 418 419 421 423 424 425 426 427 428 431 436 437 438 441 442 444 445 446 447 448 " + "451 452 453 455 456 457 458 459 461 462 463 471 472 473 475 481 482 491 495 496 501 505 506 508 509 511 512 518 519 520 526 527 528 529 531 532 541 542 581 591 " + "595 596 598 602 603 604 605 608 609 611 612 613 614 615 620 621 622 623 624 625 626 627 628 635 641 642 643 644 645 646 652 654 655 658 663 664 665 666 667 668 " + "681 686 691 698 704 705 706 708 721 722 741 754 755 758 761 762 763 764 765 766 767 768 781 786 800 801 802 803 805 806 807 808 891 892"
};
var INDEX = Object.fromEntries(Object.entries(CHARTS).map(([basis, list]) => [basis, new Set(list.split(" "))]));
var basisOf = (v) => Object.hasOwn(CHARTS, text(v)) ? text(v) : "A";
var inChart = (account, basis = "A") => INDEX[basis].has(account.slice(0, 3));
var EITHER = /^(103[138]|117|121|308|348|368|378|388|4428|451|453|456|473|481|482|581|711|712)/;
var natureOf = (code, type) => EITHER.test(code) ? "Bifunctional" : type === "asset" || type === "expense" ? "Activ" : "Pasiv";
var UNITS = {
  buc: "H87",
  bucata: "H87",
  bucati: "H87",
  bucat\u{103}: "H87",
  buc\u{103}\u{21b}i: "H87",
  piece: "H87",
  pcs: "H87",
  kg: "KGM",
  kilogram: "KGM",
  g: "GRM",
  gram: "GRM",
  t: "TNE",
  to: "TNE",
  tona: "TNE",
  tone: "TNE",
  tonne: "TNE",
  ton\u{103}: "TNE",
  l: "LTR",
  litru: "LTR",
  litri: "LTR",
  litre: "LTR",
  ml: "MLT",
  m: "MTR",
  metru: "MTR",
  metri: "MTR",
  km: "KMT",
  mp: "MTK",
  m2: "MTK",
  mc: "MTQ",
  m3: "MTQ",
  ora: "HUR",
  or\u{103}: "HUR",
  ore: "HUR",
  h: "HUR",
  hour: "HUR",
  zi: "DAY",
  zile: "DAY",
  day: "DAY",
  luna: "MON",
  lun\u{103}: "MON",
  luni: "MON",
  month: "MON",
  an: "ANN",
  ani: "ANN",
  year: "ANN",
  set: "SET",
  pereche: "PR"
};
var UNIT_NAMES = {
  H87: "bucat\u0103",
  KGM: "kilogram",
  GRM: "gram",
  TNE: "ton\u0103",
  LTR: "litru",
  MLT: "mililitru",
  MTR: "metru",
  KMT: "kilometru",
  MTK: "metru p\u0103trat",
  MTQ: "metru cub",
  HUR: "or\u0103",
  DAY: "zi",
  MON: "lun\u0103",
  ANN: "an",
  SET: "set",
  PR: "pereche",
  KWH: "kilowatt or\u0103",
  MWH: "megawatt or\u0103",
  MIN: "minut",
  WEE: "s\u0103pt\u0103m\xE2n\u0103",
  CMT: "centimetru",
  MMT: "milimetru",
  C62: "unu"
};
function unitCode(unit) {
  const raw = text(unit);
  const known = UNITS[raw.toLowerCase().replace(/[.\s]/g, "")];
  return known ?? (raw.toUpperCase() in UNIT_NAMES ? raw.toUpperCase() : "C62");
}
var PAID_BY = {
  cash: ["01", "10"],
  transfer: ["03", "42"],
  card: ["03", "48"],
  check: ["03", "20"],
  offset: ["03", "97"],
  other: ["99", "1"]
};
var COUNTIES = Object.fromEntries(("alba AB,arad AR,arges AG,bacau BC,bihor BH,bistrita-nasaud BN,botosani BT,brasov BV,braila BR,buzau BZ,caras-severin CS,calarasi CL,cluj CJ,constanta CT,covasna CV," + "dambovita DB,dolj DJ,galati GL,giurgiu GR,gorj GJ,harghita HR,hunedoara HD,ialomita IL,iasi IS,ilfov IF,maramures MM,mehedinti MH,mures MS,neamt NT,olt OT,prahova PH," + "satu mare SM,salaj SJ,sibiu SB,suceava SV,teleorman TR,timis TM,tulcea TL,vaslui VS,valcea VL,vrancea VN,bucuresti B").split(",").map((x) => [x.slice(0, x.lastIndexOf(" ")), x.slice(x.lastIndexOf(" ") + 1)]));
var COUNTY_CODES = new Set(Object.values(COUNTIES));
function countyCode(v) {
  const plain = text(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^(judetul|jud\.?|municipiul|mun\.?)\s+/, "");
  const short = plain.replace(/^ro-/, "").toUpperCase();
  const code = COUNTIES[plain] ?? (COUNTY_CODES.has(short) ? short : /^(sector|bucharest)/.test(plain) ? "B" : "");
  return code ? `RO-${code}` : "";
}
var checked = (digits, weights) => {
  const own = digits.slice(0, -1).split("").reverse();
  return own.reduce((s, d, i) => s + Number(d) * weights[weights.length - 1 - i], 0);
};
function cuiOf(v) {
  const cui = text(v).toUpperCase().replace(/^RO/, "").replace(/\s/g, "").replace(/^0+/, "");
  if (!/^\d{2,10}$/.test(cui))
    return null;
  return checked(cui, [7, 5, 3, 2, 1, 7, 5, 3, 2]) * 10 % 11 % 10 === Number(cui.at(-1)) ? cui : null;
}
var cnpOf = (v) => {
  const cnp = text(v);
  if (!/^[1-9]\d{12}$/.test(cnp))
    return null;
  const rest = checked(cnp, [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9]) % 11;
  return (rest === 10 ? 1 : rest) === Number(cnp.at(-1)) ? cnp : null;
};
function partnerCode(w) {
  const country = w.country === "GR" ? "EL" : w.country;
  const own = (w.id || w.name.normalize("NFD")).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 30) || "X";
  if (country === "RO") {
    const cnp = cnpOf(w.taxId);
    if (cnp)
      return { code: `03${cnp}`, sure: true };
    const cui = cuiOf(w.taxId);
    if (cui)
      return { code: `00${cui}`, sure: true };
    return { code: `04${own}`, sure: w.individual === true && !text(w.taxId) };
  }
  const eu = EU.has(country);
  const vat = text(w.taxId).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const bare = vat.startsWith(country) ? vat.slice(country.length) : country === "EL" && vat.startsWith("GR") ? vat.slice(2) : vat;
  if (bare)
    return { code: `${eu ? "01" : "02"}${country}${bare}`.slice(0, 35), sure: true };
  return { code: `${eu ? "05" : "06"}${country}${own}`.slice(0, 35), sure: w.individual === true || !eu };
}
var MOVEMENTS = { 10: "Achizi\u021Bie", 30: "V\xE2nzare", 40: "Retur produse v\xE2ndute", 80: "Transfer intern", 110: "Plus de inventar" };
var ASSET_MOVES = { bought: "10", sold: "20", depreciation: "30", moved: "40", scrapped: "50", down: "60", up: "70" };

// engine/books.ts
var cents = (v) => {
  const x = Number(v ?? 0) * 100;
  return Math.sign(x) * Math.round(Math.abs(x) + 0.000001) || 0;
};
var total = (of) => of.reduce((s, x) => s + x, 0);
function share(whole, weights) {
  const sum = total(weights);
  let left = whole;
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : sum === 0 ? 0 : Math.round(whole * w / sum);
    left -= part;
    return part;
  });
}
var sideOf = (account) => /^40[134589]/.test(account) ? "supplier" : /^41[1389]/.test(account) ? "customer" : null;
var isVat = (account) => /^442[678]/.test(account);
var isMoney = (account) => /^(511|512|531|541)/.test(account);
var beside = (account) => /^(442|665|765|581)/.test(account);
var KIND_OF = [
  [/^Factura /, "sale"],
  [/^Not\u0103 de credit /, "credit_note"],
  [/^(\u00CEncasare|Avans) /, "receipt"],
  [/^Primire /, "purchase"],
  [/^Plat\u0103 /, "payment"],
  [/^Reevaluare /, "revaluation"]
];
var owedByBuyer = (code) => /^3[0459](020[45]|050[45]|070[45]|090[67])$/.test(code);
var isLost = (l) => l.description === "TVA nedeductibil\u0103";
function booksOf(r) {
  const notes = [];
  const seen = new Set;
  const note = (n) => {
    const id = `${n.note}|${n.number ?? ""}|${n.partner ?? ""}|${n.date ?? ""}`;
    if (!seen.has(id))
      notes.push(n);
    seen.add(id);
  };
  const account = new Map(r.accounts.map((a) => [text(a.id), a]));
  const codeOf = (id) => text(account.get(text(id))?.code).replace(/\D/g, "");
  const parties = new Map;
  const partyOf = (w) => {
    const { code, sure } = partnerCode(w);
    const party = { ...w, code };
    parties.set(code, party);
    if (!sure)
      unsure.add(code);
    return party;
  };
  const unsure = new Set;
  const country = (v) => (text(v) || "RO").toUpperCase().slice(0, 2);
  const byKey = new Map;
  const rootParty = (root) => {
    const had = byKey.get(root);
    if (had)
      return had;
    const [collection, id] = root.split(":");
    const o = collection === "invoices" ? r.invoices.get(id) : collection === "credit_notes" ? r.creditNotes.get(id) : r.purchases.get(id);
    if (!o)
      return null;
    let w;
    if (collection === "purchase_invoices") {
      w = { id: text(o.supplier_id), name: text(o.supplier_name), taxId: o.supplier_tax_id, city: text(o.supplier_city), county: text(o.supplier_county), country: country(o.supplier_country) };
    } else {
      const i = collection === "invoices" ? o : r.invoices.get(text(o.original_invoice_id));
      const p = r.partners.get(text(o.client_id));
      w = i ? {
        id: text(i.client_id),
        name: text(i.client_name),
        taxId: i.client_tax_id,
        individual: i.client_type === "individual",
        city: text(i.client_city),
        county: text(i.client_county),
        country: country(i.client_country)
      } : { id: text(o.client_id), name: text(o.client_name), taxId: p?.tax_id, individual: p?.type === "individual", city: text(p?.city), county: text(p?.county), country: country(p?.country) };
    }
    const party = partyOf(w);
    byKey.set(root, party);
    return party;
  };
  const lineParty = (l) => {
    const id = text(l.partner_id);
    if (!id)
      return null;
    const had = byKey.get(id);
    if (had)
      return had;
    const p = r.partners.get(id);
    const party = partyOf({ id, name: text(p?.name ?? l.partner), taxId: p?.tax_id, individual: p?.type === "individual", city: text(p?.city), county: text(p?.county), country: country(p?.country) });
    byKey.set(id, party);
    return party;
  };
  const byEntry = new Map(r.posted.filter((p) => p.entry_id).map((p) => [text(p.entry_id), p]));
  const byNumber = new Map;
  for (const p of r.posted)
    byNumber.set(text(p.document_number), [...byNumber.get(text(p.document_number)) ?? [], p]);
  const origin = (e) => {
    const own = byEntry.get(text(e.id));
    if (own)
      return { kind: own.kind, key: text(own.key), root: text(own.root) };
    const reference = text(e.reference).replace(/^VOID-/, "");
    if (e.status !== "voided" && !text(e.reference).startsWith("VOID-"))
      return null;
    const description = text(e.description).replace(/^VOID: /, "");
    const kind = KIND_OF.find(([re]) => re.test(description))?.[1];
    const found = (byNumber.get(reference) ?? []).filter((p) => p.partner && description.endsWith(text(p.partner)));
    const row = found.find((p) => p.kind === kind) ?? found[0];
    if (!row || !kind)
      return null;
    return { kind, key: row.kind === kind ? text(row.key) : text(row.root), root: text(row.root) };
  };
  const docs = new Map;
  const products = new Map;
  const breakdown = (o) => Array.isArray(o.vat_breakdown) ? o.vat_breakdown : [];
  const saleItems = (key, i) => {
    const charged = i.vat_regime == null || i.vat_regime === "standard" || i.vat_regime === "vat_on_collection";
    const on = day(i.issue_date);
    const about = { date: on, number: text(i.number), partner: text(i.client_name), amount: cents(i.total) };
    const code = (rate, goods) => {
      if (!charged) {
        const u = untaxed(text(i.vat_regime), text(i.vat_exemption_reason), country(i.client_country), goods);
        if (u.note)
          note({ note: u.note, ...about });
        return u.code;
      }
      if (rate === 0) {
        note({ note: "zero_rate", ...about });
        return "310326";
      }
      return soldAt(rate, on, i.vat_regime === "vat_on_collection") ?? NO_TAX;
    };
    const lines = r.documentLines.get(key) ?? [];
    if (!lines.length) {
      return breakdown(i).map((b) => ({ code: code(Number(b.rate ?? 0), false), rate: charged ? Number(b.rate ?? 0) : 0, weight: cents(b.base), description: about.number, quantity: 1, unit: "C62" }));
    }
    return lines.map((l) => {
      const p = r.products.get(text(l.product_id));
      const goods = p?.kind === "product";
      const unit = unitCode(l.unit ?? p?.unit);
      const rate = charged ? Number(l.tax_rate ?? 0) : 0;
      return {
        code: code(rate, goods),
        rate,
        weight: cents(Number(l.quantity ?? 0) * Number(l.unit_price ?? 0)),
        goods,
        advance: Boolean(l.advance),
        product: named(l.product_id),
        description: text(l.description),
        quantity: Number(l.quantity ?? 0),
        unit
      };
    });
  };
  const named = (id) => {
    const p = r.products.get(text(id));
    const code = p && (text(p.sku) || text(p.id));
    if (!p || !code)
      return;
    products.set(code, { code, goods: p.kind === "product", name: text(p.name), unit: unitCode(p.unit), nc: text(p.nc_code) || undefined });
    return code;
  };
  const noteItems = (key, n) => {
    const i = r.invoices.get(text(n.original_invoice_id));
    const charged = !i || i.vat_regime == null || i.vat_regime === "standard" || i.vat_regime === "vat_on_collection";
    const lines = r.documentLines.get(key) ?? [];
    return (lines.length ? lines : [{ quantity: 1, unit_price: n.subtotal, tax_rate: Number(n.tax_amount) ? 21 : 0, description: n.reason }]).map((l) => {
      const rate = charged ? Number(l.tax_rate ?? 0) : 0;
      const code = !charged ? untaxed(text(i?.vat_regime), text(i?.vat_exemption_reason), country(i?.client_country), false).code : rate === 0 ? "310326" : soldAt(rate, day(i?.issue_date ?? n.issue_date), i?.vat_regime === "vat_on_collection") ?? NO_TAX;
      return { code, rate, weight: cents(Number(l.quantity ?? 1) * Number(l.unit_price ?? 0)), description: text(l.description), quantity: -Number(l.quantity ?? 1), unit: "C62" };
    });
  };
  const purchaseItems = (key, i, bought, row) => {
    const firm = text(row?.firm_vat);
    const from = country(i.supplier_country);
    const about = { date: day(i.issue_date), number: text(i.number), partner: text(i.supplier_name), amount: cents(i.total) };
    const cash = firm === "cash" || i.vat_on_collection === true;
    const code = (rate, category, account, reduced) => {
      if (firm === "none")
        return NO_TAX;
      if (from !== "RO") {
        if (cents(i.vat_total) !== 0) {
          note({ note: "foreign_vat", ...about });
          return NO_TAX;
        }
        const goods = category === "K" || isGoods(account);
        if (goods && !EU.has(from))
          note({ note: "import", ...about });
        return boughtAbroad(from, goods, reduced);
      }
      if (category === "AE" || category === "K")
        return reversedAt(reduced);
      return rate === 0 ? "308302" : boughtAt(rate, cash) ?? NO_TAX;
    };
    const lines = r.documentLines.get(key) ?? [];
    const parts = r.parts.get(key) ?? [];
    const whole = { account: undefined, deduct: row?.deduct ?? "full", reduced: row?.reduced === true };
    const line = new Map(lines.map((l) => [text(l.id), l]));
    const of = parts.length ? parts.map((p) => {
      const l = line.get(text(p.line_id));
      const [weight, all] = [cents(p.amount), cents(l?.net_amount)];
      return {
        rate: Number(p.vat_rate ?? 0),
        category: text(l?.vat_category),
        weight,
        description: text(p.description),
        quantity: l && all ? Number(l.quantity ?? 1) * weight / all : 1,
        unit: unitCode(l?.unit),
        account: text(p.account_id),
        deduct: p.deduct ?? "full",
        reduced: p.reduced === true,
        product: named(l?.product_id)
      };
    }) : lines.length ? lines.map((l) => ({ ...whole, rate: Number(l.vat_rate ?? 0), category: text(l.vat_category), weight: cents(l.net_amount), description: text(l.description), quantity: Number(l.quantity ?? 1), unit: unitCode(l.unit), product: named(l.product_id) })) : breakdown(i).map((b) => ({ ...whole, rate: Number(b.rate ?? 0), category: text(b.category), weight: cents(b.base), description: about.number, quantity: 1, unit: "C62", product: undefined }));
    return of.flatMap(({ rate, category, deduct, reduced, ...x }) => {
      const at = x.account ? codeOf(x.account) : bought;
      const codes = boughtFor(code(rate, category, at, reduced), deduct);
      return codes.map((c) => ({ ...x, weight: x.weight / codes.length, quantity: x.quantity / codes.length, code: c, rate: TAX_CODES[c]?.[0] ?? 0, goods: isGoods(at) }));
    });
  };
  const docOf = (key, bought) => {
    if (docs.has(key))
      return docs.get(key);
    const [collection, id] = key.split(":");
    const party = rootParty(key);
    let doc = null;
    if (party && collection === "invoices") {
      const row = r.invoices.get(id);
      doc = { key, kind: "sale", row, party, items: saleItems(key, row) };
    } else if (party && collection === "credit_notes") {
      const row = r.creditNotes.get(id);
      doc = { key, kind: "credit_note", row, party, items: noteItems(key, row) };
    } else if (party && collection === "purchase_invoices") {
      const row = r.purchases.get(id);
      doc = { key, kind: "purchase", row, party, items: purchaseItems(key, row, bought, r.posted.find((p) => p.key === key)) };
    }
    docs.set(key, doc);
    return doc;
  };
  const linesOf = new Map;
  for (const l of r.lines) {
    const list = linesOf.get(text(l.entry_id));
    if (list)
      list.push(l);
    else
      linesOf.set(text(l.entry_id), [l]);
  }
  const balances = new Map;
  const partnerBalances = { customer: new Map, supplier: new Map };
  const move = (m, key, blank, amount, before) => {
    const b = m.get(key) ?? blank;
    if (before)
      b.opening += amount;
    b.closing += amount;
    m.set(key, b);
  };
  const net = (l) => cents(l.debit) - cents(l.credit);
  const amountOf = (l) => {
    const lei = Math.abs(net(l));
    const currency = text(l.currency) || "RON";
    return currency !== "RON" && Number(l.amount_foreign) ? { lei, currency, foreign: Math.abs(cents(l.amount_foreign)) } : { lei };
  };
  const journals = [
    { id: "VZ", name: "Jurnal de v\xE2nz\u0103ri", entries: [] },
    { id: "CU", name: "Jurnal de cump\u0103r\u0103ri", entries: [] },
    { id: "TR", name: "Jurnal de trezorerie", entries: [] },
    { id: "DI", name: "Opera\u021Biuni diverse", entries: [] }
  ];
  const sales = [];
  const purchases = [];
  const payments = [];
  const piecesOf = (doc, lines) => {
    const out = new Map;
    const advance = (l) => doc.kind !== "purchase" && codeOf(l.account_id).startsWith("419");
    const plain = lines.filter((l) => (!sideOf(codeOf(l.account_id)) || advance(l)) && !isVat(codeOf(l.account_id)) && !isLost(l));
    const divided = new Set(doc.items.map((i) => i.account).filter(Boolean));
    const base = doc.kind !== "purchase" ? plain : divided.size ? plain.filter((l) => divided.has(text(l.account_id))) : plain.sort((a, b) => Math.abs(net(b)) - Math.abs(net(a))).slice(0, 1);
    const sign = doc.kind === "purchase" ? 1 : -1;
    const goodsAccount = r.purposes.get("sales_goods");
    const apart = doc.kind === "sale" && new Set(base.map((l) => text(l.account_id))).size > 1;
    for (const l of base) {
      const own = divided.size ? doc.items.filter((i) => i.account === text(l.account_id)) : apart ? doc.items.filter((i) => advance(l) ? i.advance : !i.advance && i.goods === true === (text(l.account_id) === goodsAccount)) : doc.items;
      const items = own.length ? own : doc.items;
      const amounts = share(sign * net(l), items.map((i) => i.weight));
      out.set(l, items.map((item, k) => ({ item, account: codeOf(l.account_id), amount: amounts[k], tax: 0 })));
    }
    const all = [...out.values()].flat();
    for (const p of all)
      if (owedByBuyer(p.item.code))
        p.tax = Math.round(p.amount * p.item.rate / 100);
    const vat = sign * total(lines.filter((l) => isVat(codeOf(l.account_id)) || isLost(l)).map((l) => net(l)));
    const taxed = all.filter((p) => p.item.rate && !owedByBuyer(p.item.code));
    share(vat, taxed.map((p) => p.amount * p.item.rate)).forEach((t, k) => {
      taxed[k].tax = t;
    });
    return out;
  };
  const handVat = (lines, on) => {
    const found = new Map;
    const vats = lines.filter((l) => l.vat_kind);
    const bases = lines.filter((l) => !isVat(codeOf(l.account_id)) && !sideOf(codeOf(l.account_id)) && !isMoney(codeOf(l.account_id)));
    for (const v of vats) {
      const code = byHand(text(v.vat_kind), on);
      if (!code)
        continue;
      found.set(v, { code, tax: 0 });
      const left = bases.filter((l) => !found.has(l));
      const base = cents(v.vat_base);
      const one = left.find((l) => Math.abs(net(l)) === base);
      const of = one ? [one] : vats.length === 1 && Math.abs(Math.abs(total(left.map(net))) - base) <= 2 ? left : [];
      share(Math.abs(net(v)), of.map((l) => Math.abs(net(l)))).forEach((tax, k) => found.set(of[k], { code, tax }));
    }
    return found;
  };
  const entries = [...r.entries].sort((a, b) => day(a.date).localeCompare(day(b.date)) || text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id)));
  for (const e of entries) {
    const date = day(e.date);
    const lines = linesOf.get(text(e.id)) ?? [];
    const from = origin(e);
    const party = from && rootParty(from.root);
    const before = date < r.from;
    for (const l of lines) {
      const code = codeOf(l.account_id);
      move(balances, code, { account: code, opening: 0, closing: 0 }, net(l), before);
      const side = sideOf(code);
      const of = side && (party ?? lineParty(l));
      if (side && of)
        move(partnerBalances[side], `${of.code}|${code}`, { code: of.code, account: code, opening: 0, closing: 0 }, net(l), before);
    }
    if (before || date > r.to || !lines.length)
      continue;
    const taken = e.status === "voided" || text(e.reference).startsWith("VOID-");
    const number = text(e.reference).replace(/^VOID-/, "");
    const bought = lines.map((l) => codeOf(l.account_id)).find((c) => !sideOf(c) && !isVat(c)) ?? "";
    const isDoc = from && (from.kind === "sale" || from.kind === "credit_note" || from.kind === "purchase");
    const doc = from && docOf(isDoc ? from.key : from.root, bought);
    const pieces = doc && isDoc ? piecesOf(doc, lines) : new Map;
    const codes = [...new Set((doc?.items ?? []).filter((i) => i.rate && !notTaken(i.code)).map((i) => i.code))];
    const till = from?.kind === "till";
    const says = till || from?.kind === "expenses";
    const hand = from && !says ? new Map : handVat(lines, date);
    const closing = !from && lines.some((l) => /^442[34]/.test(codeOf(l.account_id)));
    const out = [];
    for (const l of lines) {
      const code = codeOf(l.account_id);
      const kept = sideOf(code);
      const who = { customer: r.own, supplier: r.own };
      const of = kept && (party ?? lineParty(l));
      if (kept && of) {
        who.customer = kept === "customer" ? of.code : "0";
        who.supplier = kept === "supplier" ? of.code : "0";
      } else if (kept)
        note({ note: "no_partner", date, number: number || undefined, partner: text(e.description).slice(0, 120), amount: Math.abs(net(l)) });
      const amount = amountOf(l);
      const common = { account: code, document: number, ...who, description: text(l.description) || text(e.description), side: net(l) < 0 || net(l) === 0 && cents(l.credit) ? "C" : "D" };
      const split = pieces.get(l);
      if (split) {
        const sign = Math.sign(total(split.map((p) => p.amount))) || 1;
        const by = new Map;
        for (const p of split) {
          const had = by.get(p.item.code) ?? { base: 0, tax: 0 };
          had.base = total([had.base, sign * p.amount]);
          had.tax = total([had.tax, sign * p.tax]);
          by.set(p.item.code, had);
        }
        for (const [tax, x] of by)
          if (x.base !== 0)
            out.push({ ...common, amount: by.size === 1 ? amount : { lei: x.base }, taxes: [{ code: tax, base: x.base, amount: x.tax }] });
        continue;
      }
      let own = [NO_TAX];
      const mine = hand.get(l);
      if (mine) {
        out.push({ ...common, amount, taxes: [{ code: mine.code, base: isVat(code) ? 0 : amount.lei, amount: mine.tax }] });
        continue;
      }
      if (isVat(code)) {
        if (codes.length)
          own = [...new Set(codes.map((c) => code.startsWith("4428") ? c : dueCode(c)))];
        else if (closing)
          own = ["380200"];
        else if (!from || says)
          note({ note: "vat_by_hand", date, number: number || undefined, partner: text(e.description).slice(0, 120), amount: Math.abs(net(l)) });
      }
      out.push({ ...common, amount, taxes: own.map((c) => ({ code: c, base: 0, amount: 0 })) });
    }
    const money = lines.filter((l) => isMoney(codeOf(l.account_id)));
    const settles = from ? from.kind === "receipt" || from.kind === "payment" : money.length > 0;
    const sold = from?.kind === "sale" || from?.kind === "credit_note";
    journals[sold || till ? 0 : from?.kind === "purchase" ? 1 : settles ? 2 : 3].entries.push({
      id: text(e.id),
      date,
      entered: day(e.created_at) || date,
      description: text(e.description),
      customer: party && from?.root.startsWith("purchase") !== true ? party.code : party ? "0" : r.own,
      supplier: party && from?.root.startsWith("purchase") ? party.code : party ? "0" : r.own,
      lines: out
    });
    if (taken) {
      if (isDoc && doc && text(e.reference).startsWith("VOID-") && day(doc.row.issue_date) < r.from) {
        note({ note: "earlier_period", date: day(doc.row.issue_date), number, partner: doc.party.name, amount: total(lines.map((l) => Math.max(net(l), 0))) });
      }
      continue;
    }
    if (isDoc && doc) {
      const row = doc.row;
      const partner = lines.find((l) => sideOf(codeOf(l.account_id)) && !codeOf(l.account_id).startsWith("419"));
      const all = [...pieces.values()].flat().filter((p) => p.amount !== 0 || p.item.weight !== 0);
      const base = total(all.map((p) => p.amount));
      const tax = total(all.map((p) => owedByBuyer(p.item.code) ? 0 : p.tax));
      const foreign = partner ? amountOf(partner) : { lei: 0 };
      const rate = foreign.foreign ? foreign.lei / foreign.foreign : 0;
      const issued = day(row.issue_date);
      const delivered = doc.kind === "sale" ? day(row.delivery_date) : day(row.vat_date);
      const invoice = {
        number: text(row.number) || number,
        party: doc.party,
        account: partner ? codeOf(partner.account_id) : "",
        date: issued,
        taxPoint: delivered && (delivered < issued || doc.kind === "purchase") ? delivered : issued,
        type: base < 0 ? "381" : "380",
        corrects: doc.kind === "credit_note" ? text(r.invoices.get(text(row.original_invoice_id))?.number) || undefined : doc.kind === "purchase" ? text(row.original_ref) || undefined : undefined,
        entry: text(e.id),
        posted: date,
        lines: all.map((p) => {
          const whole = total(all.filter((x) => x.item === p.item).map((x) => x.amount));
          return {
            account: p.account,
            goods: p.item.goods === true,
            product: p.item.product,
            description: p.item.description || text(e.description),
            quantity: whole && whole !== p.amount ? p.item.quantity * p.amount / whole : p.item.quantity,
            unit: p.item.unit,
            amount: rate ? { lei: p.amount, currency: foreign.currency, foreign: Math.round(p.amount / rate) } : { lei: p.amount },
            tax: { code: p.item.code, base: p.amount, amount: p.tax }
          };
        }),
        net: base,
        gross: total([base, tax])
      };
      if (invoice.lines.length)
        (doc.kind === "purchase" ? purchases : sales).push(invoice);
    }
    if (settles) {
      const paid = from && r.paid.get(from.key);
      const at = money.map((l) => codeOf(l.account_id));
      const how = paid ? text(paid.payment_method) : at.some((c) => /^53[12]/.test(c)) ? "cash" : at.some((c) => c.startsWith("5125")) ? "card" : "transfer";
      const [method, mechanism] = PAID_BY[how] ?? PAID_BY.other;
      const to = lines.filter((l) => party ? sideOf(codeOf(l.account_id)) : !isMoney(codeOf(l.account_id)) && !beside(codeOf(l.account_id)));
      if (to.length) {
        payments.push({
          reference: text(paid?.reference) || number || text(e.id).replace(/-/g, ""),
          entry: text(e.id),
          date,
          method,
          mechanism,
          description: text(e.description),
          lines: to.map((l) => {
            const code = codeOf(l.account_id);
            const of = sideOf(code) && (party ?? lineParty(l));
            const kept = of ? sideOf(code) : null;
            return {
              document: number,
              account: code,
              customer: kept === "customer" ? of.code : kept ? "0" : r.own,
              supplier: kept === "supplier" ? of.code : kept ? "0" : r.own,
              side: net(l) < 0 ? "C" : "D",
              amount: amountOf(l)
            };
          })
        });
      }
    }
  }
  const listed = (m, used) => [...m.values()].filter((b) => b.opening !== 0 || b.closing !== 0 || used.has(`${b.code}|${b.account}`)).sort((a, b) => a.code.localeCompare(b.code) || a.account.localeCompare(b.account)).map((b) => ({ ...parties.get(b.code), ...b }));
  const used = { customer: new Set, supplier: new Set };
  for (const t of journals.flatMap((j) => j.entries)) {
    for (const l of t.lines) {
      const side = sideOf(l.account);
      if (side && l[side] !== r.own)
        used[side].add(`${l[side]}|${l.account}`);
    }
  }
  const chart = new Map([...r.accounts].reverse().map((a) => [codeOf(a.id), a]));
  for (const code of balances.keys())
    if (!inChart(code, r.basis))
      note({ note: "account_code", number: text(chart.get(code)?.code), partner: text(chart.get(code)?.name) });
  const customers = listed(partnerBalances.customer, used.customer);
  const suppliers = listed(partnerBalances.supplier, used.supplier);
  for (const p of new Map([...customers, ...suppliers].map((x) => [x.code, x])).values()) {
    if (unsure.has(p.code))
      note({ note: "partner_code", partner: p.name });
    if (!p.city)
      note({ note: "partner_address", partner: p.name });
  }
  return {
    accounts: [...balances].map(([code, b]) => ({ ...b, name: text(chart.get(code)?.name), type: text(chart.get(code)?.type), nature: natureOf(code, text(chart.get(code)?.type)) })).sort((a, b) => a.account.localeCompare(b.account)),
    customers,
    suppliers,
    products: [...products.values()].sort((a, b) => a.code.localeCompare(b.code)),
    journals: journals.filter((j) => j.entries.length),
    sales,
    purchases,
    payments,
    notes
  };
}

// engine/d406.ts
var NAMESPACE = "mfp:anaf:dgti:d406:declaratie:v1";
var clean = (v) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, " ").replace(/\s+/g, " ").trim();
var esc = (v) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
var flat = (n) => Array.isArray(n) ? n.map(flat).join("") : n || "";
var el = (name, ...inner) => `<${name}>${flat(inner)}</${name}>`;
var tx = (name, value, max, or = "-") => `<${name}>${esc([...clean(value) || or].slice(0, max).join("").trim())}</${name}>`;
var optional = (name, value, max) => clean(value) && tx(name, value, max);
var SHORT = 18;
var MIDDLE1 = 35;
var MIDDLE2 = 70;
var LONG = 256;
var lei = (c) => (c / 100).toFixed(2);
var num = (name, value) => `<${name}>${value}</${name}>`;
var amount = (name, a) => el(name, num("Amount", lei(a.lei)), num("CurrencyCode", a.currency ?? "RON"), num("CurrencyAmount", lei(a.foreign ?? a.lei)), a.foreign ? num("ExchangeRate", (a.lei / a.foreign).toFixed(4)) : "");
var tax = (t, name = "TaxInformation") => el(name, num("TaxType", t.code === NO_TAX ? "000" : "300"), num("TaxCode", t.code), t.code !== NO_TAX && t.base !== 0 && [num("TaxPercentage", TAX_CODES[t.code]?.[0] ?? 0), num("TaxBase", lei(t.base))], amount("TaxAmount", { lei: t.amount }));
var balance = (which, v, credit) => v > 0 || v === 0 && !credit ? num(`${which}DebitBalance`, lei(v)) : num(`${which}CreditBalance`, lei(-v));
var balances = (b, credit) => [balance("Opening", b.opening, credit), balance("Closing", b.closing, credit)];
var address = (name, a) => el(name, optional("StreetName", a.street, MIDDLE2), tx("City", a.city, MIDDLE1), a.country === "RO" && countyCode(a.county) && num("Region", countyCode(a.county)), num("Country", a.country === "EL" ? "GR" : a.country));
var partner = (list, p) => el(list, el("CompanyStructure", tx("RegistrationNumber", p.code, MIDDLE1), tx("Name", p.name, LONG), address("Address", p)), tx(`${list}ID`, p.code, MIDDLE1), tx("AccountID", p.account, MIDDLE2), balances(p, list === "Supplier"));
var invoice = (i, side) => {
  const totals = new Map;
  for (const { tax: t } of i.lines) {
    const had = totals.get(t.code) ?? { code: t.code, base: 0, amount: 0 };
    totals.set(t.code, { code: t.code, base: total([had.base, t.base]), amount: total([had.amount, t.amount]) });
  }
  const who = side === "C" ? "Customer" : "Supplier";
  return el("Invoice", tx("InvoiceNo", i.number, MIDDLE2), el(`${who}Info`, tx(`${who}ID`, i.party.code, MIDDLE1), address("BillingAddress", i.party)), tx("AccountID", i.account, MIDDLE2), num("InvoiceDate", i.date), num("InvoiceType", i.type), num("SelfBillingIndicator", "0"), num("GLPostingDate", i.posted), tx("TransactionID", i.entry, MIDDLE2), i.lines.map((l, k) => el("InvoiceLine", num("LineNumber", k + 1), tx("AccountID", l.account, MIDDLE2), num("GoodsServicesID", l.goods ? "01" : "02"), optional("ProductCode", l.product, MIDDLE2), num("Quantity", Number(l.quantity.toFixed(6))), num("InvoiceUOM", l.unit), num("UOMToUOMBaseConversionFactor", 1), num("UnitPrice", lei(l.quantity ? l.amount.lei / l.quantity : l.amount.lei)), num("TaxPointDate", i.taxPoint), i.type === "381" && i.corrects && el("References", el("CreditNote", tx("Reference", i.corrects, MIDDLE1))), tx("Description", l.description, LONG), amount("InvoiceLineAmount", l.amount), num("DebitCreditIndicator", side), tax(l.tax))), el("InvoiceDocumentTotals", [...totals.values()].map((t) => tax(t, "TaxInformationTotals")), num("NetTotal", lei(i.net)), num("GrossTotal", lei(i.gross))));
};
var totals = (count, debit, credit) => [num("NumberOfEntries", count), num("TotalDebit", lei(debit)), num("TotalCredit", lei(credit))];
var sum = (list, of) => total(list.map(of));
var header = ({ company: c, from, to, created }, report) => el("Header", num("AuditFileVersion", "2.0"), num("AuditFileCountry", "RO"), countyCode(c.county) && num("AuditFileRegion", countyCode(c.county)), num("AuditFileDateCreated", created), num("SoftwareCompanyName", "Zveltio"), num("SoftwareID", "Zveltio"), num("SoftwareVersion", "3.0"), el("Company", tx("RegistrationNumber", c.cui, MIDDLE1), tx("Name", c.name, LONG), address("Address", { street: c.address, city: c.city, county: c.county, country: c.country }), el("Contact", el("ContactPerson", tx("FirstName", c.first_name, MIDDLE1), tx("LastName", c.last_name, MIDDLE2)), tx("Telephone", c.phone, SHORT), optional("Email", c.email, MIDDLE2)), el("BankAccount", c.iban ? num("IBANNumber", c.iban) : num("BankAccountNumber", "Fara cont bancar"))), num("DefaultCurrencyCode", "RON"), el("SelectionCriteria", num("SelectionStartDate", from), num("SelectionEndDate", to)), num("HeaderComment", report), num("SegmentIndex", 1), num("TotalSegmentsInsequence", 1), num("TaxAccountingBasis", c.basis ?? "A"));
var ledgerAccounts = (list) => el("GeneralLedgerAccounts", list.map((a) => el("Account", tx("AccountID", a.account, MIDDLE2), tx("AccountDescription", a.name, LONG), num("AccountType", a.nature), balances(a, natureOf("", a.type) === "Pasiv"))));
var NO_TAX_NAME = "F\u0103r\u0103 relevan\u021B\u0103 pentru taxe";
var taxEntry = (type, description, list) => list.length > 0 && el("TaxTableEntry", num("TaxType", type), tx("Description", description, LONG), list.map((x) => el("TaxCodeDetails", num("TaxCode", x), tx("Description", TAX_CODES[x]?.[1] ?? description, LONG), num("TaxPercentage", TAX_CODES[x]?.[0] ?? 0), num("BaseRate", 1), num("Country", "RO"))));
var unitTable = (units) => el("UOMTable", [...new Set(units)].sort().map((u) => el("UOMTableEntry", num("UnitOfMeasure", u), tx("Description", UNIT_NAMES[u], LONG))));
var productTable = (list) => el("Products", list.map((p) => el("Product", tx("ProductCode", p.code, MIDDLE2), num("GoodsServicesID", p.goods ? "01" : "02"), tx("Description", p.name, LONG), num("ProductCommodityCode", p.nc ?? "0"), num("UOMBase", p.unit), num("UOMStandard", p.unit), num("UOMToUOMBaseConversionFactor", 1))));
var auditFile = (...body) => `<?xml version="1.0" encoding="UTF-8"?>
<AuditFile xmlns="${NAMESPACE}">${body.join(`
`)}</AuditFile>
`;
function d406Xml(o) {
  const { books: b } = o;
  const entries = b.journals.flatMap((j) => j.entries);
  const codes = new Set([...entries.flatMap((t) => t.lines.flatMap((l) => l.taxes)), ...[...b.sales, ...b.purchases].flatMap((i) => i.lines.map((l) => l.tax))].map((t) => t.code));
  codes.add(NO_TAX);
  const units = [...b.products.map((p) => p.unit), ...[...b.sales, ...b.purchases].flatMap((i) => i.lines.map((l) => l.unit))];
  const side = (s) => sum(entries, (t) => sum(t.lines, (l) => l.side === s ? l.amount.lei : 0));
  const paid = (s) => sum(b.payments, (p) => sum(p.lines, (l) => l.side === s ? l.amount.lei : 0));
  const vat = [...codes].filter((x) => x !== NO_TAX).sort();
  let record = 0;
  const body = [
    header(o, o.quarterly ? "T" : "L"),
    el("MasterFiles", ledgerAccounts(b.accounts), el("Customers", b.customers.map((p) => partner("Customer", p))), el("Suppliers", b.suppliers.map((p) => partner("Supplier", p))), el("TaxTable", taxEntry("000", NO_TAX_NAME, [NO_TAX]), taxEntry("300", "Taxa pe valoarea ad\u0103ugat\u0103", vat)), unitTable(units), el("AnalysisTypeTable"), el("MovementTypeTable"), productTable(b.products), el("Owners"), el("Assets")),
    el("GeneralLedgerEntries", totals(entries.length, side("D"), side("C")), b.journals.map((j) => el("Journal", num("JournalID", j.id), tx("Description", j.name, LONG), num("Type", j.id), j.entries.map((t) => el("Transaction", tx("TransactionID", t.id, MIDDLE2), num("Period", Number(t.date.slice(5, 7))), num("PeriodYear", t.date.slice(0, 4)), num("TransactionDate", t.date), tx("Description", t.description, LONG), num("SystemEntryDate", t.entered), num("GLPostingDate", t.date), tx("CustomerID", t.customer, MIDDLE1), tx("SupplierID", t.supplier, MIDDLE1), t.lines.map((l) => el("TransactionLine", num("RecordID", ++record), tx("AccountID", l.account, MIDDLE2), optional("SourceDocumentID", l.document, MIDDLE1), tx("CustomerID", l.customer, MIDDLE1), tx("SupplierID", l.supplier, MIDDLE1), tx("Description", l.description, LONG), amount(l.side === "D" ? "DebitAmount" : "CreditAmount", l.amount), l.taxes.map((x) => tax(x))))))))),
    el("SourceDocuments", el("SalesInvoices", totals(b.sales.length, 0, sum(b.sales, (i) => i.net)), b.sales.map((i) => invoice(i, "C"))), el("PurchaseInvoices", totals(b.purchases.length, sum(b.purchases, (i) => i.net), 0), b.purchases.map((i) => invoice(i, "D"))), el("Payments", totals(b.payments.length, paid("D"), paid("C")), b.payments.map((p) => el("Payment", tx("PaymentRefNo", p.reference, MIDDLE1), tx("TransactionID", p.entry, MIDDLE2), num("TransactionDate", p.date), num("PaymentMethod", p.method), tx("Description", p.description, LONG), p.lines.map((l, k) => el("PaymentLine", num("LineNumber", k + 1), optional("SourceDocumentID", l.document, MIDDLE1), tx("AccountID", l.account, MIDDLE2), tx("CustomerID", l.customer, MIDDLE1), tx("SupplierID", l.supplier, MIDDLE1), num("DebitCreditIndicator", l.side), amount("PaymentLineAmount", l.amount), tax({ code: NO_TAX, base: 0, amount: 0 }))), el("PaymentSettlement", num("PaymentMechanism", p.mechanism))))), el("MovementOfGoods"))
  ];
  return auditFile(...body);
}
var empty = (...names) => names.map((n) => el(n));
function assetsXml(o) {
  const { accounts, assets, moves } = o.books;
  return auditFile(header(o, "A"), el("MasterFiles", ledgerAccounts(accounts), empty("Customers", "Suppliers", "TaxTable", "UOMTable", "AnalysisTypeTable", "MovementTypeTable", "Products", "Owners"), el("Assets", assets.map((a) => el("Asset", tx("AssetID", a.code, MIDDLE1), tx("AccountID", a.account, MIDDLE2), tx("Description", a.name, LONG), num("DateOfAcquisition", a.acquired), num("StartUpDate", a.acquired), el("Valuations", el("Valuation", num("AssetValuationType", VALUATION), tx("ValuationClass", a.group, SHORT), num("AcquisitionAndProductionCostsBegin", lei(a.costBegin)), num("AcquisitionAndProductionCostsEnd", lei(a.costEnd)), num("InvestmentSupport", lei(0)), num("AssetLifeYear", a.years), num("AssetAddition", lei(a.added)), num("Transfers", lei(0)), num("AssetDisposal", lei(a.disposed)), num("BookValueBegin", lei(a.begin)), tx("DepreciationMethod", a.method, MIDDLE1), num("DepreciationPercentage", (100 / a.years).toFixed(2)), num("DepreciationForPeriod", lei(a.depreciation)), num("AppreciationForPeriod", lei(a.up)), el("ExtraordinaryDepreciationsForPeriod", el("ExtraordinaryDepreciationForPeriod", tx("ExtraordinaryDepreciationMethod", a.down ? "reevaluare" : "0", MIDDLE1), num("ExtraordinaryDepreciationAmountForPeriod", lei(a.down)))), num("AccumulatedDepreciation", lei(a.accumulated)), num("BookValueEnd", lei(a.end)))))))), el("GeneralLedgerEntries"), el("SourceDocuments", empty("SalesInvoices", "PurchaseInvoices", "Payments", "MovementOfGoods"), el("AssetTransactions", num("NumberOfAssetTransactions", moves.length), moves.map((m) => el("AssetTransaction", tx("AssetTransactionID", m.id, MIDDLE2), tx("AssetID", m.asset, MIDDLE1), num("AssetTransactionType", m.type), tx("Description", m.description, LONG), num("AssetTransactionDate", m.date), tx("TransactionID", m.entry, MIDDLE2, "0"), el("AssetTransactionValuations", el("AssetTransactionValuation", num("AssetValuationType", VALUATION), num("AcquisitionAndProductionCostsOnTransaction", lei(m.cost)), num("BookValueOnTransaction", lei(m.book)), num("AssetTransactionAmount", lei(m.amount)))))))));
}
var VALUATION = "contabil";
function stocksXml(o) {
  const { accounts, products, stock, moves, owner, account } = o.books;
  const nc = new Map(products.map((p) => [p.code, p.nc]));
  const qty = (name, q) => num(name, Number(q.toFixed(6)));
  const received = moves.reduce((s, m) => s + (m.sign > 0 ? m.quantity : 0), 0);
  const issued = moves.reduce((s, m) => s + (m.sign < 0 ? m.quantity : 0), 0);
  return auditFile(header(o, "C"), el("MasterFiles", ledgerAccounts(accounts), empty("Customers", "Suppliers"), el("TaxTable", taxEntry("000", NO_TAX_NAME, [NO_TAX])), unitTable(products.map((p) => p.unit)), empty("AnalysisTypeTable"), el("MovementTypeTable", [...new Set(moves.map((m) => m.type))].sort().map((t) => el("MovementTypeTableEntry", num("MovementType", t), tx("Description", MOVEMENTS[t], LONG)))), productTable(products), stock.length > 0 && el("PhysicalStock", stock.map((x) => el("PhysicalStockEntry", tx("WarehouseID", x.warehouse, MIDDLE1), tx("ProductCode", x.product, MIDDLE2), num("ProductType", "marfa"), num("StockAccountCommodityCode", nc.get(x.product) ?? "0"), num("OwnerID", owner), num("UOMPhysicalStock", x.unit), num("UOMToUOMBaseConversionFactor", 1), num("UnitPrice", lei(x.price)), qty("OpeningStockQuantity", x.openingQuantity), num("OpeningStockValue", lei(x.opening)), qty("ClosingStockQuantity", x.closingQuantity), num("ClosingStockValue", lei(x.closing)), el("StockCharacteristics", num("StockCharacteristic", "0"), num("StockCharacteristicValue", "0"))))), el("Owners", el("Owner", el("CompanyStructure", tx("RegistrationNumber", owner, MIDDLE1), tx("Name", o.company.name, LONG), address("Address", { street: o.company.address, city: o.company.city, county: o.company.county, country: o.company.country })), num("OwnerID", owner), num("AccountID", account))), empty("Assets")), el("GeneralLedgerEntries"), el("SourceDocuments", empty("SalesInvoices", "PurchaseInvoices", "Payments"), el("MovementOfGoods", moves.length > 0 && [num("NumberOfMovementLines", moves.length), qty("TotalQuantityReceived", received), qty("TotalQuantityIssued", issued)], moves.map((m) => el("StockMovement", tx("MovementReference", m.id, MIDDLE1), num("MovementDate", m.date), num("MovementType", m.type), m.document && el("DocumentReference", num("DocumentType", "document"), tx("DocumentNumber", m.document, MIDDLE1)), el("StockMovementLine", num("LineNumber", 1), num("AccountID", account), num("CustomerID", m.supplier ? "0" : owner), num("SupplierID", m.supplier ?? "0"), m.to && el("ShipTo", tx("WarehouseID", m.to, MIDDLE1)), m.from && el("ShipFrom", tx("WarehouseID", m.from, MIDDLE1)), tx("ProductCode", m.product, MIDDLE2), qty("Quantity", m.quantity), num("UnitOfMeasure", m.unit), num("UOMToUOMPhysicalStockConversionFactor", 1), num("BookValue", lei(m.value)), num("MovementSubType", m.type), optional("MovementComments", m.note, LONG)))))));
}

// engine/registers.ts
function balancesOf(r) {
  const none = new Map;
  return booksOf({ ...r, posted: [], purposes: none, invoices: none, creditNotes: none, purchases: none, documentLines: none, parts: none, paid: none, products: none, partners: none }).accounts;
}
var digits = (code) => text(code).replace(/\D/g, "");
var KEPT_ON = { building: "212", equipment: "2131", vehicle: "2133", furniture: "214", software: "208", land: "2111", other: "214" };
var GROUP = { building: "constructii", equipment: "echipamente", vehicle: "transport", furniture: "mobilier", software: "programe", land: "terenuri", other: "altele" };
function assetsOf(r) {
  const codes = new Map(r.accounts.map((a) => [text(a.id), digits(a.code)]));
  const of = (rows, id) => rows.filter((x) => x.asset_id === id);
  const assets = [];
  const moves = [];
  const notes = [];
  for (const a of [...r.assets].sort((x, y) => text(x.code).localeCompare(text(y.code)))) {
    const acquired = day(a.purchase_date);
    const gone = a.status === "disposed" ? day(a.disposed_at) : null;
    if (acquired > r.to || gone && gone < r.from)
      continue;
    const cost = cents(a.purchase_cost);
    const left = gone !== null && gone <= r.to;
    const posted = of(r.depreciation, a.id).filter((x) => x.is_posted && day(x.period_date) <= r.to);
    const changes = of(r.revaluations, a.id).filter((x) => day(x.revaluation_date) <= r.to);
    const lost = (on) => posted.reduce((s, x) => s + (on(day(x.period_date)) ? cents(x.amount) : 0), 0);
    const step = (x) => cents(x.new_value) - cents(x.previous_value);
    const changed = (on) => changes.reduce((s, x) => s + (on(day(x.revaluation_date)) ? step(x) : 0), 0);
    const worth = (date, whole = false) => {
      const on = (d) => d < date || whole && d === date;
      return on(acquired) ? cost - lost(on) + changed(on) : 0;
    };
    const inside = (d) => d >= r.from && d <= r.to;
    const about = { number: text(a.code), partner: text(a.name) };
    const account = codes.get(text(a.asset_account_id)) ?? "";
    if (!account || !inChart(account, r.basis))
      notes.push({ note: "asset_account", ...about });
    if (!text(a.catalogue_code))
      notes.push({ note: "asset_group", ...about });
    const due = of(r.depreciation, a.id).filter((x) => !x.is_posted && day(x.period_date) <= (left ? gone : r.to) && cents(x.amount) !== 0);
    if (due.length)
      notes.push({ note: "depreciation_due", date: day(due[0]?.period_date), ...about, amount: due.reduce((s, x) => s + cents(x.amount), 0) });
    const ups = changes.filter((x) => inside(day(x.revaluation_date)));
    assets.push({
      code: text(a.code),
      name: text(a.name),
      account: account || (KEPT_ON[text(a.category)] ?? "214"),
      acquired,
      group: text(a.catalogue_code) || (GROUP[text(a.category)] ?? "altele"),
      years: Number(a.useful_life_years) || 1,
      method: a.depreciation_method === "declining_balance" ? "degresiva" : "liniara",
      costBegin: acquired < r.from ? cost : 0,
      costEnd: left ? 0 : cost,
      added: inside(acquired) ? cost : 0,
      disposed: left ? worth(gone, true) : 0,
      begin: worth(r.from),
      depreciation: lost(inside),
      up: ups.reduce((s, x) => s + Math.max(step(x), 0), 0),
      down: ups.reduce((s, x) => s + Math.max(-step(x), 0), 0),
      accumulated: left ? 0 : lost(() => true),
      end: left ? 0 : worth(r.to, true)
    });
    const move = (type, date, id, description, amount, entry = "") => inside(date) && moves.push({ id: text(id), asset: text(a.code), type, description, date, entry: text(entry), cost, book: worth(date, true), amount });
    move(ASSET_MOVES.bought, acquired, `${a.id}-in`, "Achizi\u021Bie", cost);
    for (const x of posted)
      if (cents(x.amount) !== 0)
        move(ASSET_MOVES.depreciation, day(x.period_date), x.id, "Amortizare", cents(x.amount), x.journal_entry_id);
    for (const x of changes)
      if (step(x) !== 0)
        move(step(x) > 0 ? ASSET_MOVES.up : ASSET_MOVES.down, day(x.revaluation_date), x.id, "Reevaluare", Math.abs(step(x)));
    for (const x of of(r.transfers, a.id))
      move(ASSET_MOVES.moved, day(x.transfer_date), x.id, `Transfer: ${text(x.from_location) || "-"} \u2192 ${text(x.to_location)}`, 0);
    if (left)
      move(cents(a.disposal_value) ? ASSET_MOVES.sold : ASSET_MOVES.scrapped, gone, `${a.id}-out`, text(a.disposal_reason) || "Scoatere din eviden\u021B\u0103", cents(a.disposal_value), a.disposal_entry_id);
  }
  moves.sort((x, y) => x.date.localeCompare(y.date) || x.asset.localeCompare(y.asset));
  return { accounts: r.balances, assets, moves, notes };
}
var KIND = { in: ["10", 1], out: ["30", -1], return: ["40", 1], transfer: ["80", 0], adjustment: ["110", 1] };
function stocksOf(r) {
  const notes = [];
  const held = new Map;
  const average = { opening: new Map, closing: new Map };
  const names = new Map;
  const nameOf = (id) => {
    const had = names.get(id);
    if (had)
      return had;
    const name = text(r.warehouses.get(id)?.name) || id;
    const own = [...names.values()].includes(name) ? `${name.slice(0, 26)} ${id.slice(0, 8)}` : name;
    names.set(id, own);
    return own;
  };
  const codeOf = (id) => {
    const p = r.products.get(id);
    return text(p?.sku) || id;
  };
  const unitOf = (id) => unitCode(r.products.get(id)?.unit);
  const uncosted = new Set;
  const moves = [];
  for (const m of r.moves) {
    const [type, sign] = KIND[text(m.type)] ?? ["180", 1];
    const product = text(m.product_id);
    const quantity = Number(m.quantity);
    const put = (warehouse, q) => {
      const key = `${warehouse}|${product}`;
      const h = held.get(key) ?? { product, warehouse, opening: 0, closing: 0 };
      if (m.date < r.from)
        h.opening += q;
      h.closing += q;
      held.set(key, h);
    };
    const here = text(m.warehouse_id);
    const there = text(m.destination_warehouse_id);
    put(here, sign === 0 ? -quantity : sign * quantity);
    if (sign === 0 && there)
      put(there, quantity);
    const cost = m.unit_cost != null ? Number(m.unit_cost) : r.costs.get(product) ?? 0;
    if (!cost)
      uncosted.add(product);
    const after = m.avg_cost_after != null ? Number(m.avg_cost_after) : cost;
    if (after) {
      if (m.date < r.from)
        average.opening.set(product, after);
      average.closing.set(product, after);
    }
    if (m.date < r.from)
      continue;
    const who = r.supplierOf(m);
    moves.push({
      id: text(m.id).replace(/-/g, ""),
      date: m.date,
      type,
      sign,
      document: text(m.reference),
      product: codeOf(product),
      unit: unitOf(product),
      quantity,
      value: cents(quantity * cost),
      ...sign > 0 ? { to: nameOf(here) } : { from: nameOf(here) },
      ...sign === 0 && there ? { to: nameOf(there) } : {},
      ...who ? { supplier: partnerCode({ id: text(who.id), name: text(who.name), taxId: text(who.tax_id), city: "", county: "", country: (text(who.country) || "RO").toUpperCase() }).code } : {},
      note: text(m.note)
    });
  }
  for (const id of uncosted)
    notes.push({ note: "stock_cost", number: codeOf(id), partner: text(r.products.get(id)?.name) });
  const used = new Set;
  const stock = [];
  for (const h of held.values()) {
    if (Math.abs(h.opening) < 0.000000001 && Math.abs(h.closing) < 0.000000001 && !r.moves.some((m) => m.date >= r.from && m.product_id === h.product && [m.warehouse_id, m.destination_warehouse_id].includes(h.warehouse)))
      continue;
    const at = (when) => average[when].get(h.product) ?? r.costs.get(h.product) ?? 0;
    used.add(h.product);
    stock.push({
      warehouse: nameOf(h.warehouse),
      product: codeOf(h.product),
      unit: unitOf(h.product),
      price: cents(at("closing")),
      openingQuantity: h.opening,
      opening: cents(h.opening * at("opening")),
      closingQuantity: h.closing,
      closing: cents(h.closing * at("closing"))
    });
  }
  stock.sort((a, b) => a.warehouse.localeCompare(b.warehouse) || a.product.localeCompare(b.product));
  return {
    accounts: r.balances,
    products: [...used].map((id) => ({ code: codeOf(id), goods: true, name: text(r.products.get(id)?.name), unit: unitOf(id), nc: text(r.products.get(id)?.nc_code) || undefined })).sort((a, b) => a.code.localeCompare(b.code)),
    stock,
    moves,
    owner: r.own,
    account: r.account,
    notes
  };
}

// engine/actions.ts
var C = "saft_exports";
var FILES = "saft_files";
var NOTES = "saft_notes";
var PAGE = 500;
var MAX_NOTES = 150;
var NAMED = {
  quarterly: (from) => `${from.slice(0, 7)}_T`,
  assets: (from) => `${from.slice(0, 4)}_active`,
  stocks: (from, to) => `${from}_${to}_stocuri`
};
async function all(host, collection, filter) {
  const out = [];
  for (let after = "";; after = text(out.at(-1)?.id)) {
    const from = after && !("id" in filter) ? { ...filter, id: { gt: after } } : filter;
    const page = from === filter ? out.length / PAGE + 1 : 1;
    const { records } = await host.collections.list(collection, { filter: from, limit: PAGE, page, sort: "id", order: "asc", count: "none" });
    if (!Array.isArray(records))
      throw new Error(`The data API listed ${collection} without records.`);
    out.push(...records);
    if (records.length < PAGE)
      return out;
  }
}
async function installed(read) {
  try {
    return await read;
  } catch (err) {
    if (err.status === 404)
      return [];
    throw err;
  }
}
async function among(host, collection, field, values) {
  const ids = [...new Set(values)].filter(Boolean);
  const out = [];
  for (let i = 0;i < ids.length; i += 100)
    out.push(...await installed(all(host, collection, { [field]: { in: ids.slice(i, i + 100) } })));
  return out;
}
async function linesOf(host, entries) {
  const ids = new Set(entries.map((e) => text(e.id)));
  return (await all(host, "journal_lines", {})).filter((l) => ids.has(text(l.entry_id)));
}
var first = async (host, collection) => (await host.collections.list(collection, { sort: "created_at", order: "asc", limit: 1, count: "none" })).records[0];
var byId = (rows) => new Map(rows.map((r) => [text(r.id), r]));
var grouped = (rows, key) => {
  const m = new Map;
  for (const r of rows.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)))
    m.set(key(r), [...m.get(key(r)) ?? [], r]);
  return m;
};
var iso = (year, month, date) => new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);
async function company(host) {
  let c;
  try {
    c = await first(host, "company_profile");
  } catch (err) {
    if (err.status !== 404)
      throw err;
  }
  if (!c)
    throw new ActionRefusal(409, "company_missing", "Fill in the company details in Invoicing first: the file names the firm.");
  const t = await first(host, "tax_details");
  const cui = cuiOf(c.tax_id);
  const needs = [
    ["a valid tax code (CUI)", cui],
    ["the town", text(c.city)],
    ["the phone", text(c.phone)],
    ["the contact's last name", text(t?.last_name)],
    ["the contact's first name", text(t?.first_name)]
  ];
  const missing = needs.filter(([, v]) => !v).map(([what]) => what);
  if (missing.length)
    throw new ActionRefusal(409, "details_missing", `The file still needs ${missing.join(", ")}: fill in the company details in Invoicing and the details for returns in Accounting.`);
  const basis = basisOf(t?.chart);
  return {
    vat: c.vat_payer !== false,
    basis,
    kind: text(t?.return_kind),
    header: {
      cui,
      name: text(c.legal_name) || text(c.name),
      address: text(c.address),
      city: text(c.city),
      county: text(c.county),
      country: (text(c.country) || "RO").toUpperCase(),
      first_name: text(t?.first_name),
      last_name: text(t?.last_name),
      phone: text(c.phone),
      email: text(c.email) || undefined,
      basis: basis === "ONG" && c.vat_payer !== false ? "ONGE" : basis,
      iban: text(c.iban).replace(/\s/g, "").toUpperCase() || undefined
    }
  };
}
async function records(host, own, from, to) {
  const upTo = (await all(host, "journal_entries", {})).filter((e) => day(e.date) <= to);
  const entries = upTo.filter((e) => e.status === "posted" || e.status === "voided");
  const lines = await linesOf(host, entries);
  const accounts = await all(host, "accounts", {});
  const known = byId(accounts);
  if (lines.some((l) => !known.has(text(l.account_id))))
    throw new ActionRefusal(422, "account_not_readable", "Some lines post to accounts you may not read, so the file would not be whole.");
  const posted = await all(host, "posted_documents", {});
  const invoices = await installed(all(host, "invoices", { status: { neq: "draft" } }));
  const creditNotes = await installed(all(host, "credit_notes", { status: { neq: "draft" } }));
  const purchases = await installed(all(host, "purchase_invoices", {}));
  const inside = (d) => day(d) >= from && day(d) <= to;
  const now = entries.filter((e) => inside(e.date));
  const ids = new Set(now.map((e) => text(e.id)));
  const numbers = new Set(now.map((e) => text(e.reference).replace(/^VOID-/, "")).filter(Boolean));
  const touched = posted.filter((p) => ids.has(text(p.entry_id)) || numbers.has(text(p.document_number)));
  const of = (collection, field) => touched.map((p) => text(p[field]).split(":")).filter(([c]) => c === collection).map(([, id]) => id);
  const soldLines = await among(host, "invoice_lines", "invoice_id", of("invoices", "root"));
  const noteLines = await among(host, "credit_note_lines", "credit_note_id", of("credit_notes", "key"));
  const boughtLines = await among(host, "purchase_lines", "invoice_id", of("purchase_invoices", "root"));
  const divided = await among(host, "purchase_parts", "document_id", touched.filter((p) => p.kind === "purchase").map((p) => text(p.id)));
  const keys = new Map(touched.map((p) => [text(p.id), text(p.key)]));
  const received = await among(host, "invoice_payments", "id", of("invoice_payments", "key"));
  const paid = await among(host, "purchase_payments", "id", of("purchase_payments", "key"));
  const loose = creditNotes.filter((n) => !n.original_invoice_id).map((n) => text(n.client_id));
  const notes = [];
  const about = (d) => ({ date: day(d.issue_date), number: text(d.number), partner: text(d.client_name ?? d.supplier_name), amount: cents(d.total) });
  const row = new Map(posted.map((p) => [text(p.key), p]));
  for (const [collection, docs] of [
    ["invoices", invoices.filter((i) => i.doc_type === "invoice" && i.status !== "cancelled")],
    ["credit_notes", creditNotes],
    ["purchase_invoices", purchases.filter((i) => ["approved", "partially_paid", "paid", "received"].includes(text(i.status)))]
  ]) {
    for (const d of docs)
      if (inside(d.issue_date) && !row.get(`${collection}:${d.id}`)?.entry_id)
        notes.push({ note: "not_posted", ...about(d) });
  }
  for (const p of posted) {
    if (!inside(p.document_date))
      continue;
    const it = { date: day(p.document_date), number: text(p.document_number), partner: text(p.partner), amount: cents(p.amount) };
    if (p.status === "problem" && ["receipt", "payment", "revaluation", "cost_of_goods", "till", "expenses", "payroll"].includes(text(p.kind)))
      notes.push({ note: "not_posted", ...it });
    else if (p.to_check)
      notes.push({ note: "posting_check", ...it });
  }
  for (const e of upTo)
    if (e.status === "draft" && inside(e.date))
      notes.push({ note: "drafts", date: day(e.date), number: text(e.reference), partner: text(e.description).slice(0, 120) });
  return {
    notes,
    records: {
      from,
      to,
      own,
      accounts,
      entries,
      lines,
      posted,
      purposes: new Map((await all(host, "posting_accounts", {})).map((a) => [text(a.purpose), text(a.account_id)])),
      invoices: byId(invoices),
      creditNotes: byId(creditNotes),
      purchases: byId(purchases),
      documentLines: new Map([
        ...grouped(soldLines, (l) => `invoices:${l.invoice_id}`),
        ...grouped(noteLines, (l) => `credit_notes:${l.credit_note_id}`),
        ...grouped(boughtLines, (l) => `purchase_invoices:${l.invoice_id}`)
      ]),
      parts: grouped(divided, (p) => keys.get(text(p.document_id))),
      paid: new Map([...received.map((p) => [`invoice_payments:${p.id}`, p]), ...paid.map((p) => [`purchase_payments:${p.id}`, p])]),
      products: byId(await among(host, "products", "id", [...soldLines, ...boughtLines].map((l) => text(l.product_id)))),
      partners: byId(await among(host, "partners", "id", [...loose, ...lines.map((l) => text(l.partner_id)).filter(Boolean)]))
    }
  };
}
async function ledger(host, own, from, to) {
  const entries = (await all(host, "journal_entries", {})).filter((e) => day(e.date) <= to && (e.status === "posted" || e.status === "voided"));
  const lines = await linesOf(host, entries);
  const accounts = await all(host, "accounts", {});
  return { accounts, balances: balancesOf({ from, to, own, accounts, entries, lines }) };
}
var unknownAccounts = (balances, basis) => balances.filter((a) => !inChart(a.account, basis)).map((a) => ({ note: "account_code", number: a.account, partner: a.name }));
async function makeAssets(host, c, from, to) {
  const assets = await installed(all(host, "assets", {}));
  if (!assets.length)
    throw new ActionRefusal(409, "no_assets", "The register of Fixed Assets is empty: there is no file to make.");
  const { accounts, balances } = await ledger(host, `00${c.header.cui}`, from, to);
  const books = assetsOf({
    basis: c.basis,
    from,
    to,
    accounts,
    balances,
    assets,
    depreciation: await all(host, "asset_depreciation", { period_date: { lte: to } }),
    revaluations: await all(host, "asset_revaluations", { revaluation_date: { lte: to } }),
    transfers: await all(host, "asset_transfers", { transfer_date: { gte: from, lte: to } })
  });
  return {
    xml: assetsXml({ company: c.header, from, to, created: todayIn(host.timezone), books }),
    notes: [...unknownAccounts(balances, c.basis), ...books.notes],
    counts: { entries_count: books.moves.length }
  };
}
async function makeStocks(host, c, from, to) {
  const own = `00${c.header.cui}`;
  const found = (await installed(all(host, "stock_movements", {}))).map((m) => ({ ...m, date: todayIn(host.timezone, new Date(String(m.created_at))) }));
  const moves = found.filter((m) => m.date <= to).sort((a, b) => text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id)));
  if (!moves.length)
    throw new ActionRefusal(409, "no_stock", "Nothing moved in Inventory up to the end of this period: there is no file to make.");
  const { accounts, balances } = await ledger(host, own, from, to);
  const products = await among(host, "products", "id", moves.map((m) => text(m.product_id)));
  const kept = (await all(host, "posting_accounts", { purpose: "stock" }))[0]?.account_id;
  const orderLines = byId(await among(host, "purchase_order_lines", "id", moves.filter((m) => m.date >= from).map((m) => text(m.po_line_id))));
  const orders = byId(await among(host, "purchase_orders", "id", [...orderLines.values()].map((l) => text(l.po_id))));
  const partners = byId(await among(host, "partners", "id", [...orders.values()].map((o) => text(o.supplier_id))));
  const items = await among(host, "stock_items", "product_id", products.map((p) => text(p.id)));
  const books = stocksOf({
    from,
    own,
    balances,
    account: text(byId(accounts).get(text(kept))?.code).replace(/\D/g, "") || "371",
    moves,
    products: byId(products),
    warehouses: byId(await all(host, "warehouses", {})),
    costs: new Map(items.map((i) => [text(i.product_id), Number(i.avg_cost ?? i.cost_price ?? 0)])),
    supplierOf: (m) => partners.get(text(orders.get(text(orderLines.get(text(m.po_line_id))?.po_id))?.supplier_id))
  });
  if (!books.stock.length)
    throw new ActionRefusal(409, "no_stock", "There was no stock in this period: there is no file to make.");
  return {
    xml: stocksXml({ company: c.header, from, to, created: todayIn(host.timezone), books }),
    notes: [...unknownAccounts(balances, c.basis), ...books.notes],
    counts: { entries_count: books.moves.length }
  };
}
var makeBooks = (quarterly) => async (host, c, from, to) => {
  const read = await records(host, `00${c.header.cui}`, from, to);
  if (!read.records.entries.length)
    throw new ActionRefusal(409, "nothing_booked", "Nothing is booked up to the end of this period. Start posting documents in Accounting first.");
  const books = booksOf({ ...read.records, basis: c.basis });
  return {
    xml: d406Xml({ company: c.header, quarterly, from, to, created: todayIn(host.timezone), books }),
    notes: [...read.notes, ...books.notes],
    counts: { entries_count: books.journals.flatMap((j) => j.entries).length, sales_count: books.sales.length, purchases_count: books.purchases.length, payments_count: books.payments.length }
  };
};
async function compute(host, exp, make) {
  const id = text(exp.id);
  const from = day(exp.period_start);
  const to = day(exp.period_end);
  const c = await company(host);
  const { xml, notes, counts } = await make(host, c, from, to);
  const [file] = await all(host, FILES, { export_id: id });
  if (file)
    await host.collections.update(FILES, text(file.id), { xml });
  else
    await host.collections.insert(FILES, { export_id: id, xml });
  for (const old of await all(host, NOTES, { export_id: id }))
    await host.collections.delete(NOTES, text(old.id));
  for (const x of notes.slice(0, MAX_NOTES)) {
    await host.collections.insert(NOTES, {
      export_id: id,
      note: x.note,
      document_date: x.date || null,
      document_number: x.number || null,
      partner: x.partner || null,
      amount: x.amount ? x.amount / 100 : null
    });
  }
  return host.collections.update(C, id, {
    ...counts,
    notes_count: notes.length,
    file_name: `D406_${c.header.cui}_${NAMED[text(exp.kind)]?.(from, to) ?? from.slice(0, 7)}.xml`
  }, { expect: { status: ["draft"] } });
}
async function load(host, id) {
  const exp = await host.collections.read(C, id);
  if (!exp)
    throw new ActionRefusal(404, "export_not_found", "No such file.");
  return exp;
}
async function draft(host, id) {
  const exp = await load(host, id);
  if (exp.status !== "draft")
    throw new ActionRefusal(409, "export_filed", "A file that was filed stays as it is; make another one for the period to correct it.");
  return exp;
}
var generate = async (input, host) => {
  const { year, month, ...d } = input;
  const c = await company(host);
  const kind = d.kind || (c.vat && (!c.kind || c.kind === "monthly") ? "monthly" : "quarterly");
  if (kind === "quarterly" && month % 3)
    throw new ActionRefusal(400, "bad_period", "A quarterly file is for months 3, 6, 9 and 12.");
  const from = iso(year, kind === "quarterly" ? month - 2 : month, 1);
  const to = iso(year, month + 1, 0);
  if (from > todayIn(host.timezone))
    throw new ActionRefusal(400, "future_period", "This period has not begun.");
  return begin(host, kind, from, to, makeBooks(kind === "quarterly"));
};
async function begin(host, kind, from, to, make) {
  const same = (e) => day(e.period_start) === from && day(e.period_end) === to && (["assets", "stocks"].includes(kind) ? e.kind === kind : !["assets", "stocks"].includes(text(e.kind)));
  const begun = (await all(host, C, { status: "draft" })).find(same);
  return compute(host, begun ?? await host.collections.insert(C, { kind, period_start: from, period_end: to, status: "draft" }), make);
}
var generateAssets = async (input, host) => {
  const { year } = input;
  if (iso(year, 1, 1) > todayIn(host.timezone))
    throw new ActionRefusal(400, "future_period", "This period has not begun.");
  return begin(host, "assets", iso(year, 1, 1), iso(year, 12, 31), makeAssets);
};
var generateStocks = async (input, host) => {
  const { from, to } = input;
  if (from > to)
    throw new ActionRefusal(400, "bad_period", "The period ends before it begins.");
  if (from > todayIn(host.timezone))
    throw new ActionRefusal(400, "future_period", "This period has not begun.");
  return begin(host, "stocks", from, to, makeStocks);
};
var refresh = async (input, host) => {
  const exp = await draft(host, input.id);
  return compute(host, exp, exp.kind === "assets" ? makeAssets : exp.kind === "stocks" ? makeStocks : makeBooks(exp.kind === "quarterly"));
};
var download = async (input, host) => {
  const { id } = input;
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const [file] = await all(host, FILES, { export_id: id });
  if (typeof file?.xml !== "string")
    throw new ActionRefusal(404, "not_generated", "This file has not been made yet.");
  const stored = await host.files.put(new TextEncoder().encode(file.xml), { contentType: "application/xml" });
  return { file: stored.id };
};
var recordFiling = async (input, host) => {
  const { id, anaf_ref } = input;
  await draft(host, id);
  return host.collections.update(C, id, { status: "filed", filed_at: new Date().toISOString(), anaf_ref: anaf_ref || null }, { expect: { status: ["draft"] } });
};
var remove = async (input, host) => {
  const { id } = input;
  await draft(host, id);
  await host.collections.delete(C, id);
  return { id };
};
var saftActions = { generate, generateAssets, generateStocks, refresh, download, recordFiling, remove };

// engine/index.ts
var extension = {
  actions: saftActions
};
var engine_default = extension;
export {
  engine_default as default
};
