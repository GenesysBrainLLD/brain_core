// The edge's search at the core: the masker's two calls for a client that does not seal, on the internal listener's mTLS, the
// masker's service identity alone, any other peer refused before the body. internalEdgeAdmitSearch: the edge credential by its bearer's
// SHA-256, its project, its subject's candidates, what the question's masking carries and the policy, in ONE statement (readEdgeSearchFacts);
// the read gate decided once on the Spaces named, in memory (readGate.ts); the view's summary (search/readerView.ts) and a ticket
// (admissionTicket.ts) naming the read admitted and the registry's generation it read. internalEdgeSearch: that ticket verified before the
// body; the masked question's vector, the search's one statement (passageSearch.ts) under the ticket's read at its generation, at most the
// limit, the rows' source with them for an answer or its reason, then the sealed search's answer on those rows (answer/serve.ts), each of
// its completions the masker's. In clear, what the masker renders by, in that one statement for rows and in one after the model for an
// answer, which hands on what the reader still reads alone, its rows among it (storeReads.ts, readAnswerMaterial); never a value opened
// here. Nothing here opens or logs content. edgeSearchRoutes.test.ts, tools/edge/edgeRender.test.ts.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import {
    ADMISSION_TICKET_HEADER, ANSWER_REQUEST_MS, SERVICE_IDENTITY, isEdgeSearchAdmitRequest, isEdgeSearchRequest, type EdgeSearchAdmitAnswer, type EdgeSearchAnswer,
} from '../../../../packages/masker-wire/src/index.ts';
import { serveAnswer, type AnswerDeps, type ComputationTool, type ServedAnswer } from '../answer/serve.ts';
import { presentedDigest } from '../bearer/bearerSecret.ts';
import { isVector, type QuestionVector } from '../embedding/queryEmbedder.ts';
import type { RequestLines } from '../log/coreLogger.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import { answerRenderingOf, renderingOf, stillRead } from './clearRendering.ts';
import { ANSWER_K, searchPassages, searchPassagesAnswering, searchPassagesInClear } from '../repositories/passageSearch.ts';
import { dayAt } from '../repositories/storeReads.ts';
import { filtersOf } from '../repositories/readRule.ts';
import { KNOWN_IDENTITIES_BOUND } from '../repositories/sealedIngestFacts.ts';
import { SpaceReadFactsFailure, readEdgeSearchFacts } from '../repositories/spaceReadFacts.ts';
import { PassageSearchFailure, VocabularySummaryFailure } from '../repositories/statementFailures.ts';
import { readerViewOf, type ViewVocabularyCache, type ViewVocabularyHanded } from '../search/readerView.ts';
import { rowOf } from '../search/rows.ts';
import { mintTicket, searchTicketHolds, verifySearchTicket, type SearchTicket, type TicketKey } from './admissionTicket.ts';
import { channelRefused, internal, noVector, statementFailure, thrown, withdrawn } from './answers.ts';
import { CredentialWithdrawn } from '../repositories/clearMaterial.ts';
import { twice } from './bodyStructure.ts';
import { callerOf, noCredential, notTheMasker } from './edgeRoutes.ts';
import { invalidRequest } from './problem.ts';
import { decideSpaces } from './readGate.ts';
import { answerFailure, countsOf } from './searchRoute.ts';
import { TICKET_LIFETIME_SECONDS, type Handler, type RouteAnswer } from './server.ts';

/** The most bytes of the admission's body: a digest, an audience, a project and 50 Spaces' ids at their bound. */
export const EDGE_SEARCH_ADMISSION_BODY_LIMIT_BYTES = 16 * 1024;
/**
 * The most bytes of the search's body: a question of MAX_CONTENT_UNITS masked, each unit a tag at the most, and the Spaces' list; for an
 * answer, its continuation, which seals that question's values and forms, and what its maskings carry. Provisional, to the final benchmark.
 */
export const EDGE_SEARCH_BODY_LIMIT_BYTES = 4 * 1024 * 1024;
/** The roots an answer's carry holds at the most: the workspace's in service, one a kid of K_wrap's ring, with room. Provisional. */
export const CARRIED_ROOTS_MOST = 16;
/**
 * The search's largest valid body, as the structure counts it (bodyStructure.ts): 50 Spaces, SEARCH_MOST_FIELDS fields, WRITERS_MOST writers and a source,
 * NAME_KEYS_MOST names' keys, and an answer's carry at its bounds, CARRIED_ROOTS_MOST wraps of five members, KNOWN_IDENTITIES_BOUND known
 * names of two and VETOES_CARRIED_MOST vetoes; its budget is twice it. Counted off that body by edgeSearchRoutes.test.ts.
 */
export const EDGE_SEARCH_LARGEST_STRUCTURE = Object.freeze({ depth: 5, values: 13_003, keys: 4_192 });

/** The masked question's Tier 1 and 2 tags, each once, in the order they first stand: the anchors question.mask hands back of a sealed one. */
export function anchorsOf(masked: string): string[] {
    return [...new Set(parseTags(masked).filter((tag) => tag.kind === 'tier12').map((tag) => masked.slice(tag.start, tag.end)))];
}

export type EdgeSearchRoutesOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The core's key of the admission's tickets (admissionTicket.ts, ticketKeyOf). */
    readonly ticketKey: TicketKey;
    /** The masked question's vector in the embedding space the passages are stored in, `embeddingModel`; or why none came back. */
    readonly embed: (masked: string, project: { readonly id: string; readonly incarnation: string }, signal: AbortSignal, lines: RequestLines | undefined) => Promise<QuestionVector>;
    readonly embeddingModel: string;
    /** The subject's view's summary and known identities question.mask is handed, kept for the view, read once the gate admitted the read. */
    readonly vocabulary: Pick<ViewVocabularyCache, 'of'>;
    /** Epoch milliseconds: the instant the credential must hold at, and the ticket's start. `Date.now` unless given. */
    readonly now?: () => number;
    /** The core's channel to the masker: an answer's completions and computations, and a release's admission and its sending. */
    readonly masker: Pick<MaskerChannel, 'completion' | 'compute' | 'releaseAdmit' | 'release'>;
    /** What an answer and its reason call beside the masker, as the sealed search's (searchRoute.ts): the computation, the core's own unless a suite gives its own. */
    readonly answers?: { readonly computation?: ComputationTool };
};

/** What the ticket's header and the peer alone decide, each a refusal before the body; or the ticket. */
type Ticketed = { readonly ok: true; readonly ticket: SearchTicket } | { readonly ok: false; readonly answer: RouteAnswer };

/** The edge's search's two internal operations, by operationId. */
export function createEdgeSearchRoutes(options: EdgeSearchRoutesOptions): { readonly internalEdgeAdmitSearch: Handler; readonly internalEdgeSearch: Handler } {
    const { database, ticketKey } = options;
    const now = options.now ?? Date.now;

    const internalEdgeAdmitSearch: Handler = Object.freeze({
        bodyLimitBytes: EDGE_SEARCH_ADMISSION_BODY_LIMIT_BYTES,
        bodyStructure: twice({ depth: 2, values: 54, keys: 4 }),
        refuseUnread: (_headers, peer) => notTheMasker(peer),
        async handle({ body, peer, signal, timeLeft }): Promise<RouteAnswer> {
            const stranger = notTheMasker(peer);
            if (stranger !== null) return stranger;
            if (!isEdgeSearchAdmitRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const tokenHash = presentedDigest(body.credentialDigest);
            if (tokenHash === null) return invalidRequest([{ path: '/credentialDigest', code: 'invalid_body' }], 'invalid_body');
            const { projectId, spaceIds } = body;
            const at = now();
            const db = database.forRequest(signal, timeLeft);
            let read;
            try {
                read = await readEdgeSearchFacts(db, { projectId }, { tokenHash, at, audience: body.audience });
            } catch (error) {
                return error instanceof SpaceReadFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.credential === null) return noCredential(read.bound);
            const { credential } = read;
            const caller = { kind: 'subject', subject: credential.subject } as const;
            const of = { facts: read.facts, candidates: read.carry.view, caller };
            const decided = decideSpaces(of, spaceIds);
            if (!decided.admitted) return decided.answer;
            // The subject's view, whatever the Spaces the request names: the same view's for every scope it may ask.
            const view = readerViewOf({ ...of, reader: caller });
            let handed: ViewVocabularyHanded;
            try {
                handed = await options.vocabulary.of(db, view);
            } catch (error) {
                return error instanceof VocabularySummaryFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            const exp = Math.floor(at / 1000) + TICKET_LIFETIME_SECONDS;
            const answer: EdgeSearchAdmitAnswer = {
                ...callerOf(credential.subject, credential.clientId, read.hostApp),
                ticket: mintTicket(ticketKey, {
                    v: 1, sub: credential.subject, cred: credential.sessionId, aud: credential.audience, ws: projectId, inc: decided.incarnation,
                    sps: decided.scope.clusterIds, op: 'search', exp, rg: read.carry.registryGeneration, pf: read.carry.maskingProfile, cl: credential.clientId,
                }),
                ticketExpiresAt: exp,
                currentEpoch: decided.currentEpoch,
                roots: read.carry.roots,
                knownIdentities: handed.known,
                vetoes: read.carry.vetoes,
                registryGeneration: read.carry.registryGeneration,
                profile: read.carry.maskingProfile,
                vocabulary: handed.summary,
                // The policy the masker answers a clear request's families by: the project's switches, and at the hosted MCP its host's app's level
                // and approval; no key's level at the edge, and no host at the REST edge.
                policy: { forbidden: read.forbidden, released: read.released, key: null, app: read.hostClear?.app ?? null, host: read.hostClear?.host ?? null },
            };
            return { status: 200, body: answer, outcome: { spaces: decided.scope.clusterIds.length } };
        },
    });

    /** The peer, then the ticket: present, the core's MAC, a search's, live. */
    const ticketed = (headers: Readonly<Record<string, string | string[] | undefined>>, peer: string | null): Ticketed => {
        if (peer !== SERVICE_IDENTITY.masker) return { ok: false, answer: channelRefused('no_service_identity') };
        const text = headers[ADMISSION_TICKET_HEADER];
        if (typeof text !== 'string' || text === '') return { ok: false, answer: channelRefused('no_ticket') };
        const verified = verifySearchTicket(ticketKey, text, now());
        return verified.ok ? { ok: true, ticket: verified.ticket } : { ok: false, answer: channelRefused(verified.reason) };
    };

    const answering: AnswerDeps = { ...options.answers, masker: options.masker, embed: options.embed, embeddingModel: options.embeddingModel };

    const internalEdgeSearch: Handler = Object.freeze({
        bodyLimitBytes: EDGE_SEARCH_BODY_LIMIT_BYTES,
        bodyStructure: twice(EDGE_SEARCH_LARGEST_STRUCTURE),
        // An answer or its reason, once its body said so: the rows' 20 s are no agent's.
        extendedDeadlineMs: ANSWER_REQUEST_MS,
        refuseUnread(headers, peer): RouteAnswer | null {
            const read = ticketed(headers, peer);
            return read.ok ? null : read.answer;
        },
        async handle({ headers, body, peer, signal, timeLeft, extendDeadline, traceId, lines }): Promise<RouteAnswer> {
            const read = ticketed(headers, peer);
            if (!read.ok) return read.answer;
            if (!isEdgeSearchRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const { ticket } = read;
            if (!searchTicketHolds(ticket, body)) return channelRefused('ticket_scope');
            const { fields, want, carry } = body;
            if (carry !== null && (carry.roots.length > CARRIED_ROOTS_MOST || carry.knownIdentities.length > KNOWN_IDENTITIES_BOUND)) return invalidRequest([{ path: '/carry', code: 'invalid_body' }], 'invalid_body');
            // An answer or its reason, before any of its work: the deadline its agent works within.
            if (want !== 'rows' && extendDeadline?.() !== true) return internal({ failure: 'deadline_exceeded' });
            const project = { id: ticket.ws, incarnation: ticket.inc };
            let vector: QuestionVector;
            try {
                vector = await options.embed(body.question, project, signal, lines);
            } catch (error) {
                return thrown(error);
            }
            if (!isVector(vector)) return noVector(vector);
            const db = database.forRequest(signal, timeLeft);
            const searched = { reader: { kind: 'subject', subject: ticket.sub } as const, scope: { projectId: ticket.ws, clusterIds: ticket.sps }, filters: filtersOf(body) };
            const search = { ...searched, ...(body.clear === null ? {} : { leaves: body.clear }), question: body.question, vector, embeddingModel: options.embeddingModel, generation: ticket.rg, nameKeys: body.nameKeys, day: dayAt(now()) };
            const limit = Math.min(body.limit ?? ANSWER_K, ANSWER_K);
            // Who the clear is released to: the edge credential the ticket names, its audience and an MCP host's client.
            const recipient = { kind: 'edge', credential: ticket.cred, audience: ticket.aud, hostClient: ticket.cl } as const;
            if (want === 'rows' && body.clear !== null) {
                let inClear;
                try {
                    inClear = await searchPassagesInClear(db, search, { subject: ticket.sub, recipient, want, clear: body.clear, at: now(), limit });
                } catch (error) {
                    if (error instanceof CredentialWithdrawn) return withdrawn(error);
                    return error instanceof PassageSearchFailure ? statementFailure(error.name, error.code) : thrown(error);
                }
                const rows = inClear.rows.slice(0, limit);
                const answer: EdgeSearchAnswer = { data: rows.map((row) => rowOf(row, fields)), partial: false, rendering: renderingOf(rows, inClear.material) };
                return { status: 200, body: answer, outcome: { rows: answer.data.length, spaces: ticket.sps.length } };
            }
            const answers = want !== 'rows' && body.continuation !== null && carry !== null;
            let found;
            try {
                found = answers ? await searchPassagesAnswering(db, search) : { rows: await searchPassages(db, search), source: null, classes: new Map<string, string>() };
            } catch (error) {
                return error instanceof PassageSearchFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            const rows = found.rows.slice(0, limit);
            let answered: ServedAnswer | null = null;
            if (want !== 'rows' && body.continuation !== null && carry !== null && found.source !== null) {
                try {
                    answered = await serveAnswer(answering, {
                        want, db, read: searched, question: { masked: body.question, anchors: anchorsOf(body.question), continuation: body.continuation }, found: rows, classes: found.classes,
                        day: search.day, source: found.source, project,
                        roots: carry.roots.map((w) => ({ ...w, purpose: w.purpose as 1 })), knownIdentities: carry.knownIdentities, vetoes: carry.vetoes,
                        registryGeneration: ticket.rg, profile: ticket.pf, marks: body.marks,
                        signal, timeLeft, now, ...(traceId === undefined ? {} : { traceId }), ...(lines === undefined ? {} : { lines }),
                        ...(body.clear === null ? {} : { clear: { subject: ticket.sub, recipient, want, clear: body.clear, at: now() } }),
                        // A release is sealed for the masker's edge, which renders it: the core reads none of it.
                        completes: () => ({ edge: true }),
                    });
                } catch (error) {
                    return answerFailure(error, now);
                }
            }
            const inClear = answered?.rendering;
            const released = answered?.released !== undefined && 'sealed' in answered.released ? answered.released.sealed : undefined;
            const restsOn = answered === null ? [] : 'released' in answered.member ? answered.member.released.restsOn : answered.member.restsOn;
            const answer: EdgeSearchAnswer = {
                data: (inClear === undefined ? rows : stillRead(rows, inClear)).map((row) => rowOf(row, fields)), partial: false, ...(answered === null ? {} : { answer: answered.member }),
                ...(inClear === undefined ? {} : { rendering: answerRenderingOf(rows, restsOn, inClear, ticket.sps[0]!) }),
                ...(released === undefined ? {} : { released }),
            };
            return {
                status: 200, body: answer,
                outcome: {
                    rows: answer.data.length, spaces: ticket.sps.length,
                    ...(answered === null ? {} : countsOf(answered, 0)),
                },
            };
        },
    });

    return Object.freeze({ internalEdgeAdmitSearch, internalEdgeSearch });
}
