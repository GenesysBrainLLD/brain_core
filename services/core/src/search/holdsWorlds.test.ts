// The worlds of the cases of what holds (testing/holdsCases.json): what a case is, its rows written as the stages leave them, each case a project of its
// own, and what a model's reply over one shows held to the memories it is told of (tools.ts, ToolOptions.onFragments). Two suites take them from here,
// with the test below, each on a database of its own, for how long the cases take: holdsCases.test.ts and toldWorlds.test.ts. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { readUnitHistory, searchRecords, type SaidIn, type StoreRead } from '../repositories/storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { IDENTITY_TAG_ANYWHERE, EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { recordTypes } from '../schema/index.ts';
import { RECORDS_PAGE, recordSearch, records, unitHistory, type HistoryReply, type RecordSearchReply, type RecordsReply, type ToolOptions, type UnitRow } from './tools.ts';
import { modelRowOf, recordFragments } from './rows.ts';
import { placesIn } from './written.ts';
import { lexicalText } from './lexical.ts';
import { searchPassages } from '../repositories/passageSearch.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { byCodePoint } from '../ingest/document/derived.ts';
import { foundFragments } from '../answer/tools.ts';

export type Kind = 'states' | 'changes' | 'ends' | 'corrects' | 'proposes';
export type Memory = {
    readonly id: string; readonly writer: string; readonly said: boolean; readonly stated: string; readonly statedAttested: boolean; readonly ticket: number;
    readonly covers?: readonly [string, string]; readonly readers?: readonly string[]; readonly text?: string; readonly version?: number;
    readonly mandate?: boolean; readonly provenance?: string;
    /** The words of its second passage, the body a record placed there rests on: its first's where none. */
    readonly body?: string;
    /** Whether its first passage is a table, each record on it a line's. */
    readonly table?: true;
    readonly replaces?: { readonly memory: string; readonly because: 'changed' | 'wrong'; readonly version?: number };
};
export type Rec = {
    readonly id: string; readonly memory: string; readonly type: string; readonly key: Readonly<Record<string, string | readonly string[] | null>>;
    readonly values: Readonly<Record<string, string>>; readonly kind?: Kind; readonly ended?: readonly string[];
    readonly period?: readonly [string | null, string | null]; readonly at?: string; readonly relative?: { readonly days: number; readonly length: number };
    readonly wrong?: Readonly<Record<string, string | null>>; readonly place?: string;
};
type UnitExpect = {
    readonly front?: Readonly<Record<string, readonly string[]>>; readonly ended?: readonly string[]; readonly corrected?: readonly string[];
    readonly proposed?: readonly string[]; readonly planned?: readonly string[]; readonly challenged?: readonly string[]; readonly unplaced?: readonly string[];
    readonly earlier?: readonly string[]; readonly notCompared?: boolean; readonly nextChange?: string | null; readonly sources?: number;
    /** The fields whose end stands beside the front undecided, its day a bound. */
    readonly endUndecided?: readonly string[];
    /** The values in front whose day shown is a bound, a receipt's. */
    readonly boundDays?: readonly string[];
    /** How many statements each list named holds, beyond the newest three it names. */
    readonly counted?: Readonly<Record<string, number>>;
    /** Each front value's records: those it names, the newest three, and how many there are where they are more. */
    readonly saidBy?: Readonly<Record<string, readonly [readonly string[], number | undefined]>>;
};
type EntryExpect = { readonly status: string; readonly min: number; readonly max: number; readonly challenged?: boolean };
/**
 * A field of a record that no longer holds, as a case says it: the value the record gives; what holds in its place, `now` or several,
 * `undecided`, or `not compared` with one another or with it -- each value, the memory that states it, its day --; else the day it `ended`, none
 * where it held no whole day; each `never held` where a source found it wrong or overtook it before its day.
 */
export type Told = readonly [field: string, value: string | null, how: `${'' | 'never held, '}${'now' | 'undecided' | 'not compared'}`,
        ...held: ReadonlyArray<readonly [value: string, memory: string, day: string | null]>]
    | readonly [field: string, value: string | null, how: `${'' | 'never held, '}ended`, day: string | null];
export type HoldsCase = {
    readonly name: string; readonly memories: readonly Memory[]; readonly records: readonly Rec[]; readonly reader: string; readonly day: string;
    readonly window?: readonly [string, string]; readonly authority?: 'own' | 'any';
    readonly expect: {
        readonly units?: Readonly<Record<string, UnitExpect>>; readonly entries?: Readonly<Record<string, EntryExpect>>; readonly standalone?: readonly string[];
        readonly heldIn?: readonly string[]; readonly eventIn?: readonly string[]; readonly since?: Readonly<Record<string, string>>;
        readonly attestedUntil?: Readonly<Record<string, string>>; readonly startOf?: Readonly<Record<string, string | null>>;
        readonly search?: SearchExpect;
        /** What of each record no longer holds, as a model is told it beside the record and the row it stands in (Told); a record of none, unnamed. */
        readonly moved?: Readonly<Record<string, readonly Told[]>>;
        /** The memories, beside those of what holds now, whose words say that a record's field told holds no more, or since when what does holds. */
        readonly proved?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
        /** What stands beside each memory's row of the search, sorted: why, the memory of its document, the value; and the writers' a search reads. */
        readonly beside?: Readonly<Record<string, ReadonlyArray<readonly [why: string, memory: string, value: string | null]>>>;
        readonly besideWriters?: readonly string[];
        /** A read filtered on what holds, `where` of the records tool, and the units it hands back with their fronts. */
        readonly handed?: {
            readonly type: string; readonly where: Readonly<Record<string, unknown>>; readonly units: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
            /** How many units the read counts, where its filter bounds them; null where it counts none. */
            readonly total?: number | null;
            /** Of a read over a window, what each unit handed held in it as its row says: by field, each value, the first and last day of a stretch. */
            readonly window?: Readonly<Record<string, Readonly<Record<string, ReadonlyArray<readonly [value: string, from: string, to: string]>>>>>;
        };
        /** How many units the reader reads, of every type the case writes. */
        readonly count?: number;
    };
    /** A closing grant naming every agent of the case: of each type it writes, or of the types named, or of its Space (SPACE_SCOPE). */
    readonly granted?: boolean | readonly string[];
    /** The agents the closing grant names, where not every agent of the case. */
    readonly grantees?: readonly string[];
    /** The organizations' names each class of the case's one generation holds, the first its root: read at that generation. */
    readonly classes?: ReadonlyArray<readonly string[]>;
};

export const md5 = (text: string) => createHash('md5').update(text).digest('hex');
/** A value with every object's keys in order, so that two written alike compare alike. */
export const sortedKeys = (value: unknown): unknown => (Array.isArray(value) ? value.map(sortedKeys) : value === null || typeof value !== 'object' ? value
    : Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sortedKeys(v)])));
export const tagOf = (type: string, name: string) => `[${type}_${md5(`${type}/${name}`).slice(0, 16)}]`;
/** An identity's tag wherever it stands in a text, as the schema's checks find one. */
export const TAGS = new RegExp(IDENTITY_TAG_ANYWHERE, 'g');
/** A name a list's element writes in braces: the case writes its organization's tag in its place, as a masking leaves it. */
export const NAMED = /\{([^{}]+)\}/g;
/** A grant's scope that is the case's Space, not a type. */
export const SPACE_SCOPE = 'the Space';
/** What a case expects of the search: by memory, the memory displacing its row and `now`, that memory's text; none for a row displaced by none. */
type SearchExpect = Readonly<Record<string, { readonly displacedBy: string | null; readonly now: string | null }>>;

export let s: ScratchDatabase;
/** The vector every passage's question and every record is given: each as near as the others, every one found. */
export const NEAR = [1, ...new Array<number>(EMBEDDING_DIMENSIONS - 1).fill(0)];
export const SPACE = 'space-holds';
export const OWNER = 'owner';
export const READER = 'reader';
export const amountOf = (text: string) => text.replace(/\[(AMOUNT|ADDRESS|DOB)_([a-z0-9]+)_(\d+)\]/g, (_m, t: string, ns: string, n: string) => `[${t}_${md5(ns).slice(0, 16)}_${n}]`);
export const nextDay = (day: string, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A preference of a person, which no base type holds: the cases' own, declared. */
const PREFERENCE = {
    typeName: 'preference', version: 1, origin: 'declared' as const, standard: null, description: 'A preference someone states: about what, and what they prefer.',
    fields: [{ name: 'who', type: 'string', description: 'whose preference', required: false }, { name: 'topic', type: 'string', description: 'about what', required: false },
        { name: 'value', type: 'string', description: 'what they prefer', required: false }],
    unitKey: ['who', 'topic'], personalValues: [], period: null, succession: 'state' as const, subject: [['who']], reference: null, commonOrder: false,
};
/** A survey's item, one a berth, which agents hand each other: a type that keeps a common order, and its twin that keeps none. */
const SURVEY = {
    typeName: 'survey_item', version: 1, origin: 'declared' as const, standard: null, description: 'An item of a survey: a berth, its status and what was found.',
    fields: [{ name: 'berth', type: 'string', description: 'the berth', required: false }, { name: 'status', type: 'string', description: 'open or closed', required: false },
        { name: 'finding', type: 'string', description: 'what was found', required: false }],
    unitKey: ['berth'], personalValues: [], period: null, succession: 'state' as const, subject: [['berth']], reference: null, commonOrder: true,
};
const SURVEY_NOTE = { ...SURVEY, typeName: 'survey_note', commonOrder: false };
/** A rate valid over a span of days, which no base type holds: a state whose period runs from one date to another. */
const RATE = {
    typeName: 'rate', version: 1, origin: 'declared' as const, standard: null, description: 'A rate and the days it is valid.',
    fields: [{ name: 'item', type: 'string', description: 'what it is the rate of', required: false }, { name: 'value', type: 'string', description: 'the rate', required: false },
        { name: 'valid_from', type: 'date', description: 'from', required: false }, { name: 'valid_to', type: 'date', description: 'to', required: false }],
    unitKey: ['item'], personalValues: [], period: { from: 'valid_from', to: 'valid_to' }, succession: 'state' as const, subject: [['item']], reference: null,
    commonOrder: false,
};
/** A ferry's sailing, which no base type holds: an occurrence keyed by its legs, each from one port to the next, and its day. */
const SAILING = {
    typeName: 'sailing', version: 1, origin: 'declared' as const, standard: null, description: 'A sailing of a ferry: its legs, each from a port to the next, and its day.',
    fields: [{ name: 'legs', type: 'list', description: 'its legs, each from a port to the next', required: false },
        { name: 'day', type: 'date', description: 'the day it sails', required: false }],
    unitKey: ['legs', 'day'], personalValues: [], period: { at: 'day' }, succession: 'each' as const, subject: [['legs']], reference: null, commonOrder: false,
};
export const CONTRACTS = new Map([...BASE_VOCABULARY, PREFERENCE, SURVEY, SURVEY_NOTE, RATE, SAILING].map((t) => [t.typeName, t]));

/** A case's writer as the product holds it: a person speaks as a subject of her own, an agent as an app with its key. */
export function writerOf(writer: string) {
    const [ns, speaker] = writer.includes('/') ? writer.split('/') as [string, string] : [writer, 'agent'];
    return speaker === 'agent'
        ? { ownerKind: 'app', ownerId: `app_${md5(`app/${ns}`).slice(0, 24)}`, key: `key_${md5(`key/${ns}`).slice(0, 24)}`, speaker }
        : { ownerKind: 'subject', ownerId: ns, key: null, speaker };
}

/** A record's fields as its stage writes them: an entity field a tag of its name, every other value as written, the type's period's day. */
export function fieldsOf(r: Rec) {
    const contract = CONTRACTS.get(r.type)!;
    const types = new Map(contract.fields.map((f) => [f.name, f.type]));
    const out: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(r.key)) {
        if (value === null) continue;
        out[field] = typeof value !== 'string' ? value.map((e) => e.replace(NAMED, (_m, name: string) => tagOf('ORGANIZATION', name)))
            : types.get(field) === 'entity' && value !== 'self' ? tagOf(field === 'holder' ? 'PERSON' : 'ORGANIZATION', value)
            : types.get(field) === 'list' ? [value] : value;
    }
    for (const [field, value] of Object.entries(r.values)) out[field] = amountOf(value);
    const period = contract.period as Record<string, string> | null;
    if (period?.within !== undefined && r.period !== undefined) out[period.within] = `[${r.period[0]},${r.period[1]})`;
    if (period?.at !== undefined && r.at !== undefined) out[period.at] = r.at;
    if (period?.by !== undefined && r.at !== undefined) out[period.by] = r.at;
    return out;
}

/** A record's unit key as its stage writes it: its subject's group whole, else no unit; [type, participants, the keyed words], a list a set in code point order. */
export function unitKeyOf(r: Rec, fields: Record<string, unknown>) {
    const contract = CONTRACTS.get(r.type)!;
    if (contract.unitKey.length === 0) return null;
    const group = contract.subject.find((g) => g.every((f) => fields[f] !== undefined));
    if (group === undefined) return null;
    const keyed = contract.reference !== null && fields[contract.reference] !== undefined ? [...group, contract.reference]
        : contract.unitKey.filter((f) => !contract.subject.some((g) => g !== group && g.includes(f)));
    const words: Record<string, unknown> = {};
    for (const f of keyed) if (fields[f] !== undefined) words[f] = Array.isArray(fields[f]) ? [...new Set(fields[f] as string[])].sort(byCodePoint) : fields[f];
    const handles = [...new Set(JSON.stringify(words).match(TAGS) ?? [])].sort();
    return [r.type, handles, words];
}

/** A record's period as its stage writes it: an occurrence's one day both its bounds; a type's `at` or deadline its day; a relative time on an attested day. */
function periodOf(r: Rec, fields: Record<string, unknown>, m: Memory): string | null {
    const contract = CONTRACTS.get(r.type)!;
    const period = contract.period as Record<string, string> | null;
    if (r.relative !== undefined) {
        if (!m.statedAttested) return null;
        const from = nextDay(m.stated, r.relative.days);
        return `[${from},${nextDay(from, r.relative.length)})`;
    }
    // A day of the `at` form wider than a day -- a month, a year --, which the stage writes as the span it names.
    if (r.at !== undefined && r.period !== undefined) return `[${r.period[0] ?? ''},${r.period[1] ?? ''})`;
    // A value of the `at` or `by` form that names a day is its period; words that name none the stage keeps as words, with no period.
    const day = period?.at ?? period?.by;
    if (day !== undefined && typeof fields[day] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fields[day] as string)) return `[${fields[day]},${nextDay(fields[day] as string)})`;
    if (contract.succession === 'each' && typeof fields.date === 'string') return `[${fields.date},${nextDay(fields.date)})`;
    if (r.period !== undefined) return `[${r.period[0] ?? ''},${r.period[1] ?? ''})`;
    return null;
}

/** One case's world: its project, its catalog, a document a memory at its third stage, its records, the grant any writer closing names. */
export async function worldOf(c: HoldsCase, n: number) {
    const project = `prj-holds-${n}`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'Holds')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${SPACE}, 'A Space')`;
    await s.db.insert(recordTypes).values([...CONTRACTS.values()].map((t) => ({ ...t, projectId: project })));
    const typeIds = new Map((await s.sql<Array<{ type_name: string; type_id: string }>>`SELECT type_name, type_id FROM core.record_types WHERE project_id = ${project}`)
        .map((r) => [r.type_name, r.type_id]));
    const docs = new Map<string, { id: string; version: number; fingerprint: string; owner: ReturnType<typeof writerOf>; published: boolean; memory: Memory }>();
    for (const m of c.memories) {
        const id = `doc_${md5(`${c.name}/${m.id}`)}`;
        docs.set(m.id, { id, version: m.version ?? 1, fingerprint: md5(id).repeat(2), owner: writerOf(m.writer), published: m.readers === undefined, memory: m });
    }
    for (const m of c.memories) {
        const d = docs.get(m.id)!;
        const replaced = m.replaces === undefined ? undefined : docs.get(m.replaces.memory);
        const publication = d.published ? spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: d.owner.ownerId, memoryId: d.id, sourceDigest: 'c'.repeat(64) }) : null;
        const said = m.said;
        await s.sql`INSERT INTO core.documents ${s.sql({ project_id: project, cluster_id: SPACE, document_id: d.id, owner_kind: d.owner.ownerKind, owner_id: d.owner.ownerId,
            source_doc: said ? `mem_${md5(d.id)}` : `pdf_${md5(d.id).slice(0, 16)}`, received_version: d.version })}`;
        const issued = !said && m.statedAttested ? m.stated : null;
        const briefed = issued !== null || m.covers !== undefined;
        const briefNs = md5(`brief/${d.id}`).slice(0, 16);
        await s.sql.begin(async (tx) => {
            if (briefed) {
                await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: project, ns: briefNs, owner_kind: 'family', cluster_id: SPACE, memory_id: d.id.slice(4), masked_by: 'TEST' })}`;
            }
            await tx`UPDATE core.documents SET version = ${d.version}, stage = 3, version_at = ${`${m.stated}T12:00:00Z`}, version_ticket = ${m.ticket},
                speaker = ${d.owner.speaker}, source = ${said ? 'said' : 'document'}, source_fingerprint = ${d.fingerprint}, erasure_mark = ${[d.version, 3, 0]},
                records_mark = 0, coverage = ${tx.json({})}, space_publication = ${publication === null ? null : tx.json(publication)},
                records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: said ? 1 : 0 })},
                brief = ${briefed ? tx.json({ title: 'A document', kind: 'notice' }) : null}, brief_ns = ${briefed ? briefNs : null},
                document_period = ${m.covers === undefined ? null : `[${m.covers[0]},${m.covers[1]})`},
                document_period_label = ${m.covers === undefined ? null : 'as the document says'}, issued = ${issued},
                administered = ${m.mandate === true}, writer_key = ${d.owner.key},
                replaces_document = ${replaced?.id ?? null}, replaces_version = ${replaced === undefined ? null : m.replaces!.version ?? replaced.version},
                replaces_because = ${m.replaces?.because ?? null}
                WHERE project_id = ${project} AND document_id = ${d.id}`;
            for (const ordinal of [1, 2]) {
                const text = (ordinal === 2 ? m.body : undefined) ?? m.text ?? `The memory ${m.id}.`;
                await tx`INSERT INTO core.passages ${tx({ project_id: project, document_id: d.id, version: d.version, ordinal, page: 1,
                    text, is_table: m.table === true && ordinal === 1, tags: [], mention_lookup: tx.json([]), space_key: md5(`${project}/${SPACE}`) })}`;
                await tx`INSERT INTO core.passage_lexicon ${tx({ space_key: md5(`${project}/${SPACE}`), project_id: project, cluster_id: SPACE, document_id: d.id, ordinal,
                    owner_kind: d.owner.ownerKind, owner_id: d.owner.ownerId, space_publication: publication === null ? null : tx.json(publication),
                    lexicon: lexicalText(text), source: said ? 'said' : 'document' })}`;
            }
            for (const r of c.records.filter((x) => x.memory === m.id)) {
                const fields = fieldsOf(r);
                const key = unitKeyOf(r, fields);
                const kind = r.kind ?? 'states';
                const marks = kind === 'ends' ? Object.fromEntries((r.ended ?? []).map((f) => [f, null]))
                    : kind === 'corrects' ? Object.fromEntries([...new Set([...Object.keys(r.values), ...Object.keys(r.wrong ?? {})])]
                        .map((f) => [f, r.wrong?.[f] === undefined || r.wrong[f] === null ? null : amountOf(r.wrong[f]!)])) : null;
                const memoryId = md5(`${c.name}/${r.id}`);
                const content = `${r.type} ${JSON.stringify(fields)}`;
                const tags = [...new Set(`${content} ${JSON.stringify(key)}`.match(TAGS) ?? [])].sort();
                const ns = memoryId.slice(-16);
                await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: project, ns, owner_kind: 'family', cluster_id: SPACE, memory_id: memoryId, masked_by: 'TEST' })}`;
                await tx`INSERT INTO core.memories ${tx({ project_id: project, cluster_id: SPACE, memory_id: memoryId, owner_kind: d.owner.ownerKind, owner_id: d.owner.ownerId,
                    source: said ? 'said' : 'document', memory_type: r.type, type_version: 1, type_id: typeIds.get(r.type)!, content, extracted_fields: tx.json(fields as never),
                    space_publication: !d.published ? null : tx.json(spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: d.owner.ownerId, memoryId,
                        sourceDigest: 'c'.repeat(64) })), tags, entity_anchors: tags, tier3_ns: ns,
                    event_period: periodOf(r, fields, m), event_period_label: periodOf(r, fields, m) === null ? null : 'as the record states it',
                    unit_key: key === null ? null : tx.json(key as never), asserts: kind, mark_fields: marks === null ? null : tx.json(marks as never),
                    document_id: d.id, document_version: d.version, source_fingerprint: d.fingerprint, passage_ordinal: r.place === 'body' ? 2 : 1, erasure_mark: 0 })}`;
                await tx`INSERT INTO core.record_vectors ${tx({ space_key: md5(`${project}/${SPACE}`), project_id: project, cluster_id: SPACE, memory_id: memoryId,
                    embedding: `[${NEAR.join(',')}]`, embedding_model: EMBEDDING_SPACE_STAMP })}`;
                for (const [i, participant] of ((key?.[1] ?? []) as string[]).entries()) {
                    await tx`INSERT INTO core.record_participants ${tx({ project_id: project, cluster_id: SPACE, memory_id: memoryId, ordinal: i + 1, participant, role: 'subject' })}`;
                }
            }
        });
    }
    if ((c.authority ?? 'own') === 'any' || c.granted !== undefined) {
        const apps = c.grantees?.map((writer) => writerOf(writer).ownerId).sort()
            ?? [...new Set([...docs.values()].filter((d) => d.owner.ownerKind === 'app').map((d) => d.owner.ownerId))].sort();
        const scopes = Array.isArray(c.granted) ? c.granted : [...new Set(c.records.map((r) => r.type))];
        for (const scope of scopes) {
            await s.sql`INSERT INTO core.closing_grants ${s.sql({ project_id: project, grant_id: `grt_${md5(`${c.name}/${scope}`).slice(0, 24)}`, writers: apps,
                type_id: scope === SPACE_SCOPE ? null : typeIds.get(scope)!, cluster_id: scope === SPACE_SCOPE ? SPACE : null, granted_by: OWNER,
                granted_at: new Date(), idempotency_key_digest: md5(`${project}/${scope}`).repeat(2), request_fingerprint: md5(c.name).repeat(2) })}`;
        }
    }
    // A class of the case's one generation: each name's identity, the first the root of the others.
    if (c.classes !== undefined) {
        await s.sql`INSERT INTO core.identity_generations ${s.sql({ project_id: project, generation: 1, published_at: new Date(), erasure_mark: 0 })}`;
        for (const names of c.classes) {
            const ids = names.map((name) => tagOf('ORGANIZATION', name).slice(-17, -1));
            for (const id of ids) {
                await s.sql`INSERT INTO core.entity_identity ${s.sql({ project_id: project, entity_id: id, entity_class: 'name', entity_type: 'ORGANIZATION', commitment: `${id}${md5(id)}${id}` })}`;
            }
            for (const id of ids.slice(1)) await s.sql`INSERT INTO core.identity_roots ${s.sql({ project_id: project, generation: 1, entity_id: id, root_id: ids[0]! })}`;
        }
    }
    const recordOf = new Map(c.records.map((r) => [md5(`${c.name}/${r.id}`), r.id]));
    return { project, recordOf, docs };
}

/** The case's reader, in its world's Space, at its generation. */
export const readOf = (c: HoldsCase, project: string): StoreRead & { generation: number } => ({ reader: { kind: 'subject', subject: READER } satisfies MemoryReader,
    scope: { projectId: project, clusterIds: [SPACE] }, generation: c.classes === undefined ? 0 : 1 });
/** The memory each document of a case is. */
export const memoriesOf = (docs: ReadonlyMap<string, { readonly id: string }>) => new Map([...docs].map(([memory, d]) => [d.id, memory]));

/** A text with each organization's tag its class's first name's: two names of one identity the same. */
export const rootedIn = (c: HoldsCase) => (text: string): string => (c.classes ?? []).reduce((all, names) =>
    names.reduce((t, name) => t.replaceAll(tagOf('ORGANIZATION', name), tagOf('ORGANIZATION', names[0]!)), all), text);

/** A document's id or a record's, wherever a reply names one. */
const DOCUMENT_OR_RECORD = /"(?:(doc_[0-9a-f]{32})|([0-9a-f]{32}))"/gu;
/**
 * A tool's reply to the model, with the memories its fragments come from (written.ts, Fragment), `told`, each at the version its document is read at and in a
 * write of its own, and those the reply names by a document's id or a record's.
 */
export async function followed(c: HoldsCase, docs: ReadonlyMap<string, { readonly id: string; readonly version: number }>, recordOf: ReadonlyMap<string, string>, ask: (options: ToolOptions) => Promise<unknown>) {
    const memoryOf = memoriesOf(docs);
    const memoryOfRecord = new Map([...recordOf].map(([id, record]) => [id, c.records.find((r) => r.id === record)!.memory]));
    const told = new Set<string>();
    const reply = await ask({ now: () => Date.parse(`${c.day}T12:00:00Z`), forModel: true, onFragments: (fragments) => {
        for (const [document, version, write, ownerKind, ownerId, speaker] of placesIn(fragments)) {
            const memory = memoryOf.get(document)!;
            assert.equal(version, docs.get(memory)!.version, `${memory} at the version read`);
            const by = writerOf(c.memories.find((m) => m.id === memory)!.writer);
            assert.deepEqual([ownerKind, ownerId, speaker], [by.ownerKind, by.ownerId, by.speaker], `${memory} by its writer`);
            // Its records' or its brief's: a page of these worlds names none.
            assert.ok(write === null || write === md5(`brief/${document}`).slice(0, 16) || [...memoryOfRecord].some(([id, of]) => of === memory && id.endsWith(write)), `${memory} in a write of its own, ${String(write)}`);
            told.add(memory);
        }
    } });
    assert.ok(!('error' in (reply as object)), JSON.stringify(reply));
    const named = new Set([...JSON.stringify(reply).matchAll(DOCUMENT_OR_RECORD)].flatMap(([, document, record]) => (document !== undefined ? memoryOf.get(document) : memoryOfRecord.get(record!)) ?? []));
    return { reply, told, named };
}
/** The days a memory says by itself and by its records: its own, the first its document covers and the first past it, and each record's period's alike. */
const daysOf = (c: HoldsCase, m: Memory, records: readonly Rec[]): string[] => [m.stated, ...m.covers ?? [],
    ...records.flatMap((r) => (periodOf(r, fieldsOf(r), m) ?? '').match(/\d{4}-\d{2}-\d{2}/gu) ?? [])];
/**
 * What a unit's row says that no memory told says (`told`): the unit's words, by a statement of the unit; a value, by one that gives it in its field; a day,
 * by a memory whose own it is or whose records state it, the last a value held on by one of the day after; none of a window's own ends.
 */
export function unsaid(c: HoldsCase, type: string, row: UnitRow, told: ReadonlySet<string>, window?: readonly [string, string]): string[] {
    const wordsOf = (words: unknown) => rootedIn(c)(JSON.stringify(sortedKeys(words)));
    const of = c.records.filter((r) => told.has(r.memory) && r.type === type && (row.unit === null || wordsOf(unitKeyOf(r, fieldsOf(r))?.[2]) === wordsOf(row.unit)));
    const said = c.memories.filter((m) => told.has(m.id)).flatMap((m) => daysOf(c, m, of.filter((r) => r.memory === m.id)));
    const gives = (field: string, value: string) => (field === '_state' ? of.length > 0 : of.some((r) => fieldsOf(r)[field] === value));
    const day = (of: string, which: string | null | undefined, days: readonly string[] = said) => (which === null || which === undefined || days.includes(which) ? [] : [`${of} ${which}`]);
    return [
        ...(of.length > 0 ? [] : [`the words ${JSON.stringify(row.unit)}`]),
        ...Object.entries(row.front).flatMap(([field, values]) => values.flatMap((v) => [...(gives(field, v.value) ? [] : [`${field} ${v.value}`]), ...day(`${field} stated`, v.day)])),
        ...Object.entries(row.since ?? {}).flatMap(([field, since]) => day(`${field} since`, since)),
        ...Object.entries(row.attested_until ?? {}).flatMap(([field, until]) => day(`${field} until`, until, c.memories.filter((m) => told.has(m.id)).flatMap((m) => m.covers?.[1] ?? []))),
        ...(row.ended ?? []).flatMap((e) => day(`${e.fields.join(', ')} ended`, e.day)), ...day('next change', row.next_change), ...day('held', row.occurrence?.day),
        ...Object.entries(row.held_in ?? {}).flatMap(([field, held]) => held.flatMap((h) => [...(gives(field, h.value) ? [] : [`in the window, ${field} ${h.value}`]),
            ...(h.from === window?.[0] ? [] : day(`in the window, ${field} ${h.value} from`, h.from)), ...(h.to === window?.[1] ? [] : day(`in the window, ${field} ${h.value} to the day before`, nextDay(h.to)))])),
    ];
}
/** What a row counts, which is nobody's words, and what a writing says of itself (search/written.ts). */
const COUNTED = new Set(['count', 'said_by_total', 'sources', 'written', 'distance', 'score', 'statement', 'text', 'now_text']);
/**
 * What a row of any tool shows that no memory told says (`told`), whatever its members: each document and each record it names; each day, by a memory whose own it is or
 * whose records state it, a last day by one of the day after; each value, by a record that gives it or finds it wrong; and that a record stands behind, wrong or
 * challenged, by another memory's word, its own period's end aside.
 */
function unsaidOf(c: HoldsCase, row: unknown, told: ReadonlySet<string>): string[] {
    const of = c.records.filter((r) => told.has(r.memory));
    const days = new Set(c.memories.filter((m) => told.has(m.id)).flatMap((m) => daysOf(c, m, of.filter((r) => r.memory === m.id))));
    const values = new Set(of.flatMap((r) => [...Object.values(fieldsOf(r)), ...Object.values(r.wrong ?? {})]).map((value) => JSON.stringify(value)));
    const memoryOf = new Map([...c.memories.map((m) => [`doc_${md5(`${c.name}/${m.id}`)}`, m.id] as const), ...c.records.map((r) => [md5(`${c.name}/${r.id}`), r.memory] as const)]);
    const recordOf = new Map(c.records.map((r) => [md5(`${c.name}/${r.id}`), r]));
    const out: string[] = [];
    const walk = (value: unknown, path: string): void => {
        if (Array.isArray(value)) for (const each of value) walk(each, path);
        else if (value !== null && typeof value === 'object') for (const [member, each] of Object.entries(value)) { if (!COUNTED.has(member) && !(member === 'now' && typeof each === 'string')) walk(each, `${path}.${member}`); }
        else if (typeof value !== 'string') return;
        else if (memoryOf.has(value)) { if (!told.has(memoryOf.get(value)!)) out.push(`${path} ${memoryOf.get(value)}`); }
        else if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) { if (!days.has(value) && !(/\.(?:to|last_day)$/u.test(path) && days.has(nextDay(value)))) out.push(`${path} ${value}`); }
        else if (path.endsWith('.value') && !values.has(JSON.stringify(value))) out.push(`${path} ${value}`);
    };
    walk(row, '');
    // A record another memory's word put where it stands: one of the memory's own aside, and one its own period or its document's ended.
    const marked = (id: string, standing: string) => {
        const r = recordOf.get(id)!;
        const alone = c.records.filter((x) => x.memory === r.memory).length === 1;
        const ended = standing === 'earlier' && (r.period?.[1] != null || c.memories.find((m) => m.id === r.memory)!.covers !== undefined);
        const wrongBy = c.memories.filter((m) => m.replaces?.memory === r.memory && m.replaces.because === 'wrong' && m.readers === undefined);
        const corrected = c.records.some((x) => x.kind === 'corrects' && told.has(x.memory));
        return !alone || ended || ([...told].some((memory) => memory !== r.memory) && (standing !== 'corrected' || corrected || wrongBy.length === 0 || wrongBy.some((m) => told.has(m.id)))) ? [] : [`${r.id} ${standing}`];
    };
    const { id, standing, ...lists } = row as { readonly id?: readonly [string, string]; readonly standing?: string } & Readonly<Record<string, { readonly newest?: ReadonlyArray<readonly [string, string]> }>>;
    if (id !== undefined && ['earlier', 'corrected', 'challenged'].includes(standing ?? '')) out.push(...marked(id[1], standing!));
    for (const list of ['earlier', 'corrected', 'challenged']) for (const [, record] of lists[list]?.newest ?? []) out.push(...marked(record, list));
    return out;
}
/**
 * What the model's tools show of a case that no memory they are told of says, row by row: of its units, a day asked and every day of the case (unsaid too); each
 * statement of each unit's history, told apart; each record nearest a question; and each row of a search.
 */
export async function outliving(c: HoldsCase, project: string, recordOf: ReadonlyMap<string, string>, docs: ReadonlyMap<string, { readonly id: string; readonly version: number; readonly published: boolean }>): Promise<string[]> {
    const read = readOf(c, project);
    const days = c.memories.flatMap((m) => daysOf(c, m, c.records.filter((r) => r.memory === m.id))).sort();
    const window = [days[0]!, days.at(-1)!] as const;
    const memoryOf = memoriesOf(docs);
    const toldBy = (from: ReadonlyArray<readonly SaidIn[]>) => new Set(from.flat().map(([document]) => memoryOf.get(document)!));
    const of = (what: string, row: unknown, told: ReadonlySet<string>) => unsaidOf(c, row, told).map((unsaid) => `${what}: ${unsaid}`);
    const units = [...new Set(c.records.map((r) => r.type))].flatMap((type) => [undefined, window].map(async (held) => {
        const page = await followed(c, docs, recordOf, (options) => records(s.db, read, { type, ...(held === undefined ? {} : { where: { held_in: held } }) }, options));
        return (page.reply as RecordsReply).rows.flatMap((row) => [...unsaid(c, type, row, page.told, held), ...unsaidOf(c, { ...row, held_in: undefined }, page.told)].map((what) => `records of ${type}: ${what}`));
    }));
    // The rows of a unit's history are the same whichever of its records names it: asked by one record of each unit, of three units at the most.
    const byUnit = new Map(c.records.filter((r) => docs.get(r.memory)!.published).map((r) => [JSON.stringify([r.type, unitKeyOf(r, fieldsOf(r)) ?? r.id]), r.id]));
    const readable = [...recordOf].filter(([, record]) => [...byUnit.values()].includes(record)).map(([id]) => id);
    const histories = readable.slice(0, 3).map(async (id) => {
        const { reply } = await followed(c, docs, recordOf, (options) => unitHistory(s.db, read, { record: [SPACE, id] }, options));
        const { statements } = await readUnitHistory(s.db, { ...read, saidIn: true, day: c.day, record: [SPACE, id], rows: RECORDS_PAGE });
        return (reply as HistoryReply).rows.flatMap((row, at) => of(`the history of ${recordOf.get(row.id[1])}`, row, toldBy([[statements[at]!.saidIn], statements[at]!.marksIn ?? []])));
    });
    const nearest = followed(c, docs, recordOf, (options) => recordSearch(s.db, read, { vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP }, options)).then(async ({ reply }) => {
        const told = new Map((await searchRecords(s.db, { ...read, vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day, generation: read.generation, moved: true }))
            .map((row) => [row.memoryId, toldBy([placesIn(recordFragments(row, row))])]));
        return (reply as RecordSearchReply).records.flatMap((row) => of(`${recordOf.get(row.id[1])} nearest a question`, row, told.get(row.id[1])!));
    });
    const found = searchPassages(s.db, { ...read, question: c.memories.map((m) => `${m.text ?? `The memory ${m.id}.`} ${m.body ?? ''}`).join(' '), vector: NEAR, embeddingModel: EMBEDDING_SPACE_STAMP, day: c.day, forModel: true })
        .then((rows) => rows.flatMap((row) => of(`a search's row of ${memoryOf.get(row.documentId)}`, modelRowOf(row), toldBy([placesIn(foundFragments([row]))]))));
    return (await Promise.all([...units, ...histories, nearest, found])).flat();
}

export const said = (id: string, writer: string, stated: string, ticket: number, text: string, more: Partial<HoldsCase['memories'][number]> = {}) => ({
    id, writer, said: true, stated, statedAttested: true, ticket, text, ...more });
/** A berth of an organization, which every list finds by it: its statements in notes, whose writers close none of each other's, or in items, which any may. */
export const PIER = tagOf('ORGANIZATION', 'Saltmarsh');
export const pierBerth = (id: string, memory: string, values: Readonly<Record<string, string>>, more: Partial<Rec> = {}): Rec => ({ id, memory, type: 'survey_note', key: { berth: PIER }, values, ...more });
export const [PIER_A, PIER_B, PIER_C] = ['ns-tallow/agent', 'ns-quill/agent', 'ns-harbour/person'];

/** A memory of a berth and its record, a state's, of a period where given: the third writer's, or as `more` and `of` say. */
export const fact = (id: string, stated: string, ticket: number, values: Readonly<Record<string, string>>, period?: Rec['period'], more: Partial<Memory> = {}, of: Partial<Rec> = {}) =>
    [said(id, PIER_C, stated, ticket, `Of the berth, by ${id}.`, more), pierBerth(`${id}s`, id, values, { type: 'survey_item', ...(period === undefined ? {} : { period }), ...of })] as const;

before(async () => {
    s = await createScratchDatabase();
    for (const user of [OWNER, READER]) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
});
after(async () => { await s?.drop(); });

test('a case is a project of its own: each of its memories a document, each record on its memory\'s and in its write, and what a tool shows of it is told of its own memories alone', async () => {
    const worlds = await Promise.all(['one', 'another'].map(async (name, n) => {
        const c: HoldsCase = { name: `a case of its own, ${name}`, reader: 'r', day: '2040-04-01', expect: {}, memories: [1, 2].map((k) => said(`m${k}`, PIER_C, `2040-03-0${k}`, k, 'Of the berth.')),
            records: [1, 2].map((k) => pierBerth(`${name}${k}`, `m${k}`, { status: `state ${k}` }, { kind: 'changes' })) };
        return { c, ...await worldOf(c, 1_000_000 + n) };
    }));
    for (const { c, project, docs, recordOf } of worlds) {
        const rows = await s.sql<Array<{ document: string; record: string }>>`SELECT d.document_id AS document, m.memory_id AS record FROM core.documents AS d
            JOIN core.memories AS m ON m.project_id = d.project_id AND m.document_id = d.document_id AND m.tier3_ns = pg_catalog.right(m.memory_id, 16) WHERE d.project_id = ${project} ORDER BY d.version_ticket`;
        assert.deepEqual(rows.map((row) => [row.document, recordOf.get(row.record)]), c.records.map((r) => [docs.get(r.memory)!.id, r.id]));
        const { reply, told } = await followed(c, docs, recordOf, (options) => records(s.db, readOf(c, project), { type: 'survey_note' }, options));
        assert.deepEqual([(reply as RecordsReply).rows.length, [...told].sort()], [1, ['m1', 'm2']]);
        assert.deepEqual(await outliving(c, project, recordOf, docs), []);
    }
});
