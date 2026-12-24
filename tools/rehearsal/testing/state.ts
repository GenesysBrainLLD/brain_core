// An installation as plain data, so that a lesson keeps a copy of it before a step and starts again from that copy as often as it asks:
// its people at the issuer, their sessions, its projects with all they hold, what it still does after an answer, and its clock, which the
// calls and the waits alone move. Every id, bearer and key is made of the count of those made before it, so that a step run twice from
// one copy is told the same. What a thing looks like is what the product answers of it; what is done with them is the core's (core.ts).

import { createHash } from 'node:crypto';

/** Where the installation in memory is: a core, an edge and an issuer no one else has. */
export const CORE = 'https://core.example.invalid';
export const EDGE = 'https://mcp.example.invalid';
export const ISSUER = 'https://id.example.invalid/realms/rehearsal';

export type Row = Record<string, unknown>;

export type Session = {
    readonly id: string; readonly subject: string; readonly use: 'data' | 'admin'; thumbprint: string; readonly expiresAt: string; ended: boolean;
    /** The client key it was bound to before its last rotation, and until when an envelope signed with it is taken still. */
    before?: { readonly thumbprint: string; readonly until: number };
};

/** A credential of the edge: its REST plane's, a child of a session, or an MCP host's, of the grant a person gave its client; and what renews one of those, once. */
export type Token = { readonly audience: 'edge-rest' | 'edge-mcp'; readonly subject: string; readonly session: string | null; readonly client: string | null; readonly expiresAt: string; ended: boolean };
export type Refresh = { readonly subject: string; readonly client: string; ended: boolean };

export type Key = {
    readonly keyId: string; readonly appId: string; readonly name?: string; readonly spaces: readonly string[]; readonly readSpaces: readonly string[]; readonly operations: readonly string[];
    readonly clear: string; readonly readClear: string; readonly clientKeyThumbprint: string; readonly createdAt: string; expiresAt: string; revokedAt: string | null; readonly replaces: string | null;
    readonly lineageId: string; readonly heldBy: string; readonly replaceKind: string | null;
};

export type Space = { readonly spaceId: string; readonly name: string; readonly members: Row[] };

/** Who wrote something: an app on its key, or a person by her subject, herself or through an MCP host of hers; and in what voice. */
export type Writer = { readonly app: string | null; readonly subject: string; readonly host: string | null; readonly source: 'document' | 'said'; readonly speaker: 'person' | 'agent' };

export type Passage = { readonly ordinal: number; readonly page: number; text: string };

/** A record drawn from a document or written typed: its type, its fields as they are kept, masked, and the statement of them. */
export type Statement = { readonly recordId: string; readonly typeId: string; readonly fields: Record<string, string>; statement: string };

/** A write of the memory at its last version, masked: what it says once its first stage is done, its brief at the second, its records at the third. */
export type Document = {
    readonly documentId: string; readonly spaceId: string; readonly memoryId: string; writer: Writer; readonly published: boolean; readonly written: string;
    version: number; stage: number; change: string; changes: number; /** Its place among the project's changes. */ ticket: number;
    typeIds: readonly string[]; readonly replaces: { readonly document: string; readonly because: string } | null; passages: Passage[]; brief: string | null; records: Statement[];
    /** A version of several pages not whole yet: the source it is of, the name its pages give it, and how many are still to come. */
    open: { readonly source: string; readonly version: string; left: number } | null;
    /** The version written after the one it is read at, which takes its place whole once its own first stage is done. */
    next: Pick<Document, 'version' | 'written' | 'writer' | 'replaces' | 'passages' | 'records'> | null;
};

export type Message = {
    readonly turn: string; readonly position: number; readonly role: 'turn' | 'answer'; readonly speaker?: string; readonly writtenAt: string; text: string; readonly answer?: Row; readonly memory?: Row;
    /** The documents an answer's completion was shown a passage of. */
    readonly shown?: readonly string[];
};
export type Conversation = { readonly conversationId: string; readonly spaceId: string; readonly writer: string; readonly messages: Message[]; readonly made: Readonly<Record<string, unknown>> };

/** Two identities an administrator linked; and two kept apart, by her veto or by an unmerge, told by the generation it published. */
export type Link = readonly [string, string];
export type Veto = { readonly pair: Link; readonly unmerge: number | null };

/** An erasure confirmed: whom it takes, how many of its steps are done, and, at its end, what it came to. */
export type Erasure = {
    readonly erasureId: string; readonly generation: number; readonly identities: readonly string[]; readonly account: string | null; readonly confirmedAt: string;
    done: number; attempts: number; lastFailure: string | null; finishedAt: string | null; outcome: Row | null; recipients: readonly Row[] | null;
};

export type Project = {
    readonly projectId: string; readonly name: string; readonly ownerId: string; readonly createdAt: string; readonly administrators: Row[]; masking: { readonly version: number; readonly off: readonly string[] };
    readonly policy: { families: Record<string, string>; release: Record<string, string> }; readonly spaces: Space[]; readonly apps: Row[]; readonly keys: Key[];
    /** What each tag of the project's texts stands for, as its write had it. */
    readonly values: Record<string, string>;
    readonly documents: Document[]; /** Each job's document, and the version of it the job wrote. */ readonly jobs: Record<string, Pick<Document, 'documentId' | 'version'>>;
    readonly types: Row[]; readonly grants: Row[]; conversations: Conversation[]; readonly audits: Row[];
    /** The identities its texts name, each with its tag; what makes classes of them; and the generation of those. */
    readonly identities: Record<string, string>; links: readonly Link[]; vetoes: readonly Veto[]; generation: number;
    readonly endUsers: Row[]; readonly requests: Row[]; readonly erasures: Erasure[];
    /** The changes of its documents so far, and until when each reader that came to the head of them is asked to wait. */
    tickets: number; readonly waits: Record<string, number>;
};

/** Work the installation does after it has answered: what, on which thing of which project, and when. */
export type Due = { readonly at: number; readonly work: string; readonly project: string; readonly id: string };

/**
 * How an installation answers where each of some ways is right: the messages a page of a thread holds; which questions still to come, by
 * their places from 1, its model comes to no answer of; whether a model shown a marked name comes to none, the agent reading on; and the
 * calls its edge puts off, having done nothing of them, once each time one is named.
 */
export type Manner = { readonly threadPage: number; unanswered: readonly number[]; readonly readsOn: boolean; readonly busy: string[] };

export type State = {
    readonly manner: Manner;
    count: number;
    now: number;
    /** The people at the issuer: each one's subject, by her name there. */
    readonly people: Record<string, string>;
    readonly sessions: Record<string, Session>;
    readonly tokens: Record<string, Token>;
    readonly refreshes: Record<string, Refresh>;
    /** The keys' bearers, each with the key it is of. */
    readonly bearers: Record<string, string>;
    projects: Project[];
    /** What each app that has a rate may still ask, as of when. */
    readonly rates: Record<string, { readonly left: number; readonly at: number }>;
    /** What was answered under an Idempotency-Key, and to what request. */
    readonly receipts: Record<string, { readonly asked: string; readonly body: Row }>;
    /** The sign-ins through a browser under way, by what each is known by: a state, a code, a consent. */
    readonly signIns: Record<string, Row>;
    /** The profiles' items in the system's keychains, by the keychain's path and the item's name. */
    readonly keychain: Record<string, string>;
    due: Due[];
};

/** An installation no one has met yet, its clock at a morning. */
export const nothingInstalled = (): State => ({
    manner: { threadPage: 25, unanswered: [], readsOn: false, busy: [] }, count: 0, now: Date.parse('2026-12-21T09:00:00Z'), people: {}, sessions: {}, tokens: {}, refreshes: {}, bearers: {}, projects: [], rates: {}, receipts: {}, signIns: {}, keychain: {}, due: [],
});

export const digest = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Sixteen hexadecimal digits of `text`'s digest: what a tag is told by. */
export const sixteen = (text: string): string => digest(text).toString('hex').slice(0, 16);

/** The next id of the installation's: `prefix` and `length` hexadecimal digits. */
export function minted(state: State, prefix: string, length: number): string {
    state.count += 1;
    return `${prefix}${digest(`id ${state.count}`).toString('hex').slice(0, length)}`;
}

/** The next id in a UUID's form: a person's subject, a session's, an audit line's. */
export const mintedUuid = (state: State): string => minted(state, '', 32).replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-8$4-$5');

/** The next secret of the installation's, after `prefix`, as long as the core's are. */
export function mintedSecret(state: State, prefix: string): string {
    state.count += 1;
    return `${prefix}${digest(`secret ${state.count}`).toString('base64url')}`;
}

/** The instant of the clock, as the product writes one, `after` some milliseconds; and as it writes a write's own, to the microsecond. */
export const at = (state: State, after = 0): string => new Date(state.now + after).toISOString();
export const writtenAt = (state: State): string => at(state).replace('Z', '000Z');
