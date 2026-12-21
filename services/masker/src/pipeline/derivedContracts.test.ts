// What the masking of a derived text owes its caller, through maskDerived: the keys of the names each derived text keeps in clear --
// rule 2's, whole or in a reading's parts --, each once and per text; for an identifier, whether it holds such a name, beside whether it
// holds masked material; a tag form that is no strict tag written REDACTED as an invented tag is, an escaped literal left as written; the
// identities only a reading's parts made, marked; the derived write's own Tier 3 tags marked as an ingest's are. Every name here is
// invented; the expected keys are computed here from the message the tags' format writes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { ESCAPE, REDACTED, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import type { NameType } from '../entities.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { PLACEHOLDERS, maskDerived, type DerivedResult, type DerivedSource } from './derived.ts';
import type { MaskDeps } from './mask.ts';

const signal = () => new AbortController().signal;
const deps = (names: readonly DoubleName[], knownTypes: ReadonlyMap<string, NameType> = new Map()): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names }), findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN,
    rootGeneration: 0, random: (n) => new Uint8Array(n).fill(4), knownTypes,
});
const c = (...cps: number[]) => String.fromCodePoint(...cps);
const message = (...parts: string[]) => Buffer.concat(parts.flatMap((p) => [Buffer.from(`${Buffer.byteLength(p, 'utf8')}:`), Buffer.from(p, 'utf8')]));
const ek1 = (canonical: string) => `ek1_${createHmac('sha256', TEST_KEYS.erase).update(message('ek1', 'gbtag/1', 'name', canonical)).digest('hex')}`;
const ec1 = (piece: string) => `ec1_${createHmac('sha256', TEST_KEYS.erase).update(message('ec1', 'gbtag/1', piece)).digest('hex')}`;
const keysOf = (r: DerivedResult) => r.derived.map((d) => ({ erasureKeys: d.erasureKeys, pieceKeys: d.pieceKeys }));
const NONE = { erasureKeys: [], pieceKeys: [] };
const ZELRA = '1111111111111111';
const PERSON_TAG = `[PERSON_${ZELRA}]`;

test('@lesson each derived text hands back the keys of the names it keeps in clear, rule 2\'s, each once: its own, never another text\'s', async () => {
    // A source that shows the name in clear -- a profile left it so --; the derived texts write it again.
    const source: DerivedSource = { texts: ['Minutes: Odalys Quenfeld signed the lease.'], forms: [] };
    const names = [nameOf('Odalys Quenfeld', 'PERSON'), nameOf('odalys quenfeld', 'PERSON')];
    const result = await maskDerived(source, [{ text: 'Odalys Quenfeld approved the lease. Odalys Quenfeld paid.' }, { text: 'The lease was approved.' },
        { identifiers: ['odalys_quenfeld_share', 'lease_total'] }], deps(names), signal());
    assert.equal((result.derived[0] as { masked: string }).masked, 'Odalys Quenfeld approved the lease. Odalys Quenfeld paid.', 'rule 2: in clear, as the source shows it');
    const whole = { erasureKeys: [ek1('odalys quenfeld')], pieceKeys: [ec1('odalys'), ec1('quenfeld')] };
    assert.deepEqual(keysOf(result), [whole, NONE, whole]);
    assert.deepEqual((result.derived[2] as { identifiers: unknown }).identifiers, [{ holdsMasked: false, holdsClear: true }, { holdsMasked: false, holdsClear: false }]);
});

test('@lesson a reading whose part the source shows beside a tag it keeps: the part\'s words take their keys, the reading no erasure key; a name rule 1 tags, none', async () => {
    const source: DerivedSource = { texts: [`${PERSON_TAG} County`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const kept = await maskDerived(source, [{ text: `${PERSON_TAG} County` }, { text: 'Zelra wrote.' }], deps([nameOf('Zelra County', 'ORGANIZATION')]), signal());
    assert.equal((kept.derived[0] as { masked: string }).masked, `${PERSON_TAG} County`);
    assert.equal((kept.derived[1] as { masked: string }).masked, `${PERSON_TAG} wrote.`, 'rule 1: the source\'s form, its tag');
    assert.deepEqual(keysOf(kept), [{ erasureKeys: [], pieceKeys: [ec1('county')] }, NONE]);
});

test('@lesson a tag form that is no strict tag is written REDACTED whole, as an invented tag is: a digit too few, a bare counter, a suffix, another bracket, a lower-case type; an escaped literal stays as written', async () => {
    const source: DerivedSource = { texts: [`${PERSON_TAG} paid.`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const forms = ['[PERSON_111111111111111]', '[AMOUNT_1]', '[ADDRESS_2:home]', '［PERSON_1111111111111111］', '[person_1111111111111111]', '[DOB_1111111111111111_0]'];
    const result = await maskDerived(source, [{ text: `${PERSON_TAG} met ${forms.join(', ')} and ${ESCAPE}NOTE_1] once.` }], deps([]), signal());
    const masked = (result.derived[0] as { masked: string }).masked;
    assert.equal(masked, `${PERSON_TAG} met ${forms.map(() => REDACTED).join(', ')} and ${ESCAPE}NOTE_1] once.`);
    assert.equal(result.counts.invented, forms.length);
    // In an identifier, a tag form holds masked material, whatever bracket opens it.
    const ids = await maskDerived(source, [{ identifiers: ['fee_[person_1111]', '［AMOUNT_1］_total', 'plain_total'] }], deps([]), signal());
    assert.deepEqual((ids.derived[0] as { identifiers: ReadonlyArray<{ holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [true, true, false]);
});

test('@lesson the identities only a reading\'s parts made are marked, those a whole reading made are not', async () => {
    const source: DerivedSource = { texts: [`${PERSON_TAG} signed.`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const result = await maskDerived(source, [{ text: 'Zelra County hired Brannoc Velt.' }], deps([nameOf('Zelra County', 'ORGANIZATION'), nameOf('Brannoc Velt', 'PERSON')]), signal());
    const masked = (result.derived[0] as { masked: string }).masked;
    assert.match(masked, new RegExp(`^\\[PERSON_${ZELRA}\\] \\[ORGANIZATION_[0-9a-f]{16}\\] hired \\[PERSON_[0-9a-f]{16}\\]\\.$`, 'u'));
    const [, county, velt] = parseTags(masked).map((t) => (t.kind === 'tier12' ? t.id : ''));
    assert.deepEqual(result.identities.map((i) => [i.canonical, i.partsOnly]).sort(), [['brannoc velt', false], ['county', true]]);
    assert.deepEqual(new Set(result.identities.map((i) => i.id)), new Set([county, velt]));
});

test('the derived write\'s own Tier 3 tags are marked as an ingest\'s: an age a person\'s, an amount not known to be', async () => {
    const source: DerivedSource = { texts: ['The lease was signed.'], forms: [] };
    const result = await maskDerived(source, [{ text: 'The tenant, aged 41, paid 2,300 pounds.' }], deps([{ surface: '41', category: 'age' }, { surface: '2,300 pounds', category: 'amount' }]), signal());
    assert.deepEqual(result.tier3Tags, [{ tag: `[AMOUNT_${result.namespace}_1]`, personal: true }, { tag: `[AMOUNT_${result.namespace}_2]`, personal: false }]);
});

test('@lesson a name rule 2 keeps beside the tag of the identity it would mint takes its words\' keys alone: no erasure key joins the tag to it', async () => {
    // The source tagged one writing of the company and shows another in clear: "Limited" and "Ltd" are one canonical, one identity.
    const y = identify(TEST_KEYS, 'ORGANIZATION', canonicalName('Brannoc Veltham Holdings Limited', 'ORGANIZATION')).id;
    const tag = `[ORGANIZATION_${y}]`;
    const source: DerivedSource = { texts: [`${tag} signed; later Brannoc Veltham Holdings Ltd paid.`], forms: [{ id: y, form: 'Brannoc Veltham Holdings Limited' }] };
    const r = await maskDerived(source, [{ text: `${tag} signed, and Brannoc Veltham Holdings Ltd paid.` }, { text: 'Brannoc Veltham Holdings Ltd paid again.' }],
        deps([nameOf('Brannoc Veltham Holdings Ltd', 'ORGANIZATION')]), signal());
    assert.equal((r.derived[0] as { masked: string }).masked, `${tag} signed, and Brannoc Veltham Holdings Ltd paid.`, 'rule 2: in clear, as the source shows it');
    const pieces = [ec1('brannoc'), ec1('veltham'), ec1('holdings'), ec1('ltd')];
    assert.deepEqual(keysOf(r), [{ erasureKeys: [], pieceKeys: pieces }, { erasureKeys: [ek1('brannoc veltham holdings ltd')], pieceKeys: pieces }],
        'beside its tag, its words alone; in a text that writes no tag of it, its erasure key');
    // A person's tag the registry knows, which the model wrote beside her name the source shows in clear: the same.
    const x = identify(TEST_KEYS, 'PERSON', 'odalys quenfeld').id;
    const copied = await maskDerived({ texts: ['Minutes: Odalys Quenfeld signed.'], forms: [] }, [{ text: `Odalys Quenfeld approved, as did [PERSON_${x}].` }],
        deps([nameOf('Odalys Quenfeld', 'PERSON')], new Map([[x, 'PERSON']])), signal());
    assert.equal((copied.derived[0] as { masked: string }).masked, `Odalys Quenfeld approved, as did [PERSON_${x}].`);
    assert.deepEqual(keysOf(copied), [{ erasureKeys: [], pieceKeys: [ec1('odalys'), ec1('quenfeld')] }]);
});

test('one name, one set of keys in a derived text too, whichever apostrophe the canonical removes it is written with', async () => {
    for (const apostrophe of ["'", c(0x2018), '`', c(0x02bc)]) {
        const name = `Odalys O${apostrophe}Varra`;
        const r = await maskDerived({ texts: [`Minutes: ${name} signed.`], forms: [] }, [{ text: `${name} approved.` }], deps([nameOf(name, 'PERSON')]), signal());
        assert.deepEqual(keysOf(r), [{ erasureKeys: [ek1('odalys ovarra')], pieceKeys: [ec1('odalys'), ec1('ovarra')] }], name);
    }
});

test('@lesson a derived value read as an age and, surer, as an amount at one place is a person\'s', async () => {
    // Both readings of the stretch, as the runtime gives every reading past its threshold (the NER's double keeps one a stretch).
    const both: NerPort = { identity: nerDouble().identity, maxChars: 3000, detect: async (texts) => texts.map((t) => {
        const at = t.indexOf('34');
        return at < 0 ? [] : [{ start: at, end: at + 2, type: 'AMOUNT', category: 'age', score: 0.6 }, { start: at, end: at + 2, type: 'AMOUNT', category: 'amount', score: 0.8 }];
    }) };
    const r = await maskDerived({ texts: ['The lease was signed.'], forms: [] }, [{ text: 'The tenant, aged 34, signed the lease.' }], { ...deps([]), ner: both }, signal());
    assert.equal((r.derived[0] as { masked: string }).masked, `The tenant, aged [AMOUNT_${r.namespace}_1], signed the lease.`);
    assert.deepEqual(r.tier3Tags, [{ tag: `[AMOUNT_${r.namespace}_1]`, personal: true }]);
});

test('@lesson a bracket that a type and then a word of letters or a value\'s groups follow is no tag form: rule 1 and the rules read what follows', async () => {
    const source: DerivedSource = { texts: ['[PERSON_2222222222222222] paid.'], forms: [{ id: '2222222222222222', form: 'Odalys Quenfeld' }] };
    const r = await maskDerived(source, [{ text: 'See [NOTE_Odalys Quenfeld] today.' }, { text: 'Card [CARD_*4111 1111 1111 1111] on file.' }], deps([]), signal());
    assert.deepEqual(r.derived.map((d) => (d as { masked: string }).masked),
        [`See ${ESCAPE}NOTE_[PERSON_2222222222222222]] today.`, `Card ${ESCAPE}CARD_*[CARD_*1111]] on file.`]);
});

test('@lesson a part a hyphen joins to a person\'s name, which the source shows: its words\' keys alone, never an erasure key of its own', async () => {
    const r = await maskDerived({ texts: [`${PERSON_TAG}-Menvor signed.`], forms: [{ id: ZELRA, form: 'Zelra' }] }, [{ text: 'Zelra-Menvor signed again.' }], deps([]), signal());
    assert.equal((r.derived[0] as { masked: string }).masked, `${PERSON_TAG}-Menvor signed again.`);
    assert.deepEqual(keysOf(r), [{ erasureKeys: [], pieceKeys: [ec1('menvor')] }]);
});

test('@lesson an identifier that holds a tag form in any of the six brackets holds masked material', async () => {
    const source: DerivedSource = { texts: [`${PERSON_TAG} County`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const forms = [`fee_${c(0x3014)}DOB_1${c(0x3015)}`, `fee_${c(0xfe47)}AMOUNT_2${c(0xfe48)}`, `fee_${c(0xfe5d)}AMOUNT_2${c(0xfe5e)}`, `fee_${c(0xfe39)}AMOUNT_2${c(0xfe3a)}`];
    const r = await maskDerived(source, [{ identifiers: forms }], deps([]), signal());
    assert.deepEqual((r.derived[0] as { identifiers: ReadonlyArray<{ holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [true, true, true, true]);
});

test('@lesson an identifier\'s name in clear in a reading\'s part: it holds a name in clear, its words in clear keyed, a word the masking masked not', async () => {
    const source: DerivedSource = { texts: [`${PERSON_TAG} County`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const part = await maskDerived(source, [{ identifiers: ['zelra_county'] }], deps([nameOf('zelra county', 'ORGANIZATION')]), signal());
    assert.deepEqual((part.derived[0] as { identifiers: unknown }).identifiers, [{ holdsMasked: true, holdsClear: true }]);
    assert.deepEqual(keysOf(part), [{ erasureKeys: [], pieceKeys: [ec1('county')] }]);
    const masked = await maskDerived(source, [{ identifiers: ['quarn_zelra_county'] }], deps([nameOf('quarn zelra county', 'ORGANIZATION')]), signal());
    assert.deepEqual(keysOf(masked), [{ erasureKeys: [], pieceKeys: [ec1('county')] }], 'the word the masking masked takes no key');
});

test('@lesson one name in clear in two identifiers of one list: each key once', async () => {
    const r = await maskDerived({ texts: ['Minutes: Odalys Quenfeld signed.'], forms: [] }, [{ identifiers: ['odalys_quenfeld_share', 'odalys_quenfeld_fee'] }],
        deps([nameOf('Odalys Quenfeld', 'PERSON'), nameOf('odalys quenfeld', 'PERSON')]), signal());
    assert.deepEqual(keysOf(r), [{ erasureKeys: [ek1('odalys quenfeld')], pieceKeys: [ec1('odalys'), ec1('quenfeld')] }]);
    assert.deepEqual((r.derived[0] as { identifiers: unknown }).identifiers, [{ holdsMasked: false, holdsClear: true }, { holdsMasked: false, holdsClear: true }]);
});

test('@lesson a piece two persons share, read whole, is a whole reading\'s identity; a reading masked in part and in clear in part keys the words in clear', async () => {
    const two: DerivedSource = { texts: ['[PERSON_1111111111111111] and [PERSON_2222222222222222] signed.'],
        forms: [{ id: ZELRA, form: 'Zelra Quenfeld' }, { id: '2222222222222222', form: 'Mara Quenfeld' }] };
    const shared = await maskDerived(two, [{ text: 'Quenfeld signed.' }], deps([nameOf('Quenfeld', 'PERSON')]), signal());
    assert.match((shared.derived[0] as { masked: string }).masked, /^\[PERSON_[0-9a-f]{16}\] signed\.$/u);
    assert.deepEqual(shared.identities.map((i) => [i.canonical, i.partsOnly]), [['quenfeld', false]]);
    const zelraCounty: DerivedSource = { texts: [`${PERSON_TAG} County`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const parts = await maskDerived(zelraCounty, [{ text: `Quarn ${PERSON_TAG} County approved.` }], deps([nameOf('Quarn Zelra County', 'ORGANIZATION')]), signal());
    assert.deepEqual(keysOf(parts), [{ erasureKeys: [], pieceKeys: [ec1('county')] }]);
    assert.deepEqual(parts.identities.map((i) => [i.canonical, i.partsOnly]), [['quarn', true]]);
});

test('@lesson a part of a derived reading takes its reading\'s personal mark: an amount touching a kept date of birth, an age over its part', async () => {
    const ns = 'abcdefabcdefabcd';
    const dob = `[DOB_${ns}_1]`;
    const both: NerPort = { identity: nerDouble().identity, maxChars: 3000, detect: async (texts) => texts.map((t) => {
        const at = t.indexOf(`${PLACEHOLDERS.DOB} aged 34`);
        if (at < 0) return [];
        const end = at + PLACEHOLDERS.DOB.length + ' aged 34'.length;
        return [{ start: at, end, type: 'AMOUNT', category: 'amount', score: 0.9 }, { start: end - 2, end, type: 'AMOUNT', category: 'age', score: 0.6 }];
    }) };
    const r = await maskDerived({ texts: [`Born ${dob}.`], forms: [] }, [{ text: `The tenant ${dob} aged 34 signed.` }], { ...deps([]), ner: both }, signal());
    assert.deepEqual(r.tier3Tags, [{ tag: `[AMOUNT_${r.namespace}_1]`, personal: true }]);
});

test('@lesson a tag whose closing bracket the model dropped or miscopied loses its id to REDACTED up to where its run breaks; in an identifier, masked material', async () => {
    const source: DerivedSource = { texts: [`${PERSON_TAG} paid.`], forms: [{ id: ZELRA, form: 'Zelra' }] };
    const id = '3f1a9c2e7b6d5a4c';
    const texts = [`[PERSON_${id} signed the lease.`, `([PERSON_${id}) signed.`, `[PERSON_${id}'s lease.`, `[PERSON_${id} ] signed.`];
    const r = await maskDerived(source, texts.map((text) => ({ text })), deps([]), signal());
    assert.deepEqual(r.derived.map((d) => (d as { masked: string }).masked),
        [`${REDACTED} signed the lease.`, `(${REDACTED}) signed.`, `${REDACTED}'s lease.`, `${REDACTED} ] signed.`]);
    const ids = await maskDerived(source, [{ identifiers: [`[PERSON_${id})`, `[PERSON_${id}_share`, 'plain_share'] }], deps([]), signal());
    assert.deepEqual((ids.derived[0] as { identifiers: ReadonlyArray<{ holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [true, true, false]);
});

test('@lesson a name rule 2 keeps in clear takes the keys its NFKC spelling takes, each character of a code point\'s expansion read as the canonical reads it: "AB⅔CD Holdings" as "AB2⁄3CD Holdings"', async () => {
    const keysFor = async (name: string) => keysOf(await maskDerived({ texts: [`Minutes: ${name} signed the lease.`], forms: [] },
        [{ text: `${name} approved the lease.` }], deps([nameOf(name, 'ORGANIZATION')]), signal()));
    const name = `AB${c(0x2154)}CD Holdings`;
    const original = await keysFor(name);
    assert.deepEqual(original, [{ erasureKeys: [ek1('ab2 3cd holdings')], pieceKeys: [ec1('ab2'), ec1('3cd'), ec1('holdings')] }]);
    assert.deepEqual(await keysFor(name.normalize('NFKC')), original);
});
