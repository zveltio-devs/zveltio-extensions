import type { ExtensionJob } from "@zveltio/sdk/extension";
import { endCancelled } from "./actions.js";

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const cancellations: ExtensionJob = async (_input, host) => {
	await endCancelled(host);
};

export default { cancellations };
