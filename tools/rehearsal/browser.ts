// The browser the rehearsal gives the CLI (its BROWSER), for `gb auth login` and `gb --admin`: the address the CLI opens signed in as the
// person its file names (GENESYSBRAIN_REHEARSAL_PERSON, the run's, 0600; issuer.ts), then the CLI's own callback opened, as a person's
// browser does. The callback is the CLI's loopback, by the address the request itself names, and nothing else is ever opened.

import { invokedAsScript } from '../script.ts';
import { signedIn } from './issuer.ts';

export const PERSON_FILE = 'GENESYSBRAIN_REHEARSAL_PERSON';

/** The CLI's callback, on a port it took for this sign-in (apps/cli/src/auth/authClient.ts). */
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}\/callback$/;

/** How long the CLI's callback is waited for: a listener of this machine, which answers as soon as it has read what it was sent. */
const CALLBACK_MS = 10_000;

/** The CLI's sign-in at `address`, as the person of `file`, to its callback, which must take it. */
export async function browse(file: string, address: string): Promise<void> {
    const returnsTo = String(new URL(address).searchParams.get('redirect_uri'));
    if (!LOOPBACK.test(returnsTo)) throw new Error("the sign-in would come back to no loopback of the CLI's");
    const callback = await signedIn(file, address, returnsTo);
    const answer = await fetch(callback, { redirect: 'error', signal: AbortSignal.timeout(CALLBACK_MS) }).catch(() => null);
    if (answer?.ok !== true) throw new Error(`the CLI's callback answered ${answer?.status ?? 'nothing'}`);
}

if (invokedAsScript(import.meta.filename)) {
    const [file, address] = [process.env[PERSON_FILE], process.argv[2]];
    const refused = (status: number, why: string): void => {
        process.stderr.write(`${why}\n`);
        process.exitCode = status;
    };
    if (file === undefined || address === undefined) refused(2, `usage: ${PERSON_FILE}=<file> browser.ts <address>`);
    else await browse(file, address).catch((error: Error) => refused(1, `the rehearsal's browser: ${error.message}`));
}
