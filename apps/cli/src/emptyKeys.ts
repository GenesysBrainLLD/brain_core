// An API key's variable set and empty, as a CI leaves a secret it was never given. Taken for none, the command would go on with the next
// credential of the order, a person's session with their whole reach, and act as somebody else. So an empty one is refused by its name, by
// whatever command, before a credential is looked for and before any request: in the environment, as the CLI starts a command that may ask
// the core for anything (main.ts); in a credentials file, where the file is read.

import { refusedHere } from '../../../packages/sdk/src/index.ts';
import { usage } from './args.ts';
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

/** The lines of the file GB_CREDENTIALS names, at `path`: one that holds an empty key refused, whatever else it holds. */
export function credentialLines(path: string): Readonly<Record<string, string>> {
    const values = readCredentialFile(path, CREDENTIALS_FILE);
    const empty = emptyIn(values);
    if (empty !== null) throw emptyKey(`${empty} in ${CREDENTIALS_FILE}: give the key and its client key, or take the empty line out`);
    return values;
}
