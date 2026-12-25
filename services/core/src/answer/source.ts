// The source of a search's answer's maskings, the masker's completions (packages/masker-wire, completion.ts): the texts of the rows its
// replies showed, each read once -- the first search's by the search's one statement, with their units' entries and their writes'
// dictionaries and wraps (repositories/passageSearch.ts, searchPassagesAnswering), those a later read showed in two statements where any
// is unread (repositories/storeReads.ts, readSearchSource and readNamedWrites) --, packed the newest first within the masker's bounds in
// public counts alone (sourceWithin), a chat turn's conversation's last messages first; and each completion's request, its binding, scope
// and registry beside the source. A line a computation's notice named is never a source (reads.ts, ShownRows).

import type { Executor } from '../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import {
    MASKER_CALL_MAX_BYTES, MAX_CONTINUATION_CHARS, MAX_SOURCE_UNITS, MAX_SOURCE_WRITES, bodyBytesOf, entriesKey, type CompletionModelCall, type CompletionRequest,
    type DerivedSourceWrite, type RecordBinding, type ToolCatalog, type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import { textsOf } from '../ingest/document/derived.ts';
import { macsOf } from '../ingest/document/derivedWrite.ts';
import type { FoundSource } from '../repositories/passageSearch.ts';
import { readNamedWrites, readSearchSource, type StoreRead } from '../repositories/storeReads.ts';
import { shownKey, type ShownRow, type ShownRows } from './reads.ts';

/**
 * A source's text as a completion sends it: its text, its unit's entries, and the writes it names, its own first; a brief's or a record's,
 * those its derived write names in its turn; and whether its reader reads its row in clear, which a release's tie alone reads.
 */
export type SourceText = {
    readonly text: string; readonly entries: readonly string[]; readonly namespaces: readonly string[]; readonly named?: readonly string[]; readonly clear: boolean;
    /** A typed record's lines, bound to its record: proved by its digest, its entries none. */
    readonly record?: Omit<RecordBinding, 'at'>;
};

/** A source at the most, in public counts: its texts' units with the request's question, the writes they name, its call's bytes. */
export type SourceBounds = { readonly units: number; readonly writes: number; readonly bodyBytes: number };

/** The masker's bounds on a source, the body's whole for it: a completion takes its other members off the body's (RequestSource.request). */
export const SOURCE_BOUNDS: SourceBounds = Object.freeze({ units: MAX_SOURCE_UNITS, writes: MAX_SOURCE_WRITES, bodyBytes: MASKER_CALL_MAX_BYTES });

/**
 * The source of a completion: the texts of the rows shown, the newest first, each once, as many as `bounds` hold in public counts alone --
 * their units with the masked `question`, as the masker counts them; their writes as stored; their bytes as derivedSourceCount counts them
 * --; then the writes their derived writes name, the newest text's first, and a copy's, as many as still fit; and the writes' Spaces' wraps.
 */
export function sourceWithin(rows: readonly ShownRow[], texts: ReadonlyMap<string, readonly SourceText[]>, writes: ReadonlyMap<string, DerivedSourceWrite>,
    keys: readonly WireWrap[], question: string, bounds: SourceBounds = SOURCE_BOUNDS, thread: readonly SourceText[] = []) {
    const kept: SourceText[] = [];
    const again: SourceText[] = [];
    const seen = new Set<string>();
    const named = new Set<string>();
    const lists = new Set<string>();
    let units = question.length;
    let bodyBytes = 0;
    for (const list of [[...thread].reverse(), ...[...rows].reverse().map((row) => texts.get(shownKey(row)) ?? [])]) {
        for (const text of list) {
            if (seen.has(text.text)) { again.push(text); continue; }
            const more = text.namespaces.filter((ns) => !named.has(ns) && writes.has(ns));
            const list = entriesKey(text.entries);
            // Text by text as derivedSourceCount counts the source sent: the text, its list's index, its list once, each new write as stored.
            const body = bodyBytesOf(text.text) + bodyBytesOf(lists.size) + (lists.has(list) ? 0 : bodyBytesOf(text.entries))
                + more.reduce((n, ns) => n + bodyBytesOf(writes.get(ns)!), 0) + (text.record === undefined ? 0 : bodyBytesOf({ at: kept.length, ...text.record }));
            if (units + text.text.length > bounds.units || named.size + more.length > bounds.writes || bodyBytes + body > bounds.bodyBytes) continue;
            kept.push(text);
            seen.add(text.text);
            lists.add(list);
            units += text.text.length;
            bodyBytes += body;
            for (const ns of more) named.add(ns);
        }
    }
    // A derived write's sources, and the writes of a text sent already, hold names the kept texts' own writes may not: each sent where it
    // fits, never in a text's place, since the text left out would take its own names out of the masking.
    for (const ns of [...kept.flatMap((text) => text.named ?? []), ...again.flatMap((text) => [...text.namespaces, ...(text.named ?? [])])]) {
        if (named.has(ns) || !writes.has(ns) || named.size >= bounds.writes) continue;
        const bytes = bodyBytesOf(writes.get(ns)!);
        if (bodyBytes + bytes > bounds.bodyBytes) continue;
        named.add(ns);
        bodyBytes += bytes;
    }
    const used = [...named].map((ns) => writes.get(ns)!);
    const spaces = new Set(used.map((w) => w.space));
    const records = kept.flatMap((t, at): RecordBinding[] => (t.record === undefined ? [] : [{ at, ...t.record }]));
    return { texts: kept.map((t) => t.text), macs: kept.map((t) => t.entries), records, writes: used, keys: keys.filter((k) => k.space !== null && spaces.has(k.space)) };
}

/** The Tier 3 namespaces a text's tags name, each once. */
const namespacesIn = (text: string): string[] => [...new Set(parseTags(text).flatMap((tag) => (tag.kind === 'tier3' ? [tag.namespace] : [])))];
/** A text's writes, its own first: its row's namespace, and those its Tier 3 tags name. */
const own = (namespace: string | null, text: string) => [...new Set([...(namespace === null ? [] : [namespace]), ...namespacesIn(text)])];

/** What every completion of a request carries beside its source, its prompt and the catalog: the request's binding, scope and registry. */
export type CompletionBinding = Omit<CompletionRequest, 'sourceKeys' | 'source' | 'model' | 'catalog'>;

/** A chat turn's conversation as its answer's source holds it: its last messages' texts, the oldest first, and their own writes with their wraps. */
export type ThreadSource = { readonly texts: readonly SourceText[]; readonly writes: readonly DerivedSourceWrite[]; readonly keys: readonly WireWrap[] };

/**
 * A request's source, one a request: each row's texts kept once read, the writes they name read once each, the wraps that open them; the
 * first search's seeded from what its statement read, so that no later read reads them again; a turn's conversation, as its first statement read it.
 */
export class RequestSource {
    readonly #texts = new Map<string, readonly SourceText[]>();
    readonly #thread: readonly SourceText[];
    readonly #writes = new Map<string, DerivedSourceWrite>();
    readonly #keys = new Map<string, WireWrap>();
    /** The namespaces whose writes were asked for, held or not: none is asked twice. */
    readonly #asked = new Set<string>();

    /** The first search's source, as its statement read it: its rows' and their briefs' texts, and the writes they name with their wraps. */
    constructor(found: FoundSource, thread: ThreadSource = { texts: [], writes: [], keys: [] }) {
        this.#thread = thread.texts;
        this.#keep({ writes: thread.writes, sourceKeys: thread.keys });
        for (const w of thread.writes) this.#asked.add(w.namespace);
        for (const p of found.passages) {
            this.#texts.set(shownKey({ kind: 'passage', documentId: p.documentId, ordinal: p.ordinal }), [{ text: p.text, entries: p.entries, namespaces: own(p.namespace, p.text), clear: p.clear }]);
            if (p.namespace !== null) this.#asked.add(p.namespace);
        }
        for (const b of found.briefs) {
            this.#texts.set(shownKey({ kind: 'brief', documentId: b.documentId }),
                textsOf(b.brief).map(({ text }) => ({ text, entries: b.entries, namespaces: own(b.namespace, text), named: b.named, clear: b.clear })));
            for (const ns of [...(b.namespace === null ? [] : [b.namespace]), ...b.named]) this.#asked.add(ns);
        }
        this.#keep(found);
    }

    #keep(named: Pick<FoundSource, 'writes' | 'sourceKeys'>): void {
        for (const w of named.writes) this.#writes.set(w.namespace, w);
        for (const k of named.sourceKeys) this.#keys.set(JSON.stringify([k.space, k.counter, k.kid]), k);
    }

    /**
     * Reads the source of the rows shown that no read read yet -- their texts and their units' entries, one statement -- and the writes their
     * texts name that none read yet, each where a row the reader may read names it (readNamedWrites, one statement); none where none is. A version
     * of the catalog is no source: a type holds no name and no value. By the rule alone, never the filters the request named: they narrowed the
     * rows found, and a row shown beside one, whoever wrote it, is its model's source like any.
     */
    async read(db: Executor, { reader, scope }: StoreRead, shown: ShownRows, reads: { readonly source: typeof readSearchSource; readonly writes: typeof readNamedWrites } = { source: readSearchSource, writes: readNamedWrites }): Promise<void> {
        const unread = shown.rows.filter((row) => row.kind !== 'type' && !this.#texts.has(shownKey(row)));
        if (unread.length === 0) return;
        const of = <K extends ShownRow['kind']>(kind: K) => unread.filter((row): row is Extract<ShownRow, { kind: K }> => row.kind === kind);
        const found = await reads.source(db, {
            reader, scope,
            passages: of('passage').map(({ documentId, ordinal }) => ({ documentId, ordinal })),
            lines: of('line').map(({ documentId, tableNo, lineNo }) => ({ documentId, tableNo, lineNo })),
            briefs: of('brief').map(({ documentId }) => documentId),
            records: of('record').map(({ clusterId, memoryId }) => ({ clusterId, memoryId })),
        });
        for (const p of found.passages) {
            this.#texts.set(shownKey({ kind: 'passage', documentId: p.documentId, ordinal: p.ordinal }), [{ text: p.text, entries: p.entries, namespaces: own(p.namespace, p.text), clear: p.clear }]);
        }
        for (const b of found.briefs) {
            this.#texts.set(shownKey({ kind: 'brief', documentId: b.documentId }),
                textsOf(b.brief).map(({ text }) => ({ text, entries: b.entries, namespaces: own(b.namespace, text), named: b.named, clear: b.clear })));
        }
        for (const r of found.records) {
            const key = shownKey({ kind: 'record', clusterId: r.clusterId, memoryId: r.memoryId });
            // A typed record's lines, bound to it by its digest; one whose digest an erasure took, which nothing proves, is none of the source. A
            // record that carries no digest is a written one, vouched by its unit's entries as any other text.
            const [place, mac] = (r.recordMac ?? '').split(':');
            if (typeof r.recordMac === 'string') {
                this.#texts.set(key, mac === '' || mac === undefined || r.statement === null || r.namespace === null || r.version === null ? []
                    : [{ text: r.statement, entries: [], namespaces: own(r.namespace, r.statement), named: r.named, clear: r.clear,
                        record: { space: r.clusterId, write: r.namespace, version: r.version, ordinal: Number(place), mac } }]);
                continue;
            }
            const leaves = [...(r.statement === null ? [] : [r.statement]), ...textsOf(r.fields).map(({ text }) => text)];
            this.#texts.set(key, leaves.map((text) => ({ text, entries: r.entries, namespaces: own(r.namespace, text), named: r.named, clear: r.clear })));
        }
        // A table's line is read as its table's passage, whose text holds it; a row the source did not read again, gone since, as none.
        for (const l of found.lines) {
            this.#texts.set(shownKey({ kind: 'line', documentId: l.documentId, tableNo: l.tableNo, lineNo: l.lineNo }),
                this.#texts.get(shownKey({ kind: 'passage', documentId: l.documentId, ordinal: l.ordinal })) ?? []);
        }
        for (const row of unread) if (!this.#texts.has(shownKey(row))) this.#texts.set(shownKey(row), []);
        const namespaces = [...new Set([...this.#texts.values()].flatMap((list) => list.flatMap((text) => [...text.namespaces, ...(text.named ?? [])])))].filter((ns) => !this.#asked.has(ns));
        if (namespaces.length === 0) return;
        for (const ns of namespaces) this.#asked.add(ns);
        this.#keep(await reads.writes(db, { reader, scope, namespaces }));
    }

    /**
     * The writes of `sent`, a completion's source, an answer's sources take: those a text of the thread or of a row shown names, its own or
     * through its derived write, but a brief `listed` says the first context listed and no reply showed, which the answer takes where it rests
     * on it (serve.ts). Of the texts read, none read again.
     */
    recorded(shown: readonly ShownRow[], listed: (row: ShownRow) => boolean, sent: readonly DerivedSourceWrite[]): string[] {
        const named = new Set<string>();
        const name = (text: SourceText) => { for (const ns of [...text.namespaces, ...(text.named ?? [])]) named.add(ns); };
        for (const text of this.#thread) name(text);
        for (const row of shown) if (!listed(row)) for (const text of this.#texts.get(shownKey(row)) ?? []) name(text);
        return sent.flatMap((write) => (named.has(write.namespace) ? [write.namespace] : []));
    }

    /**
     * A completion's request: its binding, the source of the rows shown packed within the masker's bounds -- the body's less the call's other
     * members, every wrap read among them, and the continuation at its longest, whose length follows the question's values --, the prompt;
     * for a release (`inClear`), of the rows its reader reads in clear alone.
     */
    request(binding: CompletionBinding, shown: readonly ShownRow[], model: CompletionModelCall, catalog: ToolCatalog | null, inClear = false): CompletionRequest {
        const keys = [...this.#keys.values()];
        const empty = { texts: [], writes: [], macs: [], macOf: [], records: [] };
        const others = bodyBytesOf({ ...binding, sourceKeys: keys, source: empty, model, catalog, request: { ...binding.request, continuation: '' } }) + MAX_CONTINUATION_CHARS;
        // A release's tie reads the rows its reader reads in clear alone: a name a reading cone alone holds is none of its (the read rule's level).
        const texts = inClear ? new Map([...this.#texts].map(([key, list]) => [key, list.filter((text) => text.clear)])) : this.#texts;
        const thread = inClear ? this.#thread.filter((text) => text.clear) : this.#thread;
        const source = sourceWithin(shown, texts, this.#writes, keys, binding.request.question, { ...SOURCE_BOUNDS, bodyBytes: SOURCE_BOUNDS.bodyBytes - others }, thread);
        return { ...binding, sourceKeys: source.keys, source: { texts: source.texts, writes: source.writes, ...macsOf(source.macs), records: source.records }, model, catalog };
    }
}
