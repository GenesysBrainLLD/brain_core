import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { profileOf, TAG_TYPE, type Profile, type Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed, modelView } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { knownRests, type Part } from './address.ts';
import { BODY_MOST, Bodies } from './bodies.ts';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { resolveSpans } from './spans.ts';

// The scan of a released reading (pipeline/spans.ts): what a reading the profile leaves in clear holds that the write masks elsewhere or
// the registry knows stays masked where it stands. A name the registry knows is found at every length the scan's bound allows, whatever
// the write masks; a value in every form, whatever its length in another; and each loop of the scan costs its text's length, counted in
// operations, never by a clock.

type Given = { readonly surface: string; readonly category: Reading; readonly score?: number; readonly nth?: number };

/** A port that reads, in each text it is given, the surfaces given -- at their nth occurrence, or at every one -- as the categories given. */
function port(given: readonly Given[]): NerPort {
    const base = nerDouble();
    let calls = 0;
    const read = (text: string, list: readonly Given[]): NerSpan[] => list.flatMap((g) => {
        const out: NerSpan[] = [];
        let k = 0;
        for (let at = text.indexOf(g.surface); at >= 0; at = text.indexOf(g.surface, at + 1), k++) {
            if (g.nth !== undefined && g.nth !== k) continue;
            out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: g.score ?? 0.9 });
        }
        return out;
    }).sort((a, b) => a.start - b.start || a.end - b.end);
    // The first call reads the windows; one after it, a switched-off container's text alone, reads nothing here.
    return { identity: base.identity, maxChars: base.maxChars, detect: async (texts) => texts.map((t) => (++calls === 1 ? read(t, given) : [])) };
}
const signal = () => new AbortController().signal;
function deps(ner: NerPort, profile?: Profile, knownTypes?: ReadonlyMap<string, NameType>): MaskDeps {
    return {
        keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
        findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s),
        ...(profile === undefined ? {} : { profile }), ...(knownTypes === undefined ? {} : { knownTypes }),
    };
}
const run = (text: string, given: readonly Given[], profile?: Profile, knownTypes?: ReadonlyMap<string, NameType>) => mask(text, deps(port(given), profile, knownTypes), signal());
const registryOf = (result: MaskResult) => new Map(result.identities.filter((x) => x.class === 'name').map((x) => [x.id, x.type as NameType]));
const tags = (result: MaskResult) => parseTags(result.masked).map((t) => result.masked.slice(t.start, t.end));

test('@lesson a name the registry knows is found inside a released reading at every length the scan\'s bound allows, whatever the write masks', async () => {
    // Write 1 masks a name of seven words, its registry is passed to write 2, where the name stands inside an organization read alone,
    // with the organizations switched off. Bounded by the write's own longest name, six words, the scan would leave it whole in clear.
    const orgs = profileOf(['organization']);
    for (const words of [6, 7, 11, 16]) {
        const name = ['Ada', 'Beatrice', 'Coralie', 'Delphine', 'Elise', 'Fiona', 'Greer', 'Hester', 'Imogen', 'Juniper', 'Katriel', 'Lisette', 'Maren',
            'Noemi', 'Odile', 'Perpetua'].slice(0, words - 1).join(' ') + ' Quennell';
        for (const first of [undefined, orgs]) {
            const one = await run(`${name} submitted the report.`, [{ surface: name, category: 'person' }], first);
            assert.ok(!one.masked.includes('Quennell'), one.masked);
            const two = await run(`${name} Foundation filed the invoice.`, [{ surface: `${name} Foundation`, category: 'organization' }], orgs, registryOf(one));
            assert.ok(!two.masked.includes('Quennell') && two.masked.includes('Foundation filed'), `${words} words: ${two.masked}`);
            assert.equal(tags(two)[0], tags(one)[0], 'the identity the project holds, under its tag');
        }
    }
    // The control: the name masked in the same write is found.
    const seven = 'Ada Beatrice Coralie Delphine Elise Fiona Greer';
    const same = await run(`${seven} submitted a report. ${seven} Foundation filed the invoice.`, [{ surface: seven, category: 'person', nth: 0 }, { surface: `${seven} Foundation`, category: 'organization' }], orgs);
    assert.ok(!same.masked.includes('Greer'), same.masked);
    // The negative control: another identity -- one word changed, or a name the registry does not know -- is never masked.
    const one = await run(`${seven} submitted the report.`, [{ surface: seven, category: 'person' }]);
    for (const other of ['Ada Beatrice Coralie Delphine Elise Fiona Grey', 'Ada Beatrice Coralie Delphine Elise Fiona', 'Beatrice Coralie Delphine Elise Fiona Greer']) {
        const two = await run(`${other} Foundation filed the invoice.`, [{ surface: `${other} Foundation`, category: 'organization' }], orgs, registryOf(one));
        assert.equal(two.masked, `${other} Foundation filed the invoice.`, other);
    }
});

test('@lesson a value is found inside a released reading in every form the write masks it, whatever its length there: a compatibility form and the apostrophe, both ways', async () => {
    // "raffle77" read as a username, then written with the ligature U+FB04 ("ffl", two units fewer) inside an organization read alone,
    // the organizations switched off. Cut by the masked value's own length, the shorter form would never be compared.
    const ffl = String.fromCodePoint(0xfb04);
    const wide = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? String.fromCodePoint(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
    const typographic = String.fromCodePoint(0x2019);
    const orgs = profileOf(['organization']);
    // Full-width forms: the model reads the digits' view (ner/windows.ts, modelView), which writes them as ASCII; its readings are given as it
    // reads them, and the text keeps the full-width form, which the scan alone compares.
    // With the tags each pair takes: an identifier's canonical is NFKC's (modelValues.ts), so a compatibility form takes its plain form's tag
    // and the codec gives the first form back for it (the declared first form); its case and its apostrophe keep canonicals of their own,
    // and so tags of their own (one identity, two tags, declared).
    const cases: Array<readonly [string, string, number]> = [
        ['raffle77', `ra${ffl}e77`, 1], [`ra${ffl}e77`, 'raffle77', 1],
        ['raffle77', `${wide('raffle')}77`, 1], [`${wide('raffle')}77`, 'raffle77', 1], ['RAFFLE77', 'raffle77', 2],
        ["o'brien77", `o${typographic}brien77`, 2], [`o${typographic}brien77`, "o'brien77", 2],
    ];
    for (const [masked, written, distinct] of cases) {
        const text = `Ask ${masked} on the portal. ${written} Trading Ltd filed the invoice.`;
        const result = await run(text, [{ surface: modelView(masked), category: 'username', nth: 0 }, { surface: modelView(`${written} Trading Ltd`), category: 'organization' }], orgs);
        assert.ok(result.masked.endsWith(' Trading Ltd filed the invoice.') && !result.masked.includes(`${written} Trading`), `${JSON.stringify([masked, written])}: ${result.masked}`);
        assert.equal(tags(result).length, 2, result.masked);
        assert.equal(new Set(tags(result)).size, distinct, result.masked);
    }
    // An identifier by its characters, in full-width digits: one number whatever its form. The model reads the organization in the digits'
    // view, the text holds the full-width form.
    const account = await run(`Account 40308669 was opened. Ref: ACME LTD ${wide('4030 8669')} TREASURY.`,
        [{ surface: '40308669', category: 'bank_account' }, { surface: 'ACME LTD 4030 8669 TREASURY', category: 'organization', score: 0.6 }], orgs);
    assert.ok(!account.masked.includes(wide('8669')) && account.masked.includes('ACME LTD'), account.masked);
    // The negative control: another value, one letter changed, stays in clear with the organization.
    const other = await run('Ask raffle77 on the portal. raffle78 Trading Ltd filed the invoice.', [{ surface: 'raffle77', category: 'username', nth: 0 }, { surface: 'raffle78 Trading Ltd', category: 'organization' }], orgs);
    assert.ok(other.masked.endsWith(' raffle78 Trading Ltd filed the invoice.'), other.masked);
});

/**
 * The operations a call makes, counted at the builtins every loop of the scan goes through -- a string's slice, its fold, a map's and a
 * set's look-up, an array's push, a pattern's run -- each wrapped for the call and given back after it, a string a call makes counted by
 * its length too, as what a slice copies is its work. A count, never a clock: a load on the machine moves no count.
 */
function operations(f: () => unknown): number {
    let count = 0;
    const wrapped: Array<readonly [object, string, unknown]> = [];
    const wrap = (owner: object, name: string) => {
        const original = (owner as Record<string, unknown>)[name] as (...a: unknown[]) => unknown;
        wrapped.push([owner, name, original]);
        Object.defineProperty(owner, name, {
            value: function (this: unknown, ...a: unknown[]) {
                const out = original.apply(this, a);
                count += 1 + (typeof out === 'string' ? out.length : 0);
                return out;
            },
            writable: true, configurable: true,
        });
    };
    for (const name of ['slice', 'normalize', 'toLowerCase', 'replace', 'indexOf', 'codePointAt', 'charCodeAt']) wrap(String.prototype, name);
    for (const name of ['get', 'has', 'set']) wrap(Map.prototype, name);
    for (const name of ['has', 'add']) wrap(Set.prototype, name);
    wrap(Array.prototype, 'push');
    for (const name of ['exec', 'test']) wrap(RegExp.prototype, name);
    try {
        f();
    } finally {
        for (const [owner, name, original] of wrapped) Object.defineProperty(owner, name, { value: original, writable: true, configurable: true });
    }
    return count;
}

/** Four times the text costs about four times the operations: five times at most, a sort's logarithm with them, where a square's is sixteen. */
function assertLinear(what: string, cost: (n: number) => number, n: number): void {
    const small = cost(n);
    const large = cost(4 * n);
    assert.ok(large <= 5 * small, `${what}: ${small} operations at ${n}, ${large} at ${4 * n}, ${(large / small).toFixed(2)} times`);
}

const ORGS = { profile: profileOf(['organization']), knownName: () => undefined };
const KNOWS = { profile: profileOf(['organization']), knownName: () => undefined, knowsNames: true };

test('@lesson the scan of a released reading costs its words, on an account before an organization\'s words: an identifier\'s walk abandons a prefix no masked identifier has', () => {
    // An account of n digits and an organization of n words "Q" after it, the organizations switched off. Walked on from each word to the
    // masked account's length whatever the word, the scan would cost n(n+1)/2 + 8n steps of the fold.
    const shape = (n: number) => () => {
        const account = '7'.repeat(n);
        const text = `${account} | ${Array(n).fill('Q').join(' ')} Limited`;
        const spans: NerSpan[] = [{ start: 0, end: n, type: 'IDENTIFIER', category: 'bank_account', score: 0.99 },
            { start: n + 3, end: text.length, type: 'ORGANIZATION', category: 'organization', score: 0.99 }];
        const resolved = resolveSpans(text, [], spans, ORGS);
        assert.ok(resolved.spans.some((s) => s.start === 0 && s.end === n), 'the account stays masked');
    };
    assertLinear('an account before an organization\'s words', (n) => operations(shape(n)), 128);
    // The walk alone, where its steps are all that is counted: an identifier as long as the bound, the reading's words none of its prefixes.
    // Walked on to the identifier's length from each word, n words cost n(n+1)/2 steps up to the bound.
    const masked = new Bodies([['7'.repeat(BODY_MOST), 0]]);
    const walk = (n: number) => () => {
        const text = `${Array(n).fill('q').join(' ')} limited`;
        assert.deepEqual(masked.within(text, 0, text.length), []);
    };
    assertLinear('the identifiers\' walk over words no masked identifier begins with', (n) => operations(walk(n)), 16);
    // Its positive control: the same walk finds the identifier written in groups, and the longest from a word.
    const found = new Bodies([['40308669', 0], ['4030', 1]]).within('ref 4030 8669 and 4030', 0, 22);
    assert.deepEqual(found, [{ start: 4, end: 13, source: 0 }, { start: 18, end: 22, source: 1 }]);
});

test('@lesson each loop of the scan costs its text\'s length on the worst shape found for it -- an identifier\'s every prefix, values of many lengths, a known name\'s windows', () => {
    // An identifier's walk where every word is a prefix of the longest masked one: bounded by BODY_MOST letters and digits a word.
    const prefixes = (n: number) => () => {
        const account = '7'.repeat(64);
        const text = `${account} | ${Array(n).fill('7').join(' ')} Limited`;
        resolveSpans(text, [], [{ start: 0, end: 64, type: 'IDENTIFIER', category: 'bank_account', score: 0.99 },
            { start: 67, end: text.length, type: 'ORGANIZATION', category: 'organization', score: 0.99 }], ORGS);
    };
    assertLinear('an identifier whose every prefix a released reading holds', (n) => operations(prefixes(n)), 256);
    // Values that share a first word and differ in length, each held by a released reading, as many lengths as the text holds: one pass of
    // the dictionary, whatever they share. Asked by their first word and each length, the text's length to the power 1.5.
    const lengths = (length: number) => () => {
        let text = '';
        const spans: NerSpan[] = [];
        for (let i = 0; text.length < length; i++) {
            const value = `ACC ${'9'.repeat(1 + i)}`;
            const org = `Ostler ${value} Fund`;
            const line = `Pay ${value} now. Ref: ${org}.\n`;
            spans.push({ start: text.length + 4, end: text.length + 4 + value.length, type: 'IDENTIFIER', category: 'customer_number', score: 0.9 });
            const o = text.length + line.indexOf(org);
            spans.push({ start: o, end: o + org.length, type: 'ORGANIZATION', category: 'organization', score: 0.6 });
            text += line;
        }
        resolveSpans(text, [], spans, ORGS);
    };
    assertLinear('values of many lengths that share a first word', (n) => operations(lengths(n)), 16_000);
    // A long released reading with a registry that holds names: sixteen words a window at most.
    const windows = (n: number) => () => {
        const org = `${Array.from({ length: n }, (_, i) => `Word${i}`).join(' ')} Holdings`;
        resolveSpans(org, [], [{ start: 0, end: org.length, type: 'ORGANIZATION', category: 'organization', score: 0.9 }], KNOWS);
    };
    assertLinear('a known name\'s windows over a long released reading', (n) => operations(windows(n)), 128);
});

test('@lesson the known rests of the addresses read whole are found in one pass, whatever lengths they share a first word with', () => {
    // Rests "Flat A1", "Flat AA1" and on, each an address read whole, each written again beside a part, as many lengths as the text holds.
    // Asked by their first word and each length, the text's length to the power 1.5.
    const rests = (length: number) => () => {
        let text = '';
        const parts: Part[] = [];
        let n = 0;
        for (let k = 0; text.length < length; k++, n++) {
            const rest = `Flat ${'A'.repeat(1 + k)}1`;
            const whole = `${rest}, Main Street`;
            parts.push({ start: text.length, end: text.length + whole.length, category: 'address' });
            parts.push({ start: text.length + rest.length + 2, end: text.length + whole.length, category: 'street' });
            text += `${whole}; again ${rest}, Leeds.\n`;
        }
        const found = knownRests(text, parts);
        assert.ok(found.length >= n, 'every rest found again');
    };
    assertLinear('rests of many lengths that share a first word', (n) => operations(rests(n)), 16_000);
});

test('@lesson declared: a name the write masks or the registry knows is masked inside a released reading in any case -- a mailing list in lower case read as a username --, and its other lower-case occurrences stay as under the default', async () => {
    // With the usernames switched off, the scan finds a project's name inside a mailing list's name without regard to case (its canonicals)
    // and masks it there under the organization's tag; the other occurrences of the name in lower case stay in clear, as they do under the
    // default -- the propagation carries a capitalized surface to capitalized occurrences alone (pipeline/propagation.ts), a declared limit.
    const text = 'Brightwater shipped release 4. Questions go to the brightwater-devel list; the brightwater wiki has the notes.';
    const given: Given[] = [{ surface: 'Brightwater', category: 'organization', nth: 0 }, { surface: 'brightwater-devel', category: 'username' }];
    const usernames = await run(text, given, profileOf(['username']));
    assert.match(usernames.masked, /^\[ORGANIZATION_([0-9a-f]{16})\] shipped release 4\. Questions go to the \[ORGANIZATION_\1\]-devel list; the brightwater wiki has the notes\.$/u);
    const byDefault = await run(text, given);
    assert.match(byDefault.masked, /^\[ORGANIZATION_[0-9a-f]{16}\] shipped release 4\. Questions go to the \[IDENTIFIER_[0-9a-f]{16}\] list; the brightwater wiki has the notes\.$/u);
    // The registry's name, in a later write that holds the list alone.
    const later = 'Questions go to the brightwater-devel list; the brightwater wiki has the notes.';
    const known = await run(later, [{ surface: 'brightwater-devel', category: 'username' }], profileOf(['username']), registryOf(usernames));
    assert.match(known.masked, /^Questions go to the \[ORGANIZATION_[0-9a-f]{16}\]-devel list; the brightwater wiki has the notes\.$/u);
});

test('@lesson a value is found beside a sign NFKC writes with letters, in an apostrophe NFKC writes, across a grapheme\'s jamo and voiced mark, and before the modifier apostrophe', async () => {
    // Red with the fold writing the numero sign "No" and the trade mark sign "TM": an account beside one is no whole word in it and stands
    // in clear inside a released organization; with the apostrophes NFKC writes read before NFKC; with a character and its marks alone, a
    // Hangul syllable's jamo and a half-width katakana's voiced mark apart; and with a value before the modifier letter apostrophe, an
    // apostrophe to the fold, a word's piece to the text's own check.
    const orgs = profileOf(['organization']);
    const sign = (cp: number) => String.fromCodePoint(cp);
    for (const org of [`ACME LTD ${sign(0x2116)}40308669 TREASURY`, `ACME LTD 40308669${sign(0x2122)} TREASURY`, `ACME LTD ${sign(0x2121)}40308669 TREASURY`,
        `ACME LTD 40308669${sign(0x338f)} TREASURY`, `ACME LTD ${sign(0x2116)}4030 8669 TREASURY`]) {
        const result = await run(`Account 40308669 was opened. Ref: ${org}.`,
            [{ surface: '40308669', category: 'bank_account', nth: 0 }, { surface: modelView(org), category: 'organization', score: 0.6 }], orgs);
        const ref = result.masked.slice(result.masked.indexOf('Ref:'));
        assert.ok(!ref.includes('8669') && ref.includes('ACME LTD'), result.masked);
    }
    // A username beside the trade mark sign, and before the modifier letter apostrophe; the right single quote, the control.
    for (const written of [`raffle77${sign(0x2122)}`, `raffle77${sign(0x2bc)}s`, `raffle77${sign(0x2019)}s`]) {
        const result = await run(`Ask raffle77 on the portal. ${written} Trading Ltd filed the invoice.`,
            [{ surface: 'raffle77', category: 'username', nth: 0 }, { surface: modelView(`${written} Trading Ltd`), category: 'organization' }], orgs);
        assert.ok(!result.masked.includes('raffle77'), result.masked);
    }
    // The apostrophes NFKC writes, both ways: the full-width grave accent, the Greek varia; and the apostrophe n, NFKC's modifier apostrophe
    // and n. The model reads the digits' view (ner/windows.ts, modelView), which writes the full-width forms as ASCII: its readings are given
    // so.
    const pairs: Array<readonly [string, string]> = [];
    for (const apostrophe of ["'", sign(0x2019), sign(0x2bc)]) {
        for (const other of [sign(0xff40), sign(0x1fef)]) pairs.push([`o${apostrophe}brien77`, `o${other}brien77`], [`o${other}brien77`, `o${apostrophe}brien77`]);
    }
    pairs.push([`ka${sign(0x149)}ru77`, `ka${sign(0x2bc)}nru77`], [`ka${sign(0x2bc)}nru77`, `ka${sign(0x149)}ru77`]);
    // A Hangul name in its syllables and in its jamo, a katakana name full and half width, both ways.
    const syllables = `${sign(0xbbfc)}${sign(0xc218)}77`;
    const jamo = `${sign(0x1106)}${sign(0x1175)}${sign(0x11ab)}${sign(0x1109)}${sign(0x116e)}77`;
    const full = `${sign(0x30c0)}${sign(0x30a4)}${sign(0x30b9)}${sign(0x30b1)}77`;
    const half = `${sign(0xff80)}${sign(0xff9e)}${sign(0xff72)}${sign(0xff7d)}${sign(0xff79)}77`;
    pairs.push([syllables, jamo], [jamo, syllables], [full, half], [half, full]);
    for (const [maskedForm, written] of pairs) {
        const result = await run(`Ask ${maskedForm} on the portal. ${written} Trading Ltd filed the invoice.`,
            [{ surface: modelView(maskedForm), category: 'username', nth: 0 }, { surface: modelView(`${written} Trading Ltd`), category: 'organization' }], orgs);
        assert.ok(result.masked.endsWith(' Trading Ltd filed the invoice.') && !result.masked.includes(written), `${JSON.stringify([maskedForm, written])}: ${result.masked}`);
    }
});

test('@lesson a name the write masks or the registry knows is found whole inside a released reading though a value the write masks is one of its words', async () => {
    // Red with the values looked up first, taking their words, and a name's windows passing over any stretch a value holds: "Ada" masked
    // as a username leaves the rest of "Ada Beatrice Quennell" in clear inside a released organization's name.
    const orgs = profileOf(['organization']);
    const name = 'Ada Beatrice Quennell';
    for (const handle of ['ada', 'quennell']) {
        const text = `${name} wrote it. Ping ${handle} on the chat. ${name} Foundation filed the invoice.`;
        const given = [{ surface: handle, category: 'username' as const, nth: 0 }, { surface: `${name} Foundation`, category: 'organization' as const }];
        // The name masked in the same write.
        const same = await run(text, [{ surface: name, category: 'person', nth: 0 }, ...given], orgs);
        assert.ok(!/Beatrice|Quennell/.test(same.masked) && same.masked.endsWith(' Foundation filed the invoice.'), same.masked);
        // The name the registry knows from an earlier write.
        const earlier = await run(`${name} submitted the report.`, [{ surface: name, category: 'person' }]);
        const later = await run(text.replace(`${name} wrote it. `, ''), given, orgs, registryOf(earlier));
        assert.ok(!/Beatrice|Quennell/.test(later.masked) && later.masked.endsWith(' Foundation filed the invoice.'), later.masked);
    }
    // The control: no username, the name found whole.
    const control = await run(`${name} wrote it. ${name} Foundation filed the invoice.`, [{ surface: name, category: 'person', nth: 0 }, { surface: `${name} Foundation`, category: 'organization' }], orgs);
    assert.ok(!/Beatrice|Quennell/.test(control.masked), control.masked);
});

test('@lesson a value is found inside a released reading written with another writing\'s spaces and marks -- a no-break space, full-width punctuation, a circled letter -- and up to a zero-width joiner, in any case', async () => {
    // Red with every sign that opens no word kept as written: a value written again with no-break spaces or with full-width punctuation is
    // another word to the fold and stands in clear inside a released organization; and with a zero-width joiner or non-joiner joined to the
    // letter before it in one grapheme: a reading that ends between the two loses its last letter in the fold, and a capital with one is
    // not lowered.
    const orgs = profileOf(['organization']);
    const sign = (cp: number) => String.fromCodePoint(cp);
    const wide = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? String.fromCodePoint(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
    const nbsp = (s: string) => s.replaceAll(' ', sign(0xa0));
    // The sentence that holds the value, the value as the model reads it there, its category, and the organization that holds its other
    // writing, released.
    const cases: Array<readonly [string, string, Reading, string]> = [
        ['Call 020 7946 0958 today.', '020 7946 0958', 'phone', `Acme ${nbsp('020 7946 0958')} Trading Ltd`],
        [`Call ${nbsp('020 7946 0958')} today.`, nbsp('020 7946 0958'), 'phone', 'Acme 020 7946 0958 Trading Ltd'],
        ['Born 12 March 1985 in Leeds.', '12 March 1985', 'dob', `The ${nbsp('12 March 1985')} Trust`],
        ['Ask raffle_77 on the portal.', 'raffle_77', 'username', `${wide('raffle_77')} Trading Ltd`],
        ['Ask raffle.77 on the portal.', 'raffle.77', 'username', `${wide('raffle.77')} Trading Ltd`],
        ['Ask raffle-77 on the portal.', 'raffle-77', 'username', `${wide('raffle-77')} Trading Ltd`],
        ['Call 03-1234-5678 today.', '03-1234-5678', 'phone', `ACME ${wide('03-1234-5678')} Trading Ltd`],
        ['Ask raffle77 on the portal.', 'raffle77', 'username', `${sign(0x24e1)}affle77 Trading Ltd`],
        [`Ask raffle77${sign(0x200c)} on the portal.`, 'raffle77', 'username', 'raffle77 Trading Ltd'],
        [`Ask raffle77${sign(0x200d)} on the portal.`, 'raffle77', 'username', 'raffle77 Trading Ltd'],
        [`Ask love${sign(0x200d)}lace77 on the portal.`, `love${sign(0x200d)}lace77`, 'username', `LOVE${sign(0x200d)}LACE77 Trading Ltd`],
        [`Ask auf${sign(0x200c)}lage77 on the portal.`, `auf${sign(0x200c)}lage77`, 'username', `AUF${sign(0x200c)}LAGE77 Trading Ltd`],
    ];
    for (const [first, value, category, org] of cases) {
        const result = await run(`${first} ${org} filed the invoice.`,
            [{ surface: modelView(value), category, nth: 0 }, { surface: modelView(org), category: 'organization' }], orgs);
        // After the first sentence: the organization's last word in clear, and no digit of the value's other writing, whole or in part.
        const rest = result.masked.slice(result.masked.indexOf('. ') + 2);
        assert.ok(rest.endsWith(` ${org.slice(org.lastIndexOf(' ') + 1)} filed the invoice.`), `${JSON.stringify(first)}: ${result.masked}`);
        const untagged = parseTags(rest).reduceRight((t, tag) => t.slice(0, tag.start) + t.slice(tag.end), rest);
        assert.ok(!/\p{Nd}/u.test(untagged), `${JSON.stringify(first)}: ${result.masked}`);
    }
    // An account in full-width digits and hyphen, the organization read at 0.6.
    const account = await run(`Account 4030-8669 was opened. Ref: ACME LTD ${wide('4030-8669')} TREASURY.`,
        [{ surface: '4030-8669', category: 'bank_account', nth: 0 }, { surface: modelView(`ACME LTD ${wide('4030-8669')} TREASURY`), category: 'organization', score: 0.6 }], orgs);
    assert.ok(!account.masked.includes(wide('8669')) && account.masked.includes('ACME LTD'), account.masked);
    // The negative control: another value, one digit changed, stays in clear with the organization, in either writing.
    const other = await run(`Call 020 7946 0958 today. Acme ${nbsp('020 7946 0959')} Trading Ltd filed the invoice.`,
        [{ surface: '020 7946 0958', category: 'phone', nth: 0 }, { surface: modelView(`Acme ${nbsp('020 7946 0959')} Trading Ltd`), category: 'organization' }], orgs);
    assert.ok(other.masked.endsWith(` Acme ${nbsp('020 7946 0959')} Trading Ltd filed the invoice.`), other.masked);
});

// ---------------------------------------------------------------- the code points read as a name's canonical and its keys read them

const cp = (point: number) => String.fromCodePoint(point);
/** A text's ASCII letters and digits in circled letters and digits: one code point each, a symbol or a digit to Unicode, a letter or a digit to NFKC. */
const circled = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? cp(0x24b6 + ch.charCodeAt(0) - 65) : /[a-z]/.test(ch) ? cp(0x24d0 + ch.charCodeAt(0) - 97)
    : ch === '0' ? cp(0x24ea) : /[1-9]/.test(ch) ? cp(0x2460 + Number(ch) - 1) : ch)).join('');
const fullWidth = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? cp(ch.codePointAt(0)! + 0xfee0) : ch)).join('');

test('@lesson an address\'s known rest is read as the fold writes it: written again in full-width letters and digits beside a part, it is masked as its NFKC spelling is; written in circled letters and digits in the address read whole, it is found in ASCII elsewhere', async () => {
    // Trimmed, kept and looked up as written, "QV1 2AB" met as its full-width writing beside the town would stand in clear, where its NFKC
    // spelling is masked as a part of the address; and a rest the address read whole writes in circled letters would be no rest.
    const parts = [{ surface: '12 Quen Street, Veltby QV1 2AB', category: 'address' as const }, { surface: '12 Quen Street', category: 'street' as const },
        { surface: 'Veltby', category: 'city' as const }];
    for (const postcode of [fullWidth('QV1 2AB'), 'QV1 2AB']) {
        const result = await run(`Deliver to 12 Quen Street, Veltby QV1 2AB by noon.\nThe depot in Veltby ${postcode} confirmed.`, parts);
        assert.match(result.masked, /^Deliver to \[ADDRESS_[0-9a-f]+_1\] by noon\.\nThe depot in \[ADDRESS_[0-9a-f]+_2\] confirmed\.$/u, postcode);
    }
    for (const rest of [circled('QV1 2AB'), 'QV1 2AB']) {
        const text = `Deliver to 12 Quen Street, Veltby ${rest} by noon.\nThe depot in Veltby QV1 2AB confirmed.`;
        const whole = `12 Quen Street, Veltby ${rest}`;
        const at = (s: string, from = 0) => text.indexOf(s, from);
        const found = knownRests(text, [{ start: at(whole), end: at(whole) + whole.length, category: 'address' },
            { start: at('12 Quen Street'), end: at('12 Quen Street') + 14, category: 'street' }, { start: at('Veltby'), end: at('Veltby') + 6, category: 'city' },
            { start: at('Veltby', at('depot')), end: at('Veltby', at('depot')) + 6, category: 'city' }]);
        assert.deepEqual(found.map((p) => text.slice(p.start, p.end)), [rest, 'QV1 2AB'], rest);
    }
});

test('@lesson the scan of a released reading reads its words and their edges on the fold: a masked name in circled letters inside a released organization is masked there, and a value after a letter NFKC writes with a middle dot -- each as its NFKC spelling', async () => {
    // Taken as written, a masked person's name written in circled letters inside a released organization is no word, and would stand in
    // clear beside the person's tag; and a value found whole on the fold would be refused by its edge read
    // on the text, U+0140 a letter there where NFKC writes "l" and a middle dot.
    const orgs = profileOf(['organization']);
    for (const name of [circled('Quen Veltra'), 'Quen Veltra']) {
        const result = await run(`Quen Veltra signed the lease. The tenant is ${name} Holdings.`,
            [{ surface: 'Quen Veltra', category: 'person', nth: 0 }, { surface: `${name} Holdings`, category: 'organization' }], orgs);
        assert.match(result.masked, /^\[PERSON_([0-9a-f]{16})\] signed the lease\. The tenant is \[PERSON_\1\] Holdings\.$/u, name);
    }
    for (const org of [`ACME Velt${cp(0x140)}40308669 TREASURY`, `ACME Velt${cp(0x140)}40308669 TREASURY`.normalize('NFKC')]) {
        const result = await run(`Account 40308669 was opened. Ref: ${org}.`,
            [{ surface: '40308669', category: 'bank_account', nth: 0 }, { surface: org, category: 'organization', score: 0.6 }], orgs);
        assert.ok(!result.masked.slice(result.masked.indexOf('Ref:')).includes('8669'), `${org}: ${result.masked}`);
    }
    // The control: another value, one digit changed, stays in clear with the organization.
    const other = await run(`Account 40308669 was opened. Ref: ACME Velt${cp(0x140)}40308668 TREASURY.`,
        [{ surface: '40308669', category: 'bank_account', nth: 0 }, { surface: `ACME Velt${cp(0x140)}40308668 TREASURY`, category: 'organization', score: 0.6 }], orgs);
    assert.ok(other.masked.endsWith(`Ref: ACME Velt${cp(0x140)}40308668 TREASURY.`), other.masked);
});

test('@lesson the scan of a released reading folds a code point NFKC writes as one letter as that letter: a masked name in outlined capitals or in Kangxi radicals inside a released organization is masked there, as its NFKC spelling is', async () => {
    // Kept as signs, these code points would make the name written in them no word of the released organization's fold, in clear inside it
    // beside the person's tag.
    const orgs = profileOf(['organization']);
    const outlined = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? cp(0x1ccd6 + ch.charCodeAt(0) - 65) : ch)).join('');
    for (const name of [outlined('QUEN VELTRA'), 'QUEN VELTRA']) {
        const result = await run(`Quen Veltra signed the lease. The tenant is ${name} Holdings.`,
            [{ surface: 'Quen Veltra', category: 'person', nth: 0 }, { surface: `${name} Holdings`, category: 'organization' }], orgs);
        assert.match(result.masked, /^\[PERSON_([0-9a-f]{16})\] signed the lease\. The tenant is \[PERSON_\1\] Holdings\.$/u, name);
    }
    // KANGXI RADICAL MOUNTAIN and FIELD, the ideographs NFKC writes for them.
    const radicals = `${cp(0x2f2d)}${cp(0x2f65)}`;
    const ideographs = radicals.normalize('NFKC');
    for (const name of [radicals, ideographs]) {
        const result = await run(`${ideographs} signed the lease. The tenant is ${name} Holdings.`,
            [{ surface: ideographs, category: 'person', nth: 0 }, { surface: `${name} Holdings`, category: 'organization' }], orgs);
        assert.match(result.masked, /^\[PERSON_([0-9a-f]{16})\] signed the lease\. The tenant is \[PERSON_\1\] Holdings\.$/u, name);
    }
});

test('@lesson the scan counts a masked value\'s letters and digits and a masked name\'s words on the fold: a postcode and a handle in circled letters are looked up, a name of seven words in circled letters bounds the scan at seven', async () => {
    // A value of Tier 3 is looked up with three letters or digits at least, a value of any kind with one, and a name over as many words as
    // the write's longest masked name: each counted on the fold, where a circled letter counts.
    const orgs = profileOf(['organization']);
    for (const [value, category, org] of [[circled('QV1'), 'postcode', 'QV1 Holdings Ltd'], [circled('quillon'), 'username', 'Quillon Trading Ltd']] as const) {
        for (const written of [value, value.normalize('NFKC')]) {
            const result = await run(`Ask ${written} at the desk. ${org} filed the invoice.`,
                [{ surface: written, category, nth: 0 }, { surface: org, category: 'organization' }], orgs);
            const rest = result.masked.slice(result.masked.indexOf('desk. ') + 6);
            assert.ok(!rest.includes(org.slice(0, org.indexOf(' '))) && rest.endsWith(' filed the invoice.'), `${written}: ${result.masked}`);
        }
    }
    const name = 'Ada Beatrice Coralie Delphine Elise Fiona Quennell';
    for (const written of [circled(name), name]) {
        const result = await run(`${written} submitted the report. ${name} Foundation filed the invoice.`,
            [{ surface: written, category: 'person', nth: 0 }, { surface: `${name} Foundation`, category: 'organization' }], orgs);
        assert.ok(!result.masked.includes('Quennell') && result.masked.endsWith(' Foundation filed the invoice.'), `${written}: ${result.masked}`);
    }
});
