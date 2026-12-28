import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { handoverActions } from './actions.js';

// The hand-overs are collections this extension declares in
// `schema/collections/` (manifest `collections`); the engine creates them, owns
// their rules and serves them through the data API. What is left in code is
// putting the month together.
const extension: ZveltioExtension = {
  name: 'compliance/ro/handover',
  category: 'compliance',
  mountStrategy: 'subapp',

  actions: handoverActions,

  async register() {},
};

export default extension;
