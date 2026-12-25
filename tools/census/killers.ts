// The killers' census: every writer of a delegation's death in the product's code, read through a program of the compiler, each site
// declared a killer or none, a killer's a step behind the subject's exclusive lock. Its suites: killers.test.ts on the tree as it is,
// killerEscapes.test.ts on the tree changed, and on the forms a write of a death takes, each a module of a test's own,
// killerForms.test.ts, killerEpochForms.test.ts and killerSqlForms.test.ts. Here beside the writers' census, since the compiler it
// shares with its suites is a devDependency, which no module a service's code reaches imports.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { HOLE, tokens } from './sqlWrites.ts';

const REPO = join(import.meta.dirname, '../..');

/** What a site writes the death of. */
type Death = 'a key ended' | 'a grant ended' | 'a project changed' | 'a barrier' | 'a family closed' | 'a code ended' | 'a flow ended' | 'an epoch raised'
    | 'the logout clock moved';

/** The verbs of a write the SQL forms read: `upsert` is an INSERT where the text upserts; `copy` is COPY ... FROM. */
type Verb = 'update' | 'delete' | 'merge' | 'truncate' | 'insert' | 'upsert' | 'copy';

/** Each death's table, and the verbs that write it. */
const DEATHS: ReadonlyArray<{ readonly death: Death; readonly table: string; readonly verbs: readonly Verb[] }> = [
    { death: 'a key ended', table: 'api_keys', verbs: ['update', 'delete', 'merge', 'truncate', 'upsert'] },
    { death: 'a grant ended', table: 'project_admins', verbs: ['update', 'delete', 'merge', 'truncate', 'upsert'] },
    { death: 'a project changed', table: 'projects', verbs: ['update', 'merge', 'upsert'] },
    { death: 'a barrier', table: 'authentication_barriers', verbs: ['insert', 'merge', 'upsert', 'copy'] },
    { death: 'a family closed', table: 'oauth_refresh_families', verbs: ['update', 'delete', 'merge', 'truncate', 'upsert'] },
    { death: 'a code ended', table: 'oauth_codes', verbs: ['delete', 'truncate'] },
    { death: 'a flow ended', table: 'oauth_authorizations', verbs: ['delete', 'truncate'] },
    // The logout's epoch: its raise ends every attempt begun before it, which a row deleted or set lower would let
    // mint again; and its clock, off which every order is read, which a row deleted or set back would hand out again to a later kill. Every
    // write that can lower or delete a row of either is a site -- an update, a delete, a merge, a truncate, an upsert --; an insert or a
    // COPY writes a row only where its key holds none, and is none -- unless its text reads as an upsert, a value the census cannot read
    // after the table with no ON CONFLICT ... DO NOTHING, as for every table; the clock's first tick is its kill's upsert.
    { death: 'an epoch raised', table: 'logout_epochs', verbs: ['update', 'delete', 'merge', 'truncate', 'upsert'] },
    { death: 'the logout clock moved', table: 'logout_clock', verbs: ['update', 'delete', 'merge', 'truncate', 'upsert'] },
];

/** A table's name in SQL once lexed -- its quotes taken off, its case lowered --: the schema `core` or none, any spacing around the dot, the name whole. */
const sqlName = (table: string) => String.raw`(?:core\s*\.\s*)?${table}(?![\w$])`;

const VERB: Readonly<Record<Verb, string>> = {
    update: String.raw`\bupdate\s+(?:only\s+)?`,
    delete: String.raw`\bdelete\s+from\s+(?:only\s+)?`,
    merge: String.raw`\bmerge\s+into\s+(?:only\s+)?`,
    truncate: String.raw`\btruncate\s+(?:table\s+)?(?:only\s+)?(?:[^;]*?,\s*(?:only\s+)?)?`,
    insert: String.raw`\binsert\s+into\s+`,
    upsert: String.raw`\binsert\s+into\s+`,
    copy: String.raw`\bcopy\s+`,
};

/** Where a statement starts in a text lexed: its start, after a semicolon, a parenthesis or a body's quotes, a keyword of a block, or EXPLAIN's. */
const AT_A_STATEMENT = String.raw`(?:^|[;()]|\$\$|\bbegin\b|\bthen\b|\belse\b|\bloop\b|\bexplain\b|\banalyze\b|\bverbose\b)\s*`;
const WRITE = String.raw`(?:update|delete\s+from|merge\s+into|insert\s+into|truncate(?:\s+table)?|copy)`;
const WRITE_AT_A_STATEMENT = new RegExp(AT_A_STATEMENT + WRITE + String.raw`\s`);
/** A write's verb, then its table built: a hole, maybe after ONLY or the schema and its dot. */
const BUILT_TABLE = new RegExp(AT_A_STATEMENT + WRITE + String.raw`\s+(?:only\s+)?(?:core\s*\.\s*)?${HOLE}`);
/** A write's verb at the end of a text: its table is what something else puts after it. */
const OPEN_AT_THE_END = new RegExp(AT_A_STATEMENT + WRITE + String.raw`(?:\s+only)?(?:\s+core\s*\.)?\s*$`);
/** A word of a write split by a hole. */
const GLUED = new RegExp(String.raw`[\w$]${HOLE}|${HOLE}[\w$]`);
/** A write's verb anywhere in a text lexed: a string inside SQL that holds one is read as SQL. */
const WRITE_ANYWHERE = new RegExp(String.raw`\b` + WRITE + String.raw`\s`);
/**
 * A fragment that is a write's verb alone: what builds a statement from pieces the census does not see together. In a text that goes to
 * SQL, any case, the verb bare among them; elsewhere, in SQL's capitals with its keyword or a space after it -- a bare DELETE is an HTTP
 * method's name, a bare MERGE a value's.
 */
const VERB_ALONE = /^\s*(?:update|delete|merge|insert|truncate|copy)(?:\s+(?:from|into|table|only))*\s*$/i;
const VERB_ALONE_IN_CAPITALS = /^\s*(?:UPDATE|DELETE|MERGE|INSERT|TRUNCATE|COPY)(?:\s+(?:FROM|INTO|TABLE|ONLY))*(?:\s+|(?<=FROM|INTO|TABLE|ONLY))$/;
/** SQL's verbs of a write, in its capitals: a text that holds one is read as SQL wherever it goes. */
const IN_CAPITALS = /\b(?:UPDATE|DELETE|MERGE|INSERT|TRUNCATE|COPY)\b/;
/** A format's specifier -- Node's util.format and SQL's format() --, a width or a position among it: a hole. */
const SPECIFIER = /%(?:\d+\$)?-?(?:\d+|\*(?:\d+\$)?)?[sdifjoOcIL]/g;

/** The committed DDL's foreign keys of core, each with its action on a delete. */
function foreignKeys(ddl: string): Array<{ readonly child: string; readonly parent: string; readonly cascade: boolean }> {
    return [...ddl.matchAll(/ALTER TABLE "core"\."(\w+)" ADD CONSTRAINT "\w+"\s+FOREIGN KEY \([^)]*\)\s+REFERENCES "core"\."(\w+)" \([^)]*\)\s*(ON DELETE (\w+))?/g)]
        .map((m) => ({ child: m[1] as string, parent: m[2] as string, cascade: m[4] === 'CASCADE' }));
}

/** The tables whose deletion reaches `table`: by ON DELETE CASCADE alone (`cascadeOnly`), or by any foreign key, as TRUNCATE ... CASCADE goes. Transitive. */
function reaching(ddl: string, table: string, cascadeOnly: boolean): string[] {
    const edges = foreignKeys(ddl).filter((e) => e.child !== e.parent && (!cascadeOnly || e.cascade));
    const found = new Set<string>();
    for (let frontier = [table]; frontier.length > 0;) {
        const next = edges.filter((e) => frontier.includes(e.child) && !found.has(e.parent) && e.parent !== table).map((e) => e.parent);
        for (const parent of next) found.add(parent);
        frontier = [...new Set(next)];
    }
    return [...found].sort();
}

/** The tables whose rows' deletion cascades into `table`, by the committed DDL's foreign keys, transitively. */
export const cascadingInto = (ddl: string, table: string) => reaching(ddl, table, true);

/** Each form of a death in SQL text lexed: the death, the pattern that finds its write, and whether it is an INSERT that must upsert. */
function sqlForms(ddl: string): ReadonlyArray<{ readonly death: Death; readonly pattern: RegExp; readonly upsert: boolean }> {
    const forms: Array<{ death: Death; pattern: RegExp; upsert: boolean }> = [];
    for (const d of DEATHS) {
        for (const verb of d.verbs) {
            const pattern = new RegExp(verb === 'copy' ? VERB.copy + sqlName(d.table) + String.raw`[^;]*\bfrom\b` : VERB[verb] + sqlName(d.table), 'g');
            forms.push({ death: d.death, pattern, upsert: verb === 'upsert' });
        }
        if (!d.verbs.includes('delete')) continue;
        for (const parent of cascadingInto(ddl, d.table)) {
            for (const verb of ['delete', 'truncate'] as const) forms.push({ death: d.death, pattern: new RegExp(VERB[verb] + sqlName(parent), 'g'), upsert: false });
            forms.push({ death: d.death, pattern: new RegExp(VERB.merge + sqlName(parent) + String.raw`[^;]*\bthen\s+delete\b`, 'g'), upsert: false });
        }
        for (const ancestor of reaching(ddl, d.table, false)) {
            forms.push({ death: d.death, pattern: new RegExp(String.raw`\btruncate\b[^;]*?\b` + sqlName(ancestor) + String.raw`[^;]*\bcascade\b`, 'g'), upsert: false });
        }
    }
    return forms;
}

/** A death's tables, and those whose deletion reaches one: what a hole right before builds the verb of. */
function deathTables(ddl: string): string[] {
    return [...new Set(DEATHS.flatMap((d) => [d.table, ...(d.verbs.includes('delete') ? reaching(ddl, d.table, false) : [])]))];
}

/** The deaths a Drizzle write writes: its method, its table's SQL name, and whether it upserts. */
function drizzleDeaths(method: 'update' | 'delete' | 'insert', table: string, upserts: boolean, ddl: string): Death[] {
    return DEATHS.filter((d) => (table === d.table && (d.verbs.includes(method) || (method === 'insert' && upserts && d.verbs.includes('upsert'))))
        || (method === 'delete' && d.verbs.includes('delete') && cascadingInto(ddl, d.table).includes(table))).map((d) => d.death);
}

/** A quoted identifier as the census reads it: its case lowered, a space in it no space, so that `"do nothing"` reads as no keyword. */
const identifier = (body: string) => body.toLowerCase().replace(/\s/g, '\u0003');

/**
 * A text of SQL lexed on gate 13's tokens (tools/census/sqlWrites.ts, tokens): comments set aside, quoted identifiers unquoted, the case
 * lowered, each token glued to the one before where the text glues them; and the text of each string -- strings `||` joins read also as
 * one, a value between them a hole -- and of each body in dollar quotes, for a body is SQL and a string may be SQL that EXECUTE runs.
 */
function lexSql(text: string): { readonly main: string; readonly strings: string[]; readonly bodies: string[] } {
    let out = '';
    const strings: string[] = [];
    const placed: Array<readonly [number, number]> = [];
    const bodies: string[] = [];
    let end: number | null = null;
    for (const token of tokens(text)) {
        if (end !== null && token.at !== end) out += ' ';
        end = token.end;
        if (token.kind === 'string' && token.dollar === true) {
            bodies.push(token.text);
            out += ' $$ ';
        } else if (token.kind === 'string') {
            strings.push(token.text);
            placed.push([out.length, out.length + 4]);
            out += " '' ";
        } else {
            out += token.kind === 'quoted' ? identifier(token.text) : token.text;
        }
    }
    const joined: string[] = [];
    for (let i = 0; i < strings.length;) {
        let run = strings[i] as string;
        let j = i + 1;
        for (; j < strings.length; j++) {
            const between = out.slice((placed[j - 1] as readonly [number, number])[1], (placed[j] as readonly [number, number])[0]);
            if (/^\s*\|\|\s*$/.test(between)) run += strings[j] as string;
            else if (/^\s*\|\|[^;'$]*\|\|\s*$/.test(between)) run += HOLE + (strings[j] as string);
            else break;
        }
        if (j > i + 1) joined.push(run);
        i = j;
    }
    return { main: out, strings: [...strings, ...joined], bodies };
}

/**
 * Every reading of a text of SQL: its own, each body's, and each string's that names a write or a death's table, its format's
 * specifiers holes; as deep as they go, each shorter than the text that holds it.
 */
function readingsOf(text: string): string[] {
    const { main, strings, bodies } = lexSql(text);
    const out = [main];
    for (const body of bodies) out.push(...readingsOf(body));
    for (const s of strings) {
        const dynamic = s.replace(SPECIFIER, HOLE);
        const read = lexSql(dynamic).main.replaceAll(HOLE, ' ');
        if (!WRITE_ANYWHERE.test(read) && !NAMES_A_DEATH.test(read)) continue;
        out.push(...readingsOf(dynamic));
    }
    return out;
}

/** The class whose steps run behind the subject's lock, its module, and the guard a killer's step starts with. */
const SUBJECT_TRANSACTION = 'PostgresSubjectTransaction';
const SUBJECT_TRANSACTION_MODULE = 'services/core/src/repositories/authenticationSessions.ts';
const GUARD = /^this\.#exclusive\(/;

/**
 * Every site the product's code holds, declared: a killer, which the lock must hold, or another writer and why. `module#function`,
 * a method `module#Class.method`.
 */
export const DECLARED: Readonly<Record<string, { readonly killer: true } | { readonly killer: false; readonly why: string }>> = {
    'services/core/src/repositories/authenticationSessions.ts#PostgresSubjectTransaction.bar': { killer: true },
    // The epoch an account's erasure raised, deleted with the rows of its sign-ins: behind the lock a kill raises one and a mint writes one, so
    // that neither's write is lost to the other.
    'services/core/src/repositories/authenticationSessions.ts#PostgresSubjectTransaction.endAccount': { killer: true },
    'services/core/src/repositories/delegation.ts#killStatement': { killer: true },
    'services/core/src/repositories/delegation.ts#revokeHeldKeysStatement': { killer: true },
    'services/core/src/repositories/delegation.ts#replacedPart': {
        killer: false, why: "a rotation's old key shortened or revoked and an adoption's revoked, by its id under the replacing caller's shared lock: a row that is there, whose own lock orders it; no subject loses a right",
    },
    'services/core/src/repositories/delegation.ts#revokeKeyStatement': { killer: false, why: 'one key\'s lineage revoked from its id: rows that are there, locked in key order; no subject loses the right to hold one' },
    'services/core/src/repositories/apps.ts#deleteApp': { killer: false, why: "an app's keys revoked with the app's tombstone, which a key of the app reads in both forms of the rule; no subject loses a right" },
    'services/core/src/repositories/projects.ts#settingsWritten': {
        killer: false, why: "a project's records' switch and masking profile set by its administrator, in a statement conditioned on the administrator's session: its owner untouched, no subject loses a right",
    },
    'services/core/src/repositories/storeErasure.ts#administeredWritten': {
        killer: false, why: "a project's name and a key's written again without the name of a person erased, where each is still as read: its owner, its state and its end untouched, no subject loses a right",
    },
    'services/core/src/repositories/deletions.ts#deleteSpace': {
        killer: false, why: "the keys whose spaces name a Space marked deleted, revoked with it in its transaction, locked in key order after the mark: rows that are there; no subject loses the right to hold one",
    },
    'services/core/src/repositories/deletions.ts#deleteProject': {
        killer: false, why: "a project marked deleted by its owner, under its row's lock: from the commit no key and no grant of it holds, every subject's alike (apiKeys.ts, administersLiveProject), whatever the subject's lock",
    },
    'services/core/src/repositories/deletions.ts#deleteProjectGone': {
        killer: false, why: "a project marked deleted on the account service's word, under its row's lock, as deleteProject marks its owner's: from the commit no key and no grant of it holds, every subject's alike (apiKeys.ts, administersLiveProject), whatever the subject's lock",
    },
    'services/core/src/repositories/accountPort.ts#writeStandings': {
        killer: false, why: "a project suspended, read-only or active again on the account service's word, its status alone, under its row's lock: no key's and no grant's rule reads it (apiKeys.ts, administersLiveProject), its owner and its grants untouched, so no subject loses the right to hold one",
    },
    'services/core/src/repositories/deletions.ts#purgeProjectStep': {
        killer: false, why: "a project marked deleted: a step's claim clears its deletion's put-off and marks its upkeep owed, the worker's columns alone, and its last step deletes its row once its Spaces and its own rows are gone, the keys' cascade taking any key or grant left: none of them has held since the mark's commit (apiKeys.ts, administersLiveProject); no subject loses a right it still had",
    },
    'services/core/src/repositories/deletions.ts#putOffPurge': {
        killer: false, why: "a step of a project's deletion that failed puts the deletion off on the project's row, its upkeep's debt cleared where it asks it, the worker's columns alone, its owner and its state untouched: no subject loses a right",
    },
    'services/core/src/repositories/deletions.ts#<module>': {
        killer: false, why: "the keys and the grants of a project marked deleted, deleted a batch a step once its Spaces are gone (PROJECT_ROWS): none of them has held since the mark's commit (apiKeys.ts, administersLiveProject); no subject loses a right it still had",
    },
    'services/core/src/repositories/people.ts#addAdministrator': {
        killer: false, why: "a grant given, or one a removal ended given again: its update reaches a tombstoned row alone, and no subject loses a right",
    },
    'services/core/src/repositories/people.ts#endGrantStatement': { killer: true },
    // Another owner in the subject's place, and the end of the grant of one who left the account.
    'services/core/src/repositories/people.ts#followAccountStatement': { killer: true },
    'services/core/src/repositories/authorizationServer.ts#closeFamiliesOfSubject': { killer: true },
    'services/core/src/repositories/authorizationServer.ts#deleteGrantsOfSubject': { killer: true },
    'services/core/src/repositories/authorizationServer.ts#hostCredentialStatement': {
        killer: false, why: "a renewal moves its family's renewed_at, and a refresh presented consumed closes that one family, each by the family's id chained to the token's row, under the subject's shared lock: a family that is there, whose row's lock orders two renewals that meet; no subject loses a right",
    },
    'services/core/src/repositories/authorizationServer.ts#closeFamilyIn': {
        killer: false, why: 'a code or a refresh presented again closes the one family it names, by its id: a row that is there; no subject loses the right to hold one',
    },
    'services/core/src/repositories/signInSweep.ts#sweepSignIns': {
        killer: false, why: "the flows, the codes and the families past their end, each past every request and wait that reads it there: none of them holds on any replica's clock, whatever the subject's lock; no subject loses a right it still had",
    },
};

export type Module = { readonly path: string; readonly text: string };
type Site = { readonly site: string; readonly death: Death; readonly module: string; readonly function: string };
/** A reference to a declared killer's function: where it is made, whether it calls it, and from which step of which class's module. */
type Reference = {
    readonly killer: string; readonly module: string; readonly className: string | null; readonly classModule: string | null; readonly method: string | null;
    readonly guarded: boolean; readonly call: boolean; readonly how: string;
};

/** What the compiler compiles of the product, by its name: TypeScript and JavaScript of every module kind, never a declaration file or a suite. */
const COMPILED = /\.(?:ts|mts|cts|js|mjs|cjs)$/;
const NOT_PRODUCT = /\.d\.(?:ts|mts|cts)$|\.test\.(?:ts|mts|cts|js|mjs|cjs)$/;

/** The product's modules: every module the compiler compiles under services/*\/src that is not a suite nor under testing/. */
export function productModules(root: string): Module[] {
    const out: Module[] = [];
    const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) {
                if (name !== 'testing' && name !== 'node_modules') walk(full);
            } else if (COMPILED.test(name) && !NOT_PRODUCT.test(name)) {
                out.push({ path: relative(root, full), text: readFileSync(full, 'utf8') });
            }
        }
    };
    for (const service of readdirSync(join(root, 'services'))) {
        const src = join(root, 'services', service, 'src');
        try {
            if (statSync(src).isDirectory()) walk(src);
        } catch {
            // a service with no src holds no product code
        }
    }
    return out;
}

export const DDL = readFileSync(join(REPO, 'services/core/db/ddl.sql'), 'utf8');
/** A death's table, or one whose deletion reaches one, named in a text lexed. */
const NAMES_A_DEATH = new RegExp(String.raw`\b(?:${deathTables(DDL).map(sqlName).join('|')})`);

/** The repository's compiler options, as gate 12 reads them. */
const OPTIONS: ts.CompilerOptions = (() => {
    const parsed = ts.getParsedCommandLineOfConfigFile(join(REPO, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
    if (parsed === undefined) throw new Error('tsconfig.json does not parse');
    return { ...parsed.options, noEmit: true };
})();

/** Source files read once, by their name and text: a program made again over a module changed reuses the rest. */
const SOURCES = new Map<string, ts.SourceFile>();
let lastProgram: ts.Program | undefined;

/** The program over `modules`, their texts as given -- a module of a test's own among them --, the rest of the tree as it is on disk. */
function programOf(modules: readonly Module[]): ts.Program {
    const texts = new Map(modules.map((m) => [join(REPO, m.path), m.text]));
    const host = ts.createCompilerHost(OPTIONS, true);
    const read = (file: string) => texts.get(file) ?? ts.sys.readFile(file);
    host.fileExists = (file) => texts.has(file) || ts.sys.fileExists(file);
    host.readFile = read;
    host.getSourceFile = (file, language) => {
        const text = read(file);
        if (text === undefined) return undefined;
        const key = `${file}\u0000${text.length}\u0000${text}`;
        let source = SOURCES.get(key);
        if (source === undefined) {
            source = ts.createSourceFile(file, text, language, true);
            SOURCES.set(key, source);
        }
        return source;
    };
    lastProgram = ts.createProgram({ rootNames: [...texts.keys()], options: OPTIONS, host, ...(lastProgram === undefined ? {} : { oldProgram: lastProgram }) });
    return lastProgram;
}

/** The name of a function-like node, as a site names it; null for one that has none. */
function nameOf(node: ts.Node): string | null {
    if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
    if (ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent) && node.parent.name) return `${node.parent.name.text}.${node.name.getText()}`;
    if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) return node.parent.name.text;
    return null;
}

/** The innermost named function that holds `node`. */
function enclosing(node: ts.Node): ts.Node | null {
    for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
        if (nameOf(at) !== null) return at;
    }
    return null;
}

/** Whether `node` is in a type's position, where a name is no value; a class's `extends` clause is a value's. */
function inType(node: ts.Node): boolean {
    for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
        if (ts.isExpressionWithTypeArguments(at) && ts.isHeritageClause(at.parent) && at.parent.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(at.parent.parent)) return false;
        if (ts.isTypeNode(at)) return true;
        if (ts.isStatement(at) || ts.isClassElement(at)) return false;
    }
    return false;
}

/** A symbol behind its aliases: an import's, a re-export's. */
function resolved(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
    return (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
}

/** An expression behind its parentheses and its casts. */
function uncast(node: ts.Expression): ts.Expression {
    let at = node;
    while (ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isTypeAssertionExpression(at) || ts.isSatisfiesExpression(at) || ts.isNonNullExpression(at)) at = at.expression;
    return at;
}

/** The tables a Drizzle table's type names, each its schema and its SQL name, or null where one of them is no table the compiler can name. */
function tablesOf(checker: ts.TypeChecker, type: ts.Type): Array<{ readonly schema: string | null; readonly name: string }> | null {
    const parts = type.isUnion() ? type.types : [type];
    const tables: Array<{ schema: string | null; name: string }> = [];
    for (const part of parts) {
        const meta = part.getProperty('_');
        const metaType = meta === undefined ? undefined : checker.getTypeOfSymbol(meta);
        const name = metaType?.getProperty('name');
        const literal = name === undefined ? undefined : checker.getTypeOfSymbol(name);
        if (literal === undefined || !literal.isStringLiteral()) return null;
        const schema = metaType?.getProperty('schema');
        const schemaType = schema === undefined ? undefined : checker.getTypeOfSymbol(schema);
        if (schemaType !== undefined && !schemaType.isStringLiteral() && (schemaType.flags & ts.TypeFlags.Undefined) === 0) return null;
        tables.push({ schema: schemaType?.isStringLiteral() === true ? schemaType.value : null, name: literal.value });
    }
    return tables;
}
const tablesOfType = (checker: ts.TypeChecker, node: ts.Node) => tablesOf(checker, checker.getTypeAtLocation(node));

/** Whether a Drizzle table is the core's: its schema `core`, or none. */
const ofCore = (t: { readonly schema: string | null }) => t.schema === null || t.schema === 'core';

/** Whether a call's own chain upserts: `.onConflictDoUpdate(...)` called on what it returns. */
function upserts(call: ts.CallExpression): boolean {
    for (let at: ts.Node = call; ts.isCallExpression(at.parent) || ts.isPropertyAccessExpression(at.parent); at = at.parent) {
        if (ts.isPropertyAccessExpression(at.parent) && at.parent.name.text === 'onConflictDoUpdate') return true;
    }
    return false;
}

/** The tables a Drizzle insert's builder inserts into, by its type (`_.table`), wherever the builder was made; null where the compiler cannot name one. */
function insertedInto(checker: ts.TypeChecker, builder: ts.Node): ReturnType<typeof tablesOf> {
    const meta = checker.getTypeAtLocation(builder).getProperty('_');
    const table = meta === undefined ? undefined : checker.getTypeOfSymbol(meta).getProperty('table');
    return table === undefined ? null : tablesOf(checker, checker.getTypeOfSymbol(table));
}

const isPlus = (node: ts.Node) => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
const isConcat = (node: ts.Node): node is ts.CallExpression => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'concat';
const isWrapper = (node: ts.Node) => ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node);

/** The operands of a chain of `+` and `.concat(...)`, left to right. */
function chainOf(node: ts.Expression): ts.Expression[] {
    const at = uncast(node);
    if (ts.isBinaryExpression(at) && isPlus(at)) return [...chainOf(at.left), ...chainOf(at.right)];
    if (isConcat(at)) return [...chainOf((at.expression as ts.PropertyAccessExpression).expression), ...at.arguments.flatMap((a) => chainOf(a))];
    return [at];
}

/** Whether `node` is an operand of a chain that holds it: the chain is read whole. */
function inChain(node: ts.Node): boolean {
    let at = node;
    while (isWrapper(at.parent)) at = at.parent;
    const p = at.parent;
    return isPlus(p) || (isConcat(p) && p.arguments.some((a) => a === at)) || (ts.isPropertyAccessExpression(p) && p.expression === at && isConcat(p.parent) && p.parent.expression === p);
}

/** Whether a declaration is one of these packages': Drizzle's, postgres.js's. */
const declaredIn = (declaration: ts.Node | undefined, ...packages: readonly string[]) =>
    declaration !== undefined && packages.some((p) => declaration.getSourceFile().fileName.includes(`${sep}node_modules${sep}${p}${sep}`));
const inDrizzle = (declaration: ts.Node | undefined) => declaredIn(declaration, 'drizzle-orm');

/** Whether a template's tag is SQL's: `sql` by its name, or a function Drizzle or postgres.js declares, whatever its name. */
function isSqlTag(checker: ts.TypeChecker, tag: ts.Expression): boolean {
    const name = ts.isIdentifier(tag) ? tag.text : ts.isPropertyAccessExpression(tag) ? tag.name.text : null;
    return name === 'sql' || checker.getTypeAtLocation(tag).getCallSignatures().some((s) => declaredIn(s.getDeclaration(), 'drizzle-orm', 'postgres'));
}

/**
 * The text an expression holds, folded as far as the census can: a string, a template, sql.raw of a text, a chain of `+` and
 * `.concat`, and a constant that holds one; a span of a `sql` template folded only where it is SQL -- sql.raw of a text, another `sql`
 * template, a constant of one --, never a value the driver binds; null for any other, a hole in what holds it.
 */
function foldedText(checker: ts.TypeChecker, node: ts.Expression, sqlOnly = false, depth = 0): string | null {
    if (depth > 16) return null;
    const at = uncast(node);
    const fold = (e: ts.Expression, only = false) => foldedText(checker, e, only, depth + 1);
    const template = (t: ts.TemplateLiteral, only: boolean) =>
        ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.head.text + t.templateSpans.map((s) => (fold(s.expression, only) ?? HOLE) + s.literal.text).join('');
    if (ts.isTaggedTemplateExpression(at)) return sqlOnly && !isSqlTag(checker, at.tag) ? null : template(at.template, isSqlTag(checker, at.tag));
    if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === 'raw' && at.arguments.length === 1) return fold(at.arguments[0] as ts.Expression);
    if (ts.isIdentifier(at)) {
        const symbol = checker.getSymbolAtLocation(at);
        const declaration = symbol === undefined ? undefined : resolved(checker, symbol).valueDeclaration;
        return declaration !== undefined && ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined
            && (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 ? fold(declaration.initializer, sqlOnly) : null;
    }
    if (sqlOnly) return null;
    if (ts.isStringLiteral(at) || ts.isNoSubstitutionTemplateLiteral(at)) return at.text;
    if (ts.isTemplateExpression(at)) return template(at, false);
    if (isPlus(at) || isConcat(at)) {
        const parts = chainOf(at).map((p) => fold(p));
        return parts.some((p) => p !== null) ? parts.map((p) => p ?? HOLE).join('') : null;
    }
    return null;
}

/**
 * Whether a text goes to SQL: a `sql` template's own, or an argument of sql.raw, sql.join, an execute or an unsafe -- through parentheses,
 * casts, a chain, an array, a conditional, a template's span, a join, a format, a regular expression's source --, or the value of a name
 * that does (`toSql`): a variable's initializer and what is assigned to it, a parameter's argument. A `sql` template's span is bound.
 */
function goesToSql(checker: ts.TypeChecker, node: ts.Node, toSql: ReadonlySet<ts.Symbol>): boolean {
    const named = (id: ts.Identifier) => { const s = checker.getSymbolAtLocation(id); return s !== undefined && toSql.has(s); };
    for (let at = node; ;) {
        const p = at.parent;
        if (p === undefined) return false;
        if (isWrapper(p) || isPlus(p) || ts.isArrayLiteralExpression(p) || ts.isSpreadElement(p) || (ts.isConditionalExpression(p) && p.condition !== at)
            || (ts.isBinaryExpression(p) && (p.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || p.operatorToken.kind === ts.SyntaxKind.BarBarToken))) {
            at = p;
            continue;
        }
        if (ts.isTemplateSpan(p)) {
            if (ts.isTaggedTemplateExpression(p.parent.parent) && isSqlTag(checker, p.parent.parent.tag)) return false;
            at = p.parent;
            continue;
        }
        if (ts.isTaggedTemplateExpression(p)) return p.template === at && isSqlTag(checker, p.tag);
        if (ts.isPropertyAccessExpression(p) && p.expression === at && ['join', 'concat'].includes(p.name.text) && ts.isCallExpression(p.parent) && p.parent.expression === p) { at = p.parent; continue; }
        if (ts.isPropertyAccessExpression(p) && p.expression === at && p.name.text === 'source' && ts.isRegularExpressionLiteral(at)) { at = p; continue; }
        if (ts.isCallExpression(p) && p.arguments.some((a) => a === at)) {
            const name = ts.isPropertyAccessExpression(p.expression) ? p.expression.name.text : ts.isIdentifier(p.expression) ? p.expression.text : null;
            if (name === 'raw' || name === 'execute' || name === 'unsafe') return true;
            const declaration = checker.getResolvedSignature(p)?.getDeclaration();
            if (name === 'join' && declaredIn(declaration, 'drizzle-orm', 'postgres')) return true;
            if (name === 'join' || name === 'concat' || name === 'format' || name === 'String') { at = p; continue; }
            // A parameter of a function the census reads, whose value goes to SQL.
            const parameter = declaration !== undefined && ts.isFunctionLike(declaration) ? declaration.parameters[p.arguments.indexOf(at as ts.Expression)] : undefined;
            return parameter !== undefined && ts.isIdentifier(parameter.name) && named(parameter.name);
        }
        if (ts.isVariableDeclaration(p)) return p.initializer === at && ts.isIdentifier(p.name) && named(p.name);
        if (ts.isBinaryExpression(p) && p.right === at && ts.isIdentifier(p.left)
            && (p.operatorToken.kind === ts.SyntaxKind.EqualsToken || p.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken)) return named(p.left);
        return false;
    }
}

/** Drizzle's write methods, by their name. */
const DRIZZLE_WRITES = new Set(['update', 'delete', 'insert']);

/**
 * The census of a set of modules: every site of a death, every reference to a declared killer's function, and every form it cannot
 * read, each with where it is.
 */
export function census(modules: readonly Module[], declared: typeof DECLARED = DECLARED): { readonly sites: Site[]; readonly references: Reference[]; readonly unreadable: string[] } {
    const program = programOf(modules);
    const checker = program.getTypeChecker();
    const forms = sqlForms(DDL);
    const tables = deathTables(DDL);
    // The tables a Drizzle write can end a delegation by: a death's, or one whose deletion cascades into one.
    const drizzleTables = new Set(DEATHS.flatMap((d) => [d.table, ...(d.verbs.includes('delete') ? cascadingInto(DDL, d.table) : [])]));
    const afterAHole = new RegExp(HOLE + String.raw`\s*(?:${tables.map(sqlName).join('|')})`);
    const aView = new RegExp(String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?(?:recursive\s+)?view\b[^;]*?\bas\b[^;]*?(?:${tables.map(sqlName).join('|')})`);
    const sites = new Map<string, Site>();
    const references: Reference[] = [];
    const unreadable: string[] = [];
    // The declared killers that are functions, by their declaration's symbol.
    const killers = new Map<ts.Symbol, string>();
    for (const [site, d] of Object.entries(declared)) {
        if (!d.killer) continue;
        const [path, fn] = site.split('#') as [string, string];
        if (fn.includes('.')) continue;
        const source = program.getSourceFile(join(REPO, path));
        source?.forEachChild((node) => {
            if (ts.isFunctionDeclaration(node) && node.name?.text === fn) {
                const symbol = checker.getSymbolAtLocation(node.name);
                if (symbol !== undefined) killers.set(symbol, site);
            }
        });
    }
    const killerNames = [...new Set([...killers.values()].map((site) => site.split('#')[1] as string))];
    const isKiller = (symbol: ts.Symbol | undefined) => symbol !== undefined && killers.has(resolved(checker, symbol));
    const holdsKiller = (type: ts.Type) => killerNames.some((name) => isKiller(type.getProperty(name)));
    const VALUES = ts.SymbolFlags.Variable | ts.SymbolFlags.Property | ts.SymbolFlags.ValueModule | ts.SymbolFlags.Alias;
    // The names whose value goes to SQL, in every module: a name read where a text goes to SQL; then its initializer, what is assigned
    // to it and, for a parameter, what a call passes it go there too, and the names they read.
    const toSql = new Set<ts.Symbol>();
    for (let grew = true; grew;) {
        grew = false;
        const look = (node: ts.Node) => {
            if (ts.isIdentifier(node) && goesToSql(checker, node, toSql)) {
                const symbol = checker.getSymbolAtLocation(node);
                if (symbol !== undefined && !toSql.has(symbol)) { toSql.add(symbol); grew = true; }
            }
            ts.forEachChild(node, look);
        };
        for (const { path } of modules) {
            const source = program.getSourceFile(join(REPO, path));
            if (source !== undefined) look(source);
        }
    }
    for (const { path } of modules) {
        const source = program.getSourceFile(join(REPO, path));
        if (source === undefined) throw new Error(`${path}: not in the census's program`);
        const at = (node: ts.Node) => {
            const holder = enclosing(node);
            return { holder, fn: holder === null ? '<module>' : nameOf(holder) as string };
        };
        const add = (node: ts.Node, death: Death) => {
            const site = `${path}#${at(node).fn}`;
            sites.set(`${site} ${death}`, { site, death, module: path, function: at(node).fn });
        };
        const refuse = (node: ts.Node, what: string) => {
            unreadable.push(`${path}#${at(node).fn}: ${what}, which the census cannot read (line ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1})`);
        };
        /**
         * A text the module holds: its sites, whatever it is; and what it builds that the census cannot read, where it goes to SQL or
         * names a write in SQL's capitals -- a format's specifiers then holes.
         */
        const readSql = (node: ts.Node, text: string, alone: boolean) => {
            const bound = goesToSql(checker, node, toSql);
            const strict = bound || IN_CAPITALS.test(text);
            if (alone && (bound ? VERB_ALONE : VERB_ALONE_IN_CAPITALS).test(text)) refuse(node, 'a write\'s verb alone, which builds a statement');
            for (const sql of readingsOf(strict ? text.replace(SPECIFIER, HOLE) : text)) {
                const whole = sql.replaceAll(HOLE, '');
                // Where each character of `whole` is in `sql`, its holes and all.
                const place: number[] = [];
                for (let i = 0; i < sql.length; i++) if (sql[i] !== HOLE) place.push(i);
                place.push(sql.length);
                for (const form of forms) {
                    for (const match of whole.matchAll(form.pattern)) {
                        // An INSERT upserts where its statement says DO UPDATE after it, or reads a value it cannot read after its table
                        // with no ON CONFLICT ... DO NOTHING after it.
                        const start = place[match.index] as number;
                        const end = sql.indexOf(';', start);
                        const rest = sql.slice(start, end < 0 ? sql.length : end);
                        const upsert = /\bdo\s+update\b/.test(rest) || (rest.includes(HOLE) && !/\bon\s+conflict\b[^;]*?\bdo\s+nothing\b/.test(rest));
                        if (!form.upsert || upsert || form.death === 'a barrier') add(node, form.death);
                    }
                }
                if (aView.test(whole)) refuse(node, 'a view of a death\'s table, which writes it');
                if (!strict) continue;
                if (BUILT_TABLE.test(sql) || OPEN_AT_THE_END.test(sql)) refuse(node, 'a write whose table is built');
                if (bound && afterAHole.test(sql)) refuse(node, 'a death\'s table after a built word');
                if (WRITE_AT_A_STATEMENT.test(whole) && GLUED.test(sql)) refuse(node, 'a word of a write built across an interpolation');
            }
        };
        const visit = (node: ts.Node) => {
            // The texts: a template whole, a literal not in a chain, a chain of `+` and `.concat`, an array of words, a regular
            // expression's source; each folded as far as the census can.
            if (ts.isTemplateExpression(node)) readSql(node, foldedText(checker, ts.isTaggedTemplateExpression(node.parent) ? node.parent : node) ?? '', false);
            else if ((ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node)) && !inType(node) && !ts.isImportDeclaration(node.parent) && !ts.isExportDeclaration(node.parent)
                && !(ts.isExternalModuleReference(node.parent)) && !inChain(node)) readSql(node, node.text, true);
            if ((isPlus(node) || isConcat(node)) && !inChain(node)) {
                const text = foldedText(checker, node as ts.Expression);
                if (text !== null) readSql(node, text, true);
            }
            if (ts.isArrayLiteralExpression(node)) {
                const words = node.elements.map((e) => (ts.isSpreadElement(e) ? null : foldedText(checker, e)));
                if (words.some((w) => w !== null)) for (const glue of [' ', '']) readSql(node, words.map((w) => w ?? HOLE).join(glue), false);
            }
            if (ts.isRegularExpressionLiteral(node)) readSql(node, node.text.slice(1, node.text.lastIndexOf('/')).replace(/\\/g, ''), false);
            // A dynamic import or a require the compiler cannot resolve; a dynamic import of a module that holds a killer, not awaited.
            if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
                const specifier = node.arguments[0];
                if (specifier === undefined || !ts.isStringLiteralLike(specifier)) refuse(node, 'a module imported by a name the compiler cannot resolve');
                else if (node.expression.kind === ts.SyntaxKind.ImportKeyword && holdsKiller(checker.getAwaitedType(checker.getTypeAtLocation(node)) ?? checker.getTypeAtLocation(node))) {
                    let child: ts.Node = node;
                    while (ts.isParenthesizedExpression(child.parent)) child = child.parent;
                    if (!ts.isAwaitExpression(child.parent)) refuse(node, 'a module that holds a killer imported other than awaited');
                }
            }
            if (ts.isCallExpression(node)) {
                // An upsert, by its builder's type: the table it inserts into, wherever the builder was made.
                if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'onConflictDoUpdate' && inDrizzle(checker.getResolvedSignature(node)?.getDeclaration())) {
                    const named = insertedInto(checker, node.expression.expression);
                    if (named === null) refuse(node, 'an upsert into a table the compiler cannot name');
                    for (const table of (named ?? []).filter(ofCore)) for (const death of drizzleDeaths('insert', table.name, true, DDL)) add(node, death);
                }
                // A table Drizzle could end a delegation by, given to a function that is not Drizzle's: it could write it.
                if (!inDrizzle(checker.getResolvedSignature(node)?.getDeclaration())
                    && node.arguments.some((a) => tablesOfType(checker, a)?.some((t) => ofCore(t) && drizzleTables.has(t.name)) === true)) {
                    refuse(node, 'a death\'s table given to a function that is not Drizzle\'s');
                }
            }
            // Drizzle's writes, the table by its type: by a member's name or a literal key, called on a database or a transaction.
            if (ts.isCallExpression(node)) {
                const callee = node.expression;
                const method = ts.isPropertyAccessExpression(callee) ? callee.name.text
                    : ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression) ? callee.argumentExpression.text : null;
                if (method !== null && DRIZZLE_WRITES.has(method) && node.arguments.length === 1) {
                    const receiver = checker.getTypeAtLocation((callee as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression);
                    if (inDrizzle(checker.getResolvedSignature(node)?.getDeclaration() as ts.Node | undefined)) {
                        const named = tablesOfType(checker, uncast(node.arguments[0] as ts.Expression));
                        if (named === null) refuse(node, `${method === 'delete' ? 'a' : 'an'} ${method} of a table the compiler cannot name`);
                        for (const table of (named ?? []).filter(ofCore)) for (const death of drizzleDeaths(method as 'update' | 'delete' | 'insert', table.name, upserts(node), DDL)) add(node, death);
                    } else if ((receiver.flags & ts.TypeFlags.Any) !== 0) {
                        refuse(node, `${method === 'delete' ? 'a' : 'an'} ${method} on a receiver the compiler cannot type`);
                    }
                }
            }
            // A Drizzle write used as a value -- bound, applied, held --, or reached by a computed member.
            if ((ts.isPropertyAccessExpression(node) && DRIZZLE_WRITES.has(node.name.text) && inDrizzle(checker.getSymbolAtLocation(node.name)?.declarations?.[0]))
                || (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && DRIZZLE_WRITES.has(node.argumentExpression.text)
                    && inDrizzle(checker.getTypeAtLocation(node.expression).getProperty(node.argumentExpression.text)?.declarations?.[0]))) {
                if (!(ts.isCallExpression(node.parent) && node.parent.expression === node)) refuse(node, 'a Drizzle write used as a value');
            }
            if (ts.isElementAccessExpression(node) && !ts.isStringLiteralLike(node.argumentExpression)
                && [...DRIZZLE_WRITES].some((m) => inDrizzle(checker.getTypeAtLocation(node.expression).getProperty(m)?.declarations?.[0]))) {
                refuse(node, 'a Drizzle builder reached by a computed member');
            }
            // A death's table cast to another type.
            if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && !(ts.isTypeReferenceNode(node.type) && node.type.typeName.getText() === 'const')) {
                const from = tablesOfType(checker, node.expression);
                const to = tablesOfType(checker, node);
                const death = from?.some((t) => ofCore(t) && tables.includes(t.name)) === true;
                if (death && JSON.stringify(from) !== JSON.stringify(to)) refuse(node, 'a death\'s table cast to another type');
            }
            // A reference to a declared killer's function, or to what holds one.
            if (ts.isIdentifier(node) && !inType(node)) {
                const parent = node.parent;
                const shorthand = ts.isShorthandPropertyAssignment(parent) && parent.name === node;
                const symbol = shorthand ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
                const declaring = ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent)
                    || ((ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent)) && parent.name === node);
                if (symbol === undefined) {
                    if (killerNames.includes(node.text) && !declaring) refuse(node, `a killer's name the compiler does not resolve, ${node.text}`);
                } else if (isKiller(symbol) && !declaring && !(ts.isPropertyAssignment(parent) && parent.name === node) && !(ts.isMethodDeclaration(parent) && parent.name === node)) {
                    let reach: ts.Node = ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node;
                    while (ts.isParenthesizedExpression(reach.parent)) reach = reach.parent;
                    const call = !shorthand && ts.isCallExpression(reach.parent) && reach.parent.expression === reach;
                    const { holder } = at(node);
                    const method = holder !== null && ts.isMethodDeclaration(holder) ? holder : null;
                    const klass = method !== null && ts.isClassDeclaration(method.parent) ? method.parent : null;
                    references.push({
                        killer: killers.get(resolved(checker, symbol)) as string, module: path, call, how: call ? 'called' : 'referenced as a value',
                        className: klass?.name?.text ?? null, classModule: klass === null ? null : relative(REPO, klass.getSourceFile().fileName),
                        method: method === null ? null : method.name.getText(source),
                        guarded: GUARD.test(method?.body?.statements[0]?.getText(source) ?? ''),
                    });
                } else if (!declaring && (resolved(checker, symbol).flags & VALUES) !== 0 && !(ts.isPropertyAccessExpression(parent) && parent.name === node)
                    && holdsKiller(checker.getTypeAtLocation(node)) && !(ts.isPropertyAccessExpression(parent) && parent.expression === node)) {
                    refuse(node, 'a value that holds a killer, used other than by its members\' names');
                }
            }
            // A killer destructured; a dynamic import's module used whole, or held by a name whose type does not hold the killer.
            if (ts.isObjectBindingPattern(node) && holdsKiller(checker.getTypeAtLocation(node))) refuse(node, 'a killer destructured');
            if (ts.isAwaitExpression(node) && holdsKiller(checker.getTypeAtLocation(node))) {
                let child: ts.Node = node;
                while (ts.isParenthesizedExpression(child.parent)) child = child.parent;
                const by = child.parent;
                if (!(ts.isPropertyAccessExpression(by) && by.expression === child)
                    && !(ts.isVariableDeclaration(by) && by.initializer === child && ts.isIdentifier(by.name) && holdsKiller(checker.getTypeAtLocation(by.name)))) {
                    refuse(node, 'a value that holds a killer, used other than by its members\' names');
                }
            }
            // A computed member of what holds a killer.
            if (ts.isElementAccessExpression(node) && holdsKiller(checker.getTypeAtLocation(node.expression))) {
                const key = node.argumentExpression;
                if (!ts.isStringLiteralLike(key) || killerNames.includes(key.text)) refuse(node, 'a computed member of what holds a killer');
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return { sites: [...sites.values()].sort((a, b) => (a.site < b.site ? -1 : a.site > b.site ? 1 : 0)), references, unreadable: [...new Set(unreadable)] };
}

/** What is wrong with a census against the declaration: an undeclared site, a killer outside the lock, a form it cannot read, a declaration with no site. */
export function faults(found: ReturnType<typeof census>, declared: typeof DECLARED, modules: readonly Module[]): string[] {
    const problems: string[] = [...found.unreadable];
    const sites = new Set(found.sites.map((s) => s.site));
    for (const s of found.sites) {
        const d = declared[s.site];
        if (d === undefined) {
            problems.push(`${s.site}: writes ${s.death}, and the census does not know it: a killer, behind the subject's exclusive lock, or not one, with why`);
            continue;
        }
        if (!d.killer) continue;
        const [, fn] = s.site.split('#') as [string, string];
        if (fn.startsWith(`${SUBJECT_TRANSACTION}.`)) {
            const module = modules.find((m) => m.path === s.module);
            const source = ts.createSourceFile(s.module, module?.text ?? '', ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
            let guarded = false;
            const find = (node: ts.Node) => {
                if (ts.isMethodDeclaration(node) && nameOf(node) === fn) guarded = GUARD.test(node.body?.statements[0]?.getText(source) ?? '');
                ts.forEachChild(node, find);
            };
            find(source);
            if (!guarded || s.module !== SUBJECT_TRANSACTION_MODULE) problems.push(`${s.site}: a killer's step of the subject's transaction that does not start with its guard`);
            continue;
        }
        const refs = found.references.filter((r) => r.killer === s.site);
        if (!refs.some((r) => r.call)) problems.push(`${s.site}: a killer no step of the subject's transaction calls`);
        for (const r of refs) {
            const where = `${r.module}#${r.className ?? ''}${r.className === null ? '' : '.'}${r.method ?? '<function>'}`;
            if (!r.call) problems.push(`${s.site}: a killer referenced as a value in ${where}, which the census cannot follow`);
            else if (r.className !== SUBJECT_TRANSACTION || r.classModule !== SUBJECT_TRANSACTION_MODULE || !r.guarded) {
                problems.push(`${s.site}: a killer called from ${where}, which is no guarded step of the subject's transaction`);
            }
        }
    }
    for (const site of Object.keys(declared)) {
        if (!sites.has(site)) problems.push(`${site}: declared, and no longer a site: take the entry out`);
    }
    return [...new Set(problems)];
}

export const TREE = productModules(REPO);
export const HEAD = 'import { sql, eq } from "drizzle-orm"; import type { Executor } from "../../../../packages/db/src/index.ts"; import type { KillAsked } from "../session/ports.ts";\n';
/** The tree with a module of a test's own, or one of its modules changed. */
export const withModule = (path: string, text: string) => [...TREE.filter((m) => m.path !== path), { path, text }];
/** The faults a module of a test's own brings, each without its site's prefix. */
export const red = (changed: readonly Module[]) => faults(census(changed), DECLARED, changed).map((line) => line.slice(line.indexOf(': ') + 2));
