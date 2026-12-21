// The masker's reachable closure, and the core's: every module a service reaches, through any module between, wherever it
// sits in the repository. The masker's is what gate 2's law reads (tools/boundaries.test.ts), since a module outside the
// masker that hands on a load is the masker's load, and what the real model's job in CI reads a change against. The core's
// is what the core's loader law and the law that the core's configuration names no masker secret read
// (tools/custody/coreHoldsNoKey.test.ts): a relay in a package the core imports can load the masker's secret store into the
// core's process, past a law that reads services/core/ alone. Both are read off the cruise gate 2 runs, so the closures and
// the rules are one resolution: what the cruise follows a closure holds, and what it cannot follow is the law's to refuse.
// The core's starts from its product code, which is what its process loads; its suites are core-reaches-no-masker's. A
// file a service reads at run time without importing it (a list, a manifest, the vectors) is no module, and not here.
// Usage: tools/node tools/boundaries/maskerClosure.ts [core] -- the masker's closure's modules, or the core's, one a line.

import { join } from 'node:path';
import { cruise, type ICruiseResult, type IDependency } from 'dependency-cruiser';
import extractDepcruiseOptions from 'dependency-cruiser/config-utl/extract-depcruise-options';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { invokedAsScript } from '../script.ts';

/** Where the masker's closure starts: every module under it, as the masker's rules read their `from`. */
export const MASKER = 'services/masker/';
/** Where the core's closure starts: its product modules under it. */
export const CORE = 'services/core/';

/** A module of the core's product code: under CORE, of a code extension Node loads, not a suite and not a suite's helper. */
export function isCoreProduct(source: string): boolean {
    return source.startsWith(CORE) && /\.(ts|mts|cts|js|mjs|cjs)$/.test(source) && !/(\.test\.[cm]?[tj]s$|(^|\/)testing\/)/.test(source);
}

/** The roots gate 2 cruises (tools/check-boundaries): the closures are read off the cruise the gate runs. */
const ROOTS = ['services', 'packages', 'apps'];

/** What a service reaches, each list sorted. */
export type Closure = {
    /** The repository's modules, by their paths from its root: the service's own and those outside it. */
    readonly modules: readonly string[];
    /** Node's own modules, as the cruise names them. */
    readonly builtins: readonly string[];
    /** Modules under node_modules. */
    readonly packages: readonly string[];
    /** Specifiers that resolved to nothing, a package not installed among them. */
    readonly unresolved: readonly string[];
};

/** The graph of the tree at `repo`, by the cruise gate 2 runs there. */
export async function treeCruise(repo: string): Promise<ICruiseResult> {
    const tsConfig = join(repo, 'tsconfig.json');
    const options = await extractDepcruiseOptions(join(repo, '.dependency-cruiser.cjs'));
    // The configuration names its tsconfig from the working directory; the tree's own, wherever the caller stands.
    const { output } = await cruise(ROOTS, { ...options, baseDir: repo, tsConfig: { fileName: tsConfig } }, {},
        { tsConfig: extractTSConfig(tsConfig) });
    if (typeof output === 'string') throw new Error('the cruise gave a report, not a result');
    return output;
}

/**
 * What the modules `starts` reach in a cruise's graph, each with the path it is first reached by, the starts among them:
 * along every dependency the cruise resolved, or along those `follows` takes. The one walk every closure is read with.
 */
export function reach(result: ICruiseResult, starts: readonly string[], follows: (source: string, d: IDependency) => boolean = () => true): Map<string, readonly string[]> {
    const modules = new Map(result.modules.map((m) => [m.source, m]));
    const paths = new Map<string, readonly string[]>(starts.map((s) => [s, [s]]));
    // A map iterates what is added to it while it is iterated: this is the breadth-first walk, to its end.
    for (const [source, path] of paths) {
        for (const d of modules.get(source)?.dependencies ?? []) {
            if (!paths.has(d.resolved) && follows(source, d)) paths.set(d.resolved, [...path, d.resolved]);
        }
    }
    return paths;
}

/** What the cruise's modules that `startsHere` names reach, along every dependency it resolved, sorted by kind. */
export function closureOf(result: ICruiseResult, startsHere: (source: string) => boolean): Closure {
    const modules = new Map(result.modules.map((m) => [m.source, m]));
    const reached = reach(result, result.modules.map((m) => m.source).filter(startsHere));
    const closure: Record<keyof Closure, string[]> = { modules: [], builtins: [], packages: [], unresolved: [] };
    for (const source of [...reached.keys()].sort()) {
        const m = modules.get(source);
        const kind = m?.coreModule ? 'builtins' : m?.couldNotResolve ? 'unresolved' : /(^|\/)node_modules\//.test(source) ? 'packages' : 'modules';
        closure[kind].push(source);
    }
    return closure;
}

/** The masker's reachable closure in the tree at `repo`, by the cruise gate 2 runs there. */
export async function maskerClosure(repo: string): Promise<Closure> {
    return closureOf(await treeCruise(repo), (source) => source.startsWith(MASKER));
}

/** The core's reachable closure in the tree at `repo`: what its product code reaches, by the same cruise and the same walk. */
export async function coreClosure(repo: string): Promise<Closure> {
    return closureOf(await treeCruise(repo), isCoreProduct);
}

if (invokedAsScript(import.meta.filename)) {
    const repo = join(import.meta.dirname, '..', '..');
    const { modules } = process.argv[2] === 'core' ? await coreClosure(repo) : await maskerClosure(repo);
    process.stdout.write(modules.map((m) => `${m}\n`).join(''));
}
