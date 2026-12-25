import type { ExtensionJob } from "@zveltio/sdk/extension";
import { expireQuotes } from "./actions.js";

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const expiry: ExtensionJob = async (_input, host) => {
	await expireQuotes(host);
};

export default { expiry };
