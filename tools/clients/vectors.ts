// TEST MATERIAL ONLY. The writer of packages/sdk/vectors.json, the clients' common vectors: what the TypeScript SDK
// (tools/clients/sdkVectors.test.ts) and the Python SDK (packages/anchor/python/sdk_test.py) each pass, so that the two read an
// answer to one verdict, prepare one request of the same inputs, and print no secret. THE FILE IS WRITTEN WITH NEITHER SDK, so
// that neither is its own judge: a verdict is written, never computed by a validator -- the worker's answers as the gate holds the
// declaration to them (tools/surface/workerOutcomes.ts), the others by hand from the vocabulary's rule --, and a request by hand as
// the declaration makes it, a digest and the canonical JSON alone computed. Its keys are the client's and the anchor's TEST
// vectors' (packages/client/vectors.json, packages/anchor/vectors.json), held in the file so that it reads on its own.
//
// Usage: ./tools/node tools/clients/vectors.ts

import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson } from '../../packages/anchor/src/canonicalJson.ts';
import { ANSWER_MOST_DEPTH, CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, CLEAR_WIDTH } from '../../packages/seal/src/formats.ts';
import { COPIES_MOST, EXIT_FAMILIES, MAX_CONTENT_UNITS, RELEASE_FAMILIES, THREAD_POSITION_MOST } from '../../packages/masker-wire/src/index.ts';
import { OTHER_PROJECT_IDS, OTHER_SPACE_IDS, projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { PROBLEMS, SCHEMAS } from '../../packages/sdk/src/generated.ts';
import { CLIENT_PROBLEMS, CLIENT_STEPS } from '../../packages/surface/src/index.ts';
import type { Json } from '../../packages/surface/src/jsonSchema.ts';
import { PAYLOAD_FORMS } from '../../packages/surface/src/payloadForms.ts';
import { invokedAsScript } from '../script.ts';
import { WORKER_OUTCOMES } from '../surface/workerOutcomes.ts';

/** Marks of other lengths, counts and escapes: a name of one word, two with a comma, quotes and letters past ASCII, the widest. */
const MARK_CASES: ReadonlyArray<readonly string[]> = [
    ['Qxv'], ['Halden, Inc.', 'Ms Okkerby'], ['"Quoted" \\ name', '\u00dcn\u00efcode \u03a9mega'],
    Array.from({ length: CLEAR_NAMES_MOST }, (_, i) => `${'\\'.repeat(i + 1)}${'"'.repeat(CLEAR_NAME_BYTES - i - 1)}`),
];

/** The file the writer writes. */
export const SDK_VECTORS_FILE = join(import.meta.dirname, '..', '..', 'packages', 'sdk', 'vectors.json');

const CLIENT_VECTORS_FILE = join(import.meta.dirname, '..', '..', 'packages', 'client', 'vectors.json');

const TEST_MATERIAL = 'TEST MATERIAL ONLY: never a key, a credential or a secret of a person, a client or a deployment.';

/** What a body holds where a proof is: each suite reads the proof there, then compares the body with this in its place. */
export const PROOF_MARK = '<proof>';

/** What a body holds where the reply key the SDK minted is: each suite holds that key to its grammar, then compares the body with this in its place. */
export const REPLY_KEY_MARK = '<reply key>';

/** What an input holds where each suite puts, one at a time, every value of its language that JSON cannot write as itself. */
export const NOT_JSON_MARK = '<not JSON>';

/** What a client's option holds where each suite puts a function of its language, which JSON cannot write: a store's load or save. */
export const FUNCTION_MARK = '<a function>';

/** What a client's option holds where each suite puts a reread running, a promise of its language (Python's a future). */
export const PROMISE_MARK = '<a promise>';

/** A request proof's bh over a body that holds a proof of its own: new bytes each time, digested by the suite. */
const HASHED = Symbol('hashed');

type VectorKey = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string; readonly d: string; readonly thumbprint: string };

const shaB64 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('base64url');
const publicOf = ({ kty, crv, x, y }: VectorKey) => ({ kty, crv, x, y });
const schemaRef = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });

/** The instant every request is made at, in epoch milliseconds: its proofs' iat is its whole seconds, never rounded up. */
const NOW_MS = 1_800_000_000_789;
const IAT = Math.floor(NOW_MS / 1000);
const ORIGIN = 'https://api.example.test';
const SESSION_BEARER = `gbs_${'TEST'.repeat(10)}TES`;
const API_KEY_BEARER = `gbk_${'TEST'.repeat(10)}TES`;
const IDEMPOTENCY_KEY = '00000000-0000-4000-8000-000000000001';
const PROJECT = projectIdOf('demo');
const JOB_ID = `job_${'0123456789abcdef'.repeat(2)}`;
const APP_ID = `app_${'0123456789ab'.repeat(2)}`;
const KEY_ID = `key_${'fedcba987654'.repeat(2)}`;
const GRANT_ID = `grt_${'a1b2c3d4e5f6'.repeat(2)}`;
const SPACE_ID = `space_${'00112233aabb'.repeat(2)}`;
const CONVERSATION_ID = `conv_${'0a1b2c3d4e5f'.repeat(2)}`;
const PROVIDER_TOKEN = 'TEST.provider.token';
const NONCE_SALT = 'AAECAwQFBgcICQoLDA0ODw';
const CREATED_AT = '2027-01-15T08:00:00.000Z';
/** An edge credential's end, its 15 minutes from the file's instant. */
const EDGE_EXPIRES_AT = new Date(NOW_MS + 900_000).toISOString();
/** A request's id as an answer names it in its GB-Request-Id, of a person's request's form: req_ and 24 lowercase hex. */
const requestIdOf = (n: number): string => `req_${String(n).padStart(24, '0')}`;

// ------------------------------------------------------------------ validation

type ValidationCase = {
    readonly name: string; readonly schema: Json; readonly instance?: Json; readonly text?: string;
    /** Whether the instance holds the schema its release declares. */
    readonly valid: boolean;
    /** Of an answer or a refusal, whether an SDK takes it: what holds, and what a later release may answer in its place (withTaken). */
    readonly taken?: boolean;
};

/** The components of the cases that are answers' and the refusal's own: what the SDKs read opened. */
const ANSWERED: ReadonlySet<string> = new Set(['Job', 'JobAccepted', 'ApiKeyCreated', 'Credential', 'ReadableSpaceList', 'SearchResult', 'ToolResult', 'Problem'].map((name) => JSON.stringify(schemaRef(name))));

/**
 * The answers and the refusals off their schemas that an SDK refuses all the same, whatever release answered: each lacks a member every form
 * of it requires, or holds a value of another type, or a text of another form. Of every other of the cases a later release may answer the
 * like -- a member or a value more, a form of a union no release had, a list, a text or a number past its bound --, and the SDK takes it.
 */
const REFUSED_OF_ANY_RELEASE: ReadonlySet<string> = new Set([
    'a job without its id, which every selection holds', 'an API key issued without apiKey, which the answer always names',
    'a key\'s view whose release leaves a name\'s family out', 'the Spaces\' list with a Space that says no release', 'the Spaces\' list whose release leaves a name\'s family out',
    'a problem whose code is in capitals', 'a problem whose retryable is a text', 'a problem whose next step is no text',
    'a tool\'s reply without its data', 'a tool\'s data that is a list', 'a tool\'s reply without its presentation',
    'a 202 without its job', 'a 202 whose job\'s id is of another form', 'a 202 whose document\'s id is of another form', 'a job whose state is a number', 'a job with no state',
    'a search\'s row of no text', 'a search\'s row whose writer is no writer\'s form',
]);

/** The cases of answers and refusals with what an SDK makes of each (REFUSED_OF_ANY_RELEASE); any other as it is. */
function withTaken(cases: readonly ValidationCase[]): ValidationCase[] {
    const unnamed = [...REFUSED_OF_ANY_RELEASE].filter((name) => !cases.some((c) => c.name === name && !c.valid));
    if (unnamed.length > 0) throw new Error(`an answer refused of any release that no case gives: ${unnamed.join('; ')}`);
    return cases.map((c) => (ANSWERED.has(JSON.stringify(c.schema)) ? { ...c, taken: c.valid || !REFUSED_OF_ANY_RELEASE.has(c.name) } : c));
}

/** The schema of each finished state's outcome, as the job's outcome names it (x-gb-outcome-by-state). */
function outcomeByState(): Readonly<Record<string, string>> {
    const byState = (SCHEMAS.JobOutcome as unknown as { readonly 'x-gb-outcome-by-state': Readonly<Record<string, string>> })['x-gb-outcome-by-state'];
    for (const state of WORKER_OUTCOMES.closedSets.finishedStates) {
        if (typeof byState[state] !== 'string') throw new Error(`the job's outcome names no schema for the state ${state}`);
    }
    return byState;
}

/** A job's answer whole, as the route answers it without ?fields=: finished, its outcome the one given. */
const jobOf = (state: string, outcome: Json): Json => ({
    jobId: JOB_ID, kind: 'ingest', state, attempts: 1, enqueuedAt: CREATED_AT, finishedAt: '2027-01-15T08:00:05.000Z', outcome,
});

function jobCases(): ValidationCase[] {
    const byState = outcomeByState();
    const out: ValidationCase[] = [];
    // Every branch the worker writes is accepted, in its state's outcome and in the job whole: what the gate holds the declaration to.
    for (const branch of WORKER_OUTCOMES.branches) {
        out.push({ name: `a job ${branch.state}, the worker's branch ${branch.id}, whole`, schema: schemaRef('Job'), instance: jobOf(branch.state, branch.outcome), valid: true });
        out.push({ name: `the worker's branch ${branch.id}, against the ${branch.state} outcome`, schema: { $ref: byState[branch.state] as string }, instance: branch.outcome, valid: true });
    }
    // Every negative control is refused by its state's outcome: the gate's other half.
    for (const control of WORKER_OUTCOMES.negative) {
        out.push({ name: `the negative control ${control.id}, against the ${control.state} outcome: ${control.why}`, schema: { $ref: byState[control.state] as string }, instance: control.outcome, valid: false });
    }
    out.push(
        { name: 'a job read with ?fields=state: its id and its state alone', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'queued' }, valid: true },
        { name: 'a job finished, read with ?fields=state', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'succeeded' }, valid: true },
        { name: 'a job without its id, which every selection holds', schema: schemaRef('Job'), instance: { state: 'queued' }, valid: false },
        { name: 'a job with its body, which the route never answers', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'queued', body: { content: 'TEST' } }, valid: false },
        { name: 'a job in a state the queue does not have', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'done' }, valid: false },
        { name: 'a job past its attempts', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'running', attempts: 4 }, valid: false },
    );
    // A 202 names the document and the version received both or neither, its contract binding the two; a job's read selects each alone.
    const accepted = { status: 'Accepted', jobId: JOB_ID, state: 'queued', repeated: false };
    const documentId = `doc_${'0123456789abcdef'.repeat(2)}`;
    out.push(
        { name: 'a 202 naming the document and the version received', schema: schemaRef('JobAccepted'), instance: { ...accepted, documentId, version: 1 }, valid: true },
        { name: 'a 202 naming the document and the version 0 of a page a newer one overtook', schema: schemaRef('JobAccepted'), instance: { ...accepted, documentId, version: 0 }, valid: true },
        { name: 'a 202 of a write of no document, naming neither', schema: schemaRef('JobAccepted'), instance: accepted, valid: true },
        { name: 'a 202 naming the document without its version', schema: schemaRef('JobAccepted'), instance: { ...accepted, documentId }, valid: false },
        { name: 'a 202 naming the version without its document', schema: schemaRef('JobAccepted'), instance: { ...accepted, version: 1 }, valid: false },
        { name: 'a 202 without its job', schema: schemaRef('JobAccepted'), instance: omit({ ...accepted, documentId, version: 1 }, 'jobId'), valid: false },
        { name: 'a 202 whose job\'s id is of another form', schema: schemaRef('JobAccepted'), instance: { ...accepted, jobId: 'job_TEST', documentId, version: 1 }, valid: false },
        { name: 'a 202 whose document\'s id is of another form', schema: schemaRef('JobAccepted'), instance: { ...accepted, documentId: 'doc_TEST', version: 1 }, valid: false },
        { name: 'a job whose state is a number', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 3 }, valid: false },
        { name: 'a job with no state', schema: schemaRef('Job'), instance: { jobId: JOB_ID }, valid: false },
        { name: 'a job finished with an outcome of a form no release had', schema: schemaRef('Job'), instance: jobOf('succeeded', { later: 'TEST' }), valid: false },
        { name: 'a job read with ?fields=documentId: the document alone', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'queued', documentId }, valid: true },
        { name: 'a job read with ?fields=version: the version alone', schema: schemaRef('Job'), instance: { jobId: JOB_ID, state: 'queued', version: 1 }, valid: true },
    );
    return out;
}

/** An API key as its issue answers it, the secret given. */
const keyIssued = (apiKey: string | null): Json => ({
    keyId: KEY_ID, appId: APP_ID, spaces: [SPACE_ID], readSpaces: [], operations: ['ingest'], clear: 'on_request', readClear: 'forbidden', clientKeyThumbprint: 'A'.repeat(43), createdAt: CREATED_AT,
    apiKey, secretShown: apiKey !== null, name: 'TEST-key', expiresAt: null, replaces: null, replaceKind: null, revokedAt: null,
});

/** A project's release of each name's family, the names' families `released` to a model, as a key's view and the Spaces' list say it. */
const releaseOf = (released: readonly string[]): Json => Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));

/** A key's view of itself (getCurrentCredential), its project releasing the names' families `released` to a model. */
const keyView = (released: readonly string[]): Json => ({
    kind: 'api_key', bound: true, keyId: KEY_ID, appId: APP_ID, projectId: PROJECT, spaces: [SPACE_ID], readSpaces: [], operations: ['search'], clear: 'on_request',
    readClear: 'forbidden', families: Object.fromEntries(EXIT_FAMILIES.map((family) => [family, { exit: 'on_request' }])),
    release: releaseOf(released), expiresAt: CREATED_AT, lineageId: KEY_ID, sessionUse: null,
});

/** The Spaces' list (listSpaces) of one Space, beside it `release`. */
const spacesListed = (release: Json): Json => ({ data: [{ spaceId: SPACE_ID, name: 'TEST-notes', release }] });

/** A problem as the core answers one, its code's step among it. */
const problem: Json = {
    type: '/problems/job_not_found', title: 'No such job', status: 404, code: 'job_not_found', action: 'none', retryable: false, nextStep: PROBLEMS.job_not_found!.nextStep, detail: 'TEST',
};

/** A search's reply as the core encrypts it: its rows, and the answer member where one was asked. */
const searchReply = (answer?: Json): Json => ({
    data: [{ spaceId: SPACE_ID, text: 'TEST [PERSON_0123456789abcdef] signed.', writtenAt: '2027-01-15', order: 1, source: 'document', speaker: 'person', mine: false, app: null, host: null, version: 1,
        day: '2027-01-15', dayIs: 'bound', displaced: null, alsoSaid: [] }], partial: false,
    presentation: { requested: 'masked', effective: 'masked' },
    ...(answer === undefined ? {} : { answer }),
});

/** A search's reply of one row, `over` in it. */
const rowOf = (over: Readonly<Record<string, Json>>): Json => {
    const { data, ...reply } = searchReply() as Record<string, Json>;
    return { ...reply, data: [{ ...(data as Array<Record<string, Json>>)[0], ...over }] } as Json;
};

/** What displaces a row, its statement `writer`'s. */
const displacedBy = (writer: string): Json => ({ by: `doc_${'0'.repeat(32)}`, day: '2027-01-15', writer, now: 'TEST' });

/** An agent's answer as the core writes it: masked, a computed value its handle, resting on a passage, a record and a table's line, two reads of them partial. */
const agentAnswer: Readonly<Record<string, Json>> = {
    want: 'reason', text: 'TEST [PERSON_0123456789abcdef] paid [RESULT_0123456789abcdef_1] in all.', stated: true, complete: false,
    partialReads: [{ step: 0, tool: 'search', why: 'ranked' }, { step: 2, tool: 'records', why: 'not_complete', call: { type: 'payment', where: {} } }], reasoned: true, steps: 3,
    restsOn: [{ documentId: 'doc_TEST', ordinal: 1 }, { spaceId: SPACE_ID, recordId: 'rec_TEST' }, { documentId: 'doc_TEST', table: 1, line: 2 }],
    handles: ['[RESULT_0123456789abcdef_1]'],
};

/** A unit stated twice, as the core gives it in an answer: each value's line, its cell as written and its document's day. */
const statedTwice: Readonly<Record<string, Json>> = {
    unit: 'Lot 7', values: [{ documentId: 'doc_TEST', table: 1, line: 2, value: '[AMOUNT_0123456789abcdef_2]', day: '2026-01-15' },
        { documentId: 'doc_OTHER', table: 1, line: 2, value: '1,250', day: null }],
};

function searchCases(): ValidationCase[] {
    const result = schemaRef('SearchResult');
    return [
        { name: 'a search\'s rows, no answer asked', schema: result, instance: searchReply(), valid: true },
        { name: 'a search\'s rows and the agent\'s answer, its nine members', schema: result, instance: searchReply(agentAnswer), valid: true },
        { name: 'a complete answer: no partial read', schema: result, instance: searchReply({ ...agentAnswer, complete: true, partialReads: [] }), valid: true },
        { name: 'a direct answer: never complete, the first search its partial read, no step, no handle', schema: result,
            instance: searchReply({ ...agentAnswer, want: 'answer', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: false, steps: 0, handles: [] }), valid: true },
        { name: 'an answer whose completeness is null', schema: result, instance: searchReply({ ...agentAnswer, complete: null }), valid: false },
        { name: 'an answer without its partial reads', schema: result, instance: searchReply(omit(agentAnswer, 'partialReads')), valid: false },
        { name: 'a partial read of a computation whose reply shows its rows in part', schema: result,
            instance: searchReply({ ...agentAnswer, partialReads: [{ step: 1, tool: 'private', why: 'cut', call: { op: 'filter' } }] }), valid: true },
        { name: 'a partial read of another tool', schema: result, instance: searchReply({ ...agentAnswer, partialReads: [{ step: 1, tool: 'answer', why: 'cut' }] }), valid: false },
        { name: 'an answer resting on a computation in clear by its step', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ step: 2 }] }), valid: true },
        { name: 'a resting step 0', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ step: 0 }] }), valid: false },
        { name: 'an answer resting on a version of the catalog, by its type\'s id and its number', schema: result,
            instance: searchReply({ ...agentAnswer, restsOn: [{ typeId: `typ_${'0'.repeat(24)}`, version: 2 }] }), valid: true },
        { name: 'a resting version 0', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ typeId: `typ_${'0'.repeat(24)}`, version: 0 }] }), valid: false },
        { name: 'a resting type of no version', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ typeId: `typ_${'0'.repeat(24)}` }] }), valid: false },
        { name: 'a resting version of an empty type id', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ typeId: '', version: 1 }] }), valid: false },
        { name: 'a resting version of a type id not of the catalog\'s form', schema: result,
            instance: searchReply({ ...agentAnswer, restsOn: [{ typeId: `typ_${'G'.repeat(24)}`, version: 1 }] }), valid: false },
        { name: 'a resting version of a member more', schema: result,
            instance: searchReply({ ...agentAnswer, restsOn: [{ typeId: `typ_${'0'.repeat(24)}`, version: 1, name: 'TEST' }] }), valid: false },
        { name: 'a partial read of a member more', schema: result, instance: searchReply({ ...agentAnswer, partialReads: [{ step: 0, tool: 'search', why: 'ranked', value: 'TEST' }] }), valid: false },
        { name: 'an answer giving a unit stated twice', schema: result, instance: searchReply({ ...agentAnswer, unitsStatedTwice: [statedTwice] }), valid: true },
        { name: 'an answer giving the units in all', schema: result, instance: searchReply({ ...agentAnswer, unitsStatedTwice: [statedTwice], unitsStatedTwiceTotal: 7 }), valid: true },
        { name: 'the units in all fewer than two', schema: result, instance: searchReply({ ...agentAnswer, unitsStatedTwice: [statedTwice], unitsStatedTwiceTotal: 1 }), valid: false },
        { name: 'an answer of no unit stated twice in its list', schema: result, instance: searchReply({ ...agentAnswer, unitsStatedTwice: [] }), valid: false },
        { name: 'a unit stated twice of one value', schema: result, instance: searchReply({ ...agentAnswer, unitsStatedTwice: [{ ...statedTwice, values: [(statedTwice.values as Json[])[0]!] }] }), valid: false },
        { name: 'a value of a day of no day\'s form', schema: result, instance: searchReply({ ...agentAnswer, unitsStatedTwice: [{ ...statedTwice,
            values: [(statedTwice.values as Json[])[1]!, { documentId: 'doc_TEST', table: 1, line: 2, value: null, day: '15 January 2026' }] }] }), valid: false },
        { name: 'an answer with a member more', schema: result, instance: searchReply({ ...agentAnswer, clear: 'TEST' }), valid: false },
        { name: 'an answer without its handles', schema: result, instance: searchReply(omit(agentAnswer, 'handles')), valid: false },
        { name: 'an answer citing a handle of another form', schema: result, instance: searchReply({ ...agentAnswer, handles: ['RESULT_0123456789abcdef_1'] }), valid: false },
        { name: 'an answer resting on a row of no shape', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ documentId: 'doc_TEST', ordinal: 1, table: 1, line: 2 }] }), valid: false },
        { name: 'an answer resting on a place 0', schema: result, instance: searchReply({ ...agentAnswer, restsOn: [{ documentId: 'doc_TEST', ordinal: 0 }] }), valid: false },
        { name: 'an answer of the want rows', schema: result, instance: searchReply({ ...agentAnswer, want: 'rows' }), valid: false },
        { name: 'an answer whose completeness is a text', schema: result, instance: searchReply({ ...agentAnswer, complete: 'true' }), valid: false },
        // A row's writer, a list of classes written as a form: another class of the same grammar, alone or before its id, and a text that is none.
        { name: 'a search\'s row displaced by a writer of a class', schema: result, instance: rowOf({ displaced: displacedBy('host_0a1b2c') }), valid: true },
        { name: 'a search\'s row displaced by a writer of a class no release had', schema: result, instance: rowOf({ displaced: displacedBy('service_0a1b2c') }), valid: false },
        { name: 'a search\'s row whose writer is no writer\'s form', schema: result, instance: rowOf({ displaced: displacedBy('TEST Ada') }), valid: false },
        { name: 'a search\'s row of no text', schema: result, instance: rowOf({ text: 5 }), valid: false },
        { name: 'a search\'s row with a member more', schema: result, instance: rowOf({ later: 'TEST' }), valid: false },
    ];
}

/** An opened tool's reply as the core encrypts it: the tool's data, masked, and the presentation. */
const toolReply = (data: Json, presentation: Json = { requested: 'masked', effective: 'masked' }): Json => ({ data, presentation });

/** A document's id of the core's form, as an opened tool's call names one. */
const TOOL_DOCUMENT = `doc_${'0'.repeat(32)}`;

/** A record's id, 32 lowercase hex, as a reply names one beside its Space. */
const TOOL_RECORD = '0123456789abcdef'.repeat(2);

/** A reply asked in clear that its path renders not, an opened tool's but a plan's: masked all the same, each family on request. */
const CLEAR_ASKED = Object.freeze({
    requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED',
    families: Object.fromEntries(['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN', 'AMOUNT', 'ADDRESS', 'DOB', 'CARD'].map((family) => [family, { exit: 'on_request' }])),
});

/** The opened tools' answers and payloads, as both SDKs hold them to their schemas: the reply's two members, a payload's members and bounds. */
function toolCases(): ValidationCase[] {
    const result = schemaRef('ToolResult');
    const page = { type: 'agreement', total: 1, returned: 1, complete: true, rows: [{ id: [SPACE_ID, 'rec_TEST'], statement: 'TEST [PERSON_0123456789abcdef] signed.' }] };
    return [
        { name: 'a tool\'s page of records, masked', schema: result, instance: toolReply(page), valid: true },
        { name: 'a tool\'s refusal of a call it cannot read, by name, in its data', schema: result, instance: toolReply({ error: '"cursor" takes the value a reply gave as "next_cursor", as it gave it' }), valid: true },
        { name: 'a tool\'s reply asked in clear, masked and said so, each family on request', schema: result, instance: toolReply(page, CLEAR_ASKED), valid: true },
        {
            name: 'a tool\'s reply asked in clear, a family forbidden by its project\'s switch and the key', schema: result,
            instance: toolReply(page, { ...CLEAR_ASKED, degradedReason: 'POLICY_REQUIRES_MASKED', families: { ...CLEAR_ASKED.families, PERSON: { exit: 'forbidden', by: ['project', 'key'] } } }), valid: true,
        },
        { name: 'a tool\'s reply asked in clear, a family forbidden by no level', schema: result, instance: toolReply(page, { ...CLEAR_ASKED, families: { ...CLEAR_ASKED.families, PERSON: { exit: 'forbidden', by: [] } } }), valid: false },
        { name: 'a tool\'s reply asked in clear, a family it does not hold', schema: result, instance: toolReply(page, { ...CLEAR_ASKED, families: { ...CLEAR_ASKED.families, SALARY: { exit: 'on_request' } } }), valid: false },
        { name: 'a tool\'s reply without its data', schema: result, instance: { presentation: { requested: 'masked', effective: 'masked' } }, valid: false },
        { name: 'a tool\'s data that is a list', schema: result, instance: toolReply([page]), valid: false },
        { name: 'a tool\'s reply without its presentation', schema: result, instance: { data: page }, valid: false },
        { name: 'an identity\'s call, a name in clear', schema: schemaRef('EntityPayload'), instance: { spaces: [SPACE_ID], tag: 'TEST Merovia Vensel', list: 'passages' }, valid: true },
        { name: 'an identity\'s call naming no identity', schema: schemaRef('EntityPayload'), instance: { spaces: [SPACE_ID], list: 'passages' }, valid: false },
        { name: 'an identity\'s call of a list no tool keeps', schema: schemaRef('EntityPayload'), instance: { spaces: [SPACE_ID], tag: 'TEST', list: 'roles' }, valid: false },
        { name: 'a call with a member its tool does not take', schema: schemaRef('ReadPayload'), instance: { spaces: [SPACE_ID], doc: TOOL_DOCUMENT, page: 1, self: 'TEST' }, valid: false },
        { name: 'a page read at its number 0, of no page', schema: schemaRef('ReadPayload'), instance: { spaces: [SPACE_ID], doc: TOOL_DOCUMENT, page: 0 }, valid: false },
        { name: 'a page read at a cursor', schema: schemaRef('ReadPayload'), instance: { spaces: [SPACE_ID], doc: TOOL_DOCUMENT, page: 2, cursor: [3, 120, '0123456789abcdef'] }, valid: true },
        { name: 'a page of a document named by no id of its form', schema: schemaRef('ReadPayload'), instance: { spaces: [SPACE_ID], doc: 'TEST Merovia Vensel', page: 1 }, valid: false },
        { name: 'a cursor of no member', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'agreement', cursor: [] }, valid: false },
        { name: 'records of a type named by no name of the catalog\'s form', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'TEST Merovia Vensel' }, valid: false },
        { name: 'records filtered by a role, a document\'s id and a period', schema: schemaRef('RecordsPayload'),
            instance: { spaces: [SPACE_ID], type: 'agreement', where: { role: 'tenant', doc: [TOOL_DOCUMENT], event_in: ['2024-01-01', '2024-12-31'] } }, valid: true },
        { name: 'records filtered by a participant written as a list', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'agreement', where: { participant: ['TEST'] } }, valid: false },
        { name: 'records filtered by a field\'s name with a space', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'agreement', where: { field: { 'a field': 'TEST' } } }, valid: false },
        { name: 'records filtered by a filter\'s name with a space', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'agreement', where: { 'a filter': 'TEST' } }, valid: false },
        { name: 'records holding a part whose field\'s name has capitals', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'agreement', where: { contains: { Holder: 'TEST' } } }, valid: false },
        { name: 'records at a cursor whose text has a space', schema: schemaRef('RecordsPayload'), instance: { spaces: [SPACE_ID], type: 'agreement', cursor: [SPACE_ID, 'TEST record'] }, valid: false },
        { name: 'records filtered by fields\' names of their form, at a cursor of a reply\'s form', schema: schemaRef('RecordsPayload'),
            instance: { spaces: [SPACE_ID], type: 'agreement', where: { field: { holder: 'TEST' }, holder: 'TEST', contains: { terms: 'TEST' } }, cursor: [SPACE_ID, '0'.repeat(32), '[PERSON_0123456789abcdef]'] }, valid: true },
        { name: 'a question to the nearest records, empty', schema: schemaRef('RecordSearchPayload'), instance: { spaces: [SPACE_ID], query: '' }, valid: false },
        // A unit's record by its places, as the masker and the core read it: its Space, then its id; each other order of the two forms refused.
        { name: 'a unit\'s history of a record named by its Space then its id', schema: schemaRef('UnitHistoryPayload'), instance: { spaces: [SPACE_ID], record: [SPACE_ID, TOOL_RECORD] }, valid: true },
        { name: 'a unit\'s history of a record named by its id then its Space', schema: schemaRef('UnitHistoryPayload'), instance: { spaces: [SPACE_ID], record: [TOOL_RECORD, SPACE_ID] }, valid: false },
        { name: 'a unit\'s history of a record named by two records\' ids', schema: schemaRef('UnitHistoryPayload'), instance: { spaces: [SPACE_ID], record: [TOOL_RECORD, TOOL_RECORD] }, valid: false },
        { name: 'a unit\'s history of a record named by two Spaces', schema: schemaRef('UnitHistoryPayload'), instance: { spaces: [SPACE_ID], record: [SPACE_ID, SPACE_ID] }, valid: false },
    ];
}

function otherCases(): ValidationCase[] {
    return [
        { name: 'an API key issued, its secret in apiKey', schema: schemaRef('ApiKeyCreated'), instance: keyIssued(`gbk_${'TEST'.repeat(10)}TES`), valid: true },
        { name: 'an API key asked for again: its secret null, shown once', schema: schemaRef('ApiKeyCreated'), instance: keyIssued(null), valid: true },
        { name: 'an API key issued without apiKey, which the answer always names', schema: schemaRef('ApiKeyCreated'), instance: omit(keyIssued(null), 'apiKey'), valid: false },
        { name: 'an API key of no operation', schema: schemaRef('ApiKeyCreated'), instance: { ...(keyIssued(null) as Record<string, Json>), operations: [] }, valid: false },
        { name: 'an API key of an operation that is none', schema: schemaRef('ApiKeyCreated'), instance: { ...(keyIssued(null) as Record<string, Json>), operations: ['delete'] }, valid: false },
        { name: 'a key\'s view naming the release of each name\'s family', schema: schemaRef('Credential'), instance: keyView(['ORGANIZATION']), valid: true },
        { name: 'a key\'s view whose project releases none', schema: schemaRef('Credential'), instance: keyView([]), valid: true },
        { name: 'a session\'s view, which names no project and so no release', schema: schemaRef('Credential'),
            instance: { kind: 'session', subject: 'TEST-person', bound: true, expiresAt: CREATED_AT, sessionUse: 'data' }, valid: true },
        { name: 'a key\'s view releasing a family in a word no switch has', schema: schemaRef('Credential'),
            instance: { ...(keyView([]) as Record<string, Json>), release: { PERSON: 'allowed', ORGANIZATION: 'forbidden', LOCATION: 'forbidden' } }, valid: false },
        { name: 'a key\'s view whose release leaves a name\'s family out', schema: schemaRef('Credential'),
            instance: { ...(keyView([]) as Record<string, Json>), release: { PERSON: 'forbidden', ORGANIZATION: 'forbidden' } }, valid: false },
        { name: 'the Spaces\' list naming its project\'s release beside each Space', schema: schemaRef('ReadableSpaceList'), instance: spacesListed(releaseOf(['PERSON', 'LOCATION'])), valid: true },
        { name: 'the Spaces\' list of a project that releases none', schema: schemaRef('ReadableSpaceList'), instance: spacesListed(releaseOf([])), valid: true },
        { name: 'the Spaces\' list with a Space that says no release', schema: schemaRef('ReadableSpaceList'),
            instance: { data: [{ spaceId: SPACE_ID, name: 'TEST-notes' }] }, valid: false },
        { name: 'the Spaces\' list whose release leaves a name\'s family out', schema: schemaRef('ReadableSpaceList'),
            instance: spacesListed({ PERSON: 'on_request', LOCATION: 'forbidden' }), valid: false },
        { name: 'the Spaces\' list releasing a family in a word no switch has', schema: schemaRef('ReadableSpaceList'),
            instance: spacesListed({ PERSON: 'forbidden', ORGANIZATION: 'released', LOCATION: 'forbidden' }), valid: false },
        { name: 'a project\'s change of its masking profile alone', schema: schemaRef('ProjectUpdate'), instance: { masking: { off: ['person', 'amount'] } }, valid: true },
        { name: 'a project\'s change of its records\' switch alone', schema: schemaRef('ProjectUpdate'), instance: { recordExtraction: false }, valid: true },
        { name: 'a project\'s change that names no setting', schema: schemaRef('ProjectUpdate'), instance: {}, valid: false },
        { name: 'a project\'s change of its masking profile naming a category twice', schema: schemaRef('ProjectUpdate'), instance: { masking: { off: ['person', 'person'] } }, valid: false },
        { name: 'a problem', schema: schemaRef('Problem'), instance: problem, valid: true },
        { name: 'a problem with its issues', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), issues: [{ path: '/name', code: 'too_big' }, { in: 'query', name: 'limit', code: 'too_big' }] }, valid: true },
        { name: 'a problem of an action no table names', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), action: 'retry_later' }, valid: false },
        { name: 'a problem whose code is in capitals', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), code: 'JOB_NOT_FOUND' }, valid: false },
        { name: 'a problem whose retryable is a text', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), retryable: 'false' }, valid: false },
        { name: 'a problem whose next step is no text', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), nextStep: 1 }, valid: false },
        { name: 'a problem whose issue matches both forms', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), issues: [{ path: '/name', code: 'x', in: 'query' }] }, valid: false },
        { name: 'a problem whose issue is past its 200 characters', schema: schemaRef('Problem'), instance: { ...(problem as Record<string, Json>), issues: [{ path: '/name', code: 'x', message: 'x'.repeat(201) }] }, valid: false },
    ];
}

function omit(value: Json, member: string): Json {
    const { [member]: _, ...rest } = value as Record<string, Json>;
    return rest;
}

/** The vocabulary's own rules, each a case: JSON's equality, a length in code points, a pattern read with JavaScript's u flag. */
function semanticCases(): ValidationCase[] {
    const GRIN = String.fromCodePoint(0x1f600);
    return [
        { name: 'true is not 1, under const', schema: { const: 1 }, instance: true, valid: false },
        { name: '1 is not true, under const', schema: { const: true }, instance: 1, valid: false },
        { name: 'false is not 0, under enum', schema: { enum: [0, null] }, instance: false, valid: false },
        { name: '0 is not false, under enum', schema: { enum: [false] }, instance: 0, valid: false },
        { name: 'null is not false', schema: { const: false }, instance: null, valid: false },
        { name: 'a boolean is no integer', schema: { type: 'integer' }, instance: true, valid: false },
        { name: 'an integer is no boolean', schema: { type: 'boolean' }, instance: 1, valid: false },
        { name: '1.0 is the integer 1, as an answer is parsed', schema: { type: 'integer', const: 1 }, text: '1.0', valid: true },
        { name: '1e2 is the integer 100', schema: { type: 'integer', enum: [100] }, text: '1e2', valid: true },
        { name: '1.5 is no integer', schema: { type: 'integer' }, text: '1.5', valid: false },
        { name: 'an integer is a number', schema: { type: 'number' }, instance: 7, valid: true },
        { name: '-0 is 0, at a minimum of 0', schema: { type: 'integer', minimum: 0 }, text: '-0', valid: true },
        { name: '2^53 + 1 read as a double is 2^53: not above a maximum of 2^53', schema: { maximum: 9007199254740992 }, text: '9007199254740993', valid: true },
        { name: '2^53 + 2 is above a maximum of 2^53', schema: { maximum: 9007199254740992 }, text: '9007199254740994', valid: false },
        { name: 'a list of 1 and true repeats nothing', schema: { uniqueItems: true }, instance: [1, true], valid: true },
        { name: 'a list of 1 and 1.0 repeats', schema: { uniqueItems: true }, text: '[1,1.0]', valid: false },
        { name: 'an object\'s members are a set: one object in two orders repeats', schema: { uniqueItems: true }, text: '[{"a":1,"b":2},{"b":2,"a":1}]', valid: false },
        { name: 'an object with a member more is another object', schema: { const: { a: 1 } }, instance: { a: 1, b: 2 }, valid: false },
        { name: 'a character outside the BMP is one, at a maxLength of 1', schema: { maxLength: 1 }, instance: GRIN, valid: true },
        { name: 'a character outside the BMP is one, below a minLength of 2', schema: { minLength: 2 }, instance: GRIN, valid: false },
        { name: 'a letter and its combining accent are two, past a maxLength of 1', schema: { maxLength: 1 }, instance: 'é', valid: false },
        { name: 'a pattern is found anywhere in the text', schema: { pattern: 'b' }, instance: 'abc', valid: true },
        { name: '$ is the text\'s end, never before a final newline', schema: { pattern: '^a$' }, instance: 'a\n', valid: false },
        { name: '. takes no line terminator, U+2028 among them', schema: { pattern: '^.$' }, instance: ' ', valid: false },
        { name: '. takes a character outside the BMP whole', schema: { pattern: '^.$' }, instance: GRIN, valid: true },
        { name: '\\d is ASCII\'s digits alone', schema: { pattern: '^\\d$' }, instance: '٣', valid: false },
        { name: '\\w is ASCII\'s word characters alone', schema: { pattern: '^\\w+$' }, instance: 'été', valid: false },
        { name: '\\b falls between ASCII\'s word characters and the rest', schema: { pattern: '\\bcat\\b' }, instance: 'écat', valid: true },
        { name: '\\s takes a no-break space', schema: { pattern: '^\\s$' }, instance: ' ', valid: true },
        { name: '\\s takes U+FEFF', schema: { pattern: '^\\s$' }, instance: '﻿', valid: true },
        { name: '\\s takes no information separator', schema: { pattern: '^\\s$' }, instance: '\u001c', valid: false },
        { name: 'a \\u{...} escape is a code point', schema: { pattern: '^\\u{1F600}$' }, instance: GRIN, valid: true },
        { name: 'two escapes of a surrogate pair are one code point', schema: { pattern: '^\\uD83D\\uDE00$' }, instance: GRIN, valid: true },
        { name: 'a class holds a character outside the BMP whole', schema: { pattern: `^[${GRIN}]$` }, instance: GRIN, valid: true },
        { name: 'a named group and its backreference', schema: { pattern: '^(?<year>[0-9]{4})-\\k<year>$' }, instance: '2026-2026', valid: true },
        { name: 'a bounded quantifier bounds', schema: { pattern: '^a{2,3}$' }, instance: 'aaaa', valid: false },
        { name: '[^] takes a newline', schema: { pattern: '^[^]$' }, instance: '\n', valid: true },
        { name: 'a range whose end is the hyphen', schema: { pattern: '^[+--]$' }, instance: ',', valid: true },
        { name: 'a member beside additionalProperties false, named as one of Object\'s', schema: { type: 'object', properties: {}, additionalProperties: false }, instance: { constructor: 1 }, valid: false },
        { name: 'a member required, named as one of Object\'s: none is inherited', schema: { type: 'object', required: ['toString'] }, instance: {}, valid: false },
        { name: 'oneOf, two branches matching', schema: { oneOf: [{ type: 'integer' }, { type: 'number' }] }, instance: 5, valid: false },
        { name: 'oneOf, one branch matching', schema: { oneOf: [{ type: 'integer' }, { type: 'string' }] }, instance: 5, valid: true },
        { name: 'anyOf, no branch matching', schema: { anyOf: [{ type: 'string' }, { type: 'null' }] }, instance: 5, valid: false },
        { name: 'allOf, a branch failing', schema: { allOf: [{ type: 'integer' }, { minimum: 10 }] }, instance: 5, valid: false },
        { name: 'a $ref that resolves to nothing', schema: { $ref: '#/components/schemas/NoSuchSchema' }, instance: 1, valid: false },
        { name: 'a type of two, the value null', schema: { type: ['string', 'null'] }, instance: null, valid: true },
        { name: 'an item off its schema', schema: { type: 'array', items: { type: 'integer' } }, instance: [1, 'two'], valid: false },
        { name: 'a tuple\'s places, each of its own schema by its position', schema: { prefixItems: [{ type: 'string' }, { type: 'integer' }] }, instance: ['one', 2], valid: true },
        { name: 'a tuple\'s places in another order', schema: { prefixItems: [{ type: 'string' }, { type: 'integer' }] }, instance: [2, 'one'], valid: false },
        { name: 'a tuple\'s places bound no length: a list of its first place alone', schema: { prefixItems: [{ type: 'string' }, { type: 'integer' }] }, instance: ['one'], valid: true },
        { name: 'items read past a tuple\'s places alone', schema: { prefixItems: [{ type: 'string' }], items: { type: 'integer' } }, instance: ['one', 2, 3], valid: true },
        { name: 'an item past a tuple\'s places off items', schema: { prefixItems: [{ type: 'string' }], items: { type: 'integer' } }, instance: ['one', 'two'], valid: false },
        { name: 'no item past a tuple\'s places under items false', schema: { prefixItems: [{ type: 'string' }], items: false }, instance: ['one', 'two'], valid: false },
        { name: 'the schema false, which no value holds', schema: false, instance: 1, valid: false },
        { name: 'the empty schema, which every value holds', schema: {}, instance: { anything: [null] }, valid: true },
    ];
}

// ------------------------------------------------------------------ requests

/** A proof a request carries, as each suite reads it: where it is, the key that signs it, its two segments decoded. */
type ProofVector = {
    readonly in: 'header' | 'body';
    readonly name: string;
    /** Which reader of packages/seal reads it at the server. */
    readonly kind: 'request' | 'key' | 'exchange' | 'rotation-old' | 'rotation-new';
    readonly key: string;
    readonly protected: Json;
    readonly payload: Json;
    /** Whether the payload's bh is the SHA-256 of the body as sent: the body holds a proof of its own, so its bytes are new each time. */
    readonly bodyHash?: true;
};

type CredentialVector = { readonly kind: 'session' | 'apiKey'; readonly bearer: string; readonly key: string; readonly use?: 'data' | 'admin' };

type RequestCase = {
    readonly name: string;
    readonly operationId: string;
    readonly credential: CredentialVector | null;
    /** The inputs by the declaration's names; a key the body binds by the name of a key of the file, in `keys`. */
    readonly input: Readonly<Record<string, Json>>;
    readonly keys: Readonly<Record<string, string>>;
    readonly expected: {
        readonly method: string;
        readonly target: string;
        /** Every header's name, by its lowercase name, sorted. */
        readonly headers: readonly string[];
        /** Each header's value but a proof's. */
        readonly values: Readonly<Record<string, string>>;
        /** The body's JSON parsed, each proof's place marked, or null for none. */
        readonly body: Json;
        readonly proofs: readonly ProofVector[];
    };
    /**
     * The answer the transport hands back, which holds its declared schema; `encrypted`, its plaintext, which each suite encrypts for the
     * request's reply key and proof when the request comes (gbcrep/1), as the core does.
     */
    readonly answer: { readonly status: number; readonly body: Json; readonly encrypted?: true };
    /** The key the client's credential is bound to after the call, when the call changes it: a rotation. */
    readonly boundAfter?: string;
};

function requestCases(keys: Readonly<Record<string, VectorKey>>): RequestCase[] {
    const client = keys.client as VectorKey;
    const next = keys.next as VectorKey;
    const session = (use?: 'data' | 'admin'): CredentialVector => ({ kind: 'session', bearer: SESSION_BEARER, key: 'client', ...(use === undefined ? {} : { use }) });
    const apiKey: CredentialVector = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    // A request's proof: `body` the body's text when it is the same each time, its bh written here; HASHED when the body holds a proof
    // of its own, its bh then the suite's digest of the body as sent; null for no body, and no bh.
    const requestProof = (method: string, target: string, bearer: string, effect: Readonly<Record<string, string>>, body: string | typeof HASHED | null): ProofVector => ({
        in: 'header', name: 'gb-request-proof', kind: 'request', key: 'client', protected: { alg: 'ES256', jwk: publicOf(client), typ: 'gbreq-proof+jws' },
        payload: {
            htm: method, htu: `${ORIGIN}${target}`, iat: IAT, ath: shaB64(bearer), hh: shaB64(canonicalJson(effect)),
            ...(typeof body === 'string' ? { bh: shaB64(body) } : {}),
        },
        ...(body === HASHED ? { bodyHash: true as const } : {}),
    });
    const rotationProof = (name: string, kind: 'rotation-old' | 'rotation-new', signer: string, key: VectorKey): ProofVector => ({
        in: 'body', name, kind, key: signer, protected: { alg: 'ES256', jwk: publicOf(key), typ: 'gbrot-proof+jws' },
        payload: { htm: 'POST', htu: `${ORIGIN}/v1/sessions/current/rotations`, iat: IAT, ath: shaB64(SESSION_BEARER), new_jkt: next.thumbprint },
    });
    const keyProof = (target: string): ProofVector => ({
        in: 'body', name: 'clientKeyProof', kind: 'key', key: 'next', protected: { alg: 'ES256', typ: 'gbkey-proof+jws' },
        payload: { htm: 'POST', htu: `${ORIGIN}${target}`, iat: IAT, ath: shaB64(SESSION_BEARER) },
    });
    const bearerOf = (credential: CredentialVector) => `Bearer ${credential.bearer}`;
    const keysTarget = `/v1/projects/${PROJECT}/keys`;
    const keyBody = { appId: APP_ID, name: 'TEST-key', operations: ['ingest'], spaces: [SPACE_ID], clientKey: publicOf(next), clientKeyProof: PROOF_MARK };
    const keyInput = { projectId: PROJECT, idempotencyKey: IDEMPOTENCY_KEY, appId: APP_ID, name: 'TEST-key', operations: ['ingest'], spaces: [SPACE_ID] };
    const adoptTarget = `/v1/projects/${PROJECT}/keys/${KEY_ID}/adoptions`;
    const sessionAnswer = (use: 'data' | 'admin', closure?: string): Json => ({ bearer: SESSION_BEARER, expiresAt: CREATED_AT, use, ...(closure === undefined ? {} : { closure }) });
    const exchange = (closeCompromise: boolean): RequestCase => {
        const input = { providerToken: PROVIDER_TOKEN, nonceSalt: NONCE_SALT, use: 'admin', ...(closeCompromise ? { closeCompromise: true } : {}) };
        return {
            name: closeCompromise ? 'createSession\'s exchange closing a compromise: closure under the proof as in the body' : 'createSession\'s exchange: no credential, the key\'s JWK and the exchange\'s proof in the body',
            operationId: 'createSession', credential: null, input, keys: { clientKey: 'client' },
            expected: {
                method: 'POST', target: '/v1/sessions', headers: ['content-type', 'user-agent'], values: { 'content-type': 'application/json' },
                body: { ...input, clientKey: publicOf(client), proof: PROOF_MARK },
                proofs: [{
                    in: 'body', name: 'proof', kind: 'exchange', key: 'client', protected: { alg: 'ES256', typ: 'gbexch-proof+jws' },
                    payload: { htm: 'POST', htu: `${ORIGIN}/v1/sessions`, iat: IAT, ath: shaB64(PROVIDER_TOKEN), ...(closeCompromise ? { closure: 'compromise' } : {}) },
                }],
            },
            answer: { status: 201, body: closeCompromise ? sessionAnswer('admin', 'complete') : sessionAnswer('admin') },
        };
    };
    const edgeTokens = '/v1/edge-tokens';
    const jobTarget = `/v1/projects/${PROJECT}/jobs/${JOB_ID}?fields=state`;
    const listTarget = `/v1/projects/${PROJECT}/keys?limit=5&cursor=c_TEST`;
    const revokeTarget = `/v1/projects/${PROJECT}/keys/${KEY_ID}`;
    const appTarget = `/v1/projects/${PROJECT}/apps/${APP_ID}`;
    const projectTarget = `/v1/projects/${PROJECT}`;
    return [
        {
            name: 'an edge token: no input of the caller\'s, the reply key the SDK minted in the body under the request\'s proof, the answer encrypted for it and opened',
            operationId: 'createEdgeToken', credential: session('data'), input: {}, keys: {},
            expected: {
                method: 'POST', target: edgeTokens, headers: ['authorization', 'content-type', 'gb-request-proof', 'user-agent'],
                values: { authorization: bearerOf(session('data')), 'content-type': 'application/json' }, body: { replyKey: REPLY_KEY_MARK },
                proofs: [requestProof('POST', edgeTokens, SESSION_BEARER, {}, HASHED)],
            },
            answer: { status: 201, body: { token: `gbe_${'TEST'.repeat(10)}TES`, expiresAt: EDGE_EXPIRES_AT, audience: 'edge-rest' }, encrypted: true },
        },
        {
            name: 'a GET with a query: a job\'s state alone, with an API key', operationId: 'getJob', credential: apiKey,
            input: { projectId: PROJECT, jobId: JOB_ID, fields: 'state' }, keys: {},
            expected: {
                method: 'GET', target: jobTarget, headers: ['authorization', 'gb-request-proof', 'user-agent'], values: { authorization: bearerOf(apiKey) }, body: null,
                proofs: [requestProof('GET', jobTarget, API_KEY_BEARER, {}, null)],
            },
            answer: { status: 200, body: { jobId: JOB_ID, state: 'queued' } },
        },
        {
            name: 'a GET with two queries in the declaration\'s order, a number among them: a page of keys', operationId: 'listKeys', credential: session(),
            input: { cursor: 'c_TEST', limit: 5, projectId: PROJECT }, keys: {},
            expected: {
                method: 'GET', target: listTarget, headers: ['authorization', 'gb-request-proof', 'user-agent'], values: { authorization: bearerOf(session()) }, body: null,
                proofs: [requestProof('GET', listTarget, SESSION_BEARER, {}, null)],
            },
            answer: { status: 200, body: { data: [], nextCursor: null } },
        },
        {
            name: 'createKey: the next key bound, its JWK and its proof in the body, the request\'s proof over the body and the Idempotency-Key', operationId: 'createKey',
            credential: session('admin'), input: keyInput, keys: { clientKey: 'next' },
            expected: {
                method: 'POST', target: keysTarget, headers: ['authorization', 'content-type', 'gb-request-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: bearerOf(session()), 'content-type': 'application/json', 'idempotency-key': IDEMPOTENCY_KEY }, body: keyBody,
                proofs: [requestProof('POST', keysTarget, SESSION_BEARER, { 'idempotency-key': IDEMPOTENCY_KEY }, HASHED), keyProof(keysTarget)],
            },
            answer: { status: 201, body: keyIssued(`gbk_${'TEST'.repeat(10)}TES`) },
        },
        {
            name: 'createKey\'s dry run: ?dryRun=true in its target, and so in both its proofs', operationId: 'createKey',
            credential: session('admin'), input: { ...keyInput, dryRun: true }, keys: { clientKey: 'next' },
            expected: {
                method: 'POST', target: `${keysTarget}?dryRun=true`, headers: ['authorization', 'content-type', 'gb-request-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: bearerOf(session()), 'content-type': 'application/json', 'idempotency-key': IDEMPOTENCY_KEY }, body: keyBody,
                proofs: [requestProof('POST', `${keysTarget}?dryRun=true`, SESSION_BEARER, { 'idempotency-key': IDEMPOTENCY_KEY }, HASHED), keyProof(`${keysTarget}?dryRun=true`)],
            },
            answer: { status: 200, body: { wouldAccept: true } },
        },
        {
            name: 'adoptKey: the adopted key\'s id in the path, the next key bound', operationId: 'adoptKey',
            credential: session('admin'), input: { projectId: PROJECT, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY }, keys: { clientKey: 'next' },
            expected: {
                method: 'POST', target: adoptTarget, headers: ['authorization', 'content-type', 'gb-request-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: bearerOf(session()), 'content-type': 'application/json', 'idempotency-key': IDEMPOTENCY_KEY },
                body: { clientKey: publicOf(next), clientKeyProof: PROOF_MARK },
                proofs: [requestProof('POST', adoptTarget, SESSION_BEARER, { 'idempotency-key': IDEMPOTENCY_KEY }, HASHED), keyProof(adoptTarget)],
            },
            answer: { status: 201, body: { ...(keyIssued(`gbk_${'TEST'.repeat(10)}TES`) as Record<string, Json>), replaceKind: 'adoption', replaces: KEY_ID, replaced: { keyId: KEY_ID, revokedAt: CREATED_AT } } },
        },
        exchange(false),
        exchange(true),
        {
            name: 'rotateClientKey\'s body-c9: the new key, the old key\'s proof and the new one\'s, no request proof; the client bound to the new key after', operationId: 'rotateClientKey',
            credential: session(), input: {}, keys: { newClientKey: 'next' },
            expected: {
                method: 'POST', target: '/v1/sessions/current/rotations', headers: ['authorization', 'content-type', 'user-agent'],
                values: { authorization: bearerOf(session()), 'content-type': 'application/json' },
                body: { newClientKey: publicOf(next), oldKeyProof: PROOF_MARK, newKeyProof: PROOF_MARK },
                proofs: [rotationProof('oldKeyProof', 'rotation-old', 'client', client), rotationProof('newKeyProof', 'rotation-new', 'next', next)],
            },
            answer: { status: 204, body: null },
            boundAfter: 'next',
        },
        {
            name: 'a DELETE: a key revoked, no body and no bh', operationId: 'revokeKey', credential: session('admin'), input: { projectId: PROJECT, keyId: KEY_ID }, keys: {},
            expected: {
                method: 'DELETE', target: revokeTarget, headers: ['authorization', 'gb-request-proof', 'user-agent'], values: { authorization: bearerOf(session()) }, body: null,
                proofs: [requestProof('DELETE', revokeTarget, SESSION_BEARER, {}, null)],
            },
            answer: { status: 204, body: null },
        },
        {
            name: 'a PATCH with If-Match: an app renamed, the header under the proof\'s hh', operationId: 'updateApp', credential: session('admin'),
            input: { projectId: PROJECT, appId: APP_ID, ifMatch: '"revision-7"', name: 'TEST-app' }, keys: {},
            expected: {
                method: 'PATCH', target: appTarget, headers: ['authorization', 'content-type', 'gb-request-proof', 'if-match', 'user-agent'],
                values: { authorization: bearerOf(session()), 'content-type': 'application/json', 'if-match': '"revision-7"' }, body: { name: 'TEST-app' },
                // The body holds no proof, so its bytes are the same each time: the JSON both clients write, its bh written here.
                proofs: [requestProof('PATCH', appTarget, SESSION_BEARER, { 'if-match': '"revision-7"' }, '{"name":"TEST-app"}')],
            },
            answer: { status: 200, body: { appId: APP_ID, name: 'TEST-app', kind: 'agent', clear: 'on_request', revision: 8, createdAt: CREATED_AT } },
        },
        // A project's masking profile, by an administrator's session: a change, the same list again in another order -- no version made --,
        // and the project read with it. The list goes as given; the answer is the settings, the profile in the categories' order.
        ...[['city', 'person'], ['person', 'city']].map((off, k): RequestCase => {
            const body = JSON.stringify({ masking: { off } });
            return {
                name: k === 0 ? 'a project\'s masking profile changed by an administrator: its whole list as given, the settings answered, the versions it withheld'
                    : 'the same masking profile again, its list in another order: the same version answered, none made',
                operationId: 'updateProject', credential: session('admin'), input: { projectId: PROJECT, masking: { off } }, keys: {},
                expected: {
                    method: 'PATCH', target: projectTarget, headers: ['authorization', 'content-type', 'gb-request-proof', 'user-agent'],
                    values: { authorization: bearerOf(session()), 'content-type': 'application/json' }, body: { masking: { off } },
                    proofs: [requestProof('PATCH', projectTarget, SESSION_BEARER, {}, body)],
                },
                answer: { status: 200, body: { projectId: PROJECT, recordExtraction: true, masking: { version: 1, off: ['person', 'city'] }, withheld: 0 } },
            };
        }),
        {
            name: 'the projects read by an administrator after the change: the project\'s masking profile, its version and its categories', operationId: 'listProjects',
            credential: session('admin'), input: {}, keys: {},
            expected: {
                method: 'GET', target: '/v1/projects', headers: ['authorization', 'gb-request-proof', 'user-agent'], values: { authorization: bearerOf(session()) }, body: null,
                proofs: [requestProof('GET', '/v1/projects', SESSION_BEARER, {}, null)],
            },
            answer: { status: 200, body: { data: [{ ...(PROJECT_ANSWER as Record<string, Json>), projectId: PROJECT, masking: { version: 1, off: ['person', 'city'] } }], nextCursor: null } },
        },
    ];
}

// ------------------------------------------------------------------ secrets

/** A canary: a secret's form, never a secret, which no printing may hold. */
const canary = (prefix: string): string => `${prefix}TESTCANARY${'0123456789'.repeat(3)}`;

/** A call whose answer holds a secret: the member it is in, and the canary it holds there. */
type SecretCase = Omit<RequestCase, 'expected' | 'boundAfter'> & { readonly secret: string; readonly canary: string };

function secretsVectors(): Record<string, unknown> {
    const cases: SecretCase[] = [
        {
            name: 'an API key issued: its gbk_ in apiKey', operationId: 'createKey', credential: { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'admin' },
            input: { projectId: PROJECT, idempotencyKey: IDEMPOTENCY_KEY, appId: APP_ID, operations: ['ingest'], spaces: [SPACE_ID] }, keys: { clientKey: 'next' },
            answer: { status: 201, body: keyIssued(canary('gbk_')) }, secret: 'apiKey', canary: canary('gbk_'),
        },
        {
            name: 'an API key adopted: the new key\'s gbk_ in apiKey', operationId: 'adoptKey', credential: { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'admin' },
            input: { projectId: PROJECT, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY }, keys: { clientKey: 'next' },
            answer: { status: 201, body: { ...(keyIssued(canary('gbk_')) as Record<string, Json>), replaced: { keyId: KEY_ID, revokedAt: CREATED_AT } } }, secret: 'apiKey', canary: canary('gbk_'),
        },
        {
            name: 'an edge token minted: its gbe_ in token, the answer encrypted for the reply key the SDK minted', operationId: 'createEdgeToken',
            credential: { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'data' }, input: {}, keys: {},
            answer: { status: 201, body: { token: canary('gbe_'), expiresAt: EDGE_EXPIRES_AT, audience: 'edge-rest' }, encrypted: true }, secret: 'token', canary: canary('gbe_'),
        },
        {
            name: 'a session minted: its gbs_ in bearer', operationId: 'createSession', credential: null,
            input: { providerToken: PROVIDER_TOKEN, nonceSalt: NONCE_SALT }, keys: { clientKey: 'client' },
            answer: { status: 201, body: { bearer: canary('gbs_'), expiresAt: CREATED_AT, use: 'data' } }, secret: 'bearer', canary: canary('gbs_'),
        },
    ];
    return {
        cases,
        // Each form a script prints a value in, by each SDK's language: every one prints no canary, or refuses to print.
        forms: {
            typescript: [
                { id: 'JSON.stringify(result)' }, { id: 'JSON.stringify(secret)' }, { id: 'String(secret)' }, { id: 'template of the secret' }, { id: 'secret + text' },
                { id: 'util.inspect(result)' }, { id: 'util.inspect(secret)' }, { id: 'util.format %s of the secret' }, { id: 'util.format %o of the result' },
                { id: 'console.log(result)' }, { id: 'Object.values(result) joined' },
            ],
            python: [
                { id: 'repr(result)' }, { id: 'str(result)' }, { id: 'print(result)' }, { id: 'pprint(result)' }, { id: 'repr(secret)' }, { id: 'str(secret)' },
                { id: 'format(secret)' }, { id: 'f-string of the secret' }, { id: '%-format of the secret' }, { id: 'logging of the result' },
                { id: 'json.dumps(result)', raises: 'TypeError' }, { id: 'json.dumps(secret)', raises: 'TypeError' }, { id: 'pickle of the secret', raises: 'TypeError' },
                { id: 'pickle of the result', raises: 'TypeError' },
            ],
        },
    };
}

// ------------------------------------------------------------------ connect

function connectVectors(): Json {
    return {
        accepted: ['http://127.0.0.1:8080', 'http://127.0.0.1:8080/', 'https://127.0.0.1:8443', 'http://[::1]:8080', 'http://localhost:8080', 'http://127.0.0.2:8080', 'http://127.0.0.1',
            'http://[0:0:0:0:0:0:0:1]:8080', 'HTTP://LOCALHOST:8080'],
        refused: [
            { name: 'another host', connect: 'https://api.example.test' },
            { name: 'an address of another network', connect: 'http://10.0.0.1:8080' },
            { name: 'an IPv6 address that is not the loopback', connect: 'http://[::2]:8080' },
            { name: 'an address next to 127/8', connect: 'http://128.0.0.1:8080' },
            { name: 'a name that ends in localhost\'s', connect: 'http://localhost.example.test:8080' },
            { name: 'a path', connect: 'http://127.0.0.1:8080/v1' },
            { name: 'a user', connect: 'http://user@127.0.0.1:8080' },
            { name: 'a user and a password', connect: 'http://user:pw@127.0.0.1:8080' },
            { name: 'a query', connect: 'http://127.0.0.1:8080?x=1' },
            { name: 'a fragment', connect: 'http://127.0.0.1:8080#f' },
            { name: 'another scheme', connect: 'ftp://127.0.0.1:21' },
            { name: 'a file', connect: 'file:///tmp/genesysbrain' },
            { name: 'no scheme', connect: '127.0.0.1:8080' },
            { name: 'a port past its range', connect: 'http://127.0.0.1:99999' },
            { name: 'empty', connect: '' },
            { name: 'an empty query, which the URL parser drops', connect: 'http://127.0.0.1:8080?' },
            { name: 'an empty fragment, which the URL parser drops', connect: 'http://127.0.0.1:8080#' },
            { name: 'an address cut short, which the URL parser completes', connect: 'http://127.1:8080' },
            { name: 'a path of a dot, which the URL parser removes', connect: 'http://127.0.0.1:8080/.' },
            { name: 'white space after the origin', connect: 'http://127.0.0.1:8080 ' },
            { name: 'a backslash for a slash', connect: 'http://127.0.0.1:8080\\' },
            { name: 'an IPv4 address mapped in IPv6', connect: 'http://[::ffff:127.0.0.1]:8080' },
        ],
    };
}

// ------------------------------------------------------------------ the sealing, and a call's behaviour
// What the SDKs add to an operation, held on both sides by one expectation: the sealed request, its certificates verified first, its
// envelope opened with the TEST ingress key; the retries and the clock, each a script of answers and what the client does after each; a
// list walked a call a page; the refusals made before any request; a document's pages, stopped, resumed and refreshed. The waits are the
// rule's: a Retry-After honoured up to 60 s, a longer one ending the call, else from half to the whole of a ceiling doubling from 1 s to 10 s.

const ANCHOR_VECTORS_FILE = join(import.meta.dirname, '..', '..', 'packages', 'anchor', 'vectors.json');

type Jwk = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string; readonly d?: string };
type Root = { readonly kid: string; readonly public: Jwk; readonly private: Jwk };

/** A scripted answer of the core's: its status, headers and body, or a transport that throws with this message. */
/**
 * An answer a scripted transport hands out, in its order: as given; or, with `encrypted`, its body the plaintext the suite encrypts for the
 * request's reply key, bound to the request's own proof or to `proof`, another request's; or a transport's failure.
 */
type Scripted =
    | { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: Json; readonly text?: string; readonly encrypted?: { readonly operationId: string; readonly proof?: string } }
    | { readonly throws: string };

const answerOf = (status: number, body: Json, headers: Readonly<Record<string, string>> = {}): Scripted => ({ status, headers: { 'content-type': 'application/json', ...headers }, body });
const problemAnswer = (status: number, code: string, action: string, retryable: boolean, headers: Readonly<Record<string, string>> = {}, more: Readonly<Record<string, Json>> = {}): Scripted => ({
    status, headers: { 'content-type': 'application/problem+json', ...headers }, body: { type: `/problems/${code}`, title: code, status, code, action, retryable, ...more },
});
/** An HTTP-date at an instant, the core's Date: its whole seconds. */
const httpDate = (ms: number): string => new Date(ms).toUTCString();
const DAY_MS = 86_400_000;
/** The offset a Date at `NOW_MS + delta` corrects the clock by: its whole seconds less the clock. */
const offsetFor = (delta: number): number => Math.floor((NOW_MS + delta) / 1000) * 1000 - NOW_MS;
/** The rule's wait before retry `n` (from 1), at `random` in [0, 1): half to the whole of a ceiling doubling from 1 s to 10 s. */
const backoffWait = (n: number, random: number): number => {
    const ceiling = Math.min(10_000, 1_000 * 2 ** (n - 1));
    return Math.round(ceiling / 2 + (random * ceiling) / 2);
};
/** A random value of the jitter's, near its top and exact in binary, so that every wait is one integer on both sides. */
const NEAR_TOP = 1 - 2 ** -9;

const INGEST_TARGET = `/v1/projects/${PROJECT}/spaces/${SPACE_ID}/memories`;
const MEMORY_ID = '0123456789abcdef0123456789abcdef';
/** An end user of the key's app, of the form the server mints her id in. */
const END_USER = `eu_${'4e'.repeat(12)}`;
const SOURCE_DOC = 'pdf_0123456789abcdef';
const ACCEPTED: Json = { status: 'Accepted', jobId: JOB_ID, state: 'queued', repeated: false };
const jobAccepted = (n: number): Json => ({ status: 'Accepted', jobId: `job_${String(n).repeat(32)}`, state: 'queued', repeated: false });
const PROJECT_ANSWER: Json = {
    projectId: `prj_${'0'.repeat(24)}`, name: 'TEST-project', role: 'owner', status: 'active', ownerId: 'person', administrators: ['person'], recordExtraction: true, masking: { version: 0, off: [] }, createdAt: CREATED_AT,
};

/**
 * The masker's certificates at the file's instant: one ingress certificate, of the client's vectors' TEST ingress key, valid in dev,
 * signed by the anchor's vectors' TEST main root (packages/anchor/vectors.json, roots), and the anchor that pins it. The signature is
 * the file's own while it verifies over the same payload, so that a run writes the same bytes.
 */
function sealingVectors(ingress: VectorKey, kept: string | undefined): Record<string, unknown> {
    const roots = (JSON.parse(readFileSync(ANCHOR_VECTORS_FILE, 'utf8')) as { readonly roots: Readonly<Record<string, Root>> }).roots;
    const main = roots.main as Root;
    const recovery = roots.recovery as Root;
    const body = {
        typ: 'gbkey/1', iss: main.kid, env: 'dev', use: 'ingress-p256', kid: ingress.thumbprint, pub: publicOf(ingress), ver: 1, min_ver: 1,
        nbf: IAT - 86_400, exp: IAT + 90 * 86_400, replaces: null,
    };
    const payload = Buffer.from(canonicalJson(body), 'utf8');
    const head = payload.toString('base64url');
    const keptSignature = kept !== undefined && kept.split('.')[0] === head ? kept.split('.')[1] : undefined;
    const holds = keptSignature !== undefined
        && verify('sha256', payload, { key: createPublicKey({ key: main.public, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(keptSignature, 'base64url'));
    const signature = holds ? keptSignature as string
        : sign('sha256', payload, { key: createPrivateKey({ key: main.private, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return {
        environment: 'dev',
        anchor: { principal: [{ kid: main.kid, jwk: main.public }], recovery: [{ kid: recovery.kid, jwk: recovery.public }] },
        certificates: { certificates: [`${head}.${signature}`], rootRevocations: [] },
        ingressKey: 'ingress',
    };
}

/**
 * Lists and objects in turn, `levels` deep, an object outermost, the deepest holding a text of brackets, a quote and a backslash, which a
 * count of a text's depth reads past: beside an answer's own object, ANSWER_MOST_DEPTH - 1 deep is at the bound, a level more past it.
 */
function nested(levels: number): Json {
    let value: Json = 'TEST "]}" [{ \\';
    for (let level = levels; level >= 1; level -= 1) value = level % 2 === 1 ? { deeper: value } : [value];
    return value;
}

/** `body`'s text with a member written twice: first `levels` lists and objects deep beneath it, then a number, which a value's reader keeps. */
function twice(body: Json, levels: number): string {
    return `{"deep":${JSON.stringify(nested(levels))},${JSON.stringify(body).slice(1, -1)},"deep":1}`;
}

/** What stands for a memory id the client mints: the suite checks it is of a client's form. */
const MINTED_MEMORY_ID = '<minted>';

/** What stands for the speaker's zone a client sends where its caller gives none: the suite checks it is the machine's at the call's instant. */
const MACHINE_ZONE = '<machine>';

/** What a sealed request's envelope holds, the members a suite reads in its protected header and its payload once opened. */
type EnvelopeVector = { readonly protected: Json; readonly random: readonly string[]; readonly payload: Json };

function sealedCases(client: VectorKey, ingress: VectorKey): unknown[] {
    const apiKey: CredentialVector = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    const envelope = (idk: string, payload: Json): EnvelopeVector => ({
        protected: {
            typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, kid: ingress.thumbprint, ws: PROJECT, sp: [SPACE_ID],
            sid: createHash('sha256').update(API_KEY_BEARER, 'utf8').digest('hex'), op: 'ingest', ph: 'create', consent: { mode: 'masked' }, iat: IAT, exp: IAT + 60, idk,
        },
        // The ephemeral key and the envelope's id are new each time: a suite checks their grammar, and opens the envelope with the first.
        random: ['epk', 'mid'],
        payload,
    });
    const proof = (endUser: string | null): Json => ({
        alg: 'ES256', typ: 'gbenv-proof+jws', kid: client.thumbprint, htu: `${ORIGIN}${INGEST_TARGET}`, ...(endUser === null ? {} : { eu: shaB64(endUser) }),
    });
    const provenance = { sourceDoc: SOURCE_DOC, pageNumber: '1', docType: 'pdf' };
    return [
        {
            name: 'an ingest sealed: the certificates read and verified, then the envelope of the inputs, the end user under its proof, the zone given west of UTC',
            operationId: 'ingestMemory', credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, idempotencyKey: IDEMPOTENCY_KEY, endUser: END_USER, content: 'TEST: met Ada.', memoryId: MEMORY_ID, provenance, zone: -480 },
            expected: {
                certificates: { method: 'GET', target: '/v1/masker/certificates', headers: ['user-agent'] },
                method: 'POST', target: INGEST_TARGET, headers: ['authorization', 'content-type', 'gb-end-user', 'gb-envelope-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: `Bearer ${API_KEY_BEARER}`, 'content-type': 'application/jose', 'gb-end-user': END_USER, 'idempotency-key': IDEMPOTENCY_KEY },
                envelope: envelope(IDEMPOTENCY_KEY, { content: 'TEST: met Ada.', memoryId: MEMORY_ID, provenance, zone: -480 }),
                proof: proof(END_USER),
            },
            answer: answerOf(202, ACCEPTED),
        },
        {
            name: 'a typed write: its type restated in its header as the selector, its records in its payload',
            operationId: 'ingestMemory', credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, idempotencyKey: IDEMPOTENCY_KEY, type: { ...TYPE }, records: [{ party: 'TEST' }], memoryId: MEMORY_ID, zone: 0 },
            expected: {
                certificates: { method: 'GET', target: '/v1/masker/certificates', headers: ['user-agent'] },
                method: 'POST', target: INGEST_TARGET, headers: ['authorization', 'content-type', 'gb-envelope-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: `Bearer ${API_KEY_BEARER}`, 'content-type': 'application/jose', 'idempotency-key': IDEMPOTENCY_KEY },
                envelope: ((sealed: EnvelopeVector): EnvelopeVector => ({ ...sealed, protected: { ...(sealed.protected as Record<string, Json>), sel: `${TYPE.id}@${TYPE.version}` } }))(
                    envelope(IDEMPOTENCY_KEY, { memoryId: MEMORY_ID, records: [{ party: 'TEST' }], type: { ...TYPE }, zone: 0 })),
                proof: proof(null),
            },
            answer: answerOf(202, ACCEPTED),
        },
        {
            name: 'an ingest copying COPIES_MOST tags, one of them twice: each declared once in its header, in code unit order, at the bound',
            operationId: 'ingestMemory', credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, idempotencyKey: IDEMPOTENCY_KEY, content: `${tagsOf(0, COPIES_MOST)} ${tagsOf(1, 1)}`, memoryId: MEMORY_ID, zone: 0 },
            expected: {
                certificates: { method: 'GET', target: '/v1/masker/certificates', headers: ['user-agent'] },
                method: 'POST', target: INGEST_TARGET, headers: ['authorization', 'content-type', 'gb-envelope-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: `Bearer ${API_KEY_BEARER}`, 'content-type': 'application/jose', 'idempotency-key': IDEMPOTENCY_KEY },
                envelope: ((sealed: EnvelopeVector): EnvelopeVector => ({ ...sealed, protected: { ...(sealed.protected as Record<string, Json>), cpy: tagsOf(0, COPIES_MOST).split(' ').sort() } }))(
                    envelope(IDEMPOTENCY_KEY, { content: `${tagsOf(0, COPIES_MOST)} ${tagsOf(1, 1)}`, memoryId: MEMORY_ID, zone: 0 })),
                proof: proof(null),
            },
            answer: answerOf(202, ACCEPTED),
        },
        // A write the masker bounds by what it makes of it, sealed and sent as given: at MAX_CONTENT_UNITS UTF-16 code units, its last
        // character counted two; past them, copying a tag the masker makes its value; past them, of a type or of records, which it refuses
        // whole; a content of another type, which it refuses as such, whatever its length.
        ...([['at the masker\'s bound, its last character counted two', { content: unitsLong(MAX_CONTENT_UNITS) }, {}],
            ['past the masker\'s bound, copying a tag whose value the masker makes', { content: `${tagsOf(0, 1)} ${unitsLong(MAX_CONTENT_UNITS)}` }, { cpy: [tagsOf(0, 1)] }],
            ['past the masker\'s bound beside a type', { content: unitsLong(MAX_CONTENT_UNITS + 1), type: { ...TYPE } }, { sel: `${TYPE.id}@${TYPE.version}` }],
            ['past the masker\'s bound beside records', { content: unitsLong(MAX_CONTENT_UNITS + 1), records: [{ party: 'TEST' }] }, {}],
            ['whose content is of another type, of a length past the masker\'s bound', { content: { length: MAX_CONTENT_UNITS + 1 } }, {}],
        ] satisfies Array<[string, Record<string, Json>, Record<string, Json>]>).map(([what, given, header]) => ({
            name: `an ingest ${what}: sealed and sent as given, the masker's to judge`,
            operationId: 'ingestMemory', credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, idempotencyKey: IDEMPOTENCY_KEY, ...given, memoryId: MEMORY_ID, zone: 0 },
            expected: {
                certificates: { method: 'GET', target: '/v1/masker/certificates', headers: ['user-agent'] },
                method: 'POST', target: INGEST_TARGET, headers: ['authorization', 'content-type', 'gb-envelope-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: `Bearer ${API_KEY_BEARER}`, 'content-type': 'application/jose', 'idempotency-key': IDEMPOTENCY_KEY },
                envelope: ((sealed: EnvelopeVector): EnvelopeVector => ({ ...sealed, protected: { ...(sealed.protected as Record<string, Json>), ...header } }))(
                    envelope(IDEMPOTENCY_KEY, Object.fromEntries(Object.entries({ ...given, memoryId: MEMORY_ID, zone: 0 }).sort(([a], [b]) => (a < b ? -1 : 1))))),
                proof: proof(null),
            },
            answer: answerOf(202, ACCEPTED),
        })),
        {
            name: 'an ingest whose key is quoted, as the declared header admits: its bare spelling in the header and in idk; the memory id minted, the zone the machine\'s',
            operationId: 'ingestMemory', credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, idempotencyKey: `"${IDEMPOTENCY_KEY}"`, content: 'TEST: met Charles.' },
            expected: {
                certificates: { method: 'GET', target: '/v1/masker/certificates', headers: ['user-agent'] },
                method: 'POST', target: INGEST_TARGET, headers: ['authorization', 'content-type', 'gb-envelope-proof', 'idempotency-key', 'user-agent'],
                values: { authorization: `Bearer ${API_KEY_BEARER}`, 'content-type': 'application/jose', 'idempotency-key': IDEMPOTENCY_KEY },
                envelope: envelope(IDEMPOTENCY_KEY, { content: 'TEST: met Charles.', memoryId: MINTED_MEMORY_ID, zone: MACHINE_ZONE }),
                proof: proof(null),
            },
            answer: answerOf(202, ACCEPTED),
        },
    ];
}

type RetryOutcome = { readonly ok: true } | { readonly code: string; readonly action: string; readonly status: number | null; readonly exhausted: boolean };
type RetryCase = {
    readonly name: string; readonly operationId: string; readonly credential: CredentialVector | null; readonly input: Readonly<Record<string, Json>>;
    readonly options: { readonly random: number; readonly retries?: number };
    readonly answers: readonly Scripted[];
    /** What the certificates' reads are answered, in their order, null the file's document, as every read past them is. */
    readonly certificates?: ReadonlyArray<Scripted | null>;
    readonly expected: {
        /** The operation's requests, the certificates' read aside. */
        readonly requests: number;
        readonly certificateReads?: number;
        readonly waits: readonly number[];
        readonly clockOffsetMs: number;
        /** The instant each request signs at, from its proof or its envelope. */
        readonly iats?: readonly number[];
        readonly sameIdempotencyKey?: true;
        readonly sameMemoryId?: true;
        readonly outcome: RetryOutcome;
        /** A text the transport's error carries, which no printable form of the refusal holds. */
        readonly canary?: string;
        /** The request's id the refusal carries, its answer's GB-Request-Id, which its step has its caller report it with; null for one off its form. */
        readonly requestId?: string | null;
        /** The refusal's detail, the same in both languages. */
        readonly detail?: string;
        /** The cause whose step the refusal says (the clients' CLIENT_STEPS), where its code's reads what it does not carry; else its code's. */
        readonly cause?: string;
        /** The refusal's step word for word, where it is neither's: a write's that one of its tries may have made. */
        readonly nextStep?: string;
        /** What the call hands back, where the case is of what an answer holds. */
        readonly answer?: Json;
        /** What the refusal keeps of the problem the core answered. */
        readonly problem?: Json;
        /** What the refusal's `write` names, each what its requests were sent under, where the write may have been made; none where the case gives none. */
        readonly write?: readonly string[];
    };
};

/** What a write's refusal says it was sent under, by its operation: its key, and the id and the zone its client sends with it. */
const SENT_UNDER = { createProject: ['idempotencyKey'], ingestMemory: ['idempotencyKey', 'memoryId', 'zone'], sendMessage: ['idempotencyKey', 'message', 'zone'] } as const;
/** A step that says of any write that it may have been made, as a refusal says it of one whose key it holds: made again with what the refusal holds. */
const keyed = (step: string): string => {
    const at = step.indexOf(CLIENT_STEPS.perhaps_written.slice(1)) - 1;
    const said = CLIENT_STEPS.written_under;
    return `${step.slice(0, at)}${step[at] === 'A' ? said : `t${said.slice(1)}`}`;
};

function retryCases(): RetryCase[] {
    const apiKey: CredentialVector = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    const admin: CredentialVector = { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'admin' };
    const job = { operationId: 'getJob', credential: apiKey, input: { projectId: PROJECT, jobId: JOB_ID } };
    const project = { operationId: 'createProject', credential: admin, input: { name: 'TEST-project' } };
    const ingest = { operationId: 'ingestMemory', credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, content: 'TEST: met Ada.' } };
    const revocation = { operationId: 'revokeKey', credential: admin, input: { projectId: PROJECT, keyId: KEY_ID } };
    const removal = { operationId: 'deleteApp', credential: admin, input: { projectId: PROJECT, appId: APP_ID } };
    const logout = { operationId: 'deleteCurrentSession', credential: admin, input: {} };
    const grantDeleted = { operationId: 'deleteClosingGrant', credential: admin, input: { projectId: PROJECT, grantId: GRANT_ID } };
    // Each POST the declaration marks safe (x-gb-safe) among the SDKs' operations, on inputs its schemas hold.
    const conversation = { projectId: PROJECT, spaceId: SPACE_ID, conversationId: CONVERSATION_ID };
    const opened = (operationId: string, payload: Readonly<Record<string, Json>>) => ({ operationId, credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], ...payload } });
    const safePosts: ReadonlyArray<Pick<RetryCase, 'operationId' | 'credential' | 'input'>> = [
        { operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], question: 'TEST' } },
        { operationId: 'readHistory', credential: apiKey, input: conversation }, { operationId: 'readMaskedHistory', credential: apiKey, input: conversation },
        { operationId: 'readChanges', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID] } },
        { operationId: 'listIdentities', credential: admin, input: { projectId: PROJECT } },
        { operationId: 'proposeErasure', credential: admin, input: { projectId: PROJECT, identity: '0a0b0c0d0e0f1a1b' } },
        opened('toolEntity', { tag: 'TEST Merovia Vensel', list: 'passages' }), opened('toolRead', { doc: TOOL_DOCUMENT, page: 1 }), opened('toolRecords', { type: 'agreement' }),
        opened('toolRecordSearch', { query: 'TEST' }), opened('toolUnitHistory', { record: [SPACE_ID, TOOL_RECORD] }), opened('toolPrivate', { steps: [{ op: 'sum', values: ['1', '2'] }] }),
    ];
    const unavailable = problemAnswer(503, 'unavailable', 'retry', true);
    const queued = answerOf(200, { jobId: JOB_ID, state: 'queued' });
    const noContent: Scripted = { status: 204, headers: {}, body: null };
    const stale = (delta: number) => problemAnswer(401, 'client_proof_stale', 'sign_request', false, { date: httpDate(NOW_MS + delta) });
    const sealedRefusal = (code: string, delta: number) => problemAnswer(400, code, 'reseal', false, { date: httpDate(NOW_MS + delta) });
    const iatAt = (offset: number) => Math.floor((NOW_MS + offset) / 1000);
    const failing = 'TEST transport failure gbk_TESTCANARYinamessage0123456789';
    const edge = { operationId: 'createEdgeToken', credential: { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'data' } as CredentialVector, input: {} };
    const edgeToken = { token: `gbe_${'TEST'.repeat(10)}TES`, expiresAt: EDGE_EXPIRES_AT, audience: 'edge-rest' };
    const encrypted = (proof?: string): Scripted => ({ ...answerOf(201, edgeToken), encrypted: { operationId: 'createEdgeToken', ...(proof === undefined ? {} : { proof }) } });
    const replyRefused = (code: string) => ({ code, action: 'none', status: null, exhausted: false });
    const deep = (levels: number): Scripted => ({ ...answerOf(201, { ...edgeToken, deep: nested(levels) }), encrypted: { operationId: 'createEdgeToken' } });
    const reusedDeep = (levels: number): Scripted => problemAnswer(409, 'idempotency_key_reused', 'none', false, {}, { deep: nested(levels) });
    return [
        {
            name: 'an edge token\'s reply nested ANSWER_MOST_DEPTH lists and objects, its own the first, its texts holding brackets: taken', ...edge,
            options: { random: 0 }, answers: [deep(ANSWER_MOST_DEPTH - 1)], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'an edge token\'s reply nested a level past ANSWER_MOST_DEPTH: response_invalid, as a plaintext that does not parse, the request not sent again', ...edge,
            options: { random: 0 }, answers: [deep(ANSWER_MOST_DEPTH)], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid') },
        },
        {
            name: 'an answer in clear nested ANSWER_MOST_DEPTH deep: taken', ...project, options: { random: 0 },
            answers: [answerOf(201, { ...(PROJECT_ANSWER as Record<string, Json>), deep: nested(ANSWER_MOST_DEPTH - 1) })], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'an answer in clear nested a level past ANSWER_MOST_DEPTH: response_invalid', ...project, options: { random: 0 },
            answers: [answerOf(201, { ...(PROJECT_ANSWER as Record<string, Json>), deep: nested(ANSWER_MOST_DEPTH) })], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid'), nextStep: keyed(CLIENT_PROBLEMS.response_invalid.nextStep), write: SENT_UNDER.createProject },
        },
        // A member written twice, the first a level past the bound: counted where each is written, never as the last one the parse keeps.
        {
            name: 'an answer in clear with a member written twice, the first nested a level past ANSWER_MOST_DEPTH: response_invalid', ...project, options: { random: 0 },
            answers: [{ ...answerOf(201, null), text: twice(PROJECT_ANSWER, ANSWER_MOST_DEPTH) }], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid'), nextStep: keyed(CLIENT_PROBLEMS.response_invalid.nextStep), write: SENT_UNDER.createProject },
        },
        {
            name: 'an edge token\'s reply with a member written twice, the first nested a level past ANSWER_MOST_DEPTH: response_invalid', ...edge, options: { random: 0 },
            answers: [{ ...encrypted(), text: twice(edgeToken, ANSWER_MOST_DEPTH) }], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid') },
        },
        {
            name: 'a refusal\'s problem with a member written twice, the first nested a level past ANSWER_MOST_DEPTH: no problem, read by its status alone', ...project,
            options: { random: 0 }, answers: [{ ...problemAnswer(409, 'idempotency_key_reused', 'none', false), text: twice((problemAnswer(409, 'idempotency_key_reused', 'none', false) as { body: Json }).body, ANSWER_MOST_DEPTH) }],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unexpected_answer', action: 'none', status: 409, exhausted: false }, nextStep: keyed(CLIENT_PROBLEMS.unexpected_answer.nextStep), write: SENT_UNDER.createProject },
        },
        // A byte-order mark before an answer's text: one dropped, as UTF-8's decoder drops one; a second is a character no JSON text starts with.
        {
            name: 'an answer in clear after a byte-order mark: taken', ...project, options: { random: 0 },
            answers: [{ ...answerOf(201, null), text: `﻿${JSON.stringify(PROJECT_ANSWER)}` }], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'an answer in clear after two byte-order marks: response_invalid', ...project, options: { random: 0 },
            answers: [{ ...answerOf(201, null), text: `﻿﻿${JSON.stringify(PROJECT_ANSWER)}` }], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid'), nextStep: keyed(CLIENT_PROBLEMS.response_invalid.nextStep), write: SENT_UNDER.createProject },
        },
        {
            name: 'a stale proof with a Date two minutes ahead after two byte-order marks: no problem, no correction, read by its status alone', ...job, options: { random: 0 },
            answers: [{ ...stale(120_000), text: `﻿﻿${JSON.stringify((stale(120_000) as { body: Json }).body)}` }],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, iats: [IAT], outcome: { code: 'unexpected_answer', action: 'none', status: 401, exhausted: false } },
        },
        {
            name: 'a refusal\'s problem nested ANSWER_MOST_DEPTH deep: read as its problem, its code and its action', ...project, options: { random: 0 },
            answers: [reusedDeep(ANSWER_MOST_DEPTH - 1)], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'idempotency_key_reused', action: 'none', status: 409, exhausted: false } },
        },
        {
            name: 'a refusal\'s problem nested a level past ANSWER_MOST_DEPTH: no problem, read by its status alone', ...project, options: { random: 0 },
            answers: [reusedDeep(ANSWER_MOST_DEPTH)],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unexpected_answer', action: 'none', status: 409, exhausted: false }, nextStep: keyed(CLIENT_PROBLEMS.unexpected_answer.nextStep), write: SENT_UNDER.createProject },
        },
        {
            name: 'an edge token answered in clear where its profile wants it encrypted: reply_malformed, no downgrade, the request not sent again', ...edge,
            options: { random: 0 }, answers: [answerOf(201, edgeToken)], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('reply_malformed') },
        },
        {
            name: 'an edge token\'s reply bound to another request\'s proof: reply_not_for_request, before it is opened', ...edge,
            options: { random: 0 }, answers: [encrypted('TEST.another.request-proof')], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('reply_not_for_request') },
        },
        {
            name: 'an edge token\'s reply whose plaintext is no JSON: response_invalid, the request not sent again', ...edge,
            options: { random: 0 }, answers: [{ ...encrypted(), text: 'TEST: no JSON' }], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid') },
        },
        {
            name: 'a job answered with a status of success its operation does not declare, 201: response_invalid, the request not sent again', ...job,
            options: { random: 0 }, answers: [answerOf(201, { jobId: JOB_ID, state: 'queued' })], expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: replyRefused('response_invalid') },
        },
        {
            name: 'an edge token whose proof was stale: the clock corrected once by the Date, the request signed again, the reply opened bound to the proof sent last', ...edge,
            options: { random: 0 }, answers: [stale(300_000), encrypted()],
            expected: { requests: 2, waits: [], clockOffsetMs: offsetFor(300_000), iats: [IAT, iatAt(offsetFor(300_000))], outcome: { ok: true } },
        },
        {
            name: 'a GET refused retryably four times: three retries, the waits doubling from half their ceiling, then the refusal, exhausted', ...job,
            options: { random: 0 }, answers: [unavailable, unavailable, unavailable, unavailable],
            expected: { requests: 4, waits: [1, 2, 3].map((n) => backoffWait(n, 0)), clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: true } },
        },
        {
            name: 'the jitter near its top, each wait near the whole of its ceiling', ...job, options: { random: NEAR_TOP }, answers: [unavailable, unavailable, unavailable, unavailable],
            expected: { requests: 4, waits: [1, 2, 3].map((n) => backoffWait(n, NEAR_TOP)), clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: true } },
        },
        {
            name: 'six retries asked for: the ceiling stops at 10 s, no wait past it', ...job, options: { random: NEAR_TOP, retries: 6 }, answers: Array.from({ length: 7 }, () => unavailable),
            expected: { requests: 7, waits: [1, 2, 3, 4, 5, 6].map((n) => backoffWait(n, NEAR_TOP)), clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: true } },
        },
        {
            name: 'no retry asked for: one request, the refusal at once', ...job, options: { random: 0, retries: 0 }, answers: [unavailable],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: false } },
        },
        {
            name: 'a Retry-After of 2 s waited, then the backoff\'s second wait, then the answer', ...job, options: { random: 0 },
            answers: [problemAnswer(429, 'rate_limited', 'retry', true, { 'retry-after': '2' }), unavailable, queued],
            expected: { requests: 3, waits: [2_000, backoffWait(2, 0)], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'a Retry-After of 60 s, the longest honoured, waited', ...job, options: { random: 0 }, answers: [problemAnswer(503, 'unavailable', 'retry', true, { 'retry-after': '60' }), queued],
            expected: { requests: 2, waits: [60_000], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'a Retry-After of 61 s ends the call: the refusal its caller\'s, no wait', ...job, options: { random: 0 }, answers: [problemAnswer(429, 'rate_limited', 'retry', true, { 'retry-after': '61' })],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'rate_limited', action: 'retry', status: 429, exhausted: false } },
        },
        {
            name: 'a keyed POST retried with its one Idempotency-Key, minted once for every try', ...project, options: { random: 0 }, answers: [unavailable, unavailable, answerOf(201, PROJECT_ANSWER)],
            expected: { requests: 3, waits: [backoffWait(1, 0), backoffWait(2, 0)], clockOffsetMs: 0, sameIdempotencyKey: true, outcome: { ok: true } },
        },
        {
            name: 'a POST without a key, refused retryably: never retried', operationId: 'revokeKeysHeldBy', credential: admin, input: { projectId: PROJECT, heldBy: 'person' },
            options: { random: 0 }, answers: [unavailable],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: false } },
        },
        // @lesson -- red with a call sent again only where its operation is safe or keyed (call, packages/sdk/src/client.ts and
        // packages/anchor/python/genesysbrain/client.py): the revocation's 503, which writes nothing, ended a call that asked again ends
        // with its 204. The control, a DELETE that declares no repeat, stays one request under the same answers.
        {
            name: 'a write declared repeatable, a DELETE without a key, refused retryably: sent again, one call that ends on its 204', ...revocation,
            options: { random: 0 }, answers: [unavailable, noContent], expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'a write declared repeatable whose transport throws: sent again, then its 204', ...revocation,
            options: { random: 0 }, answers: [{ throws: failing }, noContent], expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { ok: true } },
        },
        // @lesson -- red with an app's removal and the logout declared no repeat (packages/surface/src/operations/administration.ts,
        // sessions.ts): each asked again writes nothing and answers the same 204, and a 503 or a lost answer ended the call as a revocation's no more.
        ...[removal, logout].flatMap((write): RetryCase[] => [
            {
                name: `${write.operationId}, a write declared repeatable, refused retryably: sent again, one call that ends on its 204`, ...write,
                options: { random: 0 }, answers: [unavailable, noContent], expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { ok: true } },
            },
            {
                name: `${write.operationId}, a write declared repeatable whose transport throws: sent again, then its 204`, ...write,
                options: { random: 0 }, answers: [{ throws: failing }, noContent], expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { ok: true } },
            },
        ]),
        // @lesson -- red with a call sent again as safe where its method is a GET alone (call, both SDKs): a search, a history's read or an
        // opened tool's call, each a POST the declaration marks safe, refused retryably or never answered, ended the call at once.
        ...safePosts.flatMap((read): RetryCase[] => [
            {
                name: `${read.operationId}, a POST declared safe, refused retryably: sent again, one retry asked for, then the refusal, exhausted`, ...read,
                options: { random: 0, retries: 1 }, answers: [unavailable, unavailable],
                expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: true } },
            },
            {
                name: `${read.operationId}, a POST declared safe whose transport throws: sent again, one retry asked for, then transport_failed, exhausted`, ...read,
                options: { random: 0, retries: 1 }, answers: [{ throws: failing }, { throws: failing }],
                expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { code: 'transport_failed', action: 'retry', status: null, exhausted: true }, canary: 'gbk_TESTCANARYinamessage' },
            },
        ]),
        {
            name: 'a DELETE without a key that declares no repeat, refused retryably: never retried, its 204 never asked for', ...grantDeleted, options: { random: 0 },
            answers: [unavailable, noContent],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unavailable', action: 'retry', status: 503, exhausted: false } },
        },
        {
            name: 'a DELETE without a key that declares no repeat whose transport throws: never retried, transport_failed', ...grantDeleted, options: { random: 0 },
            answers: [{ throws: failing }, noContent],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'transport_failed', action: 'retry', status: null, exhausted: false }, canary: 'gbk_TESTCANARYinamessage' },
        },
        {
            name: 'a GET whose transport throws: retried, then transport_failed, its detail no word of the error\'s message', ...job, options: { random: 0 },
            answers: [{ throws: failing }, { throws: failing }, { throws: failing }, { throws: failing }],
            expected: { requests: 4, waits: [1, 2, 3].map((n) => backoffWait(n, 0)), clockOffsetMs: 0, outcome: { code: 'transport_failed', action: 'retry', status: null, exhausted: true }, canary: 'gbk_TESTCANARYinamessage' },
        },
        {
            name: 'a stale proof with a Date two minutes ahead: the clock corrected once, the request signed again at the core\'s second', ...job, options: { random: 0 }, answers: [stale(120_000), queued],
            expected: { requests: 2, waits: [], clockOffsetMs: offsetFor(120_000), iats: [IAT, iatAt(offsetFor(120_000))], outcome: { ok: true } },
        },
        {
            name: 'a stale proof twice: corrected once, never twice', ...job, options: { random: 0 }, answers: [stale(120_000), stale(120_000)],
            expected: { requests: 2, waits: [], clockOffsetMs: offsetFor(120_000), iats: [IAT, iatAt(offsetFor(120_000))], outcome: { code: 'client_proof_stale', action: 'sign_request', status: 401, exhausted: false } },
        },
        {
            name: 'a stale proof with a Date within a second: the core\'s own clock, no correction', ...job, options: { random: 0 }, answers: [stale(-(NOW_MS % 1000))],
            expected: { requests: 1, waits: [], clockOffsetMs: 0, iats: [IAT], outcome: { code: 'client_proof_stale', action: 'sign_request', status: 401, exhausted: false } },
        },
        ...((): RetryCase[] => {
            // A Date two minutes ahead in each form but RFC 9110's IMF-fixdate, which no core writes: read in none, so no correction.
            const [day, date, month, year, time] = httpDate(NOW_MS + 120_000).split(' ') as [string, string, string, string, string];
            const forms: Array<[string, string]> = [
                ['with no zone', `${day} ${date} ${month} ${year} ${time}`], ['with a numeric zone', `${day} ${date} ${month} ${year} ${time} +0000`],
                ['in RFC 850\'s form', `${day.replace(',', '')}day, ${date}-${month}-${year.slice(2)} ${time} GMT`],
                ['in asctime\'s form', `${day.replace(',', '')} ${month} ${date.replace(/^0/u, ' ')} ${time} ${year}`],
                ['in ISO 8601', new Date(NOW_MS + 120_000).toISOString()], ['of a day its month does not hold', `${day} 31 Feb ${year} ${time} GMT`],
                ['of a year before 1970', `${day} ${date} ${month} 1969 ${time} GMT`], ['with a text after its zone', `${httpDate(NOW_MS + 120_000)} TEST`],
            ];
            return forms.map(([what, value]) => ({
                name: `a stale proof with a Date two minutes ahead ${what}: read in no zone, no correction`, ...job, options: { random: 0 },
                answers: [problemAnswer(401, 'client_proof_stale', 'sign_request', false, { date: value })],
                expected: { requests: 1, waits: [], clockOffsetMs: 0, iats: [IAT], outcome: { code: 'client_proof_stale', action: 'sign_request', status: 401, exhausted: false } },
            }));
        })(),
        {
            name: 'a sealed ingest of a clock 10 s ahead, envelope_not_yet_valid with the core\'s Date: corrected once and sealed again, one request more', ...ingest, options: { random: 0 },
            answers: [sealedRefusal('envelope_not_yet_valid', -10_000), answerOf(202, ACCEPTED)],
            expected: { requests: 2, certificateReads: 1, waits: [], clockOffsetMs: offsetFor(-10_000), iats: [IAT, iatAt(offsetFor(-10_000))], sameIdempotencyKey: true, sameMemoryId: true, outcome: { ok: true } },
        },
        {
            name: 'a sealed ingest of a clock 180 s behind, envelope_expired with the core\'s Date: corrected once and sealed again', ...ingest, options: { random: 0 },
            answers: [sealedRefusal('envelope_expired', 180_000), answerOf(202, ACCEPTED)],
            expected: { requests: 2, certificateReads: 1, waits: [], clockOffsetMs: offsetFor(180_000), iats: [IAT, iatAt(offsetFor(180_000))], sameIdempotencyKey: true, sameMemoryId: true, outcome: { ok: true } },
        },
        {
            name: 'envelope_not_yet_valid with a Date within a second: no correction, sealed again at its clock to the retries\' end, exhausted', ...ingest, options: { random: 0 },
            answers: Array.from({ length: 4 }, () => sealedRefusal('envelope_not_yet_valid', -(NOW_MS % 1000))),
            expected: { requests: 4, certificateReads: 1, waits: [], clockOffsetMs: 0, iats: [IAT, IAT, IAT, IAT], sameIdempotencyKey: true, sameMemoryId: true, outcome: { code: 'envelope_not_yet_valid', action: 'reseal', status: 400, exhausted: true } },
        },
        {
            name: 'a sealed ingest refused retryably: waited for, sealed again, its memory id and key kept', ...ingest, options: { random: 0 },
            answers: [problemAnswer(503, 'masker_unavailable', 'retry', true), answerOf(202, ACCEPTED)],
            expected: { requests: 2, certificateReads: 1, waits: [backoffWait(1, 0)], clockOffsetMs: 0, sameIdempotencyKey: true, sameMemoryId: true, outcome: { ok: true } },
        },
        {
            name: 'refresh_certificates: the certificates read again from the core, once, and the ingest sealed again', ...ingest, options: { random: 0 },
            answers: [problemAnswer(400, 'ingress_key_rotated', 'refresh_certificates', false), answerOf(202, ACCEPTED)],
            expected: { requests: 2, certificateReads: 2, waits: [], clockOffsetMs: 0, sameIdempotencyKey: true, sameMemoryId: true, outcome: { ok: true } },
        },
        // The anchor verifies at the client's own clock, never at one a peer's Date moved: the correction is the proofs' alone. The
        // certificates, read again once the clock was corrected, are verified at the file's instant, inside their term, whichever end of
        // it the corrected clock passed.
        ...([['envelope_expired', 100, 'ahead, past their expiry'], ['envelope_not_yet_valid', -2, 'behind, before their start']] as const).map(([code, days, where]): RetryCase => {
            const offset = offsetFor(days * DAY_MS);
            return {
                name: `${code} with a Date ${Math.abs(days)} days ${where}, then refresh_certificates: the proofs' clock corrected once, the certificates read again verified at the client's own clock`,
                ...ingest, options: { random: 0 },
                answers: [sealedRefusal(code, days * DAY_MS), problemAnswer(400, 'ingress_key_rotated', 'refresh_certificates', false), answerOf(202, ACCEPTED)],
                expected: {
                    requests: 3, certificateReads: 2, waits: [], clockOffsetMs: offset, iats: [IAT, iatAt(offset), iatAt(offset)], sameIdempotencyKey: true, sameMemoryId: true,
                    outcome: { ok: true },
                },
            };
        }),
    ];
}

type PageCase = {
    readonly name: string; readonly operationId: string; readonly credential: CredentialVector; readonly input: Readonly<Record<string, Json>>;
    readonly answers: readonly Scripted[];
    /**
     * Each request's target, its path and its query, in their order; each page told to the walk's `page`, whole as its call answered it;
     * the items the walk gave; how it ended, and the id of a refused page's request.
     */
    readonly expected: { readonly targets: readonly string[]; readonly told: readonly Json[]; readonly items: readonly Json[]; readonly outcome: RetryOutcome; readonly requestId?: string };
};

/**
 * A list walked by paginate, a call a page (the operation's success read as its plaintext, a page of data and nextCursor): each page
 * encrypted for its own request's reply key and bound to its proof, the cursor a page gives sent as the next request's, each page told
 * whole, an empty one among them; and a page bound to another request's proof, refused reply_not_for_request, the page before it given.
 */
function pageCases(): PageCase[] {
    const session: CredentialVector = { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'data' };
    const [first, second] = ['0a0b0c0d0e0f1a1b', '1c1d1e1f2a2b2c2d'];
    const row = (identity: string): Json => ({ identity, type: 'PERSON', tag: `[PERSON_${identity}]`, root: identity, members: [identity], documents: 1, passages: 1, writings: 1, forms: 0 });
    const pageOf = (data: Json[], nextCursor: string | null): Json => ({ generation: 1, data, nextCursor, pairs: 0, presentation: { requested: 'masked', effective: 'masked' } });
    const page = (identity: string, nextCursor: string | null): Json => pageOf([row(identity)], nextCursor);
    const encrypted = (body: Json, proof?: string, headers: Readonly<Record<string, string>> = {}): Scripted => ({
        ...answerOf(200, body, headers), encrypted: { operationId: 'listIdentities', ...(proof === undefined ? {} : { proof }) },
    });
    const target = `/v1/projects/${PROJECT}/identity-lists?limit=1`;
    const walk = { operationId: 'listIdentities', credential: session, input: { projectId: PROJECT, limit: 1 } };
    return [
        {
            name: 'a list of two pages, each encrypted for its own request\'s reply key: the second asked at the first\'s cursor, the items in their order', ...walk,
            answers: [encrypted(page(first, first)), encrypted(page(second, null))],
            expected: { targets: [target, `${target}&cursor=${first}`], told: [page(first, first), page(second, null)], items: [row(first), row(second)], outcome: { ok: true } },
        },
        {
            name: 'a list of one empty page: no item, the page told whole all the same, its members beside its data', ...walk,
            answers: [encrypted(pageOf([], null))],
            expected: { targets: [target], told: [pageOf([], null)], items: [], outcome: { ok: true } },
        },
        {
            name: 'a list whose second page is bound to another request\'s proof: reply_not_for_request, the first page\'s item given, the request\'s id its answer named carried', ...walk,
            answers: [encrypted(page(first, first)), encrypted(page(second, null), 'TEST.another.request-proof', { 'gb-request-id': requestIdOf(3) })],
            expected: {
                targets: [target, `${target}&cursor=${first}`], told: [page(first, first)], items: [row(first)],
                outcome: { code: 'reply_not_for_request', action: 'none', status: null, exhausted: false }, requestId: requestIdOf(3),
            },
        },
    ];
}

type RefusalCase = {
    readonly name: string; readonly operationId: string; readonly credential: CredentialVector | null; readonly input: Readonly<Record<string, Json>>;
    readonly keys?: Readonly<Record<string, string>>;
    /** The call made through paginate: a walk, of an operation that answers no page or with options of another form. */
    readonly paginate?: true;
    /** The call's options, or the walk's, by the TypeScript SDK's names, the Python SDK's keywords by its own spelling. */
    readonly options?: Json;
    /** A case of the TypeScript SDK alone: a signal, or a walk's options that are no object, which the Python SDK, taking keywords, has no form of. */
    readonly typescript?: true;
    /** The client made with no anchor and no environment, which seals nothing; with `certificates`, the call its read of the masker's certificates. */
    readonly unanchored?: true;
    readonly certificates?: true;
    readonly expected: { readonly code: string; readonly action: string };
    /** A text no printable form of the refusal holds. */
    readonly canary?: string;
    /** The refusal's detail, the same in both languages. */
    readonly detail?: string;
    /** The issues its problem holds: a sealed payload's member off its form, as the masker refuses the same. */
    readonly issues?: Json;
    /** The cause whose step the refusal says (the clients' CLIENT_STEPS), where its code's step reads what it does not carry; else its code's. */
    readonly cause?: string;
    /** The input as a JSON text, each language reading it with its own parser: its members in the order its text writes them. */
    readonly text?: string;
};

/** What an issue says of a member its object does not declare. */
const notDeclared = (position: number): string => `the member at place ${position}, from 0, is none the object declares`;
/** What a refusal of a sealed payload's member says: its issue, and its place and words in the detail, the member's own place left unsaid. */
const memberOff = (operationId: string, member: string, issue: { readonly path: string; readonly code: string; readonly message: string; readonly position?: number }): Pick<RefusalCase, 'detail' | 'issues' | 'cause'> => ({
    detail: `${operationId}'s ${member}: ${issue.path === `/${member}` && issue.position === undefined ? '' : `${issue.path}: `}${issue.message}`, issues: [{ ...issue }], cause: 'input_off_schema',
});

/** A name in each of four scripts, of no input and no operation of the surface: what a refusal names by its place, never as written. */
const FOUR_SCRIPTS = [['Latin', 'velmorande'], ['Cyrillic', 'тевашорн'], ['Han', '泽瓦洛岚'], ['Arabic', 'زيفالورن']] as const;

/** `count` strict tags of persons, from the `from`th, in one text: a write copying each once, as a masked read gave them. */
const tagsOf = (from: number, count: number): string => Array.from({ length: count }, (_, i) => `[PERSON_${(from + i).toString(16).padStart(16, '0')}]`).join(' ');

/** A content of `units` UTF-16 code units, the masker's measure, its last character outside the BMP and counted two. */
const unitsLong = (units: number): string => `TEST ${'x'.repeat(units - 7)}${String.fromCodePoint(0x1f600)}`;

/** A declared type's version, by its id and number, as a typed write names it. */
const TYPE = { id: `typ_${'0a'.repeat(12)}`, version: 1 } as const;

/** What each SDK refuses before any request -- the certificates' read included --, as its own refusal, alike in both languages. */
function refusalCases(): RefusalCase[] {
    const apiKey: CredentialVector = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    const admin: CredentialVector = { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'admin' };
    const session: CredentialVector = { kind: 'session', bearer: SESSION_BEARER, key: 'client' };
    // A public key's form alone, no key the client holds: never read as one.
    const jwkAlone: Json = { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'A'.repeat(43) };
    const ingest = (over: Readonly<Record<string, Json>>) => ({ operationId: 'ingestMemory', credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, content: 'TEST', ...over } });
    const invalid = { code: 'invalid_request', action: 'fix_request' };
    // A key that is no lowercase UUIDv4 refused by its name, as the core refuses it, whatever its fault.
    const keyMalformed = { code: 'malformed_idempotency_key', action: 'fix_request' };
    const malformed = { code: 'credential_invalid', action: 'reauthenticate' };
    const newline = `${API_KEY_BEARER}\n`;
    // A walk of keys and a job's read, each with `options` of another form: refused option_off_form before any request.
    const walkOf = (options: Json) => ({ operationId: 'listKeys', credential: session, input: { projectId: PROJECT }, paginate: true as const, options, expected: invalid, cause: 'option_off_form' });
    const callOf = (options: Json) => ({ operationId: 'getJob', credential: apiKey, input: { projectId: PROJECT, jobId: JOB_ID }, options, expected: invalid, cause: 'option_off_form' });
    return [
        { name: 'an Idempotency-Key with spaces', ...ingest({ idempotencyKey: 'TEST key with spaces ok' }), expected: keyMalformed },
        { name: 'an Idempotency-Key of fifteen characters', ...ingest({ idempotencyKey: 'TEST-key-15char' }), expected: keyMalformed },
        { name: 'an Idempotency-Key of no UUIDv4, the form the clients mint', ...ingest({ idempotencyKey: 'TEST-idempotency-key-0001' }), expected: keyMalformed },
        { name: 'an Idempotency-Key in uppercase', ...ingest({ idempotencyKey: '0000000A-0000-4000-8000-000000000001' }), expected: keyMalformed },
        { name: 'an Idempotency-Key quoted on one side alone', ...ingest({ idempotencyKey: `"${IDEMPOTENCY_KEY}` }), expected: keyMalformed },
        { name: 'an Idempotency-Key holding a newline, which no header carries', operationId: 'createProject', credential: admin, input: { name: 'TEST', idempotencyKey: 'TEST-idempotency\nkey-0001' }, expected: keyMalformed },
        { name: 'an If-Match holding a control character', operationId: 'updateApp', credential: admin, input: { projectId: PROJECT, appId: APP_ID, ifMatch: '"revision-7"\u0007', name: 'TEST' }, expected: invalid, cause: 'header_off_form' },
        { name: 'an If-Match with white space around it, which the transport would take out of the value the proof signed', operationId: 'updateApp', credential: admin, input: { projectId: PROJECT, appId: APP_ID, ifMatch: ' "revision-7"', name: 'TEST' }, expected: invalid,
            cause: 'header_off_form' },
        { name: 'an If-Match outside visible ASCII', operationId: 'updateApp', credential: admin, input: { projectId: PROJECT, appId: APP_ID, ifMatch: '"révision"', name: 'TEST' }, expected: invalid, cause: 'header_off_form' },
        { name: 'a GB-End-User outside its declared grammar', ...ingest({ endUser: 'user 42' }), expected: invalid, cause: 'header_off_form' },
        // A write's zone the caller gives off its bounds, a fraction or no number: held to its schema, refused before any request.
        ...([['past UTC+14', 841], ['past UTC-12', -721], ['a fraction', 540.5], ['a text', '540']] as const)
            .map(([what, zone]): RefusalCase => ({ name: `a write's zone ${what}`, ...ingest({ zone }), expected: invalid, cause: 'input_off_schema' })),
        // A search's size off its bounds, a fraction, a text or a truth value: held to its schema as its other options are, refused alike.
        ...([['past its bound', 51], ['a fraction', 2.5], ['a text', '5'], ['a truth value', true]] as const).map(([what, limit]): RefusalCase => ({
            name: `a search's limit ${what}`, operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], question: 'TEST', limit }, expected: invalid, cause: 'input_off_schema',
        })),
        { name: 'a document\'s page beside an end user, as a document refuses one', ...ingest({ documentPage: `${SOURCE_DOC}/1`, endUser: END_USER }), expected: invalid, cause: 'page_beside_end_user' },
        // An end user is the id the server minted, and nothing else a client writes: each refused by its argument, its value in no printing.
        ...([['a name', 'tessa.coppervale'], ['an amount', '1250000'], ['an e-mail', 'tessa.coppervale@example.com'],
            ['a name padded to an end user\'s length', 'eu_tessacoppervale000000000'], ['a name padded to 43 characters', `tessacoppervale${'0'.repeat(28)}`],
            ['an id of no minted form', 'TEST-user-42']] as const)
            .map(([what, value]): RefusalCase => ({ name: `a GB-End-User that is ${what}`, ...ingest({ endUser: value }), expected: invalid, canary: value, cause: 'header_off_form' })),
        { name: 'a bearer ending in a newline, as a key file read whole keeps one: the bearer never in the refusal', operationId: 'getJob', credential: { ...apiKey, bearer: newline }, input: { projectId: PROJECT, jobId: JOB_ID }, expected: malformed, canary: API_KEY_BEARER },
        { name: 'a bearer holding a character outside ASCII', operationId: 'getJob', credential: { ...apiKey, bearer: `${API_KEY_BEARER}é` }, input: { projectId: PROJECT, jobId: JOB_ID }, expected: malformed, canary: API_KEY_BEARER },
        { name: 'a sealed ingest under a bearer of a newline', ...ingest({}), credential: { ...apiKey, bearer: newline }, expected: malformed, canary: API_KEY_BEARER },
        { name: 'paginate over an operation that answers no page', operationId: 'getJob', credential: apiKey, input: { projectId: PROJECT, jobId: JOB_ID }, paginate: true, expected: invalid,
            detail: 'getJob answers no page of data and nextCursor', cause: 'no_page' },
        // A call's options or a walk's of another form, each refused by its form before any request, never by the language's error after one:
        // a walk's page, and a call's listener at a call and at a walk's first; a signal and a walk's options of no object, TypeScript's alone.
        ...([['a number', 5], ['a text', 'TEST']] as const).flatMap(([what, value]): RefusalCase[] => [
            { name: `a walk whose page is ${what}`, ...walkOf({ page: value }), detail: 'a walk\'s page is a function' },
            { name: `a call whose answered is ${what}`, ...callOf({ answered: value }), detail: 'a call\'s answered is a function' },
            { name: `a walk whose answered is ${what}, held at its first call`, ...walkOf({ answered: value }), detail: 'a call\'s answered is a function' },
            { name: `a call whose signal is ${what}, of TypeScript's alone`, ...callOf({ signal: value }), typescript: true, detail: 'a call\'s signal is an AbortSignal' },
            { name: `a walk whose signal is ${what}, of TypeScript's alone`, ...walkOf({ signal: value }), typescript: true, detail: 'a call\'s signal is an AbortSignal' },
        ]),
        { name: 'a call whose signal is an object of no AbortSignal\'s, of TypeScript\'s alone', ...callOf({ signal: {} }), typescript: true, detail: 'a call\'s signal is an AbortSignal' },
        ...([['null', null], ['a text', 'TEST']] as const).map(([what, options]): RefusalCase => ({
            name: `a walk whose options are ${what}, of TypeScript's alone`, ...walkOf(options), typescript: true, detail: 'the call\'s options are an object of the members its help lists',
        })),
        // A name the call does not declare, an input's or an operation's, by its place alone, in each of four scripts, a value beside it.
        ...FOUR_SCRIPTS.flatMap(([script, name]): RefusalCase[] => [
            { name: `an input the operation does not take, named in ${script}`, operationId: 'getJob', credential: apiKey, input: { projectId: PROJECT, jobId: JOB_ID, [name]: `${name}-TEST-value` },
                expected: invalid, canary: name, detail: 'the input at place 2, from 0, is none getJob takes', cause: 'input_unknown' },
            { name: `an operation the core does not serve, named in ${script}`, operationId: name, credential: apiKey, input: { projectId: PROJECT }, expected: invalid, canary: name,
                detail: 'the call\'s first argument names no operation the core serves', cause: 'no_operation' },
        ]),
        // A member a sealed input's schema does not declare, by its place among the object's members, as both SDKs' validators name it.
        ...FOUR_SCRIPTS.map(([script, name]): RefusalCase => ({
            name: `a replacement's member its schema does not declare, named in ${script}`, ...ingest({ replaces: { document: `doc_${'ab'.repeat(16)}`, because: 'changed', [name]: `${name}-TEST-value` } }),
            expected: invalid, canary: name, ...memberOff('ingestMemory', 'replaces', { path: '/replaces', code: 'unrecognized_keys', message: notDeclared(2), position: 2 }),
        })),
        // A sealed payload's member off its form, by the place and in the words the masker refuses it with: an item of a list, one under a name
        // of the caller's own, one of a union's forms, and the number a text stands for.
        ...([
            ['a search\'s Space of no form, the second', 'search', { spaces: [SPACE_ID, 'velmorande'], question: 'TEST' }, 'spaces', { path: '/spaces/1', message: PAYLOAD_FORMS.search['/spaces/*']! }],
            ['a search\'s size past its bound', 'search', { spaces: [SPACE_ID], question: 'TEST', limit: 11 }, 'limit', { path: '/limit', message: PAYLOAD_FORMS.search['/limit']! }],
            ['a search\'s field none names', 'search', { spaces: [SPACE_ID], question: 'TEST', fields: ['text', 'velmorande'] }, 'fields', { path: '/fields', code: 'fields_invalid', message: PAYLOAD_FORMS.search['/fields']! }],
            ['a tool\'s document of no form, the second of a filter\'s list', 'toolRecords', { spaces: [SPACE_ID], type: 'agreement', where: { doc: [`doc_${'ab'.repeat(16)}`, 'velmorande'] } }, 'where',
                { path: '/where/doc/1', message: PAYLOAD_FORMS.records['/where/doc/*']! }],
            ['a filter\'s value under a name of the caller\'s own', 'toolRecords', { spaces: [SPACE_ID], type: 'agreement', where: { role: 'TEST', velmorande: ['TEST'] } }, 'where',
                { path: '/where', position: 1, message: `the member at place 1, from 0: ${PAYLOAD_FORMS.records['/where/{}']!}` }],
            ['a cell\'s text under a column\'s name of the caller\'s own', 'toolRecords', { spaces: [SPACE_ID], type: 'table_line', where: { cell: { velmorande: null } } }, 'where',
                { path: '/where/cell', position: 0, message: `the member at place 0, from 0: ${PAYLOAD_FORMS.records['/where/cell/{}']!}` }],
            ['a plan\'s operand of no form', 'toolPrivate', { spaces: [SPACE_ID], steps: [{ op: 'sum', values: ['1', 'velmorande'] }] }, 'steps', { path: '/steps/0/values/1', message: PAYLOAD_FORMS.private['/steps/*/values/*']! }],
            ['a listed row with no label', 'toolPrivate', { spaces: [SPACE_ID], steps: [{ op: 'count', rows: [{ id: 'velmorande', value: '1' }] }] }, 'steps', { path: '/steps/0/rows/0/label', message: PAYLOAD_FORMS.private['/steps/*/rows/*/label']! }],
            ['a name of the caller\'s own among the lines of a plan\'s step, which are one of its rows\' forms', 'toolPrivate', { spaces: [SPACE_ID], steps: [{ op: 'count', rows: { value: 'TEST', velmorande: 'TEST' } }] }, 'steps',
                { path: '/steps/0/rows', position: 1, code: 'unrecognized_keys', message: notDeclared(1) }],
            ['a turn\'s speaker of no name', 'sendMessage', { spaceId: SPACE_ID, conversationId: CONVERSATION_ID, want: 'rows', text: 'TEST', speaker: 'velmorande' }, 'speaker', { path: '/speaker', message: PAYLOAD_FORMS.chat['/speaker']! }],
        ] as const).map(([what, operationId, input, member, issue]): RefusalCase => ({
            name: `${what}: refused at its place and in the masker's words`, operationId, credential: apiKey, input: { projectId: PROJECT, ...input } as Readonly<Record<string, Json>>, expected: invalid, canary: 'velmorande',
            ...memberOff(operationId, member, { code: 'payload_invalid', ...issue }),
        })),
        // An input the operation requires, missing; one the client mints for the call, given; a key the client holds, given as a JWK alone; a
        // sealed read naming no Space: each refused by its cause's step.
        { name: 'an input the operation requires, missing', operationId: 'getJob', credential: apiKey, input: { projectId: PROJECT }, expected: invalid, cause: 'input_missing' },
        { name: 'a reply key given, which the client mints for each call', operationId: 'createEdgeToken', credential: session, input: { replyKey: jwkAlone },
            expected: invalid, cause: 'input_minted' },
        { name: 'a new client key given as a JWK alone, never a key the client holds', operationId: 'rotateClientKey', credential: session, input: { newClientKey: jwkAlone },
            expected: invalid, cause: 'key_not_held' },
        { name: 'a search naming no Space', operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [], question: 'TEST' }, expected: invalid,
            ...memberOff('search', 'spaces', { path: '/spaces', code: 'payload_invalid', message: PAYLOAD_FORMS.search['/spaces']! }), cause: 'spaces_missing' },
        { name: 'a tool\'s Spaces given as a text', operationId: 'toolRecords', credential: apiKey, input: { projectId: PROJECT, spaces: SPACE_ID, type: 'agreement' }, expected: invalid,
            ...memberOff('toolRecords', 'spaces', { path: '/spaces', code: 'payload_invalid', message: PAYLOAD_FORMS.records['/spaces']! }), cause: 'spaces_missing' },
        { name: 'a plan\'s step whose operation stands under another name', operationId: 'toolPrivate', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], steps: [{ velmorande: 'sum', values: ['1'] }] },
            expected: invalid, canary: 'velmorande', ...memberOff('toolPrivate', 'steps', { path: '/steps/0', position: 0, code: 'unrecognized_keys', message: notDeclared(0) }) },
        { name: 'a filter by a field named in capitals, which no field is: told by its place, and by the form of a name, before any request', operationId: 'toolRecords', credential: apiKey,
            input: { projectId: PROJECT, spaces: [SPACE_ID], type: 'agreement', where: { Velmorande: 'TEST' } }, expected: invalid, canary: 'Velmorande',
            ...memberOff('toolRecords', 'where', { path: '/where', position: 0, code: 'unrecognized_keys', message: `${notDeclared(0)}: ${PAYLOAD_FORMS.records['/where/{}']!}` }) },
        { name: 'a mark that names one name twice', operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], question: 'TEST', clear: ['velmorande', 'velmorande'] }, canary: 'velmorande',
            expected: { code: 'clear_refused', action: 'fix_request' }, ...memberOff('search', 'clear', { path: '/clear', code: 'invalid', message: PAYLOAD_FORMS.search['/clear']! }) },
        // No credential, or one of another kind or use than the operation takes; a job's fields off their closed list, which a refusal names
        // in its issue; a client with no anchor, which seals nothing and verifies no certificate: each refused by its code, its step its code's.
        { name: 'no credential, where the operation takes one', operationId: 'getJob', credential: null, input: { projectId: PROJECT, jobId: JOB_ID },
            expected: { code: 'credential_missing', action: 'reauthenticate' } },
        { name: 'an API key, where the operation takes a session alone', operationId: 'createApp', credential: apiKey, input: { projectId: PROJECT, name: 'TEST', kind: 'agent' },
            expected: { code: 'key_not_accepted', action: 'use_admin_session' } },
        { name: 'a session, where the operation takes an API key alone', operationId: 'createEndUser', credential: session, input: { projectId: PROJECT },
            expected: { code: 'api_key_required', action: 'fix_request' } },
        { name: 'a session of the data plane, where the operation is the administration\'s', operationId: 'createApp', credential: { ...session, use: 'data' },
            input: { projectId: PROJECT, name: 'TEST', kind: 'agent' }, expected: { code: 'admin_session_required', action: 'use_admin_session' } },
        { name: 'a session of the administration, where the operation is the data plane\'s', operationId: 'getJob', credential: admin, input: { projectId: PROJECT, jobId: JOB_ID },
            expected: { code: 'data_session_required', action: 'use_data_session' } },
        { name: 'a job\'s fields off their closed list', operationId: 'getJob', credential: apiKey, input: { projectId: PROJECT, jobId: JOB_ID, fields: 'state,TEST' }, expected: invalid },
        { name: 'a sealed write by a client with no anchor', ...ingest({}), unanchored: true, expected: { code: 'anchor_missing', action: 'none' } },
        { name: 'the masker\'s certificates read by a client with no anchor', operationId: 'getMaskerCertificates', credential: null, input: {}, unanchored: true, certificates: true,
            expected: { code: 'anchor_missing', action: 'none' } },
        // A value JSON cannot write as itself, each of its language's in each suite, where the SDK holds a member to its schema and where it
        // leaves it to the core or the masker, at its top and within it: refused by the member's name and its cause's step, never sent.
        ...([
            ['a JSON body\'s member', 'createApp', admin, { projectId: PROJECT, name: NOT_JSON_MARK, kind: 'agent' }, 'name'],
            ['a member within a JSON body\'s member', 'updateApp', admin, { projectId: PROJECT, appId: APP_ID, ifMatch: '"revision-7"', limits: { requestsPerMinute: NOT_JSON_MARK } }, 'limits'],
            ['a JSON body\'s member held to its schema', 'readChanges', apiKey, { projectId: PROJECT, spaces: [SPACE_ID, NOT_JSON_MARK] }, 'spaces'],
            ['a sealed member the masker holds', 'ingestMemory', apiKey, { projectId: PROJECT, spaceId: SPACE_ID, content: NOT_JSON_MARK }, 'content'],
            ['a sealed member held to its schema', 'search', apiKey, { projectId: PROJECT, spaces: [SPACE_ID], question: 'TEST', limit: NOT_JSON_MARK }, 'limit'],
        ] satisfies Array<[string, string, CredentialVector, Readonly<Record<string, Json>>, string]>).map(([what, operationId, credential, input, member]): RefusalCase => ({
            name: `${what}, a value JSON cannot write`, operationId, credential, input, expected: invalid, detail: `${operationId}'s ${member}: a JSON value`, cause: 'input_not_json',
        })),
        { name: 'a name a search marks, a value JSON cannot write', operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], question: 'TEST', clear: [NOT_JSON_MARK] },
            expected: { code: 'clear_refused', action: 'fix_request' }, detail: 'search\'s clear: a JSON value', cause: 'input_not_json' },
        // What a header takes of the inputs, refused by the input it is read off before any request, never by the header's member: a write
        // copying past COPIES_MOST tags, by the members that hold them and the bound; each member of the envelope's own off its schema; a
        // history's cursor its schema holds and its header does not.
        ...([['content', { content: tagsOf(0, COPIES_MOST + 1) }], ['records', { type: { ...TYPE }, records: [{ party: tagsOf(0, COPIES_MOST + 1) }] }],
            ['content and records', { content: tagsOf(0, COPIES_MOST), records: [{ party: [tagsOf(COPIES_MOST, 1)] }] }]] satisfies Array<[string, Record<string, Json>]>).map(([holding, over]): RefusalCase => ({
            name: `a write copying a tag past COPIES_MOST, its ${holding} holding them: refused by the members they are read off and the bound`, ...ingest(over),
            expected: invalid, detail: `ingestMemory's ${holding}: ${COPIES_MOST} tags copied from masked reads at the most`, cause: 'copies_past_most',
        })),
        // An untyped write copying no tag, its content past MAX_CONTENT_UNITS as the masker counts it: refused by its length and the bound
        // before any request.
        { name: 'an untyped write copying no tag, one UTF-16 code unit past the masker\'s bound, its last character counted two: refused by its length and the bound',
            ...ingest({ content: unitsLong(MAX_CONTENT_UNITS + 1) }), expected: { code: 'content_too_long', action: 'fix_request' },
            detail: `ingestMemory's content is ${MAX_CONTENT_UNITS + 1} UTF-16 code units, past the bound of ${MAX_CONTENT_UNITS}` },
        { name: 'a typed write\'s type off its schema, which its selector restates: refused by its name before any request', ...ingest({ type: { id: 'TEST-type', version: 1 } }),
            expected: invalid, ...memberOff('ingestMemory', 'type', { path: '/type', code: 'payload_invalid', message: PAYLOAD_FORMS.ingest['/type']! }) },
        ...([
            ['want', 'sendMessage', { want: 'TEST' }, '$.want: not one of [\'rows\', \'answer\', \'reason\']'], ['publish', 'sendMessage', { want: 'rows', publish: 'TEST' }, '$.publish: does not match ^[89a-f][0-9a-f]{31}$'],
            ['zone', 'sendMessage', { want: 'rows', zone: 841 }, '$.zone: above 840'], ['message', 'sendMessage', { want: 'rows', message: 'TEST' }, '$.message: does not match ^[0-7][a-f0-9]{31}$'],
            ['limit', 'readHistory', { limit: 0 }, '$.limit: below 1'], ['cursor', 'readHistory', { cursor: 'TEST' }, '$.cursor: does not match ^[1-9][0-9]{0,9}$'],
        ] as const).map(([member, operationId, over, said]): RefusalCase => ({
            name: `a conversation's ${member} off its schema: refused by its name before any request, never the header's member`, operationId, credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, conversationId: CONVERSATION_ID, ...(operationId === 'sendMessage' ? { text: 'TEST' } : {}), ...over },
            expected: invalid, detail: `${operationId}'s ${member}: ${said}`, cause: 'input_off_schema',
        })),
        // A read's consent, of two forms and no other: whatever is off in it, the form it takes, as every door says it.
        ...([['a search', 'search', { spaces: [SPACE_ID], question: 'TEST' }], ['a history', 'readHistory', { spaceId: SPACE_ID, conversationId: CONVERSATION_ID }], ['a tool', 'toolRecords', { spaces: [SPACE_ID], type: 'agreement' }]] as const)
            .map(([what, operationId, input]): RefusalCase => ({
                name: `${what}'s consent with a member beside its mode: refused by the form it takes, before any request`, operationId, credential: apiKey, expected: invalid, canary: 'velmorande',
                input: { projectId: PROJECT, ...input, consent: { mode: 'clear', velmorande: 'TEST' } } as Readonly<Record<string, Json>>,
                ...memberOff(operationId, 'consent', { path: '/consent', code: 'consent_invalid', message: PAYLOAD_FORMS.search['/consent']! }),
            })),
        { name: 'a history\'s cursor its schema holds and its header does not, past THREAD_POSITION_MOST: refused by its name before any request', operationId: 'readHistory',
            credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, conversationId: CONVERSATION_ID, cursor: String(THREAD_POSITION_MOST + 1) }, expected: invalid,
            detail: 'readHistory\'s cursor: not of the form its envelope\'s header holds', cause: 'input_not_sealed' },
        // A name of each script beside one of an array index, written after it in an input read from a JSON text: both SDKs place a member as
        // JSON.parse lists an object's members, an array index's name first, whatever order a language's parser keeps them in.
        ...FOUR_SCRIPTS.flatMap(([script, name]): RefusalCase[] => {
            const replaces = { document: `doc_${'ab'.repeat(16)}`, because: 'changed' };
            const replacing = `{"projectId":${JSON.stringify(PROJECT)},"spaceId":${JSON.stringify(SPACE_ID)},"content":"TEST","replaces":`
                + `{"document":${JSON.stringify(replaces.document)},"because":"changed",${JSON.stringify(name)}:"TEST","7":"TEST"}}`;
            const job = `{"projectId":${JSON.stringify(PROJECT)},"jobId":${JSON.stringify(JOB_ID)},${JSON.stringify(name)}:1,"7":1}`;
            return [
                { name: `an input the operation does not take, named in ${script} before one named by an array index, read from a JSON text`, operationId: 'getJob', credential: apiKey,
                    input: JSON.parse(job) as Readonly<Record<string, Json>>, text: job, expected: invalid, canary: name, detail: 'the input at place 0, from 0, is none getJob takes',
                    cause: 'input_unknown' },
                { name: `a replacement's members its schema does not declare, one named in ${script} before one named by an array index, read from a JSON text`,
                    operationId: 'ingestMemory', credential: apiKey, input: JSON.parse(replacing) as Readonly<Record<string, Json>>, text: replacing, expected: invalid, canary: name,
                    ...memberOff('ingestMemory', 'replaces', { path: '/replaces', code: 'unrecognized_keys', message: notDeclared(0), position: 0 }) },
            ];
        }),
        // An object's own names, which no table of operations holds: refused as any name it does not hold, never thrown past the SDK.
        ...['toString', 'constructor', '__proto__'].map((name): RefusalCase => ({
            name: `an operation named ${name}`, operationId: name, credential: apiKey, input: {}, expected: invalid, detail: 'the call\'s first argument names no operation the core serves',
            cause: 'no_operation',
        })),
        { name: 'paginate over an operation the core does not serve', operationId: 'velmorande', credential: apiKey, input: {}, paginate: true, expected: invalid, canary: 'velmorande',
            detail: 'the call\'s first argument names no operation the core serves', cause: 'no_page' },
        // Its success a 200 encrypted for a reply key, its every input given: refused by the page its plaintext is not, alone.
        { name: 'paginate over an operation whose encrypted answer opens to no page, an erasure\'s proposal', operationId: 'proposeErasure', credential: admin,
            input: { projectId: PROJECT, identity: '0a0b0c0d0e0f1a1b' }, paginate: true, expected: invalid, cause: 'no_page' },
        // A project's id or a Space's of another form than the server mints, in a path, a search's Spaces or a tool's: the SDK's own refusal.
        ...OTHER_PROJECT_IDS.map(([what, id]): RefusalCase => ({
            name: `a project's id, ${what}, in a path`, operationId: 'getJob', credential: apiKey, input: { projectId: id, jobId: JOB_ID }, expected: invalid, cause: 'path_off_grammar',
        })),
        ...OTHER_SPACE_IDS.flatMap(([what, id]): RefusalCase[] => [
            { name: `a Space's id, ${what}, in an ingest's path`, ...ingest({ spaceId: id }), expected: invalid, cause: 'path_off_grammar' },
            { name: `a Space's id, ${what}, among a search's Spaces`, operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID, id], question: 'TEST' }, expected: invalid,
                cause: 'input_off_schema' },
            { name: `a Space's id, ${what}, first among a tool's Spaces`, operationId: 'toolRecords', credential: apiKey, input: { projectId: PROJECT, spaces: [id], type: 'agreement' }, expected: invalid,
                cause: 'input_off_schema' },
        ]),
    ];
}

/** A credential a client is made with: its kind, its bearer and its use as given, its key the file's by name or a value given in its place. */
type CredentialGiven = { readonly kind: Json; readonly bearer: Json; readonly key?: string; readonly clientKey?: Json; readonly use?: Json };

type ClientCase = {
    readonly name: string;
    /** The options, by the TypeScript SDK's names, each SDK's by its own spelling: a credential as given, its key loaded where it names one. */
    readonly options: Readonly<Record<string, Json>> & { readonly credential?: CredentialGiven };
    /** The client made, or its refusal by its code, action and cause, the same detail in both languages where it says one. */
    readonly expected: { readonly made: true } | { readonly code: string; readonly action: string; readonly cause: string; readonly detail?: string; readonly canary?: string };
    /** A case of the TypeScript SDK alone: a store of the certificates, which the Python SDK keeps none of. */
    readonly typescript?: true;
};

/**
 * A client made of its options, as each SDK makes one: refused as a request's input is, before any request, by the option's name and its
 * form -- an endpoint not canonical, a connect not loopback, an anchor of another form or of no environment, retries of no whole number, a
 * credential of another kind, bearer or use --, one it does not take by its place, never its name; and the controls, made.
 */
function clientCases(): ClientCase[] {
    // Rereads that read nothing yet: none running, no start, no document.
    const noReread = { reading: null, readAt: null, document: null } as const;
    const stateStore = 'the anchor\'s state is kept in a store: its load and its save functions';
    const certificatesStore = 'the certificates are kept in a store: its load and its save functions';
    const rereadsForm = 'the rereads shared hold none or the reread running, none or when the last began, a number, and none or what it read, a document of texts';
    const roots = (JSON.parse(readFileSync(ANCHOR_VECTORS_FILE, 'utf8')) as { readonly roots: Readonly<Record<string, Root>> }).roots;
    const anchor = { principal: [{ kid: (roots.main as Root).kid, jwk: (roots.main as Root).public }], recovery: [{ kid: (roots.recovery as Root).kid, jwk: (roots.recovery as Root).public }] };
    const credential: CredentialGiven = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    const refused = (cause: string, detail?: string, canary?: string) => ({ code: 'invalid_request', action: 'fix_request', cause, ...(detail === undefined ? {} : { detail }), ...(canary === undefined ? {} : { canary }) });
    const retries = 'retries is a whole number from 0';
    return [
        { name: 'the control: an endpoint, a loopback connect, an environment and its anchor, retries 0 and a credential', expected: { made: true },
            options: { endpoint: ORIGIN, connect: 'http://127.0.0.1:8080', environment: 'dev', anchor, retries: 0, credential } },
        { name: 'the control: an endpoint alone', options: { endpoint: ORIGIN }, expected: { made: true } },
        ...['http://api.example.test', `${ORIGIN}/`, `${ORIGIN}?TEST`, 'https://user@api.example.test', 'api.example.test', ''].map((endpoint): ClientCase => ({
            name: `an endpoint that is no canonical origin, ${JSON.stringify(endpoint)}`, options: { endpoint }, expected: refused('option_off_form') })),
        { name: 'a connect to another host than a loopback', options: { endpoint: ORIGIN, connect: ORIGIN }, expected: refused('option_off_form', 'connect names a loopback address alone') },
        { name: 'an anchor without the environment its certificates name', options: { endpoint: ORIGIN, anchor },
            expected: refused('option_off_form', 'an anchor verifies certificates of one environment, which the client names') },
        { name: 'an anchor holding a member past its roots, its floors and its revoked roots', options: { endpoint: ORIGIN, environment: 'dev', anchor: { ...anchor, roots: [] } },
            expected: refused('option_off_form', 'the anchor is of another form: an anchor lists its main roots and its recovery roots, and holds nothing past them but its floors and its revoked roots') },
        ...([['below 0', -1], ['a fraction', 1.5], ['a text', '3'], ['a truth value', true]] as const).map(([what, value]): ClientCase => ({
            name: `retries ${what}`, options: { endpoint: ORIGIN, retries: value }, expected: refused('option_off_form', retries) })),
        { name: 'a credential of another kind than a session\'s or an API key\'s', options: { endpoint: ORIGIN, credential: { ...credential, kind: 'TEST-kind' } },
            expected: refused('option_off_form', 'a credential is a session\'s or an API key\'s') },
        { name: 'a credential whose bearer is a number', options: { endpoint: ORIGIN, credential: { ...credential, bearer: 7 } },
            expected: refused('option_off_form', 'a credential\'s bearer is a string or a Secret') },
        { name: 'a session\'s credential of another use than data or admin', options: { endpoint: ORIGIN, credential: { ...credential, kind: 'session', use: 'TEST-use' } },
            expected: refused('option_off_form', 'a session\'s use is data or admin') },
        { name: 'a credential whose key is a public key\'s JWK alone, no key the client holds', expected: refused('option_off_form'),
            options: { endpoint: ORIGIN, credential: { kind: 'apiKey', bearer: API_KEY_BEARER, clientKey: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'A'.repeat(43) } } } },
        // A function the client calls -- its clock, its wait, its randomness, its fetch (the Python SDK's transport) -- of another form, refused
        // at its making, never by the language's error at the call that first calls it; null taken as none, as Python's None.
        ...(['now', 'sleep', 'random'] as const).flatMap((name): ClientCase[] => ([['a number', 5], ['a text', 'TEST']] as const).map(([what, value]): ClientCase => ({
            name: `${name} ${what}`, options: { endpoint: ORIGIN, [name]: value }, expected: refused('option_off_form', `${name} is a function`) }))),
        { name: 'fetch a text, the Python SDK\'s transport', options: { endpoint: ORIGIN, fetch: 'TEST' }, expected: refused('option_off_form') },
        { name: 'the control: fetch, now, sleep and random null, each taken as none', options: { endpoint: ORIGIN, fetch: null, now: null, sleep: null, random: null }, expected: { made: true } },
        // What the client keeps and shares, held at its making to what it calls and reads of each, never to a class: a store's load and save
        // (the anchor's state; the certificates', TypeScript's alone); the rereads' reread running, when the last began and the document it
        // read, each none or of its form. Null taken as none.
        ...([['a number', 5], ['a text', 'TEST'], ['with no save', { load: FUNCTION_MARK }], ['with no load', { save: FUNCTION_MARK }],
            ['whose save is a text', { load: FUNCTION_MARK, save: 'TEST' }]] as const).flatMap(([what, store]): ClientCase[] => [
            { name: `the anchor's state store ${what}`, options: { endpoint: ORIGIN, anchorState: store }, expected: refused('option_off_form', stateStore) },
            { name: `the certificates' store ${what}, of TypeScript's alone`, options: { endpoint: ORIGIN, certificates: store }, typescript: true,
                expected: refused('option_off_form', certificatesStore) },
        ]),
        ...([['a number', 5], ['no member', {}], ['a reread running that is a text', { ...noReread, reading: 'TEST' }],
            ['a start that is a text', { ...noReread, readAt: 'TEST' }], ['a start that is a truth value', { ...noReread, readAt: true }],
            ['a document that is a text', { ...noReread, document: 'TEST' }], ['a document of no certificates', { ...noReread, document: {} }], ['a document of a certificate that is no text', { ...noReread, document: { certificates: [5] } }],
            ['a document whose revocations are a text', { ...noReread, document: { certificates: ['TEST'], rootRevocations: 'TEST' } }],
        ] as ReadonlyArray<readonly [string, Json]>).map(([what, rereads]): ClientCase => ({ name: `rereads of ${what}`, options: { endpoint: ORIGIN, rereads }, expected: refused('option_off_form', rereadsForm) })),
        { name: 'the control: a store of its load and save, rereads of none of each', options: { endpoint: ORIGIN, anchorState: { load: FUNCTION_MARK, save: FUNCTION_MARK }, rereads: noReread },
            expected: { made: true } },
        { name: 'the control: rereads of a reread running, its start and a document of texts', expected: { made: true },
            options: { endpoint: ORIGIN, rereads: { reading: PROMISE_MARK, readAt: 1, document: { certificates: ['TEST'], rootRevocations: ['TEST'] } } } },
        { name: 'the control: rereads of a start that is a fraction and a document of no revocations', options: { endpoint: ORIGIN, rereads: { ...noReread, readAt: 2.5, document: { certificates: [] } } },
            expected: { made: true } },
        { name: 'the control: the anchor\'s state store and the rereads null, each taken as none', options: { endpoint: ORIGIN, anchorState: null, rereads: null }, expected: { made: true } },
        { name: 'the control: a certificates\' store of its load and save, of TypeScript\'s alone', options: { endpoint: ORIGIN, certificates: { load: FUNCTION_MARK, save: FUNCTION_MARK } },
            typescript: true, expected: { made: true } },
        { name: 'the control: a certificates\' store null, of TypeScript\'s alone', options: { endpoint: ORIGIN, certificates: null }, typescript: true, expected: { made: true } },
        // An option the client does not take, named in each of four scripts: refused by its place among the options, never its name.
        ...FOUR_SCRIPTS.map(([script, name]): ClientCase => ({
            name: `an option the client does not take, named in ${script}`, options: { endpoint: ORIGIN, [name]: `${name}-TEST-value` }, expected: refused('keyword_unknown', undefined, name) })),
    ];
}

type HeadCase = {
    readonly name: string; readonly operationId: string; readonly credential: CredentialVector; readonly input: Readonly<Record<string, Json>>;
    /** The answer's bytes, one a character, served on a socket to the SDK's own transport whatever it was asked, every time. */
    readonly raw: string;
    readonly expected: { readonly requests: number; readonly clockOffsetMs: number; readonly outcome: RetryOutcome };
};

/**
 * An answer's head as each SDK's own transport reads it off a socket, retries 0, as fetch (llhttp, strict) reads one: a line folded or ended
 * by a bare LF, a name of no token or space before its colon, a control in a value but the tab, an unasked 100 or 101 refused, transport_failed,
 * its Date correcting nothing; a tab, trailing spaces, a byte past ASCII read, and an interim head of 102 to 199 read past, none of its fields.
 */
function headCases(): HeadCase[] {
    const job = { operationId: 'getJob', credential: { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' } as CredentialVector, input: { projectId: PROJECT, jobId: JOB_ID } };
    const stale = problemAnswer(401, 'client_proof_stale', 'sign_request', false) as { readonly body: Json };
    const answer = (status: string, fields: readonly string[], body: Json, end = '\r\n'): string => {
        const text = JSON.stringify(body);
        return `HTTP/1.1 ${status}${end}${fields.map((field) => `${field}${end}`).join('')}Content-Length: ${text.length}${end}Connection: close${end}${end}${text}`;
    };
    const date = httpDate(NOW_MS + 120_000);
    const [day, time] = [date.slice(0, 16), date.slice(17)];
    const refusedAnswer = (fields: readonly string[]) => answer('401 Unauthorized', [...fields, 'Content-Type: application/problem+json'], stale.body);
    const queued = (fields: readonly string[]) => answer('200 OK', ['Content-Type: application/json', ...fields], { jobId: JOB_ID, state: 'queued' });
    const failed = { requests: 1, clockOffsetMs: 0, outcome: { code: 'transport_failed', action: 'retry', status: null, exhausted: true } };
    const read = { requests: 1, clockOffsetMs: 0, outcome: { ok: true } } as const;
    const interim = (status: string, fields: readonly string[] = []): string => `HTTP/1.1 ${status}\r\n${fields.map((field) => `${field}\r\n`).join('')}\r\n`;
    return [
        { name: 'the control: a Date on one line corrects the clock once', raw: refusedAnswer([`Date: ${date}`]),
            expected: { requests: 2, clockOffsetMs: offsetFor(120_000), outcome: { code: 'client_proof_stale', action: 'sign_request', status: 401, exhausted: false } } },
        { name: 'a Date folded over two lines, the second opened by a space', raw: refusedAnswer([`Date: ${day}`, ` ${time}`]), expected: failed },
        { name: 'a Date folded over two lines, the second opened by a tab', raw: refusedAnswer([`Date: ${day}`, `\t${time}`]), expected: failed },
        { name: 'a Date ended by a bare LF', raw: answer('401 Unauthorized', [`Date: ${date}\n` + 'Content-Type: application/problem+json'], stale.body), expected: failed },
        { name: 'every line of the head ended by a bare LF', raw: answer('401 Unauthorized', [`Date: ${date}`, 'Content-Type: application/problem+json'], stale.body, '\n'), expected: failed },
        { name: 'the status line alone ended by a bare LF', raw: queued([]).replace('\r\n', '\n'), expected: failed },
        { name: 'the blank line that ends the head a bare LF', raw: queued([]).replace('\r\n\r\n', '\r\n\n'), expected: failed },
        { name: 'an interim 100 the client did not ask for, before the answer', raw: `HTTP/1.1 100 Continue\r\n\r\n${queued([])}`, expected: failed },
        { name: 'a space before the colon of a Date', raw: refusedAnswer([`Date : ${date}`]), expected: failed },
        { name: 'a tab before the colon of a field', raw: queued(['X-Note\t: TEST']), expected: failed },
        { name: 'a field\'s name of no token', raw: queued(['X(Note): TEST']), expected: failed },
        { name: 'a field of no name', raw: queued([': TEST']), expected: failed },
        { name: 'a field of no colon', raw: queued(['X-Note TEST']), expected: failed },
        { name: 'a value holding a NUL', raw: queued(['X-Note: TE\u0000ST']), expected: failed },
        { name: 'a value holding a DEL', raw: queued(['X-Note: TE\u007fST']), expected: failed },
        { name: 'a value holding a CR alone', raw: queued(['X-Note: TE\rST']), expected: failed },
        { name: 'a 200 whose Content-Type is folded', raw: answer('200 OK', ['Content-Type: application/json;', ' charset=utf-8'], { jobId: JOB_ID, state: 'queued' }), expected: failed },
        { name: 'the control: a 200 read', raw: queued([]), expected: read },
        { name: 'a value holding a tab, read', raw: queued(['X-Note: TE\tST']), expected: read },
        { name: 'a value holding a byte past ASCII, read', raw: queued(['X-Note: TEST\u00e9']), expected: read },
        { name: 'a value ended by spaces, and one after a colon with none before it, read', raw: queued(['X-Note: TEST   ', 'X-Other:TEST']), expected: read },
        { name: 'an interim 103 with a field before the answer, read past', raw: `${interim('103 Early Hints', ['Link: </TEST.css>; rel=preload'])}${queued([])}`, expected: read },
        { name: 'interim heads of 102 and of 199 before the answer, each read past', raw: `${interim('102 Processing')}${interim('199 TEST')}${queued([])}`, expected: read },
        { name: 'an interim 103 of no reason before the answer, read past', raw: `${interim('103')}${queued([])}`, expected: read },
        { name: 'an interim 103 with a Date two minutes ahead before a stale refusal with none: the answer\'s fields alone read, no correction',
            raw: `${interim('103 Early Hints', [`Date: ${date}`])}${refusedAnswer([])}`,
            expected: { requests: 1, clockOffsetMs: 0, outcome: { code: 'client_proof_stale', action: 'sign_request', status: 401, exhausted: false } } },
        { name: 'a switch of protocols the client did not ask for, before the answer', raw: `${interim('101 Switching Protocols')}${queued([])}`, expected: failed },
        { name: 'an interim 103, then an interim 100 the client did not ask for', raw: `${interim('103 Early Hints')}${interim('100 Continue')}${queued([])}`, expected: failed },
        { name: 'an interim 103 whose field is folded', raw: `${interim('103 Early Hints', ['Link: </TEST.css>;', ' rel=preload'])}${queued([])}`, expected: failed },
        { name: 'an interim 103 whose field has no colon', raw: `${interim('103 Early Hints', ['Link </TEST.css>'])}${queued([])}`, expected: failed },
        { name: 'an interim 103 ended by a bare LF', raw: `HTTP/1.1 103 Early Hints\n\n${queued([])}`, expected: failed },
        { name: 'an interim 103 alone, the connection then closed', raw: interim('103 Early Hints'), expected: failed },
        { name: 'the answer\'s head cut before its blank line, the connection then closed', raw: `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n`, expected: failed },
        { name: 'an interim 103, then the answer\'s head cut before its blank line', raw: `${interim('103 Early Hints')}HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n`, expected: failed },
    ].map((c) => ({ ...job, ...c }));
}

/** What a document's pages declare: who spoke them and what they are, null for none. */
type Declared = { readonly speaker: string | null; readonly source: string | null };

type DocumentOutcome =
    | { readonly pages: ReadonlyArray<{ readonly number: number; readonly jobId: string }> }
    | {
        readonly code: string; readonly action: string; readonly status: number | null; readonly exhausted: boolean;
        /** Where the document stopped and what its pages declared, which the refusal carries for its resumption; null before any page was sent. */
        readonly document: ({ readonly sourceDoc: string; readonly page: number; readonly admitted: readonly number[] } & Declared) | null;
        /** The refusal's detail, the same in both languages, and a text no printable form of it holds. */
        readonly detail?: string;
        readonly canary?: string;
        /** The cause whose step a refusal made before any request says (CLIENT_STEPS), where its code's step reads what it does not carry. */
        readonly cause?: string;
        /** The request's id a refusal of the client's own of an answer carries, its answer's GB-Request-Id. */
        readonly requestId?: string;
    };

type DocumentCase = {
    readonly name: string; readonly credential: CredentialVector; readonly input: Readonly<Record<string, Json>>;
    /** The input as a JSON text, each language reading it with its own parser: its members in the order its text writes them. */
    readonly text?: string;
    readonly answers: readonly Scripted[];
    readonly expected: {
        /** The pages' requests, each by the page it carries: one page's requests carry one memory id and one key. */
        readonly sent: readonly number[];
        readonly certificateReads: number;
        readonly waits: readonly number[];
        readonly clockOffsetMs: number;
        /** A page's memory id and key, where the case gives them: a resumption's stopped page. */
        readonly pagesSent?: ReadonlyArray<{ readonly page: number; readonly memoryId: string; readonly idempotencyKey: string }>;
        /** Each request's GB-Document-Page, in the order of `sent`: its document, its page and its version's id where it carries one. */
        readonly pagesNamed?: readonly string[];
        /** Whether each request says that others follow its page, in the order of `sent`: of a page sent alone, all but the last given, and it too where the input says so. */
        readonly pagesFollowed?: readonly boolean[];
        /** What every request's payload declares, its speaker and its source: none where the case gives none. */
        readonly declared?: Declared;
        readonly outcome: DocumentOutcome;
    };
};

const NONE_DECLARED: Declared = { speaker: null, source: null };

/**
 * A case with what each of its requests says of its page in its headers: the document's, the page sent, and the version a resumption gives
 * back; and whether others follow it, which no page of a version says.
 */
function pagesSaid(c: DocumentCase): DocumentCase {
    const version = ((c.input.resume ?? null) as { readonly version?: { readonly id: string } | null } | null)?.version?.id;
    const given = Array.isArray(c.input.pages) ? c.input.pages as ReadonlyArray<string | { readonly number?: number } | null> : [];
    const last = given.reduce<number>((before, page) => (typeof page === 'object' ? page?.number : undefined) ?? before + 1, 0);
    const { sent } = c.expected;
    return {
        ...c, expected: {
            ...c.expected, pagesNamed: sent.map((page) => `${SOURCE_DOC}/${page}${version === undefined ? '' : `/${version}`}`),
            pagesFollowed: sent.map((page) => version === undefined && (page !== last || c.input.pagesFollow === true)),
        },
    };
}

/** A document's pages through the SDK's ingestDocument over the client's flow: its stop as the SDK's refusal, its resumption, its refresh. */
function documentCases(): DocumentCase[] {
    const apiKey: CredentialVector = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    const pages = ['TEST page one: Ada met Charles.', 'TEST page two: in London.'];
    const input = { projectId: PROJECT, spaceId: SPACE_ID, pages, sourceDoc: SOURCE_DOC };
    const masker = problemAnswer(503, 'masker_unavailable', 'retry', true, { 'retry-after': '5' });
    const rotated = problemAnswer(400, 'ingress_key_rotated', 'refresh_certificates', false);
    const stoppedAt = (page: number, admitted: number[]) => ({ sourceDoc: SOURCE_DOC, page, admitted, ...NONE_DECLARED });
    const resumeKey = '00000000-0000-4000-8000-0000000002ee';
    const resumeMemory = '0123456789abcdef0123456789ab0002';
    const resumed = (stop: Readonly<Record<string, unknown>>) => ({ sourceDoc: SOURCE_DOC, version: null, closes: null, attempts: 1, ...stop });
    return [
        {
            name: 'a document stopped at its second page, the masker away past the page\'s budget: the refusal the page\'s last answer, the first page admitted in it',
            credential: apiKey, input, answers: [answerOf(202, jobAccepted(1)), masker, masker, masker, masker, masker],
            expected: { sent: [1, 2, 2, 2, 2, 2], certificateReads: 1, waits: [5_000, 5_000, 5_000, 5_000], clockOffsetMs: 0, outcome: { code: 'masker_unavailable', action: 'retry', status: 503, exhausted: true, document: stoppedAt(2, [1]) } },
        },
        {
            name: 'a document refused at its first page, a credential the core no longer takes: the refusal\'s code and action, nothing admitted',
            credential: apiKey, input, answers: [problemAnswer(401, 'unauthorized', 'reauthenticate', false)],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unauthorized', action: 'reauthenticate', status: 401, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'refresh_certificates at a page: the certificates read again once, and the document resumed from that page with its memory id and key',
            credential: apiKey, input, answers: [rotated, answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1, 1, 2], certificateReads: 2, waits: [], clockOffsetMs: 0, outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] } },
        },
        {
            name: 'refresh_certificates twice: read again once, then the refusal, its document\'s stop in it',
            credential: apiKey, input, answers: [rotated, rotated],
            expected: { sent: [1, 1], certificateReads: 2, waits: [], clockOffsetMs: 0, outcome: { code: 'ingress_key_rotated', action: 'refresh_certificates', status: 400, exhausted: true, document: stoppedAt(1, []) } },
        },
        {
            name: 'a document resumed from its stop: the pages admitted not sent again, the stopped page with its memory id and its key',
            credential: apiKey,
            input: {
                ...input, resume: {
                    sourceDoc: SOURCE_DOC, version: null, closes: null, page: 2, memoryId: resumeMemory, idempotencyKey: resumeKey,
                    ingested: [{ number: 1, memoryId: '0123456789abcdef0123456789ab0001', idempotencyKey: '00000000-0000-4000-8000-0000000001ad', jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 }],
                },
            },
            answers: [answerOf(202, jobAccepted(2))],
            expected: {
                sent: [2], certificateReads: 1, waits: [], clockOffsetMs: 0, pagesSent: [{ page: 2, memoryId: resumeMemory, idempotencyKey: resumeKey }],
                outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] },
            },
        },
        {
            name: 'a page of a clock 10 s ahead, envelope_not_yet_valid with the core\'s Date: the clock corrected once, the page sealed again',
            credential: apiKey, input, answers: [problemAnswer(400, 'envelope_not_yet_valid', 'reseal', false, { date: httpDate(NOW_MS - 10_000) }), answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1, 1, 2], certificateReads: 1, waits: [], clockOffsetMs: offsetFor(-10_000), outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] } },
        },
        {
            name: 'one send a page, a clock 10 s ahead: the resend after the clock\'s correction is none of the page\'s sends, and the document is sealed',
            credential: apiKey, input: { ...input, maxAttempts: 1 },
            answers: [problemAnswer(400, 'envelope_not_yet_valid', 'reseal', false, { date: httpDate(NOW_MS - 10_000) }), answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1, 1, 2], certificateReads: 1, waits: [], clockOffsetMs: offsetFor(-10_000), outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] } },
        },
        {
            name: 'a page past the masker\'s bound: refused before any page is sent, fix_request',
            credential: apiKey, input: { ...input, pages: ['TEST', 'x'.repeat(20_001)] }, answers: [],
            expected: {
                sent: [], certificateReads: 1, waits: [], clockOffsetMs: 0,
                outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null, cause: 'document_unsendable' },
            },
        },
        // A page's acceptance holds its declared answer, as a single ingest's does: a 202 with a job's id of another grammar is no
        // acceptance, the document stopped at the page as the client's own response_invalid, the pages before it admitted.
        {
            name: 'a page answered 202 off its declared schema, a job id of another grammar: no acceptance, the document stopped there, response_invalid, the request\'s id carried',
            credential: apiKey, input, answers: [answerOf(202, { status: 'Accepted', jobId: 'job_not-a-job', state: 'queued', repeated: false }, { 'gb-request-id': requestIdOf(4) })],
            expected: {
                sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0,
                outcome: { code: 'response_invalid', action: 'none', status: null, exhausted: false, document: stoppedAt(1, []), requestId: requestIdOf(4) },
            },
        },
        {
            name: 'a page\'s acceptance nested ANSWER_MOST_DEPTH deep, and the next one\'s: both admitted',
            credential: apiKey, input, answers: [answerOf(202, { ...(jobAccepted(1) as Record<string, Json>), deep: nested(ANSWER_MOST_DEPTH - 1) }), answerOf(202, jobAccepted(2))],
            expected: { sent: [1, 2], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] } },
        },
        {
            name: 'a page refused with a problem nested ANSWER_MOST_DEPTH deep: the document stopped there with its code',
            credential: apiKey, input, answers: [problemAnswer(409, 'idempotency_key_reused', 'none', false, {}, { deep: nested(ANSWER_MOST_DEPTH - 1) })],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'idempotency_key_reused', action: 'none', status: 409, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'a page refused with a problem nested a level past ANSWER_MOST_DEPTH: no problem, the document stopped there read by its status alone',
            credential: apiKey, input, answers: [problemAnswer(409, 'idempotency_key_reused', 'none', false, {}, { deep: nested(ANSWER_MOST_DEPTH) })],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unexpected_answer', action: 'none', status: 409, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'a page of a clock 10 s ahead, envelope_not_yet_valid with the core\'s Date and a problem nested ANSWER_MOST_DEPTH deep: the clock corrected once, the page sealed again',
            credential: apiKey, input, answers: [problemAnswer(400, 'envelope_not_yet_valid', 'reseal', false, { date: httpDate(NOW_MS - 10_000) }, { deep: nested(ANSWER_MOST_DEPTH - 1) }), answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1, 1, 2], certificateReads: 1, waits: [], clockOffsetMs: offsetFor(-10_000), outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] } },
        },
        {
            name: 'a page of a clock 10 s ahead, envelope_not_yet_valid with the core\'s Date and a problem nested a level past ANSWER_MOST_DEPTH: no problem, the clock as it was, the document stopped there read by its status alone',
            credential: apiKey, input, answers: [problemAnswer(400, 'envelope_not_yet_valid', 'reseal', false, { date: httpDate(NOW_MS - 10_000) }, { deep: nested(ANSWER_MOST_DEPTH) }), answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unexpected_answer', action: 'none', status: 400, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'a page\'s acceptance nested a level past ANSWER_MOST_DEPTH: no acceptance, the document stopped there, response_invalid',
            credential: apiKey, input, answers: [answerOf(202, { ...(jobAccepted(1) as Record<string, Json>), deep: nested(ANSWER_MOST_DEPTH) })],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'response_invalid', action: 'none', status: null, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'a page\'s acceptance with a member written twice, the first nested a level past ANSWER_MOST_DEPTH: no acceptance, the document stopped there, response_invalid',
            credential: apiKey, input, answers: [{ ...answerOf(202, null), text: twice(jobAccepted(1), ANSWER_MOST_DEPTH) }],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'response_invalid', action: 'none', status: null, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'a page of a clock 10 s ahead, envelope_not_yet_valid with the core\'s Date and a problem with a member written twice, the first nested a level past ANSWER_MOST_DEPTH: the clock as it was, the document stopped there read by its status alone',
            credential: apiKey, input, answers: [{ ...problemAnswer(400, 'envelope_not_yet_valid', 'reseal', false, { date: httpDate(NOW_MS - 10_000) }),
                text: twice((problemAnswer(400, 'envelope_not_yet_valid', 'reseal', false) as { body: Json }).body, ANSWER_MOST_DEPTH) }, answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'unexpected_answer', action: 'none', status: 400, exhausted: false, document: stoppedAt(1, []) } },
        },
        {
            name: 'two pages answered under one job: the document not whole, document_incomplete, by the places of the two pages, its step to report it',
            credential: apiKey, input, answers: [answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(1))],
            expected: {
                sent: [1, 2], certificateReads: 1, waits: [], clockOffsetMs: 0,
                outcome: { code: 'document_incomplete', action: 'none', status: null, exhausted: false, document: null, detail: 'the pages admitted at places 0 and 1, from 0, hold one job' },
            },
        },
        {
            name: 'page one accepted, page two answered 202 with no job at all: the document stopped at page two, response_invalid, page one admitted',
            credential: apiKey, input, answers: [answerOf(202, jobAccepted(1)), answerOf(202, { status: 'Accepted' })],
            expected: { sent: [1, 2], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { code: 'response_invalid', action: 'none', status: null, exhausted: false, document: stoppedAt(2, [1]) } },
        },
        // A call that later pages follow: pagesFollow, and its last page says it too, in the first sending and in the resumption from its stop;
        // beside whole, whose pages name their list, it is refused before any page is sent.
        {
            name: 'two pages of a call that others follow: each says that others follow it, the last too',
            credential: apiKey, input: { ...input, pagesFollow: true }, answers: [answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: { sent: [1, 2], certificateReads: 1, waits: [], clockOffsetMs: 0, outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] } },
        },
        {
            name: 'a call that others follow resumed from its stop: the stopped page, the last given, says that others follow it',
            credential: apiKey,
            input: {
                ...input, pagesFollow: true, resume: {
                    sourceDoc: SOURCE_DOC, version: null, closes: null, page: 2, memoryId: resumeMemory, idempotencyKey: resumeKey,
                    ingested: [{ number: 1, memoryId: '0123456789abcdef0123456789ab0001', idempotencyKey: '00000000-0000-4000-8000-0000000001ad', jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 }],
                },
            },
            answers: [answerOf(202, jobAccepted(2))],
            expected: {
                sent: [2], certificateReads: 1, waits: [], clockOffsetMs: 0, pagesSent: [{ page: 2, memoryId: resumeMemory, idempotencyKey: resumeKey }],
                outcome: { pages: [{ number: 1, jobId: `job_${'1'.repeat(32)}` }, { number: 2, jobId: `job_${'2'.repeat(32)}` }] },
            },
        },
        {
            name: 'a document sent whole by a call that says others follow it: refused before any page is sent, fix_request',
            credential: apiKey, input: { ...input, whole: true, pagesFollow: true }, answers: [],
            expected: {
                sent: [], certificateReads: 1, waits: [], clockOffsetMs: 0,
                outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null, cause: 'document_unsendable' },
            },
        },
        ...declaredCases(apiKey, input, resumed),
        ...malformedKeyCases(apiKey, input.pages, resumed),
        ...resumptionCases(apiKey, input.pages, resumed),
        ...unsaidCases(apiKey, input.pages, resumed),
        // A document's project or Space of another form than the server mints: the SDK's own refusal, before any request, the certificates' read among them.
        ...[...OTHER_PROJECT_IDS.map(([what, id]) => [`project's id, ${what}`, { projectId: id }] as const), ...OTHER_SPACE_IDS.map(([what, id]) => [`Space's id, ${what}`, { spaceId: id }] as const)]
            .map(([what, over]): DocumentCase => ({
                name: `a document's ${what}: refused by its name before any request`, credential: apiKey, input: { ...input, ...over }, answers: [],
                expected: {
                    sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0,
                    outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null, cause: 'path_off_grammar' },
                },
            })),
    ].map(pagesSaid);
}

/**
 * A document's declaration, who spoke its pages and what they are: carried by every page sent, named by the stop, declared again by the
 * resumption from the stop alone; a resumption that declares otherwise refused before any request, and a value off its list before any
 * page, in both languages.
 */
function declaredCases(apiKey: CredentialVector, input: Readonly<Record<string, Json>>, resumed: (stop: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>): DocumentCase[] {
    const said: Declared = { speaker: 'agent', source: 'said' };
    const ids = (n: number) => ({ memoryId: `0123456789abcdef0123456789ab045${n}`, idempotencyKey: `00000000-0000-4000-8000-0000000004b${n}` });
    const pages = (input.pages as readonly string[]).map((content, i) => ({ content, number: i + 1, ...ids(i + 1) }));
    const stop = resumed({ ...ids(2), page: 2, ingested: [{ number: 1, ...ids(1), jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 }], ...said });
    const refused = (certificateReads: number, cause: string) => ({
        sent: [], certificateReads, waits: [], clockOffsetMs: 0, outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null, cause },
    });
    const of = (over: Readonly<Record<string, unknown>>) => ({ ...input, pages, ...over }) as unknown as Readonly<Record<string, Json>>;
    return [
        {
            name: 'a document declared said by an agent, refused at its second page: every page sent carries the declaration, and the stop names it for the resumption',
            credential: apiKey, input: of(said), answers: [answerOf(202, jobAccepted(1)), problemAnswer(401, 'unauthorized', 'reauthenticate', false)],
            expected: {
                sent: [1, 2], certificateReads: 1, waits: [], clockOffsetMs: 0, declared: said,
                outcome: { code: 'unauthorized', action: 'reauthenticate', status: 401, exhausted: false, document: { sourceDoc: SOURCE_DOC, page: 2, admitted: [1], ...said } },
            },
        },
        {
            name: 'the declared document resumed from its stop, no declaration given: the stopped page with its ids carries the stop\'s declaration',
            credential: apiKey, input: of({ resume: stop }), answers: [answerOf(202, jobAccepted(2))],
            expected: {
                sent: [2], certificateReads: 1, waits: [], clockOffsetMs: 0, declared: said, pagesSent: [{ page: 2, ...ids(2) }],
                outcome: { pages: [1, 2].map((n) => ({ number: n, jobId: `job_${String(n).repeat(32)}` })) },
            },
        },
        { name: 'a resumption declaring another speaker than its stop: refused before any request', credential: apiKey, input: of({ resume: stop, speaker: 'person' }), answers: [],
            expected: refused(0, 'stop_declared_otherwise') },
        { name: 'a resumption declaring another source than its stop: refused before any request', credential: apiKey, input: of({ resume: stop, source: 'document' }), answers: [],
            expected: refused(0, 'stop_declared_otherwise') },
        { name: 'a speaker off its list: refused before any page is sent, fix_request', credential: apiKey, input: of({ speaker: 'robot' }), answers: [], expected: refused(1, 'document_unsendable') },
    ];
}

/**
 * A page's key of another form than a lowercase UUIDv4, bare, given with its page or in the stop given back -- a quote in it among them,
 * which a header alone may wrap a key in --: refused by its name, malformed_idempotency_key, before any request, the certificates' read
 * among them, in both languages; and the control, the pages given keys of their form, each sent with its own.
 */
function malformedKeyCases(apiKey: CredentialVector, texts: readonly string[], resumed: (stop: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>): DocumentCase[] {
    const ids = (n: number) => ({ memoryId: `0123456789abcdef0123456789ab030${n}`, idempotencyKey: `00000000-0000-4000-8000-0000000003a${n}` });
    const key = ids(2).idempotencyKey;
    const forms: ReadonlyArray<readonly [string, string]> = [
        ['in the quotes a header may wrap it in', `"${key}"`], ['in upper case', key.toUpperCase()], ['of another version', key.replace('-4000-', '-1000-')],
        ['nil', '00000000-0000-0000-0000-000000000000'], ['with a space after it', `${key} `], ['of a letter not hex', `${key.slice(0, -1)}g`],
    ];
    const three = [...texts, 'TEST page three: about the engine.'];
    const planned = three.map((content, i) => ({ content, number: i + 1, ...ids(i + 1) }));
    const admittedOne = { number: 1, ...ids(1), jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 };
    const stopAtTwo = (over: Readonly<Record<string, unknown>> = {}) => resumed({ ...ids(2), page: 2, ingested: [admittedOne], ...over });
    const refused = (detail: string) => ({
        sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0, outcome: { code: 'malformed_idempotency_key', action: 'fix_request', status: null, exhausted: false, document: null, detail },
    });
    // Each resumption holds together but for its key: the stop's ids are its pages' own. Each key named by where it stands, never its value.
    const keyOf = (where: string) => `${where}: its key is a lowercase UUIDv4, bare`;
    const cases: Array<readonly [string, readonly unknown[], Readonly<Record<string, unknown>> | null, string]> = [
        ...forms.map(([what, given]) => [`a page given a key ${what}`, [texts[0], { content: texts[1], idempotencyKey: given }], null, keyOf('the page at place 1, from 0')] as const),
        ['a resumption whose stop names the stopped page\'s key in the quotes a header may wrap it in', three, stopAtTwo({ idempotencyKey: `"${key}"` }), keyOf('the stop')],
        ['a resumption whose stop names an admitted page\'s key in upper case', three, stopAtTwo({ ingested: [{ ...admittedOne, idempotencyKey: ids(1).idempotencyKey.toUpperCase() }] }),
            keyOf('the stop\'s page admitted at place 0, from 0')],
        ['a resumption, a page before its stop given its key in the quotes a header may wrap it in', [{ ...planned[0]!, idempotencyKey: `"${ids(1).idempotencyKey}"` }, planned[1], planned[2]], stopAtTwo(),
            keyOf('the page at place 0, from 0')],
        ['a resumption, a page after its stop given a key in the quotes a header may wrap it in', [planned[0], planned[1], { ...planned[2]!, idempotencyKey: `"${ids(3).idempotencyKey}"` }], stopAtTwo(),
            keyOf('the page at place 2, from 0')],
    ];
    return [
        ...cases.map(([what, pages, stop, detail]): DocumentCase => ({
            name: `${what}: refused by its name before any request`, credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, pages, sourceDoc: SOURCE_DOC, ...(stop === null ? {} : { resume: stop }) } as unknown as Readonly<Record<string, Json>>,
            answers: [], expected: refused(detail),
        })),
        {
            name: 'the control: pages given keys of their form, bare, each sent with its own',
            credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, pages: planned.slice(0, 2), sourceDoc: SOURCE_DOC } as unknown as Readonly<Record<string, Json>>,
            answers: [answerOf(202, jobAccepted(1)), answerOf(202, jobAccepted(2))],
            expected: {
                sent: [1, 2], certificateReads: 1, waits: [], clockOffsetMs: 0, pagesSent: [{ page: 1, ...ids(1) }, { page: 2, ...ids(2) }],
                outcome: { pages: [1, 2].map((n) => ({ number: n, jobId: `job_${String(n).repeat(32)}` })) },
            },
        },
    ];
}

/**
 * A value the caller wrote, a name in each of four scripts, where a document, its pages or the stop given back hold one -- the document's
 * id, a page's number, the stop's document, its page, a number among the pages it admitted --: refused before any page is sent, by where
 * it stands and never by the value, the same detail in both languages, no printable form of the refusal holding the name.
 */
function unsaidCases(apiKey: CredentialVector, texts: readonly string[], resumed: (stop: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>): DocumentCase[] {
    const ids = (n: number) => ({ memoryId: `0123456789abcdef0123456789ab050${n}`, idempotencyKey: `00000000-0000-4000-8000-0000000005c${n}` });
    const admittedOne = { number: 1, ...ids(1), jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 };
    const stopAtTwo = (over: Readonly<Record<string, unknown>> = {}) => resumed({ ...ids(2), page: 2, ingested: [admittedOne], ...over });
    const three = [...texts, 'TEST page three: about the engine.'];
    // A stop read from a JSON text, a member named by an array index after those it takes: placed as JSON.parse lists it, first.
    const textOf = (stop: Readonly<Record<string, unknown>>) => JSON.stringify({ projectId: PROJECT, spaceId: SPACE_ID, pages: three, sourceDoc: SOURCE_DOC })
        .replace(/}$/, `,"resume":${JSON.stringify(stop).replace(/}$/, ',"7":1}')}}`);
    const admittedText = JSON.stringify({ projectId: PROJECT, spaceId: SPACE_ID, pages: three, sourceDoc: SOURCE_DOC, resume: stopAtTwo() })
        .replace(/"repeated":false,"attempts":1}/, '"repeated":false,"attempts":1,"7":1}');
    const ordered: DocumentCase[] = [
        { name: 'a stop read from a JSON text holding a member named by an array index after the members it takes: refused by its place as JSON.parse lists it', credential: apiKey,
            answers: [], input: JSON.parse(textOf(stopAtTwo())) as Readonly<Record<string, Json>>, text: textOf(stopAtTwo()),
            expected: { sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0, outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null,
                detail: 'ingestDocument\'s stop: its member at place 0, from 0, is none a stop takes', cause: 'document_off_form' } } },
        { name: 'a stop read from a JSON text, a page it admitted holding a member named by an array index after the members it takes: refused by its place as JSON.parse lists it',
            credential: apiKey, answers: [], input: JSON.parse(admittedText) as Readonly<Record<string, Json>>, text: admittedText,
            expected: { sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0, outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null,
                detail: 'ingestDocument\'s stop, its page admitted at place 0, from 0: its member at place 0, from 0, is none such a page takes', cause: 'document_off_form' } } },
    ];
    const refused = (code: string, certificateReads: number, detail: string, canary: string, cause?: string) => ({
        sent: [], certificateReads, waits: [], clockOffsetMs: 0, outcome: { code, action: 'fix_request', status: null, exhausted: false, document: null, detail, canary, ...(cause === undefined ? {} : { cause }) },
    });
    const of = (input: Readonly<Record<string, unknown>>) => ({ projectId: PROJECT, spaceId: SPACE_ID, ...input }) as unknown as Readonly<Record<string, Json>>;
    // A member the document does not take, named in each script, and one named by an array index read from a JSON text: refused by its place
    // as JSON.parse lists the document's members, the Python SDK's keywords among them, never as written nor by a language's own error.
    const memberText = `{"projectId":${JSON.stringify(PROJECT)},"spaceId":${JSON.stringify(SPACE_ID)},"pages":${JSON.stringify(three)},"sourceDoc":${JSON.stringify(SOURCE_DOC)},"7":"TEST"}`;
    const members: DocumentCase[] = [
        ...FOUR_SCRIPTS.map(([script, name]): DocumentCase => ({
            name: `a member the document does not take, named in ${script}: refused by its place, never the name`, credential: apiKey, answers: [],
            input: { projectId: PROJECT, spaceId: SPACE_ID, pages: three, sourceDoc: SOURCE_DOC, [name]: `${name}-TEST-value` },
            expected: refused('invalid_request', 0, 'ingestDocument\'s member at place 4, from 0, is none it takes', name, 'document_off_form'),
        })),
        { name: 'a member the document does not take, named by an array index after the others, read from a JSON text: refused by its place as JSON.parse lists it',
            credential: apiKey, answers: [], input: JSON.parse(memberText) as Readonly<Record<string, Json>>, text: memberText,
            expected: { sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0, outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null,
                detail: 'ingestDocument\'s member at place 0, from 0, is none it takes', cause: 'document_off_form' } } },
    ];
    // A page of no text nor a page's members: refused with the document's members, before anything is read or sent.
    const forms: DocumentCase[] = ([['a number', 7], ['null', null], ['a truth value', true]] as const).map(([what, page]): DocumentCase => ({
        name: `a page that is ${what}, no text nor a page: refused before any request, the certificates' read among them`, credential: apiKey, answers: [],
        input: of({ pages: [texts[0], page], sourceDoc: SOURCE_DOC }),
        expected: { sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0, outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null, cause: 'document_off_form' } },
    }));
    return [...ordered, ...members, ...forms, ...FOUR_SCRIPTS.flatMap(([script, name]): DocumentCase[] => [
        { name: `a resumption whose sourceDoc given is a name in ${script}: refused by the stop's document, never the name`, credential: apiKey, answers: [],
            input: of({ pages: three, sourceDoc: name, resume: stopAtTwo() }),
            expected: refused('invalid_request', 0, 'the stop given is of another document than the sourceDoc given', name, 'stop_of_another_document') },
        { name: `a resumption whose stop names a name in ${script} for its document: refused by the sourceDoc given, never the name`, credential: apiKey, answers: [],
            input: of({ pages: three, sourceDoc: SOURCE_DOC, resume: stopAtTwo({ sourceDoc: name }) }),
            expected: refused('invalid_request', 0, 'the stop given is of another document than the sourceDoc given', name, 'stop_of_another_document') },
        { name: `a page numbered by a name in ${script}: refused by the page before it, never the name`, credential: apiKey, answers: [],
            input: of({ pages: [texts[0], { content: texts[1], number: name }], sourceDoc: SOURCE_DOC }),
            expected: refused('invalid_request', 1, 'the page after page 1 is numbered off its form: a page\'s number is whole, past the one before, at most 2147483647', name, 'document_unsendable') },
        { name: `a stop whose page is a name in ${script}: refused as no whole number, never the name`, credential: apiKey, answers: [],
            input: of({ pages: three, sourceDoc: SOURCE_DOC, resume: stopAtTwo({ page: name }) }),
            expected: refused('invalid_request', 0, 'the stop\'s page is no whole number', name, 'stop_off') },
        // The stop's page a name that numbers a page given, beside a page of a whole number: held whole before any number is compared with it.
        { name: `a stop whose page is a name in ${script} that numbers a page given, beside one of a whole number: refused as no whole number, never the name`, credential: apiKey,
            answers: [], input: of({ pages: [texts[0], { content: texts[1], number: name, ...ids(2) }], sourceDoc: SOURCE_DOC, resume: stopAtTwo({ page: name }) }),
            expected: refused('invalid_request', 0, 'the stop\'s page is no whole number', name, 'stop_off') },
        { name: `a stop whose page admitted is numbered by a name in ${script}: refused as no whole number, never the name`, credential: apiKey, answers: [],
            input: of({ pages: three, sourceDoc: SOURCE_DOC, resume: stopAtTwo({ ingested: [{ ...admittedOne, number: name }] }) }),
            expected: refused('invalid_request', 0, 'the stop\'s page admitted at place 0, from 0: its number is no whole number', name, 'stop_off') },
        { name: `a page after the stop numbered by a name in ${script}, its memory id off its form: refused by its place as no whole number, never the name`, credential: apiKey,
            answers: [], input: of({ pages: [texts[0], texts[1], { content: three[2], number: name, memoryId: `TEST-${name}` }], sourceDoc: SOURCE_DOC, resume: stopAtTwo() }),
            expected: refused('invalid_request', 0, 'the page at place 2, from 0: its number is no whole number', name, 'stop_off') },
        { name: `a stop whose page is a name in ${script} and whose key is malformed: refused by the stop, never the name`, credential: apiKey, answers: [],
            input: of({ pages: three, sourceDoc: SOURCE_DOC, resume: stopAtTwo({ page: name, idempotencyKey: `TEST-${name}` }) }),
            expected: refused('malformed_idempotency_key', 0, 'the stop: its key is a lowercase UUIDv4, bare', name) },
    ])];
}

/**
 * A stop given back that does not hold together with the pages: refused before any request, fix_request, in both languages; and the
 * control, the pages given with the ids their stop names, resumed.
 */
function resumptionCases(apiKey: CredentialVector, texts: readonly string[], resumed: (stop: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>): DocumentCase[] {
    const VERSION_ID = '0123456789abcdef0123456789abcdef';
    const OTHER_VERSION_ID = 'fedcba9876543210fedcba9876543210';
    const three = [...texts, 'TEST page three: about the engine.'];
    const ids = [1, 2, 3].map((n) => ({ memoryId: `0123456789abcdef0123456789ab000${n}`, idempotencyKey: `00000000-0000-4000-8000-00000000000${n}` }));
    const planned = three.map((content, i) => ({ content, number: i + 1, ...ids[i]! }));
    const admittedOne = { number: 1, ...ids[0]!, jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 };
    const stopAt = (page: number, ingested: readonly unknown[], over: Readonly<Record<string, unknown>> = {}) => ({ ...ids[page - 1]!, page, ingested, ...over });
    const refused = (detail: string | null) => ({
        sent: [], certificateReads: 0, waits: [], clockOffsetMs: 0,
        outcome: { code: 'invalid_request', action: 'fix_request', status: null, exhausted: false, document: null, cause: 'stop_off', ...(detail === null ? {} : { detail }) },
    });
    // Each case's input names the document's sourceDoc beside its stop, but the one whose stop names no document id: the check of a
    // resumption of another document would refuse that one first. Each refusal names a page by where it stands, the detail the same in
    // both languages but for a stop's version and the version it closes, which each words its own way.
    const admittedAt = (place: number) => `the stop's page admitted at place ${place}, from 0`;
    const notBefore = 'the pages the stop names admitted are not the pages given before its page';
    const cases: Array<readonly [string, readonly unknown[], Readonly<Record<string, unknown>>, string | null]> = [
        ['the stop at page two, page one not among the pages it names admitted', three, stopAt(2, []), notBefore],
        ['the stop moved to page three, page two admitted by no run', three, stopAt(3, [admittedOne]), notBefore],
        ['page one named admitted twice', three, stopAt(3, [admittedOne, admittedOne]), notBefore],
        ['an admitted page under another memory id than the one its page is given', planned, stopAt(2, [{ ...admittedOne, memoryId: '7fedcba9876543210fedcba987654321' }]),
            'the page at place 0, from 0, was given a memory id or a key the stop does not name for it'],
        ['the stopped page under another key than the one its page is given', planned, stopAt(2, [admittedOne], { idempotencyKey: '00000000-0000-4000-8000-0000000000ff' }),
            'the page at place 1, from 0, was given a memory id or a key the stop does not name for it'],
        ['the stopped page under an admitted page\'s memory id', three, stopAt(2, [admittedOne], { memoryId: ids[0]!.memoryId }), `one memory id held by two pages: ${admittedAt(0)}, and the stop`],
        ['a page after the stop given an admitted page\'s key', [planned[0], planned[1], { ...planned[2]!, idempotencyKey: ids[0]!.idempotencyKey }], stopAt(2, [admittedOne]),
            `one key held by two pages: ${admittedAt(0)}, and the page at place 2, from 0`],
        ['an admitted page naming no job', three, stopAt(2, [{ ...admittedOne, jobId: 'job_not-a-job' }]), `${admittedAt(0)}: its job is no job's id`],
        ['an admitted page\'s memory id of the core\'s reserved form', three, stopAt(2, [{ ...admittedOne, memoryId: `8${ids[0]!.memoryId.slice(1)}` }]),
            `${admittedAt(0)}: its memory id is not of its form`],
        ['the stop naming no document\'s id', three, stopAt(2, [admittedOne], { sourceDoc: 'pdf_not-a-document' }), 'the stop names no document id'],
        // The stop's version and the version it closes: a member a store dropped, a version that leaves out a page given -- the core
        // would retire it --, one of another grammar, a version that closes one, a closes of none.
        ['the stop naming no version, as a store that drops a null member leaves it', three, stopAt(2, [admittedOne], { version: undefined }), null],
        ['the stop naming no version it closes', three, stopAt(2, [admittedOne], { closes: undefined }), null],
        ['the stop\'s version listing the pages left alone, 2-3: page one outside it', three, stopAt(2, [admittedOne], { version: { id: VERSION_ID, pages: '2-3' } }),
            'the page at place 0, from 0, is not among the pages of the stop\'s version: the core would retire it'],
        ['the stop\'s version no version: its id of another grammar', three, stopAt(2, [admittedOne], { version: { id: 'TEST-not-a-version', pages: '1-3' } }),
            'the stop\'s version is no version: its id 32 lowercase hex, its pages a list of runs'],
        ['the stop a version that closes another', three, stopAt(2, [admittedOne], { version: { id: VERSION_ID, pages: '1-3' }, closes: OTHER_VERSION_ID }), null],
        ['the stop closing no version of its grammar', three, stopAt(2, [admittedOne], { closes: 'TEST-not-a-version' }), 'the stop closes no version of its grammar: 32 lowercase hex'],
        // Two pages admitted under one job: a page's write is its own job.
        ['two admitted pages under one job', three, stopAt(3, [admittedOne, { ...admittedOne, number: 2, ...ids[1]! }]), 'the stop\'s pages admitted at places 0 and 1, from 0, hold one job'],
        // A number of no whole number's form, which a language could read as one: a truth value, Python's 1; past 2^53 - 1, JSON's numbers apart.
        ['the stop\'s page a truth value', three, stopAt(2, [admittedOne], { page: true }), 'the stop\'s page is no whole number'],
        ['the stop\'s page past 2^53 - 1', three, stopAt(2, [admittedOne], { page: 2 ** 53 }), 'the stop\'s page is no whole number'],
    ];
    return [
        ...cases.map(([what, pages, stop, detail]): DocumentCase => ({
            name: `a resumption that does not hold together, refused before any request: ${what}`, credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, pages, ...(stop.sourceDoc === undefined ? { sourceDoc: SOURCE_DOC } : {}), resume: resumed(stop) } as unknown as Readonly<Record<string, Json>>,
            answers: [], expected: refused(detail),
        })),
        {
            name: 'the control: a document sent whole, its stop\'s version listing every page, resumed from page two as that version',
            credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, pages: planned, sourceDoc: SOURCE_DOC, resume: resumed(stopAt(2, [admittedOne], { version: { id: VERSION_ID, pages: '1-3' } })) } as unknown as Readonly<Record<string, Json>>,
            answers: [answerOf(202, jobAccepted(2)), answerOf(202, jobAccepted(3))],
            expected: {
                sent: [2, 3], certificateReads: 1, waits: [], clockOffsetMs: 0, pagesSent: [{ page: 2, ...ids[1]! }, { page: 3, ...ids[2]! }],
                outcome: { pages: [1, 2, 3].map((n) => ({ number: n, jobId: `job_${String(n).repeat(32)}` })) },
            },
        },
        {
            name: 'the control: the pages given as their members with the ids their stop names and no number, numbered in their order, resumed from page two',
            credential: apiKey,
            input: { projectId: PROJECT, spaceId: SPACE_ID, pages: planned.map(({ number: _, ...page }) => page), sourceDoc: SOURCE_DOC, resume: resumed(stopAt(2, [admittedOne])) } as unknown as Readonly<Record<string, Json>>,
            answers: [answerOf(202, jobAccepted(2)), answerOf(202, jobAccepted(3))],
            expected: {
                sent: [2, 3], certificateReads: 1, waits: [], clockOffsetMs: 0, pagesSent: [{ page: 2, ...ids[1]! }, { page: 3, ...ids[2]! }],
                outcome: { pages: [1, 2, 3].map((n) => ({ number: n, jobId: `job_${String(n).repeat(32)}` })) },
            },
        },
        {
            name: 'the control: the pages given with the ids their stop names, resumed from page two, page one not sent again',
            credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, pages: planned, sourceDoc: SOURCE_DOC, resume: resumed(stopAt(2, [admittedOne])) } as unknown as Readonly<Record<string, Json>>,
            answers: [answerOf(202, jobAccepted(2)), answerOf(202, jobAccepted(3))],
            expected: {
                sent: [2, 3], certificateReads: 1, waits: [], clockOffsetMs: 0, pagesSent: [{ page: 2, ...ids[1]! }, { page: 3, ...ids[2]! }],
                outcome: { pages: [1, 2, 3].map((n) => ({ number: n, jobId: `job_${String(n).repeat(32)}` })) },
            },
        },
    ];
}

/**
 * A refusal as both SDKs read it, cases of the retries' group: a problem held to what its declared schema asks and to the answer's status
 * before any member of it is read, one that does not hold them response_invalid, sent once, none of its members printed; a code no table
 * names read off the answer, an action no table names read as none; an answer that is no problem read by its status alone; a valid problem
 * quoting the bearer, in no printable form. And what a later release's answer or refusal holds more, taken: an answer handed back as it came.
 */
function problemCases(): RetryCase[] {
    const job = { operationId: 'getJob', credential: { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' } as CredentialVector, input: { projectId: PROJECT, jobId: JOB_ID } };
    const raw = (status: number, body: Json): Scripted => ({ status, headers: { 'content-type': 'application/problem+json' }, body });
    const problemBody = (status: number, code: string, action: string, retryable: boolean, extra: Readonly<Record<string, Json>> = {}): Json => ({
        type: `/problems/${code}`, title: code, status, code, action, retryable, ...extra,
    });
    const invalid = { code: 'response_invalid', action: 'none', status: null, exhausted: false } as const;
    const once = { requests: 1, waits: [], clockOffsetMs: 0 } as const;
    const grown = (what: string, body: Json): RetryCase => ({
        name: `a later release's 200 with ${what}: taken, and handed back as it came`, ...job, options: { random: 0 }, answers: [answerOf(200, body)],
        expected: { ...once, outcome: { ok: true }, answer: body },
    });
    return [
        {
            name: 'a problem of five errors of its declared schema, beside them an action no table names: response_invalid, sent once, none of its members printed', ...job,
            options: { random: 0 }, answers: [raw(400, { code: 'UPPER INVALID', action: 'unlisted_action', retryable: 'yes', status: '400', title: 17 })],
            expected: { ...once, outcome: invalid, canary: 'unlisted_action', detail: 'status 400: a problem off its declared schema, 5 errors' },
        },
        {
            name: 'a problem off its declared grammar whose retryable would send it again: response_invalid, never retried', ...job,
            options: { random: 0 }, answers: [raw(400, problemBody(400, 'Not A Code', 'reauthenticate', true))],
            expected: { ...once, outcome: invalid, canary: 'Not A Code' },
        },
        {
            name: 'a problem of its declared schema whose status is not the answer\'s: response_invalid', ...job,
            options: { random: 0 }, answers: [raw(503, problemBody(401, 'unauthorized', 'reauthenticate', false))],
            expected: { ...once, outcome: invalid },
        },
        // The client's own refusal of an answer carries the request's id its answer named, which its step has its caller report it with.
        {
            name: 'a problem off its declared schema, its answer naming its request: response_invalid, the request\'s id carried', ...job,
            options: { random: 0 }, answers: [{ ...raw(400, { code: 'UPPER INVALID' }), headers: { 'content-type': 'application/problem+json', 'gb-request-id': requestIdOf(1) } }],
            expected: { ...once, outcome: invalid, requestId: requestIdOf(1) },
        },
        {
            name: 'a 200 off its declared schema, its answer naming its request: response_invalid, the request\'s id carried', ...job,
            options: { random: 0 }, answers: [answerOf(200, { jobId: 'job_not-a-job', state: 'queued' }, { 'gb-request-id': requestIdOf(2) })],
            expected: { ...once, outcome: invalid, requestId: requestIdOf(2), detail: 'getJob 200: an answer off its declared schema, 1 error' },
        },
        // An answer off its declared schema said by its errors' count, never a text a peer wrote; a GB-Request-Id of another form than a
        // request's id, carried by no refusal, never printed.
        {
            name: 'a 200 of two texts of another form, its GB-Request-Id a request\'s id with a text after it: response_invalid, two errors counted, no request\'s id carried', ...job,
            options: { random: 0 }, answers: [answerOf(200, { jobId: 'velmorande', state: 'queued', documentId: FOUR_SCRIPTS[1][1] }, { 'gb-request-id': `${requestIdOf(6)} velmorande` })],
            expected: { ...once, outcome: invalid, canary: 'velmorande', detail: 'getJob 200: an answer off its declared schema, 2 errors', requestId: null },
        },
        // What a later release's answer holds more, handed back as it came: its write is done, and a program that does not read it goes on.
        ...FOUR_SCRIPTS.map(([script, name]): RetryCase => grown(`a member more, named in ${script}`, { jobId: JOB_ID, state: 'queued', [name]: 'TEST' })),
        grown('a value no table names in a closed list', { jobId: JOB_ID, state: 'paused' }),
        grown('a form of its outcome no table names', { jobId: JOB_ID, state: 'refused', outcome: { later: { reason: 'TEST' } } }),
        grown('a number past its declared bound', { jobId: JOB_ID, state: 'running', attempts: 9 }),
        grown('another constant', { jobId: JOB_ID, state: 'queued', kind: 'import' }),
        // And what a later release's refusal does: a member of it, or an issue's, an action no table names read as none, its code the core's. Of
        // the problem its declared members are kept, each as it came.
        {
            name: 'a refusal of an action no table names, a member more in it and in its issue: read as its code, the action none, its declared members kept', ...job,
            options: { random: 0 },
            answers: [raw(400, problemBody(400, 'invalid_request', 'ask_later', false, { later: 'TEST', issues: [{ path: '/name', code: 'too_big', later: 'TEST' }] }))],
            expected: {
                ...once, outcome: { code: 'invalid_request', action: 'none', status: 400, exhausted: false },
                problem: problemBody(400, 'invalid_request', 'ask_later', false, { issues: [{ path: '/name', code: 'too_big', later: 'TEST' }] }),
            },
        },
        {
            name: 'a retryable refusal of an action no table names: sent again, then the answer', ...job,
            options: { random: 0 }, answers: [raw(503, problemBody(503, 'test_unlisted_code', 'ask_later', true)), answerOf(200, { jobId: JOB_ID, state: 'queued' })],
            expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { ok: true } },
        },
        {
            name: 'a 404 whose GB-Request-Id is of another form than a request\'s id: its problem read, no request\'s id carried', ...job, options: { random: 0 },
            answers: [{ ...problemAnswer(404, 'job_not_found', 'none', false), headers: { 'content-type': 'application/problem+json', 'gb-request-id': 'velmorande TEST request 42' } }],
            expected: { ...once, outcome: { code: 'job_not_found', action: 'none', status: 404, exhausted: false }, requestId: null, canary: 'velmorande' },
        },
        {
            name: 'a 404 whose GB-Request-Id is a request\'s id: carried', ...job, options: { random: 0 },
            answers: [{ ...problemAnswer(404, 'job_not_found', 'none', false), headers: { 'content-type': 'application/problem+json', 'gb-request-id': requestIdOf(5) } }],
            expected: { ...once, outcome: { code: 'job_not_found', action: 'none', status: 404, exhausted: false }, requestId: requestIdOf(5) },
        },
        {
            name: 'a code no table names, of the declared grammar and a declared action: read off the answer, as a newer core\'s', ...job,
            options: { random: 0 }, answers: [raw(403, problemBody(403, 'test_unlisted_code', 'ask_admin', false))],
            expected: { ...once, outcome: { code: 'test_unlisted_code', action: 'ask_admin', status: 403, exhausted: false } },
        },
        {
            name: 'an empty 503, no problem at all: unavailable by its status alone, retried, then the answer', ...job,
            options: { random: 0 }, answers: [answerOf(503, null), answerOf(200, { jobId: JOB_ID, state: 'queued' })],
            expected: { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, outcome: { ok: true } },
        },
        // A front's page in the place of the core's problem, as a proxy answers while the core restarts: the client's own word, never the core's.
        ...([['a read', job], ['a write', { operationId: 'ingestMemory', credential: job.credential, input: { projectId: PROJECT, spaceId: SPACE_ID, content: 'TEST: met Ada.' } }]] as const)
            .map(([what, call]): RetryCase => ({
                name: `${what} answered by a front's page, a 502 of no problem: unavailable, its step the client's own`, ...call, options: { random: 0, retries: 0 },
                answers: [{ status: 502, headers: { 'content-type': 'text/html' }, body: null, text: '<html><body>TEST: Bad Gateway</body></html>' }],
                expected: { ...once, outcome: { code: 'unavailable', action: 'retry', status: 502, exhausted: false }, canary: 'Bad Gateway', detail: 'status 502',
                    ...(what === 'a write' ? { nextStep: keyed(CLIENT_STEPS.front_unavailable), write: SENT_UNDER.ingestMemory } : { cause: 'front_unavailable' }) },
            })),
        {
            name: 'a valid problem quoting the bearer the client called with: read as its code and action, the bearer in no printable form of the refusal', ...job,
            options: { random: 0 },
            answers: [raw(401, problemBody(401, 'credential_invalid', 'reauthenticate', false, { detail: `TEST: the credential ${API_KEY_BEARER} is not valid here`, title: `TEST ${API_KEY_BEARER}` }))],
            expected: { ...once, outcome: { code: 'credential_invalid', action: 'reauthenticate', status: 401, exhausted: false }, canary: API_KEY_BEARER },
        },
    ];
}

/**
 * What a call says that ends refused after a try that may have written, cases of the retries' group: one with no answer the client could
 * take, or one the core answered with no word that nothing was written, its deadline's or its database's. A write's: that it may have been
 * made, and how it is sent again, once, whatever refused the last try -- the core, the certificates' read between two tries, or the client
 * itself --, after that refusal's own step, or in the place of one that has the write asked again or made as another. Beside them those that
 * say their own step alone: a read's, and a write's each of whose tries the core refused before it wrote; and one that was never sent, which
 * says that it was not made.
 *
 * @lesson -- red with the last refusal's own step alone (call, packages/sdk/src/client.ts and packages/anchor/python/genesysbrain/client.py):
 * "nothing was written", or to ask again, true of the try it answers, of a write the first try had made; and with a write said to have been
 * perhaps made that was not (ofItsWrite, leftOpen): refused before it was written, or its certificates' read refused, and none of it sent.
 */
function openCases(): RetryCase[] {
    const apiKey: CredentialVector = { kind: 'apiKey', bearer: API_KEY_BEARER, key: 'client' };
    const admin: CredentialVector = { kind: 'session', bearer: SESSION_BEARER, key: 'client', use: 'admin' };
    const ingest = { operationId: 'ingestMemory', credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, content: 'TEST: met Ada.' } };
    const turn = { operationId: 'sendMessage', credential: apiKey, input: { projectId: PROJECT, spaceId: SPACE_ID, conversationId: CONVERSATION_ID, text: 'TEST: what did Ada sign?', want: 'answer' } };
    const project = { operationId: 'createProject', credential: admin, input: { name: 'TEST-project' } };
    const revocation = { operationId: 'revokeKey', credential: admin, input: { projectId: PROJECT, keyId: KEY_ID } };
    const search = { operationId: 'search', credential: apiKey, input: { projectId: PROJECT, spaces: [SPACE_ID], question: 'TEST' } };
    const canary = 'gbk_TESTCANARYinamessage';
    const lost: Scripted = { throws: `TEST transport failure ${canary}0123456789` };
    const page: Scripted = { status: 502, headers: { 'content-type': 'text/html' }, body: null, text: '<html><body>TEST: Bad Gateway</body></html>' };
    const limited = problemAnswer(429, 'rate_limited', 'retry', true, { 'retry-after': '61' });
    const rotated = problemAnswer(400, 'ingress_key_rotated', 'refresh_certificates', false);
    // Of a write with a key, that it is made again with what the refusal holds; of one with none, that it is looked for first.
    const [perhaps, unkeyed] = [CLIENT_STEPS.written_under, CLIENT_STEPS.perhaps_written];
    const after = (step: string, said = perhaps): string => `${step} ${said}`;
    const stepOf = (code: string): string => (PROBLEMS[code] ?? CLIENT_PROBLEMS[code as keyof typeof CLIENT_PROBLEMS]).nextStep;
    const ended = (code: string, action: string, status: number | null, exhausted: boolean): RetryOutcome => ({ code, action, status, exhausted });
    const twice = { requests: 2, waits: [backoffWait(1, 0)], clockOffsetMs: 0, canary } as const;
    const once = { requests: 1, waits: [], clockOffsetMs: 0 } as const;
    /** A client's own step that says of a write that it may have been made, as it is said of one that was not sent. */
    const unmade = (code: keyof typeof CLIENT_PROBLEMS): string => `${stepOf(code).slice(0, stepOf(code).indexOf(CLIENT_STEPS.perhaps_written))}${CLIENT_STEPS.not_written}`;
    const answered = { requests: 2, waits: [1_000], clockOffsetMs: 0 } as const;
    const refusedForNow = (code: string): Scripted => problemAnswer(PROBLEMS[code]?.status ?? 503, code, 'retry', true, { 'retry-after': '1' });
    const kept = { sameIdempotencyKey: true } as const;
    return [
        {
            name: 'an ingest whose first try had no answer, then masker_unavailable: the write may have been made, never that nothing was written', ...ingest,
            options: { random: 0, retries: 1 }, answers: [lost, problemAnswer(503, 'masker_unavailable', 'retry', true)],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('masker_unavailable', 'retry', 503, true), nextStep: perhaps, write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'an ingest whose first try a front answered, a page, then a Retry-After past a minute: the write may have been made', ...ingest,
            options: { random: 0 }, answers: [page, limited],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('rate_limited', 'retry', 429, true), nextStep: perhaps, write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'an ingest whose first try had no answer, then a key that named another request: never to be sent under a new one', ...ingest,
            options: { random: 0 }, answers: [lost, problemAnswer(422, 'idempotency_key_reused', 'use_new_idempotency_key', false)],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('idempotency_key_reused', 'use_new_idempotency_key', 422, false), nextStep: perhaps, write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'an ingest whose first try had no answer, then a memory id taken: never to be written under another', ...ingest,
            options: { random: 0 }, answers: [lost, problemAnswer(409, 'memory_id_taken', 'use_new_memory_id', false)],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('memory_id_taken', 'use_new_memory_id', 409, false), nextStep: perhaps, write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'a turn whose first try had no answer, then no model to answer it: never to ask for the rows alone, another turn', ...turn,
            options: { random: 0 }, answers: [lost, problemAnswer(503, 'answer_unavailable', 'ask_rows', false)],
            expected: { ...twice, ...kept, certificateReads: 1, outcome: ended('answer_unavailable', 'ask_rows', 503, false), nextStep: perhaps, write: SENT_UNDER.sendMessage },
        },
        {
            name: 'a project whose creation\'s first try had no answer, then a credential ended: its step, then that the write may have been made', ...project,
            options: { random: 0 }, answers: [lost, problemAnswer(401, 'unauthorized', 'reauthenticate', false)],
            expected: { ...twice, ...kept, outcome: ended('unauthorized', 'reauthenticate', 401, false), nextStep: after(stepOf('unauthorized')), write: SENT_UNDER.createProject },
        },
        {
            name: 'a project whose creation\'s first try a front answered, a page, then the core\'s own failure: its step, then that the write may have been made', ...project,
            options: { random: 0 }, answers: [page, problemAnswer(500, 'internal', 'none', false)],
            expected: { ...twice, ...kept, outcome: ended('internal', 'none', 500, false), nextStep: after(stepOf('internal')), write: SENT_UNDER.createProject },
        },
        {
            name: 'a write declared repeatable, with no key, whose first try had no answer, then what it names is not there: its step, then that the write may have been made', ...revocation,
            options: { random: 0 }, answers: [lost, problemAnswer(404, 'key_not_found', 'none', false)],
            expected: { ...twice, outcome: ended('key_not_found', 'none', 404, false), nextStep: after(stepOf('key_not_found'), unkeyed) },
        },
        {
            name: 'an ingest whose first try had no answer, then a stale epoch, its retries spent: its step, then that the write may have been made', ...ingest,
            options: { random: 0, retries: 1 }, answers: [lost, problemAnswer(409, 'stale_epoch', 'reseal', false)],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('stale_epoch', 'reseal', 409, true), nextStep: after(stepOf('stale_epoch')), write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'an ingest whose first try had no answer, then the masker\'s key rotated twice: the certificates read again once, its step, then that the write may have been made', ...ingest,
            options: { random: 0 }, answers: [lost, rotated, rotated],
            expected: { ...twice, ...kept, requests: 3, sameMemoryId: true, certificateReads: 2, outcome: ended('ingress_key_rotated', 'refresh_certificates', 400, true), nextStep: after(stepOf('ingress_key_rotated')), write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'an ingest whose first try had no answer, then the masker\'s key rotated and the certificates\' read refused: the write may have been made, the read\'s own refusal kept', ...ingest,
            options: { random: 0 }, answers: [lost, rotated], certificates: [null, limited],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 2, outcome: ended('rate_limited', 'retry', 429, false), nextStep: perhaps, write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'an ingest whose first try had no answer, then the masker\'s key rotated and no certificate served: the client\'s own refusal, its step, then that the write may have been made', ...ingest,
            options: { random: 0 }, answers: [lost, rotated], certificates: [null, answerOf(200, { certificates: [], rootRevocations: [] })],
            expected: { ...twice, ...kept, sameMemoryId: true, certificateReads: 2, outcome: ended('anchor_malformed', 'none', null, false), nextStep: after(stepOf('anchor_malformed')), write: SENT_UNDER.ingestMemory },
        },
        {
            name: 'a write whose first try had no answer, then a code no table names, its step the core\'s: that step, then that the write may have been made', ...project,
            options: { random: 0 }, answers: [lost, problemAnswer(403, 'test_unlisted_code', 'ask_admin', false, {}, { nextStep: 'TEST: the step the core carries.' })],
            expected: { ...twice, ...kept, outcome: ended('test_unlisted_code', 'ask_admin', 403, false), nextStep: after('TEST: the step the core carries.'), write: SENT_UNDER.createProject },
        },
        {
            name: 'a write whose first try had no answer, then a code no table names, with no step: that the write may have been made', ...project,
            options: { random: 0 }, answers: [lost, problemAnswer(403, 'test_unlisted_code', 'ask_admin', false)],
            expected: { ...twice, ...kept, outcome: ended('test_unlisted_code', 'ask_admin', 403, false), nextStep: perhaps, write: SENT_UNDER.createProject },
        },
        // The step that says it already, of a last try with no answer the client could take either: said once.
        {
            name: 'a write none of whose tries had an answer: transport_failed, its own step', ...project,
            options: { random: 0, retries: 1 }, answers: [lost, lost],
            expected: { ...twice, ...kept, outcome: ended('transport_failed', 'retry', null, true), nextStep: keyed(stepOf('transport_failed')), write: SENT_UNDER.createProject },
        },
        {
            name: 'a dry run none of whose tries had an answer: that nothing was made, and no key to make it again under', operationId: 'createApp', credential: admin,
            input: { projectId: PROJECT, name: 'TEST-app', kind: 'agent', dryRun: true }, options: { random: 0, retries: 1 }, answers: [lost, lost],
            expected: { ...twice, ...kept, outcome: ended('transport_failed', 'retry', null, true), nextStep: unmade('transport_failed') },
        },
        {
            name: 'a write whose first try had no answer, then a front\'s page: unavailable, the client\'s own step', ...project,
            options: { random: 0, retries: 1 }, answers: [lost, page],
            expected: { ...twice, ...kept, outcome: ended('unavailable', 'retry', 502, true), nextStep: keyed(CLIENT_STEPS.front_unavailable), write: SENT_UNDER.createProject },
        },
        {
            name: 'a write whose first try had no answer, then a 201 off its declared schema: response_invalid, its own step', ...project,
            options: { random: 0 }, answers: [lost, answerOf(201, { projectId: 17 })],
            expected: { ...twice, ...kept, outcome: ended('response_invalid', 'none', null, false), nextStep: keyed(stepOf('response_invalid')), write: SENT_UNDER.createProject },
        },
        // An answer the client takes for none of the core's, a front's page or a gateway's own JSON: what was behind it may have written.
        ...([302, 403, 404, 408, 429] as const).map((status): RetryCase => ({
            name: `a write a front answered ${status}, a page: that it may have been made, and under what`, ...project,
            options: { random: 0 }, answers: [{ ...page, status }],
            expected: { ...once, outcome: ended('unexpected_answer', 'none', status, false), nextStep: keyed(stepOf('unexpected_answer')), write: SENT_UNDER.createProject },
        })),
        {
            name: 'a write a gateway answered 504 in a JSON of its own: that it may have been made, and under what', ...ingest,
            options: { random: 0 }, answers: [answerOf(504, { message: 'TEST: Endpoint request timed out' })],
            expected: { ...once, certificateReads: 1, outcome: ended('response_invalid', 'none', null, false), nextStep: keyed(stepOf('response_invalid')), write: SENT_UNDER.ingestMemory },
        },
        // A refusal the core makes before it writes, whatever its status: its code's step alone, and no word of a write.
        ...([['answer_unavailable', 'ask_rows'], ['model_provider_refused', 'ask_admin']] as const).map(([code, action]): RetryCase => ({
            name: `a turn refused ${code}, 503, before it was written: its code's step, and nothing of a write`, ...turn,
            options: { random: 0 }, answers: [problemAnswer(503, code, action, false)],
            expected: { ...once, certificateReads: 1, outcome: ended(code, action, 503, false) },
        })),
        // What is refused before the write is sent: the certificates it is sealed to, at its first try or once the masker's key was rotated.
        {
            name: 'an ingest whose certificates\' read had no answer: the write was not made', ...ingest,
            options: { random: 0, retries: 0 }, answers: [], certificates: [lost],
            expected: { ...once, requests: 0, canary, certificateReads: 1, outcome: ended('transport_failed', 'retry', null, true), nextStep: unmade('transport_failed') },
        },
        {
            name: 'an ingest whose certificates\' read a front answered, a page: the write was not made', ...ingest,
            options: { random: 0, retries: 0 }, answers: [], certificates: [page],
            expected: { ...once, requests: 0, certificateReads: 1, outcome: ended('unavailable', 'retry', 502, false), nextStep: 'Ask a read again later; the write was not made: make it again.' },
        },
        {
            name: 'an ingest whose certificates\' read the core failed in: its code\'s step, and nothing of a write', ...ingest,
            options: { random: 0, retries: 0 }, answers: [], certificates: [problemAnswer(500, 'internal', 'none', false)],
            expected: { ...once, requests: 0, certificateReads: 1, outcome: ended('internal', 'none', 500, false) },
        },
        {
            name: 'an ingest sealed to a key rotated meanwhile, then the certificates\' read with no answer: the write was not made', ...ingest,
            options: { random: 0, retries: 0 }, answers: [rotated], certificates: [null, lost],
            expected: { ...once, canary, certificateReads: 2, outcome: ended('transport_failed', 'retry', null, true), nextStep: unmade('transport_failed') },
        },
        // A try the core answered with no word that nothing was written: the answer after it is another try's.
        ...(['deadline_exceeded', 'unavailable', 'test_unlisted_code'] as const).map((code): RetryCase => ({
            name: `an ingest whose first try ended ${code}, then masker_unavailable: the write may have been made, never that nothing was written`, ...ingest,
            options: { random: 0, retries: 1 }, answers: [refusedForNow(code), refusedForNow('masker_unavailable')],
            expected: { ...answered, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('masker_unavailable', 'retry', 503, true), nextStep: perhaps, write: SENT_UNDER.ingestMemory },
        })),
        {
            name: 'a project whose creation\'s first try met the core\'s deadline, then a credential ended: its step, then that the write may have been made', ...project,
            options: { random: 0 }, answers: [refusedForNow('deadline_exceeded'), problemAnswer(401, 'unauthorized', 'reauthenticate', false)],
            expected: { ...answered, ...kept, outcome: ended('unauthorized', 'reauthenticate', 401, false), nextStep: after(stepOf('unauthorized')), write: SENT_UNDER.createProject },
        },
        {
            name: 'a write each of whose tries the core\'s way to its database failed: that it may have been made, and under what', ...project,
            options: { random: 0, retries: 1 }, answers: [refusedForNow('unavailable'), refusedForNow('unavailable')],
            expected: { ...answered, ...kept, outcome: ended('unavailable', 'retry', 503, true), nextStep: perhaps, write: SENT_UNDER.createProject },
        },
        // The controls: a read writes nothing, and a write each of whose tries before the last was refused before it wrote is what its last says.
        {
            name: 'a search whose first try had no answer, then a Retry-After past a minute: its code\'s step, a read\'s', ...search,
            options: { random: 0 }, answers: [lost, limited], expected: { ...twice, certificateReads: 1, outcome: ended('rate_limited', 'retry', 429, true) },
        },
        {
            name: 'a search whose first try met the core\'s deadline, then a Retry-After past a minute: its code\'s step, a read\'s', ...search,
            options: { random: 0 }, answers: [refusedForNow('deadline_exceeded'), limited], expected: { ...answered, certificateReads: 1, outcome: ended('rate_limited', 'retry', 429, true) },
        },
        ...(['masker_unavailable', 'rate_limited', 'request_timeout', 'space_rekeying'] as const).map((code): RetryCase => ({
            name: `an ingest whose first try ended ${code}, refused before it wrote, then masker_unavailable: its code's step, that nothing was written`, ...ingest,
            options: { random: 0, retries: 1 }, answers: [refusedForNow(code), refusedForNow('masker_unavailable')],
            expected: { ...answered, ...kept, sameMemoryId: true, certificateReads: 1, outcome: ended('masker_unavailable', 'retry', 503, true) },
        })),
        {
            name: 'a write whose last try met the core\'s deadline, the one before it refused before it wrote: its code\'s step, of the request it answers', ...project,
            options: { random: 0, retries: 1 }, answers: [refusedForNow('rate_limited'), refusedForNow('deadline_exceeded')],
            expected: { ...answered, ...kept, outcome: ended('deadline_exceeded', 'retry', 503, true), write: SENT_UNDER.createProject },
        },
    ];
}

type AnchorStateCase = { readonly name: string; readonly snapshots: readonly Json[]; readonly merged: Json | null };

/**
 * The anchor's hot states merged, as both SDKs merge what a store holds with a client's own: each slot's highest floor, every revoked
 * root once, sorted; a snapshot of what no state writes refused (merged null).
 */
function anchorStateCases(): AnchorStateCase[] {
    const kid = (byte: number): string => Buffer.alloc(32, byte).toString('base64url');
    const [one, two] = [kid(0xa1), kid(0x07)];
    return [
        {
            name: 'each slot\'s highest floor, whichever snapshot holds it',
            snapshots: [{ minVer: { 'dev/ingress-p256': 3 }, revoked: [] }, { minVer: { 'dev/ingress-p256': 2, 'prod/ingress-p256': 5 }, revoked: [] }],
            merged: { minVer: { 'dev/ingress-p256': 3, 'prod/ingress-p256': 5 }, revoked: [] },
        },
        { name: 'every revoked root of any, once and sorted', snapshots: [{ minVer: {}, revoked: [one] }, { minVer: {}, revoked: [two, one] }], merged: { minVer: {}, revoked: [one, two].sort() } },
        { name: 'no snapshot, {} and an empty state: no floor and no root', snapshots: [null, {}, { minVer: {}, revoked: [] }], merged: { minVer: {}, revoked: [] } },
        { name: 'a floor of 0 is one', snapshots: [{ minVer: { 'staging/reply-sign-p256': 0 } }], merged: { minVer: { 'staging/reply-sign-p256': 0 }, revoked: [] } },
        { name: 'a slot no anchor names: refused', snapshots: [{ minVer: { 'dev/ingress-p256': 3 } }, { minVer: { 'dev/nowhere': 1 } }], merged: null },
        { name: 'a floor that is no version: refused', snapshots: [{ minVer: { 'dev/ingress-p256': -1 } }], merged: null },
        { name: 'a revoked root that is no kid: refused', snapshots: [{ revoked: ['TEST'] }], merged: null },
        { name: 'a member past minVer and revoked: refused', snapshots: [{ minVer: {}, revoked: [], floors: {} }], merged: null },
    ];
}

/** A case's names in order; with `python`, a Python mapping of names no text, as Python writes it, whose JSON text json writes as `text`. */
type MemberOrderCase = { readonly name: string; readonly text: string; readonly order: readonly string[]; readonly python?: string };

/**
 * An object's members in the order JSON.parse lists them, by which both SDKs and the core name a member by its place: an array index's names
 * first, ascending as numbers, then the others as written -- a leading zero, a sign or the index past 2^32 - 2 no index --, a Python name of
 * no text as json writes it. The order is the platform's own, Object.keys of the text parsed, which neither SDK makes.
 */
function memberOrderCases(): MemberOrderCase[] {
    return [
        ...([
            ['an array index\'s name after two others', '{"b":1,"z":2,"7":3}'],
            ['array indexes ascending as numbers, never as texts', '{"name":1,"10":2,"9":3,"100":4,"0":5}'],
            ['a leading zero, a sign and a fraction: no array index, as written', '{"x":1,"07":2,"-1":3,"1.5":4,"3":5}'],
            ['the greatest array index, and the integer past it, no array index', '{"x":1,"4294967295":2,"4294967294":3}'],
            ['names of four scripts and an array index among them', '{"velmorande":1,"тевашорн":2,"12":3,"泽瓦洛岚":4,"زيفالورن":5,"2":6}'],
        ] as const).map(([name, text]) => ({ name, text, order: Object.keys(JSON.parse(text) as object) })),
        ...([
            ['a Python mapping, an integer\'s name after a text\'s, which json writes as an array index', '{"b": 1, 3: 2}', '{"b":1,"3":2}'],
            ['a Python mapping of integers\' names, ascending as numbers, a negative one and one past the greatest index as written',
                '{"x": 1, 10: 2, 9: 3, -1: 4, 4294967295: 5, 4294967294: 6, 0: 7}', '{"x":1,"10":2,"9":3,"-1":4,"4294967295":5,"4294967294":6,"0":7}'],
            ['a Python mapping of truth values\', None\'s and floats\' names, which json writes as their literals and their repr, none an array index',
                '{True: 1, "2": 2, None: 3, 7.0: 4, False: 5, 1.5: 6, 1e+21: 7}', '{"true":1,"2":2,"null":3,"7.0":4,"false":5,"1.5":6,"1e+21":7}'],
        ] as const).map(([name, python, text]) => ({ name, python, text, order: Object.keys(JSON.parse(text) as object) })),
    ];
}

// ------------------------------------------------------------------ the file

/** The vectors, as the writer writes them: deterministic, so a test compares the file with this. */
export function buildSdkVectors(): Record<string, unknown> {
    const clientVectors = JSON.parse(readFileSync(CLIENT_VECTORS_FILE, 'utf8')) as { readonly keys: Readonly<Record<string, VectorKey>> };
    const keys = { client: clientVectors.keys.client as VectorKey, next: clientVectors.keys.next as VectorKey, ingress: clientVectors.keys.ingress as VectorKey };
    // The file being rewritten, for the one signature it keeps while it verifies: the certificate's.
    const old = existsSync(SDK_VECTORS_FILE) ? JSON.parse(readFileSync(SDK_VECTORS_FILE, 'utf8')) as { readonly sealing?: { readonly certificates?: { readonly certificates?: readonly string[] } } } : {};
    return {
        warning: TEST_MATERIAL,
        keys,
        origin: ORIGIN,
        nowMs: NOW_MS,
        answerMostDepth: ANSWER_MOST_DEPTH,
        // A search's mark as both SDKs seal it: each case's names and the zeros beside them, their JSON and the zeros CLEAR_WIDTH bytes.
        clearWidth: CLEAR_WIDTH,
        marks: MARK_CASES.map((clear) => ({ clear, pad: CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(clear), 'utf8') })),
        proofMark: PROOF_MARK,
        replyKeyMark: REPLY_KEY_MARK,
        notJsonMark: NOT_JSON_MARK,
        functionMark: FUNCTION_MARK,
        promiseMark: PROMISE_MARK,
        validation: withTaken([...jobCases(), ...otherCases(), ...searchCases(), ...toolCases(), ...semanticCases()]),
        requests: requestCases(keys),
        secrets: secretsVectors(),
        connect: connectVectors(),
        sealing: sealingVectors(keys.ingress, old.sealing?.certificates?.certificates?.[0]),
        sealed: sealedCases(keys.client, keys.ingress),
        retries: [...retryCases(), ...problemCases(), ...openCases()],
        heads: headCases(),
        pages: pageCases(),
        refusals: refusalCases(),
        clients: clientCases(),
        documents: documentCases(),
        anchorStates: anchorStateCases(),
        memberOrders: memberOrderCases(),
    };
}


/** The file's text: JSON of one space's indent, every character outside ASCII escaped, so that no reader's decoding is in question. */
export function sdkVectorsText(): string {
    return `${JSON.stringify(buildSdkVectors(), null, 1).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;
}

if (invokedAsScript(import.meta.filename)) {
    writeFileSync(SDK_VECTORS_FILE, sdkVectorsText());
    process.stdout.write(`written: ${SDK_VECTORS_FILE}\n`);
}
