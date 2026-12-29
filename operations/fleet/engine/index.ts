import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { recordService, renewPaper } from './actions.js';

const extension: ZveltioExtension = {
  name: 'operations/fleet',
  category: 'operations',
  mountStrategy: 'subapp',

  actions: { recordService, renewPaper },

  async register() {},
};

export default extension;
