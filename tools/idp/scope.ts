// When the live identity provider's job must run the oracle (.github/workflows/ci.yml, idp-live): on a change that can move one of its
// outcomes -- a module the oracle or the realm as code reaches, through any module between, the core's port and its closure among them,
// read off the code; any file under tools/idp/; the workflow; the Node shim the job runs every script with; what npm reads at the root as
// it installs (package.json, package-lock.json, and a shrinkwrap, a project .npmrc or a binding.gyp, none kept); and the package.json of
// every directory between a module of it and the root, which Node reads. The change is the one the real model's job reads
// (tools/gold/scope.ts, changeOf), and anything it cannot read runs the oracle. The closure is a walk of each module's static imports, as
// TypeScript's parser reads them, with no dependency, so that the summary computes it again on its own (account.ts); tools/idp/scope.test.ts
// holds it to gate 2's cruise and refuses a module that loads by a path or a name the walk cannot follow. Outside it, for no change to them
// moves an outcome: the exchange's route and its composition, and the session store; the suites hold the double the oracle checks.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, posix, relative } from 'node:path';
import { changeOf, type Change } from '../gold/scope.ts';

/** Where the oracle's reach starts: the realm's application and the oracle itself. */
export const IDP_ENTRIES: readonly string[] = ['tools/idp/apply.ts', 'tools/idp/oracle.ts'];

/** Beside the closure's modules, the paths a change to which runs the oracle: a directory ends with '/'. */
export const IDP_ALWAYS: readonly string[] = [
    'tools/idp/',
    '.github/workflows/ci.yml',
    'tools/node',
    // How the change is read, which the job's decision and the summary's take from the real model's: one copy.
    'tools/gold/scope.ts',
];

/**
 * What npm install reads at the repository's root, and so what decides the packages the oracle runs with or what runs at
 * the install: a binding.gyp there has npm run node-gyp for the root project.
 */
export const IDP_NPM: readonly string[] = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc', 'binding.gyp'];

/**
 * The package.json of every directory between a module of `closure` and the repository's root: Node reads the nearest
 * one for how it loads the module -- its `type`, its `imports` --, so one added there moves how the oracle runs, as a
 * `"type": "commonjs"` beside the port makes the oracle fail at its load.
 */
export function idpManifests(closure: ReadonlySet<string>): Set<string> {
    const manifests = new Set<string>();
    for (const module of closure) {
        for (let dir = posix.dirname(module); dir !== '.'; dir = posix.dirname(dir)) manifests.add(`${dir}/package.json`);
    }
    return manifests;
}

/** The modules the entries reach, by their paths from the repository's root, and what was not walked into. */
export type IdpClosure = { readonly modules: readonly string[]; readonly outside: readonly string[] };

/** The specifiers a module's static imports name: `import … from`, `export … from`, a bare `import '…'`, `import('…')`. */
export function importSpecifiers(source: string): string[] {
    // Comments first, so an example in one is no import: a block comment, and a line comment that starts a line or
    // follows a blank -- never the `//` of a URL inside a string.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
    const found: string[] = [];
    for (const pattern of [/\bfrom\s*['"]([^'"\n]+)['"]/g, /\bimport\s*['"]([^'"\n]+)['"]/g, /\bimport\s*\(\s*(?:'([^'\n]+)'|"([^"\n]+)"|`([^`$\n]+)`)/g]) {
        for (const match of code.matchAll(pattern)) found.push((match[1] ?? match[2] ?? match[3]) as string);
    }
    return found;
}

/** What the modules `entries` reach in the tree at `repo`, walking their relative imports; the rest named, not walked. */
export function idpClosure(repo: string, entries: readonly string[] = IDP_ENTRIES): IdpClosure {
    const modules = new Set<string>();
    const outside = new Set<string>();
    const todo = [...entries];
    while (todo.length > 0) {
        const module = todo.pop() as string;
        if (modules.has(module)) continue;
        const file = join(repo, module);
        if (!existsSync(file)) throw new Error(`${module} is named by an import and is no file of the tree`);
        modules.add(module);
        for (const specifier of importSpecifiers(readFileSync(file, 'utf8'))) {
            if (!specifier.startsWith('.')) {
                outside.add(specifier);
                continue;
            }
            const reached = relative(repo, normalize(join(dirname(file), specifier)));
            if (reached.startsWith('..')) throw new Error(`${module} imports ${specifier}, outside the repository`);
            todo.push(reached.split('\\').join('/'));
        }
    }
    return { modules: [...modules].sort(), outside: [...outside].sort() };
}

/** The files of `changed` that run the oracle: in the closure, under a path of IDP_ALWAYS, one of IDP_NPM, or a manifest of it. */
export function idpTouchedBy(changed: readonly string[], closure: ReadonlySet<string>): string[] {
    const manifests = idpManifests(closure);
    return changed.filter((f) => closure.has(f) || IDP_NPM.includes(f) || manifests.has(f) || IDP_ALWAYS.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)));
}

/** Whether the oracle must run on a change, and why: the files of it the rule above names. */
export type IdpScope = Change & { readonly required: boolean; readonly reason: string; readonly touched: readonly string[] };

/** Whether the oracle must run on the change `env` names in `repo`, given the oracle's closure. */
export function idpScopeOf(repo: string, env: NodeJS.ProcessEnv, closure: ReadonlySet<string>): IdpScope {
    const change = changeOf(repo, env);
    if (change.files === null) {
        return { ...change, required: true, reason: `no change could be read (${change.how}): the live identity provider runs`, touched: [] };
    }
    const touched = idpTouchedBy(change.files, closure);
    const reason = touched.length > 0
        ? `${touched.length} of the ${change.files.length} files changed reach the live identity provider's oracle (${change.how}): it runs`
        : `none of the ${change.files.length} files changed reaches the live identity provider's oracle (${change.how}): it does not run`;
    return { ...change, required: touched.length > 0, reason, touched };
}
