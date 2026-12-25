// The gate's negative controls (tools/surface/variants/): mutations, each red for a rule; a series on the views and the
// roles, each operation declared renamed among them; variants each with its control; and the gate's own. This suite holds
// the honest declaration and the lists; the suites beside it run each variant through checkSurface with the worker's
// outcomes (variants/prove.ts), each under half the runner's bound.
//
// @lesson -- a variant that leaves the gate green where it should be red is a rule the gate does not hold, and a rule
// that hangs on a flag or a name the same change can move is one: so every variant is run, by exactly one suite, and its
// verdict asserted, and each changes what it says it changes, so that one that silently stopped applying is not counted
// as a green the gate earned. The honest declaration is the baseline, and it is empty: the gate's own outcomes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import { checkSurface } from './gate.ts';
import { WORKER_OUTCOMES } from './workerOutcomes.ts';
import { ALL_VARIANTS, MUTATIONS, PORT_CONDITIONS, PORT_RULES, PORT_SCHEMAS, PORT_VIEWS, SERIES22, VARIANTS22 } from './variants/all.ts';
import { honestDeclaration } from './variants/apply.ts';
import { BOUND, SUITES, honestCommitted } from './variants/prove.ts';

/**
 * The gate's own variants: one for each site of views.ts and gate.ts and each member a site holds to, each rule of rules.ts and member it
 * asks, each check of a schema's vocabulary in jsonSchema.ts and each condition of the gate, that nothing else proves; and one for each
 * site of the boundary's common response in gate.ts, the 7 after the 58.
 */
const PORT_VIEW_COUNT = 58 + 7;
const PORT_RULE_COUNT = 148;
const PORT_SCHEMA_COUNT = 25 + 3 + 2;
const PORT_CONDITION_COUNT = 16;

/**
 * The gate's own green variants: a member null, which the gate reads as none, where reading it as present would print a
 * problem. A green variant says the gate prints no line at all.
 */
const PORT_GREEN = new Set(['port_exchange_session_use_null']);

test('the honest declaration holds the contract: the gate finds no problem', BOUND, () => {
    assert.deepEqual(checkSurface({ declaration: honestDeclaration(), committed: honestCommitted(), outcomes: WORKER_OUTCOMES }), []);
});

test('the variants are the model\'s and the port\'s, written in the gate\'s names', BOUND, () => {
    assert.equal(MUTATIONS.length, 115);
    // One renamed operation a tool opened to outside agents beside the series' own (series22.ts).
    assert.equal(SERIES22.length, 113 + OPENED_TOOL_NAMES.length);
    assert.equal(VARIANTS22.length, 69);
    assert.equal(PORT_VIEWS.length, PORT_VIEW_COUNT);
    assert.equal(PORT_RULES.length, PORT_RULE_COUNT);
    assert.equal(PORT_SCHEMAS.length, PORT_SCHEMA_COUNT);
    assert.equal(PORT_CONDITIONS.length, PORT_CONDITION_COUNT);
    assert.equal(ALL_VARIANTS.length, 297 + OPENED_TOOL_NAMES.length + PORT_VIEW_COUNT + PORT_RULE_COUNT + PORT_SCHEMA_COUNT + PORT_CONDITION_COUNT);
    assert.equal(ALL_VARIANTS.filter((v) => v.expect === 'green' && v.origin.file !== 'port').length, 12);
    assert.deepEqual(ALL_VARIANTS.filter((v) => v.expect === 'green' && v.origin.file === 'port').map((v) => v.id), [...PORT_GREEN]);
    // the gate's own: each for the sites of views.ts or gate.ts, a rule of rules.ts, a check of jsonSchema.ts or a condition
    // of the gate, by line, red (or green, where it says so), with a note of why
    const sites = [
        [PORT_VIEWS, /^(views|gate)\.ts:\d+(, (views|gate)\.ts:\d+)* \S/], [PORT_RULES, /^rules\.ts:\d+ \S/], [PORT_SCHEMAS, /^jsonSchema\.ts:\d+ d: \S/],
        [PORT_CONDITIONS, /^(rules|views|gate|jsonSchema|roles)\.ts:\d+ c: \S/],
    ] as const;
    for (const [variants, site] of sites) {
        for (const v of variants) {
            assert.equal(v.origin.file, 'port', v.id);
            assert.match(v.origin.name, site, v.id);
            assert.ok(v.expect !== 'green' || PORT_GREEN.has(v.id), v.id);
            assert.ok(v.note !== undefined && v.note.length > 0, v.id);
        }
    }
});

test('every variant is run by exactly one suite beside this one, and each suite is there', BOUND, () => {
    const run = Object.values(SUITES).flatMap((lists) => lists.flat().map((v) => v.id));
    assert.equal(new Set(run).size, run.length, 'a variant run by two suites');
    assert.deepEqual([...run].sort(), ALL_VARIANTS.map((v) => v.id).sort(), 'the suites run every variant');
    for (const file of Object.keys(SUITES)) assert.ok(existsSync(new URL(file, import.meta.url)), `${file} is beside this suite`);
});
