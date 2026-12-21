// An installation in memory, as the run's doors reach one (doors.ts, Installed): every door over one core (core.ts) and one state
// (state.ts), each answer in its door's own form; its clock the state's, moved by its calls and its waits alone, and the work it does
// after an answer done as the clock passes it. Nothing here is a canned answer: what a step holds is a rule the core keeps. What a lesson
// makes it say wrong goes in at one place, as a door is about to say it (says).

import { rmSync, writeFileSync } from 'node:fs';
import { GenesysBrainError, importClientKeyPkcs8, type Credential } from '../../../packages/sdk/src/index.ts';
import type { Ran } from '../children.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { SERVED_CORE, SERVED_EDGE } from '../coverage.ts';
import type { Installed, Lines, SdkClient } from '../doors.ts';
import type { Issuer, Person } from '../issuer.ts';
import { ANSWERED } from './answers.ts';
import { clientOver, errorOf, type Client } from './client.ts';
import { answered, type Presented } from './core.ts';
import { pagesOf } from './edge.ts';
import { ERASURES, attempted } from './erasures.ts';
import { changedBy, isOf, type Faulty } from './fault.ts';
import { gb, keychainAt, mcpServed } from './gb.ts';
import { IDENTITIES, stepped } from './identities.ts';
import { MEMORY, staged } from './memory.ts';
import { PEOPLE, idTokenOf } from './people.ts';
import { RECORDS } from './records.ts';
import { REQUESTS } from './requests.ts';
import { INGRESS } from './sealed.ts';
import { ISSUER, mintedUuid, type Project, type State } from './state.ts';

const TABLES = [PEOPLE, MEMORY, RECORDS, ANSWERED, IDENTITIES, REQUESTS, ERASURES];

/** The work done after an answer, by its name. */
const WORK: Readonly<Record<string, (state: State, project: Project, id: string) => void>> = { 'stage 1': staged(1), 'stage 2': staged(2), 'stage 3': staged(3), 'identity step': stepped, erasure: attempted };

/** How long a call takes the installation, in milliseconds. */
const CALL_MS = 40;

/** What a call came to: what it answered, or the problem it was refused with. */
export type Outcome = { readonly answer: unknown } | { readonly problem: Json };

/** An answer a step was given, by the door and the name it was asked at, which one of that name it was, and what it said. */
export type Heard = { readonly call: string; readonly nth: number; readonly outcome: Outcome };

/** A copy a step may keep and a fault may change: no object of the state's, a secret's wrapper and a served document as they are. */
function copied(value: unknown): unknown {
    if (value === SERVED_CORE || value === SERVED_EDGE) return value;
    if (Array.isArray(value)) return value.map(copied);
    return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([name, held]) => [name, copied(held)])) : value;
}

const camel = (name: string): string => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const snake = (name: string): string => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const renamed = (value: Json, as: (name: string) => string): Json => Object.fromEntries(Object.entries(value).map(([name, held]) => [as(name), held]));

export class World implements Installed {
    readonly state: State;
    readonly #fault: Faulty | null;
    readonly #came = new Map<string, Outcome[]>();
    readonly heard: Heard[] = [];
    readonly issuer: Issuer;

    constructor(state: State, fault: Faulty | null = null) {
        [this.state, this.#fault] = [state, fault];
        this.issuer = this.#issuer();
    }

    /** An operation asked of the core, whichever client asks it. */
    readonly ask = async (presented: Presented | null, operation: string, input: Json): Promise<unknown> => {
        this.passed(CALL_MS);
        return answered(TABLES, this.state, presented, operation, input);
    };

    client(credential: Credential | null): SdkClient {
        const client = this.over(credential);
        return {
            call: (operation, input) => this.told('ts_sdk', operation, () => client.call(operation, input)),
            certificates: () => this.told('ts_sdk', 'getMaskerCertificates', () => client.certificates()),
            ingestDocument: (input) => this.told('ts_sdk', 'ingestDocument', () => client.ingestDocument(input)),
            ingressKey: async () => INGRESS,
        };
    }
    over(credential: Credential | null): Client { return clientOver(this.state, this.ask, credential); }

    /** A call's outcome as its door says it: what it came to, or what a fault makes of it. */
    says(door: string, name: string, outcome: Outcome): Outcome {
        const call = `${door} ${name}`;
        const earlier = this.#came.get(call) ?? [];
        const nth = earlier.length + 1;
        const own: Outcome = 'problem' in outcome ? { problem: copied(outcome.problem) as Json } : { answer: copied(outcome.answer) };
        this.#came.set(call, [...earlier, own]);
        const said = this.#fault !== null && isOf(this.#fault.wrong, call, nth) ? changedBy(this.#fault, own, earlier) : own;
        this.heard.push({ call, nth, outcome: said });
        return said;
    }

    /** A client's call through a door: its answer, or its refusal thrown, as the door says it. */
    async told(door: string, name: string, call: () => Promise<unknown>): Promise<unknown> {
        const said = this.says(door, name, await call().then((answer): Outcome => ({ answer }), (error: unknown): Outcome => {
            if (!(error instanceof GenesysBrainError)) throw error;
            return { problem: error.toProblem() };
        }));
        if ('problem' in said) throw errorOf(said.problem);
        return said.answer;
    }

    /** The clock moved by `ms`, the work due by then done in its order, each at its own time. */
    passed(ms: number): void {
        const until = this.state.now + ms;
        for (;;) {
            const [next] = this.state.due.filter((d) => d.at <= until).sort((a, b) => a.at - b.at);
            if (next === undefined) break;
            this.state.now = Math.max(this.state.now, next.at);
            this.state.due = this.state.due.filter((d) => d !== next);
            const project = this.state.projects.find((p) => p.projectId === next.project);
            if (project !== undefined) WORK[next.work]?.(this.state, project, next.id);
        }
        this.state.now = until;
    }
    /** Every work due done: what a command that waits for a job waits for. */
    rested(): void { this.passed(Math.max(0, ...this.state.due.map((d) => d.at - this.state.now))); }

    readonly clock = { now: (): number => this.state.now, sleep: async (ms: number): Promise<void> => { this.passed(ms); } };

    gb(argv: readonly string[], options: Parameters<Installed['gb']>[1]): Promise<Ran> { return gb(this, argv, options); }
    mcp(options: Parameters<Installed['mcp']>[0]): Lines { return mcpServed(this, options); }
    readonly https: Installed['https'] = async (_what, url, request) => pagesOf(this, new URL(url), request);

    /** The Python SDK's child: a call a line, its inputs in the names that SDK gives them, what it returned or the problem it was refused with. */
    python(): Lines {
        return {
            tell() {}, async close() {},
            ask: async (line) => {
                const { id, op, inputs, credential } = JSON.parse(line) as { readonly id: number; readonly op: string; readonly inputs: Json; readonly credential: { readonly kind: 'apiKey' | 'session'; readonly bearer: string; readonly clientKey: string } };
                const client = this.over({ kind: credential.kind, bearer: credential.bearer, clientKey: await importClientKeyPkcs8(credential.clientKey), ...(credential.kind === 'session' ? { use: 'data' } : {}) });
                const input = renamed(inputs, camel);
                const call = async () => {
                    if (op !== 'ingest_document') return client.call(op, input);
                    const done = await client.ingestDocument(input);
                    return { ...renamed(done, snake), pages: listOf(done.pages).map((page) => renamed(page, snake)) };
                };
                return this.told('python_sdk', op, call).then((value) => JSON.stringify({ id, value }), (error: unknown) => {
                    if (!(error instanceof GenesysBrainError)) throw error;
                    return JSON.stringify({ id, refused: error.toProblem() });
                });
            },
        };
    }

    /** A project's audits as the operator's reader prints them: one JSON line a row, the oldest first. */
    async audits(projectId: string): Promise<string> {
        const rows = this.state.projects.find((p) => p.projectId === projectId)?.audits ?? [];
        const said = this.says('audits', 'rows', { answer: rows });
        return 'problem' in said ? '' : listOf(said.answer).map((row) => `${JSON.stringify(row)}\n`).join('');
    }

    /** What a part of the installation that refuses nothing gives, as it says it: the issuer, the keychain. */
    #given(door: string, name: string, value: unknown): unknown {
        const said = this.says(door, name, { answer: value });
        return 'problem' in said ? null : said.answer;
    }

    readonly keychain: Installed['keychain'] = {
        made: async (path) => {
            writeFileSync(path, 'kych in memory');
            return this.#given('keychain', 'made', true) === true;
        },
        session: async (path, profile) => {
            const held = await keychainAt(this.state, path).read(`${profile}/session`);
            const kept = this.#given('keychain', 'session', held === null ? null : JSON.parse(Buffer.from(held, 'base64url').toString())) as { readonly bearer: string; readonly clientKey: string } | null;
            return kept === null ? null : { kind: 'session', bearer: kept.bearer, clientKey: await importClientKeyPkcs8(kept.clientKey), use: 'data' };
        },
        gone: async (path) => {
            rmSync(path, { force: true });
            return this.#given('keychain', 'gone', true) === true;
        },
    };

    #issuer(): Issuer {
        const { state } = this;
        const at = { issuer: ISSUER, authorizationEndpoint: `${ISSUER}/protocol/openid-connect/auth` };
        const kept = (label: string, username: string, file: string): Person => {
            writeFileSync(file, JSON.stringify({ ...at, username, password: 'held by no one', jar: [] }), { mode: 0o600 });
            return { label, username, subject: state.people[username] as string, file };
        };
        return {
            found: async (username) => this.#given('issuer', 'found', state.people[username] ?? null) as string | null,
            make: async (label, username, file) => {
                state.people[username] = mintedUuid(state);
                return this.#given('issuer', 'make', kept(label, username, file)) as Person;
            },
            renewed: async (label, username, file) => kept(label, username, file),
            remove: async (username) => { delete state.people[username]; },
            signedIn: async (person, start, returnsTo) => {
                const asked = new URL(start).searchParams;
                const code = mintedUuid(state);
                state.signIns[code] = { subject: person.subject === '' ? state.people[person.username] : person.subject };
                return new URL(`${returnsTo}?${new URLSearchParams({ code, state: asked.get('state') ?? '' })}`);
            },
            idToken: async (person, nonce) => idTokenOf(person.subject, nonce),
        };
    }
}

/** What an answer says in an MCP server's form: a tool's structured reply, or its refusal's problem as an error's text. */
export const toolResult = (said: Outcome): Json => ('problem' in said ? { resultType: 'complete', isError: true, content: [{ type: 'text', text: JSON.stringify(said.problem) }] }
    : { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(said.answer) }], structuredContent: said.answer });

/** A tool's result read back as what its call came to. */
export const outcomeOf = (result: Json): Outcome => (result.isError === true ? { problem: asJson(JSON.parse(String(listOf(result.content)[0]?.text))) } : { answer: result.structuredContent ?? result });
