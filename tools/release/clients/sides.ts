// Whose each folder of a release is: a client's, the server's, or both's; and which of its suites put the one before the other. All of it
// is read from what the release's modules import, never written down, so that a package that changes sides, or a new suite, is seen by the
// next run.
//
// A CLIENT is what somebody calls -- an app, the CLI with its local MCP among them, the TypeScript SDK, a Python project among the packages
// -- with every package it loads. THE SERVER is every module of the services, whatever starts it, with every package they load. A package that
// neither loads belongs to nobody, and is refused by its name rather than left out of the reading. A suite and a module of a testing/ folder
// are the lessons': what they load says nothing of a side.

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import ts from 'typescript';

/** What stops the command before it runs anything, in the words of what to do. */
export class NotRunnable extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'NotRunnable';
    }
}

const SUITE = /\.test\.ts$/;
/** A module of the lessons': a suite, or what suites alone import. */
const OF_THE_LESSONS = /\.test\.ts$|(^|\/)testing\//;
const TYPESCRIPT_SDK = 'packages/sdk';

/**
 * What a module loads as it runs, by its text: the specifier of each import but an `import type`'s, for Node loads a module of which types
 * alone are named one by one; and each specifier that is computed; and whether the module calls a `listen`.
 */
type Loads = { readonly specifiers: readonly string[]; readonly computed: readonly string[]; readonly listens: boolean };

const read = new Map<string, Loads>();

function loadsOf(file: string): Loads {
    const known = read.get(file);
    if (known !== undefined) return known;
    const specifiers: string[] = [];
    const computed: string[] = [];
    let listens = false;
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }, false, ts.ScriptKind.TS);
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) {
            if (node.importClause?.isTypeOnly !== true) specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
        } else if (ts.isExportDeclaration(node)) {
            if (node.moduleSpecifier !== undefined && !node.isTypeOnly) specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
        } else if (ts.isCallExpression(node)) {
            const [argument] = node.arguments;
            if (node.expression.kind === ts.SyntaxKind.ImportKeyword && argument !== undefined) {
                if (ts.isStringLiteralLike(argument)) specifiers.push(argument.text);
                else computed.push(argument.getText(source));
            }
            if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'listen') listens = true;
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    const loads = { specifiers, computed, listens };
    read.set(file, loads);
    return loads;
}

/** The modules of the repository a module loads, each where its links end, as Node keeps it: two folders that are one are one. */
function loadedBy(file: string): readonly string[] {
    return loadsOf(file).specifiers.filter((specifier) => specifier.startsWith('.')).map((specifier) => join(dirname(file), specifier)).filter((target) => target.endsWith('.ts') && existsSync(target)).map((target) => realpathSync(target));
}

/** Every module `entries` load, themselves among them. */
function closure(entries: readonly string[]): ReadonlySet<string> {
    const seen = new Set<string>();
    const open = [...entries];
    for (let file = open.pop(); file !== undefined; file = open.pop()) {
        if (seen.has(file)) continue;
        seen.add(file);
        open.push(...loadedBy(file));
    }
    return seen;
}

/** The files below a folder of a tree that `takes` takes, by their paths from the tree: a link is not walked into. */
function filesBelow(tree: string, folder: string, takes: (name: string) => boolean): readonly string[] {
    if (!existsSync(join(tree, folder))) return [];
    return readdirSync(join(tree, folder), { withFileTypes: true }).flatMap((entry) => {
        const path = `${folder}/${entry.name}`;
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesBelow(tree, path, takes);
        return entry.isFile() && takes(entry.name) ? [path] : [];
    }).sort();
}

const productModules = (tree: string, folder: string): readonly string[] => filesBelow(tree, folder, (name) => name.endsWith('.ts')).filter((path) => !OF_THE_LESSONS.test(path));

/** The folder of a tree a module belongs to: a package, a service or an app. */
const folderOf = (path: string): string => path.split('/').slice(0, 2).join('/');

/** Whether a module is of what somebody calls, in TypeScript. */
const called = (path: string): boolean => path.startsWith('apps/') || path.startsWith(`${TYPESCRIPT_SDK}/`);

/** Whose the folders of a release are, each by its path from the tree. */
export type Sides = {
    /** What the clients alone load. */
    readonly clients: readonly string[];
    /** What the server alone loads. */
    readonly server: readonly string[];
    /** What both load: each side has it at its own release. */
    readonly shared: readonly string[];
};

/** The sides of a release, `tree` its files. */
export function sidesOf(tree: string): Sides {
    const root = realpathSync(tree);
    const loads = (paths: readonly string[], whose: string): ReadonlySet<string> => {
        if (paths.length === 0) throw new NotRunnable(`${tree} holds no module of ${whose}`);
        const files = [...closure(paths.map((path) => join(root, path)))];
        for (const file of files) {
            const [computed] = loadsOf(file).computed;
            if (computed !== undefined && !OF_THE_LESSONS.test(relative(root, file))) throw new NotRunnable(`${relative(root, file)} loads import(${computed}), whose module no reading of its imports tells: whose it is cannot be said`);
        }
        return new Set(files.map((file) => folderOf(relative(root, file).split(sep).join('/'))));
    };
    const python = filesBelow(root, 'packages', (name) => name === 'pyproject.toml').map((path) => dirname(path));
    if (python.length === 0) throw new NotRunnable(`${tree} holds no Python project among its packages, where the Python SDK is`);
    const clients = loads([...productModules(root, 'apps'), ...productModules(root, TYPESCRIPT_SDK)], `the clients, apps/ and ${TYPESCRIPT_SDK}/`);
    const server = loads(productModules(root, 'services'), 'the server, services/');
    const nobodys = productModules(root, 'packages').map(folderOf).filter((folder) => !clients.has(folder) && !server.has(folder));
    if (nobodys.length > 0) throw new NotRunnable(`${[...new Set(nobodys)].join(', ')}: neither a client nor the server loads it, and whose it is cannot be said (tools/release/clients/sides.ts)`);
    const alone = (one: ReadonlySet<string>, other: ReadonlySet<string>) => [...one].filter((folder) => !other.has(folder));
    return { clients: [...alone(clients, server), ...python].sort(), server: alone(server, clients).sort(), shared: [...clients].filter((folder) => server.has(folder)).sort() };
}

/** The product's modules that open a listener, each service's: what a lesson runs when it starts a real server. */
export function listeners(tree: string): ReadonlyMap<string, readonly string[]> {
    const found = new Map<string, string[]>();
    for (const path of productModules(tree, 'services')) {
        if (loadsOf(join(tree, path)).listens) found.set(folderOf(path), [...(found.get(folderOf(path)) ?? []), path]);
    }
    return found;
}

/**
 * The suites of a release that load what somebody calls and, of each service, a module that opens a listener: those that may put the one
 * before the other. They are in tools/, where alone a suite may load both: one in a folder of a side goes with it. A suite that loads a
 * client's package alone, to write by hand what a client would, is not one of them.
 */
export function suitesOf(tree: string): readonly string[] {
    const root = realpathSync(tree);
    const services = [...listeners(root).values()];
    if (services.length === 0) throw new NotRunnable(`${tree} holds no service that opens a listener`);
    const suites = filesBelow(root, 'tools', (name) => SUITE.test(name)).filter((suite) => {
        const loaded = [...closure([join(root, suite)])].map((file) => relative(root, file).split(sep).join('/')).filter((path) => !OF_THE_LESSONS.test(path));
        return loaded.some((path) => called(path)) && services.every((modules) => modules.some((module) => loaded.includes(module)));
    });
    if (suites.length === 0) throw new NotRunnable(`${tree} holds no suite that loads both a client and what starts the server`);
    return suites;
}
