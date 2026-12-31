// What a step of the journey acts with -- the run's doors, its people, its ledger, its clock -- and what it leaves for the steps after it:
// every id, tag and document it made, plain, so that a lesson starts any step from where the one before it ended (Made). A wait here ends
// once what it waits for came, at the latest by a bound taken from the product's own, or as soon as the run is halted.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Credential } from '../../packages/sdk/src/index.ts';
import { BRIEF_TIMEOUT_MS } from '../../services/core/src/ingest/document/brief.ts';
import { RECORDS_TIMEOUT_MS } from '../../services/core/src/ingest/document/records.ts';
import { SCHEMA_TIMEOUT_MS } from '../../services/core/src/ingest/document/schemaStep.ts';
import { REDACTED } from '../../packages/gbtag/src/index.ts';
import { check, refusalHolds, type Behind, type Check, type Conditions, type Known, type Ruled } from './checks.ts';
import { asJson, listOf, type Json } from './contracts.ts';
import type { Halt } from './counting.ts';
import { ANSWER_MS, CliDoor, HostedMcpDoor, LocalMcpDoor, PythonDoor, Reached, RestDoor, SdkDoor, credentialOf, type Called, type CliOptions, type CliRun, type HostToken, type Installed } from './doors.ts';
import type { RehearsalSettings } from './environment.ts';
import { preloadOf } from './hosts.ts';
import type { Person } from './issuer.ts';
import type { Ledger } from './ledger.ts';
import { hostRenewed } from './signIns.ts';
import { PROBLEMS } from '../../packages/sdk/src/index.ts';

/** A step of the journey: its name, and what it does, each check it makes written into `checks` as it makes it, so that a stop keeps them. */
export type Step = { readonly name: string; run(r: Rehearsal, checks: Check[]): Promise<void> };

export type Label = 'owner' | 'member' | 'outsider';
export type Language = 'en' | 'de' | 'es';

/** A write of the run's as the installation took it: its document, its version and its job. */
export type Written = { readonly documentId: string; readonly version: number; readonly jobId: string };

/** A page of what the run wrote, as a reading gave it masked: its number, its passages by theirs, its text whole, and what stands behind each of its tags. */
export type Reading = { readonly page: number; readonly passages: ReadonlyArray<{ readonly ordinal: number; readonly text: string }>; readonly text: string; readonly behind: readonly Behind[] };

/**
 * A document the run wrote: its Space, by its name; who wrote it, an app, or a person, herself or through a host; whether it was uploaded
 * or said; the words of its last write, and the version that was given; the document that write took the place of, if it named one, and
 * whether it holds it still, which another writer does by a grant; each reading of it held to those words; and whether it was deleted.
 */
export type Own = {
    readonly space: string; readonly app: string | null; person: Label | null; readonly source: 'document' | 'said'; readonly words: string; readonly version: number;
    readonly replaces: { readonly document: string; holds: boolean } | null; readonly pages: Reading[]; gone: boolean;
};

/** Who wrote something of the run's: one of its apps, by its name; or, where none did, a person, the owner where none is said. */
export type Writer = { readonly app: string | null; readonly person?: Label; readonly source?: 'document' | 'said'; readonly replaces?: string | null };

/** A release the audits say a model was sent: the tags it named, to what destination, on what day. */
export type Released = { readonly destination: string; readonly day: string; readonly tags: readonly string[] };

/** A refusal's kind, as the run brought it about: that the installation refused as it declares, and that what its next step says then held. */
export type Followed = { readonly refused: boolean; readonly followed: boolean };

/** What the steps made so far. */
export type Made = {
    readonly ids: Record<string, string>;
    readonly documents: Partial<Record<Language, Written>>;
    /** Every document the run wrote, by its id: what its Spaces' feeds hold, and nothing else; and what any reply may say of each. */
    readonly own: Record<string, Own>;
    /** The audit lines read so far, whole, and the releases among them: a line of neither is one no reading of the run's explains. */
    readonly audits: Json[];
    readonly releases: Released[];
    /** What no reply may hold any more: each person erased, by the writings of her name and by her identity, which her tag holds. */
    readonly erased: string[];
    /** What closed what, as the histories the run read say: a document and the one whose statement closed a record of it, a space between. */
    readonly closings: string[];
    readonly people: Partial<Record<Label, Person>>;
    /** The sessions and the keys the SDK calls on, by their names. */
    readonly credentials: Record<string, Credential>;
    readonly refusals: Record<string, Followed>;
    readonly versions: Record<string, unknown>;
    host: HostToken | null;
};

export const nothingMade = (): Made => ({ ids: {}, documents: {}, own: {}, audits: [], releases: [], erased: [], closings: [], people: {}, credentials: {}, refusals: {}, versions: {}, host: null });

/** What each tag the run knows stands for: the writings of its own it read it in the place of, the first read first. */
export function tagsOf(made: Pick<Made, 'own'>): Known {
    const known = new Map<string, readonly string[]>();
    for (const { tag, writing } of Object.values(made.own).flatMap((own) => own.pages.flatMap((page) => page.behind))) {
        const held = known.get(tag) ?? [];
        if (tag !== REDACTED && !held.includes(writing)) known.set(tag, [...held, writing]);
    }
    return known;
}

/**
 * The longest the journey waits for what the installation does after its answer. A document's stages: the three calls of its second and
 * third, as long as each may last, twice, for a second attempt; an erasure, whose steps rewrite the documents it touches and wait for what
 * a request read before it to lapse, as long again. A healthy run comes nowhere near either.
 */
export const STAGES_MS = 2 * (BRIEF_TIMEOUT_MS + SCHEMA_TIMEOUT_MS + RECORDS_TIMEOUT_MS);
export const ERASURE_MS = 2 * STAGES_MS;

/** How often a wait asks, where no answer says when to ask again: a second a first time, then as long as the feed's own pause and more. */
const ASK_EVERY_MS = 3_000;

/** The pages a list, the feed or a tool's rows are read through at the most: the run's project holds some tens of anything, a page's fewest one. */
export const PAGES_MOST = 60;

/** A wait that ran out: the one failure a step may take for an answer, every other stopping it. */
export class Waited extends Error {}

/** The line that gives the CLI a profile of the installation, its default or, with its keychain named, one whose session is kept there. */
export const profileOf = (s: Pick<RehearsalSettings, 'core' | 'environment' | 'issuer' | 'appClient' | 'anchorFile'>, name = 'rehearsal', more: readonly string[] = ['--default']): readonly string[] => ['profile', 'add', name, '--endpoint', s.core,
    '--environment', s.environment, '--issuer', s.issuer, '--client-id', s.appClient, '--anchor', s.anchorFile, ...more];

/** Where a Linux system's keychain answers, on the bus of its user's session: the names `secret-tool` finds that bus by, given to the CLI where the run has them. */
export const SESSION_BUS = ['DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR'] as const;

export type RehearsalParts = { readonly settings: RehearsalSettings; readonly installed: Installed; readonly halt: Halt; readonly ledger: Ledger; /** The run's folder. */ readonly work: string; readonly run: string; readonly browser: string };

export class Rehearsal {
    readonly reached = new Reached();
    /** What the replies of the step that runs were held to so far (steps/replies.ts). */
    readonly ruled: Ruled[] = [];
    readonly settings: RehearsalSettings;
    readonly installed: Installed;
    readonly halt: Halt;
    readonly ledger: Ledger;
    readonly work: string;
    readonly run: string;
    readonly made: Made;
    readonly cli: CliDoor;
    readonly sdk: SdkDoor;
    readonly rest: RestDoor;
    #python: PythonDoor | null = null;
    #local: LocalMcpDoor | null = null;
    #hosted: HostedMcpDoor | null = null;

    constructor(parts: RehearsalParts, made: Made = nothingMade()) {
        [this.settings, this.installed, this.halt, this.ledger, this.work, this.run, this.made] = [parts.settings, parts.installed, parts.halt, parts.ledger, parts.work, parts.run, made];
        // The home of the run's commands, where each starts: a folder not there is no start at all.
        const home = this.file('home');
        mkdirSync(home, { recursive: true, mode: 0o700 });
        const env = {
            PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, TZ: 'UTC', LANG: 'C.UTF-8', BROWSER: parts.browser,
            ...Object.fromEntries(SESSION_BUS.flatMap((name) => { const held = process.env[name]; return held === undefined ? [] : [[name, held]]; })),
            ...(parts.settings.caFile === null ? {} : { NODE_EXTRA_CA_CERTS: parts.settings.caFile }),
            // The names given an address, reached there by the CLI, the local MCP and the browser the CLI runs, which inherits its environment.
            ...preloadOf(parts.settings.hosts),
        };
        this.cli = new CliDoor(parts.installed, parts.halt, this.reached, home, env);
        this.sdk = new SdkDoor(parts.installed, parts.halt, this.reached);
        this.rest = new RestDoor(parts.installed, parts.halt, this.reached);
    }

    /** The Python SDK's door, its child started at its first use; and the local MCP's, on the writer's key, in the folder `gb init` made. */
    get python(): PythonDoor { return (this.#python ??= new PythonDoor(this.installed, this.halt, this.reached)); }
    get local(): LocalMcpDoor { return (this.#local ??= new LocalMcpDoor(this.installed, this.halt, this.reached, this.cli.env({ credentials: this.keyFile('writer') }), this.file('local'))); }
    /** The hosted MCP's door, on the grant the owner gave its host. */
    get hosted(): HostedMcpDoor { return (this.#hosted ??= new HostedMcpDoor(this.installed, this.halt, this.reached, () => this.#hostToken())); }

    /** The host's grant, renewed where its bearer would end within the time a call of it may take: one call at a time, for a refresh sent twice closes it. */
    async #hostToken(): Promise<HostToken> {
        const held = this.#of(this.made.host ?? undefined, 'host authorized');
        return held.endsAt - this.installed.clock.now() > ANSWER_MS ? held : (this.made.host = await hostRenewed(this.installed, this.halt, this.settings, held));
    }

    /** The processes a door of the run's started, ended: each on its own. */
    async closed(): Promise<void> { await Promise.allSettled([this.#python?.close(), this.#local?.close()]); }

    #of<T>(held: T | undefined, what: string): T {
        if (held === undefined) throw new Error(`the journey has no ${what} yet: a step before it did not make it`);
        return held;
    }
    need(name: string): string { return this.#of(this.made.ids[name], name); }
    document(language: Language): Written { return this.#of(this.made.documents[language], `document in ${language}`); }
    credential(name: string): Credential { return this.#of(this.made.credentials[name], `credential ${name}`); }
    person(label: Label): Person { return this.#of(this.made.people[label], label); }
    get owner(): Person { return this.person('owner'); }
    get member(): Person { return this.person('member'); }
    get outsider(): Person { return this.person('outsider'); }
    get project(): string { return this.need('project'); }

    /** The tag the run read in the place of `writing`; and what each tag it knows stands for. */
    tagOf(writing: string): string { return this.#of([...this.known].find(([, held]) => held.includes(writing))?.[0], `tag of ${writing}`); }
    get known(): Known { return tagsOf(this.made); }

    /**
     * A write of the run's that the installation took, `accepted` its answer, kept by its document: in which Space, by whom, in what words.
     * Another version takes the place of the one before, whose readings are none of it; a whole one's pages share it.
     */
    wrote(space: string, accepted: Json, { app, person = 'owner', source = 'document', replaces = null }: Writer, words: string): Written {
        const [documentId, version] = [String(accepted.documentId), Number(accepted.version)];
        const by = app === null ? { app, person } : { app: this.need(`app_${app}`), person: null };
        if (this.made.own[documentId]?.version !== version) this.made.own[documentId] = { space, ...by, source, words, version, replaces: replaces === null ? null : { document: replaces, holds: true }, pages: [], gone: false };
        return { documentId, version, jobId: String(accepted.jobId) };
    }
    /** The documents the run wrote in one of its Spaces, by its name. */
    writtenIn(space: string): readonly string[] { return Object.keys(this.made.own).filter((id) => this.made.own[id]?.space === space); }
    /** Those of them that stand, wherever in its project they are. */
    get standing(): ReadonlyArray<readonly [string, Own]> { return Object.entries(this.made.own).filter(([, own]) => !own.gone && own.space !== 'kept'); }

    file(name: string): string { return join(this.work, name); }
    sessionFile(person: Person): string { return this.file(`${person.label}.session`); }
    keyFile(name: string): string { return this.file(`${name}.key`); }

    /** Where a command writes a credential, which it does to a new file alone: one of that name there before is gone. */
    out(path: string): string {
        rmSync(path, { force: true });
        return path;
    }

    /** A text written to a file of the run's, for a command that reads one; and a JSON value. */
    text(name: string, content: string): string {
        const path = this.file(name);
        writeFileSync(path, content, { mode: 0o600 });
        return path;
    }
    json(name: string, value: unknown): string { return this.text(`${name}.json`, JSON.stringify(value)); }

    /**
     * A command of the CLI's in the run's project: under the administrator's session of a person, on a person's data session, and on a key. The
     * run's people share one profile, whose keychain would give the next of them the session kept for the one before (--no-keep).
     */
    admin(person: Person, argv: readonly string[], options: CliOptions = {}): Promise<CliRun> { return this.cli.gb(['--admin', '--no-keep', ...argv, ...this.#scope(argv)], { ...options, as: person }); }
    as(person: Person, argv: readonly string[], options: CliOptions = {}): Promise<CliRun> { return this.cli.gb([...argv, ...this.#scope(argv)], { ...options, credentials: this.sessionFile(person) }); }
    key(name: string, argv: readonly string[], options: CliOptions = {}): Promise<CliRun> { return this.cli.gb([...argv, ...this.#scope(argv)], { ...options, credentials: this.keyFile(name) }); }

    /** The run's project on a command that takes one and names none. */
    #scope(argv: readonly string[]): readonly string[] {
        return argv.includes('--project') || argv.includes('--project-id') || ['auth', 'projects', 'masker', 'describe'].includes(argv[0] as string) ? [] : ['--project', this.project];
    }

    /** A command that must succeed: what it printed, or the step stops, saying which and why. */
    ok(run: CliRun, what: string): Json {
        if (run.status === 0) return asJson(run.json);
        const problem = asJson(run.json);
        throw new Error(`${what}: ${run.command ?? 'gb'} ended with ${run.status}: ${String(problem.code ?? '')} ${String(problem.detail ?? run.stderr.split('\n')[0])}`.trim());
    }

    /** A call that must succeed: what it returned, or the step stops. */
    value(called: Called, what: string): Json {
        if (called.refused !== null) throw new Error(`${what}: refused, ${String(called.refused.code)} ${String(called.refused.detail ?? '')}`.trim());
        return asJson(called.value);
    }

    /**
     * A refusal of the installation's, held as the surface declares its code, and what its next step says, done: both held, the kind is
     * one the run brought about and followed.
     */
    followed(checks: Check[], what: string, problem: Json | null, code: keyof typeof PROBLEMS, next: string, conditions: Conditions, seen: unknown = ''): void {
        const refused = refusalHolds(what, problem, code);
        const after = check(`${what}: its next step, ${next}`, conditions, seen);
        checks.push(refused, after);
        const action = PROBLEMS[code].action;
        if (!(this.made.refusals[action]?.refused === true && this.made.refusals[action]?.followed === true)) this.made.refusals[action] = { refused: refused.ok, followed: after.ok };
    }

    /** The SDK's credential of a key's file, read once. */
    async keyCredential(name: string): Promise<Credential> { return (this.made.credentials[name] ??= await credentialOf(this.keyFile(name))); }

    /** A call of the owner's own data session through the SDK, in the run's project: what it returned, or the step stops. */
    async owned(operation: string, input: Json = {}): Promise<Json> { return this.value(await this.sdk.call(this.credential('owner'), operation, { projectId: this.project, ...input }), operation); }

    /** Polls `probe` until it gives a value, at the latest `ms` on (Waited), saying what it waited for. */
    async until<T>(what: string, probe: () => Promise<T | null>, ms: number): Promise<T> {
        const { clock } = this.installed;
        const end = clock.now() + ms;
        for (;;) {
            this.halt.hold();
            const value = await probe();
            if (value !== null) return value;
            if (clock.now() > end) throw new Waited(`waited ${Math.round(ms / 1000)} s for ${what}`);
            await clock.sleep(ASK_EVERY_MS);
        }
    }

    /** The same wait, its running out an answer: null. */
    async awaited<T>(what: string, probe: () => Promise<T | null>, ms: number): Promise<T | null> {
        return this.until(what, probe, ms).catch((e: unknown) => { if (e instanceof Waited) return null; throw e; });
    }

    /** Every item of a list read a page after another by its nextCursor, each page's cursor another one, and whether the last was reached. */
    async pages(read: (cursor: string | null) => Promise<Json>): Promise<{ readonly items: readonly Json[]; readonly whole: boolean; readonly last: Json }> {
        const items: Json[] = [];
        const seen = new Set<string>();
        let cursor: string | null = null;
        for (let page = 1; page <= PAGES_MOST; page += 1) {
            const answer = await read(cursor);
            items.push(...listOf(answer.data));
            if (typeof answer.nextCursor !== 'string') return { items, whole: answer.nextCursor === null, last: answer };
            if (seen.has(answer.nextCursor)) return { items, whole: false, last: answer };
            seen.add(answer.nextCursor);
            cursor = answer.nextCursor;
        }
        return { items, whole: false, last: {} };
    }

    /** A list of the CLI's, whole: every page of it on `person`'s data session. */
    async listed(person: Person, argv: readonly string[], what: string): Promise<readonly Json[]> {
        const read = await this.pages(async (cursor) => this.ok(await this.as(person, [...argv, ...(cursor === null ? [] : ['--cursor', cursor])]), what));
        if (!read.whole) throw new Error(`${what}: its pages do not end`);
        return read.items;
    }
}
