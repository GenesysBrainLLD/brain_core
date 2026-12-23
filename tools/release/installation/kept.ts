// What the program keeps of an installation it wrote in, in a folder of its user's alone (0700, each file 0600): a state after each command
// that wrote -- what it made and what every reading answered then, numbered, each beside the one before, so that an installation put back to
// an earlier day is read against that day's --; and what a client keeps by itself whatever becomes of the server: the keys, the people's
// sign-ins, a session for each state, the MCP host's grant and the CLI's home. The secrets are in these files and in no state.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Json } from '../../rehearsal/contracts.ts';
import type { Held } from './clients.ts';
import type { Reading } from './readings.ts';

/** What the program made: when it began to, ids by their names, and what is still under way, asked and not waited for. */
export type Made = { readonly began: string; readonly ids: Record<string, string>; readonly people: Record<string, string>; readonly asked: Record<string, Json>; underWay: Json[] };

/** An installation as one command left it: which command, on which place, what it had made by then, each reading's answer, and the audit's lines that asking them all once leaves. */
export type State = { readonly command: string; readonly core: string; readonly at: string; readonly made: Made; readonly readings: readonly Reading[]; readonly leaves: number };

/** A session, and the instant its hour ends. */
export type Session = Held & { readonly until: number };

const STATE = /^state-(\d+)\.json$/;

export class Kept {
    readonly folder: string;
    constructor(folder: string) { this.folder = folder; }

    /** A folder of a new writing's, which must not be there. */
    static made(folder: string): Kept {
        if (existsSync(folder)) throw new Error('the folder is there already: a writing keeps what it writes in one of its own');
        for (const path of [folder, join(folder, 'keys'), join(folder, 'people'), join(folder, 'home')]) mkdirSync(path, { recursive: path === folder, mode: 0o700 });
        return new Kept(folder);
    }

    get home(): string { return join(this.folder, 'home'); }
    keyFile(name: string): string { return join(this.folder, 'keys', `${name}.key`); }
    personFile(label: string): string { return join(this.folder, 'people', `${label}.json`); }

    /** A file written whole or not at all: a grant half written would lose the sign-in it renews. */
    #write(name: string, text: string): void {
        const path = join(this.folder, name);
        writeFileSync(`${path}.part`, text, { mode: 0o600 });
        renameSync(`${path}.part`, path);
    }
    /** A file of the program's own, read back: one that is no JSON is said by its name, never by the parser's words, which quote a piece of it. */
    #read<T>(name: string): T {
        const text = readFileSync(join(this.folder, name), 'utf8');
        try {
            return JSON.parse(text) as T;
        } catch {
            throw new Error(`${name}, of the folder the program keeps, is no JSON: it is not read`);
        }
    }

    /** The numbers of the states kept, in their order. */
    get states(): readonly number[] {
        return readdirSync(this.folder).flatMap((name) => { const n = STATE.exec(name)?.[1]; return n === undefined ? [] : [Number(n)]; }).sort((a, b) => a - b);
    }
    state(n: number): State { return this.#read(`state-${n}.json`); }
    /** A state after the newest one: its number. */
    add(state: State): number {
        const n = (this.states.at(-1) ?? 0) + 1;
        this.#write(`state-${n}.json`, `${JSON.stringify(state, null, 1)}\n`);
        return n;
    }

    /** What a state's command left under way after its readings, written with it: the one thing a state is given once it is kept. */
    owes(n: number, underWay: Json[]): void {
        const state = this.state(n);
        this.#write(`state-${n}.json`, `${JSON.stringify({ ...state, made: { ...state.made, underWay } }, null, 1)}\n`);
    }

    /** An API key as the CLI's credentials file holds one, which its commands read too. */
    keepKey(name: string, { bearer, clientKey }: Held): void { this.#write(join('keys', `${name}.key`), `GB_API_KEY=${bearer}\nGB_CLIENT_KEY=${clientKey}\n`); }
    key(name: string): Held {
        const held = Object.fromEntries([...readFileSync(this.keyFile(name), 'utf8').matchAll(/^([A-Z_]+)=(\S*)$/gm)].map(([, member, value]) => [member, value]));
        return { kind: 'apiKey', bearer: String(held.GB_API_KEY), clientKey: String(held.GB_CLIENT_KEY) };
    }

    /** The session a state was read by, as a program keeps one between its runs, and when its hour ends. */
    keepSession(n: number, session: Session): void { this.#write(`session-${n}.json`, JSON.stringify(session)); }
    session(n: number): Session { return this.#read(`session-${n}.json`); }

    keepGrant(grant: unknown): void { this.#write('host.json', JSON.stringify(grant)); }
    grant<T>(): T { return this.#read('host.json'); }
}
