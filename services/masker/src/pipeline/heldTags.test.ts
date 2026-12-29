// A question by the tags that the stores hold (heldTags.ts), through the question's masking and a turn's plan (question.ts): which writings take a
// tag the stores hold, and which stay as the question reads them; what the summary's bounds leave untold; and that a turn, written as its question
// reads it, comes back as it was written. Every name, code and place here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeMasked, parseTags, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS } from '../../../../packages/gbtag/src/index.ts';
import { MAX_ENTITY_ANCHORS } from '../../../../packages/masker-wire/src/index.ts';
import type { Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { beside, modelBeside, type ReadBeside } from '../ner/testing/readBeside.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { maskedTextEntries, PHRASE_MOST_UNITS, type QuestionVocabulary } from '../tags/vocabulary.ts';
import { assertLinearAwaited } from '../testing/cost.ts';
import { byHeldTags, storesOf } from './heldTags.ts';
import { type MaskDeps, type MaskPlan, planMask, planWhole, writeOfPlan } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { askedPlan, maskQuestion } from './question.ts';

const signal = () => new AbortController().signal;
type Known = ReadonlyArray<readonly [string, NameType]>;
const deps = (reads: readonly ReadBeside[] = [], known: Known = [], extra: Partial<MaskDeps> = {}): MaskDeps => ({
    keys: TEST_KEYS, ner: modelBeside(reads), findNames: (port, text, s) => detectWindowed(port, text, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN,
    rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7), knownTypes: new Map(known), ...extra,
});
const codeId = (value: string, as: Reading = 'driving_licence') => identify(TEST_KEYS, 'IDENTIFIER', modelValueCanonical(as, value)).id;
const nameId = (value: string, type: NameType = 'PERSON') => identify(TEST_KEYS, type, canonicalName(value, type)).id;
const code = (value: string, as?: Reading) => `[IDENTIFIER_${codeId(value, as)}]`;
const name = (value: string, type: NameType = 'PERSON') => `[${type}_${nameId(value, type)}]`;
/** What the stores of these texts show, and these ids that they hold. */
const stores = (texts: readonly string[], ids: Iterable<string>): QuestionVocabulary => ({
    entries: new Set(texts.flatMap((text) => [...maskedTextEntries(TEST_KEYS, text).vocabulary.entries])), keys: new Set(), ids: new Set(ids),
});
const ask = async (text: string, vocabulary: QuestionVocabulary, reads: readonly ReadBeside[] = [], known: Known = []) => (await maskQuestion(text, deps(reads, known), { vocabulary }, signal())).masked;
/** A turn's text as its question asks it, its write, and the write read in clear by its own dictionary. */
async function turn(text: string, vocabulary: QuestionVocabulary, reads: readonly ReadBeside[] = [], known: Known = []) {
    const own = deps(reads, known);
    const { result } = writeOfPlan((await askedPlan(await planWhole(text, own, signal()), own, { vocabulary }, signal())).plan, own);
    const read = decodeMasked(result.masked, (tag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined
        : tag.kind === 'tier3' ? result.dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined : undefined));
    return { masked: result.masked, read, identities: result.identities.map((i) => i.id) };
}

// @lesson -- red with a question's words left as it reads them (question.ts, askedPlan; heldTags.ts): a code read in a record beside its field's name goes
// out in clear, or under the tag of a person that nobody holds, and meets no row; red with a word that some text shows taken for one.
test('@lesson a writing of one to three words that the stores show nowhere takes the tag they hold of it, read as nothing or as another kind of thing; one that they show, or longer, or of which they hold no tag, stays as the question reads it', async () => {
    const held = [codeId('ZHF-52'), codeId('Quay Nine'), codeId('Gate Of Rose'), codeId('North Gate Of Rose'), codeId('sud')];
    const as = (...surfaces: string[]) => surfaces.map((surface): ReadBeside => ({ surface, as: 'person' }));
    for (const text of ['zhf-52', 'ZHF 52', 'Quay Nine', 'gate of rose']) {
        const tag = code({ 'ZHF 52': 'ZHF-52', 'zhf-52': 'ZHF-52' }[text] ?? text);
        for (const reads of [[], as(text)]) assert.equal(await ask(`Where is ${text}?`, stores(['Lift 7 is out'], held), reads), `Where is ${tag}?`, `${text}, ${reads.length} read`);
        assert.equal(await ask(`Where is ${text}?`, stores([`Lift ${text} is out`], held)), `Where is ${text}?`, `${text}, shown`);
    }
    assert.equal(await ask('Where is North Gate Of Rose?', stores([], held)), `Where is North ${code('Gate Of Rose')}?`, 'of four words, the three they hold');
    assert.equal(await ask('Where is Quay Ten?', stores([], held), as('Quay Ten')), `Where is ${name('Quay Ten')}?`, 'none held');
    assert.equal(await ask('Go sud, to sudden Sud-9.', stores([], held)), 'Go sud, to sudden Sud-9.', 'written two ways, as below');
    assert.equal(await ask('Go sud, to sudden doors.', stores([], held)), `Go ${code('sud')}, to sudden doors.`, 'whole words alone');
    assert.equal(await ask('Is Quay Nine at zhf-52?', stores([], held)), `Is ${code('Quay Nine')} at ${code('ZHF-52')}?`, 'each writing its own, the longest first');
});

// @lesson -- red with a reading that is no guess of the model's taken away (heldTags.ts, byHeldTags): what the masking hides by a rule, by a name it
// linked, by a link's address, or by a tag that the stores hold too, would turn into another thing's.
test('@lesson a rule\'s reading, a name linked in its text, what a link holds and a reading whose own tag the stores hold each stay', async () => {
    const mail = 'ada@varnholt.example';
    const read = await ask(`Write to ${mail} now`, stores([], []));
    assert.match(read, /^Write to \[EMAIL_[0-9a-f]{16}\] now$/u, 'the control');
    assert.equal(await ask(`Write to ${mail} now`, stores([], [codeId('ada'), codeId('varnholt'), codeId(mail, 'username')])), read);
    const person: ReadBeside[] = [{ surface: 'Odalys Quenfeld', as: 'person' }, { surface: 'Quenfeld', as: 'person', where: beside('Quenfeld') }];
    const text = 'Odalys Quenfeld wrote, and Quenfeld paid.';
    const linked = await ask(text, stores([], []), person);
    assert.equal(linked, `${name('Odalys Quenfeld')} wrote, and ${name('Odalys Quenfeld')} paid.`, 'the control: the surname is the person\'s');
    assert.equal(await ask(text, stores([], [codeId('Quenfeld')]), person), linked);
    for (const link of ['See https://varnholt.example/zhf-52/plan now', 'See https://varnholt.example/a?of=zhf-52 now']) {
        assert.equal(await ask(link, stores([], [codeId('ZHF-52')])), await ask(link, stores([], [])), link);
    }
    // Its own tag held, whichever of the two more texts show.
    for (const ids of [[nameId('Quay Nine'), codeId('Quay Nine')], [codeId('Quay Nine'), nameId('Quay Nine')]]) {
        assert.equal(await ask('Where is Quay Nine?', stores([], ids), [{ surface: 'Quay Nine', as: 'person' }], [[nameId('Quay Nine'), 'LOCATION']]), `Where is ${name('Quay Nine', 'LOCATION')}?`);
    }
});

// @lesson -- red with a name's tag taken under a type of the question's own (heldTags.ts, storesOf): the rows write it under the registry's, and a name
// whose type the core did not hand would be asked under a guess; red with whichever of two held tags comes first taken for the writing's.
test('@lesson a name takes the type that the registry saved, and no tag where that was not handed; of two tags held, the one that most texts show', async () => {
    const id = nameId('Rose Quay');
    for (const type of ['PERSON', 'LOCATION', 'ORGANIZATION'] as const) assert.equal(await ask('Is Rose Quay open?', stores([], [id]), [], [[id, type]]), `Is [${type}_${id}] open?`);
    assert.equal(await ask('Is Rose Quay open?', stores([], [id])), 'Is Rose Quay open?');
    for (const ids of [[id, codeId('Rose Quay')], [codeId('Rose Quay'), id]]) {
        assert.equal(await ask('Is Rose Quay open?', stores([], ids), [], [[id, 'LOCATION']]), `Is ${ids[0] === id ? `[LOCATION_${id}]` : code('Rose Quay')} open?`);
    }
});

// @lesson -- red with a name of one word taken wherever the stores show it nowhere (heldTags.ts, amongShown): in a project whose texts are all in one
// language, `is` and `to` of a question in another would be asked as the provinces of its addresses, IS and TO.
test('@lesson a name of one word is taken beside a word that the stores show, or alone; among words they never show, which may be another language\'s, it stays; a code and a name of two words take their tags there too', async () => {
    const known: Known = [[nameId('TO', 'LOCATION'), 'LOCATION'], [nameId('Rose Quay', 'LOCATION'), 'LOCATION']];
    const held = stores(['La fattura di marzo resta da pagare'], [...known.map(([id]) => id), codeId('sud')]);
    const [to, both] = [name('TO', 'LOCATION'), name('Rose Quay', 'LOCATION')];
    for (const [text, asked] of [
        ['What is the total to pay?', 'What is the total to pay?'], ['La fattura TO?', `La fattura ${to}?`], ['TO', to], ['What goes sud of Rose Quay?', `What goes ${code('sud')} of ${both}?`],
    ] as const) assert.equal(await ask(text, held, [], known), asked, text);
});

// @lesson -- red with a value that a sign begins or ends passed by, since it is no phrase (heldTags.ts, byHeldTags): `#644` is asked in clear while its rows
// hold a tag of it; red with a sign past a blank taken into the tag, or a writing cut where a sign ties it to another word.
test('@lesson a writing between signs takes the tag that the stores hold of its words, the signs beside it as written, else of the whole with its signs, up to a blank and where they tie it to no other word', async () => {
    const [bare, signed, cut] = [codeId('644'), codeId('#644', 'username'), codeId('644/', 'username')];
    assert.equal(new Set([bare, signed, cut, codeId('644', 'username')]).size, 4, 'four readings, four identities');
    for (const [text, bareAsked, signedAsked] of [
        ['#644', `#${code('644')}`, code('#644', 'username')], ['Is #644 open?', `Is #${code('644')} open?`, `Is ${code('#644', 'username')} open?`],
        ['Bay # 644 is out', `Bay # ${code('644')} is out`, 'Bay # 644 is out'], ['Is «644», the bay, open?', `Is «${code('644')}», the bay, open?`, 'Is «644», the bay, open?'],
        ['Bay #644/2 is out', `Bay #${code('644')}/2 is out`, 'Bay #644/2 is out'],
    ] as const) assert.deepEqual([await ask(text, stores([], [bare])), await ask(text, stores([], [signed]))], [bareAsked, signedAsked], text);
    assert.deepEqual([await ask('Bay 644/ is out', stores([], [cut])), await ask('Bay 644/2 is out', stores([], [cut]))], [`Bay ${code('644/', 'username')} is out`, 'Bay 644/2 is out']);
    assert.deepEqual([await ask('Bay #644 is out', stores([], [signed])), await ask('Bay 2#644 is out', stores([], [signed]))], [`Bay ${code('#644', 'username')} is out`, 'Bay 2#644 is out']);
});

// @lesson -- red with a part of a reading replaced (heldTags.ts, placeOf): what the reading hid beside the writing would stand in clear.
test('@lesson a reading goes whole with the writing under it, or the writing stays: never a part of what a reading hides in clear', async () => {
    const reads: ReadBeside[] = [{ surface: 'Rose Quay Holding', as: 'person' }];
    assert.equal(await ask('Is Rose Quay Holding open?', stores([], [codeId('Rose Quay')]), reads), `Is ${name('Rose Quay Holding')} open?`);
    assert.equal(await ask('Is Rose Quay Holding open?', stores([], [codeId('Rose Quay Holding')]), [{ surface: 'Rose Quay', as: 'person' }]), `Is ${code('Rose Quay Holding')} open?`, 'one that ends within the writing goes with it');
    // A reading with a sign of its own, the writing's words within it: the sign goes too.
    assert.equal(await ask('Is "Rose Quay" open?', stores([], [codeId('Rose Quay')]), [{ surface: '"Rose Quay"', as: 'person' }]), `Is ${code('Rose Quay')} open?`);
});

// @lesson -- red with what a cut summary leaves untold taken for shown nowhere (heldTags.ts, storesOf): a word that the pages show would be asked under a tag;
// red with nothing read past the bound: beside a hundred pages every question is asked as if the stores held nothing.
test('@lesson a cut summary says that a phrase stands nowhere where all its one-word entries are there and a word of it is not; the rest it leaves untold, and by ids at their bound nothing is read', async () => {
    const cut = (words: 1 | 3, ...texts: string[]) => { const { entries } = stores(texts, []); return { entries: new Set([...entries, ...Array.from({ length: VOCABULARY_MOST_ENTRIES - entries.size }, (_, i) => `${words}${String(i).padStart(20, '0')}`)]), keys: new Set<string>(), ids: new Set([codeId('Rose Quay'), codeId('rose')]) }; };
    const says = (vocabulary: QuestionVocabulary, phrase: string) => storesOf(TEST_KEYS, vocabulary, undefined).shows(phrase);
    for (const [vocabulary, rose, both, apart] of [[cut(3), 'nowhere', 'nowhere', 'nowhere'], [cut(1), 'untold', 'untold', 'untold'], [cut(3, 'rose', 'quay'), 'shown', 'untold', 'nowhere'], [stores(['rose', 'quay'], []), 'shown', 'nowhere', 'nowhere']] as const) {
        assert.deepEqual([says(vocabulary, 'rose'), says(vocabulary, 'rose quay'), says(vocabulary, 'rose dock')], [rose, both, apart]);
    }
    for (const [vocabulary, asked] of [[cut(3), code('Rose Quay')], [cut(1), 'Rose Quay'], [cut(3, 'rose', 'quay'), 'Rose Quay'], [cut(3, 'quay'), code('Rose Quay')]] as const) assert.equal(await ask('Is Rose Quay open?', vocabulary), `Is ${asked} open?`);
    const ids = [codeId('Rose Quay'), ...Array.from({ length: VOCABULARY_MOST_IDS - 2 }, (_, i) => i.toString(16).padStart(16, '0'))];
    assert.equal(await ask('Is Rose Quay open?', stores([], ids)), `Is ${code('Rose Quay')} open?`, 'one below the bound');
    assert.equal(await ask('Is Rose Quay open?', stores([], [...ids, 'f'.repeat(16)])), 'Is Rose Quay open?');
    // Of a word past a phrase's units no entry tells, shown or not.
    const [longest, past] = [PHRASE_MOST_UNITS, PHRASE_MOST_UNITS + 1].map((units) => 'Q'.repeat(units)) as [string, string];
    assert.deepEqual([await ask(`Is ${longest} open?`, stores([], [codeId(longest)])), await ask(`Is ${past} open?`, stores([], [codeId(past)]))], [`Is ${code(longest)} open?`, `Is ${past} open?`]);
});

// @lesson -- red with an identity's two writings in one text both under its tag (heldTags.ts, byHeldTags): a turn read in clear gives the first for the
// second; red with a span that the question drops and the turn's write tags left under the writing: two tags one over the other.
test('@lesson a turn read in clear comes back as it was written, each writing under the tag that its question asks: one whose identity the text writes another way too stays as it was read', async () => {
    const vocabulary = stores(['the Rose is out'], [codeId('ZHF-52'), codeId('Quay Nine'), codeId('Rose Nine')]);
    for (const [text, asked, reads] of [
        ['Is zhf-52 by Quay Nine?', `Is ${code('ZHF-52')} by ${code('Quay Nine')}?`, []],
        ['Is zhf-52 the ZHF 52 of Quay Nine?', `Is zhf-52 the ZHF 52 of ${code('Quay Nine')}?`, []],
        ['Quay Nine, quay nine and Quay Nine.', 'Quay Nine, quay nine and Quay Nine.', []],
        ['Quay Nine and Quay Nine.', `${code('Quay Nine')} and ${code('Quay Nine')}.`, []],
        // Rose, which the stores show, is dropped by the question and tagged by the write.
        ['Is Rose Nine open?', `Is ${code('Rose Nine')} open?`, [{ surface: 'Rose', as: 'person' }]],
    ] as const) {
        const { masked, read, identities } = await turn(text, vocabulary, reads);
        assert.deepEqual([masked, read, await ask(text, vocabulary, reads)], [asked, text, asked], text);
        assert.deepEqual([...identities].sort(), [...new Set(parseTags(masked).flatMap((tag) => (tag.kind === 'tier12' ? [tag.id] : [])))].sort(), 'its identities are its tags\'');
    }
});

// @lesson -- red with the key of a name whose place a held tag took left out (question.ts, questionOfPlan): the class that the name reaches, which may be the
// one asked, is no longer searched; red with it sent as a tag's that the question does not hold.
test('@lesson a name whose place a held tag took sends its key beside that tag', async () => {
    const own = deps([{ surface: 'Rose Quay', as: 'person' }], [], { registryGeneration: 3 });
    const { masked, anchors, nameKeys } = await maskQuestion('Is Rose Quay open?', own, { vocabulary: stores([], [codeId('Rose Quay')]) }, signal());
    assert.deepEqual([masked, anchors], [`Is ${code('Rose Quay')} open?`, [code('Rose Quay')]]);
    const alone = await maskQuestion('Is Rose Quay open?', own, { vocabulary: stores([], []) }, signal());
    assert.deepEqual(nameKeys, alone.nameKeys.map(({ key }) => ({ id: codeId('Rose Quay'), key })));
    assert.equal(nameKeys.length, 1);
});

// @lesson -- red with as many tags taken as a text holds (heldTags.ts, byHeldTags): a question of the length that a client may send, refused for its identities
// where it was answered; red with a text's work growing as the square of its length, or past its budget.
test('@lesson a question takes no more tags than its anchors\' bound, in work linear in its length, and none once its budget ends', async () => {
    const words = Array.from({ length: MAX_ENTITY_ANCHORS + 88 }, (_, i) => `qx${i.toString(36)}z`);
    const all = stores([], words.map((word) => codeId(word)));
    const { anchors, masked } = await maskQuestion(words.join(' '), deps(), { vocabulary: all }, signal());
    assert.deepEqual([anchors.length, masked.split(' ').filter((word) => !word.startsWith('[')).length], [MAX_ENTITY_ANCHORS, 88]);
    const textOf = (length: number) => { let text = ''; for (let i = 0; text.length < length; i++) text += `qx${(i % 1_500).toString(36)}z-${i} `; return text.slice(0, length); };
    const plans = new Map(await Promise.all([5_000, 20_000].map(async (length) => [length, await planMask(textOf(length), deps(), signal())] as const)));
    await assertLinearAwaited('a question by the tags held', (plan: MaskPlan) => byHeldTags(plan, plan.planned, deps(), all, signal()), (length) => plans.get(length)!, 20_000, 2_000);
    const ended = new AbortController(), long = plans.get(20_000)!;
    setImmediate(() => ended.abort(new Error('over')));
    await assert.rejects(byHeldTags(long, long.planned, deps(), all, ended.signal), /over/u);
});
