// The DDL and the grants, emitted from this directory's tables: the schema is the source, and services/core/db/ddl.sql and grants.sql
// are what this module renders of it. It introspects the Drizzle tables rather than render a second description of them, and writes a
// declaration only in a form that holds what it says: gate 15 compares the committed DDL with this output, so what this module cannot
// write as declared it refuses, by table and name, rather than write approximately -- an expression walked piece by piece (`written`,
// `unbalanced`, `qualified`), a value default through its column's encoder (`defaultOf`), whatever else unrendered (`unrendered`,
// `unrenderedObjects`); tools/ddl/check.test.ts and render.test.ts hold its refusals, installed.test.ts what its rendering installs.
// Three inputs are not tables, and the caller hands them over: services/core/db/deferred-foreign-keys.json, deferred-triggers.json, and
// the SQL functions tools/ddl/emit.ts lists. Pure: loading it reads and writes nothing; `./tools/emit-ddl` writes the two
// files, `./tools/check-ddl` (gate 15) checks them.

import {
    Column, getTableUniqueName, is, isSQLWrapper, isTable, Name, Param, Placeholder, SQL, StringChunk, Subquery, View,
} from 'drizzle-orm';
import {
    CheckBuilder, ForeignKeyBuilder, getTableConfig, IndexBuilder, IndexedColumn, isPgEnum, isPgSequence, PgEnumColumn,
    PgArray, PgColumn, PgEnumObjectColumn, PgMaterializedView, PgPolicy, PgRole, PgSchema, PgTable, PgView, PrimaryKeyBuilder,
    UniqueConstraintBuilder,
} from 'drizzle-orm/pg-core';
import { PGVECTOR_SCHEMA, sampledColumn } from './columns.ts';
import * as schema from './index.ts';

/** A foreign key Drizzle cannot declare, checked at COMMIT: created DEFERRABLE INITIALLY DEFERRED, after every table and index. */
export type DeferredForeignKey = {
    table: string;
    name: string;
    columns: string[];
    ref_table: string;
    ref_columns: string[];
    on_delete: string;
    note: string;
};

/**
 * A constraint trigger of services/core/db/deferred-triggers.json, which Drizzle cannot declare: created DEFERRABLE INITIALLY DEFERRED,
 * AFTER the row's `event`, FOR EACH ROW WHEN `when`, executing `function` of the table's schema -- one of the SQL functions handed over --,
 * after every table, index and key. What it holds is a row against another table's row at the commit, which no key and no CHECK can.
 */
export type DeferredTrigger = {
    table: string;
    name: string;
    event: 'insert' | 'update' | 'delete';
    when: string;
    function: string;
    note: string;
};

/** A table as this module reads it: Drizzle's configuration of it, and where the DDL creates it. */
export type Table = { cfg: ReturnType<typeof getTableConfig>; name: string; schema: string };

/** A column of a table, as Drizzle's configuration of the table holds it. */
type ColumnOf = Table['cfg']['columns'][number];

/** Where Drizzle keeps a table's own declarations, under keys of the global symbol registry it reads them by. */
const EXTRA_CONFIG_BUILDER = Symbol.for('drizzle:ExtraConfigBuilder');
const EXTRA_CONFIG_COLUMNS = Symbol.for('drizzle:ExtraConfigColumns');

/**
 * Drizzle's serial columns. Postgres creates the sequence behind each one, owned by whoever runs the
 * DDL, and the grants give the service's role its tables and not its sequences, so the role's first
 * insert would fail on the sequence.
 */
const SERIAL_TYPES = ['PgSerial', 'PgSmallSerial', 'PgBigSerial53', 'PgBigSerial64'];

/**
 * A default given as a string that spells an SQL literal -- quoted, with an E prefix or not and any casts after it, or a CAST -- which
 * its author meant as SQL: as a value it is quoted again, as the driver would quote it, and the column stores the quotes and the cast as
 * text. So too one wrapped in double quotes, but in a JSON column, whose encoder writes `"x"` as the JSON string of its three characters.
 */
const SQL_LITERAL = /^\s*(?:[Ee]?'.*'(?:\s*::.*)?|CAST\s*\(.*\))\s*$/is;
const JSON_TYPES = ['PgJson', 'PgJsonb'];

/** The column types a default given as a value is written for: Postgres reads the DDL's literal once, when it creates the table, and the
 * driver's parameter at each insert, so the two store the same only where the type reads a text alike at any time and under any setting:
 * no date's or time's input, whose 'now' would be the table's creation for every row, nor a type nobody compared. installed.test.ts
 * compares each type with Drizzle's writer; on any other, render.test.ts refuses a value default: sql`` says what Postgres evaluates. */
export const VALUE_DEFAULT_TYPES: readonly string[] = [
    'PgText', 'PgVarchar', 'PgChar', 'PgUUID', 'PgBoolean', 'PgSmallInt', 'PgInteger', 'PgBigInt53', 'PgBigInt64',
    'PgNumeric', 'PgNumericNumber', 'PgNumericBigInt', 'PgReal', 'PgDoublePrecision', ...JSON_TYPES,
];

/** The ON DELETE actions the DDL writes. */
const DELETE_ACTIONS = ['cascade', 'restrict', 'set null', 'set default', 'no action'];

const q = (s: string) => `"${s}"`;

/** pgvector's schema, and the path the database gives every session: the catalog, that schema, and pg_temp last, which a path leaving
 * it out searches first for types, where a type any session may make would stand for halfvec or the catalog's; neither public nor
 * "$user", whose exact overload of a function, cardinality(text[]) say, would stand for the catalog's in a CHECK. OWN_PATH, the catalog's
 * alone, is the one the DDL makes its objects under, for a CHECK, an index and a default bind by it the operators no qualification
 * closes; every name of pgvector's a declaration writes names its schema (columns.ts, PGVECTOR_SCHEMA), as pg_dump names any outside it. */
const EXTENSIONS = PGVECTOR_SCHEMA;
const SEARCH_PATH = `pg_catalog, ${EXTENSIONS}, pg_temp`;
const OWN_PATH = 'pg_catalog, pg_temp';
/** pg_textsearch, which lives in pgvector's schema: the search's statement names its function and its operator with it (passageSearch.ts). */
export const TEXTSEARCH = 'pg_textsearch';

/** What the DDL holds for an expression or a default: its SQL, or why it cannot hold it as declared. */
type Written = { sql: string } | { why: string };

/** An expression of table t as the DDL writes it, or why the DDL cannot hold it as declared. Walked piece by piece: text as the module
 * wrote it, and a column of t by its quoted name, as Postgres prints it back, so that a literal holding the qualified name keeps it; none
 * in a default, which may read no column. Any other piece is refused, Drizzle writing in its place SQL the text does not hold: `$1` for
 * a value, nothing for an undefined one or for an escape JavaScript cannot read, names of its own for a list, a table, another table's
 * column or an identifier. The text is then held to its parentheses (`unbalanced`), and its calls qualified (`qualified`). */
function written(expression: unknown, t: Table, place: 'expression' | 'default'): Written {
    const own = new Set<unknown>(t.cfg.columns.map((c) => c.table));
    const text: string[] = [];
    const walk = (piece: unknown, inlined: boolean): string | undefined => {
        if (is(piece, StringChunk)) {
            if (piece.value.some((part) => part === undefined)) {
                return 'holds text that is undefined -- sql.raw() of nothing, or a segment with an escape JavaScript cannot read, '
                    + 'which the DDL would write as nothing';
            }
            if (piece.value.some((part) => typeof part !== 'string')) return 'holds text that is not a string, which the emitter does not write';
            text.push(piece.value.join(''));
            return undefined;
        }
        if (is(piece, SQL)) {
            const inline = inlined || (piece as unknown as { shouldInlineParams: boolean }).shouldInlineParams;
            for (const inner of piece.queryChunks) {
                const why = walk(inner, inline);
                if (why !== undefined) return why;
            }
            return undefined;
        }
        if (is(piece, Column) && own.has(piece.table)) {
            if (place === 'default') return `reads the column ${piece.name}, which a default cannot`;
            text.push(q(piece.name));
            return undefined;
        }
        return refused(piece, inlined);
    };
    const why = walk(expression, false) ?? unbalanced(text.join(''));
    return why === undefined ? qualified(text.join('')) : { why };
}

/** Whether Postgres reads the character as part of a name: a letter, a digit, _, $, or any character past ASCII. */
const inName = (c: string | undefined): boolean => c !== undefined && (/[A-Za-z0-9_$]/.test(c) || c.charCodeAt(0) >= 0x80);

/**
 * Where a literal or a quoted identifier whose text starts at `from` ends, past its closing quote, or -1
 * when the text ends first. A doubled quote is a quote of its text; where `backslash` holds, as in
 * E'...', a backslash takes the character after it too.
 */
function closedAt(text: string, from: number, quote: string, backslash: boolean): number {
    for (let i = from; i < text.length; i++) {
        if (backslash && text[i] === '\\') i++;
        else if (text[i] === quote && text[i + 1] === quote) i++;
        else if (text[i] === quote) return i + 1;
    }
    return -1;
}

/**
 * Whether a string goes on at the start of `text`: whitespace that breaks the line, -- comments among it, then a quote. Postgres reads what
 * follows as more of the same string, in its form: for E'...', with its backslashes. A comment runs to its line's end, so one at most stands
 * before the first line break: each character is read one way alone, in a time linear in the text.
 */
const GOES_ON = /^[ \t\f]*(?:--[^\n\r]*)?[\n\r](?:[ \t\n\r\f\v]|--[^\n\r]*[\n\r])*'/;

/** The delimiter of a dollar-quoted string that starts at `at`, $tag$ or $$, or undefined: a parameter's $1 opens none. */
function dollarAt(text: string, at: number): string | undefined {
    let end = at + 1;
    while (inName(text[end]) && text[end] !== '$' && (end > at + 1 || !/[0-9]/.test(text[end]))) end++;
    return text[end] === '$' ? text.slice(at, end + 1) : undefined;
}

/** Why the DDL cannot write an expression's text inside parentheses of its own, or undefined. A parenthesis the text closes and did not
 * open closes the DDL's, the rest read as more of the statement -- `lower(a)) WHERE (b IS NULL` as an index's key would make it partial;
 * one it opens and does not close takes the DDL's; and a literal, a quoted identifier or a comment it does not close, a -- comment that
 * reaches its end too, runs on into what the DDL writes after it. Parentheses are counted outside strings, E'...', U&'...', $tag$...$tag$,
 * quoted names and comments, nested ones too; an E'...' continued on another line, which no expression needs, is refused. */
function unbalanced(text: string): string | undefined {
    const unclosed = (what: string) => `holds ${what} it does not close, which would run on into what the DDL writes after it`;
    let depth = 0;
    let i = 0;
    while (i < text.length) {
        const c = text[i];
        if (c === '(') {
            depth++;
            i++;
        } else if (c === ')') {
            if (depth === 0) return 'closes a parenthesis it did not open, which would close the one the DDL writes around it and leave the rest outside';
            depth--;
            i++;
        } else if (c === "'" || c === '"') {
            i = closedAt(text, i + 1, c, false);
            if (i < 0) return unclosed(c === "'" ? 'a string' : 'a quoted identifier');
        } else if (text.startsWith('--', i)) {
            const end = text.slice(i).search(/[\n\r]/);
            if (end < 0) return unclosed('a comment');
            i += end + 1;
        } else if (text.startsWith('/*', i)) {
            let nested = 0;
            do {
                if (text.startsWith('/*', i)) {
                    nested++;
                    i += 2;
                } else if (text.startsWith('*/', i)) {
                    nested--;
                    i += 2;
                } else i++;
            } while (nested > 0 && i < text.length);
            if (nested > 0) return unclosed('a comment');
        } else if (c === '$') {
            const tag = dollarAt(text, i);
            if (tag === undefined) {
                i++;
            } else {
                const end = text.indexOf(tag, i + tag.length);
                if (end < 0) return unclosed('a dollar-quoted string');
                i = end + tag.length;
            }
        } else if (inName(c) && !/[0-9$]/.test(c)) {
            // A name, read whole: one opens E'...', U&'...' and U&"...", and B'...', X'...' and a type's literal too.
            let end = i + 1;
            while (inName(text[end])) end++;
            const name = text.slice(i, end);
            const unicode = /^[Uu]$/.test(name) && text[end] === '&' && (text[end + 1] === "'" || text[end + 1] === '"');
            if (text[end] === "'" || unicode) {
                const quote = unicode ? text[end + 1] : "'";
                const escapes = /^[Ee]$/.test(name);
                i = closedAt(text, end + (unicode ? 2 : 1), quote, escapes);
                if (i < 0) return unclosed(quote === "'" ? 'a string' : 'a quoted identifier');
                if (escapes && GOES_ON.test(text.slice(i))) {
                    return "continues an E'...' string on another line, which Postgres reads as more of it, backslashes and all: this reader does not follow one, and no expression needs one";
                }
            } else {
                i = end;
            }
        } else {
            i++;
        }
    }
    return depth > 0 ? 'opens a parenthesis it does not close, which would take the one the DDL closes after it' : undefined;
}

/** The functions of pg_catalog the schema's expressions call by name, each written into the DDL qualified by pg_catalog. A CHECK, an
 * index's key or predicate and a default bind their calls by oid when they are made, under the path of the session that makes them, and
 * of two functions of one name the one of the argument's exact type wins wherever that path puts pg_catalog: a cardinality(text[]) over
 * the catalog's cardinality(anyarray). Qualified, a call has the catalog's alone to choose from, and prints back unqualified while no
 * homonym is visible. A name an expression calls and this set lacks is refused (`qualified`): it comes here once it is the catalog's. */
export const CATALOG_FUNCTIONS: ReadonlySet<string> = new Set([
    'array_lower', 'array_ndims', 'cardinality', 'char_length', 'gen_random_uuid', 'now', 'num_nulls', 'octet_length', 'regexp_replace',
]);

/** The words SQL reads before a parenthesis that opens no call a search path resolves, matched whatever their case, as SQL matches a
 * keyword: the reserved words, which name no function -- `NOT (`, `= ANY (` --, and the forms of its own grammar, each a node of its own
 * or a call the parser makes of pg_catalog's by a name it gives itself -- coalesce(), position(a IN b), trim(both from a) --, which
 * pg_catalog.coalesce and pg_catalog.position(a IN b) are not. Postgres 17 lists them as reserved and column-name keywords
 * (pg_get_keywords(), catcodes R and C); render.test.ts holds texts of them written as they are (AS_WRITTEN). */
const SQL_FORMS: ReadonlySet<string> = new Set([
    'coalesce', 'nullif', 'greatest', 'least', 'cast', 'exists', 'array', 'row', 'extract', 'position', 'trim', 'between',
    'current_time', 'current_timestamp', 'localtime', 'localtimestamp',
    'and', 'or', 'not', 'in', 'any', 'some', 'all', 'variadic', 'symmetric', 'to', 'from', 'case', 'when', 'then', 'else',
]);

/** Two forms of SQL's own that are calls a search path resolves when their arguments are a list: the grammar reads substring(a FROM b
 * FOR c) and overlay(a PLACING b FROM c) as pg_catalog's, and substring(a, b, c) and overlay(a, b, c, d) as calls of a function so named,
 * which a homonym of an exact type takes. Each is a form only where one of its words follows an operand at its parenthesis's own depth and
 * no comma stands there (`holdsForm`; render.test.ts, AS_WRITTEN and UNCALLED). */
const LISTED_FORMS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
    ['substring', new Set(['from', 'for', 'similar'])],
    ['overlay', new Set(['placing'])],
]);

/** Words SQL reads as an operator after an operand -- `a LIKE (b)`, `a NOT LIKE (b)`, `(a, b) OVERLAPS (c, d)`, `a LIKE b ESCAPE (c)`,
 * `a AT TIME ZONE (b)` -- which a function may also be named (Postgres 17's type-or-function-name and unreserved keywords, catcodes T and
 * U): where no operand comes before them, like(a, b) and overlaps(a, b, c, d) are calls of a function so named, which a homonym of an exact
 * type takes. */
const OPERATOR_WORDS: ReadonlySet<string> = new Set(['like', 'ilike', 'similar', 'overlaps', 'escape', 'zone']);

/** Names that end no operand though they are no form above: what follows them is the rest of an operator or a type. */
const NO_OPERAND: ReadonlySet<string> = new Set(['at', 'is', 'distinct', 'as', 'for', 'placing']);

/**
 * Whether a token, as `qualified` records it, ends an operand: a closing parenthesis or bracket, a literal,
 * a quoted identifier, a dollar-quoted string, a number, or a name that is no word of SQL's own grammar.
 */
function endsOperand(token: string): boolean {
    if (token === ')' || token === ']' || token === "'" || token === '"' || token === '$' || /^[0-9]$/.test(token)) return true;
    return /^[a-z_]/.test(token) && !SQL_FORMS.has(token) && !OPERATOR_WORDS.has(token) && !LISTED_FORMS.has(token) && !NO_OPERAND.has(token);
}

/** Whether the parenthesis that opens at `open`, after a name of LISTED_FORMS, holds that form of SQL's own rather than a call's arguments:
 * Postgres 17's grammar reads the form where one of `words` follows an operand at the parenthesis's own depth, and a call where a comma
 * there makes a list (gram.y: a_expr, b_expr, func_expr_common_subexpr). None of these is the form's, inside a CASE too: the FROM of IS
 * [NOT] DISTINCT FROM and the FOR of COLLATION FOR (a), which follow no operand, the SIMILAR of SIMILAR TO, which TO follows, and a name
 * after a dot or `::`. Read as `unbalanced` reads a text. A call taken for a form would go unqualified, for a homonym to answer. */
function holdsForm(text: string, open: number, words: ReadonlySet<string>): boolean {
    let depth = 0;
    let i = open;
    // The last token read, as `qualified` records it, and whether a word of the form has followed an operand.
    let previous = '';
    let form = false;
    while (i < text.length) {
        const c = text[i];
        let token = c;
        if (/\s/.test(c) || text.startsWith('--', i) || text.startsWith('/*', i)) {
            i = nextToken(text, i);
            continue;
        } else if (c === '(' || c === '[') {
            depth++;
            i++;
        } else if (c === ')' || c === ']') {
            depth--;
            if (depth === 0) return form;
            i++;
        } else if (c === ',' && depth === 1) {
            return false;
        } else if (c === "'" || c === '"') {
            i = closedAt(text, i + 1, c, false);
            if (i < 0) return false;
        } else if (c === '$') {
            const tag = dollarAt(text, i);
            if (tag === undefined) i++;
            else {
                const close = text.indexOf(tag, i + tag.length);
                if (close < 0) return false;
                i = close + tag.length;
            }
        } else if (text.startsWith('::', i)) {
            token = '::';
            i += 2;
        } else if (inName(c) && !/[0-9$]/.test(c)) {
            let end = i + 1;
            while (inName(text[end])) end++;
            const word = text.slice(i, end);
            const unicode = /^[Uu]$/.test(word) && text[end] === '&' && (text[end + 1] === "'" || text[end + 1] === '"');
            if (text[end] === "'" || unicode) {
                // A literal or a quoted identifier a name opens: E'...', B'...', U&'...', U&"...".
                i = closedAt(text, end + (unicode ? 2 : 1), unicode ? text[end + 1] : "'", /^[Ee]$/.test(word));
                if (i < 0) return false;
                token = "'";
            } else if (previous === '.') {
                // A field's name, or an object's after its schema, which no keyword is: an operand, as a quoted name is.
                token = '"';
                i = end;
            } else {
                token = word.toLowerCase();
                const next = nextToken(text, end);
                let after = next;
                while (inName(text[after])) after++;
                const similarTo = token === 'similar' && text.slice(next, after).toLowerCase() === 'to';
                if (depth === 1 && words.has(token) && endsOperand(previous) && !similarTo && !(token === 'for' && previous === 'collation')) form = true;
                i = end;
            }
        } else {
            i++;
        }
        previous = token;
    }
    return false;
}

/** The words a type's name may hold after its first: `character varying(n)`, `timestamp(n) with time zone`, `interval day to second(n)`. */
const TYPE_WORDS: ReadonlySet<string> = new Set(['varying', 'precision', 'with', 'without', 'time', 'zone', 'year', 'month', 'day', 'hour', 'minute', 'second', 'to']);

/** Where the next character Postgres reads as more than nothing stands, past whitespace and comments, from `from`. */
function nextToken(text: string, from: number): number {
    let i = from;
    for (;;) {
        if (/\s/.test(text[i] ?? '')) i++;
        else if (text.startsWith('--', i)) {
            const end = text.slice(i).search(/[\n\r]/);
            i = end < 0 ? text.length : i + end + 1;
        } else if (text.startsWith('/*', i)) {
            let nested = 0;
            do {
                if (text.startsWith('/*', i)) {
                    nested++;
                    i += 2;
                } else if (text.startsWith('*/', i)) {
                    nested--;
                    i += 2;
                } else i++;
            } while (nested > 0 && i < text.length);
        } else return i;
    }
}

/**
 * An expression's text with every call of a function of CATALOG_FUNCTIONS written `pg_catalog.name(`, or why it cannot be written so. Read as
 * `unbalanced` reads it, which has passed it whole. A name before a parenthesis is a call unless SQL reads it otherwise -- after a dot, a type's,
 * a form of its own --, and a call of any other name is refused, which the path would resolve: tools/ddl/render.test.ts holds each.
 */
export function qualified(text: string): Written {
    let out = '';
    let i = 0;
    // The last token read, as SQL matches it -- a name in lower case, '::', or the character --, the one
    // before it, and whether a name read now is part of a type's name.
    let previous = '';
    let before = '';
    let inType = false;
    const step = (token: string) => {
        before = previous;
        previous = token;
    };
    // Whether SQL reads the name before the parenthesis at `open` as a form of its own rather than a call.
    const formAt = (lower: string, open: number): boolean => SQL_FORMS.has(lower)
        || (OPERATOR_WORDS.has(lower) && (endsOperand(previous) || (previous === 'not' && endsOperand(before)) || (lower === 'zone' && previous === 'time')))
        || (LISTED_FORMS.has(lower) && holdsForm(text, open, LISTED_FORMS.get(lower) ?? new Set()));
    const name = (word: string, end: number): string | undefined => {
        const lower = word.toLowerCase();
        const typed = inType && (previous === '::' || previous === 'as' || previous === '.' || TYPE_WORDS.has(lower));
        const open = nextToken(text, end);
        if (text[open] === '(' && previous !== '.' && !typed && !formAt(lower, open)) {
            if (OPERATOR_WORDS.has(lower) || LISTED_FORMS.has(lower)) {
                return `calls ${word}() where SQL reads a call of a function so named, which the path resolves, and not its ${lower.toUpperCase()}: `
                    + 'write the form of SQL\'s own, or name the function\'s schema in the call';
            }
            if (!CATALOG_FUNCTIONS.has(lower)) {
                return `calls ${word}(), which is no function the emitter writes qualified by pg_catalog (CATALOG_FUNCTIONS) nor a form of SQL's own: `
                    + 'name its schema in the call, or add it to CATALOG_FUNCTIONS once it is the catalog\'s';
            }
            out += 'pg_catalog.';
        }
        out += word;
        inType = typed || lower === 'as';
        step(lower);
        return undefined;
    };
    while (i < text.length) {
        const c = text[i];
        const start = i;
        if (/\s/.test(c) || text.startsWith('--', i) || text.startsWith('/*', i)) {
            i = nextToken(text, i);
            out += text.slice(start, i);
            continue;
        }
        if (c === "'") {
            i = closedAt(text, i + 1, "'", false);
            step("'");
            inType = false;
        } else if (c === '"') {
            i = closedAt(text, i + 1, '"', false);
            if (text[nextToken(text, i)] === '(' && previous !== '.' && !inType) {
                return { why: `calls ${text.slice(start, i)}(), a quoted name the emitter cannot tell from the catalog's: name its schema in the call` };
            }
            out += text.slice(start, i);
            inType = inType && (previous === '::' || previous === 'as' || previous === '.');
            step('"');
            continue;
        } else if (c === '$') {
            const tag = dollarAt(text, i);
            i = tag === undefined ? i + 1 : text.indexOf(tag, i + tag.length) + tag.length;
            step('$');
            inType = false;
        } else if (inName(c) && !/[0-9$]/.test(c)) {
            let end = i + 1;
            while (inName(text[end])) end++;
            const word = text.slice(i, end);
            const unicode = /^[Uu]$/.test(word) && text[end] === '&' && (text[end + 1] === "'" || text[end + 1] === '"');
            if (text[end] === "'" || unicode) {
                // A literal or a quoted identifier opened by a name: E'...', B'...', U&'...', U&"...".
                i = closedAt(text, end + (unicode ? 2 : 1), unicode ? text[end + 1] : "'", /^[Ee]$/.test(word));
                if (unicode && text[end + 1] === '"' && text[nextToken(text, i)] === '(' && previous !== '.' && !inType) {
                    return { why: `calls ${text.slice(start, i)}(), a quoted name the emitter cannot tell from the catalog's: name its schema in the call` };
                }
                step("'");
                inType = false;
            } else {
                const why = name(word, end);
                if (why !== undefined) return { why };
                i = end;
                continue;
            }
        } else if (text.startsWith('::', i)) {
            i += 2;
            step('::');
            inType = true;
            out += '::';
            continue;
        } else {
            i++;
            inType = inType && (c === '.' || c === '[' || c === ']');
            step(c);
        }
        out += text.slice(start, i);
    }
    return { sql: out };
}

/** Why the DDL cannot hold a piece of an expression that is neither text nor a column of its table. */
function refused(piece: unknown, inlined: boolean): string {
    if (piece === undefined) return 'interpolates undefined, which the DDL would write as nothing';
    if (is(piece, Placeholder) || (is(piece, Param) && is(piece.value, Placeholder))) {
        return 'interpolates a placeholder, which the DDL would write as a parameter';
    }
    const kind = Array.isArray(piece) ? 'a list'
        : is(piece, Column) ? `${isTable(piece.table) ? getTableUniqueName(piece.table) : 'another relation'}.${piece.name}, a column of another table`
        : isTable(piece) ? `the table ${getTableUniqueName(piece)}`
        : is(piece, Name) ? `the identifier ${piece.value}`
        : is(piece, View) ? 'a view'
        : is(piece, SQL.Aliased) ? 'an aliased expression'
        : is(piece, Subquery) ? 'a subquery'
        : isPgEnum(piece) ? `the enum type ${piece.enumName}`
        : !is(piece, Param) && isSQLWrapper(piece) ? 'an object Drizzle writes as SQL'
        : undefined;
    if (kind !== undefined) return `interpolates ${kind}, which the emitter does not write`;
    return inlined ? 'interpolates a value, inlined, which the emitter does not write' : 'interpolates a value, which the DDL would write as a placeholder';
}

/** The SQL of what `unrendered` lets through; anything else reaching here is a fault of this module. */
function sqlOf(w: Written): string {
    if ('why' in w) throw new Error(`emitDdl: ${w.why}`);
    return w.sql;
}

/** A value the driver is handed, as the SQL literal Postgres reads as that parameter; undefined where there is none. */
function literal(value: unknown): string | undefined {
    if (typeof value === 'string') return `'${value.replace(/'/g, "''")}'`;
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'bigint') return String(value);
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    // An integer bare; any other number quoted, so the column's type reads the driver's own text:
    // bare, 1.5 is a numeric an integer column rounds to 2, where the driver's '1.5' is refused.
    const text = String(value);
    return /^-?\d+$/.test(text) ? text : `'${text}'`;
}

/** What a value is to the driver, said in a refusal. */
function kindOfValue(value: unknown): string {
    if (value === null) return 'null';
    if (typeof value === 'number') return `the number ${value}`;
    if (Array.isArray(value)) return 'an array';
    return typeof value === 'object' ? 'an object' : typeof value === 'undefined' ? 'undefined' : `a ${typeof value}`;
}

/**
 * What a JSON column's string default spells when it is the JSON text of another value than a string -- an object, an array, a number,
 * true, false or null --, and undefined for a JSON string or a text that is not JSON. Written as it is, `DEFAULT '{}'` installs an empty
 * object, where the encoder, as Drizzle's writer, stores the JSON string of its characters; `defaultOf` refuses it, taking neither in silence.
 */
function jsonTextOf(text: string): string | undefined {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return undefined;
    }
    if (typeof value === 'string') return undefined;
    return value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}

/**
 * A JSON number's text as its exact decimal value: its sign, its digits with no zero at either end,
 * and the power of ten of the last one; zero as 0, whatever its sign. Two texts of one number, `1.0`
 * and `1` say, give the same, as jsonb compares numbers.
 */
function decimalOf(text: string): string {
    const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
    if (m === null) throw new Error(`emitDdl: ${text} is not the text of a JSON number`);
    const digits = `${m[2]}${m[3] ?? ''}`.replace(/^0+/, '');
    if (digits === '') return '0';
    const significant = digits.replace(/0+$/, '');
    return `${m[1]}${significant}e${Number(m[4] ?? '0') - (m[3] ?? '').length + digits.length - significant.length}`;
}

/** The first number of a JSON text that JavaScript reads as another value, as it is written and as it is read -- 1e400 as Infinity, which
 * JSON.stringify writes as null, and 12345678901234567890 as 12345678901234567000 -- or undefined when it reads each one exactly: Drizzle's
 * writer stores what JSON.stringify writes of the value JavaScript holds, so the value such a text spells is the SQL's alone to write
 * (installed.test.ts, a JSON text's refusal). */
function inexactNumberOf(text: string): { written: string; read: string } | undefined {
    let found: { written: string; read: string } | undefined;
    JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }) => {
        if (found !== undefined || typeof value !== 'number') return value;
        const written = context?.source;
        if (written === undefined) throw new Error('emitDdl: JSON.parse handed its reviver no source text, which Node 24 does');
        if (!Number.isFinite(value) || decimalOf(written) !== decimalOf(String(value))) found = { written, read: String(value) };
        return value;
    });
    return found;
}

/** What the DDL writes as column c's default, or why it cannot, said after `<table>.<column>: `: an SQL default walked as an expression,
 * between parentheses; a value as the literal Postgres reads as the parameter the column's encoder hands the driver, so that the default
 * stores what Drizzle's writer stores; null as null, as the writer sends it (render.test.ts and installed.test.ts, a value default). */
function defaultOf(c: ColumnOf, t: Table): Written {
    const d: unknown = c.default;
    if (is(d, SQL)) {
        const w = written(d, t, 'default');
        return 'why' in w ? { why: `its default ${w.why}; write it into the SQL` } : { sql: `(${w.sql})` };
    }
    if (d === null) return { sql: 'null' };
    if (typeof d === 'string' && (SQL_LITERAL.test(d) || (/^".*"$/s.test(d) && !JSON_TYPES.includes(c.columnType)))) {
        return { why: `the default ${d} is written as an SQL literal, and would be quoted again; write the value, or the literal with sql\`\` if it is one` };
    }
    if (!VALUE_DEFAULT_TYPES.includes(c.columnType)) {
        return { why: `a value default on a column of type ${c.getSQLType()}, which the emitter does not write; write it with sql\`\`` };
    }
    const spelled = typeof d === 'string' && JSON_TYPES.includes(c.columnType) ? jsonTextOf(d) : undefined;
    if (typeof d === 'string' && spelled !== undefined) {
        const inexact = inexactNumberOf(d);
        const advice = spelled === 'null' ? 'a null default is SQL\'s NULL, so write the SQL'
            : inexact !== undefined ? `JavaScript reads its number ${inexact.written} as ${inexact.read}, so write the SQL`
            : `write ${JSON.stringify(JSON.parse(d)) === d ? `.default(${d})` : 'the value itself'}, or the SQL`;
        return { why: `the default ${d} is the JSON text of ${spelled}, which the column's encoder would store as a JSON string, `
            + `not as ${spelled}; ${advice} with sql\`\`` };
    }
    let driver: unknown;
    try {
        driver = c.mapToDriverValue(d);
    } catch (error) {
        return { why: `its default is refused by the column's encoder (${error instanceof Error ? error.message : String(error)}); write it with sql\`\`` };
    }
    if (c.columnType === 'PgBoolean' && typeof driver !== 'boolean') {
        return { why: `its default reaches the driver as ${kindOfValue(driver)}, which postgres.js sends to a boolean column as false; write true or false` };
    }
    const sql = literal(driver);
    return sql === undefined
        ? { why: `its default reaches the driver as ${kindOfValue(driver)}, which the DDL cannot write; write it with sql\`\`` }
        : { sql };
}

/**
 * What the DDL writes as column c's generation, GENERATED ALWAYS AS (...) STORED, the one kind Postgres 17 stores; or why it cannot,
 * said after `<table>.<column>: a generated column `: another kind, or an expression `written` refuses. Computed of the row's own columns.
 */
function generationOf(c: ColumnOf, t: Table): Written {
    const g = c.generated as { as?: unknown; type?: unknown; mode?: unknown } | undefined;
    if (g === undefined || g.type !== 'always' || (g.mode ?? 'stored') !== 'stored') return { why: 'of another kind than GENERATED ALWAYS ... STORED' };
    const w = written(typeof g.as === 'function' ? (g.as as () => unknown)() : g.as, t, 'expression');
    return 'why' in w ? { why: `whose expression ${w.why}; write it into the SQL` } : w;
}

/** The column an array column holds, through every level of array; any other column itself. */
function elementOf(c: unknown): unknown {
    return is(c, PgArray) ? elementOf(c.baseColumn) : c;
}

/** What an array column declares on its element at any level, each named once: what was called before .array(), which Drizzle keeps on
 * the element -- a foreign key on a builder no table builds -- and drops from the column, its type included, so that `.notNull().array()`
 * is a nullable column to Drizzle and to TypeScript, whatever the module reads like (render.test.ts, element_properties). */
function elementProperties(c: unknown): string[] {
    const out = new Set<string>();
    for (let level: unknown = c; is(level, PgArray); level = level.baseColumn) {
        const element = level.baseColumn;
        if (element.primary) out.add('.primaryKey()');
        else if (element.notNull) out.add('.notNull()');
        if (element.hasDefault) out.add('a default');
        if (element.isUnique) out.add('.unique()');
        if (element.generated !== undefined) out.add('a generated value');
        if (element.generatedIdentity !== undefined) out.add('an identity');
        const builder = (level as unknown as { config: { baseBuilder?: { foreignKeyConfigs?: unknown[] } } }).config.baseBuilder;
        if (builder?.foreignKeyConfigs?.length) out.add('.references()');
    }
    return [...out];
}

/** The columns of t an expression reads, walked piece by piece as `written` walks it. */
function columnsRead(expression: unknown, t: Table): ColumnOf[] {
    const own = new Set<unknown>(t.cfg.columns.map((c) => c.table));
    const read: ColumnOf[] = [];
    const walk = (piece: unknown): void => {
        if (is(piece, SQL)) for (const inner of piece.queryChunks) walk(inner);
        else if (is(piece, Column) && own.has(piece.table)) read.push(...t.cfg.columns.filter((c) => c.name === piece.name));
    };
    walk(expression);
    return read;
}

/** What the DDL sets to a statistics target of 0 in t: each column ANALYZE may not sample, and each index key that reads one. */
function unsampledOf(t: Table): { columns: string[]; keys: Array<{ index: string; position: number }> } {
    const columns = t.cfg.columns.filter((c) => !sampledColumn(c));
    const keys: Array<{ index: string; position: number }> = [];
    for (const ix of t.cfg.indexes) {
        ix.config.columns.forEach((key, at) => {
            if (!is(key, IndexedColumn) && columnsRead(key, t).some((c) => columns.includes(c))) keys.push({ index: ix.config.name ?? '', position: at + 1 });
        });
    }
    return { columns: columns.map((c) => c.name), keys };
}

/** Every table the schema's entry point exports, in the order the DDL creates them. */
export function emittedTables(source: Record<string, unknown> = schema): Table[] {
    const tables: Table[] = [];
    for (const value of Object.values(source)) {
        if (!value || !is(value, PgTable)) continue;
        const cfg = getTableConfig(value);
        tables.push({ cfg, name: cfg.name, schema: cfg.schema ?? 'public' });
    }
    return tables.sort((a, b) => (`${a.schema}.${a.name}` < `${b.schema}.${b.name}` ? -1 : 1));
}

/**
 * The one form a sequence is rendered in: a bigint counted by one from 1 to the largest integer JavaScript holds exactly, never cycling,
 * and CACHE 1, so that its values follow the order of the calls across sessions, where a cache hands each session a block of them.
 * Logged, as CREATE SEQUENCE makes one: an unlogged sequence starts again after a crash (gate 13's oracle holds relpersistence).
 */
export const SEQUENCE_FORM = Object.freeze({ startWith: '1', increment: '1', minValue: '1', maxValue: String(Number.MAX_SAFE_INTEGER), cache: '1', cycle: false });

/** A sequence of the schema, as the DDL creates it and the grants give it: its name and its schema. */
export type Sequence = { readonly name: string; readonly schema: string; readonly options: Readonly<Record<string, unknown>> };

/** The sequences the entry point exports, by schema and name. */
export function emittedSequences(source: Record<string, unknown> = schema): Sequence[] {
    const out: Sequence[] = [];
    for (const value of Object.values(source)) {
        if (!isPgSequence(value)) continue;
        out.push({ name: value.seqName ?? '', schema: value.schema ?? 'public', options: { ...value.seqOptions } });
    }
    return out.sort((a, b) => (`${a.schema}.${a.name}` < `${b.schema}.${b.name}` ? -1 : 1));
}

/** What the DDL would not hold of a sequence as declared: any option but SEQUENCE_FORM's, each by its name and its value. */
export function sequenceFaults(s: Sequence): string[] {
    const options: Readonly<Record<string, unknown>> = { cycle: false, ...s.options };
    const out = Object.entries(SEQUENCE_FORM).filter(([option, want]) => String(options[option]) !== String(want))
        .map(([option, want]) => `${s.schema}.${s.name}: a sequence whose ${option} is ${options[option] === undefined ? "Postgres's" : String(options[option])}, where the DDL renders SEQUENCE_FORM's, ${String(want)}`);
    for (const option of Object.keys(options)) if (!(option in SEQUENCE_FORM)) out.push(`${s.schema}.${s.name}: a sequence's option ${option}, which the DDL does not render`);
    return out;
}

/** What a table declares that the DDL would not hold, one line each, naming the table and the property. The rendering covers what this
 * schema uses and nothing more, and whatever else Drizzle lets a module declare would be dropped in silence, gate 15 passing a schema whose
 * database lacks what its source says: so such a property is refused rather than ignored, and rendered here, with its test, before a module
 * uses it (check.test.ts, render.test.ts). */
export function unrendered(t: Table): string[] {
    const at = `${t.schema}.${t.name}`;
    const { cfg } = t;
    const out: string[] = [];
    for (const [what, name] of namesOf(t)) {
        if (name.includes('"')) out.push(`${at}: the name of ${what} ${name} holds a double quote, which the emitter does not write`);
    }
    for (const c of cfg.columns) {
        if (c.isUnique) out.push(`${at}.${c.name}: a column's own .unique(), which the DDL does not render; declare a uniqueIndex()`);
        if (c.generated !== undefined) {
            const g = generationOf(c, t);
            if ('why' in g) out.push(`${at}.${c.name}: a generated column ${g.why}`);
            if (c.hasDefault && c.default !== undefined) out.push(`${at}.${c.name}: a generated column with a default, which Postgres refuses`);
        }
        if (c.generatedIdentity !== undefined) out.push(`${at}.${c.name}: an identity column`);
        const element = elementOf(c);
        if (is(element, PgEnumColumn) || is(element, PgEnumObjectColumn)) {
            out.push(`${at}.${c.name}: an enum ${element === c ? '' : 'array '}column, whose type the DDL does not create`);
        } else if (is(element, PgColumn) && element.enumValues !== undefined) {
            out.push(`${at}.${c.name}: a ${element.getSQLType()} ${element === c ? '' : 'array '}column with Drizzle's enum option, `
                + 'a TypeScript type the DDL does not hold; declare the set as a CHECK');
        }
        const onElement = elementProperties(c);
        if (onElement.length) {
            out.push(`${at}.${c.name}: ${onElement.join(', ')} before .array(), on the array's element, which Drizzle drops from the column; `
                + 'declare what the column holds after .array()');
        }
        if (SERIAL_TYPES.includes(c.columnType)) out.push(`${at}.${c.name}: a serial column, whose sequence the grants do not let the service's role use`);
        if (c.hasDefault && c.default !== undefined) {
            const d = defaultOf(c, t);
            if ('why' in d) out.push(`${at}.${c.name}: ${d.why}`);
        }
    }
    for (const c of cfg.checks) {
        const w = written(c.value, t, 'expression');
        if ('why' in w) out.push(`${at}: the CHECK ${c.name} ${w.why}; write it into the SQL`);
    }
    if (cfg.primaryKeys.length > 1) out.push(`${at}: ${cfg.primaryKeys.length} primaryKey() declarations`);
    const primary = cfg.columns.filter((c) => c.primary).map((c) => c.name);
    if (primary.length > 1) {
        out.push(`${at}: .primaryKey() on ${primary.length} columns, ${primary.join(', ')}, which would make one key of them, under which no column alone stays unique; `
            + 'declare one primaryKey({ columns })');
    }
    if (cfg.primaryKeys.length && cfg.columns.some((c) => c.primary)) {
        out.push(`${at}: a primary key declared on a column and by primaryKey() as well`);
    }
    for (const pk of cfg.primaryKeys) {
        if (pk.name !== undefined && pk.name !== `${t.name}_pk`) out.push(`${at}: the primary key is named ${pk.name}, and the DDL names every one <table>_pk`);
    }
    for (const u of cfg.uniqueConstraints) {
        if (u.nullsNotDistinct) out.push(`${at}: the unique constraint ${u.name ?? ''} treats NULLs as not distinct, which the DDL does not render`);
    }
    const primaryKey = new Set(primaryKeyOf(t));
    for (const fk of cfg.foreignKeys) {
        if (fk.onUpdate !== undefined && fk.onUpdate !== 'no action') out.push(`${at}: the foreign key ${fk.getName()} declares ON UPDATE ${fk.onUpdate}`);
        if (fk.onDelete !== undefined && !DELETE_ACTIONS.includes(fk.onDelete)) out.push(`${at}: the foreign key ${fk.getName()} declares ON DELETE ${fk.onDelete}`);
        out.push(...unperformable(at, fk.getName(), fk.onDelete, fk.reference().columns, primaryKey));
    }
    for (const ix of cfg.indexes) {
        const c = ix.config;
        if (!c.name) out.push(`${at}: an index with no name, which the DDL would have to invent`);
        if (c.concurrently) out.push(`${at}: the index ${c.name} is built concurrently`);
        // `only` is not read: this Drizzle sets it for every index declared with .using(), the vector
        // and GIN indexes among them, so it cannot tell .onOnly() apart. Every index is written without
        // ONLY: on a table the DDL partitions (PARTITIONED_BY) it reaches every partition.
        if (c.with !== undefined && Object.keys(c.with).length) out.push(`${at}: the index ${c.name} sets storage parameters`);
        const where = c.where === undefined ? undefined : written(c.where, t, 'expression');
        if (where !== undefined && 'why' in where) out.push(`${at}: the predicate of the index ${c.name} ${where.why}`);
        for (const col of c.columns) {
            if (!is(col, IndexedColumn)) {
                const w = written(col, t, 'expression');
                if ('why' in w) out.push(`${at}: a key of the index ${c.name} ${w.why}`);
                continue;
            }
            const k = col.indexConfig ?? {};
            if (k.order !== undefined && k.order !== 'asc') out.push(`${at}: the index ${c.name} orders ${col.name} ${k.order}`);
            if (k.nulls !== undefined && k.nulls !== 'last') out.push(`${at}: the index ${c.name} puts the NULLs of ${col.name} ${k.nulls}`);
            if (k.opClass !== undefined) {
                out.push(`${at}: the index ${c.name} gives ${col.name} the operator class ${k.opClass}; write it into the key's expression, as the vector indexes do`);
            }
        }
    }
    if (cfg.enableRLS) out.push(`${at}: row-level security`);
    if (cfg.policies.length) out.push(`${at}: ${cfg.policies.length} row-level security policy(ies)`);
    return out;
}

/** Every name the DDL writes of table t, with what it names: its schema's, its own, its columns', its constraints' and its indexes'. Each
 * is written between double quotes as it is, so none may hold one, which would end the name there (render.test.ts, a double quote). */
function namesOf(t: Table): Array<[what: string, name: string]> {
    const { cfg } = t;
    return [
        ['the schema', t.schema], ['the table', t.name], ...cfg.columns.map((c): [string, string] => ['the column', c.name]),
        ...cfg.uniqueConstraints.map((u): [string, string] => ['the unique constraint', u.name ?? `${t.name}_uq`]),
        ...cfg.checks.map((c): [string, string] => ['the CHECK', c.name]),
        ...cfg.foreignKeys.map((fk): [string, string] => ['the foreign key', fk.getName()]),
        ...cfg.indexes.map((ix): [string, string] => ['the index', ix.config.name ?? '']),
    ];
}

/** A column of a foreign key's key, as Drizzle's configuration of its table holds it. */
type KeyColumn = { name: string; notNull?: boolean; hasDefault?: boolean };

/** The names of table t's primary key's columns: a column's own .primaryKey(), or primaryKey()'s. */
function primaryKeyOf(t: Table): string[] {
    return [...t.cfg.columns.filter((c) => c.primary).map((c) => c.name), ...t.cfg.primaryKeys.flatMap((pk) => pk.columns.map((c) => c.name))];
}

/** Whether a column of a key can hold NULL: it is not NOT NULL, and not in the primary key, which Postgres makes NOT NULL whatever the
 * column declares -- a column's own .primaryKey() says NOT NULL, primaryKey() leaves its columns as they are. What an ON DELETE SET NULL
 * or SET DEFAULT can perform rests on it, and so does the list of the columns SET NULL clears (`setNullList`, below). */
function canHoldNull(k: KeyColumn, primaryKey: ReadonlySet<string>): boolean {
    return !k.notNull && !primaryKey.has(k.name);
}

/** A foreign key's ON DELETE action no delete of the parent could perform, its delete failing with 23502: SET NULL over a key none of
 * whose columns can hold NULL, which Postgres would null all, the list `setNullList` derives naming none; SET DEFAULT over a column that
 * cannot hold NULL and has no default, whose default is NULL -- every composite key here leads with such a project_id, and Postgres's list
 * of the columns to set has no place in Drizzle, so none is derived for it (check.test.ts, ON DELETE). */
function unperformable(at: string, name: string, action: string | undefined, key: readonly KeyColumn[], primaryKey: ReadonlySet<string>): string[] {
    if (action === 'set null' && key.length && !key.some((k) => canHoldNull(k, primaryKey))) {
        return [`${at}: the foreign key ${name} declares ON DELETE SET NULL over ${key.map((k) => k.name).join(', ')}, `
            + 'and no column of that key can hold NULL, so no delete of the parent could perform it'];
    }
    if (action !== 'set default') return [];
    return key.filter((k) => !canHoldNull(k, primaryKey) && !k.hasDefault)
        .map((k) => `${at}: the foreign key ${name} declares ON DELETE SET DEFAULT over ${k.name}, NOT NULL with no default, so no delete of the parent could perform it`);
}

/**
 * What the entry point exports that is a database object of another kind than a table; and, in a
 * table's own declarations, what Drizzle drops before any configuration of the table holds it -- an
 * index or a unique named and given no columns -- which nothing would otherwise see.
 */
export function unrenderedObjects(source: Record<string, unknown> = schema): string[] {
    const out: string[] = [];
    const withTables = new Set(emittedTables(source).map((t) => t.schema));
    for (const [name, value] of Object.entries(source)) {
        if (value === null || value === undefined) continue;
        if (typeof value === 'object' && is(value, PgTable)) {
            const declare = (value as unknown as Record<symbol, unknown>)[EXTRA_CONFIG_BUILDER];
            if (typeof declare !== 'function') continue;
            const declared: unknown = declare((value as unknown as Record<symbol, unknown>)[EXTRA_CONFIG_COLUMNS]);
            const entries = Array.isArray(declared) ? declared.flat(1) : Object.values(declared as object);
            for (const entry of entries) {
                // Drizzle drops a falsy entry by design: `condition && index(...)` declares nothing when false.
                if (!entry) continue;
                const kept = [IndexBuilder, CheckBuilder, UniqueConstraintBuilder, PrimaryKeyBuilder, ForeignKeyBuilder, PgPolicy]
                    .some((kind) => entry !== null && typeof entry === 'object' && is(entry, kind));
                if (!kept) out.push(`${name}: a declaration Drizzle drops, neither an index, a check, a unique, a primary key, `
                    + 'a foreign key nor a policy: an index or a unique given no columns?');
            }
            continue;
        }
        // A schema is created for its tables, and its role granted with them: one with none gets neither.
        if (typeof value === 'object' && is(value, PgSchema)) {
            if (!withTables.has(value.schemaName)) out.push(`${name}: a schema with no table, which the DDL does not create`);
            continue;
        }
        // A sequence of the one form the DDL renders, in a schema of tables (sequenceFaults).
        if (isPgSequence(value)) {
            const declared = emittedSequences({ [name]: value })[0]!;
            out.push(...sequenceFaults(declared));
            if (!withTables.has(declared.schema)) out.push(`${name}: a sequence in a schema with no table, which the DDL does not create`);
            continue;
        }
        const kind = isPgEnum(value) ? 'an enum type'
            : typeof value !== 'object' ? undefined
            : is(value, PgView) ? 'a view'
            : is(value, PgMaterializedView) ? 'a materialized view'
            : is(value, PgRole) ? 'a role'
            : is(value, PgPolicy) ? 'a policy'
            : undefined;
        if (kind) out.push(`${name}: ${kind}, which the DDL does not render`);
    }
    return out;
}

/** The tables the schema partitions (core-hierarchy.ts, PARTITIONED_BY), each with its partition key as the DDL writes it. */
export function partitionsOf(source: Record<string, unknown> = schema): Map<string, string> {
    const declared = source['PARTITIONED_BY'];
    if (declared === undefined) return new Map();
    if (declared === null || typeof declared !== 'object') throw new TypeError('PARTITIONED_BY: expected an object of table names and keys');
    return new Map(Object.entries(declared as Record<string, unknown>).map(([name, key]) => [name, String(key)]));
}

/** What makes a partitioning one the DDL cannot write as declared: a table not in the schema, a key of another form, one its key omits. */
export function partitionFaults(partitioned: ReadonlyMap<string, string>, tables: readonly Table[]): string[] {
    const out: string[] = [];
    for (const [name, key] of partitioned) {
        const table = tables.find((t) => t.name === name);
        const column = /^LIST \(([a-z_]+)\)$/.exec(key)?.[1];
        if (table === undefined) out.push(`partition of ${name}: no table of the schema`);
        else if (column === undefined) out.push(`partition of ${name}: the key ${key} is not LIST (column)`);
        else if (!table.cfg.columns.some((c) => c.name === column && c.notNull)) out.push(`partition of ${name}: ${column} is no NOT NULL column of it`);
        else if (!primaryKeyOf(table).includes(column)) out.push(`partition of ${name}: its primary key omits ${column}, which Postgres refuses`);
    }
    return out;
}

/** What makes a mutual foreign key one the DDL cannot write as declared. */
export function deferredFaults(deferred: readonly DeferredForeignKey[], tables: readonly Table[]): string[] {
    const out: string[] = [];
    for (const d of deferred) {
        for (const n of [d.name, d.table, ...d.columns, d.ref_table, ...d.ref_columns]) {
            if (String(n).includes('"')) out.push(`deferred foreign key ${d.name}: the name ${n} holds a double quote, which the emitter does not write`);
        }
        const owner = tables.find((t) => t.name === d.table);
        const target = tables.find((t) => t.name === d.ref_table);
        if (!owner || !target) {
            out.push(`deferred foreign key ${d.name} names a table that is not in the schema`);
            continue;
        }
        for (const n of d.columns) {
            if (!owner.cfg.columns.some((c) => c.name === n)) out.push(`deferred foreign key ${d.name} names ${d.table}.${n}, which the table does not have`);
        }
        if (!DELETE_ACTIONS.includes(d.on_delete)) out.push(`deferred foreign key ${d.name} declares ON DELETE ${d.on_delete}`);
        // What a delete could perform is said of a whole key: one naming a column the table lacks is refused above.
        const key = d.columns.map((n) => owner.cfg.columns.find((c) => c.name === n));
        if (key.every((c) => c !== undefined)) out.push(...unperformable(`${owner.schema}.${owner.name}`, d.name, d.on_delete, key, new Set(primaryKeyOf(owner))));
        if (/[\r\n]/.test(d.note)) out.push(`deferred foreign key ${d.name}: its note spans lines, and the DDL writes it as one comment line`);
    }
    return out;
}

/**
 * What the DDL would not hold of the constraint triggers as declared: a name, a table or a function missing or no text, which it would
 * write `undefined`; a name it would have to quote, a table the schema does not hold, an event other than an insert, an update or a
 * delete, a condition that is not one line of balanced parentheses or could end the statement it is in, a name twice, a note of lines.
 */
export function triggerFaults(triggers: readonly DeferredTrigger[], tables: readonly Table[]): string[] {
    const out: string[] = [];
    const names = new Set<string>();
    for (const t of triggers) {
        for (const [member, n] of [['name', t.name], ['table', t.table], ['function', t.function]] as const) {
            if (typeof n !== 'string') out.push(`deferred trigger ${String(t.name)}: its ${member} is missing or no text`);
            else if (!/^[a-z_][a-z0-9_]*$/.test(n)) out.push(`deferred trigger ${t.name}: the name ${n} is not a plain name, which the emitter writes quoted as it is`);
        }
        if (names.has(t.name)) out.push(`deferred trigger ${t.name} is declared twice`);
        names.add(t.name);
        if (!tables.some((table) => table.name === t.table)) out.push(`deferred trigger ${t.name} names a table that is not in the schema`);
        if (t.event !== 'insert' && t.event !== 'update' && t.event !== 'delete') out.push(`deferred trigger ${t.name} declares the event ${String(t.event)}`);
        let depth = 0;
        for (const ch of String(t.when)) {
            depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
            if (depth < 0) break;
        }
        if (typeof t.when !== 'string' || t.when.trim() === '' || /[\r\n;]/.test(t.when) || depth !== 0) {
            out.push(`deferred trigger ${t.name}: its condition is not one line of balanced parentheses with no semicolon`);
        }
        if (/[\r\n]/.test(String(t.note))) out.push(`deferred trigger ${t.name}: its note spans lines, and the DDL writes it as one comment line`);
    }
    return out;
}

// ON DELETE SET NULL clears only the columns of the key that can hold NULL (`canHoldNull`): with no list Postgres nulls every column of
// the key, and a key that spans one that cannot -- a project_id, say -- could never perform its action, the parent's delete failing with
// 23502. Drizzle has no place for the list, so it is derived here: a key whose columns that can hold NULL are a strict subset names exactly
// them, and one with none is refused (`unperformable`; render.test.ts, ON DELETE SET NULL).
function setNullList(action: string, cols: readonly KeyColumn[], primaryKey: ReadonlySet<string>): string {
    if (action !== 'set null') return '';
    const nullable = cols.filter((c) => canHoldNull(c, primaryKey));
    if (nullable.length === 0 || nullable.length === cols.length) return '';
    return ` (${nullable.map((c) => q(c.name)).join(', ')})`;
}

/** services/core/db/ddl.sql, as the schema declares it. */
export function emitDdl(
    input: { functions: readonly string[]; deferred: readonly DeferredForeignKey[]; triggers?: readonly DeferredTrigger[] },
    source: Record<string, unknown> = schema,
): string {
    const tables = emittedTables(source);
    const triggers = input.triggers ?? [];
    const partitioned = partitionsOf(source);
    const refused = [
        ...unrenderedObjects(source), ...tables.flatMap(unrendered), ...deferredFaults(input.deferred, tables), ...triggerFaults(triggers, tables),
        ...partitionFaults(partitioned, tables),
    ];
    if (refused.length) throw new Error(`emitDdl: the schema declares what the DDL would not hold:\n  ${refused.join('\n  ')}`);
    const schemas = [...new Set(tables.map((t) => t.schema))].sort();

    const out: string[] = [];
    out.push('-- Emitted from the schema in services/core/src/schema/ by ./tools/emit-ddl. Do not edit:');
    out.push('-- the schema is the source, and gate 15 (./tools/check-ddl) refuses a DDL that is not its');
    out.push('-- emission, byte for byte.');
    out.push('--');
    out.push('-- One schema per service is the half of the service boundary that an import cannot');
    out.push('-- route around: a lint is worked around with an import, a missing GRANT is not. The');
    out.push('-- grants that complete it are in grants.sql.');
    out.push('');
    out.push('-- The literals below hold a backslash as a backslash, as the standard reads them: a CHECK that holds one in a');
    out.push('-- pattern would install another pattern in a session that read them otherwise. The server\'s default, set here so');
    out.push('-- that no server or session set otherwise decides what this file installs, for a client that sends it a statement at');
    out.push('-- a time, as psql -f does; one that sends it as a single query has it read whole before this runs, and sets it before,');
    out.push('-- as the suites\' scratch database does.');
    out.push('SET standard_conforming_strings = on;');
    out.push('');
    out.push('-- And the catalog\'s path, until the file sets its own below. The checks that come first, the operators they compare');
    out.push('-- with and the format() that writes the database\'s settings would run under the path the session or the database gives');
    out.push('-- them: one naming first a schema that holds an exact overload of one of them, an <> on text or a format(text, name,');
    out.push('-- text), would run that instead, as the role that installs. pg_temp is never searched for a function or an operator,');
    out.push('-- and listed, it is searched last for a type.');
    out.push(`SET search_path TO ${OWN_PATH};`);
    out.push('');
    out.push('-- The CHECKs read characters, and count them: the class trim() removes names them by their code point,');
    out.push('-- U+00A0 and U+FEFF among them, and a length counts them. In a database');
    out.push('-- encoded otherwise a pattern and char_length() read bytes, and the same constraints refuse what');
    out.push('-- their rules admit, with every statement below installed. So this file installs into UTF8');
    out.push('-- alone, and says so before it makes anything.');
    out.push('DO $do$ BEGIN');
    out.push('    IF current_setting(\'server_encoding\') <> \'UTF8\' THEN');
    out.push('        RAISE EXCEPTION \'ddl.sql installs into a UTF8 database, and this one is %\', current_setting(\'server_encoding\');');
    out.push('    END IF;');
    out.push('END $do$;');
    out.push('');
    out.push('-- pgvector lives in a schema the extensions have to themselves, which grants.sql gives every service\'s role USAGE on:');
    out.push('-- not public, which grants.sql closes to PUBLIC and a USAGE would reopen, nor a service\'s, which a second service with');
    out.push('-- vectors would have to read through a grant across schemas, which gate 7 refuses. Where pgvector is held already, CREATE EXTENSION IF NOT');
    out.push('-- EXISTS does nothing: held elsewhere, the first table with a vector would fail on a type that is not there, and say no more. So this');
    out.push('-- file stops first and says where pgvector is and where it belongs. It moves nothing it did not make: the database\'s owner decides.');
    out.push('DO $do$');
    out.push('DECLARE');
    out.push('    held_in text;');
    out.push('BEGIN');
    out.push('    SELECT n.nspname INTO held_in');
    out.push('      FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace');
    out.push('     WHERE e.extname = \'vector\';');
    out.push(`    IF held_in <> '${EXTENSIONS}' THEN`);
    out.push(`        RAISE EXCEPTION 'pgvector is installed in schema % of this database, where ddl.sql needs it in schema ${EXTENSIONS}', held_in`);
    out.push(`            USING HINT = 'ddl.sql moves nothing it did not make: move pgvector to schema ${EXTENSIONS} yourself, `
        + `if nothing else in this database needs it where it is, or install into a database that does not hold it.';`);
    out.push('    END IF;');
    out.push('END $do$;');
    out.push(`CREATE SCHEMA IF NOT EXISTS ${q(EXTENSIONS)};`);
    out.push(`CREATE EXTENSION IF NOT EXISTS vector SCHEMA ${q(EXTENSIONS)};   -- pgvector >= 0.8.0, for the iterative scans set below; tools/db/postgres.Dockerfile pins it`);
    out.push('');
    out.push('-- pg_textsearch, BM25 in the database, lives beside it: the extension has a composite type, and Postgres makes none in');
    out.push('-- pg_catalog but under allow_system_table_mods, which no installation is asked to set. Its planner hooks find its types and');
    out.push('-- operators by the extension\'s own schema, whatever the session\'s path. Its library is preloaded by the server');
    out.push('-- (shared_preload_libraries), without which CREATE EXTENSION refuses.');
    out.push('DO $do$');
    out.push('DECLARE');
    out.push('    held_in text;');
    out.push('BEGIN');
    out.push('    SELECT n.nspname INTO held_in');
    out.push('      FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace');
    out.push(`     WHERE e.extname = '${TEXTSEARCH}';`);
    out.push(`    IF held_in <> '${EXTENSIONS}' THEN`);
    out.push(`        RAISE EXCEPTION 'pg_textsearch is installed in schema % of this database, where ddl.sql needs it in schema ${EXTENSIONS}', held_in`);
    out.push('            USING HINT = \'ddl.sql moves nothing it did not make, and the extension is not relocatable: install into a database that does not hold it.\';');
    out.push('    END IF;');
    out.push(`    IF (regexp_match(current_setting('pg_textsearch.library_version', true), '^([0-9]+)[.]([0-9]+)'))::integer[] < ARRAY[1, 7] THEN`);
    out.push('        RAISE EXCEPTION \'the server runs pg_textsearch %, where ddl.sql needs 1.7.0 or later: install the version tools/db/textsearch.sh pins, restart the server, then start again\', current_setting(\'pg_textsearch.library_version\');');
    out.push('    END IF;');
    out.push('END $do$;');
    out.push(`CREATE EXTENSION IF NOT EXISTS ${TEXTSEARCH} SCHEMA ${q(EXTENSIONS)};   -- 1.7.0, built from its pinned archive (tools/db/textsearch.sh)`);
    out.push('');
    for (const s of schemas) out.push(`CREATE SCHEMA IF NOT EXISTS ${q(s)};`);
    out.push('');
    out.push('-- Set on the database, for every session whatever role it runs as, SET ROLE and the oracle of gate 13 included, which');
    out.push('-- sets nothing: pgvector 0.8.0\'s iterative index scans, since with HNSW and the default ef_search');
    out.push('-- of 40 a filter selecting 10% of rows returns about 4 results, and this schema filters heavily; and the search path by');
    out.push('-- which a session that sets none, psql by hand among them, finds both extensions\' types, functions and operators. The');
    out.push('-- services\' sessions set their own, the catalog\'s alone, and their statements write such a name with its schema.');
    out.push('-- ALTER DATABASE needs a name, and takes no CURRENT_DATABASE: format() with current_database() names this one in plain SQL.');
    out.push('DO $do$ BEGIN');
    out.push(`    EXECUTE format('ALTER DATABASE %I SET hnsw.iterative_scan = %L', current_database(), 'relaxed_order');`);
    out.push(`    EXECUTE format('ALTER DATABASE %I SET search_path = ${SEARCH_PATH}', current_database());`);
    out.push(`    EXECUTE format('ALTER DATABASE %I SET jit = off', current_database());   -- as the client sets it: a pooler may not carry its setting`);
    out.push('END $do$;');
    out.push('-- ALTER DATABASE reaches the next session and not this one. This session keeps the catalog\'s path for everything it');
    out.push('-- makes below: a CHECK, an index and a default bind the functions and the operators they call by the path of the');
    out.push('-- session that makes them, where one of an exact type made beforehand in a schema that path names, an @> on text[] or');
    out.push('-- a >= of a numeric and an integer, would stand for the catalog\'s. So the statements below');
    out.push('-- name pgvector\'s types and operator classes with its schema.');
    out.push(`SET search_path TO ${OWN_PATH};`);
    out.push('');

    // The functions the CHECKs call, in the order the caller hands them over, ahead of every CREATE TABLE because a CHECK
    // cannot name a function that does not exist yet. Copied in VERBATIM rather than built out of a JavaScript string: SQL
    // that passes through a template literal on its way into the DDL loses a backslash.
    for (const f of input.functions) {
        out.push(f.trimEnd());
        out.push('');
    }

    // The sequences, before the tables whose defaults take from them: of their one form (SEQUENCE_FORM), the grants their owner's.
    const sequences = emittedSequences(source);
    for (const seq of sequences) {
        out.push(`CREATE SEQUENCE ${q(seq.schema)}.${q(seq.name)} AS bigint INCREMENT BY ${SEQUENCE_FORM.increment} MINVALUE ${SEQUENCE_FORM.minValue} `
            + `MAXVALUE ${SEQUENCE_FORM.maxValue} START WITH ${SEQUENCE_FORM.startWith} CACHE ${SEQUENCE_FORM.cache} NO CYCLE;`);
    }
    if (sequences.length) out.push('');

    const fkStatements: string[] = [];
    for (const t of tables) {
        const { cfg } = t;
        const full = `${q(t.schema)}.${q(t.name)}`;
        out.push(`CREATE TABLE ${full} (`);
        const parts: string[] = [];
        for (const c of cfg.columns) {
            let line = `    ${q(c.name)} ${c.getSQLType()}`;
            if (c.notNull) line += ' NOT NULL';
            if (c.hasDefault && c.default !== undefined) line += ` DEFAULT ${sqlOf(defaultOf(c, t))}`;
            if (c.generated !== undefined) line += ` GENERATED ALWAYS AS (${sqlOf(generationOf(c, t))}) STORED`;
            parts.push(line);
        }
        const pkCols = primaryKeyOf(t);
        if (pkCols.length) parts.push(`    CONSTRAINT ${q(`${t.name}_pk`)} PRIMARY KEY (${pkCols.map(q).join(', ')})`);
        for (const u of cfg.uniqueConstraints ?? []) {
            parts.push(`    CONSTRAINT ${q(u.name ?? `${t.name}_uq`)} UNIQUE (${u.columns.map((c) => q(c.name)).join(', ')})`);
        }
        for (const c of cfg.checks ?? []) {
            parts.push(`    CONSTRAINT ${q(c.name)} CHECK (${sqlOf(written(c.value, t, 'expression'))})`);
        }
        out.push(parts.join(',\n'));
        const partition = partitioned.get(t.name);
        out.push(partition === undefined ? ');' : `) PARTITION BY ${partition};`);
        out.push('');

        // Foreign keys go last, in one pass, so creation order never matters.
        for (const fk of cfg.foreignKeys ?? []) {
            const ref = fk.reference();
            const target = getTableConfig(ref.foreignTable);
            fkStatements.push(
                `ALTER TABLE ${full} ADD CONSTRAINT ${q(fk.getName())}\n`
                + `    FOREIGN KEY (${ref.columns.map((c) => q(c.name)).join(', ')})\n`
                + `    REFERENCES ${q(target.schema ?? 'public')}.${q(target.name)} (${ref.foreignColumns.map((c) => q(c.name)).join(', ')})`
                + `${fk.onDelete ? ` ON DELETE ${fk.onDelete.toUpperCase()}${setNullList(fk.onDelete, ref.columns, new Set(pkCols))}` : ''};`,
            );
        }
    }

    out.push('-- Indexes. An index enters with the query of this repository it serves and a test that pins its plan. A partial index');
    out.push('-- declared beside its leading column\'s own index leaves that index as it is.');
    for (const t of tables) {
        for (const ix of t.cfg.indexes) {
            const c = ix.config;
            // An index key is either a column, which carries its name, or a SQL expression, the entry
            // being the SQL object itself. An operator class, an order or a NULLs placement on a column
            // key is refused above, so a column key renders as its name.
            const cols = c.columns.map((col) => (is(col, IndexedColumn) ? q(col.name ?? '') : sqlOf(written(col, t, 'expression')))).join(', ');
            const using = c.method && c.method !== 'btree' ? ` USING ${c.method}` : '';
            const where = c.where ? ` WHERE ${sqlOf(written(c.where, t, 'expression'))}` : '';
            out.push(`CREATE ${c.unique ? 'UNIQUE ' : ''}INDEX ${q(c.name ?? '')} ON ${q(t.schema)}.${q(t.name)}${using} (${cols})${where};`);
        }
    }
    out.push('');

    // A schema with no column its kinds withhold, as the oracle's cases are, writes no section at all.
    const withheld = tables.flatMap((t) => {
        const { columns, keys } = unsampledOf(t);
        return [...(columns.length ? [`ALTER TABLE ${q(t.schema)}.${q(t.name)} ${columns.map((c) => `ALTER COLUMN ${q(c)} SET STATISTICS 0`).join(', ')};`] : []),
            ...keys.map((k) => `ALTER INDEX ${q(t.schema)}.${q(k.index)} ALTER COLUMN ${k.position} SET STATISTICS 0;`)];
    });
    if (withheld.length > 0) {
        out.push('-- Statistics. ANALYZE keeps a sample of a column\'s values in pg_statistic, past their rows\' deletion and for every reader of');
        out.push('-- the table: a column whose values no sample may hold (services/core/src/schema/columns.ts, SAMPLED_KINDS) has its target 0,');
        out.push('-- and so has an index\'s key that reads one; a Space\'s leaves take their parents\' (services/core/db/space_lexicon.sql).');
        out.push(...withheld, '');
    }

    // Foreign keys come AFTER the indexes, not before. Drizzle's `uniqueIndex()` lands in
    // cfg.indexes rather than cfg.uniqueConstraints, so a table's non-partial UNIQUE is a
    // CREATE UNIQUE INDEX down here and not a constraint up in the CREATE TABLE. Postgres lets
    // a unique INDEX back a foreign key, but only one that already exists. The deferred keys
    // below come after the indexes too.
    out.push('-- Foreign keys, applied after every table and index exists so load order is irrelevant.');
    out.push(...fkStatements.sort());
    out.push('');

    // The keys two tables hold of each other, the keys that name a version, and those between two tables one cascade takes, out of the Drizzle tables,
    // where a cycle makes TypeScript infer `any` for both and DEFERRABLE has no form: a pair is written in one transaction -- a document's
    // row and its passages, at a version's first stage --, or a cascade takes both tables in one statement, its triggers in an order
    // nothing declared holds (tools/db/deletes.sql), so each is DEFERRABLE INITIALLY DEFERRED, checked at COMMIT; its note says which.
    if (input.deferred.length) {
        out.push('-- Deferred foreign keys: checked at COMMIT, not per statement; each note says why.');
        for (const d of input.deferred.slice().sort((a, b) => (a.name < b.name ? -1 : 1))) {
            // deferredFaults has refused, above, a table or a column that does not exist.
            const owner = tables.find((t) => t.name === d.table)!;
            const target = tables.find((t) => t.name === d.ref_table)!;
            const keyColumns = d.columns.map((n) => owner.cfg.columns.find((c) => c.name === n)!);
            out.push(`-- ${d.note}`);
            out.push(
                `ALTER TABLE ${q(owner.schema)}.${q(owner.name)} ADD CONSTRAINT ${q(d.name)}\n`
                + `    FOREIGN KEY (${d.columns.map(q).join(', ')})\n`
                + `    REFERENCES ${q(target.schema)}.${q(target.name)} (${d.ref_columns.map(q).join(', ')})`
                + `${d.on_delete !== 'no action' ? ` ON DELETE ${d.on_delete.toUpperCase()}${setNullList(d.on_delete, keyColumns, new Set(primaryKeyOf(owner)))}` : ''}\n`
                + '    DEFERRABLE INITIALLY DEFERRED;',
            );
        }
    }
    // The constraint triggers, which Drizzle cannot declare either: a row checked at COMMIT against
    // another table's row, where no key can compare with a value the other row holds now
    // (deferred-triggers.json). Last, since each names its table and the function the DDL made
    // first, among the SQL functions handed over.
    if (triggers.length) {
        if (input.deferred.length) out.push('');
        out.push('-- Deferred constraint triggers: a row checked at COMMIT against another table\'s row, which no key can hold.');
        for (const d of triggers.slice().sort((a, b) => (a.name < b.name ? -1 : 1))) {
            // triggerFaults has refused, above, a table that does not exist.
            const owner = tables.find((t) => t.name === d.table)!;
            // The event with its AFTER: a verb alone is what the census of the killers reads as a write whose table comes later.
            const after = d.event === 'insert' ? 'AFTER INSERT' : d.event === 'update' ? 'AFTER UPDATE' : 'AFTER DELETE';
            out.push(`-- ${d.note}`);
            out.push(
                `CREATE CONSTRAINT TRIGGER ${q(d.name)} ${after} ON ${q(owner.schema)}.${q(owner.name)}\n`
                + `    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (${d.when})\n`
                + `    EXECUTE FUNCTION ${q(owner.schema)}.${q(d.function)}();`,
            );
        }
    }
    // Everything is made: the file leaves its session on the path every session of the database
    // gets, as it left it before it made its objects under the catalog's alone. A client that goes on
    // in the session after the file -- the suites' scratch database sends it and then their own
    // statements on one connection -- names pgvector's types and functions through that path.
    if (input.deferred.length || triggers.length) out.push('');
    out.push('-- Everything is made: the session is left on the path every session of the database gets, for a');
    out.push('-- client that goes on in it after this file and names the extensions\' types and functions.');
    out.push(`SET search_path TO ${SEARCH_PATH};`);
    out.push('');
    return `${out.join('\n')}\n`;
}

/** services/core/db/grants.sql: one role per schema, and no grant across schemas. */
export function emitGrants(source: Record<string, unknown> = schema): string {
    const tables = emittedTables(source);
    const schemas = [...new Set(tables.map((t) => t.schema))].sort();
    const g: string[] = [];
    g.push('-- Emitted with ddl.sql from the schema in services/core/src/schema/ by ./tools/emit-ddl.');
    g.push('-- Do not edit: gate 15 (./tools/check-ddl) refuses grants that are not the emission. The');
    g.push('-- half of the service boundary that a developer cannot route around.');
    g.push('--');
    g.push('-- Postgres enforces table ownership: one schema per service, two roles per service -- the');
    g.push('-- schema\'s owner and the role the service runs as --, no cross-schema grant. A lint is worked');
    g.push('-- around with an import; a missing GRANT is not.');
    g.push('--');
    g.push('-- .dependency-cruiser.cjs at the repo root is the lint half. Both, or neither works.');
    g.push('');
    g.push('-- Two roles per service. The schema\'s owner, which nothing logs in as, holds the schema: an owner may drop or');
    g.push('-- create anything in it, whoever owns what is there, so the role the service runs as owns nothing, and a process');
    g.push('-- that is taken over cannot drop the tables it uses. That role holds USAGE on the schema and the four privileges on');
    g.push('-- its tables, and MAINTAIN, with which it vacuums and analyzes what a deletion touched and rebuilds its Spaces\' index of');
    g.push('-- words; a table made later reaches it whether the installing role makes it, as this install does, or the schema\'s');
    g.push('-- owner does.');
    g.push('');
    for (const s of schemas) {
        const owner = q(`svc_${s}_owner`);
        const role = q(`svc_${s}`);
        g.push(`-- ${s}: owns ${tables.filter((t) => t.schema === s).length} tables`);
        g.push(`CREATE ROLE ${owner} NOINHERIT NOLOGIN;`);
        g.push(`CREATE ROLE ${role} NOINHERIT LOGIN;`);
        g.push(`ALTER SCHEMA ${q(s)} OWNER TO ${owner};`);
        g.push(`GRANT USAGE ON SCHEMA ${q(s)} TO ${role};`);
        g.push(`GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON ALL TABLES IN SCHEMA ${q(s)} TO ${role};`);
        g.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${q(s)} GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON TABLES TO ${role};`);
        g.push(`ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA ${q(s)} GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON TABLES TO ${role};`);
        g.push(`GRANT USAGE ON SCHEMA ${q(EXTENSIONS)} TO ${role};`);
        // A sequence is the schema's owner's; the role takes its values, USAGE, and never sets one, which UPDATE and its owner may.
        for (const seq of emittedSequences(source).filter((x) => x.schema === s)) {
            g.push(`ALTER SEQUENCE ${q(s)}.${q(seq.name)} OWNER TO ${owner};`);
            g.push(`GRANT USAGE ON SEQUENCE ${q(s)}.${q(seq.name)} TO ${role};`);
        }
        g.push('');
    }
    g.push('-- No cross-schema grant is issued: a service that needs another service\'s data calls that service, and a query');
    g.push('-- that has to span two schemas says the two are one deployable, never a GRANT here. USAGE on extensions is none:');
    g.push('-- that schema holds the types, functions and operators of pgvector and pg_textsearch and no service\'s data, and a role');
    g.push('-- without it cannot name one in a query (ddl.sql says why they have a schema of their own).');
    g.push('REVOKE ALL ON SCHEMA public FROM PUBLIC;');
    g.push('');
    return `${g.join('\n')}\n`;
}
