// Typed writes from the clients, on the real core and masker: an administrator declares a type through the SDK, an agent lists the catalog
// and writes records of the declared version by its id and version -- the SDK sealing the selector from its payload's type --, a record
// refused by its paths, a closed version refused; the CLI's `gb types declare`, the contract the SDK declares, alone and in a shell, `gb types
// state`, `gb types list` and `gb memories ingest --type --records`; and the local MCP's genesysbrain_ingest and genesysbrain_types, each
// handing the SDK what its schema takes. Each refusal of a write and of a declaration says its code's step at every door it reaches:
// selector_mismatch none, each client sealing the selector from its payload's type.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrain, GenesysBrainError, MCP_PROTOCOL_VERSION, PROBLEMS, Secret, type Credential } from '../../packages/sdk/src/index.ts';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { describeCommand } from '../../apps/cli/src/commands/describe.ts';
import { PATTERNS } from '../../apps/cli/src/context.ts';
import { ownFlags } from '../../apps/cli/src/main.ts';
import { Refusal, printRefusal } from '../../apps/cli/src/output.ts';
import { heldWords } from '../../packages/surface/src/heldWords.ts';
import { extractedVersion } from './testing/catalog.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

/** A survey's item, the handoff's: its berth its key, its status a state, the common order given. */
const SURVEY = {
    name: 'survey_item', description: 'An item of a survey: what was surveyed, whether it is still open, and what was found.',
    fields: [
        { name: 'berth', type: 'string', description: 'The berth surveyed.', required: true },
        { name: 'status', type: 'string', description: 'open or closed.', required: true },
        { name: 'finding', type: 'string', description: 'What the survey found.', required: false, default: 'none yet' },
    ],
    unitKey: ['berth'], subject: [['berth']], succession: 'state', commonOrder: true,
} as const;

/** A project, a Space, an app and its key under an administrator's session, through the SDK: the agent's credential beside the administrator. */
async function workspace(world: ClientsWorld) {
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const project = await admin.createProject({ name: 'TEST-typed' });
    const space = await admin.createSpace({ projectId: project.projectId, name: 'survey' });
    const app = await admin.createApp({ projectId: project.projectId, name: 'TEST-surveyor', kind: 'agent' });
    if (!('appId' in app)) throw new Error('a dry run where an app was asked');
    const agentKey = await generateClientKey();
    const issued = await admin.createKey({ projectId: project.projectId, appId: String(app.appId), spaces: [space.spaceId], operations: ['ingest', 'search'], clientKey: agentKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const credential: Credential = { kind: 'apiKey', bearer: issued.apiKey, clientKey: agentKey };
    return { admin, projectId: project.projectId, spaceId: space.spaceId, agent: world.sdk(credential) };
}

test('@lesson through the SDK: a type declared by an administrator, the catalog listed by the agent, its records written by id and version to their job\'s end; a record refused by its paths; a closed version refused', async (t) => {
    const world = await clientsWorld(t);
    const { admin, projectId, spaceId, agent } = await workspace(world);
    const declared = await admin.declareType({ projectId, ...SURVEY } as never) as { typeId: string; version: number; creator: string };
    assert.deepEqual([declared.version, declared.creator], [1, 'administrator']);
    const page = await agent.listTypes({ projectId }) as unknown as { data: Array<{ name: string; typeId: string; state: string; commonOrder: boolean }> };
    const listed = page.data.find((v) => v.name === 'survey_item');
    assert.deepEqual([listed?.typeId, listed?.state, listed?.commonOrder], [declared.typeId, 'open', true]);
    const worker = await world.worker(t);
    const type = { id: declared.typeId, version: 1 };
    const accepted = await agent.ingestMemory({ projectId, spaceId, type, records: [{ berth: 'Berth 3', status: 'open' }, { berth: 'Berth 4', status: 'closed', finding: 'silted' }] } as never) as { jobId: string };
    assert.match(accepted.jobId, /^job_/u);
    await worker.ended(3);
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE type_id = ${declared.typeId}`;
    assert.equal(n, 2, 'its two records, of the declared version');
    const refusal = await agent.ingestMemory({ projectId, spaceId, type, records: [{ berth: 'Berth 5', status: 7 }] } as never).then(() => null, (e: unknown) => e);
    assert.ok(refusal instanceof GenesysBrainError && refusal.code === 'records_invalid', String(refusal));
    assert.deepEqual((refusal as GenesysBrainError).problem?.issues, [{ path: '/records/0/status', code: 'kind' }], 'the refused value by its path, never its value');
    // A value holding a tag of the grammar, of nothing the agent reads: the SDK declares it in the header, and the masker refuses it by its path.
    const copied = await agent.ingestMemory({ projectId, spaceId, type, records: [{ berth: 'Berth 5', status: `[AMOUNT_${'e'.repeat(16)}_1]` }] } as never).then(() => null, (e: unknown) => e);
    assert.ok(copied instanceof GenesysBrainError && copied.code === 'tag_not_readable', String(copied));
    assert.deepEqual(copied.problem?.issues, [{ path: '/records/0/status', code: 'copied_tag' }]);
    await admin.closeType({ projectId, typeId: declared.typeId, version: 1, state: 'closed' } as never);
    const closed = await agent.ingestMemory({ projectId, spaceId, type, records: [{ berth: 'Berth 6', status: 'open' }] } as never).then(() => null, (e: unknown) => e);
    assert.ok(closed instanceof GenesysBrainError && closed.code === 'type_closed', String(closed));
});

/**
 * A declaration within its contract's own bounds and past 256 KiB: 64 fields whose description and default are 500 code points of four bytes
 * each, a type's description of 2,000 -- some 269,000 bytes of JSON.
 */
const WIDE = '\u{1F40B}'.repeat(500);
const WIDE_DECLARATION = {
    name: 'wide_quote', description: '\u{1F40B}'.repeat(2000), unitKey: [], subject: [], succession: 'each',
    fields: Array.from({ length: 64 }, (_, i) => ({ name: `field_${i}`, type: 'string', description: WIDE, required: false, default: WIDE })),
};

// @lesson -- red with a declaration sent whatever its size (packages/sdk, client.ts, the operation's bodyMost; x-gb-body-most): the core alone
// refused it, 413, once it had crossed the network.
test('@lesson through the SDK, a declaration past its route\'s 256 KiB, a transport\'s choice a contract within its bounds may pass, is refused before it is sent: body_too_large, no status', async (t) => {
    const world = await clientsWorld(t);
    const { admin, projectId } = await workspace(world);
    assert.ok(new TextEncoder().encode(JSON.stringify(WIDE_DECLARATION)).length > 256 * 1024, 'the control: past the bound');
    await assert.rejects(admin.declareType({ projectId, ...WIDE_DECLARATION } as never),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'body_too_large' && error.status === null);
});

// @lesson -- red with body_too_large's step sending every caller to send a document a page at a time (packages/surface/src/problems.ts): a
// declaration past its route's bound, which holds no page, told to page a document.
test('@lesson a declaration past its route\'s bound is refused before it is sent with its code\'s step, which says what any body but a document changes: fewer or shorter members', async () => {
    let sent = 0;
    const admin = new GenesysBrain({
        endpoint: 'https://api.test.example', retries: 0, fetch: async () => { sent += 1; return new Response(null, { status: 500 }); },
        credential: { kind: 'session', bearer: new Secret(`gbs_${'a'.repeat(43)}`), clientKey: await generateClientKey(), use: 'admin' },
    });
    const refused = await admin.declareType({ projectId: `prj_${'a'.repeat(24)}`, ...WIDE_DECLARATION } as never).then(() => null, (error: unknown) => error);
    assert.ok(refused instanceof GenesysBrainError && refused.code === 'body_too_large' && refused.status === null, String(refused));
    assert.deepEqual([refused.nextStep, sent], [PROBLEMS.body_too_large!.nextStep, 0], 'its code\'s step, nothing sent');
    assert.match(refused.nextStep ?? '', /, any other body with fewer or shorter members\.$/u);
});

/** A contract of every member a declaration takes, its texts holding what parts a line, or a list on it: blanks, commas, quotes, brackets. */
const STAY = {
    name: 'berth_stay', description: 'A stay at a berth, "alongside" or [at anchor], as the port\'s log states it.',
    fields: [
        { name: 'berth', type: 'string', description: 'The berth, its quay before its side: "quay, side".', required: true },
        { name: 'pilot', type: 'entity', description: 'Who brought the ship in.', required: true },
        { name: 'arrived_on', type: 'date', description: 'The day it came {or was due}.', required: true },
        { name: 'left_on', type: 'date', description: 'The day it left.', required: false },
        { name: 'fee', type: 'amount', description: 'What the pilot was paid.', required: false },
        { name: 'entry', type: 'identifier', description: 'The log\'s own entry.', required: false },
        { name: 'works', type: 'list', description: 'The works done, a word each.', required: false, default: ['none, so far', ']'] },
    ],
    unitKey: ['berth', 'pilot', 'arrived_on'], subject: [['berth'], ['pilot']], succession: 'each', period: { from: 'arrived_on', to: 'left_on', roles: ['pilot'] },
    personalValues: [{ field: 'fee', person: 'pilot' }], reference: 'entry', standard: 'schema.org/Event', commonOrder: true,
} as const;

/** A contract as `gb types declare`'s line gives it: a text as it is, its key by its commas, a truth a switch, any other member one JSON value. */
const declaring = (contract: Readonly<Record<string, unknown>>): string[] => ['types', 'declare', ...Object.entries(contract).flatMap(([member, value]) => {
    const flag = `--${member.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`;
    return value === true ? [flag] : [flag, typeof value === 'string' ? value : member === 'unitKey' ? (value as readonly string[]).join(',') : JSON.stringify(value)];
})];

/** The catalog's rows of a project's declared types as the core keeps them, by name and version: each whole but what tells one declaration from another. */
async function catalogOf(world: ClientsWorld, projectId: string): Promise<Record<string, Record<string, unknown>>> {
    const rows = await world.h.scratch.sql<Array<{ at: string; row: Record<string, unknown> }>>`SELECT type_name || ' ' || version AS at,
        pg_catalog.to_jsonb(t) - ARRAY['type_id', 'type_name', 'created_at'] AS row FROM core.record_types t WHERE project_id = ${projectId} AND origin = 'declared' ORDER BY 1`;
    return Object.fromEntries(rows.map(({ at, row }) => [at, row]));
}

// @lesson -- red with the CLI printing an issue as the core wrote it, no word beside it (apps/cli/src/output.ts, printRefusal), or with the
// words on its stdout: who wrote "helpdesk" is told its text names a person, and finds none in it; or a program's log keeps the word.
test('@lesson through the CLI: a type refused for a common word read as a name shows who wrote it the very words, beside where they stand and as what they were read, on the stderr alone, in JSON and in text; the core\'s answer, its lines and the masker\'s never hold them', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Quarrowdesk', category: 'organization' }] } });
    await personMakesWorkspace(world);
    const contract = {
        name: 'support_ticket', description: '\u{1F9FE} A ticket of the Quarrowdesk, and its state.',
        fields: [{ name: 'ticket', type: 'string', description: 'Its number.', required: true }, { name: 'note', type: 'string', description: 'What the Quarrowdesk wrote.', required: false },
            { name: 'paid_by', type: 'number', description: 'The card it was paid by.', required: false, default: 4111111111111111 }],
        unitKey: ['ticket'], subject: [['ticket']], succession: 'state',
    };
    const lines = [
        `gb: issue: body /description: holds_tag: from code point 18 up to 29, counted from 0: read as an organization's name: "Quarrowdesk"`,
        `gb: issue: body /fields/1/description: holds_tag: from code point 9 up to 20, counted from 0: read as an organization's name: "Quarrowdesk"`,
        'gb: issue: body /fields/2/default: holds_tag: read as a card\'s number: "4111111111111111"',
    ];
    for (const format of [[], ['--format', 'text']]) {
        const run = await world.gb(['--admin', ...format, ...declaring(contract)]);
        assert.equal(run.status, 2, `${run.stdout}${run.stderr}`);
        assert.deepEqual(run.stderr.split('\n').filter((line) => line.startsWith('gb: issue: ')), lines, run.stderr);
        assert.ok(run.stdout.includes('type_holds_data') && !/Quarrowdesk|4111111111111111/u.test(run.stdout), run.stdout);
    }
    assert.ok(!/Quarrowdesk|4111111111111111/u.test(JSON.stringify(world.h.lines)), 'no line of the core\'s');
    assert.equal(Object.keys(await catalogOf(world, (await world.h.scratch.sql<Array<{ id: string }>>`SELECT project_id AS id FROM core.projects`)[0]!.id)).length, 0, 'nothing written');
});

// @lesson -- red with a type's id printed as the words read in it (apps/cli/src/output.ts, printRefusal): of a next version, named by its type's id,
// the name read is the catalog's, and who declares it would look for an organization in `typ_...`.
test('@lesson of a next version refused for the name the catalog gives its type, the id its line names it by is none of the words; a field\'s name is', () => {
    const issue = (path: string) => ({ path, code: 'identifier_masked', message: heldWords('ORGANIZATION') });
    const refused = new GenesysBrainError({ code: 'type_holds_data', action: 'fix_request', retryable: false, status: 422, title: 'TEST', problem: { issues: [issue('/typeId'), issue('/fields/0/name')] } });
    let said = '';
    printRefusal({ out: () => {}, err: (text) => { said += text; } }, 'json', new Refusal(refused, { typeId: `typ_${'0a'.repeat(12)}`, fields: [{ name: 'quarrowdesk' }] }));
    assert.deepEqual(said.split('\n').filter((line) => line.startsWith('gb: issue: ')), [
        "gb: issue: body /typeId: identifier_masked: read as an organization's name", 'gb: issue: body /fields/0/name: identifier_masked: read as an organization\'s name: "quarrowdesk"',
    ], said);
});

// @lesson -- red with a list of objects or of lists parted at its commas (apps/cli/src/args.ts): every declaration by the CLI refused 400, each
// field a text; and with a type's version under --version, the CLI's own (main.ts, RENAMED): nothing sent, exit 0, the type left open.
test('@lesson through the CLI: a type declared with its whole contract is the one the SDK declares, row for row, its id and version the same when the SDK declares it again; closed and opened again by --type-version, each version its own; a list off its form refused before any session', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, person } = await personMakesWorkspace(world);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const [authorized, answered] = [world.provider.authorizations.length, world.h.answered.length];
    for (const [member, value, detail] of [
        ['fields', 'berth,pilot', /^--fields is a JSON list, the whole list as one value: what it was given is no JSON; a right one: --fields '\[\{/u],
        ['subject', ['berth'], /^--subject\[0\]: a string, not array; a right one: --subject [a-z]/u], ['personalValues', [{ field: 'fee' }], /^--personal-values\[0\]: lacks person; a right one: --personal-values '\[\{/u],
    ] as const) {
        const run = await world.gb(['--admin', ...declaring({ ...STAY, [member]: value })]);
        const problem = JSON.parse(run.stdout) as { readonly code: string; readonly detail: string };
        assert.deepEqual([run.status, problem.code], [2, 'usage'], run.stdout + run.stderr);
        assert.match(problem.detail, detail);
    }
    assert.deepEqual([world.provider.authorizations.length, world.h.answered.length], [authorized, answered], 'no session opened, no request made');

    const declared = ok<{ typeId: string; version: number }>(await world.gb(['--admin', ...declaring(STAY)]), 'gb --admin types declare');
    const page = ok<{ data: Array<Record<string, unknown>> }>(await world.gb(['types', 'list'], person), 'gb types list');
    const listed = page.data.find((version) => version.typeId === declared.typeId)!;
    assert.deepEqual(Object.fromEntries(Object.keys(STAY).map((member) => [member, listed[member]])), STAY, 'its contract, read back whole');
    const again = await admin.declareType({ projectId, ...STAY } as never) as { typeId: string; version: number };
    assert.deepEqual([again.typeId, again.version, declared.version], [declared.typeId, 1, 1], 'the SDK\'s declaration of the same contract: the same type, no version more');
    await admin.declareType({ projectId, ...STAY, name: 'sdk_stay' } as never);
    const rows = await catalogOf(world, projectId);
    assert.deepEqual([Object.keys(rows), rows['berth_stay 1']], [['berth_stay 1', 'sdk_stay 1'], rows['sdk_stay 1']], 'the row the CLI\'s declaration wrote, the SDK\'s');

    // Its next version, by its id: an optional field more. Each version's state is then its own.
    const { name: _name, ...contract } = STAY;
    const next = { typeId: declared.typeId, ...contract, fields: [...STAY.fields, { name: 'tugs', type: 'number', description: 'How many tugs.', required: false, default: 0 }] };
    assert.equal(ok<{ version: number }>(await world.gb(['--admin', ...declaring(next)]), 'the next version').version, 2);
    const states = async () => Object.entries(await catalogOf(world, projectId)).filter(([at]) => at.startsWith('berth_stay')).map(([at, row]) => `${at} ${String(row.state)}`);
    for (const [version, state, held] of [
        [['--type-version', '1'], 'closed', ['berth_stay 1 closed', 'berth_stay 2 open']], [['--type-version=2'], 'closed', ['berth_stay 1 closed', 'berth_stay 2 closed']],
        [['--type-version', '1'], 'open', ['berth_stay 1 open', 'berth_stay 2 closed']],
    ] as const) {
        ok(await world.gb(['--admin', 'types', 'state', declared.typeId, ...version, '--state', state]), `gb --admin types state ${version.join(' ')} --state ${state}`);
        assert.deepEqual(await states(), held, `${version.join(' ')} --state ${state}`);
    }
});

// @lesson -- red with a shell's line parted at every blank (apps/cli/src/main.ts, runShell; args.ts, shellWords): a declaration typed in the
// administrator's shell refused, its JSON ended at its first blank, and in gb shell a page's provenance alike.
test('@lesson typed in gb --admin\'s shell, a declaration\'s JSON is read whole, in single quotes and bare, an empty list of it and a key of no field among them, and a version closed by --type-version, under one session; in gb shell an object\'s JSON alike', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, agent } = await personMakesAgent(world);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const declared = await world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' }).declareType({ projectId, ...SURVEY } as never) as { typeId: string };
    const spaced = (value: unknown) => JSON.stringify(value, null, 1).replaceAll('\n', ' ');
    const authorized = world.provider.authorizations.length;
    const run = await world.gb(['--admin', '--no-keep'], { stdin: [
        `types declare --name quoted_stay --description Stays. --fields '${spaced(STAY.fields)}' --unit-key ${spaced(['berth', 'pilot'])} --subject='${spaced(STAY.subject)}' --succession each --period '${spaced(STAY.period)}'`,
        `types declare --name bare_stay --description Stays. --fields ${spaced(STAY.fields)} --personal-values ${spaced(STAY.personalValues)} --unit-key= --subject [ ] --succession each`,
        `types state ${declared.typeId} --type-version 1 --state closed`, '',
    ].join('\n') });
    assert.deepEqual([run.status, run.stdout.trim().split('\n').map((line) => (JSON.parse(line) as { code?: string }).code)], [0, [undefined, undefined, undefined]], run.stdout + run.stderr);
    assert.equal(world.provider.authorizations.length - authorized, 1, 'one session');
    const rows = await catalogOf(world, projectId);
    assert.deepEqual(['quoted_stay 1', 'bare_stay 1'].map((at) => [rows[at]?.fields, rows[at]?.unit_key, rows[at]?.subject, rows[at]?.period, rows[at]?.personal_values]),
        [[STAY.fields, ['berth', 'pilot'], STAY.subject, STAY.period, []], [STAY.fields, [], [], null, STAY.personalValues]], 'each contract whole');
    assert.equal(rows['survey_item 1']!.state, 'closed');

    const file = join(world.workdir, 'TEST-page.txt');
    writeFileSync(file, 'TEST: a page of the port\'s log.');
    const sourceDoc = `pdf_${'a'.repeat(16)}`;
    ok(await world.gb(['shell'], { ...agent, stdin: `memories ingest --file ${file} --provenance '{"sourceDoc": "${sourceDoc}", "pageNumber": "1"}'\n` }), 'gb shell, a page\'s provenance');
    const written = await world.h.scratch.sql<Array<{ source: string }>>`SELECT source_doc AS source FROM core.documents WHERE project_id = ${projectId} AND cluster_id = ${spaceId}`;
    assert.deepEqual(written.map(({ source }) => source), [sourceDoc], 'the document its provenance names');
});

// @lesson -- red with the choice sent by no flag, or its help silent on what the other way is given by (apps/cli/src/help.ts): a person who leaves a type to typed writes by the help
// alone finds no way, or none back.
test('@lesson who fills a type, by each client: declared through gb by one flag and through the SDK by one member, told by gb types list, the SDK and the local MCP of that type alone, changed either way with no new version, and typed writes going on', async (t) => {
    const world = await clientsWorld(t);
    const { person, agent: agentOptions, projectId, spaceId } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    type Version = { readonly name: string; readonly typeId: string; readonly version: number; readonly typedWritesOnly?: boolean };
    const only = async () => Object.fromEntries(ok<{ data: Version[] }>(await world.gb(['types', 'list'], person), 'gb types list').data.map((v) => [`${v.name} ${v.version}`, v.typedWritesOnly]));
    const declared = ok<Version>(await world.gb(['--admin', ...declaring({ ...SURVEY, typedWritesOnly: true })]), 'gb --admin types declare --typed-writes-only');
    const through = await admin.declareType({ projectId, ...SURVEY, name: 'sdk_item', typedWritesOnly: true } as never) as Version;
    await admin.declareType({ projectId, ...SURVEY, name: 'free_item' } as never);
    assert.deepEqual([declared.typedWritesOnly, through.typedWritesOnly, await only()], [true, true, { 'free_item 1': undefined, 'sdk_item 1': true, 'survey_item 1': true }]);
    const file = join(world.workdir, 'records.json');
    writeFileSync(file, JSON.stringify([{ berth: 'Berth 3', status: 'open' }]));
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--space', spaceId, '--type', `${declared.typeId}@1`, '--records', file], agentOptions), 'a typed write of such a type');
    await worker.ended(3);
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE type_id = ${declared.typeId}`;
    assert.equal(n, 1, 'its record');
    // Changed by the type's id and the flag alone, either way; and beside a version's state.
    const changed = async (...flags: string[]) => ok<Version & { state: string }>(await world.gb(['--admin', 'types', 'state', declared.typeId, ...flags]), `gb --admin types state ${flags.join(' ')}`);
    assert.deepEqual([(await changed('--no-typed-writes-only')).typedWritesOnly, (await only())['survey_item 1']], [undefined, undefined], 'texts fill it again');
    const both = await changed('--typed-writes-only', '--type-version', '1', '--state', 'closed');
    assert.deepEqual([both.typedWritesOnly, both.state, both.version], [true, 'closed', 1]);
    // A version with no state, a state with no version, or neither and no choice: refused by the flags it wants, before anyone is asked anything.
    const asked = world.provider.authorizations.length;
    for (const [flags, wants] of [[['--state', 'open'], /--type-version and --state go together/u], [['--type-version', '1', '--typed-writes-only'], /--type-version and --state go together/u],
        [[], /gb types state takes --type-version and --state, or --typed-writes-only/u], [['--typed-writes-only', '--no-typed-writes-only'], /--typed-writes-only and --no-typed-writes-only say opposite things/u]] as const) {
        const refused = await world.gb(['--admin', 'types', 'state', declared.typeId, ...flags]);
        assert.deepEqual([refused.status, wants.test(refused.stderr), /gb types state --help/u.test(refused.stderr)], [2, true, true], refused.stderr);
    }
    const opposite = await world.gb(['--admin', ...declaring({ ...SURVEY, name: 'both_ways', typedWritesOnly: true }), '--no-typed-writes-only']);
    assert.deepEqual([opposite.status, /--typed-writes-only and --no-typed-writes-only say opposite things/u.test(opposite.stderr)], [2, true], opposite.stderr);
    assert.deepEqual([world.provider.authorizations.length, (await only())['both_ways 1'], (await only())['survey_item 1']], [asked, undefined, true], 'nobody asked, nothing changed');
    assert.equal((await admin.closeType({ projectId, typeId: through.typeId, typedWritesOnly: false } as never) as Version).typedWritesOnly, undefined, 'through the SDK');
    // The local MCP hands the catalog on as the core answers it.
    const replies: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => 1_000_000, manifest: { format: 'gb-manifest/1', project: projectId, spaces: [spaceId] },
        out: (line) => { replies.push(line); answered(); },
        lines: async function* () {
            yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'genesysbrain_types', arguments: {},
                _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} } } });
            await all;
        },
        client: async () => {
            const hers = await world.h.signIn(PERSON);
            return world.sdk({ kind: 'session', bearer: hers.bearer, clientKey: hers.key } as never);
        },
    });
    const told = JSON.parse(replies[0]!) as { readonly result: { readonly isError?: boolean; readonly structuredContent: { readonly data: readonly Version[] } } };
    assert.deepEqual([replies.length, told.result.isError ?? false], [1, false], replies[0]);
    assert.deepEqual(Object.fromEntries(told.result.structuredContent.data.map((v) => [`${v.name} ${v.version}`, v.typedWritesOnly])), { 'free_item 1': undefined, 'sdk_item 1': undefined, 'survey_item 1': true });
    // What a person is told by the help alone: what the flag does, and how it is undone.
    for (const words of [['types', 'declare'], ['types', 'state']]) {
        const help = (await world.gb([...words, '--help', '--format', 'text'])).stdout.replace(/\s+/gu, ' ');
        assert.match(help, /--\[no-\]typed-writes-only .*(?:no text|no record of it comes from a text).*--no-typed-writes-only: texts fill it/u, words.join(' '));
    }
});

test('@lesson through the CLI: gb types list shows the declared version, and gb memories ingest --type <id@version> --records <path> writes its records; --records without --type a usage error', async (t) => {
    const world = await clientsWorld(t);
    const { agent: agentOptions, projectId } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const declared = await admin.declareType({ projectId, ...SURVEY } as never) as { typeId: string };
    const listed = ok<{ data: Array<{ name: string; typeId: string }> }>(await world.gb(['types', 'list'], agentOptions), 'gb types list');
    assert.ok(listed.data.some((v: { name: string; typeId: string }) => v.name === 'survey_item' && v.typeId === declared.typeId), JSON.stringify(listed));
    const file = join(world.workdir, 'records.json');
    writeFileSync(file, JSON.stringify([{ berth: 'Berth 3', status: 'open' }]));
    const accepted = ok<{ jobId: string }>(await world.gb(['memories', 'ingest', '--type', `${declared.typeId}@1`, '--records', file], agentOptions), 'gb memories ingest --records');
    assert.match(accepted.jobId, /^job_/u);
    const alone = await world.gb(['memories', 'ingest', '--records', file], agentOptions);
    assert.notEqual(alone.status, 0);
    assert.match(alone.stderr, /--records <path> \(- for the stdin\) and --type/u);
});

// @lesson -- red with the ingest's help made of its operation's inputs alone (apps/cli/src/commands/describe.ts; commands/memories.ts, the
// flags' syntax): --type read as an object and --records as a list, the line's forms and their bond said nowhere.
test('@lesson the help of `gb memories ingest` gives --type and --records as the line takes them -- a version\'s typ_…@version, a path or - for the stdin -- and their bond, their schemas the operation\'s object and list', () => {
    const ingest = PATTERNS.find((p) => p.view.command === 'gb memories ingest')!;
    const described = describeCommand(ingest, ownFlags(ingest)) as { readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string; readonly syntax?: string; readonly schema: { readonly type?: string } }> };
    const [type, records] = ['type', 'records'].map((name) => described.arguments.find((a) => a.name === name)!);
    assert.deepEqual([type!.flag, type!.schema.type, records!.flag, records!.schema.type], ['--type', 'object', '--records', 'array']);
    assert.match(type!.syntax ?? '', /^typ_<24 hex>@<version>.*with --records/u);
    assert.match(records!.syntax ?? '', /^<path> .*- for the stdin; with --type/u);
    assert.ok(described.arguments.filter((a) => a.name !== 'type' && a.name !== 'records').every((a) => a.syntax === undefined), 'the others their schemas alone');
});

test('@lesson the local MCP: genesysbrain_ingest hands the SDK a typed write\'s type and records as its schema takes them, and genesysbrain_types the catalog\'s list', async () => {
    const PROJECT = `prj_${'a'.repeat(24)}`;
    const SPACE = `space_${'b'.repeat(24)}`;
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const called: Array<[string, Record<string, unknown>]> = [];
    const written: string[] = [];
    const type = { id: `typ_${'c'.repeat(24)}`, version: 2 };
    const calls = [['genesysbrain_ingest', { type, records: [{ berth: 'Berth 3', status: 'open' }] }], ['genesysbrain_types', {}]] as const;
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => 1_000_000,
        manifest: { format: 'gb-manifest/1', project: PROJECT, spaces: [SPACE] },
        out: (line) => { written.push(line); if (written.length === calls.length) answered(); },
        lines: async function* () {
            let id = 0;
            for (const [name, args] of calls) yield JSON.stringify({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { _meta: meta, name, arguments: args } });
            await all;
        },
        client: async () => ({ call: async (operationId: string, input: Record<string, unknown>) => { called.push([operationId, input]); return { data: [], nextCursor: null }; } }) as unknown as GenesysBrain,
    });
    assert.deepEqual(called.map(([operationId]) => operationId), ['ingestMemory', 'listTypes']);
    assert.deepEqual([called[0]![1].type, called[0]![1].records, called[0]![1].spaceId], [type, [{ berth: 'Berth 3', status: 'open' }], SPACE]);
    assert.equal(called[1]![1].projectId, PROJECT);
});

// @lesson -- red with the MCP's key of a call taken over its JSON as its host wrote it (apps/cli/src/mcp/server.ts, the minted ids' call): the
// same records, their fields written in another order, are another call, its ids minted again, and write what the first call wrote.
test('@lesson the local MCP keeps one key a call: the same records, their fields and the type\'s in another order, are the same call, its ids minted once; a value changed, or the records in another order, another call', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const minted: Array<readonly [unknown, unknown]> = [];
    const written: string[] = [];
    const id = `typ_${'c'.repeat(24)}`;
    const records = [{ berth: 'East', status: 'open' }, { berth: 'West', status: 'open' }];
    const calls = [
        { type: { id, version: 2 }, records }, { records: records.map(({ berth, status }) => ({ status, berth })), type: { version: 2, id } },
        { type: { id, version: 2 }, records: [{ berth: 'East', status: 'closed' }, records[1]] }, { type: { id, version: 2 }, records: [records[1], records[0]] },
    ];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => 1_000_000,
        manifest: { format: 'gb-manifest/1', project: `prj_${'a'.repeat(24)}`, spaces: [`space_${'b'.repeat(24)}`] },
        out: (line) => { written.push(line); if (written.length === calls.length) answered(); },
        lines: async function* () {
            for (const [n, args] of calls.entries()) yield JSON.stringify({ jsonrpc: '2.0', id: n, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_ingest', arguments: args } });
            await all;
        },
        client: async () => ({ call: async (_operationId: string, input: Record<string, unknown>) => { minted.push([input.idempotencyKey, input.memoryId]); return { jobId: 'job_1' }; } }) as unknown as GenesysBrain,
    });
    assert.equal(minted.length, calls.length);
    assert.deepEqual(minted[1], minted[0], 'the same call, written in another order: its ids minted once');
    assert.deepEqual([minted[2]![0] === minted[0]![0], minted[3]![0] === minted[0]![0]], [false, false], 'a value changed, the records reordered: another call each');
});

/** The survey's contract with a required field added: no compatible version of it, which adds optional fields alone. */
const DEEPER = { ...SURVEY, fields: [...SURVEY.fields, { name: 'depth', type: 'number', description: 'The depth surveyed.', required: true }] };

/** A code's step, by the table the SDK reads: what each door says of a refusal of it. */
const stepOf = (code: string): string => PROBLEMS[code]!.nextStep;

/** The refusal a call ends on, or null where it answered. */
const refusalOf = (call: Promise<unknown>): Promise<unknown> => call.then(() => null, (error: unknown) => error);

/** A genesysbrain_ingest call of the local MCP on the agent's SDK, its project and Space the manifest's: the refusal its result says. */
async function ingestByMcp(agent: GenesysBrain, projectId: string, spaceId: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const written: string[] = [];
    let answered!: () => void;
    const done = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, manifest: { format: 'gb-manifest/1', project: projectId, spaces: [spaceId] },
        out: (line) => { written.push(line); answered(); },
        lines: async function* () {
            yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_ingest', arguments: args } });
            await done;
        },
        client: async () => agent,
    });
    const result = (JSON.parse(written[0]!) as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
    assert.equal(result.isError, true, written[0]);
    return JSON.parse(result.content[0]!.text) as Record<string, unknown>;
}

test('through the SDK and the local MCP, each refusal of a typed write -- records_invalid, type_not_declared, type_closed -- and of a declaration -- type_name_taken, incompatible_version -- says its code\'s step', async (t) => {
    const world = await clientsWorld(t);
    const { admin, projectId, spaceId, agent } = await workspace(world);
    const declared = await admin.declareType({ projectId, ...SURVEY } as never) as { typeId: string };
    const { name: _name, ...contract } = DEEPER;
    const type = { id: declared.typeId, version: 1 };
    const extracted = await extractedVersion(world, projectId, SURVEY.fields);
    const writes = { records_invalid: { type, records: [{ berth: 'Berth 5', status: 7 }] }, type_not_declared: { type: extracted, records: [{ berth: 'Berth 5', status: 'open' }] } };
    const refused: Array<[string, unknown]> = [
        ['type_name_taken', await refusalOf(admin.declareType({ projectId, ...SURVEY, description: 'TEST another item of a survey.' } as never))],
        ['incompatible_version', await refusalOf(admin.declareType({ projectId, typeId: declared.typeId, ...contract } as never))],
        ...await Promise.all(Object.entries(writes).map(async ([code, write]) => [code, await refusalOf(agent.ingestMemory({ projectId, spaceId, ...write } as never))] as [string, unknown])),
    ];
    const byMcp: Array<[string, Record<string, unknown>]> = [];
    for (const [code, write] of Object.entries(writes)) byMcp.push([code, await ingestByMcp(agent, projectId, spaceId, write)]);
    await admin.closeType({ projectId, typeId: declared.typeId, version: 1, state: 'closed' } as never);
    const open = { type, records: [{ berth: 'Berth 6', status: 'open' }] };
    refused.push(['type_closed', await refusalOf(agent.ingestMemory({ projectId, spaceId, ...open } as never))]);
    byMcp.push(['type_closed', await ingestByMcp(agent, projectId, spaceId, open)]);
    for (const [code, error] of refused) {
        assert.ok(error instanceof GenesysBrainError && error.code === code, `${code}: ${String(error)}`);
        assert.deepEqual([error.nextStep, error.toProblem().nextStep], [stepOf(code), stepOf(code)], `${code}: the SDK's refusal`);
    }
    for (const [code, said] of byMcp) assert.deepEqual([said.code, said.nextStep], [code, stepOf(code)], `${code}: the local MCP's tool`);
});

test('through the CLI, each refusal of a typed write -- records_invalid, type_not_declared, type_closed -- and of a declaration -- type_name_taken, incompatible_version -- says its code\'s step: in JSON its nextStep, in text its line, and last on the stderr', async (t) => {
    const world = await clientsWorld(t);
    const { agent: agentOptions, projectId } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const declared = await admin.declareType({ projectId, ...SURVEY } as never) as { typeId: string };
    const extracted = await extractedVersion(world, projectId, SURVEY.fields);
    const ingest = (version: { readonly id: string; readonly version: number }, name: string, records: readonly unknown[]): string[] => {
        const file = join(world.workdir, `${name}.json`);
        writeFileSync(file, JSON.stringify(records));
        return ['memories', 'ingest', '--type', `${version.id}@${version.version}`, '--records', file];
    };
    const said = async (code: string, line: readonly string[]): Promise<void> => {
        const json = await world.gb(line, agentOptions);
        const problem = JSON.parse(json.stdout) as { code?: string; nextStep?: string };
        assert.deepEqual([json.status === 0, problem.code, problem.nextStep], [false, code, stepOf(code)], `${code}, JSON: ${json.stdout}${json.stderr}`);
        const text = await world.gb(['--format', 'text', ...line], agentOptions);
        const stdout = text.stdout.split('\n').find((l) => l.startsWith('nextStep: '));
        const last = text.stderr.trimEnd().split('\n').at(-1);
        assert.deepEqual([stdout, last], [`nextStep: ${stepOf(code)}`, `gb: next step: ${stepOf(code)}`], `${code}, text: ${text.stdout}${text.stderr}`);
    };
    await said('records_invalid', ingest({ id: declared.typeId, version: 1 }, 'invalid', [{ berth: 'Berth 5', status: 7 }]));
    await said('type_not_declared', ingest(extracted, 'extracted', [{ berth: 'Berth 5', status: 'open' }]));
    await said('type_name_taken', ['--admin', ...declaring({ ...SURVEY, description: 'TEST another item of a survey.' })]);
    const { name: _name, ...contract } = DEEPER;
    await said('incompatible_version', ['--admin', ...declaring({ typeId: declared.typeId, ...contract })]);
    await admin.closeType({ projectId, typeId: declared.typeId, version: 1, state: 'closed' } as never);
    await said('type_closed', ingest({ id: declared.typeId, version: 1 }, 'open', [{ berth: 'Berth 6', status: 'open' }]));
});
