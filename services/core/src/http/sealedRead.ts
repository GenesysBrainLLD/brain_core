// The one entry of the sealed reads, the search's (searchRoute.ts) and the opened tools' (toolRoute.ts): a request from its headers to the
// masker's call. Before any statement, each refused by its code: the bearer, the end user's header, the envelope's proof, its reply key and
// its header. Then ONE statement of the credential, the project, the reader's candidates and what the masker's call carries
// (spaceReadFacts.ts) -- the policy among it, the project's exit switches and a key's own level and its app's, which the masker answers a
// clear request's families by --, the key or the session vouched by its proof, its bucket, the kernel's request gate on the envelope's
// Space, and, once admitted, the reader's view's summary where the call may hold clear words (search/readerView.ts). What follows the
// masker's answer is each route's. Nothing here opens or logs what the envelope holds.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import {
    END_USER_FORMAT, KEY_OPERATION_OF, delegatedNamespace, keyCallerOf, type ApiKeyCaller, type DelegatedNamespace, type MemoryReader, type SpaceReadCaller,
    type SpaceWriteFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import { PAGE_UNSAID, type CallContext, type ExitPolicy, type OpenedToolName, type QuestionMaskRequest, type ToolCatalog, type ToolOperationId, type VocabularySummary } from '../../../../packages/masker-wire/src/index.ts';
import { configuredOrigins, encryptReply, envelopeBytesOf, readEnvelope, readReplyKey, type EnvelopeHeader } from '../../../../packages/seal/src/index.ts';
import { isApiKeyBearer, proveApiKey, type ApiKey, type ApiKeyProof } from '../keys/apiKeys.ts';
import type { HistoryRead, TurnColumnsInput, TurnRead } from '../repositories/conversationTurns.ts';
import type { SessionProof } from '../session/ports.ts';
import { idempotencyKeyDigest, readIdempotencyKey } from './ingestOperation.ts';
import type { ClearRecipient } from '../repositories/clearMaterial.ts';
import {
    SpaceReadFactsFailure, readSearchFactsUnderApiKey, readSearchFactsUnderSession, type ProjectReadFacts, type SearchCarry,
} from '../repositories/spaceReadFacts.ts';
import { VocabularySummaryFailure } from '../repositories/statementFailures.ts';
import { readerViewOf, type ViewVocabularyCache, type ViewVocabularyHanded } from '../search/readerView.ts';
import type { SessionReader } from '../session/sessions.ts';
import { maskerDeadline, pastAppRate, rateLimited, refusedProof, refusedSessionOrKey, statementFailure, thrown, unauthorized } from './answers.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { ENVELOPE_PROOF_HEADER, refusedEnvelopeProof, verifiedChosenKey, verifiedEnvelopeKey } from './envelopeProof.ts';
import { invalidRequest, refused, refusedEnvelope } from './problem.ts';
import { decideSpaces, type ReadOf, type SpacesDecided } from './readGate.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** What a sealed read keeps of its request's time after the masker's answer: its statements, a vector's call and the reply. */
export const AFTER_THE_MASKER_MS = 3_000;
/** The largest class a sealed read's payload takes, a question and its options or a tool's call (packages/seal, envelopePlaintext): 256 KiB. */
export const SEALED_READ_LARGEST_CLASS = 2 ** 18;
/** The most bytes a sealed read's body holds: an envelope of the largest class, its protected header at its most, far under the ingest's page. */
export const SEALED_READ_BODY_LIMIT_BYTES = envelopeBytesOf(SEALED_READ_LARGEST_CLASS);

/** What the entry runs with: the search's and the tools' alike. */
export type SealedReadOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    /** The reader's view's summary and known identities the masker is handed, kept for the view, read once the gate admitted the read. */
    readonly vocabulary: Pick<ViewVocabularyCache, 'of'>;
    readonly origins: readonly string[];
    /** The kids of the ingress keys the core serves (certificatesRoute.ts, servedIngressKids): an envelope sealed to another is refused unread. */
    readonly ingress: ReadonlySet<string>;
    readonly now?: () => number;
    readonly limiter?: CredentialLimiter;
};

/** The calls of the API a sealed read serves, by their operationId. */
export type SealedCall = 'search' | 'sendMessage' | 'readHistory' | ToolOperationId<OpenedToolName>;

/** A route's read: the operation its envelopes name, the call its reply answers, whether it may hold clear words, whether it names the catalog. */
export type SealedReadOf = {
    readonly operation: 'search' | 'chat' | 'history' | OpenedToolName;
    readonly operationId: SealedCall;
    readonly masks: boolean;
    readonly catalog: boolean;
    /** Whether it calls no model, which a `read_only` project answers. */
    readonly callsNoModel: boolean;
    /** A turn's: how its first statement reads again the rows its reply showed, the search's, which the turn's route hands it. */
    readonly shown?: TurnColumnsInput['shown'];
};

/** A request admitted as far as the masker's call. */
export type EnteredRead = {
    readonly db: ReturnType<DatabaseHandle['forRequest']>;
    readonly project: { readonly id: string; readonly incarnation: string };
    readonly reader: MemoryReader;
    /** The credential its limits are taken as (credentialLimits.ts). */
    readonly credential: string;
    /** What the masker's call carries, whichever the route's, and the milliseconds it is given. */
    readonly call: Omit<QuestionMaskRequest, 'vocabulary'>;
    readonly budgetMs: number;
    /** The reader's view's summary: none for a call that holds no clear word. */
    readonly vocabulary: VocabularySummary | null;
    /** The catalog's names, read in the same statement where the call names them. */
    readonly catalog: ToolCatalog | null;
    /** The gate's answer on the Spaces its payload names, the envelope's own first: for that one alone, the entry's. */
    readonly spacesOf: (spaceIds: readonly string[]) => SpacesDecided;
    /** A result's text encrypted for the envelope's reply key (gbcrep/1), its plaintext those bytes. */
    readonly reply: (plaintext: string) => string;
    /** The envelope's reply key, which a rendering in clear is sealed for; the policy the first statement read; whom a clear is released to. */
    readonly replyKey: EcPublicJwk;
    readonly policy: ExitPolicy;
    readonly recipient: { readonly subject: string; readonly via: Exclude<ClearRecipient, { readonly kind: 'edge' }> };
    /** A history's: its envelope's header, its page as its first statement read it, held to the conversation's author, and its credential's caller. */
    readonly history: { readonly header: EnvelopeHeader; readonly read: HistoryRead; readonly caller: SpaceReadCaller } | null;
    /** A turn's: its envelope's header, its operation's key's digest, its credential's caller as the gates read it, and its first statement's columns. */
    readonly turn: {
        readonly header: EnvelopeHeader; readonly keyDigest: string; readonly caller: SpaceReadCaller; readonly read: TurnRead;
        /** What the write gate decides its facts by, the read's facts beside the states its first statement read (decideSpaceWrite's). */
        readonly writeFacts: SpaceWriteFacts;
        /** Who writes: the session the first statement vouched for, or the key and the namespace it composed. */
        readonly writer: { readonly kind: 'subject'; readonly subject: string; readonly session: SessionProof }
            | { readonly kind: 'api_key'; readonly proof: ApiKeyProof; readonly appId: string; readonly owner: DelegatedNamespace };
    } | null;
};

export type Entered = { readonly ok: true; readonly read: EnteredRead } | { readonly ok: false; readonly answer: RouteAnswer };

export type SealedRead = {
    /** What every sealed read's handler holds: its bounds, and what its headers alone refuse, before its body. */
    readonly door: Pick<Handler, 'bodyLimitBytes' | 'media'> & Required<Pick<Handler, 'refuseUnread'>>;
    enter(request: RouteRequest): Promise<Entered>;
};

/**
 * The reply key's member of an envelope's protected header as the client wrote it, read before the envelope's reader, which folds a key
 * that is no P-256 public key into envelope_invalid: present or not, and its value; null for a header that is no JSON object.
 */
function replyKeyMember(compact: string): { readonly present: boolean; readonly value: unknown } | null {
    const dot = compact.indexOf('.');
    if (dot <= 0) return null;
    try {
        const header: unknown = JSON.parse(Buffer.from(compact.slice(0, dot), 'base64url').toString('utf8'));
        return header === null || typeof header !== 'object' || Array.isArray(header) ? null : { present: Object.hasOwn(header, 'rpk'), value: (header as Record<string, unknown>).rpk };
    } catch {
        return null;
    }
}

/** What the first statement vouched for, either credential's. */
type Vouched = {
    readonly reader: MemoryReader;
    readonly subject: string;
    readonly caller: { readonly kind: 'subject'; readonly subject: string } | ApiKeyCaller;
    readonly clientKey: CallContext['clientKey'];
    readonly facts: ProjectReadFacts;
    readonly carry: SearchCarry;
    readonly catalog: ToolCatalog | null;
    /** The policy the statement read: the project's switches, and a key's own level and its app's, none for a session. */
    readonly policy: ExitPolicy;
    /** The credential that asked, as an audit line in clear names it: the session's id, or the key's. */
    readonly via: Exclude<ClearRecipient, { readonly kind: 'edge' }>;
    /** A turn's columns of the first statement, and who writes its thread; a history's page. */
    readonly turn: TurnRead | null;
    readonly history: HistoryRead | null;
    readonly writer: { readonly kind: 'subject'; readonly subject: string; readonly session: SessionProof }
        | { readonly kind: 'api_key'; readonly proof: ApiKeyProof; readonly appId: string; readonly owner: DelegatedNamespace | null };
    /** A key's app and its requests a minute, which its request is limited by beside the key's own (credentialLimits.ts, takeApp); none for a session. */
    readonly app: Pick<ApiKey, 'appId' | 'requestsPerMinute'> | null;
};

const notEntered = (answer: RouteAnswer): Entered => ({ ok: false, answer });

/** The write gate's facts of a turn's Space, of one snapshot: the project's as the read's and its state, the Space's state and epoch, its membership. */
function writeFactsOf(facts: ProjectReadFacts, turn: TurnRead, view: SearchCarry['view'], spaceId: string): SpaceWriteFacts {
    const { project } = facts;
    const states = turn.states;
    return {
        project: project === null || states === null ? null : {
            status: project.status, state: states.project, subjectIsOwner: project.subjectIsOwner, subjectIsAdministrator: project.subjectIsAdministrator,
        },
        cluster: states?.space === null || states === null || turn.epoch === null ? null : { state: states.space, currentEpoch: turn.epoch },
        subjectIsClusterMember: view.spaces.some((c) => c.facts.spaceId === spaceId && c.facts.subjectIsMember),
    };
}

export function createSealedRead(options: SealedReadOptions, reads: SealedReadOf): SealedRead {
    const { database, reader, limiter } = options;
    const origins = configuredOrigins(options.origins);
    const now = options.now ?? Date.now;

    const turns = reads.operation === 'chat';
    const histories = reads.operation === 'history';
    // A turn names its operation's key, as every write does: refused from its headers alone, before its body.
    const keyRefused = (headers: RouteRequest['headers']) => {
        if (!turns) return null;
        const key = readIdempotencyKey(headers);
        return key.ok ? null : refused(key.reason);
    };
    const door: SealedRead['door'] = {
        bodyLimitBytes: SEALED_READ_BODY_LIMIT_BYTES,
        media: 'application/jose',
        refuseUnread: (headers) => refusedSessionOrKey(headers) ?? keyRefused(headers) ?? (headers[ENVELOPE_PROOF_HEADER] === undefined ? refusedProof('client_proof_missing', now()) : null),
    };

    async function enter({ target, headers, params, bytes, signal, timeLeft, calledWith }: RouteRequest): Promise<Entered> {
        // A request with no bearer of a session's or a key's shape was refused before its body (refuseUnread).
        const bearer = presentedBearer(headers) as string;
        const keyed = isApiKeyBearer(bearer);
        const projectId = params.projectId as string;
        const endUser = headers['gb-end-user'];
        if (endUser !== undefined && !keyed) return notEntered(invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'end_user_of_a_key' }]));
        if (endUser !== undefined && (typeof endUser !== 'string' || !END_USER_FORMAT.test(endUser))) return notEntered(invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'malformed_end_user' }]));
        const held = refusedEnvelopeProof({ headers, target, origins });
        if ('refusal' in held) return notEntered(held.refusal === 'end_user_mismatch' ? refused('end_user_mismatch') : refusedProof(held.refusal, now()));
        const { kid } = held.read.header;
        const compact = bytes === undefined ? '' : Buffer.from(bytes).toString('latin1');
        // The reply key, before any statement: never the key the proof names (gbcrep.ts, readReplyKey).
        const member = replyKeyMember(compact);
        const replyKey = member?.present === true ? readReplyKey(member.value, kid) : null;
        if (member?.present === true && replyKey === null) return notEntered(refused('reply_key_invalid'));
        const envelope = readEnvelope(compact, options.ingress);
        if (!envelope.ok) return notEntered(refusedEnvelope(envelope.code));
        const { header } = envelope;
        // The envelope's operation is the route's: one sealed for another route never reaches the masker through this one; a turn's, its
        // conversation and its Space the path's.
        if (header.ws !== projectId || header.sp.length !== 1 || header.op !== reads.operation) return notEntered(refused('envelope_header_mismatch'));
        if ((turns || histories) && (header.conv !== params.conversationId || header.csp !== params.spaceId || header.sp[0] !== params.spaceId)) {
            return notEntered(refused('envelope_header_mismatch'));
        }
        if (replyKey === null) return notEntered(refused('reply_key_required'));
        const sessionProof = keyed ? null : reader.prove(bearer, null);
        const keyProof = keyed ? proveApiKey(bearer, kid, now()) : null;
        const tokenHash = (keyProof ?? sessionProof)?.tokenHash;
        if (tokenHash === undefined) return notEntered(unauthorized('malformed_bearer'));
        if (header.sid !== tokenHash) return notEntered(refused('session_mismatch'));
        // A turn's operation: the Idempotency-Key its headers name, the envelope's the same key.
        const operationKey = turns ? readIdempotencyKey(headers) : null;
        const keyDigest = operationKey?.ok === true ? idempotencyKeyDigest(operationKey.key) : null;
        if (turns && (header.idk === undefined || idempotencyKeyDigest(header.idk) !== keyDigest)) return notEntered(refused('idempotency_key_mismatch'));
        // Its thread's last messages are read for a turn its model answers alone, `want` in the header.
        const turnAsked = turns && reads.shown !== undefined ? {
            spaceId: header.sp[0]!, conversationId: header.conv!, message: header.msg!, keyDigest: keyDigest!, thread: header.want !== 'rows', publish: header.pub ?? null,
            shown: reads.shown,
        } : undefined;
        // A history's page, by its header's size and cursor, read with what its rendering reads beside where it is asked in clear.
        const historyAsked = histories ? {
            spaceId: header.sp[0]!, conversationId: header.conv!, after: header.cur === undefined ? 0 : Number(header.cur), limit: header.lim ?? PAGE_UNSAID,
            clear: header.consent?.mode === 'clear',
        } : undefined;
        const asked = { catalog: reads.catalog, ...(turnAsked === undefined ? {} : { turn: turnAsked }), ...(historyAsked === undefined ? {} : { history: historyAsked }) };
        const db = database.forRequest(signal, timeLeft);
        let vouched: Vouched;
        try {
            if (keyProof !== null) {
                const read = await readSearchFactsUnderApiKey(db, { projectId, ...(endUser === undefined ? {} : { endUser }) }, keyProof, asked);
                if (read.key === null) return notEntered(unauthorized(read.reason));
                const clientKey = verifiedChosenKey(held.read, compact, read.clientKey.jwk);
                if (clientKey === null) return notEntered(unauthorized('client_proof_invalid'));
                calledWith?.(read.key.keyId);
                // The namespace the statement composed from the rows it read, the key's app's or her row's: none of hers where no row holds her.
                if (read.owner === null) return notEntered(refused('end_user_not_found'));
                // One key, both cones: the gate admits a Space of either for the key's app, and of its write cone alone for a request in an
                // end user's name, which reads her rows alone and none in the read cone; the reader reads others' rows in its read cone alone.
                const { key } = read;
                const caller: ApiKeyCaller = Object.freeze(keyCallerOf(key, read.owner.kind));
                vouched = {
                    reader: delegatedNamespace(read.owner, { spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClear: key.readClear }), subject: key.lineageId, caller, clientKey, facts: read.facts, carry: read.carry, catalog: read.catalog,
                    policy: { forbidden: read.forbidden, released: read.released, key: read.key.clear.key, app: read.key.clear.app, host: read.key.clear.host }, via: { kind: 'key', key: read.key.keyId },
                    turn: read.turn, history: read.history, writer: { kind: 'api_key', proof: keyProof, appId: key.appId, owner: read.owner }, app: key,
                };
            } else {
                const read = await readSearchFactsUnderSession(db, { projectId }, sessionProof!, asked);
                if (read.session === null) return notEntered(unauthorized('no_live_session'));
                const keys = read.session.key;
                if (keys === undefined || keys.profile !== 'bound') return notEntered(refused('unbound_credential_edge_only'));
                const clientKey = verifiedEnvelopeKey(held.read, compact, header.iat, keys, now());
                if (clientKey === null) return notEntered(unauthorized('client_proof_invalid'));
                if (read.session.use !== 'data') return notEntered(refused('data_session_required'));
                const caller = { kind: 'subject', subject: read.session.subject } as const;
                vouched = {
                    reader: caller, subject: caller.subject, caller, clientKey, facts: read.facts, carry: read.carry, catalog: read.catalog,
                    policy: { forbidden: read.forbidden, released: read.released, key: null, app: null, host: null }, via: { kind: 'session', session: read.session.sessionId },
                    turn: read.turn, history: read.history, writer: { kind: 'subject', subject: caller.subject, session: sessionProof! }, app: null,
                };
            }
        } catch (error) {
            return notEntered(error instanceof SpaceReadFactsFailure ? statementFailure(error.name, error.code) : thrown(error));
        }
        // A tool's call is a read of the memory, as a search is: the search's bucket, and a key's `search` operation.
        const credential = limitedAs(bearer, kid);
        const limited = limiter?.take(credential, 'search');
        if (limited !== undefined && !limited.ok) return notEntered(rateLimited(limited.retryAfterSeconds));
        const pastApp = vouched.app === null ? null : pastAppRate(limiter, vouched.app);
        if (pastApp !== null) return notEntered(pastApp);
        // The gate on the envelope's Space, before the masker's call: a reader of none pays no masking.
        const { carry } = vouched;
        const of: ReadOf = { facts: vouched.facts, candidates: carry.view, caller: vouched.caller, operation: KEY_OPERATION_OF[reads.operationId], callsNoModel: reads.callsNoModel };
        const entered = decideSpaces(of, header.sp);
        if (!entered.admitted) return notEntered(entered.answer);
        // The reader's view, whatever the request's scope: the masker's call names the envelope's Space alone. A turn its operation wrote
        // already is asked again, masking nothing.
        const view = reads.masks ? readerViewOf({ ...of, reader: vouched.reader }) : null;
        let handed: ViewVocabularyHanded | null = null;
        if (view !== null && (vouched.turn?.ofOperation ?? null) === null) {
            try {
                handed = await options.vocabulary.of(db, view);
            } catch (error) {
                return notEntered(error instanceof VocabularySummaryFailure ? statementFailure(error.name, error.code) : thrown(error));
            }
        }
        const budgetMs = Math.floor(timeLeft() - AFTER_THE_MASKER_MS);
        if (budgetMs < 1) return notEntered(maskerDeadline('deadline_passed'));
        const proof = headers[ENVELOPE_PROOF_HEADER] as string;
        return {
            ok: true,
            read: {
                db, project: { id: projectId, incarnation: entered.incarnation }, reader: vouched.reader, credential, budgetMs,
                spacesOf: (spaceIds) => (spaceIds.length === 1 ? entered : decideSpaces(of, spaceIds)),
                call: {
                    envelope: compact, proof,
                    context: {
                        subject: vouched.subject, workspace: projectId, spaces: entered.scope.clusterIds, operation: reads.operation, phase: 'create', sid: tokenHash,
                        currentEpoch: entered.currentEpoch, clientKey: vouched.clientKey, policy: { locale: 'en', ...vouched.policy },
                    },
                    roots: carry.roots.map((w) => ({ purpose: w.purpose as 1, space: w.space, counter: w.counter, kid: w.kid, blob: w.blob })),
                    knownIdentities: handed?.known ?? [], vetoes: carry.vetoes, registryGeneration: carry.registryGeneration, profile: carry.maskingProfile,
                },
                vocabulary: handed?.summary ?? null, catalog: vouched.catalog,
                reply: (plaintext) => encryptReply({ replyKey, operationId: reads.operationId, proof, plaintext }),
                replyKey, policy: vouched.policy, recipient: { subject: vouched.subject, via: vouched.via },
                history: !histories || vouched.history === null ? null : { header, read: vouched.history, caller: vouched.caller },
                turn: !turns || vouched.turn === null || vouched.writer.kind === 'api_key' && vouched.writer.owner === null ? null : {
                    header, keyDigest: keyDigest!, caller: vouched.caller, read: vouched.turn, writeFacts: writeFactsOf(vouched.facts, vouched.turn, carry.view, header.sp[0]!),
                    writer: vouched.writer as NonNullable<EnteredRead['turn']>['writer'],
                },
            },
        };
    }

    return Object.freeze({ door, enter });
}
