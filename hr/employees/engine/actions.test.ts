// The HR actions over an in-memory data API: the filter operators they use
// (eq, in, null), `expect` on update, and the unique employee number. The
// engine's own data API and its checks are tested in the engine; this proves
// what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal } from '@zveltio/sdk/extension';
import employees from '../schema/collections/employees.json';
import details from '../schema/collections/employee_private.json';
import { employeesActions as a } from './actions';
import { COLUMNS } from './people';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  employees: { status: 'active' },
  employee_private: { currency: 'RON' },
  salary_history: { currency: 'RON' },
  employee_emergency_contacts: { is_primary: false },
  performance_reviews: { status: 'pending' },
  employment_contracts: { currency: 'RON' },
};

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const match = (r: Row, filter: Row) =>
    Object.entries(filter).every(([k, cond]) => {
      if (cond === null || typeof cond !== 'object') return r[k] === cond;
      const [op, v] = Object.entries(cond)[0] as [string, unknown];
      if (op === 'in') return (v as unknown[]).includes(r[k]);
      if (op === 'null') return r[k] == null;
      if (op === 'starts_with') return String(r[k]).startsWith(String(v));
      throw new Error(`op ${op}`);
    });
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    collections: {
      read: async (c: string, id: string) => rows(c).find((r) => r.id === id) ?? null,
      list: async (c: string, q: { filter?: Row; sort?: string; order?: string; limit?: number } = {}) => {
        let out = rows(c).filter((r) => match(r, q.filter ?? {}));
        if (q.sort) {
          const s = q.sort;
          out = [...out].sort((x, y) => String(x[s]).localeCompare(String(y[s])));
          if (q.order === 'desc') out.reverse();
        }
        return { records: out.slice(0, q.limit ?? 100) };
      },
      insert: async (c: string, data: Row) => {
        if (c === 'employees' && rows(c).some((r) => r.employee_number === data.employee_number)) {
          throw new ActionRefusal(409, 'unique_violation', 'employee_number');
        }
        if (data.phone === '07') {
          throw Object.assign(new Error('refused'), { status: 422, errors: [{ pointer: '/phone', detail: 'Invalid phone number' }] });
        }
        const row = { id: `00000000-0000-0000-0000-${String(++seq).padStart(12, '0')}`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return row;
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id);
        if (!row) throw new ActionRefusal(404, 'not_found', '');
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.includes(row[k] ?? null)) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return Object.assign(row, data);
      },
      delete: async (c: string, id: string) => {
        tables[c] = rows(c).filter((r) => r.id !== id);
      },
    },
  };
  return { host, rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(ActionRefusal);
  expect((e as ActionRefusal).code).toBe(code);
};

const person = { first_name: 'Ana', last_name: 'Pop', email: 'ana@example.com', hire_date: '2026-01-05' };

describe('hr/employees actions', () => {
  it('hire numbers employees in sequence and records the opening salary', async () => {
    const { host, rows } = fakeHost();
    const first = await a.hire({ ...person, salary: 5000 }, host);
    const second = await a.hire({ ...person, email: 'b@example.com' }, host);
    expect([first.employee_number, second.employee_number]).toEqual(['EMP-000001', 'EMP-000002']);
    expect(rows('salary_history')).toHaveLength(1);
    expect(rows('salary_history')[0]).toMatchObject({ employee_id: first.id, salary: 5000, salary_type: 'gross', currency: 'RON', effective_date: '2026-01-05' });
    // The second had nothing private: no row.
    expect(rows('employee_private')).toMatchObject([{ employee_id: first.id, salary: 5000 }]);
    expect(first).not.toHaveProperty('salary');
  });

  it('an employee is edited until they leave, and deleted only without a contract', async () => {
    const { host, rows } = fakeHost();
    const emp = (await a.hire(person, host)) as Row;
    expect(await a.editEmployee({ id: emp.id, phone: '0700', work_email: null }, host)).toMatchObject({ phone: '0700', work_email: null });
    await refusal(a.editEmployee({ id: emp.id, manager_id: emp.id }, host), 'own_manager');
    await a.terminate({ id: emp.id, end_date: '2026-06-30' }, host);
    await refusal(a.editEmployee({ id: emp.id, status: 'active' }, host), 'employee_terminated');
    await a.signContract({ employee_id: emp.id, contract_number: 'C-1', start_date: '2026-07-01' }, host);
    await refusal(a.removeEmployee({ id: emp.id }, host), 'has_contract');
    const wrong = (await a.hire({ ...person, email: 'x@example.com' }, host)) as Row;
    expect(await a.removeEmployee({ id: wrong.id }, host)).toEqual({ removed: wrong.id });
    expect(rows('employees').map((r) => r.id)).toEqual([emp.id]);
  });

  const failure = (p: unknown): Promise<string> =>
    Promise.resolve(p).then(
      () => 'nothing refused',
      (e) => `${e.code} ${e.message}`,
    );

  it('a file hires everybody in it, with their departments, positions and managers', async () => {
    const { host, rows } = fakeHost();
    const text = [
      '\uFEFFMarcă;Prenume;Nume;Email;Data angajării;Departament;Poziție;Manager;Salariu;CNP;Tip de angajare',
      '17;Ana;Pop;ana@x.ro;05.01.2026;Producție;Operator;dan@x.ro;6000,50;123;Normă întreagă',
      ';Dan;"Ene; junior";dan@x.ro;2026-02-01;producție;Șef;;;;part_time',
      ';;;;;;;;;;',
    ].join('\r\n');
    expect(await a.importEmployees({ text }, host)).toEqual({ imported: 2, departments_added: 1, positions_added: 2 });
    const [ana, dan] = rows('employees');
    expect(ana).toMatchObject({ employee_number: '17', hire_date: '2026-01-05', employment_type: 'full_time', manager_id: dan.id });
    expect(dan).toMatchObject({ employee_number: 'EMP-000001', last_name: 'Ene; junior', employment_type: 'part_time', department_id: ana.department_id });
    expect(rows('employee_private')).toMatchObject([{ employee_id: ana.id, salary: 6000.5, national_id: '123' }]);
    expect(rows('salary_history')).toMatchObject([{ employee_id: ana.id, salary: 6000.5, effective_date: '2026-01-05' }]);
    expect(await failure(a.importEmployees({ text }, host))).toContain('row 2: an employee with email ana@x.ro is already recorded');
  });

  it('a file with mistakes names each of them', async () => {
    const { host, rows } = fakeHost();
    const head = 'first_name,last_name,email,hire_date,salary,manager';
    expect(await failure(a.importEmployees({ text: 'first_name,last_name,email,shoe size\nA,B,c@x.ro,43' }, host))).toBe(
      'invalid_rows Nobody was imported: the column "shoe size" is not one of an employee\'s; the column hire_date is missing',
    );
    const wrong = await failure(a.importEmployees({ text: `${head}\nAna,Pop,,31.02.2026,"6,000",` }, host));
    for (const said of ['row 2: hire_date cannot be "31.02.2026"', 'salary cannot be "6,000"', 'email is empty']) expect(wrong).toContain(said);
    const refused = `first_name,last_name,email,hire_date,phone\nA,B,a@x.ro,2026-01-05,07\nC,D,c@x.ro,2026-01-05,07`;
    expect(await failure(a.importEmployees({ text: refused }, host))).toContain(
      'row 2: phone: Invalid phone number; row 3: phone: Invalid phone number',
    );
    expect(await failure(a.importEmployees({ text: head }, host))).toContain('no_rows');
    expect(await failure(a.importEmployees({}, host))).toContain('one_source');
    expect(rows('employees')).toHaveLength(0);
    expect(await failure(a.importEmployees({ text: `${head}\nAna,Pop,a@x.ro,2026-01-05,,no@x.ro` }, host))).toContain('row 2: nobody recorded');
  });

  it('a column is one field, whatever the language', () => {
    const owner = new Map<string, string>();
    for (const file of [employees, details]) {
      for (const f of file.fields as { name: string; translations: Record<string, { label?: string }> }[]) {
        const field = COLUMNS.get(f.name);
        if (!field) continue;
        for (const { label } of Object.values(f.translations)) {
          if (!label) continue;
          expect(`${label}: ${owner.get(label) ?? f.name}`).toBe(`${label}: ${f.name}`);
          owner.set(label, f.name);
        }
      }
    }
  });

  it('terminate refuses a terminated employee', async () => {
    const { host } = fakeHost();
    const emp = (await a.hire(person, host)) as Row;
    expect(await a.terminate({ id: emp.id, end_date: '2026-06-30' }, host)).toMatchObject({ status: 'terminated', end_date: '2026-06-30' });
    await refusal(a.terminate({ id: emp.id, end_date: '2026-07-01' }, host), 'employee_terminated');
  });

  it('set_salary writes the history and the figure payroll reads', async () => {
    const { host, rows } = fakeHost();
    const emp = (await a.hire(person, host)) as Row;
    await a.setSalary({ id: emp.id, effective_date: '2026-04-01', salary: 6000, reason: 'Raise' }, host);
    expect(rows('employee_private')).toMatchObject([{ employee_id: emp.id, salary: 6000 }]);
    expect(rows('employees')[0]).not.toHaveProperty('salary');
    expect(rows('salary_history')).toHaveLength(1);
    await a.signContract({ employee_id: emp.id, contract_number: 'C-1', start_date: '2026-02-01' }, host);
    await refusal(a.setSalary({ id: emp.id, effective_date: '2026-05-01', salary: 1 }, host), 'contract_live');
  });

  it('a new primary emergency contact demotes the old one', async () => {
    const { host, rows } = fakeHost();
    const emp = (await a.hire(person, host)) as Row;
    const c = { employee_id: emp.id, relationship: 'sibling', phone: '1' };
    await a.addEmergencyContact({ ...c, name: 'One', is_primary: true }, host);
    await a.addEmergencyContact({ ...c, name: 'Two', is_primary: true }, host);
    expect(rows('employee_emergency_contacts').map((r) => [r.name, r.is_primary])).toEqual([
      ['One', false],
      ['Two', true],
    ]);
  });

  it('a review is submitted once, then acknowledged once', async () => {
    const { host, rows } = fakeHost();
    const review = await host.collections.insert('performance_reviews', { cycle_id: 'c', employee_id: 'e' });
    await refusal(a.acknowledgeReview({ id: review.id }, host), 'review_not_submitted');
    await a.submitReview({ id: review.id, overall_rating: 4 }, host);
    expect(rows('performance_reviews')[0]).toMatchObject({ status: 'submitted', overall_rating: 4 });
    expect(rows('performance_reviews')[0].submitted_at).toBeString();
    await refusal(a.submitReview({ id: review.id }, host), 'review_not_pending');
    await a.acknowledgeReview({ id: review.id }, host);
    expect(rows('performance_reviews')[0].status).toBe('acknowledged');
  });

  it('a contract projects onto the employee, refuses a second, and its end ends the employment', async () => {
    const { host, rows } = fakeHost();
    const emp = (await a.hire(person, host)) as Row;
    const sign = { employee_id: emp.id, contract_number: 'C-1', start_date: '2026-02-01', salary: 7000 };
    await refusal(a.signContract({ ...sign, contract_type: 'fixed_term' }, host), 'end_date_required');
    await refusal(a.signContract({ ...sign, end_date: '2026-01-01' }, host), 'end_before_start');
    const contract = (await a.signContract(sign, host)) as Row;
    expect(rows('employees')[0]).toMatchObject({ hire_date: '2026-02-01' });
    expect(rows('employee_private')).toMatchObject([{ employee_id: emp.id, salary: 7000 }]);
    await refusal(a.signContract({ ...sign, contract_number: 'C-2' }, host), 'contract_live');

    await refusal(a.amendContract({ id: contract.id, amendment_number: 'A-0', effective_date: '2026-05-01', reason: 'x' }, host), 'nothing_changed');
    await a.amendContract({ id: contract.id, amendment_number: 'A-1', effective_date: '2026-05-01', salary: 8000 }, host);
    expect(rows('employee_private')[0].salary).toBe(8000);
    expect(rows('contract_amendments')).toHaveLength(1);
    expect(rows('contract_amendments')[0]).toMatchObject({ amendment_number: 'A-1', changes: { salary: 8000 } });
    expect(rows('salary_history').at(-1)).toMatchObject({ salary: 8000, reason: 'Amendment A-1' });

    // The form sends the terms it opened with; only the one that differs is recorded.
    Object.assign(rows('employment_contracts')[0], { salary: '8000.00', end_date: '2026-12-31' });
    await a.amendContract({ id: contract.id, amendment_number: 'A-1b', effective_date: '2026-06-01', salary: 8000, end_date: null }, host);
    expect(rows('contract_amendments')[1].changes).toEqual({ end_date: null });
    expect(rows('salary_history').at(-1)).toMatchObject({ reason: 'Amendment A-1' });
    expect(rows('employees')[0].end_date).toBeNull();

    await a.endContract({ id: contract.id, ended_at: '2026-09-30' }, host);
    expect(rows('employment_contracts')[0]).toMatchObject({ status: 'ended', end_date: '2026-09-30' });
    expect(rows('employees')[0]).toMatchObject({ status: 'terminated', end_date: '2026-09-30' });
    await refusal(a.amendContract({ id: contract.id, amendment_number: 'A-2', effective_date: '2026-10-01', salary: 1 }, host), 'contract_ended');

    // A new contract brings a terminated employee back.
    await a.signContract({ ...sign, contract_number: 'C-2', start_date: '2026-10-01' }, host);
    expect(rows('employees')[0].status).toBe('active');
  });

  it('suspend and resume close the open suspension', async () => {
    const { host, rows } = fakeHost();
    const emp = (await a.hire(person, host)) as Row;
    const contract = (await a.signContract({ employee_id: emp.id, contract_number: 'C-1', start_date: '2026-02-01' }, host)) as Row;
    await refusal(a.resumeContract({ id: contract.id, end_date: '2026-03-01' }, host), 'contract_not_suspended');
    await a.suspendContract({ id: contract.id, start_date: '2026-03-01' }, host);
    await refusal(a.suspendContract({ id: contract.id, start_date: '2026-03-02' }, host), 'contract_not_active');
    await a.resumeContract({ id: contract.id, end_date: '2026-04-01' }, host);
    expect(rows('employment_contracts')[0].status).toBe('active');
    expect(rows('contract_suspensions')[0].end_date).toBe('2026-04-01');

    // A planned end does not keep the contract suspended, and only the latest suspension changes.
    await a.suspendContract({ id: contract.id, start_date: '2026-05-01', end_date: '2026-06-01' }, host);
    await a.resumeContract({ id: contract.id, end_date: '2026-05-15' }, host);
    expect(rows('employment_contracts')[0].status).toBe('active');
    expect(rows('contract_suspensions').map((s) => s.end_date)).toEqual(['2026-04-01', '2026-05-15']);
  });
});
