// The draws two worlds share: a source of randomness from a seed, and this process's own draws -- node:crypto's and the Web Crypto
// API's -- taken from one, so that each world draws the same ids in the same order. A module of its own, small, which a child process the
// lessons start imports first (seededPreload.ts); twoWorlds.ts hands both on.

import nodeCrypto, { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';

/** A source of bytes: `bytes` of them each draw. */
export type Random = (bytes: number) => Uint8Array;

/**
 * A source of randomness both worlds share: the same draws in the same order, so the same keys, namespaces and nonces. Each draw is one
 * step of the source whatever its size, so that a draw of other bytes -- a padding a value's length sizes -- moves no later one.
 */
export function worldsRandom(seed: string): Random {
    let counter = 0;
    return (bytes) => {
        const step = counter++;
        const out = new Uint8Array(bytes);
        for (let at = 0, block = 0; at < bytes; at += 32, block++) out.set(createHash('sha256').update(`${seed}:${step}:${block}`).digest().subarray(0, Math.min(32, bytes - at)), at);
        return out;
    };
}

/**
 * This process's draws -- node:crypto's random bytes and UUIDs, and the Web Crypto API's -- taken from `seed` until the function it returns
 * is called: each world draws the same ids in the same order. A key pair the Web Crypto API generates, a signature's nonce and `randomInt`
 * stay the machine's (twoWorlds.ts, APART's drawn): the scratch database's name, each world's own.
 */
export function seededDraws(seed: string): () => void {
    // One source a module that draws: a draw of another module's, which a value's length may add, moves none of its own.
    const sources = new Map<string, Random>();
    const draw = (bytes: number): Uint8Array => {
        const frames = (new Error().stack ?? '').split('\n').slice(2).map((line) => /\(?((?:file:\/\/)?\/[^:)]+):\d+:\d+\)?$/u.exec(line.trim())?.[1]);
        const module = frames.find((file) => file !== undefined && !file.endsWith('/draws.ts')) ?? 'node';
        if (!sources.has(module)) sources.set(module, worldsRandom(`${seed}:${module}`));
        return sources.get(module)!(bytes);
    };
    const fill = <T extends ArrayBufferView>(view: T, offset = 0, size = view.byteLength - offset): T => {
        new Uint8Array(view.buffer, view.byteOffset + offset, size).set(draw(size));
        return view;
    };
    const uuid = (): `${string}-${string}-${string}-${string}-${string}` => {
        const bytes = draw(16);
        bytes[6] = (bytes[6]! & 0x0f) | 0x40;
        bytes[8] = (bytes[8]! & 0x3f) | 0x80;
        const hex = Buffer.from(bytes).toString('hex');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };
    const node = nodeCrypto as unknown as Record<string, unknown>;
    const saved = { randomBytes: node.randomBytes, randomFillSync: node.randomFillSync, randomUUID: node.randomUUID };
    node.randomBytes = (size: number, done?: (error: Error | null, bytes: Buffer) => void) => {
        const bytes = Buffer.from(draw(size));
        if (done === undefined) return bytes;
        process.nextTick(done, null, bytes);
        return undefined;
    };
    node.randomFillSync = fill;
    node.randomUUID = uuid;
    Object.defineProperty(globalThis.crypto, 'getRandomValues', { value: fill, configurable: true, writable: true });
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: uuid, configurable: true, writable: true });
    syncBuiltinESMExports();
    return () => {
        Object.assign(node, saved);
        delete (globalThis.crypto as unknown as Record<string, unknown>).getRandomValues;
        delete (globalThis.crypto as unknown as Record<string, unknown>).randomUUID;
        syncBuiltinESMExports();
    };
}
