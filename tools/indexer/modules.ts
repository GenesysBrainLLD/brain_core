// module, symbol and edge: the file-grained spine of the index.
//
// A module is one source file. Import specifiers are resolved by hand, and resolution is confined to files this repository owns:
// the walk enters no EXCLUDED_SEGMENTS directory and follows no symlink, and probe()'s fallback below resolves only a file at the
// repository ROOT. @lesson -- the INSTALLED DEPENDENCY TREE is an environment value like any other: a node_modules row would turn
// gate 4 red for an npm install. The fallback names what it is FOR, a root file like .dependency-cruiser.cjs that the walk of
// SCAN_ROOTS' directories never lists, not what it excludes: a negative list is a filter somebody must remember to extend, and an
// exact segment comparison lets a mis-cased NODE_MODULES/ through where existsSync folds case, indexing the tree otherwise on a
// case-sensitive volume. The `paths` branch below is UNEXERCISED: tsconfig.json declares no `paths`, and modules.test.ts asserts
// it, so the day an alias is added the branch starts deciding and the suite says so.

import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { Node, SyntaxKind, ts } from 'ts-morph';
import type { MethodDeclaration, SourceFile } from 'ts-morph';
import { LAYER_RULES, LESSON_MARKER, OWNER_RULES, SERVICE_RULES } from './config.ts';
import type { Row } from './emit.ts';

export const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx|mts|cts|mjs|js)$/;

export function isTest(rel: string): boolean {
    return TEST_FILE_RE.test(rel);
}

function firstMatch(rules: Array<[string, string]>, rel: string, fallback: string): string {
    for (const [prefix, value] of rules) if (rel === prefix || rel.startsWith(prefix)) return value;
    return fallback;
}

export function serviceOf(rel: string): string { return firstMatch(SERVICE_RULES, rel, 'unassigned'); }
export function layerOf(rel: string): string { return firstMatch(LAYER_RULES, rel, 'unassigned'); }

/** owner = the shared-kernel bucket when the module is in one, else `<service>/<layer>`. */
export function ownerOf(rel: string): string {
    const bucket = OWNER_RULES.find(([prefix]) => rel === prefix || rel.startsWith(prefix));
    return bucket ? bucket[1] : `${serviceOf(rel)}/${layerOf(rel)}`;
}

/** tsconfig `paths` → repo-relative targets, read once at generate time. */
export function readAliases(repo: string): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const raw = readFileSync(join(repo, 'tsconfig.json'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const paths = (JSON.parse(raw).compilerOptions?.paths ?? {}) as Record<string, string[]>;
    for (const [k, v] of Object.entries(paths)) out.set(k, v);
    return out;
}

const EXTS = ['', '.ts', '.tsx', '.mts', '.cts', '/index.ts', '/index.tsx', '.js'];

function probe(repo: string, candidate: string, known: Set<string>): string | null {
    for (const ext of EXTS) {
        const rel = relative(repo, candidate + ext);
        if (known.has(rel)) return rel;
    }
    // Fallback, for exactly one kind of target: a file at the repository ROOT, tracked and deterministic, which the walk of
    // SCAN_ROOTS' directories never lists. A separator in `rel` means a directory the walk skipped or never visited, and a value
    // this repository does not own: node_modules, but equally `out/`, `.idea/` and `index/.regen/`, which .gitignore excludes and
    // EXCLUDED_SEGMENTS does not name. lstat rather than stat, so a DIRECTORY is not returned as a module path and a SYMLINK --
    // whose target may be anywhere on the machine -- is not a node either.
    for (const ext of EXTS) {
        const abs = candidate + ext;
        const rel = relative(repo, abs);
        if (rel.startsWith('..') || rel.includes(sep)) continue;
        if (lstatSync(abs, { throwIfNoEntry: false })?.isFile()) return rel;
    }
    return null;
}

/** Repo-relative target of an import specifier, or null when it is external. */
export function resolveSpecifier(
    repo: string, fromRel: string, spec: string,
    aliases: Map<string, string[]>, known: Set<string>,
): string | null {
    if (spec.startsWith('.')) {
        const base = posix.normalize(posix.join(dirname(join(repo, fromRel)), spec.replace(/\.js$/, '')));
        return probe(repo, base, known);
    }
    for (const [pattern, targets] of aliases) {
        if (pattern.endsWith('/*')) {
            const head = pattern.slice(0, -1);
            if (!spec.startsWith(head)) continue;
            const tail = spec.slice(head.length);
            for (const t of targets) {
                const hit = probe(repo, join(repo, t.replace(/\*$/, '') + tail), known);
                if (hit) return hit;
            }
        } else if (spec === pattern) {
            for (const t of targets) {
                const hit = probe(repo, join(repo, t), known);
                if (hit) return hit;
            }
        }
    }
    return null;
}

/** `module.loc`: see the field below for what this counts and what it does not. */
export function textLines(text: string): number {
    if (text === '') return 0;
    return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export function moduleRow(rel: string, sf: SourceFile): Row {
    return {
        path: rel,
        service: serviceOf(rel),
        layer: layerOf(rel),
        owner: ownerOf(rel),
        // LINES OF TEXT in the source text ts-morph holds, which strips a BOM and keeps CRLF verbatim: `wc -l` for a
        // newline-terminated file, a final line that lacks its terminator still counted, 0 for an empty file. Comment and
        // blank lines count like any other: it tells a 40-line module from a 600-line one, not how much code each holds.
        // @lesson -- not `split('\n').length`, one past `wc -l` on a terminated file, nor that `- 1`, one short on an
        // unterminated file, which no module of this tree is (modules.test.ts pins both).
        loc: textLines(sf.getFullText()),
        is_test: isTest(rel),
    };
}

const SYMBOL_KINDS: Array<[SyntaxKind, string]> = [
    [SyntaxKind.ClassDeclaration, 'class'],
    [SyntaxKind.InterfaceDeclaration, 'interface'],
    [SyntaxKind.TypeAliasDeclaration, 'type'],
    [SyntaxKind.EnumDeclaration, 'enum'],
    [SyntaxKind.FunctionDeclaration, 'function'],
];

/** The kinds symbolRows finds in a module's tree: SYMBOL_KINDS', and the methods'. */
const WALKED = [...SYMBOL_KINDS.map(([kind]) => kind), SyntaxKind.MethodDeclaration];

/**
 * The nodes of each kind symbolRows reads, each kind in the tree's order: what sf.getDescendantsOfKind(kind), which descends by
 * forEachChild for these kinds too, finds of it, from one walk of the module's tree rather than one a kind. The walk keeps its own
 * stack, each node's children pushed last to first: a recursion runs out of stack on a left-nested chain of `+` some 2,400 deep.
 */
function walked(sf: SourceFile): Map<SyntaxKind, ts.Node[]> {
    const found = new Map<SyntaxKind, ts.Node[]>(WALKED.map((kind) => [kind, []]));
    const pending: ts.Node[] = [];
    const childrenOf = (node: ts.Node): void => {
        const first = pending.length;
        ts.forEachChild(node, (child) => { pending.push(child); });
        for (let i = first, j = pending.length - 1; i < j; i++, j--) [pending[i], pending[j]] = [pending[j]!, pending[i]!];
    };
    childrenOf(sf.compilerNode);
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
        found.get(node.kind)?.push(node);
        childrenOf(node);
    }
    return found;
}

/** `nodes` of `sf`, each wrapped by the call getDescendantsOfKind wraps the nodes it finds with: ts-morph declares no other. */
function wrapped(sf: SourceFile, nodes: readonly ts.Node[] | undefined): Node[] {
    const wraps = sf as unknown as { _getNodeFromCompilerNode(node: ts.Node): Node };
    return (nodes ?? []).map((node) => wraps._getNodeFromCompilerNode(node));
}

export function symbolRows(rel: string, sf: SourceFile): Row[] {
    const rows: Row[] = [];
    const push = (name: string, kind: string, line: number, exported: boolean) => {
        if (name) rows.push({ name, kind, module: rel, file: rel, line, exported });
    };
    // The checker is asked in the order a getDescendantsOfKind walk for each kind asks it, which under a module augmentation an
    // answer turns on: the five kinds in SYMBOL_KINDS' order, each in the tree's, then the variable statements, then each method's
    // class. Each kind is wrapped as its loop starts, as getDescendantsOfKind wraps what it finds.
    const found = walked(sf);
    for (const [kind, label] of SYMBOL_KINDS) {
        for (const node of wrapped(sf, found.get(kind))) {
            const parent = node.getParent();
            if (parent !== sf && !(parent && Node.isModuleBlock(parent))) continue;
            const name = (node as { getName?: () => string }).getName?.() ?? '';
            const exported = (node as { isExported?: () => boolean }).isExported?.() ?? false;
            push(name, label, node.getStartLineNumber(), exported);
        }
    }
    for (const decl of sf.getVariableDeclarations()) {
        const stmt = decl.getVariableStatement();
        if (!stmt || stmt.getParent() !== sf) continue;
        const init = decl.getInitializer();
        const kind = init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))
            ? 'function' : 'const';
        push(decl.getName(), kind, decl.getStartLineNumber(), stmt.isExported());
    }
    for (const m of wrapped(sf, found.get(SyntaxKind.MethodDeclaration)) as MethodDeclaration[]) {
        const cls = m.getFirstAncestorByKind(SyntaxKind.ClassDeclaration);
        if (!cls) continue;
        push(`${cls.getName() ?? '<anon>'}.${m.getName()}`, 'method', m.getStartLineNumber(), !!cls.isExported());
    }
    return rows;
}

export function edgeRows(
    repo: string, rel: string, sf: SourceFile,
    aliases: Map<string, string[]>, known: Set<string>,
): Row[] {
    const rows: Row[] = [];
    const add = (spec: string, kind: string) => {
        const to = resolveSpecifier(repo, rel, spec, aliases, known);
        if (to && to !== rel) rows.push({ from_module: rel, to_module: to, kind });
    };
    for (const d of sf.getImportDeclarations()) {
        add(d.getModuleSpecifierValue(), d.isTypeOnly() ? 'import-type' : 'import');
    }
    for (const d of sf.getExportDeclarations()) {
        const v = d.getModuleSpecifierValue();
        if (v) add(v, 're-export');
    }
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        const callee = call.getExpression();
        const isDynamic = callee.getKind() === SyntaxKind.ImportKeyword;
        const isRequire = Node.isIdentifier(callee) && callee.getText() === 'require';
        if (!isDynamic && !isRequire) continue;
        const arg = call.getArguments()[0];
        if (arg && (Node.isStringLiteral(arg) || Node.isNoSubstitutionTemplateLiteral(arg))) {
            add(arg.getLiteralValue(), isDynamic ? 'import-dynamic' : 'require');
        }
    }
    return rows;
}

/**
 * test_covers: "this test file imports this module", an import fact, not a coverage measurement. `kind` is a marker in the
 * test file, not the commit that introduced it: the index is committed in the same commit as the test it describes, so a
 * git-derived value would differ before and after that commit and the drift gate would be unsatisfiable.
 */
export function testCoversRows(rel: string, sf: SourceFile, edges: Row[]): Row[] {
    const kind = sf.getFullText().includes(LESSON_MARKER) ? 'lesson' : 'spec';
    return edges
        .filter((e) => e.from_module === rel)
        .map((e) => ({ test_file: rel, module: String(e.to_module), kind }));
}
