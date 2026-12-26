import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';
import { readPeople } from './people';

// What HR does beyond plain edits, as actions (`POST /ext/hr/employees/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): the collections' permissions, column
// rules, revisions, flows and audit are a PATCH's own, and a throw rolls back
// everything the action wrote. Plain edits (a document, a benefit, an onboarding
// task, a salary range) go through `/api/data`. What every colleague reads and only
// HR changes (employees, departments, positions, review cycles) is written here only.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const E = 'employees';
const P = 'employee_private';
const K = 'employment_contracts';
const LIVE = ['active', 'suspended'];

async function load(host: Host, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what.replace(' ', '_')}_not_found`, `No such ${what}.`);
  return row;
}

async function records(host: Host, collection: string, filter: Row, limit = 500): Promise<Row[]> {
  const page = await host.collections.list(collection, { filter, limit, sort: 'id', count: 'none' });
  return (page.records as Row[]) ?? [];
}

/** Whether a term is the contract's own: a decimal is stored as text, a day may carry a time. */
function sameTerm(name: string, asked: unknown, held: unknown): boolean {
  if ((asked ?? null) === null || (held ?? null) === null) return (asked ?? null) === (held ?? null);
  if (typeof asked === 'number') return asked === Number(held);
  return name === 'end_date' ? String(asked) === String(held).slice(0, 10) : asked === held;
}

/** What colleagues may not read of an employee lives in its own collection, one row each. */
const PRIVATE = [
  'birth_date',
  'gender',
  'national_id',
  'tax_id',
  'address',
  'salary',
  'currency',
  'iban',
  'bank_name',
  'notes',
];

async function setPrivate(host: Host, employee_id: string, values: Row) {
  const [row] = await records(host, P, { employee_id }, 1);
  return row ? host.collections.update(P, row.id as string, values) : host.collections.insert(P, { employee_id, ...values });
}

/**
 * Keep the employee's flat fields in step with their active contract. The
 * contract is the source of truth; the salary, the status and the dates kept
 * for the employee are the projection payroll, leave and the org chart read. Somebody
 * with an active contract is not a former employee: a fixed term ending on the
 * 31st and a new contract on the 1st is one employment.
 */
async function project(host: Host, contract: Row) {
  if (contract.status !== 'active') return;
  const emp = await load(host, E, contract.employee_id as string, 'employee');
  await host.collections.update(E, emp.id as string, {
    hire_date: contract.start_date,
    end_date: contract.end_date ?? null,
    probation_end_date: contract.probation_end_date ?? null,
    position_id: contract.position_id ?? emp.position_id ?? null,
    department_id: contract.department_id ?? emp.department_id ?? null,
    ...(emp.status === 'terminated' && { status: 'active' }),
  });
  await setPrivate(host, emp.id as string, { salary: contract.salary ?? null, currency: contract.currency });
}

/**
 * The number follows the highest one given here; a company's own numbers, from
 * its file, stand beside it. The unique key on `employee_number` refuses a
 * concurrent duplicate with 409.
 */
async function nextNumber(host: Host): Promise<string> {
  const last = await host.collections.list(E, {
    filter: { employee_number: { starts_with: 'EMP-' } },
    sort: 'employee_number',
    order: 'desc',
    limit: 1,
    count: 'none',
  });
  const held = Number.parseInt(String((last.records as Row[])[0]?.employee_number ?? '').slice(4), 10) || 0;
  // ponytail: six digits sort as text up to EMP-999999; widen the pad past that.
  for (let n = held + 1; ; n++) {
    const employee_number = `EMP-${String(n).padStart(6, '0')}`;
    if (!(await records(host, E, { employee_number }, 1)).length) return employee_number;
  }
}

/**
 * Hire: the employee and their opening salary history are one fact, so the
 * figure on the row always has a record of where it came from.
 */
const hire: ExtensionAction = async (input, host) => {
  const { salary_type = 'gross', ...all } = input as Row & { salary?: number; salary_type?: string };
  const own = Object.entries(all).filter(([k]) => PRIVATE.includes(k));
  const d = Object.fromEntries(Object.entries(all).filter(([k]) => !PRIVATE.includes(k)));
  const employee_number = d.employee_number ?? (await nextNumber(host));
  const emp = await host.collections.insert(E, { ...d, employee_number, status: 'active' });
  // Only what was given: nothing private, no row.
  if (own.length) await host.collections.insert(P, { employee_id: emp.id, ...Object.fromEntries(own) });
  if (all.salary != null) {
    await host.collections.insert('salary_history', {
      employee_id: emp.id,
      effective_date: d.hire_date,
      salary: all.salary,
      salary_type,
      ...(all.currency !== undefined && { currency: all.currency }),
    });
  }
  return emp;
};

/** One request does it all, inside its time limit. */
const MAX_PEOPLE = 500;
/** How many problems one refusal names. */
const MAX_PROBLEMS = 50;

/**
 * Hire everybody in a file, or nobody: a refusal names every row to correct. A
 * department or a position is named, and made when there is none by that name; a
 * manager is an e-mail or an employee number, already recorded or in the file.
 */
const importEmployees: ExtensionAction = async (input, host) => {
  const d = input as { file?: string; text?: string };
  if ((d.file === undefined) === (d.text === undefined)) {
    throw new ActionRefusal(400, 'one_source', "Send the employees once: a file's id, or its text.");
  }
  let text = d.text ?? '';
  if (d.file) {
    if (!host.files) throw new Error('This engine gives actions no host.files.');
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode((await host.files.read(d.file)).bytes);
    } catch (err) {
      if (!(err instanceof TypeError)) throw err;
      throw new ActionRefusal(422, 'not_utf8', 'This file is not UTF-8 text. Save the sheet as "CSV UTF-8" and try again.');
    }
  }
  const { people, problems } = readPeople(text);
  const refuse = () => {
    if (!problems.length) return;
    const more = problems.length > MAX_PROBLEMS ? `; and ${problems.length - MAX_PROBLEMS} more` : '';
    throw new ActionRefusal(422, 'invalid_rows', `Nobody was imported: ${problems.slice(0, MAX_PROBLEMS).join('; ')}${more}`);
  };
  refuse();
  if (!people.length) throw new ActionRefusal(422, 'no_rows', 'The file has no employees.');
  if (people.length > MAX_PEOPLE) throw new ActionRefusal(422, 'too_many_rows', `Import at most ${MAX_PEOPLE} employees at once.`);

  const made: Record<string, number> = { departments: 0, job_positions: 0 };
  const known = new Map<string, string>();
  const named = async (collection: string, field: string, name: unknown, more: Row = {}) => {
    const k = `${collection}:${String(name).toLowerCase()}`;
    let id = known.get(k);
    if (!id) {
      const [held] = await records(host, collection, { [field]: name }, 1);
      if (!held) made[collection]++;
      id = String((held ?? (await host.collections.insert(collection, { [field]: name, ...more }))).id);
      known.set(k, id);
    }
    return id;
  };

  const managers: { line: number; id: string; manager: string }[] = [];
  for (const { line, values } of people) {
    const before = problems.length;
    const { department_id: department, position_id: position, manager_id: manager, ...own } = values;
    // The same file sent twice hires nobody twice.
    for (const k of ['email', 'employee_number']) {
      if (own[k] !== undefined && (await records(host, E, { [k]: own[k] }, 1)).length) {
        problems.push(`row ${line}: an employee with ${k} ${own[k]} is already recorded`);
      }
    }
    if (problems.length > before) continue;
    try {
      const department_id = department && (await named('departments', 'name', department));
      const position_id = position && (await named('job_positions', 'title', position, department_id ? { department_id } : {}));
      const emp = (await hire({ ...own, ...(department_id && { department_id }), ...(position_id && { position_id }) }, host)) as Row;
      if (manager) managers.push({ line, id: String(emp.id), manager: String(manager) });
    } catch (err) {
      // What a field refuses is said with its row, beside the others.
      const { status, errors, message } = err as { status?: number; errors?: { pointer?: string; detail?: string }[]; message?: string };
      if (status !== 422) throw err;
      const said = errors?.map((e) => `${(e.pointer ?? '').slice(1)}: ${e.detail}`).join(', ');
      problems.push(`row ${line}: ${said || message}`);
    }
  }
  refuse();
  for (const { line, id, manager } of managers) {
    const [held] = await records(host, E, { [manager.includes('@') ? 'email' : 'employee_number']: manager }, 1);
    if (!held) problems.push(`row ${line}: nobody recorded or in the file is the manager ${manager}`);
    else if (held.id === id) problems.push(`row ${line}: an employee is not their own manager`);
    else if (!problems.length) await host.collections.update(E, id, { manager_id: held.id });
  }
  refuse();
  return { imported: people.length, departments_added: made.departments, positions_added: made.job_positions };
};

/** Change what colleagues read of an employee. Salary, contract dates and leaving have their own actions. */
const editEmployee: ExtensionAction = async (input, host) => {
  const { id, ...d } = input as Row & { id: string };
  const emp = await load(host, E, id, 'employee');
  if (d.manager_id === id) throw new ActionRefusal(400, 'own_manager', 'An employee is not their own manager.');
  if (d.status !== undefined && emp.status === 'terminated') {
    throw new ActionRefusal(409, 'employee_terminated', 'This employee has left. A new contract brings them back.');
  }
  return host.collections.update(E, id, d);
};

/** Take out an employee recorded by mistake, with what hangs on them. One who had a contract is ended, not deleted. */
const removeEmployee: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await load(host, E, id, 'employee');
  if ((await records(host, K, { employee_id: id }, 1)).length) {
    throw new ActionRefusal(409, 'has_contract', 'This employee has a contract, which is kept. End the employment instead.');
  }
  await host.collections.delete(E, id);
  return { removed: id };
};

/** What every colleague reads and only HR changes: a department, a position, a review cycle. */
const add =
  (collection: string): ExtensionAction =>
  (input, host) =>
    host.collections.insert(collection, input as Row);

const edit =
  (collection: string, what: string): ExtensionAction =>
  async (input, host) => {
    const { id, ...d } = input as Row & { id: string };
    await load(host, collection, id, what);
    if (d.parent_id === id) throw new ActionRefusal(400, 'own_parent', 'A department is not part of itself.');
    return host.collections.update(collection, id, d);
  };

/** Employees point at these, and only this extension's actions change an employee: so does taking one out. */
const remove =
  (collection: string, what: string): ExtensionAction =>
  async (input, host) => {
    const { id } = input as { id: string };
    await load(host, collection, id, what);
    await host.collections.delete(collection, id);
    return { removed: id };
  };

const terminate: ExtensionAction = async (input, host) => {
  const { id, end_date, reason } = input as { id: string; end_date: string; reason?: string };
  const emp = await load(host, E, id, 'employee');
  if (emp.status === 'terminated') throw new ActionRefusal(409, 'employee_terminated', 'This employee is already terminated.');
  const left = await host.collections.update(E, id, { status: 'terminated', end_date }, { expect: { status: [emp.status as string] } });
  if (reason) await setPrivate(host, id, { notes: reason });
  return left;
};

/** A raise without a contract: the history row and the figure payroll reads, written together. */
const setSalary: ExtensionAction = async (input, host) => {
  const { id, ...d } = input as { id: string; effective_date: string; salary: number; currency?: string; salary_type?: string; reason?: string };
  await load(host, E, id, 'employee');
  // A live contract is where the figure lives; a raise outside it would be overwritten by the next amendment.
  if ((await records(host, K, { employee_id: id, status: { in: LIVE } }, 1)).length) {
    throw new ActionRefusal(409, 'contract_live', 'This employee has an active contract: amend it to change the salary.');
  }
  const [held] = await records(host, P, { employee_id: id }, 1);
  const currency = d.currency ?? held?.currency;
  const pay = { salary: d.salary, ...(currency !== undefined && { currency }) };
  const row = await host.collections.insert('salary_history', { employee_id: id, ...d, ...pay });
  await setPrivate(host, id, pay);
  return row;
};

/** A new primary contact demotes the old one: an employee has one to call first. */
const addEmergencyContact: ExtensionAction = async (input, host) => {
  const { employee_id, ...d } = input as Row & { employee_id: string; is_primary?: boolean };
  await load(host, E, employee_id, 'employee');
  if (d.is_primary) {
    for (const c of await records(host, 'employee_emergency_contacts', { employee_id, is_primary: true })) {
      await host.collections.update('employee_emergency_contacts', c.id as string, { is_primary: false });
    }
  }
  return host.collections.insert('employee_emergency_contacts', { employee_id, ...d });
};

const submitReview: ExtensionAction = async (input, host) => {
  const { id, ...d } = input as Row & { id: string };
  const review = await load(host, 'performance_reviews', id, 'review');
  if (review.status !== 'pending') throw new ActionRefusal(409, 'review_not_pending', 'Only a pending review can be submitted.');
  return host.collections.update(
    'performance_reviews',
    id,
    { ...d, status: 'submitted', submitted_at: new Date().toISOString() },
    { expect: { status: ['pending'] } },
  );
};

const acknowledgeReview: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const review = await load(host, 'performance_reviews', id, 'review');
  if (review.status !== 'submitted') throw new ActionRefusal(409, 'review_not_submitted', 'Only a submitted review can be acknowledged.');
  return host.collections.update(
    'performance_reviews',
    id,
    { status: 'acknowledged', acknowledged_at: new Date().toISOString() },
    { expect: { status: ['submitted'] } },
  );
};

/**
 * Sign a contract: it starts active and the employee's flat fields follow it.
 * One live contract per employee — end the old one, or amend it.
 */
const signContract: ExtensionAction = async (input, host) => {
  const d = input as Row & { employee_id: string; contract_type?: string; start_date: string; end_date?: string };
  if (d.contract_type === 'fixed_term' && !d.end_date) {
    throw new ActionRefusal(400, 'end_date_required', 'A fixed-term contract needs an end date.');
  }
  if (d.end_date && d.end_date < d.start_date) {
    throw new ActionRefusal(400, 'end_before_start', 'The end date is before the start date.');
  }
  await load(host, E, d.employee_id, 'employee');
  // ponytail: check-then-insert; two signings in the same instant both pass. A partial unique key would close it.
  if ((await records(host, K, { employee_id: d.employee_id, status: { in: LIVE } }, 1)).length) {
    throw new ActionRefusal(409, 'contract_live', 'This employee already has an active contract. End it, or amend it.');
  }
  const contract = await host.collections.insert(K, { ...d, status: 'active' });
  await project(host, contract);
  return contract;
};

/** An amendment changes the contract from its date; a new salary is also a history row. */
const amendContract: ExtensionAction = async (input, host) => {
  const { id, amendment_number, effective_date, reason, signed_at, ...terms } = input as Row & { id: string; amendment_number: string; effective_date: string; reason?: string };
  const contract = await load(host, K, id, 'contract');
  if (contract.status === 'ended') throw new ActionRefusal(409, 'contract_ended', 'An ended contract cannot be amended.');
  // A form that opens with the contract's terms sends them all: the amendment records those that differ.
  const changes: Row = Object.fromEntries(Object.entries(terms).filter(([k, v]) => !sameTerm(k, v, contract[k])));
  if (!Object.keys(changes).length) throw new ActionRefusal(400, 'nothing_changed', 'An amendment changes at least one term of the contract.');
  await host.collections.insert('contract_amendments', {
    contract_id: id,
    amendment_number,
    effective_date,
    changes,
    ...(reason && { reason }),
    ...(signed_at !== undefined && { signed_at }),
  });
  const updated = await host.collections.update(K, id, changes, { expect: { status: [contract.status as string] } });
  if (changes.salary !== undefined) {
    await host.collections.insert('salary_history', {
      employee_id: contract.employee_id,
      effective_date,
      salary: changes.salary,
      currency: changes.currency ?? contract.currency,
      reason: `Amendment ${amendment_number}${reason ? ` — ${reason}` : ''}`,
    });
  }
  await project(host, updated);
  return updated;
};

const suspendContract: ExtensionAction = async (input, host) => {
  const { id, ...d } = input as Row & { id: string };
  const contract = await load(host, K, id, 'contract');
  if (contract.status !== 'active') throw new ActionRefusal(409, 'contract_not_active', 'Only an active contract can be suspended.');
  await host.collections.update(K, id, { status: 'suspended' }, { expect: { status: ['active'] } });
  return host.collections.insert('contract_suspensions', { contract_id: id, ...d });
};

const resumeContract: ExtensionAction = async (input, host) => {
  const { id, end_date } = input as { id: string; end_date: string };
  const contract = await load(host, K, id, 'contract');
  if (contract.status !== 'suspended') throw new ActionRefusal(409, 'contract_not_suspended', 'This contract is not suspended.');
  // The latest one is the one in force; it may already carry a planned end, which the real one replaces.
  const page = await host.collections.list('contract_suspensions', { filter: { contract_id: id }, sort: 'created_at', order: 'desc', limit: 1, count: 'none' });
  const [last] = (page.records as Row[]) ?? [];
  if (last) await host.collections.update('contract_suspensions', last.id as string, { end_date });
  return host.collections.update(K, id, { status: 'active' }, { expect: { status: ['suspended'] } });
};

/** Ending the last live contract ends the employment. */
const endContract: ExtensionAction = async (input, host) => {
  const { id, ended_at, end_reason_code, notes } = input as { id: string; ended_at: string; end_reason_code?: string; notes?: string };
  const contract = await load(host, K, id, 'contract');
  if (contract.status === 'ended') throw new ActionRefusal(409, 'contract_ended', 'This contract has already ended.');
  const ended = await host.collections.update(
    K,
    id,
    { status: 'ended', ended_at, end_date: contract.end_date ?? ended_at, end_reason_code: end_reason_code ?? null, end_notes: notes ?? null },
    { expect: { status: [contract.status as string] } },
  );
  const employee_id = contract.employee_id as string;
  if (!(await records(host, K, { employee_id, status: { in: LIVE } }, 1)).length) {
    await host.collections.update(E, employee_id, { status: 'terminated', end_date: ended_at });
  }
  return ended;
};

export const employeesActions = {
  hire,
  importEmployees,
  editEmployee,
  addDepartment: add('departments'),
  editDepartment: edit('departments', 'department'),
  addPosition: add('job_positions'),
  editPosition: edit('job_positions', 'position'),
  addCycle: add('performance_cycles'),
  editCycle: edit('performance_cycles', 'review cycle'),
  removeEmployee,
  removeDepartment: remove('departments', 'department'),
  removePosition: remove('job_positions', 'position'),
  terminate,
  setSalary,
  addEmergencyContact,
  submitReview,
  acknowledgeReview,
  signContract,
  amendContract,
  suspendContract,
  resumeContract,
  endContract,
};
