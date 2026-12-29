// The Python SDK against the real server, on the clients' world (tools/clients/testing/world.ts): the core's composition, the masker's
// real server and the worker. A person's administrator session, minted by the exchange as the harness signs one in, makes a project, a
// Space, an app and an agent's key with the TypeScript SDK; the key and the PKCS#8 of the client key it is bound to go to an agent's
// script on the Python SDK (tools/clients/testing/sdkScenario.py) on its stdin, never as arguments. The script ingests sealed -- the
// masker's certificates verified with the anchor first --, through the harness's loopback, and reads the job back with ?fields=state;
// the test starts the worker and waits for the job's end; the script, run again, follows it there, then searches for rows, an answer and
// its reason, printing metadata alone; asked in clear, what it returned, beside the TypeScript SDK's.
// THE TEST SHARDS HAVE NO PYTHON: the test runs where GENESYSBRAIN_PYTHON names an interpreter with the anchor's
// environment (packages/anchor/python, `uv sync --frozen`), and is skipped, with that reason, where it does not; the workflow's
// python-sdk job runs it so (GENESYSBRAIN_CI_SHARD=python), and the summary is red unless it ran there, none of it skipped.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { GenesysBrainError, PROBLEMS, RELEASE, exportClientKey, generateClientKey, render, shownText, type ApiKeyCreated, type App, type Secret, type TagValue } from '../../packages/sdk/src/index.ts';
import { clientNamed } from '../../packages/surface/src/userAgent.ts';
import { installedByUv, pythonPackage } from '../release/packages.ts';
import { PYTHON_GUARD } from '../tests/pythonGuard.ts';
import { extractedVersion } from './testing/catalog.ts';
import { PYTHON, PYTHON_MISSING } from './testing/python.ts';
import { PERSON, REPO, clientsWorld, type ClientsWorld } from './testing/world.ts';
import { INJECTED, NAME, QUESTION, SUM, listLies, lyingCases, relayOf, type Honest, type ListPage } from './testing/lyingCore.ts';
import { LATER_JOBS, guideRuns, heldToTheirEnds } from './testing/guidePrograms.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { SharedRereads } from '../../packages/anchor/src/index.ts';
import { answerWritten, callWritten, chatWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import {
    NAMES as HISTORY_NAMES, ORG as HISTORY_ORG, PAGE as HISTORY_PAGE, TURNS, heldClear, heldGone, heldMasked, heldShut, historyRelease, historyScript, type Message as HistoryMessage,
} from './testing/historyTurns.ts';

const SCRIPT = join(REPO, 'tools', 'clients', 'testing', 'sdkScenario.py');
/** The tests' guard in Python, which the script runs through: it stays on the machine, as the core's harness on the loopback is. */
const GUARD = join(REPO, PYTHON_GUARD);
const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;
const CONTENT = 'Met Orsolya Thrennick in Kelderwick about the TEST engine.';
/** The model of this world: the double's reading of the name, everywhere. */
const NAMES = { names: [{ surface: 'Orsolya Thrennick', category: 'person' as const }] };

type Run = { readonly status: number | null; readonly stdout: string; readonly stderr: string };

/** A number as its exact decimal: an integer's every digit, another's shortest text. */
const exact = (n: number): string => (Number.isInteger(n) ? BigInt(n).toString() : String(n));

/** A JSON text with each number as its exact decimal, its digits as written where it is an integer's: what a reader gave, to the digit. */
const exactly = (text: string): unknown => JSON.parse(text, (_name: string, value: unknown, context?: { readonly source?: string }) =>
    (typeof value !== 'number' ? value : /^-?[0-9]+$/u.test(context?.source ?? '') ? BigInt(context?.source ?? '0').toString() : exact(value)));

/** A value with each number as its exact decimal (exact). */
const exactOf = (value: unknown): unknown => JSON.parse(JSON.stringify(value), (_name: string, held: unknown) => (typeof held === 'number' ? exact(held) : held));

/**
 * The script run once with `python -I -B` through the tests' guard in Python (tools/tests/confinement.py), its settings on its stdin, the
 * run's environment kept but a proxy's; killed at the test's end if it is still running.
 */
function script(t: TestContext, settings: Readonly<Record<string, unknown>>): Promise<Run> {
    return new Promise((resolve, reject) => {
        const child = spawn(PYTHON, ['-I', '-B', GUARD, SCRIPT], { env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'] });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }));
        t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
        child.stdin.end(JSON.stringify(settings));
    });
}

test('@lesson the Python SDK ingests sealed against the real server, reads its job with ?fields=state and follows it to its end, then finds the page by a question sealed in its Space, the rows masked; asked for an answer and its reason, the reply whole, its answer member beside the rows, an answer beyond the memory false as stated on no row; printing no secret', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: NAMES });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    // An issue, not a dry run: its answer is the app, and the key's.
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agentKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId], clientKey: agentKey }) as ApiKeyCreated;
    assert.equal(issued.clientKeyThumbprint, agentKey.thumbprint, 'the key bound to the agent\'s client key');
    const apiKey = (issued.apiKey as unknown as Secret).reveal();
    const clientKey = await exportClientKey(agentKey);
    const settings = {
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey, clientKey, projectId, spaceId,
    };
    const leaks = (run: Run) => {
        const printed = run.stdout + run.stderr;
        assert.doesNotMatch(printed, SECRET_FORMS);
        for (const secret of [apiKey, clientKey, clientKey.slice(0, 40), bearer, CONTENT]) assert.ok(!printed.includes(secret), 'a secret, or the content, printed');
    };

    const ingested = await script(t, { ...settings, step: 'ingest', content: CONTENT });
    assert.equal(ingested.status, 0, ingested.stdout + ingested.stderr);
    leaks(ingested);
    const first = JSON.parse(ingested.stdout) as { accepted: { status: string; jobId: string; state: string; repeated: boolean }; job: unknown };
    assert.equal(first.accepted.status, 'Accepted', ingested.stdout);
    assert.match(first.accepted.jobId, /^job_[a-f0-9]{32}$/);
    assert.deepEqual([first.accepted.state, first.accepted.repeated], ['queued', false]);
    assert.deepEqual(first.job, { jobId: first.accepted.jobId, state: 'queued' }, 'the job read with ?fields=state: its id and its state alone');
    // A job's fields off its closed list: refused by the Python SDK before any request, as the TypeScript SDK refuses them.
    const answeredBefore = world.h.answered.length;
    for (const [fields, code] of [['body', 'unknown_field'], ['state,,jobId', 'malformed_parameter']] as const) {
        const run = await script(t, { ...settings, step: 'call', calls: [['getJob', { job_id: first.accepted.jobId, fields }]] });
        const read = JSON.parse(run.stdout) as { refused?: { code?: string; issues?: unknown } };
        assert.deepEqual([read.refused?.code, read.refused?.issues], ['invalid_request', [{ in: 'query', name: 'fields', code }]], `${fields}: ${run.stdout}`);
    }
    assert.equal(world.h.answered.length, answeredBefore, 'no request');
    assert.ok(world.calls.mask >= 1, 'sealed, and opened by the masker\'s real server');

    // The Spaces the key may read, as listSpaces answers them: its one Space, by its id, its name and its project's release, none by default.
    const spaces = await script(t, { ...settings, step: 'spaces' });
    assert.equal(spaces.status, 0, spaces.stdout + spaces.stderr);
    assert.deepEqual(JSON.parse(spaces.stdout), { spaces: [{ spaceId, name: 'notes', release: { PERSON: 'forbidden', ORGANIZATION: 'forbidden', LOCATION: 'forbidden' } }] });

    // An end user the key mints, a name refused as one by its argument before any request and printed nowhere, and her request read by her.
    const identity = '0a0a0a0a0a0a0a0a';
    await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${identity}, 'name', 'PERSON', ${identity.repeat(4)})`;
    const names = ['tessa.coppervale', 'tessa.coppervale@example.com', '1250000'];
    const asked = await script(t, { ...settings, step: 'end user', identity, names });
    assert.equal(asked.status, 0, asked.stdout + asked.stderr);
    leaks(asked);
    assert.deepEqual(JSON.parse(asked.stdout), { minted: true, refused: names.map(() => ({ code: 'invalid_request', named: true, printed: false })), asked: 'open', read: ['erasure', 'open'] });

    const worker = await world.worker(t);
    await worker.ended(1);
    const followed = await script(t, { ...settings, step: 'follow', jobId: first.accepted.jobId });
    assert.equal(followed.status, 0, followed.stdout + followed.stderr);
    leaks(followed);
    const end = JSON.parse(followed.stdout) as { job: unknown; whole: { kind: string; state: string; attempts: number; outcome: { written?: number } } };
    assert.deepEqual(end.job, { jobId: first.accepted.jobId, state: 'succeeded' });
    assert.equal(end.whole.kind, 'ingest');
    assert.equal(end.whole.state, 'succeeded');
    assert.equal(typeof end.whole.outcome.written, 'number', followed.stdout);

    const searched = await script(t, { ...settings, step: 'search', question: 'Where did I meet Orsolya Thrennick?' });
    assert.equal(searched.status, 0, searched.stdout + searched.stderr);
    leaks(searched);
    const found = JSON.parse(searched.stdout) as { rows: number; members: string[]; masked: boolean[]; presentation: unknown };
    assert.ok(found.rows >= 1, searched.stdout);
    assert.deepEqual([found.members, found.masked[0], found.presentation], [['alsoSaid', 'app', 'day', 'dayIs', 'displaced', 'documentId', 'host', 'mine', 'order', 'source', 'speaker', 'text', 'version', 'writtenAt'], true, { requested: 'masked', effective: 'masked' }], searched.stdout);
    assert.equal(world.calls.question, 1, 'the question masked by the masker, once');
    // An answer and its reason: the reply whole, its answer member as the core wrote it, masked (@lesson: red with the member dropped by the SDK).
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(`${person} met me.`, [1])
        : answerWritten(`${person} met me.`, [1])) });
    const restsOn = [{ documentId: passage!.document_id, ordinal: passage!.ordinal }];
    for (const want of ['answer', 'reason'] as const) {
        const asked = await script(t, { ...settings, step: 'search', question: 'Where did I meet Orsolya Thrennick?', want });
        assert.equal(asked.status, 0, asked.stdout + asked.stderr);
        leaks(asked);
        const answered = JSON.parse(asked.stdout) as { replyMembers: string[]; answer?: unknown; rows: number };
        assert.deepEqual(answered.replyMembers, ['answer', 'data', 'partial', 'presentation'], `${want}: the reply whole`);
        assert.deepEqual(answered.answer, {
            want, stated: true, from: 'memory', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: want === 'reason', steps: want === 'answer' ? 0 : 2, restsOn, handles: [],
            textMasked: true,
        }, `${want}: ${asked.stdout}`);
        assert.ok(answered.rows >= 1, `${want}: the rows beside it`);
    }
    // The agent's answer, given before any read, goes back once: two steps, each the masker's completion as the direct answer is.
    assert.deepEqual([world.model.attempts.map((a) => a.purpose), world.calls.completion], [['answer', 'reason', 'reason'], 3]);
    // An answer beyond the memory, from what the model knows, her name in it the user's data: handed whole, false as stated, on no row.
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'knowledge')
        : answerWritten('From what I know, Orsolya Thrennick met you in Vienna; the memory does not hold it.', [], 'knowledge')) });
    const beyond = await script(t, { ...settings, step: 'search', question: 'Where did I meet Orsolya Thrennick?', want: 'reason' });
    assert.equal(beyond.status, 0, beyond.stdout + beyond.stderr);
    leaks(beyond);
    assert.deepEqual((JSON.parse(beyond.stdout) as { answer?: unknown }).answer,
        { want: 'reason', stated: false, from: 'knowledge', complete: false, partialReads: [], reasoned: true, steps: 10, restsOn: [], handles: [], textMasked: true }, beyond.stdout);
});

// @lesson -- red with the Python SDK sealing a read other than the search's as an ingest (packages/anchor/python/genesysbrain/client.py,
// _prepare): it holds that a tool's envelope binds the first Space its payload names, as the core requires before any call of the masker.
// @lesson -- red without the Python SDK holding replaces to its schema before it seals (genesysbrain/client.py, _SEALED_MEMBERS_HELD): a
// replacement of no form sealed and sent, the masker's refusal where the SDK's own is owed; red without replaces in its payload: none bound.
test('@lesson the Python SDK writes a memory that replaces another, bound, as its 202 says; a replacement of no form is its own invalid_request naming replaces, nothing sent', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: NAMES });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-replaces' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agentKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId], clientKey: agentKey }) as ApiKeyCreated;
    const settings = {
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(),
        apiKey: (issued.apiKey as unknown as Secret).reveal(), clientKey: await exportClientKey(agentKey), projectId, spaceId,
    };
    const ingested = async (inputs: Readonly<Record<string, unknown>>) => {
        const run = await script(t, { ...settings, step: 'call', calls: [['ingestMemory', { space_id: spaceId, ...inputs }]] });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return JSON.parse(run.stdout) as { results?: Array<{ status: string; documentId?: string; replacement?: string }>; refused?: { code: string; detail?: string } };
    };
    const worker = await world.worker(t);
    const first = (await ingested({ content: 'TEST The Harnby weir closes in May.' })).results![0]!;
    await worker.ended(3);
    const replacing = await ingested({ content: 'TEST The Harnby weir closes in June.', replaces: { document: first.documentId, because: 'changed' } });
    assert.deepEqual([replacing.results?.[0]?.status, replacing.results?.[0]?.replacement], ['Accepted', 'bound'], JSON.stringify(replacing));
    const answered = world.h.answered.length;
    const off = await ingested({ content: 'TEST The Harnby lock opens.', replaces: { document: 'Coppervale', because: 'changed' } });
    assert.ok(off.refused?.code === 'invalid_request' && String(off.refused.detail).includes('replaces') && !JSON.stringify(off).includes('Coppervale'), JSON.stringify(off));
    assert.equal(world.h.answered.length, answered, 'nothing sent');
});

// @lesson -- red with the Python sealer writing no selector of the payload's type (genesysbrain/client.py, _selector_of): the core reads
// no version, and the masker refuses the payload, selector_mismatch; or no copies of its tags (_copies_of): copies_mismatch.
test('@lesson the Python SDK writes records of a declared type by its id and version, its selector sealed from its payload\'s type, as the TypeScript SDK does; a record of another kind refused by its path', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: NAMES });
    // The records' day is the database's: the core's clock, which stands at the suite's, brought to it, or their unit is of a day to come.
    world.h.clock.advance(Date.now() - world.h.clock.now());
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-typed' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'survey' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agentKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId], clientKey: agentKey }) as ApiKeyCreated;
    const declared = await admin.declareType({
        projectId, name: 'survey_item', description: 'An item of a survey and whether it is still open.', unitKey: ['berth'], subject: [['berth']], succession: 'state',
        fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }, { name: 'status', type: 'string', description: 'open or closed.', required: true }],
    } as never) as { typeId: string };
    const settings = {
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(),
        apiKey: (issued.apiKey as unknown as Secret).reveal(), clientKey: await exportClientKey(agentKey), projectId, spaceId,
    };
    const ingested = async (records: unknown) => {
        const run = await script(t, { ...settings, step: 'call', calls: [['ingestMemory', { space_id: spaceId, type: { id: declared.typeId, version: 1 }, records }]] });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return JSON.parse(run.stdout) as { results?: Array<{ status: string; jobId?: string }>; refused?: { code: string; issues?: unknown } };
    };
    const worker = await world.worker(t);
    const written = await ingested([{ berth: 'Berth 3', status: `kept open by ${NAMES.names[0]!.surface}` }]);
    assert.equal(written.results?.[0]?.status, 'Accepted', JSON.stringify(written));
    await worker.ended(3);
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE type_id = ${declared.typeId}`;
    assert.equal(n, 1, 'its record, of the declared version');
    // Its type's records and its unit's history read in clear, as the TypeScript SDK reads them: the tag in its row, its value beside.
    const ts = world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey: agentKey } as never);
    type Read = { readonly data: { readonly rows: Array<{ readonly front: { readonly status: Array<{ readonly said_by: Array<{ readonly id: [string, string] }> }> } }>; readonly values?: Array<{ readonly value?: string }> } };
    const inClear = async (operation: string, call: Record<string, unknown>) => {
        const run = await script(t, { ...settings, step: 'call', calls: [[operation, { spaces: [spaceId], consent: CLEAR, ...call }]] });
        const read = (JSON.parse(run.stdout) as { results?: unknown[] }).results?.[0] as Read;
        assert.deepEqual(read?.data.values?.map((v) => v.value), [NAMES.names[0]!.surface], run.stdout + run.stderr);
        return read;
    };
    const records = await inClear('toolRecords', { type: 'survey_item' });
    assert.deepEqual(records, await ts.toolRecords({ projectId, spaces: [spaceId], consent: CLEAR, type: 'survey_item' }));
    const record = records.data.rows[0]!.front.status[0]!.said_by[0]!.id;
    assert.deepEqual(await inClear('toolUnitHistory', { record }), await ts.toolUnitHistory({ projectId, spaces: [spaceId], consent: CLEAR, record }));
    const refused = await ingested([{ berth: 'Berth 4', status: 4 }]);
    assert.equal(refused.refused?.code, 'records_invalid', JSON.stringify(refused));
    // A value holding a tag of the grammar, of nothing the agent reads: declared in the header as the TypeScript SDK declares it (no
    // copies_mismatch), and refused as a tag its writer reads in clear nowhere, by its path.
    const copied = await ingested([{ berth: 'Berth 5', status: `[AMOUNT_${'e'.repeat(16)}_1]` }]);
    assert.deepEqual([copied.refused?.code, copied.refused?.issues], ['tag_not_readable', [{ path: '/records/0/status', code: 'copied_tag' }]], JSON.stringify(copied));
});

test('the Python SDK says each refusal\'s step, its code\'s, of a typed write -- records_invalid, type_not_declared, type_closed -- and of a declaration -- type_name_taken, incompatible_version --, as the TypeScript SDK does', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: NAMES });
    const personKey = await generateClientKey({ extractable: true });
    const { bearer } = await world.h.signIn(PERSON, { use: 'admin', key: personKey });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: personKey, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-steps' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'survey' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agentKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest'], spaces: [spaceId], clientKey: agentKey }) as ApiKeyCreated;
    const fields = [{ name: 'berth', type: 'string', description: 'The berth.', required: true }, { name: 'status', type: 'string', description: 'open or closed.', required: true }];
    const contract = { description: 'An item of a survey and whether it is still open.', unit_key: ['berth'], subject: [['berth']], succession: 'state', fields };
    const { unit_key: unitKey, ...common } = contract;
    const declared = await admin.declareType({ projectId, name: 'survey_item', ...common, unitKey } as never) as { typeId: string };
    const extracted = await extractedVersion(world, projectId, fields);
    const at = { endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), projectId, spaceId };
    const agent = { ...at, apiKey: (issued.apiKey as unknown as Secret).reveal(), clientKey: await exportClientKey(agentKey) };
    const person = { ...at, session: { bearer, clientKey: await exportClientKey(personKey), use: 'admin' } };
    const refusedBy = async (settings: Record<string, unknown>, call: [string, Record<string, unknown>]) => {
        const run = await script(t, { ...settings, step: 'call', calls: [call] });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return (JSON.parse(run.stdout) as { refused?: { code?: string; nextStep?: string } }).refused;
    };
    const write = (type: { readonly id: string; readonly version: number }, records: unknown): [string, Record<string, unknown>] => ['ingestMemory', { space_id: spaceId, type, records }];
    const refused: Array<[string, { code?: string; nextStep?: string } | undefined]> = [
        ['type_name_taken', await refusedBy(person, ['declareType', { name: 'survey_item', ...contract, description: 'TEST another item of a survey.' }])],
        ['incompatible_version', await refusedBy(person, ['declareType', {
            type_id: declared.typeId, ...contract, fields: [...fields, { name: 'depth', type: 'number', description: 'The depth surveyed.', required: true }] }])],
        ['records_invalid', await refusedBy(agent, write({ id: declared.typeId, version: 1 }, [{ berth: 'Berth 4', status: 4 }]))],
        ['type_not_declared', await refusedBy(agent, write(extracted, [{ berth: 'Berth 4', status: 'open' }]))],
    ];
    await admin.closeType({ projectId, typeId: declared.typeId, version: 1, state: 'closed' } as never);
    refused.push(['type_closed', await refusedBy(agent, write({ id: declared.typeId, version: 1 }, [{ berth: 'Berth 6', status: 'open' }]))]);
    for (const [code, problem] of refused) assert.deepEqual([problem?.code, problem?.nextStep], [code, PROBLEMS[code]!.nextStep], `${code}: ${JSON.stringify(problem)}`);
});

test('@lesson the Python SDK calls the opened tools sealed: an identity by a name in clear, the reply masked and opened under the call\'s reply key, a page read by the passage it names, a refusal of the tool by name in its data; printing no secret and no name', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: NAMES });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-tools' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agentKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId], clientKey: agentKey }) as ApiKeyCreated;
    const apiKey = (issued.apiKey as unknown as Secret).reveal();
    const worker = await world.worker(t);
    await world.sdk({ kind: 'apiKey', bearer: apiKey, clientKey: agentKey }).ingestMemory({ projectId, spaceId, content: CONTENT });
    await worker.ended(3); // The write's three stages: the last writes the catalog's types, and the script asks for one.
    const clientKey = await exportClientKey(agentKey);
    const settings = {
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey, clientKey, projectId, spaceId,
    };
    const run = await script(t, { ...settings, step: 'tool', name: 'Orsolya Thrennick' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const printed = run.stdout + run.stderr;
    assert.doesNotMatch(printed, SECRET_FORMS);
    for (const secret of [apiKey, clientKey.slice(0, 40), 'Orsolya', 'Thrennick']) assert.ok(!printed.includes(secret), 'a secret, or the name, printed');
    assert.deepEqual(JSON.parse(run.stdout), {
        tagMasked: true, found: true, presentation: { requested: 'masked', effective: 'masked' }, replyMembers: ['data', 'presentation'], pageMasked: [true],
        refused: { error: '"cursor" takes the value a reply gave as "next_cursor", as it gave it' },
    });
    assert.equal(world.calls.tool, 4, 'each call opened by the masker');
});

/** A key the administrator issues the agent's app for `operations` on the Space, bound to a client key of its own: its secret and that key's PKCS#8. */
async function agentKey(admin: ReturnType<ClientsWorld['sdk']>, projectId: string, appId: string, spaceId: string) {
    const clientKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId], clientKey }) as ApiKeyCreated;
    return { keyId: issued.keyId, apiKey: (issued.apiKey as unknown as Secret).reveal(), clientKey, pkcs8: await exportClientKey(clientKey) };
}

const CLEAR = { mode: 'clear' } as const;
const LONG = `Orsolya ${'Thrennick-Vandermeulen '.repeat(3)}Kelderwick`;

// @lesson -- red with the Python SDK refusing a conversation's envelope or sealing it otherwise than the TypeScript SDK (packages/anchor/python/
// genesysbrain/client.py, _conversation_of; genesysbrain_client/rendering.py, readHistory's places): a turn or a history not sent, a page
// read again from its start, or its values given otherwise than the TypeScript SDK gives them on the same world.
test('@lesson the Python SDK chats and reads a conversation again as the TypeScript SDK does, on one world: a conversation it creates, four turns it seals under it -- an answer, a computation, a marked turn its release answers that asks to remember, a marked turn whose agent\'s step remembers --; its history masked page by page, then in clear each value beside its tag, the computed one, both released answers opened and what each kept, the same as the TypeScript SDK reads it; the levels shut, presented masked; its page deleted, every answer resting on it retired; another app reads it as none; a conversation of its own and its turn deleted; a key that lost its Space none of it', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: HISTORY_NAMES, release: historyRelease() });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-chat' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    await releaseNames(world.h.scratch, projectId);
    const keyOf = async (name: string) => {
        const { appId } = await admin.createApp({ projectId, name, kind: 'agent' }) as App;
        const clientKey = await generateClientKey({ extractable: true });
        const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search', 'chat', 'history'], spaces: [spaceId], clientKey }) as ApiKeyCreated;
        return { keyId: issued.keyId, apiKey: (issued.apiKey as unknown as Secret).reveal(), clientKey, pkcs8: await exportClientKey(clientKey) };
    };
    const [agent, other] = [await keyOf('TEST-python-agent'), await keyOf('TEST-python-other')];
    const ts = world.sdk({ kind: 'apiKey', bearer: agent.apiKey, clientKey: agent.clientKey });
    const worker = await world.worker(t);
    await ts.ingestMemory({ projectId, spaceId, content: HISTORY_PAGE });
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    const tags = { person: tag('PERSON'), org: tag('ORGANIZATION'), amount: tag('AMOUNT') };
    world.model.script = historyScript(tags);
    const settingsOf = (who: typeof agent) => ({
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey: who.apiKey, clientKey: who.pkcs8, projectId, spaceId,
    });
    type Printed = { results?: Array<Record<string, unknown>>; items?: HistoryMessage[]; refused?: { code: string } };
    const run = async (who: typeof agent, settings: Readonly<Record<string, unknown>>): Promise<Printed> => {
        const ran = await script(t, { ...settingsOf(who), ...settings });
        assert.equal(ran.status, 0, ran.stdout + ran.stderr);
        assert.ok(!(ran.stdout + ran.stderr).includes(who.apiKey), 'a secret printed');
        return JSON.parse(ran.stdout) as Printed;
    };
    // The feed through the Python SDK, as its agent follows its Space: its write's change from the start, then nothing more on from its cursor.
    type Followed = { readonly items: ReadonlyArray<{ readonly documentId: string }>; readonly cursor: string; readonly fromStart: boolean };
    const followed = (await run(agent, { step: 'call', calls: [['readChanges', { spaces: [spaceId] }]] })).results?.[0] as unknown as Followed;
    assert.deepEqual([followed.items.map((item) => item.documentId), followed.fromStart], [[passage!.document_id], true], 'the Python SDK follows its Space');
    const followedOn = (await run(agent, { step: 'call', calls: [['readChanges', { spaces: [spaceId], cursor: followed.cursor }]] })).results?.[0] as unknown as Followed;
    assert.deepEqual([followedOn.items, followedOn.fromStart], [[], false], 'on from its cursor');
    // Its page read in clear through the Python SDK: each tag once beside its value, the same as the TypeScript SDK gives it.
    const asked = { spaces: [spaceId], doc: passage!.document_id, page: 1, consent: CLEAR };
    const pageRead = (await run(agent, { step: 'call', calls: [['toolRead', asked]] })).results?.[0] as unknown as { data: { values?: Array<{ tag: string; value?: string }> } };
    assert.deepEqual(pageRead, await ts.toolRead({ projectId, ...asked }), 'a page in clear, as the TypeScript SDK reads it');
    assert.equal(pageRead.data.values?.find((v) => v.tag === tags.org)?.value, HISTORY_ORG, JSON.stringify(pageRead));
    const made = await run(agent, { step: 'call', calls: [['createConversation', { space_id: spaceId }]] });
    const conversationId = String(made.results?.[0]?.conversationId);
    assert.match(conversationId, /^conv_[0-9a-f]{24}$/u, JSON.stringify(made));
    const turned = await run(agent, { step: 'call', calls: TURNS.map((turn) => ['sendMessage', {
        space_id: spaceId, conversation_id: conversationId, text: turn.text, want: turn.want, ...(turn.marked ? { clear: [HISTORY_ORG], consent: CLEAR } : {}),
    }]) });
    assert.equal(turned.results?.length, 4, JSON.stringify(turned.refused));
    const history = { space_id: spaceId, conversation_id: conversationId };
    heldMasked((await run(agent, { step: 'pages', paged: ['readMaskedHistory', { ...history, limit: 3 }], most: 9 })).items!, 'masked, page by page');
    const pythonClear = (await run(agent, { step: 'pages', paged: ['readHistory', { ...history, limit: 3, consent: CLEAR }], most: 9 })).items!;
    heldClear(pythonClear, tags, 'in clear, page by page');
    const tsClear: unknown[] = [];
    for await (const message of ts.paginate('readHistory', { projectId, spaceId, conversationId, limit: 3, consent: CLEAR })) if (tsClear.push(message) > 8) break;
    assert.deepEqual(pythonClear, tsClear, 'in clear, page by page, as the TypeScript SDK reads it');
    const clearOf = async (who: typeof agent) => run(who, { step: 'call', calls: [['readHistory', { ...history, consent: CLEAR }]] });
    heldClear((await clearOf(agent)).results![0]!.data as HistoryMessage[], tags, 'in clear, one page');
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${projectId} AND family = 'ORGANIZATION'`;
    heldShut((await clearOf(agent)).results![0]!.data as HistoryMessage[], 'the levels shut');
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'on_request' WHERE project_id = ${projectId} AND family = 'ORGANIZATION'`;
    await admin.deleteDocument({ projectId, spaceId, documentId: passage!.document_id });
    heldGone((await clearOf(agent)).results![0]!.data as HistoryMessage[], tags, 'its page deleted');
    assert.equal((await clearOf(other)).refused?.code, 'conversation_not_found', 'another app reads it as none');
    assert.equal((await run(other, { step: 'call', calls: [['readMaskedHistory', history]] })).refused?.code, 'conversation_not_found', 'another app, masked');
    // A fact its turn kept, then asked forgotten: proposed, nothing deleted; confirmed through the Python SDK, deleted.
    const keeping = String((await run(agent, { step: 'call', calls: [['createConversation', { space_id: spaceId }]] })).results?.[0]?.conversationId);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], [{ fact: 'The TEST shed is blue.', said: ['the TEST shed is blue'] }])) } : undefined);
    const remembered = await run(agent, { step: 'call', calls: [['sendMessage', { space_id: spaceId, conversation_id: keeping, text: 'Remember that the TEST shed is blue.', want: 'answer' }]] });
    const fact = (remembered.results![0]!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Proposed.', [], [], [fact])) } : undefined);
    const proposing = (await run(agent, { step: 'call', calls: [['sendMessage', { space_id: spaceId, conversation_id: keeping, text: 'Forget the TEST shed.', want: 'answer' }]] })).results![0]!;
    assert.deepEqual((proposing.memory as { forget?: Array<{ id: string; forgetBy: string }> }).forget?.map((p) => [p.id, p.forgetBy]), [[fact, 'you']], 'proposed');
    const facts = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.documents WHERE source_doc = ${`mem_${fact}`}`)[0]!.n;
    assert.equal(await facts(), 1, 'nothing deleted by the turn');
    const confirmed = await run(agent, { step: 'call', calls: [['forgetFacts', { space_id: spaceId, conversation_id: keeping, message_id: String(proposing.message), ids: [fact] }]] });
    assert.deepEqual([confirmed.results?.[0], await facts()], [{ forgotten: [fact], notForgotten: [] }, 0], 'confirmed through the Python SDK: deleted');
    world.model.script = historyScript(tags);
    // A conversation of its own and its turn deleted through the Python SDK: the turn, then the conversation, which reads as none after.
    const own = String((await run(agent, { step: 'call', calls: [['createConversation', { space_id: spaceId }]] })).results?.[0]?.conversationId);
    assert.equal((await run(agent, { step: 'call', calls: [['sendMessage', { space_id: spaceId, conversation_id: own, text: 'Who let it?', want: 'rows' }]] })).results?.length, 1);
    const [{ family_id: turn }] = await world.h.scratch.sql<Array<{ family_id: string }>>`SELECT family_id FROM core.conversation_messages WHERE conversation_id = ${own} AND position = 1`;
    const ownThread = { space_id: spaceId, conversation_id: own };
    const removed = await run(agent, { step: 'call', calls: [['deleteMessage', { ...ownThread, message_id: turn }], ['deleteConversation', ownThread]] });
    assert.equal(removed.results?.length, 2, JSON.stringify(removed.refused));
    assert.equal((await run(agent, { step: 'call', calls: [['readMaskedHistory', ownThread]] })).refused?.code, 'conversation_not_found', 'its own deleted: none');
    // Its app's conversations, a page of one at a time, as the TypeScript SDK lists them: the two left, the deleted one gone.
    const listed = (await run(agent, { step: 'pages', paged: ['listConversations', { limit: 1 }], most: 9 })).items as unknown as Array<{ conversationId: string }>;
    const tsListed: unknown[] = [];
    for await (const one of ts.paginate('listConversations', { projectId, limit: 1 })) if (tsListed.push(one) > 8) break;
    assert.deepEqual([listed.map((c) => c.conversationId), listed], [[conversationId, keeping].sort(), tsListed], 'its conversations, as the TypeScript SDK lists them');
    assert.deepEqual((await run(other, { step: 'pages', paged: ['listConversations', {}], most: 9 })).items, [], 'another app lists none of them');
    await world.h.scratch.sql`UPDATE core.api_keys SET space_ids = ${['space_' + '0'.repeat(24)]}::text[] WHERE key_id = ${agent.keyId}`;
    for (const operation of ['readHistory', 'readMaskedHistory']) {
        const lost = await run(agent, { step: 'call', calls: [[operation, operation === 'readHistory' ? { ...history, consent: CLEAR } : history]] });
        assert.ok(lost.refused?.code === 'not_a_member' && !JSON.stringify(lost).includes('Okkerby'), `${operation}: a key that lost the Space: ${JSON.stringify(lost)}`);
    }
});

// @lesson -- red with the Python SDK reading the masker's rendering otherwise than the TypeScript SDK (packages/anchor/python/
// genesysbrain_client/reply.py, frame.py, rendering.py; genesysbrain/client.py, _accepted): a value, a reason or a handle's typed field
// the two SDKs give differently for one reply, or a reply in clear the Python SDK refuses.
test('@lesson the Python SDK reads the clear on the real core as the TypeScript SDK does, on one world: rows, an answer and its reason resting on a computation, and a plan\'s handles -- a choice\'s branch, a result not defined beside what it read --; a family switched off, the levels narrowed once the masker answered, a key\'s own level forbidding it, a value past its cap, an mcp_client app\'s host no administrator approved, a key revoked while the model runs; render on a text of the client\'s own; and a page replaced while the model runs, its values not_held, as the TypeScript lesson says', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: LONG, category: 'person' }] } });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-clear' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agent = await agentKey(admin, projectId, appId, spaceId);
    const ts = world.sdk({ kind: 'apiKey', bearer: agent.apiKey, clientKey: agent.clientKey });
    const worker = await world.worker(t);
    const memoryId = '1a2b3c4d5e6f708192a3b4c5d6e7f801';
    await ts.ingestMemory({ projectId, spaceId, memoryId, content: 'Orsolya Thrennick signed the lease of the TEST depot for USD 1,250.75 with the card 4111 1111 1111 1111.' });
    await ts.ingestMemory({ projectId, spaceId, content: `${LONG} wrote about the TEST depot.` });
    await worker.ended(6);
    const passages = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages ORDER BY text`;
    const lease = passages.find((p) => p.text.includes('signed the lease'))!.text;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(lease)![0];
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(lease)![0];
    // The script's process unlike a default one (sdkScenario.py, unlike): what it gives rests on the reply alone.
    const settingsOf = (who: typeof agent) => ({
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey: who.apiKey, clientKey: who.pkcs8,
        projectId, spaceId, unlike: true,
    });
    type Calls = ReadonlyArray<readonly [string, Record<string, unknown>]>;
    /** The calls made through the Python SDK in one run of its script, and what it printed: each result, or the refusal, render's values and what a person reads. */
    const python = async (who: typeof agent, calls: Calls, text?: string) => {
        const run = await script(t, { ...settingsOf(who), step: 'call', calls, ...(text === undefined ? {} : { text }) });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        for (const secret of [who.apiKey, who.pkcs8.slice(0, 40), bearer]) assert.ok(!(run.stdout + run.stderr).includes(secret), 'a secret printed');
        return { ...JSON.parse(run.stdout) as { results?: unknown[]; rendered?: unknown; shown?: unknown; refused?: unknown }, exact: exactly(run.stdout) as { results?: unknown[] } };
    };
    /**
     * What a run costs: the statements on the server's log -- but the driver's reading of the types on a connection it opens, a pool's
     * and not a request's --, the requests the core answered, and each call to the masker.
     */
    const logged = () => world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    const costOf = async <T>(run: () => Promise<T>) => {
        const [statements, answered, calls] = [logged(), world.h.answered.length, { ...world.calls }];
        const result = await run();
        const masker = Object.fromEntries(Object.entries(world.calls).map(([name, n]) => [name, n - calls[name as keyof typeof calls]]));
        return { result, cost: { statements: logged() - statements, requests: world.h.answered.length - answered, masker } };
    };
    /**
     * The same calls through the TypeScript SDK and through the Python SDK, each a client of its own, `between` run between the two: the
     * results, one and the same, or the same refusal's code, and the same cost; the results, or the code.
     */
    const outcome = async (what: string, calls: Calls, options: { readonly between?: () => Promise<void>; readonly as?: readonly [typeof agent, typeof agent] } = {}) => {
        const [first, second] = options.as ?? [agent, agent];
        const sdk = world.sdk({ kind: 'apiKey', bearer: first.apiKey, clientKey: first.clientKey });
        const fromTs: unknown[] = [];
        let refusedTs: string | undefined;
        const { cost: costTs } = await costOf(async () => {
            try {
                for (const [operation, inputs] of calls) fromTs.push(await sdk.call(operation as never, { projectId, ...inputs } as never));
            } catch (error) {
                if (!(error instanceof GenesysBrainError)) throw error;
                refusedTs = error.code;
            }
        });
        await options.between?.();
        const { result: fromPython, cost: costPython } = await costOf(() => python(second, calls));
        assert.deepEqual(costPython, costTs, `${what}: a request of the Python SDK costs what the TypeScript SDK's does`);
        costs.push([what, costTs]);
        // Each request names its computations' handles in a namespace of its own: the one place two requests may differ.
        const request = (value: unknown) => JSON.parse(JSON.stringify(value).replace(/\[RESULT_[0-9a-f]{16}_/gu, '[RESULT_request_')) as unknown;
        if (refusedTs !== undefined) {
            assert.equal((fromPython.refused as { code?: string } | undefined)?.code, refusedTs, `${what}: the same refusal`);
            return refusedTs;
        }
        assert.deepEqual(request(fromPython.results), request(fromTs), what);
        assert.deepEqual(request(fromPython.exact.results), request(exactOf(fromTs)), `${what}: each number to the digit`);
        return fromTs as Array<Record<string, any>>;
    };
    const both = async (...args: Parameters<typeof outcome>) => {
        const results = await outcome(...args);
        assert.ok(typeof results !== 'string', `${args[0]}: refused, ${String(results)}`);
        return results;
    };
    const search = (question: string, more: Record<string, unknown> = {}) => ['search', { question, spaces: [spaceId], consent: CLEAR, ...more }] as const;
    const costs: Array<readonly [string, unknown]> = [];
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten(`${person} paid ${amount}.`, [1])) };
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0];
        return { text: JSON.stringify(handle === undefined ? callWritten('private', { op: 'sum', values: [amount, '1'] })
            : answerWritten(`${person} paid ${handle} with one more.`, [1])) };
    };
    const question = 'What did Orsolya Thrennick pay for the lease?';
    // A first search warms what the core keeps of a project between requests -- its vocabulary --, so that each cost counted is a request's.
    await ts.search({ projectId, question, spaces: [spaceId], consent: CLEAR });
    const [rows, answer, reason] = await both('rows, an answer and its reason', [search(question), search(question, { want: 'answer' }), search(question, { want: 'reason' })]);
    const leaseRow = (result: Record<string, any>) => result.data.find((row: { text: string }) => row.text.includes('signed the lease'));
    assert.deepEqual(leaseRow(rows!).values.map((v: { value?: string }) => v.value), ['Orsolya Thrennick', 'USD 1,250.75', '**** 1111'], 'the control: the values');
    assert.deepEqual(answer!.answer.values, [{ tag: person, value: 'Orsolya Thrennick' }, { tag: amount, value: 'USD 1,250.75' }]);
    assert.deepEqual(reason!.answer.values[1].result, { kind: 'number', unread: 0, all: 2, value: 1251.75, unit: 'USD', branch: null }, 'a computation\'s typed fields');
    const steps = [
        { op: 'compare', a: amount, cmp: 'gt', b: '1000' }, { op: 'sum', values: [amount, '1'] }, { op: 'max', values: [amount, '2'] },
        { op: 'choose', condition: { step: 1 }, when_true: { step: 2 }, when_false: { step: 3 } }, { op: 'ratio', values: [amount, '0'] },
        { op: 'filter', rows: [{ id: 'lease', label: 'TEST the lease', value: amount }], cmp: 'gt', threshold: '1' },
    ];
    const [plan] = await both('a plan\'s handles', [['toolPrivate', { spaces: [spaceId], consent: CLEAR, steps }]]);
    assert.deepEqual(plan!.data.values.map((v: { value?: string; reason?: string }) => v.value ?? v.reason),
        ['yes', '1251.75 USD', '1250.75 USD', '1251.75 USD (the condition\'s yes)', 'undefined', '1250.75 USD (1 of 1 rows)']);
    // A plan's public numbers, doubles as the core computes them, two past 2^53: the same in both SDKs to the digit.
    const [numbers] = await both('a plan\'s public numbers', [['toolPrivate', { spaces: [spaceId], consent: CLEAR, steps: [
        { op: 'sum', values: ['1000000000000000128', '0'] }, { op: 'product', values: ['123456789', '987654321'] }, { op: 'product', values: ['1000000000000', '1000000000'] },
        { op: 'ratio', values: ['1', '10000000'] }, { op: 'mean', values: ['1', '2'] }] }]]);
    assert.deepEqual(numbers!.data.steps.map((step: { value: number }) => exact(step.value)),
        ['1000000000000000128', '121932631112635264', '1000000000000000000000', '1e-7', '1.5'], 'the control: the doubles the core computes');
    // Each condition, the same request through both SDKs, on the same world.
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${projectId}, 'CARD', 'forbidden')`;
    const [shut] = await both('a family switched off', [search(question)]);
    assert.equal(leaseRow(shut!).values[2].reason, 'not_output');
    await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${projectId}`;
    const narrow = async () => { await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${projectId}, 'PERSON', 'forbidden') ON CONFLICT DO NOTHING`; };
    const widen = async () => { await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${projectId}`; };
    world.hooks.onQuestion = narrow;
    const [narrowed] = await both('the levels narrowed once the masker answered', [search(question)], { between: widen });
    world.hooks.onQuestion = undefined;
    await widen();
    assert.equal(leaseRow(narrowed!).values[0].reason, 'not_output');
    await world.h.scratch.sql`UPDATE core.api_keys SET clear_policy = 'forbidden' WHERE key_id = ${agent.keyId}`;
    const [forbidden] = await both('a key\'s own level forbidding the clear', [search(question)]);
    assert.deepEqual([forbidden!.presentation.effective, forbidden!.presentation.degradedReason, leaseRow(forbidden!).values], ['masked', 'POLICY_REQUIRES_MASKED', undefined]);
    await world.h.scratch.sql`UPDATE core.api_keys SET clear_policy = 'on_request' WHERE key_id = ${agent.keyId}`;
    const [long] = await both('a value past its cap', [search(`What did ${LONG} write?`)]);
    assert.ok(long!.data.some((row: { values?: Array<{ reason?: string }> }) => row.values?.some((v) => v.reason === 'too_long')), JSON.stringify(long));
    const { appId: hostApp } = await admin.createApp({ projectId, name: 'TEST-python-host', kind: 'agent' }) as App;
    await world.h.scratch.sql`UPDATE core.apps SET kind = 'mcp_client', mcp_client_id = 'https://host.example/client.json', clear_approval = 'unverified' WHERE app_id = ${hostApp}`;
    const host = await agentKey(admin, projectId, hostApp, spaceId);
    await world.sdk({ kind: 'apiKey', bearer: host.apiKey, clientKey: host.clientKey }).search({ projectId, question, spaces: [spaceId], consent: CLEAR });
    const [unapproved] = await both('an mcp_client app\'s host no administrator approved', [search(question)], { as: [host, host] });
    assert.deepEqual([unapproved!.presentation.effective, unapproved!.presentation.degradedReason], ['masked', 'HOST_UNVERIFIED']);
    const [one, two] = [await agentKey(admin, projectId, appId, spaceId), await agentKey(admin, projectId, appId, spaceId)];
    const revoking = (who: typeof agent) => async () => {
        world.hooks.duringModel = undefined;
        await world.h.scratch.sql`UPDATE core.api_keys SET revoked_at = now() WHERE key_id = ${who.keyId}`;
    };
    world.hooks.duringModel = revoking(one);
    const revoked = await outcome('a key revoked while the model runs', [search(question, { want: 'answer' })],
        { as: [one, two], between: async () => { world.hooks.duringModel = revoking(two); } });
    assert.equal(typeof revoked === 'string' ? revoked : JSON.stringify(revoked), 'unauthorized', 'the request refused, its key revoked while the model ran');
    // render on a text of the client's own, beside the values its replies carry: no request.
    const statements = world.h.log.statements().length;
    const mine = `${amount} was paid by ${person}; ${plan!.data.values[3].tag} chosen.`;
    const printed = await python(agent, [], mine);
    assert.deepEqual(printed.rendered, render(mine, []), 'no result received, each tag not_held');
    assert.equal(printed.shown, shownText(mine, render(mine, [])), 'what a person reads of it, the TypeScript SDK\'s');
    assert.ok(String(printed.shown).includes(`${person} (not available in this search)`), `the control, the words: ${String(printed.shown)}`);
    const rendered = await script(t, { ...settingsOf(agent), step: 'call', calls: [search(question), ['toolPrivate', { spaces: [spaceId], consent: CLEAR, steps }]], text: mine });
    const fromPython = JSON.parse(rendered.stdout) as { results: unknown[]; rendered: unknown; shown: unknown };
    assert.deepEqual(fromPython.rendered, render(mine, fromPython.results), 'the Python SDK\'s render, the TypeScript one\'s on the same replies');
    assert.equal(fromPython.shown, shownText(mine, render(mine, fromPython.results)), 'what a person reads, the TypeScript SDK\'s on the same replies');
    assert.ok(world.h.log.statements().length > statements, 'the calls themselves');
    // A page replaced by a new version while the model runs: the version read hands on nothing, its values not_held (sealedRender.test.ts).
    world.hooks.duringModel = async () => {
        world.hooks.duringModel = undefined;
        await ts.ingestMemory({ projectId, spaceId, memoryId, content: 'TEST: the lease of the depot was withdrawn.' });
        await worker.ended(9);
    };
    const replaced = await python(agent, [search('What was paid for the lease of the TEST depot?', { want: 'answer' })]);
    assert.deepEqual((replaced.results?.[0] as Record<string, any>).answer.values, [{ tag: person, reason: 'not_held' }, { tag: amount, reason: 'not_held' }], JSON.stringify(replaced));
    // The costs counted, each condition's, for whoever reads the run's log: what the assertions above held equal.
    t.diagnostic(`costs: ${JSON.stringify(costs)}`);
});

// @lesson -- red with what a person reads written otherwise by the Python SDK than by the TypeScript one (packages/anchor/python/
// genesysbrain_client/rendering.py, shown_text): a tag whose value only another Space of the reader holds read bare, with no word of why.
test('@lesson the Python SDK writes what a person reads as the TypeScript SDK does, on the real core: an answer beyond the memory naming a person only another Space of the reader holds, his tag beside the words that say it is not available in this search', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const OTHER = 'Brannoc Velliar';
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: OTHER, category: 'person' }] } });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-shown' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { spaceId: elsewhere } = await admin.createSpace({ projectId, name: 'elsewhere' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const clientKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId, elsewhere], clientKey }) as ApiKeyCreated;
    const apiKey = (issued.apiKey as unknown as Secret).reveal();
    const ts = world.sdk({ kind: 'apiKey', bearer: apiKey, clientKey });
    const worker = await world.worker(t);
    await ts.ingestMemory({ projectId, spaceId, content: 'Orsolya Thrennick opened the TEST regatta in the harbour.' });
    await ts.ingestMemory({ projectId, spaceId: elsewhere, content: `${OTHER} chaired the TEST harbour board.` });
    await worker.ended(6);
    const said = `From what I know, ${OTHER} chairs the harbour board; the memory does not hold it.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'knowledge') : answerWritten(said, [], 'knowledge')) });
    const asked = { question: 'Who chairs the TEST harbour board?', spaces: [spaceId], want: 'reason' as const, consent: CLEAR };
    const found = await ts.search({ projectId, ...asked });
    const answer = found.answer as unknown as { readonly text: string; readonly values: readonly TagValue[]; readonly from: string };
    const his = /\[PERSON_[0-9a-f]{16}\]/u.exec(answer.text)?.[0] ?? '';
    assert.deepEqual([answer.text, answer.from, answer.values], [said.replace(OTHER, his), 'knowledge', [{ tag: his, reason: 'not_held' }]], 'the control: his tag, its value held in no writing this search may read');
    const run = await script(t, {
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey, clientKey: await exportClientKey(clientKey),
        projectId, spaceId, step: 'call', calls: [['search', asked]], text: answer.text,
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const fromPython = JSON.parse(run.stdout) as { results: Array<{ answer: { values: unknown } }>; shown: unknown };
    assert.deepEqual(fromPython.results[0]?.answer.values, answer.values, 'the same values beside the same tags');
    assert.equal(fromPython.shown, shownText(answer.text, answer.values), 'what a person reads, the TypeScript SDK\'s');
    assert.equal(fromPython.shown, `From what I know, ${his} (not available in this search) chairs the harbour board; the memory does not hold it.`);
});

// @lesson -- red with a reply the Python SDK must refuse taken (packages/anchor/python/genesysbrain_client/rendering.py, rendered and
// holds_rendered; reply.py, open_rendered): a value a core wrote beside a tag, a frame of other places or a reply declared rendered with
// none reaches what the Python SDK returns.
test('@lesson a reply the Python SDK must refuse, each case of a core that lies (tools/clients/renderedTrust.test.ts): refused with its code, the value written beside a tag nowhere in what it printed; the true replies holding members of those names taken as they came', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: NAME, category: 'person' }] } });
    const relay = await relayOf(t, world.connect);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-lies' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agent = await agentKey(admin, projectId, appId, spaceId);
    const ts = world.sdk({ kind: 'apiKey', bearer: agent.apiKey, clientKey: agent.clientKey });
    const worker = await world.worker(t);
    await ts.ingestMemory({ projectId, spaceId, content: `${NAME} signed the lease of the TEST depot.` });
    await worker.ended(3);
    const honest = await ts.search({ projectId, spaces: [spaceId], question: QUESTION, fields: ['text'], consent: CLEAR }) as unknown as Honest;
    const { cases, trueReplies } = lyingCases(honest, world.masker.custody.currentReplySigner());
    const calls = {
        search: ['search', { question: QUESTION, spaces: [spaceId], consent: CLEAR }], records: ['toolRecords', { spaces: [spaceId], type: 'agreement' }],
        private: ['toolPrivate', { spaces: [spaceId], ...SUM }],
    } as const;
    const settings = {
        endpoint: ORIGIN, connect: relay.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey: agent.apiKey, clientKey: agent.pkcs8,
        projectId, spaceId,
    };
    const asked = async (call: (typeof calls)[keyof typeof calls]) => {
        const run = await script(t, { ...settings, step: 'call', calls: [call] });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return { printed: run.stdout + run.stderr, read: JSON.parse(run.stdout) as { results?: unknown[]; refused?: { code?: string } } };
    };
    for (const [what, code, crafted, operation] of cases) {
        relay.answerNext(crafted);
        const { printed, read } = await asked(calls[operation]);
        assert.equal(read.refused?.code, code, `${what}: ${printed}`);
        assert.ok(!printed.includes(INJECTED), `the Python SDK shows nothing of it: ${what}`);
    }
    for (const [what, crafted, operation, member, expected] of trueReplies) {
        relay.answerNext(crafted);
        const { printed, read } = await asked(calls[operation]);
        assert.deepEqual(member(read.results?.[0]), expected, `the Python SDK takes it: ${what}: ${printed}`);
    }
});

// @lesson -- red with the Python SDK's mark sealed bare or handed to the core (packages/anchor/python/genesysbrain/client.py, _padded;
// services/masker/src/calls/mark.ts), or the released answer opened otherwise than the TypeScript SDK opens it (genesysbrain_client/rendering.py):
// the envelope refused off its width, a byte the core reads holds the name, or the reader reads not what the model wrote; or with the key's
// view, or the list of Spaces, silent on its project's release (services/core/src/http/credentialRoute.ts, spacesRoute.ts).
test('@lesson the Python SDK\'s mark on the real core, as the TypeScript SDK\'s: the key reads in its view and beside each Space of its list, before it asks, which names\' families its project releases; the name shown to the release\'s destination alone, once; its answer read as the model wrote it, the tag of a name it was shown masked beside its value, where it comes from; no byte the core reads holds the name or a word the model wrote; a name of a refused kind clear_refused, by why', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const release = releaseDouble((call) => ({ answer: directWritten(`${ORG} leased it to ${personIn(call.prompt)}, TESTWROTE.`, [1]), json: true }));
    const world = await clientsWorld(t, { double: { names: [...NAMES.names, { surface: ORG, category: 'organization' as const }] }, release, relays: true });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-mark' });
    await releaseNames(world.h.scratch, projectId);
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-python-agent', kind: 'agent' }) as App;
    const agent = await agentKey(admin, projectId, appId, spaceId);
    const worker = await world.worker(t);
    await world.sdk({ kind: 'apiKey', bearer: agent.apiKey, clientKey: agent.clientKey }).ingestMemory({ projectId, spaceId, content: `Orsolya Thrennick leased the TEST depot from ${ORG}.` });
    await worker.ended(3);
    world.model.script = () => undefined;
    const settings = {
        endpoint: ORIGIN, connect: world.h.server.url, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), apiKey: agent.apiKey, clientKey: agent.pkcs8, projectId, spaceId, step: 'call',
    };
    const asked = (clear: readonly string[]) => ({ question: 'Who leased the TEST depot?', spaces: [spaceId], want: 'answer', consent: CLEAR, clear });
    const run = await script(t, { ...settings, calls: [['getCurrentCredential', {}], ['listSpaces', {}], ['search', asked([ORG])]] });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const [view, listed, found] = (JSON.parse(run.stdout) as { results: [{ release?: unknown }, unknown, { answer: { text: string; values?: unknown; from?: string; marksUnused?: number } }] }).results;
    const every = { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' };
    assert.deepEqual(view.release, every, 'known before it asks');
    assert.deepEqual(listed, { data: [{ spaceId, name: 'notes', release: every }] }, 'beside each Space of its list too');
    const person = personIn(release.calls[0]!.prompt);
    assert.deepEqual([found!.answer.text, found!.answer.values, found!.answer.from, found!.answer.marksUnused, release.calls.length, world.model.attempts.length],
        [`${ORG} leased it to ${person}, TESTWROTE.`, [{ tag: person, value: 'Orsolya Thrennick' }], 'memory', 0, 1, 0], run.stdout);
    const exchanges = world.relays!.masker.exchanges.map((e) => `${e.requestBody.toString('latin1')} ${e.responseBody.toString('latin1')}`);
    const core = [...world.h.log.statements(), ...world.h.log.details(), ...world.h.lines.map((line) => JSON.stringify(line)), ...exchanges].join('\n').toLowerCase();
    assert.deepEqual([core.includes(ORG.toLowerCase()), core.includes('testwrote')], [false, false], 'no byte the core reads holds the name or a word the model wrote');
    const card = await script(t, { ...settings, calls: [['search', asked(['4111 1111 1111 1111'])]] });
    const refused = (JSON.parse(card.stdout) as { refused?: { code?: string; issues?: unknown } }).refused;
    assert.deepEqual([refused?.code, refused?.issues, release.calls.length], ['clear_refused', [{ path: '/clear', code: 'card' }], 1], card.stdout);
});

/** Three persons' pages, one of them named two ways, each pair the judge reads scored 0.45: apart, and a pair it is unsure of. */
const LISTED = ['Ilvana Morrecht', 'I. Morrecht', 'Teodric Banse'];
const LISTED_PAGES = ['Ilvana Morrecht chaired the TEST board.', 'I. Morrecht signed the TEST minutes.', 'Teodric Banse kept the TEST minutes.'];
const listedWorld = (t: TestContext) => clientsWorld(t, { double: { names: LISTED.map((surface) => ({ surface, category: 'person' as const })) }, judge: judgeDouble({ score: () => 0.45 }) });

/**
 * A project of the person's, its pages written and settled, and a session of hers on a client key the script can load: the TypeScript SDK
 * on it, the settings that hand it to the Python SDK, the administrator's SDK, the project and the worker.
 */
async function listedProject(t: TestContext, world: ClientsWorld, pages: readonly string[], connect = world.h.server.url) {
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-python-identities' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const personKey = await generateClientKey({ extractable: true });
    const person = await world.h.signIn(PERSON, { key: personKey });
    const ts = (over = {}) => world.sdk({ kind: 'session', bearer: person.bearer, clientKey: personKey, use: 'data' }, over);
    const worker = await world.worker(t);
    for (const content of pages) await ts().ingestMemory({ projectId, spaceId, content });
    await worker.settled();
    const session = { bearer: person.bearer, clientKey: await exportClientKey(personKey), use: 'data' };
    const settings = { endpoint: ORIGIN, connect, environment: 'dev', anchor: world.anchor.spec, nowMs: world.h.clock.now(), session, projectId, spaceId, unlike: true };
    return { admin, projectId, spaceId, ts, settings, worker, bearer: person.bearer };
}

/** A session of `subject`'s as the script holds one: its bearer, its client key's PKCS#8, its use. */
async function scriptSession(world: ClientsWorld, subject: string, use: 'data' | 'admin') {
    const key = await generateClientKey({ extractable: true });
    const { bearer } = await world.h.signIn(subject, { key, use });
    return { bearer, clientKey: await exportClientKey(key), use };
}

// @lesson -- red with the Python SDK reading a list's rendering otherwise than the TypeScript SDK (packages/anchor/python/
// genesysbrain_client/rendering.py, places_of, rendered, _list_opened), or its script calling with no session (testing/sdkScenario.py):
// a value or a pair the two SDKs give differently, a number not the same to the digit, the list refused by the Python SDK, or a total of
// none given for pairs no record holds.
test('@lesson the Python SDK lists the identities as the TypeScript SDK does, on one world, one person\'s session: in clear each identity\'s form beside its tag and the pair the judge is unsure of, masked no value, a record asked of a page of two, in clear with no pair asked neither unsure nor unsureOf -- each to the digit and at one cost; a member refused by the core; the pair linked by the identity and other the Python SDK gave, and listed no more by either', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await listedWorld(t);
    const { admin, projectId, spaceId, ts, settings, worker, bearer } = await listedProject(t, world, LISTED_PAGES);
    type Calls = ReadonlyArray<readonly [string, Record<string, unknown>]>;
    const python = async (calls: Calls, session: Record<string, unknown> = settings.session) => {
        const run = await script(t, { ...settings, session, step: 'call', calls });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.ok(!(run.stdout + run.stderr).includes(String(session.bearer)) && !(run.stdout + run.stderr).includes(bearer), 'a secret printed');
        return { ...JSON.parse(run.stdout) as { results?: Array<Record<string, any>>; refused?: { code?: string } }, exact: exactly(run.stdout) as { results?: unknown[] } };
    };
    const logged = () => world.h.log.statements().filter((statement) => !statement.includes('pg_catalog.pg_type')).length;
    const costOf = async <T>(run: () => Promise<T>) => {
        const [statements, answered, calls] = [logged(), world.h.answered.length, { ...world.calls }];
        const result = await run();
        const masker = Object.fromEntries(Object.entries(world.calls).map(([name, n]) => [name, n - calls[name as keyof typeof calls]]));
        return { result, cost: { statements: logged() - statements, requests: world.h.answered.length - answered, masker } };
    };
    /**
     * The calls through a TypeScript SDK of its own and through the Python SDK, on the person's session: one result to the digit, one cost.
     * Each reads the masker's certificates as a new process does, the TypeScript client sharing no other client's rereads.
     */
    const outcome = async (what: string, calls: Calls) => {
        const sdk = ts({ rereads: new SharedRereads() });
        const { result: fromTs, cost: costTs } = await costOf(async () => {
            const results: unknown[] = [];
            for (const [operation, inputs] of calls) results.push(await sdk.call(operation as never, { projectId, ...inputs } as never));
            return results;
        });
        const { result: fromPython, cost: costPython } = await costOf(() => python(calls));
        assert.deepEqual(costPython, costTs, `${what}: a request of the Python SDK costs what the TypeScript SDK's does`);
        assert.deepEqual(fromPython.results, fromTs, what);
        assert.deepEqual(fromPython.exact.results, exactOf(fromTs), `${what}: each number to the digit`);
        return fromTs as Array<Record<string, any>>;
    };
    // A first list warms what the core keeps of a project between requests, so that each cost counted is a request's.
    await ts().listIdentities({ projectId, consent: CLEAR, pairs: 3 });
    const [clear, masked, short, unasked] = await outcome('in clear with its pairs, masked, one record asked of a page of two, and in clear with no pair asked', [
        ['listIdentities', { consent: CLEAR, pairs: 3 }], ['listIdentities', {}], ['listIdentities', { consent: CLEAR, pairs: 1, limit: 2 }], ['listIdentities', { consent: CLEAR }],
    ]);
    assert.deepEqual(clear!.data.map((row: { values: Array<{ value?: string }> }) => row.values.map((v) => v.value)[0]).sort(), [...LISTED].sort(), 'the control: each identity\'s form');
    const [pair] = clear!.unsure as Array<{ identity: string; other: string; score: number; threshold: number; values: Array<{ value?: string }> }>;
    assert.deepEqual([clear!.unsure.length, clear!.unsureOf, pair!.score, pair!.threshold, pair!.values.map((v) => v.value).sort()], [1, 1, 0.45, 0.5, ['I. Morrecht', 'Ilvana Morrecht']]);
    assert.deepEqual([masked!.data.every((row: { values?: unknown }) => row.values === undefined), masked!.unsure, short!.data.length, short!.unsure.length], [true, undefined, 2, 1]);
    assert.deepEqual([unasked!.pairs, Object.hasOwn(unasked!, 'unsure'), Object.hasOwn(unasked!, 'unsureOf')], [0, false, false], 'no pair asked, none read: no total of none');
    await admin.addMember({ projectId, spaceId, subject: 'TEST-member' });
    const member = await python([['listIdentities', { consent: CLEAR }]], await scriptSession(world, 'TEST-member', 'data'));
    assert.equal(member.refused?.code, 'operation_not_permitted', 'a member');
    const linked = await python([['linkIdentities', { identity: pair!.identity, other: pair!.other }]], await scriptSession(world, PERSON, 'admin'));
    assert.deepEqual(linked.results?.[0]?.classes, [{ root: pair!.identity, type: 'PERSON', members: [pair!.identity, pair!.other] }], JSON.stringify(linked));
    await worker.settled();
    const [after] = await outcome('once the pair is linked', [['listIdentities', { consent: CLEAR, pairs: 3 }]]);
    assert.deepEqual([after!.unsure, after!.unsureOf], [[], 0], 'the pair listed no more');
    // A clock a minute behind the core's: the proof within its window at the core, past it when the masker reads it, signed again by the Date.
    const from = world.h.answered.length;
    world.hooks.beforeList = () => {
        world.hooks.beforeList = undefined;
        world.h.clock.advance(2_000);
    };
    const run = await script(t, { ...settings, nowMs: world.h.clock.now() - 64_000, step: 'call', calls: [['listIdentities', { consent: CLEAR, pairs: 3 }]] });
    assert.deepEqual((JSON.parse(run.stdout) as { results?: unknown[] }).results, [after], run.stdout + run.stderr);
    assert.deepEqual(world.h.answered.slice(from).filter((a) => a.path?.endsWith('/identity-lists')).map((a) => [a.status, a.outcome?.reason]), [[401, 'client_proof_stale'], [200, undefined]]);
});

// @lesson -- red with a list's masked page taken by the Python SDK whatever it holds (packages/anchor/python/genesysbrain_client/
// rendering.py, _holds_rendering, _own_tags and places_of): a value the core wrote beside an identity's tag, another's tag on an identity of
// no form beside a frame, or the pairs it wrote, reached what the Python SDK returned, or it took a rendering of other places.
test('@lesson a list a core lies of, through the Python SDK, on its JSON body\'s reply key: each of the lying core\'s cases refused with its code, the value written beside the tag nowhere in what it printed', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    const world = await listedWorld(t);
    const relay = await relayOf(t, world.connect);
    const { projectId, ts, settings } = await listedProject(t, world, LISTED_PAGES.slice(0, 2), relay.url);
    const page = await ts({ connect: relay.url }).listIdentities({ projectId, consent: CLEAR }) as unknown as ListPage;
    assert.deepEqual(page.data.map((row) => row.forms), [1, 1], 'the control: the honest list in clear, through the relay');
    for (const [what, code, crafted] of listLies(page, world.masker.custody.currentReplySigner())) {
        relay.answerNext(crafted);
        const run = await script(t, { ...settings, step: 'call', calls: [['listIdentities', { consent: CLEAR }]] });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.equal((JSON.parse(run.stdout) as { refused?: { code?: string } }).refused?.code, code, `${what}: ${run.stdout}`);
        assert.ok(!(run.stdout + run.stderr).includes(INJECTED), `the Python SDK shows nothing of it: ${what}`);
    }
});

// @lesson -- red with the guide's program waiting on any state but the four a job ends in, or on one of those while its answer carries a
// Retry-After (docs/guide/sdks.md, Python): it reads for ever a job that ended; or with the SDK's requests named the runtime's, its own name and
// release on no line of the core's.
test('@lesson the guide\'s Python program, run as it is written, waits on a state it does not know while the answer carries Retry-After, takes it for the job\'s end without one, ends at a state a job ends in whatever the answer carries, and goes on to its search; each of its requests the Python SDK\'s on the core\'s lines, of this release', {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async (t) => {
    let lines: ReadonlyArray<Record<string, unknown>> = [];
    let from = 0;
    const packages = (world: ClientsWorld): string => join(world.home, 'site-packages');
    heldToTheirEnds(await guideRuns(t, 'Python', 'python', LATER_JOBS, (world, made) => installedByUv(pythonPackage(REPO, made, PYTHON).archive, packages(world), PYTHON), (world, program, spaceId) => {
        [lines, from] = [world.h.lines, world.h.lines.length];
        const started = join(world.home, 'started.py');
        writeFileSync(started, `import sys, time\nsys.path.insert(0, ${JSON.stringify(packages(world))})\ntime.time_ns = lambda: ${world.h.clock.now()} * 1_000_000\nsys.argv = sys.argv[1:]\nexec(compile(open(sys.argv[0], encoding="utf-8").read(), sys.argv[0], "exec"))\n`);
        return [PYTHON, ['-I', '-B', GUARD, started, program, spaceId]];
    }));
    const callers = lines.slice(from).filter((line) => line.message === 'http_answered' && line.plane === 'core').map((line) => line.caller as { readonly key?: string });
    assert.ok(callers.length >= 6, JSON.stringify(callers));
    const { key: _, ...client } = callers.find((caller) => caller.key !== undefined)!;
    assert.deepEqual(client, clientNamed([`genesysbrain-python/${RELEASE}`]));
    for (const caller of callers) assert.deepEqual({ ...caller, key: undefined }, { ...client, key: undefined }, JSON.stringify(caller));
});
