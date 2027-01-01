// The masking of a question (pipeline/question.ts): the same text takes the same tags at the ingest and at the question; a question reads
// the registry and never writes it, and proposes nothing; the reconciliation drops a reading only where the project's stores show it in
// clear, by its two rules, each tag decided once over all its spans, never a value of the floor, nothing without a vocabulary; its first
// person stays as written, no name of the asker's read; the write is one: its anchors, counters and names' keys are those of the masked
// text it gives. Every name and value here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { VOCABULARY_MOST_IDS, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { profileOf } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { assertLinearAwaited } from '../testing/cost.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { readQuestionMask } from '../server/readers.ts';
import type { KnownIdentity } from '../../../../packages/masker-wire/src/index.ts';
import { identify } from '../tags/identity.ts';
import { nameWordKeys } from '../tags/mentionLookup.ts';
import { deriveTagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { nameKey, ownText } from '../identity/names.ts';
import { entryOf, heldNamesOf, keyWordEntry, maskedTextEntries, type QuestionVocabulary } from '../tags/vocabulary.ts';
import { mask, type MaskDeps } from './mask.ts';
import { maskFieldValue, maskQuestion, questionDeps, type QuestionResult } from './question.ts';

const signal = () => new AbortController().signal;
const deps = (names: readonly DoubleName[], knownTypes: ReadonlyMap<string, NameType> = new Map(), extra: Partial<MaskDeps> = {}): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names }), findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN,
    rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7), knownTypes, ...extra,
});
/** A project's stores, as the core would summarise them: the entries and the ids the masker answered for every masked text it holds. */
function vocabularyFrom(masked: readonly string[]): QuestionVocabulary {
    const entries = new Set<string>();
    const ids = new Set<string>();
    for (const m of masked) {
        const { vocabulary: v } = maskedTextEntries(TEST_KEYS, m);
        v.entries.forEach((e) => entries.add(e));
        v.ids.forEach((i) => ids.add(i));
    }
    return { entries, keys: new Set(), ids };
}
/** The entries of phrases written by hand, as the masker makes them under the suites' root. */
const entriesOf = (phrases: Iterable<string>): Set<string> => new Set([...phrases].map((p) => entryOf(TEST_KEYS, p)));
/** The registry a write leaves: its names' identities, under their types. */
const registryOf = (...results: ReadonlyArray<{ readonly identities: ReadonlyArray<{ readonly id: string; readonly class: string; readonly type: string }> }>) =>
    new Map<string, NameType>(results.flatMap((r) => r.identities.filter((i) => i.class === 'name').map((i) => [i.id, i.type as NameType] as const)));
const personTag = (name: string, type: NameType = 'PERSON') => `[${type}_${identify(TEST_KEYS, type, canonicalName(name, type)).id}]`;
/** What the reconciliation decided of a question, by its counts: its readings, those masked, those each rule dropped and each reason kept. */
const ruled = ({ counts }: QuestionResult) => ({ readings: counts.readings, masked: counts.masked, droppedValueWords: counts.droppedValueWords,
    droppedSurface: counts.droppedSurface, keptHeld: counts.keptHeld, keptSplit: counts.keptSplit, keptNested: counts.keptNested });
/** No reading dropped, and none kept for its tag held, its group split or a stretch it holds: each kept as unshown, of the floor or with no vocabulary. */
const NONE = { droppedValueWords: 0, droppedSurface: 0, keptHeld: 0, keptSplit: 0, keptNested: 0 };
/** A masked text with each Tier 3 tag written as its type alone: two namespaces compared on what they mask. */
function typed(masked: string): string {
    let out = '';
    let at = 0;
    for (const t of parseTags(masked)) {
        if (t.kind !== 'tier3') continue;
        out += `${masked.slice(at, t.start)}[${t.type}]`;
        at = t.end;
    }
    return out + masked.slice(at);
}

const NAMES: readonly DoubleName[] = [nameOf('Odalys Quenfeld', 'PERSON'), nameOf('Brellow Tanning', 'ORGANIZATION'), nameOf('Velt Arrowmere', 'PERSON')];

test('@lesson the same text takes the same tags at the ingest and at the question: a sentence of a document, asked, is masked as the document masked it', async () => {
    const sentence = 'Odalys Quenfeld paid Brellow Tanning £1,200 on behalf of Velt Arrowmere.';
    const document = await mask(`Board minutes.\n${sentence}\nNo other business.`, deps(NAMES), signal());
    const known = registryOf(document);
    const question = await maskQuestion(sentence, deps(NAMES, known), { vocabulary: vocabularyFrom([document.masked]) }, signal());
    const line = document.masked.split('\n')[1]!;
    assert.equal(typed(question.masked), typed(line), 'every tag of the sentence, the names\' identical and the value\'s of its type');
    assert.deepEqual(question.anchors, document.anchors);
    assert.equal(question.counts.droppedSurface + question.counts.droppedValueWords, 0);
});

test('@lesson a question reads the registry and never writes it: no proposal, no canonical, nothing the core could save', async () => {
    const known = new Map<string, NameType>([[identify(TEST_KEYS, 'PERSON', canonicalName('Odalys Quenfeld', 'PERSON')).id, 'PERSON']]);
    const before = JSON.stringify([...known]);
    const result = await maskQuestion('Did Odalys Quenfeld meet Velt Arrowmere?', deps(NAMES, known), { vocabulary: null }, signal());
    assert.equal(JSON.stringify([...known]), before, 'the registry as it was');
    for (const member of ['identities', 'values', 'erasureKeys', 'pieceKeys']) assert.ok(!(member in result), member);
    assert.deepEqual(Object.keys(result).sort(), ['anchors', 'counts', 'dictionary', 'maskedBy', 'masked', 'nameKeys', 'namespace'].sort());
    // A name the registry knows keeps its saved type, a correction included: the registry decides, as at the ingest.
    const corrected = new Map<string, NameType>([[identify(TEST_KEYS, 'PERSON', canonicalName('Velt Arrowmere', 'PERSON')).id, 'ORGANIZATION']]);
    const again = await maskQuestion('Did Velt Arrowmere sign?', deps(NAMES, corrected), { vocabulary: null }, signal());
    assert.equal(again.masked, `Did ${personTag('Velt Arrowmere', 'ORGANIZATION')} sign?`);
});

test('@lesson rule 1: an amount, an age or a date with no number is dropped where the stores show every word of it in clear, and only then', async () => {
    const values: readonly DoubleName[] = [{ surface: 'donations', category: 'amount' }, { surface: 'expense categories', category: 'amount' },
        { surface: 'five donations', category: 'amount' }, { surface: 'donation totals', category: 'amount' }];
    const stores = vocabularyFrom(['The donations rose; expense lines and categories fell.']);
    const r1 = await maskQuestion('How large were the donations and the expense categories?', deps(values), { vocabulary: stores }, signal());
    assert.equal(r1.masked, 'How large were the donations and the expense categories?', 'each word shown in clear, apart');
    assert.deepEqual(ruled(r1), { ...NONE, readings: 2, masked: 0, droppedValueWords: 2 });
    // A word the stores never show keeps it masked; a number word makes it a value with a number (rule 2: its surface is not shown).
    const r2 = await maskQuestion('Were there five donations?', deps(values), { vocabulary: stores }, signal());
    assert.match(r2.masked, /^Were there \[AMOUNT_[0-9a-f]{16}_1\]\?$/u);
    assert.deepEqual(ruled(r2), { ...NONE, readings: 1, masked: 1 });
    const unshown = vocabularyFrom(['The donations rose.']);
    const r3 = await maskQuestion('How large were the expense categories?', deps(values), { vocabulary: unshown }, signal());
    assert.match(r3.masked, /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    // One word of the value shown, the other not: every word, never some.
    const half = await maskQuestion('What were the donation totals?', deps(values), { vocabulary: vocabularyFrom(['A donation arrived.']) }, signal());
    assert.deepEqual(ruled(half), { ...NONE, readings: 1, masked: 1 });
});

test('@lesson rule 2: a reading is dropped where the stores show its whole surface in clear, case and white space aside, and do not hold its tag', async () => {
    const names: readonly DoubleName[] = [nameOf('University', 'ORGANIZATION'), nameOf('Odalys Quenfeld', 'PERSON'), { surface: '2019', category: 'dob' }];
    const stores = vocabularyFrom([`The UNIVERSITY  report of 2019 names ${personTag('Odalys Quenfeld')} twice, and Odalys Quenfeld once.`]);
    const r = await maskQuestion('Which university report of 2019 names Odalys Quenfeld?', deps(names), { vocabulary: stores }, signal());
    assert.equal(r.masked, `Which university report of 2019 names ${personTag('Odalys Quenfeld')}?`, 'a name the stores hold as a tag stays masked');
    assert.deepEqual(ruled(r), { ...NONE, readings: 3, masked: 1, droppedSurface: 2, keptHeld: 1 });
    // Another writing of the surface is another surface: kept.
    const other = await maskQuestion('Which Universities?', deps([nameOf('Universities', 'ORGANIZATION')]), { vocabulary: stores }, signal());
    assert.match(other.masked, /^Which \[ORGANIZATION_[0-9a-f]{16}\]\?$/u);
});

test('@lesson rule 2 reads entries the masker made under the project\'s root alone: summaries the core makes itself, or another root\'s entries, drop nothing; rule 1 too', async () => {
    const names: readonly DoubleName[] = [nameOf('Velma Ardquist', 'PERSON'), { surface: 'donations', category: 'amount' }];
    const asked = 'Which file names Velma Ardquist, and the donations?';
    const ask = async (entries: Iterable<string>) => (await maskQuestion(asked, deps(names), { vocabulary: { entries: new Set(entries), keys: new Set(), ids: new Set() } }, signal())).masked;
    const coreEntry = (phrase: string) => `${phrase.split(' ').length}${createHash('sha256').update(phrase).digest().subarray(0, 15).toString('base64url')}`;
    const other = deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => 200 - i));
    const summaries: ReadonlyArray<readonly [string, readonly string[]]> = [['none', []], ['the core\'s guess', [coreEntry('riven quenfeld')]],
        ['the core\'s own entries of the right phrases', ['velma ardquist', 'donations'].map(coreEntry)],
        ['another root\'s entries of the right phrases', ['velma ardquist', 'donations'].map((p) => entryOf(other, p))]];
    for (const [label, entries] of summaries) assert.match(await ask(entries), /^Which file names \[PERSON_[0-9a-f]{16}\], and the \[AMOUNT_[0-9a-f]{16}_1\]\?$/u, label);
    assert.equal(await ask(entriesOf(['velma ardquist', 'donations'])), asked, 'the masker\'s own entries: both shown in the stores, both dropped');
});

test('@lesson a tag is decided once over all its spans: one span the stores do not show keeps every span of it masked, so no clear writing stands beside its tag', async () => {
    const names: readonly DoubleName[] = [nameOf('Velt Arrowmere', 'PERSON'), nameOf('Arrowmere', 'PERSON')];
    const stores = vocabularyFrom(['Arrowmere was there.']);
    const r = await maskQuestion('Did Velt Arrowmere, that is Arrowmere, sign?', deps(names), { vocabulary: stores }, signal());
    const tag = personTag('Velt Arrowmere');
    assert.equal(r.masked, `Did ${tag}, that is ${tag}, sign?`, 'the surname alone is shown, the full name is not: both stay masked');
    assert.equal(r.counts.keptSplit, 1);
});

test('@lesson a stretch is never dropped where it holds the writing of an identity the question still tags, the stores hold or the registry knows', async () => {
    // "Odalys Quenfeld Park" read as a site, "Odalys Quenfeld" inside it as a person, and the person again alone: the park's whole surface is
    // shown in clear in the stores, the person's tag held there. Dropped, the park would leave the person's name in clear beside her tag.
    const names: readonly DoubleName[] = [{ surface: 'Odalys Quenfeld Park', category: 'site', score: 0.99 }, nameOf('Odalys Quenfeld', 'PERSON')];
    const stores = vocabularyFrom([`The Odalys Quenfeld Park opened; ${personTag('Odalys Quenfeld')} spoke.`]);
    const r = await maskQuestion('Did Odalys Quenfeld Park open before Odalys Quenfeld spoke?', deps(names, new Map(), { }), { vocabulary: stores }, signal());
    assert.doesNotMatch(r.masked, /Odalys/u, 'no writing of the person in clear');
    assert.ok(r.counts.keptNested + r.counts.keptHeld > 0);
    assert.equal(r.counts.droppedSurface, 0);
    // The control: the same park with no other writing of the person anywhere, and the person's tag unknown to the stores: dropped.
    const free = vocabularyFrom(['The Odalys Quenfeld Park opened.']);
    const c = await maskQuestion('Did Odalys Quenfeld Park open?', deps([{ surface: 'Odalys Quenfeld Park', category: 'site', score: 0.99 }]), { vocabulary: free }, signal());
    assert.equal(c.masked, 'Did Odalys Quenfeld Park open?');
});

test('@lesson a value of the floor is never dropped, nor anything without a vocabulary: the masker\'s own reading', async () => {
    // A national id of three words, its whole surface shown in clear by the stores: the floor keeps it masked all the same.
    const stores = vocabularyFrom(['The form quotes 219-09-9999 on its last page.']);
    const r = await maskQuestion('Whose SSN is 219-09-9999?', deps([]), { vocabulary: stores }, signal());
    assert.match(r.masked, /^Whose SSN is \[IDENTIFIER_[0-9a-f]{16}\]\?$/u);
    assert.deepEqual(ruled(r), { ...NONE, readings: 1, masked: 1 }, 'its whole surface shown, kept: the floor');
    const own = await maskQuestion('Which university report of 2019?', deps([nameOf('University', 'ORGANIZATION')]), { vocabulary: null }, signal());
    assert.match(own.masked, /^Which \[ORGANIZATION_[0-9a-f]{16}\] report of 2019\?$/u);
    assert.deepEqual(ruled(own), { ...NONE, readings: 1, masked: 1 });
});

test('@lesson a question sends the keys of the generation its search reads, and none where it reads none', async () => {
    // @lesson -- red with keys sent under no generation: a project of no generation, whose classes publish none, would be sent keys a
    // generation 0 names, and two questions asked across its first publication would send the same.
    const asked = async (registryGeneration: number | undefined) => (await maskQuestion('Did Mr Tanning sign?', deps([...NAMES, nameOf('Mr Tanning', 'PERSON')], new Map(),
        { registryGeneration }), { vocabulary: null }, signal())).nameKeys.map((k) => k.key);
    const [three, four] = [await asked(3), await asked(4)];
    assert.ok(three.length === 1 && four.length === 1 && three[0] !== four[0], 'the control: a key of each generation');
    assert.deepEqual([await asked(0), await asked(undefined)], [[], []]);
});

// @lesson -- red with a key two names write sent once: "Mr Halvey" and "Ms Halvey" send one key, two whole names two, and the core learns
// that the two names are not whole; red with a name's key read of another name's: the second of two names of one text sends its own, which
// of the two depending on their order.
test('@lesson each name of a question sends one key of its own construction alone: two names of one short text send it each, in either order, and a whole name its own', async () => {
    const keysOf = async (question: string, names: readonly string[]) => new Map((await maskQuestion(question, deps([...NAMES, ...names.map((n) => nameOf(n, 'PERSON'))], new Map(),
        { registryGeneration: 3 }), { vocabulary: null }, signal())).nameKeys.map((k) => [k.id, k.key] as const));
    const halvey = nameKey(TEST_KEYS, 3, 'P|s|halvey');
    const [mr, ms] = [identify(TEST_KEYS, 'PERSON', 'mr halvey').id, identify(TEST_KEYS, 'PERSON', 'ms halvey').id];
    for (const question of ['Is Mr Halvey related to Ms Halvey?', 'Is Ms Halvey related to Mr Halvey?']) {
        assert.deepEqual(await keysOf(question, ['Mr Halvey', 'Ms Halvey']), new Map([[mr, halvey], [ms, halvey]] as const), question);
    }
    const [orrin, petra] = [identify(TEST_KEYS, 'PERSON', 'orrin halvey').id, identify(TEST_KEYS, 'PERSON', 'petra halvey').id];
    assert.deepEqual(await keysOf('Is Orrin Halvey related to Petra Halvey?', ['Orrin Halvey', 'Petra Halvey']),
        new Map([[orrin, nameKey(TEST_KEYS, 3, ownText(orrin))], [petra, nameKey(TEST_KEYS, 3, ownText(petra))]]), 'two whole names, each its own');
});

test('@lesson one consistent write: the anchors are the masked text\'s tags, the counters run from 1 with no gap, the keys name its identities only', async () => {
    const values: readonly DoubleName[] = [...NAMES, { surface: 'donations', category: 'amount' }, nameOf('University', 'ORGANIZATION'), nameOf('Mr Tanning', 'PERSON')];
    const stores = vocabularyFrom(['The donations of the university.']);
    const r = await maskQuestion('Did the donations of £5,000 and £7,500 reach Odalys Quenfeld at the University, and Mr Tanning?', deps(values, new Map(), { registryGeneration: 3 }),
        { vocabulary: stores }, signal());
    const tags = parseTags(r.masked);
    assert.deepEqual(r.anchors, [...new Set(tags.filter((t) => t.kind === 'tier12').map((t) => r.masked.slice(t.start, t.end)))]);
    assert.deepEqual(tags.filter((t) => t.kind === 'tier3').map((t) => (t.kind === 'tier3' ? t.counter : 0)), [1, 2]);
    assert.ok(tags.every((t) => t.kind !== 'tier3' || t.namespace === r.namespace));
    const ids = new Set(tags.filter((t) => t.kind === 'tier12').map((t) => (t.kind === 'tier12' ? t.id : '')));
    assert.ok(r.nameKeys.length > 0 && r.nameKeys.every((k) => ids.has(k.id)), `${r.nameKeys.length} keys, each of an identity the text tags`);
    assert.deepEqual(r.dictionary.tier3.map((v) => v.counter), [1, 2]);
    assert.equal(r.dictionary.forms.length, 2);
});

test('@lesson the stamp says the registry\'s generation and the profile the question was masked under', async () => {
    const r = await maskQuestion('Did Odalys Quenfeld sign?', deps(NAMES, new Map(), { profile: profileOf(['person']), registryGeneration: 41 }), { vocabulary: null }, signal());
    assert.equal(r.masked, 'Did Odalys Quenfeld sign?', 'persons off: the name in clear, as at the ingest under that profile');
    assert.equal(r.maskedBy.registryGeneration, 41);
    assert.deepEqual(r.maskedBy.profile, { version: 0, off: ['person'] });
    assert.deepEqual(r.maskedBy.question, { rules: 'question/4', summary: 'none' });
    // The summary the core handed is named by its digest: the same summary, the same digest; another, another (the summary is the core's word).
    const digest = async (vocabulary: QuestionVocabulary) => (await maskQuestion('Did Odalys Quenfeld sign?', deps(NAMES), { vocabulary }, signal())).maskedBy.question!.summary;
    const one = vocabularyFrom(['Odalys Quenfeld signed.']);
    const key = keyWordEntry(TEST_KEYS, { type: 'lease', field: 'tenant' }, 'Odalys Quenfeld', true);
    const [a, b, c, d] = [await digest(one), await digest(vocabularyFrom(['Odalys Quenfeld signed.'])), await digest(vocabularyFrom(['Odalys Quenfeld wrote.'])), await digest({ ...one, keys: new Set([key]) })];
    assert.match(a, /^sha256:[0-9a-f]{64}$/u);
    assert.deepEqual([a === b, a === c, a === d], [true, false, false]);
    // The types of its names decide tags too: of the same entries and ids, another type, or none, another digest.
    const held = vocabularyFrom([`${personTag('Odalys Quenfeld')} signed.`]), [id] = held.ids;
    const typed = await Promise.all([undefined, 'PERSON', 'PERSON', 'LOCATION'].map((type) => digest(type === undefined ? held : { ...held, names: heldNamesOf(new Map([[id!, type as NameType]])) })));
    assert.deepEqual([typed[1] === typed[2], new Set(typed).size], [true, 3]);
});

test('@lesson a name read in pieces, each dropped by its rule, stays whole and masked: side by side in clear, the pieces would show the name the project holds', async () => {
    const whole = personTag('Velt Arrowmere');
    const stores = vocabularyFrom([`${whole} signed the lease.`, 'The depot on Velt Street ships to the Arrowmere bridge.']);
    // Read as two readings side by side: the first name a person, the surname a place; each piece shown in clear apart.
    const two = await maskQuestion('Did Velt Arrowmere sign the lease?', deps([nameOf('Velt', 'PERSON'), nameOf('Arrowmere', 'LOCATION')]), { vocabulary: stores }, signal());
    assert.doesNotMatch(two.masked, /Velt|Arrowmere/u, two.masked);
    assert.deepEqual([two.counts.droppedSurface, two.counts.keptNested], [0, 2]);
    // Read in part, the surname missed: the first name stays masked beside it, as the masker's own reading leaves it.
    const part = await maskQuestion('Did Velt Arrowmere sign the lease?', deps([nameOf('Velt', 'PERSON')]), { vocabulary: stores }, signal());
    assert.equal(part.masked, `Did ${personTag('Velt')} Arrowmere sign the lease?`);
    // The control: the pieces of a name the project does not hold, each shown apart, drop.
    const free = vocabularyFrom(['The depot on Velt Street ships to the Arrowmere bridge.']);
    const c = await maskQuestion('Did Velt Arrowmere sign the lease?', deps([nameOf('Velt', 'PERSON'), nameOf('Arrowmere', 'LOCATION')]), { vocabulary: free }, signal());
    assert.equal(c.masked, 'Did Velt Arrowmere sign the lease?');
});

test('@lesson a name the registry knows is held, and where the summary\'s ids stand at their bound every Tier 1 or 2 reading is: a cut id never drops a tag', async () => {
    const whole = personTag('Velt Arrowmere');
    const shown = vocabularyFrom([`${whole} signed the lease.`, 'The lease was sent to Velt Arrowmere by post.']);
    const id = identify(TEST_KEYS, 'PERSON', canonicalName('Velt Arrowmere', 'PERSON')).id;
    const asked = 'Did Velt Arrowmere sign the lease?';
    // The summary's ids cut at their bound, the name's among those cut, the registry silent on it: held all the same.
    const cut = { ...shown, ids: new Set(Array.from({ length: VOCABULARY_MOST_IDS }, (_, i) => `a${i.toString(16).padStart(15, '0')}`)) };
    const r1 = await maskQuestion(asked, deps([nameOf('Velt Arrowmere', 'PERSON')]), { vocabulary: cut }, signal());
    assert.equal(r1.masked, `Did ${whole} sign the lease?`);
    assert.deepEqual(ruled(r1), { ...NONE, readings: 1, masked: 1, keptHeld: 1 });
    // Below the bound, no id of the name in the summary: the registry decides. Known, held; unknown, dropped where its surface is shown.
    const below = { ...shown, ids: new Set<string>() };
    const known = await maskQuestion(asked, deps([nameOf('Velt Arrowmere', 'PERSON')], new Map([[id, 'PERSON']])), { vocabulary: below }, signal());
    assert.equal(known.masked, `Did ${whole} sign the lease?`);
    const unknown = await maskQuestion(asked, deps([nameOf('Velt Arrowmere', 'PERSON')]), { vocabulary: below }, signal());
    assert.equal(unknown.masked, asked);
});

test('@lesson rule 1 drops amounts alone: an age, a date of birth or a personal date written in words stays masked, though each of its words stands in the stores', async () => {
    const values: readonly DoubleName[] = [{ surface: 'the fifth of May', category: 'dob' }, { surface: 'late forties', category: 'age' }, { surface: 'donations', category: 'amount' }];
    const stores = vocabularyFrom(['The fifth floor may close; the late shift met in the forties hall; the donations rose.']);
    const dob = await maskQuestion('Was the claimant born on the fifth of May?', deps(values), { vocabulary: stores }, signal());
    assert.match(dob.masked, /born on \[DOB_[0-9a-f]{16}_1\]\?$/u, dob.masked);
    const age = await maskQuestion('Is the claimant in his late forties?', deps(values), { vocabulary: stores }, signal());
    assert.match(age.masked, /his \[AMOUNT_[0-9a-f]{16}_1\]\?$/u, age.masked);
    const amount = await maskQuestion('How large were the donations?', deps(values), { vocabulary: stores }, signal());
    assert.equal(amount.masked, 'How large were the donations?');
    // A number word makes it a value with a number, though each word is shown: rule 2, whose whole surface the stores do not show.
    const five = await maskQuestion('Were there five donations?', deps([{ surface: 'five donations', category: 'amount' }]), { vocabulary: vocabularyFrom(['Five went; the donations rose.']) }, signal());
    assert.deepEqual(ruled(five), { ...NONE, readings: 1, masked: 1 });
});

test('@lesson rule 1 reads every letter the stores could show: a word of circled letters inside an amount is a word no store shows, and the amount stays masked', async () => {
    const values: readonly DoubleName[] = [{ surface: 'the \u24C6\u24E4\u24D0\u24E1\u24DD donations', category: 'amount' }];
    const stores = vocabularyFrom(['The donations rose.']);
    const r = await maskQuestion('How large were the \u24C6\u24E4\u24D0\u24E1\u24DD donations?', deps(values), { vocabulary: stores }, signal());
    assert.deepEqual(ruled(r), { ...NONE, readings: 1, masked: 1 });
    assert.match(r.masked, /were \[AMOUNT_[0-9a-f]{16}_1\]\?$/u);
});

test('@lesson the nested check reads a dropped stretch\'s words on the fold: a name in circled letters inside it, held by the stores, keeps it masked', async () => {
    const names: readonly DoubleName[] = [nameOf('Quenfeld \u24CB\u24D4\u24DB\u24E3\u24E1\u24D0 Holdings', 'ORGANIZATION'), nameOf('Veltra', 'PERSON')];
    const stores = vocabularyFrom(['Quenfeld \u24CB\u24D4\u24DB\u24E3\u24E1\u24D0 Holdings paid in spring.', `${personTag('Veltra')} signed.`]);
    const r = await maskQuestion('Did Quenfeld \u24CB\u24D4\u24DB\u24E3\u24E1\u24D0 Holdings pay Veltra last spring?', deps(names), { vocabulary: stores }, signal());
    assert.ok(!r.masked.includes('\u24CB\u24D4\u24DB\u24E3\u24E1\u24D0'), r.masked);
    assert.deepEqual([r.counts.droppedSurface, r.counts.keptNested], [0, 1]);
});

test('@lesson a value the question keeps is compared as the ingest compares two writings: another case of it inside a dropped stretch keeps the stretch masked', async () => {
    // The model reads the first "velt", whatever its case, as a person, and the second as a username.
    const base = nerDouble({ names: [] });
    const positional: NerPort = {
        identity: base.identity, maxChars: base.maxChars,
        async detect(texts, s) {
            await base.detect(texts, s);
            return texts.map((t) => {
                const at = [...t.matchAll(/\bvelt\b/giu)].map((m) => m.index!);
                const out: NerSpan[] = [];
                if (at[0] !== undefined) out.push({ start: at[0], end: at[0] + 4, type: 'PERSON', category: 'person', score: 0.99 });
                if (at[1] !== undefined) out.push({ start: at[1], end: at[1] + 4, type: 'IDENTIFIER', category: 'username', score: 0.99 });
                return out;
            });
        },
    };
    const account = await mask('The account velt was locked.', deps([{ surface: 'velt', category: 'username' }]), signal());
    const stores = vocabularyFrom([account.masked, 'Velt opened the door.']);
    const r = await maskQuestion('Did Velt log in as velt yesterday?', deps([], new Map(), { ner: positional }), { vocabulary: stores }, signal());
    assert.match(r.masked, /^Did \[PERSON_[0-9a-f]{16}\] log in as \[IDENTIFIER_[0-9a-f]{16}\] yesterday\?$/u, r.masked);
    assert.equal(r.counts.keptNested, 1);
});

test('@lesson a stretch stays masked for each clause of the nested check alone: a name the registry alone knows, the stores alone hold, the question alone tags', async () => {
    const park: DoubleName = { surface: 'Odalys Quenfeld Park', category: 'site', score: 0.99 };
    const id = identify(TEST_KEYS, 'PERSON', canonicalName('Odalys Quenfeld', 'PERSON')).id;
    const shownPark = vocabularyFrom(['The Odalys Quenfeld Park opened.']);
    const registryOnly = await maskQuestion('Did Odalys Quenfeld Park open?', deps([park], new Map([[id, 'PERSON']])), { vocabulary: shownPark }, signal());
    assert.doesNotMatch(registryOnly.masked, /Odalys/u, 'the registry alone knows the name');
    const storesOnly = await maskQuestion('Did Odalys Quenfeld Park open?', deps([park]), { vocabulary: vocabularyFrom(['The Odalys Quenfeld Park opened.', `${personTag('Odalys Quenfeld')} spoke.`]) }, signal());
    assert.doesNotMatch(storesOnly.masked, /Odalys/u, 'the stores alone hold the name');
    // The question alone tags her, under a writing the stores do not show ("Odalys-Quenfeld", one canonical with the park's words).
    const questionOnly = await maskQuestion('Did Odalys Quenfeld Park open before Odalys-Quenfeld spoke?', deps([park, nameOf('Odalys-Quenfeld', 'PERSON')]), { vocabulary: shownPark }, signal());
    assert.doesNotMatch(questionOnly.masked, /Odalys/u, 'the question alone tags the name');
});

// @lesson -- red with a name handed beside the question read as the asker's (pipeline/question.ts): "my" took the tag
// of a name the registry knew, whoever wrote it, and the counts told the core what became of that name.
test('@lesson a question\'s first person stays as written, whoever asks: "Where is my lease?" keeps "my", a name handed beside it read by nothing, and no count speaks of an asker', async () => {
    const id = identify(TEST_KEYS, 'PERSON', canonicalName('Odalys Quenfeld', 'PERSON')).id;
    const known = new Map<string, NameType>([[id, 'PERSON']]);
    const stores = vocabularyFrom([`${personTag('Odalys Quenfeld')} signed the lease.`]);
    for (const handed of [{ asker: { self: 'Odalys Quenfeld' } }, { asker: { self: 'Brannoch Ellery' } }, { asker: null }, {}]) {
        const r = await maskQuestion('Where is my lease?', deps(NAMES, known), { vocabulary: stores, ...handed } as never, signal());
        assert.deepEqual([r.masked, r.anchors, r.nameKeys, r.dictionary.forms], ['Where is my lease?', [], [], []], JSON.stringify(handed));
        assert.deepEqual(Object.keys(r.counts).sort(), ['droppedSurface', 'droppedValueWords', 'keptHeld', 'keptNested', 'keptSplit', 'masked', 'readings',
            'takenHeld', 'vocabularyEntries', 'vocabularyIds', 'vocabularyKeys'], 'the reconciliation\'s counts and the summary\'s, none of an asker');
    }
    // The control: the same person named in the question takes her tag, as every name does.
    const named = await maskQuestion('Where is the lease of Odalys Quenfeld?', deps(NAMES, known), { vocabulary: stores }, signal());
    assert.equal(named.masked, `Where is the lease of ${personTag('Odalys Quenfeld')}?`);
});

// @lesson -- red with the stamp made with each question (question.ts, questionOfPlan): each word of a tool's call goes through the whole summary, a
// hundred and sixty thousand values at its bounds, for a digest that nobody reads.
test('@lesson the stamp of a question is made where it is read: no word of a tool\'s call and no filter\'s value goes through the summary\'s lists', async () => {
    let gone = 0;
    const counted = (values: Iterable<string>) => { const set = new Set(values); return Object.assign(set, { [Symbol.iterator]: () => { gone++; return set.values(); } }); };
    const vocabulary: QuestionVocabulary = { entries: counted(entriesOf(['ledger'])), keys: counted([]), ids: counted([personTag('Odalys Quenfeld').slice(8, -1)]) };
    const asked = await maskQuestion('Did Odalys Quenfeld sign the ledger?', deps(NAMES), { vocabulary }, signal());
    await maskFieldValue({ type: 'lease', field: 'holder' }, 'Odalys Quenfeld', deps(NAMES), vocabulary, signal());
    assert.equal(gone, 0);
    assert.match(asked.maskedBy.question!.summary, /^sha256:[0-9a-f]{64}$/u);
    assert.equal(gone, 3, 'each list, once, for the stamp that is read');
});

test('the summary\'s counts are the summary\'s as handed in: its phrases\' entries, its keys\' and its ids, counted', async () => {
    const keys = new Set([keyWordEntry(TEST_KEYS, { type: 'lease', field: 'tenant' }, 'lb 7', true), keyWordEntry(TEST_KEYS, { type: 'lease', field: 'tenant' }, 'lb 8', true)]);
    const stores = { entries: entriesOf(['a note', 'note', 'a']), keys, ids: new Set(['0123456789abcdef']) };
    const r = await maskQuestion('What did I sign?', deps([]), { vocabulary: stores }, signal());
    assert.deepEqual([r.counts.vocabularyEntries, r.counts.vocabularyKeys, r.counts.vocabularyIds], [3, 2, 1]);
});

test('@lesson the floor and the card are never dropped, their whole surfaces shown in the stores or not', async () => {
    const stores = vocabularyFrom(['The card 4111 1111 1111 1111 was charged.']);
    const r = await maskQuestion('Was 4111 1111 1111 1111 charged?', deps([]), { vocabulary: stores }, signal());
    assert.ok(!r.masked.includes('4111'), r.masked);
    assert.ok(r.counts.readings > 0);
    assert.deepEqual(ruled(r), { ...NONE, readings: r.counts.readings, masked: r.counts.readings }, 'every surface shown, every reading kept: the floor');
});

/**
 * A chain of street readings, each "Zk Zk1" written after the lower-case writing of the street before's first word, so that a drop of one
 * joins in its run the writing of the one before: the seed unshown by the stores, every other street shown whole.
 */
function chain(n: number): { readonly question: string; readonly phrases: Set<string> } {
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const word = (i: number) => `z${letters[i % 26]}${letters[Math.floor(i / 26) % 26]}q`;
    const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
    const parts = [`${cap(word(0))} ${cap(word(1))}`];
    for (let k = 1; k <= n; k++) parts.push(`${word(k - 1)} ${cap(word(k))} ${cap(word(k + 1))}`);
    const phrases = new Set(['which', 'of', 'then', 'is', 'nearest']);
    for (let k = 1; k <= n; k++) phrases.add(`${word(k)} ${word(k + 1)}`);
    return { question: `Which of ${parts.join(', then ')} is nearest?`, phrases };
}
/** A model that reads every pair of capitalized four-letter words as a street. */
const streets: NerPort = {
    identity: nerDouble({ names: [] }).identity,
    maxChars: nerDouble({ names: [] }).maxChars,
    async detect(texts) {
        return texts.map((t) => [...t.matchAll(/\b[A-Z][a-z]{3} [A-Z][a-z]{3}\b/gu)].map((m): NerSpan => ({ start: m.index!, end: m.index! + m[0].length, type: 'ADDRESS', category: 'street', score: 0.99 })));
    },
};

test('@lesson a chain of readings, each kept by the one before, is reconciled in work linear in its length: never every reading again each round', async () => {
    const lookups = async (n: number) => {
        const { question, phrases } = chain(n);
        const ids = new Set<string>();
        let calls = 0;
        const has = ids.has.bind(ids);
        ids.has = (id: string) => { calls += 1; return has(id); };
        const r = await maskQuestion(question, deps([], new Map(), { ner: streets }), { vocabulary: { entries: entriesOf(phrases), keys: new Set(), ids } }, signal());
        assert.equal(r.counts.keptNested, n, 'every street kept by the one before');
        assert.doesNotMatch(r.masked, /Z[a-z]{3} Z[a-z]{3}/u);
        return calls;
    };
    const [small, large] = [await lookups(24), await lookups(48)];
    assert.ok(large / small <= 2.5, `${small} lookups of the stores' ids at 24 readings, ${large} at 48`);
});

test('@lesson a question whose budget ends while it is reconciled is refused: the reconciliation reads the budget at its end, and yields to its timer', async () => {
    // The budget ends inside a short reconciliation, at its first look at the stores' entries.
    const now = new AbortController();
    const shortEntries = entriesOf(['the', 'lease']);
    const lookShort = shortEntries.has.bind(shortEntries);
    shortEntries.has = (entry: string) => { now.abort(); return lookShort(entry); };
    await assert.rejects(maskQuestion('Did Velt Arrowmere sign the lease?', deps([nameOf('Velt Arrowmere', 'PERSON')]),
        { vocabulary: { entries: shortEntries, keys: new Set(), ids: new Set() } }, now.signal), { name: 'AbortError' });
    // The budget's timer fires while a long reconciliation runs: it yields to the timer, reads the budget, and stops there, well before
    // the work the whole reconciliation does.
    const counted = () => {
        const ids = new Set<string>();
        const has = ids.has.bind(ids);
        const box = { ids, calls: 0 };
        ids.has = (id: string) => { box.calls += 1; return has(id); };
        return box;
    };
    const whole = counted();
    await maskQuestion(chain(48).question, deps([], new Map(), { ner: streets }), { vocabulary: { entries: entriesOf(chain(48).phrases), keys: new Set(), ids: whole.ids } }, signal());
    const timer = new AbortController();
    const { question, phrases } = chain(48);
    const entries = entriesOf(phrases);
    let armed = false;
    const look = entries.has.bind(entries);
    entries.has = (entry: string) => {
        if (!armed) {
            armed = true;
            setImmediate(() => timer.abort());
        }
        return look(entry);
    };
    const stopped = counted();
    await assert.rejects(maskQuestion(question, deps([], new Map(), { ner: streets }), { vocabulary: { entries, keys: new Set(), ids: stopped.ids } }, timer.signal), { name: 'AbortError' });
    assert.ok(stopped.calls < whole.calls / 2, `${stopped.calls} lookups before the stop, ${whole.calls} for the whole reconciliation`);
});

test('@lesson a group kept in a round has the groups whose windows write its identity read again: a later round keeps them, the first could not', async () => {
    // "Velt", read as a person and shown in clear by the stores, is kept in the first round: its window "Velt Arrowmere" writes the full name
    // the stores hold. "Velt Ridge", read as a place and shown in clear too, writes in its window "Velt" the person's identity, which the
    // question tags only once the first round kept it.
    const stores = vocabularyFrom([`${personTag('Velt Arrowmere')} wrote.`, 'Velt came by the Velt Ridge trail.']);
    const r = await maskQuestion('Did Velt Arrowmere visit Velt Ridge?', deps([nameOf('Velt', 'PERSON'), nameOf('Velt Ridge', 'LOCATION')]), { vocabulary: stores }, signal());
    assert.doesNotMatch(r.masked, /Velt/u, r.masked);
    assert.deepEqual(ruled(r), { ...NONE, readings: 2, masked: 2, keptNested: 2 });
});

/** A model that reads, in each text, the spans `pick` gives. */
const readsAt = (pick: (text: string) => NerSpan[]): NerPort => ({ identity: nerDouble({ names: [] }).identity, maxChars: nerDouble({ names: [] }).maxChars, async detect(texts) { return texts.map(pick); } });

test('@lesson a group a value kept in a later round reaches through a reading over its span is read again: the reading\'s value keeps it masked', async () => {
    // The first "Velt Arrowmere" read as a street, shown in clear by the stores, kept in the first round: its window writes the person the
    // stores hold. The second read as a person in two pieces -- "Velt" shown in clear, "Arrowmere" held -- and as a postcode the profile
    // releases: the postcode's value, the street's, is kept only once the first round kept the street, and keeps "Velt" masked.
    const asked = 'Did Velt Arrowmere close, and did Velt Arrowmere sign?';
    const port = readsAt((t) => {
        const a = t.indexOf('Velt Arrowmere');
        const b = t.indexOf('Velt Arrowmere', a + 1);
        return [{ start: a, end: a + 14, type: 'ADDRESS', category: 'street', score: 0.99 }, { start: b, end: b + 4, type: 'PERSON', category: 'person', score: 0.99 },
            { start: b + 5, end: b + 14, type: 'PERSON', category: 'person', score: 0.99 }, { start: b, end: b + 14, type: 'ADDRESS', category: 'postcode', score: 0.5 }];
    });
    const stores = vocabularyFrom([`${personTag('Velt Arrowmere')} wrote; ${personTag('Arrowmere')} came.`, 'Velt Arrowmere is near; Velt came.']);
    const r = await maskQuestion(asked, deps([], new Map(), { ner: port, profile: profileOf(['postcode']) }), { vocabulary: stores }, signal());
    assert.doesNotMatch(r.masked, /Velt/u, r.masked);
    assert.deepEqual(ruled(r), { ...NONE, readings: 3, masked: 3, keptNested: 2, keptHeld: 1 });
});

test('@lesson a clear run\'s words are cut at the tags\' edges: a value read inside a word leaves the rest of the word to the run, and a name it writes is found', async () => {
    // A date read at a word's start: "Velt" after it is the run's, and "Velt Arrowmere", the name the stores hold, keeps "Arrowmere" masked.
    const before = readsAt((t) => [{ start: t.indexOf('1990'), end: t.indexOf('1990') + 4, type: 'DOB', category: 'dob', score: 0.99 },
        { start: t.indexOf('Arrowmere'), end: t.indexOf('Arrowmere') + 9, type: 'PERSON', category: 'person', score: 0.99 }]);
    const held = vocabularyFrom([`${personTag('Velt Arrowmere')} wrote.`, 'Arrowmere came.']);
    const r1 = await maskQuestion('Did 1990Velt Arrowmere sign?', deps([], new Map(), { ner: before }), { vocabulary: held }, signal());
    assert.doesNotMatch(r1.masked, /Arrowmere/u, r1.masked);
    // A date read at a word's end: "Velt" before it is the run's, and "Odalys Velt" keeps "Odalys" masked.
    const after = readsAt((t) => [{ start: t.indexOf('Odalys'), end: t.indexOf('Odalys') + 6, type: 'PERSON', category: 'person', score: 0.99 },
        { start: t.indexOf('1990'), end: t.indexOf('1990') + 4, type: 'DOB', category: 'dob', score: 0.99 }]);
    const r2 = await maskQuestion('Did Odalys Velt1990 sign?', deps([], new Map(), { ner: after }), { vocabulary: vocabularyFrom([`${personTag('Odalys Velt')} wrote.`, 'Odalys came.']) }, signal());
    assert.doesNotMatch(r2.masked, /Odalys/u, r2.masked);
});

test('@lesson the reader takes a summary of entries in their own form and refuses another: a phrase in an entry\'s place, in either case, or a member more; and the vetoes of their form alone', () => {
    const body = (entries: readonly string[], more: Readonly<Record<string, unknown>> = {}, vetoes: unknown = { pairs: [], past: false }) => ({
        envelope: 'TEST envelope', proof: 'TEST proof', roots: [], knownIdentities: [], vetoes, registryGeneration: 0, profile: { version: 0, off: [] }, vocabulary: { entries, keys: [], ids: [], types: '', ...more },
        context: { subject: 'TEST-subject', workspace: 'TEST-workspace', spaces: ['TEST-space'], operation: 'search', phase: 'create', sid: '1'.repeat(64),
            clientKey: { kty: 'EC', crv: 'P-256', x: 'TEST', y: 'TEST' }, policy: { locale: 'en', forbidden: [], released: [], key: null, app: null, host: null }, currentEpoch: 1 },
    });
    const entry = entryOf(TEST_KEYS, 'quenfeld depot');
    assert.deepEqual([...readQuestionMask(body([entry])).vocabulary.entries], [entry], 'an entry in its own form');
    for (const phrase of ['quenfeld depot', 'Quenfeld Depot']) assert.throws(() => readQuestionMask(body([phrase])), { name: 'MalformedCall' }, phrase);
    assert.throws(() => readQuestionMask(body([entry], { phrases: [] })), { name: 'MalformedCall' }, 'a member more');
    const key = keyWordEntry(TEST_KEYS, { type: 'lease', field: 'tenant' }, 'quenfeld depot', true);
    assert.deepEqual([...readQuestionMask(body([entry], { keys: [key] })).vocabulary.keys], [key], 'the keys\' entries in their own list');
    for (const keys of [[key, key], ['tenant: quenfeld'], undefined]) assert.throws(() => readQuestionMask(body([entry], { keys })), { name: 'MalformedCall' }, JSON.stringify(keys));
    const [low, high] = ['0'.repeat(16), 'f'.repeat(16)];
    assert.deepEqual(readQuestionMask(body([entry], {}, { pairs: [[low, high]], past: false })).vetoes, { pairs: [[low, high]], past: false });
    for (const vetoes of [{ pairs: [[high, low]], past: false }, { pairs: [[low, high]], past: true }, { pairs: [] }]) {
        assert.throws(() => readQuestionMask(body([entry], {}, vetoes)), { name: 'MalformedCall' }, JSON.stringify(vetoes));
    }
    const { vetoes: _vetoes, ...none } = body([entry]);
    assert.throws(() => readQuestionMask(none), { name: 'MalformedCall' }, 'no vetoes');
});

test('@lesson a question\'s partial name a veto keeps apart from its full name keeps its own tag, as at an ingest; with no veto, one tag', async () => {
    const both = [nameOf('Alice Merton', 'PERSON'), nameOf('Merton', 'PERSON')];
    const [a, b] = [identify(TEST_KEYS, 'PERSON', 'alice merton').id, identify(TEST_KEYS, 'PERSON', 'merton').id];
    const vetoes = { pairs: [a < b ? [a, b] as const : [b, a] as const], past: false };
    const vetoed = await maskQuestion('Did Alice Merton pay Merton?', deps(both, new Map(), { vetoes }), { vocabulary: null }, signal());
    assert.equal(vetoed.masked, `Did ${personTag('Alice Merton')} pay ${personTag('Merton')}?`);
    const joined = await maskQuestion('Did Alice Merton pay Merton?', deps(both), { vocabulary: null }, signal());
    assert.equal(joined.masked, `Did ${personTag('Alice Merton')} pay ${personTag('Alice Merton')}?`, 'the control');
});


test('@lesson an amount a question\'s reading holds in part is masked whole, as a write masks it', async () => {
    const amounts: readonly DoubleName[] = [{ surface: '318.42', category: 'amount' }, { surface: '615', category: 'amount' }];
    const result = await maskQuestion("Who was paid 7,318.42 for the gutters, and who CHF 2'615.30?", deps(amounts), { vocabulary: null }, signal());
    assert.equal(typed(result.masked), 'Who was paid [AMOUNT] for the gutters, and who [AMOUNT]?');
});

// @lesson -- red with a question's words read only where the model reads them, by a floor of letters or a list of words (mask.ts,
// knownWords), or a word read as a name where the project's stores show it in clear (the second rule): "Wer hat Resi besucht?" sent
// in clear after "Resi Huber", "明" after "李明", "نور" after "نور حسن", "Ivo" after "Ivo Marek"; "in May" masked beside May Chen.
test('@lesson a question\'s word a known person\'s name writes is masked as a person of its own, read by the model or not, in any script and of any length, attributed to no one; one the project\'s stores show in clear, or no known name writes, stays as written', async () => {
    const person = (canonical: string): KnownIdentity => {
        const { id } = identify(TEST_KEYS, 'PERSON', canonical);
        return { id, type: 'PERSON', words: nameWordKeys(TEST_KEYS, { id, canonical }) };
    };
    const asked = async (question: string, known: readonly KnownIdentity[], vocabulary: QuestionVocabulary | null = null, read: readonly DoubleName[] = []) => {
        const result = await maskQuestion(question, questionDeps(deps(read), known, vocabulary), { vocabulary }, signal());
        return { masked: result.masked, anchors: result.anchors };
    };
    const laura = person('laura bernard');
    for (const [question, canonical, word] of [['Wer hat Resi besucht?', 'resi huber', 'Resi'], ['明来了吗？', '李明', '明'], ['هل وصلت نور اليوم؟', 'نور حسن', 'نور'],
        ['Did Ivo sign?', 'ivo marek', 'Ivo']] as const) {
        const own = personTag(word);
        assert.deepEqual(await asked(question, [person(canonical), laura]), { masked: question.replace(word, own), anchors: [own] }, question);
    }
    const resi = person('resi huber');
    assert.deepEqual(await asked('Wer hat Resi besucht?', [resi, person('resi moser')]), { masked: `Wer hat ${personTag('Resi')} besucht?`, anchors: [personTag('Resi')] },
        'two persons write it: masked as itself, as one does');
    const may = person('may chen');
    assert.deepEqual(await asked('What happened in May?', [may], vocabularyFrom(['The rent rose in May.'])), { masked: 'What happened in May?', anchors: [] },
        'the project writes it in clear: an ordinary word there');
    assert.deepEqual(await asked('What did May sign?', [may]), { masked: `What did ${personTag('May')} sign?`, anchors: [personTag('May')] }, 'the control: the stores show it not');
    // Read by no rule there: the question's counts as with no known name, which a reading the second rule drops would tell apart.
    const counted = async (known: readonly KnownIdentity[]) => (await maskQuestion('What happened in May?', questionDeps(deps([]), known, vocabularyFrom(['The rent rose in May.'])),
        { vocabulary: vocabularyFrom(['The rent rose in May.']) }, signal())).counts;
    assert.deepEqual(await counted([may]), await counted([]), 'its counts');
    assert.deepEqual(await asked('Wer hat Hansi besucht?', [resi]), { masked: 'Wer hat Hansi besucht?', anchors: [] }, 'the control: no known name writes it');
    assert.deepEqual(await asked('Wer hat Resi besucht?', []), { masked: 'Wer hat Resi besucht?', anchors: [] }, 'the control: no known name');
    assert.deepEqual(await asked('¿Quién firmó el contrato y cuándo?', [person('y tanakawa')]), { masked: '¿Quién firmó el contrato y cuándo?', anchors: [] },
        'an initial is no word of the name: "y" of "Y. Tanakawa"');
    // A script of no case writes a clitic joined before the word, between spaces: the word whole a person of its own.
    for (const [question, canonical, written] of [['هل اتصلت بنور اليوم؟', 'نور حسن', 'بنور'], ['שלחתי לדנה את החוזה?', 'דנה לוי', 'לדנה']] as const) {
        const own = personTag(written);
        assert.deepEqual(await asked(question, [person(canonical)]), { masked: question.replace(written, own), anchors: [own] }, question);
    }
    assert.deepEqual(await asked('Did Divo sign?', [person('ivo marek')]), { masked: 'Did Divo sign?', anchors: [] }, 'the control: a script with case writes no clitic so');
    assert.deepEqual(await asked('هل اتصلت بسارة اليوم؟', [person('نور حسن')]), { masked: 'هل اتصلت بسارة اليوم؟', anchors: [] }, 'the control: no known word its end');
    assert.deepEqual(await asked('请说明原因', [person('李明')]), { masked: '请说明原因', anchors: [] }, 'the control: a script that writes no space, a word of its own no clitic\'s');
});

// @lesson -- red with a clitic read as any letters before a known word, in any script of no case (mask.ts, knownWords), or an initial of an
// alphabet of no case kept among a name's words (mentionLookup.ts, personWords): "הסדנה" masked after "דנה לוי", "说明" after "李明", "आराम"
// after "राम शर्मा", each word ending in "י" after "י. כהן", "है" after "ह. सिंह", and the cost growing with the square of a word's letters.
test('@lesson a clitic is one letter of Hebrew or Arabic before a known word: a longer run before it, or a word of another script, is a word of its own, and an initial no word of the name', async () => {
    const person = (name: string): KnownIdentity => {
        const canonical = canonicalName(name, 'PERSON');
        const { id } = identify(TEST_KEYS, 'PERSON', canonical);
        return { id, type: 'PERSON', words: nameWordKeys(TEST_KEYS, { id, canonical }) };
    };
    const asked = async (question: string, known: readonly KnownIdentity[]) => (await maskQuestion(question, questionDeps(deps([]), known, null), { vocabulary: null }, signal())).masked;
    for (const [question, name] of [['מה הפתרון האחרון?', 'רון לוי'], ['איפה הסדנה?', 'דנה לוי'], ['מה השינוי?', 'נוי שרון'], ['ما هو التقرير اليومي؟', 'مي زيادة'],
        ['هل هو رسمي؟', 'مي زيادة'], ['说明，合同在哪里？', '李明'], ['请提供：证明、说明、声明。', '李明'], ['ผู้ชาย คนนั้น', 'สมชาย ใจดี'], ['고양이가 있어요', '이 민호'],
        ['क्या आप आज आ सकते हैं?', 'ए. पी. जे. अब्दुल कलाम'], ['אני רוצה לדעת מתי הפגישה שלי', 'י. כהן'], ['क्या आप आराम कर रहे हैं?', 'राम शर्मा'],
        ['यह क्या है?', 'ह. सिंह']] as const) {
        assert.equal(await asked(question, [person(name)]), question, `${question} beside ${name}`);
    }
    assert.equal(await asked('שלחתי ללוי את החוזה?', [person('דנה לוי')]), `שלחתי ${personTag('ללוי')} את החוזה?`, 'the control: one letter before it');
    const known = [person('نور حسن')];
    await assertLinearAwaited('a word of Arabic letters, a known person beside it', (text: string) => asked(text, known), (length) => 'ب'.repeat(length), 8_000, 500);
});
