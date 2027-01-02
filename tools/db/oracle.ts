// GATE 13's oracle: what Postgres installed, compared with what the schema declares, through no part of the emitter. Gate 15 holds
// the committed DDL to the emitter's output, so a declaration rendered into valid SQL that means something else -- a column's own
// .unique() dropped, a value written into a CHECK as $1, undefined written as nothing -- is green there by construction. So each
// declared table is rebuilt as a TEMPORARY REPLICA from Drizzle's metadata alone (oracle-declared.ts), in a transaction always rolled
// back, for Postgres to normalize both sides alike, and every row of the schema, in every catalog, is read whole on both sides
// (oracle-catalog.sql) and compared column by column, each column with its treatment (TREATMENTS); one this file does not know, or a
// catalog, is red. The database around the real schema is held to POLICY, and its sessions set the catalog's path alone, the DDL's.
// It sees what reaches Drizzle's metadata, which it trusts as the declaration, and no catalog OTHER_CATALOGS skips; that no part of
// the emitter reaches it: oracle.test.ts. Nothing under services/, packages/ or apps/ may import this module: it imports drizzle-orm,
// which the boundary rules keep in the data layer; it is a tool of gate 13.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    admit, dollar, quote, readDeferred, readTriggers, replicaSteps, sequenceSteps, valueDefaultColumns, type DeclaredSequence, type DeclaredTrigger, type Declared,
    type DeferredKey, type Refusal, type Step,
} from './oracle-declared.ts';

/** psql, with the script on stdin when given: tools/db/check.ts's makePsql, or a fake in a test. */
export type Psql = (dbname: string, args: string[], input?: string) => { out: string; code: number };

/** One thing the install does not hold as declared. `property` is the column, the rule or the refused declaration. */
export type Finding = { unit: string; kind: string; object: string; property: string; message: string };

/** A finding as the regression cases and the mutations state it: its kind, object and property. */
export const findingId = (f: Pick<Finding, 'kind' | 'object' | 'property'>): string => `${f.kind} | ${f.object} | ${f.property}`;

/** The comparison kind of a finding: what a mutation of the battery has to turn red, and the success line counts. */
export function kindOf(f: Pick<Finding, 'kind' | 'object' | 'property'>): string {
    if (f.kind === 'differs') return `differs ${f.object.split(' ')[0]}.${f.property}`;
    if (f.kind === 'function') return `function pg_proc.${f.property}`;
    if ((f.kind === 'extra' || f.kind === 'missing') && f.property === 'database') return 'extra object of the database';
    if (f.kind === 'extra' || f.kind === 'missing') return `${f.kind} ${f.object.split(' ')[0]}`;
    if (f.kind === 'policy') return `policy ${f.property}`;
    if (f.kind === 'does-not-normalize') return 'does-not-normalize';
    return f.kind;
}

/** The rules of the grants policy, each the property of the findings it makes. */
export const POLICY_RULES = [
    'role', 'membership', 'setting', 'database', 'schema', 'public', 'table', 'sequence', 'function', 'type', 'relation', 'default-acl', 'extension', 'extension-tie',
    'extension-owner', 'initdb', 'init-privs',
];

/** Every kind of finding the comparison makes: each must have a mutation that turns it red, or be declared without one. */
export function comparisonKinds(): string[] {
    const kinds: string[] = [];
    const compared = (t: Treatment) => t === 'same' || (typeof t === 'object' && 'rule' in t);
    for (const [catalog, treatments] of Object.entries(TREATMENTS)) {
        for (const [column, t] of Object.entries(treatments)) if (compared(t)) kinds.push(`differs ${catalog}.${column}`);
        kinds.push(`extra ${catalog}`, `missing ${catalog}`);
    }
    kinds.push('differs pg_attrdef.value');
    for (const [catalog, rows] of Object.entries(OTHER_CATALOGS)) if (typeof rows === 'string') kinds.push(`extra ${catalog}`);
    for (const [column, t] of Object.entries(FUNCTION_TREATMENT)) if (compared(t)) kinds.push(`function pg_proc.${column}`);
    for (const rule of POLICY_RULES) kinds.push(`policy ${rule}`);
    kinds.push('extra object of the database', 'refused', 'does-not-normalize');
    return kinds;
}

// ------------------------------------------------------------------------------------- the inputs

/** A function the schema calls that no table declares: SQL written by hand, executed as it is and compared. */
export type FunctionInput = { signature: string; schema: string; name: string; args: string; file: string; sql: string };

/** The inputs that are not tables, by the paths this oracle names itself. */
export const DEFERRED_KEYS = 'services/core/db/deferred-foreign-keys.json';
export const DEFERRED_TRIGGERS = 'services/core/db/deferred-triggers.json';
export const FUNCTION_INPUTS = [
    { signature: 'core.all_distinct(text[])', schema: 'core', name: 'all_distinct', args: 'text[]', file: 'services/core/db/all_distinct.sql' },
    { signature: 'core.raise_gb(text,text)', schema: 'core', name: 'raise_gb', args: 'text, text', file: 'services/core/db/raise_gb.sql' },
    { signature: 'core.all_match(text[],text,int4range)', schema: 'core', name: 'all_match', args: 'text[], text, int4range', file: 'services/core/db/all_match.sql' },
    { signature: 'core.distinct_within(text[],integer)', schema: 'core', name: 'distinct_within', args: 'text[], integer', file: 'services/core/db/distinct_within.sql' },
    {
        signature: 'core.type_contract_ok(jsonb,jsonb,jsonb,jsonb,text,jsonb,text)', schema: 'core', name: 'type_contract_ok', args: 'jsonb, jsonb, jsonb, jsonb, text, jsonb, text',
        file: 'services/core/db/type_contract_ok.sql',
    },
    { signature: 'core.value_subjects_ok(jsonb,text[])', schema: 'core', name: 'value_subjects_ok', args: 'jsonb, text[]', file: 'services/core/db/value_subjects_ok.sql' },
    { signature: 'core.mention_lookup_ok(jsonb,text[])', schema: 'core', name: 'mention_lookup_ok', args: 'jsonb, text[]', file: 'services/core/db/mention_lookup_ok.sql' },
    { signature: 'core.ascending_set(jsonb)', schema: 'core', name: 'ascending_set', args: 'jsonb', file: 'services/core/db/ascending_set.sql' },
    { signature: 'core.erasure_mark_born()', schema: 'core', name: 'erasure_mark_born', args: '', file: 'services/core/db/erasure_mark_born.sql' },
    { signature: 'core.deletion_counter_born()', schema: 'core', name: 'deletion_counter_born', args: '', file: 'services/core/db/deletion_counter_born.sql' },
    { signature: 'core.tags_hold(text[],text[],text)', schema: 'core', name: 'tags_hold', args: 'text[], text[], text', file: 'services/core/db/tags_hold.sql' },
    { signature: 'core.source_fingerprint(text,text)', schema: 'core', name: 'source_fingerprint', args: 'text, text', file: 'services/core/db/source_fingerprint.sql' },
    { signature: 'core.fingerprint_holds()', schema: 'core', name: 'fingerprint_holds', args: '', file: 'services/core/db/fingerprint_holds.sql' },
    { signature: 'core.transition_noted()', schema: 'core', name: 'transition_noted', args: '', file: 'services/core/db/transition_noted.sql' },
    { signature: 'core.written_in_a_transition()', schema: 'core', name: 'written_in_a_transition', args: '', file: 'services/core/db/written_in_a_transition.sql' },
    { signature: 'core.space_lexicon_made()', schema: 'core', name: 'space_lexicon_made', args: '', file: 'services/core/db/space_lexicon.sql' },
    { signature: 'core.space_lexicon_gone()', schema: 'core', name: 'space_lexicon_gone', args: '', file: 'services/core/db/space_lexicon.sql' },
    { signature: 'core.space_lexicon_tidied(text)', schema: 'core', name: 'space_lexicon_tidied', args: 'text', file: 'services/core/db/space_lexicon.sql' },
    { signature: 'core.index_leftover_dropped(text)', schema: 'core', name: 'index_leftover_dropped', args: 'text', file: 'services/core/db/index_leftover.sql' },
    { signature: 'core.lexical_query(text)', schema: 'core', name: 'lexical_query', args: 'text', file: 'services/core/db/lexical_query.sql' },
    { signature: 'core.vocabulary_counted()', schema: 'core', name: 'vocabulary_counted', args: '', file: 'services/core/db/vocabulary_counted.sql' },
    { signature: 'core.change_ticketed()', schema: 'core', name: 'change_ticketed', args: '', file: 'services/core/db/change_ticketed.sql' },
    { signature: 'core.document_fence_key(text,text,text)', schema: 'core', name: 'document_fence_key', args: 'text, text, text', file: 'services/core/db/document_fenced.sql' },
    {
        signature: 'core.document_fence_refuses(text,text,text,text,text,bigint,text)', schema: 'core', name: 'document_fence_refuses',
        args: 'text, text, text, text, text, bigint, text', file: 'services/core/db/document_fenced.sql',
    },
    {
        signature: 'core.document_fenced(text,text,text,text,text,bigint,text)', schema: 'core', name: 'document_fenced',
        args: 'text, text, text, text, text, bigint, text', file: 'services/core/db/document_fenced.sql',
    },
    {
        signature: 'core.unit_front(integer[],integer[],text[],text[],text[],text[],text[],text[],text[],text[],text[],text[],text[],boolean[],date[],'
            + 'boolean[],daterange[],daterange[],text[],date[],text[],text[],date[],text[],boolean[],date,date,date,boolean,boolean,boolean,boolean,boolean)',
        schema: 'core', name: 'unit_front',
        args: 'integer[], integer[], text[], text[], text[], text[], text[], text[], text[], text[], text[], text[], text[], boolean[], date[], boolean[], '
            + 'daterange[], daterange[], text[], date[], text[], text[], date[], text[], boolean[], date, date, date, boolean, boolean, boolean, boolean, boolean',
        file: 'services/core/db/unit_front.sql',
    },
    { signature: 'core.replacements_held(jsonb)', schema: 'core', name: 'replacements_held', args: 'jsonb', file: 'services/core/db/unit_front.sql' },
];

/**
 * The grants policy of a schema: what its service's role, PUBLIC and the installing role may do,
 * stated here and not read off the emitted grants. A schema with no entry is refused, so a second service
 * cannot arrive without its policy.
 */
export type Policy = {
    /** The role the service runs as, which owns nothing. */
    role: string;
    /** The schema's owner, which nothing logs in as: with the role, the only roles the install creates. */
    owner: string;
    /** What the role holds on every table, and nothing more (tools/db/verify.sql asserts them). */
    tablePrivileges: string[];
    /** What the role holds on every sequence, which the schema's owner owns: its values taken, never set. */
    sequencePrivileges: string[];
    /**
     * The database's settings, for every role: pgvector's iterative scans, the search path that
     * names the schema pgvector lives in, which the DDL sets for its own session as well, and the JIT
     * off, as the client sets it, which a pooler in front may not carry (verify.sql).
     */
    settings: string[];
    /** The extensions the database holds, each in its schema: initdb's plpgsql, and pgvector and pg_textsearch in a schema of their own. */
    extensions: Array<{ name: string; schema: string; owner: 'initdb' | 'installer' }>;
    /**
     * The schemas beside the unit's, each with its owner and what the service's role holds there:
     * public, closed to every role but its owner; the extensions', USAGE for the role and nothing for
     * PUBLIC.
     */
    schemas: Array<{ name: string; owner: 'installer' | 'pg_database_owner'; role: { CREATE: boolean; USAGE: boolean } }>;
};

export const POLICY: Readonly<Record<string, Policy>> = {
    core: {
        role: 'svc_core',
        owner: 'svc_core_owner',
        tablePrivileges: ['DELETE', 'INSERT', 'MAINTAIN', 'SELECT', 'UPDATE'],
        sequencePrivileges: ['USAGE'],
        settings: ['hnsw.iterative_scan=relaxed_order', 'search_path=pg_catalog, extensions, pg_temp', 'jit=off'],
        extensions: [
            { name: 'pg_textsearch', schema: 'extensions', owner: 'installer' }, { name: 'plpgsql', schema: 'pg_catalog', owner: 'initdb' },
            { name: 'vector', schema: 'extensions', owner: 'installer' },
        ],
        schemas: [
            { name: 'extensions', owner: 'installer', role: { CREATE: false, USAGE: true } },
            { name: 'public', owner: 'pg_database_owner', role: { CREATE: false, USAGE: false } },
        ],
    },
};

/** Every privilege Postgres 17 has on a table, the owner's by default. */
const TABLE_PRIVILEGES = ['DELETE', 'INSERT', 'MAINTAIN', 'REFERENCES', 'SELECT', 'TRIGGER', 'TRUNCATE', 'UPDATE'];

/** One scope to audit: a schema and its tables, and for the real schema, everything around it. */
export type Unit = {
    id: string;
    schema: string;
    tables: Declared[];
    refusals: Refusal[];
    deferred: DeferredKey[];
    /** The constraint triggers of deferred-triggers.json on the unit's tables; none where a unit declares none. */
    triggers?: DeclaredTrigger[];
    /** The sequences the unit's schema declares; none where it declares none. */
    sequences?: DeclaredSequence[];
    functions: FunctionInput[];
    policy?: Policy;
    /** Statements applied to the installed side, in the unit's transaction, before it is read. */
    mutations?: string[];
    /** Sets of statements, each applied to the installed side under a savepoint and read apart. */
    mutationSets?: Array<{ id: string; statements: string[] }>;
};

/** The units of an entry point: one per schema it declares, each with its policy, or refused for want of one. */
export function realUnits(source: Record<string, unknown>, repo: string): Unit[] {
    const { tables, refusals, sequences } = admit(source);
    const schemas = [...new Set(tables.map((t) => t.schema))].sort();
    const units: Unit[] = [];
    for (const q of sequences.filter((x) => !schemas.includes(x.schema))) refusals.push({ object: `${q.schema}.${q.name}`, property: 'schema', why: 'a sequence in a schema with no table' });
    const leftOver = refusals.filter((r) => !schemas.some((s) => r.object.startsWith(`${s}.`)));
    for (const schema of schemas) {
        const mine = tables.filter((t) => t.schema === schema);
        const own = refusals.filter((r) => r.object.startsWith(`${schema}.`));
        const policy = POLICY[schema];
        if (policy === undefined) own.push({ object: schema, property: 'policy', why: 'a schema with no grants policy in tools/db/oracle.ts' });
        const deferredJson: unknown = JSON.parse(readFileSync(join(repo, DEFERRED_KEYS), 'utf8'));
        const { keys, refusals: keyRefusals } = readDeferred(deferredJson, mine);
        const triggersJson: unknown = JSON.parse(readFileSync(join(repo, DEFERRED_TRIGGERS), 'utf8'));
        const { triggers, refusals: triggerRefusals } = readTriggers(triggersJson, mine);
        units.push({
            id: schema, schema, tables: mine, refusals: [...own, ...keyRefusals, ...triggerRefusals, ...(units.length === 0 ? leftOver : [])],
            deferred: keys, triggers, sequences: sequences.filter((q) => q.schema === schema),
            functions: FUNCTION_INPUTS.filter((f) => f.schema === schema).map((f) => ({ ...f, sql: readFileSync(join(repo, f.file), 'utf8') })),
            policy,
        });
    }
    if (units.length === 0) {
        units.push({ id: '(none)', schema: '', tables: [], refusals: [...leftOver, { object: 'entry point', property: 'tables', why: 'declares no table' }], deferred: [], functions: [] });
    }
    return units;
}

// ------------------------------------------------------------------------- the treatments, closed

/**
 * What the comparison does with a column of a catalog: `same`, the installed value equals the replica's; `key`, rows are matched by it;
 * `rule`, the installed value is this whatever the replica holds; `via`, the text Postgres gives for it, in that other column, compared;
 * `skip`, not compared, for the reason given.
 */
export type Treatment = 'same' | 'key' | { rule: unknown; why: string } | { via: string } | { skip: string };

const PRIVILEGES = { skip: 'privileges: the grants policy compares them, for the real schema' } as const;
const IDENTITY = { skip: 'an identity, different in every database' } as const;
const BY_SCHEMA = { skip: "the rows are read by the unit's schema, so it is that schema by construction" } as const;
const CHECKED = { skip: 'checked in code, by a rule of the policy below' } as const;

/** Every column of every catalog the comparison reads row against row, and what it does with each. */
export const TREATMENTS: Readonly<Record<string, Readonly<Record<string, Treatment>>>> = {
    pg_class: {
        oid: IDENTITY, relname: 'key', relnamespace: BY_SCHEMA, reltype: 'same', reloftype: 'same', relowner: 'same', relam: 'same',
        relfilenode: { skip: 'storage' }, reltablespace: 'same', relpages: { skip: 'statistics VACUUM and ANALYZE keep' },
        reltuples: { skip: 'statistics VACUUM and ANALYZE keep' }, relallvisible: { skip: 'statistics VACUUM and ANALYZE keep' },
        reltoastrelid: 'same', relhasindex: 'same', relisshared: 'same',
        relpersistence: { rule: 'p', why: 'the installed relation is permanent, where the replica is temporary' },
        relkind: 'same', relnatts: 'same', relchecks: 'same', relhasrules: 'same', relhastriggers: 'same', relhassubclass: { via: 'oracle_hassubclass' },
        relrowsecurity: 'same', relforcerowsecurity: 'same', relispopulated: 'same', relreplident: 'same', relispartition: 'same',
        relrewrite: 'same', relfrozenxid: { skip: 'a transaction id' }, relminmxid: { skip: 'a transaction id' }, relacl: PRIVILEGES,
        reloptions: 'same', relpartbound: { via: 'oracle_partbound' }, oracle_partbound: 'same', oracle_hassubclass: 'same',
    },
    pg_sequence: {
        seqrelid: 'key', seqtypid: 'same', seqstart: 'same', seqincrement: 'same', seqmax: 'same', seqmin: 'same', seqcache: 'same', seqcycle: 'same',
    },
    pg_attribute: {
        attrelid: 'key', attname: 'same', atttypid: 'same', attlen: 'same', attnum: 'key', attcacheoff: { skip: 'always -1 on disk' },
        atttypmod: 'same', attndims: 'same', attbyval: 'same', attalign: 'same', attstorage: 'same', attcompression: 'same',
        attnotnull: 'same', atthasdef: 'same', atthasmissing: 'same', attidentity: 'same', attgenerated: 'same', attisdropped: 'same',
        attislocal: 'same', attinhcount: 'same', attcollation: 'same', attstattarget: 'same', attacl: PRIVILEGES, attoptions: 'same',
        attfdwoptions: 'same', attmissingval: 'same',
    },
    pg_index: {
        indexrelid: 'key', indrelid: 'same', indnatts: 'same', indnkeyatts: 'same', indisunique: 'same', indnullsnotdistinct: 'same',
        indisprimary: 'same', indisexclusion: 'same', indimmediate: 'same', indisclustered: 'same', indisvalid: 'same',
        indcheckxmin: 'same', indisready: 'same', indislive: 'same', indisreplident: 'same', indkey: 'same', indcollation: 'same',
        indclass: 'same', indoption: 'same', indexprs: { via: 'oracle_keys' }, indpred: { via: 'oracle_predicate' },
        oracle_keys: 'same', oracle_predicate: 'same',
    },
    pg_constraint: {
        oid: IDENTITY, conname: 'key', connamespace: BY_SCHEMA, contype: 'same', condeferrable: 'same', condeferred: 'same',
        convalidated: 'same', conrelid: 'key', contypid: 'same', conindid: 'same', conparentid: 'same', confrelid: 'same',
        confupdtype: 'same', confdeltype: 'same', confmatchtype: 'same', conislocal: 'same', coninhcount: 'same', connoinherit: 'same',
        conkey: 'same', confkey: 'same', conpfeqop: 'same', conppeqop: 'same', conffeqop: 'same',
        confdelsetcols: 'same', conexclop: 'same', conbin: { via: 'oracle_def' }, oracle_def: 'same',
    },
    pg_trigger: {
        oid: IDENTITY, tgrelid: 'key', tgparentid: 'same', tgname: 'key', tgfoid: 'key', tgtype: 'same', tgenabled: 'same',
        tgisinternal: 'same', tgconstrrelid: 'same', tgconstrindid: 'same', tgconstraint: 'key', tgdeferrable: 'same',
        tginitdeferred: 'same', tgnargs: 'same', tgattr: 'same', tgargs: 'same', tgqual: 'same', tgoldtable: 'same', tgnewtable: 'same',
    },
    pg_attrdef: { oid: IDENTITY, adrelid: 'key', adnum: 'key', adbin: { via: 'oracle_def' }, oracle_def: 'same' },
    pg_partitioned_table: {
        partrelid: 'key', partstrat: 'same', partnatts: 'same', partdefid: 'same', partattrs: 'same', partclass: 'same', partcollation: 'same',
        partexprs: 'same', oracle_identity: { skip: "the reader's name of a row of no oid, its table's" },
    },
    pg_type: {
        oid: IDENTITY, typname: 'key', typnamespace: BY_SCHEMA, typowner: 'same', typlen: 'same', typbyval: 'same', typtype: 'same',
        typcategory: 'same', typispreferred: 'same', typisdefined: 'same', typdelim: 'same', typrelid: 'same', typsubscript: 'same',
        typelem: 'same', typarray: 'same', typinput: 'same', typoutput: 'same', typreceive: 'same', typsend: 'same', typmodin: 'same',
        typmodout: 'same', typanalyze: 'same', typalign: 'same', typstorage: 'same', typnotnull: 'same', typbasetype: 'same',
        typtypmod: 'same', typndims: 'same', typcollation: 'same', typdefaultbin: { via: 'oracle_default' }, typdefault: 'same',
        typacl: PRIVILEGES, oracle_default: 'same',
    },
};

/** A function input's pg_proc row, against the one its file makes. */
export const FUNCTION_TREATMENT: Readonly<Record<string, Treatment>> = {
    oid: IDENTITY, proname: { skip: 'the oracle renames the installed function to read both' }, pronamespace: 'key',
    proowner: PRIVILEGES, prolang: 'same', procost: 'same', prorows: 'same', provariadic: 'same', prosupport: 'same', prokind: 'same',
    prosecdef: 'same', proleakproof: 'same', proisstrict: 'same', proretset: 'same', provolatile: 'same', proparallel: 'same',
    pronargs: 'key', pronargdefaults: 'same', prorettype: 'same', proargtypes: 'key', proallargtypes: 'same', proargmodes: 'same',
    proargnames: 'same', proargdefaults: { via: 'oracle_arguments' }, protrftypes: 'same', prosrc: 'same', probin: 'same',
    prosqlbody: { via: 'oracle_sqlbody' }, proconfig: 'same', proacl: PRIVILEGES, oracle_arguments: 'same', oracle_sqlbody: 'same',
    oracle_signature: { skip: 'names the renamed function' },
};

/**
 * The catalogs that hold rows of a unit, besides the compared ones: what each one's rows are. `none`
 * means no declaration makes such a row, so every one is extra.
 */
export const OTHER_CATALOGS: Readonly<Record<string, 'none' | 'functions' | 'policy' | { skip: string }>> = {
    pg_proc: 'functions', pg_default_acl: 'policy',
    pg_policy: 'none', pg_rewrite: 'none', pg_inherits: 'none', pg_statistic_ext: 'none',
    pg_publication_rel: 'none', pg_publication_namespace: 'none', pg_foreign_table: 'none',
    pg_subscription_rel: 'none', pg_operator: 'none', pg_opclass: 'none', pg_opfamily: 'none', pg_collation: 'none',
    pg_conversion: 'none', pg_ts_config: 'none', pg_ts_dict: 'none', pg_ts_parser: 'none', pg_ts_template: 'none',
    pg_extension: 'none',
    pg_statistic: { skip: 'the statistics ANALYZE gathers: data, not the schema' },
    pg_depend: { skip: "names the catalog an object is in, never a relation of the unit; a tie of the unit's objects to an extension is read by the inventory" },
    pg_shdepend: { skip: 'names the catalog an object is in, never a relation of the unit' },
    pg_description: { skip: 'comments are not the schema' },
    pg_shdescription: { skip: 'comments are not the schema' },
    pg_seclabel: { skip: 'security labels are not the schema' },
    pg_shseclabel: { skip: 'security labels are not the schema' },
    pg_init_privs: { skip: 'what an extension recorded; read for the policy, not as a row of the unit' },
};

/** The policy's catalogs: each column of the rows it reads, and what it does with it. Rules that depend on the unit are checked in code. */
export const POLICY_TREATMENTS: Readonly<Record<string, Readonly<Record<string, Treatment>>>> = {
    pg_authid: {
        oid: IDENTITY, rolname: 'key', rolsuper: { rule: false, why: 'no attribute: what is granted to it alone' }, rolinherit: { rule: false, why: 'the role holds what is granted to it, and nothing it could inherit' },
        rolcreaterole: { rule: false, why: 'no attribute: what is granted to it alone' }, rolcreatedb: { rule: false, why: 'no attribute: what is granted to it alone' }, rolcanlogin: CHECKED,
        rolreplication: { rule: false, why: 'no attribute: what is granted to it alone' }, rolbypassrls: { rule: false, why: 'no attribute: what is granted to it alone' }, rolconnlimit: { rule: -1, why: 'no limit is declared' },
        rolpassword: { rule: false, why: 'no password is declared; the query says whether one is set, never what it is' },
        rolvaliduntil: { rule: null, why: 'no expiry is declared' },
    },
    pg_database: {
        oid: IDENTITY, datname: 'key', datdba: { via: 'oracle_owner' }, encoding: 'same', datlocprovider: 'same',
        datistemplate: { rule: false, why: 'gate 13 creates a database, not a template' }, datallowconn: { rule: true, why: 'gate 13 creates it so' },
        dathasloginevt: { rule: false, why: 'no event trigger is declared' }, datconnlimit: { rule: -1, why: 'gate 13 creates it so' },
        datfrozenxid: { skip: 'a transaction id' }, datminmxid: { skip: 'a transaction id' }, dattablespace: { via: 'oracle_tablespace' },
        datcollate: 'same', datctype: 'same', datlocale: 'same', daticurules: 'same', datcollversion: 'same',
        datacl: { rule: null, why: 'gate 13 creates it with none, and the DDL grants nothing on it' },
        oracle_owner: CHECKED, oracle_tablespace: CHECKED,
    },
    pg_namespace: {
        oid: IDENTITY, nspname: 'key', nspowner: { via: 'oracle_owner' }, nspacl: { via: 'oracle_acl' },
        oracle_owner: CHECKED, oracle_acl: CHECKED, oracle_public: CHECKED, oracle_role: CHECKED,
    },
    pg_default_acl: {
        oid: IDENTITY, defaclrole: { via: 'oracle_role' }, defaclnamespace: { via: 'oracle_schema' }, defaclobjtype: 'key', defaclacl: { via: 'oracle_acl' },
        oracle_role: CHECKED, oracle_schema: CHECKED, oracle_acl: CHECKED,
    },
    pg_extension: {
        oid: IDENTITY, extname: 'key', extowner: { via: 'oracle_owner' }, extnamespace: { via: 'oracle_schema' },
        extrelocatable: { skip: "the extension's own control file says" }, extversion: { skip: "verify.sql holds the floor and tools/db/compose.yml the pin" },
        extconfig: { rule: null, why: 'no configuration table is declared' }, extcondition: { rule: null, why: 'no configuration table is declared' },
        oracle_owner: CHECKED, oracle_schema: CHECKED,
    },
    pg_db_role_setting: { setdatabase: { via: 'oracle_database' }, setrole: { via: 'oracle_role' }, setconfig: CHECKED, oracle_database: CHECKED, oracle_role: CHECKED },
};

/** The catalogs whose owner and privileges the initdb comparison reads (oracle-initdb.sql), besides the shared ones. */
export const INITDB_CATALOGS = [
    'pg_attribute', 'pg_class', 'pg_collation', 'pg_conversion', 'pg_default_acl', 'pg_event_trigger', 'pg_extension',
    'pg_foreign_data_wrapper', 'pg_foreign_server', 'pg_language', 'pg_largeobject_metadata', 'pg_namespace', 'pg_opclass',
    'pg_operator', 'pg_opfamily', 'pg_proc', 'pg_publication', 'pg_statistic_ext', 'pg_ts_config', 'pg_ts_dict', 'pg_type',
];

/** The shared catalogs, the same row in every database: the cluster around the DDL, outside the initdb comparison. */
export const SHARED_CATALOGS = [
    'pg_auth_members', 'pg_authid', 'pg_database', 'pg_db_role_setting', 'pg_parameter_acl', 'pg_replication_origin',
    'pg_shdepend', 'pg_shdescription', 'pg_shseclabel', 'pg_subscription', 'pg_tablespace',
];

// ------------------------------------------------------------------------------------- the script

/** The two SQL files of the oracle, read from beside this module. */
export function oracleSql(): { catalog: string; initdb: string } {
    return {
        catalog: readFileSync(join(import.meta.dirname, 'oracle-catalog.sql'), 'utf8'),
        initdb: readFileSync(join(import.meta.dirname, 'oracle-initdb.sql'), 'utf8'),
    };
}

/** What each of the oracle's psql calls runs first: the catalog's path, for its own names and its declared side. */
export const OWN_PATH = 'SET search_path TO pg_catalog, pg_temp;';

/** A tagged line: `oracle-<tag>`, a tab, the unit, a tab, then the value, which is one line of JSON. */
const line = (tag: string, unit: string, expression: string) => `SELECT 'oracle-${tag}' || chr(9) || ${dollar(unit, 'u')} || chr(9) || (${expression})::text;`;

/** An array of statements for the runner, each dollar-quoted with a tag its text does not hold. */
const statements = (list: readonly string[]) => `ARRAY[${list.map((s) => dollar(s, 's')).join(',\n')}]::text[]`;

/** The name a renamed function input takes while both are read. */
const renamed = (i: number) => `oracle_installed_${i}`;

/** The steps of a unit, with what each one builds. */
export type Plan = { unit: Unit; steps: Step[]; values: Array<{ table: string; column: string }> };

export function plan(unit: Unit): Plan {
    const steps = [...sequenceSteps(unit.sequences ?? [], unit.policy?.owner), ...replicaSteps(unit.tables, unit.deferred, unit.refusals, unit.triggers ?? [])];
    return { unit, steps, values: valueDefaultColumns(unit.tables) };
}

/** The value-default comparison of a unit: each column's default, evaluated on both sides. */
function valuesExpression(p: Plan, schema: string): string {
    if (p.values.length === 0) return "'{}'::jsonb";
    const rows = p.values.map((v) => `(${dollar(`${v.table}.${v.column}`, 'k')}, ${dollar(`${quote(schema)}.${quote(v.table)}`, 'r')}, `
        + `${dollar(`pg_temp.${quote(v.table)}`, 'r')}, ${dollar(v.column, 'c')})`);
    return 'SELECT jsonb_object_agg(v.k, jsonb_build_array(pg_temp.oracle_value(to_regclass(v.installed), v.c::name), '
        + `pg_temp.oracle_value(to_regclass(v.replica), v.c::name))) FROM (VALUES ${rows.join(', ')}) v(k, installed, replica, c)`;
}

/** The whole script of one audit: the functions, then one transaction per unit, each rolled back. */
export function script(plans: readonly Plan[], sql: { catalog: string; initdb: string }): string {
    const out: string[] = ['\\set ON_ERROR_STOP on', OWN_PATH, sql.catalog, line('structure', '', 'pg_temp.oracle_structure()')];
    for (const p of plans) {
        const { unit } = p;
        const nsp = `ARRAY[to_regnamespace(${dollar(unit.schema, 'n')})]::oid[]`;
        out.push('BEGIN;');
        if (unit.mutations?.length) out.push(line('mutations', unit.id, `pg_temp.oracle_run(${statements(unit.mutations)})`));
        out.push(line('installed', unit.id, `pg_temp.oracle_describe(${nsp})`));
        // The database is read as the install left it, before the replica puts anything in it.
        if (unit.policy) {
            const around = `ARRAY[${unit.policy.schemas.map((s) => dollar(s.name, 'n')).join(', ')}]::name[]`;
            out.push(line('database', unit.id, `pg_temp.oracle_database(${nsp}, ${dollar(unit.policy.role, 'r')}, ${around})`));
            out.push(sql.initdb.trimEnd());
            const made = unit.policy.extensions.filter((x) => x.owner === 'installer')
                .map((x) => `${dollar(x.name, 'x')}::text, pg_temp.oracle_extension(${dollar(x.name, 'x')}, ${dollar(x.schema, 'n')})`);
            out.push(line('extensions', unit.id, `jsonb_build_object(${made.join(', ')})`));
        }
        out.push(line('run', unit.id, `pg_temp.oracle_run(${statements(p.steps.map((s) => s.sql))})`));
        out.push(line('replica', unit.id, 'pg_temp.oracle_describe(ARRAY[pg_my_temp_schema()])'));
        out.push(line('values', unit.id, valuesExpression(p, unit.schema)));
        if (unit.functions.length) {
            out.push('SAVEPOINT oracle_functions;');
            const renames = unit.functions.map((f, i) => `ALTER FUNCTION ${quote(f.schema)}.${quote(f.name)}(${f.args}) RENAME TO ${quote(renamed(i))}`);
            out.push(line('functions-run', unit.id, `pg_temp.oracle_run(${statements([...renames, ...unit.functions.map((f) => f.sql)])})`));
            const pair = unit.functions.map((f, i) => `jsonb_build_array(`
                + `pg_temp.oracle_functions(ARRAY[to_regprocedure(${dollar(`${quote(f.schema)}.${quote(renamed(i))}(${f.args})`, 'f')})]), `
                + `pg_temp.oracle_functions(ARRAY[to_regprocedure(${dollar(`${quote(f.schema)}.${quote(f.name)}(${f.args})`, 'f')})]))`);
            out.push(line('functions', unit.id, `jsonb_build_array(${pair.join(', ')})`));
            out.push('ROLLBACK TO SAVEPOINT oracle_functions;');
        }
        for (const set of unit.mutationSets ?? []) {
            const id = `${unit.id}#${set.id}`;
            out.push('SAVEPOINT oracle_mutation;');
            out.push(line('mutations', id, `pg_temp.oracle_run(${statements(set.statements)})`));
            out.push(line('installed', id, `pg_temp.oracle_describe(${nsp})`));
            out.push(line('values', id, valuesExpression(p, unit.schema)));
            out.push('ROLLBACK TO SAVEPOINT oracle_mutation;');
        }
        out.push('ROLLBACK;');
    }
    return `${out.join('\n')}\n`;
}

/**
 * The tagged lines of psql's output, by tag and unit. Anything else -- a NOTICE, an ERROR, a
 * psql message -- is not a line of the oracle and cannot enter the comparison; a tag that is
 * missing, doubled or not one line of JSON is a failure of the oracle, reported, never thrown.
 */
export function readOutput(out: string, expected: ReadonlyArray<[tag: string, unit: string]>): { values: Map<string, unknown>; failures: string[] } {
    const values = new Map<string, unknown>();
    const failures: string[] = [];
    const seen = new Map<string, number>();
    for (const l of out.split('\n')) {
        const m = /^oracle-([a-z-]+)\t([^\t]*)\t(.*)$/s.exec(l);
        if (!m) continue;
        const key = `${m[1]}\t${m[2]}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        try {
            values.set(key, JSON.parse(m[3]));
        } catch (error) {
            failures.push(`the line oracle-${m[1]} of ${m[2] || 'the database'} is not one line of JSON: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    for (const [tag, unit] of expected) {
        const n = seen.get(`${tag}\t${unit}`) ?? 0;
        if (n !== 1) failures.push(`the oracle expected one line oracle-${tag} for ${unit || 'the database'} and read ${n}`);
    }
    return { values, failures };
}

// ------------------------------------------------------------------------------- the comparison

type Row = Record<string, unknown>;
type Described = { rows: Record<string, Row[]> };
type Structure = {
    columns: Record<string, Array<[string, string]>>;
    references: Array<[string, string, string, boolean]>;
    settings: Record<string, string>;
};

/** One side's rows, keyed, with what translates its oids into names that mean the same on the other side. */
class Side {
    readonly keys = new Map<string, Map<string, string>>();
    readonly byKey = new Map<string, Map<string, Row>>();
    readonly toastOwner = new Map<string, string>();
    private readonly indexOf = new Map<string, Row>();
    readonly described: Described;
    private readonly refs: Map<string, { target: string; array: boolean }>;

    constructor(described: Described, refs: Map<string, { target: string; array: boolean }>) {
        this.described = described;
        this.refs = refs;
        const rows = (c: string) => described.rows[c] ?? [];
        for (const c of rows('pg_class')) {
            const toast = String(c.reltoastrelid ?? '0');
            if (toast !== '0') this.toastOwner.set(toast, String(c.relname));
        }
        for (const i of rows('pg_index')) this.indexOf.set(String(i.indexrelid), i);
        const relKey = new Map<string, string>();
        for (const c of rows('pg_class')) {
            const oid = String(c.oid);
            const owner = this.toastOwner.get(oid);
            relKey.set(oid, owner !== undefined ? `toast of ${owner}` : String(c.relname));
        }
        for (const c of rows('pg_class')) {
            const oid = String(c.oid);
            const index = this.indexOf.get(oid);
            const ownerToast = index ? this.toastOwner.get(String(index.indrelid)) : undefined;
            if (ownerToast !== undefined) relKey.set(oid, `toast index of ${ownerToast}`);
        }
        this.keys.set('pg_class', relKey);
        const rel = (oid: unknown) => relKey.get(String(oid)) ?? `relation ${String(oid)}`;
        this.keys.set('pg_constraint', new Map(rows('pg_constraint').map((k) => [String(k.oid),
            String(k.conrelid) === '0' ? `domain ${String(k.contypid)} / ${String(k.conname)}` : `${rel(k.conrelid)} / ${String(k.conname)}`])));
        this.keys.set('pg_type', new Map(rows('pg_type').map((t) => [String(t.oid), String(t.typname)])));
        const conKey = this.keys.get('pg_constraint')!;
        // A constraint's trigger is named by Postgres after its own oid: it is keyed by its constraint and function instead.
        this.keys.set('pg_trigger', new Map(rows('pg_trigger').map((t) => [String(t.oid), String(t.tgconstraint) !== '0'
            ? `${rel(t.tgrelid)} / ${conKey.get(String(t.tgconstraint)) ?? String(t.tgconstraint)} / ${this.name('pg_proc', String(t.tgfoid))}`
            : `${rel(t.tgrelid)} / ${String(t.tgname)}`])));
        this.keys.set('pg_attrdef', new Map(rows('pg_attrdef').map((d) => [String(d.oid), `${rel(d.adrelid)}.${String(d.adnum)}`])));
        for (const catalog of Object.keys(TREATMENTS)) {
            const m = new Map<string, Row>();
            for (const r of rows(catalog)) m.set(this.keyOf(catalog, r), r);
            this.byKey.set(catalog, m);
        }
    }

    /** An oid of an object outside the unit, as a mark the audit replaces by its name once a finding prints it. */
    name(catalog: string, oid: string): string {
        return `{{${catalog} ${oid}}}`;
    }

    keyOf(catalog: string, r: Row): string {
        const rel = (oid: unknown) => this.keys.get('pg_class')!.get(String(oid)) ?? `relation ${String(oid)}`;
        switch (catalog) {
            case 'pg_class': return rel(r.oid);
            case 'pg_attribute': return `${rel(r.attrelid)}.${String(r.attnum)}`;
            case 'pg_index': return rel(r.indexrelid);
            case 'pg_sequence': return rel(r.seqrelid);
            case 'pg_partitioned_table': return rel(r.partrelid);
            default: return this.keys.get(catalog)?.get(String(r.oid)) ?? `${catalog} ${String(r.oid)}`;
        }
    }

    /** The relation a row belongs to, by key: a table's own, an index's table, a TOAST relation's owner. */
    tableOf(catalog: string, r: Row): string | undefined {
        const rel = (oid: unknown) => this.byKey.get('pg_class')?.get(this.keys.get('pg_class')!.get(String(oid)) ?? '');
        const tableOfRel = (c: Row | undefined): string | undefined => {
            if (!c) return undefined;
            const owner = this.toastOwner.get(String(c.oid));
            if (owner !== undefined) return owner;
            const index = this.indexOf.get(String(c.oid));
            if (index) return tableOfRel(rel(index.indrelid));
            return String(c.relname);
        };
        switch (catalog) {
            case 'pg_class': return tableOfRel(r);
            case 'pg_attribute': return tableOfRel(rel(r.attrelid));
            case 'pg_index': return tableOfRel(rel(r.indexrelid));
            case 'pg_sequence': return tableOfRel(rel(r.seqrelid));
            case 'pg_partitioned_table': return tableOfRel(rel(r.partrelid));
            case 'pg_constraint': return String(r.conrelid) === '0' ? undefined : tableOfRel(rel(r.conrelid));
            case 'pg_trigger': return tableOfRel(rel(r.tgrelid));
            case 'pg_attrdef': return tableOfRel(rel(r.adrelid));
            case 'pg_type': {
                if (String(r.typrelid) !== '0') return tableOfRel(rel(r.typrelid));
                const elem = (this.described.rows.pg_type ?? []).find((t) => String(t.oid) === String(r.typelem));
                return elem ? this.tableOf('pg_type', elem) : undefined;
            }
            default: return undefined;
        }
    }

    /** What a row hangs off, by catalog and key: when that is itself extra or missing, the row is not reported apart. */
    ownersOf(catalog: string, r: Row): string[] {
        const relKey = (oid: unknown) => `pg_class\t${this.keys.get('pg_class')!.get(String(oid)) ?? ''}`;
        switch (catalog) {
            case 'pg_class': {
                const out: string[] = [];
                const owner = this.toastOwner.get(String(r.oid));
                if (owner !== undefined) out.push(`pg_class\t${owner}`);
                const index = this.indexOf.get(String(r.oid));
                if (index) {
                    out.push(relKey(index.indrelid));
                    for (const k of this.described.rows.pg_constraint ?? []) {
                        if (String(k.conindid) === String(r.oid) && ['p', 'u', 'x'].includes(String(k.contype))) out.push(`pg_constraint\t${this.keyOf('pg_constraint', k)}`);
                    }
                }
                return out;
            }
            case 'pg_attribute': return [relKey(r.attrelid)];
            case 'pg_index': return [relKey(r.indexrelid)];
            case 'pg_sequence': return [relKey(r.seqrelid)];
            case 'pg_partitioned_table': return [relKey(r.partrelid)];
            case 'pg_constraint': return String(r.conrelid) === '0' ? [] : [relKey(r.conrelid)];
            case 'pg_trigger': return [relKey(r.tgrelid), ...(String(r.tgconstraint) !== '0'
                ? [`pg_constraint\t${this.keys.get('pg_constraint')!.get(String(r.tgconstraint)) ?? ''}`] : [])];
            case 'pg_attrdef': return [relKey(r.adrelid)];
            case 'pg_type': return String(r.typrelid) !== '0' ? [relKey(r.typrelid)]
                : String(r.typelem) !== '0' ? [`pg_type\t${this.keys.get('pg_type')!.get(String(r.typelem)) ?? ''}`] : [];
            default: return [];
        }
    }

    /** A column's value with every oid it holds replaced by what it names: a key of this side, or a name outside the unit. */
    translate(catalog: string, column: string, value: unknown): unknown {
        const ref = this.refs.get(`${catalog}.${column}`);
        if (!ref) return value;
        const one = (v: unknown): unknown => {
            if (typeof v !== 'string' || !/^[0-9]+$/.test(v)) return v;
            if (v === '0') return 0;
            const key = this.keys.get(ref.target)?.get(v);
            return key !== undefined ? `@${key}` : this.name(ref.target, v);
        };
        return Array.isArray(value) ? value.map(one) : one(value);
    }
}

/** A value as a finding prints it. */
const show = (v: unknown): string => (v === undefined ? 'nothing' : JSON.stringify(v));

/** A JSON value with every object's keys in order, so two objects that hold the same compare equal. */
const canonical = (v: unknown): unknown => (Array.isArray(v) ? v.map(canonical)
    : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)])) : v);

/** Deep equality on JSON values, the order of an object's keys aside. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));

/** What a catalog's row is, said in a finding. */
function what(catalog: string, r: Row): string {
    if (catalog === 'pg_class') {
        const kinds: Record<string, string> = { r: 'table', i: 'index', I: 'partitioned index', t: 'TOAST table', S: 'sequence', v: 'view', m: 'materialized view', c: 'composite type', f: 'foreign table', p: 'partitioned table' };
        return kinds[String(r.relkind)] ?? 'relation';
    }
    return { pg_attribute: 'column', pg_index: 'index', pg_constraint: 'constraint', pg_trigger: 'trigger', pg_attrdef: 'default', pg_type: 'type',
        pg_partitioned_table: 'partitioning' }[catalog] ?? catalog;
}

/**
 * What the server writes by itself among a column's options, since Postgres 17.12: the column's version, another for each relation it makes
 * (src/include/catalog/pg_attribute.h, ATTRIBUTE_VERSION_ATTOPTION). No statement sets it: ALTER COLUMN's SET and RESET pass it over.
 */
const COLUMN_VERSION = 'pg_attver=';

/**
 * A row as it is compared: a column's options without the server's own, null where it stood alone; pg_constraint's SET NULL and SET DEFAULT
 * columns as the set the action clears, with no list the whole key.
 */
function normalized(catalog: string, r: Row): Row {
    if (catalog === 'pg_attribute') {
        const options = (r.attoptions ?? []) as readonly string[];
        const set = options.filter((option) => !option.startsWith(COLUMN_VERSION));
        return set.length === options.length ? r : { ...r, attoptions: set.length === 0 ? null : set };
    }
    if (catalog !== 'pg_constraint') return r;
    const clears = ['n', 'd'].includes(String(r.confdeltype));
    const set = clears ? [...((r.confdelsetcols ?? r.conkey ?? []) as number[])].sort((a, b) => a - b) : r.confdelsetcols;
    // A foreign key's definition names its target, which the replica holds in another schema: its
    // parts are compared column by column instead.
    return { ...r, confdelsetcols: set, oracle_def: String(r.contype) === 'f' ? null : r.oracle_def };
}

/** Each treated column against the catalog as this server has it, and each row against both: a column nobody treats is a failure. */
function closure(catalog: string, treatments: Readonly<Record<string, Treatment>>, live: Array<[string, string]> | undefined, rows: Row[]): string[] {
    const out: string[] = [];
    if (!live) return [`the catalog ${catalog} does not exist on this server`];
    const liveNames = new Set(live.map(([n]) => n));
    for (const n of liveNames) if (!(n in treatments)) out.push(`${catalog}.${n} is a column the oracle does not treat`);
    for (const [n, t] of Object.entries(treatments)) {
        if (!n.startsWith('oracle_') && !liveNames.has(n)) out.push(`${catalog}.${n} is treated and not a column on this server`);
        if (typeof t === 'object' && 'via' in t && !(t.via in treatments)) out.push(`${catalog}.${n} is compared through ${t.via}, which is not treated`);
    }
    const extras = Object.keys(treatments).filter((n) => n.startsWith('oracle_'));
    for (const r of rows.slice(0, 1).concat(rows.length > 1 ? [rows[rows.length - 1]] : [])) {
        for (const k of Object.keys(r)) if (!(k in treatments)) out.push(`a row of ${catalog} holds ${k}, which the oracle does not treat`);
        for (const n of [...liveNames].filter((x) => {
            const t = treatments[x];
            return t !== undefined && !(typeof t === 'object' && 'via' in t);
        })) if (!(n in r)) out.push(`a row of ${catalog} lacks ${n}: the query no longer reads it`);
        for (const e of extras) if (!(e in r)) out.push(`a row of ${catalog} lacks ${e}: the query no longer prints it`);
    }
    return out;
}

/** The findings of one unit, its installed side against its replica. */
function compareUnit(
    unit: Unit, p: Plan, installed: Described, replica: Described, run: unknown, values: unknown, structure: Structure, findings: Finding[],
    counted: { compared: number }, reportPlan = true,
): void {
    const add = (kind: string, object: string, property: string, message: string) => findings.push({ unit: unit.id, kind, object, property, message });
    const addPlan = reportPlan ? add : () => undefined;
    const refs = new Map(structure.references.map(([c, col, target, array]) => [`${c}.${col}`, { target, array }]));
    const I = new Side(installed, refs);
    const R = new Side(replica, refs);

    // The tables left out whole: a refused declaration is that table's finding, and a declaration
    // that does not normalize is its finding, so their parts are not reported again as differences.
    const excluded = new Set<string>();
    for (const r of unit.refusals) {
        addPlan('refused', r.object, r.property, `${r.object}: ${r.property}: ${r.why}`);
        const t = unit.tables.find((x) => r.object === `${x.schema}.${x.name}`);
        if (t) excluded.add(t.name);
    }
    // When a table's replica could not be made, the failures of its declarations are that one failure.
    const failures = Array.isArray(run) ? run as Array<{ i: number; state: string; message: string }> : [];
    const unmade = new Set(failures.map((f) => p.steps[f.i - 1]).filter((x) => x?.property === 'table').map((x) => x!.table));
    for (const f of failures) {
        const step = p.steps[f.i - 1];
        if (!step) {
            addPlan('oracle', unit.id, 'run', `the replica's statement ${f.i} failed and the oracle has no such statement: ${f.state} ${f.message}`);
            continue;
        }
        excluded.add(step.table);
        if (unmade.has(step.table) && step.property !== 'table') continue;
        addPlan('does-not-normalize', `${unit.schema}.${step.table}`, `${step.property} (${f.state})`,
            `${unit.schema}.${step.table}: the ${step.property} does not normalize: ${f.state} ${f.message}`);
    }
    // A default given as a value is compared by the value it stores, below, presence included.
    const valueKeys = new Set(p.values.map((v) => `${v.table}\t${v.column}`));
    const isValueDefault = (side: Side, r: Row): boolean => {
        const table = side.tableOf('pg_attrdef', r);
        const attr = (side.described.rows.pg_attribute ?? []).find((a) => String(a.attrelid) === String(r.adrelid) && String(a.attnum) === String(r.adnum));
        return table !== undefined && attr !== undefined && valueKeys.has(`${table}\t${String(attr.attname)}`);
    };

    for (const [catalog, treatments] of Object.entries(TREATMENTS)) {
        for (const c of closure(catalog, treatments, structure.columns[catalog], [...(installed.rows[catalog] ?? []), ...(replica.rows[catalog] ?? [])])) {
            add('closure', catalog, 'columns', c);
        }
    }
    for (const catalog of Object.keys(installed.rows)) {
        if (catalog in TREATMENTS) continue;
        const known = OTHER_CATALOGS[catalog];
        if (known === undefined) {
            add('closure', catalog, 'catalog', `the catalog ${catalog} holds rows of ${unit.schema}, and the oracle does not know what they are`);
            continue;
        }
        if (typeof known === 'object') continue;
        for (const r of installed.rows[catalog]) {
            const identity = String(r.oracle_identity ?? JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, x]) => [k, I.translate(catalog, k, x)]))));
            if (known === 'functions' && unit.functions.some((f) => identity === f.signature)) continue;
            if (known === 'policy' && unit.policy) continue;
            add('extra', `${catalog} ${identity}`, 'row', `${unit.schema}: ${catalog} holds ${identity}, which nothing declares`);
        }
    }

    // Row against row.
    const unmatched = new Map<string, { side: 'extra' | 'missing'; catalog: string; key: string; row: Row; owners: string[] }>();
    const matched: Array<{ catalog: string; key: string; a: Row; b: Row }> = [];
    for (const catalog of Object.keys(TREATMENTS)) {
        const a = I.byKey.get(catalog)!;
        const b = R.byKey.get(catalog)!;
        const keep = (side: Side, r: Row) => {
            const table = side.tableOf(catalog, r);
            if (table !== undefined && excluded.has(table)) return false;
            return !(catalog === 'pg_attrdef' && isValueDefault(side, r));
        };
        for (const [key, row] of a) {
            if (!keep(I, row)) continue;
            const other = b.get(key);
            if (other && keep(R, other)) matched.push({ catalog, key, a: row, b: other });
            else if (!other) unmatched.set(`${catalog}\t${key}`, { side: 'extra', catalog, key, row, owners: I.ownersOf(catalog, row) });
        }
        for (const [key, row] of b) {
            if (!keep(R, row) || a.has(key)) continue;
            unmatched.set(`${catalog}\t${key}`, { side: 'missing', catalog, key, row, owners: R.ownersOf(catalog, row) });
        }
    }
    const folded = (u: { owners: string[]; side: string }): boolean => u.owners.some((o) => unmatched.get(o)?.side === u.side);
    for (const u of unmatched.values()) {
        if (folded(u)) continue;
        const thing = what(u.catalog, u.row);
        add(u.side, `${u.catalog} ${u.key}`, 'row', u.side === 'extra'
            ? `${unit.schema}: the ${thing} ${u.key} is installed, and nothing declares it`
            : `${unit.schema}: the ${thing} ${u.key} is declared, and not installed`);
    }
    for (const { catalog, key, a, b } of matched) {
        const treatments = TREATMENTS[catalog];
        const x = normalized(catalog, a);
        const y = normalized(catalog, b);
        for (const [column, t] of Object.entries(treatments)) {
            if (t === 'key' || (typeof t === 'object' && ('skip' in t || 'via' in t))) continue;
            counted.compared++;
            const got = I.translate(catalog, column, x[column]);
            const want = t === 'same' ? R.translate(catalog, column, y[column]) : t.rule;
            if (!same(got, want)) {
                add('differs', `${catalog} ${key}`, column, `${unit.schema}: the ${what(catalog, a)} ${key}: ${column} is ${show(got)}, `
                    + `where the declaration gives ${show(want)}`);
            }
        }
    }

    // Defaults given as values: what each side stores.
    const v = (values ?? {}) as Record<string, [{ value?: unknown; error?: string }, { value?: unknown; error?: string }]>;
    for (const { table, column } of p.values) {
        if (excluded.has(table)) continue;
        const pair = v[`${table}.${column}`];
        counted.compared++;
        if (!pair) {
            add('oracle', `${unit.schema}.${table}`, `column ${column} default`, `the oracle did not read the default of ${table}.${column}`);
            continue;
        }
        const [got, want] = pair;
        if (got.error !== undefined || want.error !== undefined) {
            add('differs', `pg_attrdef ${table}.${column}`, 'value', `${unit.schema}.${table}.${column}: its default could not be evaluated: `
                + `${got.error ?? ''}${want.error ? ` (declared: ${want.error})` : ''}`);
        } else if (!same(got.value, want.value)) {
            add('differs', `pg_attrdef ${table}.${column}`, 'value', `${unit.schema}.${table}.${column}: its default stores ${show(got.value)}, `
                + `where the declared value stores ${show(want.value)}`);
        }
    }
}

/** A function input's two rows: the installed one, renamed, against the one its file makes. */
function compareFunctions(unit: Unit, run: unknown, pairs: unknown, structure: Structure, findings: Finding[], counted: { compared: number }): void {
    const add = (kind: string, object: string, property: string, message: string) => findings.push({ unit: unit.id, kind, object, property, message });
    const failures = Array.isArray(run) ? run as Array<{ i: number; state: string; message: string }> : [];
    const refs = new Map(structure.references.map(([c, col, target, array]) => [`${c}.${col}`, { target, array }]));
    for (const c of closure('pg_proc', FUNCTION_TREATMENT, structure.columns.pg_proc, [])) add('closure', 'pg_proc', 'columns', c);
    unit.functions.forEach((f, i) => {
        const failed = failures.filter((x) => x.i === i + 1 || x.i === unit.functions.length + i + 1);
        for (const x of failed) {
            add(x.i === i + 1 ? 'missing' : 'does-not-normalize', `function ${f.signature}`, x.i === i + 1 ? 'row' : 'file',
                x.i === i + 1 ? `the function ${f.signature} is not installed: ${x.state} ${x.message}` : `${f.file} does not run: ${x.state} ${x.message}`);
        }
        if (failed.length) return;
        const pair = Array.isArray(pairs) ? (pairs as Array<[Described, Described]>)[i] : undefined;
        const a = pair?.[0]?.rows?.pg_proc?.[0];
        const b = pair?.[1]?.rows?.pg_proc?.[0];
        if (!a || !b) {
            add('missing', `function ${f.signature}`, 'row', `the oracle could not read both rows of ${f.signature}`);
            return;
        }
        for (const c of closure('pg_proc', FUNCTION_TREATMENT, structure.columns.pg_proc, [a, b])) add('closure', 'pg_proc', 'columns', c);
        const A = new Side(pair[0], refs);
        const B = new Side(pair[1], refs);
        for (const [column, t] of Object.entries(FUNCTION_TREATMENT)) {
            if (t === 'key' || (typeof t === 'object' && ('skip' in t || 'via' in t))) continue;
            counted.compared++;
            const got = A.translate('pg_proc', column, a[column]);
            const want = t === 'same' ? B.translate('pg_proc', column, b[column]) : t.rule;
            if (!same(got, want)) add('function', `function ${f.signature}`, column, `the function ${f.signature}: ${column} is ${show(got)}, where ${f.file} makes ${show(want)}`);
        }
    });
}

type DatabaseView = {
    objects: Array<{
        catalog: string; type: string; schema: string | null; identity: string; temporary: boolean; member: string | null; of_member: string | null; in_unit: boolean;
        /** The unit's own object's ties to an extension, [extension, 'e' for a member or 'x' for a dependent]; null outside the unit. */
        ties: Array<[string, string]> | null;
    }>;
    roles: Row[]; memberships: Row[]; settings: Row[]; database: Row; template: Row; namespaces: Row[]; default_acls: Row[]; extensions: Row[];
    unit_acls: Array<{ object: string; kind: string; owner: string; acl: Array<[string, string, boolean]>; explicit: boolean; role?: Record<string, boolean>; public?: Record<string, boolean>; column_acls?: unknown }>;
    init_privs: Array<{ object: string; catalog: string; acl: string[] | null; recorded: string[] | null }>;
};

/**
 * The policy's rule on the database's settings, which pg_db_role_setting holds: one row, this database's for every role, holding exactly
 * the policy's settings, each row's compared as the list it is, never joined, a setting's value holding the space a join puts between two.
 * The finding's message, or null where they agree.
 */
export function settingsDisagreement(rows: readonly Row[], database: string, policy: readonly string[]): string | null {
    // A row for every database or every role has no name, and is compared as one: a sentinel a role could be named
    // after is for the message alone.
    const settings = rows.map((s) => ({ database: s.oracle_database ?? null, role: s.oracle_role ?? null, settings: (s.setconfig ?? []) as string[] }));
    if (same(settings, [{ database, role: null, settings: policy }])) return null;
    const shown = settings.map((s) => ({ database: s.database ?? '(every database)', role: s.role ?? '(every role)', settings: s.settings }));
    return `the settings are ${show(shown)}, where the policy sets exactly ${show(policy)} on this database for every role`;
}

/** pg_collation.collprovider, by the name Postgres's documentation gives each. */
const COLLATION_PROVIDERS: Readonly<Record<string, string>> = { b: 'builtin', c: 'libc', d: 'default', i: 'icu' };

/** What initdb made in the database the oracle read: the objects of each catalog the comparison reads, and the collations by provider. */
export type InitdbInventory = { catalogs: Record<string, number>; collations: Record<string, number> };

/** The inventory as gate 13 prints it: each catalog and each provider by name, so two runs' lines differ where their clusters do. */
export function inventoryLine(inventory: InitdbInventory): string {
    const counts = (o: Record<string, number>) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, n]) => `${k} ${n}`).join(', ');
    const total = Object.values(inventory.catalogs).reduce((n, k) => n + k, 0);
    const collations = Object.values(inventory.collations).reduce((n, k) => n + k, 0);
    return `initdb's objects here, the ${total} the oracle compares with template1, by catalog: ${counts(inventory.catalogs)}; `
        + `its ${collations} collations by provider: ${counts(inventory.collations)}`;
}

/** The grants policy and the database around the unit. */
function comparePolicy(
    unit: Unit, policy: Policy, db: DatabaseView, initdb: { here: unknown; template: unknown }, afresh: unknown, structure: Structure, findings: Finding[],
    counted: { compared: number; initdb?: InitdbInventory },
): void {
    const rule = (property: string, object: string, ok: boolean, message: string) => {
        counted.compared++;
        if (!ok) findings.push({ unit: unit.id, kind: 'policy', object, property, message });
    };
    const installer = structure.settings.installer;
    const database = structure.settings.database;
    for (const [catalog, treatments] of Object.entries(POLICY_TREATMENTS)) {
        const rows = { pg_authid: db.roles, pg_database: [db.database], pg_namespace: db.namespaces, pg_default_acl: db.default_acls, pg_extension: db.extensions, pg_db_role_setting: db.settings }[catalog] ?? [];
        for (const c of closure(catalog, treatments, structure.columns[catalog], rows)) findings.push({ unit: unit.id, kind: 'closure', object: catalog, property: 'columns', message: c });
    }
    const rules = (catalog: string, object: string, property: string, r: Row) => {
        for (const [column, t] of Object.entries(POLICY_TREATMENTS[catalog])) {
            if (typeof t === 'object' && 'rule' in t) rule(property, object, same(r[column], t.rule), `${object}: ${column} is ${show(r[column])}, where the policy says ${show(t.rule)} (${t.why})`);
        }
    };

    // Roles: exactly the service's two, as the policy says each is -- the one it runs as logs in, the
    // schema's owner does not -- listed in the order of their names, which the query sorts.
    const roleNames = db.roles.map((r) => String(r.rolname));
    const twoRoles = [policy.owner, policy.role].sort();
    rule('role', 'roles', same(roleNames, twoRoles), `the roles made after initdb are ${show(roleNames)}, where the policy makes exactly ${show(twoRoles)}`);
    for (const [name, login] of [[policy.role, true], [policy.owner, false]] as const) {
        for (const r of db.roles.filter((x) => x.rolname === name)) {
            rules('pg_authid', `role ${name}`, 'role', r);
            rule('role', `role ${name}`, r.rolcanlogin === login, `role ${name}: rolcanlogin is ${show(r.rolcanlogin)}, where the policy says ${show(login)} `
                + `(${login ? 'the service logs in as it' : "it owns the service's schema, and nothing logs in as it"})`);
        }
    }
    for (const m of db.memberships) rule('membership', `membership ${String(m.oracle_identity)}`, false, `a role membership was granted: ${String(m.oracle_identity)}`);
    const settings = settingsDisagreement(db.settings, database, policy.settings);
    rule('setting', 'settings', settings === null, settings ?? '');

    // This database, as gate 13 created it.
    rules('pg_database', 'database', 'database', db.database);
    rule('database', 'database', db.database.oracle_owner === installer, `the database is owned by ${show(db.database.oracle_owner)}, not by the installing role ${installer}`);
    for (const column of ['encoding', 'datlocprovider', 'datcollate', 'datctype', 'datlocale', 'daticurules', 'datcollversion', 'oracle_tablespace']) {
        rule('database', 'database', same(db.database[column], db.template[column]), `the database's ${column} is ${show(db.database[column])}, where template1's, which CREATE DATABASE copied, is ${show(db.template[column])}`);
    }

    // The schemas: the unit's, owned by the owner role, with USAGE for the role the service runs as
    // (verify.sql); pgvector's, the installer's, with USAGE for that role and nothing for PUBLIC;
    // and public, closed to PUBLIC.
    const acl = (holder: string) => [[holder, 'CREATE', false], [holder, 'USAGE', false]];
    const byHolder = (a: unknown[], b: unknown[]) => (`${String(a[0])} ${String(a[1])}` < `${String(b[0])} ${String(b[1])}` ? -1 : 1);
    for (const n of db.namespaces) {
        const mine = n.nspname === unit.schema;
        const beside = policy.schemas.find((s) => s.name === n.nspname);
        const owner = mine ? policy.owner : beside?.owner === 'installer' ? installer : beside?.owner ?? '';
        const property = n.nspname === 'public' ? 'public' : 'schema';
        const held = mine ? { CREATE: false, USAGE: true } : beside?.role ?? { CREATE: false, USAGE: false };
        const want = [...acl(owner), ...(held.USAGE ? [[policy.role, 'USAGE', false]] : [])].sort(byHolder);
        rule(property, `schema ${String(n.nspname)}`, n.oracle_owner === owner, `the schema ${String(n.nspname)} is owned by ${show(n.oracle_owner)}, where the policy says ${owner}`);
        rule(property, `schema ${String(n.nspname)}`, same(n.oracle_acl, want), `the schema ${String(n.nspname)} grants ${show(n.oracle_acl)}, where the policy grants ${show(want)}`);
        rule(property, `schema ${String(n.nspname)}`, same(n.oracle_public, { CREATE: false, USAGE: false }), `PUBLIC holds ${show(n.oracle_public)} on the schema ${String(n.nspname)}`);
        rule(property, `schema ${String(n.nspname)}`, same(n.oracle_role, held), `${policy.role} holds ${show(n.oracle_role)} on the schema ${String(n.nspname)}, where the policy gives ${show(held)}`);
    }
    for (const s of [unit.schema, ...policy.schemas.map((x) => x.name)]) {
        rule(s === 'public' ? 'public' : 'schema', `schema ${s}`, db.namespaces.some((n) => n.nspname === s), `the schema ${s} is not installed`);
    }

    // Every relation, type and function of the unit's schema.
    const ownerAll = TABLE_PRIVILEGES.map((p) => [installer, p, false]);
    const roleGets = policy.tablePrivileges.map((p) => [policy.role, p, false]);
    for (const o of db.unit_acls) {
        if (o.kind === 'r' || o.kind === 'p') {
            const want = [...ownerAll, ...roleGets].sort((a, b) => (`${String(a[0])} ${String(a[1])}` < `${String(b[0])} ${String(b[1])}` ? -1 : 1));
            rule('table', `table ${o.object}`, o.owner === installer, `the table ${o.object} is owned by ${o.owner}, not by the installing role ${installer}`);
            rule('table', `table ${o.object}`, same(o.acl, want), `the table ${o.object} grants ${show(o.acl)}, where the policy grants ${show(want)}`);
            const roleWant = Object.fromEntries(TABLE_PRIVILEGES.map((p) => [p, policy.tablePrivileges.includes(p)]));
            rule('table', `table ${o.object}`, same(sorted(o.role), sorted(roleWant)), `${policy.role} holds ${show(sorted(o.role))} on ${o.object}, where the policy gives ${show(sorted(roleWant))}`);
            const none = Object.fromEntries(TABLE_PRIVILEGES.map((p) => [p, false]));
            rule('table', `table ${o.object}`, same(sorted(o.public), sorted(none)), `PUBLIC holds ${show(sorted(o.public))} on ${o.object}`);
            rule('table', `table ${o.object}`, o.column_acls === null || o.column_acls === undefined, `the table ${o.object} grants on columns: ${show(o.column_acls)}`);
        } else if (o.kind === 'S') {
            // A sequence: its schema's owner's, its values taken by the role alone, never set.
            const want = [...['SELECT', 'UPDATE', 'USAGE'].map((p) => [policy.owner, p, false]), ...policy.sequencePrivileges.map((p) => [policy.role, p, false])]
                .sort((a, b) => (`${String(a[0])} ${String(a[1])}` < `${String(b[0])} ${String(b[1])}` ? -1 : 1));
            rule('sequence', `sequence ${o.object}`, o.owner === policy.owner, `the sequence ${o.object} is owned by ${o.owner}, where the policy says ${policy.owner}`);
            rule('sequence', `sequence ${o.object}`, same(o.acl, want), `the sequence ${o.object} grants ${show(o.acl)}, where the policy grants ${show(want)}`);
            const roleWant = Object.fromEntries(['SELECT', 'UPDATE', 'USAGE'].map((p) => [p, policy.sequencePrivileges.includes(p)]));
            rule('sequence', `sequence ${o.object}`, same(sorted(o.role), sorted(roleWant)), `${policy.role} holds ${show(sorted(o.role))} on ${o.object}, where the policy gives ${show(sorted(roleWant))}`);
            rule('sequence', `sequence ${o.object}`, same(sorted(o.public), sorted({ SELECT: false, UPDATE: false, USAGE: false })), `PUBLIC holds ${show(sorted(o.public))} on ${o.object}`);
        } else if (o.kind === 'function') {
            rule('function', o.object, o.owner === installer, `${o.object} is owned by ${o.owner}, not by the installing role ${installer}`);
            rule('function', o.object, !o.explicit, `${o.object} holds privileges of its own, ${show(o.acl)}, where the policy leaves Postgres's default: EXECUTE for PUBLIC and its owner`);
            rule('function', o.object, same(o.role, { EXECUTE: true }), `${policy.role} cannot execute ${o.object}`);
        } else {
            rule(o.kind === 'type' ? 'type' : 'relation', `${o.kind === 'type' ? '' : 'relation '}${o.object}`, !o.explicit && o.owner === installer,
                `${o.object} is owned by ${o.owner} and holds privileges ${show(o.acl)}, where the policy leaves it to the installing role with none of its own`);
        }
    }

    // The default privileges and the extensions.
    // One row for each role a table of the unit may be made by: the installer, as the DDL makes them,
    // and the schema's owner; each gives the role the service runs as its table privileges, and nothing more.
    const byRole = (a: { role: unknown }, b: { role: unknown }) => (String(a.role) < String(b.role) ? -1 : 1);
    const defaults = db.default_acls.map((d) => ({ role: d.oracle_role, schema: d.oracle_schema, type: d.defaclobjtype, acl: d.oracle_acl })).sort(byRole);
    const four = [...roleGets].sort((a, b) => (String(a[1]) < String(b[1]) ? -1 : 1));
    const defaultWant = [installer, policy.owner].map((role) => ({ role, schema: unit.schema, type: 'r', acl: four })).sort(byRole);
    rule('default-acl', 'default privileges', same(defaults, defaultWant), `the default privileges are ${show(defaults)}, where the policy grants ${show(defaultWant)}`);
    const names = db.extensions.map((x) => String(x.extname));
    rule('extension', 'extensions', same(names, policy.extensions.map((x) => x.name)), `the extensions are ${show(names)}, where the policy holds ${show(policy.extensions.map((x) => x.name))}`);
    for (const want of policy.extensions) {
        const x = db.extensions.find((e) => e.extname === want.name);
        if (!x) continue;
        // initdb's bootstrap superuser has oid 10 in every cluster; the installing role is the URL's.
        const owned = want.owner === 'initdb' ? String(x.extowner) === '10' : x.oracle_owner === installer;
        rule('extension', `extension ${want.name}`, owned && x.oracle_schema === want.schema,
            `the extension ${want.name} is owned by ${show(x.oracle_owner)} in ${show(x.oracle_schema)}, where the policy says ${want.owner === 'initdb' ? "initdb's superuser" : 'the installing role'} in ${want.schema}`);
    }
    for (const x of db.extensions) rules('pg_extension', `extension ${String(x.extname)}`, 'extension', x);

    // The extensions the install makes, whose members a fresh CREATE EXTENSION explains (below), not the unit's declaration.
    const installed = new Set(policy.extensions.filter((x) => x.owner === 'installer').map((x) => x.name));
    // Every object made after initdb, explained or extra; and the unit's own, which compareUnit
    // compares row against row, tied to no extension: nothing declares one a member, which a dump
    // leaves out, or a dependent, which dropping the extension drops.
    for (const o of db.objects) {
        counted.compared++;
        if (o.in_unit) {
            for (const [extension, deptype] of o.ties ?? []) {
                findings.push({
                    unit: unit.id, kind: 'policy', object: `${o.catalog} ${o.identity}`, property: 'extension-tie', message: deptype === 'e'
                        ? `${unit.schema}'s ${o.type} ${o.identity} is a member of the extension ${extension}, which nothing declares: a dump leaves it out`
                        : `${unit.schema}'s ${o.type} ${o.identity} depends on the extension ${extension}, which nothing declares: dropping the extension drops it`,
                });
            }
            continue;
        }
        if (o.temporary || installed.has(String(o.member)) || installed.has(String(o.of_member))) continue;
        const singleton = (o.catalog === 'pg_namespace' && (o.identity === unit.schema || policy.schemas.some((s) => s.name === o.identity)))
            || (o.catalog === 'pg_extension' && installed.has(String(o.identity)))
            || (o.catalog === 'pg_default_acl') || (o.catalog === 'pg_authid' && (o.identity === policy.role || o.identity === policy.owner)) || (o.catalog === 'pg_database' && o.identity === database);
        if (singleton) continue;
        findings.push({ unit: unit.id, kind: 'extra', object: `${o.catalog} ${o.identity}`, property: 'database', message: `the database holds ${o.type} ${o.identity}, which nothing declares` });
    }

    // What is attached to an extension the install made explains an object above only as far as the
    // extension's own script attaches it: compared with the extension made afresh, by catalog and
    // identity, with the privileges pg_init_privs records and the owner -- an addition is extra, an
    // absence missing. The owner, because the service's role holds USAGE on the schema pgvector lives in:
    // a member it owned, it could alter, its search path and its security among what it sets.
    type Attached = [catalog: string, type: string, identity: string, initprivs: string[] | null, owner: string | null];
    const readings = (afresh ?? {}) as Record<string, { installed?: Attached[]; fresh?: Attached[] | null; failure?: string | null }>;
    for (const want of policy.extensions.filter((x) => x.owner === 'installer')) {
        const r = readings[want.name];
        if (!r || r.failure || !Array.isArray(r.installed) || !Array.isArray(r.fresh)) {
            rule('extension', `extension ${want.name} made afresh`, false,
                `the oracle could not make the extension ${want.name} afresh, to compare what the install attached to it: ${r?.failure ?? 'nothing was read'}`);
            continue;
        }
        const byKey = (list: Attached[]) => new Map(list.map((a): [string, Attached] => [`${a[0]} ${a[2]}`, a]));
        const installed = byKey(r.installed);
        const fresh = byKey(r.fresh);
        const reported = new Set(findings.filter((f) => f.unit === unit.id).map(findingId));
        // The unit's own objects tied to the extension are reported above as ties, and compared row against row.
        const ofTheUnit = new Set(db.objects.filter((o) => o.in_unit).map((o) => `${o.catalog} ${o.identity}`));
        for (const [key, a] of installed) {
            counted.compared++;
            const f = fresh.get(key);
            if (f === undefined) {
                if (!reported.has(`extra | ${key} | database`) && !ofTheUnit.has(key)) {
                    findings.push({ unit: unit.id, kind: 'extra', object: key, property: 'database',
                        message: `the database holds ${a[1]} ${a[2]}, attached to the extension ${want.name}, which a fresh CREATE EXTENSION ${want.name} does not attach` });
                }
                continue;
            }
            // By catalog and identity, as the key: an operator class and its family share a name.
            if (!same(a[3], f[3])) {
                findings.push({ unit: unit.id, kind: 'policy', object: `object ${key}`, property: 'init-privs',
                    message: `${a[2]}, attached to the extension ${want.name}, has ${show(a[3])} recorded in pg_init_privs, where a fresh CREATE EXTENSION ${want.name} records ${show(f[3])}` });
            }
            if (a[4] !== f[4]) {
                findings.push({ unit: unit.id, kind: 'policy', object: `object ${key}`, property: 'extension-owner',
                    message: `${a[2]}, attached to the extension ${want.name}, is owned by ${show(a[4])}, where a fresh CREATE EXTENSION ${want.name} gives it to ${show(f[4])}` });
            }
        }
        for (const [key, f] of fresh) {
            if (installed.has(key)) continue;
            counted.compared++;
            findings.push({ unit: unit.id, kind: 'missing', object: key, property: 'database',
                message: `the extension ${want.name} lacks ${f[1]} ${f[2]}, which a fresh CREATE EXTENSION ${want.name} attaches` });
        }
    }

    // What initdb made, as template1 has it; the extension's members, as pg_init_privs recorded them.
    type InitdbLine = [catalog: string, oid: string, sub: number, owner: string, acl: string[] | null, identity: string | null, provider?: string | null];
    const lines = (x: unknown) => new Map((Array.isArray(x) ? x as InitdbLine[] : []).map((l) => [`${l[0]} ${l[1]} ${l[2]}`, l]));
    const here = lines(initdb.here);
    const there = lines(initdb.template);
    counted.compared += Math.max(here.size, there.size);
    // And what it holds, for gate 13's report: the objects of each catalog, and the collations by provider, which differ
    // from one server's build and locale to another's, so that two runs whose counts part say by what.
    counted.initdb = { catalogs: {}, collations: {} };
    for (const l of here.values()) {
        counted.initdb.catalogs[l[0]] = (counted.initdb.catalogs[l[0]] ?? 0) + 1;
        if (l[0] === 'pg_collation') {
            const provider = COLLATION_PROVIDERS[l[6] ?? ''] ?? `provider ${String(l[6])}`;
            counted.initdb.collations[provider] = (counted.initdb.collations[provider] ?? 0) + 1;
        }
    }
    if (here.size === 0 || there.size === 0) rule('initdb', 'initdb objects', false, `the oracle read ${here.size} initdb objects here and ${there.size} in template1, where both hold thousands`);
    for (const [k, l] of here) {
        const t = there.get(k);
        if (t === undefined || !same([l[3], l[4]], [t[3], t[4]])) {
            rule('initdb', `initdb object ${l[0]} ${l[5] ?? k}`, false, `${l[0]} ${l[5] ?? k}, made by initdb, has owner ${l[3]} and privileges ${show(l[4])}, `
                + `where template1, which CREATE DATABASE copied, has ${t ? `${t[3]} and ${show(t[4])}` : 'no such object'}`);
        }
    }
    for (const [k, t] of there) if (!here.has(k)) rule('initdb', `initdb object ${t[0]} ${t[5] ?? k}`, false, `${t[0]} ${t[5] ?? k}, made by initdb, is in template1 and gone here`);
    for (const p of db.init_privs) rule('init-privs', `object ${p.object}`, false, `${p.object} holds ${show(p.acl)}, where pg_init_privs recorded ${show(p.recorded)}`);

    // The initdb comparison reads a list of catalogs: every catalog with an owner or a privilege column must be on it, or shared.
    const withOwnerOrAcl = Object.entries(structure.columns).filter(([, cols]) => cols.some(([, type]) => type === 'aclitem[]'))
        .map(([c]) => c).concat(structure.references.filter(([, col, target]) => target === 'pg_authid' && /owner$|^datdba$|^defaclrole$/.test(col)).map(([c]) => c));
    for (const c of new Set(withOwnerOrAcl)) {
        if (!INITDB_CATALOGS.includes(c) && !SHARED_CATALOGS.includes(c) && !['pg_init_privs'].includes(c)) {
            findings.push({ unit: unit.id, kind: 'closure', object: c, property: 'initdb', message: `the catalog ${c} has an owner or privileges, and the initdb comparison does not read it` });
        }
    }
}

const sorted = (o: Record<string, boolean> | undefined) => Object.fromEntries(Object.entries(o ?? {}).sort());

// ---------------------------------------------------------------------------------------- the audit

/** The mark an oid outside the unit carries until it is named: {{<catalog> <oid>}}. */
const MARK = /\{\{(pg_[a-z_]+) ([0-9]+)\}\}/g;

/**
 * Names the oids the findings print, in one more query, only when there is one: an oid is not the
 * same in another database, so a finding that printed it would differ from one pass to the next.
 */
function name(psql: Psql, dbname: string, findings: Finding[]): void {
    const pairs = new Map<string, [string, string]>();
    for (const f of findings) for (const m of `${f.object}\n${f.message}`.matchAll(MARK)) pairs.set(`${m[1]} ${m[2]}`, [m[1], m[2]]);
    if (pairs.size === 0) return;
    const query = `${OWN_PATH}\nSELECT 'oracle-names' || chr(9) || chr(9) || coalesce(jsonb_object_agg(p ->> 0 || ' ' || (p ->> 1), `
        + `(pg_identify_object((p ->> 0)::regclass, (p ->> 1)::oid, 0)).identity), '{}')::text FROM jsonb_array_elements(${dollar(JSON.stringify([...pairs.values()]), 'j')}::jsonb) p;`;
    const r = psql(dbname, ['-v', 'ON_ERROR_STOP=1', '-t', '-A', '-f', '-'], query);
    const names = readOutput(r.out, [['names', '']]).values.get('names\t') as Record<string, string | null> | undefined;
    const named = (text: string) => text.replace(MARK, (whole, catalog: string, oid: string) => names?.[`${catalog} ${oid}`] ?? `${catalog} ${oid}`);
    for (const f of findings) {
        f.object = named(f.object);
        f.message = named(f.message);
    }
}

export type Audit = {
    findings: Finding[]; compared: number; statements: number; tables: number; ms: number; settings: Record<string, string>;
    /** What initdb made here, read with the grants policy: absent for units without one. */
    initdb?: InitdbInventory;
};

/**
 * Audits the units in the database `dbname`, in one psql call (two with the real schema: template1 is
 * read for what initdb made). Never throws for what it finds: a failure of its own SQL, of psql or
 * of its output is a finding like any other.
 */
export function audit(psql: Psql, dbname: string, units: readonly Unit[], sql = oracleSql()): Audit {
    const start = performance.now();
    const findings: Finding[] = [];
    const counted: { compared: number; initdb?: InitdbInventory } = { compared: 0 };
    const oracle = (object: string, message: string) => findings.push({ unit: '(oracle)', kind: 'oracle', object, property: 'run', message });
    let settings: Record<string, string> = {};
    try {
        const plans = units.map(plan);
        let template: unknown = [];
        if (units.some((u) => u.policy)) {
            const t = psql('template1', ['-v', 'ON_ERROR_STOP=1', '-t', '-A', '-f', '-'], `${OWN_PATH}\n${sql.initdb}`);
            const read = readOutput(t.out, [['initdb', '']]);
            if (t.code !== 0) oracle('template1', `the oracle's query of template1 failed: ${t.out.trim()}`);
            for (const f of read.failures) oracle('template1', f);
            template = read.values.get('initdb\t');
        }
        const r = psql(dbname, ['-v', 'ON_ERROR_STOP=1', '-t', '-A', '-f', '-'], script(plans, sql));
        if (r.code !== 0) {
            const said = r.out.trim().split('\n').filter((l) => !l.startsWith('oracle-'));
            const error = said.findIndex((l) => l.includes('ERROR:'));
            const shown = (error < 0 ? said.slice(-6) : said.slice(error, error + 6)).join(' / ').replace(/\bpg_temp_[0-9]+\./g, 'pg_temp.');
            oracle(dbname, `the oracle's own SQL failed, so nothing was compared: ${shown}`);
            return { findings, compared: 0, statements: 0, tables: 0, ms: performance.now() - start, settings };
        }
        const expected: Array<[string, string]> = [['structure', '']];
        if (units.some((u) => u.policy)) expected.push(['initdb', '']);
        for (const u of units) {
            for (const tag of ['installed', 'run', 'replica', 'values']) expected.push([tag, u.id]);
            if (u.mutations?.length) expected.push(['mutations', u.id]);
            if (u.policy) expected.push(['database', u.id], ['extensions', u.id]);
            if (u.functions.length) expected.push(['functions-run', u.id], ['functions', u.id]);
            for (const set of u.mutationSets ?? []) expected.push(['mutations', `${u.id}#${set.id}`], ['installed', `${u.id}#${set.id}`], ['values', `${u.id}#${set.id}`]);
        }
        const { values, failures } = readOutput(r.out, expected);
        for (const f of failures) oracle(dbname, f);
        if (failures.length) return { findings, compared: 0, statements: 0, tables: 0, ms: performance.now() - start, settings };
        const structure = values.get('structure\t') as Structure;
        settings = structure.settings;
        for (const p of plans) {
            const u = p.unit;
            const get = (tag: string, id = u.id) => values.get(`${tag}\t${id}`);
            const mutationFailures = (id: string) => {
                for (const f of (get('mutations', id) ?? []) as Array<{ i: number; state: string; message: string }>) {
                    findings.push({ unit: id, kind: 'oracle', object: id, property: 'mutation', message: `the mutation ${f.i} did not apply: ${f.state} ${f.message}` });
                }
            };
            if (u.mutations?.length) mutationFailures(u.id);
            compareUnit(u, p, get('installed') as Described, get('replica') as Described, get('run'), get('values'), structure, findings, counted);
            if (u.functions.length) compareFunctions(u, get('functions-run'), get('functions'), structure, findings, counted);
            if (u.policy) comparePolicy(u, u.policy, get('database') as DatabaseView, { here: values.get('initdb\t'), template }, get('extensions'), structure, findings, counted);
            for (const set of u.mutationSets ?? []) {
                const id = `${u.id}#${set.id}`;
                mutationFailures(id);
                // The refusals and the replica's failures are the intact unit's, reported there.
                compareUnit({ ...u, id }, p, get('installed', id) as Described, get('replica') as Described, get('run'), get('values', id), structure, findings, counted, false);
            }
        }
        name(psql, dbname, findings);
        return {
            findings, compared: counted.compared, statements: plans.reduce((n, p) => n + p.steps.length, 0),
            tables: units.reduce((n, u) => n + u.tables.length, 0), ms: performance.now() - start, settings, initdb: counted.initdb,
        };
    } catch (error) {
        oracle(dbname, `the oracle failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        return { findings, compared: counted.compared, statements: 0, tables: 0, ms: performance.now() - start, settings };
    }
}
