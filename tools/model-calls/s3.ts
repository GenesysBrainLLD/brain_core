// S3's measure: what the 64-bit namespace of every Tier 3 tag costs in a prompt's tokens, by the tokenizers of the models chosen. A
// tokenizer cuts a run of letters apart from a run of digits, so a namespace's cost depends on its draw: the measure draws
// NAMESPACES as the masker draws one, 64 random bits, and writes for each an invented statement of LINES amounts as the masker
// stores its tags, `[AMOUNT_<16 hex>_<n>]` (packages/gbtag/src/grammar.ts), and once more as an index for the prompt alone would,
// `[AMOUNT_<n>]`. Each statement goes to the extraction's model through the model port, sent as the settings send that purpose's
// calls, and to the embeddings' model in inputs of LINES_AN_INPUT lines: a namespace's cost a tag is its statement's input tokens
// over the indexed one's, over the tags, and the run writes each namespace's, their mean, the least and the most, on each tokenizer.
// Nothing of anyone's: the parties and the amounts are tags, the dates invented, and no namespace is written out, only what it cost.

import { randomBytes } from 'node:crypto';
import type { CallOptions, EmbeddingsAnswer, EmbeddingsRequest, ModelSettings, Usage } from '../../packages/model-client/src/index.ts';
import { tier3Tag } from '../../packages/gbtag/src/grammar.ts';
import { JsonCompletion, lineupOf, requestsOf, type ChatTransport } from '../../packages/model-client/src/index.ts';

/** The namespaces drawn for one measure: enough to see the spread of a draw, few enough that S3 sends twelve requests. */
export const NAMESPACES = 5;

/**
 * The lines of a statement, an amount on each: a hundred, a page of a statement, some 5,000 tokens stored, which one
 * embeddings input holds (8,192 at most) and five namespaces' statements send within the live suite's cap.
 */
export const LINES = 100;

/** The counterparties, Tier 1 tags of invented ids, one a line in turn. */
const PARTIES = ['[ORGANIZATION_8c2e4a6b0d1f3e57]', '[ORGANIZATION_2d4f6a8c0e1b3d59]', '[PERSON_3f1a9c2e7b4d6a05]', '[ORGANIZATION_7b9d1f3a5c7e9b02]'];

/** `count` namespaces as the masker draws one: 64 random bits, sixteen lowercase hexadecimal digits. */
export function drawNamespaces(count: number): string[] {
    return Array.from({ length: count }, () => randomBytes(8).toString('hex'));
}

/** The statement with its amounts written as `tag(n)` writes the n-th. */
export function statement(tag: (n: number) => string): string {
    const lines = Array.from({ length: LINES }, (_, i) => {
        const day = String((i % 28) + 1).padStart(2, '0');
        return `2026-03-${day} card payment to ${PARTIES[i % PARTIES.length]} ${tag(i + 1)}`;
    });
    return `Account statement, March 2026\n${lines.join('\n')}`;
}

/** The n-th amount as the masker stores it, under `namespace`, by the tags' own grammar. */
export const storedTag = (namespace: string) => (n: number): string => tier3Tag('AMOUNT', namespace, n);

/** The n-th amount as an index written for the prompt alone would write it, no namespace. */
export const indexedTag = (n: number): string => `[AMOUNT_${n}]`;

/**
 * The statement's lines an embeddings input holds: the embeddings' model reads 8,192 tokens an input, and a hundred lines are
 * some 5,000, so a statement of LINES is one input.
 */
export const LINES_AN_INPUT = 100;

/** The statement cut in the embeddings' inputs, its title with the first: the same cut for both forms. */
export function inputsOf(text: string): string[] {
    const [title, ...lines] = text.split('\n');
    const inputs: string[] = [];
    for (let at = 0; at < lines.length; at += LINES_AN_INPUT) inputs.push(`${at === 0 ? `${title}\n` : ''}${lines.slice(at, at + LINES_AN_INPUT).join('\n')}`);
    return inputs;
}

/**
 * What each statement ends with, the same text in both forms: the port asks a JSON answer, so the ask is for the least one, in
 * words that say JSON, as JSON mode wants. A text both prompts hold moves no difference the measure takes.
 */
const ASK = 'Reply with an empty JSON object.';

type Counting = ChatTransport & {
    embeddings(request: EmbeddingsRequest, options: CallOptions): Promise<EmbeddingsAnswer>;
};

/** Costs a tag, each to two places, then their mean, the least and the most. */
function spread(costs: readonly number[]): string {
    const mean = costs.reduce((sum, cost) => sum + cost, 0) / costs.length;
    return `${costs.map((cost) => cost.toFixed(2)).join(', ')} a tag; mean ${mean.toFixed(2)}, least ${Math.min(...costs).toFixed(2)}, most ${Math.max(...costs).toFixed(2)}`;
}

/**
 * The measure, as the line the run writes; a call that fails is the step's failure. Its chats go through a port built from
 * `settings` as the run's own is, whose rule alone sends them as the extraction's calls go, and which tells S3 each answer's usage:
 * the tier and the cache's mode move no input count. `namespaces` are drawn at random unless a lesson hands its own.
 */
export async function measureS3(client: Counting, settings: ModelSettings, project: CallOptions['project'], namespaces: readonly string[] = drawNamespaces(NAMESPACES)): Promise<string> {
    const told: Usage[] = [];
    const port = new JsonCompletion(client, lineupOf(settings), { ...requestsOf(settings), onUsage: (_purpose, _caller, usage) => { told.push(usage); } });
    const tokens = async (text: string): Promise<{ readonly chat: number; readonly embedded: number }> => {
        await port.completeJson({
            caller: 'Live_s3', purpose: 'extraction', prompt: `${text}\n\n${ASK}`, model: null, temperature: null, timeoutMs: null,
            ...(project === null ? {} : { project }),
        });
        const vectors = await client.embeddings({ model: settings.embedding.model, input: inputsOf(text), dimensions: settings.embedding.dimensions }, { purpose: 'embedding', project });
        // The port tells an answer's usage before it hands the answer back: the last told is this call's.
        return { chat: told.at(-1)!.input, embedded: vectors.usage.input };
    };
    const indexedText = statement(indexedTag);
    const indexed = await tokens(indexedText);
    const chat: number[] = [];
    const embedded: number[] = [];
    let bytes = 0;
    for (const namespace of namespaces) {
        const storedText = statement(storedTag(namespace));
        bytes = Buffer.byteLength(storedText) - Buffer.byteLength(indexedText);
        const stored = await tokens(storedText);
        chat.push((stored.chat - indexed.chat) / LINES);
        embedded.push((stored.embedded - indexed.embedded) / LINES);
    }
    return `${namespaces.length} namespaces of ${LINES} Tier 3 tags; ${(bytes / LINES).toFixed(0)} bytes more a tag stored; `
        + `${settings.models.extraction}: ${spread(chat)}; ${settings.embedding.model}: ${spread(embedded)}`;
}
