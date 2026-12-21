// The binding's one door (ingestWrite.ts, enqueueAdmitted) on a live Postgres, for a key's write -- its job's statement as the sealed
// route's key branch sends it, with the key's actor (sealedIngestRoute.ts) -- and for a subject's, as the edge's route sends it with
// its ticket (ingestRoute.ts):
//
//   - a key's job's statement reads the key again by its digest alone, its thumbprint compared once, in memory, by the route's first
//     statement: a key ended at the write's instant writes nothing, and nor does a key revoked between the route's two statements;
//   - the memory id's form, and a publication to the Space no reader could read, held at the door before any statement, and its
//     refusals as the routes answer them.
//
// Needs a server, as the suites of services/core/src/repositories/.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connectDatabase, type Executor } from '../../../../packages/db/src/index.ts';
import { delegatedNamespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { parseIngestionRequest } from '../ingest/contract.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import { apiKeyWorld, newClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { heldRelay } from '../repositories/testing/heldRelay.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { answeredWrite, mintIngestJobId } from './ingestRoute.ts';
import { enqueueAdmitted, fingerprintUnder, type IngestWrite } from './ingestWrite.ts';
import type { ApiKeyProof } from '../keys/apiKeys.ts';
import { idempotencyKeyDigest } from './ingestOperation.ts';

let s: ScratchDatabase;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
const PRJ = 'prj-key-writes';
const AT = Date.UTC(2026, 9, 25, 12, 0, 0);
const WAITS = { timeout: 30_000 };
const PERSON = '[PERSON_0123456789abcdef]';
let memory = 1;

before(async () => {
    s = await createScratchDatabase();
    const world = searchWorld(s);
    await world.project(PRJ, 'owner');
    await world.space(PRJ, 'default');
    await world.member(PRJ, 'default', 'member');
    keys = apiKeyWorld(s);
    await keys.admin(PRJ, 'admin', 'owner');
    app = await keys.app(PRJ);
});
after(async () => { await s?.drop(); });

function url(): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    return u.toString();
}

/** A key of the project's app the administrator holds, given ingest in the default Space unless told otherwise. */
function key(spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> {
    return keys.key({ projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: ['default'], operations: ['ingest'], createdAt: new Date(AT - 1_000), ...spec });
}

/** The receipt's tickets of this suite's writes, in the order they are made: each received after the one before it. */
let tickets = 0;

/** A text ingest's body, of a memory id of its own unless given. */
const body = (id = memory++) => ({ source: { type: 'text', content: `Met ${PERSON} yesterday.`, memoryId: id.toString(16).padStart(32, '0'), entityAnchors: [PERSON], epoch: 0 } });

const asKey = (k: WrittenKey): ApiKeyProof => k.proof(AT);

/**
 * A key's write at the door, as the sealed route's key branch sends it once its first statement read the key: the actor the key's
 * `proof`, its app and the namespace it writes in -- its app's, or its end user's --, F under that namespace; the body `sent`.
 */
async function writeAsKey(proof: ApiKeyProof, options: { readonly endUser?: string; readonly sent?: ReturnType<typeof body>; readonly db?: Executor } = {}): Promise<IngestWrite> {
    const sent = options.sent ?? body();
    const parsed = parseIngestionRequest(sent);
    assert.ok(parsed.ok);
    const owner = delegatedNamespace(options.endUser === undefined ? { kind: 'app', id: app } : { kind: 'app_end_user', id: `${app}/${options.endUser}` }).namespace;
    const sealed = sealedFor(parsed.request.entityAnchors);
    const [{ incarnation_id: incarnation }] = await s.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PRJ}`;
    return enqueueAdmitted(options.db ?? s.db, { kind: 'api_key', proof, appId: app, owner }, {
        scope: { projectId: PRJ, clusterId: 'default' }, request: parsed.request, body: sent, sealed: { ...sealed, fingerprint: fingerprintUnder(sealed.fingerprint, owner) },
        idempotencyKeyDigest: idempotencyKeyDigest(randomUUID()), jobId: mintIngestJobId(), at: new Date(AT), projectIncarnationId: incarnation, erasureMark: 0, registryGeneration: 0, receiptTicket: ++tickets, host: null,
        reader: delegatedNamespace(owner, { spaceIds: ['default'], readSpaceIds: [], readClear: 'forbidden' }), administered: false, replacedIn: [],
    });
}

/** A subject's write at the door, as the edge's route sends it once its admission's ticket holds (ingestRoute.ts): the project's incarnation the ticket's. */
async function writeAsSubject(subject: string, sent: ReturnType<typeof body>): Promise<IngestWrite> {
    const parsed = parseIngestionRequest(sent);
    assert.ok(parsed.ok);
    const [{ incarnation_id: incarnation }] = await s.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PRJ}`;
    return enqueueAdmitted(s.db, { kind: 'subject', subject }, {
        scope: { projectId: PRJ, clusterId: 'default' }, request: parsed.request, body: sent, sealed: sealedFor(parsed.request.entityAnchors),
        idempotencyKeyDigest: idempotencyKeyDigest(randomUUID()), jobId: mintIngestJobId(), at: new Date(AT), projectIncarnationId: incarnation, erasureMark: 0, registryGeneration: 0, receiptTicket: ++tickets, host: null,
        reader: { kind: 'subject', subject }, administered: false, replacedIn: [],
    });
}

const jobsOf = async () => Number((await s.sql`SELECT count(*)::int AS n FROM core.ingest_jobs`)[0].n);

test('a key\'s job\'s statement reads the key again by its digest alone: ended at the write\'s instant, it writes nothing, no_live_key; the thumbprint, compared by the first statement, is none of its parameters', WAITS, async () => {
    const k = await key();
    const before = await jobsOf();
    const ended: ApiKeyProof = { ...k.proof(AT), at: AT + 400 * 86_400_000 };
    assert.deepEqual(await writeAsKey(ended), { ok: false, refusal: { reason: 'no_live_key' } });
    assert.equal(await jobsOf(), before, 'nothing written');
    // The route sends the write only once its first statement held the row's thumbprint to the proof's: the write reads no thumbprint at all.
    assert.ok((await writeAsKey({ ...k.proof(AT), thumbprint: newClientKey().thumbprint })).ok, 'a thumbprint the write does not read');
    assert.ok((await writeAsKey(asKey(k))).ok, 'the control: the row\'s own');
});

test('a key revoked between the two statements writes nothing: the job\'s statement reads the key again, held at the relay while the revocation commits', WAITS, async (t: TestContext) => {
    const relay = await heldRelay(url(), { holding: 'cancel', holdingText: 'INSERT INTO core.ingest_jobs' });
    t.after(async () => {
        relay.release();
        await relay.close();
    });
    const held = connectDatabase(relay.url, { max: 1 });
    t.after(() => held.close());
    const k = await key();
    const before = await jobsOf();
    relay.hold(true);
    const writing = writeAsKey(asKey(k), { db: held.db });
    await relay.nextHeld();
    await keys.revoke(k.keyId, new Date(AT));
    relay.hold(false);
    relay.release();
    assert.deepEqual(await writing, { ok: false, refusal: { reason: 'no_live_key' } });
    assert.equal(await jobsOf(), before, 'nothing written');
});

test('the binding\'s one door holds the memory id\'s form whatever reader the route read it with: a key\'s write and a subject\'s, a request the contract alone parsed under an id of the reserved form, refused memory_id_reserved, no job and no id bound; under an id of a client\'s form, admitted', WAITS, async () => {
    const k = await key();
    const under = (memoryId: string) => ({ source: { ...body().source, memoryId } });
    const jobs = await jobsOf();
    const bound = async () => Number((await s.sql`SELECT count(*)::int AS n FROM core.memory_ids`)[0].n);
    const ids = await bound();
    const writers = [['key', (sent: ReturnType<typeof body>) => writeAsKey(asKey(k), { sent })], ['subject', (sent: ReturnType<typeof body>) => writeAsSubject('member', sent)]] as const;
    for (const [who, send] of writers) {
        for (const memoryId of [`8${'0'.repeat(31)}`, 'f'.repeat(32)]) {
            assert.deepEqual(await send(under(memoryId)), { ok: false, refusal: { reason: 'memory_id_reserved' } }, `${who} ${memoryId}`);
        }
    }
    assert.deepEqual([await jobsOf(), await bound()], [jobs, ids], 'no job, no id bound');
    // The positive control: the same writes under an id of a client's form, its last.
    const admitted = await writeAsKey(asKey(k), { sent: under(`7${'f'.repeat(31)}`) });
    assert.ok(admitted.ok, JSON.stringify(admitted));
});

test('the door\'s refusals as the routes answer them (ingestRoute.ts, answeredWrite, the one mapping of the masked route and the sealed one): a memory id of the reserved form 400 memory_id_reserved, a publication no reader could read 400 invalid_request at /publishToSpace, nothing written; the admitted writes\' 202 the control', WAITS, async () => {
    const k = await key();
    const jobs = await jobsOf();
    const answerOf = (written: IngestWrite) => {
        const answer = answeredWrite(written, PRJ);
        const problem = answer.body as { readonly code?: string; readonly issues?: unknown };
        return [answer.status, problem.code, problem.issues];
    };
    const reserved = await writeAsKey(asKey(k), { sent: { source: { ...body().source, memoryId: `8${'0'.repeat(31)}` } } });
    assert.deepEqual(reserved, { ok: false, refusal: { reason: 'memory_id_reserved' } });
    assert.deepEqual(answerOf(reserved), [400, 'memory_id_reserved', undefined]);
    const asked = () => ({ ...body(), publishToSpace: true }) as ReturnType<typeof body>;
    const unrepresentable = await writeAsKey(asKey(k), { sent: asked(), endUser: `eu_${'e1'.repeat(12)}` });
    assert.deepEqual(unrepresentable, { ok: false, refusal: { reason: 'publication_unrepresentable' } });
    assert.deepEqual(answerOf(unrepresentable), [400, 'invalid_request', [{ path: '/publishToSpace', code: 'publication_unrepresentable' }]]);
    assert.equal(await jobsOf(), jobs, 'nothing written');
    // The controls: the publication of the key's app, and of a subject, each admitted and answered 202.
    for (const [who, admitted] of [['key', await writeAsKey(asKey(k), { sent: asked() })], ['subject', await writeAsSubject('member', asked())]] as const) {
        assert.equal(answeredWrite(admitted, PRJ).status, 202, `${who}: ${JSON.stringify(admitted)}`);
    }
});
