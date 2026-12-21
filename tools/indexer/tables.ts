// table_access: which module touches which table, and how. `define` is a `<schema>.table("name", …)` declaration; `write` and `read`, a table that is
// the argument of a Drizzle insert, update or delete, or of from or a join; `unknown`, a table a module outside a schema directory reaches in any other
// form, which the invariant access-mode-is-resolved holds at zero, so that a query form this file does not know turns CI red. A table is what the type
// checker resolves an identifier to, never its spelling. tables.test.ts holds each form read, and each form this file CANNOT SEE, which gives no row:
// a table named by SQL text alone, by a type outside what an execute is handed, or by Drizzle's relational queries; a column in a template of a
// classified statement, or outside both any template and what an execute is handed, one called by a computed name among them, beside a form or a type
// that accounts for its table; a schema module loaded by import() or require(), or by a package's name; a re-export with no import of its own; a table
// declared outside a schema directory, or as an anonymous default export; and, off an import the checker cannot resolve, a name that is no table's,
// once it leaves the expression.

import { Node, SyntaxKind, VariableDeclarationKind } from 'ts-morph';
import type { CallExpression, SourceFile, Symbol as MorphSymbol, ts } from 'ts-morph';
import type { Row } from './emit.ts';

const SCHEMA_DIR_RE = /(^|\/)src\/schema\//;

export function isSchemaModule(rel: string): boolean {
    return SCHEMA_DIR_RE.test(rel);
}

/**
 * Drizzle declares a table two ways, and both are matched: core.table("audit_logs", …), on the pgSchema object of a service that owns a
 * Postgres schema, and pgTable("audit_logs", …), the unqualified form, whose table would land in `public`: matched so that the index shows it.
 */
export function defineRows(rel: string, sf: SourceFile): Row[] {
    const rows: Row[] = [];
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        const callee = call.getExpression();
        const name = Node.isPropertyAccessExpression(callee)
            ? callee.getName()
            : (Node.isIdentifier(callee) ? callee.getText() : '');
        if (name !== 'table' && name !== 'pgTable') continue;
        const arg = call.getArguments()[0];
        if (!arg || !Node.isStringLiteral(arg)) continue;
        rows.push({
            table: arg.getLiteralValue(),
            module: rel,
            mode: 'define',
            file: rel,
            line: call.getStartLineNumber(),
        });
    }
    return rows;
}

/** Drizzle builder methods whose argument is the table a statement WRITES. */
const WRITE_METHODS = new Set(['insert', 'update', 'delete']);
/** Drizzle builder methods whose argument is a table a statement READS. */
const READ_METHODS = new Set(['from', 'innerJoin', 'leftJoin', 'rightJoin', 'fullJoin', 'crossJoin']);

/** The method a call invokes -- `insert` for `db.insert(t)` -- or '' for a plain call. */
function methodName(call: CallExpression): string {
    const callee = call.getExpression();
    return Node.isPropertyAccessExpression(callee) ? callee.getName() : '';
}

/**
 * A function's body runs statements of its own when it is called, and is no part of the
 * expression it is written in. Function expressions are named apart because ts-morph's
 * function-like test leaves them out.
 */
function isFunction(node: Node): boolean {
    return Node.isFunctionLikeDeclaration(node) || Node.isFunctionExpression(node);
}

/** Whether `node` sits in one of `roots`, short of a function. */
function within(node: Node, roots: ReadonlyMap<Node, unknown>): boolean {
    for (let n: Node | undefined = node; n && !isFunction(n); n = n.getParent()) {
        if (roots.has(n)) return true;
    }
    return false;
}

/** The outermost template, tagged or not, that `node` sits in, short of a function. */
function templateOf(node: Node): Node | undefined {
    let template: Node | undefined;
    for (let n = node.getParent(); n && !isFunction(n); n = n.getParent()) {
        if (Node.isTaggedTemplateExpression(n) || Node.isTemplateExpression(n)) template = n;
    }
    return template;
}

/** The last call of the method chain `call` is a link of: `db.select(…).from(t).where(…)` whole. */
function chainTop(call: Node): Node {
    for (;;) {
        const access = call.getParent();
        const next = access?.getParent();
        if (!Node.isPropertyAccessExpression(access) || !Node.isCallExpression(next) || next.getExpression() !== access) return call;
        call = next;
    }
}

/** `e` without the parentheses, casts and non-null assertions around it. */
function unwrap(e: Node): Node {
    while (Node.isParenthesizedExpression(e) || Node.isAsExpression(e) || Node.isSatisfiesExpression(e)
        || Node.isTypeAssertion(e) || Node.isNonNullExpression(e)) e = e.getExpression();
    return e;
}

/** The value of a literal key, quoted or backquoted: `execute` for `'execute'`; undefined for any other node. */
function literal(key: Node | undefined): string | undefined {
    return Node.isStringLiteral(key) || Node.isNoSubstitutionTemplateLiteral(key) ? key.getLiteralValue() : undefined;
}

/** The key and the receiver of a member read, `x.execute` or `x['execute']`; a computed key reads as undefined. */
function member(e: Node): { key: string | undefined; receiver: Node } | undefined {
    if (Node.isPropertyAccessExpression(e)) return { key: e.getName(), receiver: e.getExpression() };
    if (Node.isElementAccessExpression(e)) return { key: literal(e.getArgumentExpression()), receiver: e.getExpression() };
    return undefined;
}

/**
 * Whether a call's callee is an `execute`: `x.execute`, `x['execute']`, a `call`, `apply` or `bind` of one, a bound one called
 * (`x.execute.bind(x)(…)`), or a name bound to one -- named `execute`, or declared by a destructuring (`const { execute: run } = tx`), a
 * variable, a parameter's default or an import. A computed name (`x[name]`) is not read, whatever the variable holding it is called.
 */
function isExecute(callee: Node, seen = new Set<Node>()): boolean {
    const e = unwrap(callee);
    const read = member(e);
    if (read) {
        return read.key === 'execute'
            || ((read.key === 'call' || read.key === 'apply' || read.key === 'bind') && isExecute(read.receiver, seen));
    }
    if (Node.isCallExpression(e)) {
        const bound = member(unwrap(e.getExpression()));
        return bound?.key === 'bind' && isExecute(bound.receiver, seen);
    }
    if (!Node.isIdentifier(e)) return false;
    if (e.getText() === 'execute') return true;
    return (e.getSymbol()?.getDeclarations() ?? []).some((d) => {
        if (seen.has(d)) return false;
        seen.add(d);
        if (Node.isBindingElement(d)) {
            const key = d.getPropertyNameNode() ?? d.getNameNode();
            return (Node.isIdentifier(key) ? key.getText() : literal(key)) === 'execute';
        }
        if (Node.isImportSpecifier(d)) return d.getName() === 'execute';
        const init = Node.isVariableDeclaration(d) || Node.isParameterDeclaration(d) ? d.getInitializer() : undefined;
        return init !== undefined && isExecute(init, seen);
    });
}

/** `memories` in `schema.memories`, an expression or a qualified name in a type, when `node` is `schema`. */
function memberName(node: Node): Node | undefined {
    const parent = node.getParent();
    if (Node.isPropertyAccessExpression(parent) && parent.getExpression() === node) return parent.getNameNode();
    if (Node.isQualifiedName(parent) && parent.getLeft() === node) return parent.getRight();
    return undefined;
}

/** The name read off `node` -- `memories` in `schema.memories` or `schema['memories']` -- if any. */
function nameRead(node: Node): string | undefined {
    const member = memberName(node);
    if (member) return member.getText();
    const parent = node.getParent();
    const key = Node.isElementAccessExpression(parent) && parent.getExpression() === node ? parent.getArgumentExpression() : undefined;
    return Node.isStringLiteral(key) ? key.getLiteralValue() : undefined;
}

/**
 * Whether `node` sits in a type. ts-morph counts every `ExpressionWithTypeArguments` as one,
 * but two of them apply type arguments to a value: what a class extends, and an
 * instantiation expression. What a class implements and what an interface extends are types.
 */
function inType(node: Node): boolean {
    for (let n: Node = node, p = n.getParent(); p; n = p, p = p.getParent()) {
        if (Node.isExpressionWithTypeArguments(p) && p.getExpression() === n) {
            const clause = p.getParent();
            return Node.isHeritageClause(clause)
                && (clause.getToken() === SyntaxKind.ImplementsKeyword || Node.isInterfaceDeclaration(clause.getParent()));
        }
        if (Node.isTypeNode(p)) return true;
    }
    return false;
}

/**
 * The symbol an identifier stands for as a VALUE. In a shorthand property (`{ memories }`) and
 * an export specifier, the checker answers with the property or the export instead.
 */
function valueSymbol(id: Node): MorphSymbol | undefined {
    const parent = id.getParent();
    if (Node.isShorthandPropertyAssignment(parent) && parent.getNameNode() === id) return parent.getValueSymbol();
    if (Node.isExportSpecifier(parent)) return parent.getLocalTargetSymbol();
    return id.getSymbol();
}

/**
 * What one reference to a table implies by where it stands: a mode, or `column` / `type` for
 * the two positions that are not an access of their own. A template no statement accounts
 * for, or what an `execute` is handed, overrides it with `unknown`.
 */
function referenceMode(ref: Node): 'read' | 'write' | 'unknown' | 'column' | 'type' {
    // `typeof memories` and other type positions are not an access.
    if (inType(ref)) return 'type';
    const parent = ref.getParent();
    if (!parent) return 'unknown';
    // `memories.ownerId`: a column of the table, counted with the statement that names it.
    if (Node.isPropertyAccessExpression(parent) && parent.getExpression() === ref) return 'column';
    if (Node.isCallExpression(parent) && parent.getArguments().includes(ref as never)) {
        const method = methodName(parent);
        if (WRITE_METHODS.has(method)) return 'write';
        if (READ_METHODS.has(method)) return 'read';
    }
    return 'unknown';
}

/**
 * An import that reaches tables: a table, imported by name or as a default, or a namespace -- imported as one, by name or as a default --
 * of a module exporting any; or any import from a relative path the checker cannot resolve, read by name. `reached` holds the tables a
 * reference went to through it, `accounted` those a reference gave a row or used as a type; reached and not accounted is `unknown` at the import.
 */
type Binding = {
    tables: string[];
    line: number;
    namespace: boolean;
    unresolved: boolean;
    used: boolean;
    reached: Set<string>;
    accounted: Set<string>;
};

/**
 * A module outside a schema directory that imports a table: one row per statement that reads or writes it, at that statement's line, and
 * one `unknown` row per reference in a form not recognised, or at the import when none that accounts for it reaches it. `defined` maps a
 * table symbol's name to its table name, from the schema modules, whose Project `sf` must share: a table is the declaration a reference resolves to.
 */
export function accessRows(rel: string, sf: SourceFile, defined: Map<string, string>): Row[] {
    if (isSchemaModule(rel)) return [];
    const rows: Row[] = [];
    const unknown = (table: string, line: number) => rows.push({ table, module: rel, mode: 'unknown', file: rel, line });

    // A declaration is a table's when one of this repository's schema modules holds it. The
    // path is tested below the repository root, and never under node_modules, so neither where
    // the checkout lives nor a package with a src/schema/ of its own decides it.
    const root = sf.getFilePath().slice(0, -rel.length);
    const tableOf = (symbol: MorphSymbol | undefined): string | undefined => {
        const target = symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
        for (const d of target?.getDeclarations() ?? []) {
            const path = d.getSourceFile().getFilePath();
            const below = path.slice(root.length);
            if (Node.isVariableDeclaration(d) && path.startsWith(root) && !below.split('/').includes('node_modules')
                && isSchemaModule(below)) return defined.get(d.getName());
        }
        return undefined;
    };
    // Every table a module exports, through `export *`, re-exports and the namespaces it
    // re-exports in turn; undefined when `symbol` is not a module.
    const checker = sf.getProject().getTypeChecker();
    const moduleTables = (symbol: MorphSymbol | undefined, seen = new Set<ts.Symbol>()): string[] | undefined => {
        const module = symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
        if (!module?.getDeclarations().some((d) => Node.isSourceFile(d))) return undefined;
        if (seen.has(module.compilerSymbol)) return [];
        seen.add(module.compilerSymbol);
        return [...new Set(checker.getExportsOfModule(module).flatMap((e) => {
            const table = tableOf(e);
            return table ? [table] : moduleTables(e, seen) ?? [];
        }))];
    };

    const bindings = new Map<ts.Symbol, Binding>();
    const names = new Set<string>();
    for (const decl of sf.getImportDeclarations()) {
        if (decl.isTypeOnly()) continue;
        const relative = decl.getModuleSpecifierValue().startsWith('.');
        const imports = decl.getNamedImports().filter((spec) => !spec.isTypeOnly()).map((spec) => ({
            local: spec.getAliasNode() ?? spec.getNameNode(), name: spec.getName(), line: spec.getStartLineNumber(),
        }));
        // A default or a namespace import has no name of its own: unresolved, it is read by the
        // names read off it.
        for (const local of [decl.getDefaultImport(), decl.getNamespaceImport()]) {
            if (local) imports.push({ local, name: '', line: decl.getStartLineNumber() });
        }
        for (const { local, name, line } of imports) {
            const symbol = local.getSymbol();
            if (!symbol) continue;
            // The module not found, or the name not found in it.
            const unresolved = relative && !(symbol.isAlias() ? symbol.getAliasedSymbol() : symbol)?.getDeclarations().length;
            const table = unresolved ? defined.get(name) : tableOf(symbol);
            const tables = table ? [table] : unresolved ? [] : moduleTables(symbol) ?? [];
            if (tables.length === 0 && !unresolved) continue;
            bindings.set(symbol.compilerSymbol, {
                tables, line, namespace: !table, unresolved, used: false, reached: new Set(table ? [table] : []), accounted: new Set(),
            });
            names.add(symbol.getName());
        }
    }

    // Every reference to a table, and every namespace -- or import the checker cannot resolve
    // -- taken whole, gathered before any is classified: a template is accounted for by the
    // statements around it, so those are found first.
    const refs: Array<{ node: Node; table: string; binding: Binding }> = [];
    const wholes: Array<{ node: Node; tables: string[] }> = [];
    const every = [...new Set(defined.values())];
    // Off an import the checker cannot resolve, what a member, a literal index or a
    // destructuring names is reached, at the import; the import used whole reaches every table.
    const readByName = (id: Node, binding: Binding) => {
        let node = id;
        for (let name = nameRead(node); name !== undefined; name = nameRead(node)) {
            node = node.getParentOrThrow();
            const table = defined.get(name);
            if (table) return void binding.reached.add(table);
        }
        const parent = node.getParent();
        const pattern = Node.isVariableDeclaration(parent) && parent.getInitializer() === node ? parent.getNameNode() : undefined;
        // A rest, a nested pattern or a computed key reads what no name says.
        const keys = Node.isObjectBindingPattern(pattern) ? pattern.getElements().map((e) =>
            (e.getDotDotDotToken() || !Node.isIdentifier(e.getNameNode()) ? undefined : e.getPropertyNameNode() ?? e.getNameNode())) : [undefined];
        if (keys.every((k) => Node.isIdentifier(k) || Node.isStringLiteral(k))) {
            for (const k of keys) {
                const table = defined.get(Node.isStringLiteral(k) ? k.getLiteralValue() : k.getText());
                if (table) binding.reached.add(table);
            }
        } else if (node === id) wholes.push({ node, tables: every });
    };
    const ids = sf.getDescendantsOfKind(SyntaxKind.Identifier);
    for (const id of ids) {
        if (!names.has(id.getText())) continue;
        // The import itself, and a JSDoc `{@link memories}`, which the checker resolves to the
        // import as well: a comment is not a reference.
        if (id.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) || id.getFirstAncestorByKind(SyntaxKind.JSDoc)) continue;
        const symbol = valueSymbol(id);
        const binding = symbol && bindings.get(symbol.compilerSymbol);
        if (!binding) continue;
        binding.used = true;
        if (binding.unresolved) {
            // A table's name imported is reached at the import already.
            if (binding.namespace) readByName(id, binding);
            continue;
        }
        if (!binding.namespace) {
            refs.push({ node: id, table: binding.tables[0]!, binding });
            continue;
        }
        // Down the members to what they name -- `schema.memories`, `barrel.schema.memories`,
        // `typeof schema.memories` -- or to a namespace taken whole. `schema.SCHEMA_OWNERS`
        // names neither, and reaches no table.
        let node: Node = id;
        let tables: string[] | undefined = binding.tables;
        for (let name = memberName(node); name && tables; name = memberName(node)) {
            node = name.getParentOrThrow();
            const table = tableOf(name.getSymbol());
            if (table) refs.push({ node, table, binding });
            tables = table ? undefined : moduleTables(name.getSymbol());
        }
        if (tables) wholes.push({ node, tables });
    }

    // Every use of what the name `name` declares, in this module: a JSDoc mention is not one.
    const usesOf = (name: Node): Node[] => {
        const symbol = name.getSymbol()?.compilerSymbol;
        return symbol === undefined ? [] : ids.filter((id) => id !== name && id.getText() === name.getText()
            && !id.getFirstAncestorByKind(SyntaxKind.JSDoc) && valueSymbol(id)?.compilerSymbol === symbol);
    };

    // The statements this file classifies, each its whole method chain, with the tables it
    // reads or writes. A chain a raw template holds is raw with it, so a statement is
    // classified when no template holds it, short of a function, or the one that does is
    // accounted for -- which a statement classified on an earlier pass can do, through a const.
    const modes = refs.map(({ node }) => referenceMode(node));
    const chains = new Map<Node, Set<string>>();
    refs.forEach(({ node, table }, i) => {
        if (modes[i] !== 'read' && modes[i] !== 'write') return;
        const top = chainTop(node.getParentOrThrow());
        chains.set(top, (chains.get(top) ?? new Set<string>()).add(table));
    });
    const statements = new Map<Node, Set<string>>();
    // A template holding a reference is accounted for when it sits in a classified statement,
    // or is the initializer of an unexported const with a use, every use of which sits in one.
    const accounted = new Map<Node, boolean>();
    const accountedFor = (template: Node): boolean => {
        if (within(template, statements)) return true;
        const decl = template.getParentIfKind(SyntaxKind.VariableDeclaration);
        const name = decl?.getNameNode();
        const list = decl?.getVariableStatement();
        if (!Node.isIdentifier(name) || list?.getDeclarationKind() !== VariableDeclarationKind.Const || list.isExported()) return false;
        const uses = usesOf(name);
        return uses.length > 0 && uses.every((use) => within(use, statements));
    };
    const isAccounted = (template: Node): boolean => {
        if (!accounted.has(template)) accounted.set(template, accountedFor(template));
        return accounted.get(template)!;
    };
    for (let grew = true; grew;) {
        grew = false;
        accounted.clear();
        for (const [top, tables] of chains) {
            const template = templateOf(top);
            if (statements.has(top) || (template && !isAccounted(template))) continue;
            statements.set(top, tables);
            grew = true;
        }
    }
    accounted.clear();
    const loose = (node: Node) => {
        const template = templateOf(node);
        return template !== undefined && !isAccounted(template);
    };
    // What an `execute` is handed, for `table`: walking up from `node`, short of a function, an
    // argument of the call is reached before a statement classified on that table, directly or
    // through the initializer of a variable named there.
    const raw = (node: Node, table: string, seen = new Set<Node>()): boolean => {
        for (let n: Node = node, p = n.getParent(); p && !isFunction(n); n = p, p = p.getParent()) {
            if (statements.get(n)?.has(table)) return false;
            if (Node.isCallExpression(p) && p.getArguments().includes(n as never) && isExecute(p.getExpression())) return true;
            if (Node.isVariableDeclaration(p) && p.getInitializer() === n) {
                const name = p.getNameNode();
                if (!Node.isIdentifier(name) || seen.has(p)) return false;
                seen.add(p);
                return usesOf(name).some((use) => raw(use, table, seen));
            }
        }
        return false;
    };

    // One reference to a table: a row for the statement it is part of, or nothing of its own.
    refs.forEach(({ node, table, binding }, i) => {
        binding.reached.add(table);
        const mode = loose(node) || raw(node, table) ? 'unknown' : modes[i]!;
        if (mode === 'column') return;
        binding.accounted.add(table);
        if (mode === 'type') return;
        // The line of the method token (`.insert`, `.from`), not of the chain it ends:
        // a multi-line query attributes each statement to its own line.
        const callee = node.getParent()?.asKind(SyntaxKind.CallExpression)?.getExpression();
        const line = mode !== 'unknown' && callee && Node.isPropertyAccessExpression(callee)
            ? callee.getNameNode().getStartLineNumber() : node.getStartLineNumber();
        rows.push({ table, module: rel, mode, file: rel, line });
    });
    // Taken whole -- destructured, indexed, handed over: every table it holds is reached, and
    // not one is resolved. In a type it reaches none, unless a template no statement accounts
    // for, or what an `execute` is handed, holds it.
    for (const { node, tables } of wholes) {
        for (const table of tables) if (!inType(node) || loose(node) || raw(node, table)) unknown(table, node.getStartLineNumber());
    }
    // Imported and never reached, reached through its columns alone, or reached by name off an
    // import the checker cannot resolve: reached, in no form resolved. A namespace never used
    // reaches every table it exports.
    for (const b of bindings.values()) {
        for (const table of b.namespace && !b.used ? b.tables : b.reached) if (!b.accounted.has(table)) unknown(table, b.line);
    }
    return rows;
}

/** Local export name → table name, for every table a schema module declares. */
export function declaredSymbols(rel: string, sf: SourceFile): Array<[string, string]> {
    if (!isSchemaModule(rel)) return [];
    const out: Array<[string, string]> = [];
    for (const decl of sf.getVariableDeclarations()) {
        const init = decl.getInitializer();
        if (!init || !Node.isCallExpression(init)) continue;
        const callee = init.getExpression();
        const name = Node.isPropertyAccessExpression(callee)
            ? callee.getName()
            : (Node.isIdentifier(callee) ? callee.getText() : '');
        if (name !== 'table' && name !== 'pgTable') continue;
        const arg = init.getArguments()[0];
        if (arg && Node.isStringLiteral(arg)) out.push([decl.getName(), arg.getLiteralValue()]);
    }
    return out;
}
