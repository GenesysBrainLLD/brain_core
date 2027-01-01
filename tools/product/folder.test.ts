// What the two commands that take a folder of ./tools/up's share (folder.ts), on folders as a start leaves them (testing/startedFolder.ts): the
// folder held by one run alone; whose keys are made, and which folder is refused for one it lacks; and what a start says of the certificates'
// term, at once and each day, asked at an instant the lesson gives. The commands themselves are other suites' (up.test.ts, up.refused.test.ts,
// up.ends.test.ts, renew.test.ts). Needs no server. TEST MATERIAL ONLY.
//
// @lesson -- red where two runs hold one folder, or one that was cut short keeps the next out of it; where a list of processes that tells
// nothing is read as nobody there; where new keys are made beside a database, or a folder without one of its own is taken for whole; where
// what the system refuses of a file ends in a stack, or in nothing to do; or where a start, or a product that is on, says nothing, or no
// command, of an end that is near or past.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { delimiter, join, sep } from 'node:path';
import { VALIDITY_DAYS, provisionDev, renewDev } from '../../services/masker/src/custody/testing/provision.ts';
import { createMaskerLogger } from '../../services/masker/src/log/maskerLogger.ts';
import {
    CERTIFIED, HANDED_FOR, UpRefused, certifiedIn, certifiedUntil, endedBy, held, inShell, isFirstRun, materialIn, refusalOf, refuseMissing, saidDaily, termSaid, uncertifiedSaid,
} from './folder.ts';
import { filesOf, startedFolders, type StartedFolders } from './testing/startedFolder.ts';

const REPO = join(import.meta.dirname, '..', '..');
const DAY_S = 86_400;
const TERM_S = VALIDITY_DAYS['ingress-p256'] * DAY_S;
const NOW = Math.floor(Date.now() / 1000);

let folders: StartedFolders;
before(() => { folders = startedFolders(); });
after(() => folders?.close());

/** The folder of a lesson's own, its marks by their level: the folder's, a file, then each one a run takes the one below under, a link to nothing. */
function marked(t: TestContext) {
    const folder = folders.startedAt(NOW);
    // The system's list of processes, as `ps` writes it: this one, which asks for it, and one run of ./tools/up's, process 4194301.
    const bin = join(folders.root, `bin of ${folder.split(sep).at(-1)}`);
    mkdirSync(bin);
    const lists = (script: string) => writeFileSync(join(bin, 'ps'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    lists(LISTED);
    const path = process.env.PATH;
    t.after(() => { process.env.PATH = path; });
    process.env.PATH = `${bin}${delimiter}${path}`;
    const { lstatSync: is, readFileSync: read, readlinkSync: readLink, rmSync: remove, symlinkSync: link, writeFileSync: write } = fs;
    const at = (level: number) => join(folder, `running${'.taking'.repeat(level)}`);
    return {
        folder, at, lists,
        /** Whom each mark names, by its level: the fifth is one more than any case here leaves. */
        marks: () => [0, 1, 2, 3, 4].map((level) => (is(at(level), { throwIfNoEntry: false }) === undefined ? null : level === 0 ? read(at(0), 'utf8') : readLink(at(level)))),
        leave: (level: number, named: string | null) => {
            remove(at(level), { force: true });
            if (named === null) return;
            if (level === 0) write(at(0), named);
            else link(named, at(level));
        },
        refused: (why: string, what?: string) => assert.throws(() => held(folder, process.pid), (error) => error instanceof UpRefused && error.message === why, what),
    };
}

const LISTED = 'echo "$PPID node"; echo "4194301 node tools/product/up.ts"';
/** This run's own, those of a run that is gone, and of the one that is there. */
const [OURS, GONE, THERE] = [`${process.pid}\n${process.pid}\n`, `${process.pid + 1_000_000}\n1\n`, '4194301\n4194302\n'];
const NONE = [null, null, null, null, null];
/** What is asked first of whoever is to take a mark away. */
const byHand = (mark: string) => `make sure that no product runs on the folder, in any terminal, then remove '${mark}', and run this again`;
/** How to tell whether the run a mark names is this folder's. */
const whose = (pid: number, mark: string) => `ps -ww -p ${pid} -o command= prints the folder it was given, and ${process.platform === 'linux' ? `readlink /proc/${pid}/cwd` : `lsof -a -p ${pid} -d cwd`} where it runs, `
    + `which a relative one starts from: where that is not this one, another folder's run took the number: ${byHand(mark)}`;
const anothers = (mark: string) => `the folder is another run's, process 4194301's: stop it, with Ctrl-C in its terminal, and run this again. ${whose(4194301, mark)}`;

test('@lesson a folder is held by one run alone, whom its mark names: refused, by its process, where a mark is of a run that is there, whichever it is, and left as it was; and kept from nobody by the marks of runs that are gone, however many, by one cut short as it was made, or by a link to nothing', (t) => {
    const { folder, at, marks, leave, refused } = marked(t);
    for (const left of [[THERE], [GONE, THERE], [null, THERE], ['', THERE], [GONE, GONE, THERE]]) {
        left.forEach((named, level) => leave(level, named));
        refused(anothers(at(left.length - 1)), JSON.stringify(left));
        assert.deepEqual(marks(), [...left, ...NONE].slice(0, 5), 'each as it was');
        left.forEach((_, level) => leave(level, null));
    }
    for (const left of [[], [GONE], [''], [null, GONE], [GONE, GONE], ['', GONE, GONE], [GONE, GONE, GONE, GONE], 'a link to nothing'] as const) {
        if (typeof left === 'string') fs.symlinkSync(join(folder, 'nothing'), at(0));
        else left.forEach((named, level) => leave(level, named));
        const { free } = held(folder, process.pid);
        assert.deepEqual(marks(), [OURS, null, null, null, null], JSON.stringify(left));
        free();
        assert.deepEqual(filesOf(folder), folders.files, 'nothing left beside');
    }
    // What is no mark at all is not taken away: the person is told of it by its path, and what to make sure of before.
    mkdirSync(at(0));
    refused(`the folder's mark cannot be made or read: ${byHand(at(0))}`);
    fs.rmdirSync(at(0));
    writeFileSync(at(1), GONE);
    refused(`the folder's mark cannot be made or read: ${byHand(at(1))}`);
    rmSync(at(1));
    // The run gone, and its keeper, which ends what it started, there still.
    leave(0, `${process.pid + 1_000_000}\n4194301\n`);
    refused(`the folder's run is ending, its keeper process 4194301's: run again once it has. ${whose(4194301, at(0))}`);
    leave(0, null);
    // The run and its keeper gone, processes that a mark names there still, their numbers perhaps another folder's by now: how to tell.
    for (const level of [0, 1]) {
        leave(level, `${GONE}4194301\n17\n`);
        refused(`a run of the folder was killed, and processes it named are there still: 4194301. for p in 4194301; do ps eww $p | grep -qF '${folder}/' && echo $p; done prints the numbers of those that are its own: kill those, and run this again; `
            + `where it prints none, other runs took their numbers: ${byHand(at(level))}`);
        leave(level, null);
    }

    // What a renewal cut short was writing goes once the folder is held, by a start as by a renewal; a file of its person's own stays.
    for (const file of Object.values(CERTIFIED)) writeFileSync(`${materialIn(folder, file)}.renewing`, 'TEST');
    writeFileSync(join(folder, 'running.log'), 'their own');
    const { free, started } = held(folder, 4194301);
    started(17);
    assert.deepEqual([filesOf(folder), marks()[0]], [[...folders.files, 'running', 'running.log'].sort(), `4194301\n${process.pid}\n17\n`]);
    free();
    assert.ok(!existsSync(at(0)));
});

test('@lesson a list of processes that tells nothing says of nobody that they are gone: one that fails, whatever it has listed, one that lists nothing, one that lacks the process that asks for it, and no ps at all; each mark is left as it was, and a folder that has none is held all the same', (t) => {
    const { folder, at, marks, leave, lists, refused } = marked(t);
    const untold = (level: number) => `ps does not list what runs on this machine, so nothing tells whether a product runs on the folder: once it does, run this again; or ${byHand(at(level))}`;
    const there = process.env.PATH;
    for (const [what, script] of [['one that fails', `${LISTED}; exit 1`], ['one that is killed', `${LISTED}; kill -9 $$`], ['one that lists nothing', 'exit 0'], ['one that lists others alone', 'echo "4194301 node tools/product/up.ts"; echo "1$PPID node"'], ['none', null]] as const) {
        if (script === null) process.env.PATH = join(folders.root, 'nowhere');
        else lists(script);
        for (const [level, named] of [[0, THERE], [0, GONE], [1, THERE], [1, GONE]] as const) {
            leave(level, named);
            refused(untold(level), `${what}, ${JSON.stringify(named)} at ${level}`);
            assert.deepEqual(marks(), NONE.map((_, index) => (index === level ? named : null)), what);
            leave(level, null);
        }
        const { free } = held(folder, process.pid);
        assert.deepEqual(marks(), [OURS, null, null, null, null], what);
        free();
        assert.deepEqual(filesOf(folder), folders.files, what);
        process.env.PATH = there;
    }
});

test('@lesson whatever another run does between two steps of this one\'s, the folder\'s mark is made under this run\'s own second mark, or not at all; no second mark that another has made since is taken away, nor is the folder\'s written over where a run of 1.0.0 or 1.0.1, which asks for no second, has made it since; and a full disk leaves no more at each try, and nothing once there is room', (t) => {
    const { folder, at, marks, leave, refused } = marked(t);
    /** What is done as this run calls a function of the file system's on a mark, by its level: in the place of the call, which `call` makes. */
    const as = (name: 'readlinkSync' | 'rmSync' | 'symlinkSync' | 'writeFileSync', level: number, done: (call: () => unknown, time: number) => unknown) => {
        const real = fs[name] as (...given: unknown[]) => unknown;
        let times = 0;
        const { mock } = t.mock.method(fs, name, (...given: unknown[]) => (given[name === 'symlinkSync' ? 1 : 0] === at(level) ? done(() => real(...given), ++times) : real(...given)));
        syncBuiltinESMExports();
        return { times: () => times, end: () => { mock.restore(); syncBuiltinESMExports(); } };
    };
    t.after(() => syncBuiltinESMExports());
    const COMING = 'other runs take the folder and leave it, one after the other: run again once they have ended';
    const FULL = 'the disk is full, and nothing can be written in the folder: make room, then run this again';
    const full = () => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); };
    const passes = (what: string) => {
        const under: unknown[] = [];
        const making = as('writeFileSync', 0, (call) => { under.push(marks()); return call(); });
        const { free } = held(folder, process.pid);
        making.end();
        assert.deepEqual([under, marks()], [[[null, OURS, null, null, null]], [OURS, null, null, null, null]], what);
        free();
        assert.deepEqual(filesOf(folder), folders.files, what);
    };
    passes('nobody there');

    // The second mark another has made, in the place of the one that was read there: the folder is that run's.
    [GONE, GONE].forEach((named, level) => leave(level, named));
    const taken = as('symlinkSync', 2, (call) => { leave(1, THERE); return call(); });
    refused(anothers(at(1)));
    taken.end();
    assert.deepEqual(marks(), [GONE, THERE, null, null, null], 'the other\'s, as it made it');

    // Those of runs that are gone by then, each another than the one that was read: given up at the fifth, and not before.
    for (const others of [4, 5]) {
        [GONE, GONE].forEach((named, level) => leave(level, named));
        const coming = as('symlinkSync', 2, (call, time) => { if (time <= others) leave(1, `${process.pid + 1_000_000 + time}\n1\n`); return call(); });
        if (others < 5) passes('the last of them gone');
        else {
            refused(COMING);
            assert.deepEqual(marks(), [GONE, `${process.pid + 1_000_005}\n1\n`, null, null, null], 'nothing of this run\'s');
        }
        coming.end();
        assert.equal(coming.times(), 5);
    }

    // One that goes as it is read: there is none to take away.
    [null, GONE].forEach((named, level) => leave(level, named));
    const going = as('readlinkSync', 1, (call, time) => { if (time === 1) leave(1, null); return call(); });
    passes('gone as it was read');
    going.end();

    // A run of 1.0.0 or 1.0.1, which makes its mark once the one of a run that is gone has been taken away.
    leave(0, GONE);
    const older = as('rmSync', 0, (call) => { call(); older.end(); leave(0, THERE); });
    refused(COMING);
    assert.deepEqual(marks(), [THERE, null, null, null, null], 'its own, as it made it');
    leave(0, null);

    // A disk that takes a file, and nothing in it; then one that takes no file.
    const write = fs.writeFileSync;
    const nothing = as('writeFileSync', 0, () => { write(at(0), '', { flag: 'wx' }); full(); });
    for (const time of [1, 2, 3]) {
        refused(FULL);
        assert.deepEqual(marks(), ['', null, null, null, null], `at try ${time}`);
    }
    nothing.end();
    const none = as('symlinkSync', 1, full);
    refused(FULL);
    none.end();
    assert.deepEqual(marks(), ['', null, null, null, null]);
    passes('once there is room');
    const { mock: noFolder } = t.mock.method(fs, 'mkdirSync', full);
    syncBuiltinESMExports();
    assert.throws(() => held(join(folders.root, 'not there yet'), process.pid), (error) => error instanceof UpRefused && error.message === FULL);
    noFolder.restore();
});

test('@lesson keys are made for a folder that has none and names no database, and for no other; a folder that lacks one is refused by its name, those of a double where the double stands', () => {
    const empty = join(folders.root, 'empty');
    mkdirSync(empty);
    assert.deepEqual([isFirstRun(empty), isFirstRun(join(empty, 'not there'))], [true, true]);
    mkdirSync(join(empty, 'material.making'));
    assert.equal(isFirstRun(empty), true, 'a first run cut short');
    for (const name of ['database', 'database-url', 'material']) {
        const folder = join(folders.root, `with ${name}`);
        mkdirSync(folder);
        writeFileSync(join(folder, name), '');
        assert.equal(isFirstRun(folder), false, name);
    }
    // What the doubles read of the material, and what of it they have the core and the masker given (testing/doubles.ts), without which none starts.
    const handed = { identity: ['core/identity-client-secret', 'provider/person.json', 'localhost/provider.pem', 'localhost/provider.key'], models: ['core/models-key'] };
    for (const [double, files] of Object.entries(handed) as ReadonlyArray<readonly [keyof typeof handed, readonly string[]]>) {
        for (const file of files) {
            const folder = folders.startedAt(NOW);
            rmSync(materialIn(folder, file));
            assert.doesNotThrow(() => certifiedIn(folder), 'a start with no double hands it to nothing');
            assert.throws(() => refuseMissing(folder, HANDED_FOR[double]), (error) => error instanceof UpRefused && error.message.startsWith(`the folder's material is not as ./tools/up made it: ${materialIn(folder, file)} is not there. `), file);
        }
    }
    const without = folders.startedAt(NOW);
    for (const file of ['recovery/test-recovery-key.json', 'masker/test-backup.jwe']) rmSync(materialIn(without, file));
    assert.doesNotThrow(() => certifiedIn(without), 'what no process of a start reads may be kept elsewhere');
    rmSync(materialIn(without, 'localhost/ca.pem'));
    assert.doesNotThrow(() => { certifiedIn(without); refuseMissing(without, [...HANDED_FOR.identity, ...HANDED_FOR.models]); }, 'a product that comes up is not kept from it');
});

test('@lesson what the system refuses of a file of the folder\'s is told by that file, its code and what to do, whichever it is; a full disk as that, wherever it is met; what is of no file of the folder\'s keeps its stack; and a file of the material kept from its readers is said before any reads it, never told as missing', (t) => {
    const folder = folders.startedAt(NOW);
    const link = join(folders.root, 'a link to it');
    symlinkSync(folder, link);
    const failure = (code: string, path?: string) => Object.assign(new Error(`${code}: TEST`), { code, ...(path === undefined ? {} : { path }) });
    const file = join(folder, 'ner', 'hf');
    const opened = (given: string) => `chmod -R u+rwX '${given}', as the folder's owner, then run this again`;
    const ROOM = 'make room, then run this again';
    for (const [error, given, said] of [
        [failure('EACCES', file), folder, `${file} cannot be read or written: EACCES: ${opened(folder)}`],
        [failure('EPERM', file), link, `${file} cannot be read or written: EPERM: ${opened(link)}`],
        [failure('EISDIR', join(folder, 'database')), folder, `${join(folder, 'database')} cannot be read or written: EISDIR: put that right, or put the folder back from its latest copy, then run this again`],
        [failure('ENOSPC'), folder, `the disk is full, and nothing can be written in the folder: ${ROOM}`],
        [failure('EDQUOT', file), folder, `the disk is full, and nothing can be written in the folder: ${ROOM}`],
        [failure('ENOSPC', join(folders.root, 'gb-up-1')), folder, `the disk is full, and nothing can be written in ${folders.root}: ${ROOM}`],
        [new UpRefused('its own words'), folder, 'its own words'],
    ] as const) assert.deepEqual([refusalOf(error, given)?.message, endedBy(error, given)], [said, said]);
    for (const error of [failure('EACCES', `${folder} too`), failure('ECONNREFUSED'), new TypeError('TEST')]) assert.deepEqual([refusalOf(error, folder), endedBy(error, folder)], [null, error.stack]);
    // The folder itself, by whether it is there to be opened.
    const made = (code: string) => {
        const { mock } = t.mock.method(fs, 'accessSync', () => { throw failure(code, folder); });
        syncBuiltinESMExports();
        try {
            held(folder, process.pid).free();
        } catch (error) {
            return error instanceof UpRefused ? error.message : error;
        } finally {
            mock.restore();
            syncBuiltinESMExports();
        }
        return null;
    };
    const cannot = (code: string, what: string) => `the folder cannot be made, or written in: ${code}: ${what}, then run this again`;
    assert.deepEqual(['EACCES', 'EROFS', 'ENOSPC'].map(made), [
        cannot('EACCES', 'where it is there, chmod 700 it as its owner, else give the path of one where you may make it'), cannot('EROFS', 'give a folder, or the path of one where it can be made'),
        `the disk is full, and nothing can be written in the folder: ${ROOM}`,
    ]);
    if (process.getuid?.() === 0) return;
    for (const [name, asked] of [['channel/core.key', () => certifiedIn(folder)], [CERTIFIED.anchor, () => certifiedIn(folder)], ['core/models-key', () => refuseMissing(folder, HANDED_FOR.models)]] as const) {
        const path = materialIn(folder, name);
        chmodSync(path, 0);
        assert.throws(asked, (error) => endedBy(error, folder) === `${path} cannot be read or written: EACCES: ${opened(folder)}`, name);
        execFileSync('sh', ['-c', `chmod -R u+rwX '${folder}'`]);
        assert.doesNotThrow(asked, `${name}, once what the line says is done`);
    }
});

test('@lesson until when the certificates hold is the first end of a key in service, by its last certificate, in the masker\'s file or in what the core serves', () => {
    const [early, late] = [NOW + 10 * DAY_S, NOW + 20 * DAY_S];
    const { secrets } = certifiedIn(folders.startedAt(NOW));
    const at = (now: number) => renewDev({ secrets: { ...secrets, certificates: [] }, anchor: { principal: [], recovery: [] }, served: [] }, { now });
    const [first, second] = [at(early - TERM_S), at(late - TERM_S)];
    assert.deepEqual([certifiedUntil(first), certifiedUntil(second)], [early, late]);
    assert.equal(certifiedUntil({ ...second, secrets: first.secrets }), early, 'the masker\'s end first');
    assert.equal(certifiedUntil({ ...second, served: first.served }), early, 'the core\'s end first');
    const both = [...second.served, ...first.served];
    assert.equal(certifiedUntil({ ...second, secrets: { ...second.secrets, certificates: both }, served: both }), late, 'one that ended beside one that holds');
    assert.equal(certifiedUntil({ ...second, served: [second.served[0]!, first.served[1]!] }), early, 'either key\'s');
    assert.equal(certifiedUntil({ ...second, served: [second.served[0]!] }), late, 'a key without one, which the masker or its clients refuse, has no end');
    const another = provisionDev({ now: early - TERM_S - DAY_S }).secrets;
    const retired = { ...second.secrets, keys: { ...second.secrets.keys, 'ingress-p256': [...second.secrets.keys['ingress-p256'], { ...another.keys['ingress-p256'][0]!, state: 'retired' as const }] }, certificates: [...second.served, another.certificates[0]!] };
    assert.equal(certifiedUntil({ ...second, secrets: retired }), late, 'a retired key\'s asks nothing');
});

test('@lesson a path is printed as a shell takes it back, whatever it holds', () => {
    for (const text of ['/a/plain-path_1.0,x', '/a home/up', '/it\'s/up', '\'', '/a "$HOME" `id` \\/up', '/un café/up', '-n', '']) {
        assert.equal(execFileSync('sh', ['-c', `printf '%s' ${inShell(text)}`], { encoding: 'utf8' }), text);
    }
});

/** The command that renews the folder of the lessons on the term, wherever the repository is. */
const RENEWAL = `${inShell(join(REPO, 'tools', 'renew-certificates'))} '/a home/up'`;

test('@lesson a product that is on says the term as it starts, then its warning once a day, from two weeks before the end and up to it: a day after its start\'s own where that was one, and once for all the days a Mac slept; nothing past the end; and it keeps no process alive', (t) => {
    const until = Date.UTC(2027, 2, 22, 9, 5, 7) / 1000;
    /** What a start `before` days before the end has said once each of these many days has passed, an hour at a time, by the days left. */
    const says = (before: number, days: number, ...slept: readonly number[]) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: (until - before * DAY_S) * 1000 });
        const said: string[] = [];
        const left = () => (until - Date.now() / 1000) / DAY_S;
        saidDaily('/a home/up', until, (line) => { said.push(`${line.startsWith('WARNING: ') ? 'warned' : 'said'} at ${left().toFixed(2)}`); });
        for (const jump of slept) t.mock.timers.setTime(Date.now() + jump * DAY_S * 1000);
        for (let hour = 0; hour < days * 24; hour++) t.mock.timers.tick(3_600_000);
        t.mock.timers.reset();
        return said;
    };
    const daily = (from: number) => Array.from({ length: Math.ceil(from) }, (_, day) => `warned at ${(from - day).toFixed(2)}`);
    assert.deepEqual(says(90, 95), ['said at 90.00', ...daily(14)]);
    assert.deepEqual(says(14.5, 20), ['said at 14.50', ...daily(14)]);
    assert.deepEqual(says(14, 20), daily(14));
    assert.deepEqual(says(3.25, 1), ['warned at 3.25', 'warned at 2.25']);
    assert.deepEqual(says(10, 1, 5), ['warned at 10.00', 'warned at 4.96'], 'asleep for five days: said once awake, and once');
    assert.deepEqual(says(0.5, 1), ['warned at 0.50']);
    // A program that says it and has nothing more to do ends by itself, its warning a day away.
    const program = `import { saidDaily } from ${JSON.stringify(join(REPO, 'tools', 'product', 'folder.ts'))}; saidDaily('/a home/up', ${NOW + 7 * DAY_S}, (line) => process.stdout.write(line));`;
    assert.match(execFileSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8', timeout: 30_000 }), /^WARNING: /);
});

test('@lesson what a start says of the term, at an instant: until when, and the command that renews; a warning from two weeks before; past the end, that nothing starts and that nothing is lost. And what it adds to the masker\'s own refusal, by its reason', () => {
    const until = Date.UTC(2027, 2, 22, 9, 5, 7) / 1000;
    const renewal = RENEWAL;
    const says = (now: number) => termSaid('/a home/up', until, now);
    const holding = `the masker's certificates hold until 2027-03-22 at 09:05:07 UTC, and the product stops then: before that day, stop it, with Ctrl-C, and run ${renewal}`;
    const warning = `WARNING: the masker's certificates end on 2027-03-22 at 09:05:07 UTC, within two weeks, and the product stops then: stop it, with Ctrl-C, run ${renewal}, and start it again`;
    const ended = `the masker's certificates ended on 2027-03-22 at 09:05:07 UTC, and nothing starts on them; all that the folder and its database hold is there: run ${renewal}, then start it again`;
    assert.deepEqual([until - TERM_S, until - 14 * DAY_S - 1, until - 14 * DAY_S, until - 1, until, until + 400 * DAY_S].map(says), [holding, holding, warning, warning, ended, ended]);

    const lines: string[] = [];
    const logger = createMaskerLogger({ sink: { write: (line: string) => lines.push(line) } });
    const kid = provisionDev({ now: NOW }).secrets.replySigner;
    const line = (write: () => void) => { write(); return lines.at(-1)!.trimEnd(); };
    const stopped = (reason: 'anchor_expired' | 'anchor_not_yet_valid' | 'anchor_root_unknown') => line(() => logger.process('ALERT', 'masker_certificates_failed', { use: 'reply-sign-p256', kid, reason }));
    const refused = (reason: 'anchor_expired' | 'no_certificate') => line(() => logger.process('CRITICAL', 'masker_start_refused', { refusal: 'masker_key_uncertified', use: 'reply-sign-p256', kid, reason }));
    const asks = (said: string) => uncertifiedSaid('/a home/up', until, said);
    assert.deepEqual([stopped('anchor_expired'), refused('anchor_expired')].map(asks), [ended, ended]);
    assert.equal(asks(stopped('anchor_not_yet_valid')), `the masker's certificates begin on a later day than this machine's clock says: set the clock right or, where it is right, run ${renewal}; then start it again`);
    for (const [said, reason] of [[stopped('anchor_root_unknown'), 'anchor_root_unknown'], [refused('no_certificate'), 'no_certificate']] as const) {
        assert.equal(asks(said), `the masker's certificates are not those of its keys and its anchor (${reason}): run ${renewal}, then start it again`);
    }
    for (const other of [line(() => logger.process('CRITICAL', 'masker_start_refused', { refusal: 'anchor_refused' })), line(() => logger.process('INFO', 'masker_started', { env: 'dev', port: 1 })), 'masker_key_uncertified']) assert.equal(asks(other), null);
});
