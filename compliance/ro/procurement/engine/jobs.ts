import type { ExtensionJob } from '@zveltio/sdk/extension';
import { expireContracts } from './actions.js';

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const contracts: ExtensionJob = async (_input, host) => {
  await expireContracts(host);
};

export default { contracts };
