// The model calls' start (tools/model-calls/cli.ts): the settings refused at the start by their name, the key never written;
// the `.env` read as the core's processes read theirs, where it is there, the key its own file's, both the suite's own, never a developer's, and the
// example file saying which embeddings model the start takes; `first-call` and the live suite (tools/model-calls/live.ts)
// end to end against OpenAI's double on the loopback, so that the run that costs money is proved before it is made -- every
// step, a cap of requests that counts every attempt, and a record that holds no content; and S3's measure over namespaces
// drawn at random, each one's cost and their spread.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTags } from '../../packages/gbtag/src/grammar.ts';
import { CHAT_PURPOSES, MODEL_SETTINGS, readModelSettings, type ChatRequest, type EmbeddingsRequest, type Usage } from '../../packages/model-client/src/index.ts';
import { EVERY_MODEL, TEST_MODELS } from '../../packages/model-client/src/testing/models.ts';
import {
    OPENAI_ERRORS, chatAnswer, chatUsage, embeddingsAnswer, openaiDouble, openaiError,
} from '../../packages/model-client/src/testing/openaiDouble.ts';
import type { Received } from '../../packages/model-client/src/testing/server.ts';
import { EMBEDDING_SPACE } from '../../services/core/src/embedding/space.ts';
import { BRIEF_SCHEMA } from '../../services/core/src/ingest/document/brief.ts';
import { schemaAnswerSchema } from '../../services/core/src/ingest/document/schemaStep.ts';
import { readModels } from '../../services/core/src/model/policy.ts';
import { CORE_SETTINGS } from '../../services/core/src/process/names.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { FIRST_CALL_TEXT, main } from './cli.ts';
import { LIVE_REQUEST_CAP, TEXTS, runLive } from './live.ts';
import { LINES, LINES_AN_INPUT, NAMESPACES, indexedTag, inputsOf, measureS3, statement, storedTag } from './s3.ts';

const KEY = 'sk-TEST-start-0123456789abcdefghijklmnopqrstuvwxyz';

/** The key's setting, its file the suite's own, written for its owner alone. */
const KEYS = mkdtempSync(join(tmpdir(), 'model-calls-keys-'));
after(() => rmSync(KEYS, { recursive: true, force: true }));
let keys = 0;
const keyed = (key: string): Record<string, string> => {
    keys += 1;
    const file = join(KEYS, `key-${keys}`);
    writeFileSync(file, `${key}\n`, { mode: 0o600 });
    return { [CORE_SETTINGS.modelKeyFile]: file };
};
const unit = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0.25));

async function run(argv: readonly string[], environment: Record<string, string | undefined>) {
    let out = '';
    const code = await main({ argv, environment, write: (text) => { out += text; } });
    return { code, out };
}

test('check: the settings it runs with, the key\'s presence and never its value; a setting missing or wrong is refused at the start, by its name', async () => {
    const ok = await run(['check'], { ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_MODEL_EXTRACTION: 'gpt-5.6-sol' });
    assert.equal(ok.code, 0);
    assert.match(ok.out, /^OPENAI_BASE_URL=https:\/\/api\.openai\.com\/v1\nOPENAI_API_KEY_FILE is set\n/);
    assert.match(ok.out, /\nGENESYSBRAIN_MODEL_EXTRACTION=gpt-5\.6-sol\n/);
    // Every purpose's model, the ingest by document's two among them: a purpose added to the settings is a line of its own.
    assert.match(ok.out, /\nGENESYSBRAIN_MODEL_BRIEF=gpt-5\.6-luna\nGENESYSBRAIN_MODEL_SCHEMA=gpt-5\.6-terra\n/);
    // @lesson -- a search's answer and its reasoning: their models are lines of their own, which `check` writes by itself.
    assert.match(ok.out, /\nGENESYSBRAIN_MODEL_ANSWER=gpt-5\.6-luna\nGENESYSBRAIN_MODEL_REASON=gpt-5\.6-luna\n/);
    assert.match(ok.out, /\nGENESYSBRAIN_EMBEDDING_DIMENSIONS=1536\n/);
    // The provider's cache fields and each kind of call's tier, lines of their own: on, and none Fast, unless said.
    assert.match(ok.out, /\nGENESYSBRAIN_MODEL_EXTRACTION_FAST=off\nGENESYSBRAIN_MODEL_BRIEF_FAST=off\nGENESYSBRAIN_MODEL_SCHEMA_FAST=off\nGENESYSBRAIN_MODEL_ANSWER_FAST=off\nGENESYSBRAIN_MODEL_REASON_FAST=off\n/);
    assert.match(ok.out, /\nGENESYSBRAIN_MODEL_CACHE_BREAKPOINTS=on\n/);
    assert.match((await run(['check'], { ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS: 'off', GENESYSBRAIN_MODEL_REASON_FAST: 'on' })).out,
        /\nGENESYSBRAIN_MODEL_REASON_FAST=on\n[^]*\nGENESYSBRAIN_MODEL_CACHE_BREAKPOINTS=off\n/);
    // @lesson -- `check` silent on our headers: whoever runs it cannot tell whether OpenAI is being handed our project.
    assert.match(ok.out, /\nGENESYSBRAIN_MODEL_GATEWAY_HEADERS=off\n/);
    assert.match((await run(['check'], { ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_MODEL_GATEWAY_HEADERS: 'on' })).out, /\nGENESYSBRAIN_MODEL_GATEWAY_HEADERS=on\n/);
    assert.ok(!ok.out.includes(KEY) && !ok.out.includes('sk-'), 'the key never written');
    // @lesson -- a setting missing, and the product starts anyway: the first call meets the refusal, an hour into a queue's work.
    for (const [environment, refusal] of [
        [{}, 'refused: OPENAI_API_KEY_FILE missing'],
        [{ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_EMBEDDING_DIMENSIONS: '2048' }, 'refused: GENESYSBRAIN_EMBEDDING_DIMENSIONS not_the_columns'],
        [{ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_EMBEDDING_MODEL: 'text-embedding-3-small' }, 'refused: GENESYSBRAIN_EMBEDDING_MODEL not_the_space'],
        [{ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_MODEL_EXTRACTION: 'text-embedding-3-small' }, 'refused: GENESYSBRAIN_MODEL_EXTRACTION wrong_surface'],
        [{ ...EVERY_MODEL, ...keyed(KEY), OPENAI_BASE_URL: 'http://gateway.example.internal/v1' }, 'refused: OPENAI_BASE_URL not_https'],
        // @lesson -- a port fetch refuses taken: the first call goes out to fail as a dropped connection, and is tried again.
        [{ ...EVERY_MODEL, ...keyed(KEY), OPENAI_BASE_URL: 'http://127.0.0.1:1/v1' }, 'refused: OPENAI_BASE_URL unusable_port'],
        [{ ...EVERY_MODEL, ...keyed(KEY), OPENAI_BASE_URL: 'http://user@127.0.0.1:8080/v1' }, 'refused: OPENAI_BASE_URL not_a_url'],
        // @lesson -- a model written in the code as a kind of call's default: a start that names none runs on a model nobody chose.
        [{ ...keyed(KEY) }, 'refused: GENESYSBRAIN_MODEL_EXTRACTION missing'],
        [{ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_MODEL_REASON: '' }, 'refused: GENESYSBRAIN_MODEL_REASON missing'],
        [{ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_EMBEDDING_MODEL: undefined }, 'refused: GENESYSBRAIN_EMBEDDING_MODEL missing'],
    ] as const) {
        const refused = await run(['first-call'], environment);
        assert.deepEqual([refused.code, refused.out], [2, `${refusal}\n`]);
    }
    // Each of the six, absent or empty, refused at the start by its own name, whatever the others hold.
    for (const name of Object.keys(EVERY_MODEL)) {
        for (const value of [undefined, '']) {
            const refused = await run(['first-call'], { ...EVERY_MODEL, ...keyed(KEY), [name]: value });
            assert.deepEqual([refused.code, refused.out], [2, `refused: ${name} missing\n`], `${name} ${JSON.stringify(value)}`);
        }
    }
    assert.equal((await run(['unknown'], { ...keyed(KEY) })).code, 64);
});

test('.env.example says which embeddings model the start takes, the one space\'s by its own name and a gateway\'s, and each it names is taken', () => {
    const lines = readFileSync(join(import.meta.dirname, '..', '..', '.env.example'), 'utf8').split('\n');
    const at = lines.indexOf('GENESYSBRAIN_EMBEDDING_MODEL=');
    let from = at;
    while (from > 0 && lines[from - 1]!.startsWith('#')) from--;
    const named = [...lines.slice(from, at).join(' ').matchAll(/`([^`]+)`/g)].map((match) => match[1]!);
    // @lesson -- the example silent on the space: whoever copies it learns the one model the start takes from its refusal.
    assert.deepEqual([...named].sort(), [EMBEDDING_SPACE.model, `${EMBEDDING_SPACE.provider}/${EMBEDDING_SPACE.model}`].sort());
    for (const model of named) assert.equal(readModels({ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_EMBEDDING_MODEL: model }).embedding.model, model);
});

test('the .env file is read at the start as the core\'s processes read theirs, where it is there, the key its own file\'s; a variable of the environment keeps its value over the file\'s; a file named that is not there, a link or another user\'s, refused by its name', () => {
    const folder = mkdtempSync(join(tmpdir(), 'model-calls-start-'));
    try {
        const file = join(folder, '.env');
        const models = Object.entries({ ...EVERY_MODEL, ...keyed(KEY), GENESYSBRAIN_MODEL_SCHEMA: 'from-the-file', GENESYSBRAIN_MODEL_EXTRACTION: 'from-the-file' });
        writeFileSync(file, models.map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 });
        // A process of its own, its environment free of every model setting but one, so that what it reads is the file's.
        const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('OPENAI_') && !name.startsWith('GENESYSBRAIN_MODEL_')
            && !name.startsWith('GENESYSBRAIN_EMBEDDING_') && !name.startsWith('NODE_')));
        const cli = join(import.meta.dirname, 'cli.ts');
        const check = (settings: string, more: Record<string, string> = {}) => spawnSync(process.execPath, [cli, 'check', '--settings', settings], { encoding: 'utf8', env: { ...environment, ...more } });
        const read = check(file, { GENESYSBRAIN_MODEL_EXTRACTION: 'from-the-environment' });
        assert.equal(read.status, 0, read.stderr);
        assert.match(read.stdout, /\nGENESYSBRAIN_MODEL_SCHEMA=from-the-file\n/);
        assert.match(read.stdout, /\nGENESYSBRAIN_MODEL_EXTRACTION=from-the-environment\n/);
        assert.ok(!read.stdout.includes(KEY));
        assert.deepEqual([check(join(folder, 'missing.env')).status, check(join(folder, 'missing.env')).stdout], [2, 'refused: .env unreadable\n'], 'named, and not there');
        symlinkSync(file, join(folder, 'linked.env'));
        assert.deepEqual([check(join(folder, 'linked.env')).status, check(join(folder, 'linked.env')).stdout], [2, 'refused: .env linked\n']);
        chmodSync(file, 0o640);
        assert.deepEqual([check(file).status, check(file).stdout], [2, 'refused: .env exposed\n']);
        chmodSync(file, 0o600);
        chmodSync(models.find(([name]) => name === CORE_SETTINGS.modelKeyFile)?.[1] as string, 0o604);
        assert.deepEqual([check(file).status, check(file).stdout], [2, `refused: ${CORE_SETTINGS.modelKeyFile} exposed\n`], 'the key\'s file within another user\'s reach');
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});

/** Each chat purpose's model, a name of its own, so that a call sent on another purpose's model shows by the name it sends. */
const OWN_MODELS: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(CHAT_PURPOSES.map((purpose) => [MODEL_SETTINGS[purpose], `invented-${purpose}`])));

const REQUEST_SETTINGS = (['on', 'off'] as const).flatMap((cache) => [null, ...CHAT_PURPOSES].map((fast) => ({ cache, fast })));

const requestSettings = ({ cache, fast }: (typeof REQUEST_SETTINGS)[number]): Record<string, string> =>
    ({ GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS: cache, ...(fast === null ? {} : { [MODEL_SETTINGS[`${fast}Fast`]]: 'on' }) });

test('first-call: a call for each chat purpose, on its own model and sent as the settings send that purpose\'s calls, then the embeddings, to the address the settings give, on an invented masked text', async () => {
    const double = await openaiDouble((request) => (request.path.endsWith('/embeddings') ? embeddingsAnswer([unit]) : chatAnswer('{"finance":0.9,"contracts":0.6,"health":0}')));
    try {
        const ran = await run(['first-call'], { ...EVERY_MODEL, ...OWN_MODELS, ...keyed(KEY), OPENAI_BASE_URL: double.url });
        assert.equal(ran.code, 0, ran.out);
        // @lesson -- a first call of the extraction alone: another purpose's wrong model shows at its first question, not here.
        assert.equal(ran.out, `${CHAT_PURPOSES.map((purpose) => `${purpose}, invented-${purpose}: a JSON answer of 3 key(s): contracts, finance, health\n`).join('')}`
            + 'embeddings, text-embedding-3-large: a vector of 1536 dimensions, 4 token(s)\n');
        assert.deepEqual(double.requests.map((r) => [r.path, (r.body as { readonly model?: unknown }).model]),
            [...CHAT_PURPOSES.map((purpose) => ['/v1/chat/completions', `invented-${purpose}`]), ['/v1/embeddings', 'text-embedding-3-large']]);
        const text = JSON.stringify(FIRST_CALL_TEXT).slice(1, -1);
        assert.ok(double.requests.every((r) => JSON.stringify(r.body).includes(text)), 'the invented text, in every call');
        assert.deepEqual(double.requests.slice(0, CHAT_PURPOSES.length).map((r) => r.body as Record<string, unknown>).map((body) => [body.prompt_cache_options, body.service_tier]),
            CHAT_PURPOSES.map(() => [{ mode: 'explicit' }, undefined]), 'the defaults: the cache\'s fields on, no purpose in the Fast tier');
        // @lesson -- a start that builds the port without the settings' word on how a call is sent: the cache's fields go to an
        // address the settings say takes none.
        for (const setting of REQUEST_SETTINGS) {
            const from = double.requests.length;
            const again = await run(['first-call'], { ...EVERY_MODEL, ...OWN_MODELS, ...keyed(KEY), OPENAI_BASE_URL: double.url, ...requestSettings(setting) });
            assert.equal(again.code, 0, again.out);
            const sent = double.requests.slice(from).map((r) => r.body as Record<string, unknown>);
            assert.deepEqual(sent.map((body) => [body.model, body.service_tier ?? null, body.prompt_cache_options ?? null, body.prompt_cache_key ?? null]), [
                ...CHAT_PURPOSES.map((purpose) => [`invented-${purpose}`, purpose === setting.fast ? 'fast' : null, setting.cache === 'on' ? { mode: 'explicit' } : null, null]),
                ['text-embedding-3-large', null, null, null],
            ], JSON.stringify(setting));
        }
    } finally {
        await double.close();
    }
});

test('first-call: a purpose whose call fails is named, with its model, its setting and the failure\'s class and codes, never an answer\'s words; the run goes on to the next purpose and the embeddings, and exits 1', async () => {
    const double = await openaiDouble((request) => {
        const { model } = request.body as { readonly model?: string };
        if (request.path.endsWith('/embeddings')) return embeddingsAnswer([unit]);
        if (model === 'invented-unserved') return OPENAI_ERRORS.modelNotFound('invented-unserved');
        return chatAnswer(model === 'invented-prose' ? 'Agreed: the invoice is paid in April.' : '{"finance":0.9}');
    });
    try {
        const ran = await run(['first-call'], {
            ...EVERY_MODEL, ...keyed(KEY), OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_EXTRACTION: 'invented-unserved', GENESYSBRAIN_MODEL_ANSWER: 'invented-prose',
        });
        // @lesson -- a first call that stops at its first failure: the purposes after it go untried, and a wrong model among them
        // shows at its first question.
        assert.equal(ran.out, [
            'extraction, invented-unserved (GENESYSBRAIN_MODEL_EXTRACTION): ModelNotServed: the model call came to refused: 404, invalid_request_error, model_not_found',
            `brief, ${TEST_MODELS.brief}: a JSON answer of 1 key(s): finance`,
            `schema, ${TEST_MODELS.schema}: a JSON answer of 1 key(s): finance`,
            'answer, invented-prose (GENESYSBRAIN_MODEL_ANSWER): UnusableModelOutput: the model answered with text that is not JSON',
            `reason, ${TEST_MODELS.reason}: a JSON answer of 1 key(s): finance`,
            'embeddings, text-embedding-3-large: a vector of 1536 dimensions, 4 token(s)',
            '',
        ].join('\n'));
        assert.equal(ran.code, 1);
        for (const words of ['does not exist', 'Agreed', 'April']) assert.ok(!ran.out.includes(words), `no answer's words: ${words}`);
        // The refusal ends its call at once; the prose is asked for once more, as any answer that is not JSON is.
        assert.deepEqual(double.requests.map((r) => (r.body as { readonly model?: unknown }).model),
            ['invented-unserved', TEST_MODELS.brief, TEST_MODELS.schema, 'invented-prose', 'invented-prose', TEST_MODELS.reason, 'text-embedding-3-large']);
    } finally {
        await double.close();
    }
});

/** A TEST key with a run of lowercase letters and digits in it, the form of a code, a JSON key and a member's name. */
const RUN_KEY = 'sk-TEST-start-q1w2e3r4t5y6u7i8o9p0-TEST';
const RUN = 'q1w2e3r4t5y6u7i8o9p0';

test('what tools/models prints holds no run of the key an answer echoed: a failure\'s code, a JSON answer\'s key; the ordinary ones printed', async () => {
    const environment = (double: { readonly url: string }) => ({ ...EVERY_MODEL, ...keyed(RUN_KEY), OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' });
    const sees = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: RUN_KEY }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS }).apiKey;
    assert.ok(sees.appearsIn(RUN) && !sees.appearsIn('finance'), 'the control: the run is the key\'s, a type\'s name is not');
    const refusing = await openaiDouble(() => openaiError(400, 'invalid_request_error', RUN, 'refused'));
    try {
        const ran = await run(['first-call'], environment(refusing));
        // @lesson -- red where the failure is printed as the answer names it: a run of the key in its code reaches the terminal.
        assert.equal(ran.code, 1, ran.out);
        const refused = 'ModelCallRefused: the model call came to refused: 400, invalid_request_error';
        assert.equal(ran.out, `${CHAT_PURPOSES.map((purpose) => `${purpose}, ${TEST_MODELS[purpose]} (${MODEL_SETTINGS[purpose]}): ${refused}\n`).join('')}`
            + `embeddings, text-embedding-3-large (${MODEL_SETTINGS.embeddingModel}): ${refused}\n`);
        assert.ok(!sees.appearsIn(ran.out), 'no run of the key printed');
    } finally {
        await refusing.close();
    }
    const echoing = await openaiDouble((request) => (request.path.endsWith('/embeddings') ? embeddingsAnswer([unit]) : chatAnswer(`{"finance":0.9,"${RUN}":0.5}`)));
    try {
        const ran = await run(['first-call'], environment(echoing));
        // @lesson -- a JSON answer's keys printed as the answer wrote them: a key named with a run of the credential written out.
        assert.equal(ran.code, 0, ran.out);
        assert.equal(ran.out, `${CHAT_PURPOSES.map((purpose) => `${purpose}, ${TEST_MODELS[purpose]}: a JSON answer of 2 key(s): finance, and 1 withheld\n`).join('')}`
            + 'embeddings, text-embedding-3-large: a vector of 1536 dimensions, 4 token(s)\n');
        assert.ok(!sees.appearsIn(ran.out));
    } finally {
        await echoing.close();
    }
});

/** A TEST key with twelve digits in a row in it, the form of a count, a sum of counts and a cost made of them. */
const DIGITS_KEY = 'sk-TEST-start-271828182845-TEST';
const DIGITS = '271828182845';

test('no line tools/models writes holds a run of the key, whatever made it: a setting the operator gave, a sum of counts each kept alone, a cost made of counts; such a line withheld and said so, the others written', async () => {
    const sees = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: DIGITS_KEY }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS }).apiKey;
    assert.ok(sees.appearsIn(DIGITS) && !sees.appearsIn('271828182000') && !sees.appearsIn('845') && !sees.appearsIn('27182818285500'),
        'the control: the run is the key\'s, and each count below alone holds none');
    // A setting: the base address's path, the records' model.
    const checked = await run(['check'], { ...EVERY_MODEL, ...keyed(DIGITS_KEY), OPENAI_BASE_URL: `https://gateway.example.invalid/${DIGITS}/v1`, GENESYSBRAIN_MODEL_EXTRACTION: `m${DIGITS}` });
    // @lesson -- a setting that holds a run of the key printed by `check`, as the operator wrote it.
    assert.equal(checked.code, 0, checked.out);
    assert.ok(!sees.appearsIn(checked.out), 'no run of the key written');
    assert.equal(checked.out.split('\n').filter((line) => line === 'a line withheld: it held a run of the key').length, 2, 'the two lines withheld, and said so');
    assert.match(checked.out, /\nGENESYSBRAIN_EMBEDDING_DIMENSIONS=1536\n/, 'the others written');
    // The totals of the live suite: two calls whose prompts' counts, each kept, sum to the run.
    let call = 0;
    const counting = await openaiDouble((request) => (request.path.endsWith('/chat/completions')
        ? chatAnswer('{"finance":0.9}', { usage: chatUsage([271_828_182_000, 845][call++ % 2]!, 1) })
        : liveAnswer(request)));
    const folder = mkdtempSync(join(tmpdir(), 'cli-withheld-'));
    try {
        let out = '';
        const record = join(folder, 'record.jsonl');
        await runLive(readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: DIGITS_KEY, OPENAI_BASE_URL: counting.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS }),
            ['--only', 'extraction,brief', '--record', record], (text) => { out += text; });
        // @lesson -- a sum of counts each kept alone written whole: the totals line holds twelve of the key's digits.
        assert.ok(!sees.appearsIn(out), 'no run of the key in the totals');
        assert.match(out, /\na line withheld: it held a run of the key\n$/, 'the totals line withheld, and said so');
        const recorded = readFileSync(record, 'utf8');
        assert.ok(recorded.split('\n').filter(Boolean).length === 2 && !sees.appearsIn(recorded), 'the record: a line a call, no run of the key');
        // A key shorter than the run, looked for whole, that a record's own words hold -- the purpose's name: its lines withheld
        // in the record as on the output.
        out = '';
        const words = join(folder, 'words.jsonl');
        await runLive(readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'extraction', OPENAI_BASE_URL: counting.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS }),
            ['--only', 'extraction', '--record', words], (text) => { out += text; });
        const lines = readFileSync(words, 'utf8').split('\n').filter(Boolean);
        // @lesson -- a record's line that holds the key written as it was: the record is a line of the suite's as well.
        assert.ok(lines.length >= 1 && lines.every((line) => !line.includes('extraction') && JSON.parse(line).withheld === 'a line withheld: it held a run of the key'),
            `the record's lines withheld, and said so: ${lines.join(' | ')}`);
        assert.ok(!out.includes('extraction') && out.includes('a line withheld: it held a run of the key'), 'and the output\'s');
    } finally {
        await counting.close();
        rmSync(folder, { recursive: true, force: true });
    }
    // S3's cost: the stored statement's count less the indexed one's, a tag's, each count kept alone.
    let chats = 0;
    let embeds = 0;
    const s3 = await openaiDouble((request) => {
        if (request.path.endsWith('/embeddings')) {
            const input = (request.body as { readonly input: readonly string[] }).input;
            const answer = embeddingsAnswer(input.map(() => unit)) as { readonly status: number; readonly body: Record<string, unknown> };
            const count = embeds++ === 0 ? 1_000 : 27_182_818_285_500;
            return { ...answer, body: { ...answer.body, usage: { prompt_tokens: count, total_tokens: count } } };
        }
        return chatAnswer('{}', { usage: chatUsage(chats++ === 0 ? 1_000 : 27_182_818_285_500, 1) });
    });
    try {
        let out = '';
        await runLive(readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: DIGITS_KEY, OPENAI_BASE_URL: s3.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS }),
            ['--only', 's3'], (text) => { out += text; });
        // @lesson -- a cost made of counts each kept alone written whole: S3's line holds twelve of the key's digits.
        assert.ok(!sees.appearsIn(out), 'no run of the key in S3\'s lines');
        assert.match(out, /a line withheld: it held a run of the key/, 'S3\'s line withheld, and said so');
    } finally {
        await s3.close();
    }
});

/**
 * The characters an embeddings input holds on the double: the model's 8,192 tokens, at the two characters a token the tags'
 * hexadecimal digits cost (measured live: 400 lines of S3's stored tags, 34,921 characters, read as 19,821 tokens).
 */
const INPUT_CHARACTERS = 16_384;

/** What OpenAI's double answers the live suite, step by step, as OpenAI would. */
function liveAnswer(request: Received) {
    const body = request.body as Record<string, unknown>;
    if (request.path.endsWith('/embeddings')) {
        const input = body.input as string[];
        if (input.some((text) => text.length > INPUT_CHARACTERS)) return OPENAI_ERRORS.inputTooLong();
        return embeddingsAnswer(input.map(() => unit));
    }
    if (body.model === 'gpt-model-that-does-not-exist') return OPENAI_ERRORS.modelNotFound('gpt-model-that-does-not-exist');
    const prompt = JSON.stringify(body.messages);
    if (prompt.includes('2026-12-31')) return { hang: true } as const;
    return chatAnswer('{"decisions":[{"id":"m1","relevant":true,"reason":null}],"groups":[],"finance":0.9}');
}

/** The keys of one record's line, sorted: what it holds, and nothing else. */
const RECORD_KEYS = 'code,ended,model,ms,n,param,purpose,requests,status,step,surface,usage';

test('the live suite end to end against OpenAI\'s double: every step, a cap of requests, and a record of tokens and times that holds no content', async () => {
    const double = await openaiDouble(liveAnswer);
    const folder = mkdtempSync(join(tmpdir(), 'model-calls-live-'));
    try {
        const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
        const record = join(folder, 'record.jsonl');
        let out = '';
        // The deadline's step meets no answer on this double, and ends at its own deadline; the JSON purposes are answered one
        // object, which each reads as JSON.
        const code = await runLive(settings, ['--record', record], (text) => { out += text; });
        const lines = readFileSync(record, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
        assert.ok(lines.length > 10 && double.requests.length <= LIVE_REQUEST_CAP, `${lines.length} calls, ${double.requests.length} requests`);
        assert.match(out, /^extraction: an object of/m);
        // @lesson -- red where the live suite skips a purpose, as the ingest by document's brief or its schema step: each is sent
        // once, on the product's prompt and its strict schema, on the settings' model of its purpose.
        assert.match(out, /^brief: an object of/m);
        assert.match(out, /^schema: an object of/m);
        const strict = double.requests.map((request) => request.body as { model?: string; response_format?: { type?: string; json_schema?: { name?: string; strict?: boolean } } })
            .filter((body) => body.response_format?.type === 'json_schema' && [BRIEF_SCHEMA.name, schemaAnswerSchema([]).name].includes(String(body.response_format.json_schema?.name)))
            .map((body) => [body.response_format!.json_schema!.name, body.response_format!.json_schema!.strict, body.model]);
        assert.deepEqual(strict, [[BRIEF_SCHEMA.name, true, TEST_MODELS.brief], [schemaAnswerSchema([]).name, true, TEST_MODELS.schema]]);
        assert.match(out, /^embeddings: three vectors of 1536 dimensions$/m);
        assert.match(out, /^a model that does not exist: NamedModelNotServed, as expected$/m);
        assert.match(out, /^an input too large: ModelCallRefused 400, as expected$/m);
        assert.match(out, /^a deadline that aborts: Error, as expected$/m);
        // The double's usage is the same for every prompt: each namespace costs nothing on it, and the line says so as it
        // would say a cost.
        const nothing = '0.00, 0.00, 0.00, 0.00, 0.00 a tag; mean 0.00, least 0.00, most 0.00';
        assert.match(out, new RegExp(`^s3: 5 namespaces of 100 Tier 3 tags; 17 bytes more a tag stored; gpt-5\\.6-luna: ${nothing}; text-embedding-3-large: ${nothing}$`, 'm'));
        assert.match(out, new RegExp(`^calls: ${lines.length}; requests: ${double.requests.length} of 40; tokens: `, 'm'));
        // @lesson -- a record that writes the prompt or the answer: the evidence of a live run holds masked content.
        const everything = readFileSync(record, 'utf8') + out;
        for (const text of [TEXTS.note.slice(0, 40), TEXTS.query, '"relevant":true', '[AMOUNT_', KEY, 'sk-']) assert.ok(!everything.includes(text), text);
        assert.ok(lines.every((line) => Object.keys(line).sort().join() === RECORD_KEYS), 'no member but the record\'s');
        assert.equal(lines.reduce((sum, line) => sum + (line.requests as number), 0), double.requests.length, 'every request in its call\'s record');
        assert.equal(code, 0, out);
    } finally {
        rmSync(folder, { recursive: true, force: true });
        await double.close();
    }
});

type Counts = { input: number; cachedInput: number; cacheWriteInput: number; output: number; reasoning: number };

// @lesson -- a total of the run that drops the cache's writes, or its reads, counts the run's tokens short, and no other lesson sees it.
test('the live suite\'s totals: every token the answers report -- the input, the cache\'s reads and writes, the output and the reasoning -- each summed over every call', async () => {
    // Each answer's counts its own and none of them 0, written down as the double answers, so that the totals are summed here.
    const reported: Counts[] = [];
    const double = await openaiDouble((request, index) => {
        if (request.path.endsWith('/embeddings')) {
            const input = (request.body as { readonly input: readonly string[] }).input;
            const counts = { input: 40 + index, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0 };
            reported.push(counts);
            const answer = embeddingsAnswer(input.map(() => unit)) as { readonly status: number; readonly body: Record<string, unknown> };
            return { ...answer, body: { ...answer.body, usage: { prompt_tokens: counts.input, total_tokens: counts.input } } };
        }
        const counts = { input: 2_000 + 10 * index, cachedInput: 700 + index, cacheWriteInput: 300 + 3 * index, output: 20 + index, reasoning: 5 + index };
        reported.push(counts);
        return chatAnswer('{"finance":0.9}', { usage: chatUsage(counts.input, counts.output + counts.reasoning, counts.cachedInput, counts.reasoning, counts.cacheWriteInput) });
    });
    try {
        const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
        let out = '';
        assert.equal(await runLive(settings, ['--only', 'extraction,brief,schema,embeddings,s3'], (text) => { out += text; }), 0, out);
        const expected: Counts = { input: 0, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0 };
        for (const counts of reported) for (const name of Object.keys(expected) as Array<keyof Counts>) expected[name] += counts[name];
        assert.ok(reported.length === double.requests.length && Object.values(expected).every((count) => count > 0), `every count reported, none 0: ${JSON.stringify(expected)}`);
        const totals = /^calls: \d+; requests: \d+ of 40; tokens: (\{.*\})$/m.exec(out);
        assert.ok(totals !== null, out);
        assert.deepEqual(JSON.parse(totals[1]!), expected);
    } finally {
        await double.close();
    }
});

// @lesson -- a live suite whose port ignores the settings' word on how a call is sent: a run against a gateway cannot show whether it
// relays the cache's fields, nor a run with them off keep them off.
test('the live suite sends its calls as the settings say: the cache\'s explicit mode, the schema step in parts with its project\'s key; with the fields off none of them, and a kind of call in the Fast tier', async () => {
    const double = await openaiDouble(liveAnswer);
    try {
        const sent = async (more: Record<string, string>) => {
            const from = double.requests.length;
            const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1', ...more }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
            await runLive(settings, ['--only', 'extraction,schema'], () => {});
            return double.requests.slice(from).map((request) => request.body as Record<string, unknown>)
                .map((body) => [body.prompt_cache_options === undefined ? null : 'explicit', Array.isArray((body.messages as Array<{ content: unknown }>)[0]!.content) ? 'parts' : 'one text',
                    body.prompt_cache_key === undefined ? null : 'key', body.service_tier ?? null]);
        };
        assert.deepEqual(await sent({}), [['explicit', 'one text', null, null], ['explicit', 'parts', 'key', null]]);
        assert.deepEqual(await sent({ GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS: 'off', GENESYSBRAIN_MODEL_EXTRACTION_FAST: 'on' }),
            [[null, 'one text', null, 'fast'], [null, 'one text', null, null]]);
    } finally {
        await double.close();
    }
});

test('the cap: a call met once it is spent is refused before it starts, each step after it says so, and the run is red', async () => {
    const double = await openaiDouble(liveAnswer);
    try {
        const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
        let out = '';
        const code = await runLive(settings, ['--only', 'extraction,brief,schema,embeddings'], (text) => { out += text; }, 3);
        // @lesson -- a cap counted and never held: the run's calls past it go out, and are paid.
        assert.equal(double.requests.length, 3, 'three requests went out, and no fourth');
        assert.match(out, /^embeddings: LiveCapSpent$/m);
        assert.match(out, /^calls: 3; requests: 3 of 3; /m);
        assert.equal(code, 1);
    } finally {
        await double.close();
    }
});

test('the cap is of requests, every attempt of a call counted: one past it is refused before it goes out, and the call in flight ends there', async () => {
    // Four answers in five a failure another attempt gets past, at once: a call of five attempts sends five requests.
    const double = await openaiDouble((request, index) => (index % 5 === 4 ? liveAnswer(request) : openaiError(503, 'server_error', null, 'overloaded', null, { 'retry-after': '0' })));
    const folder = mkdtempSync(join(tmpdir(), 'model-calls-cap-'));
    try {
        const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '5' }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
        const record = join(folder, 'record.jsonl');
        let out = '';
        const code = await runLive(settings, ['--only', 'extraction,brief,schema,embeddings', '--record', record], (text) => { out += text; }, 3);
        // @lesson -- a cap of logical calls: each call's attempts go out uncounted, fifteen requests paid under a cap of three.
        assert.ok(double.requests.length <= 3, `${double.requests.length} requests reached the double under a cap of 3`);
        assert.equal(double.requests.length, 3);
        for (const step of ['extraction', 'brief', 'schema', 'embeddings']) assert.match(out, new RegExp(`^${step}: LiveCapSpent$`, 'm'));
        assert.match(out, /^calls: 1; requests: 3 of 3; /m);
        const [line] = readFileSync(record, 'utf8').trim().split('\n').map((text) => JSON.parse(text) as Record<string, unknown>);
        assert.deepEqual([line!.step, line!.ended, line!.requests], ['extraction', 'LiveCapSpent', 3], 'the call that met the cap, and the requests it sent');
        assert.equal(code, 1);
    } finally {
        rmSync(folder, { recursive: true, force: true });
        await double.close();
    }
});

test('S3\'s statement: a hundred amounts, stored under a namespace by the tags\' own grammar and indexed without it, the rest the same, one embeddings input', () => {
    const namespace = 'c4e1a9f07b3d5a28';
    const stored = statement(storedTag(namespace));
    const indexed = statement(indexedTag);
    const amounts = parseTags(stored).filter((tag) => tag.kind === 'tier3');
    // @lesson -- a stored tag the masker never writes: a namespace or a counter out of the grammar measures something else.
    assert.deepEqual(amounts.map((tag) => (tag.kind === 'tier3' ? [tag.type, tag.namespace, tag.counter] : null)),
        Array.from({ length: LINES }, (_, i) => ['AMOUNT', namespace, i + 1]));
    assert.equal(indexed.match(/\[AMOUNT_\d+\]/g)?.length, LINES);
    assert.equal(stored.replace(/\[AMOUNT_[0-9a-f]{16}_(\d+)\]/g, '[AMOUNT_$1]'), indexed);
    assert.equal(Buffer.byteLength(stored) - Buffer.byteLength(indexed), LINES * 17, '17 bytes a tag: the namespace\'s 16 and its underscore');
    assert.throws(() => statement(storedTag('C4E1A9F07B3D5A28')), RangeError, 'a namespace is the masker\'s form or none');
    // @lesson -- a statement past one input: some 20,000 tokens, past the model's 8,192, refused.
    for (const text of [stored, indexed]) {
        const inputs = inputsOf(text);
        assert.equal(inputs.length, Math.ceil(LINES / LINES_AN_INPUT));
        assert.equal(inputs.join('\n'), text, 'the same text, cut');
        assert.ok(inputs.every((input) => input.length <= INPUT_CHARACTERS));
    }
});

/**
 * A transport that counts a text's tokens as a tokenizer cuts it before its merges: a run of letters, a run of digits, one
 * other character; what each prompt and each input cost, read from the requests themselves.
 */
function countingTransport() {
    const tokens = (text: string) => text.match(/[A-Za-z]+|[0-9]+|[^A-Za-z0-9\s]/g)?.length ?? 0;
    const usage = (input: number): Usage => ({ input, cachedInput: 0, cacheWriteInput: 0, output: 1, reasoning: 0, model: null, tier: null });
    const sent: string[] = [];
    const requests: ChatRequest[] = [];
    return {
        sent,
        requests,
        chat: async (request: ChatRequest) => {
            const text = request.messages.map((message) => message.content).join('\n');
            sent.push(text);
            requests.push(request);
            return { content: '{}', refusal: null, finishReason: 'stop', usage: usage(tokens(text)) };
        },
        embeddings: async (request: EmbeddingsRequest) => ({ vectors: request.input.map(() => unit), usage: usage(request.input.reduce((sum, text) => sum + tokens(text), 0)) }),
    };
}

test('S3 over namespaces drawn at random: each one\'s cost a tag, their mean, the least and the most, on each tokenizer; a lesson hands its own', async () => {
    const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: KEY }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
    // Handed: one whose letters and digits alternate, as a namespace picked by hand may (the lesson below), one of two runs, one of
    // one run. A tag costs its namespace's runs and the underscore after it.
    const handed = countingTransport();
    const line = await measureS3(handed, settings, null, ['c4e1a9f07b3d5a28', '0123456789abcdef', 'aaaaaaaaaaaaaaaa']);
    const each = '15.00, 3.00, 2.00 a tag; mean 6.67, least 2.00, most 15.00';
    assert.equal(line, `3 namespaces of 100 Tier 3 tags; 17 bytes more a tag stored; gpt-5.6-luna: ${each}; text-embedding-3-large: ${each}`);
    // Each chat asks the port's JSON answer, in words that say JSON; the ask's tokens, counted in every prompt, move no cost above.
    assert.ok(handed.requests.length === 4 && handed.requests.every((request) => request.responseFormat?.type === 'json_object'
        && /JSON/.test(String(request.messages[0]!.content))), 'a JSON answer asked, in words');
    // Drawn: NAMESPACES of them, each sixteen hexadecimal digits, each its own, one statement each beside the indexed one.
    const drawn = countingTransport();
    assert.match(await measureS3(drawn, settings, null), /^5 namespaces of 100 Tier 3 tags; /);
    const namespaces = new Set(drawn.sent.flatMap((text) => parseTags(text).flatMap((tag) => (tag.kind === 'tier3' ? [tag.namespace] : []))));
    // @lesson -- one namespace picked by hand: its letters and digits alternating, it costs 14 tokens a tag where a draw
    // costs some 9 or 10, and the measure reports the top of the range as the namespace's cost.
    assert.equal(namespaces.size, NAMESPACES, 'five namespaces, each its own');
    assert.equal(drawn.sent.length, NAMESPACES + 1, 'a statement a namespace, and the indexed one');
});

// @lesson -- a measure whose chats go around the model port: the extraction's calls in the Fast tier and with the cache's mode as
// the settings say, S3's with neither, whatever they say.
test('S3\'s chats go through the model port as the settings send the extraction\'s calls: the Fast tier exactly where the extraction\'s is on, the cache\'s explicit mode exactly where the setting is on, one text with no key, a JSON answer asked', async () => {
    const double = await openaiDouble((request) => (request.path.endsWith('/embeddings')
        ? embeddingsAnswer((request.body as { readonly input: readonly string[] }).input.map(() => unit))
        : chatAnswer('{}')));
    try {
        for (const setting of REQUEST_SETTINGS) {
            const from = double.requests.length;
            const settings = readModelSettings({ ...EVERY_MODEL, ...OWN_MODELS, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_ATTEMPTS: '1',
                ...requestSettings(setting) }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
            let out = '';
            assert.equal(await runLive(settings, ['--only', 's3'], (text) => { out += text; }), 0, out);
            const chats = double.requests.slice(from).filter((request) => request.path.endsWith('/chat/completions')).map((request) => request.body as Record<string, unknown>);
            assert.equal(chats.length, NAMESPACES + 1, JSON.stringify(setting));
            for (const body of chats) {
                const [message] = body.messages as Array<{ readonly content: unknown }>;
                assert.deepEqual([body.model, body.service_tier, body.prompt_cache_options, typeof message!.content, body.prompt_cache_key, body.response_format],
                    ['invented-extraction', setting.fast === 'extraction' ? 'fast' : undefined, setting.cache === 'on' ? { mode: 'explicit' } : undefined, 'string', undefined,
                        { type: 'json_object' }], JSON.stringify(setting));
                assert.match(message!.content as string, /JSON/, 'a JSON answer asked in words, as JSON mode wants');
            }
        }
    } finally {
        await double.close();
    }
});
