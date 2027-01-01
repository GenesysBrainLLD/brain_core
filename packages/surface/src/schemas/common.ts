// The schemas every part of the surface shares: the ids' grammars, a client's public key, the reply key and the reply
// the core encrypts for it (gbcrep/1), the sealed envelope, the consent and the presentation of the masking, and the
// problem every refusal answers.

import { APP_ID_FORMAT, KEY_OPERATIONS } from '../../../kernel-authorization/src/index.ts';
import {
    CLEAR_LEVELS, DEGRADED_REASONS, EXIT_FAMILIES, EXIT_LEVELS, HELD_REASONS, RELEASE_FAMILIES, SEALED_CLEAR, SEARCH_MOST_SPACES, TLS_CLEAR, WRITERS_MOST, type ClearLevel,
    type ClearMode, type ExitFamily, type ReleaseFamily,
} from '../../../masker-wire/src/index.ts';
import { MINTED_CONVERSATION_ID } from '../../../seal/src/formats.ts';
import { ACTIONS } from '../actions.ts';
import { z, annotate, annotatedRef, component, exclusive } from '../zod.ts';

// A job's id, as a path names it: the channel's grammar (packages/masker-wire), where the edge in the masker reads it too.
export { JOB_ID } from '../../../masker-wire/src/index.ts';

/** An API key's id. */
export const KEY_ID = /^key_[a-f0-9]{24}$/;

/** An app's id: the kernel's, which holds no '/', so that an app's end users never share a namespace with another's. */
export const APP_ID = APP_ID_FORMAT;

/** A conversation's id, as the core mints it (packages/seal, MINTED_CONVERSATION_ID). */
export const CONVERSATION_ID = MINTED_CONVERSATION_ID;

/** A person's erasure's id: 'era_' and 32 lowercase hex, minted at its confirmation, naming no one. */
export const ERASURE_ID = /^era_[a-f0-9]{32}$/;

/** A person's request's id: 'req_' and 24 lowercase hex, minted at its asking, naming no one. */
export const PERSON_REQUEST_ID = /^req_[a-f0-9]{24}$/;
/** The id of an HTTP request, as its answer's GB-Request-Id names it (packages/line-writer/src/requestId.ts): of a person's request's form, and none. */
export const REQUEST_ID = PERSON_REQUEST_ID;

/** A closing grant's id: 'grt_' and 24 lowercase hex, minted at its creation, naming no one. */
export const CLOSING_GRANT_ID = /^grt_[a-f0-9]{24}$/;

/** A type's id in a project's catalog: 'typ_' and 24 lowercase hex, minted with the type and kept by every version and every rename of it. */
export const TYPE_ID = /^typ_[a-f0-9]{24}$/;

/** A compact JWE whose encrypted key is empty: five segments, the second empty (ECDH-ES direct). */
export const COMPACT_JWE_DIRECT = /^[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** One coordinate of a P-256 key, in base64url: 32 bytes, 43 characters. */
const P256_COORDINATE = /^[A-Za-z0-9_-]{43}$/;

export const PublicJwk = component('PublicJwk', annotate(z.strictObject({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string(),
    y: z.string(),
}), { description: "A client's public key, an EC P-256 JWK without its private part." }));

export const ReplyKey = component('ReplyKey', annotate(z.strictObject({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string().regex(P256_COORDINATE),
    y: z.string().regex(P256_COORDINATE),
}), {
    description: "The reply key of gbcrep/1: an ephemeral public P-256 JWK the client generates for one request and keeps in "
        + "its memory; kty, crv, x and y alone, never the client's ES256 key, never a private part, 256 bytes at most, or "
        + '400 reply_key_invalid.',
}));

export const ReplyKeyBody = component('ReplyKeyBody', annotate(z.strictObject({
    replyKey: ReplyKey,
}), {
    description: 'The body that carries a reply key: the request proof covers it, so whoever repeats a captured request '
        + 'cannot change it, and receives a reply encrypted for a key whose private part it does not hold. 1 KiB at most.',
}));

/**
 * A body that carries a reply key, as a route first reads it: the member there and none besides, the key taken as it came, for the
 * route to hold it to its own refusal, reply_key_invalid, before any statement -- never the schema's invalid_request.
 */
export const ReplyKeyBodyRead = z.strictObject({ replyKey: z.unknown().refine((key) => key !== undefined, { message: 'Required' }) });

export const EncryptedReply = component('EncryptedReply', annotate(z.strictObject({
    reply: annotate(z.string().regex(COMPACT_JWE_DIRECT), {
        description: 'The compact JWE of gbcrep/1: alg ECDH-ES, enc A256GCM, the encrypted key empty; its protected header '
            + "holds alg, enc, typ gbcrep+jwe, cty application/json, epk (the core's ephemeral P-256 key), kid (the RFC 7638 "
            + 'thumbprint of the reply key), gbr gbcrep/1, op (the operationId) and rqh (the SHA-256, in base64url, of the '
            + "request's proof) and nothing else. Its plaintext is the operation's JSON answer.",
    }),
}), {
    description: 'A reply the core encrypts (gbcrep/1): the response that declares it says what its plaintext is and where its '
        + 'reply key comes from (x-gb-reply); only the holder of the reply key\'s private part opens it.',
}));

/** A head of gbreply/1, a compact JWS of three segments; a piece, three segments, its ciphertext empty for a frame of no place. */
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const RENDERED_PIECE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+$/;

export const RenderedReply = component('RenderedReply', annotate(z.strictObject({
    reply: annotate(z.string().regex(COMPACT_JWE_DIRECT), { description: 'The compact JWE of gbcrep/1, as EncryptedReply\'s: the masked answer, encrypted by the core for the reply key.' }),
    rendered: annotate(z.strictObject({
        head: annotate(z.string().regex(COMPACT_JWS), {
            description: "The masker's head, a compact JWS ES256 by its reply-signing key (typ gbreply+jws, its kid that key's): its payload binds the reply key's "
                + 'thumbprint (rk), the operation (op), the digest of the request\'s proof (rqh), the SHA-256 of the masked answer\'s plaintext (rd) and the '
                + "piece's ephemeral key (epk).",
        }),
        piece: annotate(z.string().regex(RENDERED_PIECE), {
            description: "The piece, iv.ciphertext.tag in base64url: AES-256-GCM for the reply key, its associated data the head's signing input, its "
                + "plaintext the frame -- each tag of the answer beside its value or the code of why it stays a tag, each at its family's cap.",
        }),
    }), { description: "The masker's rendering of the answer asked in clear (gbreply/1), which the core relays and cannot open." }).optional(),
}), {
    description: 'A reply the core encrypts (gbcrep/1) and, where the request asked in clear and the policy let a family out, the masker\'s rendering '
        + "beside it, sealed for the same reply key (gbreply/1; docs/architecture/formats/client.md): the response that declares it says so (x-gb-reply's rendered).",
}));

export const SealedEnvelope = component('SealedEnvelope', annotate(z.string().regex(COMPACT_JWE_DIRECT), {
    description: "The compact gbenv/1 envelope: a JWE, ECDH-ES and A256GCM on P-256, for the masker's ingress key.",
}));

export const DryRunResult = component('DryRunResult', annotate(z.looseObject({
    wouldAccept: z.literal(true),
}), { description: 'A dry run answered: the request was validated, authenticated and authorized, and nothing was written.' }));

export const Consent = component('Consent', annotate(z.strictObject({
    mode: z.enum(['masked', 'clear']),
}), {
    description: "A call's consent: clear asks for the clear text, family by family, which the project's exit switches, the key's and the "
        + "app's levels and at the hosted MCP the host's approval can only narrow, the reply's presentation saying each family's exit; at the "
        + 'edge, none means masked; the CLI takes its mode as a bare word, --consent clear or --consent masked, and with none asks the clear of '
        + 'a reply the masker renders for a command typed in a shell a person opened (gb shell, gb --admin) and read in text at a terminal, '
        + 'masked for any other: a command run alone, at a terminal or a pseudo-terminal, and JSON, the default, or NDJSON.',
}));

export const ConsentMasked = component('ConsentMasked', annotate(z.strictObject({
    mode: z.literal('masked'),
}), { description: "An ingest's consent: masked alone; at the edge, none means masked." }));

export const FamilyOnRequest = component('FamilyOnRequest', annotate(z.strictObject({ exit: z.literal('on_request') }), {
    description: 'A family no level forbids: let out of a reply that asks for it in clear, naming no level.',
}));

export const FamilyForbidden = component('FamilyForbidden', annotate(z.strictObject({
    exit: z.literal('forbidden'),
    by: annotate(z.array(z.enum(EXIT_LEVELS)).min(1), { uniqueItems: true, description: 'The levels that forbid it, in their order: the project\'s switch, the key, the app, the host.' }),
}), { description: 'A family a level forbids, naming each level that forbids it.' }));

/** A family's exit as a reply asked in clear says it, by its case: on request, naming no level; or forbidden by the levels it names (packages/masker-wire, FamilyExit). */
export const FamilyExit = component('FamilyExit', annotate(exclusive([FamilyOnRequest, FamilyForbidden]), {
    description: "A family's exit under the request's policy, each level only narrowing.",
}));

/** A project's release of each name's family, as a key's view and the Spaces' list say it (packages/masker-wire, nameRelease). */
export const NameRelease = component('NameRelease', annotate(z.looseObject(Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, z.enum(CLEAR_LEVELS)])) as Record<ReleaseFamily, z.ZodEnum<{ [L in ClearLevel]: L }>>), {
    description: "A project's release of each name's family, as its switches set it (getPolicy), known before a search marks a name: in a key's view, "
        + "its project's (getCurrentCredential); beside each Space of the list, the Space's project's (listSpaces), under a key and a session alike. "
        + "on_request, a name of the family a search marks may be shown the answer's model where the reply lets the family out; forbidden, the "
        + "default, none is. With none released a mark is refused, clear_refused (unreleased); a name of a family not released is counted among "
        + "marksUnused. The project's switches alone: where the deployment configures no release destination, a mark not refused first, for a "
        + "search's rows or one asked masked, is refused, clear_refused (unconfigured), whatever this says.",
}));

/** Why a reply asked in clear is answered masked: the channel's reasons, their one copy (packages/masker-wire, DEGRADED_REASONS). */
const degradedReason = () => z.enum(DEGRADED_REASONS);

/** Each family's exit, which a reply asked in clear always names. */
const familyExits = () => annotate(z.strictObject(Object.fromEntries(EXIT_FAMILIES.map((family) => [family, FamilyExit])) as Record<ExitFamily, typeof FamilyExit>), {
    description: "Each family's exit, the masker's answer by the policy the request's first statement read, and at the edge by the levels read again, which only narrow.",
});

/** A reply asked in clear on the path of `mode` and rendered in it, a family let out: the mode asked, the mode given, each family's exit. */
const rendered = (mode: ClearMode) => z.strictObject({ requested: z.literal(mode), effective: z.literal(mode), families: familyExits() });

export const MaskedPresentation = component('MaskedPresentation', annotate(z.strictObject({
    requested: z.literal('masked'),
    effective: z.literal('masked'),
}), { description: 'What a reply asked masked says of its consent: masked.' }));

export const ClearPresentation = component('ClearPresentation', annotate(exclusive([rendered(TLS_CLEAR), rendered(SEALED_CLEAR), z.strictObject({
    requested: z.enum([TLS_CLEAR, SEALED_CLEAR]),
    effective: z.literal('masked'),
    degradedReason: degradedReason(),
    families: familyExits(),
})]), {
    description: `What a reply asked in clear says of its consent: the mode its path asks, and that mode where a family is let out -- at the edge ${TLS_CLEAR}, `
        + 'its values beside their tags, rendered by the masker and sent in its TLS, with no reply key; on the sealed path '
        + `${SEALED_CLEAR}, its values sealed for the reply key beside the reply (rendered) --; masked and why `
        + "(degradedReason) where none is, or where its path renders no reply of its operation, an opened tool's but a plan's (MODE_UNSUPPORTED); and every "
        + "family's exit, which it always names.",
}));

const count = z.number().int().min(0).max(4294967295);
const unit = annotate(z.string(), { description: "The value's unit, of 8 bytes of UTF-8 at most: none, %, a currency's code or sign." });

const branch = () => annotate(z.enum(['yes', 'no']).nullable(), {
    description: "The branch a choice took, its condition's yes or no; null for any other result, and for a choice whose condition is not defined.",
});

// A plain union, though its kind holds its branches apart: the published documents write it anyOf, and an exclusive one would be oneOf there,
// another public form.
export const HandleResult = component('HandleResult', annotate(z.union([
    z.strictObject({ kind: z.literal('number'), unread: count, all: count, value: z.number(), unit, branch: branch() }),
    z.strictObject({ kind: z.literal('boolean'), unread: count, all: count, answer: z.enum(['yes', 'no']), branch: branch() }),
    z.strictObject({
        kind: z.literal('rows'), unread: count, all: count,
        rows: annotate(z.array(z.strictObject({ rank: count, value: z.number(), unit })), {
            description: 'Each row of its public input in its place: its rank among the rows it chose, from 1, or 0 where it chose none; a row chosen, its value and unit.',
        }),
        branch: branch(),
    }),
]), {
    description: "A computed value rendered on the sealed path, defined, in typed fields: the operands or rows it rests on (all) and those it could not read "
        + '(unread); a number and its unit, a yes or a no, or the rows it chose; and a choice\'s branch. Its text is the value beside its handle.',
}));

export const UndefinedResult = component('UndefinedResult', annotate(z.strictObject({ kind: z.enum(['number', 'boolean']), unread: count, all: count, branch: branch() }), {
    description: "A computed value that is not defined, a number or a yes or no: the operands it rests on (all), those it could not read "
        + "(unread), and a choice's branch. A rows result is always defined.",
}));

export const TagValue = component('TagValue', annotate(exclusive([
    z.strictObject({
        tag: z.string(),
        value: annotate(z.string(), { description: "The tag's value as its writing holds it: a name's form, an amount as written, a card's last four digits; a handle's result as a person reads it." }),
        result: annotatedRef(HandleResult, { description: "A handle's result on the sealed path, its value the text it shows." }).optional(),
    }),
    z.strictObject({
        tag: z.string(),
        reason: annotate(z.enum(HELD_REASONS), {
            description: "Why it stays a tag: not_output, its family's exit is off, or, of a name, that of the kind of name its project holds it under, "
                + "a person's, an organization's or a place's, which another row's tag may write; not_held, not available in this search: no writing its value can come "
                + "from holds it, for a row its own and for a name any of its Space's; or, to a key whose read cone its issuer did not give the clear, "
                + "any tag of what others wrote, held or not (its own level, readClear, in gb auth status); undefined, a computed value that is not "
                + "defined; too_long, on the sealed path, a value past its family's cap.",
        }),
        result: annotatedRef(UndefinedResult, { description: "Beside undefined, and only there: what the handle's computation read, and a choice's branch." }).optional(),
    }),
]), { description: 'A tag of a rendered reply, beside it its value or why it stays a tag: a model answers with the values and calls the tools with the tags.' }));

export const Presentation = component('Presentation', annotate(exclusive([MaskedPresentation, ClearPresentation]), {
    description: 'What a reply says of its consent, by what it was asked: masked, or asked in clear.',
}));

export { ACTIONS };

/**
 * Where an issue of a refused request is: the body, by a JSON Pointer into it; or a parameter, by its name. A name the operation does not
 * declare is named by its place alone, from 0, never as written: the issue's position, which its message says too. Words of a text at path are
 * said so too, by the place of their first (heldWords.ts).
 */
const BodyIssue = z.strictObject({
    path: annotate(z.string(), { description: 'A JSON Pointer (RFC 6901) into the body, the empty pointer for the body itself.' }),
    code: z.string(),
    message: z.string().max(200).optional(),
    position: annotate(z.number().int().min(0), {
        description: "unrecognized_keys's, and a typed write's record issue of a member its type does not hold: the place, from 0, of a member the "
            + "object at path does not declare among that object's members, in the order JSON.parse lists them -- its names of an integer first, "
            + 'ascending, then the others as written --: never its name; beside another code of a payload, that of a member under a name of the '
            + "request's own. Of type_holds_data, whose path is a text: the place, from 0, of the first code point of the words the message says, which "
            + 'says the one after their last too: never the words.',
    }).optional(),
});

const ParameterIssue = z.strictObject({
    in: z.enum(['path', 'query', 'header']),
    name: annotate(z.string(), { description: "The parameter's name, one the operation declares: empty where it declares none of it, its place in position." }),
    code: z.string(),
    message: z.string().max(200).optional(),
    position: annotate(z.number().int().min(0), {
        description: "unknown_parameter's: the place, from 0, among the query's pairs as written, of a pair whose name the operation does not declare: never that name.",
    }).optional(),
});

export const Problem = component('Problem', annotate(z.looseObject({
    type: annotate(z.string(), { format: 'uri-reference', description: 'The problem type, /v1/problems/<code>, resolved against the request.' }),
    title: z.string(),
    status: z.number().int(),
    code: annotate(z.string().regex(/^[a-z][a-z0-9_]*$/), { description: 'The stable identifier an agent and the SDKs read.' }),
    action: annotate(z.enum(ACTIONS), { description: 'What to do about it.' }),
    retryable: annotate(z.boolean(), { description: 'Whether the same request, asked again, may succeed: after Retry-After when one is sent.' }),
    nextStep: annotate(z.string(), {
        description: "What its caller does next, one sentence, its code's for every cause of it (packages/surface/src/problems.ts): every refusal of the "
            + "core's and of the edge's carries it, and a client reads it as carried.",
    }).optional(),
    detail: z.string().optional(),
    instance: z.string().optional(),
    issues: z.array(exclusive([BodyIssue, ParameterIssue])).max(16).optional(),
    spacePositions: annotate(z.array(z.number().int().min(0).max(SEARCH_MOST_SPACES - 1)).min(1).max(SEARCH_MOST_SPACES), {
        description: "not_a_member's and space_not_found's on a search's route, an opened tool's and the edge's search's, and a key's space_not_found: "
            + "the positions, from 0, in the Spaces the request named of those the refusal is about -- a key's write cone, spaces; an adoption's, the key's own --, "
            + 'ascending. No refusal names a Space a client wrote.',
    }).optional(),
    readSpacePositions: annotate(z.array(z.number().int().min(0).max(SEARCH_MOST_SPACES - 1)).min(1).max(SEARCH_MOST_SPACES), {
        description: "A key's space_not_found: the positions, from 0, in its read cone, readSpaces, of the Spaces that are no live Space of the project, ascending.",
    }).optional(),
    writerPositions: annotate(z.array(z.number().int().min(0).max(WRITERS_MOST - 1)).min(1).max(WRITERS_MOST), {
        description: "A closing grant's app_not_found and key_not_found: the positions, from 0, in its writers of the apps that are no app of the project "
            + 'or one removed, or of the keys that are the lineage of no key of the project, ascending.',
    }).optional(),
    currentEpoch: z.number().int().min(0).max(2_147_483_647).optional(),
    state: z.enum(['active', 'rekeying']).optional(),
    openVersion: annotate(z.string().regex(/^[a-f0-9]{32}$/), {
        description: "version_open's: the id of the version open on the document, the client's own, which a page sent alone names in its provenance's closes to close it.",
    }).optional(),
    heir: annotate(z.string().regex(KEY_ID), {
        description: "key_already_replaced's: the key that replaced the one named, by a rotation or an adoption; the key a rotation of the heir starts from.",
    }).optional(),
}), {
    description: 'A refusal, application/problem+json (RFC 9457): code, action, retryable and nextStep beside the standard members; '
        + 'the extras typed by code. Never content, never a secret.',
}));

export const Operation = component('Operation', annotate(z.enum(KEY_OPERATIONS), {
    description: "An API key's operations, the data plane alone; ingest includes the state of its own jobs.",
}));
