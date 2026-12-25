// The core of the installation in memory: one answer an operation, whichever door it is asked at, by the rules of the product's the
// journey's steps hold it to -- who asks, on what credential, with what right, under what key --, and nothing more of the product. What
// an operation then does is its subject's (people.ts and the modules beside it), each a table of the operations it answers. A refusal is
// thrown, by its code; the doors say it as each of them says one.

import { OPERATIONS, type ClientOperation } from '../../../packages/sdk/src/index.ts';
import type { problemOf } from '../../../packages/surface/src/problems.ts';
import type { Json } from '../contracts.ts';
import { at, type Key, type Project, type Space, type State } from './state.ts';

/** A code the installation refuses with, as the surface's table of problems holds it. */
export type Code = Parameters<typeof problemOf>[0];

/** A refusal of the installation's: its code, and what its answer says beside it. */
export class Refused extends Error {
    readonly code: Code;
    readonly more: Json;
    constructor(code: Code, more: Json = {}) {
        super(code);
        [this.code, this.more] = [code, more];
    }
}

/** A credential as a request carries it: its bearer, and the client key its proof was made with, none where it has no proof. */
export type Presented = { readonly bearer: string; readonly thumbprint: string | null };

/** Who asks, and where: a person, on a session or a credential of the edge, which an MCP host holds; or an app, on its key, whose holder answers for it. */
export type Caller = {
    readonly subject: string; readonly bearer: string; readonly use: 'data' | 'admin' | null; readonly key: Key | null; readonly host: string | null; readonly plane: 'core' | 'edge-rest' | 'edge-mcp';
};

export type Asked = { readonly state: State; readonly caller: Caller; readonly project: Project; readonly input: Json };
export type Answers = Readonly<Record<string, (asked: Asked) => unknown>>;

export const texts = (value: unknown): readonly string[] => (Array.isArray(value) ? value as string[] : []);

const declaredOf = (operation: string): ClientOperation => (OPERATIONS as unknown as Readonly<Record<string, ClientOperation>>)[operation] as ClientOperation;

/** Whether a key still answers: neither it nor its app ended, its project live, its holder the owner or an administrator since before it. */
function keyHolds(state: State, project: Project, key: Key): boolean {
    const grant = project.administrators.find((a) => a.subject === key.heldBy);
    return key.revokedAt === null && key.expiresAt > at(state) && project.apps.some((a) => a.appId === key.appId)
        && (key.heldBy === project.ownerId || (grant !== undefined && String(grant.grantedAt) <= key.createdAt));
}

/** Who `presented` is, or the refusal of a credential that ended, that no one holds, or whose proof is of another client key; one of the edge has no proof. */
function callerOf(state: State, presented: Presented | null, sealed: boolean): Caller {
    const bearer = presented?.bearer ?? '';
    const token = state.tokens[bearer];
    if (token !== undefined) {
        if (token.ended || token.expiresAt <= at(state)) throw new Refused('unauthorized');
        return { subject: token.subject, bearer, use: 'data', key: null, host: token.client, plane: token.audience };
    }
    const session = state.sessions[bearer];
    if (session !== undefined) {
        const bound = [session.thumbprint, ...(sealed && state.now <= (session.before?.until ?? 0) ? [session.before?.thumbprint] : [])];
        if (session.ended || session.expiresAt <= at(state) || !bound.includes(presented?.thumbprint ?? '')) throw new Refused('unauthorized');
        return { subject: session.subject, bearer, use: session.use, key: null, host: null, plane: 'core' };
    }
    const project = state.projects.find((p) => p.keys.some((k) => k.keyId === state.bearers[bearer]));
    const key = project?.keys.find((k) => k.keyId === state.bearers[bearer]);
    if (project === undefined || key === undefined || !keyHolds(state, project, key) || key.clientKeyThumbprint !== presented?.thumbprint) throw new Refused('unauthorized');
    return { subject: key.heldBy, bearer, use: null, key, host: null, plane: 'core' };
}

/** What a person is in a project: its owner, an administrator, a member of a Space of it, or none. */
export function roleOf(project: Project, subject: string): 'owner' | 'admin' | 'member' | null {
    if (project.ownerId === subject) return 'owner';
    if (project.administrators.some((a) => a.subject === subject)) return 'admin';
    return project.spaces.some((s) => s.members.some((m) => m.subject === subject)) ? 'member' : null;
}

/** A Space of the project's; one that is not there, or that was deleted, is none. */
export function spaceOf(project: Project, spaceId: unknown): Space {
    const space = project.spaces.find((s) => s.spaceId === spaceId);
    if (space === undefined) throw new Refused('space_not_found');
    return space;
}

/** A Space a caller names, held to its right to name it: a key's, one it writes or reads; a member's, one she is a member of. Who has none is not told whether it is there. */
function named(project: Project, caller: Caller, spaceId: unknown): void {
    const hers = project.spaces.some((s) => s.spaceId === spaceId && s.members.some((m) => m.subject === caller.subject));
    const its = caller.key === null ? hers || roleOf(project, caller.subject) !== 'member' : [caller.key.spaces, caller.key.readSpaces].some((some) => some.includes(String(spaceId)));
    if (!its) throw new Refused('not_a_member');
    spaceOf(project, spaceId);
}

/** What a key must be given to ask an operation; every other a key may ask takes nothing. */
const KEYS_TAKE: Readonly<Record<string, string>> = {
    ingestMemory: 'ingest', getJob: 'ingest', deleteEndUser: 'ingest', search: 'search', readChanges: 'search', toolEntity: 'search', toolPrivate: 'search', toolRead: 'search', toolRecordSearch: 'search', toolRecords: 'search',
    toolUnitHistory: 'search', createConversation: 'chat', sendMessage: 'chat', deleteMessage: 'chat', deleteConversation: 'chat', forgetFacts: 'chat', readHistory: 'history', readMaskedHistory: 'history', listConversations: 'history',
};

/** Whether an operation on a project is its administration's: no key asks it. */
const isAdministrators = ({ credentials }: ClientOperation): boolean => !credentials.includes('apiKey');

/** The project an operation names, its caller with a right to ask it there; an operation that declares no such refusal answers a stranger what she may read, which is nothing. */
function projectOf(state: State, caller: Caller, operation: ClientOperation, projectId: unknown): Project {
    const needed = KEYS_TAKE[operation.operationId];
    if (caller.key !== null && needed !== undefined && !caller.key.operations.includes(needed)) throw new Refused('operation_not_permitted');
    const project = state.projects.find((p) => p.projectId === projectId);
    if (project === undefined) throw new Refused('project_not_found');
    const role = roleOf(project, caller.subject);
    const hasPart = caller.key === null ? role !== null : project.keys.includes(caller.key);
    if (!hasPart && operation.errors.includes('not_a_member')) throw new Refused('not_a_member');
    if (role === 'member' && isAdministrators(operation)) throw new Refused('operation_not_permitted');
    return project;
}

/** A request of an app's that has a rate taken off it, or refused past it: so many a minute, thirty at once at the most. */
function counted(state: State, key: Key): void {
    const app = state.projects.flatMap((p) => p.apps).find((a) => a.appId === key.appId);
    const { requestsPerMinute: rate } = (app?.limits ?? {}) as { readonly requestsPerMinute?: number };
    if (rate === undefined) return;
    const most = Math.max(1, Math.min(rate, 30));
    const before = state.rates[key.appId] ?? { left: most, at: state.now };
    const left = Math.min(most, before.left + (state.now - before.at) * rate / 60_000);
    if (left < 1) throw new Refused('rate_limited');
    state.rates[key.appId] = { left: left - 1, at: state.now };
}

/** An operation answered to whoever `presented` is, by the first of `tables` that has it: what it says, or its refusal thrown. */
export async function answered(tables: readonly Answers[], state: State, presented: Presented | null, operation: string, input: Json): Promise<unknown> {
    const declared = declaredOf(operation);
    const answer = tables.find((table) => table[operation] !== undefined)?.[operation];
    if (answer === undefined) throw new Error(`the installation in memory answers no ${operation} yet`);
    const nobody: Caller = { subject: '', bearer: '', use: null, key: null, host: null, plane: 'core' };
    const caller = declared.credentials.length === 0 ? nobody : callerOf(state, presented, declared.body === 'sealed');
    if (caller.key !== null && !declared.credentials.includes('apiKey')) throw new Refused('unauthorized');
    if (caller.key !== null) counted(state, caller.key);
    const project = input.projectId === undefined ? (undefined as unknown as Project) : projectOf(state, caller, declared, input.projectId);
    if (caller.use !== null && (declared.sessionUse === 'admin' || declared.sessionUse === 'data') && caller.use !== declared.sessionUse) throw new Refused(`${declared.sessionUse}_session_required`);
    for (const space of [input.spaces, input.readSpaces, input.spaceId].flat()) if (space !== undefined) named(project, caller, space);
    const key = typeof input.idempotencyKey === 'string' ? `${caller.subject} ${caller.key?.lineageId ?? ''} ${input.idempotencyKey}` : null;
    const asked = JSON.stringify([operation, input]);
    const before = key === null ? undefined : state.receipts[key];
    if (before !== undefined) {
        if (before.asked !== asked) throw new Refused('idempotency_key_reused');
        return structuredClone({ ...before.body, ...('repeated' in before.body ? { repeated: true } : {}) });
    }
    const body = await answer({ state, caller, project, input });
    if (key !== null) state.receipts[key] = { asked, body: structuredClone(body) as Record<string, unknown> };
    return body;
}

/** A page of a list, 25 items of it at most, from the one after its cursor, which is an item's `by`. */
export function paged(items: readonly Json[], by: string, input: Json): Json {
    const from = input.cursor === undefined ? 0 : items.findIndex((item) => item[by] === input.cursor) + 1;
    const data = items.slice(from, from + Number(input.limit ?? 25));
    return { data, nextCursor: from + data.length < items.length ? data.at(-1)?.[by] ?? null : null };
}
