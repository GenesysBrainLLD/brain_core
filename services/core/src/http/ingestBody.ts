// The body of a masked ingest, as the contract reads it (services/core/src/ingest/contract.ts, TextIngestionRequestSchema and
// SealedMaterialSchema), with what the masker sealed beside it, read before any statement and any model. A body refused here has cost
// its bytes, the count of its structure on them (services/core/src/http/bodyStructure.ts), and the parse of a structure that count
// bounded; its route reads no body of a request whose bearer has no session's shape (services/core/src/http/answers.ts). THE BOUNDS:
// every list a body carries -- 512 entity anchors, 1,024 mention lookup pairs -- and its provenance's fields, not its content, which
// 10 MB bound (INGEST_BODY_LIMIT_BYTES); its structure twice the largest body the contract takes (INGEST_BODY_STRUCTURE), counted
// before it is parsed; and every list counted at its bound before a schema reads it (pastBound), since the schema makes an issue of each
// entry it refuses. A refusal is 400 invalid_request, its issues the contract's by their JSON Pointers, cut as every answer's are. A memory
// id of the reserved form (packages/masker-wire, CLIENT_MEMORY_ID) is refused here, 400 memory_id_reserved, before any statement binds
// it: a code of its own, the id being of the grammar and only its form refused, as the sealed route answers it too.

import { CLIENT_MEMORY_ID, TYPED_RECORDS_MOST, WORD_KEYS_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { jsonPointer } from '../../../../packages/surface/src/index.ts';
import {
    MAX_DICTIONARY_PIECES, MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS, MAX_WRITE_ENTRIES, MAX_WRITE_KEYS, MAX_WRITE_TIER3_TAGS, SealedMaterialSchema, copiesOthers,
    marksHoldContent, parseIngestionRequest, proposedTypes, type IngestionRequest, type IngestRejection, type SealedMaterial,
} from '../ingest/contract.ts';
import { internal } from './answers.ts';
import { twice, type StructureCount } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues, type ProblemAnswer } from './problem.ts';

/** The most bytes an ingest's body may hold: 10 MB of JSON, past the largest body the contract takes (LARGEST_INGEST_BODY). */
export const INGEST_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

/**
 * The structure of the largest masked ingest the route takes, as the boundary counts it: every field given, each list at its bound -- 512
 * anchors, 1,024 lookup pairs, 512 URL writings, 10,000 keys of each kind, 10,000 Tier 3 marks, 30,000 vocabulary entries --, what was
 * sealed: 512 identities and values, MAX_DICTIONARY_PIECES pieces. services/core/src/http/bodyStructure.test.ts builds it and counts it.
 */
export const LARGEST_INGEST_BODY: StructureCount = Object.freeze({ depth: 4, values: 91_449, keys: 28_225 });

/** The most structure an ingest's body may hold, counted before it is parsed: twice the largest's. Provisional. */
export const INGEST_BODY_STRUCTURE = twice(LARGEST_INGEST_BODY);

/** The lists of a text's source, each with its contract's bound. */
const SOURCE_LISTS: ReadonlyArray<readonly [name: string, bound: number]> = [
    ['entityAnchors', MAX_ENTITY_ANCHORS], ['mentionLookupV1', MAX_MENTION_LOOKUP_PAIRS], ['urlWritingsV1', MAX_URL_WRITINGS], ['erasureKeys', MAX_WRITE_KEYS],
    ['pieceKeys', MAX_WRITE_KEYS], ['tier3Tags', MAX_WRITE_TIER3_TAGS], ['vocabulary', MAX_WRITE_ENTRIES], ['uncounted', MAX_WRITE_ENTRIES],
];

/** The members of an object, none of anything else. */
const membersOf = (value: unknown): Readonly<Record<string, unknown>> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** A list of a body: its place, what stands there, its bound, and the message that refuses it past that bound. */
type BoundedList = readonly [path: string, list: unknown, bound: number, past: string];
const atMost = (bound: number): string => `Array must contain at most ${bound} element(s)`;

/**
 * The lists of a source and of what was sealed, in the contract's order; the message is the schema's own for what was sealed, one of the
 * route's for the source. Given one at a time, so that no identity is read for its words before the identities are within their bound.
 */
function* sourceAndSealedLists(body: Readonly<Record<string, unknown>>): Generator<BoundedList> {
    const source = membersOf(body.source);
    for (const [name, bound] of SOURCE_LISTS) yield [`/source/${name}`, source[name], bound, `a list of at most ${bound} entries`];
    const { identities, dictionary, values, kept } = membersOf(body.sealed);
    yield ['/sealed/identities', identities, MAX_ENTITY_ANCHORS, atMost(MAX_ENTITY_ANCHORS)];
    for (const [i, identity] of Array.isArray(identities) ? identities.entries() : []) {
        yield [`/sealed/identities/${i}/words`, membersOf(identity).words, WORD_KEYS_MOST, `Array must contain exactly ${WORD_KEYS_MOST} element(s)`];
    }
    yield ['/sealed/dictionary', dictionary, MAX_DICTIONARY_PIECES, atMost(MAX_DICTIONARY_PIECES)];
    yield ['/sealed/values', values, MAX_ENTITY_ANCHORS, atMost(MAX_ENTITY_ANCHORS)];
    yield ['/sealed/kept', kept, MAX_ENTITY_ANCHORS, atMost(MAX_ENTITY_ANCHORS)];
}

/** The lists of a typed write, each message the schema's own. */
const typedLists = (typed: unknown): BoundedList[] => ['records', 'at', 'macs'].map((name) => [`/typed/${name}`, membersOf(typed)[name], TYPED_RECORDS_MOST, atMost(TYPED_RECORDS_MOST)]);

/** The refusal of the first list past its bound: one issue, none of its entries read. Null where each is within it. */
function pastBound(lists: Iterable<BoundedList>): IngestRejection | null {
    for (const [path, list, bound, message] of lists) if (Array.isArray(list) && list.length > bound) return { reason: 'invalid_request', issues: [{ path, code: 'too_big', message }] };
    return null;
}

export type IngestBodyReading =
    | { readonly ok: true; readonly request: IngestionRequest; readonly sealed: SealedMaterial; readonly job: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly answer: ProblemAnswer };

/**
 * A refusal of the contract's, as the route answers it: 400 invalid_request, with the issues the client can read of it, or a speaker's zone
 * off its bounds, 400 zone_invalid. The contract's parse refuses nothing else; another reason here is a defect, 500.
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
    const body = membersOf(raw);
    const long = pastBound(sourceAndSealedLists(body));
    if (long !== null) return refusedBody(long);
    const { sealed: rawSealed, ...job } = body;
    const parsedSealed = SealedMaterialSchema.safeParse(rawSealed);
    if (!parsedSealed.success) return { ok: false, answer: invalidRequest(schemaIssues(parsedSealed.error.issues, rawSealed).map((issue) => ({ ...issue, path: `/sealed${issue.path}` })), 'invalid_request') };
    const sealed = parsedSealed.data;
    // A fact's names it keeps of the registry's are its anchors beside those it proposes; no other write keeps any.
    if (!fact && sealed.kept !== undefined) {
        return refusedBody({ reason: 'invalid_request', issues: [{ path: '/sealed/kept', code: 'custom', message: 'a chat\'s fact alone keeps names of the registry\'s' }] });
    }
    const anchored = [...sealed.identities, ...(sealed.kept ?? [])];
    // A typed write with a list past its bound is not given to the contract. The rest refused by a code of its own, as for a zone off its
    // bounds, is answered so, as beside any other fault; refused by its issues, it is answered with the list's alone.
    const longTyped = pastBound(typedLists(job.typed));
    const parsed = parseIngestionRequest(longTyped === null ? job : { ...job, typed: undefined }, new Map(anchored.map((identity) => [identity.id, identity.type])));
    if (longTyped !== null && (parsed.ok || parsed.rejection.reason === 'invalid_request')) return refusedBody(longTyped);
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
