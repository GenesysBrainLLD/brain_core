// Each variant through the gate, in two tests a suite: it changes what it says it changes, and the gate is green with no
// problem or red for the lines of its reason, never throwing (tools/surface/variants.test.ts says why). The variants are
// split among the suites beside that one, so that no file runs more of them than half the runner's bound per file holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonical } from '../../../packages/surface/src/emission.ts';
import { checkSurface } from '../gate.ts';
import { WORKER_OUTCOMES } from '../workerOutcomes.ts';
import { MUTATIONS, PORT_CONDITIONS, PORT_RULES, PORT_SCHEMAS, PORT_VIEWS, SERIES22, VARIANTS22 } from './all.ts';
import { applyVariant, honestDeclaration, honestEmissions } from './apply.ts';
import { judge } from './judge.ts';
import type { EmissionName, Variant } from './types.ts';

/** Each test has a bound of its own, under the file's: the gate is pure, and a suite's variants run in under a minute here. */
export const BOUND = { timeout: 120_000 };

/** Each suite of variants, by its file beside variants.test.ts, and the lists it runs: together, every variant once. */
export const SUITES: Readonly<Record<string, readonly (readonly Variant[])[]>> = {
    'variantsMutations.test.ts': [MUTATIONS],
    'variantsSeries.test.ts': [SERIES22, VARIANTS22],
    'variantsPortRules.test.ts': [PORT_RULES],
    'variantsPortSites.test.ts': [PORT_VIEWS, PORT_SCHEMAS, PORT_CONDITIONS],
};

/** The honest emissions as they are committed: each one's canonical form. */
export function honestCommitted(): Record<EmissionName, string> {
    const out = {} as Record<EmissionName, string>;
    for (const [name, doc] of Object.entries(honestEmissions())) out[name as EmissionName] = canonical(doc);
    return out;
}

/** The series' positive control is the honest declaration itself: its mutation is the identity, by design. */
const IDENTITY = new Set(['positive_baseline']);

/** Registers the two tests of the suite at `url`, the calling suite's own `import.meta.url`, over the lists SUITES gives it. */
export function proveSuite(url: string): void {
    const file = basename(fileURLToPath(url));
    const lists = SUITES[file];
    if (lists === undefined) throw new Error(`${file} is no suite of variants that SUITES names`);
    const variants = lists.flat();
    const honest = canonical(honestDeclaration());
    const committedHonest = honestCommitted();

    test('each variant changes what it says it changes', BOUND, async (t) => {
        for (const variant of variants) {
            await t.test(variant.id, () => {
                const { declaration, committed } = applyVariant(variant);
                if (variant.target === 'declaration') {
                    if (IDENTITY.has(variant.id)) assert.equal(canonical(declaration), honest, 'the positive control is the honest declaration');
                    else assert.notEqual(canonical(declaration), honest, 'the mutated declaration is the honest one');
                } else {
                    assert.equal(canonical(declaration), honest, 'an emission edited by hand leaves the declaration as it is');
                    assert.notEqual(committed[variant.target], committedHonest[variant.target], `the edited ${variant.target} is the honest one`);
                    for (const name of Object.keys(committedHonest) as EmissionName[]) {
                        if (name !== variant.target) assert.equal(committed[name], committedHonest[name], `${name} is not edited`);
                    }
                }
            });
        }
    });

    test('each variant through the gate: green with no problem, or red for its reason; the gate never throws', BOUND, async (t) => {
        for (const variant of variants) {
            await t.test(variant.id, () => {
                const applied = applyVariant(variant);
                let lines: readonly string[] = [];
                assert.doesNotThrow(() => {
                    lines = checkSurface({ declaration: applied.declaration, committed: applied.committed, outcomes: WORKER_OUTCOMES });
                }, 'the gate throws on the variant');
                if (variant.expect === 'green') {
                    assert.deepEqual(lines, [], 'a green variant: no problem');
                    return;
                }
                const verdict = judge(variant, lines, []);
                assert.deepEqual(verdict.missing, [], `the lines of its reason, among:\n${lines.join('\n')}`);
                assert.deepEqual(verdict.unwanted, [], 'the lines it must not print');
                assert.equal(verdict.asExpected, true, verdict.why);
                // a declaration the served projection refuses: the gate's G0 says so, and the emitter's refusal is the same
                if (applied.refused !== undefined) {
                    assert.ok(variant.g0Admitted !== undefined, 'the served projection refuses a variant that does not admit it');
                    assert.ok(lines.some((line) => line.startsWith(`${variant.g0Admitted}: `)), 'G0 says the served projection refuses');
                }
            });
        }
    });
}
