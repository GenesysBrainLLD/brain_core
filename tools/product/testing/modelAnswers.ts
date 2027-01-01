// TEST MATERIAL ONLY. What a model provider's double answers the product's calls, said once for whoever stands in for one: the doubles
// ./tools/up runs (testing/doubles.ts), the final proof's lessons, which put it behind the proof's relay, and the stand-in of the check of
// a release (tools/release/server/testing/provider.ts), in that check's lessons and on its server. A text has one vector, each time it is
// masked; a stage its brief, its types and its section's records; and a question the row shown that shares most with it, in the form its
// call asks for, after words that say whose the answer is. It answers any model's name (modelAnswer), or each purpose's own model alone
// (answersOf). It imports nothing of the product's but the tags' grammar and the settings' names: the stand-in's pod holds these files and
// no others.

import type { ChatPurpose } from '../../../packages/model-client/src/index.ts';
import { TEST_EMBEDDING_MODEL } from '../../../packages/model-client/src/testing/models.ts';
import { OPENAI_ERRORS, chatAnswer, embeddingsAnswer, type Answered, type Received } from '../../../packages/model-client/src/testing/openaiDouble.ts';
import { answerWritten, chatWritten, directWritten, factsWritten, releaseWritten, type WrittenFact } from '../../../packages/masker-wire/src/testing/steps.ts';
import { parseTags } from '../../../packages/gbtag/src/grammar.ts';
import { vectorOf } from '../../../services/core/src/embedding/testing/vector.ts';
import { STAGE_BRIEF, STAGE_RECORD, STAGE_SCHEMA } from '../../../services/core/src/ingest/document/testing/stageRows.ts';

/** How each answer in words begins: whoever reads one alone, as `gb` prints it, sees whose it is, and that no model wrote it. */
const NO_MODEL = 'TEST A double answers, not a model';
/** What stands before the row's text wherever a row is answered from. */
export const BY_A_DOUBLE = `${NO_MODEL}, with the passage nearest to the question in words: `;
/** What it answers where no row is shown and its form asks for words: that it does not know it either. */
const DOES_NOT_KNOW = `${NO_MODEL}: no passage was found, and it knows nothing else.`;

/** A request as the doubles read it: its model, an embeddings' texts and width, a chat's messages and the format it asks its answer in. */
type Asked = { readonly model?: string; readonly input?: readonly string[]; readonly dimensions?: number;
    readonly messages?: ReadonlyArray<{ readonly content: string | ReadonlyArray<{ readonly text?: string }> }>; readonly response_format?: { readonly json_schema?: { readonly name?: string } } };

/** A chat's prompt, its messages' text one after the other. */
const promptOf = (asked: Asked): string => (asked.messages ?? []).map(({ content }) => (typeof content === 'string' ? content : content.map((part) => part.text ?? '').join(''))).join('\n');

/** The name of the format a chat asks its answer in; none for a request that asks for none. */
export const formatOf = (body: unknown): string => (body as Asked | null)?.response_format?.json_schema?.name ?? '';

/** A text with each of its tags as `written` says it. */
const retagged = (text: string, written: (tag: ReturnType<typeof parseTags>[number]) => string): string =>
    parseTags(text).reverse().reduce((out, tag) => `${out.slice(0, tag.start)}${written(tag)}${out.slice(tag.end)}`, text);

/**
 * A text as its vector is drawn of it: without the digits that each masking draws anew for the tag of an amount, an address or a date of
 * birth. A model gives two such texts one vector, or nearly; a digest would give each its own, and one question asked twice other rows.
 */
const sameEachTime = (text: string): string => retagged(text, (tag) => (tag.kind === 'tier3' ? `[${tag.type}_${tag.counter}]` : text.slice(tag.start, tag.end)));

/** How much a row shares with a question: one tag of the question's more than any number of its words, a word one of four letters or digits or more. */
const shared = (question: string, row: string): number => {
    const saidIn = (text: string) => ({ tags: new Set(parseTags(text).map(({ start, end }) => text.slice(start, end))), words: new Set(retagged(text, () => ' ').toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)) });
    const [asked, said] = [saidIn(question), saidIn(row)];
    return [...said.tags].filter((tag) => asked.tags.has(tag)).length * 1_000_000 + [...said.words].filter((word) => asked.words.has(word)).length;
};

/** A prompt's question; and its numbered rows, each text to the next row, document or line said of it, or to a blank line (services/core/src/answer/prompts.ts, numberedRows). */
const QUESTION = /^The question: (.+)$/m;
const ROWS = /^\[(\d+)\] document \S+, page \d+, passage \d+: ([\s\S]*?)(?=\n(?:\[\d+\] document |Document |    |\n)|$(?![\s\S]))/gm;

/** The row of a prompt that shares most with its question, the first on a tie: its number and its text; none where it shows none. */
function nearestRow(prompt: string): { readonly n: number; readonly text: string } | undefined {
    const question = QUESTION.exec(prompt)?.[1] ?? '';
    return [...prompt.matchAll(ROWS)].map(([, n, text]) => ({ n: Number(n), text: text!, much: shared(question, text!) })).sort((a, b) => b.much - a.much || a.n - b.n)[0];
}

/** The fact a turn asks kept, in its speaker's words, "Remember that <fact>."; and, where it asks "Forget that", the ids of those its conversation lists kept. */
function askedToKeep(prompt: string): { readonly remember: readonly WrittenFact[]; readonly forget: readonly string[] } {
    const question = QUESTION.exec(prompt)?.[1] ?? '';
    const fact = /\bRemember that (.+?\.)/.exec(question)?.[1];
    return {
        remember: fact === undefined ? [] : [{ fact, said: [fact] }],
        forget: /\bForget that\b/.test(question) ? [...prompt.matchAll(/^Kept, its id (\S+):/gm)].map(([, id]) => id!) : [],
    };
}

/** What a records' prompt asks for: the part of its section it marks, or the section whole where it marks none. */
const askedOf = (prompt: string): string => /^<part>\n([\s\S]*)\n<\/part>$/m.exec(prompt)?.[1] ?? prompt;

/**
 * A section's records: the suites' event on its first passage, and, where the types offered hold it, one of the role of each person its
 * passages name. Each says what its section says too, the tags left out: of records with one vector the search for the nearest takes those
 * its index meets first, others once the rows are laid down again. The sections that the check of a release writes, and its lessons,
 * differ in their words, so that no two of their records are alike (tools/release/installation/program.test.ts); two that differ in their
 * tags alone have the same event.
 */
function recordsOf(prompt: string): readonly unknown[] {
    const passages = [...askedOf(prompt).matchAll(/^<passage ordinal="(\d+)" page="\d+">\n([\s\S]*?)\n<\/passage>$/gm)].map(([, ordinal, text]) => ({ ordinal: Number(ordinal), text: text! }));
    const named = new Map<string, { readonly passage: number; readonly organization: string | null }>();
    for (const { ordinal, text } of prompt.includes('"name":"person_role"') ? passages : []) {
        const tagged = (type: string) => parseTags(text).filter((tag) => tag.kind === 'tier12' && tag.type === type).map(({ start, end }) => text.slice(start, end));
        for (const person of tagged('PERSON')) if (!named.has(person)) named.set(person, { passage: ordinal, organization: tagged('ORGANIZATION')[0] ?? null });
    }
    const said = retagged(passages.map(({ text }) => text).join(' '), () => '').replace(/\s+/g, ' ');
    return [{ ...STAGE_RECORD, statement: `${STAGE_RECORD.statement} ${said}`, passage: passages[0]?.ordinal ?? 1 }, ...[...named].map(([person, { passage, organization }]) => ({
        type: 'person_role', fields: { holder: person, role: 'named in the text', organization, start_date: null, end_date: null }, participants: [{ tag: person, role: 'holder', from: null, to: null }],
        statement: `${person} is named in the text${organization === null ? '' : ` with ${organization}`}. ${said}`, evidence: '', passage, event: STAGE_RECORD.event, mark: STAGE_RECORD.mark, attribution: [],
    }))];
}

/** What the model writes to a prompt in the format its call asks for; undefined for a format no call of the product's asks for. */
function written(format: string, prompt: string): unknown {
    const row = nearestRow(prompt);
    const { remember, forget } = askedToKeep(prompt);
    // Where no row is shown a direct answer says nothing, and the memory is read further; an agent's, which ends it, that it does not know.
    const [direct, rows, from] = row === undefined ? ['', [], 'unknown'] as const : [`${BY_A_DOUBLE}${row.text}`, [row.n], 'memory'] as const;
    const last = row === undefined ? DOES_NOT_KNOW : direct;
    const step = answerWritten(last, rows, from);
    const remembers = remember.length + forget.length > 0;
    switch (format) {
        case 'document_brief': return STAGE_BRIEF;
        case 'document_types': return { ...STAGE_SCHEMA, use: [...STAGE_SCHEMA.use, 'person_role'] };
        case 'document_records': return { records: recordsOf(prompt), passages: [] };
        case 'search_answer': return directWritten(direct, rows, from);
        case 'chat_answer': return chatWritten(direct, rows, remember, forget, from);
        case 'search_agent_step': return step;
        case 'chat_agent_step': return { ...step, answer: { ...step.answer, remember: factsWritten(remember), forget } };
        case 'search_release_answer': return releaseWritten(last, rows, from);
        case 'chat_release_answer': return { ...directWritten(direct, rows, from), remembers };
        case 'chat_release_last_answer': return { ...releaseWritten(last, rows, from), remembers };
        default: return undefined;
    }
}

/** What the double answers a call on any model's name: its texts' vectors, or what its model writes; to a format it does not know, that it serves no such model. */
export function modelAnswer({ path, body }: Pick<Received, 'path' | 'body'>): Answered {
    const asked = body as Asked;
    const model = String(asked.model);
    if (path.endsWith('/embeddings')) return embeddingsAnswer((asked.input ?? []).map((text) => vectorOf(sameEachTime(text), asked.dimensions ?? 0)), { model });
    const answer = written(formatOf(asked), promptOf(asked));
    return answer === undefined ? OPENAI_ERRORS.modelNotFound(model) : chatAnswer(JSON.stringify(answer), { model });
}

/** Each purpose's model, none another's; and the purpose of a call by the format it asks its answer in. */
export const MODELS: Readonly<Record<ChatPurpose, string>> = Object.freeze({ extraction: 'TEST-extraction', brief: 'TEST-brief', schema: 'TEST-schema', answer: 'TEST-answer', reason: 'TEST-reason' });
const PURPOSE_OF: Readonly<Record<string, ChatPurpose>> = {
    document_brief: 'brief', document_types: 'schema', document_records: 'extraction', search_answer: 'answer', chat_answer: 'answer', search_agent_step: 'reason', chat_agent_step: 'reason',
};

/** The release's destination's double: its name, and its model, the one by which the models' address tells its calls; and the formats it is asked for. */
export const RELEASE = Object.freeze({ destination: 'test-release', model: 'TEST-release' });
const RELEASED = ['search_answer', 'search_release_answer', 'chat_release_answer', 'chat_release_last_answer'];

/**
 * The double's answers with each purpose on a model of its own, a call answered on its purpose's alone; and at the same address, on the key
 * `authorization` names, the release's destination's, told by its model: the names marked in the row as it reads them.
 */
export const answersOf = (authorization: string) => (received: Received): Answered => {
    const { model } = received.body as Asked;
    const format = formatOf(received.body);
    if (model === RELEASE.model && received.headers.authorization !== authorization) return OPENAI_ERRORS.invalidKey('TEST-another-key-than-the-models');
    const purpose = PURPOSE_OF[format];
    const served = model === RELEASE.model ? RELEASED.includes(format)
        : model === (received.path.endsWith('/embeddings') ? TEST_EMBEDDING_MODEL : purpose === undefined ? undefined : MODELS[purpose]);
    return served ? modelAnswer(received) : OPENAI_ERRORS.modelNotFound(String(model));
};
