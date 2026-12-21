// TEST MATERIAL ONLY. The steps a piece of code takes, counted rather than timed, for the lessons that a computation and a frame's layout
// take the same steps whatever they hold (computation.test.ts, layout.test.ts): each function's calls, each loop's turns and each branch
// of an `if`, as V8's precise coverage counts them -- an early exit or a turn a value decides shows there --, and in the functions a lesson
// names whole every range V8 counts, an expression's arms among them (a `?:`, an `&&`). The masker's boundary keeps its own suites from the
// inspector and from every package (.dependency-cruiser.cjs, masker-loads-no-module-by-name), so its steps are counted from here; its
// builtin calls and reads, from its own suites (services/masker/src/testing/work.ts).

import { readFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import ts from 'typescript';

// The optimizing compilers off for the process that counts: a function they inline into its caller stops counting its own calls, and one
// they compile midway counts its steps one way before and another after; the interpreter and the baseline compiler count each step.
setFlagsFromString('--no-opt');
setFlagsFromString('--no-maglev');

const session = new Session();

/** One message of the inspector, answered before it returns: a session on this thread answers in the call. */
function post<T>(method: string, params?: object): T {
    let answer: { readonly error: Error | null; readonly result: T } | null = null;
    session.post(method, params, (error, result) => { answer = { error, result: result as T }; });
    const given = answer as { readonly error: Error | null; readonly result: T } | null;
    if (given === null) throw new Error(`the inspector answered ${method} after its call`);
    if (given.error !== null) throw given.error;
    return given.result;
}

// Counted from this module's load: a function compiled before the counting began counts its calls alone, never its steps, so a lesson
// imports this module before the modules it counts, and blockCounts refuses a function of theirs that ran uncounted so.
session.connect();
post('Profiler.enable');
post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

type Coverage = {
    readonly result: ReadonlyArray<{
        readonly url: string;
        readonly functions: ReadonlyArray<{ readonly functionName: string; readonly isBlockCoverage: boolean; readonly ranges: ReadonlyArray<{ readonly startOffset: number; readonly endOffset: number; readonly count: number }> }>;
    }>;
};

/** A module's steps' places in its source, by its URL: each loop's body and each branch of an `if`, as the parser reads them. */
const stepPlaces = new Map<string, ReadonlySet<string>>();
function stepsOf(url: string): ReadonlySet<string> {
    const known = stepPlaces.get(url);
    if (known !== undefined) return known;
    const text = readFileSync(fileURLToPath(url), 'utf8');
    const source = ts.createSourceFile(url, text, ts.ScriptTarget.Latest, true);
    const places = new Set<string>();
    const add = (node: ts.Node): void => { places.add(`${node.getStart(source)}-${node.end}`); };
    const visit = (node: ts.Node): void => {
        if (ts.isIterationStatement(node, false)) add(node.statement);
        if (ts.isIfStatement(node)) { add(node.thenStatement); if (node.elseStatement !== undefined) add(node.elseStatement); }
        ts.forEachChild(node, visit);
    };
    visit(source);
    stepPlaces.set(url, places);
    return places;
}

/**
 * `run`, and how many times each step of the modules whose path ends with one of `modules` ran in it, one line a step: its module, its
 * function, its place in the source and its count -- a function's calls, a loop's turns, an `if`'s branches, and in the functions `whole`
 * names every range V8 counts, an expression's arms among them. Two runs whose code took the same steps give the same lines.
 */
export function blockCounts<T>(modules: readonly string[], run: () => T, whole: readonly string[] = []): { readonly result: T; readonly blocks: readonly string[] } {
    post<Coverage>('Profiler.takePreciseCoverage');
    const result = run();
    const { result: scripts } = post<Coverage>('Profiler.takePreciseCoverage');
    const read = scripts.filter((script) => modules.some((m) => script.url.endsWith(m)));
    const uncounted = read.flatMap((script) => script.functions.filter((fn) => !fn.isBlockCoverage && (fn.ranges[0]?.count ?? 0) > 0).map((fn) => `${script.url} ${fn.functionName}`));
    if (uncounted.length > 0) throw new Error(`compiled before the counting began, their steps not counted: ${uncounted.join(', ')}`);
    const blocks = read.flatMap((script) => {
        const steps = stepsOf(script.url);
        return script.functions.flatMap((fn) => fn.ranges.filter((r, at) => at === 0 || whole.includes(fn.functionName) || steps.has(`${r.startOffset}-${r.endOffset}`)).map((r) =>
            `${modules.find((m) => script.url.endsWith(m))} ${fn.functionName} ${r.startOffset}-${r.endOffset} ${r.count}`));
    });
    return { result, blocks };
}
