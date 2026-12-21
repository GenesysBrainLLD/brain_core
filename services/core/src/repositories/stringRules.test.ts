// What the schema admits where its writers trim a string or count its length: a project's and a Space's name, of a minimum in UTF-16 units,
// an app's and a key's name, of a maximum, and a session's and a barrier's subject, not blank by trim()'s class, are each held to their
// rule, written below, on the same values -- trim()'s class, characters outside the basic plane, each bound, every code point a text
// column holds --: the CHECK refuses exactly what its rule refuses, and by its name, but for what is declared: a maximum, which it counts
// in code points and the contract, refusing first, in UTF-16 units. A project's and a Space's rule is the creation's
// (packages/surface/src/schemas/projects.ts), an app's and a key's their contract (packages/surface/src/schemas/keys.ts), a subject's the
// identity port's (packages/auth-server/src/verifiedSubject.ts). Needs a server (testing/scratchDatabase.ts).
// @lesson -- btrim() is no trim(): no CHECK admits a blank of U+00A0 its rule refuses; a minimum counts UTF-16 units, as its rule does.
// @lesson -- a maximum a CHECK counts in code points is held to the contract that counts UTF-16 units: wider by astral characters alone.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PgDialect } from 'drizzle-orm/pg-core';
import { ApiKeyCreate, AppCreate, AppUpdate } from '../../../../packages/surface/src/schemas/keys.ts';
import { atLeastUnits } from '../schema/columns.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

/** The least a project's name and a Space's may be: 3 UTF-16 units, kept as given. */
const name = (v: string) => v.length >= 3;
/** An app's name and a key's, each by the contract its route parses before it writes: 1 to 100 UTF-16 units, kept as given. */
const appName = (v: string) => AppCreate.shape.name.safeParse(v).success;
const keyName = (v: string) => ApiKeyCreate.shape.name.safeParse(v).success;
/** The declared difference of those two: more than 100 UTF-16 units and at most 100 code points, which characters outside the basic plane alone make. */
const pastUnits = (v: string) => v.length > 100 && [...v].length <= 100;
/**
 * The identity port's rule for a subject, the only one its session's writer runs: `sub.trim().length === 0` refused
 * (packages/auth-server/src/verifiedSubject.ts), and nothing about its length or its characters besides.
 */
const verifiedSubject = (v: string) => v.trim().length !== 0;

/** The characters String.prototype.trim removes, read off the engine over every code point. */
const TRIMMED: number[] = [];
for (let cp = 0; cp <= 0x10ffff; cp++) if (String.fromCodePoint(cp).trim() === '') TRIMMED.push(cp);
/** U+0001..U+001F and U+007F: U+0000 no text can hold. */
const CONTROLS = [...Array.from({ length: 31 }, (_, i) => i + 1), 0x7f];
/** Characters beside the class that trim() keeps: NEL, the Mongolian vowel separator, a zero width space. */
const KEPT = [0x85, 0x180e, 0x200b];
const ASTRAL = ['\u{10000}', '\u{1F600}', '\u{10FFFF}'];
/** A value every rule admits, the probes' own. */
const BASE = 'probe-value';

const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
/** A value as a failure shows it: printable ASCII as itself, every other character by its code point. */
const shown = (v: string) => {
    const text = (part: string) => [...part].map((c) => (/^[ -~]$/.test(c) ? c : `<${hex(c.codePointAt(0)!)}>`)).join('');
    return v.length > 40 ? `"${text([...v].slice(0, 12).join(''))}"... (${v.length} UTF-16 units, ${[...v].length} code points)` : `"${text(v)}"`;
};

/** The values built to cross each term of each rule. */
function crossing(): string[] {
    const out = new Set<string>(['', ' ', '   ', 'a', 'ab', 'abc', ' ab', 'ab ', ' a ', '\u00a0ab', BASE]);
    const around = (c: string) => [c, c + c, c + c + c, c + BASE, BASE + c, c + BASE + c, BASE.slice(0, 5) + c + BASE.slice(5)];
    for (const cp of [...TRIMMED, ...KEPT, ...CONTROLS]) for (const v of around(String.fromCodePoint(cp))) out.add(v);
    for (const c of ASTRAL) for (const v of [...around(c), c + 'x', 'x' + c]) out.add(v);
    // Two characters of the class, or of those beside it, together inside a value.
    for (const a of [...TRIMMED, ...KEPT]) for (const b of [...TRIMMED, ...KEPT]) out.add(BASE.slice(0, 5) + String.fromCodePoint(a, b) + BASE.slice(5));
    // Lengths at and past each bound, in UTF-16 units and in code points.
    for (const n of [1, 2, 3, 4, 49, 50, 51, 99, 100, 101]) for (const v of ['x'.repeat(n), ' '.repeat(n), 'x'.repeat(n - 1) + '\u{1F600}', '\u{1F600}'.repeat(n)]) out.add(v);
    // Characters outside the basic plane beside others, to either side of each minimum in UTF-16 units: two units each.
    for (let k = 1; k <= 2; k++) for (let m = 0; m <= 4; m++) if ([2, 3, 4].includes(2 * k + m)) {
        out.add('\u{1F600}'.repeat(k) + 'x'.repeat(m));
        out.add('x'.repeat(m) + '\u{10FFFF}'.repeat(k));
    }
    return [...out];
}

/** A constraint, the column a probe changes, and the values it gives the others the constraint reads. */
type Probe = {
    label: string; table: string; constraint: string; column: string; others: Record<string, string>;
    rule: (v: string) => boolean;
    /** What the constraint admits beyond its rule, all of it and nothing else. */
    declared: (v: string) => boolean;
    /** Whose rule a failure names. */
    by: string;
};
const none = () => false;
const PROBES: Probe[] = [
    { label: "a project's name", table: 'projects', constraint: 'projects_project_name_min', column: 'project_name', others: {}, rule: name, declared: none, by: "the creation's rule" },
    { label: "a Space's name", table: 'clusters', constraint: 'clusters_cluster_name_min', column: 'cluster_name', others: {}, rule: name, declared: none, by: "the creation's rule" },
    { label: "an app's name", table: 'apps', constraint: 'apps_name_chk', column: 'name', others: {}, rule: appName, declared: pastUnits, by: "the app's contract" },
    { label: "a key's name", table: 'api_keys', constraint: 'api_keys_name_chk', column: 'name', others: {}, rule: keyName, declared: pastUnits, by: "the key's contract" },
    { label: "a session's subject", table: 'authentication_sessions', constraint: 'authentication_sessions_subject_chk',
        column: 'subject', others: {}, rule: verifiedSubject, declared: none, by: "the identity port's rule" },
    { label: "a barrier's subject", table: 'authentication_barriers', constraint: 'authentication_barriers_subject_chk',
        column: 'subject', others: {}, rule: verifiedSubject, declared: none, by: "the identity port's rule" },
];

/** A constraint as the catalog prints it, after checking that it reads no column the probe does not supply. */
async function expressionOf(p: Probe): Promise<string> {
    const rows = await s.sql<{ expr: string; reads: string[]; wholeRow: boolean }[]>`
        SELECT pg_get_expr(k.conbin, k.conrelid) AS expr, 0 = ANY (k.conkey) AS "wholeRow",
               ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
                     ORDER BY a.attname COLLATE "C") AS reads
        FROM pg_constraint k
        WHERE k.conrelid = ${`core.${p.table}`}::regclass AND k.conname = ${p.constraint} AND k.contype = 'c'`;
    assert.equal(rows.length, 1, `${p.constraint} on ${p.table}: no such CHECK`);
    assert.ok(!rows[0].wholeRow, `${p.constraint} reads the whole row, which a probe cannot supply`);
    assert.deepEqual(rows[0].reads, [p.column, ...Object.keys(p.others)].sort(), `${p.constraint}: the columns it reads`);
    return rows[0].expr;
}

/** The probe's row over `v.value`, kept when its constraint refuses it: a CHECK refuses a row only by being false. */
const refusing = (p: Probe, expr: string) => `CROSS JOIN LATERAL (SELECT v.value AS ${p.column}${Object.entries(p.others)
    .map(([c, x]) => `, '${x}'::text AS ${c}`).join('')}) AS probe WHERE NOT ((${expr}) IS NOT FALSE)`;

/** The values of `values` the probe's constraint refuses, by their index. */
async function refusedOf(p: Probe, values: readonly string[]): Promise<Set<number>> {
    const expr = await expressionOf(p);
    const rows = await s.sql.unsafe(
        `SELECT v.i::int AS i FROM jsonb_array_elements_text($1::text::jsonb) WITH ORDINALITY AS v(value, i) ${refusing(p, expr)}`,
        [JSON.stringify(values)]);
    return new Set(rows.map((r) => Number(r.i) - 1));
}

/** Where a code point stands in a value of the sweep, in JavaScript and in SQL. */
const POSITIONS = ['alone', 'first', 'last', 'inside'] as const;
type Position = (typeof POSITIONS)[number];
const placed = (pos: Position, c: string) => (pos === 'alone' ? c : pos === 'first' ? c + 'x' : pos === 'last' ? 'x' + c : 'x' + c + 'x');
const PLACED_SQL = "CASE p.pos WHEN 'alone' THEN chr(cp) WHEN 'first' THEN chr(cp) || 'x' WHEN 'last' THEN 'x' || chr(cp) ELSE 'x' || chr(cp) || 'x' END";
const SWEPT_SQL = `(VALUES ('alone'), ('first'), ('last'), ('inside')) AS p(pos)
    CROSS JOIN LATERAL (SELECT cp, ${PLACED_SQL} AS value FROM generate_series(1, 1114111) cp WHERE cp NOT BETWEEN 55296 AND 57343) AS v`;
/** The code points of the sweep, in order: U+0000 no text holds, and a surrogate is no character. */
const SWEPT: number[] = [];
for (let cp = 1; cp <= 0x10ffff; cp++) if (cp < 0xd800 || cp > 0xdfff) SWEPT.push(cp);

/**
 * Code points in maximal runs of consecutive ones, as `position U+lo..U+hi`: the sweep's answer in this form is a few
 * rows where a set would be a million, and the same set gives the same runs on both sides.
 */
function runs(pos: Position, cps: readonly number[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < cps.length;) {
        let j = i;
        while (j + 1 < cps.length && cps[j + 1] === cps[j] + 1) j++;
        out.push(`${pos} ${hex(cps[i])}..${hex(cps[j])}`);
        i = j + 1;
    }
    return out;
}
/** The runs of the sweep's code points a query's rows select, the query given the sweep's rows. */
async function sweptRuns(selected: string): Promise<string[]> {
    const rows = await s.sql.unsafe(`SELECT pos, min(cp)::int AS lo, max(cp)::int AS hi FROM (
            SELECT p.pos, v.cp, v.cp - row_number() OVER (PARTITION BY p.pos ORDER BY v.cp) AS run FROM ${SWEPT_SQL} ${selected}) r
        GROUP BY pos, run ORDER BY array_position(ARRAY['alone', 'first', 'last', 'inside'], pos), lo`, []);
    return rows.map((r) => `${r.pos} ${hex(Number(r.lo))}..${hex(Number(r.hi))}`);
}
/** The runs of the sweep's code points a predicate on the placed value selects, as JavaScript answers it. */
const ruleRuns = (selects: (v: string, pos: Position) => boolean) =>
    POSITIONS.flatMap((pos) => runs(pos, SWEPT.filter((cp) => selects(placed(pos, String.fromCodePoint(cp)), pos))));

/** That the database is asked about the same values, in the same order, as the rules: by their count and digest. */
async function sameSweep(): Promise<void> {
    const digest = createHash('md5');
    let asked = 0;
    for (const pos of POSITIONS) for (const cp of SWEPT) { digest.update(placed(pos, String.fromCodePoint(cp)) + '\n'); asked++; }
    const [domain] = await s.sql.unsafe(`SELECT count(*) AS n,
        md5(string_agg(v.value || chr(10), '' ORDER BY array_position(ARRAY['alone', 'first', 'last', 'inside'], p.pos), v.cp)) AS digest
        FROM ${SWEPT_SQL}`, []);
    assert.deepEqual([Number(domain.n), domain.digest], [asked, digest.digest('hex')], 'the values the sweep asks the database about');
}

test("the class trim() removes, read off the engine, and the rules as written here answer as their sources do", () => {
    // Positive controls: a class read wrongly, or a rule that answers otherwise, would make every assertion below vacuous.
    for (const cp of [0x20, 0xa0, 0x2028, 0x3000, 0xfeff]) assert.ok(TRIMMED.includes(cp), `${hex(cp)} is in the class`);
    for (const cp of [0x85, 0x180e, 0x200b, 0x41]) assert.ok(!TRIMMED.includes(cp), `${hex(cp)} is not in the class`);
    assert.equal(TRIMMED.length, 25, `the class: ${TRIMMED.map(hex).join(' ')}`);
    assert.deepEqual([' ab', '   ', '\u{1F600}a', '\u{1F600}\u{1F600}', 'ab', '\u{1F600}'].map(name), [true, true, true, true, false, false]);
    for (const rule of [appName, keyName]) {
        assert.deepEqual(['a', ' ', 'x'.repeat(100), '\u{1F600}'.repeat(50), '', 'x'.repeat(101), '\u{1F600}'.repeat(51)].map(rule), [true, true, true, true, false, false, false]);
    }
    assert.deepEqual(['\u{1F600}'.repeat(51), 'x'.repeat(99) + '\u{1F600}', '\u{1F600}'.repeat(100), '\u{1F600}'.repeat(50), 'x'.repeat(101), '\u{1F600}'.repeat(101)].map(pastUnits),
        [true, true, true, false, false, false]);
    assert.deepEqual(crossing().filter((v) => AppUpdate.shape.name.safeParse(v).success !== appName(v)).map(shown), [], "an update's name answers as a creation's");
});

test('every value of the crossing set a rule admits, its constraint admits', async (t) => {
    const values = crossing();
    // The values reach the constraints as written: JSON carries each, every character as it is.
    const echoed = await s.sql<{ v: string[] }[]>`
        SELECT array_agg(value ORDER BY i) AS v FROM jsonb_array_elements_text(${JSON.stringify(values)}::text::jsonb) WITH ORDINALITY AS e(value, i)`;
    assert.deepEqual(echoed[0].v, values, 'the values as the database reads them');
    const failures: string[] = [];
    const counts: string[] = [];
    for (const p of PROBES) {
        const refused = await refusedOf(p, values);
        assert.ok(!refused.has(values.indexOf(BASE)), `${p.label}: the probe's own value, ${BASE}, is refused`);
        assert.ok(refused.size > 0, `${p.label}: ${p.constraint} refused none of the values, so this proves nothing`);
        counts.push(`${p.label}: ${values.filter(p.rule).length} admitted by ${p.by}, ${refused.size} refused`);
        values.forEach((v, i) => {
            if (p.rule(v) && refused.has(i)) failures.push(`${p.label}: ${shown(v)} is admitted by ${p.by} and refused by ${p.constraint}`);
        });
    }
    t.diagnostic(`${values.length} values; ${counts.join('; ')}`);
    assert.deepEqual(failures, []);
});

test("what a constraint admits beyond its rule is exactly its declared difference, and an app's and a key's name alone have one", async (t) => {
    const values = crossing();
    assert.ok(values.some(pastUnits), 'the values cross the declared difference');
    assert.deepEqual(PROBES.filter((p) => values.some(p.declared)).map((p) => p.label), ["an app's name", "a key's name"]);
    const failures: string[] = [];
    const counts: string[] = [];
    for (const p of PROBES) {
        const refused = await refusedOf(p, values);
        counts.push(`${p.label}: ${values.filter((v, i) => !p.rule(v) && !refused.has(i)).length} admitted beyond it`);
        values.forEach((v, i) => {
            if (!p.rule(v) && !p.declared(v) && !refused.has(i)) failures.push(`${p.label}: ${shown(v)} is refused by ${p.by} and admitted by ${p.constraint}`);
            if (p.declared(v) && refused.has(i)) failures.push(`${p.label}: ${shown(v)}, in the declared difference, is refused by ${p.constraint}`);
        });
    }
    t.diagnostic(`${values.length} values; ${counts.join('; ')}`);
    assert.deepEqual(failures, []);
});

test('every code point a text column holds, alone, first, last and inside a value: each constraint refuses exactly where its rule does', async (t) => {
    await sameSweep();
    const failures: string[] = [];
    const counts: string[] = [];
    const answers = await Promise.all(PROBES.map(async (p) => sweptRuns(refusing(p, await expressionOf(p)))));
    PROBES.forEach((p, i) => {
        const expected = ruleRuns((v) => !p.rule(v));
        const extra = answers[i].filter((r) => !expected.includes(r));
        const missing = expected.filter((r) => !answers[i].includes(r));
        if (extra.length) failures.push(`${p.label}: ${p.constraint} refuses in runs ${p.by} does not: ${extra.slice(0, 8).join(', ')}`);
        if (missing.length) failures.push(`${p.label}: ${p.by} refuses in runs ${p.constraint} does not: ${missing.slice(0, 8).join(', ')}`);
        counts.push(`${p.label}: ${expected.length} runs refused`);
    });
    t.diagnostic(`${SWEPT.length * POSITIONS.length} values a probe; ${counts.join('; ')}`);
    assert.deepEqual(failures, []);
});

test('each constraint refuses by its name on a row written whole, and a row it admits goes on to the foreign key, or is written where there is none', async () => {
    // A CHECK is read before a foreign key, so a row no CHECK refuses meets the key its missing parent breaks:
    // that is the sign a value got past every CHECK, with no parent row to write.
    const outcome = async (insert: () => Promise<unknown>) => {
        try {
            await insert();
            return 'written';
        } catch (e) {
            const err = e as { code?: string; constraint_name?: string };
            return `${err.code} ${err.constraint_name}`;
        }
    };
    let n = 0;
    const cases: Array<[string, string, string]> = [];
    const check = async (label: string, write: (v: string, i: number) => Promise<unknown>, values: Record<string, string>) => {
        for (const [v, want] of Object.entries(values)) cases.push([`${label} ${shown(v)}`, await outcome(() => write(v, n++)), want]);
    };
    const project = (refused: string) => (refused === 'past' ? '23503 projects_owner_fk' : `23514 ${refused}`);
    await check("a project's name", (v, i) => s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
            VALUES (${`names_probe_${i}`}, 'nobody', ${v})`, Object.fromEntries(Object.entries({
        'abc': 'past', ' ab': 'past', 'ab ': 'past', '   ': 'past', '\u00a0ab': 'past', '\u{1F600}a': 'past', 'a\u{1F600}': 'past',
        '\u{1F600}\u{1F600}': 'past', 'ab': 'projects_project_name_min', '': 'projects_project_name_min', '\u{1F600}': 'projects_project_name_min',
    }).map(([v, r]) => [v, project(r)])));
    const space = (refused: string) => (refused === 'past' ? '23503 clusters_project_fk' : `23514 ${refused}`);
    await check("a Space's name", (v, i) => s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
            VALUES ('nobody', ${`space_${i}`}, ${v})`, Object.fromEntries(Object.entries({
        'abc': 'past', ' ab': 'past', '\u{1F600}a': 'past', '\u{1F600}\u{1F600}': 'past', 'ab': 'clusters_cluster_name_min',
        '\u{1F600}': 'clusters_cluster_name_min',
    }).map(([v, r]) => [v, space(r)])));
    // An app's name and a key's, at each bound, as the contract and the declared difference say: 100 characters, and the astral ones past 100 units.
    const names = {
        'a': 'past', ' ': 'past', ['x'.repeat(100)]: 'past', ['\u{1F600}'.repeat(50)]: 'past', ['\u{1F600}'.repeat(51)]: 'past', ['\u{1F600}'.repeat(100)]: 'past',
        '': 'refused', ['x'.repeat(101)]: 'refused', ['\u{1F600}'.repeat(101)]: 'refused',
    };
    const named = (past: string, constraint: string) => Object.fromEntries(Object.entries(names).map(([v, r]) => [v, r === 'past' ? `23503 ${past}` : `23514 ${constraint}`]));
    const id = (i: number) => i.toString(16).padStart(24, '0');
    const digest = 'd'.repeat(64);
    await check("an app's name", (v, i) => s.sql`INSERT INTO core.apps (app_id, project_id, name, kind, created_by, idempotency_key_digest, request_fingerprint)
            VALUES (${`app_${id(i)}`}, 'nobody', ${v}, 'agent', 'suite', ${digest}, ${digest})`, named('apps_project_fk', 'apps_name_chk'));
    // The key's holder is written, so that the one foreign key a row past every CHECK breaks is its app's.
    await s.sql`INSERT INTO core.users (subject) VALUES ('names-holder')`;
    const writeKey = (v: string | null, i: number) => s.sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint,
                space_ids, operations, name, held_by, created_at, expires_at, lineage_id, idempotency_key_digest, request_fingerprint)
            VALUES (${`key_${id(i)}`}, 'nobody', ${`app_${id(0)}`}, ${createHash('sha256').update(`key_probe_${i}`).digest('hex')},
                ${s.sql.json(SESSION_KEY.jwk as never)}, ${SESSION_KEY.thumbprint}, ${['space_probe']}, ${['search']}, ${v}, 'names-holder', now(),
                now() + interval '1 day', ${`key_${id(i)}`}, ${digest}, ${digest})`;
    await check("a key's name", writeKey, named('api_keys_app_fk', 'api_keys_name_chk'));
    assert.ok(ApiKeyCreate.shape.name.safeParse(undefined).success);
    cases.push(["a key's name, none", await outcome(() => writeKey(null, n++)), '23503 api_keys_app_fk']);
    // A session has no parent row to break, so a subject past its CHECK is written, and deleted again below; and so has
    // a barrier, whose subject is held to the same rule. `refused` names the cases each CHECK must refuse.
    const subjects: Record<string, 'past' | 'refused'> = {
        'subject-1': 'past', ' x ': 'past', 'x\u00a0': 'past', '\u0085': 'past', 'a\u0001': 'past', ['x'.repeat(300)]: 'past',
        '': 'refused', ' ': 'refused', '\u00a0': 'refused', '\u3000\ufeff': 'refused',
    };
    const written = (outcome: 'past' | 'refused', constraint: string) => (outcome === 'past' ? 'written' : `23514 ${constraint}`);
    try {
        await check("a session's subject", (v, i) => s.sql`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, client_key_jwk, client_key_thumbprint, minted_key_thumbprint)
                VALUES (${createHash('sha256').update(`session_probe_${i}`).digest('hex')}, ${v}, now(), now() + interval '1 hour', 'bound', 'data', ${s.sql.json(SESSION_KEY.jwk as never)}, ${SESSION_KEY.thumbprint}, ${SESSION_KEY.thumbprint})`,
        Object.fromEntries(Object.entries(subjects).map(([v, r]) => [v, written(r, 'authentication_sessions_subject_chk')])));
        await check("a barrier's subject", (v) => s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${v}, now())`,
        Object.fromEntries(Object.entries(subjects).map(([v, r]) => [v, written(r, 'authentication_barriers_subject_chk')])));
    } finally {
        await s.sql`DELETE FROM core.authentication_sessions`;
        await s.sql`DELETE FROM core.authentication_barriers`;
    }
    const failures = cases.filter(([, got, want]) => got !== want).map(([label, got, want]) => `${label}: ${got}, expected ${want}`);
    assert.deepEqual(failures, [], `${failures.length} of ${cases.length} cases`);
});

// @lesson -- atLeastUnits writes its two terms joined by OR between parentheses: bare, a constraint that ANDs it with a bound
// reads A OR (B AND bound), and a value long enough in code points passes whatever the bound says.
test('a minimum written by atLeastUnits is one term: beside a term that is false, the whole is false', async () => {
    const term = new PgDialect().sqlToQuery(atLeastUnits('v', 3)).sql;
    const rows = await s.sql.unsafe(`SELECT v, (${term} AND false) AS anded, (${term}) AS alone FROM (VALUES ('xxxx'), ('ab'), ('\u{1F600}\u{1F600}')) AS t(v)`, []);
    assert.deepEqual(rows.map((r) => [r.anded, r.alone]), [[false, true], [false, false], [false, true]]);
});

test('a value a text column cannot hold is out of both: a NUL is refused by the driver, a lone surrogate written as U+FFFD', async () => {
    // Every rule here refuses a NUL, or the column cannot hold one whatever the rule.
    await assert.rejects(s.sql`SELECT ${'a\u0000b'}::text AS v`, (e: { code?: string }) => e.code === '22021');
    // A lone surrogate is one UTF-16 unit and no character of the class, and so is the U+FFFD the driver writes in its
    // place: each rule answers the same on both, and so each constraint answers on what is written as the rule on what was given.
    for (const v of ['\ud800ab', 'a\udc00', '\ud800\udbff', 'x\ud800', '\ud800']) {
        const [row] = await s.sql<{ v: string }[]>`SELECT ${v}::text AS v`;
        assert.equal(row.v, v.replace(/[\ud800-\udfff]/g, '\ufffd'));
        for (const p of PROBES) assert.equal(p.rule(row.v), p.rule(v), `${p.label}: ${shown(v)} and what the driver writes for it`);
    }
});
