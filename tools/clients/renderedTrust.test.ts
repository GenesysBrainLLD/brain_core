// What a client shows beside a tag, the masker's frame alone proves (docs/architecture/formats/client.md, gbreply/1): a reply whose masked result
// holds what only a rendering gives, at any depth, whose frame leaves a place out or a plan's handle of no one form, or a search or a plan
// of a handle declared rendered with no frame, is refused by the TypeScript SDK, the CLI and the local MCP, each with its code, and so is
// a list of identities a core lies of, on its JSON body's reply key; a true reply holding members of those names is taken. The replies are
// what a core that lies can send (tools/clients/testing/lyingCore.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { CLIENT_PROBLEMS, GenesysBrainError, MCP_PROTOCOL_VERSION } from '../../packages/sdk/src/index.ts';
import { PERSON, GB_ENTRY, clientsWorld, type ClientsWorld } from './testing/world.ts';
import { ok, personMakesWorkspace, type Workspace } from './testing/person.ts';
import { INJECTED, NAME, QUESTION, SUM, listLies, lyingCases, relayOf, type Honest, type ListPage } from './testing/lyingCore.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';

type McpResult = { readonly isError?: boolean; readonly content: ReadonlyArray<{ readonly text: string }>; readonly structuredContent?: unknown };

/** One local MCP server's answers to calls of its tools, each made once the one before it was answered, `before` each: refusals among them. */
async function mcpCalls(world: ClientsWorld, person: Workspace['person'], calls: ReadonlyArray<{ readonly name: string; readonly args: Record<string, unknown>; readonly before?: () => void }>) {
    const child = spawn(process.execPath, [GB_ENTRY, 'mcp', 'serve'], { cwd: world.workdir, env: world.env(person.env ?? {}) });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const closed = new Promise((resolve) => child.once('close', resolve));
    const results: McpResult[] = [];
    try {
        const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
        for (const [at, { name, args, before }] of calls.entries()) {
            before?.();
            child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: at + 1, method: 'tools/call', params: { _meta: meta, name, arguments: args } })}\n`);
            const line = await lines.next();
            if (line.done === true) throw new Error('the local MCP ended before its answer');
            results.push((JSON.parse(line.value) as { readonly result: McpResult }).result);
        }
        return results;
    } finally {
        child.stdin.end();
        await closed;
    }
}

/** The local MCP's answer to one call of a tool: its result, a refusal among them. */
async function mcpCall(world: ClientsWorld, person: Workspace['person'], name: string, args: Record<string, unknown>) {
    return (await mcpCalls(world, person, [{ name, args }]))[0] as McpResult;
}

// @lesson -- red with a masked result's members a rendering gives taken as the rendering's (packages/client/src/rendering.ts, rendered,
// holdsRendering; packages/sdk/src/client.ts, #accepted): a value the core wrote beside a tag reached what the SDK returned, what the CLI
// printed and what the local MCP answered. And red with the local MCP's clients each rereading for itself (packages/sdk/src/client.ts,
// sharedRereads): a run of forged heads through one server cost a read of the certificates a tool call.
test('@lesson a client shows a value beside a tag only where the masker\'s frame proves it: a search\'s masked result holding values, told masked; one rendered, a row of no brief holding briefValues, rd its digest; a frame without a row\'s place; an opened tool\'s reply told masked, its data, a row of it or its answer holding values; a search\'s top holding values; a search declared rendered that found no row, no frame beside it; a plan declared rendered whose step holds a handle with neither kind nor size, no frame beside it; a plan whose handle a step writes with neither kind nor size, before or after the step that writes its form, a frame beside it -- each refused through the SDK, the CLI and the local MCP with its code, the value written beside the tag nowhere; the controls, a search in clear of a Space that holds nothing, its frame of no section, and a plan whose step\'s result is a tag of no handle, taken with none; a run of forged heads, one read of the certificates through the SDK and through one local MCP server', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: NAME, category: 'person' }] } });
    const relay = await relayOf(t, world.connect);
    const cli: ClientsWorld = { ...world, profileArgs: (name) => world.profileArgs(name).map((arg) => (arg === world.connect ? relay.url : arg)) };
    const { projectId, spaceId, person } = await personMakesWorkspace(cli);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'data' });
    const sdk = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }, { connect: relay.url });
    const worker = await world.worker(t);
    await sdk.ingestMemory({ projectId, spaceId, content: `${NAME} signed the lease of the TEST depot.` });
    await worker.ended(3);
    const honest = await sdk.search({ projectId, spaces: [spaceId], question: QUESTION, fields: ['text'], consent: { mode: 'clear' } }) as unknown as Honest;
    assert.deepEqual([honest.data.length, honest.data[0]?.values?.[0]?.value], [1, NAME], 'the control: the masker\'s value beside its tag');
    const { cases, trueReplies, noHandle: ofNoHandle, forged } = lyingCases(honest, world.masker.custody.currentReplySigner());
    const sum = SUM;
    const asking = {
        search: {
            sdk: () => sdk.search({ projectId, spaces: [spaceId], question: QUESTION, consent: { mode: 'clear' } }),
            cli: () => world.gb(['search', '--file', '-', '--consent', 'clear', '--format', 'text'], { ...person, stdin: QUESTION }),
            mcp: () => mcpCall(world, person, 'genesysbrain_search', { question: QUESTION, consent: { mode: 'clear' } }),
        },
        records: {
            sdk: () => sdk.toolRecords({ projectId, spaces: [spaceId], type: 'agreement' }),
            cli: () => world.gb(['tools', 'records', '--file', '-', '--format', 'text'], { ...person, stdin: JSON.stringify({ type: 'agreement' }) }),
            mcp: () => mcpCall(world, person, 'genesysbrain_records', { type: 'agreement' }),
        },
        private: {
            sdk: () => sdk.toolPrivate({ projectId, spaces: [spaceId], ...sum }),
            cli: () => world.gb(['tools', 'private', '--file', '-', '--format', 'text'], { ...person, stdin: JSON.stringify(sum) }),
            mcp: () => mcpCall(world, person, 'genesysbrain_private', sum),
        },
    } as const;
    for (const [what, code, crafted, operation] of cases) {
        const ask = asking[operation];
        relay.answerNext(crafted);
        await assert.rejects(ask.sdk(), (error: unknown) => error instanceof GenesysBrainError && error.code === code && error.nextStep === CLIENT_PROBLEMS[code]?.nextStep
            && !JSON.stringify(error).includes(INJECTED), `the SDK: ${what}, its code's step`);
        relay.answerNext(crafted);
        const printed = await ask.cli();
        assert.ok(printed.status !== 0 && printed.stderr.includes(code), `the CLI: ${what}: ${printed.status} ${printed.stderr}`);
        assert.ok(!`${printed.stdout}${printed.stderr}`.includes(INJECTED), `the CLI shows nothing of it: ${what}`);
        relay.answerNext(crafted);
        const answered = await ask.mcp();
        assert.ok(answered.isError === true && answered.content[0]?.text.includes(code), `the local MCP: ${what}: ${JSON.stringify(answered)}`);
        assert.ok(!JSON.stringify(answered).includes(INJECTED), `the local MCP shows nothing of it: ${what}`);
    }
    ok(await world.gb(['search', '--file', '-', '--consent', 'clear'], { ...person, stdin: QUESTION }), 'the control: the CLI on the real core');
    for (const [what, crafted, operation, member, expected] of trueReplies) {
        const ask = asking[operation];
        relay.answerNext(crafted);
        assert.deepEqual(member(await ask.sdk()), expected, `the SDK takes it: ${what}`);
        relay.answerNext(crafted);
        const printed = await ask.cli();
        assert.equal(printed.status, 0, `the CLI takes it: ${what}: ${printed.stderr}`);
        relay.answerNext(crafted);
        const answered = await ask.mcp();
        assert.ok(answered.isError !== true, `the local MCP takes it: ${what}: ${JSON.stringify(answered)}`);
        assert.deepEqual(member(answered.structuredContent), expected, `the local MCP answers it as it came: ${what}`);
    }
    // A run of forged heads, each under a kid of its own no certificate names: each refused, the certificates read again once for the run.
    const read = relay.certificatesRead();
    for (let n = 0; n < 3; n++) {
        relay.answerNext(forged());
        await assert.rejects(sdk.search({ projectId, spaces: [spaceId], question: QUESTION, consent: { mode: 'clear' } }),
            (error: unknown) => error instanceof GenesysBrainError && error.code === 'reply_signing_key_unknown', `a forged head ${n}`);
    }
    assert.equal(relay.certificatesRead() - read, 1, 'one read of the certificates for the run, never one a head');
    // The same run through one local MCP server, a tool call a head: one read for the run, the server's clients sharing their rereads.
    const served = relay.certificatesRead();
    const refusals = await mcpCalls(world, person, [0, 1, 2].map(() => ({ name: 'genesysbrain_search', args: { question: QUESTION, consent: { mode: 'clear' } }, before: () => relay.answerNext(forged()) })));
    assert.deepEqual(refusals.map((r) => [r.isError, JSON.stringify(r).includes('reply_signing_key_unknown')]), [[true, true], [true, true], [true, true]], JSON.stringify(refusals));
    assert.equal(relay.certificatesRead() - served, 1, 'one read of the certificates for the local MCP\'s run, never one a tool call');
    relay.answerNext(ofNoHandle);
    const noHandle = await sdk.toolPrivate({ projectId, spaces: [spaceId], ...sum }) as unknown as { data: { steps: unknown[] } };
    assert.equal(noHandle.data.steps.length, 1, 'the control: a plan whose step\'s result is a tag of no handle, taken with no frame');
    const { spaceId: bare } = ok<{ spaceId: string }>(await world.gb(['--admin', 'spaces', 'create', 'bare', '--project', projectId]), 'a Space that holds nothing');
    const none = await sdk.search({ projectId, spaces: [bare], question: QUESTION, consent: { mode: 'clear' } });
    assert.deepEqual([none.data, none.presentation.effective], [[], 'app_encrypted.v1'], 'the control: the core\'s empty search, rendered with its frame of no section');
});

// @lesson -- red with a list's masked page taken whatever it holds (packages/client/src/rendering.ts, holdsRendering, ownTags and placesOf;
// apps/cli/src/main.ts, sealsFor; packages/surface/src/schemas/identities.ts, a listed identity's tag): a value the core wrote beside an
// identity's tag, a text it wrote in place of the tag, another's tag on an identity of no form beside a frame, or the pairs it wrote,
// reached what the SDK returned and what the CLI printed, or they took a rendering of other places; or, with a total of none given for pairs
// no record holds (rendering.ts, listOpened), the honest list asked for no pair beside a total of none.
test('@lesson a list of identities a core lies of, on its JSON body\'s reply key: a masked page whose identity holds values beside its tag, one whose tag is a text of the core\'s, one holding the pairs the judge is unsure of, a page in clear beside a frame of other places, and one whose identity of no form holds another\'s tag beside a rendering the masker signed, each refused by the SDK and the CLI with its code, the value written beside the tag nowhere; the control, the honest list in clear through the relay, asked for no pair and beside neither unsure nor unsureOf', async (t) => {
    const world = await clientsWorld(t, { double: { names: ['Ilvana Morrecht', 'I. Morrecht'].map((surface) => ({ surface, category: 'person' as const })) }, judge: judgeDouble({ score: () => 0.45 }) });
    const relay = await relayOf(t, world.connect);
    const cli: ClientsWorld = { ...world, profileArgs: (name) => world.profileArgs(name).map((arg) => (arg === world.connect ? relay.url : arg)) };
    const { projectId, spaceId, person } = await personMakesWorkspace(cli);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'data' });
    const sdk = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }, { connect: relay.url });
    const worker = await world.worker(t);
    for (const content of ['Ilvana Morrecht chaired the TEST board.', 'I. Morrecht signed the TEST minutes.']) await sdk.ingestMemory({ projectId, spaceId, content });
    await worker.settled();
    const page = await sdk.listIdentities({ projectId, consent: { mode: 'clear' } }) as unknown as ListPage;
    assert.deepEqual(page.data.map((row) => row.forms), [1, 1], 'the control: the honest list in clear, through the relay');
    const honest = ok<{ data: unknown[] }>(await world.gb(['identities', 'list', '--consent', 'clear'], person), 'the control: gb identities list in clear, through the relay');
    assert.deepEqual(honest.data, page.data);
    assert.deepEqual([page.pairs, ...[page, honest].flatMap((listed) => [Object.hasOwn(listed, 'unsure'), Object.hasOwn(listed, 'unsureOf')])], [0, false, false, false, false],
        'no pair asked, none read: no pair and no total of none, through the SDK and the CLI');
    for (const [what, code, crafted] of listLies(page, world.masker.custody.currentReplySigner())) {
        relay.answerNext(crafted);
        await assert.rejects(sdk.listIdentities({ projectId, consent: { mode: 'clear' } }),
            (error: unknown) => error instanceof GenesysBrainError && error.code === code && error.nextStep === CLIENT_PROBLEMS[code]?.nextStep && !JSON.stringify(error).includes(INJECTED),
            `the SDK: ${what}, its code's step`);
        relay.answerNext(crafted);
        const printed = await world.gb(['identities', 'list', '--consent', 'clear', '--format', 'text'], person);
        assert.ok(printed.status !== 0 && printed.stderr.includes(code), `the CLI: ${what}: ${printed.status} ${printed.stderr}`);
        assert.ok(!`${printed.stdout}${printed.stderr}`.includes(INJECTED), `the CLI shows nothing of it: ${what}`);
    }
});

// @lesson -- red with either tool's reply opened without its rendering (packages/client/src/rendering.ts, TOOLS_RENDERED; packages/masker-wire/src/tools.ts,
// renders), or gb's text leaving a value out of its tag's place (apps/cli/src/output.ts, inPlace): an export in clear holds tags for names.
test('@lesson the records of a type and a unit\'s history asked in clear on the real core, alike through the SDK, `gb tools` and the local MCP: masked as they are, each tag once beside its value; in gb\'s text the value in its tag\'s place', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: NAME, category: 'person' }] } });
    // The records' day is the database's: the core's clock, which stands at the suite's, brought to it, or their unit is of a day to come.
    world.h.clock.advance(Date.now() - world.h.clock.now());
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    const [admin, data] = [await world.h.signIn(PERSON, { use: 'admin' }), await world.h.signIn(PERSON, { use: 'data' })];
    const text = (name: string) => ({ name, type: 'string', description: `The lease's ${name}.`, required: true });
    const declared = await world.sdk({ kind: 'session', bearer: admin.bearer, clientKey: admin.key, use: 'admin' }).declareType({
        projectId, name: 'lease_test', description: 'Who holds a lease.', fields: [text('depot'), text('holder')], unitKey: ['depot'], subject: [['depot']], succession: 'state' } as never) as { typeId: string };
    const sdk = world.sdk({ kind: 'session', bearer: data.bearer, clientKey: data.key, use: 'data' });
    const worker = await world.worker(t);
    await sdk.ingestMemory({ projectId, spaceId, type: { id: declared.typeId, version: 1 }, records: [{ depot: 'TEST depot', holder: NAME }] } as never);
    await worker.ended(3);
    type Read = { readonly data: Record<string, unknown> & { values?: Array<{ tag: string; value?: string }> }; readonly presentation: { effective: string } };
    const consent = { mode: 'clear' } as const;
    const alike = async (command: string, tool: string, call: Record<string, unknown>, read: (consent: { mode: 'masked' | 'clear' }) => Promise<unknown>) => {
        const [masked, clear] = [await read({ mode: 'masked' }) as Read, await read(consent) as Read];
        const { values, ...shown } = clear.data;
        assert.deepEqual([clear.presentation.effective, shown], ['app_encrypted.v1', masked.data], `${tool}: masked as it is asked masked`);
        assert.deepEqual(values?.map((v) => v.value), [NAME], JSON.stringify(clear));
        assert.ok(JSON.stringify(shown).includes(values![0]!.tag) && !JSON.stringify(shown).includes(NAME), `${tool}: the tag in its rows, its value beside them`);
        const asked = { ...person, stdin: JSON.stringify(call) };
        assert.deepEqual(ok<Read>(await world.gb(['tools', command, '--file', '-', '--consent', 'clear'], asked), command), clear, `gb tools ${command}`);
        const printed = await world.gb(['--format', 'text', 'tools', command, '--file', '-', '--consent', 'clear'], asked);
        assert.ok(printed.status === 0 && printed.stdout.includes(NAME) && !printed.stdout.includes('[PERSON_'), `gb tools ${command}, text: ${printed.stdout}${printed.stderr}`);
        const answered = await mcpCall(world, person, tool, { ...call, consent });
        assert.deepEqual([answered.isError ?? false, answered.structuredContent], [false, clear], tool);
        return clear;
    };
    const records = await alike('records', 'genesysbrain_records', { type: 'lease_test' }, (as) => sdk.toolRecords({ projectId, spaces: [spaceId], type: 'lease_test', consent: as }));
    const [unit] = records.data.rows as Array<{ front: { holder: Array<{ said_by: Array<{ id: [string, string] }> }> } }>;
    const record = unit!.front.holder[0]!.said_by[0]!.id;
    await alike('unit-history', 'genesysbrain_unit_history', { record }, (as) => sdk.toolUnitHistory({ projectId, spaces: [spaceId], record, consent: as }));
});
