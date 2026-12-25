import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { mediaActions } from './actions.js';

// Files, folders and uploads are the engine's (`/api/storage`). What this
// extension adds is collections it declares in `schema/collections/`: tags,
// favorites, curated media collections and AI metadata, each referencing a
// file by id. The engine creates them, owns their rules and serves them
// through the data API. What is left in code is `actions.ts`: putting a stored
// file into a media collection, and changing its place there.
const extension: ZveltioExtension = {
  name: 'content/media',
  category: 'content',
  mountStrategy: 'subapp',

  actions: mediaActions,

  async register() {},
};

export default extension;
