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
import { heldNamesOf, maskedTextEntries, type QuestionVocabulary } from '../tags/vocabulary.ts';
import { maskDerived } from './derived.ts';
import { mask, maskInStretches, planWhole, writeOfPlan, type MaskDeps } from './mask.ts';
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
/** A model that takes `name` beside CARD for a card, reads it alone as a person, and `other`, in any text, as a company. */
const beside = (name: string, other?: string): NerPort => ({
    ...nerDouble(), detect: async (texts) => texts.map((t) => {
        const read = (start: number, length: number, category: Reading): NerSpan => ({ start, end: start + length, type: TAG_TYPE[category], category, score: 0.9 });
        if (t === name) return [read(0, t.length, 'person')];
        const [card, company] = [t.indexOf(`CARD ${name}`), other === undefined ? -1 : t.indexOf(other)];
        return [...(card < 0 ? [] : [read(card + 5, name.length, 'card')]), ...(company < 0 ? [] : [read(company, other!.length, 'organization')])];
    }),
});
/** A model that reads the name's words alone as `alone` and, in any other text, each writing of `reads` as said, one after another. */
const inOrder = (name: string, alone: Reading, ...reads: ReadonlyArray<readonly [surface: string, as: Reading]>): NerPort => ({
    ...nerDouble(), detect: async (texts) => texts.map((t) => {
        let from = 0;
        return (t === name ? [[name, alone] as const] : reads).flatMap(([surface, category]): NerSpan[] => {
            const start = t.indexOf(surface, from);
            if (start < 0) return [];
            from = start + surface.length;
            return [{ start, end: from, type: TAG_TYPE[category], category, score: 0.9 }];
        });
    }),
});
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
    assert.deepEqual((await written(LINE, known)).types, ['LOCATION'], 'the registry\'s, which a context gave it');
    assert.deepEqual((await written(CONTEXT, deps(port('person')))).unsettled, [false], 'the control: a context alone');
    // Of a name that no card gives, whatever hides it: read as a person, which the profile lets out, and as a login, which it hides.
    const login = inOrder(NAME, 'person', [NAME, 'person'], [NAME, 'username']);
    const { types, unsettled } = await written(`${NAME} wrote. The login is ${NAME}.`, deps(login, { profile: { version: 1, off: new Set(['person'] as const) } }));
    assert.deepEqual([types, unsettled], [['PERSON', 'PERSON'], [false]]);
});

// @lesson -- red with a type that only a stretch the model reads not, a tie or a line's place gives (spans.ts, the vote; propagation.ts, `open`): an acronym
// that its text defines beside a company, a second place of a name, one inside a reading that the profile lets out, one in a link's address. Each says of the
// name what the reading it comes from says: a context's settles it, a card's words alone settle it nowhere.
test('@lesson a place that the model reads not takes the type of the reading it comes from, and settles it where a context gave that reading; the first context decides a tie, never the card\'s line', async () => {
    const card = 'BY CARD ZQG 9.50.', defined = 'The refund came from Zorvane Quill Group (ZQG).';
    for (const text of [`${card} ${defined}`, `${defined} ${card}`]) {
        const { types, unsettled } = await written(text, deps(beside('ZQG', 'Zorvane Quill Group')));
        assert.deepEqual([types, unsettled], [['ORGANIZATION', 'ORGANIZATION', 'ORGANIZATION'], [false, false]], text);
    }
    const again = await written(`${LINE} Then ${NAME} wrote.`, deps(port('person', null)));
    assert.deepEqual(again, { types: ['PERSON', 'PERSON'], unsettled: [true], detected: [null, null] }, 'a second place that nothing reads');
    const [card1, firm] = [[NAME, 'card'], [NAME, 'organization']] as const;
    assert.deepEqual((await written(`${LINE} ${CONTEXT} We met in ${NAME}.`, deps(inOrder(NAME, 'city', card1, firm, [NAME, 'city'])))).types, ['ORGANIZATION', 'ORGANIZATION', 'ORGANIZATION'], 'a tie');
    const small = await written(`${LINE} The zorvane refund came, and ${NAME} wrote.`, deps(inOrder(NAME, 'person', card1, ['zorvane', 'organization'])));
    assert.deepEqual([small.types, small.unsettled], [['ORGANIZATION', 'ORGANIZATION', 'ORGANIZATION'], [false]], 'after a context that writes it in small letters');
    // Inside a reading that the profile lets out, and in a link's address: hidden as the name is, each says no type of its own.
    const out = { profile: { version: 1, off: new Set(['city'] as const) } }, hotel: readonly [string, Reading] = ['Hotel zorvane Palace', 'city'];
    const link = 'See https://shop.example/zorvane-quill now.', [cardOf, firmOf] = [['ZORVANE QUILL', 'card'], ['ZORVANE QUILL', 'organization']] as const;
    for (const [text, own, types] of [
        [`${LINE} We met at Hotel zorvane Palace.`, deps(inOrder(NAME, 'person', card1, hotel), out), ['PERSON', 'PERSON']],
        [`${LINE} ${CONTEXT} We met at Hotel zorvane Palace.`, deps(inOrder(NAME, 'person', card1, firm, hotel), out), ['ORGANIZATION', 'ORGANIZATION', 'ORGANIZATION']],
        [`BY CARD ZORVANE QUILL 9.50. ${link}`, deps(inOrder('ZORVANE QUILL', 'person', cardOf)), ['PERSON', 'PERSON']],
        [`BY CARD ZORVANE QUILL 9.50. The refund came from ZORVANE QUILL. ${link}`, deps(inOrder('ZORVANE QUILL', 'person', cardOf, firmOf)), ['ORGANIZATION', 'ORGANIZATION', 'ORGANIZATION']],
    ] as const) {
        const found = await written(text, own);
        assert.deepEqual([found.types, found.detected], [types, types.map((type, i) => (type === 'ORGANIZATION' && i === 1 ? type : null))], text);
    }
});

// @lesson -- red with a name's tag that a write copies proposed as a reading's own (spans.ts, withCopies): a memory that an agent writes from a statement's
// line, its shop under the tag it read there, would settle what the line did not. Red with the copy's type taken for the name's, the first in the text,
// beside a context that says another (mask.ts, savedTypes): the registry would hold the line's guess as what the shop is.
test('@lesson a write that copies a name\'s tag masks the name under it, and proposes it as one of no context; a context of the same text gives it its type at both places, whichever comes first', async () => {
    const copying = async (text: string, inContext: Reading | null) => {
        const start = text.indexOf(NAME), at = { start, end: start + NAME.length };
        const { result } = (await maskInStretches(text, [at], deps(port('person', inContext)), signal(), [{ ...at, type: 'LOCATION', id: ID }]))!;
        return [result.masked, result.identities.map((i) => [i.type, i.unsettled])];
    };
    assert.deepEqual(await copying(`Then ${NAME} wrote.`, null), [`Then [LOCATION_${ID}] wrote.`, [['LOCATION', true]]]);
    assert.deepEqual(await copying(`Paid to ${NAME}: ${CONTEXT}`, 'organization'), [`Paid to [ORGANIZATION_${ID}]: ${CONTEXT.replace(NAME, `[ORGANIZATION_${ID}]`)}`, [['ORGANIZATION', undefined]]]);
});

// @lesson -- red with what a card's words read alone left out of what the core is told (calls/ingestMask.ts, sealedIdentities): the registry would hold it whole;
// red with a derived text's left unmarked (derived.ts, `unsettled`): so would a fact that a chat remembers of a statement's line (calls/facts.ts).
test('@lesson a write, a page\'s or a fact\'s, tells the core of a name of no context by the mark of one read in part, and of no other', async () => {
    const told = (identities: Parameters<typeof sealedIdentities>[3]) => sealedIdentities(new Uint8Array(32).fill(9), 0, { workspace: 'TEST-lessons', space: 'TEST-cards' }, identities,
        (n) => new Uint8Array(n).fill(3)).identities.map((i) => [i.id, i.type, i.partsOnly]);
    const page = async (text: string) => told((await mask(text, deps(port('person')), signal())).identities);
    const fact = async (text: string) => told((await maskDerived({ texts: [], forms: [] }, [{ text }], deps(port('person')), signal())).identities);
    for (const write of [page, fact]) assert.deepEqual([await write(LINE), await write(CONTEXT)], [[[ID, 'PERSON', true]], [[ID, 'ORGANIZATION', undefined]]]);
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

// @lesson -- red with a turn's words given no tag of a name that the project's known names leave out (heldTags.ts, storesOf): a chat could not ask after
// a shop that only a statement names; red with the turn's write proposing it settled, under a type that no context gave.
test('@lesson a turn\'s word takes the tag that its asker\'s view shows of a name of no context, under the type that the tag stands under, and proposes it unsettled; where nobody shows it, or the texts write the word, it stays', async () => {
    const shows = (text: string): QuestionVocabulary => ({ entries: new Set(maskedTextEntries(TEST_KEYS, text).vocabulary.entries), keys: new Set(), ids: new Set([ID]) });
    const vocabulary = shows('They did sell');
    const turn = async (types: ReadonlyMap<string, NameType>, view = vocabulary) => {
        const own = deps(port('person', null));
        const { result } = writeOfPlan((await askedPlan(await planWhole(`What did ${NAME} sell?`, own, signal()), own, { vocabulary: { ...view, names: heldNamesOf(types) } }, signal())).plan, own);
        return [result.masked, result.identities.map((i) => [i.type, i.unsettled]), (result.dictionary.occurrences ?? []).map((o) => o.detected)];
    };
    assert.deepEqual(await turn(new Map([[ID, 'LOCATION']])), [`What did [LOCATION_${ID}] sell?`, [['LOCATION', true]], [null]]);
    assert.deepEqual(await turn(new Map()), [`What did ${NAME} sell?`, [], []], 'a name that no view shows');
    assert.deepEqual(await turn(new Map([[ID, 'LOCATION']]), { ...vocabulary, ids: new Set() }), [`What did ${NAME} sell?`, [], []], 'a tag that the stores hold not');
    assert.deepEqual(await turn(new Map([[ID, 'LOCATION']]), shows(`They did sell ${NAME}`)), [`What did ${NAME} sell?`, [], []], 'a word that the texts write');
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
