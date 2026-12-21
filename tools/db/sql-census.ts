// GATE 13, step 4h: the census of the statements the repositories can send, and the proof that the service's run sent each one, as the
// service's role. A list of what a run should reach would be a claim about it, so the places are read off the repositories' syntax and
// the run is measured by its V8 block coverage, checked against the syntax tree function by function. THE UNIT is the site, a call of
// a statement method of Drizzle's in a module of REPOSITORIES (suites and testing/ aside), and each of its FORMS, the branches that
// choose part of its text: Postgres checks privileges on what a statement's text names, whatever its parameters, so each is needed
// once. What it cannot see it refuses: a module that reaches the driver, a method taken as a value, a key it cannot read. A COUNT'S
// LIMITS: V8 counts blocks, so a throw caught mid-block leaves the rest counted as run; a site counts at its call while Drizzle builds
// lazily, so a statement never awaited reads as sent; forms are read in a site's chain and its constants alone, so a FOR SHARE a
// caller adds elsewhere is no form. No step swallows a repository's throw, no repository writes the other two, and a person reads each
// shape a step reaches when it is added. Why: a privilege only an unsent statement needs could be taken from the role, every gate green.

import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

/**
 * Where core's statements are built: the directory gate 2 lets the ORM and the driver into, of the schema whose role the
 * gate runs as. Gate 2 confines the imports, not the building: a module elsewhere handed a client could build one, and
 * no gate refuses it.
 */
export const REPOSITORIES = 'services/core/src/repositories';

/**
 * The methods of Drizzle's database and transaction that build a statement: a call of one is a site, whatever it is called on, so a
 * call of one on something that is not a database, a Map's delete, is a site too and has to run like one: the census fails closed.
 */
export const STATEMENT_METHODS: ReadonlySet<string> = new Set([
    'select', 'selectDistinct', 'selectDistinctOn', 'insert', 'update', 'delete', 'execute', '$count', 'refreshMaterializedView',
]);

/**
 * The method that wraps statements in BEGIN and COMMIT or ROLLBACK, counted apart: those and the isolation level name nothing a
 * privilege covers, but the wrapper holds the sites it runs, and must have run too.
 */
export const TRANSACTION_METHOD = 'transaction';

/** The driver, whose statements no method of Drizzle builds, and so no census of those methods sees. */
const DRIVER = 'postgres';

/** Drizzle's handle on the driver, which a database carries: through it, the driver without its import. */
const CLIENT = '$client';

/** Whether an access is the callee of a call, through parentheses, casts and non-null assertions. */
function isCallee(access: ts.Expression): boolean {
    let n: ts.Node = access;
    while (ts.isParenthesizedExpression(n.parent) || ts.isNonNullExpression(n.parent) || ts.isAsExpression(n.parent) || ts.isSatisfiesExpression(n.parent)) n = n.parent;
    return ts.isCallExpression(n.parent) && n.parent.expression === n;
}

/** A place in a module: its offset in UTF-16 code units, as the parser and V8 count them, and the line and column a reader looks for. */
export type Place = { readonly module: string; readonly offset: number; readonly line: number; readonly column: number };

/** A statement's site, or the transaction wrapper's: the call, what it calls, and the function it is written in. */
export type Site = Place & { readonly kind: 'statement' | 'transaction'; readonly callee: string; readonly within: string };

/** A form of a statement: a branch that chooses part of its text, or a use of the constant it is held in. */
export type Form = Place & { readonly site: Site; readonly what: string };

/** A function of a module as the syntax tree has it: where it starts and ends, its own name when it has one, and the name the census gives it. */
export type CensusFunction = { readonly start: number; readonly end: number; readonly name: string | undefined; readonly label: string };

/** What one module holds. */
export type ModuleCensus = { readonly sites: Site[]; readonly forms: Form[]; readonly refusals: string[]; readonly functions: CensusFunction[] };

/** Every site of the repositories, every form, the modules read, what the census refuses, and each module as V8 names it. */
export type Census = {
    readonly modules: string[];
    readonly sites: Site[];
    readonly forms: Form[];
    readonly refusals: string[];
    readonly urls: Readonly<Record<string, string>>;
    readonly functions: Readonly<Record<string, CensusFunction[]>>;
};

const LOGICAL = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

/** The method a call calls, when it is named: `x.select(...)`, `x?.select(...)`, `x['select'](...)`. */
function methodOf(call: ts.CallExpression): string | undefined {
    let callee: ts.Expression = call.expression;
    while (ts.isParenthesizedExpression(callee) || ts.isNonNullExpression(callee)) callee = callee.expression;
    if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
    if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) return callee.argumentExpression.text;
    return undefined;
}

/** The whole method chain a site starts: `db.select(...).from(t).where(...)`, through parentheses, casts and non-null assertions. */
function chainOf(call: ts.CallExpression): ts.Expression {
    let top: ts.Expression = call;
    for (;;) {
        const up = top.parent;
        const holds = (ts.isPropertyAccessExpression(up) || ts.isElementAccessExpression(up) || ts.isCallExpression(up)
            || ts.isParenthesizedExpression(up) || ts.isNonNullExpression(up) || ts.isAsExpression(up) || ts.isSatisfiesExpression(up))
            && up.expression === top;
        if (!holds) return top;
        top = up;
    }
}

/** The names a binding introduces, its patterns' included. */
function boundNames(name: ts.BindingName): string[] {
    if (ts.isIdentifier(name)) return [name.text];
    return name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : boundNames(e.name)));
}

/** What a name is declared as, from where it is used: a variable's declaration, or `other` for a parameter, a function, a class or an import. */
function declarationOf(use: ts.Identifier): ts.VariableDeclaration | 'other' | undefined {
    const name = use.text;
    const inList = (list: ts.VariableDeclarationList | undefined) => list?.declarations.find((d) => boundNames(d.name).includes(name));
    for (let n: ts.Node = use; n.parent !== undefined; ) {
        n = n.parent;
        if (ts.isSourceFile(n) || ts.isBlock(n) || ts.isModuleBlock(n) || ts.isCaseClause(n) || ts.isDefaultClause(n)) {
            for (const s of n.statements) {
                if (ts.isVariableStatement(s)) {
                    const found = inList(s.declarationList);
                    if (found) return found;
                } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name?.text === name) {
                    return 'other';
                } else if (ts.isImportDeclaration(s) && s.importClause) {
                    const clause = s.importClause;
                    const bindings = clause.namedBindings;
                    if (clause.name?.text === name) return 'other';
                    if (bindings && ts.isNamespaceImport(bindings) && bindings.name.text === name) return 'other';
                    if (bindings && ts.isNamedImports(bindings) && bindings.elements.some((e) => e.name.text === name)) return 'other';
                }
            }
        } else if (ts.isFunctionLike(n)) {
            if (n.parameters.some((p) => boundNames(p.name).includes(name))) return 'other';
            if ((ts.isFunctionExpression(n) || ts.isClassExpression(n)) && n.name?.text === name) return 'other';
        } else if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n)) {
            const init = n.initializer;
            if (init && ts.isVariableDeclarationList(init) && inList(init)) return 'other';
        } else if (ts.isCatchClause(n)) {
            if (n.variableDeclaration && boundNames(n.variableDeclaration.name).includes(name)) return 'other';
        }
    }
    return undefined;
}

/** Whether an identifier stands for a value it names, and not for a member's name, a key or a label. */
function isReference(id: ts.Identifier): boolean {
    const up = id.parent;
    if (ts.isPropertyAccessExpression(up) && up.name === id) return false;
    if ((ts.isPropertyAssignment(up) || ts.isMethodDeclaration(up) || ts.isPropertyDeclaration(up) || ts.isGetAccessor(up)
        || ts.isSetAccessor(up) || ts.isPropertySignature(up) || ts.isEnumMember(up)) && up.name === id) return false;
    if ((ts.isLabeledStatement(up) || ts.isBreakOrContinueStatement(up)) && up.label === id) return false;
    if (ts.isBindingElement(up) && up.propertyName === id) return false;
    if (ts.isVariableDeclaration(up) && up.name === id) return false;
    if (ts.isParameter(up) && up.name === id) return false;
    if ((ts.isFunctionDeclaration(up) || ts.isFunctionExpression(up) || ts.isClassDeclaration(up)) && up.name === id) return false;
    return true;
}

/** Visits every node of `root` but those of a type, which name no value. */
function walk(root: ts.Node, visit: (node: ts.Node) => void): void {
    const go = (node: ts.Node): void => {
        if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
        visit(node);
        ts.forEachChild(node, go);
    };
    go(root);
}

/** The branches inside `root`, each by the node a count is read at: of a conditional expression, of &&, || and ??, of an if, of a switch. */
function branchesIn(root: ts.Node): Array<{ node: ts.Node; what: string }> {
    const out: Array<{ node: ts.Node; what: string }> = [];
    walk(root, (node) => {
        if (ts.isConditionalExpression(node)) {
            out.push({ node: node.whenTrue, what: 'the branch where the condition holds' }, { node: node.whenFalse, what: 'the branch where it does not' });
        } else if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) {
            out.push({ node: node.right, what: `the right of ${node.operatorToken.getText()}` });
        } else if (ts.isIfStatement(node)) {
            out.push({ node: node.thenStatement, what: 'the branch where the condition holds' });
            if (node.elseStatement) out.push({ node: node.elseStatement, what: 'the branch where it does not' });
        } else if ((ts.isCaseClause(node) || ts.isDefaultClause(node)) && node.statements.length > 0) {
            out.push({ node: node.statements[0], what: 'a case of the switch' });
        }
    });
    return out;
}

/**
 * The name a reader looks for of the function a node is written in: `Class.method`, a function's, or a constant's that
 * holds one; a class's own function by the class's name, as V8 names it.
 */
export function functionNameOf(node: ts.Node, sf: ts.SourceFile): string {
    for (let n: ts.Node | undefined = node.parent; n !== undefined; n = n.parent) {
        if (!ts.isFunctionLike(n)) continue;
        if (ts.isConstructorDeclaration(n) && n.parent.name) return n.parent.name.text;
        let own: string | undefined;
        if ((ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isMethodDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n)) && n.name) {
            own = n.name.getText(sf);
        } else if (ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) {
            own = n.parent.name.text;
        } else if (ts.isPropertyAssignment(n.parent)) {
            own = n.parent.name.getText(sf);
        }
        if (own === undefined) continue;
        const owner = n.parent;
        if (ts.isClassLike(owner) && owner.name) return `${owner.name.text}.${own}`;
        return own;
    }
    return 'the module';
}

/** The sites, the forms, the refusals and the functions of one module's source. */
export function censusOfModule(module: string, text: string): ModuleCensus {
    const sf = ts.createSourceFile(module, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const place = (node: ts.Node): Place => {
        const offset = node.getStart(sf);
        const { line, character } = sf.getLineAndCharacterOfPosition(offset);
        return { module, offset, line: line + 1, column: character + 1 };
    };
    const sites: Site[] = [];
    const forms: Form[] = [];
    const refusals: string[] = [];
    const functions: CensusFunction[] = [];
    const formAt = new Set<number>();
    const addForm = (node: ts.Node, site: Site, what: string) => {
        const at = place(node);
        if (formAt.has(at.offset) || at.offset === site.offset) return;
        formAt.add(at.offset);
        forms.push({ ...at, site, what });
    };

    walk(sf, (node) => {
        if (ts.isFunctionLike(node) && 'body' in node && node.body !== undefined) {
            const named = (node as ts.FunctionLikeDeclaration).name;
            functions.push({
                start: node.getStart(sf), end: node.end, label: functionNameOf(node.body, sf),
                name: named && (ts.isIdentifier(named) || ts.isPrivateIdentifier(named)) ? named.text : undefined,
            });
        }
        // The driver, imported for its values -- a type of it builds nothing --, re-exported, or loaded at run time.
        const driver = ((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) || (ts.isExportDeclaration(node) && !node.isTypeOnly))
            ? node.moduleSpecifier
            : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
        if (driver !== undefined && ts.isStringLiteralLike(driver) && driver.text === DRIVER) {
            const at = place(node);
            refusals.push(`${module}:${at.line}:${at.column} imports the driver, whose statements no census of Drizzle's methods sees`);
        }
        // The driver through Drizzle's handle on it, a method of a statement taken as a value, and a call through a key
        // the census cannot read: each sends a statement no site names.
        const named = ts.isPropertyAccessExpression(node) ? node.name.text
            : ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined;
        const methodOfAStatement = (name: string) => STATEMENT_METHODS.has(name) || name === TRANSACTION_METHOD;
        if (named === CLIENT) {
            const at = place(node);
            refusals.push(`${module}:${at.line}:${at.column} reaches the driver through Drizzle's ${CLIENT}, whose statements no census of Drizzle's methods sees`);
        } else if (named !== undefined && methodOfAStatement(named) && !isCallee(node as ts.Expression)) {
            const at = place(node);
            refusals.push(`${module}:${at.line}:${at.column} takes ${named} as a value, where the census reads a statement at the call of its method`);
        }
        if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
            const key = node.propertyName ?? node.name;
            const keyText = ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : undefined;
            if (keyText !== undefined && (methodOfAStatement(keyText) || keyText === CLIENT)) {
                const at = place(node);
                refusals.push(`${module}:${at.line}:${at.column} takes ${keyText} out of its object, where the census reads a statement at the call of its method`);
            }
        }
        if (ts.isCallExpression(node)) {
            let callee: ts.Expression = node.expression;
            while (ts.isParenthesizedExpression(callee) || ts.isNonNullExpression(callee)) callee = callee.expression;
            if (ts.isElementAccessExpression(callee) && !ts.isStringLiteralLike(callee.argumentExpression)) {
                const at = place(node);
                refusals.push(`${module}:${at.line}:${at.column} calls a method through a key the census cannot read`);
            }
        }
        if (!ts.isCallExpression(node)) return;
        const method = methodOf(node);
        if (method === undefined) return;
        const kind = STATEMENT_METHODS.has(method) ? 'statement' : method === TRANSACTION_METHOD ? 'transaction' : undefined;
        if (kind === undefined) return;
        const site: Site = { ...place(node), kind, callee: node.expression.getText(sf).replace(/\s+/g, ''), within: functionNameOf(node, sf) };
        sites.push(site);
        if (kind !== 'statement') return;

        const chain = chainOf(node);
        // The constant the built statement is held in, before anything awaits it: each use of it runs it, or adds to it.
        const holder = ts.isVariableDeclaration(chain.parent) && chain.parent.initializer === chain && ts.isIdentifier(chain.parent.name)
            ? chain.parent : undefined;
        if (holder !== undefined) {
            const scope = holder.parent.parent.parent;
            walk(scope, (n) => {
                if (ts.isIdentifier(n) && n.text === (holder.name as ts.Identifier).text && isReference(n) && declarationOf(n) === holder) {
                    addForm(n, site, `a use of ${n.text}, the statement it holds`);
                }
            });
        }
        // The branches of the chain, and of the value of each constant it names, from constant to constant.
        const regions: ts.Node[] = [chain];
        const seen = new Set<ts.Node>(regions);
        for (let i = 0; i < regions.length; i++) {
            for (const branch of branchesIn(regions[i])) addForm(branch.node, site, branch.what);
            walk(regions[i], (n) => {
                if (!ts.isIdentifier(n) || !isReference(n)) return;
                const declared = declarationOf(n);
                if (declared === undefined || declared === 'other' || declared === holder || declared.initializer === undefined) return;
                if (seen.has(declared.initializer)) return;
                seen.add(declared.initializer);
                regions.push(declared.initializer);
            });
        }
    });
    forms.sort((a, b) => a.offset - b.offset);
    return { sites, forms, refusals, functions };
}

/**
 * The modules of the repositories the census reads: every TypeScript module there, at any depth -- gate 2 lets SQL into
 * the whole directory -- but a suite's and those under a directory testing/, the suites' helpers.
 */
export function repositoryModules(repo: string): string[] {
    const found: string[] = [];
    const visit = (relative: string): void => {
        let names: string[];
        try {
            names = readdirSync(join(repo, relative));
        } catch (error) {
            throw new Error(`the census cannot read ${relative}: ${error instanceof Error ? error.message : String(error)}`);
        }
        for (const name of names) {
            const path = `${relative}/${name}`;
            if (statSync(join(repo, path)).isDirectory()) {
                if (name !== 'testing') visit(path);
            } else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) {
                found.push(path);
            }
        }
    };
    visit(REPOSITORIES);
    return found.sort();
}

/** The census of `repo`'s repositories, each module read from the tree as it is. */
export function sqlCensus(repo: string): Census {
    const modules = repositoryModules(repo);
    const sites: Site[] = [];
    const forms: Form[] = [];
    const refusals: string[] = [];
    const urls: Record<string, string> = {};
    const functions: Record<string, CensusFunction[]> = {};
    for (const module of modules) {
        const file = join(repo, module);
        const own = censusOfModule(module, readFileSync(file, 'utf8'));
        sites.push(...own.sites);
        forms.push(...own.forms);
        refusals.push(...own.refusals);
        // V8 names a module by its real path, links resolved, as Node loads it.
        urls[module] = pathToFileURL(realpathSync(file)).href;
        functions[module] = own.functions;
    }
    return { modules, sites, forms, refusals, urls, functions };
}

/** One range of a function's block coverage, as V8 writes it: [startOffset, endOffset) ran `count` times. */
export type CoverageRange = { readonly startOffset: number; readonly endOffset: number; readonly count: number };

/** A function's coverage as V8 writes it, the function's own range first. */
export type FunctionCoverage = { readonly functionName: string; readonly ranges: readonly CoverageRange[]; readonly isBlockCoverage: boolean };

/** A script's coverage as V8 writes it. */
export type ScriptCoverage = { readonly url: string; readonly functions: readonly FunctionCoverage[] };

/**
 * The coverage of every module a process loaded from a file, out of the files Node writes in the directory
 * NODE_V8_COVERAGE named when the process exits: undefined when there is none, which is a run that wrote no coverage,
 * never a run in which nothing ran.
 */
export function readCoverage(dir: string): ScriptCoverage[] | undefined {
    const files = readdirSync(dir).filter((name) => /^coverage-.*\.json$/.test(name));
    if (files.length === 0) return undefined;
    const scripts: ScriptCoverage[] = [];
    for (const name of files) {
        const { result } = JSON.parse(readFileSync(join(dir, name), 'utf8')) as { result?: ScriptCoverage[] };
        for (const script of result ?? []) if (script.url.startsWith('file:')) scripts.push(script);
    }
    return scripts;
}

/**
 * How many times the block an offset is written in ran: the innermost of the script's ranges that holds it, V8 leaving
 * out a range that ran as often as the one around it. An offset no range holds ran never.
 */
export function countAt(script: ScriptCoverage, offset: number): { count: number; byBlock: boolean } {
    let best: CoverageRange | undefined;
    let byBlock = true;
    for (const fn of script.functions) {
        for (const range of fn.ranges) {
            if (range.startOffset > offset || offset >= range.endOffset) continue;
            if (best === undefined || range.endOffset - range.startOffset <= best.endOffset - best.startOffset) {
                best = range;
                byBlock = fn.isBlockCoverage;
            }
        }
    }
    return { count: best?.count ?? 0, byBlock };
}

/**
 * What V8 reports of a module's functions that its syntax tree does not hold where V8 places them: their offsets are not the source's.
 * A function is held when one of the tree's ends where V8's does -- V8 starts a function after its `export`, the tree before it --
 * under the same name, when both have one: V8 writes an accessor as `get x`, and a class's constructor under the class's name.
 */
function misaligned(script: ScriptCoverage, functions: readonly CensusFunction[]): string[] {
    const out: string[] = [];
    for (const fn of script.functions) {
        const [own] = fn.ranges;
        // The script's own range, and the initializers of a class's fields, which are no function of the source.
        if (own === undefined || (fn.functionName === '' && own.startOffset === 0) || fn.functionName.startsWith('<')) continue;
        const v8Name = fn.functionName.replace(/^[gs]et /, '');
        const held = functions.some((f) => f.end === own.endOffset && (v8Name === '' || f.name === undefined || f.name === v8Name));
        if (!held) out.push(`${fn.functionName || 'a function'} at [${own.startOffset}, ${own.endOffset})`);
    }
    return out;
}

const shown = (p: Place) => `${p.module}:${p.line}:${p.column}`;

/** A site as a failure names it. */
export function siteName(site: Site): string {
    return site.kind === 'transaction'
        ? `${shown(site)}, the transaction wrapper ${site.callee} in ${site.within}`
        : `${shown(site)}, the statement ${site.callee} in ${site.within}`;
}

/** A form as a failure names it. */
export function formName(form: Form): string {
    return `${shown(form)}, ${form.what}, a form of the statement at :${form.site.line} in ${form.site.within}`;
}

/** What the census finds of a run: the sites and forms that did not run, and what keeps it from reading the run at all. */
export type CensusReading = { readonly unrun: Array<Site | Form>; readonly faults: string[] };

/** The census held to a run's coverage: every site and form that did not run, and every module whose coverage cannot be read. */
export function readRun(census: Census, scripts: readonly ScriptCoverage[] | undefined): CensusReading {
    if (scripts === undefined) return { unrun: [], faults: ['the run wrote no coverage, so nothing says which of its statements ran'] };
    const faults: string[] = [];
    const unrun: Array<Site | Form> = [];
    for (const module of census.modules) {
        const places: Array<Site | Form> = [...census.sites.filter((s) => s.module === module), ...census.forms.filter((f) => f.module === module)];
        if (places.length === 0) continue;
        const script = scripts.find((s) => s.url === census.urls[module]);
        if (script === undefined) {
            unrun.push(...places);
            continue;
        }
        const off = misaligned(script, census.functions[module] ?? []);
        if (off.length > 0) {
            faults.push(`the coverage of ${module} does not line up with its source, so no count of it can be read: V8 places ${off.slice(0, 3).join(', ')}${off.length > 3 ? ', ...' : ''} where the source has no such function`);
            continue;
        }
        for (const p of places) {
            // V8 counts a function that never ran as a whole, and every place in it never ran. One that ran and is
            // counted as a whole would lend its count to every branch in it.
            const { count, byBlock } = countAt(script, p.offset);
            if (count === 0) unrun.push(p);
            else if (!byBlock) faults.push(`the coverage of ${shown(p)} counts its function, not its blocks, so no form of it can be read`);
        }
    }
    return { unrun, faults };
}

/** A place the run did not reach, as a failure says it. */
export function unrunName(p: Site | Form): string {
    return 'site' in p ? formName(p) : siteName(p);
}

/** How the census reads, for the report: its counts. */
export function censusSummary(census: Census): string {
    const statements = census.sites.filter((s) => s.kind === 'statement');
    const wrappers = census.sites.length - statements.length;
    const holding = new Set(statements.map((s) => s.module)).size;
    return `the ${statements.length} SQL sites of the repositories, in ${holding} of their ${census.modules.length} modules, `
        + `their ${census.forms.length} forms and ${wrappers === 1 ? 'the transaction wrapper' : `${wrappers} transaction wrappers`}`;
}
