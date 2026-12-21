// Where an order's run breaks (breaks.ts), through the report of invented runs: each break counted by its kind and its project's group
// where it is planted and nowhere else, and written by its ids among the items -- a mention no span covers, a pair of an entity's
// classes by why its generation keeps them apart, a person merged through one node or by the classes, a question name reaching none
// of its entity. Every name and number here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Generation } from './breaks.ts';
import type { Group } from './corpus.ts';
import type { ProjectRun } from './drive.ts';
import { replayOf } from './replay.ts';
import { orderReport, type OrderReport } from './report.ts';
import type { Kind, Mention, PageRead } from './score.ts';

const mention = (project: string, doc: string, start: number, entity: string, kind: Kind = 'PERSON', end = start + 4): Mention =>
    ({ project, doc, page: doc.startsWith('q') ? '0' : '1', start, end, entity, kind });

/** A page of spans, each [start, end, identity, node, the documents' identities a question's reaches]; its node its identity unless named. */
const page = (project: string, doc: string, spans: Array<[number, number, string, string?, string[]?]>): PageRead => ({
    project, doc, page: doc.startsWith('q') ? '0' : '1',
    spans: spans.map(([start, end, identity, node, reaches]) => ({ start, end, identity, node: node ?? identity, ...(reaches === undefined ? {} : { reaches }), key: `${project}/${doc}/${start}` })),
});

type Planted = { readonly id: string; readonly group: Group; readonly pages: PageRead[]; readonly questions?: PageRead[]; readonly generation?: Generation };

/** One order's report of invented runs, their truth on their pages and their questions; a run's generation none unless named. */
function reportOf(truth: Mention[], projects: Planted[], questionTruth: Mention[] = []): OrderReport {
    const runs = projects.map((p): ProjectRun => {
        const documents = [...new Set(p.pages.map((x) => x.doc))];
        return {
            project: p.id, group: p.group, order: 'forward', pages: p.pages, questions: p.questions ?? [], counts: {}, lost: [],
            ms: { world: 0, ingest: 0, stages: 0, read: 0, questions: 0, model: 0 },
            replay: replayOf(truth.filter((m) => m.project === p.id), p.pages, documents, documents.map(() => null), null), step: null, generation: p.generation ?? null,
        };
    });
    return orderReport(projects.map((p) => p.id), truth, questionTruth, runs);
}

const generation = (roots: Record<string, string>, scores: Array<[string, string, number]>, threshold = 0.5): Generation =>
    ({ roots: new Map(Object.entries(roots)), threshold, scores });

const tally = () => Object.fromEntries((['PERSON', 'ORGANIZATION', 'LOCATION'] as const).map((k) => [k, { G1: 0, G2a: 0, G2b: 0, N: 0 }]));

/** The breaks with nothing counted but `cells`, each [the path to its tally, kind, group, count]. */
function only(...cells: Array<[readonly string[], Kind, Group, number]>): unknown {
    const none: Record<string, unknown> = {
        not_detected: tally(), split_pairs: { never_judged: tally(), judge_parted: tally(), apart_above: tally() },
        split_entities: { never_judged: tally(), judge_parted: tally(), apart_above: tally() }, merged_persons: { one_node: tally(), judge_linked: tally() },
        question_not_reached: tally(),
    };
    for (const [path, kind, group, n] of cells) {
        let at = none;
        for (const key of path) at = at[key] as Record<string, unknown>;
        (at[kind] as Record<Group, number>)[group] = n;
    }
    return none;
}

// @lesson -- red with the mentions no span covers counted nowhere, or by another kind or group (breaks.ts, breaksOf; score.ts, align).
test('@lesson a true mention no span covers is counted by its kind and its project\'s group, a mention on a page never read back not', () => {
    const truth = [mention('a1', 'd1', 0, 'alice'), mention('a1', 'd1', 10, 'acme', 'ORGANIZATION'), mention('b2', 'd1', 0, 'oslo', 'LOCATION'),
        mention('b2', 'd2', 0, 'bram'), mention('b2', 'd1', 20, 'lima', 'LOCATION')];
    const r = reportOf(truth, [{ id: 'a1', group: 'G1', pages: [page('a1', 'd1', [[0, 4, 'x']])] }, { id: 'b2', group: 'G2b', pages: [page('b2', 'd1', [])] }]);
    assert.deepEqual(r.breaks, only([['not_detected'], 'ORGANIZATION', 'G1', 1], [['not_detected'], 'LOCATION', 'G2b', 2]));
    assert.deepEqual(r.items.breaks, { not_detected: [1, 2, 4], split_pairs: [], merged_persons: [], question_not_reached: [] });
    assert.deepEqual([r.excluded.unmasked, r.excluded.not_read], [3, 1], 'bram\'s page never read back');
});

/**
 * An entity of each kind split in a project of G2a, under the classes of a generation: class a holds node a2, class h node h2. Pia's
 * two classes are judged through a2 alone, orbis's at the threshold, vela's above it in the order the state wrote; rui is under three.
 */
const splitTruth = [mention('c3', 'd1', 0, 'pia'), mention('c3', 'd1', 10, 'pia'), mention('c3', 'd1', 20, 'orbis', 'ORGANIZATION'),
    mention('c3', 'd1', 30, 'orbis', 'ORGANIZATION'), mention('c3', 'd1', 40, 'vela', 'LOCATION'), mention('c3', 'd1', 50, 'vela', 'LOCATION'),
    mention('c3', 'd1', 60, 'rui'), mention('c3', 'd1', 70, 'rui'), mention('c3', 'd1', 80, 'rui'), mention('c3', 'd1', 90, 'sol'), mention('c3', 'd1', 100, 'sol'),
    mention('c3', 'd1', 110, 'tarn', 'ORGANIZATION')];
const splitPage = page('c3', 'd1', [[0, 4, 'a1'], [10, 14, 'b'], [20, 24, 'c'], [30, 34, 'd'], [40, 44, 'e'], [50, 54, 'f'], [60, 64, 'g'], [70, 74, 'h1', 'h2'],
    [80, 84, 'i'], [90, 94, 'j'], [100, 104, 'j'], [110, 114, 'k']]);
const splitScores: Array<[string, string, number]> = [['a2', 'b', 0.3], ['c', 'd', 0.5], ['f', 'e', 0.9], ['h1', 'i', 0.1], ['h2', 'i', 0.9]];

// @lesson -- red with a class read as its identity alone, a score at the threshold read as accepted, a pair scored in the other order
// unread, or one score at or below the threshold deciding (breaks.ts, apart): pia never judged, orbis or rui apart above, vela never judged.
test('@lesson each pair of an entity\'s classes counts by why its generation keeps them apart, by kind and group; the entity once under each reason', () => {
    const r = reportOf(splitTruth, [{ id: 'c3', group: 'G2a', pages: [splitPage], generation: generation({ a2: 'a1', h2: 'h1' }, splitScores) }]);
    const pairs = ['split_pairs'];
    const entities = ['split_entities'];
    assert.deepEqual(r.breaks, only(
        [[...pairs, 'never_judged'], 'PERSON', 'G2a', 2], [[...pairs, 'judge_parted'], 'PERSON', 'G2a', 1], [[...pairs, 'judge_parted'], 'ORGANIZATION', 'G2a', 1],
        [[...pairs, 'apart_above'], 'PERSON', 'G2a', 1], [[...pairs, 'apart_above'], 'LOCATION', 'G2a', 1],
        [[...entities, 'never_judged'], 'PERSON', 'G2a', 1], [[...entities, 'judge_parted'], 'PERSON', 'G2a', 1], [[...entities, 'judge_parted'], 'ORGANIZATION', 'G2a', 1],
        [[...entities, 'apart_above'], 'PERSON', 'G2a', 1], [[...entities, 'apart_above'], 'LOCATION', 'G2a', 1],
    ));
    // Each pair by its entity and its two classes, each class by the least index under its identity.
    assert.deepEqual(r.items.breaks.split_pairs, [['c3\tpia', 0, 1, 'judge_parted'], ['c3\torbis', 2, 3, 'judge_parted'], ['c3\tvela', 4, 5, 'apart_above'],
        ['c3\trui', 6, 7, 'never_judged'], ['c3\trui', 6, 8, 'never_judged'], ['c3\trui', 7, 8, 'apart_above']]);
    assert.equal(r.measures.project.entities_split, 4);
});

// @lesson -- red with a run of no generation read as judged (breaks.ts, apart): its splits under another reason than never judged.
test('@lesson a run with no judge keeps no state: each split pair is never judged, and a merge, its identities its nodes, is one node\'s', () => {
    const truth = [...splitTruth, mention('c3', 'd1', 120, 'uma')];
    const tags = page('c3', 'd1', [...splitPage.spans.map((s): [number, number, string] => [s.start, s.end, s.identity!]), [120, 124, 'k']]);
    const r = reportOf(truth, [{ id: 'c3', group: 'G2a', pages: [tags] }]);
    assert.deepEqual(r.breaks, only([['split_pairs', 'never_judged'], 'PERSON', 'G2a', 4], [['split_pairs', 'never_judged'], 'ORGANIZATION', 'G2a', 1],
        [['split_pairs', 'never_judged'], 'LOCATION', 'G2a', 1], [['split_entities', 'never_judged'], 'PERSON', 'G2a', 2],
        [['split_entities', 'never_judged'], 'ORGANIZATION', 'G2a', 1], [['split_entities', 'never_judged'], 'LOCATION', 'G2a', 1],
        [['merged_persons', 'one_node'], 'PERSON', 'G2a', 1]));
    assert.deepEqual(r.items.breaks.merged_persons, [['c3\tuma', 'c3\ttarn', 11, 'one_node']]);
});

// @lesson -- red with the merges beside an identity left out, or a node shared read as none or none as one (breaks.ts, breaksOf): dana,
// frank or leo merged nowhere, alice and ivy by the classes, bob or frank through one node.
test('@lesson a person under one identity with another entity counts once under each way: one node holding both, or the classes joining two', () => {
    // Under k one node holds alice and acme; under l bob's node and carol's are two; under m dana's node holds a span over eve and firm, under
    // p another node does; under q ivy shares jet's node and not kim's; under r leo's node holds the other span of mia's mention.
    const truth = [mention('n4', 'd1', 0, 'alice'), mention('n4', 'd1', 10, 'acme', 'ORGANIZATION'), mention('n4', 'd1', 20, 'bob'), mention('n4', 'd1', 30, 'carol'),
        mention('n4', 'd1', 40, 'dana'), mention('n4', 'd1', 50, 'eve'), mention('n4', 'd1', 54, 'firm', 'ORGANIZATION'), mention('n4', 'd1', 60, 'frank'),
        mention('n4', 'd1', 70, 'gus'), mention('n4', 'd1', 74, 'hal', 'LOCATION'), mention('n4', 'd1', 80, 'ivy'), mention('n4', 'd1', 90, 'jet', 'ORGANIZATION'),
        mention('n4', 'd1', 100, 'kim'), mention('n4', 'd1', 110, 'leo'), mention('n4', 'd1', 120, 'mia', 'PERSON', 140)];
    const spans = page('n4', 'd1', [[0, 4, 'k1'], [10, 14, 'k1'], [20, 24, 'l1'], [30, 34, 'l1', 'l2'], [40, 44, 'm1'], [50, 58, 'm1'], [60, 64, 'p1'],
        [70, 78, 'p1', 'p2'], [80, 84, 'q1'], [90, 94, 'q1'], [100, 104, 'q1', 'q2'], [110, 114, 'r1'], [120, 128, 's1'], [132, 140, 'r1']]);
    const r = reportOf(truth, [{ id: 'n4', group: 'N', pages: [spans], generation: generation({ k2: 'k1', l2: 'l1', p2: 'p1', q2: 'q1' }, []) }]);
    assert.deepEqual(r.breaks, only([['merged_persons', 'one_node'], 'PERSON', 'N', 4], [['merged_persons', 'judge_linked'], 'PERSON', 'N', 5]));
    assert.deepEqual(r.items.breaks.merged_persons, [
        ['n4\talice', 'n4\tacme', 0, 'one_node'], ['n4\tbob', 'n4\tcarol', 2, 'judge_linked'], ['n4\tcarol', 'n4\tbob', 2, 'judge_linked'],
        ['n4\tdana', 'n4\teve', 4, 'one_node'], ['n4\tdana', 'n4\tfirm', 4, 'one_node'], ['n4\tfrank', 'n4\tgus', 7, 'judge_linked'],
        ['n4\tfrank', 'n4\thal', 7, 'judge_linked'], ['n4\tivy', 'n4\tjet', 10, 'one_node'], ['n4\tivy', 'n4\tkim', 10, 'judge_linked'],
        ['n4\tkim', 'n4\tivy', 10, 'judge_linked'], ['n4\tkim', 'n4\tjet', 10, 'judge_linked'], ['n4\tleo', 'n4\tmia', 13, 'one_node'],
    ]);
    // The persons merged are the bench's every person in a merged identity, each under one way or both.
    assert.equal(new Set(r.items.breaks.merged_persons.map(([person]) => person)).size, r.measures.project.persons_in_merged_class);
    assert.equal(r.measures.project.persons_in_merged_class, 8);
});

// @lesson -- red with a name whose entity has no measured mention counted, or a name reaching its entity counted (breaks.ts, breaksOf).
test('@lesson a question name whose identity reaches none of its entity\'s measured mentions is counted by its kind and group; one reaching, or of an entity unmeasured, not', () => {
    const truth = [mention('q5', 'd1', 0, 'alice'), mention('q5', 'd1', 10, 'acme', 'ORGANIZATION'), mention('q5', 'd1', 20, 'oslo', 'LOCATION')];
    const questionTruth = [mention('q5', 'qa', 0, 'alice'), mention('q5', 'qb', 0, 'acme', 'ORGANIZATION'), mention('q5', 'qc', 0, 'zed'),
        mention('q5', 'qd', 0, 'oslo', 'LOCATION')];
    const questions = [page('q5', 'qa', [[0, 4, 'u', 'u', ['a']]]), page('q5', 'qb', [[0, 4, 'v', 'v', []]]), page('q5', 'qc', [[0, 4, 'w', 'w', ['a']]]),
        page('q5', 'qd', [[0, 4, 'y', 'y', ['c']]])];
    const r = reportOf(truth, [{ id: 'q5', group: 'G1', pages: [page('q5', 'd1', [[0, 4, 'a'], [10, 14, 'c'], [20, 24, 'o']])], questions }], questionTruth);
    assert.deepEqual(r.breaks, only([['question_not_reached'], 'ORGANIZATION', 'G1', 1], [['question_not_reached'], 'LOCATION', 'G1', 1]));
    assert.deepEqual(r.items.breaks.question_not_reached, [1, 3]);
    assert.deepEqual([r.questions.names, r.questions.reaches_entity, r.questions.entity_absent], [3, 1, 1], 'oslo\'s name reaches acme alone');
});
