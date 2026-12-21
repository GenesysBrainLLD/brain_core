// @lesson -- a jsonb column selected through its table symbol is parsed twice, and a rule that decides on a stored publication read
// so would decide on another value than the SQL reads: a publication stored as a JSON string holding a valid publication's text would
// be readable to the kernel, through the column's mapper, and not to the SQL. A jsonb column is selected through jsonbAsStored, never
// through its table symbol: the last test here reads every repository's selections off its syntax tree.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Node, Project, SyntaxKind, type ObjectLiteralExpression, type SourceFile } from 'ts-morph';
import { memories } from '../schema/index.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
const scope = { projectId: 'prj-json', clusterId: 'space-1' };
/** The write the records name (memories_tier3_ns_fk). */
const WRITE = 'd'.repeat(16);
const publication = {
    version: 1, audience: 'space', projectId: 'prj-json', clusterId: 'space-1', ownerId: 'subject-a', memoryId: 'a'.repeat(32),
    sourceDigest: 'c'.repeat(64),
};
/** Stored values and what each is, as text: an object, a JSON string holding the object's text, a JSON string holding 'null'. */
const STORED: Array<[memoryId: string, json: string]> = [
    ['a'.repeat(32), JSON.stringify(publication)],
    ['b'.repeat(32), JSON.stringify(JSON.stringify(publication))],
    ['c'.repeat(32), JSON.stringify('null')],
];

before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    await s.sql`INSERT INTO core.users (subject) VALUES ('subject-a')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                VALUES (${scope.projectId}, 'subject-a', 'Stored jsonb')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${scope.projectId}, ${scope.clusterId}, 'A Space')`;
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                VALUES (${scope.projectId}, ${WRITE}, 'family', ${scope.clusterId}, ${'d'.repeat(32)}, 'TEST')`;
    for (const [memoryId, json] of STORED) {
        await s.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, space_publication, tier3_ns)
                    VALUES (${scope.projectId}, ${scope.clusterId}, ${memoryId}, 'subject', 'subject-a', 'person', ${json}::text::jsonb, ${WRITE})`;
    }
});
after(async () => { await s?.drop(); });

test('what is stored: an object, and two JSON strings', async () => {
    const types = await s.sql`SELECT jsonb_typeof(space_publication) AS t FROM core.memories ORDER BY memory_id`;
    assert.deepEqual(types.map((r) => r.t), ['object', 'string', 'string']);
});

test('through the table symbol a JSON string is parsed again into what its text encodes; through jsonbAsStored it is the string', async () => {
    const read = async (column: typeof memories.spacePublication | ReturnType<typeof jsonbAsStored>) =>
        (await s.db.select({ memoryId: memories.memoryId, value: column }).from(memories).orderBy(memories.memoryId)).map((r) => r.value);
    // The trap, pinned: should a driver or ORM upgrade stop it, this fails and the helper can go.
    assert.deepEqual(await read(memories.spacePublication), [publication, publication, null]);
    assert.deepEqual(await read(jsonbAsStored(memories.spacePublication)), [publication, JSON.stringify(publication), 'null']);
});

/** A table's jsonb column, as the type checker reads the property: Drizzle's column type says so. */
function isJsonbColumn(node: Node): boolean {
    return Node.isPropertyAccessExpression(node) && /columnType: "PgJsonb"/.test(node.getType().getText(node));
}

/**
 * The jsonb columns a module's `.select(...)` calls name through the table symbol, with their lines: in the selection's object, in an
 * object a spread in it names, or every column at once when the selection is left out. A column handed to a call -- jsonbAsStored, a
 * template -- is not one.
 */
function jsonbSelectedThroughTheTable(file: SourceFile): string[] {
    const found: string[] = [];
    const objectNamed = (node: Node): ObjectLiteralExpression | undefined => {
        if (Node.isObjectLiteralExpression(node)) return node;
        if (!Node.isIdentifier(node)) return undefined;
        const initializer = file.getVariableDeclaration(node.getText())?.getInitializer();
        return initializer && Node.isObjectLiteralExpression(initializer) ? initializer : undefined;
    };
    const visit = (object: ObjectLiteralExpression) => {
        for (const property of object.getProperties()) {
            const initializer = Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
            if (initializer && isJsonbColumn(initializer)) {
                found.push(`${file.getBaseName()}:${initializer.getStartLineNumber()} ${initializer.getText()}`);
            }
            if (Node.isSpreadAssignment(property)) {
                const spread = objectNamed(property.getExpression());
                if (spread) visit(spread);
            }
        }
    };
    for (const call of file.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        const callee = call.getExpression();
        if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== 'select') continue;
        const [selection] = call.getArguments();
        if (selection === undefined) {
            found.push(`${file.getBaseName()}:${call.getStartLineNumber()} every column`);
            continue;
        }
        const object = objectNamed(selection);
        if (object) visit(object);
    }
    return found;
}

test('no repository selects a jsonb column through its table symbol', () => {
    const dir = import.meta.dirname;
    const project = new Project({ tsConfigFilePath: join(dir, '../../../../tsconfig.json'), skipAddingFilesFromTsConfig: true });
    // The scanner, on selections built to break the rule and to keep it, beside the real modules.
    const probe = project.createSourceFile(join(dir, 'selection-probe.ts'), [
        "import { memories, recordTypes } from '../schema/index.ts';",
        'const facts = { spacePublication: memories.spacePublication };',
        'db.select({ a: memories.memoryId, b: memories.extractedFields, c: recordTypes.fields });',
        'db.select({ ...facts });',
        'db.select();',
        'db.select({ d: jsonbAsStored(memories.unitKey), e: sql`${recordTypes.fields}->\'text\'` });',
    ].join('\n'));
    const modules = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    assert.ok(modules.length >= 5, modules.join(', '));
    const files = modules.map((f) => project.addSourceFileAtPath(join(dir, f)));
    project.resolveSourceFileDependencies();
    assert.deepEqual(jsonbSelectedThroughTheTable(probe), [
        'selection-probe.ts:3 memories.extractedFields', 'selection-probe.ts:3 recordTypes.fields',
        'selection-probe.ts:2 memories.spacePublication', 'selection-probe.ts:5 every column',
    ]);
    // The repositories as they are.
    assert.deepEqual(files.flatMap(jsonbSelectedThroughTheTable), []);
});
