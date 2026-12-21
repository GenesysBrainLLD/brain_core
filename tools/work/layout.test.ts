// The steps of reply.render's frame for a rows result (services/masker/src/calls/replyRender.ts) in the worlds whose work the masker's
// lesson counts (calls/testing/layouts.ts, calls/replyRender.test.ts): the result opened, carried and laid out, every range of every
// function the layout runs taken as often whatever rows the result chose and whatever their units -- each call, loop's turn, branch and
// arm of an expression --, and no operation in a row's functions that the optimizing compiler turns into a branch on what the row holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
// First of the modules: the steps are counted from its load, before the modules it counts compile (blocks.ts).
import { blockCounts } from './blocks.ts';
import { WORLDS, contentOf, layOut } from '../../services/masker/src/calls/testing/layouts.ts';

/** The modules whose steps a rows result's layout runs, counted: the result opened, its handle, its slot and the frame, the units' table. */
const LAID = ['codec/result.ts', 'edge/render.ts', 'seal/src/frame.ts', 'seal/src/units.ts'];

/** The functions a layout runs once a row or more, by name: the result's rows opened, carried, checked and written, a unit's look-up and copy. */
const ROWS = ['decodeResult', 'defectsOf', 'checkRanks', 'bit', 'handleOf', 'rowCarried', 'rowsHold', 'isCount', 'isValue', 'minusZero', 'isUnit',
    'writeResult', 'unitPlace', 'readText', 'keyOf', 'placeWhere', 'readUnitPlace', 'writeUnit'];

// @lesson -- red with a step of plain code a row's choice or its unit decides where a result is opened, carried or laid out: a loop's turn,
// a branch or an expression's arm -- a rank's check by a chain of `&&` or a `?:` (codec/result.ts, checkRanks; packages/seal/src/frame.ts,
// rowsHold), a row's bytes kept by a `?:` on its rank (frame.ts, writeResult), a rank carried by its flag's `?:` (edge/render.ts, handleOf),
// a unit copied by its length (packages/seal/src/units.ts, writeUnit) or a code unit read where the unit holds it (units.ts, readText).
test('@lesson a rows result\'s frame is laid out by the same steps whatever rows it chose and whatever their units: 1, 100, 1,000 and 2,000 of 2,000, scattered and together; no unit, EUR, ¥ and CHF alternating, no unit beside EUR at scattered places; every range of every function it runs as often, each arm of an expression among them', () => {
    const ran = blockCounts(LAID, () => layOut(contentOf(WORLDS[0]!))).blocks.map((line) => line.split(' ')[1] as string);
    const whole = [...new Set(ran)];
    const runs = WORLDS.map((world) => {
        const content = contentOf(world);
        return { world, ...blockCounts(LAID, () => layOut(content), whole) };
    });
    const [one] = runs;
    assert.ok(one !== undefined && one.blocks.length > 0, 'the control: the counter sees the layout\'s steps');
    for (const run of runs) assert.deepEqual(run.blocks, one.blocks, `${run.world.name}: every range of every function the layout runs as often`);
    assert.deepEqual(ROWS.filter((name) => !whole.includes(name)), [], 'the control: every function of a row ran and was counted whole');
});

/** Where a row's functions stand in their modules' sources: each named function's or constant's node, by name. */
function rowFunctions(): ReadonlyArray<{ readonly name: string; readonly node: ts.Node; readonly source: ts.SourceFile }> {
    const found: Array<{ name: string; node: ts.Node; source: ts.SourceFile }> = [];
    for (const path of ['services/masker/src/codec/result.ts', 'services/masker/src/edge/render.ts', 'packages/seal/src/frame.ts', 'packages/seal/src/units.ts']) {
        const source = ts.createSourceFile(path, readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
        for (const statement of source.statements) {
            const named = ts.isFunctionDeclaration(statement) && statement.name !== undefined ? [[statement.name.text, statement] as const]
                : ts.isVariableStatement(statement) ? statement.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) && d.initializer !== undefined ? [[d.name.text, d.initializer] as const] : []))
                    : [];
            for (const [name, node] of named) if (ROWS.includes(name)) found.push({ name, node, source });
        }
    }
    return found;
}

// @lesson -- red with a product, a quotient, a remainder or a negation in a function a layout runs for each row -- a unit's place times its
// width (packages/seal/src/units.ts, readUnitPlace and writeUnit) --, a flag's `typeof` compared with 'boolean' (codec/result.ts,
// checkRanks) or Object.is (packages/seal/src/frame.ts, isValue): the optimizing compiler checks a product of 0 for -0 and lowers the
// others to a choice between values, a branch on a unit's place, a row's flag or its value that no count of the steps above sees.
test('@lesson the functions a rows result\'s layout runs for each row multiply, divide and negate nothing, and compare no flag\'s typeof and no value by Object.is: Math.imul and masks, the same machine steps whatever the row holds', () => {
    const functions = rowFunctions();
    const found: string[] = [];
    for (const { name, node, source } of functions) {
        const visit = (n: ts.Node): void => {
            const at = `${name}: ${n.getText(source)}`;
            if (ts.isBinaryExpression(n) && [ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskEqualsToken,
                ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.PercentEqualsToken].includes(n.operatorToken.kind)) found.push(at);
            if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken && !ts.isNumericLiteral(n.operand)) found.push(at);
            if (ts.isBinaryExpression(n) && [n.left, n.right].some(ts.isTypeOfExpression) && [n.left, n.right].some((side) => ts.isStringLiteral(side) && side.text === 'boolean')) found.push(at);
            if (ts.isCallExpression(n) && n.expression.getText(source) === 'Object.is') found.push(at);
            ts.forEachChild(n, visit);
        };
        visit(node);
    }
    assert.deepEqual(found, [], 'a product, quotient, remainder or negation, a flag\'s typeof against \'boolean\', or Object.is, in a function of a row');
    assert.deepEqual(ROWS.filter((name) => !functions.some((f) => f.name === name)), [], 'the control: every function of a row read');
});
