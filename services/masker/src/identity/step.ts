// A slice of a project's identity step: from the documents present alone, every
// time from the candidates -- the nodes, their evidence, their equality keys, the pages' proposals --, each pair read in both orders and
// scored by the lower, one not so joined read again with what the judge is told of its names, where something is (nodes.ts, toldOf), and
// scored by the better; but the pairs the documents prove (documents.ts), the same while the judge's readings agree; the classes computed by
// the one function with the nodes' detected types and the scores, the pairs the closure names judged, round after round, until it names
// none; the generation published with its classes' keys (names.ts). A score is reused only under its own key, and only for a pair this
// state asks: the cache is memory, the state is f(S). The model is taken one pass at a time, the step yielding to a question that
// waits between two and every YIELD_MS of its other work; past its budget, the slice answers what it judged, the next one finding it in
// the cache. A text the judge will not read is answered as read, no group or not the same, kept nowhere; a pair of two persons' full names
// with no word in common is read as not the same, never asked, and every pair of two such names it reads, whatever their types, is kept
// in the state, for the classes to hold apart at each union, the step's and an operation's (tags/vetoes.ts).

import { createHash } from 'node:crypto';
import type { IdentityLink, IdentityStepAnswer, IdentityStepCounts, SealedRow, StepInput } from '../../../../packages/masker-wire/src/index.ts';
import type { Random } from '../codec/gbc1.ts';
import { JudgeRefused, type JudgePort } from '../judge/port.ts';
import type { TagKeys } from '../tags/keys.ts';
import { fullNamesApartWork, shortWords, type VetoName } from '../tags/vetoes.ts';
import { ArchiveUnopenable, judgeMac, openArchive, sealArchive, sealArchivePaced, type ArchiveKind } from './archives.ts';
import { CLASS_BOUNDS, classesWork, type Classes, type ShortFormInput } from '../../../../packages/identity-classes/src/classes.ts';
import { settledWork } from '../../../../packages/identity-classes/src/operation.ts';
import { Units, ascending, collected, paced } from '../../../../packages/identity-classes/src/paced.ts';
import { definedPairs, definitionsOf } from './documents.ts';
import { candidatesOf, keysOf, pairKey, type CandidateNode, type NodeKeys } from './keys.ts';
import { publishedNames, shapeWork } from './names.ts';
import { nodeViews, pairSources, passagesFor, readings, toldOf, type NodeView, type WindowSource } from './nodes.ts';
import { PACE_MENTIONS, pacedSort, questionsPace, type QuestionsFirst } from './pace.ts';
import type { RebuiltPage } from './pages.ts';
import { longQuestion, pageQuestion, proposedPairs } from './proposals.ts';
import { shortFormsWork } from './shortForms.ts';

/** A judgment's row, sealed: the pair, its score, the runtime it was read under and the windows' sources. */
export type JudgmentRow = { readonly a: string; readonly b: string; readonly score: number; readonly runtime: string; readonly sources: readonly WindowSource[] };

/**
 * A page's proposal's row, sealed under its question and the page's names in their list's order: the pairs of nodes its reply proposed,
 * never its text, the runtime and the page's source.
 */
export type ProposalRow = { readonly pairs: ReadonlyArray<readonly [string, string]>; readonly runtime: string; readonly source: WindowSource };

/** A node's row of the candidates' key index, sealed: its id and its keys, HMACs all. */
export type IndexRow = { readonly id: string; readonly keys: NodeKeys };

/**
 * What a generation keeps sealed of the step that computed it: its threshold, each node's type and shape (names.ts), each pair's score,
 * each pair of two full names with no word in common it read and each short form with the names it may stand for, whatever their types
 * (shortForms absent from a state sealed without them): what an operation's classes and keys read of the pages, no word.
 */
export type StepState = {
    readonly threshold: number; readonly types: ReadonlyArray<readonly [string, string]>; readonly scores: ReadonlyArray<readonly [string, string, number]>;
    readonly apart: ReadonlyArray<readonly [string, string]>; readonly shapes: ReadonlyArray<readonly [string, number]>;
    readonly shortForms?: ReadonlyArray<readonly [string, readonly string[]]>;
};

/** The key a generation's state is sealed under: one state a generation, bound to its workspace and its kind. */
export const STATE_KEY = (keys: TagKeys): string => judgeMac(keys, 'state');

/** The most rounds of the closure, each judging what the last one named: past them, the pairs it still names are read as not the same. */
export const CLOSURE_ROUNDS = 50;

export type StepCall = {
    readonly workspace: string; readonly keys: TagKeys;
    readonly pages: readonly RebuiltPage[]; readonly pagesUnread: number;
    /** What is present: each document at its version, each write, each passage as `document@version#ordinal`. */
    readonly present: { readonly documents: ReadonlySet<string>; readonly writes: ReadonlySet<string>; readonly passages: ReadonlySet<string> };
    /** Each node's canonical, opened: its keys' where the index holds no row of it, and every pair's for the persons' veto (tags/vetoes.ts). */
    readonly canonicals: ReadonlyMap<string, string>;
    /** The type the registry saved of each identity the inputs name: a node's is the majority of its mentions'. */
    readonly types: ReadonlyMap<string, string>;
    readonly inputs: readonly StepInput[];
    readonly index: readonly SealedRow[]; readonly judgments: readonly SealedRow[]; readonly proposals: readonly SealedRow[];
    readonly budgetMs: number;
    /** The generation the slice publishes where no other is published meanwhile: its keys are that generation's (names.ts). */
    readonly generation: number;
};

export type StepDeps = QuestionsFirst & { readonly judge: JudgePort; readonly random: Random };

/** The judge's runtime answered under another fingerprint than the slice keyed its rows with: the slice ends, its rows unwritten. */
export class JudgeRuntimeMoved extends Error {
    constructor() {
        super('the judge\'s runtime moved during a slice');
        this.name = 'JudgeRuntimeMoved';
    }
}

/** Rows opened by kind, those that do not open set apart for deletion; `pace` awaited between two. */
async function opened<T>(keys: TagKeys, workspace: string, kind: ArchiveKind, rows: readonly SealedRow[], pace: () => Promise<void>): Promise<{ readonly open: Map<string, T>; readonly unopenable: string[] }> {
    const open = new Map<string, T>();
    const unopenable: string[] = [];
    for (const row of rows) {
        await pace();
        try {
            open.set(row.key, openArchive(keys, workspace, kind, row.key, row.sealed) as T);
        } catch (error) {
            if (!(error instanceof ArchiveUnopenable)) throw error;
            unopenable.push(row.key);
        }
    }
    return { open, unopenable };
}

/**
 * A node's rank among its partners for the candidates: the SHA-256 of its shown name and its windows' digests, each after a separator, the
 * documents' text alone; fed a window at a time, `windows` counting them, `pace` awaited every PACE_MENTIONS of them, within a node too.
 */
async function rankOf(v: NodeView, windows: { n: number }, pace: () => Promise<void>): Promise<string> {
    const hash = createHash('sha256').update(v.shown, 'utf8');
    for (const e of v.evidence) {
        hash.update(`\u001e${e.digest}`, 'utf8');
        if (++windows.n >= PACE_MENTIONS) { windows.n = 0; await pace(); }
    }
    if (++windows.n >= PACE_MENTIONS) { windows.n = 0; await pace(); }
    return hash.digest('hex');
}

const sourceStands = (present: StepCall['present'], s: WindowSource) => present.documents.has(`${s.document}@${s.version}`) && present.writes.has(s.write)
    && s.ordinals.every((o) => present.passages.has(`${s.document}@${s.version}#${o}`));

/** A slice of the step: see the head of this file. `signal` is the call's deadline, which the budget keeps the slice within. */
export async function identityStep(call: StepCall, deps: StepDeps, signal: AbortSignal): Promise<IdentityStepAnswer> {
    const { keys, workspace } = call;
    const identity = await deps.judge.identity(signal);
    const fingerprint = identity.fingerprint;
    // The work between two passes of the model -- the archives opened, the views, the nodes' keys, the candidates, the pages read for their
    // proposals, the classes of the links by hand, the pairs' order, the readings the cache holds, each round's classes with their inputs, the
    // state's order and seal, the rows checked for staleness and their order -- yields to the questions too: a macrotask first, so that a
    // question come meanwhile is read and takes its turn, every YIELD_MS of it.
    const pace = questionsPace(deps, signal);
    const index = await opened<IndexRow>(keys, workspace, 'node', call.index, pace);
    const judgments = await opened<JudgmentRow>(keys, workspace, 'judgment', call.judgments, pace);
    const proposals = await opened<ProposalRow>(keys, workspace, 'proposal', call.proposals, pace);
    const seal = (kind: ArchiveKind, key: string, content: unknown): SealedRow => ({ key, sealed: sealArchive(keys, deps.random, workspace, kind, key, content) });

    // The nodes and their keys: a node's row of the index where its id is the row's, else its keys of its canonical, a row more.
    const views = await nodeViews(call.pages, pace);
    const newKeys: SealedRow[] = [];
    const nodeKeys = new Map<string, NodeKeys>();
    const indexed = new Set<string>();
    for (const id of views.keys()) {
        await pace();
        const mac = judgeMac(keys, 'node', id);
        indexed.add(mac);
        const row = index.open.get(mac);
        if (row !== undefined && row.id === id) { nodeKeys.set(id, row.keys); continue; }
        const canonical = call.canonicals.get(id);
        if (canonical === undefined) continue;
        const own = await paced(keysOf(keys, canonical), pace);
        nodeKeys.set(id, own);
        newKeys.push(seal('node', mac, { id, keys: own } satisfies IndexRow));
    }
    // Each node's rank, a digest of its windows' digests, paced as the views are: a pace every PACE_MENTIONS windows read.
    const ranked: CandidateNode[] = [];
    const windows = { n: 0 };
    for (const v of views.values()) {
        if (!nodeKeys.has(v.id)) continue;
        ranked.push({ id: v.id, type: v.type, keys: nodeKeys.get(v.id)!, documents: v.documents, rank: await rankOf(v, windows, pace) });
    }
    const candidates = await candidatesOf(ranked, pace);
    // What each node's forms tell its keys, and the definitions the documents prove (names.ts, documents.ts): the pairs they make are read
    // as the same while the judge's readings of their group agree (below).
    const shapes = new Map<string, number>();
    const shaped = new Units();
    for (const v of views.values()) {
        const canonical = call.canonicals.get(v.id);
        if (canonical !== undefined) shapes.set(v.id, await paced(shapeWork(canonical, v.type, v.forms, shaped), pace));
        if (shaped.spent(1)) await pace();
    }
    const definitions = await definitionsOf(call.pages, views, call.canonicals, (node) => shapes.get(node) === 1, pace);
    const documented = await definedPairs(definitions, pace);

    // The model, one pass at a time while the budget lasts, in the model's time and from the slice's start, questions first, waited for
    // no longer than that; a text the judge refuses is its own answer, 'refused', for this slice alone: the runtime's limit refused it,
    // which no key names, so that no row keeps it.
    let spent = 0;
    let passes = 0;
    let cached = 0;
    let past = false;
    const waits = AbortSignal.any([signal, AbortSignal.timeout(call.budgetMs)]);
    const over = () => spent >= call.budgetMs || waits.aborted;
    const model = async <T extends { readonly fingerprint: string }>(run: () => Promise<T>): Promise<T | 'refused' | null> => {
        if (!over()) await deps.yieldToQuestions(waits);
        if (over()) { past = true; return null; }
        const started = deps.clock();
        let answer: T;
        try {
            answer = await run();
        } catch (error) {
            if (!(error instanceof JudgeRefused)) throw error;
            spent += deps.clock() - started;
            passes += 1;
            return 'refused';
        }
        spent += deps.clock() - started;
        passes += 1;
        if (answer.fingerprint !== fingerprint) throw new JudgeRuntimeMoved();
        return answer;
    };

    const types = new Map<string, string>([...call.types, ...[...views.values()].map((v) => [v.id, v.type] as const)]);
    const vetoes = call.inputs.filter((i) => i.kind === 'veto').map(({ a, b, version }) => ({ a, b, version }));
    const links = call.inputs.filter((i) => i.kind === 'link').map(({ a, b, version, type }) => ({ a, b, version, type }));
    // Each pair asked, both readings, the lower kept; a pair naming an identity no page shows has no evidence, read as not the same, and so
    // is a pair of two persons' full names with no word in common, which the judge never reads (tags/vetoes.ts): a node is a person under
    // the type the classes read it under, its class's where a link by hand fixed one (classes.ts), read from the links' classes alone. A
    // pair of two such names is kept apart whatever its types, the classes holding it where they read two persons (classes.ts).
    const scores = new Map<string, number>();
    const apart = new Set<string>();
    const newJudgments: SealedRow[] = [];
    const fixed = links.length === 0 ? new Map<string, string>()
        : new Map((await paced(classesWork({ types, scores: [], vetoes, links, apart: [] }, { ...CLASS_BOUNDS, threshold: identity.threshold }), pace)).classes
            .flatMap((c) => c.members.map((m) => [m, c.type] as const)));
    const typeOf = (id: string) => fixed.get(id) ?? types.get(id);
    const person = (v: NodeView) => typeOf(v.id) === 'PERSON';
    // Each node's name as the veto reads it, once: its canonical, the words a form past its cap writes short, by its marks, and its
    // surfaces, which the veto reads paced, their initials and their words, the canonical in the place of a form past its cap.
    const named = new Map<string, VetoName | null>();
    const nameOf = (v: NodeView): VetoName | null => {
        if (!named.has(v.id)) {
            const canonical = call.canonicals.get(v.id);
            named.set(v.id, canonical === undefined ? null
                : { canonical, initials: new Set(shortWords(v.short, canonical)), written: v.forms });
        }
        return named.get(v.id)!;
    };
    // The comparison paced as the step's other work, its checkpoints every PACE_UNITS of its collations: a long one yields within it, and a
    // scan of many counts them all on its own units. Each pair compared once in the call, however many pages hold it.
    const compared = new Map<string, boolean>();
    const namesApart = async (x: NodeView, y: NodeView, within: Units = new Units()): Promise<boolean> => {
        const k = pairKey(x.id, y.id);
        const [a, b] = [nameOf(x), nameOf(y)];
        if (!compared.has(k)) compared.set(k, a !== null && b !== null && (await paced(fullNamesApartWork(a, b, within), pace)));
        return compared.get(k)!;
    };
    const given = new Set(call.inputs.map((i) => pairKey(i.a, i.b)));
    const units = new Units();
    // Whether two of a page's names make a pair nothing else decides: no candidate, none its document makes clear, none an administrator
    // gave, and not two persons' full names apart. A test only, keeping nothing it reads; the proposer finds such pairs.
    const open = async (names: readonly string[]): Promise<boolean> => {
        for (let i = 0; i < names.length; i++) {
            for (let j = i + 1; j < names.length; j++) {
                if (units.spent(1)) await pace();
                const k = pairKey(names[i]!, names[j]!);
                if (candidates.pairs.has(k) || documented.pairs.has(k) || given.has(k)) continue;
                const [x, y] = [views.get(names[i]!)!, views.get(names[j]!)!];
                if (!person(x) || !person(y) || !(await namesApart(x, y, units))) return true;
            }
        }
        return false;
    };

    // The pages' proposals: each page's pairs from its row, or from the proposer, a row more, asked only where a pair stays open. A row is
    // its question's for the page's nodes in the list's order, so that a page whose question is another's with other nodes reads its own.
    const nodes = new Set(views.keys());
    const proposed = new Set<string>();
    const newProposals: SealedRow[] = [];
    let asked = 0;
    for (const page of call.pages) {
        await pace();
        const question = pageQuestion(page, nodes);
        if (question === null) continue;
        const key = judgeMac(keys, 'proposal', fingerprint, identity.instructions.propose, question.user, ...question.names);
        let row = proposals.open.get(key);
        if (row === undefined && !(await open(question.names))) continue;
        // A question longer than a window's page and names may outlast the call's deadline once the slice's other passes have run: met
        // after one, it ends the slice there, past its budget, its rows kept, and the next slice asks it first.
        if (row === undefined && passes > 0 && longQuestion(question)) { past = true; break; }
        asked += 1;
        if (row === undefined) {
            const answer = await model(() => deps.judge.propose(question.user, signal));
            if (answer === null) break;
            row = { pairs: answer === 'refused' ? [] : proposedPairs(answer.reply, question.names), runtime: fingerprint,
                source: { document: page.document, version: page.version, write: page.write, ordinals: page.passages.map((p) => p.ordinal) } };
            if (answer !== 'refused') {
                proposals.open.set(key, row);
                newProposals.push(seal('proposal', key, row));
            }
        } else {
            cached += 1;
        }
        for (const [a, b] of row.pairs) if (a !== b && nodes.has(a) && nodes.has(b)) proposed.add(pairKey(a, b));
    }

    const judged = async (pair: string): Promise<boolean> => {
        const [a, b] = pair.split(':') as [string, string];
        const [x, y] = [views.get(a), views.get(b)];
        const read = x !== undefined && y !== undefined && (await namesApart(x, y));
        if (read) apart.add(pair);
        if (x === undefined || y === undefined || (read && person(x) && person(y))) { scores.set(pair, 0); await pace(); return true; }
        const [px, py] = [await paced(passagesFor(x, y), pace), await paced(passagesFor(y, x), pace)];
        // Read as any other pair and, where that does not join them and something is told of the two, again with it: what is told parts no
        // names, and a pair read as the same without it keeps its score, by which the classes choose.
        let score = 0;
        for (const told of new Set([null, toldOf(x, px, y, py, call.canonicals)])) {
            let lowest = Number.POSITIVE_INFINITY;
            for (const user of readings(x, px, y, py, told)) {
                const key = judgeMac(keys, 'judgment', fingerprint, identity.instructions.judge, user);
                let row = judgments.open.get(key);
                if (row === undefined) {
                    const answer = await model(() => deps.judge.score(user, signal));
                    if (answer === null) return false;
                    row = { a, b, score: answer === 'refused' ? 0 : answer.score, runtime: fingerprint, sources: pairSources(px, py) };
                    if (answer !== 'refused') {
                        judgments.open.set(key, row);
                        newJudgments.push(seal('judgment', key, row));
                    }
                } else {
                    cached += 1;
                    await pace();
                }
                lowest = Math.min(lowest, row.score);
            }
            score = Math.max(score, lowest);
            if (score > identity.threshold) break;
        }
        scores.set(pair, score);
        return true;
    };
    // A group the documents make is read as one while the judge's readings of its names agree against every other name: one of them read
    // as the same as a name another is read apart from -- by the judge, an administrator's veto or a type --, its evidence conflicts, and
    // its pairs are the judge's from then on, asked as any candidate. Readings only add, so a group once parted stays so.
    const groupOf = documented.groups;
    const vetoed = new Set(vetoes.map((v) => pairKey(v.a, v.b)));
    // The short forms and the names each may stand for among those it is read as the same as, whatever their types (shortForms.ts), read
    // again each round and kept by the state for an operation's: one the judge reads as the same as two of its names the classes read apart is
    // accepted with no name (classes.ts).
    let forms: ShortFormInput[] = [];
    const parted = new Set<number>();
    const read = new Map<string, number>();
    const reading = (m: string, z: string, accepted: boolean) => {
        const g = groupOf.get(m);
        if (g === undefined || groupOf.get(z) === g) return;
        const both = (read.get(`${g}:${z}`) ?? 0) | (accepted ? 1 : 2);
        read.set(`${g}:${z}`, both);
        if (both === 3) parted.add(g);
    };
    const standing = async (): Promise<Set<string>> => {
        if (documented.pairs.size === 0) return new Set();
        read.clear();
        const counted = new Units();
        for (const [k, score] of scores) {
            if (counted.spent(1)) await pace();
            const [a, b] = [k.slice(0, 16), k.slice(17)];
            const accepted = score > identity.threshold && !vetoed.has(k) && typeOf(a) === typeOf(b);
            reading(a, b, accepted);
            reading(b, a, accepted);
        }
        for (const v of vetoes) { reading(v.a, v.b, false); reading(v.b, v.a, false); }
        return new Set(await paced(collected(documented.pairs, (k) => (parted.has(groupOf.get(k.slice(0, 16))!) ? undefined : k)), pace));
    };
    // The pairs asked first, each once and in order: the candidates' and the proposals' that no candidate is, but the documents' pairs.
    const more = past ? [] : await paced(collected(proposed, (k) => (candidates.pairs.has(k) ? undefined : k)), pace);
    const pairs = past ? [] : await pacedSort([...candidates.pairs, ...more], ascending, pace);
    let ask = documented.pairs.size === 0 ? pairs : await paced(collected(pairs, (k) => (documented.pairs.has(k) ? undefined : k)), pace);
    let held = new Set<string>();
    let result: Classes | null = null;
    let rounds = 0;
    let closure = 0;
    while (!past) {
        rounds += 1;
        for (const pair of ask) if (!scores.has(pair) && !(await judged(pair))) break;
        if (past) break;
        held = await standing();
        const judgedPairs = await paced(collected(scores, ([k, score]) => ({ a: k.slice(0, 16), b: k.slice(17), score })), pace);
        const heldPairs = await paced(collected(held, (k) => (scores.has(k) ? undefined : { a: k.slice(0, 16), b: k.slice(17), score: 1 })), pace);
        const apartPairs = await paced(collected(apart, (k) => [k.slice(0, 16), k.slice(17)] as const), pace);
        const read = [...judgedPairs, ...heldPairs];
        forms = await paced(shortFormsWork(views, call.canonicals, (function* () { for (const s of read) if (s.score > identity.threshold) yield [s.a, s.b] as const; })()), pace);
        const inputs = { types, scores: read, vetoes, links, apart: apartPairs, shortForms: forms };
        // Past its rounds, the pairs the closure still names are read as an operation reads a pair no step judged: not the same.
        result = await paced(rounds < CLOSURE_ROUNDS ? classesWork(inputs, { ...CLASS_BOUNDS, threshold: identity.threshold }) : settledWork(inputs, identity.threshold), pace);
        const needs = await paced(collected(result.needs, ([a, b]) => (scores.has(pairKey(a, b)) || held.has(pairKey(a, b)) ? undefined : pairKey(a, b))), pace);
        // A parted group's pairs the candidates or the proposals named, asked now as the first round would have.
        const reopened = documented.pairs.size === 0 ? []
            : await paced(collected(pairs, (k) => (documented.pairs.has(k) && !held.has(k) && !scores.has(k) ? k : undefined)), pace);
        if (needs.length === 0 && reopened.length === 0) break;
        closure += needs.length;
        ask = reopened.length === 0 ? needs : await pacedSort([...new Set([...reopened, ...needs])], ascending, pace);
    }

    const counts: IdentityStepCounts = {
        pages: call.pages.length, nodes: views.size, candidates: candidates.pairs.size, proposed: asked, pairs: pairs.length, closure, rounds,
        passes, cached, modelMs: Math.round(spent), pagesUnread: call.pagesUnread,
    };
    const answer = { fingerprint, keys: newKeys, judgments: newJudgments, proposals: newProposals, counts };
    if (past || result === null) return { ...answer, stale: { keys: [], judgments: [], proposals: [] }, publication: null };
    // The state keeps the documents' pairs that stood as read the same, so that an operation's classes read them as the step's did.
    for (const k of held) if (!scores.has(k)) scores.set(k, 1);
    const judgedInOrder = await pacedSort([...scores.keys()], ascending, pace);
    const state: StepState = {
        threshold: identity.threshold, types: [...views.values()].map((v) => [v.id, v.type] as const),
        scores: await paced(collected(judgedInOrder, (k) => [k.slice(0, 16), k.slice(17), scores.get(k)!] as const), pace),
        apart: await paced(collected(await pacedSort([...apart], ascending, pace), (k) => [k.slice(0, 16), k.slice(17)] as const), pace),
        shapes: await paced(collected(views.values(), (v) => (shapes.has(v.id) ? [v.id, shapes.get(v.id)!] as const : undefined)), pace),
        shortForms: await paced(collected(forms, (f) => [f.id, f.names] as const), pace),
    };
    const stands = (s: WindowSource) => sourceStands(call.present, s);
    /** The keys of the rows `stale` finds, `pace` awaited before each row read. */
    const staleOf = async <R>(rows: ReadonlyMap<string, R>, stale: (row: R) => boolean): Promise<string[]> => {
        const out: string[] = [];
        for (const [key, row] of rows) {
            await pace();
            if (stale(row)) out.push(key);
        }
        return out;
    };
    const staleJudgments = await staleOf(judgments.open, (r) => r.runtime !== fingerprint || !r.sources.every(stands));
    const staleProposals = await staleOf(proposals.open, (r) => r.runtime !== fingerprint || !stands(r.source));
    return {
        ...answer,
        stale: {
            keys: await pacedSort([...index.unopenable, ...[...index.open.keys()].filter((k) => !indexed.has(k))], ascending, pace),
            judgments: await pacedSort([...judgments.unopenable, ...staleJudgments], ascending, pace),
            proposals: await pacedSort([...proposals.unopenable, ...staleProposals], ascending, pace),
        },
        publication: {
            links: result.links, state: await sealArchivePaced(keys, deps.random, workspace, 'state', STATE_KEY(keys), state, pace),
            names: await publishedNames(keys, call.generation, await paced(collected(views.values(), (v) => ({ id: v.id, type: v.type, shape: shapes.get(v.id) ?? 0 })), pace),
                call.canonicals, ((roots) => (id: string) => roots.get(id) ?? id)(new Map(result.links.map((l) => [l.id, l.root]))), pace),
        },
    };
}
