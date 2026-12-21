// The operator's bar: `bar-subject`, a command of the deploy's operator, outside the surface and outside `gb`, which has no operator's
// session, run with the operator's own database credentials (DATABASE_URL). It keeps "disabled at the provider" from meaning "still
// holding keys here": a key lives to its end, 90 days by default and a year at most, and nothing asks the provider at a request.
// Whoever handles a person's exit, or a compromised account, bars the subject here in the same gesture.
// WHAT IT WRITES: the subject's bar (session/subjectSessions.ts, barSubject), behind its exclusive lock -- the barrier, every session
// and every API key of the subject revoked, each project's audit line naming the operator, every refresh family of an MCP host closed.
// HOW IT KNOWS IT HELD: after the commit it reads that account again in one statement (delegation.ts, readBarAccount), an edge
// credential live where its mother or its family holds it (edgeCredential.ts), never by its row, which a child minted with no lock
// while the bar ran keeps; prints it, one line of JSON; exits 0 only with exactly BAR_HOLDS, 1 otherwise, 2 for a call it cannot run.
//   ./tools/bar-subject <subject> --operator <name>      (tools/operator/barSubject.ts, the command's own module)

import type { SessionTerminator } from '../../../../packages/auth-server/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { readBarAccount, type BarAccount } from '../repositories/delegation.ts';
import type { SessionStore } from '../session/ports.ts';
import { storableSubject } from '../session/sessions.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';

/** The command's name, as the operator runs it. */
export const BAR_COMMAND = 'bar-subject';

/** What a bar must leave for its subject, read again after its commit: the barrier, and nothing live or open. */
export const BAR_HOLDS: BarAccount = Object.freeze({ barriers: 1, liveSessions: 0, keysNotRevoked: 0, familiesOpen: 0 });

/** What the command did and found, its one line. */
export type BarReport = {
    readonly command: typeof BAR_COMMAND;
    readonly operator: string;
    readonly at: string;
    readonly sessionsRevoked: number;
    readonly account: BarAccount;
    readonly holds: boolean;
};

/** The bar asks no provider: a barrier refuses every mint whatever the provider holds (subjectSessions.ts). */
const NO_PROVIDER: SessionTerminator = Object.freeze({
    endSessions: async () => { throw new Error('the operator\'s bar asks no identity provider'); },
});

/**
 * Bars `subject` as `operator`, then reads again what the bar left: the report, and whether it held. `store` is the session layer's
 * store on `db` unless a suite hands another, the control of the verification.
 */
export async function barAndVerify(db: Executor, subject: string, operator: string, now: () => number = Date.now, store: Pick<SessionStore, 'forSubject' | 'readmit'> = new PostgresSessionStore(db)): Promise<BarReport> {
    if (!storableSubject(subject)) throw new TypeError('a subject no row can hold has nothing to bar');
    if (operator.trim().length === 0) throw new TypeError('the operator who bars is named');
    const subjects = createSubjectSessions({ store, terminator: NO_PROVIDER, now });
    const sessionsRevoked = await subjects.barSubject(subject, { kind: 'system', id: operator });
    const at = now();
    const account = await readBarAccount(db, subject, at);
    const holds = (Object.keys(BAR_HOLDS) as Array<keyof BarAccount>).every((name) => account[name] === BAR_HOLDS[name]);
    return Object.freeze({ command: BAR_COMMAND, operator, at: new Date(at).toISOString(), sessionsRevoked, account, holds });
}

/** The command's arguments: the subject and the operator's name, or why there are none. */
export function barArguments(argv: readonly string[]): { readonly subject: string; readonly operator: string } | { readonly usage: string } {
    const usage = `usage: ${BAR_COMMAND} <subject> --operator <name>`;
    const at = argv.indexOf('--operator');
    const operator = at >= 0 ? argv[at + 1] : undefined;
    const rest = argv.filter((_, i) => i !== at && i !== at + 1);
    if (operator === undefined || operator.startsWith('--') || rest.length !== 1) return { usage };
    return { subject: rest[0] as string, operator };
}
