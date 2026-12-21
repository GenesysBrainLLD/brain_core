// The lease of a slice and the parts of its inputs the masker holds for its call (identityStage.ts): a part or a call of no lease held refused
// step_parts_missing, a masker started again holding none; a call takes its slice's parts in their order before its own lists, and puts
// them down; another lease registered puts the first down; a part past the bound refused masker_busy, the others held; a call whose parts
// are not all held, or held past their time, refused, a timer putting them down; a key of an archive twice across the parts a malformed
// call, a part twice held once; a person's erasure puts the lease down before its first part as after, and aborts the slice in flight.
// Every id and row is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MalformedCall, MaskerRefused } from './refusal.ts';
import { createStaging, STAGED_MS, type IdentityStageCall, type Staging } from './identityStage.ts';
import type { IdentityStepCall } from './identityStep.ts';

const SLICE = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const row = (n: number) => ({ key: n.toString(16).padStart(64, '0'), sealed: 'A'.repeat(124) });
const passage = (n: number) => ({ document: `doc_${n.toString(16).padStart(32, '0')}`, version: 1, page: 1, ordinal: n, namespace: 'a'.repeat(16), text: `[PERSON_${'b'.repeat(16)}] ${n}` });
const none = { documents: [], writes: [], passages: [], identities: [], types: [], inputs: [], keys: [], judgments: [], proposals: [] };
const part = (n: number, over: Partial<IdentityStageCall> = {}): IdentityStageCall => ({ workspace: 'prj_t', slice: SLICE, part: n, ...none, ...over });
const call = (parts: number, over: Partial<IdentityStepCall> = {}): IdentityStepCall => ({
    workspace: 'prj_t', roots: [], budgetMs: 8_000, generation: 1, ...none, staged: { slice: SLICE, parts }, ...over,
});
const refusal = (code: string) => (error: unknown) => error instanceof MaskerRefused && error.code === code;
/** The slice's lease registered, as the core registers it before it reads the slice's inputs. */
const leased = (staging: Staging, slice = SLICE) => { assert.equal(staging.stage(part(0, { slice })), 0); return staging; };

test('a part or a call of a lease the masker does not hold is refused step_parts_missing, and so is every one a masker started again is sent', () => {
    // @lesson -- a part taken under no lease held after a person's erasure came late: the core read her inputs before it, and the masker
    // held her pages for STAGED_MS.
    const staging = createStaging(() => 0);
    assert.throws(() => staging.stage(part(1, { judgments: [row(1)] })), refusal('step_parts_missing'), 'no lease');
    assert.throws(() => staging.take(call(0, { judgments: [row(1)] })), refusal('step_parts_missing'), 'a call of no part, no lease');
    leased(staging);
    assert.equal(staging.stage(part(1, { judgments: [row(1)] })), 1, 'the control: under its lease, held');
    const again = createStaging(() => 0);
    assert.throws(() => again.stage(part(2, { judgments: [row(2)] })), refusal('step_parts_missing'), 'a masker started again: no old lease is valid');
    assert.throws(() => again.take(call(1)), refusal('step_parts_missing'));
});

test('a call takes its slice\'s parts in their order before its own lists, and puts them down: a second call finds none', () => {
    let now = 0;
    const staging = leased(createStaging(() => now));
    assert.equal(staging.stage(part(2, { judgments: [row(3), row(4)], passages: [passage(2)] })), 1);
    assert.equal(staging.stage(part(1, { judgments: [row(1), row(2)], passages: [passage(1)] })), 2, 'held in any order, read in theirs');
    now = 1_000;
    const whole = staging.take(call(2, { judgments: [row(5)] })).call;
    assert.deepEqual([whole.judgments.map((r) => r.key), whole.passages.map((p) => p.ordinal), whole.staged], [[1, 2, 3, 4, 5].map((n) => row(n).key), [1, 2], null]);
    assert.throws(() => staging.take(call(2)), refusal('step_parts_missing'), 'taken once');
    assert.equal(leased(staging).take(call(0, { judgments: [row(9)] })).call.judgments.length, 1, 'a call of no part reads its own lists alone');
});

test('@lesson an operation\'s identities its parts hold are taken whole, in their parts\' order, and put down: a second take finds none', () => {
    // @lesson -- red with an identity of the parts left out, or out of its order: the classes call reads a class without that name and
    // publishes keys that leave it out, whichever identity it is.
    const identity = (n: number) => ({ id: n.toString(16).padStart(16, '0'), type: 'PERSON', space: 'spc_t', value: `v${n}`, wraps: [] });
    const staging = leased(createStaging(() => 0));
    assert.equal(staging.stage(part(2, { identities: [identity(3), identity(4)] })), 1);
    assert.equal(staging.stage(part(1, { identities: [identity(1), identity(2)] })), 2, 'held in any order, read in theirs');
    assert.deepEqual(staging.takeIdentities('prj_t', { slice: SLICE, parts: 2 }).map((i) => i.id), [1, 2, 3, 4].map((n) => identity(n).id));
    assert.throws(() => staging.takeIdentities('prj_t', { slice: SLICE, parts: 2 }), refusal('step_parts_missing'), 'taken once');
});

test('another lease registered puts the first lease\'s parts down; a call of the first then refuses step_parts_missing; a registration twice is held once', () => {
    const staging = leased(createStaging(() => 0));
    staging.stage(part(1, { judgments: [row(1)] }));
    assert.equal(staging.stage(part(0)), 0, 'its registration again');
    assert.equal(staging.stage(part(2, { judgments: [row(2)] })), 2, 'its parts kept');
    leased(staging, OTHER);
    assert.equal(staging.stage(part(1, { slice: OTHER, judgments: [row(2)] })), 1);
    assert.throws(() => staging.take(call(2)), refusal('step_parts_missing'));
});

test('a call whose parts are not all held, or held past their time, refuses step_parts_missing', () => {
    let now = 0;
    const staging = leased(createStaging(() => now));
    staging.stage(part(1));
    staging.stage(part(3));
    assert.throws(() => staging.take(call(3)), refusal('step_parts_missing'), 'its second part never came');
    leased(staging).stage(part(1));
    now = STAGED_MS + 1;
    assert.throws(() => staging.take(call(1)), refusal('step_parts_missing'), 'past its time');
    leased(staging);
    now += STAGED_MS + 1;
    assert.throws(() => staging.stage(part(1)), refusal('step_parts_missing'), 'a lease with no part, past its time');
});

test('a part that would pass the bound of every slice\'s parts together is refused masker_busy, the parts already held kept', () => {
    const staging = leased(createStaging(() => 0, 2_000));
    staging.stage(part(1, { judgments: [row(1), row(2), row(3), row(4), row(5), row(6), row(7), row(8), row(9), row(10)] }));
    assert.throws(() => staging.stage(part(2, { judgments: Array.from({ length: 10 }, (_, k) => row(11 + k)) })), refusal('masker_busy'));
    assert.equal(staging.take(call(1)).call.judgments.length, 10);
});

test('a key of an archive twice across the parts, or across a part and its call, is a malformed call, as it is within one list', () => {
    // @lesson -- a call that puts every part's lists end to end, and checks every key, when it starts holds the masker's event loop for all
    // of its slice's inputs in one stretch: 87 ms at 128 parts of 1 MiB on the Mac mini. Each part is read in as it comes.
    const staging = leased(createStaging(() => 0));
    staging.stage(part(1, { judgments: [row(1)] }));
    assert.throws(() => staging.take(call(1, { judgments: [row(1)] })), MalformedCall);
    leased(staging).stage(part(1, { judgments: [row(1)] }));
    assert.throws(() => staging.stage(part(2, { judgments: [row(1)] })), MalformedCall, 'read in as it comes: its key a part before it holds');
    assert.throws(() => staging.take(call(2)), refusal('step_parts_missing'), 'and the slice put down');
});

test('a call takes its parts\' lists in their order whatever the order they came in, each slice its own', () => {
    const staging = leased(createStaging(() => 0));
    staging.stage(part(1, { judgments: [row(1), row(2)] }));
    staging.stage(part(2, { judgments: [row(3)] }));
    const lists = staging.take(call(2)).call.judgments;
    assert.deepEqual(lists.map((r) => r.key), [row(1), row(2), row(3)].map((r) => r.key));
    leased(staging).stage(part(1, { judgments: [row(1), row(2)] }));
    staging.stage(part(2, { judgments: [row(3)] }));
    const again = staging.take(call(2)).call.judgments;
    assert.notEqual(again, lists, 'each slice its own lists');
    leased(staging).stage(part(2, { judgments: [row(3)] }));
    assert.equal(staging.stage(part(1, { judgments: [row(1)] })), 2, 'a part ahead of its turn waits for the one before it');
    assert.deepEqual(staging.take(call(2)).call.judgments.map((r) => r.key), [row(1), row(3)].map((r) => r.key));
});

test('a person\'s erasure puts down her project\'s lease, before its first part as after: the parts and the call of its slice that come after are refused; a lease since is held', () => {
    // @lesson -- a lease her erasure leaves standing takes a first part that comes after her erasure, read before it: her pages held.
    const staging = leased(createStaging(() => 0));
    assert.deepEqual([staging.forget('prj_t'), staging.forget('prj_t')], [true, false], 'a lease of no part forgotten');
    assert.throws(() => staging.stage(part(1, { judgments: [row(1)] })), refusal('step_parts_missing'), 'her slice\'s first part after her erasure');
    assert.throws(() => staging.take(call(1)), refusal('step_parts_missing'));
    leased(staging).stage(part(1, { judgments: [row(1)] }));
    assert.equal(staging.forget('prj_t'), true);
    assert.throws(() => staging.stage(part(2, { judgments: [row(2)] })), refusal('step_parts_missing'), 'a later part of her slice');
    leased(staging, OTHER);
    assert.equal(staging.stage(part(1, { slice: OTHER, judgments: [row(1)] })), 1, 'a lease registered since');
});

test('a person\'s erasure aborts the slices of her project in flight, and none of another masker, and waits for their end; a slice ended is one no erasure aborts', async () => {
    // @lesson -- an erasure answered once it had aborted her slice, which went on reading her pages to its end: 2.4 s at 20,000 names.
    const staging = leased(createStaging(() => 0));
    const mine = staging.take(call(0));
    const theirs = leased(createStaging(() => 0)).take(call(0));
    leased(staging, OTHER);
    const other = staging.take(call(0, { staged: { slice: OTHER, parts: 0 } }));
    assert.equal(mine.forgotten.aborted, false);
    assert.equal(staging.forget('prj_t'), true, 'a slice in flight is something held');
    assert.deepEqual([mine.forgotten.aborted, other.forgotten.aborted, theirs.forgotten.aborted], [true, true, false], 'both of the workspace, none of another masker');
    let ended = false;
    const waited = staging.ended('prj_t').then(() => { ended = true; });
    const since = leased(staging).take(call(0));
    assert.equal(staging.forget('prj_t'), true, 'aborted, still in flight until they end');
    mine.done();
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.equal(ended, false, 'one of them still in flight');
    other.done();
    await waited;
    assert.equal(ended, true, 'both ended: the erasure waits for none more, a slice taken since among them');
    since.done();
    await staging.ended('prj_t');
    const later = leased(staging).take(call(0));
    later.done();
    assert.equal(staging.forget('prj_t'), false, 'ended, it is forgotten with nothing');
    assert.equal(later.forgotten.aborted, false);
});

test('a lease no call takes is put down STAGED_MS after its registration or its last part, though the masker is asked nothing more', async () => {
    const staging = leased(createStaging(Date.now, undefined, 20));
    staging.stage(part(1, { judgments: [row(1)] }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(staging.forget('prj_t'), false, 'none held');
});

test('a part sent twice is held once, in its turn or ahead of it', () => {
    const staging = leased(createStaging(() => 0));
    const again = (n: number) => { let held = 0; assert.doesNotThrow(() => { held = staging.stage(part(n, { judgments: [row(n)] })); }, `part ${n} again`); return held; };
    staging.stage(part(1, { judgments: [row(1)] }));
    assert.equal(again(1), 1);
    staging.stage(part(3, { judgments: [row(3)] }));
    assert.equal(again(3), 2, 'ahead of its turn');
    staging.stage(part(2, { judgments: [row(2)] }));
    assert.deepEqual(staging.take(call(3)).call.judgments.map((r) => r.key), [row(1), row(2), row(3)].map((r) => r.key));
});
