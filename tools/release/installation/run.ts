// `./tools/installation <command>`: what an installation holds, written and read back (program.ts), on the installation its environment names
// (settings.ts), whoever's clients it is told: 0 where nothing differs, 1 where something does or a step failed, 2 on a command or settings
// it cannot use. It says each step as it ends and each difference by its operation and its place.

import { setTimeout as sleep } from 'node:timers/promises';
import { invokedAsScript } from '../../script.ts';
import { ran } from '../../rehearsal/children.ts';
import { Halt } from '../../rehearsal/counting.ts';
import { PERSON_FILE } from '../../rehearsal/browser.ts';
import { preloadOf } from '../../rehearsal/hosts.ts';
import { installationOf } from '../../rehearsal/installed.ts';
import type { RehearsalSettings } from '../../rehearsal/environment.ts';
import { Clients } from './clients.ts';
import { Kept } from './kept.ts';
import { Askers, type Carried } from './people.ts';
import { later, read, write } from './program.ts';
import { InstallationSettingsRefused, installationSettingsOf } from './settings.ts';
import { tablesQuery } from './tables.ts';

const USAGE = `usage: ./tools/installation <command>
  write                          fills the installation and keeps what every reading of it answers
  read [--state <n>] [--restored] asks every reading of the newest state again, or of the n-th, and says each difference; --restored for
                                 an installation put back from a copy, read as the state of the copy's day: a follower's cursor of before
                                 it is refused, and that state is the newest again once nothing differs
  add                            reads, then writes a little beside the rest, keeps what it reads as then, and says what moved of what was
                                 there: nothing should
  take                           reads, then deletes a document, erases a person and revokes a key, keeps what it reads as then, and says
                                 what still holds any of the three, and what else moved: nothing should
  ask                            reads, then asks for a document and a deletion and leaves them under way: the next command waits for the
                                 document; the deletion's end is in what the query of \`tables\` answers
  tables                         writes a query for the operator's psql: each table's rows and their digest, one left empty that should hold
                                 a row, and how much is under way`;

const COMMANDS = ['write', 'read', 'add', 'take', 'ask', 'tables'] as const;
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
    let settings;
    try {
        settings = installationSettingsOf(env, line.command === 'write');
    } catch (error) {
        if (!(error instanceof InstallationSettingsRefused)) throw error;
        for (const problem of error.problems) say(problem);
        return 2;
    }
    const { core, edge, environment, anchor, anchorFile, issuer, appClient, caFile, hosts, mcpClient, audit } = settings;
    const installed = await installationOf(settings as unknown as RehearsalSettings, new Halt());
    const carried: Carried = {
        https: installed.https, issuer: installed.issuer, clock: { now: Date.now, sleep: async (ms) => { await sleep(ms); } },
        audits: audit === null ? null : async (projectId) => {
            const out = await ran("the operator's reader of the audits", audit, [projectId], { env: process.env, ms: 60_000 });
            if (out.status !== 0) throw new Error(`the operator's reader of the audits ended with ${out.status}`);
            return out.stdout;
        },
    };
    const kept = line.command === 'write' ? Kept.made(settings.kept) : new Kept(settings.kept);
    const clients = await Clients.of(settings.clients, { core, environment, anchor, anchorFile, issuer, appClient }, kept.home, {
        PATH: env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', ...(caFile === null ? {} : { NODE_EXTRA_CA_CERTS: caFile }), ...preloadOf(hosts),
    });
    const askers = new Askers(clients, kept, carried, { core, edge, mcpClient });
    say(`${line.command}: the clients of ${clients.named}`);
    try {
        if (line.command === 'write') {
            await write(askers, kept, core, mcpClient, say);
            return 0;
        }
        if (line.command === 'read') return (await read(askers, kept, line, mcpClient, say)) === 0 ? 0 : 1;
        return (await later(line.command, askers, kept, mcpClient, say))?.wrong === 0 ? 0 : 1;
    } catch (error) {
        say(`stopped: ${(error as Error).message}`);
        return 1;
    }
}

if (invokedAsScript(import.meta.filename)) process.exitCode = await run(process.argv.slice(2), process.env, (line) => process.stdout.write(`${line}\n`));
