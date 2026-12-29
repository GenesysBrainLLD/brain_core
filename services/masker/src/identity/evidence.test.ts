// What the judge reads, rebuilt inside the masker (identity/pages.ts, nodes.ts, proposals.ts), on invented pages: a page of its passages
// and its write's registry, each Tier 1 and 2 tag its form to show and a Tier 3 value its type, a name's marks kept; a node's type the
// majority of its detected types, at a tie the type's name; its shown name by the pages that give it; a window of each mention, 160 code
// points each side; a pair's passages chosen by the other name's words, and what its judgment stands on; the judge's two readings; and the
// proposer's question of a page, its window and each value's room read on the masked text, and its reply read into pairs. The rebuild
// paces itself and a pair's passages are chosen in one pass, each giving what it gives at once, so that neither holds the masker's event
// loop for a project's mentions.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ESCAPE } from '../../../../packages/gbtag/src/index.ts';
import { rebuiltPages, type StepPassage, type WriteRegistry } from './pages.ts';
import { PACE_UNITS } from '../../../../packages/identity-classes/src/paced.ts';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import { WINDOW_CODE_POINTS, nodeViews, pairSources, passagesFor, readings, toldOf, type Evidence, type NodeView } from './nodes.ts';
import { PACE_MENTIONS, PACE_PLACED, pacedSort } from './pace.ts';
import { LEAST_ROOM, PROPOSAL_CODE_POINTS, PROPOSAL_QUESTION_UNITS, WINDOW_QUESTION_CODE_POINTS, longQuestion, pageQuestion, proposedPairs, type PageQuestion } from './proposals.ts';
import { canonicalName } from '../tags/normalize.ts';
import { assertLinear, assertLinearAwaited } from '../testing/cost.ts';

const A = 'a1'.repeat(8);
const B = 'b2'.repeat(8);
const NS = 'c3'.repeat(8);
const doc = (n: number) => `doc_${String(n).repeat(32).slice(0, 32)}`;
const passage = (document: string, ordinal: number, text: string, page = 1, write = NS): StepPassage => ({ document, version: 1, page, ordinal, write, text });
const tag = (id: string, type = 'PERSON') => `[${type}_${id}]`;

test('a page is its passages in their order, each tag its form to show in its write, the k-th tag its k-th occurrence, a Tier 3 value and a tag of no form their types', async () => {
    const registry: WriteRegistry = {
        forms: [{ id: A, form: 'Alice Walker' }, { id: A, form: 'Alice' }],
        occurrences: [{ id: A, place: 0, linked: false, detected: 'PERSON' }, { id: A, place: 1, linked: true, detected: 'ORGANIZATION' }],
    };
    const amount = `[AMOUNT_${NS}_1]`;
    const { pages, unread } = await rebuiltPages([passage(doc(1), 2, `paid ${amount} to ${tag(A)}.`), passage(doc(1), 1, `${tag(A)} wrote to ${tag(B)}`)], new Map([[NS, registry]]));
    assert.equal(unread, 0);
    const [p] = pages;
    assert.equal(p!.text, 'Alice Walker wrote to [PERSON]\npaid [AMOUNT] to Alice Walker.');
    assert.deepEqual(p!.mentions.map((m) => [m.surface, m.detected, p!.text.slice(m.start, m.end)]), [['Alice Walker', 'PERSON', 'Alice Walker'], ['Alice', 'ORGANIZATION', 'Alice Walker']]);
    assert.deepEqual(p!.passages, [{ ordinal: 1, start: 0, end: 30 }, { ordinal: 2, start: 31, end: p!.text.length }]);
    assert.deepEqual([...p!.surfaces.get(A)!], ['Alice Walker', 'Alice']);
});

// @lesson -- red with a form held too_long written as its type alone, no mention made (identity/pages.ts, rebuilt): a name past its cap no
// node of the step, which the core counts in its rows; or with the slot's null written into the page and its mention.
test('@lesson a tag whose form to show is held too_long, past its family\'s cap, is written as its identity\'s canonical: a mention as any name\'s, its surface the one held there, else the canonical', async () => {
    const canonical = 'mara philippa constance evangeline alexandrina whitcombe-ostrowska quill';
    const registry: WriteRegistry = {
        forms: [{ id: A, form: null }, { id: B, form: 'Bo Quill' }],
        occurrences: [{ id: A, place: 0, linked: false, detected: 'PERSON' }, { id: B, place: 0, linked: false, detected: 'PERSON' }],
    };
    const passages = [passage(doc(1), 1, `${tag(A)} wrote to ${tag(B)}.`)];
    const { pages } = await rebuiltPages(passages, new Map([[NS, registry]]), undefined, new Map([[A, canonical]]));
    assert.equal(pages[0]!.text, `${canonical} wrote to Bo Quill.`);
    assert.deepEqual(pages[0]!.mentions.map((m) => [m.id, m.surface, pages[0]!.text.slice(m.start, m.end)]), [[A, canonical, canonical], [B, 'Bo Quill', 'Bo Quill']]);
    assert.deepEqual([...pages[0]!.surfaces], [[A, [canonical]], [B, ['Bo Quill']]]);
    // A surface within its cap where the name stands: the mention's; the page still shows the canonical.
    const short: WriteRegistry = { forms: [{ id: A, form: null }, { id: A, form: 'M. Quill' }], occurrences: [{ id: A, place: 1, linked: true, detected: 'PERSON' }] };
    const [withShort] = (await rebuiltPages([passage(doc(1), 1, `${tag(A)} paid.`)], new Map([[NS, short]]), undefined, new Map([[A, canonical]]))).pages;
    assert.deepEqual([withShort!.text, withShort!.mentions.map((m) => m.surface), [...withShort!.surfaces.get(A)!]], [`${canonical} paid.`, ['M. Quill'], ['M. Quill']]);
    // The control: with no canonical of it, the tag is written as its type alone, no mention of it.
    const { pages: none } = await rebuiltPages(passages, new Map([[NS, registry]]));
    assert.equal(none[0]!.text, '[PERSON] wrote to Bo Quill.');
    assert.deepEqual(none[0]!.mentions.map((m) => m.id), [B]);
});

// @lesson -- red with a page or a node rebuilt without the places of a name's marks (identity/pages.ts, nodes.ts): the words a name past its
// cap writes short lost to the persons' veto, which reads its canonical alone.
test('@lesson a name past its cap keeps on its rebuilt page the places its forms\' marks hold, every form\'s, and on its node every page\'s; a name of no marks none', async () => {
    const canonical = 'geo marguerite alexandrina philippa constantina leopoldina rosalind varc';
    const other = 'd4'.repeat(8);
    const first: WriteRegistry = {
        forms: [{ id: A, form: null, short: [0] }, { id: A, form: null, short: [0, 2] }, { id: A, form: 'G. Varc' }, { id: B, form: 'Bo Quill' }],
        occurrences: [0, 1, 2].map((place) => ({ id: A, place, linked: place > 0, detected: 'PERSON' as const })).concat([{ id: B, place: 0, linked: false, detected: 'PERSON' }]),
    };
    const second: WriteRegistry = { forms: [{ id: A, form: null, short: [7] }], occurrences: [{ id: A, place: 0, linked: false, detected: 'PERSON' }] };
    const text = `${tag(A)} met ${tag(B)}, ${tag(A)} and ${tag(A)}.`;
    const { pages } = await rebuiltPages([passage(doc(1), 1, text), passage(doc(2), 1, `${tag(A)} signed.`, 1, other)], new Map([[NS, first], [other, second]]), undefined,
        new Map([[A, canonical]]));
    assert.deepEqual(pages.map((p) => [...p.short].map(([id, places]) => [id, [...places].sort((x, y) => x - y)])), [[[A, [0, 2]]], [[A, [7]]]]);
    const views = await nodeViews(pages);
    assert.deepEqual([[...views.get(A)!.short].sort((x, y) => x - y), [...views.get(B)!.short]], [[0, 2, 7], []]);
    // The control: the same page, its forms holding no marks.
    const plain: WriteRegistry = { ...first, forms: first.forms.map(({ id, form }) => ({ id, form })) };
    const none = await rebuiltPages([passage(doc(1), 1, text)], new Map([[NS, plain]]), undefined, new Map([[A, canonical]]));
    assert.deepEqual([none.pages[0]!.short.size, (await nodeViews(none.pages)).get(A)!.short.size], [0, 0]);
});

test('a page whose write has no registry is left out, counted', async () => {
    assert.equal((await rebuiltPages([passage(doc(1), 1, tag(A))], new Map())).unread, 1);
});

/** A deterministic source of numbers (mulberry32), so that a failing draw is the same at every run. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The number of a document, as many as a lesson needs: 32 digits. */
const docOf = (n: number) => `doc_${String(n).padStart(32, '0')}`;

/** The paces a pacedSort of `n` items takes: each of its ceil(log2 n) passes places every item, a pace every PACE_PLACED placed. */
const sortPaces = (n: number) => (n < 2 ? 0 : Math.floor((n * Math.ceil(Math.log2(n))) / PACE_PLACED));

test('the rebuild paces itself: every PACE_MENTIONS passages grouped and entries of a write\'s registry read, after each passage rebuilt, and every PACE_PLACED items its sorts place', async () => {
    // @lesson -- a rebuild unpaced holds the masker's event loop for every page of a project in one stretch: 14 to 41 ms on 20,000 mentions,
    // 48 to 63 on 40,000. Here three pages of 700 passages in reverse order and 497 pages of one, each its own write: every part paces.
    const writes = Array.from({ length: 500 }, (_, w) => (w + 1).toString(16).padStart(16, '0'));
    const sizes = writes.map((_, w) => (w < 3 ? 700 : 1));
    const passages = writes.flatMap((write, w) => Array.from({ length: sizes[w]! }, (_, k) => passage(docOf(w), sizes[w]! - k, `${tag(A)} signed.`, 1, write)));
    const registries = new Map(writes.map((write, w): [string, WriteRegistry] => [write,
        { forms: [{ id: A, form: 'Ann' }], occurrences: Array.from({ length: sizes[w]! }, () => ({ id: A, place: 0, linked: false, detected: 'PERSON' })) }]));
    let paces = 0;
    const { pages } = await rebuiltPages(passages, registries, async () => { paces += 1; });
    const grouped = Math.floor(passages.length / PACE_MENTIONS);
    const read = sizes.reduce((n, size) => n + Math.floor((1 + size) / PACE_MENTIONS), 0);
    const sorted = sizes.reduce((n, size) => n + sortPaces(size), 0) + sortPaces(pages.length);
    assert.deepEqual([pages.length, grouped, read, sorted], [500, 5, 3, 4], 'each part paces');
    assert.equal(paces, grouped + read + passages.length + sorted);
});

test('the rebuild reads a page\'s passages and a write\'s forms and occurrences in time linear in their count: each put under its page or its identity, its list never copied', async () => {
    // @lesson -- a list copied at each passage, form or occurrence costs the square of a page's passages, or of a name's forms or
    // occurrences in one write: each of the three, copied, makes the rebuild of 20,000 quadratic. A page of a write of no registry is
    // grouped and left out, and the other page is one passage, so that what the three lists cost is the rebuild's whole cost.
    const unread = 'e5'.repeat(8);
    const pagesOf = (count: number) => ({
        passages: [...Array.from({ length: count }, (_, k) => passage(doc(1), k + 1, 'signed.', 1, unread)), passage(doc(2), 1, `${tag(A)} signed.`)],
        registries: new Map<string, WriteRegistry>([[NS, {
            forms: Array.from({ length: count }, (_, k) => ({ id: A, form: `Ann ${k}` })),
            occurrences: Array.from({ length: count }, (_, k) => ({ id: A, place: k, linked: false, detected: 'PERSON' })),
        }]]),
    });
    await assertLinearAwaited('the rebuild of a page of thousands of passages and of a write of thousands of forms', ({ passages, registries }: ReturnType<typeof pagesOf>) => rebuiltPages(passages, registries),
        pagesOf, 20_000, Infinity);
});

/** Passages drawn over a few documents, versions, pages and writes, their ordinals in any order, of words, names, values and escapes. */
function drawnPassages(draw: () => number): { readonly passages: StepPassage[]; readonly registries: Map<string, WriteRegistry> } {
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)]!;
    const ids = ['a1', 'b2', 'c3', 'd4'].map((h) => h.repeat(8));
    const writes = ['1', '2', '3'].map((h) => h.repeat(16));
    // The third write has no registry: its pages are left out, counted. The fourth id has no form: its tags are their types.
    const registries = new Map(writes.slice(0, 2).map((write): [string, WriteRegistry] => [write, {
        forms: ids.slice(0, 3).flatMap((id) => Array.from({ length: 1 + Math.floor(draw() * 2) }, (_, k) => ({ id, form: `${id.slice(0, 2)} form ${k}` }))),
        occurrences: Array.from({ length: Math.floor(draw() * 8) }, () => ({ id: pick(ids), place: Math.floor(draw() * 3), linked: draw() < 0.5, detected: pick(['PERSON', 'ORGANIZATION', null] as const) })),
    }]));
    const token = () => pick<() => string>([() => pick(['the ', 'chair ', 'é', '\u{1F600}', '\n']), () => tag(pick(ids), pick(['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL'])),
        () => `[AMOUNT_${pick(writes)}_${1 + Math.floor(draw() * 9)}]`, () => '\u27e6\u27e6', () => '\u27e6!', () => '\u27e6x', () => '[CARD_*1234]'])();
    const passages = Array.from({ length: Math.floor(draw() * 30) }, (): StepPassage => ({
        document: doc(1 + Math.floor(draw() * 3)), version: 1 + Math.floor(draw() * 2), page: 1 + Math.floor(draw() * 2), ordinal: Math.floor(draw() * 50),
        write: pick(writes), text: Array.from({ length: Math.floor(draw() * 8) }, token).join(''),
    }));
    return { passages, registries };
}

test('the pages rebuilt paced are the pages rebuilt at once: on drawn passages, a turn of the event loop at every pace changes no text, mention, passage nor order', async () => {
    const draw = seeded(2_284);
    const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
    for (let k = 0; k < 200; k++) {
        const { passages, registries } = drawnPassages(draw);
        assert.deepEqual(await rebuiltPages(passages, registries, turn), await rebuiltPages(passages, registries), `draw ${k}`);
    }
});

test('a node\'s type is the majority of its mentions\' detected types, at a tie the type\'s name first; never the tag\'s', async () => {
    const registry: WriteRegistry = {
        forms: [{ id: A, form: 'Mercer' }],
        occurrences: [{ id: A, place: 0, linked: false, detected: 'PERSON' }, { id: A, place: 0, linked: false, detected: 'ORGANIZATION' }],
    };
    const { pages } = await rebuiltPages([passage(doc(1), 1, `${tag(A, 'LOCATION')} and ${tag(A, 'LOCATION')}`)], new Map([[NS, registry]]));
    assert.equal((await nodeViews(pages)).get(A)!.type, 'ORGANIZATION');
});

test('a node\'s shown name is the surface the most pages give it, at a tie the string by its code points', async () => {
    const reg = (forms: string[]): WriteRegistry => ({ forms: forms.map((form) => ({ id: A, form })), occurrences: forms.map((_, place) => ({ id: A, place, linked: false, detected: 'PERSON' })) });
    const nsOf = (n: number) => String(n).repeat(16);
    const text = (n: number) => Array.from({ length: n }, () => tag(A)).join(' ');
    const { pages } = await rebuiltPages([passage(doc(1), 1, text(2), 1, nsOf(1)), passage(doc(2), 1, text(1), 1, nsOf(2)), passage(doc(3), 1, text(1), 1, nsOf(3))],
        new Map([[nsOf(1), reg(['Walker', 'ACME'])], [nsOf(2), reg(['ACME'])], [nsOf(3), reg(['Walker'])]]));
    assert.equal((await nodeViews(pages)).get(A)!.shown, 'ACME', 'two pages each, and A before W');
});

test('@lesson a node\'s shown name at a tie is the first by its code points, whatever surface its pages give first', async () => {
    // @lesson -- red with the last surface of a tie kept: the name the judge reads, and the words its windows are ranked by, follow the
    // order the pages give their surfaces.
    const reg = (forms: string[]): WriteRegistry => ({ forms: forms.map((form) => ({ id: A, form })), occurrences: forms.map((_, place) => ({ id: A, place, linked: false, detected: 'PERSON' })) });
    const nsOf = (n: number) => String(n).repeat(16);
    for (const first of [['ACME', 'Walker'], ['Walker', 'ACME']]) {
        const { pages } = await rebuiltPages([passage(doc(1), 1, `${tag(A)} ${tag(A)}`, 1, nsOf(1)), passage(doc(2), 1, tag(A), 1, nsOf(2)), passage(doc(3), 1, tag(A), 1, nsOf(3))],
            new Map([[nsOf(1), reg(first)], [nsOf(2), reg([first[0]!])], [nsOf(3), reg([first[1]!])]]));
        assert.equal((await nodeViews(pages)).get(A)!.shown, 'ACME', JSON.stringify(first));
    }
});

test('a node\'s evidence is a window of each of its mentions, 160 code points each side, in the order of its text whatever the pages\' order', async () => {
    const far = '\u{1F600}'.repeat(WINDOW_CODE_POINTS + 20);
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }], occurrences: Array.from({ length: 2 }, () => ({ id: A, place: 0, linked: false, detected: 'PERSON' })) };
    const { pages } = await rebuiltPages([passage(doc(1), 1, `${far}${tag(A)} met ${tag(A)}`), passage(doc(2), 1, `${tag(A)} wrote.`)], new Map([[NS, registry]]));
    const digest = (w: string) => createHash('sha256').update(w, 'utf8').digest('hex');
    const windows = [`${'\u{1F600}'.repeat(WINDOW_CODE_POINTS)}«Ann» met Ann`, `${'\u{1F600}'.repeat(WINDOW_CODE_POINTS - 8)}Ann met «Ann»`, '«Ann» wrote.']
        .sort((x, y) => (digest(x) < digest(y) ? -1 : 1));
    assert.deepEqual((await nodeViews(pages)).get(A)!.evidence.map((e) => e.window), windows);
    assert.deepEqual((await nodeViews([...pages].reverse())).get(A)!.evidence.map((e) => e.window), windows, 'the pages handed in reverse');
});

/** Ann's pages, and two names to pair her with: Quellan's words stand in one of her windows alone. */
async function annAndOthers(order: 'forward' | 'reversed' = 'forward') {
    const C = 'c4'.repeat(8);
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }, { id: B, form: 'Bob Quellan' }, { id: C, form: 'Cara Vossel' }], occurrences: [] };
    const texts = ['The annual report of the society lists {A} as its chair.', 'In March {A} wrote to the landlord about the lease of the Quellan yard.',
        'Before the tribunal in the town hall on a wet Tuesday, {A} appeared for the residents and their association.', 'The annual report of the society lists {A} as its chair.',
        '{B} signed.', '{C} signed.'];
    const passages = texts.map((t, i) => passage(doc(i + 1), 1, t.replace('{A}', tag(A)).replace('{B}', tag(B)).replace('{C}', tag(C))));
    const views = await nodeViews((await rebuiltPages(order === 'forward' ? passages : [...passages].reverse(), new Map([[NS, registry]]))).pages);
    return { ann: views.get(A)!, bob: views.get(B)!, cara: views.get(C)! };
}

test('a pair\'s passages: the window holding the most of the other name\'s words, at a tie the most words, then the smallest SHA-256; beside it the one adding the most', async () => {
    const { ann, bob, cara } = await annAndOthers();
    const [first, second] = whole(passagesFor(ann, bob));
    assert.ok(first !== undefined && first.window.includes('Quellan yard'), 'the window that holds a word of Bob Quellan\'s name');
    assert.ok(second !== undefined && second.window.includes('tribunal'), 'then the one adding the most words');
    assert.ok(whole(passagesFor(ann, cara))[0]!.window.includes('tribunal'), 'no window holds a word of hers: the window of the most words');
    assert.deepEqual(whole(passagesFor((await annAndOthers('reversed')).ann, bob)).map((e) => e.window), [first.window, second.window], 'whatever the pages\' order');
});

test('one passage where no other window adds a word, the same text twice counted once', async () => {
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }, { id: B, form: 'Bob' }], occurrences: [] };
    const boiler = (n: number) => passage(doc(n), 1, `The annual report of the society lists ${tag(A)} as its chair.`);
    const views = await nodeViews((await rebuiltPages([boiler(1), boiler(2), passage(doc(3), 1, `${tag(B)} signed.`)], new Map([[NS, registry]]))).pages);
    assert.deepEqual(whole(passagesFor(views.get(A)!, views.get(B)!)).map((e) => e.window), ['The annual report of the society lists «Ann» as its chair.']);
});

test('a judgment of a pair stands on the windows its readings show, and on no other of either node', async () => {
    const { ann, bob } = await annAndOthers();
    const [mine, theirs] = [whole(passagesFor(ann, bob)), whole(passagesFor(bob, ann))];
    const shown = [...mine, ...theirs];
    assert.deepEqual(pairSources(mine, theirs), shown.map((e) => e.source));
    assert.deepEqual(shown.map((e) => e.source.document), [doc(2), doc(3), doc(5)], 'her two windows for him, then his');
    for (const reading of readings(ann, mine, bob, theirs, null)) for (const e of shown) assert.ok(reading.includes(e.window), 'each window it stands on, shown');
});

/** The stretch of a window made by hand, of no page. */
const NOWHERE = { page: { mentions: [] }, from: 0, to: 0 } as const;

/** A window of the given words, for the lessons of a pair's passages: its text and digest its number's, its source its own. */
const windowOf = (i: number, words: ReadonlySet<string>): Evidence => ({ window: `w${i}`, digest: `d${i}`, words, source: { document: doc(1), version: 1, write: NS, ordinals: [i] }, ...NOWHERE });

/**
 * A pair's passages as the head of nodes.ts defines them, by a sort: the windows ranked by the name's words each holds, then by their
 * words, then by their place; the first, and the first after it of the most words the first lacks, none where none adds.
 */
function rankedPassages(n: NodeView, name: ReadonlySet<string>): readonly Evidence[] {
    const ranked = n.evidence.map((e, i) => ({ e, i, held: [...name].filter((w) => e.words.has(w)).length }))
        .sort((x, y) => y.held - x.held || y.e.words.size - x.e.words.size || x.i - y.i).map(({ e }) => e);
    const [first, ...rest] = ranked;
    if (first === undefined) return [];
    let second: Evidence | undefined;
    let gain = 0;
    for (const e of rest) {
        const added = [...e.words].filter((w) => !first.words.has(w)).length;
        if (added > gain) [second, gain] = [e, added];
    }
    return second === undefined ? [first] : [first, second];
}

test('a pair\'s passages chosen in one pass are those the windows\' rank gives: on drawn windows of few words, many alike, the first and the one adding the most', () => {
    const draw = seeded(2_285);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)]!;
    const trees = ['alder', 'birch', 'cedar', 'elm', 'hazel', 'larch', 'maple', 'rowan', 'willow', 'yew'];
    for (let k = 0; k < 3_000; k++) {
        const name = new Set(Array.from({ length: 1 + Math.floor(draw() * 3) }, () => pick(trees)));
        const evidence = Array.from({ length: Math.floor(draw() * 12) }, (_, i) => windowOf(i, new Set(Array.from({ length: Math.floor(draw() * 5) }, () => pick(trees)))));
        const n: NodeView = { id: A, type: 'PERSON', shown: 'Ann', evidence, documents: new Set(), forms: [], short: new Set() };
        const other: NodeView = { id: B, type: 'PERSON', shown: [...name].map((w) => `${w[0]!.toUpperCase()}${w.slice(1)}`).join(' '), evidence: [], documents: new Set(), forms: [], short: new Set() };
        assert.deepEqual(whole(passagesFor(n, other)), rankedPassages(n, name), `draw ${k}`);
    }
});

test('a pair\'s passages read each of a node\'s windows a few times however many it holds: chosen in one pass, never sorted at each pair', () => {
    // @lesson -- a sort of a node's windows at each pair reads two of them at each of its n log n comparisons, all in one stretch
    // of the masker's event loop: at 40,000 mentions of one name the choice takes 9.3 ms sorted, 6.8 in one pass.
    const draw = seeded(2_286);
    const count = 16_384;
    let reads = 0;
    const evidence = Array.from({ length: count }, (_, i) => {
        const window = windowOf(i, new Set(Array.from({ length: 1 + Math.floor(draw() * 8) }, () => `word${Math.floor(draw() * 64)}`)));
        return { ...window, get words() { reads += 1; return window.words; } };
    });
    const n: NodeView = { id: A, type: 'PERSON', shown: 'Ann', evidence, documents: new Set(), forms: [], short: new Set() };
    const other: NodeView = { id: B, type: 'PERSON', shown: 'Bob Quill', evidence: [], documents: new Set(), forms: [], short: new Set() };
    assert.equal(whole(passagesFor(n, other)).length, 2);
    assert.ok(reads <= 8 * count, `${reads} reads of the words of ${count} windows`);
});

test('the views\' work paces itself: on pages of thousands of mentions the step can yield every PACE_MENTIONS of them, and every PACE_PLACED windows its sort places', async () => {
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }], occurrences: [] };
    const mentions = 5 * PACE_MENTIONS + 3;
    const { pages } = await rebuiltPages([passage(doc(1), 1, Array.from({ length: mentions }, () => `${tag(A)} signed.`).join(' '))], new Map([[NS, registry]]));
    let paces = 0;
    const views = await nodeViews(pages, async () => { paces += 1; });
    assert.equal(views.get(A)!.evidence.length, mentions);
    // A merge sort of n windows places each once a pass, ceil(log2 n) passes; the one node's own sort places nothing.
    const sorted = Math.floor((mentions * Math.ceil(Math.log2(mentions))) / PACE_PLACED);
    assert.equal(paces, 10 + sorted, 'every PACE_MENTIONS mentions put under their name, again every PACE_MENTIONS windows, and every PACE_PLACED windows sorted');
});

test('@lesson the views\' sort puts its items as a stable sort does, and yields every PACE_PLACED of the items it places', async () => {
    // Pairs of a key with ties and their place: a stable sort keeps the places of one key in their order.
    const items = Array.from({ length: 9_000 }, (_, i) => [(i * 7919) % 97, i] as const);
    const order = (a: readonly [number, number], b: readonly [number, number]) => a[0] - b[0];
    let paces = 0;
    const sorted = await pacedSort(items, order, async () => { paces += 1; });
    assert.deepEqual(sorted, [...items].sort(order));
    assert.equal(paces, Math.floor((items.length * Math.ceil(Math.log2(items.length))) / PACE_PLACED));
});

test('the views of one name read its mentions in time linear in their count: each put under its name, its list never copied', async () => {
    // @lesson -- a list copied at each mention costs the square of one name's mentions, some 240 ms at 20,000 before any pace.
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }], occurrences: [] };
    const pagesOf = async (count: number) => (await rebuiltPages(Array.from({ length: count / 500 }, (_, d) =>
        passage(`doc_${String(d).padStart(32, '0')}`, 1, Array.from({ length: 500 }, () => `${tag(A)} signed.`).join(' '))), new Map([[NS, registry]]))).pages;
    const made = new Map([[5_000, await pagesOf(5_000)], [20_000, await pagesOf(20_000)]]);
    await assertLinearAwaited('the views of one name', (pages: Awaited<ReturnType<typeof pagesOf>>) => nodeViews(pages), (count) => made.get(count)!, 20_000, Infinity);
});

test('a word is three letters or more, past the window\'s own mention, no function word; a type written in place of a name or a value is none', async () => {
    // @lesson -- a window of function words, of short words or of types alone would be read as the richest, and shown in place of one that says something.
    const [Z1, Z2, Z3] = ['d5'.repeat(8), 'e6'.repeat(8), 'f7'.repeat(8)];
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }, { id: B, form: 'Bob Quill' }], occurrences: [] };
    const texts = [`${tag(A)} met Fenwick.`, `${tag(A)} and the for with from that this which.`, `${tag(A)} ab cd ef gh ij kl mn op.`,
        `${tag(A)} ${tag(Z1!)} ${tag(Z2!, 'ORGANIZATION')} ${tag(Z3!, 'LOCATION')}.`, `${tag(B)} signed.`];
    const views = await nodeViews((await rebuiltPages(texts.map((t, i) => passage(doc(i + 1), 1, t)), new Map([[NS, registry]]))).pages);
    assert.deepEqual(whole(passagesFor(views.get(A)!, views.get(B)!)).map((e) => e.window), ['«Ann» met Fenwick.'], 'a function word, a short word, a name\'s type');
    // Each window below against a window of fewer words, read for Bob Quill, a name none of them holds but where the case says.
    const shown = async (forms: readonly (readonly [string, string])[], texts: readonly (readonly [string, string])[]) => {
        const registries = new Map(forms.map(([ns, form]) => [ns, { forms: [{ id: A, form }, { id: B, form: 'Bob Quill' }], occurrences: [] } satisfies WriteRegistry]));
        const views = await nodeViews((await rebuiltPages([...texts, [forms[0]![0], `${tag(B)} signed.`] as const].map(([ns, t], i) => passage(doc(i + 1), 1, t, 1, ns)), registries)).pages);
        return whole(passagesFor(views.get(A)!, views.get(B)!)).map((e) => e.window);
    };
    assert.deepEqual(await shown([[NS, 'Ann']], [[NS, `${tag(A)} met son kin.`], [NS, `${tag(A)} signed twice.`]]), ['«Ann» met son kin.', '«Ann» signed twice.'],
        'three letters a word');
    assert.deepEqual(await shown([[NS, 'Ann']], [[NS, `${tag(A)} paid [AMOUNT_${NS}_1] [ADDRESS_${NS}_2] [DOB_${NS}_3].`], [NS, `${tag(A)} paid twice kindly.`]]),
        ['«Ann» paid twice kindly.'], 'a value\'s type no word');
    const other = 'a4'.repeat(8);
    assert.deepEqual(await shown([[NS, 'Ann Quill'], [other, 'Ann']], [[NS, `${tag(A)} signed the lease twice.`], [other, `${tag(A)} met Quill.`]]),
        ['«Ann» met Quill.', '«Ann Quill» signed the lease twice.'], 'the window\'s own mention no word of it: her surname written beside her, first');
});

/** A name as the judge is shown it, of no page. */
const viewOf = (id: string, type: NodeView['type'], shown: string, evidence: readonly Evidence[] = []): NodeView => ({ id, type, shown, evidence, documents: new Set<string>(), forms: [], short: new Set<number>() });

test('the two readings of a pair: name 1 the smaller id, then the other way, each a name and its passages, then what is told of the two, then the question', () => {
    const ev = (window: string, words: string[]): Evidence => ({ window, digest: window, words: new Set(words), source: { document: window, version: 1, write: NS, ordinals: [1] }, ...NOWHERE });
    const [x, y] = [viewOf(A, 'PERSON', 'Alice', [ev('w1', ['alpha']), ev('w2', ['beta'])]), viewOf(B, 'PERSON', 'Bob', [ev('v1', ['gamma'])])];
    for (const [told, line] of [[null, ''], ['What parts them.', 'What parts them.\n']] as const) {
        assert.deepEqual(readings(y, whole(passagesFor(y, x)), x, whole(passagesFor(x, y)), told), [
            `Name 1: Alice\nPassage 1a: w1\nPassage 1b: w2\nName 2: Bob\nPassage 2a: v1\n${line}Same entity? Answer A or B.`,
            `Name 1: Bob\nPassage 1a: v1\nName 2: Alice\nPassage 2a: w1\nPassage 2b: w2\n${line}Same entity? Answer A or B.`,
        ]);
    }
});

// @lesson -- red with words that stand within a longer word, or in the middle of a name, taken for words more (nodes.ts, toldOf); red with a person's
// name told of so, where a title or a second surname is no company's legal form; red with two numbers told of as one written two ways; red with
// Mrs Jean Leblanc and Mr Jean Le Blanc said to differ in their writing alone, since no canonical keeps a title.
test('@lesson the judge is told of two names by their canonicals: that their writing alone parts them; of two organizations, the words that one has more at an end; of any other two, nothing', () => {
    const writing = 'The two names differ only in capitals, spaces, punctuation or accents, which alone do not make two entities.';
    const more = (words: string) => `The two names differ only in «${words}», which one of them leaves out. An article or a legal form alone does not make two entities; any other word may.`;
    const [org, person, place] = ['ORGANIZATION', 'PERSON', 'LOCATION'] as const;
    for (const [types, a, b, told] of [
        [[org, org], 'varnholt s r l', 'varnholt srl', writing], [[place, place], 'east quay', 'eastquay', writing], [[place, place], '東 山', '東山', writing],
        [[place, place], 'quay 7 b', 'quay 7b', writing], [[place, place], 'quay 1 12', 'quay 11 2', null], [[place, place], 'quay 1 12', 'quay 112', null],
        [[org, org], 'varnholt', 'varnholt srl', more('srl')], [[org, org], 'varnholt', 'varnholt quarry s r l', more('quarry s r l')], [[org, org], 'quay trust', 'the quay trust', more('the')],
        [[org, org], 'varnholt', 'varnholts', null], [[org, org], 'holt', 'varnholt', null], [[org, org], 'quay', 'old quay trust', null], [[org, org], 'varnholt srl', 'varnholt ltd', null],
        [[person, person], 'drane', 'dr drane', null], [[place, place], 'quay', 'the quay', null], [[org, place], 'quay', 'the quay', null], [[place, org], 'quay', 'the quay', null],
    ] as const) {
        const [x, y] = [viewOf(A, types[0], a), viewOf(B, types[1], b)];
        const canonicals = new Map([[A, a], [B, b]]);
        assert.deepEqual([toldOf(x, [], y, [], canonicals), toldOf(y, [], x, [], canonicals)], [told, told], `${a} | ${b}`);
    }
    for (const [a, b, told] of [['Jean Leblanc', 'Jean Le-Blanc', writing], ['Mr Jean Leblanc', 'MR JEAN LE-BLANC', writing], ['Mrs Jean Leblanc', 'Mr Jean Le-Blanc', null], ['Jean Leblanc', 'Mr Jean Le-Blanc', null]] as const) {
        const canonicals = new Map([[A, 'jean leblanc'], [B, 'jean le blanc']]);
        assert.equal(toldOf(viewOf(A, person, a), [], viewOf(B, person, b), [], canonicals), told, `${a} | ${b}`);
    }
    const [x, y] = [viewOf(A, org, 'Varnholt S.r.l.'), viewOf(B, org, 'Varnholt SRL')];
    for (const known of [[], [[A, 'varnholt s r l']], [[B, 'varnholt srl']]] as const) assert.equal(toldOf(x, [], y, [], new Map(known.map(([id, canonical]) => [id, canonical]))), null, 'a canonical that the core did not hand');
});

// @lesson -- red with two persons said to differ in their writing alone where a space parts them (nodes.ts, spacedApart): Yun Seo and Yunseo may be two, and
// a bare signature does not say; red with a firm's, a place's, or a name's parted by any other sign, or of a script that writes no space, told of no more.
test('@lesson the judge is told nothing of two persons where one writes a space and the other nothing, whatever else parts them; of a full stop, a hyphen, an apostrophe, capitals and accents, of a script that writes no space, and of firms and places, that their writing alone does', () => {
    const told = (type: 'PERSON' | 'ORGANIZATION' | 'LOCATION', a: string, b: string, other = type) => {
        const canonicals = new Map([[A, canonicalName(a, type)], [B, canonicalName(b, other)]]);
        const [x, y] = [viewOf(A, type, a), viewOf(B, other, b)];
        const both = [toldOf(x, [], y, [], canonicals), toldOf(y, [], x, [], canonicals)];
        assert.equal(both[0], both[1], `${a} | ${b}`);
        return both[0] !== null;
    };
    const spaced = [['Yun Seo Nolvessa', 'Yunseo Nolvessa'], ['Min Ah Dunverra', 'Mina H Dunverra'], ['YUN SEO NOLVESSA', 'Yunseo Nólvessa'], ['Yun\u00A0Seo Nolvessa', 'Yunseo Nolvessa'], ['J. T. De Lorme', 'JT Delorme'],
        ['Анна Мария Орлова', 'Аннамария Орлова'], ['Yun Seo Nolvessa', 'Yun\u00ADseo Nolvessa']] as const;
    const signed = [['J.T. Penrose', 'JT Penrose'], ['J. T. Penrose', 'JT Penrose'], ['Yun-Seo Nolvessa', 'Yunseo Nolvessa'], ['Yun-Seo Nolvessa', 'Yun Seo Nolvessa'], ['D. Amory', "D'Amory"], ['D Amory', "D'Amory"],
        ['Yun-Seo NOLVESSA', 'yunseo Nólvessa'], ['星宮 恵菜', '星宮恵菜'], ['김 민수', '김민수'], ['สมชาย ใจดี', 'สมชายใจดี'], ['ณัฐวุฒิ แสงดาว', 'ณัฐวุฒิแสงดาว'], ['Dara O\u00B4Velline', 'Dara OVelline'],
        ['Ra\uFB01 Nolvessa', 'Rafi-Nolvessa']] as const;
    assert.deepEqual([spaced.filter(([a, b]) => told('PERSON', a, b)), signed.filter(([a, b]) => !told('PERSON', a, b))], [[], []]);
    for (const type of ['ORGANIZATION', 'LOCATION'] as const) assert.deepEqual([...spaced, ...signed].filter(([a, b]) => canonicalName(a, type) !== canonicalName(b, type) && !told(type, a, b)), [], type);
    assert.deepEqual(spaced.filter(([a, b]) => !told('PERSON', a, b, 'ORGANIZATION')), [], 'a person and a firm');
});

// @lesson -- red with the judge told so of two names that one text writes side by side (nodes.ts, toldOf): of `Present: D. Amory, D'Amory and the
// clerk`, or of a table's row that holds a bank and its holding company, it makes one.
test('@lesson nothing is told of two names where a passage of either shows the other, whole or in part: a text that writes both lists two things, or says by itself that they are one', async () => {
    const registry: WriteRegistry = { forms: [{ id: A, form: 'D. Amory' }, { id: B, form: "D'Amory" }], occurrences: [] };
    const canonicals = new Map([[A, 'd amory'], [B, 'damory']]);
    const told = async (...texts: string[]) => {
        const { pages } = await rebuiltPages(texts.map((text, k) => passage(doc(k + 1), 1, text)), new Map([[NS, registry]]));
        const views = await nodeViews(pages);
        const [x, y] = [views.get(A)!, views.get(B)!];
        const [px, py] = [whole(passagesFor(x, y)), whole(passagesFor(y, x))];
        return [toldOf(x, px, y, py, canonicals), toldOf(y, py, x, px, canonicals)].map((line) => line !== null);
    };
    const apart = (n: number) => `${tag(A)}${' '.repeat(n)}${tag(B)}`;
    assert.deepEqual(await told(`${tag(A)} signed the lease.`, `${tag(B)} is nine years old.`), [true, true], 'each in a text of its own');
    assert.deepEqual(await told(`Present: ${tag(A)}, ${tag(B)} and the clerk.`), [false, false], 'side by side');
    assert.deepEqual([await told(apart(WINDOW_CODE_POINTS - 1)), await told(apart(WINDOW_CODE_POINTS))], [[false, false], [true, true]], 'its first character shown, or none');
    const rich = (word: string) => `${tag(B)} won the ${word} race in Quayside harbour on Sunday morning.`;
    assert.deepEqual(await told(apart(WINDOW_CODE_POINTS - 1), rich('school'), rich('county')), [false, false], 'shown by one of the two alone');
});

test('a page\'s question lists each node once in the order it first stands, the page read to where its own text\'s first code points end and the list the names within it; fewer than two names ask nothing', async () => {
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }, { id: B, form: 'Bob' }], occurrences: [] };
    const C = 'c4'.repeat(8);
    const head = `${tag(B)} and ${tag(A)} and ${tag(B)}`;
    const { pages } = await rebuiltPages([passage(doc(1), 1, `${head}${'x'.repeat(PROPOSAL_CODE_POINTS)}${tag(C)}`)], new Map([[NS, { ...registry, forms: [...registry.forms, { id: C, form: 'Cyd' }] }]]));
    const q = pageQuestion(pages[0]!, new Set([A, B, C]))!;
    assert.deepEqual(q.names, [B, A], 'a name past the window not listed');
    assert.equal(q.user, `PAGE:\nBob and Ann and Bob${'x'.repeat(PROPOSAL_CODE_POINTS - 10)}\n\nNAMES:\n1. Bob\n2. Ann\n\nJSON:`, 'its own text to its code points, its names whole');
    assert.equal(pageQuestion(pages[0]!, new Set([A])), null);
});

test('@lesson a page\'s window counts its own text\'s code points, a character outside the first plane one of them', async () => {
    // @lesson -- red with the window counted in units: a page of characters outside the first plane is read to half of what the window holds.
    const registry: WriteRegistry = { forms: [{ id: A, form: 'Ann' }, { id: B, form: 'Bob' }], occurrences: [] };
    const head = `${tag(B)} and ${tag(A)} `;
    const { pages } = await rebuiltPages([passage(doc(1), 1, `${head}${'\u{1F600}'.repeat(PROPOSAL_CODE_POINTS)}`)], new Map([[NS, registry]]));
    const q = pageQuestion(pages[0]!, new Set([A, B]))!;
    assert.equal(q.user.slice('PAGE:\n'.length, q.user.indexOf('\n\nNAMES:')), `Bob and Ann ${'\u{1F600}'.repeat(PROPOSAL_CODE_POINTS - 6)}`);
});

/** One page of `masked` text in each of two worlds that write its names with the forms given: what the proposer is asked of it in each. */
async function askedIn(masked: readonly string[], worlds: ReadonlyArray<ReadonlyArray<readonly [string, string]>>) {
    return Promise.all(worlds.map(async (forms) => {
        const { pages } = await rebuiltPages(masked.map((text, k) => passage(doc(1), k + 1, text)), new Map([[NS, { forms: forms.map(([id, form]) => ({ id, form })), occurrences: [] }]]));
        return pageQuestion(pages[0]!, new Set(forms.map(([id]) => id)));
    }));
}

/** The judge's runtime's bound on a text, in UTF-16 units, as its manifest states it. */
const MAX_CHARS = (JSON.parse(readFileSync(new URL('../../judge-runtime/model.json', import.meta.url), 'utf8')) as { limits: { maxChars: number } }).limits.maxChars;

/** The question's frame alone: a page of no text and a list of no name. */
const FRAME_UNITS = 'PAGE:\n\n\nNAMES:\n\n\nJSON:'.length;

/** `n` ids of 16 hex digits, from 1. */
const ids = (n: number, from = 1) => Array.from({ length: n }, (_, k) => (k + from).toString(16).padStart(16, '0'));

/** A question's page and its list's lines. */
const pageOf = (q: PageQuestion) => q.user.slice('PAGE:\n'.length, q.user.indexOf('\n\nNAMES:'));
const listOf = (q: PageQuestion) => q.user.slice(q.user.indexOf('\n\nNAMES:\n') + '\n\nNAMES:\n'.length, q.user.lastIndexOf('\n\nJSON:')).split('\n');

test('@lesson two pages of one masked text whose values are written at other lengths list the same names at the same room, and both fit the runtime\'s bound', async () => {
    // @lesson -- red with the window or the room read on the clear text, or with a value other than a name rebuilt whole: a long name or
    // address moves the window, the room or the question's fit, and whether a page keeps its row follows a value's length.
    const mails = ids(100, 0x100);
    const masked = `${`${tag(A)}, `.repeat(100)}${tag(B)} wrote: ${mails.map((id) => tag(id, 'EMAIL')).join(' ')}.`;
    const worlds = await Promise.all([[2, 10], [80, 400]].map(async ([name, mail]) => {
        const forms = [[A, `Al${'l'.repeat(name! - 2)}`], [B, 'Bo'], ...mails.map((id) => [id, `${'m'.repeat(mail!)}@example.org`] as const)] as const;
        const { pages } = await rebuiltPages([passage(doc(1), 1, masked)], new Map([[NS, { forms: forms.map(([id, form]) => ({ id, form })), occurrences: [] }]]));
        return { window: pages[0]!.proposal, q: pageQuestion(pages[0]!, new Set([A, B]))! };
    }));
    const [short, long] = worlds.map(({ window, q }) => ({ names: q.names, end: window.values.at(-1)!.id, values: window.values.length, room: window.room }));
    assert.deepEqual(long, short, 'the same names, values and room');
    assert.deepEqual([short!.names, short!.values], [[A, B], 201]);
    // The bound less the frame, two names' lines and the own text, shared by 201 values and 2 names: e-mails are no names of the list.
    const own = masked.replace(/\[[A-Z]+_[0-9a-f]{16}\]/gu, '').length;
    assert.equal(short!.room, Math.floor((MAX_CHARS - FRAME_UNITS - (3 + 4) - own) / (201 + 2)), 'the room its public counts set');
    const { pages: asNodes } = await rebuiltPages([passage(doc(1), 1, masked)], new Map([[NS, { forms: [{ id: A, form: 'Al' }, { id: B, form: 'Bo' }, ...mails.map((id) => ({ id, form: 'm@example.org' }))], occurrences: [] }]]));
    assert.deepEqual(pageQuestion(asNodes[0]!, new Set([A, B, ...mails]))!.names, [A, B], 'a value no name\'s, never listed');
    for (const { q } of worlds) assert.ok(q.user.length <= MAX_CHARS, `${q.user.length} units`);
    // The same masked text where the write holds no form of the addresses: each takes a value's room still.
    const { pages } = await rebuiltPages([passage(doc(1), 1, masked)], new Map([[NS, { forms: [{ id: A, form: 'Al' }, { id: B, form: 'Bo' }], occurrences: [] }]]));
    assert.deepEqual([pageQuestion(pages[0]!, new Set([A, B]))!.names, pages[0]!.proposal.room], [short!.names, short!.room], 'tags of no form');
});

test('@lesson each value stands whole where its room holds it, and past it as its first code points and its last, an ellipsis between, outside the first plane too, never split', async () => {
    // @lesson -- red with a value past its room left out or emptied, cut to its start alone, cut inside a pair of units, or cut where its
    // room holds it: the model reads a name it is not shown, half a character the runtime refuses, or less of a name than the page writes.
    const [few] = await askedIn([`${tag(A)} met ${tag(B)}.`], [[[A, 'Alexandra Wilhelmina Quill'], [B, 'Bo']]]);
    assert.equal(few!.user, 'PAGE:\nAlexandra Wilhelmina Quill met Bo.\n\nNAMES:\n1. Alexandra Wilhelmina Quill\n2. Bo\n\nJSON:', 'whole, as the page writes it');
    const [broken] = await askedIn([`${tag(A)} met ${tag(B)}.`], [[[A, ' Roger\nDownie'], [B, 'Bo']]]);
    assert.equal(broken!.user, 'PAGE:\n Roger\nDownie met Bo.\n\nNAMES:\n1. Roger Downie\n2. Bo\n\nJSON:', 'a name written across a line, listed on one');
    // 200 names of 900 code points, each once in a page of their tags a space apart: the bound less the frame, the list's own units and
    // the 199 spaces, shared by 200 values and 200 names.
    const room = Math.floor((MAX_CHARS - FRAME_UNITS - (3 + 4 * 8 + 5 * 90 + 6 * 101) - 199) / 400);
    for (const unit of ['n', '\u{1F600}']) {
        const persons = ids(200);
        const forms = new Map(persons.map((id, k) => [id, `${String(k).padStart(3, '0')}${unit.repeat(893)}${String(k).padStart(4, '0')}`] as const));
        const [q] = await askedIn([persons.map((id) => tag(id)).join(' ')], [[...forms]]);
        assert.ok(q !== null && q.names.length === 200 && !/\p{Cs}/u.test(q.user), 'every name listed, no half of a character');
        const cuts = [...pageOf(q).matchAll(/([^ …]+)…([^ …]+)\[name (\d+)\]/gu)].map(([, first, last, k]) => [first!, last!, Number(k)] as const);
        assert.equal(cuts.length, 200, 'each occurrence cut and numbered');
        const lines = listOf(q).map((line, i) => {
            const [first, last] = line.slice(`${i + 1}. `.length).split('…');
            return [first!, last!, i + 1] as const;
        });
        for (const [first, last, k, at] of [...cuts.map(([f, l, k]) => [f, l, k, room - `[name ${k}]`.length] as const), ...lines.map(([f, l, k]) => [f, l, k, room] as const)]) {
            const form = forms.get(persons[k - 1]!)!;
            assert.ok(form.startsWith(first) && form.endsWith(last) && [...first].length >= 4 && [...last].length >= 4, `name ${k}: ${first}…${last}`);
            if (unit === 'n') assert.deepEqual([first.length, last.length], [Math.ceil((at - 1) / 2), Math.floor((at - 1) / 2)], `name ${k}: the first half the first's`);
            else assert.ok(first.length + 1 + last.length <= at && first.length + 1 + last.length >= at - 1, `name ${k}: its room but a unit a pair leaves`);
        }
        if (unit !== 'n') {
            // Name 1 at 48 units and its line at 56: a first half a unit short of its 24 and 28, the last taking that unit.
            const [smiles, line] = ['\u{1F600}'.repeat(10), '\u{1F600}'.repeat(12)];
            assert.ok(pageOf(q).startsWith(`000${smiles}…${smiles}0000[name 1] `), pageOf(q).slice(0, 60));
            assert.equal(listOf(q)[0], `1. 000${line}…${line}0000`);
        }
    }
    // Names at their room stand whole and alone; a unit past it, each is cut and numbered.
    for (const length of [room, room + 1]) {
        const persons = ids(200);
        const forms = persons.map((id, k) => [id, `${String(k).padStart(3, '0')}${'n'.repeat(length - 3)}`] as const);
        const [q] = await askedIn([persons.map((id) => tag(id)).join(' ')], [forms]);
        if (length === room) {
            assert.equal(pageOf(q!), forms.map(([, form]) => form).join(' '), 'whole at its room');
            assert.deepEqual(listOf(q!), forms.map(([, form], k) => `${k + 1}. ${form}`), 'listed whole at its room');
        }
        else assert.equal(pageOf(q!).replace(/\d{3}n+…n+\[name \d+\]/gu, 'X'), Array(200).fill('X').join(' '), 'cut and numbered a unit past it');
    }
});

test('@lesson two names written alike at their room stay two: an occurrence of a listed name not whole, read as another listed name, or writing a number\'s mark carries its number; names alike at their start read apart by their end; a name another value writes too, none', async () => {
    // @lesson -- red with no number carried, or a name past its room cut to its start alone: of two names cut alike in the page, the model
    // cannot tell which stands beside which words, two names whole and alike or alike at their start read as one, and a name that writes a
    // mark reads as the name it numbers; or with a number on a name a value of another type writes too, which the list cannot hold.
    const [north, south] = ['International Institute for Marine Research, North', 'International Institute for Marine Research, South'];
    const [marine, forest] = ['International Institute for Marine and Coastal Studies', 'International Institute for Forest and Coastal Studies'];
    const [C4, D5] = ['c4'.repeat(8), 'd5'.repeat(8)];
    const crowd = ids(300, 0x100);
    const org = (id: string) => tag(id, 'ORGANIZATION');
    const masked = `${org(A)} is the Blue group; ${org(B)} is the Green group; ${org(C4)} and ${org(D5)} sit apart. ${crowd.map(org).join(', ')}`;
    const others = crowd.map((id, k) => [id, `Body ${k}`] as const);
    const [blue, green] = await askedIn([masked], [[[A, north], [B, south], [C4, marine], [D5, forest], ...others], [[A, south], [B, north], [C4, marine], [D5, forest], ...others]]);
    for (const [q, [first, second]] of [[blue!, ['North', 'South']], [green!, ['South', 'North']]] as const) {
        assert.ok(pageOf(q).startsWith(`International…search, ${first}[name 1] is the Blue group; International…search, ${second}[name 2] is the Green group; `
            + 'International…astal Studies[name 3] and International…astal Studies[name 4] sit apart. Body 0, '), pageOf(q).slice(0, 220));
        assert.deepEqual(listOf(q).slice(0, 4), [`1. International Ins…e Research, ${first}`, `2. International Ins…e Research, ${second}`,
            '3. International Ins…d Coastal Studies', '4. International Ins…d Coastal Studies'], 'apart by their end, or alike and numbered');
    }
    const [alike] = await askedIn([`${tag(A)} met ${tag(B)} and ${tag(C4)}.`], [[[A, 'John Smith'], [B, 'John Smith'], [C4, 'Ann']]]);
    assert.equal(alike!.user, 'PAGE:\nJohn Smith[name 1] met John Smith[name 2] and Ann.\n\nNAMES:\n1. John Smith\n2. John Smith\n3. Ann\n\nJSON:');
    const [marked] = await askedIn([`${tag(A)} met ${tag(B)} and ${tag(C4)}.`], [[[A, 'Acme'], [B, 'Acme[name 1]'], [C4, 'Acme[name 12] Ltd']]]);
    assert.equal(marked!.user, 'PAGE:\nAcme met Acme[name 1][name 2] and Acme[name 12] Ltd[name 3].\n\nNAMES:\n1. Acme\n2. Acme[name 1]\n3. Acme[name 12] Ltd\n\nJSON:',
        'a name writing a mark carries its own, wherever the mark stands in it and whatever its digits');
    const [teams] = await askedIn([`${tag(A, 'ORGANIZATION')} met on ${tag(C4, 'IDENTIFIER')} with ${tag(B)}.`], [[[A, 'MS Teams'], [C4, 'MS Teams'], [B, 'Ann']]]);
    assert.equal(teams!.user, 'PAGE:\nMS Teams met on MS Teams with Ann.\n\nNAMES:\n1. MS Teams\n2. Ann\n\nJSON:', 'a name an identifier writes too');
});

test('@lesson where its values fill the bound first, the window ends inside its own text at the units their least rooms leave, a run at a character and a Tier 3 type before it, whole: no room below the least', async () => {
    // @lesson -- red with a run's or a type's units unheld against the bound, the window's own text taken to its code points alone: the
    // values' rooms fall below the least, and a name's room shrinks with the text beside it.
    const names = Array.from({ length: 900 }, (_, k) => tag(k % 2 === 0 ? A : B)).join('');
    const left = MAX_CHARS - FRAME_UNITS - (3 + 4) - LEAST_ROOM * (900 + 2);
    const forms = [[A, 'Alexandra Quill'], [B, 'Bo Marr']] as const;
    const read = async (tail: string) => {
        const { pages } = await rebuiltPages([passage(doc(1), 1, `${names}${tail}`)], new Map([[NS, { forms: forms.map(([id, form]) => ({ id, form })), occurrences: [] }]]));
        return { room: pages[0]!.proposal.room, text: pageOf(pageQuestion(pages[0]!, new Set([A, B]))!) };
    };
    const emoji = await read('\u{1F600}'.repeat(PROPOSAL_CODE_POINTS));
    assert.deepEqual([emoji.room, [...emoji.text].filter((c) => c === '\u{1F600}').length], [LEAST_ROOM, Math.floor(left / 2)], 'a run cut at a character');
    const sums = await read(Array.from({ length: 700 }, (_, k) => `[AMOUNT_${NS}_${k + 1}]`).join(''));
    assert.deepEqual([sums.room, sums.text.split('[AMOUNT]').length - 1], [LEAST_ROOM, Math.floor(left / '[AMOUNT]'.length)], 'each type whole or none');
});

test('@lesson a short name written many times leaves its later definition in the window, where the question has room for it', async () => {
    // @lesson -- red with each tag counted in the window's own text at its masked length: 200 tags of a short name fill it, and the
    // definition after them is not listed.
    const masked = `${Array.from({ length: 200 }, () => tag(A, 'ORGANIZATION')).join(' said; ')} and the ${tag(B, 'ORGANIZATION')} (${tag(A, 'ORGANIZATION')}).`;
    const [q] = await askedIn([masked], [[[A, 'SIA'], [B, 'Security Industry Authority']]]);
    assert.deepEqual(q?.names, [A, B]);
    assert.ok(pageOf(q!).endsWith(' and the Security Industry Authority (SIA).'));
});

test('@lesson a question one unit short of a value\'s more room stays within the runtime\'s bound: its frame, its list and its own text counted to the unit', async () => {
    // @lesson -- red with the frame, the list's own units or the page's own text left out of the room, or a room past what they leave: each
    // value takes one unit more, and the question passes the bound.
    assert.equal(PROPOSAL_QUESTION_UNITS, MAX_CHARS);
    assert.equal(LEAST_ROOM, `[EMAIL_${'0'.repeat(16)}]`.length, 'the shortest Tier 1 or 2 tag');
    // Ten names of 1,000 characters, each once, and 5,999 units of own text: the room, 896 units, leaves the bound 19 units short.
    const names = ids(10);
    const [q] = await askedIn([`${names.map((id) => tag(id)).join(' ')}${'x'.repeat(5_990)}`], [names.map((id, k) => [id, `${k}${'n'.repeat(999)}`] as const)]);
    assert.equal(q!.user.length, MAX_CHARS - 19);
    // 181 organizations of 60 and of 100 characters; 20 names past their cap, each its canonical of 1,000 characters.
    const orgs = ids(181);
    const worlds = await askedIn([orgs.map((id) => `${tag(id, 'ORGANIZATION')}, `).join('')], [60, 100].map((n) => orgs.map((id) => [id, `O${'n'.repeat(n - 1)}`] as const)));
    for (const w of worlds) assert.ok(w !== null && w.names.length === 181 && w.user.length <= MAX_CHARS, `${w?.names.length} names, ${w?.user.length} units`);
    const past = ids(20);
    const registry: WriteRegistry = { forms: past.map((id) => ({ id, form: null })), occurrences: [] };
    const { pages } = await rebuiltPages([passage(doc(1), 1, past.map((id) => tag(id)).join(' '))], new Map([[NS, registry]]), undefined,
        new Map(past.map((id) => [id, `c${'c'.repeat(999)}`] as const)));
    const long = pageQuestion(pages[0]!, new Set(past))!;
    assert.ok(long.names.length === 20 && long.user.length <= MAX_CHARS, `${long.user.length} units`);
    // The own text at its most outside the first plane, 6,000 code points in 12,000 units, among 200 names of 40 such characters.
    const persons = ids(200);
    const full = `${persons.map((id) => `${tag(id)}\u{1F600}`).join('')}${'\u{1F600}'.repeat(PROPOSAL_CODE_POINTS - 200)}`;
    const [wide] = await askedIn([full], [persons.map((id) => [id, '\u{1F600}'.repeat(40)] as const)]);
    assert.ok(wide !== null && wide.names.length === 200 && wide.user.length <= MAX_CHARS && !/\p{Cs}/u.test(wide.user), `${wide?.user.length} units`);
    assert.equal([...pageOf(wide)].filter((c) => c === '\u{1F600}').length >= PROPOSAL_CODE_POINTS, true, 'its own text whole');
});

test('@lesson the window ends where its own text passes its code points or a value more leaves a value less than its least room: a piece it cannot take ends it before the piece; an escape, a Tier 3 value and the line between two passages counted as the page writes them', async () => {
    // @lesson -- red with an escape or a Tier 3 value counted at its masked length, the passages joined uncounted, a value counted in the
    // own text, or a name's least room, or its line in the list, uncounted: the window ends elsewhere than its public text says.
    const C = 'c4'.repeat(8);
    const amount = `[AMOUNT_${NS}_1]`;
    const head = `${tag(A)} ${tag(B)} ${ESCAPE}${ESCAPE}${amount}`;
    const forms = [[A, 'Ann'], [B, 'Bob'], [C, 'Cyd']] as const;
    const at = (gap: number) => askedIn([head, `${'x'.repeat(gap)}${tag(C)}`], [forms]).then(([q]) => q!);
    // Its own text: two spaces, the escape's one character, the amount's type and the line between the passages.
    const room = PROPOSAL_CODE_POINTS - 3 - '[AMOUNT]'.length - 1;
    const [ending, past] = await Promise.all([at(room), at(room + 1)]);
    assert.deepEqual(ending.names, [A, B, C], 'a tag after the own text\'s last code point');
    assert.ok(ending.user.startsWith(`PAGE:\nAnn Bob ${ESCAPE}[AMOUNT]\n${'x'.repeat(room)}Cyd\n\nNAMES:`));
    assert.deepEqual(past.names, [A, B], 'one code point past: read to it, the tag left out');
    // A Tier 3 value's type the own text's end crosses ends it before the type, never split.
    const [crossed] = await askedIn([`${head}${'x'.repeat(room - 1)}${amount}${tag(C)}`], [forms]);
    assert.ok(crossed!.user.startsWith(`PAGE:\nAnn Bob ${ESCAPE}[AMOUNT]${'x'.repeat(room - 1)}\n\nNAMES:`) && crossed!.names.length === 2, 'the type left out whole');
    // Names alone after own text, each new: a name takes its least room twice, the text's and the list's, and its line; the first it
    // cannot take ends the window, though one least room and its line are left.
    const fits = (pad: number) => {
        let left = MAX_CHARS - 'PAGE:\n\n\nNAMES:\n\n\nJSON:'.length - pad;
        let most = 0;
        for (let line = 3; left >= 2 * LEAST_ROOM + line; line = String(most + 1).length + 3) {
            left -= 2 * LEAST_ROOM + line;
            most += 1;
        }
        return { most, short: left >= LEAST_ROOM + String(most + 1).length + 3 };
    };
    let pad = 0;
    while (!fits(pad).short) pad += 1;
    const { most } = fits(pad);
    const crowd = ids(most + 1, 0x100);
    const [q] = await askedIn([`${'x'.repeat(pad)}${crowd.map((id) => tag(id)).join('')}`], [crowd.map((id, k) => [id, `P${k}`] as const)]);
    assert.deepEqual(q!.names, crowd.slice(0, most), `${most} names after ${pad} units of own text`);
});

test('@lesson a window\'s page of clear text and its names as long, in the frame, the list\'s numbers aside, set the long question\'s length: a question one code point past it is long, counted in code points', () => {
    // @lesson -- red with the frame or the list left out of the length, a question at it read as long, or its units counted: a question
    // within a window's page and names would wait for a slice's start, or a longer one be asked late in a slice.
    assert.equal(WINDOW_QUESTION_CODE_POINTS, 2 * PROPOSAL_CODE_POINTS + FRAME_UNITS);
    const of = (user: string): PageQuestion => ({ user, names: [] });
    assert.deepEqual([longQuestion(of('a'.repeat(WINDOW_QUESTION_CODE_POINTS))), longQuestion(of('a'.repeat(WINDOW_QUESTION_CODE_POINTS + 1)))], [false, true]);
    assert.equal(longQuestion(of('\u{1F600}'.repeat(WINDOW_QUESTION_CODE_POINTS))), false, 'code points, not units');
});

test('@lesson a reply\'s object is read from its first { to its last } in time linear in its length: braces that close nothing propose none', () => {
    // @lesson -- red with the object found by a pattern that reads from each opening brace to the reply's end: a reply of 200,000 opening
    // braces holds the step for minutes.
    assert.deepEqual(proposedPairs('{'.repeat(1_000), ['n1', 'n2']), []);
    assert.deepEqual(proposedPairs(`${'{'.repeat(1_000)}"groups": [[1, 2]]}`, ['n1', 'n2']), [], 'one object, not JSON');
    assertLinear('a reply of opening braces', (reply: string) => proposedPairs(reply, ['n1', 'n2']), (n) => '{'.repeat(n), 40_000, Infinity);
});

test('@lesson a pair\'s passages yield as its windows are read: a name in thousands of windows holds no loop for them all', () => {
    // @lesson -- red with the windows read in one go: a name of tens of thousands of mentions holds the step for each pair asked of it.
    const ev = (k: number): Evidence => ({ window: `w${k}`, digest: `w${k}`, words: new Set([`word${k % 7}`]), source: { document: `w${k}`, version: 1, write: NS, ordinals: [1] }, ...NOWHERE });
    const x: NodeView = { id: A, type: 'PERSON', shown: 'Alice', evidence: Array.from({ length: 3 * PACE_UNITS }, (_, k) => ev(k)), documents: new Set<string>(), forms: [], short: new Set<number>() };
    const y: NodeView = { id: B, type: 'PERSON', shown: 'Bob', evidence: [ev(0)], documents: new Set<string>(), forms: [], short: new Set<number>() };
    const work = passagesFor(x, y);
    let checkpoints = 0;
    for (let step = work.next(); step.done !== true; step = work.next()) checkpoints += 1;
    assert.ok(checkpoints >= 3, `${checkpoints} checkpoints for ${x.evidence.length} windows read three times`);
});

test('a reply\'s groups give their pairs, the first of a group with each other; a number outside the list, a non-integer or a repeat left out', () => {
    const names = ['n1', 'n2', 'n3', 'n4'];
    assert.deepEqual(proposedPairs('Sure: {"groups": [[1, 3, 3, 9], [2.5, 4], [4, 2]]} done', names), [['n1', 'n3'], ['n4', 'n2']]);
    assert.deepEqual(proposedPairs('no object', names), []);
    assert.deepEqual(proposedPairs('{"groups": 3}', names), []);
    assert.deepEqual(proposedPairs('{not json}', names), []);
});
