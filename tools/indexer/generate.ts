// codemap generate — walks this repository's AST and writes index/*.jsonl.
//
// Determinism contract: no timestamp, no absolute path and no environment-dependent value
// reaches a row, so two runs over an unchanged tree produce byte-identical files. That is
// what lets CI regenerate the index and fail on a diff (gate 4). An index that drifts in
// silence is the next registry that lies.
//
// @lesson -- the INSTALLED DEPENDENCY TREE is such a value: a node_modules file that a test requires by a relative path, made a
// row, turns `codemap drift` red for an npm install. So the walk below skips a symlink and an EXCLUDED_SEGMENTS directory, probe()
// resolves no file below the root the walk did not list, and the invariant every-edge-target-is-a-module finds one in the index.

import { existsSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { Project, ts } from 'ts-morph';
import { invokedAsScript } from '../script.ts';
import { EXCLUDED_SEGMENTS, RULE_TABLES, SCAN_EXT, SCAN_ROOTS } from './config.ts';
import { buildDb, renderExample, runQuery } from './db.ts';
import { SCHEMA, writeTable, type Row } from './emit.ts';
import {
    edgeRows, isTest, moduleRow, readAliases, symbolRows, testCoversRows,
} from './modules.ts';
import { COMPOSITION, EDGE_COMPOSITION, routeRows } from './routes.ts';
import { accessRows, declaredSymbols, defineRows } from './tables.ts';
import { CHECKS, USAGE } from './usage.ts';
import { verdictOf } from './verdict.ts';

export function listFiles(repo: string): string[] {
    return walkRoots(repo, (name) => SCAN_EXT.some((e) => name.endsWith(e)) && !name.endsWith('.d.ts'));
}

/** Every file under the scan roots past the excluded segments whose name `accept` takes; each symlink, never followed, into `links`. */
export function walkRoots(repo: string, accept: (name: string) => boolean, links: string[] = []): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
        let entries: string[];
        try { entries = readdirSync(dir); } catch { return; }
        for (const name of entries.sort()) {
            const abs = join(dir, name);
            // lstat, not stat. statSync follows a symlink, so one `ln -s` from a scan root into
            // node_modules would emit its target as a MODULE row, with a service, a layer, an owner
            // and a loc. A symlink's target can be anywhere on the machine, which is the definition
            // of a value this index must not carry, so a link is not a node whatever it points at.
            const st = lstatSync(abs, { throwIfNoEntry: false });
            if (!st) continue;
            if (st.isDirectory() && EXCLUDED_SEGMENTS.includes(name)) continue;
            if (st.isSymbolicLink()) { links.push(relative(repo, abs).split(sep).join('/')); continue; }
            if (st.isDirectory()) { walk(abs); continue; }
            if (!accept(name)) continue;
            out.push(relative(repo, abs).split(sep).join('/'));
        }
    };
    for (const root of SCAN_ROOTS) walk(join(repo, root));
    return [...new Set(out)].sort();
}

/**
 * Every hand-written prefix in config.ts that points nowhere, named by list: a renamed directory turns a rule into a silent no-op,
 * a lost OWNER_RULES bucket or, absorbed by a LAYER_RULES catch-all, a plausible WRONG label no invariant sees. A directory with no
 * module yet passes, an address declared early by a tracked file in it: an untracked `mkdir` passes here and fails a fresh clone.
 */
export function stalePrefixes(repo: string, modules: string[]): string[] {
    return RULE_TABLES.flatMap(([list, rules]) => rules
        .filter(([prefix]) => !modules.some((m) => m.startsWith(prefix))
            && !existsSync(join(repo, prefix)))
        .map(([prefix, value]) => `  ${list}  ${prefix}  (${value})`));
}

/** A tree whose rule prefixes do not all point somewhere is refused, each dead entry named, rather than indexed. */
export function refuseStalePrefixes(repo: string, modules: string[]): void {
    const stale = stalePrefixes(repo, modules);
    if (stale.length) {
        throw new Error(
            `generate: rule prefix matches neither a module nor a directory:\n${stale.join('\n')}`,
        );
    }
}

/**
 * The project the modules are parsed into, each added by its path. One copy, so that the sandbox the usage suites
 * index a copy of the tree in (./testing/usageSandbox.ts) parses a module as generate() does.
 */
export function moduleProject(): Project {
    return new Project({
        skipAddingFilesFromTsConfig: true,
        skipFileDependencyResolution: true,
        compilerOptions: {
            allowJs: true,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
            noLib: true,
        },
    });
}

export function generate(repo: string, outDir: string): Record<string, number> {
    mkdirSync(outDir, { recursive: true });
    const files = listFiles(repo);
    const known = new Set(files);
    const aliases = readAliases(repo);

    refuseStalePrefixes(repo, files);

    const project = moduleProject();
    for (const rel of files) project.addSourceFileAtPath(join(repo, rel));
    const sources = files.map((rel) => ({ rel, sf: project.getSourceFileOrThrow(join(repo, rel)) }));

    // Pass one: every table symbol a schema module declares, so pass two can tell a
    // table import from any other import.
    const declared = new Map<string, string>();
    for (const { rel, sf } of sources) {
        for (const [local, table] of declaredSymbols(rel, sf)) declared.set(local, table);
    }

    const modules: Row[] = [];
    const symbols: Row[] = [];
    const edges: Row[] = [];
    const access: Row[] = [];
    const tests: Row[] = [];

    // A module's rows are values: the wrappers its reading made under it are let go once they are made, so that the generator holds the
    // tree's syntax and no wrapper of every node of every module at once (`codemap drift` and `verify` regenerate the index with it).
    for (const { rel, sf } of sources) {
        modules.push(moduleRow(rel, sf));
        symbols.push(...symbolRows(rel, sf));
        const myEdges = edgeRows(repo, rel, sf, aliases, known);
        edges.push(...myEdges);
        access.push(...defineRows(rel, sf), ...accessRows(rel, sf, declared));
        if (isTest(rel)) tests.push(...testCoversRows(rel, sf, myEdges));
        sf.forgetDescendants();
    }

    const counts: Record<string, number> = {};
    counts.module = writeTable(outDir, 'module', modules);
    counts.symbol = writeTable(outDir, 'symbol', symbols);
    counts.edge = writeTable(outDir, 'edge', edges);
    counts.table_access = writeTable(outDir, 'table_access', access);
    counts.test_covers = writeTable(outDir, 'test_covers', tests);

    // route: each route a listener serves, read off the composition and the declaration it compiles them from
    // (./routes.ts). worker has no rows: the ingest's worker on core.ingest_jobs is a value this generator does not read
    // yet. Its file is still written, empty, so a reader can tell "no rows" from "table missing".
    const composition = sources.find((s) => s.rel === COMPOSITION);
    if (composition === undefined) throw new Error(`generate: ${COMPOSITION}, which composes the routes, is not among the modules`);
    const edgeComposition = sources.find((s) => s.rel === EDGE_COMPOSITION);
    if (edgeComposition === undefined) throw new Error(`generate: ${EDGE_COMPOSITION}, which composes the edge's routes, is not among the modules`);
    counts.route = writeTable(outDir, 'route', routeRows(repo, composition.sf, aliases, known, edgeComposition.sf));
    counts.worker = writeTable(outDir, 'worker', []);

    // usage and invariant are derived LAST, by running against the index just written.
    // example_output and status are therefore observed, never asserted by hand.
    const db = buildDb(outDir, Object.keys(SCHEMA).filter((t) => t !== 'usage' && t !== 'invariant'));

    counts.usage = writeTable(outDir, 'usage', USAGE.map((u) => ({
        name: u.name,
        question: u.question,
        params: u.params.join(' '),
        example: u.example.join(' '),
        query: u.sql.replace(/\s+/g, ' ').trim(),
        example_output: renderExample(runQuery(db, u.sql, u.example, u.params)),
        notes: u.notes,
    })));

    counts.invariant = writeTable(outDir, 'invariant', CHECKS.map((c) => ({
        statement: c.statement.replace(/\s+/g, ' ').trim(),
        check_command: `./tools/codemap check ${c.id}`,
        status: verdictOf(db, c).status === 'pass' ? 'pass' : 'fail',
    })));

    return counts;
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.CODEMAP_REPO ?? process.cwd();
    const out = process.env.CODEMAP_INDEX ?? join(repo, 'index');
    const counts = generate(repo, out);
    const width = Math.max(...Object.keys(counts).map((k) => k.length));
    for (const [table, n] of Object.entries(counts)) {
        process.stdout.write(`  ${table.padEnd(width)}  ${String(n).padStart(6)}\n`);
    }
    process.stdout.write(`wrote ${Object.keys(counts).length} manifests to ${relative(repo, out) || out}\n`);
}
