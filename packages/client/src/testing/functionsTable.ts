// TEST MATERIAL ONLY. The client format's table of each function in both clients, a row at a time, and what binds it to the proofs of this
// package's suites (vectors.test.ts, document.test.ts): each group's proof run on the client's entry, every function the table names
// recorded where the proof calls it through that entry, so that a row stands behind the groups whose proofs call its functions and no
// other; and the platform's randomness a function draws, fixed to the file's for a proof. The Python side is
// packages/anchor/python/client_vectors_test.py's.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrivateKeyJwk } from '../keys.ts';

/** A row of the table: what it holds, each side's names beside whether each is in bold, on its SDK's entry too, and its vectors' paths. */
export type FunctionRow = {
    readonly what: string;
    readonly typescript: ReadonlyArray<readonly [string, boolean]>;
    readonly python: ReadonlyArray<readonly [string, boolean]>;
    readonly vectors: readonly string[];
};

/** The table, a row at a time; no row where the section is not there. */
export function functionsTable(): FunctionRow[] {
    const [, section = ''] = readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'docs', 'architecture', 'formats', 'client.md'), 'utf8').split('\n## Each function, in both clients\n');
    const names = (cell: string) => [...cell.matchAll(/(\*\*)?`([^`]+)`/gu)].map((found) => [found[2] as string, found[1] !== undefined] as const);
    return (section.split('\n## ')[0] as string).split('\n').filter((line) => line.startsWith('|')).slice(2).map((line) => {
        const [what = '', typescript = '', python = '', vectors = ''] = line.split('|').slice(1, -1).map((cell) => cell.trim());
        return { what, typescript: names(typescript), python: names(python), vectors: names(vectors).map(([path]) => path) };
    });
}

/** A group's proof: its cases run through the functions of the client's entry it is handed, each compared with what the file holds. */
export type Proof<E> = (client: E) => Promise<void>;

/** The groups the document's suite proves (document.test.ts); the vectors' suite proves every other (vectors.test.ts). */
export const DOCUMENT_GROUPS: readonly string[] = Object.freeze(['document', 'document.memoryIds']);

/**
 * What fails to bind `rows` to `proofs`, each proof run on `entry` with every function a row names recorded where it calls it: a row of
 * no group, a group a row names with no proof, a proof no row's group; a function a proof calls that no row of its group names; a row's
 * function no proof of its groups calls; a group whose proof calls none of its row's functions. None where they bind.
 */
export async function bindingFaults<E extends object>(rows: readonly FunctionRow[], proofs: Readonly<Record<string, Proof<E>>>, entry: E): Promise<string[]> {
    const named = new Set(rows.flatMap((row) => row.typescript.map(([name]) => name)));
    const calls = new Map<string, Set<string>>();
    for (const [group, proof] of Object.entries(proofs)) {
        const called = new Set<string>();
        const spied = Object.fromEntries(Object.entries(entry).map(([name, value]) => [name, named.has(name) && typeof value === 'function'
            ? (...args: unknown[]) => { called.add(name); return (value as (...given: unknown[]) => unknown)(...args); } : value]));
        await proof(spied as E);
        calls.set(group, called);
    }
    const ofRow = (row: FunctionRow) => row.typescript.map(([name]) => name);
    return [
        ...rows.filter((row) => row.vectors.length === 0).map((row) => `${row.what}: no group`),
        ...rows.flatMap((row) => row.vectors.filter((group) => !calls.has(group)).map((group) => `${row.what}: ${group}, no proof`)),
        ...[...calls.keys()].filter((group) => !rows.some((row) => row.vectors.includes(group))).map((group) => `${group}: a proof no row names`),
        ...[...calls].flatMap(([group, called]) => [...called].filter((name) => !rows.some((row) => row.vectors.includes(group) && ofRow(row).includes(name)))
            .map((name) => `${group}: its proof calls ${name}, which no row of ${group} names`)),
        ...rows.flatMap((row) => ofRow(row).filter((name) => !row.vectors.some((group) => calls.get(group)?.has(name) === true))
            .map((name) => `${row.what}: ${name}, which no proof of its groups calls`)),
        ...rows.flatMap((row) => row.vectors.filter((group) => calls.has(group) && !ofRow(row).some((name) => calls.get(group)!.has(name)))
            .map((group) => `${row.what}: ${group}, whose proof calls none of its functions`)),
    ];
}

/** What a function draws of the platform's randomness, fixed: the key pairs generateKey gives, the bytes getRandomValues fills, the UUIDs. */
export type Draw = { readonly pairs?: readonly PrivateKeyJwk[]; readonly bytes?: readonly Uint8Array[]; readonly uuids?: readonly string[] };

/** `run` with each draw of the platform's randomness the next of `draw`, every one of them drawn; the platform's own after. */
export async function drawn<T>(draw: Draw, run: () => Promise<T>): Promise<T> {
    const { crypto } = globalThis;
    const { subtle } = crypto;
    const [pairs, bytes, uuids] = [[...draw.pairs ?? []], [...draw.bytes ?? []], [...draw.uuids ?? []]];
    const next = <V>(left: V[], what: string): V => left.shift() ?? assert.fail(`${what} drawn past the file's`);
    Object.assign(subtle, {
        generateKey: async (algorithm: Parameters<typeof subtle.importKey>[2], _extractable: boolean, usages: readonly string[]) => {
            const { kty, crv, x, y, d } = next(pairs, 'a key pair');
            const own = usages.filter((usage) => usage !== 'verify') as Parameters<typeof subtle.importKey>[4];
            const theirs = usages.filter((usage) => usage === 'verify') as Parameters<typeof subtle.importKey>[4];
            return {
                privateKey: await subtle.importKey('jwk', { kty, crv, x, y, d }, algorithm, _extractable, own),
                publicKey: await subtle.importKey('jwk', { kty, crv, x, y }, algorithm, true, theirs),
            };
        },
    });
    Object.assign(crypto, {
        getRandomValues: <A extends Uint8Array>(array: A): A => {
            const given = next(bytes, 'bytes');
            assert.equal(given.length, array.length, 'the bytes drawn as many as the file\'s');
            array.set(given);
            return array;
        },
        randomUUID: () => next(uuids, 'a UUID'),
    });
    try {
        const result = await run();
        assert.deepEqual([pairs.length, bytes.length, uuids.length], [0, 0, 0], 'every draw of the file\'s drawn');
        return result;
    } finally {
        delete (subtle as unknown as Record<string, unknown>).generateKey;
        delete (crypto as unknown as Record<string, unknown>).getRandomValues;
        delete (crypto as unknown as Record<string, unknown>).randomUUID;
    }
}
