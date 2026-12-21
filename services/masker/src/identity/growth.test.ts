// The identity step's growth on an invented project of 1,000 names (identity/testing/growth.ts): persons of Zipf surnames, a partial
// form of some planted beside its full name, homonyms, an acronym of 40 expansions one of them true. Every planted pair is a candidate;
// every two persons of a surname under its cap are; a surname past it keeps each person's partners of most affinity through it, never
// all; the acronym's true expansion is a candidate; and the whole step, under a judge that scores one entity's
// names 1 and any other pair 0, joins every planted pair but a homonyms' full name's and never the names of two entities.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import { judgeDouble } from '../judge/testing/judgeDouble.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { CANDIDATE_BOUNDS, candidatesOf, keysOf, pairKey, type CandidateNode } from './keys.ts';
import { nodeViews } from './nodes.ts';
import { identityStep, type StepCall } from './step.ts';
import { GROWTH_SHAPE, growthProject, oneEntity, plantedPairs, type GrowthProject } from './testing/growth.ts';

const project = growthProject('growth', 1_000);
const planted = plantedPairs(project);
const shown = (ids: readonly string[]) => ids.map((id) => project.forms.get(id)!).join(' | ');

/** The project's nodes as the step hands them to its candidates, each ranked by its shown name, a text of its documents. */
const nodes: Promise<CandidateNode[]> = nodeViews(project.pages).then((views) => [...views.values()]
    .map((v) => ({ id: v.id, type: v.type, keys: whole(keysOf(TEST_KEYS, project.canonicals.get(v.id)!)), documents: v.documents, rank: v.shown })));
const found = nodes.then((n) => candidatesOf(n));

/** The surnames' persons under their cap and past it, and the short forms past theirs, each with the names whose runs hold it. */
async function caps() {
    const surnames = new Map<string, string[]>();
    const runs = new Map<string, string[]>();
    const all = await nodes;
    for (const n of all) {
        if (n.type === 'PERSON' && n.keys.surname !== null) surnames.set(n.keys.surname, [...(surnames.get(n.keys.surname) ?? []), n.id]);
        for (const r of new Set(n.keys.runs)) runs.set(r, [...(runs.get(r) ?? []), n.id]);
    }
    const forms = all.flatMap((n) => (n.keys.shortForm === null ? [] : [{ id: n.id, hits: (runs.get(n.keys.shortForm) ?? []).filter((o) => o !== n.id) }]));
    const groups = [...surnames.values()];
    return {
        under: groups.filter((g) => g.length <= CANDIDATE_BOUNDS.surnameNames), past: groups.filter((g) => g.length > CANDIDATE_BOUNDS.surnameNames),
        shortForms: forms.filter((f) => f.hits.length > CANDIDATE_BOUNDS.shortFormExpansions),
    };
}

test('on 1,000 invented names every planted pair is a candidate: those of a surname under its cap, and those past it by their affinity', async () => {
    const { pairs } = await found;
    const past = new Set((await caps()).past.flat());
    const missed = planted.filter((p) => !pairs.has(pairKey(p.a, p.b)));
    assert.deepEqual(missed.map((p) => shown([p.a, p.b])), [], 'every planted pair a candidate');
    const persons = planted.filter((p) => p.form !== 'acronym');
    const beyond = persons.filter((p) => past.has(p.a));
    assert.ok(beyond.length >= 10 && persons.length - beyond.length >= 10, `the control: ${beyond.length} planted pairs past a surname's cap, ${persons.length - beyond.length} under`);
    assert.deepEqual([...new Set(planted.map((p) => p.form))].sort(), ['acronym', 'initial', 'surname', 'title'], 'the control: each kind of form planted');
});

test('every two persons of a surname under its cap are candidates, whatever else their names share', async () => {
    const { pairs } = await found;
    const { under } = await caps();
    const apart = under.flatMap((g) => g.flatMap((x, i) => g.slice(i + 1).filter((y) => !pairs.has(pairKey(x, y))).map((y) => shown([x, y]))));
    assert.deepEqual(apart, [], 'every pair of each surname under its cap');
    assert.ok(under.filter((g) => g.length > CANDIDATE_BOUNDS.heaviest).length >= 3, 'the control: surnames of more persons than a name keeps partners by its words');
});

test('past its cap a surname keeps each person\'s partners of most affinity, at most its cap and the words\' heaviest a person', async () => {
    const { pairs } = await found;
    const { past } = await caps();
    // A pair stands where either of its names keeps it, by the surname or by the words: its cap and its heaviest a person at most.
    const most = (g: readonly string[]) => (CANDIDATE_BOUNDS.partnersPastCap + CANDIDATE_BOUNDS.heaviest) * g.length;
    assert.ok(past.some((g) => most(g) < (g.length * (g.length - 1)) / 2), `the control: a surname of ${Math.max(...past.map((g) => g.length))} persons, more pairs than that`);
    for (const group of past) {
        const kept = group.map((x) => group.filter((y) => y !== x && pairs.has(pairKey(x, y))).length);
        const least = Math.min(CANDIDATE_BOUNDS.partnersPastCap, group.length - 1);
        assert.ok(kept.every((k) => k >= least), `each of ${group.length} persons keeps ${least} partners at least`);
        assert.ok(kept.reduce((s, k) => s + k, 0) / 2 <= most(group), `${group.length} persons, ${kept.reduce((s, k) => s + k, 0) / 2} pairs`);
    }
});

test('the acronym\'s true expansion is a candidate, its short form past the cap of its 40 expansions', async () => {
    const { pairs } = await found;
    const form = (await caps()).shortForms.find((f) => f.id === project.acronym.id);
    assert.ok(form !== undefined && project.acronym.expansions.every((e) => form.hits.includes(e)), 'the control: its short form the initials of a run of each expansion, past the cap');
    assert.equal(project.acronym.expansions.length, GROWTH_SHAPE.expansions);
    assert.ok(pairs.has(pairKey(project.acronym.id, project.acronym.truth)), shown([project.acronym.id, project.acronym.truth]));
});

/** The step's call on the project: every document present, nothing cached. */
function callOf(p: GrowthProject): StepCall {
    const present = {
        documents: new Set(p.pages.map((x) => `${x.document}@${x.version}`)), writes: new Set(p.pages.map((x) => x.write)),
        passages: new Set(p.pages.flatMap((x) => x.passages.map((q) => `${x.document}@${x.version}#${q.ordinal}`))),
    };
    return { workspace: 'prj_growth', keys: TEST_KEYS, pages: p.pages, pagesUnread: 0, present, canonicals: p.canonicals, types: new Map(), inputs: [],
        index: [], judgments: [], proposals: [], budgetMs: 1e9, generation: 1 };
}

test('under a judge of the truth the step joins every planted pair but a homonyms\' full name\'s, and never the names of two entities, a homonyms\' persons apart', async () => {
    const idOf = new Map([...project.forms].map(([id, form]) => [form, id]));
    const read = new Set<string>();
    const truth = (text: string) => {
        const [x, y] = [...text.matchAll(/^Name [12]: (.*)$/gmu)].map((m) => idOf.get(m[1]!)!);
        read.add(pairKey(x!, y!));
        return oneEntity(project, x!, y!) ? 1 : 0;
    };
    const out = await identityStep(callOf(project), { judge: judgeDouble({ score: truth }), random: (n) => new Uint8Array(n).fill(7), clock: () => 0,
        yieldToQuestions: async () => {} }, new AbortController().signal);
    const root = new Map(out.publication!.links.map((l) => [l.id, l.root]));
    const classOf = (id: string) => root.get(id) ?? id;
    const classes = new Map<string, string[]>();
    for (const id of project.canonicals.keys()) classes.set(classOf(id), [...(classes.get(classOf(id)) ?? []), id]);
    const merged = [...classes.values()].filter((c) => !c.every((x) => c.every((y) => x === y || oneEntity(project, x, y))));
    assert.deepEqual(merged.map(shown), [], 'no class of two entities');
    const shared = new Set(project.homonyms.map(([a]) => project.entities[a]!.names[0]!));
    assert.deepEqual(planted.filter((p) => !shared.has(p.a) && classOf(p.a) !== classOf(p.b)).map((p) => shown([p.a, p.b])), [], 'every other planted pair joined');
    const both = project.homonyms.filter(([a, b]) => project.entities[a]!.names.length > 1 && project.entities[b]!.names.length > 1);
    assert.ok(both.length >= 1, 'the control: two persons of one full name, each with a partial form of its own');
    assert.ok(both.every(([a, b]) => [a, b].every((e) => read.has(pairKey(project.entities[e]!.names[0]!, project.entities[e]!.names[1]!)))),
        'the control: their full name read with each one\'s partial form, one entity each');
});
