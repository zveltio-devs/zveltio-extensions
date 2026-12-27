import { afterEach, describe, expect, it, setSystemTime } from 'bun:test';
import { warning } from './filing';

// biome-ignore lint/suspicious/noExplicitAny: rows of the data API
type Any = any;

const row = (n: string, file_by: string, extra: Any = {}) => ({ id: n, invoice_number: n, buyer_name: 'Ana Pop', status: 'draft', file_by, ...extra });
const host = (rows: Any[]): Any => ({ timezone: 'Europe/Bucharest', collections: { list: async () => ({ records: rows }) } });

describe('the morning warning', () => {
  afterEach(() => {
    setSystemTime();
  });

  it('names each invoice, its last day and what holds it back', async () => {
    setSystemTime(new Date('2026-12-28T05:20:00Z'));
    const rows = [
      row('F-1', '2026-12-24', { status: 'rejected' }),
      row('F-2', '2026-12-28', { problem: 'Missing: buyer_city' }),
      row('F-3', '2026-12-29'),
    ];
    const m = (await warning(host(rows), {}))!;
    expect(m.subject).toBe('e-Factura: termen depășit la 1 din 3 facturi netrimise');
    expect(m.text).toContain('- F-1, Ana Pop: termen depășit 24.12.2026, refuzată de ANAF\n');
    expect(m.text).toContain('- F-2, Ana Pop: termen 28.12.2026, are date de completat\n');
    expect(m.text).toContain('- F-3, Ana Pop: termen 29.12.2026\n');
    expect(m.text).not.toContain('Legătura cu ANAF');
    expect((await warning(host(rows.slice(2)), { last_error: 'expired' }))!.text).toContain('Legătura cu ANAF are o problemă');
  });

  it('is short however many there are', async () => {
    setSystemTime(new Date('2026-12-28T05:20:00Z'));
    const m = (await warning(host(Array.from({ length: 45 }, (_, i) => row(`F-${i}`, '2026-12-29'))), {}))!;
    expect(m.text.match(/^- F-/gm)).toHaveLength(30);
    expect(m.text).toContain('și încă 15');
  });

  it('nothing on a day off, and nothing when all is filed', async () => {
    setSystemTime(new Date('2026-12-27T05:20:00Z'));
    expect(await warning(host([row('F-1', '2026-12-24')]), {})).toBeNull();
    setSystemTime(new Date('2026-12-28T05:20:00Z'));
    expect(await warning(host([]), {})).toBeNull();
  });
});
