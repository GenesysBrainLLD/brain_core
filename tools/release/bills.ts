// The bills of materials of a release: one CycloneDX 1.5 for each lock of the repository, made of the lock by the program that wrote it --
// npm sbom, uv export --, with nothing installed and no network. A release goes out with them (docs/architecture/releases.md).
//
//   tools/release-bills <folder>     a new folder, or an empty one
//
// THE LOCKS ARE FOUND, by what a file's name says, whatever tool writes it, and one that BILLS gives no name is refused by its own: a project
// added with a lock of its own goes out with its bill or not at all. EACH BILL IS HELD TO ITS LOCK before any is written: every package the
// lock names, once for each source it takes it from, at its version, and nothing else, whatever the program that made it was told by its
// settings to leave out.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { NotComparable, namedVersion, treeRead, writtenOf, type Version } from '../compare/release.ts';
import { repoFiles } from '../files.ts';
import { invokedAsScript } from '../script.ts';

const REPO = join(import.meta.dirname, '..', '..');
const COMMAND = 'release-bills';

/** What a release calls the bill of each lock, by the lock's path: `genesysbrain-<version>-<name>.cdx.json`. */
export const BILLS: Readonly<Record<string, string>> = Object.freeze({
    'package-lock.json': 'node',
    'packages/anchor/python/uv.lock': 'python-sdk',
    'services/masker/judge-runtime/uv.lock': 'masker-judge',
    'services/masker/ner-runtime/uv.lock': 'masker-ner',
    'services/masker/ner-runtime/cuda13/uv.lock': 'masker-ner-cuda13',
});

/**
 * The names that say a file pins packages, whoever writes it: a word of the file's name or of its folder's, lock or another tool's for it,
 * and pip's requirements and constraints; what ends as Go's and Swift's do; and the whole names of those that say nothing.
 */
const PINS = [
    /(^|[/._-])(py)?(lock|locks|locked|lockb|lockfile|shrinkwrap|freeze)([._-][^/]*|\/[^/]+)?$/i,
    /(^|[/._-])(requirements|constraints)([._-][^/]*|\/[^/]+)?\.txt$/i,
    /\.(sum|resolved)$/i,
    /(^|\/)(environment\.ya?ml|Manifest\.toml|maven_install\.json|verification-metadata\.xml|packages\.config|cpanfile\.snapshot|vendor\/modules\.txt)$/,
];
/** What a module, a page or a picture ends with: it pins nothing, whatever its name says. */
const NO_PINS = /\.([cm]?[jt]sx?|py|sh|sql|md|html|css|svg|png)$/i;

/** Where npm puts a package, below the project or below another one. */
const INSTALLED = 'node_modules/';

/** The place of the version of uv the CI runs, the one these bills are made with. */
const WORKFLOW = '.github/workflows/ci.yml';

/** What stops the command before it writes anything. */
export class NoBill extends Error {}

/** The members of a bill that are read or written here; the rest is as its program wrote it. */
type Component = { name: string; version?: string; purl?: string; licenses?: unknown; supplier?: unknown };
export type Bill = { metadata: { component: Component; tools: readonly { readonly vendor: string; readonly name: string; readonly version: string }[] }; components?: readonly Component[] };

/** The locks among a tree's files, each with its bill's name: refused where a lock has none, or a name no lock. */
export function locksIn(files: readonly string[]): readonly (readonly [string, string])[] {
    const locks = files.filter((file) => !NO_PINS.test(file) && PINS.some((name) => name.test(file)));
    const nameless = locks.filter((lock) => !Object.hasOwn(BILLS, lock));
    if (nameless.length > 0) throw new NoBill(`${nameless.join(', ')}: by its name a lock, with no bill, whose packages the release would not tell: name it in BILLS (tools/release/bills.ts), and in docs/architecture/releases.md; a file that pins nothing takes another name`);
    const gone = Object.keys(BILLS).filter((lock) => !locks.includes(lock));
    if (gone.length > 0) throw new NoBill(`${gone.join(', ')}: BILLS (tools/release/bills.ts) names its bill, and the lock is not there`);
    return locks.map((lock) => [lock, BILLS[lock] as string]);
}

/**
 * Every package a lock names but the project the lock is of, `name@version`, one in a folder of the repository among them, and as many times
 * as the sources it takes it from: a fork that kept the number is another package. npm's lock is JSON, each package by its folder, whose name
 * it is where no other is written, and a link to one beside it; uv's writes each package's name, version and source, in that order, the
 * project's own the folder it is in.
 */
export function packagesIn(lock: string, text: string): readonly string[] {
    const named = (packages: ReadonlyArray<readonly [string, string]>): readonly string[] => [...new Map(packages.map(([name, source]) => [`${name} ${source}`, name])).values()];
    if (lock.endsWith('package-lock.json')) {
        const { packages = {} } = JSON.parse(text) as { readonly packages?: Readonly<Record<string, { readonly name?: string; readonly version?: string; readonly link?: boolean; readonly integrity?: string; readonly resolved?: string }>> };
        const folder = (path: string): string => (path.includes(INSTALLED) ? path.slice(path.lastIndexOf(INSTALLED) + INSTALLED.length) : basename(path));
        return named(Object.entries(packages).flatMap(([path, { name = folder(path), version, link = false, integrity, resolved = '' }]) => (path === '' || link ? [] : [[`${name}@${version}`, integrity ?? resolved] as const])));
    }
    const read = [...text.matchAll(/^\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"\nsource = \{ (\w+ = "([^"]+)".*)\}$/gm)];
    if (read.length === 0 || read.length !== text.split('[[package]]').length - 1) throw new NoBill(`${lock}: a package of it says no name, version and source where they are read (tools/release/bills.ts)`);
    return named(read.flatMap(([, name, version, source = '', place]) => (place === '.' ? [] : [[`${name}@${version}`, source] as const])));
}

/** What a bill calls a package, `name@version`: by its address, which is its registry's name for it, and not the one it is taken under; by its name where it has none. */
const calledIn = ({ name, version, purl }: Component): string => (purl === undefined ? `${name}@${version}` : decodeURIComponent(purl.replaceAll(/^pkg:[^/]+\/|[?#].*$/g, '')));

/** What a bill does not say as its lock does: a package it leaves out, one the lock has not, one said more times than it is taken from a source. */
export function disagreements(lock: string, packages: readonly string[], { components = [] }: Bill): readonly string[] {
    const said = components.map(calledIn);
    const times = (list: readonly string[], one: string): number => list.filter((other) => other === one).length;
    return [...new Set([...packages, ...said])].flatMap((one) => {
        const [wanted, found] = [times(packages, one), times(said, one)];
        if (wanted === found) return [];
        if (wanted === 0) return [`${lock}: its bill holds ${one}, which the lock does not name`];
        if (found === 0) return [`${lock}: ${one} is left out of its bill`];
        return [`${lock}: its bill holds ${one} ${found === 1 ? 'once' : `${found} times`}, and the lock takes it from ${wanted === 1 ? 'one source' : `${wanted} sources`}`];
    });
}

function output(repo: string, program: string, args: readonly string[]): string {
    const { status, stdout, stderr, error } = spawnSync(program, args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, npm_config_update_notifier: 'false', UV_PYTHON_DOWNLOADS: 'never' } });
    if (status !== 0) throw new NoBill(`${program} ${args.join(' ')}: ${error?.message ?? (stderr.trim() || `exit ${status}`)}`);
    return stdout;
}

/** uv, at the version the CI pins: refused at another, which may write a bill otherwise. */
function heldToThePin(repo: string): void {
    const pinned = /\/astral-sh\/uv\/releases\/download\/([\d.]+)\//.exec(readFileSync(join(repo, WORKFLOW), 'utf8'))?.[1];
    const version = /^uv (\S+)/.exec(spawnSync('uv', ['--version'], { encoding: 'utf8' }).stdout ?? '')?.[1];
    if (pinned === undefined || version !== pinned) throw new NoBill(`${version === undefined ? 'no uv answers on the PATH' : `the uv on the PATH is ${version}`}, and the bills are made with ${pinned}, which ${WORKFLOW} pins: https://github.com/astral-sh/uv/releases/tag/${pinned}`);
}

/** The bill of a lock, by the program that wrote the lock; its own component said as the release says itself. */
function billOf(repo: string, lock: string, version: Version): Bill {
    const npm = lock.endsWith('package-lock.json');
    const bill = JSON.parse(npm ? output(repo, 'npm', ['sbom', '--sbom-format', 'cyclonedx', '--package-lock-only', '--include', 'dev', '--include', 'optional', '--include', 'peer', '--offline'])
        : output(repo, 'uv', ['export', '--project', dirname(lock), '--format', 'cyclonedx1.5', '--preview-features', 'sbom-export', '--frozen', '--offline', '--all-extras', '--all-groups'])) as Bill;
    // npm calls the project by the name of the folder it is in; a Python project's own version is no release's.
    const { name } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { readonly name: string };
    Object.assign(bill.metadata.component, {
        ...(npm ? { name } : {}), version: writtenOf(version),
        licenses: [{ license: { name: 'brain_core License 1.0', url: `https://github.com/GenesysBrainLLD/brain_core/blob/${version.dev ? 'main' : `v${writtenOf(version)}`}/LICENSE.md` } }],
        supplier: { name: 'GenesysBrain, LLC', url: ['https://genesysbrain.com'] },
    });
    return bill;
}

/** The bills of a tree written into a folder, all of them or none; a line of each. */
export function writeBills(repo: string, folder: string): readonly string[] {
    if (existsSync(folder) && readdirSync(folder).length > 0) throw new NoBill(`${folder} is not empty: a bill of another release left in it would go out with these: give a new folder`);
    const version = namedVersion(repo);
    const locks = locksIn(repoFiles(repo));
    heldToThePin(repo);
    const made = locks.map(([lock, name]) => ({ lock, bill: billOf(repo, lock, version), file: `genesysbrain-${writtenOf(version)}-${name}.cdx.json` }));
    const wrong = made.flatMap(({ lock, bill }) => disagreements(lock, packagesIn(lock, readFileSync(join(repo, lock), 'utf8')), bill));
    if (wrong.length > 0) throw new NoBill(['no bill is written:', ...wrong.map((line) => `  ${line}`),
        'npm and uv make the bills, by their settings too (npm config list). npm leaves out a package that another one bundles, and says once two of one name and version from two sources: take that dependency otherwise, or write it in its bill (tools/release/bills.ts)'].join('\n'));
    mkdirSync(folder, { recursive: true });
    return made.map(({ lock, bill, file }) => {
        writeFileSync(join(folder, file), `${JSON.stringify(bill, null, 2)}\n`);
        const { metadata: { tools: [tool] }, components = [] } = bill;
        return `  ${file}: the ${components.length} packages of ${lock}, by ${tool?.vendor === 'npm' ? 'npm' : tool?.name} ${tool?.version}`;
    });
}

if (invokedAsScript(import.meta.filename)) {
    const [folder] = process.argv.slice(2);
    try {
        const said = writeBills(REPO, resolve(folder as string));
        process.stdout.write(`${[...said, `${COMMAND}: ${said.length} bills of ${treeRead(REPO)}`].join('\n')}\n`);
    } catch (error) {
        if (!(error instanceof NoBill || error instanceof NotComparable)) throw error;
        process.stdout.write(`${COMMAND}: ${error.message}\n`);
        process.exitCode = 1;
    }
}
