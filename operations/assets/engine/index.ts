import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { assetsActions } from './actions.js';

// The asset register, its depreciation schedule, maintenance, insurance,
// revaluations and transfers are collections this extension declares in
// `schema/collections/` (manifest `collections`); the engine creates them, owns
// their rules and serves them through the data API. What is left in code is an
// asset's life: the actions in `actions.ts`.
const extension: ZveltioExtension = {
  actions: assetsActions,
};

export default extension;
