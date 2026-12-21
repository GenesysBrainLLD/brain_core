// A section's records call as the core's third stage packs and weighs it -- the section's pages, its brief, and every page the brief's write
// names (services/core/src/ingest/document/records.ts, sourceOfSection; derivedWrite.ts, withinSourceBudget and the port) -- on the masker's
// own derived.mask in this process, each body read as its server reads one (services/masker/src/server/readers.ts). A body written five
// ways on one page, the brief naming it by its tag: the record's masking finds the body's fifth form only in that page; and an agent's
// search shown the brief or the record the stage saves, its source packed as a completion's (services/core/src/answer/source.ts,
// RequestSource) and its words masked by the masker's own completion. In tools/, the two services' suites reaching neither the other.
// Every value is invented.

import { ReleaseLedger } from '../../services/masker/src/calls/release.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBase64url } from '../../packages/anchor/src/index.ts';
import { AGENT_STEP_MS, MAX_SOURCE_WRITES, NO_VETOES, type DerivedMaskAnswer, type DerivedMaskRequest } from '../../packages/masker-wire/src/index.ts';
import { ShownRows, type ShownRow } from '../../services/core/src/answer/reads.ts';
import { RequestSource } from '../../services/core/src/answer/source.ts';
import { BRIEF_CALLER, type DocumentBrief } from '../../services/core/src/ingest/document/brief.ts';
import { derivedFamily, derivedMasker, withinSourceBudget } from '../../services/core/src/ingest/document/derivedWrite.ts';
import { RECORDS_CALLER, sourceOfSection } from '../../services/core/src/ingest/document/records.ts';
import type { SourcePassage } from '../../services/core/src/ingest/document/types.ts';
import { MaskerRefused } from '../../services/core/src/masker/channel.ts';
import type { DerivedMaterial, SourceWriteRow } from '../../services/core/src/repositories/documentStages.ts';
import type { readNamedWrites, readSearchSource, StoreRead } from '../../services/core/src/repositories/storeReads.ts';
import { completion } from '../../services/masker/src/calls/completion.ts';
import { derivedMask } from '../../services/masker/src/calls/derivedMask.ts';
import { questionMask } from '../../services/masker/src/calls/questionMask.ts';
import { MaskerRefused as Refused } from '../../services/masker/src/calls/refusal.ts';
import { createSessions } from '../../services/masker/src/calls/sessions.ts';
import { SPACE, WORKSPACE, random, sealedWorld, wireWrap } from '../../services/masker/src/calls/testing/world.ts';
import { createTurns } from '../../services/masker/src/calls/turns.ts';
import { sealFamilyDictionary, shapeOf } from '../../services/masker/src/codec/gbc1.ts';
import { chatDouble } from '../../services/masker/src/model/testing/chatDouble.ts';
import { nameOf, nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { readCompletion, readDerivedMask } from '../../services/masker/src/server/readers.ts';
import { maskedTextEntries } from '../../services/masker/src/tags/vocabulary.ts';
import { callWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { UNSET_PROFILE } from '../../packages/masker-wire/src/index.ts';

const DOC = 'doc_5e1f0a2b3c4d5e6f708192a3b4c5d6e7';
/** The reader a completion's source is read for: the reads below stand for the statements, which this suite never runs. */
const READ: StoreRead = { reader: { kind: 'subject', subject: 'TEST-reader' }, scope: { projectId: WORKSPACE, clusterIds: [SPACE] } };
const BODY = '0a1b2c3d4e5f6071';
const TAG = `[ORGANIZATION_${BODY}]`;
/** A body's five forms, and what a text derived of them says, in English and in Italian, a language the NER reads. */
const LANGUAGES = [
    { forms: ['Velmont Harbour Board', 'Board of Velmont', 'Velmont Authority', 'Harbour Authority of Velmont', 'Velmont Port Commission'], said: 'met today.' },
    { forms: ['Consorzio del Porto di Velmonte', 'Consorzio Portuale di Velmonte', 'Ente Porto di Velmonte', 'Capitaneria di Velmonte', 'Commissione Marittima di Velmonte'],
        said: 'si riunisce oggi.' },
] as const;

/** A brief of the first of MAX_SOURCE_WRITES pages, the only one to name the body, then the records call of a section of the pages after it. */
async function document(forms: readonly string[], said: string) {
    const masker = await sealedWorld();
    const key = masker.custody.openEpochKey(WORKSPACE, SPACE, masker.epoch, 'encrypt');
    const keys = masker.custody.openRoot(WORKSPACE, masker.root);
    const entriesOf = (text: string) => { const { vocabulary, uncounted } = maskedTextEntries(keys, text); return [...new Set([...vocabulary.entries, ...uncounted])]; };
    // The brief's page, the body standing once for each of its forms, and the pages of the section, none naming it: each its write as stored.
    const pages = Array.from({ length: MAX_SOURCE_WRITES }, (_, n) => {
        const ns = (0x1000 + n).toString(16).padStart(16, '0');
        const family = (n + 1).toString(16).padStart(32, '0');
        const text = n === 0 ? forms.map(() => `${TAG} ${said}`).join(' ') : `TEST Page ${n + 1} of the ledger.`;
        const pieces = sealFamilyDictionary(key, masker.epoch.counter, { workspace: WORKSPACE, space: SPACE, family, namespace: ns },
            { tier3: [], forms: n === 0 ? forms.map((form) => ({ id: BODY, form })) : [] }, shapeOf([text], ns, false), random).map(encodeBase64url);
        const passage: SourcePassage = { ordinal: n + 1, page: n + 1, text, isTable: false, tier3Ns: ns, tags: [], erasureKeys: [], pieceKeys: [], lines: [], entries: entriesOf(text) };
        const write: SourceWriteRow = { ns, memoryId: family, space: SPACE, pieces, sources: [] };
        return { passage, write };
    });
    const material = (writes: readonly SourceWriteRow[]): DerivedMaterial => ({
        currentEpoch: masker.epoch.counter, roots: [wireWrap(masker.root)], epochKeys: [wireWrap(masker.epoch)], sourceKeys: [wireWrap(masker.epoch)], known: [],
        vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, writes: new Map(writes.map((w) => [w.ns, w])),
    });
    // derived.mask as the masker's server runs it: the body read by its reader, a refusal the channel's.
    const deps = { custody: masker.custody, clock: masker.clock, ner: nerDouble({ names: [nameOf(forms[4]!, 'ORGANIZATION')] }), random, turns: createTurns(1, 8), sessions: createSessions(masker.clock) };
    const sent: DerivedMaskRequest[] = [];
    const channel = {
        async derivedMask(request: DerivedMaskRequest): Promise<DerivedMaskAnswer> {
            sent.push(request);
            try {
                return (await derivedMask(readDerivedMask(JSON.parse(JSON.stringify(request))), deps, new AbortController().signal)).answer;
            } catch (error) {
                throw error instanceof Refused ? new MaskerRefused(error.code) : error;
            }
        },
    };
    const portOf = (stage: DerivedMaterial) => derivedMasker(channel, { projectId: WORKSPACE, clusterId: SPACE }, stage, new AbortController().signal, async () => ({}));
    const rowOf = (family: string, write: { readonly namespace: string; readonly dictionary: readonly Uint8Array[]; readonly sources: readonly string[] }): SourceWriteRow => ({
        ns: write.namespace, memoryId: family, space: SPACE, pieces: write.dictionary.map((piece) => Buffer.from(piece).toString('base64url')), sources: write.sources,
    });
    // The question the agent's search answers, masked for an answer: its continuation and its masked question bind each completion.
    const asked = (await questionMask(masker.questionCall({}, { payload: { question: 'TEST What did the board decide?', spaces: [SPACE], want: 'answer' } }), deps,
        new AbortController().signal)).answer;
    /**
     * An agent's search shown one text of a derived write, `row` among the writes the reader may read: its source read and packed as a
     * completion's is (RequestSource), the reads standing for the statements; then the step's call masked by the masker's completion, its
     * request read as its server reads one, on exactly that source.
     */
    const search = async (shown: ShownRow, text: string, row: SourceWriteRow, readable: readonly SourceWriteRow[], words: string) => {
        const writes = [...readable, row].map((w) => ({ memoryId: w.memoryId, namespace: w.ns, space: w.space, dictionary: [...w.pieces] }));
        const held = { namespace: row.ns, named: row.sources, entries: entriesOf(text) };
        const source = new RequestSource({ passages: [], briefs: [], writes: [], sourceKeys: [] });
        const rows = new ShownRows();
        rows.add(shown);
        await source.read(null as never, READ, rows, {
            source: (async () => ({
                passages: [], lines: [],
                briefs: shown.kind === 'brief' ? [{ documentId: shown.documentId, brief: text, ...held }] : [],
                records: shown.kind === 'record' ? [{ clusterId: shown.clusterId, memoryId: shown.memoryId, statement: text, fields: null, ...held }] : [],
            })) as unknown as typeof readSearchSource,
            writes: (async (_db: unknown, named: { readonly namespaces: readonly string[] }) => ({
                writes: writes.filter((w) => named.namespaces.includes(w.namespace)), sourceKeys: [wireWrap(masker.epoch)],
            })) as unknown as typeof readNamedWrites,
        });
        const request = source.request({
            workspace: WORKSPACE, space: SPACE, roots: [wireWrap(masker.root)], knownIdentities: [], vetoes: NO_VETOES, registryGeneration: 0, profile: UNSET_PROFILE,
            request: { continuation: asked.continuation, question: asked.masked },
        }, rows.rows, { purpose: 'reason', prompt: 'TEST a step of the agent.', cacheBreaks: [], project: { id: WORKSPACE, incarnation: 'TEST' } }, []);
        const chat = chatDouble(() => ({ answer: callWritten('search', { query: words }), json: true, asks: 1 }));
        const { step } = (await completion(readCompletion(JSON.parse(JSON.stringify(request))), { ...deps, chat, release: null, releases: new ReleaseLedger(masker.clock()) }, new AbortController().signal, AGENT_STEP_MS)).answer;
        assert.ok(step.kind === 'call' && typeof step.call.query === 'string', JSON.stringify(step));
        return { texts: request.source.texts, writes: request.source.writes.map((w) => w.namespace), masked: step.call.query };
    };
    // The brief, of its page alone, naming the body by its tag; its write as the stage saves it.
    const [briefPage] = pages;
    const brief = await portOf(material(pages.map((p) => p.write)))(derivedFamily(DOC, 1, 'brief'), `${BRIEF_CALLER}${DOC}`, [{ text: `${TAG} ${said}` }],
        { texts: [briefPage!.passage.text], writes: [briefPage!.write.ns], macs: [briefPage!.passage.entries!] });
    const card: DocumentBrief = { title: (brief.results[0] as { masked: string }).masked, kind: 'minutes', summary: 'TEST The minutes of a meeting.', parties: [], defined_terms: [], sections: [] };
    const briefEntries = [...new Set([card.title, card.kind, card.summary].flatMap(entriesOf))];
    const briefRow = rowOf(derivedFamily(DOC, 1, 'brief'), brief.write);
    /** The section of the `count` pages after the brief's, its source packed and weighed as the stage does, and its call through the port. */
    const section = (count: number, briefSources: readonly string[] = brief.write.sources) => {
        const stage = material([...pages.map((p) => p.write), { ...briefRow, sources: briefSources }]);
        const own = pages.slice(1, 1 + count).map((p) => p.passage);
        const source = sourceOfSection(own, card, brief.write.namespace, briefEntries);
        return {
            within: withinSourceBudget(stage, source),
            alone: withinSourceBudget(stage, sourceOfSection(own, null, null)),
            send: () => portOf(stage)(derivedFamily(DOC, 1, `records:${count}:0`), `${RECORDS_CALLER}${DOC}`, [{ text: `${forms[4]} ${said}` }], source),
            sent: () => sent.at(-1)!.source.writes.map((w) => w.namespace),
        };
    };
    /** A brief of the first `count` pages, as the second stage weighs its source. */
    const briefOf = (count: number) => {
        const read = pages.slice(0, count);
        const source = { texts: read.map((p) => p.passage.text), writes: read.map((p) => p.write.ns), macs: read.map((p) => p.passage.entries!) };
        return { within: withinSourceBudget(material(pages.map((p) => p.write)), source),
            send: () => portOf(material(pages.map((p) => p.write)))(derivedFamily(DOC, count, 'brief'), `${BRIEF_CALLER}${DOC}`, [{ text: `${TAG} ${said}` }], source) };
    };
    return { brief, briefPage: briefPage!, briefRow, section, briefOf, search, rowOf, pages: pages.map((p) => p.write) };
}

// @lesson -- red with the writes a source's derived writes name added after its own, as many as the call still holds (derivedWrite.ts,
// sourceWrites and withinSourceBudget): a section of one page more is read, its call carrying the brief without its page, and the record
// masks the body's fifth form as another identity.
test('@lesson a records call over a section of MAX_SOURCE_WRITES - 3 pages and a brief whose page alone holds a body\'s fifth form carries that page, and its record keeps the body\'s tag, in English and in Italian; with one page more the section is past the stage\'s budget and read without the brief, with two more the masker refuses the call whole; a brief whose write names no page loses the fifth form to another identity', async () => {
    for (const { forms, said } of LANGUAGES) {
        const d = await document(forms, said);
        assert.deepEqual(d.brief.write.sources, [d.briefPage.write.ns], 'the brief\'s write names its page');
        const within = d.section(MAX_SOURCE_WRITES - 3);
        assert.equal(within.within, true);
        const { results, write } = await within.send();
        assert.deepEqual([within.sent().length, within.sent().at(-1)], [MAX_SOURCE_WRITES - 1, d.briefPage.write.ns], 'the section\'s pages, the brief, then its page');
        assert.equal((results[0] as { masked: string }).masked, `${TAG} ${said}`, forms[4]);
        assert.deepEqual(write.sources, within.sent(), 'the write saved names every write the call carried');
        // One page more: the brief and its page do not fit beside the section within the stage's budget, so the stage reads the section
        // without the brief, its own pages alone (stageThree.ts). Two more: past the masker's writes, the call sent is refused whole.
        const past = d.section(MAX_SOURCE_WRITES - 2);
        assert.deepEqual([past.within, past.alone], [false, true]);
        const refused = d.section(MAX_SOURCE_WRITES - 1);
        await assert.rejects(refused.send(), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'source_too_large');
        assert.deepEqual([refused.sent().length, refused.sent().at(-1)], [MAX_SOURCE_WRITES + 1, d.briefPage.write.ns], 'the brief sent with its page');
        // The control: a brief whose write names no page, the same section: the fifth form found in no write, another identity.
        const masked = ((await d.section(MAX_SOURCE_WRITES - 3, []).send()).results[0] as { masked: string }).masked;
        assert.ok(/^\[ORGANIZATION_[0-9a-f]{16}\] /u.test(masked) && !masked.includes(BODY), masked);
    }
});

// @lesson -- red with a stage's source weighed up to the masker's writes (derivedWrite.ts, withinSourceBudget): a brief of every page, or a
// record beside it, is saved naming as many writes as a call carries, which a search shown it cannot carry beside its own: the text
// left out, the agent's words split from the body or losing its tag, or the text sent without a write it names.
test('@lesson the brief of the most pages and the record of the widest section a stage weighs within its budget are each kept by an agent\'s search shown it alone, with its own write and every write it names, the agent\'s words keeping the body\'s tag, its fifth form and the tag, in English and in Italian; the stage\'s budget one write fewer than a call carries', async () => {
    for (const { forms, said } of LANGUAGES) {
        const d = await document(forms, said);
        const counts = Array.from({ length: MAX_SOURCE_WRITES }, (_, n) => n + 1);
        // The brief of the first pages, as many as the stage weighs within its budget, the body on the first.
        const most = counts.filter((n) => d.briefOf(n).within).at(-1)!;
        const wide = await d.briefOf(most).send();
        const briefRow = d.rowOf(derivedFamily(DOC, most, 'brief'), wide.write);
        const briefText = (wide.results[0] as { masked: string }).masked;
        // The record of the widest section the stage reads with the brief of the first page, which names that page.
        const widest = counts.filter((n) => d.section(n).within).at(-1)!;
        const record = await d.section(widest).send();
        const recordRow = d.rowOf(derivedFamily(DOC, 1, `records:${widest}:0`), record.write);
        const recordText = (record.results[0] as { masked: string }).masked;
        for (const words of [`${forms[4]} ${said}`, `What did ${TAG} decide?`]) {
            const overBrief = await d.search({ kind: 'brief', documentId: DOC }, briefText, briefRow, d.pages, words);
            assert.equal(overBrief.masked, words.replace(forms[4]!, TAG), words);
            assert.deepEqual([overBrief.texts, overBrief.writes], [[briefText], [briefRow.ns, ...briefRow.sources]], 'the brief, its write, then every page it names');
            const overRecord = await d.search({ kind: 'record', clusterId: SPACE, memoryId: 'rec-1' }, recordText, recordRow, [...d.pages, d.briefRow], words);
            assert.equal(overRecord.masked, words.replace(forms[4]!, TAG), words);
            assert.deepEqual([overRecord.texts, overRecord.writes], [[recordText], [recordRow.ns, ...recordRow.sources]], 'the record, its write, then every write it names');
        }
        assert.deepEqual([most, briefRow.sources.length, widest, recordRow.sources.length], [MAX_SOURCE_WRITES - 1, MAX_SOURCE_WRITES - 1, MAX_SOURCE_WRITES - 3, MAX_SOURCE_WRITES - 1]);
    }
});
