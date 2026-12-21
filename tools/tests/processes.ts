// A test does not start a process outside the run's process group, and this refuses one: tools/tests/run.ts ends a run it stops by
// killing its group, and a process a test starts in a group or a session of its own outlives the stop, and the run. Every test file
// is read, with each module of the repository it reaches by a literal import, export, import() or require(), resolved as Node takes a
// relative specifier, its query or fragment dropped, then as the index does (tools/indexer/modules.ts); never a bare specifier, a
// directory the index does not walk, a link, nor a file it cannot read. Each site is refused at its module, line and column, with the
// first test file in sorted order that reaches it: a member named detached, of an object literal or assigned, unless the literal
// false; a call or a property named by a word processes.jsonl marks "name"; a word of processes.jsonl, whole, in a string or a template
// but an import's relative path. The source is parsed: a comment is never read. ONE EXCEPTION (EXCEPTIONS): the runner's own spawn of
// node --test. THE SCOPE: a convention, which a computed or spread key, a command held in a variable or a file, a specifier built at
// run time, a script started by its path or a daemonizing binary pass; and it refuses what it reads whatever it means.

import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { EXCLUDED_SEGMENTS } from '../indexer/config.ts';

/** The options member that has Node start a child in a session and a process group of its own. */
export const DETACHED = 'detached';

/** A word read in a string, how it starts a process outside the group, and whether a call or property by its name is refused too. */
export type Word = { readonly word: string; readonly name?: true; readonly why: string };

/** The words, as processes.jsonl lists them. */
export const WORDS: readonly Word[] = readFileSync(join(import.meta.dirname, 'processes.jsonl'), 'utf8').split('\n')
    .map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('//'))
    .map((line) => JSON.parse(line) as Word);

/** Sites of one form a module may hold: the first `count` of them, in the order of its text. */
export type Exception = {
    readonly file: string; readonly site: string; readonly form: string; readonly count: number; readonly reason: string;
};

/** The sites allowed: the runner's own. */
export const EXCEPTIONS: readonly Exception[] = [{
    file: 'tools/tests/run.ts',
    site: 'the spawn of node --test in runFiles',
    form: DETACHED,
    count: 1,
    reason: 'the runner starts the run in a process group of its own, which is the group a stop of the run kills',
}];

const SPOKEN = new Map(WORDS.map((w) => [w.word, w]));
const NAMED = new Map(WORDS.filter((w) => w.name).map((w) => [w.word, w]));
/** Every word, whole, longest first; a space in one stands for any run of white space. */
const ALTERNATIVES = [...SPOKEN.keys()].sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));
const WORD = new RegExp(`(?<!\\w)(?:${ALTERNATIVES.join('|')})(?!\\w)`);

/** As resolveSpecifier probes a relative specifier, `.js` stripped first. */
const PROBES = ['', '.ts', '.tsx', '.mts', '.cts', '/index.ts', '/index.tsx', '.js'];
const SCRIPT_KINDS: Readonly<Record<string, ts.ScriptKind>> = {
    '.ts': ts.ScriptKind.TS, '.mts': ts.ScriptKind.TS, '.cts': ts.ScriptKind.TS,
    '.js': ts.ScriptKind.JS, '.mjs': ts.ScriptKind.JS, '.cjs': ts.ScriptKind.JS,
};

type Site = { readonly at: number; readonly form: string; readonly what: string; readonly why: string };
type Module = { readonly source: ts.SourceFile; readonly sites: Site[]; readonly imports: string[] };

/** A module's sites and the specifiers it imports by a literal; null for a file that is no module this reads. */
function read(repo: string, file: string): Module | null {
    const kind = SCRIPT_KINDS[/\.[cm]?[jt]s$/.exec(file)?.[0] ?? ''];
    if (kind === undefined) return null;
    let text: string;
    try {
        text = readFileSync(join(repo, file), 'utf8');
    } catch {
        return null;
    }
    const source = ts.createSourceFile(file, text,
        { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }, false, kind);
    const sites: Site[] = [];
    const imports: string[] = [];
    // An import's path names a module, not a command: its words are not read.
    const paths = new Set<ts.Node>();
    const imported = (specifier: ts.Node | undefined): void => {
        if (specifier !== undefined && ts.isStringLiteralLike(specifier)) {
            imports.push(specifier.text);
            if (specifier.text.startsWith('.')) paths.add(specifier);
        }
    };
    const named = (name: ts.Node, word: Word): void => {
        sites.push({ at: name.getStart(source), form: word.word, what: `a call or property named ${word.word}`, why: word.why });
    };
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
            imported(node.moduleSpecifier);
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
            imported(node.moduleReference.expression);
        } else if (ts.isCallExpression(node)) {
            const callee = node.expression;
            const loads = callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require');
            if (loads) imported(node.arguments[0]);
            else if (ts.isIdentifier(callee) && NAMED.has(callee.text)) named(callee, NAMED.get(callee.text)!);
        } else if (ts.isPropertyAccessExpression(node) && NAMED.has(node.name.text)) {
            named(node.name, NAMED.get(node.name.text)!);
        } else if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
            && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment && node.right.kind !== ts.SyntaxKind.FalseKeyword) {
            let target: ts.Expression = node.left;
            while (ts.isParenthesizedExpression(target) || ts.isNonNullExpression(target)) target = target.expression;
            const member = ts.isPropertyAccessExpression(target) ? target.name
                : ts.isElementAccessExpression(target) && ts.isStringLiteralLike(target.argumentExpression) ? target.argumentExpression : undefined;
            if (member !== undefined && (ts.isIdentifier(member) || ts.isStringLiteralLike(member)) && member.text === DETACHED) {
                sites.push({
                    at: member.getStart(source), form: DETACHED, what: `a member ${DETACHED} of an object, not the literal false`,
                    why: 'Node starts a child with it in a session and a process group of its own',
                });
            }
        } else if (ts.isObjectLiteralExpression(node)) {
            for (const member of node.properties) {
                if (ts.isSpreadAssignment(member) || !(ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))) continue;
                if (member.name.text !== DETACHED) continue;
                if (ts.isPropertyAssignment(member) && member.initializer.kind === ts.SyntaxKind.FalseKeyword) continue;
                sites.push({
                    at: member.name.getStart(source), form: DETACHED, what: `a member ${DETACHED} of an object, not the literal false`,
                    why: 'Node starts a child with it in a session and a process group of its own',
                });
            }
        } else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)
            || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && !paths.has(node)) {
            const spoken = WORD.exec(node.text)?.[0].replace(/\s+/g, ' ');
            if (spoken !== undefined) {
                const word = SPOKEN.get(spoken)!;
                const where = ts.isStringLiteral(node) ? 'a string' : 'a template';
                sites.push({ at: node.getStart(source), form: word.word, what: `${word.word} in ${where}`, why: word.why });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return { source, sites: sites.sort((a, b) => a.at - b.at), imports };
}

/**
 * Every site, in the test files given (repo-relative, as tools/tests/files.ts lists them) and the modules of the
 * repository they reach, that starts a process outside the run's group, as one sentence each, by module and then by
 * position; empty when there is none. `exceptions` are the sites allowed, EXCEPTIONS unless a test gives others.
 */
export function outsideTheGroup(repo: string, files: readonly string[], exceptions: readonly Exception[] = EXCEPTIONS): string[] {
    const root = realpathSync(repo);
    const isModule = (rel: string): boolean => {
        if (rel === '..' || rel.startsWith('../') || rel.startsWith('/')) return false;
        if (rel.split('/').some((segment) => EXCLUDED_SEGMENTS.includes(segment))) return false;
        const abs = join(root, rel);
        try {
            return statSync(abs).isFile() && realpathSync(abs) === abs;
        } catch {
            // Not there, or not to be reached: Node cannot load it either.
            return false;
        }
    };
    const resolved = new Map<string, string | null>();
    const resolve = (file: string, specifier: string): string | null => {
        const written = specifier.replace(/[?#].*$/s, '');
        if (!written.startsWith('.')) return null;
        const exact = posix.normalize(posix.join(posix.dirname(file), written));
        if (!resolved.has(exact)) {
            const base = exact.replace(/\.js$/, '');
            resolved.set(exact, [exact, ...PROBES.map((ext) => base + ext)].find(isModule) ?? null);
        }
        return resolved.get(exact)!;
    };

    // Each module once, with the first test file that reaches it: test files in sorted order, and a module reached
    // from one is reached with everything it reaches.
    const modules = new Map<string, Module | null>();
    const reachedFrom = new Map<string, string>();
    for (const test of [...files].sort()) {
        const pending = [test];
        for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
            if (reachedFrom.has(file)) continue;
            reachedFrom.set(file, test);
            const module = read(root, file);
            modules.set(file, module);
            for (const specifier of module?.imports ?? []) {
                const target = resolve(file, specifier);
                if (target !== null) pending.push(target);
            }
        }
    }

    const problems: string[] = [];
    for (const file of [...modules.keys()].sort()) {
        const module = modules.get(file);
        if (!module) continue;
        const seen = new Map<Exception, number>();
        for (const site of module.sites) {
            const exception = exceptions.find((e) => e.file === file && e.form === site.form);
            let beyond = '';
            if (exception !== undefined) {
                seen.set(exception, (seen.get(exception) ?? 0) + 1);
                if (seen.get(exception)! <= exception.count) continue;
                beyond = ` (${file} may hold ${exception.count}, ${exception.site}: ${exception.reason}; this is one more)`;
            }
            const { line, character } = module.source.getLineAndCharacterOfPosition(site.at);
            problems.push(`${file}:${line + 1}:${character + 1}: ${site.what}, reached from ${reachedFrom.get(file)}: ${site.why}${beyond}`);
        }
    }
    return problems;
}
