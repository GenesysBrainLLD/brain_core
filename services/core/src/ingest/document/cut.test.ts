// The first stage's cut (cut.ts): a version's masked pages into passages, the census of their tables' lines, and the forms written
// as one, on invented pages; a page's passages its masked text in order, so that a passage finds its write's occurrences of a tag.
// And the fingerprint's recipe (fingerprint.ts), byte for byte.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CELL_SEPARATOR, MOST_STRETCH_UNITS, MOST_STRETCH_WORDS, unitsOf, wordsOf } from '../../../../../packages/masker-wire/src/index.ts';
import { MAX_LINE_CELLS, PASSAGE_UNITS, TABLE_UNITS, cutPages, placesOf, seamOf, writtenAsOne, type MaskedPage, type PlacedPassage } from './cut.ts';
import { insideAWord, parseTags, TIER12_TYPES } from '../../../../../packages/gbtag/src/index.ts';
import { codePoints } from './derived.ts';
import { sourceFingerprint } from './fingerprint.ts';

const NS = '0123456789abcdef';
const ACME = '[ORGANIZATION_00000000000000a1]';
const ACME_SHORT = '[ORGANIZATION_00000000000000a2]';
const OSLO = '[LOCATION_00000000000000b1]';
const AVERY = '[PERSON_00000000000000c1]';
const SUM = '[AMOUNT_00000000000000d1_1]';
const page = (n: number, text: string): MaskedPage => ({ page: n, text, tier3Ns: NS });

/** A seeded source of draws, each an integer below `n`: the pages a lesson generates, the same at every run. */
function draws(seed: string): (n: number) => number {
    let state = createHash('sha256').update(seed).digest().readUInt32BE(0);
    return (n) => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
        return ((t ^ (t >>> 14)) >>> 0) % n;
    };
}

test('prose is one passage per run, a table one per run of lines of cells, in the order of the pages', () => {
    const cut = cutPages([
        page(1, `The lease of the harbour warehouse.\n${ACME} keeps it in repair.\nItem | Amount\nRent | ${SUM}\nDeposit | 300`),
        page(2, `Signed in ${OSLO}.`),
    ]);
    assert.deepEqual(cut.passages.map((p) => [p.ordinal, p.page, p.isTable, p.text]), [
        [1, 1, false, `The lease of the harbour warehouse.\n${ACME} keeps it in repair.`],
        [2, 1, true, `Item | Amount\nRent | ${SUM}\nDeposit | 300`],
        [3, 2, false, `Signed in ${OSLO}.`],
    ]);
    assert.ok(cut.passages.every((p) => p.tier3Ns === NS));
});

test('every line of cells is a line of the census, two cells as much as many, numbered within its table, located in its passage', () => {
    const text = `Notes on the year.\nTotal assets | ${SUM}\nThe board met twice.\nRegion | Units | Share\nNorth | 12 | 40\nSouth | 18 | 60`;
    const cut = cutPages([page(3, text)]);
    const tables = cut.passages.filter((p) => p.isTable);
    assert.equal(tables.length, 2, 'a line of two cells among prose is a table of its own');
    assert.deepEqual(tables[0]!.lines.map((l) => [l.tableNo, l.lineNo, l.cells]), [[1, 1, ['Total assets', SUM]]]);
    assert.deepEqual(tables[1]!.lines.map((l) => [l.tableNo, l.lineNo, l.cells]), [
        [2, 1, ['Region', 'Units', 'Share']], [2, 2, ['North', '12', '40']], [2, 3, ['South', '18', '60']],
    ]);
    for (const passage of tables) {
        const points = [...passage.text];
        for (const line of passage.lines) assert.equal(points.slice(line.start, line.end).join(''), line.cells.join(CELL_SEPARATOR));
    }
});

test('a line\'s place is counted in code points, as the stores count characters, past a character of two UTF-16 units', () => {
    const cut = cutPages([page(1, 'Seal \u{1F512} | kept\nKey | lost')]);
    const [table] = cut.passages;
    assert.deepEqual(table!.lines.map((l) => [l.start, l.end]), [[0, 13], [14, 24]]);
    assert.equal(codePoints('Seal \u{1F512} | kept'), 13);
});

test('a run of prose past its bound is cut at a line\'s end, and a line past it at a space, never inside a tag', () => {
    const line = `${'word '.repeat(150)}${AVERY} ${'more '.repeat(150)}`.trim();
    const cut = cutPages([page(1, `${'A short opening line.\n'.repeat(3)}${line}`)]);
    for (const p of cut.passages) assert.ok(codePoints(p.text) <= PASSAGE_UNITS, `passage ${p.ordinal} holds ${codePoints(p.text)}`);
    assert.equal(cut.passages.map((p) => p.text).join(' ').replace(/\n/g, ' ').replace(/ +/g, ' '), `${'A short opening line. '.repeat(3)}${line}`);
    assert.equal(cut.passages.filter((p) => p.text.includes(AVERY)).length, 1, 'the tag is whole in one passage');
    const noSpace = `${'x'.repeat(PASSAGE_UNITS - 10)}${AVERY}${'y'.repeat(40)}`;
    const glued = cutPages([page(1, noSpace)]).passages;
    assert.ok(glued.some((p) => p.text.startsWith(AVERY)), 'with no space to cut at, the cut falls before the tag the bound is in');
    assert.ok(glued.every((p) => (p.text.match(/\[/g) ?? []).length === (p.text.match(/\]/g) ?? []).length));
});

test('a table past its bound is cut at a line\'s end into passages that keep its number, its lines numbered on', () => {
    const rows = Array.from({ length: 400 }, (_, i) => `Row ${i + 1} | ${'figure '.repeat(3).trim()} | ${i}`);
    const cut = cutPages([page(1, rows.join('\n'))]);
    assert.ok(cut.passages.length > 1);
    assert.ok(cut.passages.every((p) => p.isTable && codePoints(p.text) <= TABLE_UNITS));
    const lines = cut.passages.flatMap((p) => p.lines);
    assert.deepEqual(lines.map((l) => l.lineNo), rows.map((_, i) => i + 1));
    assert.ok(lines.every((l) => l.tableNo === 1));
});

test('a line of cells longer than a table\'s bound is a passage of its own, never cut into pieces that are no row', () => {
    const wide = Array.from({ length: 1_500 }, (_, i) => `c${i}`).join(CELL_SEPARATOR);
    const cut = cutPages([page(1, `Head | Line\n${wide}\nTail | Line`)]);
    assert.deepEqual(cut.passages.map((p) => p.lines.map((l) => l.lineNo)), [[1], [2], [3]]);
    const [, wideLine] = cut.passages.flatMap((p) => p.lines);
    assert.equal(wideLine!.cells.length, MAX_LINE_CELLS, 'a line of more cells keeps the rest in its last one');
    assert.equal(wideLine!.cells.at(-1), Array.from({ length: 1_500 - MAX_LINE_CELLS + 1 }, (_, i) => `c${i + MAX_LINE_CELLS - 1}`).join(CELL_SEPARATOR));
});

test('a blank line ends a run of prose; white space at a line\'s ends is trimmed; an empty page cuts to nothing', () => {
    const cut = cutPages([page(1, '  First paragraph.  \r\n\r\nSecond paragraph.\n'), page(2, ' \n\t\n'), page(3, '')]);
    assert.deepEqual(cut.passages.map((p) => p.text), ['First paragraph.', 'Second paragraph.']);
    assert.deepEqual(cutPages([]).passages, []);
});

test('a passage\'s tags are the strict Tier 1 and 2 tags its text names, each once in code-point order; a value\'s tag is none', () => {
    const [passage] = cutPages([page(1, `${OSLO} and ${ACME}, ${ACME} again, ${SUM}, [PERSON_00000000000000c] and [person_00000000000000c1]`)]).passages;
    assert.deepEqual(passage!.tags, [OSLO, ACME]);
});

test('the forms a text writes as one: a name\'s tag beside a tag of its type, or beside an acronym; nothing else', () => {
    const text = [
        `${ACME} (${ACME_SHORT}) leases the yard.`,
        `${ACME} (HWC) pays.`,
        `${ACME} ( ${ACME_SHORT} ) again.`,
        `${ACME} (${OSLO}) is another kind of thing.`,
        `${ACME} (Oslo) is a word, not an acronym.`,
        `${ACME} (2026) is a year.`,
        `${AVERY} (CEO) is read as a short form: an acronym in brackets.`,
        `${SUM} (USD) is no name.`,
    ].join('\n');
    assert.deepEqual(writtenAsOne(text), [
        { longForm: ACME, shortForm: ACME_SHORT }, { longForm: ACME, shortForm: 'HWC' }, { longForm: AVERY, shortForm: 'CEO' },
    ]);
    const cut = cutPages([page(1, `${ACME} (HWC) leases the yard.`), page(2, `${ACME} (HWC) pays the rent.`)]);
    assert.deepEqual(cut.forms, [{ longForm: ACME, shortForm: 'HWC' }], 'each pair once in a version');
});

test('the cut is deterministic: the same pages give the same passages, and the same fingerprint', () => {
    const pages = [page(1, `Clause one.\n${ACME} | ${SUM}\nClause two.`), page(2, `Clause three by ${AVERY}.`)];
    assert.deepEqual(cutPages(pages), cutPages(pages.map((p) => ({ ...p }))));
    assert.equal(sourceFingerprint(cutPages(pages).passages), sourceFingerprint(cutPages(pages).passages));
});

test('the fingerprint is the SHA-256 of its recipe, in ascending ordinal, whatever order it is handed the passages in', () => {
    const passages = [
        { ordinal: 2, page: 1, isTable: true, text: 'A | B' },
        { ordinal: 1, page: 1, isTable: false, text: 'Tab\there, line\nthere, \u{1F512}.' },
    ];
    const recipe = '1\t1\tf\t24\tTab\there, line\nthere, \u{1F512}.\n2\t1\tt\t5\tA | B\n';
    assert.equal(sourceFingerprint(passages), createHash('sha256').update(recipe, 'utf8').digest('hex'));
    assert.equal(sourceFingerprint([]), createHash('sha256').update('', 'utf8').digest('hex'));
    assert.notEqual(sourceFingerprint([{ ...passages[1]!, page: 2 }, passages[0]!]), sourceFingerprint(passages), 'a page moved changes it');
    assert.notEqual(sourceFingerprint([{ ...passages[1]!, isTable: true }, passages[0]!]), sourceFingerprint(passages), 'a kind changed changes it');
});

// @lesson -- red with a line of no space cut at its bound (cut.ts, piecesOf): a word cut in two is a passage's last word and another's
// first, two words no phrase of the page shows, which the page's entries, the passage's MAC as a source, refuse (derived.mask).
test('@lesson a line past its bound with no space to cut at is cut where a word ends, never inside one; a word longer than the bound is a passage of its own', () => {
    const word = (n: number) => 'w'.repeat(n);
    for (const line of [`${word(PASSAGE_UNITS - 10)}.${word(40)}`, `${word(30)}-${word(PASSAGE_UNITS)}-${word(30)}`, `${'語'.repeat(PASSAGE_UNITS + 300)}`, `${word(PASSAGE_UNITS + 5)}`]) {
        const passages = cutPages([page(1, line)]).passages.map((p) => p.text);
        assert.equal(passages.join(''), line, 'the line whole, in its order');
        for (let i = 1; i < passages.length; i++) {
            assert.ok(!insideAWord([...passages[i - 1]!].at(-1), [...passages[i]!][0]), `no word cut in two: ${passages[i - 1]!.slice(-5)}|${passages[i]!.slice(0, 5)}`);
        }
    }
    assert.deepEqual(cutPages([page(1, `${word(PASSAGE_UNITS - 10)}.${word(40)}`)]).passages.map((p) => codePoints(p.text)), [PASSAGE_UNITS - 9, 40], 'cut after the stop');
    assert.deepEqual(cutPages([page(1, word(PASSAGE_UNITS + 5))]).passages.map((p) => codePoints(p.text)), [PASSAGE_UNITS + 5], 'one word, one passage past the bound');
});

// @lesson -- a tag's occurrence in its write's registry is read from a passage alone: the write it names, and how many times the
// tag stands in that write's passages before it.
test('@lesson a page\'s passages are its masked text in order, blank space aside: an occurrence\'s ordinal in its write is its ordinal in its passage after the write\'s passages before it, and the write\'s passages hold its tags; over generated pages', () => {
    const r = draws('a page\'s passages and its registry');
    const ids = Array.from({ length: 12 }, (_, k) => (k * 2654435761 % 2 ** 32).toString(16).padStart(8, '0').repeat(2));
    const tag = () => `[${TIER12_TYPES[r(TIER12_TYPES.length)]}_${ids[r(ids.length)]}]`;
    const WORDS = ['lease', 'Harbour', 'paid', 'café', 'Øresund', '\u{1D400}lpha', 'net', 'of', 'the', 'résumé', 'rent', '2026'];
    // A token of prose: a word, a tag alone or glued to a word, two tags, a Tier 3 tag, a card, a value redacted, a literal escaped, a user's bracket.
    const token = (): string => [() => WORDS[r(WORDS.length)]!, tag, () => `${WORDS[r(WORDS.length)]}${tag()}`, () => `${tag()}'s`, () => `${tag()}${tag()}`,
        () => `[AMOUNT_${ids[r(ids.length)]}_${1 + r(9)}]`, () => '[CARD_*4242]', () => '[REDACTED]', () => `⟦PERSON_${ids[0]}]`, () => `[${tag()}]`][r(10)]!();
    const prose = (units: number, spaced: boolean): string => {
        let line = '';
        while ([...line].length < units) line += token() + (spaced || r(8) === 0 ? ' ' : '');
        return line.trim();
    };
    const row = () => Array.from({ length: 2 + r(4) }, () => prose(4 + r(30), true)).join(' | ');
    const blank = () => ['', '  ', '\t', ' '][r(4)]!;
    const page = (): string => {
        const lines: string[] = [];
        for (let block = 0; block < 3 + r(6); block++) {
            const kind = r(6);
            if (kind === 0) lines.push(prose(1_150 + r(4_000), r(3) > 0));
            else if (kind === 1) for (let k = 0; k < 40 + r(260); k++) lines.push(row());
            else if (kind === 2) lines.push(Array.from({ length: 3 }, () => prose(2_100, true)).join(' | '));
            else for (let k = 0; k < 1 + r(6); k++) lines.push(`${blank()}${prose(20 + r(400), true)}${blank()}`);
            lines.push(blank());
        }
        return lines.join(r(2) === 0 ? '\n' : '\r\n');
    };
    const tagsIn = (text: string) => parseTags(text).filter((t) => t.kind === 'tier12').map((t) => text.slice(t.start, t.end));
    let passages = 0;
    let splitTables = 0;
    let longLines = 0;
    for (let version = 0; version < 100; version++) {
        const pages = Array.from({ length: 1 + r(4) }, (_, k): MaskedPage => ({ page: k + 1, text: page(), tier3Ns: ids[(version + k) % ids.length]! }));
        // A bound falling inside a tag on a line with no space, and right after a tag's bracket.
        pages.push({ page: pages.length + 1, text: `${'x'.repeat(PASSAGE_UNITS - 10)}${tag()}${'y'.repeat(30)}\n\n${'z'.repeat(PASSAGE_UNITS - 1)}${tag()}word`, tier3Ns: 'f'.repeat(16) });
        const cut = cutPages(pages);
        passages += cut.passages.length;
        const tableNumbers = cut.passages.flatMap((p) => [...new Set(p.lines.map((l) => l.tableNo))]);
        splitTables += tableNumbers.length - new Set(tableNumbers).size;
        longLines += cut.passages.filter((p) => !p.isTable && !p.text.includes('\n') && codePoints(p.text) > PASSAGE_UNITS - 200).length;
        for (const { text, tier3Ns } of pages) {
            const own = cut.passages.filter((p) => p.tier3Ns === tier3Ns);
            assert.equal(own.map((p) => p.text).join('').replace(/\s/gu, ''), text.replace(/\s/gu, ''), `version ${version}: the write's passages are its text`);
            const seen = new Map<string, number>();
            const read = own.flatMap((p) => tagsIn(p.text).map((t) => {
                const ordinal = (seen.get(t) ?? 0) + 1;
                seen.set(t, ordinal);
                return `${t}#${ordinal}`;
            }));
            const counted = new Map<string, number>();
            assert.deepEqual(read, tagsIn(text).map((t) => `${t}#${counted.set(t, (counted.get(t) ?? 0) + 1).get(t)}`), `version ${version}: each occurrence's ordinal`);
            assert.deepEqual([...new Set(own.flatMap((p) => p.tags))].sort(), [...new Set(tagsIn(text))].sort(), `version ${version}: the tags of the write's passages`);
        }
    }
    assert.ok(passages > 1_500 && splitTables > 50 && longLines > 100, `${passages} passages, ${splitTables} tables cut in two, ${longLines} pieces of long lines`);
});

// @lesson -- red with a line's end read where a long line was cut at a space of it (cut.ts, seamOf): another's whole name the cut left in two reads as two words of nobody's, and a name
// of hers that is its first word is written [REDACTED]; red with a space read where none stood: the two halves of one word, its apostrophe at the cut, read as two.
test('what stood between two passages of a document is read off them: a line\'s end, the space a long line was cut at, or nothing where it held none', () => {
    const line = (words: number, word = 'lease') => Array.from({ length: words }, () => word).join(' ');
    const row = Array.from({ length: 60 }, (_, i) => `cell ${i}`).join(CELL_SEPARATOR);
    const cases: ReadonlyArray<readonly [string, readonly MaskedPage[], '' | ' ' | '\n']> = [
        ['a line past the bound, cut at a space', [page(1, line(300))], ' '],
        ['one whose words run to the bound, the space right after', [page(1, `${'a'.repeat(PASSAGE_UNITS)} lease`)], ' '],
        ['one with no space, cut after a mark', [page(1, `${'ab-'.repeat(PASSAGE_UNITS / 2)}cd`)], ''],
        ['two lines that fit no passage together', [page(1, `${line(150)}\n${line(150)}`)], '\n'],
        ['a run of lines, full at the end of one', [page(1, Array.from({ length: 40 }, () => line(10)).join('\n'))], '\n'],
        ['two paragraphs', [page(1, 'The lease.\n\nThe annex.')], '\n'],
        // Each of these three full to the passages' bound, with no room left for a word more.
        ['prose and a table', [page(1, `${line(200)}\n${row}`)], '\n'],
        ['two lines of a table, the first a passage of its own', [page(1, `${Array.from({ length: 1_000 }, (_, i) => `cell ${i}`).join(CELL_SEPARATOR)}\n${row}`)], '\n'],
        ['two pages', [page(1, line(200)), page(2, line(20))], '\n'],
        ['a table cut at a line of its', [page(1, Array.from({ length: 12 }, () => row).join('\n'))], '\n'],
    ];
    for (const [what, pages, seam] of cases) {
        const { passages } = cutPages(pages);
        assert.ok(passages.length >= 2, what);
        assert.equal(seamOf(passages[0]!, passages[1]!), seam, what);
    }
});

// @lesson -- red with the words beside a passage taken from the next one alone (cut.ts, placesOf): a name whose each word stands in a passage of its own is read whole from none; red with no bound on
// them: the place of each passage of a long list reads the whole of it.
test('a passage stands in its place with the words of those around it, as many as a name that touches it holds outside it, through passages of a word each, and none past its document\'s ends', () => {
    const most = MOST_STRETCH_WORDS - 1;
    const { passages } = cutPages([page(1, Array.from({ length: 40 }, (_, i) => `w${i}`).join('\n\n'))]);
    const places = placesOf(passages);
    assert.deepEqual(places.map(({ text }) => text), passages.map(({ text }) => text));
    const names = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => `w${from + i}`);
    places.forEach(({ before, after }, i) => {
        assert.equal(before, names(Math.max(0, i - most), i).map((name) => `${name}\n`).join(''), `before w${i}`);
        assert.equal(after, names(i + 1, Math.min(40, i + 1 + most)).map((name) => `\n${name}`).join(''), `after w${i}`);
    });
    const [first] = placesOf(cutPages([page(1, `The lease.\n\n${Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ')}`)]).passages);
    assert.equal(wordsOf(first!.after).length, most, 'a longer passage to its word there');
    const ten = (from: number) => names(from, from + 10).join(' ');
    assert.equal(placesOf(['The lease.', ten(0), ten(10), 'The annex.'].map((text) => ({ page: 1, text, isTable: false })))[0]!.after, `\n${ten(0)}\n${names(10, most).join(' ')}`, 'and no passage past it');
    // Passages that hold no word are passed through, as many as words would be.
    const marks = placesOf([{ page: 1, text: 'one', isTable: false }, ...Array.from({ length: 2 * most }, () => ({ page: 1, text: '---', isTable: false })), { page: 1, text: 'two', isTable: false }]);
    assert.equal(marks[0]!.after, '\n---'.repeat(most));
});

/** A document's passages written one after another, what stood between two of them between (seamOf), and where each starts in it. */
function documentOf(passages: readonly PlacedPassage[]): { readonly text: string; readonly starts: readonly number[] } {
    let text = '';
    const starts: number[] = [];
    passages.forEach((passage, i) => {
        if (i > 0) text += seamOf(passages[i - 1]!, passage);
        starts.push(text.length);
        text += passage.text;
    });
    return { text, starts };
}

/**
 * Words of `length` code points each: hexadecimal digits; a script written without spaces, each of its letters a unit of the word (unitsOf); and
 * ideographs of two code units each, units too.
 */
const hex = (length: number, seed: number) => Array.from({ length }, (_, i) => ((i * 7 + seed) % 16).toString(16)).join('');
const unspaced = (length: number, seed: number) => Array.from({ length }, (_, i) => String.fromCodePoint(0x0e01 + ((i * 7 + seed) % 46))).join('');
const astral = (length: number, seed: number) => Array.from({ length }, (_, i) => String.fromCodePoint(0x20000 + ((i * 7 + seed) % 97))).join('');

// @lesson -- red with the words beside a passage bounded in words alone (cut.ts, placesOf; packages/masker-wire, erasureText.ts, firstWords, lastWords): a ledger whose
// lines hold two words of 1,600 characters gives a passage 24,029 characters beside it, past what the masker reads of a text, which it refuses at every try. Red with a
// side cut at a word's edge: a cell of a script written without spaces longer than the room beside a passage is left out whole, and a stretch from inside it with it.
test('a passage stands in its place with no more beside it than a stretch of a name holds outside it, in code points as in words, whatever its words\' lengths and its script: each side the document\'s own text to a unit\'s edge, every stretch that touches the passage within it', () => {
    const lines = (word: typeof hex, length: number, from: number, count: number) => Array.from({ length: count }, (_, i) => `${word(length, from + i)} | ${word(length, from + i + 1)}`).join('\n');
    const cut = (...pages: string[]) => cutPages(pages.map((text, i) => page(i + 1, text))).passages;
    const prose = (...texts: string[]) => texts.map((text): PlacedPassage => ({ page: 1, text, isTable: false }));
    const documents: ReadonlyArray<readonly [string, readonly PlacedPassage[]]> = [
        ...[300, 1_000, 1_600, 2_500].map((length) => [`a ledger of words of ${length}`, cut(`TEST Zelvian Corvaux kept the ledger.\n${lines(hex, length, 0, 4)}`, lines(hex, length, 4, 4))] as const),
        ...[300, 1_500, 2_500].map((length) => [`a table in a script without spaces, cells of ${length}`, cut(`${unspaced(40, 1)}\n\n${lines(unspaced, length, 0, 4)}`, lines(unspaced, length, 4, 4))] as const),
        ['a table of ideographs of two code units, cells of 400', cut(`TEST Zelvian Corvaux kept the ledger.\n${lines(astral, 400, 0, 4)}`, lines(astral, 400, 4, 4))],
        ['one word of ideographs within the bound in code points beside the text', prose('Zelvian', astral(700, 0), 'Corvaux')],
        ['prose of words longer than the bound', cut(`Zelvian ${hex(1_500, 3)} Corvaux signed.\n\nThe yard ${hex(MOST_STRETCH_UNITS, 4)} closed, Zelvian Corvaux paid.`)],
        ['one word longer than the bound beside the text', prose('Zelvian', 'x'.repeat(MOST_STRETCH_UNITS), 'Corvaux')],
        ['one word to the bound beside the text', prose('Zelvian', 'x'.repeat(MOST_STRETCH_UNITS - 2), 'Corvaux')],
        ['a passage the bound cuts, a short word after it', prose('Zelvian', `${'w'.repeat(600)} ${'v'.repeat(600)}`, 'ab')],
        ['no word, past the bound', prose('Zelvian', '-'.repeat(2_000), 'Corvaux')],
        ['passages of a word each of a script without spaces', prose(...Array.from({ length: 2 * MOST_STRETCH_WORDS }, (_, i) => unspaced(3, i)))],
    ];
    const spans = (units: ReturnType<typeof unitsOf>, at: number) => units.map(({ start, end, word }) => ({ start: start - at, end: end - at, word }));
    for (const [what, passages] of documents) {
        const { text, starts } = documentOf(passages);
        const units = unitsOf(text);
        // The code points before each code unit of the document.
        const points = new Uint32Array(text.length + 1);
        for (let x = 0; x < text.length; x++) points[x + 1] = points[x]! + (x > 0 && (text.codePointAt(x - 1) as number) > 0xffff ? 0 : 1);
        placesOf(passages).forEach((place, i) => {
            const [start, end] = [starts[i]!, starts[i]! + passages[i]!.text.length];
            const [from, to] = [start - place.before.length, end + place.after.length];
            const where = `${what}, passage ${i + 1}`;
            assert.deepEqual([place.before, place.text, place.after], [text.slice(from, start), passages[i]!.text, text.slice(end, to)], `${where}: the document's own text`);
            const [before, after] = [codePoints(place.before), codePoints(place.after)];
            assert.ok(before < MOST_STRETCH_UNITS && after < MOST_STRETCH_UNITS, `${where}: ${before} and ${after} code points beside it`);
            const within = spans(units.filter((u) => u.start >= from && u.end <= to), from);
            assert.deepEqual(spans(unitsOf(`${place.before}${place.text}${place.after}`), 0), within, `${where}: no unit cut`);
            // Each stretch the rewrite reads: MOST_STRETCH_WORDS words and MOST_STRETCH_UNITS code points at the most (services/masker/src/pipeline/clearNames.ts), each
            // from a unit near enough the passage for one to reach it, or inside it near enough its end for one to leave it.
            for (let k = 0; k < units.length && units[k]!.start < end; k++) {
                if (points[start]! - points[units[k]!.start]! > MOST_STRETCH_UNITS || (units[k]!.start >= start && points[end]! - points[units[k]!.start]! > MOST_STRETCH_UNITS)) continue;
                for (let m = k, words = 1; m < units.length && points[units[m]!.end]! - points[units[k]!.start]! <= MOST_STRETCH_UNITS; m++) {
                    if (m > k && !units[m]!.joined && (words += 1) > MOST_STRETCH_WORDS) break;
                    if (units[m]!.end > start && !(units[k]!.start >= from && units[m]!.end <= to)) assert.fail(`${where}: the stretch of units ${k} to ${m}, read whole`);
                }
            }
        });
    }
});
