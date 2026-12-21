// The readings of the held-out part of the detection set by the suites: every suite or testing module that reads it reads it through
// services/masker/src/testing/detection/closedRead.ts, its lesson skipped where the part's reading is denied, so that no suite fails
// where the part is closed. Each call is read by the compiler's parser: a space, parentheses or a quoting hides none. A reader handed a
// name held elsewhere, and a string naming the part's files, are declared with what each reads. The part's name and the readers' are
// assembled here, so that this census reads them not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

import { moduleTexts, sourceOf, tree } from './tree.ts';

const PART = ['detection', 'held', 'out'].join('-');
const [LIKE, SET, GOLD, CLOSED] = [['gold', 'Like'].join(''), ['read', 'Set'].join(''), ['gold', 'Set'].join(''), ['closed', 'Read'].join('')];
/** A string that names the part's files. */
const BY_PATH = new RegExp(`${['held', 'out'].join('-')}(?:\\.pinned)?\\.json`);

/** The part's files, as a string names them. */
const FILE = `services/masker/src/testing/detection/${['held', 'out'].join('-')}.json`;
const PINNED = FILE.replace(/\.json$/, '.pinned.json');

/** The suites and testing modules that hand those readers a name held elsewhere, or name the part's files, each with what each reads and why. */
const DECLARED: Readonly<Record<string, readonly [readings: readonly string[], why: string]>> = {
    'services/masker/src/testing/detection/detection.test.ts': [['a name held elsewhere: name'], 'its parts, the dev part alone'],
    'services/masker/src/testing/gold/gold.test.ts': [['a name held elsewhere: set', 'a name held elsewhere: set'], 'the sets of its cases, the gold set and the dev part alone'],
    'tools/masking-benchmark/sets.test.ts': [[`a file: ${FILE}`], 'the file closedRead read, compared'],
    'tools/tests/summary.test.ts': [[`a file: ${FILE}`], 'a file of its own written in a planted tree'],
};

/** `e` read through what hides nothing of it: parentheses, a non-null or a type's assertion. */
function bare(e: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e)) e = e.expression;
    return e;
}

/** The name `call` calls, where it calls one: a name, or the last of a property's, by a dot or by a string's index. */
function callee(call: ts.CallExpression): string | null {
    const named = bare(call.expression);
    if (ts.isIdentifier(named)) return named.text;
    if (ts.isPropertyAccessExpression(named)) return named.name.text;
    const at = ts.isElementAccessExpression(named) ? bare(named.argumentExpression) : null;
    return at !== null && ts.isStringLiteralLike(at) ? at.text : null;
}

/** What a call hands the part's readers: the benchmark's reader its name, or the gold set's reader its descriptor's. */
function handed(node: ts.Node): ts.Expression | null {
    if (!ts.isCallExpression(node) || node.arguments.length === 0) return null;
    if (callee(node) === LIKE) return node.arguments[0]!;
    const descriptor = bare(node.arguments[0]!);
    return callee(node) === SET && ts.isCallExpression(descriptor) && callee(descriptor) === GOLD && descriptor.arguments.length > 0 ? descriptor.arguments[0]! : null;
}

/** Whether `node` runs inside the reading closedRead is handed: a function, its second argument. */
function closed(node: ts.Node): boolean {
    for (let at: ts.Node = node; at.parent !== undefined; at = at.parent) {
        if (!ts.isArrowFunction(at) && !ts.isFunctionExpression(at)) continue;
        let argument: ts.Node = at;
        while (ts.isParenthesizedExpression(argument.parent)) argument = argument.parent;
        if (ts.isCallExpression(argument.parent) && callee(argument.parent) === CLOSED && argument.parent.arguments[1] === argument) return true;
    }
    return false;
}

/** The suites and testing modules of `files`: the readings of the part closedRead does not wrap, each by its line; and, by module, each
 * reader handed a name held elsewhere and each string naming the part's files, by what it reads. */
function readingsOf(files: ReadonlyMap<string, string>): { readonly unclosed: string[]; readonly declared: Record<string, string[]> } {
    const unclosed: string[] = [];
    const declared: Record<string, string[]> = {};
    for (const [path, text] of files) {
        if (!/(\.test\.ts|\/testing\/[^/]+\.ts)$/.test(path)) continue;
        const source = sourceOf(path, text);
        const found = moduleTexts(source).filter((each) => BY_PATH.test(each.body)).map((each) => `a file: ${each.body.replace(/\u0001/g, '<hole>')}`);
        const visit = (node: ts.Node): void => {
            const argument = handed(node);
            const read = argument === null ? null : bare(argument);
            if (read !== null && ts.isStringLiteralLike(read)) {
                if (read.text === PART && !closed(node)) unclosed.push(`${path}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
            } else if (read !== null) found.push(`a name held elsewhere: ${read.getText().replace(/\s+/g, ' ')}`);
            ts.forEachChild(node, visit);
        };
        visit(source);
        if (found.length > 0) declared[path] = found.sort();
    }
    return { unclosed: unclosed.sort(), declared };
}

// @lesson -- red with a suite that reads the held-out part directly, not through closedRead: where the part's reading is denied, that
// suite fails, every other green; and red with such a reading read past for a space or parentheses, or a declared one swapped for another.
test('every suite that reads the held-out part reads it through closedRead, skipped where its reading is denied; a reader handed a name held elsewhere, and the part\'s files named, declared', () => {
    const { unclosed, declared } = readingsOf(tree().files);
    assert.deepEqual(unclosed, []);
    assert.deepEqual(declared, Object.fromEntries(Object.entries(DECLARED).map(([path, [readings]]) => [path, [...readings].sort()])));
    // The controls: a reading of the part alone, planted in a suite, in any quoting, spacing or parentheses, is named; the same through
    // closedRead, and one in a tool, are not; a reader handed a name held elsewhere and a file of the part named are declared, each by what it reads.
    const planted = new Map([
        ['tools/planted.test.ts', `const part = ${LIKE}('${PART}');\nconst set = ${SET}(${GOLD}("${PART}"));\nconst again = ${LIKE}(\`${PART}\`);\n`
            + `export function read(${LIKE}: (s: string) => unknown) { return ${LIKE} ('${PART}'); }\nconst inside = (${LIKE})(('${PART}'));\n`
            + `const first = ${CLOSED}(() => ${LIKE}('${PART}'), t);\nconst elsewhere = other(t, () => ${LIKE}('${PART}'));\n`
            + `const byProperty = sets.${LIKE}('${PART}');\nconst byIndex = sets['${LIKE}']('${PART}');\nconst bySet = sets.${SET}(sets.${GOLD}('${PART}'));\n`
            + `const byParenthesizedIndex = sets[('${LIKE}')]('${PART}');\n`],
        ['tools/closed.test.ts', `const part = ${CLOSED}(t, () => ${LIKE}('${PART}'));\nconst set = ${CLOSED} (t, (() => ${SET}(${GOLD}('${PART}'))));\n`
            + `const viaFunction = ${CLOSED}(t, function () { return ${LIKE}('${PART}'); });\nconst viaModule = detection.${CLOSED}(t, () => sets.${LIKE}('${PART}'));\n`],
        ['tools/masking-benchmark/planted.ts', `const part = ${LIKE}('${PART}');\nconst named = ${LIKE}(name);\n`],
        ['tools/named.test.ts', `const named = ${LIKE}(name);\nconst file = readFileSync('${FILE}');\nconst pinned = readFileSync('${PINNED}');\n`
            + `const holed = readFileSync(\`\${dir}/${FILE.split('/').at(-1)}\`);\n`],
    ]);
    const read = readingsOf(planted);
    assert.deepEqual(read.unclosed, Array.from({ length: 11 }, (_, i) => `tools/planted.test.ts:${i + 1}`).sort(),
        'a reading closedRead is handed first, not as its reading, or another call is handed, read alone; a reader called by a property or an index');
    assert.deepEqual(read.declared, { 'tools/named.test.ts': [`a file: ${FILE}`, `a file: ${PINNED}`, `a file: <hole>/${FILE.split('/').at(-1)}`, 'a name held elsewhere: name'].sort() });
});
