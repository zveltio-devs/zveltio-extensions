import type { ExtensionJob } from '@zveltio/sdk/extension';
import { passDue, runDue, sendQueued } from './actions.js';

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const overdue: ExtensionJob = async (_input, host) => {
  await passDue(host);
};

const recurring: ExtensionJob = async (_input, host) => {
  await runDue(host);
};

const emails: ExtensionJob = async (_input, host) => {
  await sendQueued(host);
};

export default { overdue, recurring, emails };
