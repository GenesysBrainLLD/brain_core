// @lesson -- the text gates see a file that has been written, not only one that has been staged, and still not one the ignore rules
// exclude (tools/files.ts). On a clean tree no file is untracked, so these lessons make the condition -- a sandbox repository whose
// tracked files break no gate, one untracked file that breaks each, and one ignored file that breaks them too -- and drive each gate's own
// enumerator, so that a gate that stops delegating is red here. Both ways are held: a gate that stops seeing untracked files is blind,
// and one that stops honouring --exclude-standard reads node_modules and build output. Gate 14 is held besides for a name git quotes, a
// byte above 0x7f: without `-z` the quoted name ends in a quote, not `.ts`, and its own filter drops the file; its sandbox is its own, for
// it scans only `.ts` under a product root.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { repoFiles } from './files.ts';
import * as additive from './additive/check.ts';
import * as bytes from './bytes/check.ts';
import * as english from './english/check.ts';
import * as pointers from './pointers/check.ts';

/**
 * The probe's body breaks the three gates that read a document at once, each fixture assembled rather than written out: gate 8 scans this
 * very file and has no exception list, so a literal break here would make the suite's own source red. The break is the sandbox's alone.
 */
const MARKER = english.MARKERS[0];              // gate 8, read off the gate's own list
const CONTROL_BYTE = '\u0000';                  // gate 11, an escape in this source
const DEAD_POINTER = 'docs/no-such-file.md';    // gate 10: paths resolve only in .md

const PROBE = 'probe.md';
const IGNORED = 'build/probe.md';

const BODY = [
    `an Italian marker: ${MARKER}`,
    `a raw control byte: ${CONTROL_BYTE}`,
    `a pointer that does not resolve: ${DEAD_POINTER}`,
    '',
].join('\n');

/**
 * A repository in the one state the defect needs: the probe written and not staged.
 * Nothing is committed, because `--cached` already lists a staged path and a commit
 * would need an identity this test has no business configuring.
 */
function sandbox(): string {
    const dir = mkdtempSync(join(tmpdir(), 'files-'));
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore', timeout: 60_000 });
    git('init', '-q');
    writeFileSync(join(dir, '.gitignore'), 'build/\n', 'utf8');
    writeFileSync(join(dir, 'kept.md'), 'nothing wrong with this one\n', 'utf8');
    git('add', '.gitignore', 'kept.md');
    writeFileSync(join(dir, PROBE), BODY, 'utf8');
    mkdirSync(join(dir, 'build'), { recursive: true });
    writeFileSync(join(dir, IGNORED), BODY, 'utf8');
    return dir;
}

function inSandbox(body: (dir: string) => void): void {
    const dir = sandbox();
    try { body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Each gate's own file list, by the name they all share. */
const ENUMERATORS: Array<[gate: string, list: (repo: string) => string[]]> = [
    ['gate 8  english', english.scannedFiles],
    ['gate 10 pointers', pointers.scannedFiles],
    ['gate 11 bytes', bytes.scannedFiles],
];

/** Each gate's own verdict over a file list, reduced to the lines it would print. */
const VERDICTS: Array<[gate: string, run: (repo: string, files: string[]) => string[]]> = [
    ['gate 8  english', (repo, files) => english.scanFiles(repo, files).map((f) => `${f.where}:${f.line}`)],
    ['gate 10 pointers', (repo, files) => pointers.check(repo, files).map((f) => `${f.file}:${f.line}`)],
    ['gate 11 bytes', (repo, files) => bytes.check(repo, files, [])],
];

for (const [gate, list] of ENUMERATORS) {
    test(`${gate} enumerates a file that is written but not staged`, () => {
        inSandbox((dir) => {
            assert.ok(list(dir).includes(PROBE),
                `${gate} does not see ${PROBE} until it is staged, which is the whole defect`);
        });
    });

    test(`${gate} still does not enumerate an ignored file`, () => {
        inSandbox((dir) => {
            assert.ok(!list(dir).includes(IGNORED),
                `${gate} reaches into an ignored directory: --exclude-standard has been dropped`);
        });
    });

    test(`${gate} enumerates a tracked file`, () => {
        inSandbox((dir) => assert.ok(list(dir).includes('kept.md')));
    });
}

for (const [gate, run] of VERDICTS) {
    test(`${gate} goes red on the unstaged file, not merely counts it`, () => {
        // Enumerating the file and reporting it are two claims. This is the second one:
        // the gate's own verdict names the probe, and names nothing in the ignored tree.
        inSandbox((dir) => {
            const lines = run(dir, ENUMERATORS.find(([g]) => g === gate)![1](dir));
            assert.ok(lines.some((l) => l.includes(PROBE)),
                `${gate} saw ${PROBE} and said nothing: ${JSON.stringify(lines)}`);
            assert.ok(!lines.some((l) => l.includes('build/')),
                `${gate} reported a finding inside an ignored directory: ${JSON.stringify(lines)}`);
        });
    });
}

/**
 * Gate 14's own sandbox: the rule it enforces is "no product source reads a column that an additive table supersedes", so the probe
 * needs a manifest declaring the column and a product `.ts` that names it. The filename is ASSEMBLED from an escape, as the fixtures
 * above are: gate 8 scans this file and refuses a grave accent in it, so the accented byte exists in the sandbox and not in this source.
 */
const SUPERSEDED_COLUMN = 'administrators';
const ACCENTED = `caff\u00e8.ts`;
const ADDITIVE_PROBE = `services/core/src/${ACCENTED}`;
const ADDITIVE_IGNORED = `build/${ACCENTED}`;
const ADDITIVE_BODY = `export const owners = row.${SUPERSEDED_COLUMN};\n`;

function additiveSandbox(): string {
    const dir = mkdtempSync(join(tmpdir(), 'files-additive-'));
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore', timeout: 60_000 });
    git('init', '-q');
    writeFileSync(join(dir, '.gitignore'), 'build/\n', 'utf8');
    mkdirSync(join(dir, 'services/core/db'), { recursive: true });
    writeFileSync(join(dir, additive.MANIFEST), `${JSON.stringify({
        additive: [{ table: 'project_admins', supersedes_column: `projects.${SUPERSEDED_COLUMN}` }],
    })}\n`, 'utf8');
    mkdirSync(join(dir, 'services/core/src'), { recursive: true });
    writeFileSync(join(dir, 'services/core/src/kept.ts'), 'export const ok = 1;\n', 'utf8');
    git('add', '.gitignore', additive.MANIFEST, 'services/core/src/kept.ts');
    // Written and not staged, the window every text gate must see, and named with a byte git quotes, the one gate 14 must see besides.
    writeFileSync(join(dir, ADDITIVE_PROBE), ADDITIVE_BODY, 'utf8');
    mkdirSync(join(dir, 'build'), { recursive: true });
    writeFileSync(join(dir, ADDITIVE_IGNORED), ADDITIVE_BODY, 'utf8');
    return dir;
}

function inAdditiveSandbox(body: (dir: string) => void): void {
    const dir = additiveSandbox();
    try { body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('gate 14 enumerates a .ts whose name git quotes', () => {
    // Without -z this is the whole defect: `git ls-files` returns the name wrapped in
    // quotes, so it does not end in .ts and the gate's filter drops it.
    inAdditiveSandbox((dir) => {
        assert.ok(additive.scannedFiles(dir).includes(ADDITIVE_PROBE),
            `gate 14 does not see ${ADDITIVE_PROBE}: a quoted name does not end in .ts`);
    });
});

test('gate 14 still does not enumerate an ignored file', () => {
    inAdditiveSandbox((dir) => {
        assert.ok(!additive.scannedFiles(dir).includes(ADDITIVE_IGNORED),
            'gate 14 reaches into an ignored directory: --exclude-standard has been dropped');
    });
});

test('gate 14 enumerates a tracked source', () => {
    inAdditiveSandbox((dir) => {
        assert.ok(additive.scannedFiles(dir).includes('services/core/src/kept.ts'));
    });
});

test('gate 14 keeps all four of its filters after delegating', () => {
    // The delegation replaces the enumeration, not the selection. Each of the four is
    // given a file it must drop, all four with a quoted name so the enumerator cannot be
    // the thing rejecting them.
    inAdditiveSandbox((dir) => {
        const dropped = [
            `services/core/src/spec.test.ts`,
            `services/core/src/schema/${ACCENTED}`,
            `tools/${ACCENTED}`,
            `services/core/src/notes.md`,
        ];
        for (const rel of dropped) {
            mkdirSync(join(dir, rel, '..'), { recursive: true });
            writeFileSync(join(dir, rel), ADDITIVE_BODY, 'utf8');
        }
        const listed = additive.scannedFiles(dir);
        assert.ok(listed.includes(ADDITIVE_PROBE), 'the probe must still be enumerated');
        for (const rel of dropped) {
            assert.ok(!listed.includes(rel), `gate 14 should not scan ${rel}`);
        }
    });
});

test('gate 14 goes red on the quoted name, not merely counts it', () => {
    // Enumerating the file and reporting it are two claims. This is the second one: the
    // gate's own verdict names the probe, and names nothing in the ignored tree.
    inAdditiveSandbox((dir) => {
        const failures = additive.supersededReads(dir, additive.scannedFiles(dir));
        assert.ok(failures.some((f) => f.includes(ADDITIVE_PROBE)),
            `gate 14 saw ${ADDITIVE_PROBE} and said nothing: ${JSON.stringify(failures)}`);
        assert.ok(!failures.some((f) => f.includes('build/')),
            `gate 14 reported a finding inside an ignored directory: ${JSON.stringify(failures)}`);
    });
});

test('a path under an unresolved merge is enumerated once, not once per stage', () => {
    // `--cached` lists a path once per index stage, so a conflicted file comes back two
    // or three times and every finding inside it would be reported that many times.
    // Measured on this machine, not assumed, which is why it is pinned here.
    const dir = mkdtempSync(join(tmpdir(), 'files-merge-'));
    const git = (...args: string[]) => execFileSync(
        'git', ['-C', dir, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...args],
        { stdio: 'ignore', timeout: 60_000 },
    );
    try {
        git('init', '-q');
        writeFileSync(join(dir, 'c.md'), 'base\n', 'utf8');
        git('add', 'c.md');
        git('commit', '-qm', 'base');
        const base = execFileSync('git', ['-C', dir, 'symbolic-ref', '--short', 'HEAD'],
            { encoding: 'utf8', timeout: 60_000 }).trim();
        git('checkout', '-q', '-b', 'other');
        writeFileSync(join(dir, 'c.md'), 'theirs\n', 'utf8');
        git('add', 'c.md');
        git('commit', '-qm', 'theirs');
        git('checkout', '-q', base);
        writeFileSync(join(dir, 'c.md'), 'ours\n', 'utf8');
        git('add', 'c.md');
        git('commit', '-qm', 'ours');
        // Expected to exit non-zero: the conflict is the state under test.
        try { git('merge', 'other'); } catch { /* conflicted, which is the point */ }

        const staged = execFileSync('git', ['-C', dir, 'ls-files', '-z', '--cached'],
            { encoding: 'utf8', timeout: 60_000 }).split('\0').filter(Boolean);
        assert.ok(staged.filter((f) => f === 'c.md').length > 1,
            'the sandbox is not actually in a conflicted state, so this test proves nothing');
        assert.deepEqual(repoFiles(dir).filter((f) => f === 'c.md'), ['c.md']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
