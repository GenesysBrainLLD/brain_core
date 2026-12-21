// The five clients the final proof asks through, each as a person or an agent uses it against a product ./tools/up turned on: the CLI
// (`gb search`, its reply in JSON and its text as the CLI writes it, output.ts inPlace), the TypeScript SDK (its search, and shownText),
// the Python SDK (askPython.py, its own shown_text), the local MCP (`gb mcp serve`, its search tool) and the hosted MCP (the edge's /mcp,
// on a host's token). Each asks on one credential, one question at a time, and gives back what came: the reply, or the refusal's code
// and issue, and the text its reader reads -- the answer's, each value in its tag's place -- which the count reads (count.ts).

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { GenesysBrain, GenesysBrainError, importClientKeyPkcs8, shownText, type TagValue } from '../../packages/sdk/src/index.ts';
import { inPlace } from '../../apps/cli/src/output.ts';
import { GB_ENTRY, type CliHome } from '../clients/testing/world.ts';
import { asked } from '../product/testing/hostToken.ts';
import type { Read } from './count.ts';
import type { ProofQuestion } from './questions.ts';

export const CLIENTS = ['cli', 'ts_sdk', 'python_sdk', 'local_mcp', 'hosted_mcp'] as const;
export type ClientName = (typeof CLIENTS)[number];

/** Where the product answers, as a client is given it: its endpoint, the loopback the bytes go to, its environment, its anchor, its edge. */
export type At = { readonly endpoint: string; readonly connect: string; readonly environment: 'dev'; readonly anchor: unknown; readonly edgeOrigin: string; readonly authority: string };

/** One ask: a question of a project, asked in its Space, the answer wanted in clear, its mark's name marked or not. */
export type Ask = { readonly id: string; readonly question: ProofQuestion; readonly projectId: string; readonly space: string; readonly marked: boolean };

/** What came of an ask: the read text or the refusal, the reply as the client gave it, and how long the ask took. */
export type Answered = { readonly read: Read; readonly reply: unknown; readonly ms: number };

export interface Asker {
    ask(ask: Ask): Promise<Answered>;
    /** The list of Spaces as this client reads it before it asks, each Space beside its project's release of names; or its refusal. */
    spaces?(projectId: string): Promise<unknown>;
    close(): Promise<void>;
}

/** A search's inputs: the question in its Space, an answer in clear, and the mark where one is asked. */
const inputsOf = (ask: Ask) => ({
    question: ask.question.text, spaces: [ask.space], want: 'answer', consent: { mode: 'clear' }, ...(ask.marked ? { clear: [ask.question.mark.name] } : {}),
});

/** A refusal's code and its first issue's, from a problem as any client gives it. */
function refusalOf(problem: unknown): Read['refused'] {
    const p = (problem ?? {}) as { readonly code?: unknown; readonly issues?: ReadonlyArray<{ readonly code?: unknown }> };
    return { code: typeof p.code === 'string' ? p.code : 'unknown', issue: typeof p.issues?.[0]?.code === 'string' ? p.issues[0].code : null };
}

/**
 * What a release found beside an answer, as its reader reads it after the answer: its text, each value in its tag's place, a blank line
 * before it; nothing where none came.
 */
export function partText(reply: unknown): string {
    const part = (reply as { readonly answer?: { readonly releasedPart?: { readonly text?: unknown; readonly values?: readonly TagValue[] } } } | null)?.answer?.releasedPart;
    return typeof part?.text === 'string' ? `\n\n${shownText(part.text, part.values ?? [])}` : '';
}

/** The text an answer member is read as: its text, each value in its tag's place. */
function answerText(reply: unknown): string {
    const answer = (reply as { readonly answer?: { readonly text?: unknown; readonly values?: readonly TagValue[] } } | null)?.answer;
    return typeof answer?.text === 'string' ? shownText(answer.text, answer.values ?? []) : '';
}

/** A key's credentials file, as `gb --admin keys create --out` writes it. */
export function keyFileOf(path: string): { readonly apiKey: string; readonly clientKey: string; readonly projectId: string; readonly appId: string } {
    const lines = new Map(readFileSync(path, 'utf8').split('\n').filter((line) => /^GB_[A-Z_]+=/.test(line)).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const take = (name: string) => lines.get(name) ?? (() => { throw new Error(`${path} holds no ${name}`); })();
    return { apiKey: take('GB_API_KEY'), clientKey: take('GB_CLIENT_KEY'), projectId: take('GB_PROJECT'), appId: take('GB_APP') };
}

/** The CLI, a run a question: `gb search` on the key's file, its JSON reply, and the text as the CLI writes it in text (inPlace). */
export function cliAsker(cli: CliHome, keyFile: string): Asker {
    return {
        async ask(ask) {
            const started = performance.now();
            const inputs = inputsOf(ask);
            const run = await cli.gb(['search', '--file', '-', '--want', 'answer', '--consent', 'clear', '--project', ask.projectId, '--spaces', ask.space, '--format', 'json',
                ...(inputs.clear === undefined ? [] : ['--clear', inputs.clear[0]!])], { stdin: inputs.question, env: { GB_CREDENTIALS: keyFile } });
            const ms = Math.round(performance.now() - started);
            let reply: unknown = null;
            try {
                reply = JSON.parse(run.stdout);
            } catch {
                return { read: { refused: { code: `exit_${String(run.status)}`, issue: null }, text: '' }, reply: { stdout: run.stdout, stderr: run.stderr }, ms };
            }
            if (run.status !== 0) return { read: { refused: refusalOf(reply), text: '' }, reply, ms };
            const shown = inPlace(reply) as { readonly answer?: { readonly text?: unknown } };
            return { read: { refused: null, text: typeof shown.answer?.text === 'string' ? `${shown.answer.text}${partText(shown)}` : '' }, reply, ms };
        },
        async spaces(projectId) {
            const run = await cli.gb(['spaces', 'list', '--project', projectId, '--format', 'json'], { env: { GB_CREDENTIALS: keyFile } });
            return run.status === 0 ? JSON.parse(run.stdout) as unknown : { refused: run.stderr.trim().split('\n').at(-1) ?? `status ${String(run.status)}` };
        },
        close: async () => {},
    };
}

/** The TypeScript SDK on the key of `keyFile`: its search, and the answer read through shownText. */
export async function sdkAsker(at: At, keyFile: string): Promise<Asker> {
    const key = keyFileOf(keyFile);
    const client = new GenesysBrain({
        endpoint: at.endpoint, connect: at.connect, environment: at.environment, anchor: at.anchor as never,
        credential: { kind: 'apiKey', bearer: key.apiKey, clientKey: await importClientKeyPkcs8(key.clientKey) },
    });
    return {
        async ask(ask) {
            const started = performance.now();
            try {
                const reply = await client.search({ projectId: ask.projectId, ...inputsOf(ask) } as never);
                return { read: { refused: null, text: `${answerText(reply)}${partText(reply)}` }, reply, ms: Math.round(performance.now() - started) };
            } catch (error) {
                if (!(error instanceof GenesysBrainError)) throw error;
                const problem = error.toProblem();
                return { read: { refused: refusalOf(problem), text: '' }, reply: problem, ms: Math.round(performance.now() - started) };
            }
        },
        async spaces(projectId) {
            try {
                return await (client as unknown as { listSpaces(input: { projectId: string }): Promise<unknown> }).listSpaces({ projectId });
            } catch (error) {
                if (!(error instanceof GenesysBrainError)) throw error;
                return { refused: refusalOf(error.toProblem()) };
            }
        },
        close: async () => {},
    };
}

/** A process that answers one line with one line, in the order asked: the Python asker and the local MCP. */
function lines(child: ChildProcessWithoutNullStreams): (line: string) => Promise<string> {
    const pending: Array<(line: string) => void> = [];
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-4096); });
    createInterface({ input: child.stdout }).on('line', (line) => pending.shift()?.(line));
    child.on('close', () => { for (const waiting of pending.splice(0)) waiting(JSON.stringify({ ended: stderr })); });
    return (line) => new Promise<string>((resolve) => {
        pending.push(resolve);
        child.stdin.write(`${line}\n`);
    });
}

/** The Python SDK on the key of `keyFile`, one process for all its asks (askPython.py): its call, and the answer read through its own shown_text. */
export function pythonAsker(python: string, at: At, keyFile: string): Asker {
    const key = keyFileOf(keyFile);
    const child = spawn(python, ['-I', '-B', join(import.meta.dirname, 'askPython.py')], { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '', TZ: 'UTC' } });
    const exchange = lines(child);
    child.stdin.write(`${JSON.stringify({ endpoint: at.endpoint, connect: at.connect, environment: at.environment, anchor: at.anchor, apiKey: key.apiKey, clientKey: key.clientKey, projectId: key.projectId })}\n`);
    return {
        async ask(ask) {
            const started = performance.now();
            const out = JSON.parse(await exchange(JSON.stringify({ id: ask.id, inputs: inputsOf(ask) }))) as { readonly reply?: unknown; readonly text?: string; readonly refused?: unknown; readonly ended?: string };
            const ms = Math.round(performance.now() - started);
            if (out.ended !== undefined) throw new Error(`the Python asker ended: ${out.ended}`);
            if (out.refused !== undefined) return { read: { refused: refusalOf(out.refused), text: '' }, reply: out.refused, ms };
            return { read: { refused: null, text: `${out.text ?? ''}${partText(out.reply)}` }, reply: out.reply, ms };
        },
        close: async () => { child.stdin.end(); await new Promise((resolve) => { if (child.exitCode !== null) resolve(null); else child.once('close', resolve); }); },
    };
}

/** An MCP tool call's result as a client reads it: its structured reply, or its refusal's problem where it is an error. */
function toolResult(result: { readonly isError?: boolean; readonly structuredContent?: unknown; readonly content?: ReadonlyArray<{ readonly text?: string }> } | undefined, started: number): Answered {
    const ms = Math.round(performance.now() - started);
    if (result === undefined) return { read: { refused: { code: 'no_result', issue: null }, text: '' }, reply: null, ms };
    if (result.isError === true) {
        let problem: unknown = null;
        try {
            problem = JSON.parse(result.content?.[0]?.text ?? 'null');
        } catch {
            problem = { code: 'unreadable' };
        }
        return { read: { refused: refusalOf(problem), text: '' }, reply: result, ms };
    }
    return { read: { refused: null, text: `${answerText(result.structuredContent)}${partText(result.structuredContent)}` }, reply: result.structuredContent, ms };
}

const TOOL_META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };

/** The local MCP, `gb mcp serve` in `workdir` on the key of `keyFile`, its search tool called once a question, JSON-RPC a line each way. */
export function localMcpAsker(cli: CliHome, keyFile: string, workdir: string): Asker {
    const child = spawn(process.execPath, [GB_ENTRY, 'mcp', 'serve'], { cwd: workdir, env: cli.env({ GB_CREDENTIALS: keyFile }), stdio: ['pipe', 'pipe', 'pipe'] });
    const exchange = lines(child);
    let id = 0;
    return {
        async ask(ask) {
            const started = performance.now();
            id += 1;
            const answer = JSON.parse(await exchange(JSON.stringify({
                jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: TOOL_META, name: 'genesysbrain_search', arguments: { projectId: ask.projectId, ...inputsOf(ask) } },
            }))) as { readonly result?: Parameters<typeof toolResult>[0]; readonly error?: unknown; readonly ended?: string };
            if (answer.ended !== undefined) throw new Error(`the local MCP ended: ${answer.ended}`);
            return toolResult(answer.result, started);
        },
        async spaces(projectId) {
            id += 1;
            return JSON.parse(await exchange(JSON.stringify({
                jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: TOOL_META, name: 'genesysbrain_spaces', arguments: { projectId } },
            }))) as unknown;
        },
        close: async () => { child.stdin.end(); await new Promise((resolve) => { if (child.exitCode !== null) resolve(null); else child.once('close', resolve); }); },
    };
}

/**
 * The hosted MCP at the edge, on a host's token: its search tool called once a question over the edge's TLS. A token past its life, which
 * the edge answers 401, is taken again of `token`, the host authorized anew, and the question asked once more.
 */
export async function hostedMcpAsker(at: At, token: () => Promise<{ readonly resource: string; readonly token: string }>): Promise<Asker> {
    let held = await token();
    let id = 0;
    const call = (ask: Ask) => {
        id += 1;
        return asked(held.resource, {
            method: 'POST', ca: at.authority,
            headers: {
                authorization: `Bearer ${held.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
                'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_search',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: TOOL_META, name: 'genesysbrain_search', arguments: { projectId: ask.projectId, ...inputsOf(ask) } } }),
        });
    };
    return {
        async ask(ask) {
            const started = performance.now();
            let called = await call(ask);
            if (called.status === 401) {
                held = await token();
                called = await call(ask);
            }
            if (called.status !== 200) return { read: { refused: { code: `status_${called.status}`, issue: null }, text: '' }, reply: called.text, ms: Math.round(performance.now() - started) };
            return toolResult((JSON.parse(called.text) as { readonly result?: Parameters<typeof toolResult>[0] }).result, started);
        },
        async spaces(projectId) {
            id += 1;
            const called = await asked(held.resource, {
                method: 'POST', ca: at.authority,
                headers: {
                    authorization: `Bearer ${held.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
                    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_spaces',
                },
                body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: TOOL_META, name: 'genesysbrain_spaces', arguments: { projectId } } }),
            });
            return called.status === 200 ? JSON.parse(called.text) as unknown : { refused: `status_${called.status}` };
        },
        close: async () => {},
    };
}
