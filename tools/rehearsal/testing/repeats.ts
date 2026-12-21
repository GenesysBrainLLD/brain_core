// What a step run again and again would draw or do anew each time, made the same: the client keys its clients generate, given again in the
// order they are asked, so that a run knows no more secrets than the first did -- each text it redacts is searched for every one
// (packages/sdk/src/secret.ts) --; what it writes, never put through to the disk, for a lesson's folder outlives no power cut; and each
// secret's file, judged by its mode as Linux judges it, where macOS lists its ACL by a process of its own at every reading.

import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;

export class Repeats {
    readonly #subtle = globalThis.crypto.subtle;
    readonly #fsyncSync = fs.fsyncSync;
    readonly #keys = new Map<string, Promise<unknown>>();
    #asked = 0;

    constructor() {
        const generate = this.#subtle.generateKey.bind(this.#subtle) as (...of: readonly unknown[]) => Promise<unknown>;
        const given = (...of: readonly unknown[]): Promise<unknown> => {
            this.#asked += 1;
            const place = `${this.#asked} ${JSON.stringify(of)}`;
            const key = this.#keys.get(place) ?? generate(...of);
            this.#keys.set(place, key);
            return key;
        };
        Object.defineProperty(this.#subtle, 'generateKey', { configurable: true, value: given });
        Object.defineProperty(process, 'platform', { ...PLATFORM, value: 'linux' });
        fs.fsyncSync = () => {};
        syncBuiltinESMExports();
    }

    /** A run begins: the next key asked is the first one again. */
    begin(): void { this.#asked = 0; }

    /** The platform's own again. */
    end(): void {
        Reflect.deleteProperty(this.#subtle, 'generateKey');
        Object.defineProperty(process, 'platform', PLATFORM);
        fs.fsyncSync = this.#fsyncSync;
        syncBuiltinESMExports();
    }
}
