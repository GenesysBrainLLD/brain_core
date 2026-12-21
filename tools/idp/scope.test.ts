// When the live identity provider's job must run its oracle (scope.ts): the law of its paths, and its permission. The change itself
// is read as the real model's job reads it, and tools/gold/scope.test.ts holds that reading event by event. THE LAW. Every module
// tools/idp/apply.ts and tools/idp/oracle.ts import, through any module between, runs the job: read by the walk the job and the
// summary run, which installs nothing, and held here to the cruise gate 2 runs over the same entries -- two resolutions of one
// graph that must name the same modules, a module the walk misses red here; and the walk reads each module's imports as
// TypeScript's parser does, the ones outside the repository too, which no cruise compares. What neither resolution can follow is
// refused in the closure: a load by a name (tools/boundaries/hiddenLoads.ts), a file read from disk, an environment file loaded
// by Node's global, a worker or a process started, and anything outside the repository the law does not list: a data file read
// by path, or an environment file, moves the oracle's outcome with no change the walk reads. THE PERMISSION: a change outside the
// job's paths -- the masker, a document, the exchange's route and composition, the session store -- does not start it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cruise } from 'dependency-cruiser';
import extractDepcruiseOptions from 'dependency-cruiser/config-utl/extract-depcruise-options';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import ts from 'typescript';
import { hiddenLoads } from '../boundaries/hiddenLoads.ts';
import { reach } from '../boundaries/maskerClosure.ts';
import { IDP_ALWAYS, IDP_ENTRIES, IDP_NPM, idpClosure, idpTouchedBy, importSpecifiers } from './scope.ts';

const REPO = join(import.meta.dirname, '..', '..');

/** The repository's modules the entries reach, by the cruise gate 2 runs, with its options. */
async function cruisedClosure(): Promise<string[]> {
    const tsConfig = join(REPO, 'tsconfig.json');
    const options = await extractDepcruiseOptions(join(REPO, '.dependency-cruiser.cjs'));
    const { output } = await cruise([...IDP_ENTRIES], { ...options, baseDir: REPO, tsConfig: { fileName: tsConfig } }, {},
        { tsConfig: extractTSConfig(tsConfig) });
    if (typeof output === 'string') throw new Error('the cruise gave a report, not a result');
    const modules = new Map(output.modules.map((m) => [m.source, m]));
    return [...reach(output, [...IDP_ENTRIES]).keys()]
        .filter((source) => { const m = modules.get(source); return !m?.coreModule && !m?.couldNotResolve && !/(^|\/)node_modules\//.test(source); })
        .sort();
}

test('the oracle\'s closure, read with no dependency, is the cruise\'s: the same modules, the port\'s and the realm\'s among them', async () => {
    const walked = idpClosure(REPO);
    assert.deepEqual(walked.modules, await cruisedClosure());
    // A zero here would be a walk that found nothing: the modules the oracle is known to reach are among the found.
    for (const known of ['tools/idp/keycloak.ts', 'tools/idp/scenarios.ts', 'tools/idp/lifetimes.ts', 'packages/auth-server/src/index.ts',
        'packages/auth-server/src/admission.ts', 'packages/auth-server/src/termination.ts', 'packages/auth-server/src/configuration.ts',
        // The mint's own comparison, which the table's `mint` step asks of what the port read.
        'packages/seal/src/commitment.ts', 'packages/seal/src/formats.ts']) {
        assert.ok(walked.modules.includes(known), known);
    }
    // What it does not walk into: packages, whose versions are package.json's, and Node's own modules, the workflow's Node.
    assert.ok(walked.outside.includes('jose') && walked.outside.every((s) => !s.startsWith('.')), walked.outside.join(', '));
});

/** The modules of Node's that read the disk or start a worker or a process, by the names an import may give them. */
const READS_OR_STARTS = new Set(['fs', 'fs/promises', 'worker_threads', 'child_process', 'cluster', 'vm', 'module'].flatMap((m) => [m, `node:${m}`]));

/**
 * What of Node's global process reads a file by a path, which no import names: `loadEnvFile`, by which a module of the
 * closure can load a file outside the job's paths and move the oracle's outcome with every other law green. Its loaders
 * -- getBuiltinModule, binding, dlopen -- are hiddenLoads'.
 */
const PROCESS_READS = new Set(['loadEnvFile']);

/**
 * The specifiers a module names, read with TypeScript's parser: an import, a re-export, an import() of a literal, an import
 * type, and the `import x = require()` Node refuses. The walk (scope.ts) reads them by its patterns, held to this reading module
 * by module: a module it cannot read, where a '/*' inside a string taken for a comment's start hides an import(), is red here.
 */
function parsedSpecifiers(file: string, text: string): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found: string[] = [];
    const literal = (n: ts.Node | undefined): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
        n !== undefined && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));
    const visit = (node: ts.Node): void => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && literal(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
        else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && literal(node.arguments[0])) found.push(node.arguments[0].text);
        else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && literal(node.argument.literal)) found.push(node.argument.literal.text);
        else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && literal(node.moduleReference.expression)) {
            found.push(node.moduleReference.expression.text);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...new Set(found)].sort();
}

/**
 * What a module takes of READS_OR_STARTS, `<module>#<name>` each, `#*` for the whole module, read with TypeScript's parser in
 * every form that names a module: an import, a re-export, and an import() of a literal wherever it stands -- the imports alone
 * would pass a re-export of node:fs read through by another module, or an `await import('node:fs')`.
 */
function readsOrStarts(file: string, text: string): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found: string[] = [];
    const listed = (n: ts.Node | undefined): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
        n !== undefined && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && READS_OR_STARTS.has(n.text);
    const named = (from: string, elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[]) => {
        for (const element of elements) found.push(`${from}#${(element.propertyName ?? element.name).text}`);
    };
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && listed(node.moduleSpecifier)) {
            const from = node.moduleSpecifier.text;
            const clause = node.importClause;
            if (clause === undefined || clause.name !== undefined || (clause.namedBindings !== undefined && ts.isNamespaceImport(clause.namedBindings))) found.push(`${from}#*`);
            if (clause?.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings)) named(from, clause.namedBindings.elements);
        } else if (ts.isExportDeclaration(node) && listed(node.moduleSpecifier)) {
            const from = node.moduleSpecifier.text;
            if (node.exportClause !== undefined && ts.isNamedExports(node.exportClause)) named(from, node.exportClause.elements);
            else found.push(`${from}#*`);
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && listed(node.arguments[0])) {
            found.push(`${node.arguments[0].text}#*`);
        } else if ((ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && PROCESS_READS.has(node.text)) {
            // Node's own global reads a file by a path with no import to read: named wherever its name stands -- read off
            // process by dot, by a key, destructured or aliased.
            found.push(`process#${node.text}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found.sort();
}

/** What the oracle's closure may import of READS_OR_STARTS: its report, written. */
const ALLOWED_READS_OR_STARTS: Readonly<Record<string, readonly string[]>> = { 'tools/idp/oracle.ts': ['node:fs#writeFileSync'] };

/** What the oracle's closure reaches outside the repository: its one package and Node's modules it names. */
const OUTSIDE = ['jose', 'node:buffer', 'node:crypto', 'node:fs'];

test('no module the oracle reaches loads, reads or starts by a path or a name the walk cannot follow, and it reaches outside the repository only what the law lists', () => {
    const closure = idpClosure(REPO);
    for (const module of closure.modules) {
        const text = readFileSync(join(REPO, module), 'utf8');
        assert.deepEqual([...new Set(importSpecifiers(text))].sort(), parsedSpecifiers(module, text), `${module}: the walk reads its imports as the parser does`);
        assert.deepEqual(hiddenLoads(module, text), [], `${module} loads by a name`);
        assert.deepEqual(readsOrStarts(module, text), ALLOWED_READS_OR_STARTS[module] ?? [], `${module} reads the disk or starts a worker or a process`);
    }
    assert.deepEqual(closure.outside, OUTSIDE, 'what the oracle reaches outside the repository, each a decision of its own');
    // The laws' own controls: a data file read by its path and one loaded by createRequire, and the forms beside them, each read.
    const read = "import { readFileSync } from 'node:fs';\nexport const extra = JSON.parse(readFileSync(new URL('../TEST-realm-extra.json', import.meta.url), 'utf8'));\n";
    assert.deepEqual(readsOrStarts('x.ts', read), ['node:fs#readFileSync']);
    assert.deepEqual(readsOrStarts('x.ts', "import * as fs from 'fs';\nimport promises from 'node:fs/promises';\nimport { Worker } from 'node:worker_threads';\n"),
        ['fs#*', 'node:fs/promises#*', 'node:worker_threads#Worker']);
    assert.deepEqual(hiddenLoads('x.ts', "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const extra = load('../TEST-realm-extra.json');\n"),
        ['createRequire']);
    assert.deepEqual(hiddenLoads('x.ts', 'export const f = (name: string) => import(name);\n'), ['import(name)']);
    // A re-export read through by another module, and an import() of a literal, each named as an import is.
    assert.deepEqual(readsOrStarts('x.ts', "export { readFileSync as readText } from 'node:fs';\nexport * from 'node:child_process';\nexport * as vm from 'vm';\n"),
        ['node:child_process#*', 'node:fs#readFileSync', 'vm#*']);
    assert.deepEqual(readsOrStarts('x.ts', "export const read = async (path: string) => (await import('node:fs')).readFileSync(path, 'utf8');\nexport const run = () => import(`node:worker_threads`);\n"),
        ['node:fs#*', 'node:worker_threads#*']);
    assert.deepEqual(readsOrStarts('x.ts', "import { writeFileSync } from 'node:fs';\n"), ['node:fs#writeFileSync'], 'the permission is read as itself');
    assert.deepEqual(readsOrStarts('x.ts', "export { REALM_LIFETIMES } from './lifetimes.ts';\nexport const f = () => import('./scenarios.ts');\n"), [], 'and a module of the repository is the walk\'s');
    // An environment file loaded by Node's global, in each way its name can stand; and an import() the walk cannot see
    // behind a '/*' inside a string, which the parser reads.
    assert.deepEqual(readsOrStarts('x.ts', "process.loadEnvFile(new URL('../../config/TEST-idp.env', import.meta.url));\n"), ['process#loadEnvFile']);
    assert.deepEqual(readsOrStarts('x.ts', "const { loadEnvFile: load } = process;\nglobalThis.process['loadEnvFile']('TEST.env');\n"), ['process#loadEnvFile', 'process#loadEnvFile']);
    const hidden = "export const ACCEPT = '*/*';\nexport const store = async () => (await import('node:sqlite')).DatabaseSync;\n/** a comment */\nexport const x = 1;\n";
    assert.deepEqual(importSpecifiers(hidden), [], 'the walk\'s blind spot, which the law reads');
    assert.deepEqual(parsedSpecifiers('x.ts', hidden), ['node:sqlite']);
    assert.deepEqual(parsedSpecifiers('x.ts', "import type { A } from './a.ts';\ntype B = import('./b.ts').B;\nexport * from 'jose';\n"), ['./a.ts', './b.ts', 'jose']);
});

test('every module the oracle reaches runs the job, and so do the files that run it; a change outside them does not', () => {
    const closure = new Set(idpClosure(REPO).modules);
    for (const module of closure) assert.deepEqual(idpTouchedBy([module], closure), [module], `${module} reached and not a path of the job`);
    for (const path of IDP_ALWAYS) assert.ok(existsSync(join(REPO, path)), `${path}: a path of the job that is nothing here`);
    for (const file of ['.github/workflows/ci.yml', 'tools/node', 'tools/idp/testing/instance.ts', 'tools/idp/account.ts', 'tools/gold/scope.ts']) {
        assert.deepEqual(idpTouchedBy([file], closure), [file], file);
    }
    // What npm reads when it installs decides the packages the oracle runs with: the lock the job installs, an .npmrc committed that
    // would resolve jose elsewhere, and a binding.gyp that would have npm run node-gyp at the install.
    assert.ok(existsSync(join(REPO, 'package.json')));
    assert.deepEqual([...IDP_NPM].sort(), ['.npmrc', 'binding.gyp', 'npm-shrinkwrap.json', 'package-lock.json', 'package.json']);
    for (const file of IDP_NPM) assert.deepEqual(idpTouchedBy([file], closure), [file], file);
    // And the package.json of each directory between a module of the closure and the root, which Node reads for how it
    // loads the module: a "type": "commonjs" beside the port makes the oracle fail at its load.
    for (const file of ['packages/package.json', 'packages/auth-server/package.json', 'packages/auth-server/src/package.json', 'packages/seal/package.json', 'packages/anchor/package.json', 'tools/package.json', 'tools/idp/package.json']) {
        assert.deepEqual(idpTouchedBy([file], closure), [file], file);
    }
    // npm's files are read at the root alone, and a manifest no module of the closure has above it decides nothing of it.
    assert.deepEqual(idpTouchedBy(['services/core/package.json', 'tools/gold/package.json', 'packages/client/package.json', 'tools/x/.npmrc', 'packages/auth-server/binding.gyp'], closure), []);
    // The permission: a change the oracle's outcome cannot see. The exchange asks the provider through the port alone, and
    // the suites hold what it does with the answers on the double in every run (scope.ts, WHAT IS OUTSIDE IT).
    const outside = ['services/masker/src/maskedBy.ts', 'docs/guide/start-here.md', 'services/core/src/http/authenticationExchange.ts',
        'services/core/src/http/application.ts', 'services/core/src/repositories/authenticationSessions.ts',
        'services/core/src/session/testing/identityProvider.ts', 'tools/gold/account.ts'];
    for (const file of outside) assert.equal(closure.has(file), false, `${file}: the oracle reaches it now, and this test is to be read again`);
    assert.deepEqual(idpTouchedBy(outside, closure), []);
});

test('the walk reads every form of a static import, and no example in a comment or a string\'s URL', () => {
    const source = [
        "import { a } from './a.ts';",
        "import type { B } from \"../b.ts\";",
        "export { c } from './c.ts';",
        "export * from './d.ts';",
        "import './e.ts';",
        "const f = await import('./f.ts');",
        "const g2 = await import(`./g2.ts`);",
        "const h2 = await import('./h2.json', { with: { type: 'json' } });",
        "import {\n    g,\n    h,\n} from './gh.ts';",
        "// import { not } from './commented.ts';",
        "/* export { neither } from './blocked.ts'; */",
        "const url = 'https://example.test/x'; // from './trailing.ts'",
        "import { createHash } from 'node:crypto';",
    ].join('\n');
    assert.deepEqual(importSpecifiers(source).sort(), ['../b.ts', './a.ts', './c.ts', './d.ts', './e.ts', './f.ts', './g2.ts', './gh.ts', './h2.json', 'node:crypto'].sort());
});
