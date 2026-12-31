// The ledger of what a run makes and the one clean-up of it (ledger.ts), over an installation that holds the run's project, its people,
// their sessions and its keychain, each removal of which a lesson can make fail: everything goes, each on its own and read back; one that
// fails is tried again, and one that stays stops no other and is named with how to remove it; nothing the ledger does not hold is touched.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Credential } from '../../packages/sdk/src/index.ts';
import { asJson } from './contracts.ts';
import { Halt } from './counting.ts';
import { CliDoor, Reached } from './doors.ts';
import { PERSON_FILE } from './browser.ts';
import { Ledger, TRIES, WORK_PREFIX, cleanUp, foldersGone, leftOf, type Entry } from './ledger.ts';
import { bare, projectOf, signedInAt, turning } from './testing/bare.ts';

const PROJECT = 'prj_000000000000000000000001';
const PEOPLE = ['owner', 'member', 'outsider'] as const;

/** An installation that holds what a run made, `fails` how often each removal of it fails first, and the run's ledger and folder. */
function left(t: TestContext, fails: Readonly<Record<string, number>> = {}, entries?: (folder: string) => readonly Entry[]) {
    const root = mkdtempSync(join(tmpdir(), 'rehearsal-ledger-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const folder = join(root, `${WORK_PREFIX}r1`);
    mkdirSync(folder);
    const name = (label: string) => `rehearsal-r1-${label}`;
    const keychain = join(folder, 'TEST.keychain');
    writeFileSync(keychain, '');
    const ledger = Ledger.begun(join(root, 'ledger.json'), 'r1');
    const made: readonly Entry[] = entries?.(folder) ?? [
        { kind: 'folder', name: folder }, ...PEOPLE.map((label): Entry => ({ kind: 'person', name: name(label), label, file: join(folder, `${label}.person.json`) })),
        { kind: 'project', name: 'TEST r1', key: 'TEST-key', id: PROJECT }, { kind: 'keychain', name: keychain, profile: 'TEST-none' },
    ];
    for (const entry of made) ledger.put(entry);
    for (const label of PEOPLE) writeFileSync(join(folder, `${label}.person.json`), '{}');
    const held = { projects: new Set([PROJECT]), people: new Set(PEOPLE.map(name)), sessions: new Map(PEOPLE.map((label) => [label, 2])), renewed: [] as string[], lines: [] as string[], bounds: new Set<number>(), kept: new Set<string>() };
    const due = { ...fails };
    const failing = (what: string): boolean => { const n = due[what] ?? 0; due[what] = n - 1; return n > 0; };
    const problem = (code: string, status = 1) => ({ status, stderr: '', stdout: JSON.stringify({ code }) });
    const printed = (value: unknown) => ({ status: 0, stderr: '', stdout: value === null ? '' : JSON.stringify(value) });
    const { at, clock } = turning();
    const installed = bare({
        clock,
        async gb(argv, { env, ms }) {
            held.bounds.add(ms);
            const line = argv.filter((word) => word !== '--admin' && word !== '--no-keep').join(' ');
            const who = /\/([a-z]+)\.(person\.json|closing\.session)$/.exec(env[PERSON_FILE] ?? env.GB_CREDENTIALS ?? '')?.[1] as typeof PEOPLE[number];
            held.lines.push(`${who}: ${line.replace(/ --out .*/, '')}`);
            if (line.startsWith('projects create')) return line.endsWith('--idempotency-key TEST-key') && !failing('creation') ? printed(projectOf(PROJECT)) : problem('invalid_request', 2);
            if (line.startsWith('projects delete')) {
                if (who !== 'owner') return problem('not_the_owner', 4);
                if (failing('project')) return problem('unavailable', 75);
                return held.projects.delete(String(argv.at(-1))) ? printed(null) : problem('project_not_found', 5);
            }
            if (line === 'projects list' && failing('list')) return { status: 70, stderr: 'TEST', stdout: '' };
            if (line === 'projects list') return printed({ data: [...held.projects].map(projectOf), nextCursor: null });
            if (line.startsWith('auth login --close-compromise')) {
                if (failing(`${who}'s sessions`)) return problem('unavailable', 75);
                const out = String(argv.at(-1));
                if (existsSync(out)) return problem('file_exists', 2);
                writeFileSync(out, 'TEST');
                held.sessions.set(who, 1);
                return printed(signedInAt('/TEST', { closure: failing(`${who}'s closure`) ? 'provider_not_ended' : 'complete' }));
            }
            if (line === 'auth logout' && failing(`${who}'s logout`)) return problem('unavailable', 75);
            if (line === 'auth logout') { held.sessions.set(who, 0); return printed(null); }
            throw new Error(`the lesson knows no line ${line}`);
        },
        issuer: {
            async found(username) { if (failing('issuer')) throw new Error('the issuer did not answer'); return held.people.has(username) ? 'TEST-subject' : null; },
            async remove(username) { if (failing(username)) throw new Error(`removing ${username}: the issuer answered 503`); held.people.delete(username); },
            async renewed(label, username, file) { held.renewed.push(username); writeFileSync(file, '{}'); return { label, username, subject: 'TEST-subject', file }; },
        },
        keychain: {
            async gone(path) {
                if (!existsSync(path)) throw new Error('no such keychain');
                if (failing('keychain')) return false;
                rmSync(path, { force: true });
                return true;
            },
            session: async (path, profile) => (path === null && held.kept.has(profile) ? {} as Credential : null),
        },
    });
    const cli = new CliDoor(installed, new Halt(), new Reached(), folder, {});
    /** The run's clean-up, and one of its own after it, in a folder of its own. */
    const again = () => { const own = join(root, `${WORK_PREFIX}again`); mkdirSync(own); return cleanUp({ ledger, installed, cli, folder: own }); };
    return { root, folder, ledger, held, at, name, keychain, again, cleaned: () => cleanUp({ ledger, installed, cli, folder }) };
}

test('everything the ledger holds goes, each read back, in an order in which each can: the project by its owner, each session of a person before her, the folder last', async (t) => {
    const { cleaned, held, ledger, folder, root } = left(t);
    const { checks, left: stays } = await cleaned();
    assert.deepEqual([checks.filter((c) => !c.ok || c.seen !== ''), stays, ledger.left], [[], [], []]);
    assert.equal(checks.length, 1 + 2 * PEOPLE.length + 1 + 1);
    assert.deepEqual([held.renewed, [...held.bounds]], [[], [120_000]], 'each person signs in by her file, and no command is waited for past its bound');
    assert.deepEqual([held.projects.size, held.people.size, [...held.sessions.values()], existsSync(folder)], [0, 0, [0, 0, 0], false]);
    assert.deepEqual(held.lines.slice(0, 2), [`owner: projects delete --project-id ${PROJECT}`, 'owner: projects list']);
    assert.deepEqual(Ledger.read(join(root, 'ledger.json')).left, [], 'and the file says so');
});

test('a removal that fails is tried again, and holds once it comes', async (t) => {
    const { cleaned, at } = left(t, { project: TRIES - 2, list: 1, "member's sessions": 1, 'rehearsal-r1-outsider': 2, keychain: 1, "owner's closure": 1, "outsider's logout": 1 });
    const { checks, left: stays } = await cleaned();
    assert.deepEqual([checks.filter((c) => !c.ok), stays], [[], []]);
    assert.equal(at.ms, (TRIES - 1 + 1 + 2 + 1 + 1 + 1) * 15_000);
});

test('one removal that never comes stops no other, and what stays is named with how to remove it, in the ledger too', async (t) => {
    const always = 99;
    for (const [fails, stayed, how] of [
        [{ project: always }, ['project TEST r1', 'person rehearsal-r1-owner'], /delete the project prj_000000000000000000000001 as its owner/],
        [{ 'rehearsal-r1-member': always }, ['person rehearsal-r1-member'], /sign in as rehearsal-r1-member with gb auth login --close-compromise/], [{ keychain: always }, ['keychain'], /security delete-keychain/],
    ] as const) {
        const { cleaned, held, ledger, root, folder, at } = left(t, fails);
        const { checks, left: stays } = await cleaned();
        assert.equal(at.ms, (TRIES - 1) * 15_000, 'tried as often as any, and waited for no more after the last');
        assert.deepEqual(stays.map((line) => line.split(':')[0]?.replace(/ \/.*/, '')), stayed);
        assert.match(stays[0] as string, how);
        assert.deepEqual(Ledger.read(join(root, 'ledger.json')).left, ledger.left);
        assert.ok(checks.some((c) => !c.ok && c.seen !== ''));
        assert.deepEqual([[...held.sessions.values()], existsSync(folder), held.people.size], [[0, 0, 0], false, stayed.some((s) => s.startsWith('person')) ? 1 : 0], JSON.stringify(fails));
    }
    const redOf = async (fails: Readonly<Record<string, number>>, entries?: (folder: string) => readonly Entry[]) => (await left(t, fails, entries).cleaned()).checks.filter((c) => !c.ok).map((c) => [c.what.split(',')[0], c.seen]);
    const [kept, member, outsider] = PEOPLE.map((label) => [`the ${label}`, `rehearsal-r1-${label}`]);
    assert.deepEqual(await redOf({ "owner's sessions": always, "member's closure": always, "outsider's logout": always }), [
        ["every session of the owner's", 'unavailable'], kept, ["every session of the member's", 'the closure is provider_not_ended'], member, ["every session of the outsider's", 'unavailable'], outsider,
    ]);
    assert.deepEqual(await redOf({ project: always }), [['the project TEST r1', 'unavailable'], kept]);
    assert.deepEqual(await redOf({ list: always }), [['the project TEST r1', 'exit 70'], kept], 'a list refused shows no project gone');
    assert.deepEqual(await redOf({ creation: always }, (at) => [{ kind: 'project', name: 'TEST r1', key: 'TEST-key' }, { kind: 'person', name: 'rehearsal-r1-owner', label: 'owner', file: join(at, 'owner.person.json') }]),
        [['the project TEST r1', 'its id could not be read again'], kept]);
    const standing = left(t);
    standing.held.projects.delete = () => true;
    assert.deepEqual((await standing.cleaned()).checks.filter((c) => !c.ok)[0]?.seen, 'it is still listed', 'a deletion answered as done is read back');
    const unreachable = left(t, { issuer: always, project: always });
    assert.equal((await unreachable.cleaned()).left.length, 4, 'an issuer that does not answer is no person gone');
});

test('a person whose sessions did not end stays, at the issuer and in the ledger, and is named; the next clean-up signs her in again, ends them, and removes her', async (t) => {
    const { cleaned, again, held, name, ledger } = left(t, { "member's sessions": TRIES, "outsider's closure": TRIES });
    const { checks, left: stays } = await cleaned();
    const [, member, outsider] = PEOPLE.map(name);
    assert.deepEqual([[...held.people], held.sessions.get('member'), stays.map((line) => line.split(':')[0])], [[member, outsider], 2, [`person ${member}`, `person ${outsider}`]]);
    assert.deepEqual(checks.filter((c) => !c.ok && c.what.includes('kept')).map((c) => c.what), ['member', 'outsider'].map((label) => `the ${label}, kept at the issuer while a session of hers may be open`));
    const next = await again();
    assert.deepEqual([next.checks.filter((c) => !c.ok), next.left, ledger.left, [...held.sessions.values()], held.people.size, held.renewed], [[], [], [], [0, 0, 0], 0, [member, outsider]]);
});

test("a session the system's own keychain keeps, where it made the run none of its own, is read there and named until its owner took it out", async (t) => {
    const entry: Entry = { kind: 'keychain', name: '/TEST/none.keychain', profile: 'TEST-kept' };
    const { cleaned, again, held, ledger } = left(t, {}, () => [entry]);
    held.kept.add('TEST-kept');
    const { checks, left: stays } = await cleaned();
    assert.deepEqual([checks.map((c) => c.seen), ledger.left], [["the system's own still keeps the session"], [entry]]);
    assert.deepEqual(stays, ["keychain /TEST/none.keychain: security delete-keychain /TEST/none.keychain; where there is no such file, remove the item of the service genesysbrain and the account TEST-kept/session from the system's keychain"]);
    held.kept.clear();
    assert.deepEqual([(await again()).checks.map((c) => c.ok), ledger.left], [[true], []]);
});

test('a project whose creation was answered by nothing is found by the key it was created under; a person whose file is gone signs in under a new password', async (t) => {
    const { cleaned, held, folder } = left(t, {}, (at) => [
        { kind: 'project', name: 'TEST r1', key: 'TEST-key' }, ...PEOPLE.map((label): Entry => ({ kind: 'person', name: `rehearsal-r1-${label}`, label, file: join(at, 'gone', `${label}.person.json`) })),
    ]);
    assert.deepEqual((await cleaned()).left, []);
    assert.deepEqual([held.projects.size, held.renewed, held.lines[0]], [0, PEOPLE.map((label) => `rehearsal-r1-${label}`), 'owner: projects create TEST r1 --idempotency-key TEST-key']);
    assert.equal(existsSync(folder), true, 'a folder the ledger does not name stays');
});

test('a person the issuer has no more, and a project already gone, are no failure; a project with no owner to sign in as is one', async (t) => {
    const gone = left(t);
    gone.held.people.clear();
    gone.held.projects.clear();
    rmSync(gone.keychain);
    const { checks, left: stays } = await gone.cleaned();
    assert.deepEqual([checks.filter((c) => !c.ok), stays], [[], []]);
    assert.deepEqual(gone.held.lines.filter((line) => line.includes('auth')), [], 'no one signs in as someone gone');
    const orphan = left(t, {}, () => [{ kind: 'project', name: 'TEST r1', key: 'TEST-key', id: PROJECT }]);
    const after = await orphan.cleaned();
    assert.deepEqual([after.checks.map((c) => c.seen), after.left.length], [['its owner is no more at the issuer'], 1]);
});

test("only a folder of a run's is removed, and one that cannot be is named", (t) => {
    const root = mkdtempSync(join(tmpdir(), 'rehearsal-ledger-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const ledger = Ledger.begun(join(root, 'ledger.json'), 'r1');
    const other = join(root, 'other');
    const own = join(root, `${WORK_PREFIX}r1`);
    for (const path of [other, own]) { mkdirSync(path); ledger.put({ kind: 'folder', name: path }); }
    assert.deepEqual(foldersGone(ledger).map((c) => [c.ok, c.seen]), [[false, 'it is no folder of a run'], [true, '']]);
    assert.deepEqual([existsSync(other), existsSync(own), leftOf(ledger).length], [true, false, 1]);
    const held = join(own, 'held');
    mkdirSync(held, { recursive: true });
    writeFileSync(join(held, 'TEST'), '');
    chmodSync(held, 0o500);
    ledger.put({ kind: 'folder', name: own });
    ledger.put({ kind: 'folder', name: join(root, `${WORK_PREFIX}none`) });
    const gone = foldersGone(ledger);
    chmodSync(held, 0o700);
    assert.deepEqual(gone.map((c) => [c.ok, c.seen.replace(/^E[A-Z]+$/, "the system's code")]), [[false, 'it is no folder of a run'], [false, "the system's code"], [true, '']], 'one the system keeps, and one already gone');
});

test('what stays is named with how to remove it by hand, each kind in its own words, in the order it can be', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'rehearsal-ledger-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const ledger = Ledger.begun(join(root, 'ledger.json'), 'r1');
    const entries: readonly Entry[] = [{ kind: 'folder', name: 'one' }, { kind: 'keychain', name: 'one', profile: 'TEST' }, { kind: 'person', name: 'one', label: 'owner', file: '/TEST' }, { kind: 'project', name: 'one', key: 'k' }, { kind: 'project', name: 'two', key: 'k', id: PROJECT }];
    for (const entry of entries) ledger.put(entry);
    assert.deepEqual(leftOf(ledger), [
        'project one: delete the project named one as its owner', `project two: delete the project ${PROJECT} as its owner`,
        'person one: sign in as one with gb auth login --close-compromise, which ends every session of hers, then remove that user at the issuer',
        "keychain one: security delete-keychain one; where there is no such file, remove the item of the service genesysbrain and the account TEST/session from the system's keychain",
        'folder one: remove the folder one, which holds credentials',
    ], 'one name under four kinds is four things');
    ledger.gone('person', 'one');
    assert.deepEqual(ledger.left, entries.filter((e) => e.kind !== 'person'));
});

test('the ledger is its user\'s alone, an entry put again in its place, and a file of another form is none', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'rehearsal-ledger-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const path = join(root, 'ledger.json');
    const ledger = Ledger.begun(path, 'r1');
    assert.deepEqual([Ledger.read(path).run, Ledger.read(path).left], ['r1', []], 'there before anything is made');
    ledger.put({ kind: 'project', name: 'one', key: 'k' });
    ledger.put({ kind: 'keychain', name: '/TEST', profile: 'TEST' });
    ledger.put({ kind: 'project', name: 'one', key: 'k', id: PROJECT });
    assert.deepEqual(ledger.left, [{ kind: 'project', name: 'one', key: 'k', id: PROJECT }, { kind: 'keychain', name: '/TEST', profile: 'TEST' }]);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual([Ledger.read(path).run, Ledger.read(path).left], ['r1', ledger.left]);
    ledger.gone('project', 'one');
    const left = [{ kind: 'keychain', name: '/TEST', profile: 'TEST' }];
    assert.deepEqual(asJson(JSON.parse(readFileSync(path, 'utf8'))).left, left);
    mkdirSync(`${path}.next`);
    for (const change of [() => ledger.put({ kind: 'folder', name: '/TEST' }), () => ledger.gone('keychain', '/TEST')]) assert.throws(change, { code: 'EISDIR' });
    assert.deepEqual([ledger.left, Ledger.read(path).left], [left, left], 'what the file does not take, the ledger does not hold');
    rmSync(`${path}.next`, { recursive: true });
    for (const other of ['{}', '[]', '{"format":"gb-rehearsal-ledger/1","run":"r"}', '{"format":"gb-rehearsal-ledger/1","left":[]}', '{"format":"other","run":"r","left":[]}']) {
        writeFileSync(path, other);
        assert.throws(() => Ledger.read(path), /is no ledger/, other);
    }
});
