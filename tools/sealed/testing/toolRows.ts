// The rows the opened tools read, written as the stages write them into the sealed world's scratch database (as
// services/core/src/search/tools.test.ts writes its own): the catalog's types, a document at its third stage published to a Space -- its
// passages, a table's lines, its records and their participants and vectors --, so that a lesson calls a tool through its sealed route on
// rows that name an invented person by the tag the masker mints for her name; the classes of its names, published; and what a records
// reply's rows, a unit each, show of the records that state them. Every value is invented.

import { createHash } from 'node:crypto';
import { spacePublicationOf } from '../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../../../services/core/src/catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../../../services/core/src/embedding/space.ts';
import { vectorOf } from '../../../services/core/src/embedding/testing/transport.ts';
import { publishGeneration } from '../../../services/core/src/repositories/identityGenerations.ts';
import { EMBEDDING_DIMENSIONS, IDENTITY_TAG_ANYWHERE } from '../../../services/core/src/schema/columns.ts';
import type { UnitRow } from '../../../services/core/src/search/tools.ts';
import type { SealedWorld } from './world.ts';

/** A record: its type, statement and fields, its participants by tag and role, the passage it stands on, and its unit's own key where it has one. */
export type ToolRecord = {
    readonly type: string; readonly statement: string; readonly fields: Record<string, unknown>; readonly participants: ReadonlyArray<readonly [string, string]>;
    readonly passage?: number; readonly unit?: Record<string, unknown>;
};
/** A name's lookup pair of a passage, as the masker writes it: its key, the person's tag and the name's component. */
export type LookupPair = { readonly key: string; readonly anchor: string; readonly component: 'first' | 'surname' };
/**
 * A document: its id, its Space, its writer's namespace (a subject's by default) and what its version is (none by default), its pages'
 * passages (a text, or a table's lines, each with its lookup pairs), its records, its forms written as one.
 */
export type ToolDocument = {
    readonly id: string; readonly space: string; readonly owner: string; readonly ownerKind?: 'subject' | 'app'; readonly source?: 'document' | 'said';
    readonly passages: ReadonlyArray<{ readonly page: number; readonly text?: string; readonly table?: ReadonlyArray<readonly string[]>; readonly lookup?: readonly LookupPair[] }>;
    readonly records: readonly ToolRecord[];
    readonly forms?: ReadonlyArray<readonly [long: string, short: string]>;
};

const TAGS = new RegExp(IDENTITY_TAG_ANYWHERE, 'g');
const tagsIn = (...texts: string[]) => [...new Set(texts.flatMap((t) => t.match(TAGS) ?? []))].sort();
const DIGEST = 'c'.repeat(64);
let lastRecord = 0x2000;

/** The catalog's types for a project, as its creation writes them. */
export async function catalogOf(world: SealedWorld, project: string): Promise<void> {
    const sql = world.h.scratch.sql;
    for (const t of BASE_VOCABULARY as ReadonlyArray<Record<string, unknown>>) {
        await sql`INSERT INTO core.record_types ${sql({
            project_id: project, type_name: t.typeName as string, version: t.version as number, origin: t.origin as string, standard: (t.standard ?? null) as string | null,
            description: t.description as string, fields: sql.json(t.fields as never), unit_key: sql.json(t.unitKey as never),
            personal_values: sql.json(t.personalValues as never), period: t.period === null ? null : sql.json(t.period as never), succession: t.succession as string,
            subject: sql.json(t.subject as never), reference: (t.reference ?? null) as string | null,
        })}`;
    }
}

/** The identity's id that a tag writes. */
export const idIn = (tag: string): string => tag.slice(-17, -1);

/** The names of `tags` in the project's registry, written outside the counted pool; a generation published with `links`, through it: its number. */
export async function publishedOver(world: SealedWorld, project: string, tags: readonly string[], links: ReadonlyArray<{ readonly id: string; readonly root: string }>): Promise<number> {
    for (const tag of tags) {
        const id = idIn(tag);
        await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${project}, ${id}, 'name', ${tag.slice(1, -18)}, ${id.repeat(4)}) ON CONFLICT DO NOTHING`;
    }
    return world.h.database.db.transaction((tx) => publishGeneration(tx, project, links));
}

/** The same with every name of `tags` in one class: its number. */
export const asOneClass = (world: SealedWorld, project: string, tags: readonly string[]): Promise<number> => {
    const [root, ...members] = tags.map(idIn).sort();
    return publishedOver(world, project, tags, members.map((id) => ({ id, root: root! })));
};

/** A document at its third stage, published to its Space: its receipt, then its rows in one transaction. The records' ids, in order. */
export async function documentOf(world: SealedWorld, project: string, spec: ToolDocument): Promise<string[]> {
    const sql = world.h.scratch.sql;
    const fingerprint = createHash('sha256').update(spec.id).digest('hex');
    const publication = spacePublicationOf({ projectId: project, clusterId: spec.space, ownerId: spec.owner, memoryId: spec.id, sourceDigest: DIGEST });
    const spaceKey = createHash('md5').update(`${project}/${spec.space}`).digest('hex');
    const textOf = (p: ToolDocument['passages'][number]) => p.text ?? p.table!.map((cells) => cells.join(' | ')).join('\n');
    const lines = spec.passages.flatMap((p, i) => (p.table === undefined ? [] : p.table.map((cells, l) => ({ ordinal: i + 1, page: p.page, line: l + 1, cells }))));
    const coverage = lines.length === 0 ? {} : { 1: { lines: lines.length, numbered: 0, recorded: 0 } };
    const ownerKind = spec.ownerKind ?? 'subject';
    const source = spec.source ?? 'document';
    await sql`INSERT INTO core.documents ${sql({ project_id: project, cluster_id: spec.space, document_id: spec.id, owner_kind: ownerKind, owner_id: spec.owner,
        source_doc: `pdf_${spec.id.slice(-16)}`, received_version: 1 })}`;
    const ids: string[] = [];
    await sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = ${source}, source_fingerprint = ${fingerprint},
                     erasure_mark = ${[1, 3, 0]}, records_mark = 0,
                     coverage = ${tx.json(coverage)}, space_publication = ${tx.json(publication)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })}
                 WHERE project_id = ${project} AND document_id = ${spec.id}`;
        for (const [i, p] of spec.passages.entries()) {
            const text = textOf(p);
            await tx`INSERT INTO core.passages ${tx({ project_id: project, document_id: spec.id, version: 1, ordinal: i + 1, page: p.page, text, is_table: p.table !== undefined,
                tags: tagsIn(text), mention_lookup: tx.json((p.lookup ?? []) as never), space_key: spaceKey })}`;
        }
        for (const [long, short] of spec.forms ?? []) {
            await tx`INSERT INTO core.written_as_one ${tx({ project_id: project, document_id: spec.id, version: 1, long_form: long, short_form: short })}`;
        }
        for (const l of lines) {
            await tx`INSERT INTO core.table_lines ${tx({ project_id: project, document_id: spec.id, table_no: 1, line_no: l.line, page: l.page, ordinal: l.ordinal, cells: l.cells })}`;
        }
        for (const r of spec.records) {
            const memoryId = (++lastRecord).toString(16).padStart(32, '0');
            ids.push(memoryId);
            // A unit's key as the stage writes it: the type, the participants' tags in order, and the fields that make it one, the
            // participants among their values, as the stage takes them from the values it keys.
            const handles = [...new Set(r.participants.map(([tag]) => tag))].sort();
            const unitKey = r.unit === undefined ? null : [r.type, handles, handles.length === 0 ? r.unit : { ...r.unit, participants: handles }];
            const tags = tagsIn(r.statement, JSON.stringify(r.fields), JSON.stringify(unitKey), ...r.participants.map(([tag, role]) => `${tag} ${role}`));
            const own = spacePublicationOf({ projectId: project, clusterId: spec.space, ownerId: spec.owner, memoryId, sourceDigest: DIGEST });
            // The record's own write, which it names (memories_tier3_ns_fk): its namespace the record's id's last 16 hex.
            const write = memoryId.slice(-16);
            await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: project, ns: write, owner_kind: 'family', cluster_id: spec.space, memory_id: memoryId,
                masked_by: 'TEST' })}`;
            await tx`INSERT INTO core.memories ${tx({
                project_id: project, cluster_id: spec.space, memory_id: memoryId, owner_kind: ownerKind, owner_id: spec.owner, memory_type: r.type, type_version: 1, source,
                type_id: (await tx<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${project} AND type_name = ${r.type}
                    AND version = 1`)[0]?.type_id ?? null,
                content: r.statement, extracted_fields: tx.json(r.fields as never), space_publication: tx.json(own), tags, entity_anchors: tags,
                event_period: null, event_period_label: null, unit_key: unitKey === null ? null : tx.json(unitKey as never), document_id: spec.id, document_version: 1,
                source_fingerprint: fingerprint,
                passage_ordinal: r.passage ?? 1, erasure_mark: 0, tier3_ns: write,
            })}`;
            await tx`INSERT INTO core.record_vectors ${tx({ space_key: spaceKey, project_id: project, cluster_id: spec.space, memory_id: memoryId,
                embedding: `[${vectorOf(r.statement, EMBEDDING_DIMENSIONS).join(',')}]`, embedding_model: EMBEDDING_SPACE_STAMP })}`;
            for (const [i, [participant, role]] of r.participants.entries()) {
                await tx`INSERT INTO core.record_participants ${tx({ project_id: project, cluster_id: spec.space, memory_id: memoryId, ordinal: i + 1, participant, role,
                    role_period: null, role_period_label: null })}`;
            }
        }
    });
    return ids;
}

/**
 * Each record a records reply's rows say a front's value or an occurrence is stated by, once, in the rows' order: its id and its writing,
 * its unit's words beside, which a unit of one record names it by.
 */
export function statedIn(rows: unknown): ReadonlyArray<Readonly<Record<string, unknown>>> {
    const stated = (rows as readonly UnitRow[]).flatMap((row) => [...Object.values(row.front).flat().flatMap((value) => value.said_by), ...(row.occurrence?.said_by ?? [])]
        .map((by) => ({ unit: row.unit, ...by })));
    return [...new Map(stated.map((by) => [by.id.join(' '), by])).values()];
}
