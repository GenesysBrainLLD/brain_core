// Whether the committed index still describes the tree.
//
// Three commands need the same answer. Gate 4 (`codemap drift`) fails on it, and
// `codemap check` and `codemap verify` refuse to hand out a verdict without it: every
// invariant and every named query is evaluated against the manifests, so on a stale index
// they report on the LAST REGENERATION, not on what is written now. One function, so the
// three cannot disagree about what "current" means.

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RULE_TABLES } from './config.ts';
import { TABLES } from './emit.ts';
import { generate, listFiles } from './generate.ts';

/** The file beside a generation kept for gate 5+6 (indexDrift's `keep`) that names the tree it was made of: treeDigest's. */
export const TREE_DIGEST = 'tree.digest';

/**
 * A digest of what the generator reads of `repo`: tsconfig.json, each module of its walk by its path and its text -- the generator's own
 * among them --, whether each directory a rule prefix names is there, and the files at the root, among which its probe finds the ones a
 * module imports. A generation answers for the tree of its digest and no other.
 */
export function treeDigest(repo: string): string {
    const digest = createHash('sha256');
    for (const file of ['tsconfig.json', ...listFiles(repo)]) digest.update(`${file}\0`).update(readFileSync(join(repo, file))).update('\0');
    for (const [, rules] of RULE_TABLES) for (const [prefix] of rules) digest.update(`${prefix}\0${existsSync(join(repo, prefix))}\0`);
    for (const entry of readdirSync(repo, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort()) digest.update(`${entry}\0`);
    return digest.digest('hex');
}

/**
 * The tree regenerated into a directory of its own, removed after, or into `keep`, left there with the tree's digest for gate 5+6: a line
 * per manifest that differs from the committed one, none where the index describes the tree; a generation or a read that cannot run
 * throws, uncaught, which the callers tell apart from stale, for regenerating repairs it not.
 */
export function indexDrift(repo: string, index: string, keep?: string): string[] {
    const tmp = keep ?? mkdtempSync(join(tmpdir(), 'codemap-drift-'));
    try {
        const made = keep === undefined ? null : treeDigest(repo);
        generate(repo, tmp);
        if (made !== null) writeFileSync(join(tmp, TREE_DIGEST), `${made}\n`);
        return compareIndex(index, tmp);
    } finally {
        if (keep === undefined) rmSync(tmp, { recursive: true, force: true });
    }
}

/**
 * The comparison with a generation another command made and handed over (gate 5+6's `--fresh`), for the tree of `repo`: one that lacks a
 * manifest is no whole generation, and one whose digest names no tree, or another tree than `repo`'s now, answers for no tree this
 * comparison may judge; the comparison could not run, and that throws, never reads as a table the generator dropped or as a current index.
 */
export function compareGiven(index: string, fresh: string, repo: string): string[] {
    const absent = TABLES.filter((t) => !existsSync(join(fresh, `${t}.jsonl`)));
    if (absent.length > 0) throw new Error(`${fresh} holds no whole generation: ${absent.map((t) => `${t}.jsonl`).join(', ')} missing`);
    const made = existsSync(join(fresh, TREE_DIGEST)) ? readFileSync(join(fresh, TREE_DIGEST), 'utf8').trim() : null;
    if (made === null) throw new Error(`${fresh} holds a generation that names no tree it was made of (${TREE_DIGEST})`);
    if (made !== treeDigest(repo)) throw new Error(`${fresh} holds a generation of another tree than ${repo} holds now: made before a change since`);
    return compareIndex(index, fresh);
}

/**
 * The comparison alone, of the committed index with a fresh generation already made: what gates 4 and 5+6 share, gate 4 keeping the
 * generation it compared (indexDrift's `keep`) for gate 5+6 to compare with in turn, the tree the same between them. A manifest the
 * generation lacks is a table the generator no longer emits, reported as a difference.
 */
export function compareIndex(index: string, fresh: string): string[] {
    const problems: string[] = [];
    for (const t of TABLES) {
        // Only a file that is not there is missing, which regenerating repairs. A manifest
        // that is there and cannot be read is a comparison that could not run: reported
        // as missing, it sent the reader to a generator that failed writing that same
        // file, and the next check refused again.
        const read = (dir: string) => {
            try {
                return readFileSync(join(dir, `${t}.jsonl`), 'utf8');
            } catch (e) {
                if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
                throw e;
            }
        };
        const committed = read(index);
        const now = read(fresh);
        if (committed === null) { problems.push(`  ${t}.jsonl: missing from the committed index`); continue; }
        if (now === null) { problems.push(`  ${t}.jsonl: the generator no longer emits this table`); continue; }
        if (committed === now) continue;
        const was = new Set(committed.split('\n').filter(Boolean));
        const is = new Set(now.split('\n').filter(Boolean));
        const added = [...is].filter((l) => !was.has(l));
        const removed = [...was].filter((l) => !is.has(l));
        problems.push(`  ${t}.jsonl: +${added.length} -${removed.length}`);
        for (const l of added.slice(0, 3)) problems.push(`    + ${l.slice(0, 150)}`);
        for (const l of removed.slice(0, 3)) problems.push(`    - ${l.slice(0, 150)}`);
        if (added.length === 0 && removed.length === 0) {
            problems.push('    (same rows, different bytes: the generator is not deterministic)');
        }
    }
    return problems;
}
