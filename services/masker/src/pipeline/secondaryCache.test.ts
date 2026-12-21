// The cache of a document's secondary texts, alone: its key the model's identity and the exact
// text, as an imprint computed here apart; its value the spans the model gave, frozen, never touched by a caller; each text asked once a call,
// the answers in the order given; a bound past which the oldest written goes first; a call the model fails writes nothing; emptied whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../canonicalJson.ts';
import { configurationOf, NER_MODEL } from '../ner/model.ts';
import { NerUnavailable, type NerIdentity, type NerPort, type NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { imprintOf, SecondaryCache } from './secondaryCache.ts';

const signal = () => new AbortController().signal;

/** A port whose answer to a text is one span over its first word, read as an organization; every text it is sent, counted. */
function port(identity: NerIdentity = nerDouble().identity, fail = false): NerPort & { readonly sent: string[] } {
    const sent: string[] = [];
    return {
        sent, identity, maxChars: 3000,
        detect: async (texts) => {
            if (fail) throw new NerUnavailable();
            sent.push(...texts);
            return texts.map((t) => [{ start: 0, end: t.indexOf(' ') < 0 ? t.length : t.indexOf(' '), type: 'ORGANIZATION', category: 'organization', score: 0.5 + t.length / 1000 }]);
        },
    };
}

test('@lesson the key is the model\'s identity and the exact text, as an imprint: the same text under the same model hits; one character off, or another model, misses', async () => {
    const identity = nerDouble().identity;
    const expected = createHash('sha256');
    for (const part of [canonicalJson({ ...identity, configuration: configurationOf(NER_MODEL) }), 'Velt Holdings']) {
        expected.update(`${Buffer.byteLength(part, 'utf8')}:`).update(part, 'utf8');
    }
    assert.equal(imprintOf(identity, 'Velt Holdings'), expected.digest('hex'));
    assert.ok(!imprintOf(identity, 'Velt Holdings').includes('Velt'), 'no clear text in the key');
    const cache = new SecondaryCache();
    const a = port(identity);
    await cache.read(a, ['Velt Holdings'], signal());
    await cache.read(a, ['Velt Holdings', 'Velt Holdings ', 'velt Holdings'], signal());
    assert.deepEqual(a.sent, ['Velt Holdings', 'Velt Holdings ', 'velt Holdings'], 'the same text answered; a space more, another case, asked');
    const b = port({ ...identity, revision: 'f'.repeat(40) });
    await cache.read(b, ['Velt Holdings'], signal());
    assert.deepEqual(b.sent, ['Velt Holdings'], 'another model is another key');
});

test('@lesson the value is the spans the model gave, frozen: what a hit answers is what the model answered, and no caller can change it', async () => {
    const cache = new SecondaryCache();
    const p = port();
    const first = await cache.read(p, ['Quenmere Trust', 'Ashby Mills'], signal());
    const second = await cache.read(p, ['Ashby Mills', 'Quenmere Trust'], signal());
    assert.deepEqual(second, [first[1], first[0]]);
    assert.deepEqual(first[0], [{ start: 0, end: 8, type: 'ORGANIZATION', category: 'organization', score: 0.514 }]);
    const span = second[0]![0] as NerSpan & { start: number };
    assert.throws(() => { span.start = 5; }, TypeError);
    assert.throws(() => { (second[0] as NerSpan[]).push(span); }, TypeError);
    assert.deepEqual((await cache.read(p, ['Ashby Mills'], signal()))[0], [{ start: 0, end: 5, type: 'ORGANIZATION', category: 'organization', score: 0.511 }]);
    assert.deepEqual(p.sent, ['Quenmere Trust', 'Ashby Mills']);
});

test('each text asked of the model once a call, the answers in the order given', async () => {
    const cache = new SecondaryCache();
    const p = port();
    const answers = await cache.read(p, ['Velt', 'Ashby Mills', 'Velt', 'Ashby Mills'], signal());
    assert.deepEqual(p.sent, ['Velt', 'Ashby Mills']);
    assert.deepEqual(answers.map((a) => a[0]!.end), [4, 5, 4, 5]);
    assert.deepEqual(cache.counts(), { asked: 4, sent: 2, answered: 0, evicted: 0, dropped: 0 });
});

test('@lesson the bound: past it the oldest text written goes first, and is asked again', async () => {
    const cache = new SecondaryCache(2);
    const p = port();
    await cache.read(p, ['One Co', 'Two Co'], signal());
    await cache.read(p, ['One Co'], signal());
    await cache.read(p, ['Three Co'], signal());
    assert.equal(cache.counts().evicted, 1, 'three written, one written out: two held');
    await cache.read(p, ['Two Co', 'Three Co'], signal());
    await cache.read(p, ['One Co'], signal());
    assert.deepEqual(p.sent, ['One Co', 'Two Co', 'Three Co', 'One Co'], 'One Co, the oldest written, went when Three Co came: a hit does not keep it');
    assert.deepEqual(cache.counts(), { asked: 7, sent: 4, answered: 3, evicted: 2, dropped: 0 });
    assert.throws(() => new SecondaryCache(0), RangeError);
});

test('a call the model fails writes nothing and fails as the model did; emptied, the cache answers nothing it held', async () => {
    const cache = new SecondaryCache();
    await assert.rejects(cache.read(port(undefined, true), ['Velt Holdings'], signal()), NerUnavailable);
    const p = port();
    await cache.read(p, ['Velt Holdings'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings'], 'the failed call wrote nothing: the text asked again');
    cache.clear();
    assert.equal(cache.counts().dropped, 1);
    await cache.read(p, ['Velt Holdings'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings', 'Velt Holdings']);
});

test('@lesson the cache\'s instance is frozen as its class and prototype are: no caller redefines what a later page of the session reads', () => {
    const cache = new SecondaryCache();
    assert.ok(Object.isFrozen(cache) && Object.isFrozen(SecondaryCache) && Object.isFrozen(SecondaryCache.prototype));
    assert.throws(() => Object.defineProperty(cache, 'read', { value: async () => [] }), TypeError);
});
