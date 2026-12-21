// The lesson of the faults (table.ts), for some of the journey's steps: each step is green, run alone from where the one before it ended;
// and run so again once for each of its faults, which turns its condition red, and nothing else but what the table says.
// A condition that bears another's name or has no fault, a fault of no condition, one that stops its step, and one that turns red more or
// less than the table says, each fail by name.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { brokenOf, sameSet } from '../checks.ts';
import { JOURNEY } from '../journey.ts';
import { faultsIn, namesOf } from './fault.ts';
import { CLEAR, WHOLE } from './faults/shared.ts';
import { Stage, type Played, type Walked } from './stage.ts';
import { TABLE } from './table.ts';

/** A condition by its check and its own name, as a fault names what falls with it. */
const named = (check: string, condition: string): string => `${check} › ${condition}`;
export const heldBy = ({ checks }: Played): readonly string[] => checks.flatMap((c) => Object.keys(c.conditions).map((condition) => named(c.what, condition)));
const redOf = ({ checks }: Played): readonly string[] => checks.flatMap((c) => brokenOf(c).map((condition) => named(c.what, condition)));

/** Whether a condition is a rule every step's replies are held to but the first: each is broken at one step, where the first is at all. */
export const isOfEveryStep = (name: string): boolean => name.startsWith(named(WHOLE, '')) && name !== named(WHOLE, CLEAR);

/** The lessons of the journey's steps from the `first` to the `last`, counted from 1; the steps as they were run, once their lessons begin. */
export function eachTurnedRed(first: number, last: number): readonly Walked[] {
    const stage = new Stage();
    const walked: Walked[] = [];
    before(async () => { walked.push(...await stage.walked(JOURNEY.slice(0, last))); });
    after(() => stage.close());
    for (const [i, step] of JOURNEY.slice(0, last).entries()) {
        if (i + 1 < first) continue;
        test(`each condition is turned red by a fault of its own, and nothing else by it: ${step.name}`, async () => {
            const { from, healthy } = walked[i] as Walked;
            assert.deepEqual([healthy.stopped, redOf(healthy)], [null, []], 'the step is green, run alone with nothing wrong');
            const held = heldBy(healthy);
            const faults = Object.entries(TABLE[step.name] ?? {}).flatMap(([check, by]) => Object.entries(by).flatMap(([condition, broken]) => faultsIn(broken).map((fault) => ({ check, name: named(check, condition), fault }))));
            const [given, names] = [faults.map((f) => f.name), { ...namesOf(from.made), ...namesOf(healthy.after.made) }];
            const off: string[] = [];
            for (const { check, name, fault: { also = [], ...wrong } } of faults) {
                const played = await stage.played(step, from, { wrong, names });
                const [red, due] = [redOf(played), [name, ...also.map((other) => (other.includes(' › ') ? other : named(check, other)))]];
                if (played.stopped !== null || !sameSet(red, due)) off.push(`${name}: ${played.stopped ?? `red ${JSON.stringify(red)}, due ${JSON.stringify(due)}`}`);
            }
            assert.deepEqual(
                { twice: held.filter((name, n) => held.indexOf(name) !== n), without: held.filter((name) => !given.includes(name) && !isOfEveryStep(name)), ofNone: given.filter((name) => !held.includes(name)), off },
                { twice: [], without: [], ofNone: [], off: [] },
            );
        });
    }
    return walked;
}
