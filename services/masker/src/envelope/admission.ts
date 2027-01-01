// The masker's admission of a sealed call, in one fixed order, each check with its own code, so that
// a reading of the refusal says what was wrong and nothing past it was read: for every sealed operation, the format and the key, the
// client's proof, the opening, the expiry, the operation and the scope (admitSealed, steps 1 to 6); then the consent, an ingest's idempotency
// key and the payload, read strictly (admitIngest, admitQuestion; envelope/payload.ts). From here the call works under the envelope's scope,
// never the core's: a wrap of another workspace does not open under it (services/masker/src/custody/custody.ts). The core is trusted for
// authorization: what the context brings is compared, the subject aside, which it names for its own lines. Nothing here logs: the
// call's answer is the line (services/masker/src/log/events.ts).

import { selectorOf } from '../../../../packages/masker-wire/src/typed.ts';
import { copiedTags, payloadTexts } from '../../../../packages/masker-wire/src/copies.ts';
import { ecPublicKey, thumbprint, type EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type { MaskerRefusal, OpenedToolName, QuestionSearchOptions, QuestionWant } from '../../../../packages/masker-wire/src/index.ts';
import { ENVELOPE_MAX_TTL_SECONDS, ENVELOPE_SKEW_SECONDS, envelopeProofVerifies, readEnvelope, readEnvelopeProof, type EnvelopeConsent, type EnvelopeHeader } from '../../../../packages/seal/src/index.ts';
import type { PayloadName } from '../../../../packages/surface/src/payloadForms.ts';
import { refused } from '../calls/refusal.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import { openEnvelopeContent } from './open.ts';
import {
    offForm, readChatPayload, readHistoryPayload, readIngestPayload, readQuestionPayload, readToolPayload, type ChatPayload, type IngestPayload, type QuestionPayload, type ToolPayload,
} from './payload.ts';

/** What the admission reads of the core's context: each compared with the envelope's protected header. */
export type AdmissionContext = {
    readonly workspace: string;
    readonly spaces: readonly string[];
    readonly operation: string;
    readonly phase: string;
    readonly sid: string;
    readonly clientKey: EcPublicJwk;
};

export type AdmissionInput = { readonly envelope: unknown; readonly proof: unknown; readonly context: AdmissionContext };

/** An envelope admitted: its header, the one Space of an ingest, its key and its payload. Clear text: never a line's nor an answer's. */
export type Admitted = {
    readonly header: EnvelopeHeader;
    readonly workspace: string;
    readonly space: string;
    readonly idempotencyKey: string;
    readonly payload: IngestPayload;
    /** The tags the payload copies, read off its body once and held to its header's: what its masking makes values of. */
    readonly copies: readonly string[];
};

export type AdmissionDeps = { readonly custody: Custody; readonly clock: Clock };

/** The consent of an ingest, its mode alone as the reader held it: `{ mode: masked }`, the one it takes; clear is not given. */
function consentRefusal(consent: EnvelopeConsent | undefined): MaskerRefusal | null {
    if (consent === undefined) return 'consent_missing';
    return consent.mode === 'masked' ? null : 'consent_not_given';
}

/** A consent the operation does not take, refused at its place among what the client gives, as the edge refuses one. */
const offConsent = (of: PayloadName, refusal: MaskerRefusal): never => offForm(of, {}, { at: ['consent'] }, refusal);

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;

/**
 * Steps 1 to 6, the same for every sealed operation and in the same order: the format and the key, the client's proof, the opening, the
 * expiry, the operation and its phase, one Space and the scope. The opened content is the caller's to zero.
 */
function admitSealed(input: AdmissionInput, deps: AdmissionDeps, operation: 'ingest' | 'search' | 'chat' | 'history' | OpenedToolName): { readonly header: EnvelopeHeader; readonly content: Uint8Array } {
    // 1. The format, packages/seal's reader, and the ingress key of the kid it names: one retired is a client that read an old certificate.
    const read = readEnvelope(input.envelope);
    if (!read.ok) return read.code === 'consent_invalid' ? offConsent(operation, read.code) : refused(read.code);
    const { header } = read;
    const ingress = deps.custody.ingressKey(header.kid);
    if (ingress === null) refused('ingress_key_unknown');
    if (ingress.state === 'retired') refused('ingress_key_retired');

    // 2. The client's proof, with the key the core brought: the core verified it in memory, so a failure is the core's defect, an alarm there.
    const proof = readEnvelopeProof(input.proof);
    if (!proof.ok) refused('client_proof_invalid');
    const client = ecPublicKey(input.context.clientKey);
    if (client === null || proof.header.kid !== thumbprint(client.jwk) || !envelopeProofVerifies(proof, input.envelope as string, client.jwk)) refused('client_proof_invalid');

    // 3. The opening: a header rewritten fails here.
    const content = openEnvelopeContent(read, ingress.privateKey);
    if (content === null) refused('envelope_unopenable');

    try {
        // 4. The expiry, read from the opened header on this masker's clock with ENVELOPE_SKEW_SECONDS of tolerance, at the admission alone.
        const ttl = header.exp - header.iat;
        if (ttl <= 0 || ttl > ENVELOPE_MAX_TTL_SECONDS) refused('envelope_ttl_invalid');
        const now = deps.clock();
        if (header.iat * 1000 > now + ENVELOPE_SKEW_SECONDS * 1000) refused('envelope_not_yet_valid');
        if (now > (header.exp + ENVELOPE_SKEW_SECONDS) * 1000) refused('envelope_expired');

        // 5. The operation and its phase, the reader's one, the context's too: an ingest's call takes an ingest's envelope, a question's a search's, a tool's its own.
        if (header.op !== operation || input.context.operation !== header.op || input.context.phase !== header.ph) refused('operation_mismatch');

        // 6. One Space, and the scope and the session against the core's context: another workspace, set of Spaces or credential is refused.
        if (header.sp.length !== 1) refused('scope_malformed');
        if (header.ws !== input.context.workspace || !sameSet(header.sp, input.context.spaces) || header.sid !== input.context.sid) refused('scope_mismatch');
    } catch (error) {
        content.fill(0);
        throw error;
    }
    return { header, content };
}

/** The envelope admitted for an ingest's call, or a MaskerRefused with the code of the first check it fails. */
export function admitIngest(input: AdmissionInput, deps: AdmissionDeps): Admitted {
    const { header, content } = admitSealed(input, deps, 'ingest');
    try {
        const consent = consentRefusal(header.consent);
        if (consent !== null) offConsent('ingest', consent);

        if (header.idk === undefined) refused('idempotency_key_missing');

        const payload = readIngestPayload(content);
        // A typed write's selector is its header's, which the core read its contract by: a payload that restates another, or none, is refused.
        const restated = payload.typed === undefined ? undefined : selectorOf(payload.typed.type.id, payload.typed.type.version);
        if (restated !== header.sel) refused('selector_mismatch');
        // The tags the payload holds are those its header declares, which the core read a writing for each of: any other set is refused.
        const copied = copiedTags(payloadTexts({ content: payload.content, records: payload.typed?.records }));
        if (copied.join(' ') !== (header.cpy ?? []).join(' ')) refused('copies_mismatch');
        return Object.freeze({ header, workspace: header.ws, space: header.sp[0]!, idempotencyKey: header.idk, payload, copies: copied });
    } finally {
        content.fill(0);
    }
}

/**
 * A search's consent, the one source of it: `{ mode: masked }` or `{ mode: clear }`, its mode alone as the reader held it, the
 * first call taking either (the rehydration reads the one its continuation binds). The reply key in either mode, else consent_invalid: the
 * core encrypts a masked answer to it (gbcrep/1) as the masker seals a clear one; the core's own refusal (reply_key_required) is not relied on.
 */
function searchConsent(header: EnvelopeHeader, of: PayloadName): EnvelopeConsent {
    const consent = header.consent;
    if (consent === undefined) return offConsent(of, 'consent_missing');
    // No member of the client's own: the reply key is its SDK's to mint.
    if (header.rpk === undefined) refused('consent_invalid');
    return consent;
}

/** An envelope admitted for a question's call: its header, its one Space, the consent it gives and its payload. Clear text: never a line's nor an answer's. */
export type AdmittedQuestion = {
    readonly header: EnvelopeHeader;
    readonly workspace: string;
    readonly space: string;
    readonly consent: EnvelopeConsent;
    readonly payload: QuestionPayload;
    /** What the payload asks beside the question, its unsaid members at their defaults: the answer hands it back as it is. */
    readonly options: QuestionSearchOptions;
};

/**
 * The envelope admitted for a question's call: the same first six steps as an ingest's, its operation `search` in the phase `create`;
 * then its consent and its reply key (searchConsent) and its payload, read strictly (payload.ts, readQuestionPayload). No idempotency key: a
 * question writes nothing.
 */
export function admitQuestion(input: AdmissionInput, deps: AdmissionDeps): AdmittedQuestion {
    const { header, content } = admitSealed(input, deps, 'search');
    try {
        const consent = searchConsent(header, 'search');
        const payload = readQuestionPayload(content);
        // The Spaces it reads, the envelope's own first: the one whose epoch and consent the envelope binds.
        const { spaces } = payload;
        if (spaces[0] !== header.sp[0]) offForm('search', payload, { at: ['spaces', 0] }, 'payload_invalid', 'space_mismatch');
        const options: QuestionSearchOptions = {
            spaces, want: payload.want ?? 'rows', limit: payload.limit ?? null, fields: payload.fields ?? null, writers: payload.writers ?? null, source: payload.source ?? null,
        };
        return Object.freeze({ header, workspace: header.ws, space: header.sp[0]!, consent, payload, options: Object.freeze(options) });
    } finally {
        content.fill(0);
    }
}

/** An envelope admitted for a turn's call: its header, its one Space, its key, the consent it gives and its payload. Clear text. */
export type AdmittedTurn = {
    readonly header: EnvelopeHeader & { readonly want: QuestionWant; readonly msg: string; readonly conv: string };
    readonly workspace: string;
    readonly space: string;
    readonly idempotencyKey: string;
    readonly consent: EnvelopeConsent;
    readonly payload: ChatPayload;
};

/**
 * The envelope admitted for a turn's call: the same first six steps, its operation `chat`; then a search's consent and reply key, its
 * idempotency key, as a write's, and its conversation's Space the envelope's one Space; then its payload, read strictly (readChatPayload).
 * Its header's members were held to their forms by the reader (packages/seal, conversation.ts).
 */
export function admitTurn(input: AdmissionInput, deps: AdmissionDeps): AdmittedTurn {
    const { header, content } = admitSealed(input, deps, 'chat');
    try {
        const consent = searchConsent(header, 'chat');
        if (header.idk === undefined) refused('idempotency_key_missing');
        if (header.csp !== header.sp[0] || header.want === undefined || header.msg === undefined || header.conv === undefined) refused('scope_mismatch');
        const payload = readChatPayload(content);
        return Object.freeze({
            header: header as AdmittedTurn['header'], workspace: header.ws, space: header.sp[0]!, idempotencyKey: header.idk, consent, payload,
        });
    } finally {
        content.fill(0);
    }
}

/** An envelope admitted for a history's rendering: its header, its one Space, the conversation's, and the consent it gives. */
export type AdmittedHistory = { readonly header: EnvelopeHeader; readonly workspace: string; readonly space: string; readonly consent: EnvelopeConsent };

/**
 * The envelope admitted in place of a continuation for a history's page in clear: the same first six steps, its operation `history`; then a
 * search's consent and reply key, its conversation's Space the envelope's one, its conversation named; its payload read strictly, none. No
 * idempotency key: a history writes nothing.
 */
export function admitHistory(input: AdmissionInput, deps: AdmissionDeps): AdmittedHistory {
    const { header, content } = admitSealed(input, deps, 'history');
    try {
        const consent = searchConsent(header, 'history');
        if (header.csp !== header.sp[0] || header.conv === undefined) refused('scope_mismatch');
        readHistoryPayload(content);
        return Object.freeze({ header, workspace: header.ws, space: header.sp[0]!, consent });
    } finally {
        content.fill(0);
    }
}

/** An envelope admitted for an opened tool's call: its header, its one Space, the consent it gives, its tool and its payload. Clear text. */
export type AdmittedTool = {
    readonly header: EnvelopeHeader;
    readonly workspace: string;
    readonly tool: OpenedToolName;
    readonly consent: EnvelopeConsent;
    readonly payload: ToolPayload;
};

/**
 * The envelope admitted for an opened tool's call: the same first six steps, its operation the tool the context names (the reader of
 * the call holds it to an opened tool's name); then a search's consent and reply key, and its payload, read strictly by its entry.
 */
export function admitTool(input: AdmissionInput, deps: AdmissionDeps, tool: OpenedToolName): AdmittedTool {
    const { header, content } = admitSealed(input, deps, tool);
    try {
        const consent = searchConsent(header, tool);
        const payload = readToolPayload(tool, content);
        if (payload.spaces[0] !== header.sp[0]) offForm(tool, payload, { at: ['spaces', 0] }, 'payload_invalid', 'space_mismatch');
        return Object.freeze({ header, workspace: header.ws, tool, consent, payload });
    } finally {
        content.fill(0);
    }
}
