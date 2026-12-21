// The masker's answer to a clear request, family by family: each family's exit by its project's
// switch and the credential's levels its call carried, read by the core in the request's first statement; each level only narrows, and
// none makes a consent, so a request asked masked is masked whatever they say. Decided once a request, one walk of the families
// (packages/masker-wire, exitsOf), by question.mask, tool.mask and the edge's search: what the reply says, and, where a continuation is
// sealed, what it binds for the rendering (boundConsent), the families the policy let out and no other.

import { exitsOf, type ExitFamily, type Presentation } from '../../../../packages/masker-wire/src/index.ts';
import type { BoundConsent, ConsentReason } from '../custody/gbcap.ts';

export { exitsOf };

/** A request's exits, decided once: what its reply says, and the families its policy lets out, in their order; none asked masked. */
export type Exits = { readonly presentation: Presentation; readonly out: readonly ExitFamily[] };

/** The consent a continuation binds, off its request's exits: masked as asked; asked in clear, the families let out, or masked and why where none is. */
export function boundConsent(exits: Exits): { readonly consent: BoundConsent; readonly reason?: ConsentReason } {
    const { presentation, out } = exits;
    if (presentation.requested === 'masked') return { consent: { mode: 'masked' } };
    if (out.length > 0) return { consent: { mode: 'clear', families: out } };
    return { consent: { mode: 'masked' }, reason: 'degradedReason' in presentation && presentation.degradedReason === 'HOST_UNVERIFIED' ? 'HOST_UNVERIFIED' : 'POLICY_REQUIRES_MASKED' };
}
