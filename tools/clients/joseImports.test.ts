// The check of the clients' imports of jose (tools/clients/joseImports.ts), held both ways. The honest tree: every product module
// of the packages that seal and of the CLI read, none with a finding -- and the modules read many, the known ones among them, a
// walk that read nothing being the way such a check passes in silence. The negative controls: one fixture a form, in this test's
// text and never a file of the tree, each red for its own reason by name. And the permission: the allowed named import, an alias of
// an allowed name, the type-only imports, and what a package that seals may hold, each green.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { clientImportFindings, clientModules, joseFindings, JOSE_NAMES } from './joseImports.ts';

const REPO = join(import.meta.dirname, '..', '..');

/** A fixture: its form, its text, whether it stands in a package that seals, and what the check must find in it. */
type Fixture = readonly [form: string, text: string, sealing: boolean, found: readonly string[]];

const REFUSED: readonly Fixture[] = [
    // The forms that reach a name outside the list without naming it.
    ['the namespace import', "import * as jose from 'jose';\nexport const verify = jose.jwtVerify;\n", true, ['jose: a namespace import']],
    ['the default import', "import jose from 'jose';\nexport const all = jose;\n", true, ['jose: a default import']],
    ['the dynamic import of a constant', "const m = await import('jose');\nexport const verify = m.jwtVerify;\n", true, ['jose: a dynamic import']],
    ['the dynamic import of a template', 'export const load = () => import(`jose`);\n', true, ['jose: a dynamic import']],
    ['the dynamic import computed', "const name = ['jo', 'se'].join('');\nexport const m = await import(name);\n", true, ['import(name)']],
    ['the re-export of everything', "export * from 'jose';\n", true, ['jose: a re-export']],
    ['the re-export of a name', "export { jwtVerify } from 'jose';\n", true, ['jose: a re-export']],
    ['the re-export as a namespace', "export * as jose from 'jose';\n", true, ['jose: a re-export']],
    ['the local re-export of an imported name', "import { compactDecrypt } from 'jose';\nexport { compactDecrypt };\n", true, ['jose: compactDecrypt exported again']],
    ['the local re-export under another name', "import { compactDecrypt as open } from 'jose';\nexport { open as decrypt };\n", true, ['jose: compactDecrypt exported again']],
    ['the local re-export as the default', "import { compactDecrypt } from 'jose';\nexport default compactDecrypt;\n", true, ['jose: compactDecrypt exported again']],
    ['require', "const jose = require('jose');\nexport const verify = jose.jwtVerify;\n", true, ['require']],
    ['import = require', "import jose = require('jose');\nexport const verify = jose.jwtVerify;\n", true, ['jose: import = require']],
    ['the side-effect import', "import 'jose';\n", true, ['jose: a side-effect import']],
    ['an import of no name, which loads the module', "import {} from 'jose';\n", true, ['jose: a side-effect import']],
    ['an import whose every name is a type, which Node keeps as one of no name', "import { type JWK } from 'jose';\nexport type Key = JWK;\n", true, ['jose: a side-effect import']],
    // A name outside the list, under its own name or an allowed one's.
    ['a name outside the list', "import { jwtVerify } from 'jose';\nexport const verify = jwtVerify;\n", true, ['jose: jwtVerify is not in the list']],
    ['a name outside the list under an allowed alias', "import { jwtVerify as compactDecrypt } from 'jose';\nexport const open = compactDecrypt;\n", true, ['jose: jwtVerify is not in the list']],
    ['a name outside the list as a string', "import { 'createRemoteJWKSet' as keys } from 'jose';\nexport const set = keys;\n", true, ['jose: createRemoteJWKSet is not in the list']],
    // A subpath of jose, and the loaders that are not require.
    ['a jose/... subpath outside the list', "import { jwtVerify } from 'jose/jwt/verify';\nexport const verify = jwtVerify;\n", true, ['jose/jwt/verify: a subpath of jose']],
    ['another subpath', "import { createRemoteJWKSet } from 'jose/jwks/remote';\nexport const set = createRemoteJWKSet;\n", true, ['jose/jwks/remote: a subpath of jose']],
    ['a subpath even for an allowed name', "import { compactDecrypt } from 'jose/jwe/compact/decrypt';\nexport const open = compactDecrypt;\n", true, ['jose/jwe/compact/decrypt: a subpath of jose']],
    ['createRequire', "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const jose = load('jose');\n", true, ['createRequire', 'node:module: refused everywhere']],
    ['process.getBuiltinModule', "export const loader = process.getBuiltinModule('node:module');\n", true, ['getBuiltinModule']],
    ['the indirect eval', "export const m = await (0, eval)('import(\"jose\")');\n", true, ['eval']],
    ['Function with new', "export const m = await new Function('return import(\"jose\")')();\n", true, ['Function']],
    // Four more that load jose with the repository's Node.
    ['node:vm', "import { runInThisContext } from 'node:vm';\nexport const m = runInThisContext('0');\n", true, ['node:vm: refused everywhere']],
    ['node:worker_threads, a Worker on a string', "import { Worker } from 'node:worker_threads';\nexport const w = new Worker('import(\"jose\")', { eval: true });\n", true,
        ['eval', 'node:worker_threads: refused everywhere']],
    ['Function without new', "export const m = await Function('return import(\"jose\")')();\n", true, ['Function']],
    ['a constructor reached by a property', "export const m = await (() => 0).constructor('return import(\"jose\")')();\n", true,
        ["(() => 0).constructor('return import(\"jose\")')"]],
    // The rest of the closed list of modules, and the computed members of the global object and of process.
    ['node:module, by any name', "import { register } from 'module';\nexport const hook = register;\n", true, ['module: refused everywhere']],
    ['node:vm, in the app too', "import vm from 'node:vm';\nexport const run = vm;\n", false, ['node:vm: refused everywhere']],
    ['node:worker_threads, by a dynamic import', "export const threads = () => import('node:worker_threads');\n", false, ['node:worker_threads: refused everywhere']],
    ['node:child_process in a package that seals', "import { spawn } from 'node:child_process';\nexport const run = spawn;\n", true, ['node:child_process: refused in a package that seals']],
    ['a computed member of globalThis', "export const g = (name: string) => (globalThis as Record<string, unknown>)[name];\n", true, ['(globalThis as Record<string, unknown>)[name]']],
    ['a computed member of process', "export const p = (name: string) => process[name as 'env'];\n", true, ["process[name as 'env']"]],
    // The constructor read under an alias and called later, which builds an import of jose that the repository's Node loads, jwtVerify
    // a function; and a native load destructured off process.
    ['a constructor read under an alias, called later', "const C = (() => 0).constructor;\nconst load = C('return import(\"jose\")');\nexport const m = await load();\n", true,
        ['(() => 0).constructor']],
    ['a native load destructured off process', "const { binding } = process;\nexport const b = binding('spawn_sync');\n", true, ['process.binding']],
];

const ALLOWED: readonly Fixture[] = [
    ['the allowed named import, every name of the list', `import { ${JOSE_NAMES.join(', ')} } from 'jose';\nexport const used = [${JOSE_NAMES.join(', ')}];\n`, true, []],
    ['an allowed name under an alias of its own', "import { compactDecrypt as open } from 'jose';\nexport const decrypt = open;\n", true, []],
    ['an allowed name beside a type', "import { compactDecrypt, type JWK } from 'jose';\nexport const decrypt = compactDecrypt;\nexport type Key = JWK;\n", true, []],
    ['the type-only import', "import type { JWK, CompactJWEHeaderParameters } from 'jose';\nexport type Pair = [JWK, CompactJWEHeaderParameters];\n", true, []],
    ['the type-only re-export', "export type { JWK } from 'jose';\n", true, []],
    ['the type of an import', "type J = typeof import('jose');\nexport declare const j: J;\n", true, []],
    ['a dynamic import of a module of the package', "export const load = () => import('./envelope.ts');\n", true, []],
    ["Node's crypto", "import { createHash } from 'node:crypto';\nexport const digest = createHash;\n", true, []],
    ['node:child_process in the app', "import { spawn } from 'node:child_process';\nexport const run = spawn;\n", false, []],
    ['the words in a string and a comment', "export const note = \"import * as jose from 'jose'; eval(1)\"; // require('jose')\n", true, []],
];

test('the clients\' imports over the tree: the product modules of the packages that seal and of the CLI hold no finding, and the modules read are every one of theirs', () => {
    const { modules, findings } = clientImportFindings(REPO);
    assert.deepEqual(findings, {});
    // The positive control: a walk that read nothing would be green too.
    assert.ok(modules.length >= 25, `${modules.length} modules read`);
    for (const known of ['packages/client/src/envelope.ts', 'packages/client/src/proofs.ts', 'packages/sdk/src/client.ts', 'packages/sdk/src/generated.ts',
        'apps/cli/src/main.ts', 'apps/cli/src/mcp/server.ts', 'apps/cli/src/store.ts']) {
        assert.ok(modules.includes(known), known);
    }
    assert.deepEqual(modules.filter((m) => /\.test\.|\/testing\//.test(m)), [], 'a suite\'s modules are not product modules');
    assert.deepEqual(clientModules(REPO).filter((m) => m.sealing).map((m) => m.file.split('/').slice(0, 2).join('/')).filter((p, i, a) => a.indexOf(p) === i), ['packages/client', 'packages/sdk']);
});

test('the clients\' imports, the negative controls: one fixture a form, each red for its own reason by name', () => {
    for (const [form, text, sealing, found] of REFUSED) {
        assert.ok(found.length > 0, form);
        assert.deepEqual(joseFindings('fixture.ts', text, { sealing }), [...found], form);
    }
});

test('the clients\' imports, the permission: the allowed named import, an alias, the type-only forms and what a package may hold stay green', () => {
    for (const [form, text, sealing, found] of ALLOWED) assert.deepEqual(joseFindings('fixture.ts', text, { sealing }), [...found], form);
    assert.deepEqual(JOSE_NAMES, ['CompactEncrypt', 'compactDecrypt', 'CompactSign', 'FlattenedSign', 'compactVerify', 'flattenedVerify', 'importJWK', 'exportJWK', 'calculateJwkThumbprint']);
});

test('the clients\' imports read in a tree as in this one: a form planted in each root is found where it stands, a suite\'s module beside it is not read', () => {
    const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'jose-imports-')));
    try {
        const files: Record<string, string> = {
            'packages/client/src/planted.ts': "import * as jose from 'jose';\nexport const v = jose;\n",
            'packages/sdk/src/deep/planted.ts': "import { spawn } from 'node:child_process';\nexport const run = spawn;\n",
            'apps/cli/src/planted.ts': "export const m = await Function('return 1')();\n",
            'apps/cli/src/honest.ts': "import { spawn } from 'node:child_process';\nexport const run = spawn;\n",
            'packages/sdk/src/planted.test.ts': "import * as jose from 'jose';\nexport const v = jose;\n",
            'packages/sdk/src/testing/planted.ts': "import * as jose from 'jose';\nexport const v = jose;\n",
        };
        for (const [file, text] of Object.entries(files)) {
            mkdirSync(join(sandbox, dirname(file)), { recursive: true });
            writeFileSync(join(sandbox, file), text);
        }
        const { modules, findings } = clientImportFindings(sandbox);
        assert.deepEqual(modules, ['packages/client/src/planted.ts', 'packages/sdk/src/deep/planted.ts', 'apps/cli/src/honest.ts', 'apps/cli/src/planted.ts']);
        assert.deepEqual(findings, {
            'packages/client/src/planted.ts': ['jose: a namespace import'],
            'packages/sdk/src/deep/planted.ts': ['node:child_process: refused in a package that seals'],
            'apps/cli/src/planted.ts': ['Function'],
        });
    } finally {
        rmSync(sandbox, { recursive: true, force: true });
    }
});
