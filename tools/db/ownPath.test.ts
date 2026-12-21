// Every SQL file gate 13 runs resolves its own names in the catalog alone, from its first statement to its last: it sets search_path to
// pg_catalog and pg_temp first -- for its session, or, in a file that opens a transaction, for the transaction --, as gate 13's oracle does in each
// of its psql calls. A lexer, not a parser, reads what follows: each form that changes the path, at every position and inside every string to
// any depth, is refused unless it sets the file's own or is a shadow declared below, found as often as declared and closed. What no lexer sees
// -- a statement assembled at run time, a function made elsewhere, a branch not taken -- is held below as unseen.
// @lesson -- a function of the same name and of an exact type, made in a schema the path names, is chosen over pg_catalog's in a file's own
// statements as in a CHECK: a cardinality(text[]) answering 0 has a file whose last word is a count of its failures pass with every case disagreeing.
// @lesson -- a reading that strips comments a line at a time and knows a short list of statements lets `DISCARD ALL;` through, as it does
// `/* reset */ RESET search_path;`, a SET in a DO body and psql's \gexec at the end of a line.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { audit, OWN_PATH, POLICY, type Psql, type Unit } from './oracle.ts';

const REPO = join(import.meta.dirname, '..', '..');

/** The SQL files tools/db/check.ts runs with psql, as it names them. */
function filesGate13Runs(): string[] {
    const source = readFileSync(join(REPO, 'tools/db/check.ts'), 'utf8');
    return [...new Set([...source.matchAll(/'(tools\/db\/[a-z-]+\.sql)'/g)].map((m) => m[1]))].sort();
}

/** The path each file sets for itself, as this reading compares paths: its schemas, in order. */
const OWN = ['pg_catalog', 'pg_temp'];

/** The one psql command a file may run. */
const ON_ERROR_STOP = '\\set ON_ERROR_STOP on';

/** A path a file sets after its own on purpose, written as this reading writes the change, and why. */
type Shadow = { change: string; why: string };

/**
 * The shadows each file declares: a path it sets to show that its own defeats a function, an operator or a
 * type made where that path looks first, each for its transaction alone, and set back inside its window.
 */
const DECLARED: Record<string, Shadow[]> = {
    'tools/db/lists.sql': [
        {
            change: "set_config('search_path', 'lists_shadow, pg_catalog, pg_temp', true)",
            why: 'core.all_distinct(text[]) under a path that names a cardinality(text[]) answering 0 before the catalog, beside a twin of its body made without the pin',
        },
        {
            change: "set_config('search_path', 'lists_shadow, pg_catalog, pg_temp', true)",
            why: 'core.all_match under a path that names a char_length(text) and an operator <@ (integer, int4range) before the catalog',
        },
        {
            change: "set_config('search_path', 'pg_catalog, lists_shadow, pg_temp', true)",
            why: 'the same shadows named after the catalog, where the operator of the exact types is still chosen over the polymorphic one',
        },
        {
            change: "set_config('search_path', 'pg_catalog', true)",
            why: 'a path that does not name pg_temp, which is then searched first for a type, with a domain pg_temp.text made',
        },
    ],
    'tools/db/type-contract.sql': [
        {
            change: "set_config('search_path', 'type_contract_shadow, pg_catalog, pg_temp', true)",
            why: 'core.type_contract_ok under a path that names a ~(text, text) answering true before the catalog, beside a twin of its body made without the pin',
        },
        {
            change: "set_config('search_path', 'pg_catalog, type_contract_shadow, pg_temp', true)",
            why: 'the same schema named after the catalog, where its ||(text[], text) of the exact types is still chosen over the polymorphic one',
        },
        {
            change: "set_config('search_path', 'pg_catalog', true)",
            why: 'a path that does not name pg_temp, which is then searched first for a type, with a domain pg_temp.text made',
        },
    ],
    'tools/db/value-subjects.sql': [
        {
            change: "set_config('search_path', 'value_subjects_shadow, pg_catalog, pg_temp', true)",
            why: 'core.value_subjects_ok under a path that names a !~(text, text) answering false before the catalog, beside a twin of its body made without the pin',
        },
        {
            change: "set_config('search_path', 'pg_catalog, value_subjects_shadow, pg_temp', true)",
            why: 'the same schema named after the catalog, where its ||(text[], text) of the exact types is still chosen over the polymorphic one',
        },
        {
            change: "set_config('search_path', 'pg_catalog', true)",
            why: 'a path that does not name pg_temp, which is then searched first for a type, with a domain pg_temp.text made',
        },
    ],
    'tools/db/tags-hold.sql': [
        {
            change: "set_config('search_path', 'tags_hold_shadow, pg_catalog, pg_temp', true)",
            why: 'core.tags_hold under a path that names a ~(text, text) answering false before the catalog, beside a twin of its body made without the pin',
        },
        {
            change: "set_config('search_path', 'pg_catalog', true)",
            why: 'a path that does not name pg_temp, which is then searched first for a type, with a domain pg_temp.text made',
        },
    ],
    'tools/db/unit-key.sql': [
        {
            change: "set_config('search_path', 'unit_key_shadow, pg_catalog, pg_temp', true)",
            why: 'core.ascending_set under a path that names a >(text, text) answering true before the catalog, beside a twin of its body made without the pin',
        },
        {
            change: "set_config('search_path', 'unit_key_shadow, pg_catalog, pg_temp', true)",
            why: 'the same schema holding a jsonb_typeof(jsonb) answering array, beside a twin of its own',
        },
        {
            change: "set_config('search_path', 'unit_key_shadow, pg_catalog, pg_temp', true)",
            why: 'the same schema holding a collation "C" made from the cluster\'s libc collation of en_US, beside a twin of its own',
        },
    ],
};

/** A token: a name folded as Postgres folds it, a quoted name, a string's value, a psql command, or a character. */
type Token = { kind: 'name' | 'quoted' | 'string' | 'psql' | 'symbol'; text: string; dollar?: boolean };

const SPACE = ' \t\n\r\f\v';

/** A name as Postgres folds an unquoted one and compares a setting's: ASCII letters to lower case, nothing else. */
function fold(s: string): string {
    return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

function nameStart(c: string): boolean {
    return /^[A-Za-z_]$/.test(c) || c.charCodeAt(0) >= 128;
}

function namePart(c: string): boolean {
    return nameStart(c) || /^[0-9$]$/.test(c);
}

/** Where the line that holds position i ends. */
function lineEnd(sql: string, i: number): number {
    const end = sql.indexOf('\n', i);
    return end === -1 ? sql.length : end;
}

/** Where the block comment that opens at i closes, nested as Postgres nests them; the text's end if it never does. */
function blockEnd(sql: string, i: number): number {
    let depth = 0;
    while (i < sql.length) {
        if (sql.startsWith('/*', i)) {
            depth++;
            i += 2;
        } else if (sql.startsWith('*/', i)) {
            depth--;
            i += 2;
            if (depth === 0) return i;
        } else i++;
    }
    return sql.length;
}

/** Where what follows i starts, past whitespace and comments. */
function skipSpace(sql: string, i: number): number {
    for (;;) {
        while (i < sql.length && SPACE.includes(sql[i])) i++;
        if (sql.startsWith('--', i)) i = lineEnd(sql, i);
        else if (sql.startsWith('/*', i)) i = blockEnd(sql, i);
        else return i;
    }
}

/** Where a string closed just before i opens again, past spaces and -- comments holding a newline at least; or -1. */
function continued(sql: string, i: number): number {
    let j = i;
    let newline = false;
    for (;;) {
        if (j < sql.length && SPACE.includes(sql[j])) newline = newline || sql[j] === '\n' || sql[j] === '\r';
        else if (!sql.startsWith('--', j)) return newline && sql[j] === "'" ? j : -1;
        j = sql.startsWith('--', j) ? lineEnd(sql, j) : j + 1;
    }
}

/**
 * The string that opens with the quote at i: its text, '' read as one quote, and where it ends. With escapes,
 * a backslash and the character after it are kept for unescape(), and '' is kept as an escaped quote.
 */
function quoted(sql: string, i: number, escapes: boolean): { raw: string; end: number } {
    let raw = '';
    let j = i + 1;
    while (j < sql.length) {
        const c = sql[j];
        if (escapes && c === '\\') {
            raw += sql.slice(j, j + 2);
            j += 2;
        } else if (c === "'" && sql[j + 1] === "'") {
            raw += escapes ? "\\'" : "'";
            j += 2;
        } else if (c === "'") {
            const next = continued(sql, j + 1);
            if (next === -1) return { raw, end: j + 1 };
            j = next + 1;
        } else {
            raw += c;
            j++;
        }
    }
    return { raw, end: j };
}

/** The quoted name that opens with the double quote at i: its text, "" read as one quote, where it ends, and whether it closes. */
function quotedName(sql: string, i: number): { raw: string; end: number; closed: boolean } {
    let raw = '';
    let j = i + 1;
    while (j < sql.length) {
        if (sql[j] === '"' && sql[j + 1] === '"') {
            raw += '"';
            j += 2;
        } else if (sql[j] === '"') return { raw, end: j + 1, closed: true };
        else raw += sql[j++];
    }
    return { raw, end: j, closed: false };
}

/** The value of an E'...' string's text: its backslash escapes read as Postgres reads them. */
function unescape(raw: string): string {
    const simple: Record<string, number> = { b: 8, f: 12, n: 10, r: 13, t: 9 };
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        if (raw[i] !== '\\') {
            out += raw[i];
            continue;
        }
        const c = raw[++i] ?? '';
        const rest = raw.slice(i + 1);
        const octal = /^[0-7]{1,3}/.exec(raw.slice(i));
        const hex = c === 'x' ? /^[0-9A-Fa-f]{1,2}/.exec(rest) : null;
        const wide = c === 'u' ? /^[0-9A-Fa-f]{4}/.exec(rest) : c === 'U' ? /^[0-9A-Fa-f]{8}/.exec(rest) : null;
        if (c in simple) out += String.fromCharCode(simple[c]);
        else if (octal) {
            out += String.fromCharCode(parseInt(octal[0], 8) & 255);
            i += octal[0].length - 1;
        } else if (hex) {
            out += String.fromCharCode(parseInt(hex[0], 16));
            i += hex[0].length;
        } else if (wide) {
            const point = parseInt(wide[0], 16);
            out += point <= 0x10ffff ? String.fromCodePoint(point) : '';
            i += wide[0].length;
        } else out += c;
    }
    return out;
}

/** The value of a U&'...' string or a U&"..." name, read with the escape character its UESCAPE names. */
function unicode(raw: string, escape: string): string {
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        if (raw[i] !== escape) {
            out += raw[i];
            continue;
        }
        if (raw[i + 1] === escape) {
            out += escape;
            i++;
            continue;
        }
        const plus = raw[i + 1] === '+';
        const digits = (plus ? /^[0-9A-Fa-f]{6}/ : /^[0-9A-Fa-f]{4}/).exec(raw.slice(i + (plus ? 2 : 1)));
        if (digits === null) {
            out += raw[i];
            continue;
        }
        const point = parseInt(digits[0], 16);
        out += point <= 0x10ffff ? String.fromCodePoint(point) : '';
        i += (plus ? 1 : 0) + digits[0].length;
    }
    return out;
}

/** The escape character the UESCAPE clause after i names, and where the clause ends; a backslash and i if none does. */
function uescape(sql: string, i: number): { escape: string; end: number } {
    const at = skipSpace(sql, i);
    if (fold(sql.slice(at, at + 7)) !== 'uescape' || namePart(sql[at + 7] ?? '')) return { escape: '\\', end: i };
    const open = skipSpace(sql, at + 7);
    if (sql[open] !== "'") return { escape: '\\', end: i };
    const s = quoted(sql, open, false);
    return { escape: s.raw.length === 1 ? s.raw : '\\', end: s.end };
}

/** The dollar-quote tag that opens at i, $$ or $name$, or null: $1 is a parameter. */
function dollarTag(sql: string, i: number): string | null {
    let j = i + 1;
    if (nameStart(sql[j] ?? '')) {
        j++;
        while (j < sql.length && namePart(sql[j]) && sql[j] !== '$') j++;
    }
    return sql[j] === '$' ? sql.slice(i, j + 1) : null;
}

/**
 * The tokens of a SQL text. psql's commands are read in the text a file is (`top`): in a string's value lexed
 * again, a backslash is a character, as it is to the server.
 */
function lex(sql: string, top: boolean): Token[] {
    const out: Token[] = [];
    let i = 0;
    while (i < sql.length) {
        const c = sql[i];
        const lower = fold(c);
        if (SPACE.includes(c)) {
            i++;
        } else if (sql.startsWith('--', i)) {
            i = lineEnd(sql, i);
        } else if (sql.startsWith('/*', i)) {
            i = blockEnd(sql, i);
        } else if (c === '\\' && top) {
            const end = lineEnd(sql, i);
            out.push({ kind: 'psql', text: sql.slice(i, end).trim() });
            i = end;
        } else if (c === "'" || ('bnx'.includes(lower) && sql[i + 1] === "'")) {
            const s = quoted(sql, c === "'" ? i : i + 1, false);
            out.push({ kind: 'string', text: s.raw });
            i = s.end;
        } else if (lower === 'e' && sql[i + 1] === "'") {
            const s = quoted(sql, i + 1, true);
            out.push({ kind: 'string', text: unescape(s.raw) });
            i = s.end;
        } else if (lower === 'u' && sql[i + 1] === '&' && (sql[i + 2] === "'" || sql[i + 2] === '"')) {
            const string = sql[i + 2] === "'";
            const s = string ? quoted(sql, i + 2, false) : quotedName(sql, i + 2);
            const u = uescape(sql, s.end);
            out.push({ kind: string ? 'string' : 'quoted', text: unicode(s.raw, u.escape) });
            i = u.end;
        } else if (c === '"') {
            const s = quotedName(sql, i);
            out.push({ kind: 'quoted', text: s.raw });
            i = s.end;
        } else if (c === '$' && dollarTag(sql, i) !== null) {
            const tag = dollarTag(sql, i)!;
            const close = sql.indexOf(tag, i + tag.length);
            out.push({ kind: 'string', text: sql.slice(i + tag.length, close === -1 ? sql.length : close), dollar: true });
            i = close === -1 ? sql.length : close + tag.length;
        } else if (nameStart(c)) {
            let j = i + 1;
            while (j < sql.length && namePart(sql[j])) j++;
            out.push({ kind: 'name', text: fold(sql.slice(i, j)) });
            i = j;
        } else if (c === '$') {
            // A parameter, $1, or a $ that opens no dollar quote, which Postgres reads alone before what follows.
            let j = i + 1;
            while (j < sql.length && /^[0-9]$/.test(sql[j])) j++;
            out.push({ kind: 'symbol', text: sql.slice(i, j) });
            i = j;
        } else if (/^[0-9]$/.test(c) || (c === '.' && /^[0-9]$/.test(sql[i + 1] ?? ''))) {
            let j = i + 1;
            while (j < sql.length && /^[0-9A-Za-z_.]$/.test(sql[j])) j++;
            out.push({ kind: 'symbol', text: sql.slice(i, j) });
            i = j;
        } else {
            out.push({ kind: 'symbol', text: c });
            i++;
        }
    }
    return out;
}

/**
 * A file's statements, split on ; outside parentheses, as psql splits them before it sends one, and the psql
 * commands it runs, wherever they stand: a command splits nothing.
 */
function statements(sql: string): { list: Token[][]; psql: string[] } {
    const list: Token[][] = [];
    const psql: string[] = [];
    let current: Token[] = [];
    let depth = 0;
    for (const t of lex(sql, true)) {
        if (t.kind === 'psql') psql.push(t.text);
        else if (t.kind === 'symbol' && t.text === ';' && depth === 0) {
            if (current.length > 0) list.push(current);
            current = [];
        } else {
            if (t.kind === 'symbol' && t.text === '(') depth++;
            if (t.kind === 'symbol' && t.text === ')' && depth > 0) depth--;
            current.push(t);
        }
    }
    if (current.length > 0) list.push(current);
    return { list, psql };
}

/** A statement, or a piece of one, as the messages print it. */
function show(tokens: Token[]): string {
    const text = tokens.map((t) => (t.kind === 'quoted' ? `"${t.text}"` : t.kind === 'string' ? (t.dollar ? `$$${t.text}$$` : `'${t.text}'`) : t.text));
    return text.join(' ').replace(/\s+/g, ' ').slice(0, 100);
}

function is(t: Token | undefined, kind: Token['kind'], text: string): boolean {
    return t !== undefined && t.kind === kind && t.text === text;
}

/** Whether a token names `text` as a setting is named: quoted or not, without case. */
function names(t: Token | undefined, text: string): boolean {
    return t !== undefined && (t.kind === 'name' || t.kind === 'quoted') && fold(t.text) === text;
}

/** A schema as a path prints it: bare when it can be, quoted otherwise. */
function schema(s: string): string {
    return /^[a-z_][a-z0-9_$]*$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`;
}

function same(a: string[] | null, b: string[]): boolean {
    return a !== null && a.length === b.length && a.every((s, i) => s === b[i]);
}

/** A change of the path: as a declaration writes it, as the file does, what it sets, and for how long. */
type Change = { key: string; text: string; target: string[] | null; scope: 'session' | 'transaction' | 'unknown' };

/** The schemas a SET of the path lists after TO or =, in order; null for DEFAULT, FROM CURRENT, or what is no list. */
function setList(tokens: Token[], j: number): string[] | null {
    if (!is(tokens[j], 'name', 'to') && !is(tokens[j], 'symbol', '=')) return null;
    const list: string[] = [];
    for (let k = j + 1; ; k += 2) {
        const t = tokens[k];
        if (t === undefined || !['name', 'quoted', 'string'].includes(t.kind)) return null;
        if (is(t, 'name', 'default')) return null;
        list.push(t.text);
        if (tokens[k + 1] === undefined || is(tokens[k + 1], 'symbol', ';')) return list;
        if (!is(tokens[k + 1], 'symbol', ',')) return null;
    }
}

/** The schemas a path's text lists, as Postgres splits it: quoted names kept, others folded; null if it is no list. */
function pathList(value: string): string[] | null {
    const list: string[] = [];
    let i = 0;
    const skip = () => {
        while (i < value.length && SPACE.includes(value[i])) i++;
    };
    skip();
    if (i === value.length) return list;
    for (;;) {
        if (value[i] === '"') {
            const s = quotedName(value, i);
            if (!s.closed) return null;
            list.push(s.raw);
            i = s.end;
        } else {
            const start = i;
            while (i < value.length && value[i] !== ',' && !SPACE.includes(value[i])) i++;
            if (i === start) return null;
            list.push(fold(value.slice(start, i)));
        }
        skip();
        if (i === value.length) return list;
        if (value[i] !== ',') return null;
        i++;
        skip();
    }
}

/** The change a SET, RESET or DISCARD of the path makes when it starts at tokens[i]; 'names' for SET NAMES; or null. */
function setStatement(tokens: Token[], i: number): Change | 'names' | null {
    if (!['set', 'reset', 'discard'].includes(tokens[i].kind === 'name' ? tokens[i].text : '')) return null;
    const end = tokens.findIndex((t, k) => k > i && is(t, 'symbol', ';'));
    const text = show(tokens.slice(i, end === -1 ? tokens.length : end));
    if (is(tokens[i], 'name', 'set')) {
        let k = i + 1;
        let scope: Change['scope'] = 'session';
        if (is(tokens[k], 'name', 'local')) {
            scope = 'transaction';
            k++;
        } else if (is(tokens[k], 'name', 'session')) k++;
        let target: string[] | null;
        if (names(tokens[k], 'search_path')) target = setList(tokens, k + 1);
        else if (is(tokens[k], 'name', 'schema')) target = tokens[k + 1]?.kind === 'string' ? [tokens[k + 1].text] : null;
        else return is(tokens[k], 'name', 'names') ? 'names' : null;
        const key = `SET ${scope === 'transaction' ? 'LOCAL ' : ''}search_path TO ${target === null ? '?' : target.map(schema).join(', ')}`;
        return { key, text, target, scope };
    }
    if (is(tokens[i], 'name', 'reset') && (names(tokens[i + 1], 'search_path') || names(tokens[i + 1], 'all'))) {
        return { key: names(tokens[i + 1], 'all') ? 'RESET ALL' : 'RESET search_path', text, target: null, scope: 'session' };
    }
    if (is(tokens[i], 'name', 'discard') && names(tokens[i + 1], 'all')) return { key: 'DISCARD ALL', text, target: null, scope: 'session' };
    return null;
}

/** The change a call of set_config that starts at tokens[i] makes, if its first argument is no string or names the path. */
function setConfig(tokens: Token[], i: number): Change | null {
    if (!names(tokens[i], 'set_config') || !is(tokens[i + 1], 'symbol', '(')) return null;
    const args: Token[][] = [[]];
    let depth = 1;
    let k = i + 2;
    for (; k < tokens.length; k++) {
        const t = tokens[k];
        if (is(t, 'symbol', '(')) depth++;
        if (is(t, 'symbol', ')') && --depth === 0) break;
        if (depth === 1 && is(t, 'symbol', ',')) args.push([]);
        else args[args.length - 1].push(t);
    }
    const text = show(tokens.slice(i, k + 1));
    const [setting, value, local] = args;
    if (setting.length !== 1 || setting[0].kind !== 'string') return { key: 'set_config(?)', text, target: null, scope: 'unknown' };
    if (fold(setting[0].text).trim() !== 'search_path') return null;
    const target = value?.length === 1 && value[0].kind === 'string' ? pathList(value[0].text) : null;
    const scope = local?.length === 1 && is(local[0], 'name', 'true') ? 'transaction' : local?.length === 1 && is(local[0], 'name', 'false') ? 'session' : 'unknown';
    const key = `set_config('search_path', ${target === null ? '?' : `'${target.map(schema).join(', ')}'`}, ${{ transaction: 'true', session: 'false', unknown: '?' }[scope]})`;
    return { key, text, target, scope };
}

/** A change found, in source order, with the strings it stands in (outermost first) and its statement's place. */
type Found = { change: Change; strings: number[]; statement: number };

/**
 * Everything in a file this reading weighs: its statements and psql commands, every change of the path at every
 * position, inside every string to any depth, in source order; the settings a string is read by, named; and
 * how many statements, bodies and other strings it read.
 */
function survey(sql: string) {
    const { list, psql } = statements(sql);
    const found: Found[] = [];
    const readBy: string[] = [];
    const counts = { statements: list.length, bodies: 0, literals: 0 };
    let strings = 0;
    const visit = (tokens: Token[], within: number[], statement: number) => {
        tokens.forEach((t, i) => {
            const set = setStatement(tokens, i);
            if (set === 'names') readBy.push('SET NAMES');
            for (const change of [set === 'names' ? null : set, setConfig(tokens, i)]) {
                if (change !== null) found.push({ change, strings: within, statement });
            }
            if (names(t, 'standard_conforming_strings') || names(t, 'client_encoding')) readBy.push(fold(t.text));
            if (t.kind === 'string') {
                counts[t.dollar ? 'bodies' : 'literals']++;
                visit(lex(t.text, false), [...within, strings++], statement);
            }
        });
    };
    list.forEach((s, k) => visit(s, [], k));
    const atomic = list.filter((s) => s.some((t, i) => is(t, 'name', 'begin') && is(s[i + 1], 'name', 'atomic')));
    return { list, psql, found, readBy, atomic, counts };
}

/** The words of a statement, its strings and characters each a placeholder. */
function words(st: Token[] | undefined): string {
    return (st ?? []).map((t) => (t.kind === 'name' ? t.text : `<${t.kind}>`)).join(' ');
}

/** Whether a statement ends the transaction it runs in: COMMIT, END, ROLLBACK, ABORT, AND CHAIN or not, PREPARE TRANSACTION. */
function endsTransaction(st: Token[] | undefined): boolean {
    return /^(commit|end|rollback|abort)( work| transaction)?( and( no)? chain)?$|^prepare transaction <string>$/.test(words(st));
}

function opensTransaction(st: Token[] | undefined): boolean {
    return /^(begin|start transaction)( |$)/.test(words(st));
}

/** Whether a statement is a file's own SET of the path, for its session or for its transaction, and nothing else. */
function ownSet(st: Token[] | undefined, scope: Change['scope']): boolean {
    const change = st === undefined || st.length === 0 ? null : setStatement(st, 0);
    return change !== null && change !== 'names' && change.scope === scope && same(change.target, OWN);
}

/** What a file runs before its first statement that sets the path: none, or the statements read until then. */
function beforeOwnPath(sql: string): { set: boolean; first: string } {
    const [first, second] = statements(sql).list;
    if (first === undefined) return { set: false, first: '(nothing)' };
    if (ownSet(first, 'session')) return { set: true, first: show(first) };
    if (words(first) === 'begin' && ownSet(second, 'transaction')) return { set: true, first: `${show(first)}; ${show(second)}` };
    return { set: false, first: show(first) };
}

/**
 * What a file runs after its own SET of the path that takes it, or a statement of it, off that path: the
 * faults, none for a file that stays on it. `declared` are the shadows the file sets on purpose.
 */
function leavesOwnPath(sql: string, declared: Shadow[] = []): string[] {
    const s = survey(sql);
    const faults: string[] = [];
    const transactional = words(s.list[0]) === 'begin' && ownSet(s.list[1], 'transaction');
    for (const p of s.psql) if (p !== ON_ERROR_STOP) faults.push(`runs psql's ${p}`);
    for (const r of s.readBy) faults.push(`names ${r}, which changed would have psql read the strings after it otherwise than this reading`);
    for (const st of s.atomic) faults.push(`holds a BEGIN ATOMIC body, which psql does not split on ; where this reading does: ${show(st)}`);
    const closed = (f: Found): boolean => {
        if (f.strings.length > 0) {
            const body = f.strings[f.strings.length - 1];
            return same(s.found.filter((g) => g.strings.includes(body)).at(-1)!.change.target, OWN);
        }
        if (transactional || f.change.scope !== 'transaction') return false;
        let k = f.statement - 1;
        while (k >= 0 && !endsTransaction(s.list[k]) && !opensTransaction(s.list[k])) k--;
        if (k < 0 || !opensTransaction(s.list[k])) return false;
        k = f.statement + 1;
        while (k < s.list.length && !endsTransaction(s.list[k]) && !opensTransaction(s.list[k])) k++;
        return endsTransaction(s.list[k]);
    };
    const unused = [...declared];
    for (const f of s.found) {
        if (same(f.change.target, OWN)) continue;
        const k = unused.findIndex((d) => d.change === f.change.key);
        if (k === -1) {
            faults.push(`changes the path: ${f.change.text}`);
            continue;
        }
        unused.splice(k, 1);
        if (!closed(f)) faults.push(`does not close a shadow it declares: ${f.change.text}`);
    }
    for (const d of unused) faults.push(`declares a shadow it does not set: ${d.change}`);
    if (transactional) {
        s.list.slice(2).forEach((st, i, rest) => {
            if (endsTransaction(st) && i !== rest.length - 1) faults.push(`ends the transaction its path was set for before its last statement: ${show(st)}`);
        });
    }
    return faults;
}

test('every SQL file gate 13 runs sets the catalog\'s path before its first statement, and a file that does not is refused by the same reading', () => {
    const files = filesGate13Runs();
    assert.ok(files.length >= 9, `check.ts names ${files.length} SQL files`);
    for (const file of files) {
        const { set, first } = beforeOwnPath(readFileSync(join(REPO, file), 'utf8'));
        assert.ok(set, `${file} runs ${JSON.stringify(first.slice(0, 80))} first, before it sets search_path to pg_catalog, pg_temp`);
    }
    // The controls: the reading refuses a file whose first statement comes before the path, one that sets another,
    // and one that sets it in a comment; it reads the first statement past comments of each kind.
    assert.equal(beforeOwnPath('\\set ON_ERROR_STOP on\nDO $x$ BEGIN NULL; END $x$;\nSET search_path TO pg_catalog, pg_temp;\n').set, false);
    assert.equal(beforeOwnPath('-- a note\nBEGIN;\nSET LOCAL search_path TO pg_catalog, extensions, pg_temp;\n').set, false);
    assert.equal(beforeOwnPath('SET search_path TO pg_catalog, pg_temp, public;\n').set, false);
    assert.equal(beforeOwnPath('/* SET search_path TO pg_catalog, pg_temp; */\nSELECT 1;\nSET search_path TO pg_catalog, pg_temp;\n').set, false);
    assert.equal(beforeOwnPath('BEGIN;\nSET search_path TO pg_catalog, pg_temp;\n').set, false, 'a transaction\'s file sets the path for its transaction');
    assert.equal(beforeOwnPath('/* a /* nested */ note */\nSET search_path TO pg_catalog, pg_temp;\n').set, true);
    assert.equal(beforeOwnPath('-- a note\n\\set ON_ERROR_STOP on\nBEGIN; /* the path */ SET LOCAL search_path -- for the transaction\n TO pg_catalog, pg_temp;\n').set, true);
});

/** The file's own path, set for its session or for its transaction, as the controls open a file. */
const SESSION = 'SET search_path TO pg_catalog, pg_temp;\n';
const TRANSACTION = 'BEGIN;\nSET LOCAL search_path TO pg_catalog, pg_temp;\n';

/** A file of each kind holding `sql` after its own path, and a statement after it as the file's own last ones. */
const FILES: Array<[string, (sql: string) => string]> = [
    ['a session\'s file', (sql) => `${SESSION}${sql}\nSELECT 1;\n`],
    ['a transaction\'s file', (sql) => `${TRANSACTION}${sql}\nSELECT 1;\nROLLBACK;\n`],
];

/** Each form of the class, as a statement of a file would write it after the file's own path. */
const WAYS_OUT = [
    'SET search_path TO public',
    'SET search_path = public',
    'SET search_path TO DEFAULT',
    'SET search_path = DEFAULT',
    'SET SESSION search_path TO public',
    'SET LOCAL search_path TO public',
    'SET search_path TO pg_catalog, pg_temp, public',
    "SET SCHEMA 'public'",
    "SET LOCAL SCHEMA 'public'",
    'SET "search_path" TO public',
    'SET "SEARCH_PATH" TO public',
    'SET U&"search\\005fpath" TO public',
    'RESET search_path',
    'RESET "search_path"',
    'RESET ALL',
    'DISCARD ALL',
    "SELECT set_config('search_path', 'public', false)",
    "SELECT set_config('search_path', 'public', true)",
    "SELECT pg_catalog.set_config('search_path', 'public', false)",
    "SELECT set_config('SEARCH_PATH', 'public', false)",
    "SELECT \"set_config\"('search_path', 'public', false)",
    "SELECT set_config(E'search\\x5fpath', 'public', false)",
    "SELECT set_config($$search_path$$, 'public', false)",
    "SELECT set_config('search_'\n'path', 'public', false)",
    "SELECT pg_temp.judged('SET search_' -- one string, continued\n'path TO public')",
    "SELECT set_config(current_setting('application_name'), 'public', false)",
    'BEGIN;\nSET LOCAL search_path TO public;\nSELECT 1;\nCOMMIT',
    "BEGIN;\nSELECT set_config('search_path', 'public', true);\nCOMMIT",
    'DO $x$ BEGIN SET search_path TO public; END $x$',
    'DO $x$ BEGIN RESET ALL; END $x$',
    "DO $x$ BEGIN PERFORM set_config('search_path', 'public', false); END $x$",
    "DO $x$ BEGIN EXECUTE 'SET search_path TO public'; END $x$",
    "DO $x$ BEGIN EXECUTE format('RESET ALL'); END $x$",
    'DO $x$ BEGIN EXECUTE $q$SET search_path TO public$q$; END $x$',
    "DO 'BEGIN SET search_path TO public; END'",
    'CREATE FUNCTION pg_temp.f() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN RESET search_path; END $f$',
    "CREATE FUNCTION pg_temp.f() RETURNS int LANGUAGE sql SET search_path = public AS 'SELECT 1'",
    "SELECT pg_temp.judged('SET search_path TO public')",
    "SELECT 'RESET search_path' \\gexec",
    '\\c other',
    '\\i other.sql',
];

/** The ways a file can write a statement: as it is, in mixed case, with a comment of each kind inside or before it, after another on its line. */
const WRITTEN: Array<[string, (form: string) => string]> = [
    ['as written', (f) => `${f};`],
    ['in mixed case', (f) => `${mixedCase(f)};`],
    ['with a -- comment inside', (f) => `${f.replace(' ', ' -- the path\n ')};`],
    ['with a /* */ comment inside', (f) => `${f.replace(' ', ' /* the path */ ')};`],
    ['after a nested comment', (f) => `/* a /* nested */ note */ ${f};`],
    ['on the line after a line comment', (f) => `SELECT 1; -- a note\n${f};`],
    ['after another statement on its line', (f) => `SELECT 1; ${f};`],
];

/** A text with its letters in alternate case, but in its strings, its quoted names and its dollar-quote tags. */
function mixedCase(sql: string): string {
    let upper = false;
    return sql.replace(/(\$[A-Za-z_]*\$|'(?:[^']|'')*'|"(?:[^"]|"")*")|[A-Za-z]/g, (m, kept: string | undefined) => {
        if (kept !== undefined) return m;
        upper = !upper;
        return upper ? m.toUpperCase() : m.toLowerCase();
    });
}

test('no SQL file gate 13 runs leaves the catalog\'s path after setting it, and each way out is refused by the same reading', (t) => {
    const read = { statements: 0, bodies: 0, literals: 0 };
    for (const file of filesGate13Runs()) {
        const sql = readFileSync(join(REPO, file), 'utf8');
        assert.deepEqual(leavesOwnPath(sql, DECLARED[file]), [], file);
        const { counts } = survey(sql);
        read.statements += counts.statements;
        read.bodies += counts.bodies;
        read.literals += counts.literals;
    }
    t.diagnostic(`${read.statements} statements, ${read.bodies} dollar-quoted bodies and ${read.literals} other strings read, each string lexed again`);
    // The controls: each form of the class, written each way, in a file of each kind, refused; and the same
    // files around a statement that leaves nothing, accepted.
    for (const [kind, file] of FILES) {
        for (const [how, write] of WRITTEN) {
            assert.deepEqual(leavesOwnPath(file(write('SELECT 2'))), [], `${kind}, SELECT 2 ${how}`);
            for (const form of WAYS_OUT) assert.notDeepEqual(leavesOwnPath(file(write(form))), [], `${kind}, ${JSON.stringify(form)} ${how}`);
        }
        // A line psql reads as SQL that opens with --, inside a block comment.
        assert.notDeepEqual(leavesOwnPath(file('/*\n-- */ RESET ALL; /*\n*/')), [], `${kind}, RESET ALL after a -- inside a block comment`);
        // The settings psql reads a string by: changed, `'\''; RESET ALL; --'` is a string to this lexer, and to psql RESET ALL.
        assert.notDeepEqual(leavesOwnPath(file('SET standard_conforming_strings = off;')), [], `${kind}, standard_conforming_strings`);
        assert.notDeepEqual(leavesOwnPath(file("SELECT set_config('client_encoding', 'SJIS', false);")), [], `${kind}, client_encoding`);
        assert.notDeepEqual(leavesOwnPath(file("SET NAMES 'SJIS';")), [], `${kind}, SET NAMES`);
        assert.notDeepEqual(leavesOwnPath(file('CREATE FUNCTION pg_temp.f() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT 1; END;')), [], `${kind}, BEGIN ATOMIC`);
    }
    // psql's \set of anything but ON_ERROR_STOP: AUTOCOMMIT off puts the file's own SET in a transaction its ROLLBACK undoes.
    assert.notDeepEqual(leavesOwnPath(`\\set AUTOCOMMIT off\n${SESSION}SELECT 1;\nROLLBACK;\nSELECT 2;\n`), []);
    assert.deepEqual(leavesOwnPath(`\\set ON_ERROR_STOP on\n${SESSION}SELECT 1;\n`), []);
    // A transaction's file ended before its last statement, each way; and what stays inside, a body's END.
    for (const end of ['COMMIT', 'END', 'ROLLBACK', 'ABORT', 'COMMIT WORK', 'END TRANSACTION', 'COMMIT AND CHAIN', 'ROLLBACK AND NO CHAIN', "PREPARE TRANSACTION 'p'"]) {
        assert.equal(leavesOwnPath(`${TRANSACTION}SELECT 1;\n${end};\nSELECT 2;\nROLLBACK;\n`).length, 1, end);
    }
    assert.deepEqual(leavesOwnPath(`${TRANSACTION}DO $x$ BEGIN BEGIN NULL; END; END $x$;\nROLLBACK;\n`), []);
    // The way back, by each form, anywhere: accepted.
    assert.deepEqual(leavesOwnPath(`${SESSION}SELECT 1;\nSET search_path TO pg_catalog, pg_temp;\nSELECT 2;\n`), []);
    assert.deepEqual(leavesOwnPath(`${TRANSACTION}SELECT 1;\nSET LOCAL search_path = "pg_catalog", 'pg_temp';\nSELECT 2;\nROLLBACK;\n`), []);
    assert.deepEqual(leavesOwnPath(`${SESSION}DO $x$ BEGIN PERFORM set_config('search_path', 'PG_CATALOG,pg_temp', false); END $x$;\n`), []);
    // What looks like the class and is none: the files' own dynamic statements, a read of the path, a word in a message.
    assert.deepEqual(leavesOwnPath(`${TRANSACTION}DO $x$ BEGIN EXECUTE format('INSERT INTO %s (%s, %I) SELECT %s, $2::%s FROM jsonb_populate_record(NULL::%s, $1) AS r', rel, cols, col, vals, typ, rel) USING base, list; END $x$;\nROLLBACK;\n`), []);
    assert.deepEqual(leavesOwnPath(`${TRANSACTION}SELECT pg_temp.judged(format('UPDATE core.%I SET %I = NULL WHERE %s', 'a', 'b', 'c'));\nROLLBACK;\n`), []);
    assert.deepEqual(leavesOwnPath(`${SESSION}SELECT current_setting('search_path');\nDO $x$ BEGIN RAISE EXCEPTION 'svc_core has a search_path of its own: %', 'x'; END $x$;\n`), []);
    // A string that holds a form and changes no path -- a message, a datum, a default -- is refused by design, and mended by rewording it.
    for (const held of ["DO $x$ BEGIN RAISE NOTICE 'RESET ALL'; END $x$", "SELECT 'SET search_path TO public'", "CREATE TEMP TABLE t (c text DEFAULT 'DISCARD ALL')"]) {
        assert.equal(leavesOwnPath(`${SESSION}${held};\n`).length, 1, held);
    }
    // What no lexer sees, so that it is not taken for held: a statement assembled at run time or read from data, and a function made elsewhere.
    for (const unseen of ["DO $x$ BEGIN EXECUTE 'SET search' || '_path TO public'; END $x$", "DO $x$ BEGIN EXECUTE format('RESET %s', 'ALL'); END $x$",
        'DO $x$ DECLARE s text; BEGIN SELECT t.s INTO s FROM t; EXECUTE s; END $x$', 'SELECT core.changes_the_path()']) {
        assert.deepEqual(leavesOwnPath(`${SESSION}${unseen};\n`), [], unseen);
    }
});

test('a path a file sets after its own is refused unless the file declares it, sets it as often as declared, and closes it', () => {
    // lists.sql's shape: in a body, a shadow for the transaction, then the file's path set back in the same body.
    const shadow: Shadow = { change: "set_config('search_path', 'lists_shadow, pg_catalog, pg_temp', true)", why: 'the control' };
    const inBody = (body: string) => `${TRANSACTION}DO $x$ BEGIN ${body} END $x$;\nSELECT 2;\nROLLBACK;\n`;
    const set = "PERFORM set_config('search_path', 'lists_shadow, pg_catalog, pg_temp', true);";
    const back = "PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);";
    assert.deepEqual(leavesOwnPath(inBody(`${set} PERFORM 1; ${back}`), [shadow]), []);
    assert.equal(leavesOwnPath(inBody(`${set} PERFORM 1; ${back}`)).length, 1, 'undeclared');
    assert.equal(leavesOwnPath(inBody(`${set} PERFORM 1;`), [shadow]).length, 1, 'declared, never set back');
    assert.equal(leavesOwnPath(inBody(`${back} ${set} PERFORM 1;`), [shadow]).length, 1, 'declared, set back before it, not after');
    assert.equal(leavesOwnPath(inBody(`${set} ${back} ${set} PERFORM 1; ${back}`), [shadow]).length, 1, 'declared once, set twice');
    assert.equal(leavesOwnPath(inBody(`PERFORM 1;`), [shadow]).length, 1, 'declared, its window gone');
    assert.deepEqual(leavesOwnPath(inBody(`${set} PERFORM 1; IF false THEN ${back} END IF;`), [shadow]), [], 'what no lexer sees: the way back on a branch not taken, counted in source order');
    assert.equal(leavesOwnPath(inBody(`${set.replace('true', 'false')} PERFORM 1; ${back}`), [shadow]).length, 2, 'declared for the transaction, set for the session: not declared, and the declaration not set');
    // At the top of a session's file, SET LOCAL in a transaction the file opens and ends.
    const pin: Shadow = { change: 'SET LOCAL search_path TO pg_catalog', why: 'the control' };
    const inTransaction = (sql: string) => `${SESSION}SELECT 1;\n${sql}\nSELECT 2;\n`;
    assert.deepEqual(leavesOwnPath(inTransaction('BEGIN;\nSET LOCAL search_path TO pg_catalog;\nSELECT 1;\nROLLBACK;'), [pin]), []);
    assert.deepEqual(leavesOwnPath(inTransaction('BEGIN;\nset local SEARCH_PATH = PG_CATALOG;\nSELECT 1;\nCOMMIT;'), [pin]), []);
    assert.equal(leavesOwnPath(inTransaction('BEGIN;\nSET LOCAL search_path TO pg_catalog;\nSELECT 1;\nROLLBACK;')).length, 1, 'undeclared');
    assert.equal(leavesOwnPath(inTransaction('BEGIN;\nSET LOCAL search_path TO pg_catalog;\nSELECT 1;'), [pin]).length, 1, 'declared, its transaction never ended');
    assert.equal(leavesOwnPath(inTransaction('BEGIN;\nCOMMIT;\nSET LOCAL search_path TO pg_catalog;\nSELECT 1;\nROLLBACK;'), [pin]).length, 1, 'declared, outside its transaction');
    assert.equal(leavesOwnPath(inTransaction('BEGIN;\nSET search_path TO pg_catalog;\nSELECT 1;\nROLLBACK;'), [pin]).length, 2, 'declared for the transaction, set for the session: not declared, and the declaration not set');
    assert.equal(leavesOwnPath(`${TRANSACTION}SET LOCAL search_path TO pg_catalog;\nSELECT 1;\nROLLBACK;\n`, [pin]).length, 1, 'in a transaction\'s file, open to its end');
    assert.equal(leavesOwnPath(inTransaction('SELECT 3;'), [pin]).length, 1, 'declared, its window gone');
    // Each file's declarations are what it sets, as a multiset: the reading finds every one of them.
    for (const [file, shadows] of Object.entries(DECLARED)) {
        const sql = readFileSync(join(REPO, file), 'utf8');
        const keys = survey(sql).found.filter((f) => !same(f.change.target, OWN)).map((f) => f.change.key).sort();
        assert.deepEqual(keys, shadows.map((d) => d.change).sort(), file);
        assert.equal(leavesOwnPath(sql).length, shadows.length, `${file} without its declarations`);
    }
});

test('gate 13\'s oracle reads, and builds its declared side, under the catalog\'s path, in each of its psql calls', () => {
    const calls: Array<{ dbname: string; input: string }> = [];
    const psql: Psql = (dbname, _args, input) => {
        calls.push({ dbname, input: input ?? '' });
        return { out: '', code: 0 };
    };
    const unit: Unit = { id: 'probe', schema: 'probe', tables: [], refusals: [], deferred: [], functions: [], policy: POLICY.core };
    audit(psql, 'probe_database', [unit]);
    assert.deepEqual(calls.map((c) => c.dbname), ['template1', 'probe_database'], 'template1, then the database');
    for (const c of calls) assert.ok(c.input.startsWith(`${OWN_PATH}\n`) || c.input.startsWith(`\\set ON_ERROR_STOP on\n${OWN_PATH}\n`), `${c.dbname}: ${c.input.slice(0, 80)}`);
    const lines = calls[1].input.split('\n');
    assert.ok(lines.some((l) => l.startsWith("SELECT 'oracle-run'")), 'the script builds the declared side');
    assert.deepEqual(lines.filter((l) => /^SET (LOCAL )?search_path/.test(l)), [OWN_PATH], 'under the one path it set first');
    assert.equal(OWN_PATH, 'SET search_path TO pg_catalog, pg_temp;');
});
