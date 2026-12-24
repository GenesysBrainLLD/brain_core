// `gb export --out <folder>`: what the caller may read of a project, written into a folder as genesysbrain-export/1 (docs/guide/export.md):
// its Spaces, its catalog of types, each document whole, each type's units with their statements, and the caller's own conversations. No
// operation of its own: it calls the ones any client has, so that it takes nothing its caller could not read. Masked unless --consent clear
// is given; in clear each text holds the values let out in their tags' places, and a line names the tags held back (`withheld`).
// IT GOES ON WHERE IT STOPPED: the folder keeps a state and the parts read, and a run again reads the others. The feed of changes lists the
// documents and, followed again before the end, says which were changed or deleted meanwhile; the manifest is written last, so that a
// folder without one is unfinished.

import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { MINTED_PROJECT_ID } from '../../../../packages/seal/src/formats.ts';
import { TYPE_NAME } from '../../../../packages/masker-wire/src/index.ts';
import { GenesysBrainError, OPERATIONS, refusedHere, type ClientOperation, type Credential, type TagValue } from '../../../../packages/sdk/src/index.ts';
import { parseFlags, usage, type FlagSpec } from '../args.ts';
import { clientOf, clockOf, credentialFor, idsHeld, writerOf, type Context } from '../context.ts';
import { EXIT, jsonText, printClearSteps, printDiagnostic, printResult, whole } from '../output.ts';
import { writeStateFile } from '../store.ts';
import { unwritable, written } from '../text.ts';

/** The flags gb export reads, each its usage's (packages/surface/src/declaration.ts, cli.localCommands). */
export const EXPORT_FLAGS: ReadonlyMap<string, FlagSpec> = new Map<string, FlagSpec>([
    ['out', { kind: 'value' }], ['project', { kind: 'value' }], ['consent', { kind: 'value' }], ['end-user', { kind: 'value' }],
]);

/** The format a folder's manifest names. */
export const EXPORT_FORMAT = 'genesysbrain-export/1';
/** An unfinished export's state, and the folder of the documents it has read, both gone at its end. */
const STATE = 'export-state.json';
const PARTS = 'unfinished';
/** The Spaces one call names at the most, a feed's and a tool's. */
const SPACES_MOST = 50;
/** How many times a document or a type that moves while it is read is read again, and how many times the feed is followed before the end. */
const TRIES = 5;
/** How often the state is written while pages come: what a stopped run reads again at the most. */
const STATE_EVERY_MS = 5_000;
/** The wait after a refusal a retry may answer, past the SDK's own retries, and how long an export goes on waiting for one answer. */
const PATIENCE_STEP_MS = 30_000;
const PATIENCE_MS = 15 * 60_000;

type Json = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The one member of the SDK's client an export calls. */
export type Caller = { call(operationId: string, input: Json): Promise<unknown> };

/** A document as the feed told it last: its Space, how many changes it folded, which names this state of it, and its records' types. */
type Listed = { readonly space: string; readonly changes: number; readonly types: readonly string[] };

type State = {
    readonly format: string; readonly endpoint: string; readonly project: string; readonly asker: string | null; readonly endUser: string | null;
    readonly consent: 'masked' | 'clear'; readonly began: string;
    spaces: string[];
    /** Each fifty Spaces' place in the feed: null before their first page. */
    cursors: (string | null)[];
    documents: Record<string, Listed>;
    deleted: number;
    /** The types whose units are written, and the last place of each conversation written. */
    types: string[];
    conversations: Record<string, number>;
};

export type ExportAsk = {
    readonly client: Caller; readonly out: string; readonly endpoint: string; readonly project: string; readonly asker: string | null; readonly endUser: string | null;
    readonly consent: 'masked' | 'clear'; readonly version: string; readonly patient: boolean; readonly signal: AbortSignal;
    readonly now: () => number; readonly sleep: (ms: number) => Promise<void>; readonly say: (text: string) => void;
};

/** What was read moved while it was read: it is read again from its start. */
class Moved extends Error {}
/** A tool refused its call by name: a document the caller reads no more. */
class ToolRefused extends Error {}

const incomplete = (detail: string): GenesysBrainError => refusedHere('export_incomplete', 'retry', 'The export did not come to its end', detail);

/** Each text of `value` with the values let out in their tags' places; a tag held back stands as it is. */
export function rendered(value: unknown, values: ReadonlyMap<string, string>): unknown {
    if (values.size === 0) return value;
    if (typeof value === 'string') return value.replace(/\[[^[\]]+\]/gu, (tag) => values.get(tag) ?? tag);
    if (Array.isArray(value)) return value.map((item) => rendered(item, values));
    return isObject(value) ? Object.fromEntries(Object.entries(value).map(([name, member]) => [name, rendered(member, values)])) : value;
}

/** The values a line's replies carried beside its tags, and those held back with why; a tag one reply let out is let out. */
class Values {
    readonly let = new Map<string, string>();
    readonly held = new Map<string, string>();

    add(list: unknown): void {
        for (const value of Array.isArray(list) ? list as TagValue[] : []) {
            if ('value' in value) this.let.set(value.tag, value.value);
            else this.held.set(value.tag, value.reason);
        }
    }

    /** `line` in clear, its tags held back beside it. */
    line(line: Json): Json {
        const withheld = [...this.held].filter(([tag]) => !this.let.has(tag)).map(([tag, reason]) => ({ tag, reason }));
        return { ...rendered(line, this.let) as Json, ...(withheld.length === 0 ? {} : { withheld }) };
    }
}

/** A reply of a tool and the rows it completes: those it holds whole, or the one its part ends. */
type Told = { readonly data: Json; readonly rows: readonly Json[]; readonly values: Values };

class Exporter {
    readonly #ask: ExportAsk;
    readonly #state: State;
    readonly #presentations: unknown[] = [];
    #savedAt = 0;
    /** When each feed may be asked again: a poll at its head before that is answered from its cursor alone, and would say nothing moved. */
    readonly #pollAt: number[] = [];

    constructor(ask: ExportAsk, state: State) {
        this.#ask = ask;
        this.#state = state;
    }

    #path(...names: string[]): string { return join(this.#ask.out, ...names); }

    #save(force = false): void {
        const at = this.#ask.now();
        if (!force && at - this.#savedAt < STATE_EVERY_MS) return;
        this.#savedAt = at;
        writeStateFile(this.#path(STATE), this.#state, unwritable("--out's state"));
    }

    /** A file of the export written whole or not at all, 0600, its folder 0700. */
    #write(names: readonly string[], text: string): void {
        const path = this.#path(...names);
        written(unwritable("a file of --out's folder"), () => {
            mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
            writeFileSync(`${path}.next`, text, { mode: 0o600 });
            renameSync(`${path}.next`, path);
        });
    }

    /** One call, its end user named; a refusal a retry may answer waited for past the SDK's retries, since an export outlasts any limit's window. */
    async #call(operationId: string, input: Json): Promise<Json> {
        const { client, project, endUser, patient, sleep, signal } = this.#ask;
        let waited = 0;
        const named = (OPERATIONS[operationId as keyof typeof OPERATIONS] as ClientOperation).inputs.some((given) => given.name === 'endUser');
        for (;;) {
            if (signal.aborted) throw incomplete('it was stopped: run the same command again, and it goes on where it stopped');
            try {
                const answer = await client.call(operationId, { projectId: project, ...input, ...(endUser !== null && named ? { endUser } : {}) }) as Json;
                if (isObject(answer.presentation)) this.#presentations.push(answer.presentation);
                if (this.#presentations.length > 1_000) this.#presentations.splice(0, 500);
                return answer;
            } catch (error) {
                if (!patient || !(error instanceof GenesysBrainError) || !error.retryable || waited >= PATIENCE_MS) throw error;
                await sleep(PATIENCE_STEP_MS);
                waited += PATIENCE_STEP_MS;
            }
        }
    }

    /** Every reply of a tool's call, its cursor followed to the end: a row given in parts joined whole before it is told. */
    async *#replies(operationId: string, input: Json, rowsOf: (data: Json) => readonly Json[]): AsyncGenerator<Told> {
        let cursor: unknown;
        let part: { text: string; values: Values } | null = null;
        for (;;) {
            const answer = await this.#call(operationId, { ...input, consent: { mode: this.#ask.consent }, ...(cursor === undefined ? {} : { cursor }) });
            const data = isObject(answer.data) ? answer.data : {};
            if (typeof data.error === 'string') throw new ToolRefused(data.error);
            if (data.reread !== undefined || data.unit_changed !== undefined || data.part_gone !== undefined) throw new Moved();
            if (isObject(data.part)) {
                const { from, characters, text } = data.part as { from: number; characters: number; text: string };
                if (from === 0) part = { text: '', values: new Values() };
                if (part === null || part.text.length !== from) throw new Moved();
                part.text += text;
                part.values.add(data.values);
                if (part.text.length === characters) {
                    yield { data, rows: [JSON.parse(part.text) as Json], values: part.values };
                    part = null;
                }
            } else {
                const values = new Values();
                values.add(data.values);
                yield { data, rows: rowsOf(data), values };
            }
            if (data.complete === true) return;
            if (data.next_cursor === undefined) throw new Moved();
            cursor = data.next_cursor;
        }
    }

    /** `read` until what it reads stands still while it is read. */
    async #settled<T>(what: string, read: () => Promise<T>): Promise<T> {
        for (let n = 1; ; n += 1) {
            try {
                return await read();
            } catch (error) {
                if (!(error instanceof Moved)) throw error;
                if (n === TRIES) throw incomplete(`${what} changed each of the ${TRIES} times it was read: run the same command again`);
            }
        }
    }

    #groups(): string[][] {
        const { spaces } = this.#state;
        return Array.from({ length: Math.ceil(spaces.length / SPACES_MOST) }, (_, n) => spaces.slice(n * SPACES_MOST, (n + 1) * SPACES_MOST));
    }

    /**
     * The feed followed to its head: each document as it stands, one deleted dropped and counted. What moved: how many documents, the types
     * they hold or held, and whether the identities' classes did, on which every unit rests.
     */
    async #follow(): Promise<{ readonly moved: number; readonly types: ReadonlySet<string>; readonly classes: boolean }> {
        const state = this.#state;
        const types = new Set<string>();
        let moved = 0;
        let classes = false;
        for (const [n, spaces] of this.#groups().entries()) {
            const wait = (this.#pollAt[n] ?? 0) - this.#ask.now();
            if (wait > 0) await this.#ask.sleep(wait);
            for (;;) {
                const cursor = state.cursors[n] ?? null;
                const page = await this.#call('readChanges', { spaces, ...(cursor === null ? {} : { cursor }) }) as Json & {
                    readonly items: ReadonlyArray<{ readonly documentId: string; readonly spaceId: string; readonly change: string; readonly changes: number; readonly typeIds: readonly string[] }>;
                    readonly cursor: string; readonly nextPollMs: number;
                };
                // Read narrower, or from the start: the documents of these Spaces are the ones told from here, no other.
                if (cursor !== null && page.narrowed === true) { state.cursors[n] = null; continue; }
                if (page.fromStart === true) for (const [id, listed] of Object.entries(state.documents)) if (spaces.includes(listed.space)) delete state.documents[id];
                classes ||= page.reread === true;
                for (const item of page.items) {
                    const before = state.documents[item.documentId];
                    for (const type of [...item.typeIds, ...(before?.types ?? [])]) types.add(type);
                    if (item.change === 'deleted') {
                        if (before === undefined) continue;
                        delete state.documents[item.documentId];
                        state.deleted += 1;
                    } else state.documents[item.documentId] = { space: item.spaceId, changes: item.changes, types: item.typeIds };
                    moved += 1;
                }
                state.cursors[n] = page.cursor;
                this.#save();
                if (page.nextPollMs > 0) { this.#pollAt[n] = this.#ask.now() + page.nextPollMs; break; }
            }
        }
        this.#save(true);
        return { moved, types, classes };
    }

    /** A document whole, one version of it: its writing, its brief and period, and its pages, each with its passages. */
    async #document(id: string, space: string): Promise<Json> {
        const values = new Values();
        const pages = new Map<number, Json[]>();
        let head: Json | null = null;
        let brief: Json = { brief: null, period: null };
        for (let passage = 1, last = false; !last;) {
            const from = passage;
            for await (const told of this.#replies('toolRead', { spaces: [space], doc: id, passage }, (data) => [
                ...('brief' in data ? [{ brief: data.brief, period: data.period ?? null }] : []), ...(data.passages as readonly Json[])])) {
                const { data } = told;
                if (head === null) head = Object.fromEntries(['document', 'version', 'written_at', 'order', 'source', 'speaker', 'mine', 'app', 'host'].map((name) => [name, data[name] ?? null]));
                else if (head.version !== data.version) throw new Moved();
                for (const row of told.rows) {
                    if ('brief' in row) { brief = row; continue; }
                    pages.set(data.page as number, [...(pages.get(data.page as number) ?? []), row]);
                    passage = (row.passage as number) + 1;
                }
                values.add([...told.values.let].map(([tag, value]) => ({ tag, value })));
                values.add([...told.values.held].map(([tag, reason]) => ({ tag, reason })));
                last = data.last_page === null || (data.page as number) >= (data.last_page as number);
            }
            if (passage === from) throw new Moved();
        }
        return values.line({ ...head, space, ...brief, pages: [...pages].map(([page, passages]) => ({ page, passages })) });
    }

    /** Each document told and not read as it now stands, read; those the caller could not read, for the feed to say why. */
    async #documents(): Promise<string[]> {
        const refused: string[] = [];
        const ids = Object.keys(this.#state.documents).sort();
        let done = 0;
        for (const id of ids) {
            const { space, changes } = this.#state.documents[id]!;
            const name = `${id}.${changes}.json`;
            done += 1;
            if (existsSync(this.#path(PARTS, name))) continue;
            try {
                this.#write([PARTS, name], jsonText(await this.#settled(`the document ${id}`, () => this.#document(id, space))));
            } catch (error) {
                if (!(error instanceof ToolRefused)) throw error;
                refused.push(id);
            }
            if (done % 100 === 0) this.#ask.say(`${done} of ${ids.length} documents`);
        }
        return refused;
    }

    /** A type's units, a line each, with the unit's statements where it holds more than one source's, or a past: written as they come, the file named once whole. */
    async #units(type: string): Promise<void> {
        const path = this.#path('records', `${type}.jsonl`);
        const refused = unwritable("a file of --out's folder");
        written(refused, () => {
            mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
            writeFileSync(`${path}.next`, '', { mode: 0o600 });
        });
        for (const spaces of this.#groups()) {
            for await (const told of this.#replies('toolRecords', { spaces, type }, (data) => data.rows as readonly Json[])) {
                for (const unit of told.rows) {
                    const values = new Values();
                    values.add([...told.values.let].map(([tag, value]) => ({ tag, value })));
                    const text = JSON.stringify(unit);
                    values.add([...told.values.held].filter(([tag]) => text.includes(tag)).map(([tag, reason]) => ({ tag, reason })));
                    const record = recordOf(unit);
                    let history: Json[] | undefined;
                    if (record !== null && hasPast(unit)) {
                        history = [];
                        for await (const page of this.#replies('toolUnitHistory', { spaces, record }, (data) => data.rows as readonly Json[])) {
                            history.push(...page.rows);
                            values.add([...page.values.let].map(([tag, value]) => ({ tag, value })));
                            values.add([...page.values.held].map(([tag, reason]) => ({ tag, reason })));
                        }
                    }
                    const line = `${jsonText(values.line({ type, ...unit, ...(history === undefined ? {} : { history }) }))}\n`;
                    written(refused, () => appendFileSync(`${path}.next`, line));
                }
            }
        }
        written(refused, () => renameSync(`${path}.next`, path));
    }

    async #records(types: ReadonlyMap<string, string>): Promise<void> {
        for (const name of [...new Set(types.values())].sort()) {
            if (this.#state.types.includes(name)) continue;
            try {
                await this.#settled(`the records of ${name}`, () => this.#units(name));
            } catch (error) {
                // A unit's record gone between its row and its history: the feed says so, and the type is read again after it.
                if (error instanceof ToolRefused) continue;
                throw error;
            }
            this.#state.types.push(name);
            this.#save(true);
            this.#ask.say(`the records of ${name}`);
        }
    }

    /** The caller's own conversations, each a file: its facts on the first line, then a message a line. */
    async #conversations(): Promise<void> {
        const state = this.#state;
        const seen = new Set<string>();
        for (let cursor: unknown = undefined; cursor !== null;) {
            const page = await this.#call('listConversations', { limit: 100, ...(cursor === undefined ? {} : { cursor }) });
            for (const listed of page.data as ReadonlyArray<Json & { readonly conversationId: string; readonly spaceId: string; readonly lastPosition: number }>) {
                const id = listed.conversationId;
                seen.add(id);
                if (state.conversations[id] === listed.lastPosition) continue;
                const text = await this.#thread(listed);
                if (text === null) { seen.delete(id); continue; }
                this.#write(['conversations', `${id}.jsonl`], text);
                state.conversations[id] = listed.lastPosition;
                this.#save();
            }
            cursor = page.nextCursor ?? null;
        }
        for (const id of Object.keys(state.conversations)) {
            if (seen.has(id)) continue;
            rmSync(this.#path('conversations', `${id}.jsonl`), { force: true });
            delete state.conversations[id];
        }
        this.#save(true);
    }

    /** A conversation's lines, or null where it was deleted since it was listed. */
    async #thread(listed: Json & { readonly conversationId: string; readonly spaceId: string }): Promise<string | null> {
        const { conversationId, spaceId } = listed;
        const clear = this.#ask.consent === 'clear';
        const lines = [`${jsonText(listed)}\n`];
        try {
            for (let cursor: unknown = undefined; cursor !== null;) {
                const page = await this.#call(clear ? 'readHistory' : 'readMaskedHistory', { spaceId, conversationId, limit: 100, ...(clear ? { consent: { mode: 'clear' } } : {}),
                    ...(cursor === undefined ? {} : { cursor }) });
                for (const message of page.data as readonly Json[]) lines.push(`${jsonText(messageLine(message))}\n`);
                cursor = page.nextCursor ?? null;
            }
        } catch (error) {
            if (error instanceof GenesysBrainError && error.code === 'conversation_not_found') return null;
            throw error;
        }
        return lines.join('');
    }

    async run(): Promise<Json> {
        const state = this.#state;
        const { say } = this.#ask;
        const spaces = (await this.#call('listSpaces', {})).data as ReadonlyArray<Json & { readonly spaceId: string }>;
        const ids = spaces.map((space) => space.spaceId).sort();
        if (jsonText(ids) !== jsonText(state.spaces)) Object.assign(state, { spaces: ids, cursors: [], types: [] });
        for (const [id, listed] of Object.entries(state.documents)) if (!ids.includes(listed.space)) delete state.documents[id];
        this.#write(['spaces.jsonl'], spaces.map((space) => `${jsonText(space)}\n`).join(''));
        // Its conversations first: a key that may not read them is refused before hours of reading.
        await this.#conversations();
        say(`${Object.keys(state.conversations).length} conversations`);

        const types = new Map<string, string>();
        const catalog: Json[] = [];
        if (ids.length > 0) {
            for (let cursor: unknown = undefined; cursor !== null;) {
                const page = await this.#call('listTypes', { limit: 100, ...(cursor === undefined ? {} : { cursor }) });
                for (const type of page.data as readonly Json[]) {
                    if (typeof type.name !== 'string' || !TYPE_NAME.test(type.name)) throw incomplete('the catalog names a type in no form this version of gb writes as a file');
                    catalog.push(type);
                    types.set(String(type.typeId), type.name);
                }
                cursor = page.nextCursor ?? null;
            }
        }
        this.#write(['types.jsonl'], catalog.map((type) => `${jsonText(type)}\n`).join(''));

        let settled = false;
        for (let round = 0; round < TRIES && !settled; round += 1) {
            const { moved, types: touched, classes } = await this.#follow();
            // What the units rest on moved: the types it names are read again, every one where the classes moved.
            state.types = state.types.filter((name) => !classes && ![...touched].some((id) => types.get(id) === name));
            const whole = [...new Set(types.values())].every((name) => state.types.includes(name));
            const refused = await this.#documents();
            if (round > 0 && moved === 0 && !classes) {
                if (refused.length > 0) throw incomplete(`${refused.length} documents the feed names could not be read: what this caller may read changed; run the same command again`);
                settled = whole;
                if (settled) break;
            }
            await this.#records(types);
        }
        return this.#finish(settled, types.size > 0 ? [...new Set(types.values())] : []);
    }

    /** The documents' files made of the parts read, each file's lines counted and digested, the manifest, and the state and the parts gone. */
    #finish(settled: boolean, types: readonly string[]): Json {
        const state = this.#state;
        const unread = types.filter((name) => !state.types.includes(name));
        const missing = Object.entries(state.documents).filter(([id, { changes }]) => !existsSync(this.#path(PARTS, `${id}.${changes}.json`)));
        if (unread.length + missing.length > 0) throw incomplete(`${missing.length} documents and ${unread.length} types changed each time they were read: run the same command again`);
        written(unwritable("a file of --out's folder"), () => {
            // A type renamed or gone since an earlier run wrote it, or a file that run did not end: no part of the project as it stands.
            if (existsSync(this.#path('records'))) for (const file of readdirSync(this.#path('records'))) if (!types.includes(file.replace(/\.jsonl$/u, ''))) rmSync(this.#path('records', file));
            rmSync(this.#path('documents'), { recursive: true, force: true });
            mkdirSync(this.#path('documents'), { recursive: true, mode: 0o700 });
            for (const [id, { space, changes }] of Object.entries(state.documents).sort(([a], [b]) => (a < b ? -1 : 1))) {
                appendFileSync(this.#path('documents', `${space}.jsonl`), `${readFileSync(this.#path(PARTS, `${id}.${changes}.json`), 'utf8')}\n`, { mode: 0o600 });
            }
        });
        const files: Record<string, { readonly lines: number; readonly sha256: string }> = {};
        for (const name of ['spaces.jsonl', 'types.jsonl', ...['conversations', 'documents', 'records'].flatMap((folder) => (existsSync(this.#path(folder))
            ? readdirSync(this.#path(folder)).filter((file) => file.endsWith('.jsonl')).sort().map((file) => `${folder}/${file}`) : []))]) {
            files[name] = digested(this.#path(name));
        }
        const modes = new Set(this.#presentations.filter(isObject).map((presentation) => String(presentation.effective)));
        const manifest = {
            format: EXPORT_FORMAT, cli: this.#ask.version, endpoint: state.endpoint, project: state.project, asker: state.asker, endUser: state.endUser,
            consent: state.consent, presented: [...modes].sort(), began: state.began, ended: new Date(this.#ask.now()).toISOString(),
            // False where the project went on changing past the last time its feed was followed: what is written was read whole, not at one instant.
            settled, spaces: state.spaces.length, documents: Object.keys(state.documents).length, deletedMeanwhile: state.deleted, types: types.length,
            conversations: Object.keys(state.conversations).length, files,
        };
        this.#write(['manifest.json'], `${JSON.stringify(manifest, null, 2)}\n`);
        written(unwritable("--out's state"), () => {
            rmSync(this.#path(PARTS), { recursive: true, force: true });
            rmSync(this.#path(STATE), { force: true });
        });
        return manifest;
    }

    get presentations(): readonly unknown[] { return this.#presentations; }
}

/** A file's lines and its SHA-256, read a piece at a time: a file may pass what one read takes. */
function digested(path: string): { readonly lines: number; readonly sha256: string } {
    const hash = createHash('sha256');
    const piece = Buffer.alloc(1 << 20);
    let lines = 0;
    const file = openSync(path, 'r');
    try {
        for (let read = readSync(file, piece); read > 0; read = readSync(file, piece)) {
            const bytes = piece.subarray(0, read);
            hash.update(bytes);
            for (let at = bytes.indexOf(0x0a); at !== -1; at = bytes.indexOf(0x0a, at + 1)) lines += 1;
        }
    } finally {
        closeSync(file);
    }
    return { lines, sha256: hash.digest('hex') };
}

/** Whether a unit's row leaves statements out: more than one source, or a list behind its front. */
const hasPast = (unit: Json): boolean => Number(unit.sources) > 1
    || ['ended', 'challenged', 'earlier', 'corrected', 'proposed', 'planned', 'unplaced', 'undecided'].some((list) => unit[list] !== undefined);

/** A record of a unit by its id, the first its row names: its history's name; null where it names none. */
function recordOf(unit: Json): unknown {
    const front = Object.values(isObject(unit.front) ? unit.front : {}).flat() as Json[];
    const said = [...front, ...(isObject(unit.occurrence) ? [unit.occurrence] : [])].flatMap((value) => (value.said_by as Json[] | undefined ?? []).map((by) => by.id));
    const listed = Object.values(unit).flatMap((list) => (isObject(list) && Array.isArray(list.newest) ? list.newest as unknown[] : []));
    return [...said, ...listed][0] ?? null;
}

/** A message as a line: its text and its answer's in clear where the page let values out, the lists of values gone, the tags held back named. */
function messageLine(message: Json): Json {
    const values = new Values();
    const bare = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(bare);
        if (!isObject(value)) return value;
        const { values: list, ...rest } = value;
        if (Array.isArray(list)) values.add(list);
        return Object.fromEntries(Object.entries(Array.isArray(list) ? rest : value).map(([name, member]) => [name, bare(member)]));
    };
    return values.line(bare(message) as Json);
}

/** The folder as an export takes it: a new one, an empty one, or an unfinished export of the same project, caller and consent. */
function stateIn(ask: ExportAsk): State {
    const refused = unwritable("--out's folder");
    written(refused, () => mkdirSync(ask.out, { recursive: true, mode: 0o700 }));
    const names = written(refused, () => (statSync(ask.out).isDirectory() ? readdirSync(ask.out) : ['']));
    if (names.includes('manifest.json')) usage('--out names a finished export: give a new folder');
    const fresh: State = { format: `${EXPORT_FORMAT} state`, endpoint: ask.endpoint, project: ask.project, asker: ask.asker, endUser: ask.endUser, consent: ask.consent,
        began: new Date(ask.now()).toISOString(), spaces: [], cursors: [], documents: {}, deleted: 0, types: [], conversations: {} };
    if (names.length === 0) {
        written(refused, () => chmodSync(ask.out, 0o700));
        return fresh;
    }
    if (!names.includes(STATE)) usage('--out names a folder that holds something else: give a new folder, or an empty one');
    let kept: State;
    try {
        kept = JSON.parse(readFileSync(join(ask.out, STATE), 'utf8')) as State;
    } catch {
        return usage("--out's state does not read: give a new folder");
    }
    const other = (['format', 'endpoint', 'project', 'asker', 'endUser', 'consent'] as const).filter((member) => kept[member] !== fresh[member]);
    if (other.length > 0) usage(`--out holds an unfinished export of another ${other.join(', ')}: run it as it was begun, or give a new folder`);
    return kept;
}

/** An export run to its end, or on from where its folder stopped: its manifest. */
export async function exportProject(ask: ExportAsk): Promise<{ readonly manifest: Json; readonly presentations: readonly unknown[] }> {
    const state = stateIn(ask);
    writeStateFile(join(ask.out, STATE), state, unwritable("--out's state"));
    const exporter = new Exporter(ask, state);
    const manifest = await exporter.run();
    return { manifest, presentations: exporter.presentations };
}

/** What an export asks through on a credential, and the clock it waits by: the SDK's client and the system's, unless its caller gives others. */
export type ExportOver = (credential: Credential | null) => Pick<ExportAsk, 'client' | 'now' | 'sleep'>;
const overTheSdk = (ctx: Context): ExportOver => (credential) => {
    const client = clientOf(ctx, credential, { seals: true });
    const { signal } = ctx.io;
    return {
        client: { call: (operationId, input) => client.call(operationId as 'toolRead', input as never, { signal }) }, now: clockOf(ctx.io.env),
        sleep: (ms) => new Promise<void>((done) => {
            const timer = setTimeout(done, ms);
            signal.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true });
        }),
    };
};

/** `gb export --out <folder> [--project <projectId>] [--consent masked|clear] [--end-user <id>]`. */
export async function runExport(ctx: Context, line: { readonly tokens: readonly string[]; readonly at: readonly number[] }, version: string, over = overTheSdk(ctx)): Promise<number> {
    const parsed = idsHeld(parseFlags(line.tokens, EXPORT_FLAGS, line.at));
    if (parsed.positionals.length > 0) usage('gb export takes no argument: its folder goes after --out');
    const text = (flag: string): string | null => { const value = parsed.flags.get(flag); return typeof value === 'string' ? value : null; };
    const out = text('out');
    if (out === null || out === '' || out === '-') usage('gb export --out <folder>: a new folder, or an empty one');
    const consent = text('consent') ?? 'masked';
    if (consent !== 'masked' && consent !== 'clear') usage('--consent is masked or clear');
    const project = text('project') ?? ctx.manifest?.project ?? null;
    if (project === null || !MINTED_PROJECT_ID.test(project)) usage('gb export --project <projectId>, or a folder whose manifest names it (gb init)');
    const credential = await credentialFor(ctx, OPERATIONS.toolRead as ClientOperation);
    const say = printDiagnostic(ctx.io.streams);
    const { manifest, presentations } = await exportProject({
        ...over(credential), out: isAbsolute(out) ? out : resolve(ctx.io.cwd, out), endpoint: ctx.profile.endpoint, project, asker: writerOf(credential), endUser: text('end-user'), consent, version,
        patient: !ctx.globals.has('no-retry'), signal: ctx.io.signal,
        say: (words) => { if (ctx.format === 'text') say`gb export: ${whole(words)}`; },
    });
    const { files, ...told } = manifest;
    printResult(ctx.io.streams, ctx.format, { ...told, files: Object.keys(files as Json).length });
    printClearSteps(ctx.io.streams, presentations);
    return EXIT.ok;
}
