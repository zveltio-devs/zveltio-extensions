import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { exportActions } from './actions.js';

// The templates are a collection this extension declares in `schema/collections/`;
// the engine owns it. What is left in code is the one action in `actions.ts`.
const extension: ZveltioExtension = {
  name: 'data/export',
  category: 'data',
  mountStrategy: 'subapp',

  actions: exportActions,

  async register() {},
};

export default extension;
