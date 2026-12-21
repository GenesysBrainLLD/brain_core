// The data passed between Spaces at the edge, on the real servers and tables: a member's quote in the quay's Space, its tags as a masked
// read shows them, copied into the world's Space through the REST edge. The edge's masker reads the tags in the clear it holds and names them
// to the core's admission, which reads a writing of a live Space its subject reads in clear of each, the request's gate deciding that Space,
// and binds them in the ticket: the member's copy is made the values, masked as the new Space's own, one a longer number reads through
// refused, and refused once the quay is marked deleted, at a write's statements; a member of the world's Space alone is refused, the next
// step to write the value. Every name and figure is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { TEST_CLIENT_ID } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { spaceOf } from '../sealed/testing/world.ts';
import { PROJECT, SPACE, SUBJECT, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 90_000 };
const PERSON = 'Odalys Brandt';
const QUOTE = `${PERSON} quoted USD 4,200.50 for the dredging of berth 7.`;

/** The MCP revision the hosted server speaks, and the members its requests carry (hostedMcp.test.ts). */
const VERSION = '2026-07-28';
const META = { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

/** The hosted MCP's genesysbrain_ingest called by an MCP host's credential: its tool's result. */
async function hostedIngest(world: EdgeWorld, bearer: string, content: string) {
    const called = await world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_ingest' },
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content } } },
    });
    assert.equal(called.status, 200, called.text);
    return (called.body as { result: { isError?: boolean; content: ReadonlyArray<{ text: string }> } }).result;
}

/** An ingest at the edge, its key a new one, in the Space given. */
const ingest = (world: EdgeWorld, bearer: string, space: string, content: string) => world.request('POST', `/v1/projects/${PROJECT}/spaces/${space}/memories`, {
    bearer, body: { memoryId: newMemoryId(), content }, headers: { 'idempotency-key': randomUUID() }, operationId: 'edgeIngestMemory',
});

// @lesson -- red with the edge's tags named to no admission, or its ticket's tags unbound at the enqueue (services/masker/src/edge/work.ts,
// edgeIngest; services/core/src/http/ingestRoute.ts): it holds the rule of the sealed path at the edge, its enqueue holding the copies' marks
// to the tags its ticket names.
test('@lesson at the edge a tag copied from a masked read is made its value where the credential\'s subject reads it in clear, masked in the new Space as its own and its copy named; a subject who reads it nowhere, or an MCP host whose app forbids the clear, is refused, tag_not_readable', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: { names: [{ surface: PERSON, category: 'person' }] } });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    await rows(world.h).member(PROJECT, SPACE, 'stranger');
    const member = await world.child();
    assert.equal((await ingest(world, member.bearer, quay, QUOTE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [source] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${quay}`;
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(source!.text)?.[0];
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(source!.text)?.[0];
    assert.ok(amount !== undefined && person !== undefined, source!.text);
    const copied = `Seen in the quay's notes: ${person} quoted ${amount} for the dredging of berth 7.`;
    const refused = await ingest(world, (await world.child('stranger')).bearer, SPACE, copied);
    assert.deepEqual([refused.status, (refused.body as { code?: string }).code], [400, 'tag_not_readable'], refused.text);
    // The member through an MCP host whose app forbids the clear in the project: the host's level narrows what she reads in clear, and refuses.
    await world.hostApp(TEST_CLIENT_ID, null, { clear: 'forbidden', approval: 'approved' });
    const hosted = await hostedIngest(world, (await world.mcpToken(SUBJECT, { clientId: TEST_CLIENT_ID })).bearer, copied);
    const said = JSON.parse(hosted.content[0]!.text) as { code: string; title: string };
    assert.deepEqual([hosted.isError, said.code], [true, 'tag_not_readable'], JSON.stringify(hosted));
    assert.match(said.title, /write the value$/u);
    // A longer number a rule reads through the copy's value, its provenance untold: refused at the edge as on the sealed path.
    const glued = await ingest(world, member.bearer, SPACE, `Ref ${amount}1.`);
    assert.deepEqual([glued.status, (glued.body as { code?: string }).code], [400, 'copy_not_masked'], glued.text);
    const written = await ingest(world, member.bearer, SPACE, copied);
    assert.equal(written.status, 202, written.text);
    await worker.ended(6);
    const [own] = await world.h.scratch.sql<Array<{ text: string; copied_from: string[] }>>`SELECT p.text, p.copied_from FROM core.passages p
        JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${SPACE}`;
    const made = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(own!.text)?.[0];
    assert.ok(own!.text.includes(person) && made !== undefined && made !== amount && !own!.text.includes('4,200.50'), own!.text);
    assert.deepEqual(own!.copied_from, [amount]);
    for (const value of [PERSON, '4,200.50']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

/** The quote in the quay's Space through the REST edge, committed, and its copy as a masked read shows it; the member's credential. */
async function withTheQuote(t: TestContext) {
    const world = await edgeWorld(t, { double: { names: [{ surface: PERSON, category: 'person' }] } });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    const member = await world.child();
    assert.equal((await ingest(world, member.bearer, quay, QUOTE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [source] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${quay}`;
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(source!.text)?.[0];
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(source!.text)?.[0];
    assert.ok(amount !== undefined && person !== undefined, source!.text);
    return { world, quay, worker, member, copied: `Seen in the quay's notes: ${person} quoted ${amount} for the dredging of berth 7.` };
}

// @lesson -- red with the edge's admission reading a copy's holder in a Space marked deleted (copiedMaterial.ts, holderOf; edgeRoutes.ts,
// copiedOf and the request's gate): a subject's copy from a Space gone for every reader at its mark, before its rows go.
test('@lesson at the edge a copy reads its source\'s Space as a read naming it would: the member\'s copy made while the quay is live, the same copy refused from its mark, tag_not_readable', WAITS, async (t) => {
    const { world, quay, worker, member, copied } = await withTheQuote(t);
    const written = await ingest(world, member.bearer, SPACE, copied);
    assert.equal(written.status, 202, `the control, the quay live: ${written.text}`);
    await worker.ended(6);
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const deleted = await world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${quay}`, { headers: { authorization: `Bearer ${admin.bearer}` } });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    const refused = await ingest(world, member.bearer, SPACE, copied);
    assert.deepEqual([refused.status, (refused.body as { code?: string }).code], [400, 'tag_not_readable'], refused.text);
    const [left] = await world.h.scratch.sql<Array<{ documents: number }>>`SELECT count(*)::int AS documents FROM core.documents WHERE cluster_id = ${quay}`;
    assert.equal(left?.documents, 1, 'the quay\'s document still there: its mark alone refused the copy');
});

// @lesson -- red with a copy's holders read in a statement of their own at the edge's admission, or a round trip more (edgeAdmission.ts,
// copiedColumn in its one statement): a write at the edge that copies costs what one that copies none costs.
test('@lesson at the edge a write that copies tags costs a write\'s statements: the admission\'s one, the holders read in it, and the enqueue\'s, on as many round trips as a write that copies none', WAITS, async (t) => {
    const { world, member, copied } = await withTheQuote(t);
    const relay = world.h.relay!;
    const counted = async (content: string) => {
        // A first write opens the connections the pool keeps; the one after is counted on them.
        assert.equal((await ingest(world, member.bearer, SPACE, content)).status, 202);
        const before = relay.counts();
        world.h.log.clear();
        const written = await ingest(world, member.bearer, SPACE, content);
        assert.equal(written.status, 202, written.text);
        const after = relay.counts();
        return { sent: world.statements(), connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips };
    };
    const [copying, plain] = [await counted(copied), await counted('Seen in the quay\'s notes: a quote for the dredging of berth 7.')];
    t.diagnostic(JSON.stringify({ copying: { ...copying, sent: copying.sent.length }, plain: { ...plain, sent: plain.sent.length } }));
    assert.deepEqual([copying.sent.length, copying.connections, copying.roundTrips], [2, 0, plain.roundTrips], copying.sent.join('\n---\n'));
    assert.deepEqual([plain.sent.length, plain.connections], [2, 0], 'the control: a write that copies none');
    assert.match(copying.sent[0]!, /"core"\."passages"/, 'the holders read in the admission\'s statement');
    assert.doesNotMatch(plain.sent[0]!, /"core"\."passages"/, 'the control: none read where none is copied');
});
