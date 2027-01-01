// The masker's server on a real listener with mTLS and the NER's double, its timers in the suite's hand: the channel's calls answered as packages/masker-wire declares; a peer other
// than the core refused before a call runs, in each way a peer can be another; the bounds on a body, the deadline of a call at its budget and the model's turns; a refusal at 422 and a word of content nowhere; the masker's lines,
// their trace id and the clear text's absence with a positive control; the keys' sweep and the certificates checked again on the schedule, past a failure a closed line and no call taken; the
// zone and the start refused.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import https from 'node:https';
import { createServer as createTcpServer } from 'node:net';
import { connect } from 'node:tls';
import { decodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { AGENT_STEP_MS, AGENT_STEP_SCHEMA, BUDGET_HEADER, FULL_BUDGET_HEADER, MASKER_CALL_MAX_BYTES, MASKER_PATHS, MAX_CONTENT_UNITS, MASKER_REFUSAL_STATUS, NAME_ERASURE_KEYS, PLACES_HEADER, SERVICE_IDENTITY, TRACE_HEADER, alone, isComputeAnswer, isDerivedMaskAnswer, isTypeMaskAnswer, isErasureForgetAnswer, isErasureHandlesAnswer, isErasureKeepAnswer, isErasureResealAnswer, isErasureRewriteAnswer, isKeyMintAnswer, isQuestionMaskAnswer, readRefusal, type ComputeRequest, type DerivedMaskRequest, type IngestFingerprintAnswer, type IngestMaskAnswer, type IngestMaskRequest, type EpochResealAnswer, type KeyMintAnswer, type QuestionMaskAnswer, type QuestionMaskRequest, type CompletionRequest, UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';
import { openComputationResult, openFamilyDictionary } from '../codec/gbc1.ts';
import { renderResult } from '../compute/testing/render.ts';
import { BEARER_DIGEST, CITY, CONTENT, IDEMPOTENCY_KEY, MEMORY_ID, NOW_S, ORGANIZATION, PERSON, QUESTION, SPACE, WORKSPACE, random, wireWrap } from '../calls/testing/world.ts';
import { CACHE_TTL_MS, SWEEP_EVERY_MS } from '../custody/cache.ts';
import { SESSION_SWEEP_EVERY_MS } from '../calls/sessions.ts';
import { DAY_S, manualClock, manualScheduler, storeOf, testMaterial, type Material, type ManualClock, type ManualScheduler } from '../custody/testing/material.ts';
import { rotateEpochByHand } from '../custody/testing/rotation.ts';
import { MaskerKeyUncertified } from '../custody/start.ts';
import { SecretsRefused } from '../custody/secretStore.ts';
import { clientKey, honestHeader, proofOf, sealEnvelope, sealToKey, type ClientKey, type SealTo } from '../envelope/testing/seal.ts';
import { judgeDouble } from '../judge/testing/judgeDouble.ts';
import { MaskerRefused } from '../calls/refusal.ts';
import type { ChatAnswered, ChatCall } from '../model/port.ts';
import { chatDouble } from '../model/testing/chatDouble.ts';
import { nerDouble, type NerDoubleOptions } from '../ner/testing/nerDouble.ts';
import { MOST_PIECES } from '../tags/erasure.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { entryOf } from '../tags/vocabulary.ts';
import { mintTestAnchor } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import { keyPem, testIdentity } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { callMasker, listenerTls, testPki, type Answer, type CallOptions, type Pki } from './testing/channel.ts';
import { CERTIFICATE_CHECK_EVERY_MS, ProcessZoneRefused, startMaskerServer, type MaskerServerOptions, type StartedMasker } from './server.ts';
import { SYSTEM_SCHEDULER, type DeadlineTimer } from './scheduler.ts';
import { answerWritten } from '../../../../packages/masker-wire/src/testing/steps.ts';
import type { ReleaseAdmitAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { CLEAR_WIDTH, ENVELOPE_SKEW_SECONDS } from '../../../../packages/seal/src/index.ts';
import { releaseDouble } from '../model/testing/releaseDouble.ts';
import { standsWhole } from '../../../../tools/sealed/testing/needles.ts';

const TRACE = 'ab'.repeat(16);

/** A timer a suite fires: `fire()` runs each armed one, `fireNewest()` the last armed alone. */
function manualTimer(): DeadlineTimer & { readonly fire: () => void; readonly fireNewest: () => void; readonly armed: () => readonly number[] } {
    const armed = new Map<object, { readonly ms: number; readonly fire: () => void }>();
    const timer = ((ms: number, fire: () => void) => {
        const key = {};
        armed.set(key, { ms, fire });
        return () => { armed.delete(key); };
    }) as DeadlineTimer & { fire: () => void; fireNewest: () => void; armed: () => readonly number[] };
    timer.fire = () => {
        for (const [key, entry] of [...armed]) {
            armed.delete(key);
            entry.fire();
        }
    };
    timer.fireNewest = () => {
        const [key, entry] = [...armed].at(-1)!;
        armed.delete(key);
        entry.fire();
    };
    timer.armed = () => [...armed.values()].map((e) => e.ms);
    return timer;
}

type Harness = {
    readonly server: StartedMasker;
    readonly pki: Pki;
    readonly clock: ManualClock;
    readonly scheduler: ManualScheduler;
    readonly timer: ReturnType<typeof manualTimer>;
    readonly ner: ReturnType<typeof nerDouble>;
    readonly lines: () => Array<Record<string, unknown>>;
    readonly raw: () => string;
    readonly material: Material;
    readonly client: ClientKey;
    readonly ingress: SealTo;
    call(options: CallOptions): Promise<Answer>;
    /** An honest request of ingest.mask, on the wire, its members over it. */
    body(over?: { readonly payload?: unknown; readonly header?: Readonly<Record<string, unknown>>; readonly request?: Partial<IngestMaskRequest> }): string;
    /** An honest request of question.mask, on the wire: a search's envelope with its reply key, its payload `{ question, spaces }` over the honest one, its members over it. */
    questionBody(over?: { readonly payload?: unknown; readonly header?: Readonly<Record<string, unknown>>; readonly request?: Partial<QuestionMaskRequest> }): string;
    /** The entries the masker would answer for these phrases under the workspace's root: what a write that shows them carries. */
    entries(phrases: readonly string[]): string[];
};

const DOUBLE: NerDoubleOptions = { names: [{ surface: PERSON, category: 'person' }, { surface: ORGANIZATION, category: 'organization' }, { surface: CITY, category: 'city' }] };
/** The world's person's first name, which a scan of a line looks for. */
const FIRST_NAME = PERSON.split(' ')[0]!;

async function withServer(run: (h: Harness) => Promise<void>, options: {
    readonly double?: NerDoubleOptions; readonly server?: Partial<MaskerServerOptions>; readonly material?: Material; readonly clock?: ManualClock;
} = {}): Promise<void> {
    const material = options.material ?? testMaterial(mintTestAnchor());
    const clock = options.clock ?? manualClock();
    const scheduler = manualScheduler();
    const timer = manualTimer();
    const ner = nerDouble({ ...DOUBLE, ...options.double });
    const pki = testPki();
    const written: string[] = [];
    const server = await startMaskerServer({
        store: storeOf(material.text), anchor: material.anchor.spec, clock, scheduler, ner, judge: judgeDouble(), chat: chatDouble(), tls: listenerTls(pki), sink: { write: (text: string) => written.push(text) }, random, port: 0, timer, ...options.server,
    });
    const client = clientKey();
    // A search's reply key, `rpk`, in either mode: a P-256 key of its own, never the client's.
    const reply = clientKey();
    const ingress = sealToKey(material.keys['ingress-p256'].find((k) => k.state === 'in_service')!.publicKey);
    const root = server.custody.mintWorkspaceRoot(WORKSPACE);
    const epoch = server.custody.mintSpaceEpochKey(WORKSPACE, SPACE);
    const harness: Harness = {
        server, pki, clock, scheduler, timer, ner, material, client, ingress,
        entries(phrases) {
            const keys = server.custody.openRoot(WORKSPACE, root);
            try {
                return phrases.map((phrase) => entryOf(keys, phrase));
            } finally {
                forgetTagKeys(keys);
            }
        },
        lines: () => written.map((line) => JSON.parse(line) as Record<string, unknown>),
        raw: () => written.join(''),
        call: (call) => callMasker(pki, server.port, call),
        body(over = {}) {
            const envelope = sealEnvelope({ to: ingress, header: { ...honestHeader({ ws: WORKSPACE, sp: [SPACE], sid: BEARER_DIGEST, idk: IDEMPOTENCY_KEY, now: Math.floor(clock() / 1000) }), ...over.header }, payload: over.payload ?? { memoryId: MEMORY_ID, content: CONTENT } });
            const request: IngestMaskRequest = {
                envelope, proof: proofOf(envelope, client),
                context: { subject: 'usr_test', workspace: WORKSPACE, spaces: [SPACE], operation: 'ingest', phase: 'create', sid: BEARER_DIGEST, currentEpoch: 0, clientKey: client.jwk },
                roots: [wireWrap(root)], epochKeys: [wireWrap(epoch)], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, ...over.request,
            };
            return JSON.stringify(request);
        },
        questionBody(over = {}) {
            const envelope = sealEnvelope({ to: ingress, header: { ...honestHeader({ ws: WORKSPACE, sp: [SPACE], sid: BEARER_DIGEST, idk: IDEMPOTENCY_KEY, now: Math.floor(clock() / 1000), op: 'search' }), idk: undefined, rpk: reply.jwk, ...over.header }, payload: over.payload ?? { question: QUESTION, spaces: [SPACE] } });
            const request: QuestionMaskRequest = {
                envelope, proof: proofOf(envelope, client),
                context: { subject: 'usr_test', workspace: WORKSPACE, spaces: [SPACE], operation: 'search', phase: 'create', sid: BEARER_DIGEST, currentEpoch: 0, clientKey: client.jwk, policy: { locale: 'en', forbidden: [], released: ['PERSON', 'ORGANIZATION', 'LOCATION'], key: null, app: null, host: null } },
                roots: [wireWrap(root)], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: [], keys: [], ids: [], types: '' }, ...over.request,
            };
            return JSON.stringify(request);
        },
    };
    try {
        await run(harness);
    } finally {
        // Past the stop's grace at once: a call a red left open is let go of, and the suite never waits on it.
        const closing = server.close();
        timer.fire();
        await closing;
    }
}

const eventsOf = (h: Harness, event: string) => h.lines().filter((l) => l.message === event);

/** A queue's lesson waits on the gate's order: past this it fails, as a gate that serves the wrong queue first would leave it waiting. */
const QUEUE_LESSON_MS = 60_000;

test('the three calls over mTLS, answered as the channel declares: the masking, its retry\'s fingerprint, a reseal', async () => {
    await withServer(async (h) => {
        const masked = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!masked.refused);
        assert.equal(masked.status, 200, masked.body);
        assert.equal(masked.headers['cache-control'], 'no-store');
        const answer = JSON.parse(masked.body) as IngestMaskAnswer;
        assert.match(answer.masked, /^\[PERSON_[0-9a-f]{16}\] paid \[AMOUNT_[0-9a-f]{16}_1\] to \[ORGANIZATION_[0-9a-f]{16}\] in \[LOCATION_[0-9a-f]{16}\]\.$/);
        assert.equal(answer.epoch, 0);
        const body = JSON.parse(h.body()) as IngestMaskRequest;
        const fingerprint = await h.call({ path: MASKER_PATHS.ingestFingerprint, body: JSON.stringify({ envelope: body.envelope, proof: body.proof, context: body.context, roots: body.roots }) });
        assert.ok(!fingerprint.refused);
        assert.equal(fingerprint.status, 200, fingerprint.body);
        assert.deepEqual(JSON.parse(fingerprint.body) as IngestFingerprintAnswer, { fingerprint: answer.fingerprint, idempotencyKeyDigest: answer.idempotencyKeyDigest }, 'the retry\'s F is the first time\'s');
        assert.deepEqual(h.ner.calls.map((c) => c.kind), ['detect'], 'no call to the model but the masking\'s');
        const wrapKey = h.material.wrapKeys[0]!;
        const epochRow = { workspace: WORKSPACE, purpose: 2 as const, space: SPACE, counter: 0, kid: body.epochKeys[0]!.kid, blob: decodeBase64url(body.epochKeys[0]!.blob) as Uint8Array };
        const rotated = rotateEpochByHand(wrapKey, epochRow);
        const resealed = await h.call({
            path: MASKER_PATHS.epochReseal,
            body: JSON.stringify({ workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace, currentEpoch: 1, from: [wireWrap(rotated.retired)], to: [wireWrap(rotated.current)], dictionary: answer.dictionary, values: answer.values }),
        });
        assert.ok(!resealed.refused);
        assert.equal(resealed.status, 200, resealed.body);
        const re = JSON.parse(resealed.body) as EpochResealAnswer;
        assert.equal(re.epoch, 1);
        const key = h.server.custody.openEpochKey(WORKSPACE, SPACE, rotated.current, 'decrypt');
        const dictionary = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace }, re.dictionary.map((p) => decodeBase64url(p) as Uint8Array));
        assert.equal(dictionary.forms.length, 3);
        assert.equal(h.ner.calls.length, 1, 'the reseal asked no model');
        assert.deepEqual(eventsOf(h, 'masker_call_answered').map((l) => [l.call, l.status]), [['ingest_mask', 200], ['ingest_fingerprint', 200], ['epoch_reseal', 200]]);
    });
});

test('the fourth call, keys.mint, over mTLS: a new workspace\'s root and a new Space\'s first epoch key, each answered as its wrap alone, which the masker opens and the core never could; an id outside its grammar refused before any key is drawn, nothing minted', async () => {
    // Every byte the server draws from its source, counted: a key minted draws its secret and its nonce, a refusal none.
    let drawn = 0;
    const counting = (n: number) => {
        drawn += n;
        return random(n);
    };
    await withServer(async (h) => {
        const workspace = 'prj_0123456789abcdef01234567';
        const space = 'space_0123456789abcdef01234567';
        const mint = (body: unknown, headers: Record<string, string> = {}) => h.call({ path: MASKER_PATHS.keyMint, body: JSON.stringify(body), headers });
        const before = drawn;
        const root = await mint({ workspace, space: null }, { [BUDGET_HEADER]: '1500', [TRACE_HEADER]: TRACE });
        assert.ok(!root.refused);
        assert.equal(root.status, 200, root.body);
        assert.equal(root.headers['cache-control'], 'no-store');
        const rootWrap = JSON.parse(root.body) as KeyMintAnswer;
        assert.ok(isKeyMintAnswer(rootWrap));
        assert.deepEqual([rootWrap.purpose, rootWrap.space, rootWrap.counter, rootWrap.kid], [1, null, 0, h.server.custody.wrapKid()]);
        assert.ok(drawn > before, 'the root was drawn fresh');
        // The masker opens what it minted, under the workspace it was minted for, and under no other.
        const opened = h.server.custody.openRoot(workspace, { purpose: 1, space: null, counter: 0, kid: rootWrap.kid, blob: decodeBase64url(rootWrap.blob) as Uint8Array });
        assert.equal(opened.tag.length, 32);
        assert.throws(() => h.server.custody.openRoot('prj_another', { purpose: 1, space: null, counter: 0, kid: rootWrap.kid, blob: decodeBase64url(rootWrap.blob) as Uint8Array }), /wrap_unopenable/);
        const epoch = await mint({ workspace, space });
        assert.ok(!epoch.refused && epoch.status === 200, JSON.stringify(epoch));
        const epochWrap = JSON.parse(epoch.body) as KeyMintAnswer;
        assert.deepEqual([epochWrap.purpose, epochWrap.space, epochWrap.counter], [2, space, 0]);
        assert.equal(h.server.custody.openEpochKey(workspace, space, { purpose: 2, space, counter: 0, kid: epochWrap.kid, blob: decodeBase64url(epochWrap.blob) as Uint8Array }, 'encrypt').length, 32);
        // Two mints of one workspace are two roots: what was minted before is the core's store to know (WrapAlreadyMinted), never the masker's.
        const again = JSON.parse((await mint({ workspace, space: null }) as { body: string }).body) as KeyMintAnswer;
        assert.notEqual(again.blob, rootWrap.blob);
        // Outside the grammars: the authority's for a workspace, a Space's for a Space; refused, and no byte drawn for any of them.
        const drawnBefore = drawn;
        for (const [name, body] of [
            ['a workspace that opens with an underscore', { workspace: '_prj', space: null }],
            ['a workspace that opens with a hyphen', { workspace: '-prj', space: null }],
            ['a workspace of 116 characters', { workspace: `p${'r'.repeat(115)}`, space: null }],
            ['an empty workspace', { workspace: '', space: null }],
            ['a workspace with a slash', { workspace: 'prj/x', space: null }],
            ['a workspace with a newline after it', { workspace: 'prj\n', space: null }],
            ['an empty Space', { workspace, space: '' }],
            ['a Space of 129 characters', { workspace, space: 's'.repeat(129) }],
            ['a Space with a dot', { workspace, space: 'space.x' }],
        ] as const) {
            const refused = await mint(body);
            assert.ok(!refused.refused);
            assert.deepEqual([refused.status, readRefusal(JSON.parse(refused.body))], [MASKER_REFUSAL_STATUS, 'scope_malformed'], name);
        }
        assert.equal(drawn, drawnBefore, 'no key drawn for a refused mint');
        // The control: the grammar's own edges are minted, a workspace of 115 characters and a Space of 128.
        const edges = await mint({ workspace: `P${'r'.repeat(114)}`, space: 's'.repeat(128) });
        assert.ok(!edges.refused && edges.status === 200, JSON.stringify(edges));
        // A body of no shape is no call: the channel's own failure, empty.
        for (const body of [{ workspace }, { workspace, space: null, extra: 1 }, { workspace: 7, space: null }, { workspace, space: 7 }, [workspace]]) {
            const malformed = await mint(body);
            assert.ok(!malformed.refused);
            assert.deepEqual([malformed.status, malformed.body], [400, ''], JSON.stringify(body));
        }
        const lines = eventsOf(h, 'masker_call_answered').filter((l) => l.call === 'key_mint');
        assert.deepEqual(lines.slice(0, 2).map((l) => [l.status, l.budgetMs]), [[200, 1500], [200, 20_000]]);
        assert.ok(lines.some((l) => l.refusal === 'scope_malformed'));
        assert.ok(!h.raw().includes(workspace) && !h.raw().includes(rootWrap.blob), 'no line names the workspace or holds the wrap');
        assert.deepEqual(h.ner.calls, [], 'no model is asked for a key');
    }, { server: { random: counting } });
});

test('type.mask over mTLS: a declared type\'s names and texts masked as derived texts of no source, answered as the channel declares, its line counting and holding no word; a member it does not name is no call', async () => {
    await withServer(async (h) => {
        const ingest = JSON.parse(h.body()) as IngestMaskRequest;
        const request = {
            workspace: WORKSPACE, roots: ingest.roots, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE,
            derived: [{ identifiers: ['survey_item', 'berth'] }, { text: 'An item of a survey and whether it is still open.' }],
        };
        const typed = await h.call({ path: MASKER_PATHS.typeMask, body: JSON.stringify(request) });
        assert.ok(!typed.refused, JSON.stringify(typed));
        assert.equal(typed.status, 200, typed.body);
        const answer = JSON.parse(typed.body) as unknown;
        assert.ok(isTypeMaskAnswer(answer), typed.body);
        assert.equal((answer.derived[1] as { masked: string }).masked, 'An item of a survey and whether it is still open.');
        const line = h.lines().find((l) => l.call === 'type_mask');
        assert.ok(line !== undefined && line.texts === 1 && line.identifierNames === 2 && !JSON.stringify(line).includes('survey'), JSON.stringify(line));
        const extra = await h.call({ path: MASKER_PATHS.typeMask, body: JSON.stringify({ ...request, space: SPACE }) });
        assert.ok(!extra.refused && extra.status === 400, JSON.stringify(extra));
    });
});

test('the fifth call, derived.mask, over mTLS: a text a model generated from a masked write, masked as its source was and answered as the channel declares; its line counts what each rule did and holds no word; a member it does not name is no call; another Space\'s key, its refusal', async () => {
    await withServer(async (h) => {
        const masked = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!masked.refused);
        assert.equal(masked.status, 200, masked.body);
        const source = JSON.parse(masked.body) as IngestMaskAnswer;
        const ingest = JSON.parse(h.body()) as IngestMaskRequest;
        const person = source.masked.slice(0, source.masked.indexOf(']') + 1);
        const request: DerivedMaskRequest = {
            workspace: WORKSPACE, space: SPACE, currentEpoch: 0, family: 'fedcba9876543210fedcba9876543210', roots: ingest.roots, epochKeys: ingest.epochKeys, sourceKeys: ingest.epochKeys,
            knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, call: 'brief:1', source: { texts: [source.masked], writes: [{ memoryId: MEMORY_ID, namespace: source.namespace, space: SPACE, dictionary: source.dictionary }],
                macs: [source.vocabulary.entries], macOf: [0] },
            derived: [{ text: `${person} owes $99.00 to the Corvin Haldane trust.` }, { identifiers: ['trust_name'] }],
        };
        const derived = await h.call({ path: MASKER_PATHS.derivedMask, body: JSON.stringify(request) });
        assert.ok(!derived.refused);
        assert.equal(derived.status, 200, derived.body);
        const answer = JSON.parse(derived.body) as unknown;
        assert.ok(isDerivedMaskAnswer(answer));
        const text = (answer.derived[0] as { masked: string }).masked;
        assert.ok(text.startsWith(`${person} owes [AMOUNT_${answer.namespace}_1] to the `) && !text.includes('99.00'), text);
        assert.deepEqual(answer.provenance, { call: 'brief:1', sources: [{ memoryId: MEMORY_ID, namespace: source.namespace }] });
        const line = eventsOf(h, 'masker_call_answered').find((l) => l.call === 'derived_mask') as Record<string, unknown>;
        assert.deepEqual({ status: line.status, texts: line.texts, identifierNames: line.identifierNames, sourceWrites: line.sourceWrites, keptTags: line.keptTags, tier3: line.tier3 },
            { status: 200, texts: 1, identifierNames: 1, sourceWrites: 1, keptTags: 1, tier3: 1 });
        assert.ok(!standsWhole(h.raw(), '99.00') && !h.raw().includes(source.namespace) && !h.raw().includes('brief:1'), 'no value, namespace or call id on a line');
        const extra = await h.call({ path: MASKER_PATHS.derivedMask, body: JSON.stringify({ ...request, extra: 1 }) });
        assert.ok(!extra.refused);
        assert.deepEqual([extra.status, extra.body], [400, '']);
        // The context: a stretch of one of the source's texts is a call; a text of its own, or none, is no call.
        const withContext = async (context: string) => {
            const answer = await h.call({ path: MASKER_PATHS.derivedMask, body: JSON.stringify({ ...request, source: { ...request.source, context } }) });
            assert.ok(!answer.refused);
            return [answer.status, answer.body] as const;
        };
        assert.equal((await withContext(source.masked.slice(0, 20)))[0], 200);
        for (const context of ['Corvin Haldane owes nothing.', '']) assert.deepEqual(await withContext(context), [400, ''], context);
        // The source as the page's write answered it, its entries its MAC; a name in clear added to it, refused: the entries vouch for no such text.
        const altered = await h.call({ path: MASKER_PATHS.derivedMask, body: JSON.stringify({ ...request, source: { ...request.source, texts: [`${source.masked} Corvin Haldane.`] } }) });
        assert.ok(!altered.refused);
        assert.deepEqual([altered.status, readRefusal(JSON.parse(altered.body))], [MASKER_REFUSAL_STATUS, 'source_unauthentic']);
        const other = h.server.custody.mintSpaceEpochKey(WORKSPACE, 'space_other');
        const refused = await h.call({ path: MASKER_PATHS.derivedMask, body: JSON.stringify({ ...request, epochKeys: [wireWrap(other)] }) });
        assert.ok(!refused.refused);
        assert.deepEqual([refused.status, readRefusal(JSON.parse(refused.body))], [MASKER_REFUSAL_STATUS, 'material_scope_mismatch']);
    });
});

test('@lesson a peer other than the core is refused before a call runs: another name under the same authority, another authority, no certificate at all, an older TLS, expired', async () => {
    await withServer(async (h) => {
        const body = h.body();
        const stranger = testIdentity({ commonName: 'genesysbrain-worker', issuer: h.pki.authority });
        const twin = testIdentity({ commonName: `${SERVICE_IDENTITY.core}.evil`, issuer: h.pki.authority });
        const masker = testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: h.pki.authority });
        const otherAuthority = testIdentity({ commonName: 'TEST another authority' });
        const forged = testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: otherAuthority });
        const expired = testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: h.pki.authority, notBefore: '200101000000Z', notAfter: '210101000000Z' });
        const cases: ReadonlyArray<readonly [string, CallOptions]> = [
            ['another service under the same authority', { path: MASKER_PATHS.ingestMask, body, as: stranger }],
            ['a name that holds the core\'s', { path: MASKER_PATHS.ingestMask, body, as: twin }],
            ['the masker\'s own name', { path: MASKER_PATHS.ingestMask, body, as: masker }],
            ['the core\'s name under another authority', { path: MASKER_PATHS.ingestMask, body, as: forged }],
            ['an expired certificate', { path: MASKER_PATHS.ingestMask, body, as: expired }],
            ['no certificate', { path: MASKER_PATHS.ingestMask, body, as: null }],
            ['TLS 1.2 with the core\'s certificate', { path: MASKER_PATHS.ingestMask, body, maxVersion: 'TLSv1.2' }],
        ];
        for (const [name, options] of cases) {
            const answer = await h.call(options);
            assert.ok(answer.refused, `${name}: ${JSON.stringify(answer)}`);
        }
        assert.deepEqual(h.ner.calls, [], 'no call ran');
        assert.deepEqual(eventsOf(h, 'masker_call_answered'), [], 'no call was answered');
        const refused = eventsOf(h, 'masker_peer_refused');
        assert.ok(refused.length >= 3, `the lines of the refused: ${refused.length}`);
        assert.ok(refused.some((l) => l.why === 'not_the_core') && refused.some((l) => l.why === 'handshake'), JSON.stringify(refused));
        for (const text of ['genesysbrain-worker', '.evil', SERVICE_IDENTITY.masker, 'TEST another authority']) assert.ok(!h.raw().includes(text), `no line says ${text}`);
        // The permission: the core's certificate, right after them all.
        const honest = await h.call({ path: MASKER_PATHS.ingestMask, body });
        assert.ok(!honest.refused && honest.status === 200);
        assert.ok(h.ner.calls.length > 0, 'and it reached the model, where none of them did');
    });
});

test('a TLS client sees a TLS 1.3 connection and the certificate the core verifies the masker by', async () => {
    await withServer(async (h) => {
        const [version, name] = await new Promise<[string | null, unknown]>((resolve, reject) => {
            const socket = connect({ host: '127.0.0.1', port: h.server.port, servername: SERVICE_IDENTITY.masker, ca: h.pki.authority.certificate, cert: h.pki.core.certificate, key: keyPem(h.pki.core) }, () => {
                const seen: [string | null, unknown] = [socket.getProtocol(), socket.getPeerCertificate().subject?.CN];
                socket.destroy();
                resolve(seen);
            });
            socket.on('error', reject);
        });
        assert.deepEqual([version, name], ['TLSv1.3', SERVICE_IDENTITY.masker]);
    });
});

test('what the channel answers itself: a refusal of the closed set at 422 with no word of content, the place of what is off its form beside it alone; a call of no shape an empty failure of the channel', async () => {
    await withServer(async (h) => {
        const refusal = async (body: string, places?: ReadonlyArray<Readonly<Record<string, unknown>>>) => {
            const answer = await h.call({ path: MASKER_PATHS.ingestMask, body });
            assert.ok(!answer.refused);
            const code = readRefusal(JSON.parse(answer.body));
            assert.deepEqual(JSON.parse(answer.body), { refusal: code, ...(places === undefined ? {} : { issues: places }) }, 'the code and a place, and not a word beside them');
            return [answer.status, code];
        };
        assert.deepEqual(await refusal(h.body({ header: { consent: { mode: 'clear' } } }), [{ path: '/consent', code: 'consent_invalid' }]), [422, 'consent_not_given']);
        assert.deepEqual(await refusal(h.body({ header: { iat: NOW_S - 300, exp: NOW_S - 250 } })), [422, 'envelope_expired']);
        assert.deepEqual(await refusal(h.body({ request: { proof: 'x' } })), [422, 'client_proof_invalid']);
        assert.deepEqual(await refusal(h.body({ request: { roots: [] } })), [422, 'wrap_key_unknown']);
        assert.deepEqual(await refusal(h.body({ request: { roots: [{ purpose: 1, space: null, counter: 0, kid: 'x', blob: '' }] } })), [422, 'wrap_malformed']);
        assert.deepEqual(await refusal(h.body({ request: { envelope: 'not.an.envelope.at.all' } })), [422, 'envelope_malformed']);
        const empty = async (options: CallOptions, status: number, failure: string) => {
            const before = eventsOf(h, 'masker_call_answered').length;
            const answer = await h.call(options);
            assert.ok(!answer.refused, JSON.stringify(options).slice(0, 80));
            assert.deepEqual([answer.status, answer.body], [status, ''], JSON.stringify(options).slice(0, 80));
            const lines = eventsOf(h, 'masker_call_answered');
            assert.equal(lines.length, before + 1);
            assert.equal(lines.at(-1)!.failure, failure);
        };
        await empty({ path: '/internal/v1/ingest/other', body: '{}' }, 404, 'not_found');
        await empty({ path: `${MASKER_PATHS.ingestMask}?a=1`, body: h.body() }, 404, 'not_found');
        await empty({ path: MASKER_PATHS.ingestMask, method: 'GET' }, 405, 'method_not_allowed');
        await empty({ path: MASKER_PATHS.ingestMask, body: h.body(), headers: { 'content-type': 'text/plain' } }, 415, 'unsupported_media_type');
        await empty({ path: MASKER_PATHS.ingestMask, body: 'not json' }, 400, 'malformed_call');
        await empty({ path: MASKER_PATHS.ingestMask, body: Buffer.of(0xff, 0xfe) }, 400, 'malformed_call');
        await empty({ path: MASKER_PATHS.ingestMask, body: '{}' }, 400, 'malformed_call');
        await empty({ path: MASKER_PATHS.ingestMask, body: JSON.stringify({ ...JSON.parse(h.body()), extra: 1 }) }, 400, 'malformed_call');
        await empty({ path: MASKER_PATHS.ingestMask, body: '['.repeat(1_000_000) }, 400, 'malformed_call');
        await empty({ path: MASKER_PATHS.ingestFingerprint, body: h.body() }, 400, 'malformed_call');
        const context = { ...JSON.parse(h.body()).context };
        await empty({ path: MASKER_PATHS.ingestMask, body: JSON.stringify({ ...JSON.parse(h.body()), context: { ...context, sid: 'x' } }) }, 400, 'malformed_call');
        await empty({ path: MASKER_PATHS.ingestMask, body: JSON.stringify({ ...JSON.parse(h.body()), knownIdentities: [{ id: 'x', type: 'PERSON' }] }) }, 400, 'malformed_call');
        assert.deepEqual(h.ner.calls, [], 'not one of them reached the model');
        const honest = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!honest.refused && honest.status === 200 && h.ner.calls.length > 0, 'the control: an honest call does');
    });
});

test('@lesson a body\'s structure is counted on its bytes, before anything is parsed: a parse makes whatever they hold', async (t) => {
    await withServer(async (h) => {
        // Lists nested past the bound, whole and well formed: a parse would build them, and the strict reader then refuse them.
        const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
        const parse = t.mock.method(JSON, 'parse');
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: deep });
        const parsed = parse.mock.callCount();
        t.mock.restoreAll();
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, answer.body], [400, '']);
        assert.equal(parsed, 0, 'not parsed');
        // The control: a body within it is parsed, and a wrong shape refused after.
        const shallow = t.mock.method(JSON, 'parse');
        const wrong = await h.call({ path: MASKER_PATHS.ingestMask, body: '[[]]' });
        const counted = shallow.mock.callCount();
        t.mock.restoreAll();
        assert.ok(!wrong.refused);
        assert.deepEqual([wrong.status, counted], [400, 1]);
    });
});

test('a context with no epoch reads as the masker\'s refusal, not the channel\'s; a throw of no code is the server\'s 500, its text nowhere', async () => {
    await withServer(async (h) => {
        const body = JSON.parse(h.body()) as { context: Record<string, unknown> };
        delete body.context.currentEpoch;
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: JSON.stringify(body) });
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, JSON.parse(answer.body)], [422, { refusal: 'epoch_context_missing' }]);
    });
    const secret = `the model said ${PERSON}`;
    const ner = nerDouble(DOUBLE);
    await withServer(async (h) => {
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, answer.body], [500, '']);
        assert.ok(secret.includes(FIRST_NAME) && !h.raw().includes(FIRST_NAME), 'nor on a line');
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.failure, 'internal');
    }, { server: { ner: { ...ner, detect: async () => { throw new RangeError(secret); } } } });
});

test('the bound on a body: declared past it, or come past it, 413 with no call run; at the bound, read', async () => {
    const limit = 64 * 1024;
    await withServer(async (h) => {
        const over = Buffer.alloc(limit + 1, 0x20);
        const declared = await h.call({ path: MASKER_PATHS.ingestMask, body: over });
        assert.ok(!declared.refused);
        assert.deepEqual([declared.status, declared.body], [413, '']);
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.failure, 'body_too_large');
        // Come past it, no length declared.
        const came = await h.call({ path: MASKER_PATHS.ingestMask, body: over, headers: { 'transfer-encoding': 'chunked' } });
        assert.ok(!came.refused);
        assert.deepEqual([came.status, came.body], [413, '']);
        assert.equal(eventsOf(h, 'masker_call_answered').filter((l) => l.failure === 'body_too_large').length, 2);
        const body = h.body();
        const honest = await h.call({ path: MASKER_PATHS.ingestMask, body });
        assert.ok(!honest.refused && honest.status === 200, 'a body within it');
        assert.ok(body.length < limit);
    }, { server: { bodyLimitBytes: limit } });
    assert.equal(MASKER_CALL_MAX_BYTES, 32 * 1024 * 1024);
});

test('@lesson the deadline of a call is the budget the core gives it, on the injected timer, never past the server\'s own: at its end the call is answered deadline_passed at once, a body that never ends too, its connection closed; a budget of no grammar is no call', async () => {
    await withServer(async (h) => {
        // The core's budget, shorter than the server's: armed at it, from the call's turn.
        const pending = h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), headers: { [BUDGET_HEADER]: '3000' } });
        await waitFor(() => h.ner.calls.length === 1, 'the model is asked');
        assert.deepEqual(h.timer.armed(), [3_000], 'armed at the budget');
        h.timer.fire();
        const answer = await pending;
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, JSON.parse(answer.body)], [422, { refusal: 'deadline_passed' }]);
        assert.deepEqual(h.timer.armed(), [], 'disarmed');
        const line = eventsOf(h, 'masker_call_answered').at(-1)!;
        assert.deepEqual([line.refusal, line.budgetMs], ['deadline_passed', 3_000]);
        // A budget past the server's own, and none at all: the server's.
        for (const headers of [{ [BUDGET_HEADER]: '9000' }, {}] as ReadonlyArray<Readonly<Record<string, string>>>) {
            const again = h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), headers });
            await waitFor(() => h.timer.armed().length === 1, 'its deadline armed');
            assert.deepEqual(h.timer.armed(), [5_000], JSON.stringify(headers));
            h.timer.fire();
            assert.deepEqual(JSON.parse(((await again) as { body: string }).body), { refusal: 'deadline_passed' });
        }
        // Of no grammar: the channel's 400, no deadline armed, no call of the model.
        const asked = h.ner.calls.length;
        for (const budget of ['0', '-1', '1.5', '01', 'ten', '1000000000']) {
            const malformed = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), headers: { [BUDGET_HEADER]: budget } });
            assert.ok(!malformed.refused);
            assert.deepEqual([malformed.status, malformed.body], [400, ''], budget);
        }
        assert.equal(h.ner.calls.length, asked);
        assert.deepEqual(h.timer.armed(), []);
    }, { double: { fail: 'hang' }, server: { deadlineMs: 5_000 } });
    await withServer(async (h) => {
        // A body that never ends: headers and a part of what they declare.
        const { body, status } = await new Promise<{ body: string; status: number }>((resolve, reject) => {
            const socket = connect({ host: '127.0.0.1', port: h.server.port, servername: SERVICE_IDENTITY.masker, ca: h.pki.authority.certificate, cert: h.pki.core.certificate, key: keyPem(h.pki.core) }, () => {
                socket.write(`POST ${MASKER_PATHS.ingestMask} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${BUDGET_HEADER}: 2500\r\nContent-Length: 100\r\n\r\n{`);
                waitFor(() => h.timer.armed().length === 1, 'its deadline armed').then(() => { assert.deepEqual(h.timer.armed(), [2_500]); h.timer.fire(); }, reject);
            });
            let got = '';
            socket.on('data', (chunk) => { got += chunk.toString('utf8'); });
            socket.on('error', reject);
            socket.on('close', () => resolve({ status: Number(got.split(' ')[1]), body: got.split('\r\n\r\n')[1] ?? '' }));
        });
        assert.deepEqual([status, JSON.parse(body)], [422, { refusal: 'deadline_passed' }]);
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.refusal, 'deadline_passed');
    });
});

// @lesson -- red with a page's call not paced by its time at the route, weighed against the budget its caller gave rather than the full one
// its caller names, or the server's own deadline where it names none, or its end, its own work the whole of its full budget, answered
// deadline_passed (server.ts, the ingest's route: its CallTime and its last word; calls/turns.ts).
test('@lesson a page\'s call at the route is paced by its own time and named at its end: a request its time left does not hold by those it read is never sent, content_too_slow, deadline_passed where its caller gave it less than the full budget it names, in a fresh server too; its deadline met past the model\'s last request, its own work the whole of its full budget, content_too_slow', async () => {
    // Two windows, each request 3,000 of the call's 5,000 ms by the server's clock: the second, held to take as long, is never sent.
    let now = 0;
    const double = nerDouble(DOUBLE);
    const slow = { identity: double.identity, maxChars: double.maxChars, detect: (texts: readonly string[], signal: AbortSignal) => { now += 3_000; return double.detect(texts, signal); } };
    const page = `${CONTENT} `.repeat(Math.ceil(5_600 / (CONTENT.length + 1)));
    await withServer(async (h) => {
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content: page } }) });
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, answer.body, double.calls.length], [MASKER_REFUSAL_STATUS, JSON.stringify({ refusal: 'content_too_slow' }), 1]);
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.refusal, 'content_too_slow');
    }, { server: { ner: slow, since: () => now, deadlineMs: 5_000 } });
    // The same page, a fresh server's first call, given 5,000 ms by a caller who names 19,000 its full budget, or names none under the server's
    // own 20,000: its own work within it, deadline_passed; a full budget of no grammar, no call.
    await withServer(async (h) => {
        for (const headers of [{ [BUDGET_HEADER]: '5000', [FULL_BUDGET_HEADER]: '19000' }, { [BUDGET_HEADER]: '5000' }] as ReadonlyArray<Readonly<Record<string, string>>>) {
            const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content: page } }), headers });
            assert.ok(!answer.refused);
            assert.deepEqual([answer.status, answer.body], [MASKER_REFUSAL_STATUS, JSON.stringify({ refusal: 'deadline_passed' })], JSON.stringify(headers));
        }
        const asked = double.calls.length;
        const malformed = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), headers: { [BUDGET_HEADER]: '5000', [FULL_BUDGET_HEADER]: '19,000' } });
        assert.ok(!malformed.refused);
        assert.deepEqual([malformed.status, malformed.body, double.calls.length], [400, '', asked]);
    }, { server: { ner: slow, since: () => now } });
    // Its deadline met in its own work past the model, when it seals what it masked, its whole budget spent: no wait, no request in flight.
    let deadline = () => {};
    let met = false;
    let clock = 0;
    const meeting = { asked: () => false };
    await withServer(async (h) => {
        deadline = () => { clock = 5_000; h.timer.fire(); };
        meeting.asked = () => h.ner.calls.length > 0;
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!answer.refused);
        assert.ok(met, 'the deadline met past the model');
        assert.deepEqual([answer.status, answer.body], [MASKER_REFUSAL_STATUS, JSON.stringify({ refusal: 'content_too_slow' })]);
    }, { server: { since: () => clock, deadlineMs: 5_000, random: (n: number) => { if (!met && meeting.asked()) { met = true; deadline(); } return random(n); } } });
});

test('@lesson a model that does not end at its signal: the call is answered deadline_passed at its budget\'s end all the same, and holds its turn of the model until the model has ended, the next call waiting for it and not beside it; an answer past the bound, a refusal that lasts', async () => {
    let release: () => void = () => {};
    const stubborn = new Promise<void>((resolve) => { release = resolve; });
    let asked = 0;
    const late = nerDouble(DOUBLE);
    await withServer(async (h) => {
        const first = h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        await waitFor(() => asked === 1, 'the model is asked');
        h.timer.fireNewest();
        const answer = await first;
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, JSON.parse(answer.body)], [422, { refusal: 'deadline_passed' }], 'answered at once, the model still reading');
        // The next call waits for the turn the first still holds: the model is not asked again while it reads.
        const second = h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        await waitFor(() => h.timer.armed().length === 1, 'the second call armed');
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        assert.equal(asked, 1, 'not beside the first');
        release();
        const next = await second;
        assert.ok(!next.refused);
        assert.equal(next.status, 200, next.body);
        assert.equal(asked, 2, 'once the first had ended');
    }, { server: { ner: { ...late, detect: async (texts, signal) => { asked += 1; await stubborn; return late.detect(texts, signal.aborted ? new AbortController().signal : signal); } } } });
    // Short values, each a long tag: the masked text past what the body was.
    const limit = 16 * 1024;
    await withServer(async (h) => {
        const content = Array.from({ length: 800 }, (_, i) => `$${100 + i}`).join(' ');
        const body = h.body({ payload: { memoryId: MEMORY_ID, content } });
        assert.ok(Buffer.byteLength(body) < limit, `a body within the bound: ${Buffer.byteLength(body)}`);
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body });
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, JSON.parse(answer.body)], [MASKER_REFUSAL_STATUS, { refusal: 'answer_too_large' }]);
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.refusal, 'answer_too_large');
    }, { server: { bodyLimitBytes: limit } });
});

test('@lesson the model\'s turns: a masking that finds the queue full is masker_busy at once; one whose budget runs out while it waits never starts, the model never asked for it; a fingerprint and a reseal wait for no masking; every answer declares the places of the ingest\'s class, a refusal\'s too', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const detects: number[] = [];
    const gated = nerDouble(DOUBLE);
    await withServer(async (h) => {
        const first = h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        await waitFor(() => detects.length === 1, 'the first holds the turn');
        const second = h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        await waitFor(() => h.timer.armed().length === 2, 'the second waits, its budget running');
        const third = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!third.refused);
        assert.deepEqual([third.status, JSON.parse(third.body)], [422, { refusal: 'masker_busy' }], 'the queue full: at once');
        assert.equal(third.headers[PLACES_HEADER], '2', 'its places declared, one at once and one waiting');
        // A fingerprint is answered while the masking holds the model.
        const request = JSON.parse(h.body()) as IngestMaskRequest;
        const fingerprint = await h.call({ path: MASKER_PATHS.ingestFingerprint, body: JSON.stringify({ envelope: request.envelope, proof: request.proof, context: request.context, roots: request.roots }) });
        assert.ok(!fingerprint.refused);
        assert.equal(fingerprint.status, 200, fingerprint.body);
        assert.equal(fingerprint.headers[PLACES_HEADER], '2', 'on a call of another class too');
        // The second's budget runs out in the queue: answered at once, and it never starts.
        h.timer.fireNewest();
        const expired = await second;
        assert.ok(!expired.refused);
        assert.deepEqual([expired.status, JSON.parse(expired.body)], [422, { refusal: 'deadline_passed' }]);
        release();
        const done = await first;
        assert.ok(!done.refused);
        assert.equal(done.status, 200, done.body);
        assert.equal(done.headers[PLACES_HEADER], '2');
        const nowhere = await h.call({ path: '/v1/nowhere', body: '{}' });
        assert.ok(!nowhere.refused);
        assert.deepEqual([nowhere.status, nowhere.headers[PLACES_HEADER]], [404, '2'], 'and on an answer of no call');
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(detects, [1], 'the model asked for the first alone');
        // The permission: with the turn free, a masking is taken at once.
        const after = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!after.refused);
        assert.equal(after.status, 200, after.body);
    }, { server: { turns: { atOnce: 1, waiting: 1 }, ner: { ...gated, detect: async (texts, signal) => { detects.push(detects.length + 1); await gate; return gated.detect(texts, signal); } } } });
});

test('the sixth call, question.mask, over mTLS: a search\'s envelope, its question masked, read-only, answered as the channel declares; its line counts what the reconciliation did and holds no word; a member it does not name, a profile among them, is no call', async () => {
    await withServer(async (h) => {
        const answer = await h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody({ request: { vocabulary: { entries: h.entries([CITY.toLowerCase()]), keys: [], ids: [], types: '' } } }), headers: { [TRACE_HEADER]: TRACE } });
        assert.ok(!answer.refused);
        assert.equal(answer.status, 200, answer.body);
        const body = JSON.parse(answer.body) as unknown;
        assert.ok(isQuestionMaskAnswer(body));
        assert.match(body.masked, new RegExp(`^Did \\[PERSON_[0-9a-f]{16}\\] pay \\[ORGANIZATION_[0-9a-f]{16}\\] in ${CITY}\\?$`, 'u'), 'the city the stores show in clear, in clear');
        assert.equal(body.counts.droppedSurface, 1);
        const line = eventsOf(h, 'masker_call_answered').at(-1)!;
        assert.deepEqual([line.call, line.status, line.readings, line.droppedSurface, line.vocabularyEntries], ['question_mask', 200, 3, 1, 1]);
        for (const word of [...PERSON.split(' '), ORGANIZATION.split(' ')[0]!, CITY, CITY.toLowerCase()]) {
            assert.ok(QUESTION.toLowerCase().includes(word.toLowerCase()), `the control: the question holds ${word}`);
            assert.ok(!h.raw().includes(word), `${word} on a line`);
        }
        for (const member of [{ identities: [] }, { profile: [] }, { profile: ['person'] }, { asker: { kind: 'subject' } }]) {
            const stray = await h.call({ path: MASKER_PATHS.questionMask, body: JSON.stringify({ ...JSON.parse(h.questionBody()), ...member }) });
            assert.ok(!stray.refused);
            assert.equal(stray.status, 400, `a member the call does not name, no call: ${JSON.stringify(member)}`);
        }
        const ingestEnvelope = JSON.parse(h.body()) as IngestMaskRequest;
        const crossed = await h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody({ request: { envelope: ingestEnvelope.envelope, proof: ingestEnvelope.proof } }) });
        assert.ok(!crossed.refused);
        assert.deepEqual([crossed.status, JSON.parse(crossed.body)], [422, { refusal: 'operation_mismatch' }], 'an ingest\'s envelope is no question');
    });
});

test('@lesson the model\'s queues on the wire: a question waits for no ingest\'s call, and at the runtime for the one request in flight before its own -- the interactive queue served before the ingest\'s, counted, never timed', { timeout: QUEUE_LESSON_MS }, async () => {
    // Two documents of three windows each, the first's first window held at the runtime; a question arrives while both documents wait. Masked
    // under the default, its texts go in one request, which the runtime reads right after the one in flight.
    const document = (name: string) => `${name} report. ${`${PERSON} paid ${ORGANIZATION} in ${CITY}. `.repeat(170)}`;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    // Each request the runtime reads, in its order: a document's (D) or the question's (Q), and how many texts it carries.
    const requests: Array<{ readonly by: 'D' | 'Q'; readonly texts: number }> = [];
    const base = nerDouble(DOUBLE);
    await withServer(async (h) => {
        const a = h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content: document('First') } }) });
        await waitFor(() => requests.length === 1, 'the first document\'s first window at the runtime');
        const b = h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content: document('Second') } }) });
        await waitFor(() => h.timer.armed().length === 2, 'the second document admitted');
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        const q = h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody() });
        await waitFor(() => h.timer.armed().length === 3, 'the question admitted');
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        assert.equal(requests.length, 1, 'one request at the runtime at a time');
        release();
        const answered = await q;
        assert.ok(!answered.refused);
        assert.equal(answered.status, 200, answered.body);
        // The count: once the question waits, the runtime reads one request before the question's, the one in flight, the first document's.
        const by = requests.map((r) => r.by);
        const last = by.lastIndexOf('Q');
        assert.equal(by.slice(0, last + 1).join(' '), 'D Q', 'the requests up to the question\'s');
        assert.equal(by.filter((r) => r === 'Q').length, 1, 'the question\'s texts in one request');
        for (const call of [a, b]) {
            const done = await call;
            assert.ok(!done.refused);
            assert.equal(done.status, 200, done.body);
        }
        const windows = requests.filter((r) => r.by === 'D');
        assert.ok(by.slice(last + 1).every((r) => r === 'D') && windows.length === 6 && windows.every((r) => r.texts === 1), 'each document\'s windows a request each');
    }, { server: { turns: { atOnce: 2, waiting: 8 }, ner: { ...base, detect: async (texts, signal) => {
        requests.push({ by: texts.some((text) => text.includes('?')) ? 'Q' : 'D', texts: texts.length });
        if (requests.length === 1) await held;
        return base.detect(texts, signal);
    } } } });
});

// @lesson -- red with the profile a call carries left unread (server/readers.ts, profileOfCall): a page whose persons the project switches off
// answers no key of the names it leaves in clear, and a question under a profile that switches the organizations off asks no second reading.
// Red with the session's cache unasked: a document's second page sends again what its first page's second reading read.
test('@lesson a call masks under the profile it carries: a page whose persons the profile switches off hands back the keys of the names it leaves in clear; a document\'s second page is answered by the cache its first filled; a question under a profile that switches the organizations off asks its second reading at the interactive queue', async () => {
    const requests: Array<readonly string[]> = [];
    const base = nerDouble(DOUBLE);
    await withServer(async (h) => {
        const ingest = async (content: string, profile: IngestMaskRequest['profile'], session?: { readonly id: string; readonly erasureMark: number }) => {
            const answered = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content }, request: { profile, ...(session === undefined ? {} : { session }) } }) });
            assert.ok(!answered.refused && answered.status === 200, JSON.stringify(answered));
            return JSON.parse(answered.body) as IngestMaskAnswer;
        };
        const persons = { version: 3, off: ['person'] } as const;
        const released = await ingest(`${PERSON} paid ${ORGANIZATION} in ${CITY}.`, persons);
        assert.ok(released.masked.startsWith(`${PERSON} paid [ORGANIZATION_`) && released.erasureKeys.length > 0 && released.pieceKeys.length > 0, JSON.stringify(released.masked));
        assert.deepEqual((JSON.parse(released.maskedBy) as { readonly profile: unknown }).profile, persons);
        // The organizations switched off: what an organization's reading holds is read again alone, once a document.
        const organizations = { version: 4, off: ['organization'] } as const;
        const session = { id: 'd'.repeat(32), erasureMark: 0 };
        const asked = (from: number) => requests.slice(from).flat().filter((text) => text === ORGANIZATION).length;
        let from = requests.length;
        await ingest(`${ORGANIZATION} wrote to ${PERSON}.`, organizations, session);
        assert.equal(asked(from), 1, 'the first page reads the organization alone');
        from = requests.length;
        await ingest(`Then ${ORGANIZATION} wrote again.`, organizations, session);
        assert.equal(asked(from), 0, 'the second page\'s, the cache\'s');
        // A question under it: its texts, then its second reading, two requests of the interactive queue.
        from = requests.length;
        const question = await h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody({ payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE] }, request: { profile: organizations } }) });
        assert.ok(!question.refused && question.status === 200, JSON.stringify(question));
        assert.deepEqual(requests.slice(from).map((texts) => texts.includes(ORGANIZATION)), [false, true], 'the question\'s two requests');
    }, { server: { ner: { ...base, detect: async (texts, signal) => {
        requests.push([...texts]);
        return base.detect(texts, signal);
    } } } });
});

test('@lesson a question\'s model works inside the budget the core gives: answered deadline_passed at its end, the model still reading; a question whose budget ends while it waits at the runtime never reaches it', { timeout: QUEUE_LESSON_MS }, async () => {
    // The runtime's first two requests held, each until the lesson lets it go: the first question's, then an ingest's.
    const releases: Array<() => void> = [];
    const holds = [0, 1].map(() => new Promise<void>((resolve) => { releases.push(resolve); }));
    const asked: string[] = [];
    let requests = 0;
    const base = nerDouble(DOUBLE);
    await withServer(async (h) => {
        // The first question holds the runtime past its budget: answered at once at the budget's end.
        const first = h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody(), headers: { [BUDGET_HEADER]: '900' } });
        await waitFor(() => asked.length === 1, 'the first question at the runtime');
        assert.deepEqual(h.timer.armed(), [900], 'the budget the core gave, armed');
        h.timer.fireNewest();
        const answer = await first;
        assert.ok(!answer.refused);
        assert.deepEqual([answer.status, JSON.parse(answer.body)], [422, { refusal: 'deadline_passed' }]);
        // Its request answered, its work ends and gives its class's turn back.
        releases[0]!();
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        // An ingest's request holds the runtime; a question takes its class's turn, free, and waits AT THE GATE behind that request, where its
        // budget ends: it leaves the gate, never read. A question that waited for its class's turn instead would be masker_busy, with no room
        // to wait for one (questionTurns).
        const document = h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        await waitFor(() => asked.length === 2, 'the ingest\'s request at the runtime');
        let settled = false;
        const second = h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody({ payload: { question: `Was ${CITY} named?`, spaces: [SPACE] } }), headers: { [BUDGET_HEADER]: '700' } })
            .finally(() => { settled = true; });
        await waitFor(() => h.timer.armed().length === 2 || settled, 'the question admitted beside the ingest');
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        assert.ok(!settled, `its class's turn taken, the question unanswered before its budget ends: ${settled ? JSON.stringify(await second) : ''}`);
        h.timer.fireNewest();
        const expired = await second;
        assert.ok(!expired.refused);
        assert.deepEqual([expired.status, JSON.parse(expired.body)], [422, { refusal: 'deadline_passed' }], 'its budget ended at the gate');
        releases[1]!();
        const done = await document;
        assert.ok(!done.refused);
        assert.equal(done.status, 200, done.body);
        for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
        assert.ok(!asked.some((text) => text.includes(`Was ${CITY}`)), 'the expired question never at the runtime');
        assert.equal(requests, 2, 'the runtime read the first question\'s request and the ingest\'s, and nothing else');
    }, { server: { questionTurns: { atOnce: 1, waiting: 0 }, ner: { ...base, detect: async (texts, signal) => {
        for (const text of texts) asked.push(text);
        requests += 1;
        if (requests <= holds.length) await holds[requests - 1];
        return base.detect(texts, signal.aborted ? new AbortController().signal : signal);
    } } } });
});

/** A completion of an answer's step as the core sends it: the question asked for an answer, a page ingest.mask made its source. */
async function completionBody(h: Harness, over: Partial<CompletionRequest> = {}): Promise<string> {
    const asked = await h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody({ payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE], want: 'answer' } }) });
    assert.ok(!asked.refused && asked.status === 200, JSON.stringify(asked));
    const question = JSON.parse(asked.body) as QuestionMaskAnswer;
    const page = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
    assert.ok(!page.refused && page.status === 200, JSON.stringify(page));
    const source = JSON.parse(page.body) as IngestMaskAnswer;
    const ingest = JSON.parse(h.body()) as IngestMaskRequest;
    return JSON.stringify({
        workspace: WORKSPACE, space: SPACE, roots: ingest.roots, sourceKeys: ingest.epochKeys, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE,
        request: { continuation: question.continuation, question: question.masked },
        source: { texts: [source.masked], writes: [{ memoryId: MEMORY_ID, namespace: source.namespace, space: SPACE, dictionary: source.dictionary }], macs: [source.vocabulary.entries], macOf: [0] },
        model: { purpose: 'reason', prompt: 'The steps so far:', cacheBreaks: [], project: { id: WORKSPACE, incarnation: '1' } }, catalog: [], ...over,
    } satisfies CompletionRequest);
}

/** A chat model held until the lesson lets it go, each call kept: then the answer given, or the refusal thrown. */
function heldChat(answered: () => ChatAnswered) {
    const calls: ChatCall[] = [];
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    return {
        calls, release: () => release(),
        async complete(call: ChatCall): Promise<ChatAnswered> {
            calls.push(call);
            await Promise.race([held, new Promise((_, reject) => { call.signal.addEventListener('abort', () => reject(call.signal.reason as Error)); })]);
            return answered();
        },
    };
}

const STEP_TEXT = `${PERSON} paid ${ORGANIZATION} in ${CITY}.`;
const STEP_ANSWER = (): ChatAnswered => ({ answer: answerWritten(STEP_TEXT, [1]), json: true, asks: 1 });

// @lesson -- red with the model's wait inside the interactive turn (calls/completion.ts): a question asked while an agent's step waits
// for the chat model is refused masker_busy, its class's one turn held by a call that reads nothing of the NER's.
test('@lesson a completion over mTLS: its model\'s wait holds no turn, a question asked meanwhile answered; what the model wrote masked in the interactive turn, the source\'s tags for its names; its line counting the model\'s requests and no word', { timeout: QUEUE_LESSON_MS }, async () => {
    const chat = heldChat(STEP_ANSWER);
    await withServer(async (h) => {
        const body = await completionBody(h);
        const pending = h.call({ path: MASKER_PATHS.completion, body });
        await waitFor(() => chat.calls.length === 1, 'the model asked');
        assert.deepEqual([chat.calls[0]!.purpose, chat.calls[0]!.prompt, chat.calls[0]!.schema, chat.calls[0]!.project], ['reason', 'The steps so far:', AGENT_STEP_SCHEMA, { id: WORKSPACE, incarnation: '1' }]);
        const question = await h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody() });
        assert.ok(!question.refused);
        assert.equal(question.status, 200, `a question answered while the completion waits: ${question.body}`);
        chat.release();
        const answered = await pending;
        assert.ok(!answered.refused);
        assert.equal(answered.status, 200, answered.body);
        const { step, asks } = JSON.parse(answered.body) as { step: { kind: string; text: string; rows: unknown[] }; asks: number };
        assert.deepEqual([step.kind, step.rows, asks], ['answer', [1], 1]);
        assert.match(step.text, /^\[PERSON_[0-9a-f]{16}\] paid \[ORGANIZATION_[0-9a-f]{16}\] in \[LOCATION_[0-9a-f]{16}\]\.$/, 'the source\'s tags, no name in clear');
        for (const word of [FIRST_NAME, ORGANIZATION.split(' ')[0]!, CITY]) assert.ok(STEP_TEXT.includes(word) && !answered.body.includes(word), word);
        const line = eventsOf(h, 'masker_call_answered').at(-1)!;
        assert.deepEqual([line.call, line.status, line.asks, line.budgetMs], ['completion', 200, 1, AGENT_STEP_MS]);
        assert.ok(!JSON.stringify(h.lines()).includes(FIRST_NAME), 'no line holds a word');
    }, { server: { questionTurns: { atOnce: 1, waiting: 0 }, chat } });
});

// @lesson -- red with the masker's one deadline for every call (server.ts, CALL_DEADLINE_MS): an agent's step, whose model may take the
// step's whole 25 s, is answered deadline_passed at 20.
test('@lesson a completion\'s deadline is the agent\'s step\'s, 25 s, past every other call\'s 20: armed at it, at a shorter budget the core gives, never past it; at its end deadline_passed, the model told', { timeout: QUEUE_LESSON_MS }, async () => {
    const chat = heldChat(STEP_ANSWER);
    await withServer(async (h) => {
        const body = await completionBody(h);
        for (const [headers, armed] of [[{}, AGENT_STEP_MS], [{ [BUDGET_HEADER]: '30000' }, AGENT_STEP_MS], [{ [BUDGET_HEADER]: '3000' }, 3_000]] as const) {
            const asked = chat.calls.length;
            const pending = h.call({ path: MASKER_PATHS.completion, body, headers });
            await waitFor(() => chat.calls.length === asked + 1, 'the model asked');
            assert.deepEqual(h.timer.armed(), [armed], JSON.stringify(headers));
            assert.equal(chat.calls.at(-1)!.timeoutMs, armed, 'the model\'s budget, the call\'s');
            h.timer.fire();
            const answer = await pending;
            assert.ok(!answer.refused);
            assert.deepEqual([answer.status, JSON.parse(answer.body)], [422, { refusal: 'deadline_passed' }]);
            assert.ok(chat.calls.at(-1)!.signal.aborted, 'the model told');
        }
        // The control: any other call at the server's own.
        const masking = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!masking.refused && masking.status === 200, JSON.stringify(masking));
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.budgetMs, 20_000);
    }, { server: { chat } });
});

// @lesson -- a model's refusal answered with no count of the requests it sent: the agent's line counts no chat call for a step declined.
test('@lesson a model\'s outcome is the completion\'s refusal of the closed set, with the requests it sent: model_refused for the model\'s own, model_unavailable for one a retry may pass; the call\'s line names it, no word of it', async () => {
    for (const [code, asks] of [['model_refused', 2], ['model_unavailable', 1], ['model_misconfigured', 1]] as const) {
        await withServer(async (h) => {
            const answer = await h.call({ path: MASKER_PATHS.completion, body: await completionBody(h) });
            assert.ok(!answer.refused);
            assert.deepEqual([answer.status, JSON.parse(answer.body)], [MASKER_REFUSAL_STATUS, { refusal: code, asks }], code);
            const line = eventsOf(h, 'masker_call_answered').at(-1)!;
            assert.deepEqual([line.call, line.refusal, line.asks], ['completion', code, asks], code);
        }, { server: { chat: chatDouble(() => { throw new MaskerRefused(code, asks); }) } });
    }
});

// @lesson -- red with a book blind to its process's start (calls/release.ts, ReleaseLedger, which server.ts starts): a masker started
// again over the same custody shows a request's marked names a second time.
test('@lesson a masker started again over the same custody, its clock later, admits no release of a request a process before it may have released -- its first continuation presented again, its envelope masked again --; a new envelope issued past its start and the skew admitted', async () => {
    const material = testMaterial(mintTestAnchor());
    const clock = manualClock();
    const options = { material, clock, server: { release: releaseDouble(() => assert.fail('an admission calls no model')) } };
    const names = [ORGANIZATION];
    const mark = { clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) };
    const marked = (h: Harness, roots?: QuestionMaskRequest['roots']) => h.questionBody({
        header: { consent: { mode: 'clear' } }, payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE], want: 'answer', ...mark }, ...(roots === undefined ? {} : { request: { roots } }),
    });
    const answered = async <T>(h: Harness, path: string, body: string): Promise<T> => {
        const answer = await h.call({ path, body });
        assert.ok(!answer.refused && answer.status === 200, JSON.stringify(answer));
        return JSON.parse(answer.body) as T;
    };
    // The first process's page and marked question, under its root, which the second's custody opens.
    let first: { readonly ingest: IngestMaskRequest; readonly page: IngestMaskAnswer; readonly request: string; readonly asked: QuestionMaskAnswer } | null = null;
    // The core's admission of a direct answer, its prompt showing the page's tags, its source the page.
    const admit = (h: Harness, question: QuestionMaskAnswer) => answered<ReleaseAdmitAnswer>(h, MASKER_PATHS.releaseAdmit, JSON.stringify({
        workspace: WORKSPACE, space: SPACE, roots: first!.ingest.roots, sourceKeys: first!.ingest.epochKeys, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE,
        request: { continuation: question.continuation, question: question.masked },
        source: {
            texts: [first!.page.masked], writes: [{ memoryId: MEMORY_ID, namespace: first!.page.namespace, space: SPACE, dictionary: first!.page.dictionary }],
            macs: [first!.page.vocabulary.entries], macOf: [0],
        },
        model: { purpose: 'answer', prompt: `The question: ${question.masked}\n[1] ${first!.page.masked}`, cacheBreaks: [], project: { id: WORKSPACE, incarnation: '1' } }, catalog: null,
    } satisfies CompletionRequest));
    const org = () => /\[ORGANIZATION_[0-9a-f]{16}\]/u.exec(first!.page.masked)![0];
    await withServer(async (h) => {
        clock.advance(ENVELOPE_SKEW_SECONDS * 1000);
        const ingest = JSON.parse(h.body()) as IngestMaskRequest;
        const page = await answered<IngestMaskAnswer>(h, MASKER_PATHS.ingestMask, JSON.stringify(ingest));
        const request = marked(h, ingest.roots);
        first = { ingest, page, request, asked: await answered<QuestionMaskAnswer>(h, MASKER_PATHS.questionMask, request) };
        assert.deepEqual((await admit(h, first.asked)).tags, [org()], 'admitted past the first start and the skew');
    }, options);
    clock.advance(10_000);
    await withServer(async (h) => {
        assert.deepEqual(await admit(h, first!.asked), { tags: [], marks: [], unused: 1, destination: 'test-destination', retentionDays: 30 }, 'its first continuation presented again');
        const again = await answered<QuestionMaskAnswer>(h, MASKER_PATHS.questionMask, first!.request);
        assert.deepEqual((await admit(h, again)).tags, [], 'its envelope masked again');
        clock.advance(ENVELOPE_SKEW_SECONDS * 1000);
        const fresh = await answered<QuestionMaskAnswer>(h, MASKER_PATHS.questionMask, marked(h, first!.ingest.roots));
        assert.deepEqual((await admit(h, fresh)).tags, [org()], 'the control: a new envelope issued past the start and the skew');
    }, options);
});

// @lesson -- red with no route for compute (server.ts): a computation of the answer's agent is answered 404, the channel's failure.
test('@lesson the seventh call, compute, over mTLS: answered as the channel declares while a masking holds the model, its line counting the plan and holding no value; a member it does not name is no call; a plan of no form plan_malformed', { timeout: QUEUE_LESSON_MS }, async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const base = nerDouble(DOUBLE);
    let hold = false;
    let held = 0;
    let read = 0;
    await withServer(async (h) => {
        const asked = await h.call({ path: MASKER_PATHS.questionMask, body: h.questionBody({ payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE], want: 'answer' } }) });
        assert.ok(!asked.refused && asked.status === 200, JSON.stringify(asked));
        const question = JSON.parse(asked.body) as QuestionMaskAnswer;
        const paid = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content: `${PERSON} paid $1,250.75 and $310.00 to ${ORGANIZATION}.` } }) });
        assert.ok(!paid.refused && paid.status === 200);
        const page = JSON.parse(paid.body) as IngestMaskAnswer;
        const ingest = JSON.parse(h.body()) as IngestMaskRequest;
        const request = {
            workspace: WORKSPACE, continuation: question.continuation, currentEpoch: 0, epochKeys: ingest.epochKeys, sourceKeys: ingest.epochKeys,
            writes: [{ memoryId: MEMORY_ID, namespace: page.namespace, space: SPACE, dictionary: page.dictionary }], results: [], counter: 1,
            plan: { op: 'sum', values: page.masked.match(/\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/gu) ?? [] },
        } satisfies ComputeRequest;
        // A masking holds the model; a computation reads no text, and takes no turn.
        hold = true;
        const masking = h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        await waitFor(() => held === 1, 'the masking at the model');
        const reads = read;
        const answered = await h.call({ path: MASKER_PATHS.compute, body: JSON.stringify(request), headers: { [TRACE_HEADER]: TRACE } });
        assert.ok(!answered.refused);
        assert.equal(answered.status, 200, answered.body);
        assert.equal(read, reads, 'the model never asked');
        const answer = JSON.parse(answered.body) as unknown;
        assert.ok(isComputeAnswer(answer));
        assert.deepEqual([answer.kind, answer.of], ['number', 2]);
        const wrap = ingest.epochKeys[0]!;
        const key = h.server.custody.openEpochKey(WORKSPACE, SPACE, { ...wrap, blob: decodeBase64url(wrap.blob) as Uint8Array }, 'decrypt');
        const handle = /^\[RESULT_([0-9a-f]{16})_1\]$/u.exec(answer.handle)!;
        const result = openComputationResult(key, { workspace: WORKSPACE, space: SPACE, namespace: handle[1]!, counter: 1, kind: 'number', of: 2, families: answer.families }, decodeBase64url(answer.sealed) as Uint8Array);
        assert.equal(renderResult(result), '1560.75 $ (unread 0 of 2)');
        release();
        const done = await masking;
        assert.ok(!done.refused && done.status === 200);
        const line = eventsOf(h, 'masker_call_answered').find((l) => l.call === 'compute') as Record<string, unknown>;
        assert.deepEqual([line.status, line.operands, line.sourceWrites, line.results, line['logging.googleapis.com/trace']], [200, 2, 1, 0, TRACE]);
        for (const secret of ['1,250.75', '1250.75', '1560.75']) assert.ok(!standsWhole(h.raw(), secret), `${secret} on a line`);
        for (const secret of [page.namespace, answer.sealed, answer.handle]) assert.ok(!h.raw().includes(secret), `${secret} on a line`);
        const extra = await h.call({ path: MASKER_PATHS.compute, body: JSON.stringify({ ...request, extra: 1 }) });
        assert.ok(!extra.refused);
        assert.deepEqual([extra.status, extra.body], [400, ''], 'a member the call does not name');
        const malformed = await h.call({ path: MASKER_PATHS.compute, body: JSON.stringify({ ...request, plan: { op: 'ratio', values: request.plan.values.slice(0, 1) } }) });
        assert.ok(!malformed.refused);
        assert.deepEqual([malformed.status, readRefusal(JSON.parse(malformed.body))], [MASKER_REFUSAL_STATUS, 'plan_malformed']);
    }, { server: { ner: { ...base, detect: async (texts, signal) => {
        read += 1;
        if (hold) {
            held += 1;
            await gate;
        }
        return base.detect(texts, signal);
    } } } });
});

test('a person\'s erasure over mTLS, each call answered as the channel declares, its line counting what it did and holding no word: her identities confirmed from a page\'s write, and from their canonicals as a purge of its Space keeps them, her name in clear rewritten, the write sealed again without her, the sessions of its workspace ended', async () => {
    // A page of invented names, the model's double reading them.
    const content = 'Avery Quill paid $1,250.75 to Quill Harbor Works in Velmora.';
    const names: NerDoubleOptions['names'] = [{ surface: 'Avery Quill', category: 'person' }, { surface: 'Quill Harbor Works', category: 'organization' }, { surface: 'Velmora', category: 'city' }];
    await withServer(async (h) => {
        const session = { id: 'c'.repeat(32), erasureMark: 0 };
        const paged = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content }, request: { session } }) });
        assert.ok(!paged.refused && paged.status === 200, JSON.stringify(paged));
        const page = JSON.parse(paged.body) as IngestMaskAnswer;
        const ingest = JSON.parse(h.body()) as IngestMaskRequest;
        const erasure = async (path: string, body: unknown) => {
            const answered = await h.call({ path, body: JSON.stringify(body), headers: { [TRACE_HEADER]: TRACE } });
            assert.ok(!answered.refused);
            return [answered.status, answered.status === 200 || answered.status === MASKER_REFUSAL_STATUS ? JSON.parse(answered.body) as unknown : answered.body] as const;
        };
        // Her identities as the registry holds them: the write's proposals, their values sealed in its Space.
        const identities = page.identities.map((i) => ({ id: i.id, type: i.type, commitment: i.commitment, space: SPACE, value: page.values.find((v) => v.id === i.id)!.blob, wraps: ingest.epochKeys }));
        const [status, handles] = await erasure(MASKER_PATHS.erasureHandles, { workspace: WORKSPACE, roots: ingest.roots, identities });
        assert.equal(status, 200, JSON.stringify(handles));
        assert.ok(isErasureHandlesAnswer(handles));
        assert.deepEqual(handles.identities.map((i) => i.id), identities.map((i) => i.id), 'in the request\'s order');
        assert.ok(handles.identities.length === 3 && handles.identities.every((i) => i.erasureKeys.length === NAME_ERASURE_KEYS && i.pieceKeys.length > 0), JSON.stringify(handles));
        assert.deepEqual(await erasure(MASKER_PATHS.erasureHandles, { workspace: WORKSPACE, roots: ingest.roots, identities: [{ ...identities[0]!, commitment: identities[1]!.commitment }] }),
            [MASKER_REFUSAL_STATUS, { refusal: 'material_unauthentic' }]);
        assert.deepEqual(await erasure(MASKER_PATHS.erasureHandles, { workspace: WORKSPACE, roots: ingest.roots, identities, extra: 1 }), [400, ''], 'a member the call does not name');
        // The same canonicals as a purge of the page's Space keeps them while the project's texts hold their keys, its wraps gone with it: the same keys.
        // Its parts under an operation the core mints, each answered how many of them are held; its last call answers once.
        const held = handles.identities.flatMap((i) => i.erasureKeys);
        const keeping = randomUUID();
        const part = (operation: string, n: number, over: object) => erasure(MASKER_PATHS.erasureKeepPart, { workspace: WORKSPACE, operation, part: n, roots: [], identities: [], keys: [], texts: [], ...over });
        assert.deepEqual([await part(keeping, 0, { roots: ingest.roots, identities }), await part(keeping, 1, { keys: held })], [[200, { held: 0 }], [200, { held: 1 }]]);
        const [keptStatus, kept] = await erasure(MASKER_PATHS.erasureKeep, { workspace: WORKSPACE, operation: keeping, parts: 1 });
        assert.equal(keptStatus, 200, JSON.stringify(kept));
        assert.ok(isErasureKeepAnswer(kept));
        const past = identities.map(({ id, type, commitment }, i) => ({ id, type, commitment, kept: kept.identities[i]!.sealed }));
        assert.deepEqual(await erasure(MASKER_PATHS.erasureHandles, { workspace: WORKSPACE, roots: ingest.roots, identities: past }), [200, handles]);
        const again = randomUUID();
        assert.deepEqual([await part(again, 0, { roots: ingest.roots, identities: past }), await erasure(MASKER_PATHS.erasureKeep, { workspace: WORKSPACE, operation: again, parts: 0 })],
            [[200, { held: 0 }], [200, { identities: [] }]], 'kept ones no key of the texts holds any more, let go');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureKeep, { workspace: WORKSPACE, operation: keeping, parts: 1 }), [MASKER_REFUSAL_STATUS, { refusal: 'step_parts_missing' }], 'answered once');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureKeepPart, { workspace: WORKSPACE, operation: again, part: 1, roots: [], identities: [], texts: [] }), [400, ''],
            'a keeping\'s part names the keys of the texts');
        // Her name left in clear in a row's text, found by her erasure key alone; another's name and a masked text stay as they are.
        const hers = handles.identities[page.identities.findIndex((i) => i.type === 'PERSON')]!.erasureKeys;
        const texts = ['Signed by Avery Quill, witnessed by Brannoc Velt.', page.masked].map(alone);
        const [rewroteStatus, rewrote] = await erasure(MASKER_PATHS.erasureRewrite, { workspace: WORKSPACE, roots: ingest.roots, erasureKeys: hers, names: 1, others: [], unkeyed: false, texts, staged: null });
        assert.equal(rewroteStatus, 200, JSON.stringify(rewrote));
        assert.ok(isErasureRewriteAnswer(rewrote));
        assert.deepEqual(rewrote.texts.map((t) => t.text), ['Signed by [REDACTED], witnessed by Brannoc Velt.', page.masked]);
        // The same texts read beside the project's other names in a part of a reading, and rewritten once beside what it found: the same answer, no name told.
        const reading = randomUUID();
        const others = handles.identities.flatMap((i) => i.erasureKeys).filter((key) => !hers.includes(key));
        const read = (n: number, over: object) => erasure(MASKER_PATHS.erasureOthers, { workspace: WORKSPACE, operation: reading, part: n, roots: [], texts: [], keys: [], ...over });
        assert.deepEqual([await read(0, { roots: ingest.roots, texts }), await read(1, { keys: others })], [[200, { held: 0 }], [200, { held: 1 }]]);
        assert.deepEqual(await erasure(MASKER_PATHS.erasureRewrite, { workspace: WORKSPACE, roots: ingest.roots, erasureKeys: hers, names: 1, others: [], unkeyed: false, texts: [],
            staged: { operation: reading, parts: 1 } }), [200, rewrote], 'rewritten beside what its reading found');
        assert.deepEqual([rewrote.texts[1]!.vocabulary, rewrote.texts[1]!.uncountedEntries], [page.vocabulary, page.uncountedEntries], 'the masked page\'s vocabulary, as its masking answered it');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureRewrite, { workspace: WORKSPACE, roots: ingest.roots, erasureKeys: hers, names: 1, others: [], unkeyed: false, texts: [alone('a'.repeat(MAX_CONTENT_UNITS + 1))],
            staged: null }), [MASKER_REFUSAL_STATUS, { refusal: 'content_too_long' }]);
        assert.deepEqual(await erasure(MASKER_PATHS.erasureRewrite, { workspace: WORKSPACE, roots: ingest.roots, erasureKeys: [], names: 1, others: [], unkeyed: false, texts, staged: null }), [400, ''],
            'no key of hers is no call');
        // The page's write sealed again without her and her amount, under the epoch it is under, the current one.
        const her = page.identities.find((i) => i.type === 'PERSON')!.id;
        const reseal = {
            workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: page.namespace, currentEpoch: 0, from: ingest.epochKeys, to: ingest.epochKeys,
            dictionary: page.dictionary, identities: [her], tier3Tags: [page.tier3Tags[0]!.tag], again: [],
        };
        const [resealStatus, resealed] = await erasure(MASKER_PATHS.erasureReseal, reseal);
        assert.equal(resealStatus, 200, JSON.stringify(resealed));
        assert.ok(isErasureResealAnswer(resealed));
        const epochKey = h.server.custody.openEpochKey(WORKSPACE, SPACE, { ...ingest.epochKeys[0]!, blob: decodeBase64url(ingest.epochKeys[0]!.blob) as Uint8Array }, 'decrypt');
        const without = openFamilyDictionary(epochKey, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: page.namespace }, resealed.dictionary.map((p) => decodeBase64url(p) as Uint8Array));
        assert.deepEqual([without.forms.map((f) => f.id).sort(), without.tier3], [page.identities.map((i) => i.id).filter((id) => id !== her).sort(), []]);
        assert.deepEqual([without.shape.names.some((n) => n.id === her), without.shape.rooms], [false, [{ type: 'PERSON', stands: 1 }]], 'her entry a room, with no id');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureReseal, { ...reseal, currentEpoch: 1 }), [MASKER_REFUSAL_STATUS, { refusal: 'epoch_not_current' }]);
        assert.deepEqual(await erasure(MASKER_PATHS.erasureReseal, { ...reseal, values: [] }), [400, ''], 'a member the call does not name');
        const { again: _again, ...without_again } = reseal;
        assert.deepEqual(await erasure(MASKER_PATHS.erasureReseal, without_again), [400, ''], 'the values given again, a member every call names');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureReseal, { ...reseal, again: [`[AMOUNT_${'0'.repeat(16)}_1]`] }), [400, ''], 'a value given again of another write');
        // @lesson -- red with a forgetting that leaves her workspace's books (server.ts, erasure_forget, books.forget): what a reading of her project holds, the
        // texts it is to rewrite among it, stays in the masker's memory past her erasure. Its rewrite is then refused, and begun again by its core.
        const forgotten = randomUUID();
        assert.deepEqual(await erasure(MASKER_PATHS.erasureOthers, { workspace: WORKSPACE, operation: forgotten, part: 0, roots: ingest.roots, texts, keys: [] }), [200, { held: 0 }]);
        const [forgot, ended] = await erasure(MASKER_PATHS.erasureForget, { workspace: WORKSPACE });
        assert.equal(forgot, 200);
        assert.ok(isErasureForgetAnswer(ended));
        assert.deepEqual(ended, { sessions: 1 });
        assert.deepEqual(await erasure(MASKER_PATHS.erasureRewrite, { workspace: WORKSPACE, roots: ingest.roots, erasureKeys: hers, names: 1, others: [], unkeyed: false, texts: [],
            staged: { operation: forgotten, parts: 0 } }), [MASKER_REFUSAL_STATUS, { refusal: 'step_parts_missing' }], 'its books gone with her sessions');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureForget, { workspace: WORKSPACE }), [200, { sessions: 0 }], 'none left');
        assert.deepEqual(await erasure(MASKER_PATHS.erasureForget, { workspace: WORKSPACE, space: SPACE }), [400, ''], 'a member the call does not name');
        const lines = eventsOf(h, 'masker_call_answered').filter((l) => String(l.call).startsWith('erasure_'));
        assert.deepEqual(lines.map((l) => [l.call, l.status, l.refusal, l['logging.googleapis.com/trace']]), [
            ['erasure_handles', 200, undefined, TRACE], ['erasure_handles', 422, 'material_unauthentic', TRACE], ['erasure_handles', 400, undefined, TRACE],
            ['erasure_keep_part', 200, undefined, TRACE], ['erasure_keep_part', 200, undefined, TRACE], ['erasure_keep', 200, undefined, TRACE], ['erasure_handles', 200, undefined, TRACE],
            ['erasure_keep_part', 200, undefined, TRACE], ['erasure_keep', 200, undefined, TRACE], ['erasure_keep', 422, 'step_parts_missing', TRACE], ['erasure_keep_part', 400, undefined, TRACE],
            ['erasure_rewrite', 200, undefined, TRACE], ['erasure_others', 200, undefined, TRACE], ['erasure_others', 200, undefined, TRACE], ['erasure_rewrite', 200, undefined, TRACE],
            ['erasure_rewrite', 422, 'content_too_long', TRACE], ['erasure_rewrite', 400, undefined, TRACE],
            ['erasure_reseal', 200, undefined, TRACE], ['erasure_reseal', 422, 'epoch_not_current', TRACE], ['erasure_reseal', 400, undefined, TRACE],
            ['erasure_reseal', 400, undefined, TRACE], ['erasure_reseal', 400, undefined, TRACE],
            ['erasure_others', 200, undefined, TRACE], ['erasure_forget', 200, undefined, TRACE], ['erasure_rewrite', 422, 'step_parts_missing', TRACE],
            ['erasure_forget', 200, undefined, TRACE], ['erasure_forget', 400, undefined, TRACE],
        ]);
        const keys = [...handles.identities.flatMap((i) => [...i.erasureKeys, ...i.pieceKeys]), ...rewrote.texts.flatMap((t) => t.pieceKeys)];
        assert.deepEqual([lines[0]!.identities, lines[0]!.erasureKeys, lines[0]!.pieceKeys], [3, 3 * NAME_ERASURE_KEYS, handles.identities.flatMap((i) => i.pieceKeys).length]);
        assert.deepEqual([3, 4, 7].map((at) => [lines[at]!.parts, lines[at]!.identities, lines[at]!.kept]), [[0, undefined, undefined], [1, undefined, undefined], [0, undefined, undefined]],
            'a keeping\'s part, how many of its parts are held alone');
        assert.deepEqual([lines[5]!.identities, lines[5]!.kept, lines[5]!.erasureKeys, lines[8]!.identities, lines[8]!.kept], [3, 3, undefined, 3, 0],
            'a keeping\'s last call, its identities and those it kept alone');
        assert.deepEqual([lines[12]!.parts, lines[13]!.parts, lines[12]!.erasureKeys, lines[13]!.texts], [0, 1, undefined, undefined], 'a reading\'s part, how many of its parts are held alone');
        for (const at of [11, 14]) {
            const { severity: _s, message: _m, timestamp: _t, 'logging.googleapis.com/trace': _r, durationMs: _d, budgetMs: _b, ...line } = lines[at]!;
            assert.deepEqual(line, { call: 'erasure_rewrite', status: 200, texts: 2, erasureKeys: NAME_ERASURE_KEYS, redacted: 1, pieceKeys: MOST_PIECES },
                'her name\'s erasure keys and pieces\' keys as her handles\' line counts them, and no count of what the texts keep in clear');
        }
        assert.deepEqual([lines[17]!.identities, lines[17]!.forms, lines[17]!.tier3, lines[17]!.pieces], [1, 1, 1, resealed.dictionary.length]);
        assert.deepEqual([lines[23]!.sessions, lines[25]!.sessions], [1, 0]);
        assert.equal(h.server.refusals().total, 0, 'every count a field the line declares');
        const words = ['Avery', 'Quill', 'Harbor', 'Velmora', 'Brannoc', 'Velt', 'witnessed', '1,250.75', page.namespace, WORKSPACE, session.id, ...identities.map((i) => i.id), ...keys,
            ...resealed.dictionary, ...kept.identities.map((i) => i.sealed)];
        assert.deepEqual(words.filter((word) => h.raw().toLowerCase().includes(word.toLowerCase())), [], 'no name, word, id, key, workspace or session on a line');
        assert.ok(words.filter((word) => `${JSON.stringify(handles)}${JSON.stringify(rewrote)}${content}`.includes(word)).length > 10, 'the positive control: the scan finds them where they stand');
    }, { double: { names } });
});

/** A wait on a condition with a deadline, a live server's turns: no clock is read by what it waits for. */
async function waitFor(condition: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 20_000; i++) {
        if (condition()) return;
        await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(`never: ${what}`);
}

test('a client gone during its call: the model told, a line that says so, and no answer written', async () => {
    await withServer(async (h) => {
        const socket = await new Promise<ReturnType<typeof connect>>((resolve, reject) => {
            const s = connect({ host: '127.0.0.1', port: h.server.port, servername: SERVICE_IDENTITY.masker, ca: h.pki.authority.certificate, cert: h.pki.core.certificate, key: keyPem(h.pki.core) }, () => {
                const body = h.body();
                s.write(`POST ${MASKER_PATHS.ingestMask} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
                resolve(s);
            });
            s.on('error', reject);
        });
        await waitFor(() => h.ner.calls.length === 1, 'the model is asked');
        socket.destroy();
        await waitFor(() => eventsOf(h, 'masker_call_unanswered').length === 1, 'the line of a call unanswered');
        assert.equal(eventsOf(h, 'masker_call_unanswered')[0]!.call, 'ingest_mask');
        assert.deepEqual(eventsOf(h, 'masker_call_answered'), []);
    }, { double: { fail: 'hang' } });
});

test('@lesson the lines: the trace id from the core\'s header on the lines of the request, one out of its grammar refused and counted; no content, a key, a wrap, F or a tag on any, with its positive control', async () => {
    const CANARY = 'Zebulon Quixtar';
    await withServer(async (h) => {
        const content = `${CANARY} wrote a line to ${CITY} and paid $4,711.13 at ${ORGANIZATION}.`;
        const honest = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: MEMORY_ID, content } }), headers: { [TRACE_HEADER]: TRACE } });
        assert.ok(!honest.refused && honest.status === 200);
        const answer = JSON.parse(honest.body) as IngestMaskAnswer;
        const line = eventsOf(h, 'masker_call_answered').at(-1)!;
        assert.equal(line['logging.googleapis.com/trace'], TRACE);
        assert.deepEqual({ identities: line.identities, tier3: line.tier3, forms: line.forms, pieces: line.pieces, proposed: line.proposed, known: line.known, redactedLarge: line.redactedLarge },
            { identities: answer.identities.length, tier3: 1, forms: answer.identities.length, pieces: 2, proposed: answer.identities.length, known: 0, redactedLarge: 0 });
        assert.equal(line.severity, 'INFO');
        assert.deepEqual(line.timestamp, { seconds: NOW_S, nanos: 0 }, 'its time the injected clock\'s');
        assert.equal(h.server.refusals().total, 0, 'a lawful line refuses nothing');
        // A value out of the grammar, the canary among it: refused and counted, written nowhere; the line stands without it.
        const wrong = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), headers: { [TRACE_HEADER]: `${CANARY} ${'f'.repeat(32)}` } });
        assert.ok(!wrong.refused && wrong.status === 200);
        const refusedLine = eventsOf(h, 'masker_call_answered').at(-1)!;
        assert.equal(refusedLine['logging.googleapis.com/trace'], undefined);
        assert.equal(refusedLine.refused, 1);
        assert.deepEqual([...h.server.refusals().byPath], [['masker_call_answered.trace', 1]]);
        // None at all: a line of no request's trace, nothing refused.
        const none = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!none.refused && none.status === 200);
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!['logging.googleapis.com/trace'], undefined);
        assert.equal(h.server.refusals().total, 1);
        // A refusal too: its code, and nothing else of the request.
        await h.call({ path: MASKER_PATHS.ingestMask, body: h.body({ payload: { memoryId: 'not hex', content: CANARY } }), headers: { [TRACE_HEADER]: TRACE } });
        assert.equal(eventsOf(h, 'masker_call_answered').at(-1)!.refusal, 'payload_invalid');
        const scan = (text: string) => [CANARY, CANARY.split(' ')[0]!, CANARY.split(' ')[1]!, '4,711.13', CITY, ORGANIZATION.split(' ')[0]!, 'paid', answer.namespace, answer.fingerprint, answer.masked, answer.anchors[0]!, answer.dictionary[0]!, answer.values[0]!.blob, BEARER_DIGEST, IDEMPOTENCY_KEY, MEMORY_ID]
            .filter((secret) => text.toLowerCase().includes(secret.toLowerCase()));
        assert.deepEqual(scan(h.raw()), [], 'not one word of them on a line');
        // The positive control: the same scan on the answer, which holds what is left visible and what is sealed.
        assert.ok(scan(`${honest.body}${h.body()}`).length >= 5, `the scan finds them where they stand: ${scan(honest.body)}`);
        // And what a line holds is a closed table's: nothing a caller wrote.
        for (const entry of h.lines()) assert.ok(['masker_started', 'masker_call_answered', 'masker_call_unanswered'].includes(entry.message as string), String(entry.message));
    });
});

test('@lesson the certificates are checked again on the schedule: while they stand, the calls go on; past their validity, a closed line, no call taken, the listener closed', async () => {
    const material = testMaterial(mintTestAnchor());
    await withServer(async (h) => {
        assert.deepEqual(h.scheduler.periods(), [SWEEP_EVERY_MS, SESSION_SWEEP_EVERY_MS, CERTIFICATE_CHECK_EVERY_MS], 'the keys\' sweep, the sessions\', then the check, each every minute');
        assert.equal(SESSION_SWEEP_EVERY_MS, 60_000);
        assert.equal(CERTIFICATE_CHECK_EVERY_MS, 60_000);
        h.scheduler.run();
        assert.deepEqual(eventsOf(h, 'masker_certificates_failed'), [], 'the permission: a valid certificate fails nothing');
        const before = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!before.refused && before.status === 200, 'and the calls go on');
        // Past the 90 days of the ingress key's certificate, in the suite's clock.
        const kept = new https.Agent({ keepAlive: true, maxSockets: 1 });
        const alive = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), agent: kept });
        assert.ok(!alive.refused && alive.status === 200, 'a connection kept');
        h.clock.advance((90 * DAY_S + 1) * 1000);
        h.scheduler.run();
        const failed = eventsOf(h, 'masker_certificates_failed');
        assert.equal(failed.length, 1);
        assert.equal(failed[0]!.severity, 'ALERT');
        assert.deepEqual([failed[0]!.use, failed[0]!.reason], ['ingress-p256', 'anchor_expired']);
        assert.match(String(failed[0]!.kid), /^[A-Za-z0-9_-]{43}$/);
        const after = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body(), agent: kept });
        if (!after.refused) assert.deepEqual([after.status, after.body], [503, ''], 'the connection it had kept: no call taken');
        kept.destroy();
        const fresh = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(fresh.refused, 'a new connection: the listener is closed');
        assert.equal(await h.server.stopped, 'certificates_failed');
        assert.equal(eventsOf(h, 'masker_stopped').at(-1)!.why, 'certificates_failed');
        assert.equal(h.scheduler.live(), 0, 'its timers cancelled');
    }, { material });
});

test('the keys\' sweep on the injected scheduler, every minute: an entry past its TTL leaves memory with no request, its counts on a line', async () => {
    await withServer(async (h) => {
        assert.ok(h.scheduler.periods().includes(SWEEP_EVERY_MS), `the schedule: ${h.scheduler.periods()}`);
        const answer = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!answer.refused && answer.status === 200);
        h.scheduler.run();
        assert.deepEqual(eventsOf(h, 'masker_keys_swept').at(-1)!.dropped, 0, 'still in its TTL');
        h.clock.advance(CACHE_TTL_MS);
        h.scheduler.run();
        const swept = eventsOf(h, 'masker_keys_swept').at(-1)!;
        assert.equal(swept.dropped, 2, 'the root and the epoch key');
        assert.ok((swept.opened as number) >= 2);
        h.scheduler.run();
        assert.equal(eventsOf(h, 'masker_keys_swept').at(-1)!.dropped, 0, 'nothing left');
    });
});

test('the real timers do not hold the process: the scheduler\'s is unref\'d, and a cancelled one is gone', () => {
    const timer = SYSTEM_SCHEDULER.repeat(3_600_000, () => {});
    try {
        assert.equal(timer.holdsTheProcess(), false);
    } finally {
        timer.cancel();
    }
});

test('the zone: refused in any other than UTC, as the core\'s server is; no listener made, no key loaded', async () => {
    const material = testMaterial(mintTestAnchor());
    let loaded = 0;
    const store = { load: () => { loaded += 1; return storeOf(material.text).load(); } };
    const start = (zone: string) => startMaskerServer({ store, anchor: material.anchor.spec, clock: manualClock(), scheduler: manualScheduler(), ner: nerDouble(), judge: judgeDouble(), chat: chatDouble(), tls: listenerTls(testPki()), sink: { write: () => undefined }, port: 0, zone: () => zone });
    await assert.rejects(() => start('Europe/Rome'), ProcessZoneRefused);
    assert.equal(loaded, 0);
    const running = await start('Etc/UTC');
    assert.equal(loaded, 1, 'the control: UTC starts');
    await running.close();
});

test('the judge the server is handed is the one it holds, and the channel\'s masking asks it nothing', async () => {
    const judge = judgeDouble();
    await withServer(async (h) => {
        assert.equal(h.server.judge, judge);
        const masked = await h.call({ path: MASKER_PATHS.ingestMask, body: h.body() });
        assert.ok(!masked.refused);
        assert.equal(masked.status, 200, masked.body);
        assert.deepEqual([h.ner.calls.length, judge.calls], [1, []]);
    }, { server: { judge } });
});

test('a start refused: the uncertified key by its use, kid and reason; a store past its grammar by its code; nothing listens', async () => {
    const anchor = mintTestAnchor();
    const expired = testMaterial(anchor, { terms: (key) => (key.state === 'in_service' ? { nbf: NOW_S - 100 * DAY_S, exp: NOW_S - DAY_S } : null) });
    const base = { anchor: anchor.spec, clock: manualClock(), scheduler: manualScheduler(), ner: nerDouble(), judge: judgeDouble(), chat: chatDouble(), tls: listenerTls(testPki()), sink: { write: () => undefined }, port: 0 };
    await assert.rejects(() => startMaskerServer({ ...base, store: storeOf(expired.text) }), (error: unknown) => error instanceof MaskerKeyUncertified && error.use === 'ingress-p256' && error.reason === 'anchor_expired' && error.kid === expired.document.keys['ingress-p256'][0]!.kid);
    await assert.rejects(() => startMaskerServer({ ...base, store: storeOf('{}') }), (error: unknown) => error instanceof SecretsRefused && error.code === 'secrets_malformed');
    // The key without its anchor: a certificate signed by a root that the anchor given does not pin vouches for nothing.
    await assert.rejects(() => startMaskerServer({ ...base, store: storeOf(testMaterial(mintTestAnchor()).text) }), (error: unknown) => error instanceof MaskerKeyUncertified && error.reason === 'anchor_root_unknown');
    assert.equal((base.scheduler as ManualScheduler).live(), 0, 'no timer left behind');
});

test('@lesson a start whose listener fails cancels every schedule it made: the keys\' sweep, the sessions\', the certificates\' check', async () => {
    const material = testMaterial(mintTestAnchor());
    const taken = createTcpServer();
    await new Promise<void>((resolve) => { taken.listen(0, '127.0.0.1', resolve); });
    const port = (taken.address() as { port: number }).port;
    const scheduler = manualScheduler();
    try {
        await assert.rejects(() => startMaskerServer({ store: storeOf(material.text), anchor: material.anchor.spec, clock: manualClock(), scheduler, ner: nerDouble(), judge: judgeDouble(), chat: chatDouble(),
            tls: listenerTls(testPki()), sink: { write: () => undefined }, port }));
        assert.equal(scheduler.live(), 0, 'no timer left behind');
    } finally {
        await new Promise<void>((resolve) => { taken.close(() => resolve()); });
    }
});
