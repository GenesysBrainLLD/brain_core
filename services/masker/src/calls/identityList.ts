// The call identity.list: a page of an administrator's list of a project's identities asked in clear, each identity's forms rendered beside
// its tag, and asked with pairs, the pairs the judge is unsure of, sealed for the reader's reply key (docs/architecture/formats/client.md, gbreply/1).
// The reply key is the one the request's body names, read once the request's proof is held to it: that body signed with the key the core
// verified, for a POST of this workspace's list, within its window on this clock; another is the core's mix-up, refused. The families
// rendered are those the levels the core read again let out. Each identity takes a slot for each writing the core handed for it: the
// distinct forms they hold of it, those the most writings hold first, then one past its family's cap, too_long, the rest not_held. The
// pairs are read off the generation's sealed state, those of the calibration's band past any an administrator gave an input on, nearest
// the threshold first, each side named by its first writing (namedPairs, which the edge names them by in its TLS); a record a pair, none
// past them; every first writing the call names opened and every score read with every test whatever pair is held, the time following the
// scores in how many the state holds, the heap's sinks and the held slots. Its line counts the frame's slots alone.

import { ecPublicKey, type EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import { EXIT_FAMILIES, familyExits, type ClearRendering, type ExitFamily, type IdentityListAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { unsureAt } from '../../../../packages/identity-classes/src/classes.ts';
import {
    FAMILY_CAPS, PAIR_TYPES, encodeFrame, sealRendered, signedRequestOf, slotOf, withinProofWindow, type FramePair, type FrameSection, type PairSide, type PairType,
} from '../../../../packages/seal/src/index.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import { leaving, materialOf, type Leaves } from '../edge/render.ts';
import { ArchiveUnopenable, openArchive } from '../identity/archives.ts';
import { STATE_KEY, type StepState } from '../identity/step.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { openRootHeld } from './wraps.ts';
import type { IdentityListCall, ListedSlots, ListPairs } from './identityListCall.ts';
import { refused } from './refusal.ts';

/** What the call's line counts: the frame's slots, which the masked page alone fixes. */
export type IdentityListCounts = { readonly slots: number };

/** The query a list's request takes beside its path: its page's, each once. */
const LIST_QUERY: ReadonlySet<string> = new Set(['limit', 'cursor']);

/**
 * The workspace whose list a request's `htu` names past its origin, which is the core's to check: the path's last segments the list's,
 * one trailing slash taken off and the project's decoded as the core's boundary takes them, a query of LIST_QUERY's alone; else null.
 */
function listedWorkspaceOf(htu: string): string | null {
    const at = htu.indexOf('?');
    const names = at === -1 ? [] : [...new URLSearchParams(htu.slice(at + 1)).keys()];
    if (htu.includes('#') || names.some((name, n) => !LIST_QUERY.has(name) || names.indexOf(name) !== n)) return null;
    const path = at === -1 ? htu : htu.slice(0, at);
    const [v1, projects, project, lists] = (path.endsWith('/') ? path.slice(0, -1) : path).split('/').slice(-4);
    if (v1 !== 'v1' || projects !== 'projects' || lists !== 'identity-lists' || project === undefined || project === '') return null;
    try {
        return decodeURIComponent(project);
    } catch {
        return null;
    }
}

/** The body the proof signs, as the masker reads it: its reply key of the anchor's grammar and whether it asks in clear; null for any other. */
function askedOf(bytes: Uint8Array): { readonly replyKey: EcPublicJwk; readonly clear: boolean; readonly pairs: number } | null {
    let body: unknown;
    try {
        body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return null;
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
    const { replyKey, consent, pairs } = body as { readonly replyKey?: unknown; readonly consent?: { readonly mode?: unknown }; readonly pairs?: unknown };
    const key = ecPublicKey(replyKey);
    return key === null ? null : { replyKey: key.jwk, clear: consent?.mode === 'clear', pairs: typeof pairs === 'number' ? pairs : 0 };
}

/** A form as a reader takes it beside its identity's tag: its value as a writing holds it, or why it stays a tag. */
export type ListedForm = { readonly tag: string; readonly value: string } | { readonly tag: string; readonly reason: 'not_output' | 'not_held' | 'too_long' };

/**
 * An identity's forms, one for each writing of `namespaces`: its distinct forms, those the most of the writings hold first and at a tie the
 * first to stand; one too_long where a writing holds a form past its family's cap; not_held after them; not_output each, its family held
 * back. The edge shows them as they are; the sealed path writes each in a slot at its family's cap, too_long past it.
 */
export function identityForms(identity: ListedSlots, namespaces: readonly string[], material: ReturnType<typeof materialOf>, leaves: Leaves): ListedForm[] {
    const tag = `[${identity.type}_${identity.id}]`;
    if (!leaves(identity.type, identity.id)) return namespaces.map(() => ({ tag, reason: 'not_output' }));
    const held = new Map<string, number>();
    let past = false;
    for (const namespace of namespaces) {
        const written = new Set<string>();
        for (const form of material.dictionary(namespace, null)?.forms ?? []) {
            if (form.id !== identity.id) continue;
            if (form.form === null) past = true;
            else written.add(form.form);
        }
        for (const form of written) held.set(form, (held.get(form) ?? 0) + 1);
    }
    const values = [...held].sort((a, b) => b[1] - a[1]).map(([form]) => form);
    return namespaces.map((_, k) => (k < values.length ? { tag, value: values[k]! } : { tag, reason: k === values.length && past ? 'too_long' : 'not_held' }));
}

/** The families a list's rendering lets out: those the levels the core read again let out. */
export function listedFamilies(rendering: ClearRendering): ReadonlySet<ExitFamily> {
    const exits = familyExits(rendering.policy);
    return new Set(EXIT_FAMILIES.filter((family) => exits[family].exit === 'on_request'));
}

/** A pair the judge is unsure of: its ids, the smaller first, its score, and how far the score stands from the threshold. */
type Ranked = { readonly a: string; readonly b: string; readonly score: number; readonly distance: number };

/** A slot past the pairs the judge is unsure of: after every pair, its ids no identity's. */
const NONE: Ranked = { a: '', b: '', score: 0, distance: Infinity };

/** The inputs of an id that has none. */
const NO_INPUTS: ReadonlySet<string> = new Set();

/** Whether a pair at `distance` of ids `a` and `b` comes after `y` in a list's order: farther from the threshold, then by the ids, the smaller first. */
const later = (distance: number, a: string, b: string, y: Ranked): boolean => distance > y.distance || (distance === y.distance && (a > y.a || (a === y.a && b > y.b)));

/** Whether `x` comes after `y` in a list's order. */
const after = (x: Ranked, y: Ranked): boolean => later(x.distance, x.a, x.b, y);

/** The heap's top moved down to where it comes after neither child, as every place does: the top is the last of its pairs in the list's order. */
function sink(heap: Ranked[]): void {
    for (let place = 0; ;) {
        const [left, right] = [2 * place + 1, 2 * place + 2];
        let last = place;
        if (left < heap.length && after(heap[left]!, heap[last]!)) last = left;
        if (right < heap.length && after(heap[right]!, heap[last]!)) last = right;
        if (last === place) return;
        [heap[place], heap[last]] = [heap[last]!, heap[place]!];
        place = last;
    }
}

/** The pairs a list renders: how many the judge is unsure of in all, and a record for each slot asked, a pair its sides named, then none. */
export type NamedPairs = { readonly of: number; readonly pairs: readonly FramePair[] };

/**
 * The pairs of a state the judge is unsure of (unsureAt), of two names' types, past the inputs: how many, and `count` records, the nearest the
 * threshold first, then by their ids, whatever the state's order, sides named by `side`, none past them. Each score runs every test and makes
 * no text, a heap of `count` keeps the nearest, a kept score nearer than the farthest held sinking in it, each slot names two sides.
 */
export function unsurePairs(state: Pick<StepState, 'threshold' | 'types' | 'scores'>, inputs: ReadonlyArray<readonly [string, string]>, count: number,
    side: (id: string) => PairSide): NamedPairs {
    const given = new Map<string, Set<string>>();
    for (const [x, y] of inputs) {
        const [a, b] = x < y ? [x, y] : [y, x];
        given.set(a, (given.get(a) ?? new Set<string>()).add(b));
    }
    const named = new Set(state.types.filter(([, type]) => (PAIR_TYPES as readonly string[]).includes(type)).map(([id]) => id));
    const unsure = unsureAt(state.threshold);
    const heap: Ranked[] = Array.from({ length: count }, () => NONE);
    let of = 0;
    for (const [x, y, score] of state.scores) {
        const smaller = x < y;
        const a = smaller ? x : y;
        const b = smaller ? y : x;
        const distance = Math.abs(score - state.threshold);
        const inBand = unsure(score);
        const free = !(given.get(a) ?? NO_INPUTS).has(b);
        const namedA = named.has(a);
        const namedB = named.has(b);
        const nearer = !later(distance, a, b, heap[0]!);
        const kept = inBand && free && namedA && namedB;
        of += kept ? 1 : 0;
        if (kept && nearer) {
            heap[0] = { a, b, score, distance };
            sink(heap);
        }
    }
    const slots = heap.sort((x, y) => (after(x, y) ? 1 : after(y, x) ? -1 : 0));
    return {
        of, pairs: slots.map((pair): FramePair => {
            const [a, b] = [side(pair.a), side(pair.b)];
            return pair === NONE ? { held: false } : { held: true, of, threshold: state.threshold, score: pair.score, a, b };
        }),
    };
}

/** A name's form in its first writing, and its bytes in UTF-8: what a side of a pair names it by. */
type FirstForm = { readonly form: string | null; readonly bytes: number };

/**
 * Each name's form in its first writing, the first of its id there: every first writing the call names opened whatever pair is held, so
 * that the writings the list opens are those the core handed.
 */
function firstForms(firsts: ReadonlyMap<string, string>, material: ReturnType<typeof materialOf>): ReadonlyMap<string, FirstForm> {
    const forms = new Map<string, FirstForm>();
    for (const namespace of new Set(firsts.values())) {
        for (const held of material.dictionary(namespace, null)?.forms ?? []) {
            if (firsts.get(held.id) !== namespace || forms.has(held.id)) continue;
            forms.set(held.id, { form: held.form, bytes: held.form === null ? 0 : new TextEncoder().encode(held.form).length });
        }
    }
    return forms;
}

/** A side of a pair: its identity's type as the state read it, and its first form (firstForms), or why it stays a tag. */
function sideOf(id: string, type: PairType, forms: ReadonlyMap<string, FirstForm>, leaves: Leaves): PairSide {
    if (!leaves(type, id)) return { id, type, code: 'not_output' };
    const held = forms.get(id);
    if (held === undefined) return { id, type, code: 'not_held' };
    if (held.form === null || held.bytes > (FAMILY_CAPS[type] as number)) return { id, type, code: 'too_long' };
    return { id, type, code: 'value', value: held.form };
}

/**
 * The pairs a list renders, the sealed call's and the edge's: the state opened under the workspace's roots, their keys forgotten at once;
 * every first writing opened (firstForms); `count` records of the pairs the judge is unsure of past the inputs (unsurePairs).
 */
export function namedPairs(custody: Custody, workspace: string, pairs: ListPairs, count: number, material: ReturnType<typeof materialOf>, leaves: Leaves): NamedPairs {
    const { keys } = openRootHeld(custody, workspace, pairs.roots);
    let state: StepState;
    try {
        state = openArchive(keys, workspace, 'state', STATE_KEY(keys), pairs.state) as StepState;
    } catch (error) {
        if (error instanceof ArchiveUnopenable) refused('material_unauthentic');
        throw error;
    } finally {
        forgetTagKeys(keys);
    }
    const forms = firstForms(pairs.firsts, material);
    const types = new Map(state.types);
    return unsurePairs(state, pairs.inputs, count, (id) => sideOf(id, types.get(id) as PairType, forms, leaves));
}

/** A side of a pair as a reader takes it beside its tag, [TYPE_<id>]: its value, or why it stays a tag. */
export function sideForm(side: PairSide): ListedForm {
    const tag = `[${side.type}_${side.id}]`;
    return side.code === 'value' ? { tag, value: side.value as string } : { tag, reason: side.code };
}

export function identityList(call: IdentityListCall, deps: { readonly custody: Custody; readonly clock: Clock }): { readonly answer: IdentityListAnswer; readonly counts: IdentityListCounts } {
    // The request held before its body is read, as the envelope's admission holds a call: its proof, its window on this clock, its operation
    // and its scope, so that a proof of another request, another project's or one long past seals nothing for its key.
    const signed = signedRequestOf(call.proof, call.body, call.clientKey);
    if (signed === null) refused('client_proof_invalid');
    if (!withinProofWindow(signed.iat, deps.clock())) refused('client_proof_stale');
    if (signed.htm !== 'POST') refused('operation_mismatch');
    const workspace = listedWorkspaceOf(signed.htu);
    if (workspace === null) refused('operation_mismatch');
    if (workspace !== call.workspace) refused('scope_mismatch');
    const asked = askedOf(call.body);
    if (asked === null) refused('client_proof_invalid');
    if (!asked.clear) refused('consent_not_given');
    if (asked.pairs !== (call.pairs?.count ?? asked.pairs)) refused('client_proof_invalid');
    const out = listedFamilies(call.rendering);
    const spaces = [...new Set(call.rendering.writings.map((writing) => writing.space))];
    const material = materialOf({ custody: deps.custody, workspace: call.workspace, spaces, out }, call.rendering);
    const leaves = leaving(out, call.rendering.names);
    try {
        const sections: FrameSection[] = [];
        call.page.forEach((identity, i) => {
            for (const form of identityForms(identity, call.forms[i]!, material, leaves)) sections.push({ place: 'form', index: sections.length, slots: [slotOf(form.tag, form)] });
        });
        if (call.pairs !== null) {
            namedPairs(deps.custody, call.workspace, call.pairs, call.pairs.count, material, leaves).pairs.forEach((pair, index) => sections.push({ place: 'pair', index, slots: [], pair }));
        }
        const frame = encodeFrame(sections);
        const answer = sealRendered({ replyKey: asked.replyKey, operationId: 'listIdentities', proof: call.proof, result: call.result, frame }, deps.custody.currentReplySigner());
        frame.fill(0);
        return { answer, counts: { slots: sections.length } };
    } finally {
        material.forget();
    }
}
