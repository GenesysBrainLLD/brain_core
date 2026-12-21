import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { escapeLiterals } from '../../packages/gbtag/src/index.ts';
import { closedRead } from '../../services/masker/src/testing/detection/closedRead.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { CORPUS_SEED, corpusDocuments, goldLike, literalTexts, textsOf } from './sets.ts';
import { heldOutPart, namedSets, namedTexts, ownFolder, type SetReader } from './run.ts';

test('each part of the detection set is read from its own file: the held-out part holds 144 cases of its own, none of the dev part\'s', (t) => {
    const dev = goldLike('detection-dev');
    const heldOut = closedRead(t, () => goldLike('detection-held-out'));
    if (heldOut === null) return;
    assert.equal(dev.file, 'services/masker/src/testing/detection/dev.json');
    assert.equal(heldOut.file, 'services/masker/src/testing/detection/held-out.json');
    assert.deepEqual([dev.cases.length, heldOut.cases.length], [144, 144]);
    const ids = new Set(dev.cases.map((c) => c.id));
    assert.equal(heldOut.cases.filter((c) => ids.has(c.id)).length, 0);
    assert.notEqual(dev.sha256, heldOut.sha256);
});

test('the corpus is the one at the seed its suites read, and the gold set is its 345 cases', () => {
    assert.equal(CORPUS_SEED, 'h1-corpus-v1');
    assert.equal(corpusDocuments().length, 878);
    assert.equal(goldLike('gold').cases.length, 345);
    assert.equal(textsOf('gold').every((t) => t.text === t.gold.text), true);
});

test('every text of the literals set reaches the escape: the escape rewrites it, and its file is ASCII', () => {
    const texts = literalTexts();
    assert.ok(texts.length >= 8);
    for (const t of texts) {
        assert.notEqual(escapeLiterals(t.text), t.text, `${t.id}: the escape changes nothing in it`);
        assert.ok(t.gold.entities.length > 0, `${t.id}: an entity beside the literal`);
    }
    assert.ok(readFileSync(join(import.meta.dirname, 'literals.json')).every((b) => b < 0x80));
});

// @lesson -- red with a command's sets read by default, a set read that no --set names, the held-out part's ids read where it is not named,
// or a measure written into another run's folder (run.ts, namedSets, namedTexts, heldOutPart, ownFolder): a run of no sets named opening
// the detection set's closed part, or one run's results counted with another's.
test('@lesson a command reads the sets named alone, each once: none by default, the held-out part only where named; a name of no set refused before anything is read; a measure and a tables\' measure each write into a folder of its own', () => {
    const read: string[] = [];
    const reader: SetReader = { texts: (set) => { read.push(set); return []; }, heldOut: () => null };
    const options = (...sets: string[]) => new Map(sets.length === 0 ? [] : [['set', sets]]);
    assert.throws(() => namedSets(options(), []), /none is read by default/u);
    assert.throws(() => namedSets(options('gold', 'held-out'), []), /held-out is no set/u);
    assert.deepEqual([...namedTexts(namedSets(options('gold', 'classes', 'gold'), []), reader).keys()], ['gold', 'classes']);
    assert.deepEqual(read, ['gold', 'classes'], 'the named sets alone, each once');
    read.length = 0;
    namedTexts(namedSets(options('lot', 'tables'), ['lot', 'tables']), reader);
    assert.deepEqual(read, [], 'a lot and its tables read by their own commands, no set');
    namedTexts(namedSets(options('detection-dev', 'detection-held-out'), []), reader);
    assert.deepEqual(read, ['detection-dev', 'detection-held-out'], 'the held-out part where named');
    assert.equal(heldOutPart(['gold', 'detection-dev', 'classes', 'literals', 'corpus']), null, 'its ids read only where it is named');
    const folder = mkdtempSync(join(tmpdir(), 'gb-run-'));
    try {
        assert.doesNotThrow(() => ownFolder(folder), 'the control: a new folder');
        mkdirSync(join(folder, 'maskings'));
        writeFileSync(join(folder, 'maskings', 'gold.jsonl'), '{}\n');
        assert.throws(() => ownFolder(folder), /holds another run's maskings/u);
        assert.doesNotThrow(() => ownFolder(folder, 'tables'), 'the control: no tables yet');
        writeFileSync(join(folder, 'tables.jsonl'), '');
        assert.throws(() => ownFolder(folder, 'tables'), /holds another run's tables/u);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});
