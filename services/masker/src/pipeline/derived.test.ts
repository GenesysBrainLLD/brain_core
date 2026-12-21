// The masking of a derived text as its source was (pipeline/derived.ts), on the NER's double: each rule and their order; rule 0, the same
// bytes in and out whatever the Tier 3 values behind the tags; every form a name; the pieces; the tags already there; identifiers; the derived
// write's namespace and dictionary; and two checks of the re-masking, eight rows and twelve, row by row with invented text, their two
// controls that break a rule on purpose seen by the same assertions.
// A double that reads exactly the surfaces it is told makes a rule's outcome the rule's alone, not the model's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ESCAPE, REDACTED, decodeMasked, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { openFamilyDictionary, sealFamilyDictionary } from '../codec/gbc1.ts';
import type { DisplayForm, HeldForm, NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { DERIVED_STAMP, PLACEHOLDERS, maskDerived, wordsOf, wordsOfIdentifier, type DerivedResult, type DerivedSource, type DerivedText } from './derived.ts';
import { mask, type MaskDeps } from './mask.ts';

const fixedRandom = (byte: number) => (n: number) => new Uint8Array(n).fill(byte);
const signal = () => new AbortController().signal;

/** The masker's dependencies on a double that reads exactly `names`, the registry knowing `known`. */
function deps(names: readonly DoubleName[], byte = 9, known: ReadonlyMap<string, NameType> = new Map()): MaskDeps & { ner: ReturnType<typeof nerDouble> } {
    return { keys: TEST_KEYS, ner: nerDouble({ names }), findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN, rootGeneration: 0, random: fixedRandom(byte), knownTypes: known };
}

/** The words of a masked text outside its tags: what stands in clear. */
const outside = (text: string): string => {
    let out = '';
    let at = 0;
    for (const t of parseTags(text)) {
        out += `${text.slice(at, t.start)} `;
        at = t.end;
    }
    return out + text.slice(at);
};
const tagsOf = (text: string): string[] => parseTags(text).map((t) => text.slice(t.start, t.end));
/** A write's forms as a derived masking's source holds them (calls/derivedMask.ts): one held too_long, past its family's cap, is none to find. */
const findable = (forms: readonly HeldForm[]): DisplayForm[] => forms.flatMap((f) => (f.form === null ? [] : [{ id: f.id, form: f.form }]));

/**
 * A derived text given back by its write's dictionary, sealed under a test key and opened again: each name and value by its id's first form,
 * each Tier 3 value of the write's own namespace by its counter; any other tag as written.
 */
function rehydrate(result: DerivedResult, masked: string): string {
    const key = new Uint8Array(32).fill(7);
    const scope = { workspace: 'TEST-lessons', space: 'TEST-derived', family: '00000000000040008000000000000049', namespace: result.namespace };
    const dictionary = openFamilyDictionary(key, scope, sealFamilyDictionary(key, 1, scope, result.dictionary, result.shape, (n) => new Uint8Array(randomBytes(n))));
    return decodeMasked(masked, (t) => (t.kind === 'tier12' ? dictionary.forms.find((f) => f.id === t.id)?.form ?? undefined
        : t.kind === 'tier3' && t.namespace === result.namespace ? dictionary.tier3.find((v) => v.type === t.type && v.counter === t.counter)?.value ?? undefined : undefined));
}

// An invented document: two organizations, a person, an amount, an e-mail; the second organization once more broken by a full stop and a line
// end, which the model does not read; a surname broken by a hyphen at a line end; a first name only inside a URL, in lower case; plain words.
const DOCUMENT = [
    'Supply agreement between Glenmarrow Freight Ltd and the Quarrington Board of Works.',
    'Elspeth Varrow signs for Glenmarrow Freight Ltd. The annual fee is $48,250.00, payable to accounts@glenmarrow.example.',
    'Notice was sent to the Quarring.ton',
    'Board of Works on 4 March 2025. The steering',
    'committee met twice; civil society was invited.',
    'Queries go to the records office, care of M. Morvel-',
    'lane, or see https://example.org/staff/ysolde for the rota.',
].join('\n');
const DOCUMENT_NAMES = [nameOf('Elspeth Varrow', 'PERSON'), nameOf('Glenmarrow Freight Ltd', 'ORGANIZATION'), nameOf('Quarrington Board of Works', 'ORGANIZATION')];

/** The document masked by the masker, and its source as a derived write's: its masked text, with one more occurrence of the person left in clear (a miss of its masking), and its forms. */
async function world() {
    const doc = await mask(DOCUMENT, deps(DOCUMENT_NAMES, 7), signal());
    const formOf = (surface: string) => doc.dictionary.forms.find((f) => f.form === surface)?.id;
    const tag = (type: string, surface: string) => `[${type}_${formOf(surface)}]`;
    const person = tag('PERSON', 'Elspeth Varrow');
    const freight = tag('ORGANIZATION', 'Glenmarrow Freight Ltd');
    const board = tag('ORGANIZATION', 'Quarrington Board of Works');
    const amount = tagsOf(doc.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const masked = `${doc.masked}\nA copy goes to Elspeth Varrow.`;
    const source: DerivedSource = { texts: [masked], forms: findable(doc.dictionary.forms) };
    return { doc, person, freight, board, amount, masked, source };
}

async function one(source: DerivedSource, text: string, reads: readonly DoubleName[], known?: ReadonlyMap<string, NameType>) {
    const r = await maskDerived(source, [{ text }], deps(reads, 9, known), signal());
    return { text: (r.derived[0] as { masked: string }).masked, counts: r.counts, result: r };
}

test('the document is masked as the lessons need it: the names tagged, the broken organization, the hyphen-split surname and the name in the URL in clear', async () => {
    const w = await world();
    assert.ok(w.person !== '[PERSON_undefined]' && w.freight !== '[ORGANIZATION_undefined]' && w.board !== '[ORGANIZATION_undefined]');
    assert.ok(w.doc.masked.includes('Quarring.ton\nBoard of Works'), 'the broken form left in clear by the model');
    assert.ok(w.doc.masked.includes('Morvel-\nlane') && w.doc.masked.includes('/staff/ysolde'));
    assert.match(w.amount, /^\[AMOUNT_[0-9a-f]{16}_1\]$/);
});

// ---------------------------------------------------------------- the check of the re-masking, its eight rows

test('@lesson the check of the re-masking, its eight rows: a derived text keeps its tags and loses its clear values', async () => {
    const w = await world();
    const reads = [...DOCUMENT_NAMES, nameOf('Quarrington Board of Works', 'ORGANIZATION')];
    // 1. tags and plain words: unchanged.
    {
        const text = `${w.person} signs the agreement; the fee is ${w.amount}.`;
        const r = await one(w.source, text, reads);
        assert.equal(r.text, text, 'tags and plain words: unchanged');
        assert.equal(r.counts.kept, 2);
    }
    // 2. a name the source held in a broken form, written whole by a model: the project's tag, nothing in clear.
    {
        const r = await one(w.source, `Notice must be sent to the Quarrington Board of Works before delivery, by ${w.person}.`, reads);
        assert.ok(r.text.includes(w.board) && r.text.includes(w.person) && !outside(r.text).includes('Quarrington'), r.text);
    }
    // 3. an e-mail a model composed: masked, the tags there before kept verbatim.
    {
        const r = await one(w.source, `Contact ${w.person} at elspeth.varrow@glenmarrow.example for the invoice of ${w.amount}.`, reads);
        assert.ok(!outside(r.text).includes('@') && r.text.includes(w.person) && r.text.includes(w.amount), r.text);
        assert.deepEqual(tagsOf(r.text).map((t) => t.slice(1, t.indexOf('_'))), ['PERSON', 'EMAIL', 'AMOUNT']);
    }
    // 4. a tag the project never made: REDACTED.
    {
        const invented = '[PERSON_00000000deadbeef]';
        const r = await one(w.source, `${invented} approved the fee of ${w.amount}.`, reads);
        assert.equal(r.text, `${REDACTED} approved the fee of ${w.amount}.`);
        assert.equal(r.counts.invented, 1);
    }
    // 5. a title before a kept name, which the source does not show: the name under its tag, no second tag, no clear rest of the name, and no
    //    word cut. The title is no name of its own, as the pieces' rule says: it stays beside the tag as written. Under the tag, it would come
    //    back from no form of the write; as a name of its own, it would be one identity, "dr", for every write that writes it.
    {
        const r = await one(w.source, `Dr. ${w.person} chairs the review.`, [nameOf('Dr. Elspeth Varrow', 'PERSON')]);
        assert.equal(r.text, `Dr. ${w.person} chairs the review.`);
        assert.deepEqual(r.result.identities, []);
        assert.equal(rehydrate(r.result, r.text), 'Dr. Elspeth Varrow chairs the review.');
    }
    // 6. several texts in one call: each keeps its own values, and no tag stands for a value read across two of them.
    {
        const texts: DerivedText[] = [{ text: `Signed by ${w.person}` }, { text: 'Glenmarrow Freight Ltd' }, { text: 'Board of Works liaison' }, { text: w.amount }];
        const r = await maskDerived(w.source, texts, deps(reads), signal());
        const out = r.derived.map((d) => (d as { masked: string }).masked);
        assert.deepEqual(out, [`Signed by ${w.person}`, w.freight, 'Board of Works liaison', w.amount]);
    }
    // 7. a record's fields, one call: each comes back in its place, its shape the caller's.
    {
        const fields: DerivedText[] = [{ text: 'Supply agreement' }, { text: w.person }, { text: 'signatory for Glenmarrow Freight Ltd' }, { text: '3' }];
        const r = await maskDerived(w.source, fields, deps(reads), signal());
        assert.deepEqual(r.derived.map((d) => (d as { masked: string }).masked), ['Supply agreement', w.person, `signatory for ${w.freight}`, '3']);
    }
});

// ---------------------------------------------------------------- the check of the source's decision, its twelve rows

test('@lesson the check of the source\'s decision, its twelve rows, each rule on a double that reads only what it is told: the source\'s tags by their forms, its clear words kept, every other value masked', async () => {
    const w = await world();
    // 1. rule 1: a name the source tagged takes that tag, with no reading by the model.
    {
        const r = await one(w.source, 'Notice must be sent to the Quarrington  Board of Works before delivery.', []);
        assert.equal(r.text, `Notice must be sent to the ${w.board} before delivery.`);
        assert.equal(r.counts.matched, 1);
    }
    // 2. rule 2: words the source shows in clear stay, though read as a value.
    {
        const r = await one(w.source, 'Invite civil society to the review.', [nameOf('civil society', 'PERSON')]);
        assert.deepEqual([r.text, r.counts.sourceClear, r.counts.masked], ['Invite civil society to the review.', 1, 0]);
    }
    // 3. rule 2: a line break in the source is no difference.
    {
        const r = await one(w.source, 'The steering committee approves.', [nameOf('steering committee', 'PERSON')]);
        assert.deepEqual([r.text, r.counts.sourceClear], ['The steering committee approves.', 1]);
    }
    // 4. rule 3: a value never in the source is masked.
    {
        const r = await one(w.source, 'Invite Tobias Quellmore to the review.', [nameOf('Tobias Quellmore', 'PERSON')]);
        assert.ok(!outside(r.text).includes('Tobias') && !outside(r.text).includes('Quellmore') && r.counts.masked === 1, r.text);
    }
    // 5. rule 3: a surname the source holds only broken (a hyphen at a line end) is masked.
    {
        const r = await one(w.source, 'Queries go to M. Morvellane.', [nameOf('Morvellane', 'PERSON')]);
        assert.ok(!outside(r.text).includes('Morvellane'), r.text);
    }
    // 6. rule 3: another case is another writing: a first name the source holds in lower case inside a URL, written with a capital.
    {
        const r = await one(w.source, 'Ysolde keeps the rota.', [nameOf('Ysolde', 'PERSON')]);
        assert.ok(!outside(r.text).includes('Ysolde'), r.text);
        assert.ok(w.masked.includes('ysolde'), 'the lower case is shown');
    }
    // 7. rule 3: a part of a longer word of the source is not that word.
    {
        const r = await one(w.source, 'Ann signs the annex.', [nameOf('Ann', 'PERSON')]);
        assert.ok(!/\bAnn\b/.test(outside(r.text)), r.text);
    }
    // 8. rule 1 before rule 2: a name the source tagged once and shows in clear once (a miss of its masking) takes the tag. An organization's,
    // read by the model, where only the order decides (a person's would take its tag by the pieces' rule, which comes before rule 2 too).
    {
        const r = await one(w.source, 'Elspeth Varrow approves the fee.', [nameOf('Elspeth Varrow', 'PERSON')]);
        assert.equal(r.text, `${w.person} approves the fee.`);
        assert.ok(w.masked.includes('Elspeth Varrow'), 'the source shows it in clear too');
        const missed: DerivedSource = { texts: [...w.source.texts, 'Countersigned for Glenmarrow Freight Ltd.'], forms: w.source.forms };
        const o = await one(missed, 'Glenmarrow Freight Ltd approves the fee.', [nameOf('Glenmarrow Freight Ltd', 'ORGANIZATION')]);
        assert.deepEqual([o.text, o.counts.matched, o.counts.sourceClear], [`${w.freight} approves the fee.`, 1, 0]);
    }
    // 9. a Tier 3 value is never matched by its surface, and one the source does not show in clear is masked when read.
    {
        const r = await one(w.source, 'The fee of $48,250.00 is due.', []);
        assert.ok(!outside(r.text).includes('48,250') && r.counts.matched === 0 && r.counts.masked === 1, r.text);
    }
    // 10. the model reading the organization: it takes the source's tag; a plain sentence of the source's own words comes back as it went.
    {
        const r = await one(w.source, 'Notice must be sent to the Quarrington Board of Works before delivery.', DOCUMENT_NAMES);
        assert.ok(r.text.includes(w.board) && !outside(r.text).includes('Quarrington'), r.text);
        const plain = 'The steering committee met twice and the annual fee is payable.';
        const p = await one(w.source, plain, DOCUMENT_NAMES);
        assert.deepEqual([p.text, p.counts.masked], [plain, 0]);
    }
    // 11 and 12. THE CONTROLS: the rules broken on purpose, seen by the same assertions. (a) A source that "shows" a name it does not have:
    // the new name is left in clear, which row 4's assertion refuses. (b) Rule 1 with no form to read and a model that reads nothing: the
    // tagged name is left in clear, which row 1's refuses.
    {
        const lying: DerivedSource = { texts: [...w.source.texts, 'Tobias Quellmore'], forms: w.source.forms };
        const a = await one(lying, 'Invite Tobias Quellmore to the review.', [nameOf('Tobias Quellmore', 'PERSON')]);
        assert.ok(outside(a.text).includes('Quellmore'), 'control (a): the broken rule leaves the name in clear');
        const blind: DerivedSource = { texts: w.source.texts, forms: [] };
        const b = await one(blind, 'Notice must be sent to the Quarrington Board of Works.', []);
        assert.ok(outside(b.text).includes('Quarrington'), 'control (b): the broken rule leaves the name in clear');
    }
});

// ---------------------------------------------------------------- the rules, one by one, and their order

test('@lesson rule 1 reads every form the masker holds of a name, not only the first: in any case, in a compatibility form, without its accents, a person without a title or at any length', async () => {
    const w = await world();
    // A second write of the person writes her otherwise: its forms are the source's too.
    const second = await mask('Mrs ELSPETH VARROW wrote back; Varrow agreed.', deps([nameOf('Mrs ELSPETH VARROW', 'PERSON'), nameOf('Varrow', 'PERSON')], 8), signal());
    const source: DerivedSource = { texts: [w.masked, second.masked], forms: [...w.source.forms, ...findable(second.dictionary.forms)] };
    assert.ok(second.dictionary.forms.filter((f) => `[PERSON_${f.id}]` === w.person).length >= 2, 'the second write holds two forms of her');
    const fullWidth = [...'Elspeth'].map((c) => String.fromCodePoint((c.codePointAt(0) as number) + 0xfee0)).join('');
    for (const [written, why] of [
        ['ELSPETH VARROW', 'in capitals'], ['elspeth varrow', 'in lower case'], ['Elspeth\n  Varrow', 'its spaces another'], [`${fullWidth} Varrow`, 'in full-width letters (NFKC)'],
        ['Élspeth Varrow', 'with an accent the form has not'], ['Mrs Elspeth Varrow', 'a form of the second write, its title'], ['Varrow', 'a one-word form of the second write'],
    ] as const) {
        const r = await one(source, `The report of ${written} is filed.`, []);
        assert.equal(r.text, `The report of ${w.person} is filed.`, `${why}: ${JSON.stringify(r.text)}`);
    }
    // The control, the first form alone: the second write's forms unread, "Mrs Elspeth Varrow" (with its title) is no form.
    const firstOnly: DerivedSource = { texts: source.texts, forms: w.source.forms };
    const r = await one(firstOnly, 'The report of Mrs Elspeth Varrow is filed.', []);
    assert.equal(r.text, `The report of Mrs ${w.person} is filed.`, 'the first form alone takes the name and leaves the title');
    // A person whose one form stands with a title: written without it, rule 1 knows the name by the form's bare words.
    const titled = await mask('Dr Quillon Marsh wrote.', deps([nameOf('Dr Quillon Marsh', 'PERSON')], 4), signal());
    assert.deepEqual(titled.dictionary.forms.map((f) => f.form), ['Dr Quillon Marsh']);
    const bare = await one({ texts: [titled.masked], forms: findable(titled.dictionary.forms) }, 'Quillon Marsh signs.', []);
    assert.equal(bare.text, `${tagsOf(titled.masked)[0]} signs.`, 'the form without its title');
    // An organization's form from two letters; a person's at any length.
    const short = await mask('Vy signed; the Qx board met.', deps([nameOf('Vy', 'PERSON'), nameOf('Qx', 'ORGANIZATION')], 6), signal());
    const s = await one({ texts: [short.masked], forms: findable(short.dictionary.forms) }, 'Vy and Qx agree.', []);
    assert.equal(tagsOf(s.text).length, 2, s.text);
});

test('@lesson a part a hyphen joins to a person\'s name, after it and before it, is decided as a reading\'s part, outside the name\'s tag: kept where the source shows it, else masked as a name of its own -- each occurrence of the tag comes back as written; a dash is no hyphen', async () => {
    const w = await world();
    const PART = /\[PERSON_[0-9a-f]{16}\]/u.source;
    const after = await one(w.source, 'Elspeth Varrow-Quint signed.', []);
    assert.match(after.text, new RegExp(`^${PART}-${PART} signed\\.$`, 'u'));
    assert.equal(tagsOf(after.text)[0], w.person);
    assert.equal(rehydrate(after.result, after.text), 'Elspeth Varrow-Quint signed.');
    const before = await one(w.source, 'Quint-Elspeth Varrow signed.', []);
    assert.equal(tagsOf(before.text)[1], w.person);
    assert.equal(rehydrate(before.result, before.text), 'Quint-Elspeth Varrow signed.');
    // A part the source shows in clear stays.
    const shown: DerivedSource = { texts: [...w.source.texts, 'The Quint archive was opened.'], forms: w.source.forms };
    assert.equal((await one(shown, 'Elspeth Varrow-Quint signed.', [])).text, `${w.person}-Quint signed.`);
    // A tag already there, extended by a hyphen: the part outside it, the extended occurrence given back whole and the tag alone, in the same
    // write, as its first form alone; taken under the tag, the part would come back from no form of the write.
    const kept = await maskDerived(w.source, [{ text: `${w.person}-Menvor signed; Menvor-${w.person} read it.` }, { text: `${w.person} approved.` }], deps([]), signal());
    const out = kept.derived.map((d) => (d as { masked: string }).masked);
    assert.equal(rehydrate(kept, out[0] as string), 'Elspeth Varrow-Menvor signed; Menvor-Elspeth Varrow read it.');
    assert.equal(rehydrate(kept, out[1] as string), 'Elspeth Varrow approved.');
    assert.ok(!kept.dictionary.forms.some((f) => f.form?.includes('Menvor') === true && `[PERSON_${f.id}]` === w.person), 'no form of the tag holds the part');
    // A part is a whole word: "rd" of "3rd" no part, nor "b" of "b2"; the name written in lower case takes the words between.
    const slug = await one(w.source, 'see 3rd-quint-elspeth varrow-b2 now', []);
    assert.match(slug.text, new RegExp(`^see 3rd-${PART}-${PART}-b2 now$`, 'u'));
    assert.equal(rehydrate(slug.result, slug.text), 'see 3rd-quint-elspeth varrow-b2 now');
    // The run ends before a part a digit follows: the name's part before it is decided alone, masked here, never taken with that piece of a
    // word as one stretch that holds no name and stays as written, the name's part in clear with it.
    const glued = await one(w.source, 'see elspeth varrow-quint-b2 now', []);
    assert.match(glued.text, new RegExp(`^see ${PART}-${PART}-b2 now$`, 'u'));
    assert.equal(rehydrate(glued.result, glued.text), 'see elspeth varrow-quint-b2 now');
    const gluedCapital = await one(w.source, 'Elspeth Varrow-Quint-B2 signed.', []);
    assert.match(gluedCapital.text, new RegExp(`^${PART}-${PART}-B2 signed\\.$`, 'u'));
    const dash = await one(w.source, 'Elspeth Varrow—the chair—signed.', []);
    assert.equal(dash.text, `${w.person}—the chair—signed.`);
    // A word in lower case joined by a hyphen -- a prefix, a suffix -- is no part of the name: it stays, and is no form of the write.
    const affixed = await maskDerived(w.source, [{ text: `An ${w.person}-led review; a pro-${w.person} faction.` }, { text: 'An Elspeth Varrow-led review.' }], deps([]), signal());
    assert.deepEqual(affixed.derived.map((d) => (d as { masked: string }).masked), [`An ${w.person}-led review; a pro-${w.person} faction.`, `An ${w.person}-led review.`]);
    assert.ok(!affixed.dictionary.forms.some((f) => f.form?.includes('-led') === true), 'no form of the person with the suffix');
    // The same affixes in title case, or opening a sentence: no part of the name either.
    const titled = await maskDerived(w.source, [{ text: 'An Elspeth Varrow-Led Review.' }, { text: 'Pro-Elspeth Varrow campaigners gathered.' }], deps([]), signal());
    assert.deepEqual(titled.derived.map((d) => (d as { masked: string }).masked), [`An ${w.person}-Led Review.`, `Pro-${w.person} campaigners gathered.`]);
    // A name written in lower case takes its other part in lower case; a script with no capitals takes its part as it is.
    const lower = await one(w.source, 'elspeth varrow-quint signed.', []);
    assert.match(lower.text, new RegExp(`^${PART}-${PART} signed\\.$`, 'u'));
    assert.equal(rehydrate(lower.result, lower.text), 'elspeth varrow-quint signed.');
    const caseless = await mask('גלבוז טרנץ signed.', deps([nameOf('גלבוז טרנץ', 'PERSON')], 6), signal());
    const joined = await one({ texts: [caseless.masked], forms: findable(caseless.dictionary.forms) }, 'גלבוז טרנץ-ורדי signed.', []);
    assert.match(joined.text, new RegExp(`^${PART}-${PART} signed\\.$`, 'u'));
    assert.equal(tagsOf(joined.text)[0], tagsOf(caseless.masked)[0]);
    // A capitalised name joined to a part of a script with no capitals: that part is a part too.
    const mixed = await one(w.source, 'Elspeth Varrow-ורדי signed.', []);
    assert.equal(rehydrate(mixed.result, mixed.text), 'Elspeth Varrow-ורדי signed.');
    assert.equal(tagsOf(mixed.text).length, 2);
});

test('@lesson rule 1, a form two identities of the source share takes a tag of its own: neither\'s, the same at each occurrence, given back as the first form the text shows; a form one identity alone has keeps its tag', async () => {
    const a = '[ORGANIZATION_aaaaaaaaaaaaaaaa]';
    const b = '[ORGANIZATION_bbbbbbbbbbbbbbbb]';
    const source: DerivedSource = { texts: [`${a} and ${b} met.`], forms: [{ id: 'aaaaaaaaaaaaaaaa', form: 'Board of Quarrington' }, { id: 'aaaaaaaaaaaaaaaa', form: 'the Board' },
        { id: 'bbbbbbbbbbbbbbbb', form: 'Board of Velmont' }, { id: 'bbbbbbbbbbbbbbbb', form: 'the Board' }] };
    const r = await one(source, 'the Board approved it; later the Board of Velmont and the Board met.', []);
    const tags = tagsOf(r.text);
    assert.equal(tags.length, 3, r.text);
    assert.equal(tags[1], b, 'a form one identity alone has');
    assert.equal(tags[0], tags[2]);
    assert.match(tags[0] as string, /^\[ORGANIZATION_[0-9a-f]{16}\]$/u);
    assert.ok(tags[0] !== a && tags[0] !== b, r.text);
    assert.equal(rehydrate(r.result, r.text), 'the Board approved it; later the Board of Velmont and the Board met.');
    assert.equal(r.counts.sharedForms, 2, 'the stretches a shared form\'s tag masks');
    // A person's form with a title and the same words without it, two identities: the bare words their own tag, the titled form its own.
    const dr = '[PERSON_cccccccccccccccc]';
    const plain = '[PERSON_dddddddddddddddd]';
    const persons: DerivedSource = { texts: [`${dr} and ${plain} signed.`], forms: [{ id: 'cccccccccccccccc', form: 'Dr. Ilse Varrow' }, { id: 'dddddddddddddddd', form: 'Ilse Varrow' }] };
    const p = await one(persons, 'Dr. Ilse Varrow wrote; Ilse Varrow replied.', []);
    const ptags = tagsOf(p.text);
    assert.equal(ptags[0], dr);
    assert.ok(ptags[1] !== dr && ptags[1] !== plain && /^\[PERSON_/u.test(ptags[1] as string), p.text);
    assert.equal(rehydrate(p.result, p.text), 'Dr. Ilse Varrow wrote; Ilse Varrow replied.');
    // Where the form is one identity's own canonical writing, the shared form still takes neither's tag.
    const board = identify(TEST_KEYS, 'ORGANIZATION', canonicalName('the Board', 'ORGANIZATION')).id;
    const own: DerivedSource = { texts: [`[ORGANIZATION_${board}] and ${b} met.`], forms: [{ id: board, form: 'the Board' }, { id: 'bbbbbbbbbbbbbbbb', form: 'the Board' }] };
    const o = await one(own, 'the Board met.', []);
    assert.ok(!o.text.includes(board) && !o.text.includes('bbbbbbbbbbbbbbbb') && /^\[ORGANIZATION_[0-9a-f]{16}\] met\.$/u.test(o.text), o.text);
});

/** Two bodies of the source that share the form "the Board". */
const BOARDS: DerivedSource = { texts: ['[ORGANIZATION_aaaaaaaaaaaaaaaa] and [ORGANIZATION_bbbbbbbbbbbbbbbb] met.'], forms: [
    { id: 'aaaaaaaaaaaaaaaa', form: 'Board of Quarrington' }, { id: 'aaaaaaaaaaaaaaaa', form: 'the Board' },
    { id: 'bbbbbbbbbbbbbbbb', form: 'Board of Velmont' }, { id: 'bbbbbbbbbbbbbbbb', form: 'the Board' }] };

test('@lesson a source that is itself a derived write keeps the tag it gave a form two identities share: the same ambiguous form under the same tag, a name of neither body', async () => {
    const first = await one(BOARDS, 'the Board approved; Board of Velmont replied.', []);
    const [shared, velmont] = tagsOf(first.text);
    assert.equal(velmont, '[ORGANIZATION_bbbbbbbbbbbbbbbb]');
    assert.ok(shared !== '[ORGANIZATION_aaaaaaaaaaaaaaaa]' && shared !== velmont, first.text);
    // The first write's masked text, its dictionary and the write it names are the next write's source, masked under a namespace of its own:
    // there the form is the shared tag's and both bodies'.
    const next = await maskDerived({ texts: [first.text], forms: [...findable(first.result.dictionary.forms), ...BOARDS.forms] }, [{ text: 'the Board met.' }], deps([], 5), signal());
    assert.notEqual(next.namespace, first.result.namespace);
    const second = { text: (next.derived[0] as { masked: string }).masked, counts: next.counts, result: next };
    assert.equal(second.text, `${shared} met.`);
    assert.equal(second.counts.sharedForms, 1);
    assert.ok(!second.text.includes('aaaaaaaaaaaaaaaa') && !second.text.includes('bbbbbbbbbbbbbbbb'), second.text);
    assert.equal(rehydrate(second.result, second.text), 'the Board met.');
});

test('@lesson a derived source keeps the tag it gave a shared form whichever of the form\'s identities it lists first: an identifier\'s or a person\'s before the body\'s, the same tag in the next write', async () => {
    const a = 'aaaaaaaaaaaaaaaa';
    // A body and an identifier share "QBW2041", a body and a person "Velmont": the first write tags the identifier or the person before the
    // shared form, and its dictionary lists that identity's form first.
    for (const [source, other, form, first, next] of [
        [{ texts: [`[ORGANIZATION_${a}] filed [IDENTIFIER_eeeeeeeeeeeeeeee].`], forms: [{ id: a, form: 'Board of Quarrington' }, { id: a, form: 'QBW2041' },
            { id: 'eeeeeeeeeeeeeeee', form: 'QBW2041' }] }, 'eeeeeeeeeeeeeeee', 'QBW2041', '[IDENTIFIER_eeeeeeeeeeeeeeee] filed; QBW2041 approved.', 'QBW2041 met.'],
        [{ texts: [`[ORGANIZATION_${a}] hired [PERSON_dddddddddddddddd].`], forms: [{ id: a, form: 'Velmont' }, { id: 'dddddddddddddddd', form: 'Velmont' },
            { id: 'dddddddddddddddd', form: 'Ivo Velmont' }] }, 'dddddddddddddddd', 'Velmont', '[PERSON_dddddddddddddddd] arrived; Velmont approved.', 'Velmont met.'],
    ] as const) {
        const w1 = await one(source, first, []);
        const shared = tagsOf(w1.text)[1] as string;
        assert.ok(!shared.includes(a) && !shared.includes(other), w1.text);
        assert.equal(w1.result.dictionary.forms.find((f) => f.form === form)?.id, other);
        const w2 = await maskDerived({ texts: [w1.text], forms: findable(w1.result.dictionary.forms) }, [{ text: next }], deps([], 5), signal());
        assert.equal((w2.derived[0] as { masked: string }).masked, next.replace(form, shared));
        assert.equal(w2.counts.sharedForms, 1);
    }
});

test('@lesson a tag gives back the first form the text shows: two spellings of one form two identities share both come back as the first, as a name\'s two spellings do, a piece of the name and a writing of it the model reads before it', async () => {
    const r = await one(BOARDS, 'the Board approved; THE BOARD met.', []);
    const [first, second] = tagsOf(r.text);
    assert.equal(first, second, r.text);
    assert.equal(rehydrate(r.result, r.text), 'the Board approved; the Board met.');
    // The control: one spelling comes back as written.
    const same = await one(BOARDS, 'the Board approved; the Board met.', []);
    assert.equal(rehydrate(same.result, same.text), 'the Board approved; the Board met.');
    // A name one identity alone has, written twice otherwise: its tag gives back the first writing too.
    const w = await world();
    const name = await one(w.source, 'Elspeth Varrow signed; ELSPETH VARROW countersigned.', []);
    assert.equal(name.text, `${w.person} signed; ${w.person} countersigned.`);
    assert.equal(rehydrate(name.result, name.text), 'Elspeth Varrow signed; Elspeth Varrow countersigned.');
    // A piece of the name the model reads before the name itself: the piece, the first the text shows; after it, the name.
    const piece = await one(w.source, 'Varrow signed; Elspeth Varrow countersigned.', [nameOf('Varrow', 'PERSON')]);
    assert.equal(piece.text, `${w.person} signed; ${w.person} countersigned.`);
    assert.equal(rehydrate(piece.result, piece.text), 'Varrow signed; Varrow countersigned.');
    const after = await one(w.source, 'Elspeth Varrow signed; Varrow countersigned.', [nameOf('Varrow', 'PERSON')]);
    assert.equal(rehydrate(after.result, after.text), 'Elspeth Varrow signed; Elspeth Varrow countersigned.');
    // A body's name written otherwise, which rule 1 does not find and the model reads as the same identity, before the name: that writing.
    const doc = await mask('Contract signed with Brennick Foundry Ltd at the quay.', deps([nameOf('Brennick Foundry Ltd', 'ORGANIZATION')], 7), signal());
    const limited = await one({ texts: [doc.masked], forms: findable(doc.dictionary.forms) }, 'Brennick Foundry Limited filed; Brennick Foundry Ltd paid.',
        [nameOf('Brennick Foundry Limited', 'ORGANIZATION')]);
    const tags = tagsOf(limited.text);
    assert.ok(tags.length === 2 && tags[0] === tags[1] && tags[0] === tagsOf(doc.masked)[0], limited.text);
    assert.equal(rehydrate(limited.result, limited.text), 'Brennick Foundry Limited filed; Brennick Foundry Limited paid.');
});

test('@lesson a veto holds against a derived text\'s joins: a source form its page\'s coreference joined to a person before the veto, and a piece of her name, keep their own identity', async () => {
    // A source page masked before the veto: "Merton" joined to Alice Merton by its page's coreference, a form of her identity.
    const src = await mask('Alice Merton met Merton.', deps([nameOf('Alice Merton', 'PERSON'), nameOf('Merton', 'PERSON')], 5), signal());
    const alice = tagsOf(src.masked)[0] as string;
    assert.deepEqual(tagsOf(src.masked), [alice, alice], 'the control: one tag in the source');
    const [a, b] = [identify(TEST_KEYS, 'PERSON', 'alice merton').id, identify(TEST_KEYS, 'PERSON', 'merton').id];
    const vetoes = { pairs: [a < b ? [a, b] as const : [b, a] as const], past: false };
    const merton = `[PERSON_${b}]`;
    const derivedOf = async (source: DerivedSource, text: string, given?: typeof vetoes) =>
        ((await maskDerived(source, [{ text }], { ...deps([nameOf('Merton', 'PERSON')]), ...(given === undefined ? {} : { vetoes: given }) }, signal())).derived[0] as { masked: string }).masked;
    // Rule 1: the form "Merton" of her identity takes her tag; with the veto, its own.
    const joined = { texts: [src.masked], forms: findable(src.dictionary.forms) };
    assert.deepEqual([await derivedOf(joined, 'Merton signed.', vetoes), await derivedOf(joined, 'Merton signed.')], [`${merton} signed.`, `${alice} signed.`]);
    // The pieces' rule: a source of her full name alone, "Merton" a piece of it; with the veto, its own.
    const full = await mask('Alice Merton signed.', deps([nameOf('Alice Merton', 'PERSON')], 5), signal());
    const pieces = { texts: [full.masked], forms: findable(full.dictionary.forms) };
    assert.deepEqual([await derivedOf(pieces, 'Merton approves.', vetoes), await derivedOf(pieces, 'Merton approves.')], [`${merton} approves.`, `${alice} approves.`]);
});

test('@lesson a full name takes a person\'s tag by its pieces only holding her surname, the last word of the name her tag stands for: two persons\' full names a span holds take no one tag, in one write or across writes, whichever the text names first', async () => {
    // @lesson -- red with each piece's owner given alone: a span the NER read over two persons' names, each name a piece of it, gives both
    // its tag, in one write, or one in each of two writes, which a later write then reads as two forms of one identity.
    const span = 'Ivara Neld Osten Vark';
    const source = await mask(`${span} signed.`, deps([nameOf(span, 'PERSON')], 5), signal());
    const from: DerivedSource = { texts: [source.masked], forms: findable(source.dictionary.forms) };
    const spanTag = tagsOf(source.masked)[0] as string;
    const own = (form: string) => `[PERSON_${identify(TEST_KEYS, 'PERSON', canonicalName(form, 'PERSON')).id}]`;
    const both = [nameOf('Ivara Neld', 'PERSON'), nameOf('Osten Vark', 'PERSON')];
    // "Osten Vark" holds the span's last word and takes its tag; "Ivara Neld" holds no such word and is a name of its own.
    const each = (text: string) => text.replace('Ivara Neld', own('Ivara Neld')).replace('Osten Vark', spanTag);
    for (const text of ['Ivara Neld met Osten Vark.', 'Osten Vark met Ivara Neld.']) {
        const out = await one(from, text, both);
        assert.equal(out.text, each(text), text);
        assert.equal(out.counts.pieces, 1, text);
    }
    // Two writes from the one source, each naming one of them, then a write that reads the source and both.
    const first = await one(from, 'Ivara Neld chairs the board.', [both[0]!]);
    const second = await one(from, 'Osten Vark pays the fee.', [both[1]!]);
    assert.deepEqual([first.text, second.text], [`${own('Ivara Neld')} chairs the board.`, `${spanTag} pays the fee.`]);
    const after: DerivedSource = { texts: [source.masked, first.text, second.text], forms: [...findable(source.dictionary.forms), ...findable(first.result.dictionary.forms), ...findable(second.result.dictionary.forms)] };
    for (const text of ['Ivara Neld met Osten Vark.', 'Osten Vark met Ivara Neld.']) assert.equal((await one(after, text, both)).text, each(text), `after two writes: ${text}`);
    // Writes whose sources hold other forms of hers: one, the initial and surname the page's coreference linked to her name; a later write
    // reads it and a derived write of the other.
    const five = 'Ivara Brix Neld Osten Vark';
    const bare = await mask(`${five} signed.`, deps([nameOf(five, 'PERSON')], 5), signal());
    const linked = await mask(`${five} signed. I. Vark paid.`, deps([nameOf(five, 'PERSON'), nameOf('I. Vark', 'PERSON')], 5), signal());
    const fiveTag = tagsOf(bare.masked)[0] as string;
    assert.deepEqual(tagsOf(linked.masked), [fiveTag, fiveTag], 'the control: the initial and surname linked to her name');
    const three = nameOf('Brix Neld Osten', 'PERSON');
    const fromBare = await one({ texts: [bare.masked], forms: findable(bare.dictionary.forms) }, 'Brix Neld Osten chairs the board.', [three]);
    const fromLinked = await one({ texts: [linked.masked], forms: findable(linked.dictionary.forms) }, 'Brix Neld Osten chairs the board.', [three]);
    assert.deepEqual([fromBare.text, fromLinked.text], [`${own('Brix Neld Osten')} chairs the board.`, `${own('Brix Neld Osten')} chairs the board.`]);
    const later: DerivedSource = { texts: [linked.masked, fromBare.text], forms: [...findable(linked.dictionary.forms), ...findable(fromBare.result.dictionary.forms)] };
    for (const text of ['Brix Neld Osten met I. Vark.', 'I. Vark met Brix Neld Osten.']) {
        const out = await one(later, text, [three, nameOf('I. Vark', 'PERSON')]);
        assert.equal(out.text, text.replace('Brix Neld Osten', own('Brix Neld Osten')).replace('I. Vark', fiveTag), `later: ${text}`);
    }
    // Her surname with another word of hers takes her tag; three of her words without it, a name of its own.
    assert.equal((await one(from, 'Ivara Vark signed.', [nameOf('Ivara Vark', 'PERSON')])).text, `${spanTag} signed.`);
    assert.equal((await one(from, 'Ivara Neld Osten signed.', [nameOf('Ivara Neld Osten', 'PERSON')])).text, `${own('Ivara Neld Osten')} signed.`);
    // One of them a part of a reading past a name rule 1 keeps: weighed as a reading.
    const kalo = await mask(`${span} and Kalo Mine signed.`, deps([nameOf(span, 'PERSON'), nameOf('Kalo Mine', 'PERSON')], 5), signal());
    const kaloTag = tagsOf(kalo.masked)[1] as string;
    for (const text of ['Kalo Mine Ivara Neld met Osten Vark.', 'Osten Vark met Kalo Mine Ivara Neld.']) {
        const out = await one({ texts: [kalo.masked], forms: findable(kalo.dictionary.forms) }, text, [nameOf('Kalo Mine Ivara Neld', 'PERSON'), both[1]!]);
        assert.equal(out.text, each(text.replace('Kalo Mine', kaloTag)), text);
    }
    // One person's name of three words: two names of two of them, each holding her surname, take her tag. Her other word twice: its own.
    const rona = await mask('Ivara Rona Neld signed.', deps([nameOf('Ivara Rona Neld', 'PERSON')], 5), signal());
    const ronaTag = tagsOf(rona.masked)[0] as string;
    const sub = await one({ texts: [rona.masked], forms: findable(rona.dictionary.forms) }, 'Ivara Neld met Rona Neld.', [nameOf('Ivara Neld', 'PERSON'), nameOf('Rona Neld', 'PERSON')]);
    assert.equal(sub.text, `${ronaTag} met ${ronaTag}.`);
    const pair = await mask('Ivara Neld signed.', deps([nameOf('Ivara Neld', 'PERSON')], 5), signal());
    const twice = await one({ texts: [pair.masked], forms: findable(pair.dictionary.forms) }, 'Neld Ivara met Ivara Ivara.', [nameOf('Neld Ivara', 'PERSON'), nameOf('Ivara Ivara', 'PERSON')]);
    assert.equal(twice.text, `${tagsOf(pair.masked)[0]} met ${own('Ivara Ivara')}.`);
});

test('@lesson her surname is read on the name her tag stands for, found by its id among her forms in any order and read as the canonical reads it; a source that holds no such name gives no full name her tag by its pieces', async () => {
    // @lesson -- red with her surname read on another of her forms, on the form as written, or on its first word: her source lists first a
    // form of hers that ends with another word, and writes her name "Vark, Ivara Neld Osten", her surname first.
    const own = (form: string) => `[PERSON_${identify(TEST_KEYS, 'PERSON', canonicalName(form, 'PERSON')).id}]`;
    for (const written of ['Ivara Neld Osten Vark', 'Vark, Ivara Neld Osten']) {
        const id = identify(TEST_KEYS, 'PERSON', canonicalName(written, 'PERSON')).id;
        const tag = `[PERSON_${id}]`;
        for (const forms of [['Neld Osten', written], [written, 'Neld Osten']]) {
            const source: DerivedSource = { texts: [`${tag} signed.`], forms: forms.map((form) => ({ id, form })) };
            const why = `${written}: ${forms.join(', ')}`;
            assert.equal((await one(source, 'Ivara Vark signed.', [nameOf('Ivara Vark', 'PERSON')])).text, `${tag} signed.`, why);
            assert.equal((await one(source, 'Ivara Osten signed.', [nameOf('Ivara Osten', 'PERSON')])).text, `${own('Ivara Osten')} signed.`, why);
            assert.equal((await one(source, 'Vark Ivara signed.', [nameOf('Vark Ivara', 'PERSON')])).text, `${tag} signed.`, why);
        }
    }
    // Her generational suffix is no surname, nor a title or a suffix a word of a name of one word; a form of hers that names nothing is passed.
    const jr = 'Ivara Neld Osten Vark Jr';
    const jrId = identify(TEST_KEYS, 'PERSON', canonicalName(jr, 'PERSON')).id;
    const jrSource: DerivedSource = { texts: [`[PERSON_${jrId}] signed.`], forms: [{ id: jrId, form: '’s' }, { id: jrId, form: jr }] };
    let read: Awaited<ReturnType<typeof one>> | undefined;
    await assert.doesNotReject(async () => { read = await one(jrSource, 'Osten Vark signed.', [nameOf('Osten Vark', 'PERSON')]); });
    assert.equal(read!.text, `[PERSON_${jrId}] signed.`);
    for (const short of ['Neld Jr', 'Dr Neld']) assert.equal((await one(jrSource, `${short} signed.`, [nameOf(short, 'PERSON')])).text, `[PERSON_${jrId}] signed.`, short);
    // The cost: a span that holds a word after her name reads that word as her surname, and her name written without it is its own.
    const kc = await mask('Ivara Vark KC signed.', deps([nameOf('Ivara Vark KC', 'PERSON')], 5), signal());
    assert.equal((await one({ texts: [kc.masked], forms: findable(kc.dictionary.forms) }, 'Ivara Vark signed.', [nameOf('Ivara Vark', 'PERSON')])).text, `${own('Ivara Vark')} signed.`);
    // A source whose forms of her are no name her tag stands for: her surname unknown, no full name takes her tag by its pieces.
    const id = '1111111111111111';
    const source: DerivedSource = { texts: [`[PERSON_${id}] signed.`], forms: [{ id, form: 'Ivara Neld Osten Vark' }] };
    assert.equal((await one(source, 'Ivara Vark signed.', [nameOf('Ivara Vark', 'PERSON')])).text, `${own('Ivara Vark')} signed.`);
    assert.equal((await one(source, 'Neld signed.', [nameOf('Neld', 'PERSON')])).text, `[PERSON_${id}] signed.`, 'a name of one word, a piece of hers, no full name');
});

test('@lesson the pieces\' rule, before rule 2: a reading that is a piece of a person\'s name takes that person\'s tag; one two persons share, a tag of its own; a title or an initial is no piece', async () => {
    const w = await world();
    // The source tags "Elspeth Varrow" and shows the surname "Varrow" nowhere alone; the model reads "Varrow" as a person.
    const piece = await one(w.source, 'Varrow approves.', [nameOf('Varrow', 'PERSON')]);
    assert.equal(piece.text, `${w.person} approves.`);
    assert.equal(piece.counts.pieces, 1);
    // Before rule 2: the source shows "Varrow" in clear elsewhere (as a street), and the piece still takes her tag.
    const street: DerivedSource = { texts: [...w.source.texts, 'The depot is on Varrow Lane.'], forms: w.source.forms };
    assert.equal((await one(street, 'Varrow approves.', [nameOf('Varrow', 'PERSON')])).text, `${w.person} approves.`);
    // Read as a place, a piece is a piece all the same: the declared cost, a place that shares a person's surname takes the person's tag.
    assert.equal((await one(w.source, 'They met in Varrow.', [nameOf('Varrow', 'LOCATION')])).text, `They met in ${w.person}.`);
    // A given name two persons share: masked, under a tag of its own, never either's.
    const two = await mask('Elspeth Varrow met Elspeth Quarry.', deps([nameOf('Elspeth Varrow', 'PERSON'), nameOf('Elspeth Quarry', 'PERSON')], 5), signal());
    const shared = await one({ texts: [two.masked], forms: findable(two.dictionary.forms) }, 'Elspeth called.', [nameOf('Elspeth', 'PERSON')]);
    const persons = tagsOf(two.masked);
    assert.equal(tagsOf(shared.text).length, 1);
    assert.ok(!persons.includes(tagsOf(shared.text)[0] as string), shared.text);
    assert.deepEqual([shared.counts.sharedPieces, shared.counts.pieces], [1, 0]);
    // Beside one of the two persons' tags, whose full name the model reads there: minted under its own writing all the same.
    const beside = await one({ texts: [two.masked], forms: findable(two.dictionary.forms) }, `${persons[0]} said that Elspeth called.`, [nameOf('Elspeth Varrow', 'PERSON'), nameOf('Elspeth', 'PERSON')]);
    const besideTags = tagsOf(beside.text);
    assert.equal(besideTags.length, 2, beside.text);
    assert.ok(!persons.includes(besideTags[1] as string), beside.text);
    assert.deepEqual(beside.result.identities.map((i) => i.canonical), ['elspeth']);
    // A common first name two persons share, which the coreference ties to the full name read beside it: the link undone, its own writing's.
    const twoMarys = await mask('Mary Varrow met Mary Quarry.', deps([nameOf('Mary Varrow', 'PERSON'), nameOf('Mary Quarry', 'PERSON')], 5), signal());
    const marys = tagsOf(twoMarys.masked);
    const besideMary = await one({ texts: [twoMarys.masked], forms: findable(twoMarys.dictionary.forms) }, `${marys[0]} said that Mary called.`, [nameOf('Mary Varrow', 'PERSON'), nameOf('Mary', 'PERSON')]);
    assert.ok(!marys.includes(tagsOf(besideMary.text)[1] as string), besideMary.text);
    assert.deepEqual(besideMary.result.identities.map((i) => i.canonical), ['mary']);
    // Read with a possessive as a place, while the registry -- or the vote of its other readings -- types the given name a person: answered,
    // under the canonical its saved type is keyed by.
    const known = new Map<string, NameType>([[identify(TEST_KEYS, 'PERSON', 'elspeth').id, 'PERSON']]);
    const possessive = await one({ texts: [two.masked], forms: findable(two.dictionary.forms) }, "Elspeth's office called.", [nameOf("Elspeth's", 'LOCATION')], known);
    assert.match(possessive.text, /^\[PERSON_[0-9a-f]{16}\] office called\.$/u);
    // The same beside one of the two persons' tags: under the canonical its saved type is keyed by -- never the one its writing has under
    // the type it was read as.
    const besideHer = await one({ texts: [two.masked], forms: findable(two.dictionary.forms) }, `${persons[0]} said that Elspeth's office called.`,
        [nameOf('Elspeth Varrow', 'PERSON'), nameOf("Elspeth's", 'LOCATION')], known);
    const besideHerTags = tagsOf(besideHer.text);
    assert.equal(besideHerTags.length, 2, besideHer.text);
    assert.ok(!persons.includes(besideHerTags[1] as string) && /^\[PERSON_/u.test(besideHerTags[1] as string), besideHer.text);
    const voted = await one({ texts: [two.masked], forms: findable(two.dictionary.forms) }, "Elspeth called. Elspeth's office replied.", [nameOf("Elspeth's", 'LOCATION'), nameOf('Elspeth', 'PERSON')]);
    assert.equal(tagsOf(voted.text).length, 2, voted.text);
    // A third person's full name the derived text writes: the shared given name beside it, no common first name, is read as a surname
    // and keeps its own identity, as at the ingest.
    const third = await one({ texts: [two.masked], forms: findable(two.dictionary.forms) }, 'Elspeth Tannock called; Elspeth said yes.', [nameOf('Elspeth Tannock', 'PERSON'), nameOf('Elspeth', 'PERSON')]);
    assert.deepEqual(third.result.identities.map((i) => i.canonical), ['elspeth tannock', 'elspeth']);
    assert.equal(new Set(tagsOf(third.text)).size, 2, third.text);
    // A title, an initial: no piece of anyone. Read as a person, they are rule 3's.
    const initial = await one(w.source, 'E. signed.', [nameOf('E.', 'PERSON')]);
    assert.equal(initial.counts.pieces, 0);
    const title = await one(w.source, 'Mrs approves.', [nameOf('Mrs', 'PERSON')]);
    assert.equal(title.counts.pieces, 0);
});

test('@lesson rule 2 keeps what the source shows written the same, spaces aside, between word borders; another case, a part of a word, a broken form are not shown', async () => {
    const w = await world();
    const kept = await one(w.source, 'Invite civil   society.', [nameOf('civil   society', 'PERSON')]);
    assert.deepEqual([kept.text, kept.counts.sourceClear], ['Invite civil   society.', 1]);
    for (const [read, why] of [['Civil Society', 'another case'], ['annua', 'a part of a word'], ['Quarrington Board', 'a part of a broken form']] as const) {
        const r = await one(w.source, `Invite ${read} today.`, [nameOf(read, 'ORGANIZATION')]);
        assert.equal(r.counts.sourceClear, 0, why);
        assert.ok(!outside(r.text).includes(read), `${why}: ${r.text}`);
    }
    // A combining mark is part of its word: a source that writes "Renée" decomposed does not show "Rene".
    const decomposed: DerivedSource = { texts: [...w.source.texts, 'Minutes by Rene\u0301e.'], forms: w.source.forms };
    assert.equal((await one(decomposed, 'Rene signs.', [nameOf('Rene', 'PERSON')])).counts.sourceClear, 0);
    // A letter beyond the BMP is part of its word too: a source that writes "\u{10400}Ilsa" does not show "Ilsa" (read unit by unit, half a pair
    // is no letter, and the word next to it would be shown).
    const astral: DerivedSource = { texts: [...w.source.texts, 'Minutes by \u{10400}Ilsa.'], forms: w.source.forms };
    assert.equal((await one(astral, 'Ilsa signs.', [nameOf('Ilsa', 'PERSON')])).counts.sourceClear, 0);
    // What the source shows only on the two sides of a tag is not shown; nor is a stretch holding the mark a tag stands as.
    const sides: DerivedSource = { texts: [...w.source.texts, `Ilsa ${w.person} Corrow`], forms: w.source.forms };
    for (const text of ['Ilsa Corrow attended.', 'Ilsa \u0000 Corrow attended.']) {
        const read = text.slice(0, text.indexOf(' attended'));
        const r = await one(sides, text, [nameOf(read, 'PERSON')]);
        assert.ok(!outside(r.text).includes('Corrow'), JSON.stringify(r.text));
    }
});

test('@lesson rule 3: a name takes its project\'s tag, the one a write of the project gives the same canonical; a Tier 3 value a tag of the derived write\'s own namespace', async () => {
    const w = await world();
    const r = await one(w.source, 'Tobias Quellmore paid $1,999.00.', [nameOf('Tobias Quellmore', 'PERSON')]);
    const project = await mask('Tobias Quellmore wrote.', deps([nameOf('Tobias Quellmore', 'PERSON')], 3), signal());
    assert.ok(r.text.includes(tagsOf(project.masked)[0] as string), 'the project\'s tag of the name');
    const amount = tagsOf(r.text).find((t) => t.startsWith('[AMOUNT_')) as string;
    assert.equal(amount, `[AMOUNT_${r.result.namespace}_1]`);
    assert.notEqual(r.result.namespace, parseTags(w.amount)[0] && (parseTags(w.amount)[0] as { namespace: string }).namespace);
    assert.deepEqual(r.result.dictionary.tier3, [{ type: 'AMOUNT', counter: 1, value: '$1,999.00' }]);
});

test('@lesson the tags already there: kept, identical, where the source shows them or the registry knows a name\'s identity; any other is invented, written REDACTED, as REDACTED written before stays', async () => {
    const w = await world();
    const known = '[ORGANIZATION_0123456789abcdef]';
    const card = '[CARD_*4242]';
    const shownCard: DerivedSource = { texts: [...w.source.texts, `Paid by ${card}.`], forms: w.source.forms };
    const text = `${w.person}, ${known}, ${card}, [AMOUNT_00000000000000aa_1], [PERSON_PENDING_1] and ${w.amount}.`;
    const r = await one(shownCard, text, [], new Map([['0123456789abcdef', 'ORGANIZATION']]));
    assert.equal(r.text, `${w.person}, ${known}, ${card}, ${REDACTED}, ${REDACTED} and ${w.amount}.`);
    assert.deepEqual([r.counts.kept, r.counts.invented], [4, 2]);
    // The registry knows the id as a person's: the same id under another type is no tag of the project.
    const retyped = await one(w.source, '[LOCATION_0123456789abcdef] hosted it.', [], new Map([['0123456789abcdef', 'PERSON']]));
    assert.equal(retyped.text, `${REDACTED} hosted it.`);
    // The registry knows a name's identity: kept; an EMAIL tag of an id the registry knows is no name's, and the source does not show it.
    const email = '[EMAIL_0123456789abcdef]';
    assert.equal((await one(w.source, `${email} wrote.`, [], new Map([['0123456789abcdef', 'PERSON']]))).text, `${REDACTED} wrote.`);
    // REDACTED written before stays REDACTED, read by the model as anything: never a tag inside brackets.
    const again = await one(w.source, `${REDACTED} approved it.`, [{ surface: 'REDACTED', category: 'username' }]);
    assert.equal(again.text, `${REDACTED} approved it.`);
    assert.equal(again.counts.redacted, 1);
});

// @lesson -- red with a Tier 3 value redacted past 1,024 bytes as a name is (pipeline/mask.ts, planMask): its tag gone, counted in the
// answer the core reads.
test('@lesson a derived text\'s Tier 3 value past 1,024 bytes keeps its tag, the write\'s value, uncounted; a name of that length redacted, counted', async () => {
    const w = await world();
    const words = (n: number) => Array.from({ length: n }, (_, i) => `Wordsworth${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}`).join(' ');
    const address = `12 ${words(84)} Road`;
    assert.equal(Buffer.byteLength(address), 1099);
    const a = await one(w.source, `Paid at ${address} today.`, [{ surface: address, category: 'address', score: 0.95 }]);
    assert.deepEqual([a.text.replaceAll(a.result.namespace, 'NS'), a.result.counts.redactedLarge], ['Paid at [ADDRESS_NS_1] today.', 0]);
    assert.deepEqual(a.result.dictionary.tier3.map((v) => v.value), [address], 'the write\'s value, which the codec holds too_long');
    // A part of a reading rule 1's names cut: a street past 1,024 bytes between two, its own tag.
    const street = `${words(84)} Road`;
    const read = [{ surface: `Elspeth Varrow, ${street}, Quarrington Board of Works`, category: 'address' as const, score: 0.95 }];
    const part = await one(w.source, `Deliver to ${w.person}, ${street}, ${w.board}.`, read);
    assert.deepEqual([part.text.replaceAll(part.result.namespace, 'NS'), part.result.counts.redactedLarge], [`Deliver to ${w.person}, [ADDRESS_NS_1], ${w.board}.`, 0]);
    const name = `Quillon ${words(84)}`;
    const n = await one(w.source, `Paid ${name} today.`, [nameOf(name, 'ORGANIZATION')]);
    assert.deepEqual([n.text, n.result.counts.redactedLarge], [`Paid ${REDACTED} today.`, 1], 'the control: a name past a value\'s bytes');
});

test('@lesson rule 0: what the model reads and what the masking writes are the same bytes under two maps of Tier 3 values to the same tags', async () => {
    // Two documents of one shape, whose amounts and address differ: under one namespace, the same tags; their forms the same.
    const make = (amount: string, address: string) => `Elspeth Varrow paid ${amount} for ${address}; born 2 May 1961.`;
    const reads = [nameOf('Elspeth Varrow', 'PERSON'), { surface: '12 Rookery Lane, Kettlewell', category: 'address' as const, score: 0.95 }, { surface: '7 Haver Street, Dunmere', category: 'address' as const, score: 0.95 },
        { surface: '2 May 1961', category: 'dob' as const, score: 0.95 }];
    const a = await mask(make('$1,250.75', '12 Rookery Lane, Kettlewell'), deps(reads, 7), signal());
    const b = await mask(make('£98,000.00', '7 Haver Street, Dunmere'), deps(reads, 7), signal());
    assert.equal(a.masked, b.masked, 'the same tags');
    assert.notDeepEqual(a.dictionary.tier3, b.dictionary.tier3, 'other values behind them');
    const derived: DerivedText[] = [{ text: `The fee of ${tagsOf(a.masked)[1]} for ${tagsOf(a.masked)[2]} is due; total liabilities follow.` }, { identifiers: ['fee_amount', 'property'] }];
    const runs = [];
    for (const doc of [a, b]) {
        const d = deps([{ surface: 'total liabilities', category: 'amount', score: 0.95 }]);
        // The whole masked document is the context too: the model reads its Tier 3 tags as their placeholders, as the derived text's.
        const r = await maskDerived({ texts: [doc.masked], forms: findable(doc.dictionary.forms), context: doc.masked }, derived, d, signal());
        runs.push({ out: JSON.stringify({ derived: r.derived, anchors: r.anchors, dictionary: r.dictionary, namespace: r.namespace }), read: JSON.stringify(d.ner.calls) });
    }
    assert.equal(runs[0]?.read, runs[1]?.read, 'the model reads the same bytes');
    assert.equal(runs[0]?.out, runs[1]?.out, 'the masking writes the same bytes');
    assert.ok((runs[0]?.read ?? '').includes(PLACEHOLDERS.AMOUNT) && (runs[0]?.read ?? '').includes(PLACEHOLDERS.ADDRESS), 'each Tier 3 tag read as its placeholder');
    assert.ok((runs[0]?.read ?? '').includes(`Elspeth Varrow paid ${PLACEHOLDERS.AMOUNT} for ${PLACEHOLDERS.ADDRESS}; born ${PLACEHOLDERS.DOB}.`), 'the context\'s too');
});

// @lesson -- red with an identifier's words read again alone (pipeline/mask.ts, identifiersAsWords): a camel case's capitals taken for a
// name's run, the model asked a call more for nothing a writer named.
test('@lesson identifiers are read as words in a masking of their own, no run of theirs read again alone, and hold masked material where they hold a name the source tagged, a value, or a tag', async () => {
    const w = await world();
    assert.equal(wordsOfIdentifier('GlenmarrowFreightSupply'), 'Glenmarrow Freight Supply');
    assert.equal(wordsOfIdentifier('elspeth_varrow_fee2024'), 'elspeth varrow fee 2024');
    const d = deps([nameOf('Tobias Quellmore', 'PERSON'), { surface: 'amount', category: 'amount', score: 0.95 }, { surface: 'fee 2024', category: 'amount', score: 0.95 }]);
    const names = ['ElspethVarrowFee', 'QUARRINGTON_BOARD_OF_WORKS', 'tobias_quellmore', 'invoice_total', 'amount', 'fee2024', `${w.person}_role`, 'CivilSociety'];
    const r = await maskDerived(w.source, [{ identifiers: names }, { text: 'Glenmarrow Freight Ltd signs.' }], d, signal());
    const held = (r.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked);
    assert.deepEqual(held, [true, true, true, false, false, true, true, false]);
    // Read in their own masking: the prose's request holds none of the identifiers' words.
    assert.equal(d.ner.calls.length, 2);
    assert.ok(!(d.ner.calls[0]?.texts.join(' ') ?? '').includes('invoice total') && (d.ner.calls[1]?.texts.join(' ') ?? '').includes('invoice total'));
    assert.equal((r.derived[1] as { masked: string }).masked, `${w.freight} signs.`);
    // Their capitals are their writing's: no run of them is read again alone (pipeline/alone.ts), one call for them all.
    const capitals = deps([nameOf('Glenmarrow', 'ORGANIZATION')]);
    await maskDerived(w.source, [{ identifiers: ['GlenmarrowFreightSupply'] }], capitals, signal());
    assert.equal(capitals.ner.calls.length, 1);
    // An amount in number words is a value: the identifier holds masked material.
    const words = await maskDerived(w.source, [{ identifiers: ['fee_five_thousand'] }], deps([{ surface: 'five thousand', category: 'amount', score: 0.95 }]), signal());
    assert.deepEqual((words.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [true]);
    // The identifiers' masking weighs on nothing of the prose's: a name the prose reads as a person keeps a person's tag, though an
    // identifier reads the same name as an organization.
    const prose = nerDouble({ names: [nameOf('Quillon', 'PERSON')] });
    const ids = nerDouble({ names: [nameOf('Quillon', 'ORGANIZATION')] });
    let call = 0;
    const twoWays: NerPort = { identity: prose.identity, maxChars: prose.maxChars, detect: (texts, s) => { call += 1; return (call === 1 ? prose : ids).detect(texts, s); } };
    const typed = await maskDerived(w.source, [{ text: 'Quillon approved the type.' }, { identifiers: ['QuillonReport'] }], { ...deps([]), ner: twoWays }, signal());
    assert.match((typed.derived[0] as { masked: string }).masked, /^\[PERSON_[0-9a-f]{16}\] approved the type\.$/u);
    assert.deepEqual(typed.identities.map((i) => i.type), ['PERSON']);
});

test('@lesson every boundary an identifier\'s words name parts them wherever it falls, next to another or not: rule 1 finds the name the source covers in it whatever the model reads', async () => {
    // The source covers one person, written "Zelra"; the model reads nothing.
    const zelra: DerivedSource = { texts: ['[PERSON_1111111111111111] County'], forms: [{ id: '1111111111111111', form: 'Zelra' }] };
    const heldOf = async (names: readonly string[]) => ((await maskDerived(zelra, [{ identifiers: names }], deps([]), signal())).derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> })
        .identifiers.map((i) => i.holdsMasked);
    // A digit between two words is two boundaries: a pattern that takes both characters of the first takes the digit the second needs, and the
    // name after it goes unfound.
    assert.deepEqual(await heldOf(['account1zelra', 'account2zelra3fee']), [true, true]);
    // The controls: a separator, a digit first, a capital, two digits.
    assert.deepEqual(await heldOf(['account_1_zelra', '1zelra', 'account1Zelra', 'account12zelra']), [true, true, true, true]);
    // Each boundary the words name, alone and next to another: a lower-case letter and a capital, an acronym and the capital that opens a word,
    // a letter and a digit either way, each separator; a letter's combining mark its own.
    for (const [name, words] of [
        ['accountZelra', 'account Zelra'], ['ACCTZelra', 'ACCT Zelra'], ['zelra7', 'zelra 7'], ['7zelra', '7 zelra'], ['fee2zelra', 'fee 2 zelra'],
        ['fee2Zelra', 'fee 2 Zelra'], ['2zelra7', '2 zelra 7'], ['ACCT2Zelra', 'ACCT 2 Zelra'], ['feeZelraACCT', 'fee Zelra ACCT'],
        ['fee_zelra', 'fee zelra'], ['fee-zelra', 'fee zelra'], ['fee.zelra', 'fee zelra'], ['fee:zelra', 'fee zelra'], ['fee/zelra', 'fee zelra'],
        ['fee\\zelra', 'fee zelra'], ['fee__zelra', 'fee zelra'], ['cafe\u0301Zelra', 'cafe\u0301 Zelra'], ['cafe\u03012zelra', 'cafe\u0301 2 zelra'],
    ] as const) {
        assert.equal(wordsOfIdentifier(name), words, name);
        assert.deepEqual(await heldOf([name]), [true], name);
    }
    // A name written with no boundary inside a word is no form of it: declared (the header).
    assert.deepEqual(await heldOf(['accountzelra', 'zelrafee']), [false, false]);
    // The flag says what an identifier holds, never whether its bytes moved -- an identifier is never rewritten: a tag the source shows, or
    // REDACTED, is masked material though it would come back as written, and a type that holds any is the core's to refuse.
    assert.deepEqual(await heldOf(['[PERSON_1111111111111111]_role', `${REDACTED}_fee`, 'invoice_total']), [true, true, false]);
});

test('@lesson a form whose own word holds a boundary of case or of a letter and a digit is found inside an identifier, which parts that word as it parts its own: written as the form, in camel case, in snake case', async () => {
    // The source covers a person written "DeVorn", an organization "QuarnTech" and one "Area51 Holdings"; the model reads nothing.
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] met [ORGANIZATION_2222222222222222] and [ORGANIZATION_3333333333333333].'],
        forms: [{ id: '1111111111111111', form: 'DeVorn' }, { id: '2222222222222222', form: 'QuarnTech' }, { id: '3333333333333333', form: 'Area51 Holdings' }] };
    const names = ['DeVorn', 'deVornRole', 'devorn_role', 'QuarnTech', 'quarnTechId', 'quarntech_id', 'Area51Holdings', 'area51_holdings', 'area51holdings_x'];
    // An identifier parts "DeVorn" into "De Vorn", where the form's word is one: the form parted the same way is found there (unparted, an
    // identifier written as the form would hold no masked material).
    const r = await maskDerived(source, [{ identifiers: names }, { text: 'DeVorn met QuarnTech and Area51 Holdings.' }], deps([]), signal());
    assert.deepEqual((r.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), names.map(() => true));
    // The prose reads the forms as they are written, never as an identifier writes them.
    assert.equal((r.derived[1] as { masked: string }).masked, '[PERSON_1111111111111111] met [ORGANIZATION_2222222222222222] and [ORGANIZATION_3333333333333333].');
    // A word that only begins like a parted form's is no form of it.
    const other = await maskDerived(source, [{ identifiers: ['DeVornet', 'area5_holdings', 'quarn_technician'] }], deps([]), signal());
    assert.deepEqual((other.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [false, false, false]);
    // A form parted is never another form's shadow in prose: "Mx. Zelra" parted is "Mx Zelra", which the person's other form is as written.
    const titled: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Mx. Zelra' }, { id: '1111111111111111', form: 'Mx Zelra' }] };
    assert.equal(((await maskDerived(titled, [{ text: 'Mx Zelra signed.' }], deps([]), signal())).derived[0] as { masked: string }).masked, '[PERSON_1111111111111111] signed.');
});

test('@lesson a form whose word holds an apostrophe, or whose words an ampersand joins, is found inside an identifier as an identifier writes it: parted at the apostrophe, joined by nothing or by "and"', async () => {
    // The source covers persons written "O'Varra" and "D'Zelra Ostrand" and an organization "Quint & Harlow"; the model reads nothing. Parted at
    // the boundaries alone, none would be found in an identifier written as a convention writes it.
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] met [PERSON_4444444444444444] at [ORGANIZATION_2222222222222222].'],
        forms: [{ id: '1111111111111111', form: "O'Varra" }, { id: '4444444444444444', form: 'D\u2019Zelra Ostrand' }, { id: '2222222222222222', form: 'Quint & Harlow' }] };
    const names = ['oVarraFee', 'o_varra_fee', 'OVarra', "o'varra_fee", 'ovarra_fee', 'dZelraOstrand', 'd_zelra_ostrand_role', 'quintHarlowId', 'quint_harlow_id', 'quint_and_harlow', 'QuintAndHarlow'];
    const r = await maskDerived(source, [{ identifiers: names }, { text: "O'Varra met D\u2019Zelra Ostrand at Quint & Harlow." }], deps([]), signal());
    assert.deepEqual((r.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), names.map(() => true));
    // The prose reads the forms as they are written, never as an identifier writes them.
    assert.equal((r.derived[1] as { masked: string }).masked, '[PERSON_1111111111111111] met [PERSON_4444444444444444] at [ORGANIZATION_2222222222222222].');
    // Another word in the place of the apostrophe's side or of the ampersand, or the words in another order: no form.
    const other = await maskDerived(source, [{ identifiers: ['go_varra_fee', 'quint_or_harlow', 'harlow_quint', 'ostrand_d_zelra'] }], deps([]), signal());
    assert.deepEqual((other.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [false, false, false, false]);
});

test('@lesson the derived write: a namespace of its own; its dictionary the Tier 3 values rule 3 masked and the surfaces of each identity its texts tag, its own writings first, as many as its tag stands there; the identities rule 3 masked proposed alone; its stamp the rules\' and the placeholders\'', async () => {
    const w = await world();
    const r = await maskDerived(w.source, [{ text: 'ELSPETH VARROW owes $5,000.00 to Tobias Quellmore.' }, { text: `${w.freight} and ${w.amount}, by ${w.person}.` }], deps([nameOf('Tobias Quellmore', 'PERSON')]), signal());
    const masked = r.derived.map((d) => (d as { masked: string }).masked);
    const tobias = tagsOf(masked[0] as string)[2] as string;
    assert.deepEqual(r.anchors, [w.person, tobias, w.freight]);
    assert.match(r.namespace, /^[0-9a-f]{16}$/);
    assert.equal(r.namespace, '09'.repeat(8), 'minted from the call\'s randomness');
    assert.deepEqual(r.dictionary.tier3, [{ type: 'AMOUNT', counter: 1, value: '$5,000.00' }]);
    const formsOf = (tag: string) => r.dictionary.forms.filter((f) => `[PERSON_${f.id}]` === tag || `[ORGANIZATION_${f.id}]` === tag).map((f) => f.form);
    assert.deepEqual(formsOf(w.person), ['ELSPETH VARROW', 'Elspeth Varrow'], 'its own writing, then the source\'s: her tag stands twice');
    assert.deepEqual(formsOf(w.freight), ['Glenmarrow Freight Ltd'], 'a tag kept as written: the source\'s forms');
    assert.deepEqual(formsOf(tobias), ['Tobias Quellmore']);
    // Her tag standing once, her own writing alone: the source's forms past its standings stay in the source's write.
    const once = await maskDerived(w.source, [{ text: 'ELSPETH VARROW owes $5,000.00 to Tobias Quellmore.' }], deps([nameOf('Tobias Quellmore', 'PERSON')]), signal());
    assert.deepEqual(once.dictionary.forms.filter((f) => `[PERSON_${f.id}]` === w.person).map((f) => f.form), ['ELSPETH VARROW']);
    assert.deepEqual(r.identities.map((i) => `[${i.type}_${i.id}]`), [tobias], 'the names the source tagged are the project\'s already');
    assert.equal(r.identities[0]?.canonical, 'tobias quellmore');
    assert.deepEqual(r.maskedBy.derived, DERIVED_STAMP);
    assert.equal(r.maskedBy.derived.rules, 'derived/10', 'raised with what the rules mask');
    assert.equal(r.maskedBy.pipeline, (await mask('x', deps([]), signal())).maskedBy.pipeline);
});

// @lesson -- red with a model's value of rule 3 masked under a tag minted for it, or REDACTED (derived.ts, masking): an answer names a
// person the user's data does not hold under a tag no write holds, or not at all; and red with a computation's handle read as an invented
// tag (segmentOf).
test('@lesson a model\'s masking (a request\'s): a value rule 3 would mint that is no data of the user\'s stays as written and counted, never an identity; a name the registry knows tagged, a Tier 3 value `held` its tag; the request\'s handles kept, another\'s REDACTED; a write\'s masking mints the values and reads no handle', async () => {
    const w = await world();
    const results = '0123456789abcdef';
    const text = `Tobias Quellmore wrote to Elspeth Varrow of [RESULT_${results}_2], not [RESULT_${'f'.repeat(16)}_1], for $5,000.00.`;
    const reads = [nameOf('Tobias Quellmore', 'PERSON'), nameOf('Elspeth Varrow', 'PERSON')];
    const answer = await maskDerived(w.source, [{ text }], deps(reads), signal(), { results, held: () => null });
    assert.equal((answer.derived[0] as { masked: string }).masked, `Tobias Quellmore wrote to ${w.person} of [RESULT_${results}_2], not ${REDACTED}, for $5,000.00.`);
    assert.deepEqual([answer.counts.asWritten, answer.counts.handles, answer.identities, answer.faults[0]], [2, 1, [], { handles: [`[RESULT_${'f'.repeat(16)}_1]`], tags: [], forms: 0 }]);
    // The user's data: the registry knows him -- his tag, rule 3's --; the amount `held` -- the tag it gives, a source's.
    const tobias = `[PERSON_${identify(TEST_KEYS, 'PERSON', canonicalName('Tobias Quellmore', 'PERSON')).id}]`;
    const held = `[AMOUNT_${'a'.repeat(16)}_3]`;
    const known = await maskDerived(w.source, [{ text }], deps(reads, 9, new Map([[tobias.slice(8, 24), 'PERSON']])), signal(),
        { results, held: (type, written) => (type === 'AMOUNT' && written === '$5,000.00' ? held : null) });
    assert.equal((known.derived[0] as { masked: string }).masked, `${tobias} wrote to ${w.person} of [RESULT_${results}_2], not ${REDACTED}, for ${held}.`);
    assert.equal(known.counts.asWritten, 0);
    // The control: a write's masking, no request, mints him and the amount and keeps no handle.
    const written = await maskDerived(w.source, [{ text }], deps(reads), signal());
    const minted = (written.derived[0] as { masked: string }).masked;
    assert.ok(minted.startsWith(`${tobias} wrote to ${w.person} of ${REDACTED}, not ${REDACTED}, for [AMOUNT_`), minted);
    assert.deepEqual([written.counts.asWritten, written.identities.map((i) => `[${i.type}_${i.id}]`)], [0, [tobias]]);
});

test('@lesson two derived texts a reading crosses are read again, each alone: no tag stands for a value read across two of them', async () => {
    const w = await world();
    // The double reads "Harwood" and "Quint" across the blank line between the two texts as one person; alone, "Harwood" alone.
    const d = deps([{ surface: 'Harwood\n\nQuint', category: 'person' }, nameOf('Harwood', 'PERSON')]);
    const r = await maskDerived(w.source, [{ text: 'Signed by Harwood' }, { text: 'Quint signs.' }], d, signal());
    assert.equal(r.counts.alone, 2);
    const out = r.derived.map((x) => (x as { masked: string }).masked);
    assert.match(out[0] as string, /^Signed by \[PERSON_[0-9a-f]{16}\]$/u);
    assert.equal(out[1], 'Quint signs.', 'read alone, nothing in it is a value');
    assert.deepEqual(d.ner.calls.map((c) => c.texts.length), [1, 1, 1], 'the two together, then each alone');
});

test('@lesson the context: a stretch of the source the model reads before the derived texts, decoded as they are, its Tier 3 tags their placeholders; its readings decide nothing and none of it is written; a text a reading crosses into from it is read again alone, without it', async () => {
    const w = await world();
    // The context names the board and the fee by their tags, and a person in clear that no derived text writes.
    const context = `Notice was sent to the ${w.board} about the fee of ${w.amount}. Tobias Quellmore attended.`;
    const source: DerivedSource = { texts: [...w.source.texts, `Minutes. ${context} Closed.`], forms: w.source.forms, context };
    const d = deps([nameOf('Tobias Quellmore', 'PERSON'), nameOf('Odran Pellew', 'PERSON')]);
    const r = await maskDerived(source, [{ text: 'Odran Pellew chairs; the fee stands.' }, { identifiers: ['fee_total'] }], d, signal());
    // The model read the context first, decoded -- the board's first form, the amount's placeholder --, then the derived text: one masking.
    assert.equal(d.ner.calls[0]?.texts.join(''), `Notice was sent to the Quarrington Board of Works about the fee of ${PLACEHOLDERS.AMOUNT}. Tobias Quellmore attended.\n\nOdran Pellew chairs; the fee stands.`);
    // Its readings decide nothing: the person only it holds is no identity and no tag; the derived text's own name is rule 3's.
    assert.match((r.derived[0] as { masked: string }).masked, /^\[PERSON_[0-9a-f]{16}\] chairs; the fee stands\.$/u);
    assert.deepEqual(r.identities.map((i) => i.canonical), ['odran pellew']);
    assert.ok(!JSON.stringify(r).includes('Notice') && !JSON.stringify(r).includes('Quellmore'), 'none of it written');
    // The identifiers are read in a masking of their own, without it.
    assert.equal(d.ner.calls.length, 2);
    assert.equal(d.ner.calls[1]?.texts.join(''), 'fee total');
    // A reading across the blank line from the context into the first text: that text read again alone, without the context.
    const ending = 'The rota was kept by Harwood';
    const crossed = deps([{ surface: 'Harwood\n\nQuint', category: 'person' }, nameOf('Quint', 'PERSON')]);
    const c = await maskDerived({ texts: [...w.source.texts, ending], forms: w.source.forms, context: ending }, [{ text: 'Quint signs.' }], crossed, signal());
    assert.equal(c.counts.alone, 1);
    assert.match((c.derived[0] as { masked: string }).masked, /^\[PERSON_[0-9a-f]{16}\] signs\.$/u);
    assert.deepEqual(crossed.ner.calls.map((x) => x.texts.join('')), [`${ending}\n\nQuint signs.`, 'Quint signs.'], 'with the context, then alone without it');
    // A reading from the context across an empty first text into the second: every text it reaches is read again alone.
    const past = deps([{ surface: 'Harwood\n\n\n\nOdran Pellew', category: 'person' }, nameOf('Odran Pellew', 'PERSON')]);
    const p = await maskDerived({ texts: [...w.source.texts, ending], forms: w.source.forms, context: ending }, [{ text: '' }, { text: 'Odran Pellew signs.' }], past, signal());
    assert.match((p.derived[1] as { masked: string }).masked, /^\[PERSON_[0-9a-f]{16}\] signs\.$/u);
    assert.equal(p.counts.alone, 2);
    // A context cut in UTF-16 units inside a pair: read in whole code points, the half left out.
    const astral = `Opening remarks \u{1F4C4} and the agenda.`;
    const half = astral.slice(0, astral.indexOf('\u{1F4C4}') + 1);
    const h = deps([]);
    await maskDerived({ texts: [...w.source.texts, astral], forms: w.source.forms, context: half }, [{ text: 'The agenda stands.' }], h, signal());
    assert.equal(h.ner.calls[0]?.texts.join(''), 'Opening remarks \n\nThe agenda stands.');
    // Cut at its start inside a pair: the half before left out too.
    const tail = astral.slice(astral.indexOf('\u{1F4C4}') + 1);
    const t = deps([]);
    await maskDerived({ texts: [...w.source.texts, astral], forms: w.source.forms, context: tail }, [{ text: 'The agenda stands.' }], t, signal());
    assert.equal(t.ner.calls[0]?.texts.join(''), ' and the agenda.\n\nThe agenda stands.');
    // No context: the derived texts alone.
    const none = deps([]);
    await maskDerived(w.source, [{ text: 'Odran Pellew chairs.' }], none, signal());
    assert.equal(none.ner.calls[0]?.texts.join(''), 'Odran Pellew chairs.');
});

test('@lesson nothing a derived text writes is deleted: each part a reading leaves past or between the stretches it keeps is decided on its own -- kept where the source shows it, else masked as a value of its reading\'s type and given back by the derived write\'s dictionary, sealed and opened again; a part of no letter or digit stays as written; the separators stay; the source\'s tags in their order', async () => {
    const w = await world();
    const ANY = /\[[A-Z]+_[0-9a-f]{16}(?:_[0-9]+)?\]/u.source;
    // After a stretch kept: the source shows the part, it stays; it does not, it is masked and comes back.
    const shownAfter = `${w.person} signs for ${w.freight}.`;
    assert.equal((await one(w.source, shownAfter, [{ surface: 'Elspeth Varrow signs for Glenmarrow Freight Ltd', category: 'organization', score: 0.95 }])).text, shownAfter);
    const after = await one(w.source, `${w.freight} Tobias Quellmore signed.`, [{ surface: 'Glenmarrow Freight Ltd Tobias Quellmore', category: 'organization', score: 0.95 }]);
    assert.match(after.text, new RegExp(`^${ANY.replace('[A-Z]+', 'ORGANIZATION')} ${ANY.replace('[A-Z]+', 'ORGANIZATION')} signed\\.$`, 'u'));
    assert.equal(tagsOf(after.text)[0], w.freight);
    assert.ok(!outside(after.text).includes('Quellmore'), after.text);
    assert.equal(rehydrate(after.result, after.text), 'Glenmarrow Freight Ltd Tobias Quellmore signed.');
    // Between two: a street the source never showed, read with the name and the board around it as one address -- masked, its separators kept,
    // never two tags written as one; the same street the source shows, punctuated otherwise there, stays.
    const reads = [{ surface: 'Elspeth Varrow, 14 Wexcombe Road, Quarrington Board of Works', category: 'address' as const, score: 0.95 }];
    const street = await one(w.source, `Deliver to ${w.person}, 14 Wexcombe Road, ${w.board}.`, reads);
    assert.match(street.text, new RegExp(`^Deliver to ${ANY}, ${ANY}, ${ANY}\\.$`, 'u'));
    assert.deepEqual([tagsOf(street.text)[0], tagsOf(street.text)[2]], [w.person, w.board]);
    assert.match(tagsOf(street.text)[1] as string, /^\[ADDRESS_[0-9a-f]{16}_1\]$/u, 'a Tier 3 part, a value of the derived write\'s own namespace');
    assert.equal(rehydrate(street.result, street.text), 'Deliver to Elspeth Varrow, 14 Wexcombe Road, Quarrington Board of Works.');
    const shownStreet: DerivedSource = { texts: [...w.source.texts, 'The depot is at 14 Wexcombe Road near the board'], forms: w.source.forms };
    assert.equal((await one(shownStreet, `Deliver to ${w.person}, 14 Wexcombe Road, ${w.board}.`, reads)).text, `Deliver to ${w.person}, 14 Wexcombe Road, ${w.board}.`);
    // Between two, a name read inside one organization: masked, never in clear, and given back.
    const inside = await one(w.source, 'Elspeth Varrow and Quellmore of Glenmarrow Freight Ltd signed.', [{ surface: 'Elspeth Varrow and Quellmore of Glenmarrow Freight Ltd', category: 'organization', score: 0.95 }]);
    assert.ok(!outside(inside.text).includes('Quellmore'), inside.text);
    assert.equal(rehydrate(inside.result, inside.text), 'Elspeth Varrow and Quellmore of Glenmarrow Freight Ltd signed.');
    // A part's name takes the canonical and the type the masker gives it anywhere else: one the registry knows, a person, read inside an
    // organization's reading, keeps the person's identity and type.
    const quellmore = identify(TEST_KEYS, 'PERSON', 'quellmore').id;
    const known = await one(w.source, `${w.freight} Quellmore signed.`, [{ surface: 'Glenmarrow Freight Ltd Quellmore', category: 'organization', score: 0.95 }], new Map([[quellmore, 'PERSON']]));
    assert.equal(known.text, `${w.freight} [PERSON_${quellmore}] signed.`);
    // A part decided whole: a source that shows each of its words apart has not shown them together.
    const apart: DerivedSource = { texts: [...w.source.texts, 'The rota of Tobias, and the Quellmore archive.'], forms: w.source.forms };
    const whole = await one(apart, `${w.freight} Tobias Quellmore signed.`, [{ surface: 'Glenmarrow Freight Ltd Tobias Quellmore', category: 'organization', score: 0.95 }]);
    assert.ok(!outside(whole.text).includes('Tobias') && !outside(whole.text).includes('Quellmore'), whole.text);
    // A part of no letter or digit stays as written: the full stop a reading takes after a tag.
    const stop = await one(w.source, `Signed by ${w.person}.`, [{ surface: 'Elspeth Varrow.', category: 'person', score: 0.95 }]);
    assert.equal(stop.text, `Signed by ${w.person}.`);
    // The source's tags stay, in their order, whatever the parts beside them: those the derived text wrote, those rule 1 found.
    const sourceTags = new Set(w.source.texts.flatMap(tagsOf));
    const inOrder = (r: { readonly text: string }) => tagsOf(r.text).filter((t) => sourceTags.has(t));
    assert.deepEqual([inOrder(after), inOrder(street), inOrder(inside), inOrder(whole), inOrder(stop)],
        [[w.freight], [w.person, w.board], [w.person, w.freight], [w.freight], [w.person]]);
    assert.equal(street.counts.masked, 1);
    assert.equal(stop.counts.masked + stop.counts.sourceClear, 0);
});

test('@lesson a part is a value of its reading only where the masker keeps such a piece of a reading that lost: a card\'s, a card by its last four digits; a name\'s with no letter, a number\'s or a phone\'s with no digit, as written; a possessive after a stretch kept, the name\'s', async () => {
    const tag = '[PERSON_1111111111111111]';
    const source: DerivedSource = { texts: [`${tag} signed.`], forms: [{ id: '1111111111111111', form: 'Zelra' }] };
    // A card's part is a card, its last four digits: never an identifier's value.
    const card = await one(source, `${tag} 4111 1111 1111 1111 paid`, [{ surface: 'Zelra 4111 1111 1111 1111', category: 'card', score: 0.95 }]);
    assert.equal(card.text, `${tag} [CARD_*1111] paid`);
    // A phone's part with no digit stays as written: keyed by no number, every such word of every write would be one phone. The number
    // before the name is a phone's part from the "+" its key reads, as a piece's at the ingest: the identity of the number written whole.
    const phone = await one(source, `+1 555 0100 ${tag} ext`, [{ surface: '+1 555 0100 Zelra ext', category: 'phone', score: 0.95 }]);
    assert.match(phone.text, /^\[PHONE_[0-9a-f]{16}\] \[PERSON_1111111111111111\] ext$/u);
    assert.deepEqual(phone.result.identities.map((i) => [i.type, i.canonical]), [['PHONE', '+15550100']]);
    const whole = await one(source, 'Call +1 555 0100 today', [{ surface: '+1 555 0100', category: 'phone', score: 0.95 }]);
    assert.equal(tagsOf(whole.text)[0], tagsOf(phone.text)[0]);
    // However long the run of signs between its "+" and its digits: the part from its "+", one identity with the number written whole.
    for (const n of [7, 8, 100]) {
        const number = `+${'('.repeat(n)}1 555 0100`;
        const run = await one(source, `${number} ${tag} ext`, [{ surface: `${number} Zelra ext`, category: 'phone', score: 0.95 }]);
        assert.match(run.text, /^\[PHONE_[0-9a-f]{16}\] \[PERSON_1111111111111111\] ext$/u, `${n}`);
        assert.deepEqual(run.result.identities.map((i) => [i.type, i.canonical]), [['PHONE', '+15550100']]);
        assert.equal(tagsOf(run.text)[0], tagsOf(whole.text)[0]);
    }
    // A bracket opens no number its key reads: it stays as written beside the tag.
    const bracket = await one(source, `(555) 0100 ${tag} ext`, [{ surface: '(555) 0100 Zelra ext', category: 'phone', score: 0.95 }]);
    assert.match(bracket.text, /^\(\[PHONE_[0-9a-f]{16}\] \[PERSON_1111111111111111\] ext$/u);
    // A footnote's mark a reading holds after a value kept is no value of its own: it stays as written beside the tag.
    const ip: DerivedSource = { texts: ['Then [IDENTIFIER_5555555555555555] failed.'], forms: [{ id: '5555555555555555', form: '192.168.1.10' }] };
    const mark = await one(ip, 'Connect to [IDENTIFIER_5555555555555555]¹ now.', [{ surface: '192.168.1.10¹', category: 'ip_address', score: 0.95 }]);
    assert.equal(mark.text, 'Connect to [IDENTIFIER_5555555555555555]¹ now.');
    assert.deepEqual(mark.result.identities, []);
    // A value no rule reads, a phone: its part is the mark alone, no phone of its own.
    const tel: DerivedSource = { texts: ['Call [PHONE_6666666666666666] today.'], forms: [{ id: '6666666666666666', form: '+1 555 0100' }] };
    const phoneMark = await one(tel, 'Call [PHONE_6666666666666666]¹ now.', [{ surface: '+1 555 0100¹', category: 'phone', score: 0.95 }]);
    assert.equal(phoneMark.text, 'Call [PHONE_6666666666666666]¹ now.');
    assert.deepEqual(phoneMark.result.identities, []);
    // An address's reading too: its mark after a value kept is no address of its own, its words one.
    const office = await one(ip, 'Office 4 Harbour Row [IDENTIFIER_5555555555555555]¹ now.', [{ surface: '4 Harbour Row 192.168.1.10¹', category: 'address', score: 0.95 }]);
    assert.match(office.text, /^Office \[ADDRESS_[0-9a-f_]+\] \[IDENTIFIER_5555555555555555\]¹ now\.$/u);
    // So past a value no rule reads, the part the derived text's rules alone decide.
    const desk = await one(tel, 'Desk 4 Harbour Row [PHONE_6666666666666666]¹ now.', [{ surface: '4 Harbour Row +1 555 0100¹', category: 'address', score: 0.95 }]);
    assert.match(desk.text, /^Desk \[ADDRESS_[0-9a-f_]+\] \[PHONE_6666666666666666\]¹ now\.$/u);
    // A name's part with no letter, and an amount's with no digit -- a label's words --, stay as written.
    assert.equal((await one(source, `${tag} 12 Holdings`, [{ surface: 'Zelra 12', category: 'organization', score: 0.95 }])).text, `${tag} 12 Holdings`);
    assert.equal((await one(source, `${tag} fee payable`, [{ surface: 'Zelra fee payable', category: 'amount', score: 0.95 }])).text, `${tag} fee payable`);
    // A possessive after a stretch kept is the name's, where the source shows no "s": never a person named "s".
    for (const apostrophe of ["'", '\u2019']) {
        const possessive = await one(source, `${tag}${apostrophe}s report`, [{ surface: `Zelra${apostrophe}s`, category: 'person', score: 0.95 }]);
        assert.equal(possessive.text, `${tag}${apostrophe}s report`);
        assert.equal(possessive.result.identities.length, 0);
    }
    // The part after it is a part: an organization's name the source does not show, masked, proposed and given back.
    const bakery = await one(source, `${tag}'s Bakery opened.`, [{ surface: "Zelra's Bakery", category: 'organization', score: 0.95 }]);
    assert.match(bakery.text, /^\[PERSON_1111111111111111\]'s \[ORGANIZATION_[0-9a-f]{16}\] opened\.$/u);
    assert.deepEqual(bakery.result.identities.map((i) => [i.type, i.canonical]), [['ORGANIZATION', 'bakery']]);
    assert.equal(rehydrate(bakery.result, bakery.text), "Zelra's Bakery opened.");
});

test('@lesson a reading\'s part is decided by a reading\'s rules in their order: a piece of one person\'s name takes her tag wherever the source shows the word, one two persons share a tag of its own; a hyphen\'s part the same', async () => {
    const w = await world();
    // "Varrow" read with the organization before it: her surname, her tag, as a reading of it alone takes it -- and where the source shows
    // the word in clear as a street's, still hers: the pieces' rule comes before rule 2 (decided by rule 2 alone, the word inside a reading
    // would stand in clear, and be an organization of its own where the source does not show it).
    const reads = [{ surface: 'Glenmarrow Freight Ltd Varrow', category: 'organization' as const, score: 0.95 }];
    assert.equal((await one(w.source, `${w.freight} Varrow signed.`, reads)).text, `${w.freight} ${w.person} signed.`);
    const street: DerivedSource = { texts: [...w.source.texts, 'The depot is on Varrow Lane.'], forms: w.source.forms };
    const shown = await one(street, `${w.freight} Varrow signed.`, reads);
    assert.equal(shown.text, `${w.freight} ${w.person} signed.`);
    assert.deepEqual(shown.result.identities, []);
    // A hyphen's part that is another person's piece: hers.
    const two: DerivedSource = { texts: ['[PERSON_1111111111111111] and [PERSON_2222222222222222] signed.'], forms: [{ id: '1111111111111111', form: 'Zelra Menvor' }, { id: '2222222222222222', form: 'Quint Harlow' }] };
    assert.equal((await one(two, '[PERSON_1111111111111111]-Harlow signed.', [])).text, '[PERSON_1111111111111111]-[PERSON_2222222222222222] signed.');
    // A piece two persons share, as a part: a tag of its own, never either's, given back.
    const shared: DerivedSource = { texts: ['[PERSON_1111111111111111], [PERSON_2222222222222222] and [ORGANIZATION_3333333333333333].'],
        forms: [{ id: '1111111111111111', form: 'Ann Menvor' }, { id: '2222222222222222', form: 'Ann Quint' }, { id: '3333333333333333', form: 'Glenmarrow Board' }] };
    const ann = await one(shared, '[ORGANIZATION_3333333333333333] Ann signed.', [{ surface: 'Glenmarrow Board Ann', category: 'organization', score: 0.95 }]);
    assert.match(ann.text, /^\[ORGANIZATION_3333333333333333\] \[[A-Z]+_[0-9a-f]{16}\] signed\.$/u);
    assert.ok(!ann.text.includes('1111111111111111') && !ann.text.includes('2222222222222222'), ann.text);
    assert.equal(rehydrate(ann.result, ann.text), 'Glenmarrow Board Ann signed.');
});

test('@lesson a name\'s part made only of the lexicon\'s titles and generational suffixes stays as written beside its tag, no identity proposed; a particle, an initial, a legal form alone may be a name, and is masked as one where the source does not show it', async () => {
    // Masked as a name, a title would be one identity for every write that writes it ("dr", "jr").
    const person: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Zelra Menvor' }] };
    for (const [text, surface, out] of [
        ['Prof. Dr. Zelra Menvor signed.', 'Prof. Dr. Zelra Menvor', 'Prof. Dr. [PERSON_1111111111111111] signed.'],
        ['Sir Zelra Menvor signed.', 'Sir Zelra Menvor', 'Sir [PERSON_1111111111111111] signed.'],
        ['Zelra Menvor Jr. signed.', 'Zelra Menvor Jr.', '[PERSON_1111111111111111] Jr. signed.'],
    ] as const) {
        const r = await one(person, text, [{ surface, category: 'person', score: 0.95 }]);
        assert.equal(r.text, out, text);
        assert.deepEqual(r.result.identities, [], text);
    }
    // A given name or a surname spelled like a particle, initials, an organization written in initials, a company named like a legal form,
    // a legal form, a title the lexicon does not hold: each may be a name, and is masked as one, given back by the derived write's dictionary
    // (left as written, each would stand in clear where the source never shows it).
    const one2 = (form: string, type: 'PERSON' | 'ORGANIZATION'): DerivedSource => ({ texts: [`[${type}_1111111111111111] signed.`], forms: [{ id: '1111111111111111', form }] });
    for (const [source, text, surface, category, canonical] of [
        [one2('Quarnell', 'PERSON'), 'Ben Quarnell signed the lease.', 'Ben Quarnell', 'person', 'ben'],
        [one2('Odran', 'PERSON'), 'Odran Das signed the lease.', 'Odran Das', 'person', 'das'],
        [one2('Thessaly', 'PERSON'), 'Le Van Thessaly signed the lease.', 'Le Van Thessaly', 'person', 'le van'],
        [one2('Varrow', 'PERSON'), 'J. K. Varrow signed the lease.', 'J. K. Varrow', 'person', 'j k'],
        [one2('Menvor', 'PERSON'), 'E. Menvor signed the lease.', 'E. Menvor', 'person', 'e'],
        [one2('Menvor', 'PERSON'), 'von Menvor signed the lease.', 'von Menvor', 'person', 'von'],
        [one2('Menvor', 'PERSON'), 'Judge Menvor signed the lease.', 'Judge Menvor', 'person', 'judge'],
        [one2('Quintara', 'ORGANIZATION'), 'K&T Quintara filed the claim.', 'K&T Quintara', 'organization', 'k and t'],
        [one2('Quintara', 'ORGANIZATION'), 'SAS Quintara filed the claim.', 'SAS Quintara', 'organization', 'sas'],
        [one2('Quintara', 'ORGANIZATION'), 'Quintara Ltd filed the claim.', 'Quintara Ltd', 'organization', 'ltd'],
    ] as const) {
        const r = await one(source, text, [{ surface, category, score: 0.95 }]);
        const word = surface.split(' ').find((w) => !source.forms.some((f) => f.form === w)) as string;
        assert.ok(!outside(r.text).includes(word.replace(/\.$/u, '')), `${text} -> ${r.text}`);
        assert.deepEqual(r.result.identities.map((i) => i.canonical), [canonical], text);
        assert.equal(rehydrate(r.result, r.text), text);
    }
    // A word the source's own span held, its form never the word alone: masked, never in clear beside the tag.
    const held: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Odran Das' }, { id: '1111111111111111', form: 'Odran' }] };
    const reversed = await one(held, 'Das, Odran signed the lease.', [{ surface: 'Das, Odran', category: 'person', score: 0.95 }]);
    assert.match(reversed.text, /^\[PERSON_[0-9a-f]{16}\], \[PERSON_1111111111111111\] signed the lease\.$/u);
    // A name the registry knows keeps the identity it saved, a particle's spelling as any other.
    const ben = identify(TEST_KEYS, 'PERSON', 'ben').id;
    const known = await one(one2('Quarnell', 'PERSON'), 'Ben Quarnell signed the lease.', [{ surface: 'Ben Quarnell', category: 'person', score: 0.95 }], new Map([[ben, 'PERSON']]));
    assert.equal(known.text, `[PERSON_${ben}] [PERSON_1111111111111111] signed the lease.`);
    // A word that is a name of its own beside a title: the title stays, the name after it is decided.
    const org: DerivedSource = { texts: ['[ORGANIZATION_3333333333333333] filed.'], forms: [{ id: '3333333333333333', form: 'Quintara' }] };
    const named = await one(org, 'Quintara Holdings filed.', [{ surface: 'Quintara Holdings', category: 'organization', score: 0.95 }]);
    assert.match(named.text, /^\[ORGANIZATION_3333333333333333\] \[ORGANIZATION_[0-9a-f]{16}\] filed\.$/u);
    const titled = await one(person, 'Dr. Zelra Menvor and Bram signed.', [{ surface: 'Dr. Zelra Menvor and Bram', category: 'person', score: 0.95 }]);
    assert.match(titled.text, /^Dr\. \[PERSON_1111111111111111\] \[PERSON_[0-9a-f]{16}\] signed\.$/u);
});

test('@lesson a value read as one token that holds only names rule 1 found in it -- an e-mail, a domain -- is masked whole, as the ingest masks it: one identity, the value\'s, never its mailbox\'s or its top-level domain\'s', async () => {
    // The source covers an organization written "Quintara"; the model reads nothing, the masker's rules read the e-mail and the domain.
    const org: DerivedSource = { texts: ['[ORGANIZATION_3333333333333333] filed.'], forms: [{ id: '3333333333333333', form: 'Quintara' }] };
    const mail = await one(org, 'Write to info@quintara.com for the invoice.', []);
    assert.match(mail.text, /^Write to \[EMAIL_[0-9a-f]{16}\] for the invoice\.$/u);
    assert.deepEqual(mail.result.identities.map((i) => [i.type, i.canonical]), [['EMAIL', 'info@quintara.com']]);
    assert.equal(rehydrate(mail.result, mail.text), 'Write to info@quintara.com for the invoice.');
    // The ingest gives the same address the same identity (parted, "com" would be one identity for every address of every write).
    const ingest = await mask('Write to info@quintara.com for the invoice.', deps([]), signal());
    assert.equal(tagsOf(ingest.masked)[0], tagsOf(mail.text)[0]);
    const two = await one(org, 'Write to sales@quintara.com or info@quintara.org.', []);
    assert.deepEqual(two.result.identities.map((i) => i.canonical), ['sales@quintara.com', 'info@quintara.org']);
    const site = await one(org, 'See quintara.com/contact for the form.', []);
    assert.match(site.text, /^See \[DOMAIN_[0-9a-f]{16}\]\/contact for the form\.$/u);
    assert.deepEqual(site.result.identities.map((i) => [i.type, i.canonical]), [['DOMAIN', 'quintara.com']]);
    // Never the source's own value: an address the source tagged keeps its tag where the derived text writes it, though the source shows it in
    // clear elsewhere too (its masking missed it once) -- taken into a reading as a name inside it, rule 2 would leave it in clear.
    const tagged = await mask('Write to info@quintara.com today.', deps([]), signal());
    const own: DerivedSource = { texts: [tagged.masked, 'A copy went to info@quintara.com by mistake.'], forms: findable(tagged.dictionary.forms) };
    const again = await one(own, 'Write to info@quintara.com for the invoice.', []);
    assert.equal(again.text, `Write to ${tagsOf(tagged.masked)[0]} for the invoice.`);
});

test('@lesson an address a model composes around a tag: its top-level domain stays as written, no identity proposed for it, its mailbox a value of its own; a word of the source\'s names\' forms is no top-level domain', async () => {
    // Masked as a value of its own, "com" would be one identity for every address of every write. The masker's rules read the e-mail and the
    // domain; the model reads nothing.
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] works at [ORGANIZATION_3333333333333333].'],
        forms: [{ id: '3333333333333333', form: 'Quintara' }, { id: '1111111111111111', form: 'Odran de Quint' }] };
    const mail = await one(source, 'Write to info@[ORGANIZATION_3333333333333333].com today.', []);
    assert.match(mail.text, /^Write to \[EMAIL_[0-9a-f]{16}\]@\[ORGANIZATION_3333333333333333\]\.com today\.$/u);
    assert.deepEqual(mail.result.identities.map((i) => [i.type, i.canonical, i.partsOnly]), [['EMAIL', 'info', false]], 'a value, never read of its parts');
    assert.equal(rehydrate(mail.result, mail.text), 'Write to info@Quintara.com today.');
    const person = await one(source, 'Write to [PERSON_1111111111111111]@[ORGANIZATION_3333333333333333].com today.', []);
    assert.equal(person.text, 'Write to [PERSON_1111111111111111]@[ORGANIZATION_3333333333333333].com today.');
    assert.deepEqual(person.result.identities, []);
    const site = await one(source, 'See [ORGANIZATION_3333333333333333].com/contact today.', []);
    assert.equal(site.text, 'See [ORGANIZATION_3333333333333333].com/contact today.');
    assert.deepEqual(site.result.identities, []);
    // A source that tags an address of its own: its value's form holds "com", which is still no one's (asked of every form's words, the
    // top-level domain of any source with a tagged address would be masked again).
    const tagged: DerivedSource = { texts: ['[PERSON_1111111111111111] works at [ORGANIZATION_3333333333333333], [DOMAIN_5555555555555555].'],
        forms: [...source.forms, { id: '5555555555555555', form: 'quintara.com' }] };
    const again = await one(tagged, 'Write to info@[ORGANIZATION_3333333333333333].com today.', []);
    assert.match(again.text, /^Write to \[EMAIL_[0-9a-f]{16}\]@\[ORGANIZATION_3333333333333333\]\.com today\.$/u);
    assert.deepEqual(again.result.identities.map((i) => i.canonical), ['info']);
    // "de" is a word of a person's form the source tagged: masked, never left as written for its shape.
    const de = await one(source, 'Write to info@[ORGANIZATION_3333333333333333].de today.', []);
    assert.match(de.text, /^Write to \[EMAIL_[0-9a-f]{16}\]@\[ORGANIZATION_3333333333333333\]\.\[EMAIL_[0-9a-f]{16}\] today\.$/u);
    assert.deepEqual(de.result.identities.map((i) => i.canonical), ['info', 'de']);
    // No top-level domain, each masked: a last part with no dot before it, one with a digit, a part between two stretches kept.
    for (const [text, surface, category, canonical] of [
        ['Write to [ORGANIZATION_3333333333333333] Quellmore today.', 'Quintara Quellmore', 'email', 'quellmore'],
        ['See [ORGANIZATION_3333333333333333].4471 today.', 'Quintara.4471', 'domain', '4471'],
        ['Write to [ORGANIZATION_3333333333333333].quellmore@[ORGANIZATION_3333333333333333].com today.', 'Quintara.quellmore@Quintara.com', 'email', 'quellmore'],
    ] as const) {
        const r = await one(source, text, [{ surface, category, score: 0.95 }]);
        assert.ok(!outside(r.text).includes(canonical === '4471' ? '4471' : 'uellmore'), `${text} -> ${r.text}`);
        assert.deepEqual(r.result.identities.map((i) => i.canonical), [canonical], text);
    }
});

test('@lesson a value read whole is masked by rule 3 alone, and never takes in a form a value\'s identity has too: where the source shows the token, the names rule 1 found in it keep their tags and its parts are decided each on its own', async () => {
    // The source shows the address in clear once and tags the organization elsewhere: the organization keeps its tag, the address's other
    // parts the source shows stay (taken in and decided by rule 2, the whole address would stand in clear, the tag lost).
    const shown: DerivedSource = { texts: ['[ORGANIZATION_3333333333333333] filed. A copy went to info@quintara.com.'], forms: [{ id: '3333333333333333', form: 'Quintara' }] };
    const mail = await one(shown, 'Write to info@quintara.com today.', []);
    assert.equal(mail.text, 'Write to info@[ORGANIZATION_3333333333333333].com today.');
    assert.deepEqual(mail.result.identities, []);
    assert.equal(rehydrate(mail.result, mail.text), 'Write to info@quintara.com today.');
    // An identifier the same: it holds the organization's tag, masked material.
    const id = await maskDerived(shown, [{ identifiers: ['info@quintara'] }], deps([{ surface: 'info@quintara', category: 'email', score: 0.95 }]), signal());
    assert.deepEqual((id.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [true]);
    // A surface the source gave a person's identity and an identifier's, listed in either order: a form two identities share, a tag of its own
    // of the person's type, never a new identifier's taken in by the identifier read with its full stop, nor the token in clear where the source shows it.
    const person = { id: '1111111111111111', form: 'Q.R.' };
    const code = { id: '2222222222222222', form: 'Q.R.' };
    for (const texts of [['[PERSON_1111111111111111] signed. Ref [IDENTIFIER_2222222222222222].'], ['[PERSON_1111111111111111] signed. Ref [IDENTIFIER_2222222222222222].', 'A copy of Q.R. went out.']]) {
        const read = await Promise.all([[person, code], [code, person]].map((forms) => one({ texts, forms }, 'Ref Q.R. is open.', [{ surface: 'Q.R.', category: 'username', score: 0.95 }])));
        for (const ref of read) {
            assert.match(ref.text, /^Ref \[PERSON_[0-9a-f]{16}\]\. is open\.$/u, texts.join(' | '));
            assert.ok(!ref.text.includes('1111111111111111') && !ref.text.includes('2222222222222222'), ref.text);
            assert.deepEqual(ref.result.identities.map((i) => [i.type, i.partsOnly]), [['PERSON', true]]);
        }
        assert.equal(read[0]!.text, read[1]!.text, 'the same tag in both orders');
    }
});

test('@lesson a form a name\'s identity and a value\'s share is the name\'s type whatever order the source lists them in, the same tag; a form two values share is a value, never read of its parts', async () => {
    // @lesson -- red with the type of the identity the source lists first, which its dictionary lists by id: an organization's name proposed
    // as an identifier read of its parts, which the registry refuses, and the write's stage fails whole; or with a value read of its parts.
    const shared = async (forms: DerivedSource['forms'], texts: readonly string[], text: string) => {
        const [one_, two] = await Promise.all([forms, [...forms].reverse()].map((f) => one({ texts, forms: f }, text, [])));
        assert.equal(one_!.text, two!.text, `the same tag in both orders: ${one_!.text}`);
        for (const r of [one_!, two!]) assert.ok(r.result.identities.every((i) => !i.partsOnly || i.class === 'name'), 'only a name read of its parts');
        return one_!.result.identities.map((i) => [i.class, i.type, i.partsOnly]);
    };
    const centre = [{ id: '1111111111111111', form: 'Cedar Research Centre' }, { id: '2222222222222222', form: 'Cedar Research Centre' }];
    assert.deepEqual(await shared(centre, ['[IDENTIFIER_1111111111111111] and [ORGANIZATION_2222222222222222] met.'], 'Cedar Research Centre opened.'),
        [['name', 'ORGANIZATION', true]]);
    assert.deepEqual(await shared(centre, ['[ORGANIZATION_1111111111111111] and [LOCATION_2222222222222222] met.'], 'Cedar Research Centre opened.'),
        [['name', 'ORGANIZATION', true]], 'of two names, the first type in the tags\' order');
    // A person's and an identifier's: the person's, and a part a hyphen joins to her stretch joined in both orders.
    const quill = [{ id: '5555555555555555', form: 'Quill' }, { id: '6666666666666666', form: 'Quill' }];
    assert.deepEqual(await shared(quill, ['[IDENTIFIER_5555555555555555] and [PERSON_6666666666666666] signed.'], 'Quill-Velmont signed.'),
        [['name', 'PERSON', true], ['name', 'PERSON', true]]);
    // Both shared tags of the form written already, an organization's and an identifier's, as two derived writes mint them: the first
    // type in the tags' order whose shared tag the source writes, whatever order it lists them in.
    const [org, code] = [identify(TEST_KEYS, 'ORGANIZATION', ` |${canonicalName('QBW2041', 'ORGANIZATION')}`).id, identify(TEST_KEYS, 'IDENTIFIER', ' |qbw2041').id];
    const both = [{ id: '7777777777777777', form: 'QBW2041' }, { id: '8888888888888888', form: 'QBW2041' }, { id: org, form: 'QBW2041' }, { id: code, form: 'QBW2041' }];
    const bothTexts = [`[ORGANIZATION_7777777777777777] filed [IDENTIFIER_8888888888888888]; [ORGANIZATION_${org}], [IDENTIFIER_${code}].`];
    assert.deepEqual(await shared(both, bothTexts, 'Ref QBW2041 is open.'), [['name', 'ORGANIZATION', true]]);
    assert.equal((await one({ texts: bothTexts, forms: both }, 'Ref QBW2041 is open.', []))!.text, `Ref [ORGANIZATION_${org}] is open.`, 'the shared tag the source writes');
    const codes = [{ id: '3333333333333333', form: 'QBW2041' }, { id: '4444444444444444', form: 'qbw2041' }];
    assert.deepEqual(await shared(codes, ['[IDENTIFIER_3333333333333333] and [IDENTIFIER_4444444444444444] filed.'], 'Ref QBW2041 is open.'),
        [['identifier', 'IDENTIFIER', false]]);
});

test('@lesson a possessive after a stretch kept, in an apostrophe or a sign written for one, is the name\'s: never a part, never a person named "s"', async () => {
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Zelra' }] };
    for (const sign of ["'", '\u2019', '\u00B4', '\u2032', '\u055A', '\u05F3']) {
        const report = await one(source, `[PERSON_1111111111111111]${sign}s report`, [{ surface: `Zelra${sign}s`, category: 'person', score: 0.95 }]);
        assert.equal(report.text, `[PERSON_1111111111111111]${sign}s report`);
        assert.deepEqual(report.result.identities, []);
        // The word after it is a part: an organization the source does not show, masked.
        const bakery = await one(source, `[PERSON_1111111111111111]${sign}s Bakery opened.`, [{ surface: `Zelra${sign}s Bakery`, category: 'organization', score: 0.95 }]);
        assert.deepEqual(bakery.result.identities.map((i) => i.canonical), ['bakery'], sign);
    }
});

test('@lesson three lessons on invented text: a word the source shows past a tag survives; a digit parts an identifier\'s words on its two sides; a tag extended by a hyphen comes back whole through the sealed dictionary', async () => {
    // The source: a person written "Zelra", her tag beside a word in clear.
    const tag = '[PERSON_1111111111111111]';
    const zelra: DerivedSource = { texts: [`${tag} County`], forms: [{ id: '1111111111111111', form: 'Zelra' }] };
    // The model reads "Zelra County" as an organization; "County", which the source shows, survives.
    const affix = await one(zelra, `${tag} County`, [nameOf('Zelra County', 'ORGANIZATION')]);
    assert.equal(affix.text, `${tag} County`);
    // Where the source does not show it, "County" is a part masked under a tag of its own, an organization: proposed as one, and counted.
    const unshown: DerivedSource = { texts: [`${tag} signed.`], forms: zelra.forms };
    const county = await one(unshown, `${tag} County`, [nameOf('Zelra County', 'ORGANIZATION')]);
    assert.match(county.text, /^\[PERSON_1111111111111111\] \[ORGANIZATION_[0-9a-f]{16}\]$/u);
    assert.deepEqual(county.result.identities.map((i) => [i.type, i.canonical]), [['ORGANIZATION', 'county']]);
    assert.equal(rehydrate(county.result, county.text), 'Zelra County');
    // A digit between two words, an empty model.
    const id = await maskDerived(zelra, [{ identifiers: ['account1zelra'] }], deps([]), signal());
    assert.deepEqual((id.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [true]);
    // The tag extended by a hyphen, an empty model: back whole.
    const hyphen = await one(zelra, `${tag}-Menvor`, []);
    assert.equal(rehydrate(hyphen.result, hyphen.text), 'Zelra-Menvor');
});

test('@lesson a placeholder is no name: a real name the model reads beside a tag read as a placeholder is minted under its own canonical, never the placeholder\'s', async () => {
    const w = await world();
    // A person the registry knows and no source write holds a form of: read as the placeholder, beside a real "Alex", no common first
    // name, which no reading links to it; the surname below is the one the coreference links, and the link undone.
    const known = new Map<string, NameType>([['0123456789abcdef', 'PERSON']]);
    const d = deps([nameOf(PLACEHOLDERS.PERSON, 'PERSON'), nameOf('Alex', 'PERSON')], 9, known);
    const r = await maskDerived(w.source, [{ text: '[PERSON_0123456789abcdef] met Alex at the depot.' }], d, signal());
    assert.equal(d.ner.calls[0]?.texts.join(''), `${PLACEHOLDERS.PERSON} met Alex at the depot.`);
    assert.deepEqual(r.identities.map((i) => i.canonical), ['alex']);
    // An invented tag, written REDACTED, read as the placeholder beside a real "Doe".
    const invented = await maskDerived(w.source, [{ text: '[PERSON_00000000deadbeef] met Doe at the depot.' }], deps([nameOf(PLACEHOLDERS.PERSON, 'PERSON'), nameOf('Doe', 'PERSON')]), signal());
    assert.deepEqual(invented.identities.map((i) => i.canonical), ['doe']);
    // Read with a possessive as a place, the registry knowing the given name as a person's: answered, under its own canonical.
    const typed = new Map<string, NameType>([['0123456789abcdef', 'PERSON'], [identify(TEST_KEYS, 'PERSON', 'alex').id, 'PERSON']]);
    const team = await maskDerived(w.source, [{ text: "[PERSON_0123456789abcdef] met Alex's team." }], deps([nameOf(PLACEHOLDERS.PERSON, 'PERSON'), nameOf("Alex's", 'LOCATION')], 9, typed), signal());
    assert.match((team.derived[0] as { masked: string }).masked, /^\[PERSON_0123456789abcdef\] met \[PERSON_[0-9a-f]{16}\] team\.$/u);
    // The placeholder's name written out in the derived text is a name: its surname alone is linked to it, as the ingest links it.
    const real = await maskDerived(w.source, [{ text: `${PLACEHOLDERS.PERSON} met the board. Doe signed.` }], deps([nameOf(PLACEHOLDERS.PERSON, 'PERSON'), nameOf('Doe', 'PERSON')]), signal());
    assert.deepEqual(real.identities.map((i) => i.canonical), ['alex doe']);
});

test('@lesson an escape written after a kept tag comes back as written: the masked text decodes as the derived text did', async () => {
    const w = await world();
    for (const tail of [`${ESCAPE}!AB_`, `${ESCAPE}${ESCAPE}`, `${ESCAPE}[x`]) {
        const text = `${w.person}${tail} signs.`;
        const r = await one(w.source, text, []);
        assert.equal(decodeMasked(r.text, () => REDACTED), decodeMasked(text, () => REDACTED), JSON.stringify(text));
    }
});

test('the words rule 1 compares: folded as a name\'s canonical folds them, each with its place in the text', () => {
    const text = 'O’Neil’s ＡＣＭＥ café';
    assert.deepEqual(wordsOf(text).map((w) => [w.word, text.slice(w.start, w.end)]), [['oneil', 'O’Neil'], ['acme', 'ＡＣＭＥ'], ['cafe', 'café']]);
});

// ---------------------------------------------------------------- the code points read as a name's canonical and its keys read them

const cp = (point: number) => String.fromCodePoint(point);
const circledLetters = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? cp(0x24b6 + ch.charCodeAt(0) - 65) : /[a-z]/.test(ch) ? cp(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');
const fullWidth = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? cp(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
const ILSE: DerivedSource = { texts: ['Minutes: [PERSON_4444444444444444] signed the lease.'], forms: [{ id: '4444444444444444', form: 'Ilse Vandrell' }] };
const ILSE_TAG = '[PERSON_4444444444444444]';
const ANY_PERSON = /\[PERSON_[0-9a-f]{16}\]/u.source;

test('@lesson an identifier is read after NFKC, as the forms it is compared with are: a full-width or small low line, or a full-width full stop, parts its words, and a name the source tagged in it is masked material', async () => {
    // Read as written, these separators part no word, and an identifier that holds the tagged name would be told it holds none -- a type
    // the core lets pass.
    const names = [`ilse${cp(0xff3f)}vandrell${cp(0xff3f)}fee`, `ilse${cp(0xfe4d)}vandrell${cp(0xfe4d)}fee`, `ilse${cp(0xff0e)}vandrell${cp(0xff0e)}fee`, 'ilse_vandrell_fee'];
    const r = await maskDerived(ILSE, [{ identifiers: names }], deps([]), signal());
    assert.deepEqual((r.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), names.map(() => true));
    // The control: another name, in the same separators, holds none.
    const other = await maskDerived(ILSE, [{ identifiers: [`orvath${cp(0xff3f)}quill${cp(0xff3f)}fee`] }], deps([]), signal());
    assert.deepEqual((other.derived[0] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean }> }).identifiers.map((i) => i.holdsMasked), [false]);
});

test('@lesson rule 1 reads a text\'s words by code points: a name the source tagged, written in letters NFKC keeps outside the BMP -- Adlam, Osage, an ideograph of an extension --, is found and masked as in ASCII', async () => {
    // Read one UTF-16 unit at a time, a letter outside the BMP is half a pair and no word's: the name would never be matched, and stand in clear.
    const adlam = `${cp(0x1e900)}${cp(0x1e922)}${cp(0x1e923)}${cp(0x1e924)} ${cp(0x1e905)}${cp(0x1e922)}${cp(0x1e934)}`;
    const osage = `${cp(0x104b0)}${cp(0x104d8)}${cp(0x104e3)} ${cp(0x104b5)}${cp(0x104d8)}${cp(0x104f2)}`;
    const ideographs = `${cp(0x20bb7)}${cp(0x2000b)}${cp(0x20021)}`;
    for (const name of [adlam, osage, ideographs, 'Ilse Vandrell']) {
        const source: DerivedSource = { texts: ['Minutes: [PERSON_2222222222222222] signed the lease.'], forms: [{ id: '2222222222222222', form: name }] };
        const r = await one(source, `The lease was signed by ${name} today.`, []);
        assert.equal(r.text, 'The lease was signed by [PERSON_2222222222222222] today.', name);
        assert.equal(r.counts.matched, 1, name);
    }
    assert.deepEqual(wordsOf(adlam).map((w) => w.word), adlam.toLowerCase().split(' '));
});

test('@lesson a part of a reading that touches a name rule 1 kept is read as the fold reads its code points: a part in circled letters after the name, or joined to it by a hyphen on either side, is decided as its NFKC spelling', async () => {
    // Read as written, a circled part holds no letter, a hyphen's continuation in circled letters is no part, and a circled capital no
    // capital: each would stand in clear, where its NFKC spelling is masked as a name of its own.
    for (const part of [circledLetters('Quenfeld'), 'Quenfeld']) {
        const after = await one(ILSE, `The lease was signed by Ilse Vandrell ${part} today.`, [{ surface: `Ilse Vandrell ${part}`, category: 'person', score: 0.95 }]);
        assert.match(after.text, new RegExp(`^The lease was signed by ${ANY_PERSON.replace('[0-9a-f]{16}', '4444444444444444')} ${ANY_PERSON} today\\.$`, 'u'), part);
        const hyphen = await one(ILSE, `Signed by Ilse Vandrell-${part} today.`, []);
        assert.match(hyphen.text, new RegExp(`^Signed by ${ANY_PERSON}-${ANY_PERSON} today\\.$`, 'u'), part);
        assert.equal(tagsOf(hyphen.text)[0], ILSE_TAG, part);
        const before = await one(ILSE, `Signed by ${part}-Ilse Vandrell today.`, []);
        assert.match(before.text, new RegExp(`^Signed by ${ANY_PERSON}-${ANY_PERSON} today\\.$`, 'u'), part);
        assert.equal(tagsOf(before.text)[1], ILSE_TAG, part);
    }
    // A list mark before a part a hyphen joins to the name: U+2488, the digit and full stop, touches the part with its full stop, as "1." does;
    // a letter that NFKC writes with a middle dot is a letter of the part, as written.
    for (const mark of [cp(0x2488), '1.']) {
        const listed = await one(ILSE, `Signed by ${mark}Quint-Ilse Vandrell today.`, []);
        assert.match(listed.text, new RegExp(`^Signed by ${mark === '1.' ? '1\\.' : mark}${ANY_PERSON}-${ANY_PERSON} today\\.$`, 'u'), mark);
    }
    const catalan = await one(ILSE, `Signed by Ilse Vandrell-Ga${cp(0x140)}la today.`, []);
    assert.match(catalan.text, new RegExp(`^Signed by ${ANY_PERSON}-${ANY_PERSON} today\\.$`, 'u'));
    // The name in circled capitals is no name written in lower case: a word in lower case a hyphen joins to it is no part of it, as with its
    // NFKC spelling.
    for (const name of [circledLetters('Ilse Vandrell'), 'Ilse Vandrell']) {
        assert.equal((await one(ILSE, `Signed by ${name}-quorn today.`, [])).text, `Signed by ${ILSE_TAG}-quorn today.`, name);
    }
    // A part a digit follows is no part, the digit read by code points: a mathematical digit as an ASCII one.
    for (const digit of [cp(0x1d7d0), '2']) {
        const glued = await one(ILSE, `see ilse vandrell-quint-b${digit} now`, []);
        assert.match(glued.text, new RegExp(`^see ${ANY_PERSON}-${ANY_PERSON}-b${digit} now$`, 'u'), digit);
    }
});

test('@lesson a value\'s top-level domain and a possessive after a stretch kept are read as the fold reads their code points: a full-width dot before "com", a full-width "s" after the apostrophe, each as its NFKC spelling', async () => {
    // Read as written, "com" after a full-width dot is no top-level domain and would be one identity for every address of every write, and
    // an apostrophe and a full-width "s" after a person's tag a person named "s".
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] works at [ORGANIZATION_3333333333333333].'],
        forms: [{ id: '3333333333333333', form: 'Quintara' }, { id: '1111111111111111', form: 'Zelra' }] };
    for (const dot of [cp(0xff0e), '.']) {
        const mail = await one(source, `Write to info@[ORGANIZATION_3333333333333333]${dot}com today.`, []);
        assert.match(mail.text, new RegExp(`^Write to \\[EMAIL_[0-9a-f]{16}\\]@\\[ORGANIZATION_3333333333333333\\]${dot === '.' ? '\\.' : dot}com today\\.$`, 'u'), dot);
        assert.deepEqual(mail.result.identities.map((i) => [i.type, i.canonical]), [['EMAIL', 'info']], dot);
    }
    // A top-level domain in circled letters, the model reading the address: its letters as the fold reads them.
    for (const tld of [circledLetters('com'), 'com']) {
        const mail = await one(source, `Write to info@[ORGANIZATION_3333333333333333].${tld} today.`, [{ surface: `info@Quintara.${tld}`, category: 'email', score: 0.95 }]);
        assert.match(mail.text, new RegExp(`^Write to \\[EMAIL_[0-9a-f]{16}\\]@\\[ORGANIZATION_3333333333333333\\]\\.${tld} today\\.$`, 'u'), tld);
        assert.deepEqual(mail.result.identities.map((i) => [i.type, i.canonical]), [['EMAIL', 'info']], tld);
    }
    // The model reads the text in its view (ner/windows.ts, modelView), where a full-width "s" is an "s".
    for (const s of [fullWidth('s'), 's']) {
        const possessive = await one(source, `[PERSON_1111111111111111]'${s} report`, [{ surface: "Zelra's", category: 'person', score: 0.95 }]);
        assert.equal(possessive.text, `[PERSON_1111111111111111]'${s} report`, s);
        assert.equal(possessive.result.identities.length, 0, s);
        const bakery = await one(source, `[PERSON_1111111111111111]'${s} Bakery opened.`, [{ surface: "Zelra's Bakery", category: 'organization', score: 0.95 }]);
        assert.match(bakery.text, new RegExp(`^\\[PERSON_1111111111111111\\]'${s} \\[ORGANIZATION_[0-9a-f]{16}\\] opened\\.$`, 'u'), s);
        assert.deepEqual(bakery.result.identities.map((i) => [i.type, i.canonical]), [['ORGANIZATION', 'bakery']], s);
    }
});

test('@lesson a part a hyphen joins to a name rule 1 kept reads its own apostrophe as the fold reads it: written with a full-width apostrophe, before the name or after it, the part is masked as its ASCII spelling is', async () => {
    // The letter that touches a part is read on the fold, where a full-width apostrophe is an apostrophe: read as written, the part's own
    // apostrophe would be none, and the part would stand in clear whole ahead of the name, and its letters past the apostrophe after it.
    const spelling = await one(ILSE, "Signed by O'Quarn-Ilse Vandrell today.", []);
    assert.match(spelling.text, new RegExp(`^Signed by ${ANY_PERSON}-${ANY_PERSON.replace('[0-9a-f]{16}', '4444444444444444')} today\\.$`, 'u'));
    const part = tagsOf(spelling.text)[0] as string;
    for (const apostrophe of [cp(0xff07), cp(0x2019), "'"]) {
        const before = await one(ILSE, `Signed by O${apostrophe}Quarn-Ilse Vandrell today.`, []);
        assert.equal(before.text, `Signed by ${part}-${ILSE_TAG} today.`, apostrophe);
        assert.equal(rehydrate(before.result, before.text), `Signed by O${apostrophe}Quarn-Ilse Vandrell today.`, apostrophe);
        const after = await one(ILSE, `Signed by Ilse Vandrell-O${apostrophe}Quarn today.`, []);
        assert.equal(after.text, `Signed by ${ILSE_TAG}-${part} today.`, apostrophe);
        assert.equal(rehydrate(after.result, after.text), `Signed by Ilse Vandrell-O${apostrophe}Quarn today.`, apostrophe);
    }
});

test('@lesson rule 1 reads what stands between a form\'s words as the fold reads its code points: a full-width full stop after an initial, a full-width comma or ampersand between the words, joins them as its NFKC spelling does', async () => {
    const source: DerivedSource = { texts: ['Minutes: [PERSON_5555555555555555], [PERSON_6666666666666666] and [ORGANIZATION_7777777777777777] signed.'],
        forms: [{ id: '5555555555555555', form: 'I. Vandrell' }, { id: '6666666666666666', form: 'Quarn, Ilse' }, { id: '7777777777777777', form: 'Quint & Vandrell' }] };
    const cases: ReadonlyArray<readonly [string, string]> = [
        ['I. Vandrell', '[PERSON_5555555555555555]'], [`I${cp(0xff0e)} Vandrell`, '[PERSON_5555555555555555]'],
        ['Quarn, Ilse', '[PERSON_6666666666666666]'], [`Quarn${cp(0xff0c)} Ilse`, '[PERSON_6666666666666666]'],
        ['Quint & Vandrell', '[ORGANIZATION_7777777777777777]'], [`Quint ${cp(0xff06)} Vandrell`, '[ORGANIZATION_7777777777777777]'],
    ];
    for (const [written, tag] of cases) {
        const r = await one(source, `The lease was signed by ${written} today.`, []);
        assert.equal(r.text, `The lease was signed by ${tag} today.`, `${written}: a join read as written is another join, and the name stays in clear`);
    }
    // The control: a sign NFKC writes with letters keeps its place, and joins no form's words.
    const sign = await one(source, `The lease was signed by Quint ${cp(0x2122)} Vandrell today.`, []);
    assert.ok(!sign.text.includes('[ORGANIZATION_7777777777777777]'), sign.text);
});
