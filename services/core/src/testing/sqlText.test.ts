// The SQL text a module writes, and the tables of core it names there: what a census of the product's modules reads, since the index
// holds no table named only by SQL text (tools/indexer/tables.ts); and the reader's cases, each part of it taken out red on one. A suite
// other suites import, and no module beside one: it reads with TypeScript's parser, which gate 2 lets a suite alone import, and SQL's
// tokens with the census of the writers' (tools/census/sqlWrites.ts), one reader of them.

import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { HOLE, tokens } from '../../../../tools/census/sqlWrites.ts';

/** A file of the repository, and its text. */
export type Source = { readonly file: string; readonly text: string };
const isSql = (node: ts.Node): boolean => ts.isIdentifier(node) && node.text === 'sql';

/** The SQL text a module writes: each template tagged `sql`, and the strings and templates it hands to `sql.raw`, each as one text. */
export function sqlTexts({ file, text }: Source): string[] {
    const texts: string[] = [];
    const written = (node: ts.StringLiteralLike | ts.TemplateExpression): string => (ts.isTemplateExpression(node)
        ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(HOLE) : node.text);
    const visit = (node: ts.Node, raw: boolean): void => {
        if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
        if (ts.isTaggedTemplateExpression(node)) {
            if (isSql(node.tag)) texts.push(written(node.template));
            ts.forEachChild(node.template, (child) => visit(child, false));
        } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && isSql(node.expression.expression) && node.expression.name.text === 'raw') {
            for (const argument of node.arguments) visit(argument, true);
        } else {
            if (raw && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node))) texts.push(written(node));
            ts.forEachChild(node, (child) => visit(child, raw));
        }
    };
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), false);
    return texts;
}

/**
 * The tables of core an SQL text names, each by its schema, read on the census's tokens: a part an interpolation is glued to is built at
 * run time, and names none. A schema or a name in parts it does not follow.
 */
export function tablesIn(text: string): string[] {
    const t = tokens(text);
    const name = (k: number): string | undefined => (t[k]?.kind === 'word' || t[k]?.kind === 'quoted' ? t[k].text : undefined);
    const glued = (k: number): boolean => (t[k - 1]?.kind === 'hole' && t[k - 1]!.end === t[k]!.at) || (t[k + 1]?.kind === 'hole' && t[k + 1]!.at === t[k]!.end);
    return t.flatMap((_, k) => {
        const table = name(k);
        if (k < 2 || table === undefined || t[k - 1]!.kind !== 'punct' || t[k - 1]!.text !== '.' || name(k - 2) !== 'core') return [];
        return glued(k) || glued(k - 2) ? [] : [table];
    });
}

// @lesson -- Postgres nests block comments: a reader that closes one at the first mark takes what the outer one still holds for code.
test('@lesson a module names a table in SQL text, in a template tagged sql or in what it hands to sql.raw; a comment and one inside it, a literal, another tag, another call, a bound value, a type and a name that goes on name none', () => {
    const names = (text: string) => sqlTexts({ file: 'services/core/src/planted.ts', text }).flatMap(tablesIn).includes('cluster_members');
    for (const text of [
        'sql`SELECT added_at FROM core.cluster_members WHERE subject = ${subject}`',
        'sql<{ n: number }>`SELECT ${column} FROM "core"."cluster_members"`',
        'sql`SELECT 1 FROM CORE . Cluster_Members`',
        'sql`SELECT 1 FROM core./* the schema is core */cluster_members`',
        'sql`SELECT 1 FROM core. -- the schema is core\n cluster_members`',
        'sql`SELECT 1 /* outer /* inner */ outer */ FROM core.cluster_members /* after */`',
        'sql`SELECT \'--\', \'/*\' FROM core.cluster_members /* \' */`',
        'sql`SELECT \'it\'\'s\' FROM core.cluster_members WHERE kind = \'x\'`',
        'sql`SELECT e\'it\'\'s \\\\\'s\' FROM core.cluster_members WHERE kind = \'x\'`',
        'sql`SELECT 1 AS "user\'s" FROM core.cluster_members WHERE kind = \'x\'`',
        'sql`SELECT \'${a}\' FROM core.cluster_members WHERE kind = \'${b}\'`',
        'sql`SELECT ${sql`SELECT 1 FROM core.cluster_members`}`',
        "sql.raw('DELETE FROM core.cluster_members')",
        'sql.raw(`SELECT \'${a}\' FROM core.cluster_members WHERE kind = \'${b}\'`)',
        "sql.raw(all ? 'DELETE FROM core.cluster_members' : '')",
        'sql.raw(`SELECT ${one ? \'1 FROM core.cluster_members\' : \'1\'}`)',
        'class R extends held(sql`SELECT 1 FROM core.cluster_members`) {}',
    ]) assert.ok(names(text), text);
    for (const text of [
        '// sql`SELECT 1 FROM core.cluster_members`',
        'sql`SELECT 1 -- FROM core.cluster_members\n`',
        'sql`SELECT 1 /* FROM\n core.cluster_members */`',
        'sql`SELECT 1 /* outer /* inner */ core.cluster_members */`',
        'sql`SELECT 1 /* outer /* inner */ FROM core.cluster_members`',
        'sql`SELECT 1 /*/ FROM core.cluster_members */`',
        'sql`SELECT \'core.cluster_members\'`',
        'sql`SELECT \'it\'\'s core.cluster_members\'`',
        'sql`SELECT e\'it\'\'s \\\\\'s core.cluster_members\'`',
        'sql`SELECT $$core.cluster_members$$, $a$ $$ core.cluster_members $a$`',
        'sql`SELECT $$ core.cluster_members $$`',
        'sql`SELECT \'${a} core.cluster_members\'`',
        'sql.raw(`SELECT \'${a} core.cluster_members\'`)',
        'sql`SELECT "core.cluster_members", core."Cluster_Members", "Core".cluster_members`',
        'sql`SELECT 1 FROM core.cluster_members_log, core.cluster_members$old, core.cluster_members${suffix}, ${schema}core.cluster_members, hardcore.cluster_members`',
        'sql`SELECT 1 FROM core.cluster_members2, _core.cluster_members, core_x.cluster_members`',
        'sql`SELECT core, cluster_members, core . 1 . cluster_members`',
        "sql`SELECT ${'core.cluster_members'}`",
        "sql.raw(textOf(sql`SELECT ${'core.cluster_members'}`))",
        "sql<'core.cluster_members'>`SELECT 1`",
        "sql.raw(text as 'core.cluster_members')",
        'css`core.cluster_members`',
        "'core.cluster_members'",
        "log('core.cluster_members')",
        "sql.identifier('core.cluster_members')",
        "other.raw('core.cluster_members')",
    ]) assert.ok(!names(text), text);
    assert.deepEqual(tablesIn('SELECT core.a, core."B", core . 1, x.core.c FROM core.d'), ['a', 'B', 'c', 'd']);
});
