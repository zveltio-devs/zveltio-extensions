// A sale as printed on a till printer's roll. It is not a fiscal receipt, and says so.

type Row = Record<string, unknown>;

const ro = {
  receipt: 'BON',
  refunded: 'RAMBURSAT',
  tax_id: 'CUI',
  vat: 'TVA',
  subtotal: 'Total fără TVA',
  points: 'Reducere din puncte',
  total: 'TOTAL',
  paid: 'Plătit',
  cash: 'numerar',
  card: 'card',
  transfer: 'transfer bancar',
  voucher: 'voucher',
  customer: 'Client',
  earned: 'Puncte câștigate',
  thanks: 'Vă mulțumim!',
  not_fiscal: 'Acesta nu este un bon fiscal.',
};

type Words = typeof ro;

const WORDS: Record<string, Words> = {
  ro,
  en: {
    receipt: 'RECEIPT',
    refunded: 'REFUNDED',
    tax_id: 'Tax ID',
    vat: 'VAT',
    subtotal: 'Total without VAT',
    points: 'Points discount',
    total: 'TOTAL',
    paid: 'Paid',
    cash: 'cash',
    card: 'card',
    transfer: 'bank transfer',
    voucher: 'voucher',
    customer: 'Customer',
    earned: 'Points earned',
    thanks: 'Thank you!',
    not_fiscal: 'This is not a fiscal receipt.',
  },
  de: {
    receipt: 'BELEG',
    refunded: 'ERSTATTET',
    tax_id: 'Steuernummer',
    vat: 'MwSt.',
    subtotal: 'Summe ohne MwSt.',
    points: 'Punkterabatt',
    total: 'GESAMT',
    paid: 'Bezahlt',
    cash: 'bar',
    card: 'Karte',
    transfer: 'Überweisung',
    voucher: 'Gutschein',
    customer: 'Kunde',
    earned: 'Gesammelte Punkte',
    thanks: 'Vielen Dank!',
    not_fiscal: 'Dies ist kein Kassenbeleg im steuerlichen Sinn.',
  },
  fr: {
    receipt: 'REÇU',
    refunded: 'REMBOURSÉ',
    tax_id: 'N° fiscal',
    vat: 'TVA',
    subtotal: 'Total hors TVA',
    points: 'Remise fidélité',
    total: 'TOTAL',
    paid: 'Payé',
    cash: 'espèces',
    card: 'carte',
    transfer: 'virement',
    voucher: 'bon',
    customer: 'Client',
    earned: 'Points gagnés',
    thanks: 'Merci !',
    not_fiscal: 'Ceci n’est pas un ticket fiscal.',
  },
  es: {
    receipt: 'RECIBO',
    refunded: 'REEMBOLSADO',
    tax_id: 'NIF',
    vat: 'IVA',
    subtotal: 'Total sin IVA',
    points: 'Descuento por puntos',
    total: 'TOTAL',
    paid: 'Pagado',
    cash: 'efectivo',
    card: 'tarjeta',
    transfer: 'transferencia',
    voucher: 'vale',
    customer: 'Cliente',
    earned: 'Puntos ganados',
    thanks: '¡Gracias!',
    not_fiscal: 'Este no es un tique fiscal.',
  },
  it: {
    receipt: 'RICEVUTA',
    refunded: 'RIMBORSATO',
    tax_id: 'Partita IVA',
    vat: 'IVA',
    subtotal: 'Totale senza IVA',
    points: 'Sconto punti',
    total: 'TOTALE',
    paid: 'Pagato',
    cash: 'contanti',
    card: 'carta',
    transfer: 'bonifico',
    voucher: 'buono',
    customer: 'Cliente',
    earned: 'Punti guadagnati',
    thanks: 'Grazie!',
    not_fiscal: 'Questo non è uno scontrino fiscale.',
  },
  hu: {
    receipt: 'BLOKK',
    refunded: 'VISSZATÉRÍTVE',
    tax_id: 'Adószám',
    vat: 'Áfa',
    subtotal: 'Összesen áfa nélkül',
    points: 'Pontkedvezmény',
    total: 'ÖSSZESEN',
    paid: 'Fizetve',
    cash: 'készpénz',
    card: 'kártya',
    transfer: 'átutalás',
    voucher: 'utalvány',
    customer: 'Ügyfél',
    earned: 'Szerzett pontok',
    thanks: 'Köszönjük!',
    not_fiscal: 'Ez nem adóügyi nyugta.',
  },
  nl: {
    receipt: 'BON',
    refunded: 'TERUGBETAALD',
    tax_id: 'Btw-nummer',
    vat: 'Btw',
    subtotal: 'Totaal zonder btw',
    points: 'Puntenkorting',
    total: 'TOTAAL',
    paid: 'Betaald',
    cash: 'contant',
    card: 'kaart',
    transfer: 'overschrijving',
    voucher: 'tegoedbon',
    customer: 'Klant',
    earned: 'Verdiende punten',
    thanks: 'Bedankt!',
    not_fiscal: 'Dit is geen fiscale kassabon.',
  },
  pl: {
    receipt: 'POTWIERDZENIE',
    refunded: 'ZWRÓCONO',
    tax_id: 'NIP',
    vat: 'VAT',
    subtotal: 'Razem bez VAT',
    points: 'Rabat za punkty',
    total: 'RAZEM',
    paid: 'Zapłacono',
    cash: 'gotówka',
    card: 'karta',
    transfer: 'przelew',
    voucher: 'bon',
    customer: 'Klient',
    earned: 'Zdobyte punkty',
    thanks: 'Dziękujemy!',
    not_fiscal: 'To nie jest paragon fiskalny.',
  },
};

const n = (v: unknown) => Number(v ?? 0);
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Every value printed is free text somebody typed. */
const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** `lines` in the order they were rung up; `firm` is invoicing's company profile, if there is one to read. */
export function receiptHtml(order: Row, lines: Row[], firm: Row | undefined, timezone: string, language: unknown, currency: string): string {
  const lang = String(language) in WORDS ? String(language) : 'ro';
  const w = WORDS[lang];
  const num = (v: unknown) =>
    new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n(v)).replace(/\s/g, ' ');
  const qty = (v: unknown) => new Intl.NumberFormat(lang, { maximumFractionDigits: 3 }).format(n(v)).replace(/\s/g, ' ');
  const at = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short', timeZone: timezone })
    .format(new Date(String(order.created_at)))
    .replace(/\s/g, ' ');
  const row = (label: string, value: string, bold = false) => {
    const cell = (s: string) => (bold ? `<b>${s}</b>` : s);
    return `<tr><td>${cell(label)}</td><td align="right">${cell(value)}</td></tr>`;
  };
  // The VAT of each rate, rounded a line at a time as the sale was, so the rates add up to its VAT.
  const vat = new Map<number, number>();
  for (const l of lines) {
    const net = round2(n(l.quantity) * n(l.unit_price) * (1 - n(l.discount) / 100));
    const rate = n(l.tax_rate);
    vat.set(rate, round2((vat.get(rate) ?? 0) + n(l.total) - net));
  }
  const place = [firm?.address, firm?.city].filter(Boolean).map(esc).join(', ');
  const head = [
    firm && `<b>${esc(firm.legal_name || firm.name)}</b>`,
    place,
    firm?.tax_id && `${w.tax_id}: ${esc(firm.tax_id)}`,
    firm?.phone && esc(firm.phone),
  ].filter(Boolean);
  const center = (text: string) => `<tr><td colspan="2" align="center">${text}</td></tr>`;
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"></head><body>
<table>${head.map((h) => center(String(h))).join('')}
${center(`<b>${w.receipt} ${esc(order.number)}</b>`)}${center(at)}${order.status === 'refunded' ? center(`<b>${w.refunded}</b>`) : ''}</table>
<table>${lines
    .map((l) => {
      const less = n(l.discount) > 0 ? ` -${qty(l.discount)}%` : '';
      return row(`${esc(l.product_name)}<br>${qty(l.quantity)} x ${num(l.unit_price)}${less} + ${w.vat} ${qty(l.tax_rate)}%`, num(l.total));
    })
    .join('')}</table>
<table>${row(w.subtotal, num(order.subtotal))}
${[...vat].sort(([a], [b]) => b - a).map(([rate, tax]) => row(`${w.vat} ${qty(rate)}%`, num(tax))).join('')}
${n(order.loyalty_discount) > 0 ? row(w.points, `-${num(order.loyalty_discount)}`) : ''}
${row(w.total, `${num(order.total)} ${currency}`, true)}
${row(w.paid, w[order.payment_method as 'cash'] ?? esc(order.payment_method))}
${order.customer_name ? row(w.customer, esc(order.customer_name)) : ''}
${n(order.loyalty_points_earned) > 0 ? row(w.earned, String(n(order.loyalty_points_earned))) : ''}</table>
<table>${center(w.thanks)}${center(w.not_fiscal)}</table>
</body></html>`;
}
