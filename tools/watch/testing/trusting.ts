// The authorities a lesson of the watch gives its own process, as NODE_EXTRA_CA_CERTS gives them to a process at its start, the one time
// Node reads it.

import type { TestContext } from 'node:test';
import tls from 'node:tls';
import type { TestIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';

/** What the process trusts by itself, read before any lesson gives it more. */
const OWN = tls.getCACertificates('default');

/** The authorities trusted beside the process's own from now to the lesson's end, in the place of any the lesson gave before. */
export function trusting(t: TestContext, ...authorities: readonly TestIdentity[]): void {
    tls.setDefaultCACertificates([...OWN, ...authorities.map((authority) => authority.certificate)]);
    t.after(() => { tls.setDefaultCACertificates(OWN); });
}
