import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { purchaseActions } from './actions.js';

// Supplier invoices, their lines and payments, and the e-Facturi that could not
// be read are collections this extension declares in `schema/collections/`; the
// engine creates them and serves them through the data API. In code is what a
// plain edit cannot do: `actions.ts`, and the hourly job in `jobs.ts`.
const extension: ZveltioExtension = {
  name: 'finance/purchases',
  category: 'finance',
  mountStrategy: 'subapp',

  actions: purchaseActions,

  async register() {},
};

export default extension;
