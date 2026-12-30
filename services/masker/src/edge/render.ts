// The rendering of the clear: at the edge in the masker's own TLS, on the sealed path sealed for the reader's reply key
// (calls/replyRender.ts); the reply kept masked and, beside each distinct tag, its value or the code of why it stays a tag (the frame).
// A family's value only where the request's exits, narrowed by the levels the core read again, let it out, a name's where they let out the
// type its project holds it under too (leaving). Each row by its own writings, never merged; a name by the first form in order -- a row's writing, or an answer's cited rows', then the question's --, else
// the first a writing of its Space holds -- a page's, a brief's or a record's the reader reads, or, for an answer its thread kept, its turn's
// own --, or one whose shared tag the answer's masking wrote: a name shows as it was written there, never folded to the registry's canonical;
// a Tier 3 value by the writing a readable row names as its own, or by the question's; a card by its last four digits; no link of the
// coreference followed; a dictionary opened only for a tag that needs it. Every material is held to the request's scope and opened under its
// own associated data; what does not open is the core's defect. The core never holds a value rendered here.

import { decodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { handleShown, type HandleResult, type UndefinedResult } from '../../../../packages/seal/src/index.ts';
import { parseTags, type Tier12Type } from '../../../../packages/gbtag/src/index.ts';
import {
    RESULT_TAG, besideValuesOf, type ClearRendering, type ClearRowWritings, type ClearWriting, type ExitFamily, type HeldName, type HeldReason, type SearchAnswerMember,
} from '../../../../packages/masker-wire/src/index.ts';
import { CodecRefused, blobEpoch, openComputationResult, openFamilyDictionary } from '../codec/gbc1.ts';
import type { ComputationResult, ComputedRow } from '../codec/result.ts';
import { piecesOf, sourceKeyring, wrapOf } from '../calls/material.ts';
import { refused } from '../calls/refusal.ts';
import { openRootHeld } from '../calls/wraps.ts';
import { sharedTagOf } from '../pipeline/derived.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import type { Custody } from '../custody/custody.ts';
import { NAME_TYPES, type FamilyDictionary, type HeldForm } from '../entities.ts';

/** A tag of a rendered reply beside its value, or the code of why it stays a tag: a handle not defined with what it read and its branch beside it. */
export type TagValue = { readonly tag: string; readonly value: string } | { readonly tag: string; readonly reason: HeldReason; readonly result?: UndefinedResult };

/** A handle's result as a rendering gives it: whole, or, not defined, what it read and a choice's branch beside its reason. */
export type HandleRendered = { readonly result: HandleResult } | { readonly reason: 'undefined'; readonly result: UndefinedResult };

/** An answer's tag or handle as the rendering gives it: a tag's value or a handle's result, or the code of why it stays one. */
export type Rendered = TagValue | ({ readonly tag: string } & HandleRendered);

/**
 * Each of `values` as a reply in clear at the edge carries it: a handle's result by the text it shows (handleShown), its typed fields the
 * sealed path's alone; one not defined as a client reads it from its frame, its reason beside what it read and its branch.
 */
export const shownAtTheEdge = (values: readonly Rendered[]): TagValue[] => values.map((v): TagValue => {
    if (!('result' in v) || 'reason' in v) return v;
    return { tag: v.tag, value: handleShown(v.result) };
});

/** What a rendering is done under: the custody, the request's project and the Spaces it admitted, and the families its exits let out. */
export type RenderScope = { readonly custody: Custody; readonly workspace: string; readonly spaces: readonly string[]; readonly out: ReadonlySet<ExitFamily> };

/** A card as a rendering shows it: its last four digits, the rest of the number never held. */
export const cardShown = (last4: string): string => `**** ${last4}`;

/** A codec's refusal of a material the core carried as the channel's: no key of the request vouches for it. */
function opened<T>(open: () => T): T {
    try {
        return open();
    } catch (error) {
        if (error instanceof CodecRefused) refused('material_unauthentic');
        throw error;
    }
}

/** The writings a rendering opens, each at most once, under the request's scope: the keys forgotten once it is done. */
export function materialOf(scope: RenderScope, rendering: Pick<ClearRendering, 'writings' | 'wraps'>) {
    const keyring = sourceKeyring(scope.custody, scope.workspace, rendering.wraps.map(wrapOf));
    const admitted = new Set(scope.spaces);
    const writings = new Map<string, ClearWriting>();
    for (const writing of rendering.writings) {
        if (!admitted.has(writing.space)) refused('material_scope_mismatch');
        writings.set(writing.namespace, writing);
    }
    const dictionaries = new Map<string, FamilyDictionary>();
    const open = (writing: ClearWriting): FamilyDictionary => {
        let dictionary = dictionaries.get(writing.namespace);
        if (dictionary === undefined) {
            const { bytes, epoch } = piecesOf(writing.pieces);
            dictionary = opened(() => openFamilyDictionary(keyring.keyOf(writing.space, epoch), {
                workspace: scope.workspace, space: writing.space, family: writing.family, namespace: writing.namespace,
            }, bytes));
            dictionaries.set(writing.namespace, dictionary);
        }
        return dictionary;
    };
    return {
        /** The dictionary of the writing `namespace`, of the Space `space` alone, any of the request's where none is named; none where the core handed no such writing. */
        dictionary(namespace: string | null, space: string | null): FamilyDictionary | null {
            if (namespace === null) return null;
            const writing = writings.get(namespace);
            if (writing === undefined) return null;
            if (space !== null && writing.space !== space) refused('material_scope_mismatch');
            return open(writing);
        },
        /**
         * An identity's form as the first writing of the Space that holds one gives it, a page's, a brief's or a record's the reader reads, or,
         * for an answer its thread kept, its turn's own: the writings' dictionaries opened in order, to the first that does; none where none does.
         */
        form: (space: string, entity: string): HeldForm | undefined => firstOf([...writings.values()], (w) => (w.space === space ? open(w).forms.find((f) => f.id === entity) : undefined)),
        /** The first form that `holds` takes, as the first writing of the Space that has one gives it, their dictionaries opened in order. */
        formWhere: (space: string, holds: (form: HeldForm) => boolean): HeldForm | undefined => firstOf([...writings.values()], (w) => (w.space === space ? open(w).forms.find(holds) : undefined)),
        /** The key of a Space's epoch, opened once from the request's wraps: what its results are opened under. */
        keyOf: keyring.keyOf,
        forget: () => keyring.forget(),
    };
}

/** The tags of a member's texts, each distinct once, in the order they first stand: a string, or every string of a brief's object. */
function tagsOf(member: unknown): string[] {
    const texts: string[] = [];
    const walk = (value: unknown): void => {
        if (typeof value === 'string') texts.push(value);
        else if (Array.isArray(value)) value.forEach(walk);
        else if (value !== null && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(member);
    const seen: string[] = [];
    for (const text of texts) for (const tag of parseTags(text)) if (tag.kind !== 'pending') seen.push(text.slice(tag.start, tag.end));
    return [...new Set(seen)];
}

/** Whether a value of a family leaves, of the identity `id` where it is one's. */
export type Leaves = (family: ExitFamily, id?: string) => boolean;

/**
 * What leaves of the families `out`: a value of one of them; and a name whose tag may write another type than the one its project holds it
 * under (`names`, HeldName) where that one is out too, each of a name's three where no context typed it yet. A row written before a context
 * typed a name keeps the tag it had, of the same id: let out by that tag alone, it would name whom the other tag keeps.
 */
export function leaving(out: ReadonlySet<ExitFamily>, names: readonly HeldName[]): Leaves {
    const held = new Map(names);
    return (family, id) => {
        const type = id === undefined ? undefined : held.get(id);
        return out.has(family) && (type === undefined || (type === null ? NAME_TYPES : [type]).every((one) => out.has(one)));
    };
}

/** Whether a tag's value leaves: by its type, a card's CARD, and its identity; never one that is no tag a rendering shows. */
function tagLeaves(tag: ReturnType<typeof parseTags>[number], leaves: Leaves): boolean {
    if (tag.kind === 'tier12') return leaves(tag.type, tag.id);
    return tag.kind === 'tier3' ? leaves(tag.type) : tag.kind === 'card' && leaves('CARD');
}

type Material = ReturnType<typeof materialOf>;

/**
 * A member's values by the row's own writings: a name by the member's own writing's first form, else the first a writing of its Space
 * holds; a Tier 3 value by the one of them its namespace names, no other -- a brief's by the brief's write or by its page's, the row's own
 * both. The writing opened for the first tag that needs it, never for a member none of whose tags does.
 */
function valuesOf(member: unknown, own: { readonly namespace: string | null; readonly also: string | null; readonly space: string }, leaves: Leaves, material: Material): TagValue[] {
    return tagsOf(member).map((text): TagValue => {
        const tag = parseTags(text)[0]!;
        if (!tagLeaves(tag, leaves)) return { tag: text, reason: 'not_output' };
        if (tag.kind === 'card') return { tag: text, value: cardShown(tag.last4) };
        if (tag.kind === 'tier12') {
            const held = material.dictionary(own.namespace, own.space)?.forms.find((f) => f.id === tag.id) ?? material.form(own.space, tag.id);
            return held === undefined ? { tag: text, reason: 'not_held' } : heldOf(text, held.form);
        }
        if (tag.kind !== 'tier3' || (tag.namespace !== own.namespace && tag.namespace !== own.also)) return { tag: text, reason: 'not_held' };
        const value = material.dictionary(tag.namespace, own.space)?.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value;
        return value === undefined ? { tag: text, reason: 'not_held' } : heldOf(text, value);
    });
}

/** A value a dictionary holds, beside its tag: null, one past its family's cap, too_long, as its slot holds it. */
const heldOf = (tag: string, value: string | null): TagValue => (value === null ? { tag, reason: 'too_long' } : { tag, value });

/** A row the clear does not take, its writings none: every tag of it held, a card's too, not_output first where it does not leave. */
function heldValues(member: unknown, leaves: Leaves): TagValue[] {
    return tagsOf(member).map((text): TagValue => ({ tag: text, reason: tagLeaves(parseTags(text)[0]!, leaves) ? 'not_held' : 'not_output' }));
}

/**
 * A computed value as a rendering carries it, whole: a number and its unit or a yes or no, and what it did not read; a rows result, each
 * row of its input in its place, its rank or 0 and its value and unit as read, carried alike whatever it chose, shown of the chosen alone
 * (handleShown); and a choice's branch. Not defined, what it read and its branch alone: a partial total never stands as the total.
 */
export function handleOf(result: ComputationResult): HandleRendered {
    const { unread, all } = result;
    const branch = result.branch === undefined ? null : result.branch === 'whenTrue' ? 'yes' : 'no';
    switch (result.kind) {
        case 'number': return result.defined ? { result: { kind: 'number', unread, all, value: result.value, unit: result.unit, branch } }
            : { reason: 'undefined', result: { kind: 'number', unread, all, branch } };
        case 'boolean': return result.state === 'undefined' ? { reason: 'undefined', result: { kind: 'boolean', unread, all, branch } }
            : { result: { kind: 'boolean', unread, all, answer: result.state, branch } };
        case 'rows': return { result: { kind: 'rows', unread, all, branch, rows: result.rows.map(rowCarried) } };
    }
}

/** A row as a frame carries it: its rank masked to 0 by its flag where it is not selected, no branch on which it is; its value and unit as read. */
const rowCarried = ({ selected, rank, value, unit }: ComputedRow): { rank: number; value: number; unit: string } => ({ rank: rank & (0 - +(selected === true)), value, unit });

/**
 * The question's material as the continuation the masker sealed binds it: its namespace and dictionary, and the request's results namespace;
 * none for a turn asked again, whose answer's results its thread kept, each opened under the namespace its handle names.
 */
export type QuestionMaterial = { readonly namespace: string; readonly dictionary: FamilyDictionary; readonly results: string | null; readonly long?: readonly string[] };

/** The first of `items` `find` gives a value of, in order, none after it read: none where none gives one. */
function firstOf<T, V>(items: readonly T[], find: (item: T) => V | null | undefined): V | undefined {
    for (const item of items) {
        const found = find(item);
        if (found !== null && found !== undefined) return found;
    }
    return undefined;
}

/**
 * An answer's values beside its tags: a name by the first row it rests on whose writing holds it, else the question's form, else the first
 * form a writing of the request's Spaces holds, a page's, a brief's or a record's the reader reads, or, where its thread kept it, its turn's
 * own; a Tier 3 value by the question, or by the writing a readable row names as its own; a card where a row still read holds it; a handle by
 * its result where every family its plan read may leave.
 */
export function renderAnswer(scope: RenderScope, member: Pick<SearchAnswerMember, 'text'>, rendering: ClearRendering, question: QuestionMaterial): readonly Rendered[] {
    const material = materialOf(scope, rendering);
    const leaves = leaving(scope.out, rendering.names);
    const cited = rendering.answer?.cited ?? [];
    const cards = new Set(rendering.answer?.cards ?? []);
    const results = new Map((rendering.answer?.results ?? []).map((result) => [result.handle, result]));
    // A tag the answer's masking wrote for a form two names share, which no writing holds, by the first form whose shared tag it is
    // (pipeline/derived.ts, sharedTagOf), of those the same writings hold: the roots' keys opened once, at the first such tag, forgotten after.
    const roots = rendering.answer?.roots;
    let keys: TagKeys | null = null;
    const sharedForm = (text: string, type: Tier12Type): HeldForm | undefined => {
        if (roots === undefined) return undefined;
        keys ??= openRootHeld(scope.custody, scope.workspace, roots.map(wrapOf)).keys;
        const shared = (form: HeldForm) => form.form !== null && sharedTagOf(keys!, type, form.form) === text;
        return firstOf(scope.spaces, (space) => material.formWhere(space, shared));
    };
    try {
        const handles = [...new Set([...member.text.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9][0-9]{0,5}\]/gu)].map((m) => m[0]))];
        const tagged = tagsOf(member.text).map((text): TagValue => {
            const tag = parseTags(text)[0]!;
            if (!tagLeaves(tag, leaves)) return { tag: text, reason: 'not_output' };
            if (tag.kind === 'card') return cards.has(text) ? { tag: text, value: cardShown(tag.last4) } : { tag: text, reason: 'not_held' };
            if (tag.kind === 'tier12') {
                // The first writing that holds the name gives it, as too_long where its form is past its family's cap.
                const held = firstOf(cited, (row) => (row === null ? undefined : material.dictionary(row.writing, row.space)?.forms.find((f) => f.id === tag.id)))
                    ?? question.dictionary.forms.find((f) => f.id === tag.id) ?? firstOf(scope.spaces, (space) => material.form(space, tag.id)) ?? sharedForm(text, tag.type);
                return held === undefined ? { tag: text, reason: question.long?.includes(text) === true ? 'too_long' : 'not_held' } : heldOf(text, held.form);
            }
            if (tag.kind !== 'tier3') return { tag: text, reason: 'not_held' };
            const values = tag.namespace === question.namespace ? question.dictionary.tier3 : material.dictionary(tag.namespace, null)?.tier3;
            const value = values?.find((v) => v.type === tag.type && v.counter === tag.counter)?.value;
            return value === undefined ? { tag: text, reason: question.long?.includes(text) === true ? 'too_long' : 'not_held' } : heldOf(text, value);
        });
        const computed = handles.map((handle): Rendered => {
            const result = results.get(handle);
            const named = RESULT_TAG.exec(handle);
            if (result === undefined || named === null || named[1] !== (question.results ?? named[1])) return { tag: handle, reason: 'not_held' };
            if (!result.families.every((family) => scope.out.has(family))) return { tag: handle, reason: 'not_output' };
            const sealed = decodeBase64url(result.sealed) ?? refused('material_unauthentic');
            const space = scope.spaces[0]!;
            const opened_ = opened(() => openComputationResult(material.keyOf(space, blobEpoch(sealed)), {
                workspace: scope.workspace, space, namespace: named[1]!, counter: Number(named[2]), kind: result.kind, of: result.of, families: result.families,
            }, sealed));
            return { tag: handle, ...handleOf(opened_) };
        });
        // Each distinct tag once, in the order it first stands in the text.
        return [...tagged, ...computed].sort((a, b) => member.text.indexOf(a.tag) - member.text.indexOf(b.tag));
    } finally {
        material.forget();
        if (keys !== null) forgetTagKeys(keys);
    }
}

/** The words of the statement that displaces a row, as the core wrote them beside it: none where nothing displaces it. */
export const nowOf = (row: Readonly<Record<string, unknown>>): string | undefined => {
    const displaced = row.displaced;
    return displaced !== null && typeof displaced === 'object' && typeof (displaced as Record<string, unknown>).now === 'string' ? (displaced as Record<string, string>).now : undefined;
};

/**
 * The values beside a row's statement rendered: each distinct tag once, in the order it first stands, by the first value that holds it, by
 * its record's writes -- its own, or the page's it rests on (ClearRowWritings' `beside`, in besideValuesOf's order) --, and a name that neither
 * holds by the first of its Space that does (valuesOf); one the clear does not take, held.
 */
function besideRendered(values: readonly (string | null)[], writings: ClearRowWritings, leaves: Leaves, material: Material): TagValue[] {
    const rendered = new Map<string, TagValue>();
    values.forEach((value, at) => {
        const tags = value === null ? [] : tagsOf(value).filter((tag) => !rendered.has(tag));
        const own = writings?.beside[at] ?? null;
        const shown = own === null ? heldValues(tags, leaves) : valuesOf(tags, { namespace: own.writing, also: own.also, space: own.space }, leaves, material);
        for (const v of shown) rendered.set(v.tag, v);
    });
    return [...rendered.values()];
}

/**
 * The rows rendered: each as the core found it, masked, holding no member a rendering gives (its readers refuse a row that does), and beside
 * its text's tags their values (`values`), beside its brief's theirs (`briefValues`), each by the row's own writings, beside the words of
 * what displaces it theirs (`nowValues`), by that passage's writing, and beside the values beside its statement theirs (`besideValues`); a
 * name that the writing so named does not hold, by the first of its Space that does (valuesOf).
 */
export function renderRows(scope: RenderScope, data: ReadonlyArray<Readonly<Record<string, unknown>>>, rendering: ClearRendering): Array<Readonly<Record<string, unknown>>> {
    const material = materialOf(scope, rendering);
    const leaves = leaving(scope.out, rendering.names);
    try {
        return data.map((row, at) => {
            const writings = rendering.rows[at] ?? null;
            const text = (member: unknown, own: Parameters<typeof valuesOf>[1] | null) => (own === null ? heldValues(member, leaves) : valuesOf(member, own, leaves, material));
            const now = nowOf(row);
            const beside = besideValuesOf(row);
            return {
                ...row,
                ...(typeof row.text === 'string' ? { values: text(row.text, writings && { namespace: writings.text, also: null, space: writings.space }) } : {}),
                ...(row.brief !== undefined && row.brief !== null
                    ? { briefValues: text(row.brief, writings && { namespace: writings.brief, also: writings.text, space: writings.space }) } : {}),
                ...(now === undefined ? {} : { nowValues: text(now, writings === null || writings.now === null ? null
                    : { namespace: writings.now.writing, also: null, space: writings.now.space }) }),
                ...(beside.every((value) => value === null) ? {} : { besideValues: besideRendered(beside, writings, leaves, material) }),
            };
        });
    } finally {
        material.forget();
    }
}
