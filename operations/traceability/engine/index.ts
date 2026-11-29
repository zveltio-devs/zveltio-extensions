import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { traceabilityActions } from './actions.js';

// The register is collections this extension declares in `schema/collections/`
// (manifest `collections`); the engine creates them, owns their rules and serves
// them through the data API. What is left in code is the actions. The floor
// scanner is a view (`studio/schemas/scanner.json`); labels and reports are
// stored files (ADR 0052).
const extension: ZveltioExtension = {
  name: 'operations/traceability',
  category: 'operations',
  actions: traceabilityActions,

  async register() {},
};

export default extension;
