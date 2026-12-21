// The acts the audit log admits are the acts the product writes: audit_logs_action_chk holds exactly the typed lists it is written from
// (identity-access.ts, ADMINISTRATION_AUDIT_ACTIONS and CLEAR_AUDIT_ACTIONS), read off the CHECK the schema declares, never off its text;
// and each act is named by a module of the product that writes the log -- an INSERT INTO core.audit_logs in its SQL text --, as a string of
// its own, in code or in a type, or as a quoted value of its SQL text. No database: the schema's objects and the modules' text.
// @lesson -- red with the CHECK admitting twenty acts no writer of the product writes (an invitation, a soft or hard deletion and its
// restore, a Space's rekey, recovery or handshake, a frozen workspace) beside the two lists, and with an act listed that no module writes.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { sqlWrites, tokens } from '../../../../tools/census/sqlWrites.ts';
import { repoFiles } from '../../../../tools/files.ts';
import { sqlTexts, type Source } from '../testing/sqlText.test.ts';
import { ADMINISTRATION_AUDIT_ACTIONS, CLEAR_AUDIT_ACTIONS, auditLogs } from './identity-access.ts';

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const TYPED: readonly string[] = [...ADMINISTRATION_AUDIT_ACTIONS, ...CLEAR_AUDIT_ACTIONS];
const CHECK = 'audit_logs_action_chk';

/** The CHECK's SQL as Drizzle renders it. */
const checkText = (): string => new PgDialect().sqlToQuery(getTableConfig(auditLogs).checks.find((c) => c.name === CHECK)!.value).sql;

/** The values `action IN (...)` admits, read on gate 13's tokens. */
const admitted = (text: string): string[] => tokens(text).filter((t) => t.kind === 'string').map((t) => t.text);

/** What the CHECK admits that the lists do not hold, and what they hold that it does not admit. */
const apart = (admits: readonly string[], typed: readonly string[]) => [admits.filter((a) => !typed.includes(a)), typed.filter((a) => !admits.includes(a))];

/** A module of the core's product: no suite, nothing of a suite's own, no part of the schema. */
const isProduct = (file: string): boolean => file.startsWith('services/core/src/') && file.endsWith('.ts') && !file.endsWith('.test.ts')
    && !file.includes('/testing/') && !file.startsWith('services/core/src/schema/');

/** The acts of `typed` no module of `sources` that writes the audit log names, as a string of its own or a quoted value of its SQL text. */
function unwritten(sources: readonly Source[], typed: readonly string[]): string[] {
    const named = new Set<string>();
    for (const source of sources) {
        const texts = sqlTexts(source);
        if (!texts.some((text) => sqlWrites(text).some((w) => w.schema === 'core' && w.table === 'audit_logs'))) continue;
        for (const text of texts) for (const t of tokens(text)) if (t.kind === 'string') named.add(t.text);
        const visit = (node: ts.Node): void => {
            if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) named.add(node.text);
            ts.forEachChild(node, visit);
        };
        visit(ts.createSourceFile(source.file, source.text, ts.ScriptTarget.Latest, true));
    }
    return typed.filter((act) => !named.has(act));
}

const PRODUCT: readonly Source[] = repoFiles(REPO).filter(isProduct).map((file) => ({ file, text: readFileSync(join(REPO, file), 'utf8') }));

test('@lesson the audit\'s CHECK admits exactly the acts of the typed lists, and each is written by a module of the product that writes the log', () => {
    const admits = admitted(checkText());
    assert.equal(new Set(admits).size, admits.length, 'each act once');
    assert.deepEqual(apart(admits, TYPED), [[], []]);
    assert.deepEqual(unwritten(PRODUCT, TYPED), []);
});

test('planted, each way red: an act the CHECK admits beside the lists, one they hold that it does not, an act no writer names; a writer\'s act read in its code and in its SQL text', () => {
    const admits = admitted(checkText());
    assert.deepEqual(apart([...admits, 'soft_delete'], TYPED), [['soft_delete'], []]);
    assert.deepEqual(apart(admits.filter((a) => a !== 'project_updated'), TYPED), [[], ['project_updated']]);
    assert.deepEqual(unwritten(PRODUCT, [...TYPED, 'probe_act']), ['probe_act']);
    // Named by a module that writes no audit line, an act is unwritten; written as a quoted value or as a string of the writer's, it is not.
    const writer = (body: string) => ({ file: 'services/core/src/repositories/strayAudit.ts',
        text: `import { sql } from 'drizzle-orm';\nexport const audit = (db) => db.execute(sql\`${body}\`);\n` });
    const elsewhere = { file: 'services/core/src/repositories/strayReader.ts', text: "export const act = 'probe_act';\nexport const read = (db) => db.execute(sql`SELECT 'probe_act'`);\n" };
    assert.deepEqual(unwritten([elsewhere], ['probe_act']), ['probe_act'], 'a module that writes no audit line');
    assert.deepEqual(unwritten([writer("INSERT INTO core.audit_logs (action) VALUES ('probe_act')")], ['probe_act']), [], 'a quoted value of its SQL text');
    const own = writer('INSERT INTO core.audit_logs (action) VALUES (${ACT})');
    assert.deepEqual(unwritten([{ ...own, text: `const ACT = 'probe_act';\n${own.text}` }], ['probe_act']), [], 'a string of the writer\'s own');
    // The control of each form in the tree: an act only an SQL text names, one only a string of its writer's names.
    const sqlOnly = PRODUCT.filter((s) => sqlTexts(s).some((text) => admitted(text).includes('project_updated')));
    assert.ok(sqlOnly.length > 0 && unwritten(sqlOnly, ['project_updated']).length === 0);
    assert.deepEqual(unwritten(PRODUCT.filter((s) => s.file.endsWith('/delegation.ts')), ['api_key_issued']), []);
});
