// Whom `gb --admin` acts as, and whom its sessions leave behind (apps/cli/src/commands/auth.ts, actsAs; adminSession.ts, endAdminSessions), on
// the real core, each command a process of its own, its keychain Linux's by the stand-in of its tool (testing/keptSession.ts), two persons on
// one profile:
//   - ONE PERSON, FROM A COMMAND'S START TO ITS END, and a shell's: another's session, found in the keychain or signed in for, stops it with
//     nothing asked of the core; the same person's, it goes on;
//   - NOBODY LEFT BEHIND, or said: a sign-in ends every other person's session and keeps the person's own; a logout ends all it was to end, or
//     ends with a refusal that says how many ended, that one may be active, and what ends it -- at a keychain that takes no item away, one
//     that loses what is beside it, and a signal.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { loopbackFront, profileThrough, type Front } from './testing/front.ts';
import {
    AGAIN, ALONE, ANOTHERS, CLOSED, ENDED, NO_MORE, OPENED, SERVICE, TAKEN_UP, anotherPerson, codeOf, digest, keptWorld, mayBeLeft, said, type Kept,
} from './testing/keptSession.ts';
import { ok } from './testing/person.ts';
import { PERSON, type GbOptions } from './testing/world.ts';

const SECOND = 'TEST-second-person';

/** What a process of `gb --admin` says where the session it finds next, or signs in for, is another person's. */
const stopped = (what: 'shell' | 'command'): string =>
    `gb: the administrator's session is now another person's: this ${what} acts as the person it began as, and asks the core nothing with it; a new ${what} acts as them`;

const THEIRS = 'gb: the administrator\'s session, another person\'s, is ended, and the keychain keeps it no more';

/** A refused session, as the core answers one it takes no more. */
const REFUSED = { rewrite: () => ({ status: 401, type: 'application/problem+json', body: JSON.stringify(problemOf('unauthorized')) }) };

type Shell = { readonly line: (text: string) => Promise<{ readonly stdout: string; readonly stderr: string }>; readonly end: () => Promise<number | null> };

/** `gb --admin`'s shell in a process of its own, a line at a time: what each printed, once the line after it, which names no command, is refused. */
function shellOf({ world, tool }: Kept, args: readonly string[] = [], options: GbOptions = {}): Shell {
    const { child, done } = world.start(['--admin', ...args], { ...options, env: { ...tool.env, ...options.env } });
    let [stdout, stderr] = ['', ''];
    let printed: () => void = () => {};
    child.stdout!.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); printed(); });
    child.stderr!.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); printed(); });
    const NO_COMMAND = '"code":"usage"';
    return {
        async line(text) {
            [stdout, stderr] = ['', ''];
            const refused = new Promise<void>((resolve, reject) => {
                printed = () => { if (stdout.includes(NO_COMMAND) && stderr.includes('gb: next step: gb --help lists')) resolve(); };
                void done.then((run) => reject(new Error(`the shell ended with ${String(run.status)}:\n${run.stdout}\n${run.stderr}`)));
            });
            child.stdin!.write(`${text}\nTEST-no-command\n`);
            await refused;
            return { stdout: stdout.split('\n').filter((line) => !line.includes(NO_COMMAND)).join('\n'), stderr: stderr.split('\n').filter((line) => !/usage|gb --help lists/u.test(line)).join('\n') };
        },
        async end() {
            child.stdin!.end();
            return (await done).status;
        },
    };
}

/** Two persons signed in on the profile, each having looked in the keychain before either was kept there: an item each, by whose it is. */
async function bothKept({ tool, admin, alive, kept }: Kept, second: GbOptions) {
    tool.answers('in pairs', ['lookup'], SERVICE);
    for (const run of await Promise.all([admin(['projects', 'list']), admin(['projects', 'list'], second)])) ok(run, 'one of two at once');
    tool.answers('as it does');
    tool.forget();
    const [own] = await alive();
    const items = kept();
    return { mine: items.find((item) => digest(item.held?.bearer) === own)!, theirs: items.find((item) => digest(item.held?.bearer) !== own)! };
}

/** The projects a person owns at the core. */
const projectsOf = async ({ world }: Kept, subject: string): Promise<number> =>
    Number((await world.h.scratch.sql<Array<{ readonly n: string }>>`SELECT count(*) AS n FROM core.projects WHERE owner_id = ${subject}`)[0]!.n);

/** The profile of the world's core through a front, which acts between the CLI and the core. */
async function fronted(t: TestContext, { world, gb }: Kept): Promise<Front> {
    const front = await loopbackFront(t, world.connect);
    ok(await gb([...profileThrough(world, 'default', front.url), '--force']), 'gb profile add default --force');
    return front;
}

// @lesson -- red with a shell that goes on with whatever session the keychain gives (apps/cli/src/commands/auth.ts, takenUp, actsAs): what the
// first person types next is done as the second, and is theirs; with a stopped shell that takes the second's session up at a later line, or
// ends it (openAdminSession, endAdministrators); or with one whose sign-in, another person's, it calls with (signedInFor).
test('@lesson a shell of gb --admin acts as one person to its end: another person\'s session, which the keychain gives next or its own sign-in made, is asked nothing; the line ends with the core\'s refusal, or refused, and so does each after it, the logout too, that session left as it was; a new shell acts as them, and a line of the data plane\'s goes on', async (t) => {
    const world = await keptWorld(t);
    const { admin, gb, alive, kept, signIns } = world;
    const second = anotherPerson(world.world, SECOND);
    const shell = shellOf(world);
    assert.deepEqual(said(await shell.line('projects list')), [OPENED]);
    // From another terminal the second person ends the first's, and signs in.
    ok(await admin(['auth', 'logout']), 'gb --admin auth logout, elsewhere');
    ok(await admin(['projects', 'list'], second), 'the second person\'s command');
    const [item] = kept();
    const [flows, projects] = [signIns(), await projectsOf(world, PERSON)];
    const made = await shell.line('projects create TEST-next');
    assert.deepEqual([codeOf(made), said(made), await projectsOf(world, SECOND), await projectsOf(world, PERSON)], ['unauthorized', [NO_MORE, stopped('shell')], 0, projects], made.stderr);
    const answered = world.world.h.answered.length;
    const after = [await shell.line('projects create TEST-next'), await shell.line('projects list'), await shell.line('auth logout')];
    assert.deepEqual(after.map((line) => [codeOf(line), said(line)]), Array(3).fill(['admin_session_required', []]), after.map((line) => line.stderr).join('\n'));
    assert.deepEqual([world.world.h.answered.length, signIns(), kept(), await alive(SECOND)], [answered, flows, [item], [digest(item!.held?.bearer)]], 'nothing asked of the core, no sign-in, and the second person\'s session as it was');
    const { nextStep, detail } = JSON.parse(after[0]!.stdout) as { readonly nextStep: string; readonly detail: string };
    assert.deepEqual([detail, nextStep], ['the administrator\'s session is now another person\'s, and this shell acts as the person it began as: nothing was asked of the core',
        'Open a new shell, gb --admin: it acts as them, or, once gb --admin auth logout has ended their session, as whoever signs in.']);
    for (const text of [made, ...after].flatMap((line) => [line.stdout, line.stderr])) assert.ok(!text.includes(SECOND) && !text.includes(String(item!.held?.person)), 'whose it is said by no name');
    // The second person's gone from the keychain too, and the shell takes nobody up.
    ok(await admin(['auth', 'logout'], second), 'the second person\'s logout');
    assert.deepEqual([codeOf(await shell.line('projects list')), signIns()], ['admin_session_required', flows], 'stopped to its end');
    await shell.end();
    ok(await admin(['projects', 'list'], second), 'the second person\'s');
    const next = shellOf(world);
    const asThem = await next.line('projects list');
    assert.deepEqual([said(asThem), codeOf(asThem)], [[TAKEN_UP, ANOTHERS], null], 'the control: a new shell acts as them');
    await next.end();
    ok(await admin(['auth', 'logout'], second), 'ended');
    // Signed in for as the second person, whose cookies the browser has by now: kept, it is theirs; in the process's memory alone, closed.
    for (const [args, lines, left] of [[[], [OPENED, ANOTHERS, stopped('shell')], 1], [['--no-keep'], [ALONE, stopped('shell'), CLOSED], 0]] as const) {
        const jar = join(world.world.home, `shared-${left}.jar`);
        const signing = shellOf(world, args, { env: { GB_TEST_BROWSER_JAR: jar } });
        ok({ status: 0, signal: null, ...(await signing.line('projects list')) }, 'signed in as the first person');
        await signing.line('auth logout');
        copyFileSync(second.env.GB_TEST_BROWSER_JAR, jar);
        const refused = await signing.line('projects create TEST-signed-in');
        assert.deepEqual([codeOf(refused), said(refused), await projectsOf(world, SECOND)], ['admin_session_required', lines, 0], refused.stderr);
        assert.deepEqual([kept().length, (await alive(SECOND)).length, await alive()], [left, left, []]);
        assert.equal(codeOf(await signing.line('projects list')), 'admin_session_required');
        await signing.end();
        if (left === 1) ok(await admin(['auth', 'logout'], second), 'ended');
    }
    ok(await gb(['projects', 'list']), 'the data plane\'s session, as it was');
});

// @lesson -- red with a command that goes on with another person's session where the core takes its own no more (apps/cli/src/commands/auth.ts,
// signsInAgain): the pages after it are the second person's, or a creation whose first try was made is made again as theirs; or with the same
// person's sign-in taken for another's.
test('@lesson a command of gb --admin acts as one person to its end: a walk of pages and a write asked again end with the core\'s refusal where the next session is another person\'s, kept or signed in for, nothing more asked of the core; the same person\'s goes on, from the page refused, and a write is made once', async (t) => {
    const world = await keptWorld(t);
    const { admin, kept, signIns } = world;
    const front = await fronted(t, world);
    const second = anotherPerson(world.world, SECOND);
    for (const name of ['TEST-a', 'TEST-b', 'TEST-c']) ok(await admin(['projects', 'create', name]), name);
    const mine = kept();
    ok(await admin(['auth', 'logout']), 'ended');
    ok(await admin(['projects', 'list'], second), 'the second person\'s');
    const theirs = kept()[0]!;
    ok(await admin(['auth', 'logout'], second), 'ended');
    assert.equal(mine.length, 1);
    const pages = ['projects', 'list', '--limit', '1', '--all', '--format', 'ndjson'];
    const names = (run: { readonly stdout: string }) => run.stdout.split('\n').flatMap((line) => [...line.matchAll(/"name":"([^"]+)"/gu)].map((found) => found[1]));
    // The second page refused, the second person's session in the keychain by then in the place of the first's.
    const swapped = async (): Promise<void> => {
        ok(await admin(['auth', 'logout']), 'elsewhere');
        ok(await admin(['projects', 'list'], second), 'elsewhere, the second person');
    };
    let page = 0;
    const refusePage = (at: number, before: () => Promise<void>): void => {
        page = 0;
        const step = (): void => front.arm((method, path) => method === 'GET' && path.startsWith('/v1/projects?'), {
            before: async () => { page += 1; if (page === at) await before(); else step(); },
        });
        step();
    };
    refusePage(2, swapped);
    const walk = await admin(pages);
    assert.deepEqual([walk.status, said(walk), names(walk).length], [3, [OPENED, NO_MORE, stopped('command')], 1], walk.stdout + walk.stderr);
    assert.equal(page, 2, 'no page asked after the refusal');
    ok(await admin(['auth', 'logout'], second), 'ended');
    // The same person's, signed in elsewhere: from the page refused on, none twice.
    refusePage(2, async () => { ok(await admin(['auth', 'logout']), 'elsewhere'); ok(await admin(['projects', 'list']), 'elsewhere, the same person'); });
    const same = await admin(pages);
    assert.deepEqual([same.status, said(same), new Set(names(same)).size, names(same).length], [0, [OPENED, NO_MORE, TAKEN_UP], 4, 4], same.stdout + same.stderr);
    // A creation the core made, its answer lost and its session refused at the second try: made as the first person, once, and as nobody else.
    for (const [who, options, lines, status] of [['the second person', second, [TAKEN_UP, NO_MORE, AGAIN, OPENED, ANOTHERS, stopped('command')], 3], ['the same person', {}, [NO_MORE, AGAIN, OPENED], 0]] as const) {
        if (who === 'the same person') { ok(await admin(['auth', 'logout'], second), 'ended'); ok(await admin(['projects', 'list']), 'signed in'); }
        const [before, theirsBefore, flows] = [await projectsOf(world, PERSON), await projectsOf(world, SECOND), signIns()];
        front.arm((method, path) => method === 'POST' && path === '/v1/projects', REFUSED);
        const made = await admin(['projects', 'create', `TEST-once, ${who}`], options);
        assert.deepEqual([made.status, said(made).slice(status === 0 ? 1 : 0), signIns() - flows], [status, lines, 1], made.stdout + made.stderr);
        assert.deepEqual([await projectsOf(world, PERSON) - before, await projectsOf(world, SECOND) - theirsBefore], [1, 0], `${who}: made once, as the first person`);
    }
    assert.ok(theirs.held?.person !== mine[0]!.held?.person, 'the control: two persons');
});

// @lesson -- red with a sign-in whose walk stops at the person's own session (apps/cli/src/adminSession.ts, endAdminSessions): of two who signed
// in at once the other stays, and the next gb --admin acts as them; with the person's own not put back, which no gb --admin then takes up; with
// a shell's logout that ends the session of somebody it does not act as; or with an item of another endpoint taken away with all the others.
test('@lesson gb auth login ends each session of another person that the keychain keeps, whichever it gives first, and leaves the person\'s own there; a logout in a shell ends those of whom it acts as, and says the other\'s it leaves; an item of another endpoint goes by its own name, those beside it left', async (t) => {
    const world = await keptWorld(t);
    const { tool, admin, gb, alive, kept } = world;
    const second = anotherPerson(world.world, SECOND);
    const both = () => bothKept(world, second);
    for (const first of ['mine', 'theirs'] as const) {
        const items = await both();
        // The stand-in gives what the suite put before what the CLI stored.
        tool.put(SERVICE, items[first].account, items[first].secret);
        const login = await gb(['auth', 'login']);
        assert.deepEqual([login.status, said(login), kept(), await alive(), await alive(SECOND)], [0, [THEIRS], [items.mine], [digest(items.mine.held?.bearer)], []], `${first} first: ${login.stderr}`);
        ok(await admin(['auth', 'logout']), 'ended');
    }
    const two = await both();
    tool.put(SERVICE, two.mine.account, two.mine.secret);
    const shell = shellOf(world);
    assert.deepEqual(said(await shell.line('projects list')), [TAKEN_UP], 'the first person\'s');
    const logout = await shell.line('auth logout');
    await shell.end();
    assert.deepEqual([said(logout), codeOf(logout), kept(), await alive(), await alive(SECOND)],
        [[ENDED, 'gb: the keychain keeps an administrator\'s session of another person too, which this shell leaves: gb --admin auth logout, outside it, ends it'], null, [two.theirs], [], [digest(two.theirs.held?.bearer)]], logout.stderr);
    ok(await admin(['auth', 'logout'], second), 'as it says');
    // An item gb kept for the profile when it named another endpoint, under the account gb gives it.
    ok(await admin(['projects', 'list']), 'the person\'s own');
    const [mine] = kept();
    const bearer = 'gbs_TEST-of-another-endpoint';
    tool.put(SERVICE, digest(['gb-admin-session/1', bearer].join('\0')).slice(0, 32), Buffer.from(JSON.stringify({ ...mine!.held, bearer, endpoint: 'https://elsewhere.test.example' }), 'utf8').toString('base64url'));
    const beside = await admin(['projects', 'list']);
    assert.deepEqual([beside.status, said(beside), kept()], [0, ['gb: the keychain held, in the place of the administrator\'s session, an item that is none of this profile\'s: it is taken away, sent to no one', TAKEN_UP], [mine]], beside.stderr);
});

// @lesson -- red with the person's own session, which the keychain does not take back, said ended before the core has said so
// (apps/cli/src/adminSession.ts, endAdminSessions), or taken for put back since its tool ended well (putBack): it lives, no keychain keeps it, and
// nobody is told; or with the logout given as the step that ends it, which finds it nowhere.
test('@lesson a session that the keychain does not take back is said ended once the core has ended it and no sooner, a tool that ends well with nothing stored among those that do not; where the core does not end it, that it may be active, and the sign-in that ends it with whatever else is left', async (t) => {
    const world = await keptWorld(t);
    const { tool, gb, alive, kept } = world;
    const front = await fronted(t, world);
    const second = anotherPerson(world.world, SECOND);
    const isLogout = (method: string) => method === 'DELETE';
    const dropped = { drop: true };
    for (const [how, why] of [['no bus', 'secret-tool ended with status 1'], ['done, for nothing', 'the keychain did not take the item of an administrator\'s session back']] as const) {
        await bothKept(world, second);
        tool.answers(how, ['store'], SERVICE);
        const both = await gb(['auth', 'login']);
        assert.deepEqual([both.status, said(both), kept(), await alive(), await alive(SECOND)],
            [0, [`gb: an administrator's session the keychain kept is ended too, since it was not put back there: keychain_failed: ${why}`, THEIRS], [], [], []], both.stderr);
        tool.answers('as it does');
    }
    // The core away at the person's own, once it has ended the other's; and at both, the other's still in the keychain.
    for (const [ended, step] of [[1, { after: () => front.arm(isLogout, dropped) }], [0, { ...dropped, before: () => front.arm(isLogout, dropped) }]] as const) {
        const { mine, theirs } = await bothKept(world, second);
        // The stand-in gives what the suite put before what the CLI stored.
        tool.put(SERVICE, mine.account, mine.secret);
        tool.answers('no bus', ['store'], SERVICE);
        front.arm(isLogout, step);
        const lost = await gb(['auth', 'login', '--no-retry']);
        tool.answers('as it does');
        const [line, ...more] = said(lost);
        assert.deepEqual([lost.status, line?.startsWith(`gb: ${mayBeLeft(ended, 'transport_failed: ')}`), more, kept(), await alive(), (await alive(SECOND)).length],
            [0, true, [], ended === 1 ? [] : [theirs], [digest(mine.held?.bearer)], 1 - ended], lost.stderr);
        assert.match(lost.stderr, /^gb: next step: Run gb auth login --close-compromise: it ends every session of whoever signs in\.$/mu);
        ok(await gb(['auth', 'login', '--close-compromise']), 'as it says');
        assert.deepEqual([kept(), await alive(), await alive(SECOND)], [[], [], []]);
    }
});

const ITS_REST = 'Run gb --admin auth logout: it ends what is left.';

// @lesson -- red with a logout said done whose walk did not come to its end (apps/cli/src/adminSession.ts, endAdminSessions; commands/auth.ts,
// endingSaid): with a keychain's tool that takes no item away it said the session ended, exit 0, another alive beside it; with a session the
// core did not end taken for ended; or with a shell that stops at its own session, or forgets it (commands/auth.ts, endAdministrators).
test('@lesson a logout that could not end every administrator\'s session is refused, and says how many it ended, that one may be active until its 15 minutes are over, and what to run again: at a keychain that takes no item away, one that stops answering, and a core that does not answer, the item left for the next; gb auth logout ends the data plane\'s all the same, and a shell whose own the core did not end ends the others and keeps its own to end', async (t) => {
    const world = await keptWorld(t);
    const { tool, admin, gb, alive, kept } = world;
    const front = await fronted(t, world);
    const two = async () => {
        tool.answers('in pairs', ['lookup'], SERVICE);
        for (const run of await Promise.all([admin(['projects', 'list']), admin(['apps', 'list'])])) ok(run, 'one of two at once');
        tool.answers('as it does');
        assert.deepEqual([kept().length, (await alive()).length], [2, 2], 'the control: two');
    };
    const problem = (run: { readonly stdout: string }) => { const { code, detail, nextStep } = JSON.parse(run.stdout) as Record<string, string>; return { code, detail, nextStep }; };
    await two();
    tool.answers('no bus', ['clear']);
    const stuck = await admin(['auth', 'logout']);
    tool.answers('as it does');
    assert.deepEqual([stuck.status, problem(stuck), said(stuck), kept().length, (await alive()).length],
        [1, { code: 'keychain_failed', detail: mayBeLeft(1, 'keychain_failed: the keychain did not take the item of an administrator\'s session away'), nextStep: ITS_REST }, [], 2, 1], stuck.stderr);
    // The core knows the first no more, and the second is ended by the same command, run again.
    const again = await admin(['auth', 'logout']);
    assert.deepEqual([again.status, kept(), await alive()], [0, [], []], again.stderr);
    // The core away at the first: nothing ended and both items there, the data plane's session ended all the same.
    await two();
    front.arm((method) => method === 'DELETE', { drop: true });
    const away = await gb(['auth', 'logout', '--no-retry']);
    const { code, detail, nextStep } = problem(away);
    assert.deepEqual([away.status, code, detail?.startsWith(mayBeLeft(0, `${String(code)}: `)), nextStep, said(away), kept().length, (await alive()).length, tool.items().filter((item) => item.account === 'default/session')],
        [7, 'transport_failed', true, ITS_REST, [], 2, 2, []], away.stdout + away.stderr);
    assert.match(away.stderr, /^gb: the session is ended, and the keychain keeps it no more$/mu, 'the data plane\'s ended');
    const rest = await admin(['auth', 'logout']);
    assert.deepEqual([rest.status, said(rest), kept(), await alive()], [0, ['gb: the administrator\'s 2 sessions are ended, and the keychain keeps them no more'], [], []], rest.stderr);
    // The keychain gone once the first was read: one ended, and the other told.
    await two();
    front.arm((method) => method === 'DELETE', { before: () => tool.answers('no bus') });
    const half = await admin(['auth', 'logout']);
    tool.answers('as it does');
    assert.deepEqual([half.status, problem(half), (await alive()).length], [1, { code: 'keychain_failed', detail: mayBeLeft(1, 'keychain_failed: secret-tool ended with status 1'), nextStep: ITS_REST }, 1], half.stderr);
    ok(await admin(['auth', 'logout']), 'as it says');
    assert.deepEqual([kept(), await alive()], [[], []]);
    // The same beside a file's session, whose logout a keychain that says nothing at all does not refuse.
    await two();
    const file = join(world.world.home, 'data.env');
    ok(await gb(['auth', 'login', '--out', file]), 'a session in a file');
    front.arm((method) => method === 'DELETE', { before: () => tool.answers('no bus') });
    const filed = await gb(['auth', 'logout'], { env: { GB_CREDENTIALS: file } });
    tool.answers('as it does');
    assert.deepEqual([filed.status, codeOf(filed), (await alive()).length], [1, 'keychain_failed', 1], filed.stderr);
    assert.match(filed.stderr, /^gb: the session of the file GB_CREDENTIALS names is ended/mu, 'the file\'s ended all the same');
    // A shell's own, in its memory alone, beside the two left there: the core away at the first, the two are ended, and its own is the shell's to end still.
    const shell = shellOf(world, ['--no-keep', '--no-retry']);
    assert.deepEqual(said(await shell.line('projects list')), [ALONE]);
    front.arm((method) => method === 'DELETE', { drop: true });
    const unclosed = await shell.line('auth logout');
    const own = problem(unclosed);
    assert.deepEqual([own.code, own.detail?.startsWith(mayBeLeft(2, 'transport_failed: ')), own.nextStep, said(unclosed), kept(), (await alive()).length],
        ['transport_failed', true, 'Run auth logout in this shell again: it ends what is left.', [], [], 1], unclosed.stderr);
    const closed = await shell.line('auth logout');
    assert.deepEqual([codeOf(closed), said(closed), await alive()], [null, [CLOSED], []], closed.stderr);
    await shell.end();
});

// @lesson -- red with the data plane's session ended before the administrator's (apps/cli/src/commands/auth.ts, logout), a signal between the
// two leaving the one that can do the most alive; or with what is left said by no word: `internal: The CLI failed`.
test('@lesson a signal in gb auth logout leaves no more than it says: the administrator\'s session is ended first, and what is left is said, with the logout to run again, which ends it; the exit status the signal\'s', async (t) => {
    const world = await keptWorld(t);
    const { tool, admin, gb, alive, kept } = world;
    const front = await fronted(t, world);
    const dataItem = () => tool.items().filter((item) => item.account === 'default/session').length;
    // The signal comes while the core answers the `nth` of the logout's two requests.
    const interrupted = async (nth: 1 | 2) => {
        ok(await admin(['projects', 'list']), 'an administrator\'s command');
        const started = world.world.start(['auth', 'logout'], { env: tool.env });
        let met = 0;
        const arm = (): void => front.arm((method) => method === 'DELETE', {
            before: async () => {
                met += 1;
                if (met < nth) { arm(); return; }
                started.child.kill('SIGTERM');
                await started.done;
            },
        });
        arm();
        return started.done;
    };
    const DATA_LEFT = { code: 'interrupted', detail: 'a signal stopped it before the core said that the session of gb auth login is ended: it may be active still', nextStep: 'Run gb auth logout again: it ends what is left.' };
    const problem = (run: { readonly stdout: string }) => { const { code, detail, nextStep } = JSON.parse(run.stdout) as Record<string, string>; return { code, detail, nextStep }; };
    const between = await interrupted(2);
    assert.deepEqual([between.status, problem(between), said(between), await alive(), kept(), dataItem()], [143, DATA_LEFT, [ENDED], [], [], 1], between.stderr);
    const first = await interrupted(1);
    assert.deepEqual([first.status, problem(first), said(first), kept().length, dataItem()], [143, DATA_LEFT, [`gb: ${mayBeLeft(0, 'interrupted: a signal stopped it')}`], 1, 1], first.stderr);
    assert.match(first.stderr, /^gb: next step: Run gb --admin auth logout: it ends what is left\.$/mu);
    const last = await gb(['auth', 'logout']);
    assert.deepEqual([last.status, tool.items(), await alive()], [0, [], []], last.stderr);
});

// @lesson -- red with the core's exchange cut as any request is (apps/cli/src/commands/auth.ts, signIn): whoever stopped a sign-in reads
// `internal: The CLI failed`, with a failure to report.
test('@lesson a sign-in that a signal cuts at the core\'s exchange, of gb auth login or of a first gb --admin, is refused as one cut at any other step: restart_login, the sign-in to make again, the exit status the signal\'s, and the keychain as it was; and one that the core refuses there, by the core\'s own refusal', async (t) => {
    const world = await keptWorld(t);
    const { tool } = world;
    const front = await fronted(t, world);
    const before = tool.items();
    for (const args of [['auth', 'login'], ['--admin', 'projects', 'list']]) {
        const started = world.world.start(args, { env: tool.env });
        // The core has answered, and its answer does not come: the session it made is held by no one.
        front.arm((method, path) => method === 'POST' && path === '/v1/sessions', { after: async () => { started.child.kill('SIGTERM'); await started.done; } });
        const cut = await started.done;
        const { code, detail } = JSON.parse(cut.stdout) as Record<string, string>;
        assert.deepEqual([cut.status, code, detail, tool.items()], [143, 'restart_login', 'the sign-in was interrupted', before], cut.stderr);
        // Refused there by the core, and no signal come: the refusal is the core's.
        front.arm((method, path) => method === 'POST' && path === '/v1/sessions', REFUSED);
        const refused = await world.gb(args);
        assert.deepEqual([refused.status, codeOf(refused), tool.items()], [3, 'unauthorized', before], refused.stderr);
    }
});
