// The erasures of the installation in memory: a person's proposed with the class of one of her identities, confirmed, and carried out after
// the answer -- her tags struck out of every passage, record and audit line, a value of hers alone with them, the records that name no one
// else gone, the answers shown her passages retired, the destinations her name was let out to counted --; and an account's, which deletes
// what she wrote and ends once the requests begun before it are over. What names no one of them stays as it was.

import { REDACTED } from '../../../packages/gbtag/src/index.ts';
import { paged, texts, Refused, type Answers } from './core.ts';
import { classOf, stepAsked, stepped } from './identities.ts';
import { familyOf, tagsOf } from './masking.ts';
import { changed, deleted, retired } from './memory.ts';
import { statementOf } from './records.ts';
import { at, minted, type Erasure, type Project, type Row, type State, type Statement } from './state.ts';

/** An erasure's steps, in their order; those of the identities, which one of an account alone has none of, are the first five. */
const STEPS = ['handles', 'stores', 'texts', 'registry', 'dictionaries', 'account', 'lexicons', 'forget', 'record'];
const OF_IDENTITIES = 5;

/** How long after its confirmation an erasure is begun; and then ended: an account's once no request of hers begun before it can write. */
const BEGUN_MS = 2_000;
const PERSON_MS = 6_000;
const ACCOUNT_MS = 441_000;

const find = (project: Project, erasureId: string): Erasure => {
    const held = project.erasures.find((e) => e.erasureId === erasureId);
    if (held === undefined) throw new Refused('erasure_not_found');
    return held;
};

/** Whom some releases showed one of `tags`, each destination by its day, the oldest first. */
function recipientsOf(project: Project, tags: readonly string[]): readonly Row[] {
    const shown = project.audits.filter((line) => line.table === 'release_audits' && texts(line.tags).some((tag) => tags.includes(tag)));
    const places = new Map(shown.map((line) => [`${String(line.occurred_at).slice(0, 10)} ${String(line.destination)}`, line]));
    return [...places].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, { occurred_at: when, destination }]) => {
        const day = String(when).slice(0, 10);
        return { destination, day, releases: shown.filter((line) => line.destination === destination && String(line.occurred_at).startsWith(day)).length };
    });
}

/** A person taken out of the project's every text, by the tags of her identities: what it came to. */
function struckOut(state: State, project: Project, erasure: Erasure): Row {
    const hers = erasure.identities.map((id) => String(project.identities[id]));
    const names = (text: string): boolean => hers.some((tag) => text.includes(tag));
    const struck = (text: string, of: readonly string[] = hers): string => of.reduce((read, tag) => read.replaceAll(tag, REDACTED), text);
    /** The tags a passage loses: hers, and the values it holds where it names no other person. */
    const lost = (text: string): readonly string[] => [...hers, ...(tagsOf(text).some((tag) => familyOf(tag) === 'PERSON' && !hers.includes(tag)) ? [] : tagsOf(text).filter((tag) => familyOf(tag) === 'AMOUNT'))];
    const namesAnother = ({ fields }: Statement): boolean => Object.values(fields).flatMap(tagsOf).some((tag) => ['PERSON', 'ORGANIZATION'].includes(familyOf(tag)) && !hers.includes(tag));

    erasure.recipients = recipientsOf(project, hers);
    for (const line of project.audits) if (texts(line.tags).some((tag) => hers.includes(String(tag)))) line.tags = [...texts(line.tags).filter((tag) => !hers.includes(String(tag)) && tag !== REDACTED), REDACTED];
    const named = project.documents.filter((d) => d.passages.some((p) => names(p.text)));
    /** `writes` are those her records' reading made that no row names any more: of the documents whose every record went. */
    const count = { passages: 0, records: 0, deleted: 0, writes: 0 };
    retired(project, named, 'erased');
    for (const document of named) {
        for (const passage of document.passages.filter((p) => names(p.text))) {
            passage.text = struck(passage.text, lost(passage.text));
            count.passages += 1;
        }
        const left = document.records.filter((r) => !names(r.statement) || namesAnother(r));
        count.deleted += document.records.length - left.length;
        if (left.length === 0 && document.records.length > 0) count.writes += 1;
        document.records = left.map((record) => {
            if (!names(record.statement)) return record;
            count.records += 1;
            const fields = Object.fromEntries(Object.entries(record.fields).map(([name, value]) => [name, struck(value)]));
            return { ...record, fields, statement: statementOf(fields) };
        });
        document.typeIds = [...new Set(document.records.map((r) => r.typeId))];
        changed(project, document, 'erased');
    }
    const gone = (id: unknown): boolean => erasure.identities.includes(String(id));
    for (const request of project.requests) Object.assign(request, { identity: gone(request.identity) ? null : request.identity, other: gone(request.other) ? null : request.other });
    project.links = project.links.filter((pair) => !pair.some(gone));
    project.vetoes = project.vetoes.filter(({ pair }) => !pair.some(gone));
    for (const id of erasure.identities) delete project.identities[id];
    for (const tag of hers) delete project.values[tag];
    stepped(state, project);
    const generation = project.generation;
    stepAsked(state, project);
    return {
        identities: erasure.identities.length, generation, deleted: { records: count.deleted, participants: count.deleted, forms: erasure.identities.length },
        rewritten: { documents: named.length, passages: count.passages, tableLines: 0, records: count.records, participants: 0, types: 0, messages: 0, administered: 0 }, retired: count.writes, pagesEnded: 0, writesResealed: 0,
    };
}

/** What a person wrote gone, herself or through a host of hers: her documents, as deletions no one is said the writer of, and her threads; what she asked stands, no one's. */
function accountClosed(state: State, project: Project, subject: string): Row {
    const hers = project.documents.filter((d) => d.writer.subject === subject && d.change !== 'deleted');
    for (const document of hers) {
        deleted(state, project, document);
        document.writer = { ...document.writer, subject: minted(state, 'no one ', 32) };
    }
    project.conversations = project.conversations.filter((c) => c.writer !== subject);
    for (const request of project.requests) if ((request.askedBy as Row).id === subject) request.askedBy = { kind: 'member', id: null };
    return { identities: 0, generation: null, deleted: null, rewritten: null, retired: 0, pagesEnded: 0, writesResealed: 0, accountDocuments: hers.length };
}

/** An erasure's next attempt: the first takes what it names; the second, once what was still in flight is over, ends it. */
export function attempted(state: State, project: Project, erasureId: string): void {
    const erasure = find(project, erasureId);
    erasure.attempts += 1;
    if (erasure.attempts > 1) {
        Object.assign(erasure, { done: STEPS.length, lastFailure: null, finishedAt: at(state) });
        return;
    }
    const { account } = erasure;
    erasure.outcome = account === null ? struckOut(state, project, erasure) : accountClosed(state, project, account);
    if (account === null) erasure.done = OF_IDENTITIES;
    else erasure.lastFailure = 'requests_in_flight';
    state.due.push({ at: state.now + (account === null ? PERSON_MS : ACCOUNT_MS), work: 'erasure', project: project.projectId, id: erasureId });
}

/** The state an erasure is in. */
const stateOf = ({ finishedAt, attempts }: Erasure): string => (finishedAt !== null ? 'erased' : attempts === 0 ? 'confirmed' : 'erasing');

export const ERASURES: Answers = {
    /** A person's, by one of her identities: the class it is of, each with the first passage that names it. */
    proposeErasure({ project, input }) {
        const candidates = classOf(project, input.identity).map((identity) => {
            const tag = String(project.identities[identity]);
            const [document, passage] = project.documents.map((d) => [d, d.passages.find((p) => p.text.includes(tag))] as const).find(([, held]) => held !== undefined) ?? [];
            return { identity, type: familyOf(tag), relation: 'class', passage: passage === undefined ? null : { documentId: document?.documentId, ordinal: passage.ordinal, text: passage.text } };
        });
        return { generation: project.generation, identity: input.identity, candidates, truncated: false };
    },
    confirmErasure({ state, project, input }) {
        const identities = texts(input.identities);
        if (identities.length > 0 && !identities.every((id) => classOf(project, input.identity).includes(id))) throw new Refused('not_proposed');
        const account = input.account === undefined ? null : String(input.account);
        const erasure: Erasure = {
            erasureId: minted(state, 'era_', 32), generation: Number(input.generation ?? project.generation), identities, account, confirmedAt: at(state), done: account === null ? 0 : OF_IDENTITIES, attempts: 0, lastFailure: null,
            finishedAt: null, outcome: null, recipients: null,
        };
        project.erasures.push(erasure);
        state.due.push({ at: state.now + BEGUN_MS, work: 'erasure', project: project.projectId, id: erasure.erasureId });
        return { status: 'Accepted', erasureId: erasure.erasureId, state: 'confirmed', repeated: false };
    },
    listErasures({ project, input }) {
        const asked = input.state === undefined ? null : String(input.state).split(',');
        const listed = project.erasures.map((e) => ({ erasureId: e.erasureId, state: stateOf(e), confirmedAt: e.confirmedAt, finishedAt: e.finishedAt }));
        return paged(listed.filter(({ state }) => asked?.includes(state) ?? true), 'erasureId', input);
    },
    getErasure({ project, input }) {
        const erasure = find(project, String(input.erasureId));
        const { erasureId, generation, attempts, lastFailure, confirmedAt, finishedAt, done, outcome } = erasure;
        return { erasureId, generation, state: stateOf(erasure), steps: STEPS.map((name, i) => ({ name, done: i < done })), attempts, lastFailure, confirmedAt, finishedAt, outcome: finishedAt === null ? null : outcome };
    },
    getErasureRecipients({ project, input }) {
        const { erasureId, recipients } = find(project, String(input.erasureId));
        return { erasureId, recipients };
    },
};
