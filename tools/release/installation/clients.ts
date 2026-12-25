// The clients the program calls an installation with: those of the clone it is told, a release's own or this tree's, as whoever has that
// release calls them -- the TypeScript SDK, its entry imported from the clone, and the CLI, the clone's entry in a process of its own --,
// so that one program asks the same of any server with either release's. A credential is held as the CLI writes one in a file, and becomes
// the clone's own key where it is used.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { OPERATIONS } from '../../../packages/sdk/src/index.ts';
import type * as SdkEntry from '../../../packages/sdk/src/index.ts';
import { ran, type Ran } from '../../rehearsal/children.ts';
import { asJson, type Json } from '../../rehearsal/contracts.ts';
import { profileOf } from '../../rehearsal/rehearsal.ts';

export type Sdk = typeof SdkEntry;

/** A credential as the program holds one: its kind, its bearer and its client key's PKCS#8, as text; a session's use beside them. */
export type Held = { readonly kind: 'apiKey' | 'session'; readonly bearer: string; readonly clientKey: string; readonly use?: 'data' | 'admin' };

/** What a call came to: what it returned, or the problem it was refused with. */
export type Called = { readonly value: unknown; readonly refused: null } | { readonly value: null; readonly refused: Json };

/** Where an installation is, as its clients are told: its core's origin, its environment, its anchor; and what a lesson's clients take beside them. */
export type Place = {
    readonly core: string; readonly environment: 'prod' | 'staging' | 'dev'; readonly anchor: unknown; readonly anchorFile: string; readonly issuer: string; readonly appClient: string;
    readonly over?: { readonly connect: string; readonly now: () => number; readonly retries: number };
};

/** How long one call or one command is waited for: past the longest answer of the core's, 100 s. */
const CALL_MS = 120_000;

export class Clients {
    readonly root: string;
    readonly sdk: Sdk;
    readonly #place: Place;
    readonly #home: string;
    readonly #env: Readonly<Record<string, string>>;
    readonly #clients = new Map<string, InstanceType<Sdk['GenesysBrain']>>();

    private constructor(root: string, sdk: Sdk, place: Place, home: string, env: Readonly<Record<string, string>>) {
        [this.root, this.sdk, this.#place, this.#home, this.#env] = [root, sdk, place, home, env];
    }

    /** The clients of the clone at `root`, its packages installed; its CLI's home the folder `home`, its processes given `env` beside it. */
    static async of(root: string, place: Place, home: string, env: Readonly<Record<string, string>>): Promise<Clients> {
        const sdk = (await import(pathToFileURL(join(root, 'packages/sdk/src/index.ts')).href)) as Sdk;
        return new Clients(root, sdk, place, home, env);
    }

    /** Whose they are, as a line says it: the clone's folder and the release its SDK names, which 1.0.0's does not. */
    get named(): string {
        const release = (this.sdk as Partial<Sdk>).RELEASE;
        return `${this.root}, ${release === undefined ? 'whose clients name no release' : `of release ${release}`}`;
    }

    /** Whether an operation of this tree's is one these clients do not have, their release being the older one. */
    lack(operation: string): boolean {
        return Object.hasOwn(OPERATIONS, operation) && !Object.hasOwn(this.sdk.OPERATIONS, operation);
    }

    async #client(held: Held | null): Promise<InstanceType<Sdk['GenesysBrain']>> {
        const name = held?.bearer ?? '';
        const known = this.#clients.get(name);
        if (known !== undefined) return known;
        const { core, environment, anchor, over } = this.#place;
        const credential = held === null ? null : { kind: held.kind, bearer: held.bearer, clientKey: await this.sdk.importClientKeyPkcs8(held.clientKey), ...(held.use === undefined ? {} : { use: held.use }) };
        const client = new this.sdk.GenesysBrain({ endpoint: core, environment, anchor: anchor as never, credential, ...(over ?? {}) });
        this.#clients.set(name, client);
        return client;
    }

    async #called(operation: string, asked: (signal: AbortSignal) => Promise<unknown>): Promise<Called> {
        try {
            return { value: await asked(AbortSignal.timeout(CALL_MS)), refused: null };
        } catch (error) {
            const problem = (error as { readonly toProblem?: () => Json }).toProblem?.();
            // The class of what failed, never its words: a failure of the network's may quote an address, and one of the program's its inputs.
            if (problem === undefined) throw new Error(`the SDK's ${operation} failed: ${(error as Error).name}`, { cause: error });
            return { value: null, refused: problem };
        }
    }

    /** An operation of the core's, by its name, through the SDK. */
    async call(held: Held | null, operation: string, input: Json): Promise<Called> {
        const client = await this.#client(held);
        return this.#called(operation, (signal) => client.call(operation as never, input as never, { signal }));
    }

    /** A document sent whole, page by page, by the SDK's own helper. */
    async document(held: Held, input: Json): Promise<Called> {
        const client = await this.#client(held);
        return this.#called('ingestDocument', (signal) => client.ingestDocument(input as never, { signal }));
    }

    /** A line of the CLI's, in the program's home, its credential the file named; what it reads on its input, `stdin`. */
    gb(argv: readonly string[], { credentials, stdin = '', env = {} }: { readonly credentials?: string; readonly stdin?: string; readonly env?: Readonly<Record<string, string>> } = {}): Promise<Ran> {
        return ran(`gb ${argv.filter((word) => !word.startsWith('-')).slice(0, 2).join(' ')}`, process.execPath, [join(this.root, 'apps/cli/src/gb.ts'), ...argv], {
            cwd: this.#home, env: { ...this.#env, ...env, HOME: this.#home, TZ: 'UTC', ...(credentials === undefined ? {} : { GB_CREDENTIALS: credentials }) }, stdin, ms: CALL_MS,
        });
    }

    /** The CLI's profile of the installation, its default one, in the program's home: kept there for the commands after it, a later release's too. */
    async profile(): Promise<void> {
        const { over } = this.#place;
        const run = await this.gb(profileOf(this.#place, 'installation', ['--default', ...(over === undefined ? [] : ['--connect', over.connect])]));
        if (run.status !== 0) throw new Error(`gb profile add ended with ${run.status}`);
    }
}

/** What a call returned, which must have been taken, or the program stops by what was asked and the refusal's code and status: never by its words, which may quote what was sent. */
export function taken({ value, refused }: Called, what: string): Json {
    if (refused !== null) throw new Error(`${what}: refused, ${String(refused.code)}, ${String(refused.status)}`);
    return asJson(value);
}

/** What is said of a failure: the words the program gave it; of one of another making -- a parser's, the network's, a key's --, its class alone, since its words may quote what it was given. */
export const saidOf = (error: unknown): string => ((error as Error).name === 'Error' ? (error as Error).message : String((error as Error).name));
