// The one file the accountant gets: the registers as a workbook, the files that
// SAGA C. reads, and the e-Factura documents. Its words are Romanian, as the
// accountant's are.
import { writeXlsx, type XlsxCell, type XlsxSheet, type ZipEntry, zip } from '@zveltio/sdk/xlsx';
import type { Booked, Month, NoteKind, Payment } from './month.js';
import { invoicesXml, moneyXml, roDay } from './saga.js';

const NOTES: Record<NoteKind, string> = {
  draft_invoice: 'Factura este încă ciornă, deci nu este în pachet',
  cancelled: 'Factură anulată: numărul este folosit, nu este nimic de înregistrat',
  not_in_efactura: 'Nu este încă acceptată în e-Factura',
  only_in_efactura: 'Emisă direct în e-Factura: XML-ul este în pachet, dar nu și în registre',
  not_approved: 'Firma nu a aprobat încă această factură',
  no_document: 'Introdusă manual: documentul nu este în pachet',
  unreadable: 'Factură primită prin e-Factura care nu s-a putut înregistra',
  no_tax_code: 'Partenerul nu are cod fiscal',
  no_exchange_rate: 'Factură în valută fără curs: lipsesc valorile în lei',
  came_late: 'Înregistrată după ce luna ei a fost predată: luna aceea se pregătește din nou',
};
const METHODS: Record<string, string> = { cash: 'Numerar', card: 'Card', transfer: 'Transfer', check: 'Cec', other: 'Altele' };

const lei = (cents: number) => cents / 100;
const at = (date: string): XlsxCell => (date ? { date } : null);

function invoices(name: string, side: 'supplier' | 'client', of: Booked[]): XlsxSheet {
  return {
    name,
    columns: [['Data', 11], ['Număr', 16], ['Tip', 11], [side === 'client' ? 'Client' : 'Furnizor', 34], ['Cod fiscal', 14], ['Scadență', 11], ['Monedă', 9], ['Curs', 9], ['Valoare', 14, 'amount'], ['TVA', 13, 'amount'], ['Total', 14, 'amount'], ['Valoare lei', 14, 'amount'], ['TVA lei', 13, 'amount'], ['Total lei', 14, 'amount'], ['Mențiuni TVA', 18]],
    rows: of.map((d) => {
      const ron = (c: number): XlsxCell => (d.exchange === null ? null : Math.round(c * d.exchange) / 100);
      return [
        at(d.date), d.number, d.credit ? 'Storno' : 'Factură', d[side].name, d[side].tax_id ?? null, at(d.due ?? ''), d.currency, d.currency === 'RON' ? null : d.exchange && String(d.exchange),
        lei(d.net), lei(d.vat), lei(d.total), ron(d.net), ron(d.vat), ron(d.total), d.reverse ? 'Taxare inversă' : d.on_payment ? 'TVA la încasare' : null,
      ];
    }),
  };
}

/** The base and the VAT of each rate, which a return is checked against. */
function rates(m: Month): XlsxSheet {
  const rows: XlsxCell[][] = [];
  for (const [what, of] of [['Emise', m.issued], ['Primite', m.received]] as const) {
    const sums = new Map<number, [number, number]>();
    for (const d of of)
      for (const l of d.lines) {
        const [net, vat] = sums.get(l.rate) ?? [0, 0];
        sums.set(l.rate, [net + l.net * (d.exchange ?? 0), vat + l.vat * (d.exchange ?? 0)]);
      }
    for (const [rate, [net, vat]] of [...sums].sort(([a], [b]) => b - a)) rows.push([what, `${rate}%`, Math.round(net) / 100, Math.round(vat) / 100]);
  }
  return { name: 'TVA pe cote', columns: [['Facturi', 12], ['Cota', 9], ['Bază lei', 16, 'amount'], ['TVA lei', 16, 'amount']], rows };
}

const money = (name: string, who: string, of: Payment[]): XlsxSheet => ({
  name,
  columns: [['Data', 11], ['Document', 18], [who, 34], ['Cod fiscal', 14], ['Factura', 16], ['Metoda', 12], ['Cont', 9], ['Monedă', 9], ['Suma', 14, 'amount']],
  rows: of.map((p) => [at(p.date), p.number, p.partner, p.tax_id, p.document_number, METHODS[p.method] ?? p.method, p.account, p.currency, lei(p.amount)]),
});

const ABOUT = (firm: string, month: string) => `Documentele firmei ${firm}, luna ${month}

registre.xlsx     facturi emise și primite, încasări, plăți, TVA pe cote și ce este de verificat
saga/             fișiere pentru SAGA C. (Import date): F_ facturi, I_ încasări, P_ plăți
efactura/emise    XML-ul facturilor emise prin e-Factura
efactura/primite  arhivele ANAF ale facturilor primite

Bonurile casei de marcat și extrasele de cont nu sunt în acest pachet.
`;

export async function handoverZip(m: Month, firm: { name: string; cui: string }, to: string): Promise<Uint8Array> {
  const book = await writeXlsx(
    [
      invoices('Facturi emise', 'client', m.issued),
      invoices('Facturi primite', 'supplier', m.received),
      money('Încasări', 'Client', m.receipts),
      money('Plăți', 'Furnizor', m.payments),
      rates(m),
      {
        name: 'De verificat',
        columns: [['Ce este de verificat', 70], ['Data', 11], ['Număr', 16], ['Partener sau detalii', 40], ['Suma', 14, 'amount']],
        rows: m.notes.map((n) => [NOTES[n.note], at(n.date ?? ''), n.number ?? null, n.partner ?? null, n.amount === undefined ? null : lei(n.amount)]),
      },
    ],
    to,
  );
  const on = roDay(to).replaceAll('.', '-');
  const entries: ZipEntry[] = [
    { name: 'citeste-ma.txt', bytes: ABOUT(firm.name, to.slice(5, 7) + '.' + to.slice(0, 4)) },
    { name: 'registre.xlsx', bytes: book },
  ];
  // Several invoices in a file are allowed: one for what goes to sales, one for what goes to purchases.
  if (m.issued.length) entries.push({ name: `saga/F_${firm.cui}_iesiri_${on}.xml`, bytes: invoicesXml(m.issued) });
  if (m.received.length) entries.push({ name: `saga/F_${firm.cui}_intrari_${on}.xml`, bytes: invoicesXml(m.received) });
  if (m.receipts.length) entries.push({ name: `saga/I_${on}.xml`, bytes: moneyXml('Incasari', m.receipts) });
  if (m.payments.length) entries.push({ name: `saga/P_${on}.xml`, bytes: moneyXml('Plati', m.payments) });
  return zip([...entries, ...m.files], to);
}
