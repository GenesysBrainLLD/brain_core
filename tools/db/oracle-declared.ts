// What the schema declares, as gate 13's oracle reads it (tools/db/oracle.ts): Drizzle's metadata, and nothing the emitter wrote, turned
// into the statements that build a TEMPORARY REPLICA of each table, which Postgres then normalizes the way it normalized the installed
// objects. A declaration it cannot so turn, as declared, is refused by table and property: one the oracle skipped would be one nothing
// compares. Its SQL is its own, apart from the schema's emitter and Drizzle's dialect, neither imported nor named (oracle.test.ts holds
// that): two programs that agree through Postgres's normalization are the check, one compared with itself is not. It writes little on
// purpose -- quoted names, an expression's text as the module wrote it, a value as the writer sends it -- and, each once, the rules
// Drizzle has no field for: an unnamed primary key is <table>_pk; ON DELETE SET NULL clears exactly the key's nullable columns, one at
// least; the mutual keys of services/core/db/deferred-foreign-keys.json are DEFERRABLE INITIALLY DEFERRED. A default only Drizzle's writer
// computes ($defaultFn, $onUpdateFn) is refused on purpose: no DDL holds one, so any other writer stores NULL or keeps an old value, and
// the refusal keeps gate 13 red on such a column. Pure: no file is read or written and no server is asked.

import { Column, entityKind, is, Name, SQL, StringChunk } from 'drizzle-orm';
import {
    CheckBuilder, ForeignKeyBuilder, getTableConfig, IndexBuilder, IndexedColumn, isPgEnum, isPgSequence, PgArray,
    PgMaterializedView, PgPolicy, PgRole, PgSchema, PgTable, PgView, PrimaryKeyBuilder, UniqueConstraintBuilder,
} from 'drizzle-orm/pg-core';
import { GOES_ON_AS_E, tokenEnd } from './oracle-tokens.ts';

/** A declaration the oracle will not compare, and why. `object` names the table or the export. */
export type Refusal = { object: string; property: string; why: string };

export type TableConfig = ReturnType<typeof getTableConfig>;
type ColumnOf = TableConfig['columns'][number];

/** A table the oracle compares: Drizzle's configuration of it and the object it read it from. */
export type Declared = { schema: string; name: string; cfg: TableConfig; table: PgTable; partitionBy?: string };

/** A sequence the entry point declares, by Drizzle's metadata: its schema, its name and the options given, each a whole number or a flag. */
export type DeclaredSequence = { schema: string; name: string; options: { readonly [option: string]: string | boolean } };

/** Drizzle's options of a sequence, each the clause of CREATE SEQUENCE that sets it. */
const SEQUENCE_CLAUSES: Readonly<Record<string, string>> = { increment: 'INCREMENT BY', minValue: 'MINVALUE', maxValue: 'MAXVALUE', startWith: 'START WITH', cache: 'CACHE' };

/** One of the mutual foreign keys Drizzle cannot declare, as services/core/db/deferred-foreign-keys.json holds it. */
export type DeferredKey = {
    table: string; name: string; columns: string[]; ref_table: string; ref_columns: string[]; on_delete: string; note: string;
};

/**
 * One of the constraint triggers Drizzle cannot declare, as services/core/db/deferred-triggers.json holds it: DEFERRABLE INITIALLY
 * DEFERRED, AFTER the row's event, FOR EACH ROW WHEN its condition, executing a function of the table's schema.
 */
export type DeclaredTrigger = { table: string; name: string; event: string; when: string; function: string; note: string };

/** A statement of the replica, with the table and the declaration it builds, for a failure to name. */
export type Step = { sql: string; table: string; property: string };

const EXTRA_CONFIG_BUILDER = Symbol.for('drizzle:ExtraConfigBuilder');
const EXTRA_CONFIG_COLUMNS = Symbol.for('drizzle:ExtraConfigColumns');
const IS_ALIAS = Symbol.for('drizzle:IsAlias');

/** The ON DELETE and ON UPDATE actions Postgres has. */
export const ACTIONS = ['no action', 'restrict', 'cascade', 'set null', 'set default'];

/** Drizzle's serial columns: Postgres makes a sequence for each, which no declaration holds. */
const SERIALS = ['PgSerial', 'PgSmallSerial', 'PgBigSerial53', 'PgBigSerial64'];

/**
 * The column types whose text Postgres reads by the session's settings or the clock: a value default there is read once, when the table
 * is made, in the installing session, where Drizzle's writer sends the value at each insert, read by the session that inserts. 'now', or
 * a zone-less timestamp, store two different instants.
 */
const SESSION_TYPES = /^(date|time|timestamp|interval)\b/;

/** A control character other than tab, newline and carriage return: no SQL text of this schema holds one. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** An identifier, quoted, an embedded double quote doubled. */
export const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** A string constant whose meaning holds whatever standard_conforming_strings says: dollar-quoted, the tag absent from it. */
export function dollar(text: string, stem = 'v'): string {
    for (let k = 0; ; k++) {
        const tag = `$${stem}${k}$`;
        if (!text.includes(tag)) return `${tag}${text}${tag}`;
    }
}

/**
 * The entity kind Drizzle gives an object's class, or undefined. The class is found as the function among its prototypes' own properties
 * that carries a kind, the way Drizzle's is() walks them, so no property is read by name: oracle.test.ts refuses the name of the one that
 * also reaches the function constructor, which compiles code at run time.
 */
function entityKindOf(value: object): unknown {
    for (let proto: unknown = Object.getPrototypeOf(value); proto !== null && typeof proto === 'object'; proto = Object.getPrototypeOf(proto)) {
        for (const d of Object.values(Object.getOwnPropertyDescriptors(proto))) {
            if (typeof d.value === 'function' && entityKind in d.value) return (d.value as Record<symbol, unknown>)[entityKind];
        }
    }
    return undefined;
}

/** What a value is, said in a refusal. */
function kindOf(value: unknown): string {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'a list';
    if (typeof value === 'object') {
        const kind = entityKindOf(value);
        return typeof kind === 'string' ? `a Drizzle ${kind}` : 'an object';
    }
    return typeof value === 'number' || typeof value === 'bigint' ? `the number ${String(value)}` : `a ${typeof value}`;
}

/**
 * An expression's text -- a CHECK, an SQL default, an index's key or predicate -- as the module wrote it, literals included, a column of
 * the table as its quoted name, never qualified; or why it has none: a value Drizzle writes as `$1`, undefined as nothing, a list, a
 * table, a view or another table's column as SQL the module's text does not hold. Then held to its parentheses (`parenthesesFault`).
 */
export function expressionText(expression: unknown, own: ReadonlySet<unknown>): { sql: string } | { why: string } {
    const out: string[] = [];
    const walk = (piece: unknown): string | undefined => {
        if (piece === undefined) return 'interpolates undefined, which Drizzle writes as nothing';
        if (piece !== null && typeof piece === 'object') {
            if (is(piece, StringChunk)) {
                for (const part of piece.value as unknown[]) {
                    if (typeof part !== 'string') {
                        return 'holds text that is not a string: sql.raw() of nothing, or a segment with an escape JavaScript cannot read';
                    }
                    if (CONTROL.test(part)) return 'holds a control character in its text';
                }
                out.push((piece.value as string[]).join(''));
                return undefined;
            }
            if (is(piece, SQL)) {
                for (const inner of piece.queryChunks) {
                    const why = walk(inner);
                    if (why !== undefined) return why;
                }
                return undefined;
            }
            if (is(piece, Column)) {
                if (!own.has(piece.table)) return `interpolates ${piece.name}, a column of another table`;
                out.push(quote(piece.name));
                return undefined;
            }
            if (is(piece, Name)) {
                out.push(quote(piece.value));
                return undefined;
            }
        }
        return `interpolates ${kindOf(piece)}, which Drizzle writes as a parameter or as SQL the module's text does not hold`;
    };
    const why = walk(expression) ?? parenthesesFault(out.join(''));
    return why === undefined ? { sql: out.join('') } : { why };
}

/**
 * A generated column's expression, read as `expressionText` reads any, for the one kind Postgres 17 stores, GENERATED ALWAYS AS (...)
 * STORED; or why the oracle does not compare it: another kind, or an expression it refuses.
 */
export function generation(c: { readonly generated?: unknown }, own: ReadonlySet<unknown>): { sql: string } | { why: string } {
    const g = c.generated as { as?: unknown; type?: unknown; mode?: unknown } | undefined;
    if (g === undefined || g.type !== 'always' || (g.mode ?? 'stored') !== 'stored') return { why: 'a generated column of another kind than GENERATED ALWAYS ... STORED' };
    return expressionText(typeof g.as === 'function' ? (g.as as () => unknown)() : g.as, own);
}

/**
 * Why a declared expression's text cannot stand inside the parentheses the replica, as the install, writes around a CHECK or an index's
 * keys, or undefined: a key `lower(a)) WHERE (b IS NULL` builds a partial index on both sides, which agree on what neither declares; an
 * unclosed parenthesis, literal, quoted identifier or comment leaves where they stand untold. Counted outside the tokens `tokenEnd` reads.
 */
function parenthesesFault(text: string): string | undefined {
    let depth = 0;
    for (let i = 0; i < text.length;) {
        const end = tokenEnd(text, i);
        if (end === GOES_ON_AS_E) return "continues an E'...' string on another line, which Postgres reads on with its backslashes: this reader does not follow one";
        if (end < 0) return 'holds a literal, a quoted identifier or a comment it does not close, which would run on into what a statement writes after it';
        if (end > i) {
            i = end;
            continue;
        }
        if (text[i] === '(') depth++;
        if (text[i] === ')' && --depth < 0) return 'closes a parenthesis it did not open, which would close the one a statement writes around it and leave the rest outside';
        i++;
    }
    return depth > 0 ? 'opens a parenthesis it does not close, which would take the one a statement closes after it' : undefined;
}

/**
 * A default given as a value, as the literal that stores what Drizzle's writer stores for it, or why none. postgres.js sends
 * mapToDriverValue's boolean and bigint typed so, a string or a number as text the column's type reads (Drizzle's adapter passes JSON's
 * and dates' text through), but for a boolean or a bytea column. Compared by the value stored: only the meaning must be right here.
 */
export function valueDefault(c: ColumnOf): { sql: string } | { why: string } {
    const d: unknown = c.default;
    if (d === null) return { sql: 'NULL' };
    const type = c.getSQLType();
    if (SESSION_TYPES.test(type)) {
        return { why: `a value default on a ${type} column, whose text Postgres reads by the session and the clock, once, where Drizzle's writer sends it at each insert` };
    }
    if (/^bytea$/i.test(type)) return { why: "a value default on a bytea column, which postgres.js sends as the hex of the value's bytes, where Postgres reads the literal's escapes" };
    let v: unknown;
    try {
        v = c.mapToDriverValue(d);
    } catch (error) {
        return { why: `its default is refused by the column's encoder: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (v === null) return { sql: 'NULL' };
    if (/^bool(ean)?$/i.test(type) && typeof v !== 'boolean') {
        return { why: `its default reaches the driver as ${kindOf(v)}, which postgres.js sends to a boolean column as false: write a boolean` };
    }
    if (typeof v === 'string') return v.includes('\u0000') ? { why: 'its default holds a NUL, which no text value can' } : { sql: dollar(v) };
    if (typeof v === 'number') return Number.isFinite(v) ? { sql: dollar(String(v)) } : { why: `its default reaches the driver as ${String(v)}` };
    if (typeof v === 'boolean') return { sql: v ? 'true' : 'false' };
    if (typeof v === 'bigint') return { sql: `${dollar(String(v))}::int8` };
    return { why: `its default reaches the driver as ${kindOf(v)}, which the oracle does not write` };
}

/** The column an array column holds, through every level of array. */
function elementOf(c: unknown): unknown {
    return is(c, PgArray) ? elementOf(c.baseColumn) : c;
}

/** The primary key's columns, from a column's own .primaryKey() or from primaryKey(). */
export function primaryKeyColumns(cfg: TableConfig): string[] {
    return [...cfg.columns.filter((c) => c.primary).map((c) => c.name), ...cfg.primaryKeys.flatMap((pk) => pk.columns.map((c) => c.name))];
}

/** The primary key's name: the declared one, else <table>_pk, this repository's convention (Drizzle's own default is <table>_<columns>_pk). */
export function primaryKeyName(cfg: TableConfig): string {
    return cfg.primaryKeys[0]?.name ?? `${cfg.name}_pk`;
}

/** The columns ON DELETE SET NULL clears: those of the key that are nullable, neither NOT NULL nor in the primary key. */
export function setNullColumns(cfg: TableConfig, key: readonly string[]): string[] {
    const pk = new Set(primaryKeyColumns(cfg));
    return key.filter((n) => {
        const c = cfg.columns.find((x) => x.name === n);
        return c !== undefined && !c.notNull && !pk.has(n);
    });
}

/** The columns ON DELETE SET DEFAULT could not set: NOT NULL with no default, so the parent's delete fails with 23502. */
function unsettable(cfg: TableConfig, key: readonly string[]): string[] {
    return key.filter((n) => {
        const c = cfg.columns.find((x) => x.name === n);
        return c !== undefined && c.notNull && (c.default === undefined || c.default === null);
    });
}

/** What makes an export of the entry point something the oracle does not compare, or undefined for a table or a plain value. */
function exportKind(value: unknown): string | undefined {
    if (isPgEnum(value)) return 'an enum type';
    if (isPgSequence(value)) return 'a sequence';
    if (value === null || typeof value !== 'object') return undefined;
    if (is(value, PgView)) return 'a view';
    if (is(value, PgMaterializedView)) return 'a materialized view';
    if (is(value, PgRole)) return 'a role';
    if (is(value, PgPolicy)) return 'a policy';
    const kind = entityKindOf(value);
    return typeof kind === 'string' && !['PgTable', 'PgSchema'].includes(kind) ? `a Drizzle ${kind}` : undefined;
}

/** A table's partition key as the schema declares it (core-hierarchy.ts, PARTITIONED_BY), read as written: LIST of one column. */
function partitionOf(source: Record<string, unknown>, table: string): string | undefined {
    const declared = source['PARTITIONED_BY'] as Record<string, unknown> | undefined;
    const key = declared?.[table];
    return typeof key === 'string' && /^LIST \([a-z_]+\)$/.test(key) ? key : undefined;
}

/**
 * The tables of an entry point the oracle compares, and what it refuses: each declaration it cannot
 * render as declared, named by table and property. A table with a refusal is still returned, so the
 * comparison can leave it out as a whole instead of reporting its parts as differences.
 */
export function admit(source: Record<string, unknown>): { tables: Declared[]; refusals: Refusal[]; sequences: DeclaredSequence[] } {
    const refusals: Refusal[] = [];
    const tables: Declared[] = [];
    const sequences: DeclaredSequence[] = [];
    const seen = new Set<unknown>();
    const schemasWithTables = new Set<string>();
    const refuse = (object: string, property: string, why: string) => refusals.push({ object, property, why });

    for (const [exported, value] of Object.entries(source)) {
        if (value === null || value === undefined) continue;
        if (typeof value === 'object' && is(value, PgTable)) {
            if (seen.has(value)) continue;
            seen.add(value);
            const cfg = getTableConfig(value);
            const at = `${cfg.schema ?? 'public'}.${cfg.name}`;
            if ((value as unknown as Record<symbol, unknown>)[IS_ALIAS]) {
                refuse(exported, 'table', 'an alias of a table, not a table');
                continue;
            }
            if (cfg.schema === undefined) {
                refuse(at, 'schema', 'a table outside any schema, which Drizzle puts in public');
                continue;
            }
            schemasWithTables.add(cfg.schema);
            if (tables.some((t) => t.schema === cfg.schema && t.name === cfg.name)) {
                refuse(at, 'table', 'two table objects of one name');
                continue;
            }
            const partitionBy = partitionOf(source, cfg.name);
            tables.push({ schema: cfg.schema, name: cfg.name, cfg, table: value, ...(partitionBy === undefined ? {} : { partitionBy }) });
            refusals.push(...admitTable(value, cfg).map((r) => ({ ...r, object: at })));
            continue;
        }
        if (typeof value === 'object' && is(value, PgSchema)) continue;
        // A sequence, by its options alone: each a whole number, or the cycle's flag; one of no schema is public's, refused.
        if (isPgSequence(value)) {
            const at = `${value.schema ?? 'public'}.${value.seqName ?? ''}`;
            const options: Record<string, string | boolean> = {};
            for (const [option, given] of Object.entries(value.seqOptions ?? {})) {
                if (option === 'cycle' && typeof given === 'boolean') options.cycle = given;
                else if (option in SEQUENCE_CLAUSES && /^-?[0-9]+$/.test(String(given))) options[option] = String(given);
                else refuse(at, `option ${option}`, `${String(given)}, which the oracle does not render`);
            }
            if (value.schema === undefined) refuse(at, 'schema', 'a sequence outside any schema, which Drizzle puts in public');
            else sequences.push({ schema: value.schema, name: value.seqName ?? '', options });
            continue;
        }
        const kind = exportKind(value);
        if (kind !== undefined) refuse(exported, 'export', `${kind}, which the oracle does not compare`);
    }
    for (const [exported, value] of Object.entries(source)) {
        if (value !== null && typeof value === 'object' && is(value, PgSchema) && !schemasWithTables.has(value.schemaName)) {
            refuse(exported, 'schema', `the schema ${value.schemaName} has no table, and the oracle compares a schema by its tables`);
        }
    }

    // Names Postgres keeps one of: a relation per schema -- tables, indexes, and the index of each
    // primary key and unique constraint, named as the constraint.
    const relations = new Map<string, string[]>();
    for (const t of tables) {
        const names = [t.name, ...t.cfg.indexes.map((ix) => ix.config.name ?? ''),
            ...(primaryKeyColumns(t.cfg).length ? [primaryKeyName(t.cfg)] : []),
            ...t.cfg.uniqueConstraints.map((u) => u.name ?? ''), ...t.cfg.columns.filter((c) => c.isUnique).map((c) => c.uniqueName ?? '')];
        for (const n of names.filter(Boolean)) relations.set(`${t.schema}.${n}`, [...(relations.get(`${t.schema}.${n}`) ?? []), t.name]);
    }
    for (const [name, owners] of relations) {
        if (owners.length > 1) refuse(`${name}`, 'name', `declared ${owners.length} times as a relation (tables, indexes, keys: ${owners.join(', ')}), and Postgres keeps one`);
    }
    for (const q of sequences) if (relations.has(`${q.schema}.${q.name}`)) refuse(`${q.schema}.${q.name}`, 'name', 'declared as a sequence and as another relation, and Postgres keeps one');
    return { tables, refusals, sequences };
}

/** The steps that build the declared sequences on the replica, before any table, whose default may take from one; and each one's owner, the policy's. */
export function sequenceSteps(sequences: readonly DeclaredSequence[], owner: string | undefined): Step[] {
    return sequences.flatMap((q) => {
        const clauses = Object.entries(SEQUENCE_CLAUSES).flatMap(([option, clause]) => (q.options[option] === undefined ? [] : [`${clause} ${String(q.options[option])}`]));
        const create = `CREATE TEMPORARY SEQUENCE pg_temp.${quote(q.name)} AS bigint ${[...clauses, q.options.cycle === true ? 'CYCLE' : 'NO CYCLE'].join(' ')}`;
        return [
            { sql: create, table: q.name, property: 'sequence' },
            ...(owner === undefined ? [] : [{ sql: `ALTER SEQUENCE pg_temp.${quote(q.name)} OWNER TO ${quote(owner)}`, table: q.name, property: 'sequence owner' }]),
        ];
    });
}

/** What one table declares that the oracle does not compare, each with the property it is about. */
function admitTable(table: PgTable, cfg: TableConfig): Array<{ property: string; why: string }> {
    const out: Array<{ property: string; why: string }> = [];
    const refuse = (property: string, why: string) => out.push({ property, why });
    const own = new Set<unknown>(cfg.columns.map((c) => c.table));

    // The declarations as the module wrote them: every one must be a kind getTableConfig keeps.
    const declare = (table as unknown as Record<symbol, unknown>)[EXTRA_CONFIG_BUILDER];
    const extraColumns = (table as unknown as Record<symbol, unknown>)[EXTRA_CONFIG_COLUMNS] as Record<string, unknown> | undefined;
    if (typeof declare === 'function') {
        const declared: unknown = declare(extraColumns);
        const entries = Array.isArray(declared) ? declared.flat(1) : Object.values(declared as object);
        for (const entry of entries) {
            // A falsy entry declares nothing, by Drizzle's design: `condition && index(...)`.
            if (!entry) continue;
            const kept = [IndexBuilder, CheckBuilder, UniqueConstraintBuilder, PrimaryKeyBuilder, ForeignKeyBuilder, PgPolicy]
                .some((kind) => typeof entry === 'object' && is(entry, kind));
            if (!kept) refuse('declaration', `${kindOf(entry)}, which getTableConfig drops: an index or a unique given no columns?`);
        }
        // onOnly() hands each column Drizzle's shared default configuration instead of a copy, so the
        // next .desc() of that column changes the default every later index reads: two reads of the
        // same declarations disagree. Seen after the builder ran, on the columns it ran with.
        for (const [key, column] of Object.entries(extraColumns ?? {})) {
            const c = column as { indexConfig?: unknown; defaultConfig?: { order?: unknown; nulls?: unknown; opClass?: unknown } };
            if (c.defaultConfig === undefined) continue;
            if (c.indexConfig === c.defaultConfig || c.defaultConfig.order !== 'asc' || c.defaultConfig.nulls !== 'last' || c.defaultConfig.opClass !== undefined) {
                refuse('index', `the column ${key} shares Drizzle's default index configuration (onOnly()), so its order is not a function of the declaration`);
            }
        }
    }

    const names = new Map<string, number>();
    for (const c of cfg.columns) names.set(c.name, (names.get(c.name) ?? 0) + 1);
    for (const [n, count] of names) if (count > 1) refuse(`column ${n}`, `declared ${count} times`);

    for (const c of cfg.columns) {
        const col = `column ${c.name}`;
        if (c.keyAsName) refuse(col, 'named after its key, which a casing option would rename for the writer and the DDL alike: give it its name');
        if (c.defaultFn !== undefined) refuse(col, "$defaultFn: a value only Drizzle's writer computes, so the database holds no default and any other writer stores something else");
        if (c.onUpdateFn !== undefined) refuse(col, "$onUpdateFn: a value only Drizzle's writer computes, at each update");
        if (c.hasDefault && c.default === undefined && c.defaultFn === undefined && c.onUpdateFn === undefined) {
            refuse(col, 'a default declared as undefined, which Drizzle writes as no default at all');
        }
        if (c.generated !== undefined) {
            const g = generation(c, own);
            if ('why' in g) refuse(`${col} generation`, g.why);
            if (c.default !== undefined) refuse(`${col} generation`, 'a generated column with a default, which Postgres refuses');
        }
        if (c.generatedIdentity !== undefined) refuse(col, 'an identity column, whose sequence no declaration holds');
        if (SERIALS.includes(c.columnType)) refuse(col, 'a serial column, whose sequence no declaration holds');
        let level: unknown = c;
        const onElement = new Set<string>();
        while (is(level, PgArray)) {
            const array = level as unknown as { size?: number; baseColumn: unknown; config: { baseBuilder?: { foreignKeyConfigs?: unknown[] } } };
            if (array.size !== undefined) refuse(col, 'an array size, which Postgres neither stores nor enforces');
            if (array.config.baseBuilder?.foreignKeyConfigs?.length) onElement.add('a foreign key');
            level = array.baseColumn;
            const e = level as { notNull?: boolean; hasDefault?: boolean; isUnique?: boolean; primary?: boolean; generated?: unknown; generatedIdentity?: unknown; enumValues?: unknown[]; columnType?: string };
            if (e.notNull) onElement.add('NOT NULL');
            if (e.hasDefault) onElement.add('a default');
            if (e.isUnique) onElement.add('.unique()');
            if (e.primary) onElement.add('.primaryKey()');
            if (e.generated !== undefined) onElement.add('a generated value');
            if (e.generatedIdentity !== undefined) onElement.add('an identity');
            if (e.enumValues?.length && !['PgEnumColumn', 'PgEnumObjectColumn'].includes(e.columnType ?? '')) onElement.add('enum values');
        }
        if (onElement.size) refuse(col, `${[...onElement].join(', ')} declared before .array(), on the array's element, which Drizzle drops from the column`);
        const element = elementOf(c) as { columnType?: string };
        if (element.columnType === 'PgEnumColumn' || element.columnType === 'PgEnumObjectColumn') {
            refuse(col, 'an enum column, whose type no declaration of a table creates');
        } else if (c.enumValues !== undefined && c.enumValues.length) {
            refuse(col, `enum values on a ${c.getSQLType()} column, a restriction only TypeScript sees: declare the set as a CHECK`);
        }
        if (c.default !== undefined && c.default !== null && typeof c.default === 'object' && is(c.default, SQL)) {
            const w = expressionText(c.default, own);
            if ('why' in w) refuse(`${col} default`, w.why);
        } else if (c.default !== undefined) {
            const v = valueDefault(c);
            if ('why' in v) refuse(`${col} default`, v.why);
        }
    }

    const pk = primaryKeyColumns(cfg);
    if (cfg.primaryKeys.length > 1) refuse('primary key', `${cfg.primaryKeys.length} primaryKey() declarations`);
    if (cfg.primaryKeys.length && cfg.columns.some((c) => c.primary)) refuse('primary key', 'declared on a column and by primaryKey() too');
    if (cfg.columns.filter((c) => c.primary).length > 1) refuse('primary key', '.primaryKey() on more than one column: declare one primaryKey({ columns })');
    for (const k of cfg.primaryKeys) for (const c of k.columns) if (!own.has(c.table)) refuse('primary key', `${c.name} is a column of another table`);

    for (const ch of cfg.checks) {
        const w = expressionText(ch.value, own);
        if ('why' in w) refuse(`check ${ch.name}`, w.why);
    }
    for (const u of cfg.uniqueConstraints) {
        for (const c of u.columns) if (!own.has(c.table)) refuse(`unique ${u.name ?? ''}`, `${c.name} is a column of another table`);
        if (!u.name) refuse('unique', 'a unique constraint with no name');
    }
    for (const fk of cfg.foreignKeys) {
        const name = fk.getName();
        const ref = fk.reference();
        for (const c of ref.columns) if (!own.has(c.table)) refuse(`foreign key ${name}`, `${c.name} is a column of another table`);
        for (const c of ref.foreignColumns) if (c.table !== ref.foreignTable) refuse(`foreign key ${name}`, `the referenced ${c.name} is a column of another table than the first one's`);
        if (ref.columns.length !== ref.foreignColumns.length || ref.columns.length === 0) refuse(`foreign key ${name}`, 'columns and referenced columns of unequal number');
        for (const [what, action] of [['ON DELETE', fk.onDelete], ['ON UPDATE', fk.onUpdate]] as const) {
            if (action !== undefined && !ACTIONS.includes(action)) refuse(`foreign key ${name}`, `${what} ${action}`);
        }
        const key = ref.columns.map((c) => c.name);
        if (fk.onDelete === 'set null' && setNullColumns(cfg, key).length === 0) {
            refuse(`foreign key ${name}`, 'ON DELETE SET NULL over a key with no nullable column, so no delete of the parent could perform it');
        }
        if (fk.onDelete === 'set default') {
            for (const n of unsettable(cfg, key)) refuse(`foreign key ${name}`, `ON DELETE SET DEFAULT over ${n}, NOT NULL with no default`);
        }
        const target = getTableConfig(ref.foreignTable);
        if (target.schema !== cfg.schema) refuse(`foreign key ${name}`, `references ${target.schema ?? 'public'}.${target.name}, a table of another schema`);
    }
    for (const ix of cfg.indexes) {
        const c = ix.config;
        const at = `index ${c.name ?? ''}`;
        if (!c.name) refuse('index', 'an index with no name');
        if (c.concurrently) refuse(at, 'built concurrently, which no transaction can');
        if (c.with !== undefined && Object.keys(c.with).length) refuse(at, 'storage parameters');
        if (c.where !== undefined) {
            const w = expressionText(c.where, own);
            if ('why' in w) refuse(`${at} predicate`, w.why);
        }
        for (const k of c.columns) {
            if (is(k, IndexedColumn)) {
                if (!cfg.columns.some((x) => x.name === k.name)) refuse(at, `a key ${k.name ?? ''} the table has no column for`);
                continue;
            }
            const w = expressionText(k, own);
            if ('why' in w) refuse(`${at} key`, w.why);
        }
    }
    const constraints = [...(pk.length ? [primaryKeyName(cfg)] : []), ...cfg.uniqueConstraints.map((u) => u.name ?? ''),
        ...cfg.columns.filter((c) => c.isUnique).map((c) => c.uniqueName ?? ''), ...cfg.foreignKeys.map((fk) => fk.getName()), ...cfg.checks.map((c) => c.name)];
    const counted = new Map<string, number>();
    for (const n of constraints.filter(Boolean)) counted.set(n, (counted.get(n) ?? 0) + 1);
    for (const [n, count] of counted) if (count > 1) refuse(`constraint ${n}`, `declared ${count} times, and Postgres keeps one`);
    if (cfg.policies.length) refuse('policy', `${cfg.policies.length} row-level security policy(ies), which the oracle does not compare`);
    return out;
}

/**
 * The constraint triggers, read strictly: an array of objects with exactly the six keys, strings, plain names, an event of an insert,
 * an update or a delete, a condition of one line whose parentheses balance outside its literals and which holds no semicolon, a unique name,
 * and a table the schema declares once. A trigger that does not read so is refused, named.
 */
export function readTriggers(json: unknown, tables: readonly Declared[]): { triggers: DeclaredTrigger[]; refusals: Refusal[] } {
    const refusals: Refusal[] = [];
    const triggers: DeclaredTrigger[] = [];
    const at = 'services/core/db/deferred-triggers.json';
    if (!Array.isArray(json)) return { triggers, refusals: [{ object: at, property: 'file', why: 'not an array of constraint triggers' }] };
    const fields = ['table', 'name', 'event', 'when', 'function', 'note'];
    const names = new Set<string>();
    json.forEach((entry: unknown, i) => {
        const object = `${at}[${i}]`;
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            refusals.push({ object, property: 'entry', why: 'not an object' });
            return;
        }
        const e = entry as Record<string, unknown>;
        const keysOf = Object.keys(e).sort();
        if (keysOf.join() !== [...fields].sort().join()) {
            refusals.push({ object, property: 'keys', why: `holds ${keysOf.join(', ')}, where a trigger holds exactly ${fields.join(', ')}` });
            return;
        }
        if (!fields.every((k) => typeof e[k] === 'string')) {
            refusals.push({ object, property: 'shape', why: 'six strings' });
            return;
        }
        const t = e as unknown as DeclaredTrigger;
        const id = `deferred trigger ${t.name}`;
        for (const k of ['table', 'name', 'function'] as const) {
            if (!/^[a-z_][a-z0-9_]*$/.test(t[k])) refusals.push({ object: id, property: k, why: `${t[k]} is not a plain name` });
        }
        if (names.has(t.name)) refusals.push({ object: id, property: 'name', why: 'declared twice' });
        names.add(t.name);
        if (t.event !== 'insert' && t.event !== 'update' && t.event !== 'delete') refusals.push({ object: id, property: 'event', why: `the event ${t.event}` });
        const fault = /[\r\n;]/.test(t.when) || t.when.trim() === '' ? 'is empty, spans lines or holds a semicolon' : parenthesesFault(t.when);
        if (fault !== undefined) refusals.push({ object: id, property: 'when', why: `its condition ${fault}` });
        if (tables.filter((x) => x.name === t.table).length !== 1) {
            refusals.push({ object: id, property: 'table', why: 'names a table the schema does not declare exactly once' });
            return;
        }
        triggers.push(t);
    });
    return { triggers, refusals };
}

/**
 * The mutual foreign keys, read strictly: an array of objects with exactly the seven keys, strings
 * and non-empty string lists of equal length, an action of the five, a unique name, and tables and
 * columns the schema declares. A key that does not read so is refused, named.
 */
export function readDeferred(json: unknown, tables: readonly Declared[]): { keys: DeferredKey[]; refusals: Refusal[] } {
    const refusals: Refusal[] = [];
    const keys: DeferredKey[] = [];
    const at = 'services/core/db/deferred-foreign-keys.json';
    if (!Array.isArray(json)) return { keys, refusals: [{ object: at, property: 'file', why: 'not an array of foreign keys' }] };
    const fields = ['table', 'name', 'columns', 'ref_table', 'ref_columns', 'on_delete', 'note'];
    const names = new Set<string>();
    json.forEach((entry: unknown, i) => {
        const object = `${at}[${i}]`;
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
            refusals.push({ object, property: 'entry', why: 'not an object' });
            return;
        }
        const e = entry as Record<string, unknown>;
        const keysOf = Object.keys(e).sort();
        if (keysOf.join() !== [...fields].sort().join()) {
            refusals.push({ object, property: 'keys', why: `holds ${keysOf.join(', ')}, where a key holds exactly ${fields.join(', ')}` });
            return;
        }
        const strings = ['table', 'name', 'ref_table', 'on_delete', 'note'].every((k) => typeof e[k] === 'string');
        const lists = ['columns', 'ref_columns'].every((k) => Array.isArray(e[k]) && (e[k] as unknown[]).length > 0
            && (e[k] as unknown[]).every((x) => typeof x === 'string'));
        if (!strings || !lists || (e.columns as string[]).length !== (e.ref_columns as string[]).length) {
            refusals.push({ object, property: 'shape', why: 'strings, and two non-empty lists of column names of equal length' });
            return;
        }
        const key = e as unknown as DeferredKey;
        const id = `deferred foreign key ${key.name}`;
        if (names.has(key.name)) refusals.push({ object: id, property: 'name', why: 'declared twice' });
        names.add(key.name);
        if (!ACTIONS.includes(key.on_delete)) refusals.push({ object: id, property: 'on_delete', why: `ON DELETE ${key.on_delete}` });
        const owner = tables.filter((t) => t.name === key.table);
        const target = tables.filter((t) => t.name === key.ref_table);
        if (owner.length !== 1 || target.length !== 1) {
            refusals.push({ object: id, property: 'table', why: 'names a table the schema does not declare exactly once' });
            return;
        }
        for (const n of key.columns) if (!owner[0].cfg.columns.some((c) => c.name === n)) refusals.push({ object: id, property: 'columns', why: `${key.table} has no column ${n}` });
        for (const n of key.ref_columns) if (!target[0].cfg.columns.some((c) => c.name === n)) refusals.push({ object: id, property: 'ref_columns', why: `${key.ref_table} has no column ${n}` });
        if (key.on_delete === 'set null' && setNullColumns(owner[0].cfg, key.columns).length === 0) {
            refusals.push({ object: id, property: 'on_delete', why: 'ON DELETE SET NULL over a key with no nullable column' });
        }
        if (key.on_delete === 'set default') {
            for (const n of unsettable(owner[0].cfg, key.columns)) refusals.push({ object: id, property: 'on_delete', why: `ON DELETE SET DEFAULT over ${n}, NOT NULL with no default` });
        }
        keys.push(key);
    });
    return { keys, refusals };
}

/** The ON DELETE clause of a key: the action, and for SET NULL the columns it clears, by the rule above. */
function onDelete(cfg: TableConfig, action: string | undefined, key: readonly string[]): string {
    if (action === undefined || action === 'no action') return '';
    const cleared = action === 'set null' ? ` (${setNullColumns(cfg, key).map(quote).join(', ')})` : '';
    return ` ON DELETE ${action.toUpperCase()}${cleared}`;
}

/** An index's column key: the name, then its operator class, its order and its NULLs placement where Postgres's default differs. */
function columnKey(k: IndexedColumn): string {
    const { order, nulls, opClass } = (k.indexConfig ?? {}) as { order?: string; nulls?: string; opClass?: string };
    let key = quote(k.name ?? '');
    if (opClass !== undefined) key += ` ${opClass}`;
    const desc = order === 'desc';
    if (desc) key += ' DESC';
    if (nulls === 'first' && !desc) key += ' NULLS FIRST';
    if (nulls === 'last' && desc) key += ' NULLS LAST';
    return key;
}

/**
 * The kinds a column declares it holds (its configuration's `holds`) that no ANALYZE samples -- what someone wrote, a person's handle or
 * account, an app's end user, a secret, sealed bytes, a vector --, read here on their own: the replica sets their columns' statistics target to 0.
 */
export const UNSAMPLED: ReadonlySet<string> = new Set(['written', 'person', 'account', 'end_user', 'owner', 'secret', 'sealed', 'vector']);

/** The names of the columns of a table, `own` its tables, that an expression reads, walked piece by piece. */
function columnsOf(expression: unknown, own: ReadonlySet<unknown>): string[] {
    const names: string[] = [];
    const walk = (piece: unknown): void => {
        if (is(piece, SQL)) for (const inner of piece.queryChunks) walk(inner);
        else if (is(piece, Column) && own.has(piece.table)) names.push(piece.name);
    };
    walk(expression);
    return names;
}

/**
 * The statements that build the replica of each table, in the session's temporary schema and under the table's own name, so a declaration
 * that names its table works there as in the schema; then the foreign keys between the replicas, the mutual ones last, and the constraint
 * triggers, each executing the installed function. Refused declarations are out; one statement each: one that fails to normalize hides none.
 */
export function replicaSteps(tables: readonly Declared[], deferred: readonly DeferredKey[], refusals: readonly Refusal[],
    triggers: readonly DeclaredTrigger[] = []): Step[] {
    const refused = new Set(refusals.map((r) => `${r.object}\u0000${r.property}`));
    const isRefused = (t: Declared, property: string) => refused.has(`${t.schema}.${t.name}\u0000${property}`);
    const steps: Step[] = [];
    const rel = (t: Declared | string) => `pg_temp.${quote(typeof t === 'string' ? t : t.name)}`;
    for (const t of tables) {
        const { cfg } = t;
        const own = new Set<unknown>(cfg.columns.map((c) => c.table));
        const add = (property: string, sql: string) => steps.push({ sql, table: t.name, property });
        // A generated column's expression is the column's own, made with it: Postgres 17 adds none to a column made without one.
        const generated = (c: (typeof cfg.columns)[number]) => {
            const g = c.generated === undefined || isRefused(t, `column ${c.name} generation`) ? undefined : generation(c, own);
            return g !== undefined && 'sql' in g ? ` GENERATED ALWAYS AS (${g.sql}) STORED` : '';
        };
        add('table', `CREATE TEMP TABLE ${rel(t)} (${cfg.columns.map((c) => `${quote(c.name)} ${c.getSQLType()}${c.notNull ? ' NOT NULL' : ''}${generated(c)}`).join(', ')})`
            + `${t.partitionBy === undefined ? '' : ` PARTITION BY ${t.partitionBy}`}`);
        for (const c of cfg.columns) {
            if (c.default === undefined || isRefused(t, `column ${c.name} default`)) continue;
            const expr = typeof c.default === 'object' && c.default !== null && is(c.default, SQL) ? expressionText(c.default, own) : valueDefault(c);
            if ('why' in expr) continue;
            add(`column ${c.name} default`, `ALTER TABLE ${rel(t)} ALTER COLUMN ${quote(c.name)} SET DEFAULT ${expr.sql}`);
        }
        for (const ch of cfg.checks) {
            const w = expressionText(ch.value, own);
            if ('why' in w) continue;
            add(`check ${ch.name}`, `ALTER TABLE ${rel(t)} ADD CONSTRAINT ${quote(ch.name)} CHECK (${w.sql})`);
        }
        const pk = primaryKeyColumns(cfg);
        if (pk.length) add('primary key', `ALTER TABLE ${rel(t)} ADD CONSTRAINT ${quote(primaryKeyName(cfg))} PRIMARY KEY (${pk.map(quote).join(', ')})`);
        const uniques = [
            ...cfg.uniqueConstraints.map((u) => ({ name: u.name ?? '', columns: u.columns.map((c) => c.name), nnd: u.nullsNotDistinct })),
            ...cfg.columns.filter((c) => c.isUnique).map((c) => ({ name: c.uniqueName ?? '', columns: [c.name], nnd: c.uniqueType === 'not distinct' })),
        ];
        for (const u of uniques) {
            add(`unique ${u.name}`, `ALTER TABLE ${rel(t)} ADD CONSTRAINT ${quote(u.name)} UNIQUE${u.nnd ? ' NULLS NOT DISTINCT' : ''} (${u.columns.map(quote).join(', ')})`);
        }
        if (cfg.enableRLS) add('row-level security', `ALTER TABLE ${rel(t)} ENABLE ROW LEVEL SECURITY`);
        for (const ix of cfg.indexes) {
            const c = ix.config;
            const keys: string[] = [];
            let ok = c.name !== undefined;
            for (const k of c.columns) {
                if (is(k, IndexedColumn)) {
                    keys.push(columnKey(k));
                    continue;
                }
                const w = expressionText(k, own);
                if ('why' in w) ok = false;
                else keys.push(w.sql);
            }
            const where = c.where === undefined ? undefined : expressionText(c.where, own);
            if (!ok || (where !== undefined && 'why' in where)) continue;
            add(`index ${c.name}`, `CREATE ${c.unique ? 'UNIQUE ' : ''}INDEX ${quote(c.name ?? '')} ON ${rel(t)} USING ${quote(c.method ?? 'btree')} (${keys.join(', ')})`
                + `${where === undefined ? '' : ` WHERE ${(where as { sql: string }).sql}`}`);
        }
        // What a column is declared to hold: target 0 where no ANALYZE may sample it, and on an index's key that reads it.
        const unsampled = cfg.columns.filter((c) => UNSAMPLED.has(String((c as unknown as { config: { holds?: unknown } }).config.holds))).map((c) => c.name);
        if (unsampled.length) add('statistics', `ALTER TABLE ${rel(t)} ${unsampled.map((n) => `ALTER COLUMN ${quote(n)} SET STATISTICS 0`).join(', ')}`);
        for (const ix of cfg.indexes) {
            ix.config.columns.forEach((k, at) => {
                if (!is(k, IndexedColumn) && columnsOf(k, own).some((n) => unsampled.includes(n))) {
                    add(`index ${ix.config.name} statistics`, `ALTER INDEX pg_temp.${quote(ix.config.name ?? '')} ALTER COLUMN ${at + 1} SET STATISTICS 0`);
                }
            });
        }
    }
    for (const t of tables) {
        for (const fk of t.cfg.foreignKeys) {
            const ref = fk.reference();
            const key = ref.columns.map((c) => c.name);
            const target = getTableConfig(ref.foreignTable);
            steps.push({
                table: t.name, property: `foreign key ${fk.getName()}`,
                sql: `ALTER TABLE ${rel(t)} ADD CONSTRAINT ${quote(fk.getName())} FOREIGN KEY (${key.map(quote).join(', ')}) `
                    + `REFERENCES ${rel(target.name)} (${ref.foreignColumns.map((c) => quote(c.name)).join(', ')})`
                    + `${onDelete(t.cfg, fk.onDelete, key)}${fk.onUpdate !== undefined && fk.onUpdate !== 'no action' ? ` ON UPDATE ${fk.onUpdate.toUpperCase()}` : ''}`,
            });
        }
    }
    for (const d of [...deferred].sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const owner = tables.find((t) => t.name === d.table);
        if (!owner) continue;
        steps.push({
            table: owner.name, property: `foreign key ${d.name}`,
            sql: `ALTER TABLE ${rel(owner)} ADD CONSTRAINT ${quote(d.name)} FOREIGN KEY (${d.columns.map(quote).join(', ')}) `
                + `REFERENCES ${rel(d.ref_table)} (${d.ref_columns.map(quote).join(', ')})${onDelete(owner.cfg, d.on_delete, d.columns)} DEFERRABLE INITIALLY DEFERRED`,
        });
    }
    for (const t of [...triggers].sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const owner = tables.find((x) => x.name === t.table);
        if (!owner) continue;
        steps.push({
            table: owner.name, property: `trigger ${t.name}`,
            sql: `CREATE CONSTRAINT TRIGGER ${quote(t.name)} AFTER ${t.event === 'insert' ? 'INSERT' : t.event === 'update' ? 'UPDATE' : 'DELETE'} ON ${rel(owner)} `
                + `DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (${t.when}) EXECUTE FUNCTION ${quote(owner.schema)}.${quote(t.function)}()`,
        });
    }
    return steps;
}

/** The columns of each table whose default is a value: compared by the value each side stores, not by its spelling. */
export function valueDefaultColumns(tables: readonly Declared[]): Array<{ table: string; column: string }> {
    return tables.flatMap((t) => t.cfg.columns
        .filter((c) => c.default !== undefined && c.default !== null && !(typeof c.default === 'object' && is(c.default, SQL)))
        .map((c) => ({ table: t.name, column: c.name })));
}
