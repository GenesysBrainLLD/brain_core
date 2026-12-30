// What a command says it did, on the stderr, where its answer does not. A 204 carries nothing, so that a deletion looks like a line that
// reached nothing: what is deleted or revoked is said by its id and by its Space's, or its project's where it is of none. And the Space a
// write was made in, where the call names none and the working folder's manifest names several, whose first it is (docs/guide/cli.md, "The
// working folder's manifest"). BY THEIR IDS ALONE: what a thing is called or holds is never said, since a log or a shared terminal keeps it.
// And that a list goes on, where its page in NDJSON holds its items alone.

import type { ClientOperation } from '../../../packages/sdk/src/index.ts';
import { kebab } from './args.ts';
import { commandLine, deletedOf, ofTheSpaceSaid, type CommandLine, type Context } from './context.ts';
import { printDiagnostic, whole } from './output.ts';
import type { Manifest } from './profile.ts';

/** What an id of a path names, as a person reads it: the words of its own name, but for these. */
const NOUNS: Readonly<Record<string, string>> = Object.freeze({ spaceId: 'Space', grantId: 'closing grant' });
const named = (id: string, input: Readonly<Record<string, unknown>>): string => `the ${NOUNS[id] ?? kebab(id).replace(/-id$/, '').replaceAll('-', ' ')} ${String(input[id])}`;

/** What a command that a DELETE answers with nothing took away: the thing its path names last, and what it is of, the project only where no Space is. */
export function sayGone(ctx: Context, { pattern, operation }: Pick<CommandLine, 'pattern' | 'operation'>, input: Readonly<Record<string, unknown>>): void {
    const ids = [...operation.path.matchAll(/\{([A-Za-z]+)\}/g)].map(([, id]) => id as string);
    const of = ids.slice(0, -1).filter((id) => id !== 'projectId' || deletedOf(operation) === 'spaceId' || !ids.includes('spaceId'));
    const verb = pattern.words.at(-1) as string;
    printDiagnostic(ctx.io.streams)`gb: ${[ids.at(-1) as string, ...of.reverse()].map((id) => named(id, input)).join(' of ')} is ${verb}d`;
}

/**
 * What a list's page leaves out in NDJSON, where its items stand alone on the stdout: that the list goes on, by the flag that asks for its next
 * page, as a line gives it. A list the CLI prints with its other members, on a last line of their own, has its cursor there.
 */
export function sayNextPage(ctx: Context, answer: unknown): void {
    const { data, nextCursor } = (answer ?? {}) as { readonly data?: unknown; readonly nextCursor?: unknown };
    if (ctx.format !== 'ndjson' || !Array.isArray(data) || typeof nextCursor !== 'string') return;
    printDiagnostic(ctx.io.streams)`gb: the list goes on: ${whole(commandLine(['--cursor', nextCursor]))} asks for its next page, --all for all of it`;
}

/** The Space a write was made in, and of how many it is the first: null where the call names one, or the manifest names no other. */
type Chosen = { readonly space: string; readonly of: number } | null;

/** The Space the manifest chose for an operation's call that names none (profile.ts, withManifest), where the operation writes in a Space that nobody else says. */
export function chosenFor(manifest: Manifest | null, operation: ClientOperation, given: boolean): Chosen {
    const writes = !operation.safe && operation.inputs.some((input) => input.name === 'spaceId' && input.required) && deletedOf(operation) !== 'spaceId' && !ofTheSpaceSaid(operation);
    const spaces = new Set(manifest?.spaces);
    return !writes || given || spaces.size < 2 ? null : { space: [...spaces][0] as string, of: spaces.size };
}

/** What a write that its line names no Space for says once it is made, where the manifest names several: which it was made in. */
export function sayChosen(ctx: Context, { operation, parsed }: Pick<CommandLine, 'operation' | 'parsed'>): void {
    const chosen = chosenFor(ctx.manifest, operation, [...parsed.flags.keys()].some((flag) => parsed.spec.get(flag)?.input === 'spaceId'));
    if (chosen !== null) printDiagnostic(ctx.io.streams)`gb: written in ${chosen.space}, the first of the ${chosen.of} Spaces this folder's manifest names, since the line names none: --space <spaceId> writes in another`;
}

/** The same to an agent, whose host shows it a tool's result and not the server's stderr: null where there is nothing to say. */
export function chosenText(manifest: Manifest | null, operation: ClientOperation, given: boolean): string | null {
    const chosen = chosenFor(manifest, operation, given);
    return chosen === null ? null : `Written in ${chosen.space}, the first of the ${chosen.of} Spaces the working folder's manifest names, since the call names none: give spaceId to write in another.`;
}
