// Questions and a document's ingest while the identity step is in flight, through the product on the real database (the core's runner and
// the masker's step on a judge's double, its inputs handed over in parts): every question answered while the slice waits at a pass and the
// document's stages run; the slice published behind the document added since its read, a generation of the documents it read; the next
// slice current; and the classes at the end the whole project's. Invented names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { inputsFingerprint } from '../../services/core/src/repositories/identitySteps.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';
import type { JudgePort } from '../../services/masker/src/judge/port.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { classesOf } from './testing/steps.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld } from './testing/world.ts';

const NAMES = ['Mara Quill', 'M. Quill', 'Bo Stone', 'B. Stone'];

/** The lesson's own bound, and the core's of the slice's call it holds, past the hold. */
const WAITS = { timeout: 180_000 };

test('questions and a document ingested while the step is in flight: every question answered, the slice published behind the document, the next current', WAITS, async (t) => {
    const surname = (text: string, n: 1 | 2) => new RegExp(`^Name ${n}: .*?(\\S+)$`, 'mu').exec(text)?.[1];
    const inner = judgeDouble({ score: (text) => (surname(text, 1) === surname(text, 2) ? 0.9 : 0.1) });
    let hold: { readonly at: () => void; readonly shut: Promise<void> } | null = null;
    const judge: JudgePort = {
        identity: (signal) => inner.identity(signal),
        score: async (text, signal) => { const h = hold; if (h !== null) { hold = null; h.at(); await h.shut; } return inner.score(text, signal); },
        propose: (text, signal) => inner.propose(text, signal),
    };
    const w = await sealedWorld(t, { ner: nerDouble({ names: NAMES.map((surface) => ({ surface, category: 'person' as const })) }), judge });
    const [writer, asker] = [await w.signIn(), await w.signIn()];
    // Its slice's call held at the judge across a document's ingest, three questions and its first stage.
    const worker = await w.worker(t, { stepPartBytes: 4_096, stepCallMs: WAITS.timeout });
    for (const page of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.']) assert.equal((await w.ingest(writer, page)).status, 202);
    await worker.settled();
    const present = async () => (await w.h.scratch.sql<Array<{ id: string; version: number }>>`SELECT document_id AS id, version FROM core.documents
        WHERE project_id = ${PROJECT} AND version > 0 ORDER BY document_id`).map((d) => ({ id: d.id, version: d.version }));
    const read = await present();
    const generations = async () => (await w.h.scratch.sql<Array<{ inputs: string | null }>>`SELECT inputs_fingerprint AS inputs FROM core.identity_generations
        WHERE project_id = ${PROJECT} ORDER BY generation`).map((g) => g.inputs);
    const before = (await generations()).length;
    // The slice held at its first pass, its inputs read: the two documents.
    let open = () => {};
    const reached = new Promise<void>((resolve) => {
        hold = { at: resolve, shut: new Promise<void>((done) => { open = done; }) };
    });
    await w.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
    await w.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
    await w.h.scratch.sql`SELECT pg_catalog.pg_notify('core_identity_steps', '')`;
    const stepping = worker.settled();
    await reachedBy(reached, stepping, 'the judge\'s door');
    const ingested = w.ingest(writer, 'TEST Bo Stone met M. Quill again.');
    const statuses: number[] = [];
    for (const name of ['Mara Quill', 'Bo Stone', 'M. Quill']) {
        const replyKey = await generateReplyKey();
        const envelope = await w.seal(asker.bearer, { question: `What did ${name} sign?`, spaces: [SPACE], want: 'rows' }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
        statuses.push((await w.post({ bearer: asker.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null })).status);
    }
    assert.equal((await ingested).status, 202);
    for (const end = Date.now() + 30_000; (await present()).length === read.length && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal((await present()).length, read.length + 1, 'the document\'s first stage committed while the slice is in flight');
    open();
    await stepping;
    await worker.settled();
    assert.deepEqual(statuses, [200, 200, 200], 'every question answered while the slice waits and the document\'s stages run');
    const [{ mark }] = await w.h.scratch.sql<Array<{ mark: string }>>`SELECT mark::text AS mark FROM core.erasure_marks WHERE project_id = ${PROJECT}`;
    const published = (await generations()).slice(before);
    assert.deepEqual(published, [inputsFingerprint(read, Number(mark), []), inputsFingerprint(await present(), Number(mark), [])],
        'the held slice publishes the two documents it read, behind the third, and the next slice all three');
    const [mara, m, bo, b] = NAMES.map((name) => w.identityOfName('PERSON', name));
    const classes = new Map(await classesOf(w));
    const root = (id: string) => classes.get(id) ?? id;
    assert.deepEqual([root(mara!) === root(m!), root(bo!) === root(b!), root(mara!) === root(bo!)], [true, true, false]);
});
