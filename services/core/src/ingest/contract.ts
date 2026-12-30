// The Ingest contract: what enters and what is refused. IngestionRequest is what enters, its one shape parsed and normalised;
// IngestRejection what is refused, a closed set of reasons, each with its status and its test (contract.test.ts). Unknown keys
// are refused, never stripped; `metadata` is a closed object of provenance -- a connector item's keys, a PDF page's -- and a
// page's provenance comes typed or inside `metadata`, never both. `entityAnchors` keeps each anchor once, in the order sent,
// each held to MAX_ENTITY_ANCHOR_CHARACTERS. What the masker sealed travels beside the request, read by its length and its
// header, never opened here (`SealedMaterial`). What a write becomes is the ingest by document's (ingest/document/).

import { createHash } from 'node:crypto';
import { z } from 'zod/v3';
import { isVocabularyEntry, parseTags } from '../../../../packages/gbtag/src/index.ts';
import {
    BLOB_FIXED_BYTES, DOCUMENT_ID, DOCUMENT_VERSION, ERASURE_KEY, MAX_CONTENT_TAGS, MAX_DICTIONARY_PIECE_BYTES, MAX_DICTIONARY_PIECES as WIRE_DICTIONARY_PIECES, MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_PAGE_NUMBER,
    MAX_TEXT_ENTRIES, MAX_URL_WRITINGS, MEMORY_ID, PDF_DOCUMENT_ID, PIECE_KEY, REGISTRY_VALUE_BYTES, REPLACES_BECAUSE, SOURCES, SPEAKERS, TIER3_TAG, VERSION_MOST, inReservedForm,
    isZone, pageMembersIssue, parsePageList, type PageList, type Replaces, type Source, type Speaker,
    RECORD_MAC, TYPED_ID, TYPED_RECORDS_MOST, type TypedRecords,
} from '../../../../packages/masker-wire/src/index.ts';
import { jsonPointer, schemaIssueList, type NamedSchemaIssue } from '../../../../packages/surface/src/index.ts';
import { ENTITY_CLASSES, ENTITY_TYPES, WORD_KEYS_MOST } from '../schema/columns.ts';
import {
    spacePublicationOf,
    type Namespace,
    type SpacePublication,
    type SpaceWriteRefusal,
} from '../../../../packages/kernel-authorization/src/index.ts';

// ------------------------------------------------------------------ identifiers and tags

/**
 * A memory id: 32 lowercase hex, in a client's form or the reserved one (packages/masker-wire, MEMORY_ID). The client mints the one a write
 * binds, in its form; the core mints its own in the reserved form (stageJobOf; stageThree.ts, a record's).
 */
export { MEMORY_ID };
/** The largest epoch: 31 bits, 4 bytes of every associated data and blob header. */
export const MAX_EPOCH = 2_147_483_647;
/** A masked entity tag, `[TYPE_id]`. */
export const ENTITY_ANCHOR = /^\[[A-Z]+_[a-zA-Z0-9*]+\]$/;
/** An identity's id: 8 bytes in lowercase hex, the tag's id (services/core/src/schema/masking-registry.ts). */
export const ENTITY_ID = /^[0-9a-f]{16}$/;
/** An opaque partial-name lookup key from the masking boundary. */
export const MENTION_LOOKUP_KEY = /^ml1_[a-f0-9]{64}$/;
/** A local placeholder for a person the client has not resolved yet: never content. */
const PENDING_PERSON_TAG = /\[PERSON_PENDING_[1-9][0-9]*\]/;

/**
 * The most entity anchors a request may send, each repeat counted, the list held as sent. Counted on purpose before `normalise` keeps each
 * once, as the route counts it before the schema reads it (services/core/src/http/ingestBody.ts): 513 entries are refused whatever they
 * repeat, and a row holds at most this many.
 */
export { MAX_ENTITY_ANCHORS };
/**
 * The most characters an entity anchor may hold, far past a person's masked tag of 25 characters. Every row of a family carries the
 * request's whole list, so an anchor of no bound is an amplifier a row.
 */
export const MAX_ENTITY_ANCHOR_CHARACTERS = 256;
/** Derived: every person anchor yields at most two pairs, first name and surname. */
export { MAX_MENTION_LOOKUP_PAIRS };
/** The most pairs of a page's URL writings: the anchors' bound, past which the masker refuses a page (packages/masker-wire). */
export { MAX_URL_WRITINGS };

export function containsPendingPersonTag(value: unknown): boolean {
    return typeof value === 'string' && PENDING_PERSON_TAG.test(value);
}

// ------------------------------------------------------------------ what enters

/**
 * The masked content. Empty only on a page that names no connector item: a document's page an extractor gave no character, which its
 * version's first stage cuts into no passage (services/core/src/ingest/document/stageOne.ts); any other write of an empty content is
 * refused (`requireContent`), a connector item's among them.
 */
const maskedContent = z.string()
    .refine((v) => !containsPendingPersonTag(v), 'Unresolved PERSON placeholders cannot be ingested');

/** An empty content where no page is named, or a connector item beside it: the refusal min(1) gives, at the content's own path. */
function requireContent(content: string, namesPage: boolean, path: Array<string | number>, ctx: z.RefinementCtx): void {
    if (content !== '' || namesPage) return;
    ctx.addIssue({ code: z.ZodIssueCode.too_small, minimum: 1, type: 'string', inclusive: true, exact: false, message: 'Content cannot be empty', path });
}

/**
 * A partial name's lookup pair as a request names it: the identity's id, never an anchor: the masker mints a pair for every identity of
 * the class `name`, whatever its proposed type, so a person first proposed as something else keeps its pairs. Only a PERSON keeps them,
 * at its winning type's anchor, once the type map is applied (`parseIngestionRequest`).
 */
const mentionLookupRequestPair = z.object({
    key: z.string().regex(MENTION_LOOKUP_KEY),
    id: z.string().regex(ENTITY_ID),
    component: z.enum(['first', 'surname']),
    version: z.literal(1),
}).strict();
export type MentionLookupRequestPair = z.infer<typeof mentionLookupRequestPair>;

/** A pair as a row stores it, once the type map has said its identity is a person. */
export type MentionLookupPair = { readonly key: string; readonly anchor: string; readonly component: 'first' | 'surname'; readonly version: 1 };

/**
 * A page's URL writings as the masker answered them (packages/masker-wire, IngestMaskAnswer): the identity a writing inside a URL took and
 * the one in whose place it stands, by their ids, each pair once, within the bound; each id one of the anchors' (`normalised`).
 */
const urlWritings = z.array(z.object({ writing: z.string().regex(ENTITY_ID), inPlaceOf: z.string().regex(ENTITY_ID) }).strict())
    .max(MAX_URL_WRITINGS).refine((pairs) => new Set(pairs.map((p) => `${p.writing}${p.inPlaceOf}`)).size === pairs.length, 'urlWritingsV1 names each pair once');

/** A page's URL writing as the request holds it: what an erasure of the identity in the writing's place reads to reach the writing. */
export type UrlWriting = { readonly writing: string; readonly inPlaceOf: string };

/**
 * The most keys of names left in clear a write names, of each kind, and the most Tier 3 marks: what a content within the masker's bound can
 * hold at most, each name or value a character and a separator at the least (packages/masker-wire, MAX_CONTENT_TAGS).
 */
export const MAX_WRITE_KEYS = MAX_CONTENT_TAGS;
export const MAX_WRITE_TIER3_TAGS = MAX_CONTENT_TAGS;

/** A list of keys of one grammar, each once, within the bound. */
const writeKeys = (grammar: RegExp, name: string) => z.array(z.string().regex(grammar, `${name} entries must be keys of their grammar`))
    .max(MAX_WRITE_KEYS).refine((keys) => new Set(keys).size === keys.length, `${name} names each key once`);

/** The most entries of a page's vocabulary a write names: what a content within the masker's bound holds at most (packages/masker-wire). */
export const MAX_WRITE_ENTRIES = MAX_TEXT_ENTRIES;

/** A page's vocabulary as the masker answered it: its entries, each of the grammar and each once, within the bound; its ids are the stored rows'. */
const vocabularyEntries = z.array(z.string().refine(isVocabularyEntry, 'a vocabulary entry is a word count and 20 base64url characters'))
    .max(MAX_WRITE_ENTRIES).refine((entries) => new Set(entries).size === entries.length, 'vocabulary names each entry once');

/** The entries of the page's words past a phrase's bound and of its records' keys' lines, as the masker answered them apart: no count counts them, its unit's MAC holds them. */
const uncountedEntries = z.array(z.string().refine(isVocabularyEntry, 'an uncounted entry is a word count and 20 base64url characters'))
    .max(MAX_WRITE_ENTRIES).refine((entries) => new Set(entries).size === entries.length, 'uncounted names each entry once');

/**
 * A Tier 3 tag's mark (packages/masker-wire, Tier3Mark), each tag marked once, each value it copies copied once: whose namespace's tag it
 * is, and that a value it copies is another write's, readIngestBody holds.
 */
const tier3Marks = z.array(z.object({
    tag: z.string().regex(TIER3_TAG, 'a tier3Tags tag must be a Tier 3 tag'), personal: z.boolean(),
    copies: z.string().regex(TIER3_TAG, 'a tier3Tags copy must be a Tier 3 tag').optional(),
}).strict())
    .max(MAX_WRITE_TIER3_TAGS).refine((marks) => new Set(marks.map((m) => m.tag)).size === marks.length, 'tier3Tags marks each tag once')
    .refine((marks) => { const copied = marks.flatMap((m) => (m.copies === undefined ? [] : [m.copies])); return new Set(copied).size === copied.length; },
        'tier3Tags copies each value once');

/** The masked-text envelope the masking boundary produced, a source's fields. */
const maskedEnvelope = {
    memoryId: z.string().regex(MEMORY_ID, 'memoryId must be 32-char lowercase hex'),
    entityAnchors: z.array(z.string().max(MAX_ENTITY_ANCHOR_CHARACTERS, `an entityAnchors entry is at most ${MAX_ENTITY_ANCHOR_CHARACTERS} characters`)
        .regex(ENTITY_ANCHOR, 'entityAnchors entries must match `[<TYPE>_<id>]`'))
        .max(MAX_ENTITY_ANCHORS, `entityAnchors exceeds the per-point ceiling of ${MAX_ENTITY_ANCHORS}`),
    mentionLookupV1: z.array(mentionLookupRequestPair).max(MAX_MENTION_LOOKUP_PAIRS).optional(),
    urlWritingsV1: urlWritings.optional(),
    epoch: z.number().int().min(0).max(MAX_EPOCH).optional().default(0),
    // The keys of the names the masking left in clear, the content's Tier 3 marks and its vocabulary's entries, as the masker answered them:
    // each present when it holds any.
    erasureKeys: writeKeys(ERASURE_KEY, 'erasureKeys').optional(),
    pieceKeys: writeKeys(PIECE_KEY, 'pieceKeys').optional(),
    tier3Tags: tier3Marks.optional(),
    vocabulary: vocabularyEntries.optional(),
    uncounted: uncountedEntries.optional(),
};

// ------------------------------------------------------------------ provenance

/** The PDF client's document id: pdf_ and 16 lowercase hex. */
export { PDF_DOCUMENT_ID };

export const CONNECTOR_KINDS = ['document', 'record', 'message', 'event'] as const;
export type ConnectorKind = typeof CONNECTOR_KINDS[number];

const UNSTORABLE = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * True for text a column cannot hold as it is: Postgres refuses a NUL in text (22021) and in jsonb (22P05), and an unpaired surrogate in
 * jsonb (22P02), and in a text column the driver writes one as U+FFFD, so 'doc\uD800' and 'doc\uDFFF' would be one value (Postgres 17.12).
 */
export function holdsUnstorableCharacter(text: string): boolean {
    return UNSTORABLE.test(text);
}

// Refused here, as the request's fault, rather than met at the write as a server error.
const columnText = (schema: z.ZodType<string>) =>
    schema.refine((v) => !holdsUnstorableCharacter(v), 'a NUL character or an unpaired surrogate cannot be stored');

/**
 * `metadata`, the provenance a client attaches: a connector item is its source and external id together, and the four other keys describe
 * it, so they come only with an identity; a page is its document and its number together, the number a decimal string as the PDF client sends it.
 */
const provenanceMetadata = z.object({
    source: columnText(z.string().min(1).max(160)).optional(),
    externalId: columnText(z.string().min(1).max(1024)).optional(),
    container: columnText(z.string().max(8192)).optional(),
    sourceUrl: columnText(z.string().url().max(8192).refine((v) => /^https?:\/\//i.test(v), 'sourceUrl must be an http(s) address')).optional(),
    connectorKind: z.enum(CONNECTOR_KINDS).optional(),
    titleBlob: columnText(z.string().min(1).max(4096)).optional(),
    sourceDoc: z.string().regex(PDF_DOCUMENT_ID, 'sourceDoc must be pdf_ and 16 lowercase hex').optional(),
    pageNumber: z.string().regex(/^[1-9][0-9]*$/, 'pageNumber must be a decimal page number from 1')
        .refine((v) => Number(v) <= MAX_PAGE_NUMBER, 'pageNumber is out of range').optional(),
    // A version of a document sent whole, on each of its pages: the list of its pages and its id (packages/masker-wire, parsePageList and
    // DOCUMENT_VERSION), which the core retires the writer's rows of the document outside of, and orders against the document's others.
    pages: z.string().refine((v) => parsePageList(v) !== null, 'pages must be runs of page numbers, as 1-3,5-8').optional(),
    version: z.string().regex(DOCUMENT_VERSION, 'version must be 32 lowercase hex').optional(),
    // On a page sent alone, the version open on its document that it closes (docs/architecture/formats/client.md): the route closes it and admits the page.
    closes: z.string().regex(DOCUMENT_VERSION, 'closes must be 32 lowercase hex').optional(),
    docType: z.literal('pdf').optional(),
}).strict().superRefine((m, ctx) => {
    const describesItem = m.container !== undefined || m.sourceUrl !== undefined || m.connectorKind !== undefined || m.titleBlob !== undefined;
    if ((m.source === undefined) !== (m.externalId === undefined) || (describesItem && m.source === undefined)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a connector item needs both source and externalId', path: ['source'] });
    }
    itemVersionRule(m.source !== undefined, m, ['pages'], ctx);
    pageRule(m, ctx);
});

/**
 * An item's writes are versions of the item's own document, by its source and its external id, never a document's pages: a version's
 * list beside one would order nothing of it, and would move its document's order. Read on the whole request, whichever shape names the page: the metadata's own members, or POST /'s typed page
 * beside an item's metadata.
 */
function itemVersionRule(item: boolean, page: { readonly pages?: unknown; readonly version?: unknown; readonly closes?: unknown } | undefined, path: readonly (string | number)[], ctx: z.RefinementCtx): void {
    if (item && page !== undefined && (page.pages !== undefined || page.version !== undefined || page.closes !== undefined)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a connector item names no version of a document', path: [...path] });
    }
}

/**
 * A page's members together, by the masker's one reading of the rule (packages/masker-wire, pageMembersIssue): a page is its document and
 * its number, half of one refused; its type, its version's list and id beside a page alone; the list and the id together, the page among
 * the list's pages.
 */
function pageRule(members: Readonly<Record<string, unknown>>, ctx: z.RefinementCtx): void {
    const issue = pageMembersIssue(members);
    if (issue !== null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue.message, path: [issue.member] });
}
type ProvenanceMetadata = z.infer<typeof provenanceMetadata>;

/**
 * POST /'s typed page provenance, its number an integer where `metadata` carries the PDF
 * client's decimal string, with unknown keys refused as everywhere here, and a page number
 * bounded to what the integer column holds.
 */
const pageMetadata = z.object({
    sourceDoc: z.string().regex(PDF_DOCUMENT_ID, 'sourceDoc must be pdf_ and 16 lowercase hex'),
    pageNumber: z.number().int().min(1).max(MAX_PAGE_NUMBER),
    pages: z.string().refine((v) => parsePageList(v) !== null, 'pages must be runs of page numbers, as 1-3,5-8').optional(),
    version: z.string().regex(DOCUMENT_VERSION, 'version must be 32 lowercase hex').optional(),
    closes: z.string().regex(DOCUMENT_VERSION, 'closes must be 32 lowercase hex').optional(),
    docType: z.literal('pdf'),
}).strict().superRefine(pageRule);

/**
 * A list's schema, stopped at the bound it gives the list: a list past it is one issue, zod's own of the bound, and its parse ends there
 * (`fatal`), none of its elements read by its own schema or by a rule of what holds it. By itself zod's v3 form reads each, and makes an
 * issue of each it refuses.
 */
const withinBound = <L extends z.ZodArray<z.ZodTypeAny>>(list: L) => z.preprocess((value, ctx) => {
    const { exactLength, maxLength } = list._def;
    const { value: maximum } = (exactLength ?? maxLength)!;
    if (Array.isArray(value) && value.length > maximum) ctx.addIssue({ code: 'too_big', type: 'array', maximum, inclusive: true, exact: exactLength !== null, fatal: true });
    return value;
}, list);

/** POST / -- a typed text source. */
export const TextIngestionRequestSchema = z.object({
    source: z.object({ type: z.literal('text'), content: maskedContent, ...maskedEnvelope, pageMetadata: pageMetadata.optional() }).strict(),
    metadata: provenanceMetadata.optional(),
    // The publication, asked for by the writer and carried as the masker read it (packages/masker-wire, WireRequest): present when it is.
    publishToSpace: z.literal(true).optional(),
    // Who the write says spoke, and what it is, as the masker read them; the door holds each to the credential (ingestWrite.ts). The
    // speaker's zone within its bounds, else the write's own refusal (`invalid`).
    writing: z.object({ speaker: z.enum(SPEAKERS).optional(), source: z.enum(SOURCES).optional(), zone: z.custom<number>(isZone).optional() }).strict().optional(),
    // The memory it replaces, why, and the version its caller read where it names one, as the masker read them (maskedIngest.ts checks it).
    replaces: z.object({
        document: z.string().regex(DOCUMENT_ID, 'document must be doc_ and 32 lowercase hex'), because: z.enum(REPLACES_BECAUSE),
        version: z.number().int().min(1).max(VERSION_MOST).optional(),
    }).strict().optional(),
    // A typed write's selector and its records masked, as the masker answered them (packages/masker-wire, TypedRecords): a memory's write.
    typed: z.object({
        type: z.object({ id: z.string().regex(TYPED_ID, 'a type id must be typ_ and 24 lowercase hex'), version: z.number().int().min(1).max(VERSION_MOST) }).strict(),
        records: withinBound(z.array(z.record(z.string(), z.unknown())).min(1).max(TYPED_RECORDS_MOST)),
        at: withinBound(z.array(z.number().int().min(0)).min(1).max(TYPED_RECORDS_MOST)),
        macs: withinBound(z.array(z.string().regex(RECORD_MAC, "a record's digest is 32 bytes in base64url")).min(1).max(TYPED_RECORDS_MOST)),
    }).strict().optional(),
}).strict().superRefine((body, ctx) => {
    if (body.replaces !== undefined && (body.metadata !== undefined || body.source.pageMetadata !== undefined)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a replacement is a memory\'s write: a page or an item changes by its own versions', path: ['replaces'] });
    }
    if (body.typed !== undefined && (body.metadata !== undefined || body.source.pageMetadata !== undefined)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a typed write is a memory's write: no page and no item", path: ['typed'] });
    }
    // Each record's start a place of the content, in the records' order: a start before the one it follows, or past the content, is none.
    if (body.typed !== undefined && (body.typed.at.length !== body.typed.records.length || body.typed.macs.length !== body.typed.records.length
        || body.typed.at.some((at, i) => at > body.source.content.length || (i > 0 && at <= body.typed!.at[i - 1]!)))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a record's start for each record, in order, within the content", path: ['typed', 'at'] });
    }
    if (body.source.pageMetadata !== undefined && body.metadata?.sourceDoc !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'page provenance is given twice', path: ['metadata', 'sourceDoc'] });
    }
    itemVersionRule(body.metadata?.source !== undefined, body.source.pageMetadata, ['source', 'pageMetadata', 'pages'], ctx);
    // A page's entries, counted and not, are one text's at most: its MAC as a later call's source is one list the masker bounds so.
    if ((body.source.vocabulary?.length ?? 0) + (body.source.uncounted?.length ?? 0) > MAX_WRITE_ENTRIES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `a page's entries, counted and not, at most ${MAX_WRITE_ENTRIES}`, path: ['source', 'uncounted'] });
    }
    requireContent(body.source.content, (body.source.pageMetadata !== undefined || body.metadata?.sourceDoc !== undefined) && body.metadata?.source === undefined, ['source', 'content'], ctx);
});

/** What enters, normalised. */
export type IngestionRequest = {
    readonly content: string;
    readonly memoryId: string;
    /** Each anchor once, the first of each in the order sent. */
    readonly entityAnchors: readonly string[];
    /** Deduplicated pairs of the identities that are persons; null when none are left. */
    readonly mentionLookup: null | { readonly pairs: readonly MentionLookupPair[] };
    /** The page's URL writings as the masker answered them, each pair once, both its ids among the anchors', empty where it gave none. */
    readonly urlWritings: readonly UrlWriting[];
    readonly epoch: number;
    /** The erasure keys and the piece keys of the names the masking left in clear, empty where it left none (packages/masker-wire, IngestMaskAnswer). */
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    /**
     * Each Tier 3 tag of the content in its write's namespace, once, whether its value is a person's by the masker's reading, and, of a
     * value copied from another write, that write's tag of it (packages/masker-wire, Tier3Mark).
     */
    readonly tier3Tags: ReadonlyArray<{ readonly tag: string; readonly personal: boolean; readonly copies?: string }>;
    /** The entries of the content's vocabulary as the masker answered them, each once, empty where it gave none: what its page's rows show in clear. */
    readonly vocabulary: readonly string[];
    /** The entries that the masker answered apart (IngestMaskAnswer, uncountedEntries), which no count counts, each once: with the vocabulary's, its MAC. */
    readonly uncounted: readonly string[];
    /** Where the write comes from: a document's page, a connector item, or neither, by which the route receives it (maskedIngest.ts). */
    readonly provenance: Provenance;
    /**
     * The writer's option to publish its document's rows to its Space, present when it is asked for:
     * the members the Space's read gate admits read the rows, beside their writer, where without it they stay in the writer's
     * namespace alone. A key's rows so read by its project's members, a subject's by the Space's others.
     */
    readonly publishToSpace?: true;
    /** Who the write says spoke, and what it is, where it says: the door's default where not (ingestWrite.ts, writingOf). */
    readonly speaker?: Speaker;
    readonly source?: Source;
    /** The speaker's zone at the write, minutes east of UTC (packages/masker-wire, isZone), where it names one: UTC where not. */
    readonly zone?: number;
    /** The memory it replaces, why, and the version its caller read where it names one: a memory's write alone. */
    readonly replaces?: Replaces;
    /** A typed write's selector and its records masked, each a part of its content (packages/masker-wire, renderRecords): a memory's write alone. */
    readonly typed?: TypedRecords;
};

/** A version of a document sent whole, as a page of it names it: the version's id, and the list of its pages as runs. */
export type DocumentVersion = { readonly id: string; readonly pages: PageList };

/** Where the content came from, as the client declared it. */
export type Provenance = {
    readonly connector: null | {
        readonly source: string;
        readonly externalId: string;
        readonly container: string | null;
        readonly sourceUrl: string | null;
        readonly kind: ConnectorKind | null;
        readonly titleBlob: string | null;
    };
    /**
     * A page; its `version` when the document is sent whole: the version's id, and the list of its pages as runs; sent alone, `closes`
     * when it names the version open on its document that it closes.
     */
    readonly page: null | { readonly sourceDoc: string; readonly pageNumber: number; readonly version?: DocumentVersion; readonly closes?: string };
};

/** Fields the contract refuses by name, rather than as unknown: a client sending one would only ever have been ignored. */
export const UNSUPPORTED_FIELDS: ReadonlyArray<readonly string[]> = [['userContext']];

/**
 * Deduplicate pairs on (key, anchor, component), rebuilding each pair field by field -- a pair
 * arriving with an extra field (a cleartext surface, say) would otherwise be reflected into storage by a spread.
 */
export function compileMentionLookup(pairs: readonly MentionLookupPair[] | undefined): IngestionRequest['mentionLookup'] {
    if (!pairs || pairs.length === 0) return null;
    const seen = new Set<string>();
    const out: MentionLookupPair[] = [];
    for (const pair of pairs) {
        const identity = `${pair.key}\u0000${pair.anchor}\u0000${pair.component}`;
        if (seen.has(identity)) continue;
        seen.add(identity);
        out.push({ key: pair.key, anchor: pair.anchor, component: pair.component, version: 1 });
    }
    return { pairs: out };
}

export type ParsedRequest = { readonly ok: true; readonly request: IngestionRequest } | { readonly ok: false; readonly rejection: IngestRejection };

/** A winning type by identity's id: the verdict of the claim, a job's map. */
export type TypeMap = ReadonlyMap<string, string>;

/**
 * Parse a request body under the type map the claim decided, or, with none, the types its anchors propose: each proposed tag written as
 * the winning one on the strict grammar's tags alone (packages/gbtag), a lookup pair kept only for a person, and the anchors held to
 * cover the pairs after it, a name proposed as a firm and won by a person gaining its pairs here. Refusals are values, never thrown.
 */
export function parseIngestionRequest(body: unknown, typeMap?: TypeMap): ParsedRequest {
    if (body !== null && typeof body === 'object') {
        for (const path of UNSUPPORTED_FIELDS) {
            let at: unknown = body;
            for (const segment of path.slice(0, -1)) at = (at as Record<string, unknown> | null)?.[segment];
            if (at !== null && typeof at === 'object' && Object.prototype.hasOwnProperty.call(at, path[path.length - 1])) {
                return { ok: false, rejection: { reason: 'unsupported_field', field: path.join('.') } };
            }
        }
    }
    const parsed = TextIngestionRequestSchema.safeParse(body);
    if (!parsed.success) return { ok: false, rejection: invalid(parsed.error, body) };
    const s = parsed.data.source;
    return normalised({
        ...s, provenance: provenanceOf(parsed.data.metadata, s.pageMetadata),
        ...(parsed.data.publishToSpace === true ? { publishToSpace: true as const } : {}),
        ...(parsed.data.writing?.speaker === undefined ? {} : { speaker: parsed.data.writing.speaker }),
        ...(parsed.data.writing?.source === undefined ? {} : { source: parsed.data.writing.source }),
        ...(parsed.data.writing?.zone === undefined ? {} : { zone: parsed.data.writing.zone }),
        ...(parsed.data.replaces === undefined ? {} : { replaces: parsed.data.replaces }),
        ...(parsed.data.typed === undefined ? {} : { typed: parsed.data.typed }),
    }, ['source'], typeMap);
}

/**
 * A text's tags, each of the type the map gives its id; a real tag with an id of the grammar and no other. A page's text before its
 * first stage cuts it, and a derived text before its stage stores it (services/core/src/ingest/document/derivedWrite.ts).
 */
export function retyped(text: string, typeMap: TypeMap): string {
    let out = '';
    let from = 0;
    for (const tag of parseTags(text)) {
        if (tag.kind !== 'tier12') continue;
        const winner = typeMap.get(tag.id);
        if (winner === undefined) continue;
        out += `${text.slice(from, tag.start)}[${winner}_${tag.id}]`;
        from = tag.end;
    }
    return out + text.slice(from);
}

/** The types the anchors of a request propose, by id: the map of a request no claim has decided yet. */
export function proposedTypes(anchors: readonly string[]): TypeMap {
    const map = new Map<string, string>();
    for (const anchor of anchors) for (const tag of parseTags(anchor)) if (tag.kind === 'tier12' && !map.has(tag.id)) map.set(tag.id, tag.type);
    return map;
}

/** A request's fields as the contract reads them, the type map applied and the anchors held to cover the pairs left and the URL writings. */
function normalised(f: Omit<Parameters<typeof normalise>[0], 'pairs'> & { readonly entityAnchors: string[]; readonly mentionLookupV1?: MentionLookupRequestPair[] },
    sourceAt: ReadonlyArray<string>, typeMap: TypeMap | undefined): ParsedRequest {
    const map = typeMap ?? proposedTypes(f.entityAnchors);
    const entityAnchors = f.entityAnchors.map((anchor) => retyped(anchor, map));
    const anchors = new Set(entityAnchors);
    const pairs: MentionLookupPair[] = [];
    const issues: Array<{ path: string; code: string; message: string }> = [];
    (f.mentionLookupV1 ?? []).forEach((pair, index) => {
        const type = map.get(pair.id);
        const anchor = `[PERSON_${pair.id}]`;
        // A name proposed as a person and won by a firm or a place loses its pairs; one the request names no identity for covers nothing.
        if (type !== undefined && type !== 'PERSON') return;
        if (!anchors.has(anchor)) {
            issues.push({ path: jsonPointer([...sourceAt, 'mentionLookupV1', index, 'id']), code: 'custom', message: 'a mentionLookupV1 identity must be present in entityAnchors' });
            return;
        }
        pairs.push({ key: pair.key, anchor, component: pair.component, version: 1 });
    });
    // A writing's two ids are identities the anchors tag, under whatever type won: a pair of an identity no row of the page carries reaches nothing.
    const anchored = new Set(proposedTypes(entityAnchors).keys());
    (f.urlWritingsV1 ?? []).forEach((pair, index) => {
        for (const member of ['writing', 'inPlaceOf'] as const) {
            if (anchored.has(pair[member])) continue;
            issues.push({ path: jsonPointer([...sourceAt, 'urlWritingsV1', index, member]), code: 'custom', message: 'a urlWritingsV1 identity must be present in entityAnchors' });
        }
    });
    if (issues.length > 0) return { ok: false, rejection: { reason: 'invalid_request', issues } };
    // A typed write's values are parts of its content: their tags take the types its content's take, and each record's start is where it
    // stands in the content so retyped, a line's start that no tag holds.
    const typed = f.typed === undefined ? undefined : {
        type: f.typed.type, records: f.typed.records.map((record) => Object.fromEntries(Object.entries(record).map(([name, value]) => [name, retypedValue(value, map)]))),
        at: f.typed.at.map((at) => retyped(f.content.slice(0, at), map).length), macs: f.typed.macs,
    };
    return { ok: true, request: normalise({ ...f, content: retyped(f.content, map), entityAnchors, pairs, ...(typed === undefined ? {} : { typed }) }) };
}

/** A record's value with its tags of the type the map gives: a text's, or each of a list's texts; a number or a boolean as it is. */
const retypedValue = (value: unknown, map: TypeMap): unknown => (typeof value === 'string' ? retyped(value, map)
    : Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? retyped(item, map) : item)) : value);

/** A page's version, when it names one, or the version it closes: the schemas have read its list and its id, and held them together. */
function versionOf(m: { readonly pages?: string; readonly version?: string; readonly closes?: string }): { readonly version?: DocumentVersion; readonly closes?: string } {
    if (m.closes !== undefined) return { closes: m.closes };
    if (m.pages === undefined || m.version === undefined) return {};
    return { version: Object.freeze({ id: m.version, pages: parsePageList(m.pages) as PageList }) };
}

/** A request's provenance, one shape for both of a page's forms; the schema has already refused an incoherent one. */
function provenanceOf(metadata: ProvenanceMetadata | undefined, page: z.infer<typeof pageMetadata> | undefined): Provenance {
    const m = metadata ?? {};
    return {
        connector: m.source === undefined || m.externalId === undefined ? null : {
            source: m.source,
            externalId: m.externalId,
            container: m.container ?? null,
            sourceUrl: m.sourceUrl ?? null,
            kind: m.connectorKind ?? null,
            titleBlob: m.titleBlob ?? null,
        },
        page: page !== undefined ? { sourceDoc: page.sourceDoc, pageNumber: page.pageNumber, ...versionOf(page) }
            : m.sourceDoc !== undefined && m.pageNumber !== undefined ? { sourceDoc: m.sourceDoc, pageNumber: Number(m.pageNumber), ...versionOf(m) } : null,
    };
}

function invalid(error: z.ZodError, body: unknown): IngestRejection {
    // The speaker's zone off its bounds is its own refusal, the code the masker refuses it with, whatever else the body holds.
    if (error.issues.some((i) => i.path.length === 2 && i.path[0] === 'writing' && i.path[1] === 'zone')) return { reason: 'zone_invalid' };
    // Paths, codes and messages only, each message the schema's words or a member's place (packages/surface/src/problems.ts,
    // schemaIssueList): a zod issue can carry the received value, and the received value here is masked content.
    return { reason: 'invalid_request', issues: schemaIssueList(error.issues, body) };
}

function normalise(f: {
    content: string; memoryId: string; entityAnchors: string[]; pairs?: readonly MentionLookupPair[]; urlWritingsV1?: readonly UrlWriting[]; epoch: number;
    erasureKeys?: readonly string[]; pieceKeys?: readonly string[]; tier3Tags?: ReadonlyArray<{ readonly tag: string; readonly personal: boolean; readonly copies?: string }>;
    vocabulary?: readonly string[]; uncounted?: readonly string[]; provenance: Provenance; publishToSpace?: true; speaker?: Speaker; source?: Source; zone?: number;
    replaces?: Replaces; typed?: TypedRecords;
}): IngestionRequest {
    return {
        content: f.content,
        memoryId: f.memoryId,
        // A write's anchors are the tags its content holds: a tag sent twice says no more than once, and the list would only
        // grow with it. A Set keeps the first of each, in the order sent.
        // After the bound, which counts the list as sent (MAX_ENTITY_ANCHORS).
        entityAnchors: [...new Set(f.entityAnchors)],
        mentionLookup: compileMentionLookup(f.pairs),
        urlWritings: (f.urlWritingsV1 ?? []).map(({ writing, inPlaceOf }) => ({ writing, inPlaceOf })),
        epoch: f.epoch,
        erasureKeys: [...(f.erasureKeys ?? [])],
        pieceKeys: [...(f.pieceKeys ?? [])],
        tier3Tags: (f.tier3Tags ?? []).map(({ tag, personal, copies }) => (copies === undefined ? { tag, personal } : { tag, personal, copies })),
        vocabulary: [...(f.vocabulary ?? [])],
        uncounted: [...(f.uncounted ?? [])],
        provenance: f.provenance,
        ...(f.publishToSpace === true ? { publishToSpace: true as const } : {}),
        ...(f.speaker === undefined ? {} : { speaker: f.speaker }), ...(f.source === undefined ? {} : { source: f.source }),
        ...(f.zone === undefined ? {} : { zone: f.zone }), ...(f.replaces === undefined ? {} : { replaces: f.replaces }),
        ...(f.typed === undefined ? {} : { typed: f.typed }),
    };
}

/**
 * Whether a write's Tier 3 marks are its content's Tier 3 tags of its namespace, one for each and no other: the masker marks every such tag
 * it writes, and a mark of no tag, or a tag left unmarked, is an answer the contract does not take (services/core/src/http/ingestBody.ts).
 */
export function marksHoldContent(request: Pick<IngestionRequest, 'content' | 'tier3Tags'>, namespace: string): boolean {
    const tags = new Set<string>();
    for (const tag of parseTags(request.content)) if (tag.kind === 'tier3' && tag.namespace === namespace) tags.add(request.content.slice(tag.start, tag.end));
    const marked = new Set(request.tier3Tags.map((mark) => mark.tag));
    return marked.size === request.tier3Tags.length && marked.size === tags.size && [...marked].every((tag) => tags.has(tag));
}

/** Whether a write's marks copy values of other writes alone: a write that copies its own is an answer the contract does not take. */
export function copiesOthers(request: Pick<IngestionRequest, 'tier3Tags'>, namespace: string): boolean {
    return request.tier3Tags.every((mark) => mark.copies === undefined || TIER3_TAG.exec(mark.copies)?.[1] !== namespace);
}

// ------------------------------------------------------------------ vectors

/**
 * The smallest magnitude half precision holds, and the largest, as the index stores a vector: with no component of at least the
 * smallest, a vector may round to the zero vector, which has no direction; a component past the largest compares as the largest, and
 * from 65520 Postgres refuses it.
 */
export const HALF_SMALLEST = 2 ** -24;
export const HALF_LARGEST = 65504;

/**
 * Why the index cannot compare a vector of `width` places, or null, for every vector a row stores: one it could not compare is one no
 * read by its nearest finds, or Postgres refuses. The width is the caller's, and this module loads no schema. Each place is read by its
 * index: every() and some() skip a hole, and join() writes one as nothing.
 */
export function vectorFault(vector: ArrayLike<unknown>, width: number): string | null {
    let finite = vector.length === width;
    for (let i = 0; finite && i < vector.length; i++) finite = typeof vector[i] === 'number' && Number.isFinite(vector[i]);
    if (!finite) return `the vector must be ${width} finite numbers`;
    const components = Array.from(vector as ArrayLike<number>);
    if (!components.some((x) => Math.abs(x) >= HALF_SMALLEST)) return 'no component reaches half precision';
    if (components.some((x) => Math.abs(x) > HALF_LARGEST)) return 'a component is past half precision';
    return null;
}

// ------------------------------------------------------------------ a write's publication and the core's ids

/** The domain of a publication's digest of its source: ours. */
const SPACE_SOURCE_DIGEST = 'gb/1/space-source';

/**
 * The publication of a write of `owner` in the Space `scope` names: the kernel's shape, its digest
 * the SHA-256 of the source it names -- project, Space, owner, write -- under a domain of ours, never of the masked text, which differs at
 * each write. Null where the read rule parses none: an id holding a '/', an app's end user's, or past 1500 UTF-16 code units.
 */
export function spacePublicationFor(scope: { readonly projectId: string; readonly clusterId: string }, owner: Namespace, memoryId: string): SpacePublication | null {
    const sourceDigest = createHash('sha256')
        .update(`${SPACE_SOURCE_DIGEST}\u0000${JSON.stringify([scope.projectId, scope.clusterId, owner.kind, owner.id, memoryId])}`, 'utf8').digest('hex');
    return spacePublicationOf({ projectId: scope.projectId, clusterId: scope.clusterId, ownerId: owner.id, memoryId, sourceDigest });
}

/**
 * The publication a version whose newest write asked for one is stored under (documentStages.ts, transitionToFirst). One no reader could
 * read is a defect, thrown, never a private version in its place: the door refuses such a write before its job
 * (services/core/src/http/ingestWrite.ts, publication_unrepresentable), so a write that reached a stage is a door that let it through.
 */
export function publicationAsked(scope: { readonly projectId: string; readonly clusterId: string }, owner: Namespace, memoryId: string): SpacePublication {
    const publication = spacePublicationFor(scope, owner, memoryId);
    if (publication === null) throw new TypeError('a version asks for a publication to its Space no reader could read, which the door refuses before its job');
    return publication;
}

/**
 * The client's id of a connector item's document in the ingest by document, of one page, keyed by its item: `itm_` and the first 32
 * hex of the SHA-256 of its source, U+0000 and its external id, the separator no text of either holds, so that no pair of the two is
 * another pair's (services/core/src/repositories/maskedIngest.ts, documentOf).
 */
export function itemDocumentId(source: string, externalId: string): string {
    return `itm_${createHash('sha256').update(`${source}\u0000${externalId}`, 'utf8').digest('hex').slice(0, 32)}`;
}

/**
 * A stage's job of a document's version, as the statement that enqueues it derives it (maskedIngest.ts, its SQL twin): its id; its memory
 * id, of the reserved form no client's id is, so that a version's stages are one family the queue runs one job of at a time; and its
 * operation, a text with spaces no Idempotency-Key holds (packages/seal), so that a stage is enqueued once whatever request completes it.
 */
export function stageJobOf(documentId: string, version: number, stage: number): { readonly jobId: string; readonly memoryId: string; readonly operation: string } {
    const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
    return {
        jobId: `job_${sha(`stage job ${documentId} ${version} ${stage}`).slice(0, 32)}`,
        memoryId: inReservedForm(sha(`${documentId}:${version}`).slice(0, 32)),
        operation: sha(`stage ${documentId} ${version} ${stage}`),
    };
}

// ------------------------------------------------------------------ what is refused

export type IngestRejection =
    // Each issue by its JSON Pointer into the body and zod's code, with its message for the client that sent the body:
    // a job's row keeps the pointers alone (services/core/src/worker/ingestWorker.ts).
    | { readonly reason: 'invalid_request'; readonly issues: readonly NamedSchemaIssue[] }
    | { readonly reason: 'unsupported_field'; readonly field: string }
    // The speaker's zone off its bounds (packages/masker-wire, isZone).
    | { readonly reason: 'zone_invalid' }
    | { readonly reason: SpaceWriteRefusal; readonly currentEpoch?: number; readonly readOnly?: true }
    // The API key that enqueued the job no longer holds at its stage's commit: revoked, ended, its overlap with its heir past, its
    // holder barred, or no longer administering the project, or by a grant given since: one reason for all.
    | { readonly reason: 'credential_revoked' };

export type IngestRejectionReason = IngestRejection['reason'];

/**
 * A refusal as a finished job keeps it: its reason and its fields, which say nothing of content -- the contract's issues by their JSON
 * Pointers alone, never their messages: a first stage's end of a page its contract refuses (services/core/src/ingest/document/stageOne.ts).
 */
export function rejectionOutcome(rejection: IngestRejection) {
    if (rejection.reason === 'invalid_request') return { reason: rejection.reason, paths: rejection.issues.map((issue) => issue.path) };
    return { ...rejection };
}

/**
 * The status each refusal answers with, when it answers an HTTP caller at all: a stage's refusal at its commit happens in the queue, where
 * nobody waits on the socket. A body that fails the schema is the client's error, 400, never a 5xx that would say the server's; a key that
 * no longer holds at a stage's commit is credential_revoked, the 401 such a key is answered with (contract.test.ts holds each value).
 */
export const REJECTION_STATUS: Readonly<Record<IngestRejectionReason, number>> = {
    invalid_request: 400,
    unsupported_field: 400,
    zone_invalid: 400,
    operation_not_permitted: 403,
    project_not_found: 404,
    not_a_member: 403,
    project_not_active: 403,
    project_frozen: 423,
    space_not_found: 404,
    space_rekeying: 409,
    stale_epoch: 409,
    credential_revoked: 401,
};

// ------------------------------------------------------------------ what the masker sealed

/** The most pieces of one dictionary, the wire's (packages/masker-wire, MAX_DICTIONARY_PIECES): one more is refused before any job. */
export const MAX_DICTIONARY_PIECES = WIRE_DICTIONARY_PIECES;

/**
 * The most bytes of one piece of a dictionary: the cap the masker closes a blob at (services/masker/src/codec/gbc1.ts, DEFAULT_CAP_BYTES), held
 * here on what it hands over, its text 24,000 characters of base64url at most (gbcBlobBytes).
 */
export const MAX_DICTIONARY_BLOB_BYTES = MAX_DICTIONARY_PIECE_BYTES;

const HEX64 = /^[0-9a-f]{64}$/;
/** A person's name's word key (schema/columns.ts, WORD_KEY): mw1_ and 64 lowercase hex. */
const WORD_KEY_FORM = /^mw1_[0-9a-f]{64}$/;
const HEX16 = /^[0-9a-f]{16}$/;

/** The epoch in a gbc/1 blob's header, its bytes 1 to 4, big-endian: in clear for the core, which opens nothing. */
export function blobEpochOf(blob: Uint8Array): number {
    return ((blob[1]! << 24) | (blob[2]! << 16) | (blob[3]! << 8) | blob[4]!) >>> 0;
}

/** A gbc/1 blob's bytes in canonical base64url, by its shape alone -- its version, 33 fixed bytes and a content --, from `least` to `most`. */
export function gbcBlobBytes(text: string, least: number, most: number): Uint8Array | null {
    if (text.length > Math.ceil((most * 4) / 3) || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
    const bytes = new Uint8Array(Buffer.from(text, 'base64url'));
    if (Buffer.from(bytes).toString('base64url') !== text || bytes.length < Math.max(least, GBC_LEAST_BYTES) || bytes.length > most || bytes[0] !== 1) return null;
    return bytes;
}

/** The fewest bytes of a blob: its 33 fixed bytes and one of content, the last piece of a part as the codec cuts it. */
const GBC_LEAST_BYTES = BLOB_FIXED_BYTES + 1;

const blobText = (least: number, most: number) => z.string().refine((text) => gbcBlobBytes(text, least, most) !== null, 'a gbc/1 blob in canonical base64url, within its bound');

/** A value's blob, whatever its canonical, the wire's: the fixed bytes, a slot's mark and a canonical's width. */
export const VALUE_BLOB_BYTES = REGISTRY_VALUE_BYTES;

/**
 * What the masker hands over beside the masked request: the identities it proposes, its Tier 3 namespace, the dictionary's
 * pieces and each identity's canonical under the Space's epoch key, the stamp, and F, its fingerprint of the request in clear.
 * Read by shape here: the core opens none of it.
 */
export const SealedMaterialSchema = z.object({
    identities: withinBound(z.array(z.object({
        id: z.string().regex(ENTITY_ID),
        class: z.enum(ENTITY_CLASSES),
        type: z.enum(ENTITY_TYPES),
        commitment: z.string().regex(HEX64),
        // A person's name's word keys (mw1_), which the claim keeps with the identity: WORD_KEYS_MOST, each once.
        words: withinBound(z.array(z.string().regex(WORD_KEY_FORM)).length(WORD_KEYS_MOST)).refine((keys) => new Set(keys).size === keys.length).optional(),
        // A name whose type no context gave (packages/masker-wire, WireIdentity): claimed as one read in part (registryWrite.ts, promotion).
        partsOnly: z.literal(true).optional(),
    }).strict().refine((i) => i.words === undefined || (i.class === 'name' && i.type === 'PERSON'), 'a person\'s name alone carries its words\' keys')
        .refine((i) => i.partsOnly === undefined || i.class === 'name', 'a name alone is read in part'))
        .max(MAX_ENTITY_ANCHORS)),
    namespace: z.string().regex(HEX16),
    dictionary: withinBound(z.array(blobText(GBC_LEAST_BYTES, MAX_DICTIONARY_BLOB_BYTES)).min(1).max(MAX_DICTIONARY_PIECES)),
    values: withinBound(z.array(z.object({ id: z.string().regex(ENTITY_ID), blob: blobText(VALUE_BLOB_BYTES, VALUE_BLOB_BYTES) }).strict()).max(MAX_ENTITY_ANCHORS)),
    epoch: z.number().int().min(0).max(MAX_EPOCH),
    maskedBy: z.string().min(1).max(4096),
    fingerprint: z.string().regex(HEX64),
    redactedLarge: z.number().int().min(0),
    // A chat's fact's alone: the names it keeps of the registry's, which its sources tagged, anchors it proposes not (readIngestBody).
    kept: withinBound(z.array(z.object({ id: z.string().regex(ENTITY_ID), type: z.enum(ENTITY_TYPES) }).strict()).max(MAX_ENTITY_ANCHORS)).optional(),
}).strict().superRefine((sealed, ctx) => {
    const ids = new Set(sealed.identities.map((identity) => identity.id));
    if (ids.size !== sealed.identities.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'an identity is proposed once', path: ['identities'] });
    const kept = new Set((sealed.kept ?? []).map((k) => k.id));
    if (kept.size !== (sealed.kept ?? []).length || [...kept].some((id) => ids.has(id))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a name kept once, and none proposed', path: ['kept'] });
    }
    // The invariant of the registry: every identity of the write has its value in the Space, and only those.
    if (new Set(sealed.values.map((value) => value.id)).size !== sealed.values.length || sealed.values.length !== ids.size || sealed.values.some((value) => !ids.has(value.id))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'one value for each identity the request proposes', path: ['values'] });
    }
    const epochs = [...sealed.dictionary, ...sealed.values.map((value) => value.blob)].map((text) => gbcBlobBytes(text, GBC_LEAST_BYTES, Number.MAX_SAFE_INTEGER)).filter((blob) => blob !== null);
    if (epochs.some((blob) => blobEpochOf(blob) !== sealed.epoch)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "every ciphertext is under the sealed epoch", path: ['epoch'] });
});
export type SealedMaterial = z.infer<typeof SealedMaterialSchema>;

/** The registry's part of a write: the claim's verdict and the ciphertexts, which a stage writes as they are (documentStages.ts, saveRegistry). */
export type SealedFamily = {
    /** The namespace the claim reserved. */
    readonly namespace: string;
    /** The winning type by id, every identity of the write. */
    readonly typeMap: TypeMap;
    /** The epoch of the ciphertexts, read off their headers: what a stage's commit compares with the Space's. */
    readonly epoch: number;
    readonly dictionary: readonly Uint8Array[];
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: Uint8Array }>;
    /** Values past 1,024 bytes, redacted: counted in the job's outcome. */
    readonly redactedLarge: number;
};

/** A page job's `sealed` column as a first stage reads it, ciphertexts in base64url. */
export type SealedColumn = {
    readonly epoch: number;
    readonly dictionary: readonly string[];
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
    readonly redactedLarge: number;
};

/** The registry's part of a job, from its three columns. Refuses what the route's contract could not have let through: a defect, thrown. */
export function sealedFamilyOf(column: SealedColumn, namespace: string, typeMap: Readonly<Record<string, string>>): SealedFamily {
    const blob = (text: string): Uint8Array => {
        const bytes = gbcBlobBytes(text, GBC_LEAST_BYTES, Number.MAX_SAFE_INTEGER);
        if (bytes === null) throw new TypeError('a job holds a ciphertext of no gbc/1 shape');
        return bytes;
    };
    const dictionary = column.dictionary.map(blob);
    const values = column.values.map((value) => ({ id: value.id, blob: blob(value.blob) }));
    // What a stage's commit compares is what is written: the blobs' own headers, whatever a word beside them says.
    const epochs = new Set([...dictionary, ...values.map((value) => value.blob)].map(blobEpochOf));
    if (epochs.size > 1) throw new TypeError('a job holds ciphertexts of two epochs');
    return Object.freeze({
        namespace, typeMap: new Map(Object.entries(typeMap)), epoch: epochs.size === 1 ? [...epochs][0]! : column.epoch, dictionary, values, redactedLarge: column.redactedLarge,
    });
}
