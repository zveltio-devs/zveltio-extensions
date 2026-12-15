import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { gdprActions } from './actions.js';

// The register is collections this extension declares in `schema/collections/`
// (manifest `collections`); the engine creates them, owns their rules and serves
// them through the data API. What is left in code is the actions. The data
// subject's rights are the engine's: `GET /api/me/export` (Art. 15) and
// `DELETE /api/me` (Art. 17, ADR 0046); their own rows here they read through the
// data API, filtered on `created_by`.
const extension: ZveltioExtension = {
  name: 'compliance/gdpr',
  category: 'compliance',
  mountStrategy: 'subapp',

  actions: gdprActions,

  async register() {},
};

export default extension;
