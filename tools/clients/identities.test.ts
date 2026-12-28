// A project's identity classes through the CLI and the TypeScript SDK on the real core: an administrator links two identities, vetoes two,
// unmerges members of a class and removes an unmerge's cut under `gb --admin` and with an administrator's session, each answered with the
// classes it leaves, refused by its problem where it must be; and lists the project's identities -- in clear each one's forms beside its
// tag and the pairs the judge is unsure of, rendered by the real masker --, a pair it lists linked by the names it gives, and listed no
// more; a member refused by the core, a key before any request; the list's help the surface's words.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportClientKey, generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrainError, OPERATIONS, type IdentityList, type TagValue, type UnsurePair } from '../../packages/sdk/src/index.ts';
import { identityLine, pairLine } from '../../apps/cli/src/commands/identities.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { PERSON, REPO, cliHome, clientsWorld, type ClientsWorld } from './testing/world.ts';

const [A, B, C, D] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c', '0d0d0d0d0d0d0d0d'];
const ELSEWHERE = '0f0f0f0f0f0f0f0f';

/** Identities of a project, written as the registry holds one: A, B and C persons, D an organization. */
async function identities(world: ClientsWorld, projectId: string): Promise<void> {
    for (const [id, type] of [[A, 'PERSON'], [B, 'PERSON'], [C, 'PERSON'], [D, 'ORGANIZATION']] as const) {
        await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', ${type}, ${id.repeat(4)})`;
    }
}

type Classes = { readonly generation: number; readonly classes: ReadonlyArray<{ readonly root: string; readonly type: string; readonly members: readonly string[] }>; readonly refused: readonly unknown[] };
const members = (answer: Classes) => answer.classes.map((c) => c.members);

test('the classes through gb: a link, a veto, an unmerge and its cut removed under gb --admin, each answered with the classes it leaves; refused by its problem, and outside gb --admin or with an agent\'s key before any request', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, agent } = await personMakesAgent(world);
    await identities(world, projectId);
    const answered = world.h.answered.length;
    for (const [args, credential] of [[['identities', 'link', A, B], {}], [['identities', 'veto', A, B], {}], [['identities', 'unmerge', '--members', A, '--generation', '0'], agent],
        [['identities', 'remove-unmerge', '--unmerge', '1', '--generation', '0'], {}]] as const) {
        const run = await world.gb([...args], credential);
        assert.deepEqual([run.status, (JSON.parse(run.stdout) as { code: string }).code], [3, 'admin_session_required'], args.join(' '));
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    const gb = async (...args: string[]) => ok<Classes>(await world.gb(['--admin', 'identities', ...args]), `gb --admin identities ${args.join(' ')}`);
    assert.deepEqual(await gb('link', A, B), { generation: 1, classes: [{ root: A, type: 'PERSON', members: [A, B] }], refused: [] });
    assert.deepEqual(members(await gb('link', C, B)), [[A, B, C]]);
    const moved = await world.gb(['--admin', 'identities', 'unmerge', '--members', C, '--generation', '1']);
    assert.deepEqual([moved.status, (JSON.parse(moved.stdout) as { code: string }).code], [2, 'generation_moved'], 'the generation read is not the current one');
    assert.deepEqual(members(await gb('unmerge', '--members', C, '--generation', '2')), [[A, B], [C]], 'the link taken out, a veto between C and each of the rest');
    assert.deepEqual(members(await gb('unmerge', '--members', B, '--generation', '3')), [[A], [B]], 'each apart again, the links undone');
    assert.deepEqual((await gb('link', A, D, '--type', 'PERSON')).classes, [{ root: A, type: 'PERSON', members: [A, D] }], 'across two types, the type named');
    const across = await world.gb(['--admin', 'identities', 'link', D, C]);
    assert.deepEqual([across.status, (JSON.parse(across.stdout) as { code: string }).code], [2, 'link_across_veto'], 'the veto of A and C kept');
    const none = await world.gb(['--admin', 'identities', 'veto', A, ELSEWHERE]);
    assert.deepEqual([none.status, (JSON.parse(none.stdout) as { code: string }).code], [5, 'identity_not_found'], 'not found, as a project or a Space');
    const key = randomUUID();
    const keyed = await gb('veto', B, D, '--idempotency-key', key);
    assert.deepEqual(await gb('veto', D, B, '--idempotency-key', key), keyed, 'asked again with its key, the first answer');
    const reused = await world.gb(['--admin', 'identities', 'link', B, D, '--type', 'PERSON', '--idempotency-key', key]);
    assert.deepEqual([reused.status, (JSON.parse(reused.stdout) as { code: string }).code], [6, 'idempotency_key_reused'], 'another request under the key');
    const [{ vetoes }] = await world.h.scratch.sql<Array<{ vetoes: number }>>`SELECT count(*)::int AS vetoes FROM core.identity_vetoes WHERE project_id = ${projectId}`;
    assert.equal(vetoes, 4, 'the unmerges\' vetoes: A and C, B and C, A and B; and the veto of B and D, once');
    assert.deepEqual(members(await gb('remove-unmerge', '--unmerge', '3', '--generation', '6')), [[A, D], [B], [C]], 'the cut of C lifted: the classes of its vetoes\' identities');
    assert.deepEqual(members(await gb('link', D, C)), [[A, C, D]], 'a link across the cut lifted holds');
    const gone = await world.gb(['--admin', 'identities', 'remove-unmerge', '--unmerge', '3', '--generation', '8']);
    assert.deepEqual([gone.status, (JSON.parse(gone.stdout) as { code: string }).code], [5, 'unmerge_not_found'], 'none of its vetoes stands');
});

test('the classes through the TypeScript SDK: linked, vetoed, unmerged and its cut removed under an administrator\'s session; another project\'s identity and a link across a veto refused by their problem, a member by the core, the data plane\'s session before any request', async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    await identities(world, projectId);
    const other = await admin.createProject({ name: 'TEST-other' });
    await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${other.projectId}, ${ELSEWHERE}, 'name', 'PERSON', ${ELSEWHERE.repeat(4)})`;
    assert.deepEqual(members(await admin.linkIdentities({ projectId, identity: A, other: B }) as Classes), [[A, B]]);
    const vetoed = await admin.vetoIdentities({ projectId, identity: B, other: C }) as Classes;
    assert.deepEqual([vetoed.generation, members(vetoed)], [2, [[A, B], [C]]]);
    assert.deepEqual(members(await admin.unmergeIdentities({ projectId, members: [B], generation: 2 }) as Classes), [[A], [B]]);
    await assert.rejects(admin.vetoIdentities({ projectId, identity: A, other: D, generation: 2 }), (error: unknown) => error instanceof GenesysBrainError && error.code === 'generation_moved');
    const refusedBy = (code: string) => (error: unknown) => error instanceof GenesysBrainError && error.code === code;
    const idempotencyKey = randomUUID();
    const linked = await admin.linkIdentities({ projectId, identity: C, other: D, type: 'PERSON', idempotencyKey }) as Classes;
    assert.deepEqual(await admin.linkIdentities({ projectId, identity: D, other: C, type: 'PERSON', idempotencyKey }), linked, 'its key again: the first answer');
    await assert.rejects(admin.vetoIdentities({ projectId, identity: C, other: D, idempotencyKey }), refusedBy('idempotency_key_reused'));
    await admin.linkIdentities({ projectId, identity: A, other: C });
    await assert.rejects(admin.linkIdentities({ projectId, identity: A, other: ELSEWHERE }), refusedBy('identity_not_found'), 'another project\'s');
    await assert.rejects(admin.linkIdentities({ projectId, identity: B, other: C }), refusedBy('link_across_veto'), 'the cut of A and B refuses it');
    const lifted = await admin.removeUnmerge({ projectId, unmerge: 3, generation: 5 }) as Classes;
    assert.deepEqual([lifted.generation, members(lifted)], [6, [[A, C, D], [B]]], 'the cut of A and B lifted, the link it took out still out');
    assert.deepEqual(members(await admin.linkIdentities({ projectId, identity: B, other: C }) as Classes), [[A, B, C, D]], 'a link across the cut lifted holds');
    await admin.addMember({ projectId, spaceId, subject: 'sdk-member' });
    const member = await world.h.signIn('sdk-member', { use: 'admin' });
    await assert.rejects(world.sdk({ kind: 'session', bearer: member.bearer, clientKey: member.key, use: 'admin' }).vetoIdentities({ projectId, identity: A, other: B }),
        refusedBy('operation_not_permitted'), 'a member');
    const signedIn = await world.h.signIn(PERSON);
    const data = world.sdk({ kind: 'session', bearer: signedIn.bearer, clientKey: signedIn.key, use: 'data' });
    const answered = world.h.answered.length;
    await assert.rejects(data.unmergeIdentities({ projectId, members: [A], generation: 0 }), refusedBy('admin_session_required'));
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
});

/** Three persons' pages, one of them named two ways: each name its own identity, which the judge, scoring every pair it reads 0.45 -- below its threshold, 0.5, and a step of its grid from it --, leaves apart and unsure of. */
const NAMES = ['Ilvana Morrecht', 'I. Morrecht', 'Teodric Banse'];
const PAGES = ['Ilvana Morrecht chaired the TEST board.', 'I. Morrecht signed the TEST minutes.', 'Teodric Banse kept the TEST minutes.'];
const LISTED_WORLD = { double: { names: NAMES.map((surface) => ({ surface, category: 'person' as const })) }, judge: judgeDouble({ score: () => 0.45 }) };
const CLEAR = { mode: 'clear' } as const;

/** A list as a client hands it on: each identity beside its forms' values where rendered, the pairs held and how many. */
type Listed = Omit<IdentityList, 'data'> & {
    readonly data: ReadonlyArray<IdentityList['data'][number] & { readonly values?: readonly TagValue[] }>; readonly unsure?: readonly UnsurePair[]; readonly unsureOf?: number;
};

/** The project's pages written by the person's data session, the stages and the identity steps they ask settled: the worker, still serving. */
async function seeded(t: TestContext, world: ClientsWorld, projectId: string, spaceId: string) {
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'data' });
    const data = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' });
    const worker = await world.worker(t);
    for (const content of PAGES) await data.ingestMemory({ projectId, spaceId, content });
    await worker.settled();
    return { data, worker };
}

/**
 * What a list in clear asked with pairs holds, read against the names: three persons, each one writing and one form, its value its name;
 * the two of one surname the one pair the judge is unsure of, smaller id first, each side beside its name. Its pair, and an id's name.
 */
function heldToNames(listed: Listed, asked: number): UnsurePair {
    const named = new Map(listed.data.map((row) => [row.values?.[0] !== undefined && 'value' in row.values[0] ? row.values[0].value : '', row]));
    assert.deepEqual([...named.keys()].sort(), [...NAMES].sort(), JSON.stringify(listed.data));
    for (const row of listed.data) {
        assert.deepEqual([row.type, row.tag, row.writings, row.forms, row.values?.length, row.root, row.members], ['PERSON', `[PERSON_${row.identity}]`, 1, 1, 1, row.identity, [row.identity]]);
    }
    const [identity, other] = [named.get('Ilvana Morrecht')!.identity, named.get('I. Morrecht')!.identity].sort() as [string, string];
    const nameOf = (id: string) => (id === named.get('Ilvana Morrecht')!.identity ? 'Ilvana Morrecht' : 'I. Morrecht');
    const pair: UnsurePair = { identity, other, score: 0.45, threshold: 0.5, values: [{ tag: `[PERSON_${identity}]`, value: nameOf(identity) }, { tag: `[PERSON_${other}]`, value: nameOf(other) }] };
    assert.deepEqual([listed.unsure, listed.unsureOf, listed.pairs], [[pair], 1, asked], 'the one pair the judge is unsure of, beside its names');
    return pair;
}

/** A session of `subject`'s in a credentials file the CLI reads by GB_CREDENTIALS, at 0600 in the world's home: its path. */
async function sessionFile(world: ClientsWorld, subject: string): Promise<string> {
    const key = await generateClientKey({ extractable: true });
    const { bearer } = await world.h.signIn(subject, { key });
    const path = join(world.home, `${subject}.env`);
    writeFileSync(path, `GB_SESSION=${bearer}\nGB_CLIENT_KEY=${await exportClientKey(key)}\n`, { mode: 0o600 });
    chmodSync(path, 0o600);
    return path;
}

// @lesson -- red with a list's slot no form fills shown as a search's tag (apps/cli/src/commands/identities.ts, shown): the words of a search.
test('@lesson the text of a list says a slot no form fills, and a side no form holds, as a list\'s and never as a search\'s', () => {
    const [greta, none] = [{ tag: `[PERSON_${A}]`, value: 'Greta Lindqvist' }, { tag: `[PERSON_${B}]`, reason: 'not_held' }] as const;
    const row = { identity: A, type: 'PERSON', tag: `[PERSON_${A}]`, root: A, members: [A], documents: 2, passages: 2, writings: 2, forms: 2, values: [greta, { ...none, tag: greta.tag }] };
    assert.equal(identityLine(row as never), `[PERSON_${A}] PERSON: Greta Lindqvist; [PERSON_${A}] (no form held) (documents 2, passages 2, writings 2; class ${A}: ${A})`);
    assert.equal(pairLine({ identity: A, other: B, score: 0.45, threshold: 0.5, values: [greta, none] } as never), `unsure 0.45 (threshold 0.5): [PERSON_${A}] Greta Lindqvist; [PERSON_${B}] (no form held)`);
});

// @lesson -- red with the CLI's client of a list given no anchor (apps/cli/src/main.ts, runOperation; context.ts, sealsFor): every list
// asked in clear refused reply_signing_key_unknown; with the list printed in another form (commands/identities.ts); or with a total of none
// given for pairs no record holds (packages/client/src/rendering.ts, listOpened): a line of pairs and `unsureOf: 0` printed for none asked.
test('@lesson the list through gb, with the data session and under gb --admin: in clear each identity\'s form beside its tag and the pair the judge is unsure of, in JSON, NDJSON and text; in clear with no pair asked, no line of pairs and no total; masked, no value and no pair, the masker not called; a page at a time; a member refused by the core; the pair linked by its identity and other, then listed no more', async (t) => {
    const world = await clientsWorld(t, LISTED_WORLD);
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    const { worker } = await seeded(t, world, projectId, spaceId);
    /** A run of the list that must end well, `admin` under gb --admin: what it printed, read as JSON. */
    const listed = async (args: readonly string[], admin = false) => {
        const run = await world.gb([...(admin ? ['--admin'] : []), 'identities', 'list', ...args], admin ? {} : person);
        assert.equal(run.status, 0, `${admin ? 'gb --admin ' : 'gb '}identities list ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        return JSON.parse(run.stdout) as Listed;
    };
    const calls = world.calls.list;
    const clear = await listed(['--consent', 'clear', '--pairs', '3']);
    const pair = heldToNames(clear, 3);
    assert.equal(world.calls.list - calls, 1, 'the masker renders it once');
    assert.deepEqual(await listed(['--consent', 'clear', '--pairs', '3'], true), clear, 'the administrator\'s session reads the same page');
    const { data, unsure, unsureOf, ...rest } = clear;
    const ndjson = await world.gb(['identities', 'list', '--consent', 'clear', '--pairs', '3', '--format', 'ndjson'], person);
    assert.deepEqual(ndjson.stdout.trim().split('\n').map((line) => JSON.parse(line) as unknown), [...data, { unsure, unsureOf }, rest], 'NDJSON: the identities, the pairs, the rest');
    const text = await world.gb(['identities', 'list', '--consent', 'clear', '--pairs', '3', '--format', 'text'], person);
    const [a, b] = pair.values as readonly [{ tag: string; value: string }, { tag: string; value: string }];
    assert.deepEqual(text.stdout.trim().split('\n'), [
        ...data.map((row) => `${row.tag} PERSON: ${(row.values![0] as { value: string }).value} (documents ${row.documents}, passages ${row.passages}, writings 1; class ${row.identity}: ${row.identity})`),
        `unsure 0.45 (threshold 0.5): ${a.tag} ${a.value}; ${b.tag} ${b.value}`,
        `generation: ${rest.generation}`, 'nextCursor: null', 'pairs: 3', `presentation: ${JSON.stringify(rest.presentation)}`, 'unsureOf: 1',
    ], 'text: an identity a line, its forms in its tag\'s place; a pair a line; the rest');
    const masked = await listed([]);
    assert.deepEqual([masked.data.map((row) => [row.forms, row.values]), masked.unsure, masked.unsureOf, masked.pairs, (masked.presentation as { effective?: string }).effective],
        [data.map(() => [0, undefined]), undefined, undefined, 0, 'masked'], 'masked: the core\'s page alone');
    assert.equal(world.calls.list - calls, 4, 'no call of the masker for the masked page');
    const unasked = await listed(['--consent', 'clear']);
    const { data: rows, ...others } = unasked;
    assert.deepEqual([others.pairs, Object.hasOwn(unasked, 'unsure'), Object.hasOwn(unasked, 'unsureOf')], [0, false, false], 'JSON: no pair asked, none read, no total of none');
    const unaskedLines = await world.gb(['identities', 'list', '--consent', 'clear', '--format', 'ndjson'], person);
    assert.deepEqual(unaskedLines.stdout.trim().split('\n').map((line) => JSON.parse(line) as unknown), [...rows, others], 'NDJSON: the identities, then the rest, no line of pairs');
    const unaskedText = await world.gb(['identities', 'list', '--consent', 'clear', '--format', 'text'], person);
    assert.deepEqual(unaskedText.stdout.trim().split('\n').slice(rows.length),
        [`generation: ${others.generation}`, 'nextCursor: null', 'pairs: 0', `presentation: ${JSON.stringify(others.presentation)}`], 'text: the rest, no unsureOf');
    const first = await listed(['--limit', '2']);
    const second = await listed(['--limit', '2', '--cursor', String(first.nextCursor)]);
    assert.deepEqual([first.nextCursor, [...first.data, ...second.data].map((row) => row.identity), second.nextCursor], [first.data[1]?.identity, data.map((row) => row.identity), null]);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    await world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' }).addMember({ projectId, spaceId, subject: 'TEST-member' });
    const member = await world.gb(['identities', 'list', '--consent', 'clear'], { env: { GB_CREDENTIALS: await sessionFile(world, 'TEST-member') } });
    assert.deepEqual([member.status, (JSON.parse(member.stdout) as { code: string }).code], [4, 'operation_not_permitted'], member.stdout);
    const linked = ok<{ classes: unknown }>(await world.gb(['--admin', 'identities', 'link', pair.identity, pair.other]), 'gb --admin identities link');
    assert.deepEqual(linked.classes, [{ root: pair.identity, type: 'PERSON', members: [pair.identity, pair.other] }]);
    await worker.settled();
    const after = await listed(['--consent', 'clear', '--pairs', '3']);
    assert.deepEqual([after.unsure, after.unsureOf, after.data.find((row) => row.identity === pair.other)?.members], [[], 0, [pair.identity, pair.other]], 'linked, the pair listed no more');
});

// @lesson -- red with a list's page read against its reply's envelope (packages/sdk/src/client.ts, answersPage), or `--all` granted by a
// list of the CLI's own and walked after the command's handler (apps/cli/src/main.ts, ownFlags, runOperation): paginate refused, `--all` a
// usage error or one page alone; or with the pairs, the project's, asked of every page and dropped (commands/identities.ts, prepare).
test('@lesson the list walked page after page, a call and a rendering a page: the TypeScript SDK\'s paginate and gb identities list --all in clear, every row in its order, in JSON, NDJSON and text; --all beside pairs refused before any request', async (t) => {
    const world = await clientsWorld(t, LISTED_WORLD);
    const { projectId, spaceId, person } = await personMakesWorkspace(world);
    const { data } = await seeded(t, world, projectId, spaceId);
    const whole = await data.listIdentities({ projectId, consent: CLEAR }) as Listed;
    assert.equal(whole.data.length, NAMES.length, 'the control: one page of every identity');
    const calls = world.calls.list;
    const walked: unknown[] = [];
    const walk = async () => {
        for await (const row of data.paginate('listIdentities', { projectId, consent: CLEAR, limit: 1 })) walked.push(row);
    };
    await assert.doesNotReject(walk(), 'the SDK walks a list the core answers encrypted');
    assert.deepEqual(walked, whole.data, 'the SDK: every row in its order, its form beside its tag');
    assert.equal(world.calls.list - calls, NAMES.length, 'a rendering a page, a row a page');
    const all = ['identities', 'list', '--all', '--limit', '1', '--consent', 'clear'];
    const json = await world.gb(all, person);
    assert.equal(json.status, 0, json.stdout + json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), { data: whole.data, nextCursor: null }, 'JSON: every row, no cursor past them');
    const ndjson = await world.gb([...all, '--format', 'ndjson'], person);
    assert.deepEqual(ndjson.stdout.trim().split('\n').map((line) => JSON.parse(line) as unknown), whole.data, 'NDJSON: a row a line');
    const text = await world.gb([...all, '--format', 'text'], person);
    assert.deepEqual(text.stdout.trim().split('\n'), [...whole.data.map((row) => identityLine(row as never)), 'nextCursor: null'], 'text: an identity a line, as a page prints it');
    const answered = world.h.answered.length;
    const paired = await world.gb([...all, '--pairs', '1'], person);
    assert.deepEqual([paired.status, (JSON.parse(paired.stdout) as { code: string }).code], [2, 'usage'], paired.stdout);
    assert.equal(world.h.answered.length, answered, '--all beside pairs: no request reached the core');
});

// @lesson -- red with the list's rendering read by the SDK without its places (packages/client/src/rendering.ts, placesOf, listOpened): no
// value beside an identity's tag, or no pair, reached what the SDK returned.
test('@lesson the list through the TypeScript SDK, with the data session and the administrator\'s: in clear each identity\'s form beside its tag and the pair the judge is unsure of, its identity and other the names linkIdentities takes; masked, no value; a member refused by the core, an agent\'s key before any request; the pair linked, then listed no more', async (t) => {
    const world = await clientsWorld(t, LISTED_WORLD);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { data, worker } = await seeded(t, world, projectId, spaceId);
    const clear = await data.listIdentities({ projectId, consent: CLEAR, pairs: 3 }) as Listed;
    const pair = heldToNames(clear, 3);
    assert.deepEqual(await admin.listIdentities({ projectId, consent: CLEAR, pairs: 3 }), clear, 'the administrator\'s session reads the same page');
    assert.equal(heldToNames(await data.listIdentities({ projectId, consent: CLEAR, pairs: 1 }) as Listed, 1).identity, pair.identity, 'one record asked: the same pair');
    const masked = await data.listIdentities({ projectId }) as Listed;
    assert.deepEqual([masked.data.map((row) => [row.forms, row.values]), masked.unsure, masked.unsureOf], [clear.data.map(() => [0, undefined]), undefined, undefined]);
    await admin.addMember({ projectId, spaceId, subject: 'TEST-member' });
    const member = await world.h.signIn('TEST-member', { use: 'admin' });
    await assert.rejects(world.sdk({ kind: 'session', bearer: member.bearer, clientKey: member.key, use: 'admin' }).listIdentities({ projectId, consent: CLEAR }),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'operation_not_permitted', 'a member');
    const { appId } = await admin.createApp({ projectId, name: 'TEST-agent', kind: 'agent' }) as { appId: string };
    const agentKey = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search'], spaces: [spaceId], clientKey: agentKey }) as unknown as { apiKey: { reveal(): string } };
    const answered = world.h.answered.length;
    await assert.rejects(world.sdk({ kind: 'apiKey', bearer: issued.apiKey.reveal(), clientKey: agentKey }).listIdentities({ projectId }),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'key_not_accepted', 'an agent\'s key');
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    const linked = await admin.linkIdentities({ projectId, identity: pair.identity, other: pair.other }) as { classes: unknown };
    assert.deepEqual(linked.classes, [{ root: pair.identity, type: 'PERSON', members: [pair.identity, pair.other] }]);
    await worker.settled();
    const after = await data.listIdentities({ projectId, consent: CLEAR, pairs: 3 }) as Listed;
    assert.deepEqual([after.unsure, after.unsureOf], [[], 0], 'linked, the pair listed no more');
});

// @lesson -- red with the window's end at the masker refused as a proof that does not hold (services/masker/src/calls/identityList.ts,
// identityList), or answered without the core's Date (services/core/src/http/identityListRoute.ts, failed): a client whose clock is a
// minute behind is told `internal`, signs nothing again, and has its list some of the times it asks.
test('@lesson the list asked by a client whose clock is a minute behind, its proof within its window at the core and past it when the masker reads it: refused client_proof_stale, signed again by the answer\'s Date, and rendered', async (t) => {
    const world = await clientsWorld(t, LISTED_WORLD);
    const { projectId, spaceId } = await personMakesWorkspace(world);
    const { data } = await seeded(t, world, projectId, spaceId);
    const listed = await data.listIdentities({ projectId, consent: CLEAR }) as Listed;
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'data' });
    const behind = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }, { now: () => world.h.clock.now() - 64_000 });
    const from = world.h.answered.length;
    world.hooks.beforeList = () => {
        world.hooks.beforeList = undefined;
        world.h.clock.advance(2_000);
    };
    assert.deepEqual(await behind.listIdentities({ projectId, consent: CLEAR }), listed, 'the list a client on the core\'s clock has');
    assert.deepEqual(world.h.answered.slice(from).filter((a) => a.path?.endsWith('/identity-lists')).map((a) => [a.status, a.outcome?.reason]), [[401, 'client_proof_stale'], [200, undefined]]);
    assert.equal(world.calls.list, 3, 'the masker asked for each: the core took both proofs');
    assert.equal(Math.round(behind.clockOffsetMs / 1000), 64, 'the clock corrected by the Date');
});

// @lesson -- red with a parameter's description left out of its input (tools/clients/generate.ts, parameterSchema): `--limit` and
// `--cursor` helped with no word of what they take.
test('@lesson the help of `gb identities list`: --consent, --pairs, --limit and --cursor, each with the surface\'s description, alike in --help and gb describe, with no profile', async (t) => {
    const home = cliHome(t, { person: 'TEST', password: 'TEST' });
    t.after(() => home.close());
    type Described = { readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string | null; readonly schema: { readonly description?: string } }>; readonly flags: readonly string[] };
    const help = ok<Described>(await home.gb(['identities', 'list', '--help']), 'gb identities list --help');
    assert.deepEqual(ok(await home.gb(['describe', 'identities', 'list']), 'gb describe identities list'), help);
    const served = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'openapi-served.json'), 'utf8')) as {
        components: { parameters: Record<string, { description?: string }>; schemas: Record<string, { properties: Record<string, { description?: string }> }> };
    };
    const declared = {
        consent: served.components.schemas.IdentityListRequest!.properties.consent!.description, pairs: served.components.schemas.IdentityListRequest!.properties.pairs!.description,
        limit: served.components.parameters.Limit!.description, cursor: served.components.parameters.Cursor!.description,
    };
    for (const [name, description] of Object.entries(declared)) {
        assert.ok(typeof description === 'string' && description.length > 0, `the surface describes ${name}`);
        const argument = help.arguments.find((a) => a.name === name);
        assert.deepEqual([argument?.flag, argument?.schema.description], [`--${name}`, description], name);
        assert.ok(help.flags.includes(name), `--${name}, a flag of the command`);
    }
    assert.deepEqual(help.arguments.map((a) => a.name).sort(), OPERATIONS.listIdentities.inputs.filter((i) => i.in !== 'reply').map((i) => i.name).sort(), 'every argument but the reply key the client mints');
});
