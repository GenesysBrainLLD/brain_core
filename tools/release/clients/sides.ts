// Whose each folder of a release is: a client's, the server's, or both's; and which of its suites put the one before the other. All of it
// is read from what the release's modules import, never written down, so that a package that changes sides, or a new suite, is seen by the
// next run. A name that leads to no file and to no package is refused, never passed over, and so is one that a module of the product
// computes; a module of the lessons' that computes one, or that runs a program, reaches what it writes the path of.
//
// A CLIENT is what somebody calls -- an app, whatever it is written in, the CLI with its local MCP among them, the TypeScript SDK, a Python
// project among the packages -- with every package it loads. THE SERVER is every service, whatever starts it, with every package they load. A
// package that neither loads belongs to nobody, and is refused by its name rather than left out of the reading. A suite and a module of a
// testing/ folder are the lessons': what they load says nothing of a side.

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { isBuiltin } from 'node:module';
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
/** What Node runs, by its name. */
export const MODULE = /\.[cm]?[jt]s$/;
/** A module of the lessons': a suite, or what suites alone import. */
const OF_THE_LESSONS = /\.test\.[cm]?[jt]s$|(^|\/)testing\//;
const TYPESCRIPT_SDK = 'packages/sdk';
/** Node's modules that make a server: one that calls a `listen` and names none of them calls another's, such as a database's. */
const MAKES_A_SERVER = /^(node:)?(http|https|http2|net|tls)$/;

/**
 * What a module loads as it runs, by its text: the specifier of each import but an `import type`'s, for Node loads a module of which types
 * alone are named one by one, and of each `require`; and each specifier that is computed; whether it opens a server; and the texts it writes,
 * joined as the parts of a path are. Any other file loads nothing.
 */
type Loads = { readonly specifiers: readonly string[]; readonly computed: readonly string[]; readonly listens: boolean; readonly texts: string };

const NOTHING: Loads = { specifiers: [], computed: [], listens: false, texts: '' };
const read = new Map<string, Loads>();

function loadsOf(file: string): Loads {
    const known = MODULE.test(file) ? read.get(file) : NOTHING;
    if (known !== undefined) return known;
    const [specifiers, types, computed, texts]: [string[], string[], string[], string[]] = [[], [], [], []];
    let calls = false;
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }, false, ts.ScriptKind.TS);
    const visit = (node: ts.Node): void => {
        // The name in one of these is no text the module writes, and a type's says nothing that runs.
        if (ts.isImportDeclaration(node)) {
            (node.importClause?.isTypeOnly === true ? types : specifiers).push((node.moduleSpecifier as ts.StringLiteral).text);
            return;
        }
        if (ts.isExportDeclaration(node)) {
            if (node.moduleSpecifier !== undefined && !node.isTypeOnly) specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
            return;
        }
        if (ts.isImportTypeNode(node)) return;
        if (ts.isCallExpression(node)) {
            const [argument] = node.arguments;
            if ((node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) && argument !== undefined) {
                if (ts.isStringLiteralLike(argument)) specifiers.push(argument.text);
                else computed.push(node.getText(source));
            }
            calls ||= ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'listen';
        } else if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
            texts.push(node.text);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    const loads = { specifiers, computed, listens: calls && [...specifiers, ...types].some((name) => MAKES_A_SERVER.test(name)), texts: texts.join('/') };
    read.set(file, loads);
    return loads;
}

/** A tree as its modules are read: where it is, its links followed; the packages npm installs in it, by their names; and what each module read so far loads. */
type Tree = { readonly root: string; readonly installed: ReadonlySet<string>; readonly loaded: Map<string, readonly string[]> };

function treeAt(tree: string): Tree {
    const { packages = {} } = JSON.parse(readFileSync(join(tree, 'package-lock.json'), 'utf8')) as { readonly packages?: Readonly<Record<string, { readonly link?: boolean }>> };
    const [, ...installed] = Object.entries(packages).flatMap(([path, { link = false }]) => (path === '' ? [path] : link ? [] : [path.replace(/^.*node_modules\//, '')]));
    return { root: realpathSync(tree), installed: new Set(installed), loaded: new Map() };
}

/** The path of a file from its tree, written as git writes it. */
const from = ({ root }: Tree, file: string): string => relative(root, file).split(sep).join('/');

/** The files of the repository a module loads, each where its links end, as Node keeps it: two folders that are one are one. */
function loadedBy(tree: Tree, file: string): readonly string[] {
    const known = tree.loaded.get(file);
    if (known !== undefined) return known;
    const loaded = loadsOf(file).specifiers.flatMap((specifier) => {
        // What follows a path's name has Node load the file once more.
        const target = join(dirname(file), specifier.replace(/[?#].*$/, ''));
        if (specifier.startsWith('.') && existsSync(target)) return [realpathSync(target)];
        const [scope = '', name = ''] = specifier.split('/');
        if (isBuiltin(specifier) || tree.installed.has(scope.startsWith('@') ? `${scope}/${name}` : scope)) return [];
        throw new NotRunnable(`${from(tree, file)} loads ${specifier}, which is no file that is there, no module of Node's and no package its lock installs: what it loads cannot be said (tools/release/clients/sides.ts)`);
    });
    tree.loaded.set(file, loaded);
    return loaded;
}

/** Every module `entries` load, themselves among them. */
function closure(tree: Tree, entries: readonly string[]): ReadonlySet<string> {
    const seen = new Set<string>();
    const open = [...entries];
    for (let file = open.pop(); file !== undefined; file = open.pop()) {
        if (seen.has(file)) continue;
        seen.add(file);
        open.push(...loadedBy(tree, file));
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

const productModules = (tree: string, folder: string): readonly string[] => filesBelow(tree, folder, (name) => MODULE.test(name)).filter((path) => !OF_THE_LESSONS.test(path));

/** The folder of a tree a file belongs to: a package, a service or an app; and those of one of the three, whatever each holds. */
const folderOf = (path: string): string => path.split('/').slice(0, 2).join('/');
const foldersIn = (tree: string, kind: 'apps' | 'packages' | 'services'): readonly string[] => (existsSync(join(tree, kind)) ? readdirSync(join(tree, kind), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => `${kind}/${name}`) : []);

/** Whose the folders of a release are, each by its path from the tree. */
export type Sides = {
    /** What the clients alone load. */
    readonly clients: readonly string[];
    /** What the server alone loads. */
    readonly server: readonly string[];
    /** What both load: each side has it at its own release. */
    readonly shared: readonly string[];
};

/** The Python projects among a tree's packages, each by its folder; and all that somebody calls, those among it. */
const pythonIn = (root: string): readonly string[] => filesBelow(root, 'packages', (name) => name === 'pyproject.toml').map((path) => dirname(path));
const calledIn = (root: string): readonly string[] => [...foldersIn(root, 'apps'), TYPESCRIPT_SDK, ...pythonIn(root)];

/** The sides of a release, `tree` its files. */
export function sidesOf(tree: string): Sides {
    const at = treeAt(tree);
    const loads = (paths: readonly string[], whose: string): ReadonlySet<string> => {
        if (paths.length === 0) throw new NotRunnable(`${tree} holds no module of ${whose}`);
        const files = [...closure(at, paths.map((path) => join(at.root, path)))];
        for (const file of files) {
            const [computed] = loadsOf(file).computed;
            if (computed !== undefined && !OF_THE_LESSONS.test(from(at, file))) throw new NotRunnable(`${from(at, file)} loads ${computed}, whose module no reading of its imports tells: whose it is cannot be said`);
        }
        return new Set(files.map((file) => folderOf(from(at, file))));
    };
    const python = pythonIn(at.root);
    if (python.length === 0) throw new NotRunnable(`${tree} holds no Python project among its packages, where the Python SDK is`);
    const clients = new Set([...foldersIn(at.root, 'apps'), ...loads([...productModules(at.root, 'apps'), ...productModules(at.root, TYPESCRIPT_SDK)], `the clients, apps/ and ${TYPESCRIPT_SDK}/`)]);
    const server = new Set([...foldersIn(at.root, 'services'), ...loads(productModules(at.root, 'services'), 'the server, services/')]);
    // One that holds a Python project, and no module, is that project's.
    const nobodys = foldersIn(at.root, 'packages').filter((folder) => !clients.has(folder) && !server.has(folder) && (productModules(at.root, folder).length > 0 || !python.some((project) => `${project}/`.startsWith(`${folder}/`))));
    if (nobodys.length > 0) throw new NotRunnable(`${nobodys.join(', ')}: neither a client nor the server loads it, and whose it is cannot be said (tools/release/clients/sides.ts)`);
    const twice = python.filter((folder) => server.has(folder));
    if (twice.length > 0) throw new NotRunnable(`${twice.join(', ')}: a Python project, a client's, whose folder holds modules the server loads: whose it is cannot be said (tools/release/clients/sides.ts)`);
    const alone = (one: ReadonlySet<string>, other: ReadonlySet<string>) => [...one].filter((folder) => !other.has(folder));
    return { clients: [...new Set([...alone(clients, server), ...python])].sort(), server: alone(server, clients).sort(), shared: [...clients].filter((folder) => server.has(folder)).sort() };
}

/** The product's modules that open a server, each service's: its own, and those of it that load a package's which opens one for whoever calls it. */
export function listeners(tree: string): ReadonlyMap<string, readonly string[]> {
    const at = treeAt(tree);
    const opens = (file: string): boolean => loadsOf(file).listens || loadedBy(at, file).some((target) => from(at, target).startsWith('packages/') && opens(target));
    const found = new Map<string, string[]>();
    for (const path of productModules(at.root, 'services')) {
        if (opens(join(at.root, path))) found.set(folderOf(path), [...(found.get(folderOf(path)) ?? []), path]);
    }
    return found;
}

/** The suites of a release that reach a client, or start a server. */
export type Suites = {
    /** Those that do both, each with the services it starts a server of: they may put the one before the other. */
    readonly crossing: ReadonlyMap<string, readonly string[]>;
    /** Those that reach a client, and are not seen to start a server: a program they start may, or what they load by a name they compute. */
    readonly others: readonly string[];
    /** Those that start a server and reach no client: what they send it they write by hand. */
    readonly byHand: readonly string[];
};

/**
 * The suites of a release that load what somebody calls, or write its path, as one does that runs it as a program or computes what it loads;
 * and which of them start a server: those of which a module of the lessons', the suite or one it loads, loads itself what opens one, and not
 * by a module of the product that has it for another reason. They are in tools/, where alone a suite may load both sides: one in a folder of a
 * side goes with it. A suite that loads a client's package alone, to write by hand what a client would, reaches none.
 */
export function suitesOf(tree: string): Suites {
    const at = treeAt(tree);
    const services = [...listeners(tree)];
    if (services.length === 0) throw new NotRunnable(`${tree} holds no service that opens a listener`);
    const called = calledIn(at.root);
    const paths = new RegExp(`(?<![\\w-])(${called.map((folder) => folder.replaceAll('.', '\\.')).join('|')})(?![\\w-])`);
    const products = (path: string): boolean => /^(apps|packages|services)\//.test(path) && !OF_THE_LESSONS.test(path);
    const crossing = new Map<string, readonly string[]>();
    const others: string[] = [];
    const byHand: string[] = [];
    for (const suite of filesBelow(at.root, 'tools', (name) => SUITE.test(name))) {
        const files = [...closure(at, [join(at.root, suite)])];
        const lessons = files.filter((file) => !products(from(at, file)));
        const ofOneCalled = (path: string): boolean => products(path) && called.some((folder) => path.startsWith(`${folder}/`));
        const reaches = files.some((file) => ofOneCalled(from(at, file))) || lessons.some((file) => paths.test(loadsOf(file).texts));
        const loaded = new Set(lessons.flatMap((file) => loadedBy(at, file)).map((file) => from(at, file)));
        const started = services.filter(([, modules]) => modules.some((module) => loaded.has(module))).map(([service]) => service);
        if (reaches && started.length > 0) crossing.set(suite, started);
        else if (reaches) others.push(suite);
        else if (started.length > 0) byHand.push(suite);
    }
    if (crossing.size === 0) throw new NotRunnable(`${tree} holds no suite that loads both a client and what starts the server`);
    return { crossing, others, byHand };
}
