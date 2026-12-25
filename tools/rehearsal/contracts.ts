// What an answer of a door's is held to before it counts as the installation's: the schema its operation, its command's output or its tool
// declares (packages/sdk/src/generated.ts and generatedCommands.ts, packages/surface/emitted/mcp.json), a refusal a problem of the form the
// surface gives one, its code the operation's own, with the status and the action the table of problems gives it. An answer that holds
// neither reached nothing.

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { resolverOf, validate, type Json as SchemaJson } from '../../packages/surface/src/jsonSchema.ts';
import { CLI_COMMANDS, OPERATIONS, PROBLEMS, SCHEMAS, redactJson, type ClientOperation, type ClientResponse } from '../../packages/sdk/src/index.ts';

export const REPO = join(import.meta.dirname, '../..');

export type Json = Readonly<Record<string, unknown>>;
export const asJson = (value: unknown): Json => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
export const listOf = (value: unknown): readonly Json[] => (Array.isArray(value) ? value.map(asJson) : []);
export const texts = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** A file a program keeps for itself, read back: one that is no JSON is said by its name, never by the parser's words, which quote a piece of what it holds. */
export function keptJson<T>(path: string): T {
    const text = readFileSync(path, 'utf8');
    try {
        return JSON.parse(text) as T;
    } catch {
        throw new Error(`${basename(path)}, which the program keeps for itself, is no JSON: it is not read`);
    }
}

/** A document this checkout's surface emits, as it emits it. */
export const emitted = (name: string): Json => JSON.parse(readFileSync(join(REPO, 'packages/surface/emitted', name), 'utf8')) as Json;

/** Both MCP servers' tools as the MCP view declares them: each tool's server, its operations, whether it only reads, and its output's schema. */
export const MCP_VIEW = emitted('mcp.json').tools as ReadonlyArray<{
    readonly name: string; readonly server: 'local' | 'hosted'; readonly operations: ReadonlyArray<{ readonly operationId: string }>; readonly annotations: { readonly readOnlyHint: boolean }; readonly outputSchema: SchemaJson;
}>;

const components = resolverOf({ components: { schemas: SCHEMAS } } as unknown as SchemaJson);
const EDGE = emitted('openapi-edge-served.json');

/** The schema a success of `response` is read by: an encrypted answer's is its plaintext's. */
const readBy = (response: ClientResponse): SchemaJson | null => (response.reply?.plaintext ?? response.schema) as SchemaJson | null;

const operationOf = (id: string): ClientOperation | undefined => (OPERATIONS as unknown as Readonly<Record<string, ClientOperation>>)[id];
const responsesOf = (id: string): readonly ClientResponse[] => operationOf(id)?.responses ?? [];

/**
 * An answer as its schema reads it: a secret the text it stands for, where the client hands back its wrapper; and a history read in clear
 * without the values its rendering puts beside each message (packages/client/src/rendering.ts), which its strict schema declares none of.
 */
function asDeclared(operation: string, value: unknown): unknown {
    const held = redactJson(value);
    if (operation !== 'readHistory') return held;
    const page = asJson(held);
    return { ...page, data: listOf(page.data).map(({ values: _values, ...message }) => message) };
}

/** Whether `value` is an answer one of `responses` declares, an answer with no body where it declares none. */
const holdsOne = (operation: string, value: unknown, responses: readonly ClientResponse[]): boolean => responses.map(readBy).some((schema) => (schema === null
    ? value === null || value === undefined : validate(asDeclared(operation, value) as SchemaJson, schema, components).length === 0));

/** Whether `value` is a success `operation` declares, as an SDK hands it back. */
export const isReplyOf = (operation: string, value: unknown): boolean => holdsOne(operation, value, responsesOf(operation));

/** A job's id, as the operation that reads one takes it. */
const JOB = OPERATIONS.getJob.inputs.find((input) => input.name === 'jobId')?.schema as SchemaJson;

/**
 * Whether `value` is a document's ingest as the SDKs' helper gives it back, and the CLI prints it, which no operation declares: a page at
 * least, each with the job ingestMemory answered it, under the name its language gives one.
 */
export function isDocumentOf(value: unknown, job: 'jobId' | 'job_id' = 'jobId'): boolean {
    const pages = listOf(asJson(value).pages);
    return pages.length > 0 && pages.every((page) => validate(page[job] as SchemaJson, JOB, components).length === 0);
}

/** Whether `printed` is an output `command` declares: its projection, or its operation's answer, which is nothing where that has no body. */
export function isOutputOf(command: string, printed: unknown): boolean {
    const view = CLI_COMMANDS.find((c) => c.command === command);
    if (view === undefined) return true;
    return view.outputs.some((output) => (output.kind === 'projection' ? validate(printed as SchemaJson, output.stdout as SchemaJson, resolverOf(output.stdout as SchemaJson)).length === 0
        : holdsOne(view.operationId, printed, responsesOf(view.operationId).filter((r) => r.status === output.status))));
}

/**
 * Whether `structured` is what the tool `name` of `server` answers: of the output schema its server lists, which a host holds it to, and to
 * the member what its operation declares, as an answer at every other door is. The schema alone takes what a later release may add
 * (packages/surface/src/opened.ts), and so would take of this one what it declares nowhere.
 */
export function isResultOf(name: string, server: 'local' | 'hosted', structured: unknown): boolean {
    const tool = MCP_VIEW.find((t) => t.name === name && t.server === server);
    return tool !== undefined && validate(structured as SchemaJson, tool.outputSchema, resolverOf(tool.outputSchema)).length === 0
        && tool.operations.some(({ operationId }) => (server === 'local' ? isReplyOf(operationId, structured) : isEdgeAnswerOf(operationId, structured, /^2\d\d$/)));
}

/** Whether `body` is what the edge declares it answers `operation` with at a status `at` takes. */
function isEdgeAnswerOf(operation: string, body: unknown, at: RegExp): boolean {
    for (const methods of Object.values(asJson(EDGE.paths))) {
        for (const declared of Object.values(asJson(methods))) {
            if (asJson(declared).operationId !== operation) continue;
            const answered = Object.entries(asJson(asJson(declared).responses)).find(([status]) => at.test(status))?.[1];
            const schema = asJson(asJson(asJson(answered).content)['application/json']).schema;
            return schema !== undefined && validate(body as SchemaJson, schema as SchemaJson, resolverOf(EDGE as SchemaJson)).length === 0;
        }
    }
    return false;
}

/** Whether `body` is what the edge declares it answers `operation` with, its 200's. */
export const isEdgeReplyOf = (operation: string, body: unknown): boolean => isEdgeAnswerOf(operation, body, /^200$/);

/**
 * Whether `problem` is a refusal the installation answered: a problem of the surface's form, its status and its action those of its code,
 * and its code one `operations` declare, where they are the core's. The hosted MCP's tools say no status (`told` false).
 */
export function isRefusalOf(problem: Json, operations: readonly string[] = [], told = true): boolean {
    const entry = (PROBLEMS as Readonly<Record<string, { readonly status: number; readonly action: string }>>)[String(problem.code)];
    const known = operations.map(operationOf).filter((o) => o !== undefined);
    return entry !== undefined && (told ? problem.status === entry.status : problem.status === undefined) && problem.action === entry.action
        && (known.length === 0 || known.some((o) => o.errors.includes(String(problem.code))));
}
