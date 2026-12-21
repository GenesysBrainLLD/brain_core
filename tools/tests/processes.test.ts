// A test does not start a process outside the run's process group: tools/tests/processes.ts, which refuses one, held to what it reads,
// what it refuses and what it lets pass. The runner checks every test file, this one too, so no form the check refuses stands in a string
// here: each is named through what processes.ts exports, and the sources that hold the forms are fixtures no test imports, read as text
// from testing/leaves-the-group/ -- a test file that leaves a detached child behind, and one statement a form, named by the comment that
// ends it, the forms these tests require the check to read. Each case runs in a sandbox of its own: this tree, its one site excepted; the
// detached child, refused at its options; each form, in a test file and in the modules it reaches; which modules are read; each site's
// line and column; the controls beside their positive controls; the exception in tools/tests/run.ts; a specifier as Node's loader takes
// it, an import's path not read for words, and a test file the check cannot read left to Node.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { testFiles } from './files.ts';
import { DETACHED, EXCEPTIONS, WORDS, outsideTheGroup } from './processes.ts';

const REPO = join(import.meta.dirname, '../..');
const FIXTURES = join(import.meta.dirname, 'testing/leaves-the-group');

/** A statement of the fixture, as written, and the site and form its comment names. */
type Line = { readonly text: string; readonly site: 'member' | 'name' | 'string' | 'template'; readonly form: string };

const LINES: readonly Line[] = readFileSync(join(FIXTURES, 'forms.ts.txt'), 'utf8').split('\n')
    .filter((text) => text !== '' && !text.startsWith('//'))
    .map((text) => {
        const named = /^.*; \/\/ (member|name|string|template) (.+)$/.exec(text);
        if (named === null) throw new Error(`a statement of the fixture names no site and form: ${text}`);
        return { text, site: named[1] as Line['site'], form: named[2] };
    });

const MEMBER_WHY = 'Node starts a child with it in a session and a process group of its own';

/** What the check says of a statement of the fixture, and why. */
function said(line: Line): { what: string; why: string } {
    if (line.site === 'member') return { what: `a member ${line.form} of an object, not the literal false`, why: MEMBER_WHY };
    const why = WORDS.find((w) => w.word === line.form)?.why ?? 'a form the check does not read';
    return { what: line.site === 'name' ? `a call or property named ${line.form}` : `${line.form} in a ${line.site}`, why };
}

/** A problem as `module:line | what | test file | why`, its column aside. */
function parts(problem: string): string {
    const m = /^([^:]+:\d+):\d+: (.+?), reached from (\S+): (.+)$/.exec(problem);
    return m === null ? `not a problem sentence: ${problem}` : `${m[1]} | ${m[2]} | ${m[3]} | ${m[4]}`;
}

/** A problem's `module:line:column`. */
function at(problem: string): string {
    return problem.slice(0, problem.indexOf(': '));
}

/** A directory holding `files`, repo-relative paths to their text; the caller removes it. */
function sandbox(files: Readonly<Record<string, string>>): string {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), 'processes-'));
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), text);
    }
    return dir;
}

/** A module that holds one site, the member form. */
const HELD = `spawn(process.execPath, [], { ${DETACHED}: true });\n`;
const HELD_SAID = `a member ${DETACHED} of an object, not the literal false`;

test('this tree: no test reaches a process outside the run\'s group but the runner\'s own spawn, which is found and excepted', () => {
    const files = testFiles(REPO);
    assert.ok(files.includes('tools/tests/processes.test.ts'), 'this file is read with the others, and has no exception');
    assert.deepEqual(EXCEPTIONS.map((e) => [e.file, e.form, e.count]), [['tools/tests/run.ts', DETACHED, 1]]);
    assert.deepEqual(outsideTheGroup(REPO, files), []);
    // Not vacuous: without the exception, the same call names the runner's spawn, and nothing else.
    const line = readFileSync(join(REPO, 'tools/tests/run.ts'), 'utf8').split('\n').findIndex((l) => l.includes(`${DETACHED}: true`)) + 1;
    assert.ok(line > 0, 'the runner spawns node --test in a group of its own');
    const without = outsideTheGroup(REPO, files, []);
    assert.equal(without.length, 1, without.join('\n'));
    assert.ok(without[0].startsWith(`tools/tests/run.ts:${line}:`) && without[0].includes(`: ${HELD_SAID}, reached from `), without[0]);
});

test('a test file that starts a child detached and deaf to SIGTERM is refused at the child\'s options', () => {
    const dir = sandbox({ 'services/probe.test.ts': readFileSync(join(FIXTURES, 'detached-child.ts.txt'), 'utf8') });
    try {
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)), [
            `services/probe.test.ts:5:97: ${HELD_SAID}, reached from services/probe.test.ts: ${MEMBER_WHY}`,
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** The fixture's statements by form: the member, a name, or a word in a string or a template. */
const FORMS = new Map<string, Line[]>();
for (const line of LINES) {
    const form = `${line.site === 'string' || line.site === 'template' ? 'word' : line.site} ${line.form}`;
    FORMS.set(form, [...(FORMS.get(form) ?? []), line]);
}

for (const [form, lines] of FORMS) {
    test(`${form}: refused in a test file, in a module it imports, two imports down, and through import()`, () => {
        const files: Record<string, string> = {};
        const expected: string[] = [];
        lines.forEach((line, i) => {
            const d = `services/s${i}`;
            Object.assign(files, {
                [`${d}/a.test.ts`]: `${line.text}\n`,
                [`${d}/b.test.ts`]: `import './b.ts';\n`,
                [`${d}/b.ts`]: `${line.text}\n`,
                [`${d}/c.test.ts`]: `import { c } from './c1.ts';\n`,
                [`${d}/c1.ts`]: `export * from './c2.ts';\n`,
                [`${d}/c2.ts`]: `export const c = 1;\n${line.text}\n`,
                [`${d}/d.test.ts`]: `await import('./d.ts');\n`,
                [`${d}/d.ts`]: `${line.text}\n`,
            });
            const { what, why } = said(line);
            for (const [module, from] of [['a.test.ts:1', 'a.test.ts'], ['b.ts:1', 'b.test.ts'], ['c2.ts:2', 'c.test.ts'], ['d.ts:1', 'd.test.ts']]) {
                expected.push(`${d}/${module} | ${what} | ${d}/${from} | ${why}`);
            }
        });
        const dir = sandbox(files);
        try {
            assert.deepEqual(outsideTheGroup(dir, testFiles(dir)).map(parts), expected);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
}

test('the forms the check reads are the fixture\'s: the member, every name, every word, no more and no fewer', () => {
    const forms = (...sites: Line['site'][]): string[] => [...new Set(LINES.filter((l) => sites.includes(l.site)).map((l) => l.form))].sort();
    assert.deepEqual(forms('member'), [DETACHED]);
    assert.deepEqual(forms('name'), WORDS.filter((w) => w.name).map((w) => w.word).sort());
    assert.deepEqual(forms('string', 'template'), WORDS.map((w) => w.word).sort());
});

test('the modules read: every import of a literal path, a type-only one too, each module once, with the first test file in sorted order', () => {
    const dir = sandbox({
        'services/a.test.ts': [
            'import type { T } from \'./t.ts\';',
            'export { e } from \'./e.ts\';',
            'import r = require(\'./r.cjs\');',
            'const q = require(\'./q.mjs\');',
            'await import(`./n.ts`);',
            'import \'./p.js\';',
            'import \'./x\';',
            'import \'./shared.ts\';',
            '',
        ].join('\n'),
        'services/b.test.ts': 'import \'./shared.ts\';\n',
        'services/t.ts': HELD, 'services/e.ts': HELD, 'services/r.cjs': HELD, 'services/q.mjs': HELD, 'services/n.ts': HELD,
        'services/p.ts': HELD, 'services/x/index.ts': HELD, 'services/shared.ts': HELD,
    });
    try {
        // Given out of order: the test file named is the first in sorted order, whatever the order given.
        assert.deepEqual(outsideTheGroup(dir, ['services/b.test.ts', 'services/a.test.ts']).map(parts),
            ['e.ts', 'n.ts', 'p.ts', 'q.mjs', 'r.cjs', 'shared.ts', 't.ts', 'x/index.ts']
                .map((m) => `services/${m}:1 | ${HELD_SAID} | services/a.test.ts | ${MEMBER_WHY}`));
        assert.deepEqual(outsideTheGroup(dir, ['services/b.test.ts']).map(parts),
            [`services/shared.ts:1 | ${HELD_SAID} | services/b.test.ts | ${MEMBER_WHY}`]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a site is named at its line and column: a member, a property, a call, and each kind of literal that holds a word', () => {
    const word = WORDS.find((w) => !w.name)!.word;
    const name = WORDS.find((w) => w.name)!.word;
    const lines = [
        'const a = 1;',
        `  spawn(process.execPath, [], { stdio: 'ignore', ${DETACHED}: true });`,
        `  posix.${name}();`,
        `    ${name}();`,
        `  const s = "x ${word}";`,
        `  const t = \`x ${word}\`;`,
        '  const h = `' + word + ' ${a}`;',
        '  const m = `${a} ' + word + ' ${a}`;',
        '  const l = `${a} ${a} ' + word + '`;',
    ];
    const columns = [
        lines[1].indexOf(DETACHED), lines[2].indexOf(name), lines[3].indexOf(name), lines[4].indexOf('"'), lines[5].indexOf('`'),
        lines[6].indexOf('`'), lines[7].indexOf('}'), lines[8].lastIndexOf('}'),
    ];
    const dir = sandbox({ 'services/a.test.ts': `${lines.join('\n')}\n` });
    try {
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)).map(at), columns.map((c, i) => `services/a.test.ts:${i + 2}:${c + 1}`));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('controls, beside their positive controls: detached false, the forms in comments, the word detached in a string, '
    + 'an import that resolves to nothing, a bare specifier, a path into node_modules, a module through a link, a JSON module', () => {
    const statements = LINES.map((l) => l.text);
    const json = `{ "${DETACHED}": true }\n`;
    const dir = sandbox({
        'services/quiet.test.ts': [
            `spawn(process.execPath, [], { ${DETACHED}: false });`,
            ...statements.map((s) => `// ${s}`),
            `/*\n${statements.join('\n')}\n*/`,
            `const proof = "the client key's ${DETACHED} ES256 JWS";`,
            'import \'./missing.ts\';',
            'import \'leaky\';',
            'import \'../node_modules/leaky/index.js\';',
            'import \'./linked/held.ts\';',
            'import \'./held-link.ts\';',
            'import data from \'./data.json\' with { type: \'json\' };',
            '',
        ].join('\n'),
        'services/loud.test.ts': [
            ...statements,
            'import \'../vendor/leaky/index.js\';',
            'import \'../elsewhere/held.ts\';',
            'import \'./data.ts\';',
            '',
        ].join('\n'),
        'node_modules/leaky/package.json': '{ "name": "leaky", "main": "index.js" }\n',
        'node_modules/leaky/index.js': HELD,
        'vendor/leaky/index.js': HELD,
        'elsewhere/held.ts': HELD,
        'services/data.json': json,
        'services/data.ts': `export default ${json}`,
    });
    try {
        symlinkSync(join(dir, 'elsewhere'), join(dir, 'services/linked'));
        symlinkSync(join(dir, 'elsewhere/held.ts'), join(dir, 'services/held-link.ts'));
        assert.deepEqual(outsideTheGroup(dir, ['services/quiet.test.ts']), []);
        // The same forms, out of the comments, and the same modules by a path this reads: each refused.
        assert.deepEqual(outsideTheGroup(dir, ['services/loud.test.ts']).map((p) => at(p).replace(/:\d+$/, '')), [
            'elsewhere/held.ts:1', 'services/data.ts:1', ...statements.map((_, i) => `services/loud.test.ts:${i + 1}`), 'vendor/leaky/index.js:1',
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the exception: one site of its form in tools/tests/run.ts passes, a second is refused, and so is another form there', () => {
    const name = WORDS.find((w) => w.name)!;
    const dir = sandbox({ 'tools/tests/run.ts': HELD, 'tools/tests/run.test.ts': 'import \'./run.ts\';\n' });
    try {
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)), []);
        assert.equal(outsideTheGroup(dir, testFiles(dir), []).length, 1, 'the one site is there, and excepted');
        const [exception] = EXCEPTIONS;
        writeFileSync(join(dir, 'tools/tests/run.ts'), `${HELD}${HELD}posix.${name.word}();\n`);
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)), [
            `tools/tests/run.ts:2:31: ${HELD_SAID}, reached from tools/tests/run.test.ts: ${MEMBER_WHY} `
                + `(tools/tests/run.ts may hold 1, ${exception.site}: ${exception.reason}; this is one more)`,
            `tools/tests/run.ts:3:7: a call or property named ${name.word}, reached from tools/tests/run.test.ts: ${name.why}`,
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a module is read as Node\'s loader takes its specifier: a query or a fragment dropped, the path as written first, a .js beside a .ts read as itself', () => {
    const dir = sandbox({
        'services/query.test.ts': 'import \'./q.ts?fresh\';\n',
        'services/q.ts': HELD,
        'services/dynamic.test.ts': 'await import(\'./d.ts?again\');\n',
        'services/d.ts': HELD,
        'services/fragment.test.ts': 'import \'./f.ts#one\';\n',
        'services/f.ts': HELD,
        'services/js.test.ts': 'import \'./h.js\';\n',
        'services/h.js': HELD,
        'services/h.ts': 'export const pid = 0;\n',
        // The positive control: the same site, imported plainly.
        'services/plain.test.ts': 'import \'./p.ts\';\n',
        'services/p.ts': HELD,
    });
    try {
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)).map((p) => `${at(p)} ${p.split(', reached from ')[1].split(':')[0]}`), [
            'services/d.ts:1:31 services/dynamic.test.ts', 'services/f.ts:1:31 services/fragment.test.ts', 'services/h.js:1:31 services/js.test.ts',
            'services/p.ts:1:31 services/plain.test.ts', 'services/q.ts:1:31 services/query.test.ts',
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('an import\'s path names a module, not a command: its words are not read, where the same word in a string is', () => {
    const word = WORDS.find((w) => /^[a-z_-]+$/.test(w.word))?.word ?? '';
    assert.notEqual(word, '');
    const dir = sandbox({
        'services/path.test.ts': `import { x } from './${word}.ts';\nexport { x };\n`,
        [`services/${word}.ts`]: 'export const x = 1;\n',
        'services/string.test.ts': `export const hint = 'start it with ${word}';\n`,
    });
    try {
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)).map(at), ['services/string.test.ts:1:21']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a test file the check cannot read is left to Node, which cannot run it either; its readable twin is refused', () => {
    const dir = sandbox({ 'services/locked.test.ts': HELD, 'services/open.test.ts': HELD });
    try {
        chmodSync(join(dir, 'services/locked.test.ts'), 0o000);
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)).map(at), ['services/open.test.ts:1:31']);
    } finally {
        chmodSync(join(dir, 'services/locked.test.ts'), 0o600);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a specifier that is no relative path is read for words: a data: URL import(), a require of a function of that name', () => {
    const word = WORDS.find((w) => /^[a-z_-]+$/.test(w.word))?.word ?? '';
    assert.notEqual(word, '');
    const dir = sandbox({
        'services/data.test.ts': `await import('data:text/javascript,console.log(${JSON.stringify(word)})');\n`,
        'services/own-require.test.ts': `const require = (command: string) => command;\nrequire('${word} sleep 30');\n`,
        // The control: the same word in a relative path is a module's name, not read.
        'services/path.test.ts': `import './${word}.ts';\n`,
        [`services/${word}.ts`]: 'export {};\n',
    });
    try {
        assert.deepEqual(outsideTheGroup(dir, testFiles(dir)).map(at), ['services/data.test.ts:1:14', 'services/own-require.test.ts:2:9']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
