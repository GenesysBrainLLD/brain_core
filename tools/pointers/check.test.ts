// Gate 10 on repositories of its own (check.ts): a relative link resolves to a file or a folder inside the repository, its anchor to a
// heading as GitHub names one or to an anchor the page declares, a page's own anchor too; a link out of the repository, to nothing, or to
// an anchor no heading makes is red, by its file, the line it begins on and its target, wrapped across its paragraph's lines or not; an
// address with a scheme is never resolved; a link in a fence or a code span is no link, while a path starting at one of the roots, in
// prose or in a fence, must be there unless a placeholder makes it a shape; and a file that is not Markdown is not read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { anchorsOf, check, scannedFiles, slugOf } from './check.ts';

/** A repository holding `files`, untracked as a page just written is: the gate's verdict on it, a line a finding. */
function verdict(files: Record<string, string>): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'pointers-'));
    try {
        execFileSync('git', ['-C', dir, 'init', '-q'], { stdio: 'ignore', timeout: 60_000 });
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(dir, path)), { recursive: true });
            writeFileSync(join(dir, path), text, 'utf8');
        }
        return check(dir, scannedFiles(dir)).map((f) => `${f.file}:${f.line}: ${f.pointer} -- ${f.why}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const GUIDE = '# The guide\n\n## Signing in, and the administrator\'s session\n\nText.\n\n## Limits\n\n## Limits\n\n<a id="kept-here"></a>\n';

test('a link to a page that is there, to a folder and to a heading of it passes; a link to a page that is not there is red, by its line and target', () => {
    const good = { 'docs/guide.md': GUIDE, 'docs/start.md': 'See [the guide](guide.md), [the folder](../docs/) and [signing in](guide.md#signing-in-and-the-administrators-session).\n' };
    assert.deepEqual(verdict(good), []);
    const dead = { ...good, 'docs/start.md': `${good['docs/start.md']}\nThen [the next page](next.md).\n` };
    assert.deepEqual(verdict(dead), ['docs/start.md:3: next.md -- no such file or directory']);
});

test('an anchor no heading makes is red; a repeated heading\'s second anchor, an anchor the page declares and the page\'s own anchors pass', () => {
    const page = (links: string) => ({ 'docs/guide.md': `${GUIDE}\n${links}\n` });
    assert.deepEqual(verdict(page('[a](#limits) [b](#limits-1) [c](#kept-here) [d](guide.md#the-guide)')), []);
    assert.deepEqual(verdict(page('[a](#limits-2) [b](#Limits)')), ['docs/guide.md:13: #limits-2 -- no such anchor', 'docs/guide.md:13: #Limits -- no such anchor']);
});

test('a link out of the repository is red; an address with a scheme is never resolved', () => {
    assert.deepEqual(verdict({ 'README.md': '[up](../outside.md) [site](https://www.example.com/nowhere) [mail](mailto:someone@example.com)\n' }),
        ['README.md:1: ../outside.md -- outside the repository']);
});

test('a link in a fence or a code span is no link; a path under a root is held in prose and in a fence alike, deploy/ among the roots', () => {
    const fenced = '```sh\n[not a link](nowhere.md)\ncat deploy/missing.yaml\n```\n';
    assert.deepEqual(verdict({ 'README.md': `${fenced}\nWritten \`[as code](nowhere.md)\`, and \`tools/absent.ts\` named.\n` }),
        ['README.md:3: deploy/missing.yaml -- no such file or directory', 'README.md:6: tools/absent.ts -- no such file or directory']);
});

test('an anchor in a file that is not Markdown passes only as a line\'s; a reference\'s definition is held as a link', () => {
    const files = { 'tools/run.ts': 'export {};\n', 'README.md': '[a](tools/run.ts#L1) [b](tools/run.ts#L1-L2) [c](tools/run.ts#run)\n\n[d]: tools/gone.ts\n' };
    assert.deepEqual(verdict(files), ['README.md:1: tools/run.ts#run -- an anchor in a file that is not Markdown', 'README.md:3: tools/gone.ts -- no such file or directory']);
});

test('a link wrapped across its paragraph\'s lines is read whole and said on the line it begins on, a dead one red and a good one green', () => {
    const page = (text: string) => verdict({ 'docs/guide.md': GUIDE, 'docs/start.md': text });
    assert.deepEqual(page('Read on.\nThe [next\npage](next.md) and\n[the\nguide](guide.md#limits-1).\n'), ['docs/start.md:2: next.md -- no such file or directory']);
    assert.deepEqual(page('- First.\n- See [the next\n  page](gone.md), then ![an\n  image](<gone.svg>).\n'),
        ['docs/start.md:2: gone.md -- no such file or directory', 'docs/start.md:3: <gone.svg> -- no such file or directory']);
    assert.deepEqual(page('[next]:\n  gone.md\n[guide]: guide.md\n[gone]: gone.md\n'),
        ['docs/start.md:1: gone.md -- no such file or directory', 'docs/start.md:4: gone.md -- no such file or directory']);
    assert.deepEqual(page('Some `code\nspan` then [the](gone.md) page.\n'), ['docs/start.md:2: gone.md -- no such file or directory']);
});

test('a link is read within its paragraph alone: a blank line, a fence, a heading, a table\'s row and a list item\'s start each end one', () => {
    const page = (text: string) => verdict({ 'docs/start.md': text });
    assert.deepEqual(page('[a\n\nb](gone.md)\n'), []);
    assert.deepEqual(page('[a\n```\nx\n```\nb](gone.md)\n'), []);
    assert.deepEqual(page('[a\n## b](gone.md)\n'), []);
    assert.deepEqual(page('## [a\nb](gone.md)\n'), []);
    assert.deepEqual(page('| [a | x |\n| b](gone.md) | y |\n'), []);
    assert.deepEqual(page('[a\n| b](gone.md) |\n'), []);
    assert.deepEqual(page('- [a\n- b](gone.md)\n'), []);
    assert.deepEqual(page('1. [a\n2. b](gone.md)\n'), []);
    assert.deepEqual(page('Text `[code\nspan](gone.md)` here.\n'), []);
});

test('a path holding a placeholder is a shape, skipped whole; a path before a closing tag or a bracket is still held', () => {
    assert.deepEqual(verdict({ 'README.md': 'Run `tools/run-<variant>`, tools/gone-{a,b}.ts, tools/gone/$NAME and tools/gone/*.ts.\n' }), []);
    assert.deepEqual(verdict({ 'README.md': 'Held: <b>tools/gone-1.ts</b> and <tools/gone-2.ts>.\n' }),
        ['README.md:1: tools/gone-1.ts -- no such file or directory', 'README.md:1: tools/gone-2.ts -- no such file or directory']);
});

test('only Markdown is read: a dead path in a source file\'s string is no pointer', () => {
    assert.deepEqual(verdict({ 'tools/rule.ts': 'export const forbidden = "packages/kernel-discarded/";\n', 'README.md': 'Nothing here.\n' }), []);
});

test('a heading\'s anchor is GitHub\'s: its marks and punctuation dropped, letters of any script kept, each space a hyphen', () => {
    assert.equal(slugOf('`gb mcp serve`: the **local** server'), 'gb-mcp-serve-the-local-server');
    assert.equal(slugOf('What it is -- and what it is not'), 'what-it-is----and-what-it-is-not');
    assert.equal(slugOf('[A link](x.md) and GB_CREDENTIALS'), 'a-link-and-gb_credentials');
    assert.equal(slugOf('Données Δε, 90 days'), 'données-δε-90-days');
    assert.deepEqual([...anchorsOf('# A\n```\n# Not a heading\n```\n## A\n')], ['a', 'a-1']);
});
