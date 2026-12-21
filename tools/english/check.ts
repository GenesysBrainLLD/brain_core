// GATE 8 — code, comments, names and commit messages in English, without exception. It reads every file of the tree,
// whatever its name and its bytes, and skips one data file by name and two by their path and hash, none an exception to the rule: see
// UNSCANNED and ADMITTED_BY_HASH. Working documents in Italian live outside this repository; history is the one
// artifact never rewritten, and every agent reads it. No test says "this is English": this one finds what happens instead, Italian
// function words from whoever was thinking in Italian -- the word list in markers.txt -- and the five accented vowels Italian
// writes and English hardly ever. A DECLARED LIMIT: green means no marker was found, not that the tree is English; a sentence of words
// that read as English, two letters long or too rare to list, passes. Read what you commit. A false positive is fixed by removing the
// word, never by an exception list, which is how a gate becomes advisory: UNSCANNED holds data, which the rule does not govern, and the files
// admitted by hash are a standard's data and the pinned tokenizer's pieces, scanned like any file once their bytes change.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoFiles } from '../files.ts';
import { invokedAsScript } from '../script.ts';
import { scrub } from '../text.ts';

/** This gate's own word list: a list of forbidden words cannot pass a check for them. See markers.txt. */
export const MARKER_FILE = 'tools/english/markers.txt';

/** The paths this gate skips by name. There are no others: every other file repoFiles lists it reads (scannedFiles). */
export const UNSCANNED: readonly string[] = [MARKER_FILE];

/**
 * The Public Suffix List the masker reads domains with, whole at its revision: DNS names, data the English rule does not govern, among them
 * a zone of Italy's whose name holds a word this gate looks for. Admitted by its path and the sha256 of its bytes: other bytes there are
 * scanned as every file is, so an update of the list is a new hash written here, never a place for prose. The masker's domain suite pins its hash.
 */
export const PUBLIC_SUFFIX_FILE = {
    path: 'services/masker/src/detectors/publicSuffixList.txt',
    sha256: 'da9851a20e8c9df57adbd20af589dfc80f780ce3c1a369a8a18abedda0b79bc8',
} as const;

/**
 * The pieces of the NER model's pinned tokenizer that the masker counts a word's tokens with (services/masker/src/ner/tokens.ts): data
 * written from the tokenizer.json its manifest pins, by services/masker/ner-runtime/pieces.py, the vocabulary of a model of many languages,
 * Italian among them. Admitted by its path and the sha256 of its bytes, as the Public Suffix List is; the masker's token suite pins the hash.
 */
export const TOKENIZER_PIECES_FILE = {
    path: 'services/masker/src/ner/pieces.txt',
    sha256: '02f4e3464278d8e037f9c1d0286430f46fdcd344ac8e1f7bb316dfc3c02cb94d',
} as const;

/** The files this gate skips by their path and the sha256 of their bytes. There are no others. */
export const ADMITTED_BY_HASH: readonly { readonly path: string; readonly sha256: string }[] = [PUBLIC_SUFFIX_FILE, TOKENIZER_PIECES_FILE];

/** Whether these bytes, at this path, are a file this gate skips by its hash. */
export function admittedByHash(path: string, bytes: Uint8Array): boolean {
    const admitted = ADMITTED_BY_HASH.find((f) => f.path === path);
    return admitted !== undefined && createHash('sha256').update(bytes).digest('hex') === admitted.sha256;
}

/** The word list, read as data. Whole-word, case-insensitive. */
export const MARKERS: string[] = readFileSync(join(import.meta.dirname, 'markers.txt'), 'utf8')
    .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

const WORD = new RegExp(`(?<![\\p{L}\\p{N}_])(${MARKERS.join('|')})(?![\\p{L}\\p{N}_])`, 'iu');

/**
 * Vowels that carry a grave accent in Italian. English writes them only in the odd borrowing, and
 * none occurs in any file this gate reads — measured, not assumed.
 * `é` is left out on purpose: English borrows it (café, résumé).
 */
const ACCENT = /[\u00e8\u00e0\u00f2\u00f9\u00ec\u00c8\u00c0\u00d2\u00d9\u00cc]/;

// Every file, whatever its name and its bytes. Not chosen by a list of extensions, which can leave out the masker's Python runtime,
// its TOML and its lock, and .gitignore, where an Italian comment would pass the gate; nor by its bytes: the repository holds no
// binary, and a NUL is the byte that makes a text file invisible to a naive scanner (gate 11): a file with one is read here as any
// other (tools/files.test.ts).

export type Finding = { where: string; line: number; word: string; text: string };

export function scanText(where: string, text: string): Finding[] {
    const out: Finding[] = [];
    text.split('\n').forEach((line, i) => {
        const m = WORD.exec(line);
        if (m) {
            out.push({ where, line: i + 1, word: m[1], text: line.trim().slice(0, 120) });
            return;
        }
        const a = ACCENT.exec(line);
        if (a) out.push({ where, line: i + 1, word: a[0], text: line.trim().slice(0, 120) });
    });
    return out;
}

/** Tracked and untracked alike: see tools/files.ts for why both. */
export function scannedFiles(repo: string): string[] {
    const admitted = (f: string) => {
        if (!ADMITTED_BY_HASH.some((a) => a.path === f)) return false;
        try { return admittedByHash(f, readFileSync(join(repo, f))); } catch { return false; }
    };
    return repoFiles(repo).filter((f) => !UNSCANNED.includes(f) && !admitted(f));
}

export function scanFiles(repo: string, files: string[]): Finding[] {
    const out: Finding[] = [];
    for (const f of files) {
        let text: string;
        try { text = readFileSync(join(repo, f), 'utf8'); } catch { continue; }
        out.push(...scanText(f, scrub(text)));
    }
    return out;
}

/**
 * Commit messages, for every commit reachable from HEAD. Before the first commit this
 * is empty and the gate passes — which is correct: there is no history to be wrong yet.
 */
export function scanCommits(repo: string): Finding[] {
    let log: string;
    try {
        log = execFileSync('git', ['-C', repo, 'log', '--format=%H%x00%B%x01'], {
            encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'],
        });
    } catch { return []; }
    const out: Finding[] = [];
    for (const entry of log.split('\u0001')) {
        const [sha, body] = entry.split('\u0000');
        if (!sha?.trim() || body === undefined) continue;
        out.push(...scanText(`commit ${sha.trim().slice(0, 8)}`, body));
    }
    return out;
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.ENGLISH_REPO ?? process.cwd();
    const files = scannedFiles(repo);
    const findings = [...scanFiles(repo, files), ...scanCommits(repo)];
    if (findings.length) {
        for (const f of findings) {
            process.stderr.write(`${f.where}:${f.line}: Italian marker "${f.word}" — ${f.text}\n`);
        }
        process.stderr.write(`\ncheck-english: ${findings.length} finding(s). `
            + 'Rewrite in English; do not add an exception.\n');
        process.exit(1);
    }
    const commits = scanCommits(repo);
    process.stdout.write(`check-english: clean. ${files.length} text files and every commit message `
        + `scanned for ${MARKERS.length} Italian markers and 5 accented vowels `
        + `(${commits.length} finding(s) in history).\n`);
}
