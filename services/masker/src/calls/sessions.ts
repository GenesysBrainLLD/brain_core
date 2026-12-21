// A document as one session, on the masker's side (packages/masker-wire, MaskSession):
// its pages, masked in order, each call naming it, share its cache of secondary texts (services/masker/src/pipeline/secondaryCache.ts); each
// page carries the known identities and the identity's published generation the core read for the document, which a name saved does not
// move, and the names its earlier pages proposed. A session lost -- a masker restarted, one ended by its bounds -- costs the model's time
// again, never a page masked otherwise. Its id is the core's (SESSION_ID), held under the call's workspace and Space; it holds its cache, the
// erasure mark the cache was filled under and its last call, no text in clear and no key. It ends, its cache with it, at the page the core
// marks `last` once answered, idle past SESSION_IDLE_MS (the server's sweep or the next call), past SESSIONS_MOST the one called least
// recently, at the masker's erasure of the workspace (`forget`) and when the masker stops. A call of another erasure mark takes a new cache,
// never the old one emptied, which a page of the old mark still masking would fill again. Nothing in a cache is a decision: the model's spans
// of a text, by its imprint. It logs nothing: what its caches answer is the call's line's. sessions.test.ts holds each scope and each end.

import type { MaskSession } from '../../../../packages/masker-wire/src/index.ts';
import type { Clock } from '../custody/cache.ts';
import { SECONDARY_TEXTS_MOST, SecondaryCache } from '../pipeline/secondaryCache.ts';

/** The most sessions the masker holds at once; past it, the one called least recently ends. Its turns mask one call at a time. */
export const SESSIONS_MOST = 64;

/** How long a session lives without a call: past it, the server's sweep or the next call of any session ends it. */
export const SESSION_IDLE_MS = 10 * 60_000;

/** How often the server sweeps the sessions idle past SESSION_IDLE_MS, as it sweeps the custody's keys. */
export const SESSION_SWEEP_EVERY_MS = 60_000;

export type Sessions = {
    /** The cache of the session a call names, opened at its first page; a new one where its erasure mark moved. */
    take(workspace: string, space: string, session: MaskSession): SecondaryCache;
    /** The session ended, its cache dropped: the core's last page. */
    end(workspace: string, space: string, id: string): void;
    /** The sessions idle past their bound ended, their caches dropped: the server's sweep. */
    sweep(): void;
    /** Every session of a workspace ended, its caches dropped, however many: the masker's own erasure of the workspace's stores. */
    forget(workspace: string): number;
    readonly size: number;
};

type Held = { readonly workspace: string; cache: SecondaryCache; mark: number; used: number };

export type SessionOptions = { readonly most?: number; readonly idleMs?: number; readonly texts?: number };

export function createSessions(clock: Clock, options: SessionOptions = {}): Sessions {
    const most = options.most ?? SESSIONS_MOST;
    const idleMs = options.idleMs ?? SESSION_IDLE_MS;
    const texts = options.texts ?? SECONDARY_TEXTS_MOST;
    // In the order of their last call, the least recent first.
    const held = new Map<string, Held>();
    const keyOf = (workspace: string, space: string, id: string) => `${workspace}\u0000${space}\u0000${id}`;
    const sweep = (now: number) => {
        for (const [key, s] of held) {
            if (now - s.used <= idleMs) continue;
            s.cache.clear();
            held.delete(key);
        }
    };
    return Object.freeze({
        take(workspace: string, space: string, session: MaskSession): SecondaryCache {
            const now = clock();
            sweep(now);
            const key = keyOf(workspace, space, session.id);
            let s = held.get(key);
            if (s === undefined) {
                s = { workspace, cache: new SecondaryCache(texts), mark: session.erasureMark, used: now };
            } else {
                held.delete(key);
                if (s.mark !== session.erasureMark) {
                    s.cache.clear();
                    s.cache = new SecondaryCache(texts);
                    s.mark = session.erasureMark;
                }
                s.used = now;
            }
            held.set(key, s);
            while (held.size > most) {
                const [oldest, gone] = held.entries().next().value as [string, Held];
                gone.cache.clear();
                held.delete(oldest);
            }
            return s.cache;
        },
        end(workspace: string, space: string, id: string): void {
            const key = keyOf(workspace, space, id);
            const s = held.get(key);
            if (s === undefined) return;
            s.cache.clear();
            held.delete(key);
        },
        sweep(): void {
            sweep(clock());
        },
        forget(workspace: string): number {
            let n = 0;
            for (const [key, s] of held) {
                if (s.workspace !== workspace) continue;
                s.cache.clear();
                held.delete(key);
                n += 1;
            }
            return n;
        },
        get size(): number {
            return held.size;
        },
    });
}
