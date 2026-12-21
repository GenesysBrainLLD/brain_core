// SQLite is built from the manifests on demand and never committed.
//
// A binary in git has opaque diffs and unresolvable merges — the exact case where
// several agents work on parallel branches. With text manifests a diff says "this
// module now writes table X" as one added line, which a reader can check. The drift
// gate works identically on either form, so the text form costs nothing.
//
// node:sqlite ships with Node 24, so querying the index installs nothing.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA, TABLES } from './emit.ts';

const INTEGER_COLS = new Set(['line', 'loc']);
const BOOL_COLS = new Set(['exported', 'is_test']);

function quote(id: string): string { return `"${id}"`; }

export function buildDb(dir: string, tables: string[] = TABLES): DatabaseSync {
    const db = new DatabaseSync(':memory:');
    for (const table of tables) {
        const cols = SCHEMA[table];
        const types = cols.map((c) => (INTEGER_COLS.has(c) || BOOL_COLS.has(c) ? 'INTEGER' : 'TEXT'));
        db.exec(`CREATE TABLE ${quote(table)} (${cols.map((c, i) => `${quote(c)} ${types[i]}`).join(', ')})`);
        let raw: string;
        try {
            raw = readFileSync(join(dir, `${table}.jsonl`), 'utf8');
        } catch (e) {
            // Of the errors a read can raise, only an absent manifest gives an empty table: one that
            // is there and cannot be read (symbol.jsonl at mode 000) would let check and verify
            // --as-is pass over a table nothing read, so any other error stops the command with its
            // cause. The absent one is named by the comparison and by verify's inventory; `check
            // --as-is` judges it empty.
            if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
            throw e;
        }
        const stmt = db.prepare(
            `INSERT INTO ${quote(table)} (${cols.map(quote).join(', ')}) `
            + `VALUES (${cols.map(() => '?').join(', ')})`);
        db.exec('BEGIN');
        for (const line of raw.split('\n')) {
            if (!line) continue;
            const row = JSON.parse(line) as Record<string, unknown>;
            stmt.run(...cols.map((c) => {
                const v = row[c];
                if (v === null || v === undefined) return BOOL_COLS.has(c) || INTEGER_COLS.has(c) ? 0 : '';
                if (typeof v === 'boolean') return v ? 1 : 0;
                if (typeof v === 'number') return v;
                return String(v);
            }));
        }
        db.exec('COMMIT');
    }
    for (const table of tables) {
        for (const key of ['module', 'path', 'table', 'test_file', 'from_module', 'to_module']) {
            if (SCHEMA[table].includes(key)) {
                db.exec(`CREATE INDEX ${quote(`ix_${table}_${key}`)} ON ${quote(table)} (${quote(key)})`);
            }
        }
    }
    return db;
}

export function runQuery(
    db: DatabaseSync, sql: string, params: string[], names: string[],
): Array<Record<string, unknown>> {
    const stmt = db.prepare(sql);
    const bound: Record<string, string> = {};
    names.forEach((n, i) => { bound[n] = params[i] ?? ''; });
    return (names.length ? stmt.all(bound) : stmt.all()) as Array<Record<string, unknown>>;
}

/**
 * Compact, deterministic rendering used for `usage.example_output`. It is committed,
 * so it is also the assertion: gate 6 re-runs every query and compares.
 */
export function renderExample(rows: Array<Record<string, unknown>>, limit = 2): string {
    if (rows.length === 0) return '<no rows>';
    const head = rows.slice(0, limit).map((r) => JSON.stringify(r, Object.keys(r).sort()));
    const more = rows.length > limit ? ` … +${rows.length - limit} rows` : '';
    return `${rows.length} rows: ${head.join(' | ')}${more}`;
}
