// The anchor before the seal (docs/architecture/formats/anchor.md): a client seals to no
// key its anchor has not verified, so the masker's certificates the core serves are verified -- their root, their
// signature, their environment, their use, their validity, their version -- before anything is sealed. Refused, each with the masker
// sent nothing and the core no request to ingest: a certificate of another environment than the profile's; a version below the release's
// cold floor (the anchor's own `floors`); a version below the hot floor an earlier verification raised -- across two runs of the CLI,
// which keeps the anchor's state in its state folder, and within one process of the SDK, which keeps it in memory. Each with its
// control: the same command sealing, where nothing is rolled back. And the clock a certificate's term is read at: the client's own,
// never one a peer's answer moved.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { certificatesFile } from '../../apps/cli/src/profile.ts';
import { parseCertificate } from '../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { CLIENT_PROBLEMS, GenesysBrain, GenesysBrainError, Secret, generateClientKey, type AnchorStateStore } from '../../packages/sdk/src/index.ts';
import type { AnchorStateSnapshot } from '../../packages/client/src/anchor.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { NAME, QUESTION } from './testing/lyingCore.ts';
import { personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

/** What the CLI's file of certificates at `path` holds, as the CLI reads it: the union of its lines. */
const keptIn = (path: string) => certificatesFile({ state: dirname(path), config: dirname(path) }, 'default').load() ?? { certificates: [], rootRevocations: [] };

/** The world's person makes a workspace and the agent's key; the agent's run's options: the key's file where the world has no keychain. */
const agentOf = async (world: ClientsWorld) => (await personMakesAgent(world)).agent;

const ingests = (world: ClientsWorld) => world.h.answered.filter((a) => a.method === 'POST' && a.path !== null && a.path.endsWith('/memories')).length;

/** An ingest through the CLI refused by the anchor, with `code`, before anything was sealed or sent. */
async function refusedBeforeSealing(world: ClientsWorld, agent: { readonly env?: Record<string, string> }, code: string): Promise<void> {
    const masked = world.calls.mask;
    const sent = ingests(world);
    const run = await world.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.equal((JSON.parse(run.stdout) as { code: string }).code, code);
    assert.equal(world.calls.mask, masked, 'the masker was sent nothing');
    assert.equal(ingests(world), sent, 'the core was sent no ingest');
}

test('the wrong environment: certificates of staging refused for a profile of dev, before anything is sealed', async (t) => {
    const world = await clientsWorld(t, { material: { env: 'staging' } });
    const agent = await agentOf(world);
    await refusedBeforeSealing(world, agent, 'anchor_env_mismatch');
});

test('a cold rollback: an ingress key below the release\'s floor refused before anything is sealed; at the floor, sealed', async (t) => {
    // The masker runs on the roots alone; the release the CLI is, on the same roots with its floor.
    const anchor = mintTestAnchor();
    const release = { ...anchor.spec, floors: { 'dev/ingress-p256': 2 } };
    const below = await clientsWorld(t, { anchor, ingressVersion: 1, profileAnchor: release });
    await refusedBeforeSealing(below, await agentOf(below), 'anchor_rollback');
    const at = await clientsWorld(t, { anchor, ingressVersion: 2, profileAnchor: release });
    const agent = await agentOf(at);
    const run = await at.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(at.calls.mask, 1, 'the control: at the floor, sealed and masked');
});

test('a hot rollback across runs of the CLI: the state a run kept refuses an older ingress key the next run is served', async (t) => {
    const anchor = mintTestAnchor();
    const newer = await clientsWorld(t, { anchor, ingressVersion: 3 });
    const sealed = await newer.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], await agentOf(newer));
    assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
    const state = join(newer.stateHome, 'genesysbrain', 'anchor-default.json');
    assert.ok(existsSync(state), 'the run kept the anchor\'s state');
    const older = await clientsWorld(t, { anchor, ingressVersion: 2 });
    const agent = await agentOf(older);
    // The control: with its own state, the older world's ingress key is sealed to.
    const fresh = await older.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent);
    assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
    // The state of the run that saw version 3, carried to this machine's CLI: version 2 is a rollback.
    copyFileSync(state, join(older.stateHome, 'genesysbrain', 'anchor-default.json'));
    await refusedBeforeSealing(older, agent, 'anchor_rollback');
});

test('the certificates a run kept: the next run seals to them, verified again; kept ones the anchor refuses are read again from the core', async (t) => {
    const world = await clientsWorld(t);
    const agent = await agentOf(world);
    const reads = () => world.h.answered.filter((a) => a.method === 'GET' && a.path === '/v1/masker/certificates').length;
    const ingest = async (what: string) => {
        const run = await world.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent);
        assert.equal(run.status, 0, `${what}: ${run.stdout}${run.stderr}`);
    };
    await ingest('the first run');
    assert.equal(reads(), 1, 'the first run reads them from the core');
    await ingest('the second run');
    assert.equal(reads(), 1, 'the second run seals to the kept ones');
    // The kept document altered on the disk, each certificate's signature broken: refused by the anchor, read again, sealed.
    const kept = join(world.stateHome, 'genesysbrain', 'certificates-default.json');
    const document = keptIn(kept);
    const broken = (jws: string) => `${jws.slice(0, -2)}${jws.at(-2) === 'A' ? 'B' : 'A'}${jws.at(-1)!}`;
    writeFileSync(kept, JSON.stringify({ ...document, certificates: document.certificates.map(broken) }));
    await ingest('the run after the kept ones were altered');
    assert.equal(reads(), 2, 'the altered ones refused, the core\'s read again');
    assert.equal(world.calls.mask, 3, 'each run sealed, and masked');
    assert.deepEqual(keptIn(kept).certificates, document.certificates, 'the core\'s kept again, the altered ones let go');
});

// @lesson -- red with a reread's certificates left out of the store (packages/sdk/src/client.ts, #took as the directory's take): after a
// rotation of the masker's reply-signing key, every run of the CLI reads the certificates again for its first rendering.
test('@lesson a run that read the certificates again for a reply-signing key the store did not hold keeps them: the next run renders with no read', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: NAME, category: 'person' }] } });
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'data' });
    const worker = await world.worker(t);
    await world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }).ingestMemory({ projectId, spaceId, content: `${NAME} signed the lease of the TEST depot.` });
    await worker.ended(3);
    const reads = () => world.h.answered.filter((a) => a.method === 'GET' && a.path === '/v1/masker/certificates').length;
    const search = async (what: string) => {
        const run = await world.gb(['search', '--file', '-', '--consent', 'clear'], { ...person, stdin: QUESTION });
        assert.ok(run.status === 0 && run.stdout.includes(NAME), `${what}: ${run.stdout}${run.stderr}`);
    };
    await search('the first run, which keeps the certificates');
    // The kept document as a run before the rotation kept it: none of its certificates the reply-signing key's.
    const kept = join(world.stateHome, 'genesysbrain', 'certificates-default.json');
    const useOf = (certificate: string) => parseCertificate(certificate).body.use;
    const document = keptIn(kept);
    writeFileSync(kept, JSON.stringify({ ...document, certificates: document.certificates.filter((c) => useOf(c) !== 'reply-sign-p256') }));
    const before = reads();
    await search('the run after the rotation');
    assert.equal(reads() - before, 1, 'one read, for the key the store did not hold');
    await search('the next run');
    assert.equal(reads() - before, 1, 'the next run holds the key the read brought: none');
    assert.ok(keptIn(kept).certificates.some((c) => useOf(c) === 'reply-sign-p256'), 'the store holds it');
});

test('a hot rollback within one process of the SDK: the state in memory refuses an older ingress key on the next read of the certificates', async (t) => {
    const anchor = mintTestAnchor();
    const newer = await clientsWorld(t, { anchor, ingressVersion: 3 });
    const older = await clientsWorld(t, { anchor, ingressVersion: 2 });
    let snapshot: AnchorStateSnapshot | null = null;
    const memory: AnchorStateStore = { load: () => snapshot, save: (s) => { snapshot = s; } };
    assert.equal((await newer.sdk(null, { anchorState: memory }).ingressKey()).kid.length, 43);
    const refused = await older.sdk(null, { anchorState: memory }).ingressKey().catch((error: unknown) => error);
    assert.ok(refused instanceof GenesysBrainError && refused.code === 'anchor_rollback' && refused.nextStep === CLIENT_PROBLEMS.anchor_rollback!.nextStep, String(refused));
    // The control: a process with no state of its own verifies the older key.
    assert.equal((await older.sdk(null).ingressKey()).kid.length, 43);
});

test('@lesson the anchor verifies the masker\'s certificates at the client\'s own clock, never at one a peer\'s answer moved: a stale proof\'s Date corrects the proofs\' clock alone', async () => {
    const NOW_MS = 1_800_000_000_000;
    const DAY_MS = 86_400_000;
    const JOB = { projectId: projectIdOf('demo'), jobId: `job_${'0'.repeat(32)}` };
    const roots = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const termed = (nbf: number, exp: number) => ({ certificates: [certify(roots.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf, exp })] });
    const credential = { kind: 'apiKey' as const, bearer: new Secret(`gbk_TEST${randomBytes(30).toString('base64url')}`), clientKey: await generateClientKey() };
    /**
     * The SDK at NOW_MS on a peer that serves `document` and answers the first job's read client_proof_stale with a Date at `date` (none
     * with null), then the job; then the certificates read and verified: the anchor's verdict, the clock's correction, each proof's iat.
     */
    const run = async (document: unknown, date: number | null) => {
        const iats: number[] = [];
        let stale = date !== null;
        const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
            if (String(url).endsWith('/v1/masker/certificates')) return new Response(JSON.stringify(document), { status: 200, headers: { 'content-type': 'application/json' } });
            const proof = String((init?.headers as Record<string, string>)['gb-request-proof']);
            iats.push((JSON.parse(Buffer.from(proof.split('.')[1]!, 'base64url').toString('utf8')) as { iat: number }).iat);
            if (stale) {
                stale = false;
                const body = { type: '/v1/problems/client_proof_stale', title: 'client_proof_stale', status: 401, code: 'client_proof_stale', action: 'sign_request', retryable: false };
                return new Response(JSON.stringify(body), { status: 401, headers: { 'content-type': 'application/problem+json', date: new Date(date as number).toUTCString() } });
            }
            return new Response(JSON.stringify({ jobId: JOB.jobId, state: 'queued' }), { status: 200, headers: { 'content-type': 'application/json' } });
        }) as typeof globalThis.fetch;
        const sdk = new GenesysBrain({ endpoint: 'https://api.test.example', environment: 'dev', anchor: roots.spec, credential, fetch, sleep: async () => {}, now: () => NOW_MS });
        await sdk.getJob(JOB);
        const verified = await sdk.ingressKey().then(() => 'verified', (error: unknown) => (error instanceof GenesysBrainError ? error.code : String(error)));
        return { verified, offsetDays: Math.round(sdk.clockOffsetMs / DAY_MS), iats };
    };
    const nowS = NOW_MS / 1000;
    const expired = termed(1_600_000_000, 1_700_000_000);
    const valid = termed(nowS - 86_400, nowS + 90 * 86_400);
    // The controls: no answer moved the clock -- the expired certificate refused, the valid one verified.
    assert.deepEqual([(await run(expired, null)).verified, (await run(valid, null)).verified], ['anchor_expired', 'verified']);
    // A Date 1,736 days back, inside the expired certificate's term; one 100 days ahead, past the valid one's. The proofs' clock moved by
    // each -- the core is the judge of a proof's age, and the request is signed again at its second --, the anchor's not.
    const back = 1_650_000_000_000;
    const ahead = NOW_MS + 100 * DAY_MS;
    const moved = await run(expired, back);
    const forward = await run(valid, ahead);
    assert.deepEqual([moved.offsetDays, moved.iats, forward.offsetDays, forward.iats], [-1736, [nowS, back / 1000], 100, [nowS, ahead / 1000]], 'the control: the proofs\' clock corrected');
    assert.deepEqual({ back: moved.verified, ahead: forward.verified }, { back: 'anchor_expired', ahead: 'verified' }, 'the certificates verified at the clock a peer\'s Date moved');
});
