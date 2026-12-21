// The scorer, held to its yardstick's self-checks on the whole corpus (the gold against itself, nothing predicted, every
// span shifted by one character) and to every number of a small corpus written by hand; and to its strictness, each
// refusal red for its reason beside the same input, honest, scored.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentBuilder } from './builder.ts';
import { CorpusRefused, ENTITY_TYPES, corpusJsonl, parseJsonl, type CorpusDocument, type Refusal } from './corpus.ts';
import { generateCorpus } from './generate.ts';
import { parseArguments, score, scoreJson, type SplitScore } from './score.ts';

const corpus = generateCorpus('h1-corpus-v1');
const asRead = <T>(value: T): unknown[] => JSON.parse(JSON.stringify(value)) as unknown[];
const gold = asRead(corpus);
const spansOf = (d: CorpusDocument, shift = 0) => d.entities.map((e) => ({ start: e.start + shift, end: e.end + shift, type: e.type }));

test('the gold scored against itself: precision, recall and F1 of 1 for every type and criterion in both splits, no leak, every affix inside', () => {
    const s = score(gold, corpus.map((d) => ({ id: d.id, spans: spansOf(d) })));
    for (const split of ['dev', 'test'] as const) {
        const sp = s.splits[split] as SplitScore;
        assert.equal(sp.documents.scored, corpus.filter((d) => d.split === split).length);
        for (const type of [...ENTITY_TYPES, 'ALL']) {
            const t = sp.types[type];
            assert.ok(t.gold > 0, `${split} ${type} has gold`);
            for (const c of ['exact', 'core', 'overlap'] as const) {
                assert.deepEqual([t[c].precision, t[c].recall, t[c].f1, t[c].fp, t[c].fn], [1, 1, 1, 0, 0], `${split} ${type} ${c}`);
            }
            assert.equal(t.leaks.leaked, 0);
            assert.equal(t.leaks.coreLeaked, 0);
        }
        for (const byKind of Object.values(sp.affixes)) for (const a of Object.values(byKind)) assert.equal(a.inside, a.total);
        assert.equal(sp.spurious.predicted, 0);
    }
});

test('an empty prediction: recall 0 in every type, every entity leaked, precision undefined since nothing was predicted', () => {
    const s = score(gold, corpus.map((d) => ({ id: d.id, spans: [] })));
    for (const split of ['dev', 'test'] as const) {
        for (const type of [...ENTITY_TYPES, 'ALL']) {
            const t = (s.splits[split] as SplitScore).types[type];
            for (const c of ['exact', 'core', 'overlap'] as const) assert.deepEqual([t[c].recall, t[c].precision, t[c].f1], [0, null, 0], `${split} ${type}`);
            assert.equal(t.leaks.leaked, t.gold);
            assert.equal(t.leaks.coreLeaked, t.gold);
        }
    }
});

test('a prediction shifted by one character is no exact match anywhere, and still overlaps every entity', () => {
    const s = score(gold, corpus.map((d) => ({ id: d.id, spans: spansOf(d, 1) })));
    for (const split of ['dev', 'test'] as const) {
        const all = (s.splits[split] as SplitScore).types.ALL;
        assert.equal(all.exact.tp, 0);
        assert.equal(all.exact.fp, all.predicted);
        assert.equal(all.overlap.tp, all.gold);
        assert.ok(all.leaks.leaked > 0, 'the first letter of most entities is left out');
    }
});

// ---------------------------------------------------------------- a small corpus, every number by hand

function small(): CorpusDocument[] {
    const a = new DocumentBuilder();
    a.name('PERSON', [{ text: 'Dr.', role: 'title' }, { text: ' ', role: 'gap' }, { text: 'Alice Walker', role: 'core' }]);
    a.text(' met ');
    a.name('ORGANIZATION', [{ text: 'Acme', role: 'core' }, { text: ' ', role: 'gap' }, { text: 'Ltd', role: 'legal' }]);
    a.text(' in ');
    a.entity('LOCATION', 'Leeds');
    a.text(' on 3 May.\n');
    a.phenomenon('neg-date', 'title');
    const b = new DocumentBuilder();
    b.text('Call ');
    b.entity('PHONE', '020 7946 0001');
    b.text(' now.\n');
    const c = new DocumentBuilder();
    c.text('Write to ');
    c.entity('EMAIL', 'bo@example.com');
    c.text('.\n');
    return [a.build('a', 'test', 'k1'), b.build('b', 'test', 'k2'), c.build('c', 'dev', 'k1')];
}

/** Dr. Alice Walker met Acme Ltd in Leeds on 3 May. -- predicted without the title, the company exact, Leeds as a company, May as a person. */
function smallPredictions(): unknown[] {
    return [
        { id: 'a', spans: [{ start: 4, end: 16, type: 'PERSON' }, { start: 21, end: 29, type: 'ORGANIZATION' }, { start: 33, end: 38, type: 'ORGANIZATION' }, { start: 44, end: 47, type: 'PERSON' }] },
        { id: 'b', spans: [], failed: 'ner_timeout' },
        { id: 'c', spans: [{ start: 9, end: 23, type: 'EMAIL' }] },
    ];
}

test('a small corpus by hand: the three criteria, the leaks, the affixes, the spurious prediction of a document with a negative, the confusion and the failed document', () => {
    const docs = small();
    assert.equal(docs[0].text, 'Dr. Alice Walker met Acme Ltd in Leeds on 3 May.\n');
    const t = score(asRead(docs), smallPredictions(), { split: 'test' }).splits.test as SplitScore;
    assert.deepEqual(t.documents, { scored: 1, failed: 1 });
    const p = t.types.PERSON;
    assert.deepEqual([p.gold, p.predicted], [1, 2]);
    assert.deepEqual(p.exact, { tp: 0, fn: 1, fp: 2, precision: 0, recall: 0, f1: 0 });
    assert.deepEqual(p.core, { tp: 1, fn: 0, fp: 1, precision: 0.5, recall: 1, f1: 0.666667 });
    assert.deepEqual(p.overlap, { tp: 1, fn: 0, fp: 1, precision: 0.5, recall: 1, f1: 0.666667 });
    assert.deepEqual(p.leaks, { leaked: 1, rate: 1, coreLeaked: 0, coreRate: 0 }, 'the title is a leak, the bare name is covered');
    const o = t.types.ORGANIZATION;
    assert.deepEqual(o.exact, { tp: 1, fn: 0, fp: 1, precision: 0.5, recall: 1, f1: 0.666667 });
    const l = t.types.LOCATION;
    assert.deepEqual(l.overlap, { tp: 0, fn: 1, fp: 0, precision: null, recall: 0, f1: 0 });
    assert.equal(l.leaks.leaked, 0, 'covered by a span of another type: no leak');
    assert.equal(t.types.PHONE.gold, 0, 'the failed document counts in no number');
    assert.deepEqual(t.types.ALL.exact, { tp: 1, fn: 2, fp: 3, precision: 0.25, recall: 0.333333, f1: 0.285714 });
    assert.deepEqual(t.affixes.PERSON.title, { total: 1, found: 1, inside: 0, insideRate: 0, insideOfFoundRate: 0 });
    assert.deepEqual(t.affixes.ORGANIZATION.legal, { total: 1, found: 1, inside: 1, insideRate: 1, insideOfFoundRate: 1 });
    assert.deepEqual(t.spurious, { predicted: 1, byType: { PERSON: 1 }, byKind: { k1: 1 }, byNegative: { 'neg-date': { documents: 1, spurious: 1, byType: { PERSON: 1 } } } });
    assert.deepEqual(t.confusion, { PERSON: { PERSON: 1 }, ORGANIZATION: { ORGANIZATION: 1 }, LOCATION: { ORGANIZATION: 1 } });
    assert.deepEqual(t.kinds.k1.PERSON, { gold: 1, predicted: 2, exactTp: 0, overlapTp: 1, overlapFp: 1, leaked: 1, exactRecall: 0, overlapRecall: 1, overlapPrecision: 0.5, leakRate: 1 });
    assert.deepEqual(t.failed, { documents: 1, byReason: { ner_timeout: 1 }, entities: { PHONE: 1 } });
});

test('--types scores those types alone, with every predicted span still covering for the leaks', () => {
    const s = score(asRead(small()), smallPredictions(), { split: 'test', types: ['PERSON', 'LOCATION'] });
    const t = s.splits.test as SplitScore;
    assert.deepEqual(Object.keys(t.types).sort(), ['ALL', 'LOCATION', 'PERSON']);
    assert.deepEqual(Object.keys(t.affixes), ['PERSON']);
    assert.equal(t.types.LOCATION.leaks.leaked, 0, 'the ORGANIZATION span over Leeds still covers it');
    assert.equal(t.types.ALL.gold, 2);
    assert.equal(t.types.ALL.predicted, 2);
    assert.deepEqual(s.options, { split: 'test', types: ['PERSON', 'LOCATION'] });
});

test('a letter outside the BMP counts by both its halves, and no span may cut it', () => {
    const astral = String.fromCodePoint(0x1d400);
    const b = new DocumentBuilder();
    b.text('From ');
    b.entity('LOCATION', `${astral}xford`);
    b.text('.\n');
    const docs = asRead([b.build('u', 'test', 'k')]);
    assert.equal(score(docs, [{ id: 'u', spans: [{ start: 5, end: 12, type: 'LOCATION' }] }], { split: 'test' }).splits.test?.types.LOCATION.leaks.leaked, 0);
    assert.equal(score(docs, [{ id: 'u', spans: [{ start: 7, end: 12, type: 'LOCATION' }] }], { split: 'test' }).splits.test?.types.LOCATION.leaks.leaked, 1);
    assert.throws(() => score(docs, [{ id: 'u', spans: [{ start: 6, end: 12, type: 'LOCATION' }] }]), (e: unknown) => e instanceof CorpusRefused && e.reason === 'offset_out_of_range');
});

// ---------------------------------------------------------------- strictness

function refusedFor(reason: Refusal, run: () => unknown): void {
    assert.throws(run, (e: unknown) => e instanceof CorpusRefused && e.reason === reason, reason);
}

test('each refusal of a prediction is red for its own reason, beside the same input, honest, scored', () => {
    const docs = asRead(small());
    const honest = smallPredictions;
    assert.doesNotThrow(() => score(docs, honest()), 'the control');
    const withA = (spans: unknown[]): unknown[] => [{ id: 'a', spans }, ...honest().slice(1)];
    refusedFor('unknown_id', () => score(docs, [...honest(), { id: 'zzz', spans: [] }]));
    refusedFor('duplicate_id', () => score(docs, [...honest(), { id: 'c', spans: [] }]));
    refusedFor('missing_prediction', () => score(docs, honest().slice(1)));
    refusedFor('offset_out_of_range', () => score(docs, withA([{ start: 0, end: 999, type: 'PERSON' }])));
    refusedFor('offset_out_of_range', () => score(docs, withA([{ start: -1, end: 3, type: 'PERSON' }])));
    refusedFor('offset_out_of_range', () => score(docs, withA([{ start: 4, end: 4, type: 'PERSON' }])));
    refusedFor('malformed', () => score(docs, withA([{ start: 4.5, end: 9, type: 'PERSON' }])));
    refusedFor('overlapping_spans', () => score(docs, withA([{ start: 4, end: 16, type: 'PERSON' }, { start: 10, end: 20, type: 'PERSON' }])));
    refusedFor('overlapping_spans', () => score(docs, withA([{ start: 4, end: 16, type: 'PERSON' }, { start: 4, end: 16, type: 'PERSON' }])));
    refusedFor('unknown_type', () => score(docs, withA([{ start: 4, end: 16, type: 'NAME' }])));
    refusedFor('failed_with_spans', () => score(docs, [{ id: 'a', spans: [{ start: 4, end: 16, type: 'PERSON' }], failed: 'ner_refused' }, ...honest().slice(1)]));
    refusedFor('malformed', () => score(docs, [{ id: 'a', spans: [], extra: 1 }, ...honest().slice(1)]));
    refusedFor('malformed', () => score(docs, [{ id: 'a' }, ...honest().slice(1)]));
    refusedFor('malformed', () => score(docs, withA([{ start: 4, end: 16 }])));
    refusedFor('malformed', () => score(docs, [{ id: 'a', spans: [], failed: '' }, ...honest().slice(1)]));
    refusedFor('bad_option', () => score(docs, honest(), { types: ['NAME' as 'PERSON'] }));
    refusedFor('bad_option', () => score(docs, honest(), { split: 'train' as 'dev' }));
    refusedFor('bad_option', () => score(docs, honest(), { types: [] }));
});

test('the gold is read as strictly: a corpus damaged after it was frozen is refused, not measured against', () => {
    const docs = asRead(small()) as Record<string, unknown>[];
    const honest = smallPredictions();
    const damaged = (change: (d: Record<string, unknown>[]) => void): unknown[] => {
        const copy = JSON.parse(JSON.stringify(docs)) as Record<string, unknown>[];
        change(copy);
        return copy;
    };
    const entity = (d: Record<string, unknown>[], i: number): Record<string, unknown> => (d[0].entities as Record<string, unknown>[])[i];
    refusedFor('duplicate_id', () => score(damaged((d) => { d[1].id = 'a'; }), honest));
    refusedFor('overlapping_spans', () => score(damaged((d) => { entity(d, 1).start = 10; }), honest));
    refusedFor('malformed', () => score(damaged((d) => { entity(d, 0).affixes = [{ kind: 'legal', start: 0, end: 3 }]; }), honest));
    refusedFor('malformed', () => score(damaged((d) => { entity(d, 1).core = [21, 30]; }), honest));
    refusedFor('malformed', () => score(damaged((d) => { entity(d, 2).detail = 'iban'; }), honest));
    refusedFor('malformed', () => score(damaged((d) => { d[0].split = 'train'; }), honest));
    refusedFor('unknown_type', () => score(damaged((d) => { entity(d, 2).type = 'CITY'; }), honest));
    refusedFor('offset_out_of_range', () => score(damaged((d) => { entity(d, 2).end = 999; }), honest));
    assert.doesNotThrow(() => score(damaged(() => undefined), honest), 'the control');
});

test('JSONL is read strictly: a blank line, a last line without its newline, a line that is not JSON', () => {
    assert.deepEqual(parseJsonl('{"a":1}\n{"b":2}\n', 'x'), [{ a: 1 }, { b: 2 }]);
    assert.deepEqual(parseJsonl('', 'x'), []);
    refusedFor('malformed', () => parseJsonl('{"a":1}\n\n{"b":2}\n', 'x'));
    refusedFor('malformed', () => parseJsonl('{"a":1}', 'x'));
    refusedFor('malformed', () => parseJsonl('{"a":1}\n{b}\n', 'x'));
});

test('the same score is the same text, its keys sorted at every level', () => {
    const preds = corpus.map((d) => ({ id: d.id, spans: spansOf(d).filter((_, i) => i % 3 !== 0) }));
    const first = scoreJson(score(gold, preds));
    assert.equal(scoreJson(score(gold, preds)), first);
    const sorted = (v: unknown): boolean => {
        if (Array.isArray(v)) return v.every(sorted);
        if (typeof v !== 'object' || v === null) return true;
        const keys = Object.keys(v);
        return keys.every((k, i) => i === 0 || keys[i - 1] < k) && Object.values(v).every(sorted);
    };
    assert.ok(sorted(JSON.parse(first)));
});

test('the command line: two files and --types and --split once each, anything else refused; the script prints the score, and exits 2 on a refused input', () => {
    assert.deepEqual(parseArguments(['g', 'p', '--types', 'PERSON,ORGANIZATION', '--split', 'test']),
        { gold: 'g', predictions: 'p', options: { types: ['PERSON', 'ORGANIZATION'], split: 'test' } });
    for (const bad of [['g'], ['g', 'p', 'q'], ['g', 'p', '--split'], ['g', 'p', '--split', 'x'], ['g', 'p', '--types', 'PERSON,NAME'],
        ['g', 'p', '--types', 'PERSON', '--types', 'EMAIL'], ['g', 'p', '--verbose'], ['g', 'p', '--types', 'PERSON,PERSON']]) {
        refusedFor('bad_option', () => parseArguments(bad));
    }
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'corpus-score-')));
    try {
        const g = join(dir, 'gold.jsonl');
        const ok = join(dir, 'ok.jsonl');
        const bad = join(dir, 'bad.jsonl');
        writeFileSync(g, corpusJsonl(small()));
        writeFileSync(ok, smallPredictions().map((p) => `${JSON.stringify(p)}\n`).join(''));
        writeFileSync(bad, [...smallPredictions(), { id: 'zzz', spans: [] }].map((p) => `${JSON.stringify(p)}\n`).join(''));
        const script = join(import.meta.dirname, 'score.ts');
        const good = spawnSync(process.execPath, [script, g, ok, '--split', 'test'], { encoding: 'utf8', timeout: 60_000 });
        assert.equal(good.status, 0, good.stderr);
        assert.equal(good.stdout, scoreJson(score(asRead(small()), smallPredictions(), { split: 'test' })));
        const refused = spawnSync(process.execPath, [script, g, bad], { encoding: 'utf8', timeout: 60_000 });
        assert.equal(refused.status, 2);
        assert.match(refused.stderr, /^score: refused, unknown_id: /);
        assert.equal(refused.stdout, '');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
