// What every route of a project's administration does before its own work: the bearer of a session's shape, or a 401 from the headers
// alone, before the body is read; the request's proof verified in memory, before any statement, by the composition's one verifier
// (requestProof.ts); and the proof a statement is conditioned on, the bearer's digest, the instant and the thumbprint of the key the
// proof verified with -- what the caller's read and every conditioned write compare in the statement, so that another key's proof reads
// nothing and writes nothing. A killer's route reads its caller before any lock, and runs its step behind its subject's (asKiller).
//
// THE CALLER'S REFUSALS, in the route's order (services/core/src/repositories/administration.ts, administrationRefusal): no
// session, the uniform 401 and its reason the outcome's; no live project; not an administrator, a member or not; and last, for a
// write, the data plane's session where the administrator's is required.

import type { IncomingHttpHeaders } from 'node:http';
import type { DatabaseHandle, Executor } from '../../../../packages/db/src/index.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { administrationRefusal, readAdministrationCaller, type AdministrationCaller, type AdministrationUse } from '../repositories/administration.ts';
import type { KillerCaller, SessionProof, SubjectTransaction } from '../session/ports.ts';
import { createSessionReader } from '../session/sessions.ts';
import { refusedBearer, unauthorized } from './answers.ts';
import { refused, type ProblemAnswer } from './problem.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { RouteAnswer, RouteRequest } from './server.ts';

export type AdministrationRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** Epoch milliseconds: the instant a session is read at and a write is stamped with; `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/** A request whose bearer and proof the route holds: its client, the bearer, the proof its statements carry, and the instant. */
export type ProvenRequest = {
    readonly db: Executor;
    readonly bearer: string;
    readonly proof: SessionProof;
    /** The thumbprint of the key the request's proof verified with. */
    readonly thumbprint: string;
    readonly at: number;
};

/** The request's bearer and proof, held from the request alone, or the 401 the request alone decides. */
export function provenRequest(request: RouteRequest, options: AdministrationRouteOptions): ProvenRequest | { readonly refusal: RouteAnswer } {
    const early = refusedBearer(request.headers);
    if (early !== null) return { refusal: early };
    const bearer = presentedBearer(request.headers) as string;
    const verified = options.verifyRequestProof({
        method: request.method, target: request.target, headers: request.headers, bearer, ...(request.bytes === undefined ? {} : { bytes: request.bytes }),
    });
    if ('refusal' in verified) return { refusal: verified.refusal };
    const db = options.database.forRequest(request.signal);
    const at = (options.now ?? Date.now)();
    const proof = createSessionReader({ store: new PostgresSessionStore(db), now: () => at }).prove(bearer, verified.thumbprint);
    if (proof === null) return { refusal: unauthorized('malformed_bearer') };
    return { db, bearer, proof, thumbprint: verified.thumbprint, at: proof.at };
}

/** The answer to a caller that may not go on, in the route's order; null when it may. */
export function callerRefused(caller: AdministrationCaller, use: AdministrationUse): ProblemAnswer | null {
    const refusal = administrationRefusal(caller, use);
    if (refusal === null) return null;
    if (refusal === 'unauthorized') return unauthorized(caller.session === null ? caller.reason : 'no_live_session');
    return refused(refusal);
}

/** A caller whose session holds: what a write that reads its caller first goes on with. */
export type AdmittedCaller = AdministrationCaller & { readonly session: { readonly subject: string } };

/** The caller of a write that reads it first, admitted; or its refusal, in the route's order. */
export async function admittedWriter(proven: ProvenRequest, projectId: string): Promise<{ readonly caller: AdmittedCaller } | { readonly answer: RouteAnswer }> {
    const caller = await readAdministrationCaller(proven.db, proven.proof, projectId);
    const refusal = callerRefused(caller, 'admin');
    if (refusal !== null || caller.session === null) return { answer: refusal ?? refused('internal') };
    return { caller: caller as AdmittedCaller };
}

/** A killer whose caller's re-read did not hold, thrown out of its transaction, which goes back whole: what its step read travels with it. */
class KillerRolledBack<T extends KillerCaller> extends Error {
    readonly killed: T;
    constructor(killed: T) {
        super("the killer's caller did not hold at its re-read: rolled back");
        this.name = 'KillerRolledBack';
        this.killed = killed;
    }
}

/**
 * A killer's step, run behind the exclusive lock of `subject`: what it came to, committed; or, where its caller's re-read does not hold,
 * never committed, the transaction gone back whole, and the caller that step read, on the snapshot that decided, the route's answer. It
 * takes the lock: an invented bearer, or a caller that may not go on, is refused before it (admittedWriter).
 */
export async function asKiller<T extends KillerCaller>(proven: ProvenRequest, subject: string, step: (tx: SubjectTransaction) => Promise<T>): Promise<T> {
    try {
        return await new PostgresSessionStore(proven.db).forSubject(subject, 'revoke', async (tx) => {
            const killed = await step(tx);
            if (!killed.callerOk) throw new KillerRolledBack(killed);
            return killed;
        });
    } catch (error) {
        if (error instanceof KillerRolledBack) return error.killed as T;
        throw error;
    }
}

/** The 401 a route with a body answers from its headers alone, before the body is read: no bearer of a session's shape, or no proof at all. */
export function refusedUnread(headers: IncomingHttpHeaders): ProblemAnswer | null {
    return refusedBearer(headers) ?? refusedNoRequestProof(headers);
}
