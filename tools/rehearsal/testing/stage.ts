// The journey's steps run on the installation in memory (world.ts), each from where the one before it ended: a snapshot holds all a step
// finds -- the installation's state, the run's folder, what the steps made --, so that one step is run again from it as often as a lesson
// asks, alone, on the same paths, and with a fault or with none.

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { mintTestAnchor } from '../../../packages/anchor/src/testing/testAnchor.ts';
import type { Check } from '../checks.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { Halt } from '../counting.ts';
import { LEDGER_FILE, type RehearsalSettings } from '../environment.ts';
import { Ledger } from '../ledger.ts';
import { Rehearsal, nothingMade, type Made, type Step } from '../rehearsal.ts';
import type { Faulty } from './fault.ts';
import { Repeats } from './repeats.ts';
import { CORE, EDGE, ISSUER, nothingInstalled, type State } from './state.ts';
import { World, type Heard } from './world.ts';

/** The run every lesson is of: its people's and its projects' names hold it. */
const RUN = 'in-memory';

type Kept = { readonly path: string; readonly mode: number; /** Its bytes, or null for a folder. */ readonly held: Buffer | null };

/** What a step finds: the installation, the run's files and what the steps before it made. */
export type Snapshot = { readonly state: State; readonly files: readonly Kept[]; readonly made: Made };

/** What a step came to: its checks, why it stopped where it did, each answer it was given, and what the step after it finds. */
export type Played = { readonly checks: readonly Check[]; readonly stopped: string | null; readonly heard: readonly Heard[]; readonly after: Snapshot };

/** A step run alone with nothing wrong, and what it was run from. */
export type Walked = { readonly from: Snapshot; readonly healthy: Played };

/** What a ledger a step left holds, as it was written. */
export const leftIn = ({ files }: Snapshot): readonly Json[] => listOf(asJson(JSON.parse(String(files.find(({ path }) => basename(path) === LEDGER_FILE)?.held))).left);

/** What is made plain, copied; its credentials, whose client keys are no plain data and which nothing changes, shared. */
const copyOf = ({ credentials, ...made }: Made): Made => ({ ...structuredClone(made), credentials: { ...credentials } });

/** A folder the steps of one lesson run in, one after another, and the settings of the installation in memory. */
export class Stage {
    readonly folder: string;
    readonly settings: RehearsalSettings;
    readonly #repeats = new Repeats();

    constructor() {
        this.folder = realpathSync(mkdtempSync(join(tmpdir(), 'rehearsal-journey-')));
        const { spec: anchor } = mintTestAnchor();
        const anchorFile = join(this.folder, 'anchor.json');
        writeFileSync(anchorFile, JSON.stringify(anchor));
        this.settings = {
            core: CORE, edge: EDGE, environment: 'dev', anchorFile, anchor, caFile: null, hosts: new Map(), issuer: ISSUER, appClient: 'genesysbrain-cli', issuerClient: 'rehearsal', issuerSecretFile: '', mcpClient: 'https://host.example.invalid/client.json',
            counter: 'http://127.0.0.1:1', caps: { model: 120, vectors: 80 }, python: '', out: join(this.folder, 'out'), audit: '',
        };
    }
    close(): void {
        this.#repeats.end();
        rmSync(this.folder, { recursive: true, force: true });
    }

    get #run(): string { return join(this.folder, 'run'); }

    #files(): readonly Kept[] {
        return readdirSync(this.#run, { recursive: true, withFileTypes: true }).map((entry) => {
            const path = join(entry.parentPath, entry.name);
            return { path, mode: statSync(path).mode & 0o777, held: entry.isDirectory() ? null : readFileSync(path) };
        });
    }

    /** What the first step finds: no one met yet, nothing made. */
    begun(): Snapshot {
        rmSync(this.#run, { recursive: true, force: true });
        mkdirSync(this.#run, { mode: 0o700 });
        Ledger.begun(join(this.#run, LEDGER_FILE), RUN);
        return { state: nothingInstalled(), files: this.#files(), made: nothingMade() };
    }

    /** Each of `steps`, in their order, run alone with nothing wrong from where the one before it ended. */
    async walked(steps: readonly Step[]): Promise<readonly Walked[]> {
        const walked: Walked[] = [];
        for (const step of steps) {
            const from = walked.at(-1)?.healthy.after ?? this.begun();
            walked.push({ from, healthy: await this.played(step, from) });
        }
        return walked;
    }

    /** `step` run on its own from `from`, one of its answers wrong where `fault` says so: no step is run after it then, and of its files its ledger alone is read. */
    async played(step: Step, from: Snapshot, fault: Faulty | null = null): Promise<Played> {
        this.#repeats.begin();
        rmSync(this.#run, { recursive: true, force: true });
        mkdirSync(this.#run, { mode: 0o700 });
        for (const { path, mode, held } of from.files) {
            if (held === null) mkdirSync(path, { mode });
            else writeFileSync(path, held, { mode });
        }
        const made = copyOf(from.made);
        const world = new World(structuredClone(from.state), fault);
        const r = new Rehearsal({ settings: this.settings, installed: world, halt: new Halt(), ledger: Ledger.read(join(this.#run, LEDGER_FILE)), work: this.#run, run: RUN, browser: 'none' }, made);
        const checks: Check[] = [];
        const stopped = await step.run(r, checks).then(() => null, (error: unknown) => (error instanceof Error ? error.message : String(error)));
        await r.closed();
        return { checks, stopped, heard: world.heard, after: { state: world.state, files: this.#files().filter(({ path }) => fault === null || basename(path) === LEDGER_FILE), made } };
    }
}
