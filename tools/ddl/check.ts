// GATE 15 — the committed DDL and grants are the schema's emission, byte for byte: services/core/src/schema/ is the source, and a
// DDL edited by hand, or not emitted again, is a second one. Four checks:
//   1. ddl.sql and grants.sql are, in bytes, what services/core/src/schema/emit.ts renders, what it would drop refused; and the type
//      contract's function, validator and vectors' rows what ./contract.ts renders of its rule and its vectors.
//   2. Every table the index declares, from any module, is one the emission creates, and the other way round: a module index.ts leaves out is red.
//   3. Every foreign key, the mutual ones included, is led by an index that serves its lookup whatever the row: full, btree, led by its first column.
//   4. No backslash in the schema's text is one JavaScript consumes before Drizzle sees it, which the writer refuses too (./escapes.ts).
// check.test.ts holds the first three and the gate run as a script, escapes.test.ts the fourth.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { is } from 'drizzle-orm';
import { IndexedColumn } from 'drizzle-orm/pg-core';
import { emittedTables, type DeferredForeignKey, type Table } from '../../services/core/src/schema/emit.ts';
import { CONTRACT_SQL, CONTRACT_TS, RULE_FILE, VECTORS, VECTORS_SQL } from './contract.ts';
import { DEFERRED, REPO, SCHEMA_DIR, emitted } from './emit.ts';
import { escapeFailures } from './escapes.ts';

/** The schema's directory, whose text this gate reads: declared in ./emit.ts, which reads it before it writes. */
export { SCHEMA_DIR };

/** The index's access rows, whose `define` rows are every `.table("name", …)` call of any module. */
export const TABLE_ACCESS = 'index/table_access.jsonl';

/** The first line where two files differ, shown as it is in each. */
export type Difference = { file: string; line: number; committed: string; emitted: string };

/**
 * Where the committed bytes first part from the emitted ones, or null when they are equal. The
 * line is the one that holds the first differing byte, shown with its line ending, so a missing
 * final newline or a trailing space is visible rather than two identical-looking lines.
 */
export function firstDifference(file: string, committed: Uint8Array, emitted: Uint8Array): Difference | null {
    if (Buffer.compare(committed, emitted) === 0) return null;
    const shorter = Math.min(committed.length, emitted.length);
    let at = 0;
    while (at < shorter && committed[at] === emitted[at]) at++;
    let line = 1;
    let start = 0;
    for (let i = 0; i < at; i++) {
        if (committed[i] === 0x0a) {
            line++;
            start = i + 1;
        }
    }
    const lineOf = (bytes: Uint8Array): string => {
        if (start >= bytes.length) return '(end of file)';
        const newline = bytes.indexOf(0x0a, start);
        return JSON.stringify(Buffer.from(bytes.subarray(start, newline === -1 ? bytes.length : newline + 1)).toString('utf8'));
    };
    return { file, line, committed: lineOf(committed), emitted: lineOf(emitted) };
}

/** Check 1: each committed file against what the schema emits now. */
export function check(repo: string = REPO, emission: Map<string, string> = emitted(repo)): string[] {
    const failures: string[] = [];
    for (const [file, text] of emission) {
        const committedPath = join(repo, file);
        if (!existsSync(committedPath)) {
            failures.push(`${file}: missing. Run ./tools/emit-ddl and commit what it writes.`);
            continue;
        }
        const d = firstDifference(file, readFileSync(committedPath), Buffer.from(text, 'utf8'));
        if (d) {
            const source = file === VECTORS_SQL ? VECTORS : file === CONTRACT_SQL || file === CONTRACT_TS ? RULE_FILE : `${SCHEMA_DIR}/`;
            failures.push(`${d.file}:${d.line}: not the emission of ${source}\n`
                + `  committed: ${d.committed}\n`
                + `  emitted:   ${d.emitted}\n`
                + `  ${source} is the source: change it there and run ./tools/emit-ddl, never ${file} by hand.`);
        }
    }
    return failures;
}

/** Check 2: the tables the index declares, each with the module that declares it, against the emitted ones. */
export function declarationGaps(declared: ReadonlyMap<string, string>, created: ReadonlySet<string>): string[] {
    const failures: string[] = [];
    for (const [table, module] of [...declared].sort()) {
        if (!created.has(table)) {
            failures.push(`${module}: declares the table ${table}, and the DDL does not create it: `
                + `${SCHEMA_DIR}/index.ts, which the emitter reads, does not export it.`);
        }
    }
    for (const table of [...created].sort()) {
        if (!declared.has(table)) {
            failures.push(`${table}: the DDL creates it, and the index declares no such table. Run ./tools/codemap-generate.`);
        }
    }
    return failures;
}

/**
 * Check 3: a foreign key whose leading column leads no full btree index its lookup can use whatever the row, as the primary key and a unique
 * constraint do: a partial one serves a lookup only where its equalities imply the predicate, which they do of the key's own column IS NOT NULL
 * alone, adding nothing to a unique index; hnsw and gin serve no equality.
 */
export function unindexedForeignKeys(tables: readonly Table[], deferred: readonly DeferredForeignKey[]): string[] {
    const failures: string[] = [];
    for (const t of tables) {
        const { cfg } = t;
        const leads = new Set<string>();
        /** By column, each index that leads with it and does not count, and why. */
        const refused = new Map<string, string[]>();
        const primary = [...cfg.columns.filter((c) => c.primary).map((c) => c.name), ...cfg.primaryKeys.flatMap((pk) => pk.columns.map((c) => c.name))];
        if (primary.length) leads.add(primary[0]);
        for (const u of cfg.uniqueConstraints) if (u.columns.length) leads.add(u.columns[0].name);
        for (const ix of cfg.indexes) {
            const { name, columns, where, method } = ix.config;
            const first = columns[0];
            if (!first || !is(first, IndexedColumn) || !first.name) continue;
            // An absent method is a btree, as the emitter reads it: it writes no USING then.
            const why = [...(where === undefined ? [] : ['is partial']), ...(method && method !== 'btree' ? [`is a ${method} index`] : [])];
            if (why.length === 0) leads.add(first.name);
            else refused.set(first.name, [...(refused.get(first.name) ?? []), `${name ?? '(unnamed)'} ${why.join(' and ')}`]);
        }
        const keys: Array<[name: string, lead: string]> = [
            ...cfg.foreignKeys.map((fk): [string, string] => [fk.getName(), fk.reference().columns[0].name]),
            ...deferred.filter((d) => d.table === t.name).map((d): [string, string] => [d.name, d.columns[0]]),
        ];
        for (const [name, lead] of keys) {
            if (!leads.has(lead)) {
                const others = refused.get(lead);
                failures.push(`${t.schema}.${t.name}: the foreign key ${name} is led by ${lead}, and no index of the table leads with it`
                    + `${others ? ` that can serve its lookup on every row: ${others.join(', ')}` : ''}. `
                    + 'Postgres does not index a foreign key: declare the index beside it.');
            }
        }
    }
    return failures;
}

/** Each table the index declares, with the first module that declares it. */
export function declaredTables(repo: string = REPO): Map<string, string> {
    const declared = new Map<string, string>();
    const file = join(repo, TABLE_ACCESS);
    if (!existsSync(file)) return declared;
    for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        const row = JSON.parse(line) as { table: string; module: string; mode: string };
        if (row.mode === 'define' && !declared.has(row.table)) declared.set(row.table, row.module);
    }
    return declared;
}

// Run as a script, not when imported, and compared as real paths on both sides: through a symbolic
// link -- /tmp on macOS is one -- argv[1] is not this module's filename, and comparing the two as
// given skipped the gate with exit 0 and no word; under --preserve-symlinks-main this module's own
// filename is the link. An argv[1] that names no file is not this module. Not import.meta.main, which
// Node has only since 24.2, where the repository admits 24.0 (package.json).
const invoked = process.argv[1];
if (invoked !== undefined && existsSync(invoked) && realpathSync(invoked) === realpathSync(import.meta.filename)) {
    const failures: string[] = [];
    let emission: Map<string, string> | undefined;
    try {
        emission = emitted();
    } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
    }
    if (emission) failures.push(...check(REPO, emission));
    const escapes = escapeFailures(REPO, SCHEMA_DIR);
    failures.push(...escapes.failures);
    const tables = emittedTables();
    const deferred = JSON.parse(readFileSync(join(REPO, DEFERRED), 'utf8')) as DeferredForeignKey[];
    const declared = declaredTables();
    if (declared.size === 0) failures.push(`${TABLE_ACCESS}: declares no table. Run ./tools/codemap-generate.`);
    failures.push(...declarationGaps(declared, new Set(tables.map((t) => t.name))));
    failures.push(...unindexedForeignKeys(tables, deferred));
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\ncheck-ddl: ${failures.length} failure(s)\n`);
        process.exit(1);
    }
    const keys = tables.reduce((n, t) => n + t.cfg.foreignKeys.length, 0) + deferred.length;
    process.stdout.write(`check-ddl: clean. The type contract's function, validator and vectors' rows are the rendering of its rule and its vectors; `
        + `services/core/db/ddl.sql and grants.sql are the emission of the schema's `
        + `${tables.length} tables, byte for byte, and declare nothing the emission would drop; the index declares `
        + `those tables and no other; each of their ${keys} `
        + `foreign keys is led by a full btree index on its first column; and JavaScript consumes no backslash in the ${escapes.reading.strings} strings and `
        + `${escapes.reading.templates} templates read in ${escapes.reading.modules} modules, ${escapes.reading.schema} of them the schema.\n`);
}
