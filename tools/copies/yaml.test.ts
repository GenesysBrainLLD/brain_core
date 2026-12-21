// The installation's YAML read by the strict reader (yaml.ts): each form it takes read as libyaml reads it, which kustomize's YAML ports,
// its versions 0.2.1 and 0.2.4 alike; every other form refused, at its line, by its form alone.
// @lesson -- red where a form is read that libyaml reads otherwise or its versions read two ways -- a tab, a CR or another line end but LF,
// a byte order mark past the text's first character, a flow collection or a quoted or plain scalar past its line, a list at its key's own
// indent, a key or an item with no value, a comment past a key's colon, a document's mark but `---` between two documents, an anchor given
// twice, a key a reader types or longer than libyaml reads, a flow scalar holding a colon -- or where a refusal names no line or holds a
// word of the text.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentsOf } from './yaml.ts';

/** A text's documents as the reader reads them, or `refused at line N`, N from its refusal's message. */
const readOf = (text: string): unknown => {
    try {
        return documentsOf(text);
    } catch (error) {
        return `refused at line ${/^line (\d+): /.exec((error as Error).message)?.[1] ?? 'none'}`;
    }
};

/** Each text of `cases` read as its reading, or refused at its line. */
const reads = (cases: ReadonlyArray<readonly [string, unknown]>): void => {
    for (const [text, read] of cases) assert.deepEqual(readOf(text), read, JSON.stringify(text));
};

/** A refusal at a line. */
const at = (line: number): string => `refused at line ${line}`;

test('maps and lists indented by spaces read as libyaml reads them: a Secret, a kustomization\'s lists, a list\'s map, a list deeper than its key, comment lines at any indent', () => reads([
    ['apiVersion: v1\nkind: Secret\nmetadata:\n  name: core\nstringData:\n  model-key: sk-test\n', [{ apiVersion: 'v1', kind: 'Secret', metadata: { name: 'core' }, stringData: { 'model-key': 'sk-test' } }]],
    ['resources:\n  - core.yaml\n  - masker.yaml\nsecretGenerator:\n  - name: core\n    files:\n      - model-key=keys/a\n',
        [{ resources: ['core.yaml', 'masker.yaml'], secretGenerator: [{ name: 'core', files: ['model-key=keys/a'] }] }]],
    ['-   k: v\n    l: w\n- x\n-\n  m: o', [[{ k: 'v', l: 'w' }, 'x', { m: 'o' }]]],
    ['k:\n# c\n  l: v\n    # d\n  m:\n    - a\n', [{ k: { l: 'v', m: ['a'] } }]],
    ['$patch: delete\napp.kubernetes.io/name: x\n__proto__: z\n', [{ $patch: 'delete', 'app.kubernetes.io/name': 'x', ['__proto__']: 'z' }]],
]));

test('@lesson a key a reader of YAML types refused at its line, as Ruby\'s reader and kustomize\'s of a kustomization type it where Perl\'s keeps its text, two of them one key: `010`, `1.0`, `1e3`, `true`, `on`, `yes`, `Null`, `y`, `0x1F`, `1_000`, `.5`, `.inf`, a date, `0b-1`, `0o-7`; in a flow map, as a list\'s item; `1-2`, `v1`, `x1`, `_1`, `.e` read', () => reads([
    ...['010', '1.0', '1e3', 'true', 'false', 'null', 'on', 'yes', 'Null', 'y', 'N', '0x1F', '1_000', '1', '.5', '.inf', '2026-12-19', '0b-1', '0o-7', '0b_-1'].map((key) => [`a: b\n${key}: x`, at(2)] as const),
    ['k: {a: b, on: c}', at(1)],
    ['k:\n  - a: b\n  - 010: c', at(3)],
    ['1-2: a\nv1: b\nx1: c\n_1: d\n.e: e\nk: {1-2: f}', [{ '1-2': 'a', v1: 'b', x1: 'c', _1: 'd', '.e': 'e', k: { '1-2': 'f' } }]],
]));

test('a scalar on its line read as libyaml reads it, a plain one typed as YAML 1.1 types it: plain with a colon, a hash or quotes inside, double-quoted with JSON\'s escapes, single-quoted, a comment past it', () => reads([
    ['k: -c\nl: a:b\nm: a#b\nj: it\'s\no: a "b"\np: ${{ x }}\nq: x, y [z] {w}\nr: https://x:80/y # c\ns: v  # c', [{ k: '-c', l: 'a:b', m: 'a#b', j: 'it\'s', o: 'a "b"', p: '${{ x }}', q: 'x, y [z] {w}', r: 'https://x:80/y', s: 'v' }]],
    ['k: true\nl: null\nm: ~\nj: 010\no: 1.5\np: -2\nq: "010"', [{ k: true, l: null, m: null, j: 8, o: 1.5, p: -2, q: '010' }]],
    ['k: "a: b # c"\nl: "x\\"y\\\\z\\n\\t\\u00e9"\nm: \'it\'\'s # x\' # c\nj: ""\no: \'\'', [{ k: 'a: b # c', l: 'x"y\\z\n\t\u00e9', m: 'it\'s # x', j: '', o: '' }]],
]));

test('a flow map or list on its line read as libyaml reads it: empty, nested, spaces inside, the plain scalars the repository writes in one', () => reads([
    ['k: {}\nl: []', [{ k: {}, l: [] }]],
    ['k: {name: core, envs: [core.env]}', [{ k: { name: 'core', envs: ['core.env'] } }]],
    ['k: [ -c, --encoding=UTF8, x=y, /spec/a/-, <commit> ]', [{ k: ['-c', '--encoding=UTF8', 'x=y', '/spec/a/-', '<commit>'] }]],
    ['k: [a b, "c: d", \'e # f\', {g: [h]}] # c', [{ k: ['a b', 'c: d', 'e # f', { g: ['h'] }] }]],
    ['- [a]\n- {b: c}', [[['a'], { b: 'c' }]]],
]));

test('a block scalar of `|`, `|-`, `>` or `>-` read as libyaml reads it: its lines as they stand or folded, its empty lines, a `#` inside its text, one LF at its end or none', () => reads([
    ['k: |\n  a\n    b\n\n  # not a comment\nl: v', [{ k: 'a\n  b\n\n# not a comment\n', l: 'v' }]],
    ['k: |-\n  a\n  b\n', [{ k: 'a\nb' }]],
    ['k: >\n  a\n  b\n\n  c\n', [{ k: 'a b\nc\n' }]],
    ['k: >-\n  a\n\n\n  b', [{ k: 'a\n\nb' }]],
    ['k: |\n  a', [{ k: 'a' }]],
    ['k: |\n\n  a\n\n\nl: v', [{ k: '\na\n', l: 'v' }]],
    ['- |\n  a\n- >-\n  b\n  c', [['a\n', 'b c']]],
]));

test('an anchor and its alias read as libyaml reads them: a map\'s, a list\'s, a scalar\'s; documents parted by `---`; a byte order mark first; a text of comments none', () => reads([
    ['k: &a\n  x: z\nl: *a\nm: &b [c]\nj: *b\no: &c v\np: *c', [{ k: { x: 'z' }, l: { x: 'z' }, m: ['c'], j: ['c'], o: 'v', p: 'v' }]],
    ['- &a-1_B x\n- *a-1_B', [['x', 'x']]],
    ['a: 1\n---\nb: 2\n', [{ a: 1 }, { b: 2 }]],
    ['\ufeffk: v', [{ k: 'v' }]],
    ['# c\n\n  # d\n', []],
    ['', []],
]));

test('@lesson a character no form read holds refused at its line, whatever stands beside it: a tab, a CR, a NEL, an LS, a PS, a byte order mark past the text\'s first character, a control character, a surrogate alone, U+FFFE', () => reads([
    ['stringData:\t{model-key: sk}', at(1)],
    ['k: v\n\tl: w', at(2)],
    ['k: v # c\n \t\nl: w', at(2)],
    ['k: [a\n\tb]', at(2)],
    ['k: |\n  a\tb', at(2)],
    ['k: v\r\nl: w', at(1)],
    ['a: 1\rb: 2', at(1)],
    ['kind: Secret # c\u0085metadata: {name: masker}', at(1)],
    ['k: v\u2028l: w', at(1)],
    ['k: v\u2029l: w', at(1)],
    ['k: v\n\ufeffl: w', at(2)],
    ['k: [a # c\n\ufeff]', at(2)],
    ['k: a\ufeffb', at(1)],
    ['\ufeff\ufeffk: v', at(1)],
    ['k: x\u0000', at(1)],
    ['k: x\u007f', at(1)],
    ['k: x\u0090', at(1)],
    ['k: x\ud800', at(1)],
    ['k: x\ufffe', at(1)],
    ['k: v\nl: w\nm: x\u0001', at(3)],
]));

test('@lesson a collection or a scalar going on past its line refused at the line it starts on: a flow list or map, one with a comment inside, a quoted scalar, a plain one; a document\'s mark inside a flow collection at its own line', () => reads([
    ['k: [a,  # c\n  b]', at(1)],
    ['k: [a, #b]', at(1)],
    ['k: [a \'b\'\n\n  c]', at(1)],
    ['k: {x: a \'b\'\n\n  c}', at(1)],
    ['k: [a,\n  b]', at(1)],
    ['k: {a: 1,\n  b: 2}', at(1)],
    ['k: [\n  a\n]', at(1)],
    ['k: [a,\n--- b]', at(2)],
    ['k: [a,\n... b]', at(2)],
    ['k: "a\n  b"', at(1)],
    ['k: \'a\n  b\'', at(1)],
    ['k: a\n  b', at(2)],
    ['- a\n  b', at(2)],
]));

test('@lesson a document\'s mark but `---` alone between two documents refused at its line: `...`, `---` with more on its line, a `---` before the first document or past the last, two together, a directive', () => reads([
    ['k: v\n...', at(2)],
    ['k: v\n...\n---\nl: w', at(2)],
    ['k: v\n--- # c\nl: w', at(2)],
    ['k: v\n--- l: w', at(2)],
    ['---\nk: v', at(1)],
    ['# c\n---\nk: v', at(2)],
    ['k: v\n---\n---\nl: w', at(3)],
    ['k: v\n---', at(2)],
    ['k: v\n---\n# c\n', at(2)],
    ['---\n---\nk: v', at(1)],
    ['%YAML 1.2\n---\nk: v', at(1)],
]));

test('@lesson a key of a form not read refused at its line: quoted, begun by a dash, a blank before its colon or none past it, a `?`, a merge, a key given twice, a flow map\'s with no space past its colon or no value, a flow collection\'s trailing comma, a missing one or another mark or character in its place', () => reads([
    ['"k": v', at(1)],
    ['-a: v', at(1)],
    ['k: v\nl:w', at(2)],
    ['k: [[a] b]', at(1)],
    ['k: [a {b: c}]', at(1)],
    ['k: {a: [b] c: d}', at(1)],
    ['k: [a}b]', at(1)],
    ['k: ["a"xb]', at(1)],
    ['k: {a: [b]xc: d}', at(1)],
    ['\'k\': v', at(1)],
    ['k : v', at(1)],
    ['kind : Secret', at(1)],
    ['a b: c', at(1)],
    ['? k\n: v', at(1)],
    ['<<: {a: b}', at(1)],
    ['k: v\nl: w\nk: x', at(3)],
    ['k: {a:b}', at(1)],
    ['k: {a: }', at(1)],
    ['k: {"a": b}', at(1)],
    ['k: {a: 1, a: 2}', at(1)],
    ['k: [a, ]', at(1)],
]));

test('@lesson a key longer than 1024 characters refused at its line, as libyaml refuses a key whose colon stands past them: a map\'s, a list item\'s, a flow map\'s; one of 1024 read', () => reads([
    [`${'k'.repeat(1024)}: v`, [{ ['k'.repeat(1024)]: 'v' }]],
    [`- ${'k'.repeat(1024)}: v`, [[{ ['k'.repeat(1024)]: 'v' }]]],
    [`m: {${'k'.repeat(1024)}: v}`, [{ m: { ['k'.repeat(1024)]: 'v' } }]],
    [`a: b\n${'k'.repeat(1025)}: v`, at(2)],
    [`l:\n  - x\n  - ${'k'.repeat(1025)}: v`, at(3)],
    [`m: {a: b, ${'k'.repeat(1025)}: v}`, at(1)],
]));

test('@lesson a scalar of a form not read refused at its line: begun by an indicator, a tag among them; an escape JSON does not read or of a surrogate; a quote not closed; a flow one holding a `:`, a `?`, a `#` or a quote, or a dash alone', () => reads([
    ...['!!str x', '!x v', '%x', '@x', '`x', '?x', ':x', ',x', ']x', '- a', 'a: b', 'a:', '"a" b', '[a]#c'].map((value) => [`k: ${value}`, at(1)] as const),
    ...['\\x41', '\\/', '\\0', '\\e', '\\N', '\\U0001F600', '\\\'', '\\ud800', '\\uD800', '\\ud83d\\ude00'].map((escape) => [`k: "${escape}"`, at(1)] as const),
    ['k: "a', at(1)],
    ['k: \'a', at(1)],
    ...['a:b', 'a?b', 'a#b', 'a\'b', 'a"b', '-', '- a', 'host:5000/x', '*a', '&a b', '!x', '|', '>a', '%x', '@x', '`x', ':a', '?a', ']'].map((value) => [`k: [${value}]`, at(1)] as const),
    ['k: }x', at(1)],
    ['k: {a: host:5000/x}', at(1)],
]));

test('@lesson a plain scalar another reader of YAML types otherwise refused at its line, where its text would be read, as YAML 1.1\'s readers -- kustomize\'s, Ruby\'s, Python\'s -- read null, a boolean, a number, a time, a merge or a value: `Null`, `yes`, `On`, `y`, `True` and their cases, `=`, `<<`; a number of a sign, a base\'s prefix, `_` or `,`, a leading zero, a dot first or last, an exponent, base 60, infinite or not one; a date and its time, its year signed, its parts of one digit; on a block\'s line, in a flow list or map, as an item; the same quoted, and the forms of one type, a date signed among them, read', () => reads([
    ...['Null', 'NULL', 'nULL', 'yes', 'Yes', 'NO', 'On', 'off', 'y', 'Y', 'n', 'N', 'True', 'FALSE', 'tRUE', '=', '<<'].map((value) => [`k: ${value}`, at(1)] as const),
    ...['+5', '0x1F', '0o17', '0b101', '1_000', '1,000', '08', '-0400', '.5', '5.', '1e3', '-1.5E-3', '12:30', '1:2:3', '.inf', '-.Inf', '.NaN', '0x1_F', '0x1,F', '0b1,0', '1.5_0', '.5_0', '.5e+3', '1,000.5'].map((value) => [`a: b\nk: ${value}`, at(2)] as const),
    ...['2026-12-19', '2026-12-19T11:00:00Z', '2026-12-19 11:00:00.5 +01:00', '2026-1-5', '2026-12-19 1:00:00', '2026-12-19 1:2:3', '2026-12-19 11:00:00 -5', '-2026-12-19 11:00:00', '-2026-12-19T11:00:00Z'].map((value) => [`k: ${value}`, at(1)] as const),
    ['k: [a, Null]', at(1)],
    ['k: {a: 0x1F}', at(1)],
    ['l:\n  - x\n  - yes', at(3)],
    ['k: "Null"\nl: \'yes\'\nm: "0x1F"\nj: \'2026-12-19\'', [{ k: 'Null', l: 'yes', m: '0x1F', j: '2026-12-19' }]],
    ['k: 0400\nl: true\nm: null\nj: ~\no: -2\np: 1.5\nq: 0', [{ k: 256, l: true, m: null, j: null, o: -2, p: 1.5, q: 0 }]],
    ['k: 1.2.3\nl: 10.0.0.1\nm: 512Mi\nj: 500m\no: 8080:80\np: v1\nq: 2026-12-19-x\nr: 1-2', [{ k: '1.2.3', l: '10.0.0.1', m: '512Mi', j: '500m', o: '8080:80', p: 'v1', q: '2026-12-19-x', r: '1-2' }]],
    ['m: -2026-12-19\nj: +2026-12-19 11:00:00', [{ m: '-2026-12-19', j: '+2026-12-19 11:00:00' }]],
]));

test('@lesson a plain scalar a number once each `_` and `,` past its first character is taken out refused at its line, as Ruby\'s reader takes them out before an integer and kustomize\'s each `_`: `-_1`, `+,1`, `0_x1F`, `0,b1`, `-0_b1`, `0b_`, `1e1_0`, `-_.5`, `1.5,0`; a base\'s digits signed past its prefix, `0b-1`, `0o+7`, which kustomize\'s reads as a number; a dot and an exponent, `.e+1`, which Ruby\'s cannot read; a time\'s fraction past a comma; a zero signed and a number of more than 15 digits, which no number of JavaScript\'s holds as the others do; `_1`, `.`, `-.`, `+_`, `.e`, `1.e` and 15 digits read', () => reads([
    ...['-_1', '+,1', '0_x1F', '+0_x1f', '0,b1', '-0_b1', '0b_', '1e1_0', '1e_10', '1.5e1_0', '-_.5', '1.5,0', '.5,0', '0b-1', '0b+1', '0o-7', '0o+7', '0b_-1', '0_b-1', '0b-1_0', '.e+1', '-.e-5', '-0', '-0.0', '9007199254740993', '-9007199254740993', '2026-12-19 11:00:00,5', '2026-12-19T11:00:00,5Z'].map((value) => [`a: b\nk: ${value}`, at(2)] as const),
    ['k: [a, -_1]', at(1)],
    ['k: _1\nl: .\nm: -.\nj: +_\no: .e\np: 1.e\nq: 999999999999999\nr: -999999999999999', [{ k: '_1', l: '.', m: '-.', j: '+_', o: '.e', p: '1.e', q: 999999999999999, r: -999999999999999 }]],
]));

test('@lesson a double-quoted or a single-quoted scalar of 9 million characters read, where a regular expression\'s stack would end the reader with no line; one not closed, its last quote doubled among them, or of an escape not read or of a surrogate\'s, past them refused at its line', () => {
    const long = '.'.repeat(9_000_000);
    assert.equal((documentsOf(`k: "${long}\\n\\"\\u00e9"\n`)[0] as { k: string }).k, `${long}\n"\u00e9`);
    assert.equal((documentsOf(`k: '${long}''x'\n`)[0] as { k: string }).k, `${long}'x`);
    reads([[`a: b\nk: "${long}`, at(2)], [`a: b\nk: "${long}\\x41"`, at(2)], [`a: b\nk: "${long}\\ud800"`, at(2)]]);
    reads([[`a: b\nk: '${long}`, at(2)], [`a: b\nk: '${long}''`, at(2)], [`a: b\nk: '${long}'' # c`, at(2)]]);
});

test('@lesson a collection nested past 512 levels refused at its line, so that no depth ends the reader\'s stack with no line: maps or lists of blocks, flow lists or maps in a map, flow lists within block maps; 512 levels and 600 maps side by side read', () => {
    const maps = (n: number): string => `${Array.from({ length: n }, (_, i) => `${' '.repeat(i)}k:`).join('\n')} v`;
    const lists = (n: number): string => `${Array.from({ length: n }, (_, i) => `${' '.repeat(i)}-`).join('\n')} v`;
    const flow = (open: string, close: string, n: number): string => `k: ${open.repeat(n - 1)}v${close.repeat(n - 1)}`;
    const within = (n: number): string => `${maps(500).slice(0, -2)} ${'['.repeat(n)}v${']'.repeat(n)}`;
    for (const [form, text, read] of [
        ['block maps', maps(512), true], ['block maps', maps(513), at(513)],
        ['block lists', lists(512), true], ['block lists', lists(513), at(513)],
        ['flow lists in a map', flow('[', ']', 512), true], ['flow lists in a map', flow('[', ']', 513), at(1)], ['flow lists in a map', flow('[', ']', 5000), at(1)],
        ['flow maps in a map', flow('{k: ', '}', 512), true], ['flow maps in a map', flow('{k: ', '}', 513), at(1)],
        ['flow lists within block maps', within(12), true], ['flow lists within block maps', within(13), at(500)],
        ['600 maps side by side', Array(600).fill('- k: v').join('\n'), true],
    ] as const) {
        const got = readOf(text);
        assert.deepEqual(read === true ? Array.isArray(got) : got, read, form);
    }
});

test('@lesson a block scalar of a form not read refused at its line: a header with an indent or a keep or a comment, one of no line, a line less indented than its first, a folded line more indented than its first', () => reads([
    ...['|+', '|2', '>1', '|-2', '>+', '| # c'].map((header) => [`k: ${header}\n  a\n`, at(1)] as const),
    ['k: |\nl: v', at(1)],
    ['k: |', at(1)],
    ['k: |\n    a\n  b', at(3)],
    ['k: >\n  a\n    b\n  c', at(3)],
    ['k: >-\n  a\n   b', at(3)],
]));

test('@lesson a key or an item with no value refused at its line, where libyaml reads null: a list at its key\'s own indent, an item empty beside a sibling, a comment past a key\'s colon, a dash or an anchor', () => reads([
    ['k:', at(1)],
    ['k:\nl: v', at(1)],
    ['-\n- x', at(1)],
    ['items:\n-\n- kind: Secret', at(1)],
    ['k:\n- a\n- b', at(1)],
    ['k:\n  - a\n  -\n  - b', at(3)],
    ['k: # c\n  l: v', at(1)],
    ['- # c\n  l: v', at(1)],
    ['k: &a # c\n  l: v', at(1)],
    ['k: &a\nl: v', at(1)],
]));

test('@lesson a line past what its indent belongs to refused at its line: a root that is a scalar or a flow collection, a line more or less indented than its siblings, an item past a map\'s key, a map past a list', () => reads([
    ['foo', at(1)],
    ['-c', at(1)],
    ['{a: 1}', at(1)],
    ['[a, b]', at(1)],
    ['"k"', at(1)],
    ['|\n  a', at(1)],
    ['k: v\n  l: w', at(2)],
    ['k:\n  l: v\n m: w', at(3)],
    ['a: 1\n- b', at(2)],
    ['- a\nk: v', at(2)],
    ['- - a', at(1)],
    ['  k: v\nl: w', at(2)],
]));

test('@lesson an anchor or an alias of a form not read refused at its line: an anchor given twice, at once or nested, an alias inside its own anchor\'s node, an anchor on an anchor, an alias of no anchor before it or with more past it, an anchor of a character libyaml refuses', () => reads([
    ['a: &x 1\nb: &x 2\nc: *x', at(2)],
    ['a: &y\n  b: &y 1\nc: *y', at(2)],
    ['a: &x\n  b: *x', at(2)],
    ['k: &a &b v', at(1)],
    ['k: *a', at(1)],
    ['k: *a\nl: &a v', at(1)],
    ['k: &a v\nl: *a # c', at(2)],
    ['k: &a.b x', at(1)],
    ['k: &a:b x', at(1)],
]));

test('@lesson a line ending in a space refused at its line, a line of spaces alone among them', () => reads([
    ['k: v ', at(1)],
    ['k: v\nl: w \nm: x', at(2)],
    ['k: |\n  a \n', at(2)],
    ['k: v\n \nl: w', at(2)],
]));

test('@lesson a refusal says its line and its form alone, no word of the text: a provider\'s key on a refused line stays out of the message', () => {
    for (const text of ['stringData: {model-key: ]sk-live-1}', 'model-key: sk-live-1 ', 'k: v\nmodel-key: "sk-live-1\\x"', 'model-key: [sk-live-1,\n  b]']) {
        assert.throws(() => documentsOf(text), (error: Error) => /^line \d+: [a-z]/.test(error.message) && !error.message.includes('sk-live-1'), JSON.stringify(text));
    }
});

test('@lesson each refusal names its form, for the installer to find it in the guide: a character, a line\'s end, a document\'s mark, a line past its indent, a key, a value, an anchor, an alias, a block scalar, a flow collection, a quoted or a plain scalar', () => {
    for (const [text, said] of [
        ['k:\tv', 'line 1: a tab'],
        ['k: v\r\n', 'line 1: a CR'],
        ['k: v\u2028', 'line 1: a line end but LF'],
        ['k: v\n\ufeffl: w', 'line 2: a byte order mark past the text\'s first character'],
        ['k: x\u0000', 'line 1: a character YAML refuses'],
        ['k: v ', 'line 1: a line ending in a space'],
        ['---\nk: v', 'line 1: a separator with no document before it'],
        ['k: v\n...', 'line 2: a document\'s mark of a form not read'],
        ['k: v\n---', 'line 2: a separator with no document past it'],
        ['k: v\n  l: w', 'line 2: a line past what its indent belongs to'],
        ['k : v', 'line 1: a line that is no key of the forms read'],
        ['k: v\nk: w', 'line 2: a key given twice'],
        [`${'k'.repeat(1025)}: v`, 'line 1: a key longer than 1024 characters'],
        ['k: # c\n  l: v', 'line 1: a comment past a key\'s colon, a list\'s dash or an anchor'],
        ['k:\n- a', 'line 1: a list at its key\'s own indent'],
        ['k:', 'line 1: a key or an item with no value'],
        ['k: &a &b v', 'line 1: an anchor on an anchor or an alias'],
        ['a: &x 1\nb: &x 2', 'line 2: an anchor given twice'],
        ['k: &a v\nl: *a # c', 'line 2: an alias of a form not read'],
        ['a: &x\n  b: *x', 'line 2: an alias inside its own anchor\'s node'],
        ['k: *a', 'line 1: an alias of no anchor before it'],
        ['k: |+\n  a', 'line 1: a block scalar\'s header of a form not read'],
        ['k: |', 'line 1: a block scalar of no line'],
        ['k: |\n    a\n  b', 'line 3: a block scalar\'s line less indented than its first'],
        ['k: >\n  a\n    b', 'line 3: a folded scalar\'s line more indented than its first'],
        ['k: "a" b', 'line 1: more on its line past its value'],
        ['k: {a:b}', 'line 1: a flow map\'s key of a form not read'],
        ['k: [a,', 'line 1: a flow list not closed on its line'],
        ['k: {a: b', 'line 1: a flow map not closed on its line'],
        ['k: [a, #b]', 'line 1: a comment inside a flow map or list'],
        ['k: "a', 'line 1: a double-quoted scalar not closed on its line, or an escape not read'],
        ['k: "\\ud800"', 'line 1: an escape of a surrogate'],
        ['k: \'a', 'line 1: a single-quoted scalar not closed on its line'],
        ['k: !x v', 'line 1: a plain scalar of a form not read'],
        ['k: Null', 'line 1: a plain scalar another reader of YAML types otherwise'],
        ['on: v', 'line 1: a key a reader of YAML types'],
        [`k: ${'['.repeat(512)}${']'.repeat(512)}`, 'line 1: a collection nested past 512 levels'],
    ] as const) assert.throws(() => documentsOf(text), (error: Error) => error.message === said, JSON.stringify(text));
});
