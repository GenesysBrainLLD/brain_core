// `gb memories ingest --speaker --source` through the real core and masker: a key alone declaring a person speaking refused with its next
// step, in the problem a program reads and in the lines a person reads, the member named by its place; its help and `gb describe` saying
// what each credential may declare; the control, the agent it is, accepted; and a document's pages each declaring the same, its plan
// keeping the declaration across a stop. And `--replaces`: the memory it names bound, its help saying where a memory's history lives.
// Every name is invented. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SPEAKER_OF_A_KEY } from '../../packages/surface/src/index.ts';
import { EXIT } from '../../apps/cli/src/output.ts';
import { PAGES, documentsKept, maskerGoneAt, problemOf } from './testing/documents.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { clientsWorld } from './testing/world.ts';

// @lesson -- red with the refusal's issue printed by its code alone (apps/cli/src/output.ts, printRefusal): a person read no next step.
test('@lesson a key alone\'s `--speaker person` refused with its next step, in JSON and in text, by its place; its help and describe say who may declare what; `--speaker agent` accepted', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const ingest = ['memories', 'ingest', '--content', 'TEST: the Harnby weir was cleared.'];
    const refused = await world.gb([...ingest, '--speaker', 'person'], agent);
    assert.equal(refused.status, EXIT.usage, refused.stdout);
    const problem = JSON.parse(refused.stdout) as { code: string; issues: Array<Record<string, unknown>> };
    assert.deepEqual([problem.code, problem.issues], ['invalid_request', [{ path: '/speaker', code: 'speaker_undeclarable', message: SPEAKER_OF_A_KEY }]]);
    assert.ok(refused.stderr.includes(`gb: issue: body /speaker: speaker_undeclarable: ${SPEAKER_OF_A_KEY}`), refused.stderr);
    const text = await world.gb(['--format', 'text', ...ingest, '--speaker', 'person'], agent);
    assert.equal(text.status, EXIT.usage);
    assert.ok(text.stdout.includes(SPEAKER_OF_A_KEY) && text.stderr.includes(SPEAKER_OF_A_KEY), `${text.stdout}\n${text.stderr}`);
    assert.ok(![refused.stdout, refused.stderr, text.stdout, text.stderr].some((said) => /"person"|: person\b/u.test(said)), 'the member by its place, never its value');
    // Its help and its view: each credential's speaker, and the refusal's code, before any request.
    const described = ok<{ arguments: Array<{ name: string; schema?: { description?: string } }> }>(await world.gb(['describe', 'memories', 'ingest']), 'gb describe memories ingest');
    const said = described.arguments.find((argument) => argument.name === 'speaker')?.schema?.description ?? '';
    assert.ok(said.includes('speaker_undeclarable') && said.includes('GB-End-User'), said);
    assert.deepEqual(ok(await world.gb([...ingest, '--help']), 'gb memories ingest --help'), described);
    const accepted = ok<{ status: string }>(await world.gb([...ingest, '--speaker', 'agent', '--source', 'said'], agent), 'the agent it is');
    assert.equal(accepted.status, 'Accepted');
});

// The speaker's zone `gb memories ingest` sends through the SDK: the machine's where none is given, run in Tokyo and at UTC-12, and the one
// --zone gives, west of UTC; each statement said's receipt holding it; its help and `gb describe` saying what it is. @lesson -- red with the
// SDK sending no zone where none is given (packages/sdk/src/client.ts, call): the receipts' zones none but the one --zone gave.
test('@lesson `gb memories ingest` sends the machine\'s zone, run in Tokyo or at UTC-12, or the one --zone gives; its help says what it is', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    for (const [tz, given] of [['Asia/Tokyo', []], ['Etc/GMT+12', []], ['Asia/Tokyo', ['--zone', '-480']]] as const) {
        ok(await world.gb(['memories', 'ingest', '--content', 'TEST: the Harnby weir was cleared yesterday.', '--source', 'said', ...given], { ...agent, env: { ...agent.env, TZ: tz } }),
            `${tz} ${given.join(' ')}`);
    }
    const zones = await world.h.scratch.sql<Array<{ zone: number | null }>>`SELECT r.zone FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id)
        WHERE r.project_id = ${projectId} ORDER BY d.received_ticket`;
    assert.deepEqual(zones.map((r) => r.zone), [540, -720, -480]);
    const described = ok<{ arguments: Array<{ name: string; schema?: { description?: string } }> }>(await world.gb(['describe', 'memories', 'ingest']), 'gb describe memories ingest');
    const zone = described.arguments.find((argument) => argument.name === 'zone')?.schema?.description ?? '';
    assert.ok(zone.includes('minutes east of UTC') && zone.includes('its date in UTC') && zone.includes('zone_invalid'), zone);
    assert.deepEqual(ok(await world.gb(['memories', 'ingest', '--help']), 'gb memories ingest --help'), described);
});

// @lesson -- red with --document refusing --speaker and --source by their flags, or a flow that sends its pages without them, or a plan
// that forgets them: a resumption would declare otherwise than the pages before it, which the core holds every page of a version to.
test('@lesson `gb memories ingest --document --speaker agent --source said` under a person\'s session, in JSON and in text: every page\'s job holds the declaration; stopped at a page, the plan keeps it, a run declaring otherwise refused before any request, the same resumed; a value off its list refused before any plan', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, person } = await personMakesWorkspace(world);
    const declared = async () => (await world.h.scratch.sql<Array<{ speaker: string; source: string }>>`
        SELECT speaker, source FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page' ORDER BY receipt_ticket`).map((j) => `${j.speaker} ${j.source}`);
    const declaring = ['--speaker', 'agent', '--source', 'said'];
    const fileOf = (name: string, pages: readonly string[]) => {
        const file = join(world.workdir, name);
        writeFileSync(file, JSON.stringify({ pages }));
        return file;
    };
    for (const format of ['json', 'text']) {
        const run = await world.gb(['--format', format, 'memories', 'ingest', '--document', fileOf(`TEST-${format}.json`, [`TEST one, ${format}.`, `TEST two, ${format}.`]), ...declaring], person);
        assert.equal(run.status, EXIT.ok, run.stdout + run.stderr);
    }
    assert.deepEqual(await declared(), Array(4).fill('agent said'), 'every page of both formats declared, a person\'s session\'s default neither');
    // Stopped at its second page, the masker away: the plan keeps the declaration, and a run declaring otherwise sends nothing.
    const stoppedFile = fileOf('TEST-stopped.json', PAGES);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', stoppedFile, ...declaring], person);
    back();
    assert.equal(stopped.status, EXIT.retryable, stopped.stdout + stopped.stderr);
    const before = world.h.answered.length;
    for (const otherwise of [['--speaker', 'person', '--source', 'said'], ['--speaker', 'agent']]) {
        const refused = await world.gb(['memories', 'ingest', '--document', stoppedFile, ...otherwise], person);
        assert.equal(refused.status, EXIT.usage, refused.stdout + refused.stderr);
        assert.match(problemOf(refused).detail ?? '', /plan was made with .*--(speaker|source).*run it as it was made/u, refused.stdout);
    }
    assert.equal(world.h.answered.length, before, 'refused before any request');
    const resumed = await world.gb(['memories', 'ingest', '--document', stoppedFile, ...declaring], person);
    assert.equal(resumed.status, EXIT.ok, resumed.stdout + resumed.stderr);
    assert.match(resumed.stderr, /resum/u);
    assert.deepEqual(await declared(), Array(7).fill('agent said'), 'the pages before the stop and after it, one declaration');
    // A value off its list is the command line's, refused before the plan would hold it.
    const [kept, asked] = [documentsKept(world), world.h.answered.length];
    const off = await world.gb(['memories', 'ingest', '--document', fileOf('TEST-off.json', ['TEST the one page.']), '--speaker', 'robot'], person);
    assert.equal(off.status, EXIT.usage, off.stdout + off.stderr);
    assert.equal(problemOf(off).code, 'usage');
    assert.deepEqual([documentsKept(world), world.h.answered.length], [kept, asked], 'no plan made, no request');
});

// @lesson -- red without --replaces read as the ingest's object member (apps/cli/src/context.ts, inputsOf; the surface's IngestPayload), or
// the member's help saying what a replacement keeps: the write replaced nothing, or its caller read no word of where the history lives.
test('@lesson `gb memories ingest --replaces` binds the memory it names, as its 202 says; its help and describe say the history lives across memories, the whole memory replaced', async (t) => {
    const world = await clientsWorld(t);
    // A key that may search, which reads the memory it replaces: one given ingest alone reads nothing (sealedIngest.test.ts).
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    const first = ok<{ documentId: string }>(await world.gb(['memories', 'ingest', '--content', 'TEST: the Harnby weir closes in May.'], agent), 'the memory replaced');
    await worker.ended(3);
    const replaces = JSON.stringify({ document: first.documentId, because: 'changed' });
    const replacing = ok<{ status: string; replacement?: string }>(await world.gb(['memories', 'ingest', '--content', 'TEST: the Harnby weir closes in June.', '--replaces', replaces], agent),
        'the memory that replaces it');
    assert.deepEqual([replacing.status, replacing.replacement], ['Accepted', 'bound']);
    const described = ok<{ arguments: Array<{ name: string; schema?: { description?: string } }> }>(await world.gb(['describe', 'memories', 'ingest']), 'gb describe memories ingest');
    const said = described.arguments.find((argument) => argument.name === 'replaces')?.schema?.description ?? '';
    assert.ok(said.includes('history lives across memories') && said.includes('loses both') && said.includes('writes it again'), said);
    assert.deepEqual(ok(await world.gb(['memories', 'ingest', '--help']), 'gb memories ingest --help'), described);
});
