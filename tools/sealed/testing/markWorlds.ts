// Two worlds that differ only in the name a search marks -- the organization their pages name, of other lengths -- and in what the model
// shown it writes of it: whole, as a possessive, with a legal form, inside a longer name, by its initials, in lower case, a word of it alone
// and inflected, its letters dotted, inside an address; or in how its release cannot answer. The direct answer's completion and the agent's
// last answer each show it to the release's destination, a double, at the sealed door and at the edge; what the core reads of each world is
// the phase the two worlds' instrument reads (twoWorlds.ts). Every name here is invented.

import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Attempt, Outcome } from '../../../packages/model-client/src/testing/transport.ts';
import { MASKER_PATHS } from '../../../packages/masker-wire/src/index.ts';
import { CLEAR_WIDTH } from '../../../packages/seal/src/index.ts';
import { answerWritten, directWritten, releaseWritten, valuesWritten } from '../../../packages/masker-wire/src/testing/steps.ts';
import type { NerPort } from '../../../services/masker/src/ner/port.ts';
import { releaseDouble } from '../../../services/masker/src/model/testing/releaseDouble.ts';
import { releaseNames } from '../../../services/core/src/repositories/testing/releaseSwitches.ts';
import { PROJECT as EDGE_PROJECT, SPACE as EDGE_SPACE, edgeWorld } from '../../edge/testing/world.ts';
import { phaseOf, seeded, surnameJudge, worldsEmbeddings, worldsRandom, worldsVector, worldsWorker, writtenPage, type Phase, type Reading } from './twoWorlds.ts';
import { PROJECT, SPACE, sealedWorld } from './world.ts';

export const MARK_WORLDS = Object.freeze([
    { org: 'Halvercombe Lettings', initials: 'HL' },
    { org: 'Quistgaard Tidewater Harbour Holdings', initials: 'QTHH' },
] as const);
/**
 * A world: the organization its page names and its search marks, its initials, and how its release cannot answer, where it cannot: its
 * model declining the direct answer's call and writing no JSON at the last answer, or not knowing at the first and failing at the last.
 */
export type MarkWorld = { readonly org: string; readonly initials: string; readonly fails?: 'declined' | 'not_known' };
/** Two worlds whose releases cannot answer, each its own way, their names of other lengths. */
export const FAILING_WORLDS = Object.freeze([
    { org: 'Brannoch Quay Freight Company', initials: 'BQFC', fails: 'declined' },
    { org: 'Ossory Mills', initials: 'OM', fails: 'not_known' },
] as const satisfies readonly MarkWorld[]);

const QUESTION = 'Who leased the Kelmarsh depot, and to whom?';
export const markPageOf = (m: MarkWorld): string => `${m.org} leased the Kelmarsh depot to Wendeline Okkerby in March 2025.`;
const namesOf = (m: MarkWorld) => [{ surface: m.org, category: 'organization' as const }, { surface: 'Wendeline Okkerby', category: 'person' as const }];
/** The mark as a client seals it, its name and the zeros to CLEAR_WIDTH; at the edge, the name alone. */
const sealedMark = (m: MarkWorld) => ({ clear: [m.org], pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify([m.org]), 'utf8')) });

/** What the release's model writes of the name it was shown, in every form, and of nothing else of the user's. */
export const releasedText = (m: MarkWorld): string => {
    const [first] = m.org.split(' ');
    const dotted = `${[...m.initials.toLowerCase()].join('.')}.`;
    return `${m.org} leased it; ${m.org}'s lease runs a year; ${m.initials} signed; the ${m.org} Group owns ${m.org} Limited; `
        + `${m.org.toLowerCase()} and the ${first}s agreed, ${first} too, ${dotted} as well; mail info@${m.org.toLowerCase().replaceAll(' ', '')}.com.`;
};

/** The release's destination of a world: each answer writes the name it was shown in every form, the direct answer's and the last answer's. */
const releaseOf = (m: MarkWorld) => releaseDouble((call) => {
    const direct = call.schema.name === 'search_answer';
    if (m.fails === 'declined') return direct ? { failed: 'refused' } : { answer: null, json: false };
    if (m.fails === 'not_known') return direct ? { answer: directWritten(`I do not know ${m.org}.`, [], 'unknown'), json: true } : { failed: 'unavailable' };
    return { answer: direct ? directWritten(releasedText(m), [1]) : releaseWritten(releasedText(m), [1]), json: true };
});

/**
 * What may differ, field by field, between two worlds' marked questions at each door, as the instrument names it (twoWorlds.ts, APART): a
 * tag's id, each world's values keying their own; a ciphertext or a signature, each world's sealed for it; an id, a key, a port or a second
 * the machine draws; a digest keyed from a value. Each of one length in both; every other byte the core reads is the same.
 */
export const MAY_DIFFER: Readonly<Record<'the sealed door' | 'the edge', readonly string[]>> = Object.freeze({
    'the sealed door': [
        'a tag\'s id', 'a parameter of tokens apart', 'a type\'s id', 'drawn audit_logs.id', 'drawn audit_logs.target_doc_path', 'drawn authentication_sessions.client_key_thumbprint',
        'drawn authentication_sessions.minted_key_thumbprint', 'drawn authentication_sessions.session_id', 'drawn clientKey.x', 'drawn clientKey.y', 'drawn client_key_jwk.x',
        'drawn client_key_jwk.y', 'drawn document_changes.type_ids', 'drawn document_changes.type_ids_ever', 'drawn headers.date', 'drawn headers.host',
        'drawn ingest_jobs.project_incarnation_id', 'drawn memories.type_id', 'drawn outcome.released',
        'drawn project.incarnation', 'drawn projects.incarnation_id', 'drawn record_types.type_id', 'drawn release_audits.id', 'drawn release_audits.project_incarnation_id',
        'drawn release_audits.released_to', 'drawn rendering.released', 'drawn replyKey.x', 'drawn replyKey.y', 'keyed documents.source_fingerprint',
        'keyed entity_identity.commitment', 'keyed entity_identity.entity_id', 'keyed entity_values.entity_id', 'keyed identity_keys.key', 'keyed identity_names.entity_id',
        'keyed identity_names.key', 'keyed identity_proposals.key', 'keyed ingest_jobs.request_fingerprint', 'keyed knownIdentities.id', 'keyed memories.source_fingerprint',
        'keyed question.summary', 'keyed vocabulary_counts.value', 'keyed vocabulary_units.ids', 'sealed body.continuation', 'sealed body.envelope', 'sealed body.head',
        'sealed body.piece', 'sealed body.proof',
        'sealed body.reply', 'sealed entity_values.ciphertext', 'sealed family_tier3_dictionaries.ciphertext', 'sealed headers.gb-envelope-proof',
        'sealed memory_ids.request_digest', 'sealed rendered.head', 'sealed rendered.piece', 'sealed reply.proof', 'sealed request.body', 'sealed request.continuation',
        'sealed writes.dictionary', 'sealed writings.pieces',
    ],
    'the edge': [
        'a tag\'s id', 'a parameter of tokens apart', 'a type\'s id', 'drawn audit_logs.id', 'drawn authentication_sessions.client_key_thumbprint', 'drawn authentication_sessions.minted_key_thumbprint',
        'drawn authentication_sessions.parent_session_id', 'drawn authentication_sessions.session_id', 'drawn client_key_jwk.x', 'drawn client_key_jwk.y',
        'drawn document_changes.type_ids', 'drawn document_changes.type_ids_ever', 'drawn headers.date',
        'drawn headers.host', 'drawn ingest_jobs.project_incarnation_id', 'drawn memories.type_id', 'drawn project.incarnation', 'drawn projects.incarnation_id',
        'drawn record_types.type_id', 'drawn release_audits.id', 'drawn release_audits.project_incarnation_id', 'drawn rendering.released',
        'keyed documents.source_fingerprint', 'keyed entity_identity.commitment',
        'keyed entity_identity.entity_id', 'keyed entity_values.entity_id', 'keyed identity_keys.key', 'keyed identity_names.entity_id', 'keyed identity_names.key',
        'keyed identity_proposals.key', 'keyed ingest_jobs.request_fingerprint', 'keyed knownIdentities.id', 'keyed memories.source_fingerprint', 'keyed vocabulary_counts.value',
        'keyed vocabulary_units.ids', 'sealed body.continuation', 'sealed body.released', 'sealed body.sealed', 'sealed body.ticket',
        'sealed entity_values.ciphertext', 'sealed family_tier3_dictionaries.ciphertext', 'sealed headers.gb-admission-ticket', 'sealed memory_ids.request_digest',
        'sealed request.continuation', 'sealed writes.dictionary', 'sealed writings.pieces',
    ],
});

/** Where the released answer stands, sealed, at each door: the reply's frame, its head and pieces; the released place sealed for the edge. */
export const RELEASED_AT: Readonly<Record<keyof typeof MAY_DIFFER, readonly string[]>> = Object.freeze({
    'the sealed door': ['sealed rendered.head', 'sealed rendered.piece'], 'the edge': ['sealed body.released'],
});

/** The chat model of a world: the agent asks for the marked name at its first step; the direct answer is the release's, never the chat model's. */
function chatScript(): (attempt: Attempt) => Outcome | undefined {
    return (attempt) => (attempt.purpose === 'answer' ? undefined : { text: JSON.stringify(attempt.prompt.includes('answer_with_values') ? valuesWritten() : answerWritten('TEST', [1])) });
}

/**
 * What a world's answers left: the phase the core read, the prompts the core composed, the replies it sent, what their readers read, the
 * prompts the destination was shown, and each release's answer as the core received it.
 */
export type MarkLife = {
    readonly read: Phase; readonly prompts: readonly string[]; readonly replies: readonly string[]; readonly readers: readonly string[]; readonly shown: readonly string[];
    readonly releases: readonly string[];
};

/** Each release's answer on the channel, as the core received it. */
const releasesOf = (relays: { readonly masker: { readonly exchanges: ReadonlyArray<{ readonly target: string; readonly responseBody: Buffer }> } } | null) =>
    (relays?.masker.exchanges ?? []).filter((e) => e.target === MASKER_PATHS.release).map((e) => e.responseBody.toString('utf8'));

const SEALED: Reading = { machineTimed: false };
const AT_THE_EDGE: Reading = { machineTimed: true };

/** A world's marked questions at the sealed door: its page written, its stages ended; then an answer and a reason, each marking the name. */
export async function sealedMarkLife(t: TestContext, m: MarkWorld, ner?: NerPort): Promise<MarkLife> {
    return seeded('mark worlds', async () => {
        const release = releaseOf(m);
        const world = await sealedWorld(t, { ...(ner === undefined ? { double: { names: namesOf(m) } } : { ner }), judge: surnameJudge(), random: worldsRandom('mark worlds'),
            harnessDurations: true, embed: (masked) => worldsVector(masked), relays: true, release });
        await releaseNames(world.h.scratch, PROJECT);
        const session = await world.signIn();
        const worker = await worldsWorker(t, world);
        await writtenPage(world, worker, async () => {
            assert.equal((await world.ingest(session, markPageOf(m), { memoryId: '7b'.repeat(16), idempotencyKey: '00000000-0000-4000-8000-000000000002' })).status, 202);
        }, 3);
        world.model.script = chatScript();
        const asked = world.model.attempts.length;
        const back = await phaseOf(world, worker, SEALED);
        const answered = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...sealedMark(m) });
        const reasoned = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'reason', ...sealedMark(m) });
        const read = await back();
        return {
            read, prompts: world.model.attempts.slice(asked).map((a) => a.prompt), replies: [answered.body, answered.plaintext, reasoned.body, reasoned.plaintext],
            readers: [JSON.stringify(answered.result), JSON.stringify(reasoned.result)], shown: release.calls.map((c) => c.prompt), releases: releasesOf(world.relays),
        };
    });
}

/** A world's marked questions at the edge, by REST in clear: its page written there; then an answer and a reason, each marking the name. */
export async function edgeMarkLife(t: TestContext, m: MarkWorld, ner?: NerPort): Promise<MarkLife> {
    return seeded('mark worlds', async () => {
        const release = releaseOf(m);
        const world = await edgeWorld(t, { ...(ner === undefined ? { double: { names: namesOf(m) } } : { ner }), judge: surnameJudge(), embeddings: worldsEmbeddings(),
            random: worldsRandom('mark worlds'), harnessDurations: true, relays: true, release });
        await releaseNames(world.h.scratch, EDGE_PROJECT);
        const { bearer } = await world.child();
        const worker = await worldsWorker(t, world);
        await writtenPage(world, worker, async () => {
            const reply = await world.request('POST', `/v1/projects/${EDGE_PROJECT}/spaces/${EDGE_SPACE}/memories`, {
                bearer, body: { memoryId: '7b'.repeat(16), content: markPageOf(m) }, headers: { 'idempotency-key': '00000000-0000-4000-8000-000000000002' }, operationId: 'edgeIngestMemory',
            });
            assert.equal(reply.status, 202, reply.text);
        }, 3);
        world.model.script = chatScript();
        const asked = world.model.attempts.length;
        const back = await phaseOf(world, worker, AT_THE_EDGE);
        const search = (want: 'answer' | 'reason') => world.request('POST', `/v1/projects/${EDGE_PROJECT}/search`, {
            bearer, body: { question: QUESTION, spaces: [EDGE_SPACE], want, consent: { mode: 'clear' }, clear: [m.org] }, operationId: 'edgeSearch',
        });
        const reply = await search('answer');
        assert.equal(reply.status, 200, reply.text);
        const reasoned = await search('reason');
        assert.equal(reasoned.status, 200, reasoned.text);
        const read = await back();
        return {
            read, prompts: world.model.attempts.slice(asked).map((a) => a.prompt), replies: [reply.text, reasoned.text], readers: [reply.text, reasoned.text],
            shown: release.calls.map((c) => c.prompt), releases: releasesOf(world.relays),
        };
    });
}
