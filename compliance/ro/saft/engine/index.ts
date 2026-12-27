import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { saftActions } from './actions.js';

// The files are collections this extension declares in `schema/collections/`
// (manifest `collections`); the engine creates them, owns their rules and serves
// them through the data API. What is left in code is working the file out.
const extension: ZveltioExtension = {
  name: 'compliance/ro/saft',
  category: 'compliance',
  mountStrategy: 'subapp',

  actions: saftActions,

  async register() {},
};

export default extension;
