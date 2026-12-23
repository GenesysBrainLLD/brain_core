// The tree made of two releases, in each layout a side's folder may have below another side's or below one of its own: whose each file of it
// is, by the nearest folder that is a side's; and that the newer release's tree, which the made one's folders lead into, stays as it was.

import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { Release } from '../../compare/release.ts';
import type { Sides } from './sides.ts';
import { mixed } from './trees.ts';

/** Every entry of a folder, each with what it is: a folder, a link, or a file's text. */
const all = (folder: string, at = ''): readonly string[] => readdirSync(join(folder, at)).sort().flatMap((name) => {
    const path = at === '' ? name : `${at}/${name}`;
    const is = lstatSync(join(folder, path));
    return is.isDirectory() ? [`${path}/`, ...all(folder, path)] : [`${path} ${is.isSymbolicLink() ? 'a link' : readFileSync(join(folder, path), 'utf8')}`];
});

const LAYOUTS: Readonly<Record<string, Sides>> = {
    'no folder below another': { clients: ['apps/cli', 'packages/sdk'], server: ['services/core'], shared: ['packages/words'] },
    'a client\'s below a client\'s': { clients: ['packages/sdk', 'packages/sdk/python'], server: ['services/core'], shared: [] },
    'a client\'s below the server\'s': { clients: ['apps/cli', 'packages/anchor/python'], server: ['packages/anchor'], shared: [] },
    'a client\'s below one of both': { clients: ['apps/cli', 'packages/anchor/python'], server: ['services/core'], shared: ['packages/anchor'] },
    'one of both deep in a client\'s, a client\'s in it': { clients: ['packages/a', 'packages/a/deep/b/c'], server: ['services/core'], shared: ['packages/a/deep/b'] },
};

for (const [layout, sides] of Object.entries(LAYOUTS)) test(`each file is of the release its side is at: ${layout}`, () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'trees-')));
    try {
        const folders = [...sides.clients, ...sides.server, ...sides.shared];
        // In each folder and at the top, a file of both releases, one of a folder of theirs, and one that each has alone.
        const files = (release: string): readonly string[] => ['', ...folders].flatMap((folder) => ['both.txt', 'src/both.txt', `${release}.txt`].map((file) => (folder === '' ? file : `${folder}/${file}`)));
        for (const release of ['older', 'newer']) {
            for (const file of files(release)) {
                mkdirSync(join(root, release, dirname(file)), { recursive: true });
                writeFileSync(join(root, release, file), release);
            }
        }
        const before = all(join(root, 'newer'));
        for (const side of ['clients', 'server'] as const) {
            const made = join(root, side);
            mixed(made, { folder: join(root, 'older'), sides, release: {} as Release, suites: { crossing: new Map(), others: [], byHand: [] }, samePackages: false }, side, join(root, 'newer'));
            for (const file of new Set([...files('older'), ...files('newer')])) {
                const [nearest = ''] = folders.filter((folder) => file.startsWith(`${folder}/`)).sort((one, other) => other.length - one.length);
                const release = sides[side].includes(nearest) ? 'newer' : 'older';
                assert.equal(existsSync(join(made, file)) ? readFileSync(join(made, file), 'utf8') : 'none', files(release).includes(file) ? release : 'none', `${file}, the ${side} the newer's`);
            }
        }
        assert.deepEqual(all(join(root, 'newer')), before);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
