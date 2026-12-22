// tools/db/textsearch.sh's build held to its stops: each check it makes before apt installs the build's tools stops the build there.
//
// @lesson -- apt's plan of its downloads is searched for the two pinned packages once apt has made it: a plan apt cannot make
// holds no URI, and a search of its output alone would read it as a plan that fetches neither. The build runs here on stubs of
// apt-get, apt-mark, curl, dpkg, dpkg-query, make, mktemp, nproc, sha256sum and tar, each logging its call, the script's two apt
// directories moved under the case's own, and the digests the stubs give the pinned ones: what is held is where the build stops.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const REPO = join(import.meta.dirname, '../..');
const SCRIPT = readFileSync(join(REPO, 'tools/db/textsearch.sh'), 'utf8');
const NAMES = ['apt-get', 'apt-mark', 'curl', 'dpkg', 'dpkg-query', 'make', 'mktemp', 'nproc', 'sha256sum', 'tar'];

// One stub for every name: it logs its call, and answers as the case's PLAN says apt's plan goes.
const STUB = `#!/bin/sh
name=\${0##*/}
printf '%s %s\\n' "$name" "$*" >> "$CASE/calls"
case $name in
  dpkg-query) case "$*" in *libpq5) echo '18.7-1.pgdg12+2' ;; *) echo '17.12-1.pgdg12+1' ;; esac ;;
  dpkg) echo amd64 ;;
  mktemp) mkdir "$CASE/work" && echo "$CASE/work" ;;
  nproc) echo 1 ;;
  sha256sum) printf '%s  %s\\n' "$(grep -F "\${1##*/} " "$CASE/digests" | cut -d' ' -f2)" "$1" ;;
  curl) out=; prev=; for a; do [ "$prev" = -o ] && out=$a; prev=$a; done; mkdir -p "\${out%/*}"; echo 'invented bytes' > "$out" ;;
  apt-get) case "$*" in
      *--print-uris*) case "$PLAN" in
          fails) echo 'E: an invented planning error' >&2; exit 100 ;;
          fetches) echo "'https://invented.invalid/pool/libpq-dev_1.0_amd64.deb' libpq-dev_1.0_amd64.deb 1 SHA256:0" ;;
        esac ;;
      install\\ -y\\ *build-essential*) : > "$CASE/installed" ;;
    esac ;;
esac
exit 0
`;

/** The build, run on the stubs with apt's plan as `plan` says: its exit, its stderr, and the calls the stubs logged. */
function build(plan: 'made' | 'fails' | 'fetches'): { status: number | null; stderr: string; calls: string[]; installed: boolean } {
    const dir = mkdtempSync(join(tmpdir(), 'textsearch-'));
    try {
        const bin = join(dir, 'bin');
        mkdirSync(bin);
        for (const name of NAMES) {
            writeFileSync(join(bin, name), STUB);
            chmodSync(join(bin, name), 0o755);
        }
        const copy = SCRIPT.replaceAll('/var/cache/apt/archives', join(dir, 'cache')).replaceAll('/var/lib/apt/lists', join(dir, 'lists'));
        assert.ok(!/\/var\/(cache|lib)\/apt/.test(copy), 'the copy writes under the case alone');
        writeFileSync(join(dir, 'textsearch.sh'), copy);
        const pins = [...SCRIPT.matchAll(/\/([^/\s]+_amd64\.deb) ([0-9a-f]{64})$/gm)].map((m) => `${m[1]} ${m[2]}`);
        const archive = /^SHA256=([0-9a-f]{64})$/m.exec(SCRIPT)?.[1];
        assert.equal(pins.length, 2, 'two pinned .debs for amd64');
        writeFileSync(join(dir, 'digests'), [...pins, `pg_textsearch.tar.gz ${archive}`].join('\n') + '\n');
        const r = spawnSync('/bin/sh', [join(dir, 'textsearch.sh'), 'build'], {
            cwd: dir, encoding: 'utf8', timeout: 60_000,
            env: { PATH: `${bin}:/usr/bin:/bin`, CASE: dir, PLAN: plan, TMPDIR: dir },
        });
        const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trimEnd().split('\n') : [];
        return { status: r.status, stderr: r.stderr, calls, installed: existsSync(join(dir, 'installed')) };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('a plan apt makes, fetching neither pinned package: the build installs the checked files and builds', () => {
    const r = build('made');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.installed);
    assert.ok(r.calls.some((c) => c.startsWith('make ')));
});

test('a plan apt cannot make stops the build with apt\'s message, before apt installs anything', () => {
    const r = build('fails');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /E: an invented planning error/);
    assert.ok(!r.installed, 'apt installed nothing');
    assert.ok(!r.calls.some((c) => c.startsWith('make ')), 'nothing was built');
});

test('a plan that fetches a pinned package stops the build before apt installs anything', () => {
    const r = build('fetches');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /apt would fetch a pinned package/);
    assert.ok(!r.installed);
});
