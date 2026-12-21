// The emitter, judged by the oracle: two renderings that are valid SQL meaning something else -- literals that lose their table's
// qualifier, and a JSON string default stored as another JSON string --, held to what the declarations say.
//
// @lesson -- what gate 15 cannot see, comparing the DDL with the emitter's own output, the oracle sees: on declarations of their own, not
// the committed schema mutated, the current emitter's emission of each, installed on a scratch database, gives it no finding; and in the
// same run the frozen text of a defective emitter for the same declaration gives exactly the findings of its defect, so the zero is one
// the oracle could have broken. render.test.ts and installed.test.ts hold the same two by what the database does with them; the two
// declared controls gate 13 runs for them are held here to the current emitter's emission too.
//
// Needs a server, as the repository suites, and psql (GENESYSBRAIN_PSQL), as gate 13.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createScratchDatabase, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { emitDdl } from '../../services/core/src/schema/emit.ts';
import { makePsql } from '../db/check.ts';
import { audit, findingId } from '../db/oracle.ts';
import { CASES, CASES_DIR, caseSchema, DECLARATIONS, frozenText, unitOf } from '../db/oracle-cases.ts';
import { REPO } from './emit.ts';

let s: ScratchDatabase;
before(async () => {
    s = await createScratchDatabase();
});
after(async () => {
    await s?.drop();
});

/**
 * The current emitter's emission of a case's broken declaration, installed in a schema of its own,
 * and the defective emitter's frozen text of the same declaration, installed in its case schema:
 * both audited in one call, each against the declaration built in its own schema.
 */
function judge(caseId: string, declaration: string): { current: string[]; frozen: string[]; expected: string[] } {
    const psql = makePsql();
    const current = `oracle_parity_${caseId}`;
    const ddl = emitDdl({ functions: [], deferred: [] }, DECLARATIONS[declaration](current));
    const installed = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], ddl);
    assert.equal(installed.code, 0, `the current emission does not install: ${installed.out}`);
    const broken = CASES.find((c) => c.id === caseId)!.variants.broken;
    const frozenSchema = caseSchema(caseId, 'broken');
    const frozen = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-c', `CREATE SCHEMA "${frozenSchema}"`, '-f', join(REPO, CASES_DIR, broken.file)]);
    assert.equal(frozen.code, 0, `the frozen text does not install: ${frozen.out}`);
    const result = audit(psql, s.name, [unitOf('current', current, DECLARATIONS[declaration]), unitOf('frozen', frozenSchema, DECLARATIONS[declaration])]);
    const of = (unit: string) => result.findings.filter((f) => f.unit === unit || f.unit === '(oracle)').map(findingId).sort();
    return { current: of('current'), frozen: of('frozen'), expected: [...broken.expected].sort() };
}

test("literals that hold their table's qualifier are written as declared, in a CHECK, an SQL default, an index key and a predicate", () => {
    const { current, frozen, expected } = judge('r11_1', 'literalsOfTheTable');
    assert.deepEqual(frozen, expected, "the positive control: the defective emitter's text of the same declaration is red for its defect");
    assert.deepEqual(current, []);
});

test("a JSON string default stores what Drizzle's writer stores for the declared value", () => {
    const { current, frozen, expected } = judge('r11_2', 'jsonString');
    assert.deepEqual(frozen, expected, "the positive control: the defective emitter's text of the same declaration is red for its defect");
    assert.deepEqual(current, []);
});

test("the declared controls of the two renderings are the current emitter's emission of their declarations, byte for byte", () => {
    for (const [id, declaration] of [['r11_1', 'literalsOfTheTable'], ['r11_2', 'jsonString']]) {
        const declared = CASES.find((c) => c.id === id)!.variants.declared;
        assert.equal(declared.declaration, DECLARATIONS[declaration], `${id}: the declared control is ${declaration}'s`);
        const emission = frozenText(emitDdl({ functions: [], deferred: [] }, DECLARATIONS[declaration](caseSchema(id, 'declared'))));
        assert.equal(readFileSync(join(REPO, CASES_DIR, declared.file), 'utf8'), emission,
            `${declared.file} is not what the current emitter writes: emit it again, install it as gate 13 does, and pin it again`);
    }
});
