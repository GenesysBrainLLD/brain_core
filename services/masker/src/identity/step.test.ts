// The identity step on invented pages and a scripted judge: each rule of identity/step.ts on its own lesson -- the pairs the keys name read
// in both orders and scored by the lower, the classes published once the closure names nothing, a score reused only under its own key and
// only for a pair the state asks, a slice past its budget answering what it judged and the next one judging only what is left, the step
// yielding to questions before each pass, a runtime that moves mid-slice, the rows a step finds stale, the state its publication seals.
// Each stretch of its work yields, the pairs' order, each round's classes, the state's order and the stale rows' order among them, and
// the slice answers the same to the bit whether it yields at every checkpoint or at none. Two persons' full names with no word in common
// are never read by the judge, whatever names their pair, nor one class but through a link by hand, and the state keeps them read as not
// the same, as every such pair it reads under any types; a node is a person under the type the classes read it under, its initials read on
// the forms its pages write and, of a form past its cap, on its marks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CLASS_BOUNDS, classesWork, type ManualLink } from '../../../../packages/identity-classes/src/classes.ts';
import { PACE_UNITS, Units, paced } from '../../../../packages/identity-classes/src/paced.ts';
import { classesOf, settled, whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import type { IdentityStepAnswer, SealedRow, StepInput } from '../../../../packages/masker-wire/src/index.ts';
import type { NameType } from '../entities.ts';
import { JudgeRefused, type JudgePort } from '../judge/port.ts';
import { JUDGE_DOUBLE_IDENTITY, judgeDouble, type JudgeDoubleCall } from '../judge/testing/judgeDouble.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { fullNamesApartWork, type VetoName } from '../tags/vetoes.ts';
import { judgeMac, openArchive, sealArchive, sealArchivePaced } from './archives.ts';
import { definedPairs, definitionsOf } from './documents.ts';
import { CANDIDATE_BOUNDS, candidatesOf, keysOf, pairKey } from './keys.ts';
import { publishedNames, shapeWork } from './names.ts';
import { nodeViews, passagesFor, type NodeView } from './nodes.ts';
import { PACE_MENTIONS, PACE_PLACED, YIELD_MS } from './pace.ts';
import type { RebuiltPage } from './pages.ts';
import { CLOSURE_ROUNDS, JudgeRuntimeMoved, STATE_KEY, identityStep, type ProposalRow, type StepCall, type StepState } from './step.ts';
import { PROPOSAL_QUESTION_UNITS, longQuestion } from './proposals.ts';
import { shortFormsWork } from './shortForms.ts';

const ID = { alice: 'a1'.repeat(8), walker: 'b2'.repeat(8), carol: 'c3'.repeat(8), dana: 'd4'.repeat(8), acme: 'e5'.repeat(8) } as const;
const DOC = (n: number) => `doc_${String(n).repeat(32).slice(0, 32)}`;
const WRITE = (n: number) => String(n).repeat(16).slice(0, 16);
const random = (n: number) => new Uint8Array(n).fill(7);

type Part = string | { readonly id: string; readonly form: string; readonly detected?: NameType; readonly short?: readonly number[] };

/** A page of one passage, its names standing where the parts say, a name's marks the places a part gives. */
function page(document: string, write: string, parts: readonly Part[]): RebuiltPage {
    let text = '';
    const mentions: Array<RebuiltPage['mentions'][number]> = [];
    const surfaces = new Map<string, string[]>();
    const short = new Map<string, Set<number>>();
    for (const p of parts) {
        if (typeof p === 'string') { text += p; continue; }
        const start = text.length;
        text += p.form;
        mentions.push({ id: p.id, document, page: 1, start, end: text.length, surface: p.form, detected: p.detected ?? 'PERSON' });
        surfaces.set(p.id, [...new Set([...(surfaces.get(p.id) ?? []), p.form])]);
        if (p.short !== undefined) short.set(p.id, new Set([...(short.get(p.id) ?? []), ...p.short]));
    }
    return { document, version: 1, page: 1, write, text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions, surfaces, short,
        proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
}

const CANONICALS = new Map<string, string>([[ID.alice, 'alice walker'], [ID.walker, 'walker'], [ID.carol, 'carol walker'], [ID.dana, 'dana smith'], [ID.acme, 'acme ltd']]);

function callOf(pages: readonly RebuiltPage[], more: Partial<StepCall> = {}): StepCall {
    return {
        workspace: 'prj_test', keys: TEST_KEYS, pages, pagesUnread: 0,
        present: {
            documents: new Set(pages.map((p) => `${p.document}@${p.version}`)), writes: new Set(pages.map((p) => p.write)),
            passages: new Set(pages.flatMap((p) => p.passages.map((q) => `${p.document}@${p.version}#${q.ordinal}`))),
        },
        canonicals: CANONICALS, types: new Map(), inputs: [], index: [], judgments: [], proposals: [], budgetMs: 1e9, generation: 1, ...more,
    };
}

/** Two documents: Alice Walker and, later, Walker alone; Carol Walker apart; Dana Smith of no key in common. */
const PAGES = [
    page(DOC(1), WRITE(1), ['The minutes record that ', { id: ID.alice, form: 'Alice Walker' }, ' chaired the meeting with ', { id: ID.dana, form: 'Dana Smith' }, '.']),
    page(DOC(2), WRITE(2), ['In the second session ', { id: ID.walker, form: 'Walker' }, ' spoke again, then ', { id: ID.carol, form: 'Carol Walker' }, '.']),
];

/** One entity's names score high together, any other pair low: the judge the lessons script. */
const same = (text: string) => {
    const names = [...text.matchAll(/^Name [12]: (.*)$/gmu)].map((m) => m[1]);
    return names.includes('Alice Walker') && names.includes('Walker') ? 0.9 : 0.1;
};

function deps(judge = judgeDouble({ score: same }), clock = { t: 0, step: 0 }) {
    let yields = 0;
    return {
        judge, yields: () => yields,
        step: { judge, random, clock: () => (clock.t += clock.step), yieldToQuestions: async () => { yields += 1; } },
    };
}

const signal = () => new AbortController().signal;

/** The paces a published state's seal takes alone, in the pieces the step seals it in (archives.ts). */
async function sealPaces(state: string): Promise<number> {
    let paces = 0;
    const opened = openArchive(TEST_KEYS, 'prj_test', 'state', STATE_KEY(TEST_KEYS), state);
    await sealArchivePaced(TEST_KEYS, random, 'prj_test', 'state', STATE_KEY(TEST_KEYS), opened, async () => { paces += 1; });
    return paces;
}

/** The paces of a merge sort of `n` items: each pass places every item once, ceil(log2 n) passes, a pace every PACE_PLACED placed. */
const sortPaces = (n: number) => (n < 2 ? 0 : Math.floor((n * Math.ceil(Math.log2(n))) / PACE_PLACED));

/** The state a slice's publication seals, opened. */
const stateOf = (out: IdentityStepAnswer) => openArchive(TEST_KEYS, 'prj_test', 'state', STATE_KEY(TEST_KEYS), out.publication!.state) as StepState;

/** The paces of the passages a state's pairs show, each pair's both ways read alone as the step reads them: no pair of it is apart. */
function passagePaces(views: ReadonlyMap<string, NodeView>, state: StepState): number {
    let paces = 0;
    for (const [a, b] of state.scores) {
        for (const [n, other] of [[a, b], [b, a]] as const) {
            const work = passagesFor(views.get(n)!, views.get(other)!);
            while (work.next().done !== true) paces += 1;
        }
    }
    return paces;
}

/** The paces of a round's classes alone: the types of a slice's state and those its call named, the state's scores or a round's, its links. */
async function classesPaces(state: StepState, named: ReadonlyMap<string, string> = new Map(), scores = state.scores, links: readonly ManualLink[] = []): Promise<number> {
    let paces = 0;
    const input = { types: new Map([...named, ...state.types]), scores: scores.map(([a, b, score]) => ({ a, b, score })), vetoes: [], links, apart: state.apart };
    await paced(classesWork(input, { ...CLASS_BOUNDS, threshold: state.threshold }), async () => { paces += 1; });
    return paces;
}

/** The paces of the nodes' ranks as the step reads them: one every PACE_MENTIONS windows, a node's name one more, within a node too. */
function rankPaces(views: ReadonlyMap<string, { readonly evidence: readonly unknown[] }>): number {
    let [paces, windows] = [0, 0];
    for (const v of views.values()) for (let k = 0; k <= v.evidence.length; k++) if (++windows >= PACE_MENTIONS) [paces, windows] = [paces + 1, 0];
    return paces;
}

/**
 * The paces of what a slice reads of its pages for the keys, the definitions and the short forms, each part alone -- each node's shape, the
 * definitions and their pairs, the short forms and, each round, the pairs they hold apart --, and where it publishes, of the state's shapes
 * and the keys' nodes read and of the keys (names.ts).
 */
async function keyedPaces(pages: readonly RebuiltPage[], canonicals: ReadonlyMap<string, string>, out: IdentityStepAnswer): Promise<number> {
    let paces = 0;
    const count = async () => { paces += 1; };
    const views = await nodeViews(pages);
    const shapes = new Map<string, number>();
    const units = new Units();
    for (const v of views.values()) {
        const canonical = canonicals.get(v.id);
        if (canonical !== undefined) shapes.set(v.id, await paced(shapeWork(canonical, v.type, v.forms, units), count));
        if (units.spent(1)) paces += 1;
    }
    const definitions = await definitionsOf(pages, views, canonicals, (node) => shapes.get(node) === 1, count);
    await definedPairs(definitions, count);
    if (out.publication === null) return paces;
    const state = stateOf(out);
    await paced(shortFormsWork(views, canonicals, state.scores.filter(([, , score]) => score > state.threshold).map(([a, b]) => [a, b] as const)), count);
    const roots = new Map(out.publication.links.map((l) => [l.id, l.root]));
    await publishedNames(TEST_KEYS, 1, [...views.values()].map((v) => ({ id: v.id, type: v.type, shape: shapes.get(v.id) ?? 0 })), canonicals,
        (id) => roots.get(id) ?? id, count);
    return paces + 2 * Math.floor(views.size / PACE_UNITS);
}

/** The paces of the views, of the nodes' ranks and of the candidates of `pages`, each alone. */
async function alonePaces(pages: readonly RebuiltPage[], canonicals: ReadonlyMap<string, string>): Promise<{ views: number; candidates: number }> {
    let [views, candidates] = [0, 0];
    const alone = await nodeViews(pages, async () => { views += 1; });
    await candidatesOf([...alone.values()].map((v) => ({ id: v.id, type: v.type, keys: whole(keysOf(TEST_KEYS, canonicals.get(v.id)!)), documents: v.documents, rank: v.shown })),
        async () => { candidates += 1; });
    return { views: views + rankPaces(alone), candidates };
}

const SYLLABLES = ['ka', 'lo', 'mi', 'ne', 'ru', 'ta', 'vo', 'zi'];

/** A given name of its own for each `i` under 512, of three syllables. */
const given = (i: number) => `${SYLLABLES[i % 8]![0]!.toUpperCase()}${SYLLABLES[i % 8]!.slice(1)}${SYLLABLES[Math.floor(i / 8) % 8]!}${SYLLABLES[Math.floor(i / 64) % 8]!}`;

/** Persons of the surnames, `per` of each, every one named alone on a page of its own, with their canonicals. */
function surnamed(surnames: readonly string[], per: number): { readonly pages: RebuiltPage[]; readonly canonicals: Map<string, string> } {
    const names = surnames.flatMap((surname, k) => Array.from({ length: per }, (_, i) => `${given(k * per + i)} ${surname}`));
    const ids = names.map((_, i) => (i + 1).toString(16).padStart(16, '0'));
    const pages = names.map((name, i) => page(`doc_${String(i).padStart(32, '0')}`, WRITE(1), ['The report names ', { id: ids[i]!, form: name }, ' once.']));
    return { pages, canonicals: new Map(names.map((name, i) => [ids[i]!, name.toLowerCase()])) };
}

test('the pairs the keys name are read in both orders and scored by the lower: the names one entity join, the others stay apart', async () => {
    const d = deps();
    const out = await identityStep(callOf(PAGES), d.step, signal());
    const asked = d.judge.calls.filter((c) => c.kind === 'score');
    assert.equal(asked.length % 2, 0, 'two readings a pair');
    const firsts = asked.map((c) => (c.kind === 'score' ? /^Name 1: (.*)$/mu.exec(c.text)?.[1] : null));
    assert.ok(firsts.includes('Alice Walker') && firsts.includes('Walker'), 'each name read first once');
    assert.ok(!asked.some((c) => c.kind === 'score' && /^Name [12]: Dana Smith$/mu.test(c.text)), 'a name that shares no key with another is never read');
    assert.deepEqual(out.publication?.links, [{ id: ID.walker, root: ID.alice }]);
    assert.equal(out.counts.passes, d.judge.calls.filter((c) => c.kind !== 'identity').length, 'a pass a call of the model, a page\'s proposals among them');
});

test('@lesson each name of a reading is shown with its own passages: the windows of its mentions, never the other name\'s', async () => {
    // @lesson -- red with a pair's passages each given to the other name: the judge reads each name beside the other's windows.
    const d = deps();
    await identityStep(callOf(PAGES), d.step, signal());
    const texts = d.judge.calls.flatMap((c) => (c.kind === 'score' ? [c.text] : []));
    assert.ok(texts.length > 0, 'the control: a pair read');
    for (const text of texts) {
        for (const [, k, name] of text.matchAll(/^Name ([12]): (.*)$/gmu)) {
            const passages = [...text.matchAll(new RegExp(`^Passage ${k}[ab]: (.*)$`, 'gmu'))].map((m) => m[1]!);
            assert.ok(passages.length > 0 && passages.every((w) => w.includes(`«${name}»`)), `${name}: ${passages.join(' | ')}`);
        }
    }
});

// @lesson -- red with a pair of one name in two writings read as any other alone (step.ts, judged): the judge keeps `S.r.l.` and `SRL`, or a company
// with its legal form and without, apart where the two texts tie nothing; red with what is told of one pair told of another; red with a pair read
// with what is told of it alone, or first: a word that is no legal form then parts two names that the judge would have joined, or a score that
// what is told has raised takes from a third name the class it was in (classes.ts, the bridges); red with the last score kept: a pair of which
// the judge was unsure leaves the administrator's list (calls/identityList.ts).
test('@lesson a pair that the judge does not join is read again, both ways, with what alone parts its two names, by their canonicals: what is told parts none, and a pair joined without it keeps its score', async () => {
    const [spaced, joined, bare, one, other] = [ID.alice, ID.walker, ID.carol, ID.dana, ID.acme];
    const names: ReadonlyArray<readonly [string, string, string]> = [[spaced, 'Varnholt S.r.l.', 'varnholt s r l'], [joined, 'VARNHOLT SRL', 'varnholt srl'], [bare, 'Varnholt', 'varnholt']];
    const pages = [...names.map(([id, form], i) => page(DOC(i + 1), WRITE(1), ['The lease of ', { id, form, detected: 'ORGANIZATION' }, ' ends in May.'])),
        page(DOC(4), WRITE(1), [{ id: one, form: 'Quay Nine' }, ' and ', { id: other, form: 'Quay-Nine' }, ' are listed.'])];
    const canonicals = new Map([...names.map(([id, , canonical]) => [id, canonical] as const), [one, 'quay nine'], [other, 'quaynine']]);
    const TOLD = /^The two names differ only in (.*?),/mu;
    const judgedBy = async (score: (told: boolean) => number) => {
        const d = deps(judgeDouble({ score: (user) => score(TOLD.test(user)), reply: () => '{"groups": [[1, 2]]}' }));
        const a = await identityStep(callOf(pages, { canonicals }), d.step, signal());
        const asked = d.judge.calls.flatMap((c) => (c.kind !== 'score' ? [] : [[...[...c.text.matchAll(/^Name [12]: (.*)$/gmu)].map((m) => m[1]!), TOLD.exec(c.text)?.[1] ?? '']]));
        const { scores } = stateOf(a);
        return { asked: asked.toSorted(), roots: new Map(a.publication!.links.map((l) => [l.id, l.root])), kept: [...new Set(scores.map(([, , score]) => score))] };
    };
    const both = (a: string, b: string, parts: string) => [[a, b, parts], [b, a, parts]];
    const told = [...both('Varnholt S.r.l.', 'VARNHOLT SRL', 'capitals'), ...both('Varnholt S.r.l.', 'Varnholt', '«s r l»'), ...both('VARNHOLT SRL', 'Varnholt', '«srl»')];
    const plain = [...told.map(([a, b]) => [a!, b!, '']), ...both('Quay Nine', 'Quay-Nine', '')];
    const root = [spaced, joined, bare].sort()[0]!;
    const one3 = [spaced, joined, bare].filter((id) => id !== root).map((id) => [id, root]).toSorted();
    const by = async (score: (told: boolean) => number) => { const { asked, roots, kept } = await judgedBy(score); return [asked, [...roots].filter(([id]) => names.some(([n]) => n === id)).toSorted(), kept.toSorted()]; };
    assert.deepEqual(await by((t) => (t ? 0.1 : 0.4)), [[...told, ...plain].toSorted(), [], [0.4]], 'joined neither way: asked both, two classes, and the better score kept');
    assert.deepEqual(await by((t) => (t ? 0.9 : 0.1)), [[...told, ...plain].toSorted(), one3, [0.1, 0.9]], 'joined by what is told');
    assert.deepEqual(await by((t) => (t ? 0.9 : 0.6)), [plain.toSorted(), one3, [0.6]], 'joined as any other pair: told of nothing, its score its own');
});

test('the lower of the two readings scores a pair: one reading under the threshold keeps them apart', async () => {
    const d = deps(judgeDouble({ score: (text) => (/^Name 1: Alice Walker$/mu.test(text) && /^Name 2: Walker$/mu.test(text) ? 0.9 : same(text) === 0.9 ? 0.4 : 0.1) }));
    const out = await identityStep(callOf(PAGES), d.step, signal());
    assert.deepEqual(out.publication?.links, []);
});

test('a score is reused only under its own key: a slice over the rows of the one before asks the model nothing and publishes the same', async () => {
    const first = await identityStep(callOf(PAGES), deps().step, signal());
    const d = deps();
    const again = await identityStep(callOf(PAGES, { judgments: first.judgments, proposals: first.proposals, index: first.keys }), d.step, signal());
    assert.equal(d.judge.calls.filter((c) => c.kind !== 'identity').length, 0);
    assert.deepEqual(again.publication?.links, first.publication?.links);
    assert.equal(again.judgments.length + again.proposals.length + again.keys.length, 0, 'no row more');
    assert.equal(again.counts.cached, first.counts.passes);
});

test('a row of another runtime is never read: each prompt asked of the model again, and every row of that runtime stale once done', async () => {
    const first = await identityStep(callOf(PAGES), deps().step, signal());
    const real = judgeDouble({ score: same });
    const other = { ...JUDGE_DOUBLE_IDENTITY, fingerprint: 'e'.repeat(64) };
    const moved: JudgePort = {
        identity: async () => other,
        score: async (text, s) => ({ ...(await real.score(text, s)), fingerprint: other.fingerprint }),
        propose: async (text, s) => ({ ...(await real.propose(text, s)), fingerprint: other.fingerprint }),
    };
    const out = await identityStep(callOf(PAGES, { judgments: first.judgments, proposals: first.proposals, index: first.keys }), { ...deps().step, judge: moved }, signal());
    assert.deepEqual([out.counts.cached, out.counts.passes], [0, first.counts.passes], 'none of its rows read, every prompt asked again');
    assert.deepEqual([out.stale.judgments, out.stale.proposals], [first.judgments.map((r) => r.key).sort(), first.proposals.map((r) => r.key).sort()]);
    assert.deepEqual(out.publication?.links, first.publication?.links);
});

test('a row of the cache keyed as a reading of a pair the state does not ask changes nothing: the cache is memory, the state the state\'s own', async () => {
    const base = await identityStep(callOf(PAGES), deps().step, signal());
    // Dana and Alice share no key: a row that says they are one, under the key their reading would have, is never read.
    const user = 'Name 1: Alice Walker\nPassage 1a: x\nName 2: Dana Smith\nPassage 2a: y\nSame entity? Answer A or B.';
    const key = judgeMac(TEST_KEYS, 'judgment', JUDGE_DOUBLE_IDENTITY.fingerprint, JUDGE_DOUBLE_IDENTITY.instructions.judge, user);
    const planted: SealedRow = { key, sealed: sealArchive(TEST_KEYS, random, 'prj_test', 'judgment', key, { a: ID.alice, b: ID.dana, score: 1, runtime: JUDGE_DOUBLE_IDENTITY.fingerprint, sources: [] }) };
    const out = await identityStep(callOf(PAGES, { judgments: [...base.judgments, planted] }), deps().step, signal());
    assert.deepEqual(out.publication?.links, base.publication?.links);
});

test('past its budget a slice answers what it judged and publishes nothing; the next judges only what is left, and both publish what one would', async () => {
    const whole = await identityStep(callOf(PAGES), deps().step, signal());
    // Each pass 10 ms: the two pages' proposals, then one pair's two readings, and the budget is spent.
    const clock = { t: 0, step: 10 };
    const first = await identityStep(callOf(PAGES, { budgetMs: 35 }), deps(judgeDouble({ score: same }), clock).step, signal());
    assert.equal(first.publication, null);
    assert.ok(first.judgments.length >= 1 && first.judgments.length < whole.judgments.length);
    const d = deps();
    const rest = await identityStep(callOf(PAGES, { judgments: first.judgments, proposals: first.proposals, index: first.keys }), d.step, signal());
    assert.equal(rest.counts.passes, whole.counts.passes - first.counts.passes, 'nothing judged twice');
    assert.deepEqual(rest.publication?.links, whole.publication?.links);
});

test('the step yields to the questions before each pass of the model, and every YIELD_MS of its other work, its cache\'s readings among it', async () => {
    // @lesson -- a slice whose readings are all cached makes no pass: without these yields its work is one stretch no question cuts.
    const d = deps();
    const out = await identityStep(callOf(PAGES), d.step, signal());
    assert.equal(d.yields(), out.counts.passes, 'no time spent but the passes\'');
    const again = deps(undefined, { t: 0, step: YIELD_MS });
    const cached = await identityStep(callOf(PAGES, { judgments: out.judgments, proposals: out.proposals, index: out.keys }), again.step, signal());
    assert.equal(cached.counts.passes, 0);
    assert.ok(again.yields() >= cached.counts.cached, `yields ${again.yields()} for ${cached.counts.cached} readings of the cache`);
});

test('the persons\' veto is paced as the step\'s other work: a long comparison yields within it, a checkpoint every PACE_UNITS of its collations', async () => {
    // @lesson -- red with the comparison run whole: two names of 338 distinct words each, at a canonical's bound, are one stretch of some
    // twenty milliseconds that no question cuts.
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const two = Array.from({ length: 676 }, (_, i) => `${letters[Math.floor(i / 26)]}${letters[i % 26]}`);
    const [a, b] = [two.slice(0, 338).join(' '), two.slice(338).join(' ')];
    const pages = [page(DOC(1), WRITE(1), ['Present: ', { id: ID.alice, form: a }, '; ', { id: ID.carol, form: b }, '.'])];
    const d = deps(judgeDouble({ score: () => 0.99, reply: () => '{"groups": [[1, 2]]}' }), { t: 0, step: YIELD_MS });
    const out = await identityStep(callOf(pages, { canonicals: new Map([[ID.alice, a], [ID.carol, b]]) }), d.step, signal());
    assert.equal(out.counts.proposed, 0, 'the page\'s one pair read apart, no pair open: no proposal asked');
    let checkpoints = 0;
    const work = fullNamesApartWork(a, b, new Units());
    while (work.next().done !== true) checkpoints += 1;
    assert.ok(checkpoints > 400 && d.yields() >= checkpoints, `${d.yields()} yields for the comparison's ${checkpoints} checkpoints`);
});

test('each of the step\'s paces yields: a slice of its cache yields at each archive row it opens, each node\'s keys, each page, each reading, each row checked and each piece of its state\'s seal', async () => {
    // @lesson -- a pace taken out leaves its part of the slice one stretch no question cuts; with a clock that passes YIELD_MS at each of
    // its readings every pace yields, so that the yields count each part's.
    const out = await identityStep(callOf(PAGES), deps().step, signal());
    const warm = deps(undefined, { t: 0, step: YIELD_MS });
    const call = callOf(PAGES, { judgments: out.judgments, proposals: out.proposals, index: out.keys });
    const cached = await identityStep(call, warm.step, signal());
    assert.equal(cached.counts.passes, 0);
    const opened = call.index.length + call.judgments.length + call.proposals.length;
    const readings = cached.counts.cached - cached.counts.proposed;
    const checked = call.judgments.length + call.proposals.length;
    // The orders and the classes of two pages count fewer units than one of their paces takes: none of them yields here.
    assert.deepEqual([warm.yields(), cached.counts.nodes, cached.counts.pages, readings], [opened + cached.counts.nodes + cached.counts.pages + readings + checked
        + await keyedPaces(PAGES, CANONICALS, cached) + await sealPaces(cached.publication!.state), 4, 2, 6]);
});

test('a node\'s rank among its partners is its text\'s: past a key\'s cap the step asks the same readings whatever ids a store gives the names', async () => {
    // @lesson -- a rank of the ids, a store's own, or of the shown name alone, which two persons of one name share, keeps other partners past
    // a cap in two stores of the same documents, other prompts asked: every two names here share the same keys, so that the rank alone
    // orders a name's partners, and the two of one name are each later name's twelfth.
    const syllables = ['ka', 'lo', 'mi', 'ne', 'ru', 'ta', 'vo', 'zi'];
    const names = Array.from({ length: CANDIDATE_BOUNDS.surnameNames + 20 }, (_, i) => `Ka${syllables[i % 8]!}${syllables[Math.floor(i / 8) % 8]!} Reed`);
    const people = [...names, [...names].sort()[11]!];
    const asked = async (idOf: (i: number) => string) => {
        const texts = new Set<string>();
        const judge = judgeDouble({ score: (text) => { texts.add(text); return 0.1; } });
        const pages = people.map((name, i) => page(`doc_${String(i).padStart(32, '0')}`, WRITE(1), i === names.length
            ? ['The minutes name ', { id: idOf(i), form: name }, ' twice.'] : ['The report names ', { id: idOf(i), form: name }, ' once.']));
        const canonicals = new Map(people.map((name, i) => [idOf(i), name.toLowerCase()]));
        await identityStep(callOf(pages, { canonicals }), deps(judge).step, signal());
        return [...texts].sort();
    };
    const up = await asked((i) => (i + 1).toString(16).padStart(16, '0'));
    assert.ok(up.length > 0 && up.length < people.length * (people.length - 1), `${up.length} readings: the cap keeps some partners, never all`);
    assert.deepEqual(await asked((i) => (people.length - i).toString(16).padStart(16, '0')), up, 'the same readings under ids in the other order');
});

test('the step paces its views, its nodes\' ranks and its candidates as they pace alone: a page past PACE_MENTIONS mentions, a name in more windows than it and a surname past its cap yield in a slice', async () => {
    // @lesson -- a step that hands its views or its candidates no pace holds the loop for their whole work, which grows with the project's
    // mentions and names; a node's rank paced only between nodes holds it for one node's windows, 48 ms at a million on the Mac mini.
    const syllables = ['ka', 'lo', 'mi', 'ne', 'ru', 'ta', 'vo', 'zi'];
    const names = Array.from({ length: CANDIDATE_BOUNDS.surnameNames + 20 }, (_, i) => `${syllables[i % 8]![0]!.toUpperCase()}${syllables[i % 8]!.slice(1)}${syllables[Math.floor(i / 8) % 8]!} Reed`);
    const ids = names.map((_, i) => (i + 1).toString(16).padStart(16, '0'));
    const pages = names.map((name, i) => page(`doc_${String(i).padStart(32, '0')}`, WRITE(1),
        Array.from({ length: 10 }, (_, k) => [{ id: ids[i]!, form: name }, ` signed page ${k} of the report. `]).flat()));
    pages.push(page(`doc_${'f'.repeat(32)}`, WRITE(1), Array.from({ length: 3 * PACE_MENTIONS }, (_, k) => [{ id: ids[0]!, form: names[0]! }, ` signed annex line ${k}. `]).flat()));
    const canonicals = new Map(names.map((name, i) => [ids[i]!, name.toLowerCase()]));
    const out = await identityStep(callOf(pages, { canonicals }), deps(judgeDouble({ score: () => 0.1 })).step, signal());
    const warm = deps(undefined, { t: 0, step: YIELD_MS });
    const call = callOf(pages, { canonicals, judgments: out.judgments, proposals: out.proposals, index: out.keys });
    const cached = await identityStep(call, warm.step, signal());
    let views = 0;
    let candidates = 0;
    const alone = await nodeViews(pages, async () => { views += 1; });
    await candidatesOf([...alone.values()].map((v) => ({ id: v.id, type: v.type, keys: whole(keysOf(TEST_KEYS, canonicals.get(v.id)!)), documents: v.documents, rank: v.shown })),
        async () => { candidates += 1; });
    const opened = call.index.length + call.judgments.length + call.proposals.length;
    const readings = cached.counts.cached - cached.counts.proposed;
    const checked = call.judgments.length + call.proposals.length;
    assert.ok(views >= 2 && candidates >= 2, `the views pace ${views} times alone, the candidates ${candidates}`);
    assert.ok(Math.max(...[...alone.values()].map((v) => v.evidence.length)) > 2 * PACE_MENTIONS, 'the control: a node in more windows than two paces');
    // The pairs' order and the state's pace as a merge sort of them does, the round's classes as their work does alone, the seal as it does.
    const ordered = sortPaces(cached.counts.pairs) + await classesPaces(stateOf(cached)) + sortPaces(stateOf(cached).scores.length);
    assert.equal(warm.yields(), opened + cached.counts.nodes + cached.counts.pages + readings + checked + views + rankPaces(alone) + candidates + ordered
        + passagePaces(alone, stateOf(cached)) + await keyedPaces(pages, canonicals, cached) + await sealPaces(cached.publication!.state));
});

test('a yield to the questions is a turn of the event loop: what came meanwhile, a question\'s request read among it, runs before the work goes on', async () => {
    const d = deps(undefined, { t: 0, step: YIELD_MS });
    let ran = 0;
    let before = -1;
    setImmediate(() => { ran += 1; });
    const out = await identityStep(callOf(PAGES), { ...d.step, yieldToQuestions: async () => { if (before < 0) before = ran; } }, signal());
    assert.ok(out.counts.passes > 0);
    assert.equal(before, 1, 'the macrotask queued before the step ran before its first yield to the questions');
});

test('a slice whose signal aborts ends at its next pace: no pass of the model and no yield after it, and nothing answered', async () => {
    // @lesson -- an abort is no budget's end: read as one, the slice asks the model no more yet works on to its end on her opened pages,
    // 2.4 s at 20,000 names after her erasure aborted it.
    const ended = new AbortController();
    const inner = judgeDouble({ score: same });
    const after = { passes: 0, yields: 0 };
    const counted: typeof inner = {
        ...inner,
        score: async (text, s) => { if (ended.signal.aborted) after.passes += 1; return inner.score(text, s); },
        propose: async (text, s) => { if (ended.signal.aborted) after.passes += 1; return inner.propose(text, s); },
    };
    const d = deps(counted, { t: 0, step: YIELD_MS });
    let yields = 0;
    const abortAt = async () => { if (ended.signal.aborted) after.yields += 1; else if (++yields === 3) ended.abort(); };
    await assert.rejects(identityStep(callOf(PAGES), { ...d.step, yieldToQuestions: abortAt }, ended.signal), (error: unknown) => error instanceof Error && error.name === 'AbortError');
    assert.deepEqual(after, { passes: 0, yields: 0 });
    const whole = deps(counted, { t: 0, step: YIELD_MS });
    assert.ok((await identityStep(callOf(PAGES), whole.step, signal())).counts.passes > 0 && whole.yields() > 3, 'the control: unaborted, it yields on and asks the model');
});

test('a slice that waits for the questions past its budget from its start answers what it judged, its rows kept and nothing published', async () => {
    const d = deps();
    let asked = 0;
    // Quiet before the first pass; then a question that holds its turn past the slice's bound, a bound past answered at once.
    const held = (bound: AbortSignal) => (asked++ === 0 || bound.aborted ? Promise.resolve()
        : new Promise<void>((resolve) => { bound.addEventListener('abort', () => resolve(), { once: true }); }));
    const out = await identityStep(callOf(PAGES, { budgetMs: 50 }), { ...d.step, yieldToQuestions: held }, signal());
    assert.deepEqual([out.publication, out.counts.passes, out.proposals.length + out.judgments.length], [null, 1, 1]);
});

test('a text the judge will not read is answered as read, its page proposing nothing and its pair not the same, and kept by no row: the next step asks it again', async () => {
    const refusing: JudgePort = {
        identity: judgeDouble().identity,
        score: async () => { throw new JudgeRefused(); },
        propose: async () => { throw new JudgeRefused(); },
    };
    const out = await identityStep(callOf(PAGES), { ...deps().step, judge: refusing }, signal())
        .catch((error: unknown) => assert.fail(`the refusal left the step: ${String(error)}`));
    assert.deepEqual(out.publication?.links, [], 'nothing linked');
    assert.deepEqual([out.judgments.length, out.proposals.length], [0, 0], 'no refusal kept');
    const again = await identityStep(callOf(PAGES, { judgments: out.judgments, proposals: out.proposals, index: out.keys }), { ...deps().step, judge: refusing }, signal());
    assert.equal(again.counts.passes, out.counts.passes, 'each asked again');
});

test('a slice past its budget from its start judges no more, however quiet the questions are once its time is gone', async () => {
    const d = deps(undefined, { t: 0, step: 10 });
    let asked = 0;
    // Quiet before the first pass; then the questions hold the turn past the slice's budget: its time from its start is gone, not its model's.
    // The yields of its other work, bound by the call's own signal, are answered at once.
    const call = signal();
    const late = (bound: AbortSignal) => (bound === call ? Promise.resolve() : asked++ === 1 ? new Promise<void>((resolve) => { setTimeout(resolve, 80); }) : Promise.resolve());
    const out = await identityStep(callOf(PAGES, { budgetMs: 50 }), { ...d.step, yieldToQuestions: late }, call);
    assert.deepEqual([out.publication, out.counts.passes], [null, 1]);
});

test('a judge that answers under another fingerprint ends the slice, none of its rows answered', async () => {
    const real = judgeDouble({ score: same });
    const moved = { ...real, score: async (text: string, s: AbortSignal) => ({ ...(await real.score(text, s)), fingerprint: 'f'.repeat(64) }) };
    await assert.rejects(identityStep(callOf(PAGES), { ...deps().step, judge: moved }, signal()), JudgeRuntimeMoved);
});

test('the closure\'s pairs are judged until it names none: a name accepted with two others reads them together, and is a bridge where they part', async () => {
    // Alice Walker and Walker share keys; Walker and Dana only a page's proposal; Alice Walker and Dana nothing, until the closure asks.
    const pages = [
        page(DOC(1), WRITE(1), ['The chair, ', { id: ID.alice, form: 'Alice Walker' }, ', opened the meeting.']),
        page(DOC(2), WRITE(2), ['Later ', { id: ID.walker, form: 'Walker' }, ' and ', { id: ID.dana, form: 'Dana' }, ' signed.']),
    ];
    const one = (text: string, x: string, y: string) => new RegExp(`^Name 1: ${x}$`, 'mu').test(text) && new RegExp(`^Name 2: ${y}$`, 'mu').test(text);
    const score = (text: string) => ([['Alice Walker', 'Walker'], ['Walker', 'Dana']].some(([x, y]) => one(text, x!, y!) || one(text, y!, x!)) ? 0.9 : 0.1);
    const d = deps(judgeDouble({ score, reply: (text) => (text.includes('Dana') ? '{"groups": [[1, 2]]}' : '{"groups": []}') }));
    const out = await identityStep(callOf(pages, { canonicals: new Map([...CANONICALS, [ID.dana, 'dana']]) }), d.step, signal());
    assert.ok(d.judge.calls.some((c) => c.kind === 'score' && one(c.text, 'Alice Walker', 'Dana')), 'the closure\'s pair read');
    assert.ok(out.counts.closure >= 1 && out.counts.rounds >= 2);
    // Read apart, the two are incompatible: Walker, accepted with both, chooses neither by a margin it does not have.
    assert.deepEqual(out.publication?.links, []);
});

test('once done, the rows of another runtime and those naming a document no longer present are stale; a row that does not open is too', async () => {
    const first = await identityStep(callOf(PAGES), deps().step, signal());
    const only = [PAGES[0]!];
    const corrupt: SealedRow = { key: '0'.repeat(64), sealed: first.judgments[0]!.sealed };
    const out = await identityStep(callOf(only, { judgments: [...first.judgments, corrupt], index: first.keys }), deps().step, signal());
    assert.ok(out.stale.judgments.includes(corrupt.key), 'a row that does not open');
    const gone = first.judgments.filter((r) => {
        const row = openArchive(TEST_KEYS, 'prj_test', 'judgment', r.key, r.sealed) as { sources: Array<{ document: string }> };
        return row.sources.some((s) => s.document === DOC(2));
    }).map((r) => r.key);
    assert.ok(gone.length > 0 && gone.every((k) => out.stale.judgments.includes(k)), 'each row whose window came from the document gone');
    assert.ok(out.stale.keys.length >= 2, 'the nodes of the document gone leave the index');
});

test('@lesson the state a publication seals opens to the threshold, each node\'s detected type, each pair\'s score, the pairs apart, the shapes and the short forms, nothing else; a judgment\'s row to its pair, score, runtime and sources', async () => {
    // @lesson -- red with a member no reader takes kept beside them -- the runtime, which the generation's row holds, the caps' counts, a
    // reading's probabilities and tokens: sealed and carried at every step for nothing.
    const out = await identityStep(callOf(PAGES), deps().step, signal());
    const state = openArchive(TEST_KEYS, 'prj_test', 'state', STATE_KEY(TEST_KEYS), out.publication!.state) as StepState;
    assert.deepEqual(Object.keys(state).sort(), ['apart', 'scores', 'shapes', 'shortForms', 'threshold', 'types']);
    const row = out.judgments[0]!;
    assert.deepEqual(Object.keys(openArchive(TEST_KEYS, 'prj_test', 'judgment', row.key, row.sealed) as object).sort(), ['a', 'b', 'runtime', 'score', 'sources']);
    assert.equal(state.threshold, JUDGE_DOUBLE_IDENTITY.threshold);
    assert.deepEqual(new Map(state.types).get(ID.alice), 'PERSON');
    assert.ok(state.scores.some(([a, b, s]) => a === ID.alice && b === ID.walker && s === 0.9));
});

test('a key past its cap is counted nowhere: the answer\'s counts, which the masker logs, hold none of it', async () => {
    const ids = Array.from({ length: 41 }, (_, k) => (k + 1).toString(16).padStart(16, '0'));
    const forms = ids.map((_, k) => `Person${String(k + 1).padStart(4, '0')} Wren`);
    const parts = ids.flatMap((id, k): Part[] => [{ id, form: forms[k]! }, '. ']);
    const canonicals = new Map(ids.map((id, k) => [id, forms[k]!.toLowerCase()]));
    const out = await identityStep(callOf([page(DOC(1), WRITE(1), parts)], { canonicals }), deps().step, signal());
    assert.ok(out.counts.candidates <= 41 * CANDIDATE_BOUNDS.partnersPastCap, `the control: the surname of 41 persons past its cap of 40, ${out.counts.candidates} candidates`);
    assert.deepEqual(Object.keys(out.counts).filter((k) => /truncat/iu.test(k)), [], 'no count of the caps in clear');
});

test('a page\'s proposal adds its pairs to those judged, and links nothing by itself', async () => {
    const pages = [page(DOC(1), WRITE(1), ['The company ', { id: ID.acme, form: 'Acme Ltd', detected: 'ORGANIZATION' }, ' met ', { id: ID.dana, form: 'Dana Smith' }, '.'])];
    const d = deps(judgeDouble({ score: () => 0.2, reply: () => '{"groups": [[1, 2]]}' }));
    const out = await identityStep(callOf(pages), d.step, signal());
    assert.equal(out.counts.proposed, 1);
    assert.ok(d.judge.calls.some((c) => c.kind === 'score' && c.text.includes('Acme Ltd') && c.text.includes('Dana Smith')), 'the proposed pair is read');
    assert.deepEqual(out.publication?.links, []);
});

test('@lesson two pages whose questions are the same and whose names are other nodes keep a row each, its own page\'s pairs; one of the same nodes reads the first\'s', async () => {
    // @lesson -- red with a row keyed by its question alone, or by its names unordered: the second page reads the first page's pairs, its
    // own never judged; with a row not read again in its slice, a page of the same question and nodes asks the proposer again.
    const [x1, x2, x3, y1, y2] = ['a5', 'b6', 'c7', 'd8', 'e9'].map((h) => h.repeat(8)) as [string, string, string, string, string];
    const board = (n: number, [a, b, c]: readonly string[]) => page(DOC(n), WRITE(n), ['The board of ', { id: a!, form: 'Tavi Works', detected: 'ORGANIZATION' },
        ' met ', { id: b!, form: 'Bolt Hall', detected: 'ORGANIZATION' }, ' and ', { id: c!, form: 'Orrin Vale', detected: 'ORGANIZATION' }, '.']);
    const canonicals = new Map([x1, y1, x2, y2, x3].map((id, k) => [id, ['tavi works', 'tavi works', 'bolt hall', 'bolt hall', 'orrin vale'][k]!] as const));
    const asked = async (second: readonly string[]) => {
        const d = deps(judgeDouble({ score: () => 0.2, reply: () => '{"groups": [[1, 3]]}' }));
        const out = await identityStep(callOf([board(1, [x1, x2, x3]), board(2, second)], { canonicals }), d.step, signal());
        const rows = out.proposals.map((r) => openArchive(TEST_KEYS, 'prj_test', 'proposal', r.key, r.sealed) as ProposalRow);
        const scored = stateOf(out).scores.map(([a, b]) => pairKey(a, b));
        return { calls: d.judge.calls.filter((c) => c.kind === 'propose').length, rows: rows.map((r) => [r.source.document, r.pairs]).sort(), scored };
    };
    const other = await asked([y1, y2, x3]);
    assert.deepEqual([other.calls, other.rows], [2, [[DOC(1), [[x1, x3]]], [DOC(2), [[y1, x3]]]]], 'two nodes of its own: asked, its own row');
    assert.ok(other.scored.includes(pairKey(y1, x3)), 'its own pair judged');
    const permuted = await asked([x1, x3, x2]);
    assert.deepEqual([permuted.calls, permuted.rows], [2, [[DOC(1), [[x1, x3]]], [DOC(2), [[x1, x2]]]]], 'its nodes in another order: its own row');
    const same = await asked([x1, x2, x3]);
    assert.deepEqual([same.calls, same.rows], [1, [[DOC(1), [[x1, x3]]]]], 'the same nodes in the same order: the first page\'s row, read');
});

/** Two persons' full names with no word in common, a third person's holding a word of each, and two organizations' of none. */
const LIST = { kalo: 'f1'.repeat(8), nevo: 'f2'.repeat(8), both: 'f3'.repeat(8), tavi: 'f4'.repeat(8), bolt: 'f5'.repeat(8) } as const;
const LISTED = new Map<string, string>([[LIST.kalo, 'kalo mine'], [LIST.nevo, 'nevo rumi'], [LIST.both, 'kalo rumi'], [LIST.tavi, 'tavi works'], [LIST.bolt, 'bolt hall']]);

/** A list of those present, its two persons and two organizations side by side, and a page of the third person alone. */
const LIST_PAGES = [
    page(DOC(1), WRITE(1), ['Present: ', { id: LIST.kalo, form: 'Kalo Mine' }, ', ', { id: LIST.nevo, form: 'Nevo Rumi' }, ', for ',
        { id: LIST.tavi, form: 'Tavi Works', detected: 'ORGANIZATION' }, ' and ', { id: LIST.bolt, form: 'Bolt Hall', detected: 'ORGANIZATION' }, '.']),
    page(DOC(2), WRITE(2), ['The minutes were signed by ', { id: LIST.both, form: 'Kalo Rumi' }, '.']),
];

/** Whether the judge read a pair of the two names, in either order. */
const readTogether = (calls: readonly JudgeDoubleCall[], x: string, y: string) => calls.some((c) => c.kind === 'score'
    && new RegExp(`^Name [12]: ${x}$`, 'mu').test(c.text) && new RegExp(`^Name [12]: ${y}$`, 'mu').test(c.text));

/** A judge that reads every pair as one entity, its proposer grouping the list's two persons and its two organizations. */
const joiningAll = () => judgeDouble({ score: () => 0.9, reply: (text) => (text.includes('Present:') ? '{"groups": [[1, 2], [3, 4]]}' : '{"groups": []}') });

test('two persons\' full names with no word in common are never read by the judge nor one class, though a page\'s proposal pairs them; a word in common, or two organizations, are read', async () => {
    // @lesson -- a list names two persons side by side and a page's proposal groups them: the judge, reading the list in each one's
    // passages, reads them as one, so the pair is never asked of it.
    const d = deps(joiningAll());
    const out = await identityStep(callOf(LIST_PAGES, { canonicals: LISTED }), d.step, signal());
    assert.ok(!readTogether(d.judge.calls, 'Kalo Mine', 'Nevo Rumi'), 'the proposal\'s pair of persons, never read');
    for (const [x, y] of [['Kalo Mine', 'Kalo Rumi'], ['Kalo Rumi', 'Nevo Rumi'], ['Tavi Works', 'Bolt Hall']]) assert.ok(readTogether(d.judge.calls, x!, y!), `${x} and ${y} read`);
    // Kalo Rumi, the same as either, is a bridge between two read as not the same, and chooses neither by a margin it does not have.
    assert.deepEqual(out.publication?.links, [{ id: LIST.bolt, root: LIST.tavi }]);
});

test('such a pair the closure names is read as not the same, never by the judge, and the state keeps it so: an operation on its classes joins the two by no score, one of them linked by hand to the third; only a link by hand of the two does', async () => {
    const d = deps(judgeDouble({ score: () => 0.9 }));
    const out = await identityStep(callOf(LIST_PAGES, { canonicals: LISTED }), d.step, signal());
    assert.ok(!readTogether(d.judge.calls, 'Kalo Mine', 'Nevo Rumi') && out.counts.closure >= 1, 'the closure\'s pair, never read');
    const state = stateOf(out);
    assert.deepEqual(state.scores.find(([a, b]) => a === LIST.kalo && b === LIST.nevo), [LIST.kalo, LIST.nevo, 0]);
    const linked = (a: string, b: string) => settled({ types: new Map(state.types), scores: state.scores.map(([x, y, score]) => ({ a: x, b: y, score })),
        vetoes: [], links: [{ a, b, version: 1, type: null }], apart: state.apart }, state.threshold).classes.map((c) => c.members);
    assert.deepEqual(linked(LIST.kalo, LIST.both), [[LIST.kalo, LIST.both]]);
    // A link by hand joins what the judge read apart, as it joins two types: an administrator's word on one person of two names.
    assert.deepEqual(linked(LIST.kalo, LIST.nevo), [[LIST.kalo, LIST.nevo, LIST.both]], 'the control: a link by hand of the two');
});

test('a node the NER read as an organization, which a link by hand puts in a class of persons, is a person to the veto as it is to the classes', async () => {
    const pages = [
        page(DOC(1), WRITE(1), ['Present: ', { id: LIST.nevo, form: 'Nevo Rumi', detected: 'ORGANIZATION' }, ', ', { id: LIST.kalo, form: 'Kalo Mine' }, '.']),
        page(DOC(2), WRITE(2), ['The minutes were signed by ', { id: LIST.both, form: 'Kalo Rumi' }, '.']),
    ];
    const inputs: StepInput[] = [{ kind: 'link', a: LIST.nevo, b: LIST.both, version: 1, type: 'PERSON', unmerge: false }];
    const d = deps(judgeDouble({ score: () => 0.9, reply: () => '{"groups": [[1, 2]]}' }));
    const call = callOf(pages, { canonicals: LISTED, inputs, types: new Map([[LIST.nevo, 'ORGANIZATION'], [LIST.both, 'PERSON']]) });
    const out = await identityStep(call, d.step, signal());
    assert.ok(!readTogether(d.judge.calls, 'Nevo Rumi', 'Kalo Mine'), 'the proposal\'s pair, never read');
    // Kalo Rumi, accepted with Kalo Mine, would bring Nevo Rumi along: the class of the link by hand holds a pair read as not the same.
    assert.deepEqual(out.publication?.links, [{ id: LIST.both, root: LIST.nevo }]);
});

test('the veto reads each node under the type the classes read it under: two persons linked by a link naming another type stay persons, a person linked into a class of organizations is none, a link a newer veto replaced fixes no type', async () => {
    // Each case a page listing Nevo Rumi and Kalo Mine, which its proposal pairs, and the link's other side on a page of its own: the judge
    // reads the pair only where Nevo Rumi is no person to the classes.
    const reads = async (nevo: NameType, other: { readonly id: string; readonly form: string; readonly detected: NameType }, inputs: readonly StepInput[]) => {
        const pages = [
            page(DOC(1), WRITE(1), ['Present: ', { id: LIST.nevo, form: 'Nevo Rumi', detected: nevo }, ', ', { id: LIST.kalo, form: 'Kalo Mine' }, '.']),
            page(DOC(2), WRITE(2), ['The minutes were signed by ', other, '.']),
        ];
        const d = deps(judgeDouble({ score: () => 0.9, reply: (text) => (text.includes('Present:') ? '{"groups": [[1, 2]]}' : '{"groups": []}') }));
        await identityStep(callOf(pages, { canonicals: LISTED, inputs, types: new Map([[LIST.nevo, nevo], [other.id, other.detected]]) }), d.step, signal());
        return readTogether(d.judge.calls, 'Nevo Rumi', 'Kalo Mine');
    };
    const link = (b: string, type: string | null): StepInput => ({ kind: 'link', a: LIST.nevo, b, version: 1, type, unmerge: false });
    const both = { id: LIST.both, form: 'Kalo Rumi', detected: 'PERSON' } as const;
    const tavi = { id: LIST.tavi, form: 'Tavi Works', detected: 'ORGANIZATION' } as const;
    assert.equal(await reads('PERSON', both, [link(LIST.both, 'ORGANIZATION')]), false, 'two persons, the link naming another type');
    assert.equal(await reads('PERSON', tavi, [link(LIST.tavi, 'ORGANIZATION')]), true, 'a person linked into a class of organizations');
    assert.equal(await reads('ORGANIZATION', both, [link(LIST.both, 'PERSON'), { ...link(LIST.both, null), kind: 'veto', version: 2 }]), true,
        'a link a newer veto on its pair replaced');
});

test('a judgment of such a pair the cache holds, read where one of the two was no full name, is never read again: the slice keeps the two apart', async () => {
    const before = await identityStep(callOf(LIST_PAGES, { canonicals: new Map([...LISTED, [LIST.kalo, 'kalo']]) }), deps(joiningAll()).step, signal());
    assert.ok(before.publication?.links.some((l) => l.id === LIST.nevo), 'the control: the pair judged and joined');
    const out = await identityStep(callOf(LIST_PAGES, { canonicals: LISTED, judgments: before.judgments, proposals: before.proposals }), deps(joiningAll()).step, signal());
    assert.deepEqual(stateOf(out).scores.find(([a, b]) => a === LIST.kalo && b === LIST.nevo), [LIST.kalo, LIST.nevo, 0]);
    assert.deepEqual(out.publication?.links, [{ id: LIST.bolt, root: LIST.tavi }]);
});

test('the veto reads a node\'s initials on the forms its pages write: one character the canonical writes as two letters is an initial, the pair read by the judge', async () => {
    // @lesson -- red with the veto read on the canonicals alone: "Ĳ." is "ij" there, two letters and no initial, and the pair never read.
    const [ij, vark] = ['f6'.repeat(8), 'f7'.repeat(8)];
    const pages = [page(DOC(1), WRITE(1), ['Present: ', { id: ij, form: 'Ĳ. Neld' }, ', ', { id: vark, form: 'Ijsbrand Vark' }, '.'])];
    const d = deps(judgeDouble({ score: () => 0.1, reply: () => '{"groups": [[1, 2]]}' }));
    const out = await identityStep(callOf(pages, { canonicals: new Map([[ij, 'ij neld'], [vark, 'ijsbrand vark']]) }), d.step, signal());
    assert.ok(readTogether(d.judge.calls, 'Ĳ. Neld', 'Ijsbrand Vark'), 'the pair read');
    assert.deepEqual(stateOf(out).apart, [], 'no pair of names apart');
});

// @lesson -- red with the veto reading a name past its cap by its canonical alone (identity/step.ts, nameOf): "Geo." is the full word
// "geo" there, the pair held apart and never read.
test('@lesson the veto reads the words a name past its cap writes short by the places its marks keep: "Geo." begins "George", the pair read by the judge; with no marks, held apart', async () => {
    const [geo, george] = ['f8'.repeat(8), 'f9'.repeat(8)];
    const canonical = 'geo marguerite alexandrina philippa constantina leopoldina rosalind varc';
    const run = async (short?: readonly number[]) => {
        const pages = [page(DOC(1), WRITE(1), ['Present: ', { id: geo, form: canonical, ...(short === undefined ? {} : { short }) }, ', ', { id: george, form: 'George Hollis' }, '.'])];
        const d = deps(judgeDouble({ score: () => 0.1, reply: () => '{"groups": [[1, 2]]}' }));
        const out = await identityStep(callOf(pages, { canonicals: new Map([[geo, canonical], [george, 'george hollis']]) }), d.step, signal());
        return [readTogether(d.judge.calls, canonical, 'George Hollis'), stateOf(out).apart.length];
    };
    // Held apart, the page's one pair is no pair open: its proposer is never asked, and the pair never judged nor counted apart.
    assert.deepEqual(await run([0]), [true, 0], 'its first word written short: the pair read, none apart');
    assert.deepEqual(await run(), [false, 0], 'the control: no marks, held apart');
    assert.deepEqual(await run([1, 6]), [false, 0], 'words written short that begin none of the other\'s');
});

test('@lesson the veto reads a node\'s forms as its pages write them: two pages that split one person\'s full name at other places by joiners, every word, ask the judge of the pair, which the state holds apart no more; split by soft hyphens, which the person model reads as a word\'s end, two names, held apart', async () => {
    // @lesson -- red with the veto read on the canonicals alone, or every sign no reader sees read alike (identity/step.ts, nameOf; tags/vetoes.ts,
    // asRead): "kalo var mine tti" and "ka lovar mi netti" hold no word in common, the pair kept apart and never read; or the soft hyphens' read.
    const run = async (sign: string) => {
        const [x, y] = ['a8'.repeat(8), 'b9'.repeat(8)];
        const [one, other] = [`Kalo${sign}var Mine${sign}tti`, `Ka${sign}lovar Mi${sign}netti`];
        const pages = [page(DOC(1), WRITE(1), ['The minutes name ', { id: x, form: one }, ' once.']), page(DOC(2), WRITE(2), ['The report names ', { id: y, form: other }, ' once.'])];
        const d = deps(judgeDouble({ score: () => 0.1 }));
        const out = await identityStep(callOf(pages, { canonicals: new Map([[x, 'kalo var mine tti'], [y, 'ka lovar mi netti']]) }), d.step, signal());
        return { candidates: out.counts.candidates, read: readTogether(d.judge.calls, one, other), apart: stateOf(out).apart.length };
    };
    const joined = await run('\u200C');
    assert.ok(joined.candidates >= 1, 'the control: a pair of candidates');
    assert.deepEqual([joined.read, joined.apart], [true, 0], 'split by joiners: one name, read');
    const ended = await run('\u00AD');
    assert.deepEqual([ended.read, ended.apart > 0], [false, true], 'split by soft hyphens: two names, held apart');
});

/** A judge that links every pair it reads, its proposer grouping a page's first two names. */
const linkingAll = () => judgeDouble({ score: () => 0.9, reply: () => '{"groups": [[1, 2]]}' });

// @lesson -- red with a language's reading of every name (tags/vetoes.ts, fullNamesApartWork): "Jürgen Haase" and "Juergen Håse", written
// apart, read as one, the page's one pair open, and the judge links two persons.
test('@lesson a spelling one language reads as another joins two full names only where a name writes both: written apart, each pair stays apart, its proposer never asked nor the pair read; beside "Jürgen Haase-Håse", "Pål Håse" is read and linked', async () => {
    const [x, y] = ['d1'.repeat(8), 'e2'.repeat(8)];
    const run = async (one: string, other: string) => {
        const pages = [page(DOC(1), WRITE(1), ['Present: ', { id: x, form: one }, '; signed by ', { id: y, form: other }, '.'])];
        const d = deps(linkingAll());
        const out = await identityStep(callOf(pages, { canonicals: new Map([[x, canonicalName(one, 'PERSON')], [y, canonicalName(other, 'PERSON')]]) }), d.step, signal());
        return [d.judge.calls.filter((c) => c.kind !== 'identity').length > 0, out.publication?.links.length ?? 0];
    };
    for (const [one, other] of [['Jürgen Haase', 'Juergen Håse'], ['Ralf Haase', 'Niels Håse'], ['Jürgen Keller', 'Jyrgen Faber'], ['Jürgen Müller', 'Juergen Mueller'], ['Πέτρος Νάκος', 'Пётр Наков']]) {
        assert.deepEqual(await run(one, other), [false, 0], `${one} | ${other}`);
    }
    assert.deepEqual(await run('Jürgen Haase-Håse', 'Pål Håse'), [true, 1], 'the control: one name writes both spellings, the pair read and linked');
});

// @lesson -- red with the words of every form of a node read (tags/vetoes.ts, readingWork): the initial of "K. Mine", which the page's
// coreference wrote under the tag of "Kalo Mine", begins "Karl", the page's one pair open, and the judge links two persons.
test('@lesson a form the page\'s coreference writes under a full name\'s tag gives the veto no word: "Kalo Mine", written "K. Mine" too, beside "Karl Rumi", stays apart, its proposer never asked nor the pair read', async () => {
    const [x, y] = ['c1'.repeat(8), 'c2'.repeat(8)];
    const pages = [page(DOC(1), WRITE(1), ['Present: ', { id: x, form: 'Kalo Mine' }, ', then ', { id: x, form: 'K. Mine' }, ', and ', { id: y, form: 'Karl Rumi' }, '.'])];
    const d = deps(linkingAll());
    const out = await identityStep(callOf(pages, { canonicals: new Map([[x, 'kalo mine'], [y, 'karl rumi']]) }), d.step, signal());
    assert.deepEqual([d.judge.calls.filter((c) => c.kind !== 'identity').length, out.publication?.links], [0, []]);
});

// @lesson -- red with the zero-width space or a word joiner dropped, or a name counted on its fewest words (tags/vetoes.ts, asRead,
// readingWork): a name whose forms write it so, or one of them joined, read as one word, no full name, and the judge links two persons.
test('@lesson a full name whose forms write a zero-width space between its words, or one of which a sign no reader sees joins, stays full: beside "Nevo Rumi", apart, its proposer never asked nor the pair read', async () => {
    const [x, y] = ['c1'.repeat(8), 'c3'.repeat(8)];
    for (const forms of [['Kalo\u200BMine'], ['Kalo\u2060Mine'], ['Kalo Mine', 'Kalo\u200BMine'], ['Kalo Mine', 'Kalo\u00ADMine'], ['Kalo Mine', 'Kalo\u200DMine']]) {
        const named = forms.flatMap((form): Part[] => [{ id: x, form }, ', ']);
        const pages = [page(DOC(1), WRITE(1), ['Present: ', ...named, 'and ', { id: y, form: 'Nevo Rumi' }, '.'])];
        const d = deps(linkingAll());
        const out = await identityStep(callOf(pages, { canonicals: new Map([[x, 'kalo mine'], [y, 'nevo rumi']]) }), d.step, signal());
        assert.deepEqual([d.judge.calls.filter((c) => c.kind !== 'identity').length, out.publication?.links], [0, []], forms.join(' | '));
    }
});

/** `n` writings of "Kalo Mine" its canonical reads as one: each letter small or capital, in full width or not, which NFKC reads as the letter. */
const kaloMine = (n: number): string[] => Array.from({ length: n }, (_, i) => [...'Kalo Mine'].map((c, at) => {
    if (c === ' ') return c;
    const way = Math.floor(i / 4 ** [...'Kalo Mine'].slice(0, at).filter((l) => l !== ' ').length) % 4;
    const small = c.toLowerCase().charCodeAt(0) - 0x61;
    return [c.toLowerCase(), c.toUpperCase(), String.fromCodePoint(0xff41 + small), String.fromCodePoint(0xff21 + small)][way]!;
}).join(''));

// @lesson -- red with a node's forms read unpaced, or read again at each pair it is in (tags/vetoes.ts, readingWork): a person written in
// thousands of forms one stretch no question cuts at each comparison of its page.
test('@lesson the veto reads a node\'s forms paced as the step\'s other work, once: a person written in 4,096 forms beside two others yields at each checkpoint of its reading, a unit a code unit, and no more than the reading once', async () => {
    const [x, y, z] = ['c4'.repeat(8), 'c5'.repeat(8), 'c6'.repeat(8)];
    const canonicals = new Map([[x, 'kalo mine'], [y, 'nevo rumi'], [z, 'tavi orlen']]);
    const slice = async (forms: readonly string[]) => {
        const pages = [page(DOC(1), WRITE(1), ['Present: ', ...forms.flatMap((form): Part[] => [{ id: x, form }, ', ']), { id: y, form: 'Nevo Rumi' }, ' and ', { id: z, form: 'Tavi Orlen' }, '.'])];
        const d = deps(judgeDouble({ score: () => 0.1, reply: () => '{"groups": []}' }), { t: 0, step: YIELD_MS });
        const out = await identityStep(callOf(pages, { canonicals }), d.step, signal());
        return { yields: d.yields(), keyed: await keyedPaces(pages, canonicals, out), out };
    };
    const forms = kaloMine(4_096);
    assert.equal(new Set(forms).size, 4_096, 'the control: as many forms');
    // The same page, its 4,096 mentions of the person all one form: what the forms add is their reading, and the shapes' pace (names.ts).
    const [many, one] = [await slice(forms), await slice(forms.map(() => 'Kalo Mine'))];
    assert.deepEqual([many.out.counts.passes, one.out.counts.passes], [0, 0], 'the control: the three read apart, nothing asked');
    let reading = 0;
    const work = fullNamesApartWork({ canonical: 'kalo mine', initials: new Set<string>(), written: forms }, 'nevo rumi', new Units());
    while (work.next().done !== true) reading += 1;
    // The reading's checkpoints, a unit a code unit of each form, read twice, its initials then its words, one each time PACE_UNITS of them
    // are counted since the last.
    let [checkpoints, counted] = [0, 0];
    for (const form of [...forms, ...forms]) if ((counted += form.length) >= PACE_UNITS) [checkpoints, counted] = [checkpoints + 1, 0];
    assert.equal(reading, checkpoints, 'the control: the reading\'s checkpoints, a unit a code unit');
    assert.equal(many.yields - one.yields, reading + many.keyed - one.keyed, `${many.yields} yields against ${one.yields}`);
});

/** Every writing of `words` as one full name: each space between two of them kept or a joiner in its place, one space at least. */
const joinings = (words: readonly string[]): string[] => Array.from({ length: 2 ** (words.length - 1) - 1 }, (_, mask) =>
    words.reduce((form, word, at) => (at === 0 ? word : `${form}${(mask >> (at - 1)) & 1 ? '\u200C' : ' '}${word}`), ''));

// @lesson -- red with a pair compared at each page that holds it (identity/step.ts, namesApart): two persons of 4,095 writings each,
// on 40 pages, compared 40 times, past their reading.
test('@lesson a pair of persons is compared once in a call however many pages hold it: two of thirteen words, each written in its 4,095 ways, on one page and then on 39 more, the step yields no more than their reading', async () => {
    const [x, y] = ['c7'.repeat(8), 'c8'.repeat(8)];
    const [one, other] = [['al', 'be', 'ci', 'do', 'eu', 'fa', 'go', 'hi', 'id', 'je', 'ka', 'le', 'mo'], ['ko', 'lu', 'me', 'ni', 'ob', 'pa', 'qu', 'ru', 'sy', 'tz', 'uv', 'wx', 'yo']];
    const canonicals = new Map([[x, one.join(' ')], [y, other.join(' ')]]);
    const first = page(DOC(1), WRITE(1), ['Present: ', ...joinings(one).flatMap((form): Part[] => [{ id: x, form }, ', ']),
        ...joinings(other).flatMap((form): Part[] => [{ id: y, form }, ', ']), '.']);
    // The same pages, each of the 39 more naming the first person in its plain form, and the second beside it in one slice and not in the other.
    const slice = async (both: boolean) => {
        const more = Array.from({ length: 39 }, (_, i) => page(DOC(i + 2), WRITE(i + 2), ['Signed: ', { id: x, form: one.join(' ') },
            ...(both ? [' and ', { id: y, form: other.join(' ') }] : []), '.']));
        const pages = [first, ...more];
        const d = deps(judgeDouble({ score: () => 0.1, reply: () => '{"groups": []}' }), { t: 0, step: YIELD_MS });
        const out = await identityStep(callOf(pages, { canonicals }), d.step, signal());
        return { yields: d.yields(), keyed: await keyedPaces(pages, canonicals, out), passes: out.counts.passes };
    };
    const [held, alone] = [await slice(true), await slice(false)];
    assert.deepEqual([held.passes, alone.passes], [0, 0], 'the control: the two read apart, nothing asked');
    // The comparison alone, the two readings built once: a checkpoint at least, so that 39 comparisons more would yield 39 times at least.
    const [a, b] = [one, other].map((words): VetoName => ({ canonical: words.join(' '), initials: new Set<string>(), written: joinings(words) })) as [VetoName, VetoName];
    let comparison = 0;
    for (const reads of [false, true]) for (const work = fullNamesApartWork(a, b, new Units()); work.next().done !== true;) comparison += reads ? 1 : 0;
    assert.ok(comparison >= 1, `the control: the comparison alone, ${comparison} checkpoints`);
    // Past the shapes' pace, what the 39 pages more add is their own mentions' pace, fewer checkpoints than pages.
    assert.ok(held.yields - alone.yields - (held.keyed - alone.keyed) < 39, `${held.yields} yields against ${alone.yields}, keyed ${held.keyed} against ${alone.keyed}`);
});

test('the pairs\' order yields: a slice whose budget is spent at its first reading reads its pages\' proposals and puts its pairs in order, each pacing as its work does alone', async () => {
    // @lesson -- the pairs sorted in one call hold the masker's event loop as long as the project's pairs take, 20 ms at 10,000 persons:
    // 100 persons on 60 pages, each page proposing its first name with every other, no reading cached and no time for one; each named by
    // one word, so that no pair is two full names the step reads apart without the judge (tags/vetoes.ts).
    const names = Array.from({ length: 100 }, (_, i) => `${given(200 + i)}son`);
    const ids = names.map((_, i) => (i + 1).toString(16).padStart(16, '0'));
    const pages = Array.from({ length: 60 }, (_, p) => page(`doc_${String(p).padStart(32, '0')}`, WRITE(1),
        names.flatMap((_, k): Part[] => [{ id: ids[(p + k) % 100]!, form: names[(p + k) % 100]! }, k === 99 ? ' signed.' : ', '])));
    const canonicals = new Map(names.map((name, i) => [ids[i]!, name.toLowerCase()]));
    const judge = () => judgeDouble({ score: () => 0.1, reply: () => `{"groups": [[${names.map((_, k) => k + 1).join(', ')}]]}` });
    const first = await identityStep(callOf(pages, { canonicals }), deps(judge()).step, signal());
    const d = deps(judge(), { t: 0, step: YIELD_MS });
    const call = callOf(pages, { canonicals, index: first.keys, proposals: first.proposals, budgetMs: 0 });
    const out = await identityStep(call, d.step, signal());
    assert.deepEqual([out.publication, out.counts.passes, out.counts.candidates], [null, 0, 0], 'the control: no reading read, every pair a proposal\'s');
    assert.ok(out.counts.pairs >= PACE_UNITS, `the control: ${out.counts.pairs} pairs`);
    const { views, candidates } = await alonePaces(pages, canonicals);
    const opened = call.index.length + call.proposals.length;
    // The proposals read for the pairs no candidate names, one pace every PACE_UNITS of them; the pairs put in order.
    const ordered = Math.floor(out.counts.pairs / PACE_UNITS) + sortPaces(out.counts.pairs);
    assert.equal(d.yields(), opened + out.counts.nodes + out.counts.pages + views + candidates + ordered + await keyedPaces(pages, canonicals, out));
});

test('each round\'s classes yield with their inputs and the pairs they need: two hand classes a surname, united along its judged pair, need 4,335 pairs no page shows', async () => {
    // @lesson -- a round's classes, the scores read as their inputs and the pairs they need, each in one call, hold the masker's event loop
    // as long as the project's identities and scores take, some 90 ms at 10,000 persons; and the pairs no page shows, 37 ms at 152,492.
    const { pages, canonicals } = surnamed(Array.from({ length: 17 }, (_, i) => `${given(300 + i)}son`), 2);
    const nodes = [...canonicals.keys()];
    const hand = new Map(Array.from({ length: 17 * 30 }, (_, k) => [(0x100000 + k).toString(16).padStart(16, '0'), 'PERSON'] as const));
    const handIds = [...hand.keys()];
    // Each person linked by hand with 15 identities no page shows: two classes of 16 a surname, the pair of its two persons judged alike.
    const inputs = handIds.map((b, k): StepInput => ({ kind: 'link', a: nodes[2 * Math.floor(k / 30) + (k % 30 < 15 ? 0 : 1)]!, b, version: k + 1, type: null, unmerge: false }));
    const judge = () => judgeDouble({ score: () => 0.9 });
    const first = await identityStep(callOf(pages, { canonicals, types: hand, inputs }), deps(judge()).step, signal());
    const warm = deps(judge(), { t: 0, step: YIELD_MS });
    const call = callOf(pages, { canonicals, types: hand, inputs, judgments: first.judgments, proposals: first.proposals, index: first.keys });
    const cached = await identityStep(call, warm.step, signal());
    const state = stateOf(cached);
    assert.deepEqual([cached.counts.rounds, cached.counts.closure, cached.publication?.links.length], [2, 4_335, 510], 'the control: one round needs the pairs, the next reads them apart');
    const links = inputs.map(({ a, b, version, type }) => ({ a, b, version, type }));
    const judged = state.scores.filter(([, , score]) => score > 0);
    const n = state.scores.length;
    const { views, candidates } = await alonePaces(pages, canonicals);
    const opened = call.index.length + call.judgments.length + call.proposals.length;
    const readings = cached.counts.cached - cached.counts.proposed;
    const checked = call.judgments.length + call.proposals.length;
    // Before the rounds, the classes of the links by hand alone, which give the persons' veto a node's type. Each round: its scores read as
    // the classes' inputs, its classes, the pairs it needs read out of them, each a pair no page shows read apart at a pace of its own; then
    // the state's order.
    const rounds = await classesPaces(state, hand, [], links)
        + Math.floor(judged.length / PACE_UNITS) + await classesPaces(state, hand, judged, links) + Math.floor(cached.counts.closure / PACE_UNITS)
        + cached.counts.closure + Math.floor(n / PACE_UNITS) + await classesPaces(state, hand, state.scores, links) + sortPaces(n) + Math.floor(n / PACE_UNITS);
    assert.equal(warm.yields(), opened + cached.counts.nodes + cached.counts.pages + views + candidates + sortPaces(cached.counts.pairs) + readings + checked + rounds
        + await keyedPaces(pages, canonicals, cached) + await sealPaces(cached.publication!.state));
});

test('the state\'s order yields: a slice of its cache of 4,680 pairs puts its scores in order with a merge sort\'s paces, every part pacing as it does alone', async () => {
    // @lesson -- the state's scores sorted in one call hold the masker's event loop as long as the project's pairs take; past PACE_UNITS
    // scores, their reading as the round's inputs and as the state's pace too.
    const { pages, canonicals } = surnamed(['Reed', 'Cole', 'Hart', 'Lowe', 'Nash', 'Pike'], 40);
    const out = await identityStep(callOf(pages, { canonicals }), deps(judgeDouble({ score: () => 0.1 })).step, signal());
    const warm = deps(judgeDouble({ score: () => 0.1 }), { t: 0, step: YIELD_MS });
    const call = callOf(pages, { canonicals, judgments: out.judgments, proposals: out.proposals, index: out.keys });
    const cached = await identityStep(call, warm.step, signal());
    const n = stateOf(cached).scores.length;
    assert.ok(n >= PACE_UNITS && cached.counts.rounds === 1, `the control: ${n} scores, one round`);
    const { views, candidates } = await alonePaces(pages, canonicals);
    const opened = call.index.length + call.judgments.length + call.proposals.length;
    const readings = cached.counts.cached - cached.counts.proposed;
    const checked = call.judgments.length + call.proposals.length;
    // The pairs' order; the round's scores read as its inputs, and its classes; the state's order, and its scores read in it.
    const stretches = sortPaces(cached.counts.pairs) + Math.floor(n / PACE_UNITS) + await classesPaces(stateOf(cached)) + sortPaces(n) + Math.floor(n / PACE_UNITS);
    assert.equal(warm.yields(), opened + cached.counts.nodes + cached.counts.pages + views + candidates + readings + checked + stretches
        + await keyedPaces(pages, canonicals, cached) + await sealPaces(cached.publication!.state));
});

test('the stale rows\' order yields: beside 1,000 rows of each kind that do not open, a slice of its cache puts each kind\'s stale keys in order with a merge sort\'s paces', async () => {
    // @lesson -- the stale keys sorted in one call hold the masker's event loop as long as the rows take, 37 ms at 10,000 persons where a
    // runtime moved and every row is stale.
    const out = await identityStep(callOf(PAGES), deps().step, signal());
    const junk = (kind: number): SealedRow[] => Array.from({ length: 1_000 }, (_, i) => ({ key: `${kind}${String(1_000 - i).padStart(63, '0')}`, sealed: out.judgments[0]!.sealed }));
    const [index, judgments, proposals] = [junk(1), junk(2), junk(3)];
    const call = callOf(PAGES, { index: [...out.keys, ...index], judgments: [...out.judgments, ...judgments], proposals: [...out.proposals, ...proposals] });
    const warm = deps(undefined, { t: 0, step: YIELD_MS });
    const cached = await identityStep(call, warm.step, signal());
    const keys = (rows: readonly SealedRow[]) => rows.map((r) => r.key).sort();
    assert.deepEqual(cached.stale, { keys: keys(index), judgments: keys(judgments), proposals: keys(proposals) }, 'the control: every row that does not open is stale');
    const opened = call.index.length + call.judgments.length + call.proposals.length;
    const readings = cached.counts.cached - cached.counts.proposed;
    const checked = out.judgments.length + out.proposals.length;
    assert.equal(warm.yields(), opened + cached.counts.nodes + cached.counts.pages + readings + checked + 3 * sortPaces(1_000) + await keyedPaces(PAGES, CANONICALS, cached)
        + await sealPaces(cached.publication!.state));
});

/** Three organizations' ids: a long name, its letters, and another name. */
const [LONG, SHORT, OTHER] = ['a7'.repeat(8), 'b8'.repeat(8), 'c9'.repeat(8)];
const HVI = new Map([[LONG, 'harlow vale institute'], [SHORT, 'hvi'], [OTHER, 'hvi group']]);
const institute = (...more: Part[]) => [page(DOC(1), WRITE(1), ['The ', { id: LONG, form: 'Harlow Vale Institute', detected: 'ORGANIZATION' }, ' (',
    { id: SHORT, form: 'HVI', detected: 'ORGANIZATION' }, ') publishes this report. ', ...more])];

test('@lesson a pair a document defines is one class without the judge, kept in the state as read the same; no page with no pair open asks the proposer', async () => {
    // @lesson -- red with the definition unread: the judge, which reads the two apart here, keeps the letters and their long name two classes.
    const d = deps(judgeDouble({ score: () => 0.2, reply: () => '{"groups": [[1, 2]]}' }));
    const out = await identityStep(callOf(institute(), { canonicals: HVI }), d.step, signal());
    assert.deepEqual(out.publication?.links, [{ id: SHORT, root: LONG }]);
    assert.deepEqual(d.judge.calls.filter((c) => c.kind !== 'identity'), [], 'no reading of the pair and no proposal: nothing is open on the page');
    assert.deepEqual(stateOf(out).scores, [[LONG, SHORT, 1]]);
});

test('@lesson a group a document defines goes back to the judge where its readings part it: one of it read as the same as a name the other is read apart from', async () => {
    // @lesson -- red with the group held whatever the judge reads: the letters stand with their long name and with another name the long
    // name is read apart from, a bridge the documents never proved.
    const judge = () => judgeDouble({
        score: (text) => (/^Name [12]: HVI Group$/mu.test(text) ? (/^Name [12]: HVI$/mu.test(text) ? 0.9 : 0.1) : 0.2), reply: () => '{"groups": [[1, 2, 3]]}' });
    const d = deps(judge());
    const out = await identityStep(callOf(institute(' So did the ', { id: OTHER, form: 'HVI Group', detected: 'ORGANIZATION' }, '.'), { canonicals: HVI }), d.step, signal());
    assert.ok(readTogether(d.judge.calls, 'Harlow Vale Institute', 'HVI'), 'the group\'s own pair read by the judge once its readings part it');
    assert.deepEqual(out.publication?.links, [{ id: OTHER, root: SHORT }], 'the classes the judge\'s readings make, the letters with the name read as theirs');
    assert.ok(!stateOf(out).scores.some(([a, b, score]) => a === LONG && b === SHORT && score === 1), 'nothing held of the parted group');
});

test('@lesson a score at the threshold is a reading apart: the group a document defines goes back to the judge as under it', async () => {
    // @lesson -- red with a score at the threshold read as the same: the letters stand with their long name and with another name the long
    // name is read at the threshold with, a pair no threshold joins.
    const scored = (other: number) => deps(judgeDouble({ score: (text) => (/^Name [12]: HVI Group$/mu.test(text)
        ? (/^Name [12]: HVI$/mu.test(text) ? 0.9 : other) : 0.2), reply: () => '{"groups": [[1, 2, 3]]}' }));
    const linked = async (other: number) => (await identityStep(callOf(institute(' So did the ', { id: OTHER, form: 'HVI Group', detected: 'ORGANIZATION' }, '.'),
        { canonicals: HVI }), scored(other).step, signal())).publication?.links;
    const at = JUDGE_DOUBLE_IDENTITY.threshold;
    assert.deepEqual(await linked(at), [{ id: OTHER, root: SHORT }], 'at the threshold: the judge\'s classes, the long name apart');
    assert.deepEqual(await linked(0.95), [{ id: SHORT, root: LONG }, { id: OTHER, root: LONG }], 'the control: read the same above it, one class');
});

test('@lesson the proposer is asked of a page only where a pair of it stays open: no candidate, none a document defines, none given, no two persons apart', async () => {
    // @lesson -- red with every page asked: a page whose pairs are all decided costs a pass of the model for nothing.
    const asked = async (pages: RebuiltPage[], canonicals: ReadonlyMap<string, string>) => {
        const d = deps(judgeDouble({ score: () => 0.2, reply: () => '{"groups": [[1, 2]]}' }));
        await identityStep(callOf(pages, { canonicals }), d.step, signal());
        return d.judge.calls.filter((c) => c.kind === 'propose').length;
    };
    const [a, b] = ['d1'.repeat(8), 'e2'.repeat(8)];
    const apart = [page(DOC(1), WRITE(1), ['Present: ', { id: a, form: 'Ivara Neld' }, '; ', { id: b, form: 'Osten Vark' }, '.'])];
    const open = [page(DOC(1), WRITE(1), ['The ', { id: a, form: 'Halden Trust', detected: 'ORGANIZATION' }, ', which ', { id: b, form: 'Orvik', detected: 'ORGANIZATION' }, ' funds, met.'])];
    assert.deepEqual([await asked(institute(), HVI), await asked(apart, new Map([[a, 'ivara neld'], [b, 'osten vark']]))], [0, 0]);
    assert.equal(await asked(open, new Map([[a, 'halden trust'], [b, 'orvik']])), 1, 'the control: a pair nothing decides');
});

test('@lesson a declared limit: whether a page\'s proposer is asked follows how its names are written -- of two pages of one masked text, two persons named in full with no word in common are never asked, one word each is', async () => {
    // @lesson -- red with the gate read on the masked text alone, which asks every page whose names it cannot tell apart. The gate reads
    // the names as written: the proposals the core keeps, and the slice's counts, follow how a page's names are written.
    const [a, b] = ['d1'.repeat(8), 'e2'.repeat(8)];
    const asked = async (forms: readonly [string, string]) => {
        const d = deps(judgeDouble({ score: () => 0.2, reply: () => '{"groups": [[1, 2]]}' }));
        const present = [page(DOC(1), WRITE(1), ['Present: ', { id: a, form: forms[0] }, '; ', { id: b, form: forms[1] }, '.'])];
        await identityStep(callOf(present, { canonicals: new Map([[a, forms[0].toLowerCase()], [b, forms[1].toLowerCase()]]) }), d.step, signal());
        return d.judge.calls.filter((c) => c.kind === 'propose').length;
    };
    assert.deepEqual([await asked(['Ivara Neld', 'Osten Vark']), await asked(['Ivara', 'Osten'])], [0, 1]);
});

test('@lesson a proposer question longer than a window\'s page and names is asked before any other pass of its slice: met after one it ends the slice, its rows kept, and the next slice asks it first; a shorter one, or one asking nothing, is passed where it stands', async () => {
    // @lesson -- red with the long question asked where it stands: started late in a slice its pass outlasts the call's deadline, the slice
    // keeps none of its rows, and its retry asks it as late again.
    const [a, b, c, d, e, f] = ['f1'.repeat(8), 'f2'.repeat(8), 'f3'.repeat(8), 'f4'.repeat(8), 'f5'.repeat(8), 'f6'.repeat(8)];
    const named = (n: number) => [`Quarrow ${'q'.repeat(n)}`, `Rennick ${'r'.repeat(n)}`] as const;
    const pages = (n: number) => [
        page(DOC(1), WRITE(1), ['The ', { id: a, form: 'Halden Trust', detected: 'ORGANIZATION' }, ', which ', { id: b, form: 'Orvik', detected: 'ORGANIZATION' }, ' funds, met.']),
        page(DOC(2), WRITE(2), ['The ', { id: c, form: named(n)[0], detected: 'ORGANIZATION' }, ' and ', { id: d, form: named(n)[1], detected: 'ORGANIZATION' }, ' met.']),
        page(DOC(3), WRITE(3), ['The ', { id: e, form: 'Selby Works', detected: 'ORGANIZATION' }, ' hired ', { id: f, form: 'Mardle', detected: 'ORGANIZATION' }, '.']),
    ];
    const slice = async (n: number, more: Partial<StepCall> = {}) => {
        const canonicals = new Map([[a, 'halden trust'], [b, 'orvik'], [c, named(n)[0].toLowerCase()], [d, named(n)[1].toLowerCase()], [e, 'selby works'], [f, 'mardle']]);
        const d1 = deps(judgeDouble({ score: () => 0.2, reply: () => '{"groups": []}' }));
        const out = await identityStep(callOf(pages(n), { canonicals, ...more }), d1.step, signal());
        return { out, calls: d1.judge.calls.flatMap((x) => (x.kind === 'identity' ? [] : [x])) };
    };
    // Names of 3,100 letters: a question of 12,475 code points, the second page's, past the length; the third page's waits with it.
    const one = await slice(3_100);
    assert.deepEqual([one.calls.map((x) => x.kind), one.out.publication, one.out.proposals.length], [['propose'], null, 1], 'the slice ends at it');
    const two = await slice(3_100, { proposals: one.out.proposals, judgments: one.out.judgments, index: one.out.keys });
    assert.ok(two.calls[0]?.kind === 'propose' && longQuestion({ user: two.calls[0].text, names: [] }), 'the next slice asks it first');
    assert.deepEqual([two.calls.map((x) => x.kind), two.out.publication === null], [['propose', 'propose'], false], 'then the pages after it');
    // Its row kept, the long question asks nothing: after the first page's pass the slice goes on.
    const three = await slice(3_100, { proposals: two.out.proposals });
    assert.deepEqual([three.calls.map((x) => x.kind), three.out.publication === null], [['propose'], false], 'a row read, no pass to wait for');
    // Its pair given, the long page asks nothing either, and the slice asks the page after it.
    const given = await slice(3_100, { inputs: [{ kind: 'veto', a: c, b: d, version: 1, type: null, unmerge: false }] });
    assert.deepEqual([given.calls.map((x) => x.kind), given.out.publication === null], [['propose', 'propose'], false], 'no pair open, no wait');
    // Names of 2,900: a question of 11,675 code points, asked in the first slice after the first page's, and the third page's after it.
    const short = await slice(2_900);
    assert.deepEqual([short.calls.map((x) => x.kind), short.out.publication === null], [['propose', 'propose', 'propose'], false]);
});

/** A seeded project: persons of a few surnames on pages of one to three of them, a judge of hashed scores and replies, vetoes and links. */
function randomProject(seed: number, persons: number) {
    let s = seed >>> 0;
    const next = () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; s ^= s >>> 12; return (s >>> 0) / 0x1_0000_0000; };
    const surnames = ['Reed', 'Cole', 'Hart', 'Lowe', 'Nash', 'Pike', 'Rook', 'Shaw', 'Tate', 'Vane'].slice(0, Math.ceil(persons / 30));
    const names = Array.from({ length: persons }, (_, i) => `${given(i)} ${surnames[Math.floor(next() * surnames.length)]!}`);
    const ids = names.map((_, i) => (0x2000 + i).toString(16).padStart(16, '0'));
    const pages = names.map((_, i) => {
        const here = [i, ...Array.from({ length: Math.floor(next() * 3) }, () => Math.floor(next() * persons))];
        return page(`doc_${String(i).padStart(32, '0')}`, WRITE(1 + (i % 3)), here.flatMap((k): Part[] => [{ id: ids[k]!, form: names[k]! }, ' met the board. ']));
    });
    const pick = () => { const a = Math.floor(next() * persons); const b = (a + 1 + Math.floor(next() * (persons - 1))) % persons; return [ids[a]!, ids[b]!] as const; };
    const inputs: StepInput[] = Array.from({ length: 6 }, (_, i) => { const [a, b] = pick(); return { kind: i % 2 === 0 ? 'veto' : 'link', a, b, version: 1 + i, type: null, unmerge: false }; });
    const hashed = (text: string) => createHash('sha256').update(text).digest().readUInt32BE(0);
    return {
        pages, inputs, types: new Map(ids.map((id) => [id, 'PERSON'])), canonicals: new Map(names.map((name, i) => [ids[i]!, name.toLowerCase()])),
        judge: () => judgeDouble({ score: (text) => (hashed(text) % 20) / 20, reply: (text) => (hashed(text) % 2 === 0 ? '{"groups": [[1, 2]]}' : '{"groups": []}') }),
    };
}

test('on seeded random projects a slice that yields at every checkpoint answers to the bit what one that yields at none does: its orders a sort\'s, its links the whole classes\'', async () => {
    // Work that kept anything across a checkpoint, where a question takes its turn, could answer otherwise once it yields.
    let ordered = 0;
    for (const [seed, persons] of [[1, 40], [2, 90], [4, 120]] as const) {
        const project = randomProject(seed, persons);
        const more = { canonicals: project.canonicals, types: project.types, inputs: project.inputs };
        const first = await identityStep(callOf(project.pages, more), deps(project.judge()).step, signal());
        // Two of its pages gone, the rows read on them stale, and a row that does not open.
        const corrupt: SealedRow = { key: '0'.repeat(64), sealed: first.judgments[0]!.sealed };
        const call = callOf(project.pages.slice(2), { ...more, judgments: [...first.judgments, corrupt], proposals: first.proposals, index: first.keys });
        const still = await identityStep(call, deps(project.judge()).step, signal());
        const ticking = deps(project.judge(), { t: 0, step: YIELD_MS });
        const yielding = await identityStep(call, ticking.step, signal());
        // The model's time is the clock's, which ticks in one of the two alone.
        const answered = (o: IdentityStepAnswer) => ({ ...o, counts: { ...o.counts, modelMs: 0 } });
        assert.deepEqual(answered(yielding), answered(still), `seed ${seed}`);
        for (const list of Object.values(yielding.stale)) assert.deepEqual(list, [...list].sort(), `seed ${seed}: the stale keys in order`);
        const state = stateOf(yielding);
        const pairs = state.scores.map(([a, b]) => `${a}:${b}`);
        assert.deepEqual(pairs, [...pairs].sort(), `seed ${seed}: the state's scores in order`);
        assert.ok(yielding.counts.rounds < CLOSURE_ROUNDS, `the control, seed ${seed}: the closure settled in ${yielding.counts.rounds} rounds`);
        const vetoes = project.inputs.filter((i) => i.kind === 'veto').map(({ a, b, version }) => ({ a, b, version }));
        const links = project.inputs.filter((i) => i.kind === 'link').map(({ a, b, version, type }) => ({ a, b, version, type }));
        const shortForms = (state.shortForms ?? []).map(([id, names]) => ({ id, names }));
        const whole = classesOf({ types: new Map([...project.types, ...state.types]), scores: state.scores.map(([a, b, score]) => ({ a, b, score })), vetoes, links, apart: state.apart,
            shortForms }, { ...CLASS_BOUNDS, threshold: state.threshold });
        assert.deepEqual(yielding.publication?.links, whole.links, `seed ${seed}: the links`);
        ordered += sortPaces(yielding.counts.pairs);
    }
    assert.ok(ordered >= 5, `the control: the pairs' orders reach ${ordered} checkpoints`);
});

const VS = { tadeo: '1a'.repeat(8), teodora: '1b'.repeat(8), alone: '1c'.repeat(8) } as const;
const VILLASECA = new Map([[VS.tadeo, 'tadeo villaseca'], [VS.teodora, 'teodora villaseca'], [VS.alone, 'villaseca']]);

/** One document naming two persons of a surname in full, then the surname alone. */
const villasecas = () => [page(DOC(1), WRITE(1), ['Both ', { id: VS.tadeo, form: 'Tadeo Villaseca' }, ' and ', { id: VS.teodora, form: 'Teodora Villaseca' },
    ' came; ', { id: VS.alone, form: 'Villaseca' }, ' spoke first.'])];

/** The judge reads the surname alone as Tadeo's past the bridge's margin, as Teodora's at `teodora`, and the two persons at `persons`. */
const villasecaJudge = (persons = 0.1, teodora = 0.6) => judgeDouble({ score: (text) => {
    const names = new Set([...text.matchAll(/^Name [12]: (.*)$/gmu)].map((m) => m[1]));
    return names.has('Villaseca') ? (names.has('Tadeo Villaseca') ? 0.9 : teodora) : persons;
} });

test('@lesson a surname the judge reads as the same as two persons it reads apart joins neither, whatever the margin, and the state keeps its short forms for an operation\'s classes', async () => {
    // @lesson -- red with the short forms unread by the step's classes: the surname, a bridge, chooses Tadeo past the margin, Teodora's
    // mentions with it; red with the state's short forms left out: an operation's classes give it to Tadeo again.
    const out = await identityStep(callOf(villasecas(), { canonicals: VILLASECA }), deps(villasecaJudge()).step, signal());
    assert.deepEqual(out.publication?.links, []);
    const scores = new Map(stateOf(out).scores.map(([a, b, s]) => [pairKey(a, b), s]));
    assert.deepEqual([scores.get(pairKey(VS.alone, VS.tadeo)), scores.get(pairKey(VS.alone, VS.teodora))], [0.9, 0.6], 'the judge\'s readings kept as read');
    assert.deepEqual(stateOf(out).shortForms, [[VS.alone, [VS.tadeo, VS.teodora]]]);
    const judged = classesOf({ types: new Map(Object.values(VS).map((id) => [id, 'PERSON'])), scores: [{ a: VS.alone, b: VS.tadeo, score: 0.9 },
        { a: VS.alone, b: VS.teodora, score: 0.6 }, { a: VS.tadeo, b: VS.teodora, score: 0.1 }], vetoes: [], links: [], apart: [] },
    { ...CLASS_BOUNDS, threshold: JUDGE_DOUBLE_IDENTITY.threshold });
    assert.deepEqual(judged.links, [{ id: VS.alone, root: VS.tadeo }], 'the control: the judge\'s readings alone give the surname to Tadeo');
});

test('@lesson two persons a veto parts are two though the judge reads them as one, and their surname read as both\'s goes by the margin, the veto parting the two alone; two an administrator linked are one, and it joins them', async () => {
    // @lesson -- red with a veto read as the judge's reading apart (packages/identity-classes/src/classes.ts, parted): the surname is no one's on
    // an administrator's word alone; red with a veto read as nothing: the two are one class; red with a link by hand read as two persons:
    // the surname of the one person the administrator linked is held apart from her.
    const veto: StepInput = { kind: 'veto', a: VS.tadeo, b: VS.teodora, version: 1, type: null, unmerge: false };
    const vetoed = await identityStep(callOf(villasecas(), { canonicals: VILLASECA, inputs: [veto] }), deps(villasecaJudge(0.9)).step, signal());
    assert.deepEqual(vetoed.publication?.links, [{ id: VS.alone, root: VS.tadeo }]);
    const linked = await identityStep(callOf(villasecas(), { canonicals: VILLASECA, inputs: [{ ...veto, kind: 'link' }] }), deps(villasecaJudge(0.1)).step, signal());
    assert.deepEqual(linked.publication?.links, [{ id: VS.teodora, root: VS.tadeo }, { id: VS.alone, root: VS.tadeo }]);
});

test('@lesson a score at the threshold reads apart the two persons a surname is read as, as the classes read it: the surname joins neither', async () => {
    // @lesson -- red with a score at the threshold read as the same: the surname, a bridge, chooses Tadeo.
    const linksAt = async (persons: number) => (await identityStep(callOf(villasecas(), { canonicals: VILLASECA }), deps(villasecaJudge(persons)).step, signal())).publication?.links;
    assert.deepEqual(await linksAt(JUDGE_DOUBLE_IDENTITY.threshold), []);
    assert.deepEqual(await linksAt(0.95), [{ id: VS.teodora, root: VS.tadeo }, { id: VS.alone, root: VS.tadeo }], 'the control: one person read above it, one class');
});

test('@lesson a surname the judge reads as one person\'s alone joins him, though its document names two persons of it; read at the threshold, or parted by a veto, the other is not its own', async () => {
    // @lesson -- red with a short form held apart wherever its document names two persons of it: Tadeo, whose surname the judge reads as
    // his alone, loses its mentions, his question and his erasure theirs; red with a reading at the threshold, or a pair an administrator
    // parted, read as the same: the surname, read as both's, joins neither.
    const linksOf = async (teodora: number, inputs: StepInput[] = []) =>
        (await identityStep(callOf(villasecas(), { canonicals: VILLASECA, inputs }), deps(villasecaJudge(0.1, teodora)).step, signal())).publication?.links;
    const his = [{ id: VS.alone, root: VS.tadeo }];
    assert.deepEqual(await linksOf(0.1), his);
    assert.deepEqual(await linksOf(JUDGE_DOUBLE_IDENTITY.threshold), his, 'Teodora read at the threshold');
    assert.deepEqual(await linksOf(0.6, [{ kind: 'veto', a: VS.alone, b: VS.teodora, version: 1, type: null, unmerge: false }]), his, 'Teodora parted by a veto');
    assert.deepEqual(await linksOf(0.6), [], 'the control: read as both\'s, it joins neither');
});

test('@lesson a name the judge reads as the same as a surname no one\'s and as one of its persons keeps its join to that person', async () => {
    // @lesson -- red with the surname held apart from its persons alone: "Mr Villaseca", read as Tadeo's and as the surname's, becomes a
    // bridge between the two and stays alone, a join main makes lost.
    const mr = '1d'.repeat(8);
    const pages = [page(DOC(1), WRITE(1), ['Both ', { id: VS.tadeo, form: 'Tadeo Villaseca' }, ' and ', { id: VS.teodora, form: 'Teodora Villaseca' },
        ' came; ', { id: VS.alone, form: 'Villaseca' }, ' spoke first. Later ', { id: mr, form: 'Mr Villaseca' }, ' left.'])];
    const judge = judgeDouble({ score: (text) => {
        const names = new Set([...text.matchAll(/^Name [12]: (.*)$/gmu)].map((m) => m[1]));
        const read: Record<string, number> = { 'Villaseca|Tadeo Villaseca': 0.9, 'Villaseca|Teodora Villaseca': 0.6, 'Mr Villaseca|Tadeo Villaseca': 0.9,
            'Mr Villaseca|Villaseca': 0.8 };
        return Object.entries(read).find(([k]) => k.split('|').every((x) => names.has(x)))?.[1] ?? 0.1;
    } });
    const out = await identityStep(callOf(pages, { canonicals: new Map([...VILLASECA, [mr, 'mr villaseca']]) }), deps(judge).step, signal());
    assert.deepEqual(out.publication?.links, [{ id: mr, root: VS.tadeo }]);
});

const EX = { uk: '2a'.repeat(8), ie: '2b'.repeat(8), hse: '2c'.repeat(8) } as const;
const EXECUTIVES = new Map([[EX.uk, 'health and safety executive'], [EX.ie, 'health service executive'], [EX.hse, 'hse']]);

// @lesson -- red with a definition withdrawn where another long name of the project spells its letters: HSE, read by the judge as neither
// executive's, loses the join its document makes, which the step held while the judge's readings agree.
test('@lesson letters a document defines by one long name join it while the judge\'s readings agree, whatever other long name of the project spells them', async () => {
    const O = 'ORGANIZATION';
    const pages = [page(DOC(1), WRITE(1), ['The ', { id: EX.uk, form: 'Health and Safety Executive', detected: O }, ' (', { id: EX.hse, form: 'HSE', detected: O },
        ') inspected the site. In Dublin ', { id: EX.hse, form: 'HSE', detected: O }, ' answered.']),
    page(DOC(2), WRITE(2), ['The ', { id: EX.ie, form: 'Health Service Executive', detected: O }, ' runs hospitals.'])];
    const out = await identityStep(callOf(pages, { canonicals: EXECUTIVES }), deps(judgeDouble({ score: () => 0.4 })).step, signal());
    assert.deepEqual(out.publication?.links, [{ id: EX.hse, root: EX.uk }]);
});

