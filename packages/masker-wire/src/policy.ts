// A project's policy of the clear, as both sides read it: the families of its exit, the tag types of gbtag/1, a card's among them, each
// with its project's exit switch, and a name's with its switch of release to a model, off unless set; the levels, the switch, an API
// key's issuer's, the key's app's or an MCP host's app's, and the host's approval, each of which only narrows, so that none makes a
// consent; and what a reply says of them. The core reads them in a request's first statement and hands them beside its call, and reads
// them again where the masker renders; the masker answers each family of a clear request by them (services/masker/src/calls/exit.ts): at
// the edge it renders the families they let out in its own TLS (TLS_CLEAR), on the sealed path it seals them for the reader's reply key
// (SEALED_CLEAR), where that path renders: MODE_UNSUPPORTED where it does not.

import { TIER12_TYPES, TIER3_TYPES } from '../../gbtag/src/grammar.ts';
import { SEALED_CLEAR } from '../../seal/src/formats.ts';

/** The families of the exit, one a tag type: the names, the identifiers and the domains, the Tier 3 values, and the card. */
export const EXIT_FAMILIES = Object.freeze([...TIER12_TYPES, ...TIER3_TYPES, 'CARD'] as const);
export type ExitFamily = (typeof EXIT_FAMILIES)[number];

/** The families a project's switches may release to a model, in EXIT_FAMILIES' order: the names, which a mark ties to alone. */
export const RELEASE_FAMILIES = Object.freeze(['PERSON', 'ORGANIZATION', 'LOCATION'] as const);
export type ReleaseFamily = (typeof RELEASE_FAMILIES)[number];

/**
 * A name whose tag may write another type than the one its project holds it under, by its identity's id, beside that type: none where no
 * context typed it yet. Its value leaves where both types' families do, each of a name's three where it has none (masker's edge/render.ts).
 */
export type HeldName = readonly [id: string, type: ReleaseFamily | null];

/**
 * The families a release showed, in RELEASE_FAMILIES' order: those its tags write and those their names are held under (`names`), each of
 * the three for a name of no type yet. What its answer kept in a thread is bound to, which opens only where they all still leave.
 */
export function releasedFamiliesOf(tags: readonly string[], names: readonly HeldName[]): ReleaseFamily[] {
    const held = names.filter(([id]) => tags.some((tag) => tag.endsWith(`_${id}]`))).map(([, type]) => type);
    return RELEASE_FAMILIES.filter((family) => held.includes(null) || held.includes(family) || tags.some((tag) => tag.startsWith(`[${family}_`)));
}

/** A level of the clear, the same two at every level: on request, the default, or forbidden. */
export const CLEAR_LEVELS = Object.freeze(['on_request', 'forbidden'] as const);
export type ClearLevel = (typeof CLEAR_LEVELS)[number];

/** An MCP host's app's approval for the clear: an administrator's, or none, unverified, the default. */
export const HOST_APPROVALS = Object.freeze(['approved', 'unverified'] as const);
export type HostApproval = (typeof HOST_APPROVALS)[number];

/** Who narrows a family's exit, in the order a reply names them: the project's switch, the key's issuer, the app, the host's approval. */
export const EXIT_LEVELS = Object.freeze(['project', 'key', 'app', 'host'] as const);
export type ExitLevel = (typeof EXIT_LEVELS)[number];

/**
 * The policy a request's first statement read: the families its project's switches forbid, in EXIT_FAMILIES' order; those they release
 * to a model, RELEASE_FAMILIES' alone, in order; and its credential's levels, each null where it has none -- an API key's own and its
 * app's; an MCP host's app's and the host's approval; none for a session.
 */
export type ExitPolicy = {
    readonly forbidden: readonly ExitFamily[];
    readonly released: readonly ExitFamily[];
    readonly key: ClearLevel | null;
    readonly app: ClearLevel | null;
    readonly host: HostApproval | null;
};

/** A family's exit: on request, or forbidden by the levels that forbid it, in EXIT_LEVELS' order. */
export type FamilyExit = { readonly exit: 'on_request' } | { readonly exit: 'forbidden'; readonly by: readonly ExitLevel[] };

/**
 * Each family's exit under `policy`, in EXIT_FAMILIES' order: the intersection of its levels, where none makes a consent. What goes to the
 * reader alone: a family's release, which goes to a model, takes no part.
 */
export function familyExits(policy: Omit<ExitPolicy, 'released'>): Readonly<Record<ExitFamily, FamilyExit>> {
    return Object.freeze(Object.fromEntries(EXIT_FAMILIES.map((family) => {
        const by: ExitLevel[] = [];
        if (policy.forbidden.includes(family)) by.push('project');
        if (policy.key === 'forbidden') by.push('key');
        if (policy.app === 'forbidden') by.push('app');
        if (policy.host === 'unverified') by.push('host');
        return [family, Object.freeze(by.length === 0 ? { exit: 'on_request' } : { exit: 'forbidden', by: Object.freeze(by) })];
    })) as Record<ExitFamily, FamilyExit>);
}

/** A project's release of each name's family to a model: on request where its switch releases the family, forbidden otherwise. */
export type NameRelease = Readonly<Record<ReleaseFamily, ClearLevel>>;

/**
 * The release of each name's family under the families a project's switches release (ExitPolicy's `released`), in RELEASE_FAMILIES' order:
 * what a key's view and the Spaces' list say, so that a client knows before it marks a name whether a model may be shown it.
 */
export function nameRelease(released: readonly ExitFamily[]): NameRelease {
    return Object.freeze(Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden'])) as Record<ReleaseFamily, ClearLevel>);
}

/**
 * Why a reply asked in clear is masked: an MCP host no administrator approved, HOST_UNVERIFIED; no family the policy lets out,
 * POLICY_REQUIRES_MASKED; else, where the sealed path renders nothing, the families it lets out masked all the same, MODE_UNSUPPORTED.
 */
export const DEGRADED_REASONS = Object.freeze(['HOST_UNVERIFIED', 'POLICY_REQUIRES_MASKED', 'MODE_UNSUPPORTED'] as const);
export type DegradedReason = (typeof DEGRADED_REASONS)[number];

/** The edge's mode of the clear: rendered by the masker and sent in its own TLS to whoever asked, with no reply key. */
export const TLS_CLEAR = 'tls_clear';

/** The sealed path's mode of the clear, the rendering's format's (packages/seal/src/formats.ts). */
export { SEALED_CLEAR };

/** The mode a clear request asks on its path: the edge's, or the sealed path's. */
export type ClearMode = typeof TLS_CLEAR | typeof SEALED_CLEAR;

/**
 * Why a tag of a rendered reply stays a tag, the code beside it where its value would stand: its family's exit off by a level (not_output);
 * no writing its value can come from holds it, or the reader's key does not read what others wrote in clear (not_held); a computed value that
 * is not defined (undefined); on the sealed path, a value past its family's cap (too_long).
 */
export const HELD_REASONS = Object.freeze(['not_output', 'not_held', 'undefined', 'too_long'] as const);
export type HeldReason = (typeof HELD_REASONS)[number];

/** What a reply answered masked says of its request's consent: asked masked, masked; asked in clear, the mode its path asks, why, and each family's exit. */
export type MaskedPresentation =
    | { readonly requested: 'masked'; readonly effective: 'masked' }
    | {
        readonly requested: ClearMode;
        readonly effective: 'masked';
        readonly degradedReason: DegradedReason;
        readonly families: Readonly<Record<ExitFamily, FamilyExit>>;
    };

/**
 * What a reply rendered says: asked in clear on its path, answered in its mode -- in TLS at the edge, sealed for the reply key on the
 * sealed path --, and each family's exit, the ones let out rendered.
 */
export type RenderedPresentation = {
    readonly requested: ClearMode;
    readonly effective: ClearMode;
    readonly families: Readonly<Record<ExitFamily, FamilyExit>>;
};

/** What a reply says of its request's consent: masked, or rendered. */
export type Presentation = MaskedPresentation | RenderedPresentation;

/** What a sealed reply says of its request's consent: masked, or rendered and sealed for the reply key. */
export type SealedPresentation = MaskedPresentation | (RenderedPresentation & { readonly requested: typeof SEALED_CLEAR; readonly effective: typeof SEALED_CLEAR });

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const holdsExactly = (value: Readonly<Record<string, unknown>>, members: readonly string[]) =>
    Object.keys(value).length === members.length && members.every((name) => Object.hasOwn(value, name));
const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T => (values as readonly unknown[]).includes(value);

/** A list of `values`' members, each once, in their order: a list of families or of levels as the wire holds it. */
function inOrder<T extends string>(values: readonly T[], list: unknown): list is readonly T[] {
    if (!Array.isArray(list)) return false;
    let last = -1;
    for (const item of list) {
        const at = (values as readonly unknown[]).indexOf(item);
        if (at <= last) return false;
        last = at;
    }
    return true;
}

/** Families of the exit, each once, in their order, none at all among them: what a computation's result says it read. */
export const isFamilies = (list: unknown): list is readonly ExitFamily[] => inOrder(EXIT_FAMILIES, list);

/**
 * A policy as either side reads it: the families forbidden in their order, those released the names' alone in theirs, each level one of
 * its values or null; no member more.
 */
export function isExitPolicy(value: unknown): value is ExitPolicy {
    return isRecord(value) && holdsExactly(value, ['forbidden', 'released', 'key', 'app', 'host']) && inOrder(EXIT_FAMILIES, value.forbidden)
        && inOrder(RELEASE_FAMILIES, value.released)
        && (value.key === null || isOneOf(CLEAR_LEVELS, value.key)) && (value.app === null || isOneOf(CLEAR_LEVELS, value.app))
        && (value.host === null || isOneOf(HOST_APPROVALS, value.host));
}

const isFamilyExit = (value: unknown): value is FamilyExit => isRecord(value) && (value.exit === 'on_request' ? holdsExactly(value, ['exit'])
    : value.exit === 'forbidden' && holdsExactly(value, ['exit', 'by']) && inOrder(EXIT_LEVELS, value.by) && (value.by as readonly unknown[]).length > 0);

/** Every family's exit, a member each and nothing more. */
export const isFamilyExits = (value: unknown): value is Readonly<Record<ExitFamily, FamilyExit>> => isRecord(value) && holdsExactly(value, EXIT_FAMILIES)
    && EXIT_FAMILIES.every((family) => isFamilyExit(value[family]));

/** Every name's family's release, a member each, one of the two levels, and nothing more. */
export const isNameRelease = (value: unknown): value is NameRelease => isRecord(value) && holdsExactly(value, RELEASE_FAMILIES)
    && RELEASE_FAMILIES.every((family) => isOneOf(CLEAR_LEVELS, value[family]));

/**
 * A presentation as one side reads the other's on the path of `mode`, the sealed path's unless given: masked, or asked in clear with its
 * reason and every family's exit; or rendered in that mode, with every family's exit. No member more.
 */
export function isPresentation(value: unknown): value is SealedPresentation;
export function isPresentation(value: unknown, mode: ClearMode): value is Presentation;
export function isPresentation(value: unknown, mode: ClearMode = SEALED_CLEAR): value is Presentation {
    if (!isRecord(value)) return false;
    if (value.effective === mode) return value.requested === mode && holdsExactly(value, ['requested', 'effective', 'families']) && isFamilyExits(value.families);
    if (value.effective !== 'masked') return false;
    if (value.requested === 'masked') return holdsExactly(value, ['requested', 'effective']);
    return value.requested === mode && holdsExactly(value, ['requested', 'effective', 'degradedReason', 'families'])
        && isOneOf(DEGRADED_REASONS, value.degradedReason) && isFamilyExits(value.families);
}

/**
 * A request's exits under `policy` asked `consent` on a path of `mode`, its families walked once: asked masked, masked; asked in clear, each
 * family's exit and those it lets out, none masked and why; one, rendered in the path's mode where the path `renders` it, else MODE_UNSUPPORTED.
 * The masker decides by it (services/masker/src/calls/exit.ts); the core narrows a sealed reply's by the levels it read again.
 */
export function exitsOf(consent: 'masked' | 'clear', policy: Omit<ExitPolicy, 'released'>, mode: typeof SEALED_CLEAR, renders: boolean): { readonly presentation: SealedPresentation; readonly out: readonly ExitFamily[] };
export function exitsOf(consent: 'masked' | 'clear', policy: Omit<ExitPolicy, 'released'>, mode: ClearMode, renders: boolean): { readonly presentation: Presentation; readonly out: readonly ExitFamily[] };
export function exitsOf(consent: 'masked' | 'clear', policy: Omit<ExitPolicy, 'released'>, mode: ClearMode, renders: boolean): { readonly presentation: Presentation; readonly out: readonly ExitFamily[] } {
    if (consent === 'masked') return Object.freeze({ presentation: Object.freeze({ requested: 'masked', effective: 'masked' }), out: Object.freeze([]) });
    const families = familyExits(policy);
    const out = Object.freeze(EXIT_FAMILIES.filter((family) => families[family].exit === 'on_request'));
    if (out.length > 0 && renders) return Object.freeze({ presentation: Object.freeze({ requested: mode, effective: mode, families }), out });
    const degradedReason = out.length > 0 ? 'MODE_UNSUPPORTED' : policy.host === 'unverified' ? 'HOST_UNVERIFIED' : 'POLICY_REQUIRES_MASKED';
    return Object.freeze({ presentation: Object.freeze({ requested: mode, effective: 'masked', degradedReason, families }), out });
}

/**
 * The policy two reads of a request make, narrowed by each: a family forbidden by either, one released by both, a level forbidding where
 * either forbids, a host unverified where either says so. A later read only narrows what an earlier let out.
 */
export function narrowedPolicy(first: ExitPolicy, then: ExitPolicy): ExitPolicy {
    const level = <T extends string>(a: T | null, b: T | null, narrowest: T): T | null => (a === narrowest || b === narrowest ? narrowest : a ?? b);
    const forbidden = new Set([...first.forbidden, ...then.forbidden]);
    return Object.freeze({
        forbidden: Object.freeze(EXIT_FAMILIES.filter((family) => forbidden.has(family))),
        released: Object.freeze(EXIT_FAMILIES.filter((family) => first.released.includes(family) && then.released.includes(family))),
        key: level(first.key, then.key, 'forbidden'), app: level(first.app, then.app, 'forbidden'), host: level(first.host, then.host, 'unverified'),
    });
}
