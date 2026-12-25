// The search's doors that read by the one entry, held by `search-reached-through-its-doors` (tools/indexer/usage.ts): the sealed search's
// route, and the opened tools', is a door while it imports that entry, and the entry imports the read gate's module and it the kernel's
// gate: without any of these they are counted; a module beside the doors that reaches the search is counted, and so are a door that
// re-exports the search and a module that takes it from the door; a module that imports its types alone runs nothing of it and is not. The
// edge's search, the ingest's routes and the callers: usageSearchEdgeDoors.test.ts. The sandbox is tools/indexer/testing/usageSandbox.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checked, sandboxCopy } from './testing/usageSandbox.ts';

const ID = 'search-reached-through-its-doors';

/** A route's import of the entry, and its types' alone. */
const ENTRY = /import \{ createSealedRead, [^}]*\} from '\.\/sealedRead\.ts';/;
const ENTRYS_TYPES = "import type { SealedReadOptions } from './sealedRead.ts';";

test('@lesson the sealed search\'s route is a door while it imports the entry: without that import it is counted; a module beside the doors that reaches the search is counted, and one that imports its types alone is not', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tree as it is');
        const route = join(dir, 'services/core/src/http/searchRoute.ts');
        const original = readFileSync(route, 'utf8');
        assert.match(original, ENTRY);
        writeFileSync(route, original.replace(ENTRY, ENTRYS_TYPES));
        const ungated = checked(dir, ID);
        assert.equal(ungated.status, 1, `a route that does not import the entry: ${ungated.out}`);
        writeFileSync(route, original);
        assert.equal(checked(dir, ID).status, 0, 'restored');
        const beside = join(dir, 'services/core/src/http/besideTheDoors.ts');
        writeFileSync(beside, "import type { PassageSearch } from '../repositories/passageSearch.ts';\nexport type Beside = PassageSearch;\n");
        assert.equal(checked(dir, ID).status, 0, 'its types alone: nothing of it runs');
        writeFileSync(beside, "import { searchPassages } from '../repositories/passageSearch.ts';\nexport const beside = searchPassages;\n");
        const reaching = checked(dir, ID);
        assert.equal(reaching.status, 1, `a module beside the doors: ${reaching.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with the opened tools' route no door (usage.ts): it holds that a route that reads by the entry, as the sealed search's
// does, is counted a door, never a module beside the doors; and that the entry decides by the read gate's module, and it by the kernel's.
test('@lesson the opened tools\' route is a door while it imports the entry, as the sealed search\'s, and both while the entry imports the read gate\'s module and it the kernel\'s gate: without any of the three they are counted', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tree as it is');
        for (const [what, module, held, without] of [
            ['a route that does not import the entry', 'toolRoute.ts', ENTRY, ENTRYS_TYPES],
            ['an entry that does not import the read gate\'s module', 'sealedRead.ts', "import { decideSpaces, type ReadOf, type SpacesDecided } from './readGate.ts';",
                "import type { ReadOf, SpacesDecided } from './readGate.ts';"],
            ['a read gate that does not import the kernel\'s', 'readGate.ts', "} from '../../../../packages/kernel-authorization/src/index.ts';",
                "} from '../../../../packages/kernel-authorization/src/spaceRead.ts';"],
        ] as const) {
            const path = join(dir, 'services/core/src/http', module);
            const original = readFileSync(path, 'utf8');
            const ungatedText = original.replace(held, without);
            assert.notEqual(ungatedText, original, module);
            writeFileSync(path, ungatedText);
            const ungated = checked(dir, ID);
            assert.equal(ungated.status, 1, `${what}: ${ungated.out}`);
            writeFileSync(path, original);
        }
        assert.equal(checked(dir, ID).status, 0, 'restored');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with the walk stopping at a door along every edge (usage.ts): a door that re-exported the search handed it to a module
// beside the doors, which ran it with a scope of its own making, and the invariant passed with 0.
test('@lesson a door that re-exports the search hands it on: the door and a module that runs the search through the re-export are counted', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tree as it is');
        const route = join(dir, 'services/core/src/http/searchRoute.ts');
        writeFileSync(route, `${readFileSync(route, 'utf8')}\nexport { searchPassages } from '../repositories/passageSearch.ts';\n`);
        writeFileSync(join(dir, 'services/core/src/http/besideTheDoors.ts'), [
            "import type { Executor } from '../../../../packages/db/src/index.ts';",
            "import { searchPassages } from './searchRoute.ts';",
            "export const everything = (db: Executor, projectId: string, clusterIds: string[], vector: number[]) => searchPassages(db, {",
            "    reader: { kind: 'subject', subject: 'anyone' }, scope: { projectId, clusterIds }, question: 'q', vector, embeddingModel: 'm' });",
            '',
        ].join('\n'));
        const through = checked(dir, ID);
        assert.equal(through.status, 1, through.out);
        assert.match(through.out, /\bFAIL\b/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
