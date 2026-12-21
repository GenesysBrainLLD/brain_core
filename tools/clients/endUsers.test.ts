// An app's end user and a person's requests through the CLI and the TypeScript SDK on the real core: the end user minted with the app's key,
// GB-End-User held to her form by the client before any request -- a name, an amount, an e-mail, a name padded to 43 characters, an id of
// no minted form, each refused by its argument and its value printed nowhere --; her request asked through the key, a member's with her
// session, each reading its own state; the administrator listing and closing them under gb --admin. What each costs is the routes' own
// (services/core/src/http/endUserRoutes.test.ts, personRequestRoutes.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrainError, Secret, type Credential } from '../../packages/sdk/src/index.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

const [A, B] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b'];

/** What a client writes as an end user that no server minted. */
const NOT_MINTED = ['tessa.coppervale', '1250000', 'tessa.coppervale@example.com', `tessacoppervale${'0'.repeat(28)}`, 'TEST-user-42'];

async function identities(world: ClientsWorld, projectId: string): Promise<void> {
    for (const id of [A, B]) await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
}

const codeOf = (run: { readonly stdout: string }) => (JSON.parse(run.stdout) as { code: string }).code;

// @lesson -- red with `--all` granted by a list of the CLI's own (apps/cli/src/main.ts, ownFlags): `gb requests list --all` a usage error.
test('@lesson through gb: the app\'s key mints an end user, under gb --admin too; GB-End-User of no minted form, or beside a document or a document\'s page, refused before any request, named by its flag, its value printed nowhere; her requests asked, read, listed -- every page with --all -- and closed under gb --admin', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, agent, person } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    await identities(world, projectId);
    const minting = world.h.answered.length;
    const { endUserId } = ok<{ endUserId: string }>(await world.gb(['end-users', 'create'], agent), 'gb end-users create');
    assert.match(endUserId, /^eu_[a-f0-9]{24}$/);
    const minted = world.h.answered.length - minting;
    // An end user is an app's: under gb --admin the key mints her with the requests it makes without, no administrator's session opened
    // for it; and a person's session alone mints none, refused before any request.
    const admin = world.h.answered.length;
    assert.match(ok<{ endUserId: string }>(await world.gb(['--admin', 'end-users', 'create'], agent), 'gb --admin end-users create').endUserId, /^eu_[a-f0-9]{24}$/);
    assert.equal(world.h.answered.length - admin, minted, 'under gb --admin, the requests of the key alone');
    // In the shell of gb --admin too, whose session takes every line of an administrator's: a line of the key alone mints with the key.
    const shell = await world.gb(['--admin'], { ...agent, stdin: 'end-users create\n' });
    assert.equal(shell.status, 0, shell.stdout + shell.stderr);
    assert.match(shell.stdout, /"endUserId":\s*"eu_[a-f0-9]{24}"/);
    // A document's pages name no end user, nor carry a single ingest's other inputs: each given beside --document, or as a member of the
    // file, is refused before any request, never dropped into the app's pages; a flag by its name, a member by its presence.
    const document = join(world.workdir, 'document.json');
    writeFileSync(document, JSON.stringify({ pages: ['TEST her private page.'] }));
    const flags = [['--end-user', endUserId], ['--end-user', 'tessa.coppervale@example.com'], ['--document-page', 'pdf_00000000000000aa/9'],
        ['--provenance', '{"sourceDoc":"pdf_00000000000000aa","pageNumber":"9","docType":"pdf"}']] as const;
    for (const [flag, value] of flags) {
        const answered = world.h.answered.length;
        const run = await world.gb(['memories', 'ingest', '--document', document, flag, value, '--publish'], agent);
        assert.deepEqual([run.status, codeOf(run)], [2, 'usage'], run.stdout + run.stderr);
        assert.equal(world.h.answered.length, answered, `${flag} beside a document: no request reached the core`);
        assert.ok(!`${run.stdout}${run.stderr}`.includes(value) && `${run.stdout}${run.stderr}`.includes(flag), `${flag}: named by its flag, its value printed nowhere`);
    }
    // A single ingest that names a document's page and an end user together, refused before any request as the core refuses it before
    // any statement: a document is its app's.
    const paged = world.h.answered.length;
    const both = await world.gb(['memories', 'ingest', '--content', 'TEST her page.', '--document-page', 'pdf_00000000000000aa/1', '--end-user', endUserId], agent);
    assert.deepEqual([both.status, codeOf(both)], [2, 'invalid_request'], both.stdout + both.stderr);
    assert.equal(world.h.answered.length, paged, 'a page beside an end user: no request reached the core');
    for (const member of [{ endUser: endUserId }, { end_user: 'tessa.coppervale@example.com' }, { publishToSpace: true }]) {
        writeFileSync(document, JSON.stringify({ pages: ['TEST her private page.'], ...member }));
        const answered = world.h.answered.length;
        const run = await world.gb(['memories', 'ingest', '--document', document], agent);
        assert.deepEqual([run.status, codeOf(run)], [2, 'usage'], run.stdout + run.stderr);
        assert.equal(world.h.answered.length, answered, 'a member of the file: no request reached the core');
        const printed = `${run.stdout}${run.stderr}`;
        assert.ok(!Object.entries(member).some(([name, value]) => printed.includes(name) || (typeof value === 'string' && printed.includes(value))), 'printed nowhere');
    }
    const answered = world.h.answered.length;
    // Outside the manifest's folder no key of the app is found, and the session is the one credential there is: the operation is the key's,
    // refused as the SDKs refuse a session at it, never with a sign-in to do.
    const bySession = await world.gb(['end-users', 'create', '--project', projectId], { cwd: world.home, env: { ...person.env, GB_API_KEY: null, GB_CLIENT_KEY: null } });
    assert.deepEqual([bySession.status === 0, codeOf(bySession)], [false, 'api_key_required'], bySession.stdout);
    assert.match(bySession.stderr, /takes the app's key alone/);
    assert.equal(world.h.answered.length, answered, 'a session alone: no request reached the core');
    for (const value of NOT_MINTED) {
        const answered = world.h.answered.length;
        const run = await world.gb(['requests', 'erasure', A, '--end-user', value], agent);
        assert.deepEqual([run.status, codeOf(run)], [2, 'invalid_request'], value);
        assert.equal(world.h.answered.length, answered, `${value}: no request reached the core`);
        assert.ok(!`${run.stdout}${run.stderr}`.includes(value), `${value}: printed nowhere`);
        assert.ok(`${run.stdout}${run.stderr}`.includes('endUser'), `${value}: named by its argument`);
    }
    const asked = ok<{ requestId: string; state: string }>(await world.gb(['requests', 'erasure', A, '--end-user', endUserId], agent), 'gb requests erasure');
    assert.equal(asked.state, 'open');
    assert.equal(ok<{ requestId: string }>(await world.gb(['requests', 'erasure', A, '--end-user', endUserId], agent), 'asked again').requestId, asked.requestId);
    assert.deepEqual(ok<{ state: string }>(await world.gb(['requests', 'get', asked.requestId, '--end-user', endUserId], agent), 'gb requests get').state, 'open');
    const unminted = await world.gb(['requests', 'get', asked.requestId, '--end-user', `eu_${'0d'.repeat(12)}`], agent);
    assert.deepEqual([unminted.status, codeOf(unminted)], [5, 'end_user_not_found']);
    const listed = ok<{ data: Array<{ requestId: string; askedBy: { kind: string; id: string } }> }>(await world.gb(['--admin', 'requests', 'list']), 'gb --admin requests list');
    assert.deepEqual(listed.data.map((r) => [r.requestId, r.askedBy.kind, r.askedBy.id]), [[asked.requestId, 'end_user', endUserId]]);
    const other = ok<{ requestId: string }>(await world.gb(['requests', 'erasure', B, '--end-user', endUserId], agent), 'her second request');
    const walk = await world.gb(['--admin', 'requests', 'list', '--all', '--limit', '1']);
    assert.equal(walk.status, 0, `gb --admin requests list --all: ${walk.stdout}${walk.stderr}`);
    const walked = JSON.parse(walk.stdout) as { data: Array<{ requestId: string }>; nextCursor: null };
    assert.deepEqual([walked.data.map((r) => r.requestId).sort(), walked.nextCursor], [[asked.requestId, other.requestId].sort(), null], '--all: each request once, a page each');
    assert.deepEqual(ok<{ state: string }>(await world.gb(['--admin', 'requests', 'close', asked.requestId, '--outcome', 'done']), 'gb --admin requests close').state, 'done');
    assert.deepEqual(ok<{ state: string }>(await world.gb(['requests', 'get', asked.requestId, '--end-user', endUserId], agent), 'its state read').state, 'done');
    // Deleted by the line's own id, under the app's key alone: from then on she is none.
    const unnamed = await world.gb(['end-users', 'delete'], agent);
    assert.deepEqual([unnamed.status, codeOf(unnamed)], [2, 'usage'], 'a line that names no one deletes no one');
    const gone = await world.gb(['end-users', 'delete', endUserId], agent);
    assert.deepEqual([gone.status, gone.stdout], [0, ''], gone.stderr);
    for (const args of [['end-users', 'delete', endUserId], ['requests', 'get', asked.requestId, '--end-user', endUserId]]) {
        const run = await world.gb(args, agent);
        assert.deepEqual([run.status, codeOf(run)], [5, 'end_user_not_found'], args.join(' '));
    }
});

test('@lesson through the TypeScript SDK: the key mints an end user and asks a veto as her, a member asks her erasure with her session; GB-End-User of no minted form, an end user beside a document or a document\'s page and a session minting one refused before any request, by its argument; each reads her own', async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    await identities(world, projectId);
    const app = await admin.createApp({ projectId, name: 'TEST-agent', kind: 'agent' }) as { appId: string };
    const clientKey = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId: app.appId, spaces: [spaceId], operations: ['search'], clientKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const agent = world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey } satisfies Credential);
    const { endUserId } = await agent.createEndUser({ projectId }) as { endUserId: string };
    const refusedBy = (code: string) => (error: unknown) => error instanceof GenesysBrainError && error.code === code;
    for (const value of NOT_MINTED) {
        const answered = world.h.answered.length;
        await assert.rejects(agent.askVeto({ projectId, identity: A, other: B, endUser: value } as never), (error: unknown) => refusedBy('invalid_request')(error)
            && !JSON.stringify((error as GenesysBrainError).toProblem()).includes(value) && !(error as Error).message.includes(value), value);
        assert.equal(world.h.answered.length, answered, `${value}: no request reached the core`);
    }
    // A document's pages name no end user, and an end user is an app's: each refused before any request, never sent another way.
    const answered = world.h.answered.length;
    const notTaken = (detail: string) => (error: unknown) => refusedBy('invalid_request')(error) && (error as GenesysBrainError).detail === detail;
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: ['TEST her private page.'], endUser: endUserId } as never), notTaken('ingestDocument\'s member at place 3, from 0, is none it takes'));
    // Read as a call reads an input -- inherited, which no key of the document lists -- and on a page, typed as a page of none.
    const inherited = Object.assign(Object.create({ endUser: endUserId }) as object, { projectId, spaceId, pages: ['TEST her private page.'] });
    await assert.rejects(agent.ingestDocument(inherited as never), notTaken('ingestDocument takes no endUser'));
    const pages = ['TEST her private page.'].map((content) => ({ content, endUser: endUserId }));
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages }), notTaken('ingestDocument\'s page at place 0, from 0: its member at place 1, from 0, is none a page takes'));
    const page = Object.assign(Object.create({ endUser: endUserId }) as object, { content: 'TEST her private page.' });
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: [page as never] }), notTaken('a page of ingestDocument takes no endUser'));
    // And any other member the document or a page does not take, by its place among their members, never as written: in four scripts too.
    for (const name of ['label', 'velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: ['TEST page.'], [name]: 'x' } as never), notTaken('ingestDocument\'s member at place 3, from 0, is none it takes'), name);
        await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: ['TEST page.', { content: 'TEST page.', [name]: 'x' } as never] }),
            notTaken('ingestDocument\'s page at place 1, from 0: its member at place 1, from 0, is none a page takes'), name);
    }
    // A stop given back holds its own members alone, an end user among the others refused.
    const stop = { sourceDoc: 'pdf_00000000000000aa', version: null, closes: null, page: 1, memoryId: '0'.repeat(32), idempotencyKey: randomUUID(), attempts: 1, ingested: [] };
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: ['TEST page.'], resume: { ...stop, endUser: endUserId } as never }), notTaken('ingestDocument\'s stop: its member at place 8, from 0, is none a stop takes'));
    // And a page the stop admitted holds its own members alone; a stop is an object, the pages an array: nothing else is resumed past the checks.
    const admitted = { number: 1, memoryId: '0'.repeat(32), idempotencyKey: randomUUID(), jobId: `job_${'1'.repeat(32)}`, repeated: false, attempts: 1 };
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: ['TEST page.', 'TEST page two.'], resume: { ...stop, page: 2, ingested: [{ ...admitted, endUser: endUserId }] } as never }),
        notTaken('ingestDocument\'s stop, its page admitted at place 0, from 0: its member at place 6, from 0, is none such a page takes'));
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: ['TEST page.'], resume: 'a stop' as never }), notTaken('a stop of ingestDocument is an object, as the SDK gives it'));
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: { map: () => [{ content: 'TEST page.', endUser: endUserId }] } as never, resume: stop as never }),
        notTaken('a document is one page at least'));
    await assert.rejects(agent.ingestDocument({ projectId, spaceId, pages: 'TEST page.' as never }), notTaken('a document is one page at least'), 'a text, never its characters as pages');
    await assert.rejects(admin.createEndUser({ projectId }), refusedBy('api_key_required'), 'a session mints no end user');
    // A single ingest that names a document's page beside her: refused by the SDK, as the core refuses it before any statement.
    await assert.rejects(agent.ingestMemory({ projectId, spaceId, content: 'TEST her page.', documentPage: 'pdf_00000000000000aa/1', endUser: endUserId }),
        notTaken('ingestMemory takes documentPage or endUser, never both'));
    assert.equal(world.h.answered.length, answered, 'none reached the core');
    // The pages are read once, as they are checked: a getter that gives the end user's pages at a later read is never read again.
    let reads = 0;
    const flipping = { projectId, spaceId, get pages() { reads += 1; return reads === 1 ? ['TEST page as checked.'] : [{ content: 'TEST another page.', endUser: endUserId }]; } };
    await assert.rejects(agent.ingestDocument(flipping as never), refusedBy('operation_not_permitted'), 'this key ingests nothing');
    assert.equal(reads, 1, 'the pages read once');
    const veto = await agent.askVeto({ projectId, identity: B, other: A, endUser: endUserId } as never) as { requestId: string; identity: string; other: string };
    assert.deepEqual([veto.identity, veto.other], [A, B]);
    const member = await world.h.signIn(PERSON);
    const own = world.sdk({ kind: 'session', bearer: member.bearer, clientKey: member.key, use: 'data' });
    const erasure = await own.askErasure({ projectId, identity: A }) as { requestId: string };
    assert.equal(((await own.getPersonRequest({ projectId, requestId: erasure.requestId })) as { kind: string }).kind, 'erasure');
    assert.equal(((await agent.getPersonRequest({ projectId, requestId: veto.requestId, endUser: endUserId } as never)) as { kind: string }).kind, 'veto');
    await assert.rejects(own.getPersonRequest({ projectId, requestId: veto.requestId }), refusedBy('person_request_not_found'), 'another person\'s');
    const listed = await admin.listPersonRequests({ projectId });
    assert.deepEqual(listed.data.map((r) => r.requestId).sort(), [erasure.requestId, veto.requestId].sort());
    assert.equal(((await admin.closePersonRequest({ projectId, requestId: veto.requestId, outcome: 'refused' })) as { state: string }).state, 'refused');
    await assert.rejects(admin.deleteEndUser({ projectId, endUserId }), refusedBy('api_key_required'), 'a session deletes no end user');
    await assert.rejects(agent.deleteEndUser({ projectId, endUserId }), refusedBy('operation_not_permitted'), 'nor a key that may not write');
    const writing = await admin.createKey({ projectId, appId: app.appId, spaces: [spaceId], operations: ['ingest'], clientKey });
    if (!('apiKey' in writing) || !(writing.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const writer = world.sdk({ kind: 'apiKey', bearer: writing.apiKey, clientKey } satisfies Credential);
    await writer.deleteEndUser({ projectId, endUserId });
    await assert.rejects(writer.deleteEndUser({ projectId, endUserId }), refusedBy('end_user_not_found'));
    await assert.rejects(agent.getPersonRequest({ projectId, requestId: veto.requestId, endUser: endUserId } as never), refusedBy('end_user_not_found'), 'no request names her any more');
});
