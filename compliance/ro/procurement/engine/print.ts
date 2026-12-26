// A purchase order and a reception note (NIR) as they are printed. Both are
// Romanian documents, so their words are. The engine's PDF draws headings, text
// and tables, and no styles.

type Row = Record<string, unknown>;

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
/** `2026-01-05` as `05.01.2026`. */
const day = (v: unknown) => String(v ?? '').slice(0, 10).split('-').reverse().join('.');
const money = (v: unknown) => Number(v ?? 0).toFixed(2);
const quantity = (v: unknown) => String(Number(v ?? 0));
/** A place left to be written by hand. */
const BLANK = '....................................';

const th = (name: string, right = false) => `<th${right ? ' align="right"' : ''}>${name}</th>`;
const td = (value: string, right = false) => `<td${right ? ' align="right"' : ''}>${value}</td>`;
const line = (name: string, value: unknown) => (value ? `${name}: ${esc(value)}<br>` : '');

/** A party's own block; `null` is one nothing is recorded about, left to be filled in by hand. */
const party = (title: string, p: Row | null) => `<div><h3>${title}</h3>
${p ? `<strong>${esc(p.name)}</strong><br>${line('CUI', p.cui)}${line('Reg. com.', p.reg_com)}${line('Adresa', p.address)}${line('IBAN', p.iban)}${line('Banca', p.bank)}${line('Telefon', p.phone)}${line('E-mail', p.email)}` : `${BLANK}<br>CUI: ${BLANK}<br>Adresa: ${BLANK}`}</div>`;

const signatures = (names: string[]) =>
  `<table><tr>${names.map((n) => td(`${n}<br><br><br>${BLANK.slice(0, 24)}`)).join('')}</tr></table>`;

const page = (title: string, number: unknown, date: unknown, body: string) => `<!DOCTYPE html><html lang="ro"><head><meta charset="UTF-8"></head><body>
<h1>${title}</h1><div>nr. ${esc(number)} din ${esc(day(date))}</div>${body}</body></html>`;

export function orderHtml(order: Row, lines: Row[], buyer: Row | null, supplier: Row): string {
  const cur = esc(order.currency);
  const state = { draft: 'CIORNĂ, neaprobată', cancelled: 'ANULATĂ' }[String(order.status)];
  return page(
    `COMANDĂ DE ACHIZIȚIE${state ? ` (${state})` : ''}`,
    order.number,
    order.date,
    `<div>${party('Cumpărător', buyer)}${party('Furnizor', supplier)}</div>
<p>${esc(order.description)}</p>
<table><tr>${th('Nr.')}${th('Denumire')}${th('U.M.')}${th('Cantitate', true)}${th('Preț unitar', true)}${th('TVA %', true)}${th('Valoare', true)}${th('TVA', true)}</tr>
${lines.map((l, i) => `<tr>${td(String(i + 1))}${td(esc(l.description))}${td(esc(l.unit))}${td(quantity(l.quantity), true)}${td(money(l.unit_price), true)}${td(quantity(l.vat_rate), true)}${td(money(l.total), true)}${td(money(l.vat), true)}</tr>`).join('\n')}</table>
<table>
<tr>${td('Valoare fără TVA')}${td(`${money(order.subtotal)} ${cur}`, true)}</tr>
<tr>${td('TVA')}${td(`${money(order.vat_total)} ${cur}`, true)}</tr>
<tr>${td('<strong>TOTAL</strong>')}${td(`<strong>${money(order.total)} ${cur}</strong>`, true)}</tr></table>
${order.notes ? `<p><strong>Observații:</strong> ${esc(order.notes)}</p>` : ''}
${signatures(['Întocmit', 'Aprobat', 'Confirmat de furnizor'])}`,
  );
}

/** What the reception note and differences record (cod 14-3-1A) asks for; what is not recorded is left to be filled in. */
export function receptionHtml(note: Row, lines: Row[], order: Row | null, buyer: Row | null): string {
  return page(
    `NOTĂ DE RECEPȚIE ȘI CONSTATARE DE DIFERENȚE${note.status === 'draft' ? ' (CIORNĂ, neconfirmată)' : ''}`,
    note.number,
    note.date,
    `<div>${party('Unitatea', buyer)}
<div><h3>Furnizor</h3><strong>${esc(note.supplier_name)}</strong><br>
Document însoțitor: ${esc(note.supplier_document) || BLANK}<br>${order ? `Comanda: ${esc(order.number)} din ${esc(day(order.date))}` : ''}</div></div>
<table><tr>${th('Nr.')}${th('Denumire')}${th('U.M.')}${th('Cantitate conform documentelor', true)}${th('Cantitate recepționată', true)}${th('Diferență', true)}${th('Preț unitar', true)}${th('Valoare', true)}</tr>
${lines.map((l, i) => {
  const off = Math.round((Number(l.received_qty) - Number(l.ordered_qty)) * 1e6) / 1e6;
  return `<tr>${td(String(i + 1))}${td(esc(l.description))}${td(esc(l.unit))}${td(quantity(l.ordered_qty), true)}${td(quantity(l.received_qty), true)}${td(off ? `${off > 0 ? '+' : ''}${off}` : '-', true)}${td(money(l.unit_price), true)}${td(money(l.total), true)}</tr>`;
}).join('\n')}
<tr><td colspan="7"><strong>TOTAL (${esc(note.currency)})</strong></td>${td(`<strong>${money(note.total_value)}</strong>`, true)}</tr></table>
<p><strong>Diferențe constatate:</strong> ${esc(note.discrepancies) || '-'}</p>
${signatures(['Comisia de recepție', 'Primit în gestiune', 'Data'])}`,
  );
}
