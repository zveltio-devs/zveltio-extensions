import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { documentActions } from './actions.js';

// Documents, numbering sequences and signatures are collections this extension
// declares; the engine creates them and serves them through the data API. What
// is left in code is the one action, `generate`.
const extension: ZveltioExtension = {
  name: 'content/documents',
  category: 'content',
  mountStrategy: 'subapp',

  actions: documentActions,

  async register() {},
};

export default extension;
