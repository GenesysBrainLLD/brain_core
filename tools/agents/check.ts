// GATE 9 — AGENTS.md, the entry point, kept honest.
//
// It is the file every agent reads first, forever, so this gate defends two of its properties:
//   1. SHORT ENOUGH TO ALWAYS FIT IN CONTEXT. A map that cannot be read whole is not
//      a map. The limit is a hard number because "keep it short" is not a constraint.
//      When it grows, that is the signal that knowledge is being put in it instead of
//      addresses — and knowledge belongs in the code, its tests and docs/architecture/.
//   2. EVERY TOOL AND QUERY IT NAMES EXISTS. A dead name here is a dead link followed with full confidence:
//      each `./tools/<name>` it writes is executable, and each `./tools/codemap q <query>` a query of the index.
//      Nothing is run, so a wrong argument passes; so does a path below a folder of tools/, read as the folder.

import { accessSync, constants, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';

export const LINE_LIMIT = 150;

/**
 * Every `./tools/...` path the file names, anywhere in it — inside a fence, in a
 * table, in a sentence. Naming a tool that does not exist is the same dead link
 * wherever it appears, and this file is the one an agent trusts most.
 */
export function toolCommands(markdown: string): string[] {
    return [...new Set([...markdown.matchAll(/\.\/tools\/[\w.-]+/g)].map((m) => m[0]))].sort();
}

/** `./tools/codemap q <name>` occurrences: the named query must exist in the index. */
export function namedQueries(markdown: string): string[] {
    return [...new Set([...markdown.matchAll(/\.\/tools\/codemap\s+q\s+([\w-]+)/g)].map((m) => m[1]))].sort();
}

export function check(repo: string): string[] {
    const failures: string[] = [];
    const file = join(repo, 'AGENTS.md');
    let text: string;
    try { text = readFileSync(file, 'utf8'); } catch {
        return ['AGENTS.md is missing — it is the entry point, so its absence is not a style issue'];
    }

    const lines = text.replace(/\n$/, '').split('\n').length;
    if (lines > LINE_LIMIT) {
        failures.push(`AGENTS.md is ${lines} lines, over the ${LINE_LIMIT}-line limit. `
            + 'Move knowledge into the code, a test or a page of docs/architecture/ and leave the address here');
    }

    for (const cmd of toolCommands(text)) {
        try {
            accessSync(join(repo, cmd), constants.X_OK);
        } catch {
            failures.push(`AGENTS.md names "${cmd}", which is not an executable file`);
        }
    }

    const index = process.env.CODEMAP_INDEX ?? join(repo, 'index');
    let known: Set<string>;
    try {
        known = new Set(readFileSync(join(index, 'usage.jsonl'), 'utf8').split('\n').filter(Boolean)
            .map((l) => (JSON.parse(l) as { name: string }).name));
    } catch {
        failures.push('index/usage.jsonl is missing, so the queries AGENTS.md promises cannot be verified');
        known = new Set();
    }
    for (const q of namedQueries(text)) {
        if (known.size && !known.has(q)) {
            failures.push(`AGENTS.md shows "codemap q ${q}", which is not a query the index defines`);
        }
    }

    return failures.sort();
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.AGENTS_REPO ?? process.cwd();
    const failures = check(repo);
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\ncheck-agents: ${failures.length} failure(s)\n`);
        process.exit(1);
    }
    const text = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
    const lines = text.replace(/\n$/, '').split('\n').length;
    process.stdout.write(`check-agents: clean. ${lines}/${LINE_LIMIT} lines, `
        + `${toolCommands(text).length} command(s) and ${namedQueries(text).length} named quer(ies) all resolve.\n`);
}
