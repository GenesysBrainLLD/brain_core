// The tree as the censuses read it (writerCensus.test.ts, columnReaders.ts): every file under the four roots, walked as the index walks
// them (tools/indexer/generate.ts, walkRoots), but for what git ignores, each read by its kind; a module's strings and templates as texts
// of SQL, an interpolation or a `+` join a HOLE; the symbols the index says declare each table; and what gate 2 lets the suites alone
// import, which no census reads as the product's.

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { SCAN_EXT } from '../indexer/config.ts';
import { walkRoots } from '../indexer/generate.ts';
import { HOLE } from './sqlWrites.ts';

export const REPO = join(import.meta.dirname, '..', '..');

/** The endings of data and prose, and the names of a package's markers: no tool under the four roots runs one as SQL. */
const DATA = /\.(md|json|jsonl|txt|toml|lock|pyc)$|(^|\/)(\.DS_Store|\.gitkeep|\.gitignore|py\.typed|\.env\.example|README|LICENSE)$/i;

/** The reviewed SQL: the functions the DDL copies, and the DDL, an emission, which is left out. */
export const REVIEWED = /^services\/core\/db\/[^/]+\.sql$/i;

/** How a census reads a file: a module of the compiler's or the index's endings, the reviewed SQL, another SQL file, data or prose, any other for what it names. */
export function kindOf(file: string): 'module' | 'sql' | 'elsewhere' | 'data' | 'other' {
    if (SCAN_EXT.some((ending) => file.endsWith(ending))) return 'module';
    if (REVIEWED.test(file)) return 'sql';
    if (/\.(sql|psql|pgsql)$/i.test(file)) return 'elsewhere';
    return DATA.test(file) ? 'data' : 'other';
}

/**
 * What gate 2 lets the suites alone import, by its two rules' paths (.dependency-cruiser.cjs): a suite and a module of a testing/ directory,
 * which ship in nothing, the rows they write a scratch database's. A module of them is left out by that rule, never by its name.
 */
export const SUITES_ALONE = ((): readonly RegExp[] => {
    const { forbidden } = createRequire(import.meta.url)('../../.dependency-cruiser.cjs') as { forbidden: Array<{ name: string; to: { path: string } }> };
    return ['no-import-of-a-suite', 'testing-only-in-suites'].map((name) => new RegExp(forbidden.find((rule) => rule.name === name)!.to.path));
})();
export const bySuitesAlone = (file: string): boolean => kindOf(file) === 'module' && SUITES_ALONE.some((path) => path.test(file));

/** The files git ignores among `files`: a machine's own, which no clone holds -- a checkout that is no clone ignores none. */
function ignored(repo: string, files: readonly string[]): Set<string> {
    try {
        return new Set(execFileSync('git', ['check-ignore', '--stdin'], { cwd: repo, input: files.join('\n'), encoding: 'utf8' }).split('\n').filter(Boolean));
    } catch (failure) {
        const { status, stdout } = failure as { status?: number; stdout?: string };
        return status === 1 ? new Set() : new Set(String(stdout ?? '').split('\n').filter(Boolean));
    }
}

/** The files under the four roots of `repo` a census reads, by path, with their texts; and what it cannot read: a link. */
export function tree(repo = REPO): { readonly files: Map<string, string>; readonly unread: string[] } {
    const links: string[] = [];
    const files = new Map<string, string>();
    const walked = walkRoots(repo, () => true, links);
    const local = ignored(repo, [...walked, ...links]);
    for (const file of walked.filter((path) => !local.has(path) && kindOf(path) !== 'data')) files.set(file, kindOf(file) === 'elsewhere' ? '' : readFileSync(join(repo, file), 'utf8'));
    return { files, unread: links.filter((link) => !local.has(link)).map((link) => `${link}: a link, which the census does not follow`) };
}

const parsed = new Map<string, { readonly text: string; readonly source: ts.SourceFile }>();

/** A module's syntax, parsed once for its text, whichever census reads it. */
export function sourceOf(file: string, text: string): ts.SourceFile {
    const cached = parsed.get(file);
    if (cached !== undefined && cached.text === text) return cached.source;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    parsed.set(file, { text, source });
    return source;
}

/** A string or a template of a module as a text of SQL: its node, its body, the interpolations its HOLEs stand for, and whether a `+` joins one before it. */
export type ModuleText = {
    readonly node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression;
    readonly body: string;
    readonly spans: readonly ts.TemplateSpan[];
    readonly before: string;
};

/** Each string and template of `source`, outer before inner: its interpolations holes, and a hole where a `+` joins it to more. */
export function moduleTexts(source: ts.SourceFile): ModuleText[] {
    const out: ModuleText[] = [];
    const visit = (node: ts.Node): void => {
        if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node) && !ts.isTemplateExpression(node)) { ts.forEachChild(node, visit); return; }
        const spans = ts.isTemplateExpression(node) ? node.templateSpans : [];
        const joins = ts.isBinaryExpression(node.parent) && [ts.SyntaxKind.PlusToken, ts.SyntaxKind.PlusEqualsToken].includes(node.parent.operatorToken.kind);
        const before = joins && (node.parent as ts.BinaryExpression).right === node ? HOLE : '';
        const body = before + (ts.isTemplateExpression(node) ? node.head.text + spans.map((span) => HOLE + span.literal.text).join('') : node.text)
            + (joins && (node.parent as ts.BinaryExpression).left === node ? HOLE : '');
        out.push({ node, body, spans, before });
        for (const span of spans) visit(span.expression);
    };
    visit(source);
    return out;
}

export type IndexRow = { readonly table: string; readonly mode: string; readonly file: string; readonly line: number };

export const indexRows = (repo = REPO): IndexRow[] => readFileSync(join(repo, 'index/table_access.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as IndexRow);

/** The symbols the index says declare each table (index/symbol.jsonl, at a table's place of definition), and each table's own name in camel case. */
export function tableSymbols(repo = REPO): ReadonlyMap<string, ReadonlySet<string>> {
    const at = new Map<string, string[]>();
    for (const line of readFileSync(join(repo, 'index/symbol.jsonl'), 'utf8').split('\n').filter(Boolean)) {
        const row = JSON.parse(line) as { name: string; file: string; line: number };
        at.set(`${row.file}:${row.line}`, [...(at.get(`${row.file}:${row.line}`) ?? []), row.name]);
    }
    const symbols = new Map<string, Set<string>>();
    for (const row of indexRows(repo).filter((r) => r.mode === 'define')) {
        const names = symbols.get(row.table) ?? new Set([row.table.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase())]);
        for (const name of at.get(`${row.file}:${row.line}`) ?? []) names.add(name);
        symbols.set(row.table, names);
    }
    return symbols;
}
