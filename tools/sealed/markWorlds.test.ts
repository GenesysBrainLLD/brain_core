// The selective clear's two worlds (testing/markWorlds.ts): pages that differ only in the organization they name, of other lengths, which
// each world's search marks and the release's model writes in every form, through the direct answer and the agent's last answer, at the
// sealed door and at the edge. What the core reads is the same bytes in both; the name reaches the release's destination alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAILING_WORLDS, MARK_WORLDS, MAY_DIFFER, RELEASED_AT, edgeMarkLife, releasedText, sealedMarkLife, type MarkLife } from './testing/markWorlds.ts';
import { compared, heldAlike } from './testing/twoWorlds.ts';

const WAITS = { timeout: 240_000 };

// @lesson -- red with the release's answer handed to the core, as the model wrote it or masked again (services/masker/src/calls/
// releaseCall.ts, release): its possessive, its initials, its legal form or a longer name holding it reach the core, whose bytes then part
// by the name's length and letters.
test('@lesson two worlds that differ only in the name their search marks, of other lengths, and in what the model shown it writes of it -- whole, a possessive, its initials, inside a longer name, with a legal form -- through the direct answer and the agent\'s last answer, at the sealed door and at the edge: the name shown to the destination alone, once a request; every byte the core reads the same', WAITS, async (t) => {
    const [a, b] = MARK_WORLDS;
    assert.ok(a.org.length !== b.org.length, 'names of other lengths');
    const doors = [['the sealed door', [await sealedMarkLife(t, a), await sealedMarkLife(t, b)]], ['the edge', [await edgeMarkLife(t, a), await edgeMarkLife(t, b)]]] as const;
    for (const [door, [x, y]] of doors) {
        for (const [m, life] of [[a, x], [b, y]] as const) {
            assert.equal(life.shown.length, 2, `${door}: one release each request, the direct answer's and the last answer's`);
            assert.ok(life.shown.every((prompt) => prompt.includes(m.org)), `${door}: the destination shown the name`);
            assert.ok(life.prompts.every((prompt) => !prompt.includes(m.org)) && life.prompts.length >= 1, `${door}: no prompt the core composed holds it`);
            assert.ok(!JSON.stringify(life.read).includes(m.org) && !JSON.stringify(life.read).includes(releasedText(m)), `${door}: nothing the core read holds it`);
        }
        for (const part of ['stored', 'statements', 'lines', 'maskerLines', 'masker'] as const) assert.ok(JSON.stringify(x.read[part]).length > 2, `the control: ${door}'s ${part} read`);
        await t.test(`${door}: what the core read of the marked answers`, (st) => alike(st, door, x, y));
    }
});

/** Two worlds' reads held alike, what differs between them a member MAY_DIFFER names, field by field, the released answer sealed where it stands. */
function alike(t: Parameters<typeof heldAlike>[0], door: keyof typeof MAY_DIFFER, x: MarkLife, y: MarkLife): void {
    heldAlike(t, x.read, y.read);
    const apart = [...compared(x.read, y.read).apart.keys()];
    assert.deepEqual(apart.filter((member) => !MAY_DIFFER[door].includes(member)), [], `${door}: what differs, field by field`);
    assert.deepEqual(RELEASED_AT[door].filter((member) => !apart.includes(member)), [], `${door}: the released answer, sealed apart`);
}

// @lesson -- red with a release that cannot answer told the core by more than one bit, or by what came of it (services/masker/src/calls/
// releaseCall.ts, release): a refusal, no JSON, a model that does not know or an error reach the core as other bytes, or the name moves
// what the core reads as its request reads on. The bit is all that may part two worlds whose releases answer apart: each world's bytes,
// beside another whose releases came to the same bit, are the same.
test('@lesson two worlds that differ in the name their search marks and in how its release cannot answer -- a refusal at the direct answer and no JSON at the last answer in one; a model that does not know and an error in the other -- read alike by the core at the sealed door and at the edge, what differs named field by field: each release tells it the one bit, the request reading on masked alike; their readers each read the agent\'s answer', WAITS, async (t) => {
    const [x, y] = FAILING_WORLDS;
    assert.ok(x.org.length !== y.org.length, 'names of other lengths');
    const doors = [['the sealed door', [await sealedMarkLife(t, x), await sealedMarkLife(t, y)]], ['the edge', [await edgeMarkLife(t, x), await edgeMarkLife(t, y)]]] as const;
    for (const [door, [p, q]] of doors) {
        for (const [m, life] of [[x, p], [y, q]] as const) {
            assert.equal(life.shown.length, 2, `${door}: each shown the name twice, the direct answer and the last answer`);
            assert.deepEqual(life.releases, ['{"answered":false}', '{"answered":false}'], `${door}: each release the one bit`);
            const answers = life.readers.map((reader) => (JSON.parse(reader) as { readonly answer: { readonly text: string; readonly reasoned: boolean } }).answer);
            assert.deepEqual(answers.map((answer) => [answer.text, answer.reasoned]), [['TEST', true], ['TEST', true]], `${door}: the reader reads the agent's answer`);
            assert.ok(!JSON.stringify(life.read).includes(m.org), `${door}: nothing the core read holds the name`);
        }
        await t.test(`${door}: what the core read of two releases that could not answer`, (st) => {
            heldAlike(st, p.read, q.read);
            const apart = [...compared(p.read, q.read).apart.keys()];
            assert.deepEqual(apart.filter((member) => !MAY_DIFFER[door].includes(member)), [], `${door}: what differs, field by field`);
        });
    }
});
