// The identity measures, each definition on a case small enough to count by hand. Every name and number here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { align, assign, fullStats, pairedBoot, questionReach, stats, type Kind, type Mention, type PageRead, type Row } from './score.ts';
import { PythonRandom } from './pythonRandom.ts';

const mention = (entity: string, start: number, end: number, kind: Kind = 'PERSON', doc = 'd1', project = 'p1', page = '1'): Mention =>
    ({ project, doc, page, start, end, entity, kind });
const read = (spans: Array<[number, number, string | null]>, doc = 'd1', project = 'p1', page = '1'): PageRead =>
    ({ project, doc, page, spans: spans.map(([start, end, identity]) => ({ start, end, identity, key: `${project}/${doc}/${page}/${start}` })) });
let spans = 0;
const row = (entity: string, identity: string, kind: Kind = 'PERSON', doc = 'd1', project = 'p1'): Row =>
    ({ project, doc, entity, kind, identity, span: `span/${spans}`, index: spans++, page: '1', start: 0, end: 1 });

test('a mention is measured under the span that covers it most, the first by start at a tie; none, no identity and two entities are left out, each counted', () => {
    const truth = [mention('a', 0, 10), mention('b', 20, 24), mention('c', 30, 34), mention('d', 40, 44), mention('e', 44, 48), mention('f', 60, 64)];
    const { rows, excluded } = align(truth, [read([[2, 12, 'x'], [5, 9, 'y'], [20, 22, 'u'], [22, 24, 'v'], [30, 34, null], [40, 48, 'w']])]);
    assert.deepEqual(rows.map((r) => [r.entity, r.identity]), [['a', 'x'], ['b', 'u']]);
    assert.deepEqual(excluded, { truth: 6, scored: 2, not_read: 0, unmasked: 1, no_identity: 1, multi_entity_span: 2 });
});

test('a span on another page, or of another document, covers nothing here; a mention on a page the read never gave back is not read', () => {
    const { excluded } = align([mention('a', 0, 4), mention('b', 0, 4, 'PERSON', 'd3')], [read([[0, 4, 'x']], 'd2'), read([[0, 4, 'x']], 'd1', 'p1', '2'), read([], 'd1')]);
    assert.deepEqual([excluded.unmasked, excluded.not_read], [1, 1]);
});

test('duplicates count an entity of two measured mentions or more under two identities; merges an identity of two or more over two entities', () => {
    const s = stats([row('a', 'x'), row('a', 'y'), row('b', 'z'), row('c', 'z'), row('c', 'z'), row('d', 'q')]);
    assert.equal(s.entities_2plus, 2);
    assert.equal(s.entities_split, 1, 'a under x and y; c twice under z; b and d once each, not recurring');
    assert.equal(s.tags_2plus, 1, 'z alone holds two mentions or more');
    assert.equal(s.tags_merged, 1, 'z over b and c');
    assert.equal(s.share_split, 1 / 2);
    assert.equal(s.share_merged, 1);
    assert.equal(s.pairs_split, 1, 'the pair of a\'s two mentions');
    assert.equal(s.pairs_merged, 2, 'b with each of c\'s two');
    assert.deepEqual(s.pairs_merged_by_kind, { PERSON: 2, ORGANIZATION: 0, LOCATION: 0, across: 0 });
});

test('B-cubed: precision is hurt by merges, recall by splits, each the mean over the measured mentions', () => {
    const s = stats([row('a', 'x'), row('a', 'y'), row('b', 'z'), row('c', 'z')]);
    assert.equal(s.b3_precision, (1 + 1 + 0.5 + 0.5) / 4);
    assert.equal(s.b3_recall, (0.5 + 0.5 + 1 + 1) / 4);
});

test('a merge across types is counted, and apart when no row by type would count it: no type there holds two entities of two mentions', () => {
    const missed = stats([row('a', 'x', 'PERSON'), row('b', 'x', 'LOCATION')]);
    assert.deepEqual([missed.tags_merged_across_types, missed.tags_merged_missed_by_type_rows], [1, 1]);
    assert.deepEqual(missed.pairs_merged_by_kind, { PERSON: 0, ORGANIZATION: 0, LOCATION: 0, across: 1 });
    const seen = stats([row('a', 'x', 'PERSON'), row('b', 'x', 'PERSON'), row('c', 'x', 'LOCATION')]);
    assert.deepEqual([seen.tags_merged_across_types, seen.tags_merged_missed_by_type_rows], [1, 0]);
});

// @lesson -- red with the persons counted only where they recur (score.ts, stats): c, with one mention, left out.
test('@lesson every person with a measured mention under an identity with another entity counts as merged, one mention or more; those of two apart', () => {
    const s = stats([row('a', 'x'), row('a', 'x'), row('b', 'x', 'ORGANIZATION'), row('c', 'y'), row('d', 'y'), row('e', 'z')]);
    assert.deepEqual([s.persons_in_merged_class, s.recurring_persons_in_merged_class], [3, 1], 'a beside b under x, c beside d under y; a alone recurs; e alone');
});

// @lesson -- red with a span of several entities left out of the persons' count (score.ts, stats, beside): e, alone measured under z, apart.
test('@lesson a person measured under an identity that a span of several entities also holds counts as merged; the span\'s own entities do not, measured nowhere', () => {
    const spanned = [{ project: 'p1', identity: 'z', entity: 'f', kind: 'PERSON' as const, index: 90 }, { project: 'p1', identity: 'z', entity: 'g', kind: 'PERSON' as const, index: 91 },
        { project: 'p1', identity: 'w', entity: 'h', kind: 'PERSON' as const, index: 92 }];
    const s = stats([row('e', 'z'), row('h', 'w')], 'project', spanned);
    assert.deepEqual([s.persons_in_merged_class, s.pairs_merged], [1, 0], 'e beside f and g under z; h under w beside a span of itself alone; the pairs the measured mentions\' alone');
});

// @lesson -- red with a mention's other span left out (score.ts, align, parts): her surname under b, beside bob, counted nowhere.
test('@lesson a mention read as two spans, its second under another person\'s identity, merges that person; the mention stays measured under its first', () => {
    const truth = [mention('bob', 0, 10), mention('alexandra', 29, 53)];
    const { rows, excluded, parts } = align(truth, [read([[0, 10, 'b'], [29, 38, 'a'], [47, 53, 'b'], [60, 64, 'c']])]);
    assert.deepEqual(rows.map((r) => [r.entity, r.identity]), [['bob', 'b'], ['alexandra', 'a']]);
    assert.deepEqual([excluded.multi_entity_span, parts.map((m) => [m.entity, m.identity])], [0, [['alexandra', 'b']]], 'a span over no mention is no part');
    assert.equal(stats(rows, 'project', parts).persons_in_merged_class, 1, 'bob beside the surname of alexandra under b');
});

test('the worst merged identity has the most merged pairs, then the most entities; the first found keeps a tie', () => {
    const s = stats([row('a', 'x'), row('b', 'x'), row('c', 'y', 'LOCATION', 'd1', 'p2'), row('d', 'y', 'LOCATION', 'd1', 'p2')]);
    assert.deepEqual(s.worst_class, { project: 'p1', entities: 2, mentions: 2, pairs_merged: 1, kinds: ['PERSON'] });
});

test('within a document, an entity written in two documents under two identities is no duplicate', () => {
    const rows = [row('a', 'x', 'PERSON', 'd1'), row('a', 'x', 'PERSON', 'd1'), row('a', 'y', 'PERSON', 'd2'), row('a', 'y', 'PERSON', 'd2')];
    assert.equal(stats(rows).entities_split, 1);
    assert.equal(stats(rows, 'doc').entities_split, 0);
    const full = fullStats(rows, ['p1']);
    assert.equal(full.doc_by_kind.PERSON.entities_2plus, 2);
    assert.equal(full.by_kind.ORGANIZATION.mentions, 0);
    assert.equal(full.worst_project_split, 'p1');
});

test('an assignment moves a mention by its span, and a span it does not name keeps its identity', () => {
    const rows = [row('a', 'x'), row('a', 'y')];
    const moved = assign(rows, new Map([[rows[1]!.span, 'x']]));
    assert.deepEqual(moved.map((r) => r.identity), ['x', 'x']);
});

test('a question\'s name reaches its entity through the identities the read joins to its own, for a share of the entity\'s mentions', () => {
    const rows = [row('a', 'x'), row('a', 'y'), row('a', 'y'), row('b', 'z')];
    const qs = [row('a', 'y'), row('b', 'w'), row('e', 'x')];
    const none = { truth: 3, scored: 3, not_read: 0, unmasked: 0, no_identity: 0, multi_entity_span: 0 };
    const alone = questionReach(rows, qs, none, (_p, t) => new Set([t]));
    assert.deepEqual([alone.names, alone.reaches_entity, alone.reaches_other_entity, alone.entity_absent], [2, 1, 0, 1]);
    assert.equal(alone.mean_share_reached, (2 / 3 + 0) / 2, 'y reaches two of a\'s three; w is no identity of the documents');
    const joined = questionReach(rows, qs, none, (_p, t) => new Set(t === 'y' || t === 'x' ? ['x', 'y'] : t === 'w' ? ['w', 'z', 'x'] : [t]));
    assert.deepEqual([joined.reaches_entity, joined.reaches_other_entity], [2, 1]);
    assert.equal(joined.mean_share_reached, (1 + 1) / 2);
    // Each name's item: its entity's mentions reached, the other entities reached by the truth's ids, its entity's measured mentions.
    assert.deepEqual(joined.per.map(([, right, others, total]) => [right, others, total]), [[3, [], 3], [1, ['a'], 1], [0, ['a'], 0]]);
});

test('a name\'s item lists the other entities it reaches under a span of several entities too, and a name whose entity has no measured mention keeps one', () => {
    const rows = [row('b', 'x'), row('b', 'x'), row('d', 'w')];
    const spanned = [{ project: 'p1', identity: 'm', entity: 'y', kind: 'PERSON' as const, index: 90 }, { project: 'p1', identity: 'm', entity: 'z', kind: 'PERSON' as const, index: 91 }];
    const none = { truth: 2, scored: 2, not_read: 0, unmasked: 0, no_identity: 0, multi_entity_span: 0 };
    // c's entity has no measured mention and its name reaches b's; d's name reaches the identity of a span over y and z.
    const r = questionReach(rows, [row('c', 'x'), row('d', 'm')], none, (_p, t) => new Set([t]), spanned);
    assert.deepEqual(r.per.map(([, right, others, total]) => [right, others, total]), [[0, ['b'], 0], [0, ['y', 'z'], 1]]);
    // The study's counts are its own: a name of an entity measured nowhere is apart, and only a measured mention is another's.
    assert.deepEqual([r.names, r.entity_absent, r.reaches_entity, r.reaches_other_entity], [1, 1, 0, 0]);
});

test('the generator is Python\'s: random.Random(215) gives these first floats and these choices', () => {
    const r = new PythonRandom(215);
    assert.deepEqual([r.random(), r.random(), r.random()], [0.044047233696675625, 0.9191442827100291, 0.09945514693484503]);
    assert.deepEqual(new PythonRandom(215).choices([...Array(34).keys()], 34),
        [1, 31, 3, 9, 2, 1, 12, 22, 27, 20, 28, 8, 4, 27, 28, 14, 5, 15, 20, 13, 13, 21, 27, 16, 11, 1, 20, 5, 10, 1, 7, 25, 8, 31]);
    assert.deepEqual(new PythonRandom(7).choices(['a', 'b', 'c'], 10), ['a', 'a', 'b', 'a', 'b', 'b', 'a', 'b', 'a', 'b']);
    assert.throws(() => new PythonRandom(-1), RangeError);
});

test('the paired intervals of two invented runs over twelve projects are the 95% ones m215.py gives on the same numbers, to the bit', () => {
    const projects = Array.from({ length: 12 }, (_, k) => `p${String(k + 1).padStart(2, '0')}`);
    const invented = (variant: number): Row[] => projects.flatMap((p, k) => {
        const rows: Row[] = [];
        for (let e = 0; e < 3 + (k % 4); e++) {
            for (let m = 0; m < 2 + ((k + e) % 3); m++) {
                const merged = (e + k + variant) % 7 === 0;
                const split = (e + m + k + variant) % 5 === 0;
                rows.push(row(`e${e}`, merged ? `x${e + 1}` : split ? `y${e}` : `x${e}`, 'PERSON', 'd1', p));
            }
        }
        return rows;
    });
    const boot = pairedBoot(fullStats(invented(0), projects).by_project, fullStats(invented(1), projects).by_project, projects);
    // m215.py's paired_boot, its DEV these twelve projects and its rounding left out, on the same six numbers of each project.
    assert.deepEqual([boot.split, boot.merged, boot.pairs_split, boot.pairs_merged, boot.draws, boot.seed],
        [[-6.521739130434789, 9.090909090909088], [-11.322463768115941, 6.239316239316239], [-10, 14], [-48, 17], 10_000, 215]);
});

test('a paired interval of two equal runs is zero, and a run worse in every project lies wholly above zero', () => {
    const projects = ['p1', 'p2', 'p3'];
    const rowsA = projects.flatMap((p) => [row('a', 'x', 'PERSON', 'd1', p), row('a', 'x', 'PERSON', 'd1', p), row('b', 'z', 'PERSON', 'd1', p), row('b', 'z', 'PERSON', 'd1', p)]);
    const rowsB = projects.flatMap((p) => [row('a', 'x', 'PERSON', 'd1', p), row('a', 'y', 'PERSON', 'd1', p), row('b', 'z', 'PERSON', 'd1', p), row('b', 'z', 'PERSON', 'd1', p)]);
    const a = fullStats(rowsA, projects).by_project;
    const same = pairedBoot(a, a, projects, 1000, 215);
    assert.deepEqual([same.split, same.merged, same.pairs_split, same.pairs_merged], [[0, 0], [0, 0], [0, 0], [0, 0]]);
    const worse = pairedBoot(a, fullStats(rowsB, projects).by_project, projects, 1000, 215);
    assert.deepEqual(worse.split, [50, 50]);
    assert.deepEqual(worse.pairs_split, [3, 3]);
});
