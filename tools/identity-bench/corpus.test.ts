// The corpus's folder read as its procedure lays it out, on a folder invented here: one side of the split alone, the development's by
// default, a project of the other side never opened and one named on both refused, a test run judged against no base; a family's
// documents in their numbers' order, a source's items each a document, the pages rebuilt from the views the annotators read, and a
// view whose lines stand elsewhere than its map says refused. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProject, readTruth, sideOf, sideProjects } from './corpus.ts';

/** A view of pages as the procedure writes it, each page opened by its header line, every line numbered, and its map. */
function view(dir: string, stem: string, pages: ReadonlyArray<[string, readonly string[]]>): void {
    const lines: string[] = [];
    const map: Array<{ line: number; page: string; start: number | null; end: number | null }> = [];
    for (const [label, texts] of pages) {
        lines.push(`=== page ${label} ===`);
        map.push({ line: lines.length, page: label, start: null, end: null });
        let at = 0;
        for (const t of texts) {
            lines.push(t);
            map.push({ line: lines.length, page: label, start: at, end: at + t.length });
            at += t.length + 1;
        }
    }
    writeFileSync(join(dir, `${stem}.view.txt`), lines.map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join('\n'));
    writeFileSync(join(dir, `${stem}.map.json`), JSON.stringify(map));
}

function corpus(t: { after: (f: () => void) => void }): string {
    const root = mkdtempSync(join(tmpdir(), 'identity-corpus-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(join(root, 'SPLIT.json'), JSON.stringify({ dev: ['F1', 'S1', 'K1'], test: ['T1'] }));
    writeFileSync(join(root, 'units.json'), JSON.stringify({ N: { F1: {}, T1: {} }, G2a: { S1: {} }, G2b: { K1: {} } }));
    for (const p of ['F1', 'S1', 'K1', 'T1']) mkdirSync(join(root, 'views', p), { recursive: true });
    for (const n of [1, 2, 10]) view(join(root, 'views', 'F1'), `F1-d${n}`, [['1', [`Minutes ${n}.`, ' Tara Penhale chaired.']]]);
    view(join(root, 'views', 'T1'), 'T1-d1', [['1', ['A closed page.']]]);
    view(join(root, 'views', 'S1'), 'S1', [['3', ['A page.']], ['7', ['Another page.', 'Its second line.']]]);
    view(join(root, 'views', 'K1'), 'K1', [['12', ['An item.']], ['40', ['A later item.']]]);
    writeFileSync(join(root, 'views', 'F1', 'questions.view.txt'), '   1| Who chaired?\n   2| When?');
    writeFileSync(join(root, 'views', 'F1', 'questions.map.json'), JSON.stringify([{ line: 1, qid: 'q1' }, { line: 2, qid: 'q2' }]));
    mkdirSync(join(root, 'truth', 'A'), { recursive: true });
    writeFileSync(join(root, 'truth', 'A', 'K1.mentions.jsonl'), `${JSON.stringify({ project: 'K1', doc: 'K1', page: 40, start: 2, end: 7, entity: 'k1-1', kind: 'ORGANIZATION', question: false })}\n`);
    return root;
}

/** The side a run asks for, or the message that refuses it. */
const sideRead = (named: string | undefined, base: string, record: string | null): string => {
    try {
        return sideOf(named, { base, record });
    } catch (error) {
        return (error as Error).message;
    }
};

test('the development side by default, its projects as the split names them, and a test project refused before anything of it is read', (t) => {
    const root = corpus(t);
    assert.equal(sideRead(undefined, join(root, 'base.json'), join(root, 'record.json')), 'dev');
    assert.deepEqual(sideProjects(root, 'dev'), ['F1', 'K1', 'S1']);
    assert.throws(() => readProject(root, 'T1', 'dev'), /^Error: T1: not a development project$/u);
});

// @lesson -- red with the side left unread (corpus.ts, sideProjects, readProject) or a test run let judge or record (sideOf): the test
// project refused or a development one read, a base or a record let through.
test('@lesson on the test side its projects are read and a development project refused; the run judged against no base, recording none', (t) => {
    const root = corpus(t);
    assert.equal(sideRead('test', 'none', null), 'test');
    assert.deepEqual(sideProjects(root, 'test'), ['T1']);
    assert.throws(() => readProject(root, 'F1', 'test'), /^Error: F1: not a test project$/u);
    assert.deepEqual(readProject(root, 'T1', 'test').documents, [{ id: 'T1-d1', pages: [{ label: '1', text: 'A closed page.' }] }]);
    // A base to judge it against, or a file to record one in: refused, by a message that names no project and no file.
    const refused = 'a run on the test side is judged against no base and records none: GB_IDENTITY_BASE=none, and no GB_IDENTITY_RECORD';
    assert.deepEqual([sideRead('test', join(root, 'base.json'), null), sideRead('test', 'none', join(root, 'base.json'))], [refused, refused]);
    assert.equal(sideRead('both', 'none', null), 'GB_IDENTITY_SIDE is dev or test');
});

// @lesson -- red with the overlap read on the development side alone (corpus.ts, sideProjects): a test run reads a project of both sides.
test('@lesson a project the split names on both sides is refused on either side before it is read, and so is a side the split does not name', (t) => {
    const root = corpus(t);
    writeFileSync(join(root, 'SPLIT.json'), JSON.stringify({ dev: ['F1', 'T1'], test: ['T1'] }));
    for (const side of ['dev', 'test'] as const) {
        assert.throws(() => sideProjects(root, side), /^Error: the split names a project on both sides$/u, side);
        assert.throws(() => readProject(root, 'T1', side), /^Error: the split names a project on both sides$/u, side);
    }
    writeFileSync(join(root, 'SPLIT.json'), JSON.stringify({ dev: ['F1'] }));
    assert.throws(() => sideProjects(root, 'test'), /^Error: the split names no test projects$/u);
});

test('a family\'s documents in their numbers\' order, a document\'s pages from its view, its questions from theirs', (t) => {
    const p = readProject(corpus(t), 'F1', 'dev');
    assert.deepEqual(p.documents.map((d) => d.id), ['F1-d1', 'F1-d2', 'F1-d10']);
    assert.deepEqual(p.documents[2]!.pages, [{ label: '1', text: 'Minutes 10.\n Tara Penhale chaired.' }]);
    assert.deepEqual(p.questions, [{ id: 'q1', text: 'Who chaired?' }, { id: 'q2', text: 'When?' }]);
});

test('a single document\'s pages by their labels; a source\'s items each a document, its truth on the item', (t) => {
    const root = corpus(t);
    assert.deepEqual(readProject(root, 'S1', 'dev').documents, [{ id: 'S1', pages: [{ label: '3', text: 'A page.' }, { label: '7', text: 'Another page.\nIts second line.' }] }]);
    const k = readProject(root, 'K1', 'dev');
    assert.deepEqual(k.documents.map((d) => d.id), ['K1#12', 'K1#40']);
    assert.deepEqual(readTruth(root, 'A', k, false).map((m) => [m.doc, m.page, m.start, m.end]), [['K1#40', '40', 2, 7]]);
});

test('a view line that does not stand where its map says is refused: the truth\'s offsets would be on another text', (t) => {
    const root = corpus(t);
    writeFileSync(join(root, 'views', 'S1', 'S1.map.json'), JSON.stringify([{ line: 1, page: '3', start: null, end: null }, { line: 2, page: '3', start: 1, end: 8 }]));
    assert.throws(() => readProject(root, 'S1', 'dev'), /does not stand where its map says/u);
});

test('a document\'s view without its number, a truth row that says not whether it is a question\'s, or one off any page: refused', (t) => {
    const root = corpus(t);
    view(join(root, 'views', 'F1'), 'F1-dx', [['1', ['Minutes.']]]);
    assert.throws(() => readProject(root, 'F1', 'dev'), /not numbered/u);
    const k = readProject(root, 'K1', 'dev');
    writeFileSync(join(root, 'truth', 'A', 'K1.mentions.jsonl'), `${JSON.stringify({ project: 'K1', doc: 'K1', page: 40, start: 2, end: 7, entity: 'k1-1', kind: 'ORGANIZATION' })}\n`);
    assert.throws(() => readTruth(root, 'A', k, false), /says not whether/u);
    writeFileSync(join(root, 'truth', 'A', 'K1.mentions.jsonl'), `${JSON.stringify({ project: 'K1', doc: 'K1', page: 41, start: 2, end: 7, entity: 'k1-1', kind: 'ORGANIZATION', question: false })}\n`);
    assert.throws(() => readTruth(root, 'A', k, false), /on no page/u);
    writeFileSync(join(root, 'truth', 'A', 'K1.mentions.jsonl'), `${JSON.stringify({ project: 'K1', doc: 'K1', page: 40, start: 2, end: 99, entity: 'k1-1', kind: 'ORGANIZATION', question: false })}\n`);
    assert.throws(() => readTruth(root, 'A', k, false), /past its text/u);
});

test('a group units.json keys that the bench does not know is refused before any project is read, by a message that names none', (t) => {
    const root = corpus(t);
    writeFileSync(join(root, 'units.json'), JSON.stringify({ N: { F1: {}, T1: {} }, 'G2a, its name a word': { S1: {} }, G2b: { K1: {} } }));
    assert.throws(() => readProject(root, 'F1', 'dev'), /^Error: units\.json keys a group the bench does not know$/u);
});
