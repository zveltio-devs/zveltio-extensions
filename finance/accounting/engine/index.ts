import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { accountingActions } from './actions.js';
import { bnrActions } from './bnr.js';
import { documentActions } from './documents.js';
import { returnActions } from './returns.js';

// The chart of accounts, cost centres, fiscal years, exchange rates, budgets,
// journal entries and their lines, recurring templates and tax reports are
// collections this extension declares in `schema/collections/` (manifest
// `collections`); the engine creates them, owns their rules and serves them
// through the data API. What is left in code is the ledger's life and its
// reports, the actions in `actions.ts`, the invoices that post themselves, in `documents.ts`,
// and the VAT return, in `returns.ts`.
const extension: ZveltioExtension = {
  name: 'finance/accounting',
  category: 'finance',
  mountStrategy: 'subapp',

  actions: { ...accountingActions, ...documentActions, ...returnActions, ...bnrActions },

  async register() {},
};

export default extension;
