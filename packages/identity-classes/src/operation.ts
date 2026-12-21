// What an administrator's operation on a project's classes writes, and the classes it leaves, one function of the operation, the inputs,
// the types, the scores the last identity step judged, the pairs of names it read apart, which hold at every union whatever an operation
// makes of the types, and the short forms it found, read again on the operation's inputs: an unmerge's
// vetoes between its members and the rest of the one class they stand in; a veto unless one no unmerge wrote stands on its pair; a link
// unless one on its pair holds where it stands with its type or none, written with its type where its sides are of two types or it names
// theirs; a removal lifting the vetoes of an unmerge's cut that stand; an erasure writing nothing. Every pair the closure names that no
// step judged is read as not the same: an operation unites nothing the judge did not read. The masker computes it, paced, with the state it
// opens (identity.classes).

import type { ClassesOperation, ClassesRefusal, IdentityClassesAnswer, StepInput } from '../../masker-wire/src/index.ts';
import { CLASS_BOUNDS, classesWork, unmergeVetoes, type Classes, type ClassInputs, type IdentityClass, type JudgedPair, type ManualLink, type PairInput } from './classes.ts';
import { Units, type Work } from './paced.ts';

/**
 * What an operation is computed of: the types (a node's its detected majority), the step's scores, pairs of names apart and short forms,
 * the inputs, the version.
 */
export type OperationInputs = {
    readonly types: ReadonlyMap<string, string>; readonly scores: readonly JudgedPair[]; readonly apart: ClassInputs['apart']; readonly threshold: number;
    readonly shortForms?: ClassInputs['shortForms']; readonly inputs: readonly StepInput[]; readonly version: number; readonly operation: ClassesOperation;
};

/** What the operation writes and leaves, but the state the masker seals and the keys it computes of the classes left. */
export type OperationOutcome = Omit<IdentityClassesAnswer, 'state' | 'names'>;

const REFUSED_LINK = { veto: 'link_across_veto', size: 'class_too_large', type: 'link_type' } as const;

/**
 * The classes of the inputs with the scores, each pair the closure names and no step judged read as not the same, to a fixed point: its
 * rounds' classes on one count of units, run paced past the identity step's own rounds.
 */
export function* settledWork(input: ClassInputs, threshold: number): Work<Classes> {
    const units = new Units();
    const scores = [...input.scores];
    for (;;) {
        const out = yield* classesWork({ ...input, scores }, { ...CLASS_BOUNDS, threshold }, units);
        if (out.needs.length === 0) return out;
        for (const [a, b] of out.needs) {
            scores.push({ a, b, score: 0 });
            if (units.spent(1)) yield;
        }
    }
}

/** The classes `ids` stand in, an identity of no class in one of its own: each member's class read once, a unit of `units` a member. */
function* classesOfIds(result: Classes, ids: readonly string[], types: ReadonlyMap<string, string>, units: Units): Work<IdentityClass[]> {
    const classOf = new Map<string, IdentityClass>();
    for (const c of result.classes) {
        for (const m of c.members) {
            if (!classOf.has(m)) classOf.set(m, c);
            if (units.spent(1)) yield;
        }
    }
    const out = new Map<string, IdentityClass>();
    for (const id of ids) {
        const c = classOf.get(id) ?? { root: id, type: types.get(id)!, members: [id] };
        out.set(c.root, c);
    }
    return [...out.values()].sort((x, y) => (x.root < y.root ? -1 : 1));
}

const ordered = (pair: readonly [string, string]): [string, string] => (pair[0] < pair[1] ? [pair[0], pair[1]] : [pair[1], pair[0]]);

/** The operation's write and the classes after it, or its refusal, see the head of this file: each of its closures paced as settledWork paces. */
export function* operationOutcomeWork(o: OperationInputs): Work<OperationOutcome> {
    const { types, scores, apart, shortForms, threshold, operation, version } = o;
    // The inputs read once, a unit each: an operation carries every manual input of the project.
    const units = new Units();
    const [vetoes, links]: [PairInput[], ManualLink[]] = [[], []];
    for (const i of o.inputs) {
        if (i.kind === 'veto') vetoes.push({ a: i.a, b: i.b, version: i.version });
        else if (i.kind === 'link') links.push({ a: i.a, b: i.b, version: i.version, type: i.type });
        if (units.spent(1)) yield;
    }
    const none = (refusal: OperationOutcome['refusal']): OperationOutcome => ({ refusal, write: { vetoes: [], link: null, lifted: [] }, links: [], classes: [], refused: [] });
    const now = yield* settledWork({ types, scores, vetoes, links, apart, shortForms }, threshold);
    let write: OperationOutcome['write'] = { vetoes: [], link: null, lifted: [] };
    let shown: readonly string[] = [];
    if (operation.kind === 'unmerge') {
        const named = [...new Set(operation.members)].sort();
        const before = now.classes.find((c) => c.members.includes(named[0]!));
        const rest = before?.members.filter((m) => !named.includes(m)) ?? [];
        if (before === undefined || rest.length === 0 || !named.every((m) => before.members.includes(m))) return none('not_one_class');
        write = { vetoes: unmergeVetoes(named, rest), link: null, lifted: [] };
        shown = before.members;
    } else if (operation.kind === 'veto') {
        // An unmerge's veto on its pair is written again, the administrator's own, so that the unmerge's removal leaves it.
        const pair = ordered(operation.pair);
        const stands = o.inputs.some((i) => i.kind === 'veto' && i.a === pair[0] && i.b === pair[1] && !i.unmerge);
        write = { vetoes: stands ? [] : [pair], link: null, lifted: [] };
        shown = pair;
    } else if (operation.kind === 'link') {
        const pair = ordered(operation.pair);
        shown = pair;
        const said = links.find((l) => l.a === pair[0] && l.b === pair[1]);
        const holds = said !== undefined && !now.refused.some((r) => r.a === pair[0] && r.b === pair[1]);
        if (!holds || (operation.type !== null && operation.type !== said.type)) {
            // A new input, last in the state's order, with the type it names: its sides are the classes without what was said of its pair.
            const other = (x: { readonly a: string; readonly b: string }) => x.a !== pair[0] || x.b !== pair[1];
            const sides = (yield* settledWork({ types, scores, vetoes: vetoes.filter(other), links: links.filter(other), apart, shortForms }, threshold)).classes;
            const [ta, tb] = pair.map((id) => (sides.find((c) => c.members.includes(id))?.type ?? types.get(id)!));
            if (ta === tb && operation.type !== null && operation.type !== ta) return none('link_type');
            write = { vetoes: [], link: { pair, type: operation.type }, lifted: [] };
        }
    } else if (operation.kind === 'removal') {
        // The unmerge's vetoes that stand: written at the generation it published, and replaced since by no input on their pair.
        const cut = o.inputs.filter((i) => i.kind === 'veto' && i.unmerge && i.version === operation.unmerge).map((i): [string, string] => [i.a, i.b]);
        if (cut.length === 0) return none('unmerge_not_found');
        write = { vetoes: [], link: null, lifted: cut };
        shown = [...new Set(cut.flat())].sort();
    }
    const replaced = new Set([...write.vetoes, ...write.lifted].map(([a, b]) => `${a}:${b}`));
    const after = yield* settledWork({
        types, scores, apart, shortForms,
        vetoes: [...vetoes.filter((v) => !replaced.has(`${v.a}:${v.b}`)), ...write.vetoes.map(([a, b]) => ({ a, b, version }))],
        links: write.link === null ? links : [...links.filter((l) => l.a !== write.link!.pair[0] || l.b !== write.link!.pair[1]),
            { a: write.link.pair[0], b: write.link.pair[1], version, type: write.link.type }],
    }, threshold);
    if (operation.kind === 'link') {
        const [a, b] = ordered(operation.pair);
        const own = after.refused.find((r) => r.a === a && r.b === b);
        if (own !== undefined) return none(REFUSED_LINK[own.why]);
    }
    const classes = yield* classesOfIds(after, shown, types, units);
    const among = new Set(classes.flatMap((c) => c.members));
    const refused: ClassesRefusal[] = after.refused.filter((r) => among.has(r.a) || among.has(r.b));
    return { refusal: null, write, links: after.links, classes, refused };
}
