// The core's model port knows its own purposes alone (ports.ts, CORE_PURPOSES): the ingest by document's three, its stages'; a search's
// answer and its agent's reasoning are the masker's completion's, whose models the core's start never reads (policy.ts, readModels). And
// the client's reading of a JSON answer takes no time a run of blanks grows, read on the core's own clock of the process's CPU.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_SETTINGS, parseJsonAnswer, readModelSettings } from '../../../../packages/model-client/src/index.ts';
import { EVERY_MODEL, TEST_MODELS } from '../../../../packages/model-client/src/testing/models.ts';
import { processMs, spentSince } from '../testing/cost.ts';
import { CORE_PURPOSES } from './ports.ts';

test('the core\'s purposes: the ingest by document\'s three, each answered as JSON, and no answer\'s nor reasoning\'s', () => {
    assert.deepEqual([...CORE_PURPOSES], ['extraction', 'brief', 'schema']);
});

test('the core\'s settings name its purposes\' models alone: an answer\'s and a reasoning\'s model left out is no refusal, and none is read', () => {
    const environment: Record<string, string> = { ...EVERY_MODEL, OPENAI_API_KEY: 'sk-TEST-core-purposes' };
    delete environment[MODEL_SETTINGS.answer];
    delete environment[MODEL_SETTINGS.reason];
    const settings = readModelSettings({ ...environment, [MODEL_SETTINGS.answerFast]: 'on' }, { purposes: CORE_PURPOSES, dimensions: 1536 });
    assert.deepEqual(settings.models, { extraction: TEST_MODELS.extraction, brief: TEST_MODELS.brief, schema: TEST_MODELS.schema });
    assert.deepEqual(settings.fast, [], 'an answer\'s Fast setting is no purpose of the core\'s');
});

test('an answer with a run of 100,000 blanks inside it is read in under a second, where a closing fence matched by a pattern that tries each blank takes seconds', () => {
    // A pattern that tries a match from each blank of a run grows as the run's square; this reading takes them as any text. The bound is
    // wide on purpose, seconds against milliseconds on any machine, read on the process's CPU time, which a loaded machine's other
    // processes do not stretch.
    const blanks = ' '.repeat(100_000);
    const started = processMs();
    assert.deepEqual(parseJsonAnswer(`{"a":"${blanks}x"}`), { a: `${blanks}x` });
    assert.deepEqual(parseJsonAnswer(`[1,${blanks}2]`), [1, 2]);
    assert.deepEqual(parseJsonAnswer(`\`\`\`json\n{"a":1}${blanks}\n\`\`\``), { a: 1 });
    const elapsed = spentSince(started);
    assert.ok(elapsed < 1_000, `${Math.round(elapsed)} ms of the process`);
});
