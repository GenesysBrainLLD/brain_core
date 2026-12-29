import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeMasked, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { DEFAULT_PROFILE, profileOf, type Profile } from '../categories.ts';
import { NAME_TYPES, type FamilyDictionary, type NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { urlsOf, urlView, urlWords, urlWritingCanonical } from './urls.ts';
import { modelValueCanonical } from './modelValues.ts';
import { resolveSpans, type ResolveContext } from './spans.ts';
import { TAG_TYPE, type Reading } from '../categories.ts';
import { detectAll } from '../detectors/index.ts';
import { asciiLabels, MOST_LABELS_MATCHED, publicSuffix, registrableSuffix } from '../detectors/publicSuffix.ts';
import type { NerSpan } from '../ner/port.ts';

// The names inside URLs. The first way: a name a write masks elsewhere, or that the registry knows, found inside its URLs by its words --
// the URL's separators read as spaces, a step from a lower-case letter to a capital a word's edge --, read here at the resolution with the
// model's readings of the prose alone, so that no reading of the URL stands in for it. The second way, the model reading the views of a
// write's URLs gathered in one text (ner/windows.ts, THE URLS' OWN TEXT), runs through mask() beside it, its lessons below; either way, a
// name inside a URL comes back as written.

const signal = () => new AbortController().signal;
const fixed = (n: number) => new Uint8Array(n).fill(7);

function deps(names: readonly DoubleName[], profile: Profile = DEFAULT_PROFILE, knownTypes?: ReadonlyMap<string, NameType>, occurrences: 'every' | 'first' = 'every'): MaskDeps {
    return {
        keys: TEST_KEYS, ner: nerDouble({ names, occurrences }), findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s),
        windowPlan: WINDOW_PLAN, rootGeneration: 0, random: fixed, profile, ...(knownTypes === undefined ? {} : { knownTypes }),
    };
}

function decodeWith(result: MaskResult, dictionary: FamilyDictionary = result.dictionary): string {
    return decodeMasked(result.masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        if (tag.kind === 'tier3' && tag.namespace === result.namespace) return dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined;
        return undefined;
    });
}

const PERSON = { surface: 'Marlow Quennick', category: 'person' } as const;
const ORG = { surface: 'Brightvale Analytics', category: 'organization' } as const;
const TAG = String.raw`\[[A-Z]+_[0-9a-f]{16}\]`;

test('a URL is a scheme or "www." and a host; its view reads its separators as spaces, one unit for one', () => {
    const text = 'See https://www.example.org/team/jane-doe?x=1#top and www.example.co.uk/a_b, not file.txt nor ftp//x.';
    const urls = urlsOf(text);
    assert.deepEqual(urls.map((u) => text.slice(u.start, u.end)), ['https://www.example.org/team/jane-doe?x=1#top', 'www.example.co.uk/a_b,']);
    assert.deepEqual(urls.map((u) => [text.slice(u.hostStart, u.hostEnd), text.slice(u.hostStart, u.ownEnd)]),
        [['www.example.org', 'www.example'], ['www.example.co.uk', 'www.example']]);
    for (const url of ['https://example.org/a-b_c.d/e+f=g&h?i#j:k~l', 'https://example.org/files/jane%20doe.pdf', 'https://example.org/x%2Fy']) {
        const view = urlView(url);
        assert.equal(view.length, url.length, url);
        assert.ok(!/[-_./+=&?#:~]|%20/iu.test(view.replace('%2F', '')), view);
    }
    assert.equal(urlView('jane%20doe%20X'), 'jane   doe   X');
});

/**
 * What stands between a URL's scheme and its path, as written, and of it the user, the host and the host's own labels: hosts the Public Suffix
 * List ends, then hosts of a network of one's own, addresses, a port and a user with them, and none at all.
 */
const AUTHORITIES: ReadonlyArray<readonly [written: string, user: string, host: string, own: string]> = [
    ['example.org', '', 'example.org', 'example'], ['www.example.co.uk:8443', '', 'www.example.co.uk', 'www.example'], ['ada@example.org', 'ada@', 'example.org', 'example'],
    ['intranet', '', 'intranet', 'intranet'], ['wiki.internal', '', 'wiki.internal', 'wiki.internal'], ['files.local:445', '', 'files.local', 'files.local'],
    ['downloads.lumo.example', '', 'downloads.lumo.example', 'downloads.lumo.example'], ['build_1.ci', '', 'build_1.ci', 'build_1.ci'], ['köln.lan', '', 'köln.lan', 'köln.lan'],
    ['localhost:8080', '', 'localhost', 'localhost'], ['192.0.2.7', '', '192.0.2.7', '192.0.2.7'], ['192.0.2.7:9000', '', '192.0.2.7', '192.0.2.7'],
    ['[2001:db8::7]', '', '[2001:db8::7]', '[2001:db8::7]'], ['[::ffff:192.0.2.7]:8443', '', '[::ffff:192.0.2.7]', '[::ffff:192.0.2.7]'],
    ['[fe80::7%25en0]:8443', '', '[fe80::7%25en0]', '[fe80::7%25en0]'],
    ['ada@intranet', 'ada@', 'intranet', 'intranet'], ['ada:p@ss@intranet:8080', 'ada:p@ss@', 'intranet', 'intranet'], ['ada@[2001:db8::7]:22', 'ada@', '[2001:db8::7]', '[2001:db8::7]'],
    ['', '', '', ''],
];

// @lesson -- red with a run no URL where the Public Suffix List does not end its host (urls.ts, runsOf), with the user read up to its first "@" or
// left out of the URL (hostOf), or with an address in brackets no host (URL_RUN, HOST).
test('@lesson a URL is one whatever its host: a label alone, an ending no public list holds, an address, a port, a user, none at all; the user, the host and its own labels each where it stands, every label its own where no public suffix ends it', () => {
    for (const [written, user, host, own] of AUTHORITIES) {
        const url = `https://${written}/team/a-b?x=1#top`;
        const text = `See ${url} today.`;
        const urls = urlsOf(text);
        assert.deepEqual(urls.map((u) => text.slice(u.start, u.end)), [url], url);
        const [u] = urls;
        assert.deepEqual([text.slice(u!.userStart, u!.hostStart), text.slice(u!.hostStart, u!.hostEnd), text.slice(u!.hostStart, u!.ownEnd)], [user, host, own], url);
    }
    // A host that a sentence's mark follows, and an "@" past the host, which is no user's.
    for (const [written, host, own] of [['https://example.org.', 'example.org', 'example'], ['http://intranet,', 'intranet', 'intranet'], ['https://intranet/a@b/c', 'intranet', 'intranet'], ['https://example.org?to=a@b', 'example.org', 'example']] as const) {
        const [u] = urlsOf(written);
        assert.deepEqual([u!.userStart, written.slice(u!.hostStart, u!.hostEnd), written.slice(u!.hostStart, u!.ownEnd)], [u!.hostStart, host, own], written);
    }
    assert.deepEqual(urlsOf('A path alone, /team/a-b, file.txt, ftp//x, 10:30 and http:// are none.'), []);
});

/** How many labels the Public Suffix List's lookups join while a function runs: each candidate suffix is its labels joined by dots. */
function labelsJoined(run: () => void): number {
    const join = Array.prototype.join;
    let labels = 0;
    Array.prototype.join = function (this: unknown[], separator?: string): string {
        if (separator === '.') labels += this.length;
        return join.call(this, separator);
    };
    try {
        run();
    } finally {
        Array.prototype.join = join;
    }
    return labels;
}

test('@lesson a host costs the work of the labels a rule of the list matches, however many it holds: the list is asked of its last ones, once a host, and a run of any length is a URL', () => {
    // The list joins a candidate suffix for each label it is asked of: asked of every label of a run, it would join four times as many
    // labels each time the run doubles. Counted, never timed. Bounded instead by a hostname's 253 characters, as the domain rule bounds it,
    // a run of 84 labels and more would be no URL at all, and the names its path writes would stand in clear.
    const run = (labels: number) => `https://${'qx.'.repeat(labels)}org/path`;
    const sizes = [1, 2, 5, 6, 7, 64, 83, 84, 128, 256, 512, 1024, 2048, 4096];
    const work = new Map(sizes.map((n) => [n, labelsJoined(() => urlsOf(run(n)))]));
    // The positive control: the counter counts a host's one lookup.
    assert.ok(work.get(1)! > 0);
    assert.equal(work.get(1), labelsJoined(() => publicSuffix(['qx', 'org'])), 'one lookup for a host');
    // A host of more labels than a rule of the list matches costs what its last so many cost: as much at 4,096 labels as at 7.
    const last = [...Array.from({ length: MOST_LABELS_MATCHED - 1 }, () => 'qx'), 'org'];
    const bound = labelsJoined(() => publicSuffix(last));
    for (const n of sizes.filter((k) => k + 1 >= MOST_LABELS_MATCHED)) assert.equal(work.get(n), bound, `${n} labels joined ${work.get(n)}, not the ${bound} of the last ${MOST_LABELS_MATCHED}`);
    for (const n of sizes.filter((k) => k + 1 < MOST_LABELS_MATCHED)) assert.ok(work.get(n)! <= bound);
    // Every run is a URL, its host's own labels up to its public suffix.
    for (const n of sizes) {
        const text = run(n);
        const urls = urlsOf(text);
        assert.equal(urls.length, 1, `${n} labels`);
        assert.equal(text.slice(urls[0]!.hostStart, urls[0]!.ownEnd), 'qx.'.repeat(n).slice(0, -1), `${n} labels`);
    }
    // A text of many such runs costs each its bound: linear in the text.
    const many = Array.from({ length: 32 }, () => run(4096)).join(' ');
    assert.equal(labelsJoined(() => urlsOf(many)), 32 * bound);
});

test('a hostname\'s public suffix asked of its last labels is the whole hostname\'s: every wildcard and exception of the list, its deepest rules, whatever labels stand before them', () => {
    // The premise, read from the list's file apart from its module: no rule matches more labels than MOST_LABELS_MATCHED.
    let most = 0;
    const rules: string[] = [];
    const wildcards: string[] = [];
    const exceptions: string[] = [];
    for (const raw of readFileSync(new URL('../detectors/publicSuffixList.txt', import.meta.url), 'utf8').split('\n')) {
        const line = raw.trim();
        if (line === '' || line.startsWith('//')) continue;
        if (line.startsWith('!')) exceptions.push(line.slice(1));
        else if (line.startsWith('*.')) wildcards.push(line.slice(2));
        else rules.push(line);
        most = Math.max(most, line.split('.').length);
    }
    assert.equal(MOST_LABELS_MATCHED, most);
    // The whole hostname's answer: the list asked of every label.
    const whole = (labels: readonly string[]) => {
        const match = publicSuffix(labels);
        return match.explicit && labels.length > match.suffixLabels ? match : undefined;
    };
    const deepest = [...rules].sort((a, b) => b.split('.').length - a.split('.').length).slice(0, 40);
    const suffixes = [...wildcards.map((w) => `qz.${w}`), ...exceptions, ...exceptions.map((e) => `qz.${e}`), ...deepest];
    let asked = 0;
    for (const suffix of suffixes) {
        for (const before of [0, 1, 2, 5, 9, 300]) {
            const labels = asciiLabels(`${'ab.'.repeat(before)}${suffix}`);
            assert.ok(labels !== undefined, suffix);
            assert.deepEqual(registrableSuffix(labels), whole(labels), `${before} labels before ${suffix}`);
            asked++;
        }
    }
    assert.ok(asked > 2000, `${asked} hostnames`);
});

test('@lesson a name the write masks is found in the path and the query of a URL whose host passes a hostname\'s 253 characters', async () => {
    // A run whose host passes a hostname's 253 characters is a URL all the same: bounded by that length, it would be no URL at all, and the
    // name the scan finds in its path would stand in clear, and so would a name the registry knows there.
    const host = `${'ab.'.repeat(100)}org`;
    const text = `Marlow Quennick wrote to Brightvale Analytics. See https://${host}/people/marlow-quennick/?client=brightvale_analytics today.`;
    const names: DoubleName[] = [{ surface: 'Marlow Quennick', category: 'person' }, { surface: 'Brightvale Analytics', category: 'organization' }];
    const result = await mask(text, deps(names), signal());
    assert.ok(!/marlow-quennick|brightvale_analytics/u.test(result.masked), result.masked);
    assert.match(result.masked, /\/people\/\[PERSON_[0-9a-f]{16}\]\/\?client=\[ORGANIZATION_[0-9a-f]{16}\] today\.$/u, result.masked);
    assert.equal(decodeWith(result), text);
    // The registry's name, the persons switched off, in a later write.
    const later = `See https://${host}/people/marlow-quennick today.`;
    const known = await mask(later, deps([], profileOf(['person']), registryOf(result)), signal());
    assert.match(known.masked, /\/people\/\[PERSON_[0-9a-f]{16}\] today\.$/u, known.masked);
});

test('a URL\'s words: its view\'s runs, cut again where a lower-case letter meets a capital, each in its stretch -- never across a "/", "?", "&", "=" or "#"', () => {
    const text = 'https://jane-doe.example.org/photos/JaneDoe.jpg?name=jane+doe&id=7#jane_doe';
    const [url] = urlsOf(text);
    const words = urlWords(text, url!);
    assert.deepEqual(words.map((w) => w.word), ['jane', 'doe', 'example', 'photos', 'Jane', 'Doe', 'jpg', 'name', 'jane', 'doe', 'id', '7', 'jane', 'doe']);
    // Each word stands where the text writes it.
    for (const w of words) assert.equal(text.slice(w.start, w.end), w.word);
    // The host's own labels, a path's segment, the file name in camel case, a query's key and its value, the fragment: each its own stretch.
    const s = words.map((w) => w.stretch);
    assert.deepEqual([s[0] === s[1], s[1] === s[2], s[2] === s[3], s[3] === s[4], s[4] === s[5], s[5] === s[6], s[6] === s[7], s[7] === s[8],
        s[8] === s[9], s[9] === s[10], s[10] === s[11], s[11] === s[12], s[12] === s[13]],
    [true, true, false, false, true, true, false, false, true, false, false, false, true]);
    // The public suffix and the scheme are no words of a name.
    assert.ok(!words.some((w) => w.word === 'org' || w.word === 'https'));
});

/** The resolution of a text with the model's readings of its prose alone, and the names it masks inside its URLs. */
function resolveProse(text: string, prose: ReadonlyArray<readonly [string, Reading]>, ctx?: ResolveContext) {
    const spans: NerSpan[] = prose.map(([surface, category]) => {
        const start = text.indexOf(surface);
        assert.ok(start >= 0, surface);
        return { start, end: start + surface.length, type: TAG_TYPE[category], category, score: 0.9 };
    });
    const resolved = resolveSpans(text, detectAll(text), spans, ctx);
    const urls = urlsOf(text);
    return resolved.spans.filter((s) => ['PERSON', 'ORGANIZATION', 'LOCATION'].includes(s.type) && urls.some((u) => u.start <= s.start && s.end <= u.end))
        .map((s) => [text.slice(s.start, s.end), s.type]);
}

test('@lesson a name the write masks is found inside its URLs, in every layout: its stretch, its type the name\'s', () => {
    // The model reads "jane-doe", "JaneDoe.jpg" or "jane%20doe" as no name: without the scan, a person in a URL's path would stay in clear.
    const layouts = [
        'http://example.org/speakers/marlow-quennick',
        'https://www.example.org/team/marlow_quennick/',
        'https://example.org/profile?name=marlow+quennick',
        'https://example.org/page#marlow-quennick',
        'https://example.org/photos/marlow.quennick.jpg',
        'https://example.org/photos/MarlowQuennick.jpg',
        'https://example.org/MARLOW-QUENNICK/',
        'https://example.org/files/marlow%20quennick.pdf',
        'https://example.org/clients/brightvale-analytics/report',
    ];
    const text = `Our speaker is Marlow Quennick of Brightvale Analytics.\n${layouts.join('\n')}\n`;
    assert.deepEqual(resolveProse(text, [['Marlow Quennick', 'person'], ['Brightvale Analytics', 'organization']]), [
        ['marlow-quennick', 'PERSON'], ['marlow_quennick', 'PERSON'], ['marlow+quennick', 'PERSON'], ['marlow-quennick', 'PERSON'],
        ['marlow.quennick', 'PERSON'], ['MarlowQuennick', 'PERSON'], ['MARLOW-QUENNICK', 'PERSON'], ['marlow%20quennick', 'PERSON'],
        ['brightvale-analytics', 'ORGANIZATION'],
    ]);
});

test('@lesson only the name\'s stretch is taken inside a URL, never the URL whole nor its structure', () => {
    const text = 'Marlow Quennick spoke. Slides: https://example.org/talks/2024/marlow-quennick-keynote-slides.pdf?lang=en';
    assert.deepEqual(resolveProse(text, [['Marlow Quennick', 'person']]), [['marlow-quennick', 'PERSON']]);
});

test('@lesson a name of one word is never taken from a URL: a month, "news", a homograph -- in a path the case cannot tell a name from a word', () => {
    // The model reads "May", "News" and "Brightvale" alone as names in the prose; the URLs write the same words in lower case.
    const text = 'May wrote for News at Brightvale. Links: https://example.org/news/2024/may/index.html and https://example.org/may-news/brightvale';
    assert.deepEqual(resolveProse(text, [['May', 'person'], ['News', 'organization'], ['Brightvale', 'organization']]), []);
    // Its control: a name of two words in the URL, which the scan takes.
    const two = 'May Larkin wrote. https://example.org/news/may-larkin';
    assert.deepEqual(resolveProse(two, [['May Larkin', 'person']]), [['may-larkin', 'PERSON']]);
});

test('a name glued to other words in one label is no name the scan takes: the guide writes none there', () => {
    const text = 'Marlow Quennick wrote. See https://example.org/marlowquennickbooks/ and https://example.org/marlow-quennickbooks/';
    assert.deepEqual(resolveProse(text, [['Marlow Quennick', 'person']]), []);
});

test('@lesson a name the registry knows is found inside a URL, the write masking it nowhere else; a name it does not know is not', () => {
    const known = canonicalName('Marlow Quennick', 'PERSON');
    const ctx: ResolveContext = { profile: DEFAULT_PROFILE, knownName: (k) => (k === known ? 'PERSON' : undefined), knowsNames: true };
    const text = 'Profile: https://example.org/people/marlow-quennick and https://example.org/people/dorran-vexley';
    assert.deepEqual(resolveProse(text, [], ctx), [['marlow-quennick', 'PERSON']]);
});

test('@lesson a person in a host\'s own labels is found with the domains switched off, in camel case too; an organization the write masks nowhere else goes with its domain', () => {
    // Read by their letters alone, as the scan of a released host reads its words, "MarlowQuennick" is one word, no name the write masks:
    // the URL's words, cut where a lower-case letter meets a capital, find it.
    const text = 'Marlow Quennick wrote. https://MarlowQuennick.example.org/about and https://marlow-quennick.example.net/ and https://brightvale-analytics.example.org/';
    const ctx: ResolveContext = { profile: profileOf(['domain']), knownName: () => undefined };
    assert.deepEqual(resolveProse(text, [['Marlow Quennick', 'person']], ctx), [['MarlowQuennick', 'PERSON'], ['marlow-quennick', 'PERSON']]);
});

/** The registry a write leaves for the next: the type of each name's identity it minted, by id (the route saves what mask() proposes). */
const registryOf = (result: MaskResult): Map<string, NameType> => new Map(result.identities.filter((i) => i.class === 'name').map((i) => [i.id, i.type as NameType]));

test('@lesson a name masked inside URLs stays masked in every later write, whatever its writing: the registry learns the name, never its writings alone', async () => {
    // Learned by its writings alone, a name written two ways inside URLs would stand in clear in a later write that reads it under a
    // category its profile switches off: that write looks the name up by its own canonicals. Two sequences: the organizations switched off
    // in both writes, the later one reading the name as an organization; the default, then the persons switched off.
    const urls = 'https://example.org/Marlow-Quennick and https://example.net/marlow_quennick';
    const writings: DoubleName[] = [{ surface: 'Marlow-Quennick', category: 'person' }, { surface: 'marlow_quennick', category: 'person' }];
    const laters = [['https://example.org/Marlow-Quennick', 'Marlow-Quennick'], ['https://example.org/people/marlow-quennick/', 'marlow-quennick'],
        ['Marlow Quennick wrote.', 'Marlow Quennick']] as const;
    for (const [first, then, category] of [[profileOf(['organization']), profileOf(['organization']), 'organization'], [DEFAULT_PROFILE, profileOf(['person']), 'person']] as const) {
        const masked = await mask(urls, deps(writings, first), signal());
        assert.ok(!/quennick/iu.test(masked.masked), masked.masked);
        // The control: the same name learned from the prose.
        const prose = await mask('Marlow Quennick signed.', deps([PERSON], first), signal());
        for (const [later, surface] of laters) {
            for (const [registry, from] of [[registryOf(masked), 'the URLs'], [registryOf(prose), 'the prose']] as const) {
                const result = await mask(later, deps([{ surface, category }], then, registry), signal());
                assert.ok(!/quennick/iu.test(result.masked), `learned from ${from}, read as ${category}: ${result.masked}`);
                assert.equal(decodeWith(result), later);
            }
        }
    }
});

test('@lesson a surname of the prose after a full name its write writes twice inside URLs links to it, as to one written once: the coreference reads the name before any writing takes its own identity', async () => {
    const names: DoubleName[] = [{ surface: 'Marlow-Quennick', category: 'person' }, { surface: 'marlow_quennick', category: 'person' }, { surface: 'Quennick', category: 'person' }];
    const twice = 'https://example.org/Marlow-Quennick and https://example.net/marlow_quennick list her. Quennick signed.';
    const once = 'https://example.org/Marlow-Quennick lists her. Quennick signed.';
    const [a, b] = [await mask(twice, deps(names), signal()), await mask(once, deps(names), signal())];
    const surname = (masked: string) => masked.slice(masked.lastIndexOf('[', masked.indexOf(' signed')), masked.indexOf(' signed'));
    assert.equal(surname(a.masked), surname(b.masked), 'the surname\'s identity');
    for (const r of [a, b]) assert.ok(!r.identities.some((i) => i.canonical === 'quennick'), `the surname linked: ${r.masked}`);
    assert.equal(decodeWith(a), twice);
    assert.equal(decodeWith(b), once);
});

test('@lesson a URL writing\'s identity is no other value\'s: a domain the model read as "/vantrel" and the URL\'s "vantrel" keep two tags, and the URL comes back as written', async () => {
    // After a slash alone, a writing's canonical would be one no name's begins with but a domain's does where the model reads one with its
    // slash: the URL's path would take the tag of the value "/vantrel" and come back with a slash more.
    const text = '/vantrel VANTREL https://example.org/vantrel';
    const result = await mask(text, deps([{ surface: '/vantrel', category: 'domain' }, { surface: 'vantrel', category: 'domain' }]), signal());
    const tags = parseTags(result.masked).map((t) => result.masked.slice(t.start, t.end));
    assert.equal(tags.length, 4, result.masked);
    assert.notEqual(tags[3], tags[0], 'the URL\'s writing is not the value "/vantrel"');
    assert.equal(decodeWith(result), text);
});

test('@lesson no canonical of any class begins as a URL writing\'s identity does: a name\'s holds no slash, a value\'s begins with no blank, a rule\'s neither', () => {
    // The mark before a writing opens no canonical of any class: a slash, which no name's canonical holds, opens a value's -- "/vantrel"
    // read as a domain keeps its slash --, and a space alone a name's that opens with a mark, which rule 10 folds after rule 9 has trimmed.
    // Each producer of a canonical, on surfaces that open with a blank, a slash, a quote, a bracket, a combining mark, a variation selector
    // or a spacing diacritic NFKC reads as a space and a mark, glued or before a space.
    const mark = urlWritingCanonical('');
    const opens: string[] = ['', ' ', '\t', '\n', '\u00a0', '\u2003', '\u3000', '/', ' /', '//', '"', '(', '[', '<', '%20', '\u00ab'];
    const marks = ['\u0301', '\u034f', '\ufe00', '\ufe0f', '\u{e0100}', '\u180b', '\u00b4', '\u00a8', '\u00af', '\u00b8', '\u02d8', '\u02dc', '\u203e', '\uffe3', '\u309b', '\u2764\ufe0f', '\u200b\u0301'];
    opens.push(...marks, ...marks.map((m) => `${m} `));
    const bodies = ['vantrel', 'Marlow Quennick', 'marlow-quennick', 'm.quennick@example.org', '+44 20 7946 0958', 'example.org', 'evil-example[.]com',
        '10.0.0.1', '@marlow_q', 'GB82WEST12345698765432', '12345678', 'AB123456C'];
    const produced: Array<readonly [string, string]> = [];
    for (const open of opens) {
        for (const body of bodies) {
            const surface = `${open}${body}`;
            for (const type of NAME_TYPES) produced.push([`a name as ${type}`, canonicalName(surface, type)]);
            for (const [reading, type] of Object.entries(TAG_TYPE)) {
                if (type === 'EMAIL' || type === 'PHONE' || type === 'DOMAIN' || type === 'IDENTIFIER') produced.push([`a ${reading} the model read`, modelValueCanonical(reading as Reading, surface)]);
            }
            for (const span of detectAll(`see ${surface} here`)) if (span.canonical !== undefined) produced.push([`the ${span.detector} rule`, span.canonical]);
        }
    }
    assert.ok(produced.length > 12000 && produced.some(([from]) => from.endsWith('rule')));
    for (const [from, canonical] of produced) assert.ok(!canonical.startsWith(mark), `${from}: ${JSON.stringify(canonical)}`);
    // Each half of why: a name's canonical holds no slash, and a value's -- the model's or a rule's -- begins with no blank.
    for (const [from, canonical] of produced) {
        if (from.startsWith('a name')) assert.ok(!canonical.includes('/'), `${from}: ${JSON.stringify(canonical)}`);
        else assert.ok(!/^\s/u.test(canonical), `${from}: ${JSON.stringify(canonical)}`);
    }
    // Its control: a name opening with a mark before a space begins with a space, so a space alone can mark no writing.
    assert.ok(canonicalName('\u00b4 Brightvale', 'ORGANIZATION').startsWith(' '));
    // Every writing's identity begins with the mark and holds the writing whole: two writings, two identities.
    for (const writing of ['vantrel', '/vantrel', 'Marlow-Quennick']) assert.equal(urlWritingCanonical(writing), `${mark}${writing}`);
});

test('@lesson a URL writing\'s identity is no name\'s that opens with a mark: the URL comes back as written, its tag not the name\'s', async () => {
    // After a space alone, the writing would be " brightvale", the canonical of a name written with a spacing acute accent and a space
    // before "Brightvale" (rule 10 folds the mark after rule 9 has trimmed): the URL would take that name's tag and come back as the name
    // -- the window's reading inside the URL taking its writing's identity, the name written otherwise in the prose, and a reading of the
    // URLs' own text alike.
    const tagsOf = (r: MaskResult) => parseTags(r.masked).map((t) => r.masked.slice(t.start, t.end));
    for (const open of ['\u00b4 ', '\u034f ', '\u2764\ufe0f ', '\u0301 ', '\u200b\u0301 ']) {
        const lead = `${open}Brightvale`;
        const rewritten = `${lead} opened. Brightvale grew. See https://example.org/brightvale today.`;
        const a = await mask(rewritten, given([{ surface: lead, category: 'organization' }, { surface: 'Brightvale', category: 'organization', at: 1 },
            { surface: 'brightvale', category: 'organization' }]), signal());
        assert.equal(decodeWith(a), rewritten, JSON.stringify(open));
        assert.notEqual(tagsOf(a)[0], tagsOf(a).at(-1), JSON.stringify(open));
        const read = `${lead} opened. See https://example.org/brightvale_x today.`;
        const b = await mask(read, given([{ surface: lead, category: 'organization' }, { surface: 'brightvale', category: 'organization', url: true }]), signal());
        assert.equal(decodeWith(b), read, JSON.stringify(open));
        assert.notEqual(tagsOf(b)[0], tagsOf(b).at(-1), JSON.stringify(open));
    }
});

test('@lesson through mask(): every layout given back byte for byte, a name inside a URL under its own writing\'s tag where the write writes it otherwise', async () => {
    // One identity per writing inside a URL: under the prose's identity the URL would come back as "Marlow Quennick" (the codec gives an
    // identity's first form). Its decision is the name's: masked because the write masks the name.
    const layouts = ['http://example.org/speakers/marlow-quennick', 'https://example.org/photos/MarlowQuennick.jpg',
        'https://example.org/files/marlow%20quennick.pdf', 'https://example.org/v/marlow-quennick'];
    const text = `Marlow Quennick spoke. ${layouts.join(' and ')}`;
    const result = await mask(text, deps([PERSON]), signal());
    const tags = parseTags(result.masked).map((t) => result.masked.slice(t.start, t.end)).filter((t) => t.startsWith('[PERSON_'));
    assert.equal(tags.length, 5, result.masked);
    assert.ok(tags.slice(1).every((t) => t !== tags[0]), 'each URL\'s writing is its own identity');
    assert.equal(tags[4], tags[1], 'one writing, one identity, in every URL of the write');
    assert.equal(decodeWith(result), text);
});

test('@lesson a full name the registry knows, found inside a URL, links no surname of the prose after it: the coreference reads no name the scan found inside a URL', async () => {
    const known = canonicalName('Marlow Quennick', 'PERSON');
    const registry = new Map<string, NameType>([[identify(TEST_KEYS, 'PERSON', known).id, 'PERSON']]);
    const surname: DoubleName[] = [{ surface: 'Quennick', category: 'person' }];
    const found = await mask('https://example.org/people/marlow_quennick lists her. Quennick agreed.', deps(surname, DEFAULT_PROFILE, registry), signal());
    const none = await mask('https://example.org/people/notes lists her. Quennick agreed.', deps(surname, DEFAULT_PROFILE, registry), signal());
    assert.match(found.masked, /people\/\[PERSON_[^\]]+\] lists/u, 'the registry\'s name found in the URL');
    const prose = (masked: string) => masked.slice(masked.indexOf(' lists'));
    assert.equal(prose(found.masked), prose(none.masked), 'the surname\'s tag as without the URL\'s name');
    assert.ok(found.identities.some((i) => i.canonical === 'quennick'), 'the surname its own identity');
});

test('@lesson a URL comes back as written where the coreference links a surname of the prose to the name the URL writes', async () => {
    const text = 'Marlow-Quennick signed. Quennick agreed. https://example.org/people/Marlow-Quennick end.';
    const result = await mask(text, deps([{ surface: 'Marlow-Quennick', category: 'person' }, { surface: 'Quennick', category: 'person' }], DEFAULT_PROFILE, undefined, 'first'), signal());
    assert.ok(!result.identities.some((i) => i.canonical === 'quennick'), `the surname linked: ${result.masked}`);
    assert.ok(decodeWith(result).includes('https://example.org/people/Marlow-Quennick end.'), decodeWith(result));
});

test('@lesson a URL comes back as written where a value inside it is the identity of another writing: a handle written with its "@" in the prose', async () => {
    const text = 'Follow @marlow_quennick for updates: https://x.com/marlow_quennick today.';
    const result = await mask(text, deps([{ surface: '@marlow_quennick', category: 'username' }, { surface: 'marlow_quennick', category: 'username' }]), signal());
    assert.match(result.masked, /\]\/\[IDENTIFIER_[^\]]+\] today/u, result.masked);
    assert.ok(decodeWith(result).includes('https://x.com/marlow_quennick today.'), decodeWith(result));
});

test('@lesson a URL that opens with "WWW." in capitals is a URL: the name in its path found and given back as written', async () => {
    const text = 'Marlow Quennick spoke. WWW.EXAMPLE.ORG/TEAM/MARLOW-QUENNICK and more.';
    assert.deepEqual(urlsOf(text).map((u) => text.slice(u.start, u.end)), ['WWW.EXAMPLE.ORG/TEAM/MARLOW-QUENNICK']);
    const result = await mask(text, deps([PERSON]), signal());
    assert.match(result.masked, /TEAM\/\[PERSON_[^\]]+\] and/u, result.masked);
    assert.ok(decodeWith(result).includes('WWW.EXAMPLE.ORG/TEAM/MARLOW-QUENNICK and more.'), decodeWith(result));
});

test('@lesson the model\'s own reading of a full name inside a URL links a surname of the prose after it as it does outside a URL: only a name the scan found there is read by no coreference', async () => {
    const names: DoubleName[] = [{ surface: 'Marlow-Quennick', category: 'person' }, { surface: 'Quennick', category: 'person' }];
    const inUrl = await mask('See https://example.org/people/marlow-quennick for more. Quennick agreed to the terms.', deps(names), signal());
    const outside = await mask('See marlow-quennick for more. Quennick agreed to the terms.', deps(names), signal());
    const surnameTag = (masked: string) => masked.slice(masked.indexOf('more. ') + 6, masked.indexOf(' agreed'));
    assert.equal(surnameTag(inUrl.masked), surnameTag(outside.masked), 'the surname linked to the full name, as outside a URL');
    assert.ok(!inUrl.identities.some((i) => i.canonical === 'quennick'), `the surname linked: ${inUrl.masked}`);
    assert.ok(decodeWith(inUrl).includes('https://example.org/people/marlow-quennick for more.'), decodeWith(inUrl));
});

test('@lesson a name found inside a URL joins no value of the prose by its raw writing: with the handles switched off, the prose\'s handle stays in clear', async () => {
    // Were the URL's name to carry its raw writing's key, which a handle of the prose shares, the handle would be masked as the person
    // under a profile that releases handles. Here the model reads the handle in the prose alone; where it reads the URL's writing as a
    // handle too, that reading is the name the scan found there, one identity, masked while persons are, and the prose's handle with it.
    const text = 'Mr Marlow Quennick is marlow-quennick on the forum. Page: https://example.org/u/marlow-quennick/';
    const result = await mask(text, deps([PERSON, { surface: 'marlow-quennick', category: 'username' }], profileOf(['username']), undefined, 'first'), signal());
    assert.match(result.masked, / is marlow-quennick on the forum\./u, result.masked);
    assert.match(result.masked, /\/u\/\[PERSON_[^\]]+\]\/$/u, 'the URL\'s name found');
});

test('@lesson the scan of a released reading takes a name of one word the write masks elsewhere from a URL\'s path: a URL the model read whole as a domain, the domains switched off', async () => {
    // Refusing every name of one word in a released URL's path would leave in clear a surname or an organization's one-word name the write
    // masks elsewhere. The scan of a URL takes two words at least; the scan of a released reading takes a name of one word too, a common
    // word the write masks elsewhere among them, a declared limit. The URL comes back as written.
    for (const [name, category, url] of [['Quennick', 'person', 'https://example.org/people/quennick'], ['Brightvale', 'organization', 'https://example.org/clients/brightvale/report']] as const) {
        const text = `${name} signed the lease. See ${url} today.`;
        const result = await mask(text, deps([{ surface: name, category }, { surface: url, category: 'domain' }], profileOf(['domain'])), signal());
        const type = category === 'person' ? 'PERSON' : 'ORGANIZATION';
        assert.match(result.masked, new RegExp(`^\\[${type}_[0-9a-f]{16}\\] signed the lease\\. See https://example\\.org/[a-z]+/\\[${type}_[0-9a-f]{16}\\](/report)? today\\.$`, 'u'), result.masked);
        assert.equal(decodeWith(result), text, 'the URL given back as written');
    }
    // Its control: a host's own label -- an organization the write masks elsewhere stays masked there, the domains switched off.
    const host = 'Brightvale wrote. See https://brightvale.example.org/about today.';
    // The model reads the organization in the prose alone: the scan of the released host finds it there.
    const released = await mask(host, deps([{ surface: 'Brightvale', category: 'organization' }], profileOf(['domain']), undefined, 'first'), signal());
    assert.match(released.masked, /https:\/\/\[ORGANIZATION_[^\]]+\]\.example\.org\/about/u, released.masked);
});

test('@lesson with the handles switched off, a handle of the prose written as a name the registry knows is masked with the name the scan of a released URL finds in its path: the window unmoved', async () => {
    // The prose's "quennick" is masked through the name the scan of the released reading finds in the URL's path -- its raw writing's key
    // joins the handle --: taking nothing there, the scan would leave the handle, outside the URL, in clear.
    const first = await mask('Quennick signed the lease.', deps([{ surface: 'Quennick', category: 'person' }], profileOf(['username'])), signal());
    const known = new Map(first.identities.filter((i) => i.class === 'name').map((i) => [i.id, i.type as NameType]));
    const url = 'https://example.org/u/quennick';
    const text = `Follow quennick on the forum. See ${url} today.`;
    const names: DoubleName[] = [{ surface: url, category: 'username' }, { surface: 'quennick', category: 'username' }];
    const result = await mask(text, deps(names, profileOf(['username']), known, 'first'), signal());
    assert.match(result.masked, /^Follow \[PERSON_[0-9a-f]{16}\] on the forum\. See https:\/\/\[DOMAIN_[0-9a-f]{16}\]\/u\/\[PERSON_[0-9a-f]{16}\] today\.$/u, result.masked);
    assert.equal(decodeWith(result), text);
});

/** A name as a link writes it past its host: in a path, in camel case, in capitals, in a file's name, in a query and in a fragment. */
const WRITTEN_IN = ['staff/marlow-quennick', 'staff/Marlow-Quennick', 'v/MarlowQuennick.jpg', 'MARLOW_QUENNICK/', 'files/marlow%20quennick.pdf', 'find?who=marlow+quennick&n=2', 'page#marlow.quennick'];

// @lesson -- red with a link no URL where no public list ends its host (urls.ts, runsOf): the name in clear beside its tag, or taken by the
// model's own reading under the prose's identity, so that the link comes back "…/staff/Marlow-Marlow Quennick".
test('@lesson a name the write masks is masked in a link on any host, each way a link writes it, and every link comes back as written, letter by letter; a link of nobody\'s words stays', async () => {
    for (const [written] of AUTHORITIES) {
        const links = [...WRITTEN_IN, 'handbook/holiday-policy?year=2024#rules'].map((rest) => `https://${written}/${rest}`);
        const text = `Marlow Quennick wrote these: ${links.join(' , ')} .`;
        // The model reads the name of the prose, and in a link the one it writes with its capitals.
        const result = await mask(text, deps([PERSON, { surface: 'Marlow-Quennick', category: 'person' }]), signal());
        assert.ok(!/quennick/iu.test(result.masked), `${written}: ${result.masked}`);
        assert.ok(result.masked.includes('/handbook/holiday-policy?year=2024#rules .'), `${written}: ${result.masked}`);
        assert.equal(decodeWith(result), text);
    }
});

// @lesson -- red with a link's user no words of it (urls.ts, urlWords), or with a host's own labels ended as a public domain's are where no
// public list ends it (runsOf, ownEnd).
test('@lesson a name the write masks is masked in a link\'s user and in its host, whatever the host: every label of a host no public list ends is its own', async () => {
    const links = ['https://MarlowQuennick@intranet/x', 'https://marlow.quennick@intranet/x', 'ftp://marlow_quennick:secret@files.local:2121/in', 'https://marlow-quennick.internal/x', 'http://pc.marlow-quennick:8080/',
        'https://marlow.quennick/x', 'https://marlow-quennick', 'https://MarlowQuennick@example.org/x'];
    for (const link of links) {
        const text = `Marlow Quennick sent ${link} today.`;
        const result = await mask(text, deps([PERSON]), signal());
        assert.ok(!/quennick/iu.test(result.masked), `${link}: ${result.masked}`);
        assert.equal(decodeWith(result), text, link);
    }
});

// @lesson -- red with the brackets of an address the run's end in a URL that another writes (urls.ts, URL_RUN): past them the name was read as the
// prose's, and the link came back "…/staff/Marlow-Marlow Quennick".
test('@lesson a link that a link writes in its query is of it whatever its host, an address in brackets too: a name past it is masked and comes back as written; another bracket ends the link', async () => {
    for (const [written] of AUTHORITIES) {
        const url = `https://intranet/go?to=https://${written}/staff/Marlow-Quennick&or=https://${written}/a`;
        const text = `[Marlow Quennick](${url}) wrote.`;
        assert.deepEqual(urlsOf(text).map((u) => text.slice(u.start, u.end)), [url]);
        const result = await mask(text, deps([PERSON, { surface: 'Marlow-Quennick', category: 'person' }, { surface: 'Quennick', category: 'person' }]), signal());
        assert.ok(!/quennick/iu.test(result.masked), `${written}: ${result.masked}`);
        assert.equal(decodeWith(result), text);
    }
    for (const [text, url] of [['https://intranet/a[2001:db8::7]/b', 'https://intranet/a'], ['https://intranet/?a://b[7]', 'https://intranet/?a://b'], ['https://intranet/?a=://[7]/b', 'https://intranet/?a=://']] as const) {
        assert.deepEqual(urlsOf(text).map((u) => text.slice(u.start, u.end)), [url], text);
    }
    // Its cost is that of its length: each bracket looks back to the one before it alone.
    const long = `https://intranet/?${'to=https://ada@[2001:db8::7]'.repeat(20_000)}`;
    const from = performance.now();
    assert.equal(urlsOf(long)[0]!.end, long.length);
    const took = performance.now() - from;
    assert.ok(took < 2_000, `${took} ms`);
});

test('@lesson a link on any host has its words read by the model, as a public one\'s: a name no prose writes and no registry knows is masked there, and the link comes back as written', async () => {
    const names: DoubleName[] = [{ surface: 'marlow quennick', category: 'person' }];
    for (const [written] of AUTHORITIES) {
        const text = `Look at https://${written}/staff/marlow-quennick today.`;
        const result = await mask(text, deps(names), signal());
        assert.match(result.masked, /\/staff\/\[PERSON_[0-9a-f]{16}\] today\.$/u, `${written}: ${result.masked}`);
        assert.equal(decodeWith(result), text);
    }
});

test('a name split by a URL\'s marks is no name the scan takes: "/", "?", "#", "&", "=", ":", "@" part its words', () => {
    const text = 'Marlow Quennick wrote. https://example.org/marlow/quennick https://example.org/?a=marlow&b=quennick https://example.org/marlow=quennick '
        + 'https://example.org/x#marlow#quennick https://example.org/marlow:quennick https://example.org/marlow@quennick https://example.org/marlow-quennick';
    assert.deepEqual(resolveProse(text, [['Marlow Quennick', 'person']]), [['marlow-quennick', 'PERSON']]);
});


// THE URLS' OWN TEXT: the model reads the views of a write's URLs, gathered in one text. The double reads a surface written with a space in
// that text alone: the window writes it with the URL's hyphen or underscore.

/**
 * The model's readings as a suite gives them, each at an occurrence of its surface as written; `url` marks one read in the URLs' own text.
 * The containers' second reading, a detect call of its own, reads `second` as the double does.
 */
type Given = { readonly surface: string; readonly category: Reading; readonly score?: number; readonly at?: number; readonly url?: true };
function given(list: readonly Given[], profile: Profile = DEFAULT_PROFILE, knownTypes?: ReadonlyMap<string, NameType>, second: readonly DoubleName[] = []): MaskDeps {
    const findNames = async (_port: NerPort, text: string): Promise<NerSpan[]> => list.map(({ surface, category, score, at, url }) => {
        let start = -1;
        for (let k = 0; k <= (at ?? 0); k++) start = text.indexOf(surface, start + 1);
        assert.ok(start >= 0, surface);
        return { start, end: start + surface.length, type: TAG_TYPE[category], category, score: score ?? 0.9, ...(url === true ? { fromUrl: true as const } : {}) };
    });
    return { ...deps(second, profile, knownTypes), findNames };
}

test('@lesson a reading of the URLs\' own text moves nothing outside its URL: no surface carried, no vote on a type, no coreference, no key of the prose', async () => {
    // Voting for the prose, a URL's reading would type its name there, and a document's registry would keep that type. Each channel,
    // against the same write without the URL's reading; the URL's own tag the type of its name's identity, which the prose's reading
    // decides where it holds the name (the vote's case: an organization).
    const cases: ReadonlyArray<readonly [string, string, readonly Given[], Given, Profile, string]> = [
        ['the carry: the prose writes the name the model reads in the URL alone', 'Marlow-Quennick wrote. https://example.org/people/marlow-quennick',
            [], { surface: 'marlow-quennick', category: 'person', url: true }, DEFAULT_PROFILE, 'PERSON'],
        ['the vote: the URL\'s text reads as a person what the prose reads as an organization', 'Brightvale signed. https://example.org/clients/brightvale',
            [{ surface: 'Brightvale', category: 'organization', score: 0.6 }], { surface: 'brightvale', category: 'person', score: 0.99, url: true }, DEFAULT_PROFILE,
            'ORGANIZATION'],
        ['the coreference: a surname of the prose after the URL', 'https://example.org/people/marlow-quennick lists her. Quennick agreed.',
            [{ surface: 'Quennick', category: 'person' }], { surface: 'marlow-quennick', category: 'person', url: true }, DEFAULT_PROFILE, 'PERSON'],
        ['the keys: a handle of the prose, the handles switched off', 'Reach marlow-quennick on the forum. https://example.org/u/marlow-quennick',
            [{ surface: 'marlow-quennick', category: 'username' }], { surface: 'marlow-quennick', category: 'person', at: 1, url: true }, profileOf(['username']),
            'PERSON'],
    ];
    for (const [channel, text, prose, view, profile, type] of cases) {
        const without = await mask(text, given(prose, profile), signal());
        const read = await mask(text, given([...prose, view], profile), signal());
        const outside = (masked: string) => masked.replace(/https:\/\/\S+/u, '');
        assert.match(read.masked, new RegExp(`/\\[${type}_[0-9a-f]{16}\\](?:$| )`, 'u'), `${channel}: the URL's reading masked`);
        assert.equal(outside(read.masked), outside(without.masked), channel);
        assert.equal(decodeWith(read), text, channel);
    }
});

test('@lesson a reading of the URLs\' own text is taken only where no span stands: nothing the write masks without it is masked less', async () => {
    // Weighed against the window's readings, a person it reads inside a stretch the window reads whole as a handle would win the stretch,
    // and the rest of the handle would go to clear.
    const text = 'Gallery: https://example.org/u/marlow_quennick_photography_studio_ltd/home today.';
    const handle: DoubleName = { surface: 'marlow_quennick_photography_studio_ltd', category: 'username', score: 0.5 };
    const without = await mask(text, deps([handle]), signal());
    const read = await mask(text, deps([handle, { surface: 'marlow quennick', category: 'person', score: 0.99 }]), signal());
    assert.match(without.masked, /\/u\/\[IDENTIFIER_[0-9a-f]{16}\]\/home today\.$/u, without.masked);
    assert.equal(read.masked, without.masked);
    // Where nothing stands, it is taken.
    const free = 'Gallery: https://example.org/u/marlow-quennick/home today.';
    const added = await mask(free, deps([{ surface: 'marlow quennick', category: 'person' }]), signal());
    assert.match(added.masked, /\/u\/\[PERSON_[0-9a-f]{16}\]\/home today\.$/u, added.masked);
    assert.equal(decodeWith(added), free);
});

test('a writing the URLs\' text masked stays masked in a later write, and a name the registry knows is masked there, its reading switched off', async () => {
    const text = 'See https://example.org/people/marlow-quennick today.';
    const view: Given = { surface: 'marlow-quennick', category: 'person', url: true };
    const first = await mask(text, given([view]), signal());
    assert.match(first.masked, /people\/\[PERSON_[0-9a-f]{16}\] today/u, first.masked);
    const later = await mask(text, given([view], profileOf(['person']), registryOf(first)), signal());
    assert.ok(!/quennick/iu.test(later.masked), later.masked);
    // A name of one word the registry learned from the prose, read in the URL's text alone (the first way takes two words at least).
    const prose = await mask('Quennick signed.', deps([{ surface: 'Quennick', category: 'person' }]), signal());
    const one = 'See https://example.org/u/quennick today.';
    const known = await mask(one, given([{ surface: 'quennick', category: 'person', url: true }], profileOf(['person']), registryOf(prose)), signal());
    const unknown = await mask(one, given([{ surface: 'quennick', category: 'person', url: true }], profileOf(['person'])), signal());
    assert.ok(!/quennick/iu.test(known.masked), known.masked);
    assert.match(unknown.masked, /\/u\/quennick today/u, 'its control: unknown, the persons switched off, in clear');
});

test('in a switched-off host an organization the URLs\' text reads goes with its domain, and a person read there is masked', async () => {
    const text = 'See https://brightvale-analytics.example.org/about and https://marlow-quennick.example.net/ today.';
    const names: DoubleName[] = [{ surface: 'brightvale analytics', category: 'organization' }, { surface: 'marlow quennick', category: 'person' }];
    const result = await mask(text, deps(names, profileOf(['domain'])), signal());
    assert.match(result.masked, /https:\/\/brightvale-analytics\.example\.org\/about/u, result.masked);
    assert.match(result.masked, /https:\/\/\[PERSON_[0-9a-f]{16}\]\.example\.net\//u, result.masked);
    assert.equal(decodeWith(result), text);
});

test('the containers\' second reading reads a switched-off host whatever the URLs\' text reads there: a full name it reads there links a surname of the prose after it', async () => {
    // The URLs' text reads a host's labels too, and can read a name at the very place the second reading does: counted as read, the second
    // reading's own reading would go, and the URLs' text's, which joins no coreference, would leave the prose's surname its own.
    const text = 'See https://marlow-quennick.com/ today. Quennick agreed.';
    const profile = profileOf(['domain']);
    const host: DoubleName = { surface: 'marlow quennick', category: 'person' };
    const surname: Given = { surface: 'Quennick', category: 'person' };
    const alone = await mask(text, given([surname], profile, undefined, [host]), signal());
    const both = await mask(text, given([surname, { surface: 'marlow-quennick', category: 'person', url: true }], profile, undefined, [host]), signal());
    // The surname takes the full name's identity; the host, its own writing's (the write writes the name otherwise too).
    const full = alone.identities.find((i) => i.class === 'name' && i.canonical === 'marlow quennick');
    assert.ok(full !== undefined && alone.masked.endsWith(`[PERSON_${full.id}] agreed.`), alone.masked);
    assert.equal(both.masked, alone.masked);
    assert.deepEqual(both.identities, alone.identities);
    assert.equal(decodeWith(both), text);
});

test('a writing the URLs\' text reads twice, once under a category the profile masks and once under one it switches off, is one decision: masked at both places', async () => {
    const text = 'See https://example.org/a/marlow-quennick and https://example.net/b/marlow-quennick today.';
    const readings: Given[] = [{ surface: 'marlow-quennick', category: 'person', url: true }, { surface: 'marlow-quennick', category: 'organization', at: 1, url: true }];
    const result = await mask(text, given(readings, profileOf(['organization'])), signal());
    const tags = result.masked.match(/\[(?:PERSON|ORGANIZATION)_[0-9a-f]{16}\]/gu) ?? [];
    assert.equal(tags.length, 2, result.masked);
    assert.equal(tags[0], tags[1], 'one writing, one identity');
    assert.equal(decodeWith(result), text);
});

test('@lesson a reading of the URLs\' text never starts or ends between the halves of a doubled escape: snapped off it, as every reading is', async () => {
    // A user's U+27E6 is written doubled in the text the masker reads; a reading that started between the two halves would leave
    // one half before its tag, and the URL would come back otherwise (spans.ts, snapToEscapes, as for the window's readings).
    const bracket = String.fromCodePoint(0x27e6);
    const text = `See https://example.org/u/${bracket}marlow-quennick today.`;
    const result = await mask(text, given([{ surface: `${bracket}marlow-quennick`, category: 'person', url: true }]), signal());
    assert.equal(decodeWith(result), text);
    assert.ok(!result.masked.includes(`${bracket}[PERSON_`), result.masked);
});

test('@lesson a name only the URLs\' own text reads is learned by the registry as the name: a later write masks it in the prose, in another writing, as a handle, its reading switched off', async () => {
    // Were each reading of that text its writing's identity alone, the registry would learn the writing alone, and a later write would
    // release the name everywhere else: the registry learns the name, never its writings alone, by the second way as by the first.
    const first = await mask('Profile page: https://example.org/people/velora-quist for the record.', given([{ surface: 'velora-quist', category: 'person', url: true }]), signal());
    assert.match(first.masked, /people\/\[PERSON_[0-9a-f]{16}\] for/u, first.masked);
    const name = first.identities.find((i) => i.class === 'name' && i.canonical === 'velora quist');
    assert.ok(name !== undefined && first.masked.includes(`[PERSON_${name.id}]`), JSON.stringify(first.identities));
    const registry = registryOf(first);
    const persons = profileOf(['person']);
    const prose = await mask('Velora Quist signed the lease.', given([{ surface: 'Velora Quist', category: 'person' }], persons, registry), signal());
    assert.equal(prose.masked, `[PERSON_${name.id}] signed the lease.`);
    const other = 'See https://example.org/people/velora_quist now.';
    const written = await mask(other, given([{ surface: 'velora_quist', category: 'person', url: true }], persons, registry), signal());
    assert.ok(!/quist/iu.test(written.masked), written.masked);
    assert.equal(decodeWith(written), other);
    const handle = await mask('Ask @velora_quist now.', given([{ surface: '@velora_quist', category: 'username' }], profileOf(['username']), registry), signal());
    assert.ok(!/quist/iu.test(handle.masked), handle.masked);
    // Its control: a registry that never learned it leaves the prose in clear, the persons switched off.
    const unknown = await mask('Velora Quist signed the lease.', given([{ surface: 'Velora Quist', category: 'person' }], persons), signal());
    assert.equal(unknown.masked, 'Velora Quist signed the lease.');
});

test('@lesson a reading of the URLs\' own text types no identity a window\'s reading holds: the window\'s reading in another URL keeps its tag, and the URL\'s text\'s reading takes its type', async () => {
    // The URLs' text reads the second URL's "quennick" as an organization where a window reads the first URL's as a person, in either
    // order: typed by it, the writing's identity would take the organization's type, the window's span would change its tag and the
    // registry learn that type; the URLs' text's reading standing first would type the name's identity itself, the prose's tag with it.
    for (const text of ['Quennick signed. See https://example.org/people/quennick and https://example.net/team/quennick today.',
        'See https://example.net/team/quennick and https://example.org/people/quennick today. Quennick signed.']) {
        const team = text.indexOf('team/') < text.indexOf('people/') ? 0 : 1;
        const windows: Given[] = [{ surface: 'Quennick', category: 'person' }, { surface: 'quennick', category: 'person', at: 1 - team }];
        const without = await mask(text, given(windows), signal());
        const read = await mask(text, given([...windows, { surface: 'quennick', category: 'organization', at: team, url: true }]), signal());
        const tag = (r: MaskResult, before: RegExp) => before.exec(r.masked)?.[1];
        const people = /people\/(\[[A-Z]+_[0-9a-f]{16}\])/u;
        const prose = /(\[[A-Z]+_[0-9a-f]{16}\]) signed/u;
        assert.ok(tag(without, people)?.startsWith('[PERSON_') && tag(without, prose)?.startsWith('[PERSON_'), without.masked);
        assert.equal(tag(read, people), tag(without, people), text);
        assert.equal(tag(read, prose), tag(without, prose), text);
        assert.ok(tag(read, /team\/(\[[A-Z]+_[0-9a-f]{16}\])/u)?.startsWith('[PERSON_'), read.masked);
        for (const identity of without.identities) assert.ok(read.identities.some((i) => i.id === identity.id && i.type === identity.type), identity.canonical);
        assert.equal(decodeWith(read), text);
    }
});

test('a reading of the URLs\' own text moves no identity of a window\'s reading in another URL: the window\'s writing keeps the name\'s identity, the URL\'s text\'s first though it stands', async () => {
    // Weighed as one, the name's first writing would be the URLs' text's, the window's reading after it taking its writing's identity.
    const text = 'See https://example.org/a/velora_quist and https://example.net/b/velora-quist today.';
    const window: Given = { surface: 'velora-quist', category: 'person' };
    const without = await mask(text, given([window]), signal());
    const read = await mask(text, given([window, { surface: 'velora_quist', category: 'person', url: true }]), signal());
    const inB = (r: MaskResult) => /\/b\/(\[[A-Z]+_[0-9a-f]{16}\])/u.exec(r.masked)?.[1];
    const name = read.identities.find((i) => i.class === 'name' && i.canonical === 'velora quist');
    assert.ok(name !== undefined && inB(read) === `[PERSON_${name.id}]`, read.masked);
    assert.equal(inB(read), inB(without));
    assert.match(read.masked, /\/a\/\[PERSON_[0-9a-f]{16}\] and/u, read.masked);
    assert.equal(decodeWith(read), text);
});

test('@lesson a writing a window\'s reading in a URL takes keeps that reading\'s type, whatever a reading of the URLs\' own text of another name in that writing gives it', async () => {
    // "quist,velora" is the person "velora quist" and the organization "quist velora" (tags/normalize.ts, rule 3): a window's reading as the
    // person and a reading of the URLs' text as the organization, each taking the writing's identity; the window's decides its type,
    // though the URLs' text's reading stands first (a word in lower case is never carried, so it stands).
    const text = 'Velora Quist signed. See https://example.org/a/quist_velora and https://example.org/b/quist,velora and https://example.net/c/quist,velora today.';
    const readings: Given[] = [{ surface: 'Velora Quist', category: 'person' }, { surface: 'quist,velora', category: 'person', at: 1 },
        { surface: 'quist_velora', category: 'organization', url: true }, { surface: 'quist,velora', category: 'organization', url: true }];
    const result = await mask(text, given(readings), signal());
    assert.match(result.masked, /\/c\/\[PERSON_[0-9a-f]{16}\] today\.$/u, result.masked);
    assert.match(result.masked, /\/b\/\[PERSON_[0-9a-f]{16}\] and/u, result.masked);
    assert.equal(decodeWith(result), text);
});

test('a writing of 1,024 bytes the URLs\' own text alone reads comes back as written: its identity the name\'s; a value over the bound is redacted', async () => {
    // Under its writing's identity, two bytes more than the writing, a writing of 1,024 bytes would pass the bound and be redacted.
    for (const [bytes, back] of [[1023, true], [1024, true], [1025, false]] as const) {
        const writing = 'q'.repeat(bytes);
        const text = `Link: https://example.org/${writing} end.`;
        const result = await mask(text, given([{ surface: writing, category: 'person', url: true }]), signal());
        assert.equal(result.counts.redactedLarge, back ? 0 : 1, `${bytes} bytes`);
        if (back) assert.equal(decodeWith(result), text, `${bytes} bytes`);
        assert.ok(!result.masked.includes(writing), `${bytes} bytes`);
    }
});

test('@lesson a reading of the URLs\' own text a span holds in part keeps its pieces where none stands: the rest of a longer name it read is masked, never in clear', async () => {
    // A name the registry learned -- "quist", from a reading of the URLs' own text in an earlier write, or from the prose -- is masked in a
    // later write's URL, the persons switched off: were the URLs' text's reading of the whole stretch as an organization to go, "velora"
    // would stand in clear.
    const later = 'See https://example.org/people/velora-quist today.';
    const readings: Given[] = [{ surface: 'quist', category: 'person' }, { surface: 'velora-quist', category: 'organization', url: true }];
    const learned: ReadonlyArray<readonly [string, MaskResult]> = [
        ['the URLs\' own text', await mask('Archive: https://example.org/staff/quist today.', given([{ surface: 'quist', category: 'person', url: true }]), signal())],
        ['the prose', await mask('Quist signed the lease.', given([{ surface: 'Quist', category: 'person' }]), signal())],
    ];
    for (const [from, first] of learned) {
        const result = await mask(later, given(readings, profileOf(['person']), registryOf(first)), signal());
        assert.ok(!/velora|quist/iu.test(result.masked), `${from}: ${result.masked}`);
        assert.match(result.masked, /people\/\[ORGANIZATION_[0-9a-f]{16}\]-\[PERSON_[0-9a-f]{16}\] today/u, from);
        assert.equal(decodeWith(result), later, from);
    }
    // Its control: a reading no span holds is taken whole.
    const whole = await mask(later, given(readings.slice(1), profileOf(['person'])), signal());
    assert.match(whole.masked, /people\/\[ORGANIZATION_[0-9a-f]{16}\] today/u, whole.masked);
});

test('@lesson a reading of the URLs\' own text of a name a window\'s reading leaves in clear in the write takes its writing\'s identity: one identity, one decision', async () => {
    // The organizations switched off, the prose's "Velora Quist" read as an organization stands in clear: taking the name's identity, the
    // URLs' text's reading of "velora-quist" as a person would make one identity masked in the URL and in clear in the prose, its tag the
    // one a later write would give the clear name.
    const text = 'Velora Quist chairs the board. See https://example.org/people/velora-quist today.';
    const readings: Given[] = [{ surface: 'Velora Quist', category: 'organization' }, { surface: 'velora-quist', category: 'person', url: true }];
    const name = identify(TEST_KEYS, 'PERSON', canonicalName('Velora Quist', 'PERSON')).id;
    const result = await mask(text, given(readings, profileOf(['organization'])), signal());
    assert.match(result.masked, /^Velora Quist chairs the board\. See https:\/\/\[DOMAIN_[0-9a-f]{16}\]\/people\/\[PERSON_[0-9a-f]{16}\] today\.$/u, result.masked);
    assert.ok(!result.masked.includes(name) && !result.identities.some((i) => i.id === name), 'the URL\'s tag is not the clear name\'s identity');
    assert.equal(decodeWith(result), text);
    // Its control: no window's reading of the name in clear, the name's identity, so that the registry learns the name.
    const alone = await mask('See https://example.org/people/velora-quist today.', given(readings.slice(1), profileOf(['organization'])), signal());
    assert.ok(alone.identities.some((i) => i.id === name), JSON.stringify(alone.identities));
});

test('@lesson every URL whose own text the model reads comes back as written, each writing its own identity -- the first the name\'s --, in one detect call', async () => {
    const layouts = ['http://example.org/speakers/marlow-quennick', 'https://www.example.org/team/marlow_quennick/', 'https://example.org/profile?name=marlow+quennick',
        'https://example.org/page#marlow-quennick', 'https://example.org/photos/marlow.quennick.jpg', 'https://example.org/MARLOW-QUENNICK/'];
    const text = `Links: ${layouts.join(' and ')} today.`;
    const port = nerDouble({ names: [{ surface: 'marlow quennick', category: 'person' }] });
    const result = await mask(text, { ...deps([]), ner: port }, signal());
    assert.equal((result.masked.match(/\[PERSON_[0-9a-f]{16}\]/gu) ?? []).length, layouts.length, result.masked);
    assert.equal(decodeWith(result), text);
    assert.equal(port.calls.length, 1);
});

test('@lesson a URL is read on its code points as the fold reads them: a URL in full-width or circled letters is a URL, its host, words and stretches its NFKC spelling\'s, and a name in its path is masked as there', async () => {
    // Read as written, a URL in full-width letters is no URL, its path never scanned, and the name in it would stand in clear beside the same
    // name masked in the prose; the digits' view would also write another script's digits and the Arabic separators, which NFKC keeps, as
    // ASCII, and leave a circled letter as written, no letter of a word.
    const wide = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? String.fromCodePoint(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
    const circled = (s: string) => [...s].map((ch) => (/[a-z]/.test(ch) ? String.fromCodePoint(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');
    const ascii = 'https://example.org/staff/quenfeld-veltra';
    const read = (url: string) => {
        const text = `Profile: ${url} (public).`;
        const urls = urlsOf(text);
        return { urls: urls.map((u) => [u.start, u.end, u.hostStart, u.hostEnd, u.ownEnd]), words: urls.length === 1 ? urlWords(text, urls[0]!) : [] };
    };
    assert.deepEqual(read(wide(ascii)), read(ascii));
    assert.deepEqual(read(circled(ascii)), read(ascii));
    assert.deepEqual(read(ascii).words.map((w) => w.word), ['example', 'staff', 'quenfeld', 'veltra']);
    // A URL whose path alone is written in circled letters: its words are its NFKC spelling's.
    const path = `https://example.org/${circled('staff/quenfeld-veltra')}`;
    assert.deepEqual(read(path), read(ascii));
    for (const url of [wide(ascii), circled(ascii), path, ascii]) {
        const text = `Quenfeld Veltra signed the lease. Profile: ${url} (public).`;
        const result = await mask(text, deps([{ surface: 'Quenfeld Veltra', category: 'person' }]), signal());
        assert.ok(!/quenfeld|veltra/iu.test(result.masked.normalize('NFKC')), result.masked);
        assert.equal(decodeWith(result), text);
    }
});

// A URL and its words read by code points, each as the fold reads it (pipeline/urls.ts, urlsOf and urlWords on pointView); the spans of the
// resolution shown as [MASK:type], a schematic of where the tags stand.

const point = (code: number) => String.fromCodePoint(code);
/** A text's ASCII letters in mathematical bold: two UTF-16 units each, a letter to Unicode, its ASCII letter to NFKC. */
const bold = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? point(0x1d400 + ch.charCodeAt(0) - 65) : /[a-z]/.test(ch) ? point(0x1d41a + ch.charCodeAt(0) - 97) : ch)).join('');
/** In squared capitals: two units each, a symbol to Unicode, its ASCII capital to NFKC. */
const squared = (s: string) => [...s].map((ch) => (/[A-Za-z]/.test(ch) ? point(0x1f130 + ch.toUpperCase().charCodeAt(0) - 65) : ch)).join('');
const fullWidth = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? point(ch.charCodeAt(0) + 0xfee0) : ch)).join('');

/** The text with each final span written as [MASK:type], the model reading `prose` where it first stands. */
function maskedWith(text: string, prose: ReadonlyArray<readonly [string, Reading]>): string {
    const spans = prose.map(([surface, category]): NerSpan => {
        const start = text.indexOf(surface);
        assert.ok(start >= 0, surface);
        return { start, end: start + surface.length, type: TAG_TYPE[category], category, score: 0.99 };
    });
    let at = 0;
    let out = '';
    for (const s of resolveSpans(text, detectAll(text), spans).spans) {
        out += `${text.slice(at, s.start)}[MASK:${s.type}]`;
        at = s.end;
    }
    return out + text.slice(at);
}

const RIVEN: ReadonlyArray<readonly [string, Reading]> = [['Riven Quenfeld', 'person']];

test('a name the write masks is found in a URL\'s path written in camel case in ASCII letters', () => {
    assert.equal(maskedWith('Riven Quenfeld filed. https://example.org/RivenQuenfeld', RIVEN), '[MASK:PERSON] filed. https://[MASK:DOMAIN]/[MASK:PERSON]');
});

test('a name the write masks is found in a URL\'s path written in camel case in full-width letters', () => {
    assert.equal(maskedWith(`Riven Quenfeld filed. https://example.org/${fullWidth('RivenQuenfeld')}`, RIVEN), '[MASK:PERSON] filed. https://[MASK:DOMAIN]/[MASK:PERSON]');
});

test('@lesson a URL\'s path in mathematical bold letters is read as its ASCII spelling: cut where a lower-case letter meets a capital, the name the write masks is found there', () => {
    const text = `Riven Quenfeld filed. https://example.org/${bold('RivenQuenfeld')}`;
    assert.equal(maskedWith(text, RIVEN), '[MASK:PERSON] filed. https://[MASK:DOMAIN]/[MASK:PERSON]',
        'read one UTF-16 unit at a time, a capital outside the BMP is half a pair and no capital: the path is one word, and the name in it stays in clear');
    const [url] = urlsOf(text);
    assert.deepEqual(urlWords(text, url!).map((w) => text.slice(w.start, w.end)), ['example', bold('Riven'), bold('Quenfeld')]);
});

test('@lesson a URL\'s words are cut by code points: in a path written in letters NFKC keeps outside the BMP, a lower-case letter before a capital ends a word, and the name the write masks is found there', () => {
    // Two words in Deseret letters, a capital and three or two small letters each, written apart in the prose and in camel case in the path.
    const first = point(0x10410) + point(0x10438) + point(0x10441) + point(0x1043b);
    const last = point(0x10417) + point(0x1043e) + point(0x10437);
    const text = `${first} ${last} filed. https://example.org/${first}${last}`;
    assert.equal(maskedWith(text, [[`${first} ${last}`, 'person']]), '[MASK:PERSON] filed. https://[MASK:DOMAIN]/[MASK:PERSON]',
        'cut one UTF-16 unit at a time, no unit of a pair is a capital, and the two words stay one, which no name of two words is');
});

test('@lesson a URL\'s words are read on the fold of its code points: a path in squared capitals outside the BMP holds the words its NFKC spelling holds, and the name the write masks is found there', () => {
    const path = squared('quenfeld-veltra');
    const text = `Quenfeld Veltra signed. Profile: https://example.org/${path} (public).`;
    assert.equal(maskedWith(text, [['Quenfeld Veltra', 'person']]), '[MASK:PERSON] signed. Profile: https://[MASK:DOMAIN]/[MASK:PERSON] (public).',
        'read one unit for one, a squared capital outside the BMP is no letter: the path holds no word, and the name stays in clear');
    const [url] = urlsOf(text);
    assert.deepEqual(urlWords(text, url!).map((w) => [text.slice(w.start, w.end), w.word]), [['example', 'example'], [squared('quenfeld'), 'QUENFELD'], [squared('veltra'), 'VELTRA']]);
});

test('@lesson a URL is found on the fold of its code points: a scheme and a host in mathematical bold letters are a URL, on the text\'s offsets, and the name the write masks in its path is found there', () => {
    const url = `${bold('https')}://${bold('example.org')}/quenfeld-veltra`;
    const text = `Quenfeld Veltra signed. Profile: ${url} (public).`;
    assert.deepEqual(urlsOf(text).map((u) => [text.slice(u.start, u.end), text.slice(u.hostStart, u.hostEnd), text.slice(u.hostStart, u.ownEnd)]),
        [[url, bold('example.org'), bold('example')]], 'read one unit for one, a scheme outside the BMP opens no URL');
    // The domain rule reads the host as its IDNA mapping writes it, NFKC's letters among them: masked as the ASCII host is.
    assert.equal(maskedWith(text, [['Quenfeld Veltra', 'person']]), `[MASK:PERSON] signed. Profile: ${bold('https')}://[MASK:DOMAIN]/[MASK:PERSON] (public).`,
        'a scheme outside the BMP read as written opens no URL, and the name in its path stays in clear');
    // The control: the same URL in ASCII letters.
    const ascii = 'Quenfeld Veltra signed. Profile: https://example.org/quenfeld-veltra (public).';
    assert.equal(maskedWith(ascii, [['Quenfeld Veltra', 'person']]), '[MASK:PERSON] signed. Profile: https://[MASK:DOMAIN]/[MASK:PERSON] (public).');
});

test('@lesson a code point the fold writes with a stop, a part or a space keeps its place in a URL: the URL runs past it, its stretch is not cut there, a scheme after it is found, and the name in its path is masked as with no such code point', () => {
    const c = (point: number) => String.fromCodePoint(point);
    // In a path's segment: a parenthesized letter and digit, the ypogegrammeni, the fathatan's isolated form, a parenthesized capital past the BMP.
    for (const point of [0x249c, 0x2474, 0x37a, 0xfe70, 0x1f110]) {
        const url = `https://quenport.example.org/staff${c(point)}/quenfeld-veltra`;
        const text = `Quenfeld Veltra posted at ${url} yesterday.`;
        assert.deepEqual(urlsOf(text).map((u) => text.slice(u.start, u.end)), [url], url);
        assert.equal(maskedWith(text, [['Quenfeld Veltra', 'person']]), `[MASK:PERSON] posted at https://[MASK:DOMAIN]/staff${c(point)}/[MASK:PERSON] yesterday.`, url);
    }
    // Inside a name's segment: a double question mark, a question and an exclamation mark, a double colon and equals, two equals signs.
    for (const point of [0x2047, 0x2048, 0x2a74, 0x2a75]) {
        const text = `Quenfeld Veltra posted https://quenport.example.org/quenfeld${c(point)}veltra yesterday.`;
        assert.equal(maskedWith(text, [['Quenfeld Veltra', 'person']]), '[MASK:PERSON] posted https://[MASK:DOMAIN]/[MASK:PERSON] yesterday.', text);
    }
    // Right before a scheme: a two-dot leader.
    const before = `Quenfeld Veltra: ${c(0x2025)}https://quenport.example.org/QuenfeldVeltra now.`;
    assert.deepEqual(urlsOf(before).map((u) => before.slice(u.start, u.end)), ['https://quenport.example.org/QuenfeldVeltra']);
});

test('@lesson a code point the fold writes with a stop inside a URL\'s host hides no URL: found on the fold of every code point, and the name in its path masked as with no such code point', () => {
    const c = (point: number) => String.fromCodePoint(point);
    // A digit with a full stop (one, two, twenty), in a host's label, between two, and as the dot before the public suffix.
    for (const point of [0x2488, 0x2489, 0x249b]) {
        for (const host of [`quenpor${c(point)}t.example.com`, `quenport.ex${c(point)}ample.com`, `quenport.example${c(point)}com`]) {
            const url = `https://${host}/staff/quenfeld-veltra`;
            const text = `Quenfeld Veltra posted ${url} yesterday.`;
            assert.deepEqual(urlsOf(text).map((u) => text.slice(u.start, u.end)), [url], url);
            const masked = maskedWith(text, [['Quenfeld Veltra', 'person']]);
            assert.ok(masked.endsWith('/staff/[MASK:PERSON] yesterday.') && !/quenfeld|veltra/iu.test(masked), masked);
        }
    }
    // The URL behind a sign the fold writes as a letter, glued before "www." or a scheme, is found as the two views find it, the sign outside
    // it: the third moves no URL they find (one it alone finds may begin at such a sign, which its scheme alone then holds).
    for (const point of [0x24d7, 0x1f130]) {
        for (const form of ['www.quenport.example.org/quenfeld-veltra', 'https://quenport.example.org/quenfeld-veltra']) {
            const behind = `Quenfeld Veltra posted ${c(point)}${form} yesterday.`;
            assert.deepEqual(urlsOf(behind).map((u) => behind.slice(u.start, u.end)), [form], behind);
        }
    }
});

test('@lesson a sign the fold writes as a digit or a letter, glued before a scheme or "www.", hides no URL: the URL behind it is found as written, and the name in its path is masked; inside a name\'s segment it parts the words as written', () => {
    const c = (point: number) => String.fromCodePoint(point);
    // Circled ten and twenty-one, a mathematical bold one and capital A, a segmented one, Roman twelve, the "fi" ligature, a squared capital A,
    // a circled small h (which the text one unit for one reads as "h" too).
    for (const form of ['https://quenport.example.org/quenfeld-veltra', 'www.quenport.example.org/quenfeld-veltra']) {
        for (const point of [0x2469, 0x3251, 0x1d7cf, 0x1d400, 0x1fbf1, 0x216b, 0xfb01, 0x1f130, 0x24d7]) {
            for (const before of ['', 'Quenportnotes']) {
                const text = `Quenfeld Veltra posted ${before}${c(point)}${form} yesterday.`;
                // A sign the fold writes as a letter is the scheme's, as an ASCII letter there is: the URL holds the form whole.
                const urls = urlsOf(text).map((u) => text.slice(u.start, u.end));
                assert.ok(urls.length === 1 && urls[0]!.endsWith(form), `${text}: ${urls.join(' | ')}`);
                const masked = maskedWith(text, [['Quenfeld Veltra', 'person']]);
                assert.ok(masked.endsWith('/[MASK:PERSON] yesterday.') && !/quenfeld|veltra/iu.test(masked), masked);
            }
        }
    }
    const inside = `Quenfeld Veltra posted https://quenport.example.org/quenfeld${c(0x1f130)}veltra yesterday.`;
    assert.equal(maskedWith(inside, [['Quenfeld Veltra', 'person']]), '[MASK:PERSON] posted https://[MASK:DOMAIN]/[MASK:PERSON] yesterday.');
});
