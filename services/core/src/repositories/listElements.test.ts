// The elements of a key's Spaces: what the schema admits as core.api_keys.space_ids, held to the surface's rule of an issue (ApiKeyCreate,
// packages/surface/src/schemas/keys.ts) by asking both about the same lists. @lesson -- a set whose CHECK holds no element to a grammar
// admits an empty Space, an untrimmed one, `s/1`, one of 129 characters, and two ids behind a comma in one element.
// The surface admits a Space only in the form the server mints, and the schema keeps a Space's wider grammar: every list the surface
// admits, every CHECK admits, and beyond it exactly the declared difference, a list refused for Spaces of that grammar outside the form.
// The schema's side is the installed catalog: every CHECK of the table that reads the column, evaluated on rows that change it alone, over
// lists built to cross each term -- each character of trim()'s class, the controls, a comma, each length at its bound, alone, beside others
// and at every place of fifty -- and over every code point a text column can hold, alone, first, last and inside an element. The lists'
// shapes, and each CHECK by its name, are tools/db/lists.sql's. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { MINTED_SPACE_ID } from '../../../../packages/seal/src/formats.ts';
import { OTHER_SPACE_IDS, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { ApiKeyCreate } from '../../../../packages/surface/src/schemas/keys.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

/** The surface's rule of an issue's Spaces: one to fifty, each in the form the server mints; and each once, which it declares (uniqueItems). */
const SPACES = ApiKeyCreate.shape.spaces;
const admits = (list: readonly string[]) => SPACES.safeParse([...list]).success && new Set(list).size === list.length;
/** The schema's grammar of one element, wider than the minted form, as the sweep asks it. */
const element = (v: string) => /^[A-Za-z0-9_-]{1,128}$/.test(v);
/** The list with each distinct element standing as a minted id of its own, so that the surface reads its count and each once alone. */
const asMinted = (list: readonly string[]) => list.map((v) => spaceIdOf(`m${list.indexOf(v)}`));
/** The declared difference: a list the surface refuses for Spaces of the schema's grammar outside the minted form alone. */
const declared = (list: readonly string[]) => !admits(list) && list.every(element) && admits(asMinted(list));

/** The characters String.prototype.trim removes, read off the engine over every code point; the controls; and three trim() keeps. */
const TRIMMED: number[] = [];
for (let cp = 0; cp <= 0x10ffff; cp++) if (String.fromCodePoint(cp).trim() === '') TRIMMED.push(cp);
const CONTROLS = [...Array.from({ length: 31 }, (_, i) => i + 1), ...Array.from({ length: 33 }, (_, i) => 0x7f + i)];
const BESIDE = [0x85, 0x180e, 0x200b, 0x2c, 0x2f, 0x2e, 0xe9, 0x1f600];

const fifty = Array.from({ length: 50 }, (_, i) => `s${i}`);
/** The same fifty in the form the server mints, and Spaces of that form for an element to stand beside. */
const minted = fifty.map((label) => spaceIdOf(label));
const [S1, S2, T1, T2] = ['s1', 's2', 't1', 't2'].map((label) => spaceIdOf(label));
const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
/** A list as a failure shows it: its first elements, every character past printable ASCII by its code point. */
const shown = (list: readonly string[]) => `${list.length}: ${JSON.stringify(list.slice(0, 3).map((v) => [...v.slice(0, 20)].map((c) => (/^[ -~]$/.test(c) ? c : `<${hex(c.codePointAt(0)!)}>`)).join('')))}`;

/** The elements built to cross each term of the grammar and of the minted form: a minted id among them, and each other form of one. */
function elements(): string[] {
    const out = new Set<string>(['', 's1', 'default', 'S_1-a', 's/1', 's 1', 's1,s2', ...[1, 127, 128, 129, 256, 1024].map((n) => 'x'.repeat(n)),
        S1, `${S1},${S2}`, ...OTHER_SPACE_IDS.map(([, id]) => id)]);
    for (const cp of [...TRIMMED, ...CONTROLS, ...BESIDE]) {
        const c = String.fromCodePoint(cp);
        for (const v of [c, c + 's1', 's1' + c, c + 's1' + c, 's' + c + '1', 'x'.repeat(127) + c, c + S1, S1 + c]) out.add(v);
    }
    return [...out];
}

/** The lists: each element alone, after another and between two; one that breaks a term at every place of fifty; and the bounds. */
function lists(): string[][] {
    const out: string[][] = [[], ['s1', 's1'], ['s1', 's2', 's1'], ['s1', 'S1'], fifty, [...fifty, 's50'], [...fifty.slice(0, 49), 's0'],
        [S1, S1], [S1, S2, S1], [S1, S2], minted, [...minted, spaceIdOf('s50')], [...minted.slice(0, 49), spaceIdOf('s0')]];
    for (const e of elements()) out.push([e], [T1, e], [T1, e, T2]);
    for (const bad of ['', ' s1', 's1 ', 's/1', 'a\u0001b', 'x'.repeat(129)]) {
        for (let at = 0; at < 50; at++) out.push(minted.map((v, i) => (i === at ? bad : v)));
    }
    return out;
}

/**
 * Every CHECK of core.api_keys that reads space_ids alone, as the catalog prints it; the one more that reads it is the two cones' bound,
 * beside the read cone, which tools/db/lists.sql and delegationCones.test.ts hold.
 */
async function checks(): Promise<string[]> {
    const rows = await s.sql<{ name: string; expr: string; reads: string[] }[]>`
        SELECT k.conname AS name, pg_get_expr(k.conbin, k.conrelid) AS expr,
               ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey) ORDER BY a.attname) AS reads
        FROM pg_constraint k
        WHERE k.conrelid = 'core.api_keys'::regclass AND k.contype = 'c'
          AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey) AND a.attname = 'space_ids')
        ORDER BY k.conname COLLATE "C"`;
    assert.deepEqual(rows.map((r) => [r.name, r.reads]), [
        ['api_keys_space_ids_chk', ['space_ids']], ['api_keys_space_ids_list_ck', ['space_ids']], ['api_keys_spaces_within_chk', ['read_space_ids', 'space_ids']],
    ]);
    return rows.filter((r) => r.reads.length === 1).map((r) => r.expr);
}

/** That one of the CHECKs refuses `v.value`: a CHECK refuses a row only by being false. */
const refusing = (exprs: readonly string[]) => `CROSS JOIN LATERAL (SELECT v.value AS space_ids) AS probe
    WHERE NOT (${exprs.map((e) => `(${e}) IS NOT FALSE`).join(' AND ')})`;

test("the surface's rule and the sweep's predicate answer alike on every element built here in the form the server mints, the surface refusing every other, and the class trim() removes is read whole", () => {
    assert.equal(TRIMMED.length, 25, TRIMMED.map(hex).join(' '));
    assert.deepEqual(elements().filter((e) => admits([e]) !== (element(e) && MINTED_SPACE_ID.test(e))).map((e) => shown([e])), []);
    assert.equal(admits(minted), true);
    for (const refused of [[], [S1, S1], [...minted, spaceIdOf('s50')], [''], [`${S1},${S2}`], [`${S1} `], ['s1'], fifty]) assert.equal(admits(refused), false, shown(refused));
});

test('a list of Spaces the surface admits, every CHECK admits, and beyond it the declared difference alone', async (t) => {
    const all = lists();
    const exprs = await checks();
    const rows = await s.sql.unsafe(
        `SELECT v.i::int AS i FROM (SELECT ARRAY(SELECT e FROM jsonb_array_elements_text(j.x) WITH ORDINALITY AS t(e, m) ORDER BY m) AS value, n AS i
            FROM jsonb_array_elements($1::text::jsonb) WITH ORDINALITY AS j(x, n)) AS v ${refusing(exprs)}`, [JSON.stringify(all)]);
    const refused = new Set(rows.map((r) => Number(r.i) - 1));
    t.diagnostic(`${all.length} lists, ${all.filter(admits).length} admitted by the rule, ${all.filter(declared).length} the declared difference, ${refused.size} refused by the CHECKs`);
    assert.ok(refused.size > 0 && refused.size < all.length, 'both verdicts are met, or this proves nothing');
    assert.ok(all.some(admits) && all.some(declared), 'the rule admits lists and the difference holds some, or this proves nothing');
    assert.deepEqual(all.filter((list, i) => admits(list) && refused.has(i)).map(shown), [], 'a list the surface admits, refused by a CHECK');
    assert.deepEqual(all.filter((list, i) => !admits(list) && declared(list) === refused.has(i)).map(shown), [], 'beyond it, the declared difference and no other');
});

test('every code point a text column holds, alone, first, last and inside an element beside a Space: refused exactly where the grammar refuses it', async (t) => {
    const placed = { alone: (c: string) => c, first: (c: string) => c + 'x', last: (c: string) => 'x' + c, inside: (c: string) => 'x' + c + 'x' };
    const sql = { alone: 'chr(cp)', first: "chr(cp) || 'x'", last: "'x' || chr(cp)", inside: "'x' || chr(cp) || 'x'" };
    const exprs = await checks();
    let asked = 0;
    for (const at of Object.keys(placed) as Array<keyof typeof placed>) {
        const rows = await s.sql.unsafe(`SELECT v.cp::int AS cp FROM (SELECT cp, ARRAY['s1', ${sql[at]}] AS value FROM generate_series(1, 1114111) cp
            WHERE cp NOT BETWEEN 55296 AND 57343) AS v ${refusing(exprs).replace('WHERE NOT', 'WHERE')}`, []);
        const admitted: number[] = [];
        for (let cp = 1; cp <= 0x10ffff; cp++) if ((cp < 0xd800 || cp > 0xdfff) && element(placed[at](String.fromCodePoint(cp)))) admitted.push(cp);
        asked += admitted.length;
        assert.deepEqual(rows.map((r) => Number(r.cp)).sort((a, b) => a - b), admitted, `${at}: the code points an element may hold there`);
    }
    t.diagnostic(`${asked} elements admitted, 64 characters at four places`);
    assert.equal(asked, 64 * 4);
});
