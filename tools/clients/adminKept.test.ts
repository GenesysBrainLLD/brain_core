// The administrator's session `gb --admin` keeps (apps/cli/src/adminSession.ts), on the real core, the CLI a process of its own each time, its
// keychain Linux's by a stand-in of its tool (testing/secretTool.ts), so that every system proves it, and on macOS a keychain file of the
// suite's:
//   - ONE SIGN-IN for the commands of 15 minutes; past its end, or where the core takes it no more, one more, once, and said;
//   - WHOSE IT IS: whoever signed in for it; said where that is another person than `gb auth login`'s, whose sign-in ends it;
//   - WHO READS IT: `gb --admin`, and what ends it or says it -- `gb auth logout`, `gb auth login`, `gb auth status`;
//   - WHERE IT IS: its item alone, never on a stream nor in a file; one a command at once with another's, neither lost;
//   - WITH NO KEYCHAIN, one that refuses or does not answer, and under --no-keep: the process's memory, closed with it.
// The flow without a keychain is tools/clients/admin.test.ts's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { KEYCHAIN_WAIT_MS } from '../../apps/cli/src/store.ts';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { loopbackFront, profileThrough } from './testing/front.ts';
import { keychainItem, keychainItems, ok, personMakesWorkspace } from './testing/person.ts';
import { secretTool, type SecretTool } from './testing/secretTool.ts';
import { KEYCHAIN_HERE, PERSON, clientsWorld, type CliRun, type ClientsWorld, type GbOptions } from './testing/world.ts';

/** The service of a profile's administrator's sessions in the keychain. */
const SERVICE = 'genesysbrain/default/admin-session';
/** The administrator's session's life at the core. */
const LIFE_MS = 900_000;

type Row = { readonly token_hash: string; readonly revoked_at: Date | null; readonly expires_at: Date };
type Kept = {
    readonly world: ClientsWorld; readonly tool: SecretTool; readonly projectId: string;
    /** A command under `gb --admin`, and one without. */
    readonly admin: (args: readonly string[], options?: GbOptions) => Promise<CliRun>;
    readonly gb: (args: readonly string[], options?: GbOptions) => Promise<CliRun>;
    /** Every administrator's session of the person's at the core since the workspace was made, in their order. */
    readonly sessions: () => Promise<Row[]>;
    /** The administrator's items the keychain keeps for the profile. */
    readonly kept: () => ReturnType<SecretTool['items']>;
    /** The sign-ins at the provider since the workspace was made. */
    readonly signIns: () => number;
};

const digest = (text: unknown): string => createHash('sha256').update(String(text)).digest('hex');

/** The world of a person signed in, a project of theirs made, the CLI run as on Linux with the Secret Service's stand-in, which keeps no administrator's session yet. */
async function keptWorld(t: TestContext): Promise<Kept> {
    const world = await clientsWorld(t);
    const tool = secretTool(t);
    const gb = (args: readonly string[], options: GbOptions = {}) => world.gb(args, { ...options, env: { ...tool.env, ...options.env } });
    // The data plane's session in the stand-in's service too, whatever the system.
    const { projectId } = await personMakesWorkspace({ gb, profileArgs: world.profileArgs, keychain: 'the stand-in', home: world.home });
    const flows = world.provider.authorizations.length;
    const before = new Set((await rows(world)).map((row) => row.token_hash));
    tool.forget();
    return {
        world, tool, projectId, gb, admin: (args, options) => gb(['--admin', ...args], options),
        sessions: async () => (await rows(world)).filter((row) => !before.has(row.token_hash)),
        kept: () => tool.items().filter((item) => item.service === SERVICE),
        signIns: () => world.provider.authorizations.length - flows,
    };
}

const rows = (world: ClientsWorld) => world.h.scratch.sql<Row[]>`
    SELECT token_hash, revoked_at, expires_at FROM core.authentication_sessions WHERE subject = ${PERSON} AND session_use = 'admin' ORDER BY created_at, token_hash`;

/** The lines of a run's stderr that speak of the administrator's session, an instant in them `<instant>`: a refusal's own, its next step among them, left out. */
const said = (run: CliRun): string[] => run.stderr.split('\n').filter((line) => /administrator's (?:session|place)|signing in again|of another person/u.test(line) && !/^gb: (?:[a-z_]+|next step): /u.test(line)).map((line) => line.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/gu, '<instant>'));

const OPENED = 'gb: the administrator\'s session is open, and kept in the keychain for the next gb --admin, until <instant>; gb --admin auth logout ends it before';
const TAKEN_UP = 'gb: the administrator\'s session is open, the one the keychain keeps, until <instant>';
const PAST_ITS_END = 'gb: the administrator\'s session the keychain kept is past its end, <instant>: it is taken away';
const NO_MORE = 'gb: the core takes the administrator\'s session the keychain kept no more: it is taken away';
const AGAIN = 'gb: signing in again, once';
/** The bound of a lesson whose command, taking up again a session the core refused it, would never end. */
const NEVER_ENDS = { timeout: 120_000 };
const ALONE = 'gb: the administrator\'s session is open, in this process\'s memory alone, until <instant>';
const CLOSED = 'gb: the administrator\'s session is closed';
/** What is said beside an item taken away by its place alone, on Linux, whose tool takes each of that place. */
const BESIDE = 'gb: the keychain\'s tool takes each item of that place away with it: an administrator\'s session kept beside it, where there was one, lives to its end, and gb auth login --close-compromise ends it before';
/** What a command that could not read the administrator's items says, by the code it was refused with. */
const LEFT = 'gb: an administrator\'s session the keychain may keep for this profile was not ended: keychain_failed: secret-tool ended with status 1; it ends 15 minutes from its sign-in at most, and gb --admin auth logout ends it before';

/** The browser of another person whom the provider knows, with cookies of its own: the options of a run that signs in through it. */
function anotherPerson(world: ClientsWorld, subject: string): GbOptions {
    const password = `TEST${randomBytes(12).toString('hex')}`;
    world.provider.person(subject, password);
    return { env: { GB_TEST_BROWSER_USER: subject, GB_TEST_BROWSER_PASSWORD: password, GB_TEST_BROWSER_JAR: join(world.home, `${subject}.jar`) } };
}

/** Every text a run printed and every file below the CLI's home, read for a session's bearer and key. */
function anywhere(world: ClientsWorld, runs: readonly CliRun[]): string {
    const texts = runs.flatMap((run) => [run.stdout, run.stderr]);
    const below = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) below(path);
            else if (entry.isFile() && statSync(path).size < 4_000_000) texts.push(readFileSync(path, 'latin1'));
        }
    };
    below(world.home);
    return texts.join('\n');
}

// @lesson -- red with a session of `gb --admin` kept nowhere, or not taken up (apps/cli/src/commands/auth.ts, openAdminSession): a browser at
// every command of the administration; with one printed or written in a file; or with one taken up past its end, its item left there
// (adminSession.ts).
test('@lesson an administrator signs in once: the commands of gb --admin that follow open no browser until the session\'s end, and the first after it once more, the item past its end taken away; its bearer and its key in its item alone, on no stream and in no file', async (t) => {
    const { world, admin, sessions, kept, signIns } = await keptWorld(t);
    const runs: CliRun[] = [];
    for (const args of [['apps', 'create', 'TEST-first', '--kind', 'agent'], ['spaces', 'create', 'TEST-second'], ['apps', 'list'], ['projects', 'list'], ['auth', 'status']]) {
        const run = await admin(args);
        ok(run, args.join(' '));
        runs.push(run);
    }
    assert.deepEqual(runs.map(said), [[OPENED], [TAKEN_UP], [TAKEN_UP], [TAKEN_UP], [TAKEN_UP]]);
    assert.equal(signIns(), 1, 'one sign-in for five commands');
    assert.equal((JSON.parse(runs.at(-1)!.stdout) as { sessionUse: string }).sessionUse, 'admin', 'the last one\'s session, the administrator\'s');
    const [one] = await sessions();
    assert.deepEqual([(await sessions()).length, one!.revoked_at], [1, null], 'one session, left to its end by every command');
    const [item] = kept();
    assert.deepEqual([kept().length, item!.held?.use, item!.held?.kind, digest(item!.held?.bearer), item!.held?.expiresAt], [1, 'admin', 'session', one!.token_hash, one!.expires_at.toISOString()], 'one item, with its use and its end');
    const text = anywhere(world, runs);
    for (const secret of [item!.held?.bearer, item!.held?.clientKey, item!.secret]) assert.ok(typeof secret === 'string' && !text.includes(secret), 'its bearer and its key on no stream and in no file');
    assert.ok(!item!.account.includes(String(item!.held?.bearer).slice(4, 20)), 'nor in the name of its item, which a tool\'s arguments show');
    // To its last second, and past its end: this machine's clock and the core's alike.
    world.h.clock.advance(LIFE_MS - 60_000);
    assert.deepEqual(said(await admin(['projects', 'list'])), [TAKEN_UP], 'the control: before its end');
    world.h.clock.advance(60_000);
    const after = await admin(['projects', 'list']);
    ok(after, 'gb --admin projects list, past the end');
    assert.deepEqual([said(after), signIns()], [[PAST_ITS_END, OPENED], 2], 'signed in once more, and said');
    assert.deepEqual(kept().map((left) => digest(left.held?.bearer)), [(await sessions())[1]!.token_hash], 'the item past its end taken away, the new session\'s there');
});

// @lesson -- red with a kept session the core takes no more left the command's refusal, or signed in for at every refusal, or a creation made
// twice by the call made again (apps/cli/src/againClient.ts): ended elsewhere, a session would stand in the way for the rest of its quarter of
// an hour; or with the command's answer the refusal of the second of two kept that ended together (commands/auth.ts, signsInAgain).
test('@lesson a kept session the core takes no more -- ended elsewhere by the closure of a compromise, or unknown to it -- is signed in for again, once, and said, its item taken away, the command answered; the creation whose answer was lost before is made once; a second refusal, and a session in memory alone, are the command\'s', NEVER_ENDS, async (t) => {
    const { world, tool, admin, gb, sessions, kept, signIns } = await keptWorld(t);
    // Two kept, by two commands that had both looked before either signed in.
    tool.answers('in pairs', ['lookup']);
    for (const run of await Promise.all([admin(['projects', 'list']), admin(['apps', 'list'])])) ok(run, 'one of the first two');
    tool.answers('as it does');
    assert.equal(kept().length, 2, 'the control: an item each');
    // Ended from another machine of the person's: every session of theirs closed at the core, this machine's keychain knowing nothing.
    const elsewhere = await world.gb(['auth', 'login', '--close-compromise', '--out', join(world.home, 'elsewhere.env')], { env: { XDG_CONFIG_HOME: world.configHome, PATH: `${join(world.home, 'no-tool')}:/usr/bin:/bin` } });
    ok(elsewhere, 'gb auth login --close-compromise');
    assert.ok((await sessions()).every((row) => row.revoked_at !== null), 'ended at the core');
    const flows = signIns();
    const run = await admin(['apps', 'create', 'TEST-after', '--kind', 'agent']);
    ok(run, 'the command after the closure');
    assert.deepEqual([said(run), signIns() - flows], [[TAKEN_UP, NO_MORE, TAKEN_UP, NO_MORE, AGAIN, OPENED], 1], 'each taken away, and one sign-in');
    const alive = (await sessions()).filter((row) => row.revoked_at === null).map((row) => row.token_hash);
    assert.deepEqual(kept().map((item) => digest(item.held?.bearer)), alive, 'the new session\'s item alone');
    // A creation whose first try the core made, its answer lost, and whose second it refused for the session: the call made again is that one.
    const front = await loopbackFront(t, world.connect);
    ok(await gb(profileThrough(world, 'front', front.url)), 'gb profile add front');
    ok(await gb(['--profile', 'front', '--admin', 'projects', 'list']), 'signed in under the front\'s profile');
    front.arm((method, path) => method === 'POST' && path.endsWith('/apps'), { rewrite: () => ({ status: 401, type: 'application/problem+json', body: JSON.stringify(problemOf('unauthorized')) }) });
    const [projectId] = [ok<{ data: Array<{ projectId: string }> }>(await gb(['--profile', 'front', '--admin', 'projects', 'list']), 'projects list').data[0]!.projectId];
    const twice = await gb(['--profile', 'front', '--admin', 'apps', 'create', 'TEST-once', '--kind', 'agent', '--project', projectId]);
    ok(twice, 'the creation made again');
    assert.deepEqual(said(twice).slice(1), [NO_MORE, AGAIN, OPENED]);
    const named = ok<{ data: Array<{ name: string }> }>(await gb(['--profile', 'front', '--admin', 'apps', 'list', '--project', projectId]), 'apps list').data.filter((app) => app.name === 'TEST-once');
    assert.equal(named.length, 1, 'made once');
    // A core that takes no session at all: signed in for again once, and the refusal of that session is the command's.
    const refuses = () => front.arm((method, path) => method === 'GET' && path.startsWith('/v1/projects'), {
        rewrite: () => { refuses(); return { status: 401, type: 'application/problem+json', body: JSON.stringify(problemOf('unauthorized')) }; },
    });
    refuses();
    const before = signIns();
    const never = await gb(['--profile', 'front', '--admin', 'projects', 'list']);
    assert.deepEqual([never.status, said(never), signIns() - before], [3, [TAKEN_UP, NO_MORE, AGAIN, OPENED], 1], never.stderr);
});

const ENDED = 'gb: the administrator\'s session is ended, and the keychain keeps it no more';
const ENDED_TOO = 'gb: the administrator\'s session the keychain kept is ended';
const IS_KEPT = 'gb: the keychain keeps an administrator\'s session for gb --admin, until <instant>; gb --admin auth logout ends it before';

// @lesson -- red with a logout that leaves the administrator's session (apps/cli/src/commands/auth.ts, logout), which whoever logs out believes
// ended; with one ended at the core and its item left, or the reverse; or with a kept session no command says.
test('@lesson what ends a kept session: gb --admin auth logout it alone, refused where there is none; gb auth logout with the data plane\'s, or alone where it is the only one; a sign-in that closes a compromise; each ended at the core and its item taken away; gb auth status says it, and until when, its answer the same, and takes one past its end away', async (t) => {
    const { world, tool, admin, gb, sessions, kept, signIns } = await keptWorld(t);
    const code = (run: CliRun) => [run.status, run.stdout === '' ? null : (JSON.parse(run.stdout) as { code?: string }).code ?? null];
    const alive = async () => (await sessions()).filter((row) => row.revoked_at === null).length;
    const answered = world.h.answered.length;
    assert.deepEqual([code(await admin(['auth', 'logout'])), signIns(), world.h.answered.length], [[3, 'credential_missing'], 0, answered], 'none to end: refused, no sign-in for it and no request');
    const before = await gb(['auth', 'status']);
    ok(await admin(['projects', 'list']), 'an administrator\'s command');
    const status = await gb(['auth', 'status']);
    assert.deepEqual([status.status, status.stdout, said(status), said(before)], [0, before.stdout, [IS_KEPT], []], 'the data plane\'s session answered as it was, the administrator\'s said beside it');
    const logout = await admin(['auth', 'logout']);
    assert.deepEqual([logout.status, logout.stdout, said(logout), await alive(), kept()], [0, '', [ENDED], 0, []], 'ended at the core, its item gone');
    ok(await gb(['auth', 'status']), 'the data plane\'s session, as it was');
    // Both, by the logout of the data plane's.
    ok(await admin(['projects', 'list']), 'signed in again');
    const both = await gb(['auth', 'logout']);
    assert.deepEqual([both.status, both.stdout, said(both), await alive(), tool.items()], [0, '', [ENDED_TOO], 0, []], 'both ended, nothing left in the keychain');
    assert.deepEqual(code(await gb(['auth', 'logout'])), [3, 'credential_missing'], 'the control: neither there, refused');
    ok(await admin(['projects', 'list']), 'the administrator\'s alone');
    const alone = await gb(['auth', 'logout']);
    assert.deepEqual([alone.status, said(alone), await alive(), tool.items()], [0, [ENDED_TOO], 0, []], 'no session of the data plane\'s, the administrator\'s ended all the same');
    // A sign-in that closes a compromise ends every session at the core: the kept one's item goes with it.
    ok(await admin(['projects', 'list']), 'one more');
    const closing = await gb(['auth', 'login', '--close-compromise']);
    ok(closing, 'gb auth login --close-compromise');
    assert.deepEqual([said(closing), await alive(), tool.items().map((item) => item.account)], [[ENDED_TOO], 0, ['default/session']]);
    // One past its end is taken away by the first command that reads it, whichever.
    ok(await admin(['projects', 'list']), 'the last');
    world.h.clock.advance(LIFE_MS);
    assert.deepEqual([said(await gb(['auth', 'status'])), kept(), said(await gb(['auth', 'status']))], [[PAST_ITS_END], [], []]);
});

// @lesson -- red with a sign-in that leaves the administrator's session of whoever was there before (apps/cli/src/commands/auth.ts, login;
// adminSession.ts, adminSessionsKept): the next person on the machine would act as that administrator; with a session taken up as another
// person's and not said to be (sayWhose); or with a person the core refuses kept out until the session's end, no browser and no word of why
// (signsInAgain).
test('@lesson whose a kept session is: ended, and said, by the sign-in of another person on the profile; left by the same person\'s, by one a file keeps, and, said, by one whose keychain does not answer; taken up as another person\'s than the data plane\'s it says so; a person the core refuses is told how to sign in as another', async (t) => {
    const { world, tool, projectId, admin, gb, sessions, kept, signIns } = await keptWorld(t);
    const second = anotherPerson(world, 'TEST-second-person');
    ok(await admin(['projects', 'list']), 'the first person\'s');
    const [item] = kept();
    const same = await gb(['auth', 'login']);
    const toFile = await gb(['auth', 'login', '--out', join(world.home, 'second.env')], second);
    assert.deepEqual([same.status, said(same), toFile.status, said(toFile), kept()], [0, [], 0, [], [item]], 'left by the same person\'s sign-in, and by one a file keeps');
    // The keychain takes the second person's session, and does not say what it keeps of the administrator's: the next gb --admin does.
    tool.answers('no bus', ['lookup']);
    const unread = await gb(['auth', 'login'], second);
    tool.answers('as it does');
    assert.deepEqual([unread.status, said(unread), kept()], [0, [LEFT], [item]], unread.stderr);
    assert.deepEqual(said(await admin(['projects', 'list'], second)), [TAKEN_UP, ANOTHERS], 'the first person\'s, and said so');
    const login = await gb(['auth', 'login'], second);
    assert.deepEqual([login.status, said(login), kept(), (await sessions()).map((row) => row.revoked_at === null)], [0, ['gb: the administrator\'s session the keychain kept, another person\'s, is ended'], [], [false]], login.stderr);
    assert.deepEqual(Object.keys(JSON.parse(login.stdout) as object), Object.keys(JSON.parse(same.stdout) as object), 'its answer in the form of any sign-in\'s');
    // The second person administers nothing of the first's: refused, with no browser while their session is kept, and told how to be another.
    const create = ['apps', 'create', 'TEST-not-theirs', '--kind', 'agent', '--project', projectId];
    const flows = signIns();
    const [refused, again] = [await admin(create, second), await admin(create, second)];
    assert.deepEqual([refused, again].map((run) => [run.status, (JSON.parse(run.stdout) as { code: string }).code]), [[4, 'not_a_member'], [4, 'not_a_member']]);
    assert.deepEqual([said(refused), said(again), signIns() - flows], [[OPENED, NOT_THEIRS], [TAKEN_UP, NOT_THEIRS], 1]);
    ok(await admin(['auth', 'logout'], second), 'as it says');
    const first = await admin(create);
    assert.deepEqual([first.status, said(first)], [0, [OPENED, ANOTHERS]], 'signed in as the first person, beside the second\'s session of the data plane');
    assert.deepEqual(said(await admin(['--no-keep', 'projects', 'list'])), [ALONE, CLOSED], 'the control: nothing of whose it is where nothing is kept');
});

const ANOTHERS = 'gb: it is of another person than the one gb auth login signed in: gb --admin auth logout ends it, for the next gb --admin to sign in';
const NOT_THEIRS = 'gb: the core refuses this to the person of the administrator\'s session the keychain keeps: to sign in as another, gb --admin auth logout ends it first';

// @lesson -- red with a keychain's tool that failed taken for one that keeps nothing (apps/cli/src/adminSession.ts, adminKeychainOf), as
// libsecret's ends with one status for both: whoever logs out believes the administrator's session ended; or with a status that says nothing
// of a session kept beside the credential the environment names (commands/auth.ts, status).
test('@lesson a keychain that cannot say what it keeps is not one that keeps nothing: gb auth logout says a session may be left and ends as it does without one, gb --admin auth logout is refused, gb auth status says it is not known; and says one kept whatever credential the environment names', async (t) => {
    const { world, tool, admin, gb, kept } = await keptWorld(t);
    const file = join(world.home, 'data.env');
    ok(await gb(['auth', 'login', '--out', file]), 'a session in a file');
    ok(await admin(['projects', 'list']), 'one kept');
    const named = { env: { GB_CREDENTIALS: file } };
    const code = (run: CliRun) => (JSON.parse(run.stdout) as { code?: string }).code ?? null;
    const before = await gb(['auth', 'status'], named);
    assert.deepEqual([before.status, said(before), code(before)], [0, [IS_KEPT], null], 'said beside a file\'s session');
    const UNKNOWN = 'gb: whether the keychain keeps an administrator\'s session is not known: keychain_failed: secret-tool ended with status 1';
    tool.answers('no bus');
    const status = await gb(['auth', 'status'], named);
    assert.deepEqual([status.status, status.stdout, said(status)], [0, before.stdout, [UNKNOWN]], 'answered all the same');
    const bare = await gb(['auth', 'status']);
    assert.deepEqual([bare.status, code(bare), said(bare)], [3, 'credential_missing', [UNKNOWN]]);
    const logout = await gb(['auth', 'logout']);
    assert.deepEqual([logout.status, code(logout), said(logout)], [3, 'credential_missing', [LEFT]], logout.stderr);
    const own = await admin(['auth', 'logout']);
    assert.deepEqual([own.status, code(own)], [1, 'keychain_failed'], own.stderr);
    // The credential is the keychain's too, which does not answer in its bound: refused at the first wait, never waited for twice.
    tool.answers('never');
    tool.forget();
    const slow = await gb(['auth', 'status'], { env: soon(tool.env) });
    assert.deepEqual([slow.status, code(slow), tool.calls().length], [2, 'keychain_unavailable', 1], slow.stderr);
    tool.answers('as it does');
    const ended = await gb(['auth', 'logout'], named);
    assert.deepEqual([ended.status, said(ended), kept()], [0, [ENDED_TOO], []], 'the control: the keychain answers, and both are ended');
});

// @lesson -- red with a command outside `gb --admin` that reads the administrator's item (apps/cli/src/main.ts, runOperation): a program a
// person runs beside their work would act as the administrator; or with --no-keep that reads one or keeps one (commands/auth.ts,
// openAdminSession).
test('@lesson who reads the administrator\'s item: no command without --admin but those that end it or say it, a write of the administration refused there with one kept; none under --no-keep, whose session is the process\'s, closed at its end, the kept one left as it was; another profile\'s sign-in and logout have an item of their own', async (t) => {
    const { world, tool, projectId, admin, gb, sessions, kept, signIns } = await keptWorld(t);
    ok(await admin(['projects', 'list']), 'one kept');
    const item = kept()[0]!;
    tool.forget();
    const refused = await gb(['apps', 'create', 'TEST-app', '--kind', 'agent']);
    assert.deepEqual([refused.status, (JSON.parse(refused.stdout) as { code: string }).code, tool.calls()], [3, 'admin_session_required', []], 'refused, the keychain asked nothing');
    for (const args of [['projects', 'list'], ['spaces', 'list'], ['changes'], ['masker', 'certificates'], ['describe', 'apps', 'create'], ['apps', 'list', '--project', projectId]]) ok(await gb(args), args.join(' '));
    assert.deepEqual([tool.calls().length > 0, tool.calls().filter((call) => call.includes(SERVICE))], [true, []], 'the data plane\'s items alone read');
    tool.forget();
    const alone = await admin(['--no-keep', 'apps', 'list']);
    ok(alone, 'gb --admin --no-keep');
    assert.deepEqual([said(alone), tool.calls(), signIns()], [[ALONE, CLOSED], [], 2], 'signed in for itself, the keychain asked nothing');
    const alive = async () => (await sessions()).filter((row) => row.revoked_at === null).map((row) => row.token_hash);
    assert.deepEqual([(await sessions()).length, await alive(), kept()], [2, [digest(item.held?.bearer)], [item]], 'its own closed, the kept one as it was');
    // Another profile, of the same person at the same core.
    ok(await gb(world.profileArgs('other')), 'gb profile add other');
    ok(await gb(['--profile', 'other', '--admin', 'projects', 'list']), 'the other profile\'s');
    assert.deepEqual([signIns(), tool.items().map(({ service }) => service).sort()], [3, ['genesysbrain', 'genesysbrain/default/admin-session', 'genesysbrain/other/admin-session']], 'signed in for, an item of its own');
    ok(await gb(['--profile', 'other', '--admin', 'auth', 'logout']), 'the other profile\'s logout');
    assert.deepEqual([kept(), (await sessions()).length, await alive()], [[item], 3, [digest(item.held?.bearer)]], 'the first profile\'s as it was');
});

// @lesson -- red with one item for the sessions of a profile (apps/cli/src/adminSession.ts, accountOf), which two commands at once write one
// over the other; or with an item taken away by the service alone, or for another's session (takeAway).
test('@lesson two commands of gb --admin at once sign in twice at the worst: both answered, each session alive with an item of its own, the next command taking one up; one the core takes no more is taken away and the other\'s item left; a logout ends each', async (t) => {
    const { world, tool, admin, sessions, kept, signIns } = await keptWorld(t);
    // Both have looked before either signs in.
    tool.answers('in pairs', ['lookup']);
    const runs = await Promise.all([admin(['apps', 'create', 'TEST-one', '--kind', 'agent']), admin(['apps', 'create', 'TEST-two', '--kind', 'agent'])]);
    for (const run of runs) ok(run, 'one of two at once');
    tool.answers('as it does');
    const both = (await sessions()).map((row) => row.token_hash);
    assert.deepEqual([signIns(), runs.map(said), kept().map((item) => digest(item.held?.bearer)).sort()], [2, [[OPENED], [OPENED]], [...both].sort()], 'two sessions, two items');
    const third = await admin(['apps', 'list']);
    assert.deepEqual([said(third), signIns()], [[TAKEN_UP], 2]);
    // The one the keychain gives first, ended elsewhere: its item goes, the other's is taken up.
    const [first, second] = kept();
    await world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = now() WHERE token_hash = ${digest(first!.held?.bearer)}`;
    const after = await admin(['apps', 'list']);
    ok(after, 'the command after');
    assert.deepEqual([said(after), signIns(), kept()], [[TAKEN_UP, NO_MORE, TAKEN_UP], 2, [second]], 'the other session taken up, with no sign-in');
    ok(await admin(['apps', 'list']), 'still there');
    tool.answers('in pairs', ['lookup']);
    await Promise.all([admin(['auth', 'logout']), admin(['auth', 'logout'])]);
    assert.deepEqual([(await sessions()).every((row) => row.revoked_at !== null), kept()], [true, []]);
});

/** The environment that has the CLI's tools give up after 300 ms, not at the five seconds one run of a keychain's tool may take. */
const soon = (env: Readonly<Record<string, string>>) => ({
    ...env, NODE_OPTIONS: `${env.NODE_OPTIONS} --import=data:text/javascript,${encodeURIComponent(`const { setTimeout } = globalThis; globalThis.setTimeout = (fire, ms, ...given) => setTimeout(fire, ms === ${KEYCHAIN_WAIT_MS} ? 300 : ms, ...given);`)}`,
});

// @lesson -- red with a command of the administration refused where no keychain keeps its session (apps/cli/src/commands/auth.ts,
// openAdminSession; adminSession.ts, keepAdminSession): a server, a container or a locked keychain would lose what it does today; with the
// reason unsaid, or said twice; or with a session no keychain holds left alive behind the command.
test('@lesson with no keychain to keep it -- none on the system, no tool, one its service does not answer, one that takes no item, one that does not answer in its bound, at the read or at the store -- gb --admin does what it did in its process\'s memory, closed at its end, and says so once with why; a logout there says what it could not read', async (t) => {
    const { world, tool, sessions, kept, signIns } = await keptWorld(t);
    const empty = join(world.home, 'no-tool');
    mkdirSync(empty);
    const run = (args: readonly string[], env: Readonly<Record<string, string>>) => world.gb(args, { env: { ...tool.env, ...env } });
    const elsewhere = { NODE_OPTIONS: tool.env.NODE_OPTIONS!.replace('linux', 'openbsd') };
    const cases: ReadonlyArray<readonly [string, Parameters<SecretTool['answers']> | null, Readonly<Record<string, string>>, string]> = [
        ['a system gb knows no keychain of', null, elsewhere, 'this system has no keychain gb keeps one in'],
        ['no tool', null, { PATH: empty }, 'keychain_unavailable: secret-tool is not installed'],
        ['a service that does not answer', ['no bus'], {}, 'keychain_failed: secret-tool ended with status 1'],
        ['one that takes no item', ['no bus', ['store']], {}, 'keychain_failed: secret-tool ended with status 1'],
        ['one that does not answer at the read', ['never'], soon(tool.env), 'keychain_unavailable: secret-tool had not ended'],
        ['one that does not answer at the store', ['never', ['store']], soon(tool.env), 'keychain_unavailable: secret-tool had not ended'],
    ];
    for (const [what, how, env, why] of cases) {
        if (how !== null) tool.answers(...how);
        const [flows, before] = [signIns(), (await sessions()).length];
        const ran = await run(['--admin', 'projects', 'list'], env);
        ok(ran, what);
        tool.answers('as it does');
        const lines = said(ran);
        assert.deepEqual([lines.length, lines[0]?.startsWith(`${ALONE}: the keychain does not keep it, ${why}`), lines[1]], [2, true, CLOSED], `${what}: ${ran.stderr}`);
        const opened = await sessions();
        assert.deepEqual([signIns() - flows, opened.length - before, opened.every((row) => row.revoked_at !== null), kept()], [1, 1, true, []], `${what}: one sign-in, closed, nothing kept`);
    }
    // A logout whose keychain does not answer is refused before any request, and leaves what it could not read.
    ok(await run(['--admin', 'projects', 'list'], {}), 'the control: one kept');
    tool.answers('never');
    const answered = world.h.answered.length;
    const logout = await run(['--admin', 'auth', 'logout'], soon(tool.env));
    assert.deepEqual([logout.status, (JSON.parse(logout.stdout) as { code: string }).code, world.h.answered.length, kept().length], [2, 'keychain_unavailable', answered, 1]);
});

// @lesson -- red with an item taken up by its place alone (apps/cli/src/adminSession.ts, keptIn): whoever writes one in the person's keychain
// has the person's own command call with it, or send a session of the data plane, or another installation's, where it does not belong.
test('@lesson an item in the administrator\'s place that is none of this profile\'s -- no JSON, another form, a session of the data plane\'s, one of another endpoint, one with no end, of no person, with a bearer no request can carry or a key that does not load -- is never sent, is taken away and said, and the command signs in for itself; a logout and gb auth status take it away too', NEVER_ENDS, async (t) => {
    const { world, tool, admin, gb, kept, signIns, sessions } = await keptWorld(t);
    ok(await admin(['projects', 'list']), 'one kept');
    const good = kept()[0]!.held!;
    ok(await admin(['auth', 'logout']), 'ended');
    const text = (item: unknown) => Buffer.from(JSON.stringify(item), 'utf8').toString('base64url');
    const data = tool.items().find((item) => item.account === 'default/session')!;
    const planted: ReadonlyArray<readonly [string, string]> = [
        ['no JSON', 'TEST-no-item'], ['another form', text({ ...good, format: 'gb-credential/2' })], ['a data session', text({ ...good, use: data.held!.use })], ['another use', text({ ...good, use: 'administrator' })],
        ['another endpoint', text({ ...good, endpoint: 'https://elsewhere.test.example' })], ['no end', text({ ...good, expiresAt: null })], ['a key that does not load', text({ ...good, clientKey: 'TEST' })], ['a list', text([good])],
        ['of no person', text({ ...good, person: undefined })], ['an empty bearer', text({ ...good, bearer: '' })], ['a bearer of two lines', text({ ...good, bearer: `${String(good.bearer)}\n` })],
        ['a bearer off ASCII', text({ ...good, bearer: `${String(good.bearer)}\u00e8` })], ['a bearer past a header\'s length', text({ ...good, bearer: 'T'.repeat(200_000) })],
    ];
    const FOREIGN = 'gb: the keychain held, in the place of the administrator\'s session, an item that is none of this profile\'s: it is taken away, sent to no one';
    for (const [at, [what, secret]] of planted.entries()) {
        tool.put(SERVICE, `TEST-${at}`, secret);
        const [flows, answered] = [signIns(), world.h.answered.length];
        const command = [['--admin', 'projects', 'list'], ['--admin', 'auth', 'logout'], ['auth', 'status']][at % 3]!;
        const run = await gb(command);
        const signsIn = command[1] === 'projects';
        assert.deepEqual([run.status, said(run)], [signsIn || at % 3 === 2 ? 0 : 3, signsIn ? [FOREIGN, BESIDE, OPENED] : [FOREIGN, BESIDE]], `${what}: ${run.stderr}`);
        assert.equal(signIns() - flows, signsIn ? 1 : 0, what);
        assert.deepEqual(world.h.answered.slice(answered).filter((answer) => answer.status === 401), [], `${what}: nothing of it sent`);
        assert.ok(!kept().some((item) => item.secret === secret), `${what}: taken away`);
        if (signsIn) ok(await admin(['auth', 'logout']), 'ended');
    }
    assert.ok((await sessions()).every((row) => row.revoked_at !== null));
    // One of this profile's form under an account gb gives none: taken away all the same, not met again by every command to come.
    for (const [what, item, lines] of [
        ['a session that ended', good, [TAKEN_UP, NO_MORE, BESIDE, AGAIN, OPENED]], ['one past its end', { ...good, expiresAt: '2026-01-01T00:00:00.000Z' }, [PAST_ITS_END, BESIDE, OPENED]],
    ] as const) {
        tool.put(SERVICE, 'TEST-another-account', text(item));
        const run = await admin(['projects', 'list']);
        assert.deepEqual([run.status, said(run), kept().length, kept().some(({ account }) => account === 'TEST-another-account')], [0, lines, 1, false], `${what}: ${run.stderr}`);
        ok(await admin(['auth', 'logout']), 'ended');
    }
    // The data plane's session, the administrator's words on its item: the core refuses it a write, and the command signs in.
    tool.put(SERVICE, 'TEST-the-data-plane\'s', text({ ...good, bearer: data.held!.bearer, clientKey: data.held!.clientKey, expiresAt: data.held!.expiresAt }));
    const write = await admin(['apps', 'create', 'TEST-of-the-administrator', '--kind', 'agent']);
    const NONE = 'gb: the session the keychain kept in the administrator\'s place is none of the administrator\'s at the core: it is taken away';
    assert.deepEqual([write.status, said(write), kept().length], [0, [TAKEN_UP, NONE, BESIDE, AGAIN, OPENED], 1], write.stderr);
    // A session kept beside another's item, which the tool gives first and takes away with it: alive at the core, ended as the command says.
    const alive = async () => (await sessions()).filter((row) => row.revoked_at === null).length;
    tool.put(SERVICE, 'TEST-beside', 'TEST-no-item');
    const beside = await gb(['auth', 'status']);
    assert.deepEqual([said(beside), kept(), await alive()], [[FOREIGN, BESIDE], [], 1], beside.stderr);
    ok(await gb(['auth', 'login', '--close-compromise']), 'gb auth login --close-compromise');
    assert.equal(await alive(), 0);
});

// @lesson -- red with the administrator's shell closing the session it leaves to the next command, or calling with one a logout in it ended
// (apps/cli/src/main.ts, runShell); or with a command killed between its sign-in and the keychain standing in the way of the next.
test('@lesson the administrator\'s shell takes up the kept session and leaves it, its stdin ended or at a signal; after a logout in it, its next command of the administration signs in again; a command killed between its sign-in and the keychain keeps nothing, and the next signs in; a person no administrator any more is refused with the session left', async (t) => {
    const { world, tool, projectId, admin, sessions, kept, signIns } = await keptWorld(t);
    const alive = async () => (await sessions()).filter((row) => row.revoked_at === null).map((row) => row.token_hash);
    const first = await admin([], { stdin: 'projects list\napps list\n' });
    assert.deepEqual([first.status, said(first), signIns()], [0, [OPENED], 1], first.stderr);
    const second = await admin([], { stdin: 'projects list\nauth logout\napps list\nspaces list\n' });
    assert.deepEqual([second.status, said(second), signIns()], [0, [TAKEN_UP, ENDED, OPENED], 2], second.stderr);
    assert.deepEqual([kept().map((item) => digest(item.held?.bearer)), kept().length], [await alive(), 1], 'the one it signed in for left to its end');
    const waiting = world.start(['--admin'], { env: tool.env });
    await waiting.stderrMatching(/administrator's session is open, the one the keychain keeps/u);
    waiting.child.kill('SIGTERM');
    const ended = await waiting.done;
    assert.deepEqual([ended.status, said(ended), (await alive()).length, kept().length], [143, [TAKEN_UP], 1, 1], 'left at a signal too');
    ok(await admin(['auth', 'logout']), 'ended');
    // Killed while the keychain takes it: alive at the core to its end, its key gone with the process, kept nowhere.
    tool.answers('never', ['store']);
    tool.forget();
    const killed = world.start(['--admin', 'projects', 'list'], { env: tool.env });
    while (!tool.calls().some((call) => call.startsWith(`store service ${SERVICE}`))) await new Promise((resolve) => { setTimeout(resolve, 20); });
    killed.child.kill('SIGKILL');
    await killed.done;
    tool.answers('as it does');
    assert.deepEqual([(await alive()).length, kept()], [1, []]);
    const next = await admin(['projects', 'list']);
    assert.deepEqual([next.status, said(next)], [0, [OPENED]], next.stderr);
    // The project another's: the core refuses the person's right, and says nothing of the session, which stays.
    await world.h.scratch.sql`INSERT INTO core.users (subject) VALUES ('TEST-somebody-else') ON CONFLICT DO NOTHING`;
    await world.h.scratch.sql`UPDATE core.projects SET owner_id = 'TEST-somebody-else' WHERE project_id = ${projectId}`;
    const flows = signIns();
    const refused = await admin(['apps', 'create', 'TEST-not-mine', '--kind', 'agent']);
    assert.deepEqual([(JSON.parse(refused.stdout) as { action: string }).action, said(refused), signIns() - flows, kept().length], ['ask_admin', [TAKEN_UP, NOT_THEIRS], 0, 1], refused.stdout);
    assert.notEqual(refused.status, 0);
});

test('on macOS the session is kept in the profile\'s keychain file, in an item of its own; taken up, said by gb auth status, and gone with a logout', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system' }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const flows = world.provider.authorizations.length;
    const runs = [await world.gb(['--admin', 'projects', 'list']), await world.gb(['--admin', 'apps', 'create', 'TEST-second', '--kind', 'agent']), await world.gb(['auth', 'status'])];
    assert.deepEqual([runs.map((run) => run.status), runs.map(said), world.provider.authorizations.length - flows], [[0, 0, 0], [[OPENED], [TAKEN_UP], [IS_KEPT]], 1]);
    const [session, own] = [keychainItems(world).filter(({ service }) => service === 'genesysbrain'), keychainItems(world).filter(({ service }) => service === SERVICE)];
    assert.deepEqual([session.map(({ account }) => account), own.length], [['default/session'], 1]);
    const item = keychainItem(world, own[0]!.account, SERVICE);
    const [row] = (await rows(world)).filter((one) => one.revoked_at === null);
    assert.deepEqual([digest(item?.bearer), item?.use], [row!.token_hash, 'admin']);
    // Two at once, each its own item: neither is written over the other.
    ok(await world.gb(['--admin', 'auth', 'logout']), 'ended');
    const both = await Promise.all([world.gb(['--admin', 'projects', 'list']), world.gb(['--admin', 'apps', 'list'])]);
    assert.deepEqual(both.map((run) => run.status), [0, 0]);
    const alive = (await rows(world)).filter((one) => one.revoked_at === null);
    assert.equal(keychainItems(world).filter(({ service }) => service === SERVICE).length, alive.length, 'an item a session');
    ok(await world.gb(['auth', 'logout']), 'gb auth logout');
    assert.deepEqual([keychainItems(world), (await rows(world)).filter((one) => one.revoked_at === null)], [[], []], 'each ended, nothing left in the keychain');
    // The session that ended, put back under an account gb gives none: taken away, and not met again.
    spawnSync('/usr/bin/security', ['add-generic-password', '-a', 'TEST-another-account', '-s', SERVICE, '-w', Buffer.from(JSON.stringify(item), 'utf8').toString('base64url'), world.keychain!]);
    assert.equal(keychainItems(world).length, 1, 'the control: put there');
    const after = await world.gb(['--admin', 'projects', 'list']);
    assert.deepEqual([after.status, said(after), keychainItems(world).filter(({ account }) => account === 'TEST-another-account')], [0, [TAKEN_UP, NO_MORE, AGAIN, OPENED], []], after.stderr);
});
