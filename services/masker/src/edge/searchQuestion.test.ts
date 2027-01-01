// The edge's search and the question's payload at their bounds: a question the masking refuses as input is named by the member the search
// reads, and a payload naming the asker is refused by each reader on its own, the envelope's and the edge's, before any masking; a clear
// request's exits decided once, rows binding no consent. The core is a double that admits every search and finds nothing. Every value is
// invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_FAMILIES, TLS_CLEAR, type Presentation } from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from '../calls/refusal.ts';
import { createSessions } from '../calls/sessions.ts';
import { SPACE, WORKSPACE, random, sealedWorld, wireWrap } from '../calls/testing/world.ts';
import { createTurns } from '../calls/turns.ts';
import { openContinuation } from '../custody/gbcap.ts';
import { readQuestionPayload } from '../envelope/payload.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { createEdgeLimits } from './limits.ts';
import { readEdgeSearch } from './request.ts';
import { edgeSearch } from './work.ts';
import { openRootHeld } from '../calls/wraps.ts';
import { nameKey, ownText } from '../identity/names.ts';
import { identify } from '../tags/identity.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';
import { PAYLOAD_FORMS, payloadIssue } from '../../../../packages/surface/src/payloadForms.ts';

// @lesson -- red with the masking's refusals answered from one map (work.ts, MASKING): a search's question refused as input is then named
// /content, a member of the ingest's body.
test('@lesson a question the masking refuses as input is named as the search\'s /question: 400 invalid_request, its issue mask_input_refused', async () => {
    const world = await sealedWorld();
    const core = {
        admitSearch: async () => ({ ok: true, value: {
            subject: 'subject_alice', limits: null, host: null, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, roots: [wireWrap(world.root)],
            knownIdentities: [], registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: [], keys: [], ids: [], types: '' },
        } }),
        search: async () => ({ ok: true, value: { data: [], partial: false } }),
    };
    const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [] }), random, turns: createTurns(1, 8) };
    const work = {
        core, deps: { ...deps, sessions: createSessions(world.clock) }, question: deps, limits: createEdgeLimits(world.clock),
        declared: { ingest: new Set<string>(), job: new Set<string>(), search: new Set<string>(['invalid_request']) }, searchFields: new Set<string>(['text']),
    };
    const ask = async (question: string) => {
        const read = readEdgeSearch({ question, spaces: [SPACE] });
        assert.ok(read.ok);
        const request = { digest: 'f'.repeat(64), audience: 'edge-rest', projectId: WORKSPACE, consent: read.consent, payload: read.payload };
        return (await edgeSearch(work as never, request as never, new AbortController().signal)).answer;
    };
    assert.equal((await ask('Did Alice sign the lease?')).status, 200, 'the control: a question masked and searched');
    const refused = await ask('Did Alice \ud800 sign the lease?');
    assert.equal(refused.status, 400);
    assert.deepEqual((refused.body as { issues: unknown }).issues, [payloadIssue('search', { path: '/question', code: 'mask_input_refused' })]);
});

// @lesson -- red with `self` admitted by both readers (envelope/payload.ts, edge/request.ts): a name the asker wrote went to the masking
// as the asker's own, sealed or in clear at the edge, and the masking read "my" as that name's tag.
test('@lesson a payload naming the asker is refused by each reader on its own: the envelope\'s payload_invalid, the edge\'s unrecognized_keys before the envelope\'s reader', () => {
    const sealed = (payload: unknown) => {
        try {
            return readQuestionPayload(Buffer.from(JSON.stringify(payload), 'utf8'));
        } catch (error) {
            if (error instanceof MaskerRefused) return error.code;
            throw error;
        }
    };
    const asked = { question: 'Where is my lease?', spaces: [SPACE] };
    assert.deepEqual(sealed(asked), asked, 'the control: the payload as the contract holds it');
    assert.deepEqual(readEdgeSearch(asked), { ok: true, consent: 'masked', payload: asked }, 'the control, at the edge');
    for (const self of ['Merovia Vensel', '', null]) {
        assert.equal(sealed({ ...asked, self }), 'payload_invalid', `sealed: ${String(self)}`);
        // The edge's own members: `self` is none of them, refused by its place among the body's before the envelope's reader reads the rest.
        const edge = readEdgeSearch({ ...asked, self, consent: { mode: 'clear' } });
        assert.deepEqual(edge.ok ? edge : (edge.answer.body as { issues: unknown }).issues,
            [{ path: '', code: 'unrecognized_keys', position: 2, message: 'the member at place 2, from 0, is none the object declares' }], `edge: ${String(self)}`);
    }
});

// @lesson -- red with the edge's search deciding a clear request's exits more than once (work.ts, edgeSearch): the presentation and the
// continuation's consent each walking the families, rows among them, which bind no continuation; or the admission's policy walked again
// where the levels the core read again narrow it.
test('@lesson the edge\'s search decides a clear request\'s exits once: rows and an answer each walk the admission\'s families once and read their list once more to narrow it by the levels read again; rows seal no continuation, an answer\'s binds the families the reply lets out', async () => {
    const world = await sealedWorld();
    let reads = 0;
    const policy = { get forbidden() { reads += 1; return ['EMAIL']; }, released: [], key: null, app: null, host: null };
    const continuations: Array<string | null> = [];
    const core = {
        admitSearch: async () => ({ ok: true, value: {
            subject: 'subject_alice', limits: null, host: null, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, roots: [wireWrap(world.root)],
            knownIdentities: [], registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: [], keys: [], ids: [], types: '' }, currentEpoch: 0, policy,
        } }),
        search: async ({ body }: { body: { want: 'rows' | 'answer'; continuation: string | null; clear: unknown } }) => {
            continuations.push(body.continuation);
            const rendering = { policy: { forbidden: ['AMOUNT'], released: [], key: null, app: null, host: null }, rows: [{ space: SPACE, text: null, brief: null, now: null, beside: [] }], writings: [], wraps: [],
                ...(body.want === 'rows' ? {} : { answer: { cited: [], results: [] } }) };
            const answer = { want: body.want, text: 'TEST not stated.', stated: false, from: 'knowledge', complete: false, partialReads: [], reasoned: false, steps: 0, restsOn: [], handles: [] };
            return { ok: true, value: { data: [{ text: 'TEST no tag.' }], partial: false, ...(body.want === 'rows' ? {} : { answer }), ...(body.clear === null ? {} : { rendering }) } };
        },
    };
    const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [] }), random, turns: createTurns(1, 8) };
    const work = {
        core, deps: { ...deps, sessions: createSessions(world.clock) }, question: deps, limits: createEdgeLimits(world.clock),
        declared: { ingest: new Set<string>(), job: new Set<string>(), search: new Set<string>() }, searchFields: new Set<string>(['text']),
    };
    for (const want of ['rows', 'answer'] as const) {
        reads = 0;
        const read = readEdgeSearch({ question: 'Who paid the lease?', spaces: [SPACE], want, consent: { mode: 'clear' } });
        assert.ok(read.ok);
        const request = { digest: 'f'.repeat(64), audience: 'edge-rest', projectId: WORKSPACE, consent: read.consent, payload: read.payload, lengthen: () => {} };
        const answer = (await edgeSearch(work as never, request as never, new AbortController().signal)).answer;
        assert.equal(answer.status, 200, want);
        assert.equal(reads, EXIT_FAMILIES.length + 1, `${want}: the families walked once, their list read once more to narrow it by the levels read again`);
        const told = (answer.body as { presentation: Presentation }).presentation;
        assert.equal(told.requested, TLS_CLEAR);
        assert.deepEqual([told.families.EMAIL, told.families.AMOUNT], [{ exit: 'forbidden', by: ['project'] }, { exit: 'forbidden', by: ['project'] }], 'narrowed');
        const continuation = continuations.at(-1) ?? null;
        if (want === 'rows') {
            assert.equal(continuation, null, 'rows: no continuation, and no consent bound');
        } else {
            assert.ok(continuation !== null);
            const opened = openContinuation(continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'answer' });
            assert.ok(opened.ok);
            assert.deepEqual(opened.body.consent, { mode: 'clear', families: EXIT_FAMILIES.filter((family) => family !== 'EMAIL') }, 'the families its admission let out');
        }
    }
});

// @lesson -- red with the search's body sent without the keys (work.ts): a partial name asked at the edge reaches no class by its key.
test('@lesson the edge\'s search sends the core its masked question\'s keys, one a name: what its names write alone, else their own', async () => {
    const world = await sealedWorld();
    const sent: unknown[] = [];
    const core = {
        admitSearch: async () => ({ ok: true, value: {
            subject: 'subject_alice', limits: null, host: null, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, roots: [wireWrap(world.root)],
            knownIdentities: [], registryGeneration: 1, profile: UNSET_PROFILE, vocabulary: { entries: [], keys: [], ids: [], types: '' }, currentEpoch: 0, policy: { forbidden: [], released: [], key: null, app: null, host: null },
        } }),
        search: async ({ body }: { body: { nameKeys: unknown } }) => {
            sent.push(body.nameKeys);
            return { ok: true, value: { data: [], partial: false } };
        },
    };
    const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [{ surface: 'Mr Halvey', category: 'person' }, { surface: 'Ms Halvey', category: 'person' }, { surface: 'Orrin Halvey', category: 'person' }] }),
        random, turns: createTurns(1, 8) };
    const work = {
        core, deps: { ...deps, sessions: createSessions(world.clock) }, question: deps, limits: createEdgeLimits(world.clock),
        declared: { ingest: new Set<string>(), job: new Set<string>(), search: new Set<string>() }, searchFields: new Set<string>(['text']),
    };
    const asked = async (question: string) => {
        const read = readEdgeSearch({ question, spaces: [SPACE], want: 'rows' });
        assert.ok(read.ok);
        const request = { digest: 'f'.repeat(64), audience: 'edge-rest', projectId: WORKSPACE, consent: read.consent, payload: read.payload, lengthen: () => {} };
        assert.equal((await edgeSearch(work as never, request as never, new AbortController().signal)).answer.status, 200);
        return sent.at(-1);
    };
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    assert.deepEqual(await asked('What did Mr Halvey sign?'), [nameKey(keys, 1, 'P|s|halvey')], 'under the admission\'s generation');
    const orrin = identify(keys, 'PERSON', 'orrin halvey').id;
    assert.deepEqual(await asked('What did Orrin Halvey sign?'), [nameKey(keys, 1, ownText(orrin))], 'a full name sends its own, which its class publishes for its node');
    assert.deepEqual(await asked('Is Mr Halvey related to Ms Halvey?'), [nameKey(keys, 1, 'P|s|halvey'), nameKey(keys, 1, 'P|s|halvey')],
        'two names of one short text: each sends it');
});

// @lesson -- red with the edge's question masked under no profile, or another than its admission's (work.ts, edgeSearch): a person's name
// masked at the edge whatever the project's administrators switched off.
test('@lesson the edge\'s search masks its question under the masking profile its admission names', async () => {
    const world = await sealedWorld();
    const questions: unknown[] = [];
    const admitted = (profile: unknown) => ({
        admitSearch: async () => ({ ok: true, value: {
            subject: 'subject_alice', limits: null, host: null, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, roots: [wireWrap(world.root)],
            knownIdentities: [], registryGeneration: 0, profile, vocabulary: { entries: [], keys: [], ids: [], types: '' }, currentEpoch: 0, policy: { forbidden: [], released: [], key: null, app: null, host: null },
        } }),
        search: async ({ body }: { body: { question: unknown } }) => {
            questions.push(body.question);
            return { ok: true, value: { data: [], partial: false } };
        },
    });
    const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [{ surface: 'Orrin Halvey', category: 'person' }] }), random, turns: createTurns(1, 8) };
    const asked = async (profile: unknown) => {
        const work = {
            core: admitted(profile), deps: { ...deps, sessions: createSessions(world.clock) }, question: deps, limits: createEdgeLimits(world.clock),
            declared: { ingest: new Set<string>(), job: new Set<string>(), search: new Set<string>() }, searchFields: new Set<string>(['text']),
        };
        const read = readEdgeSearch({ question: 'What did Orrin Halvey sign?', spaces: [SPACE], want: 'rows' });
        assert.ok(read.ok);
        const request = { digest: 'f'.repeat(64), audience: 'edge-rest', projectId: WORKSPACE, consent: read.consent, payload: read.payload, lengthen: () => {} };
        assert.equal((await edgeSearch(work as never, request as never, new AbortController().signal)).answer.status, 200);
        return questions.at(-1);
    };
    assert.equal(await asked({ version: 2, off: ['person'] }), 'What did Orrin Halvey sign?', 'the persons left in clear');
    assert.match(String(await asked(UNSET_PROFILE)), /^What did \[PERSON_[0-9a-f]{16}\] sign\?$/u, 'the control: every category masked');
});

// @lesson -- red with the mark forwarded to the core in the edge's search (work.ts, edgeSearch) or read by the envelope's reader with its pad:
// the names reach the core's channel, or a client on TLS is asked for zeros it has no reason to write; or sealed without the instant the
// edge took it, which a masker started again reads it by (calls/release.ts, ReleaseLedger).
test('@lesson a mark at the edge: read on TLS with no pad, sealed in the answer\'s continuation with the families it may tie to and the instant the edge took it, never sent to the core, which is told how many; refused before the core is called, clear_refused by why, unconfigured where no destination is; unreleased once the admission read a project that releases no name\'s family', async () => {
    const world = await sealedWorld();
    const searched: unknown[] = [];
    const admitted = { subject: 'subject_alice', limits: null, host: null, ticket: 'TEST-ticket', ticketExpiresAt: 2_000_000_000, roots: [wireWrap(world.root)],
        knownIdentities: [], registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: [], keys: [], ids: [], types: '' }, policy: { forbidden: [], released: ['PERSON', 'ORGANIZATION', 'LOCATION'], key: null, app: null, host: null }, currentEpoch: 0, vetoes: { pairs: [], past: false } };
    let admissions = 0;
    const core = {
        admitSearch: async () => { admissions += 1; return { ok: true, value: admitted }; },
        search: async (call: { readonly body: unknown }) => { searched.push(call.body); return { ok: true, value: { data: [], partial: false, answer: { want: 'answer', text: '', stated: false, from: 'unknown', complete: false, partialReads: [], reasoned: true, steps: 1, restsOn: [], handles: [] } } }; },
    };
    const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [] }), random, turns: createTurns(1, 8) };
    const work = {
        core, deps: { ...deps, sessions: createSessions(world.clock) }, question: { ...deps, releasing: true }, limits: createEdgeLimits(world.clock),
        declared: { ingest: new Set<string>(), job: new Set<string>(), search: new Set<string>(['invalid_request', 'clear_refused']) }, searchFields: new Set<string>(['text']),
    };
    const ask = async (body: Readonly<Record<string, unknown>>, on: typeof work = work) => {
        const read = readEdgeSearch({ question: 'Who signed the lease?', spaces: [SPACE], ...body });
        if (!read.ok) return read.answer;
        const request = { digest: 'f'.repeat(64), audience: 'edge-rest', projectId: WORKSPACE, consent: read.consent, payload: read.payload, lengthen: () => {} };
        return (await edgeSearch(on as never, request as never, new AbortController().signal)).answer;
    };
    const answered = await ask({ want: 'answer', consent: { mode: 'clear' }, clear: ['Halden Trust', 'Kelmarsh'] });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    const body = searched.at(-1) as { readonly marks: number; readonly continuation: string };
    assert.equal(body.marks, 2, 'how many, never one');
    assert.ok(!JSON.stringify(body).includes('Halden') && !JSON.stringify(body).includes('Kelmarsh'), 'no name in what the core is sent');
    const opened = openContinuation(body.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'answer' });
    assert.ok(opened.ok);
    assert.deepEqual([opened.body.cl, opened.body.cf], [['Halden Trust', 'Kelmarsh'], ['PERSON', 'ORGANIZATION', 'LOCATION']], 'sealed for the answer\'s last step, with the families it may tie to');
    assert.equal(opened.body.ei, Math.floor(world.clock() / 1000), 'beside it, the instant the edge took it, there being no envelope');
    const before = admissions;
    const issueOf = (answer: { readonly status: number; readonly body?: unknown }) => [answer.status, (answer.body as { code?: string; issues?: unknown })?.code, (answer.body as { issues?: unknown })?.issues];
    assert.deepEqual(issueOf(await ask({ want: 'answer', consent: { mode: 'clear' }, clear: ['Halden Trust', 'EUR 1,200.00'] })), [400, 'clear_refused', [{ path: '/clear', code: 'amount' }]]);
    assert.deepEqual(issueOf(await ask({ want: 'answer', clear: ['Halden Trust'] })), [400, 'clear_refused', [{ path: '/clear', code: 'masked' }]], 'no consent, masked');
    assert.deepEqual(issueOf(await ask({ consent: { mode: 'clear' }, clear: ['Halden Trust'] })), [400, 'clear_refused', [{ path: '/clear', code: 'rows' }]], 'rows');
    assert.deepEqual(issueOf(await ask({ want: 'answer', consent: { mode: 'clear' }, clear: ['Halden Trust'], pad: '' })),
        [400, 'invalid_request', [{ path: '', code: 'unrecognized_keys', position: 5, message: 'the member at place 5, from 0, is none the object declares' }]], 'no pad on TLS');
    assert.deepEqual(issueOf(await ask({ want: 'answer', consent: { mode: 'clear' }, clear: ['Halden Trust', 'Halden Trust'] })), [400, 'clear_refused', [{ path: '/clear', code: 'invalid', message: PAYLOAD_FORMS.search['/clear'] }]], 'twice one');
    assert.deepEqual(issueOf(await ask({ want: 'answer', consent: { mode: 'clear' }, clear: ['Halden Trust'] }, { ...work, question: { ...deps, releasing: false } })), [400, 'clear_refused', [{ path: '/clear', code: 'unconfigured' }]], 'no destination configured');
    assert.equal(admissions, before, 'each refused before the core is called');
    // A project whose switches release no name's family: refused once its admission read them, nothing masked, nothing searched.
    admitted.policy = { ...admitted.policy, released: [] };
    const searches = searched.length;
    assert.deepEqual(issueOf(await ask({ want: 'answer', consent: { mode: 'clear' }, clear: ['Halden Trust'] })), [400, 'clear_refused', [{ path: '/clear', code: 'unreleased' }]], 'none released');
    assert.deepEqual([admissions, searched.length], [before + 1, searches], 'the admission alone');
});
