// TEST MATERIAL ONLY. The key of the edge's admission tickets the suites compose the core with (services/core/src/http/admissionTicket.ts):
// 32 bytes of a label's digest, made in the suite's process, never a deploy's key and never written anywhere; and a ticket minted with it as
// the edge's admission mints one (services/core/src/http/edgeRoutes.ts), for a suite of the masked ingest that makes no admission.

import { createHash } from 'node:crypto';
import { mintTicket, ticketKeyOf, type TicketKey } from '../admissionTicket.ts';
import { idempotencyKeyDigest, readIdempotencyKey } from '../ingestOperation.ts';
import { TICKET_LIFETIME_SECONDS } from '../server.ts';

/** The suites' key of the admission's tickets: TEST material, a label's SHA-256. */
export const TEST_ADMISSION_TICKET_KEY: Uint8Array = createHash('sha256').update('TEST MATERIAL ONLY: the admission ticket key of the suites').digest();

/** The suites' key, as a route of the channel takes it. */
export const testTicketKey = (): TicketKey => ticketKeyOf(TEST_ADMISSION_TICKET_KEY);

/** What a suite's ticket names: the subject, the scope, the key as the header carries it, the project's incarnation, and its instant. */
export type TestTicketClaims = {
    readonly subject: string;
    readonly projectId: string;
    readonly spaceId: string;
    readonly idempotencyKey: string;
    readonly incarnationId: string;
    /** Epoch milliseconds: the admission's instant, the ticket's end TICKET_LIFETIME_SECONDS later unless `exp` says otherwise. */
    readonly nowMs: number;
    readonly exp?: number;
    readonly key?: TicketKey;
    /** The logout clock its admission read: 0, the clock before any kill, unless a suite says otherwise. */
    readonly logoutOrder?: number;
    /** The project's erasure mark its admission read: 0, no erasure seen, unless a suite says otherwise. */
    readonly erasureMark?: number;
    /** The receipt's ticket its admission took: 1 unless a suite says, so that a suite's writes in its order are none of them overtaken. */
    readonly receiptTicket?: number;
    /** The registry's generation its admission read: 0 unless a suite says. */
    readonly registryGeneration?: number;
    /** The MCP host's digest its admission read: none unless a suite says. */
    readonly host?: string | null;
    /** Whether its subject held the project's mandate when its admission read the facts: not unless a suite says. */
    readonly administered?: boolean;
    /** The memory its admission named as replaced, and the Space its gate admitted it in: none unless a suite says. */
    readonly replaces?: { readonly document: string; readonly space: string | null };
    /** The tags the edge read its payload copies: none unless a suite says. */
    readonly copies?: readonly string[] | null;
};

/** A ticket with the suites' key, its key's digest as the route digests the header's: the key's quotes off. */
export function testTicket(claims: TestTicketClaims): string {
    const read = readIdempotencyKey({ 'idempotency-key': claims.idempotencyKey });
    return mintTicket(claims.key ?? testTicketKey(), {
        v: 1, sub: claims.subject, cred: '00000000-0000-4000-8000-000000000000', aud: 'edge-rest', ws: claims.projectId, inc: claims.incarnationId, sp: claims.spaceId,
        op: 'ingest', idk: idempotencyKeyDigest(read.ok ? read.key : claims.idempotencyKey), exp: claims.exp ?? Math.floor(claims.nowMs / 1000) + TICKET_LIFETIME_SECONDS,
        lo: claims.logoutOrder ?? 0, em: claims.erasureMark ?? 0, rg: claims.registryGeneration ?? 0, rt: claims.receiptTicket ?? 1, hc: claims.host ?? null,
        ad: claims.administered ?? false, rd: claims.replaces?.document ?? null, rs: claims.replaces?.space ?? null, cp: claims.copies ?? null,
    });
}
