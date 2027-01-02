import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { book, move, setStatus } from './actions.js';
import { bookFromWebsite, free, services } from './routes.js';

// The staff books through the actions. A website asks through the three public
// routes, which answer nothing until the firm turns online booking on; what it
// asks for is booked by the `bookOnline` job and answered by e-mail.
const extension: ZveltioExtension = {
  actions: { book, move, setStatus },
  routes: { services, free, bookFromWebsite },
};

export default extension;
