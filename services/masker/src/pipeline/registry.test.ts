// A page's registry (docs/architecture/formats/codec.md, "A page's registry"), read as the core keeps it, sealed and opened: for every occurrence of a Tier 1
// or 2 tag in the masked text, the surface that stood there in the clear, whatever found it or moved its canonical, under every profile;
// the coreference's mark, its own answer occurrence by occurrence; the type its reading detected there, a name's, never its tag's; a name
// at its family's cap held whole and past it too_long, with the places of the words it writes short; and a pair for each identity a
// writing inside a URL took in place of another, a name's or a value's, in each branch of mask() that gives one, and in no other, handed
// in clear where the write mints both identities. On the NER's double through its windows, as the product runs it, or on the readings a
// lesson gives by hand.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTags, tagAt } from '../../../../packages/gbtag/src/index.ts';
import { FAMILY_CAPS } from '../../../../packages/seal/src/index.ts';
import { CATEGORIES, DEFAULT_PROFILE, FLOOR, profileOf, TAG_TYPE, type Profile, type Reading } from '../categories.ts';
import { DEFAULT_CAP_BYTES, FIXED_BYTES, openFamilyDictionary, sealFamilyDictionary, shapeOf, systemRandom } from '../codec/gbc1.ts';
import { FAMILY, TEST_EPOCH_KEY } from '../codec/testing/raw.ts';
import { NAME_TYPES, type FamilyDictionary, type NameType, type Tier12Type, type UrlWriting } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { Prng } from '../testing/corpus/prng.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { corefer } from './coreference.ts';
import { mask, maskDetailed, REDACTED, type MaskDeps, type MaskResult, type MaskedSpan } from './mask.ts';
import { urlWritingCanonical } from './urls.ts';

const signal = () => new AbortController().signal;
const fixed = (n: number) => new Uint8Array(n).fill(7);
/** Whether a span's tag is a Tier 1 or 2 tag: an occurrence of an entity. */
const ofEntity = (tag: string): boolean => tagAt(tag, 0)?.kind === 'tier12';

function deps(names: readonly DoubleName[], profile: Profile = DEFAULT_PROFILE, occurrences: 'every' | 'first' = 'every'): MaskDeps {
    return { keys: TEST_KEYS, ner: nerDouble({ names, occurrences }), findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s),
        windowPlan: WINDOW_PLAN, rootGeneration: 0, random: fixed, profile };
}

/** The model's readings given where they stand, a reading of the URLs' own text marked so: the readings a write's windows and URLs give. */
type Given = { readonly surface: string; readonly category: Reading; readonly at?: number; readonly url?: true };
function given(list: readonly Given[], profile: Profile = DEFAULT_PROFILE): MaskDeps {
    const findNames = async (_port: NerPort, text: string): Promise<NerSpan[]> => list.map(({ surface, category, at, url }) => {
        let start = -1;
        for (let k = 0; k <= (at ?? 0); k++) start = text.indexOf(surface, start + 1);
        assert.ok(start >= 0, surface);
        return { start, end: start + surface.length, type: TAG_TYPE[category], category, score: 0.9, ...(url === true ? { fromUrl: true as const } : {}) };
    });
    return { ...deps([], profile), findNames };
}

/** The dictionary as the core keeps it: sealed under the write's namespace, as wide as its masked text makes it, at the cap given, and opened whole. */
function kept(result: MaskResult, cap = DEFAULT_CAP_BYTES): { readonly dictionary: FamilyDictionary; readonly pieces: number } {
    const context = { ...FAMILY, namespace: result.namespace };
    const pieces = sealFamilyDictionary(TEST_EPOCH_KEY, 0, context, result.dictionary, shapeOf([result.masked], result.namespace, true), systemRandom, cap);
    return { dictionary: openFamilyDictionary(TEST_EPOCH_KEY, context, pieces), pieces: pieces.length };
}

/**
 * Every occurrence of a Tier 1 or 2 tag in the masked text, the k-th of its tag, with the surface the registry gives it and the clear text
 * that stood there: the registry's places read in its identity's surfaces as the dictionary keeps them.
 */
function occurrencesOf(clear: string, result: MaskResult, spans: readonly MaskedSpan[], dictionary: FamilyDictionary) {
    const tags = parseTags(result.masked).filter((t) => t.kind === 'tier12');
    const tagged = spans.filter((s) => ofEntity(s.tag));
    assert.deepEqual(tags.map((t) => result.masked.slice(t.start, t.end)), tagged.map((s) => s.tag), 'the masked text\'s tags are the spans\' in their order');
    const seen = new Map<string, number>();
    const out = tags.map((t, i) => {
        const id = (t as { readonly id: string }).id;
        const k = seen.get(id) ?? 0;
        seen.set(id, k + 1);
        const occurrence = (dictionary.occurrences ?? []).filter((o) => o.id === id)[k];
        assert.ok(occurrence !== undefined, `the ${k + 1}th occurrence of ${id}`);
        const span = tagged[i] as MaskedSpan;
        return { id, tag: span.tag, linked: occurrence.linked, place: occurrence.place, given: dictionary.forms.filter((f) => f.id === id)[occurrence.place]?.form, stood: clear.slice(span.start, span.end),
            detected: occurrence.detected, read: span.type, source: span.source };
    });
    const counted = new Map<string, number>();
    for (const o of dictionary.occurrences ?? []) counted.set(o.id, (counted.get(o.id) ?? 0) + 1);
    assert.deepEqual([...counted].sort(), [...seen].sort(), 'no occurrence the masked text does not show');
    return out;
}

/**
 * The registry gives every occurrence the surface that stood there in the clear, null in its place where that surface is past its family's
 * cap, held too_long; and a name's the type its span was read as there, a value's none, so that no tag of a name stands at an occurrence of
 * none and no other tag at one of a type; how many occurrences, of how many pieces.
 */
async function registryHolds(clear: string, d: MaskDeps, cap?: number): Promise<{ readonly result: MaskResult; readonly occurrences: number; readonly pieces: number }> {
    const { result, spans } = await maskDetailed(clear, d, signal());
    const { dictionary, pieces } = kept(result, cap);
    const read = occurrencesOf(clear, result, spans, dictionary);
    const isName = (type: string) => (NAME_TYPES as readonly string[]).includes(type);
    const held = (tag: string, surface: string) => (Buffer.byteLength(surface) > (FAMILY_CAPS[(tagAt(tag, 0) as { readonly type: string }).type] as number) ? null : surface);
    for (const o of read) {
        assert.equal(o.given, held(o.tag, o.stood), `${o.tag} at its ${o.place}th surface: ${JSON.stringify(o.given)} where ${JSON.stringify(o.stood)} stood`);
        assert.equal(o.detected, isName(o.read) ? o.read : null, `${o.tag} where ${JSON.stringify(o.stood)} stood, read as ${o.read}`);
        assert.equal(o.detected !== null, isName((tagAt(o.tag, 0) as { readonly type: string }).type), `${o.tag}: a name's tag, an occurrence of a name's type`);
    }
    return { result, occurrences: read.length, pieces };
}

const names = (...pairs: ReadonlyArray<readonly [string, NameType]>): DoubleName[] => pairs.map(([surface, type]) => nameOf(surface, type));

/** The profiles: the default, each category the floor does not hold switched off alone, and every one of them off. */
const PROFILES: ReadonlyArray<readonly [string, Profile]> = [['the default', DEFAULT_PROFILE],
    ...CATEGORIES.filter((c) => !FLOOR.has(c)).map((c) => [`${c} off`, profileOf([c])] as const), ['every category off', profileOf(CATEGORIES.filter((c) => !FLOOR.has(c)))]];

const MIXED = 'Dr. Alice Walker met Bob Stone at Acme Corp in Paris. Later Alice called Mrs. Walker\'s office, and Bob Stone\'s reply came; Walker and Stone '
    + 'signed. ALICE WALKER, alice@example.com and +44 20 7946 0958 are on the page at https://example.org/people/alice-walker today, beside acme.example.com.';
const MIXED_NAMES = names(['Alice Walker', 'PERSON'], ['Bob Stone', 'PERSON'], ['Acme Corp', 'ORGANIZATION'], ['Paris', 'LOCATION']);

test('@lesson every occurrence of a tag gives back the surface that stood there: a name whole, partial, titled, possessive, propagated, linked, inside a URL and beside it, two surfaces in turns', async () => {
    for (const occurrences of ['every', 'first'] as const) {
        const { result, occurrences: n } = await registryHolds(MIXED, deps(MIXED_NAMES, DEFAULT_PROFILE, occurrences));
        assert.ok(n >= 14, `${occurrences}: ${n} occurrences, ${result.masked}`);
        const { dictionary } = kept(result);
        assert.ok(dictionary.occurrences!.some((o) => o.linked), 'the coreference linked some');
        assert.ok(dictionary.occurrences!.some((o) => o.place > 0), 'a surface past the first');
        assert.ok((dictionary.urlWritings ?? []).length > 0, 'a writing inside a URL in place of the name');
    }
    // Two surfaces of one identity in turns: the places follow them.
    const turns = 'ALICE WALKER wrote; Alice Walker replied; ALICE WALKER, then Alice Walker, signed.';
    const { result } = await registryHolds(turns, deps(names(['Alice Walker', 'PERSON'])));
    assert.deepEqual(kept(result).dictionary.occurrences!.map((o) => o.place), [0, 1, 0, 1]);
});

test('@lesson a value redacted and a literal in a tag\'s shape stand at no occurrence: the ordinals of every tag beside them hold', async () => {
    const long = `Quarrelwick ${'Holdings '.repeat(130)}Limited`;
    const text = `Alice Walker met ${long} and [PERSON_0123456789abcdef] with Bob Stone; Alice Walker left, [ORGANIZATION_ffffffffffffffff] stayed with Bob Stone.`;
    const { result, occurrences } = await registryHolds(text, deps([...names(['Alice Walker', 'PERSON'], ['Bob Stone', 'PERSON']), nameOf(long, 'ORGANIZATION')]));
    assert.ok(result.masked.includes(REDACTED), 'the long name redacted');
    assert.ok(result.masked.includes('PERSON_0123456789abcdef') && !parseTags(result.masked).some((t) => result.masked.slice(t.start, t.end) === '[PERSON_0123456789abcdef]'), 'the literal no tag');
    assert.equal(occurrences, 4);
});

test('@lesson an identity of more than 16 surfaces: its places from 16 on, two bytes each, give back their surfaces as the others do', async () => {
    const letters = 'alicewalker';
    const writings = Array.from({ length: 70 }, (_, k) => {
        const cased = [...letters].map((c, i) => ((k >> (i % 7)) & 1 ? c.toUpperCase() : c)).join('');
        return `${cased.slice(0, 5)} ${cased.slice(5)}`;
    });
    const distinct = [...new Set(writings)];
    const text = distinct.map((w, k) => `${w} wrote note ${k + 1}.`).join(' ');
    const { result } = await registryHolds(text, deps(names(['Alice Walker', 'PERSON'])));
    const { dictionary } = kept(result);
    assert.equal(new Set(dictionary.forms.map((f) => f.id)).size, 1, 'one identity');
    assert.ok(dictionary.forms.length > 16 && dictionary.occurrences!.some((o) => o.place >= 16), `${dictionary.forms.length} surfaces`);
});

// @lesson -- red with the masking marking a name's places where the codec holds its form, at its family's cap, or none a byte past it
// (pipeline/mask.ts, heldForms): a page refused at its sealing for marks on a form it holds, or the word it writes short lost to the veto.
test('@lesson a name that writes a word short, masked and sealed: at its family\'s cap held whole with no marks, a byte past it too_long with that word\'s place; a person\'s, an organization\'s and a place\'s', async () => {
    for (const type of NAME_TYPES) {
        const cap = FAMILY_CAPS[type] as number;
        for (const bytes of [cap, cap + 1]) {
            const name = `Geo. ${'V'.repeat(bytes - 10)} Varc`;
            const result = await mask(`${name} met the board.`, deps(names([name, type])), signal());
            const id = (parseTags(result.masked).find((t) => t.kind === 'tier12') as { readonly id: string }).id;
            assert.deepEqual([Buffer.byteLength(name), kept(result).dictionary.forms], [bytes, [bytes > cap ? { id, form: null, short: [0] } : { id, form: name }]],
                `${type} at ${bytes} bytes`);
        }
    }
});

test('@lesson a dictionary of more than one piece: the registry cut across the pieces gives back every occurrence\'s surface, at the product\'s cap and at a small one', async () => {
    const r = new Prng('a page of many names');
    const first = ['Aldric', 'Brenna', 'Caspian', 'Delphine', 'Emrys', 'Fenella', 'Gideon', 'Halcyon', 'Isolde', 'Jareth', 'Kestrel', 'Lysander', 'Marisol', 'Nerys', 'Oberon',
        'Perpetua', 'Quillon', 'Rosalind', 'Severin', 'Tamsin', 'Ulric', 'Verity', 'Wystan', 'Xanthe', 'Yorick', 'Zephyrine'];
    const last = ['Ashcombe', 'Brackwater', 'Coldharbour', 'Dunmore', 'Eskdale', 'Fallowfield', 'Greystoke', 'Harrowgate', 'Ivybridge', 'Jessop', 'Kettlewell', 'Larkspur',
        'Mortimer', 'Northcote', 'Oakhurst', 'Pendragon', 'Quarrington', 'Ravensworth', 'Stanmore', 'Thistlewood', 'Underhill', 'Vexley', 'Whitcombe', 'Yarrow'];
    const people = first.flatMap((f) => last.map((l) => `${f} ${l}`));
    const named = r.sample(people, 520);
    const text = named.map((p, k) => (k % 5 === 4 ? `${p} and ${p.toUpperCase()} met.` : `${p} wrote.`)).join(' ');
    assert.ok(text.length < 20_000, `${text.length} code units, within a page's bound`);
    const d = deps(named.map((p) => nameOf(p, 'PERSON')));
    const atTheCap = await registryHolds(text, d);
    assert.ok(atTheCap.pieces > 1, `${atTheCap.pieces} pieces at ${DEFAULT_CAP_BYTES} bytes`);
    const small = await registryHolds(text, d, FIXED_BYTES + 4_096);
    assert.ok(small.pieces > atTheCap.pieces, `${small.pieces} pieces at a small cap`);
});

test('@lesson under every profile of the categories, every occurrence gives back the surface that stood there', async () => {
    for (const [name, profile] of PROFILES) {
        const { occurrences } = await registryHolds(MIXED, deps(MIXED_NAMES, profile, 'first'));
        assert.ok(occurrences > 0 || name === 'every category off', `${name}: ${occurrences}`);
    }
    // A name of the prose in clear and its writing inside a URL masked: the profile releases the persons.
    await registryHolds('Velora Quist chairs the board. See https://example.org/people/velora-quist today.',
        given([{ surface: 'Velora Quist', category: 'organization' }, { surface: 'velora-quist', category: 'person', url: true }], profileOf(['organization'])));
});

/** A page of generated prose: persons written whole, by a first name, a surname, a title and a surname, an initial and a surname. */
function prose(r: Prng): { readonly text: string; readonly names: DoubleName[] } {
    const firsts = ['Alice', 'Bertram', 'Corinna', 'Dashiell', 'Elowen', 'Fintan'];
    const lasts = ['Walker', 'Stone', 'Marsh', 'Quennick', 'Walker', 'Fairley'];
    const people = r.sample(firsts.map((f, i) => [f, lasts[i] as string] as const), r.between(2, 5));
    const sentences: string[] = [];
    for (let k = 0; k < 14; k++) {
        const [f, l] = r.pick(people);
        const mention = r.pick([`${f} ${l}`, f, l, `Mrs. ${l}`, `Dr. ${l}`, `${f[0]}. ${l}`]);
        sentences.push(`${mention} ${r.pick(['wrote', 'signed', 'agreed', 'called'])} on day ${k + 1}.`);
    }
    return { text: sentences.join(' '), names: people.map(([f, l]) => nameOf(`${f} ${l}`, 'PERSON')) };
}

test('@lesson the mark of the coreference is the coreference\'s own answer, occurrence by occurrence: a person\'s mention linked where it resolves to the write\'s one full name, written before it', async () => {
    const r = new Prng('the coreference\'s mark');
    let linked = 0;
    let own = 0;
    for (let page = 0; page < 80; page++) {
        const { text, names: given } = prose(r);
        const { result, spans } = await maskDetailed(text, deps(given), signal());
        const { dictionary } = kept(result);
        const all = occurrencesOf(text, result, spans, dictionary);
        const persons = all.filter((o) => o.tag.startsWith('[PERSON_')).map((o) => canonicalName(o.stood, 'PERSON'));
        const answer = corefer(persons).canonicals.map((c, i) => c !== persons[i]);
        let k = 0;
        for (const o of all) {
            assert.equal(o.linked, o.tag.startsWith('[PERSON_') && answer[k++] === true, `page ${page}: ${JSON.stringify(o.stood)} in ${text}`);
            if (o.linked) linked += 1;
            else own += 1;
        }
    }
    assert.ok(linked > 50 && own > 50, `${linked} linked, ${own} not`);
    // A reading of the URLs' own text is read by no coreference: its mark is never set, though the write's full name would link it; the
    // model's own reading inside a URL is read as any reading, linked, and its writing then takes its own identity in place of the full name's.
    const text = 'Marlow Quennick signed. See https://example.org/people/quennick today. Quennick agreed.';
    const marks = async (d: MaskDeps) => {
        const { result, spans } = await maskDetailed(text, d, signal());
        return occurrencesOf(text, result, spans, kept(result).dictionary).filter((o) => o.tag.startsWith('[PERSON_')).map((o) => [o.stood, o.linked] as const);
    };
    const urlText = await marks(given([{ surface: 'Marlow Quennick', category: 'person' }, { surface: 'quennick', category: 'person', url: true }, { surface: 'Quennick', category: 'person', at: 1 }]));
    assert.deepEqual(urlText, [['Marlow Quennick', false], ['quennick', false], ['Quennick', true]]);
    const window = await marks(given([{ surface: 'Marlow Quennick', category: 'person' }, { surface: 'quennick', category: 'person' }, { surface: 'Quennick', category: 'person', at: 1 }]));
    assert.deepEqual(window, [['Marlow Quennick', false], ['quennick', true], ['Quennick', true]]);
});

// @lesson -- red with each occurrence's type its tag's (pipeline/mask.ts, registryOf): the type the registry saved first, or the page's
// vote, would stand for every mention, and no reader of the write could count the types its readings detected.
test('@lesson each occurrence keeps the type its reading detected there, never the one its tag carries: a name the registry saved as another type, a name read two ways in one page, a mention the propagation carried; a value none', async () => {
    const text = 'Quorvel Ashby met Brennick in Lisbon. Later Brennick wrote to Quorvel Ashby, care of q.ashby@example.com.';
    const readings: Given[] = [{ surface: 'Quorvel Ashby', category: 'person' }, { surface: 'Brennick', category: 'organization' }, { surface: 'Lisbon', category: 'city' },
        { surface: 'Brennick', category: 'person', at: 1 }];
    const typesOf = async (d: MaskDeps) => {
        const { result, spans } = await maskDetailed(text, d, signal());
        return occurrencesOf(text, result, spans, kept(result).dictionary).map((o) => [o.stood, (tagAt(o.tag, 0) as { readonly type: string }).type, o.detected, o.source]);
    };
    // The registry saved the person as an organization: her tags say so, her occurrences what was read.
    const saved = new Map([[identify(TEST_KEYS, 'PERSON', canonicalName('Quorvel Ashby', 'PERSON')).id, 'ORGANIZATION' as const]]);
    assert.deepEqual(await typesOf({ ...given(readings), knownTypes: saved }), [
        ['Quorvel Ashby', 'ORGANIZATION', 'PERSON', 'ner'], ['Brennick', 'ORGANIZATION', 'ORGANIZATION', 'ner'], ['Lisbon', 'LOCATION', 'LOCATION', 'ner'],
        ['Brennick', 'ORGANIZATION', 'PERSON', 'ner'], ['Quorvel Ashby', 'ORGANIZATION', 'PERSON', 'propagated'], ['q.ashby@example.com', 'EMAIL', null, 'detector'],
    ]);
    // The control: the registry unasked, her tags are a person's, and every occurrence keeps the type it was read as.
    assert.deepEqual((await typesOf(given(readings))).map(([stood, tag, detected]) => [stood, tag, detected]), [
        ['Quorvel Ashby', 'PERSON', 'PERSON'], ['Brennick', 'ORGANIZATION', 'ORGANIZATION'], ['Lisbon', 'LOCATION', 'LOCATION'],
        ['Brennick', 'ORGANIZATION', 'PERSON'], ['Quorvel Ashby', 'PERSON', 'PERSON'], ['q.ashby@example.com', 'EMAIL', null],
    ]);
});

/** A name of 96 bytes whose canonical NFKC writes in 1,056: past the bound a tag's canonical keeps, which a name in clear never takes. */
const LIGATURES = '\ufdfa'.repeat(32);

/** The pairs a write hands in clear: of those it keeps, in their order, the codec's, each whose identity in the writing's place it mints too. */
function inClear(result: MaskResult, sealed: readonly UrlWriting[], what: string): void {
    const minted = new Set(result.identities.map((i) => i.id));
    assert.deepEqual(result.urlWritings, sealed.filter((p) => minted.has(p.inPlaceOf)), `${what}: in clear, each pair kept of two identities the write mints`);
}

/** The pairs a write keeps, by the canonicals of the writing and of the identity in its place; and how many identities of a writing it mints. */
async function pairsOf(text: string, d: MaskDeps): Promise<{ readonly pairs: Array<readonly [string, string]>; readonly writings: number }> {
    const { result } = await registryHolds(text, d);
    inClear(result, kept(result).dictionary.urlWritings ?? [], text);
    const ids = new Map(result.identities.map((i) => [i.id, i.canonical]));
    // The identities in a writing's place that the write tags nowhere: a name it leaves in clear, a value only the URL writes.
    const elsewhere = new Map([...['velora quist', 'marlow quennick', 'jane doe', canonicalName(LIGATURES, 'PERSON')].map((c) => [identify(TEST_KEYS, 'PERSON', c).id, c] as const),
        [identify(TEST_KEYS, 'IDENTIFIER', 'username:quist-dev').id, 'username:quist-dev']]);
    const byId = (id: string) => ids.get(id) ?? elsewhere.get(id) ?? id;
    return { pairs: (kept(result).dictionary.urlWritings ?? []).map((p) => [byId(p.writing), byId(p.inPlaceOf)] as const),
        writings: result.identities.filter((i) => i.canonical.startsWith(urlWritingCanonical(''))).length };
}

test('@lesson each branch that gives a writing inside a URL an identity in place of another writes its pair, the writing\'s and that identity\'s, a name\'s or a value\'s, and no other does; in clear where the write mints both', async () => {
    // A name the scan finds inside a URL, the write writing it otherwise outside: its writing's identity.
    assert.deepEqual((await pairsOf('Jane Doe wrote. See https://example.org/people/jane-doe today.', deps(names(['Jane Doe', 'PERSON'])))).pairs,
        [[urlWritingCanonical('jane-doe'), 'jane doe']], 'the scan\'s');
    // The model's own reading inside a URL, of a name the write writes otherwise.
    assert.deepEqual((await pairsOf('Marlow Quennick signed. See https://example.org/people/marlow-quennick today.',
        given([{ surface: 'Marlow Quennick', category: 'person' }, { surface: 'marlow-quennick', category: 'person' }]))).pairs,
    [[urlWritingCanonical('marlow-quennick'), 'marlow quennick']], 'a window\'s reading inside a URL');
    // A reading of the URLs' own text of a name a window's reading holds written otherwise.
    assert.deepEqual((await pairsOf('Marlow Quennick signed. See https://example.org/people/marlow-quennick today.',
        given([{ surface: 'Marlow Quennick', category: 'person' }, { surface: 'marlow-quennick', category: 'person', url: true }]))).pairs,
    [[urlWritingCanonical('marlow-quennick'), 'marlow quennick']], 'a reading of the URLs\' own text');
    // A reading of the URLs' own text of a name a window's reading leaves in clear: the writing's identity, the name's none of the write's.
    const clear = await pairsOf('Velora Quist chairs the board. See https://example.org/people/velora-quist today.',
        given([{ surface: 'Velora Quist', category: 'organization' }, { surface: 'velora-quist', category: 'person', url: true }], profileOf(['organization'])));
    assert.deepEqual(clear.pairs, [[urlWritingCanonical('velora-quist'), 'velora quist']], 'a name in clear');
    // A name in clear whose canonical passes 1,024 bytes keeps its pair: the bound is a tag's, and the name takes none. Its writing, past a
    // person's cap, is held too_long in its place (registryHolds), its pair kept all the same.
    const grown = await pairsOf(`${LIGATURES} chairs the board. See https://example.org/people/${LIGATURES} today.`,
        given([{ surface: LIGATURES, category: 'organization' }, { surface: LIGATURES, category: 'person', at: 1, url: true }], profileOf(['organization'])));
    assert.ok(Buffer.byteLength(canonicalName(LIGATURES, 'PERSON')) > 1_024);
    assert.deepEqual(grown, { pairs: [[urlWritingCanonical(LIGATURES), canonicalName(LIGATURES, 'PERSON')]], writings: 1 }, 'a name in clear past the bound');
    // A value's writing: a handle the prose writes with its "@", and one only the URLs' own text reads, its own identity none of the write's.
    assert.deepEqual(await pairsOf('Write to @quist-dev or see https://example.org/quist-dev today.', given([{ surface: '@quist-dev', category: 'username' }, { surface: 'quist-dev', category: 'username', at: 1 }])),
        { pairs: [[urlWritingCanonical('quist-dev'), 'username:quist-dev']], writings: 1 }, 'a handle\'s other writing');
    assert.deepEqual(await pairsOf('Quist wrote. See https://example.org/u/quist-dev today.', given([{ surface: 'quist-dev', category: 'username', url: true }], profileOf(['person']))),
        { pairs: [[urlWritingCanonical('quist-dev'), 'username:quist-dev']], writings: 1 }, 'a value the URLs\' own text reads');
    // No other: the first writing keeping the name's identity, a name written alike -- no writing's identity --; and a writing's identity in
    // place of a value's own canonical that names none, empty or past the bound, which no tag takes.
    const long = 'q'.repeat(1_020);
    for (const [what, text, d, writings] of [
        ['the first writing, every one in URLs', 'See https://example.org/people/velora-quist today.', given([{ surface: 'velora-quist', category: 'person', url: true }]), 0],
        ['a name inside a URL written as outside', 'jane-doe wrote. See https://example.org/people/jane-doe today.', given([{ surface: 'jane-doe', category: 'person' }, { surface: 'jane-doe', category: 'person', at: 1 }]), 0],
        ['an e-mail whose own canonical is empty', 'See https://example.org/u/«. today.', given([{ surface: '«.', category: 'email', url: true }]), 1],
        ['a handle whose own canonical is past the bound', `See https://example.org/u/${long} today.`, given([{ surface: long, category: 'username', url: true }]), 1],
    ] as const) {
        assert.deepEqual(await pairsOf(text, d), { pairs: [], writings }, what);
    }
});

// @lesson -- red with mask() handing its registry's pairs whole (pipeline/mask.ts, urlWritings): the pair of a name the write leaves in
// clear reaches the core beside the rows' keys of that name; red with none handed: an erasure of a person has no way to the writing her
// URL took; and red with the pairs in the order the text gives them, not the codec's.
test('@lesson a page hands in clear each pair of its URL writings whose two identities it mints -- a name its prose writes too, a value --, in the codec\'s order, a writing read two ways in two URLs in place of two identities; never one in place of a name it leaves in clear or of a value only a URL writes, which it keeps sealed', async () => {
    const id = (type: Tier12Type, canonical: string) => identify(TEST_KEYS, type, canonical).id;
    const sealed = (result: MaskResult) => kept(result).dictionary.urlWritings ?? [];
    // A name the prose writes, which a URL writes otherwise, through the product's windows.
    const avery = await mask('Avery Quill signed. See https://example.org/staff/avery-quill', deps(names(['Avery Quill', 'PERSON'])), signal());
    assert.deepEqual(avery.urlWritings, [{ writing: id('PERSON', urlWritingCanonical('avery-quill')), inPlaceOf: id('PERSON', 'avery quill') }]);
    assert.deepEqual(avery.urlWritings, sealed(avery), 'the pair the dictionary keeps');
    // A value: a handle the prose writes with its "@", which a URL writes without.
    const handle = await mask('Write to @quist-dev or see https://example.org/quist-dev today.',
        given([{ surface: '@quist-dev', category: 'username' }, { surface: 'quist-dev', category: 'username', at: 1 }]), signal());
    assert.deepEqual(handle.urlWritings, [{ writing: id('IDENTIFIER', urlWritingCanonical('quist-dev')), inPlaceOf: id('IDENTIFIER', 'username:quist-dev') }]);
    // One writing the URLs' own text reads as a person and a window as a firm, each in two URLs: in place of two identities, by the other's
    // id, whichever URL stands first.
    const twice = await mask('See https://example.org/b/quill,avery or https://example.org/b/qUill,avery and https://example.org/a/quill,avery or https://example.org/a/qUill,avery today.',
        given([{ surface: 'quill,avery', category: 'person', url: true }, { surface: 'qUill,avery', category: 'person', url: true },
            { surface: 'quill,avery', category: 'organization', at: 1 }, { surface: 'qUill,avery', category: 'organization', at: 1 }]), signal());
    const writing = id('ORGANIZATION', urlWritingCanonical('qUill,avery'));
    assert.deepEqual(twice.urlWritings, [id('ORGANIZATION', 'quill avery'), id('PERSON', 'avery quill')].sort().map((inPlaceOf) => ({ writing, inPlaceOf })));
    // Never in clear, kept sealed all the same: a name the write leaves in clear, a value only a URL writes.
    for (const [what, text, d] of [
        ['a name in clear', 'Velora Quist chairs the board. See https://example.org/people/velora-quist today.',
            given([{ surface: 'Velora Quist', category: 'organization' }, { surface: 'velora-quist', category: 'person', url: true }], profileOf(['organization']))],
        ['a value only a URL writes', 'Quist wrote. See https://example.org/u/quist-dev today.', given([{ surface: 'quist-dev', category: 'username', url: true }], profileOf(['person']))],
    ] as const) {
        const result = await mask(text, d, signal());
        assert.deepEqual([result.urlWritings, sealed(result).length], [[], 1], what);
    }
});

/** A value as the prose writes it and as a URL writes it otherwise, one identity; and the two percent-encoded, one identity too. */
const VALUES: ReadonlyArray<readonly [Reading, string, string, string, string]> = [
    ['email', 'ALICE@example.com', 'alice@example.com', 'ALICE%40example.com', 'alice%40example.com'],
    ['phone', '+44 20 7946 0958', '+442079460958', '%2B44%2020%207946%200958', '%2b44%2020%207946%200958'],
    ['customer_number', 'CUST-88412', 'cust-88412', 'CUST%2D88412', 'cust%2d88412'],
    ['username', '@Quist-Dev', 'quist-dev', '@Quist%2DDev', 'quist%2ddev'],
    ['domain', 'EXAMPLE.COM', 'example.com', 'EXAMPLE%2ECOM', 'example%2ecom'],
];
/** Where a URL writes a value: its path, its query, its fragment, its host -- a domain the host, any other value a label of it. */
const PLACES: ReadonlyArray<readonly [string, (writing: string, category: Reading) => string]> = [
    ['path', (w) => `https://example.org/u/${w}`], ['query', (w) => `https://example.org/find?q=${w}`], ['fragment', (w) => `https://example.org/page#${w}`],
    ['host', (w, category) => (category === 'domain' ? `https://${w}/x` : `https://${w}.example.org/x`)],
];

test('@lesson a value\'s writing inside a URL keeps its pair as a name\'s: e-mail, phone, identifier, username, domain, in each branch, in path, query, fragment and host, plain and percent-encoded, under every profile, its own identity in the write and not -- the second id its tag\'s there, or in a write of its own; in clear where the write mints both', async () => {
    // The readings are given by hand, every value read in the URLs' own text too, where the product's reads a handle alone of the values
    // (ner/windows.ts, URL_READINGS): the rule holds whatever reads them. The id of the tag a write gives `surface`, read as `category`.
    const tagOf = async (text: string, surface: string, category: Reading, profile: Profile): Promise<string | undefined> => {
        const { spans } = await maskDetailed(text, given([{ surface, category }], profile), signal());
        const tag = spans.find((s) => s.start === text.indexOf(surface))?.tag;
        return tag === undefined ? undefined : (tagAt(tag, 0) as { readonly id?: string } | null)?.id;
    };
    const counted = new Map<string, number>();
    const count = (...keys: string[]) => { for (const key of keys) counted.set(key, (counted.get(key) ?? 0) + 1); };
    for (const [category, prose, writing, proseEncoded, writingEncoded] of VALUES) for (const [place, at] of PLACES) for (const encoded of [false, true]) {
        const [p, w] = encoded ? [proseEncoded, writingEncoded] : [prose, writing];
        // Branch 1, a reading of the URLs' own text, with the value in the prose and without; branch 2, a window's reading, the prose's writing otherwise.
        for (const [branch, own] of [['the URLs\' own text', true], ['the URLs\' own text', false], ['a window\'s', true]] as const) for (const [name, profile] of PROFILES) {
            const text = `${own ? `Write to ${p} today. ` : ''}See ${at(w, category)} now.`;
            const what = `${category} in a ${place}, ${encoded ? 'percent-encoded' : 'plain'}, ${branch}${own ? '' : ', alone'}, ${name}`;
            const { result, spans } = await maskDetailed(text, given([...(own ? [{ surface: p, category }] : []), { surface: w, category, ...(branch === 'a window\'s' ? {} : { url: true as const }) }], profile), signal());
            const writings = result.identities.filter((i) => i.canonical.startsWith(urlWritingCanonical('')));
            const pairs = kept(result).dictionary.urlWritings ?? [];
            assert.deepEqual(pairs.map((x) => x.writing).sort(), writings.map((i) => i.id).sort(), `${what}: a pair for each writing's identity, and no other`);
            inClear(result, pairs, what);
            if (pairs.length === 0) continue;
            // The value the writing holds, the URL's whole or a piece of it a span beside it left: its tag in a write of its own, and the prose's.
            const held = writings[0]!.canonical.slice(urlWritingCanonical('').length);
            assert.deepEqual(pairs.map((x) => x.inPlaceOf), [await tagOf(`Write to ${held} today.`, held, category, profile)], `${what}: the second id the value's tag in a write of its own`);
            if (own && held === w) assert.equal(pairs[0]!.inPlaceOf, (tagAt(spans.find((s) => s.start === text.indexOf(p))!.tag, 0) as { readonly id: string }).id, `${what}: the prose's tag`);
            count(`${category} ${place}`, `${category} ${branch}`, encoded ? 'percent-encoded' : 'plain', own ? 'own' : 'alone', name === 'the default' ? 'the default' : 'a profile',
                result.urlWritings.length > 0 ? 'in clear' : 'sealed alone');
        }
    }
    // Every value writes pairs in every place and branch; percent-encoded and plain, its identity in the write and not, by default and under a
    // profile; handed in clear and kept sealed alone.
    const missing = [...VALUES.flatMap(([category]) => [...PLACES.map(([place]) => `${category} ${place}`), `${category} the URLs' own text`, `${category} a window's`]),
        'percent-encoded', 'plain', 'own', 'alone', 'the default', 'a profile', 'in clear', 'sealed alone'].filter((key) => (counted.get(key) ?? 0) === 0);
    const pairs = (counted.get('plain') ?? 0) + (counted.get('percent-encoded') ?? 0);
    assert.deepEqual(missing, [], `${pairs} pairs`);
    assert.ok(pairs > 2_000, `${pairs} pairs`);
});
