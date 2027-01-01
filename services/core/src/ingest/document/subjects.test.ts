// Whose each Tier 3 value of a row is (subjects.ts): the type's decision first, then the model's, then the row's one person; a value
// nobody attributed in a row of two persons unowned; a row of no person attributed nothing; every attribution in the form
// core.value_subjects_ok admits. And whom a value stands with, by its type or by its text, where that name is no person's by its tag.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { MAX_SUBJECTS, attribute, modelAttribution, namedByType, namesBeside, type Said } from './subjects.ts';
import { valueSubjectsOk } from './testing/checks.ts';

const NS = 'd4d4d4d4d4d4d4d4';
const A = tier12Tag('PERSON', 'aaaaaaaaaaaaaaaa');
const B = tier12Tag('PERSON', 'bbbbbbbbbbbbbbbb');
const ORG = tier12Tag('ORGANIZATION', 'cccccccccccccccc');
const V = [1, 2, 3, 4].map((n) => tier3Tag('AMOUNT', NS, n)) as [string, string, string, string];

// @lesson -- red with the first of two entries for one value standing (subjects.ts, modelAttribution): the value two entries give to
// two persons kept one of them, which one by the entries' order.
test('the model\'s attribution, read from its answer: a value\'s subjects, or nobody; an entry of no shape is none, and two for one value are its subjects together, in either order', () => {
    const entries = [
        { value: V[0], subjects: [A] }, { value: V[1], subjects: ['nobody'] }, { value: V[2], subjects: 'nobody' }, { value: V[0], subjects: [B] },
        { value: V[3] }, { subjects: [A] }, 'x', { value: V[3], subjects: [] }, { value: V[2], subjects: [A] }, { value: V[1], subjects: ['nobody'] },
    ];
    const expected = new Map<string, Said>([[V[0], [A, B].sort()], [V[1], 'nobody'], [V[2], [A]]]);
    assert.deepEqual(new Map(modelAttribution(entries)), expected);
    assert.deepEqual(new Map(modelAttribution([...entries].reverse())), expected, 'the reversed order, the same');
    assert.deepEqual([...modelAttribution(null)], []);
});

test('in a row of two persons, the type decides first, then the model, and what neither decides is unowned; in a row of one, hers; in a row of none, nothing', () => {
    const two = attribute({
        values: [V[3], V[0], V[1], V[2], V[0]], persons: [B, A, ORG],
        byType: new Map<string, Said>([[V[0], [A, ORG]], [V[1], 'nobody']]),
        model: new Map<string, Said>([[V[0], [B]], [V[2], [B, ORG, tier12Tag('PERSON', '0000000000000009')]]]),
    });
    assert.deepEqual(two.valueSubjects, { [V[0]]: [A], [V[1]]: 'nobody', [V[2]]: [B], [V[3]]: 'unowned' });
    assert.deepEqual(two.counts, { byBrief: 0, byType: 2, byModel: 1, nobody: 1, hers: 0, unowned: 1, subjectsDropped: 2 });
    assert.equal(valueSubjectsOk(two.valueSubjects, [A, B, ORG]), null);
    const one = attribute({ values: [V[0], V[1]], persons: [A, ORG], model: new Map<string, Said>([[V[1], 'nobody']]) });
    assert.deepEqual(one.valueSubjects, { [V[0]]: [A], [V[1]]: 'nobody' });
    assert.equal(attribute({ values: [V[0]], persons: [ORG], model: new Map() }).valueSubjects, null);
    assert.deepEqual(attribute({ values: [], persons: [A], model: new Map() }).valueSubjects, {});
});

// A value the masker read as a person's: a type's 'nobody' for it decides nothing, nor a model's, and the next rule decides; another
// value's 'nobody' stands. @lesson -- red with `personal` read by neither rule (subjects.ts, attribute): the dates nobody's.
test('a value the masker marked a person\'s is never nobody\'s: a type\'s or a model\'s nobody for it falls to the next rule', () => {
    const [born, also] = [tier3Tag('DOB', NS, 5), tier3Tag('DOB', NS, 6)];
    const nobody = new Map<string, Said>([[born, 'nobody'], [also, 'nobody'], [V[0], 'nobody']]);
    const one = attribute({ values: [born, also, V[0]], persons: [A], byType: new Map<string, Said>([[born, 'nobody']]), model: nobody, personal: new Set([born, also]) });
    assert.deepEqual(one.valueSubjects, { [born]: [A], [also]: [A], [V[0]]: 'nobody' });
    assert.deepEqual(one.counts, { byBrief: 0, byType: 0, byModel: 1, nobody: 1, hers: 2, unowned: 0, subjectsDropped: 0 });
    const typed = attribute({ values: [born], persons: [A, B], byType: new Map<string, Said>([[born, 'nobody']]), model: new Map<string, Said>([[born, [B]]]), personal: new Set([born]) });
    assert.deepEqual(typed.valueSubjects, { [born]: [B] }, 'the type\'s nobody passed over: the model\'s subjects');
    assert.deepEqual(attribute({ values: [born], persons: [A, B], model: nobody, personal: new Set([born]) }).valueSubjects, { [born]: 'unowned' });
});

test('a value of more subjects than MAX_SUBJECTS is named, never cut: the caller refuses its record, or writes it unowned', () => {
    const persons = Array.from({ length: MAX_SUBJECTS + 1 }, (_, i) => tier12Tag('PERSON', i.toString(16).padStart(16, '0')));
    const crowded = attribute({ values: [V[0]], persons, model: new Map<string, Said>([[V[0], persons]]) });
    assert.deepEqual(crowded.pastTheBound, [V[0]]);
    assert.equal((crowded.valueSubjects?.[V[0]] as readonly string[]).length, MAX_SUBJECTS + 1);
    assert.match(String(valueSubjectsOk(crowded.valueSubjects, persons)), /17 subjects/);
});

/** A line's signs for its tags: her name as a place's and as a person's, his, another place's, an e-mail address, the value asked and others. */
const SIGNS: Readonly<Record<string, string>> = {
    C: tier12Tag('LOCATION', 'c'.repeat(16)), P: tier12Tag('PERSON', 'c'.repeat(16)), M: A, D: tier12Tag('LOCATION', 'd'.repeat(16)), O: ORG, E: tier12Tag('EMAIL', 'e'.repeat(16)),
    V: V[0], W: V[1], S: tier3Tag('ADDRESS', NS, 7),
};
const signed = (text: string) => text.replaceAll(/\{([A-Z])\}/gu, (_all, sign: string) => SIGNS[sign]!);

// @lesson -- red with the names of the whole sentence, or of the whole line, beside a value (subjects.ts, clausesWith): a company's figures stand with who signed them; with a figure that comes
// before the name given to it, or one place of a value that no name precedes passed over (namesBeside): the fee that everybody pays goes with who paid it; and with a point before a number or a
// value, or one after a number, read as a sentence's end (sentencesOf): a debt of his stands with her alone.
test('the names a value stands with: those of its clause, where one comes before it, wherever it stands in a text that names any beside it; of a text that names none there, none', () => {
    const lines: ReadonlyArray<readonly [string, string]> = [
        // A card, a list on one line, a list of lines, a table.
        ['CARD {C} {E} owes {V} at stall 34. {M} took the note.', 'C'], ['CARD {C} {E} owes {V} at {S}. {M} took the note.', 'C'], ['{C}, {E}, owes {V}; {M}, {E}, owes {W}; {D}, paid.', 'C'],
        ['{C} {E} {V}\n{M} {E} {W}', 'C'], ['Contact | E-mail | Balance\n{C} | {E} | {V}\n{M} | {E} | {W}', 'C'], ['{M} has {W}\u061B {C} has {V}\u061B {D} has none', 'C'],
        // Sentences, and two names in one.
        ['{M} opened the hall. {C} lives at {V} and keeps the key.', 'C'], ['{C} says: "I owe {V}." {M} laughed.', 'C'], ['{C} lent {V} to {M}, who still owes {W} of it.', 'CM'],
        ['{O} turned over {V}, says {C}.', 'CO'], ['{P} and {C} owe {V}.', 'CP'], ['{C}\u8CA0\u8CAC\u3002{M}\u6B20{V}\u3002', 'M'],
        // A clause that names nobody, whatever its sentence and its line name.
        ['{C} came late. She owes {V} for the lamps.', ''], ['{C}; stall 34; owes {V}', ''], ['Net {V}; VAT {W}; signed by {C}', ''], ['{C}\n{E}\nBalance: {V}\n{M}', ''], ['{C}\n{V}\n{M}', ''], ['Total: {V}', ''], ['', ''],
        // A figure that comes before the name: a price list's, a budget's, a table of costs'.
        ['Booth 3x3: {V}, ask {C}', ''], ['The budget is {V}, said {C}.', ''], ['Hall rent | {V} | {C}', ''], ['{V} from {C}. {M} signed.', ''],
        // A point that ends no sentence: an abbreviation's, a number's, an ordinal's, a date's.
        ['{M} owes ca. {V} to {C}.', 'CM'], ['{M} owes, as of no. 5, {V} to {C}.', 'CM'], ['{M} schuldet seit dem 3. Mai {V} an {C}.', 'CM'], ['{M} zahlt bis zum 3. 5. 2026 {V} an {C}. Danach nichts.', 'CM'],
        // One after a number ends a sentence where a name follows, as the line's end does before any word; and a value that stands twice stands with both, or with neither.
        ['{C} paid at stall 34. {M} owes {V}.', 'M'], ['{C} paid at stall 34\nThen {M} owes {V}.', 'M'], ['{C} owes {V}. {M} owes {V}.', 'CM'], ['Fee for everybody: {V}\n{C} paid {V} at the gate.', ''],
    ];
    for (const [line, names] of lines) assert.deepEqual([...namesBeside(V[0], [signed(line)])].sort(), [...names].map((sign) => SIGNS[sign]!).sort(), line);
    assert.deepEqual([...namesBeside(V[0], ['no value', signed('{C} owes {V}.'), V[0], signed('{M} owes {V}.')])], [SIGNS.C, A], 'of several texts, those of each, and none of a field that holds the value alone');
    assert.deepEqual([...namesBeside(V[0], [signed('{C} owes {V}.'), signed('Booth 3x3: {V}, ask {C}')])], [], 'one of them telling it before the name');
});

// @lesson -- red with the names of a person field filtered to persons' (subjects.ts, namedByType): whose the amount is, by its type, is told of nobody; and with an address
// of hers in that field taken for a name beside hers.
test('the names a type gives a value to, whatever their tags: those its person fields hold; none where they hold none', () => {
    const rules = [{ field: 'due', person: 'debtor' }, { field: 'due', person: 'guarantor' }, { field: 'paid', person: 'payer' }];
    const named = namedByType(rules, { due: V[0], debtor: `${SIGNS.C} ${SIGNS.E}`, guarantor: [B, `TEST ${ORG}`], paid: [V[1], `TEST ${V[2]}`], payer: `TEST a name in clear, ${SIGNS.E}`, note: A });
    assert.deepEqual([...named], [[V[0], [SIGNS.C, ORG, B]]]);
    assert.deepEqual([...namedByType(null, { due: V[0], debtor: SIGNS.C }), ...namedByType(rules, null)], [], 'of no type, or of no fields');
});
