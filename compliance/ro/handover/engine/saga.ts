// The files that SAGA C. reads ("Import date", XML): invoices, receipts and
// payments. Tags and codes: manual.sagasoft.ro/sagac/topic-76-import-date.html,
// read on 28 December 2026. Dates are DD.MM.YYYY and decimals have a point.
import { xmlText } from '@zveltio/sdk/xlsx';

export type Party = { name: string; tax_id?: string; reg_no?: string; country?: string; county?: string; city?: string; address?: string; iban?: string; bank?: string };
export type Line = { description: string; unit?: string; quantity: number; price: number; /** Cents. */ net: number; rate: number; /** Cents. */ vat: number };
export type Document = {
  id: string;
  number: string;
  date: string;
  due?: string;
  currency: string;
  supplier: Party;
  client: Party;
  reverse: boolean;
  /** VAT is due when the money comes. */
  on_payment: boolean;
  lines: Line[];
};
export type Money = { date: string; number: string; /** Cents. */ amount: number; account: string; text: string; document_id: string; document_number: string; tax_id: string; currency: string };

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
export const roDay = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
export const amount = (cents: number) => (cents / 100).toFixed(2);
const yes = (v: boolean) => (v ? 'Da' : 'Nu');
const num = (v: number) => String(Math.round(v * 1e6) / 1e6);
const tag = (name: string, v: unknown) => `<${name}>${xmlText(v)}</${name}>`;
/** A tag the manual marks as optional: left out when there is nothing to say. */
const maybe = (name: string, v: unknown) => (v ? tag(name, v) : '');

/** `cents` of one share after another so that together they are exactly `total`: the last one takes the difference. */
export function settle(shares: number[], total: number): number[] {
  if (!shares.length) return shares;
  const out = [...shares];
  out[out.length - 1] = (out.at(-1) as number) + total - out.reduce((s, x) => s + x, 0);
  return out;
}

export function invoicesXml(documents: Document[]): string {
  const one = (d: Document) =>
    `<Factura><Antet>${[
      tag('FurnizorNume', d.supplier.name),
      tag('FurnizorCIF', d.supplier.tax_id),
      tag('FurnizorNrRegCom', d.supplier.reg_no),
      tag('FurnizorCapital', ''),
      tag('FurnizorTara', d.supplier.country || 'RO'),
      tag('FurnizorLocalitate', d.supplier.city),
      tag('FurnizorJudet', d.supplier.county),
      tag('FurnizorAdresa', d.supplier.address),
      tag('FurnizorBanca', d.supplier.bank),
      tag('FurnizorIBAN', d.supplier.iban),
      tag('FurnizorInformatiiSuplimentare', ''),
      tag('ClientNume', d.client.name),
      tag('ClientInformatiiSuplimentare', ''),
      tag('ClientCIF', d.client.tax_id),
      tag('ClientNrRegCom', d.client.reg_no),
      maybe('ClientJudet', d.client.county),
      maybe('ClientTara', d.client.country || 'RO'),
      tag('ClientLocalitate', d.client.city),
      tag('ClientAdresa', d.client.address),
      tag('ClientBanca', d.client.bank),
      tag('ClientIBAN', d.client.iban),
      tag('FacturaNumar', d.number),
      tag('FacturaData', roDay(d.date)),
      tag('FacturaScadenta', roDay(d.due || d.date)),
      tag('FacturaTaxareInversa', yes(d.reverse)),
      tag('FacturaTVAIncasare', yes(d.on_payment)),
      maybe('FacturaTip', d.reverse ? 'T' : ''),
      tag('FacturaInformatiiSuplimentare', ''),
      maybe('FacturaMoneda', d.currency === 'RON' ? '' : d.currency),
    ].join('')}</Antet><Detalii><Continut>${d.lines
      .map(
        (l, i) =>
          `<Linie>${[
            tag('LinieNrCrt', i + 1),
            tag('Descriere', l.description),
            tag('UM', l.unit),
            tag('Cantitate', num(l.quantity)),
            tag('Pret', num(l.price)),
            tag('Valoare', amount(l.net)),
            tag('ProcTVA', num(l.rate)),
            tag('TVA', amount(l.vat)),
          ].join('')}</Linie>`,
      )
      .join('')}</Continut></Detalii>${tag('FacturaID', d.id)}</Factura>`;
  return `${HEAD}<Facturi>\n${documents.map(one).join('\n')}\n</Facturi>\n`;
}

export function moneyXml(root: 'Incasari' | 'Plati', rows: Money[]): string {
  return `${HEAD}<${root}>\n${rows
    .map(
      (r) =>
        `<Linie>${[
          tag('Data', roDay(r.date)),
          tag('Numar', r.number),
          tag('Suma', amount(r.amount)),
          tag('Cont', r.account),
          tag('Explicatie', r.text),
          tag('FacturaID', r.document_id),
          tag('FacturaNumar', r.document_number),
          maybe('CodFiscal', r.tax_id),
          maybe('Moneda', r.currency === 'RON' ? '' : r.currency),
        ].join('')}</Linie>`,
    )
    .join('\n')}\n</${root}>\n`;
}
