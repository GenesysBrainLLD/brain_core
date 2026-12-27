// What gate 14 refuses, and what it lets through.
//
// The gate's whole job is to be the thing that cannot be talked round, so the cases that
// matter here are the ones where a table tries to arrive WITHOUT its justification: no
// entry at all, a port that is not one of the frozen ports or names another collection, a
// type outside the closed set, an evidence field filled in with a placeholder, and a type-A
// test that names a file nobody wrote. Each of those is a way the standard, a closed set of types
// each with its evidence, gets quietly downgraded to prose.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import test from 'node:test';
import {
    DDL as DDL_FILE, FROZEN_PORTS, MANIFEST, MIN_EVIDENCE, REQUIRED, TYPES, check, columnsOf, countInWords, tablesInDdl,
} from './check.ts';
import { historyLeftOut } from '../privateDatasets.ts';

const DDL = `-- Generated, not hand-written.
CREATE TABLE "core"."users" (
    "subject" text NOT NULL,
    CONSTRAINT "users_pk" PRIMARY KEY ("subject")
);

CREATE TABLE "core"."projects" (
    "project_id" text NOT NULL,
    "administrators" text[] NOT NULL DEFAULT '{}'::text[],
    CONSTRAINT "projects_pk" PRIMARY KEY ("project_id")
);

CREATE TABLE "core"."project_admins" (
    "project_id" text NOT NULL,
    "subject" text NOT NULL,
    CONSTRAINT "project_admins_pk" PRIMARY KEY ("project_id", "subject")
);
`;

const LONG = 'x'.repeat(MIN_EVIDENCE + 10);

/** A repository with just the two files this gate reads, plus whatever else a case needs. */
function repoWith(manifest: unknown, extra: Record<string, string> = {}): string {
    const dir = mkdtempSync(join(tmpdir(), 'additive-'));
    mkdirSync(join(dir, 'services/core/db'), { recursive: true });
    writeFileSync(join(dir, 'services/core/db/ddl.sql'), DDL);
    writeFileSync(join(dir, 'services/core/db/additive-tables.json'), JSON.stringify(manifest, null, 2));
    for (const [path, body] of Object.entries(extra)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), body);
    }
    return dir;
}

const ok = {
    note: 'test', table_count: 3, port_count: 2, ports: ['projects', 'users'],
    port_sources: { projects: 'projects', users: 'users' },
    additive: [{
        table: 'project_admins', type: 'A', replaces: 'projects.administrators text[]',
        mechanism: LONG, missing_property: LONG, requirement_source: LONG,
        property_test: 'tools/db/identity.sql', supersedes_column: 'projects.administrators',
    }],
};
const TEST_FILE = { 'tools/db/identity.sql': 'exercises project_admins and its foreign key' };

/**
 * The fixture's frozen ports. check() takes the set it holds a port to, as gate 13's
 * accountForErrors takes its gaps, so a schema of three tables does not have to declare the
 * real ones; the real set is held by the tests at the end of this file.
 */
const FROZEN = { projects: 'projects', users: 'users' };

/** The commit whose manifest holds the generator's 76 ports: each frozen pair is one of them, read through git. */
const GENERATED_AT = '81bc7139b74c9eeb982298c05e280a92c234f2f5';

const REPO = process.env.SCHEMA_REPO ?? process.cwd();

/** A copy of this repository's own DDL and type-A test file, beside the manifest given. */
function realRepoWith(manifest: unknown): string {
    return repoWith(manifest, {
        [DDL_FILE]: readFileSync(join(REPO, DDL_FILE), 'utf8'),
        'tools/db/identity.sql': readFileSync(join(REPO, 'tools/db/identity.sql'), 'utf8'),
    });
}

test('the DDL and column readers find what the gate compares', () => {
    assert.deepEqual(tablesInDdl(DDL), ['project_admins', 'projects', 'users']);
    assert.deepEqual(columnsOf(DDL, 'projects'), ['project_id', 'administrators']);
    assert.deepEqual(columnsOf(DDL, 'nonesuch'), []);
});

test('@lesson columnsOf reads a partitioned table to its own end, and the table after it to its own', () => {
    // A partitioned table closes on `) PARTITION BY ...;`, not on `);` alone: a body read to the first `);` runs on into the
    // table after it and counts that table's columns as the partitioned table's own.
    const partitioned = `CREATE TABLE "core"."passage_lexicon" (
    "space_key" text NOT NULL,
    "lexicon" text NOT NULL,
    CONSTRAINT "passage_lexicon_pk" PRIMARY KEY ("space_key")
) PARTITION BY LIST (space_key);

CREATE TABLE "core"."passages" (
    "project_id" text NOT NULL,
    "ordinal" integer NOT NULL,
    "text" text NOT NULL,
    CONSTRAINT "passages_pk" PRIMARY KEY ("project_id", "ordinal")
);
`;
    assert.deepEqual(tablesInDdl(partitioned), ['passage_lexicon', 'passages']);
    assert.deepEqual(columnsOf(partitioned, 'passage_lexicon'), ['space_key', 'lexicon']);
    assert.deepEqual(columnsOf(partitioned, 'passages'), ['project_id', 'ordinal', 'text']);
});

test('a complete type-A declaration passes', () => {
    const dir = repoWith(ok, TEST_FILE);
    assert.deepEqual(check(dir, FROZEN), []);
    rmSync(dir, { recursive: true, force: true });
});

test('a table that is in the schema and in neither list is refused', () => {
    // The case the gate exists for: a table that simply appeared. Unclassified has to be
    // a failure, because if it defaulted to "port" the standard would be opt-in.
    const dir = repoWith({
        ...ok, table_count: 3, port_count: 1, ports: ['users'], port_sources: { users: 'users' },
    }, TEST_FILE);
    const f = check(dir, { users: FROZEN.users });
    assert.equal(f.length, 1, f.join('\n'));
    assert.match(f[0], /neither declared a port nor declared additive.*projects/s);
    rmSync(dir, { recursive: true, force: true });
});

test('a frozen port that names no collection is refused', () => {
    // The other way the standard could be made opt-in: declare the table a port and say
    // nothing else. A frozen port names the collection it was frozen with, and nothing is
    // not that collection.
    const dir = repoWith({
        ...ok, port_sources: { projects: 'projects', users: '' },
    }, TEST_FILE);
    const f = check(dir, FROZEN);
    assert.equal(f.length, 1, f.join('\n'));
    assert.match(f[0], /^users is a frozen port of "users", and port_sources names nothing:/);
    rmSync(dir, { recursive: true, force: true });
});

test('a decomposition qualifies through its parent collection, as it was frozen', () => {
    // A frozen source is compared whole, whatever it says beside the collection's name: the fixture's holds a note.
    const decomposed = { ...FROZEN, users: 'users (decomposed from accounts)' };
    const dir = repoWith({ ...ok, port_sources: decomposed }, TEST_FILE);
    assert.deepEqual(check(dir, decomposed), []);
    rmSync(dir, { recursive: true, force: true });
});

test('a port outside the frozen set is refused, with a source or without, and told to be additive', () => {
    // @lesson -- a gate that asks a port for a source that is not empty, and never for one anything
    // verified, passes a collection that never existed. Here the fixture's additive table moves; this
    // repository's own classification is held to the same further down.
    for (const named of [{ project_admins: 'this_collection_never_existed' }, {}]) {
        const dir = repoWith({
            ...ok, port_count: 3, ports: ['project_admins', 'projects', 'users'],
            port_sources: { ...ok.port_sources, ...named }, additive: [],
        }, TEST_FILE);
        const f = check(dir, FROZEN);
        assert.equal(f.length, 1, f.join('\n'));
        assert.match(f[0], /^1 table\(s\) are declared ports and are not among the 2 ports frozen with their collection/);
        assert.match(f[0], /declare each one additive, with its type, A, B or C, .*: project_admins$/);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a port named after an inherited property is outside the frozen set too', () => {
    // The frozen set is a plain object, and `in` reads its prototype: a port named toString
    // would be "in" it. Membership is Object.hasOwn, as for every table of this repository.
    const dir = repoWith({ ...ok, port_count: 3, ports: ['projects', 'toString', 'users'] }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /are not among the 2 ports frozen with their collection, .*: toString$/m);
    rmSync(dir, { recursive: true, force: true });
});

test('a frozen port keeps the collection it was frozen with', () => {
    // @lesson -- the same mutation needs no new table: a frozen port whose collection is
    // swapped for one that never existed keeps every count of the manifest, and a gate that
    // froze the name alone passed it. The pair is frozen, not only the name.
    const dir = repoWith({
        ...ok, port_sources: { projects: 'projects', users: 'this_collection_never_existed' },
    }, TEST_FILE);
    const f = check(dir, FROZEN);
    assert.equal(f.length, 1, f.join('\n'));
    assert.match(f[0], /^users is a frozen port of "users", and port_sources names "this_collection_never_existed"/);
    rmSync(dir, { recursive: true, force: true });
});

test('a frozen entry whose table is no longer a port fails until the entry is deleted', () => {
    // An entry cannot outlive its port. A port dropped from the schema leaves its entry behind,
    // and an entry left there would let a new table of that name in as a port, with a source
    // collection that is not its own. The same holds for a port declared additive instead.
    const dropped = repoWith(ok, TEST_FILE);
    const f = check(dropped, { ...FROZEN, left_port: 'left_port' });
    assert.equal(f.length, 1, f.join('\n'));
    assert.match(f[0], /^FROZEN_PORTS in tools\/additive\/check\.ts names 1 table\(s\) the manifest no longer declares a port: .*: left_port$/);
    rmSync(dropped, { recursive: true, force: true });

    const reclassified = repoWith({
        ...ok, port_count: 1, ports: ['projects'], port_sources: { projects: 'projects' },
        additive: [...ok.additive, {
            table: 'users', type: 'C', replaces: '', decision: LONG,
            minimality: 'One column, the key: subject, the account\'s id, which a grant, a membership and a project\'s owner name.',
        }],
    }, TEST_FILE);
    const g = check(reclassified, FROZEN);
    assert.equal(g.length, 1, g.join('\n'));
    assert.match(g[0], /no longer declares a port: .*: users$/);
    // The permit beside it: the same reclassification passes once the entry is gone.
    assert.deepEqual(check(reclassified, { projects: FROZEN.projects }), []);
    rmSync(reclassified, { recursive: true, force: true });
});

test('a port declared twice is refused, as an additive table declared twice is, with the count moved or not', () => {
    // @lesson -- red with a port declared twice let through: users listed twice among this repository's ports, port_count moved
    // by one to match, passes and counts users twice, where an additive entry listed twice is refused.
    for (const port_count of [3, 2]) {
        const dir = repoWith({ ...ok, port_count, ports: ['projects', 'users', 'users'] }, TEST_FILE);
        const f = check(dir, FROZEN);
        const counted = port_count === 3 ? [] : [`${MANIFEST} says 2 ports and lists 3`];
        assert.deepEqual(f, [`${MANIFEST}: users: declared a port twice`, ...counted]);
        rmSync(dir, { recursive: true, force: true });
    }
    // The lesson's own case, on this repository's manifest, beside the manifest as committed passing in the same run.
    const real = JSON.parse(readFileSync(join(REPO, MANIFEST), 'utf8')) as { ports: string[]; port_count: number };
    const base = realRepoWith(real);
    assert.deepEqual(check(base), []);
    rmSync(base, { recursive: true, force: true });
    const twice = realRepoWith({ ...real, ports: [...real.ports, 'users'].sort(), port_count: real.port_count + 1 });
    assert.deepEqual(check(twice), [`${MANIFEST}: users: declared a port twice`]);
    rmSync(twice, { recursive: true, force: true });
});

test('port_sources missing entirely is a failure, not a pass', () => {
    const { port_sources: _drop, ...without } = ok;
    const dir = repoWith(without, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /"port_sources" is missing/);
    rmSync(dir, { recursive: true, force: true });
});

test('a type outside the closed set is refused, and the set is the three', () => {
    assert.deepEqual([...TYPES], ['A', 'B', 'C']);
    const dir = repoWith({
        ...ok, additive: [{ ...ok.additive[0], type: 'D' }],
    }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /type "D" is not one of A \| B \| C/);
    rmSync(dir, { recursive: true, force: true });
});

test('every type owes its own evidence, and an empty field is refused', () => {
    for (const type of TYPES) {
        assert.ok(REQUIRED[type].length >= 2, `type ${type} asks for almost nothing`);
    }
    const dir = repoWith({
        ...ok, additive: [{ ...ok.additive[0], requirement_source: '' }],
    }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /requires "requirement_source", which is empty/);
    rmSync(dir, { recursive: true, force: true });
});

test('a placeholder is not evidence', () => {
    // "n/a" satisfies "is the field present"; it is the answer this gate is here to catch.
    const dir = repoWith({
        ...ok, additive: [{ ...ok.additive[0], missing_property: 'n/a' }],
    }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /"missing_property" is 3 characters, under the \d+/);
    rmSync(dir, { recursive: true, force: true });
});

test('type A owes a test that exists and names the table', () => {
    const missing = repoWith(ok);
    assert.match(check(missing, FROZEN).join('\n'), /property_test names tools\/db\/identity\.sql, which is not in this repository/);
    rmSync(missing, { recursive: true, force: true });

    // A file that exists but is about something else. "A test exercises the property" is
    // the clause most easily satisfied with a sentence, so the file has to mention it.
    const wrong = repoWith(ok, { 'tools/db/identity.sql': 'exercises something unrelated' });
    assert.match(check(wrong, FROZEN).join('\n'), /never mentions project_admins, so it is not testing it/);
    rmSync(wrong, { recursive: true, force: true });
});

test('type B needs at least two things to merge', () => {
    const dir = repoWith({
        ...ok,
        additive: [{
            table: 'project_admins', type: 'B', replaces: 'three receipt collections',
            merges: ['accessChanges'], identical_form: LONG,
        }],
    });
    assert.match(check(dir, FROZEN).join('\n'), /needs "merges" to name at least two collections, got 1/);
    rmSync(dir, { recursive: true, force: true });
});

test('a superseded column that was actually dropped is refused', () => {
    // The column is kept, or it is dropped and its entry with it: an entry that names a
    // column the schema does not hold is refused.
    const dir = repoWith({
        ...ok, additive: [{ ...ok.additive[0], supersedes_column: 'projects.gone' }],
    }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /supersedes_column projects\.gone is not in the schema/);
    rmSync(dir, { recursive: true, force: true });
});

test('an entry that outlives its table is refused, the same idiom as the other gates', () => {
    const dir = repoWith({
        ...ok, table_count: 3, port_count: 2,
        additive: [...ok.additive, {
            table: 'deleted_long_ago', type: 'C', replaces: '',
            decision: LONG, minimality: LONG,
        }],
    }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /classified table\(s\) are not in the schema.*deleted_long_ago/s);
    rmSync(dir, { recursive: true, force: true });
});

test('the counts the manifest states about itself are checked', () => {
    const dir = repoWith({ ...ok, table_count: 99 }, TEST_FILE);
    assert.match(check(dir, FROZEN).join('\n'), /says the schema has 99 tables; the DDL creates 3/);
    rmSync(dir, { recursive: true, force: true });
});

test('an absent manifest is a failure, not an exemption', () => {
    const dir = mkdtempSync(join(tmpdir(), 'additive-'));
    mkdirSync(join(dir, 'services/core/db'), { recursive: true });
    writeFileSync(join(dir, 'services/core/db/ddl.sql'), DDL);
    assert.match(check(dir, FROZEN).join('\n'), /is absent: every table in the schema is unclassified/);
    rmSync(dir, { recursive: true, force: true });
});

test('this repository own classification passes the gate', () => {
    assert.deepEqual(check(process.env.SCHEMA_REPO ?? process.cwd()), []);
});

type Classification = {
    table_count: number; port_count: number; ports: string[];
    port_sources: Record<string, string>; additive: Array<{ table: string; minimality?: string }>;
};

test('an additive table of this repository\'s classification moved to its ports is refused, and its ports pass', () => {
    // @lesson -- a manifest that moves a table from additive type C to the ports, with a collection that
    // never existed, reads as classified; without one, as a port with no source. Each is refused, and the
    // permit runs first in the same test -- the committed classification, with its ports, passing the real
    // frozen set -- so the refusals cannot come from a gate refusing all.
    const real = JSON.parse(readFileSync(join(REPO, MANIFEST), 'utf8')) as Classification;
    const base = realRepoWith(real);
    assert.deepEqual(check(base), []);
    assert.equal(real.ports.length, 6);
    rmSync(base, { recursive: true, force: true });

    const moved = {
        ...real, port_count: real.port_count + 1, ports: [...real.ports, 'apps'].sort(),
        additive: real.additive.filter((e) => e.table !== 'apps'),
    };
    assert.equal(moved.additive.length, real.additive.length - 1, 'apps was additive, and the mutation moved it');
    const invented = { ...real.port_sources, apps: 'this_collection_never_existed' };
    for (const port_sources of [invented, real.port_sources]) {
        const dir = realRepoWith({ ...moved, port_sources });
        const f = check(dir);
        assert.equal(f.length, 1, f.join('\n'));
        assert.match(f[0], new RegExp(`are not among the ${real.ports.length} ports .*: apps$`));
        rmSync(dir, { recursive: true, force: true });
    }

    const swapped = realRepoWith({ ...real, port_sources: { ...real.port_sources, users: invented.apps } });
    const g = check(swapped);
    assert.equal(g.length, 1, g.join('\n'));
    assert.match(g[0], /^users is a frozen port of "users", and port_sources names "this_collection_never_existed"/);
    rmSync(swapped, { recursive: true, force: true });
});

test('a type-C minimality opens with its count of columns, the DDL\'s: one too many, one too few and no count are each refused', () => {
    // The count holds the text to its table: a column the table gains moves the DDL's count past the text's, and the entry is red
    // until the text names it. Mutated in this repository's own manifest, on passage_lexicon, a partitioned table, after the
    // manifest as committed passes, so that the refusals cannot come from a gate refusing all.
    const real = JSON.parse(readFileSync(join(REPO, MANIFEST), 'utf8')) as Classification;
    const base = realRepoWith(real);
    assert.deepEqual(check(base), []);
    rmSync(base, { recursive: true, force: true });

    const committed = real.additive.find((e) => e.table === 'passage_lexicon')?.minimality ?? '';
    assert.match(committed, /^Thirteen columns, /);
    const cases: Array<[string, string]> = [
        [committed.replace(/^Thirteen/, 'Fourteen'), '"minimality" counts 14 columns, and the DDL creates the table with 13'],
        [committed.replace(/^Thirteen/, 'Twelve'), '"minimality" counts 12 columns, and the DDL creates the table with 13'],
        [committed.replace(/^Thirteen columns, /, ''),
            '"minimality" does not open with its count of columns in words, as "Six columns", and the DDL creates the table with 13'],
    ];
    for (const [minimality, failure] of cases) {
        const additive = real.additive.map((e) => (e.table === 'passage_lexicon' ? { ...e, minimality } : e));
        const dir = realRepoWith({ ...real, additive });
        assert.deepEqual(check(dir), [`${MANIFEST}: passage_lexicon: ${failure}`]);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a minimality\'s count is read as the number its words name, of any size: a table of fifty columns declared fifty passes, forty-nine is refused by its numbers', () => {
    assert.deepEqual(['one', 'nineteen', 'twenty', 'thirty-four', 'forty-nine', 'fifty', 'ninety-nine', 'one hundred', 'one hundred and two', 'one thousand six hundred']
        .map(countInWords), [1, 19, 20, 34, 49, 50, 99, 100, 102, 1600]);
    for (const text of ['', 'none', 'thirty four', 'twenty-ten', 'ten-one', 'fifty-', 'one hundred and', 'hundred', 'two two', 'and two']) {
        assert.equal(countInWords(text), undefined, JSON.stringify(text));
    }
    const wide = `CREATE TABLE "core"."wide" (\n${Array.from({ length: 50 }, (_, i) => `    "c${i}" text NOT NULL,`).join('\n')}\n    CONSTRAINT "wide_pk" PRIMARY KEY ("c0")\n);\n`;
    const cases = [['Fifty', []], ['Forty-nine', [`${MANIFEST}: wide: "minimality" counts 49 columns, and the DDL creates the table with 50`]]] as const;
    for (const [words, failures] of cases) {
        const manifest = { ...ok, table_count: 4, additive: [...ok.additive, { table: 'wide', type: 'C', replaces: '', decision: LONG, minimality: `${words} columns, ${LONG}` }] };
        const dir = repoWith(manifest, { ...TEST_FILE, [DDL_FILE]: `${DDL}\n${wide}` });
        assert.deepEqual(check(dir, FROZEN), failures, words);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('every frozen pair is one of the pairs in the manifest of the commit that brought it, read through git', (t) => {
    // FROZEN_PORTS says where it comes from, and this holds it there. The freeze may lose a
    // pair, never gain or change one: an entry that is not one of that commit's pairs is a
    // port nothing verified. Read through git, which CI checks out with its whole history; the public one opens after that commit.
    if (historyLeftOut(t, [GENERATED_AT])) return;
    const shown = spawnSync('git', ['-C', REPO, 'show', `${GENERATED_AT}:${MANIFEST}`], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(shown.status, 0, `git show ${GENERATED_AT} failed, so nothing here shows where the frozen `
        + `ports came from -- a shallow clone cannot answer this: ${shown.stderr}`);
    const generated = JSON.parse(shown.stdout) as Classification & { note: string };
    assert.match(generated.note, /^Generated\./, 'that commit holds the generator\'s own emission');
    assert.equal(generated.ports.length, 76);

    const unverified = (frozen: Readonly<Record<string, string>>): string[] => Object.entries(frozen)
        .filter(([t, c]) => !generated.ports.includes(t) || generated.port_sources[t] !== c)
        .map(([t]) => t);
    assert.ok(Object.keys(FROZEN_PORTS).length > 0, 'an empty freeze would pass this by holding nothing');
    assert.deepEqual(unverified(FROZEN_PORTS), []);
    // The comparison sees an invented pair and a swapped collection, in the same run.
    assert.deepEqual(unverified({ ...FROZEN_PORTS, organizations: 'organizations' }), ['organizations']);
    assert.deepEqual(unverified({ ...FROZEN_PORTS, users: 'this_collection_never_existed' }), ['users']);
});
