import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { apiDocsActions } from './actions.js';

const extension: ZveltioExtension = {
  actions: apiDocsActions,
};

export default extension;
