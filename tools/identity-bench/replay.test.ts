// The replay's merges with a person, each in its unit, persons or pairs of entities, on steps small enough to count by hand: at the last
// step, at any step, and passing; and the report's items that name them by project and ids. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectRun } from './drive.ts';
import { replayOf, type Snapshot } from './replay.ts';
import { orderReport } from './report.ts';
import type { Kind, Mention, PageRead } from './score.ts';

const mention = (doc: string, start: number, entity: string, kind: Kind = 'PERSON', project = 'p1'): Mention => ({ project, doc, page: '1', start, end: start + 4, entity, kind });
const page = (doc: string, spans: Array<[number, string]>, project = 'p1'): PageRead =>
    ({ project, doc, page: '1', spans: spans.map(([start, identity]) => ({ start, end: start + 4, identity, key: `${project}/${doc}/1/${start}` })) });
const at = (generation: number, roots: Record<string, string>): Snapshot => ({ generation, roots: new Map(Object.entries(roots)) });

test('a person under one tag with another entity from the first step on counts at the end and at any step, passing none', () => {
    const truth = [mention('d1', 0, 'alice'), mention('d1', 10, 'acme', 'ORGANIZATION'), mention('d2', 0, 'carol')];
    const r = replayOf(truth, [page('d1', [[0, 'x'], [10, 'x']]), page('d2', [[0, 'z']])], ['d1', 'd2'], [null, null], null);
    assert.deepEqual([r.persons, r.pairsWithPerson], [{ end: 1, anyStep: 1, passing: 0 }, { end: 1, anyStep: 1, passing: 0 }]);
    assert.deepEqual(r.steps.map((s) => [s.persons, s.withPerson]), [[1, 1], [1, 1]], 'each step sees the merge, which the passing count does not');
});

// @lesson -- red with a step's persons left out of any step's (replay.ts, replayOf): the two the last step parts counted nowhere.
test('@lesson two persons a step merges and the last parts count at any step and passing, never at the end: two persons, one pair', () => {
    const truth = [mention('d1', 0, 'alice'), mention('d1', 10, 'dana'), mention('d2', 0, 'erin')];
    const r = replayOf(truth, [page('d1', [[0, 'x'], [10, 'y']]), page('d2', [[0, 'z']])], ['d1', 'd2'], [at(1, { y: 'x' }), at(2, {})], at(3, {}));
    assert.deepEqual([r.persons, r.pairsWithPerson], [{ end: 0, anyStep: 2, passing: 2 }, { end: 0, anyStep: 1, passing: 1 }]);
    assert.deepEqual([r.transient, r.fromScratch], [1, { measured: 3, moved: 0 }]);
});

test('a person merged at one step and another at the next are counted each once at any step, the last one at the end', () => {
    const truth = [mention('d1', 0, 'alice'), mention('d1', 10, 'acme', 'ORGANIZATION'), mention('d2', 0, 'bram'), mention('d2', 10, 'oslo', 'LOCATION')];
    const pages = [page('d1', [[0, 'x'], [10, 'y']]), page('d2', [[0, 'u'], [10, 'v']])];
    const r = replayOf(truth, pages, ['d1', 'd2'], [at(1, { y: 'x' }), at(2, { v: 'u' })], null);
    assert.deepEqual([r.persons, r.pairsWithPerson], [{ end: 1, anyStep: 2, passing: 1 }, { end: 1, anyStep: 2, passing: 1 }]);
});

// @lesson -- red with a span of several entities left out of a step's classes (replay.ts, mergedPairs, beside): the uncle, joined to the
// span over the two, counted merged nowhere.
test('@lesson a person measured under the class of a span of several entities counts as merged at that step, with a pair for each entity of the span; the span\'s own, measured nowhere, not', () => {
    const truth = [mention('d1', 0, 'uncle'), mention('d1', 20, 'dana'), mention('d1', 21, 'tom')];
    const r = replayOf(truth, [page('d1', [[0, 'x'], [20, 'y']])], ['d1'], [at(1, { x: 'y' })], at(2, { x: 'y' }));
    assert.deepEqual([r.persons, r.pairsWithPerson], [{ end: 1, anyStep: 1, passing: 0 }, { end: 2, anyStep: 2, passing: 0 }]);
    assert.deepEqual(r.anyStep, { persons: ['uncle'], pairs: ['dana|uncle', 'tom|uncle'] });
});

// @lesson -- red with every measured person counted (replay.ts, mergedPairs, measured): tom, measured alone under his own class, merged.
test('@lesson a person beside a merged class by a span of several entities alone, measured only under a class of his own, is no merged person', () => {
    const truth = [mention('d1', 0, 'dana'), mention('d1', 2, 'tom'), mention('d1', 10, 'dana'), mention('d2', 0, 'tom')];
    const r = replayOf(truth, [page('d1', [[0, 'z'], [10, 'y']]), page('d2', [[0, 't']])], ['d1', 'd2'], [at(1, { y: 'z' }), at(2, { y: 'z' })], at(3, { y: 'z' }));
    assert.deepEqual([r.persons, r.pairsWithPerson], [{ end: 1, anyStep: 1, passing: 0 }, { end: 1, anyStep: 1, passing: 0 }]);
    assert.deepEqual(r.anyStep, { persons: ['dana'], pairs: ['dana|tom'] }, 'dana measured under z, which the span over her and tom holds');
});

// @lesson -- red with a mention's other span left out of a step's classes (replay.ts, mergedPairs): bob, beside her surname, merged nowhere.
test('@lesson a mention read as two spans, its second joined at a step to another person\'s class, merges that person at that step', () => {
    const truth: Mention[] = [mention('d1', 0, 'bob'), { project: 'p1', doc: 'd1', page: '1', start: 20, end: 30, entity: 'alexandra', kind: 'PERSON' }];
    const r = replayOf(truth, [page('d1', [[0, 'b'], [20, 'a'], [26, 'm']])], ['d1'], [at(1, { m: 'b' })], at(2, { m: 'b' }));
    assert.deepEqual([r.persons, r.pairsWithPerson], [{ end: 1, anyStep: 1, passing: 0 }, { end: 1, anyStep: 1, passing: 0 }]);
    assert.deepEqual(r.anyStep, { persons: ['bob'], pairs: ['alexandra|bob'] });
});

// @lesson -- red with the last step's merges left out of the report's items, or any step's in their place (report.ts, orderReport): the
// persons a run merged at its end, which a reader of the report takes case by case.
test('@lesson the report names the persons merged at the last step and their pairs by project and ids, apart from those of any step', () => {
    const runOf = (project: string, truth: Mention[], pages: PageRead[], steps: Snapshot[]): ProjectRun => ({
        project, group: 'N', order: 'forward', pages, questions: [], counts: {}, lost: [],
        ms: { world: 0, ingest: 0, stages: 0, read: 0, questions: 0, model: 0 },
        replay: replayOf(truth, pages, pages.map((p) => p.doc), steps, null), step: null, generation: null,
    });
    // In p2 a step merges alice and dana, and the last parts them and merges erin with acme; in p1 the one step merges erin and bram.
    const p2 = [mention('d1', 0, 'alice', 'PERSON', 'p2'), mention('d1', 10, 'dana', 'PERSON', 'p2'), mention('d2', 0, 'erin', 'PERSON', 'p2'),
        mention('d2', 10, 'acme', 'ORGANIZATION', 'p2')];
    const p1 = [mention('d1', 0, 'erin'), mention('d1', 10, 'bram')];
    const runs = [
        runOf('p2', p2, [page('d1', [[0, 'x'], [10, 'y']], 'p2'), page('d2', [[0, 'u'], [10, 'v']], 'p2')], [at(1, { y: 'x' }), at(2, { v: 'u' })]),
        runOf('p1', p1, [page('d1', [[0, 'x'], [10, 'y']])], [at(1, { y: 'x' })]),
    ];
    const { items } = orderReport(['p2', 'p1'], [...p2, ...p1], [], runs);
    assert.deepEqual([items.replay_end_persons, items.replay_end_pairs], [['p1\tbram', 'p1\terin', 'p2\terin'], ['p1\tbram|erin', 'p2\tacme|erin']]);
    assert.deepEqual([items.replay_persons, items.replay_pairs],
        [['p1\tbram', 'p1\terin', 'p2\talice', 'p2\tdana', 'p2\terin'], ['p1\tbram|erin', 'p2\tacme|erin', 'p2\talice|dana']]);
});
