// A project's id and a Space's as a person or a host's model writes them to the CLI, the local MCP and the SDK, on the real core: `gb init`'s
// flags, the working folder's manifest, each command's --project, --project-id, --space, --space-id and --spaces, the local MCP's tools'
// arguments, a tool's cursor. Each other form -- a name, a name in snake case, an amount, the minted form in upper case, 23 or 25 hex digits,
// another prefix, the other id's prefix -- is refused by the name its reader refuses an argument with, before anything is sent, an
// administrator's session among it; the ids the server minted are taken, the control.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, type JsonWebKey } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { readEnvelope } from '../../packages/seal/src/index.ts';
import { OTHER_PROJECT_IDS, OTHER_SPACE_IDS, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { GenesysBrain, MCP_PROTOCOL_VERSION, type GenesysBrainError } from '../../packages/sdk/src/index.ts';
import { TOOL_PAYLOADS } from '../../packages/surface/src/schemas/tools.ts';
import { openEnvelopeContent } from '../../services/masker/src/envelope/open.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld, type CliRun } from './testing/world.ts';
import { payloadIssue } from '../../packages/surface/src/payloadForms.ts';

const codeOf = (run: CliRun) => (JSON.parse(run.stdout) as { code?: string }).code;

// @lesson -- red with a command line's ids held by the SDK alone, after gb --admin's session opens (apps/cli/src/context.ts, idsHeld), or
// with gb init or the manifest's reader holding them to a wider form (apps/cli/src/commands/local.ts, apps/cli/src/profile.ts): a name a
// person wrote opening a session, naming a keychain's item, or written into the folder's manifest.
test('@lesson the CLI refuses a project\'s id or a Space\'s of another form, in a command\'s flags (invalid_request), in gb init (usage), in the manifest (manifest_invalid), exit 2, before anything is sent; the ids the server minted are taken', { timeout: 300_000 }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId, agent } = await personMakesAgent(world);
    const job = `job_${'0'.repeat(32)}`;
    const lines = (project: string, space: string): ReadonlyArray<readonly [string, readonly string[], { readonly env?: Record<string, string> } | undefined]> => [
        ['gb --admin keys list --project', ['--admin', 'keys', 'list', '--project', project], undefined],
        ['gb --admin keys create --spaces', ['--admin', 'keys', 'create', '--project', project, '--app', appId, '--spaces', space, '--operations', 'ingest', '--out', join(world.home, 'refused.env')], undefined],
        ['gb --admin members list --space-id', ['--admin', 'members', 'list', '--project-id', project, '--space-id', space], undefined],
        ['gb memories ingest --space', ['memories', 'ingest', '--content', 'TEST', '--project', project, '--space', space], agent],
        ['gb memories ingest --document --space', ['memories', 'ingest', '--document', join(world.home, 'none.pdf'), '--project', project, '--space', space], agent],
        ['gb search --spaces', ['search', 'TEST?', '--project', project, '--spaces', `${spaceId},${space}`], agent],
        ['gb jobs get --project', ['jobs', 'get', job, '--project', project], agent],
    ];
    const answered = world.h.answered.length;
    /** A refusal's exit, its code, and whether it printed the id it refused: a text pasted where an id goes may be a secret. */
    const refusal = (run: CliRun, id: string) => [run.status, codeOf(run), `${run.stdout}${run.stderr}`.includes(id)];
    for (const [what, id] of OTHER_PROJECT_IDS) {
        for (const [command, args, as] of lines(id, spaceId)) {
            const run = await world.gb(args, as);
            assert.deepEqual(refusal(run, id), [2, 'invalid_request', false], `${command}, ${what}: ${run.stdout}${run.stderr}`);
        }
    }
    for (const [what, id] of OTHER_SPACE_IDS) {
        for (const [command, args, as] of lines(projectId, id).filter(([command]) => !command.endsWith('--project'))) {
            const run = await world.gb(args, as);
            assert.deepEqual(refusal(run, id), [2, 'invalid_request', false], `${command}, ${what}: ${run.stdout}${run.stderr}`);
        }
    }
    // gb init, and the manifest of the folder, by the names they refuse with: no manifest written, and no command run under one.
    const manifest = join(world.workdir, 'genesysbrain.json');
    for (const [what, id] of OTHER_PROJECT_IDS) {
        rmSync(manifest, { force: true });
        assert.deepEqual(refusal(await world.gb(['init', '--project', id]), id), [2, 'usage', false], `gb init --project, ${what}`);
        assert.equal(existsSync(manifest), false, `gb init --project, ${what}: no manifest`);
        writeFileSync(manifest, JSON.stringify({ format: 'gb-manifest/1', project: id, spaces: [spaceId] }));
        const run = await world.gb(['spaces', 'list'], agent);
        assert.deepEqual(refusal(run, id), [2, 'manifest_invalid', false], `the manifest's project, ${what}`);
        assert.match(run.stdout, /gb init --force/, 'the refusal says what writes the manifest again');
    }
    for (const [what, id] of OTHER_SPACE_IDS) {
        rmSync(manifest, { force: true });
        assert.deepEqual(refusal(await world.gb(['init', '--project', projectId, '--space', id]), id), [2, 'usage', false], `gb init --space, ${what}`);
        writeFileSync(manifest, JSON.stringify({ format: 'gb-manifest/1', project: projectId, spaces: [spaceId, id] }));
        assert.deepEqual(refusal(await world.gb(['spaces', 'list'], agent), id), [2, 'manifest_invalid', false], `the manifest's Spaces, ${what}`);
    }
    // What a person pastes into gb init is printed by none of its refusals; a Space refused is named by its flag and its place there.
    rmSync(manifest, { force: true });
    const pasted = `gbk_${'TESTpasted'.repeat(4)}`;
    for (const [what, args] of [['an argument', [pasted]], ['--app', ['--project', projectId, '--app', pasted]], ['a flag where a Space goes', ['--project', projectId, '--space', `--${pasted}`]]] as const) {
        assert.deepEqual(refusal(await world.gb(['init', ...args]), pasted), [2, 'usage', false], `gb init, ${what}`);
    }
    const detail = (run: CliRun) => (JSON.parse(run.stdout) as { detail?: string }).detail ?? '';
    assert.match(detail(await world.gb(['init', '--project', projectId, '--spaces', `${spaceId},${spaceIdOf('two')}`, '--space', 'notes'])), /^--space's value at place 0, from 0, is no Space's id:/);
    assert.match(detail(await world.gb(['init', '--project', projectId, '--spaces', `${spaceId}, ${spaceIdOf('two')}`])), /^--spaces's value at place 1, from 0, is no Space's id, a blank around it:/);
    // A Space named twice by the place of its second naming, never by its id.
    const twice = detail(await world.gb(['init', '--project', projectId, '--space', spaceId, '--spaces', `${spaceIdOf('two')},${spaceId}`]));
    assert.deepEqual([twice, twice.includes(spaceId)], ['--spaces\'s value at place 1, from 0, names a Space named before it', false]);
    assert.equal(existsSync(manifest), false, 'no manifest written');
    assert.equal(world.h.answered.length, answered, 'no request reached the core, an administrator\'s session\'s opening among them');
    // The controls: the ids the server minted, in a command's flags and in a manifest gb init writes.
    rmSync(manifest, { force: true });
    ok(await world.gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]), 'gb init');
    ok(await world.gb(['spaces', 'list'], agent), 'a command under the manifest');
    ok(await world.gb(['--admin', 'members', 'list', '--project-id', projectId, '--space-id', spaceId]), 'gb --admin members list');
});

// @lesson -- red with a local tool's input schema wider than the minted forms (packages/sdk/src/generatedCommands.ts, MCP_TOOLS, as the surface
// emits it): a name the host's model wrote reached the SDK as a project or a Space, a records' cursor's Space among them; and red with a
// refusal that writes what the model wrote, an argument's text or the name of one the tool does not declare.
test('@lesson the local MCP refuses a project\'s id or a Space\'s of another form among a tool\'s arguments, a records\' cursor\'s Space among them, a result with isError and invalid_request naming the argument by its place, never its text, before the SDK is called; the minted forms called', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const [project, space] = ['prj_0123456789abcdef01234567', 'space_0123456789abcdef01234567'];
    const tools = (projectId: string, spaceId: string): ReadonlyArray<readonly [string, Record<string, unknown>]> => [
        ['genesysbrain_ingest', { projectId, spaceId, content: 'TEST' }], ['genesysbrain_search', { projectId, spaces: [spaceId], question: 'TEST?' }],
        ['genesysbrain_records', { projectId, spaces: [spaceId], type: 'agreement' }],
        ['genesysbrain_records', { projectId, spaces: [space], type: 'agreement', cursor: [spaceId, '0'.repeat(32)] }], ['genesysbrain_spaces', { projectId }],
    ];
    const calls = [
        ...OTHER_PROJECT_IDS.flatMap(([what, id]) => tools(id, space).map(([name, args]) => [`${name}, a project's id, ${what}`, name, args, id] as const)),
        ...OTHER_SPACE_IDS.flatMap(([what, id]) => tools(project, id).slice(0, 4).map(([name, args], at) => [`${name}${at === 3 ? '\'s cursor' : ''}, a Space's id, ${what}`, name, args, id] as const)),
        ['genesysbrain_search, an argument it does not declare', 'genesysbrain_search', { projectId: project, spaces: [space], question: 'TEST?', mara_quellen: 1 }, 'mara_quellen'] as const,
        ...tools(project, space).map(([name, args], at) => [`${name}${at === 3 ? '\'s cursor' : ''}, the minted ids`, name, args, ''] as const),
    ];
    const called: string[] = [];
    const written: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, manifest: null,
        out: (line) => { written.push(line); if (written.length === calls.length) answered(); },
        lines: async function* () {
            yield* calls.map(([what, name, args]) => JSON.stringify({ jsonrpc: '2.0', id: what, method: 'tools/call', params: { _meta: meta, name, arguments: args } }));
            await all;
        },
        client: async () => ({ call: async (operationId: string) => { called.push(operationId); return {}; } }) as unknown as GenesysBrain,
    });
    const results = new Map(written.map((line) => {
        const answer = JSON.parse(line) as { id: string; result: { isError?: boolean; content: Array<{ text: string }> } };
        return [answer.id, answer.result] as const;
    }));
    for (const [what, , , written] of calls.filter(([what]) => !what.endsWith('the minted ids'))) {
        const result = results.get(what);
        const { code, detail = '' } = JSON.parse(result?.content[0]?.text ?? '{}') as { code?: string; detail?: string };
        // The argument named by its place and the form it takes, never the text written there, nor a name written where none is declared.
        assert.deepEqual([result?.isError, code, /^\$[.:]/.test(detail), detail.includes(written)], [true, 'invalid_request', true, false], `${what}: ${detail}`);
    }
    assert.match(JSON.parse(results.get('genesysbrain_search, an argument it does not declare')?.content[0]?.text ?? '{}').detail, /^\$: the member at place \d+, from 0, is not allowed$/);
    assert.deepEqual(called, ['ingestMemory', 'search', 'toolRecords', 'toolRecords', 'listSpaces'], 'the SDK called for the minted ids alone');
});

// @lesson -- red with the tools' cursor published in a wider form than the keys a reply writes (packages/masker-wire/src/tools.ts,
// CURSOR_TEXT): a records' cursor whose Space's place holds a name passing the public schema and the SDK, and sealed for the masker.
test('@lesson a cursor whose Space\'s place holds another form than the server mints is refused by its member before anything is sent: the public schema of records\' and an entity\'s records, and the SDK, invalid_request naming cursor; a cursor of the keys a reply writes taken', async () => {
    const [project, space, record] = ['prj_0123456789abcdef01234567', 'space_0123456789abcdef01234567', '0'.repeat(32)];
    let sent = 0;
    const sdk = new GenesysBrain({
        endpoint: 'https://test.invalid', credential: { kind: 'session', bearer: `gbs_${'TEST'.repeat(10)}TES`, clientKey: await generateClientKey(), use: 'data' },
        fetch: async () => { sent += 1; throw new Error('TEST: no transport'); }, retries: 0,
    });
    const calls = [['toolRecords', TOOL_PAYLOADS.records, { type: 'agreement' }], ['toolEntity', TOOL_PAYLOADS.entity, { tag: 'TEST', list: 'records' }]] as const;
    for (const [operationId, schema, call] of calls) {
        for (const [what, id] of OTHER_SPACE_IDS) {
            for (const cursor of [[id, record], [id, record, 1, '0123456789abcdef']]) {
                assert.equal(schema.safeParse({ spaces: [space], ...call, cursor }).success, false, `${operationId}, the public schema, ${what}`);
                const refused = await sdk.call(operationId, { projectId: project, spaces: [space], ...call, cursor } as never).then(() => null, (error: unknown) => error as GenesysBrainError);
                const detail = refused?.detail ?? '';
                const issue = payloadIssue(operationId === 'toolRecords' ? 'records' : 'entity', { path: '/cursor/0', code: 'payload_invalid' })!;
                assert.deepEqual([refused?.code, detail, refused?.problem, detail.includes(id)], ['invalid_request', `${operationId}'s cursor: /cursor/0: ${issue.message}`, { issues: [issue] }, false], `${operationId}, the SDK, ${what}`);
            }
        }
        for (const cursor of [[space, record], [space, record, 1, '0123456789abcdef']]) assert.equal(schema.safeParse({ spaces: [space], ...call, cursor }).success, true, `${operationId}, the control`);
    }
    assert.equal(sent, 0, 'nothing sent');
});

// @lesson -- red with a JSON body sent as given: createKey's Spaces of another form than the server mints reached the transport, and the
// server alone refused them.
test('@lesson a JSON body naming a Space is held to its published schema before anything is sent: createKey\'s spaces of another form refused, invalid_request naming spaces and the place, never the text; minted Spaces sent, the control', async () => {
    const [project, space] = ['prj_0123456789abcdef01234567', 'space_0123456789abcdef01234567'];
    let sent = 0;
    const sdk = new GenesysBrain({
        endpoint: 'https://test.invalid', credential: { kind: 'session', bearer: `gbs_${'TEST'.repeat(10)}TES`, clientKey: await generateClientKey(), use: 'admin' },
        fetch: async () => { sent += 1; throw new Error('TEST: no transport'); }, retries: 0,
    });
    const agent = await generateClientKey();
    const body = (spaces: readonly string[]) => ({ projectId: project, appId: `app_${'0'.repeat(24)}`, spaces, operations: ['ingest'], clientKey: agent });
    for (const [what, id] of OTHER_SPACE_IDS) {
        const refused = await sdk.call('createKey', body([space, id]) as never).then(() => null, (error: unknown) => error as GenesysBrainError);
        const detail = refused?.detail ?? '';
        assert.deepEqual([refused?.code, detail.startsWith("createKey's spaces: $.spaces[1]: "), detail.includes(id)], ['invalid_request', true, false], `${what}: ${detail}`);
    }
    // Any member of such a body, by its place and the form it takes, never by what was written there.
    for (const [member, over, written] of [['operations', { operations: ['TESTpasted'] }, 'TESTpasted'], ['overlapSeconds', { overlapSeconds: 7_654_321 }, '7654321']] as const) {
        const refused = await sdk.call('createKey', { ...body([space]), ...over } as never).then(() => null, (error: unknown) => error as GenesysBrainError);
        const detail = refused?.detail ?? '';
        assert.deepEqual([refused?.code, detail.startsWith(`createKey's ${member}: $.${member}`), detail.includes(written)], ['invalid_request', true, false], `${member}: ${detail}`);
    }
    assert.equal(sent, 0, 'nothing sent');
    const control = await sdk.call('createKey', body([space]) as never).then(() => null, (error: unknown) => error as GenesysBrainError);
    assert.deepEqual([control?.code, sent], ['transport_failed', 1], 'the control: the minted Spaces sent');
});

// @lesson -- red with a member held to its schema as the caller's object and serialized after it: a toJSON, a hole in a list, or a list
// changed once the call is made put a name in a sealed payload or a key's body past the check; and red with a refusal that writes the
// name of a member no property declares, which is a text the caller gave. A list's toJSON is read nowhere: the list is written as itself.
test('@lesson what a client holds to the schema is what it seals and sends: a list carrying a toJSON written as its items, a hole in a list, a list changed once the call is made, each refused or sent as held; a member of no declared name named by its place, never its name', async () => {
    const [project, space, other, record] = ['prj_0123456789abcdef01234567', 'space_0123456789abcdef01234567', 'space_0123456789abcdef01234568', '0'.repeat(32)];
    const name = 'mara-quellen';
    const bodies: string[] = [];
    const sdkOf = async (use: 'data' | 'admin') => new GenesysBrain({
        endpoint: 'https://test.invalid', credential: { kind: 'session', bearer: `gbs_${'TEST'.repeat(10)}TES`, clientKey: await generateClientKey(), use },
        fetch: async (_url: unknown, init?: { readonly body?: unknown }) => { bodies.push(String(init?.body ?? '')); throw new Error('TEST: no transport'); }, retries: 0,
    });
    const [data, admin, agent] = [await sdkOf('data'), await sdkOf('admin'), await generateClientKey()];
    const written = (held: readonly unknown[], json: readonly unknown[]) => Object.assign([...held], { toJSON: () => json });
    const holed = () => { const list = [space, other]; delete list[1]; return list; };
    const key = (spaces: unknown) => ({ projectId: project, appId: `app_${'0'.repeat(24)}`, spaces, operations: ['ingest'], clientKey: agent });
    const cases: ReadonlyArray<readonly [string, GenesysBrain, string, Record<string, unknown>]> = [
        ['a search\'s Spaces with a hole', data, 'search', { projectId: project, spaces: holed(), question: 'TEST?' }],
        ['a records\' cursor with a hole', data, 'toolRecords', { projectId: project, spaces: [space], type: 'agreement', cursor: (() => { const list = [space, record]; delete list[1]; return list; })() }],
        ['a key\'s Spaces with a hole', admin, 'createKey', key(holed())],
        ['a field\'s name no property declares', data, 'toolRecords', { projectId: project, spaces: [space], type: 'agreement', where: { field: { 'Mara Quellen': 'x' } } }],
    ];
    for (const [what, sdk, operationId, input] of cases) {
        const refused = await sdk.call(operationId as never, input as never).then(() => null, (error: unknown) => error as GenesysBrainError);
        assert.deepEqual([refused?.code, (refused?.detail ?? '').includes(name), (refused?.detail ?? '').includes('Mara Quellen')], ['invalid_request', false, false], `${what}: ${refused?.detail}`);
    }
    assert.deepEqual(bodies, [], 'nothing sent');
    // A list changed once the call is made, and one carrying a toJSON: the body sent holds the Spaces held, never the change nor the toJSON's.
    const spaces = [space];
    const pending = admin.call('createKey', key(spaces) as never).then(() => null, (error: unknown) => error as GenesysBrainError);
    spaces[0] = name;
    assert.equal((await pending)?.code, 'transport_failed');
    assert.equal((await admin.call('createKey', key(written([space], [name])) as never).then(() => null, (error: unknown) => error as GenesysBrainError))?.code, 'transport_failed');
    assert.deepEqual(bodies.map((body) => (JSON.parse(body) as { spaces?: unknown }).spaces), [[space], [space]], 'the Spaces held, as they were sent');
    // A sealed read's Spaces changed while the masker's certificates are read: the envelope, opened with the vectors' TEST ingress key,
    // holds the Spaces held, never the change.
    const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'packages', 'sdk', 'vectors.json'), 'utf8')) as {
        readonly origin: string; readonly nowMs: number; readonly keys: Readonly<Record<string, JsonWebKey>>;
        readonly sealing: { readonly environment: 'dev'; readonly anchor: unknown; readonly certificates: unknown; readonly ingressKey: string };
    };
    const searched = [space, other];
    const envelopes: string[] = [];
    const sealing = new GenesysBrain({
        endpoint: vectors.origin, environment: vectors.sealing.environment, anchor: vectors.sealing.anchor as never, now: () => vectors.nowMs, retries: 0,
        credential: { kind: 'session', bearer: `gbs_${'TEST'.repeat(10)}TES`, clientKey: await generateClientKey(), use: 'data' },
        fetch: async (url: unknown, init?: { readonly body?: unknown }) => {
            if (String(url).endsWith('/v1/masker/certificates')) {
                searched.push(name);
                return new Response(JSON.stringify(vectors.sealing.certificates), { status: 200, headers: { 'content-type': 'application/json' } });
            }
            envelopes.push(String(init?.body ?? ''));
            throw new Error('TEST: no transport');
        },
    });
    const searching = await sealing.call('search', { projectId: project, spaces: searched, question: 'TEST?' } as never).then(() => null, (error: unknown) => error as GenesysBrainError);
    const carrying = await sealing.call('search', { projectId: project, spaces: written([space, other], [space, name]), question: 'TEST?' } as never)
        .then(() => null, (error: unknown) => error as GenesysBrainError);
    const sealed = envelopes.map((envelope) => {
        const read = readEnvelope(envelope);
        if (!read.ok) assert.fail(`no envelope sealed: ${searching?.code}, ${searching?.detail}`);
        const content = openEnvelopeContent(read, createPrivateKey({ key: vectors.keys[vectors.sealing.ingressKey] as JsonWebKey, format: 'jwk' }));
        return content === null ? null : (JSON.parse(new TextDecoder().decode(content)) as { spaces?: unknown }).spaces;
    });
    assert.deepEqual([searching?.code, carrying?.code, sealed], ['transport_failed', 'transport_failed', [[space, other], [space, other]]], 'the Spaces held, as they were sealed');
});
