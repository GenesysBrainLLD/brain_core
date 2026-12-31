// What a right that was never given, or that ended, keeps from its credential, asked whole and not by one operation for all: the memory's
// operations in a Space, by what a key must be given to ask each, and the administration's, its reads and its writes. Each is asked with
// inputs its schema takes, of things the run made where it has made them, so that a refusal is of the right alone. What a write names the
// run needs no more, but the project itself, deleted last: one wrongly taken is told by its name, and not by a run it ended.

import { PROBLEMS, type Credential } from '../../../packages/sdk/src/index.ts';
import { check, type Check } from '../checks.ts';
import type { Json } from '../contracts.ts';
import { Reached, SdkDoor } from '../doors.ts';
import { ENGLISH } from '../material.ts';
import type { Rehearsal } from '../rehearsal.ts';

/** An operation, and what it is asked with. */
export type Call = readonly [operation: string, input: Json];

/** What an operation is asked with, in a Space by its id. */
type Inputs = (r: Rehearsal, spaceId: string) => Json;

/** An id of the run's, by its name; or one of its form that nothing has, where the run made none yet. */
const idOf = (r: Rehearsal, name: string, form: string, digits = 24): string => r.made.ids[name] ?? `${form}_${'0'.repeat(digits)}`;

const NOTE = 'A note whose writer has no right to write it.';
const [IDENTITY, OTHER] = ['0'.repeat(16), '1'.repeat(16)];

const ofTheConversation = (r: Rehearsal, spaceId: string): Json => ({ spaceId, conversationId: idOf(r, 'conversation', 'conv') });
const ofItsTurn = (r: Rehearsal, spaceId: string): Json => ({ ...ofTheConversation(r, spaceId), messageId: r.made.ids.turn ?? '0'.repeat(32) });

/** The memory's operations in a Space, by the operation a key is given that lets it ask them. */
const MEMORY = {
    ingest: { ingestMemory: (_r, spaceId) => ({ spaceId, content: NOTE, publishToSpace: true }) },
    search: {
        search: (_r, spaceId) => ({ spaces: [spaceId], question: ENGLISH.question }),
        readChanges: (_r, spaceId) => ({ spaces: [spaceId] }),
        toolEntity: (_r, spaceId) => ({ spaces: [spaceId], tag: ENGLISH.answer }),
        toolPrivate: (_r, spaceId) => ({ spaces: [spaceId], steps: [{ op: 'sum', values: ['1', '2'] }] }),
        toolRead: (r, spaceId) => ({ spaces: [spaceId], doc: idOf(r, 'beforeNote', 'doc', 32), page: 1 }),
        toolRecordSearch: (_r, spaceId) => ({ spaces: [spaceId], query: ENGLISH.question }),
        toolRecords: (_r, spaceId) => ({ spaces: [spaceId], type: 'parcel' }),
        toolUnitHistory: (_r, spaceId) => ({ spaces: [spaceId], record: [spaceId, '0'.repeat(32)] }),
    },
    chat: {
        createConversation: (_r, spaceId) => ({ spaceId }),
        sendMessage: (r, spaceId) => ({ ...ofTheConversation(r, spaceId), text: ENGLISH.question, want: 'rows' }),
        forgetFacts: (r, spaceId) => ({ ...ofItsTurn(r, spaceId), ids: [idOf(r, 'fact', 'doc', 32)] }),
        deleteMessage: ofItsTurn,
        deleteConversation: ofTheConversation,
    },
    history: { readHistory: ofTheConversation, readMaskedHistory: ofTheConversation },
} satisfies Readonly<Record<string, Readonly<Record<string, Inputs>>>>;

/** What a key may be given: each lets it ask some of the memory's operations. */
export type Right = keyof typeof MEMORY;
export const RIGHTS = Object.keys(MEMORY) as readonly Right[];

/** The memory's operations, all of them or those some of a key's operations let it ask, in the order they are asked; and each with its inputs, in one of the run's Spaces by its name. */
export const memoryOperations = (rights: readonly string[] = RIGHTS): readonly string[] => RIGHTS.filter((right) => rights.includes(right)).flatMap((right) => Object.keys(MEMORY[right]));
export function memoryCalls(r: Rehearsal, space = 'alpha', rights: readonly string[] = RIGHTS): readonly Call[] {
    const [projectId, spaceId] = [space === 'kept' ? r.need('control') : r.project, r.need(space)];
    const inputs: Readonly<Record<string, Inputs>> = Object.assign({}, ...Object.values(MEMORY));
    return memoryOperations(rights).map((operation) => [operation, { projectId, ...inputs[operation]?.(r, spaceId) }] as const);
}

/** A type's contract as an administrator declares one. */
const PARCEL = {
    name: 'parcel', description: 'A parcel and how it stands.', unitKey: ['parcel'], subject: [['parcel']], succession: 'state',
    fields: [{ name: 'parcel', type: 'string', description: 'Its mark.', required: true }, { name: 'status', type: 'string', description: 'How it stands.', required: true }],
};

const ofAnErasure = (): Json => ({ erasureId: `era_${'0'.repeat(32)}` });
const ofTheOldKey = (r: Rehearsal): Json => ({ keyId: r.need('key_outsider2') });
const ofTheHost = (r: Rehearsal): Json => ({ appId: r.need('app_host') });
const ofTheOutsider = (r: Rehearsal): Json => ({ subject: r.outsider.subject });
const ofTwo = (): Json => ({ identity: IDENTITY, other: OTHER });

/** The administration's operations: what its administrators alone read, on a session of either plane, and what they write, on their own; what takes most away last. */
const ADMINISTRATION = {
    reads: {
        getApp: ofTheHost, getErasure: ofAnErasure, getErasureRecipients: ofAnErasure, getKey: ofTheOldKey, getPolicy: () => ({}), listAdministrators: () => ({}), listApps: () => ({}), listClosingGrants: () => ({}),
        listErasures: () => ({}), listIdentities: () => ({}), listKeys: () => ({}), listMembers: (_r, spaceId) => ({ spaceId }), listPersonRequests: () => ({}), proposeErasure: () => ({ identity: IDENTITY }),
    },
    writes: {
        addAdministrator: ofTheOutsider, addMember: (r, spaceId) => ({ spaceId, ...ofTheOutsider(r) }), closePersonRequest: () => ({ requestId: `req_${'0'.repeat(24)}`, outcome: 'refused' }),
        closeType: (r) => ({ typeId: idOf(r, 'type', 'typ'), version: 1, state: 'open' }), createApp: () => ({ name: 'refused', kind: 'agent' }),
        createClosingGrant: (r, spaceId) => ({ spaceId, writers: [r.need('app_writer'), r.need('app_reader')] }), createSpace: () => ({ name: 'refused' }), declareType: () => PARCEL,
        adoptKey: (r) => ({ ...ofTheOldKey(r), clientKey: r.credential('owner').clientKey }),
        createKey: (r, spaceId) => ({ appId: r.need('app_limited'), clientKey: r.credential('owner').clientKey, operations: ['search'], spaces: [spaceId] }),
        linkIdentities: ofTwo, vetoIdentities: ofTwo, unmergeIdentities: () => ({ generation: 0, members: [IDENTITY] }), removeUnmerge: () => ({ generation: 0, unmerge: 1 }),
        putPolicy: () => ({ families: { CARD: 'on_request' } }), updateApp: (r) => ({ ...ofTheHost(r), ifMatch: '1', name: 'host' }), updateProject: () => ({ recordExtraction: true }),
        removeMember: (r, spaceId) => ({ spaceId, ...ofTheOutsider(r) }), removeAdministrator: ofTheOutsider, revokeKeysHeldBy: (r) => ({ heldBy: r.outsider.subject }), revokeKey: ofTheOldKey,
        deleteClosingGrant: () => ({ grantId: `grt_${'0'.repeat(24)}` }), confirmErasure: (r) => ({ account: r.outsider.subject }), deleteDocument: (_r, spaceId) => ({ spaceId, documentId: `doc_${'0'.repeat(32)}` }),
        deleteApp: (r) => ({ appId: r.need('app_limited') }), deleteSpace: (r) => ({ spaceId: idOf(r, 'epsilon', 'space') }), deleteProject: () => ({}),
    },
} satisfies Readonly<Record<string, Readonly<Record<string, Inputs>>>>;

/** The administration's operations, its reads and its writes or its writes alone, in the order they are asked; and each with its inputs, on the run's project. */
export const administrationOperations = (which: 'all' | 'writes'): readonly string[] => [...(which === 'all' ? Object.keys(ADMINISTRATION.reads) : []), ...Object.keys(ADMINISTRATION.writes)];
export function administrationCalls(r: Rehearsal, which: 'all' | 'writes'): readonly Call[] {
    const inputs: Readonly<Record<string, Inputs>> = { ...ADMINISTRATION.reads, ...ADMINISTRATION.writes };
    return administrationOperations(which).map((operation) => [operation, { projectId: r.project, ...inputs[operation]?.(r, r.need('alpha')) }] as const);
}

/**
 * Each of `calls` asked on `credential`, named no use so that the SDK sends what its own plane does not take, and held to the installation's
 * refusal by `code`: whether all were refused so, and each that was not with what it got. What a credential is refused is no operation the
 * run reached, but what the refusals say is read with every other reply.
 */
export async function everyRefused(r: Rehearsal, credential: Credential, calls: readonly Call[], code: keyof typeof PROBLEMS): Promise<{ readonly ok: boolean; readonly seen: readonly string[] }> {
    const { use: _use, ...bare } = credential;
    const apart = new Reached();
    const sdk = new SdkDoor(r.installed, r.halt, apart);
    const seen: string[] = [];
    for (const [operation, input] of calls) {
        const { refused } = await sdk.call(bare, operation, input);
        if (refused?.code !== code || refused.status !== PROBLEMS[code].status) seen.push(`${operation}: ${refused === null ? 'answered' : `${String(refused.code)} ${String(refused.status ?? 'before it was sent')}`}`);
    }
    r.reached.replies.push(...apart.replies);
    return { ok: calls.length > 0 && seen.length === 0, seen };
}

/** Some of what a credential may not do, by what it lacks: the calls it may not make, and the code each is refused by. */
export type Outside = readonly [lacks: string, credential: Credential, calls: readonly Call[], code: keyof typeof PROBLEMS];

/** What lies outside some rights, each held to its refusal: a condition of one check for each, and each call that was not refused so. */
export async function keptOut(r: Rehearsal, checks: Check[], what: string, outside: readonly Outside[]): Promise<void> {
    const conditions: Record<string, boolean> = {};
    const others: string[] = [];
    for (const [lacks, credential, calls, code] of outside) {
        const { ok, seen } = await everyRefused(r, credential, calls, code);
        conditions[lacks] = ok;
        others.push(...seen.map((one) => `${lacks}: ${one}`));
    }
    checks.push(check(what, conditions, others.length === 0 ? `${outside.reduce((sum, [, , calls]) => sum + calls.length, 0)} refused` : others));
}
