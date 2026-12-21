// The calls of a person's erasure, which the core orchestrates: what only the masker can do, since it owns no table and holds every key.
// erasure.keep seals again past its Space the canonical of each name whose last value a purge is about to delete, and keeps one sealed so, only
// while a key of it stands among those of the project's texts or it stands in clear in an administrator's text, which the core hands it in parts
// of an operation, told once which it keeps (calls/erasureBook.ts); erasure.handles confirms her identities from the registry's sealed canonicals,
// or from those, each a name's keys beside it; erasure.rewrite writes [REDACTED] in the place of her names left in clear, which the core finds by
// those keys and cannot read, and answers what the new text shows, beside the other names a reading's parts found it holds (erasure.others), which
// it answers none of; erasure.reseal seals a write's dictionary again without her; erasure.forget ends her workspace's sessions and books.
// None holds an envelope: each names its own scope, which the AEAD of every wrap and blob compares, and the core is trusted for
// authorization, as for epoch.reseal. None takes a turn of the model, and none logs a key, a tag, a name or a text: its counts are the line's.

import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { tier3Tag } from '../../../../packages/gbtag/src/index.ts';
import { Units, paced, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import {
    MAX_CONTENT_UNITS, NAME_ERASURE_KEYS, type ErasureForgetAnswer, type ErasureHandlesAnswer, type ErasureKeepAnswer, type ErasureResealAnswer, type ErasureRewriteAnswer, type TextInPlace,
} from '../../../../packages/masker-wire/src/index.ts';
import { CodecRefused, blobEpoch, openFamilyDictionary, openRegistryValue, sealFamilyDictionary, withRooms, type Random } from '../codec/gbc1.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { REDACTED, type FamilyDictionary, type Tier12Type, type Tier3Type } from '../entities.ts';
import { ArchiveUnopenable, openCanonical, sealCanonical } from '../identity/archives.ts';
import { questionsPace, type QuestionsFirst } from '../identity/pace.ts';
import { namesInClear, othersRead, rewriteClearNames } from '../pipeline/clearNames.ts';
import { MOST_PIECES, erasureKeysOf, erasurePieceKeys, keysHolding } from '../tags/erasure.ts';
import { identify, type Identity } from '../tags/identity.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import { maskedTextEntries } from '../tags/vocabulary.ts';
import { bytesOf, underResealKeys, type ResealCall } from './epochReseal.ts';
import type { Books } from './erasureBook.ts';
import { sourceKeyring } from './material.ts';
import { refused } from './refusal.ts';
import type { Sessions } from './sessions.ts';
import { openRootHeld } from './wraps.ts';

/** What the registry holds of an identity, as the server's reader made it: its id, the type it saved and its commitment. */
type RegisteredCall = { readonly id: string; readonly type: Tier12Type; readonly commitment: string };

/** An identity with its value in a Space: the value as text, the wraps of its epoch. */
export type ErasureValueCall = RegisteredCall & { readonly space: string; readonly value: string; readonly wraps: readonly SelfWrap[] };

/** An identity of hers: with its value in a Space, or with its canonical as a purge kept it, as text. */
export type ErasureIdentityCall = ErasureValueCall | RegisteredCall & { readonly kept: string };

/**
 * A part of a keeping, under its operation: part 0 its roots and its names, each with its value or as a purge kept it; a part from 1 some of the keys the project's
 * texts hold, a name's or a piece's, and of its administrators' texts, which hold none.
 */
export type ErasureKeepPartCall = {
    readonly workspace: string; readonly operation: string; readonly part: number; readonly roots: readonly SelfWrap[]; readonly identities: readonly ErasureIdentityCall[];
    readonly keys: readonly string[]; readonly texts: readonly string[];
};

/** A keeping's last call: its operation, and how many parts from 1 it sent. */
export type ErasureKeepCall = { readonly workspace: string; readonly operation: string; readonly parts: number };

export type ErasureHandlesCall = { readonly workspace: string; readonly roots: readonly SelfWrap[]; readonly identities: readonly ErasureIdentityCall[] };

/**
 * What `work` makes of the call's identities, each confirmed, in order: its canonical opened, a value under its Space's key of the value's
 * epoch and a kept one under the workspace's own, each bound to its id, and its identity made again under K_tag, the commitment the core
 * holds or material_unauthentic. Every wrap names its identity's Space, read before any key, or material_scope_mismatch; the keys zeroed after.
 */
function withConfirmed<T>(call: ErasureHandlesCall, custody: Custody, work: (keys: TagKeys, identities: readonly Identity[]) => T): T {
    const { workspace } = call;
    const wraps = call.identities.flatMap((identity) => ('kept' in identity ? [] : identity.wraps.map((wrap) => ({ wrap, space: identity.space }))));
    if (wraps.some(({ wrap, space }) => wrap.space !== space)) refused('material_scope_mismatch');
    const { keys } = openRootHeld(custody, workspace, call.roots);
    const keyring = sourceKeyring(custody, workspace, wraps.map(({ wrap }) => wrap));
    const canonicalOf = (identity: ErasureIdentityCall): string => {
        if ('kept' in identity) return openCanonical(keys, workspace, identity.id, identity.kept);
        const bytes = decodeBase64url(identity.value) ?? refused('material_unauthentic');
        return openRegistryValue(keyring.keyOf(identity.space, blobEpoch(bytes)), { workspace, space: identity.space, entity: identity.id }, bytes);
    };
    try {
        return work(keys, call.identities.map((identity) => {
            const confirmed = identify(keys, identity.type, canonicalOf(identity));
            if (confirmed.commitment !== identity.commitment || confirmed.id !== identity.id) refused('material_unauthentic');
            return confirmed;
        }));
    } catch (error) {
        if (error instanceof CodecRefused || error instanceof ArchiveUnopenable) refused('material_unauthentic');
        throw error;
    } finally {
        keyring.forget();
        forgetTagKeys(keys);
    }
}

/** A keeping's book: each name, the keys that hold it and its canonical sealed, whether a part held it; and the roots each part opens the workspace's keys by. */
type KeepBook = {
    readonly roots: readonly SelfWrap[]; readonly names: ReadonlyArray<{ readonly id: string; readonly holding: readonly string[]; readonly sealed: string }>;
    readonly found: boolean[];
};

/** A text's or a key's bytes as a book holds them, a list's together: what the books' bound counts. */
const sizeOf = (texts: readonly string[]): number => texts.reduce((n, text) => n + text.length, 0);

/**
 * A part of a keeping read into its book (calls/erasureBook.ts): part 0 confirms each name in order (withConfirmed), books the keys that hold it (keysHolding) and its
 * canonical sealed under the workspace's key, one length (sealCanonical), a kept one's as it came; a part from 1 marks each name a key or a stretch of its texts holds
 * (namesInClear), every name read whatever a part before held, yielding to the questions as a rewrite does. How many of the operation's parts the book holds.
 */
export async function erasureKeepPart(call: ErasureKeepPartCall, deps: QuestionsFirst & { readonly custody: Custody; readonly random: Random; readonly books: Books },
    signal: AbortSignal): Promise<number> {
    if (call.part === 0) {
        const names = withConfirmed(call, deps.custody, (keys, confirmed) => confirmed.map((name, i) => {
            const asked = call.identities[i]!;
            return { id: name.id, holding: keysHolding(keys, name), sealed: 'kept' in asked ? asked.kept : sealCanonical(keys, deps.random, call.workspace, name.id, name.canonical) };
        }));
        const book: KeepBook = { roots: call.roots, names, found: names.map(() => false) };
        deps.books.open(call.workspace, call.operation, 'keep', book, names.reduce((n, name) => n + sizeOf([...name.holding, name.sealed]), 0));
        return 0;
    }
    const book = deps.books.part<KeepBook>(call.workspace, call.operation, 'keep', call.part, 0);
    if (book !== null) {
        const { keys } = openRootHeld(deps.custody, call.workspace, book.roots);
        try {
            const held = new Set(call.keys);
            const pace = questionsPace(deps, signal);
            const units = new Units();
            for (const text of call.texts) await paced(namesInClear(text, keys, units, held), pace);
            // Each key of every name looked up, held or not and found before or not: no part costs less for what it or one before it holds.
            book.names.forEach(({ holding }, i) => {
                let holds = false;
                for (const key of holding) holds = held.has(key) || holds;
                book.found[i] = book.found[i] === true || holds;
            });
        } finally {
            forgetTagKeys(keys);
        }
    }
    return deps.books.read(call.workspace, call.operation, call.part);
}

/** What a keeping's line counts: the names it confirmed, and those a key of the texts holds, which it keeps. */
export type ErasureKeepCounts = { readonly identities: number; readonly kept: number };

/** The names a keeping's parts held, in its registration's order, each with its canonical as its book sealed it, its book put down: what it answers once. */
export function erasureKeep(call: ErasureKeepCall, deps: { readonly books: Books }): { readonly answer: ErasureKeepAnswer; readonly counts: ErasureKeepCounts } {
    const book = deps.books.take<KeepBook>(call.workspace, call.operation, 'keep', call.parts);
    const kept = book.names.flatMap(({ id, sealed }, i) => (book.found[i] === true ? [{ id, sealed }] : []));
    return { answer: { identities: kept }, counts: { identities: book.names.length, kept: kept.length } };
}

/** What a confirmation's line counts: the identities, the erasure keys of the names among them and the pieces' keys it answered, never a key. */
export type ErasureHandlesCounts = { readonly identities: number; readonly erasureKeys: number; readonly pieceKeys: number };

/** Each identity confirmed, in order: a name's NAME_ERASURE_KEYS erasure keys and MOST_PIECES pieces' keys (tags/erasure.ts); none of another class. */
export function erasureHandles(call: ErasureHandlesCall, deps: { readonly custody: Custody }): { readonly answer: ErasureHandlesAnswer; readonly counts: ErasureHandlesCounts } {
    return withConfirmed(call, deps.custody, (keys, hers) => {
        const given = new Set<string>();
        const identities = hers.map((identity) => (identity.class !== 'name' ? { id: identity.id, erasureKeys: [], pieceKeys: [] }
            : { id: identity.id, erasureKeys: erasureKeysOf(keys, identity), pieceKeys: erasurePieceKeys(keys, identity, given) }));
        return {
            answer: { identities },
            counts: {
                identities: identities.length, erasureKeys: identities.reduce((n, identity) => n + identity.erasureKeys.length, 0),
                pieceKeys: identities.reduce((n, identity) => n + identity.pieceKeys.length, 0),
            },
        };
    });
}

export type ErasureRewriteCall = {
    readonly workspace: string; readonly roots: readonly SelfWrap[]; readonly erasureKeys: readonly string[];
    /** How many of her names her keys stand for, as her handles answered them: what the line counts NAME_ERASURE_KEYS erasure keys and MOST_PIECES pieces' keys for, each. */
    readonly names: number;
    /** The erasure keys of the other names whole in clear on the texts' row or in its document, none of hers: the stretches the rewrite leaves whole. */
    readonly others: readonly string[];
    /** Whether no key of hers says the texts hold her, so that a form of hers in small letters is a word in them. */
    readonly unkeyed: boolean;
    readonly texts: readonly TextInPlace[];
    /** A reading's operation and its parts, whose texts it rewrites, each beside the names they found in it, in place of `texts` and `others`; null for these. */
    readonly staged: { readonly operation: string; readonly parts: number } | null;
};

/**
 * What a rewrite's line counts: its texts, the stretches it wrote [REDACTED], and NAME_ERASURE_KEYS erasure keys and MOST_PIECES pieces' keys for each of her names, as
 * her handles' line counts them; never a key, nor a count that follows the words a text keeps in clear, hers whole inside another's name among them -- the pieces' keys
 * and the vocabulary's entries it answered --, or her names' writings that share a key.
 */
export type ErasureRewriteCounts = { readonly texts: number; readonly erasureKeys: number; readonly redacted: number; readonly pieceKeys: number };

/**
 * A text's length by the measure the core's schema bounds a text an erasure rewrites by: its characters, each [REDACTED] one
 * (services/core/src/schema/columns.ts, erasableLength). A stretch of one character written [REDACTED] keeps the text's length.
 */
export const erasableLength = (text: string): number => [...text.replaceAll(REDACTED, '_')].length;

/**
 * A text with every stretch of her names in clear written [REDACTED], another's whole names left whole, its pieces' keys beside it
 * (pipeline/clearNames.ts), and the new text's vocabulary and long words' entries as a page's masking answers its own (calls/ingestMask.ts).
 */
export function* rewrittenText(place: TextInPlace, keys: TagKeys, hers: ReadonlySet<string>, others: ReadonlySet<string>, unkeyed: boolean, units?: Units): Work<{
    readonly answer: ErasureRewriteAnswer['texts'][number]; readonly redacted: number;
}> {
    const { text, pieceKeys, redacted } = yield* rewriteClearNames(place, keys, hers, others, unkeyed, units);
    yield;
    const { vocabulary, uncounted } = maskedTextEntries(keys, text);
    return { answer: { text, pieceKeys, vocabulary, uncountedEntries: uncounted }, redacted };
}

/**
 * Each text in order, rewritten (rewrittenText) under the keys of the workspace's root, its work yielding to the questions as an identity step's does, so that no request
 * waits on an erasure, and ended with its client's call: those given beside the other names given, or a reading's, its book put down, each beside the names its parts
 * found it reads (erasureOthers); a text, or what stands beside it, past MAX_CONTENT_UNITS by the schema's measure is content_too_long, before any key.
 */
export async function erasureRewrite(call: ErasureRewriteCall, deps: QuestionsFirst & { readonly custody: Custody; readonly books: Books }, signal: AbortSignal): Promise<{
    readonly answer: ErasureRewriteAnswer; readonly counts: ErasureRewriteCounts;
}> {
    const read = call.staged === null ? null : deps.books.take<OthersBook>(call.workspace, call.staged.operation, 'others', call.staged.parts);
    const texts = read?.texts ?? call.texts;
    if (texts.some((place) => [place.before, place.text, place.after].some((text) => erasableLength(text) > MAX_CONTENT_UNITS))) refused('content_too_long');
    const { keys } = openRootHeld(deps.custody, call.workspace, call.roots);
    try {
        const hers = new Set(call.erasureKeys);
        const given = new Set(call.others);
        const pace = questionsPace(deps, signal);
        const units = new Units();
        const rewritten: Array<{ readonly answer: ErasureRewriteAnswer['texts'][number]; readonly redacted: number }> = [];
        for (const [i, place] of texts.entries()) rewritten.push(await paced(rewrittenText(place, keys, hers, read?.found[i] ?? given, call.unkeyed, units), pace));
        return {
            answer: { texts: rewritten.map(({ answer }) => answer) },
            counts: {
                texts: rewritten.length, erasureKeys: NAME_ERASURE_KEYS * call.names, redacted: rewritten.reduce((n, r) => n + r.redacted, 0), pieceKeys: MOST_PIECES * call.names,
            },
        };
    } finally {
        forgetTagKeys(keys);
    }
}

/**
 * A part of a reading of the names whole in clear among a project's texts, under its operation: part 0 its roots and the texts its erasure rewrites beside them, each in
 * its place; a part from 1 some of those names' erasure keys.
 */
export type ErasureOthersCall = {
    readonly workspace: string; readonly operation: string; readonly part: number; readonly roots: readonly SelfWrap[]; readonly texts: readonly TextInPlace[];
    readonly keys: readonly string[];
};

/** A reading's book: its texts, each with the keys of the names a part found a stretch of it reads; and the roots each part opens the workspace's keys by. */
type OthersBook = { readonly roots: readonly SelfWrap[]; readonly texts: readonly TextInPlace[]; readonly found: Array<Set<string>> };

/**
 * A part of a reading read into its book (calls/erasureBook.ts): part 0 books its texts, a text, or what stands beside it, past MAX_CONTENT_UNITS by the schema's
 * measure content_too_long; a part from 1 adds to each text the keys of the part a stretch of it reads, its units joined plainly or a soft hyphen read as a space
 * (pipeline/clearNames.ts, othersRead), yielding to the questions as a rewrite does, each text read whatever a part before found in it; its parts' count in the book.
 */
export async function erasureOthers(call: ErasureOthersCall, deps: QuestionsFirst & { readonly custody: Custody; readonly books: Books }, signal: AbortSignal): Promise<number> {
    if (call.part === 0) {
        if (call.texts.some((place) => [place.before, place.text, place.after].some((text) => erasableLength(text) > MAX_CONTENT_UNITS))) refused('content_too_long');
        const book: OthersBook = { roots: call.roots, texts: call.texts, found: call.texts.map(() => new Set<string>()) };
        deps.books.open(call.workspace, call.operation, 'others', book, sizeOf(call.texts.flatMap((place) => [place.before, place.text, place.after])));
        return 0;
    }
    const book = deps.books.part<OthersBook>(call.workspace, call.operation, 'others', call.part, sizeOf(call.keys));
    if (book !== null) {
        const { keys } = openRootHeld(deps.custody, call.workspace, book.roots);
        try {
            const among = new Set(call.keys);
            const pace = questionsPace(deps, signal);
            const units = new Units();
            for (const [i, place] of book.texts.entries()) for (const key of await paced(othersRead(place, keys, among, units), pace)) book.found[i]!.add(key);
        } finally {
            forgetTagKeys(keys);
        }
    }
    return deps.books.read(call.workspace, call.operation, call.part);
}

export type ErasureResealCall = ResealCall & {
    readonly identities: readonly string[];
    /** The values of hers among the write's Tier 3 values, by their type and counter, read off their tags of the write's namespace. */
    readonly tier3: ReadonlyArray<{ readonly type: Tier3Type; readonly counter: number }>;
    /** The values given again, each under a new counter of its type, read so too. */
    readonly again: ReadonlyArray<{ readonly type: Tier3Type; readonly counter: number }>;
};

/** What an erasure's reseal's line counts: her ids named, the surfaces and the values it took out, the pieces it sealed. */
export type ErasureResealCounts = { readonly identities: number; readonly forms: number; readonly tier3: number; readonly pieces: number };

/**
 * A write's dictionary opened whole and sealed again under the current epoch without her: each entry of her ids a room, every URL writing's pair either
 * id of which is hers out, her values a hole each, each value given again first under a new counter past the shape's last, which no tag ever named.
 * The refusals are epoch.reseal's, in its order (calls/epochReseal.ts), and a value given again that it does not hold, payload_invalid.
 */
export function erasureReseal(call: ErasureResealCall, deps: { readonly custody: Custody; readonly random: Random }): {
    readonly answer: ErasureResealAnswer; readonly counts: ErasureResealCounts;
} {
    const { workspace, space, family, namespace } = call;
    return underResealKeys(call, deps.custody, ({ fromKey, toKey, from, to }) => {
        const context = { workspace, space, family, namespace };
        const opened = openFamilyDictionary(fromKey, context, call.dictionary.map((piece) => bytesOf(piece, from)));
        const hers = new Set(call.identities);
        const values = new Set(call.tier3.map((value) => `${value.type}_${value.counter}`));
        const { shape, given } = givenAgain(opened, call.again, namespace);
        const without: FamilyDictionary = {
            tier3: [...opened.tier3.filter((value) => !values.has(`${value.type}_${value.counter}`)), ...given.map((g) => g.value)],
            forms: opened.forms.filter((form) => !hers.has(form.id)),
            occurrences: (opened.occurrences ?? []).filter((occurrence) => !hers.has(occurrence.id)),
            urlWritings: (opened.urlWritings ?? []).filter((pair) => !hers.has(pair.writing) && !hers.has(pair.inPlaceOf)),
        };
        const pieces = sealFamilyDictionary(toKey, to, context, without, withRooms(shape, hers), deps.random);
        return {
            answer: { epoch: to, dictionary: pieces.map((piece) => encodeBase64url(piece)), given: given.map((g) => g.tag) },
            counts: { identities: hers.size, forms: opened.forms.length - without.forms.length, tier3: opened.tier3.length + given.length - without.tier3.length, pieces: pieces.length },
        };
    });
}

/** Each value `again` names under the next counter of its type past the shape's last, in their order, and the shape that holds them. */
function givenAgain(opened: ReturnType<typeof openFamilyDictionary>, again: ErasureResealCall['again'], namespace: string) {
    const last = new Map(opened.shape.tier3.map((run) => [run.type, run.last] as const));
    const given = again.map((asked) => {
        const held = opened.tier3.find((value) => value.type === asked.type && value.counter === asked.counter && value.value !== null);
        if (held === undefined) refused('payload_invalid');
        const counter = (last.get(asked.type) ?? 0) + 1;
        last.set(asked.type, counter);
        return { value: { type: held.type, counter, value: held.value }, tag: tier3Tag(held.type, namespace, counter) };
    });
    const shape = given.length === 0 ? opened.shape
        : { ...opened.shape, tier3: opened.shape.tier3.map((run) => ({ ...run, last: last.get(run.type) ?? run.last })) };
    return { shape, given };
}

export type ErasureForgetCall = { readonly workspace: string };

/** What a forgetting's line counts: the sessions it ended. */
export type ErasureForgetCounts = { readonly sessions: number };

/** Every session of the workspace ended, its cache with it: a page masked after it reads the registry again, never a reading of her. */
export function erasureForget(call: ErasureForgetCall, deps: { readonly sessions: Sessions }): { readonly answer: ErasureForgetAnswer; readonly counts: ErasureForgetCounts } {
    const sessions = deps.sessions.forget(call.workspace);
    return { answer: { sessions }, counts: { sessions } };
}
