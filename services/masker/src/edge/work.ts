// The edge's work once a request is read: the ingest, a job's state, a credential alone and the search, each
// the core's calls in their order, shared by the REST edge and the hosted MCP's tools (mcp/), which differ in their audience alone; and the
// REST edge's list of identities. The ingest: the admission, then the retry's fingerprint compared, or the masking and the enqueue, admitted
// and masked again once where the Space's epoch moved between them; an MCP host's, which gives no key, is admitted by every key that the same
// call may have been written under, in the one admission (mcp/sameCall.ts).
// The search: a field not served refused first; then the admission and its
// read gate, the question masked as question.mask masks it -- for an answer or its reason with the continuation its agent presents --, and
// the search under the ticket, rows or the answer beside them; asked in clear, each family answered by the policy the admission read
// (calls/exit.ts), rows rendered in the masker's TLS by it, narrowed by the levels the core read again (render.ts), a list's forms alike.
// Each answer of the core's names its caller, whose bucket the call takes (limits.ts), an answer or its reason the answer's before its
// masking. What the core refused passes as its code where the operation declares it, a 401 with its challenge; a ticket or a peer the core
// refused at the enqueue or the search, the channel's failure, 503 unavailable; else 503 or 500.

import {
    COPIES_MOST, MARK_REFUSALS, TLS_CLEAR, copiedTags, maskedIngestBody, payloadTexts, namesPage, narrowedPolicy, placesOf, type EdgeAdmitAnswer, type EdgeAudience, type EdgeCaller, type EdgeOperation, type ExitFamily,
    type MarkRefusal, type MaskerRefusal, type ReleasedAnswerMember, type SearchAnswerMember,
} from '../../../../packages/masker-wire/src/index.ts';
import { payloadIssue, placeLogged } from '../../../../packages/surface/src/payloadForms.ts';
import { COPIES_PAST_MOST } from '../../../../packages/surface/src/problems.ts';
import { boundConsent, exitsOf } from '../calls/exit.ts';
import { identityForms, listedFamilies, namedPairs, sideForm, type NamedPairs } from '../calls/identityList.ts';
import { fingerprintWithoutEnvelope } from '../calls/ingestFingerprint.ts';
import { maskWithoutEnvelope, type IngestCallDeps } from '../calls/ingestMask.ts';
import { atItsEnd, callTime } from '../calls/turns.ts';
import { heldMark, markFamilies, maskQuestionWithoutEnvelope, type QuestionCallDeps } from '../calls/questionMask.ts';
import { MalformedCall, MaskerRefused, refused } from '../calls/refusal.ts';
import { openedPart, releasedTailFor } from '../calls/replyRender.ts';
import { decodeFrame, releasedMember, type ReleasedTail } from '../../../../packages/seal/src/index.ts';
import { openContinuation } from '../custody/gbcap.ts';
import { openReleased } from '../custody/requestSealed.ts';
import type { IngestPayload, QuestionPayload } from '../envelope/payload.ts';
import { knownOf, sessionOf, vocabularyOfCall, wrapOf } from '../server/readers.ts';
import { DEADLINE_PASSED, invalidRequest, isProblemCode, markRefused, problem, unavailable, type EdgeAnswer } from './answers.ts';
import { CoreUnavailable, type CoreRefusal, type EdgeCore } from './core.ts';
import type { EdgeLimits, Limited } from './limits.ts';
import { calledBy, memoryIdOf, storedKey, type DrawnKey } from './mcp/sameCall.ts';
import { leaving, materialOf, renderAnswer, renderRows, shownAtTheEdge, type QuestionMaterial, type TagValue } from './render.ts';
import { sha256Hex } from './request.ts';

/** What a masking's refusal answers at the edge, the masker's own: the client's content, the model, the time, or the core's defect. */
const MASKING: Partial<Readonly<Record<MaskerRefusal, EdgeAnswer>>> = {
    content_too_long: problem('content_too_long'),
    content_too_complex: problem('body_too_large'),
    ner_refused: problem('body_too_large'),
    masker_busy: unavailable(),
    ner_unavailable: unavailable(),
    ner_timeout: DEADLINE_PASSED,
    deadline_passed: DEADLINE_PASSED,
    // A tag the payload copies that its subject reads in clear in no writing: the value to write; one whose provenance the masking cannot
    // tell where it stands: to write apart.
    tag_not_readable: problem('tag_not_readable'),
    copy_not_masked: problem('copy_not_masked'),
};

/**
 * A masking's refusal as the edge answers it, the refusal on its line; one of no answer here -- a wrap the core carried that does not open --
 * the core's defect, 500. An input the masking refuses is the member it read, as the masking says it (envelope/payload.ts, maskedOf).
 */
function maskingFailed({ code, issues }: MaskerRefused, of: 'ingest' | 'search'): EdgeAnswer {
    if (code !== 'mask_input_refused') return maskingRefused(code, of === 'ingest' ? '/content' : '/question');
    const places = placesOf(issues) ?? [];
    return { ...problem('invalid_request', { issues: places.flatMap((place) => payloadIssue(of, place) ?? []) }), refusal: code, ...(places[0] === undefined ? {} : { place: placeLogged(places[0]) }) };
}

/** A refusal of the masking's by its code alone, of the member it read. */
export function maskingRefused(code: MaskerRefusal, member: '/content' | '/question'): EdgeAnswer {
    // A content whose tags its dictionary or its identities cannot hold, or that its masker cannot read in its call's time: past the masker's
    // bound, a page sent smaller, the cause by its member.
    if (code === 'dictionary_too_large' || code === 'too_many_identities' || code === 'content_too_slow') return { ...problem('content_too_long', { issues: [{ path: member, code }] }), refusal: code };
    return { ...(MASKING[code] ?? problem('internal')), refusal: code };
}

/** What a 401 of the core's carries at the edge: the bearer's challenge, the credential presented not live. */
export const INVALID_TOKEN_CHALLENGE = 'Bearer error="invalid_token"';

/** A refusal of the core's as the edge answers it: its code when the operation declares it, with the extras its form passed, a 401 with its challenge; else 503 or 500. */
export function passedOn(refusal: CoreRefusal, declared: ReadonlySet<string>): EdgeAnswer {
    const detail = refusal.detail === undefined ? {} : { detail: refusal.detail };
    if (!isProblemCode(refusal.code) || !declared.has(refusal.code)) return refusal.status === 503 ? unavailable(undefined, detail) : problem('internal', detail);
    if (refusal.code === 'unavailable' || refusal.code === 'rate_limited') return unavailable(undefined, detail);
    const answer = problem(refusal.code, {
        ...(refusal.openVersion === undefined ? {} : { openVersion: refusal.openVersion }), ...(refusal.spacePositions === undefined ? {} : { spacePositions: refusal.spacePositions }),
        ...(refusal.issues === undefined ? {} : { issues: refusal.issues }), ...detail,
    });
    return answer.status === 401 ? { ...answer, headers: { ...answer.headers, 'www-authenticate': INVALID_TOKEN_CHALLENGE } } : answer;
}

/** What the edge's work runs with: the core's client, the ingest's and the question's masking deps, the limits, what each operation declares. */
export type EdgeWork = {
    readonly core: EdgeCore;
    readonly deps: IngestCallDeps;
    /** The question's deps: the interactive turns, and the model's port as the interactive queue reaches it (server/server.ts). */
    readonly question: QuestionCallDeps;
    readonly limits: EdgeLimits;
    readonly declared: {
        readonly ingest: ReadonlySet<string>; readonly job: ReadonlySet<string>; readonly search: ReadonlySet<string>; readonly spaces: ReadonlySet<string>;
        readonly identities: ReadonlySet<string>;
    };
    /** The fields the search's rows hold, and a job's, as their served operations declare them. */
    readonly searchFields: ReadonlySet<string>;
    readonly jobFields: ReadonlySet<string>;
};

/**
 * A request's time at the edge, on its clock: when its deadline falls, what its work names to answer there in place of the deadline's own,
 * and its deadline, what a page's own work is weighed against (calls/turns.ts, CallTime): its receipt and admission no work of the page's.
 */
export type EdgeClock = { readonly now: () => number; readonly endsAt: number; readonly lastWord: (answer: EdgeAnswer) => void; readonly fullMs: number };

/**
 * An ingest's request as the edge read it: its credential's digest, the audience of its route, its scope, its payload, its clock; and its key, its
 * client's, the memory's id in its payload too; or, of a call that names neither, what both are drawn as, its own first (mcp/sameCall.ts).
 */
export type EdgeIngestRequest = {
    readonly digest: string;
    readonly audience: EdgeAudience;
    readonly projectId: string;
    readonly spaceId: string;
    readonly payload: IngestPayload;
    readonly clock?: EdgeClock;
} & ({ readonly idempotencyKey: string } | { readonly drawn: readonly DrawnKey[] });

/** The ingest's answer and the calls it made to the core. */
export type Worked = { readonly answer: EdgeAnswer; readonly coreCalls: number };

/** Where a job's state is read at the edge: the same path as the core's, its route's (the declaration's Location). */
export const jobLocation = (projectId: string, jobId: string) => `/v1/projects/${encodeURIComponent(projectId)}/jobs/${encodeURIComponent(jobId)}`;

/** The 202 the edge answers, the core's own: its job, the write's document and the version received, and whether it bound what it replaces, a retry's the first's. */
const accepted = (projectId: string, job: {
    readonly jobId: string; readonly state: string; readonly repeated: boolean; readonly documentId?: string; readonly version?: number; readonly replacement?: 'bound' | 'unbound';
}): EdgeAnswer => ({
    status: 202, headers: { location: jobLocation(projectId, job.jobId) },
    body: {
        status: 'Accepted', jobId: job.jobId, state: job.state, repeated: job.repeated, ...(job.documentId === undefined ? {} : { documentId: job.documentId, version: job.version }),
        ...(job.replacement === undefined ? {} : { replacement: job.replacement }),
    },
});

/** A limit's verdict as the edge answers it: past its rate 429 with the seconds until a token, its table full 503; through, none. */
const refusedBy = (limited: Limited): EdgeAnswer | null => {
    if (limited.ok) return null;
    return limited.why === 'rate' ? problem('rate_limited', {}, { 'retry-after': String(limited.retryAfterSeconds) }) : unavailable();
};

/**
 * A call of an MCP host's past its ingest, once the core named its caller: its app's bucket when the core keeps a limit, else the host's
 * own; a REST child's read, of no host, none.
 */
const hostHeld = (work: EdgeWork, caller: EdgeCaller): EdgeAnswer | null =>
    (caller.host === null ? null : refusedBy(work.limits.afterAdmission(caller.subject, caller.limits, caller.host)));

/**
 * What is answered where an operation's key names a job that is not this request's, which wrote nothing: of a client's key, that it named another request, and
 * to change it; of a call's, which no host holds and the clock changes, that the call may be made again in a while, its line naming why.
 */
const reused = (called: boolean): EdgeAnswer => (called ? unavailable('idempotency_key_reused') : problem('idempotency_key_reused'));

/** Whether the core refused an admission's body whole, as of no form it reads or past its own bounds. */
const unreadable = ({ status }: CoreRefusal): boolean => status === 400 || status === 413;

/**
 * The ingest at the edge, its calls in their order. From its enqueue's sending until the core says it enqueued or refused, no one here knows
 * whether the write is made: what is answered meanwhile, the deadline's answer among it, is unconfirmed (answers.ts).
 */
export async function edgeIngest(work: EdgeWork, request: EdgeIngestRequest, signal: AbortSignal): Promise<Worked> {
    const { core, deps } = work;
    let coreCalls = 0;
    const done = (answer: EdgeAnswer): Worked => ({ answer, coreCalls });
    // The first admission's ticket, handed back on the admission again: one request, one receipt, whatever the epoch did between.
    let priorTicket: string | undefined;
    // The page the provenance names, read in clear here, as the sealed route's client names it in its header: the core reads its document's session by it.
    const { provenance } = request.payload;
    const page = provenance !== undefined && namesPage(provenance) ? {
        sourceDoc: String(provenance.sourceDoc), pageNumber: Number(provenance.pageNumber), ...(provenance.version === undefined ? {} : { version: String(provenance.version) }),
    } : undefined;
    // The memory the payload names as replaced, read in clear here, as the sealed route's client names it in its header: the core reads its
    // writer's candidate of its Space by it.
    const replaces = request.payload.replaces?.document;
    // The tags the payload holds, read in clear here as the sealed route's client declares them: the core reads a writing its subject reads in clear of each.
    // Past the most an admission names, the write is refused before any call, its detail the bound.
    const copies = copiedTags(payloadTexts(request.payload));
    if (copies.length > COPIES_MOST) return done(problem('body_too_large', { detail: COPIES_PAST_MOST }));
    /** The writes this request may be, its own the first: each its operation's key and its memory's id, which of those drawn of a call is its caller's. */
    const writesOf = (caller: EdgeCaller): ReadonlyArray<{ readonly idempotencyKey: string; readonly memoryId: string }> => ('drawn' in request
        ? request.drawn.flatMap(({ idempotencyKey, memories }) => memories.map((memory) => ({ idempotencyKey, memoryId: memoryIdOf(memory, caller) })))
        : [{ idempotencyKey: request.idempotencyKey, memoryId: request.payload.memoryId }]);
    const scopeOf = ({ idempotencyKey, memoryId }: { readonly idempotencyKey: string; readonly memoryId: string }) =>
        ({ workspace: request.projectId, space: request.spaceId, idempotencyKey, operation: 'ingest', payload: { ...request.payload, memoryId } });
    // What each admission of a round names the operation by, one unless a core is asked for each key apart: a client's key, by its SHA-256 as the core
    // digests the header's (services/core/src/http/ingestOperation.ts), or a call's every key.
    const called = 'drawn' in request;
    let named: readonly EdgeOperation[] = ['drawn' in request ? { sameCall: calledBy(request.drawn) } : { idempotencyKeyDigest: sha256Hex(request.idempotencyKey) }];
    let counted = false;
    /**
     * A round's admission, by what it names in turn; or what is answered at once: the core's refusal; the caller's rate's, whose one token the first admission
     * takes; or the retry, the job of a write this request may be, its fingerprint that one's, with no NER and no epoch key.
     */
    const admit = async ([by, ...others]: readonly EdgeOperation[]): Promise<{ readonly admission: EdgeAdmitAnswer } | { readonly answer: EdgeAnswer }> => {
        coreCalls += 1;
        const admitted = await core.admit({
            credentialDigest: request.digest, audience: request.audience, projectId: request.projectId, spaceId: request.spaceId, operation: 'ingest', ...by!,
            ...(priorTicket === undefined ? {} : { priorTicket }), ...(page === undefined ? {} : { page }), ...(replaces === undefined ? {} : { replaces }),
            ...(copies.length === 0 ? {} : { copies }),
        }, signal);
        if (!admitted.ok) {
            if (by!.sameCall === undefined || !unreadable(admitted.refusal)) return { answer: passedOn(admitted.refusal, work.declared.ingest) };
            // A core of a release that knows no call by its keys, which an upgrade leaves beside this masker for some minutes: whose the credential is,
            // and then an admission for each key, by the digest that this release's core stores it under, the call's own the last, which the enqueue takes.
            coreCalls += 1;
            const read = await edgeCaller(work, request.digest, signal);
            if ('answer' in read) return read;
            const [own, ...before] = by!.sameCall;
            named = [...before, own!].map((key) => ({ idempotencyKeyDigest: storedKey(key, read.caller) }));
            return admit(named);
        }
        const admission = admitted.value;
        const { job } = admission;
        const limited = counted ? null : refusedBy(work.limits.afterAdmission(admission.subject, admission.limits, admission.host));
        counted = true;
        if (limited !== null) return { answer: limited };
        const roots = admission.roots.map(wrapOf);
        const same = job !== null && writesOf(admission).some((write) => fingerprintWithoutEnvelope(deps.custody, { ...scopeOf(write), roots }) === job.requestFingerprint);
        if (same) return { answer: accepted(request.projectId, { ...job, repeated: true }) };
        return others.length === 0 ? { admission } : admit(others);
    };
    // Why the enqueue was refused and the request admitted again, each once and no more.
    const again = new Set<string>();
    let enqueuing = false;
    try {
        for (;;) {
            const asked = request.clock?.now() ?? 0;
            const read = await admit(named);
            if ('answer' in read) return done(read.answer);
            const { admission } = read;
            if (admission.job !== null) return done(reused(called));
            priorTicket ??= admission.ticket;
            const roots = admission.roots.map(wrapOf);
            // A page's masking paced by the time its request has left, its enqueue's kept as long as its admission's call took; at the
            // deadline, its work not done, the refusal its waits name (calls/turns.ts, atItsEnd).
            const clock = request.clock;
            const endsAt = clock === undefined ? 0 : clock.endsAt - (clock.now() - asked);
            if (clock !== undefined && endsAt - clock.now() < 1) return done(maskingRefused('deadline_passed', '/content'));
            const time = clock === undefined ? undefined : callTime(clock.now, endsAt, endsAt - clock.now(), clock.fullMs);
            const atTheEnd = () => clock!.lastWord(maskingRefused(atItsEnd(time!), '/content'));
            if (time !== undefined) signal.addEventListener('abort', atTheEnd, { once: true });
            const masked = await maskWithoutEnvelope({
                ...scopeOf(writesOf(admission)[0]!), copies, roots, epochKeys: admission.epochKeys.map(wrapOf), currentEpoch: admission.currentEpoch, knownIdentities: knownOf(admission.knownIdentities),
                vetoes: admission.vetoes, registryGeneration: admission.registryGeneration, profile: admission.profile,
                ...(admission.session === undefined ? {} : { session: sessionOf(admission.session) }),
                ...(admission.copied === undefined ? {} : { copied: admission.copied }),
            }, time === undefined ? deps : { ...deps, time }, signal).finally(() => signal.removeEventListener('abort', atTheEnd));
            coreCalls += 1;
            const body = maskedIngestBody(masked.answer);
            enqueuing = true;
            request.clock?.lastWord({ ...DEADLINE_PASSED, unconfirmed: true });
            const enqueued = await core.enqueue({ ticket: admission.ticket, projectId: request.projectId, spaceId: request.spaceId, body }, signal);
            if (enqueued.ok) return done(accepted(request.projectId, enqueued.value));
            // The core's own failure -- its deadline, its way to the database lost, a defect -- does not say whether the write was made
            // (services/core/src/http/ingestRoute.ts); any other refusal is its decision, nothing written.
            if (enqueued.refusal.status >= 500) return done({ ...passedOn(enqueued.refusal, work.declared.ingest), unconfirmed: true });
            enqueuing = false;
            request.clock?.lastWord(DEADLINE_PASSED);
            // The enqueue's 401 of the channel -- the ticket refused (another core's key, a ticket changed on its way) or the peer -- is
            // never the client's credential: 503, which a retry may answer, and never invalid_token, which tells a client holding a live
            // credential to get another. Its other 401, `unauthorized`, is the credential's: a kill of its subject since the admission,
            // which the enqueue reads off the subject's logout epoch, not off the credential -- a dead credential now, passed on below.
            if (enqueued.refusal.code === 'channel_refused') return done(unavailable('enqueue_unauthorized'));
            // Admitted again once for each of two refusals, which wrote nothing. A rotation between the two calls: masked again under the epoch the Space is at
            // now. The same call written meanwhile under this key, its memory by the other of its ids: the admission finds it.
            const { code } = enqueued.refusal;
            if (code !== 'stale_epoch' && !(called && code === 'idempotency_key_reused')) return done(passedOn(enqueued.refusal, work.declared.ingest));
            if (again.has(code)) return done(code === 'stale_epoch' ? unavailable('epoch_not_current') : reused(true));
            again.add(code);
        }
    } catch (error) {
        if (error instanceof MaskerRefused) return done(maskingFailed(error, 'ingest'));
        if (error instanceof CoreUnavailable && enqueuing && error.sent) return done({ ...unavailable(), unconfirmed: true });
        if (error instanceof CoreUnavailable || error instanceof MalformedCall) return done(unavailable());
        throw error;
    }
}

/** A job's read as the edge read it. */
export type EdgeJobRead = { readonly digest: string; readonly audience: EdgeAudience; readonly projectId: string; readonly jobId: string; readonly fields: readonly string[] | null };

/** The job's state at the edge, its fields held to the served list before the core is asked and each sent once, the REST route's and the MCP's alike: one call, one statement at the core; an MCP host's held to its rate. */
export async function edgeJob(work: EdgeWork, request: EdgeJobRead, signal: AbortSignal): Promise<Worked> {
    if (request.fields !== null && request.fields.some((field) => !work.jobFields.has(field))) return { answer: invalidRequest([{ in: 'query', name: 'fields', code: 'unknown_field' }]), coreCalls: 0 };
    try {
        const read = await work.core.readJob({
            credentialDigest: request.digest, audience: request.audience, projectId: request.projectId, jobId: request.jobId,
            ...(request.fields === null ? {} : { fields: [...new Set(request.fields)] }),
        }, signal);
        if (!read.ok) return { answer: passedOn(read.refusal, work.declared.job), coreCalls: 1 };
        const held = hostHeld(work, read.value);
        if (held !== null) return { answer: held, coreCalls: 1 };
        const { job, retryAfterSeconds } = read.value;
        return { answer: { status: 200, body: job, ...(retryAfterSeconds === undefined ? {} : { headers: { 'retry-after': String(retryAfterSeconds) } }) }, coreCalls: 1 };
    } catch (error) {
        if (error instanceof CoreUnavailable) return { answer: unavailable(), coreCalls: 1 };
        throw error;
    }
}

/** Whose an MCP host's credential is, read alone: one call, one statement at the core; or the core's refusal. It takes no token of the host's rate. */
async function edgeCaller(work: EdgeWork, credentialDigest: string, signal: AbortSignal): Promise<{ readonly caller: EdgeCaller } | { readonly answer: EdgeAnswer }> {
    try {
        const read = await work.core.checkCredential({ credentialDigest, audience: 'edge-mcp' }, signal);
        return read.ok ? { caller: read.value } : { answer: passedOn(read.refusal, work.declared.job) };
    } catch (error) {
        if (error instanceof CoreUnavailable) return { answer: unavailable() };
        throw error;
    }
}

/** A credential read alone, the hosted MCP's: 200 with nothing, the core's refusal, or its host's rate's. */
export async function edgeCredential(work: EdgeWork, digest: string, signal: AbortSignal): Promise<Worked> {
    const read = await edgeCaller(work, digest, signal);
    return { answer: 'answer' in read ? read.answer : hostHeld(work, read.caller) ?? { status: 200 }, coreCalls: 1 };
}

/** The Spaces the credential's person may read in a project: one call, one statement at the core; an MCP host's held to its rate. */
export async function edgeSpaces(work: EdgeWork, request: { readonly digest: string; readonly audience: EdgeAudience; readonly projectId: string }, signal: AbortSignal): Promise<Worked> {
    try {
        const read = await work.core.listSpaces({ credentialDigest: request.digest, audience: request.audience, projectId: request.projectId }, signal);
        if (!read.ok) return { answer: passedOn(read.refusal, work.declared.spaces), coreCalls: 1 };
        return { answer: hostHeld(work, read.value) ?? { status: 200, body: { data: read.value.data } }, coreCalls: 1 };
    } catch (error) {
        if (error instanceof CoreUnavailable) return { answer: unavailable(), coreCalls: 1 };
        throw error;
    }
}

/**
 * A list's read as the edge read it: its credential's digest, its project, its page's size and cursor as its query wrote them, its consent,
 * and how many pairs its body asked.
 */
export type EdgeIdentityListQuery = {
    readonly digest: string;
    readonly projectId: string;
    readonly limit: number | null;
    readonly cursor: string | null;
    readonly consent: 'masked' | 'clear';
    readonly pairs: number;
};

/**
 * The pairs beside the page, as a client takes a sealed list's: each pair, the smaller id first, its score, the threshold and beside each
 * side's tag its first form or why it stays a tag, nearest the threshold first; how many the judge is unsure of in all.
 */
const unsureOf = (named: NamedPairs) => ({
    unsure: named.pairs.flatMap((pair) => (pair.held ? [{ identity: pair.a.id, other: pair.b.id, score: pair.score, threshold: pair.threshold, values: [sideForm(pair.a), sideForm(pair.b)] }] : [])),
    unsureOf: named.of,
});

/**
 * The administrator's list of a project's identities at the REST edge: one call, the page as the core holds it; where its levels let a
 * family out, each identity's forms rendered beside its tag in the masker's TLS by the writings the core read for it (calls/identityList.ts),
 * and asked with pairs those the judge is unsure of, the keys forgotten after; the audit line the core wrote carried by every answer past it.
 */
export async function edgeIdentities(work: EdgeWork, request: EdgeIdentityListQuery, signal: AbortSignal): Promise<Worked> {
    let released: string | undefined;
    const done = (answer: EdgeAnswer): Worked => ({ answer: released === undefined ? answer : { ...answer, released }, coreCalls: 1 });
    try {
        const clear = request.consent === 'clear';
        const read = await work.core.listIdentities({
            credentialDigest: request.digest, audience: 'edge-rest', projectId: request.projectId, limit: request.limit, cursor: request.cursor, clear,
            pairs: clear ? request.pairs : 0,
        }, signal);
        if (!read.ok) return done(passedOn(read.refusal, work.declared.identities));
        const held = hostHeld(work, read.value);
        if (held !== null) return done(held);
        const { page, forms, rendering, pairs } = read.value;
        if (rendering === null) return done({ status: 200, body: page });
        released = rendering.released ?? undefined;
        const out = listedFamilies(rendering);
        const spaces = [...new Set(rendering.writings.map((writing) => writing.space))];
        const material = materialOf({ custody: work.question.custody, workspace: request.projectId, spaces, out }, rendering);
        const leaves = leaving(out, rendering.names);
        try {
            const data = page.data.map((identity, at) => ({ ...identity, values: identityForms({ id: identity.identity, type: identity.type, forms: identity.forms }, forms[at]!, material, leaves) }));
            const asked = pairs === null ? null : { state: pairs.state, roots: pairs.roots.map(wrapOf), inputs: pairs.inputs, firsts: new Map(pairs.firsts) };
            const unsure = asked === null ? {} : unsureOf(namedPairs(work.question.custody, request.projectId, asked, page.pairs, material, leaves));
            return done({ status: 200, body: { ...page, data, ...unsure } });
        } finally {
            material.forget();
        }
    } catch (error) {
        if (error instanceof MaskerRefused) return done({ ...problem('internal'), refusal: error.code });
        if (error instanceof CoreUnavailable) return done(unavailable());
        throw error;
    }
}

/**
 * The continuation the masker sealed for an answer, opened and held to its request: its operation and phase, the project and the Spaces
 * it binds, its consent; what it binds of the question and the families it lets out. One that does not hold is the masker's own defect.
 */
function boundQuestion(work: EdgeWork, continuation: string | null, projectId: string, spaces: readonly string[]): QuestionMaterial & { readonly families: readonly ExitFamily[] } {
    const opened = openContinuation(continuation, (kid) => work.question.custody.continuationKey(kid), work.question.clock(), { op: 'search', ph: 'answer' });
    if (!opened.ok) refused(opened.code);
    const { body } = opened;
    if (body.ws !== projectId || body.sp.length !== spaces.length || body.sp.some((space, at) => space !== spaces[at])) refused('capability_scope_mismatch');
    if (body.consent.mode !== 'clear') refused('consent_not_given');
    return { namespace: body.material.namespace, dictionary: body.material.dictionary, results: body.rn, long: body.material.long ?? [], families: body.consent.families };
}

/**
 * A released answer's part as the release sealed it for this edge (custody/requestSealed.ts), its request's `mid`: its frame's released place,
 * its candidates' counts the member's. One that does not open or hold is the masker's own defect.
 */
function releasedPart(work: EdgeWork, sealed: string | undefined, mid: string, member: ReleasedAnswerMember): ReleasedTail {
    const frame = sealed === undefined ? null : openReleased(sealed, (kid) => work.question.custody.continuationKey(kid), mid);
    return releasedTailFor(frame === null ? undefined : decodeFrame(frame)?.find((s) => s.place === 'released')?.released, member);
}

/** A UUIDv4 of 16 random bytes, in lowercase: the form an envelope's `mid` takes (packages/seal/src/gbenv.ts). */
function uuidOf(random: Uint8Array): string {
    const bytes = Uint8Array.from(random);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Buffer.from(bytes).toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A search as the edge read it: its credential's digest, the audience of its route, its project, its consent and its question's payload;
 * and what moves the request's deadline to an answer's, its server's (server.ts), once it wants one.
 */
export type EdgeSearchQuery = {
    readonly digest: string;
    readonly audience: EdgeAudience;
    readonly projectId: string;
    readonly consent: 'masked' | 'clear';
    readonly payload: QuestionPayload;
    readonly lengthen: () => void;
};

/**
 * The search at the edge: a field not served refused, the admission, the masking, the search, two calls; an answer's, its bucket and deadline.
 * Its continuation binds the request as an envelope's would, there being no envelope: `mid` a fresh UUID; the Spaces admitted, the consent,
 * the credential's digest, the subject, the first Space's epoch; no rpk_fp.
 */
export async function edgeSearch(work: EdgeWork, request: EdgeSearchQuery, signal: AbortSignal): Promise<Worked> {
    const { payload } = request;
    const want = payload.want ?? 'rows';
    const unknown = (payload.fields ?? []).flatMap((field, at) => (work.searchFields.has(field) ? [] : [{ path: `/fields/${at}`, code: 'unknown_field' }]));
    if (unknown.length > 0) return { answer: invalidRequest(unknown), coreCalls: 0 };
    // The mark held before the core is called or any model reads a word: its names never leave the masker but sealed in the continuation.
    let marked: readonly string[] | undefined;
    try {
        marked = heldMark(payload.clear, want, request.consent, work.question.releasing === true);
    } catch (error) {
        if (error instanceof MaskerRefused && (MARK_REFUSALS as readonly string[]).includes(error.code)) return { answer: markRefused(error.code as MarkRefusal), coreCalls: 0 };
        throw error;
    }
    if (want !== 'rows') request.lengthen();
    let coreCalls = 0;
    // The audit line the core wrote before a value is opened, once its answer names one: every answer past it carries it, a failure's among them.
    let released: string | undefined;
    const done = (answer: EdgeAnswer): Worked => ({ answer: released === undefined ? answer : { ...answer, released }, coreCalls });
    try {
        coreCalls += 1;
        const admitted = await work.core.admitSearch({ credentialDigest: request.digest, audience: request.audience, projectId: request.projectId, spaceIds: payload.spaces }, signal);
        if (!admitted.ok) return done(passedOn(admitted.refusal, work.declared.search));
        const admission = admitted.value;
        const limited = refusedBy(work.limits.afterAdmission(admission.subject, admission.limits, admission.host));
        if (limited !== null) return done(limited);
        // The answer's bucket before the work it bounds: a request past it costs no masking, no search and no chat model's call.
        const held = want === 'rows' ? null : refusedBy(work.limits.answering(admission.subject, admission.host));
        if (held !== null) return done(held);
        const known = knownOf(admission.knownIdentities);
        // The request's exits decided once, by the policy the admission read: the reply's presentation, and the consent an answer's or its
        // reason's continuation binds; rows seal no continuation, and bind none. Rows in clear whose admission let a family out are rendered.
        const exits = exitsOf(request.consent, admission.policy, TLS_CLEAR, true);
        const bound = want === 'rows' ? null : boundConsent(exits);
        // A mark in a project whose switches release no name's family, refused once the admission read them, before the question is masked.
        if (marked !== undefined && admission.policy.released.length === 0) return done(markRefused('clear_unreleased'));
        const clear = exits.presentation.effective === TLS_CLEAR ? exits.out : null;
        const mid = uuidOf(work.question.random(16));
        const answering = bound === null ? undefined : {
            mid, ws: request.projectId, sp: payload.spaces,
            consent: bound.consent, ...(bound.reason === undefined ? {} : { reason: bound.reason }), sid: request.digest, sub: admission.subject, epoch: admission.currentEpoch,
            ...(marked === undefined ? {} : { cl: marked, cf: markFamilies(bound.consent, admission.policy.released), ei: Math.floor(work.question.clock() / 1000) }),
        };
        const masked = await maskQuestionWithoutEnvelope({
            workspace: request.projectId, question: payload.question, roots: admission.roots.map(wrapOf),
            knownIdentities: known, vetoes: admission.vetoes, registryGeneration: admission.registryGeneration, profile: admission.profile, vocabulary: vocabularyOfCall(admission.vocabulary),
        }, work.question, signal, answering);
        coreCalls += 1;
        const found = await work.core.search({
            ticket: admission.ticket,
            body: {
                projectId: request.projectId, spaceIds: payload.spaces, question: masked.masked, nameKeys: masked.nameKeys, limit: payload.limit ?? null, fields: payload.fields ?? null, want,
                writers: payload.writers ?? null, source: payload.source ?? null, continuation: masked.continuation,
                carry: want === 'rows' ? null : { roots: admission.roots, knownIdentities: known, vetoes: admission.vetoes },
                clear, marks: marked?.length ?? 0,
            },
        }, signal);
        if (!found.ok) return done(found.refusal.code === 'channel_refused' ? unavailable('search_unauthorized') : passedOn(found.refusal, work.declared.search));
        // The answer the request asked for and no other: none for rows, one of its want for an answer or its reason; else the channel failed.
        const { answer } = found.value;
        if (want === 'rows' ? answer !== undefined : answer?.want !== want) return done(unavailable('answer_mismatch'));
        // In clear, rendered by the policy the admission read narrowed by the levels the core read again, which come back whatever it found:
        // the mode they give, the rows, and an answer by the continuation the masker sealed for it, which binds its consent, its question's
        // values and its results' namespace.
        const { rendering } = found.value;
        const reply = (data: typeof found.value.data, presentation: typeof exits.presentation,
            member: (SearchAnswerMember & { readonly values?: readonly TagValue[] }) | ReleasedAnswerMember | undefined = answer) =>
            done({ status: 200, body: { data, partial: found.value.partial, presentation, ...(member === undefined ? {} : { answer: member }) } });
        if (clear === null || rendering === undefined) return reply(found.value.data, exits.presentation);
        released = rendering.released ?? undefined;
        const rendered = exitsOf('clear', narrowedPolicy(admission.policy, rendering.policy), TLS_CLEAR, true);
        if (rendered.presentation.effective !== TLS_CLEAR) return reply(found.value.data, rendered.presentation);
        const scope = { custody: work.question.custody, workspace: request.projectId, spaces: payload.spaces, out: new Set(rendered.out) };
        const data = renderRows(scope, found.value.data, rendering);
        if (answer === undefined) return reply(data, rendered.presentation);
        const question = boundQuestion(work, masked.continuation, request.projectId, payload.spaces);
        const out = { ...scope, out: new Set(rendered.out.filter((family) => question.families.includes(family))) };
        // A released answer opened from what the release sealed for this edge, as its model wrote it, its tags beside their values.
        const opened = 'released' in answer ? releasedMember(answer, releasedPart(work, found.value.released, mid, answer)) as SearchAnswerMember : answer;
        const values = shownAtTheEdge(renderAnswer(out, opened, rendering, question));
        // Beside it, what the direct answer's release found of its question where it came to none of the whole, as its model wrote it, its
        // tags beside their values; the core's member names that place alone. The edge's request names no reply key, its id the masker's own.
        const { part, ...answered } = opened as SearchAnswerMember;
        const kept = part === undefined ? null : openedPart(work.question.releases?.part(mid, undefined, work.question.clock()) ?? null, work.question.custody, mid);
        const beside = kept === null || kept.text === '' ? {} : { releasedPart: { ...kept, values: shownAtTheEdge(renderAnswer(out, { text: kept.text }, rendering, question)) } };
        return reply(data, rendered.presentation, { ...answered, values, ...beside });
    } catch (error) {
        if (error instanceof MaskerRefused) return done(maskingFailed(error, 'search'));
        if (error instanceof CoreUnavailable || error instanceof MalformedCall) return done(unavailable());
        throw error;
    }
}
