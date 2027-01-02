// Whose each Tier 3 value of a row is (subjects.ts): the type's decision first, then the model's, then the row's one person; a value
// nobody attributed in a row of two persons unowned; a row of no person attributed nothing; every attribution in the form
// core.value_subjects_ok admits.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { MAX_SUBJECTS, attribute, modelAttribution, type Said } from './subjects.ts';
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
