// How the core answers a refusal of the masker's: a refusal that names a defect of the core stays off the wire. What the client can
// correct is its own code, and of a payload off its form the place the masker named, said in the surface's words for it
// (packages/surface/src/payloadForms.ts): all that the core learns of what it cannot open. What says the core mixed requests, scopes or
// epochs up is 500, its reason in the outcome, the alarm: those are the detectors of an exchange by mistake, and they join no table
// (`wrap_unopenable`, `scope_mismatch`). A content the masker cannot seal is past its bound, its cause named by the member it read. No
// refusal carries a word of content.

import { placesOf, type MaskerRefusal, type RecordRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { unknownMember, type ProblemCode } from '../../../../packages/surface/src/index.ts';
import { markIssue, payloadIssue, placeLogged, type PayloadName } from '../../../../packages/surface/src/payloadForms.ts';
import type { BodyIssue } from '../http/problem.ts';
import type { MaskerRefused } from './channel.ts';

/**
 * What the route does with a refusal: the problem it answers with; a defect of the core's, 500 and an alarm; the masker unavailable, a 503 that
 * passes; or the call's budget run out, deadline_exceeded, a 503 that passes too, told apart from the masker being down, so that a text that
 * misses its deadline at rest every time is not tried again for ever.
 */
export type RefusalAnswer =
    | { readonly kind: 'problem'; readonly code: ProblemCode; readonly issues?: readonly BodyIssue[] }
    | { readonly kind: 'defect' }
    | { readonly kind: 'unavailable' }
    | { readonly kind: 'deadline' };

/** A search's mark refused, its reason the issue of `clear_refused`: the client's to correct, the same as the edge answers it. Its pad's, which the sealed door alone takes, is said at its own place. */
const markRefused = (reason: string): RefusalAnswer => ({ kind: 'problem', code: 'clear_refused', issues: [markIssue(reason)] });

const ANSWER: Readonly<Record<MaskerRefusal, RefusalAnswer>> = {
    clear_invalid: markRefused('invalid'),
    clear_identifier: markRefused('identifier'),
    clear_card: markRefused('card'),
    clear_amount: markRefused('amount'),
    clear_unnamed: markRefused('unnamed'),
    clear_masked: markRefused('masked'),
    clear_rows: markRefused('rows'),
    clear_unconfigured: markRefused('unconfigured'),
    clear_unreleased: markRefused('unreleased'),
    // A typed write's: its payload's selector not the header's; a record's value its contract refuses, the paths with the error (issues).
    selector_mismatch: { kind: 'problem', code: 'selector_mismatch' },
    records_invalid: { kind: 'problem', code: 'records_invalid' },
    // A write's copied tags: its payload's not those its header declares; one its writer reads in clear in no writing, the value to write;
    // one made its value that the masking does not find again where it stands, to write apart from the words beside it.
    copies_mismatch: { kind: 'problem', code: 'copies_mismatch' },
    tag_not_readable: { kind: 'problem', code: 'tag_not_readable' },
    copy_not_masked: { kind: 'problem', code: 'copy_not_masked' },
    envelope_expired: { kind: 'problem', code: 'envelope_expired' },
    envelope_ttl_invalid: { kind: 'problem', code: 'envelope_expired' },
    envelope_not_yet_valid: { kind: 'problem', code: 'envelope_not_yet_valid' },
    ingress_key_unknown: { kind: 'problem', code: 'ingress_key_rotated' },
    ingress_key_retired: { kind: 'problem', code: 'ingress_key_rotated' },
    envelope_malformed: { kind: 'problem', code: 'envelope_invalid' },
    envelope_alg_unsupported: { kind: 'problem', code: 'envelope_invalid' },
    envelope_unopenable: { kind: 'problem', code: 'envelope_invalid' },
    consent_missing: { kind: 'problem', code: 'envelope_invalid' },
    consent_invalid: { kind: 'problem', code: 'envelope_invalid' },
    idempotency_key_missing: { kind: 'problem', code: 'envelope_invalid' },
    scope_malformed: { kind: 'problem', code: 'envelope_invalid' },
    payload_invalid: { kind: 'problem', code: 'envelope_invalid' },
    fields_invalid: { kind: 'problem', code: 'envelope_invalid' },
    // A memory id of the reserved form, the core's own: the client's to correct, by its own code, as the masked form answers it.
    memory_id_reserved: { kind: 'problem', code: 'memory_id_reserved' },
    // A speaker's zone off its bounds, a write's payload's or a turn's header's: the client's to correct, by its own code, as the masked form answers it.
    zone_invalid: { kind: 'problem', code: 'zone_invalid' },
    mask_input_refused: { kind: 'problem', code: 'envelope_invalid' },
    // A content whose tags its dictionary or its identities cannot hold: past the masker's bound, a page sent smaller, the cause by its member.
    dictionary_too_large: { kind: 'problem', code: 'content_too_long', issues: [{ path: '/content', code: 'dictionary_too_large' }] },
    too_many_identities: { kind: 'problem', code: 'content_too_long', issues: [{ path: '/content', code: 'too_many_identities' }] },
    answer_too_large: { kind: 'problem', code: 'body_too_large' },
    content_too_complex: { kind: 'problem', code: 'body_too_large' },
    ner_refused: { kind: 'problem', code: 'body_too_large' },
    content_too_long: { kind: 'problem', code: 'content_too_long' },
    // A page its masker cannot read in its call's time, its own work alone passing the budget: a refusal that lasts, a page sent smaller.
    content_too_slow: { kind: 'problem', code: 'content_too_long', issues: [{ path: '/content', code: 'content_too_slow' }] },
    // A derived masking's source past its bounds (MAX_SOURCE_UNITS, MAX_SOURCE_WRITES), or a computation's writes past theirs
    // (MAX_COMPUTE_WRITES): what the call read is more than the masker reads, a refusal that lasts, as a content past its bound; the caller
    // sends a narrower source, and the computation counts its writes before it sends one.
    source_too_large: { kind: 'problem', code: 'content_too_long' },
    ner_unavailable: { kind: 'unavailable' },
    masker_busy: { kind: 'unavailable' },
    // The identity step's judge, a process of its own beside the masker: a step that meets it down or late is taken again after its pause.
    judge_unavailable: { kind: 'unavailable' },
    judge_timeout: { kind: 'deadline' },
    // A call whose parts the masker does not hold -- past its deadline, replaced, or a masker started since: a step's slice is sent again,
    // an operation answered unavailable, to be asked again.
    step_parts_missing: { kind: 'unavailable' },
    ner_timeout: { kind: 'deadline' },
    deadline_passed: { kind: 'deadline' },
    client_proof_invalid: { kind: 'defect' },
    // A list's request whose proof the core took within its window and the masker, a moment later, holds past it: the client signs it again.
    client_proof_stale: { kind: 'problem', code: 'client_proof_stale' },
    operation_mismatch: { kind: 'defect' },
    scope_mismatch: { kind: 'defect' },
    // On the ingest no core asks for anything the consent would have to give: `clear` is the client's envelope, an ingest's consent taking
    // `masked` alone. A route that does ask, the edge's search (services/masker/src/edge/work.ts), answers it as a defect.
    consent_not_given: { kind: 'problem', code: 'envelope_invalid' },
    wrap_malformed: { kind: 'defect' },
    wrap_key_unknown: { kind: 'defect' },
    wrap_unopenable: { kind: 'defect' },
    epoch_retired: { kind: 'defect' },
    epoch_not_current: { kind: 'defect' },
    epoch_context_missing: { kind: 'defect' },
    epoch_rollback: { kind: 'defect' },
    material_scope_mismatch: { kind: 'defect' },
    material_unauthentic: { kind: 'defect' },
    // A derived masking's source text its stored entries do not vouch for: the core sent a text it stored otherwise, or another unit's entries.
    source_unauthentic: { kind: 'defect' },
    // A request's continuation the core carries back as the masker issued it: a malformed, unknown, touched or out-of-scope one is the core's
    // mix-up; one past its life, the request's time gone, as a budget run out.
    capability_malformed: { kind: 'defect' },
    capability_key_unknown: { kind: 'defect' },
    capability_unauthentic: { kind: 'defect' },
    capability_phase_mismatch: { kind: 'defect' },
    capability_scope_mismatch: { kind: 'defect' },
    capability_expired: { kind: 'deadline' },
    // A rendering asked for another reply key than the one the request's continuation binds: the core's mix-up.
    reply_key_mismatch: { kind: 'defect' },
    // A computation's plan the core read the form of: one the masker cannot read is the core's defect, never a value's.
    plan_malformed: { kind: 'defect' },
    // A completion's chat model, by its call's outcome: the search answers each by it (searchRoute.ts, answerFailure), and no other call meets one.
    model_refused: { kind: 'defect' },
    model_unavailable: { kind: 'defect' },
    model_deferred: { kind: 'defect' },
    model_misconfigured: { kind: 'defect' },
    model_stopped: { kind: 'defect' },
};

/** The member a payload's content is, where its masking is past a bound: a write's, a turn's, a search's; a tool's, whose texts are many, the payload whole. */
const CONTENT_OF: Readonly<Partial<Record<PayloadName, string>>> = { ingest: '/content', chat: '/text', search: '/question' };

/** What a route does with a refusal by its code alone: the problem, with no place, a defect, a wait. */
export const refusalKind = (refusal: MaskerRefusal): RefusalAnswer => ANSWER[refusal];

/**
 * A refusal's answer, of a payload of `of`: its issues the places the masker named in it, in the surface's words -- a record's member its
 * contract does not hold by its place alone, as every unknown member is said --; else its code's, of the member its content is. And the place
 * its line names.
 */
export function refusalAnswer({ refusal, issues }: Pick<MaskerRefused, 'refusal' | 'issues'>, of: PayloadName): RefusalAnswer & { readonly place?: string } {
    const answer = ANSWER[refusal];
    if (answer.kind !== 'problem') return answer;
    const places = placesOf(issues);
    if (places !== null) {
        return { ...answer, issues: places.flatMap((one) => (answer.code === 'clear_refused' ? markIssue('invalid', '/pad') : payloadIssue(of, one)) ?? []), ...(places[0] === undefined ? {} : { place: placeLogged(places[0]) }) };
    }
    if (issues !== null) {
        return { ...answer, issues: (issues as readonly RecordRefusal[]).map((issue) => (issue.position === undefined ? issue : { ...issue, message: unknownMember(issue.position) })) };
    }
    return answer.issues === undefined ? answer : { ...answer, issues: answer.issues.map((issue) => (issue.path === '/content' ? { ...issue, path: CONTENT_OF[of] ?? '' } : issue)) };
}
