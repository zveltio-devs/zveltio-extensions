import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { recordService, renewPaper } from './actions.js';

const extension: ZveltioExtension = {
  actions: { recordService, renewPaper },
};

export default extension;
