// The readers of each column of the tables the policy's path touches: every statement of the product that reads one, by its file and line.
// The index counts tables (index/table_access.jsonl) and sees Drizzle's builder alone; this reads the SQL text too, gate 13's tokens
// (sqlWrites.ts) over each string and template of a module -- a fragment a module builds of its own, a function or a constant of one, read
// where it is spliced in, its arguments' literals in place of its parameters -- and over the reviewed SQL: a column read where an alias
// that its statement binds to the table qualifies it, never by its bare name, which another table of the path may share. A column of a
// table Drizzle declares is read where a module takes it off the table's object, imported from the schema. A column read outside the
// product is declared, with why; and what the tree holds out stays out, each by its kind. Run as a script, it prints each
// column's readers -- `./tools/node tools/census/columnReaders.ts [table[.column]]...` -- and exits 1 on a column of no reader, a
// declaration a statement contradicts, or a removal back. Syntax alone, each module parsed apart, never the type checker.

import { posix } from 'node:path';
import ts from 'typescript';
import { invokedAsScript } from '../script.ts';
import { HOLE, tokens, type Token } from './sqlWrites.ts';
import { REPO, bySuitesAlone, kindOf, sourceOf, tableSymbols, tree } from './tree.ts';

/**
 * The tables of the policy's path: its switches, its releases' lines, the apps and keys whose levels narrow it,
 * the audit of its acts, and a turn's messages, which keep its released place.
 */
export const TABLES: readonly string[] = Object.freeze(['exit_switches', 'release_audits', 'apps', 'api_keys', 'audit_logs', 'conversation_messages']);

/** Where the schema is declared: its modules declare the tables and read none of their columns. */
export const SCHEMA_DIR = 'services/core/src/schema/';

/** The emission and the grants of the reviewed SQL's folder: the schema's, no statement of the product's. */
const EMITTED = new Set(['services/core/db/ddl.sql', 'services/core/db/grants.sql']);

/**
 * The columns a statement of the product writes and none reads, read outside it: the audit's lines, who was served and where the clear
 * went, what was done and when, before and after, which the deploy's operator reads, a release's to answer a person's access request
 * (services/core/src/repositories/releaseAudits.ts, ACCESS_REQUEST). Red where a statement starts reading one: the product reads it then.
 */
export const READ_OUTSIDE: ReadonlyArray<readonly [table: string, column: string, why: string]> = Object.freeze([
    ['release_audits', 'actor_kind', 'whom a release showed a model the names, by kind: what an access request is answered, read by the operator'],
    ['release_audits', 'actor_id', 'whom a release showed a model the names: what an access request is answered, read by the operator'],
    ['release_audits', 'released_to', 'where the clear went, by credential: what an access request is answered, read by the operator'],
    ['release_audits', 'project_incarnation_id', 'the incarnation of its project a line was written under, read by the operator'],
    ['audit_logs', 'actor_kind', 'who acted, by kind, read by the operator'],
    ['audit_logs', 'actor_id', 'who acted, read by the operator'],
    ['audit_logs', 'action', 'what was done, read by the operator'],
    ['audit_logs', 'before_state', 'a change of the policy\'s state before it, an app\'s removal\'s, read by the operator'],
    ['audit_logs', 'after_state', 'a change of the policy\'s state after it, a request in clear\'s counts, read by the operator'],
    ['audit_logs', 'occurred_at', 'when it was done, read by the operator'],
]);

/** The kinds of what the tree holds out, each read for an entry of KNOWN_REMOVALS: a module, a declaration of one, a value spoken in a place, a column. */
export const REMOVAL_KINDS = Object.freeze(['module', 'symbol', 'value', 'column'] as const);

export type RemovalKind = (typeof REMOVAL_KINDS)[number];

/** Where a mode or a reason of the presentation is the contract's: the surface's declaration and emission, the generated clients, the channel. */
const CONTRACT = ['packages/surface/src/schemas/', 'packages/surface/emitted/', 'packages/sdk/src/generated.ts', 'packages/sdk/src/generatedCommands.ts',
    'packages/anchor/python/genesysbrain/generated.py', 'packages/masker-wire/src/'];

/**
 * What the tree holds out, each where it must stay out: a module by its path; a declaration by its module and its name, a class's
 * member as `Class.member`; a value -- a member of an enum, a code, an act of a CHECK -- by the files or folders it may be quoted in no
 * more; a column by its table, in the schema's module.
 */
export const KNOWN_REMOVALS: ReadonlyArray<{ readonly kind: RemovalKind; readonly name: string; readonly where: readonly string[] }> = Object.freeze([
    { kind: 'symbol', name: 'ReplySigner', where: ['services/masker/src/custody/custody.ts'] },
    { kind: 'column', name: 'audit_logs.severity', where: ['services/core/src/schema/identity-access.ts'] },
    { kind: 'module', name: 'zod.ts, the validators drizzle-zod derived of the tables', where: ['services/core/src/schema/zod.ts'] },
    { kind: 'symbol', name: 'reservedFamily', where: ['services/core/src/repositories/testing/maskedJob.ts'] },
    { kind: 'symbol', name: 'isStageCall', where: ['services/core/src/ingest/document/testing/stageAnswers.ts'] },
    { kind: 'symbol', name: 'IdentifierDetail', where: ['services/masker/src/testing/corpus/corpus.ts'] },
    { kind: 'symbol', name: 'DocumentBuilder.has', where: ['services/masker/src/testing/corpus/builder.ts'] },
    { kind: 'symbol', name: 'folded', where: ['services/masker/src/testing/corpus/scene.ts'] },
    { kind: 'symbol', name: 'Counts', where: ['services/masker/src/testing/corpus/generate.ts'] },
    { kind: 'symbol', name: 'bump', where: ['services/masker/src/testing/corpus/generate.ts'] },
    { kind: 'symbol', name: 'sortedKeys', where: ['services/masker/src/testing/corpus/generate.ts'] },
    { kind: 'symbol', name: 'corpusStats', where: ['services/masker/src/testing/corpus/generate.ts'] },
    { kind: 'symbol', name: 'Gold', where: ['services/masker/src/testing/gold/gold.ts'] },
    { kind: 'symbol', name: 'keptPlan', where: ['tools/clients/testing/documents.ts'] },
    { kind: 'symbol', name: 'deepSecrets', where: ['tools/surface/rules.ts'] },
    { kind: 'symbol', name: 'LIFETIMES', where: ['tools/idp/keycloak.ts'] },
    { kind: 'symbol', name: 'ORACLE_NAMES', where: ['tools/surface/variants/names.ts'] },
    { kind: 'symbol', name: 'PROBLEM_TABLE', where: ['tools/surface/variants/names.ts'] },
    { kind: 'symbol', name: 'renamed', where: ['tools/surface/variants/names.ts'] },
    { kind: 'symbol', name: 'SourceNames', where: ['tools/surface/variants/names.ts'] },
    { kind: 'symbol', name: 'GATE_NAMES', where: ['tools/surface/variants/names.ts'] },
    { kind: 'symbol', name: 'NAMES', where: ['tools/surface/variants/names.ts'] },
    ...['invitation_created', 'invitation_accepted', 'invitation_revoked', 'workspace_ownership_transferred', 'soft_delete', 'hard_delete', 'restore', 'overwrite',
        'cluster_rekey_started', 'cluster_rekey_completed', 'cluster_rekey_aborted', 'cluster_recovery_requested', 'cluster_recovery_approved', 'cluster_recovery_denied',
        'cluster_handshake_approved', 'cluster_handshake_denied_user', 'workspace_frozen_grace_expired', 'workspace_unfrozen', 'workspace_access_removed',
        'workspace_setup_completed'].map((name) => ({ kind: 'value' as const, name, where: ['services/core/src/schema/identity-access.ts', 'services/core/db/ddl.sql'] })),
    { kind: 'symbol', name: 'PresentationMode', where: ['packages/surface/src/schemas/common.ts'] },
    ...['private_link', 'ENCRYPTION_NEGOTIATION_FAILED'].map((name) => ({ kind: 'value' as const, name, where: [...CONTRACT] })),
    ...['continuationMismatch', 'ContinuationRefusal', 'envelopeHash'].map((name) => ({ kind: 'symbol' as const, name, where: ['services/masker/src/custody/gbcap.ts'] })),
    { kind: 'value', name: 'capability_envelope_mismatch', where: ['services/masker/src/', 'packages/masker-wire/src/'] },
    { kind: 'value', name: 'eh', where: ['services/masker/src/custody/gbcap.ts'] },
]);

export type Column = { readonly table: string; readonly column: string; readonly key: string; readonly file: string; readonly line: number };
export type Reader = { readonly table: string; readonly column: string; readonly file: string; readonly line: number };

const lineOf = (source: ts.SourceFile, position: number) => source.getLineAndCharacterOfPosition(position).line + 1;

/** The column builder's call a property's initializer holds: the deepest call of a bare name whose first argument is the column's name. */
function columnName(initializer: ts.Expression): string | null {
    let found: string | null = null;
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.arguments[0] !== undefined && ts.isStringLiteral(node.arguments[0])) {
            found = node.arguments[0].text;
        }
        ts.forEachChild(node, visit);
    };
    visit(initializer);
    return found;
}

/** The columns of `tables` as the schema's modules declare them, `<schema>.table("name", { key: builder("column") ... })`, by table. */
export function columnsOf(files: ReadonlyMap<string, string>, tables: readonly string[] = TABLES): Map<string, Column[]> {
    const out = new Map<string, Column[]>(tables.map((table) => [table, []]));
    for (const [file, text] of files) {
        if (!file.startsWith(SCHEMA_DIR) || kindOf(file) !== 'module' || bySuitesAlone(file) || !tables.some((table) => text.includes(`"${table}"`) || text.includes(`'${table}'`))) continue;
        const source = sourceOf(file, text);
        const visit = (node: ts.Node): void => {
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'table') {
                const [name, shape] = node.arguments;
                if (name !== undefined && ts.isStringLiteral(name) && out.has(name.text) && shape !== undefined && ts.isObjectLiteralExpression(shape)) {
                    for (const member of shape.properties) {
                        if (!ts.isPropertyAssignment(member)) continue;
                        const column = columnName(member.initializer);
                        if (column !== null) out.get(name.text)!.push({ table: name.text, column, key: member.name.getText(source), file, line: lineOf(source, member.getStart(source)) });
                    }
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return out;
}

/** A text of SQL built of pieces, each where it is written: a module's literal, a fragment spliced in, a hole. */
type Piece = { readonly text: string; readonly line: number };

/**
 * SQL a module writes: Drizzle's `sql` template, whose interpolation is a parameter's value but where it is SQL itself; or sql.raw's text,
 * a string or a template whose interpolation is text.
 */
type Sql = { readonly kind: 'sql' | 'text'; readonly template: ts.TemplateLiteral | ts.StringLiteral };
type Fragment = { readonly params: readonly string[]; readonly body: Sql };

/** The SQL an expression is: `sql\`...\`` or sql.raw of a string or a template; null for any other. */
function sqlOf(node: ts.Expression): Sql | null {
    let e = node;
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
    if (ts.isTaggedTemplateExpression(e) && ts.isIdentifier(e.tag) && e.tag.text === 'sql') return { kind: 'sql', template: e.template };
    const arg = ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && ts.isIdentifier(e.expression.expression) && e.expression.expression.text === 'sql'
        && e.expression.name.text === 'raw' ? e.arguments[0] : undefined;
    return arg !== undefined && (ts.isTemplateExpression(arg) || ts.isNoSubstitutionTemplateLiteral(arg) || ts.isStringLiteral(arg)) ? { kind: 'text', template: arg } : null;
}

/** The fragments a module names once: a constant of SQL, or a function that returns it, by its name, with its parameters. */
function fragmentsOf(source: ts.SourceFile): Map<string, Fragment> {
    const found = new Map<string, Fragment | null>();
    const add = (name: string, params: readonly string[], body: ts.Expression | undefined) => {
        const written = body === undefined ? null : sqlOf(body);
        if (written === null) return;
        found.set(name, found.has(name) ? null : { params, body: written });
    };
    const returned = (fn: ts.SignatureDeclaration & { body?: ts.ConciseBody }): ts.Expression | undefined => {
        if (fn.body === undefined) return undefined;
        if (!ts.isBlock(fn.body)) return fn.body;
        const last = fn.body.statements.at(-1);
        return last !== undefined && ts.isReturnStatement(last) ? last.expression : undefined;
    };
    const names = (fn: ts.SignatureDeclaration) => fn.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : ''));
    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
            const init = node.initializer;
            if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) add(node.name.text, names(init), returned(init));
            else add(node.name.text, [], init);
        }
        if (ts.isFunctionDeclaration(node) && node.name !== undefined) add(node.name.text, names(node), returned(node));
        ts.forEachChild(node, visit);
    };
    visit(source);
    return new Map([...found].flatMap(([name, fragment]) => (fragment === null ? [] : [[name, fragment] as const])));
}

/** How deep fragments are spliced into one another: past it, a hole. */
const DEPTH = 4;

/**
 * The pieces of SQL a module writes, each interpolation spliced where it is SQL: a fragment of the module's or one written in place, a
 * parameter bound to SQL; in sql.raw's text, a parameter bound to a literal's text, or a literal. Any other, a hole: a value, or unknown.
 */
function piecesOf(written: Sql, source: ts.SourceFile, fragments: ReadonlyMap<string, Fragment>, bound: ReadonlyMap<string, readonly Piece[]>, depth: number): Piece[] {
    const node = written.template;
    if (!ts.isTemplateExpression(node)) return [{ text: node.text, line: lineOf(source, node.getStart(source)) }];
    const out: Piece[] = [{ text: node.head.text, line: lineOf(source, node.head.getStart(source)) }];
    for (const span of node.templateSpans) {
        out.push(...spliced(span.expression, written.kind, source, fragments, bound, depth));
        out.push({ text: span.literal.text, line: lineOf(source, span.literal.getStart(source)) });
    }
    return out;
}

/** What an interpolation stands for in SQL of `kind`: see piecesOf. */
function spliced(expression: ts.Expression, kind: Sql['kind'], source: ts.SourceFile, fragments: ReadonlyMap<string, Fragment>, bound: ReadonlyMap<string, readonly Piece[]>,
    depth: number): Piece[] {
    const hole = [{ text: HOLE, line: lineOf(source, expression.getStart(source)) }];
    if (depth >= DEPTH) return hole;
    if (ts.isIdentifier(expression) && bound.has(expression.text)) return [...bound.get(expression.text)!];
    if (kind === 'text') return ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression) ? [{ text: expression.text, line: lineOf(source, expression.getStart(source)) }] : hole;
    const inPlace = sqlOf(expression);
    if (inPlace !== null) return piecesOf(inPlace, source, fragments, bound, depth + 1);
    const call = ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) ? expression : null;
    const name = call !== null ? (call.expression as ts.Identifier).text : ts.isIdentifier(expression) ? expression.text : null;
    const fragment = name === null ? undefined : fragments.get(name);
    if (fragment === undefined || (call === null && fragment.params.length > 0)) return hole;
    // Its parameters bound to the call's arguments: in sql.raw's text a literal's text; in Drizzle's template SQL alone; any other, a hole.
    const args = new Map(fragment.params.map((param, i) => {
        const arg = call?.arguments[i];
        const asSql = arg === undefined ? null : sqlOf(arg);
        const pieces = arg === undefined ? null : fragment.body.kind === 'text' ? (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg) ? [{ text: arg.text, line: lineOf(source, arg.getStart(source)) }] : null)
            : asSql === null ? null : piecesOf(asSql, source, fragments, bound, depth + 1);
        return [param, pieces ?? [{ text: HOLE, line: lineOf(source, (arg ?? expression).getStart(source)) }]] as const;
    }));
    return piecesOf(fragment.body, source, fragments, args, depth + 1);
}

/** The keywords after which a FROM list's item starts, and those that end a FROM list. */
const ITEM_AFTER = new Set(['from', 'join', 'using', 'update', 'into']);
const FROM_ENDS = new Set(['where', 'group', 'order', 'limit', 'offset', 'having', 'window', 'union', 'intersect', 'except', 'returning', 'set', 'on', 'values',
    'select', 'for', 'fetch', 'with', 'when', 'then', 'do', 'default', 'overriding']);
/** The words an item's alias never is: what goes on after an item, and the join's own. */
const NOT_ALIAS = new Set([...FROM_ENDS, 'as', 'join', 'inner', 'left', 'right', 'full', 'cross', 'natural', 'lateral', 'outer', 'using', 'only', 'tablesample',
    'and', 'or', 'not', 'is', 'in', 'from', 'into', 'nothing', 'conflict', 'rows', 'ordinality', 'asc', 'desc', 'nulls', 'end', 'else', 'materialized', 'all']);

const isName = (t: Token | undefined): boolean => t !== undefined && (t.kind === 'word' || t.kind === 'quoted');
const isPunct = (t: Token | undefined, c: string): boolean => t !== undefined && t.kind === 'punct' && t.text === c;

/**
 * The reads of `text` of the columns of `columns`' tables: each `alias.column` whose alias the statement binds to the table -- in its own
 * parentheses or one around them, the innermost binding that names it --, a table's own name where it has no alias; and `core.table.column`.
 */
function readsOf(text: string, columns: ReadonlyMap<string, ReadonlySet<string>>): Array<{ readonly table: string; readonly column: string; readonly at: number }> {
    const t = tokens(text);
    // Each token's group: the parentheses around it, a statement's top a group of its own; and each group's parent.
    const group: number[] = [];
    const parent: number[] = [-1];
    const stack: number[] = [0];
    for (const tok of t) {
        if (isPunct(tok, ';') && stack.length === 1) { parent.push(-1); stack[0] = parent.length - 1; group.push(stack[0]!); continue; }
        if (isPunct(tok, '(')) { parent.push(stack.at(-1)!); stack.push(parent.length - 1); group.push(stack.at(-1)!); continue; }
        group.push(stack.at(-1)!);
        if (isPunct(tok, ')') && stack.length > 1) stack.pop();
    }
    // The bindings of each group: an alias, or a table's name where it has none, to the table it names, or to nothing of the path's.
    const bindings = new Map<number, Map<string, Set<string | null>>>();
    const bind = (g: number, alias: string, table: string | null) => {
        const of = bindings.get(g) ?? new Map<string, Set<string | null>>();
        of.set(alias, (of.get(alias) ?? new Set()).add(table));
        bindings.set(g, of);
    };
    const tableAt = (k: number): string | null => (isName(t[k]) && t[k]!.text === 'core' && isPunct(t[k + 1], '.') && isName(t[k + 2]) && columns.has(t[k + 2]!.text) ? t[k + 2]!.text : null);
    const close = (k: number): number => { let depth = 0; for (let j = k; j < t.length; j += 1) { if (isPunct(t[j], '(')) depth += 1; if (isPunct(t[j], ')') && --depth === 0) return j; } return t.length; };
    const aliasAt = (k: number): string | null => {
        if (isName(t[k]) && t[k]!.text === 'as' && t[k]!.kind === 'word') return isName(t[k + 1]) ? t[k + 1]!.text : null;
        return isName(t[k]) && !(t[k]!.kind === 'word' && NOT_ALIAS.has(t[k]!.text)) ? t[k]!.text : null;
    };
    const inFrom = new Set<number>();
    for (let k = 0; k < t.length; k += 1) {
        const tok = t[k]!;
        const g = group[k]!;
        const word = tok.kind === 'word' ? tok.text : null;
        if (word !== null && FROM_ENDS.has(word)) inFrom.delete(g);
        // IS DISTINCT FROM compares, and a conflict's, a MERGE's or a lock's UPDATE names no table.
        const after = t[k - 1]?.kind === 'word' ? t[k - 1]!.text : null;
        if ((word === 'from' && after === 'distinct') || (word === 'update' && after !== null && ['do', 'then', 'for', 'key'].includes(after))) continue;
        if (word === 'from') inFrom.add(g);
        const starts = (word !== null && ITEM_AFTER.has(word)) || (isPunct(tok, ',') && inFrom.has(g));
        if (!starts) continue;
        let j = k + 1;
        while (t[j]?.kind === 'word' && ['only', 'lateral'].includes(t[j]!.text)) j += 1;
        const table = tableAt(j);
        if (table !== null) {
            if (isPunct(t[j + 3], '.')) continue;
            const alias = aliasAt(j + 3);
            bind(g, alias ?? table, table);
            continue;
        }
        // An item of no table of the path's -- another table, a CTE, a subquery, a function's rows -- binds its alias to nothing of them,
        // or its name where it has none.
        let end = j;
        let named = false;
        if (isPunct(t[j], '(')) end = close(j);
        else if (isName(t[j])) {
            while (isPunct(t[end + 1], '.') && isName(t[end + 2])) end += 2;
            if (isPunct(t[end + 1], '(')) end = close(end + 1);
            else named = true;
        } else continue;
        if (t[end + 1]?.kind === 'word' && t[end + 1]!.text === 'with' && t[end + 2]?.kind === 'word' && t[end + 2]!.text === 'ordinality') end += 2;
        const alias = aliasAt(end + 1);
        if (alias !== null) bind(g, alias, null);
        else if (named) bind(g, t[end]!.text, null);
    }
    const resolve = (g: number, alias: string): readonly (string | null)[] | null => {
        for (let at = g; at !== -1; at = parent[at]!) {
            const found = bindings.get(at)?.get(alias);
            if (found !== undefined) return [...found];
        }
        return null;
    };
    const out: Array<{ readonly table: string; readonly column: string; readonly at: number }> = [];
    for (let k = 0; k + 2 < t.length; k += 1) {
        if (!isName(t[k]) || !isPunct(t[k + 1], '.') || !isName(t[k + 2]) || isPunct(t[k - 1], '.')) continue;
        const table = tableAt(k);
        if (table !== null) {
            if (isPunct(t[k + 3], '.') && isName(t[k + 4]) && columns.get(table)!.has(t[k + 4]!.text)) out.push({ table, column: t[k + 4]!.text, at: t[k + 4]!.at });
            continue;
        }
        const column = t[k + 2]!.text;
        const targets = (resolve(group[k]!, t[k]!.text) ?? []).filter((target): target is string => target !== null && columns.get(target)!.has(column));
        if (targets.length === 1) out.push({ table: targets[0]!, column, at: t[k + 2]!.at });
    }
    for (const tok of t) if (tok.kind === 'string' && tok.dollar === true) out.push(...readsOf(tok.text, columns).map((read) => ({ ...read, at: tok.body! + read.at })));
    return out;
}

/** The line a place of an assembled text is on, by its piece's line and the lines before it in the piece. */
function lineIn(pieces: readonly Piece[], at: number): number {
    let start = 0;
    for (const piece of pieces) {
        if (at < start + piece.text.length) return piece.line + piece.text.slice(0, at - start).split('\n').length - 1;
        start += piece.text.length;
    }
    return pieces.at(-1)?.line ?? 1;
}

/** Whether a file is the product's: a module of services/, packages/ or apps/ that is no suite's nor the schema's, or the reviewed SQL. */
export const isProduct = (file: string): boolean => (kindOf(file) === 'module' && /^(services|packages|apps)\//.test(file) && !bySuitesAlone(file) && !file.startsWith(SCHEMA_DIR))
    || (kindOf(file) === 'sql' && !EMITTED.has(file));

/** The names a module binds to a table of `symbols`, imported from the schema: a table's export by its local name, a namespace's by its own. */
function schemaImports(file: string, source: ts.SourceFile, symbols: ReadonlyMap<string, string>): { readonly tables: Map<string, string>; readonly spaces: Set<string> } {
    const tables = new Map<string, string>();
    const spaces = new Set<string>();
    for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause?.isTypeOnly === true) continue;
        const from = posix.normalize(posix.join(posix.dirname(file), statement.moduleSpecifier.text));
        if (!from.startsWith(SCHEMA_DIR)) continue;
        const bindings = statement.importClause?.namedBindings;
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) spaces.add(bindings.name.text);
        if (bindings !== undefined && ts.isNamedImports(bindings)) {
            for (const element of bindings.elements) {
                const table = symbols.get((element.propertyName ?? element.name).text);
                if (table !== undefined && !element.isTypeOnly) tables.set(element.name.text, table);
            }
        }
    }
    return { tables, spaces };
}

/** The readers of `columns` in `files`' product: the SQL text's, by alias, and Drizzle's, off a table's object; each place once. */
export function readersOf(files: ReadonlyMap<string, string>, columns: ReadonlyMap<string, readonly Column[]>,
    symbols: ReadonlyMap<string, ReadonlySet<string>> = tableSymbols()): Reader[] {
    const names = new Map([...columns].map(([table, list]) => [table, new Set(list.map((c) => c.column))] as const));
    const keys = new Map([...columns].map(([table, list]) => [table, new Map(list.map((c) => [c.key, c.column]))] as const));
    const bySymbol = new Map([...symbols].filter(([table]) => columns.has(table)).flatMap(([table, set]) => [...set].map((symbol) => [symbol, table] as const)));
    const mentions = [...columns.keys(), ...bySymbol.keys()];
    const out = new Map<string, Reader>();
    const add = (reader: Reader) => out.set(`${reader.table}.${reader.column} ${reader.file}:${reader.line}`, reader);
    for (const [file, text] of files) {
        if (!isProduct(file) || !mentions.some((name) => text.includes(name))) continue;
        if (kindOf(file) === 'sql') {
            for (const read of readsOf(text, names)) add({ table: read.table, column: read.column, file, line: text.slice(0, read.at).split('\n').length });
            continue;
        }
        const source = sourceOf(file, text);
        const fragments = fragmentsOf(source);
        const visit = (node: ts.Node): void => {
            const template = ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node) ? node : null;
            if (template !== null) {
                const tagged = ts.isTaggedTemplateExpression(node.parent) && ts.isIdentifier(node.parent.tag) && node.parent.tag.text === 'sql';
                const pieces = piecesOf({ kind: tagged ? 'sql' : 'text', template }, source, fragments, new Map(), 0);
                const whole = pieces.map((piece) => piece.text).join('');
                if (whole.includes('.')) for (const read of readsOf(whole, names)) add({ table: read.table, column: read.column, file, line: lineIn(pieces, read.at) });
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
        // Drizzle's: a column off the table's object, `apiKeys.clearPolicy` or `schema.apiKeys.clearPolicy`.
        const imported = schemaImports(file, source, bySymbol);
        if (imported.tables.size === 0 && imported.spaces.size === 0) continue;
        const drizzle = (node: ts.Node): void => {
            if (ts.isPropertyAccessExpression(node)) {
                const on = node.expression;
                const table = ts.isIdentifier(on) ? imported.tables.get(on.text)
                    : ts.isPropertyAccessExpression(on) && ts.isIdentifier(on.expression) && imported.spaces.has(on.expression.text) ? bySymbol.get(on.name.text) : undefined;
                const column = table === undefined ? undefined : keys.get(table)!.get(node.name.text);
                if (table !== undefined && column !== undefined) add({ table, column, file, line: lineOf(source, node.getStart(source)) });
            }
            ts.forEachChild(node, drizzle);
        };
        drizzle(source);
    }
    return [...out.values()].sort((a, b) => `${a.table}.${a.column} ${a.file}`.localeCompare(`${b.table}.${b.column} ${b.file}`) || a.line - b.line);
}

/** The names a module declares: its top-level declarations, and each member of a class of them as `Class.member`. */
function declaredIn(file: string, text: string): Set<string> {
    const names = new Set<string>();
    for (const statement of sourceOf(file, text).statements) {
        if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
            || ts.isEnumDeclaration(statement)) && statement.name !== undefined) names.add(statement.name.text);
        if (ts.isVariableStatement(statement)) for (const d of statement.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text);
        if (ts.isClassDeclaration(statement) && statement.name !== undefined) {
            for (const member of statement.members) if (member.name !== undefined && !ts.isComputedPropertyName(member.name)) names.add(`${statement.name.text}.${member.name.getText()}`);
        }
    }
    return names;
}

/** The files of `where`, each a file or a folder's, ending in `/`. */
const within = (files: ReadonlyMap<string, string>, where: readonly string[]) => [...files.keys()].filter((file) => where.some((place) => (place.endsWith('/') ? file.startsWith(place) : file === place)));

/** The value quoted whole in a text: between two of one quote, as a module, SQL, JSON or Python writes it. */
const quoted = (value: string) => new RegExp(`(["'\`])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`);

/** The census's own files, which name every removal it holds out. */
const OWN = ['tools/census/columnReaders.ts', 'tools/census/columnReaders.test.ts'];

/** Each removal of `removals` back in `files`, by its kind and name, where it stands. */
export function removalsBack(files: ReadonlyMap<string, string>, removals = KNOWN_REMOVALS): string[] {
    return removals.flatMap(({ kind, name, where }) => {
        if (kind === 'module') return where.filter((file) => files.has(file)).map((file) => `${kind} ${name}: back at ${file}`);
        if (kind === 'symbol') return where.filter((file) => files.has(file) && declaredIn(file, files.get(file)!).has(name)).map((file) => `${kind} ${name}: back in ${file}`);
        if (kind === 'value') {
            const pattern = quoted(name);
            return within(files, where).filter((file) => !OWN.includes(file) && pattern.test(files.get(file)!)).map((file) => `${kind} ${name}: back in ${file}`);
        }
        const [table, column] = name.split('.') as [string, string];
        return (columnsOf(new Map(within(files, where).map((file) => [file, files.get(file)!])), [table]).get(table) ?? [])
            .filter((c) => c.column === column).map((c) => `${kind} ${name}: back at ${c.file}:${c.line}`);
    });
}

/** The census of `files`: each column's readers; a column of no reader not declared; a declaration a reader or the schema contradicts; a removal back. */
export function census(files: ReadonlyMap<string, string>, symbols: ReadonlyMap<string, ReadonlySet<string>> = tableSymbols(), tables: readonly string[] = TABLES) {
    const columns = columnsOf(files, tables);
    const readers = readersOf(files, columns, symbols);
    const read = new Set(readers.map((r) => `${r.table}.${r.column}`));
    const outside = new Set(READ_OUTSIDE.filter(([table]) => tables.includes(table)).map(([table, column]) => `${table}.${column}`));
    const all = [...columns.values()].flat().map((c) => `${c.table}.${c.column}`);
    return {
        columns, readers,
        readerless: all.filter((name) => !read.has(name) && !outside.has(name)).map((name) => `core.${name}: no statement of the product reads it`),
        contradicted: [...outside].flatMap((name) => (!all.includes(name) ? [`core.${name}: declared read outside the product, and no such column`]
            : read.has(name) ? [`core.${name}: declared read outside the product, and ${readers.filter((r) => `${r.table}.${r.column}` === name).map((r) => `${r.file}:${r.line}`).join(', ')} reads it`] : [])),
        back: removalsBack(files),
    };
}

if (invokedAsScript(import.meta.filename)) {
    const asked = process.argv.slice(2);
    const found = census(tree(REPO).files);
    for (const [table, list] of found.columns) {
        for (const { column } of list) {
            if (asked.length > 0 && !asked.includes(table) && !asked.includes(`${table}.${column}`)) continue;
            const by = found.readers.filter((r) => r.table === table && r.column === column);
            const why = READ_OUTSIDE.find(([t, c]) => t === table && c === column)?.[2];
            process.stdout.write(`core.${table}.${column}: ${by.length} reader(s)${why === undefined ? '' : `; read outside the product: ${why}`}\n`);
            for (const r of by) process.stdout.write(`    ${r.file}:${r.line}\n`);
        }
    }
    const faults = [...found.readerless, ...found.contradicted, ...found.back];
    process.stdout.write(faults.length === 0 ? 'column-readers: clean.\n' : `${faults.join('\n')}\ncolumn-readers: ${faults.length} fault(s)\n`);
    process.exitCode = faults.length === 0 ? 0 : 1;
}
