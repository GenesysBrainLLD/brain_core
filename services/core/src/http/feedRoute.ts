// POST /v1/projects/{projectId}/changes, readChanges: what changed in the reader's Spaces since its cursor, the
// current state of what changed and not every change. THE ORDER: from the headers alone, a session's or a key's bearer and the proof's presence;
// then the proof in memory and the feed's own limit, before any statement, so that a poll never spends the search's; the body held to its schema
// and its cursor opened, 400 with no statement; a poll at the head before its pause, the very poll that sealed its cursor -- its credential, its
// project, its Spaces and its filters --, answered from that cursor alone. Then two statements: the credential, its project, the Spaces it reads
// and the identity classes' generation (repositories/spaceReadFacts.ts), a key's app's rate taken past it and the gate deciding in memory; the
// window of changes (repositories/documentChanges.ts). No call to the masker or a model.

import { KEY_OPERATION_OF, delegatedNamespace, keyCallerOf, publishedSpacesOf, ownSpacesOf, readerNamespace, type MemoryReader, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { PAGE_CURSOR_MOST, SEARCH_MOST_SPACES, WRITERS_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { ChangesAsked, FEED_TYPES_MOST } from '../../../../packages/surface/src/index.ts';
import type { ChangeOwners } from '../repositories/changeOwners.ts';
import { TOMBSTONES_KEPT_MS, pageOf, readChanges, type ChangeRow } from '../repositories/documentChanges.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { SpaceReadFactsFailure, readFeedFactsUnderApiKey, readFeedFactsUnderSession, type FeedFacts } from '../repositories/spaceReadFacts.ts';
import { creatorClassOf } from '../search/written.ts';
import type { SessionReader } from '../session/sessions.ts';
import type { TicketKey } from './admissionTicket.ts';
import { pastAppRate, refusedSessionOrKey, statementFailure, thrown, unauthorized } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { answered, conversationCaller, conversationProofs } from './conversationRoutes.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { digestOf, openCursor, sealCursor, spaceTagOf, type FeedCursor } from './feedCursor.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { decideSpaces } from './readGate.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** When a follower at the head polls again: 2 s, provisional until a server measures the empty polls' load and the delivery's delay. */
export const FEED_HEAD_PAUSE_MS = 2_000;

/** How long a cursor is read on since its reader last missed nothing: the tombstones' keep less a day, past any transaction's life and clocks apart. */
export const CURSOR_KEPT_MS = TOMBSTONES_KEPT_MS - 86_400_000;

/** The most bytes a poll's body holds: twice the largest, its 71 bytes of keys, 50 Spaces' ids, 20 types' and 20 writers', each quoted with its comma, and a cursor. */
export const FEED_BODY_LIMIT_BYTES = 2 * (71 + SEARCH_MOST_SPACES * 33 + FEED_TYPES_MOST * 31 + WRITERS_MOST * 31 + PAGE_CURSOR_MOST);

/** The most structure its body may hold, twice the largest one: one level of five keys, three lists of 90 values and two values. */
export const FEED_BODY_STRUCTURE = twice({ depth: 2, values: 96, keys: 5 });

export type FeedRouteOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    readonly verifyRequestProof: RequestProofVerifier;
    /** The ticket's keys a cursor opens under: the core's, then the one before its last routine rotation, where it is kept. */
    readonly ticketKeys: readonly TicketKey[];
    /** The owners the change rows name, under the core's owner key (repositories/changeOwners.ts). */
    readonly changeOwners: ChangeOwners;
    readonly now?: () => number;
    readonly limiter?: CredentialLimiter;
};

/** A Space's regimes a reader may read it in: its own rows alone, others' published alone, or both. */
const REGIMES = ['o', 'p', 'op'] as const;
type Regime = typeof REGIMES[number];

/** The regime `reader` reads `spaceId` in. */
function regimeOf(reader: MemoryReader, spaceId: string): Regime {
    const own = ownSpacesOf(reader, [spaceId]).length > 0;
    const published = publishedSpacesOf(reader, [spaceId]).length > 0;
    return own && published ? 'op' : own ? 'o' : 'p';
}

/** What a cursor tells of the view it was sealed for against the view read now: read on, read on narrower, or from the start. */
function compared(cursor: FeedCursor, digest: Buffer, regimes: ReadonlyMap<string, Regime>): 'same' | 'narrowed' | 'truncated' {
    if (!cursor.digest.equals(digest)) return 'truncated';
    const held = new Set(cursor.spaces.map((tag) => tag.toString('hex')));
    const known = new Set<string>();
    let narrowed = false;
    for (const [spaceId, regime] of regimes) {
        for (const other of REGIMES) known.add(spaceTagOf(spaceId, other).toString('hex'));
        if (held.has(spaceTagOf(spaceId, regime).toString('hex'))) continue;
        // A Space the cursor read wider -- both regimes, where it is read in one now -- is read on narrower; one new to it, or read wider, from the start.
        if (regime !== 'op' && held.has(spaceTagOf(spaceId, 'op').toString('hex'))) narrowed = true;
        else return 'truncated';
    }
    return narrowed || [...held].some((tag) => !known.has(tag)) ? 'narrowed' : 'same';
}

/** A change as a follower is told it: ids, counts, closed words, its writer's class and its day, the instant on the reader's own rows. */
function itemOf(row: ChangeRow) {
    return {
        documentId: row.documentId, spaceId: row.spaceId, version: row.version, stage: row.stage, change: row.change, changes: row.changes,
        writer: creatorClassOf({ ownerKind: row.ownerKind, ownerId: row.ownerId, speaker: row.speaker, host: row.host }), source: row.source,
        written: row.mine ? row.versionAt : row.versionAt.slice(0, 10), typeIds: row.typeIds, replaces: row.replaces,
    };
}

/** A list of the body's that names an item twice, refused before any statement as a list of its own Spaces is. */
const repeated = (list: readonly string[] | undefined): boolean => list !== undefined && new Set(list).size !== list.length;

/** What the route refuses from its headers alone, before its body: a bearer of no session's or key's shape, a request with no proof. */
const refusedUnread = (headers: RouteRequest['headers']): RouteAnswer | null => refusedSessionOrKey(headers) ?? refusedNoRequestProof(headers);

/** The feed, readChanges. */
export function createFeedRoute(options: FeedRouteOptions): Handler {
    const { database, reader } = options;
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: FEED_BODY_LIMIT_BYTES,
        bodyStructure: FEED_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const { headers, body, params, signal } = request;
            const early = refusedUnread(headers);
            if (early !== null) return early;
            const caller = conversationCaller(options, request, 'feed');
            if (answered(caller)) return caller;
            const parsed = ChangesAsked.safeParse(body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body');
            const asked = parsed.data;
            for (const member of ['spaces', 'typeIds', 'writers'] as const) {
                if (repeated(asked[member])) return invalidRequest([{ path: `/${member}`, code: 'repeated_item' }], 'invalid_body');
            }
            const cursor = asked.cursor === undefined ? null : openCursor(options.ticketKeys, asked.cursor);
            if (asked.cursor !== undefined && cursor === null) return invalidRequest([{ path: '/cursor', code: 'invalid_cursor' }], 'invalid_body');
            const projectId = params.projectId as string;
            const poll = digestOf([limitedAs(caller.bearer, caller.thumbprint), caller.endUser ?? null, projectId, [...asked.spaces].sort(), [...asked.typeIds ?? []].sort(),
                [...asked.writers ?? []].sort(), asked.source ?? null]);
            const at = now();
            // At the head and before its pause, asked again as it was sealed: nothing past its cursor to read yet, which it is answered with, no statement made.
            if (cursor !== null && cursor.head && at < cursor.at + FEED_HEAD_PAUSE_MS && cursor.poll.equals(poll)) {
                return {
                    status: 200, headers: { 'cache-control': 'no-store' }, outcome: { items: 0, early: true },
                    body: { items: [], cursor: asked.cursor, nextPollMs: cursor.at + FEED_HEAD_PAUSE_MS - at, truncated: false, narrowed: false, reread: false, fromStart: false },
                };
            }
            const proofs = conversationProofs(caller, reader, now);
            if (answered(proofs)) return proofs;
            const db = database.forRequest(signal);
            let vouched: FeedFacts & { readonly reader: MemoryReader; readonly gate: SpaceReadCaller };
            try {
                if (proofs.keyProof !== null) {
                    const read = await readFeedFactsUnderApiKey(db, { projectId, ...(caller.endUser === undefined ? {} : { endUser: caller.endUser }) }, proofs.keyProof);
                    if (read.key === null) return unauthorized(read.reason);
                    request.calledWith?.(read.key.keyId);
                    const pastApp = pastAppRate(options.limiter, read.key);
                    if (pastApp !== null) return pastApp;
                    if (read.owner === null) return refused('end_user_not_found');
                    const { key } = read;
                    vouched = { ...read, gate: keyCallerOf(key, read.owner.kind), reader: delegatedNamespace(read.owner, { spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClear: key.readClear }) };
                } else {
                    const read = await readFeedFactsUnderSession(db, { projectId }, proofs.sessionProof!);
                    if (read.session === null) return unauthorized(read.reason);
                    if (read.session.use !== 'data') return refused('data_session_required');
                    const subject = { kind: 'subject', subject: read.session.subject } as const;
                    vouched = { ...read, gate: subject, reader: subject };
                }
            } catch (error) {
                return error instanceof SpaceReadFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            const decided = decideSpaces({ facts: vouched.facts, candidates: vouched.candidates, caller: vouched.gate, operation: KEY_OPERATION_OF.readChanges, callsNoModel: true }, asked.spaces);
            if (!decided.admitted) return decided.answer;
            const { scope } = decided;
            const namespace = readerNamespace(vouched.reader);
            const filters = { ...(asked.typeIds === undefined ? {} : { typeIds: asked.typeIds }), ...(asked.writers === undefined ? {} : { writers: asked.writers }),
                ...(asked.source === undefined ? {} : { source: asked.source }) };
            const digest = digestOf([scope.projectId, decided.incarnation, namespace.kind, namespace.id, [...asked.typeIds ?? []].sort(), [...asked.writers ?? []].sort(), asked.source ?? null]);
            const regimes = new Map(scope.clusterIds.map((spaceId) => [spaceId, regimeOf(vouched.reader, spaceId)]));
            const view = cursor === null ? 'none' : at - cursor.at > CURSOR_KEPT_MS ? 'truncated' : compared(cursor, digest, regimes);
            const after = cursor === null || view === 'truncated' ? 0 : cursor.ticket;
            let window;
            try {
                window = await readChanges(db, { reader: vouched.reader, scope, filters, after, owners: options.changeOwners });
            } catch (error) {
                const code = failureCode(error);
                return code !== null && /^[0-9A-Z]{5}$|^[A-Z_]+$/.test(code) ? statementFailure('FeedReadFailure', code) : thrown(error);
            }
            const page = pageOf(window, after);
            const next: FeedCursor = {
                ticket: page.ticket, at: cursor === null || view === 'truncated' || page.head ? at : cursor.at, head: page.head, generation: vouched.generation, digest, poll,
                spaces: [...regimes].map(([spaceId, regime]) => spaceTagOf(spaceId, regime)),
            };
            return {
                status: 200, headers: { 'cache-control': 'no-store' },
                outcome: { items: page.items.length, examined: window.examined, head: page.head, spaces: scope.clusterIds.length, view },
                body: {
                    items: page.items.map(itemOf), cursor: sealCursor(options.ticketKeys[0]!, next), nextPollMs: page.head ? FEED_HEAD_PAUSE_MS : 0,
                    truncated: view === 'truncated', narrowed: view === 'narrowed', reread: cursor !== null && view !== 'truncated' && cursor.generation !== vouched.generation,
                    fromStart: after === 0,
                },
            };
        },
    });
}
