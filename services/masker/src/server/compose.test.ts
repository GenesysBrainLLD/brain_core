// The masker's process as main.ts runs it: its configuration from the environment, the NER and the judge each on a Unix socket in a folder only the masker's user writes, and a start refused as one closed line and a
// non-zero exit, in a real child process, its lines read from its stdout, SIGTERM or SIGINT closing it, an error past every catch or a stdout gone one closed line and exit 1. The child's clock
// is the machine's, and each wait here is on a condition with a deadline: what it proves is the process, its exit and its lines, none of them a matter of time.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createPublicKey } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect, createServer as createNetServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MASKER_PATHS, TRACE_HEADER } from '../../../../packages/masker-wire/src/index.ts';
import { CLEAR_WIDTH } from '../../../../packages/seal/src/index.ts';
import { SettingRefused } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { BEARER_DIGEST, CONTENT, IDEMPOTENCY_KEY, MEMORY_ID, ORGANIZATION, PERSON, SPACE, WORKSPACE, wireWrap } from '../calls/testing/world.ts';
import { SecretsRefused } from '../custody/secretStore.ts';
import { provisionDev, writeDevProvision } from '../custody/testing/provision.ts';
import { MaskerKeyUncertified, startCustody } from '../custody/start.ts';
import { MASKER_SECRETS_FILE_ENV } from '../custody/types.ts';
import { clientKey, honestHeader, proofOf, sealEnvelope, sealToKey } from '../envelope/testing/seal.ts';
import { JudgeUnavailable } from '../judge/port.ts';
import { JUDGE_DOUBLE_IDENTITY } from '../judge/testing/judgeDouble.ts';
import { NER_CONFIGURATION, NER_MODEL } from '../ner/model.ts';
import { CHAT_SETTING_NAMES, ChatSettingsRefused } from '../model/chat.ts';
import { RELEASE_SETTING_NAMES } from '../model/release.ts';
import { CHAT_TEST_KEY, CHAT_TEST_MODELS } from '../model/testing/settings.ts';
import { MASKER_ENV, StartRefused, checkedRuntimeSocket, readMaskerConfig, refusalFields, runMasker, type RuntimeSocketRefusal } from './compose.ts';
import { ProcessZoneRefused } from './server.ts';
import { besideItsRuntimes, identityOnceReady } from './runtimeIdentity.ts';
import { keyPem, testIdentity } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { callMasker, testPki, type Pki } from './testing/channel.ts';
import { storeOf } from '../custody/testing/material.ts';

const MAIN = join(import.meta.dirname, 'main.ts');
const UID = process.getuid!();
const RUNTIME = 'TEST runtime for the process suite';
/** The judge's runtime the process is configured with: the double's identity, which the suite's runtimes answer under. */
const JUDGE = JUDGE_DOUBLE_IDENTITY.fingerprint;

/** A short directory of this user: a Unix socket's path is bounded. */
const shortDir = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gbm-')));
    chmodSync(dir, 0o700);
    return dir;
};

const refusal = async (run: () => Promise<unknown>) => {
    try {
        await run();
        return 'passed';
    } catch (error) {
        assert.ok(error instanceof StartRefused, String(error));
        return error.refusal;
    }
};

test('the configuration names every member, a port a port: no loopback mode to name', () => {
    const complete = {
        [MASKER_ENV.anchorFile]: '/a', [MASKER_ENV.tlsCertFile]: '/b', [MASKER_ENV.tlsKeyFile]: '/c', [MASKER_ENV.tlsCaFile]: '/d',
        [MASKER_ENV.nerSocket]: '/e/s', [MASKER_ENV.nerRuntime]: 'r', [MASKER_ENV.judgeSocket]: '/j/s', [MASKER_ENV.judgeRuntime]: JUDGE, [MASKER_ENV.port]: '4443',
        [MASKER_ENV.modelKeyFile]: '/k',
    };
    const config = readMaskerConfig(complete);
    assert.deepEqual([config.judgeSocket, config.judgeRuntime], ['/j/s', JUDGE]);
    assert.equal(config.port, 4443);
    assert.equal(config.host, '127.0.0.1');
    for (const name of Object.keys(complete)) {
        assert.throws(() => readMaskerConfig(Object.fromEntries(Object.entries(complete).filter(([key]) => key !== name))), StartRefused, name);
    }
    for (const port of ['-1', '65536', 'abc', '']) assert.throws(() => readMaskerConfig({ ...complete, [MASKER_ENV.port]: port }), StartRefused, port);
    // The judge's runtime by its fingerprint, 64 hex digits: a runtime's string or another digest is none.
    for (const runtime of [JUDGE.toUpperCase(), JUDGE.slice(1), `${JUDGE}0`, 'mlx==0.32.5', `${JUDGE.slice(0, 63)}g`]) {
        assert.throws(() => readMaskerConfig({ ...complete, [MASKER_ENV.judgeRuntime]: runtime }), StartRefused, runtime);
    }
    // The server's composition names the socket, and never the adapter's other endpoint: the loopback stays the measures'.
    const source = readFileSync(join(import.meta.dirname, 'compose.ts'), 'utf8');
    assert.ok(source.includes('endpoint: { socketPath }') && source.includes('endpoint: { socketPath: judgeSocket }'));
    assert.ok(!/endpoint:\s*\{\s*port/.test(source));
    assert.ok(MASKER_ENV.tlsKeyFile.startsWith('GENESYSBRAIN_MASKER_SECRET'), 'the name of a secret: no file of the core may hold it');
    assert.ok(MASKER_ENV.modelKeyFile.startsWith('GENESYSBRAIN_MASKER_SECRET'), 'the chat model\'s key, a secret\'s name too');
});

test('the edge\'s configuration, all of its names or none: none, no edge; all, the edge, its key a secret\'s name; one missing, or an origin not https and canonical, refused', () => {
    const channel = {
        [MASKER_ENV.anchorFile]: '/a', [MASKER_ENV.tlsCertFile]: '/b', [MASKER_ENV.tlsKeyFile]: '/c', [MASKER_ENV.tlsCaFile]: '/d',
        [MASKER_ENV.nerSocket]: '/e/s', [MASKER_ENV.nerRuntime]: 'r', [MASKER_ENV.judgeSocket]: '/j/s', [MASKER_ENV.judgeRuntime]: JUDGE, [MASKER_ENV.port]: '4443',
        [MASKER_ENV.modelKeyFile]: '/k',
    };
    assert.equal(readMaskerConfig(channel).edge, null, 'no edge name: the internal channel alone');
    const edge = {
        [MASKER_ENV.edgePort]: '8443', [MASKER_ENV.edgeTlsCertFile]: '/f', [MASKER_ENV.edgeTlsKeyFile]: '/g', [MASKER_ENV.edgeOrigin]: 'https://edge.suite.example',
        [MASKER_ENV.edgeIssuer]: 'https://api.suite.example', [MASKER_ENV.coreOrigin]: 'https://core.internal.example:9443',
    };
    assert.deepEqual(readMaskerConfig({ ...channel, ...edge }).edge, {
        port: 8443, host: '127.0.0.1', tlsCertFile: '/f', tlsKeyFile: '/g', publicOrigin: 'https://edge.suite.example', issuer: 'https://api.suite.example',
        coreOrigin: 'https://core.internal.example:9443',
    });
    for (const name of Object.keys(edge)) {
        assert.throws(() => readMaskerConfig({ ...channel, ...Object.fromEntries(Object.entries(edge).filter(([key]) => key !== name)) }), StartRefused, name);
    }
    for (const origin of ['http://edge.suite.example', 'https://edge.suite.example/', 'https://edge.suite.example/mcp', 'edge.suite.example']) {
        assert.throws(() => readMaskerConfig({ ...channel, ...edge, [MASKER_ENV.edgeOrigin]: origin }), StartRefused, origin);
    }
    assert.ok(MASKER_ENV.edgeTlsKeyFile.startsWith('GENESYSBRAIN_MASKER_SECRET'), 'the edge\'s key a secret\'s name: no file of the core may hold it');
});

test('a runtime\'s socket, the NER\'s or the judge\'s, by one rule: its folder this user\'s, written by no one else, its parents too; the start refuses any other by the runtime\'s own code, and hands the adapter the resolved path', async () => {
    for (const code of ['ner_socket_refused', 'judge_socket_refused'] as const satisfies readonly RuntimeSocketRefusal[]) await socketRule(code);
});

async function socketRule(code: RuntimeSocketRefusal): Promise<void> {
    const checkedSocket = (path: string, uid: number) => checkedRuntimeSocket(path, uid, code);
    const root = shortDir();
    try {
        const folder = join(root, 'ner');
        mkdirSync(folder, { mode: 0o700 });
        const socket = join(folder, 's');
        assert.equal(await checkedSocket(socket, UID), socket, 'the permission');
        // Others may read it, and enter: only their writing moves a socket.
        chmodSync(folder, 0o755);
        assert.equal(await checkedSocket(socket, UID), socket);
        // A folder another user can write.
        for (const mode of [0o770, 0o707, 0o777, 0o720]) {
            chmodSync(folder, mode);
            assert.equal(await refusal(() => checkedSocket(socket, UID)), code, mode.toString(8));
        }
        chmodSync(folder, 0o700);
        // A folder that is not this user's: under the system's own parents, /tmp being root's and sticky, so that the folder alone says it.
        const underTheSystem = realpathSync(mkdtempSync('/tmp/gbm-'));
        try {
            chmodSync(underTheSystem, 0o700);
            assert.equal(await checkedSocket(join(underTheSystem, 's'), UID), join(underTheSystem, 's'), 'the control: this user\'s');
            assert.equal(await refusal(() => checkedSocket(join(underTheSystem, 's'), UID + 1)), code);
        } finally {
            rmSync(underTheSystem, { recursive: true, force: true });
        }
        // A parent another user can write: the folder can be moved, and another put in its place.
        chmodSync(root, 0o777);
        assert.equal(await refusal(() => checkedSocket(socket, UID)), code);
        chmodSync(root, 0o1777);
        assert.equal(await checkedSocket(socket, UID), socket, 'sticky, as /tmp is: only an entry\'s owner moves it');
        chmodSync(root, 0o700);
        // A link is read for where it leads.
        const link = join(root, 'link');
        symlinkSync(folder, link);
        assert.equal(await checkedSocket(join(link, 's'), UID), socket);
        // No folder there, a relative path, a path no socket binds, one that is a directory.
        assert.equal(await refusal(() => checkedSocket(join(root, 'none', 's'), UID)), code);
        assert.equal(await refusal(() => checkedSocket('relative/s', UID)), code);
        assert.equal(await refusal(() => checkedSocket(`/${'x'.repeat(200)}/s`, UID)), code);
        assert.equal(await refusal(() => checkedSocket(`${folder}/`, UID)), code);
        // What stands at the path: this user's socket, or nothing else.
        writeFileSync(socket, 'not a socket');
        assert.equal(await refusal(() => checkedSocket(socket, UID)), code);
        rmSync(socket);
        const listening = createNetServer().listen(socket);
        await new Promise((resolve) => listening.once('listening', resolve));
        assert.equal(await checkedSocket(socket, UID), socket);
        await new Promise((resolve) => listening.close(resolve));
    } finally {
        chmodSync(root, 0o700);
        rmSync(root, { recursive: true, force: true });
    }
}

test('a refused start\'s fields: a closed code, the key\'s use, kid and reason, a file\'s code and the judgment\'s reason, never an error\'s text', () => {
    assert.deepEqual(refusalFields(new StartRefused('ner_socket_refused')), { refusal: 'ner_socket_refused' });
    assert.deepEqual(refusalFields(new SettingRefused(MASKER_ENV.tlsCaFile, 'no_root')), { refusal: 'tls_ca_refused', reason: 'no_root' });
    assert.deepEqual(refusalFields(new SettingRefused(MASKER_SECRETS_FILE_ENV, 'linked')), { refusal: 'secrets_file_refused', reason: 'linked' });
    assert.deepEqual(refusalFields(new MaskerKeyUncertified('ingress-p256', 'k'.repeat(43), 'anchor_expired')), { refusal: 'masker_key_uncertified', use: 'ingress-p256', kid: 'k'.repeat(43), reason: 'anchor_expired' });
    assert.deepEqual(refusalFields(new MaskerKeyUncertified('reply-sign-p256', null, 'no_key_in_service')), { refusal: 'masker_key_uncertified', use: 'reply-sign-p256', reason: 'no_key_in_service' });
    assert.deepEqual(refusalFields(new SecretsRefused('secrets_malformed', 'a member')), { refusal: 'secrets_malformed' });
    assert.deepEqual(refusalFields(new ProcessZoneRefused()), { refusal: 'process_zone' });
    assert.deepEqual(refusalFields(new Error(`the text ${PERSON}`)), { refusal: 'internal' });
    assert.deepEqual(refusalFields(Object.assign(new Error('bind'), { code: 'EADDRINUSE' })), { refusal: 'listen_failed' });
    assert.deepEqual(refusalFields(new SettingRefused(MASKER_ENV.modelKeyFile, 'exposed')), { refusal: 'model_key_refused', reason: 'exposed' });
    assert.deepEqual(refusalFields(new ChatSettingsRefused('GENESYSBRAIN_MODEL_ANSWER', 'missing')), { refusal: 'model_settings', setting: 'GENESYSBRAIN_MODEL_ANSWER', reason: 'missing' });
    assert.deepEqual(refusalFields(new ChatSettingsRefused('OPENAI_API_KEY', 'malformed')), { refusal: 'model_key_refused', reason: 'malformed' }, 'the key\'s by its file, never the name it is read under');
});

/** The material a real start reads from its files, in a directory of this user. */
async function filesFor(now: number, dir: string, pki: Pki) {
    const provision = provisionDev({ now });
    const paths = await writeDevProvision(join(dir, 'm'), join(dir, 'r'), provision);
    const [cert, key, ca] = [join(dir, 'cert.pem'), join(dir, 'key.pem'), join(dir, 'ca.pem')];
    writeFileSync(cert, pki.masker.certificate);
    writeFileSync(key, keyPem(pki.masker), { mode: 0o600 });
    writeFileSync(ca, pki.authority.certificate);
    const modelKey = join(dir, 'model-key');
    writeFileSync(modelKey, `${CHAT_TEST_KEY}\n`, { mode: 0o600 });
    return {
        provision, paths, env: {
            [MASKER_SECRETS_FILE_ENV]: paths.secrets, [MASKER_ENV.anchorFile]: paths.anchor, [MASKER_ENV.tlsCertFile]: cert, [MASKER_ENV.tlsKeyFile]: key, [MASKER_ENV.tlsCaFile]: ca,
            [MASKER_ENV.modelKeyFile]: modelKey, ...CHAT_TEST_MODELS,
        } as Record<string, string>,
    };
}

type Child = {
    readonly lines: () => Array<Record<string, unknown>>;
    readonly exit: Promise<number | null>;
    /** Resolves at the next bytes of its stdout, or its end: what a wait on its lines waits for. */
    readonly written: () => Promise<void>;
    readonly kill: () => void;
    readonly signal: (name: NodeJS.Signals) => void;
    /** Its stdout's reader gone. */
    readonly unread: () => void;
    readonly stderr: () => string;
};

/** main.ts in a process of its own, TZ=UTC unless told, nothing inherited but what a Node needs; Node's arguments `before`, its own `after`. */
function child(env: Record<string, string>, before: readonly string[] = [], after: readonly string[] = []): Child {
    const process_ = spawn(process.execPath, [...before, MAIN, ...after], { env: { PATH: process.env.PATH ?? '', TZ: 'UTC', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    process_.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
    process_.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
    const exit = new Promise<number | null>((resolve) => process_.once('close', (code) => resolve(code)));
    return {
        lines: () => out.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>),
        exit,
        written: () => Promise.race([exit.then(() => undefined), new Promise<void>((resolve) => { process_.stdout.once('data', () => resolve()); })]),
        kill: () => { process_.kill('SIGTERM'); },
        signal: (name) => { process_.kill(name); },
        unread: () => { process_.stdout.destroy(); },
        stderr: () => err,
    };
}

/** The line of this event, once it is written; none, once the process has ended. A test's own bound bounds the wait. */
async function lineOf(c: Child, message: string): Promise<Record<string, unknown> | undefined> {
    let ended = false;
    void c.exit.then(() => { ended = true; });
    for (;;) {
        const found = c.lines().find((l) => l.message === message);
        if (found !== undefined || ended) return found;
        await c.written();
    }
}

async function waitForLine(c: Child, message: string): Promise<Record<string, unknown>> {
    const found = await lineOf(c, message);
    if (found === undefined) throw new Error(`no line ${message}: ${JSON.stringify(c.lines())} ${c.stderr()}`);
    return found;
}

/**
 * The runtime's wire on a socket: it finds no name, and says what it is; each path asked kept in `asked`, and, while `held.holding`, its
 * answer held until `held.go` lets it out, `held.asked` told as it comes.
 */
async function runtimeOn(socket: string, asked: string[], held = { holding: false, asked: () => {}, go: [] as Array<() => void> }): Promise<Server> {
    const identity = { model: NER_MODEL.model, revision: NER_MODEL.revision, threshold: NER_MODEL.threshold, labels: NER_MODEL.labelsVersion, runtime: RUNTIME, configuration: NER_CONFIGURATION };
    const runtime: Server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', async () => {
            const { texts } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { texts: string[] };
            asked.push(req.url ?? '');
            if (held.holding) await new Promise<void>((resolve) => { held.go.push(resolve); held.asked(); });
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(req.url === '/v1/detect' ? { identity, spans: texts.map(() => []) } : { identity, types: texts.map(() => null) }));
        });
    });
    await new Promise<void>((resolve) => runtime.listen(socket, resolve));
    return runtime;
}

/** The judge's two settings, its socket in a folder of its own that only this user writes, which no call of the process asks. */
function judgeIn(dir: string): Record<string, string> {
    mkdirSync(join(dir, 'judge'), { mode: 0o700 });
    return { [MASKER_ENV.judgeSocket]: join(dir, 'judge', 's'), [MASKER_ENV.judgeRuntime]: JUDGE };
}

/** The judge's runtime's health on a socket: the double's identity, each request kept in `asked` by its method and path. */
async function judgeOn(socket: string, asked: string[]): Promise<Server> {
    const runtime: Server = createServer((req, res) => {
        asked.push(`${req.method} ${req.url}`);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ status: 'ok', identity: JUDGE_DOUBLE_IDENTITY }));
    });
    await new Promise<void>((resolve) => runtime.listen(socket, resolve));
    return runtime;
}

/** An ingest's call of one text, sealed to the started process's key, its wraps from a custody over the same secrets. */
/** A question's call as the core sends it, sealed under the provision's ingress key: in clear, for an answer, marking `marked`. */
async function markedQuestionCall(provision: Awaited<ReturnType<typeof filesFor>>['provision'], now: number, marked: readonly string[]): Promise<string> {
    const custody = await startCustody({ store: storeOf(JSON.stringify(provision.secrets)), anchor: provision.anchor, clock: () => now * 1000 });
    const root = custody.mintWorkspaceRoot(WORKSPACE);
    const client = clientKey();
    const ingressEntry = provision.secrets.keys['ingress-p256'][0]!;
    const { d: _d, ...publicHalf } = ingressEntry.jwk as { kty: string; crv: string; x: string; y: string; d: string };
    const to = sealToKey(createPublicKey({ key: publicHalf, format: 'jwk' }));
    const header = { ...honestHeader({ ws: WORKSPACE, sp: [SPACE], sid: BEARER_DIGEST, idk: IDEMPOTENCY_KEY, now }), op: 'search', idk: undefined, rpk: clientKey().jwk, consent: { mode: 'clear' } };
    const pad = '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(marked), 'utf8'));
    const envelope = sealEnvelope({ to, header, payload: { question: `Did ${ORGANIZATION} sign?`, spaces: [SPACE], want: 'answer', clear: marked, pad } });
    return JSON.stringify({
        envelope, proof: proofOf(envelope, client), roots: [wireWrap(root)], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 0, off: [] }, vocabulary: { entries: [], keys: [], ids: [], types: '' },
        context: { subject: 'usr_test', workspace: WORKSPACE, spaces: [SPACE], operation: 'search', phase: 'create', sid: BEARER_DIGEST, currentEpoch: 0, clientKey: client.jwk,
            policy: { locale: 'en', forbidden: [], released: ['PERSON', 'ORGANIZATION', 'LOCATION'], key: null, app: null, host: null } },
    });
}

async function ingestCall(provision: Awaited<ReturnType<typeof filesFor>>['provision'], now: number): Promise<string> {
    const custody = await startCustody({ store: storeOf(JSON.stringify(provision.secrets)), anchor: provision.anchor, clock: () => now * 1000 });
    const root = custody.mintWorkspaceRoot(WORKSPACE);
    const epoch = custody.mintSpaceEpochKey(WORKSPACE, SPACE);
    const client = clientKey();
    const ingressEntry = provision.secrets.keys['ingress-p256'][0]!;
    const { d: _d, ...publicHalf } = ingressEntry.jwk as { kty: string; crv: string; x: string; y: string; d: string };
    const to = sealToKey(createPublicKey({ key: publicHalf, format: 'jwk' }));
    const envelope = sealEnvelope({ to, header: honestHeader({ ws: WORKSPACE, sp: [SPACE], sid: BEARER_DIGEST, idk: IDEMPOTENCY_KEY, now }), payload: { memoryId: MEMORY_ID, content: CONTENT } });
    return JSON.stringify({
        envelope, proof: proofOf(envelope, client), roots: [wireWrap(root)], epochKeys: [wireWrap(epoch)], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 0, off: [] },
        context: { subject: 'usr_test', workspace: WORKSPACE, spaces: [SPACE], operation: 'ingest', phase: 'create', sid: BEARER_DIGEST, currentEpoch: 0, clientKey: client.jwk },
    });
}

// @lesson -- red with the release's destination its settings configure left out of the server the process starts (compose.ts, runMasker):
// every marked search refused as configured with none; or with the start refusing a release on the chat's address and key, one account's.
test('@lesson the process: a call through its real NER socket, its line on stdout with the core\'s trace id; a search\'s mark taken, the release its settings configure, on the chat\'s address and key, handed to its server; SIGTERM closing it with a line and exit 0', async () => {
    const dir = shortDir();
    const ner = join(dir, 'ner');
    mkdirSync(ner, { mode: 0o700 });
    const socket = join(ner, 's');
    const asked: string[] = [];
    const runtime = await runtimeOn(socket, asked);
    const pki = testPki();
    const now = Math.floor(Date.now() / 1000);
    const { env, provision } = await filesFor(now, dir, pki);
    // The release on the chat's account: the chat's address and its key's file.
    const chatAddress = 'https://models.suite.example/v1';
    const release = {
        OPENAI_BASE_URL: chatAddress, GENESYSBRAIN_RELEASE_DESTINATION: 'suite-destination', GENESYSBRAIN_RELEASE_BASE_URL: chatAddress, GENESYSBRAIN_RELEASE_MODEL: 'gpt-5.6-terra',
        GENESYSBRAIN_RELEASE_CACHE: 'none_declared', GENESYSBRAIN_RELEASE_RETENTION_DAYS: '30', [MASKER_ENV.releaseKeyFile]: env[MASKER_ENV.modelKeyFile]!,
    };
    const running = child({ ...env, ...release, [MASKER_ENV.nerSocket]: socket, [MASKER_ENV.nerRuntime]: RUNTIME, ...judgeIn(dir), [MASKER_ENV.port]: '0' });
    try {
        const started = await waitForLine(running, 'masker_started');
        assert.equal(started.env, 'dev');
        // The port it took, 0 asked: its line says it.
        const port = started.port as number;
        assert.ok(Number.isSafeInteger(port) && port > 0);
        // The wraps come from a custody over the same secrets: the child opens what its K_wrap sealed.
        const trace = 'cd'.repeat(16);
        const body = await ingestCall(provision, now);
        const answer = await callMasker(pki, port, { path: MASKER_PATHS.ingestMask, body, headers: { [TRACE_HEADER]: trace } });
        assert.ok(!answer.refused, JSON.stringify(answer));
        assert.equal(answer.status, 200, `${answer.body} ${JSON.stringify(running.lines())}`);
        assert.ok(asked.includes('/v1/detect'), `the runtime was asked over its socket: ${asked}`);
        const line = await waitForLine(running, 'masker_call_answered');
        assert.equal(line['logging.googleapis.com/trace'], trace);
        const first = PERSON.split(' ')[0]!;
        assert.ok(CONTENT.includes(first) && !JSON.stringify(running.lines()).includes(first), 'no content on stdout, the content holding the name scanned');
        const marked = await callMasker(pki, port, { path: MASKER_PATHS.questionMask, body: await markedQuestionCall(provision, now, [ORGANIZATION]) });
        assert.ok(!marked.refused, JSON.stringify(marked));
        assert.equal(marked.status, 200, marked.body);
        assert.equal((JSON.parse(marked.body) as { marks: number }).marks, 1, 'the mark taken: a destination configured');
        const other = await callMasker(pki, port, { path: MASKER_PATHS.ingestMask, body, as: null });
        assert.ok(other.refused, 'the process\'s listener holds the channel too');
        running.kill();
        assert.equal(await running.exit, 0, running.stderr());
        const stopped = running.lines().find((l) => l.message === 'masker_stopped')!;
        assert.equal(stopped.why, 'terminated');
        assert.equal(running.stderr(), '', 'nothing on stderr');
    } finally {
        running.kill();
        await running.exit;
        await new Promise((resolve) => runtime.close(resolve));
        rmSync(dir, { recursive: true, force: true });
    }
});

/** The NER's runtime as a deploy starts it beside the masker: its health says no identity for its first `loading` looks, as while it loads, then its own. */
async function loadingNerOn(socket: string, loading: number): Promise<Server> {
    const identity = { model: NER_MODEL.model, revision: NER_MODEL.revision, threshold: NER_MODEL.threshold, labels: NER_MODEL.labelsVersion, runtime: RUNTIME, configuration: NER_CONFIGURATION };
    let looks = 0;
    const runtime: Server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
            res.setHeader('content-type', 'application/json');
            if (req.url === '/health') {
                looks += 1;
                res.statusCode = looks <= loading ? 503 : 200;
                res.end(JSON.stringify(looks <= loading ? { status: 'loading' } : { status: 'ok', identity }));
                return;
            }
            const { texts } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { texts: string[] };
            res.end(JSON.stringify(req.url === '/v1/detect' ? { identity, spans: texts.map(() => []) } : { identity, types: texts.map(() => null) }));
        });
    });
    await new Promise<void>((resolve) => runtime.listen(socket, resolve));
    return runtime;
}

// @lesson -- red with the entry's argument read nowhere, or a runtime's identity the environment gives kept over what the runtime says
// (runtimeIdentity.ts, besideItsRuntimes): the NER's setting given wrong, the call through it refused; and red with a stop told while a
// runtime still loads left waiting for it, or taken for a start: a deploy's stop of a masker whose runtimes have not loaded.
test('@lesson beside its runtimes, as a deploy starts it: the masker waits for the NER that loads, takes each runtime\'s identity as it says it, a given one replaced, and answers a call through it; a stop told while a runtime still loads ends it at once, exit 0, nothing written', async () => {
    const dir = shortDir();
    const ner = join(dir, 'ner');
    mkdirSync(ner, { mode: 0o700 });
    mkdirSync(join(dir, 'judge'), { mode: 0o700 });
    const [socket, judgeSocket] = [join(ner, 's'), join(dir, 'judge', 's')];
    const servers: Server[] = [];
    const children: Child[] = [];
    try {
        servers.push(await loadingNerOn(socket, 3), await judgeOn(judgeSocket, []));
        const pki = testPki();
        const now = Math.floor(Date.now() / 1000);
        const { env, provision } = await filesFor(now, dir, pki);
        const sockets = { [MASKER_ENV.nerSocket]: socket, [MASKER_ENV.judgeSocket]: judgeSocket, [MASKER_ENV.port]: '0' };
        const running = child({ ...env, ...sockets, [MASKER_ENV.nerRuntime]: 'TEST given, not what the runtime says' }, [], ['--beside-its-runtimes']);
        children.push(running);
        const started = await waitForLine(running, 'masker_started');
        const answer = await callMasker(pki, started.port as number, { path: MASKER_PATHS.ingestMask, body: await ingestCall(provision, now) });
        assert.ok(!answer.refused, JSON.stringify(answer));
        assert.equal(answer.status, 200, `held to what the NER says: ${answer.body} ${JSON.stringify(running.lines())}`);
        running.kill();
        assert.equal(await running.exit, 0, running.stderr());

        // The NER that never loads, under a deploy's stop: no start, no line.
        await new Promise((resolve) => servers.shift()!.close(resolve));
        rmSync(socket, { force: true });
        servers.push(await loadingNerOn(socket, Infinity));
        // A runtime that says none within the wait leaves its setting unset, a given one too, which the start refuses by its name.
        const given = { ...sockets, [MASKER_ENV.nerRuntime]: 'TEST given', [MASKER_ENV.judgeRuntime]: 'TEST given' };
        const left = await besideItsRuntimes(given, new AbortController().signal, 600);
        assert.deepEqual([left[MASKER_ENV.nerRuntime], left[MASKER_ENV.judgeRuntime], left[MASKER_ENV.nerSocket]], [undefined, JUDGE, socket]);
        const waiting = child({ ...env, ...sockets }, [], ['--beside-its-runtimes']);
        children.push(waiting);
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        assert.equal(waiting.lines().length, 0, `nothing started while the NER loads: ${waiting.stderr()}`);
        const told = performance.now();
        waiting.kill();
        assert.equal(await waiting.exit, 0, waiting.stderr());
        assert.ok(performance.now() - told < 2_000, `ended at once: ${performance.now() - told} ms`);
        assert.deepEqual([waiting.lines(), waiting.stderr()], [[], ''], 'nothing written');
    } finally {
        for (const c of children) {
            c.signal('SIGKILL');
            await c.exit;
        }
        for (const server of servers) {
            server.closeAllConnections();
            await new Promise((resolve) => server.close(resolve));
        }
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with a runtime's look bounded by neither the wait's end nor the stop (runtimeIdentity.ts, identityOnceReady): an answer begun
// within the wait and ended past it is taken, and a stop told meanwhile waits for it.
test('a runtime\'s answer begun within the wait and ended past it is none, at the wait\'s end; within the wait, taken; a stop told while a look waits, or between two, ends it at once', async () => {
    const dir = shortDir();
    const socket = join(dir, 's');
    const server = createServer((_request, response) => { setTimeout(() => response.end(JSON.stringify({ identity: { runtime: 'TEST late' } })), 1_000); });
    try {
        await new Promise<void>((resolve) => { server.listen(socket, resolve); });
        const late = performance.now();
        assert.equal(await identityOnceReady(socket, 'runtime', 100), null);
        assert.ok(performance.now() - late < 600, `ended at the wait's end: ${performance.now() - late} ms`);
        assert.equal(await identityOnceReady(socket, 'runtime', 3_000), 'TEST late', 'the control: within its wait, taken');
        const stop = new AbortController();
        const stopping = identityOnceReady(socket, 'runtime', 5_000, stop.signal);
        setTimeout(() => stop.abort(), 50);
        const told = performance.now();
        assert.equal(await stopping, null);
        assert.ok(performance.now() - told < 600, `ended at the stop: ${performance.now() - told} ms`);
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => { server.close(resolve); });
        rmSync(dir, { recursive: true, force: true });
    }
    // A runtime that still loads, its answer at once: the masker between two looks, told to stop, stops at once.
    const loading = shortDir();
    const loads = createServer((_request, response) => { response.end(JSON.stringify({ identity: null })); });
    try {
        await new Promise<void>((resolve) => { loads.listen(join(loading, 's'), resolve); });
        const stop = new AbortController();
        const stopping = identityOnceReady(join(loading, 's'), 'runtime', 5_000, stop.signal);
        await new Promise((resolve) => { setTimeout(resolve, 50); });
        const told = performance.now();
        stop.abort();
        assert.equal(await stopping, null);
        assert.ok(performance.now() - told < 150, `ended between two looks at the stop: ${performance.now() - told} ms`);
    } finally {
        loads.closeAllConnections();
        await new Promise((resolve) => { loads.close(resolve); });
        rmSync(loading, { recursive: true, force: true });
    }
});

// @lesson -- red with a SIGINT taken for the end where a preload held it before (packages/line-writer, ownTheEnd): under ./tools/up a
// Ctrl-C ends the masker beside the core, which asks it what it has in flight. Its control: SIGINT with no preload, the end.
test('@lesson the process ends as the core\'s do: SIGINT with a call in flight, the call answered, a line and exit 0; one a preload held before left to it, a call answered after it, and SIGTERM the end; a stdout whose reader has gone, one closed line on the stderr and exit 1; an error nothing caught, one closed line and exit 1, never its message or its stack', async () => {
    const dir = shortDir();
    const ner = join(dir, 'ner');
    mkdirSync(ner, { mode: 0o700 });
    const socket = join(ner, 's');
    const held = { holding: false, asked: () => {}, go: [] as Array<() => void> };
    const runtime = await runtimeOn(socket, [], held);
    const pki = testPki();
    const now = Math.floor(Date.now() / 1000);
    const { env, provision } = await filesFor(now, dir, pki);
    const environment = { ...env, [MASKER_ENV.nerSocket]: socket, [MASKER_ENV.nerRuntime]: RUNTIME, ...judgeIn(dir), [MASKER_ENV.port]: '0' };
    const running: Child[] = [];
    const started = async (before: readonly string[] = []) => {
        const one = child(environment, before);
        running.push(one);
        return { one, port: (await waitForLine(one, 'masker_started')).port as number };
    };
    try {
        // A terminal's Ctrl-C while a call waits at the NER: no call taken more, that one answered.
        const flying = await started();
        const atTheNer = new Promise<void>((resolve) => { Object.assign(held, { holding: true, asked: resolve }); });
        const answered = callMasker(pki, flying.port, { path: MASKER_PATHS.ingestMask, body: await ingestCall(provision, now) });
        await atTheNer;
        flying.one.signal('SIGINT');
        for (const until = Date.now() + 10_000; await new Promise<boolean>((resolve) => {
            connect(flying.port, '127.0.0.1').once('connect', function (this: Socket) { this.destroy(); resolve(true); }).once('error', () => resolve(false));
        });) {
            assert.ok(Date.now() < until, 'told by SIGINT, it takes no call more');
            await new Promise((resolve) => { setTimeout(resolve, 10); });
        }
        held.holding = false;
        for (const go of held.go.splice(0)) go();
        const answer = await answered;
        assert.ok(!answer.refused && answer.status === 200, JSON.stringify(answer));
        assert.equal(await flying.one.exit, 0, flying.one.stderr());
        assert.deepEqual([flying.one.lines().at(-1)?.message, flying.one.stderr()], ['masker_stopped', '']);
        // Its stdout's reader gone: the line of the next call finds none.
        const unread = await started();
        unread.one.unread();
        await callMasker(pki, unread.port, { path: MASKER_PATHS.ingestMask, body: await ingestCall(provision, now) }).catch(() => {});
        assert.equal(await unread.one.exit, 1);
        const said = unread.one.stderr().trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
        assert.deepEqual(said.map(({ severity, message, why }) => [severity, message, why]), [['CRITICAL', 'masker_failed', 'stdout']]);
        // An error past every catch.
        const failing = await started(['--import', `data:text/javascript,${encodeURIComponent('process.on("SIGUSR2", () => { throw new TypeError("MARK of the error"); });')}`]);
        failing.one.signal('SIGUSR2');
        assert.equal(await failing.one.exit, 1);
        const last = failing.one.lines().at(-1);
        assert.deepEqual([last?.severity, last?.message, last?.why, failing.one.stderr()], ['CRITICAL', 'masker_failed', 'uncaught', '']);
        assert.ok(!JSON.stringify(failing.one.lines()).includes('MARK of the error'));
        // A SIGINT a preload held before, as ./tools/up's: no end. SIGUSR2, sent after it and heard after it, says when it was heard.
        const preloaded = await started(['--import', `data:text/javascript,${encodeURIComponent('process.on("SIGINT", () => {}); process.on("SIGUSR2", () => { process.stderr.write("TEST heard\\n"); });')}`]);
        preloaded.one.signal('SIGINT');
        preloaded.one.signal('SIGUSR2');
        let gone = false;
        void preloaded.one.exit.then(() => { gone = true; });
        for (const until = Date.now() + 10_000; !gone && !preloaded.one.stderr().includes('TEST heard');) {
            assert.ok(Date.now() < until, 'SIGUSR2 heard');
            await new Promise((resolve) => { setTimeout(resolve, 10); });
        }
        assert.equal(gone, false, 'a SIGINT a preload held ended the process');
        const after = await callMasker(pki, preloaded.port, { path: MASKER_PATHS.ingestMask, body: await ingestCall(provision, now) });
        assert.ok(!after.refused && after.status === 200, `a call after the SIGINT, answered: ${JSON.stringify(after)}`);
        preloaded.one.signal('SIGTERM');
        assert.equal(await preloaded.one.exit, 0, preloaded.one.stderr());
        assert.equal(preloaded.one.lines().at(-1)?.message, 'masker_stopped');
    } finally {
        for (const one of running) {
            one.signal('SIGKILL');
            await one.exit;
        }
        await new Promise((resolve) => runtime.close(resolve));
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a start refused in the process: one closed line, a non-zero exit, nothing on stderr, never a key: the key without its certificate, an exposed file, the NER\'s folder, the judge\'s, the zone', async () => {
    const dir = shortDir();
    try {
        const pki = testPki();
        const ner = join(dir, 'ner');
        mkdirSync(ner, { mode: 0o700 });
        const socket = join(ner, 's');
        const judge = judgeIn(dir);
        const runtime = { [MASKER_ENV.nerSocket]: socket, [MASKER_ENV.nerRuntime]: RUNTIME, ...judge, [MASKER_ENV.port]: '0' };
        // Expired since 2001: the anchor it is given vouches for nothing the file holds.
        const expired = await filesFor(1_000_000_000, join(dir, 'expired'), pki);
        const refusedBy = async (env: Record<string, string>) => {
            const c = child(env);
            // One that starts where it should have been refused is told to stop: a red, and no process left behind it.
            if (await lineOf(c, 'masker_started') !== undefined) c.kill();
            const code = await c.exit;
            return { code, lines: c.lines(), stderr: c.stderr() };
        };
        const uncertified = await refusedBy({ ...expired.env, ...runtime });
        assert.equal(uncertified.code, 1);
        assert.equal(uncertified.stderr, '');
        assert.equal(uncertified.lines.length, 1);
        const line = uncertified.lines[0]!;
        assert.deepEqual([line.message, line.severity, line.refusal, line.use, line.reason], ['masker_start_refused', 'CRITICAL', 'masker_key_uncertified', 'ingress-p256', 'anchor_expired']);
        assert.equal(line.kid, expired.provision.secrets.keys['ingress-p256'][0]!.kid);
        // No key, no certificate, nothing of the secrets' document on it.
        const secrets = JSON.stringify(expired.provision.secrets);
        assert.ok(!secrets.includes(JSON.stringify(line)), 'the line is not the document');
        for (const entry of expired.provision.secrets.keys['ingress-p256']) assert.ok(!JSON.stringify(line).includes((entry.jwk as { d: string }).d));
        const healthy = await filesFor(Math.floor(Date.now() / 1000), join(dir, 'healthy'), pki);
        const twoLines = join(dir, 'two-lines');
        writeFileSync(twoLines, `${CHAT_TEST_KEY}\n${CHAT_TEST_KEY}\n`, { mode: 0o600 });
        const blank = join(dir, 'blank');
        writeFileSync(blank, `${CHAT_TEST_KEY.slice(0, 20)} ${CHAT_TEST_KEY.slice(20)}\n`, { mode: 0o600 });
        const withoutKeyFile = Object.fromEntries(Object.entries(healthy.env).filter(([name]) => name !== MASKER_ENV.modelKeyFile));
        const cases: ReadonlyArray<readonly [string, Record<string, string>, readonly [string, string?], (() => void)?, (() => void)?]> = [
            ['a secret store the group can read', { ...healthy.env, ...runtime }, ['secrets_file_refused', 'exposed'], () => chmodSync(healthy.paths.secrets, 0o640), () => chmodSync(healthy.paths.secrets, 0o600)],
            ['no secret store', { ...healthy.env, ...runtime, [MASKER_SECRETS_FILE_ENV]: join(dir, 'none') }, ['secrets_file_refused', 'unreadable']],
            ['a key file the group can read', { ...healthy.env, ...runtime }, ['tls_key_refused', 'exposed'], () => chmodSync(healthy.env[MASKER_ENV.tlsKeyFile]!, 0o640), () => chmodSync(healthy.env[MASKER_ENV.tlsKeyFile]!, 0o600)],
            ['no certificate file', { ...healthy.env, ...runtime, [MASKER_ENV.tlsCertFile]: join(dir, 'none') }, ['tls_cert_refused', 'unreadable']],
            ['no anchor file', { ...healthy.env, ...runtime, [MASKER_ENV.anchorFile]: join(dir, 'none') }, ['anchor_refused', 'unreadable']],
            ['an anchor file of no anchor', { ...healthy.env, ...runtime, [MASKER_ENV.anchorFile]: healthy.env[MASKER_ENV.tlsCertFile]! }, ['anchor_refused', 'malformed']],
            ['a certificate that is no PEM', { ...healthy.env, ...runtime, [MASKER_ENV.tlsCertFile]: healthy.paths.anchor }, ['tls_cert_refused', 'malformed']],
            ['the NER\'s folder another user writes', { ...healthy.env, ...runtime }, ['ner_socket_refused'], () => chmodSync(ner, 0o770), () => chmodSync(ner, 0o700)],
            ['the judge\'s folder another user writes', { ...healthy.env, ...runtime }, ['judge_socket_refused'], () => chmodSync(join(dir, 'judge'), 0o770), () => chmodSync(join(dir, 'judge'), 0o700)],
            ['a judge\'s socket that is a file', { ...healthy.env, ...runtime, [MASKER_ENV.judgeSocket]: healthy.paths.anchor }, ['judge_socket_refused']],
            ['a judge\'s runtime that is no fingerprint', { ...healthy.env, ...runtime, [MASKER_ENV.judgeRuntime]: RUNTIME }, ['configuration']],
            ['no judge', { ...healthy.env, [MASKER_ENV.nerSocket]: socket, [MASKER_ENV.nerRuntime]: RUNTIME, [MASKER_ENV.port]: '0' }, ['configuration']],
            ['no port', { ...healthy.env, [MASKER_ENV.nerSocket]: socket, [MASKER_ENV.nerRuntime]: RUNTIME, ...judge }, ['configuration']],
            ['another zone', { ...healthy.env, ...runtime, TZ: 'Europe/Rome' }, ['process_zone']],
            ['a chat model\'s key file the group can read', { ...healthy.env, ...runtime }, ['model_key_refused', 'exposed'], () => chmodSync(healthy.env[MASKER_ENV.modelKeyFile]!, 0o640), () => chmodSync(healthy.env[MASKER_ENV.modelKeyFile]!, 0o600)],
            ['a chat model\'s key of two lines', { ...healthy.env, ...runtime, [MASKER_ENV.modelKeyFile]: twoLines }, ['model_key_refused', 'malformed']],
            ['a chat model\'s key with a blank in it', { ...healthy.env, ...runtime, [MASKER_ENV.modelKeyFile]: blank }, ['model_key_refused', 'malformed']],
            // @lesson -- red where the masker reads its chat model's key of the environment, as OPENAI_API_KEY: a key a deployment puts
            // there, and in no file, starts it. The key is its file's alone, as the core's is (services/core/src/model/policy.ts).
            ['the key in the environment and no file', { ...withoutKeyFile, ...runtime, OPENAI_API_KEY: CHAT_TEST_KEY }, ['configuration']],
        ];
        for (const [name, env, [code, reason], before, after] of cases) {
            before?.();
            const outcome = await refusedBy(env);
            after?.();
            assert.equal(outcome.code, 1, name);
            assert.deepEqual([outcome.lines.length, outcome.lines[0]?.message, outcome.lines[0]?.refusal, outcome.lines[0]?.reason, outcome.stderr], [1, 'masker_start_refused', code, reason, ''], name);
            for (const run of [CHAT_TEST_KEY.slice(8, 20), CHAT_TEST_KEY.slice(20)]) assert.ok(!JSON.stringify(outcome.lines).includes(run), `${name}: no line holds the key`);
        }
        // A model's setting, refused by its name and the client's reason: never its value, nor the key.
        for (const [what, env, setting, reason] of [
            ['no answer\'s model', { ...healthy.env, ...runtime, GENESYSBRAIN_MODEL_ANSWER: '' }, 'GENESYSBRAIN_MODEL_ANSWER', 'missing'],
            ['a reasoning\'s model of the embeddings', { ...healthy.env, ...runtime, GENESYSBRAIN_MODEL_REASON: 'text-embedding-3-large' }, 'GENESYSBRAIN_MODEL_REASON', 'wrong_surface'],
            ['an address of plain http off the loopback', { ...healthy.env, ...runtime, OPENAI_BASE_URL: 'http://models.suite.example' }, 'OPENAI_BASE_URL', 'not_https'],
        ] as const) {
            const outcome = await refusedBy(env);
            assert.deepEqual([outcome.code, outcome.lines.map(({ message, refusal, setting: named, reason: why }) => [message, refusal, named, why]), outcome.stderr],
                [1, [['masker_start_refused', 'model_settings', setting, reason]], ''], what);
            assert.ok(!JSON.stringify(outcome.lines).includes(CHAT_TEST_KEY.slice(8, 20)), `${what}: no line holds the key`);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the process hands its server a judge on the socket its environment names, held to the fingerprint it names: that runtime\'s health read under it, another fingerprint unavailable', async () => {
    const dir = shortDir();
    try {
        mkdirSync(join(dir, 'ner'), { mode: 0o700 });
        const judge = judgeIn(dir);
        const asked: string[] = [];
        const runtime = await judgeOn(judge[MASKER_ENV.judgeSocket]!, asked);
        const { env } = await filesFor(Math.floor(Date.now() / 1000), dir, testPki());
        const environment = { ...env, [MASKER_ENV.nerSocket]: join(dir, 'ner', 's'), [MASKER_ENV.nerRuntime]: RUNTIME, ...judge, [MASKER_ENV.port]: '0' };
        try {
            for (const [fingerprint, read] of [[JUDGE, true], ['e'.repeat(64), false]] as const) {
                let judged: unknown = 'not asked';
                const code = await runMasker({
                    environment: { ...environment, [MASKER_ENV.judgeRuntime]: fingerprint }, uid: UID, sink: { write: () => {} },
                    started: (server) => {
                        void server.judge.identity(AbortSignal.timeout(10_000)).then((identity) => { judged = identity; }, (error: unknown) => { judged = error; }).finally(() => server.close());
                    },
                });
                assert.equal(code, 0, fingerprint);
                if (read) assert.deepEqual(judged, JUDGE_DOUBLE_IDENTITY, 'the runtime of the socket named, its identity under the fingerprint named');
                else assert.ok(judged instanceof JudgeUnavailable, `another fingerprint: ${String(judged)}`);
            }
            assert.deepEqual(asked, ['GET /health', 'GET /health'], 'asked over the socket the environment names, and by nothing else');
        } finally {
            await new Promise((resolve) => runtime.close(resolve));
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with the start reading the edge's names twice, once to learn whether one is given and once for its value, and its host
// not at all where no edge is: each name the masker declares read once at its start, given or not, as the core's (process/settings.test.ts).
test('@lesson each setting the masker declares is read once at its start, given or not -- its own, its secrets\', the chat model\'s, the release\'s -- and nothing beside them; the chat\'s and the release\'s taken by their value, each of a wrong form refused by its name', async () => {
    const dir = shortDir();
    try {
        mkdirSync(join(dir, 'ner'), { mode: 0o700 });
        const { env } = await filesFor(Math.floor(Date.now() / 1000), dir, testPki());
        const host = testIdentity({ commonName: 'localhost', issuer: testIdentity({ commonName: 'TEST localhost authority' }), dnsName: 'localhost' });
        const [edgeCert, edgeKey, releaseKey] = [join(dir, 'edge.pem'), join(dir, 'edge-key.pem'), join(dir, 'release-key')];
        writeFileSync(edgeCert, host.certificate);
        writeFileSync(edgeKey, keyPem(host), { mode: 0o600 });
        writeFileSync(releaseKey, 'sk-TEST-release-0123456789abcdefghijklmnop\n', { mode: 0o600 });
        const channel = { ...env, [MASKER_ENV.nerSocket]: join(dir, 'ner', 's'), [MASKER_ENV.nerRuntime]: RUNTIME, ...judgeIn(dir), [MASKER_ENV.port]: '0' };
        const every = {
            ...channel, [MASKER_ENV.edgePort]: '0', [MASKER_ENV.edgeTlsCertFile]: edgeCert, [MASKER_ENV.edgeTlsKeyFile]: edgeKey, [MASKER_ENV.edgeOrigin]: 'https://localhost',
            [MASKER_ENV.edgeIssuer]: 'https://api.suite.example', [MASKER_ENV.coreOrigin]: 'https://127.0.0.1:9', [MASKER_ENV.releaseKeyFile]: releaseKey,
            GENESYSBRAIN_RELEASE_DESTINATION: 'suite-destination', GENESYSBRAIN_RELEASE_BASE_URL: 'https://release.suite.example/v1', GENESYSBRAIN_RELEASE_MODEL: 'gpt-5.6-terra',
            GENESYSBRAIN_RELEASE_CACHE: 'none_declared', GENESYSBRAIN_RELEASE_RETENTION_DAYS: '30',
        };
        const started = async (environment: Record<string, string>) => {
            let text = '';
            const code = await runMasker({ environment, uid: UID, sink: { write: (line: string) => { text += line; } }, started: (server) => { void server.close(); } });
            return { code, text, lines: text.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>) };
        };
        const declared = [...Object.values(MASKER_ENV), MASKER_SECRETS_FILE_ENV, ...CHAT_SETTING_NAMES, ...RELEASE_SETTING_NAMES];
        for (const [what, environment] of [['every one given', every], ['the channel alone', channel]] as const) {
            const reads = new Map<string, number>();
            const recorded = new Proxy({ ...environment }, { get(target, key) {
                if (typeof key === 'string') reads.set(key, (reads.get(key) ?? 0) + 1);
                return Reflect.get(target, key);
            } });
            const run = await started(recorded);
            assert.equal(run.code, 0, `${what}: ${run.text}`);
            assert.deepEqual(run.lines.map((line) => line.message), what === 'every one given' ? ['masker_started', 'masker_edge_started', 'masker_stopped'] : ['masker_started', 'masker_stopped']);
            assert.deepEqual([declared.filter((name) => reads.get(name) !== 1), [...reads.keys()].filter((name) => !declared.includes(name))], [[], []], what);
        }
        for (const name of [...CHAT_SETTING_NAMES, ...RELEASE_SETTING_NAMES]) {
            const run = await started({ ...every, [name]: '\t' });
            assert.deepEqual([run.code, run.lines[0]?.setting], [1, name], name);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
