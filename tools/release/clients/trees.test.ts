// The tree made of two releases, in each layout a side's folder may have below another side's or below one of its own: whose each file of it
// is, by the nearest folder that is a side's; that a suite may copy its folders, each by its name, whatever their order, and a file of one, and
// write on that file; that the workflow it holds, which pins uv, is the newer's; and that the newer release's tree, which the made one's folders
// lead into, stays as it was.

import assert from 'node:assert/strict';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import type { Release } from '../../compare/release.ts';
import { WORKFLOW } from '../made.ts';
import type { Sides } from './sides.ts';
import { mixed } from './trees.ts';

/** Every entry of a folder, each with what it is: a folder, a link, or a file's text. */
const all = (folder: string, at = ''): readonly string[] => readdirSync(join(folder, at)).sort().flatMap((name) => {
    const path = at === '' ? name : `${at}/${name}`;
    const is = lstatSync(join(folder, path));
    return is.isDirectory() ? [`${path}/`, ...all(folder, path)] : [`${path} ${is.isSymbolicLink() ? 'a link' : readFileSync(join(folder, path), 'utf8')}`];
});

/** The folders of each side; and, in `gone`, one that the newer release no longer has, with all that is in it. */
const LAYOUTS: Readonly<Record<string, Sides & { readonly gone?: string }>> = {
    'no folder below another': { clients: ['apps/cli', 'packages/sdk'], server: ['services/core'], shared: ['packages/words'] },
    'a client\'s below a client\'s': { clients: ['packages/sdk', 'packages/sdk/python'], server: ['services/core'], shared: [] },
    'a client\'s below the server\'s': { clients: ['apps/cli', 'packages/anchor/python'], server: ['packages/anchor'], shared: [] },
    'a client\'s below one of both': { clients: ['apps/cli', 'packages/anchor/python'], server: ['services/core'], shared: ['packages/anchor'] },
    'one of both deep in a client\'s, a client\'s in it': { clients: ['packages/a', 'packages/a/deep/b/c'], server: ['services/core'], shared: ['packages/a/deep/b'] },
    'a client\'s below the server\'s, which the newer release no longer has': { clients: ['apps/cli', 'packages/anchor/python'], server: ['packages/anchor'], shared: [], gone: 'packages/anchor' },
};

// @lesson -- red with a folder below another a link to the newer release's (trees.ts, mixed): a suite that copies the two, as the one that runs the
// client software alone does with the folders the licence names, stopped at Node's refusal, and the check said that whoever has the two
// releases meets it. Red with each file of it a link: one that a suite copied, to write on it, led into the newer tree. Red with a server's folder
// that the newer release no longer has taken away whole: the older release's client below it went with it. And red with the workflow the older
// release's: once uv was raised, its suite that makes a package refused the uv it found.
for (const [layout, { gone, ...sides }] of Object.entries(LAYOUTS)) test(`@lesson each file is of the release its side is at, in the tree and in a copy of its folders, one after the other: ${layout}`, () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'trees-')));
    try {
        const folders = [...sides.clients, ...sides.server, ...sides.shared];
        // In each folder and at the top, a file of both releases, one of a folder of theirs, a module, one that each has alone, in a folder of its own
        // too, and what is a file in the one and a folder in the other.
        const own = { older: ['turned', 'opened/in.txt'], newer: ['turned/in.txt', 'opened'] };
        const files = (release: 'older' | 'newer'): readonly string[] => ['', ...folders].filter((folder) => release === 'older' || gone === undefined || !`${folder}/`.startsWith(`${gone}/`))
            .flatMap((folder) => ['both.txt', 'src/both.txt', 'module.ts', `${release}.txt`, `${release}/only.txt`, ...own[release]].map((file) => (folder === '' ? file : `${folder}/${file}`)));
        for (const release of ['older', 'newer'] as const) {
            for (const file of [...files(release), WORKFLOW]) {
                mkdirSync(join(root, release, dirname(file)), { recursive: true });
                writeFileSync(join(root, release, file), release);
            }
        }
        const before = all(join(root, 'newer'));
        for (const side of ['clients', 'server'] as const) {
            const made = join(root, side);
            mixed(made, { folder: join(root, 'older'), sides, release: {} as Release, suites: { crossing: new Map(), others: [], byHand: [] }, samePackages: false }, side, join(root, 'newer'));
            const copies = [folders, folders.toReversed()].map((order, i) => {
                const copy = join(root, `${side}-copied-${i}`);
                for (const folder of order.filter((one) => existsSync(join(made, one)))) cpSync(join(made, folder), join(copy, folder), { recursive: true });
                return copy;
            });
            for (const file of new Set([...files('older'), ...files('newer')])) {
                const [nearest = ''] = folders.filter((folder) => file.startsWith(`${folder}/`)).sort((one, other) => other.length - one.length);
                const release = sides[side].includes(nearest) ? 'newer' : 'older';
                const held = files(release).includes(file);
                for (const tree of nearest === '' ? [made] : [made, ...copies]) {
                    const isFile = statSync(join(tree, file), { throwIfNoEntry: false })?.isFile() === true;
                    assert.equal(isFile ? readFileSync(join(tree, file), 'utf8') : 'none', held ? release : 'none', `${relative(root, tree)}: ${file}, the ${side} the newer's`);
                }
                // A module stays where its links end, in its own release: what it loads is that one's.
                if (held && file.endsWith('module.ts')) assert.equal(realpathSync(join(made, file)), join(release === 'newer' ? join(root, 'newer') : made, file));
            }
            for (const [i, file] of folders.map((folder) => join(made, folder, 'both.txt')).filter((path) => existsSync(path)).entries()) {
                const one = join(root, `${side}-${i}.txt`);
                cpSync(file, one);
                writeFileSync(one, 'written on');
            }
            assert.equal(readFileSync(join(made, WORKFLOW), 'utf8'), 'newer', 'the programs are those this tree pins, whichever side is the older\'s');
            // What the newer has no more is not named either: a suite that lists a folder and reads what it lists meets no link that leads nowhere.
            assert.deepEqual(readdirSync(made, { recursive: true, encoding: 'utf8' }).filter((path) => !existsSync(join(made, path))), []);
        }
        assert.deepEqual(all(join(root, 'newer')), before);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
