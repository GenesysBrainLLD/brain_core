// The faults of what lies outside a credential's rights, asked whole (steps/rights.ts): one call of a list that the installation answers
// otherwise than by the refusal due. What refuses each operation alone is held by one list of each table, its every call made other in
// its turn; of every other list its last call is, which the rest of it comes before.

import type { Broken, Fault } from '../fault.ts';
import type { Conditions } from './shared.ts';

/** A list a step asks: its condition's name, the operations it asks in their order, and whether each of them is made other alone, or its last. */
export type Listed = readonly [lacks: string, operations: readonly string[], each?: 'each'];

/** The calls of the TypeScript SDK's that some lists make in a step, one list after another, each told by its operation and by how many of that operation the step had asked before it: those `asked` says, and the lists'. */
export function callsOf(lists: readonly Listed[], asked: Readonly<Record<string, number>> = {}): ReadonlyArray<readonly [Listed, readonly string[]]> {
    const before: Record<string, number> = { ...asked };
    return lists.map((list) => [list, list[1].map((operation) => `ts_sdk ${operation}#${before[operation] = (before[operation] ?? 0) + 1}`)]);
}

const otherwise = (call: string): Fault => ({ call, refuse: 'unavailable' });

/** Each list's condition, and what turns it red. */
export const refusedOtherwise = (calls: ReturnType<typeof callsOf>): Conditions =>
    Object.fromEntries(calls.map(([[lacks, , each], made]): [string, Broken] => [lacks, (each === 'each' ? made : made.slice(-1)).map(otherwise)]));
