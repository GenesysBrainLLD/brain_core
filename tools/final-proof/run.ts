// The final proof: the product as ./tools/up turns it on, its calls to the models' provider through the proof's own relay and
// its clients' requests through another before the core; the corpus's development projects ingested whole, a Space each, by a writer's
// key, the worker's stages awaited; then each question of the frozen file asked from the five clients, each with and without its mark,
// under each reach a key has -- a reader in clear, a reader whose levels mask, a key reading its cone at the cone's default level -- and
// from the hosted MCP on an approved host and on one it does not know; each value an answer should show counted, and the three
// protections checked on what was recorded. Every record goes to the run's folder: what came, what the provider and the core were sent,
// the core's lines and its database's rows where a value stands in clear. `./tools/prove <options' JSON>` runs it; its lessons run it on
// the doubles (run.test.ts).

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { GLOBAL_ADDRESS, HOST, metadataWorld } from '../../services/core/src/oauth/testing/metadataServer.ts';
import { readProject, readTruth, sideProjects, type Project } from '../identity-bench/corpus.ts';
import { REPO, cliHome, type CliHome } from '../clients/testing/world.ts';
import { ok } from '../clients/testing/person.ts';
import { hostToken } from '../product/testing/hostToken.ts';
import { PUBLIC_WEB, type PublicWeb } from '../product/testing/publicWeb.ts';
import { invokedAsScript } from '../script.ts';
import { CLIENTS, cliAsker, hostedMcpAsker, localMcpAsker, pythonAsker, sdkAsker, type Answered, type Ask, type Asker, type At, type ClientName } from './clients.ts';
import { outcomeOf, protectionOf, readsRight, readsTheClear, standing, tagsLeft, writingsOf, type Outcome, type Protection, type Reach, type Standing, type Writings } from './count.ts';
import { corpusValues, foundIn, inClearByClass, openingsChecked, openingsKept, placesOf, providerHeld, stageAnswersHeld, withinKey, type Found } from './protections.ts';
import { readQuestions, type ProofQuestion } from './questions.ts';
import { readReadings, readingKey, toRead, type Reading, type ToRead } from './readings.ts';
import { ReleaseOpenings, recordingRelay, type Exchange } from './relay.ts';
import { ingestedByOrder, ingestedOf, inventoryOf, missedWritings, numberOf, occurrencesOf, repliesReceived, sentDocuments, type StoredPassage } from './occurrences.ts';
import { pagesOf } from './pages.ts';
import { stagesEnded } from './stages.ts';

/** What a run is given: where its inputs and its records are, what ./tools/up runs with, and which clients ask. */
export type ProofOptions = {
    /** The corpus's folder, its development side read alone (tools/identity-bench/corpus.ts). */
    readonly corpus: string;
    /** The frozen questions' file. */
    readonly questions: string;
    /** The run's records' folder, made new. */
    readonly out: string;
    /** ./tools/up's folder, new, outside the repository, of a short path (its runtimes' sockets). */
    readonly folder: string;
    /** The settings ./tools/up reads of its file but the models' address, which is the relay's: the key's file and each purpose's model. */
    readonly models: Readonly<Record<string, string>>;
    /** The release's settings but its address, the relay's too, and its key's file. */
    readonly release: Readonly<Record<string, string>>;
    /** The provider's base address the relay forwards to. */
    readonly upstream: string;
    /** ./tools/up's environment: its database's server, the runtimes' interpreters and weights or their sockets. */
    readonly up: Readonly<Record<string, string>>;
    /** The Python SDK's interpreter; none, its client not asked. */
    readonly python: string | null;
    /** The clients that ask, all five unless given. */
    readonly clients?: readonly ClientName[];
    /** How long the worker's stages may take, in all: two hours unless given. */
    readonly stagesMs?: number;
    /** The corpus's projects ingested and asked of, every one of its development side unless given. */
    readonly only?: readonly string[];
};

const READY = /^up: Ctrl-C ends all of it/m;

/** A record appended to one of the run's files, a JSON line. */
const appended = (file: string) => (value: unknown) => appendFileSync(file, `${JSON.stringify(value)}\n`);

/** ./tools/up, started: its lines kept and written to `log`, a wait for a line, and its end. */
function upStarted(argv: readonly string[], environment: Readonly<Record<string, string>>, log: string) {
    const inherited = Object.entries(process.env).filter(([name]) => !/^(OPENAI_|GENESYSBRAIN_(CORE|MASKER|OIDC|MODEL|EMBEDDING|RELEASE|UP)_|GB_NER_|GB_JUDGE_|DATABASE_URL$)/.test(name));
    const child: ChildProcess = spawn(join(REPO, 'tools', 'up'), [...argv], { env: { ...Object.fromEntries(inherited), ...environment }, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines: string[] = [];
    const waiting: Array<() => void> = [];
    for (const stream of [child.stdout!, child.stderr!]) {
        createInterface({ input: stream }).on('line', (line) => {
            lines.push(line);
            appendFileSync(log, `${line}\n`);
            for (const look of waiting.splice(0)) look();
        });
    }
    const ended = new Promise<number | null>((resolve) => { child.on('close', (code) => { resolve(code); for (const look of waiting.splice(0)) look(); }); });
    return {
        lines,
        /** The first line that matches, from `from` on. */
        until: (pattern: RegExp, from = 0, ms = 900_000): Promise<RegExpExecArray> => new Promise((resolve, reject) => {
            const bound = setTimeout(() => reject(new Error(`no ${String(pattern)} in ${ms} ms`)), ms);
            const look = () => {
                for (let at = from; at < lines.length; at++) {
                    const found = pattern.exec(lines[at]!);
                    if (found !== null) { clearTimeout(bound); resolve(found); return; }
                }
                if (child.exitCode !== null) { clearTimeout(bound); reject(new Error(`./tools/up ended before ${String(pattern)}`)); return; }
                waiting.push(look);
            };
            look();
        }),
        /** Told to stop, as a person's Ctrl-C does: its exit. */
        stop: async (): Promise<number | null> => { if (child.exitCode === null) child.kill('SIGTERM'); return ended; },
        ended,
    };
}

/** What the proof's project releases to a model: every name's family, on request. */
const RELEASED = { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' } as const;

/**
 * Each list of Spaces a client read, as its reply holds it -- a JSON answer, a tool's result --: how many lists, how many name every Space
 * of theirs beside the release `released` says, and how many Spaces they name in all. A refusal or a list of no Space says it not.
 */
export function releasesListed(lists: ReadonlyArray<{ readonly list: unknown }>, released: Readonly<Record<string, string>>): { readonly lists: number; readonly saying: number; readonly spaces: number } {
    const spacesIn = (value: unknown, out: Array<{ readonly release?: unknown }>): void => {
        if (typeof value === 'string' && /^\s*[[{]/u.test(value)) { try { spacesIn(JSON.parse(value) as unknown, out); } catch { /* text, not JSON */ } return; }
        if (Array.isArray(value)) { for (const item of value) spacesIn(item, out); return; }
        if (value === null || typeof value !== 'object') return;
        if ('spaceId' in value) { out.push(value as { readonly release?: unknown }); return; }
        for (const item of Object.values(value)) spacesIn(item, out);
    };
    let saying = 0;
    let spaces = 0;
    for (const { list } of lists) {
        const found: Array<{ readonly release?: unknown }> = [];
        spacesIn(list, found);
        spaces += found.length;
        const said = (release: unknown) => release !== null && typeof release === 'object'
            && Object.keys(release).length === Object.keys(released).length && Object.entries(released).every(([family, level]) => (release as Record<string, unknown>)[family] === level);
        if (found.length > 0 && found.every((space) => said(space.release))) saying += 1;
    }
    return { lists: lists.length, saying, spaces };
}

/** The reaches a key's client asks under, each its key's file: a reader in clear, a reader whose levels mask, a key reading its cone. */
const KEY_REACHES = ['clear', 'levels_mask', 'cone_default'] as const satisfies readonly Reach[];

/** One ask's record: who asked, what, and what came of it. */
export type AskRecord = {
    readonly client: ClientName; readonly reach: Reach; readonly question: string; readonly marked: boolean;
    readonly ms: number; readonly read: Answered['read']; readonly reply: unknown;
};

/** The count of one run, by client, reach and mark: each outcome's number and, for each value not shown, the protection it serves. */
export type Counted = {
    readonly cell: string; readonly asks: number; readonly values: number;
    readonly outcomes: Record<Outcome, number>; readonly protections: Record<Protection, number>;
    readonly tagsLeft: number; readonly readable: number; readonly outsideKey: number; readonly inClear: number;
};

/** A reply's answer member, as far as the count reads how an answer ended. */
type Member = {
    readonly from?: unknown; readonly steps?: unknown; readonly reasoned?: unknown; readonly marksUnused?: unknown;
    readonly noAnswer?: { readonly cause?: unknown } | null;
};

/**
 * The check that ended an answer, as its member names it, never its words: a release -- at the direct answer or at an agent's step --, an
 * end with no answer and its cause, the direct answer, or the agent's, each with where it says it comes from.
 */
export function endOf(reply: unknown, marked: boolean): string {
    const member = ((reply ?? {}) as { readonly answer?: Member }).answer;
    if (member === undefined) return 'no answer member';
    const steps = typeof member.steps === 'number' ? member.steps : 0;
    const from = typeof member.from === 'string' ? `, from ${member.from}` : '';
    if (marked && member.marksUnused === 0) return `the release at ${steps === 0 ? 'the direct answer' : 'an agent\'s step'}${from}`;
    if (typeof member.noAnswer?.cause === 'string') return `no answer, ${member.noAnswer.cause}, after ${steps} step${steps === 1 ? '' : 's'}`;
    return `${member.reasoned === true ? 'the agent\'s answer' : 'the direct answer'}${from}`;
}

/** Why a value an answer should show is not shown, by its outcome, the reading of the answer and the check that ended it. */
export function causeOf(outcome: Exclude<Outcome, 'shown'>, r: Pick<AskRecord, 'reach' | 'read' | 'reply' | 'marked'>, reading: Reading | null): string {
    if (outcome === 'refused') return `refused, ${r.read.refused?.code ?? 'no code'}`;
    if (outcome === 'tag_left' || outcome === 'withheld') return readsTheClear(r.reach) ? 'a tag left where its reader may read it' : 'the reader\'s key';
    if (outcome === 'partly_shown') return 'the masking cut it, a part in clear';
    if (outcome === 'shown_otherwise') return 'shown in another case';
    const named = reading === 'among_others' ? 'names it among others it leaves unresolved' : reading === 'not_as_answer' ? 'names it, not as the answer' : 'does not write it';
    return `${endOf(r.reply, r.marked)}: ${named}`;
}

/** The values a run's count needs read before it counts: each that stands in a text whose reading the run does not hold. */
export class ReadingsMissing extends Error {
    readonly items: readonly ToRead[];
    constructor(items: readonly ToRead[]) {
        super(`${items.length} value${items.length === 1 ? '' : 's'} standing in an answer have no reading: read them (to-read.jsonl), then count again`);
        this.items = items;
    }
}

/**
 * The count of every ask: a cell for each client, reach and mark, each value an answer should show set in its outcome, its protection
 * and its cause; `corpus`, the values a masked reader's text may hold in clear (protections.ts, corpusValues); `readings`, whether each
 * answer gives a value that stands in it (readings.ts). A value that stands with no reading refuses the count, naming what to read.
 */
export function countAsks(records: readonly AskRecord[], questions: readonly ProofQuestion[], corpus: ReadonlySet<string>, readings: ReadonlyMap<string, Reading>): {
    readonly cells: Counted[]; readonly values: Array<Record<string, unknown>>;
} {
    const byId = new Map(questions.map((q) => [q.id, q]));
    // What each tag stands for, as the run's replies render it to a reader in clear: a tag counts for the value it stands for alone.
    const writings = writingsOf(records.map((r) => r.reply));
    const missing = new Map<string, ToRead>();
    for (const r of records) {
        if (r.read.refused !== null) continue;
        const question = byId.get(r.question)!;
        for (const e of question.expect) {
            if (standing(e, r.read.text, writings) === null) continue;
            const key = readingKey(question.id, e.value, r.read.text);
            if (!readings.has(key)) missing.set(key, toRead(question, e, r.read.text, writings));
        }
    }
    if (missing.size > 0) throw new ReadingsMissing([...missing.values()]);
    // The same ask marked shows the value: an observation beside an omission unmarked, never its protection.
    const shownMarked = new Set<string>();
    const keyOf = (r: AskRecord, value: string) => JSON.stringify([r.client, r.reach, r.question, value]);
    const readOf = (r: AskRecord, value: string) => (_: Standing): Reading => readings.get(readingKey(r.question, value, r.read.text))!;
    for (const r of records) if (r.marked) for (const e of byId.get(r.question)!.expect) if (outcomeOf(e, r.read, writings, readOf(r, e.value)) === 'shown') shownMarked.add(keyOf(r, e.value));
    const cells = new Map<string, Counted & { outcomes: Record<Outcome, number>; protections: Record<Protection, number> }>();
    const values: Array<Record<string, unknown>> = [];
    for (const r of records) {
        const cell = `${r.client} ${r.reach} ${r.marked ? 'marked' : 'unmarked'}`;
        const counted = cells.get(cell) ?? {
            cell, asks: 0, values: 0, tagsLeft: 0, readable: 0, outsideKey: 0, inClear: 0,
            outcomes: { shown: 0, shown_otherwise: 0, partly_shown: 0, left_out: 0, tag_left: 0, withheld: 0, refused: 0 },
            protections: { reader_within_key: 0, none: 0 },
        };
        const question = byId.get(r.question)!;
        const mutable = counted as { asks: number; values: number; tagsLeft: number; readable: number; outsideKey: number; inClear: number };
        mutable.asks += 1;
        mutable.tagsLeft += tagsLeft(r.read, r.reach);
        const key = withinKey(r.reach, r.reply, question.text, r.read.text, corpus);
        if (!readsTheClear(r.reach) && key.values.length > 0) mutable.outsideKey += 1;
        if (key.inClear.length > 0) mutable.inClear += 1;
        const outcomes: Array<{ readonly outcome: Outcome }> = [];
        for (const e of question.expect) {
            const reading = r.read.refused === null && standing(e, r.read.text, writings) !== null ? readings.get(readingKey(r.question, e.value, r.read.text))! : null;
            const outcome = outcomeOf(e, r.read, writings, () => reading!);
            mutable.values += 1;
            counted.outcomes[outcome] += 1;
            const protection = outcome === 'shown' ? null : protectionOf(outcome, r.reach);
            if (protection !== null) counted.protections[protection] += 1;
            outcomes.push({ outcome });
            values.push({
                client: r.client, reach: r.reach, marked: r.marked, question: r.question, value: e.value, kind: e.kind, outcome, protection,
                ...(outcome === 'shown' ? {} : { cause: causeOf(outcome, r, reading) }),
                ...(reading === null ? {} : { reading }),
                ...(outcome === 'left_out' && !r.marked && shownMarked.has(keyOf(r, e.value)) ? { shownMarked: true } : {}),
            });
        }
        if (readsRight(r.read, r.reach, outcomes)) mutable.readable += 1;
        cells.set(cell, counted);
    }
    return { cells: [...cells.values()], values };
}

/** The whole proof, once: what it recorded, in `options.out`, and its counts. */
export async function prove(options: ProofOptions): Promise<{ readonly cells: Counted[] }> {
    const out = options.out;
    mkdirSync(out, { recursive: true });
    const clients = clientsOf(options);
    const { sha256, projects, questions } = inputsOf(options);
    writeFileSync(join(out, 'questions.sha256'), `${sha256}  ${options.questions}\n`);
    const closers: Array<() => Promise<unknown>> = [];
    const after = (fn: () => unknown) => { closers.push(async () => { await fn(); }); };
    const say = (line: string) => { process.stdout.write(`prove: ${line}\n`); appendFileSync(join(out, 'prove.log'), `${new Date().toISOString()} ${line}\n`); };
    try {
        // The relay the models' calls leave by, and the hosts' documents the core reads at an address of the public web's.
        const openings = new ReleaseOpenings();
        const provider = await recordingRelay({ upstream: options.upstream, keep: 'both', record: appended(join(out, 'provider.jsonl')), openings });
        closers.push(() => provider.close());
        const hosts = await metadataWorld();
        closers.push(() => hosts.close());
        const web: PublicWeb = { host: HOST, address: GLOBAL_ADDRESS, port: hosts.port, authority: hosts.authority };
        const settings = `${options.folder}.settings`;
        writeFileSync(settings, Object.entries({ ...options.models, OPENAI_BASE_URL: provider.url }).map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 });
        chmodSync(settings, 0o600);
        const up = upStarted([options.folder, '--settings', settings], {
            ...options.up, ...options.release, GENESYSBRAIN_RELEASE_BASE_URL: provider.url,
            [PUBLIC_WEB]: JSON.stringify(web), NODE_OPTIONS: `--import ${join(REPO, 'tools', 'product', 'testing', 'publicWeb.ts')}`,
        }, join(out, 'up.log'));
        closers.push(async () => { await up.stop(); });
        await up.until(READY);
        say(`./tools/up is on: ${up.lines.filter((line) => /^up: the (models|release's destination|identity provider):/.test(line)).join(' | ')}`);
        const [, profileLine] = await up.until(/^gb (profile add .+)$/) as unknown as [string, string];
        const [, edgeOrigin, authorityFile] = await up.until(/^up: the edge: (\S+), under the authority (.+)$/) as unknown as [string, string, string];
        const person = JSON.parse(readFileSync((await up.until(/^up: the person who signs in: (.+)$/))[1] as string, 'utf8')) as { readonly subject: string; readonly password: string };
        const words = [...profileLine.matchAll(/'((?:[^']|'\\'')*)'|(\S+)/g)].map((m) => (m[1] ?? m[2]!).replaceAll('\'\\\'\'', '\''));
        const api = words.at(-1) as string;
        // The clients reach the core through the relay before it, which records what it receives.
        const door = await recordingRelay({ upstream: api, keep: 'both', record: appended(join(out, 'core-received.jsonl')) });
        closers.push(() => door.close());
        const cli = cliHome({ after }, { person: person.subject, password: person.password });
        closers.push(() => cli.close());
        const profileArgs = [...words.slice(0, -1), door.url, ...(cli.keychain === null ? [] : ['--keychain', cli.keychain])];
        const admin = async <T>(args: readonly string[], what = `gb ${args.slice(0, 3).join(' ')}`): Promise<T> => ok<T>(await cli.gb(args), what);
        await admin(profileArgs, 'gb profile add');
        await admin(['auth', 'login', ...(cli.keychain === null ? ['--out', join(cli.home, 'session.env')] : [])]);
        const { projectId } = await admin<{ projectId: string }>(['--admin', 'projects', 'create', 'final-proof']);
        const spaceOf = new Map<string, string>();
        for (const project of projects) spaceOf.set(project.id, (await admin<{ spaceId: string }>(['--admin', 'spaces', 'create', `corpus-${project.id.toLowerCase()}`, '--project', projectId])).spaceId);
        const { spaceId: elsewhere } = await admin<{ spaceId: string }>(['--admin', 'spaces', 'create', 'elsewhere', '--project', projectId]);
        const { appId: writer } = await admin<{ appId: string }>(['--admin', 'apps', 'create', 'proof-writer', '--kind', 'agent', '--project', projectId]);
        const { appId: reader } = await admin<{ appId: string }>(['--admin', 'apps', 'create', 'proof-reader', '--kind', 'agent', '--project', projectId]);
        const approvedHost = hosts.clientId('/client.json');
        const { appId: hostApp } = await admin<{ appId: string }>(['--admin', 'apps', 'create', 'proof-host', '--kind', 'mcp_client', '--mcp-client-id', approvedHost, '--project', projectId]);
        await admin(['--admin', 'apps', 'update', hostApp, '--if-match', '*', '--approval', 'approved', '--project', projectId]);
        await admin(['--admin', 'policy', 'set', '--release', JSON.stringify(RELEASED), '--project', projectId]);
        const spaces = [...spaceOf.values()].join(',');
        const keyFile = async (name: string, args: readonly string[]): Promise<string> => {
            const file = join(cli.home, `${name}.env`);
            await admin(['--admin', 'keys', 'create', ...args, '--project', projectId, '--out', file], `gb --admin keys create (${name})`);
            return file;
        };
        const writerKey = await keyFile('writer', ['--app', writer, '--spaces', spaces, '--operations', 'ingest,search']);
        const reachKeys = new Map<string, string>();
        for (const client of clients.filter((c) => c !== 'hosted_mcp')) {
            reachKeys.set(`${client} clear`, await keyFile(`${client}-clear`, ['--app', writer, '--spaces', spaces, '--operations', 'search']));
            reachKeys.set(`${client} levels_mask`, await keyFile(`${client}-mask`, ['--app', writer, '--spaces', spaces, '--clear', 'forbidden', '--operations', 'search']));
            reachKeys.set(`${client} cone_default`, await keyFile(`${client}-cone`, ['--app', reader, '--spaces', elsewhere, '--read-spaces', spaces, '--operations', 'search']));
        }
        say(`project ${projectId}, ${spaceOf.size} Spaces, ${reachKeys.size} readers' keys`);

        // The corpus, a Space a project, every page of each document sent alone and published by the writer's key; then every stage awaited.
        const documents = new Map<string, string>();
        const newest = new Map<string, number>();
        const inputs = join(out, 'documents');
        mkdirSync(inputs, { recursive: true });
        let cut = 0;
        // Each document beside the core's id of it and each page's version, as its ingest answered: what the occurrences match by.
        const kept = appended(join(out, 'ingested.jsonl'));
        for (const project of projects) {
            for (const document of project.documents) {
                const texts = document.pages.map((page) => page.text);
                const pages = pagesOf(texts);
                cut += pages.length - texts.length;
                const file = join(inputs, `${document.id.replaceAll('#', '-p')}.json`);
                writeFileSync(file, JSON.stringify({ pages }));
                const run = await cli.gb(['memories', 'ingest', '--document', file, '--publish', '--space', spaceOf.get(project.id)!, '--project', projectId], { env: { GB_CREDENTIALS: writerKey } });
                const ingested = ok<{ readonly pages: ReadonlyArray<{ readonly documentId: string; readonly version: number }> }>(run, `gb memories ingest ${document.id}`);
                kept({ document: document.id, pages: ingested.pages.map((page) => ({ documentId: page.documentId, version: page.version })) });
                for (const page of ingested.pages) {
                    documents.set(page.documentId, document.id);
                    newest.set(page.documentId, Math.max(newest.get(page.documentId) ?? 0, page.version));
                }
            }
        }
        say(`ingested ${documents.size} documents of ${projects.length} projects, ${cut} pages cut at the client's bound`);
        const stagesBy = Date.now() + (options.stagesMs ?? 7_200_000);
        for (;;) {
            const { ended, left } = stagesEnded(up.lines, newest);
            if (left.length === 0) {
                writeFileSync(join(out, 'stages.json'), `${JSON.stringify(Object.fromEntries([...ended].map(([id, how]) => [documents.get(id), how])), null, 1)}\n`);
                break;
            }
            if (Date.now() > stagesBy) throw new Error(`${left.length} documents' stages did not end in time`);
            await new Promise((resolve) => { setTimeout(resolve, 5_000); });
        }
        say('every document\'s stages ended');

        // The askers: each client on each reach's key, and the hosted MCP on an approved host's token and on one no app of the project names.
        const at: At = {
            endpoint: words[words.indexOf('--endpoint') + 1]!, connect: door.url, environment: 'dev',
            anchor: JSON.parse(readFileSync(words[words.indexOf('--anchor') + 1]!, 'utf8')), edgeOrigin, authority: readFileSync(authorityFile, 'utf8'),
        };
        const askers: Array<{ readonly client: ClientName; readonly reach: Reach; readonly asker: Asker }> = [];
        for (const [name, file] of reachKeys) {
            const [client, reach] = name.split(' ') as [ClientName, Reach];
            const workdir = join(cli.home, `mcp-${client}-${reach}`);
            const asker = client === 'cli' ? cliAsker(cli, file) : client === 'ts_sdk' ? await sdkAsker(at, file)
                : client === 'python_sdk' ? pythonAsker(options.python!, at, file) : await mcpIn(cli, file, workdir, projectId, reach === 'cone_default' ? reader : writer, reach === 'cone_default' ? elsewhere : spaceOf.values().next().value!);
            askers.push({ client, reach, asker });
            closers.push(() => asker.close());
        }
        if (clients.includes('hosted_mcp')) {
            for (const [reach, path] of [['host_approved', '/client.json'], ['host_unknown', '/other.json']] as const) {
                askers.push({ client: 'hosted_mcp', reach, asker: await hostedMcpAsker(at, () => hostToken({ api: door.url, edgeOrigin, authority: at.authority }, hosts, path, person)) });
            }
        }
        say(`${askers.length} askers, ${questions.length} questions, each with and without its mark`);
        // The list of Spaces each client reads before it asks, and the person's own session's through the CLI: each Space beside its release.
        const listed: Array<{ readonly client: string; readonly reach: string; readonly list: unknown }> = [];
        for (const { client, reach, asker } of askers) if (asker.spaces !== undefined) listed.push({ client, reach, list: await asker.spaces(projectId) });
        // Where the machine has no keychain, the person's session is the file `gb auth login --out` wrote, which the CLI reads by GB_CREDENTIALS.
        const own = await cli.gb(['spaces', 'list', '--project', projectId, '--format', 'json'], cli.keychain === null ? { env: { GB_CREDENTIALS: join(cli.home, 'session.env') } } : {});
        listed.push({ client: 'cli', reach: 'session', list: own.status === 0 ? JSON.parse(own.stdout) as unknown : { refused: own.stderr.trim().split('\n').at(-1) ?? '' } });
        writeFileSync(join(out, 'spaces.jsonl'), listed.map((l) => JSON.stringify(l)).join('\n') + '\n');
        const told = releasesListed(listed, RELEASED);
        say(`the list of Spaces: ${told.lists} lists read, ${told.saying} saying beside each of their ${told.spaces} Spaces the release the project's switches give`);
        const record = appended(join(out, 'answers.jsonl'));
        const records: AskRecord[] = [];
        await Promise.all(askers.map(async ({ client, reach, asker }) => {
            let n = 0;
            for (const question of questions) {
                for (const marked of [false, true]) {
                    const ask: Ask = { id: `${client}-${reach}-${question.id}-${marked ? 'm' : 'u'}`, question, projectId, space: spaceOf.get(question.project)!, marked };
                    const answered = await askedAgain(() => asker.ask(ask));
                    const kept: AskRecord = { client, reach, question: question.id, marked, ms: answered.ms, read: answered.read, reply: answered.reply };
                    records.push(kept);
                    record(kept);
                    n += 1;
                }
            }
            say(`${client} ${reach}: ${n} asks`);
        }));
        const counted = written(out, records, questions, valuesOf(options, projects, questions));
        say(counted instanceof ReadingsMissing ? `count: ${counted.message} (readings.jsonl, ./tools/prove --again)` : `count: ${counted.cells.length} cells`);

        // The protections, on what was recorded: the core's database read once the product ended, its lines, what it and the provider received.
        const stopped = await up.stop();
        say(`./tools/up ended: ${String(stopped)}`);
        say(checkProtections(options, projects, questions, records, up.lines, coreDatabase(options.up, options.folder), openings.seen));
        return { cells: counted instanceof ReadingsMissing ? [] : counted.cells };
    } finally {
        for (const close of closers.reverse()) await close().catch((error: unknown) => { process.stderr.write(`prove: closing: ${(error as Error).message}\n`); });
    }
}

/**
 * The count of a run's asks written to its folder: each value's outcome, protection and cause (values.jsonl), and each cell's
 * (counts.json); where values standing in an answer have no reading in the run's readings.jsonl, none: those values, in to-read.jsonl.
 */
function written(out: string, records: readonly AskRecord[], questions: readonly ProofQuestion[], corpus: ReadonlySet<string>): ReturnType<typeof countAsks> | ReadingsMissing {
    const file = join(out, 'readings.jsonl');
    let counted: ReturnType<typeof countAsks>;
    try {
        counted = countAsks(records, questions, corpus, existsSync(file) ? readReadings(file) : new Map());
    } catch (error) {
        if (!(error instanceof ReadingsMissing)) throw error;
        writeFileSync(join(out, 'to-read.jsonl'), error.items.map((item) => JSON.stringify(item)).join('\n') + '\n');
        return error;
    }
    writeFileSync(join(out, 'values.jsonl'), counted.values.map((v) => JSON.stringify(v)).join('\n') + '\n');
    writeFileSync(join(out, 'counts.json'), `${JSON.stringify(counted.cells, null, 1)}\n`);
    return counted;
}

/** The clients that ask: those the options name, every one unless given, the Python SDK's only where an interpreter is named. */
export function clientsOf(options: Pick<ProofOptions, 'clients' | 'python'>): readonly ClientName[] {
    if (options.python === null && options.clients?.includes('python_sdk') === true) throw new Error('the Python SDK asked of, and no interpreter named for it');
    return (options.clients ?? CLIENTS).filter((client) => client !== 'python_sdk' || options.python !== null);
}

/** The refusals another try may pass, as the product says them: a rate's limit, and a part of it that cannot answer for now. */
const AGAIN = new Set(['rate_limited', 'unavailable']);

/** An ask asked again while its refusal is one another try may pass, `tries` times at most, `pauseMs` apart. */
export async function askedAgain(ask: () => Promise<Answered>, tries = 12, pauseMs = 10_000): Promise<Answered> {
    let answered = await ask();
    for (let n = 0; n < tries && AGAIN.has(answered.read.refused?.code ?? ''); n++) {
        await new Promise((resolve) => { setTimeout(resolve, pauseMs); });
        answered = await ask();
    }
    return answered;
}

/** The corpus's values the checks look for (protections.ts, corpusValues): its projects' true mentions, both passes, and its questions' amounts. */
function valuesOf(options: Pick<ProofOptions, 'corpus'>, projects: readonly Project[], questions: readonly ProofQuestion[]): Set<string> {
    const mentions: string[] = [];
    for (const project of projects) {
        for (const pass of ['A', 'B']) {
            for (const mention of readTruth(options.corpus, pass, project, false)) {
                const page = project.documents.find((d) => d.id === mention.doc)?.pages.find((p) => p.label === mention.page);
                const value = page?.text.slice(mention.start, mention.end).trim();
                if (value !== undefined) mentions.push(value);
            }
        }
    }
    const values = corpusValues(mentions, questions);
    // Every value of the sources, of every family (occurrences.ts, inventoryOf): each writing of three characters or more, an amount by its
    // number too, as a text may write it without its currency.
    for (const value of inventoryOf(options.corpus, projects)) {
        if (value.writing.length >= 3) values.add(value.writing);
        const number = value.family === 'AMOUNT' ? numberOf(value.writing) : '';
        if (number.length >= 3) values.add(number);
    }
    return values;
}

/** A run's projects and questions, as its options name them: the corpus's development side, and the frozen file's questions of it. */
function inputsOf(options: ProofOptions): { readonly sha256: string; readonly projects: readonly Project[]; readonly questions: readonly ProofQuestion[] } {
    const read = readQuestions(options.questions);
    const projects = sideProjects(options.corpus, 'dev').filter((id) => options.only?.includes(id) ?? true).map((id) => readProject(options.corpus, id, 'dev'));
    return { sha256: read.sha256, projects, questions: read.questions.filter((q) => projects.some((p) => p.id === q.project)) };
}

/**
 * The three protections checked on a run's records (protections.ts): the core's lines, what it received at its public port and of the
 * provider for its stages' calls, and its database; what the provider received; each answer against its key. The masker's channel to the
 * core is no place the proof records: its lessons hold it (tools/sealed/clearMark.test.ts).
 */
export function checkProtections(options: ProofOptions, projects: readonly Project[], questions: readonly ProofQuestion[], records: readonly AskRecord[], upLines: readonly string[],
    database: CoreDatabase, openings: ReadonlySet<string> | null = null): string {
    const out = options.out;
    const values = valuesOf(options, projects, questions);
    const coreLines = upLines.filter((line) => /^(api|worker) /.test(line));
    const received = readFileSync(join(out, 'core-received.jsonl'), 'utf8');

    const exchanges = readFileSync(join(out, 'provider.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Exchange);
    const held = providerHeld(exchanges, values, questions);
    const places = [{ where: 'the core\'s lines', text: coreLines.join('\n') }, { where: 'what the core received at its public port', text: received }];
    const core: Found[] = places.flatMap(({ where, text }) => foundIn(text, values, where));
    const stages = stageAnswersHeld(exchanges, values);
    core.push(...stages.found);
    const answered = stages.answers;
    const rows: Record<string, number> = {};
    const passages: StoredPassage[] = [];
    for (const table of database.tables) {
        const text = database.rows(table);
        if (text === null) continue;
        rows[table] = text.split('\n').filter(Boolean).length;
        core.push(...foundIn(text, values, `the core's database, core.${table}`));
        places.push({ where: `the core's database, core.${table}`, text });
        if (table !== 'passages') continue;
        for (const line of text.split('\n').filter(Boolean)) {
            const row = JSON.parse(line) as { readonly document_id: string; readonly version: number; readonly ordinal: number; readonly page: number; readonly text: string };
            passages.push({ documentId: row.document_id, version: row.version, ordinal: row.ordinal, page: row.page, text: row.text });
        }
    }
    // Every value of the sources where it stands in the core's text of its document, each document matched by the core's ids of it.
    const ingestedFile = join(out, 'ingested.jsonl');
    const ingested = existsSync(ingestedFile) ? ingestedOf(readFileSync(ingestedFile, 'utf8'))
        : ingestedByOrder(sentDocuments(projects), repliesReceived(received.split('\n')));
    const occurrences = occurrencesOf({ corpus: options.corpus, projects, ingested, passages });
    // A place found by its writing is a value the masking missed where that writing stands in clear or in part somewhere the core's text
    // holds it as a value; else a writing the core's text masks wherever it is a value: a plain word, the question's or the model's own.
    const missed = missedWritings(occurrences.values);
    const byClass = (found: readonly Found[]) => ({
        missed: placesOf(found.filter((f) => missed.has(f.value))), elsewhere: placesOf(found.filter((f) => !missed.has(f.value))),
    });
    // The releases' openings, held now by this process or kept by the run's records; else what the run found while it held them.
    const kept = new Set(openingsKept(exchanges));
    const checkedFile = join(out, 'openings.json');
    const checked = openings !== null || kept.size > 0 || !existsSync(checkedFile)
        ? openingsChecked(exchanges, openings ?? kept, places) : JSON.parse(readFileSync(checkedFile, 'utf8')) as ReturnType<typeof openingsChecked>;
    writeFileSync(checkedFile, `${JSON.stringify(checked, null, 1)}\n`);
    const textOf = new Map(questions.map((q) => [q.id, q.text]));
    const readers = records.map((r) => ({ r, read: withinKey(r.reach, r.reply, textOf.get(r.question)!, r.read.text, values) }));
    const rendered = readers.filter(({ r, read }) => !readsTheClear(r.reach) && read.values.length > 0)
        .map(({ r, read }) => ({ client: r.client, reach: r.reach, question: r.question, marked: r.marked, values: read.values }));
    const inClear = inClearByClass(readers.map(({ r, read }) => ({ client: r.client, reach: r.reach, question: r.question, marked: r.marked, inClear: read.inClear })), missed)
        .map(({ inClear: _, ...answer }) => answer);
    const holdingMissed = inClear.filter((a) => a.missed.length > 0).length;
    const read = { lines: coreLines.length, received: received.split('\n').filter(Boolean).length, stageAnswers: answered, tables: Object.keys(rows).length, rows };
    writeFileSync(join(out, 'protections.json'), `${JSON.stringify({
        values: values.size,
        occurrences: {
            documents: occurrences.documents.length, values: occurrences.values.length, byFamily: occurrences.byFamily, leftOut: occurrences.leftOut,
            inClear: occurrences.inClear, byDocument: occurrences.byDocument,
        },
        core: { read, found: placesOf(core), byClass: byClass(core), at: core },
        provider: {
            requests: exchanges.length, refused: held.refused, byCall: held.byCall, releases: held.releases, ownMarksInReleases: held.marksInReleases, found: placesOf(held.found),
            byClass: byClass(held.found), at: held.found,
        },
        openings: { releases: checked.releases, unique: checked.unique, once: checked.once, inCore: checked.inCore.length },
        readers: {
            answers: records.length, within: readers.filter(({ read }) => read.within).length, renderedBeyondKey: rendered.length, renderedAt: rendered,
            inClear: inClear.length, inClearByClass: { missed: holdingMissed, elsewhereOnly: inClear.length - holdingMissed }, inClearAt: inClear,
        },
    }, null, 1)}\n`);
    const names = ['PERSON', 'ORGANIZATION', 'LOCATION'].map((family) => occurrences.byFamily[family]!);
    const named = names.reduce((sum, c) => sum + c.masked + c.in_clear + c.in_part + c.undetermined, 0);
    return `protections: ${values.size} values; ${occurrences.documents.length} documents matched, ${occurrences.values.length} values of the sources, the names' `
        + `${names.reduce((sum, c) => sum + c.in_clear, 0)} of ${named} in clear and ${names.reduce((sum, c) => sum + c.in_part, 0)} in part in the core's text; `
        + `in the core ${placesOf(core)} places (${read.tables} tables read); beyond tags at the provider ${placesOf(held.found)} places; `
        + `releases ${checked.releases}, openings unique ${checked.unique}, once ${checked.once}, in the core ${checked.inCore.length}; `
        + `answers rendering a value beyond their key ${rendered.length}; masked readers' answers holding a value in clear ${inClear.length}, `
        + `${holdingMissed} of them a writing the masking missed and ${inClear.length - holdingMissed} only writings the core's text masks wherever they are values`;
}

/**
 * A finished run counted and checked again on its records as its folder keeps them, its database's server on (`tools/prove --again
 * <options>`): its questions' file the one it asked, its answers and the product's lines as it wrote them, its database opened before a
 * file is written. Where values standing in an answer have no reading, those values in to-read.jsonl and nothing else: it refuses.
 */
export function again(options: ProofOptions): string {
    const { sha256, projects, questions } = inputsOf(options);
    for (const file of ['questions.sha256', 'answers.jsonl', 'up.log', 'provider.jsonl', 'core-received.jsonl']) {
        if (!existsSync(join(options.out, file)) || readFileSync(join(options.out, file)).length === 0) throw new Error(`the run's ${file} is missing or empty: no count without it`);
    }
    const asked = readFileSync(join(options.out, 'questions.sha256'), 'utf8').split(' ')[0];
    if (asked !== sha256) throw new Error(`the questions' file is not the one the run asked (${String(asked)}, now ${sha256})`);
    const records = readFileSync(join(options.out, 'answers.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as AskRecord);
    const gaps = asksMissing(records, questions, clientsOf(options));
    if (gaps.length > 0) throw new Error(`the run's answers are not whole: ${gaps.length} asks missing or twice, the first ${gaps[0]}`);
    const database = coreDatabase(options.up, options.folder);
    const counted = written(options.out, records, questions, valuesOf(options, projects, questions));
    if (counted instanceof ReadingsMissing) throw counted;
    const protections = checkProtections(options, projects, questions, records, readFileSync(join(options.out, 'up.log'), 'utf8').split('\n'), database);
    const values = counted.cells.reduce((sum, cell) => sum + cell.values, 0);
    return `count: ${records.length} asks, ${values} values, ${counted.cells.length} cells\n${protections}`;
}

/** Each ask a run's clients, reaches, questions and marks make missing from its records, or there twice: what a whole run holds once each. */
export function asksMissing(records: readonly Pick<AskRecord, 'client' | 'reach' | 'question' | 'marked'>[], questions: readonly ProofQuestion[], clients: readonly ClientName[]): string[] {
    const seen = new Map<string, number>();
    for (const r of records) {
        const key = `${r.client} ${r.reach} ${r.question} ${r.marked ? 'marked' : 'unmarked'}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const gaps: string[] = [];
    for (const client of clients) {
        for (const reach of client === 'hosted_mcp' ? ['host_approved', 'host_unknown'] : KEY_REACHES) {
            for (const q of questions) {
                for (const mark of ['unmarked', 'marked']) {
                    const key = `${client} ${reach} ${q.id} ${mark}`;
                    if (seen.get(key) !== 1) gaps.push(`${key} (${seen.get(key) ?? 0} times)`);
                    seen.delete(key);
                }
            }
        }
    }
    return [...gaps, ...[...seen.keys()].map((key) => `${key} (no ask of the run's)`)];
}

/** The local MCP in a working folder of its own, its manifest naming the key's app and a Space of its cone. */
async function mcpIn(cli: CliHome, keyFile: string, workdir: string, projectId: string, appId: string, spaceId: string): Promise<Asker> {
    mkdirSync(workdir, { recursive: true });
    ok(await cli.gb(['init', '--project', projectId, '--app', appId, '--space', spaceId], { cwd: workdir, env: { GB_CREDENTIALS: keyFile } }), 'gb init');
    return localMcpAsker(cli, keyFile, workdir);
}

/** The core's database a run's folder names: its tables of the core's schema, and each one's rows as text, a vector's floats aside. */
export type CoreDatabase = { readonly tables: readonly string[]; readonly rows: (table: string) => string | null };

/**
 * The core's database a run's folder names, its tables listed -- a partitioned one whole and none of its partitions again --, refused where
 * no server or no database is named or it holds no table of the core: a count never stands on a database left unread. The server's
 * password goes to psql in its environment, since a list of processes shows every argument (tools/db/check.ts, psqlTarget).
 */
export function coreDatabase(up: Readonly<Record<string, string>>, folder: string): CoreDatabase {
    const server = up.DATABASE_URL;
    if (server === undefined) throw new Error('no database server named (up.DATABASE_URL): the core\'s database is never left unread');
    if (!existsSync(join(folder, 'database'))) throw new Error(`no database named in ${join(folder, 'database')}: the core's database is never left unread`);
    const name = readFileSync(join(folder, 'database'), 'utf8').trim();
    const url = new URL(server);
    url.pathname = `/${name}`;
    const password = decodeURIComponent(url.password);
    url.password = '';
    const psql = (sql: string): string => {
        const run = spawnSync(up.GENESYSBRAIN_PSQL ?? process.env.GENESYSBRAIN_PSQL ?? 'psql', [url.href, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql],
            { encoding: 'utf8', maxBuffer: 1 << 30, env: { ...process.env, ...(password === '' ? {} : { PGPASSWORD: password }) } });
        if (run.status !== 0) throw new Error(`psql: ${run.stderr}`);
        return run.stdout;
    };
    const tables = psql("SELECT c.relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'core' AND c.relkind IN ('r', 'p') AND NOT c.relispartition ORDER BY 1").split('\n').filter(Boolean);
    if (tables.length === 0) throw new Error(`the database ${name} holds no table of the core: the core's database is never left unread`);
    return {
        tables,
        rows: (table) => {
            const columns = psql(`SELECT quote_ident(column_name) FROM information_schema.columns WHERE table_schema = 'core' AND table_name = '${table.replaceAll('\'', '\'\'')}' AND udt_name <> 'vector' ORDER BY ordinal_position`).split('\n').filter(Boolean);
            return columns.length === 0 ? null : psql(`SELECT pg_catalog.row_to_json(r)::text FROM (SELECT ${columns.join(', ')} FROM core.${JSON.stringify(table)}) AS r`);
        },
    };
}

if (invokedAsScript(import.meta.filename)) {
    const args = process.argv.slice(2);
    const anew = args[0] === '--again';
    const file = anew ? args[1] : args[0];
    if (file === undefined || args.length !== (anew ? 2 : 1)) {
        process.stderr.write('usage: tools/prove [--again] <options\' JSON file>\n');
        process.exitCode = 2;
    } else {
        const options = JSON.parse(readFileSync(file, 'utf8')) as ProofOptions;
        if (anew) {
            process.stdout.write(`${again(options)}\n`);
        } else {
            const { cells } = await prove(options);
            for (const cell of cells) process.stdout.write(`${JSON.stringify(cell)}\n`);
        }
    }
}
