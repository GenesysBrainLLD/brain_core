// The contract of derived.mask between the core and the masker, on the real path: a write ingested through the sealed route and committed by
// the worker -- its page taken into its version's passages by the first stage of the ingest by document --, its passage, its namespace,
// its dictionary's pieces and the wraps in service read from the scratch database as the core keeps them; then derived.mask over the core's
// own channel to the masker's real server on mTLS. What the masker answers the channel hands on in the wire's shape, the derived text masked
// as its source was, and the derived write opening under the Space's key; material of another scope is the masker's refusal, the channel's
// MaskerRefused. The version's later stages call it through the same channel for its brief and its records before this test's own call.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED, parseTags } from '../../packages/gbtag/src/index.ts';
import type { DerivedMaskRequest, WireWrap } from '../../packages/masker-wire/src/index.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_BRIEF, STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { MaskerRefused } from '../../services/core/src/masker/channel.ts';
import { erasePerson } from '../../services/core/src/repositories/storeErasure.ts';
import { openFamilyDictionary } from '../../services/masker/src/codec/gbc1.ts';
import { entryOf } from '../../services/masker/src/tags/vocabulary.ts';
import { PROJECT, SPACE, sealedWorld } from './testing/world.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { UNSET_PROFILE } from '../../packages/masker-wire/src/index.ts';

const WAITS = { timeout: 60_000 };
const DOUBLE = {
    names: [{ surface: 'Orsolya Thrennick', category: 'person' as const }, { surface: 'Kelderwick Holdings', category: 'organization' as const }, { surface: 'Petronel Vass', category: 'person' as const }],
};
const CONTENT = 'Met Orsolya Thrennick at the depot. She paid $3,210.00 to Kelderwick Holdings.';
const DERIVED = 'Orsolya Thrennick approved $3,210.00 for Kelderwick Holdings; Petronel Vass countersigned.';

type WrapRow = { readonly purpose: number; readonly cluster_id: string | null; readonly counter: number; readonly key_id: string; readonly ciphertext: Buffer };
const wireOf = (row: WrapRow): WireWrap => ({ purpose: row.purpose as WireWrap['purpose'], space: row.cluster_id, counter: row.counter, kid: row.key_id, blob: row.ciphertext.toString('base64url') });
const tagsOf = (text: string) => parseTags(text).map((t) => text.slice(t.start, t.end));

test('@lesson the contract core <-> masker: a write the real path committed, read as the core keeps it, and derived.mask over the core\'s channel masks a text derived from it as its source was; its write opens under the Space\'s key; another scope\'s key is the masker\'s refusal', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    // The masked page the extraction read: the masker's answer to the route, as the core holds it until its job ends.
    let page = '';
    world.hooks.onMasked = async (answer) => { page = answer.masked; };
    const session = await world.signIn();
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));

    // What the core keeps of the write: its family and namespace, its dictionary's pieces in their order, the wraps in service; and the page.
    // The page's write, the one its passages name: the brief's and the records' derived writes have namespaces of their own.
    const sql = world.h.scratch.sql;
    const [family] = await sql<Array<{ memory_id: string; ns: string }>>`SELECT DISTINCT memory_id, ns FROM core.family_tier3_dictionaries
        WHERE project_id = ${PROJECT} AND ns IN (SELECT tier3_ns FROM core.passages WHERE project_id = ${PROJECT})`;
    const row = { memory_id: family!.memory_id, content: page, tier3_ns: family!.ns };
    assert.ok(page.includes('[PERSON_') && !page.includes('Orsolya'), page);
    const stored = await sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.passages`;
    assert.deepEqual(stored.map((p) => p.tier3_ns), [row.tier3_ns], 'the passage names the write\'s dictionary');
    const pieces = await sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${row.tier3_ns} ORDER BY piece`;
    const [cluster] = await sql<Array<{ current_epoch: number }>>`SELECT current_epoch FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const wraps = await sql<WrapRow[]>`SELECT purpose, cluster_id, counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose IN (1, 2)`;
    const epoch = cluster!.current_epoch;
    const roots = wraps.filter((w) => w.purpose === 1).map(wireOf);
    const epochKeys = wraps.filter((w) => w.purpose === 2 && w.cluster_id === SPACE && w.counter === epoch).map(wireOf);
    assert.equal(pieces.length, 2, 'the forms, then the values');
    const person = tagsOf(row.content).find((tag) => tag.startsWith('[PERSON_')) as string;
    const holdings = tagsOf(row.content).find((tag) => tag.startsWith('[ORGANIZATION_')) as string;

    // The page's entries as its first stage stored them, the MAC of its text as a source; the version's stages sent them too, or none committed.
    const [unit] = await sql<Array<{ entries: string[] }>>`SELECT entries FROM core.vocabulary_units WHERE project_id = ${PROJECT} AND page = 1`;
    assert.ok((unit?.entries.length ?? 0) > 0, 'the page\'s entries, stored');
    const request: DerivedMaskRequest = {
        workspace: PROJECT, space: SPACE, currentEpoch: epoch, family: row.memory_id, roots, epochKeys, sourceKeys: epochKeys, knownIdentities: [], vetoes: { pairs: [], past: false },
        registryGeneration: 3, profile: UNSET_PROFILE, call: 'extract.records:1',
        // The context, the page's first sentence: the masker's model reads it before the derived texts, and it decides nothing.
        source: { texts: [row.content], writes: [{ memoryId: row.memory_id, namespace: row.tier3_ns, space: SPACE, dictionary: pieces.map((p) => p.ciphertext.toString('base64url')) }],
            context: row.content.slice(0, row.content.indexOf('.') + 1), macs: [unit!.entries], macOf: [0] },
        derived: [{ text: DERIVED }, { identifiers: ['KelderwickHoldingsTerms', 'payment_terms'] }],
    };
    const signal = new AbortController().signal;
    const derived = world.calls.derived;
    const answer = await world.channel.derivedMask(request, signal);
    assert.equal(world.calls.derived, derived + 1);

    // The derived text: the names the source tagged under their tags, the amount and the new name under the derived write's own.
    const masked = (answer.derived[0] as { masked: string }).masked;
    const tags = tagsOf(masked);
    assert.deepEqual([tags[0], tags[2]], [person, holdings], masked);
    assert.equal(tags[1], `[AMOUNT_${answer.namespace}_1]`);
    assert.ok(tags[3]?.startsWith('[PERSON_') && tags[3] !== person, masked);
    for (const word of ['Orsolya', 'Thrennick', '3,210', 'Kelderwick', 'Petronel', 'Vass']) assert.ok(!masked.includes(word), `${word} in clear`);
    assert.deepEqual((answer.derived[1] as { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean; readonly holdsClear: boolean }> }).identifiers,
        [{ holdsMasked: true, holdsClear: false }, { holdsMasked: false, holdsClear: false }]);
    assert.deepEqual(answer.derived.map((d) => [d.erasureKeys, d.pieceKeys]), [[[], []], [[], []]], 'no name of the source in clear, no key');
    assert.deepEqual(answer.tier3Tags, [{ tag: `[AMOUNT_${answer.namespace}_1]`, personal: false }]);
    assert.notEqual(answer.namespace, row.tier3_ns);
    assert.deepEqual(answer.provenance, { call: 'extract.records:1', sources: [{ memoryId: row.memory_id, namespace: row.tier3_ns }] });
    assert.equal((JSON.parse(answer.maskedBy) as { readonly registryGeneration: number | null }).registryGeneration, 3, 'the registry\'s generation the call names, stamped');

    // The derived write opens under the Space's key, as the core will store it: under its family and its own namespace.
    const wrap = world.epochWrap();
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, { purpose: 2, space: SPACE, counter: wrap.counter, kid: wrap.kid, blob: wrap.blob }, 'decrypt');
    const opened = openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: row.memory_id, namespace: answer.namespace }, answer.dictionary.map((p) => new Uint8Array(Buffer.from(p, 'base64url'))));
    assert.deepEqual(opened.tier3, [{ type: 'AMOUNT', counter: 1, value: '$3,210.00' }]);
    assert.ok(opened.forms.some((f) => f.form === 'Petronel Vass') && opened.forms.some((f) => f.form === 'Orsolya Thrennick'));

    // Material of another scope: a key of a Space no source write is in, the masker's refusal, which the channel hands on as its error.
    const stray = { ...(epochKeys[0] as WireWrap), space: 'another' };
    await assert.rejects(world.channel.derivedMask({ ...request, sourceKeys: [...epochKeys, stray] }, signal),
        (error: unknown) => error instanceof MaskerRefused && error.refusal === 'material_scope_mismatch');
    assert.equal(world.calls.derived, derived + 2);
});

// @lesson -- red with the erasure taking the unit of every text it rewrites (services/core/src/repositories/storeErasure.ts): the page
// it rewrote by her tag alone had no entries left as its MAC, and the masker refused it as a source, source_unauthentic.
test('@lesson after an erasure by her tag, the page it rewrote is still a source the masker authenticates: its unit keeps the entries of every phrase the page holds, her id out', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    const sql = world.h.scratch.sql;
    const [before] = await sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE project_id = ${PROJECT}`;
    const person = tagsOf(before!.text).find((tag) => tag.startsWith('[PERSON_')) as string;
    await erasePerson(world.h.scratch.db, { projectId: PROJECT, tags: [person], erasureKeys: [], pieceKeys: [] },
        async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); });
    const [passage] = await sql<Array<{ text: string; tier3_ns: string }>>`SELECT text, tier3_ns FROM core.passages WHERE project_id = ${PROJECT}`;
    assert.ok(passage!.text.includes(REDACTED) && !passage!.text.includes(person), `the control: her tag rewritten, ${passage!.text}`);
    const units = await sql<Array<{ entries: string[]; ids: string[] }>>`SELECT entries, ids FROM core.vocabulary_units WHERE project_id = ${PROJECT} AND page = 1`;

    // The page as a later stage sends it: its text as the erasure left it, its write's material, its unit's entries as its MAC.
    const [family] = await sql<Array<{ memory_id: string }>>`SELECT DISTINCT memory_id FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${passage!.tier3_ns}`;
    const pieces = await sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${passage!.tier3_ns} ORDER BY piece`;
    const [cluster] = await sql<Array<{ current_epoch: number }>>`SELECT current_epoch FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const wraps = await sql<WrapRow[]>`SELECT purpose, cluster_id, counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose IN (1, 2)`;
    const epochKeys = wraps.filter((w) => w.purpose === 2 && w.cluster_id === SPACE && w.counter === cluster!.current_epoch).map(wireOf);
    const request: DerivedMaskRequest = {
        workspace: PROJECT, space: SPACE, currentEpoch: cluster!.current_epoch, family: family!.memory_id, roots: wraps.filter((w) => w.purpose === 1).map(wireOf), epochKeys,
        sourceKeys: epochKeys, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 3, profile: UNSET_PROFILE, call: 'extract.records:1',
        source: { texts: [passage!.text], writes: [{ memoryId: family!.memory_id, namespace: passage!.tier3_ns, space: SPACE, dictionary: pieces.map((p) => p.ciphertext.toString('base64url')) }],
            macs: [units[0]?.entries ?? []], macOf: [0] },
        derived: [{ text: 'TEST The depot kept a note of the meeting.' }],
    };
    const answer = await world.channel.derivedMask(request, new AbortController().signal);
    assert.equal(answer.derived.length, 1, 'the page authenticated, the derived text masked');
    assert.equal(units.length, 1, 'the page keeps its unit');
    assert.ok(!units[0]!.ids.includes(person.slice('[PERSON_'.length, -1)), `her id out of it: ${JSON.stringify(units[0]!.ids)}`);
});

// @lesson -- red with a long word's entry dropped at the ingest (ingestMask.ts) or at the brief's derived write (derivedMask.ts,
// keptEntries): the version's next stage is refused its own page or brief as a source; red with the words past the phrase's bound left
// unread (derivedMask.ts, authenticated): a page the core lengthened by a long word passes.
test('@lesson a page\'s long word, on the real path, is vouched for by its entry at every stage: its page\'s unit and its brief\'s hold the entry apart, counted by none, every stage committed; the page with a long word more is refused', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const long = 'thrennvale'.repeat(28);
    const session = await world.signIn();
    assert.equal((await world.ingest(session, `Met Orsolya Thrennick at the depot. The ledger code is ${long}.`)).status, 202);
    // The brief copies the page's long word; the records are the suites' own (testing/worker.ts).
    const transport = providerDouble((sent: Attempt) => (sent.caller.startsWith(BRIEF_CALLER) ? { text: JSON.stringify({ ...STAGE_BRIEF, summary: `The ledger code is ${long}.` }) }
        : sent.caller.startsWith(RECORDS_CALLER) ? { text: JSON.stringify({ records: [STAGE_RECORD], passages: [] }) } : stageAnswer(sent.caller)));
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.deepEqual((await worker.settled()).map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], 'every stage committed, each source vouched for');
    const sql = world.h.scratch.sql;
    const entry = entryOf(world.rootKeys(), long);
    const units = await sql<Array<{ page: number; entries: string[]; uncounted: string[] }>>`SELECT page, entries, uncounted FROM core.vocabulary_units
        WHERE project_id = ${PROJECT} AND document_id IS NOT NULL ORDER BY page`;
    assert.deepEqual(units.map((u) => [u.page, u.uncounted, u.entries.includes(entry)]), [[0, [entry], false], [1, [entry], false]], 'the brief\'s unit and the page\'s: the entry apart');
    const [{ n }] = await sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.vocabulary_counts WHERE project_id = ${PROJECT} AND value = ${entry}`;
    assert.equal(n, 0, 'counted by none: the summary a question carries is what it was');

    // The page as a later stage sends it, its unit's entries counted and not as its MAC: answered; with a long word the core added, refused.
    const [passage] = await sql<Array<{ text: string; tier3_ns: string }>>`SELECT text, tier3_ns FROM core.passages WHERE project_id = ${PROJECT}`;
    const [family] = await sql<Array<{ memory_id: string }>>`SELECT DISTINCT memory_id FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${passage!.tier3_ns}`;
    const pieces = await sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${passage!.tier3_ns} ORDER BY piece`;
    const [cluster] = await sql<Array<{ current_epoch: number }>>`SELECT current_epoch FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const wraps = await sql<WrapRow[]>`SELECT purpose, cluster_id, counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose IN (1, 2)`;
    const epochKeys = wraps.filter((w) => w.purpose === 2 && w.cluster_id === SPACE && w.counter === cluster!.current_epoch).map(wireOf);
    const page = units.find((u) => u.page === 1)!;
    const asked = (text: string): DerivedMaskRequest => ({
        workspace: PROJECT, space: SPACE, currentEpoch: cluster!.current_epoch, family: family!.memory_id, roots: wraps.filter((w) => w.purpose === 1).map(wireOf), epochKeys,
        sourceKeys: epochKeys, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 3, profile: UNSET_PROFILE, call: 'extract.records:1',
        source: { texts: [text], writes: [{ memoryId: family!.memory_id, namespace: passage!.tier3_ns, space: SPACE, dictionary: pieces.map((p) => p.ciphertext.toString('base64url')) }],
            macs: [[...page.entries, ...page.uncounted]], macOf: [0] },
        derived: [{ text: 'TEST The depot kept a note.' }],
    });
    const signal = new AbortController().signal;
    assert.ok(passage!.text.includes(long), 'the control: the passage holds the word');
    assert.equal((await world.channel.derivedMask(asked(passage!.text), signal)).derived.length, 1, 'the page as stored, answered');
    await assert.rejects(world.channel.derivedMask(asked(`${passage!.text} ${'velt'.repeat(70)}`), signal),
        (error: unknown) => error instanceof MaskerRefused && error.refusal === 'source_unauthentic', 'a long word added');
});
