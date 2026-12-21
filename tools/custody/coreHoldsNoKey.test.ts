// The core's configuration names no secret of the masker's: its private keys, K_wrap and K_cont are configured
// by names that start with MASKER_SECRET_PREFIX, its development secret file carries MASKER_SECRETS_FORMAT, both read off the masker's own
// module (services/masker/src/custody/types.ts) and refused anywhere in what configures or runs the core: a core that named one could be
// handed the secret, its configuration reading as nothing wrong. What runs the core is read off its closure (tools/boundaries/
// maskerClosure.ts, coreClosure): every module its product code reaches, wherever it sits, and every file of each package one of them is
// in, so that no package a list leaves out is unread; what configures it without being imported is CORE_PLACES. The match is on the
// files' text once a string's escapes are read -- \xHH, \uHHHH, \u{H...} and \/, as JavaScript and JSON read them --, case aside. The
// control, in the same run: the scan finds both names in the masker's module, and every place holds files. What it cannot see: a name
// the core assembles at run time or reads from a file, and what an installation's own settings give it beside the deployment's manifests.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MASKER_SECRET_PREFIX, MASKER_SECRETS_FORMAT } from '../../services/masker/src/custody/types.ts';
import { coreClosure, type Closure } from '../boundaries/maskerClosure.ts';
import { repoFiles } from '../files.ts';

const REPO = join(import.meta.dirname, '..', '..');

/**
 * What configures or runs the core that no import of it reaches: its service, gate 13's database tools, CI's workflow and what it runs --
 * every job's script, the test runner, the gates' entry points, the Node, the package's scripts --, the core's image, its pods' start's
 * script, and every manifest and example of the deployment but the masker's own, the core's patch and the kustomization among them.
 */
const CORE_PLACES: readonly RegExp[] = [
    /^services\/core\//,
    /^tools\/db\//,
    /^\.github\/workflows\//,
    /^tools\/ci$/,
    /^tools\/run-tests$/,
    /^tools\/tests\//,
    /^tools\/check-[^/]+$/,
    /^tools\/node$/,
    /^package\.json$/,
    /^deploy\/images\/core\//,
    /^deploy\/images\/own\.sh$/,
    /^deploy\/kubernetes\/(?!masker\.yaml$)/,
    /^deploy\/rehearsal\//,
    /^deploy\/example\/(?!masker\.env$)/,
];

/** The packages the core runs with: the directory, packages/<name>/, of each package a module of its closure is in. */
function corePackages(closure: Closure): string[] {
    return [...new Set(closure.modules.flatMap((m) => /^packages\/[^/]+\//.exec(m)?.[0] ?? []))].sort();
}

/** Each of `files` that configures or runs the core: in a place of CORE_PLACES, in a package it runs with, or a module of its closure. */
function coreFiles(files: readonly string[], closure: Closure): string[] {
    const packages = corePackages(closure);
    const modules = new Set(closure.modules);
    return files.filter((f) => CORE_PLACES.some((place) => place.test(f)) || packages.some((p) => f.startsWith(p)) || modules.has(f));
}

/** The names of the masker's secrets, as its own module declares them. */
const NAMES: readonly string[] = [MASKER_SECRET_PREFIX, MASKER_SECRETS_FORMAT];

/** A text with the escapes a string spells a character with read as that character: \xHH, \uHHHH, \u{H...}, \/, an identity escape, a line continuation. */
function unescaped(text: string): string {
    return text
        .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (all, hex: string) => { const n = Number.parseInt(hex, 16); return n <= 0x10ffff ? String.fromCodePoint(n) : all; })
        .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
        .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
        .replace(/\\\//g, '/')
        // A line continuation spells nothing, and an identity escape spells its character.
        .replace(/\\\r?\n/g, '')
        .replace(/\\([^\n])/g, '$1');
}

/** Each file of `files` under `root` whose text holds one of `names`, escapes read and case aside, as `file: name`. */
function holders(root: string, files: readonly string[], names: readonly string[]): string[] {
    const found: string[] = [];
    for (const file of files) {
        // latin1 keeps every byte one character: the names are ASCII, and no other byte can turn into one of theirs.
        const text = unescaped(readFileSync(join(root, file)).toString('latin1')).toLowerCase();
        for (const name of names) if (text.includes(name.toLowerCase())) found.push(`${file}: ${name}`);
    }
    return found;
}

test('the names of the masker\'s secrets are read off its own module, where the same scan finds them: the positive control', () => {
    assert.match(MASKER_SECRET_PREFIX, /^[A-Z][A-Z0-9_]{7,}$/, 'a prefix of environment variables, long enough to name nothing else');
    assert.match(MASKER_SECRETS_FORMAT, /^[a-z0-9]+\/[0-9]+$/, 'a format tag');
    const custody = 'services/masker/src/custody/types.ts';
    assert.deepEqual(holders(REPO, [custody], NAMES), NAMES.map((n) => `${custody}: ${n}`));
});

test('the scan reads a name spelled with an escape inside it, or in another case, and passes a near miss: the positive control of the reading', () => {
    // @lesson -- red with the bytes read as they are: the format tag JSON-escaped, and an escape inside the prefix, pass unread.
    const dir = mkdtempSync(join(tmpdir(), 'core-holds-no-key-'));
    try {
        const spelled: Record<string, string> = {
            'json.json': '{"format": "gbsecrets\\/1"}',
            'x.ts': "const v = process.env['GENESYSBRAIN\\x5fMASKER_SECRETS_FILE'];",
            'u.ts': "const v = process.env['GENESYSBRAIN_MASKER\\u005fSECRETS_FILE'];",
            'braces.ts': "const v = 'GENESYSBRAIN_MASKER_SECRE\\u{54}S_FILE';",
            'case.yml': 'env:\n  genesysbrain_masker_secrets_file: x\n',
            'near.ts': "const v = 'GENESYSBRAIN_MASKER_SECRE'; const w = 'gbsecrets/2';",
            'identity.ts': "const v = process.env['GENESYSBRAIN\\_MASKER_SECRETS_FILE'];",
            'continued.ts': "const v = process.env['GENESYSBRAIN_MASKER_\\\nSECRETS_FILE'];",
        };
        for (const [file, text] of Object.entries(spelled)) writeFileSync(join(dir, file), text);
        assert.deepEqual(holders(dir, Object.keys(spelled).sort(), NAMES), [
            `braces.ts: ${MASKER_SECRET_PREFIX}`, `case.yml: ${MASKER_SECRET_PREFIX}`, `continued.ts: ${MASKER_SECRET_PREFIX}`,
            `identity.ts: ${MASKER_SECRET_PREFIX}`, `json.json: ${MASKER_SECRETS_FORMAT}`, `u.ts: ${MASKER_SECRET_PREFIX}`, `x.ts: ${MASKER_SECRET_PREFIX}`,
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('no file that configures or runs the core names a secret of the masker\'s: its service, the packages it runs with, its database tools and the CI workflow', async () => {
    const files = repoFiles(REPO);
    const closure = await coreClosure(REPO);
    const scanned = coreFiles(files, closure);
    // Every place the law names holds files: a place it misspells reads nothing, and is red here.
    for (const place of CORE_PLACES) assert.ok(scanned.some((f) => place.test(f)), `${String(place)} matches no file`);
    assert.ok(scanned.includes('.github/workflows/ci.yml'), 'the workflow is read');
    for (const runner of ['tools/ci', 'tools/run-tests', 'tools/tests/run.ts', 'tools/check-schema', 'tools/node', 'package.json']) {
        assert.ok(scanned.includes(runner), `${runner}, which runs the core in CI, is read`);
    }
    for (const deployed of ['deploy/kubernetes/core.yaml', 'deploy/kubernetes/schema-step.yaml', 'deploy/kubernetes/kustomization.yaml', 'deploy/images/own.sh',
        'deploy/images/core/Dockerfile', 'deploy/example/core.env', 'deploy/example/kustomization.yaml']) {
        assert.ok(scanned.includes(deployed), `${deployed}, which configures or starts the core's pods, is read`);
    }
    // The packages it runs with, off its closure, each file of them, and every module of the closure wherever it sits.
    assert.deepEqual(corePackages(closure), ['packages/anchor/', 'packages/auth-server/', 'packages/db/', 'packages/gbtag/', 'packages/kernel-authorization/', 'packages/kernel-contract/', 'packages/line-writer/', 'packages/masker-wire/', 'packages/model-client/', 'packages/seal/', 'packages/surface/']);
    assert.deepEqual(closure.modules.filter((m) => !scanned.includes(m)), [], 'every module of the core\'s closure is read');
    assert.ok(scanned.includes('packages/surface/emitted/openapi-core.json'), 'a package\'s files beside its modules are read');
    assert.deepEqual(holders(REPO, scanned, NAMES), []);
});

test('@lesson the packages the core runs with are its closure\'s: a relay in a package no list named, which the core imports, is read and refused; the lawful core passes: run over a sandbox the test writes', async () => {
    // A module in a package no hand-written list names, reached by a module of the core, names the masker's secret file: a list
    // alone passes it, the closure reaches it. The permission, in the same sandbox: a package the core does not reach is not the
    // core's, and names the prefix unread; the core's own modules and a package it reaches, clean, are read and pass.
    const relay = 'packages/relay/src/env.ts';
    const sandbox: Record<string, string> = {
        [relay]: `export const secretsFile = process.env['${MASKER_SECRET_PREFIX}S_FILE'];\n`,
        'services/core/src/config.ts': "import { secretsFile } from '../../../packages/relay/src/env.ts';\nimport { clean } from '../../../packages/clean/src/clean.ts';\n"
            + 'export const config = [secretsFile, clean];\n',
        'packages/clean/src/clean.ts': 'export const clean = 1;\n',
        'packages/clean/README.md': 'A package the core runs with.\n',
        // Not the core's: nothing of the core reaches it.
        'packages/unreached/src/other.ts': `export const other = '${MASKER_SECRET_PREFIX}S_FILE';\n`,
    };
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'core-holds-no-key-relay-')));
    try {
        for (const [file, text] of Object.entries(sandbox)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        mkdirSync(join(dir, 'apps'));
        for (const file of ['.dependency-cruiser.cjs', 'tsconfig.json']) copyFileSync(join(REPO, file), join(dir, file));
        const closure = await coreClosure(dir);
        const files = Object.keys(sandbox).sort();
        // A hand-written list -- the service and four packages -- passes the relay.
        const listed = [/^services\/core\//, /^packages\/db\//, /^packages\/kernel-[^/]+\//, /^packages\/auth-server\//, /^packages\/surface\//];
        assert.deepEqual(holders(dir, files.filter((f) => listed.some((p) => p.test(f))), NAMES), []);
        assert.deepEqual(corePackages(closure), ['packages/clean/', 'packages/relay/']);
        assert.deepEqual(coreFiles(files, closure), ['packages/clean/README.md', 'packages/clean/src/clean.ts', relay, 'services/core/src/config.ts']);
        assert.deepEqual(holders(dir, coreFiles(files, closure), NAMES), [`${relay}: ${MASKER_SECRET_PREFIX}`]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
