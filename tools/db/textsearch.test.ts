// tools/db/textsearch.sh's build held to its stops: each check it makes before apt installs the build's tools stops the build there, and a
// compilation that fails stops it with the compiler's words; however it stops, what it had fetched goes. And the build that is kept: under a
// name of the script, the image and the architecture, taken in place of a new one while it is the one whose sha256 was written with it.
//
// @lesson -- apt's plan of its downloads is searched for the two pinned packages once apt has made it: a plan apt cannot make
// holds no URI, and a search of its output alone would read it as a plan that fetches neither. The build runs here on stubs of
// apt-get, apt-mark, curl, dpkg, dpkg-query, make, mktemp, nproc, pg_config, rm, sha256sum and tar, each logging its call, the script's
// two apt directories moved under the case's own, and the digests the stubs give the pinned ones: what is held is where the build stops.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { workflowJobs, WORKFLOWS } from '../tests/testing/workflow.ts';

const REPO = join(import.meta.dirname, '../..');
const SCRIPT = readFileSync(join(REPO, 'tools/db/textsearch.sh'), 'utf8');
const VERSION = /^PG_TEXTSEARCH_VERSION=(.+)$/m.exec(SCRIPT)![1]!;
const NAMES = ['apt-get', 'apt-mark', 'curl', 'dpkg', 'dpkg-query', 'make', 'mktemp', 'nproc', 'pg_config', 'rm', 'sha256sum', 'tar'];

// One stub for every name: it logs its call, and answers as the case's PLAN says apt's plan goes. The call that FAILS matches does what it
// does and fails; the one that HOLDS matches waits to be stopped, its pid said, and then what the script takes away waits for the case's word.
// The work folder's path has a space in it, as one under somebody's own TMPDIR may.
const STUB = `#!/bin/sh
name=\${0##*/}
printf '%s %s\\n' "$name" "$*" >> "$CASE/calls"
case $name in
  dpkg-query) case "$*" in *libpq5) echo '18.7-1.pgdg12+2' ;; *) echo '17.12-1.pgdg12+1' ;; esac ;;
  dpkg) echo amd64 ;;
  mktemp) mkdir "$CASE/a folder" && echo "$CASE/a folder" ;;
  nproc) echo 1 ;;
  pg_config) echo /an/invented/lib ;;
  sha256sum) printf '%s  %s\\n' "$(grep -F "\${1##*/} " "$CASE/digests" | cut -d' ' -f2)" "$1" ;;
  curl) out=; prev=; for a; do [ "$prev" = -o ] && out=$a; prev=$a; done; mkdir -p "\${out%/*}"; echo 'invented bytes' > "$out" ;;
  make) i=0; while [ $i -lt 60 ]; do i=$((i + 1)); echo "what the compiler says, line $i"; done ;;
  rm) if [ -n "$HOLDS" ]; then echo $$ > "$CASE/removing"; until [ -e "$CASE/go" ]; do sleep 0.01; done; fi; exec /bin/rm "$@" ;;
  apt-get) case "$*" in
      *--print-uris*) case "$PLAN" in
          fails) echo 'E: an invented planning error' >&2; exit 100 ;;
          fetches) echo "'https://invented.invalid/pool/libpq-dev_1.0_amd64.deb' libpq-dev_1.0_amd64.deb 1 SHA256:0" ;;
        esac ;;
      install\\ -y\\ *build-essential*) : > "$CASE/installed" ;;
    esac ;;
esac
case "$name $*" in
  $FAILS) echo "$name: an invented error" >&2; exit 2 ;;
  $HOLDS) echo $$ > "$CASE/held"; exec sleep 60 ;;
esac
exit 0
`;

interface Case {
    /** What apt's plan of the tools' install comes to. */
    readonly plan?: 'made' | 'fails' | 'fetches';
    /** The call of a stub that fails, as a shell's pattern. */
    readonly fails?: string;
    /** The call that waits until the script is stopped by `signal`: given to it and to what it runs, as a terminal does, then again while it
     * takes away what it had. */
    readonly holds?: string;
    readonly signal?: NodeJS.Signals;
    readonly shell?: string;
    readonly env?: Readonly<Record<string, string>>;
}

/** The script's `command` run on the stubs as the case has it: its exit, what it said, the calls the stubs logged, and what is left of all it had
 * fetched, its work folder and the files in apt's cache. */
async function run(command: readonly string[], { plan = 'made', fails = '', holds = '', signal = 'SIGINT', shell = '/bin/sh', env = {} }: Case = {}):
Promise<{ status: number | null; stdout: string; stderr: string; calls: string[]; installed: boolean; left: string[] }> {
    const dir = mkdtempSync(join(tmpdir(), 'textsearch-'));
    try {
        const bin = join(dir, 'bin');
        mkdirSync(bin);
        for (const name of NAMES) writeFileSync(join(bin, name), STUB, { mode: 0o755 });
        const copy = SCRIPT.replaceAll('/var/cache/apt/archives', join(dir, 'cache')).replaceAll('/var/lib/apt/lists', join(dir, 'lists'));
        assert.ok(!/\/var\/(cache|lib)\/apt/.test(copy), 'the copy writes under the case alone');
        writeFileSync(join(dir, 'textsearch.sh'), copy);
        const pins = [...SCRIPT.matchAll(/\/([^/\s]+_amd64\.deb) ([0-9a-f]{64})$/gm)].map((m) => `${m[1]} ${m[2]}`);
        const source = /^SHA256=([0-9a-f]{64})$/m.exec(SCRIPT)?.[1];
        assert.equal(pins.length, 2, 'two pinned .debs for amd64');
        writeFileSync(join(dir, 'digests'), [...pins, `pg_textsearch.tar.gz ${source}`].join('\n') + '\n');
        const child = spawn(shell, [join(dir, 'textsearch.sh'), ...command], {
            argv0: 'sh', cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...env, PATH: `${bin}:/usr/bin:/bin`, CASE: dir, PLAN: plan, FAILS: fails, HOLDS: holds, TMPDIR: dir },
        });
        let [stdout, stderr] = ['', ''];
        child.stdout.setEncoding('utf8').on('data', (said: string) => { stdout += said; });
        child.stderr.setEncoding('utf8').on('data', (said: string) => { stderr += said; });
        let over = false;
        const ended = new Promise<number | null>((resolve) => { child.on('close', (status) => { over = true; resolve(status); }); });
        const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
        for (const waiting of holds === '' ? [] : ['held', 'removing']) {
            while (!over && !read(waiting).endsWith('\n')) await new Promise((resolve) => { setTimeout(resolve, 5); });
            if (!over) for (const pid of [child.pid!, Number(read(waiting))]) process.kill(pid, signal);
        }
        writeFileSync(join(dir, 'go'), '');
        const status = await ended;
        const left = [...(existsSync(join(dir, 'a folder')) ? ['the work folder'] : []), ...(existsSync(join(dir, 'cache')) ? readdirSync(join(dir, 'cache')) : [])];
        return { status, stdout, stderr, calls: read('calls').replaceAll(dir, '').trimEnd().split('\n'), installed: existsSync(join(dir, 'installed')), left };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('a plan apt makes, fetching neither pinned package: the build installs the checked files and builds', async () => {
    const r = await run(['build']);
    assert.deepEqual([r.status, r.stderr, r.left], [0, '', []]);
    assert.ok(r.installed);
    assert.ok(r.calls.some((c) => c.startsWith('make ')));
    assert.ok(r.calls.some((c) => c.startsWith('rm -rf ') && c.endsWith(' /lists/*')), 'apt\'s lists go too');
    // Installed into the server's folders, and, where an archive is named, into one of its own too, which is what the archive holds.
    const packed = (await run(['build', '/an/archive.tar'])).calls;
    const [installed, again, pack] = ['make -s -C /a folder/src install PG_CONFIG=/usr/lib/postgresql/17/bin/pg_config', 'make -s -C /a folder/src install DESTDIR=/a folder/installed PG_CONFIG=/usr/lib/postgresql/17/bin/pg_config', 'tar -cf /an/archive.tar -C /a folder/installed .'];
    assert.deepEqual(packed.slice(packed.indexOf(installed!), packed.indexOf(installed!) + 3), [installed, again, pack]);
    assert.deepEqual([r.calls.includes(installed!), r.calls.includes(again!), r.calls.some((c) => c.startsWith('tar -cf'))], [true, false, false], 'the control: none is named');
});

test('a plan apt cannot make stops the build with apt\'s message, before apt installs anything', async () => {
    const r = await run(['build'], { plan: 'fails' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /E: an invented planning error/);
    assert.ok(!r.installed, 'apt installed nothing');
    assert.ok(!r.calls.some((c) => c.startsWith('make ')), 'nothing was built');
});

test('a plan that fetches a pinned package stops the build before apt installs anything', async () => {
    const r = await run(['build'], { plan: 'fetches' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /apt would fetch a pinned package/);
    assert.ok(!r.installed);
});

const PREFIX = ['prefix', 'pg_config'];

// @lesson -- red with the compiler's words thrown away, and with its failure passed over: whoever builds the server from source was told that
// the extension was installed, and met a server that does not start.
test('a compilation or an install that fails ends the script with the compiler\'s last words, what was not done and what to do; one that ends well says nothing of its own', async () => {
    const ends = [
        [['build'], 'make *src -j1 *', 'built', 1], [['build'], 'make *src install *', 'installed', 2], [['build', '/an/archive.tar'], 'make *DESTDIR*', 'packed', 3],
        [PREFIX, 'make *src PG_CONFIG=*', 'built', 1], [PREFIX, 'make *src install *', 'installed', 2],
    ] as const;
    const came = await Promise.all(ends.map(async ([command, fails, what]) => {
        const { status, stdout, stderr, calls } = await run(command, { fails });
        const last = `what the compiler says, line 60\nmake: an invented error\npg_textsearch ${VERSION} was not ${what}: put right what is said above, then run this again\n`;
        return [command.join(' '), what, `ended ${status}`, stderr.endsWith(last) ? 'and says why' : `and says: ${stderr}`, calls.filter((c) => c.startsWith('make ')).length, /installed into/.test(stdout)];
    }));
    assert.deepEqual(came, ends.map(([command, , what, times]) => [command.join(' '), what, 'ended 1', 'and says why', times, false]));
    const { status, stdout, stderr } = await run(PREFIX);
    assert.deepEqual([status, stdout, stderr], [0, `pg_textsearch ${VERSION} installed into /an/invented/lib: preload it, shared_preload_libraries = 'pg_textsearch'\n`, '']);
});

/** The two shells that are `sh` where the script runs, Debian's and the Mac's: the runner has both, and so has a Mac. */
const SHELLS = ['/bin/dash', '/bin/bash'];

// @lesson -- red without the script's traps: a file that did not come, one that was another, a compilation that failed and an interruption each
// left the work folder and the .debs behind.
test('however the script ends, what it had fetched goes: where a download or the compilation fails, another file came, or it is stopped by hand, with the status that a shell gives the signal', async () => {
    const ends = SHELLS.flatMap((shell) => [
        ...['curl *server-dev-17_*', 'curl *libpq-dev_*', 'curl *pg_textsearch.tar.gz *', 'sha256sum *libpq-dev_*', 'sha256sum *pg_textsearch.tar.gz', 'make *', 'make *install *'].map((fails) => [['build'], { shell, fails }, 1] as const),
        ...['curl *', 'sha256sum *', 'make *', 'make *install *'].map((fails) => [PREFIX, { shell, fails }, 1] as const),
        ...['mktemp *', 'tar *'].flatMap((fails) => [['build'], PREFIX].map((command) => [command, { shell, fails }, 2] as const)),
        ...([['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const).flatMap(([signal, status]) =>
            [['build'], PREFIX].flatMap((command) => ['curl *', 'make *'].map((holds) => [command, { shell, holds, signal }, status] as const))),
    ]);
    const told = (command: readonly string[], how: Case, status: number | null, left: readonly string[]) => `${command.join(' ')}, ${JSON.stringify(how)}: ended ${status}, ${left.join(' and ') || 'nothing'} left`;
    const came = await Promise.all(ends.map(async ([command, how]) => {
        const { status, stderr, left } = await run(command, how);
        // Stopped by hand, it does not say of a download that it was tried for two minutes, nor of a compilation that it failed.
        return `${told(command, how, status, left)}${'holds' in how && /not fetched|was not/.test(stderr) ? `, and says: ${stderr}` : ''}`;
    }));
    assert.deepEqual(came, ends.map(([command, how, status]) => told(command, how, status, [])));
});

// @lesson -- red with what each command is of read by a ${2:?} (textsearch.sh): under the trap on EXIT the Mac's sh forgets that failure, and
// whoever called `prefix` with nothing after it, or `container` with a service of no id, was told 0 and went on as if the extension were built.
test('@lesson a command that lacks what it is of says how the script is used and ends 64, as no command does, under each sh it runs on, and asks nothing', async () => {
    const given = [[], ['prefix'], ['container'], ['key'], ['prefix', ''], ['container', ''], ['key', ''], ['container', '', '/a/folder']];
    const usage = /^#   textsearch\.sh (.+?)(?: {2,}.*)?$/gm;
    const came = await Promise.all([...SHELLS, '/bin/sh'].flatMap((shell) => given.map(async (command) => ({ shell, command, ...await run(command, { shell }) }))));
    for (const { shell, command, status, stdout, stderr, calls, left } of came) {
        const of = `${shell}: ${JSON.stringify(command)}`;
        assert.deepEqual([status, stdout, calls.filter((call) => call !== '' && call !== 'rm -rf'), left], [64, '', [], []], of);
        // As its head writes each command, and no shell's word of its own beside it.
        const said = /^usage: tools\/db\/textsearch\.sh (.+)\n$/.exec(stderr)?.[1]?.split(' | ');
        assert.deepEqual(said?.toSorted(), [...SCRIPT.matchAll(usage)].map((m) => m[1]).toSorted(), `${of}: ${stderr}`);
    }
});

test('nothing that the script\'s environment names is taken away', async () => {
    const somebodys = mkdtempSync(join(tmpdir(), 'textsearch-somebodys-'));
    try {
        const { status } = await run([], { env: { work: somebodys, headers: somebodys, dev: somebodys } });
        assert.deepEqual([status, existsSync(somebodys)], [64, true]);
    } finally {
        rmSync(somebodys, { recursive: true, force: true });
    }
});

/** The program the script asks for all it does of a container, by the name the script has for it. ANSWERS stands in its place, and starts none. */
const PROGRAM = /^ *(\w+) cp "\$0" /m.exec(SCRIPT)![1]!;

// What answers for it: the container is a folder of the case, its image and architecture the case's; what it is asked is logged, but for
// what every install ends with. Its build is `BUILT`, installed and, where an archive is named, packed; an archive unpacked is what it holds.
const ANSWERS = `#!/bin/sh
in_container() { case $1 in the-server:*) echo "$CASE/container/\${1##*/}" ;; *) echo "$1" ;; esac; }
case $* in *psql*|*pg_isready*) exit 0 ;; esac
printf '%s\\n' "$*" >> "$CASE/calls"
case "$*" in
  'inspect --format {{.Image}} the-server') echo "sha256:$IMAGE" ;;
  'exec the-server dpkg --print-architecture') echo "$ARCHITECTURE" ;;
  'exec the-server sh /tmp/textsearch.sh build'*)
    echo "$BUILT" > "$CASE/container/installed"
    [ $# -lt 6 ] || cp "$CASE/container/installed" "$(in_container "the-server:$6")" ;;
  'exec the-server tar -xf /tmp/pg_textsearch.tar -C / --no-overwrite-dir') cp "$CASE/container/pg_textsearch.tar" "$CASE/container/installed" ;;
  cp\\ *) cp "$(in_container "$2")" "$(in_container "$3")" ;;
  'restart the-server') ;;
  *) echo "not asked of it: $*" >&2; exit 1 ;;
esac
`;

/** The script as `text` has it, run beside a container of a server: `run` runs one of its commands and says how it ended, what docker was asked
 * and what the container then holds installed; `folder` is where a build is kept. */
function beside(body: (run: (command: readonly string[], change?: { readonly text?: string; readonly image?: string; readonly architecture?: string; readonly built?: string })
=> { status: number | null; stdout: string; stderr: string; calls: string[]; installed: string }, folder: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), 'textsearch-kept-'));
    try {
        mkdirSync(join(dir, 'bin'));
        writeFileSync(join(dir, 'bin', PROGRAM), ANSWERS, { mode: 0o755 });
        body((command, { text = SCRIPT, image = 'a'.repeat(64), architecture = 'amd64', built = 'a build' } = {}) => {
            rmSync(join(dir, 'container'), { recursive: true, force: true });
            rmSync(join(dir, 'calls'), { force: true });
            mkdirSync(join(dir, 'container'));
            writeFileSync(join(dir, 'textsearch.sh'), text);
            const { status, stdout, stderr } = spawnSync('/bin/sh', [join(dir, 'textsearch.sh'), ...command], {
                cwd: dir, encoding: 'utf8', timeout: 60_000, env: { PATH: `${join(dir, 'bin')}:${process.env['PATH']}`, CASE: dir, IMAGE: image, ARCHITECTURE: architecture, BUILT: built } });
            const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
            return { status, stdout, stderr, calls: read('calls').replaceAll(dir, '').trimEnd().split('\n'), installed: read('container/installed').trimEnd() };
        }, join(dir, 'kept'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const BUILDS = ['cp /textsearch.sh the-server:/tmp/textsearch.sh', 'exec the-server sh /tmp/textsearch.sh build /tmp/pg_textsearch.tar', 'cp the-server:/tmp/pg_textsearch.tar /kept/pg_textsearch.tar', 'restart the-server'];
const TAKES = ['cp /kept/pg_textsearch.tar the-server:/tmp/pg_textsearch.tar', 'exec the-server tar -xf /tmp/pg_textsearch.tar -C / --no-overwrite-dir', 'restart the-server'];

test('a build is kept with its sha256, and the next server is given it in place of a build of its own', () => beside((run, folder) => {
    const first = run(['container', 'the-server', folder], { built: 'the first build' });
    assert.deepEqual([first.status, first.calls, first.installed, first.stderr], [0, BUILDS, 'the first build', '']);
    const next = run(['container', 'the-server', folder], { built: 'another build' });
    assert.deepEqual([next.status, next.calls, next.installed, next.stderr], [0, TAKES, 'the first build', '']);
    const sha256 = createHash('sha256').update('the first build\n').digest('hex');
    assert.equal(readFileSync(join(folder, 'pg_textsearch.tar.sha256'), 'utf8'), `${sha256}\n`);
    assert.match(next.stdout, new RegExp(`from the build kept in .*, whose sha256 is ${sha256}\n`));
    // The control: no folder named, a build as ever, and nothing kept.
    rmSync(folder, { recursive: true });
    const alone = run(['container', 'the-server'], { built: 'its own' });
    assert.deepEqual([alone.status, alone.calls, alone.installed, existsSync(folder)], [0, [BUILDS[0], 'exec the-server sh /tmp/textsearch.sh build', 'restart the-server'], 'its own', false], alone.stderr);
}));

// @lesson -- red with a kept file taken for what it is called: a build cut short, or changed since, would be unpacked into the server's folders.
test('a kept file that is not the build its sha256 was written for is not given to a server: it is said, and built and kept again', () => beside((run, folder) => {
    const [kept, sha256] = [join(folder, 'pg_textsearch.tar'), join(folder, 'pg_textsearch.tar.sha256')];
    for (const [what, spoil] of [['one byte more', () => writeFileSync(kept, 'the first build\n.')], ['cut short', () => writeFileSync(kept, 'the first')], ['empty', () => writeFileSync(kept, '')],
        ['another\'s sha256', () => writeFileSync(sha256, `${'0'.repeat(64)}\n`)], ['no sha256', () => rmSync(sha256)], ['both empty', () => { writeFileSync(kept, ''); writeFileSync(sha256, ''); }]] as const) {
        run(['container', 'the-server', folder], { built: 'the first build' });
        spoil();
        const again = run(['container', 'the-server', folder], { built: 'a second build' });
        assert.deepEqual([again.status, again.calls, again.installed], [0, BUILDS, 'a second build'], `${what}: ${again.stderr}`);
        assert.match(again.stderr, /pg_textsearch\.tar is not the build whose sha256 was written with it: it is built again\n/, what);
        assert.deepEqual(run(['container', 'the-server', folder]).calls, TAKES, `${what}: the second build is the one kept`);
        rmSync(folder, { recursive: true });
    }
}));

test('a build that fails is kept nowhere, and the server is not started on it', () => beside((run, folder) => {
    const failed = run(['container', 'the-server', folder], { text: SCRIPT.replace(/ exec "\$id" sh \/tmp\/textsearch\.sh build/, ' exec "$id" false') });
    assert.deepEqual([failed.status, failed.calls.includes('restart the-server'), existsSync(folder)], [1, false, false]);
}));

test('the name a build is kept under changes with the script, the image and the architecture, and with nothing else', () => beside((run) => {
    const key = (change: Parameters<typeof run>[1] = {}) => { const { status, stdout, stderr } = run(['key', 'the-server'], change); assert.equal(status, 0, stderr); return stdout.trimEnd(); };
    const now = key();
    assert.match(now, /^pg_textsearch-amd64-a{64}-[0-9a-f]{64}$/);
    assert.ok(now.endsWith(createHash('sha256').update(SCRIPT).digest('hex')));
    assert.equal(key({ built: 'another' }), now);
    const others = [key({ text: SCRIPT.replace('PG_TEXTSEARCH_VERSION=', 'PG_TEXTSEARCH_VERSION=9') }), key({ text: `${SCRIPT}\n` }), key({ image: `${'a'.repeat(63)}b` }), key({ architecture: 'arm64' })];
    assert.equal(new Set([now, ...others]).size, 5, others.join('\n'));
}));

/** The steps of a job's lines, each its text, an alias among them. */
const stepsOf = (lines: readonly string[]): string[] => lines.slice(lines.indexOf('    steps:') + 1).filter((line) => !/^\s*#/.test(line)).join('\n').split(/^ {6}- /m).slice(1).map((step) => step.trimEnd());

/** What is wrong with how the workflow keeps the build: nothing where every job with a server asks the cache under the script's own name for it,
 * and no other, waiting a minute at the most for each piece of it, then runs the script on that folder; and one job alone saves the folder, after
 * its build and where the cache had none. */
function keptFindings(text: string): string[] {
    const jobs = [...workflowJobs(text)].filter(([, lines]) => lines.includes('    services:')).map(([name, lines]) => [name, stepsOf(lines)] as const);
    const anchors = new Map<string, string>(jobs.flatMap(([, steps]) => steps.flatMap((step) => { const m = /^&([\w-]+)\n/.exec(step); return m === null ? [] : [[`*${m[1]!}`, step] as const]; })));
    const findings: string[] = [];
    const saves: string[] = [];
    for (const [name, steps] of jobs) {
        const [asked, kept, run, save] = ['key=$(sh tools/db/textsearch.sh key "${{ job.services.postgres.id }}")', 'uses: actions/cache/restore@', 'run: sh tools/db/textsearch.sh container ', 'uses: actions/cache/save@']
            .map((words) => steps.findIndex((step) => (anchors.get(step) ?? step).includes(words))) as [number, number, number, number];
        if (run < 0 || !(0 <= asked && asked < kept && kept < run)) { findings.push(`${name} builds without asking for the build kept`); continue; }
        const [key, restore, container] = [asked, kept, run].map((i) => anchors.get(steps[i]!) ?? steps[i]!) as [string, string, string];
        const folder = /container "\$\{\{ job\.services\.postgres\.id \}\}" (\S+)$/m.exec(container)?.[1];
        const held = `\n        with:\n          path: ${folder}\n          key: \${{ steps.textsearch.outputs.key }}`;
        if (!key.includes('\n        id: textsearch\n') || !key.endsWith('\n          echo "key=$key" >> "$GITHUB_OUTPUT"')) findings.push(`${name} says the script's name for the build to no other step`);
        if (!restore.includes('\n        id: textsearch-kept\n') || !restore.includes("\n          SEGMENT_DOWNLOAD_TIMEOUT_MINS: '1'\n")) findings.push(`${name} asks the cache with no name for its answer, or waits past a minute for a piece of it`);
        if (!restore.endsWith(held)) findings.push(`${name} asks the cache for something else than the folder it builds in, under the script's name for it`);
        if (save < 0) continue;
        saves.push(name);
        if (save < run) findings.push(`${name} saves before it builds`);
        if (!steps[save]!.includes("\n        if: steps.textsearch-kept.outputs.cache-hit != 'true'\n") || !steps[save]!.endsWith(held)) findings.push(`${name} saves something else than what it built where the cache had none`);
    }
    if (saves.length !== 1) findings.push(`${saves.length} jobs save the build`);
    return findings;
}

test('every job of the workflow with a server asks for the build kept and builds its own where there is none; one saves it', () => {
    const text = WORKFLOWS.get('ci.yml')!;
    assert.deepEqual(keptFindings(text), []);
    assert.equal([...workflowJobs(text)].filter(([, lines]) => lines.includes('    services:')).length, 3, 'the control: the gates\', the tests\' and the Python SDK\'s');
    const save = /      - name: pg_textsearch's build, saved\n(?: {8}.*\n)+/.exec(text)![0];
    const other = 'asks the cache for something else than the folder it builds in, under the script\'s name for it';
    for (const [was, put, said] of [
        ['      - *textsearch-kept\n', '', ['tests builds without asking for the build kept']],
        ['      - *textsearch-key\n      - *textsearch-kept\n', '      - *textsearch-kept\n      - *textsearch-key\n', ['tests builds without asking for the build kept']],
        ['          key: ${{ steps.textsearch.outputs.key }}\n', '          key: ${{ steps.textsearch.outputs.key }}\n          restore-keys: pg_textsearch-\n', ['gates-only', 'tests', 'python-sdk'].map((job) => `${job} ${other}`)],
        ['          path: /home/runner/.cache/genesysbrain/pg_textsearch\n', '          path: /home/runner/.cache/pg_textsearch\n', ['gates-only', 'tests', 'python-sdk'].map((job) => `${job} ${other}`)],
        ['        id: textsearch\n', '', ['gates-only', 'tests', 'python-sdk'].map((job) => `${job} says the script's name for the build to no other step`)],
        ['          echo "key=$key" >> "$GITHUB_OUTPUT"\n', '', ['gates-only', 'tests', 'python-sdk'].map((job) => `${job} says the script's name for the build to no other step`)],
        ['        id: textsearch-kept\n', '', ['gates-only', 'tests', 'python-sdk'].map((job) => `${job} asks the cache with no name for its answer, or waits past a minute for a piece of it`)],
        ["          SEGMENT_DOWNLOAD_TIMEOUT_MINS: '1'\n", "          SEGMENT_DOWNLOAD_TIMEOUT_MINS: '10'\n", ['gates-only', 'tests', 'python-sdk'].map((job) => `${job} asks the cache with no name for its answer, or waits past a minute for a piece of it`)],
        [save, '', ['0 jobs save the build']],
        ['      - *textsearch\n', `      - *textsearch\n${save}`, ['2 jobs save the build']],
        ["        if: steps.textsearch-kept.outputs.cache-hit != 'true'\n", '', ['gates-only saves something else than what it built where the cache had none']],
        ['      - &textsearch\n', `${save}      - &textsearch\n`, ['gates-only saves before it builds']],
    ] as const) {
        assert.ok(text.includes(was), `the control: ${was}`);
        assert.deepEqual(keptFindings(text.replace(was, () => put)), said, put);
    }
});
