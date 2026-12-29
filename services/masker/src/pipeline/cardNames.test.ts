// A NAME OF NO CONTEXT. A shop on a card's line, its words read by themselves (alone.ts), is hidden there and settles nothing: what the write
// proposes of it says so, its page's registry says no type of it, and a reading in a context gives it its type, in its text whichever comes first,
// in a later one by the registry's promotion (services/core/src/repositories/registryWrite.ts), before the judge too. So does a tag that a turn's
// words take off the stores alone. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEMORY_ID } from '../calls/testing/world.ts';
import { TAG_TYPE, type Reading } from '../categories.ts';
import { sealedIdentities } from '../calls/ingestMask.ts';
import type { NameType } from '../entities.ts';
import { nodeViews } from '../identity/nodes.ts';
import { rebuiltPages } from '../identity/pages.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { maskedTextEntries, type QuestionVocabulary } from '../tags/vocabulary.ts';
import { maskDerived } from './derived.ts';
import { mask, planWhole, writeOfPlan, type MaskDeps } from './mask.ts';
import { askedPlan } from './question.ts';

const signal = () => new AbortController().signal;
const NAME = 'ZORVANE';
const { id: ID } = identify(TEST_KEYS, 'ORGANIZATION', canonicalName(NAME, 'ORGANIZATION'));
const LINE = `BY CARD ${NAME} 9.50.`;
const CONTEXT = `The refund came from ${NAME} today.`;

/** A model that takes the name beside CARD for a card, reads its words alone `as` one kind and, in any other place, `inContext` as another. */
const port = (as: Reading, inContext: Reading | null = 'organization'): NerPort => ({
    ...nerDouble(), detect: async (texts) => texts.map((t) => [...t.matchAll(/ZORVANE/gu)].flatMap(({ index: at }): NerSpan[] => {
        const category = t === NAME ? as : t.startsWith('CARD ', at - 5) ? 'card' : inContext;
        return category === null ? [] : [{ start: at, end: at + NAME.length, type: TAG_TYPE[category], category, score: 0.9 }];
    })),
});
const deps = (ner: NerPort, extra: Partial<MaskDeps> = {}): MaskDeps => ({
    keys: TEST_KEYS, ner, findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7), ...extra,
});
const typesOf = (text: string) => [...text.matchAll(/\[([A-Z]+)_[0-9a-f]{16}\]/gu)].map(([, type]) => type);
/** What a write says of the name: its tags' types, whether it proposes it as one whose type no context gave, and the type each of its places was read as. */
async function written(text: string, own: MaskDeps) {
    const result = await mask(text, own, signal());
    return { types: typesOf(result.masked), unsettled: result.identities.map((i) => i.unsettled === true), detected: (result.dictionary.occurrences ?? []).map((o) => o.detected) };
}

// @lesson -- red with a card's reading proposed as any other (mask.ts, writeOfPlan; spans.ts, the vote): the first line on which a bank writes a shop
// settles for the project what the shop is, a person or a place where a contract says a company; red with a type that the text's own context gives
// lost to the line's, by its place or its score; red with the line's type written in the page's registry, which the judge reads.
test('@lesson a name that only a card\'s line gives is hidden under the type its words read alone, proposed as one of no context and with none in its registry; one that a context of its text reads too takes that type at every place, settled; one the registry knows, the registry\'s', async () => {
    for (const as of ['person', 'city', 'organization'] as const) {
        const alone = await written(LINE, deps(port(as)));
        assert.deepEqual(alone, { types: [TAG_TYPE[as]], unsettled: [true], detected: [null] }, `read alone as ${as}`);
        for (const text of [`${LINE} ${CONTEXT}`, `${CONTEXT} ${LINE}`]) {
            const { types, unsettled, detected } = await written(text, deps(port(as)));
            assert.deepEqual([types, unsettled, new Set(detected)], [['ORGANIZATION', 'ORGANIZATION'], [false], new Set([null, 'ORGANIZATION'])], text);
        }
    }
    const known = deps(port('person'), { knownTypes: new Map<string, NameType>([[ID, 'LOCATION']]) });
    assert.deepEqual(await written(LINE, known), { types: ['LOCATION'], unsettled: [false], detected: ['LOCATION'] }, 'the registry\'s, which a context gave it');
    assert.deepEqual((await written(CONTEXT, deps(port('person')))).unsettled, [false], 'the control: a context alone');
});

// @lesson -- red with what a card's words read alone left out of what the core is told (calls/ingestMask.ts, sealedIdentities): the registry would hold it whole.
test('@lesson a write tells the core of a name of no context by the mark of one read in part, and of no other', async () => {
    const of = async (text: string) => sealedIdentities(new Uint8Array(32).fill(9), 0, { workspace: 'TEST-lessons', space: 'TEST-cards' }, (await mask(text, deps(port('person')), signal())).identities,
        (n) => new Uint8Array(n).fill(3)).identities.map((i) => [i.id, i.type, i.partsOnly]);
    assert.deepEqual([await of(LINE), await of(CONTEXT)], [[[ID, 'PERSON', true]], [[ID, 'ORGANIZATION', undefined]]]);
});

// @lesson -- red with a derived text's name of a card's words alone proposed whole (derived.ts, `settled`): a brief that quotes a statement's line would
// settle what the line did not; red with a whole reading in a context marked too.
test('@lesson a derived text that quotes a card\'s line proposes its name as one read in part; one that names it in a context, whole', async () => {
    const of = async (text: string) => {
        const { derived, identities } = await maskDerived({ texts: [], forms: [] }, [{ text }], deps(port('person')), signal());
        return [typesOf((derived[0] as { readonly masked: string }).masked), identities.map((i) => [i.type, i.partsOnly])];
    };
    assert.deepEqual([await of(`It shows ${LINE}`), await of(CONTEXT)], [[['PERSON'], [['PERSON', true]]], [['ORGANIZATION'], [['ORGANIZATION', false]]]]);
});

// @lesson -- red with a turn's words given no tag of a name that the project's known names leave out (heldTags.ts, shownTypes): a chat could not ask after
// a shop that only a statement names; red with the turn's write proposing it settled, under a type that no context gave.
test('@lesson a turn\'s word takes the tag that its asker\'s view shows of a name of no context, under the type that the tag stands under, and proposes it unsettled; where nobody shows it, or the texts write the word, it stays', async () => {
    const shows = (text: string): QuestionVocabulary => ({ entries: new Set(maskedTextEntries(TEST_KEYS, text).vocabulary.entries), keys: new Set(), ids: new Set([ID]) });
    const vocabulary = shows('They did sell');
    const turn = async (shownTypes: ReadonlyMap<string, NameType>, view = vocabulary) => {
        const own = deps(port('person', null), { shownTypes });
        const { result } = writeOfPlan((await askedPlan(await planWhole(`What did ${NAME} sell?`, own, signal()), own, { vocabulary: view }, signal())).plan, own);
        return [result.masked, result.identities.map((i) => [i.type, i.unsettled])];
    };
    assert.deepEqual(await turn(new Map([[ID, 'LOCATION']])), [`What did [LOCATION_${ID}] sell?`, [['LOCATION', true]]]);
    assert.deepEqual(await turn(new Map()), [`What did ${NAME} sell?`, []], 'a name that no view shows');
    assert.deepEqual(await turn(new Map([[ID, 'LOCATION']]), { ...vocabulary, ids: new Set() }), [`What did ${NAME} sell?`, []], 'a tag that the stores hold not');
    assert.deepEqual(await turn(new Map([[ID, 'LOCATION']]), shows(`They did sell ${NAME}`)), [`What did ${NAME} sell?`, []], 'a word that the texts write');
});

// @lesson -- red with a mention of no detected type counted as any other (identity/nodes.ts, nodeViews; pages.ts, `unsettled`): a shop that ten statements
// write is a person to the judge, whatever the contract says it is.
test('@lesson the judge reads the type that a context gave, however many cards\' lines write the name; that of the lines alone only where no context gave one', async () => {
    const ns = (n: number) => String(n).repeat(16);
    const page = (n: number, type: NameType, detected: NameType | null) => ({
        passage: { document: `doc_${MEMORY_ID.slice(0, 31)}${n}`, version: 1, page: 1, ordinal: 1, write: ns(n), text: `[${type}_${ID}] sold it.` },
        registry: { forms: [{ id: ID, form: NAME }], occurrences: [{ id: ID, place: 0, linked: false, detected }] },
    });
    const typeOf = async (pages: ReadonlyArray<ReturnType<typeof page>>) => (await nodeViews((await rebuiltPages(pages.map((p) => p.passage), new Map(pages.map((p) => [p.passage.write, p.registry])))).pages)).get(ID)!.type;
    const lines = [page(1, 'PERSON', null), page(2, 'PERSON', null), page(3, 'PERSON', null)];
    assert.deepEqual([await typeOf([...lines, page(4, 'ORGANIZATION', 'ORGANIZATION')]), await typeOf(lines), await typeOf([page(5, 'PERSON', 'PERSON'), ...lines.slice(0, 1), page(4, 'ORGANIZATION', 'ORGANIZATION'), page(6, 'ORGANIZATION', 'ORGANIZATION')])],
        ['ORGANIZATION', 'PERSON', 'ORGANIZATION']);
});
