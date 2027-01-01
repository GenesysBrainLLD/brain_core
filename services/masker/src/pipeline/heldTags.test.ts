// A question by the tags that the stores hold (heldTags.ts), through the question's masking and a turn's plan (question.ts): which writings take a
// tag the stores hold, and which stay as the question reads them; what the summary's bounds leave untold; and that a turn, written as its question
// reads it, comes back as it was written. Every name, code and place here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeMasked, parseTags, VOCABULARY_KEY_ENTRY, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_NAMES_FIRST } from '../../../../packages/gbtag/src/index.ts';
import { MAX_ENTITY_ANCHORS } from '../../../../packages/masker-wire/src/index.ts';
import { type Reading, TAG_TYPE } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { beside, modelBeside, type ReadBeside } from '../ner/testing/readBeside.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { entryOf, heldNamesOf, keyFieldEntry, keyTagEntry, maskedTextEntries, PHRASE_MOST_UNITS, type QuestionVocabulary } from '../tags/vocabulary.ts';
import { assertLinearAwaited } from '../testing/cost.ts';
import { byHeldTags, storesOf } from './heldTags.ts';
import { type MaskDeps, type MaskPlan, planMask, planWhole, writeOfPlan } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { askedPlan, maskFieldValue, maskQuestion } from './question.ts';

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
    const places = ['Quay Nine', 'Gate Of Rose', 'North Gate Of Rose'], known: Known = places.map((place) => [nameId(place, 'LOCATION'), 'LOCATION']);
    const held = [codeId('ZHF-52'), codeId('sud'), ...known.map(([id]) => id)];
    const [quay, gate] = [name('Quay Nine', 'LOCATION'), name('Gate Of Rose', 'LOCATION')], as = (surface: string): ReadBeside[] => [{ surface, as: 'driving_licence' }, { surface, as: 'username' }];
    for (const [text, tag] of [['zhf-52', code('ZHF-52')], ['Quay Nine', quay], ['gate of rose', gate]] as const) {
        for (const reads of [[], as(text)]) assert.equal(await ask(`Where is ${text}?`, stores(['Lift 7 is out'], held), reads, known), `Where is ${tag}?`, `${text}, ${reads.length} read`);
        assert.equal(await ask(`Where is ${text}?`, stores([`Lift ${text} is out`], held), [], known), `Where is ${text}?`, `${text}, shown`);
    }
    assert.equal(await ask('Where is North Gate Of Rose?', stores([], held), [], known), `Where is North ${gate}?`, 'of four words, the three they hold');
    assert.equal(await ask('Where is Quay Ten?', stores([], held), [{ surface: 'Quay Ten', as: 'person' }], known), `Where is ${name('Quay Ten')}?`, 'none held');
    assert.equal(await ask('Go sud, to sudden doors.', stores(['Go to'], held)), `Go ${code('sud')}, to sudden doors.`, 'whole words alone');
    assert.equal(await ask('Is Quay Nine at zhf-52?', stores([], held), [], known), `Is ${quay} at ${code('ZHF-52')}?`, 'each writing its own, the longest first');
});

// @lesson -- red with a question's own words taken for what a tag hides (heldTags.ts, heldAt, holdsAWordMore): of `how many in 2026` the year, and the
// word before it, would go under a code or a phone that the stores hold, and the question ask something else.
test('@lesson words that no reading covers stay the question\'s own where they are a number alone, or a value\'s that a space parts, and a word that a tag\'s identity leaves out stays beside it; under a reading each goes with it', async () => {
    const held = stores([], [codeId('644'), codeId('IN-2026'), identify(TEST_KEYS, 'PHONE', modelValueCanonical('phone', '2026')).id, codeId('Quay Nine')]);
    for (const text of ['Bay 644 is out', 'How many in 2026?', 'How many IN 2026?', 'Is Quay Nine open?']) assert.equal(await ask(text, held), text);
    assert.equal(await ask('Was IN-2026 open?', held), `Was ${code('IN-2026')} open?`, 'the control');
    for (const [text, surface, asked] of [['Bay 644 is out', '644', `Bay ${code('644')} is out`], ['Was IN 2026 open?', 'IN 2026', `Was ${code('IN-2026')} open?`], ['Is Quay Nine open?', 'Quay Nine', `Is ${code('Quay Nine')} open?`]] as const) {
        assert.equal(await ask(text, held, [{ surface, as: 'username' }]), asked);
    }
    const known: Known = [[nameId('Odalys Quenfeld'), 'PERSON']], who = name('Odalys Quenfeld');
    assert.equal(nameId('Dr Odalys Quenfeld'), known[0]![0], 'the control: one identity, with a title and without');
    for (const [text, asked] of [['Dr Odalys Quenfeld', `Dr ${who}`], ['Did Dr Odalys Quenfeld pay?', `Did Dr ${who} pay?`], ['Did Odalys Quenfeld\'s son pay?', `Did ${who}'s son pay?`]] as const) assert.equal(await ask(text, stores([], [known[0]![0]]), [], known), asked);
});

// @lesson -- red with a record's key that is a number with a sign asked in clear (heldTags.ts, heldAt): `#78938` meets none of the rows that hide it; red with
// one that no key's entry says taken so, or a number that its tag's identity is of without the sign, or that the sign makes a sum or a percentage of, or a
// symbol a quantity, or that the question itself reads as a sum or a day: of `the last 40 orders`, the count would become an order's number.
test('@lesson a number takes the tag of a record\'s key where the tag hides the sign written with it too, no sum\'s, no percentage\'s and no symbol; alone, or read as a sum or a day, it stays the question\'s own', async () => {
    const as = 'username', written = ['#78938', '78938/', '\u211640', '40', '#40', '40%', '-40', '+40', '~40', '40\u00b0', '1987', '10:30', '521.88', '344/55', '-40/', '/40%'];
    const field = { type: 'order', field: 'order_no' }, key = (value: string, reading: Reading = as) => keyTagEntry(TEST_KEYS, field, { type: 'IDENTIFIER', id: codeId(value, reading) }, value, true);
    const held = (entries: readonly string[], ids: Iterable<string> = written.map((value) => codeId(value, as))): QuestionVocabulary => ({ entries: new Set(), keys: new Set(entries), ids: new Set(ids) });
    const all = held(written.map((value) => key(value)));
    for (const value of ['#78938', '78938/', '\u211640', '#40']) {
        for (const [before, after] of [['Can you check ', ' for me?'], ['', ''], ['Wo steht ', '?'], ['See (', '), please']] as const) {
            const asked = await turn(`${before}${value}${after}`, all);
            assert.deepEqual([asked.masked.includes(code(value, as)), asked.masked.includes(value), asked.read], [true, false, `${before}${value}${after}`], `${before}${value}${after}`);
        }
        assert.equal(await ask(`Is ${value} late?`, held([])), `Is ${value} late?`, `${value}, whose tag no key holds`);
        const beside = keyFieldEntry(TEST_KEYS, field, { type: 'IDENTIFIER', id: codeId(value, as) }, ['', ' bis']);
        assert.equal(await ask(`Is ${value} late?`, held([beside])), `Is ${code(value, as)} late?`, `${value}, which a key holds beside a word`);
    }
    for (const value of ['#78938', '78938/', '#40']) assert.equal(await ask(`Is ${value} late?`, held([key(value, 'driving_licence')], [codeId(value)])), `Is ${value} late?`, `${value}, under a tag of its number, written with a sign or without`);
    for (const own of ['the last 40 orders', 'born in 1987', 'at 10:30', 'is it 521.88 long?', 'is 344/55 open?', '40% of it', 'by -40 points', 'by +40 points', 'some ~40 people', 'at 40\u00b0', '40', 'gone -40/', 'gone /40%']) {
        assert.equal(await ask(own, all), own);
        const [value] = /[-+~]?\d[\d:./]*[%\u00b0]?/u.exec(own)!;
        for (const reading of ['amount', 'dob'] as const) {
            const tags = parseTags(await ask(own, all, [{ surface: value.replace(/[%\u00b0]$/u, ''), as: reading }]));
            assert.deepEqual(tags.map((tag) => (tag.kind === 'tier3' ? tag.type : tag.kind)), [TAG_TYPE[reading]], `${own}, read as ${reading}`);
        }
    }
    const share = held([key('50 %')], [codeId('50 %', as)]);
    assert.match(await ask('with 50 % of it', share, [{ surface: '50 %', as: 'amount' }]), /with \[AMOUNT_[0-9a-f]{16}_1\] of it/u, 'a percentage whose sign a space parts, read whole');
    assert.equal(await ask('Is #40 late?', all, [{ surface: '#40', as: 'amount' }]), `Is ${code('#40', as)} late?`, 'a sign that no sum has, whatever the question reads');
    assert.equal(await ask('Is 40 late?', all, [{ surface: '40', as: 'driving_licence' }]), `Is ${code('40', as)} late?`, 'and a number that it reads as somebody\'s');
    // The words that a tag's identity leaves out, with a sign before the number or two of them.
    const phone = identify(TEST_KEYS, 'PHONE', modelValueCanonical('phone', '~40')).id;
    for (const surface of ['Did ~40', 'So did ~40']) assert.equal(modelValueCanonical('phone', surface), modelValueCanonical('phone', '~40'), 'the control: one identity');
    for (const surface of ['Did ~40', 'So did ~40']) assert.doesNotMatch(await ask(`${surface} come?`, held([], [phone]), [{ surface, as: 'driving_licence' }]), new RegExp(phone, 'u'), surface);
});

// @lesson -- red with a reading that is no guess of the model's taken away (heldTags.ts, byHeldTags): what the masking hides by a rule, by a name it
// linked, by a link's address, or by a tag that the stores hold too, would turn into another thing's; red with a value too long for a tag given one,
// which a turn's write could not seal.
test('@lesson a rule\'s reading, a name linked in its text, what a link holds, a value too long for a tag and a reading whose own tag the stores hold each stay', async () => {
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
    const who: Known = [[nameId('Quenfeld'), 'PERSON']], signed = (signs: number) => `Quenfeld${'!'.repeat(signs)}`, reads = (surface: string): ReadBeside[] => [{ surface, as: 'username' }];
    for (const [signs, asked] of [[4, name('Quenfeld')], [1_100, '[REDACTED]']] as const) assert.equal(await ask(`Is ${signed(signs)} in?`, stores([], [who[0]![0]]), reads(signed(signs)), who), `Is ${asked} in?`);
    // Its own tag held, whichever of the two more texts show.
    for (const ids of [[nameId('Quay Nine'), codeId('Quay Nine')], [codeId('Quay Nine'), nameId('Quay Nine')]]) {
        assert.equal(await ask('Where is Quay Nine?', stores([], ids), [{ surface: 'Quay Nine', as: 'person' }], [[nameId('Quay Nine'), 'LOCATION']]), `Where is ${name('Quay Nine', 'LOCATION')}?`);
    }
});

// @lesson -- red with a name's tag taken under a type of the question's own (heldTags.ts, storesOf): the rows write it under the registry's, and a name
// whose type the core did not hand would be asked under a guess; red with a name that is not among those handed with their words, whose type stands beside its
// id alone (tags/vocabulary.ts, `names`), asked by its words, which no row shows, or with that type taken where another came with its words; red with whichever of two held tags comes first taken for the writing's.
test('@lesson a name takes the type that the registry saved, handed with its words or beside its id, in a question, a turn and a filter, and no tag where neither was; of two tags held, the one that most texts show', async () => {
    const id = nameId('Rose Quay'), named = (types: ReadonlyArray<readonly [string, NameType]>): QuestionVocabulary => ({ ...stores([], [id]), names: heldNamesOf(new Map(types)) });
    for (const type of ['PERSON', 'LOCATION', 'ORGANIZATION'] as const) {
        assert.equal(await ask('Is Rose Quay open?', stores([], [id]), [], [[id, type]]), `Is [${type}_${id}] open?`);
        const told = named([[id, type]]), field = { type: 'berth', field: 'name' };
        assert.deepEqual([await ask('Is Rose Quay open?', told), (await turn('Is Rose Quay open?', told)).masked, (await maskFieldValue(field, 'Rose Quay', deps(), told, signal())).masked],
            [`Is [${type}_${id}] open?`, `Is [${type}_${id}] open?`, `[${type}_${id}]`], `${type}, beside its id`);
    }
    assert.equal(await ask('Is Rose Quay open?', named([[id, 'LOCATION']]), [], [[id, 'PERSON']]), `Is [PERSON_${id}] open?`, 'the one handed with its words first, which every other reading of the question takes');
    for (const untold of [stores([], [id]), named([]), named([[nameId('Quay Ten'), 'LOCATION']])]) assert.equal(await ask('Is Rose Quay open?', untold), 'Is Rose Quay open?');
    for (const ids of [[codeId('Q7'), codeId('Q7', 'username')], [codeId('Q7', 'username'), codeId('Q7')]]) assert.equal(await ask('Is Q7 open?', stores([], ids)), `Is [IDENTIFIER_${ids[0]}] open?`);
    assert.equal(await ask('Is Rose Quay open?', stores([], [codeId('Rose Quay'), id]), [], [[id, 'LOCATION']]), `Is [LOCATION_${id}] open?`, 'of those that its words may take, as above');
});

// @lesson -- red with the names that a summary shows most gathered again by each text that asks one (heldTags.ts, storesOf): two thousand of them gone over for every filter of a call.
test('@lesson a question, a turn and a filter look a name up among the summary\'s, rare or not, and go over none of them', async () => {
    const [bay, quay] = [nameId('Quill Bay', 'LOCATION'), nameId('Rose Quay', 'LOCATION')], types = new Map<string, NameType>([[bay, 'LOCATION'], [quay, 'LOCATION']]);
    const names = { types, first: new Set([bay]) }, view: QuestionVocabulary = { ...stores(['Is it open?'], [bay, quay]), names };
    const over = () => assert.fail('the names gone over');
    for (const list of [types, names.first]) for (const walk of ['keys', 'values', 'entries', 'forEach', Symbol.iterator]) Object.defineProperty(list, walk, { value: over });
    for (const [name, id] of [['Quill Bay', bay], ['Rose Quay', quay]] as const) {
        const tag = `[LOCATION_${id}]`;
        assert.deepEqual([await ask(`Is ${name} open?`, view), (await turn(`Is ${name} open?`, view)).masked, (await maskFieldValue({ type: 'berth', field: 'name' }, name, deps(), view, signal())).masked],
            [`Is ${tag} open?`, `Is ${tag} open?`, tag], name);
    }
});

/** A deterministic source of numbers (mulberry32), so that a failing question is the same at every run. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A view of more names than are handed with their words: `VOCABULARY_NAMES_FIRST` that no text here writes, then `ids`, each of `rare` with its type beside it alone. */
const FILLERS: Known = Array.from({ length: VOCABULARY_NAMES_FIRST }, (_, i) => [(i + 1).toString(16).padStart(16, '0'), 'PERSON']);
const past = (texts: readonly string[], ids: readonly string[], rare: Known): QuestionVocabulary => ({ ...stores(texts, [...FILLERS.map(([id]) => id), ...ids, ...rare.map(([id]) => id)]), names: heldNamesOf(new Map([...FILLERS, ...rare])) });

// @lesson -- red with the names whose type stands beside their id alone read among the others (heldTags.ts, byHeldTags, `taking`; storesOf, `holds`): one of them that begins a word before a name
// that is asked takes its place, one written two ways takes its tag away with it, its letters in clear, and one held of a code's writing is asked in the place of the code.
test('@lesson a rare name takes its tag of the words that the others leave, and never the place of a tag asked without it, nor words that such a tag was kept from', async () => {
    const quay = nameId('Quay Nine', 'LOCATION'), person = nameId('Rossini'), known: Known = [[quay, 'LOCATION'], [person, 'PERSON']], ids = [quay, person, codeId('ZHF-52')];
    const rare: Known = [[nameId('Rose Quay', 'LOCATION'), 'LOCATION'], [nameId('ZHF-52', 'ORGANIZATION'), 'ORGANIZATION'], [nameId('Rossini Lamps', 'ORGANIZATION'), 'ORGANIZATION'], [nameId('Varnholt', 'ORGANIZATION'), 'ORGANIZATION']];
    const shown = ['Did it buy and pay, is it open?'], [others, all] = [past(shown, [...ids, ...rare.map(([id]) => id)], []), past(shown, ids, rare)], filter = async (text: string) => (await maskFieldValue({ type: 'berth', field: 'name' }, text, deps([], known), all, signal())).masked;
    for (const [text, asked] of [['Is Rose Quay Nine open?', `Is Rose [LOCATION_${quay}] open?`], ['Is ZHF-52 open?', `Is ${code('ZHF-52')} open?`], ['Did Rossini pay?', `Did [PERSON_${person}] pay?`]] as const) {
        assert.deepEqual([await ask(text, others, [], known), await ask(text, all, [], known), (await turn(text, all, [], known)).masked], [asked, asked, asked], text);
    }
    assert.deepEqual([await filter('Rose Quay Nine'), await filter('ZHF-52')], [`Rose [LOCATION_${quay}]`, code('ZHF-52')]);
    // In a filter too where more texts show the rare name than the code.
    const shownMore = { ...all, ids: new Set([...FILLERS, ...rare].map(([id]) => id).concat(ids)) };
    assert.equal((await maskFieldValue({ type: 'berth', field: 'name' }, 'ZHF-52', deps([], known), shownMore, signal())).masked, code('ZHF-52'));
    // A code written two ways stays as it was, and its words go to no rare name; one of the summary's first names is read among the others, whoever handed it.
    for (const view of [others, all]) for (const text of ['Is it ZHF-52 or ZHF 52?', 'Is it ZHF-52 or ZHF-\u0665\u0662?']) assert.equal(await ask(text, view, [], known), text);
    const ofFirst: QuestionVocabulary = { ...stores(shown, [...ids, rare[0]![0]]), names: heldNamesOf(new Map([rare[0]!])) };
    assert.equal(await ask('Is Rose Quay Nine open?', ofFirst, [], known), `Is [LOCATION_${rare[0]![0]}] Nine open?`);
    // Of what they leave: a rare name takes its tag, and the two stand side by side.
    assert.equal(await ask('Did Varnholt buy Quay Nine, and Rossini Lamps?', all, [], known), `Did [ORGANIZATION_${rare[3]![0]}] buy [LOCATION_${quay}], and [PERSON_${person}] Lamps?`);
    // Drawn: whatever a question writes, every held tag asked where no letter tells the rare names is asked still, and no letter more stands in clear.
    const next = seeded(499), pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!, parts = ['Rose', 'Quay', 'Nine', 'Rossini', 'Lamps', 'Varnholt', 'Bell'];
    const names = Array.from({ length: 60 }, () => Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(parts)).join(pick([' ', ' ', '-']))), written = (one: string) => pick([one, one.toLowerCase(), `${one}'s`, `Dr ${one}`, `${one.replace(' ', '')}`, `${one},`]);
    const held: Known = [...new Map(names.map((one) => [nameId(one, 'ORGANIZATION'), 'ORGANIZATION'] as const))], [first, last] = [held.slice(0, held.length >> 1), held.slice(held.length >> 1)];
    const ofBoth = [first, last].map((list) => list.map(([id]) => id)), [without, plus] = [past(['the buyer of'], ofBoth.flat(), []), past(['the buyer of'], ofBoth[0]!, last)];
    let more = 0;
    for (let n = 0; n < 400; n++) {
        const text = Array.from({ length: 2 + Math.floor(next() * 5) }, () => (next() < 0.6 ? written(pick(names)) : pick(['the', 'buyer', 'of', 'paid']))).join(' ');
        const reads: ReadBeside[] = next() < 0.5 ? [] : [{ surface: pick(text.split(' ')), as: pick(['person', 'organization', 'username']) }];
        const [one, two] = [await ask(text, without, reads, first), await ask(text, plus, reads, first)];
        const tokens = (asked: string) => asked.match(/\[[A-Z]+_[0-9a-f]{16}\]|[\p{L}\p{N}]+/gu) ?? [];
        const own = new Set([...first, ...last].map(([id]) => id)), stands = (token: string) => !token.startsWith('[') || own.has(token.slice(-17, -1));
        // What is left in clear is found, in order, in the question asked with no letter for the rare names; and each held tag of that one, in this.
        let at = 0; const [asked, clear] = [tokens(one).filter((token) => token.startsWith('[') && stands(token)), tokens(two).filter((token) => !token.startsWith('['))];
        for (const token of clear) { at = (tokens(one) as readonly string[]).indexOf(token, at) + 1; assert.ok(at > 0, `${text}: ${one}, ${two}`); }
        for (const [i, token] of asked.entries()) assert.ok((tokens(two) as readonly string[]).filter((other) => other === token).length >= asked.slice(0, i + 1).filter((other) => other === token).length, `${text}: ${one}, ${two}`);
        more += +(one !== two);
    }
    assert.ok(more > 60, `the control: ${more} questions that a rare name changes`);
});

// @lesson -- red with a word of letters taken wherever the stores show it nowhere (heldTags.ts, amongShown): in a project whose texts are all in one
// language, `is` and `to` of a question in another would be asked as the provinces of its addresses, IS and TO.
test('@lesson a word of letters is taken beside a word that the stores show, or alone; among words they never show, which may be another language\'s, it stays; a code with a digit and a name of two words take their tags there too', async () => {
    const known: Known = [[nameId('TO', 'LOCATION'), 'LOCATION'], [nameId('Rose Quay', 'LOCATION'), 'LOCATION']];
    const held = stores(['La fattura di marzo resta da pagare'], [...known.map(([id]) => id), codeId('sud'), codeId('Q7')]);
    const [to, both] = [name('TO', 'LOCATION'), name('Rose Quay', 'LOCATION')];
    for (const [text, asked] of [
        ['What is the total to pay?', 'What is the total to pay?'], ['La fattura TO?', `La fattura ${to}?`], ['TO', to], ['What goes sud of Rose Quay?', `What goes sud of ${both}?`], ['Resta sud?', `Resta ${code('sud')}?`], ['What is Q7?', `What is ${code('Q7')}?`],
    ] as const) assert.equal(await ask(text, held, [], known), asked, text);
});

// @lesson -- red with a value that a sign begins or ends passed by, since it is no phrase (heldTags.ts, byHeldTags): `#b644` is asked in clear while its rows
// hold a tag of it; red with a sign past a blank taken into the tag, or a writing cut where a sign ties it to another word.
test('@lesson a writing between signs takes the tag that the stores hold of its words, the signs beside it as written, else of the whole with its signs, up to a blank and where they tie it to no other word', async () => {
    const [bare, signed, cut] = [codeId('b644'), codeId('#b644', 'username'), codeId('b644/', 'username')];
    assert.equal(new Set([bare, signed, cut, codeId('b644', 'username')]).size, 4, 'four readings, four identities');
    for (const [text, bareAsked, signedAsked] of [
        ['#b644', `#${code('b644')}`, code('#b644', 'username')], ['Is #b644 open?', `Is #${code('b644')} open?`, `Is ${code('#b644', 'username')} open?`],
        ['Bay # b644 is out', `Bay # ${code('b644')} is out`, 'Bay # b644 is out'], ['Is «b644», the bay, open?', `Is «${code('b644')}», the bay, open?`, 'Is «b644», the bay, open?'],
        ['Bay #b644/2 is out', `Bay #${code('b644')}/2 is out`, 'Bay #b644/2 is out'],
    ] as const) assert.deepEqual([await ask(text, stores([], [bare])), await ask(text, stores([], [signed]))], [bareAsked, signedAsked], text);
    assert.deepEqual([await ask('Bay b644/ is out', stores([], [cut])), await ask('Bay b644/2 is out', stores([], [cut]))], [`Bay ${code('b644/', 'username')} is out`, 'Bay b644/2 is out']);
    assert.deepEqual([await ask('Bay #b644 is out', stores([], [signed])), await ask('Bay 2#b644 is out', stores([], [signed]))], [`Bay ${code('#b644', 'username')} is out`, 'Bay 2#b644 is out']);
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
    const known: Known = [[nameId('Rose Quay', 'LOCATION'), 'LOCATION']], [[both]] = known as [[string, NameType]], tag = name('Rose Quay', 'LOCATION');
    const cut = (words: 1 | 3, ...texts: string[]) => { const { entries } = stores(texts, []); return { entries: new Set([...entries, ...Array.from({ length: VOCABULARY_MOST_ENTRIES - entries.size }, (_, i) => `${words}${String(i).padStart(20, '0')}`)]), keys: new Set<string>(), ids: new Set([both]) }; };
    const says = (vocabulary: QuestionVocabulary, phrase: string) => storesOf({ keys: TEST_KEYS }, vocabulary).shows(phrase);
    for (const [vocabulary, rose, both, apart] of [[cut(3), 'nowhere', 'nowhere', 'nowhere'], [cut(1), 'untold', 'untold', 'untold'], [cut(3, 'rose', 'quay'), 'shown', 'untold', 'nowhere'], [stores(['rose', 'quay'], []), 'shown', 'nowhere', 'nowhere']] as const) {
        assert.deepEqual([says(vocabulary, 'rose'), says(vocabulary, 'rose quay'), says(vocabulary, 'rose dock')], [rose, both, apart]);
    }
    // Of two words whose entry begins as a key's does, one phrase in 2^24, the keys' list tells.
    const among = 'quay tunufoticaba', entry = entryOf(TEST_KEYS, among);
    assert.match(entry, new RegExp(VOCABULARY_KEY_ENTRY));
    assert.deepEqual([[entry], []].map((keys) => says({ entries: new Set([entryOf(TEST_KEYS, 'quay')]), keys: new Set(keys), ids: new Set() }, among)), ['shown', 'nowhere']);
    for (const [vocabulary, asked] of [[cut(3), tag], [cut(1), 'Rose Quay'], [cut(3, 'rose', 'quay'), 'Rose Quay'], [cut(3, 'quay'), tag]] as const) assert.equal(await ask('Is Rose Quay open?', vocabulary, [], known), `Is ${asked} open?`);
    const ids = [both, ...Array.from({ length: VOCABULARY_MOST_IDS - 2 }, (_, i) => i.toString(16).padStart(16, '0'))];
    assert.equal(await ask('Is Rose Quay open?', stores([], ids), [], known), `Is ${tag} open?`, 'one below the bound');
    assert.equal(await ask('Is Rose Quay open?', stores([], [...ids, 'f'.repeat(16)]), [], known), 'Is Rose Quay open?');
    // Of a word past a phrase's units no entry tells, shown or not.
    const [longest, past] = [PHRASE_MOST_UNITS, PHRASE_MOST_UNITS + 1].map((units) => '7'.padStart(units, 'Q')) as [string, string];
    assert.deepEqual([await ask(`Is ${longest} open?`, stores([], [codeId(longest)])), await ask(`Is ${past} open?`, stores([], [codeId(past)]))], [`Is ${code(longest)} open?`, `Is ${past} open?`]);
});

// @lesson -- red with an identity's two writings in one text both under its tag (heldTags.ts, byHeldTags): a turn read in clear gives the first for the
// second; red with one of them under it and the other in clear, which tells whose word the tag hides; red with a span that the question drops and the
// turn's write tags left under the writing: two tags one over the other.
test('@lesson a turn read in clear comes back as it was written, each writing under the tag that its question asks: one whose identity the text writes another way too, shown by the stores or not, stays as it was read at each of its places', async () => {
    const known: Known = ['Quay Nine', 'José Quenfeld'].map((of) => [nameId(of), 'PERSON']), [quay, zhf] = [name('Quay Nine'), code('ZHF-52')];
    const vocabulary = stores(['the Rose resta out', 'Jose Quenfeld and lift-9'], [...['Hz-449', 'Bay-7x'].map((of) => codeId(of, 'username')), ...['ZHF-52', 'Rose Nine', 'LIFT9', 'HZ449', 'sud'].map((of) => codeId(of)), ...known.map(([id]) => id)]);
    for (const [text, asked, reads] of [
        ['Is zhf-52 by Quay Nine?', `Is ${zhf} by ${quay}?`, []],
        ['Is zhf-52 the ZHF-52 of Quay Nine?', `Is zhf-52 the ZHF-52 of ${quay}?`, []],
        ['Is zhf-52 the ZHF 52 of Quay Nine?', `Is zhf-52 the ZHF 52 of ${quay}?`, []],
        ['Quay Nine, quay nine and Quay Nine.', 'Quay Nine, quay nine and Quay Nine.', []],
        ['Quay Nine and Quay Nine.', `${quay} and ${quay}.`, []],
        // The other writing by the same letters, one that the stores show, or by what keys a name.
        ['Is Bay-7x open?', `Is ${code('Bay-7x', 'username')} open?`, []], ['Is Bay-7x the bay.7x?', 'Is Bay-7x the bay.7x?', []],
        ['Is lift 9 out?', 'Is lift 9 out?', []], ['Is lift.9 out?', `Is ${code('LIFT9')} out?`, []], ['Is lift.9 the lift-9?', 'Is lift.9 the lift-9?', []],
        ['Is José Quenfeld in?', `Is ${name('José Quenfeld')} in?`, []], ['Is José Quenfeld the Jose Quenfeld of Quay Nine?', `Is José Quenfeld the Jose Quenfeld of ${quay}?`, []],
        // Two tags of the same letters: where one stays as it was, in two writings, so does the other.
        ['Is Hz-449 by HZ449?', `Is ${code('Hz-449', 'username')} by ${code('HZ449')}?`, []], ['Is Hz-449 by HZ449 or HZ/449?', 'Is Hz-449 by HZ449 or HZ/449?', []],
        // A place whose words may be the question's own takes the tag that they take elsewhere.
        ['What is sud here?', 'What is sud here?', []], ['Resta sud? What is sud here?', `Resta ${code('sud')}? What is ${code('sud')} here?`, []],
        // Rose, which the stores show, is dropped by the question and tagged by the write.
        ['Is Rose Nine open?', `Is ${code('Rose Nine')} open?`, [{ surface: 'Rose', as: 'person' }, { surface: 'Rose Nine', as: 'username' }]],
    ] as const) {
        const { masked, read, identities } = await turn(text, vocabulary, reads, known);
        assert.deepEqual([masked, read, await ask(text, vocabulary, reads, known)], [asked, text, asked], text);
        assert.deepEqual([...identities].sort(), [...new Set(parseTags(masked).flatMap((tag) => (tag.kind === 'tier12' ? [tag.id] : [])))].sort(), 'its identities are its tags\'');
    }
    // One place read under the tag that the stores hold, the same words elsewhere read as nothing: they take it too.
    const twice = 'Is zhf-52 by the zhf-52?', own = deps([{ surface: 'zhf-52', as: 'driving_licence' }]), plan = await planMask(twice, own, signal());
    assert.deepEqual(plan.planned.map(({ span }) => span.start), [3, 17], 'the control: read at both');
    const { kept, taken } = await byHeldTags({ ...plan, planned: plan.planned.slice(0, 1) }, plan.planned.slice(0, 1), own, vocabulary, signal());
    assert.deepEqual([kept.map(({ span }) => [span.start, span.end]), taken], [[[3, 9], [17, 23]], 1]);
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

// @lesson -- red with the words that took a tag counted as no reading, or a reading that gave its place counted twice (question.ts, heldPlan): the
// masker's log would say of a question more or fewer than it holds.
test('@lesson what took a tag is counted: words that no reading covered as a reading more, a reading in whose place the tag stands as itself, and one that the question dropped as the words that it shows', async () => {
    const vocabulary = stores(['the Rose is out'], [codeId('ZHF-52'), codeId('Rose Nine')]);
    for (const [text, reads, counted] of [
        ['Is zhf-52 open?', [], [1, 1, 1]], ['Is zhf-52 open?', [{ surface: 'zhf-52', as: 'username' }], [1, 1, 1]], ['Is zhf-52 by Quay Ten?', [{ surface: 'Quay Ten', as: 'person' }], [2, 2, 1]],
        ['Is the Rose open?', [{ surface: 'Rose', as: 'person' }], [1, 0, 0]], ['Is the Rose at zhf-52?', [{ surface: 'Rose', as: 'person' }], [2, 1, 1]],
    ] as const) {
        const { counts } = await maskQuestion(text, deps(reads), { vocabulary }, signal());
        assert.deepEqual([counts.readings, counts.masked, counts.takenHeld], counted, `${text} ${reads.map(({ surface }) => surface).join()}`);
    }
});

// @lesson -- red with as many tags taken as a text holds (heldTags.ts, byHeldTags): a question of the length that a client may send, refused for its identities
// where it was answered; red with one that it took already refused past the bound: the word in clear beside its tag; red with a text's work growing as the
// square of its length, or past its budget.
test('@lesson a question takes no more tags than its anchors\' bound, in work linear in its length, and none once its budget ends', async () => {
    const words = Array.from({ length: MAX_ENTITY_ANCHORS + 88 }, (_, i) => `q7${i.toString(36)}z`);
    const all = stores([], words.map((word) => codeId(word)));
    const { anchors, masked } = await maskQuestion(words.join(' '), deps(), { vocabulary: all }, signal());
    assert.deepEqual([anchors.length, masked.split(' ').filter((word) => !word.startsWith('[')).length], [MAX_ENTITY_ANCHORS, 88]);
    const again = await maskQuestion([...words, words[0]].join(' '), deps(), { vocabulary: all }, signal());
    assert.deepEqual([again.anchors.length, again.masked.split(' ').at(-1)], [MAX_ENTITY_ANCHORS, code(words[0]!)], 'one taken before the bound takes its tag after it');
    const textOf = (length: number) => { let text = ''; for (let i = 0; text.length < length; i++) text += `q7${(i % 1_500).toString(36)}z-${i} `; return text.slice(0, length); };
    const plans = new Map(await Promise.all([5_000, 20_000].map(async (length) => [length, await planMask(textOf(length), deps(), signal())] as const)));
    await assertLinearAwaited('a question by the tags held', (plan: MaskPlan) => byHeldTags(plan, plan.planned, deps(), all, signal()), (length) => plans.get(length)!, 20_000, 2_000);
    const ended = new AbortController(), long = plans.get(20_000)!;
    setImmediate(() => ended.abort(new Error('over')));
    await assert.rejects(byHeldTags(long, long.planned, deps(), all, ended.signal), /over/u);
});
