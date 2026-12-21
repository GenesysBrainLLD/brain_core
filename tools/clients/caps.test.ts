// The caps of gbreply/1's frame (packages/seal/src/formats.ts, FAMILY_CAPS), measured on the values of the gold sets the repository
// tracks and that a developer may read, `gold` and `detection-dev` (tools/gold/sets.ts) -- never the held-out one --: each family's cap
// is the least power of two at least twice its longest value, 64 at the least; a family none of them holds takes the power of two
// over its standard's bound; a card, its digits as a rendering shows them. Each cap's share of the values it leaves too_long is
// printed and held, so that a cap moved, or a set grown past one, is seen here first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT_FAMILIES } from '../../packages/masker-wire/src/policy.ts';
import { FAMILY_CAPS } from '../../packages/seal/src/formats.ts';
import { goldSet } from '../gold/sets.ts';

const ROOT = join(import.meta.dirname, '..', '..');

/** The sets measured, by name: the held-out one is never among them. */
const MEASURED = ['gold', 'detection-dev'] as const;

/** A family's standard bound where no set holds a value of it: an address of mail's path (RFC 5321, 4.5.3.1.3), a name's text (RFC 1035). */
const STANDARD_BOUND: Readonly<Record<string, number>> = { EMAIL: 254, DOMAIN: 253 };

/** A card as a rendering shows it: its last four digits behind four stars (services/masker/src/edge/render.ts, cardShown). */
const CARD_SHOWN = '**** 0000';

const powerOfTwoAtLeast = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

/** Each family's values in the sets measured, in bytes of UTF-8. */
function measured(): Map<string, number[]> {
    const lengths = new Map<string, number[]>();
    for (const name of MEASURED) {
        const set = goldSet(name);
        assert.doesNotMatch(set.cases, /held-out/, 'never a held-out file');
        const cases = JSON.parse(readFileSync(join(ROOT, set.cases), 'utf8')) as Array<{ entities: Array<{ type: string; surface: string }> }>;
        for (const c of cases) for (const e of c.entities) lengths.set(e.type, [...lengths.get(e.type) ?? [], Buffer.byteLength(e.surface, 'utf8')]);
    }
    return lengths;
}

test('each family\'s cap is the rule\'s on the values the gold sets hold, and says the share of them it leaves too_long', () => {
    const lengths = measured();
    assert.deepEqual(Object.keys(FAMILY_CAPS).sort(), [...EXIT_FAMILIES].sort(), 'a cap for each family of the exit, and none else');
    const table: string[] = [];
    for (const family of EXIT_FAMILIES) {
        const cap = FAMILY_CAPS[family] as number;
        if (family === 'CARD') {
            assert.equal(cap, Buffer.byteLength(CARD_SHOWN, 'utf8'), 'a card\'s cap is its digits as shown');
            table.push(`${family}: cap ${cap}, its shown form, none too_long`);
            continue;
        }
        const values = lengths.get(family) ?? [];
        if (values.length === 0) {
            const bound = STANDARD_BOUND[family];
            assert.ok(bound !== undefined, `${family}: no value measured, and no standard bound`);
            assert.equal(cap, powerOfTwoAtLeast(bound), `${family}: the power of two over its standard's bound`);
            table.push(`${family}: cap ${cap}, no value in the sets, the standard's ${bound}`);
            continue;
        }
        const longest = Math.max(...values);
        assert.equal(cap, Math.max(64, powerOfTwoAtLeast(2 * longest)), `${family}: twice its longest, ${longest}, as a power of two, 64 at the least`);
        const past = values.filter((n) => n > cap).length;
        assert.equal(past, 0, `${family}: the sets' values within the cap`);
        table.push(`${family}: cap ${cap}, ${values.length} values, the longest ${longest}, ${past} too_long (${(100 * past / values.length).toFixed(1)}%)`);
    }
    process.stdout.write(`the caps, on ${MEASURED.join(' and ')}:\n${table.join('\n')}\n`);
});
