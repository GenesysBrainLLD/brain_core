// What the index's suites copy of the tree into their sandboxes (driftSandbox.ts, usageSandbox.ts): what the indexer reads and nothing else
// -- tsconfig.json and every module of the four scan roots as its walk lists them, past the segments it never enters, each whole; the
// files at the root a module imports, which the indexer only asks are there (modules.ts, probe), each made there empty, never opened;
// and the directories its rule prefixes name, empty (generate.ts, stalePrefixes) --, read off the tree itself, never off the index
// the copy is there to check, so that no data a module reads at run time, no document and no file a suite may not open (the held-out part
// of the detection set among them) is opened to be copied. The index of such a copy is the tree's committed index, byte for byte
// (driftCheck.test.ts); treeCopy.test.ts holds the copy.

import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';

import { RULE_TABLES } from '../config.ts';
import { listFiles } from '../generate.ts';
import { resolveSpecifier } from '../modules.ts';

/** The files of `from` the indexer reads whole, by their paths from it: tsconfig.json and the modules of its list (generate.ts, listFiles). */
export const readByTheIndexer = (from: string): string[] => ['tsconfig.json', ...listFiles(from)];

/** The specifiers a module imports by, in the forms the indexer reads its edges in (modules.ts, edgeRows): its import and export
 * declarations, and its import() and require() of a literal. */
function importedBy(module: string, text: string): string[] {
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
            && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])) found.push(node.arguments[0].text);
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(module, text, ts.ScriptTarget.Latest, true));
    return found;
}

/**
 * The files at the root of `from` a module of its walk imports, each as the indexer's probe finds one there by its entry (modules.ts,
 * resolveSpecifier, which resolves nothing else where it knows no module nor alias): the indexer resolves such an import by asking whether
 * the file is there, and its walk, of four directories, lists none. A module is parsed only where its text names a directory above one.
 */
export function rootTargets(from: string, modules: readonly string[] = readByTheIndexer(from).slice(1)): string[] {
    const found = new Set<string>();
    for (const module of modules) {
        const text = readFileSync(join(from, module), 'utf8');
        if (!text.includes('../')) continue;
        for (const specifier of importedBy(module, text)) {
            const target = resolveSpecifier(from, module, specifier, new Map(), new Set());
            if (target !== null) found.add(target);
        }
    }
    return [...found].sort();
}

/** The directories of `from` a rule prefix of the indexer names, by their paths from it, one that holds no module yet among them. */
export const prefixDirectories = (from: string): string[] => [...new Set(RULE_TABLES.flatMap(([, rules]) => rules.map(([prefix]) => prefix)))]
    .filter((prefix) => statSync(join(from, prefix), { throwIfNoEntry: false })?.isDirectory() === true).sort();

/** The files of `from` the indexer reads, copied into `into` at the same paths, those it only finds made there empty, and the directories
 * its rule prefixes name, made there. */
export function copyWhatTheIndexerReads(from: string, into: string): void {
    for (const dir of prefixDirectories(from)) mkdirSync(join(into, dir), { recursive: true });
    const read = readByTheIndexer(from);
    for (const file of read) {
        mkdirSync(dirname(join(into, file)), { recursive: true });
        copyFileSync(join(from, file), join(into, file));
    }
    for (const file of rootTargets(from, read.slice(1))) writeFileSync(join(into, file), '');
}
