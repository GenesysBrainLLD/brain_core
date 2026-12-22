// The body of a masked ingest, as the contract reads it (services/core/src/ingest/contract.ts, TextIngestionRequestSchema and
// SealedMaterialSchema), with what the masker sealed beside it, read before any statement and any model. A body refused here has cost
// its bytes, the count of its structure on them (services/core/src/http/bodyStructure.ts), and the parse of a structure that count
// bounded; its route reads a body of the masker's alone, by its certificate and an admission's ticket (services/core/src/http/ingestRoute.ts).
// THE BOUNDS: the contract's, of every list it names -- 512 entity anchors, 1,024 mention lookup pairs -- and of a provenance's fields; and the
// route's, of the body's bytes (INGEST_BODY_LIMIT_BYTES) and of its structure, counted before it is parsed (INGEST_BODY_STRUCTURE), which
// alone bound a content and a typed record's members. A list past its bound is one issue, and none of its entries is read: one of `source` is
// counted here, before the contract reads anything (LISTS), one of `sealed` or of `typed` stopped by its own schema (contract.ts,
// withinBound). A refusal is a 400: invalid_request, its issues by their JSON Pointers, cut as every answer's are; zone_invalid, a speaker's
// zone off its bounds; or memory_id_reserved, a memory id of the reserved form (packages/masker-wire, CLIENT_MEMORY_ID), refused here before
// any statement binds it: a code of its own, the id being of the grammar and only its form refused, as the sealed route answers it too.

import { CLIENT_MEMORY_ID } from '../../../../packages/masker-wire/src/index.ts';
import { jsonPointer } from '../../../../packages/surface/src/index.ts';
import {
    MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS, MAX_WRITE_ENTRIES, MAX_WRITE_KEYS, MAX_WRITE_TIER3_TAGS, SealedMaterialSchema, copiesOthers, marksHoldContent, parseIngestionRequest,
    proposedTypes, type IngestionRequest, type IngestRejection, type SealedMaterial,
} from '../ingest/contract.ts';
import { internal } from './answers.ts';
import { twice, type StructureCount } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues, type ProblemAnswer } from './problem.ts';

/** The most bytes an ingest's body may hold, 10 MiB of JSON: the route's bound and not the contract's, which bounds no content and takes a longer body. */
export const INGEST_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

/**
 * The structure, as the boundary counts it, of the masked ingest the budget is made from: a page's, each list of its source at its bound --
 * 512 anchors, 1,024 lookup pairs, 512 URL writings, 10,000 keys of each kind, 10,000 Tier 3 marks, 30,000 vocabulary entries --, and what
 * was sealed: 512 identities and values, MAX_DICTIONARY_PIECES pieces. Not the largest the contract takes: it holds no key of the words of a
 * person's name, which each identity may carry a level deeper, no value a mark copies, no name a chat's fact keeps, for which the double below
 * has room, and no typed write's records, whose members the contract does not bound and the double does.
 * services/core/src/http/bodyStructure.test.ts counts it, as services/core/src/http/testing/largestIngest.ts builds it.
 */
export const LARGEST_INGEST_BODY: StructureCount = Object.freeze({ depth: 4, values: 91_449, keys: 28_225 });

/** The most structure an ingest's body may hold, counted before it is parsed: twice that ingest's. Provisional. */
export const INGEST_BODY_STRUCTURE = twice(LARGEST_INGEST_BODY);

/** The lists of a masked ingest's `source`, in the contract's order, each at its contract's bound. */
const LISTS: ReadonlyArray<readonly [path: string, read: (source: Record<string, unknown>) => unknown, bound: number]> = [
    ['/source/entityAnchors', (source) => source.entityAnchors, MAX_ENTITY_ANCHORS],
    ['/source/mentionLookupV1', (source) => source.mentionLookupV1, MAX_MENTION_LOOKUP_PAIRS],
    ['/source/urlWritingsV1', (source) => source.urlWritingsV1, MAX_URL_WRITINGS],
    ['/source/erasureKeys', (source) => source.erasureKeys, MAX_WRITE_KEYS],
    ['/source/pieceKeys', (source) => source.pieceKeys, MAX_WRITE_KEYS],
    ['/source/tier3Tags', (source) => source.tier3Tags, MAX_WRITE_TIER3_TAGS],
    ['/source/vocabulary', (source) => source.vocabulary, MAX_WRITE_ENTRIES],
    ['/source/uncounted', (source) => source.uncounted, MAX_WRITE_ENTRIES],
];

export type IngestBodyReading =
    | { readonly ok: true; readonly request: IngestionRequest; readonly sealed: SealedMaterial; readonly job: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly answer: ProblemAnswer };

/**
 * A refusal of the contract's, as the route answers it: 400 invalid_request, with the issues the client can read of it, or with the place of
 * a field it takes in no request (UNSUPPORTED_FIELDS); or a speaker's zone off its bounds, 400 zone_invalid. The contract's parse refuses
 * nothing else; another reason here is a defect, 500.
 */
export function refusedBody(rejection: IngestRejection): Extract<IngestBodyReading, { readonly ok: false }> {
    if (rejection.reason === 'invalid_request') return { ok: false, answer: invalidRequest(rejection.issues, 'invalid_request') };
    if (rejection.reason === 'zone_invalid') return { ok: false, answer: refused('zone_invalid') };
    if (rejection.reason === 'unsupported_field') {
        return { ok: false, answer: invalidRequest([{ path: jsonPointer(rejection.field.split('.')), code: 'unsupported_field' }]) };
    }
    return { ok: false, answer: internal({ refusal: rejection.reason }) };
}

/**
 * A masked ingest's body read by the contract, or the answer that refuses it: `sealed` by its shape, the request as the job will hold it. Every
 * anchor names an identity the masker proposes, the request's epoch is its ciphertexts', the Tier 3 marks are the content's tags of its namespace,
 * and a client's memory id of a client's form (else 400 memory_id_reserved); a turn's fact's (`fact`) is the masker's channel's to hold.
 */
export function readIngestBody(raw: unknown, fact = false, copies: readonly string[] = []): IngestBodyReading {
    const { sealed: rawSealed, ...job } = (raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    const source = job.source;
    if (source !== null && typeof source === 'object' && !Array.isArray(source)) {
        for (const [path, read, bound] of LISTS) {
            const list = read(source as Record<string, unknown>);
            if (Array.isArray(list) && list.length > bound) {
                return refusedBody({ reason: 'invalid_request', issues: [{ path, code: 'too_big', message: `a list of at most ${bound} entries` }] });
            }
        }
    }
    const parsedSealed = SealedMaterialSchema.safeParse(rawSealed);
    if (!parsedSealed.success) return { ok: false, answer: invalidRequest(schemaIssues(parsedSealed.error.issues, rawSealed).map((issue) => ({ ...issue, path: `/sealed${issue.path}` })), 'invalid_request') };
    const sealed = parsedSealed.data;
    // A fact's names it keeps of the registry's are its anchors beside those it proposes; no other write keeps any.
    if (!fact && sealed.kept !== undefined) {
        return refusedBody({ reason: 'invalid_request', issues: [{ path: '/sealed/kept', code: 'custom', message: 'a chat\'s fact alone keeps names of the registry\'s' }] });
    }
    const anchored = [...sealed.identities, ...(sealed.kept ?? [])];
    const parsed = parseIngestionRequest(job, new Map(anchored.map((identity) => [identity.id, identity.type])));
    if (!parsed.ok) return refusedBody(parsed.rejection);
    const proposed = new Set(anchored.map((identity) => identity.id));
    if ([...proposedTypes(parsed.request.entityAnchors).keys()].some((id) => !proposed.has(id))) {
        return refusedBody({ reason: 'invalid_request', issues: [{ path: '/source/entityAnchors', code: 'custom', message: 'an entity anchor names an identity the request proposes' }] });
    }
    if (parsed.request.epoch !== sealed.epoch) return refusedBody({ reason: 'invalid_request', issues: [{ path: '/source/epoch', code: 'custom', message: "the request's epoch is its ciphertexts'" }] });
    if (!marksHoldContent(parsed.request, sealed.namespace)) {
        return refusedBody({ reason: 'invalid_request', issues: [{ path: '/source/tier3Tags', code: 'custom', message: "a mark for each of the content's Tier 3 tags of its namespace, and no other" }] });
    }
    // A chat's fact copies values of other writes, as the masker moved them (services/masker/src/calls/facts.ts); a write those its envelope
    // declares it copies, as the masker made them its values (calls/copies.ts); none its own.
    const declared = new Set(copies);
    if (!copiesOthers(parsed.request, sealed.namespace) || (!fact && parsed.request.tier3Tags.some((mark) => mark.copies !== undefined && !declared.has(mark.copies)))) {
        return refusedBody({ reason: 'invalid_request', issues: [{ path: '/source/tier3Tags', code: 'custom', message: 'a value copied of another write, a fact\'s or one its write declares' }] });
    }
    if (!fact && !CLIENT_MEMORY_ID.test(parsed.request.memoryId)) return { ok: false, answer: refused('memory_id_reserved') };
    return { ok: true, request: parsed.request, sealed, job };
}
