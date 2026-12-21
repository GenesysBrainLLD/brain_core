// The writes a text of SQL names, read on gate 13's own tokens (tools/db/oracle-tokens.ts, tokenEnd): identifiers quoted, unquoted,
// mixed or U&, in any case; any space or comment between two tokens; a string read as SQL where it is a body of a function, a procedure,
// a DO or a rule, under any dollar tag, or what EXECUTE runs, a format's specifiers holes. Each write is a verb and its table: INSERT INTO,
// UPDATE, DELETE FROM, MERGE INTO, TRUNCATE of one table or a list, COPY ... FROM, with ONLY, wherever a statement stands. A write whose
// table it cannot name is unresolved, never absent: a hole in its name or for its verb, a name without its schema, a verb with nothing
// after it, a text EXECUTE or psql's \gexec runs that is no literal. What it does not read: SQL no text holds whole, built of pieces each
// with no write of its own; a variable psql would set. The census reads a module's strings and the reviewed SQL with it.

import { GOES_ON_AS_E, quotedEnd, tokenEnd } from '../db/oracle-tokens.ts';

/** A place in a text the reader cannot read -- an interpolation, a value spliced in -- that the caller marks with this character. */
export const HOLE = '\u0001';

/** Why the reader cannot name a write's table. */
export type Unresolved = 'a name built at run time' | 'a verb built at run time' | 'a name without its schema' | 'a verb with nothing after it'
    | 'a text EXECUTE runs that is no literal';

/** A write the text names: its table's schema and name as Postgres reads them, or why it cannot; where its verb is; the function it is in. */
export type SqlWrite = {
    readonly schema: string | null;
    readonly table: string | null;
    readonly unresolved: Unresolved | null;
    readonly at: number;
    /** Where the hole is that stands for the whole name, when one does: what the index may resolve. */
    readonly hole: number | null;
    /** The function or procedure whose body holds it, by its name as written, a DO block's `DO`; null outside any. */
    readonly within: string | null;
};

export type Token = {
    readonly kind: 'word' | 'quoted' | 'string' | 'hole' | 'punct';
    /** A word folded to lower case; a quoted name as Postgres reads it; a string's text; a punctuation's character. */
    readonly text: string;
    readonly at: number;
    readonly end: number;
    /** A word as written, before folding: what tells SQL's capitals from prose. */
    readonly raw?: string;
    /** Where a string's text starts in the text read, and whether it was in dollar quotes. */
    readonly body?: number;
    readonly dollar?: boolean;
};

/** A U& run's text, its escapes -- \XXXX, \+XXXXXX, or after another UESCAPE character -- read as Postgres reads them. */
function unicode(text: string, escape: string): string {
    let out = '';
    for (let i = 0; i < text.length; i += 1) {
        if (text[i] !== escape) { out += text[i]; continue; }
        if (text[i + 1] === escape) { out += escape; i += 1; continue; }
        const long = text[i + 1] === '+';
        const hex = text.slice(i + (long ? 2 : 1), i + (long ? 8 : 5));
        if (/^[0-9A-Fa-f]+$/.test(hex) && hex.length === (long ? 6 : 4)) { out += String.fromCodePoint(parseInt(hex, 16)); i += hex.length + (long ? 1 : 0); continue; }
        out += text[i];
    }
    return out;
}

/** The tokens of `text`, comments and white space out: what gate 13's tokenEnd reads whole, each read through to its text. */
export function tokens(text: string): Token[] {
    const out: Token[] = [];
    let i = 0;
    while (i < text.length) {
        const c = text[i]!;
        if (/\s/.test(c)) { i += 1; continue; }
        if (c === HOLE) { out.push({ kind: 'hole', text: HOLE, at: i, end: i + 1 }); i += 1; continue; }
        const found = tokenEnd(text, i);
        const closed = found !== -1;
        let end = found === GOES_ON_AS_E ? quotedEnd(text, i + 1, "'", true) : found;
        if (end < 0) end = text.length;
        if (end === i) { out.push({ kind: 'punct', text: c, at: i, end: i + 1 }); i += 1; continue; }
        const at = i;
        const run = text.slice(at, end);
        i = end;
        if (run.startsWith('--') || run.startsWith('/*')) continue;
        const inner = (from: number, close: number) => run.slice(from, closed ? run.length - close : run.length);
        if (c === "'") { out.push({ kind: 'string', text: inner(1, 1).replaceAll("''", "'"), at, end, body: at + 1, dollar: false }); continue; }
        if (c === '"') { out.push({ kind: 'quoted', text: inner(1, 1).replaceAll('""', '"'), at, end }); continue; }
        if (c === '$') { const tag = run.slice(0, run.indexOf('$', 1) + 1); out.push({ kind: 'string', text: inner(tag.length, tag.length), at, end, body: at + tag.length, dollar: true }); continue; }
        const quote = run.search(/['"]/);
        if (quote === -1) { out.push({ kind: 'word', text: run.toLowerCase(), raw: run, at, end }); continue; }
        // A prefix and its string: E's escapes, B, X, N, and U& with its UESCAPE; another word before a quote is a word, then its string.
        const prefix = run.slice(0, quote).replace(/&$/, '');
        const mark = run[quote]!;
        const body = inner(quote + 1, 1);
        if (/^[Uu]$/.test(prefix)) {
            const escape = /^\s*UESCAPE\s*'([^'])'/i.exec(text.slice(end));
            if (escape !== null) i = end + escape[0].length;
            const read = unicode(body.replaceAll(mark + mark, mark), escape?.[1] ?? '\\');
            out.push(mark === '"' ? { kind: 'quoted', text: read, at, end: i } : { kind: 'string', text: read, at, end: i, body: at + quote + 1, dollar: false });
            continue;
        }
        if (/^[EeBbXxNn]$/.test(prefix)) {
            out.push({ kind: 'string', text: /^[Ee]$/.test(prefix) ? escaped(body.replaceAll("''", "'")) : body.replaceAll("''", "'"), at, end, body: at + quote + 1, dollar: false });
            continue;
        }
        out.push({ kind: 'word', text: prefix.toLowerCase(), raw: prefix, at, end: at + quote });
        out.push({ kind: 'string', text: body.replaceAll("''", "'"), at: at + quote, end, body: at + quote + 1, dollar: false });
    }
    return out;
}

/** Postgres's reserved words: none names a table unquoted, so none after a verb makes a write. */
const RESERVED = new Set(['all', 'analyse', 'analyze', 'and', 'any', 'array', 'as', 'asc', 'asymmetric', 'both', 'case', 'cast', 'check', 'collate',
    'column', 'constraint', 'create', 'current_catalog', 'current_date', 'current_role', 'current_time', 'current_timestamp', 'current_user', 'default',
    'deferrable', 'desc', 'distinct', 'do', 'else', 'end', 'except', 'false', 'fetch', 'for', 'foreign', 'from', 'grant', 'group', 'having', 'in',
    'initially', 'intersect', 'into', 'lateral', 'leading', 'limit', 'localtime', 'localtimestamp', 'not', 'null', 'offset', 'on', 'only', 'or',
    'order', 'placing', 'primary', 'references', 'returning', 'select', 'session_user', 'some', 'symmetric', 'system_user', 'table', 'then', 'to',
    'trailing', 'true', 'union', 'unique', 'user', 'using', 'variadic', 'when', 'where', 'window', 'with', 'of', 'set', 'values']);

/** The words before a verb that make it no statement's: a lock's FOR UPDATE, a key's ON DELETE, a trigger's or a rule's events, a privilege. */
const NOT_A_STATEMENT = new Set(['for', 'key', 'on', 'or', 'of', 'after', 'before', 'grant', 'revoke']);

/** The words a statement may follow: a hole after one, a name after the hole, stands for the statement's verb. */
const STATEMENT_AFTER = new Set(['as', 'then', 'do', 'instead', 'also', 'begin', 'loop', 'else', 'atomic']);

/** The clauses that go on after a write's table, or after its alias. */
const GOES_ON = ['set', 'where', 'using', 'returning', 'values', 'select', 'default', 'overriding', 'from', 'with', 'cascade', 'restrict',
    'restart', 'continue', 'when'];

/** A format's specifier, positioned or not: a hole of the text it builds. */
const SPECIFIER = /%(?:\d+\$)?-?\d*[sIL]/g;

/** The writes of `text`, each where its verb is, offsets of the text given. */
export function sqlWrites(text: string): SqlWrite[] {
    const out: SqlWrite[] = [];
    read(text, 0, null, out);
    return out.sort((a, b) => a.at - b.at);
}

type Name = { readonly parts: readonly string[]; readonly built: boolean; readonly dotted: boolean; readonly hole: number | null; readonly next: number };

function read(text: string, base: number, outer: string | null, out: SqlWrite[]): void {
    const t = tokens(text);
    const word = (k: number, ...words: string[]) => t[k]?.kind === 'word' && words.includes(t[k]!.text);
    const punct = (k: number, ...chars: string[]) => t[k]?.kind === 'punct' && chars.includes(t[k]!.text);
    const capitals = (k: number) => t[k]!.raw === t[k]!.raw!.toUpperCase();
    // A name at k: its parts by their dots; built at run time where a hole is one of them or glued to one, or a dot has no part after it.
    const nameAt = (k: number): Name | null => {
        const parts: string[] = [];
        let built = false;
        let dotted = false;
        let j = k;
        for (;;) {
            const tok = t[j];
            if (tok?.kind === 'hole') built = true;
            else if (tok?.kind === 'quoted') parts.push(tok.text);
            else if (tok?.kind === 'word' && !(j === k && RESERVED.has(tok.text))) parts.push(tok.text);
            else { if (j > k) built = true; break; }
            j += 1;
            if (t[j] !== undefined && t[j]!.at === t[j - 1]!.end && t[j]!.kind !== 'punct' && (t[j]!.kind === 'hole' || t[j - 1]!.kind === 'hole')) continue;
            if (punct(j, '.')) { dotted = true; j += 1; continue; }
            break;
        }
        if (parts.length === 0 && !built) return null;
        return { parts, built, dotted, hole: parts.length === 0 && j === k + 1 ? base + t[k]!.at : null, next: j };
    };
    const emit = (k: number, name: Name | null, unresolved: Unresolved | null = null) => {
        const at = base + t[k]!.at;
        const within = fn ?? outer;
        const whole = name !== null && name.dotted && !name.built;
        const schema = whole ? name.parts[name.parts.length - 2]! : null;
        const table = whole ? name.parts[name.parts.length - 1]! : null;
        if (unresolved !== null || name === null) { out.push({ schema, table, unresolved: unresolved ?? 'a verb with nothing after it', at, hole: null, within }); return; }
        if (name.built) { out.push({ schema: null, table: null, unresolved: 'a name built at run time', at, hole: name.hole, within }); return; }
        if (!whole) { out.push({ schema: null, table: name.parts[0]!, unresolved: 'a name without its schema', at, hole: null, within }); return; }
        out.push({ schema, table, unresolved: null, at, hole: null, within });
    };
    // Past a name: its `*`, and an alias, with AS or without.
    const pastAlias = (j: number, keywords: readonly string[]) => {
        if (punct(j, '*')) j += 1;
        if (word(j, 'as')) return j + 2;
        return t[j]?.kind === 'quoted' || (t[j]?.kind === 'word' && !keywords.includes(t[j]!.text) && !RESERVED.has(t[j]!.text)) ? j + 1 : j;
    };
    // A name with its schema is a write; one without, only where SQL's shape goes on after it.
    const named = (k: number, name: Name, shaped: boolean) => { if (name.dotted || shaped) emit(k, name); };
    // A verb whose keyword or table is all there is, in SQL's capitals: what something else completes at run time -- a bare verb only
    // where a space after it waits for more.
    const open = (k: number, j: number) => { if (t[j] === undefined && capitals(k) && (j > k + 1 || /^\s+$/.test(text.slice(t[k]!.end)))) emit(k, null); };
    // What goes on after a write's table: punctuation or a clause, or after an alias a clause; prose's words go on otherwise.
    const goesOn = (j: number) => {
        if (t[j] === undefined || t[j]!.kind === 'hole' || punct(j, ';', ')', '(', ',', '*') || word(j, ...GOES_ON)) return true;
        const k = word(j, 'as') ? j + 2 : t[j]!.kind === 'quoted' || (t[j]!.kind === 'word' && !RESERVED.has(t[j]!.text)) ? j + 1 : j;
        return k > j && word(k, ...GOES_ON);
    };
    // A name with its schema, whole, after the keywords a hole may stand for and with SQL going on after it: a write whose verb or keyword
    // is built at run time.
    const builtBefore = (k: number) => {
        let j = k;
        while (word(j, 'from', 'into', 'only', 'table')) j += 1;
        const name = nameAt(j);
        return name !== null && name.dotted && !name.built && name.parts.length >= 2 && goesOn(name.next) ? name : null;
    };
    const keywordHole = (k: number, j: number) => {
        const name = t[j]?.kind === 'hole' && t[j + 1] !== undefined && t[j + 1]!.at > t[j]!.end ? builtBefore(j + 1) : null;
        if (name !== null) emit(k, name, 'a verb built at run time');
        return name !== null;
    };
    let fn: string | null = null;
    let atomic = 0;

    // What EXECUTE runs: a literal or a format's literal, read, and nothing joined to it; anything else unresolved -- inside a body in any
    // case, outside one in SQL's capitals with a statement's shape, so that prose is none.
    const execute = (k: number): void => {
        const next = t[k + 1];
        const ends = (j: number) => t[j] === undefined || punct(j, ';', ')') || word(j, 'using', 'into', 'end', 'else', 'elsif');
        const unresolved = () => emit(k, null, 'a text EXECUTE runs that is no literal');
        if (next?.kind === 'string') {
            read(next.text, base + next.body!, fn ?? outer, out);
            if (!ends(k + 2)) unresolved();
            return;
        }
        const f = word(k + 1, 'format') ? k + 1 : word(k + 1, 'pg_catalog') && punct(k + 2, '.') && word(k + 3, 'format') ? k + 3 : -1;
        const literal = f === -1 ? undefined : t[f + 2];
        if (f !== -1 && punct(f + 1, '(') && literal?.kind === 'string') {
            const built = literal.text.replace(SPECIFIER, (m) => HOLE + ' '.repeat(m.length - 1));
            read(built, base + literal.body!, fn ?? outer, out);
            let j = f + 3;
            for (let depth = 1; j < t.length && depth > 0; j += 1) { if (punct(j, '(')) depth += 1; if (punct(j, ')')) depth -= 1; }
            if (!punct(f + 3, ',', ')') || !ends(j) || tokens(built)[0]?.kind === 'hole') unresolved();
            return;
        }
        if (next === undefined) return;
        const then = t[k + 2];
        const shaped = next.kind === 'hole' || punct(k + 1, '(') || f !== -1 || (next.kind === 'word' && (ends(k + 2)
            || (then!.kind === 'punct' && ['.', '[', '(', '|'].includes(then!.text))));
        if (fn !== null || outer !== null || (t[k]!.raw === 'EXECUTE' && shaped)) unresolved();
    };

    for (let k = 0; k < t.length; k += 1) {
        const tok = t[k]!;
        const before = t[k - 1];
        if (tok.kind === 'punct' && tok.text === ';') { if (atomic === 0) fn = null; continue; }
        if (tok.kind === 'punct' && tok.text === '\\' && word(k + 1, 'gexec') && t[k + 1]!.at === tok.end) { emit(k, null, 'a text EXECUTE runs that is no literal'); continue; }
        if (tok.kind === 'string') {
            // A body: in dollar quotes always; in single quotes after AS, DO, or DO's LANGUAGE; what EXECUTE runs is read where EXECUTE is.
            const prev = before?.kind === 'word' ? before.text : null;
            const doLanguage = prev !== null && word(k - 2, 'language') && word(k - 3, 'do');
            if (tok.dollar || prev === 'as' || prev === 'do' || doLanguage) read(tok.text, base + tok.body!, prev === 'do' || doLanguage ? 'DO' : fn ?? outer, out);
            continue;
        }
        if (tok.kind === 'hole') {
            if (k === 0 || punct(k - 1, ';', '(') || (before?.kind === 'word' && STATEMENT_AFTER.has(before.text))) keywordHole(k, k);
            continue;
        }
        if (tok.kind !== 'word') continue;
        // An SQL-standard body, BEGIN ATOMIC to its END: its statements the function's, its CASE ... END inside it.
        if (tok.text === 'atomic' && word(k - 1, 'begin') && fn !== null) { atomic = 1; continue; }
        if (atomic > 0 && (tok.text === 'case' || tok.text === 'begin')) atomic += 1;
        if (atomic > 0 && tok.text === 'end') { atomic -= 1; continue; }
        const prevWord = before?.kind === 'word' ? before.text : before?.kind === 'punct' && before.text === ',' ? ',' : null;
        if ((tok.text === 'function' || tok.text === 'procedure') && t.slice(Math.max(0, k - 3), k).some((p) => p.kind === 'word' && p.text === 'create')) {
            const name = nameAt(k + 1);
            if (name !== null && name.parts.length > 0) fn = name.parts[name.parts.length - 1]!;
            continue;
        }
        if (tok.text === 'execute' && prevWord !== 'grant' && prevWord !== 'revoke' && prevWord !== ',' && !word(k + 1, 'function', 'procedure', 'on')) {
            execute(k);
            continue;
        }
        if (prevWord !== null && NOT_A_STATEMENT.has(prevWord)) continue;
        if (tok.text === 'insert' || tok.text === 'merge') {
            if (!word(k + 1, 'into')) { keywordHole(k, k + 1); continue; }
            const at = word(k + 2, 'only') && tok.text === 'merge' ? k + 3 : k + 2;
            if (keywordHole(k, at)) continue;
            const name = nameAt(at);
            if (name === null) { open(k, at); continue; }
            const j = tok.text === 'merge' ? pastAlias(name.next, ['using']) : word(name.next, 'as') ? name.next + 2 : name.next;
            named(k, name, tok.text === 'merge' ? word(j, 'using')
                : punct(j, '(') || word(j, 'values', 'select', 'default', 'overriding', 'with') || t[j]?.kind === 'hole' || (t[j] === undefined && capitals(k)));
            continue;
        }
        if (tok.text === 'delete') {
            if (!word(k + 1, 'from')) { keywordHole(k, k + 1); continue; }
            const at = word(k + 2, 'only') ? k + 3 : k + 2;
            if (keywordHole(k, at)) continue;
            const name = nameAt(at);
            if (name === null) { open(k, at); continue; }
            const j = pastAlias(name.next, ['where', 'using', 'returning']);
            named(k, name, word(j, 'where', 'using', 'returning') || punct(j, ';', ')') || t[j]?.kind === 'hole' || (t[j] === undefined && capitals(k)));
            continue;
        }
        if (tok.text === 'update') {
            // A conflict's DO UPDATE SET and a MERGE's THEN UPDATE SET name no table, the statement's own, its SET a hole as well.
            if (word(k + 1, 'set') || (prevWord === 'do' && t[k + 1]?.kind === 'hole')) continue;
            const at = word(k + 1, 'only') ? k + 2 : k + 1;
            if (keywordHole(k, at)) continue;
            const name = nameAt(at);
            if (name === null) { open(k, at); continue; }
            const j = pastAlias(name.next, ['set']);
            const assigns = punct(j + 1, '(') || t[j + 1]?.kind === 'hole' || ((t[j + 1]?.kind === 'word' || t[j + 1]?.kind === 'quoted') && (punct(j + 2, '=') || t[j + 2]?.kind === 'hole'));
            named(k, name, (word(j, 'set') && assigns) || (t[j] === undefined && capitals(k)));
            continue;
        }
        if (tok.text === 'truncate') {
            let j = word(k + 1, 'table') ? k + 2 : k + 1;
            if (keywordHole(k, j)) continue;
            const names: Name[] = [];
            for (;;) {
                if (word(j, 'only')) j += 1;
                const name = nameAt(j);
                if (name === null) break;
                names.push(name);
                j = name.next;
                if (punct(j, '*')) j += 1;
                if (punct(j, ',')) { j += 1; continue; }
                break;
            }
            if (names.length === 0) { open(k, j); continue; }
            const closes = t[j] === undefined || punct(j, ';', ')') || word(j, 'cascade', 'restrict', 'restart', 'continue') || t[j]!.kind === 'hole';
            if (closes) for (const name of names) named(k, name, t[j] !== undefined || capitals(k));
            continue;
        }
        if (tok.text === 'copy') {
            if (keywordHole(k, k + 1)) continue;
            const name = nameAt(k + 1);
            if (name === null) { open(k, k + 1); continue; }
            let j = name.next;
            if (punct(j, '(')) { let depth = 0; for (; j < t.length; j += 1) { if (punct(j, '(')) depth += 1; if (punct(j, ')')) { depth -= 1; if (depth === 0) { j += 1; break; } } } }
            if (word(j, 'from')) named(k, name, word(j + 1, 'stdin', 'program') || t[j + 1]?.kind === 'string' || t[j + 1]?.kind === 'hole' || (t[j + 1] === undefined && capitals(k)));
            else if (t[j] === undefined && name.built && capitals(k)) emit(k, name);
        }
    }
}

/** What the backslash escapes of an E'...' string stand for, as Postgres reads them: another character after a backslash is itself. */
function escaped(text: string): string {
    return text.replace(/\\(?:x([0-9A-Fa-f]{1,2})|u([0-9A-Fa-f]{1,4})|U([0-9A-Fa-f]{1,8})|([0-7]{1,3})|([\s\S]))/g,
        (_m: string, x?: string, u?: string, big?: string, octal?: string, c?: string) => {
            const hex = x ?? u ?? big;
            if (hex !== undefined) return codePoint(parseInt(hex, 16));
            if (octal !== undefined) return codePoint(parseInt(octal, 8));
            return ({ b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' } as Record<string, string>)[c!] ?? c!;
        });
}
const codePoint = (n: number): string => (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? '\ufffd' : String.fromCodePoint(n));
