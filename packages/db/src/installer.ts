// The client of what installs and evolves a database's schema, as the role that owns it: one connection, a script sent whole by the simple
// protocol, several statements in one, and a statement of its own with its parameters. No statement bound and none of the service's
// policy (index.ts): an evolution's step may build an index of a large table. And a password's SCRAM verifier, which is what reaches the
// server where a role's password is set, never the password itself.

import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { CLIENT_END_SECONDS } from './index.ts';

export type Installer = {
    /** The script, whole, by the simple protocol: every statement of it, in its order, in the transaction it opens or in none. */
    run(script: string): Promise<void>;
    /** One statement's rows, its parameters sent apart from its text. */
    rows<T extends Record<string, unknown>>(statement: string, parameters?: ReadonlyArray<string | number | null>): Promise<T[]>;
    close(): Promise<void>;
};

/** No time limit of the server's, of its database's or of its role's own: under one, a step that outlasts it would end at every start. */
const UNBOUNDED: Readonly<Record<string, string>> = Object.freeze({ statement_timeout: '0', transaction_timeout: '0', lock_timeout: '0' });

/** An installer on `url`, its one connection opened at its first statement. */
export function connectInstaller(url: string): Installer {
    const client = postgres(url, { max: 1, max_lifetime: null, onnotice: () => {}, fetch_types: false, prepare: false, debug: false, connection: { ...UNBOUNDED } });
    return {
        run: async (script) => { await client.unsafe(script).simple(); },
        rows: async <T extends Record<string, unknown>>(statement: string, parameters: ReadonlyArray<string | number | null> = []) =>
            [...await client.unsafe(statement, [...parameters])] as unknown as T[],
        close: () => client.end({ timeout: CLIENT_END_SECONDS }),
    };
}

/** The SCRAM-SHA-256 verifier of `password`, as Postgres stores it: its salt drawn for it, unless given, at Postgres's 4096 iterations. */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16), iterations = 4096): string {
    const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
    const clientKey = createHmac('sha256', salted).update('Client Key').digest();
    const storedKey = createHash('sha256').update(clientKey).digest('base64');
    const serverKey = createHmac('sha256', salted).update('Server Key').digest('base64');
    return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey}:${serverKey}`;
}
