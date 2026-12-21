// An adoption through the CLI: `gb keys adopt` gives the adopter a new key and the core revokes
// the old one at once. The CLI warns when the destination is the keychain of the machine where the old key was issued, where whoever
// held it reaches the new item too -- the machine's, under any profile, whether the old key went to its keychain or to a file, every
// issue recorded however many run at once --, and says where the old key went. And the agent's retry: a
// job queued with the old key ends refused, credential_revoked; the same request asked again with the same Idempotency-Key and the new
// key finds that job and writes nothing twice; the new key reads the old one's job, its outcome a branch the declared schema holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { KEYS_ISSUED, keyIssuedHere } from '../../apps/cli/src/keysHere.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { KEYCHAIN_HERE, clientsWorld } from './testing/world.ts';

/** The adoption's warning of an old key this machine issued, to `where`: a keychain item, or a file. */
const warned = (keyId: string, where: string): RegExp => new RegExp(`gb: warning: ${keyId} was issued on this machine, to ${where.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

/** Why an adoption to the keychain cannot be proved here. */
const NO_KEYCHAIN = !KEYCHAIN_HERE && 'no keychain a suite can make on this system: the warning is for an adoption to the keychain';

test('gb keys adopt warns of a key this machine\'s keychain held; the retry with the same Idempotency-Key and the new key finds the first job and writes nothing twice', async (t) => {
    const world = await clientsWorld(t);
    const { projectId } = await personMakesWorkspace(world);
    const keychain = world.keychain !== null;
    const credentials = join(world.home, 'old.env');
    const issued = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', ...(keychain ? [] : ['--out', credentials])]), 'keys create');
    const agent = keychain ? {} : { env: { GB_CREDENTIALS: credentials } };
    // The key alone: the CLI makes the memory id from it and the content, so a second run sends the request again as it was.
    const request = ['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.', '--idempotency-key', randomUUID()];
    const first = ok<{ jobId: string; repeated: boolean }>(await world.gb(request, agent), 'the first ingest');
    assert.equal(first.repeated, false);

    // The adoption: to this machine's keychain the CLI warns, the old key having been stored there; to a file it does not.
    const adoptedFile = join(world.home, 'adopted.env');
    const adoption = await world.gb(['--admin', 'keys', 'adopt', issued.keyId, ...(keychain ? [] : ['--out', adoptedFile])]);
    const adopted = ok<{ keyId: string; replaced: { keyId: string; revokedAt: string } }>(adoption, 'keys adopt');
    assert.equal(adopted.replaced.keyId, issued.keyId);
    if (keychain) assert.match(adoption.stderr, warned(issued.keyId, `the keychain item genesysbrain/default/key/${projectId}/`));
    else assert.doesNotMatch(adoption.stderr, /warning/);
    const [old] = await world.h.scratch.sql<Array<{ revoked_at: Date | null }>>`SELECT revoked_at FROM core.api_keys WHERE key_id = ${issued.keyId}`;
    assert.ok(old!.revoked_at !== null, 'the old key revoked at once');

    // The retry, the same request under the same Idempotency-Key, with the new key: the first job, nothing written twice.
    const newAgent = keychain ? {} : { env: { GB_CREDENTIALS: adoptedFile } };
    const retry = ok<{ jobId: string; repeated: boolean }>(await world.gb(request, newAgent), 'the retry');
    assert.equal(retry.jobId, first.jobId);
    assert.equal(retry.repeated, true);
    const jobs = await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*)::text AS n FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page'`;
    assert.equal(jobs[0]!.n, '1', 'one job: the write\'s page, its version\'s first stage beside it');

    // The worker commits nothing for the revoked key: the write's version's first stage is refused at its commit, the page it would have
    // taken refused with it -- the job the client holds ends refused, credential_revoked --, and the new key reads it.
    const worker = await world.worker(t);
    await worker.ended(1);
    const job = ok<{ state: string; outcome: unknown }>(await world.gb(['jobs', 'get', first.jobId], newAgent), 'gb jobs get');
    assert.equal(job.state, 'refused');
    assert.deepEqual(job.outcome, { reason: 'credential_revoked' });
});

test('gb keys adopt warns under another profile of this machine, its keychain the same, of the old key its keychain item holds', { skip: NO_KEYCHAIN }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesWorkspace(world);
    const issued = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest']), 'keys create, to the keychain under the profile default');
    ok(await world.gb(world.profileArgs('other')), 'gb profile add other, on the same endpoint and keychain');
    const adoption = await world.gb(['--profile', 'other', '--admin', 'keys', 'adopt', issued.keyId]);
    ok(adoption, 'keys adopt under the profile other');
    assert.match(adoption.stderr, warned(issued.keyId, `the keychain item genesysbrain/default/key/${projectId}/${appId}`));
});

test('gb keys adopt to the keychain warns of an old key this machine issued to a file, naming the file', { skip: NO_KEYCHAIN }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const file = join(world.home, 'old.env');
    const issued = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', file]), 'keys create, to a file');
    const adoption = await world.gb(['--admin', 'keys', 'adopt', issued.keyId]);
    ok(adoption, 'keys adopt, to the keychain');
    assert.match(adoption.stderr, warned(issued.keyId, `the file ${file}`));
    // The control: an adoption to a file warns of nothing, the CLI not knowing who reads a store it is pointed at.
    const again = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'again.env')]), 'keys create, to a file');
    const toFile = await world.gb(['--admin', 'keys', 'adopt', again.keyId, '--out', join(world.home, 'adopted.env')]);
    ok(toFile, 'keys adopt, to a file');
    assert.doesNotMatch(toFile.stderr, /warning/);
});

test('every key of 18 issued at once is recorded in the machine\'s record; one of them, adopted to this machine\'s keychain, is warned of', { skip: NO_KEYCHAIN }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const files = Array.from({ length: 18 }, (_, i) => join(world.home, `concurrent-${i}.env`));
    const runs = await Promise.all(files.map((file) => world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', file])));
    const keyIds = runs.map((run, i) => ok<{ keyId: string }>(run, `the create of ${files[i]!}`).keyId);
    assert.equal(new Set(keyIds).size, 18);
    // Each in the record, read as the adoption reads it. (The keys are one app's: its keychain item takes one of them, so one is
    // adopted there -- adopting a second over the first's live heir is refused, which tools/clients/keys.test.ts holds.)
    const where = { state: join(world.stateHome, 'genesysbrain') } as Parameters<typeof keyIssuedHere>[0];
    keyIds.forEach((keyId, i) => assert.equal(keyIssuedHere(where, keyId)?.location, files[i], `${keyId} recorded`));
    const adopted = await world.gb(['--admin', 'keys', 'adopt', keyIds[7]!]);
    assert.equal(adopted.status, 0, adopted.stdout + adopted.stderr);
    assert.match(adopted.stderr, warned(keyIds[7]!, `the file ${files[7]!}`));
});

test('a record of the keys issued that cannot be read costs the adoption\'s warning, said on the stderr, never the adoption', { skip: NO_KEYCHAIN }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const issued = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'first.env')]), 'an issue to a file');
    const record = join(world.stateHome, 'genesysbrain', KEYS_ISSUED);
    rmSync(record);
    mkdirSync(record);
    const adopted = await world.gb(['--admin', 'keys', 'adopt', issued.keyId]);
    assert.equal(adopted.status, 0, adopted.stdout + adopted.stderr);
    assert.match(adopted.stderr, /record of the keys it issued could not be read \(.*EISDIR.*\): whether .* was issued here is not known/);
});
