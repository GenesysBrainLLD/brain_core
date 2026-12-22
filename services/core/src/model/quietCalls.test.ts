// The core's quiet fixtures of its model calls and its embeddings (testing/quietCalls.ts, ../embedding/testing/quietEmbeddings.ts):
// their runs of every outcome, each in a process of its own, whose output holds only the lines it writes last, so that nothing on the
// calls' path logs; and each fixture arming nothing when it is imported. Beside them, a worker's models built with no word on how its
// calls are sent is a type error.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble } from '../../../../packages/model-client/src/testing/transport.ts';
import type { runQuietEmbeddings } from '../embedding/testing/quietEmbeddings.ts';
import type { runQuietCalls } from './testing/quietCalls.ts';
import type { IngestWorkerOptions } from '../worker/ingestWorker.ts';

// @lesson -- red where a worker built with no word on how its calls are sent compiles: it sends the cache's fields and no Fast tier
// whatever the settings say. The construction below is a type error the tree's type check holds.
test('@lesson a worker\'s models without how the settings send a call is a type error', () => {
    const transport = providerDouble();
    // @ts-expect-error -- a worker's models with no word on how its calls are sent
    const models: IngestWorkerOptions['models'] = { transport, lineup: TEST_LINEUP };
    assert.equal(models.transport, transport);
    const whole: IngestWorkerOptions['models'] = { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST };
    assert.equal(whole.requests, CACHE_ON_NO_FAST);
});

const quietEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('NODE_')));
const childFlags = ['--disable-warning=ExperimentalWarning', '--unhandled-rejections=throw', '--input-type=module', '--eval'];

test('nothing is logged: calls\' and embeddings\' runs of every outcome run in a process whose stdout and stderr hold only the lines it writes last', () => {
    // A process of their own, so that whatever any route writes -- the console, the streams, the descriptors, a warning, an unhandled
    // rejection, a tick or a turn later -- is in its output once it has exited (it misses a write to another file and a message to a
    // diagnostics channel no one subscribes to), with Node's experimental warnings off (childFlags), so that one of the fake clock or
    // the stripped types cannot fail it. Each fixture's runs are counted against its list, so that one that skips any of them fails
    // rather than pass on an empty output; its last line on each stream, by console and by stream, shows it ran to its end.
    const calls: Awaited<ReturnType<typeof runQuietCalls>> = [
        'an answer', 'no text', 'a refusal of the model\'s', 'not JSON', 'a failure after the client\'s attempts', 'a refusal',
        'a quota', 'a credential refused', 'a tenant being erased', 'the client\'s attempts spent on a hang', 'a throw before any promise',
        'an answer of nothing', 'a brief, on the lineup\'s model', 'a temperature given', 'an unusable answer thrown by the seam',
        'the model the call named, not served', 'a word about another model', 'a purpose the lineup names no model for',
        'the client, an answer', 'the client, a 503 then an answer', 'the client, two 500s',
        'the client, rate limited, its wait, then an answer', 'the client, a quota', 'the client, a key refused',
        'the client, a tenant being erased', 'the client, a context too long', 'the client, a refusal of the model\'s', 'the client, a model not served',
        'the client, a dropped connection, then an answer', 'the client, two attempts past their budgets',
        'the client, an answer that is not JSON',
    ];
    const embeddings: Awaited<ReturnType<typeof runQuietEmbeddings>> = [
        'a query', 'a query, a failed request', 'a query, no vectors', 'a query, two valid vectors for one text',
        'a query, a vector the index cannot compare', 'a query, the client\'s attempts spent on a hang', 'a query, its text cut',
        'a query, cut, an observer that throws', 'a query, cut, an observer that rejects', 'a query, a refusal that lasts',
        'a query, a throw before any promise', 'a query, a vector of nothing', 'a query, typed values', 'a query, cut, no observer',
        'a space refused, then a query', 'a document\'s three texts, one request', 'a document\'s texts past one request\'s, two requests',
        'a document\'s text', 'a document\'s text, a failed request', 'a document\'s text, the client\'s attempts spent on a hang',
        'a document\'s text, a refusal that lasts', 'a document\'s text, no vectors', 'a document\'s text, a throw before any promise',
        'a document\'s text that fills the cut', 'a document\'s text, a cut before half a pair', 'a document\'s text, a cut before a tag cut open',
        'a document\'s text, cut, an observer that throws',
    ];
    // The embeddings those runs make: one each.
    const embedded = embeddings.length;
    const policy = new URL('../../../../packages/model-client/src/json.ts', import.meta.url).href;
    const fixture = new URL('./testing/quietCalls.ts', import.meta.url).href;
    const embedderModule = new URL('../embedding/factEmbedder.ts', import.meta.url).href;
    const embedderFixture = new URL('../embedding/testing/quietEmbeddings.ts', import.meta.url).href;
    const script = [
        'const slots = () => [process.stdout, process.stderr].flatMap((stream) => [stream.write, stream._write, stream._writev])',
        "    .concat([console._stdout, console._stderr, process.emit, process.hasUncaughtExceptionCaptureCallback()])",
        "    .concat(['log', 'info', 'warn', 'error', 'debug', 'trace'].map((key) => console[key]))",
        "    .concat(['uncaughtException', 'unhandledRejection', 'warning'].flatMap((event) => [event, ...process.listeners(event)]));",
        'const began = slots();',
        'let tampered = false;',
        'const check = () => { const now = slots(); if (now.length !== began.length || now.some((slot, i) => slot !== began[i])) tampered = true; };',
        `const { JsonCompletion } = await import(${JSON.stringify(policy)});`,
        'let made = 0;',
        'let settled = 0;',
        'const complete = JsonCompletion.prototype.completeJson;',
        'JsonCompletion.prototype.completeJson = function (call) {',
        '    made += 1;',
        '    check();',
        '    const ending = complete.call(this, call);',
        '    ending.then(() => { settled += 1; check(); }, () => { settled += 1; check(); });',
        '    return ending;',
        '};',
        `const { runQuietCalls } = await import(${JSON.stringify(fixture)});`,
        'const ran = JSON.stringify(await runQuietCalls());',
        'check();',
        "if (tampered) throw new Error('a stream, the console or a listener of the process was changed while the calls ran');",
        `if (made !== ${calls.length} || settled !== ${calls.length} || ran !== ${JSON.stringify(JSON.stringify(calls))}) {`,
        `    throw new Error(made + ' calls made, ' + settled + ' settled, ' + ran + ' ended as they should, not the ${calls.length} listed');`,
        '}',
        `const { FactEmbedder } = await import(${JSON.stringify(embedderModule)});`,
        'let embedded = 0;',
        'let embeddedSettled = 0;',
        "for (const name of ['embedQuery', 'embedTexts']) {",
        '    const embed = FactEmbedder.prototype[name];',
        '    FactEmbedder.prototype[name] = function (...args) {',
        '        embedded += 1;',
        '        check();',
        '        const ending = embed.apply(this, args);',
        '        ending.then(() => { embeddedSettled += 1; check(); }, () => { embeddedSettled += 1; check(); });',
        '        return ending;',
        '    };',
        '}',
        `const { runQuietEmbeddings, QUIET_EMBEDDINGS } = await import(${JSON.stringify(embedderFixture)});`,
        'const embeddedAll = JSON.stringify(await runQuietEmbeddings());',
        'check();',
        "if (tampered) throw new Error('a stream, the console or a listener of the process was changed while the embeddings ran');",
        `if (QUIET_EMBEDDINGS !== ${embedded} || embedded !== ${embedded} || embeddedSettled !== ${embedded} || embeddedAll !== ${JSON.stringify(JSON.stringify(embeddings))}) {`,
        `    throw new Error(embedded + ' embeddings made, ' + embeddedSettled + ' settled, ' + QUIET_EMBEDDINGS + ' declared, ' + embeddedAll + ' ran, not the ${embedded} of the ${embeddings.length} runs listed');`,
        '}',
        "console.log('quiet');",
        "process.stdout.write('quiet\\n');",
        "console.error('quiet');",
        "process.stderr.write('quiet\\n');",
    ].join('\n');
    const run = spawnSync(process.execPath, [...childFlags, script],
        { encoding: 'utf8', env: quietEnv(), timeout: 120_000 });
    assert.deepEqual([run.status, run.stdout, run.stderr], [0, 'quiet\nquiet\n', 'quiet\nquiet\n']);
});

test('the fixtures of quiet calls and quiet embeddings do nothing when imported: each in a process of its own, it arms nothing and changes nothing the test compares', () => {
    // @lesson -- red where a fixture, as it loads, sets node:test's fake clock or a Math.random of one value and does not restore it:
    // a module that imports it passes gate 2, the types and every codemap invariant, and leaves its process on timers nothing ticks,
    // so that no attempt's budget expires and a call whose first attempt fails is never tried again. Each fixture is imported in a
    // process of its own that loads node:test and zod first, as their own doing and not the fixture's: the import is the fixture's
    // first wherever this file's own imports lead, and nothing it changes stays behind for a later test.
    const fixtures = [new URL('./testing/quietCalls.ts', import.meta.url).href, new URL('../embedding/testing/quietEmbeddings.ts', import.meta.url).href];
    const zod = new URL('../../../../packages/surface/src/units.ts', import.meta.url).href;
    // Each script fails on anything the import creates but promises -- a timer, an immediate, a tick, a request, even one that ends
    // before the import does --, so that an effect armed for later is seen now; compares what `held` reads by identity before the
    // import, after it, five turns and 200 ms of real time later, for what is armed by other means; then a timer of each kind must fire,
    // Math.random must answer more than one value, and the process tells its end through the write it held before the import: one
    // that swallowed its own failure says nothing.
    for (const fixture of fixtures) {
        const script = [
            "import 'node:test';",
            "import { createHook } from 'node:async_hooks';",
            "import events from 'node:events';",
            "import timers from 'node:timers';",
            "import timersPromises from 'node:timers/promises';",
            'const [out, err] = [process.stdout.write.bind(process.stdout), process.stderr.write.bind(process.stderr)];',
            // A listener of its own on each event a runner listens on, standing for the runner's among the process's listeners.
            "for (const event of ['uncaughtException', 'unhandledRejection']) {",
            "    process.on(event, (error) => { err(String(error?.stack ?? error) + '\\n'); process.exitCode = 1; });",
            '}',
            "for (const event of ['warning', 'exit', 'beforeExit']) process.on(event, () => {});",
            'const own = (name, object) => Reflect.ownKeys(object).map((key) => {',
            '    const descriptor = Object.getOwnPropertyDescriptor(object, key);',
            "    return [name + '.' + String(key), 'value' in descriptor ? [descriptor.value] : [descriptor.get, descriptor.set]];",
            '});',
            'const chain = (name, object) => {',
            '    const entries = [];',
            "    for (let link = object, depth = 0; link !== null; link = Object.getPrototypeOf(link), depth += 1) entries.push(...own(name + '<' + depth + '>', link));",
            '    return entries;',
            '};',
            // Each own property read from its descriptor, every getter compared and run only for the objects named below (globalThis's others
            // load builtin modules here); `chain` reads every prototype an object inherits, where the process's emit and the streams' writes
            // are. Not compared: other builtin modules, deeper members, and state kept outside properties -- the umask, the module loader's
            // hooks, an enabled async hook, a stream's encoding, whether source maps are on.
            'const held = () => {',
            "    const entries = own('globalThis', globalThis);",
            '    for (const key of Reflect.ownKeys(globalThis)) {',
            '        const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);',
            "        if (!('value' in descriptor)) continue;",
            '        const value = descriptor.value;',
            "        if (value === null || (typeof value !== 'object' && typeof value !== 'function')) continue;",
            '        entries.push(...own(String(key), value));',
            "        if (typeof value === 'function' && value.prototype !== null && typeof value.prototype === 'object') {",
            "            entries.push(...own(String(key) + '.prototype', value.prototype));",
            '        }',
            '    }',
            "    for (const [name, object] of [['process', process], ['Buffer', Buffer], ['performance', performance], ['crypto', crypto],",
            "        ['navigator', navigator], ['process.stdout', process.stdout], ['process.stderr', process.stderr], ['node:events', events],",
            "        ['EventEmitter.prototype', events.prototype]]) entries.push(...chain(name, object));",
            "    for (const [name, object] of [['process.env', process.env], ['node:timers', timers], ['node:timers/promises', timersPromises],",
            "        ['scheduler', timersPromises.scheduler]]) entries.push(...own(name, object));",
            "    entries.push(['EventEmitter.captureRejections', [events.captureRejections]], ['EventEmitter.defaultMaxListeners', [events.defaultMaxListeners]]);",
            "    entries.push(['the working directory', [process.cwd()]]);",
            "    entries.push(['uncaught exception capture', [process.hasUncaughtExceptionCaptureCallback()]]);",
            "    entries.push(...process.eventNames().map((name) => ['listeners of ' + String(name), process.listeners(name)]));",
            '    return Object.fromEntries(entries);',
            '};',
            "held(); // The first read of Node's lazy globals installs undici's dispatcher on globalThis: read once before.",
            'let before = held();',
            'const unchanged = (when, but = /^$/) => {',
            '    const now = held();',
            '    const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])]',
            '        .filter((key) => !but.test(key) && !(before[key] && now[key] && before[key].length === now[key].length && before[key].every((v, i) => Object.is(v, now[key][i]))));',
            "    if (changed.length > 0) throw new Error(when + ', changed: ' + changed.join(', '));",
            '};',
            'const created = [];',
            "const hook = createHook({ init(asyncId, type) { if (type !== 'PROMISE') created.push(type); } }).enable();",
            // zod keeps its configuration and its registry on globalThis, made as it loads and as its first schema is: two names of its own
            // and nothing else, there before the fixture's import, which changes neither.
            `const { array, string } = await import(${JSON.stringify(zod)});`,
            'array(string());',
            "unchanged('as zod left them', /^((globalThis|global)\\.)?__zod_global(Config|Registry)(\\.|$)/);",
            'before = held();',
            `await import(${JSON.stringify(fixture)});`,
            'hook.disable();',
            "if (created.length > 0) throw new Error('the import created ' + [...new Set(created)].join(', '));",
            "unchanged('as the import left them');",
            'const realTimeout = setTimeout;',
            'for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));',
            "unchanged('five turns later');",
            'await new Promise((resolve) => realTimeout(resolve, 200));',
            "unchanged('200 ms of real time later');",
            "if (new Set([Math.random(), Math.random(), Math.random()]).size === 1) throw new Error('Math.random answers one value');",
            'await new Promise((resolve) => setTimeout(resolve, 1));',
            'await new Promise((resolve) => { const interval = setInterval(() => { clearInterval(interval); resolve(); }, 1); });',
            'await timersPromises.setTimeout(1);',
            'await timersPromises.scheduler.wait(1);',
            "out('unchanged\\n');",
        ].join('\n');
        const run = spawnSync(process.execPath, [...childFlags, script],
            { encoding: 'utf8', env: quietEnv(), timeout: 60_000 });
        assert.deepEqual([run.status, run.stdout, run.stderr], [0, 'unchanged\n', ''], fixture);
    }
});
