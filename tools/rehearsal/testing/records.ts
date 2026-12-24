// The records of the installation in memory: the project's catalog of types, the ones every project has and those an administrator
// declares; what a document's third stage draws from the run's own texts; and the units its records state, each with who stands in front,
// whom a later write closed -- where its writer may --, and its history. Who may close another's record is the grants' (below).

import { MEMORY_ID } from '../../../packages/masker-wire/src/index.ts';
import { oneLine } from '../checks.ts';
import { listOf, type Json } from '../contracts.ts';
import { ENGLISH, GERMAN, SPANISH, type RehearsalDocument } from '../material.ts';
import { documentsRead, isHeld, presentedTo, replied, served, writingOf } from './clear.ts';
import { Refused, paged, roleOf, texts, type Answers, type Asked } from './core.ts';
import { masked, tagsOf, unmasked, valuesOf } from './masking.ts';
import { at, minted, sixteen, type Document, type Project, type Row, type State, type Statement } from './state.ts';

const field = (name: string, required = false): Row => ({ name, type: 'string', description: `The ${name}.`, required });

/** A type every project's catalog has, its unit told by the field of its own name. */
const standard = (name: string, fields: readonly string[]): Row => ({
    typeId: `typ_${sixteen(`type ${name}`)}${sixteen(name).slice(0, 8)}`, name, version: 1, origin: 'standard', state: 'open', creator: null, description: `One ${name} a record.`, standard: null,
    fields: [field(name, true), ...fields.map((f) => field(f))], unitKey: [name], subject: [[name]], succession: 'state', reference: null, commonOrder: false, personalValues: [], period: null,
});
export const standardTypes = (): Row[] => [standard('agreement', ['party', 'signatory']), standard('event', ['place', 'speaker'])];

/** What the third stage draws from each of the run's documents: the records' types, and their fields in the document's own words. */
const DRAWN: ReadonlyArray<readonly [RehearsalDocument, Readonly<Record<string, Readonly<Record<string, string>>>>]> = [
    [ENGLISH, { agreement: { agreement: 'cold-chain contract', party: 'Meridale Foods', signatory: 'Maren Holtby' }, event: { event: 'supply review', place: 'Rotterdam', speaker: 'Maren Holtby' } }],
    [GERMAN, { agreement: { agreement: 'Sanierung der Elsterbrücke', party: 'Kranbau Seidel', signatory: 'Ilse Morgenthal' }, event: { event: 'Bauberatung', place: 'Leipzig', speaker: 'Ilse Morgenthal' } }],
    [SPANISH, { agreement: { agreement: 'contrato del buque de pesca', party: 'Navieras Ortega', signatory: 'Tomasa Ferreiro' }, event: { event: 'reunión de noviembre' } }],
];

export const statementOf = (fields: Readonly<Record<string, string>>): string => Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join('\n');

/** The records of a document's third stage: those of the run's document whose words it holds, masked as its text is. */
export function drawnFrom(state: State, project: Project, document: Document): Statement[] {
    const text = oneLine(unmasked(project, document.passages.map((p) => p.text).join('\n')));
    const [, drawn = {}] = DRAWN.find(([known]) => text === oneLine(known.pages[0] ?? '')) ?? [];
    return Object.entries(drawn).map(([type, given]) => {
        const fields = Object.fromEntries(Object.entries(given).map(([name, value]) => [name, masked(project, value, document.documentId)]));
        return { recordId: minted(state, '', 32), typeId: String(project.types.find((t) => t.name === type)?.typeId), fields, statement: statementOf(fields) };
    });
}

/** A type of the catalog by its id and its version, open to a typed write, or why not. */
export function typeNamed(project: Project, { id, version }: Json): Row {
    const type = project.types.find((t) => t.typeId === id && t.version === version);
    if (type === undefined) throw new Refused('type_not_found');
    if (type.origin !== 'declared') throw new Refused('type_not_declared');
    if (type.state === 'closed') throw new Refused('type_closed');
    return type;
}

/** Where a record stands among the Spaces read: the write it is of, and the write that closed it, if its writer might. */
type Standing = { readonly document: Document; readonly record: Statement; readonly by: { readonly document: Document; readonly because: string } | null };

/** Whether the writer of `later` may close what `earlier` states: the same app's, an administrator's, the type's own order, or a grant naming both. */
function mayClose(project: Project, later: Document, earlier: Document, type: Row | undefined): boolean {
    const writers = [earlier, later].map((d) => d.writer.app ?? d.writer.subject);
    return writers[0] === writers[1] || (later.writer.app === null && roleOf(project, later.writer.subject) !== 'member') || type?.commonOrder === true
        || project.grants.some((g) => writers.every((w) => texts(g.writers).includes(String(w))) && (g.typeId === type?.typeId || g.spaceId === earlier.spaceId));
}

/** What closed the write `earlier` among those a caller reads: the one that names it, where its writer may close it. */
export const closerOf = (project: Project, read: readonly Document[], earlier: Document, type: Row | undefined): Document | undefined =>
    read.find((later) => later.replaces?.document === earlier.documentId && mayClose(project, later, earlier, type));

/** Every record of a type a caller reads in some Spaces, each with where it stands. */
function standings(asked: Asked, type: Row | undefined): readonly Standing[] {
    const { project, caller, input } = asked;
    const read = documentsRead(project, caller, texts(input.spaces));
    return read.flatMap((document) => document.records.filter((r) => r.typeId === type?.typeId).map((record) => {
        const later = closerOf(project, read, document, type);
        return { document, record, by: later === undefined ? null : { document: later, because: String(later.replaces?.because) } };
    }));
}

const dayOf = (document: Document): string => document.written.slice(0, 10);
const dayIs = (document: Document): string => (document.writer.source === 'said' ? 'stated' : 'bound');
const idOf = ({ document, record }: Standing): readonly [string, string] => [document.spaceId, record.recordId];
const keyOf = (type: Row | undefined, record: Statement): string => JSON.stringify(texts(type?.unitKey).map((name) => record.fields[name] ?? null));
const standingOf = (s: Standing): string => (s.by === null ? 'front' : s.by.because === 'wrong' ? 'corrected' : 'earlier');

/** A unit's row: its key, who stands in front with each value and who said it, and how many stand behind. */
function unitRow({ project, caller }: Asked, type: Row | undefined, held: readonly Standing[]): Row {
    const front = held.filter((s) => s.by === null);
    const key = texts(type?.unitKey);
    // A statement with no field but its key's says the state itself, with no words.
    const statedBy = ({ record }: Standing): Readonly<Record<string, string>> => {
        const own = Object.entries(record.fields).filter(([name]) => !key.includes(name));
        return own.length === 0 ? { _state: '' } : Object.fromEntries(own);
    };
    const names = [...new Set(front.flatMap((s) => Object.keys(statedBy(s))))];
    const said = (name: string) => [...new Set(front.map((s) => statedBy(s)[name]).filter((v) => v !== undefined))].map((value) => {
        const by = front.filter((s) => statedBy(s)[name] === value);
        const [first] = by as [Standing];
        return { value, day: dayOf(first.document), day_is: dayIs(first.document), said_by: by.map((s) => ({ id: idOf(s), document: s.document.documentId, ...writingOf(project, caller, s.document) })) };
    });
    const values = Object.fromEntries(names.map((name) => [name, said(name)]));
    const undecided = names.filter((name) => (values[name]?.length ?? 0) > 1);
    const behind = (standing: string) => held.filter((s) => standingOf(s) === standing);
    return {
        unit: Object.fromEntries(key.map((name) => [name, held[0]?.record.fields[name] ?? null])), front: values, since: Object.fromEntries(names.filter((name) => values[name]?.[0]?.day_is === 'stated').map((name) => [name, values[name]?.[0]?.day])),
        sources: new Set(front.map((s) => (s.document.writer.source === 'said' ? s.document.writer.app ?? s.document.writer.subject : s.document.documentId))).size, next_change: null, ...(undecided.length === 0 ? {} : { undecided }),
        ...Object.fromEntries(['earlier', 'corrected'].filter((standing) => behind(standing).length > 0).map((standing) => [standing, { count: behind(standing).length, newest: behind(standing).map(idOf).slice(0, 3) }])),
    };
}

/** A standing's row of its unit's history, the day it stopped the day before it was closed. */
function historyRow({ project, caller }: Asked, s: Standing): Row {
    const day = dayOf(s.document);
    const before = (closed: string) => new Date(Date.parse(closed) - 86_400_000).toISOString().slice(0, 10);
    return {
        id: idOf(s), document: s.document.documentId, statement: s.record.statement, event_period: null, day, day_is: dayIs(s.document), standing: standingOf(s), held: { from: day, to: s.by === null ? null : before(dayOf(s.by.document)) },
        ...(s.by === null ? {} : { closed_by: { record: null, document: s.by.document.documentId, day: dayOf(s.by.document) } }),
        ...writingOf(project, caller, s.document),
    };
}

/** The standings a unit's row names by their ids: those in front, then the newest of its lists. */
const namedBy = (held: readonly Standing[]): readonly Standing[] => ['front', 'earlier', 'corrected'].flatMap((standing) => {
    const of = held.filter((s) => standingOf(s) === standing);
    return standing === 'front' ? of : of.slice(0, 3);
});

/** A reply of `tool`'s as it is asked: in clear, each of its tags beside its value where a record its rows name, or that record's page, holds it and may be held in clear. */
function shownOf(asked: Asked, tool: 'records' | 'unit_history', data: Json, named: readonly Standing[]): Json {
    const { project, caller } = asked;
    const { presentation, families } = presentedTo(asked);
    const tags = tagsOf(JSON.stringify(data));
    if (families === null || tags.length === 0) return { data, presentation };
    const held = named.filter(({ document }) => isHeld(caller, document.writer, document.spaceId));
    const written = held.map(({ document, record }) => [record.statement, ...document.passages.map((p) => p.text)].join('\n')).join('\n');
    served(asked, 'tools', tool, named.length, held.length + new Set(held.map((s) => s.document.documentId)).size);
    return { data: { ...data, values: tags.flatMap((tag) => valuesOf(project, families, written.includes(tag), tag)) }, presentation };
}

/** How many units a page gives; and the words of a text, by which a record or a passage is near a question. */
const UNITS = 25;
export const wordsOf = (text: string): readonly string[] => text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];

export const RECORDS: Answers = {
    listTypes: ({ project, input }) => paged([...project.types].sort((a, b) => (String(a.typeId) < String(b.typeId) ? -1 : 1)), 'typeId', input),
    /** A type declared, its first version; what its declaration leaves out is as the surface has it then. */
    declareType({ state, project, input }) {
        const { projectId: _project, idempotencyKey: _key, ...contract } = input;
        const type: Row = {
            typeId: minted(state, 'typ_', 24), version: 1, origin: 'declared', state: 'open', creator: 'administrator', description: '', standard: null, fields: [], unitKey: [], subject: [], succession: 'state', reference: null,
            commonOrder: false, personalValues: [], period: null, ...contract,
        };
        project.types.push(type);
        return type;
    },
    closeType({ project, input }) {
        const type = project.types.find((t) => t.typeId === input.typeId && t.version === input.version);
        if (type === undefined) throw new Refused('type_not_found');
        type.state = input.state;
        return type;
    },

    toolRecords(asked) {
        const { project, input } = asked;
        const type = project.types.find((t) => t.name === input.type);
        if (type === undefined) return replied(asked, { error: `"type" names no type of the catalog: its types are ${project.types.map((t) => `"${String(t.name)}"`).join(', ')}` }, true);
        const where = (input.where ?? {}) as Row;
        const all = standings(asked, type);
        const units = [...new Set(all.map((s) => keyOf(type, s.record)))].map((key) => all.filter((s) => keyOf(type, s.record) === key)).filter((held) => where.doc === undefined || held.some((s) => s.document.documentId === where.doc));
        const shows = (row: Row, name: string): readonly unknown[] => [(row.unit as Row)[name], ...listOf((row.front as Row)[name]).map((v) => v.value)];
        const rows = units.map((held) => ({ held, row: unitRow(asked, type, held) })).filter(({ row }) => Object.entries((where.field ?? {}) as Row).every(([name, value]) => shows(row, name).some((held) => String(held).toLowerCase() === String(value).toLowerCase())));
        const shown = rows.slice(0, UNITS);
        const data = { type: type.name, returned: shown.length, complete: true, day: at(asked.state).slice(0, 10), ...(shown.length === 0 ? { empty: 'no unit of this type matches' } : {}), rows: shown.map(({ row }) => row) };
        return shownOf(asked, 'records', data, shown.flatMap(({ held }) => namedBy(held)));
    },
    toolUnitHistory(asked) {
        const { project, caller, input } = asked;
        const [spaceId = '', recordId] = texts(input.record);
        // A call names a record of the Spaces it reads alone, by an id of a record's form: any other is refused before it is read, as a payload
        // that is not the operation's.
        if (!texts(input.spaces).includes(spaceId) || texts(input.record).length !== 2 || !MEMORY_ID.test(String(recordId))) throw new Refused('envelope_invalid');
        const document = documentsRead(project, caller, texts(input.spaces)).find((d) => d.spaceId === spaceId && d.records.some((r) => r.recordId === recordId));
        const record = document?.records.find((r) => r.recordId === recordId);
        if (record === undefined) return replied(asked, { error: '"record" names no record of the Spaces read' }, true);
        const type = project.types.find((t) => t.typeId === record.typeId);
        const held = standings(asked, type).filter((s) => keyOf(type, s.record) === keyOf(type, record)).reverse();
        const unit = Object.fromEntries(texts(type?.unitKey).map((name) => [name, record.fields[name] ?? null]));
        return shownOf(asked, 'unit_history', { unit, day: at(asked.state).slice(0, 10), total: held.length, returned: held.length, complete: true, rows: held.map((s) => historyRow(asked, s)) }, held);
    },
    /** The records nearest a question, by the words they share with it and with their document. */
    toolRecordSearch(asked) {
        const { project, caller, input } = asked;
        const words = wordsOf(String(input.query));
        const near = ({ document, record }: Standing) => words.filter((w) => wordsOf(unmasked(project, `${record.statement} ${document.passages.map((p) => p.text).join(' ')}`)).includes(w)).length;
        const all = project.types.flatMap((type) => standings(asked, type).map((s) => ({ type, s, near: near(s) }))).sort((a, b) => b.near - a.near).slice(0, 12);
        return replied(asked, {
            best: 12, returned: all.length, complete: false, note: 'the records nearest the question by meaning, the best only', records: all.map(({ type, s, near: shared }) => ({
                id: idOf(s), document: s.document.documentId, type: type.name, statement: s.record.statement, fields: s.record.fields, event_period: null, distance: 1 / (1 + shared), day: dayOf(s.document), day_is: dayIs(s.document),
                standing: standingOf(s), ...(s.by === null ? {} : { closed_by: { document: s.by.document.documentId, record: null, day: dayOf(s.by.document) } }), ...writingOf(project, caller, s.document),
            })),
        });
    },

    createClosingGrant({ state, caller, project, input }) {
        const writers = texts(input.writers);
        if (writers.some((w) => w.startsWith('app_') && !project.apps.some((a) => a.appId === w))) throw new Refused('app_not_found');
        const grant = { grantId: minted(state, 'grt_', 24), writers, typeId: input.typeId ?? null, spaceId: input.spaceId ?? null, grantedBy: caller.subject, grantedAt: at(state) };
        project.grants.push(grant);
        return grant;
    },
    listClosingGrants: ({ project, input }) => paged(project.grants, 'grantId', input),
    deleteClosingGrant({ project, input }) {
        const found = project.grants.findIndex((g) => g.grantId === input.grantId);
        if (found < 0) throw new Refused('closing_grant_not_found');
        project.grants.splice(found, 1);
        return null;
    },
};
