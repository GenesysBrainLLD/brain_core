// POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages, sendMessage: a chat's turn, entered as a sealed
// search is (sealedRead.ts), its envelope's operation `chat` naming its conversation, Space and turn's id, `want` in its header. ONE first
// statement reads the search's facts and the turn's columns (conversationTurns.ts): its conversation, the reader's or none (404); its
// operation's turn, asked again its first outcome (replayed); its thread's last messages; the Space's deletion counter. ONE detection,
// turn.mask, masks the turn's write and its question; the vector and the search's statement, held to the conversation's Space; an answer, the masker making every
// completion, the thread's last messages in its prompts and its source, its model offered the remember tool unless the conversation is off
// the record (answer/serve.ts); then ONE write, the turn's and its answer's rows and each fact as a memory, which holds the counter as a
// deletion moves it (ingestWrite.ts, writeTurnAdmitted): a deletion met answers 503 and nothing is written. The reply, which says what was
// remembered and who reads it, is encrypted for the reply key (gbcrep/1), and in clear rendered beside it (gbreply/1). Nothing here reads a value.

import { createHash, randomBytes } from 'node:crypto';
import { administersProject, decideSpaceWrite, ownSpacesOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import {
    ANSWER_REQUEST_MS, EXIT_FAMILIES, HISTORY_RENDERED, SEALED_CLEAR, exitsOf, maskedIngestBody, narrowedPolicy, type ExitPolicy, type FactNotKept, type FactSealing,
    type HistoryMessageRendering, type KeptReleased, type RememberedFact, type Replaces, type ReplyRenderAnswer, type ExitFamily, type ReplyToRender, type SealedPresentation, type Speaker,
    type TurnFingerprintAnswer, type TurnMaskAnswer, type VocabularySummary, type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import type { EnvelopeHeader } from '../../../../packages/seal/src/index.ts';
import { FORGET_LEFT_OUT_STEP, FORGET_MOST, SPEAKER_OF_A_KEY } from '../../../../packages/surface/src/index.ts';
import { isVector, type QuestionVector } from '../embedding/queryEmbedder.ts';
import { blobEpochOf, holdsUnstorableCharacter, spacePublicationFor } from '../ingest/contract.ts';
import { erasableLength } from '../ingest/document/derived.ts';
import { writtenAttribution } from '../ingest/document/subjects.ts';
import { MaskerRefused, type MaskerChannel } from '../masker/channel.ts';
import { THREAD_TEXT_MOST } from '../schema/conversations.ts';
import { CredentialWithdrawn, materialFor, type ClearMaterial } from '../repositories/clearMaterial.ts';
import type { MaskedActor, ThreadMessage } from '../repositories/maskedIngest.ts';
import {
    ANSWER_K, allowedFound, searchPassages, searchPassagesAnswering, searchPassagesInClear, shownRowsColumn, type FoundInClear, type FoundSource,
} from '../repositories/passageSearch.ts';
import { dayAt, readAnswerMaterial, type AnswerNames, type ReadDocument } from '../repositories/storeReads.ts';
import { filtersOf } from '../repositories/readRule.ts';
import { PassageSearchFailure } from '../repositories/statementFailures.ts';
import { keptLinks, keptRowOf, type HistoryRow, type OperationRow, type ThreadMessageRead, type TurnRead } from '../repositories/conversationTurns.ts';
import type { CarriedWrap } from '../repositories/sealedIngestFacts.ts';
import { threadLines, type Classes } from '../answer/prompts.ts';
import { SeenVersions, namedBy, serveAnswer, type ServedAnswer } from '../answer/serve.ts';
import type { RestedOn } from '../answer/reads.ts';
import type { ThreadSource } from '../answer/source.ts';
import { identitiesOf } from '../search/lexical.ts';
import { STATE_ITSELF, rowOf, type FoundBeside, type FoundDisplacement, type FoundNow, type FoundPassage } from '../search/rows.ts';
import { internal, maskerDeadline, noVector, rateLimited, statementFailure, thrown, unavailable, withdrawn } from './answers.ts';
import { answerMemberOf, answerRenderingOf, renderingOf, stillRead } from './clearRendering.ts';
import { readIngestBody } from './ingestBody.ts';
import { mintIngestJobId, refusedWrite } from './ingestRoute.ts';
import { MaskedEnqueueFailure, fingerprintUnder, writeTurnAdmitted, writingOf, type FactWrite } from './ingestWrite.ts';
import { CATALOG_WITHHELD, pageMessage, pageOf, unlistable } from './historyRoutes.ts';
import { mayListCatalog } from '../search/readerView.ts';
import { invalidRequest, refused, type IssueCode } from './problem.ts';
import { AFTER_THE_RENDERING_MS, answerFailure, countsOf, readFailure, withReleased, type SearchRouteOptions } from './searchRoute.ts';
import { createSealedRead, type EnteredRead } from './sealedRead.ts';
import type { Handler, RouteAnswer } from './server.ts';

export type TurnRouteOptions = Omit<SearchRouteOptions, 'masker'> & {
    readonly masker: Pick<MaskerChannel, 'turnMask' | 'turnFingerprint' | 'completion' | 'compute' | 'replyRender' | 'releaseAdmit' | 'release'>;
    /** An answer's id, of the core's reserved form: a CSPRNG's 16 bytes, its first digit 8 to f. */
    readonly mintAnswerId?: () => string;
};

/** The most characters of its thread's last messages a turn's model reads: about 6,000. */
export const THREAD_CHARACTERS = 6_000;

/** An answer's family id: 32 lowercase hex of a CSPRNG, its first digit 8 to f, the core's reserved form, no client's (CLIENT_MEMORY_ID). */
export function mintAnswerId(): string {
    const bytes = randomBytes(16);
    bytes[0] = bytes[0]! | 0x80;
    return bytes.toString('hex');
}

/** What a released answer's row says in its text, which its model's next turns read: a note, the answer itself sealed beside it. */
export const RELEASED_NOTE = 'An answer given with the names the asker marked, sealed for the asker.';

/** A wrap the first statement carried, as the masker's call names it. */
const wireOf = (wrap: CarriedWrap): WireWrap => ({ purpose: wrap.purpose as WireWrap['purpose'], space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: wrap.blob });

/** Why a fact a turn remembered is kept to its asker: the conversation's choice; an agent's text the thread showed its model; an end user's namespace. */
export type KeptPrivate = 'private' | 'agent_text' | 'end_user';

/** A fact as the turn writes it: published to the Space's members or kept to its asker, why, and whether its speaker asked it published. */
type KeptFact = { readonly fact: RememberedFact; readonly published: boolean; readonly why: KeptPrivate | null };

/** A fact not kept as the reply says it: its place in the list its model wrote, why -- the masker's reason, or the write gate's -- and its text where it is shown. */
type FactNotKeptReply = { readonly place: number; readonly why: FactNotKept['why'] | 'not_permitted' | 'space_rekeying'; readonly text?: string };

/** A turn's write's lookup pairs a thread keeps, as a passage keeps them: a person's alone, by its tag, each once. */
function personsPairs(write: TurnMaskAnswer['write']) {
    const persons = new Set(write.identities.flatMap((i) => (i.type === 'PERSON' ? [i.id] : [])));
    const pairs = new Map(write.mentionLookup.flatMap((p) => (persons.has(p.id) ? [[`${p.key}${p.id}${p.component}`, { key: p.key, anchor: `[PERSON_${p.id}]`, component: p.component }] as const] : [])));
    return [...pairs.values()];
}

/** The identities a masked text names, Tier 1 and 2 tags as written, each once: what its row's tags hold. */
const identityTags = (text: string): string[] => [...new Set(parseTags(text).flatMap((tag) => (tag.kind === 'tier12' ? [text.slice(tag.start, tag.end)] : [])))];

/**
 * A conversation's owner as an answer its thread keeps is bound to (packages/masker-wire, KeptReleased): `kind:id` of the namespace it is its
 * author's in, its reader's own, a conversation being its author's alone.
 */
export const ownerOf = (reader: MemoryReader): string => (reader.kind === 'subject' ? `subject:${reader.subject}` : `${reader.namespace.kind}:${reader.namespace.id}`);

/**
 * Whether a reader reads its conversations' words in clear -- their turns' and their released answers' --, where it reads its own rows in
 * every Space of `spaces`: none in a Space of a key's read cone alone, which reads none of its app's private rows (memoryRead.ts). Its history
 * presents them masked there, and a turn's release shows them as written.
 */
export const ownWordsOf = (reader: MemoryReader, spaces: readonly string[]): boolean => ownSpacesOf(reader, spaces).length === spaces.length;

/**
 * What a turn's completions are shown of its thread, read once and handed to all that read it: its last messages, the newest kept within
 * THREAD_CHARACTERS, an answer's offers and listed facts counted with it, the oldest first; the facts they list kept, each its id and its
 * text; and the offers of the last of them, an answer its model reads.
 */
export type Presented = {
    readonly messages: readonly ThreadMessageRead[]; readonly facts: ReadonlyArray<{ readonly id: string; readonly text: string }>; readonly offers: readonly string[];
};

export function presentedOf(thread: readonly ThreadMessageRead[]): Presented {
    const messages: ThreadMessageRead[] = [];
    let characters = 0;
    for (const message of [...thread].reverse()) {
        const length = message.text.length + message.offers.reduce((n, offer) => n + offer.length, 0) + message.kept.reduce((n, fact) => n + fact.text.length, 0);
        if (characters + length > THREAD_CHARACTERS) break;
        messages.unshift(message);
        characters += length;
    }
    return { messages, facts: messages.flatMap((m) => m.kept), offers: messages.at(-1)?.role === 'answer' ? messages.at(-1)!.offers : [] };
}

/**
 * A turn's thread as its answer reads it, what it was presented: each turn's text a source with its entries and its write, whose pieces are
 * under the epoch the turn read and its wraps open, in clear where its reader reads its words so (`inClear`, ownWordsOf), which a release's tie
 * alone reads. An answer's text is shown alone: its row keeps no entries.
 */
export function threadOf(presented: Presented, space: string, epoch: number | null, keys: readonly CarriedWrap[], inClear: boolean) {
    const kept = presented.messages;
    const turns = kept.filter((m) => m.role === 'turn' && m.namespace !== null && m.pieces.every((hex) => blobEpochOf(Buffer.from(hex, 'hex')) === epoch));
    const source: ThreadSource = {
        texts: turns.map((m) => ({ text: m.text, entries: m.entries, namespaces: [m.namespace!], clear: inClear })),
        writes: turns.map((m) => ({ memoryId: m.familyId, namespace: m.namespace!, space, dictionary: m.pieces.map((hex) => Buffer.from(hex, 'hex').toString('base64url')) })),
        keys: turns.length === 0 ? [] : keys.map(wireOf),
    };
    const { offers } = presented;
    return {
        lines: kept.map((m) => ({ role: m.role, text: m.text, ...(m.kept.length > 0 ? { kept: m.kept } : {}), ...(m === kept.at(-1) && offers.length > 0 ? { offers } : {}) })),
        source, inClear,
    };
}

/**
 * What a turn's facts are held to beside the turn itself, as its model reads them (the masker's said.ts): its speaker's earlier turns it was
 * presented, and the facts the reply she answers offered her.
 */
export function spokenOf(presented: Presented, speaker: Speaker): FactSealing['spoken'] {
    return { turns: presented.messages.filter((m) => m.role === 'turn' && m.speaker === speaker).map((m) => m.text), offers: presented.offers };
}

/** A fact's one version: the masker mints its id and no write takes it again, so that its receipt is its first and its last. */
const FACT_VERSION = 1;

/**
 * The ids a turn's model was shown, each at the version shown, which alone its facts' replacements read: the facts its thread lists kept as it
 * was presented them, by their ids, at FACT_VERSION; the documents of its rows, and those of the versions its completions read, an agent's
 * tools' among them, each at the newest it was shown at.
 */
export function shownOf(presented: Presented, rows: ReadonlyArray<{ readonly documentId: string; readonly version: number }>, versions: readonly string[]): ReadonlyMap<string, number> {
    const shown = new Map<string, number>(presented.facts.map((fact) => [fact.id, FACT_VERSION]));
    const saw = (id: string, version: number) => shown.set(id, Math.max(version, shown.get(id) ?? version));
    for (const row of rows) saw(row.documentId, row.version);
    for (const version of versions) saw(version.slice(0, version.lastIndexOf(':')), Number(version.slice(version.lastIndexOf(':') + 1)));
    return shown;
}

/** Who may forget a memory a turn proposes: its asker, where it is hers or she owns or administers the project; else its author or an administrator. */
type ForgetBy = 'you' | 'its_author_or_an_administrator';
/** A memory a turn proposes forgotten, as its reply says it (packages/surface, TurnMemory): the id it was shown by, what it says, who may forget it. */
export type Proposed = { readonly id: string; readonly text: string; readonly forgetBy: ForgetBy };
/** What a turn's reply says it proposes forgotten: each memory, and past FORGET_MOST how many it left out with the next step; nothing where none. */
export type Proposal = { readonly forget?: readonly Proposed[]; readonly forgetLeftOut?: { readonly count: number; readonly nextStep: string } };
/** What a proposal reads of a row: its document, words and writer, its copies, what displaces it, what stands beside it and what holds now in its place. */
export type ProposalRow = Pick<FoundPassage, 'documentId' | 'text' | 'ownerKind' | 'ownerId'> & {
    readonly alsoSaid: ReadonlyArray<{ readonly documentId: string }>; readonly displaced: Pick<FoundDisplacement, 'by' | 'now' | 'ownerKind' | 'ownerId'> | null;
    readonly beside: ReadonlyArray<Pick<FoundBeside, 'why' | 'field' | 'value' | 'by' | 'ownerKind' | 'ownerId'>>;
    readonly moved: ReadonlyArray<{ readonly now: ReadonlyArray<Pick<FoundNow, 'value' | 'by' | 'ownerKind' | 'ownerId'>> }>;
};
/** What a turn showed its model that a proposal reads: its thread's facts, its rows, the fact each document they show is, whose it is. */
export type ProposalShown = {
    readonly facts: Presented['facts']; readonly rows: readonly ProposalRow[]; readonly factOf: ReadonlyMap<string, string>;
    readonly owner: { readonly kind: string; readonly id: string }; readonly administers: boolean;
};

/** What a document beside a row says as the row lists it: the value it stands with, or where it states none its field and why. */
const besideSays = (b: ProposalRow['beside'][number]): string => b.value ?? [b.field === '' ? STATE_ITSELF : b.field, b.why].filter((w) => w !== null).join(' ');

/**
 * What a turn's answer proposes forgotten of the ids its model `named`, each once by the id the turn showed it by: the facts its thread lists,
 * hers; each row named with every copy its fold kept, which no prompt shows, the row's words and writer theirs; what displaces a row; then each
 * document beside a row, or that states what holds now in its place, named, in its model's order, within FORGET_MOST, those past it counted with
 * the next step. On maps, once an answer.
 */
export function proposedOf(named: readonly string[], shown: ProposalShown): Proposal {
    const shownAs = (documentId: string) => shown.factOf.get(documentId) ?? documentId;
    const by = (writer: { readonly ownerKind: string; readonly ownerId: string }): ForgetBy => (shown.administers
        || (writer.ownerKind === shown.owner.kind && writer.ownerId === shown.owner.id) ? 'you' : 'its_author_or_an_administrator');
    const facts = new Map(shown.facts.map((fact) => [fact.id, fact.text]));
    const rows = new Map<string, ProposalRow[]>();
    const displacing = new Map<string, Proposed>();
    const beside = new Map<string, Proposed>();
    for (const row of shown.rows) {
        rows.set(shownAs(row.documentId), [...rows.get(shownAs(row.documentId)) ?? [], row]);
        const d = row.displaced;
        if (d !== null && !displacing.has(shownAs(d.by))) displacing.set(shownAs(d.by), { id: shownAs(d.by), text: d.now, forgetBy: by(d) });
        for (const b of row.beside) if (!beside.has(shownAs(b.by))) beside.set(shownAs(b.by), { id: shownAs(b.by), text: besideSays(b), forgetBy: by(b) });
        for (const n of row.moved.flatMap((m) => m.now)) if (!beside.has(shownAs(n.by))) beside.set(shownAs(n.by), { id: shownAs(n.by), text: n.value, forgetBy: by(n) });
    }
    const ids = [...new Set(named.map(shownAs))];
    const proposed = new Map<string, Proposed>();
    const propose = (memory: Proposed) => { if (!proposed.has(memory.id)) proposed.set(memory.id, memory); };
    for (const id of ids) {
        const text = facts.get(id);
        if (text !== undefined) propose({ id, text, forgetBy: 'you' });
    }
    for (const id of ids) {
        for (const row of rows.get(id) ?? []) {
            propose({ id, text: row.text, forgetBy: by(row) });
            for (const copy of row.alsoSaid) propose({ id: shownAs(copy.documentId), text: row.text, forgetBy: by(row) });
        }
    }
    for (const id of ids) {
        const memory = displacing.get(id);
        if (memory !== undefined) propose(memory);
    }
    let leftOut = 0;
    for (const id of ids) {
        const memory = beside.get(id);
        if (memory === undefined || proposed.has(id)) continue;
        if (proposed.size < FORGET_MOST) propose(memory);
        else leftOut += 1;
    }
    const forget = [...proposed.values()];
    return { ...(forget.length === 0 ? {} : { forget }), ...(leftOut === 0 ? {} : { forgetLeftOut: { count: leftOut, nextStep: FORGET_LEFT_OUT_STEP } }) };
}

/** What a partial name a turn writes may take: a turn of rows's last messages' pairs; a turn its model answers, those of the messages it is presented. */
const anchorsOf = (want: string, read: TurnRead, presented: Presented) => (want === 'rows' ? read.anchors
    : [...new Map(presented.messages.flatMap((m) => m.anchors).map((a) => [`${a.key}${a.id}`, a])).values()]);

export function createTurnRoute(options: TurnRouteOptions): Handler {
    const { masker, limiter } = options;
    const now = options.now ?? Date.now;
    const mintAnswer = options.mintAnswerId ?? mintAnswerId;
    const entry = createSealedRead(options, { operation: 'chat', operationId: 'sendMessage', masks: true, catalog: false, callsNoModel: false, shown: shownRowsColumn });

    return Object.freeze({
        ...entry.door,
        // A turn its model answers, once its header says so: the rows' 20 s are no agent's.
        extendedDeadlineMs: ANSWER_REQUEST_MS,
        async handle(request): Promise<RouteAnswer> {
            const { signal, traceId, lines, timeLeft, extendDeadline } = request;
            const entered = await entry.enter(request);
            if (!entered.ok) return entered.answer;
            const { read } = entered;
            const { db, reader, project, call } = read;
            const turn = read.turn;
            // A key naming an end user no row holds was refused before (end_user_not_found): a turn always has its columns.
            if (turn === null) return internal({ failure: 'no_turn_read' });
            const { header } = turn;
            // Whether its asker may list the catalog, as listTypes' gate reads it: what its agent's first context lists of it, and whether an earlier answer
            // of its thread resting on a version of it is shown its model, else CATALOG_WITHHELD in its place, none of its offers, facts or names.
            const lists = mayListCatalog(turn.caller);
            // What its completions are shown of its thread, read once: its prompts, its facts' sealing, its anchors, its sources and its ids shown.
            const presented = presentedOf(lists ? turn.read.thread
                : turn.read.thread.map((m) => (m.withheld ? { ...m, ...(m.catalog ? { text: CATALOG_WITHHELD } : {}), offers: [], kept: [], anchors: [] } : m)));
            const conversationId = header.conv!;
            const message = header.msg!;
            const want = header.want!;
            const conversation = turn.read.conversation;
            // Another's conversation reads as none: its author's alone.
            if (conversation === null || !conversation.mine) return refused('conversation_not_found');
            // Its operation asked again: another turn under the key 422; this one, its first outcome where it asks the same (replayed).
            const again = turn.read.ofOperation;
            if (again !== null) {
                if (again.conversationId !== conversationId || again.message !== message) return refused('idempotency_key_reused');
                return replayed({ masker, read, header, again, signal, timeLeft, now, ...(traceId === undefined ? {} : { traceId }) });
            }
            // A turn its deletion took: asked again late under its own key, gone; its id under another key, taken.
            if (turn.read.messageTaken !== null) return refused(turn.read.messageTaken.gone && turn.read.messageTaken.sameKey ? 'message_deleted' : 'memory_id_taken');
            // A Space has its counter from its birth (the deferred trigger): none is a broken database, nothing written.
            if (turn.read.deletionCounter === null) return internal({ failure: 'no_deletion_counter' });
            if (turn.read.carried.erasureMark === null) return internal({ failure: 'ErasureMarkMissing' });
            // The thread is written: a frozen project writes nothing, the turn refused before any of its work.
            if (turn.read.states?.project === 'frozen') return refused('project_frozen');
            const actor: MaskedActor = turn.writer.kind === 'subject'
                ? { kind: 'subject', subject: turn.writer.subject, session: turn.writer.session }
                : { kind: 'api_key', proof: turn.writer.proof, appId: turn.writer.appId, owner: turn.writer.owner };
            // The write gate, as the Space stands when the first statement read it: what a fact the turn writes is held to.
            const gate = (suppliedEpoch: number) => decideSpaceWrite(turn.writeFacts, turn.caller.kind === 'api_key'
                ? { suppliedEpoch, caller: turn.caller, projectId: project.id, spaceId: header.csp! } : { suppliedEpoch });
            // Its asker's gesture: the private fact of hers it names, of this conversation, written again published, refused before any work
            // where it cannot be -- none of hers, published already, private by her choice or an end user's, not yet staged, or under an
            // epoch past -- or where the gate refuses a write.
            const gesture = header.pub === undefined ? null : turn.read.publish;
            if (header.pub !== undefined) {
                const issue = (code: IssueCode, text: string) => invalidRequest([{ path: '/pub', code, message: text }]);
                if (gesture === null) return issue('fact_not_found', 'No fact of this conversation has that id.');
                // A fact published once keeps its copy's id's row, the copy forgotten or deleted by the document's route since (storeErasure.ts,
                // deleteSource): it is not published again; a deletion of the gesture's turn or of its conversation takes the row (chatDeletions.ts).
                if (gesture.copied || gesture.keptPrivate === null) return issue('fact_published', 'That fact was published to the Space\'s members once; it is not published again.');
                if (gesture.keptPrivate !== 'agent_text') return issue('fact_not_publishable', 'That fact is kept private by its conversation\'s choice, or is an end user\'s.');
                if (!gesture.staged || gesture.namespace === null || gesture.text === null) return unavailable({ failure: 'fact_pending' });
                if (gesture.pieces.some((hex) => blobEpochOf(Buffer.from(hex, 'hex')) !== turn.read.epoch)) return unavailable({ failure: 'stale_epoch' });
                const allowed = gate(turn.read.epoch ?? -1);
                if (!allowed.allowed) return refusedWrite(allowed);
            }
            // An answer or its reason, before any of its work: its own bucket, then the deadline its agent works within.
            if (want !== 'rows') {
                const answering = limiter?.take(read.credential, 'answer');
                if (answering !== undefined && !answering.ok) return rateLimited(answering.retryAfterSeconds);
                if (extendDeadline?.() !== true) return internal({ failure: 'deadline_exceeded' });
            }
            let masked: TurnMaskAnswer;
            // The names its asker's view shows that the project's newest leave out, one whose type no context gave among them (registryWrite.ts, promotion).
            const known = new Set(turn.read.carried.known.map((k) => k.id));
            const viewed = call.knownIdentities.filter((k) => !known.has(k.id)).map(({ id, type }) => ({ id, type }));
            try {
                masked = await masker.turnMask({
                    envelope: call.envelope, proof: call.proof, context: call.context, roots: call.roots, epochKeys: turn.read.carried.epochKeys.map(wireOf),
                    knownIdentities: turn.read.carried.known, ...(viewed.length === 0 ? {} : { shownIdentities: viewed }), vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile, vocabulary: read.vocabulary as VocabularySummary,
                    anchors: anchorsOf(want, turn.read, presented),
                    ...(gesture === null ? {} : {
                        publish: { memoryId: header.pub!, namespace: gesture.namespace!, text: gesture.text!, dictionary: gesture.pieces.map((hex) => Buffer.from(hex, 'hex').toString('base64url')) },
                    }),
                }, signal, traceId, read.budgetMs);
            } catch (error) {
                return readFailure(error, now);
            }
            const { question, write } = masked;
            // The gesture's copy, masked as its speaker's write: none is the masker's refusal of its words, the turn refused with it.
            if ((gesture !== null) !== (masked.published !== undefined)) return internal({ failure: 'publication_unanswered' });
            if (masked.published === null) return invalidRequest([{ path: '/pub', code: 'fact_unmaskable', message: 'That fact could not be masked again.' }]);
            // A masked text no row could hold, a NUL or a lone surrogate, as the search's question is refused; one its tags make longer than a
            // thread holds, as the masker refuses a text past its bound, before its search and its model.
            if (holdsUnstorableCharacter(question.masked) || holdsUnstorableCharacter(write.masked)) return refused('unstorable_text');
            if (erasableLength(write.masked) > THREAD_TEXT_MOST) return readFailure(new MaskerRefused('content_too_long'), now);
            // Who the turn says spoke, as its credential may declare it: a key alone never a person, refused before its search and its model;
            // and its zone, its header's, which the reader of the header held to its bounds, every fact it remembers written with it.
            const writing = writingOf(actor, null, { speaker: write.speaker, source: 'said', ...(header.zone === undefined ? {} : { zone: header.zone }) });
            if (writing === null) return invalidRequest([{ path: '/speaker', code: 'speaker_undeclarable', message: SPEAKER_OF_A_KEY }]);
            const decided = read.spacesOf([header.csp!]);
            if (!decided.admitted) return decided.answer;
            const { scope } = decided;
            const spaceId = scope.clusterIds[0]!;
            // The remember tool, offered to a turn its model answers in a conversation on the record; what it remembers is the write gate's to keep.
            const offered = want !== 'rows' && !conversation.offRecord;
            // The answer's id, minted before its model answers: what a released answer the thread keeps is sealed under.
            const answerId = mintAnswer();
            const memory = gate(masked.epoch);
            let vector: QuestionVector;
            try {
                vector = await options.embed(question.masked, project, signal, lines);
            } catch (error) {
                return thrown(error);
            }
            if (!isVector(vector)) return noVector(vector);
            const { presentation } = masked;
            const clear = presentation.effective === SEALED_CLEAR ? {
                subject: read.recipient.subject, recipient: read.recipient.via, want, clear: EXIT_FAMILIES.filter((family) => presentation.families[family].exit === 'on_request'),
                at: now(),
            } : null;
            const search = { reader, scope, filters: filtersOf({ writers: null, source: null }), question: question.masked, vector, embeddingModel: options.embeddingModel, generation: call.registryGeneration,
                nameKeys: [...new Set(question.nameKeys.map((k) => k.key))], day: dayAt(now()) };
            let rows: readonly FoundPassage[];
            let material: ClearMaterial | null = null;
            let source: FoundSource | null = null;
            let memories: ReadonlyMap<string, string> = new Map();
            let classes: Classes = new Map();
            const before = threadOf(presented, spaceId, masked.epoch, turn.read.carried.epochKeys, ownWordsOf(reader, scope.clusterIds));
            try {
                if (want === 'rows' && clear !== null) {
                    const inClear = await searchPassagesInClear(db, search, { ...clear, limit: ANSWER_K });
                    rows = inClear.rows.slice(0, ANSWER_K);
                    material = inClear.material;
                } else if (want === 'rows') {
                    rows = (await searchPassages(db, search)).slice(0, ANSWER_K);
                } else {
                    const answering = await searchPassagesAnswering(db, search, identitiesOf(threadLines(before.lines).join('\n')));
                    rows = answering.rows.slice(0, ANSWER_K);
                    source = answering.source;
                    memories = answering.memories;
                    classes = answering.classes;
                }
            } catch (error) {
                if (error instanceof CredentialWithdrawn) return withdrawn(error);
                return error instanceof PassageSearchFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            // A fact its thread lists that the search shows too: shown by the fact's id in the direct answer's prompt, its release's and the completion
            // after a release, and proposed by it alone.
            const listed = new Set(presented.facts.map((fact) => fact.id));
            const factOf = new Map([...memories].filter(([, id]) => listed.has(id)));
            // What the turn remembers, of its answer's facts: none where the write gate refuses it, the reason said; each published to the Space's
            // members, or kept to its asker -- by the conversation's choice, after an agent's text, or as an end user's --, the thread's mark the
            // one its write holds (`marked`), whatever its first statement read; never on the model's word.
            const owner = actor.kind === 'subject' ? { kind: 'subject' as const, id: actor.subject } : actor.owner;
            // An agent's text: a fragment an agent wrote that a masked completion's prompt of this turn held, its asker's own words aside
            // (answer/serve.ts); and this turn's, an agent's under a member's session, which the thread shows every later turn's model.
            const agentTurn = actor.kind === 'subject' && writing.speaker === 'agent';
            const remembered = (answer: ServedAnswer | null, marked: boolean) => {
                const facts = answer?.facts?.remembered ?? [];
                // This turn's own: an agent's text its model was shown, or its own words an agent's.
                const exposed = agentTurn || (answer?.offered === true && answer.agentText === true);
                const refusedBy = facts.length === 0 || memory.allowed ? null : memory.reason === 'space_rekeying' ? 'space_rekeying' : 'not_permitted';
                const kept: KeptFact[] = refusedBy !== null ? [] : facts.map((fact) => {
                    const why: KeptPrivate | null = spacePublicationFor({ projectId: project.id, clusterId: spaceId }, owner, fact.memoryId) === null ? 'end_user'
                        : conversation.private ? 'private' : marked || exposed ? 'agent_text' : null;
                    return { fact, published: why === null, why };
                });
                // Each fact not kept by its place: the masker's -- one its speaker did not say, offered her --, then every one the write gate refused.
                const notKept: FactNotKeptReply[] = [...(answer?.facts?.notKept ?? []), ...(refusedBy === null ? [] : facts.map((fact): FactNotKeptReply => ({ place: fact.place, why: refusedBy, text: fact.masked })))]
                    .sort((a, b) => a.place - b.place);
                return { exposed, kept, refusedBy, notKept };
            };
            // What its model proposes forgotten, as its asker asked, of what its thread or its rows showed it (proposedOf), once for each list of ids
            // its answer names; the turn deletes none, its asker's client deletes those she confirms (chatDeletionRoutes.ts, forgetFacts).
            const rights = turn.writeFacts.project;
            const administers = turn.caller.kind === 'subject' && rights !== null && (rights.subjectIsOwner || rights.subjectIsAdministrator);
            const proposals = new WeakMap<readonly string[], Proposal>();
            const proposalOf = (named: readonly string[] | undefined): Proposal => {
                if (named === undefined) return {};
                const proposal = proposals.get(named) ?? proposedOf(named, { facts: presented.facts, rows, factOf, owner, administers });
                proposals.set(named, proposal);
                return proposal;
            };
            // Each fact that names a memory it replaces says which and why, and, once written, whether its write bound it (`replacements`),
            // as the answer's row the statement writes says it (maskedIngest.ts, withReplacements).
            const memoryOf = (answer: ServedAnswer | null, marked: boolean, replacements: Readonly<Record<string, 'bound' | 'unbound'>> = {}): Readonly<Record<string, unknown>> => {
                const { kept, notKept } = remembered(answer, marked);
                return {
                    // Offered where a completion its model answered was: a turn released at its direct answer where its remember completion was.
                    offered: offered && answer?.offered === true, ...(conversation.offRecord ? { offRecord: true } : {}),
                    remembered: kept.map((k) => ({
                        memoryId: k.fact.memoryId, text: k.fact.masked, published: k.published, readers: k.published ? 'members' : 'you',
                        ...(k.why === null ? {} : { keptPrivate: k.why, ...(k.why === 'agent_text' ? { ifPublished: 'members' } : {}) }),
                        ...(k.fact.replaces === null ? {} : { replaces: { document: k.fact.replaces.document, because: k.fact.replaces.because } }),
                        ...(replacements[k.fact.memoryId] === undefined ? {} : { replacement: replacements[k.fact.memoryId] }),
                    })),
                    // The fact its asker's gesture published: its copy, read by the Space's members, and the private fact it publishes, with the
                    // memory that fact replaces and whether the copy's write bound it.
                    ...(masked.published === undefined || masked.published === null ? {} : {
                        publication: {
                            memoryId: masked.published.memoryId, from: header.pub!, text: masked.published.masked, readers: 'members',
                            ...(gesture === null || gesture.replaces === null ? {} : { replaces: { document: gesture.replaces.document, because: gesture.replaces.because } }),
                            ...(replacements[masked.published.memoryId] === undefined ? {} : { replacement: replacements[masked.published.memoryId] }),
                        },
                    }),
                    ...(notKept.length === 0 ? {} : { notKept }),
                    ...proposalOf(answer?.facts?.forget),
                };
            };
            // The rows the reply shows: those found, or those an answer in clear still reads. Its plaintext (replyText), what it remembered.
            const shownBy = (answer: ServedAnswer | null) => (answer?.rendering === undefined ? rows : stillRead(rows, answer.rendering));
            const composed = (answer: ServedAnswer | null, held: ClearMaterial | null, marked: boolean, replacements: Readonly<Record<string, 'bound' | 'unbound'>> = {}) => {
                const told = held === null ? presentation : exitsOf('clear', narrowedPolicy(read.policy, held.policy), SEALED_CLEAR, true).presentation;
                const data = shownBy(answer).map((row) => rowOf(row, null));
                return { told, data, plaintext: replyText(conversationId, message, data, told, answer?.member, memoryOf(answer, marked, replacements)) };
            };
            const answerRendering = (answer: ServedAnswer, second: NonNullable<ServedAnswer['rendering']>) =>
                answerRenderingOf(rows, 'released' in answer.member ? answer.member.released.restsOn : answer.member.restsOn, second, scope.clusterIds[0]!);
            // A release's audit line, and the plaintext its reply was sealed for before the write.
            const releasing: { line: string | undefined; sealed: string | undefined } = { line: undefined, sealed: undefined };
            let answered: ServedAnswer | null = null;
            if (want !== 'rows' && source !== null) {
                try {
                    answered = await serveAnswer({ ...options.answers, masker, embed: options.embed, embeddingModel: options.embeddingModel }, {
                        want, db, read: { reader, scope, filters: search.filters }, question, found: rows, classes, day: search.day, shownAs: factOf, source, project, roots: call.roots,
                        listsCatalog: lists,
                        knownIdentities: call.knownIdentities, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile, signal, timeLeft, now, marks: masked.marks,
                        ...(traceId === undefined ? {} : { traceId }), ...(lines === undefined ? {} : { lines }), ...(clear === null ? {} : { clear }),
                        thread: before,
                        ...(offered ? {
                            remember: {
                                epochKeys: turn.read.carried.epochKeys.map(wireOf), currentEpoch: masked.epoch, speaker: writing.speaker,
                                spoken: spokenOf(presented, writing.speaker), personal: write.tier3Tags.filter((mark) => mark.personal).map((mark) => mark.tag),
                            },
                        } : {}),
                        keep: { epochKeys: turn.read.carried.epochKeys.map(wireOf), currentEpoch: masked.epoch, answerId, owner: ownerOf(reader) },
                        completes: (answer) => {
                            const second = answer.rendering!;
                            releasing.line = second.material.released ?? undefined;
                            // A release's reply is sealed before the write, a step's facts as the mark its first statement read decides them; rendered
                            // again once the write decides otherwise, or a fact is kept after the release (below).
                            releasing.sealed = composed(answer, second.material, conversation.agentText).plaintext;
                            return { replyKey: read.replyKey, proof: call.proof, operationId: 'sendMessage', result: releasing.sealed, rendering: answerRendering(answer, second), handles: second.handles };
                        },
                    });
                } catch (error) {
                    return withReleased(answerFailure(error, now), releasing.line);
                }
                material = answered.rendering?.material ?? null;
            }
            const released = material?.released ?? undefined;
            // The turn's write: the turn's row and its answer's, and each fact kept as the masked ingest writes a memory, a deletion in the Space
            // met answering 503, nothing written. An answer its masking made longer than a thread holds -- a value its model wrote in clear
            // masked again under its tag -- is refused as the turn would be, before the write.
            if (answered !== null && !('released' in answered.member) && erasableLength(answered.member.text) > THREAD_TEXT_MOST) {
                return withReleased(readFailure(new MaskerRefused('content_too_long'), now), released);
            }
            // Each fact as the mark the first statement read decides it, and whether the mark the write holds keeps it private all the same: a mark
            // set is never cleared, so only a thread unmarked when read may be marked by then.
            const open = remembered(answered, conversation.agentText);
            const closed = conversation.agentText ? open : remembered(answered, true);
            const { exposed, kept } = open;
            // Each fact kept, and the gesture's copy, published, its source's speaker's, with the turn's zone, as the masked ingest writes a memory;
            // what each replaces written at the version shown -- a fact's where its model was shown the id it names (shownOf), a copy's where its
            // source's write bound one, at that version --, else none, which its reply and its row say not bound (`unbound`).
            const shown = shownOf(presented, rows, answered?.sources?.versions ?? []);
            const shownAt = (named: Replaces | null, version: number | undefined): Replaces | null => (named === null || version === undefined ? null
                : { document: named.document, because: named.because, version });
            const toWrite = [
                ...kept.map((k, at) => ({ fact: k.fact, published: k.published, speaker: writing.speaker, from: null, unlessMarked: k.published && !closed.kept[at]!.published,
                    named: k.fact.replaces, replaces: shownAt(k.fact.replaces, k.fact.replaces === null ? undefined : shown.get(k.fact.replaces.document)) })),
                ...(masked.published === undefined || masked.published === null ? []
                    : [{ fact: masked.published, published: true, speaker: gesture!.speaker, from: header.pub!, unlessMarked: false, named: gesture!.replaces,
                        replaces: shownAt(gesture!.replaces, gesture!.replaces?.version) }]),
            ];
            const unbound = Object.fromEntries(toWrite.flatMap((k) => (k.named !== null && k.replaces === null ? [[k.fact.memoryId, 'unbound' as const]] : [])));
            const facts: FactWrite[] = [];
            for (const k of toWrite) {
                const reading = readIngestBody(maskedIngestBody({
                    ...k.fact, request: { memoryId: k.fact.memoryId, speaker: k.speaker, source: 'said', ...(k.published ? { publishToSpace: true as const } : {}) },
                }), true);
                if (!reading.ok) return withReleased(internal({ failure: 'fact_unreadable' }), released);
                const f = reading.sealed.fingerprint;
                facts.push({
                    memoryId: k.fact.memoryId, body: reading.job, sealed: { ...reading.sealed, fingerprint: actor.kind === 'api_key' ? fingerprintUnder(f, actor.owner) : f },
                    jobId: mintIngestJobId(), idempotencyKeyDigest: createHash('sha256').update(`${turn.keyDigest}/${k.fact.memoryId}`).digest('hex'),
                    unlessMarked: k.unlessMarked, publishedFrom: k.from, speaker: k.speaker, replaces: k.replaces,
                });
            }
            // A turn of rows keeps on its own row what its reply says it remembered, which no answer's row holds: a gesture's publication.
            const rowsMemory = answered === null ? { memory: memoryOf(null, conversation.agentText, unbound) } : null;
            const turnTags = identityTags(rowsMemory === null ? write.masked : `${write.masked} ${JSON.stringify(rowsMemory)}`);
            let written: Awaited<ReturnType<typeof writeTurnAdmitted>>;
            try {
                written = await writeTurnAdmitted(db, {
                    projectId: project.id, clusterId: spaceId, conversationId, actor, reader, administered: administersProject(turn.writeFacts, actor.kind), keyDigest: turn.keyDigest,
                    replacedIn: scope.clusterIds,
                    speaker: writing.speaker, ...(writing.zone === undefined ? {} : { zone: writing.zone }), epoch: masked.epoch,
                    erasureMark: turn.read.carried.erasureMark, deletionCounter: turn.read.deletionCounter, stamps: answered?.stamps ?? {}, generation: want === 'rows' ? null : conversation.generation,
                    agentText: exposed, facts,
                    projectIncarnationId: project.incarnation, registryGeneration: call.registryGeneration, receiptTicket: turn.read.ticket, at: new Date(now()),
                    turn: {
                        role: 'turn', familyId: message, text: write.masked, entries: [...write.vocabulary.entries, ...write.uncountedEntries], tags: turnTags, erasureKeys: write.erasureKeys,
                        pieceKeys: write.pieceKeys, namespace: write.namespace, maskedBy: masked.maskedBy, dictionary: write.dictionary, values: write.values, identities: write.identities,
                        mentionLookup: personsPairs(write), valueSubjects: writtenAttribution(write.masked, identityTags(write.masked), write.tier3Tags).valueSubjects,
                        fingerprint: masked.fingerprint, shown: shownBy(answered).map(keptRowOf),
                        ...(rowsMemory === null ? {} : { answer: rowsMemory }),
                    },
                    answer: answered === null ? null : answerMessage(answered, answerId, memoryOf(answered, conversation.agentText, unbound), write.namespace,
                        presented.facts.map((fact) => fact.id)),
                    ...(answered !== null && facts.some((f) => f.unlessMarked) ? {
                        markedAnswer: answerKept(answered, memoryOf(answered, true, unbound)),
                    } : {}),
                });
            } catch (error) {
                // A deletion holding the Space's counter or a version the answer rests on: refused at once, the whole turn to be asked again.
                if (error instanceof MaskedEnqueueFailure && error.code === '55P03') return withReleased(unavailable({ failure: 'deletion_meanwhile' }), released);
                return withReleased(error instanceof MaskedEnqueueFailure ? statementFailure('ConversationStoreFailure', error.code) : thrown(error), released);
            }
            if (!written.ok) {
                const answer = writeRefused(written);
                return withReleased(answer, released);
            }
            // The reply says what the write wrote: its facts' readers by the thread's mark it held, and what each fact's replacement bound.
            const { told, data, plaintext } = composed(answered, material, written.marked, { ...unbound, ...written.replacements });
            let rendered: ReplyRenderAnswer | null = answered?.released !== undefined && 'rendered' in answered.released ? answered.released.rendered : null;
            let renderings = 0;
            // A released answer whose reply, sealed by its release, says otherwise than the write wrote -- a fact kept after the release, a fact's
            // readers the thread's mark moved --: rendered again under its continuation, the answer its thread keeps opened under its epoch's keys.
            const thread: KeptReleased | null = rendered !== null && plaintext !== releasing.sealed && answered?.kept !== undefined
                ? { answer: answerId, blob: answered.kept.blob, message: header.msg!, owner: ownerOf(reader), families: answered.releasedFamilies ?? [] } : null;
            if (thread !== null || (rendered === null && material !== null && told.effective === SEALED_CLEAR)) {
                const budget = Math.floor(timeLeft() - AFTER_THE_RENDERING_MS);
                if (budget < 1) return withReleased(maskerDeadline('deadline_passed'), released);
                const second = answered?.rendering;
                const rendering = second === undefined || answered === null ? renderingOf(rows as readonly FoundInClear[], material!) : answerRendering(answered, second);
                const epoch = turn.read.carried.epochKeys.map(wireOf).filter((w) => !rendering.wraps.some((held) => held.kid === w.kid && held.counter === w.counter && held.space === w.space));
                renderings = 1;
                try {
                    rendered = await masker.replyRender({
                        continuation: question.continuation, replyKey: read.replyKey, proof: call.proof, operationId: 'sendMessage', result: plaintext,
                        rendering: thread === null ? rendering : { ...rendering, wraps: [...rendering.wraps, ...epoch] },
                        ...(second === undefined ? {} : { handles: second.handles }), ...(thread === null ? {} : { kept: thread }),
                    }, signal, traceId, budget);
                } catch (error) {
                    return withReleased(readFailure(error, now, writtenAlready), released);
                }
            }
            const reply = read.reply(plaintext);
            return {
                status: 200, headers: { 'cache-control': 'no-store' }, body: rendered === null ? { reply } : { reply, rendered },
                outcome: {
                    rows: data.length, ...('degradedReason' in told ? { degraded: told.degradedReason } : {}),
                    ...(answered === null ? { maskerCalls: 1 + renderings } : countsOf(answered, 1 + renderings)),
                    ...(released === undefined ? {} : { released }),
                },
            };
        },
    });
}

/**
 * The masker's absence once the turn stands written: `unavailable`, whose next step is a written turn's, the same key the same turn, since
 * `masker_unavailable` says that nothing was; the line keeps the cause.
 */
const writtenAlready = (refusal: string): RouteAnswer => unavailable({ refusal });

/** A turn's reply's plaintext, as the search composes its own (searchRoute.ts): its conversation and turn, its rows, its answer, what it remembered. */
function replyText(conversationId: string, message: string, data: readonly unknown[], presentation: unknown, answer: unknown, memory: unknown): string {
    return JSON.stringify({ conversationId, message, data, partial: false, presentation, ...(answer === undefined ? {} : { answer }), memory });
}

/** A turn asked again, as the route hands it on: the masker, the request's read and header, the turn its operation wrote, the request's time. */
type Replay = {
    readonly masker: Pick<MaskerChannel, 'turnFingerprint' | 'replyRender'>; readonly read: EnteredRead; readonly header: EnvelopeHeader; readonly again: OperationRow;
    readonly signal: AbortSignal; readonly traceId?: string; readonly timeLeft: () => number; readonly now: () => number;
};

/**
 * A turn asked again under its key: its F, the masker's, compared with its row's, another request 422; else its first outcome -- the rows its
 * reply showed, read again in its first statement and decided by the kernel now, its answer and what it remembered --, in clear rendered by
 * what its first send's statement after its model read, read again of what its rows keep (replayNames), its audit line written.
 */
async function replayed({ masker, read, header, again, signal, traceId, timeLeft, now }: Replay): Promise<RouteAnswer> {
    const { call } = read;
    let asked: TurnFingerprintAnswer;
    try {
        asked = await masker.turnFingerprint({ envelope: call.envelope, proof: call.proof, context: call.context, roots: call.roots }, signal, traceId, read.budgetMs);
    } catch (error) {
        return readFailure(error, now, writtenAlready);
    }
    if (asked.fingerprint !== again.fingerprint) return refused('idempotency_key_reused');
    const decided = read.spacesOf([header.csp!]);
    if (!decided.admitted) return decided.answer;
    const { member, memory } = again.answer as { readonly member?: ServedAnswer['member']; readonly memory: unknown };
    // Its answer retired since, a source it rested on deleted (derivedAnswers.ts): nothing of it is answered again.
    if (again.answerId !== null && member === undefined) return refused('answer_retired');
    // A released answer opened from what its thread kept; one a person's erasure cleared presented masked, as a reply its masker cannot render is.
    const presentation = member !== undefined && 'released' in member && again.released === null
        ? exitsOf(asked.presentation.requested === SEALED_CLEAR ? 'clear' : 'masked', read.policy, SEALED_CLEAR, false).presentation : asked.presentation;
    const store = { reader: read.reader, scope: decided.scope };
    const shown = dayOrdersAmong(allowedFound(again.rows, store));
    let rows = shown;
    let told = presentation;
    let rendering: Pick<ReplyToRender, 'rendering' | 'handles'> & { readonly kept?: KeptReleased } | null = null;
    if (presentation.effective === SEALED_CLEAR) {
        const clear = {
            subject: read.recipient.subject, recipient: read.recipient.via, want: header.want!, clear: EXIT_FAMILIES.filter((family) => presentation.families[family].exit === 'on_request'),
            at: now(),
        };
        let second: Awaited<ReturnType<typeof readAnswerMaterial>>;
        try {
            second = await readAnswerMaterial(read.db, store, replayNames(again, member ?? null), clear);
        } catch (error) {
            return readFailure(error, now);
        }
        rows = stillRead(shown, second);
        const policy = narrowedPolicy(read.policy, second.material.policy);
        const exits = exitsOf('clear', policy, SEALED_CLEAR, true).presentation;
        // A released answer opened from what its thread kept only where the levels read again still let it out (releasedOpens); else presented
        // masked, as one a person's erasure cleared is.
        const shut = member !== undefined && 'released' in member && !releasedOpens(again.answer, exits, policy);
        told = shut ? exitsOf(asked.presentation.requested === SEALED_CLEAR ? 'clear' : 'masked', policy, SEALED_CLEAR, false).presentation : exits;
        if (shut) {
            // Nothing rendered: the reply as its masked presentation holds it.
        } else if (exits.effective === SEALED_CLEAR && member === undefined) {
            const clearOf = (documentId: string, ordinal: number) => second.passages.get(`${documentId} ${ordinal}`)?.clear === true;
            const besideOf = (b: (typeof rows)[number]['beside'][number]) => (b.record === null ? undefined : second.beside.get(`${b.clusterId} ${b.record}`));
            const inClear = rows.map((row): FoundInClear => ({ ...row, clear: clearOf(row.documentId, row.ordinal),
                displaced: row.displaced === null ? null : { ...row.displaced, nowClear: clearOf(row.displaced.by, row.displaced.nowOrdinal) },
                beside: row.beside.map((b) => ({ ...b, clear: besideOf(b)?.clear === true, writing: besideOf(b)?.writing ?? null, pageWriting: besideOf(b)?.pageWriting ?? null })) }));
            rendering = { rendering: renderingOf(inClear, second.material) };
        } else if (exits.effective === SEALED_CLEAR && member !== undefined) {
            const kept = again.results ?? [];
            const results = kept.flatMap(({ writes: _w, documents: _d, ...result }) => (second.handed.has(result.handle) ? [result] : []));
            const handles = kept.map(({ handle, kind, of }) => ({ handle, kind, of }));
            const restsOn = 'released' in member ? member.released.restsOn : member.restsOn;
            rendering = {
                rendering: answerRenderingOf(rows, restsOn, { ...second, results, handles, ...(call.roots.length === 0 ? {} : { roots: call.roots }) }, header.csp!,
                    restedOnOfRow(again.answer)), handles,
                ...('released' in member ? {
                    kept: {
                        answer: again.answerId!, blob: Buffer.from(again.released!, 'hex').toString('base64url'), message: header.msg!, owner: ownerOf(read.reader),
                        families: releasedFamiliesOfRow(again.answer),
                    },
                } : {}),
            };
        }
    }
    const data = rows.map((row) => rowOf(row, null));
    const plaintext = replyText(header.conv!, header.msg!, data, told, member, memory);
    let rendered: ReplyRenderAnswer | null = null;
    if (rendering !== null) {
        const budget = Math.floor(timeLeft() - AFTER_THE_RENDERING_MS);
        if (budget < 1) return maskerDeadline('deadline_passed');
        try {
            rendered = await masker.replyRender({
                envelope: call.envelope, context: call.context, replyKey: read.replyKey, proof: call.proof, operationId: 'sendMessage', result: plaintext, ...rendering,
            }, signal, traceId, budget);
        } catch (error) {
            return readFailure(error, now, writtenAlready);
        }
    }
    return {
        status: 200, headers: { 'cache-control': 'no-store' }, body: rendered === null ? { reply: read.reply(plaintext) } : { reply: read.reply(plaintext), rendered },
        outcome: { repeated: true, rows: data.length, maskerCalls: rendered === null ? 1 : 2, ...('degradedReason' in told ? { degraded: told.degradedReason } : {}) },
    };
}

/**
 * Whether a released answer a thread kept opens in clear: where the levels read again still let out, and still release, every family its
 * release showed in clear (`answer`, what its row keeps of its reply); a turn asked again's and a history's one rule.
 */
export function releasedOpens(answer: unknown, exits: SealedPresentation, policy: ExitPolicy): boolean {
    const families = releasedFamiliesOfRow(answer);
    return families.length > 0 && 'families' in exits && families.every((family) => exits.families[family].exit === 'on_request' && policy.released.includes(family));
}

/** What each row an answer rests on rested on, as its row keeps it beside its reply (ServedAnswer, restedOn); none for an answer kept with none. */
const restedOnOfRow = (answer: unknown): readonly RestedOn[] => (answer as { readonly restedOn?: readonly RestedOn[] } | null)?.restedOn ?? [];

/** The families a released answer's release showed, as its row keeps them beside its reply (ServedAnswer, releasedFamilies); none for another. */
const releasedFamiliesOfRow = (answer: unknown): readonly ExitFamily[] => (answer as { readonly releasedFamilies?: readonly ExitFamily[] } | null)?.releasedFamilies ?? [];

/**
 * The places in their days of the rows the kernel kept of those a statement ranked (passageSearch.ts, shownRowsColumn), ranked again among
 * them alone, as a statement that read those alone ranks them: each day's places read over the whole set, dense again.
 */
function dayOrdersAmong<T extends { readonly versionAt: string | null; readonly dayOrder: number | null }>(rows: readonly T[]): T[] {
    const days = new Map<string, Set<number>>();
    const dayOf = (row: T) => row.versionAt!.slice(0, 10);
    for (const row of rows) if (row.versionAt !== null && row.dayOrder !== null) days.set(dayOf(row), (days.get(dayOf(row)) ?? new Set()).add(row.dayOrder));
    const ranked = new Map([...days].map(([day, orders]) => [day, [...orders].sort((a, b) => a - b)]));
    return rows.map((row) => (row.versionAt === null || row.dayOrder === null ? row : { ...row, dayOrder: ranked.get(dayOf(row))!.indexOf(row.dayOrder) + 1 }));
}

/**
 * What a turn asked again in clear reads, as its first send's statement after its model or before its release did, of what its rows keep:
 * the rows its reply showed; the rows an answer, or a released one's candidates, rest on and what each rested on, the writes their text names
 * and its own, its results with what each read, its cards; each document's version its reads saw at one alone, a turn of rows's rows' own.
 */
export function replayNames(again: OperationRow, member: ServedAnswer['member'] | null): AnswerNames {
    // Each row shown, the copies its fold kept and the passage of each link of what displaced it, each at the version shown; the documents
    // of what stood beside its statement, each at the version shown; the records that closed a link or stood beside it; and those beside
    // it again, for the write each value is rendered by.
    const shownAt = again.shown.flatMap(([documentId, ordinal, version, , alsoSaid, displaced]) => [[documentId, ordinal, version] as const,
        ...(alsoSaid ?? []).map(([copy, at, of]) => [copy, at, of] as const),
        ...keptLinks(displaced ?? null).map(([by, of, at]) => [by, at, of] as const)]);
    const shown = shownAt.map(([documentId, ordinal]) => ({ documentId, ordinal }));
    const beside = again.shown.flatMap((row) => (row[6] ?? []).map(([, , documentId, , , version]): ReadDocument => [documentId, version]));
    const records = again.shown.flatMap((row) => (row[6] ?? []).flatMap(([, , , spaceId, recordId]) => (spaceId === null || recordId === null ? [] : [{ spaceId, recordId }])));
    const supports = again.shown.flatMap((row) => [...keptLinks(row[5] ?? null).flatMap(([, , , , record]) => (record === null ? [] : [record])),
        ...(row[6] ?? []).flatMap(([, , , space, record]) => (space === null || record === null ? [] : [[space, record] as const]))]);
    const seen = new SeenVersions();
    const written = identitiesOf(JSON.stringify([again.rows, again.answer]));
    if (member === null) {
        seen.saw(shownAt.map(([documentId, , version]) => [documentId, version] as const));
        return { shown, restsOn: [], namespaces: [], cards: [], identities: [], written, results: [], documents: beside, supports, versions: seen.stable, beside: records };
    }
    seen.saw((again.versions ?? []).map((at) => [at.slice(0, at.lastIndexOf(':')), Number(at.slice(at.lastIndexOf(':') + 1))] as const));
    const [restsOn, text] = 'released' in member ? [member.released.restsOn, member.released.tags.join(' ')] : [member.restsOn, member.text];
    // What each row it rests on rested on, as its thread keeps it: read again, each at the version its reads saw.
    const rested = restedOnOfRow(again.answer).flatMap(([, support]) => support);
    return {
        shown: [...shown, ...rested.flatMap((s) => (s.kind === 'passage' ? [{ documentId: s.documentId, ordinal: s.ordinal }] : []))], restsOn,
        ...namedBy(text, again.namespace), written, own: [again.namespace],
        results: (again.results ?? []).map(({ handle, writes, documents }) => ({ handle, writes, documents })),
        documents: [...beside, ...restedOnOfRow(again.answer).flatMap(([, , documents]) => documents)],
        supports: [...supports, ...rested.flatMap((s) => (s.kind === 'record' ? [[s.clusterId, s.memoryId] as const] : []))], versions: seen.stable, beside: records,
    };
}

/**
 * An answer's row as its thread keeps it, under the id a released answer is sealed with: a masked answer's text as its completion masked it,
 * its values the turn's write's and its sources'; a released answer's note and its answer sealed (serve.ts holds a chat's release to keep
 * it), with the erasure keys of the names it was shown and their tags; and the results its handles name, as the masker sealed them.
 */
function answerMessage(answered: ServedAnswer, answerId: string, memory: Readonly<Record<string, unknown>>, turnNamespace: string, listed: readonly string[]): ThreadMessage {
    const { member, handled, kept } = answered;
    const answer = answerKept(answered, memory);
    // Its sources, as a derived write names its own: its turn's write, which its question is, the writes its completions were shown, the versions its reads
    // saw of what they were shown, then those its replies alone showed words of or counted a line of (answerKept counts the first), and the facts its
    // thread listed its completions, by their ids, which a fact's deletion finds it by before any stage of the fact ran.
    const sources = {
        writes: [...new Set([turnNamespace, ...(answered.sources?.writes ?? [])])].sort(), versions: [...answered.sources?.versions ?? [], ...answered.sources?.shown ?? []], facts: [...new Set(listed)].sort(),
        types: answered.sources?.types ?? [],
    };
    // Its tags, as an erasure finds it: every identity its text and what it keeps name, the facts' texts and an agent's calls among them.
    const tags = (text: string) => identityTags(`${text} ${JSON.stringify(answer)}`);
    const common = { role: 'answer' as const, familyId: answerId, entries: [], pieceKeys: [], answer, sources, ...(handled === undefined ? {} : { results: handled }) };
    if (!('released' in member)) return { ...common, text: member.text, tags: tags(member.text), erasureKeys: [] };
    return { ...common, text: RELEASED_NOTE, tags: tags(RELEASED_NOTE), erasureKeys: kept!.erasureKeys, released: kept!.blob };
}

/**
 * An answer as its thread keeps it, what a replay answers and renders by: its member, what its turn remembered, the families its release
 * showed, and what each row it rests on rested on (restedOnOfRow); and, where its row keeps more versions than its reads saw, how many of them, the
 * first, those are, which alone a replay reads by (conversationTurns.ts, versionsSeen).
 */
const answerKept = (answered: ServedAnswer, memory: Readonly<Record<string, unknown>>) => ({
    member: answered.member, memory, ...(answered.releasedFamilies === undefined ? {} : { releasedFamilies: answered.releasedFamilies }),
    ...(answered.restedOn === undefined ? {} : { restedOn: answered.restedOn }),
    ...(answered.sources === undefined || answered.sources.shown.length === 0 ? {} : { versionsSeen: answered.sources.versions.length }),
});

/** A turn's write that wrote nothing, as the route answers it: what a retry may answer 503, the rest by its code. */
function writeRefused(written: Extract<Awaited<ReturnType<typeof writeTurnAdmitted>>, { readonly ok: false }>): RouteAnswer {
    switch (written.refusal) {
        case 'no_live_key': case 'no_live_session': return { ...refused('unauthorized'), outcome: { failure: written.refusal } };
        case 'no_space': return refused('space_not_found');
        case 'no_conversation': return refused('conversation_not_found');
        case 'entity_collision': return refused('entity_collision');
        // Another turn of its operation or under its id committed between its first statement and its write, which its first statement refuses
        // or answers as stored: asked again, it answers as that statement says, the winner's turn as stored where it is its own.
        case 'operation_taken': case 'message_taken': return unavailable({ failure: 'turn_meanwhile' });
        // What the turn read may be gone, or sealed under an epoch past: the whole turn asked again answers.
        case 'mark_moved': return unavailable({ failure: 'erasure_meanwhile' });
        case 'deletion_meanwhile': return unavailable({ failure: 'deletion_meanwhile' });
        case 'stale_epoch': return unavailable({ failure: 'stale_epoch' });
        case 'no_receipt_ticket': return internal({ failure: 'no_receipt_ticket' });
        // A refusal only a fact's write comes to takes the turn's back: a defect, its fact's id and key the turn's own.
        case 'fact_refused': return internal({ failure: 'fact_refused' });
        case 'tier3_namespace_taken': return internal({ failure: 'tier3_namespace_taken' });
    }
}

/** The history's route runs with a sealed read's entry and the masker's rendering alone. */
export type HistoryRouteOptions = Omit<TurnRouteOptions, 'masker' | 'embed' | 'embeddingModel' | 'answers'> & { readonly masker: Pick<MaskerChannel, 'replyRender'> };

/** What an answer of a history's page names for its rendering, as a turn asked again does (replayNames): its turn's write and rows its own. */
function historyNames(row: HistoryRow): AnswerNames {
    const member = (row.answer as { readonly member: ServedAnswer['member'] }).member;
    return replayNames({ shown: row.turnShown ?? [], versions: row.versions ?? [], results: row.results ?? null, namespace: row.turnNamespace ?? '', answer: row.answer } as unknown as OperationRow,
        member);
}

/**
 * An answer of a history's page as its one statement read it, narrowed to what it read itself, as a turn asked again reads it alone: the
 * rows of the versions it saw and their writings, a document's brief it rests on among them, its turn's and the ones its text names, its
 * results handed on, the card tags of its text the rows its reply showed or it rests on hold at the versions it saw.
 */
function historyAnswer(row: HistoryRow, names: AnswerNames, read: Awaited<ReturnType<typeof readAnswerMaterial>>, roots: readonly WireWrap[],
    pageOwn: ReadonlySet<string>, owner: string): HistoryMessageRendering {
    const member = (row.answer as { readonly member: ServedAnswer['member'] }).member;
    const saw = new Map(names.versions);
    const passages = new Map([...read.passages].filter(([key, p]) => saw.get(key.slice(0, key.indexOf(' '))) === p.version));
    const briefs = new Map([...read.briefs].filter(([documentId, b]) => saw.get(documentId) === b.version));
    // A document's brief keyed as its unit is, its document's place 0.
    const own = new Set([...names.shown.map((r) => `${r.documentId} ${r.ordinal}`), ...names.restsOn.flatMap((r) => ('ordinal' in r ? [`${r.documentId} ${r.ordinal}`]
        : 'line' in r ? [read.lines.get(`${r.documentId} ${r.table} ${r.line}`) ?? ''] : 'recordId' in r ? [`${r.spaceId} ${r.recordId}`]
            : 'step' in r || 'typeId' in r ? [] : [`${r.documentId} 0`]))]);
    // A card its text names, held by a row of its own: a record it rests on, or a passage at the version it saw, never another answer's.
    const cards = names.cards.filter((tag) => (read.cardRows.get(tag) ?? []).some((held) => own.has(held.key)
        && (held.kind === 'record' || saw.get(held.key.slice(0, held.key.indexOf(' '))) === held.version)));
    // Its writings: its rows' of the versions it saw, its records' and the briefs' of the documents it rests on, those of the records its rows
    // rested on whose names it gives, those its text names a row witnesses -- no other turn's write the page reads, on its page or before it,
    // which no row witnesses, as a turn asked again reads it alone -- and its turn's, each one the statement read.
    const rested = names.restsOn.flatMap((r) => ('recordId' in r ? [read.records.get(`${r.spaceId} ${r.recordId}`)?.writing ?? null]
        : 'ordinal' in r || 'line' in r || 'step' in r || 'typeId' in r ? [] : [briefs.get(r.documentId)?.writing ?? null]));
    const beneath = (names.supports ?? []).map(([space, record]) => read.beside.get(`${space} ${record}`)?.writing ?? null);
    const writings = new Set([...[...own].flatMap((key) => { const p = passages.get(key); return p === undefined ? [] : [p.text, p.brief]; }), ...rested, ...beneath,
        ...names.namespaces.filter((ns) => !pageOwn.has(ns)), ...(names.own ?? [])].filter((ns): ns is string => ns !== null && read.material.writings.some((w) => w.namespace === ns)));
    const kept = row.results ?? [];
    const results = kept.flatMap(({ writes: _w, documents: _d, ...result }) => (read.handed.has(result.handle) ? [result] : []));
    const handles = kept.map(({ handle, kind, of }) => ({ handle, kind, of }));
    const restsOn = 'released' in member ? member.released.restsOn : member.restsOn;
    const answer = answerMemberOf(restsOn, { ...read, passages, briefs, cards, results, ...(roots.length === 0 ? {} : { roots }) }, restedOnOfRow(row.answer));
    const blob = row.blob ?? null;
    return {
        answer, writings: [...writings], handles,
        ...('released' in member && blob !== null ? {
            kept: { answer: row.familyId!, blob: Buffer.from(blob, 'hex').toString('base64url'), message: row.turnMessage!, owner, families: releasedFamiliesOfRow(row.answer) },
        } : {}),
    };
}

// readHistory: a page of the thread under a history's envelope, read held to its author in the sealed entry's statement; masked, encrypted
// for the reply key, no masker call. In clear, as a turn asked again: ONE statement more reads what each message names, the levels and the
// audit line (collection history), and ONE reply.render renders a turn by its write, an answer by what it rests on and its kept results,
// a released answer opened where the levels still let out every family it showed, else its note alone.
export function createHistoryRoute(options: HistoryRouteOptions): Handler {
    const { masker } = options;
    const now = options.now ?? Date.now;
    const entry = createSealedRead(options, { operation: 'history', operationId: HISTORY_RENDERED, masks: false, catalog: false, callsNoModel: true });
    return Object.freeze({
        ...entry.door,
        async handle(request): Promise<RouteAnswer> {
            const { signal, traceId, timeLeft } = request;
            const entered = await entry.enter(request);
            if (!entered.ok) return entered.answer;
            const { read } = entered;
            if (read.history === null) return internal({ failure: 'no_history_read' });
            const { header, read: page } = read.history;
            // Another's conversation reads as none: its author's alone.
            if (!page.mine) return refused('conversation_not_found');
            const decided = read.spacesOf([header.csp!]);
            if (!decided.admitted) return decided.answer;
            const asked = exitsOf(header.consent?.mode === 'clear' ? 'clear' : 'masked', read.policy, SEALED_CLEAR, true).presentation;
            // An answer resting on a version of the catalog shown to a reader who may list it alone, as listTypes' gate reads it (mayListCatalog).
            const lists = mayListCatalog(read.history.caller);
            const masked = (told: SealedPresentation): RouteAnswer => ({
                status: 200, headers: { 'cache-control': 'no-store' }, outcome: { rows: page.messages.length, maskerCalls: 0, ...('degradedReason' in told ? { degraded: told.degradedReason } : {}) },
                body: { reply: read.reply(JSON.stringify({ ...pageOf(page, page.messages.map((row) => pageMessage(row, false, lists))), presentation: told })) },
            });
            if (asked.effective !== SEALED_CLEAR) return masked(asked);
            // Each answer's names, as a turn asked again names its own: its turn's write and the rows its reply showed; each turn's write its own.
            const turns = page.messages.flatMap((row) => (row.role === 'turn' ? [row.namespace ?? null] : []));
            const answers = new Map(page.messages.flatMap((row) => (row.role === 'answer' && row.answer !== null && 'member' in row.answer && (lists || !unlistable(row))
                ? [[row.position, historyNames(row)] as const] : [])));
            const all = [...answers.values()];
            const pageOwn = new Set([...turns, ...all.flatMap((n) => n.own ?? [])].filter((ns): ns is string => ns !== null && ns !== ''));
            // Its turns' words and its released answers, which its caller sends not again as a turn asked again does, the clear's where its reader
            // reads its conversations' words in clear (ownWordsOf).
            const ownWords = ownWordsOf(read.reader, decided.scope.clusterIds);
            const shown = [...new Map(all.flatMap((n) => n.shown).map((r) => [`${r.documentId} ${r.ordinal}`, r])).values()];
            const names: AnswerNames = {
                shown, restsOn: all.flatMap((n) => n.restsOn), namespaces: [...new Set(all.flatMap((n) => n.namespaces))], cards: [...new Set(all.flatMap((n) => n.cards))],
                identities: [...new Set(all.flatMap((n) => n.identities))], written: identitiesOf(JSON.stringify(page.messages)),
                results: all.flatMap((n) => n.results), documents: all.flatMap((n) => n.documents), supports: all.flatMap((n) => n.supports ?? []),
                versions: all.flatMap((n) => n.versions), own: ownWords ? [...pageOwn] : [], served: page.messages.length,
            };
            const clear = {
                subject: read.recipient.subject, recipient: read.recipient.via, want: 'history' as const, at: now(),
                clear: EXIT_FAMILIES.filter((family) => asked.families[family].exit === 'on_request'),
            };
            let second: Awaited<ReturnType<typeof readAnswerMaterial>>;
            try {
                second = await readAnswerMaterial(read.db, { reader: read.reader, scope: decided.scope }, names, clear);
            } catch (error) {
                return readFailure(error, now);
            }
            const policy = narrowedPolicy(read.policy, second.material.policy);
            const exits = exitsOf('clear', policy, SEALED_CLEAR, true).presentation;
            if (exits.effective !== SEALED_CLEAR) return withReleased(masked(exits), second.material.released ?? undefined);
            // Each message as its page shows it, a released answer opened where its levels still let it out and its thread still keeps it.
            const opens = (row: HistoryRow) => ownWords && row.answer !== null && 'member' in row.answer && 'released' in (row.answer.member as object)
                && row.blob !== null && row.blob !== undefined && releasedOpens(row.answer, exits, policy);
            const messages = page.messages.map((row) => pageMessage(row, opens(row), lists));
            const plaintext = JSON.stringify({ ...pageOf(page, messages), presentation: exits });
            const roots = read.call.roots;
            const space = header.csp!;
            const rendered = page.messages.map((row, at): HistoryMessageRendering => {
                if (!('answer' in messages[at]!)) {
                    const written = row.role === 'turn' && row.namespace !== undefined && row.namespace !== null && second.material.writings.some((w) => w.namespace === row.namespace);
                    return { text: written ? row.namespace! : null };
                }
                return historyAnswer(row, answers.get(row.position)!, second, roots, pageOwn, ownerOf(read.reader));
            });
            const material = materialFor(second.material, new Set(second.material.writings.map((w) => w.namespace)));
            const epochs = new Set(rendered.flatMap((m) => ('answer' in m
                ? [...m.answer.results.map((r) => blobEpochOf(Buffer.from(r.sealed, 'base64url'))), ...(m.kept === undefined ? [] : [blobEpochOf(Buffer.from(m.kept.blob, 'base64url'))])] : [])));
            const wraps = [...material.wraps, ...second.material.wraps.filter((w) => w.space === space && epochs.has(w.counter) && !material.wraps.includes(w))];
            const budget = Math.floor(timeLeft() - AFTER_THE_RENDERING_MS);
            if (budget < 1) return withReleased(maskerDeadline('deadline_passed'), second.material.released ?? undefined);
            let answer: ReplyRenderAnswer;
            try {
                answer = await masker.replyRender({
                    envelope: read.call.envelope, context: read.call.context, replyKey: read.replyKey, proof: read.call.proof, operationId: HISTORY_RENDERED, result: plaintext,
                    rendering: { policy: second.material.policy, writings: material.writings, wraps, names: material.names, released: second.material.released, messages: rendered },
                }, signal, traceId, budget);
            } catch (error) {
                return withReleased(readFailure(error, now), second.material.released ?? undefined);
            }
            return {
                status: 200, headers: { 'cache-control': 'no-store' }, body: { reply: read.reply(plaintext), rendered: answer },
                outcome: { rows: page.messages.length, maskerCalls: 1, ...(second.material.released === null ? {} : { released: second.material.released }) },
            };
        },
    });
}
