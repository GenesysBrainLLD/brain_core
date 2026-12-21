// The benchmark's runner for the sets of single texts -- the corpus, the gold set, the detection set's two parts, the class cases, a lot
// of real documents where named (lot.ts) -- in two steps, so that every count is made again from what the model gave, without it:
//   ./tools/node tools/masking-benchmark/run.ts measure --socket <path> --runtime '<runtime string>' --out <new dir> --set <name>...
//   ./tools/node tools/masking-benchmark/run.ts score --out <dir> --set <name>... [--commit <sha>] [--weights <dir>]
//   ./tools/node tools/masking-benchmark/run.ts documents --out <dir> [--documents <file.json>], or groups --out <dir> (GB_MASKING_LOT)
//   ./tools/node tools/masking-benchmark/run.ts tables --socket <path> --runtime '<runtime string>' --out <dir> --repeat <n> (GB_MASKING_LOT)
// MEASURE (TABLES) writes a line a text of <dir>/maskings/<set>.jsonl (tables.jsonl) on the pinned runtime, its masking or the route's
// refusal, its round trip and its sha256; SCORE reads them against the truth into <dir>/results.json and summary.md; DOCUMENTS and GROUPS
// read what documents.real.ts and lotGroups.real.ts kept. The instrument's controls run before either: one not as planted writes no
// result and exits 2, as a reading does that misses its control's two surfaces, holds a page not aligned or a document not whole.

import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { capOf } from '../../services/masker/src/codec/content.ts';
import { createNer } from '../../services/masker/src/ner/adapter.ts';
import { NER_CONFIGURATION } from '../../services/masker/src/ner/model.ts';
import type { MaskedSpan } from '../../services/masker/src/pipeline/mask.ts';
import type { NerPort, NerSpan } from '../../services/masker/src/ner/port.ts';
import type { EntityType, NameType } from '../../services/masker/src/entities.ts';
import { score as scoreCorpus } from '../../services/masker/src/testing/corpus/score.ts';
import { rebuild } from '../../services/masker/src/testing/gold/score.ts';
import type { ClassCase } from './cases.ts';
import { decodeMasked, escapeLiterals } from '../../packages/gbtag/src/index.ts';
import { invokedAsScript } from '../script.ts';
import { failedControls, instrumentControls, type Control } from './controls.ts';
import { addInkwell, emptyInkwell, inkwellOf, partsLeftOf, surfacesOf, type InkwellCounts } from './inkwell.ts';
import { measure } from './measure.ts';
import { emptyTally, roundTrip, tallyDifferences, type Difference, type DifferenceTally, type RoundTrip } from './roundTrip.ts';
import { corpusPredictions, scoreSet, type SetScore } from './score.ts';
import { classPages, corpusDocuments, goldLike, SET_NAMES, textsOf, type ClassPage, type SetName, type SetText } from './sets.ts';
import { summaryOf } from './summary.ts';
import { beyondOf, groupsOf, spansOverEntities, writtenAgain, type MaskingOf } from './groups.ts';
import { overTwoRowsOf, partsOf, rowValuesOf } from './parts.ts';
import { addDates, addTypes, datesOf, emptyDates, emptyTypes, typeRowsOf, type DateCounts, type DateRow, type TypeCounts, type TypeRow } from './types.ts';
import { builderDocuments, plantedDocument, readDocument, type DocumentTruth, type PageMasking } from './documents.ts';
import { LOT_FOLDER, READINGS_FILE, readLot, readReadings, withReadings, type Lot } from './lot.ts';
import { pageId, scoreLot, type LotScore, type PageLine } from './lotScore.ts';
import { groupsReport, runOf } from './lotGroups.ts';
import { rowTextsOf, scoreTables, type TableLine } from './tables.ts';

/** The bound of one request to the runtime: generous, as the gold runner's. */
const REQUEST_TIMEOUT_MS = 120_000;

/** What MEASURE writes of a text. */
export type Line = {
    readonly id: string;
    readonly sha256: string;
    readonly refused: string | null;
    readonly masked: string | null;
    readonly namespace: string | null;
    /** start, end, type, tag, source */
    readonly spans: ReadonlyArray<readonly [number, number, string, string, string]>;
    /** start, end, type, score, reading */
    readonly model: ReadonlyArray<readonly [number, number, string, number, string]>;
    readonly counts: unknown;
    readonly identities: number;
    /** The known identities handed with the text: those a case's earlier pages claimed, for a case that carries the route's registry. */
    readonly knownGiven?: number;
    /** Those identities, each its id and the type handed, as the masker was handed them, before the page's own claims. */
    readonly known?: ReadonlyArray<readonly [string, string]>;
    readonly roundTrip: RoundTrip | null;
    readonly ms: number;
    /** Of each span, what it was read as and every category a masked reading over it is of (pipeline/mask.ts, MaskedSpan). */
    readonly readings?: ReadonlyArray<readonly [string | null, readonly string[]]>;
    /** Where mask()'s time went, by stage, in milliseconds (MaskTimings); null where the model never read the text. */
    readonly timings?: Readonly<Record<string, number>> | null;
};

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The known types a class page is masked with, by identity's id: for a case whose pages carry the route's registry (cases.ts, `registry`),
 * the name identities its earlier pages claimed, as the route hands the masker the project's known names; undefined for any other text. A
 * copy: the page's own claims, added after it is masked, are no part of what it was handed.
 */
export function registryOf(claims: ReadonlyMap<string, ReadonlyMap<string, NameType>>, t: SetText): ReadonlyMap<string, NameType> | undefined {
    if (!('case' in t) || (t as ClassPage).case.registry !== true) return undefined;
    return new Map(claims.get((t as ClassPage).case.id) ?? []);
}

/** A page's name identities added to its case's registry, the first claim of an identity kept: a claim returns the saved type. */
export function claimed(claims: Map<string, Map<string, NameType>>, t: SetText, identities: ReadonlyArray<{ readonly id: string; readonly class: string; readonly type: string }>): void {
    const id = (t as ClassPage).case.id;
    const registry = claims.get(id) ?? new Map<string, NameType>();
    for (const identity of identities) {
        if (identity.class === 'name' && !registry.has(identity.id)) registry.set(identity.id, identity.type as NameType);
    }
    claims.set(id, registry);
}

function argsOf(argv: readonly string[]): { readonly command: string; readonly options: Map<string, string[]> } {
    const [command = '', ...rest] = argv;
    const options = new Map<string, string[]>();
    for (let i = 0; i < rest.length; i += 2) {
        const key = rest[i]!;
        const value = rest[i + 1];
        if (!key.startsWith('--') || value === undefined) throw new Error(`${key}: an option and its value`);
        options.set(key.slice(2), [...(options.get(key.slice(2)) ?? []), value]);
    }
    return { command, options };
}

const one = (options: Map<string, string[]>, key: string): string => {
    const v = options.get(key);
    if (v === undefined || v.length !== 1) throw new Error(`--${key}: once`);
    return v[0]!;
};

/** What the runtime says it is, read before the first text. */
export function health(socketPath: string): Promise<Record<string, unknown> | null> {
    return new Promise((resolve) => {
        const request = http.request({ socketPath, path: '/health', method: 'GET', agent: false, timeout: 10_000 }, (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('end', () => {
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
                } catch {
                    resolve(null);
                }
            });
        });
        request.on('timeout', () => request.destroy());
        request.on('error', () => resolve(null));
        request.end();
    });
}

/** The runtime's identity, or the refusal: it must be the runtime string the run names and the pinned configuration. */
export async function checkedRuntime(socketPath: string, runtime: string): Promise<Record<string, unknown>> {
    const answer = await health(socketPath);
    const identity = answer?.identity as Record<string, unknown> | undefined;
    if (identity === undefined || identity.runtime !== runtime || identity.configuration !== NER_CONFIGURATION) {
        throw new Error(`the runtime's identity is refused: it reports ${JSON.stringify(answer)}`);
    }
    return identity;
}

/** What a measure keeps of what ran it: the runtime's identity, Node's versions, the commit of the code in `dir` and whether its tracked files differ from it. */
export function runtimeRecord(identity: Record<string, unknown>, dir: string = import.meta.dirname): string {
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
    const changed = git('status', '--porcelain', '--untracked-files=no') !== '';
    return `${JSON.stringify({ identity, node: process.version, unicode: process.versions.unicode, commit: git('rev-parse', 'HEAD'), changed }, null, 1)}\n`;
}

/** What MEASURE writes of one text's masking: `known`, the identities handed with it where a registry was. */
function measuredLine(id: string, text: string, m: Awaited<ReturnType<typeof measure>>, known: ReadonlyMap<string, NameType> | undefined, started: number): Line {
    return {
        id, sha256: sha256(text), refused: m.refused, masked: m.result?.masked ?? null, namespace: m.result?.namespace ?? null,
        spans: m.spans.map((s) => [s.start, s.end, s.type, s.tag, s.source] as const),
        model: m.model.map((s) => [s.start, s.end, s.type, s.score, s.category] as const),
        counts: m.result?.counts ?? null, identities: m.result?.identities.length ?? 0, knownGiven: known?.size ?? 0, ...(known === undefined ? {} : { known: [...known] }),
        roundTrip: m.result === null ? null : roundTrip(text, m.result, m.spans),
        ms: Math.round(performance.now() - started),
        readings: m.spans.map((s) => [s.category ?? null, [...(s.cats ?? [])]] as const), timings: m.timings,
    };
}

/** The set of a lot of real documents: measured and scored where named, its folder GB_MASKING_LOT's (lot.ts). */
export const LOT_SET = 'lot';
/** The name a score gives a lot's tables measured whole and row by row (tables.jsonl), read only where named. */
export const TABLES = 'tables';

function lotFolder(): string {
    const folder = process.env[LOT_FOLDER];
    if (folder === undefined || folder === '') throw new Error(`${LOT_FOLDER} names no folder: the lot's set reads its documents from there`);
    return folder;
}

/**
 * A lot's pages through the masker, each document's in turn: a page after the first is handed the name identities its earlier pages
 * claimed, the first claim kept, as the route hands a document's later pages its earlier ones'.
 */
export async function measureLot(lot: Lot, ner: NerPort, file: string): Promise<void> {
    const t0 = performance.now();
    for (const doc of lot.documents) {
        const known = new Map<string, NameType>();
        for (const [k, page] of doc.pages.entries()) {
            const started = performance.now();
            const handed = new Map(known);
            const m = await measure(page.text, ner, { id: pageId(doc.id, k), knownTypes: handed });
            for (const i of m.result?.identities ?? []) if (i.class === 'name' && !known.has(i.id)) known.set(i.id, i.type as NameType);
            appendFileSync(file, `${JSON.stringify({ ...measuredLine(pageId(doc.id, k), page.text, m, handed, started), start: page.start, length: page.text.length })}\n`);
        }
    }
    process.stdout.write(`${LOT_SET}: ${lot.documents.length} documents in ${((performance.now() - t0) / 1000).toFixed(1)} s\n`);
}

/**
 * A lot's tables read whole, a page at a time as the lot's measure reads them, and row by row (tables.ts), by turns `repeat` times, each
 * table's two ways in one order and then the other: a line a text of `file`, with its repetition, its way, its time and its stages'.
 */
export async function measureTables(lot: Lot, ner: NerPort, file: string, repeat: number): Promise<void> {
    for (let k = 0; k < repeat; k++) {
        for (const table of lot.tables) {
            const doc = lot.documents.find((d) => d.id === table.document)!;
            for (const way of k % 2 === 0 ? ['whole', 'rows'] as const : ['rows', 'whole'] as const) {
                const texts = way === 'whole' ? doc.pages.map((p, i) => ({ index: i, text: p.text, at: { start: p.start, length: p.text.length } }))
                    : rowTextsOf(doc, table).filter((r) => r.text !== '').map((r) => ({ index: r.record, text: r.text, at: {} }));
                const known = new Map<string, NameType>();
                for (const t of texts) {
                    const started = performance.now();
                    const handed = way === 'whole' ? new Map(known) : undefined;
                    const m = await measure(t.text, ner, { id: `${doc.id}/${way}/${t.index}`, clock: () => performance.now(), ...(handed === undefined ? {} : { knownTypes: handed }) });
                    if (handed !== undefined) for (const i of m.result?.identities ?? []) if (i.class === 'name' && !known.has(i.id)) known.set(i.id, i.type as NameType);
                    appendFileSync(file, `${JSON.stringify({ repeat: k, table: doc.id, way, index: t.index, ...measuredLine(`${doc.id}/${way}/${t.index}`, t.text, m, handed, started), ...t.at })}\n`);
                }
            }
        }
        process.stdout.write(`tables: repetition ${k + 1} of ${repeat}\n`);
    }
}

/** What reads a set's texts, and the detection set's two parts' ids for the held-out part's control: the commands' own, or a lesson's. */
export type SetReader = { readonly texts: (set: SetName) => readonly SetText[]; readonly heldOut: (sets: readonly string[]) => ReturnType<typeof heldOutPart> };
const READER: SetReader = { texts: textsOf, heldOut: (sets) => heldOutPart(sets) };

/**
 * The sets a command reads, each named by --set, once each, and no other: none by default, the detection set's held-out part only where
 * named; `own` the command's names beside the sets (a lot, its tables). Else an error, before anything is read.
 */
export function namedSets(options: ReadonlyMap<string, readonly string[]>, own: readonly string[]): string[] {
    const named = options.get('set') ?? [];
    if (named.length === 0) throw new Error('--set: name each set to read; none is read by default');
    for (const s of named) if (!(SET_NAMES as readonly string[]).includes(s) && !own.includes(s)) throw new Error(`--set: ${s} is no set`);
    return [...new Set(named)];
}

/** The texts of the sets named, read by `reader` alone, each once: what a command measures or scores, and nothing beside. */
export function namedTexts(named: readonly string[], reader: SetReader): Map<SetName, readonly SetText[]> {
    return new Map(named.filter((s): s is SetName => (SET_NAMES as readonly string[]).includes(s)).map((s) => [s, reader.texts(s)] as const));
}

/**
 * A run's folder: a measure writes into one that holds no other run's maskings, a tables' measure into one that holds no other run's
 * tables, so that a run's results are its own.
 */
export function ownFolder(out: string, kind: 'maskings' | 'tables' = 'maskings'): void {
    const held = kind === 'maskings' ? existsSync(join(out, 'maskings')) && readdirSync(join(out, 'maskings')).length > 0 : existsSync(join(out, 'tables.jsonl'));
    if (held) throw new Error(`--out: ${out} holds another run's ${kind}; each run writes into its own folder`);
}

async function tablesCommand(options: Map<string, string[]>): Promise<void> {
    const out = one(options, 'out');
    const repeat = Number(one(options, 'repeat'));
    if (!Number.isInteger(repeat) || repeat < 1) throw new Error('--repeat: a whole number from 1');
    ownFolder(out, 'tables');
    const lot = readLot(lotFolder());
    const identity = await checkedRuntime(one(options, 'socket'), one(options, 'runtime'));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'runtime.json'), runtimeRecord(identity));
    writeFileSync(join(out, 'tables.jsonl'), '');
    await measureTables(lot, createNer({ endpoint: { socketPath: one(options, 'socket') }, runtime: one(options, 'runtime'), timeoutMs: REQUEST_TIMEOUT_MS }), join(out, 'tables.jsonl'), repeat);
}

async function measureCommand(options: Map<string, string[]>, reader: SetReader = READER): Promise<void> {
    const socketPath = one(options, 'socket');
    const runtime = one(options, 'runtime');
    const out = one(options, 'out');
    const sets = namedSets(options, [LOT_SET]) as Array<SetName | typeof LOT_SET>;
    ownFolder(out);
    const read = namedTexts(sets, reader);
    const lot = sets.includes(LOT_SET) ? readLot(lotFolder()) : null;
    const identity = await checkedRuntime(socketPath, runtime);
    mkdirSync(join(out, 'maskings'), { recursive: true });
    writeFileSync(join(out, 'runtime.json'), runtimeRecord(identity));
    const ner = createNer({ endpoint: { socketPath }, runtime, timeoutMs: REQUEST_TIMEOUT_MS });
    for (const set of sets) {
        const file = join(out, 'maskings', `${set}.jsonl`);
        writeFileSync(file, '');
        if (set === LOT_SET) {
            await measureLot(lot!, ner, file);
            continue;
        }
        const texts = read.get(set)!;
        const claims = new Map<string, Map<string, NameType>>();
        const t0 = performance.now();
        for (const [k, t] of texts.entries()) {
            const started = performance.now();
            const known = registryOf(claims, t);
            const m = await measure(t.text, ner, { id: t.id, ...(known === undefined ? {} : { knownTypes: known }) });
            if (known !== undefined) claimed(claims, t, m.result?.identities ?? []);
            appendFileSync(file, `${JSON.stringify(measuredLine(t.id, t.text, m, known, started))}\n`);
            if ((k + 1) % 50 === 0) process.stdout.write(`${set}: ${k + 1} of ${texts.length}, ${((performance.now() - t0) / 1000).toFixed(0)} s\n`);
        }
        process.stdout.write(`${set}: ${texts.length} texts in ${((performance.now() - t0) / 1000).toFixed(1)} s\n`);
    }
}

/** The lines of a set, by id. */
function linesOf(out: string, set: SetName | typeof LOT_SET): Map<string, Line> {
    const file = join(out, 'maskings', `${set}.jsonl`);
    const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Line);
    return new Map(lines.map((l) => [l.id, l]));
}

/**
 * The masked text the sets' scorer holds a text's spans to: the stored one, or, where the escape rewrote the text, the clear text with its
 * spans replaced by their tags -- the stored text holds the escaped literals, which the round trip reads, and the scorer reads the clear
 * text's offsets. That rebuilt text must be the stored one read back, else the spans scored are not the masking stored: refused.
 */
export function scoredMasked(text: string, line: Line): string {
    if (escapeLiterals(text) === text) return line.masked!;
    const rebuilt = rebuild(text, spansOf(line));
    if (decodeMasked(line.masked!, () => undefined) !== rebuilt) throw new Error(`${line.id}: the stored masked text, read back, is not the text under its spans`);
    return rebuilt;
}

const spansOf = (line: Line): MaskedSpan[] => line.spans.map(([start, end, type, tag, source]) => ({ start, end, type: type as EntityType, tag, source: source as MaskedSpan['source'] }));
const modelOf = (line: Line): NerSpan[] => line.model.map(([start, end, type, score, category]) => ({ start, end, type: type as NerSpan['type'], score, category: category as NerSpan['category'] }));

/** A set's round trips: the texts, those given back byte for byte, the pieces, and the differences in the published columns (roundTrip.ts). */
export type RoundTripCounts = DifferenceTally & {
    texts: number;
    identical: number;
    escapeKept: number;
    pieces: Record<string, number>;
    largestPiece: number;
};

export type SetResult = {
    readonly set: SetName;
    readonly texts: number;
    readonly refused: Record<string, number>;
    readonly score: SetScore;
    readonly inkwell: InkwellCounts;
    readonly inkwellRows: unknown[];
    readonly partsRows: unknown[];
    readonly roundTrip: RoundTripCounts;
    readonly roundTripRows: Array<{ readonly id: string } & Difference>;
    /** The names' tag types by origin, beside the model's type in context, and the dates (types.ts). */
    readonly types: TypeCounts;
    readonly typeRows: ReadonlyArray<{ readonly id: string } & TypeRow>;
    readonly dates: DateCounts;
    readonly dateRows: ReadonlyArray<{ readonly id: string } & DateRow>;
    readonly msTotal: number;
};

/**
 * The set's lines read against its texts: each text measured, as itself; a page of a case that carries the route's registry with the
 * identities it was handed recorded, for its names' types are read against them: an identity's id is its canonical's alone, so a tag
 * cannot say whether a registry was handed, and the types it handed are never inferred from the earlier pages' tags.
 */
function checkedLines(set: SetName, texts: readonly SetText[], lines: ReadonlyMap<string, Line>): void {
    for (const t of texts) {
        const line = lines.get(t.id);
        if (line === undefined) throw new Error(`${set}: ${t.id} was not measured`);
        if (line.sha256 !== sha256(t.text)) throw new Error(`${set}: ${t.id} was measured as another text`);
        if ('case' in t && (t as ClassPage).case.registry === true && (line.known === undefined || line.known.length !== line.knownGiven)) {
            throw new Error(`${set}: ${t.id} carries the route's registry, and its line records no identities handed`);
        }
    }
    if (lines.size !== texts.length) throw new Error(`${set}: ${lines.size} lines for ${texts.length} texts`);
}

export function scoreOf(set: SetName, texts: readonly SetText[], lines: ReadonlyMap<string, Line>): SetResult {
    checkedLines(set, texts, lines);
    const refused: Record<string, number> = {};
    const kept = texts.filter((t) => {
        const r = lines.get(t.id)!.refused;
        if (r !== null) refused[r] = (refused[r] ?? 0) + 1;
        return r === null;
    });
    const maskings = new Map(kept.map((t) => [t.id, { masked: scoredMasked(t.text, lines.get(t.id)!), spans: spansOf(lines.get(t.id)!) }]));
    const score = scoreSet(kept.map((t) => t.gold), maskings);
    const inkwell = emptyInkwell();
    const inkwellRows: unknown[] = [];
    const partsRows: unknown[] = [];
    const rt: RoundTripCounts = { texts: 0, identical: 0, escapeKept: 0, pieces: {}, largestPiece: 0, ...emptyTally() };
    const roundTripRows: Array<{ readonly id: string } & Difference> = [];
    const types = emptyTypes();
    const typeRows: Array<{ readonly id: string } & TypeRow> = [];
    const dates = emptyDates();
    const dateRows: Array<{ readonly id: string } & DateRow> = [];
    let msTotal = 0;
    for (const t of kept) {
        const line = lines.get(t.id)!;
        msTotal += line.ms;
        // The types and the dates, on the stored spans and the model's own, against the truth.
        const typed = { text: t.text, spans: spansOf(line), model: modelOf(line) };
        const rows = typeRowsOf(typed, t.gold.entities, new Map(line.known ?? []));
        addTypes(types, rows);
        for (const r of rows) if (r.mistyped || r.origin === 'detector-value') typeRows.push({ id: t.id, ...r });
        const read = datesOf(typed, t.gold.entities, t.gold.controls);
        addDates(dates, read);
        for (const d of read) dateRows.push({ id: t.id, ...d });
        const masking = { text: t.text, masked: scoredMasked(t.text, line), spans: spansOf(line), model: modelOf(line) };
        const surfaces = surfacesOf(masking, t.gold.entities);
        const parts = partsLeftOf(masking, t.gold.entities, inkwellOf(surfaces).flatMap((s) => s.left));
        addInkwell(inkwell, surfaces, parts);
        for (const s of inkwellOf(surfaces)) inkwellRows.push({ id: t.id, ...s });
        for (const part of parts) partsRows.push({ id: t.id, ...part });
        const r = line.roundTrip!;
        rt.texts++;
        if (r.identical) rt.identical++;
        if (r.escape) rt.escapeKept++;
        rt.pieces[String(r.pieces)] = (rt.pieces[String(r.pieces)] ?? 0) + 1;
        rt.largestPiece = Math.max(rt.largestPiece, r.largestPiece);
        tallyDifferences(rt, r.differences);
        for (const d of r.differences) roundTripRows.push({ id: t.id, ...d });
    }
    return { set, texts: texts.length, refused, score, inkwell, inkwellRows, partsRows, roundTrip: rt, roundTripRows, types, typeRows, dates, dateRows, msTotal };
}

/**
 * The score's own controls, run in every score beside the instrument's, class pages and their lines read through scoreOf as every set is:
 * a date of birth left in clear a leak of the case's truth; a registry's page typed by the identities it was handed, by its own reading
 * where none; the registry its earlier pages' first claims; a line of another text, or a registry's page that records none handed, refused.
 */
export function scoreControls(): Control[] {
    const page = (c: ClassCase, k: number): ClassPage => {
        const p = c.pages[k]!;
        return { id: `${c.id}/p${k + 1}`, text: p.text, class: c.class, case: c, page: k, gold: { id: `${c.id}/p${k + 1}`, form: '', text: p.text, shapes: [], entities: p.entities.map(({ start, end, type, surface }) => ({ start, end, type, surface })), controls: p.controls } };
    };
    const lineOf = (t: ClassPage, spans: Line['spans']): Line => ({
        id: t.id, sha256: sha256(t.text), refused: null, masked: rebuild(t.text, spans.map(([start, end, , tag]) => ({ start, end, tag }))), namespace: null, spans, model: [],
        counts: null, identities: 1, roundTrip: { escape: true, pieces: 1, largestPiece: 0, identical: true, differences: [] }, ms: 0,
    });
    const sheet = 'Name,DOB\nJane Roe,17/06/1988';
    const leak: ClassCase = { id: 'score-leak', class: 'sheet-separators', layout: 'plain', form: 'comma', pages: [{ text: sheet, controls: [], entities: [
        { start: 9, end: 17, type: 'PERSON', surface: 'Jane Roe' }, { start: 18, end: 28, type: 'DOB', surface: '17/06/1988' }] }] };
    const leakPage = page(leak, 0);
    const read = scoreOf('classes', [leakPage], new Map([[leakPage.id, lineOf(leakPage, [[9, 17, 'PERSON', '[PERSON_0123456789abcdef]', 'ner']])]]));
    const one = 'Jordan called.';
    const two = 'We flew to Jordan.';
    const known: ClassCase = { id: 'score-registry', class: 'type-without-context', layout: 'page-edge', registry: true, pages: [
        { text: one, controls: [], entities: [{ start: 0, end: 6, type: 'PERSON', surface: 'Jordan' }] }, { text: two, controls: [], entities: [{ start: 11, end: 17, type: 'LOCATION', surface: 'Jordan' }] }] };
    const [first, second] = [page(known, 0), page(known, 1)];
    const firstLine: Line = { ...lineOf(first, [[0, 6, 'PERSON', '[PERSON_0123456789abcdef]', 'ner']]), knownGiven: 0, known: [] };
    const secondLine = (known: ReadonlyArray<readonly [string, string]>): Line => ({ ...lineOf(second, [[11, 17, 'LOCATION', '[PERSON_0123456789abcdef]', 'ner']]), knownGiven: known.length, known });
    const typed = scoreOf('classes', [first, second], new Map([[first.id, firstLine], [second.id, secondLine([['0123456789abcdef', 'PERSON']])]]));
    const unhanded = scoreOf('classes', [first, second], new Map([[first.id, firstLine], [second.id, secondLine([])]]));
    // The registry a page is handed: its earlier pages' name identities, the first claim kept, a copy its own claims leave as it was.
    const claims = new Map<string, Map<string, NameType>>();
    claimed(claims, first, [{ id: 'a', class: 'name', type: 'PERSON' }, { id: 'b', class: 'tier3', type: 'AMOUNT' }]);
    const handed = registryOf(claims, second);
    claimed(claims, second, [{ id: 'a', class: 'name', type: 'LOCATION' }, { id: 'c', class: 'name', type: 'LOCATION' }]);
    const after = registryOf(claims, second);
    const refusedAs = (pages: readonly ClassPage[], lines: ReadonlyMap<string, Line>, reason: string): number => {
        try {
            scoreOf('classes', pages, lines);
            return 0;
        } catch (error) {
            return Number(String(error).includes(reason));
        }
    };
    const another = refusedAs([leakPage], new Map([[leakPage.id, { ...lineOf(leakPage, []), sha256: sha256('another text') }]]), 'was measured as another text');
    const unrecorded = refusedAs([first, second], new Map([[first.id, firstLine], [second.id, lineOf(second, [[11, 17, 'LOCATION', '[PERSON_0123456789abcdef]', 'ner']])]]), 'records no identities handed');
    return [
        { name: 'a class page\'s date of birth its stored masking left in clear is a leak of the case\'s own truth', expected: 1, got: read.score.total.entities === 2 ? read.score.total.leaked : -1 },
        { name: 'a page of a case carrying the route\'s registry types its name by the identities handed with it, mistyped against its sentence; its first page by its reading in context', expected: 1,
            got: typed.types.byOrigin['context:model'] === 1 ? typed.types.mistypedByOrigin.registry ?? 0 : -1 },
        { name: 'a page of a registry\'s case handed no identity is typed by its own reading in context, whatever its earlier page\'s tags', expected: 0, got: unhanded.types.byOrigin.registry ?? 0 },
        { name: 'a registry\'s page is handed its earlier pages\' name identities, the first claim kept, a copy its own claims leave as it was; any other text none', expected: 1,
            got: Number(handed?.size === 1 && handed.get('a') === 'PERSON' && after?.size === 2 && after.get('a') === 'PERSON' && registryOf(claims, leakPage) === undefined) },
        { name: 'a stored line whose text is not its page\'s is refused before any count', expected: 1, got: another },
        { name: 'a registry\'s page whose line records no identities handed is refused before any count', expected: 1, got: unrecorded },
    ];
}

/** The corpus's own scorer on the same maskings: the predicted type of a span is its tag's, a redaction its span's own (score.ts). */
function corpusScore(lines: ReadonlyMap<string, Line>) {
    const docs = corpusDocuments();
    return scoreCorpus(docs, corpusPredictions(docs, lines));
}

/** Per class: the counts of its pages, by layout; each group of one value's writings, by the tags over them; the text masked beyond the entities. */
function classesOf(pages: readonly ClassPage[], lines: ReadonlyMap<string, Line>) {
    const out: Record<string, unknown> = {};
    for (const cls of [...new Set(pages.map((p) => p.class))]) {
        const mine = pages.filter((p) => p.class === cls);
        const result = scoreOf('classes', mine, new Map(mine.map((p) => [p.id, lines.get(p.id)!])));
        const byLayout: Record<string, { pages: number; leaked: number; entities: number; falsePositives: number; mistyped: number }> = {};
        for (const layout of [...new Set(mine.map((p) => p.case.layout))]) {
            const these = mine.filter((p) => p.case.layout === layout);
            const r = scoreOf('classes', these, new Map(these.map((p) => [p.id, lines.get(p.id)!])));
            byLayout[layout] = { pages: these.length, entities: r.score.total.entities, leaked: r.score.total.leaked, falsePositives: r.score.falsePositives.total, mistyped: r.score.total.mistyped };
        }
        const maskingOf: MaskingOf = (id) => {
            const line = lines.get(id);
            return line === undefined || line.refused !== null ? null : { spans: spansOf(line), differences: line.roundTrip?.differences ?? [] };
        };
        const { groups, joins } = groupsOf([...new Set(mine.map((p) => p.case))], maskingOf);
        const casePages = mine.map((p) => ({ id: p.id, page: p.case.pages[p.page]! }));
        const partPages = mine.map((p) => ({ id: p.id, case: p.case, page: p.case.pages[p.page]! }));
        out[cls] = {
            result, byLayout, groups, joins, again: writtenAgain(groups), beyond: beyondOf(casePages, maskingOf), spans: spansOverEntities(casePages, maskingOf),
            // By part: the row's own cases, the positive controls and the comparisons apart (cases.ts, `role`); the row's value inside its cases.
            parts: partsOf(partPages, maskingOf), rowValues: rowValuesOf(cls, partPages, maskingOf), overTwoRows: overTwoRowsOf(partPages, maskingOf),
        };
    }
    return out;
}

/**
 * The detection set's two parts' ids for the held-out part's own control, read only where that part is scored: the control guards its
 * reading, and a run that scores it not reads it not -- where the part is closed (its mode, a sandbox's rule) such a run is still scored.
 */
export function heldOutPart(sets: readonly string[]): { readonly dev: readonly string[]; readonly heldOut: readonly string[] } | null {
    if (!sets.includes('detection-held-out')) return null;
    return { dev: goldLike('detection-dev').cases.map((c) => c.id), heldOut: goldLike('detection-held-out').cases.map((c) => c.id) };
}

/**
 * A lot's scores from its pages' lines: as its answers write it (`lot`), and where a file of its readings is named (READINGS_FILE), as the
 * readings read it (`lot-read`): every count both ways.
 */
export function lotScores(lot: Lot, lines: ReadonlyMap<string, PageLine>, readings: string | undefined): Record<string, LotScore> {
    const out: Record<string, LotScore> = { [LOT_SET]: scoreLot(lot, lines) };
    if (readings !== undefined && readings !== '') out[`${LOT_SET}-read`] = scoreLot(withReadings(lot, readReadings(readings)), lines);
    return out;
}

async function scoreCommand(options: Map<string, string[]>, reader: SetReader = READER): Promise<number> {
    const out = one(options, 'out');
    const named = namedSets(options, [LOT_SET, TABLES]);
    const read = namedTexts(named, reader);
    const sets = [...read.keys()];
    const lot = named.includes(LOT_SET);
    const tables = named.includes(TABLES);
    for (const file of [...named.filter((s) => s !== TABLES).map((s) => join(out, 'maskings', `${s}.jsonl`)), ...(tables ? [join(out, 'tables.jsonl')] : [])]) {
        if (!existsSync(file)) throw new Error(`--set: ${file} was not measured`);
    }
    const controls = [...await instrumentControls(reader.heldOut(sets)), ...scoreControls()];
    const failed = failedControls(controls);
    if (failed.length > 0) {
        process.stderr.write(`the instrument's controls are not as planted, no result is written: ${JSON.stringify(failed)}\n`);
        return 2;
    }
    const results: Record<string, unknown> = {};
    for (const set of sets) {
        const lines = linesOf(out, set);
        const texts = read.get(set)!;
        results[set] = scoreOf(set, texts, lines);
        if (set === 'corpus') results['corpus-scorer'] = corpusScore(lines);
        if (set === 'classes') results['classes-by-class'] = classesOf(classPages(), lines);
    }
    if (lot) Object.assign(results, lotScores(readLot(lotFolder()), linesOf(out, LOT_SET), process.env[READINGS_FILE]));
    if (tables) results.tables = scoreTables(readLot(lotFolder()), readFileSync(join(out, 'tables.jsonl'), 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as TableLine));
    const runtime = JSON.parse(readFileSync(join(out, 'runtime.json'), 'utf8')) as unknown;
    const run = { runtime, commit: options.get('commit')?.[0] ?? null, weights: options.get('weights')?.[0] ?? null, controls, sets: lot ? [...sets, ...(results[`${LOT_SET}-read`] === undefined ? [LOT_SET] : [LOT_SET, `${LOT_SET}-read`])] : sets };
    writeFileSync(join(out, 'results.json'), `${JSON.stringify({ run, results }, null, 1)}\n`);
    writeFileSync(join(out, 'summary.md'), summaryOf(run, results));
    return 0;
}

/**
 * The control's surfaces, by the document they stand in: the planted document's (documents.ts, plantedDocument), a company and a town
 * whose names are common words, masked on its first page and left by the masker's own rules on its second -- the INKWELL class on
 * purpose, in no defect of the masker's, so that no fix of the masker takes the control away.
 */
export const DOCUMENT_CONTROL: Readonly<Record<string, readonly string[]>> = {
    'planted-case': ['apple', 'reading'],
};

/** What documents.real.ts stored of a page (document-pages.jsonl): the route's masked text, the benchmark's masking, the route's round trip. */
export type StoredPage = {
    readonly document: string; readonly page: number; readonly route: string; readonly masked: string | null; readonly spans: Line['spans']; readonly model: Line['model'];
    readonly routeRoundTrip?: Omit<RoundTrip, 'largestPiece'> & { readonly aligned: boolean };
    /** The route's own value of each tag of its masked text, decoded with the Space's key, and the places of those held too_long (documents.ts,
     * alignmentOf), where the store holds them. */
    readonly routeValues?: ReadonlyArray<string | null>;
    readonly routePastCap?: readonly number[];
};

/** The documents read from their stored pages: each reading, the planted document's control, and every reason the reading is no measure. */
export type StoredReading = {
    readonly readings: Record<string, unknown>;
    readonly found: Record<string, string[]>;
    readonly missing: string[];
    readonly fiveMaskedEverywhere: number;
    readonly fiveNeverWholeInClear: number;
    readonly unaligned: string[];
    readonly incomplete: string[];
    /** Documents with a page stored without the route's round trip: its differences are not measured, so the reading is none. */
    readonly withoutRoundTrip: string[];
};

/**
 * The documents read from what documents.real.ts stored, page by page, against their truths (`five`: the documents of a file beside the
 * builder's nine, the five, whose surfaces two counts of their own read). A document is read whole or not at all.
 */
export function readStored(truths: readonly DocumentTruth[], stored: readonly StoredPage[], five: boolean): StoredReading {
    const readings: Record<string, unknown> = {};
    const found: Record<string, string[]> = {};
    let fiveMaskedEverywhere = 0;
    let fiveNeverWholeInClear = 0;
    const incomplete: string[] = [];
    const withoutRoundTrip: string[] = [];
    for (const doc of truths) {
        const pages = stored.filter((s) => s.document === doc.name).sort((a, b) => a.page - b.page);
        if (pages.length === 0) continue;
        // A document is read whole or not at all: a page missing from the store would renumber the pages after it.
        if (!pagesComplete(pages.map((s) => s.page), doc.pages.length)) {
            incomplete.push(doc.name);
            continue;
        }
        const maskings: PageMasking[] = pages.map((s) => ({
            text: doc.pages[s.page - 1]!, route: s.route, masked: s.masked ?? '',
            spans: s.spans.map(([start, end, type, tag, source]) => ({ start, end, type: type as EntityType, tag, source: source as MaskedSpan['source'] })),
            model: s.model.map(([start, end, type, score, category]) => ({ start, end, type: type as NerSpan['type'], score, category: category as NerSpan['category'] })),
            ...(s.routeValues === undefined ? {} : { routeValues: s.routeValues }),
            ...(s.routePastCap === undefined ? {} : { routePastCap: s.routePastCap }),
        }));
        const reading = readDocument(doc, maskings);
        // The route's own round trip, page by page: its dictionary opened with the Space's key, its differences read on the aligned spans.
        const trips = pages.flatMap((s) => (s.routeRoundTrip === undefined ? [] : [s.routeRoundTrip]));
        // Every page read carries its round trip, or the document's differences are not measured and a zero would stand for none read.
        if (trips.length !== pages.length) withoutRoundTrip.push(`${doc.name}: ${pages.length - trips.length} of ${pages.length} pages`);
        const tally = emptyTally();
        for (const r of trips) tallyDifferences(tally, r.differences);
        const routeRoundTrip = { pages: trips.length, identical: trips.filter((r) => r.identical).length, unaligned: trips.filter((r) => !r.aligned).length, pieces: [...new Set(trips.map((r) => r.pieces))].sort(), ...tally };
        readings[doc.name] = { ...reading, routeRoundTrip };
        const kind = Object.keys(DOCUMENT_CONTROL).find((k) => doc.name === k || doc.name.startsWith(`${k}-`));
        if (kind !== undefined) {
            const surfaces = new Set(reading.inkwell.map((s) => s.surface.toLowerCase()));
            found[doc.name] = DOCUMENT_CONTROL[kind]!.filter((s) => surfaces.has(s));
        }
        if (five && !doc.name.match(/^(contract|statement|report|planted)-/)) {
            fiveMaskedEverywhere += reading.maskedEverywhere;
            fiveNeverWholeInClear += reading.neverWholeInClear;
        }
    }
    const unaligned = Object.entries(readings).flatMap(([name, r]) => (r as { unaligned: readonly number[] }).unaligned.map((page) => `${name} p${page}`));
    const missing = Object.entries(found).flatMap(([name, list]) => {
        const kind = Object.keys(DOCUMENT_CONTROL).find((k) => name === k || name.startsWith(`${k}-`))!;
        return DOCUMENT_CONTROL[kind]!.filter((s) => !list.includes(s)).map((s) => `${name}: ${s}`);
    });
    return { readings, found, missing, fiveMaskedEverywhere, fiveNeverWholeInClear, unaligned, incomplete, withoutRoundTrip };
}

/**
 * The documents' reading's own controls, beside the instrument's, stored documents read through readStored: every page's round trip read,
 * a page without it its document no measure; a page whose round trip does not align counted; the five's own counts on their documents
 * alone; a planted document whose INKWELL holds none of the control's surfaces, no measure; a value past its cap beside a held name, read.
 */
export function documentControls(): Control[] {
    const text = 'Pay Ada Lovelace now.';
    const doc: DocumentTruth = { name: 'control-round-trip', sourceDoc: 'pdf_0000000000000009', pages: [text, text], known: [{ surface: 'Ada Lovelace', type: 'PERSON', person: 'Ada Lovelace' }], sentinel: 'x' };
    const span = [4, 16, 'PERSON', '[PERSON_0123456789abcdef]', 'ner'] as const;
    const trip = (decoded: string): NonNullable<StoredPage['routeRoundTrip']> => ({
        escape: true, pieces: 1, identical: decoded === 'Ada Lovelace', aligned: true,
        differences: decoded === 'Ada Lovelace' ? [] : [{ kind: 'first-form', start: 4, end: 16, clear: 'Ada Lovelace', decoded, clearBytes: 12, decodedBytes: Buffer.byteLength(decoded) }],
    });
    const page = (n: number, routeRoundTrip?: NonNullable<StoredPage['routeRoundTrip']>): StoredPage => ({
        document: doc.name, page: n, route: 'Pay [PERSON_fedcba9876543210] now.', masked: 'Pay [PERSON_0123456789abcdef] now.', spans: [span], model: [],
        ...(routeRoundTrip === undefined ? {} : { routeRoundTrip }),
    });
    const whole = readStored([doc], [page(1, trip('Ada Lovelace')), page(2, trip('Ada'))], false);
    const read = whole.readings[doc.name] as { routeRoundTrip: { pages: number; identical: number; defects: number; byFirstForm: Record<string, number> } };
    const without = readStored([doc], [page(1, trip('Ada Lovelace')), page(2)], false);
    // The five's counts, on a document of the five's and on a builder's contract of the same pages: "Brightwater" masked at every
    // occurrence, "Ada" (the second page's span) too; "Ada Lovelace" masked in part on the second page, never whole in clear; "Northgate" in
    // clear there. Its second page's round trip does not align.
    const pagesOfFive = ['Ada Lovelace met Brightwater and Northgate.', 'Ada Lovelace saw Brightwater, not Northgate.'];
    const spansOfFive: ReadonlyArray<ReadonlyArray<readonly [number, number, string, string]>> = [
        [[0, 12, 'PERSON', '0000000000000001'], [17, 28, 'ORGANIZATION', '0000000000000002'], [33, 42, 'ORGANIZATION', '0000000000000003']],
        [[0, 3, 'PERSON', '0000000000000001'], [17, 28, 'ORGANIZATION', '0000000000000002']],
    ];
    const truthOfFive = (name: string): DocumentTruth => ({ name, sourceDoc: 'pdf_000000000000000c', pages: pagesOfFive, known: [{ surface: 'Ada Lovelace', type: 'PERSON', person: 'Ada Lovelace' }], sentinel: 'x' });
    const storedOfFive = (name: string): StoredPage[] => pagesOfFive.map((text, k) => {
        const tagged = (root: string) => rebuild(text, spansOfFive[k]!.map(([start, end, type, id]) => ({ start, end, tag: `[${type}_${root}${id.slice(1)}]` })));
        return {
            document: name, page: k + 1, route: tagged('f'), masked: tagged('0'), spans: spansOfFive[k]!.map(([start, end, type, id]) => [start, end, type, `[${type}_${id}]`, 'ner'] as const), model: [],
            routeRoundTrip: { escape: true, pieces: 1, identical: true, aligned: k === 0, differences: [] },
        };
    });
    const five = readStored([truthOfFive('control-five'), truthOfFive('contract-control'), truthOfFive('planted-case-control')],
        [...storedOfFive('control-five'), ...storedOfFive('contract-control'), ...storedOfFive('planted-case-control')], true);
    // A page whose route holds a value past its family's cap touching a held name, as its line stores it: the name proves the border.
    const nines = '9'.repeat(capOf('AMOUNT') + 1);
    const capped: StoredPage = {
        document: 'control-past-cap', page: 1, route: 'Paid [AMOUNT_fedcba9876543210_1][PERSON_fedcba9876543210] now.', masked: 'Paid [AMOUNT_0123456789abcdef_1][PERSON_0123456789abcdef] now.',
        spans: [[5, 5 + nines.length, 'AMOUNT', '[AMOUNT_0123456789abcdef_1]', 'detector'], [5 + nines.length, 9 + nines.length, 'PERSON', '[PERSON_0123456789abcdef]', 'ner']], model: [],
        routeValues: [null, 'Dana'], routePastCap: [0], routeRoundTrip: { escape: true, pieces: 1, identical: false, aligned: true, differences: [] },
    };
    const pastCap = readStored([{ name: 'control-past-cap', sourceDoc: 'pdf_000000000000000d', pages: [`Paid ${nines}Dana now.`], known: [], sentinel: 'x' }], [capped], false);
    return [
        { name: 'every stored page of a document is read with its round trip', expected: 2, got: whole.withoutRoundTrip.length === 0 ? read.routeRoundTrip.pages : -1 },
        { name: 'a page given back in another form is a first form, a defect, of its kind, beside a page given back whole', expected: 1,
            got: read.routeRoundTrip.identical === 1 && read.routeRoundTrip.byFirstForm['partial-name'] === 1 ? read.routeRoundTrip.defects : -1 },
        { name: 'a page stored without its round trip makes its document no measure', expected: 1, got: without.withoutRoundTrip.length },
        { name: 'a page whose route\'s round trip does not align is counted', expected: 1, got: (five.readings['control-five'] as { routeRoundTrip: { unaligned: number } }).routeRoundTrip.unaligned },
        { name: 'the five\'s surfaces masked at every occurrence (two), and never whole in clear (three), are counted on the five\'s documents, a builder\'s contract never', expected: 23,
            got: 10 * five.fiveMaskedEverywhere + five.fiveNeverWholeInClear },
        { name: 'a planted document whose INKWELL holds none of the control\'s surfaces makes the reading no measure', expected: 2, got: five.missing.length === 2 ? documentsExit(five) : -1 },
        { name: 'a stored page whose route holds a value past its family\'s cap touching a held name is read, the name proving the border', expected: 0,
            got: pastCap.readings['control-past-cap'] === undefined ? -1 : pastCap.unaligned.length },
    ];
}

async function documentsCommand(options: Map<string, string[]>): Promise<number> {
    const out = one(options, 'out');
    const controls = [...await instrumentControls(heldOutPart([])), ...documentControls()];
    if (failedControls(controls).length > 0) {
        process.stderr.write(`the instrument's controls are not as planted, no reading is written: ${JSON.stringify(failedControls(controls))}\n`);
        return 2;
    }
    const extra = options.get('documents')?.[0];
    const truths: DocumentTruth[] = [...builderDocuments(), plantedDocument(), ...(extra === undefined ? [] : JSON.parse(readFileSync(extra, 'utf8')) as DocumentTruth[])];
    const stored = readFileSync(join(out, 'document-pages.jsonl'), 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as StoredPage);
    const r = readStored(truths, stored, extra !== undefined);
    const { found, missing, fiveMaskedEverywhere, fiveNeverWholeInClear, unaligned, incomplete, withoutRoundTrip, readings } = r;
    writeFileSync(join(out, 'documents-read.json'), `${JSON.stringify({ control: { found, missing, fiveMaskedEverywhere, fiveNeverWholeInClear }, unaligned, incomplete, withoutRoundTrip, controls, readings }, null, 1)}\n`);
    process.stdout.write(`the control: ${missing.length === 0 ? 'every surface found' : `not found: ${missing.join(', ')}`}; the five's surfaces masked at every occurrence: ${fiveMaskedEverywhere}, never whole in clear: ${fiveNeverWholeInClear}; pages not aligned: ${unaligned.length === 0 ? 'none' : unaligned.join(', ')}; documents not whole: ${incomplete.length === 0 ? 'none' : incomplete.join(', ')}; pages without their round trip: ${withoutRoundTrip.length === 0 ? 'none' : withoutRoundTrip.join(', ')}\n`);
    return documentsExit(r);
}

/**
 * The groups' report made from the lines lotGroups.real.ts kept (<out>/groups.jsonl), a project's run a line, against the lot's answers:
 * groups.json, and groups.md, the measures by scope and kind and each project's, every entity split and every pair merged with its forms.
 */
export function groupsCommandFiles(lot: Lot, out: string, readings?: string): void {
    const runs = readFileSync(join(out, 'groups.jsonl'), 'utf8').split('\n').filter((l) => l !== '').map(runOf);
    const run = JSON.parse(readFileSync(join(out, 'groups-run.json'), 'utf8')) as { readonly projects?: unknown };
    const named = Array.isArray(run.projects) ? run.projects.map(String) : [];
    if (runs.map((r) => r.project).join('\n') !== named.join('\n')) {
        throw new Error(`groups.jsonl holds the runs of ${runs.length} projects, its record names ${named.length}: a report from them would count another run`);
    }
    // Both ways from the same runs: as the answers write the lot, and as the lot's readings read it where a file of them is named.
    const written = groupsReport(lot, runs);
    const read = readings === undefined || readings === '' ? null : groupsReport(withReadings(lot, readReadings(readings)), runs);
    writeFileSync(join(out, 'groups.json'), `${JSON.stringify({ run, ...written, ...(read === null ? {} : { read }) }, null, 1)}\n`);
    const way = (title: string, { report, across, rows }: ReturnType<typeof groupsReport>) => {
        const m = report.measures;
        const line = (name: string, x: typeof m.project) => `| ${name} | ${x.mentions} | ${x.entities_2plus} | ${x.entities_split} | ${x.tags_2plus} | ${x.tags_merged} | ${x.pairs_merged} | ${x.persons_in_merged_class} |`;
        return [
            title, '',
            `Read: ${Object.entries(report.read).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ')}; lost: ${report.lost.length}. Due items across a page's cut, on no page: ${across}.`,
            `Mentions left out: ${Object.entries(report.excluded).map(([k, v]) => `${k} ${v}`).join(', ')}.`, '',
            '| Scope | Measured mentions | Entities of two or more | Split | Identities of two or more | Merged | Pairs merged | Persons in a merged class |', '|---|---:|---:|---:|---:|---:|---:|---:|',
            line('project', m.project), line('document', m.doc), ...(['PERSON', 'ORGANIZATION'] as const).flatMap((k) => [line(`project, ${k}`, m.by_kind[k]), line(`document, ${k}`, m.doc_by_kind[k])]),
            ...Object.entries(m.by_project).map(([p, x]) => line(p, x)), '',
            '### Every entity split and every pair merged, across its project', '',
            ...rows.map((r) => `- ${r.error}, ${r.project} (${r.kind}), ${r.entities.join(' + ')}: ${r.forms.join(' | ')}${r.error === 'duplicate' ? `, ${r.identities} identities` : ''}`), '',
        ];
    };
    writeFileSync(join(out, 'groups.md'), [
        '# The real documents\' projects, through the identity step and its judge', '', `Run: \`${JSON.stringify(run)}\``, '',
        ...way('## As the answers write them', written), ...(read === null ? [] : way('## With the lot\'s readings', read)),
    ].join('\n'));
}

/** Whether a document's stored pages are its pages 1 to `count`, each once. */
export function pagesComplete(pages: readonly number[], count: number): boolean {
    return pages.length === count && pages.every((page, k) => page === k + 1);
}

/**
 * The documents' reading is a measure only when the control's surfaces are all found (the planted document's two, DOCUMENT_CONTROL), and every
 * page is read with its round trip: a page not aligned, or a document not whole, is read nowhere, so a leak of the route's text there would
 * fall out of every count; a page without its round trip leaves the route's differences unmeasured. Else its exit is 2.
 */
export function documentsExit(r: {
    readonly missing: readonly string[]; readonly found: Readonly<Record<string, readonly string[]>>; readonly unaligned: readonly string[]; readonly incomplete: readonly string[];
    readonly withoutRoundTrip: readonly string[];
}): number {
    return r.missing.length === 0 && Object.keys(r.found).length > 0 && r.unaligned.length === 0 && r.incomplete.length === 0 && r.withoutRoundTrip.length === 0 ? 0 : 2;
}

async function main(argv: readonly string[]): Promise<number> {
    const { command, options } = argsOf(argv);
    if (command === 'measure') {
        await measureCommand(options);
        return 0;
    }
    if (command === 'score') return scoreCommand(options);
    if (command === 'documents') return documentsCommand(options);
    if (command === 'tables') {
        await tablesCommand(options);
        return 0;
    }
    if (command === 'groups') {
        groupsCommandFiles(readLot(lotFolder()), one(options, 'out'), process.env[READINGS_FILE]);
        return 0;
    }
    process.stderr.write('usage: run.ts measure|score --out <dir> ...\n');
    return 2;
}

if (invokedAsScript(import.meta.filename)) process.exitCode = await main(process.argv.slice(2));
