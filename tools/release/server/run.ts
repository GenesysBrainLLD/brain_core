// `./tools/server-check <command>`: what the check of a release on a server needs beside the guide (docs/architecture/releases.md, "The check
// of an upgrade on a server"), from an empty folder to its end: 0 where the command did what it says, 1 where it stopped, 2 on a line it
// does not take. Each says as it ends what comes next, and where it stops, why and what to do then; none prints a secret.

import { Resolver } from 'node:dns/promises';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { applyPeopleClient } from '../../idp/keycloak.ts';
import { invokedAsScript } from '../../script.ts';
import { Stopped } from './cluster.ts';
import { make } from './make.ts';
import { ADMINISTRATOR, ID, NAMES, REALM, REHEARSAL_CLIENT, partsOf } from './names.ts';
import { ASKED, askedOnce, ends, outage } from './outside.ts';
import { away, up, type Host } from './up.ts';

const USAGE = `usage: ./tools/server-check <command>
  make <folder>     the check's own files, in <folder>/server: its authority and certificates, its manifests, its settings; <folder>, on the
                    host of the cluster, is the check's alone, and holds nothing yet but the releases' clones
  up <folder>       applies them: the stand-in for the models and the issuer on the cluster, their names in its DNS and in the host's
                    /etc/hosts, the installation's two in that file
  client <folder>   the rehearsal's client, in the realm that the guide's own command made
  outage <folder>   how long the installation does not answer, asked from the host until Ctrl-C: beside an upgrade, in a shell of its own
  ends <pod>        when each container of a pod of the installation's ends once the pod is asked to: beside an upgrade too
  away <folder>     takes the installation under check and all that \`up\` brought off the cluster and the host, and nothing else; the folder
                    itself is removed by the command it ends with. Where the folder is gone, the check's id is given in its place
The order, and what is done between them: docs/architecture/releases.md, "The check of an upgrade on a server"`;

/** The host this runs on, asked as any program of it would. */
export const HOST: Host = {
    async get(url) {
        const answer = await fetch(url, { signal: AbortSignal.timeout(5000) });
        return { status: answer.status, body: await answer.json().catch(() => null) as unknown };
    },
    ask: (url) => askedOnce(url),
    async resolve(server, name) {
        const asking = new Resolver({ timeout: 2000, tries: 1 });
        asking.setServers([server]);
        return asking.resolve4(name);
    },
    names: '/etc/hosts',
    async pause(ms, told) { await pause(ms, undefined, { signal: told }).catch(() => {}); },
};

/** The rehearsal's client in the realm, made or held to what the guide asks of it (deploy/README.md, section 8). */
async function client(folder: string, say: (line: string) => void): Promise<void> {
    const { administrator, rehearsalSecret } = partsOf(folder);
    try {
        const [adminPassword, secret] = [administrator, rehearsalSecret].map((path) => readFileSync(path, 'utf8').trim()) as [string, string];
        const applied = await applyPeopleClient({ url: `https://${NAMES.issuer}`, realm: REALM, adminUsername: ADMINISTRATOR, adminPassword }, REHEARSAL_CLIENT, 'GenesysBrain rehearsal', secret);
        for (const { part, action } of applied) say(`${action.padEnd(8)}${part}`);
    } catch (error) {
        throw new Stopped(`the rehearsal's client: ${(error as Error).message}`, 'see that ./tools/server-check up ended, and that the guide\'s command for Keycloak, typed in this clone, made the realm (deploy/README.md, section 1, "Keycloak, as code"); then run this again');
    }
    say('what the check needs is there; next: its first turn, from section 5 of the guide (docs/architecture/releases.md, "In order")');
}

/** Watched until the first signal, which ends the watch and lets it say its sums. */
async function outageUntilTold(folder: string, host: Host, say: (line: string) => void): Promise<void> {
    if (!existsSync(partsOf(folder).authority)) throw new Stopped(`${partsOf(folder).authority} is not there, and no name of the check is trusted without it`, 'name the folder that `make` was given');
    const told = new AbortController();
    process.once('SIGINT', () => told.abort());
    await outage({ asked: ASKED, ask: host.ask, now: Date.now, over: told.signal, pause: (ms) => host.pause(ms, told.signal) }, say);
}

/** The person's folder, its absolute path: one that stands as it is in a line of a shell's, since the commands print such lines and `program.env` is one. */
function folderOf(given: string): string {
    const folder = resolve(given);
    if (!/^[\w./-]+$/.test(folder)) throw new Stopped(`${folder}: letters, digits, ".", "_" and "-" alone are taken in the path of the check's folder`, 'name another');
    return folder;
}

/** The program run on `argv`: its exit status. */
export async function run(argv: readonly string[], say: (line: string) => void, host: Host = HOST): Promise<number> {
    const [command = '', given = '', ...rest] = argv;
    const commands: Readonly<Record<string, () => void | Promise<void>>> = {
        make: () => make(folderOf(given), say), up: () => up(folderOf(given), host, say), client: () => client(folderOf(given), say),
        outage: () => outageUntilTold(folderOf(given), host, say), ends: () => ends(given, say), away: () => away(ID.test(given) ? given : folderOf(given), host, say),
    };
    if (!Object.hasOwn(commands, command) || given === '' || rest.length > 0) { say(USAGE); return 2; }
    try {
        await commands[command]!();
        return 0;
    } catch (error) {
        if (!(error instanceof Stopped)) throw error;
        say(`stopped: ${error.message}`);
        say(`what to do: ${error.next}`);
        return 1;
    }
}

if (invokedAsScript(import.meta.filename)) process.exitCode = await run(process.argv.slice(2), (line) => { process.stdout.write(`${line}\n`); });
