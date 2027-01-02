// The ids of a write of the hosted MCP's -- its operation's key and its memory's id --, drawn of the call itself: the same call of the same caller,
// made again within MCP_KEEPS_SECONDS, is the same write, whichever replica answers it, started again or not, and nothing is kept between the two.
// What a call is: where it writes, what the edge's reader made of its arguments, one left out its default, and who makes it, the person and the host,
// never the credential, which is renewed. The ids are drawn of the first two, of the call's MACs, under keys the masker alone holds (custody.ts, callMacs):
// whoever reads what is stored, or a line, can try no text against them. Who makes the call the core alone knows, which reads the credential: what is drawn
// for no caller is then made hers (packages/masker-wire, callersOwn), the key by the core as it admits the call, taking no word of the masker's for her, and
// the memory's id here, by the caller that the core's answer names. So two callers, two Spaces or two texts never share one.
// TIME IS CUT IN STEPS of MCP_KEEPS_SECONDS: two calls nearer than that are in one step, or in two that follow one another. The key is drawn of the
// steps two by two, 0 and 1, 2 and 3; the memory's id of them two by two the other way, 1 and 2, 3 and 4. So two calls in one step share both ids; in
// two steps that follow, one of them; and two whole steps apart, neither. Sharing the key, they are one operation at the core, the first answered or
// still under way. Sharing the memory's id alone, the second finds the first under the key it was sent with, which its admission names beside its own; where
// the first is still under way it is not there to find, and the two are two writes of one memory, one text.

import { createHmac } from 'node:crypto';
import { CALL_KEYS_MOST, callersOwn, inClientForm, type EdgeCallKey, type EdgeCaller } from '../../../../../packages/masker-wire/src/index.ts';
import { MCP_KEEPS_SECONDS } from '../../../../../packages/surface/src/mcp.ts';
import { canonicalJson } from '../../canonicalJson.ts';
import type { IngestPayload } from '../../envelope/payload.ts';
import { sha256Hex } from '../request.ts';

/** A key that a call's operation may have at the core, and what its memory's id may have been drawn as under it, the first at the key's own time. */
export type DrawnKey = { readonly idempotencyKey: string; readonly memories: readonly string[] };

const STEP_MS = MCP_KEEPS_SECONDS * 1000;

/** A call in one text, which two calls share where they are the same: an object's members in one order, whichever they came in. */
export const callOf = (projectId: string, spaceId: string, payload: IngestPayload): string => canonicalJson([projectId, spaceId, payload]);

/** 16 bytes drawn of a call's MAC for one use and one pair of steps, in lowercase hex. */
const drawn = (mac: Uint8Array, use: 'key' | 'memory', pair: number): string => createHmac('sha256', mac).update(`${use} ${pair}`, 'utf8').digest('hex').slice(0, 32);

/**
 * The keys a call at `now`, epoch milliseconds, may have been written under, the first its own, the first of whose memories is the one it is written with:
 * by the first of its MACs, and by the others too, those of a ring that turned, as many as an admission names.
 */
export function drawnOf(macs: readonly Uint8Array[], now: number): readonly DrawnKey[] {
    const step = Math.floor(now / STEP_MS);
    const memoryAt = (mac: Uint8Array, at: number) => drawn(mac, 'memory', Math.floor((at + 1) / 2));
    const keyAt = (mac: Uint8Array, at: number, steps: readonly number[]): DrawnKey => ({ idempotencyKey: drawn(mac, 'key', Math.floor(at / 2)), memories: steps.map((one) => memoryAt(mac, one)) });
    return macs.slice(0, CALL_KEYS_MOST / 2).flatMap((mac) => [
        // This step's key, and the memory's id of each of the two steps that have it: the first call may have been in either.
        keyAt(mac, step, [step, step ^ 1]),
        // The key of the step before, where it is another; under it the memory of that very step alone, whose id this step shares.
        ...(step % 2 === 0 ? [keyAt(mac, step - 1, [step])] : []),
    ]);
}

/** A call's keys as its admission names them, by their digests, for the core to make its caller's. */
export const calledBy = (keys: readonly DrawnKey[]): readonly EdgeCallKey[] => keys.map(({ idempotencyKey, memories }) => ({ keyDigest: sha256Hex(idempotencyKey), memories }));

/** The digest that a call's key is stored under, its caller's own, as the core makes it: what names it to a core that is asked for one key at a time. */
export const storedKey = ({ keyDigest }: EdgeCallKey, caller: EdgeCaller): string => sha256Hex(callersOwn('key', keyDigest, caller));

/** A memory's id, drawn of a call, its caller's own: of a client's form, as any write's. */
export const memoryIdOf = (memory: string, caller: EdgeCaller): string => inClientForm(sha256Hex(callersOwn('memory', memory, caller)).slice(0, 32));
