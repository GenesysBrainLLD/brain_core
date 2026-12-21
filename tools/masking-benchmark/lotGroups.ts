// A lot's projects through the identity step and its judge (lotGroups.real.ts, run by hand): each project a Space of a project of its
// own, driven as the identity bench drives one (tools/identity-bench/drive.ts) -- its documents sent in their order by the client
// through the sealed route, the step run after each, every page read back under the classes the step published -- and its persons' and
// organizations' due items measured by that bench's scorer: an entity under two identities or more, an identity over two entities or
// more, within a document and across the project. Each project's run is kept as a line, so that every count is made again from the
// lines without the model (run.ts, `groups`). A due item across a page's cut stands on no page and is counted apart.

import type { Group, Project } from '../identity-bench/corpus.ts';
import type { Order, ProjectRun } from '../identity-bench/drive.ts';
import { orderReport, type OrderReport } from '../identity-bench/report.ts';
import type { Kind, Mention } from '../identity-bench/score.ts';
import type { Lot } from './lot.ts';

/** The families whose items are names a project's identities hold, and the kind the identity bench reads each as. */
const KIND: Readonly<Record<string, Kind>> = { person: 'PERSON', organization: 'ORGANIZATION' };

/** The projects a run drives: those a comma's list names, or every project of the lot where it names none; a name the lot holds not, refused. */
export function projectsNamed(lot: Lot, only: string | undefined): string[] {
    const named = only === undefined || only === '' ? null : only.split(',');
    if (named !== null && named.some((id) => !lot.projects.some((p) => p.id === id))) throw new Error('GB_LOT_ONLY names a project the lot holds not');
    return lot.projects.map((p) => p.id).filter((id) => named === null || named.includes(id));
}

/** A lot's project as the identity bench drives one: its documents in their order, each page labelled by its number from 1; no question. */
export function projectOf(lot: Lot, id: string): Project {
    const p = lot.projects.find((x) => x.id === id);
    if (p === undefined) throw new Error(`${id}: no project of the lot`);
    const group: Group = p.group ? 'G1' : 'N';
    return {
        id, group, questions: [],
        documents: p.documents.map((d) => ({ id: d, pages: lot.documents.find((x) => x.id === d)!.pages.map((page, k) => ({ label: String(k + 1), text: page.text })) })),
    };
}

/** The truth of a lot's projects, in their order: each person's and organization's due item on its page, offsets the page's; one across a cut apart. */
export function truthOf(lot: Lot, ids: readonly string[]): { readonly truth: Mention[]; readonly across: number } {
    const truth: Mention[] = [];
    let across = 0;
    for (const id of ids) {
        for (const d of lot.projects.find((x) => x.id === id)?.documents ?? []) {
            const doc = lot.documents.find((x) => x.id === d)!;
            for (const e of doc.entities) {
                const kind = KIND[e.family];
                if (kind === undefined) continue;
                const k = doc.pages.findIndex((p) => p.start <= e.start && e.end <= p.start + p.text.length);
                if (k < 0) { across++; continue; }
                const page = doc.pages[k]!;
                truth.push({ project: id, doc: d, page: String(k + 1), start: e.start - page.start, end: e.end - page.start, entity: e.entity, kind });
            }
        }
    }
    return { truth, across };
}

/** A project's run as a line, the classes' map written as its entries; and read back. */
export const runLine = (run: ProjectRun): string =>
    JSON.stringify({ ...run, generation: run.generation === null ? null : { ...run.generation, roots: [...run.generation.roots] } });
export function runOf(line: string): ProjectRun {
    const raw = JSON.parse(line) as ProjectRun & { generation: null | { roots: Array<[string, string]>; threshold: number; scores: Array<[string, string, number]> } };
    return { ...raw, generation: raw.generation === null ? null : { ...raw.generation, roots: new Map(raw.generation.roots) } };
}

/** An entity under two identities or more, or an identity over two entities or more: where, of what kind, and the forms the answers give. */
export type IdentityRow = { readonly project: string; readonly kind: string; readonly error: 'duplicate' | 'merged'; readonly entities: readonly string[]; readonly forms: readonly string[]; readonly identities: number };

/**
 * The groups' report from the runs of one order: the identity bench's report on the lot's truth (measures by scope, kind and project,
 * the breaks, each item), and each entity split and each pair of entities merged across its project, with the answers' forms.
 */
export function groupsReport(lot: Lot, runs: readonly ProjectRun[], order: Order = 'forward'): { readonly report: OrderReport; readonly across: number; readonly rows: IdentityRow[] } {
    const ids = runs.map((r) => r.project);
    if (runs.some((r) => r.order !== order)) throw new Error(`a run of another order than ${order}`);
    const { truth, across } = truthOf(lot, ids);
    const report = orderReport(ids, truth, [], runs);
    const kindOf = (project: string) => lot.documents.find((d) => d.project === project)?.kind ?? '?';
    const formsOf = (project: string, entity: string) => [...new Set(lot.documents.filter((d) => d.project === project).flatMap((d) => d.entities.filter((e) => e.entity === entity).map((e) => e.surface)))];
    const rows: IdentityRow[] = [];
    for (const [key, [, identities]] of Object.entries(report.items.entities)) {
        if (identities < 2) continue;
        const [project, entity] = key.split('\t') as [string, string];
        rows.push({ project, kind: kindOf(project), error: 'duplicate', entities: [entity], forms: formsOf(project, entity), identities });
    }
    for (const pair of report.items.merged_pairs) {
        const [project, a, b] = pair.split('\t') as [string, string, string];
        rows.push({ project, kind: kindOf(project), error: 'merged', entities: [a, b], forms: [...formsOf(project, a), ...formsOf(project, b)], identities: 1 });
    }
    return { report, across, rows };
}
