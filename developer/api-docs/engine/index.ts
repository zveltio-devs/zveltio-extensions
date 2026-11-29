import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { apiDocsActions } from './actions.js';

const extension: ZveltioExtension = {
  name: 'developer/api-docs',
  category: 'developer',
  actions: apiDocsActions,
  async register() {},
};

export default extension;
