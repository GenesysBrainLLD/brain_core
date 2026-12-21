// Deterministic JSONL writer: one table per file, one fact per line.
//
// Determinism is the property gate 4 rests on — CI regenerates the index and the
// build is red if the committed copy differs — so it is enforced here rather than
// hoped for. Three rules:
//   1. column order is declared, never derived from insertion order;
//   2. rows are deduplicated and sorted by their full column tuple, byte-wise;
//   3. nothing time-dependent, absolute or environment-dependent reaches a value.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Row = Record<string, string | number | boolean | null>;

/**
 * Column order per table. Also the sort key: full tuple, left to right. `table_access.file` / `.line` give a fact the
 * position that spares its reader a grep, `route.plane` the plane whose listener serves a route, and `usage.params` /
 * `.example` the arguments a query needs to be EXECUTABLE in CI (gate 6), so the index describes itself in its manifests.
 */
export const SCHEMA: Record<string, string[]> = {
    module: ['path', 'service', 'layer', 'owner', 'loc', 'is_test'],
    symbol: ['name', 'kind', 'module', 'file', 'line', 'exported'],
    edge: ['from_module', 'to_module', 'kind'],
    table_access: ['table', 'module', 'mode', 'file', 'line'],
    route: ['method', 'path', 'plane', 'handler_module', 'file', 'line'],
    worker: ['name', 'trigger', 'queue', 'module'],
    test_covers: ['test_file', 'module', 'kind'],
    invariant: ['statement', 'check_command', 'status'],
    usage: ['name', 'question', 'params', 'example', 'query', 'example_output', 'notes'],
};

export const TABLES = Object.keys(SCHEMA);

function canon(v: Row[string]): string {
    if (v === null || v === undefined) return '';
    return String(v);
}

function sortKey(cols: string[], r: Row): string {
    return cols.map((c) => canon(r[c])).join('\u0000');
}

/** Writes `<dir>/<table>.jsonl`. Returns the row count actually written. */
export function writeTable(dir: string, table: string, rows: Row[]): number {
    const cols = SCHEMA[table];
    if (!cols) throw new Error(`emit: no schema declared for table "${table}"`);

    const seen = new Set<string>();
    const unique: Row[] = [];
    for (const r of rows) {
        for (const k of Object.keys(r)) {
            if (!cols.includes(k)) throw new Error(`emit: ${table} has undeclared column "${k}"`);
        }
        const k = sortKey(cols, r);
        if (seen.has(k)) continue;
        seen.add(k);
        unique.push(r);
    }
    unique.sort((a, b) => {
        const ka = sortKey(cols, a);
        const kb = sortKey(cols, b);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    const lines = unique.map((r) => {
        const ordered: Row = {};
        for (const c of cols) ordered[c] = r[c] ?? null;
        return JSON.stringify(ordered);
    });
    writeFileSync(join(dir, `${table}.jsonl`), lines.length ? `${lines.join('\n')}\n` : '', 'utf8');
    return unique.length;
}
