// A change of publication refused (stageOne.ts, publicationChanged): a document's publication to its Space is its first version's; a later
// version whose writes ask another, or a version whose writes ask two, is refused whole at its first stage, before its vectors -- each page
// it would take refused, publication_changed, its writes retired, an older write it would supersede left held, the row as it was --,
// whoever wrote its pages: the publication is decided before its writers' credentials. On the stages' world (testing/stageWorld.ts),
// every value invented. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import type { StageJob } from './documentStages.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, claimed, embedder, firstPorts, keyRevoked, receive, stageJob, stageKey, stageWorld, type Received, type StageKey, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const CHANGED = { kind: 'refused', outcome: { reason: 'publication_changed' } };

/** The document's row: the version a reader sees and whether it is published to its Space. */
async function rowOf(written: Pick<Received, 'documentId'>) {
    const [row] = await s.sql<Array<{ version: number; published: boolean }>>`SELECT version, space_publication IS NOT NULL AS published
        FROM core.documents WHERE document_id = ${written.documentId}`;
    return { version: row!.version, published: row!.published };
}

/** A page's job: its state and its outcome, and whether its write's namespace is still reserved. */
async function jobOf(w: StageWorld, written: Pick<Received, 'jobId'>, ns: string) {
    const [job] = await s.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    const reserved = await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${ns}`;
    return { state: job!.state, outcome: job!.outcome, reserved: reserved.length === 1 };
}

/** The namespace a held page's write reserved, read before its stage ends it. */
async function nsOf(written: Pick<Received, 'jobId'>): Promise<string> {
    const [job] = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    return job!.tier3_ns;
}

/** A first stage run to its end on the lesson's client. */
const first = (w: StageWorld, job: StageJob | undefined) => runStageOne(firstPorts(w, s.db, embedder()), job!);

/** A second key of the app `one` is of, its own lineage, held by the project's owner: another agent of one app. */
async function sameAppKey(w: StageWorld, one: StageKey): Promise<StageKey> {
    const key = await apiKeyWorld(s).key({ projectId: w.projectId, appId: one.appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'], createdAt: new Date(AT.getTime() - 1_000) });
    return { keyId: key.keyId, appId: one.appId, proof: key.proof(AT.getTime()) };
}

// A memory committed private; versions 2, private, and 3, asking to publish, received; version 3's stage first: refused, its page refused
// and its write retired, the row as it was, version 2's page left held, whose stage then commits it. @lesson -- red with no check
// (stageOne.ts, publicationChanged answering false): version 3 committed, the document published.
test('a later version asking to publish a document committed private is refused whole at its first stage; an older write it would supersede stays held, and commits after', WAITS, async () => {
    const w = await stageWorld(s);
    const memoryId = inClientForm(hex(16));
    const v1 = await receive(s, w, { content: 'TEST The first minutes.', memoryId });
    const [one] = await claimed(s, [stageJob(v1, 1)]);
    assert.equal((await first(w, one)).kind, 'committed', 'the control: version 1, private');
    const v2 = await receive(s, w, { content: 'TEST The second minutes.', memoryId });
    const v3 = await receive(s, w, { content: 'TEST The third minutes.', memoryId, publish: true });
    const ns3 = await nsOf(v3);
    const [, two, three] = await claimed(s, [stageJob(v1, 2), stageJob(v2, 1), stageJob(v3, 1)]);
    assert.deepEqual(await first(w, three), CHANGED);
    assert.deepEqual(await jobOf(w, v3, ns3), { state: 'refused', outcome: { reason: 'publication_changed' }, reserved: false }, 'its page refused, its write retired');
    assert.deepEqual([await rowOf(v3), (await jobOf(w, v2, await nsOf(v2))).state], [{ version: 1, published: false }, 'held'], 'the row as it was, version 2\'s page held');
    assert.equal((await first(w, two)).kind, 'committed', 'version 2, private as its document, commits');
    assert.deepEqual(await rowOf(v2), { version: 2, published: false });
});

// The reverse: a memory whose first version published commits published, and a later version private is refused. @lesson -- red with
// no check: version 2 committed, the document unpublished; red with every version refused: the first one's control.
test('a first version that publishes commits published; a later one asking not to is refused, the document published as it was', WAITS, async () => {
    const w = await stageWorld(s);
    const memoryId = inClientForm(hex(16));
    const v1 = await receive(s, w, { content: 'TEST The first minutes.', memoryId, publish: true });
    const [one] = await claimed(s, [stageJob(v1, 1)]);
    assert.equal((await first(w, one)).kind, 'committed', 'the control: a first version chooses its publication');
    assert.deepEqual(await rowOf(v1), { version: 1, published: true });
    const v2 = await receive(s, w, { content: 'TEST The second minutes.', memoryId });
    const [, two] = await claimed(s, [stageJob(v1, 2), stageJob(v2, 1)]);
    assert.deepEqual(await first(w, two), CHANGED);
    assert.deepEqual(await rowOf(v2), { version: 1, published: true });
});

// The control: a later version asking the publication its document has commits, published as it was. @lesson -- red with every version
// that asks a publication refused (publicationChanged answering true): version 2 refused.
test('a later version asking the publication its document has commits', WAITS, async () => {
    const w = await stageWorld(s);
    const memoryId = inClientForm(hex(16));
    const v1 = await receive(s, w, { content: 'TEST The first minutes.', memoryId, publish: true });
    const [one] = await claimed(s, [stageJob(v1, 1)]);
    assert.equal((await first(w, one)).kind, 'committed');
    const v2 = await receive(s, w, { content: 'TEST The second minutes.', memoryId, publish: true });
    const [, two] = await claimed(s, [stageJob(v1, 2), stageJob(v2, 1)]);
    assert.equal((await first(w, two)).kind, 'committed');
    assert.deepEqual(await rowOf(v2), { version: 2, published: true });
});

// A first version of two pages, one asking to publish and one not: refused whole, both pages refused and their writes retired, no version
// committed. @lesson -- red with no check: the version committed, published as its newest write asked.
test('a version whose pages ask two publications is refused whole, its first version too', WAITS, async () => {
    const w = await stageWorld(s);
    const [sourceDoc, version] = [`pdf_${hex(8)}`, hex(16)];
    const p1 = await receive(s, w, { content: 'TEST Page one.', page: { sourceDoc, number: 1, version, pages: '1-2' }, publish: true });
    const p2 = await receive(s, w, { content: 'TEST Page two.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    const [ns1, ns2] = [await nsOf(p1), await nsOf(p2)];
    const [job] = await claimed(s, [stageJob(p2, 1)]);
    assert.deepEqual(await first(w, job), CHANGED);
    const refused = { state: 'refused', outcome: { reason: 'publication_changed' }, reserved: false };
    assert.deepEqual([await jobOf(w, p1, ns1), await jobOf(w, p2, ns2), await rowOf(p2)], [refused, refused, { version: 0, published: false }]);
});

// Two agents of one app write a version's two pages, the first asking to publish and the second not; the first's key is revoked. The
// publication is decided first: the version refused whole, publication_changed, the revoked writer's page among them. The control, the
// first's page not asking to publish: its page refused for its key, the second's committed. @lesson -- red with no check: the control's.
test('a version refused for its publication is refused whole, whoever wrote its pages: the publication is decided before the writers\' credentials', WAITS, async () => {
    for (const publish of [true, false]) {
        const w = await stageWorld(s);
        const k1 = await stageKey(s, w);
        const k2 = await sameAppKey(w, k1);
        const [sourceDoc, version] = [`pdf_${hex(8)}`, hex(16)];
        const p1 = await receive(s, w, { content: 'TEST Page one.', page: { sourceDoc, number: 1, version, pages: '1-2' }, key: k1, publish });
        const p2 = await receive(s, w, { content: 'TEST Page two.', page: { sourceDoc, number: 2, version, pages: '1-2' }, key: k2 });
        await keyRevoked(s, k1);
        const [job] = await claimed(s, [stageJob(p2, 1)]);
        const outcome = await first(w, job);
        const states = async () => (await s.sql<Array<{ outcome: unknown }>>`SELECT outcome FROM core.ingest_jobs WHERE job_id IN ${s.sql([p1.jobId, p2.jobId])}
            ORDER BY page_number`).map((row) => row.outcome);
        if (publish) {
            assert.deepEqual([outcome, await states()], [CHANGED, [{ reason: 'publication_changed' }, { reason: 'publication_changed' }]], 'refused whole, the revoked writer\'s page too');
        } else {
            const revoked = { reason: 'credential_revoked' };
            assert.deepEqual([outcome, await states()], [{ kind: 'refused', outcome: revoked }, [revoked, revoked]], 'the control: the revoked writer\'s page refused for its key, and its edition with it');
        }
    }
});

/** A page sent alone, its write masked under a profile that the project's masks more than since where it is `weaker`. */
const aloneOf = (w: StageWorld, sourceDoc: string) =>
    (number: number, content: string, { publish = false, weaker = false, closes }: { publish?: boolean; weaker?: boolean; closes?: string } = {}) =>
        receive(s, w, { content, page: { sourceDoc, number, ...(closes === undefined ? {} : { closes }) }, publish, ...(weaker ? { maskedOff: ['person'] } : {}) });
/** The project's profile, masking every category or leaving persons in clear. */
const profileOf = (w: StageWorld, off: readonly string[]) =>
    s.sql`UPDATE core.projects SET masking_off = ${s.sql.array([...off])}::text[], masking_version = masking_version + 1 WHERE project_id = ${w.projectId}`;
/** The texts a reader gets of a document, by their pages. */
const textsOf = async (written: Pick<Received, 'documentId'>) =>
    (await s.sql<Array<{ page: number; text: string }>>`SELECT page, text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`).map((p) => `${p.page}: ${p.text}`);
/** What was done of a page, as its job says it. */
async function endOf({ jobId }: Pick<Received, 'jobId'>) {
    const [job] = await s.sql<Array<{ state: string; outcome: { reason?: string; unchanged?: string; written?: number } | null }>>`SELECT state, outcome
        FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return job!.outcome?.reason ?? job!.outcome?.unchanged ?? job!.outcome?.written ?? job!.state;
}

// A document committed with its publication, or none yet; page 1 sent alone, then again, the last write of it refused by the profile; then other pages alone, the last one's stage first. A
// write under the refused one is page 1's only where it asks what the version asks: one that asks another is refused for it, and the one under it read. Where the version is the one that
// asks another than its document has, or two, it is refused, and that write stays held for its own stage, which commits it. @lesson -- red with a write under a refused one taken whatever
// publication it asks (stageOne.ts, compose, `publishing`), the version refused whole for it, or with such a one left unread or superseded; with what the version asks not held to its
// document's publication; and with two asked read as the published one: the write that stands is refused by a version that is not written.
test('@lesson a write under a refused one that asks another publication than the version is refused for it, and stays held where the version is refused', WAITS, async () => {
    for (const { say, published, olders, others, version, pages, ends } of [
        { say: 'the older write asks to publish, the document private', published: false, olders: [true], others: [false], version: { version: 4, published: false },
            pages: ['1: TEST Page 1.', '2: TEST Page 2 alone.'], ends: ['publication_changed', 1] },
        { say: 'so, and the one under it does not', published: false, olders: [false, true], others: [false], version: { version: 5, published: false },
            pages: ['1: TEST Page one, write 1.', '2: TEST Page 2 alone.'], ends: [1, 'publication_changed', 1] },
        { say: 'the older write asks to publish, no version committed', published: null, olders: [true], others: [false], version: { version: 3, published: false },
            pages: ['2: TEST Page 2 alone.'], ends: ['publication_changed', 1] },
        { say: 'the version asks to publish, the document private', published: false, olders: [false], others: [true], version: { version: 2, published: false },
            pages: ['1: TEST Page one, write 1.', '2: TEST Page 2.'], ends: [1, 'publication_changed'] },
        { say: 'the version asks two, the document published', published: true, olders: [true], others: [true, false], version: { version: 2, published: true },
            pages: ['1: TEST Page one, write 1.', '2: TEST Page 2.'], ends: [1, 'publication_changed', 'publication_changed'] },
    ]) {
        const w = await stageWorld(s);
        await profileOf(w, ['person']);
        const [sourceDoc, whole] = [`pdf_${hex(8)}`, hex(16)], alone = aloneOf(w, sourceDoc);
        const before: Received[] = [], writes: Received[] = [], rest: Received[] = [];
        if (published !== null) {
            const edition = (number: number) => ({ content: `TEST Page ${number}.`, page: { sourceDoc, number, version: whole, pages: '1-2' }, publish: published });
            before.push(await receive(s, w, edition(1)), await receive(s, w, edition(2)));
            const [one] = await claimed(s, [stageJob(before[0]!, 1)]);
            assert.equal((await first(w, one)).kind, 'committed', 'the control: the document and its publication');
        }
        for (const publish of olders) writes.push(await alone(1, `TEST Page one, write ${writes.length + 1}.`, { publish }));
        const again = await alone(1, 'TEST Page one, sent again.', { weaker: true });
        for (const publish of others) rest.push(await alone(rest.length + 2, `TEST Page ${rest.length + 2} alone.`, { publish }));
        await profileOf(w, []);
        const queued = [...[...writes, again, ...rest.slice(0, -1)].map((page) => stageJob(page, 1)), ...before.slice(0, 1).map((page) => stageJob(page, 2))];
        const [last, ...own] = await claimed(s, [stageJob(rest.at(-1)!, 1), ...queued]);
        const commits = version.version === last!.version, came = await first(w, last);
        assert.deepEqual(commits ? came.kind : came, commits ? 'committed' : CHANGED, say);
        const after = commits ? { kind: 'left' } : { kind: 'committed', written: 2 };
        for (const one of own.slice(0, writes.length)) assert.deepEqual(await first(w, one), after, `${say}: the older write's own stage`);
        assert.deepEqual([await rowOf(again), await textsOf(again)], [version, pages], say);
        assert.deepEqual(await Promise.all([...writes, ...rest].map(endOf)), ends, say);
        assert.equal(await endOf(again), 'masked_under_a_weaker_profile', say);
    }
});

// Page 1 sent alone, then again and refused by the profile; page 2 sent alone, asking to publish, its stage first, and its version refused once what it takes is known: at its commit, its writer's
// key ended; or, an edition still held under it whose page 1 asks not to, for the two that they ask. Page 1's older write asks not to and is refused by no version written: it stays held,
// and its own version's stage commits it, with the edition's page 2 where there is one. @lesson -- red with a write under a refused one ended for a version's publication where the version
// is not written (stageOne.ts, compose, `unlike`): the page is lost.
test('@lesson a write under a refused one that asks another publication stays held where the version is refused at its commit, or for an edition\'s page, and its own stage commits it', WAITS, async () => {
    for (const held of [false, true]) {
        const w = await stageWorld(s), key = await stageKey(s, w), ends = await sameAppKey(w, key);
        await profileOf(w, ['person']);
        const [sourceDoc, whole] = [`pdf_${hex(8)}`, hex(16)], edition: Received[] = [];
        for (const number of held ? [1, 2] : []) edition.push(await receive(s, w, { content: `TEST Page ${number} of the edition.`, page: { sourceDoc, number, version: whole, pages: '1-2' }, key }));
        const older = await receive(s, w, { content: 'TEST Page one, the older write.', page: { sourceDoc, number: 1 }, key });
        const again = await receive(s, w, { content: 'TEST Page one, sent again.', page: { sourceDoc, number: 1 }, key, maskedOff: ['person'] });
        const last = await receive(s, w, { content: 'TEST Page two alone.', page: { sourceDoc, number: 2 }, key: held ? key : ends, publish: true });
        await profileOf(w, []);
        if (!held) await keyRevoked(s, ends);
        const [mine, stage] = await claimed(s, [older, last, again, ...edition.slice(0, 1)].map((page) => stageJob(page, 1)));
        const reason = held ? 'publication_changed' : 'credential_revoked';
        assert.deepEqual(await first(w, stage), { kind: 'refused', outcome: { reason } });
        assert.deepEqual([await Promise.all([older, last].map(endOf)), (await rowOf(last)).version], [['held', reason], 0], `over an edition: ${held}`);
        assert.equal((await first(w, mine)).kind, 'committed');
        assert.deepEqual([await endOf(older), await textsOf(older)], [1, ['1: TEST Page one, the older write.', ...(held ? ['2: TEST Page 2 of the edition.'] : [])]]);
    }
});

// An edition asking no publication, still held; its page 1 sent alone and refused by the profile; page 2 sent alone, asking to publish, its stage first: the version asks two and is
// refused, and the edition, which stands whole under it or not at all, is its own stage's. @lesson -- red with the edition's own page under a refused one refused for the publication it
// asks, as a page sent alone is (stageOne.ts, compose, `ground`): page 2 is committed with nothing of the edition beside it.
test('@lesson an edition still held under a page alone that asks another publication, one of its pages sent again and refused, is written whole by its own stage', WAITS, async () => {
    const w = await stageWorld(s);
    await profileOf(w, ['person']);
    const [sourceDoc, whole] = [`pdf_${hex(8)}`, hex(16)], alone = aloneOf(w, sourceDoc);
    const edition = [];
    for (const number of [1, 2]) edition.push(await receive(s, w, { content: `TEST Page ${number} of the edition.`, page: { sourceDoc, number, version: whole, pages: '1-2' } }));
    const again = await alone(1, 'TEST Page one, sent again.', { weaker: true }), last = await alone(2, 'TEST Page two alone.', { publish: true });
    await profileOf(w, []);
    const [mine, stage] = await claimed(s, [stageJob(edition[0]!, 1), stageJob(last, 1), stageJob(again, 1)]);
    assert.deepEqual(await first(w, stage), CHANGED);
    assert.deepEqual(await Promise.all([...edition, again, last].map(endOf)), ['held', 'held', 'masked_under_a_weaker_profile', 'publication_changed']);
    assert.deepEqual(await first(w, mine), { kind: 'committed', written: 2 });
    assert.deepEqual([await rowOf(last), await textsOf(last)], [{ version: 1, published: false }, ['1: TEST Page 1 of the edition.', '2: TEST Page 2 of the edition.']]);
});

// An edition closed short, its one page asking to publish; the page that closes it, sent alone over that one, and every page after it ask not to. The edition's page is superseded, and
// what it asked is nothing to the version: page 2's older write, under one refused, is taken. @lesson -- red with what the version asks read off the edition's pages beside each page's
// newest write (stageOne.ts, compose, `wanted`): two are asked, and page 2's older write is left unread.
test('@lesson what a page asked that another has taken the place of is nothing to the version: a write under a refused one is taken where it asks what the others do', WAITS, async () => {
    const w = await stageWorld(s);
    await profileOf(w, ['person']);
    const [sourceDoc, whole] = [`pdf_${hex(8)}`, hex(16)], alone = aloneOf(w, sourceDoc);
    await receive(s, w, { content: 'TEST Page one of the edition.', page: { sourceDoc, number: 1, version: whole, pages: '1-3' }, publish: true });
    const sent = [await alone(1, 'TEST Page one alone.', { closes: whole }), await alone(2, 'TEST Page two, the older write.'),
        await alone(2, 'TEST Page two, sent again.', { weaker: true }), await alone(3, 'TEST Page three alone.')];
    await profileOf(w, []);
    const [stage] = await claimed(s, [...sent].reverse().map((page) => stageJob(page, 1)));
    assert.deepEqual(await first(w, stage), { kind: 'committed', written: 3, pagesRefused: 1 });
    assert.deepEqual([await rowOf(sent[0]!), await textsOf(sent[0]!)],
        [{ version: 5, published: false }, ['1: TEST Page one alone.', '2: TEST Page two, the older write.', '3: TEST Page three alone.']]);
});
