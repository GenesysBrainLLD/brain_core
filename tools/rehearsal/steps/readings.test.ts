// What the steps read the same way (readings.ts), each reading on answers a lesson gives: a right one read whole, and one thing of it made
// wrong breaks the condition it is of, alone. What is read to its end is read no further, what has none is said, and a wait gives what
// stood when its time ran out.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FINISHED_JOB_STATES } from '../../../packages/surface/src/schemas/jobs.ts';
import type { Check, Conditions } from '../checks.ts';
import { asJson, type Json } from '../contracts.ts';
import { STAGES_MS, Waited, type Made, type Own } from '../rehearsal.ts';
import { acting } from '../testing/acting.ts';
import type { Parts } from '../testing/bare.ts';
import {
    atRest, auditHolds, audited, catalog, cliFeed, feedRead, groundsOf, historyOf, identityOf, jobEnded, jobHolds, leaves, openedFor, pageRead, readAs, readOn, readerHost, readerKey, readerSession, readsNone, recordsOf, settled, standsHolds, struckInAudits, tool, typeOf, unitsOf, units,
    type Audited, type Due,
} from './readings.ts';

const [HER, FIRM, NEW] = ['[PERSON_1a2b3c4d5e6f7a8b]', '[ORGANIZATION_1a2b3c4d5e6f7a8b]', '[PERSON_0000000000000000]'];
const own = (words: string, behind: ReadonlyArray<readonly [string, string]> = []): Own => ({
    space: 'alpha', app: null, person: 'owner', source: 'document', words, version: 1, replaces: null, gone: false,
    pages: behind.length === 0 ? [] : [{ page: 1, passages: [], text: 'TEST', behind: behind.map(([tag, writing]) => ({ tag, writing })) }],
});

/** A run whose CLI answers each line on a key as a lesson says, its tools' calls read from the file they are given in. */
function reading(t: TestContext, answer: (line: string, call: Json) => Json, made: Partial<Made> = {}, parts: Parts = {}) {
    const acts = acting(t, { ids: { project: 'prj_1', alpha: 'spc_1', beta: 'spc_2', key_reader: 'kid_1' }, ...made }, parts);
    const asked: Array<readonly [string, Json]> = [];
    const key = async (name: string, argv: readonly string[]) => {
        const file = argv.indexOf('--file');
        const call = file === -1 ? {} : asJson(JSON.parse(readFileSync(argv[file + 1] as string, 'utf8')));
        const line = [name, ...argv.filter((_, i) => file === -1 || (i !== file && i !== file + 1))].join(' ');
        asked.push([line, call]);
        return { command: 'gb TEST', status: 0, stdout: '', stderr: '', json: answer(line, call) };
    };
    return { ...acts, r: Object.assign(acts.r, { key }), asked };
}

/** Each of `wrong`, the thing it makes wrong and the condition that falls: that one, and no other. */
function alone<T>(holds: (given: T) => Conditions, right: T, wrong: ReadonlyArray<readonly [string, T]>): void {
    const broken = (given: T) => Object.entries(holds(given)).filter(([, ok]) => !ok).map(([name]) => name);
    assert.deepEqual(broken(right), []);
    for (const [name, given] of wrong) assert.deepEqual(broken(given), [name], name);
    assert.deepEqual([...new Set(wrong.map(([name]) => name))].sort(), Object.keys(holds(right)).sort(), 'every condition has a wrong answer of its own');
}

test('a text read masked is the words it was written in, each tag in the place of a writing it may stand for', (t) => {
    const { r } = reading(t, () => ({}), { own: { doc_1: own('', [[HER, 'Ada Lunt']]) } });
    for (const [masked, words, behind] of [
        [`${HER} signed.`, 'Ada Lunt signed.', 'Ada Lunt'], [`${HER} signed.`, 'Lunt signed.', 'Lunt'], [`${HER} signed.`, 'Dr. Ada Lunt signed.', 'Dr. Ada Lunt'],
        [`${NEW} signed.`, 'Omar signed.', 'Omar'], ['[REDACTED] signed.', 'Omar signed.', 'Omar'],
    ] as const) assert.deepEqual(readAs(r, masked, words)?.map((b) => b.writing), [behind], words);
    for (const [masked, words] of [[`${HER} signed.`, 'Omar signed.'], [`${HER} sent.`, 'Ada Lunt signed.'], [undefined, 'Ada Lunt signed.'], [`${HER} and ${HER}.`, 'Ada Lunt and Omar.']] as const) assert.equal(readAs(r, masked, words), null, words);
});

test('a tool is called through the CLI on a key, over the Spaces named, its call in a file, what more it asks after it', async (t) => {
    const { r, asked } = reading(t, () => ({ data: 'TEST' }));
    assert.deepEqual(await tool(r, 'reader', 'private', { a: 1 }, ['alpha', 'beta'], 'TEST', ['--consent', 'clear']), { data: 'TEST' });
    assert.deepEqual(asked, [['reader tools private --spaces spc_1,spc_2 --consent clear', { a: 1 }]]);
});

test("a page of the run's is read in its Space, its passages in order, and kept with its document once, where it is the words it was written in", async (t) => {
    const pages: Readonly<Record<string, readonly string[]>> = { 1: [`${HER}`, 'signed.'], 2: ['Another page.'] };
    const { r, asked } = reading(t, (_line, { page }) => ({ data: { document: 'doc_1', passages: pages[String(page)]?.map((text, i) => ({ passage: i + 1, text })) } }), { own: { doc_1: own('Ada Lunt\n\nsigned.') } });
    const behind = [{ tag: HER, writing: 'Ada Lunt' }];
    for (const _ of [1, 2]) assert.deepEqual(await pageRead(r, 'doc_1', 'TEST'), { data: { document: 'doc_1', passages: [{ passage: 1, text: HER }, { passage: 2, text: 'signed.' }] }, text: `${HER}\nsigned.`, behind });
    assert.equal((await pageRead(r, 'doc_1', 'TEST', 2)).behind, null);
    assert.deepEqual(r.made.own.doc_1?.pages, [{ page: 1, passages: [{ ordinal: 1, text: HER }, { ordinal: 2, text: 'signed.' }], text: `${HER}\nsigned.`, behind }]);
    assert.deepEqual((await pageRead(r, 'doc_1', 'TEST', 2, 'Another page.')).behind, []);
    assert.deepEqual([r.made.own.doc_1?.pages.length, asked[0], asked[2]?.[1]], [2, ['writer tools read --spaces spc_1', { doc: 'doc_1', page: 1 }], { doc: 'doc_1', page: 2 }]);
});

test('a tool that reads no document says so, and gives nothing of one', () => {
    const none = { error: '"doc" names no document this reader may read: give a document\'s id' };
    for (const right of [none, { ...none, note: 'TEST' }, { error: '"doc" names no document this reader may read with the writers and the source its call names: TEST' }]) assert.equal(readsNone(right), true);
    for (const wrong of [{}, { error: 'TEST' }, { error: `TEST ${none.error}` }, { ...none, passages: [] }, { passages: [{ text: 'TEST' }] }]) assert.equal(readsNone(wrong), false, JSON.stringify(wrong));
});

test("a job is read until it ends, whatever its end, and held to its write; a document's row of the feed likewise", async (t) => {
    const { r } = reading(t, () => ({}));
    for (const state of FINISHED_JOB_STATES) {
        const states = ['queued', 'running', state, 'never read'];
        assert.deepEqual([await jobEnded(r, 'TEST', async () => ({ state: states.shift() })), states.length], [{ state }, 1]);
    }
    const written = { documentId: 'doc_1', version: 2, jobId: 'job_1' };
    const job = { jobId: 'job_1', state: 'succeeded', documentId: 'doc_1', version: 2 };
    alone((given: Json) => jobHolds(given, written), job, [
        ['its own job', { ...job, jobId: 'job_2' }], ['ended well', { ...job, state: 'failed' }], ['of the document it wrote, at its version', { ...job, documentId: 'doc_2' }], ['of the document it wrote, at its version', { ...job, version: 1 }],
    ]);
    const row = { documentId: 'doc_1', spaceId: 'spc_1', version: 2, stage: 3, change: 'updated' };
    alone((given: Json | undefined) => standsHolds(r, given, written, 'alpha'), row, [
        ['in its Space', { ...row, spaceId: 'spc_2' }], ['at the version written', { ...row, version: 3 }], ['at its third stage', { ...row, stage: 2 }], ['not deleted', { ...row, change: 'deleted' }],
    ]);
    assert.deepEqual(Object.values(standsHolds(r, undefined, written, 'alpha')), [false, false, false, false], 'a row that is not there');
});

const item = (documentId: string, stage: number, more: Json = {}): Json => ({ documentId, stage, version: 1, change: 'created', ...more });

test('the feed is read to its head, and on from there: each document at its last state, whether a page gave one twice, what it tells anew, the first page and the last; one with no head is said', async (t) => {
    const feed: Readonly<Record<string, Json>> = { '': { items: [item('doc_1', 1), item('doc_2', 3)], cursor: 'a', nextPollMs: 0 }, a: { items: [item('doc_1', 3)], cursor: 'b', nextPollMs: 2_000 } };
    const { r, asked, at } = reading(t, (line) => feed[/--cursor (\S+)/.exec(line)?.[1] ?? ''] as Json);
    const read = await feedRead(cliFeed(r, 'reader', 'alpha', ['--source', 'said']));
    assert.deepEqual([[...read.items], read.once, read.first, read.head], [[['doc_1', item('doc_1', 3)], ['doc_2', item('doc_2', 3)]], true, feed[''], feed.a]);
    assert.deepEqual(asked.map(([line]) => line), ['reader changes --spaces spc_1 --source said', 'reader changes --spaces spc_1 --source said --cursor a']);
    const polled: Array<readonly [string | null, number]> = [];
    const on = await readOn(r, async (cursor) => { polled.push([cursor, at.ms]); return feed.a as Json; }, read);
    assert.deepEqual([polled, on.items, on.anew, on.first, on.head], [[['b', 2_000]], read.items, [], feed.a, feed.a], 'on from the head, its pause over: a state told again, nothing new');
    const more = { items: [item('doc_2', 3), item('doc_1', 3, { version: 2 }), item('doc_3', 1)], cursor: 'd', nextPollMs: 2_000 };
    const last = await readOn(r, async () => more, on);
    assert.deepEqual([last.anew, [...last.items.values()]], [more.items.slice(1), [more.items[1], more.items[0], more.items[2]]], 'told two reads before, as it was; in another state; and never');
    for (const nextPollMs of [2_001, 0.5, 1.5, -1, null]) await assert.rejects(readOn(r, async () => more, { ...on, head: { ...on.head, nextPollMs } }), /the feed's head asks a pause of .* ms, past its 2000/);
    for (const nextPollMs of [1, 2_000]) assert.equal((await readOn(r, async () => more, { ...on, head: { ...on.head, nextPollMs } })).head, more, 'a pause of its own, the least and the most');
    const twice: Readonly<Record<string, Json>> = { '': { items: [item('doc_1', 1), item('doc_1', 3)], cursor: 'a', nextPollMs: 0 }, a: feed.a as Json };
    assert.equal((await feedRead(async (cursor) => twice[cursor ?? ''] as Json)).once, false, 'a document twice in one page, whatever the pages after it');
    let pages = 0;
    await assert.rejects(feedRead(async () => { pages += 1; return { items: [], cursor: 'c', nextPollMs: 0 }; }), /the feed does not come to its head/);
    assert.equal(pages, 60);
});

test("a Space is settled once each document is at its third stage or deleted; some documents at rest, once each is there at the version written, or as they stand when the time is out", async (t) => {
    const waits = (...feeds: ReadonlyArray<readonly Json[]>) => {
        const left = [...feeds];
        return reading(t, () => ({ items: (left.length > 1 ? left.shift() : left[0]) as readonly Json[], cursor: 'a', nextPollMs: 2_000 }));
    };
    const gone = item('doc_2', 1, { change: 'deleted' });
    const still = waits([item('doc_1', 2), gone], [item('doc_1', 3), gone]);
    assert.deepEqual([[...(await settled(still.r, 'writer', 'alpha')).items.keys()], still.asked.length], [['doc_1', 'doc_2'], 2]);
    await assert.rejects(settled(waits([item('doc_1', 2)]).r, 'writer', 'alpha'), (e: Error) => e instanceof Waited && e.message.includes('every document of alpha at its third stage'));
    const written = [{ documentId: 'doc_1', version: 2, jobId: 'job_1' }, { documentId: 'doc_3', version: 1, jobId: 'job_2' }];
    const [old, up, late, there] = [item('doc_1', 3), item('doc_1', 3, { version: 2 }), item('doc_3', 2), item('doc_3', 3)];
    const rests = waits([], [old, there], [up, late], [up, there], []);
    assert.deepEqual([[...(await atRest(rests.r, 'writer', 'alpha', written)).values()], rests.asked.length], [[up, there], 4]);
    const never = waits([up, late]);
    assert.deepEqual([[...(await atRest(never.r, 'writer', 'alpha', written)).values()], never.at.ms > STAGES_MS], [[up, late], true]);
});

test('the catalog is read to its last page, one that has none is said, and a type is read at its newest version', async (t) => {
    const [first, second, other] = [{ typeId: 'typ_1', version: 1 }, { typeId: 'typ_1', version: 2 }, { typeId: 'typ_2', version: 1 }];
    const { r, asked } = reading(t, (line) => (line.endsWith('--cursor a') ? { data: [second], nextCursor: null } : { data: [first, other], nextCursor: 'a' }));
    const types = await catalog(r);
    assert.deepEqual([types, asked.map(([line]) => line), typeOf(types, 'typ_1'), typeOf(types, 'typ_3')], [[first, other, second], ['writer types list', 'writer types list --cursor a'], second, undefined]);
    await assert.rejects(catalog(reading(t, () => ({ data: [first], nextCursor: 'a' })).r), /the catalog of types does not end/);
});

test("a type's units are read to their last page under the filters named, and every record one names is found in it", async (t) => {
    const closed = { document: 'doc_1', closed_by: { document: 'doc_2' } };
    const { r, asked } = reading(t, (line, { cursor }) => ({ data: cursor === undefined ? { rows: [{ n: 1 }], next_cursor: 'a' } : { rows: [{ n: 2, ...(String(line).includes('unit-history') ? closed : {}) }], complete: true } }));
    const read = await unitsOf(r, 'beta', 'typ_1', { status: 'open' }, 'TEST');
    assert.deepEqual([read.rows, read.whole, read.replies.length], [[{ n: 1 }, { n: 2 }], true, 2]);
    assert.deepEqual(asked, [['writer tools records --spaces spc_2', { type: 'typ_1', where: { status: 'open' } }], ['writer tools records --spaces spc_2', { type: 'typ_1', where: { status: 'open' }, cursor: 'a' }]]);
    await unitsOf(r, 'beta', 'typ_1', null, 'TEST');
    assert.deepEqual(asked[2]?.[1], { type: 'typ_1' });
    const record = ['spc_2', 'rec_1'];
    assert.deepEqual([(await historyOf(r, 'beta', record, 'TEST')).rows.length, asked.slice(4)], [2, [['writer tools unit-history --spaces spc_2', { record }], ['writer tools unit-history --spaces spc_2', { record, cursor: 'a' }]]], 'and so is a unit\'s history');
    assert.deepEqual(r.made.closings, ['doc_1 doc_2'], 'what closed what in it kept');
    assert.equal((await units(async () => ({ data: { rows: [] } }))).whole, false, 'a last page that does not say all were read');
    let pages = 0;
    assert.equal((await units(async () => { pages += 1; return { data: { rows: [], next_cursor: 'a' } }; })).whole, false);
    assert.equal(pages, 60);
    const [a, b, c, d] = [['spc_1', 'rec_1'], ['spc_1', 'rec_2'], ['spc_1', 'rec_3'], ['spc_1', 'rec_4']];
    assert.deepEqual(recordsOf({ front: { status: [{ value: 'open', id: a }] }, occurrence: { id: b }, newest: [c, 'TEST', d], id: 'TEST', more: null, n: 1, pair: ['x', 'y'] }), [a, b, c, d]);
    assert.deepEqual(recordsOf({ id: ['spc_1', 1], newest: 'TEST', held: [{ id: ['spc_1'] }, { id: 'xy' }, { id: null }] }), []);
});

test('what an answer rests on is opened down to its words: a passage by its number, whatever its row says, a record by its history, a document alone by nothing', async () => {
    const calls: Array<readonly [string, Json]> = [];
    const reads = async (command: string, call: Json): Promise<Json> => {
        calls.push([command, call]);
        return command === 'read' ? { document: call.doc, version: 4, passages: [{ passage: 2, text: 'no' }, { passage: 3, text: 'A third.' }] } : { rows: [{ id: ['spc_1', 'rec_2'], statement: 'no' }, { id: ['spc_1', 'rec_1'], document: 'doc_3', version: 5, statement: 'It was signed.' }] };
    };
    const rests = (...restsOn: readonly Json[]) => groundsOf({ data: [{ documentId: 'doc_2', ordinal: 3, version: 1, text: 'another' }], answer: { restsOn } }, reads);
    assert.deepEqual(await rests({ documentId: 'doc_2', ordinal: 3 }, { spaceId: 'spc_1', recordId: 'rec_1' }, { documentId: 'doc_1' }), [
        { kind: 'passage', documentId: 'doc_2', version: 4, text: 'A third.' }, { kind: 'record', documentId: 'doc_3', version: 5, text: 'It was signed.' },
    ]);
    assert.deepEqual(calls, [['read', { doc: 'doc_2', passage: 3 }], ['unit-history', { record: ['spc_1', 'rec_1'] }]]);
    assert.deepEqual(await rests({ documentId: 'doc_2', ordinal: 9 }, { spaceId: 'spc_1', recordId: 'rec_9' }), [], 'what is cited and not there');
});

test("the audits are read on, each line once and its release kept; a line gone since is seen, where there was one before", async (t) => {
    const line = (id: number, table: string, more: Json = {}): Json => ({ id, table, ...more });
    const [served, released] = [line(1, 'audit_logs'), line(2, 'release_audits', { destination: 'vendor', occurred_at: '2026-12-17T10:00:00Z', tags: [HER] })];
    let printed: readonly Json[] = [served, released];
    const asked: string[] = [];
    const { r, at } = reading(t, () => ({}), {}, { audits: async (project) => { asked.push(project); return `${printed.map((l) => JSON.stringify(l)).join('\n')}\n\n`; } });
    assert.deepEqual(await audited(r), { served: [served], released: [released], kept: null, at: at.ms });
    assert.deepEqual([r.made.audits, r.made.releases, asked], [[served, released], [{ destination: 'vendor', day: '2026-12-17', tags: [HER] }], ['prj_1']]);
    assert.deepEqual(r.reached.replies, [{ call: "the operator's reader of the audits", by: null, clear: false, marks: [], spaces: null, held: [served, released] }], 'held as any reply of the step');
    const third = line(3, 'audit_logs');
    printed = [served, released, third];
    at.ms += 5;
    assert.deepEqual(await audited(r), { served: [third], released: [], kept: true, at: at.ms });
    for (const changed of [[served, third], [{ ...served, actor_id: 'kid_2' }, released, third], [served, { ...released, tags: [] }, third]]) {
        printed = changed;
        assert.deepEqual(await audited(r), { served: [], released: [], kept: false, at: at.ms }, 'gone, or no more what it was');
    }
});

test("a person erased, each release that named her is due with the mark of an erased name after its other tags, and every other line as it was", (t) => {
    const [line, named, twice, other] = [{ id: 1, table: 'audit_logs' }, { id: 2, tags: [HER, FIRM] }, { id: 3, tags: ['[REDACTED]', FIRM, HER] }, { id: 4, tags: [FIRM] }];
    const { r } = reading(t, () => ({}), { audits: [line, named, twice, other] });
    struckInAudits(r, HER);
    assert.deepEqual(r.made.audits, [line, { id: 2, tags: [FIRM, '[REDACTED]'] }, { id: 3, tags: [FIRM, '[REDACTED]'] }, other]);
});

test('the rows a reading in clear gave opened a write for each document they show a value of, and one at the least', () => {
    const row = (documentId: string, ...values: readonly Json[]): Json => ({ documentId, values });
    const value = { tag: HER, value: 'TEST' };
    for (const [rows, atLeast] of [[[], 1], [[row('doc_1')], 1], [[row('doc_1', value), row('doc_1', value)], 1], [[row('doc_1', value), row('doc_2', value), row('doc_3', { tag: HER, reason: 'not_held' })], 2]] as const) assert.deepEqual(openedFor(rows), { atLeast });
});

const [AT, KEPT] = ['2026-12-17T10:00:00.000Z', '2027-12-17T10:00:00.000Z'];
const READ = Date.parse(AT);
const LINE = {
    action: 'served_in_clear', project_id: 'prj_1', occurred_at: AT, expires_at: KEPT, actor_kind: 'api_key', actor_id: 'kid_1', target_collection: 'passages', target_doc_path: 'key:kid_1:search', after_state: 'rows 3 writings 2 results 4',
};
const RELEASE = { destination: 'vendor', actor_id: 'kid_1', released_to: LINE.target_doc_path, tags: [FIRM, HER], project_ref: 'prj_1', occurred_at: AT, expires_at: KEPT };

test('a reading in clear is held to the one line due of it, and to the release of a name it showed a model: each thing it says, on its own', (t) => {
    const { r } = reading(t, () => ({}));
    const due: Due = { reader: readerKey(r, 'reader'), collection: 'passages', want: 'search', rows: 3, writings: 2, results: 4, released: HER };
    const right: Audited = { served: [LINE], released: [RELEASE], kept: true, at: READ };
    const [line, release] = [(over: Json): Audited => ({ ...right, served: [{ ...LINE, ...over }] }), (over: Json): Audited => ({ ...right, released: [{ ...RELEASE, ...over }] })];
    /** The line and its release, both of another reading. */
    const at = (path: string): Audited => ({ ...right, served: [{ ...LINE, target_doc_path: path }], released: [{ ...RELEASE, released_to: path }] });
    const whole = 'a reading in clear, of the project, kept a year';
    const [asked, to, kept] = ['of what it asked', 'to a destination, for that request', 'of the project, kept a year'];
    const short = '2027-12-17T09:59:59.999Z';
    const when = (read: number): Audited => ({ ...right, at: read });
    for (const read of [READ - 600_000, READ + 600_000]) assert.equal(auditHolds(when(read), due, 'prj_1')['of its time'], true, 'as far as the two clocks may differ');
    alone((given: Audited) => auditHolds(given, due, 'prj_1'), right, [
        ['one audit line, no other', { ...right, served: [LINE, LINE] }], ['every line before it there still', { ...right, kept: false }],
        [whole, line({ action: 'deleted' })], [whole, line({ project_id: 'prj_2' })], [whole, line({ expires_at: short })], [whole, line({ expires_at: undefined })],
        ['of its time', when(READ - 600_001)], ['of its time', when(READ + 600_001)], ['of its reader', line({ actor_kind: 'subject' })], [asked, line({ target_collection: 'records' })], ...['key:kid_2:search', 'key:kid_1:chat', 'key:kid_1.search', 'key:kid_1x:search', 'x:key:kid_1:search', 'search'].map((path) => [asked, at(path)] as const),
        ['as many rows as it gave', line({ after_state: 'rows 4 writings 2 results 4' })], ['the writes it opened', line({ after_state: 'rows 3 writings 1 results 4' })], ['its results', line({ after_state: 'rows 3 writings 2 results 5' })],
        ['one release, of her name', { ...right, released: [RELEASE, RELEASE] }], ['one release, of her name', release({ tags: [FIRM] })], ['one release, of her name', release({ tags: null })],
        [to, release({ destination: '' })], [to, release({ destination: null })], [to, release({ actor_id: 'kid_2' })], [to, release({ released_to: 'key:kid_1:chat' })], [kept, release({ project_ref: 'prj_2' })], [kept, release({ expires_at: short })],
    ]);
});

test('a reader is named as the audits name her: a key by its id, a person by her subject, on a session of hers or through a host', (t) => {
    const { r } = reading(t, () => ({}));
    const SESSION = '0b9c7a52-3d51-4c0e-9f7e-0123456789ab';
    const holds = (reader: Due['reader'], over: Json) => auditHolds({ served: [{ ...LINE, ...over }], released: [], kept: null, at: READ }, { reader, collection: 'passages', want: 'search', rows: 3, writings: 2, results: 4 }, 'prj_1');
    const broken = (c: Conditions) => Object.entries(c).filter(([, ok]) => !ok).map(([name]) => name);
    for (const [reader, kind, path] of [[readerSession('TEST-her'), 'subject', `session:${SESSION}`], [readerHost('TEST-her'), 'subject', 'edge-mcp']] as const) {
        const right = { actor_kind: kind, actor_id: 'TEST-her', target_doc_path: `${path}:search` };
        assert.deepEqual(broken(holds(reader, right)), []);
        assert.deepEqual(broken(holds(reader, { ...right, actor_id: 'TEST-other' })), ['of its reader']);
        for (const other of [LINE.target_doc_path, `x${path}:search`, `${path}x:search`, 'session:0b9c:search']) assert.deepEqual(broken(holds(reader, { ...right, target_doc_path: other })), ['of what it asked'], other);
    }
    assert.deepEqual(broken(holds(readerKey(r, 'reader'), { actor_id: 'kid_2' })), ['of its reader']);
});

test('a reading whose rows or writes are not all known is held to so many at least, and one that let nothing out to no line and no release', (t) => {
    const { r } = reading(t, () => ({}));
    const due: Due = { reader: readerKey(r, 'reader'), collection: 'passages', want: 'search', rows: { atLeast: 3 }, writings: { atLeast: 1 }, results: 4 };
    const said = (after_state: unknown): Audited => ({ served: [{ ...LINE, after_state }], released: [], kept: null, at: READ });
    const broken = (given: Audited, what: Due | null = due) => Object.entries(auditHolds(given, what, 'prj_1')).filter(([, ok]) => !ok).map(([name]) => name);
    for (const state of ['rows 3 writings 1 results 4', 'rows 9 writings 7 results 4']) assert.deepEqual(broken(said(state)), [], state);
    assert.deepEqual([broken(said('rows 2 writings 1 results 4')), broken(said('rows 3 writings 0 results 4'))], [['as many rows as it gave'], ['the writes it opened']]);
    for (const state of [undefined, 'rows 3 writings 1 results 4 more', 'TEST rows 3 writings 1 results 4']) assert.deepEqual(broken(said(state)), ['as many rows as it gave', 'the writes it opened', 'its results'], String(state));
    const exact: Due = { ...due, rows: 0, writings: 0, results: 0 };
    assert.deepEqual(broken(said('none'), exact), ['as many rows as it gave', 'the writes it opened', 'its results'], 'a line that says nothing is not one of none');
    assert.deepEqual(Object.keys(auditHolds(said(LINE.after_state), due, 'prj_1')).includes('every line before it there still'), false, 'where no line was read before, none is held');
    assert.deepEqual(broken({ ...said(LINE.after_state), released: [RELEASE] }), ['no name shown a model']);
    const silent: Audited = { served: [], released: [], kept: true, at: READ };
    alone((given: Audited) => auditHolds(given, null, 'prj_1'), silent, [
        ['no audit line', { ...silent, served: [LINE] }], ['every line before it there still', { ...silent, kept: false }], ['no name shown a model', { ...silent, released: [RELEASE] }],
    ]);
});

test('what a reading leaves in the audits is a check of its own, which says the lines it read', async (t) => {
    const printed = [{ id: 1, table: 'audit_logs', ...LINE }, { id: 2, table: 'release_audits', ...RELEASE }];
    const { r, at } = reading(t, () => ({}), {}, { audits: async () => printed.map((l) => JSON.stringify(l)).join('\n') });
    at.ms = READ;
    const checks: Check[] = [];
    await leaves(r, checks, 'a search in clear', { reader: readerKey(r, 'reader'), collection: 'passages', want: 'search', rows: 3, writings: 2, results: 4, released: HER });
    await leaves(r, checks, 'a search masked', null);
    assert.deepEqual(checks.map(({ what, ok, seen }) => [what, ok, seen]), [
        ['a search in clear leaves its audit line, one', true, JSON.stringify(['api_key passages key:kid_1:search rows 3 writings 2 results 4', 'released to vendor'])], ['a search masked leaves no audit line', true, '[]'],
    ]);
});

test("a person's tag names her identity; another's names none", () => {
    assert.equal(identityOf(HER), '1a2b3c4d5e6f7a8b');
    for (const other of [FIRM, `${HER} `, `x${HER}`, '[PERSON_1A2B3C4D5E6F7A8B]', 'TEST']) assert.throws(() => identityOf(other), { message: `${other} is no person's tag` });
});
