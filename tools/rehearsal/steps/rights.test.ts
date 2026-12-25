// The lesson of the rights asked whole (rights.ts). Both tables are the surface's: an operation it gains is asked too, or left out here with
// why; and each call is one its operation takes, its body by the surface's own schema, or a refusal would be of its inputs. A refusal
// counts by its code and by the installation's status, never the SDK's own before it sends.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateReplyKey } from '../../../packages/client/src/index.ts';
import { OPERATIONS, SCHEMAS, generateClientKey, refusedHere, type ClientOperation, type Credential } from '../../../packages/sdk/src/index.ts';
import { SURFACE } from '../../../packages/surface/src/index.ts';
import { resolverOf, validate, type Json as SchemaJson } from '../../../packages/surface/src/jsonSchema.ts';
import { contractFault } from '../../../services/core/src/catalog/contractFault.ts';
import type { Check } from '../checks.ts';
import type { Json } from '../contracts.ts';
import { Reached } from '../doors.ts';
import type { Rehearsal } from '../rehearsal.ts';
import { errorOf, problemOf } from '../testing/client.ts';
import { Refused, type Code } from '../testing/core.ts';
import { RIGHTS, administrationCalls, everyRefused, keptOut, memoryCalls, type Call } from './rights.ts';

const operations = Object.values(OPERATIONS) as unknown as readonly ClientOperation[];
const named = (calls: readonly Call[]): readonly string[] => calls.map(([operation]) => operation).toSorted();

const OWNER: Credential = { kind: 'session', bearer: 'gbs_of_the_owner', clientKey: await generateClientKey(), use: 'data' };
const id = (form: string, digit: string, digits = 24): string => `${form}_${digit.repeat(digits)}`;
const PROJECT = {
    project: id('prj', '1'), control: id('prj', '2'), alpha: id('space', '1'), beta: id('space', '2'), kept: id('space', '3'), app_writer: id('app', '1'), app_reader: id('app', '2'), app_limited: id('app', '3'),
    app_host: id('app', '4'), key_outsider2: id('key', '1'),
};
const MADE_SINCE = { epsilon: id('space', '4'), type: id('typ', '1'), beforeNote: id('doc', '1', 32), fact: id('doc', '2', 32), conversation: id('conv', '1'), turn: '3'.repeat(32) };

/** The run as the tables read it: its ids, whom they name, and a client key. */
const runWith = (ids: Readonly<Record<string, string>>): Rehearsal => ({
    made: { ids }, project: PROJECT.project, outsider: { subject: 'the outsider' }, credential: () => OWNER,
    need(name: string) { assert.ok(ids[name] !== undefined, `${name} is made by then`); return ids[name]; },
}) as unknown as Rehearsal;
const run = runWith({ ...PROJECT, ...MADE_SINCE });

/** What a key or a data session may ask that is in no Space, or that no right of a key's or of a Space's keeps from it: each with why no list asks it. */
const LEFT_OUT: Readonly<Record<string, string>> = {
    getCurrentCredential: 'of the credential itself, whatever project it is of', listSpaces: 'it answers whoever asks the Spaces it may read, none to a stranger', listTypes: "the catalog's, which is no Space's",
    listConversations: "its caller's own of the whole project, no Space named",
    getJob: 'a job is none to whoever may not read it', createEndUser: "the app's own, which every key of it makes", deleteEndUser: "an end user's, whom her app alone names",
    askErasure: 'a request any member makes, or an app in the name of its end user', askVeto: 'a request any member makes, or an app in the name of its end user', getPersonRequest: "a request is its asker's alone",
};

test("the memory's operations are every one a key or a data session may ask in a Space, and those left out are told why", () => {
    const asked = operations.filter((o) => o.credentials.includes('apiKey')).map((o) => o.operationId);
    assert.deepEqual([...named(memoryCalls(run)), ...Object.keys(LEFT_OUT)].toSorted(), asked.toSorted());
    assert.deepEqual(operations.filter((o) => o.credentials.length === 1 && o.credentials[0] === 'session' && o.sessionUse === 'data').map((o) => o.operationId), ['createEdgeToken'], 'a session alone asks no other');
});

test("the administration's operations are every one an administrator asks and a member may not, on a session of either plane or on her own", () => {
    const refusedToAMember = operations.filter((o) => !o.credentials.includes('apiKey') && o.errors.includes('operation_not_permitted'));
    const ids = (of: readonly ClientOperation[]) => of.map((o) => o.operationId).toSorted();
    assert.deepEqual([named(administrationCalls(run, 'all')), named(administrationCalls(run, 'writes'))], [ids(refusedToAMember), ids(refusedToAMember.filter((o) => o.sessionUse === 'admin'))]);
});

test('a Space of the other project is asked there; and a key is asked what one of its operations lets it', () => {
    const projects = (space: string) => [...new Set(memoryCalls(run, space).map(([, input]) => input.projectId))];
    assert.deepEqual([projects('beta'), projects('kept')], [[PROJECT.project], [PROJECT.control]]);
    for (const right of RIGHTS) {
        const sealed = operations.filter((o) => o.envelopeOp === right || (right === 'search' && o.operationId === 'readChanges')).map((o) => o.operationId);
        const given = named(memoryCalls(run, 'alpha', [right]));
        assert.deepEqual(sealed.filter((operation) => !given.includes(operation)), [], `what is sealed for ${right}`);
    }
    assert.deepEqual(RIGHTS.flatMap((right) => named(memoryCalls(run, 'alpha', [right]))).toSorted(), named(memoryCalls(run)), 'each of one of them');
});

const components = resolverOf({ components: { schemas: SCHEMAS } } as unknown as SchemaJson);
const REPLY_KEY = (await generateReplyKey()).publicJwk;

/** An input as the client sends it: of a key it holds, the public part; and what a body holds that the client adds, its reply key and its key's proof. */
const sent = (given: string, value: unknown): unknown => (given === 'key' ? (value as Credential['clientKey']).publicJwk : value);
const ADDED: Readonly<Record<string, Json>> = { reply: { replyKey: REPLY_KEY }, key: { clientKeyProof: 'a proof' } };

/** What of a call its operation does not take: an input it has none of, one missing, one its schema refuses, or a body the surface's own schema does. */
function faultsOf([id, input]: Call): readonly string[] {
    const { inputs } = operations.find((o) => o.operationId === id) as ClientOperation;
    const declared = SURFACE.operations.find((o) => o.operationId === id)?.requestBody?.content['application/json'] as { readonly schema: { safeParse(body: Json): { readonly success: boolean } } } | undefined;
    const body = Object.assign({}, ...inputs.map((i) => ({ ...(['body', 'key'].includes(i.in) && input[i.name] !== undefined ? { [i.name]: sent(i.in, input[i.name]) } : {}), ...ADDED[i.in] }))) as Json;
    return [
        ...Object.keys(input).filter((name) => !inputs.some((i) => i.name === name)).map((name) => `${id} takes no ${name}`),
        ...inputs.filter((i) => i.required && i.in !== 'reply' && input[i.name] === undefined).map((i) => `${id} requires ${i.name}`),
        ...inputs.filter((i) => input[i.name] !== undefined && validate(sent(i.in, input[i.name]) as SchemaJson, i.schema as SchemaJson, components).length > 0).map((i) => `${id}'s ${i.name} by its schema`),
        ...(declared === undefined || declared.schema.safeParse(body).success ? [] : [`${id}'s body`]),
    ];
}

test('each call is one its operation takes, whatever the run has made by then', () => {
    for (const r of [runWith(PROJECT), run]) {
        const calls = [...memoryCalls(r), ...memoryCalls(r, 'kept'), ...administrationCalls(r, 'all')];
        assert.deepEqual(calls.flatMap(faultsOf), []);
        const contract = calls.find(([operation]) => operation === 'declareType')?.[1] as Json;
        assert.equal(contractFault(contract.fields, contract.unitKey, contract.personalValues ?? [], undefined, contract.succession, contract.subject, undefined), null, "a type's contract, by the catalog's rule");
    }
    const asked = JSON.stringify([...memoryCalls(run), ...administrationCalls(run, 'all')]);
    assert.deepEqual(Object.values(MADE_SINCE).filter((its) => !asked.includes(its)), [], 'what the run has made is asked by its own id');
    assert.deepEqual(faultsOf(['getKey', { projectId: PROJECT.project, keyId: 'none', more: 1 }]), ['getKey takes no more', "getKey's keyId by its schema"], 'one it does not take is told');
});

test("what is not refused by its code, with the installation's status, is told by its name; a list of none proves nothing", async () => {
    const refused = (code: Code) => () => { throw errorOf(problemOf(new Refused(code))); };
    const answers: Readonly<Record<string, () => unknown>> = {
        search: refused('not_a_member'), toolRead: refused('operation_not_permitted'), listSpaces: () => ({ data: [] }), readChanges: () => { throw refusedHere('not_a_member', 'ask_admin', 'A refusal', 'of the SDK alone'); },
    };
    const reached = new Reached();
    const uses: unknown[] = [];
    const r = {
        reached, halt: { hold: () => new AbortController().signal },
        installed: { client: (credential: Credential) => ({ call: async (operation: string) => { uses.push((credential as { readonly use?: unknown }).use); return answers[operation]?.(); } }) },
    } as unknown as Rehearsal;
    const asked = (...names: readonly string[]) => everyRefused(r, OWNER, names.map((name) => [name, {}] as const), 'not_a_member');
    assert.deepEqual(await asked('search'), { ok: true, seen: [] });
    assert.deepEqual(await asked('search', 'toolRead', 'listSpaces', 'readChanges'), { ok: false, seen: ['toolRead: operation_not_permitted 403', 'listSpaces: answered', 'readChanges: not_a_member before it was sent'] });
    assert.deepEqual(await asked(), { ok: false, seen: [] });
    assert.deepEqual([uses.every((use) => use === undefined), reached.operations.size, reached.replies.length], [true, 0, 5], 'asked with no use named, no operation reached by it, each reply kept to be read');

    const checks: Check[] = [];
    const lists = (...ofTheSecond: readonly string[]) => [['search'], ofTheSecond].map((names, i) => [`right ${i + 1}`, OWNER, names.map((name) => [name, {}] as const), 'not_a_member'] as const);
    await keptOut(r, checks, 'each refused', lists('search', 'search'));
    await keptOut(r, checks, 'one answered', lists('search', 'listSpaces'));
    assert.deepEqual(checks, [
        { what: 'each refused', ok: true, conditions: { 'right 1': true, 'right 2': true }, seen: '3 refused' },
        { what: 'one answered', ok: false, conditions: { 'right 1': true, 'right 2': false }, seen: '["right 2: listSpaces: answered"]' },
    ], 'a condition for each list, and what was not refused told by its list');
});
