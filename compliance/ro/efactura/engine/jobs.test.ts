// The ANAF jobs as the engine runs them: the PACKED `engine/jobs.js`, in the
// engine's own job runner (`runJobProcess`, ADR 0022 and 0062 d6), confined by the kernel — every
// collection call and every request a message the test answers. The answers
// stand in for the data API and for ANAF; each request is also checked against
// the job's manifest `egress`, which is all the engine would let it reach.
import { beforeAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDays, fileBy, isWorkingDay } from './deadline';

const todayIn = (timeZone: string) => new Date().toLocaleDateString('sv-SE', { timeZone });

// biome-ignore lint/suspicious/noExplicitAny: engine modules imported by path
type Any = any;
type Row = Record<string, Any>;

const ENGINE = join(import.meta.dir, '../../../../../zveltio/packages/engine/src');
const manifest = JSON.parse(readFileSync(join(import.meta.dir, '../manifest.json'), 'utf8'));
const code = new Uint8Array(readFileSync(join(import.meta.dir, 'jobs.js')));

let runJobProcess: (r: Any) => Promise<void>;

beforeAll(async () => {
  process.env.ZVELTIO_EXT_TRANSPORT = 'process';
  ({ runJobProcess } = await import(join(ENGINE, 'lib/extensions/job-runner.ts')));
}, 120_000);

const b64 = (s: string | Uint8Array) => Buffer.from(s).toString('base64');

interface Answer {
  status?: number;
  body?: string | Uint8Array;
  type?: string;
}
type Route = (req: { url: URL; method: string; headers: Headers; body: string }) => Answer | Promise<Answer>;

/** An in-memory data API and a scripted ANAF, as one job's host. */
function world(routes: Record<string, Route>) {
  const store: Record<string, Map<string, Row>> = {};
  const table = (c: string) => (store[c] ??= new Map());
  const seen: { method: string; url: string; headers: Headers; body: string }[] = [];
  const mails: Row[] = [];
  const put = (c: string, row: Row) => {
    const r = { id: crypto.randomUUID(), tenant_id: 't1', ...row };
    table(c).set(r.id, r);
    return r;
  };
  const matches = (r: Row, filter: Row = {}) =>
    Object.entries(filter).every(([k, v]) => {
      if (!v || typeof v !== 'object') return r[k] === v;
      if (Array.isArray(v.in)) return v.in.includes(r[k]);
      if (v.null) return r[k] == null;
      if (v.gte !== undefined) return r[k] != null && r[k] >= v.gte;
      throw new Error(`filter ${JSON.stringify(v)}`);
    });
  async function run(job: string, input: unknown) {
    const def = manifest.jobs.find((j: Row) => j.name === job);
    const call = async (name: string, a: Any[]) => {
      switch (name) {
        case 'collections.read':
          return table(a[0]).get(a[1]) ?? null;
        case 'collections.list':
          return { records: [...table(a[0]).values()].filter((r) => matches(r, a[1]?.filter)) };
        case 'collections.insert':
          // The collection's own default.
          return put(a[0], a[0] === 'efactura_invoices' ? { status: 'draft', ...a[1] } : a[1]);
        case 'collections.update': {
          const row = table(a[0]).get(a[1]);
          for (const [f, vs] of Object.entries((a[3]?.expect ?? {}) as Record<string, Any[]>)) {
            if (!vs.map(String).includes(String(row?.[f]))) {
              throw Object.assign(new Error('precondition failed'), { status: 409, code: 'precondition_failed' });
            }
          }
          const next = { ...row, ...a[2] };
          table(a[0]).set(a[1], next);
          return next;
        }
        case 'mail.send':
          mails.push(a[0]);
          return null;
        case 'fetch': {
          const req = a[0] as { url: string; method: string; headers: [string, string][]; body: string | null };
          const url = new URL(req.url);
          expect(def.egress).toContain(url.host);
          const headers = new Headers(req.headers);
          const body = req.body ? Buffer.from(req.body, 'base64').toString('utf8') : '';
          seen.push({ method: req.method, url: req.url, headers, body });
          const route = routes[`${req.method} ${url.origin}${url.pathname}`];
          if (!route) throw new Error(`no ANAF stub for ${req.method} ${req.url}`);
          const ans = await route({ url, method: req.method, headers, body });
          return {
            url: req.url,
            redirected: false,
            status: ans.status ?? 200,
            statusText: '',
            headers: [['content-type', ans.type ?? 'text/plain']],
            body: b64(ans.body ?? ''),
          };
        }
      }
      throw new Error(`unexpected host call ${name}`);
    };
    await runJobProcess({
      extName: manifest.name,
      code,
      job,
      input,
      timezone: 'Europe/Bucharest',
      memoryMb: def.memoryMb ?? 128,
      timeoutSeconds: 30,
      call,
    });
  }
  return { table, put, run, seen, mails };
}

const IDP = 'https://logincert.anaf.ro/anaf-oauth2/v1';
const API = 'https://api.anaf.ro/test/FCTEL/rest';
const tokens = (n: string) => () => ({
  type: 'application/json',
  body: JSON.stringify({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600 }),
});
const hello: Route = ({ headers }) =>
  headers.get('authorization')?.startsWith('Bearer access-') ? { body: 'hello zveltio' } : { status: 401 };
const later = () => new Date(Date.now() + 3600_000).toISOString();
const settingsRow = (extra: Row = {}) => ({
  scope: 'tenant',
  environment: 'test',
  seller_cif: 'RO18547290',
  client_id: 'cid',
  client_secret: 'csecret',
  callback_url: 'https://erp.example.ro/ext/compliance/ro/efactura/oauth/callback',
  access_token: 'access-0',
  refresh_token: 'refresh-0',
  token_expires_at: later(),
  ...extra,
});

describe('connect', () => {
  it('trades the code for tokens with the stored client and callback, then checks hello', async () => {
    const w = world({ [`POST ${IDP}/token`]: tokens('1'), 'GET https://api.anaf.ro/TestOauth/jaxrs/hello': hello });
    const s = w.put('efactura_settings', settingsRow({ access_token: null, refresh_token: null, last_error: 'old' }));
    await w.run('connect', { settings_id: s.id, code: 'the-code' });
    const form = new URLSearchParams(w.seen[0]!.body);
    expect(Object.fromEntries(form)).toMatchObject({
      grant_type: 'authorization_code',
      code: 'the-code',
      client_id: 'cid',
      client_secret: 'csecret',
      redirect_uri: s.callback_url,
    });
    const after = w.table('efactura_settings').get(s.id)!;
    expect(after.access_token).toBe('access-1');
    expect(after.refresh_token).toBe('refresh-1');
    expect(Date.parse(after.token_expires_at)).toBeGreaterThan(Date.now());
    expect(after.last_verified_at).toBeTruthy();
    expect(after.last_error).toBeNull();
  }, 30_000);

  it('records a refused token request and ends without a retry', async () => {
    const w = world({ [`POST ${IDP}/token`]: () => ({ status: 400, body: 'invalid_grant' }) });
    const s = w.put('efactura_settings', settingsRow({ access_token: null }));
    await w.run('connect', { settings_id: s.id, code: 'stale' });
    expect(w.table('efactura_settings').get(s.id)!.last_error).toContain('invalid_grant');
  }, 30_000);
});

describe('submit', () => {
  function filed(w: ReturnType<typeof world>, extra: Row = {}) {
    const inv = w.put('efactura_invoices', { status: 'submitting', seller_cui: '18547290', ...extra });
    w.put('efactura_files', { invoice_id: inv.id, xml: '<Invoice>x</Invoice>' });
    return inv;
  }

  it('uploads the stored XML for the filing CIF, refreshing an expiring token first', async () => {
    const w = world({
      [`POST ${IDP}/token`]: tokens('2'),
      [`POST ${API}/upload`]: ({ url, headers, body }) => {
        expect(url.searchParams.get('cif')).toBe('18547290');
        expect(url.searchParams.get('standard')).toBe('UBL');
        expect(headers.get('authorization')).toBe('Bearer access-2');
        expect(body).toBe('<Invoice>x</Invoice>');
        return { body: '<header ExecutionStatus="0" index_incarcare="5001234"/>' };
      },
    });
    w.put('efactura_settings', settingsRow({ token_expires_at: new Date(Date.now() + 60_000).toISOString() }));
    const inv = filed(w);
    await w.run('submit', { id: inv.id });
    const after = w.table('efactura_invoices').get(inv.id)!;
    expect(after).toMatchObject({ status: 'submitted', anaf_index: '5001234' });
    expect(new URLSearchParams(w.seen[0]!.body).get('grant_type')).toBe('refresh_token');
  }, 30_000);

  it('a private person goes to the B2C service, a buyer abroad is said to be one', async () => {
    const asked: string[] = [];
    const taken = ({ url }: { url: URL }) => {
      asked.push(`${url.pathname.split('/').pop()}${url.searchParams.get('extern') ?? ''}`);
      return { body: '<header ExecutionStatus="0" index_incarcare="1"/>' };
    };
    const w = world({ [`POST ${API}/upload`]: taken, [`POST ${API}/uploadb2c`]: taken });
    w.put('efactura_settings', settingsRow());
    for (const buyer of [{ buyer_type: 'individual' }, { buyer_type: 'individual', buyer_cui: '14399840' }, { buyer_cui: 'DE129273398', buyer_country: 'DE' }]) {
      await w.run('submit', { id: filed(w, buyer).id });
    }
    expect(asked).toEqual(['uploadb2c', 'upload', 'uploadDA']);
  }, 60_000);

  it('a refused upload goes back to xml_generated with ANAF answer', async () => {
    const w = world({ [`POST ${API}/upload`]: () => ({ status: 400, body: 'Fisierul nu respecta' }) });
    w.put('efactura_settings', settingsRow());
    const inv = filed(w);
    await w.run('submit', { id: inv.id });
    const after = w.table('efactura_invoices').get(inv.id)!;
    expect(after.status).toBe('xml_generated');
    expect(after.anaf_response).toContain('Fisierul nu respecta');
  }, 30_000);

  it('a lost answer leaves it submitting: whether ANAF has it is unknown', async () => {
    const w = world({
      [`POST ${API}/upload`]: () => {
        throw new Error('connection reset');
      },
    });
    w.put('efactura_settings', settingsRow());
    const inv = filed(w);
    await w.run('submit', { id: inv.id });
    const after = w.table('efactura_invoices').get(inv.id)!;
    expect(after.status).toBe('submitting');
    expect(after.anaf_response).toContain('Upload outcome unknown');
  }, 30_000);

  it('without a connection row the invoice is handed back, nothing sent', async () => {
    const w = world({});
    const inv = filed(w);
    await w.run('submit', { id: inv.id });
    expect(w.table('efactura_invoices').get(inv.id)!.status).toBe('xml_generated');
    expect(w.seen).toHaveLength(0);
  }, 30_000);

  it('a 2xx without an upload index stays submitting: not a sure refusal', async () => {
    const w = world({ [`POST ${API}/upload`]: () => ({ body: '<header ExecutionStatus="0"/>' }) });
    w.put('efactura_settings', settingsRow());
    const inv = filed(w);
    await w.run('submit', { id: inv.id });
    expect(w.table('efactura_invoices').get(inv.id)!).toMatchObject({ status: 'submitting' });
  }, 30_000);

  it('an invoice no longer submitting is not sent', async () => {
    const w = world({});
    w.put('efactura_settings', settingsRow());
    const inv = filed(w, { status: 'submitted' });
    await w.run('submit', { id: inv.id });
    expect(w.seen).toHaveLength(0);
  }, 30_000);
});

describe('checkStatus', () => {
  it('ok accepts the invoice and keeps the signed archive', async () => {
    const zip = new Uint8Array([0x50, 0x4b, 3, 4, 0, 255]);
    const w = world({
      [`GET ${API}/stareMesaj`]: ({ url }) => {
        expect(url.searchParams.get('id_incarcare')).toBe('77');
        return { body: '<header stare="ok" id_descarcare="9001"/>' };
      },
      [`GET ${API}/descarcare`]: ({ url }) => {
        expect(url.searchParams.get('id')).toBe('9001');
        return { type: 'application/zip', body: zip };
      },
    });
    w.put('efactura_settings', settingsRow());
    const inv = w.put('efactura_invoices', { status: 'submitted', anaf_index: '77' });
    const file = w.put('efactura_files', { invoice_id: inv.id, xml: '<x/>' });
    await w.run('checkStatus', { id: inv.id });
    expect(w.table('efactura_invoices').get(inv.id)).toMatchObject({
      status: 'accepted',
      anaf_state: 'ok',
      anaf_download_id: '9001',
    });
    expect(Buffer.from(w.table('efactura_files').get(file.id)!.archive, 'base64')).toEqual(Buffer.from(zip));
  }, 30_000);

  it('in processing changes only the recorded state', async () => {
    const w = world({ [`GET ${API}/stareMesaj`]: () => ({ body: '<header stare="in prelucrare"/>' }) });
    w.put('efactura_settings', settingsRow());
    const inv = w.put('efactura_invoices', { status: 'submitted', anaf_index: '78' });
    await w.run('checkStatus', { id: inv.id });
    expect(w.table('efactura_invoices').get(inv.id)).toMatchObject({ status: 'submitted', anaf_state: 'in prelucrare' });
  }, 30_000);
});

describe('syncMessages and renderPdf', () => {
  it('adds the messages not yet listed', async () => {
    const w = world({
      [`GET ${API}/listaMesajePaginatieFactura`]: ({ url }) => {
        const [start, end] = ['startTime', 'endTime'].map((k) => Number(url.searchParams.get(k)));
        // Inside ANAF's bounds even when its clock is a little off ours.
        expect(end).toBeLessThan(Date.now());
        expect(start).toBeGreaterThan(Date.now() - 10 * 86_400_000);
        expect(start).toBeLessThan(Date.now() - 9 * 86_400_000);
        expect(url.searchParams.get('cif')).toBe('18547290');
        return {
          type: 'application/json',
          body: JSON.stringify({
            mesaje: [
              { id: '1', tip: 'FACTURA TRIMISA', data_creare: '202611061200', id_solicitare: '77' },
              { id: '2', tip: 'FACTURA PRIMITA', data_creare: '202611061300', detalii: 'from supplier' },
            ],
          }),
        };
      },
    });
    w.put('efactura_settings', settingsRow());
    w.put('efactura_messages', { anaf_id: '1', tip: 'FACTURA TRIMISA' });
    await w.run('syncMessages', { days: 10 });
    const rows = [...w.table('efactura_messages').values()];
    expect(rows.map((r) => r.anaf_id).sort()).toEqual(['1', '2']);
    expect(rows.find((r) => r.anaf_id === '2')!.detalii).toBe('from supplier');
  }, 30_000);

  it('reads every page, and no more than a run has requests for', async () => {
    const listing = (total: number) =>
      world({
        [`GET ${API}/listaMesajePaginatieFactura`]: ({ url }) => {
          const page = url.searchParams.get('pagina');
          return {
            type: 'application/json',
            body: JSON.stringify({ mesaje: [{ id: `p${page}`, tip: 'FACTURA TRIMISA' }], numar_total_pagini: total }),
          };
        },
      });
    for (const [total, read] of [
      [3, 3],
      [20, 8],
    ] as const) {
      const w = listing(total);
      w.put('efactura_settings', settingsRow());
      await w.run('syncMessages', { days: 60 });
      expect([...w.table('efactura_messages').values()].map((m) => m.anaf_id)).toEqual(
        Array.from({ length: read }, (_, i) => `p${i + 1}`),
      );
    }
  }, 30_000);

  it('"no messages" is an empty list, not a failure', async () => {
    const w = world({
      [`GET ${API}/listaMesajePaginatieFactura`]: () => ({
        type: 'application/json',
        body: JSON.stringify({ eroare: 'Nu exista mesaje in intervalul selectat' }),
      }),
    });
    w.put('efactura_settings', settingsRow());
    await w.run('syncMessages', { days: 10 });
    expect(w.table('efactura_messages').size).toBe(0);
  }, 30_000);

  it("keeps ANAF's PDF of the stored XML", async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4 fake');
    const w = world({
      'POST https://webservicesp.anaf.ro/prod/FCTEL/rest/transformare/FACT1': ({ body }) => {
        expect(body).toBe('<Invoice>y</Invoice>');
        return { type: 'application/pdf', body: pdf };
      },
    });
    const inv = w.put('efactura_invoices', { status: 'xml_generated' });
    const file = w.put('efactura_files', { invoice_id: inv.id, xml: '<Invoice>y</Invoice>' });
    await w.run('renderPdf', { id: inv.id });
    expect(Buffer.from(w.table('efactura_files').get(file.id)!.pdf, 'base64').toString()).toBe('%PDF-1.4 fake');
  }, 30_000);
});

describe('follow', () => {
  it('asks for each waiting verdict and the new messages, and one failure holds back nothing', async () => {
    const w = world({
      [`GET ${API}/stareMesaj`]: ({ url }) =>
        url.searchParams.get('id_incarcare') === '1' ? { status: 500, body: 'down' } : { body: '<header stare="nok"/>' },
      [`GET ${API}/listaMesajePaginatieFactura`]: ({ url }) => {
        expect(Number(url.searchParams.get('startTime'))).toBeLessThan(Date.now() - 6 * 86_400_000);
        return { type: 'application/json', body: JSON.stringify({ mesaje: [{ id: '5', tip: 'FACTURA PRIMITA' }] }) };
      },
    });
    w.put('efactura_settings', settingsRow());
    const a = w.put('efactura_invoices', { status: 'submitted', anaf_index: '1' });
    const b = w.put('efactura_invoices', { status: 'submitted', anaf_index: '2' });
    const draft = w.put('efactura_invoices', { status: 'xml_generated' });
    await w.run('follow', {});
    const status = (r: Row) => w.table('efactura_invoices').get(r.id)!.status;
    expect([status(a), status(b), status(draft)]).toEqual(['submitted', 'rejected', 'xml_generated']);
    expect([...w.table('efactura_messages').values()].map((m) => m.anaf_id)).toEqual(['5']);
  }, 30_000);

  it('does nothing before the connection, and says on its page when it has expired', async () => {
    const w = world({});
    await w.run('follow', {});
    const s = w.put('efactura_settings', settingsRow({ access_token: null }));
    await w.run('follow', {});
    expect(w.table('efactura_settings').get(s.id)!.last_error ?? null).toBeNull();
    w.table('efactura_settings').set(s.id, { ...s, access_token: 'a', refresh_token: null, token_expires_at: '2020-01-01T00:00:00Z' });
    await w.run('follow', {});
    expect(w.table('efactura_settings').get(s.id)!.last_error).toMatch(/expired/);
  }, 30_000);
});

describe('receive', () => {
  const day = (ago: number) => `${new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '')}1200`;
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 9]);
  const descarcare: Record<string, Route> = {
    [`GET ${API}/descarcare`]: ({ url }) =>
      url.searchParams.get('id') === 'gone'
        ? { type: 'application/json', body: JSON.stringify({ eroare: 'Pentru id=gone nu exista inregistrata nici o factura' }) }
        : { type: 'application/zip', body: zip },
  };

  it('fetches the archive of each received invoice not here yet, and no other message', async () => {
    const w = world(descarcare);
    w.put('efactura_settings', settingsRow());
    const received = (anaf_id: string, extra: Row = {}) =>
      w.put('efactura_messages', { anaf_id, tip: 'FACTURA PRIMITA', data_creare: day(1), ...extra });
    // ANAF's refusal comes with status 200: it is not an archive, and holds back nothing.
    const gone = received('gone');
    const fresh = received('10');
    const here = received('11', { downloaded_at: later(), archive: 'kept' });
    const old = received('12', { data_creare: day(70) });
    const sent = received('13', { tip: 'FACTURA TRIMISA' });
    await w.run('receive', {});
    const of = (r: Row) => w.table('efactura_messages').get(r.id)!;
    expect(Buffer.from(of(fresh).archive, 'base64')).toEqual(Buffer.from(zip));
    expect(of(fresh).downloaded_at).toBeTruthy();
    expect(of(here).archive).toBe('kept');
    for (const m of [gone, old, sent]) expect(of(m).archive ?? null).toBeNull();
    expect(w.seen).toHaveLength(2);
  }, 30_000);

  it('does nothing before the connection', async () => {
    const w = world({});
    await w.run('receive', {});
    w.put('efactura_settings', settingsRow({ access_token: null }));
    await w.run('receive', {});
    expect(w.seen).toHaveLength(0);
  }, 30_000);

  it('a list asked for by hand brings the archives with it', async () => {
    const w = world({
      ...descarcare,
      [`GET ${API}/listaMesajePaginatieFactura`]: () => ({
        type: 'application/json',
        body: JSON.stringify({ mesaje: [{ id: '20', tip: 'FACTURA PRIMITA', data_creare: day(0) }] }),
      }),
    });
    w.put('efactura_settings', settingsRow());
    await w.run('syncMessages', { days: 10 });
    expect([...w.table('efactura_messages').values()][0]!.archive).toBeTruthy();
  }, 30_000);
});

describe('watch / warn', () => {
  const PROD = 'https://api.anaf.ro/prod/FCTEL/rest';
  const today = todayIn('Europe/Bucharest');
  const ago = (days: number) => addDays(today, -days);
  const connected = (extra: Row = {}) => settingsRow({ environment: 'prod', watch_from: ago(30), ...extra });
  function issue(w: ReturnType<typeof world>, number: string, date: string, extra: Row = {}) {
    const i = w.put('invoices', {
      number, status: 'sent', doc_type: 'invoice', issue_date: date, due_date: date, currency: 'RON', vat_regime: 'not_registered',
      seller_name: 'S SRL', seller_tax_id: '18547290', seller_address: 'Str. 1', seller_city: 'Cluj-Napoca', seller_county: 'CJ',
      client_type: 'individual', client_name: 'Ana Pop', client_address: 'Str. 2', client_city: 'Iași', client_county: 'IS',
      subtotal: '100', tax_amount: '0', total: '100', ...extra,
    });
    w.put('invoice_lines', { invoice_id: i.id, sort_order: 0, description: 'Work', quantity: '1', unit_price: '100', tax_rate: '0', total: '100' });
    return i;
  }
  const filed = (w: ReturnType<typeof world>, number: string) => [...w.table('efactura_invoices').values()].find((i) => i.invoice_number === number);
  const taken = () => ({ body: '<header ExecutionStatus="0" index_incarcare="9"/>' });
  const empty = (w: ReturnType<typeof world>) => {
    for (const c of ['invoices', 'credit_notes', 'efactura_invoices']) w.table(c);
  };

  it('drafts what was issued since the start, marks its deadline, and sends nothing unless asked', async () => {
    const w = world({});
    empty(w);
    w.put('efactura_settings', connected());
    issue(w, 'F-1', ago(20));
    issue(w, 'F-2', today);
    issue(w, 'OLD', ago(40));
    issue(w, 'P-1', today, { doc_type: 'proforma' });
    issue(w, 'X-1', today, { status: 'cancelled' });
    issue(w, 'EXP', today, { vat_regime: 'exempt', client_country: 'DE' });
    await w.run('watch', {});
    await w.run('watch', {});
    expect([...w.table('efactura_invoices').values()].map((i) => [i.invoice_number, i.deadline, i.file_by])).toEqual([
      ['F-1', 'late', fileBy(ago(20))],
      ['F-2', 'in_time', fileBy(today)],
    ]);
    expect(w.seen).toEqual([]);
  }, 60_000);

  it('starts from the day of its first run, and does nothing before the connection', async () => {
    const w = world({});
    empty(w);
    const s = w.put('efactura_settings', connected({ watch_from: null, access_token: null }));
    issue(w, 'F-1', ago(3));
    await w.run('watch', {});
    expect(w.table('efactura_settings').get(s.id)!.watch_from).toBeNull();
    w.table('efactura_settings').get(s.id)!.access_token = 'access-0';
    await w.run('watch', {});
    expect(w.table('efactura_settings').get(s.id)!.watch_from).toBe(today);
    expect(w.table('efactura_invoices').size).toBe(0);
  }, 60_000);

  it('sends by itself what is old enough and finished, once', async () => {
    const w = world({ [`POST ${PROD}/uploadb2c`]: taken });
    empty(w);
    w.put('efactura_settings', connected({ auto_send: true, send_after_days: 2 }));
    issue(w, 'OLD-ENOUGH', ago(2));
    issue(w, 'YOUNG', ago(1));
    issue(w, 'NO-CITY', ago(2), { client_city: null });
    issue(w, 'CUT', ago(2), { total: '250' });
    const off = issue(w, 'CANCELLED', ago(2));
    w.put('efactura_invoices', { invoice_number: 'BY-HAND', status: 'draft', invoice_date: ago(9) });
    w.put('efactura_invoices', { invoice_number: 'REFUSED', status: 'rejected', invoice_date: ago(9), source_invoice_id: 'gone' });
    w.put('efactura_invoices', { invoice_number: 'ELSEWHERE', status: 'left_out', invoice_date: ago(9) });
    await w.run('watch', {});
    off.status = 'cancelled';
    w.table('invoices').set(off.id, off);
    await w.run('watch', {});
    // CANCELLED was sent by the first run, before it was cancelled.
    expect(w.seen.map((r) => /<cbc:ID>([^<]+)/.exec(r.body)![1]).sort()).toEqual(['CANCELLED', 'OLD-ENOUGH']);
    expect(filed(w, 'OLD-ENOUGH')).toMatchObject({ status: 'submitted', deadline: null, anaf_index: '9' });
    expect(filed(w, 'YOUNG')).toMatchObject({ status: 'draft' });
    expect(filed(w, 'NO-CITY')!.problem).toContain('buyer_city');
    expect(filed(w, 'CUT')!.problem).toContain('250.00');
    expect([filed(w, 'BY-HAND')!.status, filed(w, 'REFUSED')!.status, filed(w, 'ELSEWHERE')!.status]).toEqual(['draft', 'rejected', 'left_out']);
  }, 60_000);

  it('an invoice cancelled before it was sent is left out; the test system gets nothing by itself', async () => {
    const w = world({});
    empty(w);
    const s = w.put('efactura_settings', connected({ auto_send: true, send_after_days: 0, environment: 'test' }));
    const i = issue(w, 'F-1', ago(1));
    await w.run('watch', {});
    expect(filed(w, 'F-1')!.status).toBe('draft');
    w.table('invoices').set(i.id, { ...i, status: 'cancelled' });
    w.table('efactura_settings').set(s.id, { ...s, environment: 'prod' });
    await w.run('watch', {});
    expect(filed(w, 'F-1')).toMatchObject({ status: 'left_out', deadline: null });
    expect(w.seen).toEqual([]);
  }, 60_000);

  it('an expired connection holds everything back and says so', async () => {
    const w = world({});
    empty(w);
    const s = w.put('efactura_settings', connected({ auto_send: true, send_after_days: 0, refresh_token: null, token_expires_at: new Date(0).toISOString() }));
    issue(w, 'F-1', ago(1));
    await w.run('watch', {});
    expect(filed(w, 'F-1')!.status).toBe('xml_generated');
    expect(w.table('efactura_settings').get(s.id)!.last_error).toContain('expired');
  }, 60_000);

  it('warns once a working morning, to the saved address only', async () => {
    const w = world({});
    empty(w);
    w.put('efactura_invoices', { invoice_number: 'F-1', buyer_name: 'Ana Pop', status: 'draft', deadline: 'late', file_by: ago(1) });
    w.put('efactura_invoices', { invoice_number: 'F-2', buyer_name: 'B', status: 'draft', deadline: 'in_time', file_by: addDays(today, 9) });
    const s = w.put('efactura_settings', connected());
    await w.run('warn', {});
    expect(w.mails).toEqual([]);
    w.table('efactura_settings').set(s.id, { ...s, warn_email: 'office@firma.example' });
    await w.run('warn', {});
    if (!isWorkingDay(today)) return void expect(w.mails).toEqual([]);
    expect(w.mails[0]).toMatchObject({ to: ['office@firma.example'] });
    expect(w.mails[0].text).toContain('F-1, Ana Pop: termen depășit');
    expect(w.mails[0].text).not.toContain('F-2');
  }, 60_000);
});
