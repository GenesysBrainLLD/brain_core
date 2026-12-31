// A credential's variable set and empty, as a CI leaves a secret it was never given. Taken for none, the command goes on with the next
// credential of the order, a person's session with their whole reach, and acts as somebody else. So AN API KEY'S is refused by its name, by
// whatever command, before a credential is looked for and before any request: in the environment, as the CLI starts a command that may ask
// the core for anything (main.ts); in a credentials file, where the file is read. GB_CREDENTIALS, the file's path, is taken for none, and said
// where a credential is looked for past it (context.ts; commands/auth.ts).

import { refusedHere } from '../../../packages/sdk/src/index.ts';
import { usage } from './args.ts';
import { printDiagnostic, type Streams } from './output.ts';
import { CREDENTIALS_FILE, readCredentialFile } from './store.ts';

/** An API key and the client key it is bound to, by the names the environment and a credentials file give them. */
const KEY_NAMES = ['GB_API_KEY', 'GB_CLIENT_KEY'] as const;

/** The names of a key set and empty in `values`, as a refusal says them, or null. */
function emptyIn(values: Readonly<Record<string, string | undefined>>): string | null {
    const empty = KEY_NAMES.filter((name) => values[name] === '');
    return empty.length === 0 ? null : `${empty.join(' and ')} ${empty.length === 1 ? 'is' : 'are'} set and empty`;
}

const emptyKey = (detail: string) => refusedHere('credential_invalid', 'reauthenticate', 'An API key set and empty', detail);

/** Refuses an empty key of the environment: one alone as either is refused without the other, since the two go together. */
export function noEmptyKey(env: Readonly<Record<string, string | undefined>>): void {
    const empty = emptyIn(env);
    if (empty === null) return;
    const detail = `${empty} in the environment: give the key and its client key, or unset both for the command to look for its credential elsewhere`;
    if (KEY_NAMES.some((name) => env[name] === undefined)) usage(`${detail}; GB_API_KEY and GB_CLIENT_KEY go together`);
    throw emptyKey(detail);
}

/** What each process was told it goes on with in the place of an empty GB_CREDENTIALS, by its environment. */
const TOLD = new WeakMap<object, Set<string | null>>();

/** What a command goes on with past an empty GB_CREDENTIALS, null where it finds nothing, said on the stderr: once a process for each, a shell's lines and a server's calls among them. */
export function sayEmptyCredentials({ env, streams }: { readonly env: Readonly<Record<string, string | undefined>>; readonly streams: Pick<Streams, 'err'> }, next: string | null): void {
    if (env.GB_CREDENTIALS !== '') return;
    const told = TOLD.get(env) ?? new Set();
    if (told.has(next)) return;
    TOLD.set(env, told.add(next));
    printDiagnostic(streams)`gb: GB_CREDENTIALS is set and empty, which names no file${next === null ? ', and the command finds no credential in its place' : `: the command goes on with ${next}`}; unset it, or have it name a credentials file`;
}

/** The lines of the file GB_CREDENTIALS names, at `path`: one that holds an empty key refused, whatever else it holds. */
export function credentialLines(path: string): Readonly<Record<string, string>> {
    const values = readCredentialFile(path, CREDENTIALS_FILE);
    const empty = emptyIn(values);
    if (empty !== null) throw emptyKey(`${empty} in ${CREDENTIALS_FILE}: give the key and its client key, or take the empty line out`);
    return values;
}
