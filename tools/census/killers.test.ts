// @lesson: every killer that exists takes the subject's exclusive lock, so that the next one someone adds is red here until it does. A killer
// is a writer, in the product's code, of the death of a subject's right to hold a delegation: a key's end, a grant's, a change of a
// project's owner, a barrier, an MCP host's refresh family closed, a code or a flow in flight ended, the logout's epoch raised or its
// clock moved. Each site the census finds is declared, a killer or none and why; a killer's is a step of the subject's transaction whose
// first statement is its guard, or a function only such steps call. The census reads every module of services/*/src/ the compiler
// compiles but the suites and testing/, through a program of the compiler; what it reads, and what it refuses because it cannot follow
// it, are killers.ts's. Its forms, each a module of a test's own, are the killerForms suites', and the tree changed
// killerEscapes.test.ts's; here, the tree as it is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { cascadingInto, census, DDL, DECLARED, faults, productModules, TREE } from './killers.ts';

test('every writer of a delegation\'s death in the product is declared, and every killer among them runs behind the subject\'s exclusive lock', () => {
    const found = census(TREE);
    assert.deepEqual(faults(found, DECLARED, TREE), []);
    // The killers, as the census finds them: the bar's barrier, the common statement, the revocation of every key a subject holds, the closure of
    // every family of theirs, with the logout's epoch raised and its clock moved after its codes, the end of an erased account, its grants and
    // its epoch deleted, a grant's end, and a project's other owner with the grant of one who left its account. Its records' switch, its status on the account service's word, its
    // deletion's mark and its name a person's erasure writes again the writes of its row, and one deletion cascades into the keys and the
    // grants: a project's row, once marked.
    assert.deepEqual(found.sites.filter((s) => DECLARED[s.site]?.killer === true).map((s) => `${s.function}: ${s.death}`).sort(), [
        'PostgresSubjectTransaction.bar: a barrier', 'PostgresSubjectTransaction.endAccount: an epoch raised', 'closeFamiliesOfSubject: a code ended', 'closeFamiliesOfSubject: a family closed',
        'closeFamiliesOfSubject: a flow ended', 'closeFamiliesOfSubject: an epoch raised', 'closeFamiliesOfSubject: the logout clock moved',
        'deleteGrantsOfSubject: a code ended', 'deleteGrantsOfSubject: a family closed', 'deleteGrantsOfSubject: a flow ended', 'endGrantStatement: a grant ended',
        'followAccountStatement: a grant ended', 'followAccountStatement: a project changed', 'killStatement: a key ended', 'revokeHeldKeysStatement: a key ended',
    ]);
    assert.deepEqual(found.sites.filter((s) => s.death === 'an epoch raised' || s.death === 'the logout clock moved').map((s) => s.site),
        ['services/core/src/repositories/authenticationSessions.ts#PostgresSubjectTransaction.endAccount', 'services/core/src/repositories/authorizationServer.ts#closeFamiliesOfSubject',
            'services/core/src/repositories/authorizationServer.ts#closeFamiliesOfSubject'],
        'an account\'s erasure\'s end of the epoch it raised, the raise and the tick, the one writer of each');
    assert.deepEqual(found.sites.filter((s) => s.death === 'a grant ended' || s.death === 'a project changed').map((s) => `${s.site}: ${s.death}`),
        ['services/core/src/repositories/accountPort.ts#writeStandings: a project changed', 'services/core/src/repositories/deletions.ts#<module>: a grant ended',
            'services/core/src/repositories/deletions.ts#deleteProject: a project changed', 'services/core/src/repositories/deletions.ts#deleteProjectGone: a project changed',
            'services/core/src/repositories/deletions.ts#purgeProjectStep: a project changed', 'services/core/src/repositories/deletions.ts#purgeProjectStep: a grant ended',
            'services/core/src/repositories/deletions.ts#putOffPurge: a project changed',
            'services/core/src/repositories/people.ts#addAdministrator: a grant ended', 'services/core/src/repositories/people.ts#endGrantStatement: a grant ended',
            'services/core/src/repositories/people.ts#followAccountStatement: a grant ended', 'services/core/src/repositories/people.ts#followAccountStatement: a project changed',
            'services/core/src/repositories/projects.ts#settingsWritten: a project changed', 'services/core/src/repositories/storeErasure.ts#administeredWritten: a project changed']);
    // The cascades the census reads off the DDL: an app's row into its keys, a project's into its apps and its grants.
    assert.deepEqual([cascadingInto(DDL, 'api_keys'), cascadingInto(DDL, 'project_admins')], [['apps', 'projects'], ['projects']]);
    // The common statement's one caller, a grant's end's and the account's, each its guarded step.
    for (const [killer, step] of [['killStatement', 'kill'], ['endGrantStatement', 'endGrant'], ['followAccountStatement', 'followAccount']] as const) {
        assert.deepEqual(found.references.filter((r) => r.killer.endsWith(`#${killer}`)).map((r) => `${r.module}#${r.className}.${r.method} ${r.how} ${r.guarded}`),
            [`services/core/src/repositories/authenticationSessions.ts#PostgresSubjectTransaction.${step} called true`]);
    }
});

// @lesson: the compiler compiles .mts, .cts and JavaScript beside .ts (tsconfig.json, allowJs and checkJs), so a census that read .ts alone
// would never read a killer called from a module of another extension.
test('the census reads every module the compiler compiles: each extension of TypeScript and JavaScript; never a declaration file, a suite or testing/', () => {
    const root = mkdtempSync(join(tmpdir(), 'census-'));
    try {
        const names = ['a.ts', 'b.mts', 'c.cts', 'd.js', 'e.mjs', 'f.cjs', 'g.d.ts', 'h.d.mts', 'i.test.ts', 'j.test.mjs', 'testing/k.ts', 'l.json'];
        for (const name of names) {
            const file = join(root, 'services', 'a-service', 'src', name);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, 'export {};\n');
        }
        assert.deepEqual(productModules(root).map((m) => m.path.split(sep).at(-1)).sort(), ['a.ts', 'b.mts', 'c.cts', 'd.js', 'e.mjs', 'f.cjs']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
