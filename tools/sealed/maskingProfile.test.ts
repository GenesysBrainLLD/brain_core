// A project's masking profile on the real path, the core's routes and the masker's real server on mTLS, the worker beside them. No profile
// set, a write masks every category and its stamp (core.tier3_namespaces.masked_by) names version 0; the profile its administrator sets
// through updateProject is read in the next write's first statement and masked under, the stamp naming its version, and so is the next
// change at the write after it. What a change does to what was written before: a name the project masked stays masked where its category
// is now left in clear (KNOWN_IDENTITIES_BOUND); a change that masks again what a write left in clear withholds each version masked so and
// refuses each page still held so, until its document is sent again, and a withheld version is carried into none. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, sealedWorld } from './testing/world.ts';

const WAITS = { timeout: 60_000 };
const DOUBLE = { names: [{ surface: 'Orlanda Quessel', category: 'person' as const }, { surface: 'Tibor Vanquell', category: 'person' as const }] };

// @lesson -- red with the profile left unread at a write's first statement (sealedIngestFacts.ts, carriedParts) or unstamped (maskedBy.ts):
// every category masked whatever the administrator set, and no masking saying the version it ran under.
test('@lesson a write runs under the profile its project\'s administrator last set, read at that write, and stamps its version; a change masks otherwise from the next write on, each write before keeping what it was written as, and a name masked before stays masked where its category is now left in clear', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const setProfile = async (off: readonly string[]) => {
        const reply = await world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${admin.bearer}` }, body: { masking: { off } } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        return (reply.body as { readonly masking: unknown }).masking;
    };
    // A write's passage, once its first stage committed it.
    const stored = async (ns: string) => (await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE tier3_ns = ${ns}`)[0]?.text;
    // What a write masked, once the world is still: its namespace and stamp by the job its reply names, its text as its first stage stored it.
    const write = async (content: string) => {
        const reply = await world.ingest(session, content);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        await worker.settled();
        await worker.atRest();
        const [row] = await world.h.scratch.sql<Array<{ ns: string; masked_by: string }>>`SELECT ns, masked_by FROM core.tier3_namespaces
            WHERE job_id = ${reply.body.jobId as string}`;
        return { ns: row!.ns, content: await stored(row!.ns), profile: (JSON.parse(row!.masked_by) as { readonly profile: unknown }).profile };
    };

    const first = await write('Orlanda Quessel signed the lease.');
    assert.match(first.content ?? '', /^\[PERSON_[0-9a-f]{16}\] signed the lease\.$/u, 'no profile set: every category masked');
    assert.deepEqual(first.profile, { version: 0, off: [] });

    assert.deepEqual(await setProfile(['person']), { version: 1, off: ['person'] });
    const second = await write('Tibor Vanquell met Orlanda Quessel.');
    assert.match(second.content ?? '', /^Tibor Vanquell met \[PERSON_[0-9a-f]{16}\]\.$/u, 'the persons left in clear, but one the project masked before');
    assert.deepEqual(second.profile, { version: 1, off: ['person'] });

    assert.deepEqual(await setProfile([]), { version: 2, off: [] });
    const third = await write('Tibor Vanquell called.');
    assert.match(third.content ?? '', /^\[PERSON_[0-9a-f]{16}\] called\.$/u, 'every category masked again at the next write');
    assert.deepEqual(third.profile, { version: 2, off: [] });
    // Each write before a change keeps what it was written as: the first masked, the second's new name in clear.
    assert.deepEqual([await stored(first.ns), await stored(second.ns), await stored(third.ns)], [first.content, second.content, third.content]);
});

// @lesson -- red with a request path that masks under no profile, or another than the project's current one (searchCarryColumns, carriedParts,
// the routes' calls): a question, its answer, a turn or a stage masking every category whatever the administrators set.
test('@lesson every masking request of the project carries its current profile -- a write, its stages, a search\'s question and its answer, a turn\'s and its answer --, and every stamp a write and its stages keep names it', { timeout: 240_000 }, async (t) => {
    const NAME = 'Wendeline Okkerby';
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] }) });
    const session = await world.signIn();
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const seen: Array<readonly [string, unknown]> = [];
    world.hooks.beforeMask = (r) => { seen.push(['mask', r.profile]); return r; };
    world.hooks.beforeQuestion = (r) => { seen.push(['question', r.profile]); return r; };
    world.hooks.beforeTurn = (r) => { seen.push(['turn', r.profile]); return r; };
    world.hooks.beforeCompletion = (r) => { seen.push(['completion', r.profile]); return r; };
    const worker = await world.worker(t);
    const conversationId = await world.conversation(session);
    for (const off of [['person'], [], ['organization', 'amount']]) {
        const reply = await world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${admin.bearer}` }, body: { masking: { off } } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        const profile = (reply.body as { readonly masking: unknown }).masking;
        seen.length = 0;
        const written = await world.ingest(session, `${NAME} paid the harbour fee of 1,200 EUR to Brackwater Moorings (${off.length}).`);
        assert.equal(written.status, 202);
        await worker.settled();
        await worker.atRest();
        await world.searched(session, { question: `What did ${NAME} pay?`, spaces: [SPACE], want: 'answer' });
        const turned = await world.chatted(session, conversationId, { text: `What did ${NAME} pay?` }, { want: 'answer' });
        assert.equal(turned.answer.status, 200);
        assert.deepEqual([...new Set(seen.map(([kind]) => kind))].sort(), ['completion', 'mask', 'question', 'turn'], JSON.stringify(seen));
        for (const [kind, carried] of seen) assert.deepEqual(carried, profile, kind);
        // The stamps of this write and of its version's stages, by the job its reply names, and of this turn and its answer, by the turn's id.
        const stamps = await world.h.scratch.sql<Array<{ owner_kind: string; masked_by: string }>>`SELECT n.owner_kind, n.masked_by FROM core.tier3_namespaces n
            WHERE n.job_id IN (SELECT s.job_id FROM core.ingest_jobs s JOIN core.ingest_jobs p ON p.project_id = s.project_id AND p.document_id = s.document_id
                AND p.document_version = s.document_version WHERE p.job_id = ${written.body.jobId as string} AND (s.job_id = p.job_id OR s.kind = 'stage'))
            OR n.ns IN (SELECT m.tier3_ns FROM core.conversation_messages m JOIN core.conversation_messages t ON t.conversation_id = m.conversation_id
                AND t.family_id = ${turned.message} AND m.position >= t.position WHERE m.conversation_id = ${conversationId})`;
        assert.ok(stamps.filter((stamp) => stamp.owner_kind === 'family').length > 1, 'the write\'s and its stages\'');
        assert.ok(stamps.some((stamp) => stamp.owner_kind === 'message'), 'the turn\'s');
        for (const stamp of stamps) assert.deepEqual((JSON.parse(stamp.masked_by) as { readonly profile: unknown }).profile, profile);
    }
});

// @lesson -- red with a change of the profile that withholds nothing, or a version twice (documentStages.ts, withholdingParts), a read that
// reads a withheld version (readRule.ts, withheldAt), or a first stage that takes a page masked under a weaker profile (stageOne.ts, compose;
// documentStages.ts, weakerThanProject): the names and the sums a write left in clear answered by a masked search and sent to the stages' model.
test('@lesson a change that masks again what a write left in clear withholds each version masked so -- no read answers it, its records with it, the administrator told how many, its stamp kept -- and refuses each page still held so at its first stage, before any model reads it; sent again, the document is masked under the profile then', { timeout: 240_000 }, async (t) => {
    const [OLD, HELD] = ['Giulio Donati bought thirteen cedar boards for USD 658.42.', 'Resi Huber signed with Laura Bernard for USD 651.92.'];
    const names = ['Giulio Donati', 'Resi Huber', 'Laura Bernard'];
    const world = await sealedWorld(t, { ner: nerDouble({ names: names.map((surface) => ({ surface, category: 'person' as const })) }) });
    const session = await world.signIn();
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const setProfile = async (off: readonly string[]) => {
        const reply = await world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${admin.bearer}` }, body: { masking: { off } } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        return reply.body as { readonly masking: { readonly version: number }; readonly withheld: number };
    };
    const write = async (content: string, memoryId?: string) => {
        const reply = await world.ingest(session, content, memoryId === undefined ? {} : { memoryId });
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        return reply.body.jobId as string;
    };
    const jobOf = async (jobId: string) => (await world.h.scratch.sql<Array<{ memory_id: string; document_id: string; state: string; outcome: unknown }>>`SELECT memory_id,
        document_id, state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!;
    const shown = async () => (await world.searched(session, { question: 'Who bought the cedar boards, and who signed?', spaces: [SPACE] }, 'masked')).plaintext;
    const inClear = (text: string) => [...names, '658.42', '651.92'].filter((value) => text.includes(value));
    // The version's search words and records the change marked withheld, of all it holds.
    const marked = async (documentId: string) => (await world.h.scratch.sql<Array<{ words: string; records: string }>>`SELECT
        (SELECT count(*) FILTER (WHERE withheld_at IS NOT NULL) || '/' || count(*) FROM core.passage_lexicon WHERE document_id = ${documentId}) AS words,
        (SELECT count(*) FILTER (WHERE withheld_at IS NOT NULL) || '/' || count(*) FROM core.memories WHERE document_id = ${documentId}) AS records`)[0];

    assert.equal((await setProfile(['person', 'amount'])).withheld, 0, 'none masked so yet');
    const old = await jobOf(await write(OLD));
    const first = await world.worker(t);
    await first.settled();
    await first.close();
    const [stored] = await world.h.scratch.sql<Array<{ masked_off: string[]; records: number }>>`SELECT d.masked_off,
        (SELECT count(*)::int FROM core.memories m WHERE m.document_id = d.document_id) AS records FROM core.documents d WHERE d.document_id = ${old.document_id}`;
    assert.deepEqual(stored, { masked_off: ['person', 'amount'], records: 1 }, 'the control: committed in clear, its records written');
    assert.deepEqual(inClear(await shown()), ['Giulio Donati', '658.42'], 'the control: answered in clear under the profile it was masked under');
    assert.deepEqual(await marked(old.document_id), { words: '0/1', records: '0/1' });
    const held = await write(HELD);

    // Masked again: the committed version withheld, the page still held refused when the worker comes.
    const raised = await setProfile(['amount']);
    assert.equal(raised.withheld, 1, 'the administrator told: one version withheld');
    const second = await world.worker(t);
    await second.settled();
    assert.deepEqual([(await jobOf(held)).state, (await jobOf(held)).outcome], ['refused', { reason: 'masked_under_a_weaker_profile' }]);
    assert.deepEqual(second.prompts.flatMap(inClear), [], 'no stage sent a model what the weaker profile left in clear');
    assert.deepEqual(inClear(await shown()), [], 'no read answers the withheld version');
    assert.deepEqual(await marked(old.document_id), { words: '1/1', records: '1/1' }, 'its words and its records withheld with it');
    const [kept] = await world.h.scratch.sql<Array<{ withheld: boolean; profile: unknown }>>`SELECT d.withheld_at IS NOT NULL AS withheld,
        (SELECT n.masked_by::jsonb -> 'profile' FROM core.passages p JOIN core.tier3_namespaces n ON n.project_id = p.project_id AND n.ns = p.tier3_ns
         WHERE p.document_id = d.document_id LIMIT 1) AS profile FROM core.documents d WHERE d.document_id = ${old.document_id}`;
    assert.deepEqual(kept, { withheld: true, profile: { off: ['person', 'amount'], version: 1 } }, 'withheld, its stamp kept');
    assert.equal((await setProfile([])).withheld, 0, 'a version is withheld once: a change that masks the rest of it again withholds none');
    assert.equal((await setProfile(['city'])).withheld, 0, 'a change that masks nothing again withholds none');

    // Sent again under the profile then: masked, read again.
    await write(OLD, old.memory_id);
    await second.settled();
    const again = await shown();
    assert.deepEqual(inClear(again), [], 'masked under the profile then');
    assert.match(again, /\[PERSON_[0-9a-f]{16}\] bought thirteen cedar boards/u, 'and read again');
    const [now] = await world.h.scratch.sql<Array<{ withheld: boolean }>>`SELECT withheld_at IS NOT NULL AS withheld FROM core.documents WHERE document_id = ${old.document_id}`;
    assert.equal(now!.withheld, false);
});

// @lesson -- red with a withheld version carried into the version after it (stageOne.ts, compose's `carries`): a page of its document sent
// again under the profile then brings back, in clear and served, the pages the weaker profile left so.
test('@lesson a withheld version is carried into none after it: one page of its document sent again makes a version of that page alone, the others it held never served again', { timeout: 240_000 }, async (t) => {
    const DOC = 'pdf_0a0b0c0d0e0f0a0b';
    const V = 'b0a1d0c2'.repeat(4);
    const page = (n: number, version: string | null) => ({
        provenance: { sourceDoc: DOC, pageNumber: String(n), docType: 'pdf', ...(version === null ? {} : { pages: '1-2', version }) },
        documentPage: `${DOC}/${n}${version === null ? '' : `/${version}`}`,
    });
    const world = await sealedWorld(t, { ner: nerDouble({ names: ['Ottavio Brenn', 'Saskia Mollard'].map((surface) => ({ surface, category: 'person' as const })) }) });
    const session = await world.signIn();
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const setProfile = async (off: readonly string[]) => {
        const reply = await world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${admin.bearer}` }, body: { masking: { off } } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        return (reply.body as { readonly withheld: number }).withheld;
    };
    const shown = async () => (await world.searched(session, { question: 'Who signed the pages?', spaces: [SPACE] }, 'masked')).plaintext;
    await setProfile(['person']);
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, 'Ottavio Brenn signed page one.', page(1, V))).status, 202);
    assert.equal((await world.ingest(session, 'Saskia Mollard signed page two.', page(2, V))).status, 202);
    await worker.settled();
    assert.ok((await shown()).includes('Saskia Mollard'), 'the control: both pages committed in clear');
    assert.equal(await setProfile([]), 1);
    assert.equal((await world.ingest(session, 'Ottavio Brenn signed page one again.', page(1, null))).status, 202);
    await worker.settled();
    const after = await shown();
    assert.deepEqual(['Ottavio Brenn', 'Saskia Mollard'].filter((name) => after.includes(name)), [], 'no page the weaker profile left in clear comes back');
    assert.match(after, /\[PERSON_[0-9a-f]{16}\] signed page one again/u, 'the page sent again, masked and read');
    const pages = await world.h.scratch.sql<Array<{ page: number }>>`SELECT DISTINCT p.page FROM core.passages p JOIN core.documents d
        ON d.project_id = p.project_id AND d.document_id = p.document_id AND d.source_doc = ${DOC}`;
    assert.deepEqual(pages.map((p) => p.page), [1], 'the version holds the page sent again alone');
});
