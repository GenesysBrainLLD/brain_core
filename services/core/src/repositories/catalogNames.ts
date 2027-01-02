// The catalog's names, as a statement reads them for the masker that holds a call's names to them (packages/masker-wire, ToolCatalog): an
// opened tool's call's, in the search's first statement (spaceReadFacts.ts), and the agent's steps', in its first context's
// (storeReads.ts, readAgentContext). Never kept: an erasure renames a type or a field and moves no generation of the vocabulary's. And a
// page of the catalog's versions, whole, as its list reads it in its one statement (spaceReadFacts.ts, readSpacesUnderSession).

import { and, asc, eq, sql, type AnyColumn, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ToolCatalog } from '../../../../packages/masker-wire/src/index.ts';
import type { TypeContract } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/index.ts';

/** The catalog's names, a column of a statement on `projectId`, read at each call: each type's name and its versions' fields' names. */
export function catalogColumn(db: Executor, projectId: SQLWrapper | string) {
    const perType = db.select({
        typeName: sql<string>`${recordTypes.typeName}`.as('type_name'),
        names: sql<string[][]>`pg_catalog.jsonb_agg(pg_catalog.jsonb_path_query_array(${recordTypes.fields}, '$[*].name'))`.as('names'),
    }).from(recordTypes).where(eq(recordTypes.projectId, typeof projectId === 'string' ? sql`${projectId}::pg_catalog.text` : projectId)).groupBy(recordTypes.typeName).as('per_type');
    const list = db.select({
        list: sql`coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(${perType.typeName}, ${perType.names}) ORDER BY ${perType.typeName}), '[]'::pg_catalog.jsonb)`,
    }).from(perType);
    return sql<Array<[string, string[][]]> | null>`(${list})`;
}

/** The catalog's names as the statement read them, each type's fields once; none where it was not asked for. */
export function catalogOf(rows: Array<[string, string[][]]> | null | undefined): ToolCatalog | null {
    return rows === null || rows === undefined ? null : rows.map(([type, versions]) => ({ type, fields: [...new Set(versions.flat())].sort() }));
}

/** A version's contract's members as TypeContract names them, and the columns of core.record_types that hold them: what every projection reads. */
const CONTRACT_MEMBERS: ReadonlyArray<readonly [string, string]> = [
    ['typeName', 'type_name'], ['version', 'version'], ['origin', 'origin'], ['standard', 'standard'], ['description', 'description'], ['fields', 'fields'],
    ['unitKey', 'unit_key'], ['personalValues', 'personal_values'], ['period', 'period'], ['succession', 'succession'], ['subject', 'subject'],
    ['reference', 'reference'], ['commonOrder', 'common_order'],
];

/**
 * A version's row `alias` names as one object of `build` (json or jsonb): its contract's members (CONTRACT_MEMBERS), and the members `more` names,
 * each reader's own -- its id, its state, its creator --, none it does not ask.
 */
export const contractObject = (alias: string, more: ReadonlyArray<readonly [string, string]> = [], build: 'json' | 'jsonb' = 'jsonb'): SQL =>
    sql.raw(`pg_catalog.${build}_build_object(${[...CONTRACT_MEMBERS, ...more].map(([member, column]) => `'${member}', ${alias}.${column}`).join(', ')})`);

/**
 * A version's row as one object, its contract with its id, its state, whether typed writes alone fill its type and the class of the write that
 * created it, of the row `alias` names: a declaration's answer (typeDeclarations.ts) and each of its list's rows. Never its creator's subject.
 */
export const versionObject = (alias: string): SQL =>
    contractObject(alias, [['typeId', 'type_id'], ['state', 'state'], ['typedWritesOnly', 'typed_writes_only'], ['createdByClass', 'created_by_class']]);

/** A page of the catalog its list asks: after the version `after` names, by its type's id and its number, `rows` of them at the most. */
export type TypePageAsk = { readonly after: { readonly typeId: string; readonly version: number } | null; readonly rows: number };

/** A version of the catalog as its list reads it: its contract, its id, its state, whether typed writes alone fill its type, and the class of the write that created it. */
export type ListedVersion = TypeContract & { readonly typeId: string; readonly state: 'open' | 'closed'; readonly typedWritesOnly: boolean; readonly createdByClass: string | null };

/** The versions after the one `after` names, by its type's id and its number, of the columns given; every one with none. */
const afterVersion = (id: AnyColumn, version: AnyColumn, after: TypePageAsk['after']): SQL | undefined => (after === null ? undefined
    : sql`(${id}, ${version}) > (${after.typeId}::pg_catalog.text, ${after.version}::pg_catalog.int4)`);

/**
 * A page of the catalog's versions, a column of a statement on `projectId`, by their type's id and their number (record_types_id_uq): a scan
 * no rename moves, as an erasure's of a type's name would in the names' order; one more than asked to say a next page.
 */
export function typePageColumn(db: Executor, projectId: SQLWrapper, ask: TypePageAsk) {
    const page = db.select({
        typeId: sql<string>`${recordTypes.typeId}`.as('page_type_id'), version: sql<number>`${recordTypes.version}`.as('page_version'),
        row: sql`${versionObject('record_types')}`.as('page_row'),
    }).from(recordTypes).where(and(eq(recordTypes.projectId, projectId), afterVersion(recordTypes.typeId, recordTypes.version, ask.after)))
        .orderBy(asc(recordTypes.typeId), asc(recordTypes.version)).limit(ask.rows + 1).as('type_page');
    const list = db.select({
        list: sql`coalesce(pg_catalog.jsonb_agg(${page.row} ORDER BY ${page.typeId}, ${page.version}), '[]'::pg_catalog.jsonb)`,
    }).from(page);
    return sql<ListedVersion[] | null>`(${list})`;
}
