// No regular expression of the services and the packages tries a run of white space anchored at a text's end from every place: a word
// past a long run would read it again from each of its characters, its length squared. Two shapes are read, in every expression literal
// and every RegExp built of a literal text, neither sticky nor anchored at its start: an alternative that is a run of white space before
// the end (`^\s+|\s+$`), and an expression that begins with such a run and ends at the text's end (`\s*\(...\)\s*$`). A run the end
// takes where it begins alone, a character not of the run before it (`(?<=[^ ]) +$`), is read once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { repoFiles } from './files.ts';

const REPO = join(import.meta.dirname, '..');

/** A blank as an expression's source writes it: `\s`, an escape of one, a space, or a class of them. */
const BLANK = String.raw`(?:\\s|\\[tnrvf]| |\\u00[aA]0|\\u0020|\\x20|\\p\{Z[a-z]?\}|\\p\{White_Space\})`;
/** A run of white space as an atom writes it, then `+` or `*`: a blank, or a class or a group that holds one among other characters. */
const RUN = String.raw`(?:${BLANK}|\[[^\]]*${BLANK}[^\]]*\]|\(\?:[^()]*${BLANK}[^()]*\))[+*]`;
const ENDS_A_RUN = new RegExp(`^${RUN}\\$$`, 'u');
const BEGINS_A_RUN = new RegExp(`^${RUN}`, 'u');

/** An expression's alternatives at its top level, split at each `|` outside a group, a class and an escape. */
function alternatives(source: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let inClass = false;
    let from = 0;
    for (let i = 0; i < source.length; i++) {
        const c = source[i];
        if (c === '\\') i += 1;
        else if (inClass) inClass = c !== ']';
        else if (c === '[') inClass = true;
        else if (c === '(') depth += 1;
        else if (c === ')') depth -= 1;
        else if (c === '|' && depth === 0) {
            out.push(source.slice(from, i));
            from = i + 1;
        }
    }
    return [...out, source.slice(from)];
}

/** Whether an expression tries a run of white space anchored at the end, or at a line's end, from every place, by either shape. */
export function triesARunFromEveryPlace(source: string, flags: string): boolean {
    if (flags.includes('y')) return false;
    if (alternatives(source).some((alternative) => ENDS_A_RUN.test(alternative))) return true;
    return !source.startsWith('^') && BEGINS_A_RUN.test(source) && source.endsWith('$') && !source.endsWith('\\$');
}

/** Every expression a module writes, by its file and line: its literals and the RegExps built of a literal text. */
function expressionsOf(file: string, text: string): Array<{ readonly at: string; readonly source: string; readonly flags: string }> {
    const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const out: Array<{ readonly at: string; readonly source: string; readonly flags: string }> = [];
    const at = (node: ts.Node) => `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1}`;
    const visit = (node: ts.Node): void => {
        if (ts.isRegularExpressionLiteral(node)) {
            const last = node.text.lastIndexOf('/');
            out.push({ at: at(node), source: node.text.slice(1, last), flags: node.text.slice(last + 1) });
        } else if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text === 'RegExp') {
            const [pattern, flags] = node.arguments ?? [];
            if (pattern !== undefined && ts.isStringLiteralLike(pattern)) {
                out.push({ at: at(node), source: pattern.text, flags: flags !== undefined && ts.isStringLiteralLike(flags) ? flags.text : '' });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return out;
}

test('the shapes read: a run before the end or a line\'s end as an alternative, of blanks or of a class or a group holding one, or begun with and ended at the end; neither where sticky, anchored at the start or begun once', () => {
    for (const [source, flags] of [[String.raw`^\s+|\s+$`, 'gu'], ['^[ \\t]+|[ \\t]+$', 'g'], ['^ +| +$', 'gu'], [String.raw`^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$`, 'g'],
        [String.raw`\s*\(\s*(\p{Lu}+)\s*\)\s*$`, 'u'], [String.raw`\s+$`, ''], [String.raw`\s+$`, 'm'], [String.raw`[\s|:\-]+$`, ''], [String.raw`(?:\s|,)+$`, 'u'],
        [String.raw`[\t\n]+$`, ''], [String.raw`[\r\v\f]*$`, ''], [String.raw`\u00a0+$`, 'u'], [String.raw`\u0020+$`, 'u'], [String.raw`\x20+$`, ''], [String.raw`\p{Zs}+$`, 'u'],
        [String.raw`\p{White_Space}+$`, 'u']]) {
        assert.equal(triesARunFromEveryPlace(source!, flags!), true, source);
    }
    for (const [source, flags] of [['^[ \\t]+|(?<=[^ \\t])[ \\t]+$', 'g'], ['^ +|(?<=[^ ]) +$', 'gu'], [String.raw`\(\s*(\p{Lu}+)\s*\)\s*$`, 'uy'], [String.raw`^\s*\(\s*\)\s*$`, 'u'],
        [String.raw`^[\s|:\-]+$`, ''], [String.raw`^\s+$`, 'm'], [String.raw`\s+`, 'gu'], [String.raw`(?:^|\n)[ \t]*From:[ \t]*$`, 'iu']]) {
        assert.equal(triesARunFromEveryPlace(source!, flags!), false, source);
    }
});

// @lesson -- red with a trim written `^\s+|\s+$`, or a bracket at a text's end read past a leading run: a canonical's step 2, a Retry-After,
// a certificate's name, a column's name, a cookie and a name's acronym each read a long run of white space once from each of its places.
test('@lesson no expression of the services and the packages tries a run of white space anchored at the end from every place', () => {
    const files = repoFiles(REPO).filter((f) => (f.startsWith('services/') || f.startsWith('packages/')) && f.endsWith('.ts') && !f.endsWith('.test.ts'));
    const found = files.flatMap((file) => expressionsOf(file, readFileSync(join(REPO, file), 'utf8')))
        .filter(({ source, flags }) => triesARunFromEveryPlace(source, flags)).map(({ at, source }) => `${at}: /${source}/`);
    assert.ok(files.length > 500, 'the control: the trees read');
    assert.deepEqual(found, []);
});
