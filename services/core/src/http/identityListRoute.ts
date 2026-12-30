// The administrator's list of a project's identities, listIdentities, a handler the composition serves on the public listener
// (application.ts), in the order of every administration's route (administrationRoute.ts): the bearer and the request's proof before any
// statement, the body held to its schema and its reply key to its grammar, the caller read, then the page (repositories/identityList.ts).
// Its answer is content, encrypted for the body's reply key (gbcrep/1). Asked in clear, the masker renders each identity's forms beside its
// tag and seals them for the reply key it reads off the body the request's proof signs (gbreply/1): the core relays what it cannot open,
// and never reads a name in clear. The edge's, internalEdgeListIdentities, on the internal listener: the masker's peer alone, the edge
// credential and its subject's facts read first, the same page, and asked in clear the material the masker renders in its own TLS. An
// identity is named in the page, never in an outcome.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import {
    EXIT_FAMILIES, IDENTITY_CURSOR, LIST_BODY_MOST_BYTES, LIST_MATERIAL_MOST_BYTES, PAGE_UNSAID, SEALED_CLEAR, TLS_CLEAR, exitsOf, isEdgeIdentityListRequest, type EdgeIdentityListAnswer, type EdgeIdentityPage,
    type EdgeListedIdentity, type Presentation,
} from '../../../../packages/masker-wire/src/index.ts';
import { encryptReply, readReplyKey } from '../../../../packages/seal/src/index.ts';
import { IdentityListBodyRead } from '../../../../packages/surface/src/index.ts';
import { presentedDigest } from '../bearer/bearerSecret.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalAnswer } from '../masker/refusals.ts';
import { AdministrationReadFailure, factsRefusal, readAdministrationCaller } from '../repositories/administration.ts';
import { CredentialWithdrawn, materialFor, type ClearRead } from '../repositories/clearMaterial.ts';
import { IdentityListFailure, readEdgeListCaller, readIdentityList, type IdentityListRead } from '../repositories/identityList.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { internal, maskerDeadline, maskerUnavailable, refusedProof, statementFailure, thrown, withdrawn } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { callerOf, noCredential, notTheMasker } from './edgeRoutes.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { REQUEST_PROOF_HEADER } from './requestProof.ts';
import { AFTER_THE_RENDERING_MS } from './searchRoute.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The masker's call the list makes, asked in clear. */
export type ListMasker = Pick<MaskerChannel, 'identityList'>;

/** Twice the structure of a list's body, { replyKey: { kty, crv, x, y }, consent: { mode }, pairs }. */
export const LIST_BODY_STRUCTURE = twice({ depth: 2, values: 9, keys: 8 });

/** Twice the structure of the edge's call, { credentialDigest, audience, projectId, limit, cursor, clear, pairs }. */
export const EDGE_LIST_STRUCTURE = twice({ depth: 1, values: 8, keys: 7 });

/** The most bytes of the edge's call: a digest, an audience, a project, a page's size, and a cursor at its bound, each character escaped in six. */
export const EDGE_LIST_BODY_LIMIT_BYTES = 4096;

/** The levels a list asked masked reads none of: its presentation says masked whatever they are. */
const NO_LEVELS = { forbidden: [], key: null, app: null, host: null };

/** A cursor no list wrote (IDENTITY_CURSOR), 400 invalid_request before any statement: its issue invalid_cursor, as every list's. */
const notACursor = () => invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);

/**
 * A page as IdentityList says it: each identity with its tag and how many forms its rendering holds, the next page's cursor, how many
 * records of pairs its rendering holds, the presentation.
 */
function listedPage(read: IdentityListRead, rendered: boolean, pairs: number, presentation: Presentation): EdgeIdentityPage {
    const data = read.page.map((row): EdgeListedIdentity => ({
        identity: row.identity, type: row.type as EdgeListedIdentity['type'], tag: `[${row.type}_${row.identity}]`, root: row.root, members: row.members,
        documents: row.documents, passages: row.passages, writings: row.writings, forms: rendered ? row.namespaces.length : 0,
    }));
    return { generation: read.generation, data, nextCursor: read.more ? read.page.at(-1)!.identity : null, pairs, presentation };
}

function failed(error: unknown, now: () => number): RouteAnswer {
    if (error instanceof IdentityListFailure || error instanceof AdministrationReadFailure) return statementFailure(error.name, error.code);
    if (error instanceof CredentialWithdrawn) return withdrawn(error);
    if (error instanceof MaskerUnavailable) return maskerUnavailable('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalAnswer(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        if (answer.kind === 'unavailable') return maskerUnavailable(error.refusal);
        // The proof's window, past by the time the masker read it: as the boundary answers it, with the Date its client signs again by.
        if (error.refusal === 'client_proof_stale') return refusedProof(error.refusal, now());
        return internal({ maskerRefusal: error.refusal });
    }
    return thrown(error);
}

/** The list's rendering, sealed by the masker for the reply key the body names, on the request's time less what the reply needs after it. */
async function renderedOf(masker: ListMasker, request: RouteRequest, projectId: string, thumbprint: string, plaintext: string, read: IdentityListRead, pairs: number) {
    const material = read.material!;
    const budgetMs = Math.floor(request.timeLeft() - AFTER_THE_RENDERING_MS);
    if (budgetMs < 1) throw new MaskerRefused('deadline_passed');
    const forms = read.page.map((row) => row.namespaces);
    const { writings, wraps, names } = materialFor(material, new Set([...forms.flat(), ...(read.pairs?.firsts.map(([, ns]) => ns) ?? [])]));
    return masker.identityList({
        workspace: projectId, proof: String(request.headers[REQUEST_PROOF_HEADER]), body: Buffer.from(request.bytes ?? new Uint8Array()).toString('base64url'),
        clientKey: thumbprint, result: plaintext, forms, rendering: { policy: material.policy, rows: [], writings, wraps, names, released: material.released },
        pairs: pairs === 0 || read.pairs === null ? null : { count: pairs, ...read.pairs },
    }, request.signal, request.traceId, budgetMs);
}

/** The list's route, by operationId. */
export function createIdentityListRoute(options: AdministrationRouteOptions & { readonly masker: ListMasker }): Readonly<Record<'listIdentities', Handler>> {
    const listIdentities: Handler = {
        bodyLimitBytes: LIST_BODY_MOST_BYTES,
        bodyStructure: LIST_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const body = IdentityListBodyRead.safeParse(request.body ?? {});
            if (!body.success) return invalidRequest(schemaIssues(body.error.issues, request.body ?? {}), 'invalid_body');
            const replyKey = readReplyKey(body.data.replyKey, proven.thumbprint);
            if (replyKey === null) return refused('reply_key_invalid');
            const projectId = request.params.projectId as string;
            const limit = request.query.limit === undefined ? PAGE_UNSAID : Number(request.query.limit);
            if (request.query.cursor !== undefined && !IDENTITY_CURSOR.test(request.query.cursor)) return notACursor();
            try {
                const caller = await readAdministrationCaller(proven.db, proven.proof, projectId);
                const refusal = callerRefused(caller, 'any');
                if (refusal !== null || caller.session === null) return refusal ?? internal({});
                const clear = body.data.consent?.mode === 'clear';
                const read = await readIdentityList(proven.db, projectId, caller.session.subject, {
                    limit, after: request.query.cursor ?? '', pairs: body.data.pairs ?? 0, materialBytes: LIST_MATERIAL_MOST_BYTES,
                    clear: clear ? { subject: caller.session.subject, recipient: { kind: 'session', session: caller.session.sessionId }, want: 'identities', clear: [...EXIT_FAMILIES], at: proven.at } : null,
                });
                const presentation = exitsOf(clear ? 'clear' : 'masked', read.material?.policy ?? NO_LEVELS, SEALED_CLEAR, true).presentation;
                const rendering = presentation.effective === SEALED_CLEAR;
                // The pairs' records the rendering holds: those asked, where it renders and the last generation keeps a state.
                const pairs = rendering && read.pairs !== null ? body.data.pairs ?? 0 : 0;
                const plaintext = JSON.stringify(listedPage(read, rendering, pairs, presentation));
                const reply = encryptReply({ replyKey, operationId: 'listIdentities', proof: String(request.headers[REQUEST_PROOF_HEADER]), plaintext });
                if (!rendering) return { status: 200, body: { reply }, outcome: { rows: read.page.length } };
                const rendered = await renderedOf(options.masker, request, projectId, proven.thumbprint, plaintext, read, pairs);
                return { status: 200, body: { reply, rendered }, outcome: { rows: read.page.length, maskerCalls: 1, released: read.material!.released } };
            } catch (error) {
                return failed(error, options.now ?? Date.now);
            }
        },
    };
    return Object.freeze({ listIdentities });
}

/**
 * The edge's list, by operationId: the caller's statement, then the page's, which asked in clear reads the writings, their wraps, the
 * levels again and the audit line, each family asked, so that the levels alone narrow, and asked with pairs what they are read off; the
 * page masked, each identity's namespaces and, where the levels let a family out, the material, which the masker renders in its TLS.
 */
export function createEdgeIdentityListRoute(options: { readonly database: Pick<DatabaseHandle, 'forRequest'>; readonly now?: () => number }): Readonly<Record<'internalEdgeListIdentities', Handler>> {
    const { database } = options;
    const now = options.now ?? Date.now;
    const internalEdgeListIdentities: Handler = Object.freeze({
        bodyLimitBytes: EDGE_LIST_BODY_LIMIT_BYTES,
        bodyStructure: EDGE_LIST_STRUCTURE,
        refuseUnread: (_headers, peer) => notTheMasker(peer),
        async handle({ body, peer, signal, timeLeft }): Promise<RouteAnswer> {
            const stranger = notTheMasker(peer);
            if (stranger !== null) return stranger;
            if (!isEdgeIdentityListRequest(body)) return invalidRequest([{ path: '', code: 'invalid_body' }], 'invalid_body');
            const tokenHash = presentedDigest(body.credentialDigest);
            if (tokenHash === null) return invalidRequest([{ path: '/credentialDigest', code: 'invalid_body' }], 'invalid_body');
            const at = now();
            const db = database.forRequest(signal, timeLeft);
            try {
                const caller = await readEdgeListCaller(db, body.projectId, { tokenHash, at, audience: body.audience });
                if (caller.credential === null) return noCredential(caller.bound);
                const refusal = factsRefusal(caller);
                if (refusal !== null) return refused(refusal);
                const { sessionId, subject } = caller.credential;
                const clear: ClearRead | null = body.clear
                    ? { subject, recipient: { kind: 'edge', credential: sessionId, audience: body.audience, hostClient: null }, want: 'identities', clear: [...EXIT_FAMILIES], at } : null;
                const read = await readIdentityList(db, body.projectId, subject, {
                    limit: body.limit ?? PAGE_UNSAID, after: body.cursor ?? '', pairs: body.pairs, clear, materialBytes: LIST_MATERIAL_MOST_BYTES,
                });
                const { presentation } = exitsOf(body.clear ? 'clear' : 'masked', read.material?.policy ?? NO_LEVELS, TLS_CLEAR, true);
                const material = presentation.effective === TLS_CLEAR ? read.material : null;
                // The pairs the rendering holds: those asked, where it renders and the last generation keeps a state, as the sealed route's.
                const pairs = material !== null && read.pairs !== null ? read.pairs : null;
                const forms = read.page.map((row) => (material === null ? [] : row.namespaces));
                const named = new Set([...forms.flat(), ...(pairs?.firsts.map(([, namespace]) => namespace) ?? [])]);
                const answer: EdgeIdentityListAnswer = {
                    page: listedPage(read, material !== null, pairs === null ? 0 : body.pairs, presentation), forms,
                    rendering: material === null ? null : { policy: material.policy, rows: [], ...materialFor(material, named), released: material.released },
                    pairs, ...callerOf(subject, null, null),
                };
                return { status: 200, body: answer, outcome: { rows: read.page.length, ...(material === null || material.released === null ? {} : { released: material.released }) } };
            } catch (error) {
                return failed(error, now);
            }
        },
    });
    return Object.freeze({ internalEdgeListIdentities });
}
