// @lesson -- the masker holds no X25519 key, and a line that names one reads to whoever opens it as a key the masker holds. Every file the
// repository tracks is read but those LEFT_OUT names, which it never opens: a line that names X25519, in any case, is red, but in the files
// DECLARED lists, each by its count of such lines. A file it means to read and cannot is red. Seen red in the same run on lines planted.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { goldSet } from '../gold/sets.ts';
import { leftOut } from '../privateDatasets.ts';

const REPO = join(import.meta.dirname, '..', '..');
/** This census, which plants the lines it is seen red on. */
const SELF = relative(REPO, import.meta.filename);
const KIND = /x25519/i;
const HELD_OUT = goldSet('detection-held-out');

/** The files the census leaves out, each by why, none of them ever opened by it. */
const LEFT_OUT: Readonly<Record<string, string>> = {
    [SELF]: 'this census, which plants the lines it is seen red on',
    [HELD_OUT.cases]: 'the held-out part of the detection set, which no builder opens',
    [HELD_OUT.pinned]: 'its pinned outcomes, held out with it',
};

/** The files that name the kind, by their count of lines that do: another key of the kind, or one of the masker's refused. */
const DECLARED: Readonly<Record<string, number>> = {
    /** A client's reply key of the kind, refused by the edge's token route. */
    'services/core/src/http/edgeTokenRoute.test.ts': 1,
    /** A document of the masker's secrets that holds a key of the kind, refused. */
    'services/masker/src/custody/secretStore.test.ts': 7,
    /** A backup copy whose payload holds keys of the kind besides K_wrap's ring, refused. */
    'tools/custody/backupInterop.test.ts': 6,
    /** The installation's copies' key, another key of the kind, which no masker holds: made on the machine, and the format it reads. */
    'deploy/README.md': 2,
    /** The copies' encryption to that key, its kind named once. */
    'tools/copies/age.ts': 3,
    /** Its header's stanza, as the format writes it, and a second reading of the format's specification, which makes keys of the kind. */
    'tools/copies/age.test.ts': 12,
    /** The copies' key as PKCS#8 holds it, which the folder's copy leaves out by its bytes. */
    'tools/copies/copies.ts': 1,
    /** A private key of the kind in a JWK, which the folder's copy leaves out, and a recipient of the kind made for a lesson. */
    'tools/copies/copies.test.ts': 3,
};

/** The files the repository tracks, each once. */
const tracked = (repo: string): string[] => [...new Set(execFileSync('git', ['-C', repo, 'ls-files', '-z', '--cached'], { encoding: 'utf8', maxBuffer: 64 << 20 })
    .split('\0').filter(Boolean))].sort();

/** The numbers, from 1, of a text's lines that name the kind. */
function namingLines(text: string): number[] {
    return text.split('\n').flatMap((line, i) => (KIND.test(line) ? [i + 1] : []));
}

/** Each file's count of lines that name the kind, those LEFT_OUT never opened; a file of none is not listed; a file it cannot read, thrown. */
function census(files: readonly string[], read = (file: string) => readFileSync(join(REPO, file), 'utf8')): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const file of files) {
        if (Object.hasOwn(LEFT_OUT, file)) continue;
        let text: string;
        try {
            text = read(file);
        } catch (error) {
            throw new Error(`the census cannot read ${file}: ${(error as Error).message}`);
        }
        const lines = namingLines(text).length;
        if (lines > 0) counts[file] = lines;
    }
    return counts;
}

test('@lesson no file the repository tracks names an X25519 key, but the files declared: another key of the kind, or the masker\'s refused; the files left out named, never opened, the held-out ones among them; a file it cannot read, red', () => {
    const files = tracked(REPO);
    // A private dataset the tree leaves out, as the public snapshot does (tools/privateDatasets.ts), is no file of it to leave out.
    const apart = leftOut(REPO);
    const left = Object.keys(LEFT_OUT).filter((file) => !apart.includes(file));
    assert.ok(files.length > 1000 && left.every((file) => files.includes(file)) && apart.every((file) => !files.includes(file)),
        `the positive control: ${files.length} files, those left out among them`);
    assert.deepEqual(census(files), DECLARED);
    // Seen red in the same run: a file it means to read and cannot; and every file read but those left out, which a reader refusing them,
    // the held-out ones by their sets' own names, never sees.
    assert.throws(() => census(['services/masker/src/no-such-file.ts']), /the census cannot read services\/masker\/src\/no-such-file\.ts/);
    const opened: string[] = [];
    census(files, (file) => {
        if (Object.hasOwn(LEFT_OUT, file) || file === goldSet('detection-held-out').cases || file === goldSet('detection-held-out').pinned) throw new Error(`opened ${file}`);
        opened.push(file);
        return '';
    });
    assert.equal(opened.length, files.length - left.length);
    // A use, a member and a key's kind planted, in any case.
    assert.deepEqual(namingLines('use: \'wrap-x25519\'\nwrapX25519: []\ngenerateKeyPairSync(\'X25519\')\nnone'), [1, 2, 3]);
});
