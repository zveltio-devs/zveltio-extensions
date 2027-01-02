// ANAF's nomenclatures, as far as the file uses them: tax codes, units, payment
// mechanisms, counties, the nature of an account and the codes of partners.
// Source: RO_SAFT_SchemaDefCod, 16 February 2026 (static.anaf.ro).

export type Row = Record<string, unknown>;
export const text = (v: unknown) => String(v ?? '').trim();
export const day = (v: unknown) => String(v ?? '').slice(0, 10);

/** What is not VAT, or has nothing to do with a tax: type 000, code 000000. */
export const NO_TAX = '000000';

/** The VAT codes the file writes: their rate, and what they are for. */
export const TAX_CODES: Record<string, [rate: number, description: string]> = {
  310301: [0, 'Livrări intracomunitare de bunuri, scutite'],
  310303: [0, 'Livrări intracomunitare de bunuri, scutite conform art. 294 alin. (2) lit. b) și c)'],
  310304: [0, 'Livrare de bunuri cu locul livrării în afara României'],
  310305: [0, 'Prestare de servicii cu locul prestării în afara UE'],
  310307: [0, 'Prestări de servicii intracomunitare (B2B)'],
  310312: [0, 'Livrări și prestări supuse măsurilor de simplificare (taxare inversă)'],
  310313: [0, 'Livrări de bunuri scutite cu drept de deducere (exporturi)'],
  310314: [0, 'Livrări și prestări scutite cu drept de deducere, altele decât exporturile'],
  310317: [19, 'Regularizări taxă colectată 19%'],
  310318: [9, 'Regularizări taxă colectată 9%'],
  310319: [5, 'Regularizări taxă colectată 5%'],
  310324: [0, 'Operațiuni care nu intră în sfera de aplicare a TVA'],
  310326: [0, 'Livrări și prestări scutite fără drept de deducere'],
  310335: [19, 'Livrări și prestări cu TVA la încasare 19%'],
  310336: [9, 'Livrări și prestări cu TVA la încasare 9%'],
  310337: [5, 'Livrări și prestări cu TVA la încasare 5%'],
  310344: [21, 'Livrări și prestări taxabile cu 21%'],
  310350: [21, 'Livrări și prestări cu TVA la încasare 21%'],
  310351: [11, 'Livrări și prestări taxabile cu 11%'],
  310354: [11, 'Livrări și prestări cu TVA la încasare 11%'],
  310357: [9, 'Livrări de locuințe taxabile cu 9%'],
  310358: [9, 'Livrări de locuințe cu TVA la încasare 9%'],
  300204: [21, 'Achiziții intracomunitare de bunuri 21%'],
  300205: [11, 'Achiziții intracomunitare de bunuri 11%'],
  300504: [21, 'Achiziții de servicii din afara UE, taxare inversă 21%'],
  300505: [11, 'Achiziții de servicii din afara UE, taxare inversă 11%'],
  300704: [21, 'Achiziții de servicii intracomunitare 21%'],
  300705: [11, 'Achiziții de servicii intracomunitare 11%'],
  300906: [21, 'Achiziții supuse măsurilor de simplificare 21%'],
  300907: [11, 'Achiziții supuse măsurilor de simplificare 11%'],
  301101: [19, 'Achiziții taxabile cu 19%'],
  301102: [9, 'Achiziții taxabile cu 9%'],
  301103: [5, 'Achiziții taxabile cu 5%'],
  301104: [21, 'Achiziții taxabile cu 21%'],
  301105: [11, 'Achiziții taxabile cu 11%'],
  301204: [21, 'Achiziții de bunuri din import 21%'],
  301205: [11, 'Achiziții de bunuri din import 11%'],
  301301: [19, 'Achiziții cu TVA la încasare 19%'],
  301302: [9, 'Achiziții cu TVA la încasare 9%'],
  301303: [5, 'Achiziții cu TVA la încasare 5%'],
  301305: [21, 'Achiziții cu TVA la încasare 21%'],
  301306: [11, 'Achiziții cu TVA la încasare 11%'],
  308302: [0, 'Achiziții scutite de taxă sau neimpozabile'],
  380200: [0, 'Notă închidere TVA'],
};

/** VAT booked by hand, by what Accounting keeps with it (`vat_kind`). */
export const byHand = (kind: string, on: string): string | undefined => {
  const [what, rate] = kind.split('_') as [string, string];
  if (what === 'sold') return soldAt(Number(rate), on, false);
  if (what === 'bought') return boughtAt(Number(rate), false);
  return { import_21: '301204', import_11: '301205' }[kind];
};

/** How much of the VAT of a purchase is taken back, as Accounting keeps it. */
export type Deduct = 'full' | 'half' | 'none';
/**
 * A purchase whose VAT is not all taken back has the same code in another
 * series: 34 is the half that is, 39 the half that is not, 35 the whole that is
 * not (nomenclature of August 2025). Two halves are two lines.
 */
export const boughtFor = (code: string, deduct: Deduct): string[] =>
  !code.startsWith('30') || deduct === 'full' ? [code] : (deduct === 'half' ? ['34', '39'] : ['35']).map((series) => series + code.slice(2));
export const notTaken = (code: string) => /^3[59]/.test(code);
for (const [code, [rate, what]] of Object.entries(TAX_CODES)) {
  if (!code.startsWith('30') || rate === 0) continue;
  TAX_CODES[`34${code.slice(2)}`] = [rate, `${what}, deductibil 50%`];
  TAX_CODES[`39${code.slice(2)}`] = [rate, `${what}, nedeductibil 50%`];
  TAX_CODES[`35${code.slice(2)}`] = [rate, `${what}, nedeductibil`];
}

const SOLD: Record<number, string> = { 21: '310344', 11: '310351', 19: '310317', 9: '310318', 5: '310319' };
const SOLD_CASH: Record<number, string> = { 21: '310350', 11: '310354', 19: '310335', 9: '310336', 5: '310337' };
/** 9% since August 2025 is only for the homes of Legea 141/2025 art. III. */
export const soldAt = (rate: number, on: string, cash: boolean) =>
  rate === 9 && on >= '2025-08-01' ? (cash ? '310358' : '310357') : (cash ? SOLD_CASH : SOLD)[rate];

const BOUGHT: Record<number, string> = { 21: '301104', 11: '301105', 19: '301101', 9: '301102', 5: '301103' };
const BOUGHT_CASH: Record<number, string> = { 21: '301305', 11: '301306', 19: '301301', 9: '301302', 5: '301303' };
export const boughtAt = (rate: number, cash: boolean) => (cash ? BOUGHT_CASH : BOUGHT)[rate];
/** The code of VAT that waits for the money, as the code it has once it is due. */
export const dueCode = (code: string): string => {
  if (/^3[459]/.test(code)) return code.slice(0, 2) + dueCode(`30${code.slice(2)}`).slice(2);
  for (const [cash, due] of [
    [SOLD_CASH, SOLD],
    [BOUGHT_CASH, BOUGHT],
  ] as const) {
    const rate = Object.keys(cash).find((r) => cash[Number(r)] === code);
    if (rate) return due[Number(rate)] as string;
  }
  return code === '310358' ? '310357' : code;
};

export const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE EL GR HU IE IT LV LT LU MT NL PL PT SK SI ES SE XI'.split(' '));

/** Bought abroad: goods from the Union, services from it, services from elsewhere. `reduced` is what owes its VAT at 11%. */
export const boughtAbroad = (country: string, goods: boolean, reduced: boolean) =>
  EU.has(country) ? (goods ? (reduced ? '300205' : '300204') : reduced ? '300705' : '300704') : goods ? NO_TAX : reduced ? '300505' : '300504';
/** Bought in Romania with the VAT owed by the buyer. */
export const reversedAt = (reduced: boolean) => (reduced ? '300907' : '300906');

export type NoteKind =
  | 'not_posted'
  | 'drafts'
  | 'posting_check'
  | 'partner_code'
  | 'partner_address'
  | 'no_partner'
  | 'account_code'
  | 'vat_by_hand'
  | 'exemption'
  | 'zero_rate'
  | 'import'
  | 'foreign_vat'
  | 'earlier_period'
  | 'asset_account'
  | 'asset_group'
  | 'depreciation_due'
  | 'stock_cost';

/** Where a sale without VAT goes; the VAT return in `finance/accounting` puts it in the row of the same meaning. */
export function untaxed(regime: string, reason: string, country: string, goods: boolean): { code: string; note?: NoteKind } {
  const abroad = country !== 'RO';
  const inEu = abroad && EU.has(country);
  const outside = goods ? '310304' : inEu ? '310307' : '310305';
  if (regime === 'not_registered') return { code: NO_TAX };
  if (regime === 'reverse_charge') return { code: abroad ? outside : '310312' };
  if (regime === 'non_taxable') return { code: abroad ? outside : '310324' };
  const why = reason.toLowerCase();
  if (/\b294\b/.test(why) && /alin\.?\s*\(?2\)?/.test(why)) return { code: /lit\.?\s*[bc]\b/.test(why) ? '310303' : '310301' };
  if (/\b294\b/.test(why) && /alin\.?\s*\(?1\)?/.test(why) && /lit\.?\s*[ab]\b/.test(why)) return { code: '310313' };
  if (/\b29[456]\b/.test(why)) return { code: '310314' };
  if (/\b292\b/.test(why)) return { code: '310326' };
  return { code: inEu && goods ? '310301' : '310326', note: 'exemption' };
}

/** What an account says of what was bought: goods in classes 2 and 3 and as materials, else a service. */
export const isGoods = (account: string) => /^(2|3|409[1-3]|60[1-46-8])/.test(account);

/** The accounts of three digits of each chart. ANAF's validator refuses an account that does not begin with one of the chart the file names. */
const CHARTS = {
  // The general chart (OMFP 1802/2014).
  A:
    '101 103 104 105 106 107 108 109 117 121 129 141 149 151 161 162 166 167 168 169 ' +
    '201 203 205 206 207 208 211 212 213 214 215 216 217 223 224 227 231 235 261 262 263 264 265 266 267 269 280 281 290 291 293 296 ' +
    '301 302 303 308 321 322 323 326 327 328 331 332 341 345 346 347 348 351 354 356 357 358 361 368 371 378 381 388 391 392 393 394 395 396 397 398 ' +
    '401 403 404 405 408 409 411 413 418 419 421 423 424 425 426 427 428 431 436 437 438 441 442 444 445 446 447 448 451 453 455 456 457 458 461 462 463 466 467 471 472 473 475 478 481 482 490 491 495 496 ' +
    '501 505 506 507 508 509 511 512 518 519 531 532 541 542 581 591 595 596 598 ' +
    '601 602 603 604 605 606 607 608 609 611 612 613 614 615 616 617 618 621 622 623 624 625 626 627 628 635 641 642 643 644 645 646 651 652 654 655 658 663 664 665 666 667 668 681 686 691 694 695 697 698 ' +
    '701 702 703 704 705 706 707 708 709 711 712 721 722 725 741 751 754 755 758 761 762 764 765 766 767 768 781 786 794 ' +
    '801 802 803 804 805 806 807 808 809 891 892 ' +
    '901 902 903 921 922 923 924 925 931 933',
  // IFRS (OMFP 2844/2016), non-profit (OMFP 3103/2017), and the ASF's: leasing and investment, insurance brokers, private pensions.
  IFRS:
    '101 102 103 104 105 106 107 108 109 117 118 121 129 141 149 151 161 162 166 167 168 169 203 205 206 207 208 211 212 213 214 215 216 218 223 224 227 231 235 241 ' +
    '251 261 262 263 264 265 266 267 269 280 281 284 285 290 291 293 294 295 296 301 302 303 308 311 321 322 323 326 327 328 331 332 341 345 346 347 348 351 354 356 ' +
    '357 358 361 368 371 378 381 388 391 392 393 394 395 396 397 398 401 403 404 405 406 408 409 411 413 418 419 421 422 423 424 425 426 427 428 431 436 437 438 441 ' +
    '442 444 445 446 447 448 451 453 455 456 457 458 461 462 463 464 465 466 467 471 472 473 474 475 476 478 481 482 490 491 494 495 496 505 506 507 508 509 511 512 ' +
    '518 519 531 532 541 542 581 595 596 598 601 602 603 604 605 606 607 608 609 611 612 613 614 615 616 617 618 621 622 623 624 625 626 627 628 635 641 642 643 644 ' +
    '645 646 651 652 653 654 655 656 657 658 661 662 663 664 665 666 667 668 681 685 686 691 692 693 694 695 697 698 701 702 703 704 705 706 707 708 709 711 712 713 ' +
    '721 722 725 741 751 753 754 755 756 757 758 761 762 763 764 765 766 767 768 781 786 792 794 801 802 803 804 805 806 807 808 809 891 892 901 902 903 921 922 923 ' +
    '924 925 931 933',
  ONG:
    '101 105 106 107 113 114 115 116 117 121 129 151 162 166 167 168 169 201 203 205 207 208 211 212 213 214 215 217 223 224 227 231 261 262 265 267 269 280 281 290 ' +
    '291 293 296 301 302 303 308 321 322 323 326 327 328 331 332 341 345 346 347 348 351 354 356 357 358 361 368 371 378 381 388 391 392 393 394 395 396 397 398 401 ' +
    '403 404 405 408 409 411 413 418 419 421 422 423 424 425 426 427 428 431 436 437 438 441 442 444 445 446 447 448 451 453 458 461 462 471 472 473 475 481 482 485 ' +
    '490 491 495 496 501 506 508 509 511 512 518 519 531 532 541 542 550 581 591 596 598 601 602 603 604 605 606 607 608 609 611 612 613 614 615 616 617 618 621 622 ' +
    '623 624 625 626 627 628 635 641 642 644 645 646 652 653 654 655 656 657 658 663 664 665 666 667 668 681 686 691 695 698 701 702 703 704 705 706 707 708 709 711 ' +
    '712 721 722 731 732 733 734 735 736 737 738 741 754 755 758 761 762 764 765 766 767 768 781 786 791 798 801 802 803 805 807 808 891 892 901 902 903 921 922 923 ' +
    '924 925 931 933',
  NORMA39:
    '101 102 103 104 105 106 107 108 109 117 118 121 129 141 149 151 161 162 166 167 168 169 203 205 207 208 211 212 213 214 215 223 224 231 235 241 251 261 262 263 ' +
    '264 265 267 269 280 281 282 284 290 291 292 293 294 296 302 303 308 311 322 323 332 351 392 394 395 401 403 404 405 406 408 409 411 413 418 419 421 422 423 424 ' +
    '425 426 427 428 431 437 438 441 442 444 445 446 447 448 451 452 455 456 457 458 461 462 471 472 473 475 478 481 482 491 494 495 496 503 505 506 507 508 509 511 ' +
    '512 518 519 531 532 541 542 581 591 593 595 596 597 598 602 603 604 605 609 611 612 613 614 621 622 623 624 625 626 627 628 635 641 642 643 644 645 652 653 654 ' +
    '655 656 657 658 661 663 664 665 666 667 668 681 685 686 691 692 698 704 705 706 708 711 721 722 725 741 753 754 755 756 757 758 761 762 763 764 765 766 767 768 ' +
    '781 786 792 801 802 803 805 807 808 821 822 823 824 825 841 844 846 851 891 892',
  NORMA36:
    '101 102 103 104 105 106 107 108 109 117 121 129 141 149 151 161 162 166 167 168 169 201 203 205 207 208 211 212 213 214 215 231 235 261 262 263 264 265 267 269 ' +
    '280 281 290 291 293 296 302 303 392 401 408 409 411 412 413 414 415 418 419 421 422 423 424 425 426 427 428 431 436 437 438 441 442 443 444 445 446 447 448 451 ' +
    '453 455 456 457 458 461 462 463 464 465 471 472 473 475 481 482 491 495 496 501 505 506 508 509 511 512 531 532 541 542 581 591 595 596 598 602 603 605 609 611 ' +
    '612 613 614 615 621 622 623 624 625 626 627 628 633 635 641 642 643 644 645 646 652 654 655 656 658 663 664 665 666 667 668 681 686 691 698 704 705 706 707 709 ' +
    '721 722 725 741 754 755 758 761 762 764 765 766 767 768 781 786 801 802 803 805 807 808 809 836 891 892',
  NORMA14:
    '101 103 104 105 106 107 108 109 117 121 129 141 149 150 151 161 162 166 167 168 169 201 203 205 207 208 211 212 213 214 223 224 231 261 263 264 265 267 269 270 ' +
    '279 280 281 290 291 293 296 302 303 322 323 392 401 403 404 405 408 409 411 413 418 419 421 423 424 425 426 427 428 431 436 437 438 441 442 444 445 446 447 448 ' +
    '451 452 453 455 456 457 458 459 461 462 463 471 472 473 475 481 482 491 495 496 501 505 506 508 509 511 512 518 519 520 526 527 528 529 531 532 541 542 581 591 ' +
    '595 596 598 602 603 604 605 608 609 611 612 613 614 615 620 621 622 623 624 625 626 627 628 635 641 642 643 644 645 646 652 654 655 658 663 664 665 666 667 668 ' +
    '681 686 691 698 704 705 706 708 721 722 741 754 755 758 761 762 763 764 765 766 767 768 781 786 800 801 802 803 805 806 807 808 891 892',
};
/** The chart a firm keeps its books by, as `TaxAccountingBasis` names it. */
export type Basis = keyof typeof CHARTS;
const INDEX = Object.fromEntries(Object.entries(CHARTS).map(([basis, list]) => [basis, new Set(list.split(' '))])) as Record<Basis, Set<string>>;
export const basisOf = (v: unknown): Basis => (Object.hasOwn(CHARTS, text(v)) ? (text(v) as Basis) : 'A');
export const inChart = (account: string, basis: Basis = 'A') => INDEX[basis].has(account.slice(0, 3));

/** The nature of an account in the general chart (OMFP 1802/2014): those that can stand on either side, else by the ledger's type. */
const EITHER = /^(103[138]|117|121|308|348|368|378|388|4428|451|453|456|473|481|482|581|711|712)/;
export const natureOf = (code: string, type: string) =>
  EITHER.test(code) ? 'Bifunctional' : type === 'asset' || type === 'expense' ? 'Activ' : 'Pasiv';

/** Units of UN/ECE Recommendation 20, by how a person writes them; the same words as `compliance/ro/efactura`. */
const UNITS: Record<string, string> = {
  buc: 'H87', bucata: 'H87', bucati: 'H87', bucată: 'H87', bucăți: 'H87', piece: 'H87', pcs: 'H87',
  kg: 'KGM', kilogram: 'KGM',
  g: 'GRM', gram: 'GRM',
  t: 'TNE', to: 'TNE', tona: 'TNE', tone: 'TNE', tonne: 'TNE', tonă: 'TNE',
  l: 'LTR', litru: 'LTR', litri: 'LTR', litre: 'LTR',
  ml: 'MLT',
  m: 'MTR', metru: 'MTR', metri: 'MTR',
  km: 'KMT',
  mp: 'MTK', m2: 'MTK',
  mc: 'MTQ', m3: 'MTQ',
  ora: 'HUR', oră: 'HUR', ore: 'HUR', h: 'HUR', hour: 'HUR',
  zi: 'DAY', zile: 'DAY', day: 'DAY',
  luna: 'MON', lună: 'MON', luni: 'MON', month: 'MON',
  an: 'ANN', ani: 'ANN', year: 'ANN',
  set: 'SET', pereche: 'PR',
};
export const UNIT_NAMES: Record<string, string> = {
  H87: 'bucată', KGM: 'kilogram', GRM: 'gram', TNE: 'tonă', LTR: 'litru', MLT: 'mililitru', MTR: 'metru', KMT: 'kilometru',
  MTK: 'metru pătrat', MTQ: 'metru cub', HUR: 'oră', DAY: 'zi', MON: 'lună', ANN: 'an', SET: 'set', PR: 'pereche',
  KWH: 'kilowatt oră', MWH: 'megawatt oră', MIN: 'minut', WEE: 'săptămână', CMT: 'centimetru', MMT: 'milimetru', C62: 'unu',
};
/** A unit as its code; one that is not known is `C62`, "one". */
export function unitCode(unit: unknown): string {
  const raw = text(unit);
  const known = UNITS[raw.toLowerCase().replace(/[.\s]/g, '')];
  return known ?? (raw.toUpperCase() in UNIT_NAMES ? raw.toUpperCase() : 'C62');
}

/** How a payment was made: ANAF's method and mechanism, which go in pairs. */
export const PAID_BY: Record<string, [method: string, mechanism: string]> = {
  cash: ['01', '10'],
  transfer: ['03', '42'],
  card: ['03', '48'],
  check: ['03', '20'],
  offset: ['03', '97'],
  other: ['99', '1'],
};

const COUNTIES: Record<string, string> = Object.fromEntries(
  ('alba AB,arad AR,arges AG,bacau BC,bihor BH,bistrita-nasaud BN,botosani BT,brasov BV,braila BR,buzau BZ,caras-severin CS,calarasi CL,cluj CJ,constanta CT,covasna CV,' +
    'dambovita DB,dolj DJ,galati GL,giurgiu GR,gorj GJ,harghita HR,hunedoara HD,ialomita IL,iasi IS,ilfov IF,maramures MM,mehedinti MH,mures MS,neamt NT,olt OT,prahova PH,' +
    'satu mare SM,salaj SJ,sibiu SB,suceava SV,teleorman TR,timis TM,tulcea TL,vaslui VS,valcea VL,vrancea VN,bucuresti B')
    .split(',')
    .map((x) => [x.slice(0, x.lastIndexOf(' ')), x.slice(x.lastIndexOf(' ') + 1)]),
);
const COUNTY_CODES = new Set(Object.values(COUNTIES));
/** `RO-CJ` for Cluj, CJ, județul Cluj or RO-CJ; empty for what is not a county. */
export function countyCode(v: unknown): string {
  const plain = text(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(judetul|jud\.?|municipiul|mun\.?)\s+/, '');
  const short = plain.replace(/^ro-/, '').toUpperCase();
  const code = COUNTIES[plain] ?? (COUNTY_CODES.has(short) ? short : /^(sector|bucharest)/.test(plain) ? 'B' : '');
  return code ? `RO-${code}` : '';
}

const checked = (digits: string, weights: number[]) => {
  const own = digits.slice(0, -1).split('').reverse();
  return own.reduce((s, d, i) => s + Number(d) * (weights[weights.length - 1 - i] as number), 0);
};
/** A Romanian tax code without its RO, or null when its check digit is wrong. */
export function cuiOf(v: unknown): string | null {
  const cui = text(v).toUpperCase().replace(/^RO/, '').replace(/\s/g, '').replace(/^0+/, '');
  if (!/^\d{2,10}$/.test(cui)) return null;
  return ((checked(cui, [7, 5, 3, 2, 1, 7, 5, 3, 2]) * 10) % 11) % 10 === Number(cui.at(-1)) ? cui : null;
}
const cnpOf = (v: unknown): string | null => {
  const cnp = text(v);
  if (!/^[1-9]\d{12}$/.test(cnp)) return null;
  const rest = checked(cnp, [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9]) % 11;
  return (rest === 10 ? 1 : rest) === Number(cnp.at(-1)) ? cnp : null;
};

export interface Who {
  /** The partner's record, or nothing for one typed only on the document. */
  id?: string | null;
  name: string;
  taxId?: unknown;
  individual?: boolean;
  city?: string;
  county?: string;
  country: string;
}

/** The code ANAF knows a partner by: its kind (two digits), then its own code. `sure` is false when the tax code is missing or wrong. */
export function partnerCode(w: Who): { code: string; sure: boolean } {
  const country = w.country === 'GR' ? 'EL' : w.country;
  const own = (w.id || w.name.normalize('NFD')).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 30) || 'X';
  if (country === 'RO') {
    const cnp = cnpOf(w.taxId);
    if (cnp) return { code: `03${cnp}`, sure: true };
    const cui = cuiOf(w.taxId);
    if (cui) return { code: `00${cui}`, sure: true };
    return { code: `04${own}`, sure: w.individual === true && !text(w.taxId) };
  }
  const eu = EU.has(country);
  const vat = text(w.taxId).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const bare = vat.startsWith(country) ? vat.slice(country.length) : country === 'EL' && vat.startsWith('GR') ? vat.slice(2) : vat;
  if (bare) return { code: `${eu ? '01' : '02'}${country}${bare}`.slice(0, 35), sure: true };
  return { code: `${eu ? '05' : '06'}${country}${own}`.slice(0, 35), sure: w.individual === true || !eu };
}

/** What moves stock, by ANAF's list ("Nomenclator stocuri"). */
export const MOVEMENTS: Record<string, string> = { 10: 'Achiziție', 30: 'Vânzare', 40: 'Retur produse vândute', 80: 'Transfer intern', 110: 'Plus de inventar' };
/** And assets ("Nomenclator imobilizări"). */
export const ASSET_MOVES = { bought: '10', sold: '20', depreciation: '30', moved: '40', scrapped: '50', down: '60', up: '70' } as const;
