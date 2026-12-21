// The contract of question.mask between the core and the masker, on the real path: a page ingested through the sealed route and committed by
// the worker, the ingest's answer carrying the page's vocabulary entries; the registry, the wraps and the epoch read from the scratch database
// as the core keeps them, the summary cut from those entries as the core cuts it (packages/gbtag, summaryOf); then a question sealed by the
// client, question.mask over the core's own channel to the masker's real server on mTLS. The question masked as the page was, a word the
// stores show in clear left in clear, its "I" as written, nothing the registry could learn, the project's profile and no asker in the request, the
// continuation opening under the masker's key alone. A summary out of its grammar is no call, the channel's failure. The core's search
// route calls it (services/core/src/http/searchRoute.ts). Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { summaryOf } from '../../packages/gbtag/src/testing/summary.ts';
import type { QuestionMaskRequest, VocabularyEntries, WireWrap } from '../../packages/masker-wire/src/index.ts';
import { MaskerUnavailable } from '../../services/core/src/masker/channel.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { openContinuation } from '../../services/masker/src/custody/gbcap.ts';
import { questionReadingPort } from './testing/questionReading.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld } from './testing/world.ts';
import { UNSET_PROFILE } from '../../packages/masker-wire/src/index.ts';

const WAITS = { timeout: 60_000 };
const PAGE = 'Orsolya Thrennick paid the donations to Kelderwick Holdings.';
const QUESTION = 'Did Orsolya Thrennick pay the donations to Kelderwick Holdings, and what did I sign?';


type WrapRow = { readonly purpose: number; readonly cluster_id: string | null; readonly counter: number; readonly key_id: string; readonly ciphertext: Buffer };
const wireOf = (row: WrapRow): WireWrap => ({ purpose: row.purpose as WireWrap['purpose'], space: row.cluster_id, counter: row.counter, kid: row.key_id, blob: row.ciphertext.toString('base64url') });

test('@lesson the contract core <-> masker for a question: read as the page was, reconciled with the stores\' vocabulary, its "I" as written, nothing for the registry; a vocabulary out of its grammar, a profile of another form or an asker beside the request, is the channel\'s failure', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: questionReadingPort() });
    let page = '';
    let shown: VocabularyEntries = { entries: [], ids: [] };
    world.hooks.onMasked = async (answer) => { page = answer.masked; shown = answer.vocabulary; };
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(1);
    assert.equal(worker.endings[0]?.state, 'succeeded', JSON.stringify(worker.endings));
    assert.match(page, /^\[PERSON_[0-9a-f]{16}\] paid the donations to \[ORGANIZATION_[0-9a-f]{16}\]\.$/u, 'the page shows "donations" in clear');

    // What the core keeps and hands in: the registry, the roots, the epoch, the entries the stored text's answer carried, each counted once.
    const sql = world.h.scratch.sql;
    const known = await sql<Array<{ entity_id: string; entity_type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>>`
        SELECT entity_id, entity_type FROM core.entity_identity WHERE project_id = ${PROJECT} AND entity_type IN ('PERSON', 'ORGANIZATION', 'LOCATION') ORDER BY entity_id`;
    const roots = (await sql<WrapRow[]>`SELECT purpose, cluster_id, counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose = 1`).map(wireOf);
    const [cluster] = await sql<Array<{ current_epoch: number }>>`SELECT current_epoch FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const vocabulary = summaryOf(new Map(shown.entries.map((e) => [e, 1])), new Map(shown.ids.map((i) => [i, 1])));
    assert.ok(vocabulary.entries.length > 0 && vocabulary.ids.length === 2, 'the page\'s phrases as entries, its two tags\' ids');
    assert.equal(known.length, 2);

    // A search's envelope names its reply key in either mode: the client's, new for the request.
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, { question: QUESTION, spaces: [SPACE] }, { operation: 'search', replyKey: replyKey.publicJwk });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: `/v1/projects/${PROJECT}/spaces/${SPACE}/search` });
    const request: QuestionMaskRequest = {
        envelope, proof,
        context: {
            subject: SUBJECT, workspace: PROJECT, spaces: [SPACE], operation: 'search', phase: 'create', sid: createHash('sha256').update(session.bearer).digest('hex'),
            currentEpoch: cluster!.current_epoch, clientKey: session.key.publicJwk, policy: { locale: 'en', forbidden: [], released: [], key: null, app: null, host: null },
        },
        roots, knownIdentities: known.map((k) => ({ id: k.entity_id, type: k.entity_type })), vetoes: { pairs: [], past: false }, registryGeneration: 2, profile: UNSET_PROFILE, vocabulary,
    };
    const signal = new AbortController().signal;
    const answer = await world.channel.questionMask(request, signal);
    assert.equal(world.calls.question, 1);

    // The same names take the page's tags; the word the stores show in clear stays in clear; "I" stays as written.
    const [person, holdings] = [page.slice(0, page.indexOf(']') + 1), page.slice(page.lastIndexOf('['), page.lastIndexOf(']') + 1)];
    assert.equal(answer.masked, `Did ${person} pay the donations to ${holdings}, and what did I sign?`);
    assert.deepEqual(answer.anchors, [person, holdings]);
    assert.deepEqual([answer.counts.droppedValueWords, answer.counts.keptHeld, answer.counts.vocabularyEntries], [1, 2, vocabulary.entries.length]);
    assert.ok(answer.nameKeys.every((k) => answer.anchors.some((a) => a.endsWith(`_${k.id}]`))), 'each key of a name the question tags');
    assert.deepEqual(Object.keys(answer).sort(), ['anchors', 'continuation', 'counts', 'epoch', 'marks', 'masked', 'maskedBy', 'nameKeys', 'options', 'presentation']);
    assert.equal(answer.marks, 0, 'a question that marks no name');
    const stamp = JSON.parse(answer.maskedBy) as { readonly registryGeneration: number; readonly profile: unknown };
    assert.deepEqual([stamp.registryGeneration, stamp.profile], [2, { version: 0, off: [] }]);
    // The continuation opens under the masker's K_cont alone, bound to this envelope, its scope and its reply key, the thumbprint the client's
    // package computes.
    const opened = openContinuation(answer.continuation, (kid) => world.masker.custody.continuationKey(kid), world.h.clock.now(), { op: 'search', ph: 'rehydrate' });
    assert.ok(opened.ok);
    assert.deepEqual([opened.body.ws, opened.body.sp, opened.body.sub, opened.body.consent, opened.body.rpk_fp], [PROJECT, [SPACE], SUBJECT, { mode: 'masked' }, replyKey.thumbprint]);

    // A phrase in place of an entry, a profile of another form or an asker beside the request: no call of the channel's, the masker's reader refuses it, the
    // core's failure.
    for (const [over, calls] of [[{ vocabulary: { ...vocabulary, entries: [...vocabulary.entries, 'donations'] } }, 2], [{ profile: [] }, 3], [{ asker: { kind: 'subject' } }, 4]] as const) {
        const odd = await world.seal(session.bearer, { question: QUESTION, spaces: [SPACE] }, { operation: 'search', replyKey: (await generateReplyKey()).publicJwk });
        const oddProof = await envelopeProof(session.key, odd, { origin: ORIGIN, target: `/v1/projects/${PROJECT}/spaces/${SPACE}/search` });
        await assert.rejects(world.channel.questionMask({ ...request, envelope: odd, proof: oddProof, ...over } as QuestionMaskRequest, signal), MaskerUnavailable, JSON.stringify(over).slice(0, 60));
        assert.equal(world.calls.question, calls);
    }
});
