// What the census of the repositories' statements reads, and how it reads a run's coverage, without a Postgres.
//
// @lesson -- a run of the service's statements as svc_core that reaches some of the places where the repositories
// build a statement stays green with a privilege taken from the role that only the places it leaves out need. The
// census reads every place off the syntax and
// holds the run's V8 block coverage to it; the tests below hold the two halves: each shape a repository builds a
// statement in is found, with the branches that choose its forms, and a place the coverage shows unrun is named --
// through Node's own coverage of a planted module too, so the offsets V8 writes are seen to be the syntax tree's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    REPOSITORIES, STATEMENT_METHODS, censusOfModule, countAt, readCoverage, readRun, sqlCensus, unrunName,
    type Census, type ScriptCoverage,
} from './sql-census.ts';

const REPO = join(import.meta.dirname, '../..');

/** A module of the repositories, planted: each shape a statement is built in here, and calls that build none. */
const SHAPES = `import { and, eq, sql } from 'drizzle-orm';

export class Repo {
    readonly #db: Executor;
    readonly #tx: Transaction;
    constructor(db: Executor, tx: Transaction) { this.#db = db; this.#tx = tx; }

    async chained(id: string) {
        return await this.#db.select({ id: t.id }).from(t).where(eq(t.id, id));
    }

    async held(lock: boolean) {
        const query = this.#db.select().from(t);
        const rows = lock ? await query.for('share') : await query;
        rows.sort();
        return new Map(rows.map((r) => [r, r])).get('x');
    }

    async raw() {
        await this.#tx.execute(sql\`select 1\`);
        await this.#db.transaction((tx) => tx.execute(sql\`select 2\`));
    }

    async each(ids: string[]) {
        for (const id of ids) await this.#tx['delete'](t).where(eq(t.id, id));
    }

    async upsert(title: string | null) {
        const item = { a: 1 };
        await this.#tx.insert(t).values(item).onConflictDoUpdate({ target: t.id, set: title === null ? item : { ...item, title } });
    }
}

export function chosen(db: Executor, kind: 'a' | 'b') {
    const which = kind === 'a' ? eq(t.a, 1) : eq(t.b, 2);
    const narrowed = and(which, kind === 'a' && eq(t.c, 3));
    return db.select().from(t).where(narrowed);
}
`;

const MODULE = `${REPOSITORIES}/planted.ts`;
const URL_OF = 'file:///planted/planted.ts';

/** A census of one planted module, under a URL of its own. */
function plantedCensus(text: string): Census {
    const own = censusOfModule(MODULE, text);
    return { modules: [MODULE], sites: own.sites, forms: own.forms, refusals: own.refusals, urls: { [MODULE]: URL_OF }, functions: { [MODULE]: own.functions } };
}

/** The coverage V8 would write of the planted module: every function once, but those `zero` names, and each extra block. */
function coverageOf(census: Census, options: { zero?: string[]; blocks?: Array<[number, number, number]>; url?: string; byFunction?: boolean } = {}): ScriptCoverage[] {
    const functions = census.functions[MODULE].map((f) => ({
        functionName: f.name ?? '',
        ranges: [{ startOffset: f.start, endOffset: f.end, count: options.zero?.includes(f.label) ? 0 : 1 }],
        isBlockCoverage: !options.byFunction,
    }));
    const blocks = (options.blocks ?? []).map(([startOffset, endOffset, count]) => ({ functionName: 'block', ranges: [{ startOffset, endOffset, count }], isBlockCoverage: true }));
    // Blocks are written as functions of no source name here: the alignment reads a block's end only when it
    // names one, and a block the test plants ends where no function does.
    return [{ url: options.url ?? URL_OF, functions: [{ functionName: '', ranges: [{ startOffset: 0, endOffset: 1 << 20, count: 1 }], isBlockCoverage: true }, ...functions,
        ...blocks.map((b) => ({ ...b, functionName: '<block>' }))] }];
}

test('the census finds a statement built in each shape a repository writes, the transaction wrapper apart, and no call that builds none', () => {
    const own = censusOfModule(MODULE, SHAPES);
    assert.deepEqual(own.refusals, []);
    assert.deepEqual(own.sites.map((s) => [s.kind, s.callee, s.within]), [
        ['statement', 'this.#db.select', 'Repo.chained'],
        ['statement', 'this.#db.select', 'Repo.held'],
        ['statement', 'this.#tx.execute', 'Repo.raw'],
        ['transaction', 'this.#db.transaction', 'Repo.raw'],
        ['statement', 'tx.execute', 'Repo.raw'],
        ['statement', "this.#tx['delete']", 'Repo.each'],
        ['statement', 'this.#tx.insert', 'Repo.upsert'],
        ['statement', 'db.select', 'chosen'],
    ]);
    const lines = SHAPES.split('\n');
    assert.ok(own.sites.every((s) => lines[s.line - 1].slice(s.column - 1).startsWith(s.callee)), 'each site at its line and column');
    // The forms: the two uses of the statement held in a constant, the two branches of the stamp's set inside the
    // chain, and, through the constants the chain names, the branches that choose the WHERE clause.
    assert.deepEqual(own.forms.map((f) => [f.site.within, f.what, SHAPES.slice(f.offset, f.offset + 12)]), [
        ['Repo.held', 'a use of query, the statement it holds', "query.for('s"],
        ['Repo.held', 'a use of query, the statement it holds', 'query;\n     '],
        ['Repo.upsert', 'the branch where the condition holds', 'item : { ...'],
        ['Repo.upsert', 'the branch where it does not', '{ ...item, t'],
        ['chosen', 'the branch where the condition holds', 'eq(t.a, 1) :'],
        ['chosen', 'the branch where it does not', 'eq(t.b, 2);\n'],
        ['chosen', 'the right of &&', 'eq(t.c, 3));'],
    ]);
});

// @lesson -- the planted shapes called five of the nine methods the census counts, and no branch of ||, ??, an if or a
// switch: the census without update, or without any of those branches, kept every test and gate green. Each name of
// the list is called here, and each kind of branch is planted.
test('the census counts a call of each method of its list, and finds a form in each kind of branch it names', () => {
    const every = `export async function every(db: Executor) {
    await db.select().from(t);
    await db.selectDistinct().from(t);
    await db.selectDistinctOn([t.a]).from(t);
    await db.insert(t).values({ a: 1 });
    await db.update(t).set({ a: 2 });
    await db.delete(t);
    await db.execute(sql\`select 1\`);
    await db.$count(t);
    await db.refreshMaterializedView(v);
}

export function branched(db: Executor, n: number | null, k: 'a' | 'b') {
    const limit = (() => { if (n === null) return 10; return n; })();
    const order = (() => { switch (k) { case 'a': return t.a; default: return t.b; } })();
    return db.select().from(t).where(eq(t.a, 1) || eq(t.b, 2)).limit(limit ?? 5).orderBy(order);
}
`;
    const own = censusOfModule(MODULE, every);
    assert.deepEqual(own.refusals, []);
    const called = own.sites.filter((s) => s.kind === 'statement' && s.within === 'every').map((s) => s.callee.split('.').pop());
    assert.deepEqual(called, [...STATEMENT_METHODS], 'a site for each method of the list, in its order');
    const kinds = own.forms.filter((f) => f.site.within === 'branched').map((f) => f.what);
    for (const kind of ['the right of ||', 'the right of ??', 'the branch where the condition holds', 'a case of the switch']) {
        assert.ok(kinds.includes(kind), `a form of the kind "${kind}", in ${JSON.stringify(kinds)}`);
    }
});

// @lesson -- a repository reaches the driver without importing it, through the database's $client, and a statement sent so
// is no site: the census refuses $client, as it refuses a method of a statement bound, called through call or apply, passed,
// held or destructured, and a call through a key it cannot read.
test('the census refuses the driver reached through $client, a method of a statement taken as a value, and a call through a key it cannot read', () => {
    const own = censusOfModule(MODULE, [
        "export const viaClient = (db: Executor) => (db as unknown as { $client: { unsafe(t: string): unknown } }).$client.unsafe('select 1');",
        'export const tagged = (db: Any) => db.$client`select 1`;',
        'export const bound = (db: Executor) => db.select.bind(db);',
        'export const called = (db: Executor) => db.select.call(db);',
        'export const applied = (db: Executor) => Reflect.apply(db.execute, db, []);',
        'export function held(db: Executor) { const run = db.execute; return run; }',
        'export const passed = (db: Executor, f: (x: unknown) => void) => f(db.update);',
        'export function destructured(db: Executor) { const { execute } = db; return execute; }',
        'export function renamed(db: Executor) { const { transaction: begin } = db; return begin; }',
        'export function computed(db: Any, m: string) { return db[m](); }',
        // The controls: a call is a site, however it is written, and no refusal.
        "export async function direct(db: Executor) { await db.select().from(t); await db['delete'](t); await (db.update)(t).set({}); await db.select!().from(t); }",
        '',
    ].join('\n'));
    const said = own.refusals.map((r) => r.replace(/^[^ ]*:(\d+):\d+ /, '$1 '));
    assert.deepEqual(said, [
        "1 reaches the driver through Drizzle's $client, whose statements no census of Drizzle's methods sees",
        "2 reaches the driver through Drizzle's $client, whose statements no census of Drizzle's methods sees",
        '3 takes select as a value, where the census reads a statement at the call of its method',
        '4 takes select as a value, where the census reads a statement at the call of its method',
        '5 takes execute as a value, where the census reads a statement at the call of its method',
        '6 takes execute as a value, where the census reads a statement at the call of its method',
        '7 takes update as a value, where the census reads a statement at the call of its method',
        '8 takes execute out of its object, where the census reads a statement at the call of its method',
        '9 takes transaction out of its object, where the census reads a statement at the call of its method',
        '10 calls a method through a key the census cannot read',
    ]);
    assert.deepEqual(own.sites.filter((s) => s.within === 'direct').map((s) => s.callee), ['db.select', "db['delete']", '(db.update)', 'db.select!']);
});

test('the census refuses a repository module that imports the driver, whose statements no method of Drizzle builds; a type of it is no statement', () => {
    const own = censusOfModule(MODULE, [
        "import postgres from 'postgres';", "export { default as driver } from 'postgres';", "export const later = () => import('postgres');",
        "import type { Sql } from 'postgres';", "export type { Sql as Client } from 'postgres';", '',
    ].join('\n'));
    const refused = (line: number, column: number) => `${MODULE}:${line}:${column} imports the driver, whose statements no census of Drizzle's methods sees`;
    assert.deepEqual(own.refusals, [refused(1, 1), refused(2, 1), refused(3, 28)]);
});

test("the census reads every module of the repositories but the suites', finds the eighteen transaction wrappers, and a site planted among them", () => {
    const census = sqlCensus(REPO);
    const listed = readdirSync(join(REPO, REPOSITORIES)).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts')).map((n) => `${REPOSITORIES}/${n}`).sort();
    assert.deepEqual(census.modules, listed);
    assert.deepEqual(census.refusals, []);
    // The transactions of the repositories: the subject's lock, a Space's making, a stage of a document's version, the pages of a first stage that brings nothing,
    // the masker's wraps minted, a project's classes written and published, a person's identities erased, a part of a day's batch tested and let go with its day,
    // a step's inputs read in one snapshot and its slice written, what an index's rebuild cut short left dropped, the one a first stage ended without its commit,
    // a deletion's mark, the worker's deletions, a writer's parts, the generations retired and an erasure's reading ahead take, the upkeep's wait for the Spaces
    // being made, an erasure, of a document and of a person from every store of the ingest by document, who fills a type, on every version of it, and a round of
    // the indexes begun: each its sites held together.
    assert.deepEqual(census.sites.filter((s) => s.kind === 'transaction').map((s) => s.within),
        ['PostgresSessionStore.forSubject', 'makeSpace', 'inStageTransaction', 'finishStagePages', 'mintOnce', 'writeClasses',
            'eraseIdentities', 'servePart', 'servePart', 'readStepInputs', 'writeSlice', 'leftoversDropped', 'inTransaction', 'afterSpaces', 'eraseDocument',
            'erasePersonRows', 'setTypeWriters', 'beginRound']);
    assert.ok(census.sites.filter((s) => s.kind === 'statement').length > 0, 'no statement found');
    assert.ok(census.modules.every((m) => census.urls[m]?.startsWith('file:///')), 'each module named as V8 names it');

    // The control: the same modules and two more, one in a directory of its own, each building a statement nothing calls;
    // and a suite and a suite's helper beside them, which the census does not read.
    const dir = mkdtempSync(join(tmpdir(), 'sql-census-'));
    try {
        mkdirSync(join(dir, REPOSITORIES, 'deeper'), { recursive: true });
        mkdirSync(join(dir, REPOSITORIES, 'testing'), { recursive: true });
        for (const m of census.modules) cpSync(join(REPO, m), join(dir, m));
        const plant = "export function planted(db: Executor) {\n    return db.select().from(t);\n}\n";
        writeFileSync(join(dir, REPOSITORIES, 'planted.ts'), plant);
        writeFileSync(join(dir, REPOSITORIES, 'deeper', 'planted.ts'), plant);
        writeFileSync(join(dir, REPOSITORIES, 'planted.test.ts'), 'export const suite = (db: Executor) => db.select();\n');
        writeFileSync(join(dir, REPOSITORIES, 'testing', 'helper.ts'), 'export const helper = (db: Executor) => db.select();\n');
        const more = sqlCensus(dir);
        const deeper = `${REPOSITORIES}/deeper/planted.ts`;
        assert.deepEqual(more.modules, [...census.modules, MODULE, deeper].sort());
        assert.equal(more.sites.length, census.sites.length + 2, 'the two planted sites, and neither the suite nor the helper');
        for (const module of [MODULE, deeper]) {
            const planted = more.sites.find((s) => s.module === module);
            assert.deepEqual(planted && [planted.line, planted.column, planted.callee, planted.within], [2, 12, 'db.select', 'planted'], module);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a place counts the innermost block that holds it, and an offset no block holds ran never', () => {
    const script: ScriptCoverage = { url: URL_OF, functions: [
        { functionName: '', ranges: [{ startOffset: 0, endOffset: 100, count: 1 }], isBlockCoverage: true },
        { functionName: 'f', ranges: [{ startOffset: 10, endOffset: 50, count: 3 }, { startOffset: 20, endOffset: 30, count: 0 }], isBlockCoverage: true },
    ] };
    assert.equal(countAt(script, 5).count, 1);
    assert.equal(countAt(script, 15).count, 3);
    assert.equal(countAt(script, 20).count, 0);
    assert.equal(countAt(script, 30).count, 3, 'a range ends before its end offset');
    assert.equal(countAt(script, 100).count, 0);
});

test('the census reads a run: every place run, a function never called, a branch never taken, a module never loaded', () => {
    const census = plantedCensus(SHAPES);
    assert.deepEqual(readRun(census, coverageOf(census)), { unrun: [], faults: [] });

    const never = readRun(census, coverageOf(census, { zero: ['Repo.held', 'chosen'] }));
    assert.deepEqual(never.faults, []);
    assert.deepEqual(never.unrun.map(unrunName), [
        `${MODULE}:13:23, the statement this.#db.select in Repo.held`,
        `${MODULE}:37:12, the statement db.select in chosen`,
        `${MODULE}:14:35, a use of query, the statement it holds, a form of the statement at :13 in Repo.held`,
        `${MODULE}:14:62, a use of query, the statement it holds, a form of the statement at :13 in Repo.held`,
        `${MODULE}:35:34, the branch where the condition holds, a form of the statement at :37 in chosen`,
        `${MODULE}:35:47, the branch where it does not, a form of the statement at :37 in chosen`,
        `${MODULE}:36:49, the right of &&, a form of the statement at :37 in chosen`,
    ]);

    // V8 writes a branch not taken as a block of count 0, from its ':' to its end.
    const plain = census.forms.find((f) => f.what.startsWith('a use') && SHAPES.slice(f.offset, f.offset + 6) === 'query;')!;
    const branch = readRun(census, coverageOf(census, { blocks: [[plain.offset - 2, plain.offset + 5, 0]] }));
    assert.deepEqual(branch.unrun.map(unrunName), [`${MODULE}:14:62, a use of query, the statement it holds, a form of the statement at :13 in Repo.held`]);

    const away = readRun(census, coverageOf(census, { url: 'file:///elsewhere/planted.ts' }));
    assert.equal(away.unrun.length, census.sites.length + census.forms.length, 'a module the run never loaded ran nothing');
});

test('a run that wrote no coverage, coverage that does not line up with the source, and coverage by function are red, never read as run', () => {
    const census = plantedCensus(SHAPES);
    assert.deepEqual(readRun(census, undefined).faults, ['the run wrote no coverage, so nothing says which of its statements ran']);

    const shifted = coverageOf(census).map((s) => ({ ...s, functions: s.functions.map((f) => ({ ...f, ranges: f.ranges.map((r) => (f.functionName === 'chained' ? { ...r, endOffset: r.endOffset + 7 } : r)) })) }));
    const off = readRun(census, shifted);
    assert.equal(off.faults.length, 1);
    assert.match(off.faults[0], /^the coverage of services\/core\/src\/repositories\/planted\.ts does not line up with its source, so no count of it can be read: V8 places chained at \[\d+, \d+\)/);

    const whole = readRun(census, coverageOf(census, { byFunction: true }));
    assert.ok(whole.faults.length > 0 && whole.faults.every((f) => f.includes('counts its function, not its blocks')), whole.faults.join('\n'));
});

test("Node's own coverage of a planted run lines up with the census: what ran is run, what did not is named", () => {
    const dir = mkdtempSync(join(tmpdir(), 'sql-census-node-'));
    try {
        mkdirSync(join(dir, REPOSITORIES), { recursive: true });
        writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n');
        // Types, a non-ASCII character among them and one outside the Basic Multilingual Plane, which the stripping
        // must keep the offsets of; and a statement in a function the run never calls.
        writeFileSync(join(dir, REPOSITORIES, 'planted.ts'), [
            "type Label = 'caf\u00e9 \u{1F600}';",
            'type Db = { select: () => { from: (t: string) => { for: (m: string) => Promise<string[]> } & Promise<string[]> } };',
            'export async function read(db: Db, lock: boolean): Promise<string[]> {',
            "    const query = db.select().from('t');",
            "    return lock ? await query.for('share') : await query;",
            '}',
            'export async function never(db: Db): Promise<string[]> {',
            "    return await db.select().from('u');",
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(dir, 'drive.ts'), [
            "import { read } from './services/core/src/repositories/planted.ts';",
            "const done = Object.assign(Promise.resolve(['x']), { for: (_m: string) => Promise.resolve(['y']) });",
            'const db = { select: () => ({ from: (_t: string) => done }) };',
            'console.log((await read(db, true)).join(","));',
            '',
        ].join('\n'));
        const coverage = join(dir, 'coverage');
        const run = spawnSync(process.execPath, [join(dir, 'drive.ts')], { encoding: 'utf8', timeout: 120_000, env: { ...process.env, NODE_V8_COVERAGE: coverage } });
        assert.equal(run.status, 0, run.stderr);
        assert.equal(run.stdout.trim(), 'y');
        const reading = readRun(sqlCensus(dir), readCoverage(coverage));
        assert.deepEqual(reading.faults, []);
        assert.deepEqual(reading.unrun.map(unrunName), [
            `${MODULE}:8:18, the statement db.select in never`,
            `${MODULE}:5:52, a use of query, the statement it holds, a form of the statement at :4 in read`,
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
