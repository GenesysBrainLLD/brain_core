// A conversation's four turns and its history as each client reads it again (tools/clients/sdkHistory.test.ts, cliChat.test.ts,
// pythonSdk.test.ts): a page naming a person, an organization and an amount; an answer from it, a computation, a marked turn its release
// answers that asks to remember, and a marked turn whose agent's step remembers before its release; the doubles that answer them, and
// what a page of its history holds masked and in clear. Invented names only.

import assert from 'node:assert/strict';
import { chatWritten, directWritten, factsWritten, releaseWritten, valuesWritten } from '../../../packages/masker-wire/src/testing/steps.ts';
import type { Attempt } from '../../../packages/model-client/src/testing/transport.ts';
import { releaseDouble } from '../../../services/masker/src/model/testing/releaseDouble.ts';
import { RETIRED_NOTES } from '../../../services/core/src/repositories/derivedAnswers.ts';

export const PERSON_NAME = 'Wendeline Okkerby';
export const ORG = 'Halvercombe Lettings';
/** What the release's model writes beside the name, which the core must never read either. */
export const WRITTEN = 'TEST-quillwort-7f3e';
export const FACT = 'The boathouse key hangs by the door.';
export const FACT_AGENT = 'The boat is moored at the east pier.';
export const PAGE = `${ORG} let the boathouse to ${PERSON_NAME} for 1,200 EUR.`;
export const NAMES = { names: [{ surface: PERSON_NAME, category: 'person' as const }, { surface: ORG, category: 'organization' as const }] };

/** The four turns, each a client's: what it says, what it wants, and whether it marks the organization for the release, in clear. */
export const TURNS = Object.freeze([
    { text: `What did ${PERSON_NAME} pay for the boathouse?`, want: 'answer', marked: false },
    { text: 'What is twice what was paid?', want: 'reason', marked: false },
    { text: 'Remember that the boathouse key hangs by the door. Who let the boathouse?', want: 'answer', marked: true },
    { text: 'Keep in mind that the boat is moored at the east pier. Who let the boathouse?', want: 'reason', marked: true },
] as const);

/** Whether the turn asks to keep something no step its prompt shows kept or forgot, as the release's rule asks (REMEMBERS_RULE). */
const asks = (prompt: string) => /The question: [^\n]*(Remember that|Keep in mind)/u.test(prompt) && !/Your answer: [^\n]*"(?:remember|forget)":\[[^\]]/u.test(prompt);

/** The release's double: the organization's name and what it writes beside it, and whether the turn asks to keep anything left. */
export const historyRelease = () => releaseDouble((call) => ({
    answer: { ...(call.schema.name === 'chat_release_last_answer' ? releaseWritten(`${ORG} signed it, ${WRITTEN}.`, [1]) : directWritten(`${ORG} signed it, ${WRITTEN}.`, [1])),
        remembers: asks(call.prompt) },
    json: true,
}));

/** The page's tags as its passage writes them. */
export type PageTags = { readonly person: string; readonly org: string; readonly amount: string };

/**
 * The chat model's double for the four turns: the direct answer the organization, the person and the amount, resting on the row; twice the
 * amount computed by the agent; a fact kept where a direct answer's turn asks it; the agent's step that remembers, then asks for the names.
 */
export const historyScript = ({ person, org, amount }: PageTags) => (attempt: Attempt) => {
    const question = /The question: ([^\n]*)/u.exec(attempt.prompt)?.[1] ?? '';
    if (attempt.purpose === 'answer') {
        if (question.includes('Remember that')) return { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact: FACT, said: ['the boathouse key hangs by the door'] }])) };
        return { text: JSON.stringify(chatWritten(`${org} let it to ${person} for ${amount}.`, [1])) };
    }
    if (attempt.purpose !== 'reason') return undefined;
    if (question.includes('Keep in mind')) {
        return { text: JSON.stringify(/Step 1\./u.test(attempt.prompt) ? valuesWritten() : { tool: 'answer', call: null, answer: {
            text: 'The memory does not say.', rows: [], from: 'knowledge', remember: factsWritten([{ fact: FACT_AGENT, said: ['the boat is moored at the east pier'] }]), forget: [] } }) };
    }
    const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt.slice(attempt.prompt.indexOf('The question: ')))?.[0];
    return { text: JSON.stringify(handle === undefined ? { tool: 'private', call: JSON.stringify({ op: 'sum', values: [amount, amount] }), answer: null }
        : { tool: 'answer', call: null, answer: { text: `Twice is ${handle}.`, rows: [], from: 'knowledge', remember: [], forget: [] } }) };
};

type Valued = { readonly tag: string; readonly value?: string; readonly reason?: string };
export type Message = { readonly position: number; readonly role: string; readonly text: string; readonly values?: readonly Valued[]; readonly answer?: unknown; readonly memory?: unknown };

/** A message's values by their tags: each value, or why none. */
export const valuesOf = (message: Message | undefined) => new Map((message?.values ?? []).map((v) => [v.tag, v.value ?? v.reason]));
const remembered = (message: Message | undefined) => ((message?.memory as { remembered?: Array<{ text: string }> } | undefined)?.remembered ?? []).map((r) => r.text);

/** The thread masked: every message once, by its place, no value beside any tag, no name. */
export function heldMasked(messages: readonly Message[], what: string): void {
    assert.deepEqual(messages.map((m) => m.position), [1, 2, 3, 4, 5, 6, 7, 8], `${what}: every message once, by its place`);
    assert.ok(messages.every((m) => m.values === undefined) && ![PERSON_NAME, ORG, WRITTEN].some((word) => JSON.stringify(messages).includes(word)), `${what}: masked`);
    assert.deepEqual([remembered(messages[5]), remembered(messages[7])], [[FACT], [FACT_AGENT]], `${what}: what each marked turn remembered`);
}

/** The thread in clear: a turn's name, an answer's values from its row, the computed one, each released answer opened, what each kept. */
export function heldClear(messages: readonly Message[], tags: PageTags, what: string): void {
    assert.deepEqual(messages.map((m) => m.position), [1, 2, 3, 4, 5, 6, 7, 8], `${what}: every message once, by its place`);
    assert.equal(valuesOf(messages[0]).get(tags.person), PERSON_NAME, `${what}: the turn's own name`);
    assert.deepEqual([valuesOf(messages[1]).get(tags.org), valuesOf(messages[1]).get(tags.person), valuesOf(messages[1]).get(tags.amount)], [ORG, PERSON_NAME, '1,200 EUR'],
        `${what}: the answer's, from the row it rests on`);
    const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(messages[3]!.text)?.[0] ?? '';
    assert.match(String(valuesOf(messages[3]).get(handle)), /^2,?400(\.0+)? EUR$/u, `${what}: the computed one, from the result its thread kept`);
    for (const at of [5, 7]) assert.ok(JSON.stringify(messages[at]!.answer).includes(WRITTEN) && JSON.stringify(messages[at]!.answer).includes(ORG), `${what}: the released answer ${at} opened`);
    assert.deepEqual([remembered(messages[5]), remembered(messages[7])], [[FACT], [FACT_AGENT]], `${what}: what each marked turn remembered`);
}

/** The thread in clear once the levels shut the organization's release: each released answer its note alone, nothing it was answered. */
export function heldShut(messages: readonly Message[], what: string): void {
    assert.ok([5, 7].every((at) => messages[at]!.answer === undefined) && !JSON.stringify(messages).includes(WRITTEN), `${what}: each released answer presented masked`);
}

/**
 * The thread in clear once its page is deleted: every answer resting on it retired with every later answer of the thread (derivedAnswers.ts), the
 * note its text, no value beside it and nothing it answered; her turn's own name kept, which she said.
 */
export function heldGone(messages: readonly Message[], tags: PageTags, what: string): void {
    const answers = messages.filter((m) => m.role === 'answer');
    assert.deepEqual(answers.map((m) => m.text), answers.map(() => RETIRED_NOTES.deleted), `${what}: every answer resting on its page retired`);
    assert.ok(answers.every((m) => valuesOf(m).size === 0) && ![ORG, WRITTEN, '1,200 EUR'].some((word) => JSON.stringify(answers).includes(word)), `${what}: nothing it answered`);
    assert.equal(valuesOf(messages[0]).get(tags.person), PERSON_NAME, `${what}: her turn's own name kept`);
}
