// The product as processes: turned on by the command a person types, ./tools/up, in an empty folder on an empty database, and driven from
// outside alone -- `gb` signs in, makes a project, a Space and a key, ingests a document and waits for its stages, searches with an answer,
// a name marked for the release's destination too, calls a tool and asks the chat; the edge and the hosted MCP answer a search, the MCP's
// host authorized through the authorization server --; what comes back masked, the document's names nowhere in the database or in a line, no
// secret in what the command wrote. Told to stop, or killed, it answers what is in flight and leaves the folder and its database; turned on
// again, it finds them. And whose database a folder takes, on what the walk wrote, and what the command gives each process. What it refuses
// is another suite's (up.refused.test.ts), and how it ends what it started another's (up.ends.test.ts). The NER and the judge are each its
// double on a socket (testing/upWorld.ts), the rest of what is not ours the command's own doubles, and the web the MCP's host is on the
// preload's (testing/publicWeb.ts). Needs a server: DATABASE_URL, or the pinned one (tools/db-up). TEST MATERIAL ONLY.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHAT_PURPOSES, MODEL_SETTINGS, RELEASE_SETTINGS } from '../../packages/model-client/src/index.ts';
import { EVERY_MODEL } from '../../packages/model-client/src/testing/models.ts';
import { chatAnswer, embeddingsAnswer, openaiDouble } from '../../packages/model-client/src/testing/openaiDouble.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { GLOBAL_ADDRESS, HOST, metadataWorld, type MetadataWorld } from '../../services/core/src/oauth/testing/metadataServer.ts';
import { CORE_SETTINGS, IDENTITY_SETTINGS } from '../../services/core/src/process/names.ts';
import { maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { MASKER_ENV } from '../../services/masker/src/server/compose.ts';
import { cliHome } from '../clients/testing/world.ts';
import { ok, personMakesAgent } from '../clients/testing/person.ts';
import { holdingIn } from '../edge/testing/world.ts';
import { DATABASE_NAME_VARIABLE, ensureDatabase } from './database.ts';
import { environmentOf } from './up.ts';
import { PUBLIC_WEB, type PublicWeb } from './testing/publicWeb.ts';
import { asked, hostToken } from './testing/hostToken.ts';
import { BY_A_DOUBLE } from './testing/modelAnswers.ts';
import {
    DOUBLES_STOPPED, ENDS_WITHIN_MS, KEPT, NAMES, WAITS, alive, end, endedInTheirOrder, filesUnder, inShell, keeperOf, listens, secretsOf, under, upWorld, type UpWorld,
} from './testing/upWorld.ts';
import { directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { ENVELOPE_SKEW_SECONDS } from '../../packages/seal/src/index.ts';

const AMOUNT = 'USD 1,250.75';
const CONTENT = `${NAMES[0]} signed the lease of the TEST depot for ${AMOUNT}, and ${NAMES[1]} keeps its keys.`;
const QUESTION = 'Who signed the lease of the TEST depot?';
const MASKED = /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot for \[AMOUNT_[0-9a-f]{16}_1\], and \[PERSON_[0-9a-f]{16}\] keeps its keys\.$/u;

/** A process of a run by what its command holds, among those `under` it gave. */
const processWith = (pids: readonly number[], holds: string): number => {
    const found = pids.filter((pid) => execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(holds));
    assert.equal(found.length, 1, holds);
    return found[0]!;
};

/** The NER's double, what it is asked held while `holding` is: `asked` once one waits, until it is let go. */
const held = { holding: false, asked: () => {}, go: [] as Array<() => void> };
const ner = (): NerPort => {
    const double = nerDouble({ names: NAMES.map((surface) => ({ surface, category: 'person' as const })) });
    return { ...double, async detect(texts, signal) {
        if (held.holding) await new Promise<void>((resolve) => { held.go.push(resolve); held.asked(); });
        return double.detect(texts, signal);
    } };
};
/**
 * A relay to the API: every byte both ways as it comes but a search's, its head asked to expect 100-continue and its body sent but its last
 * byte, held until `release`. `held` resolves once the API answers 100 Continue -- the request taken, among what it has in flight, its
 * masker's call not yet made --, an interim answer the relay keeps to itself; once released, every byte goes as it comes.
 */
async function searchHeldBefore(t: TestContext, port: number): Promise<{ readonly origin: string; readonly held: Promise<void>; release(): void }> {
    let taken = () => {};
    const held = new Promise<void>((resolve) => { taken = resolve; });
    let released = false;
    const passes: Array<() => void> = [];
    const relay = createServer((client) => {
        const api = connect(port, '127.0.0.1');
        client.on('error', () => api.destroy()).on('close', () => api.end());
        api.on('error', () => client.destroy()).on('end', () => client.end());
        let pending = Buffer.alloc(0);
        let last: Buffer | null = null;
        let interim: Buffer | null = null;
        api.on('data', (chunk: Buffer) => {
            if (interim === null) return void client.write(chunk);
            interim = Buffer.concat([interim, chunk]);
            const end = interim.indexOf('\r\n\r\n');
            if (end === -1) return;
            const rest = interim.subarray(/^HTTP\/1\.1 100 /.test(interim.toString('latin1')) ? end + 4 : 0);
            interim = null;
            taken();
            client.write(rest);
        });
        const pass = () => {
            for (;;) {
                if (released) {
                    api.write(Buffer.concat([last ?? Buffer.alloc(0), pending]));
                    [last, pending] = [null, Buffer.alloc(0)];
                    return;
                }
                const end = pending.indexOf('\r\n\r\n');
                if (last !== null || end === -1) return;
                const head = pending.subarray(0, end + 4).toString('latin1');
                const length = Number(/^content-length: *(\d+)\r?$/im.exec(head)?.[1] ?? 0);
                if (pending.length < end + 4 + length) return;
                const body = pending.subarray(end + 4, end + 4 + length);
                pending = pending.subarray(end + 4 + length);
                if (!/^POST \S+\/search HTTP\/1\.1\r\n/.test(head) || length === 0) {
                    api.write(Buffer.concat([Buffer.from(head, 'latin1'), body]));
                    continue;
                }
                interim = Buffer.alloc(0);
                api.write(Buffer.concat([Buffer.from(`${head.slice(0, -2)}expect: 100-continue\r\n\r\n`, 'latin1'), body.subarray(0, -1)]));
                last = body.subarray(-1);
            }
        };
        passes.push(pass);
        client.on('data', (chunk: Buffer) => { pending = Buffer.concat([pending, chunk]); pass(); });
    });
    await new Promise<void>((resolve) => { relay.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { relay.close(() => resolve()); }));
    return { origin: `http://127.0.0.1:${(relay.address() as { port: number }).port}`, held, release: () => { released = true; for (const pass of passes) pass(); } };
}

let world: UpWorld;
let hosts: MetadataWorld;
/** The environment of a run whose processes reach the web the MCP's host is on. */
let environment: Readonly<Record<string, string>> = {};
before(async () => {
    world = await upWorld(ner());
    hosts = await metadataWorld();
    const web: PublicWeb = { host: HOST, address: GLOBAL_ADDRESS, port: hosts.port, authority: hosts.authority };
    environment = { ...world.environment, [PUBLIC_WEB]: JSON.stringify(web), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(join(import.meta.dirname, 'testing', 'publicWeb.ts')).href}`.trim() };
});
after(async () => {
    await hosts?.close();
    await world?.close();
});

test('the product, turned on by ./tools/up in an empty folder on an empty database and driven from outside: gb signs in, makes a project, a Space and a key, ingests a document, searches with an answer, a name marked shown to the release\'s destination, calls a tool, asks the chat; the edge and the hosted MCP answer a search; what comes back is masked, the names nowhere in the database or a line; told to stop, what is in flight answered and nothing left but the folder and its database; its certificates renewed and turned on again, both found, its file database lost, the models the settings\' file\'s; one of its processes gone, the others ended; killed, a search in flight, its keeper ending what it started in their order, the search answered, nothing left', WAITS, async (t) => {
    const { root, folder, settings, scratch, turnedOn, ownRuntimes, sessionsGone, listening, kept } = world;
    // A name with nothing after it names nothing: the doubles stand for both.
    const up = turnedOn(t, { ...environment, [CORE_SETTINGS.modelKeyFile]: '', [IDENTITY_SETTINGS.issuer]: '' });
    await up.until(new RegExp(`^up: the database ${scratch.name} on ${new URL(maintenanceUrl()).host}, made$`, 'm'));
    await up.until(/^up: the identity provider: its double\nup: the models: their double, its answers written by no model\nup: the release's destination: its double, at the models' address and on their key$/m);
    const [, profileLine] = await up.until(/^gb (profile add .+)$/m) as unknown as [string, string];
    const [, edgeOrigin, authorityFile] = await up.until(/^up: the edge: (\S+), under the authority (.+)$/m) as unknown as [string, string, string];
    const authority = readFileSync(authorityFile, 'utf8');
    const person = JSON.parse(readFileSync((await up.until(/^up: the person who signs in: (.+)$/m))[1] as string, 'utf8')) as { readonly subject: string; readonly password: string };
    const processes = under(up.pid);
    assert.equal(processes.length, 5, 'its keeper, the doubles, the masker, the API and the worker');
    const marked = readFileSync(join(folder, 'running'), 'utf8').trim().split('\n').map(Number);
    assert.deepEqual([marked[0], processes.filter((pid) => !marked.includes(pid))], [up.pid, []], 'its mark: what a run after it is killed looks for');

    // The profile is the line the command printed, as a shell takes it, named after the folder; the CLI's home the suite's own.
    const words = execFileSync('sh', ['-c', `printf '%s\\n' ${profileLine}`], { encoding: 'utf8' }).trim().split('\n');
    assert.match(words.slice(0, 3).join(' '), /^profile add a-product-[0-9a-f]{6}$/);
    const cli = cliHome(t, { person: person.subject, password: person.password });
    t.after(cli.close);
    const profileArgs = () => [...words, ...(cli.keychain === null ? [] : ['--keychain', cli.keychain])];
    const { projectId, spaceId, agent } = await personMakesAgent({ ...cli, profileArgs }, { operations: ['ingest', 'search', 'chat'] });
    const printed: string[] = [];
    const gb = async <T>(args: readonly string[], stdin?: string, env: { readonly env?: Record<string, string> } = agent): Promise<T> => {
        const run = await cli.gb(args, { ...env, ...(stdin === undefined ? {} : { stdin }) });
        printed.push(run.stdout, run.stderr);
        return ok<T>(run, `gb ${args.slice(0, 2).join(' ')}`);
    };
    // A document of one page, published to the Space, so that the person's session and the MCP's host read what the agent's key wrote; each
    // stage's attempt succeeds, each call at its purpose's model, the double answering no other (testing/doubles.ts).
    const document = join(cli.workdir, 'lease.txt');
    writeFileSync(document, CONTENT);
    await gb(['memories', 'ingest', '--file', document, '--publish', '--wait']);
    const [attempt] = await up.until(/^worker .*"message":"job_attempt_ended".*("state":"(?!succeeded")|"stage":3,.*"state":"succeeded").*$/m);
    assert.match(attempt, /"stage":3,.*"state":"succeeded"/, 'an attempt that did not succeed');

    type Found = { readonly data: ReadonlyArray<{ readonly text: string; readonly brief: { readonly title: string } | null }>; readonly presentation: { readonly effective: string }; readonly answer?: { readonly text: string; readonly stated: boolean } };
    const found = await gb<Found>(['search', '--file', '-', '--want', 'answer'], QUESTION);
    assert.deepEqual([found.data.length, found.presentation.effective, found.answer?.stated, found.data[0]?.brief?.title], [1, 'masked', true, 'A meeting'], JSON.stringify(found));
    assert.match(found.data[0]!.text, MASKED);
    const answered = `${BY_A_DOUBLE}${found.data[0]!.text}`;
    assert.equal(found.answer?.text, answered, 'the answer, of the row it rests on, which says whose it is');
    const entity = await gb<{ readonly data: { readonly tag: string; readonly passages: ReadonlyArray<{ readonly text: string }> } }>(['tools', 'entity', '--file', '-'], JSON.stringify({ tag: NAMES[0], list: 'passages' }));
    assert.ok(found.data[0]!.text.startsWith(entity.data.tag), 'the name asked, by its tag');
    assert.deepEqual(entity.data.passages.map(({ text }) => text), [found.data[0]!.text], JSON.stringify(entity));
    // And a turn of the chat, answered from the same row.
    const { conversationId } = await gb<{ readonly conversationId: string }>(['chat', 'new']);
    const turn = await gb<Found>(['chat', 'send', conversationId, '--file', '-', '--want', 'answer'], QUESTION);
    assert.deepEqual([turn.data.map(({ text }) => text), turn.answer?.text], [[found.data[0]!.text], answered], JSON.stringify(turn));

    // The edge, on a token of the person's session, as a curl sends it.
    const header = join(cli.home, 'edge.header');
    await gb(['auth', 'edge-token', '--out', header], undefined, cli.keychain === null ? { env: { GB_CREDENTIALS: join(cli.home, 'session.env') } } : {});
    const bearer = /^Authorization: (Bearer gbe_\S+)\n$/.exec(readFileSync(header, 'utf8'))![1] as string;
    const atEdge = await asked(`${edgeOrigin}/v1/projects/${projectId}/search`, { method: 'POST', ca: authority, headers: { authorization: bearer, 'content-type': 'application/json' }, body: JSON.stringify({ spaces: [spaceId], question: QUESTION, want: 'answer' }) });
    assert.equal(atEdge.status, 200, atEdge.text);
    assert.deepEqual((JSON.parse(atEdge.text) as Found).data.map(({ text }) => text), [found.data[0]!.text]);
    assert.equal((JSON.parse(atEdge.text) as Found).answer?.text, answered);

    // The hosted MCP: the host found its authorization server by the edge's metadata, and the person approves it there.
    const api = words.at(-1) as string;
    const authorized = await hostToken({ api, edgeOrigin, authority }, hosts, '/client.json', person);
    const called = await asked(authorized.resource, {
        method: 'POST', ca: authority,
        headers: {
            authorization: `Bearer ${authorized.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_search',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
            name: 'genesysbrain_search', arguments: { projectId, spaces: [spaceId], question: QUESTION },
            _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} },
        } }),
    });
    const { result } = JSON.parse(called.text) as { readonly result: { readonly isError?: boolean; readonly structuredContent: Found } };
    assert.deepEqual([called.status, result.isError, result.structuredContent.data.map(({ text }) => text)], [200, undefined, [found.data[0]!.text]], called.text);

    // No name came back, none is in the database or in a line; and no secret of the folder's in what the command wrote.
    const came = [...printed, atEdge.text, called.text].join('\n');
    const stored = { scratch, lines: [], answered: [] };
    for (const name of [...NAMES.flatMap((whole) => [whole, ...whole.split(' ')]), '1,250.75']) {
        assert.ok(!came.toLowerCase().includes(name.toLowerCase()), `${name} came back`);
        assert.deepEqual(await holdingIn(stored, name, { 'the command\'s lines': up.text() }), [], name);
    }
    assert.ok((await holdingIn(stored, projectId)).includes('core.passages'), 'the control: the project, where it goes');
    for (const secret of secretsOf(folder)) assert.ok(secret.length >= 8 && !up.text().includes(secret), 'a secret in a line');

    // Asked in clear through the CLI -- rows, an answer, its reason, a plan --: the agent reads each value beside its tag, rendered by the
    // masker's process and sealed for the request's reply key, and still none is in the database or in a line of any process.
    type Rendered = Found & { readonly data: ReadonlyArray<{ readonly values?: ReadonlyArray<{ readonly value?: string }> }>; readonly answer?: { readonly values?: ReadonlyArray<{ readonly value?: string }> } };
    const read: string[] = [];
    const inClear = async <T>(args: readonly string[], stdin?: string): Promise<T> => {
        const run = await cli.gb([...args, '--consent', 'clear'], { ...agent, ...(stdin === undefined ? {} : { stdin }) });
        read.push(run.stdout);
        return ok<T>(run, `gb ${args.slice(0, 2).join(' ')} --consent clear`);
    };
    const values = [NAMES[0], AMOUNT, NAMES[1]];
    for (const want of ['rows', 'answer', 'reason'] as const) {
        const rendered = await inClear<Rendered>(['search', '--file', '-', '--want', want], QUESTION);
        assert.deepEqual([rendered.presentation.effective, rendered.data[0]?.values?.map((v) => v.value)], ['app_encrypted.v1', values], `${want}: ${JSON.stringify(rendered)}`);
        if (want !== 'rows') assert.deepEqual(rendered.answer?.values?.map((v) => v.value), values, want);
    }
    // A name marked for the answer's model, its family's release switched on by the project's administrator: the masker, handed the doubles'
    // destination, at the models' address and on their key, shows the name to it alone, and the reader reads what it wrote, the name in clear
    // and beside each tag it was shown masked its value, the masker's line naming the destination.
    ok(await cli.gb(['--admin', 'policy', 'set', '--release', '{"PERSON":"on_request"}']), 'gb --admin policy set --release');
    // A release shows a name only for an envelope its masker's process admits: issued, in whole seconds, past the instant its start line
    // says and the skew (services/masker/src/calls/release.ts, ReleaseLedger). The ask is sent once that second has come.
    const [started] = await up.until(/^masker \{.*"message":"masker_started".*$/m);
    const { seconds, nanos } = (JSON.parse(started.slice('masker '.length)) as { readonly timestamp: { readonly seconds: number; readonly nanos: number } }).timestamp;
    const admittedFrom = Math.ceil(seconds + nanos / 1e9 + ENVELOPE_SKEW_SECONDS) * 1000;
    if (Date.now() < admittedFrom) await new Promise((resolve) => { setTimeout(resolve, admittedFrom - Date.now()); });
    const released = await inClear<Rendered & { readonly answer?: { readonly from?: string } }>(['search', '--file', '-', '--want', 'answer', '--clear', NAMES[0]!], QUESTION);
    assert.deepEqual([released.answer?.text.startsWith(`${BY_A_DOUBLE}${NAMES[0]} signed the lease`), released.answer?.from, released.answer?.values?.map((v) => v.value)],
        [true, 'memory', values.slice(1)], JSON.stringify(released));
    await up.until(/^masker (?=.*"message":"masker_call_answered")(?=.*"destination":"test-release").*$/m);
    const lease = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(found.data[0]!.text)![0];
    const plan = join(cli.workdir, 'plan.json');
    writeFileSync(plan, JSON.stringify({ steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }] }));
    const computed = await inClear<{ readonly data: { readonly values?: ReadonlyArray<{ readonly value?: string }> } }>(['tools', 'private', '--file', plan]);
    assert.deepEqual(computed.data.values?.map((v) => v.value), ['1250.75 USD (1 of 1 rows)', '1250.75 USD'], JSON.stringify(computed));
    assert.ok(read.join('\n').includes(NAMES[0]!), 'the control: the agent reads the clear it asked for');
    for (const value of [...NAMES.flatMap((whole) => [whole, ...whole.split(' ')]), '1,250.75', '1250.75']) {
        assert.deepEqual(await holdingIn(stored, value, { 'the command\'s lines': up.text() }), [], `${value}, asked in clear`);
    }

    // A second run on the folder is refused while the first holds it, whatever number the system gave each process, and takes nothing of it away.
    appendFileSync(join(folder, 'running'), `${process.pid}\n`);
    const shows = (pid: number) => [`ps -ww -p ${pid} -o command=`, process.platform === 'linux' ? `readlink /proc/${pid}/cwd` : `lsof -a -p ${pid} -d cwd`] as const;
    const whose = (pid: number) => `${shows(pid)[0]} prints the folder it was given, and ${shows(pid)[1]} where it runs, which a relative one starts from: where that is not this one, another folder's run took the number: make sure that no product `
        + `runs on the folder, in any terminal, then remove '${join(folder, 'running')}', and run this again`;
    const ANOTHERS = `the folder is another run's, process ${up.pid}'s: stop it, with Ctrl-C in its terminal, and run this again. ${whose(up.pid)}`;
    const beside = turnedOn(t, environment);
    assert.deepEqual([(await beside.ended).code, beside.text()], [1, `up: ${ANOTHERS}\n`]);
    // What it says is printed is printed, and the password that the run's environment holds of its database is not.
    const [given, runs] = await Promise.all(shows(up.pid).map(async (line) => (await inShell(line)).text)) as [string, string];
    assert.ok(given.includes(`tools/product/up.ts ${folder} `) && /\/\S+/u.test(runs), `${given}${runs}`);
    assert.ok(!/DATABASE_URL|postgres(?:ql)?:\/\//u.test(`${given}${runs}`), 'nothing of its environment');
    // Its certificates' term, and the command that renews them as it is printed: refused while the product is on, where the system lists its
    // processes and where its list tells nothing, nothing of the folder changed.
    const TERM = /^up: the masker's certificates hold until (\d{4}-\d\d-\d\d at [\d:]{8}) UTC, and the product stops then: before that day, stop it, with Ctrl-C, and run (.+)$/m;
    const [, until, renewal] = await up.until(TERM) as unknown as [string, string, string];
    const holds = () => filesUnder(folder).map((file) => [file, file.endsWith(', no file') ? '' : readFileSync(join(folder, file), 'base64')]);
    const was = holds();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    for (const [ps, said] of [['', ANOTHERS], ['exit 1', 'ps does not list what runs on this machine, '], ['exit 0', 'ps does not list what runs on this machine, ']] as const) {
        if (ps !== '') writeFileSync(join(bin, 'ps'), `#!/bin/sh\n${ps}\n`, { mode: 0o755 });
        const { code, text } = await inShell(`PATH='${bin}':"$PATH" ${renewal}`);
        assert.deepEqual([code, text.startsWith(`renew-certificates: ${said}`), holds()], [1, true, was], `${ps}: ${text}`);
    }

    // Told to stop by a terminal's Ctrl-C, which every process of its group hears, twice, a search in flight, its question at the NER,
    // and another whose body's last byte a relay holds, its masker's call not yet made: no connection taken more, both answered -- the
    // masker there for the second's call, which it makes once told --; the core's two ended before the masker; the processes gone, the
    // ports let go, no session on the database, no socket and no file but its own.
    const atNer = new Promise<void>((resolve) => { Object.assign(held, { holding: true, asked: resolve }); });
    const flying = gb<Found>(['search', '--file', '-', '--want', 'answer'], QUESTION);
    await atNer;
    const port = Number(new URL(api).port);
    const relay = await searchHeldBefore(t, port);
    const profileTo = async (origin: string) => ok(await cli.gb([...words.slice(0, -1), origin, '--force', ...(cli.keychain === null ? [] : ['--keychain', cli.keychain])]), 'gb profile add --force');
    await profileTo(relay.origin);
    const late = cli.gb(['search', '--file', '-', '--want', 'answer'], { ...agent, stdin: QUESTION });
    await relay.held;
    // And its hang-up, which it sends to all of them too.
    for (const signal of ['SIGHUP', 'SIGINT', 'SIGINT'] as const) for (const pid of [up.pid, ...processes]) process.kill(pid, signal);
    while (await listens(port)) await new Promise((resolve) => { setTimeout(resolve, 10); });
    held.holding = false;
    for (const go of held.go.splice(0)) go();
    relay.release();
    assert.equal((await flying).answer?.text, answered);
    assert.equal(ok<Found>(await late, 'the search its relay held').answer?.text, answered);
    const stopped = await up.ended;
    assert.deepEqual([stopped.code, stopped.signal], [0, null], up.text());
    endedInTheirOrder(up, [['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([processes.filter(alive), await listening(), kept()], [[], [], KEPT]);
    await sessionsGone(t);
    await profileTo(api);

    // Its certificates renewed by the command as it was printed, now that the product has stopped: what follows is on the renewed ones, the
    // client's profile as it was.
    const renewed = await inShell(renewal);
    assert.equal(renewed.code, 0, renewed.text);

    // Turned on again, after a run that left its mark, its processes gone and their numbers another's, the file that names the database lost
    // and its address there, both runtimes its own to start and the models the settings' file's, a model of its own for each purpose: the
    // material and the database found, what was written there, the question's vector and its answer asked of the models named, each of its own.
    const reached: string[] = [];
    const named = await openaiDouble(({ path, body }) => {
        reached.push(`${path} ${(body as { readonly model: string }).model}`);
        return path.endsWith('/embeddings')
            ? embeddingsAnswer((body as { readonly input: readonly string[]; readonly dimensions: number }).input.map((text) => vectorOf(text, (body as { readonly dimensions: number }).dimensions)))
            : chatAnswer(JSON.stringify(directWritten('The models the file names.', [1])));
    });
    t.after(() => named.close());
    const material = filesUnder(join(folder, 'material'));
    writeFileSync(join(folder, 'running'), `${up.pid}\n1\n`);
    rmSync(join(folder, 'database'));
    const ownModels = Object.fromEntries(CHAT_PURPOSES.map((purpose) => [MODEL_SETTINGS[purpose], `TEST-the-file-s-${purpose}`]));
    const keyFile = join(root, 'models-key');
    writeFileSync(keyFile, 'TEST-key-of-the-file\n', { mode: 0o600 });
    writeFileSync(settings, Object.entries({ ...EVERY_MODEL, ...ownModels, [MODEL_SETTINGS.baseUrl]: named.url, [CORE_SETTINGS.modelKeyFile]: keyFile }).map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 });
    const again = turnedOn(t, { ...environment, [DATABASE_NAME_VARIABLE]: 'none_but_the_folder_s', ...ownRuntimes() });
    await again.until(new RegExp(`^up: the database ${scratch.name} on \\S+, found$`, 'm'));
    assert.equal(readFileSync(join(folder, 'database'), 'utf8'), `${scratch.name}\n`, 'its name kept again');
    await again.until(/^up: the models: yours, as .*OPENAI_API_KEY_FILE.* says$/m);
    assert.equal((await again.until(/^gb (profile add .+)$/m))[1], profileLine, 'the same profile');
    assert.ok((await again.until(TERM))[1]! > until, 'their new term');
    const second = await gb<Found>(['search', '--file', '-', '--want', 'answer'], QUESTION);
    assert.deepEqual([second.data.map(({ text }) => text), second.answer?.text], [[found.data[0]!.text], 'The models the file names.']);
    assert.deepEqual(reached, [`/v1/embeddings ${EVERY_MODEL[MODEL_SETTINGS.embeddingModel]}`, '/v1/chat/completions TEST-the-file-s-answer'], 'each call at its own model');
    const others = under(again.pid);
    assert.equal(others.length, 9, 'its keeper, the identity provider\'s double, the NER\'s runtime and the judge\'s, each with its sign of life, the masker, the API and the worker');
    assert.ok(existsSync(join(folder, 'ner', 's')) && existsSync(join(folder, 'judge', 's')), 'the runtimes\' sockets, the folder\'s own');
    // One of them gone, a request held by the API: the command ends the core's two at once -- the worker ended while the API answers
    // what it holds --, then the others, says which and exits 1.
    const holding = connect(Number(new URL(api).port), '127.0.0.1');
    let answer = '';
    holding.on('data', (chunk: Buffer) => { answer += chunk.toString('latin1'); });
    const closed = new Promise<void>((resolve) => { holding.on('close', () => resolve()); });
    await new Promise<void>((resolve) => { holding.once('connect', () => resolve()); });
    holding.write('POST /v1/sessions HTTP/1.1\r\nHost: api\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{');
    process.kill(processWith(others, 'runtime.ts'), 'SIGKILL');
    await again.until(/^worker .*"message":"core_stopped"/m);
    assert.ok(!/^api .*"message":"core_stopped"/m.test(again.text()), 'the worker ended while the API answers what it holds');
    holding.write('}');
    await closed;
    assert.match(answer, /^HTTP\/1\.1 400 /);
    assert.equal((await again.ended).code, 1);
    assert.match(again.text(), /^up: ner ended: SIGKILL$/m);
    assert.deepEqual([others.filter(alive), await listening(), kept(), filesUnder(join(folder, 'material'))], [[], [], KEPT, material]);
    await sessionsGone(t);
    assert.ok(!again.text().includes('TEST-key-of-the-file'));

    // Killed itself, a search in flight whose body's last byte a relay holds, its masker's call not yet made, both runtimes its own: its
    // keeper, which outlives it, ends what it started as told -- the core's two first, the search answered, then the masker, the runtimes
    // and the doubles, each saying so --, and nothing is left, with no signal but the one that killed it.
    const killed = turnedOn(t, { ...environment, [DATABASE_NAME_VARIABLE]: 'none_but_the_folder_s', ...ownRuntimes() });
    assert.equal((await killed.until(/^gb (profile add .+)$/m))[1], profileLine, 'the same profile');
    await killed.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    const left = under(killed.pid);
    assert.equal(left.length, 9, 'its keeper, the identity provider\'s double, the NER\'s runtime and the judge\'s, each with its sign of life, the masker, the API and the worker');
    t.after(() => { for (const pid of left.filter(alive)) end(pid); });
    const keeper = keeperOf(killed);
    const inFlight = await searchHeldBefore(t, port);
    await profileTo(inFlight.origin);
    const killedSearch = cli.gb(['search', '--file', '-', '--want', 'answer'], { ...agent, stdin: QUESTION });
    await inFlight.held;
    process.kill(killed.pid, 'SIGKILL');
    assert.deepEqual(await killed.exited, { code: null, signal: 'SIGKILL' });
    for (const until = performance.now() + ENDS_WITHIN_MS; await listens(port) && performance.now() < until;) await new Promise((resolve) => { setTimeout(resolve, 10); });
    // A run beside it while its keeper ends what it started: refused, the run named as ending, nothing of it taken away.
    const besideTheEnd = turnedOn(t, environment);
    assert.deepEqual([(await besideTheEnd.ended).code, besideTheEnd.text()], [1, `up: the folder's run is ending, its keeper process ${keeper}'s: run again once it has. ${whose(keeper)}\n`]);
    inFlight.release();
    assert.equal(ok<Found>(await killedSearch, 'the search in flight as the command was killed').answer?.text, 'The models the file names.');
    // Nothing waits for the keeper once the command is killed: it may still be ending as its last line comes, so each process is awaited,
    // then the pipes it holds.
    assert.deepEqual(await killed.remains(left), { alive: [], open: false }, 'none of its processes left, and no pipe of its held open');
    endedInTheirOrder(killed, [['ner', 'TEST the runtime ended'], ['judge', 'TEST the runtime ended'], ['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([await listening(), kept()], [[], KEPT]);
    await sessionsGone(t);

    await profileTo(api);
});

test('the database the walk wrote, under its folder\'s keys, is refused to another folder, which makes its own keys and is left without a name for it; and is found by its own, its address lost', WAITS, async (t) => {
    const { root, folder, settings, scratch, turnedOn, sessionsGone } = world;
    const another = join(root, 'another');
    const refused = turnedOn(t, environment, [another, '--settings', settings]);
    assert.deepEqual([(await refused.ended).code, refused.text()], [1, `up: the database ${scratch.name} holds what the keys of another folder have wrapped, and this one's open none of it; nothing of it is changed. `
        + `Its own folder starts it. For this one, give ${DATABASE_NAME_VARIABLE} the name of an empty one, or none, and one is made\n`]);
    assert.deepEqual(readdirSync(another), ['material']);
    const address = join(folder, 'database-url');
    const was = readFileSync(address, 'utf8');
    assert.equal(readFileSync(join(folder, 'database'), 'utf8'), `${scratch.name}\n`);
    rmSync(address);
    assert.deepEqual([(await ensureDatabase(folder, address)).how, readFileSync(address, 'utf8')], ['found', was]);
    await sessionsGone(t);
});

test('the environment the command gives a process of the product\'s holds none of the release\'s settings and its key\'s file, which it hands the masker alone, as that process\'s own', () => {
    const names = [...Object.values(RELEASE_SETTINGS), MASKER_ENV.releaseKeyFile];
    const kept = { ...process.env };
    Object.assign(process.env, Object.fromEntries(names.map((name) => [name, 'TEST of the environment'])));
    try {
        assert.deepEqual(names.filter((name) => name in environmentOf({})), [], 'none of the environment\'s');
        assert.deepEqual(names.map((name) => environmentOf({ [name]: 'TEST its own' })[name]), names.map(() => 'TEST its own'), 'a process\'s own');
    } finally {
        for (const name of names) delete process.env[name];
        Object.assign(process.env, kept);
    }
});
