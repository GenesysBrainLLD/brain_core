import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLASSES, CLASSES_DIR, LAYOUTS, readClassFile, readClassFiles } from './cases.ts';
import { detectAll } from '../../services/masker/src/detectors/index.ts';
import { WINDOW_PLAN } from '../../services/masker/src/ner/model.ts';

const GUIDE = join(import.meta.dirname, '..', '..', 'docs', 'guide');
/** The bold titles of the limits' items, read across their lines, a closing period or colon left out: a class whose matter is a limit names it. */
const LIMITS = new Set([...readFileSync(join(GUIDE, 'limits.md'), 'utf8').matchAll(/^- \*\*([^*]+?)\*\*/gm)]
    .map((m) => m[1]!.replace(/\s+/g, ' ').replace(/[.:]$/, '')));
/** The headings of the masking's page: a class whose matter the masker reads names the section that says so. */
const SECTIONS = new Set([...readFileSync(join(GUIDE, 'masking.md'), 'utf8').matchAll(/^#{2,4} (.+)$/gm)].map((m) => m[1]!));
/** Whether a class file's `row` names a limit of docs/guide/limits.md or a section of docs/guide/masking.md, by its whole title. */
const named = (row: string): boolean => LIMITS.has(row) || SECTIONS.has(row);

/** A class file of one case, its parts given, every other layout declared not applicable. */
const fileOf = (layout: string, parts: unknown[], over: Record<string, unknown> = {}) => ({
    class: 'inkwell', row: 'r',
    notApplicable: Object.fromEntries(LAYOUTS.filter((l) => l !== layout).map((l) => [l, 'not in this test'])),
    cases: [{ id: 'a-case', layout, parts }],
    ...over,
});

test('every class file is ASCII, reads whole, names a limit of the guide or a section of its masking page, and holds a case of every layout or says why not', () => {
    const names = readdirSync(CLASSES_DIR).filter((f) => f.endsWith('.json')).sort();
    assert.ok(names.length > 0, 'the class files are there');
    for (const name of names) {
        const bytes = readFileSync(join(CLASSES_DIR, name));
        assert.ok(bytes.every((b) => b < 0x80 && (b >= 0x20 || b === 0x0a)), `${name} is ASCII, every other character a JSON escape`);
    }
    const files = readClassFiles();
    assert.deepEqual(files.map((f) => `${f.class}.json`).sort(), names, 'every file read, one file a class');
    for (const file of files) {
        assert.ok(named(file.row), `${file.class}: its row, ${JSON.stringify(file.row)}, is a limit's title in docs/guide/limits.md or a heading of docs/guide/masking.md`);
    }
    for (const file of files) assert.ok((CLASSES as readonly string[]).includes(file.class));
});

// @lesson -- red where the check takes a title no page holds, a part of one or one with its closing period, or reads one of the two pages
// no more: a class's row is the limit of the guide it measures, or the section of the masking's page that says the masker reads it.
test('@lesson a class file\'s row names a limit of the guide or a section of its masking page by its whole title, never a title no page holds', () => {
    assert.ok(named('The ingest\'s stages call their model from the core'), 'a limit, by its title without its closing period');
    assert.ok(named('What the masker hides'), 'a section of the masking page, by its heading');
    const twoLines = 'A key and its value written with a comma, a semicolon or a bar are read as a label and its value only where the key is a whole label and the value is the rest of its line';
    assert.ok(named(twoLines), 'a limit whose title runs over two lines');
    for (const nothing of ['A title no page holds', 'What the masker', 'The ingest\'s stages call their model', 'The ingest\'s stages call their model from the core.', '']) {
        assert.ok(!named(nothing), `no page holds ${JSON.stringify(nothing)}`);
    }
});

test('a case\'s offsets are its parts\': an entity, a control and a page each where the parts put them', () => {
    const read = readClassFile('inkwell.json', fileOf('page-edge', ['Pay ', { e: 'PERSON', t: 'Ada Lovelace', same: 'p1' }, ' in ', { c: 'May' }, { page: true }, { e: 'PERSON', t: 'Ms. Lovelace', same: 'p1' }, ' signed.']));
    assert.ok(!('problems' in read), JSON.stringify(read));
    const [first, second] = read.cases[0]!.pages;
    assert.equal(first!.text, 'Pay Ada Lovelace in May');
    assert.deepEqual(first!.entities, [{ start: 4, end: 16, type: 'PERSON', surface: 'Ada Lovelace', same: 'p1' }]);
    assert.deepEqual(first!.controls, [{ start: 20, end: 23, surface: 'May' }]);
    assert.equal(second!.text, 'Ms. Lovelace signed.');
    assert.deepEqual(second!.entities, [{ start: 0, end: 12, type: 'PERSON', surface: 'Ms. Lovelace', same: 'p1' }]);
});

test('a layout is held to the case\'s text: a case that names one its text does not hold is refused, and one that holds it is read', () => {
    const refused = (layout: string, parts: unknown[]) => {
        const read = readClassFile('inkwell.json', fileOf(layout, parts));
        return 'problems' in read ? read.problems.join('; ') : null;
    };
    const holds: ReadonlyArray<readonly [string, unknown[], unknown[]]> = [
        ['crlf', ['a\r\nb ', { e: 'PERSON', t: 'Ada' }], ['a\nb ', { e: 'PERSON', t: 'Ada' }]],
        ['tab', ['a\tb ', { e: 'PERSON', t: 'Ada' }], ['a b ', { e: 'PERSON', t: 'Ada' }]],
        ['nbsp', ['a\u00a0b ', { e: 'PERSON', t: 'Ada' }], ['a b ', { e: 'PERSON', t: 'Ada' }]],
        ['zero-width', ['a\u200bb ', { e: 'PERSON', t: 'Ada' }], ['a b ', { e: 'PERSON', t: 'Ada' }]],
        ['direction-mark', ['a\u200fb ', { e: 'PERSON', t: 'Ada' }], ['a b ', { e: 'PERSON', t: 'Ada' }]],
        ['fullwidth-digits', ['\uff11 ', { e: 'PERSON', t: 'Ada' }], ['1 ', { e: 'PERSON', t: 'Ada' }]],
        ['start', [{ e: 'PERSON', t: 'Ada' }, ' b'], ['b ', { e: 'PERSON', t: 'Ada' }, ' b']],
        ['end', ['b ', { e: 'PERSON', t: 'Ada' }], ['b ', { e: 'PERSON', t: 'Ada' }, '.']],
        ['page-edge', ['b ', { e: 'PERSON', t: 'Ada' }, { page: true }, 'c'], ['b ', { e: 'PERSON', t: 'Ada' }, '.', { page: true }, 'c']],
        // The name's space the window plan's first cut: as many words of five units as fill the width but one.
        ['window-edge', [`${'word '.repeat(WINDOW_PLAN.width / 5 - 1)}`, { e: 'PERSON', t: 'Ada Lovelace' }, ' and more words'], [`${'word '.repeat(100)}`, { e: 'PERSON', t: 'Ada Lovelace' }]],
    ];
    for (const [layout, good, bad] of holds) {
        assert.equal(refused(layout, good), null, `${layout} held`);
        assert.match(refused(layout, bad) ?? '', /does not hold its layout/, `${layout} not held`);
    }
});

test('a class file is refused for a part that is not one, an entity of no type, a layout with neither a case nor a reason, or an id used twice', () => {
    const problems = (raw: unknown) => {
        const read = readClassFile('inkwell.json', raw);
        return 'problems' in read ? read.problems.join('; ') : '';
    };
    assert.match(problems(fileOf('plain', [{ e: 'NAME', t: 'Ada' }])), /not a type of the masker/);
    assert.match(problems(fileOf('plain', [{ e: 'PERSON', t: '...' }])), /holds no letter or digit/);
    assert.match(problems(fileOf('plain', [{ x: 1 }])), /is not a part/);
    assert.match(problems(fileOf('plain', ['only text'])), /neither an entity nor a control/);
    assert.match(problems(fileOf('plain', [{ e: 'PERSON', t: 'Ada' }], { notApplicable: {} })), /no case of the layout crlf, and no reason/);
    assert.match(problems(fileOf('plain', [{ e: 'PERSON', t: 'Ada' }], { notApplicable: { ...fileOf('plain', []).notApplicable, plain: 'why' } })), /has cases and a reason/);
    assert.match(problems({ ...fileOf('plain', [{ e: 'PERSON', t: 'Ada' }]), cases: [{ id: 'x', layout: 'plain', parts: [{ e: 'PERSON', t: 'Ada' }] }, { id: 'x', layout: 'plain', parts: [{ e: 'PERSON', t: 'Ada' }] }] }), /an id already used/);
    assert.match(problems(fileOf('plain', [{ e: 'PERSON', t: 'Ada' }], { class: 'tier3-forms' })), /the file of class tier3-forms is tier3-forms\.json/);
});

test('@lesson the floor\'s values of the classes are read by the rules alone: each account, sort code, routing, social security, VAT number and card of their pages', () => {
    // With the tables' reader and the account and sort-code rules deleted, the real model would leave 15 of these values in clear -- sort
    // codes and accounts under their columns' headers --, which the rules read: the reader and the two rules stay for the floor. Of the 349,
    // the rules read 338 whole (202 without them); of the other eleven, two stand on a page whose sheet's header is on the page before
    // (csv-sheet-header-page-edge), and nine no rule reads: three taxpayers' numbers, two IBANs read out and four logins.
    let floor = 0;
    let read = 0;
    for (const file of readClassFiles()) {
        for (const c of file.cases) {
            for (const page of c.pages) {
                const spans = detectAll(page.text);
                for (const e of page.entities.filter((x) => x.type === 'IDENTIFIER' || x.type === 'CARD')) {
                    floor++;
                    let whole = true;
                    for (let i = e.start; i < e.end && whole; i++) {
                        if (/[\p{L}\p{N}]/u.test(page.text[i]!) && !spans.some((s) => s.start <= i && i < s.end)) whole = false;
                    }
                    if (whole) read++;
                }
            }
        }
    }
    assert.deepEqual([floor, read], [349, 338]);
});
