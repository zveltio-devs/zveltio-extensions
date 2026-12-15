import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { documentTemplateActions } from './actions.js';

// Templates and renders are collections this extension declares; the engine
// creates them and serves them through the data API. What is left in code is
// the one action, `generate`.
const extension: ZveltioExtension = {
  name: 'content/document-templates',
  category: 'content',
  mountStrategy: 'subapp',

  actions: documentTemplateActions,

  async register() {},
};

export default extension;
