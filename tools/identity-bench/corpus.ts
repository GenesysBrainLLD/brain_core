// The corpus's folder as its procedure lays it out, read for the bench: the projects of one side of the split alone, the development's
// unless a run asks for the test's, each a Space; their documents in the project's order, each page's text rebuilt from the numbered
// view the annotators read and its map; the questions from their own view; the truth's mentions on those texts. A project of the other
// side is never opened, and a run on the test side is judged against no base and records none. A view whose lines do not stand where
// its map says is refused: the truth's offsets would stand on another text than the one the masker reads.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { KINDS, type Kind, type Mention } from './score.ts';

export const GROUPS = ['G1', 'G2a', 'G2b', 'N'] as const;
export type Group = (typeof GROUPS)[number];
/** A side of the split, as SPLIT.json names its projects: the development's or the test's. */
export type Side = 'dev' | 'test';
export type Page = { readonly label: string; readonly text: string };
export type Document = { readonly id: string; readonly pages: readonly Page[] };
export type Question = { readonly id: string; readonly text: string };
export type Project = { readonly id: string; readonly group: Group; readonly documents: readonly Document[]; readonly questions: readonly Question[] };

const LINE = /^ *(\d+)\|(.*)$/u;
type MapLine = { readonly line: number; readonly page?: string | number; readonly start?: number | null; readonly end?: number | null; readonly qid?: string };

function numbered(path: string): Map<number, string> {
    const out = new Map<number, string>();
    for (const raw of readFileSync(path, 'utf8').split('\n')) {
        const m = LINE.exec(raw);
        if (m) out.set(Number(m[1]), m[2]!.startsWith(' ') ? m[2]!.slice(1) : m[2]!);
    }
    return out;
}

/** A view's pages, in the order its map first names them: each page its lines joined by a line break, at the map's offsets. */
function viewPages(dir: string, stem: string): Array<{ label: string; text: string }> {
    const lines = numbered(join(dir, `${stem}.view.txt`));
    const map = JSON.parse(readFileSync(join(dir, `${stem}.map.json`), 'utf8')) as MapLine[];
    const pages = new Map<string, string[]>();
    for (const e of map) {
        if (e.start === null || e.start === undefined) continue;
        const label = String(e.page);
        const parts = pages.get(label) ?? [];
        const text = lines.get(e.line);
        const at = parts.length === 0 ? 0 : parts.join('\n').length + 1;
        if (text === undefined || e.start !== at || e.end !== at + text.length) throw new Error(`${stem}: a view line does not stand where its map says`);
        parts.push(text);
        pages.set(label, parts);
    }
    return [...pages].map(([label, parts]) => ({ label, text: parts.join('\n') }));
}

/** Each project's group, as units.json keys them: a key no group is, refused by a message that names no key. */
function groups(folder: string): Map<string, Group> {
    const units = JSON.parse(readFileSync(join(folder, 'units.json'), 'utf8')) as Record<string, Record<string, unknown>>;
    if (Object.keys(units).some((g) => !(GROUPS as readonly string[]).includes(g))) throw new Error('units.json keys a group the bench does not know');
    return new Map(Object.entries(units).flatMap(([g, projects]) => Object.keys(projects).map((p) => [p, g as Group] as const)));
}

/**
 * The side a run reads, GB_IDENTITY_SIDE's, the development's unless it names the test's. A test run is judged against no base and
 * records none: asked otherwise, it is refused by a message that names no project and no file.
 */
export function sideOf(named: string | undefined, run: { readonly base: string; readonly record: string | null }): Side {
    const side = named ?? 'dev';
    if (side !== 'dev' && side !== 'test') throw new Error('GB_IDENTITY_SIDE is dev or test');
    if (side === 'test' && (run.base !== 'none' || run.record !== null)) {
        throw new Error('a run on the test side is judged against no base and records none: GB_IDENTITY_BASE=none, and no GB_IDENTITY_RECORD');
    }
    return side;
}

/** The projects of one side, sorted by id, as the split names them; a side it does not name, or a project it names on both, is refused. */
export function sideProjects(folder: string, side: Side): string[] {
    const split = JSON.parse(readFileSync(join(folder, 'SPLIT.json'), 'utf8')) as Partial<Record<Side, string[]>>;
    const named = split[side];
    if (named === undefined) throw new Error(`the split names no ${side} projects`);
    const test = new Set(split.test ?? []);
    if ((split.dev ?? []).some((p) => test.has(p))) throw new Error('the split names a project on both sides');
    return [...named].sort();
}

/** One project of a side: its documents in its order (a family's by number, a source's items by its view), and its questions. */
export function readProject(folder: string, id: string, side: Side): Project {
    const group = groups(folder).get(id);
    if (group === undefined) throw new Error(`${id}: no group in units.json`);
    if (!sideProjects(folder, side).includes(id)) throw new Error(`${id}: not a ${side === 'dev' ? 'development' : 'test'} project`);
    const dir = join(folder, 'views', id);
    let documents: Document[];
    if (group === 'G2a') documents = [{ id, pages: viewPages(dir, id) }];
    else if (group === 'G2b') documents = viewPages(dir, id).map((p) => ({ id: `${id}#${p.label}`, pages: [p] }));
    else {
        const stems = readdirSync(dir).filter((n) => n.endsWith('.view.txt') && !n.startsWith('questions')).map((n) => n.slice(0, -'.view.txt'.length));
        const number = (stem: string): number => {
            const n = Number(stem.slice(stem.lastIndexOf('-d') + 2));
            if (!stem.includes('-d') || !Number.isInteger(n) || n < 1) throw new Error(`${id}: a document's view is not numbered -d<n>`);
            return n;
        };
        stems.sort((a, b) => number(a) - number(b));
        documents = stems.map((s) => ({ id: s, pages: viewPages(dir, s) }));
    }
    const questions: Question[] = [];
    if (existsSync(join(dir, 'questions.view.txt'))) {
        const lines = numbered(join(dir, 'questions.view.txt'));
        for (const e of JSON.parse(readFileSync(join(dir, 'questions.map.json'), 'utf8')) as MapLine[]) {
            const text = lines.get(e.line);
            if (text === undefined || e.qid === undefined) throw new Error(`${id}: a question line the map names is not in the view`);
            if (questions.some((q) => q.id === e.qid)) throw new Error(`${id}: the questions' map names one question twice`);
            questions.push({ id: e.qid, text });
        }
    }
    return { id, group, documents, questions };
}

/**
 * A pass's true mentions of one project, on its pages' texts or on its questions (a question's page is "0"). A row that says not
 * whether it is a question's, or stands on no page or question the project holds, or past its text, is refused: it would be unmasked.
 */
export function readTruth(folder: string, pass: string, project: Project, questions: boolean): Mention[] {
    const path = join(folder, 'truth', pass, `${project.id}.mentions.jsonl`);
    if (!existsSync(path)) return [];
    const texts = new Map<string, string>([
        ...project.documents.flatMap((d) => d.pages.map((p) => [JSON.stringify([d.id, p.label]), p.text] as const)),
        ...project.questions.map((q) => [JSON.stringify([q.id, '0']), q.text] as const),
    ]);
    const out: Mention[] = [];
    for (const line of readFileSync(path, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const r = JSON.parse(line) as { project: string; doc: string; page: string | number; start: number; end: number; entity: string; kind: string; question: unknown };
        if (r.project !== project.id) throw new Error(`${project.id}: a truth row of another project`);
        if (typeof r.question !== 'boolean') throw new Error(`${project.id}: a truth row that says not whether it is a question's`);
        if (r.question !== questions) continue;
        if (!(KINDS as readonly string[]).includes(r.kind)) throw new Error(`${project.id}: a truth row of an unknown kind`);
        const doc = project.group === 'G2b' && !questions ? `${project.id}#${r.page}` : r.doc;
        const page = questions ? '0' : String(r.page);
        const text = texts.get(JSON.stringify([doc, page]));
        if (text === undefined || !Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 0 || r.start >= r.end || r.end > text.length) {
            throw new Error(`${project.id}: a truth row on no page or question the project holds, or past its text`);
        }
        out.push({ project: project.id, doc, page, start: r.start, end: r.end, entity: r.entity, kind: r.kind as Kind });
    }
    return out;
}
