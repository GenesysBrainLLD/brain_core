// What a run must have reached (coverage.ts), read from the surface's own tables: each command, operation, tool, door and kind of refusal
// missing alone is named, a kind whose next step did not hold is not followed, and the one kind no caller brings about says why.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS } from '../../packages/surface/src/actions.ts';
import { CLI_COMMANDS, LOCAL_COMMANDS } from '../../packages/sdk/src/index.ts';
import { MCP_VIEW } from './contracts.ts';
import { DECLARED, KINDS_NOT_PROVOKED, coverageOf } from './coverage.ts';
import { DOORS, Reached } from './doors.ts';
import type { Followed } from './rehearsal.ts';

const COMMANDS = [...CLI_COMMANDS, ...LOCAL_COMMANDS].map((c) => c.command);
const TOOLS = MCP_VIEW.map((t) => `${t.server} ${t.name}`);
const KINDS = ACTIONS.filter((a) => KINDS_NOT_PROVOKED[a] === undefined);

/** A run that reached everything but what is `left` out, an operation through every door but one left. */
function reachedBut(left: readonly string[]): readonly (readonly [boolean, string])[] {
    const reached = new Reached();
    for (const command of COMMANDS.filter((c) => !left.includes(c))) reached.commands.add(command);
    for (const tool of TOOLS.filter((t) => !left.includes(t))) reached.tools.add(tool);
    for (const operation of DECLARED.filter((o) => !left.includes(o))) for (const door of DOORS.filter((d) => !left.includes(d))) reached.operation(operation, door);
    const refusals: Record<string, Followed> = Object.fromEntries(KINDS.filter((k) => !left.includes(k)).map((k) => [k, { refused: !left.includes(`${k} refused`), followed: !left.includes(`${k} followed`) }]));
    return coverageOf(reached, refusals).map((c) => [c.ok, c.seen] as const);
}

test('a run that reached everything declared holds, and each thing left out is named by the one check it breaks', () => {
    assert.deepEqual(reachedBut([]).map(([ok]) => ok), [true, true, true, true, true]);
    for (const [at, names] of [[0, COMMANDS], [1, DECLARED], [2, TOOLS], [3, DOORS], [4, KINDS]] as const) {
        for (const name of names) {
            const held = reachedBut([name]);
            assert.deepEqual(held.map(([ok]) => ok), [0, 1, 2, 3, 4].map((i) => i !== at), name);
            assert.ok(held[at]?.[1].endsWith(`not reached: ${name}`), name);
        }
    }
});

test('a kind of refusal counts where the installation refused as it declares and what its next step says then held', () => {
    for (const part of ['refused', 'followed']) assert.match(reachedBut([`retry ${part}`])[4]?.[1] ?? '', /not reached: retry$/);
    assert.deepEqual(Object.keys(KINDS_NOT_PROVOKED), ['ask_rows']);
    assert.equal(KINDS.length, ACTIONS.length - 1);
});
