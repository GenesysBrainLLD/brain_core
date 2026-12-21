// The check of the clients' imports of jose. The packages that seal may use its primitives and nothing else of it: the same library
// holds jwtVerify and createRemoteJWKSet, the identity's verification, and a package let have jose would hand them to anyone who
// imports it. A rule over paths cannot tell a primitive from a verifier, and a list of refused names is passed by every form that
// reaches them without naming them; so TypeScript's parser reads every product module of CLIENT_ROOTS against a list of what is
// allowed: a jose specifier only in a named static import from `jose` itself, each imported name -- the name, never its alias -- one of
// JOSE_NAMES; no Node module of REFUSED_EVERYWHERE, nor of REFUSED_SEALING in a package that seals, nor what the loader law reads
// (hiddenLoads). `import type` is erased, where an import whose every name is a type Node keeps as `import {}`, which loads the module.
// THE LIMIT: a check of the syntax holds against a slip, not against an author who means to get past it, and the allowed primitives
// still verify a JWS's bytes; the real bound is the narrow door -- the packages expose no verification of an identity -- with the
// clients' common vectors. A module they import from another package is gate 2's, which refuses jose outside the server's barrier.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { hiddenLoads } from '../boundaries/hiddenLoads.ts';

/** The names a module may import from jose: the compact encryption and decryption, the detached signature and its verification, a JWK's import and export, RFC 7638's thumbprint. */
export const JOSE_NAMES: readonly string[] = Object.freeze([
    'CompactEncrypt', 'compactDecrypt', 'CompactSign', 'FlattenedSign', 'compactVerify', 'flattenedVerify', 'importJWK', 'exportJWK', 'calculateJwkThumbprint',
]);

/** The roots the check reads: the two packages that seal, and the app. */
export const CLIENT_ROOTS: Readonly<Record<'sealing' | 'app', readonly string[]>> = Object.freeze({
    sealing: Object.freeze(['packages/client/src', 'packages/sdk/src']),
    app: Object.freeze(['apps/cli/src']),
});

/** Node's modules that run code or load a module by a name, refused in every root; and the one refused where a package seals. */
const REFUSED_EVERYWHERE: ReadonlySet<string> = new Set(['vm', 'worker_threads', 'module']);
const REFUSED_SEALING: ReadonlySet<string> = new Set(['child_process']);

const MODULE_EXTENSIONS = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx)$/;
const TEST_MODULE = /\.test\.(ts|mts|cts|tsx|js|mjs|cjs|jsx)$/;

const isJose = (specifier: string): boolean => specifier === 'jose' || specifier.startsWith('jose/');
const literalText = (node: ts.Node | undefined): string | null => (node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null);

function scriptKindOf(file: string): ts.ScriptKind {
    if (/\.(js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JS;
    if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
    if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
    return ts.ScriptKind.TS;
}

/**
 * What in one module the check refuses, each finding a name: `jose: a namespace import`, `jose: jwtVerify is not in the list`,
 * `jose/jwt/verify: a subpath of jose`, `node:vm: refused everywhere`, and the loader law's own tokens (`eval`, `createRequire`, ...).
 * Sorted, each once; none for a module that holds nothing it refuses. `sealing`: the module is of a package that seals.
 */
export function joseFindings(file: string, text: string, options: { readonly sealing: boolean }): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKindOf(file));
    const found = new Set<string>(hiddenLoads(file, text));
    const refusedModule = (specifier: string): void => {
        const name = specifier.startsWith('node:') ? specifier.slice('node:'.length) : specifier;
        if (REFUSED_EVERYWHERE.has(name)) found.add(`${specifier}: refused everywhere`);
        else if (options.sealing && REFUSED_SEALING.has(name)) found.add(`${specifier}: refused in a package that seals`);
    };
    // A name imported from jose, by its local name: exported again, it hands jose to whoever imports this module.
    const fromJose = new Map<string, string>();
    for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement)) continue;
        const specifier = literalText(statement.moduleSpecifier);
        const clause = statement.importClause;
        if (specifier === null || clause?.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
        refusedModule(specifier);
        if (!isJose(specifier)) continue;
        if (specifier !== 'jose') {
            found.add(`${specifier}: a subpath of jose`);
            continue;
        }
        if (clause === undefined) {
            found.add('jose: a side-effect import');
            continue;
        }
        if (clause.name !== undefined) found.add('jose: a default import');
        const bindings = clause.namedBindings;
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) found.add('jose: a namespace import');
        const values = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.filter((element) => !element.isTypeOnly) : [];
        if (clause.name === undefined && (bindings === undefined || ts.isNamedImports(bindings)) && values.length === 0) found.add('jose: a side-effect import');
        for (const element of values) {
            const imported = (element.propertyName ?? element.name).text;
            fromJose.set(element.name.text, imported);
            if (!JOSE_NAMES.includes(imported)) found.add(`jose: ${imported} is not in the list`);
        }
    }
    const visit = (node: ts.Node): void => {
        if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
            const specifier = literalText(node.moduleSpecifier);
            if (specifier !== null) {
                refusedModule(specifier);
                if (isJose(specifier)) found.add('jose: a re-export');
            } else if (node.exportClause !== undefined && ts.isNamedExports(node.exportClause)) {
                for (const element of node.exportClause.elements) {
                    const imported = element.isTypeOnly ? undefined : fromJose.get((element.propertyName ?? element.name).text);
                    if (imported !== undefined) found.add(`jose: ${imported} exported again`);
                }
            }
        } else if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression) && fromJose.has(node.expression.text)) {
            found.add(`jose: ${fromJose.get(node.expression.text)!} exported again`);
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
            const specifier = literalText(node.arguments[0]);
            if (specifier !== null) {
                refusedModule(specifier);
                if (isJose(specifier)) found.add('jose: a dynamic import');
            }
        } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
            const specifier = literalText(node.moduleReference.expression);
            if (specifier !== null) {
                refusedModule(specifier);
                if (isJose(specifier)) found.add('jose: import = require');
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...found].sort();
}

/** The product modules of the roots under `repo`: every module but a suite's -- a `*.test.*` file, anything under a `testing/` folder. */
export function clientModules(repo: string): ReadonlyArray<{ readonly file: string; readonly sealing: boolean }> {
    const modules: Array<{ readonly file: string; readonly sealing: boolean }> = [];
    const walk = (dir: string, sealing: boolean): void => {
        for (const name of readdirSync(join(repo, dir)).sort()) {
            const path = `${dir}/${name}`;
            if (statSync(join(repo, path)).isDirectory()) {
                if (name !== 'testing' && name !== 'node_modules') walk(path, sealing);
            } else if (MODULE_EXTENSIONS.test(name) && !TEST_MODULE.test(name)) {
                modules.push({ file: path, sealing });
            }
        }
    };
    for (const root of CLIENT_ROOTS.sealing) walk(root, true);
    for (const root of CLIENT_ROOTS.app) walk(root, false);
    return modules;
}

/** The check over the tree at `repo`: the modules it read, and each one's findings, a module with none left out. */
export function clientImportFindings(repo: string): { readonly modules: readonly string[]; readonly findings: Readonly<Record<string, readonly string[]>> } {
    const modules = clientModules(repo);
    const findings: Record<string, readonly string[]> = {};
    for (const { file, sealing } of modules) {
        const found = joseFindings(file, readFileSync(join(repo, file), 'utf8'), { sealing });
        if (found.length > 0) findings[file] = found;
    }
    return { modules: modules.map((m) => m.file), findings };
}
