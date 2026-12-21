// The verdict, line by line: each line red alone when the head is worse than the base past its threshold, green within it and when the
// head is better; a line of items red on one item lost, or one pair of mentions joined or parted, though another offsets it; red where a
// line is measured on one side only, the corpus, the bench or the configuration is another or the base is not its branch point's; what
// the form declares and a side lacks, or the thresholds leave unjudged, red on a line of its own; and why.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectRun } from './drive.ts';
import { INTERVAL, ITEMS, ITEM_LINES, MEASURES, ORDERS } from './form.ts';
import { replayOf } from './replay.ts';
import { orderReport, type OrderReport, type Report } from './report.ts';
import type { Kind, Mention } from './score.ts';
import { thresholds, verdictOf, type Judged, type Threshold } from './verdict.ts';

const base = JSON.parse(readFileSync(join(import.meta.dirname, 'base.json'), 'utf8')) as Report;
const lines = thresholds();
const pathLines = lines.filter((t) => t.path !== undefined);
const reds = (v: ReturnType<typeof verdictOf>) => v.lines.filter((l) => l.verdict === 'red').map((l) => l.line);

function moved(report: OrderReport, path: readonly string[], to: (v: number) => number | null): OrderReport {
    const copy = structuredClone(report) as unknown as Record<string, unknown>;
    let at = copy;
    for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
    at[path.at(-1)!] = to((at[path.at(-1)!] as number | undefined) ?? 0);
    return copy as unknown as OrderReport;
}
const step = (t: Threshold, by: number) => (v: number) => v + (t.worse === 'higher' ? 1 : -1) * (t.relative === true ? (v * by) / 100 : by * (t.points ? 0.01 : 1));
const forward = (o: OrderReport): Judged => ({ corpus: base.corpus, orders: { forward: o, reversed: base.orders.reversed } });
const baseForward = forward(base.orders.forward!);

test('a head equal to its base is green on every line, in every order and for the run', () => {
    const v = verdictOf(base, structuredClone(base), lines, true);
    assert.ok(v.green, JSON.stringify(reds(v)));
    assert.equal(v.lines.length, 4 + lines.length * 2);
});

// @lesson -- a base measured by another bench than the head's: red, so that the bench's own changes are never netted against the unit's.
test('@lesson a base another bench measured is red on its own line, whatever its numbers; the head\'s bench on both sides is green', () => {
    const other = { ...structuredClone(base), head: { ...base.head!, bench: 'f'.repeat(64) } };
    assert.deepEqual(reds(verdictOf(other, structuredClone(base), lines, true)), ['the base measured by the head\'s bench']);
    assert.deepEqual(reds(verdictOf(base, { ...structuredClone(base), head: undefined }, lines, true)),
        ['the base measured by the head\'s bench', 'the base measured in the head\'s configuration'], 'a head that names none');
    assert.ok(verdictOf(base, structuredClone(base), lines, true).green);
});

// @lesson -- a base measured with another judge than the head's, or with none: red, so that a configuration's changes are never netted
// against the unit's, as a bench's are not.
test('@lesson a base of another configuration -- another runtime, another threshold, a judge on one side alone, or a side that says none -- is red on its own line; one configuration on both sides is green', () => {
    const LINE = 'the base measured in the head\'s configuration';
    const JUDGE = { fingerprint: 'a'.repeat(64), threshold: 0.5 };
    const said = (judge: unknown): Judged => ({ ...structuredClone(base), head: { ...base.head!, judge } as Judged['head'] });
    for (const judge of [JUDGE, null]) assert.ok(verdictOf(said(judge), said(judge), lines, true).green, JSON.stringify(judge));
    for (const [b, h, why] of [[{ ...JUDGE, fingerprint: 'b'.repeat(64) }, JUDGE, 'another runtime'], [{ ...JUDGE, threshold: 0.6 }, JUDGE, 'another threshold'],
        [null, JUDGE, 'no judge in the base'], [JUDGE, null, 'no judge in the head'], [undefined, JUDGE, 'a base that says none'], [JUDGE, undefined, 'a head that says none'],
        [undefined, undefined, 'neither says one']] as const) {
        assert.deepEqual(reds(verdictOf(said(b), said(h), lines, true)), [LINE], why);
    }
});

test('each line of a measure alone is red when the head is worse past its threshold, and green within it or better', () => {
    for (const t of pathLines) {
        const past = verdictOf(baseForward, forward(moved(base.orders.forward!, t.path!, step(t, t.threshold + 0.5))), lines, true);
        assert.deepEqual(reds(past), [t.line], t.line);
        if (t.threshold > 0) assert.ok(verdictOf(baseForward, forward(moved(base.orders.forward!, t.path!, step(t, t.threshold / 2))), lines, true).green, t.line);
        assert.ok(verdictOf(baseForward, forward(moved(base.orders.forward!, t.path!, step(t, -1))), lines, true).green, t.line);
    }
});

// @lesson -- red with the replay's merges judged by their counts alone (verdict.ts, the persons and pairs newly merged at a step): a
// person the base never merged, swapped for one it did, nets to the same counts.
test('@lesson a person or a pair with a person newly merged at some step is red, though another the base merged is merged no more: the same counts', () => {
    type Mutable = OrderReport & { items: { replay_persons: string[]; replay_pairs: string[] } };
    const swapped = (list: 'replay_persons' | 'replay_pairs', item: string): Judged => {
        const o = structuredClone(base.orders.forward!) as Mutable;
        o.items[list] = [...o.items[list].slice(1), item].sort();
        return forward(o);
    };
    const was = (list: 'replay_persons' | 'replay_pairs') => (base.orders.forward!.items as unknown as Mutable['items'])[list];
    assert.ok(was('replay_persons').length > 0 && was('replay_pairs').length > 0, 'the control: the base merges a person at some step');
    assert.deepEqual(reds(verdictOf(baseForward, swapped('replay_persons', 'P01\tanother person'), lines, true)), ['persons newly merged at a step']);
    assert.deepEqual(reds(verdictOf(baseForward, swapped('replay_pairs', 'P01\tan entity|another person'), lines, true)), ['entity pairs with a person newly merged at a step']);
});

test('a line of items is red on one item lost or one pair of mentions newly joined or parted, though another item offsets it', () => {
    type Mutable = OrderReport & { items: { [k: string]: unknown; mentions: Array<[number, number, string]>; question_reach: Array<[number, number, string[], number]> } };
    const items = (change: (o: Mutable) => void): Judged => {
        const o = structuredClone(base.orders.forward!) as Mutable;
        change(o);
        return forward(o);
    };
    const it = base.orders.forward!.items;
    const kind = (e: string) => it.entities[e]![0];
    const count = new Map<string, number>();
    for (const [, , e] of it.mentions) count.set(e, (count.get(e) ?? 0) + 1);
    // A mention alone of its entity, moved into the class of another entity of its project and kind: a join, and nothing parted.
    const single = (k: string) => it.mentions.find(([, , e]) => count.get(e) === 1 && kind(e) === k)!;
    const into = (m: [number, number, string]) => it.mentions.find(([, c, e]) => e !== m[2] && c !== m[1] && e.split('\t')[0] === m[2].split('\t')[0] && kind(e) !== 'PERSON')!;
    const org = single('ORGANIZATION');
    const joined = items((o) => { o.items.mentions = o.items.mentions.map((m) => (m[0] === org[0] ? [m[0], into(org)[1], m[2]] : m)); });
    assert.deepEqual(reds(verdictOf(baseForward, joined, lines, true)), ['pairs of mentions newly under one identity']);
    // The same mention unmeasured in the base: measured in the head under another entity's identity, it is a join all the same.
    const unmeasured: Judged = items((o) => { o.items.mentions = o.items.mentions.filter((m) => m[0] !== org[0]); (o.items.not_measured as number[]).push(org[0]); });
    assert.deepEqual(reds(verdictOf(unmeasured, joined, lines, true)), ['pairs of mentions newly under one identity']);
    const person = single('PERSON');
    const joinedPerson = items((o) => { o.items.mentions = o.items.mentions.map((m) => (m[0] === person[0] ? [m[0], into(person)[1], m[2]] : m)); });
    assert.deepEqual(reds(verdictOf(baseForward, joinedPerson, lines, true)), ['pairs of mentions newly under one identity', 'pairs of mentions with a person newly under one identity']);
    // One of a person's mentions moved out of its class, to a class of its own: a split, and nothing joined.
    const whole = it.mentions.find(([, c, e]) => kind(e) === 'PERSON' && it.mentions.filter(([, c2, e2]) => e2 === e && c2 === c).length >= 2)!;
    const parted = items((o) => { o.items.mentions = o.items.mentions.map((m) => (m[0] === whole[0] ? [m[0], -1, m[2]] : m)); });
    assert.deepEqual(reds(verdictOf(baseForward, parted, lines, true)), ['pairs of a person\'s mentions newly apart']);
    const swapPage = items((o) => { (o.items.pages_read as string[]).splice(0, 1, 'another\tpage\t1'); });
    assert.deepEqual(reds(verdictOf(baseForward, swapPage, lines, true)), ['pages read in the base, lost']);
    const lostMention = items((o) => { (o.items.not_measured as number[]).splice(0, 1, -1); });
    assert.deepEqual(reds(verdictOf(baseForward, lostMention, lines, true)), ['mentions measured in the base, lost']);
    const spanned = items((o) => { (o.items.multi_entity as Array<[number, number]>).splice(0, 1, [-1, -1]); });
    assert.deepEqual(reds(verdictOf(baseForward, spanned, lines, true)), ['mentions newly under a span of several entities']);
    const retyped = items((o) => { (o.items.mistyped as number[]).push(-1); });
    assert.deepEqual(reds(verdictOf(baseForward, retyped, lines, true)), ['mentions newly under a tag of another type']);
    const swapQuestion = items((o) => { (o.items.questions_reached as number[]).splice(0, 1, 10_000); });
    assert.deepEqual(reds(verdictOf(baseForward, swapQuestion, lines, true)), ['question names reaching their entity in the base, lost']);
    const [q] = it.question_reach.filter(([, right, others]) => right > 1 && others.length === 0);
    const less = items((o) => {
        o.items.question_reach = o.items.question_reach.map((x) => (x[0] === q![0] ? [x[0], x[1] - 1, x[2], x[3]] : x[0] !== q![0] && x[1] < x[3] ? [x[0], x[1] + 1, x[2], x[3]] : x));
    });
    assert.deepEqual(reds(verdictOf(baseForward, less, lines, true)), ['question names reaching less of their entity']);
    const other = items((o) => { o.items.question_reach = o.items.question_reach.map((x) => (x[0] === q![0] ? [x[0], x[1], ['another entity'], x[3]] : x)); });
    assert.deepEqual(reds(verdictOf(baseForward, other, lines, true)), ['question names newly reaching another entity']);
});

test('a question name that reaches an entity, not its own, it did not reach in the base is red: by the truth\'s ids, not by how many mentions', () => {
    const [q] = base.orders.forward!.items.question_reach;
    const reaching = (others: string[], right = q![1]): Judged => {
        const o = structuredClone(base.orders.forward!);
        (o.items.question_reach as Array<[number, number, string[], number]>)[0] = [q![0], right, others, q![3]];
        return forward(o);
    };
    const red = ['question names newly reaching another entity'];
    assert.deepEqual(reds(verdictOf(reaching(['c']), reaching(['d']), lines, true)), red, 'another entity, as many as before');
    assert.deepEqual(reds(verdictOf(reaching(['c']), reaching(['c', 'd']), lines, true)), red, 'one entity more');
    assert.deepEqual(reds(verdictOf(reaching([]), reaching(['c']), lines, true)), red, 'the first');
    assert.ok(verdictOf(reaching(['c', 'd']), reaching(['c']), lines, true).green, 'one entity fewer');
    assert.ok(verdictOf(reaching(['c']), reaching(['c']), lines, true).green, 'the same entity, however many of its mentions');
});

test('a line measured on one side only is red; a share with nothing under it on both sides is null, which is no absence, and green', () => {
    const t = lines.find((l) => l.line === 'duplicates of persons')!;
    const both: Judged = { corpus: base.corpus, head: base.head, orders: { forward: moved(base.orders.forward!, t.path!, () => null), reversed: base.orders.reversed } };
    assert.deepEqual(reds(verdictOf(base, both, lines, true)), [t.line]);
    assert.ok(verdictOf(both, structuredClone(both), lines, true).green);
});

const form = (v: ReturnType<typeof verdictOf>) => v.lines.filter((l) => l.order === 'form').map((l) => l.line);
const without = (report: Report, path: readonly string[]): Report => {
    const copy = structuredClone(report) as unknown as Record<string, unknown>;
    let at = copy;
    for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
    delete at[path.at(-1)!];
    return copy as unknown as Report;
};

// The form's lessons on a small base, an invented sequence's in both orders: the form is the same whatever the corpus.
const small = { corpus: base.corpus, orders: (JSON.parse(readFileSync(join(import.meta.dirname, 'sequences.base.json'), 'utf8')) as Record<string, Report['orders']>).chains! } as Report;

test('what the form declares, absent from the base or from the head, is red on a line of its own by its name and side, each alone', () => {
    const project = Object.keys(small.orders.forward!.measures.by_project).sort()[0]!;
    const cases: Array<[readonly string[], string]> = [
        ...ORDERS.map((o): [readonly string[], string] => [['orders', o], `has no order ${o}`]),
        ...ORDERS.flatMap((o) => MEASURES.map((p): [readonly string[], string] => [['orders', o, ...p], `has no ${p.join('.')} in ${o}`])),
        ...ORDERS.flatMap((o) => Object.keys(ITEMS).map((l): [readonly string[], string] => [['orders', o, 'items', l], `has no items.${l} in ${o}`])),
        ...ORDERS.flatMap((o) => INTERVAL.map((n): [readonly string[], string] => [['orders', o, 'measures', 'by_project', project, n], `has no measures.by_project.${project}.${n} in ${o}`])),
        [['orders', 'reversed', 'measures', 'by_project', project], `has no measures.by_project.${project} in reversed`],
    ];
    for (const [path, said] of cases) {
        for (const side of ['base', 'head'] as const) {
            const v = side === 'base' ? verdictOf(without(small, path), small, lines, true) : verdictOf(small, without(small, path), lines, true);
            assert.deepEqual(form(v), [`the ${side} ${said}`], `${side}: ${path.join('.')}`);
            assert.ok(!v.green);
        }
    }
    // Both sides lacking it, as when a base and a head were cut alike: red still, once a side.
    const both = without(small, ['orders', 'reversed']);
    assert.deepEqual(form(verdictOf(both, both, lines, true)), ['the base has no order reversed', 'the head has no order reversed']);
    const empty = { ...structuredClone(small), orders: {} };
    assert.deepEqual(form(verdictOf(empty, small, lines, true)), ['the base has no order forward', 'the base has no order reversed']);
    const malformed = structuredClone(small) as unknown as { orders: { forward: { items: { mentions: unknown[] } } } };
    malformed.orders.forward.items.mentions[0] = 'one';
    assert.deepEqual(form(verdictOf(malformed as unknown as Judged, small, lines, true)), ['the base\'s items.mentions in forward is not of its form']);
    // A count is never null: a share alone has nothing under it. And the projects' numbers are held by both sides, whatever either lacks.
    const nulled = structuredClone(small) as unknown as { orders: { forward: { measures: { project: { pairs_split: unknown } } } } };
    nulled.orders.forward.measures.project.pairs_split = null;
    assert.deepEqual(form(verdictOf(small, nulled as unknown as Judged, lines, true)), ['the head\'s measures.project.pairs_split in forward is null, which only a share may be']);
    const bare = without(without(small, ['orders', 'forward', 'measures', 'by_project']), ['orders', 'reversed', 'measures', 'by_project']);
    assert.deepEqual(form(verdictOf(bare, bare, lines, true)), ['the base has no measures.by_project in forward', 'the base has no measures.by_project in reversed',
        'the head has no measures.by_project in forward', 'the head has no measures.by_project in reversed']);
});

test('a line taken out of the thresholds, one twice, or one judging what the form does not declare, is red on its own line; the file read so is refused', () => {
    for (const [i, t] of lines.entries()) {
        const named = t.path !== undefined ? t.path.join('.') : `the items line "${t.items}"`;
        assert.deepEqual(form(verdictOf(small, small, lines.toSpliced(i, 1), true)), [`no line of the thresholds judges ${named}`], t.line);
        assert.deepEqual(form(verdictOf(small, small, [...lines, t], true)), [`2 lines of the thresholds judge ${named}`], t.line);
    }
    const stray: Threshold = { ...lines[0]!, line: 'a stray line', path: ['measures', 'project', 'b3_recall'] };
    assert.deepEqual(form(verdictOf(small, small, [...lines, stray], true)), ['the thresholds\' line "a stray line" judges measures.project.b3_recall, which the form does not declare']);
    assert.equal(MEASURES.length + ITEM_LINES.length, lines.length);
    // A line weakened is refused as one taken out: its direction, its unit, its threshold, its reason, each by the line's name.
    for (const [i, t] of lines.entries()) {
        const named = t.path !== undefined ? t.path.join('.') : `the items line "${t.items}"`;
        const swapped = t.worse === 'higher' ? 'lower' : 'higher';
        const weakened: Array<[Partial<Threshold>, string]> = [[{ worse: swapped }, `worse "${swapped}", not "${t.worse}"`],
            [{ points: !t.points }, `points ${!t.points}, not ${t.points}`], [{ threshold: Number.NaN }, 'no threshold of zero or more'], [{ reason: ' ' }, 'no reason']];
        for (const [change, said] of weakened) {
            assert.deepEqual(form(verdictOf(small, small, lines.toSpliced(i, 1, { ...t, ...change }), true)), [`the thresholds' line "${t.line}" judges ${named} with ${said}`], t.line);
        }
    }
    const dir = mkdtempSync(join(tmpdir(), 'identity-thresholds-'));
    try {
        const file = JSON.parse(readFileSync(join(import.meta.dirname, 'thresholds.json'), 'utf8')) as { lines: Threshold[] };
        writeFileSync(join(dir, 'thresholds.json'), JSON.stringify({ ...file, lines: file.lines.filter((l) => l.line !== 'split pairs') }));
        assert.throws(() => thresholds(join(dir, 'thresholds.json')), /refused: no line of the thresholds judges measures\.project\.pairs_split$/u);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a run on another corpus, or judged against a base not measured at its branch point on a clean tree, is red on its run\'s line', () => {
    assert.deepEqual(reds(verdictOf(base, { ...structuredClone(base), corpus: { sha256: '0'.repeat(64) } }, lines, true)), ['the corpus measured']);
    assert.deepEqual(reds(verdictOf(base, structuredClone(base), lines, false)), ['the base measured at the head\'s branch point, on a clean tree']);
    assert.deepEqual(reds(verdictOf(base, structuredClone(base), lines, null)), ['the base measured at the head\'s branch point, on a clean tree']);
    assert.equal(verdictOf({ orders: base.orders as Record<string, OrderReport> }, { orders: base.orders as Record<string, OrderReport> }, lines).lines.length, lines.length * 2);
});

/** Invented true mentions of one page, each [entity, start, end, kind]. */
const page = (...rows: Array<[string, number, number, Kind]>): Mention[] =>
    rows.map(([entity, start, end, kind]) => ({ project: 'p1', doc: 'd1', page: '1', start, end, entity, kind }));

/** The report of one page read back with `spans`, each [start, end, identity, type], in both orders alike. */
function pageReport(truth: readonly Mention[], spans: ReadonlyArray<readonly [number, number, string, string]>): Judged {
    const read = spans.map(([start, end, identity, type]) => ({ start, end, identity, type, key: `p1/d1/1/${start}` }));
    const pages = [{ project: 'p1', doc: 'd1', page: '1', spans: read }];
    const run: ProjectRun = { project: 'p1', group: 'N', order: 'forward', pages, questions: [],
        counts: { documents: 1, 'documents read': 1, pages: 1, 'pages read': 1, 'jobs left before the read': 0 }, lost: [],
        ms: { world: 0, ingest: 0, stages: 0, read: 0, questions: 0, model: 0 }, replay: replayOf(truth, pages, ['d1'], [null], null), step: null, generation: null };
    const o = orderReport(['p1'], truth, [], [run]);
    return { orders: { forward: o, reversed: structuredClone(o) } };
}

test('a mention under a tag of another type than its kind is an item of the report, and one newly so is red on its own line alone', () => {
    const truth = page(['a', 0, 4, 'PERSON'], ['b', 10, 14, 'PERSON'], ['b', 20, 24, 'PERSON'], ['c', 30, 34, 'LOCATION']);
    const id = (c: string) => c.repeat(16);
    // The identity names no type: the type is the one identity.ts files it under, carried apart.
    const reportOf = (types: readonly string[]): Judged => pageReport(truth, truth.map((m, i) => [m.start, m.end, id(m.entity), types[i]!] as const));
    const right = reportOf(['PERSON', 'PERSON', 'PERSON', 'LOCATION']);
    const wrong = reportOf(['ORGANIZATION', 'PERSON', 'PERSON', 'LOCATION']);
    assert.deepEqual([right.orders.forward!.items.mistyped, wrong.orders.forward!.items.mistyped], [[], [0]]);
    assert.deepEqual(reds(verdictOf(right, wrong, lines)), ['mentions newly under a tag of another type', 'mentions newly under a tag of another type']);
    assert.ok(verdictOf(wrong, structuredClone(wrong), lines).green);
});

// @lesson -- red with a mention's other span left out of the report's persons (report.ts, beside): bob, beside her surname, merged nowhere.
test('@lesson a mention read as two spans, its second newly under another person\'s identity, is red on the persons\' lines, no mention measured anew', () => {
    const truth = page(['bob', 0, 10, 'PERSON'], ['alexandra', 29, 53, 'PERSON']);
    const report = (second: string): Judged => pageReport(truth, [[0, 10, 'b'.repeat(16), 'PERSON'], [29, 38, 'a'.repeat(16), 'PERSON'], [47, 53, second.repeat(16), 'PERSON']]);
    const merged = ['persons in a merged identity', 'persons merged at any step', 'persons newly merged at a step', 'entity pairs with a person merged at the last step',
        'entity pairs with a person merged at any step', 'entity pairs with a person newly merged at a step'];
    assert.deepEqual(reds(verdictOf(report('m'), report('b'), lines)), [...merged, ...merged]);
    assert.ok(verdictOf(report('m'), report('a'), lines).green, 'her surname under her own identity');
});

test('@lesson a pair of mentions newly under one identity with a span of several entities is red on its own line, though no measure holds the span\'s mentions', () => {
    // b and c under one span s; e and f under another, t: their mentions are measured nowhere. g and h no span covers in the base.
    const truth = page(['a', 0, 4, 'PERSON'], ['b', 10, 14, 'PERSON'], ['c', 14, 18, 'PERSON'], ['d', 30, 34, 'ORGANIZATION'],
        ['e', 40, 44, 'ORGANIZATION'], ['f', 44, 48, 'ORGANIZATION'], ['g', 60, 64, 'PERSON'], ['h', 70, 74, 'PERSON']);
    const span = (start: number, end: number, identity: string) => [start, end, identity, truth.find((m) => m.start === start)!.kind] as const;
    const base = [span(0, 4, 'x'), span(10, 18, 's'), span(30, 34, 'y'), span(40, 48, 't')];
    const report = (change: Record<number, string>, more: ReadonlyArray<readonly [number, number, string, string]> = []) =>
        pageReport(truth, [...base.map(([start, end, identity, type]) => [start, end, change[start] ?? identity, type] as const), ...more]);
    const line = 'pairs of mentions newly under one identity with a span of several entities';
    const counted = (head: Judged, from = report({})) => verdictOf(from, head, lines).lines.filter((l) => l.line === line).map((l) => l.head);
    // A measured person joined to the identity of a span over two persons: the span's pairs, and a person merged, beside the span's entities.
    const merged = [line, 'persons in a merged identity', 'persons merged at any step', 'persons newly merged at a step', 'entity pairs with a person merged at the last step',
        'entity pairs with a person merged at any step', 'entity pairs with a person newly merged at a step'];
    assert.deepEqual(reds(verdictOf(report({}), report({ 0: 's' }), lines)), [...merged, ...merged], 'a measured mention joined to a span\'s identity');
    assert.deepEqual(counted(report({ 0: 's' })), [2, 2], 'a with b, and a with c');
    assert.deepEqual(reds(verdictOf(report({}), report({ 40: 's' }), lines)), [line, line], 'two spans of several entities joined');
    assert.deepEqual(counted(report({ 40: 's' })), [4, 4]);
    assert.deepEqual(counted(report({}, [span(60, 64, 's'), span(70, 74, 's')])), [4, 4], 'two mentions the base did not measure, each joined to the span');
    // A span newly over two mentions the base held in neither list joins them, each kept apart in the base from every other.
    const newSpan = ['mentions newly under a span of several entities', 'mentions under a span of several entities'];
    assert.deepEqual(reds(verdictOf(report({}), report({}, [span(60, 74, 'u')]), lines)), [line, ...newSpan, line, ...newSpan]);
    // Two measured mentions joined are the pairs' lines'; the span's own pairs, under another id or already joined in the base, are no join.
    const measured = reds(verdictOf(report({}), report({ 30: 'x' }), lines));
    assert.ok(measured.includes('pairs of mentions newly under one identity') && !measured.includes(line), measured.join('; '));
    assert.ok(verdictOf(report({}), report({ 10: 'r' }), lines).green, 'the span under another id');
    assert.ok(verdictOf(report({ 0: 's' }), report({ 0: 's' }), lines).green, 'a join the base held');
});

test('@lesson a person split through a mention the base did not measure is red on its own line, though another person\'s gain nets every share', () => {
    // a's third mention, m2, no span covers in the base; b is split in the base; o is an organization; c's mentions the base never measured.
    const truth = page(['a', 0, 4, 'PERSON'], ['a', 10, 14, 'PERSON'], ['a', 20, 24, 'PERSON'], ['b', 30, 34, 'PERSON'], ['b', 40, 44, 'PERSON'],
        ['b', 50, 54, 'PERSON'], ['o', 60, 64, 'ORGANIZATION'], ['o', 70, 74, 'ORGANIZATION'], ['o', 80, 84, 'ORGANIZATION'], ['c', 90, 94, 'PERSON'], ['c', 100, 104, 'PERSON']);
    const at = (identities: Record<number, string>) => pageReport(truth, Object.entries(identities)
        .map(([start, identity]) => [Number(start), Number(start) + 4, identity, truth.find((m) => m.start === Number(start))!.kind] as const));
    const base = { 0: 'x', 10: 'x', 30: 'y', 40: 'z', 50: 'z', 60: 'p', 70: 'p' };
    const line = 'identities of a person only its mentions the base did not measure carry';
    // a split through m2 as b is made whole: every share and the split pairs as they were, the pairs both runs measured not parted.
    assert.deepEqual(reds(verdictOf(at(base), at({ ...base, 20: 'w', 40: 'y', 50: 'y' }), lines)), [line, line]);
    assert.ok(verdictOf(at(base), at({ ...base, 20: 'x' }), lines).green, 'm2 under its person\'s identity');
    // A person none of whose mentions the base measured is split by its second identity, not its first.
    assert.ok(reds(verdictOf(at(base), at({ ...base, 90: 'u', 100: 'v' }), lines)).includes(line), 'c under two identities');
    assert.ok(verdictOf(at(base), at({ ...base, 90: 'u', 100: 'u' }), lines).green, 'c under one');
    // An organization's split is its share's, judged within the noise of two annotations.
    assert.ok(!reds(verdictOf(at(base), at({ ...base, 80: 'q' }), lines)).includes(line), 'o under a new identity');
});

test('every line of the thresholds names a measure the report holds, or its items, a direction and its reason; the hard reds stand at zero', () => {
    for (const t of lines) {
        assert.ok((t.path === undefined) !== (t.items === undefined), t.line);
        if (t.path !== undefined) {
            let v: unknown = base.orders.forward;
            for (const key of t.path) v = (v as Record<string, unknown>)[key];
            assert.ok(typeof v === 'number' || v === null, t.line);
        }
        assert.ok(t.worse === 'higher' || t.worse === 'lower', t.line);
        assert.ok(t.reason.length > 20, t.line);
    }
    const zero = ['pages read', 'documents read', 'persons in a merged identity', 'question names that reach their entity', 'pages read in the base, lost',
        'pairs of mentions with a person newly under one identity', 'pairs of a person\'s mentions newly apart', 'question names reaching their entity in the base, lost',
        'question names reaching less of their entity', 'pairs of mentions newly under one identity with a span of several entities',
        'identities of a person only its mentions the base did not measure carry'];
    for (const name of zero) assert.equal(lines.find((l) => l.line === name)?.threshold, 0, name);
});
