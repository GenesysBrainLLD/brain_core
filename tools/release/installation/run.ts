// `./tools/installation <command>`: what an installation holds, written and read back (program.ts), on the installation its environment names
// (settings.ts), whoever's clients it is told; and the two queries that an operator's psql is given (tables.ts, large.ts). 0 where nothing
// differs, 1 where something does or a step failed, 2 on a command or settings it cannot use. It says each step as it ends and each
// difference by its operation and its place; and what stopped it, never in words that may quote a credential (saidOf, clients.ts).

import { invokedAsScript } from '../../script.ts';
import { Halt } from '../../rehearsal/counting.ts';
import { preloadOf } from '../../rehearsal/hosts.ts';
import { installationOf } from '../../rehearsal/installed.ts';
import type { RehearsalSettings } from '../../rehearsal/environment.ts';
import { Clients, saidOf } from './clients.ts';
import { Kept } from './kept.ts';
import { largeQuery } from './large.ts';
import { Askers } from './people.ts';
import { later, read, write } from './program.ts';
import { InstallationSettingsRefused, installationSettingsOf } from './settings.ts';
import { tablesQuery } from './tables.ts';

const USAGE = `usage: ./tools/installation <command>
  write                          fills the installation and keeps what every reading of it answers
  read [--state <n>] [--restored] asks every reading of the newest state again, or of the n-th, and says each difference; --restored for
                                 an installation put back from a copy, read as the state of the copy's day: a follower's cursor of before
                                 it is refused, and that state is the newest again once nothing differs
  add                            reads, then writes a little beside the rest, and says what moved of what was there: nothing should, and what
                                 it reads as then is kept
  take                           reads, then deletes a document, erases a person and revokes a key, and says what still holds any of the
                                 three, and what else moved: nothing should, and what it reads as then is kept
  ask                            reads, then asks for a document and a deletion and leaves them under way: the next command waits for the
                                 document; the deletion's end is in what the query of \`tables\` answers
  tables                         writes a query for the operator's psql: each table's rows and their digest, one left empty that should hold
                                 a row, and how much is under way
  large                          writes another, typed once, after \`write\`: it makes a Space of a customer's size, invented, in a project apart
                                 that no reading asks for, and says what it comes to`;

const COMMANDS = ['write', 'read', 'add', 'take', 'ask', 'tables', 'large'] as const;
type Command = typeof COMMANDS[number];

/** The command a line asks, and its options, or null for none it takes. */
export function lineOf(argv: readonly string[]): { readonly command: Command; readonly state?: number; readonly restored: boolean } | null {
    const [command, ...rest] = argv;
    if (!(COMMANDS as readonly unknown[]).includes(command)) return null;
    let [state, restored]: [number | undefined, boolean] = [undefined, false];
    for (let i = 0; i < rest.length; i += 1) {
        if (command !== 'read') return null;
        if (rest[i] === '--restored') restored = true;
        else if (rest[i] === '--state' && /^[1-9]\d*$/.test(String(rest[i + 1]))) state = Number(rest[(i += 1)]);
        else return null;
    }
    return { command: command as Command, restored, ...(state === undefined ? {} : { state }) };
}

/** The program run on `argv`, its settings `env`'s: its exit status. */
export async function run(argv: readonly string[], env: NodeJS.ProcessEnv, say: (line: string) => void): Promise<number> {
    const line = lineOf(argv);
    if (line === null) { say(USAGE); return 2; }
    if (line.command === 'tables') { say(tablesQuery()); return 0; }
    if (line.command === 'large') { say(largeQuery()); return 0; }
    let settings;
    try {
        settings = installationSettingsOf(env, line.command === 'write');
    } catch (error) {
        if (!(error instanceof InstallationSettingsRefused)) throw error;
        for (const problem of error.problems) say(problem);
        return 2;
    }
    const { core, edge, environment, anchor, anchorFile, issuer, appClient, caFile, hosts, mcpClient } = settings;
    try {
        const installed = await installationOf(settings as unknown as RehearsalSettings, new Halt());
        const kept = line.command === 'write' ? Kept.made(settings.kept) : new Kept(settings.kept);
        const clients = await Clients.of(settings.clients, { core, environment, anchor, anchorFile, issuer, appClient }, kept.home, {
            PATH: env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', ...(caFile === null ? {} : { NODE_EXTRA_CA_CERTS: caFile }), ...preloadOf(hosts),
        });
        const askers = new Askers(clients, kept, installed, { core, edge, mcpClient });
        say(`${line.command}: the clients of ${clients.named}`);
        if (line.command === 'write') {
            await write(askers, kept, core, mcpClient, say);
            return 0;
        }
        if (line.command === 'read') return (await read(askers, kept, line, mcpClient, say)) === 0 ? 0 : 1;
        return (await later(line.command, askers, kept, mcpClient, say))?.wrong === 0 ? 0 : 1;
    } catch (error) {
        say(`stopped: ${saidOf(error)}`);
        return 1;
    }
}

if (invokedAsScript(import.meta.filename)) process.exitCode = await run(process.argv.slice(2), process.env, (line) => process.stdout.write(`${line}\n`));
