// What gate 13 can get wrong without a Postgres in the room.
//
// @lesson — psql writes every `ERROR:` to stderr and exits 0 under ON_ERROR_STOP=0, and a
// call that reads stderr only when the command fails sees an empty error list and a clean
// install. The tests below hold the two halves of it: an error line is recognised wherever
// it appears in the stream, and a count that moves is a failure rather than an adjustment.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
    CLUSTER_STATE_SQL, KNOWN_GAPS, SCRATCH_DB, accountForErrors, check, compare,
    errorLines, isVirgin, makePsql, notVirgin, parseCatalog, parseClusterState, parseDdl, runAsService, scramVerifier, unrunFaults,
    type CatalogRow, type ClusterState, type Gap, type Psql, type ServiceRun,
} from './check.ts';
import { KITCHEN_MUTATIONS, REAL_MUTATIONS, type GateOracle } from './oracle-cases.ts';
import { SERVICE_ROLE_CONTROLS, STEP, controlFaults, readReport } from './service-role-cases.ts';
import { readRun, siteName, sqlCensus, type Census, type ScriptCoverage } from './sql-census.ts';

const REPO = join(import.meta.dirname, '../..');

/** The role services/core/db/grants.sql creates, which the gate reads from the file: the tests below hold it to doing so. */
const SERVICE_ROLE = 'svc_core';

const DDL = `-- Emitted from the schema in services/core/src/schema/ by ./tools/emit-ddl.
CREATE TABLE "core"."users" (
    "subject" text NOT NULL,
    CONSTRAINT "users_pk" PRIMARY KEY ("subject"),
    CONSTRAINT "users_subject_chk" CHECK (subject <> '')
);

ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_user_fk"
    FOREIGN KEY ("subject")
    REFERENCES "core"."users" ("subject") ON DELETE CASCADE;
CREATE UNIQUE INDEX "users_subject_uq" ON "core"."users" ("subject");
CREATE INDEX "users_created_at_idx" ON "core"."users" ("created_at");
`;

test('the DDL parser reads each kind of object it will have to find again', () => {
    const d = parseDdl(DDL);
    assert.deepEqual(d.tables, ['users']);
    assert.deepEqual(d.pks, ['users_pk']);
    assert.deepEqual(d.checks, ['users_subject_chk']);
    assert.deepEqual(d.fks, ['memories_user_fk']);
    assert.deepEqual(d.indexes, ['users_created_at_idx', 'users_subject_uq']);
    assert.deepEqual(d.triggers, []);
    // A constraint trigger, as the emitter writes one, is read by its name.
    const t = parseDdl(`${DDL}CREATE CONSTRAINT TRIGGER "users_held" AFTER INSERT ON "core"."users"\n    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)\n    EXECUTE FUNCTION "core"."held"();\n`);
    assert.deepEqual(t.triggers, ['users_held']);
});

test('a commented-out statement is not read as a real one', () => {
    const d = parseDdl(`-- CREATE TABLE "core"."ghost" (\n${DDL}`);
    assert.deepEqual(d.tables, ['users']);
});

test('the real DDL parses to the counts the emitter reports', () => {
    const d = parseDdl(readFileSync(join(REPO, 'services/core/db/ddl.sql'), 'utf8'));
    // The tables the manifest lists under `ports` and the additive ones, each declared with its justification type in
    // services/core/db/additive-tables.json, as tools/additive/check.ts holds them. The split is asserted here rather than the
    // total alone, so that growth by one is growth somebody declared.
    const additive = JSON.parse(
        readFileSync(join(REPO, 'services/core/db/additive-tables.json'), 'utf8'),
    ) as { ports: string[]; additive: Array<{ table: string }> };
    assert.equal(d.tables.length, 68, 'the core schema owns 68 tables');
    assert.equal(new Set(d.tables).size, 68, 'and no name appears twice');
    assert.equal(additive.ports.length, 6, 'the manifest lists 6 tables under ports');
    assert.equal(additive.additive.length, 62, 'and sixty-two tables are declared additive');
    // The constraint triggers, by their names, as the DDL creates them after the deferred keys (deferred-triggers.json): the first stage's
    // fingerprint's and the transition's on a document's row, and on each store of a stage's
    // rows the check of its document's transition; on a Space's row, its partitions of the passages' words and vectors and of the records'
    // vectors made and dropped with it, and its row of the deletion counter; on a vocabulary's unit its project's counts kept; on a document's
    // change row its ticket; and on a project's row, its row of the erasure mark.
    assert.deepEqual(d.triggers, ['clusters_deletion_counter_born', 'clusters_lexicon_gone', 'clusters_lexicon_made', 'document_changes_ticketed_insert',
        'document_changes_ticketed_update', 'documents_fingerprint_insert',
        'documents_fingerprint_update', 'documents_transition_insert', 'documents_transition_update', 'memories_in_a_transition',
        'passages_in_a_transition', 'projects_erasure_mark_born', 'record_participants_in_a_transition', 'table_lines_in_a_transition', 'vocabulary_units_counted_delete',
        'vocabulary_units_counted_insert', 'vocabulary_units_counted_update', 'written_as_one_in_a_transition']);
    assert.ok(d.checks.length > 200, `expected the CHECK constraints to be read, got ${d.checks.length}`);
    assert.ok(d.fks.length > 40, `expected the foreign keys to be read, got ${d.fks.length}`);
    assert.ok(d.indexes.length > 70, `expected the indexes to be read, got ${d.indexes.length}`);
});

test('an ERROR is recognised wherever psql put it in the stream', () => {
    // Exactly the shape psql produces: the file prefix, the message, then context lines
    // that must NOT be counted as separate errors.
    const out = [
        'psql:services/core/db/ddl.sql:14: ERROR:  database "current_database" does not exist',
        'CREATE TABLE',
        'psql:services/core/db/ddl.sql:1236: ERROR:  function core.gone(text) does not exist',
        'LINE 45: ...CHECK (core.gone(co...',
        'HINT:  No function matches the given name and argument types.',
    ].join('\n');
    assert.deepEqual(errorLines(out), [
        'database "current_database" does not exist',
        'function core.gone(text) does not exist',
    ]);
});

test('an error no gap explains is a failure', () => {
    const v = accountForErrors(['relation "core.users" already exists'], []);
    assert.deepEqual(v.unexpected, ['relation "core.users" already exists']);
});

test('a gap count that moved is a failure, in either direction', () => {
    const gap: Gap = {
        matches: /boom/, errors: 2, objects: /^nothing$/, objectCount: 1, reason: 'test',
    };
    assert.equal(accountForErrors(['boom', 'boom'], [gap]).miscounted.length, 0);
    assert.equal(accountForErrors(['boom'], [gap]).miscounted.length, 1);
    assert.equal(accountForErrors(['boom', 'boom', 'boom'], [gap]).miscounted.length, 1);
});

test('a gap that matches nothing fails, so it cannot outlive the defect', () => {
    const gap: Gap = {
        matches: /boom/, errors: 2, objects: /^nothing$/, objectCount: 1, reason: 'test',
    };
    assert.deepEqual(accountForErrors([], [gap]).unmatched, [gap]);
});

test('this repository own gap list is counted and reasoned, every entry', () => {
    // The standard every entry of the list meets, read on each entry however many the list
    // holds, none among them: the tests above and below hold the machinery itself to account
    // against synthetic gaps, so that none of them goes quiet with an empty list.
    for (const g of KNOWN_GAPS) {
        assert.ok(g.errors > 0, `${g.matches} declares no error count`);
        assert.ok(g.objectCount > 0, `${g.matches} declares no object count`);
        assert.ok(g.reason.length > 120, `${g.matches} has no reason worth reading`);
    }
});

test('with no gap declared, a clean install is clean and a dirty one is still reported', () => {
    // The state this repository is in, its gap list empty. It needs saying
    // out loud, because an empty gap list is exactly the shape that makes a check pass by
    // examining nothing: with no gap to match, EVERY error has to come back as unexpected
    // and every declared object has to be in the catalog.
    assert.deepEqual(accountForErrors([], []), { unexpected: [], unmatched: [], miscounted: [] });
    assert.deepEqual(
        accountForErrors(['function core.gone(text) does not exist'], []).unexpected,
        ['function core.gone(text) does not exist'],
        'an error that used to be declared must be unexpected once the entry is gone',
    );

    const declared = parseDdl(DDL);
    const complete: CatalogRow[] = [
        ...declared.tables.map((name) => ({ kind: 'table', name, detail: '' })),
        ...declared.checks.map((name) => ({ kind: 'check', name, detail: '' })),
        ...declared.pks.map((name) => ({ kind: 'pk', name, detail: '' })),
        ...declared.fks.map((name) => ({ kind: 'fk', name, detail: '' })),
        ...declared.indexes.map((name) => ({ kind: 'index', name, detail: '' })),
    ];
    assert.deepEqual(compare(declared, complete, []), []);
    // And one object missing, with nothing left to excuse it, is a failure.
    const short = complete.filter((r) => !(r.kind === 'table' && r.name === declared.tables[0]));
    assert.equal(compare(declared, short, []).length, 1);
});

test('psql noise cannot enter the comparison as an object', () => {
    const rows = parseCatalog([
        'table\tusers\t',
        'NOTICE:  database "x" does not exist, skipping',
        'psql:tools/db/catalog.sql:47: ERROR:  operator is not unique',
        'index\tusers_subject_uq\tusers',
        '',
    ].join('\n'));
    assert.deepEqual(rows.map((r) => r.name), ['users', 'users_subject_uq']);
});

test('a declared object the catalog does not have is reported', () => {
    const rows: CatalogRow[] = [
        { kind: 'table', name: 'users', detail: '' },
        { kind: 'pk', name: 'users_pk', detail: 'core.users' },
        { kind: 'fk', name: 'memories_user_fk', detail: 'core.memories' },
        { kind: 'index', name: 'users_subject_uq', detail: 'users' },
        { kind: 'index', name: 'users_created_at_idx', detail: 'users' },
    ];
    const failures = compare(parseDdl(DDL), rows, []);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /check constraint.*users_subject_chk/);
});

test('an object in the schema that nothing declared is reported too', () => {
    const rows: CatalogRow[] = [
        { kind: 'table', name: 'users', detail: '' },
        { kind: 'table', name: 'left_over', detail: '' },
        { kind: 'pk', name: 'users_pk', detail: 'core.users' },
        { kind: 'check', name: 'users_subject_chk', detail: 'core.users' },
        { kind: 'fk', name: 'memories_user_fk', detail: 'core.memories' },
        { kind: 'index', name: 'users_subject_uq', detail: 'users' },
        { kind: 'index', name: 'users_created_at_idx', detail: 'users' },
    ];
    const failures = compare(parseDdl(DDL), rows, []);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /does not declare.*left_over/);
});

test('a gap accounts for the objects it takes down, and only for those', () => {
    const gap: Gap = {
        matches: /nothing/, errors: 1,
        objects: /^users_subject_chk$/, objectCount: 1, reason: 'test',
    };
    const rows: CatalogRow[] = [
        { kind: 'table', name: 'users', detail: '' },
        { kind: 'pk', name: 'users_pk', detail: 'core.users' },
        { kind: 'fk', name: 'memories_user_fk', detail: 'core.memories' },
        { kind: 'index', name: 'users_subject_uq', detail: 'users' },
        { kind: 'index', name: 'users_created_at_idx', detail: 'users' },
    ];
    assert.deepEqual(compare(parseDdl(DDL), rows, [gap]), []);

    // And the day the gap is closed, the entry itself fails.
    const whole = [...rows, { kind: 'check', name: 'users_subject_chk', detail: 'core.users' }];
    const failures = compare(parseDdl(DDL), whole, [gap]);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /delete the entry/);
});

test('uniqueness is checked even though this schema has no UNIQUE constraint', () => {
    // pg_constraint holds no 'u' row here: the schema's emitter renders uniqueness through
    // Drizzle's uniqueIndex(), so it lands in pg_index. The check must not be able to
    // pass by both sides being empty.
    const noUnique = DDL.replace('CREATE UNIQUE INDEX "users_subject_uq" ON "core"."users" ("subject");\n', '');
    const rows: CatalogRow[] = [
        { kind: 'table', name: 'users', detail: '' },
        { kind: 'pk', name: 'users_pk', detail: 'core.users' },
        { kind: 'check', name: 'users_subject_chk', detail: 'core.users' },
        { kind: 'fk', name: 'memories_user_fk', detail: 'core.memories' },
        { kind: 'index', name: 'users_created_at_idx', detail: 'users' },
    ];
    const failures = compare(parseDdl(noUnique), rows, []);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /no unique index is declared/);
});

test('the escape that has to survive into SQL is in the delivered DDL', () => {
    // @lesson — both escapes reach Postgres as something else when a JavaScript template literal carries
    // them: `\\u0000` becomes the NUL byte, which loses the tables after it, and `\\.` becomes `.`, a
    // literal dot read as "any character". Neither shows in the emitted file; these two assertions do.
    const ddl = readFileSync(join(REPO, 'services/core/db/ddl.sql'), 'utf8');

    assert.ok(
        ddl.includes("held_by ~ '[^\\u0009-\\u000d\\u0020"),
        'the CHECK of who holds a key must reach SQL as the four-hex-digit regex escapes Postgres reads, '
        + 'not as the characters themselves',
    );
    assert.ok(
        ddl.includes("'^schema\\.org/[A-Z]"),
        'the CHECK of a type\'s standard must reach SQL with its backslash: without it the dot matches any character',
    );
    assert.equal(
        // eslint-disable-next-line no-control-regex
        (ddl.match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g) ?? []).length, 0,
        'no raw control byte: a NUL makes psql lose every statement after it',
    );
});

// ------------------------------------------------- the cluster precondition

// @lesson — "installed twice from empty" is a claim about the cluster the gate reaches: with no DATABASE_URL a
// default port, where another Postgres may hold the service role and a scratch database. The gate DROPs both
// before it starts, so on a cluster it did not make it would destroy another's data to reach a false answer:
// its refusal comes before the first DROP, an order only a recorded call list checks -- each case's second
// assertion.

type Call = { dbname: string; args: string[] };

/** The cluster query's answer as psql prints it: one value, on one line. */
const stateOf = (roles: string[] = [], databases: string[] = []): string => JSON.stringify({ roles, databases });

const VIRGIN = stateOf();

/** A psql that answers the cluster query from a script and records everything asked of it. */
function fakePsql(states: string[], record: Call[], teardownCode = 0): Psql {
    let i = 0;
    return (dbname, args) => {
        record.push({ dbname, args });
        if (args.includes(CLUSTER_STATE_SQL)) {
            return { out: states[Math.min(i++, states.length - 1)] ?? '', code: 0 };
        }
        if (args.some((a) => a.startsWith('DROP '))) return { out: 'dropped', code: teardownCode };
        return { out: '1', code: 0 };
    };
}

const DIRTY = stateOf([SERVICE_ROLE], [SCRATCH_DB]);

/** Every DROP the gate issued, in order. */
function drops(record: Call[]): string[] {
    return record.flatMap((c) => c.args.filter((a) => a.startsWith('DROP ')));
}

test('the cluster query is read as one value, and psql noise cannot become a role', () => {
    const state = parseClusterState([
        'NOTICE:  something happened',
        'psql:x.sql:1: ERROR:  nope',
        '{"roles": ["half of a message"]}',
        stateOf(['svc_core'], ['somebody_elses_app', 'genesysbrain_schema_check']),
        '',
    ].join('\n'));
    assert.deepEqual(state, { roles: ['svc_core'], databases: ['genesysbrain_schema_check', 'somebody_elses_app'] });
});

test('a cluster holding nothing initdb did not put there is virgin, anything else is not, and an answer without the value is neither', () => {
    assert.ok(isVirgin(parseClusterState(VIRGIN)!));
    assert.ok(!isVirgin(parseClusterState(stateOf([SERVICE_ROLE]))!));
    assert.ok(!isVirgin(parseClusterState(stateOf([], ['anything']))!));
    // An empty answer is no virgin cluster: a psql that printed nothing must not pass the precondition.
    for (const out of ['', 'NOTICE:  nothing', '1', 'null', '[]', '{"roles": [1], "databases": []}']) {
        assert.equal(parseClusterState(out), undefined, JSON.stringify(out));
    }
    const record: Call[] = [];
    const failures = check(REPO, fakePsql([''], record), 2);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /^could not read the cluster before starting: psql printed no state/);
    assert.deepEqual(drops(record), []);
});

// @lesson — psql's unaligned rows escape no separator: a database whose name holds a tab comes back as three
// fields, which a tab-separated read skips, and the gate would go on to its DROPs and installs on a cluster
// that is not empty. The state is read as one JSON value.
test('a role or a database whose name holds a tab or a newline is refused before the first DROP, and named visibly', () => {
    const record: Call[] = [];
    const failures = check(REPO, fakePsql([stateOf(['somebody\trole'], ['somebody\telses', 'new\nline'])], record), 2);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /is not an empty cluster: it holds role\(s\) "somebody\\trole" and database\(s\) "new\\nline", "somebody\\telses"\. /);
    assert.deepEqual(drops(record), [], 'the gate issued a DROP against a cluster it had already decided it may not use');
});

test('the refusal names what it found, because "not empty" alone gets a gate disabled', () => {
    const message = notVirgin(parseClusterState(DIRTY)!, 'postgresql://x/postgres');
    assert.match(message, /svc_core/);
    assert.match(message, new RegExp(SCRATCH_DB));
    assert.match(message, /postgresql:\/\/x\/postgres/);
});

test('gate 13 refuses a cluster it did not create, and drops nothing on it', () => {
    const record: Call[] = [];
    const failures = check(REPO, fakePsql([DIRTY], record), 0);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /is not an empty cluster/);
    assert.match(failures[0], /svc_core/);
    // The whole point of the ordering: not one destructive statement was sent.
    assert.deepEqual(drops(record), [],
        'the gate issued a DROP against a cluster it had already decided it may not use');
});

test('gate 13 runs on a virgin cluster and gives it back empty', () => {
    const record: Call[] = [];
    // passes = 0 isolates the precondition and the teardown from the install itself.
    assert.deepEqual(check(REPO, fakePsql([VIRGIN], record), 0), []);
    const issued = drops(record);
    assert.ok(issued.some((d) => d.includes(SCRATCH_DB)), `no scratch database dropped: ${issued.join(' / ')}`);
    assert.ok(issued.some((d) => d.includes(SERVICE_ROLE)), `no service role dropped: ${issued.join(' / ')}`);
});

test('a cluster left dirty by the gate itself is a failure, so the next run stays from empty', () => {
    // Virgin going in, dirty coming out: a gate that leaves the role and the scratch
    // database behind makes the next run on the same cluster one not from empty.
    const failures = check(REPO, fakePsql([VIRGIN, DIRTY], []), 0);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.match(failures[0], /was left holding/);
    assert.match(failures[0], /svc_core/);
});

test('a teardown that cannot complete is reported rather than swallowed', () => {
    const failures = check(REPO, fakePsql([VIRGIN], [], 1), 0);
    assert.ok(failures.some((f) => /could not give the cluster back/.test(f)), failures.join(' / '));
});

// ------------------------------------------------- a cluster in memory, and a repository the gate can be green on

type Answer = { out: string; code: number };

/** What catalog.sql answers for the DDL above: each object it declares, once. */
const CATALOG = [
    'table\tusers\t', 'pk\tusers_pk\tcore.users', 'check\tusers_subject_chk\tcore.users',
    'fk\tmemories_user_fk\tcore.memories', 'index\tusers_subject_uq\tusers', 'index\tusers_created_at_idx\tusers',
].join('\n');

/** The file a call runs last: a step's own, after the rows it reads where it reads some (type-contract.sql, its vectors' rows). */
const fileOf = (c: Call): string | undefined => (c.args.includes('-f') ? basename(c.args[c.args.lastIndexOf('-f') + 1] ?? '') : undefined);

/**
 * A psql over a cluster held in memory, recording every call: the cluster query reads it, CREATE DATABASE or DROP changes it, grants.sql
 * creates `roles` and CREATE ROLE refuses one that exists. Every call answers clean, catalog.sql with CATALOG, unless `fault` answers its
 * step in that pass (a file by name, 'the cluster query', other calls by their -c); `client`, another client, makes its step's state first.
 */
function cluster(record: Call[], options: {
    roles?: string[]; fault?: (step: string, pass: number) => Answer | undefined; client?: (step: string, pass: number) => ClusterState | undefined;
} = {}): Psql {
    const roles = new Set<string>();
    const databases = new Set<string>();
    let pass = 0;
    return (dbname, args) => {
        const call = { dbname, args };
        record.push(call);
        const file = fileOf(call);
        if (file === 'ddl.sql') pass += 1;
        const commands = args.filter((_, i) => args[i - 1] === '-c');
        const step = file ?? (args.includes(CLUSTER_STATE_SQL) ? 'the cluster query' : commands.join('; '));
        const other = options.client?.(step, pass);
        for (const role of other?.roles ?? []) roles.add(role);
        for (const database of other?.databases ?? []) databases.add(database);
        const fault = options.fault?.(step, pass);
        if (fault) return fault;
        if (args.includes(CLUSTER_STATE_SQL)) return { out: stateOf([...roles].sort(), [...databases].sort()), code: 0 };
        if (file === undefined) {
            for (const command of commands) {
                const m = /^(CREATE|DROP) (DATABASE|ROLE) (?:IF EXISTS )?"((?:[^"]|"")*)"/.exec(command);
                if (!m) continue;
                const [, verb, kind, quoted = ''] = m;
                const name = quoted.replaceAll('""', '"');
                const set = kind === 'ROLE' ? roles : databases;
                if (verb === 'DROP') set.delete(name);
                else if (set.has(name)) return { out: `ERROR:  database "${name}" already exists`, code: 1 };
                else set.add(name);
            }
            return { out: '1', code: 0 };
        }
        if (file === 'grants.sql') {
            for (const role of options.roles ?? [SERVICE_ROLE]) {
                if (roles.has(role)) return { out: `psql:grants.sql:1: ERROR:  role "${role}" already exists`, code: 3 };
                roles.add(role);
            }
        }
        return { out: file === 'catalog.sql' ? CATALOG : '', code: 0 };
    };
}

/** A grants.sql creating `roles`, each named as the emitter writes it, quoted. */
const grantsOf = (roles: string[]): string => roles.map((role) => `CREATE ROLE "${role.replaceAll('"', '""')}" NOINHERIT LOGIN;\n`).join('');

/** A repository holding the DDL above, `grants` and an index declaring `tables`: all the gate reads besides the cluster. */
function smallRepo(tables: string[] = ['users'], grants = grantsOf([SERVICE_ROLE])): string {
    const dir = mkdtempSync(join(tmpdir(), 'check-schema-'));
    mkdirSync(join(dir, 'services/core/db'), { recursive: true });
    writeFileSync(join(dir, 'services/core/db/ddl.sql'), DDL);
    writeFileSync(join(dir, 'services/core/db/grants.sql'), grants);
    mkdirSync(join(dir, 'index'));
    writeFileSync(join(dir, 'index/table_access.jsonl'), tables.map((table) => `${JSON.stringify({ table, mode: 'define' })}\n`).join(''));
    return dir;
}

/** The census of this repository's repositories, which a run of the gate below is held to. */
const CENSUS = sqlCensus(REPO);

/**
 * The coverage Node would write of a run that ran every function of the census's modules once, but those whose name
 * is in `zero`, which ran never: a function's range, as V8 writes it, under the name it has.
 */
function coverageOf(census: Census, zero: readonly string[] = []): ScriptCoverage[] {
    return census.modules.map((module) => ({
        url: census.urls[module],
        functions: [
            { functionName: '', ranges: [{ startOffset: 0, endOffset: 1 << 24, count: 1 }], isBlockCoverage: true },
            ...census.functions[module].map((f) => ({
                functionName: f.name ?? '', ranges: [{ startOffset: f.start, endOffset: f.end, count: zero.includes(f.label) ? 0 : 1 }], isBlockCoverage: true,
            })),
        ],
    }));
}

/** Writes that coverage in `dir`, as Node writes it there for NODE_V8_COVERAGE. */
function writeCoverage(dir: string, census: Census, zero: readonly string[] = []): void {
    writeFileSync(join(dir, 'coverage-1-1-0.json'), JSON.stringify({ result: coverageOf(census, zero) }));
}

/** A run that writes, when it is measured, the coverage of a run that reached every place of the census, unless it wrote its own. */
const covering = (run: ServiceRun, census: Census): ServiceRun => (url, dir) => {
    const ran = run(url, dir);
    if (dir !== undefined && readdirSync(dir).length === 0) writeCoverage(dir, census);
    return ran;
};

/** check() on a small repository, its index read from there whatever CODEMAP_INDEX names, and the repository removed after. */
function gate(tables: string[] | undefined, psql: Psql, passes: number, oracle?: GateOracle, grants?: string, serviceRun?: ServiceRun,
    census: Census = CENSUS, covered = true): string[] {
    const repo = smallRepo(tables, grants);
    const saved = process.env.CODEMAP_INDEX;
    process.env.CODEMAP_INDEX = join(repo, 'index');
    try {
        return check(repo, psql, passes, oracle, [], serviceRun && (covered ? covering(serviceRun, census) : serviceRun), census);
    } finally {
        if (saved === undefined) delete process.env.CODEMAP_INDEX;
        else process.env.CODEMAP_INDEX = saved;
        rmSync(repo, { recursive: true, force: true });
    }
}

// @lesson — a second service's role, which a schema's grants make, is no name the gate knows: dropped by name,
// svc_core and the scratch database alone, it would survive the reset and the teardown, meet pass 2's CREATE
// ROLE and stay for the next run to refuse. The roles the gate drops are read from grants.sql's CREATE ROLE
// statements, which is how such a role arrives, and no name the file does not create.
test("the gate gives back every role grants.sql creates, a second service's role among them, read from the file's statements", () => {
    const record: Call[] = [];
    const roles = [SERVICE_ROLE, 'svc_other', 'a "quoted"\tname', 'bare_folded'];
    // The emitter's form, a bare name SQL folds to lower case, and a statement commented out.
    const grants = `-- CREATE ROLE "commented_out" LOGIN;\n${grantsOf(roles.slice(0, 3))}CREATE ROLE Bare_Folded LOGIN;\n`;
    assert.deepEqual(gate(undefined, cluster(record, { roles }), 2, undefined, grants), []);
    for (const role of roles) {
        assert.ok(drops(record).includes(`DROP ROLE IF EXISTS "${role.replaceAll('"', '""')}"`), `${role}: never dropped`);
    }
    assert.deepEqual(drops(record).filter((d) => /commented_out|Bare_Folded/.test(d)), [], 'a name the file does not create was dropped');
});

test("a drop the teardown cannot make keeps none of the others from running, and a teardown that cannot read the cluster still drops the gate's own names", () => {
    // One pass, so what runs once the pass has run ddl.sql, the teardown, meets the fault.
    const scratch = `DROP DATABASE IF EXISTS "${SCRATCH_DB}" WITH (FORCE)`;
    assert.deepEqual(gate(undefined, cluster([], { fault: (step, pass) => (step === scratch && pass === 1 ? { out: 'ERROR:  refused', code: 1 } : undefined) }), 1), [
        `could not give the cluster back as it was found: ${scratch}: ERROR:  refused`,
        `the cluster was left holding database(s) ${SCRATCH_DB}: this gate has to give it back the way it found it, or the next run is not from empty either`,
    ]);
    // The third read of the cluster is the teardown's: before the gate, before the pass, then it.
    let reads = 0;
    const unread = cluster([], { fault: (step) => (step === 'the cluster query' && ++reads === 3 ? { out: 'ERROR:  unreadable', code: 1 } : undefined) });
    assert.deepEqual(gate(undefined, unread, 1), ['could not read the cluster before giving it back: ERROR:  unreadable']);
});

// @lesson — a psql that cannot be run is no fault of the schema: the gate's first psql call stands inside
// check()'s own try, so the script's catch around the entry point's import does not take it for one; and a
// throw from the teardown or the read after it, in check()'s finally, would replace every failure before it
// and leave the run's role and database in the cluster with no line saying so.
const GONE = 'no psql on PATH (set GENESYSBRAIN_PSQL): spawnSync /nowhere/psql ENOENT';

/** `psql`, until `gone` holds for a call: from that call on, every call throws, as a psql that is no longer there. */
function vanishing(psql: Psql, gone: (args: string[]) => boolean): Psql {
    let vanished = false;
    return (dbname, args, input) => {
        vanished ||= gone(args);
        if (vanished) throw new Error(GONE);
        return psql(dbname, args, input);
    };
}

test('a psql that cannot be run is reported as itself, before anything is dropped', () => {
    const record: Call[] = [];
    const failures = check(REPO, vanishing(fakePsql([VIRGIN], record), () => true), 2);
    assert.deepEqual(failures, [`gate 13 could not start, so nothing was installed: ${GONE}`]);
    assert.deepEqual(record, [], 'nothing ran');
});

test('a teardown or a read after it that throws is reported, and every failure before it is kept', () => {
    // psql gone after pass 2's grants.sql: the pass stops, and both last steps say why.
    let grants = 0;
    const afterGrants = vanishing(cluster([]), (args) => {
        if (grants === 2) return true;
        if (args.some((a) => a.endsWith('/grants.sql'))) grants += 1;
        return false;
    });
    assert.deepEqual(gate(undefined, afterGrants, 2), [
        `gate 13 stopped: ${GONE}`,
        `could not give the cluster back as it was found: ${GONE}`,
        `could not read the cluster after finishing: ${GONE}`,
    ]);

    // Only the teardown's DROPs throw, the first after the pass has read the catalog: the read after it still runs, and names what was left.
    let installed = false;
    const left = cluster([]);
    const teardownThrows: Psql = (dbname, args, input) => {
        installed ||= args.some((a) => a.endsWith('/catalog.sql'));
        if (installed && args.some((a) => a.startsWith('DROP '))) throw new Error(GONE);
        return left(dbname, args, input);
    };
    assert.deepEqual(gate(undefined, teardownThrows, 1), [
        `could not give the cluster back as it was found: ${GONE}`,
        `the cluster was left holding role(s) ${SERVICE_ROLE} and database(s) ${SCRATCH_DB}: this gate has to give `
            + 'it back the way it found it, or the next run is not from empty either',
    ]);

    // Only the read after the teardown throws, the fourth of the run: the teardown's work stands, and the read says it could not look.
    let reads = 0;
    const record: Call[] = [];
    const given = cluster(record);
    const readThrows: Psql = (dbname, args, input) => {
        if (args.includes(CLUSTER_STATE_SQL) && ++reads === 4) throw new Error(GONE);
        return given(dbname, args, input);
    };
    assert.deepEqual(gate(undefined, readThrows, 1), [`could not read the cluster after finishing: ${GONE}`]);
    assert.equal(drops(record).filter((d) => d.startsWith(`DROP ROLE IF EXISTS "${SERVICE_ROLE}"`)).length, 2, 'the teardown ran before the read that threw');
});

test('gate 13, run as a script, says a missing psql is missing, and an entry point it cannot read is that', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-schema-script-'));
    try {
        const run = (repo: string) => spawnSync(process.execPath, [join(REPO, 'tools/db/check.ts')], {
            encoding: 'utf8',
            timeout: 120_000,
            env: { ...process.env, SCHEMA_REPO: repo, GENESYSBRAIN_PSQL: join(dir, 'psql'), DATABASE_URL: 'postgresql://postgres@127.0.0.1:1/postgres' },
        });
        const noPsql = run(REPO);
        assert.equal(noPsql.status, 1, noPsql.stderr);
        assert.match(noPsql.stderr, /^gate 13 could not start, so nothing was installed: no psql on PATH \(set GENESYSBRAIN_PSQL\): /);
        assert.match(noPsql.stderr, /\n\ncheck-schema: 1 failure\(s\)\n$/);
        const noSchema = run(dir);
        assert.equal(noSchema.status, 1, noSchema.stderr);
        assert.match(noSchema.stderr, /^the oracle could not read the schema's entry point, so nothing was installed: /);
        assert.match(noSchema.stderr, /\n\ncheck-schema: 1 failure\(s\)\n$/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// ------------------------------------------------- the script on stdin, and the oracle's place in the gate

// @lesson -- the oracle hands psql its whole script on stdin, and spawnSync writes `input` only to a piped
// stdin: on an ignored one psql reads nothing, runs nothing and exits 0, so every audit would compare nothing.

test('makePsql hands psql its script on stdin when there is one, and an empty stdin otherwise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-psql-'));
    const bin = join(dir, 'psql');
    writeFileSync(bin, '#!/bin/sh\nprintf "stdin:"\ncat\n');
    chmodSync(bin, 0o755);
    const saved = process.env.GENESYSBRAIN_PSQL;
    process.env.GENESYSBRAIN_PSQL = bin;
    try {
        const psql = makePsql();
        assert.equal(psql('postgres', ['-f', '-'], 'SELECT 1;').out, 'stdin:SELECT 1;');
        assert.equal(psql('postgres', ['-c', 'SELECT 1']).out, 'stdin:', 'no script: psql reads nothing');
    } finally {
        if (saved === undefined) delete process.env.GENESYSBRAIN_PSQL;
        else process.env.GENESYSBRAIN_PSQL = saved;
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- a psql handed DATABASE_URL whole, as an argument, shows the superuser's password in
// the list of processes on a server that asks for one, as CI's does.
test("makePsql hands psql the URL without its password, and the password in PGPASSWORD", () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-psql-'));
    const bin = join(dir, 'psql');
    writeFileSync(bin, '#!/bin/sh\nprintf "args:%s\\n" "$*"\nprintf "PGPASSWORD:%s\\n" "${PGPASSWORD-unset}"\n');
    chmodSync(bin, 0o755);
    const saved = { psql: process.env.GENESYSBRAIN_PSQL, url: process.env.DATABASE_URL, password: process.env.PGPASSWORD };
    const restore = (name: string, value: string | undefined) => (value === undefined ? delete process.env[name] : (process.env[name] = value));
    process.env.GENESYSBRAIN_PSQL = bin;
    delete process.env.PGPASSWORD;
    try {
        process.env.DATABASE_URL = 'postgresql://postgres:s3cr%40t@127.0.0.1:5432/postgres';
        const out = makePsql()('genesysbrain_schema_check', ['-c', 'SELECT 1']).out;
        const args = out.split('\n').find((l) => l.startsWith('args:')) ?? '';
        assert.ok(args !== '' && !args.includes('s3cr'), `the password is in no argument: ${args}`);
        assert.match(out, /^args:-X -q postgresql:\/\/postgres@127\.0\.0\.1:5432\/genesysbrain_schema_check -c SELECT 1$/m);
        assert.match(out, /^PGPASSWORD:s3cr@t$/m, 'the password in the environment, decoded as libpq reads a URL');
        process.env.DATABASE_URL = 'postgresql://postgres@127.0.0.1:5432/postgres';
        assert.match(makePsql()('postgres', []).out, /^PGPASSWORD:unset$/m, 'a URL with no password sets none');
    } finally {
        restore('GENESYSBRAIN_PSQL', saved.psql);
        restore('DATABASE_URL', saved.url);
        restore('PGPASSWORD', saved.password);
        rmSync(dir, { recursive: true, force: true });
    }
});

/** An oracle that records when it is asked, answering with the failures given, for each audit by its number when a function. */
function fakeOracle(record: Call[], audit: string[] | ((call: number) => string[]) = [], controls: string[] = [], throws = false): GateOracle {
    let audits = 0;
    return {
        audit: () => {
            record.push({ dbname: 'oracle', args: ['audit'] });
            if (throws) throw new Error('the oracle broke');
            audits += 1;
            return { failures: typeof audit === 'function' ? audit(audits) : audit, summary: 'audited' };
        },
        controls: () => {
            record.push({ dbname: 'oracle', args: ['controls'] });
            return { failures: controls, summary: 'controlled' };
        },
    };
}

/** Where in the recorded calls a step happened: the first call whose arguments mention `what`. */
const at = (record: Call[], what: string) => record.findIndex((c) => c.args.some((a) => a.includes(what)));

test('the oracle audits each pass right after the grants, and runs its controls once, before the cluster is given back', () => {
    const record: Call[] = [];
    const report: string[] = [];
    check(REPO, fakePsql([VIRGIN], record), 2, fakeOracle(record), report);
    const audits = record.map((c, i) => (c.args[0] === 'audit' ? i : -1)).filter((i) => i >= 0);
    assert.equal(audits.length, 2, 'once per pass');
    assert.ok(at(record, 'grants.sql') < audits[0] && audits[0] < at(record, 'verify.sql'), 'after grants.sql, before the suites write into the database');
    const controls = record.findIndex((c) => c.args[0] === 'controls');
    const lastDrop = record.map((c, i) => (c.args.some((a) => a.startsWith('DROP ROLE')) ? i : -1)).filter((i) => i >= 0).at(-1)!;
    assert.ok(controls > audits[1] && controls < lastDrop, 'the controls after the passes, before the teardown');
    assert.deepEqual(report, ['pass 1: audited', 'pass 2: audited', 'controlled']);
});

// @lesson — "in each pass" is a claim on every pass: pass 1's findings alone would leave a gate green whose
// later passes find something. Two passes, each held to its own.
test("the oracle's findings fail the gate, in each pass, and so does a control that is no longer red", () => {
    const failures = gate(undefined, cluster([]), 2, fakeOracle([], ['oracle: the CHECK x differs'], ['case r1 broken: no longer red']));
    assert.deepEqual(failures, ['pass 1: oracle: the CHECK x differs', 'pass 2: oracle: the CHECK x differs', 'case r1 broken: no longer red']);
});

test('with no pass, the oracle is asked nothing, so the gate stays serverless in these tests', () => {
    const record: Call[] = [];
    assert.deepEqual(check(REPO, fakePsql([VIRGIN], record), 0, fakeOracle(record)), []);
    assert.equal(record.filter((c) => c.dbname === 'oracle').length, 0);
});

test('an oracle that throws still leaves the cluster given back, and says what stopped the gate', () => {
    const record: Call[] = [];
    const failures = check(REPO, fakePsql([VIRGIN], record), 1, fakeOracle(record, [], [], true));
    assert.ok(failures.some((f) => /gate 13 stopped: the oracle broke/.test(f)), failures.join(' / '));
    const lastDrop = record.map((c, i) => (c.args.some((a) => a.startsWith(`DROP ROLE IF EXISTS "${SERVICE_ROLE}"`)) ? i : -1)).filter((i) => i >= 0).at(-1)!;
    assert.ok(lastDrop > record.findIndex((c) => c.args[0] === 'audit'), 'the teardown ran after the failure');
});

// ------------------------------------------------- every step of a pass reaches the verdict

// @lesson — each step of a pass is a psql call and a push of its failure, written out one by one, so
// the failure of one step ignored leaves a gate that no other step shows. Below, a cluster on which
// every step is clean is green, and each step failing alone fails the gate by its own name, in each
// pass it failed in.

const NOT_REPEATABLE = 'the run is not repeatable: the passes did not fail in the same way, which means something survived between them';

/** The files of a pass, in the order the gate runs them. */
const FILE_STEPS = ['ddl.sql', 'grants.sql', 'verify.sql', 'identity.sql', 'deletes.sql', 'stamps.sql', 'principal.sql', 'actors.sql', 'actions.sql', 'lists.sql', 'type-contract.sql', 'value-subjects.sql', 'tags-hold.sql', 'unit-key.sql', 'catalog.sql'];

test('each file of a pass runs once in each pass, on the scratch database, under its ON_ERROR_STOP, in the order of the header', () => {
    const record: Call[] = [];
    assert.deepEqual(gate(undefined, cluster(record), 2, fakeOracle(record)), [], 'every step clean, the gate is green');
    for (const file of FILE_STEPS) {
        const runs = record.filter((c) => fileOf(c) === file);
        assert.equal(runs.length, 2, `${file} runs once a pass`);
        for (const r of runs) {
            assert.equal(r.dbname, SCRATCH_DB, `${file} runs on the database the pass installed`);
            assert.ok(r.args.includes(file === 'ddl.sql' ? 'ON_ERROR_STOP=0' : 'ON_ERROR_STOP=1'), `${file} runs under its ON_ERROR_STOP`);
        }
    }
    const pass = ['ddl.sql', 'grants.sql', 'audit', ...FILE_STEPS.slice(2)];
    assert.deepEqual(record.map((c) => (c.dbname === 'oracle' ? c.args[0] : fileOf(c))).filter((s) => s !== undefined), [...pass, ...pass, 'controls']);
});

/** A step failing alone: the file and its answer, or the oracle's findings, or the index's tables, and the failures it must give. */
type Row = { name: string; failures: string[]; fault?: [file: string, answer: Answer]; audit?: string[]; tables?: string[] };

const red = (file: string): Row => ({
    name: file, fault: [file, { out: `psql:${file}:1: ERROR:  ${file} is red`, code: 3 }], failures: [`${file}: psql:${file}:1: ERROR:  ${file} is red`],
});

const ROWS: Row[] = [
    { name: 'ddl.sql, an error no gap accounts for', fault: ['ddl.sql', { out: 'psql:ddl.sql:3: ERROR:  relation "users" already exists', code: 0 }],
        failures: ['ddl.sql: relation "users" already exists'] },
    ...FILE_STEPS.slice(1).map(red),
    { name: 'step 5, a declared object the catalog does not hold', fault: ['catalog.sql', { out: CATALOG.replace('check\tusers_subject_chk\tcore.users\n', ''), code: 0 }],
        failures: ['1 declared check constraint(s) are not in the catalog: users_subject_chk'] },
    { name: 'step 5, an object of the catalog the DDL does not declare', fault: ['catalog.sql', { out: `${CATALOG}\ntable\tleft_over\t`, code: 0 }],
        failures: ['1 object(s) exist in core that the DDL does not declare: table left_over'] },
    { name: 'step 6, a table of the index the DDL does not create', tables: ['users', 'ghost'],
        failures: ['the index declares 1 table(s) the DDL does not create: ghost'] },
    { name: 'step 6, a table of the DDL the index does not declare', tables: ['ghost'],
        failures: ['the index declares 1 table(s) the DDL does not create: ghost', 'the DDL creates 1 table(s) the index does not declare: users'] },
    { name: 'step 6, an index that declares no table', tables: [], failures: ['the index declares no table, so nothing cross-checks the DDL'] },
    { name: "the oracle's findings", audit: ['oracle: the CHECK x differs'], failures: ['oracle: the CHECK x differs'] },
];

test('every step of a pass fails the gate by its own name, in each pass it fails in, and a pass that alone fails is not repeatable', () => {
    /** The gate's failures with `row`'s fault in the passes given, on a cluster otherwise clean. */
    const run = (row: Row, passes: number[]): string[] => gate(row.tables, cluster([], {
        fault: (file, pass) => (row.fault?.[0] === file && passes.includes(pass) ? row.fault[1] : undefined),
    }), 2, fakeOracle([], (audit) => (passes.includes(audit) ? row.audit ?? [] : [])));
    for (const row of ROWS) {
        assert.deepEqual(run(row, [1, 2]), [...row.failures.map((f) => `pass 1: ${f}`), ...row.failures.map((f) => `pass 2: ${f}`)], `${row.name}, in both passes`);
        // The index is read alike by both passes, so a fault of it cannot be one pass's alone.
        if (row.tables === undefined) {
            assert.deepEqual(run(row, [2]), [...row.failures.map((f) => `pass 2: ${f}`), NOT_REPEATABLE], `${row.name}, in the second pass alone`);
        }
    }
});

// ------------------------------------------------- the canon of the actor kinds

// @lesson — tools/db/principal.sql refuses a list of kinds by name, and a constraint widened by a kind that
// list does not name passes it (`actor_kind IN ('subject', 'Subject')`). tools/db/actors.sql enumerates
// nothing: it holds each actor constraint, whole, to a canon written apart from the schema, and refuses
// anything of the kind in core outside it. Gate 13 runs it on the database it installed, and reports its
// refusal by the file's name and with what the file said, not as an exit code alone.
test('gate 13 holds the actor constraints to their canon, and its refusal names the file and the constraint', () => {
    const canon = join(REPO, 'tools/db/actors.sql');
    const refusal = "ERROR:  actors.sql: 1 disagreement(s) between the canon of the actor kinds and the installed schema:\n"
        + "  ingest_jobs_actor_kind_chk: installed (actor_kind = ANY (ARRAY['subject'::text, 'Subject'::text])), "
        + "canon (actor_kind = 'subject'::text)";
    const record: Call[] = [];
    const psql: Psql = (dbname, args) => {
        record.push({ dbname, args });
        if (args.includes(CLUSTER_STATE_SQL)) return { out: VIRGIN, code: 0 };
        if (args.includes(canon)) return { out: refusal, code: 3 };
        return { out: '', code: 0 };
    };
    const failures = check(REPO, psql, 1);

    const runs = record.filter((c) => c.args.includes(canon));
    assert.equal(runs.length, 1, 'the canon runs once per pass');
    assert.equal(runs[0].dbname, SCRATCH_DB, 'on the database the gate installed the schema into');
    assert.ok(runs[0].args.includes('ON_ERROR_STOP=1'), 'with ON_ERROR_STOP, so its RAISE ends the run with an exit code');
    assert.ok(failures.includes(`pass 1: actors.sql: ${refusal}`), failures.join(' / '));
});

// ------------------------------------------------- what the run did not make

// @lesson — a role or a database another client makes while the gate runs is not the gate's to drop: one
// dropped WITH (FORCE) ends that client's sessions while the gate prints its clean line. The gate drops what
// its own scripts make, and names the rest at the reset that meets it, at the teardown, and after.
const OTHER: ClusterState = { roles: ['other_client_role'], databases: ['other_client_db'] };
const HELD = 'the cluster now holds role(s) other_client_role and database(s) other_client_db, which this run did not make, so the gate leaves it where it is';
const LEFT = 'the cluster was left holding role(s) other_client_role and database(s) other_client_db: this gate has to give it back the way it found it, or the next run is not from empty either';

test("a database and a role another client makes while the gate runs are not the run's: no statement names them, and each step that meets them says so", () => {
    // During pass 1, so the reset before pass 2 meets them first; during pass 2, so the teardown does.
    for (const [during, failures] of [[1, [`pass 2: ${HELD}`, NOT_REPEATABLE, HELD, LEFT]], [2, [HELD, LEFT]]] as const) {
        const record: Call[] = [];
        const psql = cluster(record, { client: (step, pass) => (step === 'ddl.sql' && pass === during ? OTHER : undefined) });
        assert.deepEqual(gate(undefined, psql, 2), failures, `made during pass ${during}`);
        assert.deepEqual(record.flatMap((c) => c.args).filter((a) => a.includes('other_client')), [],
            `made during pass ${during}: a statement named another client's database or role`);
    }
});

test('a role grants.sql makes in a form the gate does not read is not dropped by a guess: it is named, and the gate is red', () => {
    const record: Call[] = [];
    const roles = [SERVICE_ROLE, 'svc_hidden'];
    const grants = `${grantsOf([SERVICE_ROLE])}DO $$ BEGIN EXECUTE 'CREATE ROLE svc_hidden'; END $$;\n`;
    const held = 'the cluster now holds role(s) svc_hidden, which this run did not make, so the gate leaves it where it is';
    assert.deepEqual(gate(undefined, cluster(record, { roles }), 2, undefined, grants), [
        `pass 2: ${held}`,
        'pass 2: grants.sql: psql:grants.sql:1: ERROR:  role "svc_hidden" already exists',
        NOT_REPEATABLE,
        held,
        'the cluster was left holding role(s) svc_hidden: this gate has to give it back the way it found it, or the next run is not from empty either',
    ]);
    assert.deepEqual(drops(record).filter((d) => d.includes('svc_hidden')), []);
});

test('without services/core/db/grants.sql the gate does not start, since it cannot know the roles it may drop', () => {
    const repo = smallRepo();
    rmSync(join(repo, 'services/core/db/grants.sql'));
    const record: Call[] = [];
    try {
        const failures = check(repo, fakePsql([VIRGIN], record), 2);
        assert.equal(failures.length, 1, failures.join(' / '));
        assert.match(failures[0], /^gate 13 could not start, so nothing was installed: ENOENT: .*grants\.sql/);
        assert.deepEqual(record, [], 'psql ran');
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

/** The roles the oracle's controls create, read here apart from the gate: each CREATE ROLE among their statements. */
const CONTROLS_ROLES = [...new Set([...KITCHEN_MUTATIONS, ...REAL_MUTATIONS].flatMap((m) => m.statements)
    .flatMap((s) => /^CREATE ROLE "?([a-z_][a-z0-9_]*)"?/.exec(s)?.[1] ?? []))];

test("a role the oracle's controls create is the run's own: dropped if it outlives them, and never named as another client's", () => {
    assert.ok(CONTROLS_ROLES.length > 0, 'the controls create no role, so this test holds nothing');
    const record: Call[] = [];
    // Controls that leave their roles behind, as a rollback that did not happen would.
    const leaving: GateOracle = {
        audit: () => ({ failures: [], summary: 'audited' }),
        controls: (psql, dbname) => {
            for (const role of CONTROLS_ROLES) psql(dbname, ['-c', `CREATE ROLE "${role}"`]);
            return { failures: [], summary: 'controlled' };
        },
    };
    assert.deepEqual(gate(undefined, cluster(record), 2, leaving), []);
    for (const role of CONTROLS_ROLES) assert.ok(drops(record).includes(`DROP ROLE IF EXISTS "${role}"`), `${role}: never dropped`);
});

// @lesson -- an ACL spelled as text names its grantor: '{svc_core=r/postgres}' fails on a cluster initdb made
// for another superuser (initdb -U gb_admin), where no role postgres exists, and gate 13 would be red for a
// reason of its battery's own. The grantor is read from the catalog, and no statement the controls run names
// the role postgres or spells an ACL as text; a role named in another form (GRANTED BY, OWNER TO, ::regrole)
// is not read here: none is written, and one would be red on CI's cluster, whose superuser is postgres.
test('no statement of the controls spells an ACL as text or names the role postgres: an ACL takes its grantor from the catalog', () => {
    const statements = [...KITCHEN_MUTATIONS, ...REAL_MUTATIONS].flatMap((m) => m.statements)
        .concat(SERVICE_ROLE_CONTROLS.flatMap((c) => [...c.apply(SCRATCH_DB), ...c.restore(SCRATCH_DB)]));
    assert.ok(statements.length > 200, `expected every statement of the controls, got ${statements.length}`);
    // An ACL entry as text, grantee=privileges/grantor; and the name of the superuser of the image CI runs (tools/db/compose.yml).
    const spelled = (s: string) => /=[A-Za-z*]*\/"?[A-Za-z_]/.test(s) || /\bpostgres\b/i.test(s);
    // The rule's controls, in the same run: an ACL that spells the installer's name, the same ACL for another
    // installer, a grant to the default name, and the form that reads its grantor, which passes.
    assert.ok(spelled("UPDATE pg_class SET relacl = '{svc_core=r/postgres}' WHERE oid = 'core.memories_pk'::regclass"));
    assert.ok(spelled("UPDATE pg_class SET relacl = '{svc_core=r/gb_admin}' WHERE oid = 'core.memories_pk'::regclass"));
    assert.ok(spelled('GRANT SELECT ON core.memories TO postgres'));
    assert.ok(!spelled("UPDATE pg_class SET relacl = ARRAY[makeaclitem('svc_core'::regrole, relowner, 'SELECT', false)] WHERE oid = 'core.memories_pk'::regclass"));
    assert.deepEqual(statements.filter(spelled), []);
});

// @lesson — a refusal held at check() level that paired a role with a database leaves green a
// precondition reading only the roles, or only the databases; and a read of the cluster after the teardown
// that fails, or answers no state, must not be dropped unseen.
test('a cluster holding only a database, or only a role, initdb did not create is refused too, and nothing is dropped on it', () => {
    for (const [state, held] of [[stateOf([], ['somebody_elses']), 'database(s) somebody_elses'], [stateOf(['somebody_role'], []), 'role(s) somebody_role']]) {
        const record: Call[] = [];
        const failures = check(REPO, fakePsql([state], record), 2);
        assert.equal(failures.length, 1, failures.join(' / '));
        assert.ok(failures[0].includes(`is not an empty cluster: it holds ${held}. `), failures[0]);
        assert.deepEqual(drops(record), [], `${held}: the gate issued a DROP against a cluster it had already decided it may not use`);
    }
});

test('a read of the cluster that fails or answers no state, before a pass or after the teardown, is reported as itself', () => {
    // A run of one pass reads the cluster four times: before the gate, before the pass, in the teardown, and after it.
    const unreadable = { out: 'ERROR:  unreadable', code: 1 };
    for (const [read, answer, failures] of [
        [2, unreadable, [`pass 1: could not prepare an empty database: could not read the cluster before a pass: ${unreadable.out}`]],
        [4, unreadable, [`could not read the cluster after finishing: ${unreadable.out}`]],
        [4, { out: 'NOTICE:  nothing', code: 0 }, ['could not read the cluster after finishing: psql printed no state: NOTICE:  nothing']],
    ] as const) {
        let reads = 0;
        const psql = cluster([], { fault: (step) => (step === 'the cluster query' && ++reads === read ? answer : undefined) });
        assert.deepEqual(gate(undefined, psql, 1), failures, `read ${read}: ${answer.out}`);
    }
});

// @lesson — JSON.stringify escapes the C0 controls, the quote and the backslash, and nothing else: a name
// after the gate's scratch database with a zero-width space would read as the gate's own, and a DEL, a C1
// control or a bidirectional mark would go out as they are. Each is escaped.
test('a name holding DEL, a C1 control, a zero-width space or a bidirectional mark is printed with each one escaped', () => {
    const [del, nel, zws, rlo] = [0x7f, 0x85, 0x200b, 0x202e].map((code) => String.fromCharCode(code));
    /** The JSON escape of a UTF-16 unit: a backslash, a u, four hex digits. */
    const escaped = (code: number) => ['\\', 'u', code.toString(16).padStart(4, '0')].join('');
    const record: Call[] = [];
    const failures = check(REPO, fakePsql([stateOf([`role${del}`, `role${nel}`], [`${SCRATCH_DB}${zws}`, `${SCRATCH_DB}${rlo}`])], record), 2);
    assert.equal(failures.length, 1, failures.join(' / '));
    assert.ok(failures[0].includes(`it holds role(s) "role${escaped(0x7f)}", "role${escaped(0x85)}" and database(s) `
        + `"${SCRATCH_DB}${escaped(0x200b)}", "${SCRATCH_DB}${escaped(0x202e)}". `), failures[0]);
    assert.match(failures[0], /^[ -~]+$/, 'a character outside printable ASCII reached the message');
    assert.equal(JSON.parse(`"${SCRATCH_DB}${escaped(0x200b)}"`), `${SCRATCH_DB}${zws}`, 'the escape is JSON, and reads back as the name');
    assert.deepEqual(drops(record), []);
});

// @lesson — where the last pass cannot prepare its database, the oracle's controls would run in it all the
// same: twenty lines of 'database does not exist' over the one cause the pass has already given.
test("when the last pass cannot prepare its database, the oracle's controls do not run there, and one line says so", () => {
    const record: Call[] = [];
    const undroppable = `DROP ROLE IF EXISTS "${SERVICE_ROLE}"`;
    const refusal = { out: `ERROR:  role "${SERVICE_ROLE}" cannot be dropped because some objects depend on it`, code: 1 };
    // From pass 1's install on, as a privilege of the role on the maintenance database holds it: pass 2's reset and the teardown meet it.
    const psql = cluster(record, { fault: (step, pass) => (step === undroppable && pass >= 1 ? refusal : undefined) });
    assert.deepEqual(gate(undefined, psql, 2, fakeOracle(record)), [
        `pass 2: could not prepare an empty database: ${undroppable}: ${refusal.out}`,
        NOT_REPEATABLE,
        "the oracle's controls did not run: pass 2 could not prepare the database they run in",
        `could not give the cluster back as it was found: ${undroppable}: ${refusal.out}`,
        `the cluster was left holding role(s) ${SERVICE_ROLE}: this gate has to give it back the way it found it, or the next run is not from empty either`,
    ]);
    assert.equal(record.filter((c) => c.dbname === 'oracle' && c.args[0] === 'controls').length, 0, 'the controls ran on a database that is not there');
});

// ------------------------------------------------- the service's role at work

/** A run of tools/db/service-role.ts that reports every step, those in `red` failed with their SQLSTATE. */
const report = (red: Readonly<Record<string, string | null>> = {}, drop: string[] = []): string => JSON.stringify({
    'service-role': Object.values(STEP).filter((step) => !drop.includes(step))
        .map((step) => (Object.hasOwn(red, step) ? { step, ok: false, ...(red[step] ? { code: red[step] } : {}), message: 'red' } : { step, ok: true })),
});

/** A psql that records each call with its stdin, answering every one as done. */
function recording(record: Array<Call & { input?: string }>, answer: (args: string[], input?: string) => Answer | undefined = () => undefined): Psql {
    return (dbname, args, input) => {
        record.push({ dbname, args, input });
        return answer(args, input) ?? { out: '1', code: 0 };
    };
}

const OWN = { roles: [SERVICE_ROLE], databases: [SCRATCH_DB] };

test("the service's statements run as its role, on the pass's database, with a password given for the run on stdin and taken away after it", () => {
    const record: Array<Call & { input?: string }> = [];
    const urls: string[] = [];
    const run = runAsService(recording(record), (url) => {
        urls.push(url);
        return { out: `a notice\n${report()}\n`, code: 0 };
    }, OWN);
    assert.deepEqual(run.failures, []);
    assert.equal(run.steps?.length, Object.values(STEP).length);
    const url = new URL(urls[0]);
    assert.equal(url.username, SERVICE_ROLE);
    assert.equal(url.pathname, `/${SCRATCH_DB}`);
    assert.match(url.password, /^[0-9a-f]{48}$/, 'a password of its own for the run');
    const [given, taken] = record;
    const sent = /^ALTER ROLE "svc_core" PASSWORD '(SCRAM-SHA-256\$4096:([A-Za-z0-9+/=]+)\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+)';\n$/.exec(given.input ?? '');
    assert.ok(sent, `given on stdin, as its SCRAM verifier: ${given.input}`);
    assert.equal(sent[1], scramVerifier(url.password, Buffer.from(sent[2], 'base64')), "the verifier of the run's password");
    assert.ok(record.every((c) => !c.args.some((a) => a.includes(url.password)) && !c.input?.includes(url.password)), 'the password itself reaches no psql, neither as an argument nor on stdin');
    assert.deepEqual(taken.args, ['-v', 'ON_ERROR_STOP=1', '-c', `ALTER ROLE "${SERVICE_ROLE}" PASSWORD NULL`], 'and taken away after the run');
});

// @lesson -- a password sent to the server as itself stands in the log of a server that logs its
// statements, log_statement = ddl or all.
test("the verifier the server is sent is the one Postgres makes of the same password and salt", () => {
    // Read off pg_authid on Postgres 17.12, password_encryption scram-sha-256, for this password.
    const fromPostgres = 'SCRAM-SHA-256$4096:HqF26jrmYpw5/zRJIM4BxQ==$EVQoVWkpkXSRSndnBYEm0tCKf/QAUqwHFLrvqKWPD3c=:4OolQLQLM/DknHGJfujWjMxiiShT1+8ofzqmZid6fnc=';
    assert.equal(scramVerifier('0123456789abcdef0123456789abcdef0123456789abcdef', Buffer.from('HqF26jrmYpw5/zRJIM4BxQ==', 'base64')), fromPostgres);
    assert.notEqual(scramVerifier('0123456789abcdef0123456789abcdef0123456789abcdef'), fromPostgres, 'a salt of its own each time');
});

test("the password is taken away when the run throws, and is cut from what the gate prints", () => {
    const record: Array<Call & { input?: string }> = [];
    let verifier = '';
    const run = runAsService(recording(record, (args, input) => {
        verifier ||= /PASSWORD '(SCRAM-[^']+)'/.exec(input ?? '')?.[1] ?? '';
        return undefined;
    }), (url) => {
        throw new Error(`spawn failed for a url holding ${new URL(url).password}, after ${verifier}`);
    }, OWN);
    assert.ok(verifier.startsWith('SCRAM-SHA-256$'));
    assert.deepEqual(run.failures, ['tools/db/service-role.ts could not be run: spawn failed for a url holding ***, after ***']);
    assert.ok(record.some((c) => c.args.includes(`ALTER ROLE "${SERVICE_ROLE}" PASSWORD NULL`)));
});

test("a run that reports no steps, a step twice or a step missing fails, and so does a role grants.sql does not make", () => {
    const one = (out: string, code = 0) => runAsService(recording([]), () => ({ out, code }), OWN).failures;
    assert.match(one('Error: boom', 1)[0], /^tools\/db\/service-role\.ts reported no steps \(exit 1\): Error: boom$/);
    assert.match(one(report(), 1)[0], /reported no steps \(exit 1\)/, 'a report with a non-zero exit is no report');
    assert.deepEqual(one(report({}, [STEP.storeReads])), [`the run did not report the step "${STEP.storeReads}"`]);
    const twice = JSON.parse(report()) as Record<string, unknown[]>;
    twice['service-role'].push({ step: STEP.storeReads, ok: true });
    assert.deepEqual(one(JSON.stringify(twice)), [`the run reported the step "${STEP.storeReads}" twice`]);
    assert.deepEqual(runAsService(recording([]), () => ({ out: report(), code: 0 }), { roles: ['svc_other'], databases: [] }).failures,
        [`services/core/db/grants.sql creates no role ${SERVICE_ROLE}, the role the service connects as, so its statements cannot run as it`]);
});

test("each step the service's run finds red fails the pass by its name, in each pass it is red in", () => {
    const record: Call[] = [];
    const red = { [STEP.storeReads]: '42704', [STEP.storeErasure]: '42883' };
    const failures = gate(undefined, cluster(record), 2, fakeOracle(record), undefined, () => ({ out: report(red), code: 0 }));
    const redOf = (pass: number) => [
        `pass ${pass}: ${SERVICE_ROLE}, connected as itself: ${STEP.storeReads}: 42704 red`,
        `pass ${pass}: ${SERVICE_ROLE}, connected as itself: ${STEP.storeErasure}: 42883 red`,
    ];
    assert.deepEqual(failures.filter((f) => f.startsWith('pass ')), [...redOf(1), ...redOf(2)]);
});

test("the service's run comes after the last file of a pass, and its controls once, after the oracle's, each applied before its run and undone after it", () => {
    const record: Array<Call & { input?: string }> = [];
    const runs: number[] = [];
    let applied: string[] = [];
    const psql = cluster(record);
    const recorded: Psql = (dbname, args, input) => {
        const answer = psql(dbname, args, input);
        record[record.length - 1].input = input;
        if (input !== undefined && !input.startsWith('ALTER ROLE')) applied = input.trim().split('\n');
        return answer;
    };
    const measured: Array<string | undefined> = [];
    const failures = gate(undefined, recorded, 2, fakeOracle(record), undefined, (url, dir) => {
        runs.push(record.length);
        const control = SERVICE_ROLE_CONTROLS.find((c) => applied.join('\n') === c.apply(SCRATCH_DB).map((s) => `${s};`).join('\n'));
        applied = [];
        measured.push(dir === undefined ? undefined : control?.id ?? 'a pass');
        if (dir !== undefined) writeCoverage(dir, CENSUS, control?.unrun ?? []);
        return { out: report(control?.red ?? {}), code: 0 };
    });
    assert.deepEqual(failures, [], 'every control red as declared, every pass green');
    assert.equal(runs.length, 2 + SERVICE_ROLE_CONTROLS.length, 'once a pass, and once a control');
    assert.deepEqual(measured.filter((m) => m !== undefined), ['a pass', 'a pass', ...SERVICE_ROLE_CONTROLS.filter((c) => c.unrun !== undefined).map((c) => c.id)],
        'each pass measured, and each control that declares the census, and no other');
    const steps = record.map((c) => (c.dbname === 'oracle' ? c.args[0] : c.input?.startsWith('ALTER ROLE') ? 'password' : c.input !== undefined ? 'control' : fileOf(c)))
        .filter((s) => s !== undefined);
    assert.ok(steps.indexOf('control') > steps.lastIndexOf('controls'), "the controls of the service's run after the oracle's");
    for (const control of SERVICE_ROLE_CONTROLS.filter((c) => c.restore(SCRATCH_DB).length > 0)) {
        const undo = record.findIndex((c) => c.input === `${control.restore(SCRATCH_DB).map((s) => `${s};`).join('\n')}\n`);
        assert.ok(undo > 0, `${control.id} is undone after its run`);
    }
});

// @lesson -- each of the four table privileges the service's statements use is taken away by a control
// of every run: else a step that stopped using SELECT, INSERT or DELETE would stay green, unsaid.
test("each of the four table privileges the service's statements use is taken away by a control of every run, the step that uses it declared red", () => {
    const uses = { UPDATE: STEP.storeErasure, SELECT: STEP.storeReads, INSERT: STEP.write, DELETE: STEP.storeErasure } as const;
    for (const [privilege, step] of Object.entries(uses)) {
        const control = SERVICE_ROLE_CONTROLS.find((c) => c.apply(SCRATCH_DB).some((s) => s.startsWith(`REVOKE ${privilege} ON core.`)));
        assert.ok(control, `a control takes ${privilege} away`);
        assert.equal(control.red[step], '42501', `under it, "${step}" is red with 42501`);
    }
    const insert = SERVICE_ROLE_CONTROLS.find((c) => c.id.includes('INSERT'))!;
    const red = Object.fromEntries(Object.entries(insert.red).filter(([step]) => step !== STEP.write));
    assert.deepEqual(controlFaults(insert, readReport(report(red))!), [`"${STEP.write}" is green, where the control declares it red`]);
});

// @lesson -- a server that refuses the connection answers each statement 42501, the code the five
// refusals pass on: with CONNECT taken away, they would be green while the session is refused.
test("under the control that closes the database, every step is declared red, and the five refusals by their own reading", () => {
    const closed = SERVICE_ROLE_CONTROLS.find((c) => c.apply(SCRATCH_DB).some((s) => s.startsWith('REVOKE CONNECT ON DATABASE')))!;
    assert.ok(closed, 'a control takes CONNECT away');
    assert.deepEqual(Object.keys(closed.red).sort(), Object.values(STEP).sort());
    for (const step of [STEP.dropTable, STEP.createTable, STEP.alterTable, STEP.truncate, STEP.dropSchema]) assert.equal(closed.red[step], null, step);
    assert.equal(closed.red[STEP.session], '42501');
    assert.equal(SERVICE_ROLE_CONTROLS.at(-1)!.id, 'the search path taken from the database', "the search path's comes last");
});

test("a control the service's run is not red under, or red where it declares green, fails the gate by the control's name", () => {
    const control = SERVICE_ROLE_CONTROLS.find((c) => Object.values(c.red).some((code) => code !== null))!;
    const green = gate(undefined, cluster([]), 1, fakeOracle([]), undefined, () => ({ out: report(), code: 0 }));
    for (const step of Object.keys(control.red)) {
        assert.ok(green.includes(`the service's run, under its control "${control.id}": "${step}" is green, where the control declares it red`), step);
    }
    assert.deepEqual(controlFaults(control, readReport(report({ ...control.red, [STEP.session]: '28P01' }))!),
        [`"${STEP.session}" is red, where the control declares it green: 28P01 red`]);
    const otherCode = Object.keys(control.red).find((step) => control.red[step] !== null)!;
    const another = control.red[otherCode] === '42501' ? '42704' : '42501';
    assert.deepEqual(controlFaults(control, readReport(report({ ...control.red, [otherCode]: another }))!),
        [`"${otherCode}" is red with ${another}, where the control declares ${control.red[otherCode]}`]);
});

// ------------------------------------------------- every statement of the repositories, measured

// @lesson -- a run that reaches some of the places where the repositories build a statement lets a privilege only the
// others need be taken from the role with every step green. The census reads every place off the repositories' syntax,
// and a place the run's coverage shows unrun fails each pass by its file and line.
test("a place of the repositories the service's run never reached fails each pass by its file and line", () => {
    const zero = ['lockDocuments'];
    const failures = gate(undefined, cluster([]), 2, fakeOracle([]), undefined, (url, dir) => {
        if (dir !== undefined) writeCoverage(dir, CENSUS, zero);
        return { out: report(), code: 0 };
    });
    const named = CENSUS.sites.filter((s) => zero.includes(s.within));
    assert.equal(named.length, 2, 'the lock of the documents an erasure rewrites builds two statements');
    assert.deepEqual(failures.filter((f) => f.startsWith('pass ')),
        [1, 2].flatMap((pass) => named.map((s) => `pass ${pass}: svc_core, connected as itself, never ran ${siteName(s)}`)));
    assert.match(failures.find((f) => f.startsWith('pass 1: '))!, /^pass 1: svc_core, connected as itself, never ran services\/core\/src\/repositories\/storeErasure\.ts:\d+:\d+, the statement tx\.select in lockDocuments$/);
});

test('a measured run that wrote no coverage fails each pass, and is never read as a run in which every place ran', () => {
    const failures = gate(undefined, cluster([]), 2, fakeOracle([]), undefined, () => ({ out: report(), code: 0 }), CENSUS, false);
    assert.deepEqual(failures.filter((f) => f.startsWith('pass ')),
        [1, 2].map((pass) => `pass ${pass}: the run wrote no coverage, so nothing says which of its statements ran`));
});

test('each measured run writes its coverage in a directory of its own, empty when the run starts and gone once it is read', () => {
    const dirs: string[] = [];
    gate(undefined, cluster([]), 2, fakeOracle([]), undefined, (url, dir) => {
        if (dir !== undefined) {
            assert.deepEqual(readdirSync(dir), [], 'empty when the run starts');
            dirs.push(dir);
        }
        return { out: report(), code: 0 };
    });
    assert.equal(dirs.length, 2 + SERVICE_ROLE_CONTROLS.filter((c) => c.unrun !== undefined).length, 'each pass, and each control that declares the census');
    assert.equal(new Set(dirs).size, dirs.length, 'a directory each');
    assert.deepEqual(dirs.filter((d) => existsSync(d)), [], 'every one removed');
});

test("under the control that declares the census, a place unrun it does not name, or a function it names whose places all ran, fails by the control's name", () => {
    const control = SERVICE_ROLE_CONTROLS.find((c) => c.unrun !== undefined);
    assert.ok(control?.unrun, 'no control declares the census');
    assert.deepEqual(unrunFaults(control, readRun(CENSUS, coverageOf(CENSUS, control.unrun))), [], 'as declared');
    assert.deepEqual(unrunFaults(control, readRun(CENSUS, coverageOf(CENSUS))),
        control.unrun.map((name) => `the census found every place of ${name} run, where the control declares them unrun`));
    assert.deepEqual(unrunFaults(control, readRun(CENSUS, undefined)), ['the run wrote no coverage, so nothing says which of its statements ran'],
        'a run that wrote no coverage is that, and not a run in which every place ran');
    const more = unrunFaults(control, readRun(CENSUS, coverageOf(CENSUS, [...control.unrun, 'PostgresExtractionNodeCatalog.readTextNodes'])));
    assert.deepEqual(more, CENSUS.sites.filter((s) => s.within === 'PostgresExtractionNodeCatalog.readTextNodes')
        .map((s) => `svc_core, connected as itself, never ran ${siteName(s)}, where the control declares it run`));
    const failures = gate(undefined, cluster([]), 1, fakeOracle([]), undefined, () => ({ out: report(), code: 0 }));
    assert.ok(failures.includes(`the service's run, under its control "${control.id}": the census found every place of ${control.unrun[0]} run, where the control declares them unrun`),
        failures.join('\n'));
});

test('every function a control declares unrun builds a statement of the repositories, so no declaration outlives what it names', () => {
    const declared = SERVICE_ROLE_CONTROLS.flatMap((c) => c.unrun ?? []);
    assert.ok(declared.length > 0, 'no control declares the census');
    for (const name of declared) assert.ok(CENSUS.sites.some((s) => s.kind === 'statement' && s.within === name), `${name} builds no statement`);
});

test('a census that finds no statement, or that refuses a module, fails the gate before any pass, and the gate still runs the rest', () => {
    const none: Census = { modules: [], sites: [], forms: [], refusals: [], urls: {}, functions: {} };
    const empty = gate(undefined, cluster([]), 1, fakeOracle([]), undefined, () => ({ out: report(), code: 0 }), none);
    assert.equal(empty[0], 'the census found no SQL site in services/core/src/repositories, so it holds the service\'s run to nothing');
    const refusing: Census = { ...CENSUS, refusals: ['services/core/src/repositories/raw.ts:1:1 imports the driver, whose statements no census of Drizzle\'s methods sees'] };
    const record: Call[] = [];
    const refused = gate(undefined, cluster(record), 1, fakeOracle(record), undefined, () => ({ out: report(), code: 0 }), refusing);
    assert.equal(refused[0], refusing.refusals[0]);
    assert.ok(record.some((c) => c.args[0] === 'audit'), 'and the pass ran after it');
});

test('the pinned server is published on the loopback alone, the address gate 13 and the suites take by default: no other machine reaches its password', () => {
    const compose = readFileSync(join(import.meta.dirname, 'compose.yml'), 'utf8');
    const published = [...compose.matchAll(/^\s*- '([0-9.:]+)'$/gm)].map(([, port]) => port).filter((port) => port?.includes(':'));
    assert.deepEqual(published, ['127.0.0.1:54329:5432']);
});
