// What turns red each condition of the journey's tenth to last steps (testing/faulted.ts), where identities, requests and refusals are
// met, and documents, people, sessions and the project itself go; that each rule every reply is held to is broken at some step of the
// whole journey; and that the harms a customer would have of a wrong answer, each by its name, are among what the faults turn red.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOURNEY } from './journey.ts';
import { faultsIn } from './testing/fault.ts';
import { eachTurnedRed, heldBy, isOfEveryStep } from './testing/faulted.ts';
import { WHOLE } from './testing/faults/shared.ts';
import { TABLE } from './testing/table.ts';

const HARMS = [
    'an export that leaves a document out and says nothing of it',
    'an answer that rests on a passage of its document that does not state it', 'a name beside its tag, in an answer asked masked', 'a name beside a tag of a brief, to whom the clear is withheld',
    "a document that is another customer's, among an answer's rows or its sources",
    "a person's tag beside another's name, read in clear", "an approved host's reading in clear that leaves no line", 'an answer shown a marked name that leaves no line',
    'the person erased, among the values that stand now', 'the person erased, in the answer a thread keeps', "a Space's deletion that takes another Space with it",
    'a deletion that retires the answers it has no part in', 'a deletion that empties a document it does not name', 'a deletion that takes the records of another document',
    'a key that says other operations than it was given', 'a key that says it may not ask the clear', "a document's records that are another document's", "a unit's history that is another unit's",
];

const walked = eachTurnedRed(10, JOURNEY.length);

test('each rule every reply is held to, at every step, is broken by a fault of one of them', () => {
    const broken = JOURNEY.flatMap(({ name }) => Object.keys(TABLE[name]?.[WHOLE] ?? {}).map((rule) => `${WHOLE} › ${rule}`));
    assert.deepEqual([...new Set(walked.flatMap(({ healthy }) => heldBy(healthy)).filter(isOfEveryStep))].filter((rule) => !broken.includes(rule)), []);
});

test('each harm a customer would have of a wrong answer is among the faults of the journey', () => {
    const harms = Object.values(TABLE).flatMap((faults) => Object.values(faults)).flatMap((by) => Object.values(by)).flatMap(faultsIn).flatMap(({ harm }) => harm ?? []);
    assert.deepEqual([...new Set(harms)].sort(), HARMS.toSorted());
});
