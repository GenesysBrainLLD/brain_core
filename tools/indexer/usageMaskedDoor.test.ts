// The binding's one door to an ingest's job, held by `masked-enqueue-called-through-the-door-only` (tools/indexer/usage.ts): a module that
// ships and imports the job's statement as a value, other than the door, is counted, in a sandbox of the tree
// (tools/indexer/testing/usageSandbox.ts); and inside the door the statement's one call is enqueueAdmitted's, the half the index cannot see,
// read here off the door's syntax tree with the indexer's own parser. Each condition the invariant must refuse is built and seen red.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Project, SyntaxKind, type Node } from 'ts-morph';

import { checked, sandboxCopy } from './testing/usageSandbox.ts';

const ID = 'masked-enqueue-called-through-the-door-only';
const REPO = join(import.meta.dirname, '../..');
const DOOR = 'services/core/src/http/ingestWrite.ts';
const STATEMENT = 'enqueueMaskedIngest';

/** The node a reference stands for as a callee: the property access it names, or itself. */
const calleeOf = (node: Node): Node => {
    const parent = node.getParent();
    return parent?.isKind(SyntaxKind.PropertyAccessExpression) && parent.getNameNode() === node ? parent : node;
};

/**
 * Every reference to the statement in `text` outside its import, as `function:how`: the declaration it stands in, or `module` for none,
 * and whether it is a call's callee or a value handed on. And the import's form: the statement named as itself, or how it is not.
 */
function referencesIn(text: string): { readonly references: string[]; readonly imported: string[]; readonly reexported: string[] } {
    const file = new Project({ useInMemoryFileSystem: true }).createSourceFile('door.ts', text);
    // A re-export of the statement's module hands it on with no reference to read: each such declaration, refused as a reference is.
    const reexported = file.getExportDeclarations()
        .filter((declaration) => declaration.getModuleSpecifierValue()?.endsWith('/maskedIngest.ts') === true)
        .map((declaration) => (declaration.isNamespaceExport() ? 'export *' : `export { ${declaration.getNamedExports().map((named) => named.getText()).join(', ')} }`));
    const imported = file.getImportDeclarations()
        .filter((declaration) => declaration.getModuleSpecifierValue().endsWith('/maskedIngest.ts'))
        .flatMap((declaration) => [
            ...(declaration.getNamespaceImport() === undefined ? [] : ['a namespace import']),
            ...declaration.getNamedImports().filter((named) => named.getName() === STATEMENT)
                .map((named) => (named.getAliasNode() === undefined ? 'as itself' : `as ${named.getAliasNode()?.getText()}`)),
        ]);
    const references = file.getDescendantsOfKind(SyntaxKind.Identifier)
        .filter((identifier) => identifier.getText() === STATEMENT && identifier.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) === undefined)
        .map((identifier) => {
            const callee = calleeOf(identifier);
            const call = callee.getParent();
            const how = call?.isKind(SyntaxKind.CallExpression) && call.getExpression() === callee ? 'call' : 'value';
            return `${identifier.getFirstAncestorByKind(SyntaxKind.FunctionDeclaration)?.getName() ?? 'module'}:${how}`;
        });
    return { references, imported, reexported };
}

test("inside the door, the statement's references are enqueueAdmitted's call alone, a chat turn's facts written in its turn's one statement (writeTurnAdmitted, writeTurn), imported as itself: read off the door's syntax tree", () => {
    const door = readFileSync(join(REPO, DOOR), 'utf8');
    const doors = ['enqueueAdmitted:call'];
    assert.deepEqual(referencesIn(door), { references: doors, imported: ['as itself'], reexported: [] });
    // The controls: each way of reaching the statement in the door but through its doors is read, and so would be refused.
    const sideDoor = `${door}\nexport function sideDoor(db: never) { return ${STATEMENT}(db, db); }\n`;
    assert.deepEqual(referencesIn(sideDoor).references, [...doors, 'sideDoor:call'], 'a second function that calls it');
    assert.deepEqual(referencesIn(`${door}\nexport const handedOn = ${STATEMENT};\n`).references, [...doors, 'module:value'], 'the statement handed on as a value');
    // @lesson -- a re-export names no reference, so a read of the references alone is blind to it: the export declarations are read too.
    assert.deepEqual(referencesIn(`${door}\nexport * from '../repositories/maskedIngest.ts';\n`).reexported, ['export *'], 'the module re-exported whole');
    assert.deepEqual(referencesIn(`${door}\nexport { ${STATEMENT} as written } from '../repositories/maskedIngest.ts';\n`).reexported, [`export { ${STATEMENT} as written }`], 'the statement re-exported by name');
    const renamed = door.replace(`import { ${STATEMENT}, `, `import { ${STATEMENT} as written, `);
    assert.notEqual(renamed, door, 'the control found the import it renames');
    assert.deepEqual(referencesIn(renamed).imported, ['as written'], 'an import under another name');
    const spread = `${door.replace(/import \{ [^}]*\} from '\.\.\/repositories\/maskedIngest\.ts';/, "import * as masked from '../repositories/maskedIngest.ts';")}\nexport const viaNamespace = (db: never) => masked.${STATEMENT}(db, db);\n`;
    assert.deepEqual(referencesIn(spread), { references: [...doors, 'module:call'], imported: ['a namespace import'], reexported: [] }, 'a namespace import');
});

test('a second module that imports the statement as a value is counted, by an import or a re-export; one that imports its types alone is not; a door renamed is red', () => {
    const dir = sandboxCopy();
    try {
        const route = join(dir, 'services/core/src/http/sealedIngestRoute.ts');
        const original = readFileSync(route, 'utf8');
        assert.match(original, /^import type \{ MaskedActor \} from '\.\.\/repositories\/maskedIngest\.ts';$/m, 'the tree holds a route that imports its types alone');
        assert.equal(checked(dir, ID).status, 0, 'as it is');
        appendFileSync(route, `import { ${STATEMENT} } from '../repositories/maskedIngest.ts';\nexport const sideDoor = ${STATEMENT};\n`);
        const imported = checked(dir, ID);
        assert.equal(imported.status, 1, `an import: ${imported.out}`);
        assert.match(imported.out, /\bFAIL\b/);
        writeFileSync(route, original);
        const barrel = join(dir, 'services/core/src/http/sideDoor.ts');
        writeFileSync(barrel, `export { ${STATEMENT} } from '../repositories/maskedIngest.ts';\n`);
        assert.equal(checked(dir, ID).status, 1, 'a re-export');
        rmSync(barrel);
        const door = join(dir, DOOR);
        const doorText = readFileSync(door, 'utf8');
        writeFileSync(door, doorText.replace('export async function enqueueAdmitted(', 'export async function enqueueWhatever('));
        assert.equal(checked(dir, ID).status, 1, 'the door renamed');
        writeFileSync(door, doorText);
        assert.equal(checked(dir, ID).status, 0, 'as it was');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
