// The doors of `search-reached-through-its-doors` (tools/indexer/usage.ts) that decide by the ticket's module, and the callers that are
// none: the edge's search is a door while it imports the read gate's module and the ticket's, which no module beside the edge's routes and
// the composition takes, and the ingest's two routes while they import what decides their write: without any of these they are counted;
// the search's tools, the answer's modules, the computation's tool and the binding's door are callers, not counted, and a module that
// reaches one is. The routes that read by the one entry: usageSearchReadDoors.test.ts. The sandbox is tools/indexer/testing/usageSandbox.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checked, sandboxCopy } from './testing/usageSandbox.ts';

const ID = 'search-reached-through-its-doors';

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
