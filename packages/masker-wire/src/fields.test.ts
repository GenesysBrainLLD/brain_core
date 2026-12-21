// @lesson The fields a search's rows and a job may be asked for, closed lists every reader of the channel holds its call to (edge.ts,
// SEARCH_FIELDS and JOB_FIELDS): the masker's answer to a question, the edge's search and its job read, as the core reads them. A name of
// either list passes; any other, a name or an amount in a field's form among them, is no call of the channel. A search's writers and its
// source the same, by their grammars (WRITER, SOURCES).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEdgeJobRequest, isEdgeSearchRequest, isQuestionSearchOptions, JOB_FIELDS, NAME_KEYS_MOST, SEARCH_FIELDS, WRITERS_MOST } from './index.ts';

const SPACE = `space_${'a'.repeat(24)}`;
const options = (fields: unknown, writers: unknown = null, source: unknown = null) => ({ spaces: [SPACE], want: 'rows', limit: null, fields, writers, source });
const search = (fields: unknown, writers: unknown = null, source: unknown = null) => ({
    projectId: `prj_${'b'.repeat(24)}`, spaceIds: [SPACE], question: '[PERSON_0123456789abcdef] signed', nameKeys: [], limit: null, fields, want: 'rows', continuation: null, carry: null,
    clear: null, writers, source, marks: 0,
});
const job = (fields?: unknown) => ({ credentialDigest: 'c'.repeat(64), audience: 'edge-mcp', projectId: `prj_${'b'.repeat(24)}`, jobId: `job_${'d'.repeat(32)}`, ...(fields === undefined ? {} : { fields }) });

test('a search\'s fields of its closed list pass, at the masker\'s answer and at the edge\'s search; another name, twice one, or none, is no call', () => {
    for (const read of [(f: unknown) => isQuestionSearchOptions(options(f)), (f: unknown) => isEdgeSearchRequest(search(f))]) {
        assert.equal(read([...SEARCH_FIELDS]), true, 'every one, once');
        assert.equal(read(['documentId', 'score']), true);
        assert.equal(read(null), true, 'none asked');
        for (const fields of [['memoryId'], ['documentId', 'tessaCoppervale'], ['amount12500'], ['score', 'score'], [], ['Score']]) assert.equal(read(fields), false, JSON.stringify(fields));
    }
});

test('a search\'s writers and source of their grammars pass, at the masker\'s answer and at the edge\'s search; another, twice one, past the bound, or none, is no call', () => {
    const app = (n: number) => `app_${n.toString(16).padStart(24, '0')}`;
    for (const read of [(w: unknown, s: unknown) => isQuestionSearchOptions(options(null, w, s)), (w: unknown, s: unknown) => isEdgeSearchRequest(search(null, w, s))]) {
        assert.equal(read(['mine'], 'said'), true, 'the chat\'s own: mine, said');
        assert.equal(read(['mine', app(1)], null), true);
        assert.equal(read(Array.from({ length: WRITERS_MOST }, (_, n) => app(n)), 'document'), true, 'at the bound');
        assert.equal(read(null, null), true, 'none asked');
        for (const writers of [[], ['mine', 'mine'], ['Mine'], ['app_1'], [`APP_${'a'.repeat(24)}`], ['tessaCoppervale'], Array.from({ length: WRITERS_MOST + 1 }, (_, n) => app(n)), 'mine']) {
            assert.equal(read(writers, null), false, JSON.stringify(writers));
        }
        for (const source of ['Said', 'person', '', ['said']]) assert.equal(read(null, source), false, JSON.stringify(source));
    }
});

test('a job\'s fields of its closed list pass at the edge\'s job read; another name, or one twice, is no call', () => {
    assert.equal(isEdgeJobRequest(job([...JOB_FIELDS])), true);
    assert.equal(isEdgeJobRequest(job(['state', 'attempts'])), true);
    assert.equal(isEdgeJobRequest(job()), true, 'none asked');
    for (const fields of [['body'], ['state', 'tessaCoppervale'], ['amount12500'], ['state', 'state'], []]) assert.equal(isEdgeJobRequest(job(fields)), false, JSON.stringify(fields));
});

// @lesson -- red with a key read once a list: two names of one short text, each its key, make the edge's search no call, the question lost.
test('@lesson an edge\'s search carries a name\'s key as many times as its names send it, each of the key\'s grammar, no more than the bound', () => {
    const key = `nk1_${'a'.repeat(64)}`;
    const keyed = (nameKeys: unknown) => isEdgeSearchRequest({ ...search(null), nameKeys });
    assert.deepEqual([keyed([key, key]), keyed([key])], [true, true]);
    for (const nameKeys of [[`nk1_${'A'.repeat(64)}`], ['nk1_a'], Array.from({ length: NAME_KEYS_MOST + 1 }, () => key), key]) assert.equal(keyed(nameKeys), false, String(nameKeys).slice(0, 40));
});
