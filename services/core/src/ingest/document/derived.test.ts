// The masking of a generated text, and what the writer owes such a text before it stores it (derived.ts): a generated object cut into
// its string leaves and put back in their places, each as the masker answered it; a row's handles read off its texts; a number no double
// holds exactly written as a string; and the measures its bounds are held to. Every text is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ESCAPE, REDACTED, cardTag, tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import {
    codePoints, cutText, erasableLength, exactNumbers, handlesOf, isIdentityTag, isPersonTag, maskBatches, rebuild, storable, textsOf,
} from './derived.ts';
import { MASKER_DOUBLE, maskerDouble } from './testing/doubles.ts';
import type { DerivedResult } from './types.ts';

const NS = '5b7d9f1a3c5e7a90';
const NO_KEYS = { erasureKeys: [], pieceKeys: [], vocabulary: [], kept: [] };
const PERSON = tier12Tag('PERSON', '3f1a9c2e7b4d6a05');
const ORG = tier12Tag('ORGANIZATION', '8c2e4a6b0d1f3e57');
const AMOUNT = tier3Tag('AMOUNT', NS, 1);

test('textsOf and rebuild: every string leaf in one fixed order, each put back in its place; a key, a number, a boolean and null are no texts', () => {
    const generated = { title: 'Lease of the Dunmarrow depot', parties: [{ tag: PERSON, role: 'tenant' }], count: 3, open: true, period: null, zeta: ['b', 'a'] };
    // Depth first, an object's members by their keys' code points, an array's in order.
    assert.deepEqual(textsOf(generated).map((t) => t.text), ['tenant', PERSON, 'Lease of the Dunmarrow depot', 'b', 'a'], 'parties.role before parties.tag');
    const back = rebuild(generated, textsOf(generated).map((t) => ({ masked: t.text.toUpperCase(), ...NO_KEYS })));
    assert.deepEqual(back, { title: 'LEASE OF THE DUNMARROW DEPOT', parties: [{ tag: PERSON.toUpperCase(), role: 'TENANT' }], count: 3, open: true, period: null, zeta: ['B', 'A'] });
    // Each as the masker answered it, whatever brackets it holds.
    const bracketed = { title: `Ledger [LEDGER_7 ${ESCAPE}NOTE_ torn [PERSON_12]` };
    assert.deepEqual(rebuild({ title: 'x' }, [{ masked: bracketed.title, ...NO_KEYS }]), bracketed);
    // The order is the object's, never its writer's: the same members written in another order give the same texts.
    assert.deepEqual(textsOf({ zeta: ['b', 'a'], period: null, open: true, count: 3, parties: [{ role: 'tenant', tag: PERSON }], title: 'Lease of the Dunmarrow depot' }), textsOf(generated));
    // A member named as a prototype is a member, before and after.
    const odd = JSON.parse('{"__proto__": "x"}') as Record<string, unknown>;
    const rebuilt = rebuild(odd, [{ masked: 'y', ...NO_KEYS }]);
    assert.equal(Object.getPrototypeOf(rebuilt), Object.prototype);
    assert.deepEqual(Object.getOwnPropertyDescriptor(rebuilt, '__proto__')?.value, 'y');
});

test('an answer of the masker of another count or another kind is the port\'s fault: refused whole, nothing of it kept', async () => {
    assert.throws(() => rebuild({ a: 'x', b: 'y' }, [{ masked: 'x', ...NO_KEYS }]), TypeError);
    assert.throws(() => rebuild({ a: 'x' }, [{ masked: 'x', ...NO_KEYS }, { masked: 'z', ...NO_KEYS }]), TypeError);
    assert.throws(() => rebuild({ a: 'x' }, [{ identifiers: [{ holdsMasked: false, holdsClear: false }], ...NO_KEYS }]), TypeError);
    const wrong = async () => ({ results: [{ masked: 'x', ...NO_KEYS }], write: { namespace: NS } });
    await assert.rejects(maskBatches(wrong, [[{ text: 'a' }, { text: 'b' }]], { texts: [], writes: [], macs: [] }), /answered 1 texts for 2/);
    await assert.rejects(maskBatches(wrong, [[{ identifiers: ['a'] }]], { texts: [], writes: [], macs: [] }), /another kind/);
    const noNamespace = async () => ({ results: [{ masked: 'x', ...NO_KEYS }], write: { namespace: 'nope' } });
    await assert.rejects(maskBatches(noNamespace, [[{ text: 'a' }]], { texts: [], writes: [], macs: [] }), /no namespace/);
    // A text answered without the keys of the names it keeps in clear is another kind: no row would store them.
    for (const unkeyed of [{ masked: 'x' }, { masked: 'x', erasureKeys: [] }, { masked: 'x', pieceKeys: [] }]) {
        const port = async () => ({ results: [unkeyed as unknown as DerivedResult], write: { namespace: NS } });
        await assert.rejects(maskBatches(port, [[{ text: 'a' }]], { texts: [], writes: [], macs: [] }), /another kind/, JSON.stringify(unkeyed));
    }
    // Groups masked as ONE write: one call of the port, its answer cut back into the groups.
    const { calls, maskDerived } = maskerDouble({ namespace: NS });
    const masked = await maskBatches(maskDerived, [[{ text: 'a' }], [], [{ text: 'b' }, { identifiers: ['c', 'd'] }]], { texts: [], writes: [], macs: [] });
    assert.equal(calls.length, 1, MASKER_DOUBLE);
    assert.deepEqual(masked.batches, [[{ masked: 'a', ...NO_KEYS }], [], [{ masked: 'b', ...NO_KEYS }, { identifiers: [{ holdsMasked: false, holdsClear: false }, { holdsMasked: false, holdsClear: false }], ...NO_KEYS }]]);
    assert.equal(masked.write.namespace, NS);
});

test('handlesOf: the strict Tier 1 and 2 tags each once in code point order, the Tier 3 tags each once with their namespace; a card, a pending person and a literal are none', () => {
    const b = tier12Tag('PERSON', '0000000000000001');
    const texts = [`${ORG} paid ${AMOUNT} to ${PERSON}`, `${PERSON} and ${b}, ${cardTag('9876')}, [PERSON_PENDING_1], ${ESCAPE}PERSON_3f1a9c2e7b4d6a05]`, tier3Tag('DOB', 'ffffffffffffffff', 2)];
    const handles = handlesOf(texts);
    assert.deepEqual(handles.tags, [ORG, b, PERSON].sort((x, y) => (x < y ? -1 : 1)), 'each once, in code point order: ASCII, a byte order');
    assert.deepEqual(handles.tier3, [{ tag: AMOUNT, namespace: NS }, { tag: tier3Tag('DOB', 'ffffffffffffffff', 2), namespace: 'ffffffffffffffff' }]);
    assert.deepEqual([isIdentityTag(PERSON), isIdentityTag(` ${PERSON}`), isIdentityTag(AMOUNT), isPersonTag(PERSON), isPersonTag(ORG)], [true, false, false, true, false]);
});

// @lesson -- a number past a double's exact range stored as a JSON number: an erasure reads and writes the row's JSON through
// JSON.parse, and the number comes back another. Red with the rule taken out.
test('a number no double holds exactly as written is written as its string; every other leaf and key as it was', () => {
    const value = exactNumbers({ big: 2 ** 53, edge: Number.MAX_SAFE_INTEGER, tiny: 1e-7, huge: 1e21, plain: 12.5, minus: -0, list: [9007199254740993, 'x', true, null] });
    assert.deepEqual(value, { big: '9007199254740992', edge: Number.MAX_SAFE_INTEGER, tiny: '1e-7', huge: '1e+21', plain: 12.5, minus: 0, list: ['9007199254740992', 'x', true, null] });
    assert.ok(Object.is((value as { minus: number }).minus, 0), 'no negative zero, which JSON writes as 0');
});

test('the measures: code points, the erasure\'s with REDACTED one, a cut never inside a tag, and a text a row can hold', () => {
    const astral = String.fromCodePoint(0x1d4b3);
    assert.deepEqual([codePoints(`a${astral}b`), `a${astral}b`.length], [3, 4]);
    assert.equal(erasableLength(`${REDACTED} and ${REDACTED}`), 7);
    assert.equal(cutText(`Paid ${AMOUNT} today`, 8), 'Paid ');
    assert.equal(cutText(`Paid ${REDACTED}`, 9), 'Paid ');
    assert.equal(cutText(`Paid ${AMOUNT}`, 5 + AMOUNT.length), `Paid ${AMOUNT}`);
    assert.equal(cutText(`${astral}${astral}x`, 2), `${astral}${astral}`, 'a cut at a code point, never inside a pair');
    assert.equal(storable(`a\u0000b\ud800c`), 'ab�c');
});
