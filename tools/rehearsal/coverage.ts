// What is declared, held against what a run reached through its doors: every command of the CLI, every operation this checkout's surface
// declares for callers, every tool of both MCP servers, the six doors, and a refusal of each kind a caller can bring about, its next step
// followed. What is declared is read from the surface, so that a command, an operation, a tool or a kind it gains is one more to reach.

import { ACTIONS } from '../../packages/surface/src/actions.ts';
import { CLI_COMMANDS, LOCAL_COMMANDS } from '../../packages/sdk/src/index.ts';
import { coverage, servedOperations, type Check } from './checks.ts';
import { MCP_VIEW, emitted } from './contracts.ts';
import { DOORS, type Reached } from './doors.ts';
import type { Followed } from './rehearsal.ts';

/** This checkout's served documents, the core's and the edge's, as it emits them: what the clients it drives were emitted from. */
export const SERVED_CORE = emitted('openapi-served.json');
export const SERVED_EDGE = emitted('openapi-edge-served.json');

/** The operations this checkout's surface declares for callers, the core's and the edge's. */
export const DECLARED: readonly string[] = servedOperations([SERVED_CORE as never, SERVED_EDGE as never]);

/** The refusals' kinds no caller brings about on a healthy installation, each with why. */
export const KINDS_NOT_PROVOKED: Readonly<Record<string, string>> = Object.freeze({
    ask_rows: 'no answer could be written: the model refused or failed, its settings are missing, or the masker refused the answer\'s call, '
        + 'none of which a request brings about on an installation whose model answers (services/core/src/http/searchRoute.ts)',
});

/** What is declared, held against what the run reached and the refusals it brought about and followed. */
export function coverageOf(reached: Reached, refusals: Readonly<Record<string, Followed>>): readonly Check[] {
    const followed = new Set(Object.entries(refusals).filter(([, kind]) => kind.refused && kind.followed).map(([action]) => action));
    return [
        coverage('every command of the CLI run, the installation answering it as it declares, a local one run whole', [...CLI_COMMANDS, ...LOCAL_COMMANDS].map((c) => c.command), reached.commands),
        coverage("every operation this checkout's surface declares for callers reached, the installation answering as it declares", DECLARED, reached.operations),
        coverage('every tool of both MCP servers called, the installation answering as it declares', MCP_VIEW.map((t) => `${t.server} ${t.name}`), reached.tools),
        coverage('every door used', DOORS, reached.doors),
        coverage("a refusal of each kind a caller can bring about, the installation's, and its next step followed", ACTIONS.filter((a) => KINDS_NOT_PROVOKED[a] === undefined), followed),
    ];
}
