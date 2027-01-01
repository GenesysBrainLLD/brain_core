// Stage 3's records (records.ts), driven by the model double and the masker double on an invented lease with a schedule of payments
// (testing/fixtures.ts): sections; a record held to its type and to its section; its texts through the masker in derived writes within
// its bounds; its evidence and its span; the three periods; its unit key; whose its values are; the passages' attribution; each table's
// coverage; and every row held to the CHECKs it meets (testing/checks.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED, tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { MAX_CONTENT_UNITS, derivedProse } from '../../../../../packages/masker-wire/src/index.ts';
import { BASE_VOCABULARY, type TypeContract } from '../../catalog/typeContract.ts';
import type { DocumentBrief } from './brief.ts';
import { MASKED_TEXT_RULES, byCodePoint, textsOf, type GeneratingModel } from './derived.ts';
import type { Period } from './periods.ts';
import {
    MAX_RECORDS, PART_CHARS, PART_RECORDS, PART_ROWS, RECORDS_CALLER, SECTION_CHARS, TYPES_AS_DATA, askForRecords, beginningIn, coverageOf, halvesOf, inRuns, lessThoseIn, maskRecords,
    partsOf, restOf, sectionsOf, spanOf, typedRecordRead, unitKeyOctets, upTo, withEveryValue, type Answered, type Asked, type CallInput, type Part, type RecordRow, type SectionRecords,
} from './records.ts';
import { recordChk, valueSubjectsOk } from './testing/checks.ts';
import { MaskerRefused } from '../../masker/channel.ts';
import { MASKER_DOUBLE, MODEL_DOUBLE, heldAs, maskerDouble, modelDouble, textsHanded, textsMasked } from './testing/doubles.ts';
import {
    BIRTH, DEPOSIT, DEPOT, DOCUMENT_ID, FORMS, GUARANTOR, LANDLORD, LEASE, PAGE_ONE, PAGE_TWO, PROJECT, RENT, SALARY, TENANT,
    passage, tablePassage,
} from './testing/fixtures.ts';
import { DerivedPastBounds, type MaskDerived, type SourcePassage } from './types.ts';

const BRIEF: DocumentBrief = {
    title: 'Lease of the depot', kind: 'commercial lease', summary: `${TENANT} leases the depot from ${LANDLORD}.`,
    parties: [{ tag: TENANT, role: 'tenant' }, { tag: LANDLORD, role: 'landlord' }], defined_terms: [{ term: 'the Tenant', refers_to: TENANT }], sections: ['Rent'],
};
const BRIEF_WRITE = 'c3c3c3c3c3c3c3c3';

/** The schedule of payments, a table under a heading whose script letter is two UTF-16 units and one code point. */
const PAID = [3, 4, 5].map((n) => tier3Tag('AMOUNT', PAGE_TWO, n)) as [string, string, string];
const SCHEDULE = tablePassage(4, 2, 1, [['Year', 'Rent', 'Paid on'], ['2021', PAID[0], '2021-03-01'], ['2022', PAID[1], '2022-03-01'], ['Total', PAID[2], '']],
    `Schedule ${String.fromCodePoint(0x1d4b3)} of payments`);
const SECTION: readonly SourcePassage[] = [...LEASE, SCHEDULE];

/** A type of the catalog whose records are occurrences, each keyed by its payer, its label and its day, or by its payer and its own number. */
const PAYMENT: TypeContract = {
    typeName: 'lease_payment', version: 2, origin: 'auto', standard: null, description: 'A payment made under a lease, with its payer, its sum and its date.',
    fields: [
        { name: 'payer', type: 'entity', description: 'who pays', required: false }, { name: 'label', type: 'string', description: 'what the payment is', required: false },
        { name: 'sum', type: 'amount', description: 'the sum', required: false }, { name: 'units', type: 'number', description: 'how many', required: false }, { name: 'paid_on', type: 'date', description: 'when', required: false },
        { name: 'note', type: 'string', description: 'a note', required: false }, { name: 'receipt', type: 'identifier', description: 'its own number', required: false },
    ],
    unitKey: ['payer', 'label', 'paid_on'], personalValues: [{ field: 'sum', person: 'payer' }], period: { at: 'paid_on' }, succession: 'each', subject: [['payer']],
    reference: 'receipt', commonOrder: false,
};
const TYPES: readonly TypeContract[] = [...BASE_VOCABULARY, PAYMENT];
const typeOf = (name: string) => TYPES.find((t) => t.typeName === name) as TypeContract;

/** A record as the strict answer writes one: every member, a null field one not stated. */
function record(type: string, fields: Record<string, unknown>, more: Record<string, unknown> = {}) {
    const all = Object.fromEntries(typeOf(type)?.fields.map((f) => [f.name, null]) ?? []);
    return {
        type, fields: { ...all, ...fields }, participants: [], statement: `A record of ${type}.`, evidence: '', passage: 2,
        event: { from: null, to: null, label: null }, attribution: [], ...more,
    };
}

/** The records of one call of a section, or of the part of it asked for: asked, then masked and shaped. */
async function extractRecords(ports: { readonly model: GeneratingModel; readonly maskDerived: MaskDerived }, input: CallInput): Promise<SectionRecords & Pick<Answered, 'reach'>> {
    const answered = await askForRecords(ports.model, input);
    return { ...(await maskRecords(ports.maskDerived, input, [answered]))[0]!, reach: answered.reach };
}

async function extract(records: readonly unknown[], options: {
    readonly section?: readonly SourcePassage[]; readonly passages?: readonly unknown[]; readonly script?: Parameters<typeof maskerDouble>[0];
    readonly types?: readonly TypeContract[]; readonly said?: boolean; readonly asked?: Asked; readonly timeoutMs?: number; readonly day?: string | null;
} = {}) {
    const model = modelDouble({ records, passages: options.passages ?? [] });
    const masker = maskerDouble(options.script ?? { forms: FORMS });
    const result = await extractRecords({ model: model.model, maskDerived: masker.maskDerived }, {
        section: options.section ?? SECTION, brief: BRIEF, briefWrite: BRIEF_WRITE, types: options.types ?? TYPES, documentId: DOCUMENT_ID, project: PROJECT,
        asked: { ...(options.said === undefined ? {} : { said: options.said }), ...options.asked }, ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        ...(options.day === undefined ? {} : { day: options.day }),
    });
    for (const row of result.records) assert.equal(recordChk(row), null, `${row.memoryType}: ${recordChk(row)}`);
    return { result, model, masker };
}

/** Whether a period overlaps [from, to), as Postgres's && reads two ranges of days, an unbounded end reaching every day. */
const overlaps = (period: Period | null, from: string, to: string): boolean | null =>
    period === null ? null : (period.from === null || period.from < to) && (period.to === null || from < period.to);

/** The text a span locates in a passage, read in code points. */
const at = (row: RecordRow, section: readonly SourcePassage[] = SECTION): string | null => {
    const text = section.find((p) => p.ordinal === row.passageOrdinal)?.text ?? '';
    return row.evidenceSpan === null ? null : [...text].slice(row.evidenceSpan.start, row.evidenceSpan.end).join('');
};

test('sections: consecutive passages in their order, up to SECTION_CHARS each, a passage never split, one longer than the bound a section alone', () => {
    const p = (ordinal: number, chars: number) => passage(ordinal, 1, 'x'.repeat(chars));
    const sections = sectionsOf([p(3, 9_000), p(1, 9_000), p(2, 9_000), p(4, SECTION_CHARS + 1), p(5, 1)]);
    assert.deepEqual(sections.map((s) => s.map((x) => x.ordinal)), [[1, 2], [3], [4], [5]]);
    assert.deepEqual(sectionsOf([]), []);
});

/** A part as a call shows it: each stretch's passage, and what of its text it holds. */
const wordsIn = (part: Part): ReadonlyArray<readonly [number, string]> => part.map(({ passage: p, start, end }) => [p.ordinal, p.text.slice(start, end)]);
/** A passage of prose of `chars` characters, in lines of `line`. */
const prose = (ordinal: number, chars: number, line = 90): SourcePassage => passage(ordinal, 1, 'w'.repeat(chars).replace(new RegExp(`(.{${line - 1}}).`, 'gu'), '$1\n'));
/** A table of `rows` lines under its heading, each one a fact. */
const rowsOf = (ordinal: number, rows: number): SourcePassage => tablePassage(ordinal, 1, 1, [['Item', 'Price'], ...Array.from({ length: rows }, (_, k) => [`item ${k}`, String(k)])], 'Prices');

// @lesson -- red with the lines of a table not told apart (cutInParts, without rowsIn): 70 facts are one answer, the seconds of 70 records; red with a
// passage past the bound asked whole (runsOf): 9,000 characters are one; red with a part begun at the next passage's second line: text read by none.
test('@lesson a section\'s parts hold the whole of it, in its order, each of no more than PART_CHARS characters and PART_ROWS lines of a table, a passage cut only where it is past either, at the end of a line', () => {
    const section = [prose(1, 1_200), prose(2, 1_200), rowsOf(3, 70), prose(4, 9_000), passage(5, 1, 'x'.repeat(4_000)), prose(6, 500)];
    const parts = partsOf([section], 48)[0]!;
    for (const one of section) {
        const held = parts.flat().filter((stretch) => stretch.passage === one);
        assert.equal(held.map(({ start, end }) => one.text.slice(start, end)).join('\n'), one.text, `passage ${one.ordinal} whole, cut at its lines' ends`);
        if (one.ordinal === 1 || one.ordinal === 2 || one.ordinal === 6) assert.equal(held.length, 1, `passage ${one.ordinal}, within the bounds, is not cut`);
    }
    assert.deepEqual(parts.flat().map((stretch) => stretch.passage.ordinal), [1, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 6], 'in the text\'s order');
    for (const part of parts) {
        const words = wordsIn(part);
        const chars = words.reduce((sum, [, text]) => sum + text.length, 0);
        assert.ok(chars <= PART_CHARS || (words.length === 1 && !words[0]![1].includes('\n')), `${chars} characters: a line past the bound alone is not cut`);
        assert.ok(part.filter((stretch) => stretch.passage.isTable).reduce((sum, { passage: p, start, end }) => sum + p.text.slice(start, end).split('\n').length, 0) <= PART_ROWS);
    }
    // A version whose tables hold more lines than `most` parts of them: cut by its characters alone.
    assert.equal(partsOf([section], parts.length - 1)[0]!.flat().filter((stretch) => stretch.passage.ordinal === 3).length, 1, 'the table whole');
});

// @lesson -- red with a passage's runs that follow one another left apart in a part (cutInParts, joined): a part holds a passage once to whoever reads it, by
// its last run, and the records on the rows of the others are dropped, counted among those that rest on nothing and told to nobody.
test('@lesson a part holds each passage once, in one stretch, whatever the lengths of a table\'s rows; and a record on each row of it is kept', async () => {
    let seed = 11;
    const drawn = (n: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    let several = 0;
    for (let round = 0; round < 200; round += 1) {
        // Rows of a few characters and rows of hundreds, in a table of its own between two passages of prose.
        const rows = Array.from({ length: 4 + drawn(40) }, (_, k) => [`row ${k}`, drawn(3) === 0 ? 'long '.repeat(20 + drawn(120)).trim() : 'short']);
        const table = tablePassage(2, 1, 1, rows);
        const section = [passage(1, 1, 'Before the table.'), table, passage(3, 1, 'After it.')];
        const parts = partsOf([section], 48)[0]!;
        for (const part of parts) assert.equal(new Set(part.map((stretch) => stretch.passage.ordinal)).size, part.length, `round ${round}: a passage once`);
        assert.equal(parts.flat().filter((stretch) => stretch.passage === table).map(({ start, end }) => table.text.slice(start, end)).join('\n'), table.text, `round ${round}: every row`);
        for (const part of parts) {
            const own = part.find((stretch) => stretch.passage === table);
            const lines = own === undefined ? [] : table.text.slice(own.start, own.end).split('\n');
            if (lines.length > 1 && lines.some((line) => line.length > 400) && lines.some((line) => line.length < 20)) several += 1;
            if (lines.length === 0 || round % 20 !== 0) continue;
            const answer = lines.map((line) => record('finding', { topic: 'rows', finding: line.slice(0, 20) }, { evidence: line, passage: 2 }));
            const { result } = await extract(answer, { section, asked: { part } });
            assert.deepEqual([result.records.map((row) => row.evidence), result.counts.noPassage], [lines, 0], `round ${round}`);
        }
    }
    assert.ok(several > 20, `the control: ${several} parts of long rows and short ones`);
});

test('a part in two halves, in runs, and up to and past a place of it, holds what the part held, none of it twice; a part of one line is not cut', () => {
    const table = rowsOf(3, 40);
    const part: Part = [{ passage: prose(1, 300), start: 0, end: 300 }, { passage: table, start: table.lines[11]!.start, end: table.text.length }];
    const held = (of: readonly Part[]) => of.flat().map(({ passage: p, start, end }) => p.text.slice(start, end)).join('\n');
    const halves = halvesOf(part)!;
    assert.equal(held(halves), held([part]));
    const [first, second] = halves.map((half) => wordsIn(half).reduce((sum, [, text]) => sum + text.length, 0)) as [number, number];
    assert.ok(Math.abs(first - second) < 90, `${first} and ${second} characters`);
    for (const n of [1, 2, 3, 5]) assert.deepEqual([inRuns(part, n).length, held(inRuns(part, n))], [n, held([part])]);
    assert.equal(halvesOf([{ passage: passage(5, 1, 'x'.repeat(900)), start: 0, end: 900 }]), null);
    // Cut at the end of a line: up to there, and what is left.
    const at = { ordinal: 3, at: table.lines[20]!.end };
    assert.deepEqual(wordsIn(upTo(part, at)).map(([ordinal]) => ordinal), [1, 3]);
    assert.equal(wordsIn(restOf(part, at)!)[0]![1].trimStart(), table.text.slice(table.lines[21]!.start));
    assert.equal(wordsIn(upTo(part, at)).map(([, text]) => text).join('\n') + wordsIn(restOf(part, at)!)[0]![1], held([part]));
    assert.equal(restOf(part, { ordinal: 3, at: table.text.length }), null, 'nothing is left past the end');
});

// @lesson -- red with the words of a part looked for from its passage's start (askForRecords, `at`): a line the table writes twice rests on the first
// for both parts; red with the rest of the section's facts kept: the fact on 2021 is written by the part that holds it and by the one that does not.
test('@lesson a call asked for a part is shown the section whole and the part after it, the same to the character for every part but what follows the break; its records rest on the part\'s own words, another part\'s dropped, counted; and how far they reach is told', async () => {
    const table = tablePassage(4, 2, 1, [['Year', 'Note'], ['2021', 'kept'], ['again', 'same'], ['2022', 'kept'], ['again', 'same']], 'Notes');
    const section = [...LEASE, table];
    const stretch = (from: number, to: number): Part => [{ passage: table, start: table.lines[from]!.start, end: table.lines[to]!.end }];
    const note = (text: string, over: Record<string, unknown> = {}) => record('finding', { topic: 'notes', finding: text }, { evidence: text, passage: 4, ...over });
    const [early, late] = [stretch(1, 2), stretch(3, 4)];
    const answer = [note('2022 | kept'), note('again | same'), note('2021 | kept'), note('of another passage', { passage: 1, evidence: 'Lease of the depot' })];
    const asked = await extract(answer, { section, asked: { part: late, most: 7 } });
    // Words that run over the end of a part are of the part they begin in, and of no other.
    const across = note('again | same\n2022 | kept');
    const [begun, ended] = [await extract([across], { section, asked: { part: early } }), await extract([across], { section, asked: { part: late } })];
    assert.deepEqual([begun.result.records.map((row) => at(row, section)), ended.result.records.length, ended.result.counts.noPassage], [['again | same\n2022 | kept'], 0, 1]);
    assert.deepEqual(asked.result.records.map((row) => row.evidence), ['2022 | kept', 'again | same']);
    assert.equal(asked.result.counts.noPassage, 2, 'of the other part\'s line, and of a passage of none of the part');
    assert.deepEqual(asked.result.records.map((row) => at(row, section)), ['2022 | kept', 'again | same'], 'the span locates the words');
    assert.ok(asked.result.records[1]!.evidenceSpan!.start > table.lines[3]!.start, 'in the part, not where the table first writes them');
    assert.deepEqual(asked.result.reach, { last: { ordinal: 4, at: table.lines[4]!.start }, end: { ordinal: 4, at: table.lines[4]!.end } });
    const other = await extract([note('2021 | kept')], { section, asked: { part: [{ passage: LEASE[2]!, start: 0, end: LEASE[2]!.text.length }, ...early], most: 7 } });
    assert.equal(other.result.records.length, 1, 'the control: a part of two passages');
    const [one, two] = [other.model.calls[0]!, asked.model.calls[0]!];
    const [cut] = two.cacheBreaks as readonly number[];
    assert.deepEqual([one.cacheBreaks, one.schema], [two.cacheBreaks, two.schema], 'one schema and one break, whatever the part');
    assert.equal(one.prompt.slice(0, cut), two.prompt.slice(0, cut));
    for (const p of section) assert.ok(two.prompt.slice(0, cut).includes(p.text), `the section whole before the break: passage ${p.ordinal}`);
    assert.ok(two.prompt.slice(cut).includes('<part>\n<passage ordinal="4" page="2">\n2022 | kept\nagain | same\n</passage>\n</part>') && !two.prompt.slice(cut).includes('2021'));
    assert.ok(two.prompt.includes('at most 7:'), 'the most records it is asked for');
    // The section whole: one showing of it, no part and no break.
    const whole = (await extract([], { section })).model.calls[0]!;
    assert.deepEqual([whole.cacheBreaks, whole.prompt.includes('<part>'), whole.prompt.includes(`at most ${PART_RECORDS}:`)], [[], false, true]);
    assert.equal((await extract([], { section })).result.reach, null);
});

// @lesson -- red with what is left read on from the last record's words in a table (askForRecords, `last`): a row that states two facts is shown from its
// second cell; red with a record read again kept beside the later answer's (lessThoseIn), or counted as dropped.
test('@lesson where the last record of an answer begins is told, its row\'s start in a table and its own words\' in prose; and the records from there on are those a later answer takes the place of', async () => {
    const table = tablePassage(4, 2, 1, [['Year', 'Note'], ['2021', 'kept'], ['2022', 'lost']], 'Notes');
    // A letter of two UTF-16 units and one code point before the words: a record's span is told in the second, a part's stretch in the first.
    const said = passage(5, 2, `${String.fromCodePoint(0x1d4b3)} The roof was mended in May. The gate was painted in June and in July.`);
    const section = [...LEASE, table, said];
    const note = (text: string, ordinal: number) => record('finding', { topic: 'notes', finding: text }, { evidence: text, passage: ordinal });
    const part: Part = [table, said].map((one) => ({ passage: one, start: 0, end: one.text.length }));
    const inTable = await extract([note('2021 | kept', 4), note('lost', 4)], { section, asked: { part } });
    assert.deepEqual(inTable.result.reach, { last: { ordinal: 4, at: table.lines[2]!.start }, end: { ordinal: 4, at: table.lines[2]!.end } });
    const answer = [note('2021 | kept', 4), note('The roof was mended in May.', 5), note('The gate was painted in June', 5), note('painted in June and in July', 5)];
    const inProse = await extract(answer, { section, asked: { part } });
    const from = said.text.indexOf('painted');
    assert.deepEqual(inProse.result.reach, { last: { ordinal: 5, at: from }, end: { ordinal: 5, at: said.text.length - 1 } });
    // The words of one record may begin before those of the one before it: where the last begins, and where the furthest of them all end.
    const back = await extract([answer[3]!, answer[2]!], { section, asked: { part } });
    assert.deepEqual(back.result.reach, { last: { ordinal: 5, at: said.text.indexOf('The gate') }, end: { ordinal: 5, at: said.text.length - 1 } });
    const rest = restOf(part, { ordinal: 5, at: said.text.indexOf('The gate') })!;
    const answered = await askForRecords(modelDouble({ records: answer, passages: [] }).model, {
        section, brief: BRIEF, briefWrite: BRIEF_WRITE, types: TYPES, documentId: DOCUMENT_ID, project: PROJECT, asked: { part },
    });
    assert.equal(beginningIn(answered, rest), 2);
    const less = lessThoseIn(inProse.result, [rest]);
    assert.deepEqual(less.records.map((row) => row.evidence), ['2021 | kept', 'The roof was mended in May.']);
    assert.deepEqual([less.counts.answered - less.counts.kept, less.counts.kept, less.typed.get('finding')], [0, 2, { answered: 2, kept: 2 }], 'none of them dropped');
    assert.equal(lessThoseIn(inProse.result, [part.slice(0, 1)]).records.length, 3, 'of another passage, its own alone');
});

// @lesson -- red with a part's values the passage's alone (maskRecords, passageSubjects over the whole text): the parts of one passage give a value of the
// other's to its persons, unowned, over what the call that read it said.
test('@lesson a passage read in two parts gives each value of its text the subjects the part that holds it gave; one of no part, as its persons alone give it', async () => {
    const [seven, eight, nine] = [7, 8, 9].map((n) => tier3Tag('AMOUNT', PAGE_TWO, n)) as [string, string, string];
    const shared = passage(5, 2, `${TENANT} owes ${seven}.\n${GUARANTOR} owes ${eight}.\nThe two owe ${nine}.`);
    const [first, second] = ([[0, shared.text.indexOf('\n')], [shared.text.indexOf('\n') + 1, shared.text.lastIndexOf('\n')]] as const).map(([start, end]): Part => [{ passage: shared, start, end }]);
    const of = async (part: Part, value: string, who: string) => (await extract([], {
        section: [shared], asked: { part }, passages: [{ passage: 5, attribution: [{ value, subjects: [who] }] }],
    })).result.passageSubjects.get(5)!;
    const [one, two] = [await of(first!, seven, TENANT), await of(second!, eight, GUARANTOR)];
    assert.deepEqual([one, two], [{ [seven]: [TENANT] }, { [eight]: [GUARANTOR] }]);
    const all = withEveryValue(shared, { ...one, ...two });
    assert.deepEqual(all, { [seven]: [TENANT], [eight]: [GUARANTOR], [nine]: 'unowned' });
    assert.equal(valueSubjectsOk(all, [...shared.tags, ...shared.erasureKeys]), null);
});

// @lesson -- a record that cites no passage it was given is dropped and counted, never kept resting on nothing; an evidence the model
// rewrote, no exact substring of its passage, is NULL and counted; a span is measured in code points, so that it locates its words. Red
// with the passage's rule taken out (a record citing none kept under the section's first): the record of passage 99 is written; red with
// the span counted in UTF-16 units: the span after the script letter locates a character off.
test('a record citing no passage of the section is dropped and counted; evidence that is no exact substring of its passage is NULL and counted; the span locates the words, in code points', async () => {
    const line = `2021 | ${PAID[0]} | 2021-03-01`;
    const { result } = await extract([
        record('financial_item', { item: 'rent', amount: PAID[0], party: TENANT }, { evidence: line, passage: 4 }),
        record('financial_item', { item: 'rent', amount: PAID[0], party: TENANT }, { evidence: line, passage: 99 }),
        record('financial_item', { item: 'rent', amount: PAID[1], party: TENANT }, { evidence: line, passage: null }),
        record('financial_item', { item: 'rent', amount: PAID[1], party: TENANT }, { evidence: `2022  |  ${PAID[1]}`, passage: 4 }),
        record('financial_item', { item: 'deposit', amount: DEPOSIT, party: TENANT }, { evidence: line, passage: 2 }),
        record('financial_item', { item: 'deposit', amount: DEPOSIT, party: TENANT }, { evidence: ` a deposit of ${DEPOSIT}. `, passage: '2' }),
    ]);
    assert.deepEqual([result.counts.answered, result.counts.noPassage, result.records.length], [6, 2, 4]);
    assert.deepEqual(result.records.map((r) => [r.passageOrdinal, r.evidence]), [[4, line], [4, null], [2, null], [2, `a deposit of ${DEPOSIT}.`]]);
    assert.equal(result.counts.evidenceNull, 2, 'rewritten, and of another passage of the section');
    const [first, , , last] = result.records;
    assert.equal(at(first!), line, 'the span locates the evidence in its passage, past a character of two UTF-16 units');
    assert.deepEqual(first!.evidenceSpan, spanOf(SCHEDULE.text, line));
    assert.equal(first!.evidenceSpan!.start, [...SCHEDULE.text].length - [...SCHEDULE.text.slice(SCHEDULE.text.indexOf(line))].length);
    assert.notEqual(first!.evidenceSpan!.start, SCHEDULE.text.indexOf(line), 'code points, not UTF-16 units');
    assert.equal(at(last!), `a deposit of ${DEPOSIT}.`);
    assert.deepEqual([spanOf('abc', ''), spanOf('abc', 'x'), spanOf(`a${String.fromCodePoint(0x1d4b3)}b`, '\ude73b')], [null, null, null]);
});

// @lesson -- a value a record writes is found again in its source, at its evidence; how many lines of a table no record holds, and which
// records are one unit, the coverage and the unit key say. Red with the coverage counting a line some record's evidence only touches; red
// with the unit key's participants left in the model's order.
test('a value written in a record is found again in its source, at its evidence; the coverage is written per table; the unit key is marked', async () => {
    const { result } = await extract(PAID.slice(0, 2).map((amount, i) => record('financial_item',
        { item: 'rent', amount, period: String(2021 + i), party: TENANT },
        { evidence: `${2021 + i} | ${amount} | ${2021 + i}-03-01`, passage: 4, statement: `${TENANT} paid ${amount} as the rent of ${2021 + i}.` })));
    assert.equal(result.records.length, 2);
    for (const row of result.records) {
        // Found again: the record's values are its source's, at the span its evidence locates in its passage's text.
        for (const value of [row.fields.amount, row.fields.period] as string[]) assert.ok(at(row)!.includes(value), `${value} at ${at(row)}`);
        assert.ok(SCHEDULE.text.includes(row.evidence!));
    }
    assert.equal(result.counts.valuesNotInSource, 0, 'every value as the source writes it');
    // A value the model wrote otherwise is kept, and counted: the masker's rule 3 reads it where it reads a value.
    const otherwise = await extract([record('financial_item', { item: 'rent', amount: '1,250.00', period: '2021', party: TENANT }, { passage: 4 })]);
    assert.deepEqual([otherwise.result.records[0]?.fields.amount, otherwise.result.counts.valuesNotInSource], ['1,250.00', 1]);
    // The coverage: four lines, three of figures -- a digit outside a tag, or an amount's tag --, two a record rests on.
    assert.deepEqual(coverageOf(SECTION, result.records), [{ tableNo: 1, lines: 4, numbered: 3, recorded: 2 }]);
    // A span that only touches a line records none of it; one covering a line records it.
    const lines = SCHEDULE.lines;
    const touching = { passageOrdinal: 4, evidenceSpan: { start: lines[1]!.end - 3, end: lines[2]!.start + 4 } };
    const covering = { passageOrdinal: 4, evidenceSpan: { start: lines[0]!.start, end: lines[3]!.end } };
    assert.deepEqual(coverageOf([SCHEDULE], [touching]), [{ tableNo: 1, lines: 4, numbered: 3, recorded: 0 }]);
    assert.deepEqual(coverageOf([SCHEDULE], [covering]), [{ tableNo: 1, lines: 4, numbered: 3, recorded: 4 }]);
    assert.deepEqual(coverageOf([SCHEDULE], [{ passageOrdinal: 2, evidenceSpan: covering.evidenceSpan }]), [{ tableNo: 1, lines: 4, numbered: 3, recorded: 0 }], 'another passage\'s span');
    // The unit key: its type, the identities its key fields hold each once in code point order, its key fields' values -- a flow's
    // period by its interval.
    assert.deepEqual(result.records.map((r) => r.unitKey), [
        ['financial_item', [TENANT], { party: TENANT, item: 'rent', period: '[2021-01-01,2022-01-01)' }],
        ['financial_item', [TENANT], { party: TENANT, item: 'rent', period: '[2022-01-01,2023-01-01)' }],
    ]);
    const many = await extract([record('agreement', { parties: [TENANT, LANDLORD, GUARANTOR], object: 'the depot', date: '2021-03-01' }, { evidence: 'between', passage: 1 })]);
    assert.deepEqual(many.result.records[0]?.unitKey?.[1], [GUARANTOR, LANDLORD, TENANT].sort((a, b) => (a < b ? -1 : 1)));
});

test('a unit key past its bounds refuses its record, never cut; an empty key is no unit; a key holds the fields its type names', async () => {
    // jsonb's text, as Postgres writes it: ["[PERSON_…]"] is 29 bytes, a tag of 25 in quotes and brackets; ["a", ["b", "c"]] is 17,
    // each element after the first ", " apart; an empty array 2; REDACTED one byte.
    assert.equal(unitKeyOctets([TENANT], {}), 29 + 2);
    assert.equal(unitKeyOctets([], { a: 'a', b: ['b', 'c'] }), 2 + 17);
    assert.equal(unitKeyOctets([], { a: `${REDACTED}` }), 2 + 5);
    const long = 'x'.repeat(1_990);
    const { result } = await extract([
        record('product', { name: long, manufacturer: LANDLORD }, { passage: 1 }),
        record('product', { name: 'x'.repeat(1_900), manufacturer: LANDLORD }, { passage: 1 }),
        record('finding', { topic: 'rent', finding: 'it is paid', claimed_by: LANDLORD }, { passage: 2 }),
        record('lease_payment', { payer: TENANT, label: 'first rent', sum: RENT, units: '12', paid_on: '2021-03-01', note: 'a long note '.repeat(10) }, { passage: 2 }),
    ]);
    assert.equal(result.counts.unitKeyRefused, 1);
    assert.deepEqual(result.records.map((r) => r.memoryType), ['product', 'finding', 'lease_payment']);
    assert.equal(result.records[1]?.unitKey, null, 'finding declares no unit: []');
    assert.deepEqual(result.records[2]?.unitKey, ['lease_payment', [TENANT], { payer: TENANT, label: 'first rent', paid_on: '2021-03-01' }]);
    assert.equal(result.records[2]?.typeVersion, 2);
});

/** A type an app declares for its tickets, each keyed by its reference; and one of their payments, each an occurrence with a number of its own. */
const TICKET: TypeContract = {
    typeName: 'test_ticket', version: 1, origin: 'declared', standard: null, description: 'TEST A ticket and where it stands.',
    fields: [{ name: 'ticket_ref', type: 'identifier', description: 'TEST its reference', required: true }, { name: 'title', type: 'string', description: 'TEST what it is about', required: false },
        { name: 'watchers', type: 'list', description: 'TEST who follows it', required: false }],
    unitKey: ['ticket_ref'], personalValues: [], period: null, succession: 'state', subject: [['ticket_ref']], reference: null, commonOrder: false,
};

// @lesson -- red with a key's value as the model copied it (records.ts, named): the text's [LB-1042] is a unit beside the one the app's typed writes hold,
// LB-1042, with a value of its own in front; red with every field of the record so read: the title loses the brackets its text gives it.
test('@lesson a value of a key read in a text is its thing\'s name, in the field, the key and a correction\'s wrong value alike; a field of no key and the evidence stay as the text writes them, and a typed write\'s value as its writer sent it', async () => {
    const text = `TEST The ticket [LB-1042], "(Gate)", follows „LB-1041“. ${TENANT} paid receipt (R-7).`;
    const { result } = await extract([
        { ...record('test_ticket', { ticket_ref: '[LB-1042]', title: '"(Gate)"' }), passage: 1, evidence: 'The ticket [LB-1042], "(Gate)"' },
        { ...record('test_ticket', { ticket_ref: 'LB-1042.' }), passage: 1, mark: { asserts: 'corrects', fields: [{ field: 'ticket_ref', wrong: '„LB-1041“' }, { field: 'title', wrong: '"(Gate)"' }] } },
        record('lease_payment', { payer: `(${TENANT})`, label: '"first"', receipt: '(R-7)', note: '(none)' }, { passage: 1 }),
    ], { section: [passage(1, 1, text)], types: [TICKET, PAYMENT] });
    const [first, corrected, paid] = result.records;
    assert.deepEqual([first!.fields, first!.unitKey], [{ ticket_ref: 'LB-1042', title: '"(Gate)"' }, ['test_ticket', [], { ticket_ref: 'LB-1042' }]]);
    assert.equal(first!.evidence, 'The ticket [LB-1042], "(Gate)"');
    assert.deepEqual(corrected!.unitKey, first!.unitKey, 'one thing, one unit');
    assert.deepEqual(corrected!.markFields, { ticket_ref: 'LB-1041', title: '"(Gate)"' });
    assert.deepEqual(paid!.fields, { payer: TENANT, label: 'first', receipt: 'R-7', note: '(none)' });
    assert.deepEqual(paid!.unitKey, ['lease_payment', [TENANT], { payer: TENANT, receipt: 'R-7' }], 'a tag to the character, and the occurrence\'s own number');
    assert.deepEqual(paid!.participants.map((p) => [p.participant, p.role]), [[TENANT, 'payer']]);
    const typed = typedRecordRead(TICKET, { ticket_ref: '[LB-1042]' }, [], null);
    assert.ok('unitKey' in typed);
    assert.deepEqual(typed.unitKey, ['test_ticket', [], { ticket_ref: '[LB-1042]' }], 'the control: a typed write\'s value is its writer\'s own');
});

// @lesson -- an event of 2020 in a statement of 2022 keeps its own period, never the document's nor the dates its passage's heading
// names, and a role from 2019 to 2021 is no role in 2023. Red with an undated record given the first year its passage names: the
// finding of the lease's heading is dated 2021; red with an end the record's fields write read as open: the handover of 11 March
// 2020 still goes on, as the guarantor of 2019 to 2021 does.
test('the three periods: an event of another year than the document\'s keeps its own; a record the text dates nowhere has none; a role from 2019 to 2021 is no role in 2023', async () => {
    const { result } = await extract([
        record('event', { name: 'the handover of the keys', date: '2020-03-11', location: null }, { passage: 1, event: { from: '2020-03-11', to: '2020-03-11', label: 'on 11 March 2020' } }),
        record('finding', { topic: 'the depot', finding: 'it is let', claimed_by: null }, { passage: 1 }),
        record('person_role', { holder: GUARANTOR, role: 'guarantor', organization: LANDLORD, start_date: '2019', end_date: '2021' }, { passage: 3 }),
        record('person_role', { holder: TENANT, role: 'tenant', organization: LANDLORD, start_date: '2021-03', end_date: null }, { passage: 2 }),
        record('person_role', { holder: TENANT, role: 'occupier', organization: LANDLORD, start_date: '2019', end_date: 'early 2020' }, { passage: 2 }),
    ]);
    const [handover, finding, guarantor, tenant, occupier] = result.records;
    assert.deepEqual(handover!.eventPeriod, { from: '2020-03-11', to: '2020-03-12', label: 'on 11 March 2020' });
    assert.equal(overlaps(handover!.eventPeriod, '2022-01-01', '2023-01-01'), false, 'not an event of 2022, the document\'s year');
    assert.equal(finding!.eventPeriod, null, 'unknown: never the heading\'s 1 March 2021');
    assert.deepEqual(guarantor!.eventPeriod, { from: '2019-01-01', to: '2022-01-01', label: '2019 to 2021' });
    for (const p of guarantor!.participants) assert.deepEqual(p.rolePeriod, guarantor!.eventPeriod, p.role);
    assert.equal(overlaps(guarantor!.participants[0]!.rolePeriod, '2023-01-01', '2024-01-01'), false, 'no guarantor in 2023');
    assert.equal(overlaps(guarantor!.participants[0]!.rolePeriod, '2020-06-01', '2020-06-02'), true);
    // An end the text leaves open is unbounded, never a day; a bound that is no date is no period, never an open end.
    assert.deepEqual(tenant!.eventPeriod, { from: '2021-03-01', to: null, label: 'from 2021-03' });
    assert.equal(overlaps(tenant!.eventPeriod, '2030-01-01', '2030-01-02'), true);
    assert.deepEqual([occupier!.eventPeriod, occupier!.participants[0]!.rolePeriod], [null, null]);
    // The model's own dates for a participant, apart from the record's.
    const own = await extract([record('agreement', { parties: [TENANT, LANDLORD], object: 'the depot', date: '2021-03-01' }, {
        passage: 1, participants: [{ tag: TENANT, role: 'tenant', from: '2021-03-01', to: '2022-02-28' }, { tag: LANDLORD, role: 'landlord', from: null, to: null }],
    })]);
    assert.deepEqual(own.result.records[0]!.participants.map((p) => [p.participant, p.role, p.rolePeriod]), [
        [TENANT, 'tenant', { from: '2021-03-01', to: '2022-03-01', label: '2021-03-01 to 2022-02-28' }], [LANDLORD, 'landlord', null],
        [TENANT, 'parties', null], [LANDLORD, 'parties', null],
    ]);
    assert.deepEqual(own.result.records[0]!.eventPeriod, { from: '2021-03-01', to: '2021-03-02', label: '2021-03-01' });
});

// @lesson -- a deadline read as when its record holds: a rule stated on 2 March, due by 1 April, read as holding from April, and one due
// by no day as due every day from 2 March. Red with by unread (records.ts, typePeriodOf): no period; red with the event read for a deadline
// (shape, `deadline`; typePeriodOf's label): the third's period or the first's label the event's; red with at's sentence (periodRule).
test('@lesson a type whose period is a deadline keeps the day it names as the record\'s period, labelled by it, and its field as a value; a record stating none has no period, never the event\'s; the prompt tells a deadline from when a record holds', async () => {
    assert.deepEqual(typeOf('requirement').period, { by: 'deadline' }, 'the base requirement\'s period: its deadline');
    const applies = { from: '2026-03-02', to: null, label: 'from 2 March' };
    const { result, model } = await extract([
        record('requirement', { party: TENANT, requirement: 'file the rent return', deadline: '2026-04-01' }, { passage: 1, event: applies }),
        record('requirement', { party: TENANT, requirement: 'return the keys', deadline: '+1 day' }, { passage: 1, event: applies }),
        record('requirement', { party: TENANT, requirement: 'keep the depot insured' }, { passage: 1, event: applies }),
    ], { day: '2026-03-02' });
    assert.deepEqual(result.records.map((r) => [r.fields.deadline ?? null, r.eventPeriod]), [
        ['2026-04-01', { from: '2026-04-01', to: '2026-04-02', label: '2026-04-01' }], ['2026-03-03', { from: '2026-03-03', to: '2026-03-04', label: '2026-03-03' }],
        [null, null],
    ]);
    const shown = JSON.parse(model.calls[0]!.prompt.split('\n').find((line) => line.startsWith('[{"name":'))!) as Array<{ name: string; period?: string }>;
    assert.deepEqual(['requirement', 'organization_fact'].map((name) => shown.find((t) => t.name === name)?.period), [
        'the record\'s deadline is its field deadline: the day by which what it states is due, a value of it, never when it holds',
        'the record\'s date is its field as_of',
    ]);
});

// @lesson -- a record's personal values with no owner. Red with a row of one person's values written unowned (subjects.ts, the row's
// one person): the tenant's rent and deposit come back unowned, where a row of one person makes them hers; red with the type's
// personal values not read: the agreement's deposit comes back unowned, the model having named an organisation as its subject.
test('value subjects: a two-person row attributes each value -- its type first, then the model --; a one-person row\'s values are hers; an unattributable value is unowned; a row of no person, none', async () => {
    const { result } = await extract([
        record('agreement', { parties: [TENANT, GUARANTOR], object: 'the guarantee', amount: DEPOSIT, date: '2021-03-01' }, {
            passage: 3, statement: `${TENANT} and ${GUARANTOR} agree on ${DEPOSIT}; ${GUARANTOR} earns ${SALARY}; the rent is ${RENT}.`,
            attribution: [{ value: SALARY, subjects: [GUARANTOR] }, { value: DEPOSIT, subjects: [LANDLORD] }],
        }),
        record('financial_item', { item: 'rent', amount: RENT, party: TENANT }, { passage: 2, statement: `${TENANT} pays ${RENT} and leaves ${DEPOSIT}.` }),
        record('financial_item', { item: 'turnover', amount: PAID[2], party: LANDLORD }, { passage: 4, statement: `${TENANT} is told ${LANDLORD} earns ${PAID[2]}.` }),
        record('financial_item', { item: 'turnover', amount: PAID[2], party: LANDLORD }, { passage: 4, statement: `${LANDLORD} earns ${PAID[2]}.` }),
    ]);
    const [two, one, organisation, nobody] = result.records;
    assert.deepEqual(two!.valueSubjects, { [DEPOSIT]: [TENANT, GUARANTOR].sort(), [RENT]: 'unowned', [SALARY]: [GUARANTOR] });
    assert.deepEqual(one!.valueSubjects, { [DEPOSIT]: [TENANT], [RENT]: [TENANT] });
    assert.deepEqual(organisation!.valueSubjects, { [PAID[2]]: 'nobody' }, 'the type says whose: an organisation\'s figure is no person\'s');
    assert.equal(nobody!.valueSubjects, null);
    for (const row of result.records) assert.equal(valueSubjectsOk(row.valueSubjects, [...row.tags, ...row.erasureKeys]), null);
});

/** A section of one passage and the one record the model writes of it, under `type`, its statement and its evidence the passage's text. */
async function oneRecord(type: TypeContract, fields: Record<string, unknown>, text: string, attribution: readonly unknown[] = []) {
    const model = modelDouble({ records: [{ type: type.typeName, fields, participants: [], statement: text, evidence: text, passage: 1, event: { from: null, to: null, label: null }, attribution }], passages: [] });
    const result = await extractRecords({ model: model.model, maskDerived: maskerDouble({ forms: FORMS }).maskDerived }, {
        section: [passage(1, 1, text)], brief: null, briefWrite: null, types: [type], documentId: DOCUMENT_ID, project: null,
    });
    for (const row of result.records) assert.equal(recordChk(row), null, `${row.memoryType}: ${recordChk(row)}`);
    return result;
}

// @lesson -- red with a value's subjects the first personal field's (records.ts, byTypeOf): the amount two fields give to two persons
// is the first's, and in the type's reversed order the second's -- an erasure of either taking it from the other; red with the
// subjects cut to their bound: the amount of eighteen persons kept, where its record is refused.
test('a value two personal fields hold is the persons\' of both, whatever the order of its type\'s entries, one entry giving its one person; past sixteen persons together the record is refused, never cut', async () => {
    const [first, second] = [tier12Tag('PERSON', '1111111111111111'), tier12Tag('PERSON', '2222222222222222')];
    const amount = tier3Tag('AMOUNT', PAGE_ONE, 9);
    const shared: TypeContract = {
        typeName: 'test_shared_value', version: 1, origin: 'auto', standard: null, description: 'TEST A value of two owners.',
        fields: [{ name: 'first', type: 'entity', description: 'TEST first owner', required: false }, { name: 'second', type: 'entity', description: 'TEST second owner', required: false },
            { name: 'first_amount', type: 'amount', description: 'TEST first value', required: false }, { name: 'second_amount', type: 'amount', description: 'TEST second value', required: false }],
        unitKey: [], personalValues: [{ field: 'first_amount', person: 'first' }, { field: 'second_amount', person: 'second' }], period: null, succession: 'each', subject: [], reference: null, commonOrder: false,
    };
    const subjects = async (personalValues: TypeContract['personalValues']) => (await oneRecord({ ...shared, personalValues }, { first, second, first_amount: amount, second_amount: amount },
        `TEST ${first} receives ${amount}; ${second} receives ${amount}.`, [{ value: amount, subjects: [first, second] }])).records[0]?.valueSubjects?.[amount];
    assert.deepEqual(await subjects(shared.personalValues), [first, second].sort());
    assert.deepEqual(await subjects([...shared.personalValues].reverse()), [first, second].sort(), 'the type\'s entries in the reversed order, the same');
    assert.deepEqual(await subjects([shared.personalValues[0]!]), [first], 'the control: one entry, its one person, whatever the model says');
    // Two list fields of nine persons each, one value for both: eighteen subjects, past the bound together, each list alone within it.
    const nine = (from: number) => Array.from({ length: 9 }, (_, i) => tier12Tag('PERSON', (from + i).toString(16).padStart(16, '0')));
    const [payers, payees] = [nine(0x100), nine(0x200)];
    const crowd: TypeContract = {
        typeName: 'test_crowd_value', version: 1, origin: 'auto', standard: null, description: 'TEST A value of many owners.',
        fields: [{ name: 'payers', type: 'list', description: 'TEST who pay', required: false }, { name: 'payees', type: 'list', description: 'TEST who are paid', required: false },
            { name: 'paid', type: 'amount', description: 'TEST the sum paid', required: false }, { name: 'received', type: 'amount', description: 'TEST the sum received', required: false }],
        unitKey: [], personalValues: [{ field: 'paid', person: 'payers' }, { field: 'received', person: 'payees' }], period: null, succession: 'each', subject: [], reference: null, commonOrder: false,
    };
    const crowded = async (personalValues: TypeContract['personalValues']) => oneRecord({ ...crowd, personalValues }, { payers, payees, paid: amount, received: amount },
        `TEST ${payers.join(', ')} pay ${amount} to ${payees.join(', ')}.`);
    const both = await crowded(crowd.personalValues);
    assert.deepEqual([both.records.length, both.counts.subjectsRefused], [0, 1], 'eighteen persons together: the record refused, never cut');
    for (const entry of crowd.personalValues) {
        const alone = await crowded([entry]);
        assert.equal((alone.records[0]?.valueSubjects?.[amount] as readonly string[] | undefined)?.length, 9, `the control: ${entry.person} alone, nine persons, kept`);
    }
});

// @lesson -- a name the source covers with a tag, written out in a record's field or statement, is never stored nor embedded. Red
// with the statement kept as the model wrote it (records.ts, `m.statement` as `r.generated.statement`): the guarantor's name and the
// tenant's in clear in the stored statement.
test('every generated text of a section\'s records goes through derived.mask before it is returned, a section within the bounds as one derived write; a name the source covered is stored as its tag', async () => {
    const { result, masker, model } = await extract([
        record('person_role', { holder: GUARANTOR, role: 'guarantor of Ysolde Marrick', organization: LANDLORD, start_date: '2019', end_date: '2021' }, {
            passage: 3, statement: 'Corvane Ashby guarantees the rent of Ms Marrick.', participants: [{ tag: GUARANTOR, role: 'surety for Ysolde Marrick', from: null, to: null }],
            event: { from: null, to: null, label: 'while Corvane Ashby guarantees' },
        }),
        record('event', { name: 'the handover', date: '2020-03-11' }, { passage: 1, event: { from: '2020-03-11', to: '2020-03-11', label: null } }),
    ]);
    assert.equal(model.calls.length, 1, MODEL_DOUBLE);
    assert.equal(masker.calls.length, 1, `${MASKER_DOUBLE}: one derived write for the section`);
    const [role] = result.records;
    assert.equal(role!.statement, `${GUARANTOR} guarantees the rent of ${TENANT}.`);
    assert.equal(role!.fields.role, `guarantor of ${TENANT}`);
    assert.deepEqual(role!.participants.map((p) => p.role), [`surety for ${TENANT}`, 'holder', 'organization']);
    assert.ok(role!.vectorText.startsWith(role!.statement));
    for (const name of ['Ashby', 'Marrick', 'Ysolde', 'Corvane']) assert.ok(!JSON.stringify(result).includes(name), name);
    // Every string the stage stores of a record that the model generated is one the masker handed back; the dates written apart were
    // handed to it too.
    const masked = new Set(textsMasked(masker.calls));
    for (const row of result.records) {
        for (const s of [row.statement, ...Object.values(row.fields).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : [])), ...row.participants.filter((p) => !TYPES.some((t) => t.fields.some((f) => f.name === p.role))).map((p) => p.role)]) {
            assert.ok(masked.has(s), `not handed back by ${MASKER_DOUBLE}: ${s}`);
        }
    }
    assert.ok(['2020-03-11', '2019', '2021', 'while Corvane Ashby guarantees'].every((s) => textsHanded(masker.calls).includes(s)));
    // Its source: the section's passages and the brief, the writes they come from, and the passage most of its records cite.
    const { source } = masker.calls[0]!;
    assert.deepEqual(source.texts, [...SECTION.map((p) => p.text), ...textsOf(BRIEF).map((t) => t.text)]);
    assert.deepEqual(source.writes, [PAGE_ONE, PAGE_TWO, BRIEF_WRITE]);
    assert.ok(source.context === LEASE[2]!.text || source.context === LEASE[0]!.text);
    assert.deepEqual(result.records.map((r) => r.tier3Ns), [result.writes[0]!.namespace, result.writes[0]!.namespace]);
    // A date the masker masks -- read as a date of birth -- is no bound: the period is unknown, and the date stored nowhere. The masker
    // masks a value under its derived write's own namespace (rule 3), the one value of a namespace no source shows a record may hold.
    const born = tier3Tag('DOB', 'c0c0c0c0c0c0c0c0', 1);
    const read = await extract([record('event', { name: 'the handover', date: '2020-03-11' }, { passage: 1, event: { from: '2020-03-11', to: null, label: null } })],
        { script: { forms: FORMS, values: { '2020-03-11': born }, namespace: 'c0c0c0c0c0c0c0c0' } });
    assert.deepEqual([read.result.records[0]!.eventPeriod, read.result.records[0]!.fields.date], [null, born]);
});

// @lesson -- red with a text of a record changed once the masker answered it (records.ts, shape's `m`): a statement, a field, a role and a
// label are stored that the masker handed back for none, and no entry the record keeps vouches for their words where a later call reads them.
test('@lesson each text of a record is stored as the masker answered it, whatever brackets it holds -- its statement, its fields, a role, its period\'s label --, its entries those of every text stored', async () => {
    const wordsOf = (text: string): readonly string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];
    const { result } = await extract([record('lease_payment', { payer: TENANT, paid_on: '2021-03-01', label: 'Ledger [LEDGER_7 torn', note: 'wax [PERSON_12] quilted' }, {
        statement: 'A rent [RENT_2 quire.', participants: [{ tag: TENANT, role: 'payer by the [HALL_3 sconce', from: null, to: null }],
        event: { from: null, to: null, label: 'the day of [RITE_4 censer' },
    })], { script: { forms: FORMS, vocabulary: wordsOf } });
    const [row] = result.records;
    assert.deepEqual([row?.statement, row?.fields.label, row?.fields.note, row?.eventPeriod?.label, row?.participants.map((p) => p.role)],
        ['A rent [RENT_2 quire.', 'Ledger [LEDGER_7 torn', 'wax [PERSON_12] quilted', 'the day of [RITE_4 censer', ['payer by the [HALL_3 sconce', 'payer']], MASKER_DOUBLE);
    const texts = [row!.statement, ...Object.values(row!.fields).map(String), row!.participants[0]!.role, row!.eventPeriod!.label];
    for (const text of texts) for (const word of wordsOf(text)) assert.ok(row!.vocabulary.entries.includes(word), `no entry of "${word}", which the record shows: ${text}`);
});

test('a record is held to its type and its section: a type not given dropped, a field of no field of its type dropped, a participant that is no tag the section or the brief shows dropped, each counted; two roles of one participant two rows; the finding\'s claimant a participant of its field', async () => {
    const stranger = tier12Tag('PERSON', '9999999999999999');
    const { result } = await extract([
        record('lease_clause', { text: 'x' }),
        { ...record('finding', { topic: 'the rent', finding: 'it is fair', method: 'a survey', claimed_by: LANDLORD }), passage: 1 },
        { ...record('financial_item', { item: 'rent', amount: RENT, party: TENANT }), fields: { item: 'rent', amount: RENT, party: TENANT, source: 'the lease', currency: { code: 'x' } } },
        record('agreement', { parties: [TENANT, LANDLORD], object: 'the depot', date: '2021-03-01' }, {
            passage: 1, participants: [{ tag: TENANT, role: 'tenant' }, { tag: TENANT, role: 'occupier' }, { tag: TENANT, role: 'tenant' }, { tag: stranger, role: 'witness' },
                { tag: 'Ysolde Marrick', role: 'tenant' }, { tag: RENT, role: 'rent' }],
        }),
        record('measurement', { subject: 'the depot', metric: 'area', value: 12345678901234567890, unit: 'square metres', period: '2021' }, { passage: 1 }),
        'no record', { type: 'event' },
    ]);
    assert.deepEqual([result.counts.unknownType, result.counts.fieldsDropped, result.counts.participantsDropped, result.counts.malformed, result.counts.noPassage],
        [1, 2, 3, 1, 1]);
    const [finding, item, agreement, measurement] = result.records;
    assert.deepEqual(finding!.fields, { topic: 'the rent', finding: 'it is fair', method: 'a survey', claimed_by: LANDLORD });
    assert.deepEqual(finding!.participants.map((p) => [p.participant, p.role]), [[LANDLORD, 'claimed_by']], 'the claimant, by its field\'s name');
    assert.deepEqual(Object.keys(item!.fields).sort(), ['amount', 'item', 'party'], 'no `source`, which the kernel reserves, nor an object');
    assert.deepEqual(agreement!.participants.map((p) => [p.ordinal, p.participant, p.role]), [
        [1, TENANT, 'tenant'], [2, TENANT, 'occupier'], [3, TENANT, 'parties'], [4, LANDLORD, 'parties'],
    ]);
    assert.deepEqual(measurement!.fields.value, '12345678901234567000', 'a number past a double\'s exact range written as its string');
});

test('every row of a section holds to the CHECKs it meets; its tags every identity of its texts and its participants', async () => {
    const { result } = await extract([
        record('agreement', { parties: [TENANT, LANDLORD], object: 'the lease of the depot', terms: `a rent of ${RENT}`, amount: RENT, date: '2021-03-01' }, {
            passage: 1, evidence: `between ${LANDLORD} and ${TENANT}`, statement: `${LANDLORD} lets the depot to ${TENANT} for ${RENT}.`,
            participants: [{ tag: TENANT, role: `tenant of ${LANDLORD}`, from: '2021-03-01', to: null }],
        }),
        record('contact_point', { entity: GUARANTOR, purpose: 'the guarantee', address: `born ${BIRTH}` }, { passage: 3, evidence: `${GUARANTOR}, born on ${BIRTH}` }),
        // Its evidence alone names the depot: the row's tags hold it all the same, as the erasure finds a row by its handles.
        record('finding', { topic: 'the lease', finding: 'it is dated' }, { passage: 1, evidence: `Lease of the depot at ${DEPOT}, dated 1 March 2021`, statement: 'The lease is dated.' }),
    ]);
    assert.equal(result.records.length, 3);
    const [agreement, contact, finding] = result.records;
    assert.deepEqual(agreement!.tags, [LANDLORD, TENANT].sort());
    assert.deepEqual(contact!.tags, [GUARANTOR]);
    assert.deepEqual(finding!.tags, [DEPOT]);
    assert.deepEqual(contact!.valueSubjects, { [BIRTH]: [GUARANTOR] }, 'the type says the address is the entity\'s');
    for (const row of result.records) {
        assert.equal(row.documentId, DOCUMENT_ID);
        assert.equal(recordChk(row), null);
    }
});

/** A name a profile left in clear and the keys derived.mask hands back for a text that keeps it so, or a passage's own keys: by a hex digit. */
const keysOf = (digit: string) => ({ erasureKeys: [`ek1_${digit.repeat(64)}`], pieceKeys: [`ec1_${digit.repeat(64)}`] });
const unionOf = (...keys: ReturnType<typeof keysOf>[]) => ({ erasureKeys: keys.flatMap((k) => k.erasureKeys).sort(), pieceKeys: keys.flatMap((k) => k.pieceKeys).sort() });

// @lesson -- a record's keys are those derived.mask hands back for its own texts, never the union of its section's passages' and the
// brief's: a name its statement keeps in clear is found by her erasure, and a record naming no one is not found by another's. Red with
// the section's union (records.ts, a row's keys): both rows hold both passages' keys and none of their texts'.
test('a record\'s keys are those derived.mask handed back for the texts it stores, and its evidence\'s passage\'s where it keeps one: never another record\'s nor another passage\'s', async () => {
    const [N1, N2, N3] = ['TEST Orrin Vesk', 'TEST Maelis Dorne', 'TEST Ivo Carrow'];
    const [K1, K2, K3, KP1, KP2] = ['1', '2', '3', '4', '5'].map(keysOf) as [ReturnType<typeof keysOf>, ReturnType<typeof keysOf>, ReturnType<typeof keysOf>, ReturnType<typeof keysOf>, ReturnType<typeof keysOf>];
    const section = [passage(1, 1, `TEST ${TENANT} signed the lease of the depot.`, KP1), passage(2, 1, `TEST The rent is ${RENT}.`, KP2)];
    const { result, masker } = await extract([
        record('finding', { topic: 'the lease', finding: 'it is signed' }, { passage: 1, statement: `${N1} witnessed the signing.`, evidence: `${TENANT} signed the lease` }),
        record('event', { name: `TEST the visit of ${N2}`, date: '2021-03-01' }, {
            passage: 2, statement: 'TEST A visit took place.', participants: [{ tag: TENANT, role: `host of ${N3}`, from: null, to: null }],
        }),
    ], { section, script: { forms: FORMS, keys: { [N1]: K1, [N2]: K2, [N3]: K3 } } });
    // The control: one write for the section, and derived.mask handed back each name's keys for the text that keeps it.
    assert.equal(masker.calls.length, 1, MASKER_DOUBLE);
    for (const k of [K1, K2, K3]) assert.ok(masker.calls[0]!.results.some((r) => r.erasureKeys.includes(k.erasureKeys[0]!)), `${MASKER_DOUBLE}: ${k.erasureKeys[0]}`);
    const [witnessed, visit] = result.records;
    assert.deepEqual([witnessed!.evidence, visit!.evidence], [`${TENANT} signed the lease`, null], 'the control: the first keeps its evidence, the second none');
    assert.deepEqual({ erasureKeys: witnessed!.erasureKeys, pieceKeys: witnessed!.pieceKeys }, unionOf(K1, KP1), 'its statement\'s, and its evidence\'s passage\'s');
    assert.deepEqual({ erasureKeys: visit!.erasureKeys, pieceKeys: visit!.pieceKeys }, unionOf(K2, K3), 'its field\'s and its role\'s; its passage\'s none, no evidence kept');
});

/** A record of the catalog's finding, its statement `statement`, of the passage given or of the schedule: many fill the masker's bounds. */
const finding = (i: number, statement: string, passage = 4) => record('finding', { topic: `TEST topic ${i}`, finding: 'TEST it holds' }, { passage, statement });

// @lesson -- red with a section's records masked as one derived write (records.ts, maskedInChunks): sixty records of 405 units each, past
// the masker's 20,000 units together, went in one call the masker refuses, and the section's paid answer with it; red with the packer
// admitting any size: a call past the units.
test('a section\'s records are masked in derived writes each within the masker\'s units, records whole: sixty dense ones all kept, in two writes or more, each record naming the write that masked its texts', async () => {
    // Their passage longer than a records write's context: the context its first 3,000 characters.
    const long = passage(5, 2, `TEST The notes of the year. ${'y'.repeat(4_000)}`);
    const { result, masker } = await extract(Array.from({ length: MAX_RECORDS }, (_, i) => finding(i, `TEST ${i} ${'x'.repeat(400)}`, 5)), { section: [...SECTION, long] });
    assert.ok(masker.calls.length >= 2, `${masker.calls.length} writes`);
    for (const call of masker.calls) {
        const units = derivedProse(call.source.context, call.derived.flatMap((d) => ('text' in d ? [d.text] : []))).length;
        assert.ok(units <= MAX_CONTENT_UNITS, `a write of ${units} units, as the masker counts them`);
        assert.equal(call.source.context, long.text.slice(0, 3_000), 'its context the start of its records\' passage, 3,000 characters');
    }
    assert.deepEqual([result.records.length, result.counts.tooLong], [MAX_RECORDS, 0], 'every record kept');
    // Each record names the write whose call held its texts, and every write saved is one a record names.
    assert.deepEqual(result.writes.map((w) => w.namespace), masker.calls.map((_, i) => `d${String(i + 1).padStart(15, '0')}`));
    for (const row of result.records) {
        const call = masker.calls[result.writes.findIndex((w) => w.namespace === row.tier3Ns)];
        assert.ok(call?.derived.some((d) => 'text' in d && d.text === row.statement), `${row.statement.slice(0, 8)} masked by the write it names`);
    }
});

// @lesson -- red with the masker's refusal of a write past a bound only it counts failing the section (records.ts, maskedInChunks): the
// records it would take in halves lost with the paid answer; red with a record past the bounds alone failing it, where it is counted.
test('a write the masker refuses past a bound only it counts is sent again in halves, every record kept; a record past the bounds alone is refused and counted, the others kept', async () => {
    // derived.mask as a double that refuses a write of more than eight records -- standing for its tokens, which the core never counts --
    // and any write holding the record it refuses whatever its company.
    const inner = maskerDouble({ forms: FORMS });
    const refused: number[] = [];
    const maskDerived: MaskDerived = async (derived, source) => {
        const records = derived.filter((d) => 'text' in d && d.text.startsWith('TEST dense')).length;
        if (records > 8 || derived.some((d) => 'text' in d && d.text.startsWith('TEST refused'))) {
            refused.push(records);
            throw new DerivedPastBounds('content_too_long');
        }
        return inner.maskDerived(derived, source);
    };
    const answer = [...Array.from({ length: 20 }, (_, i) => finding(i, `TEST dense ${i}.`)), finding(20, 'TEST refused whatever it holds.'),
        ...Array.from({ length: 3 }, (_, i) => finding(21 + i, `TEST dense ${21 + i}.`))];
    const result = await extractRecords({ model: modelDouble({ records: answer, passages: [] }).model, maskDerived }, {
        section: SECTION, brief: BRIEF, briefWrite: BRIEF_WRITE, types: TYPES, documentId: DOCUMENT_ID, project: PROJECT,
    });
    assert.ok(refused[0]! > 8, 'the control: the first write, of every record, refused');
    assert.deepEqual([result.records.length, result.counts.tooLong, result.counts.kept], [23, 1, 23], 'the one refused alone counted, every other kept');
    assert.deepEqual(result.records.map((r) => r.statement), answer.filter((_, i) => i !== 20).map((r) => r.statement), 'in the answer\'s order');
    for (const call of inner.calls) assert.ok(call.derived.filter((d) => 'text' in d && d.text.startsWith('TEST dense')).length <= 8);
    // The record refused alone was sent with its context, then once more without it.
    assert.deepEqual(refused.slice(-2), [0, 0]);
    for (const row of result.records) assert.equal(recordChk(row), null);
});

// @lesson -- red with a write the masker had no time for failing the version's (records.ts, maskedInChunks, pastItsTime): a masker with much to do refuses a
// dense section's write at its deadline, and the answers paid for it are lost; red with the next writes as large (`units`): each loses its time again.
test('@lesson a write the masker has no time for is sent again in halves, every record kept, and the writes after it, another section\'s too, are no larger; a record alone it has no time for is its refusal', async () => {
    const inner = maskerDouble({ forms: FORMS });
    for (const why of ['deadline_passed', 'ner_timeout', 'content_too_slow'] as const) {
        const [asked, sizes] = [{ n: 0 }, [] as number[]];
        // A masker that has the time for no more than six records at once.
        const maskDerived: MaskDerived = async (derived, source) => {
            const records = derived.filter((d) => 'text' in d && d.text.startsWith('TEST dense')).length;
            sizes.push(records);
            if (records > 6) throw new MaskerRefused(why);
            return inner.maskDerived(derived, source);
        };
        const model = modelDouble({ records: Array.from({ length: 20 }, (_, i) => finding(i, `TEST dense ${i}.`)), passages: [] }).model;
        const input = { section: SECTION, brief: BRIEF, briefWrite: BRIEF_WRITE, types: TYPES, documentId: DOCUMENT_ID, project: PROJECT };
        const units = { most: MAX_CONTENT_UNITS };
        const [first] = await maskRecords(maskDerived, input, [await askForRecords(model, input)], units);
        assert.deepEqual([first!.records.length, first!.counts.tooLong, first!.counts.kept], [20, 0, 20], why);
        const refused = sizes.filter((n) => n > 6).length;
        sizes.length = 0;
        const [other] = await maskRecords(maskDerived, input, [await askForRecords(model, input)], units);
        assert.ok(refused > 0 && other!.records.length === 20 && sizes.every((n) => n <= 6), `${why}: ${refused} refused, then ${sizes.join(', ')}`);
        const alone = modelDouble({ records: [finding(0, 'TEST dense alone.')], passages: [] }).model;
        await assert.rejects(extractRecords({ model: alone, maskDerived: async () => { asked.n += 1; throw new MaskerRefused(why); } }, input),
            (error: unknown) => error instanceof MaskerRefused && error.refusal === why);
        assert.equal(asked.n, 1, 'asked once: the attempt\'s to try again, as any refusal of the masker\'s');
    }
});

test('the call: the extraction\'s purpose, its caller, no model of its own, the time it is given, its caller going on past its failure, a strict schema of the types and the section\'s ordinals; the prompt holds the brief, the types, the passages and the rules; at most MAX_RECORDS records', async () => {
    const { model, result } = await extract(Array.from({ length: MAX_RECORDS + 3 }, () => record('finding', { topic: 't', finding: 'f' }, { passage: 1 })), { timeoutMs: 61_000 });
    const [call] = model.calls;
    assert.deepEqual([call!.caller, call!.purpose, call!.model, call!.temperature, call!.timeoutMs, call!.callerGoesOn, call!.project], [`${RECORDS_CALLER}${DOCUMENT_ID}`, 'extraction', null, null, 61_000, true, PROJECT]);
    const records = (call!.schema!.schema as { properties: { records: { items: { anyOf: Array<{ properties: { type: { enum: string[] }; passage: { enum: number[] }; fields: { required: string[] } } }> } } } })
        .properties.records.items.anyOf;
    assert.deepEqual(records.map((r) => r.properties.type.enum[0]), TYPES.map((t) => t.typeName));
    assert.deepEqual(records[0]!.properties.passage.enum, [1, 2, 3, 4]);
    assert.deepEqual(records.find((r) => r.properties.type.enum[0] === 'finding')!.properties.fields.required, ['topic', 'finding', 'method', 'claimed_by']);
    for (const part of [MASKED_TEXT_RULES, JSON.stringify(BRIEF), '<passage ordinal="4" page="2">', SCHEDULE.text, '"lease_payment"', 'the record\'s period runs from its field start_date to its field end_date']) {
        assert.ok(call!.prompt.includes(part), part);
    }
    assert.deepEqual([result.records.length, result.counts.beyondBound], [MAX_RECORDS, 3]);
    // No type to fill: no call; the passages are attributed all the same.
    const none = await extractRecords({ model: modelDouble({}).model, maskDerived: maskerDouble().maskDerived }, {
        section: LEASE, brief: null, briefWrite: null, types: [], documentId: DOCUMENT_ID, project: null,
    });
    assert.deepEqual([none.records, none.writes, none.passageSubjects.size], [[], [], 3]);
});

test('the passages\' attribution: each passage that names a person, its values\' subjects -- the model\'s, else the one person\'s, else unowned --; a passage of no person, none', async () => {
    const both = passage(5, 2, `${TENANT} and ${GUARANTOR} share ${tier3Tag('AMOUNT', PAGE_TWO, 7)}; ${GUARANTOR} owes ${tier3Tag('AMOUNT', PAGE_TWO, 8)}.`);
    const { result } = await extract([], {
        section: [...SECTION, both],
        passages: [{ passage: 5, attribution: [{ value: tier3Tag('AMOUNT', PAGE_TWO, 7), subjects: [TENANT, GUARANTOR] }] }, { passage: 77, attribution: [] }],
    });
    assert.deepEqual(Object.fromEntries(result.passageSubjects), {
        1: {}, 2: { [DEPOSIT]: [TENANT], [RENT]: [TENANT] }, 3: { [SALARY]: [GUARANTOR], [BIRTH]: [GUARANTOR] },
        5: { [tier3Tag('AMOUNT', PAGE_TWO, 7)]: [TENANT, GUARANTOR].sort(), [tier3Tag('AMOUNT', PAGE_TWO, 8)]: 'unowned' },
    });
    assert.equal(result.passageSubjects.has(4), false, 'the schedule names no person');
    for (const [ordinal, subjects] of result.passageSubjects) {
        const p = [...SECTION, both].find((x) => x.ordinal === ordinal)!;
        assert.equal(valueSubjectsOk(subjects, [...p.tags, ...p.erasureKeys]), null);
    }
});

test('@lesson two entries the model gives for one passage are joined as two for one value are: each value\'s subjects together, nobody only where every entry says it, in either order', async () => {
    const [seven, eight, nine] = [7, 8, 9].map((n) => tier3Tag('AMOUNT', PAGE_TWO, n)) as [string, string, string];
    const shared = passage(5, 2, `${TENANT} and ${GUARANTOR} share ${seven}; ${GUARANTOR} owes ${eight}; ${TENANT} holds ${nine}.`);
    const entries = [
        { passage: 5, attribution: [{ value: seven, subjects: [TENANT] }, { value: nine, subjects: [TENANT] }] },
        { passage: 5, attribution: [{ value: seven, subjects: [GUARANTOR] }, { value: eight, subjects: ['nobody'] }, { value: nine, subjects: ['nobody'] }] },
    ];
    for (const [order, passages] of [['as given', entries], ['reversed', [...entries].reverse()]] as const) {
        const { result } = await extract([], { section: [...SECTION, shared], passages });
        assert.deepEqual(result.passageSubjects.get(5), { [seven]: [TENANT, GUARANTOR].sort(), [eight]: 'nobody', [nine]: [TENANT] }, order);
        assert.equal(valueSubjectsOk(result.passageSubjects.get(5)!, [...shared.tags, ...shared.erasureKeys]), null);
    }
});

test('a record holding a Tier 3 value of a namespace the core registered for none of the section\'s writes is refused whole and counted -- never one the job or the answer declares -- and a value of a write the core sent is kept', async () => {
    // A value of another document's write, which derived.mask would write REDACTED: a masker that lets it through stands for one that
    // erred, so that what the writer holds itself is seen alone.
    const FOREIGN = tier3Tag('AMOUNT', 'f0f0f0f0f0f0f0f0', 1);
    const model = modelDouble({
        records: [
            record('financial_item', { item: 'the rent', amount: PAID[0] }, { statement: `The rent paid was ${PAID[0]}.`, passage: 4 }),
            record('financial_item', { item: 'the deposit', amount: FOREIGN }, { statement: `The deposit was ${FOREIGN}.`, passage: 4 }),
        ],
        passages: [],
    });
    const masker = maskerDouble({ forms: FORMS });
    const lettingThrough: typeof masker.maskDerived = async (derived, from) => {
        const answered = await masker.maskDerived(derived, from);
        return { ...answered, results: answered.results.map((r, i) => {
            const sent = derived[i]!;
            return 'masked' in r && 'text' in sent && sent.text.includes(FOREIGN) ? { ...r, masked: sent.text } : r;
        }) };
    };
    const result = await extractRecords({ model: model.model, maskDerived: lettingThrough }, {
        section: SECTION, brief: BRIEF, briefWrite: BRIEF_WRITE, types: TYPES, documentId: DOCUMENT_ID, project: PROJECT,
    });
    // The controls: the model wrote the foreign value, derived.mask's double would have written it REDACTED, and the masker let it through.
    assert.ok(textsHanded(masker.calls).some((text) => text.includes(FOREIGN)), `${MASKER_DOUBLE}: the foreign value handed to it`);
    assert.ok(!textsMasked(masker.calls).some((text) => text.includes(FOREIGN)), `${MASKER_DOUBLE}: which writes it REDACTED`);
    assert.equal(result.writes.length, 1);
    assert.deepEqual(result.records.map((r) => r.statement), [`The rent paid was ${PAID[0]}.`], 'the record of the write the core sent kept, the other refused');
    assert.equal(result.counts.foreignValueRefused, 1);
    assert.equal(result.counts.kept, 1);
    assert.ok(!JSON.stringify(result.records).includes(FOREIGN), 'no row holds the foreign value');
});

// The section's texts come back as the registry holds the identities its write proposes (derivedWrite.ts, heldAs here): the landlord,
// which the section shows an organization, held a person. What the model copied of the section -- a participant's tag, an identity a
// field holds, a subject of its attribution -- is read so too (derived.ts, retypingOf), and the rent the model gave the landlord is its,
// a person's. @lesson -- a record's participants, tags and attribution are read off the record as it is stored, never as the model
// wrote what it copied of the section.
test('a participant, an identity a field holds and a subject the model copied of the section, whose identity the write proposes under another type than the registry\'s, are read as the registry holds it', async () => {
    const PERSON_LANDLORD = tier12Tag('PERSON', '3333cccc4444dddd');
    const model = modelDouble({ records: [record('event', { name: 'the signing', date: '2021-03-01', participants: [TENANT, LANDLORD], outcome: `the rent of ${RENT} agreed` }, {
        participants: [{ tag: LANDLORD, role: 'landlord', from: null, to: null }], attribution: [{ value: RENT, subjects: [LANDLORD] }],
    })], passages: [] });
    const masker = maskerDouble({ forms: FORMS });
    const result = await extractRecords({ model: model.model, maskDerived: heldAs(masker.maskDerived, new Map([['3333cccc4444dddd', 'PERSON']])) }, {
        section: SECTION, brief: BRIEF, briefWrite: BRIEF_WRITE, types: TYPES, documentId: DOCUMENT_ID, project: PROJECT,
    });
    const [row] = result.records;
    assert.deepEqual(row!.fields.participants, [TENANT, PERSON_LANDLORD], 'the control: the texts retyped');
    assert.deepEqual(row!.participants.map((p) => [p.participant, p.role]), [[PERSON_LANDLORD, 'landlord'], [TENANT, 'participants'], [PERSON_LANDLORD, 'participants']],
        'the landlord a participant as the registry holds it, by the model\'s role and by its field\'s');
    assert.deepEqual(row!.tags, [PERSON_LANDLORD, TENANT].sort(), 'the tags the registry\'s, the masker\'s type nowhere');
    assert.deepEqual(row!.valueSubjects, { [RENT]: [PERSON_LANDLORD] }, 'the rent the landlord\'s, as the model said');
    assert.equal(recordChk(row!), null);
});

test('@lesson a value a records write minted and the masker marked a person\'s is never nobody\'s: the type\'s nobody for it, or the model\'s, falls to the next rule, as for a value a page marked', async () => {
    const minted = tier3Tag('DOB', 'd000000000000001', 1);
    const registration: TypeContract = {
        typeName: 'test_registration', version: 1, origin: 'auto', standard: null, description: 'TEST A registration and its holder.',
        fields: [{ name: 'holder', type: 'entity', description: 'TEST who holds it', required: false }, { name: 'born', type: 'string', description: 'TEST a date of birth it states', required: false }],
        unitKey: [], personalValues: [{ field: 'born', person: 'holder' }], period: null, succession: 'each', subject: [], reference: null, commonOrder: false,
    };
    const text = `TEST ${TENANT} registered the depot of ${LANDLORD}.`;
    const run = async (marked: boolean, attribution: readonly unknown[]) => {
        const model = modelDouble({ records: [{
            type: registration.typeName, fields: { holder: LANDLORD, born: '14 March 1980' }, participants: [], statement: `TEST ${TENANT} registered it, born on 14 March 1980.`,
            evidence: text, passage: 1, event: { from: null, to: null, label: null }, attribution,
        }], passages: [] });
        const masker = maskerDouble({ forms: FORMS, values: { '14 March 1980': minted }, ...(marked ? { personal: [minted] } : {}) });
        const result = await extractRecords({ model: model.model, maskDerived: masker.maskDerived }, {
            section: [passage(1, 1, text)], brief: null, briefWrite: null, types: [registration], documentId: DOCUMENT_ID, project: null,
        });
        const [row] = result.records;
        assert.equal(row?.fields.born, minted, 'the control: the date masked under the write\'s own tag');
        assert.equal(recordChk(row!), null);
        return row!.valueSubjects?.[minted];
    };
    assert.deepEqual(await run(true, []), [TENANT], 'the type\'s nobody passed over: the row\'s one person\'s');
    assert.deepEqual(await run(true, [{ value: minted, subjects: ['nobody'] }]), [TENANT], 'the model\'s nobody passed over too');
    assert.equal(await run(false, []), 'nobody', 'the control: unmarked, the type\'s nobody stands');
});

// @lesson -- red with the brief's marks not read by the records' attribution (records.ts, the section's `personal`): a value the brief's
// own write minted and marked a person's, copied into a record, is nobody's by the record's model.
test('@lesson a value the brief marked a person\'s, as stage 2 saved it, is never nobody\'s in a record that copies it: the model\'s nobody falls to the next rule, as for a value a page marked', async () => {
    const born = tier3Tag('DOB', BRIEF_WRITE, 1);
    const note: TypeContract = {
        typeName: 'test_note', version: 1, origin: 'auto', standard: null, description: 'TEST A note on a person.',
        fields: [{ name: 'subject', type: 'entity', description: 'TEST who it is of', required: false }], unitKey: [], personalValues: [], period: null, succession: 'each', subject: [], reference: null, commonOrder: false,
    };
    const text = `TEST ${TENANT} registered the depot of ${LANDLORD}.`;
    const run = async (briefPersonal: readonly string[]) => {
        const model = modelDouble({ records: [{
            type: note.typeName, fields: { subject: TENANT }, participants: [], statement: `TEST ${TENANT} was born on ${born}.`, evidence: text, passage: 1,
            event: { from: null, to: null, label: null }, attribution: [{ value: born, subjects: ['nobody'] }],
        }], passages: [] });
        const result = await extractRecords({ model: model.model, maskDerived: maskerDouble({ forms: FORMS }).maskDerived }, {
            section: [passage(1, 1, text)], brief: { ...BRIEF, summary: `${TENANT}, born on ${born}, leases the depot from ${LANDLORD}.` }, briefWrite: BRIEF_WRITE,
            briefPersonal, types: [note], documentId: DOCUMENT_ID, project: null,
        });
        const [row] = result.records;
        assert.ok(row?.statement.includes(born), 'the control: the record copies the brief\'s value');
        assert.equal(recordChk(row!), null);
        return row!.valueSubjects?.[born];
    };
    assert.deepEqual(await run([born]), [TENANT], 'marked by the brief: the row\'s one person\'s');
    assert.equal(await run([]), 'nobody', 'the control: unmarked, the model\'s nobody stands');
});

// @lesson -- a key of whatever a record states joins two records about two things: two makers' products of one name, each named alone;
// and a person the text names beside a role, or a fact's value names, a participant of the record and of no other unit. Red with the
// subject's rule taken out (records.ts, unitKeyOf): the two products named alone are one unit; red with the record's participants, or
// every field's identities, taken for the key's: the witness one of the role's, the chair one of the organisation's fact.
test('a unit needs its subject: a record that states none of its type\'s subject fields stands alone; the key\'s participants are its key fields\' alone', async () => {
    const { result } = await extract([
        record('product', { name: 'TEST Widget' }, { passage: 1 }),
        record('product', { name: 'TEST Widget' }, { passage: 1 }),
        record('product', { name: 'TEST Widget', manufacturer: LANDLORD }, { passage: 1 }),
        record('person_role', { holder: TENANT, role: 'chair', organization: LANDLORD }, { passage: 1, participants: [{ tag: GUARANTOR, role: 'witness', from: null, to: null }] }),
        record('organization_fact', { organization: LANDLORD, attribute: 'chair', value: TENANT }, { passage: 1 }),
    ]);
    assert.deepEqual(result.records.map((r) => r.unitKey), [
        null, null, ['product', [LANDLORD], { manufacturer: LANDLORD, name: 'TEST Widget' }],
        ['person_role', [LANDLORD, TENANT].sort(byCodePoint), { holder: TENANT, role: 'chair', organization: LANDLORD }],
        ['organization_fact', [LANDLORD], { organization: LANDLORD, attribute: 'chair' }],
    ]);
    assert.ok(result.records[3]!.participants.some((p) => p.participant === GUARANTOR), 'the control: the witness is the record\'s participant');
});

/** A vessel of an invented register: known by its hull number, or by its owner and its name together. */
const VESSEL: TypeContract = {
    typeName: 'test_vessel', version: 1, origin: 'auto', standard: null, description: 'TEST A vessel and what is stated of it.',
    fields: [{ name: 'hull_number', type: 'identifier', description: 'TEST its number', required: false }, { name: 'owner', type: 'entity', description: 'TEST whose', required: false },
        { name: 'name', type: 'string', description: 'TEST what it is called', required: false }, { name: 'tonnage', type: 'number', description: 'TEST how large', required: false }],
    unitKey: ['hull_number', 'owner', 'name'], personalValues: [], period: null, succession: 'state', subject: [['hull_number'], ['owner', 'name']], reference: null, commonOrder: false,
};

// @lesson -- a subject of alternatives read as any one of its fields joins two things one field of a group does not name: two products
// of one maker stating neither their identifier nor their name, at two prices, are one unit. Red with a group read by any one of its
// fields (records.ts, unitKeyOf), and with the product's subject as one field a group (base-vocabulary.json). And a field of another
// group beside the one stated whole splits one thing: a product by its identifier, with its maker and without, is two units. Red with
// the subject's every field it states keyed.
test('a subject is groups of fields, each whole enough: a record stating one field of a group and no whole group stands alone, of any type; one is keyed by the first group it states whole', async () => {
    const { result } = await extract([
        record('product', { manufacturer: LANDLORD, price: 'TEST 1' }, { passage: 1 }),
        record('product', { manufacturer: LANDLORD, price: 'TEST 2' }, { passage: 1 }),
        record('product', { identifier: 'TEST-W-1' }, { passage: 1 }),
        record('test_vessel', { owner: TENANT, tonnage: '900' }, { passage: 1 }),
        record('test_vessel', { owner: TENANT, name: 'TEST Merrow' }, { passage: 1 }),
        record('test_vessel', { hull_number: 'TEST-H-4' }, { passage: 1 }),
        record('product', { identifier: 'TEST-W-1', manufacturer: LANDLORD }, { passage: 1 }),
        record('test_vessel', { hull_number: 'TEST-H-4', owner: TENANT, name: 'TEST Merrow' }, { passage: 1 }),
    ], { types: [...TYPES, VESSEL] });
    assert.deepEqual(result.records.map((r) => r.unitKey), [
        null, null, ['product', [], { identifier: 'TEST-W-1' }],
        null, ['test_vessel', [TENANT], { owner: TENANT, name: 'TEST Merrow' }], ['test_vessel', [], { hull_number: 'TEST-H-4' }],
        ['product', [], { identifier: 'TEST-W-1' }], ['test_vessel', [], { hull_number: 'TEST-H-4' }],
    ]);
});

// @lesson -- a figure's period written as its words splits one flow: "2024" and "FY 2024" read as one interval are one unit. Red with
// the key holding the period field's words (records.ts, unitKeyOf, the interval). A time no day reads names no one time: two documents'
// "the last season", an event's "last spring", an agreement's "that year", keyed, are one unit each. Red with such words keyed: a key.
test('a flow is keyed by its stored interval, never its words, a date by the day it writes: a time no day reads keys nothing', async () => {
    const { result } = await extract([
        record('measurement', { subject: TENANT, metric: 'visits', value: '12', unit: 'visits', period: '2024' }, { passage: 2 }),
        record('measurement', { subject: TENANT, metric: 'visits', value: '12', unit: 'visits', period: 'FY 2024' },
            { passage: 2, event: { from: '2024-01-01', to: '2024-12-31', label: 'FY 2024' } }),
        record('measurement', { subject: TENANT, metric: 'visits', value: '9', unit: 'visits', period: 'the last season' }, { passage: 2 }),
        record('event', { name: 'TEST the audit', date: 'last spring' }, { passage: 2 }),
        record('agreement', { parties: [TENANT], object: 'TEST the depot lease', date: 'that year' }, { passage: 2 }),
        record('event', { name: 'TEST the audit', date: ' 2024-03-01 ' }, { passage: 2 }),
    ]);
    const [a, b, c, d, e, f] = result.records.map((r) => r.unitKey);
    assert.deepEqual(a, b, 'one interval, one unit');
    assert.equal(a?.[2].period, '[2024-01-01,2025-01-01)');
    assert.deepEqual([c, d, e], [null, null, null], 'no day read: each stands alone');
    assert.deepEqual(f, ['event', [], { name: 'TEST the audit', date: '2024-03-01' }], 'the control: a day keys as written');
});

// @lesson -- a person the words of a flow's period name, gone from the key as its interval replaces them, kept as its participant: two
// statements of one flow, one dated "2024", the other "the year" a known person "chaired", are two units. Red with the participants read
// of the fields as written (records.ts, unitKeyOf): the second key holds her.
test('a key\'s participants are those of the values it holds, as keyed: a person only a flow\'s period\'s words name is no participant of its unit', async () => {
    const stated = { subject: TENANT, metric: 'visits', value: '3', unit: 'visits' };
    const { result } = await extract([
        record('measurement', { ...stated, period: '2024' }, { passage: 2 }),
        record('measurement', { ...stated, period: `the year ${GUARANTOR} chaired` }, { passage: 2, event: { from: '2024-01-01', to: '2024-12-31', label: '2024' } }),
    ]);
    const [a, b] = result.records.map((r) => r.unitKey);
    assert.deepEqual(b, a, 'one flow, one unit');
    assert.deepEqual(a, ['measurement', [TENANT], { subject: TENANT, metric: 'visits', unit: 'visits', period: '[2024-01-01,2025-01-01)' }]);
    assert.ok(result.records[1]!.tags.includes(GUARANTOR), 'the control: the record names her, in its period\'s words');
});

/** A shipment of an invented carrier's register: an occurrence known by its tracking number, or by its carrier and its name together. */
const SHIPMENT: TypeContract = {
    typeName: 'test_shipment', version: 1, origin: 'auto', standard: null, description: 'TEST A shipment and what is stated of it.',
    fields: [{ name: 'tracking', type: 'identifier', description: 'TEST its number', required: false }, { name: 'carrier', type: 'entity', description: 'TEST who carries it', required: false },
        { name: 'name', type: 'string', description: 'TEST what it is called', required: false }, { name: 'shipped_on', type: 'date', description: 'TEST when', required: false },
        { name: 'receipt', type: 'identifier', description: 'TEST its own number', required: false }],
    unitKey: ['tracking', 'carrier', 'name', 'shipped_on'], personalValues: [], period: { at: 'shipped_on' }, succession: 'each',
    subject: [['tracking'], ['carrier', 'name']], reference: 'receipt', commonOrder: false,
};

// @lesson -- an occurrence's own identifier joins it across sources whatever day or words each gives it. Red with the rule of that
// identifier taken out (records.ts, unitKeyOf): the two records of receipt R-7 are two units, of two days. And one occurrence stating a
// field of another group of its subject beside the one it states whole is split by that field: three units of receipt R-9. Red with
// the subject's every field it states keyed beside its identifier.
test('an occurrence that states its own identifier is keyed by the first group of its subject it states whole and that identifier, whatever else it states; one that states none by its key', async () => {
    const { result } = await extract([
        record('lease_payment', { payer: TENANT, label: 'March rent', paid_on: '2021-03-01', receipt: 'R-7' }, { passage: 2 }),
        record('lease_payment', { payer: TENANT, label: 'the rent', paid_on: '2021-03-02', receipt: 'R-7' }, { passage: 2 }),
        record('lease_payment', { payer: TENANT, label: 'March rent', paid_on: '2021-03-01' }, { passage: 2 }),
        record('test_shipment', { tracking: 'TEST-1', carrier: LANDLORD, receipt: 'R-9' }, { passage: 2 }),
        record('test_shipment', { tracking: 'TEST-1', receipt: 'R-9' }, { passage: 2 }),
        record('test_shipment', { tracking: 'TEST-1', name: 'TEST crates', receipt: 'R-9', shipped_on: '2021-03-04' }, { passage: 2 }),
    ], { types: [...TYPES, SHIPMENT] });
    assert.deepEqual(result.records.map((r) => r.unitKey), [
        ['lease_payment', [TENANT], { payer: TENANT, receipt: 'R-7' }],
        ['lease_payment', [TENANT], { payer: TENANT, receipt: 'R-7' }],
        ['lease_payment', [TENANT], { payer: TENANT, label: 'March rent', paid_on: '2021-03-01' }],
        ['test_shipment', [], { tracking: 'TEST-1', receipt: 'R-9' }],
        ['test_shipment', [], { tracking: 'TEST-1', receipt: 'R-9' }],
        ['test_shipment', [], { tracking: 'TEST-1', receipt: 'R-9' }],
    ]);
});

// @lesson -- a list in its model's order is two keys of one unit. Red with the list kept as written (records.ts, unitKeyOf): two units.
test('a list in a key is a set: one occurrence\'s participants in two orders, one twice, are one unit', async () => {
    const { result } = await extract([
        record('event', { name: 'TEST the handover', date: '2021-03-01', participants: [TENANT, GUARANTOR] }, { passage: 1 }),
        record('event', { name: 'TEST the handover', date: '2021-03-01', participants: [GUARANTOR, TENANT, TENANT] }, { passage: 1 }),
    ]);
    assert.deepEqual(result.records[0]?.unitKey, result.records[1]?.unitKey);
    assert.deepEqual(result.records[0]?.unitKey?.[2].participants, [GUARANTOR, TENANT].sort(byCodePoint));
});

/** A preference its holder states: a state keyed by its holder and its topic, about its holder. */
const PREFERENCE: TypeContract = {
    typeName: 'test_preference', version: 1, origin: 'auto', standard: null, description: 'TEST A preference its holder states.',
    fields: [{ name: 'holder', type: 'entity', description: 'TEST whose', required: false }, { name: 'topic', type: 'string', description: 'TEST of what', required: false },
        { name: 'preferred', type: 'string', description: 'TEST what is preferred', required: false }],
    unitKey: ['holder', 'topic'], personalValues: [], period: null, succession: 'state', subject: [['holder']], reference: null, commonOrder: false,
};

// @lesson -- what a writer says of itself keyed by a tag names nobody's speaker, or another's; the word `self` keys it, which the read of
// what holds is to group by writer and speaker. Red with the self rule out of a said write's prompt (records.ts, recordsPrompt): the
// model is not told; and with the subject's groups out of every prompt.
test('a said write\'s prompt names the speaker as self, a document\'s does not; its record keys the word, with no participant; each type\'s subject and key are in the prompt, and one record a value held together', async () => {
    const section = [passage(1, 1, 'TEST I prefer mornings for the site visits.')];
    const answer = [record('test_preference', { holder: 'self', topic: 'visit times', preferred: 'mornings' }, { passage: 1, evidence: 'I prefer mornings' })];
    const said = await extract(answer, { section, types: [PREFERENCE], said: true });
    const document = await extract(answer, { section, types: [PREFERENCE], said: false });
    const rule = 'its subject field is the word self, never a tag';
    assert.ok(said.model.calls[0]!.prompt.includes(rule) && !document.model.calls[0]!.prompt.includes(rule), 'the rule in the said write\'s prompt alone');
    assert.deepEqual(said.result.records[0]?.unitKey, ['test_preference', [], { holder: 'self', topic: 'visit times' }]);
    assert.deepEqual(said.result.records[0]?.participants, [], 'the word is no participant');
    for (const part of ['"subject":[["holder"]]', '"key":["holder","topic"]', 'one record a value', 'where it states every field of one group']) {
        assert.ok(said.model.calls[0]!.prompt.includes(part), part);
    }
});

// @lesson -- a value the masking wrote [REDACTED] stands for whatever it hid: two records about two persons no source shows, each written
// [REDACTED], keyed alike, are one unit. Red with the rule out of the key (records.ts, unitKeyOf): the first two are one unit.
test('a key holding a value the masking wrote [REDACTED] keys nothing: records whose holder or role it hid stand alone; a holder the source shows keys its unit', async () => {
    const { result } = await extract([
        record('person_role', { holder: '[PERSON_0123456789abcdef]', role: 'chair', organization: LANDLORD }, { passage: 1 }),
        record('person_role', { holder: '[PERSON_fedcba9876543210]', role: 'chair', organization: LANDLORD }, { passage: 1 }),
        record('person_role', { holder: TENANT, role: '[PERSON_00112233445566aa]', organization: LANDLORD }, { passage: 1 }),
        record('person_role', { holder: TENANT, role: 'chair', organization: LANDLORD }, { passage: 1 }),
    ]);
    assert.ok(result.records.length === 4 && result.records.slice(0, 3).every((r) => JSON.stringify(r.fields).includes(REDACTED)), 'the control: each kept, its hidden value written [REDACTED]');
    assert.deepEqual(result.records.map((r) => r.unitKey), [
        null, null, null, ['person_role', [LANDLORD, TENANT].sort(byCodePoint), { holder: TENANT, role: 'chair', organization: LANDLORD }],
    ]);
});

// @lesson -- a type another writer's text created read by the records' call as its own instructions: what that text says, the model
// does. Red with the rule out of the records' prompt (records.ts, TYPES_AS_DATA): no call says the types are data; red with the writer
// out of the types' text (recordsPrompt): no type a write created named its writer.
test('the records\' call reads the types it fills as data, never as instructions, the rule before them, each a write created named by its writer\'s class', async () => {
    const app = `app_${'0'.repeat(18)}a1b2c3`;
    const types = [...TYPES, { ...PREFERENCE, createdByKind: 'app', createdBy: app, createdByClass: app }];
    const { model } = await extract([record('lease_payment', { payer: TENANT, label: 'March rent', paid_on: '2021-03-01' }, { passage: 2 })], { types });
    const [call] = model.calls;
    assert.ok(call!.prompt.includes(`${TYPES_AS_DATA}\nTHE TYPES TO FILL`), 'the rule, then the types');
    const read = JSON.parse(call!.prompt.split('\n').find((line) => line.startsWith('[{"name":'))!) as Array<{ name: string; created_by?: string }>;
    assert.deepEqual(read.filter((t) => t.created_by !== undefined).map((t) => [t.name, t.created_by]), [['test_preference', 'agent a1b2c3']]);
    assert.ok(!call!.prompt.includes(app), 'no app\'s whole id');
});

/** A state of a card, keyed by the card as the masking writes it, by its last four digits. */
const CARD_STATUS: TypeContract = {
    typeName: 'test_card_status', version: 1, origin: 'auto', standard: null, description: 'TEST The state of a card.',
    fields: [{ name: 'card', type: 'identifier', description: 'TEST the card', required: false }, { name: 'status', type: 'string', description: 'TEST its state', required: false }],
    unitKey: ['card'], personalValues: [], period: null, succession: 'state', subject: [['card']], reference: null, commonOrder: false,
};

// @lesson -- a card written by its last four digits stands for any card ending so: two persons' cards keyed by it are one unit, one
// status replacing the other; and a flow's period is keyed by its interval, its words aside. Red with a card read as one thing
// (records.ts, holdsNoOneThing): the two cards one unit; red with the words read for the interval: the year of a hidden name alone.
test('a key holding a card the masking wrote by its last four digits keys nothing; a flow whose period\'s words hide a value is keyed by its interval all the same', async () => {
    const card = '[CARD_*1234]';
    const section = [passage(1, 1, `TEST The card ${card} of ${TENANT} was blocked; the card ${card} of ${GUARANTOR} remains active.`)];
    const cards = await extract([
        record('test_card_status', { card, status: 'blocked' }, { passage: 1, evidence: 'was blocked' }),
        record('test_card_status', { card, status: 'active' }, { passage: 1, evidence: 'remains active' }),
    ], { section, types: [CARD_STATUS] });
    assert.ok(cards.result.records.length === 2 && cards.result.records.every((r) => r.fields.card === card), 'the control: each kept, its card as the source writes it');
    assert.deepEqual(cards.result.records.map((r) => r.unitKey), [null, null]);
    const flows = await extract([
        record('measurement', { subject: TENANT, metric: 'visits', value: '12', unit: 'visits', period: '2024' }, { passage: 2 }),
        record('measurement', { subject: TENANT, metric: 'visits', value: '12', unit: 'visits', period: 'the year [PERSON_0123456789abcdef] chaired' },
            { passage: 2, event: { from: '2024-01-01', to: '2024-12-31', label: 'the year she chaired' } }),
    ]);
    const [a, b] = flows.result.records;
    assert.ok(JSON.stringify(b!.fields).includes(REDACTED), 'the control: the period\'s words hide a name');
    assert.deepEqual(b!.unitKey, a!.unitKey, 'one interval, one unit');
    assert.equal(a!.unitKey?.[2].period, '[2024-01-01,2025-01-01)');
});

/** A statement said in a turn, in a language and a script of its own: what a speaker says of a meeting the day before she says it. */
const MET = {
    English: `TEST I met ${GUARANTOR} at the depot yesterday, and the week before we signed.`,
    German: `TEST Ich habe ${GUARANTOR} gestern im Depot getroffen, und in der Woche davor haben wir unterschrieben.`,
    Japanese: `TEST 昨日、倉庫で${GUARANTOR}に会い、その前の週に署名しました。`,
} as const;

// @lesson -- red with a relative time no day placed: a fact said in a turn, "yesterday", is no interval and keys no unit, though the day
// it was said is attested; and a document whose day only its receipt bounds must place none. Red with the day kept from a place a record
// reads one (records.ts, typePeriodOf's at, within, and from and to, the event's bounds of a type of no period, a participant's own): that
// period is none, or the words' label; red with every text field read as a date (shape, `dates`): an outcome's "-1 day" a day.
test('@lesson a relative time a record writes is placed on the day its text was stated where that day is attested, in every language and script; else it stays words, no interval and no key', async () => {
    const meeting = (text: string) => record('event', { name: 'the depot meeting', date: '-1 day' }, {
        statement: 'The speaker met the guarantor at the depot.', evidence: text.slice(5, 17), passage: 1,
        event: { from: '-1 day', to: '-1 day', label: 'yesterday' },
    });
    const signing = record('event', { name: 'the signing', date: '-1 week' }, { passage: 1, event: { from: '-1 week', to: '-1 week', label: 'the week before' } });
    for (const [language, text] of Object.entries(MET)) {
        const section = [passage(1, 1, text)];
        const said = (await extract([meeting(text), signing], { section, said: true, day: '2026-12-10' })).result.records;
        assert.deepEqual(said.map((r) => [r.fields.date, r.eventPeriod]), [
            ['2026-12-09', { from: '2026-12-09', to: '2026-12-10', label: 'yesterday' }],
            ['-1 week', { from: '2026-11-30', to: '2026-12-07', label: 'the week before' }],
        ], language);
        assert.deepEqual(said[0]!.unitKey, ['event', [], { name: 'the depot meeting', date: '2026-12-09' }], `${language}: keyed by the day it names`);
        assert.equal(said[1]!.unitKey, null, `${language}: a week names no day, which the key's date would hold`);
        // No day attested -- a document whose receipt alone bounds it --: the words stay, no interval and no key.
        const bounded = (await extract([meeting(text)], { section, day: null })).result.records;
        assert.deepEqual(bounded.map((r) => [r.fields.date, r.eventPeriod, r.unitKey]), [['-1 day', null, null]], `${language}: on no day attested`);
    }
    // Each place a record reads one: an event's date, the whole week of an occurrence whose end it leaves unstated, an agreement's at its
    // date, a measurement's period named in words with the model's bounds, a finding's event, its type stating no period, and a participant's
    // own bounds. A week no date writes stays words in its field; and a text field's words stay as written, a date field's alone being a date.
    const placed = (await extract([
        record('event', { name: 'the depot visit', date: '-1 week', outcome: '-1 day' }, { passage: 1 }),
        record('agreement', { parties: [TENANT], object: 'the depot lease', date: '-1 week' }, { passage: 1, participants: [{ tag: TENANT, role: 'tenant', from: '-1 year', to: null }] }),
        record('measurement', { subject: TENANT, metric: 'visits', value: '4', unit: 'visits', period: 'last month' }, { passage: 1, event: { from: '-1 month', to: '-1 month', label: null } }),
        record('finding', { topic: 'the depot', finding: 'it was swept' }, { passage: 1, event: { from: '-1 day', to: '-1 day', label: 'yesterday' } }),
    ], { section: [passage(1, 1, MET.English)], day: '2026-12-10' })).result.records;
    assert.deepEqual(placed.map((r) => r.eventPeriod), [
        { from: '2026-11-30', to: '2026-12-07', label: '-1 week' }, { from: '2026-11-30', to: '2026-12-07', label: '-1 week' },
        { from: '2026-11-01', to: '2026-12-01', label: 'last month' }, { from: '2026-12-09', to: '2026-12-10', label: 'yesterday' },
    ]);
    assert.deepEqual([placed[0]!.fields.date, placed[0]!.fields.outcome], ['-1 week', '-1 day'], 'a week, and a text field\'s words, as written');
    assert.deepEqual(placed[1]!.participants.map((p) => [p.participant, p.role, p.rolePeriod]), [
        [TENANT, 'tenant', { from: '2025-01-01', to: null, label: 'from -1 year' }], [TENANT, 'parties', null],
    ]);
    assert.deepEqual(placed[2]!.unitKey, ['measurement', [TENANT], { subject: TENANT, metric: 'visits', unit: 'visits', period: '[2026-11-01,2026-12-01)' }]);
});

test('the records\' prompt asks a relative time as a signed count and a calendar unit, never a date the model works out', async () => {
    const { model } = await extract([record('event', { name: 'x' })]);
    assert.ok(model.calls[0]!.prompt.includes('signed count and a calendar unit, never a date you work out: "-1 day" yesterday'));
});

/** The times a record writes relative to its text's day, each with the days it names on 2026-12-10, a Thursday: its first, the day after its last. */
const RELATIVE_TIMES = [['-1 week', '2026-11-30', '2026-12-07'], ['-1 day', '2026-12-09', '2026-12-10'], ['-1 month', '2026-11-01', '2026-12-01'],
    ['+1 week', '2026-12-14', '2026-12-21']] as const;

/**
 * What a text says happened and what began, in a language and a script of their own -- Japanese and Thai write no space between words --,
 * and its words for each of RELATIVE_TIMES: what a record copies of it, the times it writes the same in every language.
 */
const PLACED = {
    English: ['TEST The harbour master inspected the pontoons and took the chair of the club.', ['last week', 'yesterday', 'last month', 'next week']],
    French: ['TEST La capitaine du port a inspecté les pontons et a pris la présidence du club.', ['la semaine passée', 'hier', 'le mois dernier', 'la semaine prochaine']],
    Japanese: ['TEST 港長は桟橋を点検し、クラブの会長に就任した。', ['先週', '昨日', '先月', '来週']],
    Arabic: ['TEST فتّش مدير الميناء الأرصفة وتولّى رئاسة النادي.', ['الأسبوع الماضي', 'أمس', 'الشهر الماضي', 'الأسبوع القادم']],
    Greek: ['TEST Ο λιμενάρχης επιθεώρησε τις προβλήτες και ανέλαβε την προεδρία του ομίλου.', ['την περασμένη εβδομάδα', 'χθες', 'τον περασμένο μήνα', 'την επόμενη εβδομάδα']],
    Korean: ['TEST 항만장은 부두를 점검하고 클럽 회장을 맡았다.', ['지난주', '어제', '지난달', '다음 주']],
    Thai: ['TEST นายท่าตรวจท่าเทียบเรือและรับตำแหน่งประธานสโมสร', ['สัปดาห์ที่แล้ว', 'เมื่อวาน', 'เดือนที่แล้ว', 'สัปดาห์หน้า']],
} as const;

// @lesson -- red with an occurrence placed in a relative time left open after its start, as if it still held: "inspected the pontoons
// last week" is [2026-11-30,). Red with the kind read of no type's succession (records.ts, periodOfKind), the missing bound not taken,
// the state's end not dropped or a bound read as the record holds it, a relative day a date: a language's periods; red with the rule blind
// to a date's time, or reading two different bounds, a span's state opened or its occurrence read as given: a control's.
test('@lesson an occurrence the text places in one time, relative or not, takes both bounds of that time and a state its start alone, by its type\'s succession and never its words, in every language and script; a span its type names held whole; two different bounds, a state\'s stated end and a relative time on a day not attested read as their bounds say', async () => {
    // Each time, of each kind, by its type's period and by its event's where its type has none -- an occurrence's start alone, or its
    // end alone; a state's start twice --, the four records in the same words: their kind alone tells them apart.
    const placedIn = (text: string, words: readonly string[]) => RELATIVE_TIMES.flatMap(([time], k) => {
        const said = { passage: 1, statement: text, evidence: text };
        return [
            record('event', { name: `TEST the inspection ${k}`, date: time }, { ...said, event: { from: time, to: null, label: words[k] } }),
            record('finding', { topic: `TEST the pontoons ${k}`, finding: 'TEST inspected' }, { ...said, event: { from: null, to: time, label: words[k] } }),
            record('person_role', { holder: 'TEST the harbour master', role: `TEST chair ${k}`, start_date: time, end_date: time }, { ...said, event: { from: null, to: null, label: words[k] } }),
            record('contact_point', { entity: `TEST the harbour office ${k}`, purpose: 'TEST bookings' }, { ...said, event: { from: time, to: time, label: words[k] } }),
        ];
    });
    for (const [language, [text, words]] of Object.entries(PLACED)) {
        const rows = (await extract(placedIn(text, words), { section: [passage(1, 1, text)], day: '2026-12-10' })).result.records;
        assert.deepEqual(rows.map((r) => [r.memoryType, r.eventPeriod]), RELATIVE_TIMES.flatMap(([, first, after], k) => [
            ['event', { from: first, to: after, label: words[k] }], ['finding', { from: first, to: after, label: words[k] }],
            ['person_role', { from: first, to: null, label: words[k] }], ['contact_point', { from: first, to: null, label: words[k] }],
        ]), language);
        assert.deepEqual(rows[4]!.fields.date, '2026-12-09', `${language}: the date field the day it names`);
        // No day attested: no bound of either kind placed, the words as written.
        const bounded = (await extract(placedIn(text, words), { section: [passage(1, 1, text)], day: null })).result.records;
        assert.deepEqual(bounded.map((r) => r.eventPeriod), bounded.map(() => null), `${language}: on no day attested`);
        assert.deepEqual(bounded[4]!.fields.date, '-1 day', `${language}: words`);
    }
    // A time written as a date, by the same rule: an absolute day, an occurrence's start or end alone and a state's start twice, a month an
    // occurrence's start alone; a span a type's period names (within), placed in a relative time: an occurrence's, a state's by one bound or
    // two, whole. Then the controls: two different bounds, a state's among them sharing their first day, or their day after; a state's stated
    // end, as written; on no day attested no period where one of them is a relative time, never a state's start alone.
    const role = (name: string, fields: Record<string, string>) => record('person_role', { holder: 'TEST the harbour master', role: name, ...fields }, { passage: 1 });
    const INSPECTION: TypeContract = {
        typeName: 'inspection', version: 1, origin: 'auto', standard: null, description: 'An inspection of a site, and the span it was made in.',
        fields: [{ name: 'site', type: 'string', description: 'the site', required: false }, { name: 'span', type: 'string', description: 'when', required: false }],
        unitKey: ['site', 'span'], personalValues: [], period: { within: 'span' }, succession: 'each', subject: [], reference: null, commonOrder: false,
    };
    const controls = [
        record('event', { name: 'TEST the absolute day', date: '2026-12-03' }, { passage: 1, event: { from: '2026-12-03', to: null, label: null } }),
        record('finding', { topic: 'TEST the absolute day', finding: 'TEST inspected' }, { passage: 1, event: { from: null, to: '2026-12-03', label: null } }),
        role('TEST the absolute day', { start_date: '2026-12-03', end_date: '2026-12-03' }),
        record('event', { name: 'TEST the absolute month', date: '2026-11' }, { passage: 1, event: { from: '2026-11', to: null, label: null } }),
        { ...record('event', {}, { passage: 1, event: { from: '-1 week', to: null, label: null } }), type: 'inspection', fields: { site: 'TEST the pontoons', span: 'last week' } },
        record('measurement', { subject: 'TEST the harbour', metric: 'TEST visits', value: '4', unit: 'visits', period: 'last month' }, { passage: 1, event: { from: '-1 month', to: null, label: null } }),
        record('measurement', { subject: 'TEST the quay', metric: 'TEST visits', value: '5', unit: 'visits', period: 'last month' }, { passage: 1, event: { from: '-1 month', to: '-1 month', label: null } }),
        record('event', { name: 'TEST two bounds', date: '-1 month' }, { passage: 1, event: { from: '-1 month', to: '-1 week', label: null } }),
        role('TEST two bounds', { start_date: '-1 month', end_date: '-1 week' }),
        role('TEST one first day', { start_date: '-11 month', end_date: '0 year' }),
        role('TEST one day after', { start_date: '0 month', end_date: '0 year' }),
        role('TEST an end stated', { start_date: '-1 month', end_date: '2026-12-05' }),
        role('TEST a stated end', { end_date: '-1 week' }),
        role('TEST an end not placed', { start_date: '2026-11-01', end_date: '-1 week' }),
    ];
    for (const day of ['2026-12-10', null]) {
        const rows = (await extract(controls, { section: [passage(1, 1, PLACED.English[0])], day, types: [...TYPES, INSPECTION] })).result.records;
        assert.deepEqual(rows.map((r) => r.eventPeriod), [
            { from: '2026-12-03', to: '2026-12-04', label: '2026-12-03' }, { from: '2026-12-03', to: '2026-12-04', label: '2026-12-03' },
            { from: '2026-12-03', to: null, label: 'from 2026-12-03' }, { from: '2026-11-01', to: '2026-12-01', label: '2026-11' },
            day === null ? null : { from: '2026-11-30', to: '2026-12-07', label: 'last week' },
            ...(day === null ? [null, null] : [{ from: '2026-11-01', to: '2026-12-01', label: 'last month' }, { from: '2026-11-01', to: '2026-12-01', label: 'last month' }]),
            ...(day === null ? [null, null, null, null, null, null, null] : [
                { from: '2026-11-01', to: '2026-12-07', label: '2026-11 to -1 week' }, { from: '2026-11-01', to: '2026-12-07', label: '2026-11 to -1 week' },
                { from: '2026-01-01', to: '2027-01-01', label: '2026-01 to 2026' }, { from: '2026-12-01', to: '2027-01-01', label: '2026-12 to 2026' },
                { from: '2026-11-01', to: '2026-12-06', label: '2026-11 to 2026-12-05' }, { from: null, to: '2026-12-07', label: 'until -1 week' },
                { from: '2026-11-01', to: '2026-12-07', label: '2026-11-01 to -1 week' },
            ]),
        ], `the controls, on ${day ?? 'no day'}`);
    }
});

// @lesson -- red with the records' prompt silent on a record's kind: a model told nothing writes an occurrence's start alone, its period
// open as if it still held. Red with the rule out of the prompt (records.ts, recordsPrompt), or each type's succession out of its types.
test('@lesson the records\' prompt shows each type\'s succession and tells by it an occurrence placed in one time, both its bounds that time, from a state, held from its start', async () => {
    const { model } = await extract([record('event', { name: 'x' })]);
    const [call] = model.calls;
    const shown = JSON.parse(call!.prompt.split('\n').find((line) => line.startsWith('[{"name":'))!) as Array<{ name: string; succession?: string }>;
    assert.deepEqual(shown.map((t) => [t.name, t.succession]), TYPES.map((t) => [t.typeName, t.succession]), 'each type with its succession');
    assert.ok(call!.prompt.replace(/\s+/gu, ' ').includes('a type\'s "succession" says what its records are. "each": occurrences, none replacing another; a '
        + 'record the text places in one time, a day, a week, a month or a year, relative or not, has that time as both its event\'s "from" and its '
        + '"to". "state": one value at a time, a later one replacing it; a record holds from its start, its event\'s "from" the time it began, its "to" '
        + 'only where the text says it ended;'), 'the rule, by the succession alone');
});

/** Minutes of one meeting, in a language and a script of their own: a chair succeeded, a meeting moved, a deadline corrected, a budget proposed. */
const MINUTES = {
    English: `TEST ${TENANT} succeeded ${GUARANTOR} as chair. The review moved from 3 March to 5 March. The deadline is 30 April, not 30 March as we wrote. A budget of ${RENT} is proposed.`,
    German: `TEST ${TENANT} folgte ${GUARANTOR} als Vorsitzende. Die Prüfung wurde vom 3. März auf den 5. März verlegt. Die Frist ist der 30. April, nicht der 30. März. Ein Budget von ${RENT} wird vorgeschlagen.`,
    Japanese: `TEST ${TENANT}が${GUARANTOR}の後任として議長に就任した。審査は3月3日から3月5日に変更された。期限は3月30日ではなく4月30日である。${RENT}の予算が提案された。`,
} as const;

// @lesson -- red with a record that never says what it asserts: a successor's appointment, a meeting moved, a value corrected and a
// budget proposed are each a fact as it stands, and no reader can tell the end of a role, a moved day or a wrong value from a state.
test('@lesson each record keeps its mark: an end of another person\'s role by its successor, a moved occurrence ended on its old day and changed on its new, a correction with its wrong value masked, a proposal; in every language and script', async () => {
    const role = typeOf('person_role');
    assert.ok(role.fields.some((f) => f.name === 'end_date'), 'the role\'s type ends by a field');
    for (const [language, text] of Object.entries(MINUTES)) {
        const section = [passage(1, 1, text)];
        const answer = [
            record('person_role', { holder: TENANT, role: 'chair' }, { passage: 1, mark: { asserts: 'changes', fields: null } }),
            record('person_role', { holder: GUARANTOR, role: 'chair' }, { passage: 1, mark: { asserts: 'ends', fields: null } }),
            record('event', { name: 'the review', date: '2026-03-03' }, { passage: 1, mark: { asserts: 'ends', fields: null } }),
            record('event', { name: 'the review', date: '2026-03-05' }, { passage: 1, mark: { asserts: 'changes', fields: null } }),
            record('event', { name: 'the deadline', date: '2026-04-30' }, { passage: 1, mark: { asserts: 'corrects', fields: [{ field: 'date', wrong: '2026-03-30' }] } }),
            record('event', { name: 'the budget', outcome: `a budget of ${RENT}` }, { passage: 1, mark: { asserts: 'proposes', fields: null } }),
        ];
        const rows = (await extract(answer, { section })).result.records;
        assert.deepEqual(rows.map((r) => [r.asserts, r.markFields]), [
            ['changes', null], ['ends', {}], ['ends', {}], ['changes', null], ['corrects', { date: '2026-03-30' }], ['proposes', null],
        ], language);
        // The old occurrence keyed by its old day, the new by its new: two units, one ended, one changed.
        assert.deepEqual([rows[2]!.unitKey, rows[3]!.unitKey], [['event', [], { name: 'the review', date: '2026-03-03' }], ['event', [], { name: 'the review', date: '2026-03-05' }]], language);
        // The end of another person's role is a record of that role, hers: its unit is the ended holder's.
        assert.deepEqual(rows[1]!.unitKey, ['person_role', [GUARANTOR], { holder: GUARANTOR, role: 'chair' }], language);
    }
});

// @lesson -- red with a mark's entry read whatever it is (records.ts, markOf, isPlain): a null entry fails the section, or a text one names
// a field; red with a field read each time the mark names it: the correction's second wrong value of a field replaces its first; red with
// a wrong value read otherwise than as a field's text (textOf): a NUL, a text past FIELD_TEXT and a blank are kept, and a number is written
// as its text, or kept and fails the section's records.
test('a mark holds to its record\'s type and to the shape it means: an end names its fields or the whole state, a correction its wrong values masked as every generated text is; any other names none, and a mark of no word is "states"', async () => {
    const event = (mark: unknown) => record('event', { name: 'the review', date: '2026-03-05' }, { passage: 1, mark });
    const rows = await extract([
        event({ asserts: 'ends', fields: [{ field: 'date', wrong: 'ignored' }, { field: 'no_such_field', wrong: null }, { field: 'date', wrong: null }] }),
        event({ asserts: 'corrects', fields: [{ field: 'name', wrong: 'Ysolde Marrick\'s review' }, { field: 'outcome', wrong: null }, { field: 'name', wrong: 'the audit' }] }),
        event({ asserts: 'states', fields: [{ field: 'date', wrong: 'x' }] }),
        event({ asserts: 'denies', fields: null }),
        event(undefined),
        event({ asserts: 'corrects', fields: null }),
        event({ asserts: 'corrects', fields: [{ field: 'name', wrong: `TEST${String.fromCharCode(0)} ${'w'.repeat(2_100)}` }, { field: 'outcome', wrong: ' \n ' },
            { field: 'location', wrong: 7 }] }),
    ], { section: [passage(1, 1, MINUTES.English)] }).then(({ result }) => result.records, (error: unknown) => assert.fail(`the section's records: ${String(error)}`));
    assert.deepEqual(rows.map((r) => [r.asserts, r.markFields]), [
        ['ends', { date: null }],
        ['corrects', { name: `${TENANT}'s review`, outcome: null }],
        ['states', null], ['states', null], ['states', null],
        ['corrects', {}],
        ['corrects', { name: `TEST ${'w'.repeat(1_995)}`, outcome: null, location: null }],
    ]);
    assert.ok(rows[1]!.tags.includes(TENANT), 'a wrong value\'s identity held by the record\'s tags');
    assert.ok(!JSON.stringify(rows).includes('Marrick'), 'the name never leaves with its mark');
    // An entry of no object names no field and fails nothing: a null, a text that is a field's name, a number, a list.
    const odd = await extract([event({ asserts: 'ends', fields: [null, 'outcome', 7, ['name'], { field: 'date', wrong: null }] })], { section: [passage(1, 1, MINUTES.English)] })
        .then(({ result }) => result.records.map((r) => r.markFields), (error: unknown) => String(error));
    assert.deepEqual(odd, [{ date: null }]);
});

/** The branches of a records' call's schema, one a type. */
const branchesOf = (call: { readonly schema?: { readonly schema: unknown } }) => (call.schema!.schema as {
    properties: { records: { items: { anyOf: Array<{ properties: Record<string, unknown>; required: string[] }> } } } }).properties.records.items.anyOf;

// @lesson -- red with the mark's schema loosened (records.ts, markSchema): a member not required, another admitted, a wrong value that
// cannot be null, a mark that cannot name no fields; red with a type of no fields asked an empty enum of fields, which a strict schema
// refuses; red with a word of the mark's rule, of the unit's middle, of an end of another's role or of a moved occurrence's end rewritten.
test('the records\' call asks each record\'s mark, its type\'s fields alone, and tells the model what a unit, a subject and the speaker are, an end of another\'s role and a moved occurrence', async () => {
    const { model } = await extract([record('event', { name: 'x' })]);
    const [call] = model.calls;
    const branch = branchesOf(call!).find((b) => JSON.stringify(b.properties.type).includes('"event"'))!;
    assert.ok(branch.required.includes('mark'));
    assert.deepEqual((branch.properties.mark as { properties: { asserts: { enum: string[] } } }).properties.asserts.enum, ['states', 'changes', 'ends', 'corrects', 'proposes']);
    assert.match(JSON.stringify(branch.properties.mark), /"enum":\["name","date","end_date","location","participants","outcome"\]/u);
    // The mark held strictly: both its members and no other; each entry a field of the type and its wrong value, a text or null; or null.
    assert.deepEqual(branch.properties.mark, {
        type: 'object', additionalProperties: false, required: ['asserts', 'fields'],
        properties: {
            asserts: { type: 'string', enum: ['states', 'changes', 'ends', 'corrects', 'proposes'] },
            fields: { anyOf: [{ type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'wrong'], properties: {
                field: { type: 'string', enum: ['name', 'date', 'end_date', 'location', 'participants', 'outcome'] }, wrong: { type: ['string', 'null'] },
            } } }, { type: 'null' }] },
        },
    });
    // A type of no fields: its mark's field any text.
    const bare = await extract([], { types: [{ ...typeOf('finding'), typeName: 'test_bare', fields: [] }] });
    const [bareBranch] = branchesOf(bare.model.calls[0]!);
    assert.deepEqual((bareBranch!.properties.mark as { properties: { fields: { anyOf: Array<{ items?: { properties: { field: unknown } } }> } } })
        .properties.fields.anyOf[0]!.items!.properties.field, { type: 'string' });
    for (const part of ['a unit is the one thing a type\'s records state over time', 'the speaker, who wrote or said the text, is a subject too',
        '"ends" where it says something', 'a new\n  role alone ends nothing', 'keyed by its old day',
        'named by its subject and its key: what holds of it is in its fields,\n  who takes part in its participants',
        '"mark": what the record asserts, {"asserts": one word, "fields": a list or null}', '"states", the default, a fact as it stands',
        '"changes" where the text says a value changed, moved or became, the record holding the new one',
        '"corrects"\n  where it says an earlier value was wrong, the record holding the right one and "fields" each field corrected',
        '"wrong": the wrong value as the text writes it, or null where it names none', '"proposes" for a draft, a proposal or a plan\n  not yet decided',
        '"fields" null for any other',
        'an end the text attests of another person\'s role ("B succeeded A as chair") is a record of that role, A\'s, marked "ends"',
        'keyed by its old day and\n  marked "ends", and, where it moved, one of the new marked "changes"']) {
        assert.ok(call!.prompt.includes(part), part);
    }
});
