// The search's doors, held by `search-reached-through-its-doors` (tools/indexer/usage.ts): the sealed search's route, and the opened
// tools', is a door while it imports their one entry, the edge's search while it imports the ticket's module, which no module beside the
// edge's routes and the composition takes, and each while the entry and the edge's search import the read gate's module and it the kernel's
// gate: without any of these they are counted; the search's tools, the answer's modules and the computation's tool are callers, not
// counted, and a module that reaches one is; a module beside the doors that reaches the store reads or the search is counted, and so are a
// door that re-exports the search and a module that takes it from the door; a module that imports their types alone runs nothing of them and
// is not. The sandbox is tools/indexer/testing/usageSandbox.ts.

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

test('@lesson the search\'s tools are callers, not a gate: they pass on the read they are handed and are not counted, and a module beside the doors that reaches them is', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tools reach the store reads, and the tree is as it is');
        writeFileSync(join(dir, 'services/core/src/http/besideTheTools.ts'), "import { TOOLS } from '../search/tools.ts';\nexport const beside = TOOLS;\n");
        const reaching = checked(dir, ID);
        assert.equal(reaching.status, 1, `a module that reaches the tools: ${reaching.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson the computation\'s tool is a caller, not a gate: it reads under the read it is handed and is not counted, and a module beside the doors that reaches it is', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tool reaches the store reads, and the tree is as it is');
        writeFileSync(join(dir, 'services/core/src/http/besideTheComputation.ts'), "import { privateTool } from '../answer/private.ts';\nexport const beside = privateTool;\n");
        const reaching = checked(dir, ID);
        assert.equal(reaching.status, 1, `a module that reaches the computation's tool: ${reaching.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- the answer's modules read the stores with the read the sealed search's route hands them: counted, the answer path would make
// the invariant red; exempted as a directory, a module of it beside them that reaches the stores with a read of its own making would not be.
test('@lesson the agent\'s tools and what runs an answer are callers, not a gate: not counted, as declared by name; a module beside them under services/core/src/answer/, and one beside the doors that reaches them, are', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the agent\'s tools and what runs an answer reach the store reads, and the tree is as it is');
        writeFileSync(join(dir, 'services/core/src/answer/besideTheTools.ts'), "import { readAgentContext } from '../repositories/storeReads.ts';\nexport const beside = readAgentContext;\n");
        const inTheDirectory = checked(dir, ID);
        assert.equal(inTheDirectory.status, 1, `a module of the answer's directory, not declared, that reaches the store reads: ${inTheDirectory.out}`);
        rmSync(join(dir, 'services/core/src/answer/besideTheTools.ts'));
        writeFileSync(join(dir, 'services/core/src/http/besideTheAgent.ts'), "import { serveAnswer } from '../answer/serve.ts';\nexport const beside = serveAnswer;\n");
        const reaching = checked(dir, ID);
        assert.equal(reaching.status, 1, `a module that reaches what runs an answer: ${reaching.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson the edge\'s search is a door while it imports the read gate\'s module, which its admission decides with, and the ticket\'s module, whose ticket names the read its search runs: without either it is counted; a module beside the edge\'s routes that takes the ticket\'s module, which mints a ticket naming any read, is counted, and one that takes its types alone is not', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tree as it is');
        const routes = join(dir, 'services/core/src/http/edgeSearchRoutes.ts');
        const original = readFileSync(routes, 'utf8');
        const gate = "import { decideSpaces } from './readGate.ts';";
        const ticket = "import { mintTicket, searchTicketHolds, verifySearchTicket, type SearchTicket, type TicketKey } from './admissionTicket.ts';";
        assert.ok(original.includes(gate) && original.includes(ticket));
        writeFileSync(routes, original.replace(gate, "import type { decideSpaces } from './readGate.ts';"));
        const ungated = checked(dir, ID);
        assert.equal(ungated.status, 1, `an edge's search that does not import the read gate's module: ${ungated.out}`);
        writeFileSync(routes, original.replace(ticket, "import type { SearchTicket, TicketKey } from './admissionTicket.ts';"));
        const unticketed = checked(dir, ID);
        assert.equal(unticketed.status, 1, `an edge's search that takes no ticket: ${unticketed.out}`);
        writeFileSync(routes, original);
        assert.equal(checked(dir, ID).status, 0, 'restored');
        const beside = join(dir, 'services/core/src/http/besideTheTicket.ts');
        writeFileSync(beside, "import type { SearchTicket } from './admissionTicket.ts';\nexport type Beside = SearchTicket;\n");
        assert.equal(checked(dir, ID).status, 0, 'its types alone: nothing of it runs');
        writeFileSync(beside, "import { mintTicket } from './admissionTicket.ts';\nexport const beside = mintTicket;\n");
        const minting = checked(dir, ID);
        assert.equal(minting.status, 1, `a module beside the edge's routes that takes the ticket's module: ${minting.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with the ingest's routes no doors, or the binding's door counted (usage.ts): the masked ingest's statement, which reads the
// memory a write replaces under the reader its route gives, made every route that writes a module beside the doors.
test('@lesson the ingest\'s two routes are doors while they import what decides their write, the kernel\'s gate and the ticket\'s module: without either they are counted; the binding\'s door is a caller, not counted, and a module beside the doors that reaches it is', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir, ID).status, 0, 'the control: the tree as it is');
        const sealed = join(dir, 'services/core/src/http/sealedIngestRoute.ts');
        const masked = join(dir, 'services/core/src/http/ingestRoute.ts');
        const [sealedText, maskedText] = [readFileSync(sealed, 'utf8'), readFileSync(masked, 'utf8')];
        const gate = /import \{\n    END_USER_FORMAT,[^}]*\bdecideSpaceWrite\b[^}]*\} from '\.\.\/\.\.\/\.\.\/\.\.\/packages\/kernel-authorization\/src\/index\.ts';/;
        const ticket = "import { ticketNames, verifyTicket, type AdmissionTicket, type TicketKey } from './admissionTicket.ts';";
        assert.ok(gate.test(sealedText) && maskedText.includes(ticket));
        writeFileSync(sealed, sealedText.replace(gate, "import type { ApiKeyCaller } from '../../../../packages/kernel-authorization/src/index.ts';"));
        const ungated = checked(dir, ID);
        assert.equal(ungated.status, 1, `a sealed ingest that does not import the kernel's gate: ${ungated.out}`);
        writeFileSync(sealed, sealedText);
        writeFileSync(masked, maskedText.replace(ticket, "import type { AdmissionTicket, TicketKey } from './admissionTicket.ts';"));
        const unticketed = checked(dir, ID);
        assert.equal(unticketed.status, 1, `a masked ingest that takes no ticket: ${unticketed.out}`);
        writeFileSync(masked, maskedText);
        assert.equal(checked(dir, ID).status, 0, 'restored');
        const beside = join(dir, 'services/core/src/http/besideTheIngest.ts');
        writeFileSync(beside, "import { enqueueAdmitted } from './ingestWrite.ts';\nexport const beside = enqueueAdmitted;\n");
        const reaching = checked(dir, ID);
        assert.equal(reaching.status, 1, `a module beside the doors that reaches the binding's door: ${reaching.out}`);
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
