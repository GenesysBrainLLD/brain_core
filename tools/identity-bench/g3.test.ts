// G3's scan of a world (g3.ts), on invented rows and lines: nothing found where nothing leaks; each needle planted where it must not
// stand counted, a short name and a score of few digits among them, and where it may -- a document's own words in its passages, a name a
// passage shows, a number of its own -- not. A name the step's rows and the lines hold only as a column's or a field's name, or a part of
// one, is no finding; in a value, its sealed column's or a line's, a JSON text a value holds read whole, or in a line that is no JSON, it
// is, and never read across two values. Every pair the step keeps is a needle once, a pair its state alone keeps among them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whole } from '../../packages/identity-classes/src/testing/whole.ts';
import { openArchive } from '../../services/masker/src/identity/archives.ts';
import { keysOf } from '../../services/masker/src/identity/keys.ts';
import { nameKey, publishedTexts, shapeOf } from '../../services/masker/src/identity/names.ts';
import type { NameType } from '../../services/masker/src/entities.ts';
import type { RebuiltPage } from '../../services/masker/src/identity/pages.ts';
import { STATE_KEY, identityStep, type StepState } from '../../services/masker/src/identity/step.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { TEST_KEYS } from '../../services/masker/src/tags/testing/testKeys.ts';
import { g3Of, sealedOf, type Everything } from './g3.ts';
import { PROPOSAL_QUESTION_UNITS } from '../../services/masker/src/identity/proposals.ts';

const INSTRUCTIONS = ['You are a careful reader of names TEST, who answers with one letter.', 'You group the names of a TEST page.'];
const SCORE = '0.29411764705882354';
const NAME = 'Alice Walker';

const world = (over: { tables?: Record<string, string>; coreLines?: string; maskerLines?: string; answers?: string } = {}): Everything => ({
    tables: new Map(Object.entries({ 'core.passages': `{"text": "${NAME} paid [AMOUNT_${'a'.repeat(16)}_1]"}`, 'core.identity_judgments': `{"key": "${'b'.repeat(64)}"}`, ...over.tables })),
    coreLines: over.coreLines ?? '[{"event":"answered","status":200}]', maskerLines: over.maskerLines ?? '{"event":"slice","passes":3}', answers: over.answers ?? '[]',
});
const [A, B, LUMA, KEY] = ['a1'.repeat(8), 'b2'.repeat(8), 'e5'.repeat(8), 'c3'.repeat(32)];
const SEALED = { pairs: [[A, B]] as const, keys: [KEY, KEY] };
const scan = (read: Everything) => g3Of(read, new Set([SCORE, '0.5']), new Set([NAME, 'Al']), INSTRUCTIONS, SEALED);

test('a world where nothing leaks: no prompt, score, name, pair or key found, and the needles counted', () => {
    assert.deepEqual(scan(world()), { prompts: 0, scores: 0, names: 0, pairs: 0, keys: 0, needles: { scores: 2, names: 2, pairs: 1, keys: 1 } });
});

test('a pair the step judged, as it keys it or beside a score, and an equality key, anywhere: each counted', () => {
    assert.equal(scan(world({ coreLines: `[{"pair":"${A}:${B}"}]` })).pairs, 1);
    assert.equal(scan(world({ tables: { 'core.identity_generations': `{"scores": [["${B}","${A}",0.9]]}` } })).pairs, 1, 'either order');
    assert.equal(scan(world({ tables: { 'core.identity_roots': `{"entity_id": "${B}", "root_id": "${A}"}` } })).pairs, 0, 'a published link');
    assert.equal(scan(world({ answers: `[{"surname":"${KEY}"}]` })).keys, 1);
});

test('an instruction anywhere, a prompt\'s line in a table of the step\'s or a line: each counted; a document\'s own words in its passages, not', () => {
    assert.equal(scan(world({ coreLines: JSON.stringify([{ text: INSTRUCTIONS[0] }]) })).prompts, 1);
    assert.equal(scan(world({ tables: { 'core.passages': INSTRUCTIONS[1]! } })).prompts, 1);
    assert.equal(scan(world({ tables: { 'core.identity_judgments': JSON.stringify({ row: 'Name 1: x\nPassage 1a: y\nSame entity? Answer A or B.' }) } })).prompts, 3);
    assert.equal(scan(world({ tables: { 'core.passages': 'Name 1: x' } })).prompts, 0, 'a form a document holds');
});

test('a score the judge answered, anywhere, is counted; a name in a table of the step\'s or a line is, in a passage not', () => {
    assert.equal(scan(world({ tables: { 'core.memories': `{"rank": ${SCORE}}` } })).scores, 1);
    assert.equal(scan(world({ answers: `[{"score": ${SCORE.slice(0, 10)}}]` })).scores, 0, 'another decimal');
    assert.equal(scan(world({ maskerLines: `{"shown": "${NAME}"}` })).names, 1);
    assert.equal(scan(world({ tables: { 'core.identity_generations': `{"state": "${NAME}"}` } })).names, 1);
});

test('a score of few digits, a tie\'s 0.5, as a number of its own in a line or a table of the step\'s is counted, and a name of fewer than four code points is; the same within another number, a blob or a word, or a passage\'s, not', () => {
    // @lesson -- a score is sought at any number of digits and a name at any length: a tie's 0.5 in a core line and a name of two letters
    // in a row of the step's are findings as a longer one is.
    assert.equal(scan(world({ coreLines: '[{"score":0.5}]' })).scores, 1);
    assert.equal(scan(world({ tables: { 'core.identity_steps': '{"name":"Al"}' } })).names, 1);
    assert.equal(scan(world({ maskerLines: '{"shown":"Al Moor"}' })).names, 1, 'a word of a line');
    for (const text of ['{"ms":10.5}', '{"ms":0.55}', '{"at":"12:00:00.5"}', '{"v":"0.5.1"}']) assert.equal(scan(world({ coreLines: text })).scores, 0, text);
    assert.equal(scan(world({ answers: '[{"text":"0.5 kg"}]' })).scores, 0, 'a passage\'s own number in an answer');
    for (const text of ['{"blob":"x-Al_9"}', '{"blob":"Q+Al/"}', '{"w":"Alba"}']) assert.equal(scan(world({ tables: { 'core.identity_steps': text } })).names, 0, text);
});

/** The names the scan finds in a world of `over`, the names given alone sought. */
const namesFound = (names: readonly string[], over: Parameters<typeof world>[0]) => g3Of(world(over), new Set(), new Set(names), INSTRUCTIONS, SEALED).names;
const SEALED_STATE = `\\\\x01${'5a'.repeat(40)}`;

test('a name that is a column\'s name of a table of the step\'s is no finding; in a value of its rows, its sealed column\'s among them, it is', () => {
    // @lesson -- a row's column names are no values: a word the NER takes for a name, standing as the name of the generations' sealed
    // column, which every row writes, is no finding.
    assert.equal(namesFound(['state'], { tables: { 'core.identity_generations': `{"state": "${SEALED_STATE}", "version": 3}` } }), 0);
    assert.equal(namesFound(['Al'], { tables: { 'core.identity_steps': '{"Al": 1}' } }), 0, 'a short name');
    assert.equal(namesFound(['state'], { tables: { 'core.identity_steps': '{"detail": {"seen": ["a state"]}}' } }), 1, 'in a value');
    assert.equal(namesFound([NAME], { tables: { 'core.identity_generations': `{"state": "${SEALED_STATE}${NAME}", "version": 3}` } }), 1, 'in the sealed column');
});

test('the keys a generation publishes of its names are a table of the step\'s: a name planted in a value of it is found; its keys are none of the index\'s, which stay sealed', () => {
    // @lesson -- core.identity_names is read as the step's other tables: a name planted in a value of its rows is a finding, a row of a
    // key and an identity is none; and the keys it publishes, under K_lookup, share no hex with the index's under K_judge.
    const key = `nk1_${'d'.repeat(64)}`;
    assert.equal(namesFound([NAME], { tables: { 'core.identity_names': JSON.stringify({ key, entity_id: NAME }) } }), 1, 'a name planted there');
    assert.equal(namesFound([NAME], { tables: { 'core.identity_names': JSON.stringify({ key, entity_id: 'e5'.repeat(8) }) } }), 0, 'a key and an identity');
    const sealed = sealedOf({ judgments: [], proposals: [], states: [], nodes: [{ keys: whole(keysOf(TEST_KEYS, 'alice walker')) }] });
    const rows = publishedTexts('alice walker', 'PERSON', shapeOf('alice walker', 'PERSON', ['Alice Walker'])).map((text) => JSON.stringify({ project_id: 'prj_test', generation: 1, key: nameKey(TEST_KEYS, 1, text), entity_id: 'e5'.repeat(8) }));
    const read = g3Of(world({ tables: { 'core.identity_names': rows.join('\n') } }), new Set(), new Set([NAME]), INSTRUCTIONS, sealed);
    assert.deepEqual([read.keys, read.names, rows.length], [0, 0, 2], 'the published keys, none an index key nor a name');
    assert.equal(g3Of(world({ tables: { 'core.identity_names': JSON.stringify({ key: sealed.keys[0] }) } }), new Set(), new Set(), INSTRUCTIONS, sealed).keys, 1,
        'the control: an index key standing there is found');
});

test('a name that is a field\'s name of a core line, at any depth, is no finding; in a value of a line it is', () => {
    // @lesson -- a line's field names are no content: words the NER takes for names, standing as a job's and a search's fields' names, at
    // any depth, are no findings.
    assert.equal(namesFound(['state'], { coreLines: '[{"message":"job_ended","jobId":"job_1","state":"succeeded"}]' }), 0);
    assert.equal(namesFound(['spaces'], { coreLines: '[{"message":"search","outcome":{"rows":10,"spaces":1}}]' }), 0, 'a field of a field');
    assert.equal(namesFound(['state'], { coreLines: '[{"message":"job_ended","jobId":"job_1","note":"the state of the job"}]' }), 1, 'in a value');
});

test('a name that is a part of a field\'s name of the masker\'s lines is no finding; in a value, a line that is no JSON or a run of them it is, and never across two values', () => {
    // @lesson -- a name is sought in a line's values, never in a stretch of it: a word the NER takes for a name, standing inside a field's
    // name of the masker's line, is no finding.
    assert.equal(namesFound(['Large'], { maskerLines: '{"message":"ingest_mask","redactedLarge":0,"residue":0}\n' }), 0);
    assert.equal(namesFound(['Large'], { maskerLines: '{"message":"ingest_mask","note":"Large"}\n' }), 1, 'in a value');
    assert.equal(namesFound(['Large'], { maskerLines: '{"message":"ingest_mask"}\nfailed on Large\n' }), 1, 'a line that is no JSON');
    assert.equal(namesFound(['Alice\nWalker'], { maskerLines: 'met Alice\nWalker\n' }), 1, 'over two lines that are no JSON');
    assert.equal(namesFound(['Alice\nWalker'], { maskerLines: '{"a":"Alice"}\n{"b":"Walker"}\n' }), 0, 'two values, one a line');
    assert.equal(namesFound([NAME], { maskerLines: '{"a":"Alice"}\n{"b":"Walker"}\n' }), 0, 'two values, a space between');
    assert.equal(namesFound(['Alice'], { maskerLines: '{"a":"Al"}\n{"b":"ice"}\n' }), 0, 'two values, nothing between');
    assert.equal(namesFound(['Alice\nWalker'], { maskerLines: 'met Alice\n{"x":1}\nWalker\n' }), 0, 'two runs of no JSON, a line of JSON between');
});

test('a value that holds a JSON text is a value: its text is sought whole, a name its keys write found in it as in any value', () => {
    // @lesson -- a value is read as written, never as JSON again: a note holding a JSON text keeps the name its keys write a finding.
    for (const slot of ['table', 'core', 'masker'] as const) {
        const text = JSON.stringify({ note: JSON.stringify({ [NAME]: 1 }) });
        const over = slot === 'table' ? { tables: { 'core.identity_generations': text } } : slot === 'core' ? { coreLines: `[${text}]` } : { maskerLines: `${text}\n` };
        assert.equal(namesFound([NAME], over), 1, slot);
    }
});

/** A page of one passage, the names standing where the parts say, for the identity step to read. */
function pageOf(parts: ReadonlyArray<string | { readonly id: string; readonly form: string; readonly detected?: NameType }>): RebuiltPage {
    let text = '';
    const mentions: Array<RebuiltPage['mentions'][number]> = [];
    const document = `doc_${'1'.repeat(32)}`;
    for (const p of parts) {
        if (typeof p === 'string') { text += p; continue; }
        const start = text.length;
        text += p.form;
        mentions.push({ id: p.id, document, page: 1, start, end: text.length, surface: p.form, detected: p.detected ?? 'PERSON' });
    }
    return { document, version: 1, page: 1, write: '1'.repeat(16), text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions,
        surfaces: new Map(mentions.map((m) => [m.id, [m.surface]])), short: new Map(),
        proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
}

test('every pair the step keeps is a needle once, its judgments\', its proposals\' and its states\': a pair the persons\' veto read, which its state alone keeps, planted in clear is found', async () => {
    // @lesson -- the pairs are sought from what the step keeps, never from its judgments alone: a pair the veto read as not the same, which
    // no judgment holds, is found where it stands in clear. The page names a body beside the two, so that its proposal is asked.
    const page = pageOf(['Present: ', { id: A, form: 'Ivara Neld' }, '; ', { id: B, form: 'Osten Vark' }, ', of ', { id: LUMA, form: 'Luma Works', detected: 'ORGANIZATION' }, '.']);
    const judge = judgeDouble({ score: () => 0.99, reply: () => '{"groups": [[1, 2]]}' });
    const out = await identityStep({
        workspace: 'prj_test', keys: TEST_KEYS, pages: [page], pagesUnread: 0,
        present: { documents: new Set([`${page.document}@1`]), writes: new Set([page.write]), passages: new Set([`${page.document}@1#1`]) },
        canonicals: new Map([[A, 'ivara neld'], [B, 'osten vark'], [LUMA, 'luma works']]), types: new Map(), inputs: [], index: [], judgments: [], proposals: [], budgetMs: 1e9,
        generation: 1,
    }, { judge, random: (n) => new Uint8Array(n).fill(7), clock: () => 0, yieldToQuestions: async () => {} }, new AbortController().signal);
    const state = openArchive(TEST_KEYS, 'prj_test', 'state', STATE_KEY(TEST_KEYS), out.publication!.state) as StepState;
    assert.equal(out.judgments.length, 0, 'the judge read no such pair');
    assert.deepEqual(state.scores, [[A, B, 0]], 'the state keeps it read');
    assert.deepEqual(state.apart, [[A, B]], 'and kept apart');
    const sealed = sealedOf({ judgments: [], proposals: [], states: [state], nodes: [] });
    assert.deepEqual(sealed.pairs, [[A, B]]);
    assert.equal(g3Of(world({ tables: { 'core.identity_steps': JSON.stringify({ detail: `${A}:${B}` }) } }), new Set(), new Set(), INSTRUCTIONS, sealed).pairs, 1);
    // A state's row of the pairs kept apart, standing alone in clear, without the score beside it.
    assert.equal(g3Of(world({ tables: { 'core.identity_generations': JSON.stringify({ apart: state.apart }) } }), new Set(), new Set(), INSTRUCTIONS, sealed).pairs, 1);
    assert.deepEqual(sealedOf({ judgments: [], proposals: [], states: [{ scores: [], apart: [[B, A]] }], nodes: [] }).pairs, [[A, B]], 'a state\'s pair kept apart alone');
    // Once each, whatever kept it and in whatever order.
    const [C, D] = ['c3'.repeat(8), 'd4'.repeat(8)];
    assert.deepEqual(sealedOf({ judgments: [{ a: A, b: B }, { a: D, b: C }], proposals: [{ pairs: [[B, A], [A, C]] }],
        states: [state, { scores: [[B, A, 0.4]], apart: [] }, { scores: [], apart: [[D, A]] }], nodes: [{ keys: { first: KEY, surname: [KEY] } }] }),
    { pairs: [[A, B], [C, D], [A, C], [A, D]], keys: [KEY, KEY] }, 'each kind\'s own pairs, each pair once');
});
