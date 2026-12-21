// One project of the corpus through the product, in one order: a world of its own -- its own scratch database, its own project's root and
// registry, so no project hands another its known names --, each document sent whole by the client in turn and its stages and its identity
// step run to their end before the next, the classes the step published then kept; once the last is in, the step computed again from
// scratch, its cache emptied; then every page read back from the store, as the product holds it, and its tags placed on its clear text;
// then each question asked through the search route, as the core asks the masker. Given a project's briefs written apart (summaries.ts),
// each document's second stage is answered with its own, and its derived write read back as a page is, with what the agent's first
// completion would carry after each question's first search (derived.ts). The doubles stand only for the extraction model and the vectors.

import type { TestContext } from 'node:test';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { decodeBase64url } from '../../packages/anchor/src/index.ts';
import { parseTags } from '../../packages/gbtag/src/index.ts';
import { envelopeProof, generateReplyKey, ingestDocument, openReply, type DocumentRequest } from '../../packages/client/src/index.ts';
import type { DerivedSourceWrite, QuestionMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import type { SourceText } from '../../services/core/src/answer/source.ts';
import { shownKey } from '../../services/core/src/answer/reads.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { textsOf } from '../../services/core/src/ingest/document/derived.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble } from '../../packages/model-client/src/testing/transport.ts';
import { readAgentContext, readNamedWrites, readPassages, readSearchSource, type StoreRead } from '../../services/core/src/repositories/storeReads.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { openFamilyDictionary } from '../../services/masker/src/codec/gbc1.ts';
import { openContinuation } from '../../services/masker/src/custody/gbcap.ts';
import type { JudgePort } from '../../services/masker/src/judge/port.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import type { NerDoubleOptions } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { archivesOf } from '../sealed/testing/steps.ts';
import { worldStageAnswer } from '../sealed/testing/worker.ts';
import { PROJECT, SEARCH_TARGET, SPACE, SUBJECT, newMemoryId, sealedWorld, type SealedWorld } from '../sealed/testing/world.ts';
import type { Generation } from './breaks.ts';
import type { Document, Group, Project } from './corpus.ts';
import { identitiesOf, type Occurrence } from './identity.ts';
import { placePage, placeQuestion, readCounts, type Placed } from './read.ts';
import { contentBytes, kindBytes, type KindBytes } from './archiveBytes.ts';
import { g3Of, sealedOf, type G3 } from './g3.ts';
import { replayOf, type Replay, type Snapshot } from './replay.ts';
import type { Mention, PageRead } from './score.ts';
import { briefAnswer, briefText, type Summary } from './summaries.ts';
import { briefsOf, firstCompletion, firstShown, namedIn, type BriefCounts, type BriefItem, type BriefLinks, type LeftOut } from './derived.ts';

export type Order = 'forward' | 'reversed';

/** What a project's run read back and what it lost, by reason: counts only, never a text. */
export type ProjectRun = {
    readonly project: string; readonly group: Group; readonly order: Order;
    readonly pages: PageRead[]; readonly questions: PageRead[];
    readonly counts: Record<string, number>;
    /** What was not read, by id and reason: a document refused or lost, a page lost or unaligned, a question unread. */
    readonly lost: ReadonlyArray<{ readonly id: string; readonly reason: string }>;
    readonly ms: { readonly world: number; readonly ingest: number; readonly stages: number; readonly read: number; readonly questions: number; readonly model: number };
    /** The run replayed after each document, under each step's classes, or its tags where no step ran (replay.ts). */
    readonly replay: Replay;
    /**
     * The identity step's: its work on arrival -- the readings its cache kept, its slices, the judge's passes asked and those its cache
     * answered -- and the same of the step computed again from scratch, apart; G3 on its world.
     */
    readonly step: {
        readonly readings: number; readonly slices: number; readonly passes: number; readonly cached: number; readonly modelMs: number;
        readonly whole: { readonly slices: number; readonly passes: number; readonly cached: number; readonly modelMs: number }; readonly g3: G3;
        /** Its sealed rows on arrival, by kind, under the two paddings (archiveBytes.ts). */
        readonly archives: Readonly<Record<'judgment' | 'proposal' | 'node' | 'state', KindBytes>>;
        /** The name keys of the generation the questions read, the step's from scratch (nameRowsOf). */
        readonly names: NameRows;
    } | null;
    /** The generation the run's identities come from, the step's from scratch, with its threshold and its scores; none where no step kept one. */
    readonly generation: Generation | null;
    /** Where the project's briefs were written apart: what their names came to, what each question's first completion would leave out. */
    readonly derived?: DerivedRun;
};

/**
 * The measurement on derived text of a project in one order: each name of its briefs and what it came to, counted, and of each question
 * whose first search the reply opens, what the agent's first completion would carry of the writes its shown texts name (`leftOut`), and
 * the same were each brief to name only the pages that hold a tag it shows (`proposal`).
 */
export type DerivedRun = {
    readonly briefs: { readonly read: number; readonly unaligned: number; readonly counts: BriefCounts; readonly links: BriefLinks; readonly items: readonly BriefItem[] };
    readonly searches: ReadonlyArray<{ readonly question: string; readonly found: number; readonly briefs: number; readonly leftOut: LeftOut; readonly proposal: LeftOut }>;
};

/**
 * The name keys the project's newest generation publishes (services/masker/src/identity/names.ts): its rows, its classes, the least and
 * the most rows a class holds, their columns' bytes, and the table's on disk with every generation kept, its index's among them.
 */
export type NameRows = { readonly rows: number; readonly classes: number; readonly least: number; readonly most: number; readonly bytes: number; readonly disk: number };

/** The newest generation's name keys, each counted under its class's root. */
async function nameRowsOf(world: SealedWorld): Promise<NameRows> {
    const [row] = await world.h.scratch.sql<Array<NameRows>>`
        WITH g AS (SELECT COALESCE(max(generation), 0) AS generation FROM core.identity_generations WHERE project_id = ${PROJECT}),
        n AS (SELECT n.key, n.entity_id, COALESCE(r.root_id, n.entity_id) AS root, octet_length(n.project_id) + 8 + octet_length(n.key) + octet_length(n.entity_id) AS bytes
            FROM core.identity_names n JOIN g ON n.generation = g.generation
            LEFT JOIN core.identity_roots r ON r.project_id = n.project_id AND r.generation = n.generation AND r.entity_id = n.entity_id
            WHERE n.project_id = ${PROJECT}),
        c AS (SELECT root, count(*) AS rows FROM n GROUP BY root)
        SELECT (SELECT count(*) FROM n)::int AS rows, (SELECT count(*) FROM c)::int AS classes, COALESCE((SELECT min(rows) FROM c), 0)::int AS least,
            COALESCE((SELECT max(rows) FROM c), 0)::int AS most, COALESCE((SELECT sum(bytes) FROM n), 0)::int AS bytes,
            pg_total_relation_size('core.identity_names')::int AS disk`;
    return row!;
}

/** The classes of the project's newest generation, each identity linked under its root: what a request reads at that moment. */
async function snapshotOf(world: SealedWorld): Promise<Snapshot> {
    const rows = await world.h.scratch.sql<Array<{ generation: string; entity_id: string | null; root_id: string | null }>>`
        SELECT g.generation::text AS generation, r.entity_id, r.root_id
        FROM (SELECT COALESCE(max(generation), 0) AS generation FROM core.identity_generations WHERE project_id = ${PROJECT}) g
        LEFT JOIN core.identity_roots r ON r.project_id = ${PROJECT} AND r.generation = g.generation`;
    return { generation: Number(rows[0]?.generation ?? 0), roots: new Map(rows.flatMap((r) => (r.entity_id === null ? [] : [[r.entity_id, r.root_id!] as const]))) };
}

/**
 * The generation the run's identities come from, the newest, of classes `newest`, with the threshold and the scores of the step that
 * published it: each generation of a world here is a step's, its state kept, the last the newest's.
 */
async function generationOf(world: SealedWorld, newest: Snapshot): Promise<Generation | null> {
    const state = (await archivesOf(world)).states.at(-1);
    return state === undefined ? null : { roots: newest.roots, threshold: state.threshold, scores: state.scores };
}

/** The world's sealed rows by kind, each opened for its content's length alone (archiveBytes.ts). */
async function archiveBytesOf(world: SealedWorld): Promise<NonNullable<ProjectRun['step']>['archives']> {
    const a = await archivesOf(world);
    return {
        judgment: kindBytes(a.judgments.map(contentBytes)), proposal: kindBytes(a.proposals.map(contentBytes)), node: kindBytes(a.nodes.map(contentBytes)),
        state: kindBytes(a.states.map(contentBytes)),
    };
}

/** The model, timed: each detect call's time added to the run's share of the model. */
function timedModel(ner: NerPort, spent: { ms: number }): NerPort {
    return {
        identity: ner.identity, maxChars: ner.maxChars,
        async detect(texts, signal) {
            const t0 = performance.now();
            try { return await ner.detect(texts, signal); } finally { spent.ms += performance.now() - t0; }
        },
    };
}

/**
 * A project's measurement on derived text, once its identities are read: its briefs' names against its pages' measured mentions, and of each
 * question what the agent's first completion would carry of the rows shown before it, read as it reads them (answer/source.ts).
 */
async function derivedOf(world: SealedWorld, read: StoreRead, key: Uint8Array, run: {
    readonly project: Project; readonly documents: readonly Document[]; readonly summaries: ReadonlyMap<string, Summary>; readonly truth: readonly Mention[];
    readonly pages: readonly PageRead[]; readonly briefs: readonly PageRead[]; readonly read: number; readonly unaligned: number;
    readonly searches: ReadonlyArray<{ readonly id: string; readonly masked: string; readonly found: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number; readonly brief: unknown }> }>;
    readonly roots: ReadonlyMap<string, string>;
}): Promise<DerivedRun> {
    const db = world.h.database.db;
    const truth = run.documents.flatMap((d) => (run.summaries.has(d.id) ? briefText(run.summaries.get(d.id)!).truth : []));
    const scored = briefsOf(truth, run.briefs, run.truth, run.pages);
    const classOf = (id: string) => run.roots.get(id) ?? id;
    const forms = new Map<string, ReadonlyMap<string, readonly string[]>>();
    const formsOf = async (writes: ReadonlyMap<string, DerivedSourceWrite>) => {
        for (const w of writes.values()) {
            if (forms.has(w.namespace)) continue;
            const d = openFamilyDictionary(key, { workspace: PROJECT, space: w.space, family: w.memoryId, namespace: w.namespace }, w.dictionary.map((piece) => decodeBase64url(piece) as Uint8Array));
            const byId = new Map<string, string[]>();
            for (const f of d.forms) if (f.form !== null) byId.set(f.id, [...(byId.get(f.id) ?? []), f.form]);
            forms.set(w.namespace, byId);
        }
        return forms;
    };
    const tier3In = (text: string) => parseTags(text).flatMap((tag) => (tag.kind === 'tier3' ? [tag.namespace] : []));
    const own = (namespace: string | null, text: string) => [...new Set([...(namespace === null ? [] : [namespace]), ...tier3In(text)])];
    const searches: Array<DerivedRun['searches'][number]> = [];
    const context = (await readAgentContext(db, { ...read, space: SPACE, lists: true })).documents.map((d) => d.documentId);
    for (const f of run.searches) {
        const rows = firstShown(f.found as unknown as Parameters<typeof firstShown>[0], context).rows;
        const source = await readSearchSource(db, {
            ...read, lines: [], records: [],
            passages: rows.flatMap((r) => (r.kind === 'passage' ? [{ documentId: r.documentId, ordinal: r.ordinal }] : [])),
            briefs: rows.flatMap((r) => (r.kind === 'brief' ? [r.documentId] : [])),
        });
        const texts = (proposal: ReadonlyMap<string, readonly string[]> | null) => {
            const out = new Map<string, readonly SourceText[]>();
            for (const p of source.passages) {
                out.set(shownKey({ kind: 'passage', documentId: p.documentId, ordinal: p.ordinal }), [{ text: p.text, entries: p.entries, namespaces: own(p.namespace, p.text), clear: p.clear }]);
            }
            for (const b of source.briefs) {
                out.set(shownKey({ kind: 'brief', documentId: b.documentId }), textsOf(b.brief).map(({ text }) => ({
                    text, entries: b.entries, namespaces: own(b.namespace, text), named: proposal?.get(b.documentId) ?? b.named, clear: b.clear })));
            }
            return out;
        };
        const asIs = texts(null);
        const all = namedIn(asIs);
        const writes = new Map((all.length === 0 ? [] : (await readNamedWrites(db, { ...read, namespaces: all })).writes).map((w) => [w.namespace, w] as const));
        const known = await formsOf(writes);
        const replayed = (t: ReadonlyMap<string, readonly SourceText[]>) => firstCompletion(rows, t, writes, f.masked, known, classOf);
        // Each brief naming only the writes that hold an identity whose tag its texts show: the proposal, beside the briefs as they stand.
        const holding = new Map(source.briefs.map((b) => {
            const tags = new Set(textsOf(b.brief).flatMap(({ text }) => parseTags(text).flatMap((tag) => (tag.kind === 'tier12' ? [tag.id] : []))));
            return [b.documentId, b.named.filter((ns) => [...(known.get(ns)?.keys() ?? [])].some((id) => tags.has(id)))] as const;
        }));
        searches.push({ question: f.id, found: f.found.length, briefs: source.briefs.length, leftOut: replayed(asIs), proposal: replayed(texts(holding)) });
    }
    return { briefs: { read: run.read, unaligned: run.unaligned, counts: scored.counts, links: scored.links, items: scored.items }, searches };
}

/** A document's id for the client, the same for the same project's document in every run: `pdf_` and 16 hex of its names. */
export const sourceDocOf = (project: string, doc: string): string => `pdf_${createHash('sha256').update(`${project}\u0000${doc}`).digest('hex').slice(0, 16)}`;

type Rows = Awaited<ReturnType<typeof readPassages>>['rows'];

async function allPassages(world: SealedWorld, read: StoreRead): Promise<Rows> {
    const out: Rows = [];
    let after: Parameters<typeof readPassages>[1]['take'] = undefined;
    for (;;) {
        const page = await readPassages(world.h.database.db, { ...read, take: { ...(after ?? {}), rows: 1000 } });
        out.push(...page.rows);
        if (page.next === null) return out;
        after = { after: page.next };
    }
}

function bump(counts: Record<string, number>, key: string, by = 1): void {
    counts[key] = (counts[key] ?? 0) + by;
}

/** A page as stored once its document is in: its passages' texts in order, and the write it was masked in. */
type Stored = { readonly doc: Document; readonly number: number; readonly label: string; readonly clear: string; readonly documentId: string; texts: string[] };

/** One project in one order, through a world of its own; `ner` is the real model's port, or `double` the masker's double's names. */
export async function driveProject(
    t: TestContext, project: Project, order: Order,
    model: ({ readonly ner: NerPort } | { readonly double: NerDoubleOptions }) & {
        readonly judge?: JudgePort; readonly truth?: readonly Mention[]; readonly scores?: ReadonlySet<string>; readonly summaries?: ReadonlyMap<string, Summary>;
    },
): Promise<ProjectRun> {
    const spent = { ms: 0 };
    const t0 = performance.now();
    const judge = model.judge === undefined ? {} : { judge: model.judge };
    const world = await sealedWorld(t, 'ner' in model ? { ner: timedModel(model.ner, spent), ...judge } : { double: model.double, ...judge });
    const work = { slices: 0, passes: 0, cached: 0, modelMs: 0 };
    world.hooks.onSlice = (_request, answer) => {
        work.slices += 1;
        work.passes += answer.counts.passes;
        work.cached += answer.counts.cached;
        work.modelMs += answer.counts.modelMs;
    };
    const snapshots: Array<Snapshot | null> = [];
    const session = await world.signIn();
    // A document's brief call answered with its brief written apart, where the run has one: the document in ingest is the one its stage reads.
    let current: Summary | undefined;
    const briefed = providerDouble((attempt) => (attempt.caller.startsWith(BRIEF_CALLER) && current !== undefined ? { text: JSON.stringify(briefAnswer(current)) }
        : worldStageAnswer(attempt)));
    const worker = await world.worker(t, model.summaries === undefined ? {} : { models: { transport: briefed, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const msWorld = performance.now() - t0;
    const read: StoreRead = { reader: { kind: 'subject', subject: SUBJECT }, scope: { projectId: PROJECT, clusterIds: [SPACE] } };
    const idRead = { db: world.h.database.db, projectId: PROJECT };
    const send = async (request: DocumentRequest) => {
        const response = await fetch(`${world.server.url}${request.target}`, { method: request.method, headers: request.headers, body: request.body });
        const text = await response.text();
        return { status: response.status, headers: response.headers, body: text === '' ? {} : JSON.parse(text) as Record<string, unknown> };
    };
    const counts: Record<string, number> = {};
    const lost: Array<{ id: string; reason: string }> = [];
    const stored: Stored[] = [];
    const seen = new Set<string>();
    const ms = { ingest: 0, stages: 0, read: 0, questions: 0 };
    const documents: readonly Document[] = order === 'forward' ? project.documents : [...project.documents].reverse();
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
    let ended = 0;
    try {
        for (const doc of documents) {
            bump(counts, 'documents');
            bump(counts, 'pages', doc.pages.length);
            const memoryIds = doc.pages.map(() => newMemoryId());
            current = model.summaries?.get(doc.id);
            let t1 = performance.now();
            let refused = false;
            try {
                await ingestDocument({
                    origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress,
                    sourceDoc: sourceDocOf(project.id, doc.id), whole: true, send,
                    pages: doc.pages.map((p, i) => ({ content: p.text, number: i + 1, memoryId: memoryIds[i]! })),
                    wait: async (wait) => { world.h.clock.advance(wait); }, now: world.h.clock.now,
                });
            } catch (error) {
                const reason = `documents refused: ${(error as { code?: string }).code ?? (error as Error).name}`;
                bump(counts, reason);
                lost.push({ id: doc.id, reason });
                refused = true;
            }
            ms.ingest += performance.now() - t1;
            t1 = performance.now();
            const endings = await worker.settled();
            for (const e of endings.slice(ended)) {
                bump(counts, `stages ${e.state}`);
                if (e.state !== 'succeeded') bump(counts, 'stages not succeeded');
                // A stage that failed or was refused, by the name its outcome gives its failure and its code: an error's, never a text.
                const why = e.outcome as { readonly failure?: string; readonly reason?: string; readonly code?: string } | undefined;
                if (e.state === 'failed' || e.state === 'refused') bump(counts, `stages ${e.state}: ${[why?.failure ?? why?.reason ?? 'unsaid', why?.code].filter(Boolean).join(' ')}`);
            }
            ended = endings.length;
            snapshots.push(model.judge === undefined ? null : await snapshotOf(world));
            ms.stages += performance.now() - t1;
            t1 = performance.now();
            const rows = (await allPassages(world, read)).filter((r) => !seen.has(r.documentId));
            const ids = [...new Set(rows.map((r) => r.documentId))];
            for (const id of ids) seen.add(id);
            if (ids.length === 0 && refused) continue;
            if (ids.length !== 1) {
                const reason = ids.length === 0 ? 'documents lost' : 'documents read as several';
                bump(counts, reason);
                lost.push({ id: doc.id, reason });
                continue;
            }
            bump(counts, 'documents read');
            for (const [i, page] of doc.pages.entries()) {
                const mine = rows.filter((r) => r.page === i + 1).sort((a, b) => a.ordinal - b.ordinal);
                stored.push({ doc, number: i + 1, label: page.label, clear: page.text, documentId: ids[0]!, texts: mine.map((r) => r.text) });
            }
            ms.read += performance.now() - t1;
        }
        // The step computed again from scratch once the last document is in, its cache emptied: its readings counted first, then asked again.
        let readings = 0;
        let again: Snapshot | null = null;
        let generation: Generation | null = null;
        let archives: NonNullable<ProjectRun['step']>['archives'] | null = null;
        let nameRows: NameRows | null = null;
        const arrival = { ...work };
        if (model.judge !== undefined) {
            readings = (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.identity_judgments WHERE project_id = ${PROJECT}`)[0]!.n;
            archives = await archiveBytesOf(world);
            await world.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
            await world.h.scratch.sql`DELETE FROM core.identity_proposals WHERE project_id = ${PROJECT}`;
            await world.h.scratch.sql`DELETE FROM core.identity_keys WHERE project_id = ${PROJECT}`;
            await world.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
            await worker.settled();
            again = await snapshotOf(world);
            generation = await generationOf(world, again);
            nameRows = await nameRowsOf(world);
        }
        // Every page read again once the last document is in and no job is left: what the product holds then is what its identities are
        // read from, each passage with the namespace of the write it was cut from, as the store names it.
        const t1 = performance.now();
        const left = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE state IN ('queued', 'running', 'held')`;
        bump(counts, 'jobs left before the read', left[0]!.n);
        const keys = await allPassages(world, read);
        const final = keys.length === 0 ? [] : (await readSearchSource(world.h.database.db, {
            ...read, passages: keys.map((r) => ({ documentId: r.documentId, ordinal: r.ordinal })), lines: [], briefs: [], records: [],
        })).passages;
        const namespaceOf = new Map<string, Set<string>>();
        for (const s of stored) {
            const mine = final.filter((r) => r.documentId === s.documentId && r.page === s.number).sort((a, b) => a.ordinal - b.ordinal);
            if (JSON.stringify(mine.map((r) => r.text)) !== JSON.stringify(s.texts)) bump(counts, 'pages rewritten after their ingest');
            s.texts = mine.map((r) => r.text);
            namespaceOf.set(`${s.documentId}/${s.number}`, new Set(mine.map((r) => r.namespace).filter((n): n is string => n !== null)));
        }
        const namespaces = [...new Set([...namespaceOf.values()].flatMap((x) => [...x]))];
        const writes = namespaces.length === 0 ? [] : (await readNamedWrites(world.h.database.db, { ...read, namespaces })).writes;
        const placedPages: Array<{ s: Stored; placed: Placed[] }> = [];
        for (const s of stored) {
            const id = `${s.doc.id}/${s.label}`;
            if (s.texts.length === 0 && s.clear.trim() !== '') { bump(counts, 'pages lost'); lost.push({ id, reason: 'pages lost' }); continue; }
            const named = [...(namespaceOf.get(`${s.documentId}/${s.number}`) ?? [])];
            const write = named.length === 1 ? writes.find((w) => w.namespace === named[0]) : undefined;
            let placement: ReturnType<typeof placePage>;
            if (s.texts.length === 0) placement = { placed: [] };
            else if (named.length > 1) placement = { unaligned: 'a page cut from several writes' };
            else if (write === undefined) placement = { unaligned: 'no stored write for the page' };
            else {
                const d = openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: write.memoryId, namespace: write.namespace },
                    write.dictionary.map((p) => decodeBase64url(p) as Uint8Array));
                placement = placePage(s.clear, s.texts, { ...d, namespace: write.namespace });
            }
            if ('unaligned' in placement) {
                bump(counts, `pages unaligned: ${placement.unaligned}`);
                lost.push({ id, reason: `pages unaligned: ${placement.unaligned}` });
                continue;
            }
            for (const [key, by] of Object.entries(readCounts(placement.placed))) bump(counts, key, by);
            placedPages.push({ s, placed: placement.placed });
        }
        // The names the pages show, each a name's tag's clear text: what G3 looks for where the step keeps and says something.
        const names = new Set(placedPages.flatMap((p) => p.placed.filter((x) => /^\[(?:PERSON|ORGANIZATION|LOCATION)_/u.test(x.tag)).map((x) => p.s.clear.slice(x.start, x.end))));
        ms.read += performance.now() - t1;
        const t2 = performance.now();
        const placedQuestions: Array<{ id: string; placed: Placed[]; keys: QuestionMaskAnswer['nameKeys'] }> = [];
        // Each question's first search, its rows as the reply opens them, for the agent's first completion (derived.ts).
        const firstSearches: Array<{ id: string; masked: string; found: Array<{ documentId: string; ordinal: number; brief: unknown }> }> = [];
        for (const q of project.questions) {
            bump(counts, 'questions');
            let asked: QuestionMaskAnswer | null = null;
            world.hooks.onQuestion = (_request, answer) => { asked = answer; };
            const replyKey = await generateReplyKey();
            const envelope = await world.seal(session.bearer, { question: q.text, spaces: [SPACE] }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
            const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
            const answered = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
            const answer = asked as QuestionMaskAnswer | null;
            if (answered.status !== 200 || answer === null) { bump(counts, `questions refused: ${answered.status}`); lost.push({ id: q.id, reason: 'questions refused' }); continue; }
            if (model.summaries !== undefined) {
                const reply = await openReply(JSON.stringify(answered.body), { replyKey, operationId: 'search', proof });
                const body = reply.ok ? JSON.parse(new TextDecoder().decode(reply.plaintext)) as { data?: unknown } : {};
                const rows = Array.isArray(body.data) ? body.data as Array<Record<string, unknown>> : [];
                if (!reply.ok) bump(counts, 'first searches unopened');
                firstSearches.push({ id: q.id, masked: answer.masked, found: rows.map((r) => ({ documentId: String(r.documentId), ordinal: Number(r.ordinal), brief: r.brief ?? null })) });
            }
            // What the question's masking did with its readings, by verdict: a name dropped there stays in clear in the question.
            for (const [k, v] of Object.entries(answer.counts)) if (!k.startsWith('vocabulary')) bump(counts, `question readings: ${k}`, v);
            const opened = openContinuation(answer.continuation, (kid) => world.masker.custody.continuationKey(kid), world.h.clock.now(), { op: 'search', ph: 'rehydrate' });
            if (!opened.ok) { bump(counts, `questions unopened: ${opened.code}`); lost.push({ id: q.id, reason: 'questions unopened' }); continue; }
            const material = opened.body.material;
            const placement = placeQuestion(q.text, answer.masked, { forms: material.dictionary.forms, tier3: material.dictionary.tier3, namespace: material.namespace });
            if ('unaligned' in placement) { bump(counts, `questions unaligned: ${placement.unaligned}`); lost.push({ id: q.id, reason: 'questions unaligned' }); continue; }
            bump(counts, 'questions read');
            // Its names' keys, each by its tag's id.
            placedQuestions.push({ id: q.id, placed: placement.placed, keys: answer.nameKeys });
        }
        ms.questions = performance.now() - t2;
        // Each brief written apart, as its document's derived write holds it, placed on its strings in the order the masker read them.
        const placedBriefs: Array<{ doc: Document; placed: Placed[] }> = [];
        let briefsUnaligned = 0;
        const summarized = model.summaries === undefined ? [] : [...new Map(stored.filter((s) => model.summaries!.has(s.doc.id)).map((s) => [s.documentId, s.doc])).entries()];
        if (summarized.length > 0) {
            const source = await readSearchSource(world.h.database.db, { ...read, passages: [], lines: [], briefs: summarized.map(([id]) => id), records: [] });
            const own = source.briefs.flatMap((b) => (b.namespace === null ? [] : [b.namespace]));
            const briefWrites = own.length === 0 ? [] : (await readNamedWrites(world.h.database.db, { ...read, namespaces: own })).writes;
            for (const [documentId, doc] of summarized) {
                const b = source.briefs.find((x) => x.documentId === documentId);
                const w = b === undefined ? undefined : briefWrites.find((x) => x.namespace === b.namespace);
                const { strings, text } = briefText(model.summaries!.get(doc.id)!);
                const masked = b === undefined ? [] : textsOf(b.brief).map((x) => x.text);
                if (b === undefined || w === undefined || masked.length !== strings.length) { briefsUnaligned += 1; bump(counts, 'briefs unaligned'); continue; }
                const d = openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: w.memoryId, namespace: w.namespace }, w.dictionary.map((piece) => decodeBase64url(piece) as Uint8Array));
                const placement = placePage(text, masked, { ...d, namespace: w.namespace });
                if ('unaligned' in placement) { briefsUnaligned += 1; bump(counts, `briefs unaligned: ${placement.unaligned}`); continue; }
                placedBriefs.push({ doc, placed: placement.placed });
            }
        }
        // The identities, of every page, every question and every brief at once, as the product's read gives them after the last document.
        const occurrences: Occurrence[] = [
            ...placedPages.flatMap((p) => p.placed.map((x, index) => ({ project: project.id, doc: p.s.doc.id, page: p.s.label, index, tag: x.tag, linked: x.linked, detected: x.detected, question: false }))),
            ...placedQuestions.flatMap((q) => q.placed.map((x, index) => ({ project: project.id, doc: q.id, page: '0', index, tag: x.tag, linked: x.linked, detected: x.detected, question: true,
                keys: q.keys.filter((k) => k.id === /_([0-9a-f]{16})\]$/u.exec(x.tag)?.[1]).map((k) => k.key) }))),
            ...placedBriefs.flatMap((b) => b.placed.map((x, index) => ({ project: project.id, doc: b.doc.id, page: 'brief', index, tag: x.tag, linked: x.linked, detected: x.detected, question: false }))),
        ];
        const identities = await identitiesOf(idRead, occurrences);
        if (identities.length !== occurrences.length) throw new Error('the identity function gave another number of identities than of occurrences');
        let at = 0;
        const nodeOf = (tag: string) => /^\[(?:PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_([0-9a-f]{16})\]$/u.exec(tag)?.[1] ?? null;
        const take = (placed: readonly Placed[], prefix: string) => placed.map((x) => {
            const i = identities[at++] ?? null;
            return { start: x.start, end: x.end, identity: i?.id ?? null, ...(i === null ? {} : { type: i.type }), ...(i?.reaches === undefined ? {} : { reaches: i.reaches }),
                node: nodeOf(x.tag), key: `${prefix}/${x.start}/${x.end}` };
        });
        const pages: PageRead[] = placedPages.map((p) => ({ project: project.id, doc: p.s.doc.id, page: p.s.label, spans: take(p.placed, `${project.id}/${p.s.doc.id}/${p.s.label}`) }));
        const questions: PageRead[] = placedQuestions.map((q) => ({ project: project.id, doc: q.id, page: '0', spans: take(q.placed, `${project.id}/${q.id}`) }));
        const briefs: PageRead[] = placedBriefs.map((b) => ({ project: project.id, doc: b.doc.id, page: 'brief', spans: take(b.placed, `${project.id}/${b.doc.id}/brief`) }));
        // The pages again, each span under its tag's own id, for the replay to put under each step's classes.
        const tagged: PageRead[] = placedPages.map((p) => ({
            project: project.id, doc: p.s.doc.id, page: p.s.label,
            spans: p.placed.map((x) => ({ start: x.start, end: x.end, identity: nodeOf(x.tag), key: `${project.id}/${p.s.doc.id}/${p.s.label}/${x.start}/${x.end}` })),
        }));
        const replay = replayOf((model.truth ?? []).filter((m) => m.project === project.id), tagged, documents.map((d) => d.id), snapshots, again);
        let step: ProjectRun['step'] = null;
        if (model.judge !== undefined) {
            const { instructions } = await model.judge.identity(t.signal);
            step = {
                readings, ...arrival,
                whole: { slices: work.slices - arrival.slices, passes: work.passes - arrival.passes, cached: work.cached - arrival.cached, modelMs: work.modelMs - arrival.modelMs },
                g3: g3Of(await world.everything(), model.scores ?? new Set(), names, [instructions.judge, instructions.propose], sealedOf(await archivesOf(world))),
                archives: archives!, names: nameRows!,
            };
        }
        const derived = model.summaries === undefined ? undefined : await derivedOf(world, read, key, {
            project, documents, summaries: model.summaries, truth: (model.truth ?? []).filter((m) => m.project === project.id), pages, briefs,
            read: placedBriefs.length, unaligned: briefsUnaligned, searches: firstSearches, roots: (again ?? snapshots.at(-1))?.roots ?? new Map<string, string>(),
        });
        world.h.log.clear();
        return { project: project.id, group: project.group, order, pages, questions, counts, lost, ms: { world: msWorld, ...ms, model: spent.ms }, replay, step, generation,
            ...(derived === undefined ? {} : { derived }) };
    } finally {
        key.fill(0);
        await worker.close();
    }
}
