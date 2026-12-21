import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { deriveTagKeys } from '../tags/keys.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { detectWindowed } from '../ner/windows.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { generateCorpus } from '../testing/corpus/generate.ts';
import type { CorpusDocument } from '../testing/corpus/corpus.ts';
import type { NameType } from '../entities.ts';

// The whole English corpus, v1, generated in process (the corpus's generator; generate.test.ts pins its bytes to the frozen
// copy, sha256 673b4aff...), through mask(), on the NER's double and windows: for each document the double finds its
// gold names' bare cores (the gold's `core`, as a model that leaves the affixes out gives them, so the extension has
// work to do), as whole words in any case, each read as its gold type's category.
const DOCS: readonly CorpusDocument[] = generateCorpus('h1-corpus-v1');
const signal = new AbortController().signal;
const NAMES: readonly string[] = ['PERSON', 'ORGANIZATION', 'LOCATION'];
const findNames = (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s);

/** The double of one document: a function of the document alone. */
function doubleFor(doc: CorpusDocument): NerPort {
    const found: DoubleName[] = [];
    for (const e of doc.entities) {
        if (!NAMES.includes(e.type)) continue;
        const [start, end] = e.core ?? [e.start, e.end];
        found.push(nameOf(doc.text.slice(start, end), e.type as NameType));
    }
    return nerDouble({ names: found });
}

/** A randomness that is a function of the document alone: two runs mint the same namespaces, so they compare whole. */
const seeded = (id: string) => (n: number) => new Uint8Array(createHash('sha256').update(`namespace/${id}`).digest().subarray(0, n));

async function maskAll(order: readonly CorpusDocument[], depsFor: (doc: CorpusDocument) => MaskDeps): Promise<Map<string, MaskResult>> {
    const out = new Map<string, MaskResult>();
    for (const doc of order) out.set(doc.id, await mask(doc.text, depsFor(doc), signal));
    return out;
}

test('the same English corpus gives the same masked text and the same tags every time, in any order of the documents', async () => {
    assert.equal(DOCS.length, 878);
    const depsFor = (keys = TEST_KEYS) => (doc: CorpusDocument): MaskDeps =>
        ({ keys, ner: doubleFor(doc), findNames, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: seeded(doc.id) });
    const first = await maskAll(DOCS, depsFor());
    const second = await maskAll(DOCS, depsFor());
    const reversed = await maskAll([...DOCS].reverse(), depsFor());
    let tags = 0;
    for (const doc of DOCS) {
        const a = JSON.stringify(first.get(doc.id));
        assert.equal(JSON.stringify(second.get(doc.id)), a, doc.id);
        assert.equal(JSON.stringify(reversed.get(doc.id)), a, `${doc.id}, in the reverse order`);
        tags += first.get(doc.id)!.anchors.length;
    }
    assert.ok(tags > 10_000, `the comparison is over the corpus's tags, not an empty set: ${tags}`);
    // The positive control: another key gives other tags, so "the same" above is a finding about the pipeline.
    const other = await maskAll(DOCS.slice(0, 20), depsFor(deriveTagKeys(new Uint8Array(32).fill(1))));
    assert.ok(DOCS.slice(0, 20).some((d) => other.get(d.id)!.masked !== first.get(d.id)!.masked));
});

test('with the system\'s randomness each write has its own namespace, and the rest of the masked text is the same', async () => {
    const sample = DOCS.filter((_, i) => i % 9 === 0);
    const depsFor = (doc: CorpusDocument): MaskDeps => ({ keys: TEST_KEYS, ner: doubleFor(doc), findNames, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: randomBytes });
    const a = await maskAll(sample, depsFor);
    const b = await maskAll(sample, depsFor);
    for (const doc of sample) {
        const x = a.get(doc.id)!;
        const y = b.get(doc.id)!;
        assert.notEqual(x.namespace, y.namespace, doc.id);
        assert.equal(x.masked.split(x.namespace).join('NS'), y.masked.split(y.namespace).join('NS'), doc.id);
        assert.deepEqual(x.anchors, y.anchors, doc.id);
    }
});
