// The `applyEvent` job as the engine's Deno runner runs it (ADR 0022): no
// permissions, every collection call a message to the engine. It declares no
// egress; it runs there because the extension is isolated (ADR 0062).

import type { JobHost } from '@zveltio/sdk/extension';
import { applyStripeEvent, type StripeEvent } from './lib/stripe-client.js';

const applyEvent = (input: unknown, host: JobHost) => applyStripeEvent(input as StripeEvent, host);

export default { applyEvent };
