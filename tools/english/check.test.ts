// What gate 8 skips by name. One path and no other: the gate's own word list. A second path, or a
// pattern in place of a name, is how an exception list grows. The word list is pinned here: its
// comment lines as they stand, and every other line one lowercase word the gate looks for, so
// neither half carries text no gate reads.
// And the one file it skips by its path and hash, the Public Suffix List: the bytes of its pinned
// revision skipped, any other bytes at its path scanned. Every other file is read, whatever its
// name and its bytes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    ADMITTED_BY_HASH, MARKER_FILE, MARKERS, PUBLIC_SUFFIX_FILE, TOKENIZER_PIECES_FILE, UNSCANNED, admittedByHash, scanText,
    scannedFiles,
} from './check.ts';
import { repoFiles } from '../files.ts';

const REPO = join(import.meta.dirname, '..', '..');

test('gate 8 skips exactly one path, by name', () => {
    assert.deepEqual(UNSCANNED, ['tools/english/markers.txt']);
    assert.deepEqual([MARKER_FILE], UNSCANNED);
    const files = scannedFiles(REPO);
    for (const skipped of UNSCANNED) assert.ok(!files.includes(skipped), skipped);
    // Its neighbours are scanned: the exception is the file, not its directory.
    for (const scanned of ['tools/english/check.ts', 'tools/english/check.test.ts']) {
        assert.ok(files.includes(scanned), scanned);
    }
});

test('the word list is its pinned comment lines, then one lowercase word a line, and nothing else', () => {
    // @lesson -- nothing read the comment lines of a file gate 8 does not scan: a line of Italian
    // prose added there as a comment passed gate 8 and both suites that read the file.
    const lines = readFileSync(join(REPO, MARKER_FILE), 'utf8').split('\n');
    assert.equal(lines.pop(), '', 'the file ends with a newline');
    const comments = lines.slice(0, 8);
    assert.ok(comments.every((line) => line.startsWith('#')));
    assert.equal(createHash('sha256').update(comments.join('\n'), 'utf8').digest('hex'),
        '87340248a3de2ef613df544c0635d5a5ad745dc119793e463840c5c02ffa44ef',
        'the comment lines are pinned as they stand; changing them changes this hash, on purpose');
    const words = lines.slice(8);
    for (const word of words) assert.match(word, /^\p{Ll}+$/u, 'a data line is one lowercase word');
    assert.deepEqual(words, MARKERS, 'every data line is a word the gate looks for');
});

test('gate 8 skips two files by their path and the hash of their bytes, the Public Suffix List and the tokenizer\'s pieces, and scans their neighbours', () => {
    assert.deepEqual(ADMITTED_BY_HASH, [PUBLIC_SUFFIX_FILE, TOKENIZER_PIECES_FILE]);
    assert.equal(TOKENIZER_PIECES_FILE.path, 'services/masker/src/ner/pieces.txt');
    const pieces = readFileSync(join(REPO, TOKENIZER_PIECES_FILE.path));
    assert.equal(createHash('sha256').update(pieces).digest('hex'), TOKENIZER_PIECES_FILE.sha256,
        'the pieces are those of the pinned tokenizer: another tokenizer is a new hash, written in check.ts on purpose');
    assert.equal(admittedByHash(TOKENIZER_PIECES_FILE.path, pieces), true);
    assert.ok(!scannedFiles(REPO).includes(TOKENIZER_PIECES_FILE.path));
    assert.ok(scannedFiles(REPO).includes('services/masker/src/ner/tokens.ts'), 'its reader is scanned');
    assert.equal(PUBLIC_SUFFIX_FILE.path, 'services/masker/src/detectors/publicSuffixList.txt');
    const bytes = readFileSync(join(REPO, PUBLIC_SUFFIX_FILE.path));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), PUBLIC_SUFFIX_FILE.sha256,
        'the list is the bytes of its pinned revision: an update is a new hash, written in check.ts on purpose');
    assert.equal(admittedByHash(PUBLIC_SUFFIX_FILE.path, bytes), true);
    const files = scannedFiles(REPO);
    assert.ok(!files.includes(PUBLIC_SUFFIX_FILE.path));
    for (const scanned of ['services/masker/src/detectors/publicSuffix.ts', 'services/masker/src/detectors/domain.ts']) {
        assert.ok(files.includes(scanned), scanned);
    }
    // The admission is the bytes, not the path: the same path with one byte changed, or the same bytes elsewhere, is
    // scanned as every file is.
    const changed = Uint8Array.from(bytes);
    changed[changed.length - 2] ^= 1;
    assert.equal(admittedByHash(PUBLIC_SUFFIX_FILE.path, changed), false);
    assert.equal(admittedByHash('services/masker/src/detectors/domain.ts', bytes), false);
});

test('the tokenizer\'s pieces hold what the gate exists to find: the day they hold none, the admission goes', () => {
    const findings = scanText(TOKENIZER_PIECES_FILE.path, readFileSync(join(REPO, TOKENIZER_PIECES_FILE.path), 'utf8'));
    assert.ok(findings.length > 0);
    assert.ok(findings.every((f) => f.line > 4), 'pieces of the vocabulary, and no line of its header');
});

test('the Public Suffix List holds what the gate exists to find, in one rule: the day it holds none, the admission goes', () => {
    const findings = scanText(PUBLIC_SUFFIX_FILE.path, readFileSync(join(REPO, PUBLIC_SUFFIX_FILE.path), 'utf8'));
    assert.equal(findings.length, 1);
    assert.match(findings[0].text, /^[a-z-]+\.it$/u, 'a rule of the list, a zone under it, and no line of its header');
});

test('gate 8 reads every file, whatever its name: the masker\'s Python runtime, its TOML and its lock, a dotfile', () => {
    // What a list of extensions can leave out: a Python runtime, its TOML and its lock, a dotfile, a script with no extension.
    const files = scannedFiles(REPO);
    for (const f of ['services/masker/ner-runtime/server.py', 'services/masker/ner-runtime/pyproject.toml', 'services/masker/ner-runtime/uv.lock',
        '.gitignore', 'tools/node']) {
        assert.ok(files.includes(f), f);
    }
    // Every other path of the tree is one it skips by name or by hash; a NUL in a file hides nothing (tools/files.test.ts).
    for (const f of repoFiles(REPO)) {
        assert.ok(files.includes(f) || UNSCANNED.includes(f) || ADMITTED_BY_HASH.some((a) => a.path === f), f);
    }
    assert.ok(scanText('server.py', `# ${MARKERS[0]} x\n`).length > 0, 'a marker in such a file is found as in any file');
});
