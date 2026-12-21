// Two maps of values under the same tags, for the non-interference lessons of the computation and of the agent's loop: a world's Tier 3
// dictionaries as stored, and the same dictionaries opened with the TEST custody, their amounts given other values in turn -- of other
// lengths, some past their family's cap --, sealed again in the shape they opened in: the same tags and counters, each write's pieces as
// many and as long, so that the core's view of the two maps is one by design and only a reply that tells what a dictionary holds parts
// them. And a computation's result opened as the masker's own opener reads it: the rows it selects, which the lessons' controls carry
// where a channel would.

import { parseTags } from '../../../packages/gbtag/src/index.ts';
import { RESULT_TAG, type SealedResult } from '../../../packages/masker-wire/src/index.ts';
import { openComputationResult, openFamilyDictionary, sealFamilyDictionary, systemRandom } from '../../../services/masker/src/codec/gbc1.ts';
import type { HeldValue } from '../../../services/masker/src/entities.ts';
import { PROJECT, SPACE, type SealedWorld } from './world.ts';

/** A world's Tier 3 dictionaries, by namespace, each its pieces in order. */
export type Dictionaries = ReadonlyMap<string, readonly Buffer[]>;

/** The writes whose Tier 3 dictionaries the stores hold: each namespace and the family it belongs to. */
export async function writesOf(world: SealedWorld): Promise<Array<{ readonly ns: string; readonly family: string }>> {
    return world.h.scratch.sql<Array<{ ns: string; family: string }>>`
        SELECT DISTINCT ns, memory_id AS family FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} ORDER BY 1`;
}

/** The dictionaries as stored. */
export async function dictionariesOf(world: SealedWorld): Promise<Map<string, Buffer[]>> {
    const rows = await world.h.scratch.sql<Array<{ ns: string; piece: number; ciphertext: Buffer }>>`
        SELECT ns, piece, ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} ORDER BY ns, piece`;
    const out = new Map<string, Buffer[]>();
    for (const row of rows) out.set(row.ns, [...(out.get(row.ns) ?? []), Buffer.from(row.ciphertext)]);
    return out;
}

const amountsOf = (tier3: readonly HeldValue[]): string => JSON.stringify(tier3.filter((value) => value.type === 'AMOUNT').map((value) => value.value));
const lengthsOf = (pieces: readonly Uint8Array[]): string => pieces.map((piece) => piece.length).join(', ');

/**
 * The other map: each write's dictionary opened with the TEST custody, its amounts given `values` in turn, sealed again in the shape it
 * opened in; not yet stored. A write's pieces of other lengths than the stored ones, or a write's amounts that open as the stored ones,
 * throw: the two maps would part at the core, or be one map.
 */
export async function otherValues(world: SealedWorld, values: readonly string[]): Promise<Map<string, Buffer[]>> {
    const custody = world.masker.custody;
    const wrap = world.epochWrap();
    const stored = await dictionariesOf(world);
    let k = 0;
    for (const { ns, family } of await writesOf(world)) {
        const context = { workspace: PROJECT, space: SPACE, family, namespace: ns };
        const opened = openFamilyDictionary(custody.openEpochKey(PROJECT, SPACE, wrap, 'decrypt'), context, stored.get(ns)!);
        const tier3 = opened.tier3.map((value) => (value.type === 'AMOUNT' ? { ...value, value: values[k++ % values.length]! } : value));
        const pieces = sealFamilyDictionary(custody.openEpochKey(PROJECT, SPACE, wrap, 'encrypt'), wrap.counter, context, { ...opened, tier3 }, opened.shape, systemRandom);
        if (lengthsOf(pieces) !== lengthsOf(stored.get(ns)!)) throw new Error(`the other map of ${ns} takes pieces of ${lengthsOf(pieces)} bytes, the stored one ${lengthsOf(stored.get(ns)!)}`);
        const other = openFamilyDictionary(custody.openEpochKey(PROJECT, SPACE, wrap, 'decrypt'), context, pieces);
        if (tier3.some((value) => value.type === 'AMOUNT') && amountsOf(other.tier3) === amountsOf(opened.tier3)) throw new Error(`the other map of ${ns} opens its stored amounts`);
        stored.set(ns, pieces.map((p) => Buffer.from(p)));
    }
    return stored;
}

/** A map written into the stores in place of the one there, each write's pieces whole: as many as the map holds, its rows' Space and family kept. */
export async function useDictionaries(world: SealedWorld, dictionaries: Dictionaries): Promise<void> {
    const sql = world.h.scratch.sql;
    for (const [ns, pieces] of dictionaries) {
        const [held] = await sql<Array<{ cluster_id: string; memory_id: string }>>`
            DELETE FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${ns} RETURNING cluster_id, memory_id`;
        if (held === undefined) throw new Error(`no dictionary of ${ns} is stored`);
        await sql`INSERT INTO core.family_tier3_dictionaries ${sql(pieces.map((ciphertext, i) => ({
            project_id: PROJECT, ns, piece: i + 1, piece_count: pieces.length, cluster_id: held.cluster_id, memory_id: held.memory_id, ciphertext,
        })))}`;
    }
}

/**
 * The value a map holds under a Tier 3 tag, opened by the TEST custody: what a lesson's control reads, never the product; null for a value
 * held past its family's cap, undefined for no such tag.
 */
export async function valueIn(world: SealedWorld, dictionaries: Dictionaries, tag: string): Promise<string | null | undefined> {
    const [parsed] = parseTags(tag);
    if (parsed === undefined || parsed.kind !== 'tier3' || parsed.end !== tag.length) return undefined;
    const family = (await writesOf(world)).find((write) => write.ns === parsed.namespace)?.family;
    const pieces = dictionaries.get(parsed.namespace);
    if (family === undefined || pieces === undefined) return undefined;
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
    try {
        const opened = openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family, namespace: parsed.namespace }, pieces);
        return opened.tier3.find((value) => value.type === parsed.type && value.counter === parsed.counter)?.value;
    } finally {
        key.fill(0);
    }
}

/** A rows result opened by the TEST custody: the places in its input of the rows it selects; null for a number or a yes or no. */
export function selectedBy(world: SealedWorld, result: SealedResult): number[] | null {
    if (result.kind !== 'rows') return null;
    const [, namespace, counter] = RESULT_TAG.exec(result.handle)!;
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
    try {
        const opened = openComputationResult(key, { workspace: PROJECT, space: SPACE, namespace: namespace!, counter: Number(counter), kind: 'rows', of: result.of, families: result.families },
            Buffer.from(result.sealed, 'base64url'));
        return opened.kind === 'rows' ? opened.rows.flatMap((row, at) => (row.selected ? [at] : [])) : null;
    } finally {
        key.fill(0);
    }
}
