// The trees the lessons run in: each the older of two releases whole, its suites among it, but for the folders of one side alone, which are
// the newer's. Node keeps a module where its links end: what a linked folder loads is its own release's, the packages both sides load among
// it, so that each side has them at its own, and the lessons at theirs. The packages npm installs go the same way: this tree's, where the
// older release's lock names the same ones; else that lock's own (way.ts).
//
// NOTHING IS TAKEN AWAY THROUGH A LINK, which would take it from the newer tree, whoever's it is: a folder below one that is linked is the
// newer's already, and one that holds a folder of another side's is no link itself, but a folder of links.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { takenOutInto, type Release } from '../../compare/release.ts';
import { NotRunnable, sidesOf, suitesOf, type Sides, type Suites } from './sides.ts';

/** A release taken out of git: whose each of its folders is, and which of its suites put a client before the server. */
export type Older = {
    readonly release: Release;
    readonly folder: string;
    readonly sides: Sides;
    readonly suites: Suites;
    /** Whether its lock names the packages this tree's does, each at the same version and digest. */
    readonly samePackages: boolean;
};

/** What a tree's lock installs: all it says but the tree's own number. */
function packagesOf(tree: string): string {
    const { packages = {} } = JSON.parse(readFileSync(join(tree, 'package-lock.json'), 'utf8')) as { readonly packages?: Readonly<Record<string, object>> };
    const { '': own = {}, ...others } = packages;
    return JSON.stringify([{ ...own, version: undefined }, others]);
}

/** The older release of two, taken out into `folder`, a new one; `repo` the tree that is the newer. */
export function takenOlder(folder: string, repo: string, release: Release): Older {
    if (!existsSync(join(repo, 'node_modules'))) throw new NotRunnable('this tree\'s packages are not installed: npm ci');
    mkdirSync(folder);
    takenOutInto(folder, repo, release, ['.']);
    return { release, folder, sides: sidesOf(folder), suites: suitesOf(folder), samePackages: packagesOf(folder) === packagesOf(repo) };
}

/** The older release's files in `folder`, a new one, with the folders of one of its sides the newer's: one the newer has no more leads nowhere. */
export function mixed(folder: string, { folder: older, sides, samePackages }: Older, side: 'clients' | 'server', newer: string): void {
    cpSync(older, folder, { recursive: true, verbatimSymlinks: true });
    if (samePackages) symlinkSync(join(newer, 'node_modules'), join(folder, 'node_modules'));
    const all = [...sides.clients, ...sides.server, ...sides.shared];
    /** The nearest folder of a side's above this one: whose this one is, but where it is of a side itself. */
    const above = (path: string): string | undefined => all.filter((one) => path.startsWith(`${one}/`)).sort((one, other) => other.length - one.length)[0];
    const theirs = new Set(sides[side]);
    const link = (path: string): void => {
        if (all.includes(path) && !theirs.has(path)) return;
        const [here, there] = [join(folder, path), join(newer, path)];
        if (all.some((one) => !theirs.has(one) && one.startsWith(`${path}/`))) {
            for (const name of new Set([here, there].flatMap((of) => (existsSync(of) ? readdirSync(of) : [])))) link(`${path}/${name}`);
            return;
        }
        rmSync(here, { recursive: true, force: true });
        symlinkSync(there, here);
    };
    for (const path of theirs) if (!theirs.has(above(path) ?? '')) link(path);
}
