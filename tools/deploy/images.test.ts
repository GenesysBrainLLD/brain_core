// The repository's lock, package-lock.json: package.json's dependencies, development's and overrides as npm resolves them, each package at
// one version held to its sha512 and fetched from the registry at that version, the tree's own install; and every install the lock's -- each
// job of the workflow's `npm ci`, the core's image's `npm ci --omit=dev` of the same lock --, so that every run and every image holds the
// same dependencies, and a dependency moved in package.json without its lock is red here. And what the images copy of the source, given its
// mode as it is copied, so that an image runs whatever the umask its source was checked out under.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..', '..');
const read = (path: string): Record<string, any> => JSON.parse(readFileSync(join(REPO, path), 'utf8')) as Record<string, any>;

type Locked = { readonly version: string; readonly integrity?: string; readonly resolved?: string; readonly dev?: boolean };

// @lesson -- red with no lock in the repository: each run would resolve package.json's dependencies anew, from the registry's moving
// state, held to no integrity, and two runs of one commit would install two trees.
test('the repository\'s lock is package.json\'s: its dependencies, development\'s and overrides, each package at one version held to its sha512 and fetched from the registry at it, the tree\'s own install', () => {
    const pkg = read('package.json');
    const lock = read('package-lock.json');
    assert.equal(lock['lockfileVersion'], 3);
    assert.deepEqual(lock['packages']['']['dependencies'], pkg['dependencies'], 'its root, package.json\'s dependencies');
    assert.deepEqual(lock['packages']['']['devDependencies'], pkg['devDependencies'], 'and its development\'s');
    const packages = Object.entries(lock['packages'] as Record<string, Locked>).filter(([path]) => path !== '');
    assert.ok(packages.length >= Object.keys({ ...pkg['dependencies'], ...pkg['devDependencies'] }).length, 'each dependency, and what it depends on');
    for (const [path, entry] of packages) {
        const name = path.replace(/^node_modules\//, '');
        assert.match(entry.integrity ?? '', /^sha512-[A-Za-z0-9+/]{86}==$/, `${name}: its integrity`);
        assert.equal(entry.resolved, `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${entry.version}.tgz`, `${name}: fetched at its version`);
        assert.equal(read(`node_modules/${name}/package.json`)['version'], entry.version, `${name}: the tree's own install`);
        const override = (pkg['overrides'] as Record<string, string> | undefined)?.[name];
        if (override !== undefined) assert.equal(entry.version, override, `${name}: its override`);
    }
    assert.deepEqual(packages.filter(([, entry]) => entry.dev !== true).map(([path]) => path).sort(),
        ['node_modules/drizzle-orm', 'node_modules/jose', 'node_modules/jwt-decode', 'node_modules/oidc-client-ts', 'node_modules/postgres', 'node_modules/zod'],
        'the control: the product\'s packages, the ones the core\'s image installs');
});

/** What is wrong with how the repository installs its dependencies: nothing when each install is the lock's. */
function installFindings(workflow: string, dockerfile: string): string[] {
    const findings: string[] = [];
    const runs = [...workflow.matchAll(/^\s*run: (npm .*)$/gm)].map((m) => m[1]!);
    if (runs.length === 0) findings.push('the workflow installs no dependency');
    for (const run of runs) if (!/^npm ci( |$)/.test(run)) findings.push(`the workflow's ${JSON.stringify(run)} is no npm ci of the lock`);
    if (!/^COPY --chmod=0755 package\.json package-lock\.json \.\/$/m.test(dockerfile) || !/^RUN npm ci --omit=dev /m.test(dockerfile)) {
        findings.push('the core\'s image installs other than the repository\'s lock, its development\'s left out');
    }
    return findings;
}

// @lesson -- red with a job of the workflow running `npm install` (installFindings): it resolves package.json anew and writes no lock, so a
// run installs what the registry holds that day, not what the commit names.
test('every install is the lock\'s: each job\'s npm ci, and the core\'s image\'s npm ci --omit=dev of the repository\'s lock', () => {
    const workflow = readFileSync(join(REPO, '.github/workflows/ci.yml'), 'utf8');
    const dockerfile = readFileSync(join(REPO, 'deploy/images/core/Dockerfile'), 'utf8');
    assert.deepEqual(installFindings(workflow, dockerfile), []);
    assert.equal([...workflow.matchAll(/^\s*run: npm ci /gm)].length, 2, 'the control: the jobs\' install, by its alias, and the live identity provider\'s');
    // The negative controls, in the same run: an npm install in a job, an image installing a lock of its own.
    assert.deepEqual(installFindings(workflow.replace('run: npm ci --no-audit --no-fund', 'run: npm install --no-audit --no-fund'), dockerfile),
        ['the workflow\'s "npm install --no-audit --no-fund" is no npm ci of the lock']);
    assert.deepEqual(installFindings(workflow, dockerfile.replace('COPY --chmod=0755 package.json package-lock.json ./', 'COPY --chmod=0755 package.json deploy/images/core/package-lock.json ./')),
        ['the core\'s image installs other than the repository\'s lock, its development\'s left out']);
});

/** Where the images put what their build alone reads, as root: the locks, Debian's sources, a script it runs. Every other file of the source is the image's user's to read. */
const READ_BY_THE_BUILD = ['lock/', '/tmp/', '/etc/apt/sources.list.d/debian.sources'];

/** What the stage an image runs on copies of the source with no mode given: it keeps the source's own, which a stricter umask leaves to its owner alone. */
function modeFindings(dockerfile: string): string[] {
    const lines = dockerfile.split('\n');
    const stage = lines.slice(lines.findLastIndex((line) => line.startsWith('FROM ')));
    return stage.filter((line) => line.startsWith('COPY ') && !line.includes('--from=') && !line.includes('--chmod=0755 ') && !READ_BY_THE_BUILD.includes(line.split(' ').at(-1)!));
}

// @lesson -- red with a file copied under the mode it has in the source: one shell makes an installation's secrets under umask 077 and then
// moves the source to the next release, whose core ends at its start, unable to read its own package.json, once the one before is stopped.
test('every file of the source an image runs on is given its mode as it is copied, whatever the umask the source was checked out under', () => {
    const images = [...['core', 'masker', 'ner', 'judge', 'pooler'].map((name) => `deploy/images/${name}/Dockerfile`), 'tools/db/postgres.Dockerfile'];
    for (const path of images) assert.deepEqual(modeFindings(readFileSync(join(REPO, path), 'utf8')), [], path);
    const core = readFileSync(join(REPO, 'deploy/images/core/Dockerfile'), 'utf8');
    assert.deepEqual(modeFindings(core.replace('COPY --chmod=0755 packages packages', 'COPY packages packages')), ['COPY packages packages'], 'the control');
});
