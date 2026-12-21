// No key in the core's memory, beyond its modules, for the core in a process of its own: the sealed route and the
// worker in a child that reaches no module of the masker's, a real ingest through them -- its version's three stages, their generated
// texts masked through the channel --, its retry, and a rotation resealed at a first stage, and then the child's heap read: no key of the
// masker's in any spelling the wire could bring one in, no clear text of the envelope. V8's snapshot holds its strings and not the bytes
// behind an ArrayBuffer: what comes off the channel comes as text, in JSON, so that a key on the wire is a string of this heap before it
// is anything else; bytes the process made itself from such a text are not read here, and the core has nothing that would make them. The
// control, in the same run: a key's text the child keeps on purpose is found by the same scan, at the same size of heap.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { SERVICE_IDENTITY } from '../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { envelopeProof } from '../../packages/client/src/index.ts';
import { CONFIGURED_ORIGINS, ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { manualScheduler, storeOf } from '../../services/masker/src/custody/testing/material.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { startMaskerServer } from '../../services/masker/src/server/server.ts';
import { chatDouble } from '../../services/masker/src/model/testing/chatDouble.ts';
import { newMemoryId, sealedWorld, TARGET, PROJECT, SPACE } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const CHILD = fileURLToPath(new URL('./testing/coreProcess.ts', import.meta.url));

const spellings = (bytes: Uint8Array): string[] => [Buffer.from(bytes).toString('hex'), Buffer.from(bytes).toString('base64'), Buffer.from(bytes).toString('base64url')];

test('the core, in a process of its own, past a sealed ingest, its retry and a reseal, holds no key of the masker\'s and no clear text in its heap; a key\'s text it keeps on purpose is found by the same scan', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: {
        names: [{ surface: 'Zorabel Nuvvik', category: 'person' }],
    } });
    const session = await world.signIn();
    const authority = testAuthority('TEST heap channel authority');
    // The masker the child calls, on the suite's clock, of the same material, so that the wraps the database holds open under it.
    const masker = await startMaskerServer({
        store: storeOf(world.material.text), anchor: world.anchor.spec, clock: world.h.clock.now, scheduler: manualScheduler(), ner: world.ner, judge: judgeDouble(), chat: chatDouble(), port: 0,
        tls: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, sink: { write: () => {} },
    });
    t.after(() => masker.close());
    // A snapshot cuts each string at 1,024 characters unless told: clear text past them would stay green, and the control below is longer than that on purpose.
    const child = spawn(process.execPath, ['--expose-gc', '--heap-snapshot-string-limit=1073741823', CHILD], { env: { ...process.env, TZ: 'UTC' }, stdio: ['pipe', 'pipe', 'inherit'] });
    t.after(() => { child.kill('SIGKILL'); });
    const heard: Array<Record<string, unknown>> = [];
    const waiting: Array<() => void> = [];
    (async () => {
        for await (const line of createInterface({ input: child.stdout })) {
            heard.push(JSON.parse(line) as Record<string, unknown>);
            for (const wake of waiting.splice(0)) wake();
        }
    })().catch(() => {});
    const until = async (holds: (line: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> => {
        for (;;) {
            const found = heard.find(holds);
            if (found !== undefined) return found;
            if (t.signal.aborted) throw new Error(`the child said: ${JSON.stringify(heard)}`);
            await new Promise<void>((resolve) => { waiting.push(resolve); t.signal.addEventListener('abort', () => resolve(), { once: true }); });
        }
    };
    const url = new URL(maintenanceUrl());
    url.pathname = `/${world.h.scratch.name}`;
    const order = (message: Record<string, unknown>) => child.stdin.write(`${JSON.stringify(message)}\n`);
    order({ order: 'start', databaseUrl: url.toString(), maskerOrigin: `https://127.0.0.1:${masker.port}`, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca }, origins: CONFIGURED_ORIGINS, ingress: [world.ingress.kid], nowMs: world.h.clock.now() });
    const ready = await until((line) => line.event === 'ready');
    const content = 'Met Zorabel Nuvvik, who paid $1,234.56 to the office.';
    const post = async (memoryId: string, key: string) => {
        const envelope = await world.seal(session.bearer, { memoryId, content }, { idempotencyKey: key });
        const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: TARGET });
        const response = await fetch(`${String(ready.url)}${TARGET}`, { method: 'POST', headers: { 'content-type': 'application/jose', authorization: `Bearer ${session.bearer}`, 'idempotency-key': key, 'gb-envelope-proof': proof }, body: envelope });
        const body = await response.json() as Record<string, unknown>;
        assert.equal(response.status, 202, JSON.stringify(body));
        return body;
    };
    const memoryId = newMemoryId();
    const key = randomUUID();
    // Each write a version of its document, its three stages the worker's jobs (the ingest by document): its passage, its brief and its
    // records, each generated text masked by the masker as its source was.
    await post(memoryId, key);
    await until((line) => line.event === 'ended' && line.jobs === 3);
    assert.equal((await post(memoryId, key)).repeated, true, 'the retry, its fingerprint\'s call');
    // A page held, a rotation, and the first stage's reseal of it.
    await world.rotate();
    await post(newMemoryId(), randomUUID());
    await until((line) => line.event === 'ended' && line.jobs === 6);
    assert.equal(heard.filter((line) => line.event === 'ended' && line.state === 'succeeded').length, 6, JSON.stringify(heard));

    const folder = mkdtempSync(join(tmpdir(), 'gb-core-heap-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    order({ order: 'snapshot', path: join(folder, 'core.heapsnapshot') });
    const taken = await until((line) => line.event === 'snapshot');
    const heap = readFileSync(String(taken.path), 'latin1');
    assert.ok(heap.length > 1_000_000, 'a heap, not an empty file');
    const holds = (text: string) => heap.includes(text);
    assert.ok(holds(String(ready.control)), 'the control: the key\'s text the child keeps is found');
    const custody = world.masker.custody;
    const [rootRow] = await world.h.scratch.sql<Array<{ counter: number; key_id: string; ciphertext: Buffer }>>`SELECT counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose = 1`;
    const keys = custody.openRoot(PROJECT, { purpose: 1, space: null, counter: rootRow!.counter, kid: rootRow!.key_id, blob: new Uint8Array(rootRow!.ciphertext) });
    const epochs = await world.h.scratch.sql<Array<{ purpose: 2 | 4; counter: number; key_id: string; ciphertext: Buffer }>>`SELECT purpose, counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND scope = ${SPACE}`;
    assert.equal(epochs.length, 2, 'the retired key and the current one');
    const secrets: Array<[string, Uint8Array]> = [
        ['K_tag', keys.tag], ['K_lookup', keys.lookup], ['K_idem', keys.idem],
        ...epochs.map((row): [string, Uint8Array] => [`the epoch key of ${row.counter}`, custody.openEpochKey(PROJECT, SPACE, { purpose: row.purpose, space: SPACE, counter: row.counter, kid: row.key_id, blob: new Uint8Array(row.ciphertext) }, 'decrypt')]),
        ...world.material.wrapKeys.map((wrap): [string, Uint8Array] => ['K_wrap', wrap.key]),
    ];
    for (const [name, bytes] of secrets) {
        for (const spelling of spellings(bytes)) assert.ok(!holds(spelling), `${name} in the core's heap`);
    }
    for (const entry of Object.values(world.material.document.keys).flat() as Array<{ readonly d?: string; readonly key?: string }>) {
        for (const text of [entry.d, entry.key]) if (typeof text === 'string') assert.ok(!holds(text), 'a private key of the masker\'s in the core\'s heap');
    }
    // The text as it came, and as a canonical holds it, in lower case.
    for (const clear of ['Zorabel', 'Nuvvik', 'zorabel', 'nuvvik', '1,234.56']) assert.ok(!holds(clear), `the clear text in the core's heap: ${clear}`);
    order({ order: 'end' });
});
