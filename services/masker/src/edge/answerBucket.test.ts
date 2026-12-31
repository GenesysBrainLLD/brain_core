// The edge's search past its answer's bucket (work.ts, edgeSearch; limits.ts, answering): an answer or its reason takes a bucket of its
// own, its subject's and its host's, once the core has named the caller and before the question's masking and the core's search, at the
// edge's own numbers; rows never take it. The core is a double that admits every search, finds nothing and answers what was asked; the
// masking is the masker's own on the model's double, its turns counted. Every value is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessions } from '../calls/sessions.ts';
import { SPACE, WORKSPACE, random, sealedWorld, wireWrap } from '../calls/testing/world.ts';
import { createTurns } from '../calls/turns.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { createEdgeLimits } from './limits.ts';
import { readEdgeSearch } from './request.ts';
import { edgeSearch } from './work.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';

/** Two MCP hosts of one subject: their families' client ids, as the core names them. */
const HOST_A = 'https://host-a.suite.example/client.json';
const HOST_B = 'https://host-b.suite.example/client.json';

// @lesson -- red with the answer's bucket missing at the edge or at the generic bucket's numbers (an eleventh answer at once answered),
// taken after the masking (a masking for a request refused), keyed by the subject alone (a host of the subject refused), or taken by rows.
test('@lesson an answer or its reason at the edge takes a bucket of its own, its subject\'s and its host\'s, before the masking and the core\'s search: ten at once, the eleventh 429 rate_limited with Retry-After and no masking, no search; rows never take it', async () => {
    const world = await sealedWorld();
    let now = 1_800_000_000_000;
    const ner = nerDouble({ names: [] });
    const free = createTurns(1, 8);
    let maskings = 0;
    const turns = { take: (signal: AbortSignal) => { maskings += 1; return free.take(signal); } };
    const caller: { subject: string; host: string | null } = { subject: 'subject_wren', host: null };
    let searches = 0;
    const core = {
        admitSearch: async () => ({ ok: true, value: {
            subject: caller.subject, limits: null, host: caller.host, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, roots: [wireWrap(world.root)],
            knownIdentities: [], registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: [], keys: [], ids: [], types: '' }, currentEpoch: 0,
        } }),
        search: async ({ body }: { body: { want: string } }) => {
            searches += 1;
            return { ok: true, value: { data: [], partial: false, ...(body.want === 'rows' ? {} : { answer: { want: body.want } }) } };
        },
    };
    const deps = { custody: world.custody, clock: world.clock, ner, random, turns };
    const work = {
        core, deps: { ...deps, sessions: createSessions(world.clock) }, question: deps, limits: createEdgeLimits(() => now),
        declared: { ingest: new Set<string>(), job: new Set<string>(), search: new Set<string>() }, searchFields: new Set<string>(['text']),
    };
    const ask = async (want: 'rows' | 'answer' | 'reason', who: { readonly subject?: string; readonly host?: string } = {}) => {
        caller.subject = who.subject ?? 'subject_wren';
        caller.host = who.host ?? null;
        const read = readEdgeSearch({ question: 'Who signed the orchard lease of Fennick Row?', spaces: [SPACE], want });
        assert.ok(read.ok);
        const request = { digest: 'e'.repeat(64), audience: caller.host === null ? 'edge-rest' : 'edge-mcp', projectId: WORKSPACE, consent: read.consent, payload: read.payload, lengthen: () => {} };
        return (await edgeSearch(work as never, request as never, new AbortController().signal)).answer;
    };
    const spent = () => ({ maskings, modelCalls: ner.calls.length, searches });
    // Rows first, as many as the answers' burst: none of them spends an answer's token.
    for (let n = 0; n < 10; n++) assert.equal((await ask('rows')).status, 200);
    // Ten answers and reasons at once pass, each masked and searched (the control); the eleventh is refused before either.
    const burst: number[] = [];
    for (let n = 0; n < 10; n++) burst.push((await ask(n % 2 === 0 ? 'reason' : 'answer')).status);
    assert.deepEqual(burst, Array(10).fill(200));
    assert.deepEqual(spent(), { maskings: 20, modelCalls: 20, searches: 20 }, 'the control: every request masked and searched');
    const eleventh = await ask('reason');
    assert.deepEqual([eleventh.status, (eleventh.body as { code?: string }).code, eleventh.headers?.['retry-after']], [429, 'rate_limited', '5']);
    assert.deepEqual(spent(), { maskings: 20, modelCalls: 20, searches: 20 }, 'no masking, no model\'s call and no search for a request past its bucket');
    assert.equal((await ask('rows')).status, 200, 'rows untouched by an empty answer\'s bucket');
    // Each MCP host of the subject its own bucket, and another subject its own; the REST child's stays empty.
    assert.equal((await ask('reason', { host: HOST_A })).status, 200, 'an MCP host of the subject');
    assert.equal((await ask('answer', { host: HOST_B })).status, 200, 'another host of the subject');
    assert.equal((await ask('reason', { subject: 'subject_ottilie' })).status, 200, 'another subject');
    assert.equal((await ask('answer')).status, 429, 'the REST child: still empty');
    // One every five seconds after: one token back, and no more.
    now += 5_000;
    assert.deepEqual([(await ask('answer')).status, (await ask('answer')).status], [200, 429]);
});
