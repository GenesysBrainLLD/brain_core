import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decodeMasked, ESCAPE, escapeLiterals, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { type CopiedValue, mask, maskDetailed, maskInStretches, MaskInputRefused, REDACTED, type MaskDeps, type MaskResult } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { detectAll } from '../detectors/index.ts';
import { openFamilyDictionary, sealFamilyDictionary, shapeOf } from '../codec/gbc1.ts';
import { TEST_EPOCH_KEY, FAMILY } from '../codec/testing/raw.ts';
import { NER_CONFIGURATION, NER_MODEL, WINDOW_PLAN } from '../ner/model.ts';
import { NerRefused, NerTimedOut, NerUnavailable, type NerPort, type NerSpan } from '../ner/port.ts';
import { nameOf, nerDouble, type NerDoubleOptions } from '../ner/testing/nerDouble.ts';
import { windowsOf, type WindowPlan } from '../ner/windows.ts';
import { detectSpaced, wordsSpaced } from '../ner/spaced.ts';
import type { FamilyDictionary, NameType } from '../entities.ts';
import { DEFAULT_PROFILE, profileOf, TAG_TYPE, type Reading } from '../categories.ts';
import { READ_ALONE, SPAN_WORDS } from './alone.ts';
import { WORD_KEYS_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { identify } from '../tags/identity.ts';
import { keysOf } from '../identity/keys.ts';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import { mentionLookupPairs, wordKey } from '../tags/mentionLookup.ts';
import { urlWritingCanonical } from './urls.ts';
import { readAmount } from '../compute/amounts.ts';

// The composition's suite runs on the NER's double (services/masker/src/ner/testing/nerDouble.ts) through the NER's
// windows (services/masker/src/ner/windows.ts, WINDOW_PLAN), as the product does: the double finds the names a test
// gives it, as whole words in any case, at every occurrence or the first, and refuses and fails as the real model does.

/** A fixed source of randomness: the namespace of every write the same, so that two runs compare byte for byte. */
const fixedRandom = (byte: number) => (n: number) => new Uint8Array(n).fill(byte);
const windowed = (plan: WindowPlan) => (port: NerPort, text: string, signal: AbortSignal) => detectSpaced(port, text, plan, signal);
const names = (...pairs: ReadonlyArray<readonly [string, NameType]>) => pairs.map(([surface, type]) => nameOf(surface, type));
/** A value the model reads, past its reading's threshold: an address, a date of birth -- the model's, no rule's. */
const value = (surface: string, category: 'address' | 'dob') => ({ surface, category, score: 0.95 }) as const;

function deps(options: NerDoubleOptions = {}, random: (n: number) => Uint8Array = fixedRandom(7), plan: WindowPlan = WINDOW_PLAN): MaskDeps & { ner: ReturnType<typeof nerDouble> } {
    return { keys: TEST_KEYS, ner: nerDouble(options), findNames: windowed(plan), windowPlan: plan, rootGeneration: 0, random };
}
const signal = () => new AbortController().signal;

/** The rehydration of a masked text with its own write's dictionary: forms by id, Tier 3 values by namespace and counter. */
function decodeWith(result: MaskResult, dictionary: FamilyDictionary = result.dictionary): string {
    return decodeMasked(result.masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        if (tag.kind === 'tier3' && tag.namespace === result.namespace) {
            return dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined;
        }
        return undefined;
    });
}
const tagsOf = (masked: string) => parseTags(masked).map((t) => masked.slice(t.start, t.end));
const typesOf = (masked: string) => tagsOf(masked).map((t) => t.slice(1, t.indexOf('_')));

test('@lesson a partial name a veto keeps apart from its page\'s full name keeps its own tag; the same page with no veto, one tag', async () => {
    const text = 'Alice Merton met Merton, the carpenter, who is another person.';
    const options = { names: names(['Alice Merton', 'PERSON'], ['Merton', 'PERSON']) };
    const [a, b] = [identify(TEST_KEYS, 'PERSON', 'alice merton').id, identify(TEST_KEYS, 'PERSON', 'merton').id];
    const vetoed = await mask(text, { ...deps(options), vetoes: { pairs: [a < b ? [a, b] : [b, a]], past: false } }, signal());
    assert.deepEqual(tagsOf(vetoed.masked), [`[PERSON_${a}]`, `[PERSON_${b}]`]);
    assert.deepEqual(vetoed.counts.coreference, { linked: 0, ambiguous: 0, unresolved: 0, later: 0, vetoed: 1 });
    const joined = await mask(text, deps(options), signal());
    assert.deepEqual(tagsOf(joined.masked), [`[PERSON_${a}]`, `[PERSON_${a}]`], 'the control: no veto, the surname takes the full name\'s tag');
    // A call past its vetoes links no partial name.
    const past = await mask(text, { ...deps(options), vetoes: { pairs: [], past: true } }, signal());
    assert.deepEqual(tagsOf(past.masked), [`[PERSON_${a}]`, `[PERSON_${b}]`]);
});

test('@lesson a partial name after its full name takes the full name\'s tag, whether the model gives every occurrence or the first', async () => {
    const text = 'Alice Walker met Robert Stone. Later Alice called Robert about the Paris office.';
    const options = { names: names(['Alice Walker', 'PERSON'], ['Robert Stone', 'PERSON'], ['Paris', 'LOCATION']) };
    const every = await mask(text, deps(options), signal());
    const first = await mask(text, deps({ ...options, occurrences: 'first' }), signal());
    assert.equal(first.masked, every.masked, 'the same answer whatever the model repeats');
    const tags = tagsOf(every.masked);
    assert.equal(tags.length, 5);
    assert.equal(tags[2], tags[0], 'Alice is Alice Walker');
    assert.equal(tags[3], tags[1], 'Robert is Robert Stone');
    assert.deepEqual(every.counts.coreference, { linked: 2, ambiguous: 0, unresolved: 0, later: 0, vetoed: 0 });
    assert.equal(every.anchors.length, 3);
});

test('@lesson the full name in capitals, in lower case and with a double space is one tag', async () => {
    const text = 'ALICE WALKER, alice walker and Alice  Walker signed the Acme Corp contract.';
    const result = await mask(text, deps({ names: names(['Alice Walker', 'PERSON'], ['Alice  Walker', 'PERSON'], ['Acme Corp', 'ORGANIZATION']) }), signal());
    const tags = tagsOf(result.masked);
    assert.deepEqual(new Set(tags.slice(0, 3)).size, 1);
    assert.equal(tags.length, 4);
    // The dictionary keeps every surface of the entity, in the order they stand; the first, its form to show, is what a tag is given back
    // as, whatever surface comes after.
    const id = tags[0]!.slice(tags[0]!.indexOf('_') + 1, -1);
    assert.deepEqual(result.dictionary.forms.filter((f) => f.id === id).map((f) => f.form), ['ALICE WALKER', 'alice walker', 'Alice  Walker']);
    assert.equal(result.dictionary.forms.find((f) => f.id === id)?.form, 'ALICE WALKER');
});

test('@lesson a first name alone after the full name takes its tag; the amount and the address are Tier 3', async () => {
    const text = 'Maria Bianchi paid 1,250.75 euros to Maria for the house at 10 Rome Road, London N1 9GU.';
    const result = await mask(text, deps({ names: [...names(['Maria Bianchi', 'PERSON'], ['London', 'LOCATION']), value('10 Rome Road, London N1 9GU', 'address')] }), signal());
    const tags = tagsOf(result.masked);
    assert.deepEqual(typesOf(result.masked), ['PERSON', 'AMOUNT', 'PERSON', 'ADDRESS']);
    assert.equal(tags[2], tags[0]);
    assert.equal(result.dictionary.tier3.length, 2);
});

test('an ADDRESS the model reads holds the place inside it: one Tier 3 tag, the place inside the address', async () => {
    const text = 'She lives at 742 Evergreen Terrace, Springfield, IL 62704.';
    const result = await mask(text, deps({ names: [...names(['Springfield', 'LOCATION']), value('742 Evergreen Terrace, Springfield, IL 62704', 'address')] }), signal());
    assert.deepEqual(typesOf(result.masked), ['ADDRESS']);
    assert.deepEqual(result.dictionary.tier3.map((v) => v.value), ['742 Evergreen Terrace, Springfield, IL 62704']);
    assert.deepEqual([result.anchors.length, result.identities.length], [0, 0]);
    // The control: the same place outside an address is the model's LOCATION.
    assert.deepEqual(typesOf((await mask('She moved to Springfield.', deps({ names: names(['Springfield', 'LOCATION']) }), signal())).masked), ['LOCATION']);
});

test('a name that loses to a name keeps what no winner covers: the city the model read across a company is masked', async () => {
    // No rule reads a company: here the model reads it, higher than the city it reads across its last word.
    const text = 'CARD PAYMENT REDWOOD TEXTILES LTD LYON \u00a38.00';
    const result = await mask(text, deps({ overlapping: true, names: [{ surface: 'REDWOOD TEXTILES LTD', category: 'organization', score: 0.9 },
        { surface: 'LTD LYON', category: 'city', score: 0.6 }] }), signal());
    assert.deepEqual(typesOf(result.masked), ['ORGANIZATION', 'LOCATION', 'AMOUNT']);
    assert.ok(!result.masked.includes('LYON'));
    assert.deepEqual(result.dictionary.forms.map((f) => f.form), ['REDWOOD TEXTILES LTD', 'LYON']);
});

test('decode(mask(escape(x))) = x, with a span over an escape, and through the codec: sealed, opened, decoded', async () => {
    const x = 'Payments from [ACME_1] Holdings reached Zorabel Nuvvik (zorabel@example.com, 020 7946 0958) on Monday;'
        + ` she lives at 12 Mill Close, Leeds LS1 4AB, paid $1,250.75 and wrote [PERSON_0123456789abcdef] and ${ESCAPE} by hand.`;
    const result = await mask(x, deps({ names: names([`${ESCAPE}ACME_1] Holdings`, 'ORGANIZATION'], ['Zorabel Nuvvik', 'PERSON']) }), signal());
    assert.equal(decodeWith(result), x);
    // The literal the user wrote in a tag's shape is escaped: no anchor of it, and the span over the escape is a name.
    assert.ok(!result.anchors.includes('[PERSON_0123456789abcdef]'));
    assert.ok(result.dictionary.forms.some((f) => f.form === '[ACME_1] Holdings'));
    const pieces = sealFamilyDictionary(TEST_EPOCH_KEY, 1, { ...FAMILY, namespace: result.namespace }, result.dictionary, shapeOf([result.masked], result.namespace, true), randomBytes);
    const opened = openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, namespace: result.namespace }, pieces);
    assert.equal(decodeWith(result, opened), x);
    // The positive control: a dictionary that is not this write's leaves its tags as written.
    assert.notEqual(decodeWith(result, { tier3: [], forms: [] }), x);
});

test('two writes, two namespaces: the same text twice, for two Spaces or a reingestion, never shares a Tier 3 tag', async () => {
    const text = 'Rent of $1,450.00 for 12 Mill Close, Leeds LS1 4AB, paid by Zorabel Nuvvik.';
    const options = { names: [...names(['Zorabel Nuvvik', 'PERSON']), value('12 Mill Close, Leeds LS1 4AB', 'address')] };
    const a = await mask(text, deps(options, randomBytes), signal());
    const b = await mask(text, deps(options, randomBytes), signal());
    assert.notEqual(a.namespace, b.namespace);
    assert.deepEqual(a.anchors, b.anchors, 'the identities are the project\'s, the same in every write');
    const tier3 = (r: MaskResult) => parseTags(r.masked).filter((t) => t.kind === 'tier3').map((t) => r.masked.slice(t.start, t.end));
    assert.equal(tier3(a).length, 2);
    assert.equal(tier3(a).filter((t) => tier3(b).includes(t)).length, 0);
    // The positive control: the same randomness, the same namespace -- the namespace is the randomness's, nothing else's.
    assert.equal((await mask(text, deps(options, fixedRandom(9)), signal())).namespace, (await mask(text, deps(options, fixedRandom(9)), signal())).namespace);
});

test('the same value in one write reuses its counter; each type counts from 1', async () => {
    const text = 'Paid $45.00, then $45.00 again and $12.50; ship to 12 Mill Close, Leeds LS1 4AB; DOB: 03/14/1985.';
    const result = await mask(text, deps({ names: [value('12 Mill Close, Leeds LS1 4AB', 'address'), value('03/14/1985', 'dob')] }), signal());
    const tier3 = parseTags(result.masked).filter((t) => t.kind === 'tier3');
    assert.deepEqual(tier3.map((t) => (t.kind === 'tier3' ? `${t.type}${t.counter}` : '')), ['AMOUNT1', 'AMOUNT1', 'AMOUNT2', 'ADDRESS1', 'DOB1']);
    assert.deepEqual(result.dictionary.tier3.map((v) => [v.type, v.counter, v.value]),
        [['AMOUNT', 1, '$45.00'], ['AMOUNT', 2, '$12.50'], ['ADDRESS', 1, '12 Mill Close, Leeds LS1 4AB'], ['DOB', 1, '03/14/1985']]);
});

test('the small detectors through mask(): each its type, the card redacted and counted, nothing of it kept', async () => {
    const text = 'Mail jane.doe@example.com, see www.example.co.uk, IBAN GB82 WEST 1234 5698 7654 32, SSN 123-45-6789, card 4111 1111 1111 1111.';
    const result = await mask(text, deps(), signal());
    assert.deepEqual(typesOf(result.masked), ['EMAIL', 'DOMAIN', 'IDENTIFIER', 'IDENTIFIER', 'CARD']);
    assert.ok(result.masked.includes('[CARD_*1111]'));
    assert.equal(result.counts.cards, 1);
    const kept = JSON.stringify(result);
    assert.ok(!kept.includes('4111 1111 1111 1111') && !kept.includes('4111111111111111'), 'the number is nowhere');
    assert.ok(kept.includes('jane.doe@example.com'), 'the control: a value the dictionary keeps is found by the same search');
    assert.equal(result.identities.filter((i) => i.type === 'IDENTIFIER').length, 2);
});

test('the jurisdictions\' phones: one tag a number, with and without its country code; a number not taken is masked all the same', async () => {
    // The phones are the model's, no rule's: each one's key reads its region.
    const text = 'Call +1 415 555 0132 or (415) 555-0132; London on 020 7946 0958 or +44 20 7946 0958; Sydney 0412 345 678 or +61 412 345 678.';
    const phones = ['+1 415 555 0132', '(415) 555-0132', '020 7946 0958', '+44 20 7946 0958', '0412 345 678', '+61 412 345 678'];
    const result = await mask(text, deps({ names: phones.map((surface) => ({ surface, category: 'phone' as const, score: 0.95 })) }), signal());
    const tags = tagsOf(result.masked);
    assert.equal(tags.length, 6);
    assert.equal(tags[0], tags[1]);
    assert.equal(tags[2], tags[3]);
    assert.notEqual(tags[4], tags[5], 'neither shape and E.164: two identities, a declared limit');
    assert.ok(tags.every((t) => t.startsWith('[PHONE_')));
});

test('a name a window cut crosses is taken once through mask(); without the overlap the same proof is red', async () => {
    // The first window ends at its last whitespace, here the space inside the name; the second starts the overlap back, reads the name
    // whole, and holds its start in its core. After the name one word, joined by its hyphen, few of the model's tokens: a run of marks
    // there would be a word each, two tokens each, and the windows would be cut by their tokens.
    const filler = 'lorem '.repeat(483);
    const text = `${filler}Zorabel Nuvvik-${'x'.repeat(1500)} end.`;
    const name = { start: filler.length, end: filler.length + 'Zorabel Nuvvik'.length };
    const [one, two] = windowsOf(text, WINDOW_PLAN);
    assert.ok(name.start < one!.end && one!.end < name.end, 'the cut is inside the name');
    assert.ok(two!.start < name.start && two!.coreStart <= name.start);
    const options = { names: names(['Zorabel Nuvvik', 'PERSON']) };
    const d = deps(options);
    const { result, spans } = await maskDetailed(text, d, signal());
    assert.deepEqual(d.ner.calls.map((c) => [c.kind, c.texts.length]), [['detect', 2]], 'two windows, one call');
    assert.deepEqual(spans.map((s) => [s.start, s.end, s.type]), [[name.start, name.end, 'PERSON']]);
    assert.ok(!/Zorabel|Nuvvik/.test(result.masked));
    // The control: with no overlap the window that reads the name whole starts at it, short of its own core, and the
    // window before reads half of it: the name is lost.
    const lost = await maskDetailed(text, deps(options, fixedRandom(7), { ...WINDOW_PLAN, overlap: 0 }), signal());
    assert.equal(lost.spans.length, 0);
    assert.ok(lost.result.masked.includes('Zorabel Nuvvik'));
});

test('the model refusing, unavailable or past the deadline makes mask() reject: never a text with a name in clear', async () => {
    const text = 'Alice Walker met Bob Stone.';
    const options = { names: names(['Alice Walker', 'PERSON']) };
    // Refused: the double refuses a text past its maxChars, as the runtime does; read here whole, without windows.
    const whole = async (port: NerPort, t: string, s: AbortSignal) => (await port.detect([t], s))[0]!;
    await assert.rejects(mask(`${text} ${'x'.repeat(40)}`, { ...deps({ ...options, maxChars: 40 }), findNames: whole }, signal()), NerRefused);
    // A window plan wider than the port reads is refused before any call.
    await assert.rejects(mask(text, deps({ ...options, maxChars: 40 }), signal()), RangeError);
    await assert.rejects(mask(text, deps({ ...options, fail: 'unavailable' }), signal()), NerUnavailable);
    // Past the deadline: the caller's deadline is a timer on its signal, under mock.timers; the model hangs.
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const deadline = () => { const c = new AbortController(); setTimeout(() => c.abort(), 1000); return c.signal; };
        const hanging = deps({ ...options, fail: 'hang' });
        const pending = mask(text, hanging, deadline());
        let settled = false;
        void pending.then(() => { settled = true; }, () => { settled = true; });
        assert.equal(hanging.ner.calls.length, 1, 'the model was asked');
        mock.timers.tick(999);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(settled, false, 'nothing before the deadline');
        mock.timers.tick(1);
        await assert.rejects(pending, NerTimedOut);
        // The permission: under the same deadline, not reached, the model answering is masked.
        assert.ok((await mask(text, deps(options), deadline())).masked.startsWith('[PERSON_'));
    } finally {
        mock.timers.reset();
    }
    // The permission: the same call with the model answering is masked.
    assert.ok((await mask(text, deps(options), signal())).masked.startsWith('[PERSON_'));
});

test('a text that is not well-formed UTF-16 is refused at the door, before the model: a refusal of the input, never a model failure', async () => {
    const d = deps({ names: names(['Alice Walker', 'PERSON']) });
    const refusedInput = (e: unknown) => e instanceof MaskInputRefused && e.code === 'ill_formed_utf16';
    await assert.rejects(mask(`Alice Walker ${String.fromCharCode(0xd83d)} paid`, d, signal()), refusedInput);
    await assert.rejects(mask(`${String.fromCharCode(0xdc00)}Alice Walker`, d, signal()), refusedInput);
    assert.equal(d.ner.calls.length, 0, 'the model never read it');
    // The permission: with a well-formed astral character beside it, a name is masked as in the text without one.
    const emoji = String.fromCodePoint(0x1f389);
    const result = await mask(`${emoji} Alice Walker paid ${emoji}`, d, signal());
    const plain = await mask('Alice Walker paid', deps({ names: names(['Alice Walker', 'PERSON']) }), signal());
    assert.equal(result.masked, `${emoji} ${plain.anchors[0]} paid ${emoji}`);
    assert.ok(d.ner.calls.length > 0, 'the control: the same double counts the calls it is given');
});

test('a value over 1,024 bytes is [REDACTED]: no identity, no form, counted', async () => {
    const name = 'Zorabel ' + 'Nuvvik'.repeat(200);
    const result = await mask(`Meet ${name} today.`, deps({ names: names([name, 'ORGANIZATION']) }), signal());
    assert.equal(result.masked, `Meet ${REDACTED} today.`);
    assert.equal(result.counts.redactedLarge, 1);
    assert.deepEqual([result.identities.length, result.dictionary.forms.length, result.anchors.length], [0, 0, 0]);
    assert.equal(parseTags(result.masked).length, 0, '[REDACTED] is no tag');
});

test('the permission: a name of exactly 1,024 bytes is a name, tagged and kept in the dictionary', async () => {
    const name = `Zorabel ${'n'.repeat(1016)}`;
    assert.equal(Buffer.byteLength(name, 'utf8'), 1024);
    const result = await mask(`Meet ${name} today.`, deps({ names: names([name, 'ORGANIZATION']) }), signal());
    assert.equal(result.counts.redactedLarge, 0);
    assert.deepEqual(result.dictionary.forms.map((f) => f.form), [name]);
});

test('a canonical over 1,024 bytes is [REDACTED] though its surface is under: NFKC can make a name longer', async () => {
    const name = String.fromCodePoint(0xfdfa).repeat(300);
    assert.ok(Buffer.byteLength(name, 'utf8') <= 1024);
    const result = await mask(`Meet ${name} today.`, deps({ names: names([name, 'ORGANIZATION']) }), signal());
    assert.equal(result.masked, `Meet ${REDACTED} today.`);
    assert.equal(result.counts.redactedLarge, 1);
});

test('@lesson a new name\'s tag type is its reading\'s, read in its context, in the one call that reads the text: no second call on the bare name', async () => {
    const d = deps({
        names: [{ surface: 'Alice Walker', category: 'person' }, { surface: 'Acme Holdings', category: 'organization' }, { surface: 'Leeds', category: 'city' },
            { surface: 'Yorkshire', category: 'region' }, { surface: 'Kirkstall Abbey', category: 'site' }],
    });
    const result = await mask('Alice Walker of Acme Holdings, in Leeds, Yorkshire, by Kirkstall Abbey; Alice again.', d, signal());
    // Each name under its reading's type; the partial mention a person by the propagation of the person it is part of.
    assert.deepEqual(typesOf(result.masked), ['PERSON', 'ORGANIZATION', 'LOCATION', 'LOCATION', 'LOCATION', 'PERSON']);
    assert.deepEqual(d.ner.calls.map((c) => c.kind), ['detect'], 'the model is asked once, to read the text');
    assert.equal(result.counts.proposed, 6, 'each new canonical proposes its type, the partial mention\'s too');
    // The same name read as another category in another text is that category's type: the context decides, not the name alone.
    const asPlace = await mask('Acme Holdings is a hamlet.', deps({ names: [{ surface: 'Acme Holdings', category: 'city' }] }), signal());
    assert.deepEqual(typesOf(asPlace.masked), ['LOCATION']);
});

test('every name gets its ml1_ pairs, whatever its type; the stamp names the model, its configuration and the windows, and no filter', async () => {
    const d = deps({ names: names(['Alice Walker', 'PERSON'], ['Acme Holdings', 'ORGANIZATION']) });
    const result = await mask('Alice Walker joined Acme Holdings.', d, signal());
    assert.equal(new Set(result.mentionLookup.map((p) => p.id)).size, 2);
    assert.deepEqual(result.maskedBy.ner, { ...d.ner.identity, configuration: NER_CONFIGURATION });
    assert.deepEqual(result.maskedBy.windows, WINDOW_PLAN);
    assert.equal(result.maskedBy.privacyFilter, null);
    assert.equal(result.maskedBy.schema, 'gbtag/1');
});

test('the permission: a text with no entity and no tag form comes back as it was', async () => {
    const text = 'The meeting moved to the afternoon [1], see the notes [Smith 2020].';
    const result = await mask(text, deps(), signal());
    assert.equal(result.masked, text);
    assert.deepEqual([result.anchors.length, result.dictionary.tier3.length, result.identities.length], [0, 0, 0]);
});

test('the spans for the measures are over the clear text, the escape mapped back, each with what found it', async () => {
    const text = `${ESCAPE}${ESCAPE} Zorabel Nuvvik paid $5.00; Nuvvik signed.`;
    const { spans } = await maskDetailed(text, deps({ names: names(['Zorabel Nuvvik', 'PERSON']) }), signal());
    assert.deepEqual(spans.map((s) => [text.slice(s.start, s.end), s.type, s.source]),
        [['Zorabel Nuvvik', 'PERSON', 'ner'], ['$5.00', 'AMOUNT', 'detector'], ['Nuvvik', 'PERSON', 'propagated']]);
});

test('the time of each stage, when a clock is handed in; none is read otherwise', async () => {
    let ticks = 0;
    const options = { names: names(['Alice Walker', 'PERSON']) };
    const timed = await maskDetailed('Alice Walker paid $5.00.', { ...deps(options), clock: () => ticks++ }, signal());
    assert.deepEqual(Object.keys(timed.timings).sort(), ['canonicals', 'coreference', 'detectors', 'escape', 'lookup', 'ner', 'stages', 'tags', 'types']);
    assert.ok(Object.values(timed.timings).every((t) => t === 1), JSON.stringify(timed.timings));
    const untimed = await maskDetailed('Alice Walker paid $5.00.', deps(options), signal());
    assert.ok(Object.values(untimed.timings).every((t) => t === 0));
    assert.equal(untimed.result.masked, timed.result.masked);
});

test('every detector runs unless a measure leaves one out: the IBAN rule weighed against the NER', async () => {
    const text = 'Pay to IBAN GB82 WEST 1234 5698 7654 32 by Friday.';
    const all = await mask(text, deps(), signal());
    assert.equal(all.anchors.length, 1, 'the IBAN rule takes the IBAN');
    const without = await mask(text, { ...deps(), detect: (t) => detectAll(t).filter((s) => s.detector !== 'iban') }, signal());
    assert.equal(without.anchors.length, 0);
});

test('@lesson the coreference reads persons by the type their identities are saved under: a full name the registry saved as another type links no partial name', async () => {
    const text = 'Alice Walker met the board. Later Alice called.';
    const id = (await mask(text, deps({ names: names(['Alice Walker', 'PERSON']) }), signal())).identities.find((i) => i.canonical === 'alice walker')!.id;
    for (const [saved, linked] of [['ORGANIZATION', false], ['PERSON', true]] as const) {
        const result = await mask(text, { ...deps({ names: names(['Alice Walker', 'PERSON']) }), knownTypes: new Map([[id, saved]]) }, signal());
        const tags = tagsOf(result.masked);
        assert.equal(tags.length, 2, result.masked);
        assert.equal(tags[1] === tags[0], linked, `saved ${saved}: Alice ${linked ? 'is' : 'is not'} Alice Walker`);
        assert.deepEqual(result.counts.coreference, { linked: linked ? 1 : 0, ambiguous: 0, unresolved: linked ? 0 : 1, later: 0, vetoed: 0 });
    }
});

test('@lesson a name whose canonical is empty names nothing: its text stays, counted, and the rest of the write is masked', async () => {
    // A possessive alone, which the real model gave as a person ("To: ’s"), and a modifier apostrophe, a letter the canonical's rules
    // remove: each leaves an empty canonical, which must not make mask() reject the whole text.
    for (const surface of ['’s', 'ʼ']) {
        const result = await mask(`To: ${surface} and Alice Walker.`, deps({ names: names([surface, 'PERSON'], ['Alice Walker', 'PERSON']) }), signal());
        assert.equal(result.counts.emptyCanonical, 1, surface);
        assert.ok(result.masked.startsWith(`To: ${surface} and [PERSON_`), result.masked);
        assert.equal(result.anchors.length, 1);
    }
    assert.equal((await mask('To: Alice Walker.', deps({ names: names(['Alice Walker', 'PERSON']) }), signal())).counts.emptyCanonical, 0);
});

test('@lesson two spans that meet inside a doubled escape never overlap: the decode gives the clear U+27E6 back once', async () => {
    // The borders move off a doubled escape before the precedence decides: moved after it, two such spans could overlap on the escape, both
    // values hold the U+27E6, and the decode give it twice.
    const clear = `Acme${ESCAPE}Bob Stone signed.`;
    const result = await mask(clear, deps({ names: names([`Acme${ESCAPE}`, 'ORGANIZATION'], [`${ESCAPE}Bob Stone`, 'PERSON']) }), signal());
    assert.equal(decodeWith(result), clear);
    assert.equal(tagsOf(result.masked).length, 2, result.masked);
});

test('a user\'s literal U+27E6 at a name\'s border: the span never starts nor ends inside the doubled escape', async () => {
    const before = `${ESCAPE}Acme Holdings paid.`;
    const starting = await mask(before, deps({ names: names([`${ESCAPE}Acme Holdings`, 'ORGANIZATION']) }), signal());
    assert.equal(decodeWith(starting), before);
    assert.ok(starting.masked.startsWith('[ORGANIZATION_'), starting.masked);
    // Ending between the halves, with no span starting there: the value would hold half the escape, and the decode give
    // "Acme[[" for "Acme⟦".
    const after = `Acme${ESCAPE} signed.`;
    const ending = await mask(after, deps({ names: names([`Acme${ESCAPE}`, 'ORGANIZATION']) }), signal());
    assert.equal(decodeWith(ending), after);
    assert.ok(ending.masked.startsWith('[ORGANIZATION_') && ending.masked.endsWith('] signed.'), ending.masked);
});

test('@lesson the user\'s bracket before a tag is written back as the bracket: no escape is left right before a tag', async () => {
    // The escape is the bracket's while a tag form follows it; once a span takes the form, the bracket stands before a tag,
    // and is written back as itself. Taken into the span, the bracket is the value's, and the canonical leaves it out.
    const clear = 'Invoice from [Acme_Corp] attached; see [Acme_Corp].';
    const result = await mask(clear, deps({ names: names(['Acme_Corp', 'ORGANIZATION']) }), signal());
    assert.ok(!result.masked.includes(`${ESCAPE}[`), result.masked);
    assert.equal(decodeWith(result), clear);
    assert.equal(result.identities[0]!.canonical, 'acme corp');
});

test('on texts dense in brackets and escapes, each name with one surface: the decode is the clear', async () => {
    let seed = 20261027;
    const next = (n: number) => { seed = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) + 0x6d2b79f5) >>> 0; return seed % n; };
    const pool = ['Acme_Corp', 'Zorabel', 'Quayside Ltd', 'Harrow Mills', 'Velta_Group'];
    const pieces = ['[', ']', ESCAPE, `${ESCAPE}${ESCAPE}`, '[X_', '[NOTE_1]', ' ', ' paid ', ', ', '_', 'A_'];
    let withEscape = 0;
    for (let n = 0; n < 300; n++) {
        const used = pool.filter(() => next(2) === 0);
        let clear = '';
        for (let k = 0; k < 12; k++) clear += next(3) === 0 && used.length > 0 ? used[next(used.length)]! : pieces[next(pieces.length)]!;
        const result = await mask(clear, deps({ names: names(...used.map((u) => [u, 'ORGANIZATION'] as const)) }), signal());
        assert.equal(decodeWith(result), clear, JSON.stringify(clear));
        if (result.masked.includes(ESCAPE) && result.anchors.length > 0) withEscape++;
    }
    assert.ok(withEscape > 50, `${withEscape} texts with an escape beside a tag: the property is not vacuous`);
});

test('@lesson a name propagates only where its clear text stands: never onto the user\'s own bracket before a tag form', async () => {
    // The model's surface starts on the second half of a doubled escape, a clear U+27E6. Propagated before its border moves off, it would
    // reach the user's escaped bracket before "Bob_Stone", the same escaped characters for another clear text, and the decode would give
    // "⟦Bob_Stone]" for "[Bob_Stone]".
    const clear = `See [Bob_Stone] and Zorabel${ESCAPE}Bob too.`;
    const result = await mask(clear, deps({ names: names([`${ESCAPE}Bob`, 'PERSON'], [`Zorabel${ESCAPE}`, 'PERSON']) }), signal());
    assert.equal(decodeWith(result), clear);
    assert.ok(result.masked.startsWith(`See ${ESCAPE}Bob_Stone] and `), result.masked);
});

test('@lesson a saved type is decided before the coreference rewrites a canonical: a full name keeps its own reading\'s type', async () => {
    // The partial name, a person by the registry, is read twice as an organization here; the full name, new, once as a person. Typed
    // after the rewrite, the full name would take the type of the readings linked to it.
    const text = 'Alice Walker paid. Later Alice called, and Alice agreed.';
    const alice = (await mask('Alice called.', deps({ names: names(['Alice', 'PERSON']) }), signal())).identities.find((i) => i.canonical === 'alice')!.id;
    const result = await mask(text, { ...deps({ names: names(['Alice', 'ORGANIZATION'], ['Alice Walker', 'PERSON']) }), knownTypes: new Map([[alice, 'PERSON']]) }, signal());
    const tags = tagsOf(result.masked);
    assert.equal(tags.length, 3, result.masked);
    assert.deepEqual([tags[1], tags[2]], [tags[0], tags[0]], 'Alice is Alice Walker');
    assert.ok(tags[0]!.startsWith('[PERSON_'), result.masked);
});

// @lesson -- red with a username's reading of a name's words taking the tag over the person's (readings.ts, surer; spans.ts, HANDLE_AS_NAME):
// "Thanks, Joe Brandt" masked as an identifier, apart from the person it names; red with a handle's own writing losing its username, or a
// reading across a line's end ("Order number", a line, "4821") taken for a name's words.
test('@lesson a username\'s reading of words a name writes -- letters alone, or words a space parts -- goes after any other reading of them, the person\'s writing the tag, whatever their scores; a handle written as one keeps the username\'s', async () => {
    const text = 'Thanks, Joe Brandt and Joe. Ping jbrandt_42 or jbrandt42 later.\nOrder number\n4821 sent.';
    const read = (surface: string, category: Reading, score: number) => ({ surface, category, score });
    const options = { overlapping: true, names: [read('Joe Brandt', 'username', 0.95), read('Joe Brandt', 'person', 0.5), read('Joe', 'username', 0.95), read('Joe', 'person', 0.5),
        read('jbrandt_42', 'username', 0.95), read('jbrandt_42', 'person', 0.5), read('jbrandt42', 'username', 0.95), read('jbrandt42', 'person', 0.5),
        read('Order number\n4821', 'username', 0.95), read('4821', 'amount', 0.5)] };
    const result = await mask(text, deps(options), signal());
    assert.deepEqual(typesOf(result.masked), ['PERSON', 'PERSON', 'IDENTIFIER', 'IDENTIFIER', 'IDENTIFIER'], result.masked);
});

// @lesson -- red with the names read alone asked where the profile releases every name they add and the registry knows none (mask.ts,
// plan): a model's call more on a request's path for nothing; red with them never asked where the registry knows a name.
test('@lesson the names read alone are not asked where the profile leaves organizations and places in clear and the registry knows no name; asked where it masks them or knows one', async () => {
    const asked = async (extra: Partial<MaskDeps>) => (await mask('Paid Kestrel Holdings Group today.', { ...deps({ names: [{ surface: 'Kestrel', category: 'organization' }] }), ...extra },
        signal())).counts.aloneTexts;
    const off = profileOf(READ_ALONE);
    assert.deepEqual([await asked({}), await asked({ profile: off }), await asked({ profile: off, knownTypes: new Map([['0'.repeat(16), 'ORGANIZATION']]) })], [1, 0, 1]);
});

// @lesson -- red with the words that the model took for a card read again where a run is alone (mask.ts, plan; alone.ts): the shop on a statement's line
// in clear; red with a call of their own; red with them unread where the profile masks persons alone, a person's name among them in clear; red with
// a kind read with no context weighed beside the text's (score), or taken for a person the text reads (personForms): a company's name a person's.
test('@lesson a name on a statement\'s line that the model took for a card with no number is masked, in the one call that reads names alone, wherever the profile masks a name it may be', async () => {
    const base = nerDouble();
    const calls: string[][] = [];
    const port = (as: Reading): NerPort => ({
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => (calls.push([...texts]), texts.map((t) => ['PYRALIS', 'Kestrel', 'Kestrel Holdings Group'].flatMap((surface) => {
            const at = t.indexOf(surface), category: Reading = surface !== 'PYRALIS' ? 'organization' : t === surface ? as : 'card';
            return at < 0 || (surface.length > 7 && t !== surface) ? [] : [{ start: at, end: at + surface.length, type: TAG_TYPE[category], category, score: 0.9 }];
        }))),
    });
    const masked = async (as: Reading, extra: Partial<MaskDeps> = {}) => { calls.length = 0; const { masked: text, counts } = await mask('DEBIT CARD PURCHASE PYRALIS; paid Kestrel Holdings Group', { ...deps(), ner: port(as), ...extra }, signal()); return { types: typesOf(text), alone: counts.aloneTexts, asked: calls.filter((texts) => texts.includes('PYRALIS')) }; };
    assert.deepEqual(await masked('organization'), { types: ['ORGANIZATION', 'ORGANIZATION'], alone: 2, asked: [['Kestrel Holdings Group', 'PYRALIS']] });
    assert.deepEqual((await masked('card')).types, ['ORGANIZATION'], 'read as no name, it stays');
    // Read with no context, it settles no name's kind: one that the text reads elsewhere as a company's keeps that kind at every place, however often
    // its card's words are read as a person's; where nothing else reads it, that reading's is its kind.
    const twice = async (text: string) => typesOf((await mask(text, {
        ...deps(), ner: { ...base, detect: async (texts) => texts.map((t) => [...t.matchAll(/PYRALIS/g)].map(({ index: at }): NerSpan => {
            const category: Reading = t === 'PYRALIS' ? 'person' : t.startsWith('CARD ', at - 5) ? 'card' : 'organization';
            return { start: at, end: at + 7, type: TAG_TYPE[category], category, score: category === 'organization' ? 0.1 : 0.9 };
        })) },
    }, signal())).masked);
    assert.deepEqual([await twice('BY CARD PYRALIS 9.50. BY CARD PYRALIS 8.10. Refund by PYRALIS.'), await twice('BY CARD PYRALIS 9.50. BY CARD PYRALIS 8.10.')],
        [['ORGANIZATION', 'ORGANIZATION', 'ORGANIZATION'], ['PERSON', 'PERSON']]);
    const [placesOff, namesOff] = [profileOf(READ_ALONE), profileOf([...READ_ALONE, 'person'])];
    assert.deepEqual([await masked('person', { profile: placesOff }), await masked('person', { profile: namesOff })], [{ types: ['PERSON'], alone: 1, asked: [['PYRALIS']] }, { types: [], alone: 0, asked: [] }]);
});

// @lesson -- red with the names read alone asked only where the context read something (mask.ts, plan): a society's name of ten words, in a
// text the model reads nothing of whole, left in clear.
test('@lesson a run past the model\'s widest span is read alone in a text whose context the model reads nothing of', async () => {
    const text = 'From Confrérie des Charpentiers de Marine et des Voiliers de Boulogne today.';
    const pieces = [['Confrérie des Charpentiers de Marine et des', 'organization'], ['Marine et des Voiliers de Boulogne', 'organization']] as const;
    const base = nerDouble();
    const port: NerPort = {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((t) => (t.includes('today') ? [] : pieces.flatMap(([surface, category]) => {
            const at = t.indexOf(surface);
            return at < 0 ? [] : [{ start: at, end: at + surface.length, type: TAG_TYPE[category], category, score: 0.9 }];
        }))),
    };
    const result = await mask(text, { ...deps(), ner: port }, signal());
    assert.deepEqual([typesOf(result.masked), result.counts.aloneTexts], [['ORGANIZATION'], 2], result.masked);
    const short = await mask('From Confrérie des Charpentiers de Boulogne today.', { ...deps(), ner: port }, signal());
    assert.deepEqual([typesOf(short.masked), short.counts.aloneTexts], [[], 0], 'the control: a run within the span, the model\'s context reading alone');
});

// @lesson -- red with a username's reading of a name the registry knows left a username's (mask.ts, LETTERS_ALONE, KNOWN_READING): "Martel"
// read as a handle masked as an identifier, apart from the person the registry holds.
test('@lesson a username\'s reading of letters alone, its words one space apart, that is a name the registry knows is that name, its saved type and its identity; one the registry knows not, or a handle written otherwise, stays a username\'s', async () => {
    const martel = (await mask('Martel called.', deps({ names: names(['Martel', 'PERSON']) }), signal())).identities.find((i) => i.canonical === 'martel')!.id;
    const handle = (surface: string) => ({ names: [{ surface, category: 'username' as const, score: 0.9 }] });
    const known = { knownTypes: new Map<string, NameType>([[martel, 'PERSON']]) };
    assert.deepEqual(tagsOf((await mask('Martel signed.', { ...deps(handle('Martel')), ...known }, signal())).masked), [`[PERSON_${martel}]`]);
    assert.deepEqual(typesOf((await mask('Martel signed.', deps(handle('Martel')), signal())).masked), ['IDENTIFIER'], 'the registry knows it not');
    assert.deepEqual(typesOf((await mask('martel_7 signed.', { ...deps(handle('martel_7')), ...known }, signal())).masked), ['IDENTIFIER'], 'a handle\'s writing');
});

test('@lesson a name the registry knows keeps the registry\'s saved type, whatever name this text reads it as; a new name its reading\'s', async () => {
    const text = 'Jordan met Alice Walker in Paris.';
    const options = { names: names(['Jordan', 'LOCATION'], ['Alice Walker', 'PERSON'], ['Paris', 'LOCATION']) };
    const first = await mask(text, deps(options), signal());
    assert.equal(first.counts.proposed, 3, 'the control: with no registry, each name proposes its reading\'s type');
    const jordan = first.identities.find((i) => i.canonical === 'jordan')!;
    assert.equal(jordan.type, 'LOCATION');
    // The saved type wins over what the model reads here.
    const known = deps(options);
    const second = await mask(text, { ...known, knownTypes: new Map([[jordan.id, 'PERSON']]) }, signal());
    assert.equal(second.counts.proposed, 2);
    assert.equal(second.identities.find((i) => i.canonical === 'jordan')!.type, 'PERSON');
    assert.ok(second.masked.startsWith(`[PERSON_${jordan.id}]`), second.masked);
    assert.deepEqual(known.ner.calls.map((c) => c.kind), ['detect'], 'and the model is asked to read the text alone');
    // Every name known: none proposed.
    const all = await mask(text, { ...deps(options), knownTypes: new Map(first.identities.map((i) => [i.id, i.type as NameType])) }, signal());
    assert.equal(all.counts.proposed, 0);
    // An id of no name of this text changes nothing.
    const third = await mask(text, { ...deps(options), knownTypes: new Map([['0123456789abcdef', 'ORGANIZATION']]) }, signal());
    assert.equal(third.masked, first.masked);
    assert.equal(third.counts.proposed, 3);
});

// @lesson -- red with the detectors or the model reading an aborted call's text before mask() checks its signal (pipeline/mask.ts, plan).
// mask()'s own check, a second layer behind the model's turns, which refuse an aborted call first (calls/turns.ts).
test('@lesson a signal aborted before mask() starts is refused, an AbortError, before a detector or the model reads its text; a live signal has both read it', async () => {
    const read: string[] = [];
    const detect = (text: string) => { read.push(text); return detectAll(text); };
    const asked = { ...deps({ names: names(['Alice Walker', 'PERSON']) }), detect };
    await assert.rejects(mask('Alice Walker met Bob.', asked, AbortSignal.abort()), (e: unknown) => (e as Error).name === 'AbortError');
    assert.deepEqual([read, asked.ner.calls], [[], []], 'no detector and no model read it');
    const control = { ...deps({ names: names(['Alice Walker', 'PERSON']) }), detect };
    await mask('Alice Walker met Bob.', control, signal());
    assert.ok(read.length > 0 && control.ner.calls.length > 0, 'the control: a live signal has the detectors and the model read it');
});

test('the stamp names the generation of the root the write was masked under', async () => {
    const at = await mask('Paris', { ...deps({ names: names(['Paris', 'LOCATION']) }), rootGeneration: 7 }, signal());
    assert.equal(at.maskedBy.rootGeneration, 7);
    const zero = await mask('Paris', deps({ names: names(['Paris', 'LOCATION']) }), signal());
    assert.equal(zero.maskedBy.rootGeneration, 0);
    assert.notDeepEqual(at.maskedBy, zero.maskedBy);
});

// ---------------------------------------------------------------- the code points read as a name's canonical and its keys read them

type Read = { readonly surface: string; readonly category: Reading };
/**
 * A port that reads every occurrence of the surfaces given: in the URLs' own text -- the one text that opens with a URL's view, its scheme's
 * colon and slashes spaces (ner/windows.ts) -- those of `inUrls`, in any other text those of `elsewhere`.
 */
function portOf(elsewhere: readonly Read[], inUrls: readonly Read[] = []): NerPort {
    const base = nerDouble();
    const read = (text: string, list: readonly Read[]) => list.flatMap((g) => {
        const out = [];
        for (let at = text.indexOf(g.surface); at >= 0; at = text.indexOf(g.surface, at + 1)) {
            out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: 0.9 });
        }
        return out;
    }).sort((a, b) => a.start - b.start || a.end - b.end);
    return { identity: base.identity, maxChars: base.maxChars, detect: async (texts) => texts.map((t) => read(t, /^https {3}/u.test(t) ? inUrls : elsewhere)) };
}
const bold = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? String.fromCodePoint(0x1d400 + ch.charCodeAt(0) - 65)
    : /[a-z]/.test(ch) ? String.fromCodePoint(0x1d41a + ch.charCodeAt(0) - 97) : ch)).join('');
const persons = profileOf(['person']);

test('@lesson the check of the names a write leaves in clear reads their code points as their keys do: a released name in letters outside the BMP is in clear, and a reading of the URLs\' own text of it takes its writing\'s identity, as in ASCII', async () => {
    // Read one UTF-16 unit at a time, a name written in mathematical bold is never in clear, and the URL's tag carries the name's own identity
    // beside the name in clear -- the id the default gives the name masked in the prose: a join, and the name takes no erasure key.
    for (const name of [bold('Quenfeld'), 'Quenfeld']) {
        const text = `${name} signed the lease. See https://example.org/staff/quenfeld for more.`;
        const result = await mask(text, { ...deps(), ner: portOf([{ surface: name, category: 'person' }], [{ surface: 'quenfeld', category: 'organization' }]), profile: persons }, signal());
        assert.ok(result.masked.startsWith(`${name} signed the lease.`), result.masked);
        const writing = identify(TEST_KEYS, 'ORGANIZATION', urlWritingCanonical('quenfeld')).id;
        assert.deepEqual(parseTags(result.masked).flatMap((t) => (t.kind === 'tier12' && t.type === 'ORGANIZATION' ? [t.id] : [])), [writing], `${name}: ${result.masked}`);
        assert.equal(result.erasureKeys.length, 1, name);
    }
});

test('@lesson the measures\' check of the names in clear reads their code points as their keys do: a released name in letters outside the BMP is a name in clear, as in ASCII', async () => {
    // Its copy in maskDetailed: read one UTF-16 unit at a time, the measures would count no name in clear where the write leaves one.
    for (const name of [bold('Quenfeld'), 'Quenfeld']) {
        const { clearNames } = await maskDetailed(`${name} signed the lease.`, { ...deps(), ner: portOf([{ surface: name, category: 'person' }]), profile: persons }, signal());
        assert.equal(clearNames.length, 1, name);
        assert.ok(clearNames[0]!.ids.includes(identify(TEST_KEYS, 'PERSON', 'quenfeld').id) && clearNames[0]!.masked === false, name);
    }
});

test('@lesson the second reading reads a switched-off e-mail\'s and host\'s text in the model\'s view: an "@" or a dot written full-width is read as NFKC writes it, and the person in the local part or the host is masked as in ASCII', async () => {
    // The e-mail and domain rules read the digits' view: read as the text writes them, an address with a full-width "@" or full stop, or a host
    // with full-width dots, would leave the person in it unread, in clear.
    const fullWidth = (s: string) => s.replace(/[@.]/gu, (ch) => String.fromCodePoint(ch.codePointAt(0)! + 0xfee0));
    const port = () => portOf([{ surface: 'quenfeld veltra', category: 'person' }]);
    for (const email of ['quenfeld.veltra' + fullWidth('@') + 'example.com', fullWidth('quenfeld.veltra') + '@example.com', 'quenfeld.veltra@example.com']) {
        const result = await mask(`Send the signed lease to ${email} by Friday.`, { ...deps(), ner: port(), profile: profileOf(['email']) }, signal());
        assert.ok(!/quenfeld|veltra/u.test(result.masked), `${email}: ${result.masked}`);
    }
    for (const host of [fullWidth('quenfeld-veltra.example.com'), 'quenfeld-veltra.example.com']) {
        const result = await mask(`Visit ${host} today.`, { ...deps(), ner: port(), profile: profileOf(['domain']) }, signal());
        assert.ok(!/quenfeld|veltra/u.test(result.masked), `${host}: ${result.masked}`);
    }
});

/** A text's small letters in parenthesized letters (U+249C), and its capitals in outlined capitals (U+1CCD6): one code point each, NFKC one letter. */
const parenthesized = (s: string) => [...s].map((ch) => (/[a-z]/.test(ch) ? String.fromCodePoint(0x249c + ch.charCodeAt(0) - 97) : ch)).join('');
const outlined = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? String.fromCodePoint(0x1ccd6 + ch.charCodeAt(0) - 65) : ch)).join('');

test('@lesson a name written in code points NFKC writes as one letter, alone or between brackets -- parenthesized or outlined letters, Kangxi radicals --, read by the model as a person, is masked as its NFKC spelling is; its outlined writing beside its ASCII writing in one write takes the same tag', async () => {
    // Kept as signs, these code points would make a person's name written in them fall on the no-letter gate and stand in clear under the
    // default, where its NFKC spelling is masked -- in one write, beside the tag of its ASCII writing.
    const maskedAs = async (name: string) => (await mask(`The lease was signed by ${name} yesterday.`, { ...deps(), ner: portOf([{ surface: name, category: 'person' }]) }, signal())).masked;
    for (const name of [parenthesized('quen veltra'), outlined('QUEN VELTRA'), String.fromCodePoint(0x2f2d, 0x2f65)]) {
        const spelling = await maskedAs(name.normalize('NFKC'));
        assert.match(spelling, /^The lease was signed by \[PERSON_[0-9a-f]{16}\] yesterday\.$/u, name);
        assert.equal(await maskedAs(name), spelling, name);
    }
    const text = `Quen Veltra signed the lease. ${outlined('QUEN VELTRA')} countersigned it.`;
    const twin = await mask(text, { ...deps(), ner: portOf([{ surface: 'Quen Veltra', category: 'person' }, { surface: outlined('QUEN VELTRA'), category: 'person' }]) }, signal());
    assert.match(twin.masked, /^(\[PERSON_[0-9a-f]{16}\]) signed the lease\. \1 countersigned it\.$/u, twin.masked);
});

test('@lesson a text NFKC leaves as it is is masked whatever the digits\' view writes in it: "Mr" and the Arabic decimal separator before a person\'s name is no title, and the person is one identity, one tag', async () => {
    // Read on the digits' view, which writes the Arabic decimal separator as a full stop, "Mr" and the separator would join the first
    // occurrence's span as a title the canonical, which reads NFKC, does not see -- "mr quenfeld veltra" beside "quenfeld veltra", two tags
    // for one person.
    const separator = String.fromCodePoint(0x66b);
    const text = `The lease names Mr${separator} Quenfeld Veltra as tenant. Quenfeld Veltra paid the deposit.`;
    assert.equal(text.normalize('NFKC'), text);
    const result = await mask(text, deps({ names: names(['Quenfeld Veltra', 'PERSON']) }), signal());
    const tags = tagsOf(result.masked);
    assert.equal(result.masked, `The lease names Mr${separator} ${tags[0]} as tenant. ${tags[0]} paid the deposit.`);
    assert.deepEqual(result.identities.map((i) => i.canonical), ['quenfeld veltra']);
    // Its control: the title with its full stop joins the span, one identity all the same.
    const titled = await mask('The lease names Mr. Quenfeld Veltra as tenant. Quenfeld Veltra paid the deposit.', deps({ names: names(['Quenfeld Veltra', 'PERSON']) }), signal());
    assert.equal(new Set(tagsOf(titled.masked)).size, 1, titled.masked);
    assert.ok(!titled.masked.includes('Mr.'), titled.masked);
});

test('@lesson a value\'s piece a name took a stretch from begins at the sign its own reader reads as the value\'s start: a phone\'s "+" inside its tag, one identity with the number written whole; a bracket, which opens no number, stays as written', async () => {
    const reads = (surface: string): NerDoubleOptions => ({ names: [{ surface, category: 'phone', score: 0.9 }, { surface: 'Zelra', category: 'person', score: 0.99 }], overlapping: true });
    const piece = await mask('Call +1 555 0100 Zelra ext today.', deps(reads('+1 555 0100 Zelra ext')), signal());
    const whole = await mask('Call +1 555 0100 today.', deps({ names: [{ surface: '+1 555 0100', category: 'phone', score: 0.9 }] }), signal());
    const [phone] = tagsOf(whole.masked);
    assert.match(phone ?? '', /^\[PHONE_[0-9a-f]{16}\]$/u);
    assert.equal(piece.masked, `Call ${phone} ${tagsOf(piece.masked)[1]} ext today.`, 'the "+" beside the tag, and another identity');
    const bracket = await mask('Call (555) 0100 Zelra ext today.', deps(reads('(555) 0100 Zelra ext')), signal());
    assert.match(bracket.masked, /^Call \(\[PHONE_[0-9a-f]{16}\] \[PERSON_[0-9a-f]{16}\] ext today\.$/u);
    // A sign the key keeps, as written or marked, opens nothing: the comma stays as written, the piece the number written whole's identity.
    const comma = await mask('Call Zelra, 555 0100 today.', deps(reads('Zelra, 555 0100')), signal());
    const plain = await mask('Call 555 0100 today.', deps({ names: [{ surface: '555 0100', category: 'phone', score: 0.9 }] }), signal());
    assert.equal(comma.masked, `Call ${tagsOf(comma.masked)[0]}, ${tagsOf(plain.masked)[0]} today.`);
    // Nor is an escape the masker writes ever opened between its two code points: the masked text decodes back to the text.
    for (const opening of ['［', '〔', '﹇', '﹝']) {
        const text = `Call Zelra ${opening}TEL_555 0100 today.`;
        const escaped = escapeLiterals(text);
        const read = await mask(text, deps(reads(escaped.slice(escaped.indexOf('Zelra'), escaped.indexOf(' today')))), signal());
        assert.equal(decodeWith(read), text, JSON.stringify(text));
    }
});

test('@lesson a value\'s piece begins at its opening sign whatever the run of signs before its digits: seven, eight and a hundred brackets after a phone\'s "+", the identity of the number written whole (the full-width forms: modelValues.test.ts, openingAt)', async () => {
    for (const n of [7, 8, 100]) {
        const number = `+${'('.repeat(n)}1 555 0100`;
        const piece = await mask(`Call ${number} Zelra ext today.`, deps({ names: [{ surface: `${number} Zelra ext`, category: 'phone', score: 0.9 },
            { surface: 'Zelra', category: 'person', score: 0.99 }], overlapping: true }), signal());
        const whole = await mask(`Call ${number} today.`, deps({ names: [{ surface: number, category: 'phone', score: 0.9 }] }), signal());
        const [phone] = tagsOf(whole.masked);
        assert.match(phone ?? '', /^\[PHONE_[0-9a-f]{16}\]$/u);
        assert.equal(piece.masked, `Call ${phone} ${tagsOf(piece.masked)[1]} ext today.`, `${n}: the sign and its run inside the tag`);
        assert.deepEqual(piece.identities.filter((i) => i.type === 'PHONE').map((i) => i.canonical), ['+15550100']);
    }
});

/** A masked text with each Tier 3 tag written as its type alone: what a write masks, whatever its namespace. */
const typedTier3 = (masked: string) => {
    let out = '';
    let at = 0;
    for (const t of parseTags(masked)) {
        if (t.kind !== 'tier3') continue;
        out += `${masked.slice(at, t.start)}[${t.type}]`;
        at = t.end;
    }
    return out + masked.slice(at);
};

test('@lesson an amount the model or a rule reads in part is masked whole at the write: no digit of it in clear, and the write given back as written', async () => {
    // A ledger's fixed-width lines whose sums no rule reads, the model reading their last groups alone; and sums a rule reads in part, its
    // number written with a space, an apostrophe or lakhs between its thousands.
    const text = ['90411          10/03/25    Printed    Gutter repairs October            7,318.42',
        '90412          10/04/25    Printed    Survey fees           1.207.554,10',
        "Paid CHF 2'615.30, $9 804.75 and INR 3,12,450 in cash."].join('\n');
    const result = await mask(text, deps({ names: [{ surface: '318.42', category: 'amount' }, { surface: '207.554,10', category: 'amount' }] }), signal());
    assert.equal(typedTier3(result.masked), ['90411          10/03/25    Printed    Gutter repairs October            [AMOUNT]',
        '90412          10/04/25    Printed    Survey fees           [AMOUNT]', 'Paid [AMOUNT], [AMOUNT] and [AMOUNT] in cash.'].join('\n'));
    assert.deepEqual(result.dictionary.tier3.map((v) => v.value), ['7,318.42', '1.207.554,10', "CHF 2'615.30", '$9 804.75', 'INR 3,12,450']);
    assert.equal(decodeWith(result), text);
});

test('@lesson an amount the second reading holds in part, inside a switched-off organization\'s name, is masked whole', async () => {
    // The organization released, the model reads its name again alone and finds the sum in it by its last groups only, where on the page it
    // read the name alone: a port that answers the name's text by the second double.
    const text = 'The grant went to Varnley 7,318.42 Fund last spring.';
    const onThePage = nerDouble({ names: [{ surface: 'Varnley 7,318.42 Fund', category: 'organization' }] });
    const alone = nerDouble({ names: [{ surface: '318.42', category: 'amount' }] });
    const ner: NerPort = { identity: onThePage.identity, maxChars: onThePage.maxChars,
        detect: (texts, s) => (texts.every((t) => t === 'Varnley 7,318.42 Fund') ? alone : onThePage).detect(texts, s) };
    const result = await mask(text, { ...deps(), ner, profile: profileOf(['organization']) }, signal());
    assert.equal(typedTier3(result.masked), 'The grant went to Varnley [AMOUNT] Fund last spring.');
    assert.equal(decodeWith(result), text);
});

/** A masked text with each tag written as its type alone, whatever its id or its namespace. */
const typed = (masked: string) => {
    let out = '';
    let at = 0;
    for (const t of parseTags(masked)) {
        out += `${masked.slice(at, t.start)}[${'type' in t ? t.type : t.kind.toUpperCase()}]`;
        at = t.end;
    }
    return out + masked.slice(at);
};
const cp = (code: number) => String.fromCodePoint(code);

test('@lesson an amount\'s writing is its value whole: its minus of any writing, its scale, the letters written onto it, a cell\'s brackets and its currency after it go into its tag and its dictionary\'s value, none of them left in the masked text; a sentence\'s brackets stay its own', async () => {
    // The model reads each sum's number alone; the rules read some whole; the dictionary holds what the reader of an amount reads its value from.
    const MINUS = cp(0x2212), RUPEE = cp(0x20b9);
    const text = `Refunds: ${MINUS}£120; a budget of ${RUPEE}3.5 crore; 7,318.42$ net; EUR 4,5 Mio. in all; $1.2B raised.\nAdjustment\t(2,318.60)\tposted\n`
        + 'They fitted the shelves (£85) on 3 May.';
    const sums = ['£120', '2,318.60', '3.5', '7,318.42', '85'].map((surface) => ({ surface, category: 'amount' as const, score: 0.9 }));
    const result = await mask(text, deps({ names: sums }), signal());
    assert.equal(typed(result.masked), 'Refunds: [AMOUNT]; a budget of [AMOUNT]; [AMOUNT] net; [AMOUNT] in all; [AMOUNT] raised.\nAdjustment\t[AMOUNT]\tposted\n'
        + 'They fitted the shelves ([AMOUNT]) on 3 May.');
    assert.deepEqual(result.dictionary.tier3.map((v) => v.value), [`${MINUS}£120`, `${RUPEE}3.5 crore`, '7,318.42$', 'EUR 4,5 Mio.', '$1.2B', '(2,318.60)', '£85']);
    assert.equal(decodeWith(result), text);
});

// @lesson -- red with a model's reading of another family that cuts a sum taking it whole (pipeline/spans.ts, resolveSpans; detectors/amount.ts,
// numbersWhole): a street over a ledger line's "6,027.35" holds the sum under the street's tag; and red with the sums it cut left unread.
test('@lesson a model\'s reading of another family that cuts a sum stops at its edge, the sum masked whole as an amount -- a street over a ledger line\'s sum, a company over a sum, a name carried to another of its writings --; one that cuts a number written as none -- a house\'s, a code\'s -- takes it whole; a reading of a URL\'s own text takes any number whole', async () => {
    const reading = (surface: string, category: Reading) => ({ ...deps(), ner: portOf([{ surface, category }]) });
    const street = await mask('Tarnwick Joinery            yard skip hire            6,027.35\nR8274          09/08/26', reading('yard skip hire            6', 'street'), signal());
    assert.equal(typed(street.masked), 'Tarnwick Joinery            [ADDRESS]            [AMOUNT]\nR8274          09/08/26');
    assert.deepEqual(street.dictionary.tier3.map((v) => [v.type, v.value]), [['ADDRESS', 'yard skip hire'], ['AMOUNT', '6,027.35']]);
    const company = await mask('Paid Kestrel Ltd £1,250.75 net.', reading('Kestrel Ltd £1', 'organization'), signal());
    assert.equal(typed(company.masked), 'Paid [ORGANIZATION] [AMOUNT] net.');
    const carried = await mask('Unit 4 is empty. The rent of Unit 4,800 is due.', deps({ names: names(['Unit 4', 'ORGANIZATION']), occurrences: 'first' }), signal());
    assert.equal(typed(carried.masked), '[ORGANIZATION] is empty. The rent of [ORGANIZATION] [AMOUNT] is due.');
    // A house's number and a code's digits glued to its letters are no sums: the reading takes them whole.
    const house = await mask('Delivered to 14 Ferrowby Road today.', reading('4 Ferrowby Road', 'street'), signal());
    assert.equal(typed(house.masked), 'Delivered to [ADDRESS] today.');
    const code = await mask('Order for customer KST4521 shipped.', reading('KST45', 'customer_number'), signal());
    assert.equal(typed(code.masked), 'Order for customer [IDENTIFIER] shipped.');
    const url = await mask('Paid in full, see https://ledger.example.org/acme-4,500.75/receipt today.',
        { ...deps(), ner: portOf([], [{ surface: 'acme 4', category: 'organization' }]) }, signal());
    assert.ok(!url.masked.includes('500'), url.masked);
    for (const result of [street, company, carried, house, code, url]) assert.ok(decodeWith(result).length > 0);
});

// @lesson -- red with a partial name read against its text alone, or against a conversation's anchors loosely (mask.ts, plan's anchors;
// coreference.ts, lookupParts): a first name said after the full name earlier in a chat is a new person, or takes one of two, a vetoed one.
test('@lesson a partial name its text holds no full name of takes the one person of its conversation its part names, by the lookup pairs of its last messages: either way for a bare word, a surname for a titled one; none where two answer, where a veto keeps them apart, for an initial, or over its text\'s own full name', async () => {
    const full = identify(TEST_KEYS, 'PERSON', 'maribel quanstrom');
    const other = identify(TEST_KEYS, 'PERSON', 'maribel ostrander');
    const pairsOf = (identity: typeof full) => mentionLookupPairs(TEST_KEYS, identity).map((p) => ({ key: p.key, id: p.id }));
    const asked = (text: string, surfaces: ReadonlyArray<readonly [string, NameType]>, anchors: ReadonlyArray<{ key: string; id: string }>, over: Partial<MaskDeps> = {}) =>
        mask(text, { ...deps({ names: names(...surfaces) }), anchors, ...over }, signal());
    const bound = `[PERSON_${full.id}]`;
    const first = await asked('What did Maribel decide?', [['Maribel', 'PERSON']], pairsOf(full));
    assert.equal(first.masked, `What did ${bound} decide?`, 'a first name, its person\'s tag');
    assert.deepEqual([first.identities, first.mentionLookup, decodeWith(first)], [[], [], 'What did Maribel decide?'], 'no identity of its own, no value; its form as written');
    assert.equal((await asked('Did Quanstrom sign?', [['Quanstrom', 'PERSON']], pairsOf(full))).masked, `Did ${bound} sign?`, 'a surname');
    assert.equal((await asked('Did Mr Quanstrom sign?', [['Mr Quanstrom', 'PERSON']], pairsOf(full))).masked, `Did ${bound} sign?`, 'a titled surname');
    assert.notEqual((await asked('Did Mr Maribel sign?', [['Mr Maribel', 'PERSON']], pairsOf(full))).masked, `Did ${bound} sign?`, 'a titled word is a surname alone');
    assert.notEqual((await asked('Did M. Quanstrom sign?', [['M. Quanstrom', 'PERSON']], pairsOf(full))).masked, `Did ${bound} sign?`, 'an initial, which no pair holds');
    const own = identify(TEST_KEYS, 'PERSON', 'maribel');
    assert.equal((await asked('What did Maribel decide?', [['Maribel', 'PERSON']], [...pairsOf(own), ...pairsOf(full)])).masked, `What did ${bound} decide?`,
        'its own person, a first name said alone before, answers nothing');
    const two = await asked('What did Maribel decide?', [['Maribel', 'PERSON']], [...pairsOf(full), ...pairsOf(other)]);
    assert.deepEqual(two.identities.map((i) => i.id), [identify(TEST_KEYS, 'PERSON', 'maribel').id], 'two persons answer: its own');
    const vetoed = await asked('What did Maribel decide?', [['Maribel', 'PERSON']], pairsOf(full), { vetoes: { past: false, pairs: [[full.id, identify(TEST_KEYS, 'PERSON', 'maribel').id].sort() as [string, string]] } });
    assert.notEqual(vetoed.masked, `What did ${bound} decide?`, 'a veto keeps them apart');
    const inText = await asked('Maribel Ostrander came; what did Maribel decide?', [['Maribel Ostrander', 'PERSON'], ['Maribel', 'PERSON']], pairsOf(full));
    assert.deepEqual(tagsOf(inText.masked), [`[PERSON_${other.id}]`, `[PERSON_${identify(TEST_KEYS, 'PERSON', 'maribel').id}]`],
        'its text names a full name of the part: the page\'s rule alone, no anchor');
    assert.equal((await asked('What did Maribel decide?', [['Maribel', 'PERSON']], [])).identities.length, 1, 'the control: no anchors, its own');
});

/** A copied value written at a text's `§`, and its interval (calls/copies.ts): masked with it handed to the masking, and without. */
async function copiedAt(context: string, value: string, copy: Omit<CopiedValue, 'start' | 'end'>, over: NerDoubleOptions = {}) {
    const start = context.indexOf('§');
    const clear = context.replace('§', value);
    const interval = { start, end: start + value.length, ...copy } as CopiedValue;
    const read = await maskInStretches(clear, [interval], deps({ names: names([COPIED_PERSON, 'PERSON']), ...over }), signal(), [interval]);
    const alone = await maskInStretches(clear, [interval], deps({ names: names([COPIED_PERSON, 'PERSON']), ...over }), signal());
    return { masked: read.result.masked, stretch: read.masked[0], within: read.within[0], alone: alone.masked[0] };
}
const COPIED_PERSON = 'Odalys Brandt';
const COPIED_SUM = 'USD 4,200.50';
const copiedPerson = identify(TEST_KEYS, 'PERSON', canonicalName(COPIED_PERSON, 'PERSON'));
const ONE_SUM = /^\[AMOUNT_[0-9a-f]{16}_1\]$/u;

// @lesson -- red with a copied value left to the readings of the words glued to it (mask.ts, plan's copies; spans.ts, withCopies): in a
// script written without spaces no reading finds it whole, and the write that copies it is refused.
test('@lesson a copied value is masked as the interval it was made at, one tag of its tag\'s type, whatever the words glued to it -- a script written without spaces, full-width punctuation, Latin letters --, a name under the identity its text keys anywhere', async () => {
    for (const [context, value, copy] of [
        ['今天§已经到了', COPIED_SUM, { type: 'AMOUNT' }], ['担当は§です', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id }],
        ['ผู้รับ§มาถึง', COPIED_SUM, { type: 'AMOUNT' }], ['ผู้รับ§มาถึง', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id }],
        ['担当は§です', COPIED_SUM, { type: 'AMOUNT' }], ['今天，§。', COPIED_SUM, { type: 'AMOUNT' }], ['Ref:x§y.', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id }],
    ] as const) {
        const read = await copiedAt(context, value, copy);
        assert.match(read.stretch ?? '', copy.type === 'AMOUNT' ? ONE_SUM : new RegExp(`^\\[PERSON_${copiedPerson.id}\\]$`, 'u'), `${context}: ${read.masked}`);
        assert.equal(read.masked, context.replace('§', read.stretch!), `${context}: the words beside it as written`);
        // The readings alone leave it in clear; a name among a script's words the model is sent spaced (ner/spaced.ts, wordsSpaced) it reads.
        assert.equal(read.alone, copy.type === 'PERSON' && wordsSpaced(context.replace('§', value)) !== null ? `[PERSON_${copiedPerson.id}]` : value, `${context}, the control`);
    }
    const typed = await copiedAt('Ref § signed.', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id }, { names: names([COPIED_PERSON, 'ORGANIZATION']) });
    assert.deepEqual([typed.alone, typed.stretch], [`[ORGANIZATION_${copiedPerson.id}]`, `[PERSON_${copiedPerson.id}]`], 'read as another type: its tag\'s over the whole interval');
});

// @lesson -- red with the readings over a copied value kept whole, their pieces outside it dropped, or a name holding it whole cut
// (spans.ts, withCopies): a sum read on over the letters glued to it, an organization's name holding a person's, holds the copy in a longer
// value and the write is refused; the organization's rest stands in clear; a title read with a name stands apart from it.
test('@lesson the readings across or over a copied value keep their pieces outside it as the precedence keeps a loser\'s -- a sum\'s glued letters and its scale word, no digit, as written; the rest of an organization\'s name masked as its own --; a name of its type holding it whole, a title read with it, stays one name', async () => {
    const glued = await copiedAt('Contact:§Ltd.', COPIED_SUM, { type: 'AMOUNT' });
    assert.equal(glued.alone, null, 'the control: the sum is read on over the glued letters');
    assert.match(glued.stretch ?? '', ONE_SUM);
    assert.equal(glued.masked, `Contact:${glued.stretch}Ltd.`);
    const scaled = await copiedAt('The quote was § million.', COPIED_SUM, { type: 'AMOUNT' });
    assert.deepEqual([scaled.alone, scaled.masked], [null, `The quote was ${scaled.stretch} million.`], 'the scale word, the writer\'s own, as written');
    const shipping = identify(TEST_KEYS, 'ORGANIZATION', canonicalName('Shipping', 'ORGANIZATION'));
    const held = await copiedAt('§ Shipping quoted.', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id },
        { names: names([`${COPIED_PERSON} Shipping`, 'ORGANIZATION'], [COPIED_PERSON, 'PERSON']) });
    assert.equal(held.alone, null, 'the control: inside the organization\'s name');
    assert.equal(held.masked, `[PERSON_${copiedPerson.id}] [ORGANIZATION_${shipping.id}] quoted.`);
    const street = await copiedAt('Calle Mayor 5 § went.', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id }, { names: [value('Calle Mayor 5 Odalys', 'address')] });
    assert.equal(street.alone, null, 'the control: an address read across it');
    assert.match(street.masked, new RegExp(`^\\[ADDRESS_[0-9a-f]{16}_1\\] \\[PERSON_${copiedPerson.id}\\] went\\.$`, 'u'), 'the address\'s piece its own');
    const titled = await copiedAt('Captain § signed.', COPIED_PERSON, { type: 'PERSON', id: copiedPerson.id },
        { names: names([`Captain ${COPIED_PERSON}`, 'PERSON'], [COPIED_PERSON, 'PERSON']) });
    assert.match(titled.masked, /^\[PERSON_[0-9a-f]{16}\] signed\.$/u, 'one name, the title in its tag');
    assert.deepEqual([titled.stretch, titled.within], [null, titled.masked.slice(0, titled.masked.indexOf(' '))]);
});

// @lesson -- red with a copied value taken whole where a rule reads more of its kind through it, or an identifier of no proved reading
// (spans.ts, withCopies; mask.ts, provedReading): a longer number would be written as the copy, the digit beside it lost from the value;
// an identifier would be keyed as no reading of its tag keys it, another identity.
test('@lesson a copied value whose provenance the masking cannot tell is left to the readings, to be refused -- a rule\'s longer number through it, an identifier no reading of its tag keys --; an identifier its tag\'s identity proves a reading of is masked under that identity', async () => {
    const longer = await copiedAt('Ref §1.', COPIED_SUM, { type: 'AMOUNT' });
    assert.deepEqual([longer.stretch, longer.alone], [null, null], 'a longer number, read as one value by its rule');
    const handle = '@quillonr';
    const proved = identify(TEST_KEYS, 'IDENTIFIER', modelValueCanonical('username', handle));
    assert.notEqual(proved.id, identify(TEST_KEYS, 'IDENTIFIER', modelValueCanonical('other_reference', handle)).id, 'two readings, two identities');
    const read = await copiedAt('联系§已经', handle, { type: 'IDENTIFIER', id: proved.id });
    assert.deepEqual([read.stretch, read.alone], [`[IDENTIFIER_${proved.id}]`, handle]);
    const unproved = await copiedAt('联系§已经', handle, { type: 'IDENTIFIER', id: identify(TEST_KEYS, 'IDENTIFIER', 'username:another').id });
    assert.equal(unproved.stretch, handle, 'no reading keys its tag: left in clear, and refused');
});

// @lesson -- red with a write's identities proposed with no keys of a person's name's words (mask.ts, writeOfPlan; tags/mentionLookup.ts,
// proposedWords): the core keeps none, and a question's "Resi" after "Resi Huber", or "明" after "李明", is read as no one's; red with a
// generational suffix kept among them (personWords): a question's "Jr" masked as a person.
test('@lesson a write proposes each person\'s name with the keys of its words, every script\'s, its title and generational suffix left out; an organization\'s, none', async () => {
    const text = 'Dr Resi Huber Jr met 李明 at Acme Holdings.';
    const result = await mask(text, deps({ names: names(['Dr Resi Huber Jr', 'PERSON'], ['李明', 'PERSON'], ['Acme Holdings', 'ORGANIZATION']) }), signal());
    // Its words' keys first, then keys of no word to the same number for every name.
    const proposed = Object.fromEntries(result.identities.map((i) => [i.canonical, i.words === undefined ? null
        : [i.words.slice(0, 2), i.words.length, new Set(i.words).size]]));
    const keys = (...words: string[]) => words.map((word) => wordKey(TEST_KEYS, word));
    assert.deepEqual(proposed, { [canonicalName('Dr Resi Huber Jr', 'PERSON')]: [keys('resi', 'huber'), WORD_KEYS_MOST, WORD_KEYS_MOST],
        [canonicalName('李明', 'PERSON')]: [keys('李', '明'), WORD_KEYS_MOST, WORD_KEYS_MOST], [canonicalName('Acme Holdings', 'ORGANIZATION')]: null });
    assert.equal(WORD_KEYS_MOST, SPAN_WORDS, 'a name\'s keys at most the words of the model\'s widest span');
    const huber = result.identities.find((i) => i.canonical === canonicalName('Dr Resi Huber Jr', 'PERSON'))!;
    assert.equal(huber.words!.includes(wordKey(TEST_KEYS, 'jr')), false, 'its generational suffix no word of the name');
});

// @lesson -- red with a value's reading of a form a person the text names writes left to its own type (mask.ts, personForms): "Collier"
// read as a handle and "M.C." as an ID number beside "Mark Collier" masked as identifiers, apart from the person; red with the reading taken
// as a person where the profile leaves persons in clear, the floor's value released with them.
test('@lesson a value\'s reading of a form a person the text names writes -- a word of the name, its initials -- is that person; under a profile that leaves persons in clear, the value\'s reading as it was', async () => {
    const text = 'Mark Collier signed the lease. Later Collier paid, and M.C. approved it.';
    const readings = [{ surface: 'Mark Collier', category: 'person' as const }, { surface: 'Collier', category: 'username' as const },
        { surface: 'M.C', category: 'national_id' as const }];
    const typed = (masked: string) => parseTags(masked).filter((t) => t.kind === 'tier12').map((t) => masked.slice(t.start, t.end).replace(/_[0-9a-f]+\]$/u, ']'));
    const masked = (await mask(text, deps({ names: readings, overlapping: true }), signal())).masked;
    assert.deepEqual(typed(masked), ['[PERSON]', '[PERSON]', '[PERSON]'], masked);
    const unnamed = (await mask('Later Collier paid, and M.C. approved it.', deps({ names: readings.slice(1), overlapping: true }), signal())).masked;
    assert.deepEqual(typed(unnamed), ['[IDENTIFIER]', '[IDENTIFIER]'], 'the control: no person the text names writes them');
    const taxed = (await mask('Mark Collier signed. Ref: Collier', deps({ names: [{ surface: 'Mark Collier', category: 'person' }, { surface: 'Collier', category: 'tax_id' }],
        overlapping: true }), signal())).masked;
    assert.deepEqual(typed(taxed), ['[PERSON]', '[PERSON]'], 'a word of the name the floor\'s value read: the person, where the propagation gives way');
    const floor = [{ surface: 'Mark Collier', category: 'person' as const }, { surface: 'Collier', category: 'tax_id' as const }];
    const released = (await mask(text, { ...deps({ names: floor, overlapping: true }), profile: profileOf(['person']) }, signal())).masked;
    assert.deepEqual(typed(released), ['[IDENTIFIER]', '[IDENTIFIER]'], 'persons left in clear: the floor\'s reading masked as it was, at each occurrence');
});

// @lesson -- red with a column's free label asked of no one (detectors/index.ts, asking; mask.ts, askedSums): "Importe" over "48217" and
// "53682" left in clear, or masked only where a postcode's reading took them, "Gehalt" as a JSON key the same; red with a number made
// money for being one: "Height" over the same numbers.
test('@lesson a column or a key whose free label the model reads as naming money, in any language, has its numbers masked as amounts, one text asked a label; one it reads otherwise leaves them to their own readings', async () => {
    const asked: string[] = [];
    const money = /^(?:Importe|Gehalt|الراتب|给料): /u;
    const base = nerDouble();
    const port: NerPort = {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((t) => {
            const m = money.exec(t);
            if (/^[^\n]*: \d+$/u.test(t)) asked.push(t);
            return m === null ? [] : [{ start: m[0].length, end: t.length, type: 'AMOUNT', category: 'amount', score: 0.8 }];
        }),
    };
    const amounts = (masked: string) => parseTags(masked).filter((t) => t.kind === 'tier3' && t.type === 'AMOUNT').length;
    for (const label of ['Importe', 'Gehalt', 'الراتب', '给料']) {
        asked.length = 0;
        const masked = (await mask(`ID\t${label}\nA7\t48217\nB4\t53682`, { ...deps(), ner: port }, signal())).masked;
        assert.deepEqual([amounts(masked), asked], [2, [`${label}: 48217`]], `${label}: ${masked}`);
    }
    asked.length = 0;
    const key = (await mask('{"id": "A7", "Gehalt": 48217}', { ...deps(), ner: port }, signal())).masked;
    assert.deepEqual([amounts(key), asked], [1, ['Gehalt: 48217']], key);
    const other = (await mask('ID\tHeight\nA7\t48217\nB4\t53682', { ...deps(), ner: port }, signal())).masked;
    assert.equal(amounts(other), 0, `the control: a label the model reads no money in, ${other}`);
});

// @lesson -- red with every free label of a page asked (mask.ts, LABELS_ASKED_MOST): a JSON page of 600 numeric keys sending the model 600
// texts in one call, its requests in a row past the call's budget, the write refused.
test('@lesson a page asks the model of its free labels at most what the runtime takes of one call, the first it writes; the others left to their context\'s reading', async () => {
    const base = nerDouble();
    let asked = 0;
    const port: NerPort = { identity: base.identity, maxChars: base.maxChars, detect: async (texts) => texts.map((t) => (/^key \d+: \d+$/u.test(t) ? (asked++, []) : [])) };
    const page = `{${Array.from({ length: 600 }, (_, n) => `"key_${n}": ${1000 + n}`).join(', ')}}`;
    await mask(page, { ...deps(), ner: port }, signal());
    assert.equal(asked, NER_MODEL.limits.maxTexts * NER_MODEL.limits.maxQueued);
    asked = 0;
    await mask('{"key_1": 1001, "key_2": 1002}', { ...deps(), ner: port }, signal());
    assert.equal(asked, 2, 'the control: a page of two labels asks both');
});

// @lesson -- red with a free label's cells left to the context's reading of another value (mask.ts, askedSums, readAsASum): "Gehalt" over
// numbers the context reads as postcodes masked as postcodes, and in clear under a profile that leaves postcodes in clear; red with the
// label's sum still a guess, given way to the context's identifier; red with a cell the context read as a sum asked again.
test('@lesson a free label the model reads as naming money makes its cells amounts over the context\'s reading of another value, under any profile; one it reads otherwise leaves that reading, and a cell the context read as a sum is one, unasked', async () => {
    const base = nerDouble();
    const asked: string[] = [];
    // The context reads each table's numbers as its header has it; a label's text, "<label>: <value>", as money or as a postcode.
    const context: Record<string, Reading> = { Gehalt: 'postcode', PLZ: 'postcode', Salario: 'national_id', Lohn: 'amount' };
    const port: NerPort = {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((t) => {
            const label = /^(\p{L}+): \d+$/u.exec(t)?.[1];
            if (label !== undefined) {
                asked.push(t);
                const category: Reading = label === 'PLZ' ? 'postcode' : 'amount';
                return [{ start: label.length + 2, end: t.length, type: TAG_TYPE[category], category, score: 0.8 }];
            }
            const category = context[/^ID\t(\p{L}+)/u.exec(t)?.[1] ?? ''] ?? 'postcode';
            return [...t.matchAll(/\b\d{5}\b/gu)].map((m) => ({ start: m.index, end: m.index + 5, type: TAG_TYPE[category], category, score: 0.9 }));
        }),
    };
    const types = async (label: string, profile = DEFAULT_PROFILE) => {
        asked.length = 0;
        const masked = (await mask(`ID\t${label}\nA7\t48217\nB4\t53682`, { ...deps(), ner: port, profile }, signal())).masked;
        return [parseTags(masked).map((t) => ('type' in t ? t.type : t.kind)), [...asked]];
    };
    assert.deepEqual(await types('Gehalt'), [['AMOUNT', 'AMOUNT'], ['Gehalt: 48217']]);
    assert.deepEqual(await types('Gehalt', profileOf(['postcode'])), [['AMOUNT', 'AMOUNT'], ['Gehalt: 48217']], 'postcodes left in clear');
    assert.deepEqual(await types('Salario'), [['AMOUNT', 'AMOUNT'], ['Salario: 48217']], 'over an identifier\'s reading');
    assert.deepEqual(await types('Lohn'), [['AMOUNT', 'AMOUNT'], []], 'read as sums in their context: unasked');
    assert.deepEqual(await types('PLZ'), [['ADDRESS', 'ADDRESS'], ['PLZ: 48217']], 'the control: a label the model reads no money in');
});

// @lesson -- red with a statement's mark that ends no cell taken into its sum, or one that ends it left out (detectors/amount.ts, sumAround):
// "a fee of £12.50 DR today" masked with its mark, a word after it a title as much; "£12.50 DR" at a statement's column read positive.
test('@lesson a sum\'s mark after it, told apart: the detector\'s span, the masking\'s cover and the value read', async () => {
    const read = async (text: string) => {
        const result = await mask(text, deps(), signal());
        return [result.masked.replace(/\[AMOUNT_[0-9a-f]{16}_\d+\]/gu, '[AMOUNT]'), result.dictionary.tier3.map((v) => readAmount(v.value ?? '').value)];
    };
    assert.deepEqual(await read('A fee of £12.50 DR today.'), ['A fee of [AMOUNT] DR today.', [12.5]], 'a mark before a word: the sum alone, its mark in clear');
    assert.deepEqual(await read('05/03  FEE  £12.50 DR  1,246.20'), ['05/03  FEE  [AMOUNT]  [AMOUNT]', [-12.5, 1246.2]], 'a mark that ends its cell: the sum\'s sign');
});

// @lesson -- red with a money key's list items or its object's numbers taken as sums for being numbers (detectors/table.ts, held, the
// money object's numbers): '"loan_terms": [12, 24, 36]' and '"salary": {"year": 2025}' masked as amounts no reading made them; red with
// an object's number beside another pair asked of no one: a salary beside its effective date, or beside its total, in clear.
test('@lesson a money key\'s list items and its object\'s numbers are amounts where the model reads them so with the key\'s words, whatever else the object holds, none for being numbers', async () => {
    const base = nerDouble();
    const port: NerPort = {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((t) => {
            const m = /^salary(?: value)?: /u.exec(t);
            return m === null ? [] : [{ start: m[0].length, end: t.length, type: 'AMOUNT', category: 'amount', score: 0.8 }];
        }),
    };
    const amounts = async (text: string) => {
        const masked = (await mask(text, { ...deps(), ner: port }, signal())).masked;
        return parseTags(masked).filter((t) => t.kind === 'tier3' && t.type === 'AMOUNT').length;
    };
    assert.deepEqual([await amounts('{"salary": [48000, 52000]}'), await amounts('{"salary": {"value": 48000}}')], [2, 1], 'read so by the model');
    assert.deepEqual([await amounts('{"salary": {"value": 48000, "effective_date": "2024-01-01"}}'), await amounts('{"salary": {"value": 48000, "total": 52000}}')], [1, 2],
        'beside a date, or beside its total, which its key reads');
    assert.deepEqual([await amounts('{"loan_terms": [12, 24, 36]}'), await amounts('{"salary": {"year": 2025}}')], [0, 0]);
});

test('@lesson a name a hyphen at a line\'s end breaks is the hyphen\'s writing, a compound\'s, whatever the page or the registry write: its identity and its whole writing\'s share their letters, which the step\'s judge reads', async () => {
    // @lesson -- red with a broken name read as its whole writing where the page or the registry writes that one (pipeline/mask.ts): the
    // compound's identity is never minted, and her erasure, which reads the line's hyphen as written, misses the writing in clear.
    const O = 'ORGANIZATION' as const;
    const tag = (canonical: string) => `[ORGANIZATION_${identify(TEST_KEYS, O, canonical).id}]`;
    const known = (...canonicals: string[]) => new Map(canonicals.map((c) => [identify(TEST_KEYS, O, c).id, O] as const));
    const masked = async (text: string, given: readonly string[], knownTypes?: ReadonlyMap<string, NameType>) =>
        tagsOf((await mask(text, { ...deps({ names: given.map((g) => nameOf(g, O)) }), ...(knownTypes === undefined ? {} : { knownTypes }) }, signal())).masked);
    const broken = 'Zel-\nvian Holdings';
    assert.deepEqual(await masked(`Zelvian Holdings signed. The deal of ${broken} closed.`, ['Zelvian Holdings', broken]), [tag('zelvian holdings'), tag('zel vian holdings')]);
    assert.deepEqual(await masked(`The deal of ${broken} closed.`, [broken], known('zelvian holdings')), [tag('zel vian holdings')], 'the registry\'s whole writing');
    assert.deepEqual(await masked(`The deal of ${broken} closed.`, [broken], known('zelvian holdings', 'zel vian holdings')), [tag('zel vian holdings')], 'both known');
    assert.deepEqual(await masked('Kessel-Marr Holdings signed. The deal of Kessel-\nMarr Holdings closed.', ['Kessel-Marr Holdings', 'Kessel-\nMarr Holdings']),
        [tag('kessel marr holdings'), tag('kessel marr holdings')], 'a compound\'s own hyphen');
    assert.deepEqual(await masked(`The deal of ${broken} closed.`, [broken]), [tag('zel vian holdings')], 'the control: neither writing known, the hyphen\'s');
    // The hyphen's identity and the whole one's share their letters: the step's judge reads the two.
    const letters = (canonical: string) => whole(keysOf(TEST_KEYS, canonical)).letters;
    assert.deepEqual(letters('zel vian holdings'), letters('zelvian holdings'), 'the step reads the two writings as candidates');
});

test('@lesson a compound broken at its own hyphen before a capital keeps its own tag, though the registry knows the joined writing; a soft hyphen\'s writing is a whole name, or the spaced one\'s a line\'s hyphen writes', async () => {
    // @lesson -- red with a broken compound read as its joined writing: "Anna-Maria Rossi" takes Annamaria Rossi's tag; red with a soft hyphen's
    // line break kept: "Zel" and "vian" are two words of another name; red with a soft hyphen's writing read joined beside the same name a
    // line's hyphen breaks: two identities where `main` makes one.
    const P = 'PERSON' as const;
    const tag = (type: NameType, canonical: string) => `[${type}_${identify(TEST_KEYS, type, canonical).id}]`;
    const compound = 'Anna-\nMaria Rossi';
    const out = await mask(`The deal of ${compound} closed.`, { ...deps({ names: [nameOf(compound, P)] }),
        knownTypes: new Map([[identify(TEST_KEYS, P, 'annamaria rossi').id, P]]) }, signal());
    assert.deepEqual(tagsOf(out.masked), [tag(P, canonicalName(compound, P))]);
    assert.notEqual(canonicalName(compound, P), 'annamaria rossi', 'the control: two writings');
    const soft = 'Zel\u00AD\nvian Holdings';
    const O = 'ORGANIZATION' as const;
    assert.deepEqual(tagsOf((await mask(`Zelvian Holdings signed. The deal of ${soft} closed.`, deps({ names: [nameOf('Zelvian Holdings', O), nameOf(soft, O)] }), signal())).masked),
        [tag(O, 'zelvian holdings'), tag(O, 'zelvian holdings')]);
    for (const softly of ['Zel\u00ADvian Okoro', 'Zel\u00AD\nvian Okoro']) {
        const text = `Signed by ${softly}. Witnessed later by Zel-\nvian Okoro.`;
        assert.deepEqual(tagsOf((await mask(text, deps({ names: [nameOf(softly, P), nameOf('Zel-\nvian Okoro', P)] }), signal())).masked),
            [tag(P, 'zel vian okoro'), tag(P, 'zel vian okoro')], `a soft hyphen's writing beside the line's hyphen's: ${JSON.stringify(softly)}`);
    }
});

// @lesson -- red with a soft hyphen's writing read joined alone (pipeline/mask.ts): a name the registry holds as pipeline/8 read it, the soft
// hyphen a space, takes a new identity, its tag none of its passages' and its question reaching none of them, beside its joined writing too,
// and a name the write writes with a space beside it two; red with that reading taken where neither writing is known: it leaves pipeline/9's
// identity; red with that reading under the span's type alone: a title's writing the registry knows spaced as a practice takes a joined one of
// no one's; red with the resolution's canonical under another type kept: one it knows joined as a practice and spaced as a person is the practice's.
test('@lesson a name written with a soft hyphen takes the identity of its writing with the soft hyphen read as a space where the registry, under any type, or the write\'s other names hold that one, the joined one known or not; the joined one\'s else', async () => {
    const SH = '\u00AD';
    for (const [written, type] of [[`Zel${SH}vian Okoro`, 'PERSON'], [`Zel${SH}\nvian Okoro`, 'PERSON'], [`Gal${SH}voro Holdings`, 'ORGANIZATION'], [`\u738b${SH}\u6653\u6885`, 'PERSON']] as const) {
        const [joined, spaced] = [canonicalName(written, type), canonicalName(written.replace(/\u00AD/gu, ' '), type)];
        for (const [known, out] of [[[spaced], spaced], [[joined, spaced], spaced], [[joined], joined], [[], joined]] as const) {
            const knownTypes = new Map(known.map((c) => [identify(TEST_KEYS, type, c).id, type] as const));
            const result = await mask(`Signed by ${written}.`, { ...deps({ names: names([written, type]) }), knownTypes }, signal());
            assert.deepEqual(result.identities.map((i) => i.canonical), [out], `${JSON.stringify(written)}, known: ${known.join(' | ') || 'none'}`);
        }
        // Beside it in one write, its writing with a space, or the joined one: one identity, the one written plainly.
        const beside = async (plain: string) => (await mask(`Signed by ${written}. Seen by ${plain}.`, deps({ names: names([written, type], [plain, type]) }), signal()))
            .identities.map((i) => i.canonical);
        assert.deepEqual(await beside(written.replace(/\u00AD\n?/gu, ' ')), [spaced], `${JSON.stringify(written)} beside its spaced writing`);
        assert.deepEqual(await beside(written.replace(/\u00AD\n?/gu, '')), [joined], `${JSON.stringify(written)} beside its joined writing`);
    }
    // Written "Last, First", which pipeline/8 never turned around: the registry's identity of it so, not beside its spaced writing turned.
    const listed = `Ok${SH}oro, Zelvian`;
    for (const [known, beside, out] of [[['ok oro zelvian'], [], ['ok oro zelvian']], [[], ['Zelvian Ok oro'], ['zelvian ok oro', 'zelvian okoro']]] as const) {
        const knownTypes = new Map(known.map((c) => [identify(TEST_KEYS, 'PERSON', c).id, 'PERSON' as const] as const));
        const text = `Signed by ${listed}.${beside.map((b) => ` Seen by ${b}.`).join('')}`;
        const result = await mask(text, { ...deps({ names: names([listed, 'PERSON'], ...beside.map((b) => [b, 'PERSON'] as const)) }), knownTypes }, signal());
        assert.deepEqual(result.identities.map((i) => i.canonical).sort(), [...out], `${JSON.stringify(listed)}, known: ${known.join(' | ') || 'none'}, beside: ${beside.join(' | ') || 'none'}`);
    }
    // A title's writing, read as a person: the registry knows it as a practice, joined, and as the person, spaced; or as the practice alone, spaced.
    const titled = `Dr Zel${SH}vian Okoro`;
    for (const [known, out] of [[['dr zelvian okoro', 'zel vian okoro'], 'zel vian okoro'], [['dr zel vian okoro'], 'dr zel vian okoro'], [['dr zelvian okoro'], 'dr zelvian okoro']] as const) {
        const knownTypes = new Map(known.map((c, i) => [identify(TEST_KEYS, 'PERSON', c).id, i === known.length - 1 && known.length > 1 ? 'PERSON' as const : 'ORGANIZATION' as const] as const));
        const result = await mask(`Signed by ${titled}.`, { ...deps({ names: names([titled, 'PERSON']) }), knownTypes }, signal());
        assert.deepEqual(result.identities.map((i) => i.canonical), [out], `${JSON.stringify(titled)}, known: ${known.join(' | ')}`);
    }
});

// @lesson -- red with one identity made of a name's two writings in a script that writes no space between words, their canonicals two: the write
// proposes one id twice, beside two values, which the core refuses whole (services/core/src/ingest/contract.ts, SealedMaterialSchema).
test('@lesson a name of a script that writes no space between words, written with a space and without in one write, proposes each writing\'s identity once, in either order, of either type, either known', async () => {
    const pairs = [['\u738b\u6653\u6885', '\u738b \u6653\u6885'], ['\u5c71\u7530\u592a\u90ce', '\u5c71\u7530 \u592a\u90ce'], ['\ub0a8\uad81\ubbfc', '\ub0a8\uad81 \ubbfc'],
        ['\u0e2a\u0e21\u0e0a\u0e32\u0e22\u0e43\u0e08\u0e14\u0e35', '\u0e2a\u0e21\u0e0a\u0e32\u0e22 \u0e43\u0e08\u0e14\u0e35']] as const;
    for (const [joined, spaced] of pairs) {
        for (const type of ['PERSON', 'ORGANIZATION'] as const) {
            for (const [first, second] of [[joined, spaced], [spaced, joined]]) {
                for (const known of [[], [first], [second]]) {
                    const knownTypes = new Map(known.map((n) => [identify(TEST_KEYS, type, canonicalName(n, type)).id, type] as const));
                    const result = await mask(`Signed by ${first}. Verified by ${second}.`, { ...deps({ names: names([first, type], [second, type]) }), knownTypes }, signal());
                    const ids = result.identities.map((i) => i.id);
                    const label = `${first} then ${second}, ${type}, known: ${known.length}`;
                    assert.deepEqual([ids.length, new Set(ids).size], [2, 2], label);
                    for (const identity of result.identities) assert.equal(identity.id, identify(TEST_KEYS, identity.type, identity.canonical).id, label);
                    assert.equal(new Set(tagsOf(result.masked)).size, 2, label);
                }
            }
        }
    }
});
