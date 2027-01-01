// The ids of a write of the hosted MCP's -- its operation's key and its memory's id --, drawn of the call itself: the same call of the same caller,
// made again within MCP_KEEPS_SECONDS, is the same write, whichever replica answers it, started again or not, and nothing is kept between the two.
// What a call is: who makes it, the person and the host, never the credential, which is renewed; where it writes; and what the edge's reader made of
// its arguments, one left out its default. The ids are drawn of its MACs, under keys the masker alone holds (custody.ts, callMacs): whoever reads
// them, in the core's rows or on a line, can try no text against them, and two callers, two Spaces or two texts never share one.
// TIME IS CUT IN STEPS of MCP_KEEPS_SECONDS: two calls nearer than that are in one step, or in two that follow one another. The key is drawn of the
// steps two by two, 0 and 1, 2 and 3; the memory's id of them two by two the other way, 1 and 2, 3 and 4. So two calls in one step share both ids; in
// two steps that follow, one of them; and two whole steps apart, neither. Sharing the key, they are one operation at the core, the first answered or
// still under way. Sharing the memory's id alone, the second looks for the first under the key it was sent with (`before`); where the first is still
// under way it is not there to find, and the two are two writes of one memory, one text.

import { createHmac } from 'node:crypto';
import { inClientForm, type EdgeCaller } from '../../../../../packages/masker-wire/src/index.ts';
import { MCP_KEEPS_SECONDS } from '../../../../../packages/surface/src/mcp.ts';
import { canonicalJson } from '../../canonicalJson.ts';
import type { IngestPayload } from '../../envelope/payload.ts';

/** A key that a call's operation may have at the core, and the ids its memory may have under it. */
export type DrawnKey = { readonly idempotencyKey: string; readonly memoryIds: readonly string[] };
/** A call's ids: the key and the memory's id it is written under, every id its memory may have under that key, and the keys it may have been sent under before. */
export type DrawnIds = DrawnKey & { readonly memoryId: string; readonly before: readonly DrawnKey[] };

const STEP_MS = MCP_KEEPS_SECONDS * 1000;

/** A call in one text, which two calls share where they are the same: an object's members in one order, whichever they came in. */
export const callOf = ({ subject, host }: Pick<EdgeCaller, 'subject' | 'host'>, projectId: string, spaceId: string, payload: IngestPayload): string =>
    canonicalJson([subject, host, projectId, spaceId, payload]);

/** 16 bytes drawn of a call's MAC for one use and one pair of steps, in lowercase hex. */
const drawn = (mac: Uint8Array, use: 'key' | 'memory', pair: number): string => createHmac('sha256', mac).update(`${use} ${pair}`, 'utf8').digest('hex').slice(0, 32);

/** The ids of a call at `now`, epoch milliseconds: written under the first of its MACs, looked for under the others too, those of a ring that turned. */
export function idsOf([current, ...accepted]: readonly Uint8Array[], now: number): DrawnIds {
    const step = Math.floor(now / STEP_MS);
    const keyAt = (mac: Uint8Array, at: number) => drawn(mac, 'key', Math.floor(at / 2));
    const memoryAt = (mac: Uint8Array, at: number) => inClientForm(drawn(mac, 'memory', Math.floor((at + 1) / 2)));
    // This step's key, and the memory's id of each of the two steps that have it: the first call may have been in either.
    const own = (mac: Uint8Array): DrawnKey => ({ idempotencyKey: keyAt(mac, step), memoryIds: [step - (step % 2), step - (step % 2) + 1].map((at) => memoryAt(mac, at)) });
    // The key of the step before, where it is another; under it the memory of that very step alone, whose id this step shares.
    const last = (mac: Uint8Array): readonly DrawnKey[] => (step % 2 === 0 ? [{ idempotencyKey: keyAt(mac, step - 1), memoryIds: [memoryAt(mac, step)] }] : []);
    return { ...own(current!), memoryId: memoryAt(current!, step), before: [...last(current!), ...accepted.flatMap((mac) => [...last(mac), own(mac)])] };
}
