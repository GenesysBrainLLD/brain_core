// The CLI contract probe (cliProbe.ts), independent of the gate, on the honest declaration and on the variants that touch
// the CLI's view: the honest view green, its four outputs that carry a secret each with its canary in the plaintext and
// none on a stdout; the series' secret_* variants red at gb auth status; every variant with an expectation of the probe,
// as expected.
//
// @lesson -- red with the probe's walk seeing x-gb-secret only on a property looked at from its parent (cliProbe.ts,
// secretSites): a secret below items, additionalProperties or a composition is no site, its output skipped green while the
// secret reaches the declared stdout of gb auth status. And red with a function of the gate's or of the declaration's
// among the probe's imports: a check that shares a walker with what it checks shares its blind spot, so the probe has its
// own walker, generator, validator and names, its values imported from node:crypto alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { canonical } from '../../packages/surface/src/emission.ts';
import { probeCliView, pyJsonDumps, pyRepr, type ProbeDocuments } from './cliProbe.ts';
import { applyVariant, honestEmissions } from './variants/apply.ts';
import { ALL_VARIANTS, SERIES22, VARIANTS22 } from './variants/all.ts';
import type { EmissionName, JsonObject, Variant } from './variants/types.ts';

/** What the probe reads, as it reads the committed files: the CLI's view and the documents its outputs point into. */
const VIEW: readonly EmissionName[] = ['cli.json', 'openapi-core.json', 'openapi-edge.json', 'openapi-internal.json'];

function honestView(): ProbeDocuments {
    const emissions = honestEmissions();
    const out: Record<string, unknown> = {};
    for (const name of VIEW) out[name] = JSON.parse(canonical(emissions[name]));
    return out;
}

function viewOf(variant: Variant): ProbeDocuments {
    const { committed } = applyVariant(variant);
    const out: Record<string, unknown> = {};
    for (const name of VIEW) out[name] = JSON.parse(committed[name]);
    return out;
}

test('the honest view is green: four outputs carry a secret, each canary in the plaintext and none on a stdout', () => {
    const result = probeCliView(honestView());
    assert.equal(result.ok, true, result.lines.join('\n'));
    assert.deepEqual(result.red, []);
    assert.deepEqual(result.unreadable, []);
    assert.equal(result.tally.outputs, 4);
    assert.equal(result.tally.canaries, 4);
    assert.equal(result.tally.inPlain, 4);
    assert.equal(result.tally.inStdout, 0);
    assert.equal(result.tally.admitted, 4);
    assert.equal(result.tally.unrepresentable, 0);
    assert.deepEqual(result.outputs.map((o) => `${o.command} ${o.status} ${o.kind}`).sort(), [
        'gb auth edge-token 201 projection', 'gb auth login 201 projection', 'gb keys adopt <keyId> 201 projection', 'gb keys create 201 projection',
    ]);
    // the edge token is the plaintext of the encrypted reply: the control holds there too
    const edge = result.outputs.find((o) => o.command === 'gb auth edge-token');
    assert.equal(edge?.encrypted, true);
    assert.deepEqual(edge?.canaries.map((c) => c.label), ['token']);
});

const CONTAINERS = ['array_items', 'map_values', 'allof_string', 'anyof_string', 'oneof_string', 'nested_marked', 'nested_unmarked_token'];

test('red on its own on the five containers of a secret and on the known names nested, at gb auth status', () => {
    const secrets = SERIES22.filter((v) => v.id.startsWith('secret_'));
    assert.deepEqual(secrets.map((v) => v.id), CONTAINERS.map((c) => `secret_${c}`));
    for (const variant of secrets) {
        const result = probeCliView(viewOf(variant));
        assert.equal(result.ok, false, variant.id);
        assert.deepEqual(result.red, ['gb auth status 200'], variant.id);
        const status = result.outputs.find((o) => o.command === 'gb auth status');
        assert.ok(status && status.leaked.length === 1, `${variant.id}: the canary reaches the declared stdout`);
        assert.equal(result.tally.inPlain, result.tally.canaries, `${variant.id}: each canary is in the plaintext, the control`);
    }
});

test('the 34 variants whose list holds the probe\'s expectation: 34 as expected', () => {
    const runs = VARIANTS22.filter((v) => v.probe?.from === 'model');
    assert.equal(runs.length, 34);
    const verdicts = runs.map((v) => `${v.id}: ${probeCliView(viewOf(v)).ok ? 'green' : 'red'}`);
    assert.deepEqual(verdicts, runs.map((v) => `${v.id}: ${v.probe?.verdict}`));
});

test('every variant with an expectation of the probe, its list\'s or this file\'s, as expected', () => {
    const expected = ALL_VARIANTS.filter((v) => v.probe !== undefined);
    assert.equal(expected.filter((v) => v.probe?.from === 'model').length, 41);
    const verdicts = expected.map((v) => `${v.id}: ${probeCliView(viewOf(v)).ok ? 'green' : 'red'}`);
    assert.deepEqual(verdicts, expected.map((v) => `${v.id}: ${v.probe?.verdict}`));
});

// @lesson -- red with a tuple's places read by no walk of the probe's, or made by its generator as items are (cliProbe.ts, secretSites and
// generate): a secret at a tuple's place is no site, its output skipped green, and a canary planned at a place has no value to stand in.
test('@lesson a secret at a tuple\'s place is a site of the probe\'s, at gb projects list: its canary placed at the place reaches the stdout, red; each canary in the plaintext, the control', () => {
    const variant = ALL_VARIANTS.find((v) => v.id === 'port_tuple_place_named_like_a_secret');
    assert.ok(variant !== undefined, 'the variant of a tuple\'s place');
    const result = probeCliView(viewOf(variant));
    const listed = result.outputs.find((o) => o.command === 'gb projects list');
    assert.deepEqual([result.ok, listed?.sites.map((s) => s.label), listed?.leaked], [false, ['data[].pair[1].apiKey'], ['data[].pair[1].apiKey']]);
    assert.deepEqual([result.tally.inPlain, result.tally.controlsFailed], [result.tally.canaries, 0], 'each canary in the plaintext, the control');
});

const BS = String.fromCharCode(92);
const cp = (code: number): string => String.fromCodePoint(code);

/**
 * 22 strings, each with the two forms the probe prints a value in: quoted, each character it does not print escaped
 * (pyRepr); and as JSON, each UTF-16 unit past printable ASCII escaped (pyJsonDumps). Each character outside printable
 * ASCII is written here by its code point.
 */
const PYTHON_PRINTS: ReadonlyArray<readonly [string, string, string]> = [
    [`plain`, `'plain'`, `"plain"`],
    [`it's`, `"it's"`, `"it's"`],
    [`say "hi"`, `'say "hi"'`, `"say ${BS}"hi${BS}""`],
    [`both ' and "`, `'both ${BS}' and "'`, `"both ' and ${BS}""`],
    [`back${BS}slash`, `'back${BS}${BS}slash'`, `"back${BS}${BS}slash"`],
    [`tab${cp(0x9)}here`, `'tab${BS}there'`, `"tab${BS}there"`],
    [`nl${cp(0xa)}here`, `'nl${BS}nhere'`, `"nl${BS}nhere"`],
    [`cr${cp(0xd)}here`, `'cr${BS}rhere'`, `"cr${BS}rhere"`],
    [`bell${cp(0x7)}`, `'bell${BS}x07'`, `"bell${BS}u0007"`],
    [`del${cp(0x7f)}`, `'del${BS}x7f'`, `"del${BS}u007f"`],
    [`c1${cp(0x85)}next`, `'c1${BS}x85next'`, `"c1${BS}u0085next"`],
    [`nbsp${cp(0xa0)}here`, `'nbsp${BS}xa0here'`, `"nbsp${BS}u00a0here"`],
    [`soft${cp(0xad)}hyphen`, `'soft${BS}xadhyphen'`, `"soft${BS}u00adhyphen"`],
    [`zwsp${cp(0x200b)}here`, `'zwsp${BS}u200bhere'`, `"zwsp${BS}u200bhere"`],
    [`ls${cp(0x2028)}here`, `'ls${BS}u2028here'`, `"ls${BS}u2028here"`],
    [`bom${cp(0xfeff)}here`, `'bom${BS}ufeffhere'`, `"bom${BS}ufeffhere"`],
    [`pua${cp(0xe000)}here`, `'pua${BS}ue000here'`, `"pua${BS}ue000here"`],
    [`astral${cp(0x1f600)}`, `'astral${cp(0x1f600)}'`, `"astral${BS}ud83d${BS}ude00"`],
    [`tag${cp(0xe0001)}`, `'tag${BS}U000e0001'`, `"tag${BS}udb40${BS}udc01"`],
    [`lone${cp(0xd800)}`, `'lone${BS}ud800'`, `"lone${BS}ud800"`],
    [`unassigned${cp(0x378)}`, `'unassigned${BS}u0378'`, `"unassigned${BS}u0378"`],
    [`ideographic${cp(0x3000)}space`, `'ideographic${BS}u3000space'`, `"ideographic${BS}u3000space"`],
];

test('the probe prints a value as Python does: repr on each character Python does not print, json.dumps by UTF-16 unit', () => {
    assert.equal(PYTHON_PRINTS.length, 22);
    for (const [value, repr, dumps] of PYTHON_PRINTS) {
        assert.equal(pyRepr(value), repr, `repr of ${JSON.stringify(value)}`);
        assert.equal(pyJsonDumps(value), dumps, `json.dumps of ${JSON.stringify(value)}`);
    }
});

/** A variant of the probe's own, on the declaration: a test reads the lines the report prints of its view. */
const onDeclaration = (id: string, mutate: (d: JsonObject) => void): Variant => ({ id, origin: { file: 'port', name: id }, target: 'declaration', expect: 'green', mutate });
const operationOf = (d: JsonObject, id: string): JsonObject => ((d.operations as JsonObject[]).find((o) => o.operationId === id) as JsonObject);

/** A secret whose label holds a no-break space, nested where the projection cannot represent it. */
const NBSP_LABEL = onDeclaration('probe_nbsp_label', (d) => {
    const label = `x${cp(0xa0)}y`;
    const credential = ((d.components as JsonObject).schemas as JsonObject).Credential as JsonObject;
    (credential.properties as JsonObject).inner = { type: 'object', properties: { [label]: { type: 'string', 'x-gb-secret': true } }, required: [label], additionalProperties: false };
});

/** An encrypted reply whose key's property holds a character beyond the BMP. */
const ASTRAL_REPLY_KEY = onDeclaration('probe_astral_reply_key', (d) => {
    const created = (operationOf(d, 'createEdgeToken').responses as JsonObject)['201'] as JsonObject;
    (created['x-gb-reply'] as JsonObject).replyKey = { in: 'body', property: `replyKey${cp(0x1f600)}` };
});

test('the report prints a secret\'s label and a reply key in Python\'s spelling: a no-break space by its code, a character beyond the BMP whole', () => {
    // The lines the report prints of the two views: the label in a list, its no-break space by its code; the reply key
    // as JSON, its character beyond the BMP as its two surrogates, each by its code.
    const nested = probeCliView(viewOf(NBSP_LABEL));
    assert.ok(nested.lines.includes(`  cli_stdout_exposes_a_canary: True (['inner.x${BS}xa0y'])`), nested.lines.join('\n'));
    assert.ok(nested.lines.includes(`  verdict: RED: the canary of ['inner.x${BS}xa0y'] reaches the declared stdout; secret(s) the projection cannot represent: ['inner.x${BS}xa0y']`));
    const astral = probeCliView(viewOf(ASTRAL_REPLY_KEY));
    assert.ok(astral.lines.includes(`  payload: the plaintext of the encrypted reply gbcrep/1 (the reply key {"in": "body", "property": "replyKey${BS}ud83d${BS}ude00"})`), astral.lines.join('\n'));
});

const PROBE_FILE = join(import.meta.dirname, 'cliProbe.ts');

/**
 * Every view the tests here read a verdict of the probe on: the honest one first, the series' secrets, every variant with
 * an expectation of the probe, and the two of the report's prints. A module the probe loads on one view alone is loaded
 * on one of these, or on no view a test reads.
 */
function testedViews(): Array<readonly [string, ProbeDocuments]> {
    const variants = new Map<string, Variant>();
    for (const variant of [...SERIES22.filter((v) => v.id.startsWith('secret_')), ...ALL_VARIANTS.filter((v) => v.probe !== undefined), NBSP_LABEL, ASTRAL_REPLY_KEY]) {
        variants.set(variant.id, variant);
    }
    return [['honest', honestView()], ...[...variants.values()].map((variant) => [variant.id, viewOf(variant)] as const)];
}

/**
 * What a child process runs: process's ways to a builtin replaced, each call recorded and refused, for a builtin taken through
 * `process` passes no loader; a resolve hook (registerHooks: synchronous, on every import and require) recording each URL; the
 * probe on each view of its stdin; the URLs, verdicts and calls written at exit, so that a module a run began to load is among them.
 */
const CHILD = [
    "import { registerHooks } from 'node:module';",
    "import { writeSync } from 'node:fs';",
    'const resolved = [];',
    'const escapes = [];',
    "for (const name of ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen']) {",
    "    if (typeof process[name] === 'function') process[name] = (...args) => { escapes.push(`${name}(${String(args[0])})`); throw new Error(`the probe called process.${name}`); };",
    '}',
    'registerHooks({ resolve(specifier, context, nextResolve) { const found = nextResolve(specifier, context); resolved.push(found.url); return found; } });',
    'const chunks = [];',
    'for await (const chunk of process.stdin) chunks.push(chunk);',
    'const { probeCliView } = await import(process.argv[1]);',
    "const verdicts = JSON.parse(Buffer.concat(chunks).toString('utf8')).map(([id, view]) => [id, probeCliView(view).ok]);",
    "process.on('exit', () => { writeSync(1, JSON.stringify({ resolved, verdicts, escapes })); });",
].join('\n');

test('the probe loads nothing but itself and node:crypto: every module the loader resolves once it is imported, in a process of its own, on every view the tests read', () => {
    const probe = pathToFileURL(PROBE_FILE).href;
    const views = testedViews();
    // The child is this runtime, with this process's options, so that it loads the probe's TypeScript as this one does;
    // no code made of a string (--disallow-code-generation-from-strings), so that a Function or an eval reached by a
    // name made at run time throws; and no test context of the runner's, which would make it report as a test file.
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, [...process.execArgv, '--disallow-code-generation-from-strings', '--input-type=module', '--eval', CHILD, probe],
        { input: JSON.stringify(views), encoding: 'utf8', env, timeout: 120_000 });
    assert.equal(run.status, 0, run.stderr);
    const { resolved, verdicts, escapes } = JSON.parse(run.stdout) as { resolved: string[]; verdicts: Array<[string, boolean]>; escapes: string[] };
    assert.deepEqual(escapes, [], 'a builtin taken through process');
    assert.ok(resolved.includes(probe), `the probe itself, as the loader resolved it: ${resolved.join(', ')}`);
    assert.deepEqual([...new Set(resolved)].filter((url) => url !== probe && url !== 'node:crypto'), [], 'a module beyond the probe and node:crypto');
    assert.deepEqual(verdicts, views.map(([id, view]) => [id, probeCliView(view).ok]), 'the verdicts of this process, view for view');
    assert.deepEqual(verdicts[0], ['honest', true], 'the honest view, green');
});

/**
 * Whether a / at the end of `code` starts a regular expression rather than a division: after an operator, a bracket that
 * opens, a comma, a semicolon or nothing, or after a keyword that takes an expression.
 */
function regexStarts(code: string): boolean {
    const before = code.replace(/\s+$/, '');
    if (before === '') return true;
    const word = /[A-Za-z_$][A-Za-z0-9_$]*$/.exec(before);
    if (word !== null) return ['return', 'typeof', 'case', 'in', 'of', 'void', 'throw', 'new', 'delete', 'yield', 'await', 'instanceof'].includes(word[0]);
    return '(,=:[!&|?{};+-*%<>~^'.includes(before[before.length - 1]);
}

/**
 * The code of a TypeScript source, its comments taken out: what the rules on the probe's text read. A string, a
 * template's text and a regular expression are kept as they are, and what opens a comment inside one of them opens none.
 */
function codeOf(source: string): string {
    let out = '';
    let at = 0;
    let depth = 0;
    // For each template's ${ still open, the depth of braces it closes at.
    const templates: number[] = [];
    const take = (end: number) => {
        out += source.slice(at, end);
        at = end;
    };
    const quoted = (start: number): number => {
        let i = start + 1;
        while (i < source.length && source[i] !== source[start] && source[i] !== '\n') i += source[i] === BS ? 2 : 1;
        return i + 1;
    };
    const templateText = (start: number): number => {
        for (let i = start; i < source.length; i++) {
            if (source[i] === BS) i++;
            else if (source[i] === '`') return i + 1;
            else if (source[i] === '$' && source[i + 1] === '{') {
                templates.push(depth);
                return i + 2;
            }
        }
        return source.length;
    };
    const regex = (start: number): number => {
        let i = start + 1;
        let inClass = false;
        while (i < source.length && source[i] !== '\n' && (source[i] !== '/' || inClass)) {
            if (source[i] === BS) i++;
            else if (source[i] === '[') inClass = true;
            else if (source[i] === ']') inClass = false;
            i++;
        }
        i++;
        while (i < source.length && /[a-z]/.test(source[i])) i++;
        return i;
    };
    while (at < source.length) {
        const c = source[at];
        if (c === '}' && templates.length > 0 && templates[templates.length - 1] === depth) {
            templates.pop();
            take(templateText(at + 1));
        } else if (c === '/' && source[at + 1] === '/') {
            const end = source.indexOf('\n', at);
            at = end < 0 ? source.length : end;
        } else if (c === '/' && source[at + 1] === '*') {
            const end = source.indexOf('*/', at + 2);
            at = end < 0 ? source.length : end + 2;
            out += ' ';
        } else if (c === "'" || c === '"') {
            take(quoted(at));
        } else if (c === '`') {
            take(templateText(at + 1));
        } else if (c === '/' && regexStarts(out)) {
            take(regex(at));
        } else {
            if (c === '{') depth++;
            else if (c === '}') depth--;
            take(at + 1);
        }
    }
    return out;
}

/**
 * What the probe's text may not hold outside its comments: each a way to reach a module, or a value, past its imports.
 * `process` and the global object whole -- a builtin taken through `process` by a name made at run time passes no loader's
 * hook --, and Function and eval however reached: called, by `call`, as `(0, eval)`, or as a function's `constructor`.
 */
const AROUND_THE_IMPORTS: ReadonlyArray<readonly [string, RegExp]> = [
    ['require(', /\brequire\s*\(/], ['import(', /\bimport\s*\(/], ['Function', /\bFunction\b/], ['eval', /\beval\b/], ['constructor', /\bconstructor\b/],
    ['getBuiltinModule', /getBuiltinModule/], ['globalThis', /\bglobalThis\b/], ['global', /\bglobal\b/], ['process', /\bprocess\b/],
    ['createRequire', /createRequire/], ['node:fs', /node:fs/], ['node:module', /node:module/],
];

test('the probe\'s text: its values imported from node:crypto alone, its types from the declaration\'s package alone, nothing imported for its effect, and no way around its imports', () => {
    const code = codeOf(readFileSync(PROBE_FILE, 'utf8'));
    const statements = [...code.matchAll(/(?:^|[;\n])\s*(import|export)\s+(type\s+)?[^;'"]*?\bfrom\s*(['"])([^'"\n]*)\3/g)];
    assert.ok(statements.length > 0, 'the probe imports');
    for (const [statement, , typeOnly, , from] of statements) {
        if (typeOnly !== undefined) assert.ok(from.includes('packages/surface/'), `${statement.trim()}: a type from the declaration's package alone`);
        else assert.equal(from, 'node:crypto', `${statement.trim()}: a value from node:crypto alone`);
    }
    assert.deepEqual([...code.matchAll(/(?:^|[;\n])\s*import\s*(['"])([^'"\n]*)\1/g)].map((m) => m[0].trim()), [], 'an import for its effect');
    for (const [what, pattern] of AROUND_THE_IMPORTS) assert.doesNotMatch(code, pattern, `${what} outside a comment`);
});

test('the rules on the probe\'s text read its code alone: a comment, a string, a template and a regular expression read as they are', () => {
    const source = ['// node:fs in a comment', "const a = '// not a comment, node:module';", 'const b = `${a} /* nor this */ ${`${1}`}`;', 'const c = /\\/*node:fs*\\//.test(a) ? 1 / 2 : 3;', '/* a block, globalThis */ const d = a;'].join('\n');
    const code = codeOf(source);
    assert.doesNotMatch(code, /in a comment|a block/);
    assert.match(code, /not a comment, node:module/);
    assert.match(code, /nor this/);
    assert.match(code, /node:fs\*/);
    assert.match(code, /const d = a/);
});
