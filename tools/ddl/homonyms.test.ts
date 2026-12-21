// What the schema's expressions bind when functions and operators of their names, of the exact types they are called with, are made
// before the install in the schemas a session's path can name: extensions, pgvector's, which the database's path names, and public.
// @lesson -- a CHECK, an index's key or predicate and a default bind the functions and operators they call when they are made, by the
// path of the session that makes them, and keep them by oid: of two of one name Postgres chooses the one of the exact types wherever the
// path puts pg_catalog, and pg_get_constraintdef under that path prints the call as a clean one. Two holds close it, each tested here
// alone: the emitter writes every call of the catalog's functions qualified by pg_catalog (CATALOG_FUNCTIONS), which no form of an
// operator can be, and the DDL's session makes everything under the catalog's path alone. The homonyms are derived from the trees the
// catalog keeps of the delivered DDL, as a list fixed by hand makes none of a call it does not name, and counted by pg_depend, which records a
// dependency on any function or operator initdb did not make. Here and not in gate 13, whose inventory reports any object it did not make.
// Needs a server, as the repository suites, and psql (GENESYSBRAIN_PSQL), as gate 13.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { createScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { CATALOG_FUNCTIONS, qualified } from '../../services/core/src/schema/emit.ts';
import { makePsql } from '../db/check.ts';
import { DDL, REPO } from './emit.ts';

const psql = makePsql();

/** A node of an expression tree as the catalog keeps it (pg_node_tree): its type, and its fields by name. */
type TreeNode = { readonly type: string; readonly fields: ReadonlyMap<string, Tree> };
type Tree = TreeNode | Tree[] | string | undefined;
const isNode = (t: Tree): t is TreeNode => typeof t === 'object' && !Array.isArray(t);

/**
 * A tree's text read back as Postgres's own reader reads it (read.c): {TYPE :field value ...} a node, ( ... )
 * a list, a datum its length then its bytes in [ ... ], which no signature needs, anything else an atom, in
 * which a backslash takes the character after it.
 */
function parseTree(text: string): Tree {
    const tokens: string[] = text.match(/[(){}]|(?:[^\s(){}\\]|\\.)+/g) ?? [];
    let at = 0;
    const read = (): Tree => {
        const token = tokens[at++];
        if (token === '{') {
            const type = tokens[at++];
            const fields = new Map<string, Tree>();
            while (tokens[at] !== '}') {
                const field = tokens[at++];
                assert.match(field, /^:\w+$/, `a field of ${type}`);
                fields.set(field.slice(1), tokens[at] === '}' || tokens[at].startsWith(':') ? undefined : read());
            }
            at++;
            return { type, fields };
        }
        if (token === '(') {
            const items: Tree[] = [];
            while (tokens[at] !== ')') items.push(read());
            at++;
            return items;
        }
        if (/^\d+$/.test(token) && tokens[at] === '[') at = tokens.indexOf(']', at) + 1;
        return token;
    };
    const tree = read();
    assert.equal(at, tokens.length, 'a tree read whole');
    return tree;
}

/** Every node of a tree, its own first. */
function* nodesOf(t: Tree): Generator<TreeNode> {
    if (Array.isArray(t)) for (const item of t) yield* nodesOf(item);
    else if (isNode(t)) {
        yield t;
        for (const value of t.fields.values()) yield* nodesOf(value);
    }
}

/** The field holding the type of an expression of each kind that has one; the boolean kinds after them. */
const TYPE_FIELD: ReadonlyMap<string, string> = new Map([
    ['VAR', 'vartype'], ['CONST', 'consttype'], ['PARAM', 'paramtype'], ['FUNCEXPR', 'funcresulttype'], ['OPEXPR', 'opresulttype'],
    ['NULLIFEXPR', 'opresulttype'], ['RELABELTYPE', 'resulttype'], ['COERCEVIAIO', 'resulttype'], ['ARRAYCOERCEEXPR', 'resulttype'],
    ['COERCETODOMAIN', 'resulttype'], ['CASEEXPR', 'casetype'], ['COALESCEEXPR', 'coalescetype'], ['MINMAXEXPR', 'minmaxtype'],
    ['ARRAYEXPR', 'array_typeid'], ['ROW', 'row_typeid'], ['SUBSCRIPTINGREF', 'refrestype'], ['SQLVALUEFUNCTION', 'type'], ['CASETESTEXPR', 'typeId'],
]);
const BOOLEAN_KINDS: ReadonlySet<string> = new Set(['DISTINCTEXPR', 'SCALARARRAYOPEXPR', 'BOOLEXPR', 'NULLTEST', 'BOOLEANTEST']);

/** An argument as it is written: past each coercion the resolver added to it, of format 2, COERCE_IMPLICIT_CAST. */
function written(t: Tree): TreeNode {
    assert.ok(isNode(t), 'an argument is a node');
    const f = t.fields;
    if ((t.type === 'RELABELTYPE' && f.get('relabelformat') === '2') || ((t.type === 'COERCEVIAIO' || t.type === 'ARRAYCOERCEEXPR') && f.get('coerceformat') === '2')) {
        return written(f.get('arg'));
    }
    if (t.type === 'FUNCEXPR' && f.get('funcformat') === '2') return written((f.get('args') as Tree[])[0]);
    return t;
}

/** The oid of an expression's type. */
function typeOf(n: TreeNode): string {
    if (BOOLEAN_KINDS.has(n.type)) return '16';
    const arg = n.fields.get('arg');
    if (n.type === 'COLLATEEXPR' && isNode(arg)) return typeOf(arg);
    const type = n.fields.get(TYPE_FIELD.get(n.type) ?? '');
    assert.ok(typeof type === 'string' && /^\d+$/.test(type), `the type of an argument of a kind this reader does not know: ${n.type}`);
    return type;
}

type Operator = readonly [name: string, left: string | undefined, right: string, returns: string];
type Signatures = { readonly functions: ReadonlyMap<string, string>; readonly operators: readonly Operator[]; readonly trees: number };

/** core's expression trees: its CHECKs, its indexes' keys and predicates, its defaults. */
const TREES = `SELECT coalesce(json_agg(tree), '[]')::text FROM (
    SELECT c.conbin::text AS tree FROM pg_catalog.pg_constraint c WHERE c.connamespace = 'core'::pg_catalog.regnamespace AND c.conbin IS NOT NULL
    UNION ALL SELECT pg_catalog.unnest(ARRAY[x.indexprs::text, x.indpred::text]) FROM pg_catalog.pg_index x
      JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid WHERE i.relnamespace = 'core'::pg_catalog.regnamespace
    UNION ALL SELECT d.adbin::text FROM pg_catalog.pg_attrdef d JOIN pg_catalog.pg_class r ON r.oid = d.adrelid
     WHERE r.relnamespace = 'core'::pg_catalog.regnamespace) trees WHERE tree IS NOT NULL`;

/**
 * What the delivered DDL's expressions call through the path, by their arguments' written types: a FUNCEXPR of funcformat 0 (1 and 2 are casts,
 * which pg_cast finds, 3 SQL's own form, pg_catalog's by name), and an operator, IS DISTINCT FROM's and NULLIF's an = on their two arguments,
 * = ANY (b)'s an = taking b's element; less pgvector's members and core's functions, called qualified. Sorted: the same DDL, the same statements.
 */
async function derive(): Promise<Signatures> {
    const s = await createScratchDatabase();
    try {
        const read = (statement: string): unknown => {
            const r = psql(s.name, ['-Atq', '-v', 'ON_ERROR_STOP=1', '-c', 'SET search_path = pg_catalog, pg_temp', '-c', statement]);
            assert.equal(r.code, 0, r.out);
            return JSON.parse(r.out);
        };
        const trees = read(TREES) as string[];
        const calls: Array<{ node: TreeNode; args: TreeNode[] }> = [];
        for (const tree of trees) {
            for (const node of nodesOf(parseTree(tree))) {
                assert.notEqual(node.type, 'ROWCOMPAREEXPR', 'a row comparison, whose operators this reader makes no homonym of');
                const call = node.type === 'FUNCEXPR' ? node.fields.get('funcformat') === '0'
                    : ['OPEXPR', 'DISTINCTEXPR', 'NULLIFEXPR', 'SCALARARRAYOPEXPR'].includes(node.type);
                // Postgres writes an empty list as <>: a call of no argument's.
                const args = node.fields.get('args');
                if (call) calls.push({ node, args: (Array.isArray(args) ? args : []).map(written) });
            }
        }
        const oids = (pick: (c: (typeof calls)[number]) => Array<Tree>) => `'{${[...new Set(calls.flatMap(pick))].join(',')}}'::pg_catalog.oid[]`;
        const callee = `json_build_object('schema', n.nspname, 'name', o.name, 'member', EXISTS (SELECT 1 FROM pg_catalog.pg_depend e WHERE e.classid = o.class
            AND e.objid = o.oid AND e.deptype = 'e'))`;
        const catalog = read(`SELECT json_build_object(
            'callees', (SELECT json_object_agg(o.kind || o.oid, ${callee}) FROM (
                SELECT 'f' AS kind, 'pg_catalog.pg_proc'::pg_catalog.regclass AS class, p.oid, p.proname::text AS name, p.pronamespace AS nsp
                  FROM pg_catalog.pg_proc p WHERE p.oid = ANY (${oids((c) => (c.node.type === 'FUNCEXPR' ? [c.node.fields.get('funcid')] : []))})
                UNION ALL SELECT 'o', 'pg_catalog.pg_operator'::pg_catalog.regclass, p.oid, p.oprname::text, p.oprnamespace
                  FROM pg_catalog.pg_operator p WHERE p.oid = ANY (${oids((c) => (c.node.type === 'FUNCEXPR' ? [] : [c.node.fields.get('opno')]))})
                ) o JOIN pg_catalog.pg_namespace n ON n.oid = o.nsp),
            'types', (SELECT json_object_agg(t.oid, json_build_object('name', pg_catalog.format_type(t.oid, NULL),
                                                                    'element', pg_catalog.format_type(NULLIF(t.typelem, 0), NULL)))
                        FROM pg_catalog.pg_type t WHERE t.oid = ANY (${oids((c) => [...c.args.map(typeOf), typeOf(c.node)])})))::text`) as {
            callees: Record<string, { schema: string; name: string; member: boolean }>; types: Record<string, { name: string; element: string | null }>;
        };
        const name = (oid: string) => catalog.types[oid].name;
        const functions = new Map<string, string>();
        const operators = new Map<string, Operator>();
        for (const { node, args } of calls) {
            const f = node.fields;
            const callee = catalog.callees[node.type === 'FUNCEXPR' ? `f${f.get('funcid')}` : `o${f.get('opno')}`];
            if (callee.member || callee.schema === 'core') continue;
            const types = args.map((a) => name(typeOf(a)));
            assert.ok(!types.includes('unknown'), `${callee.name}(${types.join(', ')}): a literal no type was chosen for, which no function can take`);
            if (node.type === 'FUNCEXPR') {
                if (f.get('funcvariadic') === 'true') types.push(`VARIADIC ${types.pop()}`);
                functions.set(`${callee.name}(${types.join(', ')})`, name(typeOf(node)));
                continue;
            }
            const right = node.type === 'SCALARARRAYOPEXPR' ? catalog.types[typeOf(args[1])].element : types.at(-1);
            assert.ok(right, `${callee.name}: the element of ${types.at(-1)}`);
            const left = types.length === 2 ? types[0] : undefined;
            operators.set(`${callee.name}(${left}, ${right})`, [callee.name, left, right, node.type === 'OPEXPR' ? name(typeOf(node)) : 'boolean']);
        }
        const sorted = <T>(m: Map<string, T>) => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return { functions: new Map(sorted(functions)), operators: sorted(operators).map(([, o]) => o), trees: trees.length };
    } finally {
        await s.drop();
    }
}

/** The signatures of the delivered DDL's calls, derived once for every test here. */
let derived: Signatures;
before(async () => { derived = await derive(); });

/**
 * The pair that reads a literal on its right as the jsonb on its left: chosen for strategies->'text', it
 * fails the install. Listed, as no tree names it: the tree holds that literal as the text the catalog's
 * own ->(jsonb, text) took it for.
 */
const JSONB_PAIR: readonly Operator[] = [['->', 'jsonb', 'jsonb', 'jsonb'], ['->>', 'jsonb', 'jsonb', 'text']];

/** The statements that make the homonyms in a schema: a function of each derived signature, and an operator of each, with the given ones. */
function homonymsIn(schema: string, extra: readonly Operator[]): string[] {
    return [
        `CREATE SCHEMA IF NOT EXISTS ${schema}`,
        ...[...derived.functions].map(([signature, returns]) => `CREATE FUNCTION ${schema}.${signature} RETURNS ${returns} LANGUAGE sql IMMUTABLE AS $h$SELECT NULL::${returns}$h$`),
        ...[...derived.operators, ...extra].flatMap(([name, left, right, returns], i) => [
            `CREATE FUNCTION ${schema}.homonym_operator_${i}(${[left, right].filter((t) => t !== undefined).join(', ')}) RETURNS ${returns} LANGUAGE sql IMMUTABLE AS $h$SELECT NULL::${returns}$h$`,
            `CREATE OPERATOR ${schema}.${name} (${left === undefined ? '' : `LEFTARG = ${left}, `}RIGHTARG = ${right}, FUNCTION = ${schema}.homonym_operator_${i})`,
        ]),
    ];
}

/**
 * Every constraint, index and default of core bound to a function or an operator of extensions or of
 * public that is no member of an extension -- pgvector's own cast is one, in the two vector indexes --,
 * by what binds it: `<schema>.<name>(<types>)` and how many objects of each kind it holds.
 */
const BOUND = `SELECT coalesce(json_object_agg(homonym, counts), '{}')::text FROM (
    SELECT homonym, json_build_object('constraints', count(*) FILTER (WHERE kind = 'c'), 'indexes', count(*) FILTER (WHERE kind = 'i'),
                                      'defaults', count(*) FILTER (WHERE kind = 'd')) AS counts
      FROM (SELECT CASE d.classid WHEN 'pg_catalog.pg_constraint'::pg_catalog.regclass THEN 'c'
                                  WHEN 'pg_catalog.pg_class'::pg_catalog.regclass THEN 'i' ELSE 'd' END AS kind,
                   CASE d.refclassid WHEN 'pg_catalog.pg_proc'::pg_catalog.regclass
                        THEN (SELECT p.pronamespace::pg_catalog.regnamespace::text || '.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')'
                                FROM pg_catalog.pg_proc p WHERE p.oid = d.refobjid)
                        ELSE (SELECT o.oprnamespace::pg_catalog.regnamespace::text || '.' || o.oprname || '(' || pg_catalog.format_type(o.oprleft, NULL)
                                     || ', ' || pg_catalog.format_type(o.oprright, NULL) || ')' FROM pg_catalog.pg_operator o WHERE o.oid = d.refobjid) END AS homonym
              FROM pg_catalog.pg_depend d
             WHERE d.refclassid IN ('pg_catalog.pg_proc'::pg_catalog.regclass, 'pg_catalog.pg_operator'::pg_catalog.regclass)
               AND (d.classid = 'pg_catalog.pg_constraint'::pg_catalog.regclass
                    AND d.objid IN (SELECT c.oid FROM pg_catalog.pg_constraint c WHERE c.connamespace = 'core'::pg_catalog.regnamespace)
                 OR d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
                    AND d.objid IN (SELECT i.oid FROM pg_catalog.pg_class i WHERE i.relkind = 'i' AND i.relnamespace = 'core'::pg_catalog.regnamespace)
                 OR d.classid = 'pg_catalog.pg_attrdef'::pg_catalog.regclass
                    AND d.objid IN (SELECT a.oid FROM pg_catalog.pg_attrdef a JOIN pg_catalog.pg_class r ON r.oid = a.adrelid
                                     WHERE r.relnamespace = 'core'::pg_catalog.regnamespace))
               AND d.refobjid NOT IN (SELECT e.objid FROM pg_catalog.pg_depend e WHERE e.deptype = 'e')
               AND (SELECT n.nspname FROM pg_catalog.pg_namespace n
                     WHERE n.oid = CASE d.refclassid WHEN 'pg_catalog.pg_proc'::pg_catalog.regclass
                                        THEN (SELECT p.pronamespace FROM pg_catalog.pg_proc p WHERE p.oid = d.refobjid)
                                        ELSE (SELECT o.oprnamespace FROM pg_catalog.pg_operator o WHERE o.oid = d.refobjid) END) IN ('extensions', 'public')
           ) bound
     GROUP BY homonym) by_homonym`;

type Counts = { constraints: number; indexes: number; defaults: number };
type Installed = { code: number; out: string; bound: Record<string, Counts>; checks: number };

/** The given DDL installed as psql runs a file, in a database of its own, after the homonyms made in extensions and in public. */
async function install(ddl: string, extra: readonly Operator[] = []): Promise<Installed> {
    const s = await createScratchDatabase({ install: false });
    try {
        const made = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], `${[...homonymsIn('extensions', extra), ...homonymsIn('public', extra)].join(';\n')};\n`);
        assert.equal(made.code, 0, made.out);
        const installed = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], ddl);
        // Read in a session whose own names resolve in the catalog alone: the homonyms are on the database's path.
        const read = (statement: string) => psql(s.name, ['-Atq', '-v', 'ON_ERROR_STOP=1', '-c', 'SET search_path = pg_catalog, pg_temp', '-c', statement]);
        const bound = read(BOUND);
        assert.equal(bound.code, 0, bound.out);
        const checks = read("SELECT count(*) FROM pg_catalog.pg_constraint WHERE contype = 'c' AND connamespace = 'core'::pg_catalog.regnamespace");
        assert.equal(checks.code, 0, checks.out);
        return { code: installed.code, out: installed.out, bound: JSON.parse(bound.out) as Record<string, Counts>, checks: Number(checks.out.trim()) };
    } finally {
        await s.drop();
    }
}

/** Where the DDL's statements that make the schema's objects start: its first table. */
function firstTable(ddl: string): number {
    const at = ddl.indexOf('\nCREATE TABLE ');
    assert.ok(at > 0, 'the DDL creates a table');
    return at;
}

/** The delivered DDL with every call it qualifies by pg_catalog written unqualified. */
function unqualified(ddl: string): string {
    const at = firstTable(ddl);
    const calls = new RegExp(`pg_catalog\\.(${[...CATALOG_FUNCTIONS].join('|')})\\(`, 'g');
    const after = ddl.slice(at).replace(calls, '$1(');
    assert.notEqual(after, ddl.slice(at), 'a qualification taken out');
    return ddl.slice(0, at) + after;
}

/** The path the DDL's session makes the schema's objects under: the catalog's alone. */
const OWN_PATH = 'pg_catalog, pg_temp';

/** The delivered DDL with its session taking the database's path for what it makes. */
function widened(ddl: string): string {
    const at = firstTable(ddl);
    const set = `\nSET search_path TO ${OWN_PATH};`;
    const own = ddl.lastIndexOf(set, at);
    assert.ok(own > 0, 'the DDL sets its own path before its first table');
    return `${ddl.slice(0, own)}\nSET search_path TO pg_catalog, extensions, pg_temp;${ddl.slice(own + set.length)}`;
}

const delivered = () => readFileSync(join(REPO, DDL), 'utf8');
const bound = (i: Installed, kind: 'function' | 'operator') => Object.keys(i.bound).filter((h) => (kind === 'operator') === /^[a-z_]+\.[^a-z_(]/.test(h)).sort();

test('the delivered DDL, made beside functions and operators of the catalog\'s names and of exact types in extensions and in public, binds none of them, and installs beside the pair that reads a literal as jsonb', async () => {
    const i = await install(delivered(), JSONB_PAIR);
    assert.equal(i.code, 0, i.out);
    assert.ok(derived.trees > 200 && derived.functions.size > 10 && derived.operators.length > 10,
        `homonyms derived from ${derived.trees} trees: ${derived.functions.size} functions, ${derived.operators.length} operators`);
    assert.ok(i.checks > 200, `the DDL made ${i.checks} CHECKs of core`);
    assert.deepEqual(i.bound, {}, 'nothing of core is bound to a homonym');
});

test('each hold closes what it closes, beside the same homonyms in the same run: the calls qualified hold the functions alone, the catalog\'s path the functions and the operators, and neither binds both', async () => {
    const ddl = delivered();
    const [qualifiedOnly, pathOnly, neither, jsonb] = await Promise.all([
        install(widened(ddl)), install(unqualified(ddl)), install(widened(unqualified(ddl))), install(widened(ddl), JSONB_PAIR),
    ]);
    for (const i of [qualifiedOnly, pathOnly, neither]) assert.equal(i.code, 0, i.out);
    // The calls qualified, under the path the session took before: the functions are the catalog's, the operators not.
    assert.deepEqual(bound(qualifiedOnly, 'function'), [], 'a function bound though every call is qualified');
    for (const op of ['extensions.<@(text[], text[])', 'extensions.<@(integer, int4range)']) {
        assert.ok((qualifiedOnly.bound[op]?.constraints ?? 0) > 0, `${op} binds a CHECK of core under the database's path: ${JSON.stringify(qualifiedOnly.bound)}`);
    }
    // The catalog's path, with the calls unqualified: nothing.
    assert.deepEqual(pathOnly.bound, {}, 'the catalog\'s path alone binds nothing outside the catalog');
    // Neither: the functions too, the list rule's among them, and none in public, which no path here names.
    for (const fn of ['extensions.cardinality(text[])', 'extensions.array_ndims(text[])', 'extensions.array_lower(text[], integer)', 'extensions.num_nulls(text[])']) {
        assert.ok((neither.bound[fn]?.constraints ?? 0) > 0, `${fn} binds a CHECK of core: ${JSON.stringify(neither.bound)}`);
    }
    assert.ok(bound(neither, 'operator').length > 0, 'and the operators');
    assert.ok(!Object.keys(neither.bound).some((h) => h.startsWith('public.')), 'none in public');
    // And the jsonb pair under the database's path: chosen for strategies->'text', which it reads as jsonb, it fails the install.
    assert.notEqual(jsonb.code, 0, 'the install fails beside the jsonb pair, under the database\'s path');
    assert.match(jsonb.out, /invalid input syntax for type json/);
});

test("a call of substring() whose arguments hold the FROM of IS DISTINCT FROM: the emitter refuses it, and a CHECK written with it binds the catalog's function under the DDL's path, the homonym under a path naming extensions first", async () => {
    const call = "substring('abcd', CASE WHEN 1 IS DISTINCT FROM 2 THEN 1 ELSE 2 END, 2)";
    assert.ok('why' in qualified(call), `the emitter writes ${JSON.stringify(qualified(call))}`);
    const s = await createScratchDatabase({ install: false });
    try {
        const made = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-c', 'CREATE SCHEMA extensions',
            '-c', "CREATE FUNCTION extensions.substring(text, integer, integer) RETURNS text LANGUAGE sql IMMUTABLE AS $h$SELECT 'hijacked'::text$h$"]);
        assert.equal(made.code, 0, made.out);
        // The function the CHECK's tree calls, by schema and name, and the tree's funcformat: 0 is a call, 3 the form.
        const boundUnder = (path: string): string[] => {
            const r = psql(s.name, ['-Atq', '-v', 'ON_ERROR_STOP=1', '-c', `SET search_path TO ${path}`, '-c', `CREATE TEMP TABLE probe (a text, CONSTRAINT probe_ck CHECK (${call} = 'ab'))`,
                '-c', 'SET search_path = pg_catalog, pg_temp', '-c', "SELECT k.conbin FROM pg_catalog.pg_constraint k WHERE k.conname = 'probe_ck'"]);
            assert.equal(r.code, 0, r.out);
            return [...nodesOf(parseTree(r.out.trim()))].filter((n) => n.type === 'FUNCEXPR').map((n) => {
                const named = psql(s.name, ['-Atq', '-c', `SELECT p.pronamespace::pg_catalog.regnamespace::text || '.' || p.proname FROM pg_catalog.pg_proc p WHERE p.oid = ${String(n.fields.get('funcid'))}`]);
                return `${named.out.trim()}:${String(n.fields.get('funcformat'))}`;
            });
        };
        assert.deepEqual(boundUnder(OWN_PATH), ['pg_catalog.substring:0'], 'the DDL\'s path binds the catalog\'s substring()');
        assert.deepEqual(boundUnder('extensions, pg_catalog, pg_temp'), ['extensions.substring:0'], 'the control: a path naming extensions first binds the homonym');
    } finally {
        await s.drop();
    }
});

test('every name the emitter qualifies by pg_catalog is a function of pg_catalog, on this server', async () => {
    const s = await createScratchDatabase({ install: false });
    try {
        const names = [...CATALOG_FUNCTIONS, 'probe_function'];
        const r = psql(s.name, ['-Atq', '-v', 'ON_ERROR_STOP=1', '-c', 'SET search_path = pg_catalog, pg_temp', '-c', `SELECT coalesce(string_agg(name, ',' ORDER BY name), '') FROM unnest(ARRAY[${names.map((n) => `'${n}'`).join(', ')}]) AS name
            WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'pg_catalog'::pg_catalog.regnamespace AND p.proname = name)`]);
        assert.equal(r.code, 0, r.out);
        assert.equal(r.out.trim(), 'probe_function', 'none is missing from the catalog but the control, a name of none of its functions');
    } finally {
        await s.drop();
    }
});
