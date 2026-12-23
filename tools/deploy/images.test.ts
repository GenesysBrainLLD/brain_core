// The repository's lock, package-lock.json: package.json's dependencies, development's and overrides as npm resolves them, each package at
// one version held to its sha512 and fetched from the registry at that version, the tree's own install; and every install the lock's -- each
// job of the workflow's `npm ci`, the core's image's `npm ci --omit=dev` of the same lock --, so that every run and every image holds the
// same dependencies, and a dependency moved in package.json without its lock is red here. And what the images copy of the source: given its
// mode as it is copied, so that an image runs whatever the umask its source was checked out under; and, with every file the server's guide
// names, read by the command that says whether a release owes the check of an upgrade on a server (docs/architecture/releases.md).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

const IMAGES = [...['core', 'masker', 'ner', 'judge', 'pooler'].map((name) => `deploy/images/${name}/Dockerfile`), 'tools/db/postgres.Dockerfile'];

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
    for (const path of IMAGES) assert.deepEqual(modeFindings(readFileSync(join(REPO, path), 'utf8')), [], path);
    const core = readFileSync(join(REPO, 'deploy/images/core/Dockerfile'), 'utf8');
    assert.deepEqual(modeFindings(core.replace('COPY --chmod=0755 packages packages', 'COPY packages packages')), ['COPY packages packages'], 'the control');
});

const git = (folder: string, ...args: readonly string[]): string => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' });
const files = (specs: readonly string[]): readonly string[] => git(REPO, 'ls-files', '--', ...specs).split('\n').filter((path) => path !== '');

/** Whether the build's filter, .dockerignore, leaves a file of the source out: its last line that matches the file, or a folder it is in, says. */
function filtered(path: string): boolean {
    const lines = readFileSync(join(REPO, '.dockerignore'), 'utf8').split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    const matches = (line: string) => new RegExp(`^${line.replace(/^!/, '').replaceAll('.', '\\.').replaceAll('**/', '(?:.+/)?').replace(/\*(?!\))/g, '[^/]*')}(?:/|$)`).test(path);
    return lines.reduce((out, line) => (matches(line) ? !line.startsWith('!') : out), false);
}

/** What an image is built of: its recipe, the build's filter, and each file of the source it copies. */
const builtOf = (path: string): readonly string[] => [path, '.dockerignore', ...readFileSync(join(REPO, path), 'utf8').split('\n').filter((line) => line.startsWith('COPY ') && !line.includes('--from='))
    .flatMap((line) => files(line.split(' ').slice(1, -1).filter((word) => !word.startsWith('--')))).filter((file) => !filtered(file))];
/** Every file of the source the server's guide names by its place in it. */
const namedByTheGuide = (): readonly string[] => files([...new Set([...readFileSync(join(REPO, 'deploy/README.md'), 'utf8').matchAll(/(?<![\w-])(?:services|packages|tools|deploy|apps)\/[\w./-]*[\w/]/g)].map(([path]) => path))]);

/** The page's command, which says whether a release owes the check on a server: the line that finds the release before, and the paths each comparison takes. */
function owedBy(): { readonly last: string; readonly compared: ReadonlyArray<readonly string[]> } {
    const [, block = ''] = /^```sh\n(LAST=[\s\S]*?)^```$/m.exec(readFileSync(join(REPO, 'docs/architecture/releases.md'), 'utf8')) ?? [];
    const [last = '', ...commands] = block.replaceAll('\\\n', ' ').trim().split('\n');
    return { last, compared: commands.map((command) => { assert.match(command, /^git diff --stat .*"\$LAST" HEAD -- /); return command.split(' -- ')[1]!.trim().split(/\s+/).map((path) => path.replaceAll("'", '')); }) };
}
/** The clients, which a server holds a copy of and starts nothing of. */
const CLIENTS = /^(?:apps|packages\/sdk|packages\/anchor\/python)\//;

// @lesson -- red with a name taken out of the page's command, or with one more file that an image copies or the guide runs and the command
// does not read: a release would change what a server runs and be made with nobody having upgraded one.
test('@lesson the check of an upgrade on a server is owed for every file an image is built of and every file its guide names, but for the clients', () => {
    const { compared } = owedBy();
    const needed = [...new Set([...IMAGES.flatMap(builtOf), ...namedByTheGuide()])].filter((path) => !CLIENTS.test(path));
    const missed = (paths: ReadonlyArray<readonly string[]>): readonly string[] => { const read = new Set(paths.flatMap(files)); return needed.filter((path) => !read.has(path)); };
    assert.deepEqual(missed(compared), []);
    assert.ok(needed.length > 500 && ['package.json', 'package-lock.json', '.dockerignore', 'tools/node', 'services/masker/src/custody/testing/provision.ts'].every((path) => needed.includes(path)), 'the control: what is needed is read');
    for (const path of compared.flat().filter((each) => !each.startsWith(':!') && !['tools/operator', 'tools/deploy/left.ts', 'packages/anchor/src/testing/testAnchor.ts'].includes(each))) {
        assert.notDeepEqual(missed(compared.map((paths) => paths.filter((each) => each !== path))), [], `the control: without ${path}`);
    }
    // What those three are, named by no line of the guide: the code of two commands it runs, and what the TEST material's maker reads.
    assert.match(readFileSync(join(REPO, 'tools/bar-subject'), 'utf8'), /tools\/operator\/barSubject\.ts"/);
    assert.match(readFileSync(join(REPO, 'tools/rehearsal-left'), 'utf8'), /tools\/deploy\/left\.ts"/);
    assert.match(readFileSync(join(REPO, 'services/masker/src/custody/testing/provision.ts'), 'utf8'), /packages\/anchor\/src\/testing\/testAnchor\.ts'/);
});

// @lesson -- red with the last tag looked for from the commit itself: once the release has its tag, it is compared with itself and owes nothing.
test('@lesson the release before is the one compared with, whether the commit has its own tag yet or not', (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'release-before-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    git(folder, 'init', '-q');
    const commit = (name: string) => git(folder, '-c', 'user.name=a', '-c', 'user.email=a@example.test', 'commit', '-q', '--allow-empty', '-m', name);
    const before = (): string => execFileSync('sh', ['-c', `${owedBy().last}; printf %s "$LAST"`], { cwd: folder, encoding: 'utf8' });
    commit('one'); git(folder, 'tag', 'v1.0.0'); commit('two');
    assert.equal(before(), 'v1.0.0');
    git(folder, 'tag', 'v1.0.1');
    assert.equal(before(), 'v1.0.0', 'the release\'s own tag there already');
    commit('three');
    assert.equal(before(), 'v1.0.1');
});
