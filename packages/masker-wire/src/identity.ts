// The identity step's calls on the internal channel:
// identity.step reads a project's documents present, judges a slice of what its classes need within its budget, and answers the rows it
// adds to the project's archives and, once nothing is left to judge, the generation to publish; identity.classes computes the classes of
// an administrator's operation, or of a person's erasure, with the same function and the scores of the last step, sealed in the
// generation; identity.archives names the rows of the archives that hold what an erasure takes; identity.unlinked the identities a step
// read beside a person's class and did not link, an erasure's candidates; identity.runtime the judge's fingerprint, so that a runner
// started on a new runtime asks a step of every project another computed. Every archive's row is an HMAC and a seal only the masker opens
// (services/masker/src/identity/archives.ts): no score, pair judged, shared key or text reaches the core in clear, and what the core
// learns of a step is the generation it publishes, for each identity linked its root, and its classes' name keys, as many a class.

import type { WireWrap } from './wrap.ts';

/** The most identities a class holds: the most the judge's cap of 256 pairs between two classes lets one reach, and a manual link's bound. */
export const CLASS_IDENTITIES_MOST = 257;

/** The most bytes of a step's call or of one of its parts, in UTF-8: what the masker reads of it in a stretch as short as a step's own. */
export const STEP_PART_BYTES = 1024 * 1024;

/** The most bytes of a slice's inputs the masker holds between its parts: a project past them is not stepped. */
export const STEP_INPUTS_MOST_BYTES = 256 * 1024 * 1024;

/**
 * The most name identities a slice's inputs name: a project past them is not stepped, so that the step's heap and its work
 * before its first pass, which no budget cuts, stay bounded: at 20,000 names 1.4 GB at the peak and 2.3 s on the Mac mini.
 */
export const STEP_NAMES_MOST = 20_000;

/** The most vetoes a masking call carries: past them the call says so and carries none (Vetoes). */
export const VETOES_CARRIED_MOST = 2_048;

/**
 * A project's administrators' vetoes as a masking reads them: each pair of identities, the smaller id
 * first, that no join the masking makes may cross, its page's coreference's among them; `past` where the project holds more than
 * VETOES_CARRIED_MOST, the pairs then none, so that the masking makes no such join at all (services/masker/src/tags/vetoes.ts).
 */
export type Vetoes = { readonly pairs: ReadonlyArray<readonly [string, string]>; readonly past: boolean };

/**
 * The most keys a question's names send (services/masker/src/identity/names.ts): one a name at the most, of the most names a request
 * names (index.ts, MAX_ENTITY_ANCHORS); a search carries them each once.
 */
export const NAME_KEYS_MOST = 512;

/** A question's names' keys as a search carries them: at most NAME_KEYS_MOST, each nk1_ and 64 lowercase hex, one a name, two names of one text one each. */
export const isNameKeyList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.length <= NAME_KEYS_MOST
    && value.every((k) => typeof k === 'string' && /^nk1_[0-9a-f]{64}$/u.test(k));

/** A project of no veto's: what a masking with no core behind it, the benchmark's or a lesson's, is handed. */
export const NO_VETOES: Vetoes = Object.freeze({ pairs: Object.freeze([]), past: false });

const IDENTITY_ID = /^[0-9a-f]{16}$/;

/** Vetoes as the wire carries them: at most VETOES_CARRIED_MOST pairs of two ids of 16 lowercase hex, the smaller first; none where past. */
export function isVetoes(value: unknown): value is Vetoes {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const v = value as Record<string, unknown>;
    if (Object.keys(v).length !== 2 || typeof v.past !== 'boolean' || !Array.isArray(v.pairs)) return false;
    if (v.pairs.length > (v.past ? 0 : VETOES_CARRIED_MOST)) return false;
    return v.pairs.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string'
        && IDENTITY_ID.test(p[0]) && IDENTITY_ID.test(p[1]) && p[0] < p[1]);
}

/** An identity of the project and the root its class is published under: another identity, its own root. */
export type IdentityLink = { readonly id: string; readonly root: string };

/** A row of an archive as the core keeps it: its key, an HMAC in 64 lowercase hex, and its seal in base64url. */
export type SealedRow = { readonly key: string; readonly sealed: string };

/** A write of a document present: its namespace, its Space and family, the epoch of its dictionary, every wrap of that epoch, its pieces. */
export type StepWrite = {
    readonly namespace: string; readonly space: string; readonly family: string; readonly epoch: number;
    readonly wraps: readonly WireWrap[]; readonly dictionary: readonly string[];
};

/** A passage of a document present: its document and version, its page, its place in the document, its write, its masked text. */
export type StepPassage = {
    readonly document: string; readonly version: number; readonly page: number; readonly ordinal: number; readonly namespace: string; readonly text: string;
};

/** A name's identity its pages name: the type the registry saved, and its canonical as one Space holds it, with that value's epoch's wraps. */
export type StepIdentity = {
    readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION'; readonly space: string; readonly value: string; readonly wraps: readonly WireWrap[];
};

/** An administrator's input as the state holds it: a veto or a link, the smaller id first, its version, a link's type, and whether an unmerge wrote a veto. */
export type StepInput = {
    readonly kind: 'veto' | 'link'; readonly a: string; readonly b: string; readonly version: number; readonly type: string | null; readonly unmerge: boolean;
};

export type IdentityStepRequest = {
    readonly workspace: string;
    /** Every root in service of the workspace, one per kid of K_wrap. */
    readonly roots: readonly WireWrap[];
    /** The model's milliseconds the slice may spend: past them it answers what it judged, and the step resumes from the cache. */
    readonly budgetMs: number;
    /** The generation the slice publishes where no other is published meanwhile: its name keys are that generation's. */
    readonly generation: number;
    /** The documents present, each id once, with the version a reader sees. */
    readonly documents: ReadonlyArray<{ readonly id: string; readonly version: number }>;
    readonly writes: readonly StepWrite[];
    readonly passages: readonly StepPassage[];
    readonly identities: readonly StepIdentity[];
    /** The type the registry saved of each identity the inputs name, so that a veto's or a link's two sides are typed. */
    readonly types: ReadonlyArray<{ readonly id: string; readonly type: string }>;
    readonly inputs: readonly StepInput[];
    /** The project's archives, whole: the candidates' key index, the judgments' cache, the proposals' cache. */
    readonly keys: readonly SealedRow[];
    readonly judgments: readonly SealedRow[];
    readonly proposals: readonly SealedRow[];
    /**
     * The slice's lease, registered at the masker before its inputs were read (a part 0), and the parts sent before the call, whose lists
     * stand before the call's own: 0 where the call carries every input. The masker takes no call of a lease it does not hold.
     */
    readonly staged: { readonly slice: string; readonly parts: number };
};

/** A part of a slice's inputs sent before its call: some of its lists' items, in their order, held by the masker for that slice alone. */
export type IdentityStageRequest = {
    readonly workspace: string;
    /** The slice's lease, which names its parts: a part of another slice replaces them. */
    readonly slice: string;
    /** Its place among the slice's parts, from 1; 0 registers the slice's lease before its inputs are read, and carries no item. */
    readonly part: number;
} & Pick<IdentityStepRequest, typeof STEP_LISTS[number]>;

/** A slice's lists, in the order a part carries them. */
export const STEP_LISTS = ['documents', 'writes', 'passages', 'identities', 'types', 'inputs', 'keys', 'judgments', 'proposals'] as const;

/** A part's lists of no item: a lease's registration, sent before what its call reads, and what another part does not carry. */
export const NO_ITEMS = Object.freeze(Object.fromEntries(STEP_LISTS.map((name) => [name, Object.freeze([])]))) as unknown as Pick<IdentityStageRequest, typeof STEP_LISTS[number]>;

/** The slice's parts the masker holds once it holds this one: none once its lease is registered. */
export type IdentityStageAnswer = { readonly held: number };

/** What a slice counts, never a name: the step's work, and how much of it the model did. */
export type IdentityStepCounts = {
    readonly pages: number; readonly nodes: number; readonly candidates: number; readonly proposed: number; readonly pairs: number;
    readonly closure: number; readonly rounds: number; readonly passes: number; readonly cached: number; readonly modelMs: number;
    readonly pagesUnread: number;
};

/** A key a generation publishes of its classes' names (services/masker/src/identity/names.ts): nk1_ and 64 hex, and an identity of its class. */
export type NameKeyRow = { readonly key: string; readonly entity: string };

export type IdentityStepAnswer = {
    /** The judge's runtime fingerprint every new row was made under. */
    readonly fingerprint: string;
    readonly keys: readonly SealedRow[];
    readonly judgments: readonly SealedRow[];
    readonly proposals: readonly SealedRow[];
    /** Once the step is done: the rows of another runtime, or naming a document, a write or a passage no longer present. */
    readonly stale: { readonly keys: readonly string[]; readonly judgments: readonly string[]; readonly proposals: readonly string[] };
    /** The generation to publish, once the closure names no pair left to judge; null while a slice ends past its budget. */
    readonly publication: { readonly links: readonly IdentityLink[]; readonly state: string; readonly names: readonly NameKeyRow[] } | null;
    readonly counts: IdentityStepCounts;
};

/** An administrator's operation as the masker computes it, or a person's erasure. */
export type ClassesOperation =
    | { readonly kind: 'link'; readonly pair: readonly [string, string]; readonly type: string | null }
    | { readonly kind: 'veto'; readonly pair: readonly [string, string] }
    | { readonly kind: 'unmerge'; readonly members: readonly string[] }
    | { readonly kind: 'removal'; readonly unmerge: number }
    | { readonly kind: 'erasure'; readonly identities: readonly string[] };

export type IdentityClassesRequest = {
    readonly workspace: string;
    readonly roots: readonly WireWrap[];
    /** The current generation's sealed state, the last step's scores and types; null where none is published or it holds none. */
    readonly state: string | null;
    /** The type the registry saved of each identity the inputs and the operation name: a node's type is the state's where it holds one. */
    readonly types: ReadonlyArray<{ readonly id: string; readonly type: string }>;
    readonly inputs: readonly StepInput[];
    /** The version the operation's input is written at: the generation it publishes. */
    readonly version: number;
    readonly operation: ClassesOperation;
    /** Each name identity of the project, with a value of its canonical and that value's epoch's wraps: what its keys are computed from. */
    readonly identities: readonly StepIdentity[];
    /**
     * Where the identities would take the call past MASKER_CALL_MAX_BYTES, the lease they were sent under in parts before it (identity.stage),
     * and the parts, whose identities stand before the call's own; null where the call carries them all.
     */
    readonly staged: { readonly slice: string; readonly parts: number } | null;
};

/** A manual link a veto, the bound or two types keep out of any class. */
export type ClassesRefusal = { readonly a: string; readonly b: string; readonly version: number; readonly why: 'veto' | 'size' | 'type' };

export type IdentityClassesAnswer = {
    /** Why the operation writes nothing: an identity in no class with another, a link refused by its problem, no cut left of the unmerge; null where it writes. */
    readonly refusal: 'not_one_class' | 'link_across_veto' | 'class_too_large' | 'link_type' | 'unmerge_not_found' | null;
    /** The vetoes the operation writes, each replacing a link on its pair; the link, replacing a veto on its own; the unmerge's vetoes it lifts. */
    readonly write: {
        readonly vetoes: ReadonlyArray<readonly [string, string]>; readonly link: { readonly pair: readonly [string, string]; readonly type: string | null } | null;
        readonly lifted: ReadonlyArray<readonly [string, string]>;
    };
    readonly links: readonly IdentityLink[];
    /** The classes of the identities the operation names, an identity of no class in one of its own. */
    readonly classes: ReadonlyArray<{ readonly root: string; readonly type: string; readonly members: readonly string[] }>;
    readonly refused: readonly ClassesRefusal[];
    /** The state the generation it publishes keeps: the same scores, the erased identities' taken out. */
    readonly state: string | null;
    /** The keys the generation it publishes holds, a step's rule on its classes; none where it writes nothing. */
    readonly names: readonly NameKeyRow[];
};

/** What of an erasure the archives hold: the identities erased and the passages and writes their erasure rewrote or retired. */
export type IdentityArchivesRequest = {
    readonly workspace: string;
    readonly roots: readonly WireWrap[];
    readonly identities: readonly string[];
    readonly passages: ReadonlyArray<{ readonly document: string; readonly ordinal: number }>;
    readonly writes: readonly string[];
    readonly keys: readonly SealedRow[];
    readonly judgments: readonly SealedRow[];
    readonly proposals: readonly SealedRow[];
};

/** The rows to delete, by key: each that names one of the identities, passages or writes, or does not open. */
export type IdentityArchivesAnswer = { readonly keys: readonly string[]; readonly judgments: readonly string[]; readonly proposals: readonly string[] };

/** An erasure's candidates the step read: her class's identities, and the sealed states of the generations it is proposed or confirmed at. */
export type IdentityUnlinkedRequest = {
    readonly workspace: string;
    readonly roots: readonly WireWrap[];
    readonly identities: readonly string[];
    readonly states: readonly string[];
};

/** Each identity every state's scores pair with one of hers and that is none of hers, once, by id: what the step read and did not link. */
export type IdentityUnlinkedAnswer = { readonly unlinked: readonly string[] };

/** The judge's runtime asked, of no member. */
export type IdentityRuntimeRequest = Readonly<Record<string, never>>;

/** The judge's runtime as the masker reads it: its fingerprint, which names its weights, its packages, its machine and its driver. */
export type IdentityRuntimeAnswer = { readonly fingerprint: string };

const HEX64 = /^[0-9a-f]{64}$/u;
const HEX16 = /^[0-9a-f]{16}$/u;
const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
const exactly = (v: Readonly<Record<string, unknown>>, members: readonly string[]) => Object.keys(v).length === members.length && members.every((m) => Object.hasOwn(v, m));
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isKeys = (v: unknown): boolean => Array.isArray(v) && v.every((k) => typeof k === 'string' && HEX64.test(k)) && new Set(v).size === v.length;
const isRows = (v: unknown): boolean => Array.isArray(v) && v.every((r) => isRecord(r) && exactly(r, ['key', 'sealed']) && typeof r.key === 'string'
    && HEX64.test(r.key) && typeof r.sealed === 'string' && /^[A-Za-z0-9_-]+$/u.test(r.sealed)) && new Set(v.map((r) => (r as SealedRow).key)).size === v.length;
const isLinks = (v: unknown): boolean => Array.isArray(v) && v.every((l) => isRecord(l) && exactly(l, ['id', 'root']) && typeof l.id === 'string' && HEX16.test(l.id)
    && typeof l.root === 'string' && HEX16.test(l.root) && l.id !== l.root);
const isPair = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string' && HEX16.test(x)) && v[0] < v[1];
const COUNTS = ['pages', 'nodes', 'candidates', 'proposed', 'pairs', 'closure', 'rounds', 'passes', 'cached', 'modelMs', 'pagesUnread'];
const isNames = (v: unknown): boolean => Array.isArray(v) && v.every((n) => isRecord(n) && exactly(n, ['key', 'entity']) && typeof n.key === 'string'
    && /^nk1_[0-9a-f]{64}$/u.test(n.key) && typeof n.entity === 'string' && HEX16.test(n.entity)) && new Set(v.map((n) => (n as NameKeyRow).key)).size === v.length;

/** A slice's answer, of exactly its members: an answer of another shape is the channel's failure, never a value. */
export function isIdentityStepAnswer(body: unknown): body is IdentityStepAnswer {
    if (!isRecord(body) || !exactly(body, ['fingerprint', 'keys', 'judgments', 'proposals', 'stale', 'publication', 'counts'])) return false;
    const { stale, publication, counts } = body;
    return typeof body.fingerprint === 'string' && HEX64.test(body.fingerprint) && isRows(body.keys) && isRows(body.judgments) && isRows(body.proposals)
        && isRecord(stale) && exactly(stale, ['keys', 'judgments', 'proposals']) && isKeys(stale.keys) && isKeys(stale.judgments) && isKeys(stale.proposals)
        && (publication === null || (isRecord(publication) && exactly(publication, ['links', 'state', 'names']) && isLinks(publication.links)
            && typeof publication.state === 'string' && isNames(publication.names)))
        && isRecord(counts) && exactly(counts, COUNTS) && COUNTS.every((c) => isCount(counts[c]));
}

/** The parts held, of exactly that member: a count, 0 for a lease's registration. */
export function isIdentityStageAnswer(body: unknown): body is IdentityStageAnswer {
    return isRecord(body) && exactly(body, ['held']) && isCount(body.held);
}

/** An operation's answer, of exactly its members. */
export function isIdentityClassesAnswer(body: unknown): body is IdentityClassesAnswer {
    if (!isRecord(body) || !exactly(body, ['refusal', 'write', 'links', 'classes', 'refused', 'state', 'names'])) return false;
    const { write } = body;
    return (body.refusal === null || ['not_one_class', 'link_across_veto', 'class_too_large', 'link_type', 'unmerge_not_found'].includes(body.refusal as string))
        && isRecord(write) && exactly(write, ['vetoes', 'link', 'lifted']) && Array.isArray(write.vetoes) && write.vetoes.every(isPair)
        && Array.isArray(write.lifted) && write.lifted.every(isPair)
        && (write.link === null || (isRecord(write.link) && exactly(write.link, ['pair', 'type']) && isPair(write.link.pair)
            && (write.link.type === null || typeof write.link.type === 'string')))
        && isLinks(body.links) && Array.isArray(body.classes) && body.classes.every((c) => isRecord(c) && exactly(c, ['root', 'type', 'members'])
            && typeof c.root === 'string' && HEX16.test(c.root) && typeof c.type === 'string' && Array.isArray(c.members)
            && c.members.every((m) => typeof m === 'string' && HEX16.test(m)))
        && Array.isArray(body.refused) && body.refused.every((r) => isRecord(r) && exactly(r, ['a', 'b', 'version', 'why']) && isPair([r.a, r.b])
            && isCount(r.version) && ['veto', 'size', 'type'].includes(r.why as string))
        && (body.state === null || typeof body.state === 'string') && isNames(body.names);
}

/** The rows to delete, of exactly its three lists of keys. */
export function isIdentityArchivesAnswer(body: unknown): body is IdentityArchivesAnswer {
    return isRecord(body) && exactly(body, ['keys', 'judgments', 'proposals']) && isKeys(body.keys) && isKeys(body.judgments) && isKeys(body.proposals);
}

/** The identities unlinked, of exactly that member: ids, each once, in order. */
export function isIdentityUnlinkedAnswer(body: unknown): body is IdentityUnlinkedAnswer {
    return isRecord(body) && exactly(body, ['unlinked']) && Array.isArray(body.unlinked)
        && body.unlinked.every((id, i) => typeof id === 'string' && HEX16.test(id) && (i === 0 || (body.unlinked as string[])[i - 1]! < id));
}

/** The runtime's fingerprint, of exactly that member, 64 lowercase hex. */
export function isIdentityRuntimeAnswer(body: unknown): body is IdentityRuntimeAnswer {
    return isRecord(body) && exactly(body, ['fingerprint']) && typeof body.fingerprint === 'string' && HEX64.test(body.fingerprint);
}
