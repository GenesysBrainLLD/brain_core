// The keys of the names a write leaves in clear, through mask(): a name the profile releases takes its erasure key and the keys of its
// words; under the default, none; a name the write masks -- known to the registry, read as a masked category elsewhere -- none; a name a
// tag covers in part, no erasure key and the keys of its words in clear alone; titles, suffixes and short words no piece; each key once,
// in the order the names first stand; every class of name; the residue a model never read, none; the key the imprint of the identity the
// masker would mint for the name. Every name here is invented; the expected keys are computed here from the message docs/architecture/formats/tags.md writes,
// apart from the module.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { profileOf, TAG_TYPE, type Category, type Profile, type Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed, modelView } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { clearNameKeys } from './clearNames.ts';

type Given = { readonly surface: string; readonly category: Reading; readonly score?: number };

/** A port that reads, in each text, every occurrence of the surfaces given as the categories given, at 0.9 unless a score is given. */
function port(given: readonly Given[]): NerPort {
    const base = nerDouble();
    return {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((text) => given.flatMap((g) => {
            const out: NerSpan[] = [];
            for (let at = text.indexOf(g.surface); at >= 0; at = text.indexOf(g.surface, at + 1)) {
                out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: g.score ?? 0.9 });
            }
            return out;
        }).sort((a, b) => a.start - b.start || a.end - b.end)),
    };
}

const signal = () => new AbortController().signal;
function deps(ner: NerPort, profile?: Profile, knownTypes?: ReadonlyMap<string, NameType>): MaskDeps {
    return {
        keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(3),
        findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s),
        ...(profile === undefined ? {} : { profile }), ...(knownTypes === undefined ? {} : { knownTypes }),
    };
}
const run = (text: string, given: readonly Given[], profile?: Profile, knownTypes?: ReadonlyMap<string, NameType>): Promise<MaskResult> => mask(text, deps(port(given), profile, knownTypes), signal());
const off = (...categories: Category[]) => profileOf(categories);

const message = (...parts: string[]) => Buffer.concat(parts.flatMap((p) => [Buffer.from(`${Buffer.byteLength(p, 'utf8')}:`), Buffer.from(p, 'utf8')]));
const ek1 = (canonical: string) => `ek1_${createHmac('sha256', TEST_KEYS.erase).update(message('ek1', 'gbtag/1', 'name', canonical)).digest('hex')}`;
const ec1 = (piece: string) => `ec1_${createHmac('sha256', TEST_KEYS.erase).update(message('ec1', 'gbtag/1', piece)).digest('hex')}`;
const keysOf = (r: MaskResult) => ({ erasureKeys: r.erasureKeys, pieceKeys: r.pieceKeys });

const PERSON = { surface: 'Odalys Quenfeld', category: 'person' } as const;
const TEXT = 'The minutes were signed by Odalys Quenfeld on Tuesday.';

test('@lesson a name the profile releases takes its erasure key and its words\' keys; under the default, masked, none', async () => {
    const released = await run(TEXT, [PERSON], off('person'));
    assert.ok(released.masked.includes('Odalys Quenfeld'), released.masked);
    assert.deepEqual(keysOf(released), { erasureKeys: [ek1('odalys quenfeld')], pieceKeys: [ec1('odalys'), ec1('quenfeld')] });
    const masked = await run(TEXT, [PERSON]);
    assert.ok(!masked.masked.includes('Quenfeld'), 'the permission: under the default the name is masked');
    assert.deepEqual(keysOf(masked), { erasureKeys: [], pieceKeys: [] });
});

test('@lesson a name the write masks takes no key: the registry knows it, or another reading of its identity is of a category the profile masks', async () => {
    const known = new Map<string, NameType>([[identify(TEST_KEYS, 'PERSON', 'odalys quenfeld').id, 'PERSON']]);
    const byRegistry = await run(TEXT, [PERSON], off('person'), known);
    assert.ok(!byRegistry.masked.includes('Quenfeld'), byRegistry.masked);
    assert.deepEqual(keysOf(byRegistry), { erasureKeys: [], pieceKeys: [] });
    // The same name read as an organization at its other occurrence, the organizations masked: one identity, one decision, masked.
    const text = `${TEXT} Later, Odalys Quenfeld wrote back.`;
    const ner: NerPort = {
        ...port([]),
        detect: async (texts) => texts.map((t) => {
            const first = t.indexOf('Odalys Quenfeld');
            const second = t.indexOf('Odalys Quenfeld', first + 1);
            return [{ start: first, end: first + 15, type: 'PERSON', category: 'person', score: 0.9 }, { start: second, end: second + 15, type: 'ORGANIZATION', category: 'organization', score: 0.9 }];
        }),
    };
    const byIdentity = await mask(text, deps(ner, off('person')), signal());
    assert.ok(!byIdentity.masked.includes('Quenfeld'), byIdentity.masked);
    assert.deepEqual(keysOf(byIdentity), { erasureKeys: [], pieceKeys: [] });
});

test('@lesson a name a tag covers in part takes no erasure key, and only the keys of its words wholly in clear', async () => {
    const result = await run(TEXT, [PERSON, { surface: 'Quenfeld', category: 'city' }], off('person'));
    assert.match(result.masked, /Odalys \[LOCATION_[0-9a-f]{16}\]/u);
    assert.deepEqual(keysOf(result), { erasureKeys: [], pieceKeys: [ec1('odalys')] });
});

test('a title, a generational suffix and a word under three code points take no piece\'s key; the name\'s key is its canonical\'s', async () => {
    // A title and a suffix of three code points and more, which the floor alone would let through, and a word of two.
    const text = 'Present: Prof. Alma Al Velt III and nobody else.';
    const result = await run(text, [{ surface: 'Prof. Alma Al Velt III', category: 'person' }], off('person'));
    assert.ok(result.masked.includes('Prof. Alma Al Velt III'), result.masked);
    assert.deepEqual(keysOf(result), { erasureKeys: [ek1('alma al velt iii')], pieceKeys: [ec1('alma'), ec1('velt')] });
});

test('each key once, in the order the names first stand; one name in two surfaces is one canonical, one key', async () => {
    const text = 'Odalys Quenfeld met Brannoc Velt. ODALYS QUENFELD left; Brannoc Velt stayed with Odalys Quenfeld.';
    const result = await run(text, [PERSON, { surface: 'ODALYS QUENFELD', category: 'person' }, { surface: 'Brannoc Velt', category: 'person' }], off('person'));
    assert.deepEqual(keysOf(result), {
        erasureKeys: [ek1('odalys quenfeld'), ek1('brannoc velt')],
        pieceKeys: [ec1('odalys'), ec1('quenfeld'), ec1('brannoc'), ec1('velt')],
    });
});

test('every class of name takes its keys where the profile releases it: an organization, a city', async () => {
    const text = 'Torvane Ashby Holdings opened an office in Quenmere.';
    const given = [{ surface: 'Torvane Ashby Holdings', category: 'organization' }, { surface: 'Quenmere', category: 'city' }] as const;
    const result = await run(text, given, off('organization', 'city'));
    assert.equal(result.masked, text);
    assert.deepEqual(keysOf(result), {
        erasureKeys: [ek1('torvane ashby holdings'), ek1('quenmere')],
        pieceKeys: [ec1('torvane'), ec1('ashby'), ec1('holdings'), ec1('quenmere')],
    });
    // The organizations alone switched off: the city masked, the organization's keys alone.
    const partly = await run(text, given, off('organization'));
    assert.deepEqual(keysOf(partly), { erasureKeys: [ek1('torvane ashby holdings')], pieceKeys: [ec1('torvane'), ec1('ashby'), ec1('holdings')] });
});

test('the residue: a name the model never read has no reading, so no key, though it stands in clear', async () => {
    const result = await run('Minutes taken by Brannoc Velt.', [], off('person'));
    assert.equal(result.masked, 'Minutes taken by Brannoc Velt.');
    assert.deepEqual(keysOf(result), { erasureKeys: [], pieceKeys: [] });
});

test('@lesson a masked name\'s residue takes no key: the letters of a reading the write masks that the precedence leaves in clear are the masking\'s residue, counted, never a name the profile left', async () => {
    // A street the model is surer of cuts the person's last word: the person's piece before it ends inside a word, fails the gate, and
    // stays in clear. Under the default nothing is released; a key here would be the residue's, which the measures count instead.
    const text = 'Deliveries go to Brannoc Veltham Road 12 on Fridays.';
    const result = await run(text, [{ surface: 'Brannoc Veltham', category: 'person' }, { surface: 'ham Road 12', category: 'street', score: 0.95 }]);
    assert.ok(result.masked.includes('Brannoc Velt['), result.masked);
    assert.equal(result.counts.residue, 1);
    assert.deepEqual(keysOf(result), { erasureKeys: [], pieceKeys: [] });
});

test('@lesson the erasure key is the imprint of the identity the masker mints for the name, and no tag\'s id stands inside a key', async () => {
    const released = await run(TEXT, [PERSON], off('person'));
    const masked = await run(TEXT, [PERSON]);
    const identity = masked.identities.find((i) => i.type === 'PERSON');
    assert.ok(identity !== undefined);
    assert.deepEqual(released.erasureKeys, [ek1(identity.canonical)], 'the canonical the default mints the tag from');
    const ids = parseTags(masked.masked).flatMap((t) => (t.kind === 'tier12' ? [t.id] : []));
    assert.ok(ids.length > 0);
    for (const key of [...released.erasureKeys, ...released.pieceKeys]) for (const id of ids) assert.ok(!key.includes(id));
});

test('@lesson a name the model read in a URL\'s own text alone, which the profile releases, takes its keys, as the canonical writes it; masked under the default, none', async () => {
    // The model reads the URLs' own text in a text of its own the windows append (ner/windows.ts): "odalys quenfeld", which the page writes
    // with a hyphen in its path alone.
    const text = 'Her page is https://example.org/staff/odalys-quenfeld and nothing else.';
    const given = [{ surface: 'odalys quenfeld', category: 'person' }] as const;
    const released = await run(text, given, off('person'));
    assert.ok(released.masked.includes('/staff/odalys-quenfeld'), released.masked);
    assert.deepEqual(keysOf(released), { erasureKeys: [ek1('odalys quenfeld')], pieceKeys: [ec1('odalys'), ec1('quenfeld')] });
    const masked = await run(text, given);
    assert.match(masked.masked, /\/staff\/\[PERSON_[0-9a-f]{16}\]/u);
    assert.deepEqual(keysOf(masked), { erasureKeys: [], pieceKeys: [] });
});

test('@lesson one name, one set of keys, whichever apostrophe the canonical removes it is written with: its words are the canonical\'s', async () => {
    for (const apostrophe of ["'", '’', '‘', '`', '＇', 'ʼ', '｀']) {
        const name = `Odalys O${apostrophe}Varra`;
        // The model reads the view (ner/windows.ts), where a full-width apostrophe is the ASCII one: the port is given those too.
        const given = [{ surface: name, category: 'person' }, { surface: "Odalys O'Varra", category: 'person' }, { surface: 'Odalys O`Varra', category: 'person' }] as const;
        const result = await run(`The lease was signed by ${name} on Tuesday.`, given, off('person'));
        assert.ok(result.masked.includes(name), `${name}: ${result.masked}`);
        assert.deepEqual(keysOf(result), { erasureKeys: [ek1('odalys ovarra')], pieceKeys: [ec1('odalys'), ec1('ovarra')] }, name);
    }
});

/** A port that reads `prose` in the windows and `url` in the URLs' own text, the text the windows append, whose view begins "https   ". */
function proseAndUrl(prose: readonly Given[], url: readonly Given[]): NerPort {
    const read = (text: string, given: readonly Given[]) => port(given).detect([text], new AbortController().signal).then((a) => a[0] ?? []);
    return { ...port([]), detect: async (texts) => Promise.all(texts.map((t) => read(t, t.startsWith('https   ') ? url : prose))) };
}

test('@lesson a name the windows mask, read in a URL\'s own text under a category the profile releases, takes its words\' keys alone: no erasure key beside its tag', async () => {
    // Persons off: the windows read "Quenfeld" as an organization, masked; the URLs' text reads it as a person, released.
    const one = 'Quenfeld signed the lease. See https://example.org/staff/quenfeld for more.';
    const r1 = await mask(one, deps(proseAndUrl([{ surface: 'Quenfeld', category: 'organization' }], [{ surface: 'quenfeld', category: 'person' }]), off('person')), signal());
    assert.match(r1.masked, /^\[ORGANIZATION_[0-9a-f]{16}\] signed the lease\. See https:\/\/\[DOMAIN_[0-9a-f]{16}\]\/staff\/quenfeld for more\.$/u);
    assert.deepEqual(keysOf(r1), { erasureKeys: [], pieceKeys: [ec1('quenfeld')] });
    // Organizations off: a person's tag, and the URLs' text's organization of her canonical, its words parted by a slash.
    const two = 'Odalys Quenfeld signed the lease. See https://example.org/odalys/quenfeld for more.';
    const r2 = await mask(two, deps(proseAndUrl([{ surface: 'Odalys Quenfeld', category: 'person' }], [{ surface: 'odalys quenfeld', category: 'organization' }]), off('organization')), signal());
    assert.match(r2.masked, /^\[PERSON_[0-9a-f]{16}\] signed/u);
    assert.deepEqual(keysOf(r2), { erasureKeys: [], pieceKeys: [ec1('odalys'), ec1('quenfeld')] });
});

test('a word is read as the canonical reads it, each character after NFKC: the Greek varia an apostrophe inside it, a sign NFKC writes as letters a word\'s letters', async () => {
    const varia = 'Odalys O' + String.fromCodePoint(0x1fef) + 'Varra';
    const r = await run(`The lease was signed by ${varia} on Tuesday.`, [{ surface: varia, category: 'person' }, { surface: 'Odalys O`Varra', category: 'person' }], off('person'));
    assert.deepEqual(keysOf(r), { erasureKeys: [ek1('odalys ovarra')], pieceKeys: [ec1('odalys'), ec1('ovarra')] });
    const mark = 'Velt' + String.fromCodePoint(0x2122) + 'Holdings';
    const o = await run(`Paid by ${mark} today.`, [{ surface: mark, category: 'organization' }, { surface: 'VeltTMHoldings', category: 'organization' }], off('organization'));
    assert.deepEqual(keysOf(o), { erasureKeys: [ek1('velttmholdings')], pieceKeys: [ec1('velttmholdings')] }, 'one word, as the canonical makes it');
});

const c = (...cps: number[]) => String.fromCodePoint(...cps);

/** The keys of a name the profile releases, read whole as `category` -- the port given the name as the model's view writes it -- and standing alone in clear. */
async function keysOfName(name: string, category: 'organization' | 'person' = 'organization') {
    const text = `The applicant is ${name}.`;
    const result = await run(text, [{ surface: modelView(name), category }], off(category));
    assert.equal(result.masked, text, name);
    return keysOf(result);
}

test('@lesson a name holding a code point NFKC writes as a word\'s characters and a separator takes the keys its NFKC spelling takes: "AB⅔CD" as "AB2⁄3CD", "Velt℅Quen" as "Veltc/oQuen"', async () => {
    // Each character of a code point's expansion is read as the canonical reads it, never the expansion whole as one separator.
    const cases: ReadonlyArray<readonly [string, string, readonly string[]]> = [
        [`AB${c(0x2154)}CD`, 'ab2 3cd', ['ab2', '3cd']],
        [`Velt${c(0x2105)}Quen`, 'veltc oquen', ['veltc', 'oquen']],
    ];
    for (const [name, canonical, pieces] of cases) {
        const original = await keysOfName(name);
        assert.deepEqual(original, { erasureKeys: [ek1(canonical)], pieceKeys: pieces.map(ec1) }, name);
        assert.deepEqual(await keysOfName(name.normalize('NFKC')), original, `${name}: its NFKC spelling, the same keys`);
    }
});

test('a full-width letter, which NFKC writes as one letter, takes the keys of its spelling: the control of the expansions above, one letter that no reading of its characters changes', async () => {
    const name = `${c(0xff36)}elt Quen`;
    const original = await keysOfName(name);
    assert.deepEqual(original, { erasureKeys: [ek1('velt quen')], pieceKeys: [ec1('velt'), ec1('quen')] });
    assert.deepEqual(await keysOfName(name.normalize('NFKC')), original);
});

/**
 * One class of the code points whose NFKC writes a word's characters beside a separator (Unicode 17.0: 284 such code points), each case the
 * invented name "Velt", the code point, "Quen": the keys it takes are its NFKC spelling's, and the pieces are the words its canonical writes.
 */
const CLASSES: ReadonlyArray<readonly [string, ReadonlyArray<readonly [number, string, readonly string[]]>]> = [
    ['fractions: "⅔" "2⁄3", "½" "1⁄2", "⅟" "1⁄", "↉" "0⁄3"', [
        [0x2154, 'velt2 3quen', ['velt2', '3quen']], [0x00bd, 'velt1 2quen', ['velt1', '2quen']], [0x215f, 'velt1 quen', ['velt1', 'quen']],
        [0x2189, 'velt0 3quen', ['velt0', '3quen']]]],
    ['signs written as letters with a slash or a degree: "℅" "c/o", "℀" "a/c", "℃" "°C"', [
        [0x2105, 'veltc oquen', ['veltc', 'oquen']], [0x2100, 'velta cquen', ['velta', 'cquen']], [0x2103, 'velt cquen', ['velt', 'cquen']]]],
    ['enclosed digits with a full stop or a comma: "⒈" "1.", "🄁" "0,"', [
        [0x2488, 'velt1 quen', ['velt1', 'quen']], [0x1f101, 'velt0 quen', ['velt0', 'quen']]]],
    ['parenthesized forms: "⑴" "(1)", "⒜" "(a)" -- their word stands apart between the brackets', [
        [0x2474, 'velt 1 quen', ['velt', 'quen']], [0x249c, 'velt a quen', ['velt', 'quen']]]],
    ['units: "㎧" "m∕s", "㎮" "rad∕s", "㏂" "a.m.", "㏇" "Co." -- a word is the characters NFKC writes, never the code points it stands on', [
        [0x33a7, 'veltm squen', ['veltm', 'squen']], [0x33ae, 'veltrad squen', ['veltrad', 'squen']], [0x33c2, 'velta m quen', ['velta', 'quen']],
        [0x33c7, 'veltco quen', ['veltco', 'quen']]]],
    ['letters written with a separator: "ŀ" "l·", "Ŀ" "L·"', [
        [0x0140, 'veltl quen', ['veltl', 'quen']], [0x013f, 'veltl quen', ['veltl', 'quen']]]],
    ['a spacing mark, a space and a combining mark: "¨", "゛"; a sign and a combining mark: "⫝̸" -- the mark joins the word after it', [
        [0x00a8, 'velt quen', ['velt', 'quen']], [0x309b, 'velt quen', ['velt', 'quen']], [0x2adc, 'velt quen', ['velt', 'quen']]]],
];
for (const [label, cases] of CLASSES) {
    test(`a name takes the keys its NFKC spelling takes, each character of a code point's expansion read as the canonical reads it -- ${label}`, async () => {
        for (const [cp, canonical, pieces] of cases) {
            const name = `Velt${c(cp)}Quen`;
            const original = await keysOfName(name);
            assert.deepEqual(original, { erasureKeys: [ek1(canonical)], pieceKeys: pieces.map(ec1) }, `U+${cp.toString(16)}`);
            assert.deepEqual(await keysOfName(name.normalize('NFKC')), original, `U+${cp.toString(16)}: its NFKC spelling, the same keys`);
        }
    });
}

test('a name takes the keys its NFKC spelling takes -- a ligature of words NFKC writes with spaces, U+FDFB: its words are words', async () => {
    const name = `Velt ${c(0xfdfb)}`;
    const original = await keysOfName(name);
    assert.deepEqual(await keysOfName(name.normalize('NFKC')), original);
    // Its two words of two and five letters: the second takes its piece, as "velt" does.
    assert.equal(original.pieceKeys.length, 2);
    assert.equal(original.pieceKeys[0], ec1('velt'));
});

test('@lesson a word that shares a code point\'s expansion with the next stands on that code point: a tag over the next word leaves it its key, as the canonical writes it', async () => {
    // "Velt℅Quen", persons off, a city read over "Quen": "Veltc" stands on "V" to "℅", in clear; "oQuen" on "℅" to "n", under the tag in part.
    const name = `Velt${c(0x2105)}Quen`;
    const result = await run(`The minutes were signed by ${name} on Tuesday.`, [{ surface: name, category: 'person' }, { surface: 'Quen', category: 'city' }], off('person'));
    assert.match(result.masked, new RegExp(`by Velt${c(0x2105)}\\[LOCATION_[0-9a-f]{16}\\] on`, 'u'));
    assert.deepEqual(keysOf(result), { erasureKeys: [], pieceKeys: [ec1('veltc')] });
});

test('@lesson a name a tag covers in part by a sign NFKC writes with letters takes no erasure key: a street read from "℅" on, through mask()', async () => {
    // The street the model is surer of starts at the sign, so the tag hides "c/o" of the organization's canonical, its other letters in clear.
    const name = `Veltham Holdings${c(0x2105)}`;
    const text = `Mail ${name} 12 Orchard Lane today.`;
    const given = [{ surface: name, category: 'organization' }, { surface: `${c(0x2105)} 12 Orchard Lane`, category: 'street', score: 0.95 }] as const;
    const result = await run(text, given, off('organization'));
    assert.match(result.masked, /^Mail Veltham Holdings\[ADDRESS_[0-9a-f]{16}_1\] today\.$/u);
    assert.deepEqual(keysOf(result), { erasureKeys: [], pieceKeys: [ec1('veltham')] });
    // Without the street, the name whole in clear: its erasure key, and the words as its canonical writes them.
    const alone = await run(text, [given[0]], off('organization'));
    assert.deepEqual(keysOf(alone), { erasureKeys: [ek1('veltham holdingsc o')], pieceKeys: [ec1('veltham'), ec1('holdingsc')] });
});

test('@lesson the words of a name stand on the code points the text writes: a tag over a shared code point takes both words\' keys, and a tag over a code point NFKC writes with a letter takes the name\'s erasure key', () => {
    // clearNameKeys read alone, the tags given where the call would need a reading to put them: a street read from "℅" on is one (the lesson
    // above); here each place a tag may stand, against the spelling NFKC writes.
    const keysOver = (text: string, covered: ReadonlyArray<readonly [number, number]>) => {
        const k = clearNameKeys(text, [{ start: 0, end: text.length, type: 'ORGANIZATION' }], covered.map(([start, end]) => ({ start, end })), TEST_KEYS, (s, e) => text.slice(s, e));
        return { erasureKeys: k.erasureKeys, pieceKeys: k.pieceKeys };
    };
    const name = `Velt${c(0x2105)}Quen`;
    const spelled = 'Veltc/oQuen';
    assert.deepEqual(keysOver(name, []), { erasureKeys: [ek1('veltc oquen')], pieceKeys: [ec1('veltc'), ec1('oquen')] });
    // A tag over "Quen", over "Velt": the other word's key, as over the spelling.
    assert.deepEqual(keysOver(name, [[5, 9]]), { erasureKeys: [], pieceKeys: [ec1('veltc')] });
    assert.deepEqual(keysOver(spelled, [[7, 11]]), keysOver(name, [[5, 9]]));
    assert.deepEqual(keysOver(name, [[0, 4]]), { erasureKeys: [], pieceKeys: [ec1('oquen')] });
    assert.deepEqual(keysOver(spelled, [[0, 4]]), keysOver(name, [[0, 4]]));
    // A tag over "℅" alone: its "c" and "o" under it, as over the spelling's "c/o": neither word's key, and no erasure key.
    assert.deepEqual(keysOver(name, [[4, 5]]), { erasureKeys: [], pieceKeys: [] });
    assert.deepEqual(keysOver(spelled, [[4, 7]]), keysOver(name, [[4, 5]]));
    // A sign whose expansion opens with no letter holds one all the same: "℃" is "°C", "⑴" is "(1)"; a tag over it alone, no erasure key.
    for (const cp of [0x2103, 0x2474]) assert.deepEqual(keysOver(`Velt${c(cp)}Quen`, [[4, 5]]).erasureKeys, [], `U+${cp.toString(16)}`);
    // A spacing mark is a space and a mark, the mark the next word's (the canonical folds it last): a tag over it alone hides no letter,
    // so the name keeps its erasure key, but that word is not wholly in clear and takes no key.
    assert.deepEqual(keysOver(`Velt${c(0x00a8)}Quen`, [[4, 5]]), { erasureKeys: [ek1('velt quen')], pieceKeys: [ec1('velt')] });
    // A stretch that starts inside a pair covers its code point, for the name's letters as for its words: no erasure key, no piece.
    const astral = `Vel${c(0x1d400)}Que`;
    assert.deepEqual(keysOver(astral, [[4, 5]]), { erasureKeys: [], pieceKeys: [] });
    assert.deepEqual(keysOver(astral, [[3, 4]]), { erasureKeys: [], pieceKeys: [] });
});
