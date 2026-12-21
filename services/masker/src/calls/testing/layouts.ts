// TEST MATERIAL ONLY. The worlds of a rows result's frame laid out as reply.render lays it (calls/replyRender.ts): 2,000 rows, 1, 100, 1,000
// and 2,000 of them chosen, scattered and together, with no unit, EUR, ¥ and CHF alternating, and no unit beside EUR at scattered places,
// and the layout itself, step by step. calls/replyRender.test.ts counts each world's builtin calls and reads, tools/work/layout.test.ts its steps.

import { encodeFrame, slotOf } from '../../../../../packages/seal/src/index.ts';
import { decodeResult, encodeResult, type ComputedRows } from '../../codec/result.ts';
import { handleOf } from '../../edge/render.ts';
import { Prng } from '../../testing/corpus/prng.ts';

export const OF = 2_000;
const TAG = '[RESULT_0123456789abcdef_1]';

/**
 * A rows result of OF rows, `chosen` of them selected in an order the values give -- their ranks a permutation, the sort's worst --, scattered
 * by the permutation or together at the first places; each row's unit the next of `units`, or, `scatter`, one of them a seeded draw gives.
 */
export function resultChoosing(chosen: number, units: readonly string[] = ['EUR', 'USD', 'USD'], together = false, scatter = false): ComputedRows {
    const r = new Prng(`rows chosen ${chosen}`);
    const places = Array.from({ length: OF }, (_, i) => i);
    for (let i = places.length - 1; i > 0 && !together; i--) {
        const j = r.int(i + 1);
        [places[i], places[j]] = [places[j] as number, places[i] as number];
    }
    const rankOf = new Map<number, number>();
    for (let rank = 1; rank <= chosen; rank++) rankOf.set(places[rank - 1] as number, rank);
    const drawn = new Prng(`units of ${chosen}`);
    const rows = Array.from({ length: OF }, (_, i) => {
        const rank = rankOf.get(i) ?? 0;
        return { selected: rank > 0, rank, read: true, value: 1_000 + i, unit: units[scatter ? drawn.int(units.length) : i % units.length] as string };
    });
    return { kind: 'rows', unread: 0, all: OF, rows };
}

/** A world of the layout: how many rows its result chose, scattered or together, and the units its rows hold, in turn or scattered. */
export type World = { readonly name: string; readonly chosen: number; readonly units?: readonly string[]; readonly together?: boolean; readonly scatter?: boolean };

/** The worlds a layout's lessons compare: rows chosen, scattered and together, and units. */
export const WORLDS: readonly World[] = Object.freeze([
    ...[1, 100, OF / 2, OF].map((chosen) => ({ name: `${chosen} chosen`, chosen })),
    ...[100, OF / 2].map((chosen) => ({ name: `${chosen} chosen together`, chosen, together: true })),
    ...[[''], ['EUR'], ['¥', 'CHF']].flatMap((units) => [100, OF].map((chosen) => ({ name: `${chosen} chosen of ${units.join(' and ') || 'no unit'}`, chosen, units }))),
    ...[100, OF].map((chosen) => ({ name: `${chosen} chosen of no unit beside EUR, scattered`, chosen, units: ['', 'EUR'], scatter: true })),
]);

/** A world's result as the computation sealed it: its padded content. */
export const contentOf = (world: World): Uint8Array => encodeResult(resultChoosing(world.chosen, world.units, world.together, world.scatter), OF);

/** How a lesson runs a step of the layout: as it is, or its work counted. */
export type Step = <T>(run: () => T) => T;
/** How a lesson hands a result's rows on: as they are, or each read watched. */
export type Hand = <R extends object>(rows: readonly R[]) => readonly R[];

/**
 * A rows result's frame laid out as reply.render runs it: the result opened, carried, its slot laid out and the frame, each step through
 * `step`, the rows carried and laid out through `carry` and `lay`.
 */
export function layOut(content: Uint8Array, step: Step = (run) => run(), carry: Hand = (rows) => rows, lay: Hand = (rows) => rows): Uint8Array {
    const opened = step(() => decodeResult(content, 'rows', OF)) as ComputedRows;
    const rendered = step(() => handleOf({ ...opened, rows: carry(opened.rows) }));
    if (!('result' in rendered) || rendered.result.kind !== 'rows') throw new Error('a rows result is always defined');
    const result = { ...rendered.result, rows: lay(rendered.result.rows) };
    return step(() => encodeFrame([{ place: 'answer', index: 0, slots: [slotOf(TAG, { result }, { kind: 'rows', of: OF })] }]));
}
