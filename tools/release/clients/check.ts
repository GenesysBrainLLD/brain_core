// The clients of one release on the server of another, by the older one's own lessons: the last release's on this tree's server and this
// tree's on the last one's, and the same with the release that began the major, where that is another. It is run before a release and not at
// each push, for its minutes (docs/architecture/releases.md, which says what each line asks). The older release is taken out of git;
// whose its folders are, and which of its suites put a client before the server, is read from its imports (sides.ts); each way is a tree
// made of the two (trees.ts), whose lessons run at once with the others' (way.ts), and what they say is judged by verdict.ts.
//
//   tools/release-clients       on the cluster DATABASE_URL names, which it wants empty, allow_system_table_mods on
//
// IT TAKES AWAY WHAT ITS RUN MADE, AND NOTHING ELSE: its files, in one folder, the ways' temporary ones too; its processes and its databases,
// by the numbers of those that said themselves there (witness.ts), and what else has its home or its temporary files there; the roles its
// suites make, by their names (testing/cluster.ts). What is there still, or came to the cluster from elsewhere, it says, and leaves to whoever
// runs it. The command's own process starts the keeper (keeper.ts), and holds its stdin: told to stop, or gone, its keeper ends the ways and
// takes away what they left; the keeper gone instead, the command does. Both killed at once, the ways end by themselves, and the folder and
// the databases are left to whoever killed them.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { NotComparable, firstRelease, lastRelease, namedVersion, sectionsAfter, sectionsOf, treeRead, writtenOf, type Release } from '../../compare/release.ts';
import { invokedAsScript } from '../../script.ts';
import { positive, type Report } from '../../tests/run.ts';
import { LESSONS_FILE, NUMBERS, type Told } from './reporter.ts';
import { NotRunnable } from './sides.ts';
import { mixed, takenOlder, type Older } from './trees.ts';
import { ACCEPTED_FILE, acceptedIn, verdictOf, type Pair, type Verdict, type Way } from './verdict.ts';
import type { Order } from './way.ts';
import { SEEN_FILE, STAYS, seenIn } from './witness.ts';

/** The repository this module is in. */
const REPO = join(import.meta.dirname, '..', '..', '..');

const COMMAND = 'release-clients';
/** Where the run's folder is made, whatever TMPDIR names: a Unix socket's path holds some 100 bytes, of which macOS's own takes 57. */
const TEMPORARY = '/tmp';
/** How long the processes of a run cut short are waited for: run.ts gives what it ends ten seconds of them. */
const ENDING_MS = 30_000;
const TICK_MS = 100;
/** How long a suite's process stays past its end (witness.ts), for the suites of a release that is out: far past the moment between their two looks. */
const STAYS_MS = 1_000;
/** The lines of what a way said that are printed where it left no account. */
const TAIL = 12;

const linesOf = <Line>(file: string): readonly Line[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Line) : []);

/** The releases a tree's clients and server are held to: the last, and the one that began the major, once where they are one. */
function releasesOf(repo: string, last: Release): readonly Release[] {
    const first = firstRelease(repo, namedVersion(repo));
    return first === null || first.tag === last.tag ? [last] : [last, first];
}

/** What is asked of the cluster before a run and after: what it refuses, null where nothing. */
export type Cluster = (step: 'free' | 'left', files: readonly string[]) => string | null;

/** The program that asks it (testing/cluster.ts), run to its end. */
const cluster: Cluster = (step, files) => {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [join(import.meta.dirname, 'testing', 'cluster.ts'), step, ...files], { encoding: 'utf8' });
    return status === 0 ? null : (error?.message ?? `${stdout}${stderr}`).trim();
};

/** Two releases' ways, as they are run: whose clients on whose server, and the side of the older one's tree that is the newer's. */
const WAYS = [
    { side: 'server', name: (tag: string) => `the clients of ${tag} on this tree's server` },
    { side: 'clients', name: (tag: string) => `this tree's clients on the server of ${tag}` },
] as const;

/** What a run is given: when it is to end, who hears its lines, who asks the cluster, and how long each suite's process stays there for the others'. */
export type Given = { readonly told: AbortSignal; readonly say: (line: string) => void; readonly asked: Cluster; readonly staysMs: number };

/** A way that runs: told to end; ended, with why where it left no account; and what it said, where it left one. */
type Running = { readonly end: () => void; readonly ended: Promise<string | null>; readonly said: () => Way };

function started(folder: string, repo: string, older: Older, { side, name }: (typeof WAYS)[number], { atOnce, staysMs }: Pick<Order, 'atOnce'> & Pick<Given, 'staysMs'>): Running {
    const tree = `${folder}/tree`;
    const file = (what: string): string => join(folder, what);
    mkdirSync(file('tmp'), { recursive: true });
    mixed(tree, older, side, repo);
    const order: Order = { tree, install: !older.samePackages, suites: [...older.suites.crossing.keys()], atOnce, report: file('report') };
    writeFileSync(file('order'), JSON.stringify(order));
    const env = {
        ...process.env, TZ: 'UTC', TMPDIR: file('tmp'), [SEEN_FILE]: file('seen'), [LESSONS_FILE]: file('lessons'),
        [NUMBERS]: `${writtenOf(namedVersion(repo))} ${writtenOf(older.release.version)}`, [STAYS]: String(staysMs),
    };
    const way = spawn(process.execPath, [join(import.meta.dirname, 'way.ts'), file('order')], { env, stdio: ['pipe', openSync(file('out'), 'w'), openSync(file('err'), 'w')] });
    way.stdin?.on('error', () => {});
    const without = (): string => `${name(older.release.tag)}: its run ended with no account\n${['out', 'err'].flatMap((what) => readFileSync(file(what), 'utf8').trimEnd().split('\n').slice(-TAIL)).join('\n')}`;
    return {
        end: () => { way.stdin?.end(); },
        ended: new Promise<void>((resolve) => { way.once('error', () => resolve()).once('exit', () => resolve()); }).then(() => (existsSync(file('report')) ? null : without())),
        said: () => ({
            name: name(older.release.tag), tree, server: side === 'server' ? repo : tree, newer: repo, suites: older.suites.crossing,
            told: linesOf<Told>(file('lessons')), seen: seenIn(file('seen')), report: JSON.parse(readFileSync(file('report'), 'utf8')) as Report,
        }),
    };
}

/** The ways run in `folder`, and what they say; `told`, that they are to end. */
async function run(repo: string, folder: string, { told, say, asked, staysMs }: Given): Promise<Verdict> {
    const named = namedVersion(repo);
    const sections = sectionsOf(readFileSync(join(repo, 'CHANGELOG.md'), 'utf8'));
    const accepted = acceptedIn(readFileSync(join(repo, ACCEPTED_FILE), 'utf8'));
    const releases = releasesOf(repo, lastRelease(repo, named, sections));
    const refused = asked('free', []);
    if (refused !== null) throw new NotRunnable(refused);
    const olders = releases.map((release) => takenOlder(join(folder, release.tag), repo, release));
    const all = positive('GENESYSBRAIN_TEST_CONCURRENCY', process.env.GENESYSBRAIN_TEST_CONCURRENCY, true) ?? availableParallelism() - 1;
    const atOnce = Math.max(1, Math.floor(all / (olders.length * WAYS.length)));
    say(`this tree is ${treeRead(repo)}`);
    for (const { release: { tag }, suites: { crossing, others, byHand }, sides, samePackages } of olders) {
        say(`${tag} and this tree, each one's clients on the other's server: ${crossing.size} suites of ${tag} each way, ${atOnce} at once${samePackages ? '' : `, on the packages of its own lock, which npm installs`}`);
        say(`  the clients ${sides.clients.join(', ')}; the server ${sides.server.join(', ')}; each side's own ${sides.shared.join(', ') || 'none'}`);
        if (others.length > 0) say(`  not run: ${others.length} more of ${tag}'s, which reach a client and are not seen to start a server: ${others.join(', ')}`);
        if (byHand.length > 0) say(`  not run either: ${byHand.length} that start a server and reach no client: they call it by hand`);
    }
    told.throwIfAborted();
    const [forth, back] = WAYS;
    const running = olders.map((older, i) => {
        const on = (way: (typeof WAYS)[number], n: number): Running => started(join(folder, `${i}${n}`), repo, older, way, { atOnce, staysMs });
        return { sections: sectionsAfter(sections, older.release), ways: [on(forth, 0), on(back, 1)] as const };
    });
    const each = running.flatMap(({ ways }) => ways);
    const end = (): void => { for (const way of each) way.end(); };
    told.addEventListener('abort', end, { once: true });
    if (told.aborted) end();
    // One that ends with no account ends the others: nothing can be said of the two.
    const cut: string[] = [];
    await Promise.all(each.map(async ({ ended }) => {
        const why = await ended;
        if (why === null) return;
        cut.push(why);
        end();
    }));
    told.throwIfAborted();
    if (cut[0] !== undefined) throw new NotRunnable(cut[0]);
    return verdictOf(running.map(({ sections: after, ways: [one, other] }): Pair => ({ ways: [one.said(), other.said()], sections: after })), accepted);
}

/** The processes of this machine, each with its group's number and its command. */
function processes(): ReadonlyArray<{ readonly pid: number; readonly group: number; readonly command: string }> {
    const { stdout } = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,pgid=,command='], { encoding: 'utf8', maxBuffer: 1 << 28 });
    return [...stdout.matchAll(/^ *(\d+) +(\d+) +(.*)$/gm)].map(([, pid, group, command = '']) => ({ pid: Number(pid), group: Number(group), command }));
}

/** The processes whose home or temporary files are under `folder`, by the environment each was started with, as /proc holds it, or ps where there is none. */
function living(folder: string): ReadonlySet<number> {
    const environment = (pid: string): string => { try { return readFileSync(`/proc/${pid}/environ`, 'utf8'); } catch { return ''; } };
    const all = existsSync('/proc') ? readdirSync('/proc').map((pid) => `${pid} ${environment(pid)}`)
        : spawnSync('ps', ['-AEww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout.split('\n');
    return new Set(all.filter((line) => ['HOME', 'TMPDIR'].some((name) => line.includes(`${name}=${folder}/`))).map((line) => Number.parseInt(line, 10)));
}

/** What a run left taken away: its processes ended, its databases dropped, its folder removed; what is there still, a line each. */
export async function swept(folder: string, asked: Cluster, endingMs = ENDING_MS): Promise<readonly string[]> {
    /** The processes `look` finds, by their numbers, once it finds none or they had the time to end. */
    const still = async (look: () => ReturnType<typeof processes>): Promise<readonly number[]> => {
        const until = performance.now() + endingMs;
        for (;;) {
            const there = look();
            if (there.length === 0 || performance.now() >= until) return there.map(({ pid }) => pid);
            await after(TICK_MS);
        }
    };
    // A way ends all it started before it ends. What is there after is one's that was killed.
    await still(() => processes().filter(({ command }) => command.includes(`way.ts ${folder}/`)));
    const files = existsSync(folder) ? readdirSync(folder).map((name) => join(folder, name, 'seen')).filter((file) => existsSync(file)) : [];
    // Its processes are those that said themselves; what is in a group one of them leads, as node --test does what the suites start; and what
    // has its home or its temporary files in the folder, as the CLI that a suite puts on a terminal of its own, and so in no such group. One
    // that has a file of the folder open is somebody else's. So is one that runs another program under a number of theirs, given again; it is
    // asked before any is ended, for one that has ended names no program. A number said with no program is nobody's.
    const its = new Map(files.flatMap(seenIn).filter(({ program }) => program !== '').map(({ pid, program }) => [pid, basename(program)]));
    for (const { pid, command } of processes()) if (!command.includes(its.get(pid) ?? '')) its.delete(pid);
    const all = await still(() => {
        const here = living(folder);
        const there = processes().filter(({ pid, group }) => its.has(pid) || its.has(group) || here.has(pid));
        for (const { pid } of there) try { process.kill(pid, 'SIGKILL'); } catch { /* it has ended */ }
        return there;
    });
    const refused = files.length === 0 ? null : asked('left', files);
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    return [...(all.length > 0 ? [`its processes ${all.join(', ')} have not ended`] : []), ...(refused === null ? [] : [refused])];
}

/** The ways run in a folder and judged, each line said, and what they left taken away, however they ended; the exit code. */
export async function released(repo: string, folder: string, given: Given): Promise<number> {
    const { told, say, asked } = given;
    let exit = 1;
    try {
        const { said, problems } = await run(repo, folder, given);
        for (const line of [...said, ...problems, `${COMMAND}: ${problems.length} problem(s)`]) say(line);
        exit = problems.length === 0 ? 0 : 1;
    } catch (error) {
        // A terminal's signal ends the programs started here too, and their failure comes before this process hears of it.
        await after(TICK_MS);
        if (told.aborted) say(`${COMMAND}: stopped before its end: nothing is said of the two`);
        else say(`${COMMAND}: ${error instanceof NotRunnable || error instanceof NotComparable ? error.message : (error as Error).stack ?? String(error)}`);
    }
    const left = await swept(folder, asked);
    for (const line of left) say(`${COMMAND}: left behind: ${line}`);
    return left.length > 0 ? 1 : exit;
}

/** The keeper's run (keeper.ts), told to stop by a signal, by the end of its stdin or by its reader's going; its exit code. */
export async function keep(folder: string): Promise<number> {
    const told = new AbortController();
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => told.abort());
    process.stdin.on('end', () => told.abort()).on('error', () => told.abort()).resume();
    process.stdout.on('error', () => told.abort());
    const exit = await released(REPO, folder, { told: told.signal, say: (line) => { process.stdout.write(`${line}\n`); }, asked: cluster, staysMs: STAYS_MS });
    process.stdin.destroy();
    return exit;
}

/** The command's own process: the keeper started, told when to stop, and, ended by a signal, what it left taken away here; its exit. */
async function command(): Promise<number> {
    const began = performance.now();
    let end = (): void => {};
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => end());
    process.stdout.on('error', () => {});
    const folder = realpathSync(mkdtempSync(join(TEMPORARY, 'gb-ways-')));
    const keeper = spawn(process.execPath, [join(import.meta.dirname, 'keeper.ts'), folder], { stdio: ['pipe', 'inherit', 'inherit'] });
    keeper.stdin.on('error', () => {});
    end = () => { keeper.stdin.end(); };
    const code = await new Promise<number | null>((resolve) => { keeper.once('error', () => resolve(null)).once('exit', (exit) => resolve(exit)); });
    keeper.stdin.destroy();
    if (code === null) {
        const left = await swept(folder, cluster);
        process.stdout.write([`${COMMAND}: its keeper was killed: nothing is said of the two`, ...left.map((line) => `${COMMAND}: left behind: ${line}`), ''].join('\n'));
    }
    const seconds = Math.round((performance.now() - began) / 1000);
    process.stdout.write(`${COMMAND}: ${Math.floor(seconds / 60)} min ${seconds % 60} s\n`);
    return code ?? 1;
}

if (invokedAsScript(import.meta.filename)) process.exitCode = await command();
