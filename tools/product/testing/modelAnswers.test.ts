// What the provider's double answers (modelAnswers.ts), held to the prompts and the forms the product itself writes: every form it asks an
// answer in has one that form's schema takes, with rows to answer from and with none, and says in its own words that no model wrote it;
// the row is the one nearest the question; a fact is kept and forgotten as its turn asks; a section's records say its own words; and one
// text has one vector, whatever digits its masking drew.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { parseTags, tier12Tag, tier3Tag } from '../../../packages/gbtag/src/index.ts';
import * as wire from '../../../packages/masker-wire/src/index.ts';
import type { AnswerSchema } from '../../../packages/model-client/src/index.ts';
import { TEST_EMBEDDING_MODEL } from '../../../packages/model-client/src/testing/models.ts';
import { agentPrompt, contextText, directPrompt, type PromptMessage, type PromptRow } from '../../../services/core/src/answer/prompts.ts';
import { BASE_VOCABULARY } from '../../../services/core/src/catalog/typeContract.ts';
import { BRIEF_SCHEMA, briefPrompt } from '../../../services/core/src/ingest/document/brief.ts';
import { recordsAnswerSchema, recordsPrompt } from '../../../services/core/src/ingest/document/records.ts';
import { schemaAnswerSchema, schemaPrompt } from '../../../services/core/src/ingest/document/schemaStep.ts';
import { GUARANTOR, LANDLORD, LEASE, TENANT, passage } from '../../../services/core/src/ingest/document/testing/fixtures.ts';
import { STAGE_BRIEF } from '../../../services/core/src/ingest/document/testing/stageRows.ts';
import { detectAll } from '../../../services/masker/src/detectors/index.ts';
import { MODELS, RELEASE, answersOf, modelAnswer } from './modelAnswers.ts';

const DAY = '2026-11-30';
/** What whoever reads an answer alone is told: before the passage it gives, and where it has none to give. */
const BEFORE = 'TEST A double answers, not a model, with the passage nearest to the question in words: ';
const NONE = 'TEST A double answers, not a model: no passage was found, and it knows nothing else.';
const [IDA, OWEN] = [tier12Tag('PERSON', '0123456789abcdef'), tier12Tag('PERSON', 'fedcba9876543210')];

/** A row as the first search shows one, and what stands beneath its text. */
const row = (text: string, more: Partial<PromptRow> = {}): PromptRow => ({ documentId: 'doc_a', page: 1, ordinal: 1, text, brief: null, written: DAY, day: null, alsoSaid: [], displaced: null, beside: [], moved: [], ...more });
const direct = (question: string, rows: readonly PromptRow[], thread: readonly PromptMessage[] = []): string => directPrompt(question, rows, DAY, thread, true).prompt;
const agent = (question: string, rows: readonly PromptRow[], thread: readonly PromptMessage[] = []): string =>
    agentPrompt({ context: contextText({ question, day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows, thread }), steps: [], whole: true, notes: [], last: false, remember: true }).prompt;

type Written = { readonly text: string; readonly rows: readonly number[]; readonly from: string; readonly remember?: readonly unknown[]; readonly forget?: readonly string[]; readonly remembers?: boolean };

/** What the double writes to a prompt in a form, which the form's own schema takes. */
function writtenIn<T = Written>(form: AnswerSchema, prompt: string): T {
    const { status, body } = modelAnswer({ path: '/v1/chat/completions', body: { model: 'any-model', messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }], response_format: { type: 'json_schema', json_schema: form } } });
    assert.equal(status, 200, form.name);
    const answer = JSON.parse((body as { choices: [{ message: { content: string } }] }).choices[0].message.content) as { readonly tool?: string; readonly answer?: unknown };
    assert.deepEqual(z.fromJSONSchema(form.schema).safeParse(answer).error?.issues ?? [], [], form.name);
    return (answer.tool === undefined ? answer : answer.answer) as T;
}

/** The forms an answer is asked in, each the product's own: every schema of the completion's contract. */
const FORMS = Object.entries(wire).filter(([name]) => name.endsWith('_SCHEMA')).map(([, schema]) => schema as AnswerSchema);
const form = (name: string): AnswerSchema => FORMS.find((held) => held.name === name)!;

// @lesson -- red with a row's text alone for an answer: whoever reads it alone, as `gb` prints it, takes a passage of their own document for
// what a model made of it; and with one that says the memory does not hold it, and not who says so.
test('@lesson every form an answer is asked in has one, whose own words say that a double gives it and no model: the nearest row\'s text after them, by its number, or, where no row is shown, no row and that it is unknown, in words where the form ends the reading', () => {
    assert.deepEqual([...new Set(FORMS.map(({ name }) => name))].sort(), ['chat_agent_step', 'chat_answer', 'chat_release_answer', 'chat_release_last_answer', 'search_agent_step', 'search_answer', 'search_release_answer']);
    for (const held of FORMS) for (const prompt of [direct, agent]) {
        const { text, rows, from } = writtenIn(held, prompt('Who keeps the spare key?', [row('The tide turned at noon.'), row('Ida keeps the spare key.', { ordinal: 2 })]));
        assert.deepEqual([text, rows, from], [`${BEFORE}Ida keeps the spare key.`, [2], 'memory'], held.name);
        const none = writtenIn(held, prompt('Who keeps the spare key?', []));
        assert.deepEqual([none.text, none.rows, none.from], [['search_answer', 'chat_answer', 'chat_release_answer'].includes(held.name) ? '' : NONE, [], 'unknown'], `${held.name}, no row`);
    }
    const { status, body } = modelAnswer({ path: '/v1/chat/completions', body: { model: 'any-model', messages: [], response_format: { type: 'json_schema', json_schema: { name: 'a_form_of_no_call' } } } });
    assert.deepEqual([status, (body as { error: { code: string } }).error.code], [404, 'model_not_found'], 'a form no call asks for');
});

test('the nearest row is the one that shares a tag with the question before any that shares its words, then the most words, then the first; its text ends where what is said beneath it begins', () => {
    const nearest = (question: string, ...rows: readonly PromptRow[]) => writtenIn(form('search_answer'), direct(question, rows));
    const question = `What did the harbour office write to ${IDA} about the mooring?`;
    assert.deepEqual(nearest(question, row('The harbour office wrote about the mooring.'), row(`${OWEN} rang.`), row(`${IDA} rang.`)).rows, [3], 'a tag, before every word');
    assert.deepEqual(nearest(question, row('The harbour was calm.'), row('The harbour office wrote about the mooring.')).rows, [2], 'the most words');
    assert.deepEqual(nearest(question, row('The harbour was calm.'), row('The harbour was rough.')).rows, [1], 'the first of two alike');
    const said = 'The harbour office wrote.\nIts letter names no day.';
    const beneath: ReadonlyArray<Partial<PromptRow>> = [{}, { alsoSaid: ['2026-11-01'] }, { displaced: { by: 'doc_b', day: DAY, writer: 'a member', now: 'The harbour office rang.' } }];
    for (const more of beneath) assert.equal(nearest(question, row(said, more), row('Nothing else.', { documentId: 'doc_b' })).text, `${BEFORE}${said}`, Object.keys(more).join());
});

test('what the double says of its own in an answer is nothing the product reads there: one line, no tag, no document\'s title, and to the masker\'s detectors no value, nor the label of a number the row begins with', () => {
    for (const rows of [[row('12345678')], []]) {
        const { text } = writtenIn(form('search_agent_step'), agent('Who keeps the spare key?', rows));
        assert.deepEqual([text.includes('\n'), parseTags(text), text.toLowerCase().includes(STAGE_BRIEF.title.toLowerCase()), detectAll(text)], [false, [], false, []], text);
    }
});

test('a fact its turn asks kept is kept in its speaker\'s words, and one asked forgotten is named by the id its conversation lists; a turn that asks neither keeps nothing', () => {
    const kept: PromptMessage[] = [{ role: 'turn', text: 'Remember that the shed is locked.' }, { role: 'answer', text: 'Noted.', kept: [{ id: 'doc_kept', text: 'the shed is locked.' }] }];
    const asks = [['Remember that my key hangs in the porch. Who has another?', ['my key hangs in the porch.'], []], ['Forget that the shed is locked.', [], ['doc_kept']], ['Who has another key?', [], []]] as const;
    for (const [question, facts, forget] of asks) {
        for (const [name, prompt] of [['chat_answer', direct], ['chat_agent_step', agent]] as const) {
            const answer = writtenIn(form(name), prompt(question, [], kept));
            assert.deepEqual([answer.remember, answer.forget], [facts.map((fact) => ({ fact, said: [fact], replaces: null })), forget], `${name}: ${question}`);
        }
        for (const name of ['chat_release_answer', 'chat_release_last_answer']) assert.equal(writtenIn(form(name), direct(question, [], kept)).remembers, facts.length + forget.length > 0, `${name}: ${question}`);
    }
});

test('a document\'s stages have their brief, its types and its section\'s records: the event, and where the types offered hold a person\'s role, one for each person its passages name', () => {
    const names = BASE_VOCABULARY.map(({ typeName }) => typeName);
    const ordinals = LEASE.map(({ ordinal }) => ordinal);
    writtenIn(BRIEF_SCHEMA, briefPrompt(LEASE.map(({ text }) => text).join('\n'), false));
    assert.deepEqual(writtenIn<{ use: string[] }>(schemaAnswerSchema(names), schemaPrompt(BASE_VOCABULARY, null, LEASE[0]!.text).prompt).use, ['event', 'person_role']);
    const recordsOn = (types: typeof BASE_VOCABULARY) => writtenIn<{ records: Array<{ type: string; passage: number; fields: Record<string, unknown> }> }>(recordsAnswerSchema(types, ordinals), recordsPrompt(LEASE, null, types).prompt).records;
    const [event, ...roles] = recordsOn(BASE_VOCABULARY);
    assert.deepEqual([event!.type, event!.passage], ['event', ordinals[0]]);
    const first = (tag: string) => LEASE.find(({ text }) => text.includes(tag))!;
    assert.deepEqual(roles.map(({ type, passage, fields }) => [type, fields.holder, passage, fields.organization]),
        [TENANT, GUARANTOR].map((tag) => ['person_role', tag, first(tag).ordinal, first(tag).text.includes(LANDLORD) ? LANDLORD : null]));
    assert.deepEqual(recordsOn(BASE_VOCABULARY.filter(({ typeName }) => typeName !== 'person_role')).map(({ type }) => type), ['event'], 'a type not offered');
});

// @lesson -- red with one event written of every section, and one role of a person wherever she is named: a Space then holds more records with
// one vector than the search for the nearest takes, and which of them it gives changes once the rows are laid down again, as a restore does.
test('@lesson two sections of other words have other records, though both name the same person: each says its own section, on one line and without its tags, and says it again when asked again; two that differ in their tags alone have the same event', () => {
    const statements = (...texts: readonly string[]): readonly string[] => {
        const section = texts.map((text, i) => passage(i + 1, 1, text));
        const { records } = writtenIn<{ records: Array<{ statement: string }> }>(recordsAnswerSchema(BASE_VOCABULARY, section.map(({ ordinal }) => ordinal)), recordsPrompt(section, null, BASE_VOCABULARY).prompt);
        return records.map(({ statement }) => statement);
    };
    const [kept, rang] = [['The register.', `${IDA} keeps it\nfor ${LANDLORD}.`], ['The register.', `${IDA} rang\nfor ${LANDLORD}.`]] as const;
    assert.deepEqual(statements(...kept), ['A meeting took place. The register. keeps it for .', `${IDA} is named in the text with ${LANDLORD}. The register. keeps it for .`]);
    assert.equal(new Set([...statements(...kept), ...statements(...rang)]).size, 4);
    assert.deepEqual(statements(...kept), statements(...kept));
    const [event, role] = statements('The register.', `${OWEN} keeps it\nfor ${LANDLORD}.`);
    assert.deepEqual([event, role === statements(...kept)[1]], [statements(...kept)[0], false], 'another person in the same words');
});

test('one text has one vector each time it is masked, though its amounts, its addresses and its dates of birth are then tagged anew; another text, or another person in it, has another', () => {
    const vectors = (...input: readonly string[]) => (modelAnswer({ path: '/v1/embeddings', body: { model: 'any-model', input, dimensions: 6 } }).body as { data: Array<{ embedding: number[] }> }).data.map(({ embedding }) => embedding);
    const [once, again] = ['a1a1a1a1a1a1a1a1', 'b2b2b2b2b2b2b2b2'].map((drawn) => `${IDA} owes ${tier3Tag('AMOUNT', drawn, 1)}, lives at ${tier3Tag('ADDRESS', drawn, 1)} and was born on ${tier3Tag('DOB', drawn, 1)}.`) as [string, string];
    const [first, second, other, person, counted] = vectors(once, again, 'The tide turned.', once.replace(IDA, OWEN), once.replace('_1]', '_2]'));
    assert.equal(first!.length, 6);
    assert.deepEqual(second, first);
    assert.equal(new Set([first, other, person, counted].map((vector) => JSON.stringify(vector))).size, 4);
});

test('where each purpose has a model of its own, a call is answered on its purpose\'s alone, and the release\'s on its own key and in its own forms', () => {
    const answers = answersOf('Bearer TEST-release-key');
    const status = (model: string, format: string, authorization = 'Bearer TEST-models-key'): number =>
        answers({ path: '/v1/chat/completions', headers: { authorization }, at: 0, abandoned: false, body: { model, messages: [], response_format: { json_schema: { name: format } } } }).status;
    const purposes = { document_brief: 'brief', document_types: 'schema', document_records: 'extraction', search_answer: 'answer', chat_answer: 'answer', search_agent_step: 'reason', chat_agent_step: 'reason' } as const;
    for (const [format, own] of Object.entries(purposes)) for (const [purpose, model] of Object.entries(MODELS)) assert.equal(status(model, format), purpose === own ? 200 : 404, `${format} on ${model}`);
    for (const { name } of FORMS) assert.equal(status(RELEASE.model, name, 'Bearer TEST-release-key'), name.includes('release') || name === 'search_answer' ? 200 : 404, name);
    assert.equal(status(RELEASE.model, 'search_release_answer'), 401, 'the release\'s model on another key');
    const embedded = (model: string) => answers({ path: '/v1/embeddings', headers: {}, at: 0, abandoned: false, body: { model, input: ['a text'], dimensions: 2 } }).status;
    assert.deepEqual([embedded(TEST_EMBEDDING_MODEL), embedded(MODELS.answer)], [200, 404]);
});
