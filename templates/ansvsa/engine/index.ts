import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { ansvsaActions } from './actions.js';

// Everything this extension stores is a collection it declares in
// `schema/collections/` (manifest `collections`); the engine creates it and serves
// it through the data API. What is left in code is `seed`, which writes the
// reference rows an office starts from.
const extension: ZveltioExtension = {
  name: 'templates/ansvsa',
  category: 'templates',
  actions: ansvsaActions,
  async register() {},
};

export default extension;
