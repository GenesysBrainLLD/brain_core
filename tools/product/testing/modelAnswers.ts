// TEST MATERIAL ONLY. What OpenAI's double answers the product's calls, as the suites' answers are (testing/doubles.ts, which ./tools/up
// runs, and the final proof's lessons, which put it behind the proof's relay): each text's own vector, a stage's brief, types and record,
// and, asked to answer a question, the first row it is shown; each purpose a model of its own, a call answered on its purpose's model
// alone; and the release's destination on the same address and key, told by its model, answering that key alone.

import { CHAT_PURPOSES, type ChatPurpose } from '../../../packages/model-client/src/index.ts';
import { TEST_EMBEDDING_MODEL } from '../../../packages/model-client/src/testing/models.ts';
import { OPENAI_ERRORS, chatAnswer, embeddingsAnswer, type Answer, type Received } from '../../../packages/model-client/src/testing/openaiDouble.ts';
import { DIRECT_ANSWER_SCHEMA, RELEASE_ANSWER_SCHEMA } from '../../../packages/masker-wire/src/index.ts';
import { answerWritten, directWritten, releaseWritten } from '../../../packages/masker-wire/src/testing/steps.ts';
import { vectorOf } from '../../../services/core/src/embedding/testing/transport.ts';
import { BRIEF_CALLER } from '../../../services/core/src/ingest/document/brief.ts';
import { RECORDS_CALLER } from '../../../services/core/src/ingest/document/records.ts';
import { SCHEMA_CALLER } from '../../../services/core/src/ingest/document/schemaStep.ts';
import { STAGE_RECORD, stageAnswer } from '../../../services/core/src/ingest/document/testing/stageAnswers.ts';

/** What the double's model answers where the memory does not hold the answer: that it does not know it either. */
const DOES_NOT_KNOW = 'TEST The memory does not hold it, and I do not know it.';

/** The formats a stage's calls ask their answer in, each by the caller the suites' answers know it by. */
const STAGE_FORMATS: Readonly<Record<string, string>> = { document_brief: BRIEF_CALLER, document_types: SCHEMA_CALLER, document_records: RECORDS_CALLER };

/** Each purpose's model, none another's; and the purpose of a call by the format it asks its answer in, the agent's none. */
export const MODELS: Readonly<Record<ChatPurpose, string>> = Object.freeze(Object.fromEntries(CHAT_PURPOSES.map((purpose) => [purpose, `TEST-${purpose}`])) as Record<ChatPurpose, string>);
const PURPOSE_OF: Readonly<Record<string, ChatPurpose>> = { document_brief: 'brief', document_types: 'schema', document_records: 'extraction', search_answer: 'answer', search_agent_step: 'reason' };

/** A request as the doubles read it: its model, an embeddings' texts and width, a chat's messages and the format it asks its answer in. */
type Asked = { readonly model?: string; readonly input?: readonly string[]; readonly dimensions?: number;
    readonly messages?: ReadonlyArray<{ readonly content: string | ReadonlyArray<{ readonly text?: string }> }>; readonly response_format?: { readonly json_schema?: { readonly name?: string } } };

/** A chat's prompt, its messages' text one after the other. */
const promptOf = (asked: Asked): string => (asked.messages ?? []).map(({ content }) => (typeof content === 'string' ? content : content.map((part) => part.text ?? '').join(''))).join('\n');

/** The text of the first row a prompt shows, where it shows one. */
const firstRow = (prompt: string): string | undefined => /^\[1\] document \S+, page \d+, passage \d+: (.+)$/m.exec(prompt)?.[1];

/** What OpenAI's double answers a request of the core's: the suites' answers, by the format the call asks for, on its purpose's model alone. */
function modelAnswer({ path, body }: Received): Answer {
    const asked = body as Asked;
    if (path.endsWith('/embeddings')) {
        if (asked.model !== TEST_EMBEDDING_MODEL) return OPENAI_ERRORS.modelNotFound(String(asked.model));
        return embeddingsAnswer((asked.input ?? []).map((text) => vectorOf(text, asked.dimensions ?? 0)));
    }
    const prompt = promptOf(asked);
    const format = asked.response_format?.json_schema?.name ?? '';
    const purpose = PURPOSE_OF[format];
    if (purpose === undefined || asked.model !== MODELS[purpose]) return OPENAI_ERRORS.modelNotFound(String(asked.model));
    const caller = STAGE_FORMATS[format];
    if (caller === RECORDS_CALLER) return chatAnswer(JSON.stringify({ records: [{ ...STAGE_RECORD, passage: Number(/<passage ordinal="(\d+)"/.exec(prompt)?.[1] ?? 1) }], passages: [] }));
    if (caller !== undefined) return chatAnswer(stageAnswer(caller)?.text ?? null);
    const first = firstRow(prompt);
    if (format === 'search_answer') return chatAnswer(JSON.stringify(first === undefined ? directWritten('', [], 'unknown') : directWritten(first, [1])));
    // An agent's answer: the first row's text, or, where none is shown, what the model knows -- here, that it does not.
    return chatAnswer(JSON.stringify(first === undefined ? answerWritten(DOES_NOT_KNOW, [], 'unknown') : answerWritten(first, [1])));
}

/** The release's destination's double: its name, and its model, the one by which the models' address tells its calls. */
export const RELEASE = Object.freeze({ destination: 'test-release', model: 'TEST-release' });

/**
 * What the release's destination's double answers, to the models' key and its model alone: the first row it is shown, the names marked in it
 * as it reads them, in the form its step asks for; or, where none is shown, that it does not know.
 */
function releaseAnswer({ headers, body }: Received, authorization: string): Answer {
    const asked = body as Asked;
    if (headers.authorization !== authorization) return OPENAI_ERRORS.invalidKey('TEST-another-key-than-the-models');
    const format = asked.response_format?.json_schema?.name;
    if (format !== DIRECT_ANSWER_SCHEMA.name && format !== RELEASE_ANSWER_SCHEMA.name) return OPENAI_ERRORS.modelNotFound(String(asked.model));
    const first = firstRow(promptOf(asked));
    if (format === DIRECT_ANSWER_SCHEMA.name) return chatAnswer(JSON.stringify(first === undefined ? directWritten('', [], 'unknown') : directWritten(first, [1])));
    return chatAnswer(JSON.stringify(first === undefined ? releaseWritten(DOES_NOT_KNOW, [], 'unknown') : releaseWritten(first, [1])));
}

/** The double's answers, each call to the release's model the release's, every other the core's models', on the key `authorization` names. */
export const answersOf = (authorization: string) => (received: Received): Answer =>
    ((received.body as Asked).model === RELEASE.model ? releaseAnswer(received, authorization) : modelAnswer(received));
