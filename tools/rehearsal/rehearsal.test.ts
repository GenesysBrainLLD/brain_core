// What a step acts with (rehearsal.ts): its commands in the run's project, on the credential named; its waits, which end at what they wait
// for, at their bound or at the run's halt; a list read to its end and no further; an answer it needs, or the step stopped by why; and a
// refusal's kind, counted as followed only where the refusal and what its next step says both held.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROBLEMS } from '../../packages/sdk/src/index.ts';
import type { Check } from './checks.ts';
import type { Json } from './contracts.ts';
import { ANSWER_MS } from './doors.ts';
import type { RehearsalSettings } from './environment.ts';
import { Waited, profileOf, type Own } from './rehearsal.ts';
import { acting } from './testing/acting.ts';
import { person } from './testing/bare.ts';

const PROJECT = 'prj_000000000000000000000001';

/** A `gb` that answers nothing, each line it was given kept with what it was given with. */
function lineKeeper() {
    const lines: Array<{ readonly line: string; readonly env: Readonly<Record<string, string>>; readonly stdin: string }> = [];
    return { lines, gb: async (argv: readonly string[], { env, stdin }: { readonly env: Readonly<Record<string, string>>; readonly stdin: string }) => { lines.push({ line: argv.join(' '), env, stdin }); return { status: 1, stdout: '', stderr: '' }; } };
}

test("a command runs in the run's project unless it names one or takes none, as the administrator, on a session or on a key", async (t) => {
    const { lines, gb } = lineKeeper();
    const { r, work } = acting(t, { ids: { project: PROJECT } }, { gb });
    await r.admin(person('owner'), ['spaces', 'create', 'one'], { stdin: 'TEST owner' });
    await r.as(person('member'), ['spaces', 'list'], { stdin: 'TEST member' });
    await r.key('reader', ['changes', '--project', 'prj_x'], { stdin: 'TEST reader' });
    await r.key('reader', ['records', 'list']);
    for (const argv of [['auth', 'status'], ['projects', 'list'], ['masker', 'certificates'], ['describe'], ['keys', 'list', '--project-id', 'prj_x']]) await r.as(person('member'), argv);
    assert.deepEqual(lines.map((l) => l.line), [`--admin --no-keep spaces create one --project ${PROJECT}`, `spaces list --project ${PROJECT}`, 'changes --project prj_x', `records list --project ${PROJECT}`, 'auth status', 'projects list', 'masker certificates', 'describe', 'keys list --project-id prj_x']);
    assert.deepEqual([lines[0]?.env.GENESYSBRAIN_REHEARSAL_PERSON, lines[1]?.env.GB_CREDENTIALS, lines[2]?.env.GB_CREDENTIALS], ['/TEST/owner.person.json', join(work, 'member.session'), join(work, 'reader.key')]);
    assert.deepEqual(lines.slice(0, 4).map((l) => l.stdin), ['TEST owner', 'TEST member', 'TEST reader', '']);
    assert.deepEqual(['HOME', 'TZ', 'BROWSER', 'NODE_EXTRA_CA_CERTS', 'PATH'].map((name) => lines[0]?.env[name]), [join(work, 'home'), 'UTC', '/b', '/ca.pem', process.env.PATH]);
    assert.equal(statSync(join(work, 'home')).mode & 0o777, 0o700, 'its home is there, the runner\'s alone');
    assert.equal(Object.keys(lines[0]?.env ?? {}).some((name) => name.startsWith('GENESYSBRAIN_REHEARSAL_ISSUER')), false, "nothing of the run's own settings goes to a command");
});

test("a command has the system's programs where the runner names none, and no authorities where the installation's names need none", async (t) => {
    const path = process.env.PATH;
    t.after(() => { process.env.PATH = path; });
    delete process.env.PATH;
    const { lines, gb } = lineKeeper();
    await acting(t, {}, { gb }, { caFile: null }).r.cli.gb(['describe']);
    assert.deepEqual([lines[0]?.env.PATH, 'NODE_EXTRA_CA_CERTS' in (lines[0]?.env ?? {})], ['/usr/bin:/bin', false]);
});

test("the CLI is given a profile of the installation, the default one unless the line says more of it", () => {
    const settings = { core: 'https://core.example.invalid', environment: 'dev', issuer: 'https://id.example.invalid/realms/r', appClient: 'app', anchorFile: '/a' } as RehearsalSettings;
    const given = '--endpoint https://core.example.invalid --environment dev --issuer https://id.example.invalid/realms/r --client-id app --anchor /a';
    assert.equal(profileOf(settings).join(' '), `profile add rehearsal ${given} --default`);
    assert.equal(profileOf(settings, 'kept', ['--keychain', '/k']).join(' '), `profile add kept ${given} --keychain /k`);
});

test('the run\'s two programs that answer by lines are ended, each whatever the other does, and one never started is not', async (t) => {
    const ended: string[] = [];
    const lines = (name: string) => () => ({ tell() {}, ask: async () => '{}', async close() { ended.push(name); throw new Error(`TEST ${name}`); } });
    const { r } = acting(t, {}, { python: lines('python'), mcp: lines('mcp') });
    await r.closed();
    assert.deepEqual(ended, []);
    assert.ok(r.python !== undefined && r.local !== undefined);
    await r.closed();
    assert.deepEqual(ended, ['python', 'mcp']);
});

test('a wait ends at what it waits for, says what ran out at its bound, and ends at once where the run is halted', async (t) => {
    const { r, at, halt } = acting(t);
    let asked = 0;
    assert.equal(await r.until('three', async () => { asked += 1; return asked === 3 ? 'there' : null; }, 60_000), 'there');
    assert.equal(at.ms, 6_000);
    await assert.rejects(r.until('nothing', async () => null, 9_000), (e: Error) => e instanceof Waited && e.message === 'waited 9 s for nothing');
    assert.equal(await r.awaited('nothing', async () => null, 9_000), null, 'a wait whose running out is an answer');
    await assert.rejects(r.awaited('a failure', async () => { throw new Error('TEST'); }, 9_000), /TEST/, 'every other failure is no answer');
    asked = 0;
    halt.stop('TEST stopped');
    await assert.rejects(r.until('more', async () => { asked += 1; return null; }, 9_000), /TEST stopped/);
    assert.equal(asked, 0);
});

test('a list is read a page after another to its last, its pages never read twice, and one that does not end is not whole', async (t) => {
    const { r } = acting(t);
    const list = (pages: Readonly<Record<string, Json>>) => { const read: Array<string | null> = []; return r.pages(async (cursor) => { read.push(cursor); return pages[cursor ?? 'first'] ?? {}; }).then((p) => ({ ...p, read })); };
    const whole = await list({ first: { data: [{ n: 1 }], nextCursor: 'a' }, a: { data: [{ n: 2 }], nextCursor: 'b' }, b: { data: [{ n: 3 }], nextCursor: null } });
    assert.deepEqual([whole.items, whole.whole, whole.read, whole.last.nextCursor], [[{ n: 1 }, { n: 2 }, { n: 3 }], true, [null, 'a', 'b'], null]);
    const round = await list({ first: { data: [], nextCursor: 'a' }, a: { data: [], nextCursor: 'a' } });
    assert.deepEqual([round.whole, round.read], [false, [null, 'a']], 'a cursor that comes back ends the reading');
    assert.equal((await list({ first: { data: [{ n: 1 }] } })).whole, false, 'a page that does not say it is the last');
    let n = 0;
    assert.equal((await r.pages(async () => { n += 1; return { data: [], nextCursor: String(n) }; })).whole, false, 'a list with no end');
});

test("a list of the CLI's is asked a page after another by its cursor, and one whose pages do not end stops the step", async (t) => {
    const lines: string[] = [];
    let last: string | null = null;
    const { r } = acting(t, { ids: { project: PROJECT } }, {
        gb: async (argv) => {
            lines.push(argv.join(' '));
            return { status: 0, stdout: JSON.stringify({ data: [{ subject: `TEST ${lines.length}`, addedBy: 'TEST', addedAt: '2026-12-17T10:00:00.000Z' }], nextCursor: argv.includes('--cursor') ? last : 'TEST-2' }), stderr: '' };
        },
    });
    const listed = () => r.listed(person('member'), ['members', 'list', '--space', 'spc_x'], 'the members');
    assert.deepEqual((await listed()).map((m) => m.subject), ['TEST 1', 'TEST 2']);
    assert.deepEqual(lines, [`members list --space spc_x --project ${PROJECT}`, `members list --space spc_x --cursor TEST-2 --project ${PROJECT}`]);
    last = 'TEST-2';
    await assert.rejects(listed(), { message: 'the members: its pages do not end' });
});

test('an answer a step needs is given, or the step stops by what was asked and the code it was refused with', async (t) => {
    const { r } = acting(t);
    assert.deepEqual(r.ok({ command: 'gb x', status: 0, stdout: '', stderr: '', json: { a: 1 } }, 'TEST'), { a: 1 });
    assert.throws(() => r.ok({ command: 'gb x', status: 5, stdout: '', stderr: 'said\nmore', json: { code: 'not_found', detail: 'none' } }, 'TEST'), { message: 'TEST: gb x ended with 5: not_found none' });
    assert.throws(() => r.ok({ command: null, status: 70, stdout: '', stderr: 'said\nmore', json: null }, 'TEST'), { message: 'TEST: gb ended with 70:  said' });
    assert.deepEqual(r.value({ value: { a: 1 }, refused: null }, 'TEST'), { a: 1 });
    assert.throws(() => r.value({ value: null, refused: { code: 'not_found' } }, 'TEST'), { message: 'TEST: refused, not_found' });
    assert.throws(() => r.value({ value: null, refused: { code: 'not_found', detail: 'none' } }, 'TEST'), { message: 'TEST: refused, not_found none' });
    for (const missing of [() => r.need('alpha'), () => r.document('en'), () => r.credential('owner'), () => r.owner, () => r.tagOf('TEST')]) assert.throws(missing, /the journey has no .* yet: a step before it did not make it/);
    await assert.rejects(r.hosted.rpc('tools/list', {}), /the journey has no host authorized yet/);
});

test("the host's bearer is sent while a call of it ends within its life, and is renewed before one that would not", async (t) => {
    const asked: string[] = [];
    const { r, at } = acting(t, { host: { resource: 'https://mcp.example.invalid/mcp', endpoint: 'https://core.example.invalid/oauth/token', token: 'TEST-the-first-bearer', refresh: 'TEST-the-first-refresh', endsAt: ANSWER_MS + 1_000 } }, {
        https: async (_what, url, request) => {
            asked.push(`${new URL(url).pathname} ${String(request.headers?.authorization ?? new URLSearchParams(request.body).get('refresh_token'))}`);
            return { status: 200, headers: {}, text: JSON.stringify(url.endsWith('/token') ? { access_token: 'TEST-the-second-bearer', token_type: 'Bearer', expires_in: 900, refresh_token: 'TEST-the-second-refresh' } : { jsonrpc: '2.0', id: 1, result: {} }) };
        },
    }, { edge: 'https://mcp.example.invalid', mcpClient: 'https://host.example.invalid/client.json' });
    await r.hosted.rpc('tools/list', {});
    at.ms = 1_000;
    await r.hosted.rpc('tools/list', {});
    assert.deepEqual(asked, ['/mcp Bearer TEST-the-first-bearer', '/oauth/token TEST-the-first-refresh', '/mcp Bearer TEST-the-second-bearer']);
    assert.deepEqual([r.made.host?.refresh, r.made.host?.endsAt], ['TEST-the-second-refresh', 901_000], 'and the next call is on the grant renewed');
});

test("a refusal's kind counts as followed only once its refusal and its next step both held, and a later case takes nothing from it", (t) => {
    const { r } = acting(t);
    const checks: Check[] = [];
    const { status, action, nextStep } = PROBLEMS.not_a_member;
    const problem = { code: 'not_a_member', status, action, nextStep };
    r.followed(checks, 'TEST', { ...problem, status: 404 }, 'not_a_member', 'done', { so: true });
    assert.deepEqual(r.made.refusals[action], { refused: false, followed: true });
    r.followed(checks, 'TEST', problem, 'not_a_member', 'done', { so: false });
    assert.deepEqual(r.made.refusals[action], { refused: true, followed: false });
    r.followed(checks, 'TEST', problem, 'not_a_member', 'done', { so: true });
    r.followed(checks, 'TEST', null, 'not_a_member', 'done', { so: false });
    assert.deepEqual(r.made.refusals[action], { refused: true, followed: true });
    assert.deepEqual(checks.map((c) => c.ok), [false, true, true, false, true, true, false, false]);
});

test("the run's files are its user's alone, and a command that writes a credential is given a path with no file there", (t) => {
    const { r, work } = acting(t);
    for (const path of [r.text('a.txt', 'TEST'), r.json('b', { a: 1 })]) assert.equal(statSync(path).mode & 0o777, 0o600);
    writeFileSync(join(work, 'old.key'), 'TEST');
    assert.deepEqual([r.out(r.keyFile('old')), r.out(r.keyFile('new'))], [join(work, 'old.key'), join(work, 'new.key')]);
    assert.equal(existsSync(r.keyFile('old')), false);
});

const [TAG, OTHER] = ['[PERSON_1a2b3c4d5e6f7a8b]', '[ORG_0000000000000000]'];

test('a write the installation took is kept by its document: where, by whom, in what words and at what version, its readings those of that version alone', (t) => {
    const { r } = acting(t, { ids: { app_writer: 'app_1' } });
    const read = { page: 1, passages: [], text: 'TEST', behind: [] };
    assert.deepEqual(r.wrote('alpha', { documentId: 'doc_1', version: 1, jobId: 'job_1', status: 'Accepted' }, { app: 'writer' }, 'TEST'), { documentId: 'doc_1', version: 1, jobId: 'job_1' });
    r.made.own.doc_1?.pages.push(read);
    const [common, hers] = [{ source: 'document', words: 'TEST', version: 1, replaces: null, pages: [], gone: false }, { app: null }];
    const first = { ...common, space: 'alpha', app: 'app_1', person: null };
    r.wrote('alpha', { documentId: 'doc_1', version: 1, jobId: 'job_2' }, { app: 'writer' }, 'TEST');
    assert.deepEqual(r.made.own, { doc_1: { ...first, pages: [read] } }, 'a page more of the same version');
    r.wrote('alpha', { documentId: 'doc_1', version: 2, jobId: 'job_3' }, { app: 'writer' }, 'TEST again');
    r.wrote('beta', { documentId: 'doc_2', version: 1, jobId: 'job_4' }, { app: null, source: 'said', replaces: 'doc_1' }, 'TEST too');
    r.wrote('kept', { documentId: 'doc_3', version: 1, jobId: 'job_5' }, { app: null, person: 'member' }, 'TEST');
    assert.deepEqual(r.made.own, {
        doc_1: { ...first, words: 'TEST again', version: 2 }, doc_2: { ...common, ...hers, space: 'beta', person: 'owner', source: 'said', words: 'TEST too', replaces: { document: 'doc_1', holds: true } },
        doc_3: { ...common, ...hers, space: 'kept', person: 'member' },
    });
    assert.deepEqual([r.writtenIn('alpha'), r.writtenIn('gamma'), r.standing.map(([id]) => id)], [['doc_1'], [], ['doc_1', 'doc_2']]);
    (r.made.own.doc_1 as Own).gone = true;
    assert.deepEqual([r.writtenIn('alpha'), r.standing.map(([id]) => id)], [['doc_1'], ['doc_2']], 'one deleted was written all the same, and stands no more');
    assert.throws(() => r.wrote('alpha', {}, { app: 'reader' }, 'TEST'), /the journey has no app_reader yet/);
});

test('a tag is known by every writing a page of the run\'s was read with it in the place of, the first read first, and the mark of an erased name by none', (t) => {
    const { r } = acting(t);
    const read = (behind: ReadonlyArray<readonly [string, string]>): Own => ({
        space: 'alpha', app: null, person: 'owner', source: 'document', words: '', version: 1, replaces: null, pages: [{ page: 1, passages: [], text: '', behind: behind.map(([tag, writing]) => ({ tag, writing })) }], gone: false,
    });
    Object.assign(r.made.own, { doc_1: read([[TAG, 'Ada Lunt'], [OTHER, 'Lunt'], ['[REDACTED]', 'Halvard']]), doc_2: read([[TAG, 'Ada Lunt'], [TAG, 'A. Lunt']]) });
    assert.deepEqual([...r.known], [[TAG, ['Ada Lunt', 'A. Lunt']], [OTHER, ['Lunt']]]);
    assert.deepEqual([r.tagOf('A. Lunt'), r.tagOf('Lunt')], [TAG, OTHER]);
    assert.throws(() => r.tagOf('Halvard'), /the journey has no tag of Halvard yet/);
});
