// A lot of real documents and their answers, read from the folder GB_MASKING_LOT names: never the repository's, where neither a document
// nor an answer may stand. Each answer is checked against the text it stands on -- its surface at its offsets, its family's tag type, no
// two due items over one letter -- and a lot that fails a check is refused whole, every problem named, so that no count stands on an
// offset of another text. A page is what a client sends at once: a document is cut at the last line's end within a page's units
// (tools/final-proof/pages.ts), and a page past the model's tokens, which the masker masks whole and its model reads in windows, is
// named by pastTheTokens, its items counted apart (lotScore.ts). Offsets are the document's.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isCategory, TAG_TYPE, type Category } from '../../services/masker/src/categories.ts';
import type { EntityType } from '../../services/masker/src/entities.ts';
import { contentTokens, MAX_MODEL_TOKENS } from '../../services/masker/src/ner/tokens.ts';
import { pagesOf as clientPagesOf } from '../final-proof/pages.ts';

/** The environment variable that names a lot's folder. */
export const LOT_FOLDER = 'GB_MASKING_LOT';

/** Where an item stands in a table: its record and field, one-based, and the embedded grid it belongs to, where it does. */
type Cell = { readonly row?: number; readonly column?: number; readonly table?: number };
/** A due item: a value of a family the profile masks, and its entity, one id for every form of one person or organization of a project. */
export type LotItem = Cell & { readonly start: number; readonly end: number; readonly surface: string; readonly family: Category; readonly type: EntityType; readonly entity: string };
/** A stretch the masking must leave in clear. */
export type LotControl = Cell & { readonly start: number; readonly end: number; readonly surface: string; readonly reason?: string };
/** A doubtful item, which counts for nothing until it is decided: its reading, why it is open, and the due item it lies within, if one. */
export type LotDoubt = Cell & {
    readonly start: number; readonly end: number; readonly surface: string; readonly family: Category; readonly type: EntityType; readonly reason: string;
    readonly within?: readonly [number, number];
};
export type LotPage = { readonly start: number; readonly text: string };
export type LotDocument = {
    readonly id: string; readonly project: string; readonly order: number; readonly kind: string; readonly text: string; readonly pages: readonly LotPage[];
    readonly entities: readonly LotItem[]; readonly controls: readonly LotControl[]; readonly doubtful: readonly LotDoubt[];
    /** The items the lot's readings make not due (withReadings): no due item's, nor doubtful, so that a span over them alone is a false positive. */
    readonly notDue?: readonly LotDoubt[];
    /** The cells of the grids its prose holds, each a stretch of its text: a span over one is a table's (a grid known by points alone has none). */
    readonly cells: ReadonlyArray<readonly [number, number]>;
};
export type LotProject = { readonly id: string; readonly group: boolean; readonly documents: readonly string[] };
/** A table of the lot: its document, the record of its header (one-based, a title may stand before it), its columns' titles. */
export type LotTable = { readonly document: string; readonly header: number; readonly columns: readonly string[] };
export type Lot = { readonly documents: readonly LotDocument[]; readonly projects: readonly LotProject[]; readonly tables: readonly LotTable[] };

/** Whether a page passes the model's tokens, past which a question is refused and a page read in the model's windows alone: counted apart. */
export const pastTheTokens = (page: string): boolean => contentTokens(page) > MAX_MODEL_TOKENS;

/**
 * A document's pages as a client sends them (tools/final-proof/pages.ts), each at its offset: cut at the last line's end within a page's
 * units, the line's break between two pages on neither.
 */
export function pagesOf(text: string): LotPage[] {
    const pages: LotPage[] = [];
    let at = 0;
    for (const page of clientPagesOf([text])) {
        // Past the line's end a client's cut leaves on neither page first: a page after a cut never starts with that break.
        if (at > 0 && text[at] === '\n' && text.startsWith(page, at + 1)) {
            pages.push({ start: at + 1, text: page });
            at += 1;
        } else if (text.startsWith(page, at)) {
            pages.push({ start: at, text: page });
        } else {
            throw new Error(`a client's page is no stretch of its text at ${at}`);
        }
        at += page.length;
    }
    return pages;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The environment variable that names a lot's readings: a reading of some of its answers, outside the repository as the lot is. */
export const READINGS_FILE = 'GB_MASKING_READINGS';

/**
 * A reading of one item of a lot, named by its document and its offsets: an item read as not due, a due item or a doubtful one, its reason
 * named, which a span over it alone then counts as a false positive; or a doubtful item read as due, of a family and an entity. An item no
 * reading names stays as the answers write it, a doubtful one suspended. The answers stay as written: a score is given both ways.
 */
export type LotReading = { readonly document: string; readonly start: number; readonly end: number }
    & ({ readonly due: false; readonly reason?: string } | { readonly due: true; readonly family: Category; readonly entity: string });

/** A lot's readings read from their file, each checked for its fields; else every problem, thrown. */
export function readReadings(file: string): LotReading[] {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const problems: string[] = [];
    const out: LotReading[] = [];
    for (const [k, x] of (Array.isArray(raw) ? raw : [raw]).entries()) {
        const where = isRecord(x) && Number.isInteger(x.start) && Number.isInteger(x.end) && typeof x.document === 'string';
        if (!where || (x.due !== false && x.due !== true)) { problems.push(`reading ${k}: no document, offsets or due`); continue; }
        if (x.due === false && x.reason !== undefined && typeof x.reason !== 'string') problems.push(`reading ${k}: a reason that is no text`);
        else if (x.due === false) out.push({ document: x.document as string, start: x.start as number, end: x.end as number, due: false, ...(x.reason === undefined ? {} : { reason: x.reason as string }) });
        else if (isCategory(x.family) && typeof x.entity === 'string' && x.entity !== '') out.push({ document: x.document as string, start: x.start as number, end: x.end as number, due: true, family: x.family, entity: x.entity });
        else problems.push(`reading ${k}: due with no family of the profile or no entity`);
    }
    if (problems.length > 0) throw new Error(`the readings are refused:\n${problems.join('\n')}`);
    return out;
}

/**
 * A lot as its readings read it: each item read as not due, due or doubtful, made a not-due item with its reason; each doubtful item read as
 * due a due item of its reading's family; the doubtful items no reading names left doubtful, suspended. A reading of no item, of an item it
 * cannot read so, or that would lay a due item over another, refuses them all.
 */
export function withReadings(lot: Lot, readings: readonly LotReading[]): Lot {
    const problems: string[] = [];
    const used = new Set<LotReading>();
    const documents = lot.documents.map((doc) => {
        const mine = readings.filter((r) => r.document === doc.id);
        const of = (x: { readonly start: number; readonly end: number }) => mine.find((r) => r.start === x.start && r.end === x.end);
        const entities: LotItem[] = [];
        const doubtful: LotDoubt[] = [];
        const notDue: LotDoubt[] = [...doc.notDue ?? []];
        for (const e of doc.entities) {
            const r = of(e);
            if (r === undefined) entities.push(e);
            else if (r.due) problems.push(`${doc.id} ${e.start}: a due item read as due`);
            else { used.add(r); notDue.push({ ...e, reason: r.reason ?? 'read as not due' }); }
        }
        for (const d of doc.doubtful) {
            const r = of(d);
            if (r === undefined) { doubtful.push(d); continue; }
            used.add(r);
            if (!r.due) { notDue.push({ ...d, reason: r.reason ?? d.reason }); continue; }
            const { reason: _, within: __, ...at } = d;
            entities.push({ ...at, family: r.family, type: TAG_TYPE[r.family], entity: r.entity });
        }
        entities.sort((a, b) => a.start - b.start);
        for (let k = 1; k < entities.length; k++) if (entities[k]!.start < entities[k - 1]!.end) problems.push(`${doc.id}: a reading lays a due item over another at ${entities[k]!.start}`);
        notDue.sort((a, b) => a.start - b.start);
        return { ...doc, entities, doubtful, notDue };
    });
    for (const r of readings) if (!used.has(r)) problems.push(`${r.document} ${r.start}: a reading of no item`);
    if (problems.length > 0) throw new Error(`the readings are refused:\n${problems.join('\n')}`);
    return { ...lot, documents };
}
const positive = (v: unknown): boolean => v === undefined || (Number.isInteger(v) && (v as number) >= 1);

/** An answer's stretch checked against its text: its offsets within it and its surface there, else the problem. */
function stretchProblem(text: string, x: Record<string, unknown>): string | null {
    const { start, end, surface } = x;
    if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (start as number) >= (end as number) || (end as number) > text.length) return 'offsets outside the text';
    if (typeof surface !== 'string' || text.slice(start as number, end as number) !== surface) return 'its surface is not the text at its offsets';
    if (!positive(x.row) || !positive(x.column) || !positive(x.table)) return 'a row, column or table that is no positive integer';
    return null;
}

/** An item's family and tag type: a category of the profile, and the type its category is written under. */
function readingProblem(x: Record<string, unknown>): string | null {
    if (!isCategory(x.family)) return `${JSON.stringify(x.family)} is no family of the profile`;
    return x.type === TAG_TYPE[x.family] ? null : `${JSON.stringify(x.type)} is not the tag type of ${x.family}`;
}

const cellOf = (x: Record<string, unknown>): Cell => ({
    ...(x.row === undefined ? {} : { row: x.row as number }), ...(x.column === undefined ? {} : { column: x.column as number }),
    ...(x.table === undefined ? {} : { table: x.table as number }),
});

/** One document's answers read against its text, every problem pushed with the document's id. */
function answersOf(id: string, text: string, raw: unknown, problems: string[]): Pick<LotDocument, 'entities' | 'controls' | 'doubtful'> {
    const out = { entities: [] as LotItem[], controls: [] as LotControl[], doubtful: [] as LotDoubt[] };
    if (!isRecord(raw) || raw.id !== id || !Array.isArray(raw.entities) || !Array.isArray(raw.controls) || !Array.isArray(raw.doubtful)) {
        problems.push(`${id}: its answers are not its own, or lack entities, controls or doubtful items`);
        return out;
    }
    for (const [list, kind] of [[raw.entities, 'entity'], [raw.controls, 'control'], [raw.doubtful, 'doubtful item']] as const) {
        for (const x of list as unknown[]) {
            const where = `${id}: ${kind} ${isRecord(x) ? JSON.stringify(x.surface) : '?'} at ${isRecord(x) ? String(x.start) : '?'}`;
            if (!isRecord(x)) { problems.push(`${where}: not an object`); continue; }
            const problem = stretchProblem(text, x) ?? (kind === 'control' ? null : readingProblem(x));
            if (problem !== null) { problems.push(`${where}: ${problem}`); continue; }
            const at = { start: x.start as number, end: x.end as number, surface: x.surface as string, ...cellOf(x) };
            if (kind === 'entity') {
                if (typeof x.entity !== 'string' || x.entity === '') { problems.push(`${where}: no entity`); continue; }
                out.entities.push({ ...at, family: x.family as Category, type: x.type as EntityType, entity: x.entity });
            } else if (kind === 'control') {
                out.controls.push({ ...at, ...(typeof x.reason === 'string' ? { reason: x.reason } : {}) });
            } else {
                const within = x.within;
                if (typeof x.reason !== 'string' || (within !== undefined && !(Array.isArray(within) && within.length === 2 && within.every(Number.isInteger)))) {
                    problems.push(`${where}: no reason, or a container that is no pair of offsets`);
                    continue;
                }
                out.doubtful.push({ ...at, family: x.family as Category, type: x.type as EntityType, reason: x.reason, ...(within === undefined ? {} : { within: within as [number, number] }) });
            }
        }
    }
    const sorted = [...out.entities].sort((a, b) => a.start - b.start);
    for (let k = 1; k < sorted.length; k++) if (sorted[k]!.start < sorted[k - 1]!.end) problems.push(`${id}: two due items over one stretch at ${sorted[k]!.start}`);
    return out;
}

/** The cells of a document's grids as stretches of its text, each pair of offsets checked; a grid of points alone gives none. */
function cellsOf(id: string, text: string, grids: unknown, problems: string[]): Array<readonly [number, number]> {
    const out: Array<readonly [number, number]> = [];
    for (const grid of Array.isArray(grids) ? grids : []) {
        for (const row of isRecord(grid) && Array.isArray(grid.cells) ? grid.cells as unknown[] : []) {
            for (const cell of Array.isArray(row) ? row : []) {
                const [start, end] = Array.isArray(cell) ? cell as unknown[] : [];
                if (Number.isInteger(start) && Number.isInteger(end) && (start as number) >= 0 && (start as number) <= (end as number) && (end as number) <= text.length) out.push([start as number, end as number]);
                else problems.push(`${id}: a cell that is no stretch of its text`);
            }
        }
    }
    return out;
}

/** A lot read whole from its folder and checked: its documents in each project's order, its projects and its tables; else every problem, thrown. */
export function readLot(folder: string): Lot {
    const problems: string[] = [];
    const rows = readFileSync(join(folder, 'documents.jsonl'), 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as Record<string, unknown>);
    const grids = JSON.parse(readFileSync(join(folder, 'embedded.json'), 'utf8')) as Record<string, unknown>;
    const documents: LotDocument[] = [];
    for (const r of rows) {
        const id = String(r.id);
        if (documents.some((d) => d.id === id)) { problems.push(`${id}: listed twice`); continue; }
        if (typeof r.file !== 'string' || typeof r.answers !== 'string' || typeof r.project !== 'string' || !Number.isInteger(r.order) || typeof r.kind !== 'string') {
            problems.push(`${id}: a row without its file, answers, project, order or kind`);
            continue;
        }
        const bytes = readFileSync(join(folder, r.file));
        if (createHash('sha256').update(bytes).digest('hex') !== r.sha256) { problems.push(`${id}: its text is not the one its row's sha256 names`); continue; }
        const text = bytes.toString('utf8');
        const answers = answersOf(id, text, JSON.parse(readFileSync(join(folder, r.answers), 'utf8')) as unknown, problems);
        documents.push({ id, project: r.project, order: r.order as number, kind: r.kind, text, pages: pagesOf(text), ...answers, cells: cellsOf(id, text, grids[id], problems) });
    }
    const groups = JSON.parse(readFileSync(join(folder, 'groups.json'), 'utf8')) as Array<Record<string, unknown>>;
    const projects: LotProject[] = groups.map((g) => {
        const id = String(g.project);
        const mine = documents.filter((d) => d.project === id).sort((a, b) => a.order - b.order).map((d) => d.id);
        const listed = Array.isArray(g.documents) ? g.documents.map(String) : [];
        if (listed.join('\n') !== mine.join('\n')) problems.push(`${id}: its documents are not the rows of its project in their order`);
        return { id, group: g.group === true, documents: mine };
    });
    for (const d of documents) if (!projects.some((p) => p.id === d.project)) problems.push(`${d.id}: its project is in no group`);
    const raw = JSON.parse(readFileSync(join(folder, 'tables.json'), 'utf8')) as Record<string, Record<string, unknown>>;
    const tables: LotTable[] = Object.entries(raw).map(([document, t]) => ({ document, header: t.header as number, columns: (t.columns as unknown[]).map(String) }));
    for (const t of tables) if (!documents.some((d) => d.id === t.document) || !positive(t.header)) problems.push(`${t.document}: a table of no document, or without its header's record`);
    if (problems.length > 0) throw new Error(`the lot is refused:\n${problems.join('\n')}`);
    return { documents, projects, tables };
}
