// The ledger of what a run makes outside itself -- its projects, its people at the issuer, its keychain, its folder --, each written in the
// report's folder before it is made, under the name it is found again by, and struck once it is gone: no secret in it. And the one clean-up
// of it, the run's at its end and one of its own after a run that was killed (tools/rehearse --clean-up): each thing removed on its own,
// tried again a few times, and read back; one that stays stops no other, and is named with how to remove it. A person's sessions, whichever
// door opened them and whoever holds their bearers, end together by a sign-in of hers that closes them, before she is removed: until it
// came she stays, at the issuer and in the ledger, for the next clean-up to sign in, as no one else could end them.

import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { KEYCHAIN_SERVICE, sessionAccount } from '../../apps/cli/src/store.ts';
import { check, type Check } from './checks.ts';
import { asJson, listOf } from './contracts.ts';
import type { CliDoor, CliRun, Installed } from './doors.ts';
import type { Person } from './issuer.ts';

/** What a run makes outside itself, by what it is found again with. */
export type Entry =
    /** A project of the owner's: its name and the key it was created under, which gives it again; its id once known. */
    | { readonly kind: 'project'; readonly name: string; readonly key: string; readonly id?: string }
    /** A person at the issuer, by her name there, and the file that signs her in. */
    | { readonly kind: 'person'; readonly name: string; readonly label: string; readonly file: string }
    /** A keychain of the run's own, by its file, and the profile whose session is kept there: in the system's own, where it makes none. */
    | { readonly kind: 'keychain'; readonly name: string; readonly profile: string }
    | { readonly kind: 'folder'; readonly name: string };
export type Kind = Entry['kind'];

/** The name a run's folder begins with, below the system's temporary one: a clean-up removes no other. */
export const WORK_PREFIX = 'gb-rehearsal-';

const FORMAT = 'gb-rehearsal-ledger/1';

export class Ledger {
    readonly #path: string;
    #entries: readonly Entry[];
    readonly run: string;

    private constructor(path: string, run: string, entries: readonly Entry[]) { [this.#path, this.run, this.#entries] = [path, run, entries]; }

    static begun(path: string, run: string): Ledger {
        const ledger = new Ledger(path, run, []);
        ledger.#keep([]);
        return ledger;
    }

    /** The ledger a run left at `path`. */
    static read(path: string): Ledger {
        const held = asJson(JSON.parse(readFileSync(path, 'utf8')));
        if (held.format !== FORMAT || typeof held.run !== 'string' || !Array.isArray(held.left)) throw new Error(`${path} is no ledger of a rehearsal's`);
        return new Ledger(path, held.run, held.left as readonly Entry[]);
    }

    /** `entries` written, then held: what the file did not take, the ledger does not hold. */
    #keep(entries: readonly Entry[]): void {
        writeFileSync(`${this.#path}.next`, `${JSON.stringify({ format: FORMAT, run: this.run, left: entries }, null, 2)}\n`, { mode: 0o600 });
        renameSync(`${this.#path}.next`, this.#path);
        this.#entries = entries;
    }

    /** What is not known to be gone, in the order it was made. */
    get left(): readonly Entry[] { return this.#entries; }

    of<K extends Kind>(kind: K): ReadonlyArray<Extract<Entry, { kind: K }>> { return this.#entries.filter((e): e is Extract<Entry, { kind: K }> => e.kind === kind); }

    /** `entry` written, in place of one of its kind and name: before it is made, and again once more of it is known. */
    put(entry: Entry): void {
        const at = this.#entries.findIndex((e) => e.kind === entry.kind && e.name === entry.name);
        this.#keep(at < 0 ? [...this.#entries, entry] : this.#entries.with(at, entry));
    }

    gone(kind: Kind, name: string): void { this.#keep(this.#entries.filter((e) => e.kind !== kind || e.name !== name)); }
}

/** How a person removes by hand what a clean-up could not. */
function byHand(entry: Entry): string {
    if (entry.kind === 'project') return `delete the project ${entry.id ?? `named ${entry.name}`} as its owner`;
    if (entry.kind === 'person') return `sign in as ${entry.name} with gb auth login --close-compromise, which ends every session of hers, then remove that user at the issuer`;
    if (entry.kind === 'folder') return `remove the folder ${entry.name}, which holds credentials`;
    return `security delete-keychain ${entry.name}; where there is no such file, remove the item of the service ${KEYCHAIN_SERVICE} and the account ${sessionAccount(entry.profile)} from the system's keychain`;
}

/** What a clean-up acts with: the run's doors, or those of one of its own, and the folder its files are written in. */
export type Cleaning = { readonly ledger: Ledger; readonly installed: Installed; readonly cli: CliDoor; readonly folder: string };

/** How often a removal is tried, and the wait before each next try: an installation that comes back within a minute is cleaned up whole. */
export const TRIES = 4;
const BETWEEN_MS = 15_000;

/** The most one command of the clean-up's takes: a sign-in and its answer, each far inside its own bound on an installation that answers. */
const REMOVAL_MS = 120_000;

const codeOf = (run: CliRun): string => String(asJson(run.json).code ?? `exit ${run.status}`);

/** Everything the ledger holds removed, each on its own: a check each, and what stays with how to remove it. */
export async function cleanUp({ ledger, installed, cli, folder }: Cleaning): Promise<{ readonly checks: readonly Check[]; readonly left: readonly string[] }> {
    const checks: Check[] = [];
    const wait = { ms: REMOVAL_MS };

    /** One removal tried until `remove` answers null, what it met otherwise. */
    const tried = async (what: string, remove: () => Promise<string | null>): Promise<boolean> => {
        let met: string | null = null;
        for (let tries = 1; tries <= TRIES; tries += 1) {
            met = await remove().catch((e: Error) => e.message);
            if (met === null) break;
            if (tries < TRIES) await installed.clock.sleep(BETWEEN_MS);
        }
        checks.push(check(what, { done: met === null }, met ?? ''));
        return met === null;
    };

    const people = new Map<string, Person>();
    /** A person as she signs in: by her file, or, where it went with the run's folder, under a new password. */
    const person = async (entry: Extract<Entry, { kind: 'person' }>): Promise<Person> => {
        const held = people.get(entry.name) ?? (existsSync(entry.file) ? { label: entry.label, username: entry.name, subject: '', file: entry.file }
            : await installed.issuer.renewed(entry.label, entry.name, join(folder, `${entry.label}.person.json`)));
        people.set(entry.name, held);
        return held;
    };

    for (const entry of ledger.of('project')) {
        const gone = await tried(`the project ${entry.name}, deleted by its owner`, async () => {
            const owner = ledger.of('person').find((e) => e.label === 'owner');
            if (owner === undefined) return 'its owner is no more at the issuer';
            const as = { as: await person(owner), ...wait };
            // A creation whose answer was lost is answered again under its key: the same project.
            const id = entry.id ?? asJson((await cli.gb(['--admin', '--no-keep', 'projects', 'create', entry.name, '--idempotency-key', entry.key], as)).json).projectId;
            if (typeof id !== 'string') return 'its id could not be read again';
            const deleted = await cli.gb(['--admin', '--no-keep', 'projects', 'delete', '--project-id', id], as);
            if (deleted.status !== 0 && codeOf(deleted) !== 'project_not_found') return codeOf(deleted);
            const listed = await cli.gb(['--admin', '--no-keep', 'projects', 'list'], as);
            if (listed.status !== 0) return codeOf(listed);
            return listOf(asJson(listed.json).data).some((p) => p.projectId === id) ? 'it is still listed' : null;
        });
        if (gone) ledger.gone('project', entry.name);
    }
    for (const entry of ledger.of('person')) {
        if ((await installed.issuer.found(entry.name).catch(() => 'unknown')) === null) {
            ledger.gone('person', entry.name);
            continue;
        }
        const closing = join(folder, `${entry.label}.closing.session`);
        const ended = await tried(`every session of the ${entry.label}'s, ended by a sign-in that closes them, and that one by its logout`, async () => {
            rmSync(closing, { force: true });
            const closed = await cli.gb(['auth', 'login', '--close-compromise', '--out', closing], { as: await person(entry), ...wait });
            if (closed.status !== 0) return codeOf(closed);
            const out = await cli.gb(['auth', 'logout'], { credentials: closing, ...wait });
            if (out.status !== 0) return codeOf(out);
            return asJson(closed.json).closure === 'complete' ? null : `the closure is ${String(asJson(closed.json).closure)}`;
        });
        // Only she can do what is left. Whether she ever signed in, no ledger tells: an answer lost may have opened her a session.
        const due = entry.label === 'owner' && ledger.of('project').length > 0 ? 'a project of hers stands' : ended ? null : 'a session of hers may be open';
        if (due !== null) {
            checks.push(check(`the ${entry.label}, kept at the issuer while ${due}`, { done: false }, entry.name));
            continue;
        }
        const gone = await tried(`the ${entry.label}, removed at the issuer`, async () => {
            await installed.issuer.remove(entry.name);
            return (await installed.issuer.found(entry.name)) === null ? null : 'she is still there';
        });
        if (gone) ledger.gone('person', entry.name);
    }
    for (const { name, profile } of ledger.of('keychain')) {
        const gone = await tried("the run's keychain, deleted", async () => {
            if (existsSync(name)) return (await installed.keychain.gone(name, wait)) ? null : 'it is still there';
            // The system's own is the runner's: what the run left in it is read, and named while it is there, for its owner to remove.
            return (await installed.keychain.session(null, profile)) !== null ? "the system's own still keeps the session" : null;
        });
        if (gone) ledger.gone('keychain', name);
    }
    checks.push(...foldersGone(ledger));
    return { checks, left: leftOf(ledger) };
}

/** What a ledger still holds, each with how to remove it, in the order it can be: a project while its owner is there to delete it. */
export const leftOf = (ledger: Ledger): readonly string[] =>
    (['project', 'person', 'keychain', 'folder'] as const).flatMap((kind): readonly Entry[] => ledger.of(kind)).map((entry) => `${entry.kind} ${entry.name}: ${byHand(entry)}`);

/** The run's folders, which hold its people's sessions and its keys, removed: the last of a clean-up, and all of it where no door opened. */
export function foldersGone(ledger: Ledger): readonly Check[] {
    const removed = (path: string): string | null => {
        if (!basename(path).startsWith(WORK_PREFIX)) return 'it is no folder of a run';
        try {
            rmSync(path, { recursive: true, force: true, maxRetries: TRIES });
            ledger.gone('folder', path);
            return null;
        } catch (e) {
            return String((e as NodeJS.ErrnoException).code);
        }
    };
    return ledger.of('folder').map(({ name }) => {
        const met = removed(name);
        return check("the run's folder, removed", { done: met === null }, met ?? '');
    });
}
