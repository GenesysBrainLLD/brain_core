// The three hand-written path lists are all checked, and the check keeps the one distinction that makes it usable: a prefix
// whose directory exists but holds no module yet passes, and one whose directory is gone is reported.
//
// @lesson — a dead SPECIFIC prefix is no missing label: LAYER_RULES ends in a catch-all for every scan root, so a wider prefix
// absorbs it and the module gets a plausible WRONG label, never the 'unassigned' an invariant can see. With the prefixes correct
// the check prints nothing, so these tests build the condition instead: a dead prefix in each table, one table at a time. NO
// `every-module-has-a-layer` INVARIANT: by those catch-alls, and the walker visiting only SCAN_ROOTS, it would print `pass` for
// ever, a vacuous rule read as enforcement. Asserted instead: that precondition (`every scan root has a catch-all`), and the two
// things that do go wrong, a prefix that points nowhere and one that can never win because a shorter one precedes it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as config from './config.ts';
import { LAYER_RULES, RULE_TABLES, SCAN_ROOTS } from './config.ts';
import { generate, stalePrefixes } from './generate.ts';
import { layerOf, serviceOf } from './modules.ts';

const REPO = join(import.meta.dirname, '../..');

/** The scanned module paths, read off the committed index — which gate 4 keeps equal to the tree. */
function committedModules(): string[] {
    return readFileSync(join(REPO, 'index/module.jsonl'), 'utf8')
        .trim().split('\n').map((line) => JSON.parse(line).path as string);
}

test('every hand-written path table in config.ts is registered for the staleness check', () => {
    // Coverage first: a fourth table added to config.ts and left out of RULE_TABLES, which
    // the staleness check would then never read, fails here.
    const exported = Object.keys(config).filter((k) => k.endsWith('_RULES')).sort();
    assert.deepEqual(RULE_TABLES.map(([list]) => list).sort(), exported);
    assert.deepEqual(exported, ['LAYER_RULES', 'OWNER_RULES', 'SERVICE_RULES']);
});

test('no prefix in any of the three tables is dead against this tree', () => {
    assert.deepEqual(stalePrefixes(REPO, committedModules()), []);
});

for (const [list] of RULE_TABLES) {
    test(`a dead prefix in ${list} is reported, naming the table and the entry`, () => {
        // One table at a time, so each of the three is seen to be reached. The entry is
        // appended and removed rather than edited, because these arrays are the real ones.
        const rules = RULE_TABLES.find(([name]) => name === list)![1];
        const dead: [string, string] = ['services/no-such-directory/', 'probe'];
        rules.push(dead);
        try {
            const lines = stalePrefixes(REPO, committedModules());
            assert.deepEqual(lines, [`  ${list}  services/no-such-directory/  (probe)`]);
        } finally {
            assert.equal(rules.pop(), dead, 'the probe entry must not outlive this test');
        }
    });
}

test('a prefix whose directory exists but holds no module still passes', () => {
    // The distinction the check keeps: an address may be declared before the first module
    // needs it. Both halves, on the same prefix, so what separates them is the directory and
    // nothing else.
    const rules = RULE_TABLES[0][1];
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    try {
        mkdirSync(join(dir, 'services/declared-address'), { recursive: true });
        // The sandbox holds none of the repository's real directories, so every real
        // entry is reported there; only the probe's own lines are the subject here.
        const probed = (needle: string) => stalePrefixes(dir, []).filter((l) => l.includes(needle));
        const declared: [string, string] = ['services/declared-address/', 'probe'];
        rules.push(declared);
        try {
            assert.deepEqual(probed('declared-address'), [],
                'an existing but empty directory is legitimate');
        } finally {
            assert.equal(rules.pop(), declared);
        }
        const gone: [string, string] = ['services/declared-address-RENAMED/', 'probe'];
        rules.push(gone);
        try {
            assert.deepEqual(probed('declared-address'),
                ['  SERVICE_RULES  services/declared-address-RENAMED/  (probe)'],
                'the same prefix without the directory is drift');
        } finally {
            assert.equal(rules.pop(), gone);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('generate refuses to run on a dead prefix, naming the table', () => {
    // stalePrefixes is wired into generate() and runs before the AST walk, so a gate that
    // stops calling it fails here rather than going quietly green.
    const dir = mkdtempSync(join(tmpdir(), 'rules-gen-'));
    try {
        // generate() reads tsconfig.json for the path aliases before it gets this far.
        writeFileSync(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "paths": {} } }\n', 'utf8');
        assert.throws(() => generate(dir, join(dir, 'out')), /SERVICE_RULES\s+services\/core\//);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a later prefix is never contained in an earlier one, so no entry is unreachable', () => {
    // First match wins, so a specific prefix appended after a wider one can never decide
    // anything — the same silent no-op reached from the other side, and the likelier one
    // from here on, because appending is the natural gesture when adding a rule. The
    // staleness check is blind to it: the directory is right there.
    for (const [list, rules] of RULE_TABLES) {
        for (let i = 0; i < rules.length; i += 1) {
            for (let j = i + 1; j < rules.length; j += 1) {
                assert.ok(!rules[j][0].startsWith(rules[i][0]),
                    `${list}: [${i}] ${rules[i][0]} precedes and contains [${j}] ${rules[j][0]}, `
                    + 'which can therefore never win');
            }
        }
    }
});

test('every scan root has a LAYER_RULES catch-all, which is why layer is never unassigned', () => {
    // The precondition the header gives for no every-module-has-a-layer invariant. An invariant on
    // layer = 'unassigned' would be vacuous ONLY while this holds; add a fifth scan root
    // without a layer rule and it stops holding, so this is the assertion that goes red
    // instead of a check that could never have gone red at all.
    for (const root of SCAN_ROOTS) {
        assert.ok(LAYER_RULES.some(([prefix]) => prefix === `${root}/`),
            `SCAN_ROOTS has ${root} and LAYER_RULES has no ['${root}/', ...] catch-all, `
            + "so a module under it would come out layer 'unassigned' with nothing to notice");
        assert.notEqual(layerOf(`${root}/anything-new/x.ts`), 'unassigned');
    }
    // serviceOf is the other half and is NOT total: SERVICE_RULES has no bare
    // ['services/', ...], which is exactly why every-module-has-a-service can still fire.
    assert.equal(serviceOf('services/not-a-deployable/x.ts'), 'unassigned');
    assert.equal(layerOf('services/not-a-deployable/x.ts'), 'service');
});
