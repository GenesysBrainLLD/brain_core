// What an answer is held to before it counts as the installation's (contracts.ts), on answers as each door hands them: one that holds its
// declaration is, one short of a member, empty, of another operation's form or with a refusal's wrong status is not. The declarations are
// the surface's own tables, so that what these lessons read is what a run reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLI_COMMANDS, OPERATIONS, PROBLEMS, Secret } from '../../packages/sdk/src/index.ts';
import { MCP_VIEW, asJson, isDocumentOf, isEdgeReplyOf, isOutputOf, isRefusalOf, isReplyOf, isResultOf, listOf } from './contracts.ts';

const SPACE = { spaceId: 'space_000000000000000000000001', name: 'TEST one', release: { PERSON: 'forbidden', ORGANIZATION: 'forbidden', LOCATION: 'on_request' } };
const NOT = [undefined, null, {}, [], '', 'ok', 7, { data: null }, { data: [{}] }, { data: [{ ...SPACE, spaceId: 'TEST' }] }, { data: [{ ...SPACE, release: {} }] }];

test("an operation's answer is one its schema holds: an empty one, one short of a member, or one of no operation is none", () => {
    assert.equal(isReplyOf('listSpaces', { data: [SPACE] }), true);
    for (const value of NOT) assert.equal(isReplyOf('listSpaces', value), false, JSON.stringify(value));
    assert.equal(isReplyOf('noSuchOperation', { data: [SPACE] }), false);
    for (const none of [null, undefined]) assert.equal(isReplyOf('deleteDocument', none), true, 'an answer with no body, where none is declared');
    assert.equal(isReplyOf('deleteDocument', {}), false);
});

test("a secret handed back in the client's wrapper is the text it stands for, and a history in clear is read without the values beside its messages", () => {
    const session = { bearer: new Secret(`gbs_${'0'.repeat(40)}`), expiresAt: '2026-12-17T12:00:00.000Z', use: 'data' };
    assert.equal(isReplyOf('createSession', session), true);
    for (const wrong of [{ ...session, bearer: {} }, { ...session, bearer: undefined }, { ...session, use: 'any' }]) assert.equal(isReplyOf('createSession', wrong), false, JSON.stringify(wrong));
    const message = { position: 1, role: 'turn', speaker: 'person', text: 'TEST', writtenAt: '2026-12-17T12:00:00.000000Z' };
    const page = { data: [message], nextCursor: null, presentation: { requested: 'masked', effective: 'masked' } };
    assert.equal(isReplyOf('readHistory', page), true);
    assert.equal(isReplyOf('readHistory', { ...page, data: [{ ...message, values: [{ tag: '[PERSON_1a2b3c4d5e6f7a8b]', value: 'TEST' }] }] }), true);
    for (const wrong of [{ ...page, data: [{ ...message, added: true }] }, { ...page, data: [{ ...message, position: 0 }] }, { data: [message] }]) assert.equal(isReplyOf('readHistory', wrong), false, JSON.stringify(wrong));
});

test("a document's ingest, which no operation declares, is a page at least, each with a job's id of its form, named as its language names it", () => {
    const jobId = `job_${'0'.repeat(32)}`;
    assert.equal(isDocumentOf({ documentVersion: 1, pages: [{ jobId, state: 'received' }, { jobId }] }), true);
    assert.equal(isDocumentOf({ pages: [{ job_id: jobId }] }, 'job_id'), true);
    for (const wrong of [undefined, null, {}, { pages: [] }, { pages: {} }, { pages: [{}] }, { pages: [{ jobId: 'TEST' }] }, { pages: [{ jobId: null }] }, { pages: [{ jobId }, {}] }, { pages: [{ job_id: jobId }] }]) {
        assert.equal(isDocumentOf(wrong), false, JSON.stringify(wrong));
    }
});

test("a command's output is its operation's answer, its projection whole, or nothing where it declares none", () => {
    assert.equal(isOutputOf('gb spaces list', { data: [SPACE] }), true);
    for (const value of NOT) assert.equal(isOutputOf('gb spaces list', value), false, JSON.stringify(value));
    const signedIn = { expiresAt: '2026-12-17T12:00:00.000Z', use: 'data', stored: { kind: 'file-0600', location: '/TEST/owner.session' } };
    assert.equal(isOutputOf('gb auth login', signedIn), true);
    for (const wrong of [{ ...signedIn, use: undefined }, { ...signedIn, bearer: 'TEST' }, { ...signedIn, stored: {} }, {}, null]) assert.equal(isOutputOf('gb auth login', wrong), false, JSON.stringify(wrong));
    assert.equal(isOutputOf('gb documents delete', null), true);
    for (const wrong of [{}, '', { deleted: true }]) assert.equal(isOutputOf('gb documents delete', wrong), false, JSON.stringify(wrong));
    assert.equal(isOutputOf('gb init', 'anything'), true, 'a command of no operation says what it likes: it is held by its exit');
});

test("a tool's reply is what its own server declares it answers, and the edge's what its document does", () => {
    for (const server of ['local', 'hosted'] as const) {
        assert.equal(isResultOf('genesysbrain_spaces', server, { data: [SPACE] }), true, server);
        for (const value of NOT) assert.equal(isResultOf('genesysbrain_spaces', server, value), false, `${server} ${JSON.stringify(value)}`);
    }
    assert.equal(isResultOf('genesysbrain_types', 'local', { data: [], nextCursor: null }), true);
    assert.equal(isResultOf('genesysbrain_types', 'hosted', { data: [], nextCursor: null }), false, 'a tool that server does not have');
    // @lesson -- red with a tool's reply held to its published schema alone (contracts.ts, isResultOf), which takes what a later release may add: a
    // state, or a release, that this release declares nowhere counted as the installation's.
    const job = { jobId: `job_${'0'.repeat(32)}`, state: 'queued' };
    const written = { status: 'Accepted', jobId: job.jobId, state: 'queued', repeated: false };
    for (const server of ['local', 'hosted'] as const) {
        assert.equal(isResultOf('genesysbrain_get_job', server, job), true, server);
        for (const later of [{ ...job, state: 'postponed' }, { ...job, later: true }]) assert.equal(isResultOf('genesysbrain_get_job', server, later), false, `${server} ${JSON.stringify(later)}`);
        assert.equal(isResultOf('genesysbrain_spaces', server, { data: [{ ...SPACE, release: { ...SPACE.release, PERSON: 'later' } }] }), false, server);
        assert.equal(isResultOf('genesysbrain_ingest', server, written), true, `${server}: a 202`);
        assert.equal(isResultOf('genesysbrain_ingest', server, { ...written, state: 'postponed' }), false, server);
    }
    assert.equal(isEdgeReplyOf('edgeListSpaces', { data: [SPACE] }), true);
    for (const value of NOT) assert.equal(isEdgeReplyOf('edgeListSpaces', value), false, JSON.stringify(value));
    assert.equal(isEdgeReplyOf('listSpaces', { data: [SPACE] }), false, 'an operation of the core, not of the edge');
    assert.equal(isEdgeReplyOf('edgeIngestMemory', { data: [SPACE] }), false, 'an operation that answers nothing with a 200');
});

test("a refusal is the installation's with its code's status and action, and a code its operation declares", () => {
    const { status, action } = PROBLEMS.document_not_found;
    const problem = { code: 'document_not_found', status, action };
    assert.equal(isRefusalOf(problem), true);
    assert.equal(isRefusalOf(problem, ['deleteDocument']), true);
    assert.equal(isRefusalOf(problem, ['listSpaces']), false, 'a code that operation never answers');
    assert.equal(isRefusalOf(problem, ['edgeListSpaces']), true, 'an operation the table of the core does not hold says nothing of its codes');
    for (const wrong of [{ status: null }, { status: 400 }, { status: undefined }, { action: 'retry' }, { code: 'no_such_code' }, { code: undefined }]) assert.equal(isRefusalOf({ ...problem, ...wrong }), false, JSON.stringify(wrong));
    assert.equal(isRefusalOf({ code: 'document_not_found', action }, [], false), true, "the hosted MCP's, which says no status");
    assert.equal(isRefusalOf(problem, [], false), false);
});

test('what is no object has no member, and what is no list no item', () => {
    for (const value of [undefined, null, 'TEST', 7, true, ['TEST']]) assert.deepEqual(asJson(value), {}, JSON.stringify(value));
    for (const value of [undefined, null, 'TEST', { 0: {} }]) assert.deepEqual(listOf(value), [], JSON.stringify(value));
    assert.deepEqual([asJson({ a: 1 }), listOf([{ a: 1 }, 7])], [{ a: 1 }, [{ a: 1 }, {}]]);
});

test('every command, every tool and every operation a run is held to is declared with an answer to hold', () => {
    for (const command of CLI_COMMANDS) assert.ok(command.outputs.length > 0, command.command);
    for (const tool of MCP_VIEW) assert.ok(tool.operations.length > 0 && Object.keys(asJson(tool.outputSchema)).length > 0, tool.name);
    for (const [id, operation] of Object.entries(OPERATIONS as Readonly<Record<string, { readonly responses: readonly unknown[] }>>)) assert.ok(listOf(operation.responses).length > 0, id);
});
