// The rehearsal's run (run.ts) over doors and a counter of the lesson's own: each step's record, its calls between two readings and its
// checks; what ends the journey -- a step that throws, a reading that is none, a call refused, a signal --, every step after it not run;
// and, whatever ended it, even before its first step, what the run made removed, its counter ended and its report written. The journey's
// own steps, and a run of them all that passes, are in journey.test.ts.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { knowSecret } from '../../packages/sdk/src/index.ts';
import { check } from './checks.ts';
import { REPO, asJson } from './contracts.ts';
import { Halt } from './counting.ts';
import { LEAST, LEDGER_FILE, type RehearsalSettings } from './environment.ts';
import { Ledger, WORK_PREFIX } from './ledger.ts';
import type { Step } from './rehearsal.ts';
import { cleanedUp, commitOf, listenForStops, rehearse, type Carried } from './run.ts';
import { bare, person, signedInAt, turning, type Parts } from './testing/bare.ts';
import { CAPS, counted } from './testing/counted.ts';

function ranIn(t: TestContext): { readonly folder: string; readonly settings: RehearsalSettings } {
    const folder = mkdtempSync(join(tmpdir(), 'rehearsal-run-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const settings = { core: 'https://core.example.invalid', edge: 'https://mcp.example.invalid', issuer: 'https://id.example.invalid/realms/TEST', environment: 'dev', anchorFile: '/TEST/anchor.json', appClient: 'app', caFile: null, hosts: new Map(), caps: CAPS, out: join(folder, 'out') };
    return { folder, settings: settings as unknown as RehearsalSettings };
}

const step = (name: string, run: Step['run'] = async (_r, checks) => { checks.push(check(`${name} holds`, { so: true })); }): Step => ({ name, run });
const gone: Parts = { clock: turning().clock };

async function ran(t: TestContext, steps: readonly Step[], c = counted(), parts: Parts = gone) {
    const { settings } = ranIn(t);
    const lines: string[] = [];
    const report = await rehearse(settings, { installed: async () => bare(parts), control: c.control, log: (line) => lines.push(line) }, steps);
    return { report, lines, settings, outcomes: report.steps.map((s) => s.outcome) };
}

test("each step's record holds its calls and its checks; one that failed a check, or made none, fails, and the run goes on", async (t) => {
    const c = counted();
    const { report, lines, settings, outcomes } = await ran(t, [
        step('one', async (_r, checks) => { c.spend(3, 2); checks.push(check('one holds', { so: true })); }), step('two', async (_r, checks) => { checks.push(check('two holds', { so: false })); }),
        step('three', async () => { c.spend(1, 0); }), step('four'),
    ], c);
    assert.deepEqual(outcomes, ['passed', 'failed', 'failed', 'passed']);
    assert.deepEqual(report.steps.map((s) => s.calls), [{ model: 3, vectors: 2, byFormat: { search_answer: 3 } }, { model: 0, vectors: 0, byFormat: {} }, { model: 1, vectors: 0, byFormat: { search_answer: 1 } }, { model: 0, vectors: 0, byFormat: {} }]);
    assert.deepEqual([report.calls, report.outcome], [{ model: 4, vectors: 2, byFormat: { search_answer: 4 } }, 'failed']);
    assert.deepEqual(lines.map((line) => line.replace(/\d\.\d s/, 'N s')), [
        'passed  one  (N s, 3 model, 2 vectors; 1 of 1 checks)', 'FAILED  two  (N s, 0 model, 0 vectors; 0 of 1 checks)', 'FAILED  three  (N s, 1 model, 0 vectors; 0 of 0 checks)',
        'passed  four  (N s, 0 model, 0 vectors; 1 of 1 checks)', `failed: 4 of 120 model calls, 2 of 80 vector requests; the report in ${settings.out}`,
    ]);
    assert.match(String(asJson(report.installation.versions).clients), /^[0-9a-f]{40}$/, 'the commit of the clients it drove');
    assert.deepEqual([c.routes.slice(0, 2), c.counts.state], [['/counts', '/open'], 'ended']);
});

test("a run is held to its counter's own caps where they are lower, and its report says them; its doors' waits end with it", async (t) => {
    const c = counted();
    c.counts.caps = LEAST;
    const { settings } = ranIn(t);
    const lines: string[] = [];
    const given: Halt[] = [];
    const report = await rehearse(settings, { installed: async (_settings, halt) => { given.push(halt); return bare(gone); }, control: c.control, log: (line) => lines.push(line) }, [
        step('one', async (r, checks) => { c.spend(3, 2, 1); checks.push(check("the halt its doors were given is the run's", { so: given[0] === r.halt })); }),
    ]);
    assert.deepEqual([report.steps[0]?.outcome, report.caps, lines.at(-1)?.split(';')[0]], ['passed', LEAST, `failed: 4 of ${LEAST.model} model calls, 2 of ${LEAST.vectors} vector requests`]);
});

test('a step that throws ends the journey, its checks so far kept, what it said with no secret in it, every step after it not run', async (t) => {
    knowSecret('TEST-secret-in-a-failure');
    const { report, lines, outcomes } = await ran(t, [step('one'), step('two', async (_r, checks) => { checks.push(check('made before', { so: true })); throw new Error('it met TEST-secret-in-a-failure'); }), step('three')]);
    assert.deepEqual([outcomes, report.steps[1]?.error, report.steps[1]?.checks.map((c) => c.what)], [['passed', 'failed', 'not run'], 'it met [redacted]', ['made before']]);
    assert.equal(report.steps[2]?.error, 'not run: the step "two" stopped');
    assert.match(lines[1] ?? '', /1 of 1 checks\): it met \[redacted\]$/);
});

test('a reading that is none, before a step or after it, ends the journey red: no step is skipped in silence, nor passed', async (t) => {
    for (const [none, at, outcomes] of [[null, 3, ['passed', 'failed', 'not run']], [{}, 4, ['passed', 'failed', 'not run']], ['ok', 1, ['failed', 'not run', 'not run']]] as const) {
        const entered: string[] = [];
        const { report, lines, outcomes: came } = await ran(t, ['one', 'two', 'three'].map((name) => step(name, async (_r, checks) => { entered.push(name); checks.push(check(name, { so: true })); })), counted((reads) => (reads >= at ? none : undefined)));
        assert.deepEqual([came, report.calls, report.budget.ok, report.outcome], [outcomes, null, false, 'failed'], `the reading ${at}`);
        assert.deepEqual(entered, at === 3 ? ['one'] : at === 4 ? ['one', 'two'] : [], 'a step whose counter was not read first is not entered');
        assert.equal(report.steps.find((s) => s.outcome === 'failed')?.calls, null, 'its calls are unknown, not none');
        assert.deepEqual(lines.filter((line) => line.includes('its calls unknown')).map((line) => line.slice(0, 8)), ['FAILED  ', 'failed: '], 'and said so');
    }
});

test('a failure the counter holds first as a step begins halts the run there: the step is not entered, every step after it not run', async (t) => {
    const c = counted((reads) => {
        // The failure of a call whose answer ended after the step before it did: the reading that begins the next step finds it first.
        if (reads === 3) c.counts.failed = [{ kind: 'model', caller: 'core', status: 429, why: 'rate_limited' }];
        return undefined;
    });
    const entered: string[] = [];
    const { report, outcomes } = await ran(t, ['one', 'two', 'three'].map((name) => step(name, async (_r, checks) => { entered.push(name); checks.push(check(name, { so: true })); })), c);
    assert.deepEqual([outcomes, entered, report.budget.ok], [['passed', 'failed', 'not run'], ['one'], false]);
    assert.match(report.steps[1]?.error ?? '', /the counter stops the run: .*failed core model 429 rate_limited/);
});

test('a call failed at the provider ends the journey at once, within the step that made it, and every step after it is not run', async (t) => {
    const c = counted();
    const { report, outcomes } = await ran(t, [step('one', async (r, checks) => {
        checks.push(check('one', { so: true }));
        c.spend(1, 1);
        c.counts.failed = [{ kind: 'model', caller: 'core', status: 429, why: 'rate_limited' }];
        await r.until('TEST', async () => { await new Promise((resolve) => { setTimeout(resolve, 5); }); return null; }, 1e9);
    }), step('two')], c);
    assert.deepEqual([outcomes, report.budget.ok], [['failed', 'not run'], false]);
    assert.match(report.steps[0]?.error ?? '', /the counter stops the run: .*failed core model 429 rate_limited/);
});

test('a first signal halts the run, a second one exits at once, and none is heard once the run says so', () => {
    const halt = new Halt();
    let exits = 0;
    const before = process.listenerCount('SIGTERM');
    const quiet = listenForStops((why) => halt.stop(why), () => { exits += 1; });
    process.emit('SIGTERM', 'SIGTERM');
    assert.deepEqual([halt.why, exits], ['the run was stopped by SIGTERM', 0]);
    assert.throws(() => halt.hold(), /stopped by SIGTERM/);
    halt.cleaning = true;
    assert.equal(halt.hold().aborted, false, 'a clean-up acts on');
    process.emit('SIGINT', 'SIGINT');
    quiet();
    process.emit('SIGINT', 'SIGINT');
    assert.deepEqual([exits, process.listenerCount('SIGTERM')], [1, before]);
});

/** An installation that takes back a person, its issuer answering or not, and the commands it is asked; and a step that makes one. */
const removing = (answers: boolean, asked: string[] = []): Parts => ({
    ...gone, issuer: { found: async () => (answers ? null : 'TEST-subject'), remove: async () => { throw new Error('the issuer answered 503'); } },
    gb: async (argv) => { asked.push(argv.join(' ')); return { status: 0, stderr: '', stdout: argv[1] === 'login' ? JSON.stringify(signedInAt('/TEST', { closure: 'complete' })) : '' }; },
});
const made = (r: Parameters<Step['run']>[0]): void => { const her = person('member', r.work); writeFileSync(her.file, '{}'); r.ledger.put({ kind: 'person', name: her.username, label: 'member', file: her.file }); };

test('a signal while a run starts is every step not run, each saying why', async (t) => {
    const { settings } = ranIn(t);
    const installed = async () => { process.emit('SIGTERM', 'SIGTERM'); return bare(gone); };
    const report = await rehearse(settings, { installed, control: counted().control, log: () => {} }, [step('one'), step('two')]);
    assert.deepEqual([report.outcome, report.steps.map((s) => [s.outcome, s.error])], ['failed', Array.from({ length: 2 }, () => ['not run', 'not run: the run was stopped by SIGTERM'])]);
});

test("a run ends the programs its doors started, and a clean-up that cannot write what is gone is red, the report written all the same", async (t) => {
    const ended: string[] = [];
    let work = '';
    const lines = (name: string) => () => ({ tell() {}, ask: async () => '{}', async close() { ended.push(name); } });
    const { report, settings } = await ran(t, [step('one', async (r) => {
        assert.ok(r.python !== undefined && r.local !== undefined);
        made(r);
        mkdirSync(`${join(r.settings.out, LEDGER_FILE)}.next`);
        work = r.work;
    })], counted(), { ...removing(true), python: lines('python'), mcp: lines('mcp') });
    assert.deepEqual([ended, report.cleanup.map((c) => [c.what, c.ok]), report.outcome], [['python', 'mcp'], [['the clean-up', false], ["the run's folder, removed", false]], 'failed']);
    assert.deepEqual([report.left.map((entry) => entry.split(' ')[0]), existsSync(work), existsSync(join(settings.out, 'report.json'))], [['person', 'folder'], false, true], 'named as the ledger still holds them, though what held credentials is gone');
});

test('a signal within a step ends its wait, what the run made goes by its doors all the same, and the report is written', async (t) => {
    let there = true;
    const { report, settings, outcomes } = await ran(t, [step('one', async (r) => {
        made(r);
        setImmediate(() => process.emit('SIGINT', 'SIGINT'));
        await new Promise((resolve) => { setTimeout(resolve, 10); });
        r.halt.hold();
    }), step('two')], counted(), { ...removing(false), issuer: { found: async () => (there ? 'TEST-subject' : null), remove: async () => { there = false; } } });
    assert.deepEqual([outcomes, report.steps[0]?.error, report.left], [['failed', 'not run'], 'the run was stopped by SIGINT', []]);
    assert.deepEqual([there, report.cleanup.map((c) => c.ok)], [false, [true, true, true]]);
    assert.deepEqual(readdirSync(settings.out).sort(), [LEDGER_FILE, 'report.json', 'report.md']);
});

test('a run that does not start -- its issuer unread, its counter not fresh, its folder not made -- says why, cleans up and reports every step not run', async (t) => {
    // Its folders in one of this lesson's, for other suites make such folders beside it.
    const [own, { TMPDIR }] = [mkdtempSync(join(tmpdir(), 'rehearsal-starts-')), process.env];
    process.env.TMPDIR = own;
    t.after(() => { if (TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = TMPDIR; rmSync(own, { recursive: true }); });
    const spent = counted();
    spent.spend(1, 0);
    const carried = (over: Partial<Carried>): Carried => ({ installed: async () => bare(gone), control: counted().control, log: () => {}, ...over });
    for (const [why, given] of [
        [/the issuer did not answer/, carried({ installed: async () => { throw new Error('the discovery document: the issuer did not answer'); } })],
        [/start it again for the run/, carried({ control: spent.control })], [/no id of its form/, carried({ control: async () => ({ status: 200, body: null }) })],
        [/the counter did not answer/, carried({ control: async () => { throw new Error('the counter did not answer'); } })],
    ] as const) {
        const { settings } = ranIn(t);
        const report = await rehearse(settings, given, [step('one'), step('two')]);
        assert.deepEqual(report.steps.map((s) => [s.name, s.outcome]), [["the run's start", 'failed'], ['one', 'not run'], ['two', 'not run']]);
        assert.match(report.steps[0]?.error ?? '', why);
        assert.deepEqual([report.outcome, report.calls, report.left, report.cleanup.map((c) => c.ok)], ['failed', null, [], [true]]);
        assert.deepEqual(Object.keys(asJson(report.installation.versions)), String(why).includes('issuer') ? [] : ['clients']);
        assert.deepEqual(readdirSync(own).filter((name) => name.startsWith(WORK_PREFIX)), [], "the run's own folder");
        assert.ok(existsSync(join(settings.out, 'report.json')));
    }
});

test("what a step made is removed whatever ended the run, and what could not be is left in the report, the ledger and the log", async (t) => {
    const stays = await ran(t, [step('one', async (r) => { made(r); throw new Error('stopped'); })], counted(), removing(false));
    assert.equal(stays.report.left.length, 1);
    assert.match(stays.report.left[0] as string, /^person rehearsal-TEST-member: sign in as/);
    assert.deepEqual([Ledger.read(join(stays.settings.out, LEDGER_FILE)).left.map((e) => e.kind), stays.lines.some((l) => l.startsWith('left: person'))], [['person'], true]);

    // A clean-up of its own, after it: by the ledger alone, through doors of its own, red while something stays, or where it cannot start.
    const lines: string[] = [];
    const asked: string[] = [];
    assert.equal(await cleanedUp(stays.settings, { installed: async () => { throw new Error('the issuer did not answer'); }, log: (line) => lines.push(line) }), false);
    assert.deepEqual(lines.splice(0), ['FAILED   the clean-up: the issuer did not answer', "removed  the run's folder, removed", `left: ${stays.report.left[0]}`]);
    const [first = ''] = readdirSync(stays.settings.out).filter((name) => name.startsWith('clean-up-'));
    const [said, mode] = [asJson(JSON.parse(readFileSync(join(stays.settings.out, first), 'utf8'))), statSync(join(stays.settings.out, first)).mode & 0o777];
    assert.deepEqual([said.left, mode, Ledger.read(join(stays.settings.out, LEDGER_FILE)).left.length], [stays.report.left, 0o600, 1]);
    const clean = (parts: Parts) => cleanedUp(stays.settings, { installed: async () => bare(parts), log: (line) => lines.push(line) });
    const renewed = { renewed: async (label: string, username: string, file: string) => { writeFileSync(file, '{}'); return { label, username, subject: 'TEST-subject', file }; } };
    assert.equal(await clean({ ...removing(false, asked), issuer: { ...removing(false).issuer, ...renewed } }), false);
    assert.deepEqual(lines.splice(0), [
        "removed  every session of the member's, ended by a sign-in that closes them, and that one by its logout", 'FAILED   the member, removed at the issuer: the issuer answered 503', "removed  the run's folder, removed",
        `left: ${stays.report.left[0]}`,
    ]);
    assert.match(asked[0] ?? '', /^profile add rehearsal --endpoint https:\/\/core\.example\.invalid /, 'its commands under a profile of the installation');
    let there = true;
    assert.equal(await clean({ ...removing(true), issuer: { ...renewed, found: async () => (there ? 'TEST-subject' : null), remove: async () => { there = false; } } }), true);
    assert.deepEqual(Ledger.read(join(stays.settings.out, LEDGER_FILE)).left, []);
    const written = readdirSync(stays.settings.out).filter((name) => name.startsWith('clean-up-'));
    assert.deepEqual(asJson(JSON.parse(readFileSync(join(stays.settings.out, written.at(-1) as string), 'utf8'))).left, []);
    assert.ok(lines.some((line) => line.startsWith('removed  the member, removed at the issuer')));
});

test("a run's people sign in with this checkout's browser, the runner's alone as its folders are; and the clients' commit is git's, unknown where it says none", async (t) => {
    let seen: readonly unknown[] = [];
    await ran(t, [step('one', async (r) => { const browser = String(r.cli.env().BROWSER); seen = [readFileSync(browser, 'utf8'), ...[browser, r.work, r.settings.out].map((path) => statSync(path).mode & 0o777)]; })]);
    assert.deepEqual(seen, [`#!/bin/sh\nexec "${process.execPath}" "${join(REPO, 'tools/rehearsal/browser.ts')}" "$@"\n`, 0o700, 0o700, 0o700]);
    assert.deepEqual([await commitOf(tmpdir()), (await commitOf(REPO)).length], ['unknown', 40]);
});
