// The model calls' start, as a command (./tools/models): the repository's `.env`, where it is there, and the settings read as the core's
// processes read them at theirs, every purpose's model among them, the masker's too (services/core/src/process/names.ts,
// readEnvironmentFile; services/core/src/model/policy.ts, readModels): a variable the environment holds keeping its value, the key its own
// file's, each setting refused at the start by its name, never at a first call, the embeddings' model held to the one space the rows are
// written in (services/core/src/embedding/space.ts). `check` writes the settings, the key's presence and never its value, a refusal exiting
// 2; `first-call` calls each chat purpose's model, then the embeddings', on an invented masked text; `live` runs the live suite
// (tools/model-calls/live.ts), which costs money and is never the CI's. `--settings <path>`, a flag Node never reads, points the start at
// another file, so that a suite never reads a developer's. Once the settings are read, no line any command writes holds a run of the key:
// such a line is withheld, and a constant line says so in its place (withheld.ts).

import { join } from 'node:path';
import { CHAT_PURPOSES, MODEL_SETTINGS, ModelCallFailure, ModelClient, type ModelSettings, JsonCompletion, lineupOf, requestsOf, UnusableModelOutput } from '../../packages/model-client/src/index.ts';
import { vectorFault } from '../../services/core/src/ingest/contract.ts';
import { readModels } from '../../services/core/src/model/policy.ts';
import { CORE_SETTINGS, StartRefused, readEnvironmentFile } from '../../services/core/src/process/names.ts';
import { BASE_VOCABULARY } from '../../services/core/src/catalog/typeContract.ts';
import { recordsPrompt } from '../../services/core/src/ingest/document/records.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { invokedAsScript } from '../script.ts';
import { heldToTheKey } from './withheld.ts';

const REPO = join(import.meta.dirname, '..', '..');

/** What a run is handed: its arguments, where it writes, and the environment it reads, the process's unless a suite gives its own. */
export type Run = {
    readonly argv: readonly string[];
    readonly write: (text: string) => void;
    readonly environment?: Readonly<Record<string, string | undefined>>;
    /** The fetch the client goes through: the global one unless a suite gives its own. */
    readonly fetch?: (input: URL, init: RequestInit) => Promise<Response>;
};

/** The settings, as `check` writes them: each name and its value, the key's presence alone. */
export function describe(settings: ModelSettings): string {
    const lines = [
        `${MODEL_SETTINGS.baseUrl}=${settings.baseUrl}`,
        `${CORE_SETTINGS.modelKeyFile} is set`,
        ...CHAT_PURPOSES.map((purpose) => `${MODEL_SETTINGS[purpose]}=${settings.models[purpose]}`),
        `${MODEL_SETTINGS.embeddingModel}=${settings.embedding.model}`,
        `${MODEL_SETTINGS.embeddingDimensions}=${settings.embedding.dimensions}`,
        ...CHAT_PURPOSES.map((purpose) => `${MODEL_SETTINGS[`${purpose}Fast`]}=${settings.fast.includes(purpose) ? 'on' : 'off'}`),
        `${MODEL_SETTINGS.timeoutMs}=${settings.timeoutMs}`,
        `${MODEL_SETTINGS.embeddingTimeoutMs}=${settings.embeddingTimeoutMs}`,
        `${MODEL_SETTINGS.attempts}=${settings.attempts}`,
        `${MODEL_SETTINGS.cacheBreakpoints}=${settings.cacheBreakpoints ? 'on' : 'off'}`,
        `${MODEL_SETTINGS.gatewayHeaders}=${settings.gatewayHeaders ? 'on' : 'off'}`,
        `${MODEL_SETTINGS.projectHeader}=${settings.headers.project}`,
        `${MODEL_SETTINGS.purposeHeader}=${settings.headers.purpose}`,
        `${MODEL_SETTINGS.idempotencyHeader}=${settings.headers.idempotency}`,
        `${MODEL_SETTINGS.deadlineHeader}=${settings.headers.deadline}`,
    ];
    return `${lines.join('\n')}\n`;
}

/** An invented masked text, as the masker writes one: what a first call sends, and nothing of anyone's. */
export const FIRST_CALL_TEXT = 'What did [PERSON_3f1a9c2e7b4d6a05] agree with [ORGANIZATION_8c2e4a6b0d1f3e57] about the invoice of [AMOUNT_5b7d9f1a3c5e7a90_1]?';

/** The records' prompt of the invented text as a document's one passage, under the base vocabulary, as a third stage writes it. */
const firstRecords = () => recordsPrompt([{
    ordinal: 1, page: 1, text: FIRST_CALL_TEXT, isTable: false, tier3Ns: '5b7d9f1a3c5e7a90', tags: [], erasureKeys: [], pieceKeys: [], lines: [],
}], null, BASE_VOCABULARY).prompt;

/** A call's failure as `first-call` names it: its class and the codes it kept (packages/model-client, outcomes.ts), never an answer's words. */
const failureOf = (error: ModelCallFailure | UnusableModelOutput): string => `${error.name}: ${error.message}`;

/**
 * A call for each chat purpose on its model, sent through the port as the settings send that purpose's calls, then the embeddings':
 * a wrong model shows here, named with its purpose and its setting, never at a first question. A failure does not end the run, each
 * model being a setting of its own; the port may send a purpose's call again, as it sends any. The exit 0 when each answered right.
 */
async function firstCall(settings: ModelSettings, run: Run): Promise<number> {
    const client = new ModelClient({ settings, ...(run.fetch === undefined ? {} : { fetch: run.fetch }) });
    const model = new JsonCompletion(client, lineupOf(settings), requestsOf(settings));
    let failed = false;
    for (const purpose of CHAT_PURPOSES) {
        try {
            const answer = await model.completeJson({ caller: 'FirstCall', purpose, prompt: firstRecords(), model: null, temperature: null, timeoutMs: null });
            // The answer's keys are the answer's words: one that holds a run of the key is never written (ApiKey.appearsIn).
            const keys = answer !== null && typeof answer === 'object' ? Object.keys(answer as object).sort() : [];
            const named = keys.filter((key) => !settings.apiKey.appearsIn(key));
            const withheld = keys.length - named.length;
            run.write(`${purpose}, ${settings.models[purpose]}: a JSON answer of ${keys.length} key(s): ${named.join(', ')}${withheld === 0 ? '' : `, and ${withheld} withheld`}\n`);
        } catch (error) {
            if (!(error instanceof ModelCallFailure) && !(error instanceof UnusableModelOutput)) throw error;
            failed = true;
            run.write(`${purpose}, ${settings.models[purpose]} (${MODEL_SETTINGS[purpose]}): ${failureOf(error)}\n`);
        }
    }
    try {
        const embedded = await client.embeddings({ model: settings.embedding.model, input: [FIRST_CALL_TEXT], dimensions: settings.embedding.dimensions },
            { purpose: 'embedding', project: null });
        const [vector] = embedded.vectors ?? [];
        const fault = Array.isArray(vector) ? vectorFault(vector, EMBEDDING_DIMENSIONS) : 'no vector';
        run.write(`embeddings, ${settings.embedding.model}: ${fault === null ? `a vector of ${EMBEDDING_DIMENSIONS} dimensions` : `refused: ${fault}`}, ${embedded.usage.input} token(s)\n`);
        if (fault !== null) failed = true;
    } catch (error) {
        if (!(error instanceof ModelCallFailure)) throw error;
        failed = true;
        run.write(`embeddings, ${settings.embedding.model} (${MODEL_SETTINGS.embeddingModel}): ${failureOf(error)}\n`);
    }
    return failed ? 1 : 0;
}

export async function main(run: Run): Promise<number> {
    const args = [...run.argv];
    const at = args.indexOf('--settings');
    const file = at >= 0 ? args.splice(at, 2)[1] : join(REPO, '.env');
    if (file === undefined || file === '') {
        run.write('usage: tools/models check|first-call|live [--settings <path>]\n');
        return 64;
    }
    const [command] = args;
    if (command !== 'check' && command !== 'first-call' && command !== 'live') {
        run.write('usage: tools/models check|first-call|live [--settings <path>]\n');
        return 64;
    }
    // A suite hands its own environment and reads no file into the process's; the command reads the file into its own.
    let settings: ModelSettings;
    try {
        if (run.environment === undefined) readEnvironmentFile(file, at >= 0);
        settings = readModels(run.environment ?? process.env, CHAT_PURPOSES);
    } catch (error) {
        if (error instanceof StartRefused) {
            run.write(`refused: ${error.setting} ${error.reason}\n`);
            return 2;
        }
        throw error;
    }
    // Every line written from here holds no run of the key, the settings' own lines among them (withheld.ts).
    const write = heldToTheKey(settings.apiKey, run.write);
    if (command === 'check') {
        write(describe(settings));
        return 0;
    }
    try {
        if (command === 'first-call') return await firstCall(settings, { ...run, write });
        const { runLive } = await import('./live.ts');
        return await runLive(settings, args.slice(1), write);
    } catch (error) {
        if (error instanceof ModelCallFailure) {
            write(`${error.name}: ${error.message}\n`);
            return 1;
        }
        throw error;
    }
}

if (invokedAsScript(import.meta.filename)) {
    process.exitCode = await main({ argv: process.argv.slice(2), write: (text) => { process.stdout.write(text); } });
}
