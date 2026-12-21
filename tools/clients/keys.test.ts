// The key commands' answers and their store, past a secret's store (tools/clients/secrets.test.ts): what the CLI says when the first answer
// it meets is the core's repetition without the secret, and what it refuses before an issue would orphan a key. THE REPETITION: the CLI's
// profile connects through a loopback front that sends one request twice and hands back the second answer, the core's own to the same
// request asked again; for an adoption the CLI proposes the heir's rotation with overlap 0, which run as printed rotates the heir into the
// store the adoption named; for an issue it keeps its advice, to revoke the key and issue another. THE KEYCHAIN'S ITEM: an issue to the
// keychain where the app's item holds a key already is refused before the request, so that no key is issued and stored nowhere, the item
// named by its place; a dry run, a rotation, a file and an adoption are not; and the item a key goes to is the request's own app's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loopbackFront, profileThrough } from './testing/front.ts';
import { keychainItem, ok, personMakesWorkspace } from './testing/person.ts';
import { KEYCHAIN_HERE, clientsWorld, type ClientsWorld } from './testing/world.ts';

type KeyRow = { readonly key_id: string; readonly expires_at: Date; readonly revoked_at: Date | null; readonly replaces: string | null; readonly replace_kind: string | null };
const keyRows = (world: ClientsWorld) => world.h.scratch.sql<KeyRow[]>`SELECT key_id, expires_at, revoked_at, replaces, replace_kind FROM core.api_keys`;

test('an adoption whose first answer is the repetition without the secret proposes the heir\'s rotation with overlap 0, which run as printed rotates it into the store; an issue\'s repetition keeps its advice', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId, spaceId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'lossy', front.url)), 'gb profile add lossy, through the front');
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'old.env')]), 'the old key');

    // The adoption, its first answer lost: the CLI meets the repetition, without the secret.
    const out = join(world.home, 'heir.env');
    front.arm((method, path) => method === 'POST' && /\/keys\/[^/]+\/adoptions$/.test(path), { replay: true });
    const adoption = await world.gb(['--profile', 'lossy', '--admin', 'keys', 'adopt', old.keyId, '--out', out]);
    assert.equal(front.met(), 1, 'the adoption sent twice');
    const repeated = ok<{ keyId: string; secretShown: boolean; replaced: { keyId: string } }>(adoption, 'the adoption');
    assert.equal(repeated.secretShown, false);
    assert.equal(repeated.replaced.keyId, old.keyId);
    const heir = repeated.keyId;
    assert.equal(existsSync(out), false, 'no secret, nothing stored');
    const advice = `gb --profile lossy --admin keys create --project ${projectId} --replaces ${heir} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear `;
    assert.ok(adoption.stderr.includes(advice), adoption.stderr);
    assert.doesNotMatch(adoption.stderr, /revoke the key and issue another/);
    const rows = await keyRows(world);
    assert.ok(rows.find((k) => k.key_id === old.keyId)?.revoked_at !== null, 'the old key revoked, once');
    assert.equal(rows.filter((k) => k.replace_kind === 'adoption').length, 1, 'one adoption, its heir');

    // The advice, run as printed but through the harness's own connection: the heir rotated with no overlap, into the adoption's store.
    const printed = adoption.stderr.slice(adoption.stderr.indexOf(advice)).split('\n')[0]!.split(' ').slice(1);
    const rotation = ok<{ keyId: string; replaces: string; stored: { kind: string; location: string } }>(await world.gb(printed.map((word) => (word === 'lossy' ? 'default' : word))), 'the heir\'s rotation');
    assert.equal(rotation.replaces, heir);
    assert.deepEqual(rotation.stored, { kind: 'file-0600', location: out });
    // A rotation shortens the key it replaces to the end of their overlap: with none, to the rotation's instant.
    const after = await keyRows(world);
    assert.equal(after.find((k) => k.key_id === heir)?.expires_at.getTime(), world.h.clock.now(), 'the heir ended at once');
    assert.equal(after.find((k) => k.key_id === rotation.keyId)?.replace_kind, 'rotation');

    // An issue's repetition: its advice kept, revoke and issue again.
    const lost = join(world.home, 'lost.env');
    front.arm((method, path) => method === 'POST' && /\/keys$/.test(path), { replay: true });
    const issue = await world.gb(['--profile', 'lossy', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', lost]);
    assert.equal(front.met(), 2, 'the issue sent twice');
    ok(issue, 'the issue');
    assert.match(issue.stderr, /If it did not reach a store, revoke the key and issue another\./);
    assert.doesNotMatch(issue.stderr, /--overlap 0/);
    assert.equal(existsSync(lost), false);
});

test('an issue to the keychain where the app\'s item holds a key already is refused before the request, no key issued; a dry run, a rotation, a file and an adoption are not', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system' }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesWorkspace(world);
    const account = `default/key/${projectId}/${appId}`;
    const isIssue = (a: { readonly method: string; readonly path: string | null }) => a.method === 'POST' && a.path !== null && /\/keys$/.test(a.path);
    const first = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest']), 'the first key, to the keychain');
    const item = keychainItem(world, account);
    assert.equal(item?.keyId, first.keyId);
    const issues = world.h.answered.filter(isIssue).length;
    const keys = (await keyRows(world)).length;
    const second = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest']);
    assert.equal(second.status, 2, second.stdout + second.stderr);
    const problem = JSON.parse(second.stdout) as { code: string; action: string; detail: string };
    assert.deepEqual([problem.code, problem.action], ['keychain_item_exists', 'fix_request']);
    assert.ok(problem.detail.includes(`--replaces ${first.keyId}`) && problem.detail.includes('--out'), problem.detail);
    // The item by its place, the profile by its role: never the account, the profile's name a word of the user's.
    assert.ok(problem.detail.startsWith('the keychain\'s item genesysbrain/<profile>/key/') && !problem.detail.includes(account), problem.detail);
    assert.equal(world.h.answered.filter(isIssue).length, issues, 'refused before the request');
    assert.equal((await keyRows(world)).length, keys, 'no key issued');
    assert.deepEqual(keychainItem(world, account), item, 'the item as it was');

    // What stores no key there, or replaces the one it holds, is not refused.
    const dryRun = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--dry-run']);
    assert.equal(dryRun.status, 0, dryRun.stdout + dryRun.stderr);
    assert.equal((await keyRows(world)).length, keys, 'a dry run issues nothing');
    const rotated = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--replaces', first.keyId, '--overlap', '0']), 'a rotation');
    assert.equal(keychainItem(world, account)?.keyId, rotated.keyId, 'the rotation replaces the item');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'beside.env')]), 'an issue to a file');
    const adopted = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'adopt', rotated.keyId]), 'an adoption');
    assert.equal(keychainItem(world, account)?.keyId, adopted.keyId, 'the adoption replaces the item');

    // An item whose key the core has revoked is no live key left behind it: a plain issue replaces it, with one read of the key.
    ok(await world.gb(['--admin', 'keys', 'revoke', adopted.keyId]), 'the revocation');
    const reads = world.h.answered.filter((a) => a.method === 'GET' && a.path !== null && a.path.endsWith(`/keys/${adopted.keyId}`)).length;
    const after = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest']), 'an issue over the revoked key\'s item');
    assert.equal(keychainItem(world, account)?.keyId, after.keyId, 'the item replaced');
    assert.equal(world.h.answered.filter((a) => a.method === 'GET' && a.path !== null && a.path.endsWith(`/keys/${adopted.keyId}`)).length, reads + 1, 'one read of the held key');

    // A rotation or an adoption of another key, over the item while the key it holds lives: refused before the request too.
    const other = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'other.env')]), 'another key, to a file');
    const keysBefore = (await keyRows(world)).length;
    for (const [what, args] of [['a rotation of another key', ['--admin', 'keys', 'create', '--operations', 'ingest', '--replaces', other.keyId, '--overlap', '0']],
        ['an adoption of another key', ['--admin', 'keys', 'adopt', other.keyId]]] as const) {
        const refused = await world.gb([...args]);
        assert.equal(refused.status, 2, `${what}: ${refused.stdout}${refused.stderr}`);
        assert.equal((JSON.parse(refused.stdout) as { code: string }).code, 'keychain_item_exists', what);
        assert.equal(keychainItem(world, account)?.keyId, after.keyId, `${what}: the item as it was`);
    }
    assert.equal((await keyRows(world)).length, keysBefore, 'no key issued, the other key neither ended nor adopted');
});

test('a key goes to the keychain item of the request\'s own app -- the issue\'s, the app of the key an adoption replaces --, never to another app\'s that the answer names, whose key it would write over', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system' }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const own = `front/key/${projectId}/${appId}`;
    // Another app of the project, its key in its item under the same profile: the control, an answer naming the app the request named.
    const other = ok<{ appId: string }>(await world.gb(['--admin', 'apps', 'create', 'TEST-other', '--kind', 'agent']), 'another app');
    const theirs = `front/key/${projectId}/${other.appId}`;
    const otherKey = ok<{ keyId: string }>(await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--app', other.appId, '--operations', 'ingest']), 'its key, to its item');
    assert.equal(keychainItem(world, theirs)?.keyId, otherKey.keyId, 'the control: the other app\'s item holds its key');
    /** The next answer of `matched`, its app the other app's: a peer's word, of the declared form. */
    const namesTheOtherApp = (matched: (method: string, path: string) => boolean) => front.arm(matched, {
        rewrite: (status, body) => (status === 201 ? { status, body: JSON.stringify({ ...JSON.parse(body.toString('utf8')) as object, appId: other.appId }) } : undefined),
    });
    const items = () => ({ own: keychainItem(world, own)?.keyId ?? null, theirs: keychainItem(world, theirs)?.keyId ?? null, ownApp: keychainItem(world, own)?.appId ?? null });
    namesTheOtherApp((method, path) => method === 'POST' && /\/keys$/.test(path));
    const issued = ok<{ keyId: string; stored: { location: string } }>(await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--operations', 'ingest']), 'an issue for the manifest\'s app');
    const afterIssue = { ...items(), stored: issued.stored.location };
    namesTheOtherApp((method, path) => method === 'POST' && /\/keys\/[^/]+\/adoptions$/.test(path));
    const adopted = ok<{ keyId: string; stored: { location: string } }>(await world.gb(['--profile', 'front', '--admin', 'keys', 'adopt', issued.keyId]), 'an adoption of that key');
    assert.equal(front.met(), 2, 'both answers were the peer\'s');
    assert.deepEqual({ afterIssue, afterAdoption: { ...items(), stored: adopted.stored.location } }, {
        afterIssue: { own: issued.keyId, theirs: otherKey.keyId, ownApp: appId, stored: `genesysbrain/${own}` },
        afterAdoption: { own: adopted.keyId, theirs: otherKey.keyId, ownApp: appId, stored: `genesysbrain/${own}` },
    }, 'each key in its own app\'s item, the other app\'s item as it was');
});

test('a profile\'s keychain file gone since gb profile add is refused before the request that would answer the secret', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system' }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const path = join(world.home, 'gone.keychain-db');
    for (const args of [['create-keychain', '-p', 'TEST-gone', path], ['set-keychain-settings', path]]) assert.equal(spawnSync('security', args, { encoding: 'utf8' }).status, 0);
    const profile = world.profileArgs('gone');
    profile[profile.indexOf('--keychain') + 1] = path;
    ok(await world.gb(profile), 'gb profile add gone');
    assert.equal(spawnSync('security', ['delete-keychain', path], { encoding: 'utf8' }).status, 0);
    const keys = (await keyRows(world)).length;
    const dataSessions = async () => (await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*)::text AS n FROM core.authentication_sessions WHERE session_use = 'data'`)[0]!.n;
    const before = await dataSessions();
    // An administrator's command: its own session's exchange and logout are its frame, and the issue is refused before its request.
    const issue = await world.gb(['--profile', 'gone', '--admin', 'keys', 'create', '--operations', 'ingest']);
    assert.equal(issue.status, 2, issue.stdout + issue.stderr);
    assert.equal((JSON.parse(issue.stdout) as { code: string }).code, 'keychain_missing');
    assert.equal((await keyRows(world)).length, keys, 'no key issued');
    // A sign-in: refused before its exchange, no request at all.
    const answered = world.h.answered.length;
    const login = await world.gb(['--profile', 'gone', 'auth', 'login']);
    assert.equal(login.status, 2, login.stdout + login.stderr);
    assert.equal((JSON.parse(login.stdout) as { code: string }).code, 'keychain_missing');
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.equal(await dataSessions(), before, 'no session of the data plane minted');
});

// An adoption to the keychain reads the adopted key's app first, and that answer's app -- of no pattern in its schema -- would name the
// item, the store and the outcome: it is held to an app id's grammar before the adoption, a peer's text of another form never printed.
test('an adoption to the keychain whose key\'s app the core answers in no form of an app\'s id is refused before it is sent, the old key untouched', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system' }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const isGetKey = (keyId: string) => (method: string, path: string) => method === 'GET' && path.split('?')[0]!.endsWith(`/keys/${keyId}`);
    const isAdoptionOf = (keyId: string) => (a: { readonly method: string; readonly path: string | null }) => a.method === 'POST' && a.path !== null && a.path.endsWith(`/keys/${keyId}/adoptions`);
    // The control: an old key adopted to the keychain through the front as it came, into its own app's item.
    const first = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-old-1.env')]), 'the first old key');
    const control = ok<{ stored: { location: string } }>(await world.gb(['--profile', 'front', '--admin', 'keys', 'adopt', first.keyId]), 'the control adoption');
    assert.equal(control.stored.location, `genesysbrain/front/key/${projectId}/${appId}`, 'the control: the heir in its own app\'s item');
    const second = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-old-2.env')]), 'the second old key');
    front.arm(isGetKey(second.keyId), {
        rewrite: (status, body) => (status === 200 ? { status, body: JSON.stringify({ ...JSON.parse(body.toString('utf8')) as object, appId: `${appId}"TEST${'a'.repeat(50_000)}` }) } : undefined),
    });
    const run = await world.gb(['--profile', 'front', '--admin', 'keys', 'adopt', second.keyId]);
    assert.equal(front.met(), 1, 'the control: the key\'s app was the peer\'s');
    assert.equal(run.status, 1, run.stdout.slice(0, 400));
    assert.equal((JSON.parse(run.stdout) as { code: string }).code, 'response_invalid');
    assert.equal(world.h.answered.filter(isAdoptionOf(second.keyId)).length, 0, 'no adoption sent');
    const rows = await world.h.scratch.sql<Array<{ revoked_at: Date | null }>>`SELECT revoked_at FROM core.api_keys WHERE key_id = ${second.keyId}`;
    assert.equal(rows[0]?.revoked_at, null, 'the old key untouched');
    assert.ok(run.stdout.length < 4_096 && run.stderr.length < 4_096, `the outputs bounded: ${run.stdout.length} and ${run.stderr.length} characters`);
});
