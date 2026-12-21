// Gate 15's fourth check: no backslash in the schema's text is one JavaScript consumes. The writer, ./tools/emit-ddl, runs it too,
// before it writes anything (./emit.ts).
//
// A template literal is source, not a container: the parser reads a backslash before a dot as an escape it does not know and hands the
// tag a bare dot, so a CHECK installs a pattern in which any character passes for the escaped dot its source shows, and nothing
// after the parser can see the loss: Drizzle holds the changed text, and the DDL is its emission byte for
// byte. So the source is read, and a backslash in the schema's text is admitted only as half of an escaped pair; any other is refused at
// its file, line and column, with what JavaScript reads in its place. What is read -- the schema's every string, identifier and template,
// the other modules' templates tagged with Drizzle's sql -- and the imports this check cannot follow, refused rather than left unread,
// are escapes.test.ts's lessons, case by case; the inputs that are no module, the functions' SQL among them, are copied as they are.

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';

/** The schema's entry point, in its directory: the module the emitter imports the tables from. */
export const ENTRY = 'index.ts';

/**
 * The modules of data outside the schema's directory that the schema may import, each read as the schema's own, and each importing nothing
 * this check could not read: the masker-wire's categories, which the CHECK of a project's masking profile is written from, and its word keys'
 * form, which the CHECK of a person's word keys is.
 */
export const DATA_MODULES: readonly string[] = Object.freeze(['packages/masker-wire/src/profile.ts', 'packages/masker-wire/src/wordKeys.ts']);

/** The endings the compiler takes as modules, a declaration file aside: it holds no text. */
const MODULE = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;

/** A suite, as ./tools/run-tests finds them. */
const SUITE = /\.test\.ts$/;

/**
 * What the schema may import by a specifier that is no path: Drizzle's two entry points, whose text is the library's and no schema's. Any
 * other is refused, since this check cannot follow it to a module it reads: another package, a module of the runtime, a subpath import
 * (#...), which package.json maps onto any file, or a URL (data:...), whose text is the specifier.
 */
export const PACKAGES: ReadonlySet<string> = new Set(['drizzle-orm', 'drizzle-orm/pg-core']);

/**
 * Whether Node loads a module as CommonJS, as the compiler tells it, by the module's ending or by the
 * nearest package.json: such a module loads another through module.require, or a require of any name.
 */
function commonJs(repo: string, file: string): boolean {
    return ts.getImpliedNodeFormatForFile(join(repo, file), undefined, ts.sys, COMPILER) === ts.ModuleKind.CommonJS;
}

/** The runtime's one loader that needs no import, process.getBuiltinModule, by the name every spelling of it holds. */
const LOADER = 'getBuiltinModule';

/** Where Drizzle declares sql, in whichever of its builds the compiler resolves. */
const DRIZZLE_SQL = /[\\/]drizzle-orm[\\/]sql[\\/]sql\.d\.[cm]?ts$/;

/** What the compiler resolves a tag with: the module settings of the repository's tsconfig.json. */
const COMPILER: ts.CompilerOptions = {
    allowJs: true, allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, types: [],
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2023,
};

/** A backslash JavaScript consumes: where it stands in a literal's text, the escape as written, and what is read in its place. */
export type Consumed = { at: number; written: string; read: string };

const HEX = /^[0-9a-fA-F]+$/;
const NAMES: Readonly<Record<number, string>> = {
    0: 'NUL', 8: 'a backspace', 9: 'a tab', 10: 'a line feed', 11: 'a vertical tab', 12: 'a form feed', 13: 'a carriage return',
};
const SINGLE: Readonly<Record<string, number>> = { b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 };
const LINE_BREAK = /[\n\r\u2028\u2029]/;
const NOTHING = 'nothing, the line break included';
const UNREADABLE = 'no text at all (an escape it cannot read leaves a tagged template undefined)';

/** A character as a message shows it: printable ASCII quoted, anything else by its code point. */
function shown(code: number): string {
    if (code >= 0x20 && code < 0x7f) return JSON.stringify(String.fromCharCode(code));
    const point = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
    return NAMES[code] ? `${point} (${NAMES[code]})` : point;
}

/** The escape that starts with the backslash at `at`: how long it is and what JavaScript reads in its place. */
function readAt(text: string, at: number): { length: number; read: string } {
    const next = text[at + 1] ?? '';
    if (next === '\r' && text[at + 2] === '\n') return { length: 3, read: NOTHING };
    if (LINE_BREAK.test(next)) return { length: 2, read: NOTHING };
    if (SINGLE[next] !== undefined) return { length: 2, read: shown(SINGLE[next]) };
    if (next === '0' && !/[0-9]/.test(text[at + 2] ?? '')) return { length: 2, read: shown(0) };
    if (/[0-9]/.test(next)) return { length: 2, read: UNREADABLE };
    if (next === 'x') {
        const hex = text.slice(at + 2, at + 4);
        return hex.length === 2 && HEX.test(hex) ? { length: 4, read: shown(parseInt(hex, 16)) } : { length: 2, read: UNREADABLE };
    }
    if (next === 'u' && text[at + 2] === '{') {
        const close = text.indexOf('}', at + 3);
        const code = close === -1 || !HEX.test(text.slice(at + 3, close)) ? Number.NaN : parseInt(text.slice(at + 3, close), 16);
        return code <= 0x10ffff ? { length: close - at + 1, read: shown(code) } : { length: 2, read: UNREADABLE };
    }
    if (next === 'u') {
        const hex = text.slice(at + 2, at + 6);
        return hex.length === 4 && HEX.test(hex) ? { length: 6, read: shown(parseInt(hex, 16)) } : { length: 2, read: UNREADABLE };
    }
    const code = text.codePointAt(at + 1) ?? 0;
    return { length: 1 + String.fromCodePoint(code).length, read: shown(code) };
}

/**
 * Every backslash of a literal's text, as written between its delimiters, that is not half of an
 * escaped pair, with what JavaScript reads in its place. Read left to right, so `\\\.` is a pair and
 * then `\.`.
 */
export function consumed(text: string): Consumed[] {
    const out: Consumed[] = [];
    let at = text.indexOf('\\');
    while (at !== -1) {
        if (text[at + 1] === '\\') {
            at = text.indexOf('\\', at + 2);
            continue;
        }
        const { length, read } = readAt(text, at);
        out.push({ at, written: text.slice(at, at + length), read });
        at = text.indexOf('\\', at + length);
    }
    return out;
}

/** Every module under the directory, its suites aside, by its path from the repository, sorted. */
export function modulesUnder(repo: string, dir: string): string[] {
    const walk = (at: string): string[] => readdirSync(join(repo, at), { withFileTypes: true })
        .flatMap((entry) => (entry.isDirectory() ? walk(`${at}/${entry.name}`) : [`${at}/${entry.name}`]));
    return walk(dir).filter((file) => MODULE.test(file) && !DECLARATION.test(file) && !SUITE.test(file)).sort();
}

/** An import of a module, by what it names, or by the node of an expression that names it; or a reach for the runtime's loader. */
type Import = { specifier: string | undefined; node: ts.Node; loader?: true };

/**
 * What a module imports when it runs: imports and exports from another module, import() and require()
 * calls, and getBuiltinModule, named as an identifier or a string.
 */
function importsOf(source: ts.SourceFile): Import[] {
    const found: Import[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
            found.push({ specifier: node.moduleSpecifier.text, node: node.moduleSpecifier });
        } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            found.push({ specifier: node.moduleSpecifier.text, node: node.moduleSpecifier });
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
            const named = node.moduleReference.expression;
            found.push({ specifier: ts.isStringLiteral(named) ? named.text : undefined, node: named });
        } else if (ts.isCallExpression(node)
            && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
            const named = node.arguments[0];
            found.push({ specifier: named !== undefined && ts.isStringLiteralLike(named) ? named.text : undefined, node: named ?? node });
        } else if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === LOADER) {
            found.push({ specifier: undefined, node, loader: true });
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** The path from the repository of the file an import names, or undefined when it is no path: a package, a module of the runtime, a subpath import, a URL. */
function pathOf(file: string, specifier: string): string | undefined {
    if (specifier.startsWith('./') || specifier.startsWith('../')) return posix.normalize(posix.join(posix.dirname(file), specifier));
    return specifier.startsWith('/') || specifier.startsWith('file:') ? specifier : undefined;
}

type Literal = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail;

/** A literal's text as written: where it starts in its file, and the text between its delimiters. */
function writtenText(node: Literal, source: ts.SourceFile): { start: number; text: string } {
    const start = node.getStart(source) + 1;
    const close = ts.isTemplateHead(node) || ts.isTemplateMiddle(node) ? 2 : 1;
    return { start, text: source.text.slice(start, node.end - close) };
}

/** The literal parts of a template, around its substitutions. */
function partsOf(template: ts.TemplateLiteral): Literal[] {
    return ts.isNoSubstitutionTemplateLiteral(template) ? [template] : [template.head, ...template.templateSpans.map((span) => span.literal)];
}

/** A template's tag, if it has one. */
function tagOf(template: ts.TemplateLiteral): ts.LeftHandSideExpression | undefined {
    const parent = template.parent;
    return ts.isTaggedTemplateExpression(parent) && parent.template === template ? parent.tag : undefined;
}

/** String.raw, whose template hands its text over as written. */
function isRaw(tag: ts.Expression): boolean {
    return ts.isPropertyAccessExpression(tag) && ts.isIdentifier(tag.expression) && tag.expression.text === 'String' && tag.name.text === 'raw';
}

/** Whether a module holds a template with a tag other than String.raw, the one kind the compiler is asked about. */
function holdsTag(source: ts.SourceFile): boolean {
    const visit = (node: ts.Node): boolean => (ts.isTaggedTemplateExpression(node) && !isRaw(node.tag)) || (ts.forEachChild(node, visit) ?? false);
    return visit(source);
}

/** What the check read of the schema's directory, for the gate's line when it is clean. */
export type Reading = { modules: number; schema: number; strings: number; templates: number };

/**
 * What gate 15 refuses of the schema's text, one line each, and what it read. `dir` is the schema's
 * directory, as a path from `repo`. A regular expression literal is not read: JavaScript keeps its
 * backslashes.
 */
export function escapeFailures(repo: string, dir: string): { failures: string[]; reading: Reading } {
    const failures: string[] = [];
    const modules = [...modulesUnder(repo, dir), ...DATA_MODULES.filter((file) => existsSync(join(repo, file)))];
    const sources = new Map(modules.map((file) => [file, ts.createSourceFile(join(repo, file), readFileSync(join(repo, file), 'utf8'), ts.ScriptTarget.Latest, true)]));
    const where = (file: string, position: number): string => {
        const { line, character } = sources.get(file)!.getLineAndCharacterOfPosition(position);
        return `${file}:${line + 1}:${character + 1}`;
    };

    // The schema: the entry point and what it reaches, refusing an import this check cannot follow.
    const schema = new Set<string>();
    const entry = `${dir}/${ENTRY}`;
    if (!sources.has(entry)) failures.push(`${entry}: no such module, so this check cannot tell which modules are the schema`);
    const queue = sources.has(entry) ? [entry] : [];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
        if (schema.has(file)) continue;
        schema.add(file);
        if (lstatSync(join(repo, file)).isSymbolicLink()) {
            failures.push(`${file}: a module of the schema that is a symbolic link, whose imports Node resolves from the file it points to `
                + 'and not from the link, so this check cannot follow them to their text');
            continue;
        }
        if (commonJs(repo, file)) {
            failures.push(`${file}: a CommonJS module of the schema, which can load another through module.require or a require of any name, `
                + 'neither of which this check can follow to its text');
        }
        for (const { specifier, node, loader } of importsOf(sources.get(file)!)) {
            const at = where(file, node.getStart(sources.get(file)));
            const path = specifier === undefined ? undefined : pathOf(file, specifier);
            if (loader) {
                failures.push(`${at}: the schema reaches ${LOADER}, which hands it any module of the runtime, createRequire among them, `
                    + 'through no import this check can follow');
            } else if (specifier === undefined) {
                failures.push(`${at}: the schema imports a module named by an expression, which this check cannot follow to its text`);
            } else if (path === undefined && !PACKAGES.has(specifier)) {
                failures.push(`${at}: the schema imports ${specifier}, no path to a module of ${dir}/ and no package of Drizzle's `
                    + `(${[...PACKAGES].join(', ')}), so this check cannot follow it and its text would reach the DDL unread`);
            } else if (path !== undefined && !sources.has(path)) {
                failures.push(`${at}: the schema imports ${specifier}, no module of ${dir}/ this check reads, so its text would reach the DDL unread`);
            } else if (path !== undefined) {
                queue.push(path);
            }
        }
    }

    // Outside the schema, only a template tagged with Drizzle's sql is read, and the compiler resolves the tag. It
    // is asked about the modules that hold a tag and no other, and reads them from its own parse.
    const asked = modules.filter((file) => !schema.has(file) && holdsTag(sources.get(file)!));
    const program = asked.length ? ts.createProgram(asked.map((file) => join(repo, file)), COMPILER) : undefined;
    const checker = program?.getTypeChecker();
    const resolvable = new Set<string>();
    for (const file of asked) {
        const own = program!.getSourceFile(join(repo, file));
        if (own) {
            sources.set(file, own);
            resolvable.add(file);
        } else {
            failures.push(`${file}: the compiler did not load it, so this check cannot resolve the tags of its templates`);
        }
    }

    const reading: Reading = { modules: modules.length, schema: schema.size, strings: 0, templates: 0 };
    for (const file of modules) {
        const source = sources.get(file)!;
        const inSchema = schema.has(file);
        const read = (node: Literal, what: string): void => {
            const { start, text } = writtenText(node, source);
            for (const c of consumed(text)) {
                const escape = LINE_BREAK.test(c.written) ? '\\ before a line break' : c.written;
                failures.push(`${where(file, start + c.at)}: ${escape} in ${what}: JavaScript reads it as ${c.read}, and the backslash `
                    + 'never reaches Drizzle. A backslash the text holds is written \\\\; a character, as itself.');
            }
        };
        const visit = (node: ts.Node): void => {
            if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
            if (ts.isStringLiteral(node) && inSchema) {
                reading.strings++;
                read(node, 'a string');
            } else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
                const tag = tagOf(node);
                const what = tag ? `a template tagged ${tag.getText(source)}` : 'a template';
                // Read: in the schema, every template but String.raw's; elsewhere, one whose tag is Drizzle's sql.
                const held = tag !== undefined && isRaw(tag) ? false
                    : inSchema ? true
                    : tag === undefined || !resolvable.has(file) ? false
                    : sqlTag(checker!, tag);
                if (held === 'unresolved') {
                    failures.push(`${where(file, tag!.getStart(source))}: ${what}, whose tag the compiler resolves to nothing, `
                        + 'so this check cannot tell whether Drizzle\'s sql reads it');
                } else if (held) {
                    reading.templates++;
                    for (const part of partsOf(node)) read(part, what);
                }
            } else if ((ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && inSchema) {
                const start = node.getStart(source);
                for (const c of consumed(source.text.slice(start, node.end))) {
                    failures.push(`${where(file, start + c.at)}: ${c.written} in an identifier: JavaScript reads it as ${c.read}, and the `
                        + 'backslash never reaches Drizzle. An identifier is written as itself.');
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return { failures, reading };
}

/** Whether the compiler resolves a tag to Drizzle's sql, to another declaration, or to none. */
function sqlTag(checker: ts.TypeChecker, tag: ts.Expression): boolean | 'unresolved' {
    const symbol = checker.getTypeAtLocation(tag).getSymbol();
    if (symbol === undefined) return 'unresolved';
    return (symbol.declarations ?? []).some((declaration) => DRIZZLE_SQL.test(declaration.getSourceFile().fileName));
}
