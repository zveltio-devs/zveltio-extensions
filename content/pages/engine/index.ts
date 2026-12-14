import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { ICON_NAMES, ICONS } from '../client/icons.js';
import { MOTION_TYPES } from '../client/motion.js';
import { pagesActions } from './actions.js';
import { robots, sitemap } from './sitemap.js';

/**
 * Pages — pages made of blocks, grouped into sites.
 *
 * The extension declares its collections (`schema/collections/`) and its
 * actions; the engine creates, owns and serves the collections through the
 * data API, and its rules decide who reads and writes them. Authors edit
 * `pages`; `publish` writes the sanitized snapshot the site renders into
 * `page_publications`, which is what an operator opens to the `public` role
 * (ADR 0017) or to a portal's roles. `seed` adds sample drafts to a site.
 */
const extension: ZveltioExtension = {
  name: 'content/pages',
  category: 'content',
  mountStrategy: 'subapp',

  actions: pagesActions,
  // `vocabulary`: the lists the editor picks from. A Studio page cannot import
  // outside `studio/src/`, so the engine, which can, hands the lists over.
  // `iconPaths` is the icon set itself (name to SVG path), so the editor's
  // canvas draws an icon block the way the public renderer does.
  routes: {
    sitemap,
    robots,
    vocabulary: () =>
      Response.json({ icons: ICON_NAMES, iconPaths: ICONS, motion: MOTION_TYPES }),
  },

  async register() {},
};

export default extension;
