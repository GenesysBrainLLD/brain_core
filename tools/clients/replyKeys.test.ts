// The reply-signing keys' rereads across the clients of one process and across runs, through the TypeScript SDK and the CLI's stores
// (docs/architecture/formats/anchor.md, "The reply-signing key, by kid"): clients built with no coordinator and no fetch of their own share one
// reread of a core, each taking what was read against its own anchor and state; the CLI's store keeps what the anchor admits, of a
// reread and of what it held; a rotation a reread brings, a client's own or another's, raises the anchor's state in each client's store
// at once, and a new run reads it back; a certificate read before its start is taken at its start, and saved then. The core is a server
// of the suite's on 127.0.0.1, its certificates and its sealed search's rendering its own, TEST material; the clock is the suite's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import fs, { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createServer, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROFILE_ANCHOR, anchorStateFile, certificatesFile, readAnchor, readConfig, readManifest } from '../../apps/cli/src/profile.ts';
import { parseCertificate, thumbprint, type CertificateDocument } from '../../packages/anchor/src/index.ts';
import { certify, jwkOf, mintTestAnchor, mintTestRoot, signRevocation } from '../../packages/anchor/src/testing/testAnchor.ts';
import { SharedRereads } from '../../packages/client/src/anchor.ts';
import { encodeFrame, encryptReply, readEnvelope, sealRendered, slotOf, type ReplySigner } from '../../packages/seal/src/index.ts';
import { CLIENT_STEPS, GenesysBrain, GenesysBrainError, MCP_PROTOCOL_VERSION, PROBLEMS, Secret, exportClientKey, generateClientKey, mergedAnchorState, type AnchorStateStore, type Certificates, type ClientOptions } from '../../packages/sdk/src/index.ts';
import type { AnchorStateSnapshot } from '../../packages/client/src/anchor.ts';
import { main } from '../../apps/cli/src/main.ts';

const NOW_MS = 1_800_000_000_000;
const NOW = NOW_MS / 1000;
const DAY = 86_400;
const PROJECT = `prj_${'1'.repeat(24)}`;
const SPACE = `space_${'2'.repeat(24)}`;
const PERSON = '[PERSON_1a2b3c4d5e6f7081]';
const FAMILIES = ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN', 'AMOUNT', 'ADDRESS', 'DOB', 'CARD'];
const CLEAR = { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: Object.fromEntries(FAMILIES.map((family) => [family, { exit: 'on_request' }])) };
const credential = { kind: 'apiKey' as const, bearer: new Secret(`gbk_TEST${randomBytes(30).toString('base64url')}`), clientKey: await generateClientKey() };

/** A TEST anchor and the masker's keys it certifies, each with its signer. */
function material() {
    const roots = mintTestAnchor();
    const key = (use: 'ingress-p256' | 'reply-sign-p256', ver: number, minVer = ver, nbf = NOW - DAY, env: 'dev' | 'prod' = 'dev') => {
        const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const cert = certify(roots.principal, publicKey, { env, use, ver, minVer, nbf, exp: NOW + DAY });
        const kid = parseCertificate(cert).body.kid;
        const signer: ReplySigner = { kid, sign: (bytes) => sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' }) };
        return { cert, kid, signer };
    };
    return { roots, key };
}

/** A key no certificate names: a forged head's. */
function forger(): ReplySigner {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return { kid: thumbprint(jwkOf(publicKey)), sign: (bytes) => sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' }) };
}

/** The suite's core on 127.0.0.1: the certificates `served` gives, or its status; a sealed search's rows, or a turn's, rendered and signed by `signer`. */
async function coreOf(t: TestContext, state: { served: CertificateDocument; failing?: boolean; signer: ReplySigner }) {
    const counts = { reads: 0 };
    const bodyOf = (request: IncomingMessage) => new Promise<string>((resolve) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    const server = createServer((request, response) => {
        void bodyOf(request).then((body) => {
            if (request.url === '/v1/masker/certificates') {
                counts.reads += 1;
                response.writeHead(state.failing === true ? 503 : 200, { 'content-type': 'application/json' });
                response.end(JSON.stringify(state.failing === true ? { type: '/v1/problems/unavailable', title: 'unavailable', status: 503, code: 'unavailable', action: 'retry', retryable: true } : state.served));
                return;
            }
            const envelope = readEnvelope(body);
            if (!envelope.ok || envelope.header.rpk === undefined) throw new Error('TEST: a sealed request alone');
            const proof = String(request.headers['gb-envelope-proof']);
            const plaintext = JSON.stringify({ data: [{ text: `TEST ${PERSON} signed.`, writtenAt: '2027-01-15', order: 1, source: 'document', speaker: 'person', mine: false, app: null, host: null, version: 1,
                day: '2027-01-15', dayIs: 'bound', displaced: null, alsoSaid: [] }], partial: false, presentation: CLEAR });
            const operationId = String(request.url).endsWith('/messages') ? 'sendMessage' : 'search';
            const reply = encryptReply({ replyKey: envelope.header.rpk, operationId, proof, plaintext });
            const frame = encodeFrame([{ place: 'text', index: 0, slots: [slotOf(PERSON, { value: 'TEST Zorabel Nuvvik' })] }]);
            const rendered = sealRendered({ replyKey: envelope.header.rpk, operationId, proof, result: plaintext, frame }, state.signer);
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(JSON.stringify({ reply, rendered }));
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    return { connect: `http://127.0.0.1:${address.port}`, counts };
}

/** An origin of its own for each test: the process's coordinators are by origin, so that no test's reread is another's. */
const originOf = () => `https://api-${randomBytes(4).toString('hex')}.test.example`;

const searched = (client: GenesysBrain) => client.search({ projectId: PROJECT, spaces: [SPACE], question: 'TEST who signed?', consent: { mode: 'clear' } })
    .then((result) => {
        const shown = result.data[0]?.values?.[0];
        return shown !== undefined && 'value' in shown ? String(shown.value) : 'nothing shown';
    }, (error: unknown) => (error instanceof GenesysBrainError ? error.code : String(error)));

function stateFolder(t: TestContext): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-reply-keys-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** The lock of the file at `path` held by the run of `pid`, as a run takes it: its own file, linked under the lock's name; its release. */
function heldLock(path: string, pid: number): () => void {
    const own = `${path}.lock.${pid}.${randomBytes(6).toString('hex')}.next`;
    fs.writeFileSync(own, '');
    fs.linkSync(own, `${path}.lock`);
    return () => { rmSync(`${path}.lock`, { force: true }); rmSync(own, { force: true }); };
}

// @lesson -- red with a call that ends on the refusal of the certificates' read its reply needs saying that read's step alone (call,
// packages/sdk/src/client.ts): to ask again, of a turn the core has taken. The control, a search refused the same way, says it.
test('@lesson a turn the core accepted, whose reply needs certificates the core then refuses: its refusal is the read\'s and says that the turn may have been made, a search\'s its code\'s step', async (t) => {
    const { roots, key } = material();
    const state = { served: { certificates: [key('ingress-p256', 1).cert, key('reply-sign-p256', 1).cert] }, signer: forger(), failing: false };
    const core = await coreOf(t, state);
    const client = new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => NOW_MS, retries: 0 });
    await client.ingressKey();
    state.failing = true;
    const stepOf = (asked: Promise<unknown>) => asked.then(() => 'answered', (error: unknown) => (error instanceof GenesysBrainError ? [error.code, error.status, error.nextStep, error.write === null ? null : Object.keys(error.write).sort()] : String(error)));
    const consent = { mode: 'clear' } as const;
    assert.deepEqual(await stepOf(client.sendMessage({ projectId: PROJECT, spaceId: SPACE, conversationId: `conv_${'3'.repeat(24)}`, text: 'TEST who signed?', want: 'rows', consent })),
        ['unavailable', 503, CLIENT_STEPS.written_under, ['idempotencyKey', 'message', 'zone']]);
    assert.deepEqual(await stepOf(client.search({ projectId: PROJECT, spaces: [SPACE], question: 'TEST who signed?', consent })), ['unavailable', 503, PROBLEMS.unavailable!.nextStep, null]);
    assert.equal(core.counts.reads, 3, 'the control: the certificates read for the seal, then for each reply');
});

// @lesson -- red with a coordinator a client unless the caller hands one (packages/sdk/src/client.ts, sharedRereads): the clients of one
// process each read the certificates for a run of forged heads and for a key rotated in.
test('@lesson the clients of one process built with no coordinator and no fetch share one reread of a core: a run of forged heads across three costs one read, a key rotated in one read past the interval and none for the others, a read that fails starts no interval; a client of another origin, transport or address reads its own', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [first, rotated] = [key('reply-sign-p256', 1), key('reply-sign-p256', 2, 1)];
    const state: { served: CertificateDocument; failing?: boolean; signer: ReplySigner } = { served: { certificates: [ingress.cert, first.cert] }, signer: first.signer };
    const core = await coreOf(t, state);
    let clock = NOW_MS;
    const endpoint = originOf();
    const made = (over: Partial<ClientOptions> = {}) => new GenesysBrain({ endpoint, connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => clock, retries: 0, ...over });
    const clients = [made(), made(), made()];
    for (const client of clients) assert.equal(await searched(client), 'TEST Zorabel Nuvvik', 'the control: each client reads its ingress key, the signer among them');
    const read = core.counts.reads;
    for (const client of clients) {
        state.signer = forger();
        assert.equal(await searched(client), 'reply_signing_key_unknown');
    }
    assert.equal(core.counts.reads - read, 1, 'a run of forged heads across three clients: one read');
    clock += 60_000;
    state.served = { certificates: [ingress.cert, first.cert, rotated.cert] };
    state.signer = rotated.signer;
    for (const client of clients) assert.equal(await searched(client), 'TEST Zorabel Nuvvik', 'a key rotated in');
    assert.equal(core.counts.reads - read, 2, 'one read past the interval, the others with none');
    state.signer = forger();
    assert.equal(await searched(made({ endpoint: originOf() })), 'reply_signing_key_unknown');
    assert.equal(core.counts.reads - read, 4, 'a client of another origin: its ingress read and its own reread');
    state.signer = forger();
    assert.equal(await searched(made({ fetch: (url, init) => globalThis.fetch(url, init) })), 'reply_signing_key_unknown');
    assert.equal(core.counts.reads - read, 6, 'a client of a transport of its own: its ingress read and its own reread');
    const elsewhere = await coreOf(t, { served: state.served, signer: forger() });
    assert.equal(await searched(made({ connect: elsewhere.connect })), 'reply_signing_key_unknown');
    assert.equal(elsewhere.counts.reads, 2, 'a client of the same origin at another address: its ingress read and its own reread');
    clock += 60_000;
    state.failing = true;
    for (const client of clients.slice(0, 2)) assert.equal(await searched(client), 'unavailable');
    assert.equal(core.counts.reads - read, 8, 'a read that fails starts no interval');
});

// @lesson -- red with the store given what a reread read before the anchor verified it (packages/sdk/src/client.ts, #keep): a key still
// valid the core leaves out lost from the CLI's state folder, and a certificate or a revocation the anchor refuses kept in it.
test('@lesson the CLI\'s store keeps what the anchor admits of a reread and of what it held: a key still valid the core leaves out kept, a certificate the anchor refuses and a revocation no recovery root signed never written; a revocation the recovery root signed written, and its root\'s certificates refused when they are read again', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [held, rotated] = [key('reply-sign-p256', 1), key('reply-sign-p256', 2, 1)];
    const broken = (() => { const c = key('reply-sign-p256', 3).cert; return `${c.slice(0, -2)}${c.at(-2) === 'A' ? 'B' : 'A'}${c.at(-1)!}`; })();
    const elsewhere = key('reply-sign-p256', 4, 4, NOW - DAY, 'prod').cert;
    const forged = signRevocation(mintTestRoot(), roots.principal.kid);
    const state = { served: { certificates: [ingress.cert, rotated.cert, broken, elsewhere], rootRevocations: [forged] } as CertificateDocument, signer: rotated.signer };
    const core = await coreOf(t, state);
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    const store = certificatesFile(places, 'TEST');
    store.save({ certificates: [ingress.cert, held.cert], rootRevocations: [] });
    const client = () => new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => NOW_MS, retries: 0,
        certificates: certificatesFile(places, 'TEST'), anchorState: anchorStateFile(places, 'TEST') });
    assert.equal(await searched(client()), 'TEST Zorabel Nuvvik', 'the key rotated in, read again');
    const file = () => certificatesFile(places, 'TEST').load();
    assert.deepEqual(file(), { certificates: [rotated.cert, ingress.cert, held.cert], rootRevocations: [] }, 'the key the core left out kept, the latest save\'s first; what the anchor refuses never written');
    const revocation = signRevocation(roots.recovery, roots.principal.kid);
    state.served = { certificates: [ingress.cert, rotated.cert], rootRevocations: [revocation] };
    state.signer = forger();
    assert.equal(await searched(client()), 'reply_signing_key_unknown', 'a head no certificate names: the certificates read again, a revocation among them');
    assert.deepEqual(file(), { certificates: [], rootRevocations: [revocation] }, 'the revocation written, the certificates of the root it revokes let go');
    await assert.rejects(client().ingressKey(), (error: GenesysBrainError) => error.code === 'anchor_root_revoked', 'its root\'s certificates refused when read again');
});

// @lesson -- red with a save's line put after the file's last as the save read it (apps/cli/src/profile.ts, certificatesFile): a line
// another run cut short after this save read the file took this save's line with it; and a document written across lines read as none,
// or held by the save after it, whose line then held the new key alone.
test('@lesson the CLI\'s file keeps a save appended beside a live run\'s lock after a line another run cut short meanwhile, and reads a document written whole across lines, which a save after it keeps', { timeout: 10_000 }, (t) => {
    const dir = stateFolder(t);
    const store = certificatesFile({ state: dir, config: dir }, 'TEST');
    const path = join(dir, 'certificates-TEST.json');
    store.save({ certificates: ['TEST-held'], rootRevocations: [] });
    const release = heldLock(path, process.pid);
    const read = fs.readFileSync;
    let cut = true;
    fs.readFileSync = ((...args: Parameters<typeof read>) => {
        const text = read(...args);
        if (cut && String(args[0]) === path) {
            cut = false;
            fs.appendFileSync(path, '{"certificates":["TEST-cut');
        }
        return text;
    }) as typeof read;
    syncBuiltinESMExports();
    try {
        store.save({ certificates: ['TEST-held', 'TEST-this-run'], rootRevocations: [] });
    } finally {
        fs.readFileSync = read;
        syncBuiltinESMExports();
    }
    release();
    assert.equal(cut, false, 'the control: the other run cut its line after this save read the file');
    assert.deepEqual(store.load()?.certificates, ['TEST-this-run', 'TEST-held'], 'this save\'s line its own, the cut one none');
    fs.writeFileSync(path, JSON.stringify({ certificates: ['TEST-whole'], rootRevocations: [] }, null, 2));
    assert.deepEqual(store.load(), { certificates: ['TEST-whole'], rootRevocations: [] }, 'a document written across lines, read whole');
    store.save({ certificates: ['TEST-new', 'TEST-whole'], rootRevocations: [] });
    assert.deepEqual(store.load(), { certificates: ['TEST-new', 'TEST-whole'], rootRevocations: [] }, 'a save after it keeps what it held, on a line');
});

// @lesson -- red with the count a write returns unread (apps/cli/src/profile.ts, appendLine): a line the disk took short taken for a save.
test('@lesson the CLI\'s file refuses a save appended beside a live run\'s lock whose line was written short', { timeout: 10_000 }, (t) => {
    const dir = stateFolder(t);
    const store = certificatesFile({ state: dir, config: dir }, 'TEST');
    t.after(heldLock(join(dir, 'certificates-TEST.json'), process.pid));
    const write = fs.writeSync;
    fs.writeSync = ((fd: number, line: string) => write(fd, line.slice(0, 5))) as unknown as typeof write;
    syncBuiltinESMExports();
    try {
        assert.throws(() => store.save({ certificates: ['TEST-short'], rootRevocations: [] }), /a line written short/u);
    } finally {
        fs.writeSync = write;
        syncBuiltinESMExports();
    }
});

// @lesson -- red with the store given what the core served alone (packages/sdk/src/client.ts, #keep): a store of the caller's that writes
// whole lost the key still valid a reread left out, which the CLI's file, appending, keeps whatever it is given.
test('@lesson a store of the caller\'s that writes whole is given what the anchor admits of a reread and of what it held: a key still valid the core leaves out kept', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [held, rotated] = [key('reply-sign-p256', 1), key('reply-sign-p256', 2, 1)];
    const core = await coreOf(t, { served: { certificates: [ingress.cert, rotated.cert] }, signer: rotated.signer });
    let kept: Certificates | null = { certificates: [ingress.cert, held.cert], rootRevocations: [] };
    const whole = { load: () => kept, save: (document: Certificates) => { kept = document; } };
    const client = new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => NOW_MS, retries: 0, certificates: whole });
    assert.equal(await searched(client), 'TEST Zorabel Nuvvik', 'the key rotated in, read again');
    assert.deepEqual(kept, { certificates: [ingress.cert, rotated.cert, held.cert], rootRevocations: [] }, 'the key the core left out kept');
});

// @lesson -- red with the CLI's file of certificates written whole (apps/cli/src/profile.ts, certificatesFile): two runs at once, the one
// that saves last drops the key the other kept, and a third run reads the certificates again for it.
test('@lesson two runs at once each keep in the CLI\'s store the key the core served it, whichever saves last: a third run finds both with no read', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [held, served, other] = [key('reply-sign-p256', 1), key('reply-sign-p256', 1), key('reply-sign-p256', 1)];
    const state = { served: { certificates: [ingress.cert, held.cert, served.cert] } as CertificateDocument, signer: served.signer };
    const core = await coreOf(t, state);
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    certificatesFile(places, 'TEST').save({ certificates: [ingress.cert, held.cert], rootRevocations: [] });
    const run = (anchorState: AnchorStateStore = anchorStateFile(places, 'TEST')) => new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev',
        anchor: roots.spec, credential, now: () => NOW_MS, retries: 0, certificates: certificatesFile(places, 'TEST'), anchorState });
    // The other run saves the key the core served it while this one takes the read its search asked for: after this one read the file
    // for that take, before it saves.
    const state0 = anchorStateFile(places, 'TEST');
    let between = true;
    const meanwhile: AnchorStateStore = {
        load: () => state0.load(),
        save(snapshot) {
            if (between && core.counts.reads > 0) {
                certificatesFile(places, 'TEST').save({ certificates: [ingress.cert, held.cert, other.cert], rootRevocations: [] });
                between = false;
            }
            state0.save(snapshot);
        },
    };
    assert.equal(await searched(run(meanwhile)), 'TEST Zorabel Nuvvik', 'the control: this run read its key, the other\'s save between');
    assert.equal(between, false, 'the control: the other run saved while this one took its read');
    const read = core.counts.reads;
    for (const signer of [other.signer, served.signer]) {
        state.signer = signer;
        assert.equal(await searched(run()), 'TEST Zorabel Nuvvik');
    }
    assert.equal(core.counts.reads - read, 0, 'a third run finds both keys in the store, with no read');
});

// @lesson -- red with the state a reread raised left in memory (packages/sdk/src/client.ts, #took as the directory's take): a rotation
// raised the floor of the client that read it, and of another that took its read, in no store, and a new run took the older key.
test('@lesson a rotation a reread brings raises the anchor\'s state in each client\'s store at once, the client that read it and another that took its read; a new run reads it back and refuses the older key, which a run with no state takes', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [first, rotated, older] = [key('reply-sign-p256', 1), key('reply-sign-p256', 3), key('reply-sign-p256', 2)];
    const state = { served: { certificates: [ingress.cert, first.cert] } as CertificateDocument, signer: first.signer };
    const core = await coreOf(t, state);
    const dir = stateFolder(t);
    let clock = NOW_MS;
    const endpoint = originOf();
    const client = (profile: string, over: Partial<ClientOptions> = {}) => new GenesysBrain({ endpoint, connect: core.connect, environment: 'dev', anchor: roots.spec, credential,
        now: () => clock, retries: 0, anchorState: anchorStateFile({ state: dir, config: dir }, profile), ...over });
    const [a, b] = [client('A'), client('B')];
    for (const c of [a, b]) assert.equal(await searched(c), 'TEST Zorabel Nuvvik');
    const floor = (profile: string) => anchorStateFile({ state: dir, config: dir }, profile).load()?.minVer['dev/reply-sign-p256'];
    assert.deepEqual([floor('A'), floor('B')], [1, 1]);
    clock += 60_000;
    state.served = { certificates: [ingress.cert, first.cert, rotated.cert] };
    state.signer = rotated.signer;
    const read = core.counts.reads;
    assert.equal(await searched(a), 'TEST Zorabel Nuvvik');
    assert.deepEqual([floor('A'), floor('B')], [3, 1], 'the client that read it: its store raised at once');
    assert.equal(await searched(b), 'TEST Zorabel Nuvvik');
    assert.deepEqual([floor('A'), floor('B'), core.counts.reads - read], [3, 3, 1], 'another that took its read: its store raised, no read more');
    state.served = { certificates: [ingress.cert, older.cert] };
    state.signer = older.signer;
    clock += 60_000;
    assert.equal(await searched(client('A', { rereads: new SharedRereads() })), 'reply_signing_key_unknown', 'a new run on the store: version 2 below its floor');
    assert.equal(await searched(client('fresh', { rereads: new SharedRereads() })), 'TEST Zorabel Nuvvik', 'the control: a run with no state takes it');
});

// @lesson -- red with a certificate read before its start taken into no store (packages/anchor/src/replyKeys.ts, #weigh through take):
// the key found at its start, the floor it raises left in memory.
test('@lesson a certificate read before its start is held: before it the key refused and no floor raised in the store; at its start the key found with no read, and the floor saved', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [first, next] = [key('reply-sign-p256', 1), key('reply-sign-p256', 3, 3, NOW + 5)];
    const state = { served: { certificates: [ingress.cert, first.cert, next.cert] } as CertificateDocument, signer: next.signer };
    const core = await coreOf(t, state);
    const dir = stateFolder(t);
    let clock = NOW_MS;
    const c = new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => clock, retries: 0,
        anchorState: anchorStateFile({ state: dir, config: dir }, 'TEST') });
    const floor = () => anchorStateFile({ state: dir, config: dir }, 'TEST').load()?.minVer['dev/reply-sign-p256'];
    assert.equal(await searched(c), 'reply_signing_key_unknown', 'before its start');
    assert.equal(floor(), 1, 'no floor raised before its start');
    const read = core.counts.reads;
    clock = NOW_MS + 5_000;
    assert.equal(await searched(c), 'TEST Zorabel Nuvvik', 'at its start');
    assert.deepEqual([floor(), core.counts.reads - read], [3, 0], 'its floor saved, and no read');
});

// @lesson -- red with a lookup that finds a key returning before it takes what the rereads it shares last read (packages/anchor/src/
// replyKeys.ts, #takeShared): a client holding the older key took it after another client of the process verified a rotation past it.
test('@lesson a client of one process that holds a key takes the rotation another verified before it looks the key up: the older key refused, with no read', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [first, rotated] = [key('reply-sign-p256', 1), key('reply-sign-p256', 3)];
    const state = { served: { certificates: [ingress.cert, first.cert] } as CertificateDocument, signer: first.signer };
    const core = await coreOf(t, state);
    let clock = NOW_MS;
    const endpoint = originOf();
    const made = () => new GenesysBrain({ endpoint, connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => clock, retries: 0 });
    const [a, b] = [made(), made()];
    for (const client of [a, b]) assert.equal(await searched(client), 'TEST Zorabel Nuvvik', 'the control: each holds the first key');
    clock += 60_000;
    state.served = { certificates: [ingress.cert, first.cert, rotated.cert] };
    state.signer = rotated.signer;
    assert.equal(await searched(a), 'TEST Zorabel Nuvvik', 'a client verifies the rotation');
    const read = core.counts.reads;
    state.signer = first.signer;
    assert.deepEqual([await searched(b), core.counts.reads - read], ['reply_signing_key_unknown', 0], 'the other refuses the older key, with no read');
});

// @lesson -- red with a held certificate weighed before the client takes what the rereads it shares last read (packages/anchor/src/
// replyKeys.ts, resolve): at its start, the main root's revocation another client read came after the weighing, and the floor the
// revoked root's certificate raised stayed in the store.
test('@lesson a certificate held to its start is weighed after the client takes the revocation another client of the process read: no floor raised by a revoked root', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [first, upcoming] = [key('reply-sign-p256', 1), key('reply-sign-p256', 3, 3, NOW + 200)];
    const state = { served: { certificates: [ingress.cert, first.cert, upcoming.cert] } as CertificateDocument, signer: first.signer };
    const core = await coreOf(t, state);
    const dir = stateFolder(t);
    let clock = NOW_MS;
    const endpoint = originOf();
    const made = (profile: string) => new GenesysBrain({ endpoint, connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => clock, retries: 0,
        anchorState: anchorStateFile({ state: dir, config: dir }, profile) });
    const [a, b] = [made('A'), made('B')];
    for (const client of [a, b]) assert.equal(await searched(client), 'TEST Zorabel Nuvvik', 'the control: each holds the first key, and the upcoming one to its start');
    clock += 60_000;
    state.served = { certificates: [ingress.cert, first.cert, upcoming.cert], rootRevocations: [signRevocation(roots.recovery, roots.principal.kid)] };
    state.signer = forger();
    assert.equal(await searched(a), 'reply_signing_key_unknown', 'the control: a client reads the main root\'s revocation');
    clock = (NOW + 200) * 1000;
    state.signer = upcoming.signer;
    assert.equal(await searched(b), 'reply_signing_key_unknown', 'the other refuses the revoked root\'s key at its start');
    const kept = anchorStateFile({ state: dir, config: dir }, 'B').load();
    assert.deepEqual([kept?.minVer['dev/reply-sign-p256'], kept?.revoked.length], [1, 1], 'no floor the revoked root\'s certificate raised; the revocation saved');
});

// @lesson -- red with a miss that rereads before it takes what the rereads it shares last read (packages/anchor/src/replyKeys.ts,
// #takeShared): at its start, past the interval, a client that never missed read the certificates again for a key another client held.
test('@lesson a certificate another client of the process read before its start is found at its start by a client that never missed, with no read', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const [first, upcoming] = [key('reply-sign-p256', 1), key('reply-sign-p256', 3, 3, NOW + 200)];
    const state = { served: { certificates: [ingress.cert, first.cert] } as CertificateDocument, signer: first.signer };
    const core = await coreOf(t, state);
    let clock = NOW_MS;
    const endpoint = originOf();
    const made = () => new GenesysBrain({ endpoint, connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => clock, retries: 0 });
    const [a, b] = [made(), made()];
    for (const client of [a, b]) assert.equal(await searched(client), 'TEST Zorabel Nuvvik', 'the control: each reads its ingress key');
    clock += 60_000;
    state.served = { certificates: [ingress.cert, first.cert, upcoming.cert] };
    state.signer = upcoming.signer;
    assert.equal(await searched(a), 'reply_signing_key_unknown', 'the control: a client reads it before its start, and holds it');
    clock = (NOW + 200) * 1000;
    const read = core.counts.reads;
    assert.deepEqual([await searched(b), core.counts.reads - read], ['TEST Zorabel Nuvvik', 0], 'a client that never missed, at its start, the interval past: no read');
});

/** What `gb mcp serve` answers, run in this process in a home of the suite's: each tool call's answer, after `between(i)` ran before call i. */
async function mcpServed(home: { readonly dir: string; readonly env: Record<string, string> }, calls: readonly Record<string, unknown>[], between: (i: number) => void) {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const answers: Array<{ readonly result?: { readonly isError?: boolean; readonly content?: ReadonlyArray<{ readonly text: string }> } }> = [];
    let answered = () => {};
    const lines = async function* () {
        for (const [i, args] of calls.entries()) {
            between(i);
            const next = new Promise<void>((resolve) => { answered = resolve; });
            yield JSON.stringify({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_search', arguments: args } });
            await next;
        }
    };
    const status = await main({
        argv: ['mcp', 'serve'], env: home.env, cwd: home.dir, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text: string) => { for (const line of text.split('\n').filter((l: string) => l !== '')) answers.push(JSON.parse(line)); answered(); }, err: (_text: string) => {} },
        stdin: () => Promise.resolve(''), read: (path: string) => fs.readFileSync(path), lines, input: () => lines(),
    } as unknown as Parameters<typeof main>[0]);
    assert.equal(status, 0, 'the server ends with its stdin');
    return answers;
}

// @lesson -- red with the local MCP's client reading its stores at each load (apps/cli/src/profile.ts, callStores, and the SDK's client
// read at its making): a tool call read the anchor's state at the client's making, before its take, for its save and in that save. And
// red with the read kept past its call: a floor another run raised between two calls, unread, the next sealing below it.
test('@lesson the local MCP\'s client of one tool call reads the anchor file, the anchor\'s state and the certificates once each, no fetch past the first call\'s; a floor another run raised between two calls read by the next, which refuses the key below it', async (t) => {
    const { roots, key } = material();
    const [ingress, reply] = [key('ingress-p256', 1), key('reply-sign-p256', 1)];
    const core = await coreOf(t, { served: { certificates: [ingress.cert, reply.cert] }, signer: reply.signer });
    const dir = stateFolder(t);
    const anchor = join(dir, 'anchor.json');
    fs.writeFileSync(anchor, JSON.stringify(roots.spec));
    fs.mkdirSync(join(dir, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(join(dir, 'config', 'genesysbrain', 'config.json'), JSON.stringify({ format: 'gb-config/1', default: 'TEST', profiles: { TEST: {
        endpoint: originOf(), environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor, connect: core.connect } } }));
    const places = { state: join(dir, 'state', 'genesysbrain'), config: join(dir, 'config', 'genesysbrain') };
    const paths = { anchor, state: join(places.state, 'anchor-TEST.json'), certificates: join(places.state, 'certificates-TEST.json') } as const;
    const env = { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC', GB_NOW: String(NOW_MS),
        GB_API_KEY: `gbk_TEST${randomBytes(30).toString('base64url')}`, GB_CLIENT_KEY: await exportClientKey(await generateClientKey({ extractable: true })) };
    const counted: Record<keyof typeof paths, number[]> = { anchor: [], state: [], certificates: [] };
    const read = fs.readFileSync;
    fs.readFileSync = ((...args: Parameters<typeof read>) => {
        for (const [name, path] of Object.entries(paths)) if (String(args[0]) === path) counted[name as keyof typeof paths].push(gets.length);
        return read(...args);
    }) as typeof read;
    syncBuiltinESMExports();
    t.after(() => { fs.readFileSync = read; syncBuiltinESMExports(); });
    const gets: number[] = [];
    const search = { projectId: PROJECT, spaces: [SPACE], question: 'TEST who signed?', consent: { mode: 'clear' } };
    let saved: unknown = null;
    const answers = await mcpServed({ dir, env }, [search, search, search, search], (i) => {
        gets.push(core.counts.reads);
        if (i === 1 && fs.existsSync(paths.state)) saved = mergedAnchorState(...read(paths.state, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as AnchorStateSnapshot));
        // Between the third call and the fourth, another run raises the ingress key's floor past the version the core serves.
        if (i === 3) fs.appendFileSync(paths.state, `${JSON.stringify({ minVer: { 'dev/ingress-p256': 2 }, revoked: [] })}\n`);
    });
    const ofCall = (i: number) => Object.fromEntries(Object.entries(counted).map(([name, at]) => [name, at.filter((call) => call === i + 1).length]));
    assert.deepEqual(answers.slice(0, 3).map((answer) => answer.result?.isError === true), [false, false, false], 'the control: three calls answered');
    assert.deepEqual((saved as AnchorStateSnapshot | null)?.minVer, { 'dev/ingress-p256': 1, 'dev/reply-sign-p256': 1 }, 'the first call\'s floors saved');
    for (const i of [1, 2]) assert.deepEqual(ofCall(i), { anchor: 1, state: 1, certificates: 1 }, `call ${i + 1}: each file read once`);
    assert.deepEqual(gets.map((reads) => reads - gets[0]!), [0, 1, 1, 1], 'the certificates read from the core by the first call alone');
    assert.equal(answers[3]?.result?.isError, true, 'the fourth call refused');
    assert.match(answers[3]?.result?.content?.[0]?.text ?? '', /anchor_rollback/u, 'the key below the floor the other run raised');
});

// @lesson -- red with a client that reads its store when it is made (packages/sdk/src/client.ts, the constructor): every take reads it
// before it verifies, so that read is one more, a tool call's client among them.
test('@lesson a client reads its anchor state\'s store at its takes, never at its making', () => {
    let loads = 0;
    const store: AnchorStateStore = { load: () => { loads += 1; return null; }, save: () => {} };
    new GenesysBrain({ endpoint: originOf(), environment: 'dev', anchor: mintTestAnchor().spec, credential, anchorState: store });
    assert.equal(loads, 0);
});

// @lesson -- red with the certificates kept compared as ordered texts (packages/sdk/src/client.ts, #keep): a reread listing what the store
// held in another order saved it again, which the CLI's tool call read for.
test('@lesson a store holding what a read lists, in another order, is not written again; a key it lacks is', async (t) => {
    const { roots, key } = material();
    const [ingress, reply, rotated] = [key('ingress-p256', 1), key('reply-sign-p256', 1), key('reply-sign-p256', 2, 1)];
    const state = { served: { certificates: [ingress.cert, reply.cert] } as CertificateDocument, signer: reply.signer };
    const core = await coreOf(t, state);
    let kept: Certificates | null = { certificates: [reply.cert, ingress.cert], rootRevocations: [] };
    let saves = 0;
    const store = { load: () => kept, save: (document: Certificates) => { saves += 1; kept = document; } };
    const made = () => new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => NOW_MS, retries: 0, certificates: store });
    await made().certificates();
    assert.equal(saves, 0, 'the same texts in another order');
    state.served = { certificates: [ingress.cert, reply.cert, rotated.cert] };
    await made().certificates();
    assert.equal(saves, 1, 'the control: a key it lacked written');
});

// @lesson -- red with a file of the CLI's read keeping its byte-order mark (apps/cli/src/text.ts, readText): a certificates' file an
// editor wrote with one read as none, its first line lost among others, and the core read again; a configuration, a manifest, an anchor
// or a state refused.
test('@lesson each JSON file of the CLI written with a byte-order mark is read whole -- the configuration, the manifest, the anchor, the anchor\'s state, the certificates across lines or on a first line among others --, a run sealing to the kept ones with no read; one in UTF-16 stays unread', async (t) => {
    const { roots, key } = material();
    const ingress = key('ingress-p256', 1);
    const core = await coreOf(t, { served: { certificates: [ingress.cert] }, signer: forger() });
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    const marked = (path: string, text: string) => fs.writeFileSync(path, `\uFEFF${text}`);
    const config = { format: 'gb-config/1', default: null, profiles: {} } as const;
    marked(join(dir, 'config.json'), JSON.stringify(config));
    assert.deepEqual(readConfig(places), config, 'the configuration');
    marked(join(dir, 'config.json'), JSON.stringify({ ...config, default: 'TEST\uFEFFTEST' }));
    assert.equal(readConfig(places).default, 'TEST\uFEFFTEST', 'the control: a mark within a value is the value\'s');
    marked(join(dir, 'genesysbrain.json'), JSON.stringify({ format: 'gb-manifest/1', project: PROJECT }));
    assert.deepEqual(readManifest(dir, { err: () => {} }), { format: 'gb-manifest/1', project: PROJECT }, 'the manifest');
    marked(join(dir, 'anchor.json'), JSON.stringify(roots.spec));
    assert.deepEqual(readAnchor(join(dir, 'anchor.json'), PROFILE_ANCHOR), roots.spec, 'the anchor');
    marked(join(dir, 'anchor-TEST.json'), `${JSON.stringify({ minVer: { 'dev/ingress-p256': 1 }, revoked: [] })}\n`);
    assert.deepEqual(anchorStateFile(places, 'TEST').load(), { minVer: { 'dev/ingress-p256': 1 }, revoked: [] }, 'the anchor\'s state');
    const certificates = join(dir, 'certificates-TEST.json');
    marked(certificates, JSON.stringify({ certificates: [ingress.cert], rootRevocations: [] }, null, 2));
    assert.deepEqual(certificatesFile(places, 'TEST').load(), { certificates: [ingress.cert], rootRevocations: [] }, 'the certificates written across lines');
    const reads = core.counts.reads;
    await new GenesysBrain({ endpoint: originOf(), connect: core.connect, environment: 'dev', anchor: roots.spec, credential, now: () => NOW_MS, retries: 0,
        certificates: certificatesFile(places, 'TEST') }).ingressKey();
    assert.equal(core.counts.reads - reads, 0, 'the run seals to the kept ones, no read');
    const lines = `${JSON.stringify({ certificates: ['TEST-first'], rootRevocations: [] })}\n${JSON.stringify({ certificates: ['TEST-second'], rootRevocations: [] })}\n`;
    marked(certificates, lines);
    assert.deepEqual(certificatesFile(places, 'TEST').load()?.certificates, ['TEST-second', 'TEST-first'], 'a first line among others');
    certificatesFile(places, 'TEST').save({ certificates: ['TEST-second', 'TEST-first'], rootRevocations: [] });
    assert.equal(fs.readFileSync(certificates, 'utf8'), `\uFEFF${lines}`, 'a save of what it holds writes nothing');
    fs.writeFileSync(join(dir, 'config.json'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(JSON.stringify(config), 'utf16le')]));
    assert.throws(() => readConfig(places), (error: GenesysBrainError) => error.code === 'config_invalid', 'UTF-16, unread');
});

// @lesson -- red with the CLI's file of certificates appending a line at each save (apps/cli/src/profile.ts, certificatesFile): a key
// expired, revoked or refused stayed in it for ever, verified again by every run, a line more a rotation.
test('@lesson the CLI\'s file of certificates is written whole on one line under its lock, what the save keeps: its additions first, what another run added since this store read it, nothing this store read and let go; a save of nothing new writes nothing', (t) => {
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    const path = join(dir, 'certificates-TEST.json');
    const lines = () => fs.readFileSync(path, 'utf8').split('\n').filter((line) => line !== '');
    certificatesFile(places, 'TEST').save({ certificates: ['TEST-0'], rootRevocations: [] });
    for (const rotation of [1, 2, 3, 4]) {
        const store = certificatesFile(places, 'TEST');
        store.load();
        store.save({ certificates: [`TEST-${rotation}`], rootRevocations: [] });
    }
    assert.deepEqual(lines().map((line) => JSON.parse(line)), [{ certificates: ['TEST-4'], rootRevocations: [] }], 'one line, the last kept alone');
    const [mine, other] = [certificatesFile(places, 'TEST'), certificatesFile(places, 'TEST')];
    mine.load();
    other.load();
    other.save({ certificates: ['TEST-other', 'TEST-4'], rootRevocations: [] });
    mine.save({ certificates: ['TEST-5'], rootRevocations: ['TEST-revoked'] });
    assert.deepEqual(certificatesFile(places, 'TEST').load(), { certificates: ['TEST-5', 'TEST-other'], rootRevocations: ['TEST-revoked'] },
        'another run\'s key kept, the one this store read and let go gone');
    assert.equal(lines().length, 1);
    const at = fs.statSync(path).ino;
    const again = certificatesFile(places, 'TEST');
    again.load();
    again.save({ certificates: ['TEST-other', 'TEST-5'], rootRevocations: ['TEST-revoked'] });
    assert.equal(fs.statSync(path).ino, at, 'nothing new, in another order: not written');
    again.save({ certificates: ['TEST-6', 'TEST-other', 'TEST-5'], rootRevocations: ['TEST-revoked'] });
    again.save({ certificates: ['TEST-other', 'TEST-5'], rootRevocations: ['TEST-revoked'] });
    assert.deepEqual(certificatesFile(places, 'TEST').load()?.certificates, ['TEST-5', 'TEST-other'], 'what this store wrote and then let go, gone');
    assert.ok(!fs.existsSync(`${path}.lock`), 'the lock given back');
});

// @lesson -- red with a save that waits on a live run's lock, or writes the file whole under it (apps/cli/src/profile.ts, lockOf): the
// local MCP's calls stood still behind another run, or a compaction's rename dropped what the run holding the lock wrote.
test('@lesson a save that finds the lock a live run holds appends its line at once, no key lost; the next save, the lock given back, writes the file whole again', { timeout: 10_000 }, (t) => {
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    const path = join(dir, 'certificates-TEST.json');
    certificatesFile(places, 'TEST').save({ certificates: ['TEST-held'], rootRevocations: [] });
    const release = heldLock(path, process.pid);
    const store = certificatesFile(places, 'TEST');
    store.load();
    store.save({ certificates: ['TEST-new', 'TEST-held'], rootRevocations: [] });
    assert.equal(fs.readFileSync(path, 'utf8').split('\n').filter((line) => line !== '').length, 2, 'its line appended');
    assert.deepEqual(certificatesFile(places, 'TEST').load()?.certificates, ['TEST-new', 'TEST-held'], 'no key lost');
    release();
    const next = certificatesFile(places, 'TEST');
    next.load();
    next.save({ certificates: ['TEST-newer', 'TEST-new', 'TEST-held'], rootRevocations: [] });
    assert.deepEqual(fs.readFileSync(path, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)),
        [{ certificates: ['TEST-newer', 'TEST-new', 'TEST-held'], rootRevocations: [] }], 'written whole again');
});

// @lesson -- red with a dead run's lock kept (apps/cli/src/profile.ts, lockOf): a run killed holding it left every later save appending.
test('@lesson a lock a dead run left is broken, its own file removed as a leftover: the save writes the file whole, and gives the lock back', (t) => {
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    const path = join(dir, 'certificates-TEST.json');
    certificatesFile(places, 'TEST').save({ certificates: ['TEST-held'], rootRevocations: [] });
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    heldLock(path, dead);
    const store = certificatesFile(places, 'TEST');
    store.load();
    store.save({ certificates: ['TEST-new'], rootRevocations: [] });
    assert.deepEqual(fs.readFileSync(path, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)), [{ certificates: ['TEST-new'], rootRevocations: [] }]);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes('.lock')), [], 'neither the lock nor a leftover');
});

// @lesson -- red with the lock given back whatever holds it then (apps/cli/src/profile.ts, unlockOf): a save whose lock another run broke
// and took while it compacted removed that run's lock, and a third run compacted beside that run. Two runs breaking one dead lock at once,
// the other's break after this save linked its own file; or this save's own file removed as a dead run's leftover, its lock left alone.
test('@lesson a save whose lock another run broke and took while it compacted gives back no lock but its own: that run\'s lock left, its file and its inode, and a third run appends its line beside it', (t) => {
    for (const ownGone of [false, true]) {
        const dir = stateFolder(t);
        const places = { state: dir, config: dir };
        const path = join(dir, 'certificates-TEST.json');
        const lock = `${path}.lock`;
        certificatesFile(places, 'TEST').save({ certificates: ['TEST-held'], rootRevocations: [] });
        const compacting = certificatesFile(places, 'TEST');
        compacting.load();
        const read = fs.readFileSync;
        const other: { ino?: number; release?: () => void } = {};
        fs.readFileSync = ((...args: Parameters<typeof read>) => {
            const text = read(...args);
            if (other.release === undefined && String(args[0]) === path && fs.existsSync(lock)) {
                if (ownGone) for (const name of fs.readdirSync(dir).filter((entry) => entry.startsWith('certificates-TEST.json.lock.'))) rmSync(join(dir, name));
                rmSync(lock);
                other.release = heldLock(path, process.pid);
                other.ino = fs.lstatSync(lock).ino;
            }
            return text;
        }) as typeof read;
        syncBuiltinESMExports();
        try {
            compacting.save({ certificates: ['TEST-compacted', 'TEST-held'], rootRevocations: [] });
        } finally {
            fs.readFileSync = read;
            syncBuiltinESMExports();
        }
        const mode = ownGone ? 'its own file gone' : 'its own file there';
        assert.ok(other.release !== undefined, `${mode}, the control: another run took the lock while the save compacted`);
        assert.ok(fs.existsSync(lock), `${mode}: that run's lock left`);
        assert.deepEqual([fs.lstatSync(lock).ino, fs.lstatSync(lock).nlink], [other.ino, 2], `${mode}: its inode, linked to that run's own file`);
        certificatesFile(places, 'TEST').save({ certificates: ['TEST-third', 'TEST-compacted', 'TEST-held'], rootRevocations: [] });
        assert.equal(fs.readFileSync(path, 'utf8').split('\n').filter((line) => line !== '').length, 2, `${mode}: a third run appends its line, never compacting beside it`);
        other.release();
    }
});

// A DECLARED LIMIT: a line a run appends beside a lock another run holds, after that run read the file for its compaction and before its
// rename, is lost -- one certificate read again by a later run, never a key used unverified.
test('declared limit: a save appended while another compacts, after its read and before its rename, is lost with the file it went to', (t) => {
    const dir = stateFolder(t);
    const places = { state: dir, config: dir };
    const path = join(dir, 'certificates-TEST.json');
    certificatesFile(places, 'TEST').save({ certificates: ['TEST-held'], rootRevocations: [] });
    const compacting = certificatesFile(places, 'TEST');
    compacting.load();
    const read = fs.readFileSync;
    let beside = true;
    fs.readFileSync = ((...args: Parameters<typeof read>) => {
        const text = read(...args);
        if (beside && String(args[0]) === path && fs.existsSync(`${path}.lock`)) {
            beside = false;
            certificatesFile(places, 'TEST').save({ certificates: ['TEST-beside', 'TEST-held'], rootRevocations: [] });
        }
        return text;
    }) as typeof read;
    syncBuiltinESMExports();
    try {
        compacting.save({ certificates: ['TEST-compacted', 'TEST-held'], rootRevocations: [] });
    } finally {
        fs.readFileSync = read;
        syncBuiltinESMExports();
    }
    assert.equal(beside, false, 'the control: the other save ran beside the compaction');
    assert.deepEqual(certificatesFile(places, 'TEST').load()?.certificates, ['TEST-compacted', 'TEST-held'], 'its line lost');
});
