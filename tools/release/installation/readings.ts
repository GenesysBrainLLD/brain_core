// Every reading the program makes of what it wrote: each an operation of the core's by its name, a line of the CLI's or a tool of the
// hosted MCP's, by someone, on some input, kept with what it answered, so that it can be asked again as it was by any release's clients.
// An answer is kept whole, its pages read to the last -- the CLI's and the MCP host's alone their first --, but for the members no two readings
// of one thing agree on, each named here with why.

import { asJson, listOf, texts, type Json } from '../../rehearsal/contracts.ts';
import { PAGES_MOST } from '../../rehearsal/rehearsal.ts';
import type { Called, Held } from './clients.ts';
import { differences, type Difference } from './differences.ts';
import type { Made } from './kept.ts';
import { INSPECTION, QUESTIONS } from './material.ts';
import type { Askers, Label } from './people.ts';

/** Who asks: a person, `administrator` for her session of that use; the session an earlier command kept; an app's key by its name, alone, in the CLI's hands or for its end user; the MCP host; or no one. */
export type By = Label | 'owner administrator' | typeof KEPT_SESSION | `key ${string}` | `gb ${string}` | `end user of ${string}` | 'host' | 'the operator' | 'no one';
export const KEPT_SESSION = 'the session kept';
export type Asked = { readonly name: string; readonly by: By; readonly operation: string; readonly input: Json; /** Asked again under the key it was first asked with, it writes nothing more. */ readonly again?: true };
export type Reading = Asked & { readonly answer: unknown };

/** The members no two readings agree on, by the operation, each with why: a path's `*` any item of a list. */
export const VOLATILE: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
    listIdentities: { generation: 'how many times the classes were published, once more after each step a write asks: the classes themselves are held' },
    proposeErasure: { generation: 'the same' },
    toolRecords: { 'data.day': 'the day it is read on' },
    toolUnitHistory: { 'data.day': 'the same' },
    toolPrivate: { 'data.steps.*.result': 'a tag of the reply, drawn at each call', 'data.values.*.tag': 'the same tag, beside its value' },
    readChanges: { cursor: 'sealed anew at each answer', nextPollMs: "the pause a feed's head asks" },
    changes: { cursor: 'sealed anew at each answer', nextPollMs: "the pause a feed's head asks" },
});

const without = (value: unknown, [name, ...rest]: readonly string[]): unknown => {
    if (name === undefined) return undefined;
    if (name === '*') return Array.isArray(value) ? value.map((item) => without(item, rest)) : value;
    if (value === null || typeof value !== 'object' || Array.isArray(value) || !(name in value)) return value;
    const { [name]: held, ...others } = value as Record<string, unknown>;
    return rest.length === 0 ? others : { ...others, [name]: without(held, rest) };
};
/** An answer without the members of its operation no two readings agree on; a secret in it its redaction, as the SDK writes one. */
const settled = (operation: string, answer: unknown): unknown =>
    Object.keys(VOLATILE[operation] ?? {}).reduce((held, path) => without(held, path.split('.')), JSON.parse(JSON.stringify(answer ?? null)) as unknown);

/** What a refusal says that a program acts on, its issues by their codes: never its words, which no release promises. */
export const refusalOf = ({ code, status, action, retryable, issues }: Json): Json =>
    ({ refused: { code, status, action, retryable, ...(Array.isArray(issues) ? { issues: listOf(issues).map((issue) => issue.code) } : {}) } });

/** Whether what is kept of a call is its refusal: `refused` its one member, an object, where an answer of its own may hold a list by that name. */
export const isRefusal = (answer: unknown): boolean => { const { refused, ...others } = asJson(answer); return refused !== null && typeof refused === 'object' && !Array.isArray(refused) && Object.keys(others).length === 0; };

const keyOf = (askers: Askers, name: string): Held => askers.kept.key(name);

/** One call of a reading's, by whoever asks it. */
async function called(askers: Askers, made: Made, { by, operation, input }: Asked): Promise<Called> {
    const { clients } = askers;
    const parsed = (text: string): Json => { try { return asJson(JSON.parse(text)); } catch { return { code: 'unreadable' }; } };
    if (by === 'host') return operation === 'oauthToken' ? askers.renewed() : askers.tool(operation, input);
    if (by === 'the operator') return { value: { data: await askers.audits(String(input.projectId)) }, refused: null };
    if (by.startsWith('gb ')) {
        const run = await clients.gb([...operation.split(' '), ...texts(input.flags).map(String)], { credentials: askers.kept.keyFile(by.slice(3)), stdin: String(input.stdin ?? '') });
        const printed = parsed(run.stdout);
        return run.status === 0 ? { value: printed, refused: null } : { value: null, refused: printed };
    }
    if (by.startsWith('key ')) return clients.call(keyOf(askers, by.slice(4)), operation, input);
    if (by.startsWith('end user of ')) return clients.call(keyOf(askers, by.slice(12)), operation, { endUser: made.ids.endUser, ...input });
    if (by === 'no one') return clients.call(null, operation, input);
    if (by === KEPT_SESSION) return clients.call(askers.stateSession, operation, input);
    const [label, use = 'data'] = by.split(' ') as [string, string?];
    const person = await askers.person(label, String(made.people[`${label} name`]), made.people[label]);
    return clients.call(await askers.session(person, use === 'administrator' ? 'admin' : 'data'), operation, input);
}

/** Where a reply says the page after it, and none where it is the last: a list's cursor, a tool's, a feed that is not at its head. */
function next(reply: Json): unknown {
    if (reply.nextPollMs === 0) return reply.cursor;
    return reply.nextCursor ?? asJson(reply.data).next_cursor ?? null;
}

/** Several pages as one answer: a list's items and a feed's one after another, one told twice kept twice; a tool's pages as they came. */
function joined(pages: readonly Json[]): unknown {
    const [first = {}] = pages;
    const last = pages.at(-1) ?? {};
    if (Array.isArray(first.items)) return { ...last, items: pages.flatMap((page) => texts(page.items)) };
    if (Array.isArray(first.data)) {
        const { nextCursor: _next, ...rest } = last;
        return { ...rest, data: pages.flatMap((page) => texts(page.data)) };
    }
    return pages.length === 1 ? first : pages.map((page) => ({ ...page, data: without(page.data, ['next_cursor']) }));
}

/** How long a call refused for the moment alone is put off, and how often: a window of the core's rates and more. */
const PUT_OFF_MS = 5_000;
const PUT_OFF_MOST = 40;

/** A call asked again while it is refused for the moment alone -- its caller's rate, a masker with no place --, which says nothing of what is read. */
export async function inItsTurn({ clock }: Pick<Askers, 'clock'>, ask: () => Promise<Called>): Promise<Called> {
    for (let n = 1; ; n += 1) {
        const answer = await ask();
        if (answer.refused?.retryable !== true || n === PUT_OFF_MOST) return answer;
        await clock.sleep(PUT_OFF_MS);
    }
}

/** What a reading answers now, whole: its pages to the last, or the refusal's code. */
export async function answerOf(askers: Askers, made: Made, asked: Asked): Promise<unknown> {
    const pages: Json[] = [];
    for (let cursor: unknown = null; pages.length < PAGES_MOST;) {
        const { value, refused } = await inItsTurn(askers, () => called(askers, made, cursor === null ? asked : { ...asked, input: { ...asked.input, cursor } }));
        if (refused !== null) return refusalOf(refused);
        const page = asJson(value);
        // A tool refuses by its reply's words, which no release promises: kept as a refusal, the words aside.
        if (asJson(page.data).error !== undefined) return { refused: { code: 'tool_error' } };
        // Each page without what no two readings agree on, a tool's day among them, which every page of one says.
        pages.push(asked.operation === 'readChanges' ? page : asJson(settled(asked.operation, page)));
        cursor = asked.by.startsWith('gb ') || asked.by === 'host' ? null : next(page);
        if (cursor === null) return settled(asked.operation, joined(pages));
    }
    throw new Error(`${asked.name}: its pages do not end`);
}

/**
 * What differs between two answers of a reading: all of each but the members no two readings agree on, taken out of the one kept too, which an
 * earlier program may have kept with more; and of the audit the lines it had then, since each reading in clear, the program's own among them,
 * writes one more.
 */
export function differing({ operation }: Asked, was: unknown, is: unknown): readonly Difference[] {
    // Answered then and refused now, or the other way: one difference, the whole of it, and not one for each member of the answer.
    if (isRefusal(was) !== isRefusal(is)) return [{ place: '', was, is }];
    if (operation !== 'audits') return differences(settled(operation, was), settled(operation, is));
    const before = new Set(listOf(asJson(was).data).map((line) => line.id));
    return differences(was, { data: listOf(asJson(is).data).filter((line) => before.has(line.id)) });
}

/** The operations whose answers rank or count what is there, which one document more or less moves. */
const RANKED: ReadonlySet<string> = new Set(['search', 'genesysbrain_search', 'toolRecords', 'toolRecordSearch', 'toolEntity']);
/** The lists that grow by what is written beside the rest, and the forms of a name written again in one; one more in any other is a difference. */
const GROWING: ReadonlySet<string> = new Set(['readChanges', 'changes', 'listIdentities', 'readMaskedHistory', 'readHistory', 'listSpaces', 'genesysbrain_spaces']);
/** What a text more moves beside what a list holds: the counts of its rows; and that the classes were published again since a follower's cursor. */
const COUNTS: Readonly<Record<string, readonly string[]>> = {
    listIdentities: ['documents', 'passages', 'writings', 'forms', 'unsure', 'unsureOf'].map((name) => `data.*.${name}`), readChanges: ['reread'], changes: ['reread'],
    listConversations: ['data.*.lastPosition'],
};

/**
 * What moved of what an answer held, where a little was written beside it or something else was taken away: neither a row more in a list that
 * grows, nor a count, nor an answer that ranks, unless it is refused where it was not. The declared type's records are no ranking: nothing
 * written later on is of it.
 */
export function moved(asked: Asked, was: unknown, is: unknown): readonly Difference[] {
    if (asked.by === KEPT_SESSION) return [];
    if (isRefusal(was) === isRefusal(is) && RANKED.has(asked.operation) && !(asked.operation === 'toolRecords' && asked.input.type === INSPECTION.name)) return [];
    const uncounted = (answer: unknown): unknown => (COUNTS[asked.operation] ?? []).reduce((held, path) => without(held, path.split('.')), answer);
    const found = differing(asked, uncounted(was), uncounted(is));
    return GROWING.has(asked.operation) ? found.filter((difference) => difference.was !== undefined || !/^(?:data|items)\[\d+\](?:\.values\[\d+\])?$/.test(difference.place)) : found;
}

/**
 * The readings refused of an installation the program has just written in, each by its code: whoever has no part in a thing, a key that opens
 * nothing more, a text withheld, deleted or erased, and a key asked again for what is gone. Every other is answered: one that fails each
 * time it is asked would else be what the installation holds, and no later reading a difference.
 */
export const REFUSED: Readonly<Record<string, string>> = Object.freeze({
    'the app removed': 'app_not_found', 'its keys, to one who administers no more': 'operation_not_permitted', 'a search of beta, by one who is no longer of it': 'not_a_member',
    'what the key revoked says of itself': 'unauthorized', 'what the key before the rotation says of itself': 'unauthorized', 'what the key of the app removed says of itself': 'unauthorized',
    // Written while the masking left more in clear than it does now, and so withheld; deleted; and of one whose account was erased.
    'the open note, page 1': 'tool_error', 'the document deleted, page 1': 'tool_error', "the leaver's own note, page 1": 'tool_error',
    'the creation of the Space deleted, asked again': 'idempotency_key_reused',
});

/** The code a reading is refused with, null where it is answered. */
export const refusedAs = (answer: unknown): string | null => (isRefusal(answer) ? String(asJson(asJson(answer).refused).code) : null);

const CLEAR = { consent: { mode: 'clear' } } as const;

/** The name of what the feed's follower stopped at. */
export const FOLLOWER = 'the cursor of the follower';

/** Everything there is to read of what `made` says was made, in one order. */
export function readingsOf(made: Made): readonly Asked[] {
    const { ids } = made;
    const id = (name: string): string => {
        const held = ids[name];
        if (held === undefined) throw new Error(`nothing of the name ${name} was made`);
        return held;
    };
    const projectId = id('project');
    const [alpha, beta] = [id('alpha'), id('beta')];
    const readings: Asked[] = [];
    const ask = (name: string, by: By, operation: string, input: Json = {}): void => { readings.push({ name, by, operation, input: { projectId, ...input } }); };
    const named = (prefix: string): ReadonlyArray<readonly [string, string]> => Object.entries(ids).filter(([name]) => name.startsWith(prefix)).map(([name, held]) => [name.slice(prefix.length), held]);

    // The project and who is in it.
    readings.push({ name: "the owner's projects", by: 'owner', operation: 'listProjects', input: {} }, { name: "the member's projects", by: 'member', operation: 'listProjects', input: {} });
    ask('its Spaces', 'owner', 'listSpaces');
    for (const [space, spaceId] of [['alpha', alpha], ['beta', beta]]) ask(`the members of ${space}`, 'owner', 'listMembers', { spaceId });
    ask('its administrators', 'owner', 'listAdministrators');
    ask('its apps', 'owner', 'listApps');
    ask('its keys', 'owner', 'listKeys');
    ask('its policy of the clear', 'owner', 'getPolicy');
    ask('its closing grants', 'owner', 'listClosingGrants');
    ask('its catalog of types', 'owner', 'listTypes');
    for (const [app, appId] of named('app ')) ask(`the app ${app}`, 'owner', 'getApp', { appId });
    for (const [key, keyId] of named('key ')) ask(`the key ${key}`, 'owner', 'getKey', { keyId });
    // An administrator beside the owner reads as the owner does; one who is no administrator any more, and is of alpha alone, does not.
    ask('its keys, to the deputy', 'deputy', 'listKeys');
    ask('its keys, to one who administers no more', 'member', 'listKeys');
    ask('a search of beta, by one who is no longer of it', 'member', 'search', { spaces: [beta], question: QUESTIONS.spanish });
    readings.push({ name: 'what a session of before says of itself', by: KEPT_SESSION, operation: 'getCurrentCredential', input: {} });
    for (const key of ['writer', 'rotated', 'revoked', 'before the rotation', 'of the app removed']) readings.push({ name: `what the key ${key} says of itself`, by: `key ${key}`, operation: 'getCurrentCredential', input: {} });

    // The documents, the memories and the feed.
    ask('the feed of alpha, from the start', 'key writer', 'readChanges', { spaces: [alpha] });
    ask('the feed of beta, from the start', 'owner', 'readChanges', { spaces: [beta] });
    ask('the feed of alpha, of the declared type alone', 'key writer', 'readChanges', { spaces: [alpha], typeIds: [id('type')] });
    if (ids[FOLLOWER] !== undefined) ask('the feed of alpha, from where its follower stopped', 'key writer', 'readChanges', { spaces: [alpha], cursor: id(FOLLOWER) });
    for (const [name, doc] of named('document ')) {
        const [space, pages] = String(ids[`where ${name}`] ?? 'alpha 1').split(' ') as [string, string];
        for (let page = 1; page <= Number(pages); page += 1) ask(`${name}, page ${page}`, 'owner', 'toolRead', { spaces: [id(space)], doc, page });
    }
    for (const [name, jobId] of named('job ')) ask(`the job of ${name}`, 'key writer', 'getJob', { jobId });
    for (const [name, question] of Object.entries(QUESTIONS)) {
        if (name === 'endUser') ask('a search for the end user', 'end user of writer', 'search', { spaces: [alpha], question });
        else ask(`a search: ${name}`, 'key writer', 'search', { spaces: [alpha, beta], question });
    }
    // In clear, each row's names and values beside its tags. A page, records and a history are read masked alone: a release before 1.1.0
    // renders none of them, and every reading of them in clear would differ from what it answered.
    for (const [name, question] of Object.entries(QUESTIONS)) if (name !== 'endUser') ask(`a search in clear: ${name}`, 'owner', 'search', { spaces: [alpha, beta], question, ...CLEAR });
    ask('a search by a key that may not read in clear', 'key reader', 'search', { spaces: [alpha], question: QUESTIONS.english, ...CLEAR });
    ask("a search by the member", 'member', 'search', { spaces: [alpha], question: QUESTIONS.said });
    readings.push({ name: 'a search by the CLI', by: 'gb writer', operation: 'search', input: { flags: ['--file', '-', '--spaces', alpha, '--project', projectId], stdin: QUESTIONS.english } });
    readings.push({ name: 'the feed by the CLI', by: 'gb writer', operation: 'changes', input: { flags: ['--spaces', alpha, '--project', projectId] } });

    // The records and the values.
    for (const type of [INSPECTION.name, 'event', 'person_role']) ask(`the records of the type ${type}`, 'owner', 'toolRecords', { spaces: [alpha, beta], type });
    if (ids['record handed over'] !== undefined) ask('the history of the unit handed over', 'owner', 'toolUnitHistory', { spaces: [alpha], record: [alpha, id('record handed over')] });
    ask('the records nearest a question', 'owner', 'toolRecordSearch', { spaces: [alpha, beta], query: 'the inspection of berth two' });
    for (const list of ['records', 'passages', 'candidates']) ask(`where a person stands, her ${list}`, 'owner', 'toolEntity', { spaces: [alpha, beta], tag: id('tag of the harbour master'), list });
    ask('what an organization is written as one with', 'owner', 'toolEntity', { spaces: [alpha, beta], tag: id('tag of the harbour company') });
    if (ids['tag of an amount'] !== undefined) ask('a sum over a masked amount', 'owner', 'toolPrivate', { spaces: [alpha], steps: [{ op: 'sum', values: [id('tag of an amount'), '100'] }], ...CLEAR });

    // The chat.
    ask("the owner's conversations", 'owner', 'listConversations');
    ask("the end user's conversations", 'end user of writer', 'listConversations');
    for (const [name, conversationId] of named('conversation ')) {
        const by: By = name === 'of the end user' ? 'end user of writer' : 'owner';
        ask(`the conversation ${name}`, by, 'readMaskedHistory', { spaceId: alpha, conversationId });
        ask(`the conversation ${name}, in clear`, by, 'readHistory', { spaceId: alpha, conversationId, ...CLEAR });
    }

    // The identities, what people asked of them, and the erasures.
    ask('its identities', 'owner', 'listIdentities');
    ask('its identities, in clear, each with those the judge is unsure of', 'owner', 'listIdentities', { pairs: 5, ...CLEAR });
    ask('what an erasure would take', 'owner', 'proposeErasure', { identity: id('identity of the deputy') });
    ask('what the erasure of one linked with another would take', 'owner', 'proposeErasure', { identity: id('identity of the one linked') });
    ask('its open requests', 'owner', 'listPersonRequests');
    for (const [name, requestId] of named('request ')) ask(`the request ${name}`, 'member', 'getPersonRequest', { requestId });
    for (const [name, erasureId] of named('erasure ')) {
        ask(`the erasure ${name}`, 'owner', 'getErasure', { erasureId });
        ask(`whom the names of the erasure ${name} were shown`, 'owner', 'getErasureRecipients', { erasureId });
    }

    // The project's audit, which no operation lists.
    ask('its audit', 'the operator', 'audits');

    // What the MCP host reads on its sign-in, and what is asked again under the key it was asked with.
    readings.push({ name: 'the Spaces the MCP host reads', by: 'host', operation: 'genesysbrain_spaces', input: { projectId } });
    readings.push({ name: 'a search by the MCP host', by: 'host', operation: 'genesysbrain_search', input: { projectId, spaces: [alpha], question: QUESTIONS.english } });
    readings.push({ name: 'a search in clear by the MCP host', by: 'host', operation: 'genesysbrain_search', input: { projectId, spaces: [alpha], question: QUESTIONS.english, ...CLEAR } });
    readings.push({ name: 'the sign-in of the MCP host, renewed', by: 'host', operation: 'oauthToken', input: {} });
    readings.push({ name: "the masker's certificates", by: 'no one', operation: 'getMaskerCertificates', input: {} });
    for (const [name, asked] of Object.entries(made.asked)) readings.push({ name: `${name}, asked again`, by: asked.by as By, operation: String(asked.operation), input: asJson(asked.input), again: true });
    return readings;
}

/** The operations that read and that no reading asks, each with why. */
export const NOT_READ: Readonly<Record<string, string>> = Object.freeze({
    getSurface: "it says the release the server runs, which an upgrade changes, and nothing of what an installation holds: ./tools/check-compare compares it",
});
