// GATE 11 — no raw control byte in a text file of this repository.
//
// A NUL in a text file is not a cosmetic problem. git, grep and every naive scanner
// treat the whole file as binary and say nothing, so the file becomes invisible. Running
// a DDL shows the worse half: psql loses every statement after a NUL, so the tables past
// it are never created, behind errors that name none of them (tools/db/check.ts runs it).
// tools/text.ts has the scanners strip the bytes instead of skipping the file; this gate
// is the other half: it makes the bytes themselves visible, so the defect is reported
// rather than absorbed. Exceptions are declared, counted and self-deleting: an entry
// that matches nothing fails the gate, so it disappears the day the file is fixed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoFiles } from '../files.ts';
import { invokedAsScript } from '../script.ts';

/** Everything below 0x20 except tab, newline and carriage return, plus DEL. */
export const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export type Known = { path: string; bytes: number; reason: string };

/**
 * Files known to carry raw control bytes, with why and how many. Each one is a defect
 * somewhere upstream, not a decision — the reason says where it belongs.
 */
export const KNOWN: Known[] = [
    // Empty, and that is a result rather than a default.
];

export type Finding = { path: string; line: number; byte: string };

export function scan(repo: string, files: string[]): Finding[] {
    const out: Finding[] = [];
    for (const path of files) {
        let text: string;
        try { text = readFileSync(join(repo, path), 'utf8'); } catch { continue; }
        text.split('\n').forEach((line, i) => {
            for (const ch of line) {
                if (CONTROL.test(ch)) {
                    out.push({ path, line: i + 1, byte: `0x${ch.codePointAt(0)!.toString(16).padStart(2, '0')}` });
                }
            }
        });
    }
    return out;
}

/** Tracked and untracked alike: see tools/files.ts for why both. */
export function scannedFiles(repo: string): string[] {
    return repoFiles(repo)
        .filter((f) => /\.(ts|tsx|mts|cts|js|mjs|cjs|sql|md|json|jsonl|ya?ml|txt)$|^[^.]+$/.test(f));
}

export function check(repo: string, files: string[], known: Known[] = KNOWN): string[] {
    const findings = scan(repo, files);
    const failures: string[] = [];
    const counted = new Map<string, number>();

    for (const f of findings) {
        const entry = known.find((k) => k.path === f.path);
        if (!entry) {
            failures.push(`${f.path}:${f.line}: raw control byte ${f.byte} makes this file invisible `
                + 'to every text scanner, including git grep');
            continue;
        }
        counted.set(f.path, (counted.get(f.path) ?? 0) + 1);
    }

    for (const entry of known) {
        const got = counted.get(entry.path) ?? 0;
        if (got === 0) {
            failures.push(`known-bytes: "${entry.path}" has no control byte any more — delete the entry`);
        } else if (got !== entry.bytes) {
            failures.push(`known-bytes: "${entry.path}" declares ${entry.bytes} byte(s), found ${got}`);
        }
    }

    return failures.sort();
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.BYTES_REPO ?? process.cwd();
    const files = scannedFiles(repo);
    const failures = check(repo, files);
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\ncheck-bytes: ${failures.length} failure(s)\n`);
        process.exit(1);
    }
    const total = KNOWN.reduce((n, k) => n + k.bytes, 0);
    process.stdout.write(`check-bytes: clean. ${files.length} text files, `
        + `${total} declared control byte(s) in ${KNOWN.length} known file(s).\n`);
}
