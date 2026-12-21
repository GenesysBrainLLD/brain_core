// The rehearsal's counter (deploy/rehearsal): a relay an installation sets at its model's addresses while a rehearsal runs, one path a
// caller, so that each is seen to pass. It starts closed and one run opens it, once: a counter started again sends nothing on until a run
// opens that one, so that no restart and no second replica spends a cap again. Open, it sends each call on as it came, the credential's
// header among it, which nothing here reads, while the run reads its counts, each reading good for LEASE_MS; and refuses, before it leaves,
// a call past a cap and every one after a call that failed, known by its status before its body: a 400, which the model client reads as a
// refusal that lasts, so that no stage is put off and calls later. Its counts and its opening are on a second port, its pod's loopback
// alone. A line a call on its output, never a header, a body, a key or a word of the provider's that the model client does not act on. It
// runs on the core's image, its one file mounted where the repository has it, beside the packages it reads an answer with.

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { ANSWER_LIMIT_BYTES, ApiKey, DEFAULTS, ModelCallFailure, ModelClient, failureOfAnswer, surfaceUrl, systemCodeOf } from '../../packages/model-client/src/index.ts';

/** What a call is counted as: a chat completion is a model call, the release's among them; an embeddings request a vector request. */
export type CounterKind = 'model' | 'vectors';

/** Who calls through the counter, each by the first segment of its path: the core's models, the masker's, and the masker's release. */
export const CALLERS = ['core', 'masker', 'release'] as const;
export type Caller = (typeof CALLERS)[number];

export type CounterCaps = { readonly model: number; readonly vectors: number };

/** Why a call is refused before it leaves: no run has the counter open; its run stopped reading it; a cap; a call that failed; a path of no model. */
export const REFUSALS = ['closed', 'unread', 'cap', 'stopped', 'no_model_path'] as const;
export type RefusedWhy = (typeof REFUSALS)[number];

/** A call that did not answer the product: its status, null where none came, and why, in the model client's words, the system's or the counter's. */
export type CounterFailure = { readonly kind: CounterKind; readonly caller: Caller; readonly status: number | null; readonly why: string };

/** What the counter has seen since it started, and whose it is: a reading. */
export type Counts = {
    /** This counter's own id, made at its start: another id is another counter, or this one started again. */
    readonly counter: string;
    readonly started: string;
    readonly run: string | null;
    readonly state: 'closed' | 'open' | 'ended';
    readonly caps: CounterCaps;
    /** The calls sent on, each kind's, each caller's and each format's; and those of them whose answer has not come yet. */
    readonly model: number;
    readonly vectors: number;
    readonly callers: Readonly<Record<Caller, number>>;
    readonly byFormat: Readonly<Record<string, number>>;
    readonly pending: number;
    readonly refused: Readonly<Record<RefusedWhy, number>>;
    readonly failed: readonly CounterFailure[];
};

export type CounterOptions = {
    /** Each caller's base address at its provider, as the installation's own setting names it. */
    readonly upstream: Readonly<Record<Caller, string>>;
    /** The most the installation lets any run spend; the run's own caps hold where they are lower. */
    readonly caps: CounterCaps;
    /** The certificate chain and key the relay serves, PEM; null serves plain HTTP, which the product admits on the loopback alone. */
    readonly tls: { readonly cert: string; readonly key: string } | null;
    readonly host: string;
    readonly port: number;
    readonly controlHost: string;
    readonly controlPort: number;
    readonly log?: (line: string) => void;
    /** Milliseconds that only go forward: the lease's clock. */
    readonly now?: () => number;
};

export type Counter = { readonly port: number; readonly controlPort: number; counts(): Counts; close(): Promise<void> };

/** How long a reading by its run keeps an open counter sending calls on: five of the run's readings (counting.ts), so that one lost stops nothing. */
export const LEASE_MS = 15_000;

/** The headers that are the connection's, never passed on, and the encodings asked of the provider, its answer passed on as it came. */
const HOP = new Set(['host', 'connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authorization', 'proxy-connection', 'content-length', 'accept-encoding', 'expect']);
const ANSWER_DROPPED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-encoding', 'content-length']);

/** The model client's paths, under each caller's segment: what each is counted as. */
const PATHS: Readonly<Record<string, CounterKind>> = Object.freeze({ 'v1/chat/completions': 'model', 'v1/embeddings': 'vectors' });

/** A call as its path names it, its caller and what it is, or null for any other path, which the counter refuses. */
export function callOf(path: string): { readonly caller: Caller; readonly kind: CounterKind; readonly path: string } | null {
    const [, segment, rest = ''] = /^\/([a-z]+)\/(.+)$/.exec(path) ?? [];
    const caller = CALLERS.find((c) => c === segment);
    const kind = Object.hasOwn(PATHS, rest) ? PATHS[rest] : undefined;
    return caller === undefined || kind === undefined ? null : { caller, kind, path: rest };
}

/** A request's body as far as the counter reads it, a call's of the product's client or the run's own: each member looked for, none trusted. */
type Asked = {
    readonly model?: unknown; readonly input?: unknown; readonly response_format?: { readonly json_schema?: { readonly name?: unknown } };
    readonly run?: unknown; readonly caps?: { readonly [kind in CounterKind]?: unknown };
} | null;

function parsed(body: Buffer | null): Asked {
    try {
        return JSON.parse(String(body)) as Asked;
    } catch {
        return null;
    }
}

/** A name the product gives in its own call, its model's or its format's: an identifier, or null. */
const named = (value: unknown): string | null => (typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(value) ? value : null);

/** The client's settings the counter reads an answer under: none is sent anywhere. A key of no characters is in every text, so that no code of the provider's is kept. */
const READER = Object.freeze({ ...DEFAULTS, apiKey: new ApiKey(''), attempts: 1 });

/** A failure as the counter says it: its outcome, and its code only where the model client acts on it, any other the provider's own words. */
const whyOf = (failure: ModelCallFailure): string => [failure.outcome, failure.code].filter((word) => word !== null).join(' ');

/** Why the product gets nothing of an answer, as its own client reads it, whatever the status: null where it reads one. */
async function unusable(kind: CounterKind, asked: Asked, status: number, bytes: Buffer | null): Promise<string | null> {
    if (bytes === null) return 'retry past_its_bound';
    const client = new ModelClient({ settings: READER, fetch: async () => new Response(new Uint8Array(bytes), { status }) });
    const options = { purpose: 'rehearsal', project: null };
    try {
        const { model, input } = asked as { readonly model: string; readonly input: readonly string[] };
        if (kind === 'model') await client.chat({ model, messages: [] }, options);
        else if ((await client.embeddings({ model, input, dimensions: 1 }, options)).vectors === null) return 'retry not_a_vector_each';
        return null;
    } catch (failure) {
        return failure instanceof ModelCallFailure ? whyOf(failure) : 'a call of another form';
    }
}

/** A refusal in the shape of the provider's error object, its code the counter's. */
const SAID: Readonly<Record<RefusedWhy, string>> = Object.freeze({
    closed: 'No rehearsal has this counter open: nothing is sent on.', unread: 'The rehearsal does not read its counter: nothing is sent on.',
    cap: "The rehearsal's cap on calls is reached.", stopped: 'A call failed: the rehearsal calls no more.', no_model_path: "Not a path of the product's model calls.",
});
const refusal = (why: RefusedWhy): string => JSON.stringify({ error: { message: SAID[why], type: 'invalid_request_error', code: `rehearsal_${why}` } });

/** The bytes of a body, or null past the bound the model client holds an answer to: the product gives none on a call. */
async function bytesOf(body: AsyncIterable<Uint8Array> | null): Promise<Buffer | null> {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of body ?? []) {
        size += chunk.length;
        if (size > ANSWER_LIMIT_BYTES) return null;
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function listening(server: Server, host: string, port: number): Promise<number> {
    await once(server.listen(port, host), 'listening');
    return (server.address() as AddressInfo).port;
}

const closed = (server: Server): Promise<void> => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });

const answer = (response: ServerResponse, status: number, body: string): void => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
};

/** A cap as a setting or a run gives one: a whole number of calls, one at the least. */
export const isCap = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/** The counter, started closed: the relay's port, its control's, what it has counted, and its stop. */
export async function startCounter(options: CounterOptions): Promise<Counter> {
    const log = options.log ?? ((line: string) => { process.stdout.write(`${line}\n`); });
    const now = options.now ?? (() => performance.now());
    const at = () => new Date().toISOString();
    const [counter, started] = [randomUUID(), at()];
    let caps = options.caps;
    let run: string | null = null;
    let state: Counts['state'] = 'closed';
    let readAt = 0;
    let pending = 0;
    const spent = { model: 0, vectors: 0 };
    const callers = Object.fromEntries(CALLERS.map((c) => [c, 0])) as Record<Caller, number>;
    const refused = Object.fromEntries(REFUSALS.map((why) => [why, 0])) as Record<RefusedWhy, number>;
    const failed: CounterFailure[] = [];
    const byFormat = new Map<string, number>();
    const counts = (): Counts => ({
        counter, started, run, state, caps, ...spent, callers: { ...callers }, byFormat: Object.fromEntries(byFormat), pending, refused: { ...refused }, failed: [...failed],
    });
    const line = (fields: Readonly<Record<string, unknown>>) => log(JSON.stringify({ at: at(), ...fields, spent: { ...spent } }));

    /** Why a call of a kind may not leave now, or null. */
    const held = (kind: CounterKind): RefusedWhy | null => (failed.length > 0 ? 'stopped'
        : state !== 'open' ? 'closed' : now() - readAt > LEASE_MS ? 'unread' : spent[kind] >= caps[kind] ? 'cap' : null);

    const relay = async (request: IncomingMessage, response: ServerResponse) => {
        const call = request.method === 'POST' ? callOf(String(request.url)) : null;
        const body = await bytesOf(request);
        if (call === null || body === null) {
            refused.no_model_path += 1;
            line({ refused: 'no_model_path', status: 404 });
            answer(response, 404, refusal('no_model_path'));
            return;
        }
        const { caller, kind } = call;
        const asked = parsed(body);
        const told = { caller, kind, model: named(asked?.model), format: named(asked?.response_format?.json_schema?.name) };
        const why = held(kind);
        if (why !== null) {
            refused[why] += 1;
            line({ ...told, refused: why, status: 400 });
            answer(response, 400, refusal(why));
            return;
        }
        spent[kind] += 1;
        callers[caller] += 1;
        if (told.format !== null) byFormat.set(told.format, (byFormat.get(told.format) ?? 0) + 1);
        pending += 1;
        // The call lives as long as its caller waits: the product's own budget ends both.
        const left = new AbortController();
        response.on('close', () => left.abort());
        const begun = performance.now();
        // Its failure, one of the counter's as soon as it is known, in its body's words once that came.
        const its = { kind, caller, status: null as number | null, why: '' };
        const fail = (why: string) => {
            if (its.why === '') failed.push(its);
            its.why = why;
        };
        try {
            const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !HOP.has(name))) as Record<string, string>;
            const upstream = await fetch(surfaceUrl(options.upstream[caller], call.path), { method: 'POST', headers, body, redirect: 'manual', signal: left.signal });
            its.status = upstream.status;
            if (!upstream.ok) fail(whyOf(failureOfAnswer(upstream.status, null, null, '', READER.apiKey)));
            const bytes = await bytesOf(upstream.body);
            const none = await unusable(kind, asked, upstream.status, bytes);
            if (none !== null) fail(none);
            response.writeHead(upstream.status, Object.fromEntries([...upstream.headers].filter(([name]) => !ANSWER_DROPPED.has(name))));
            response.end(bytes);
        } catch (e) {
            fail(left.signal.aborted ? 'caller_left' : systemCodeOf((e as { cause?: { code?: unknown } }).cause?.code) ?? 'unreachable');
            answer(response, 502, JSON.stringify({ error: { message: 'The provider did not answer.', type: 'server_error', code: 'rehearsal_unanswered' } }));
        }
        pending -= 1;
        line({ ...told, status: its.status, ms: Math.round(performance.now() - begun), failed: its.why || undefined });
    };

    /** The run's side: its opening, once in a counter's life; its readings, which keep it open; its end. */
    const control = async (request: IncomingMessage, response: ServerResponse) => {
        const url = new URL(String(request.url), 'http://counter.invalid');
        const route = `${String(request.method)} ${url.pathname}`;
        const reading = () => answer(response, 200, JSON.stringify(counts()));
        const refuse = (status: number, why: string) => answer(response, status, JSON.stringify({ refused: why }));
        if (route === 'GET /counts') {
            if (url.searchParams.get('run') === run) readAt = now();
            reading();
            return;
        }
        const asked = parsed(await bytesOf(request));
        if (route === 'POST /open') {
            const its = asked?.caps;
            if (typeof asked?.run !== 'string' || !/^[a-z0-9-]{1,64}$/.test(asked.run) || !isCap(its?.model) || !isCap(its?.vectors)) refuse(400, 'a run and its two caps are required');
            else if (state !== 'closed') refuse(409, 'a run opened this counter before: start the counter again');
            else {
                [run, state, readAt] = [asked.run, 'open', now()];
                caps = { model: Math.min(options.caps.model, its.model), vectors: Math.min(options.caps.vectors, its.vectors) };
                line({ state, run, caps });
                reading();
            }
        } else if (route === 'POST /end') {
            if (run === null || asked?.run !== run) refuse(409, "another run's counter, or no run's");
            else {
                state = 'ended';
                line({ state, run });
                reading();
            }
        } else refuse(404, 'the counter answers GET /counts, POST /open and POST /end');
    };

    const serving = (handler: (request: IncomingMessage, response: ServerResponse) => Promise<void>) => (request: IncomingMessage, response: ServerResponse) => {
        handler(request, response).catch(() => response.destroy());
    };
    const server = options.tls === null ? createHttpServer(serving(relay)) : createHttpsServer({ cert: options.tls.cert, key: options.tls.key }, serving(relay));
    // A caller's idle connection is the caller's to close: one the counter closed as a call came on it would lose that call.
    server.keepAliveTimeout = 0;
    const controlServer = createHttpServer(serving(control));
    const port = await listening(server, options.host, options.port);
    const controlPort = await listening(controlServer, options.controlHost, options.controlPort);
    line({ state, caps, upstream: Object.fromEntries(CALLERS.map((c) => [c, new URL(options.upstream[c]).origin])) });
    return { port, controlPort, counts, close: async () => { await Promise.all([closed(server), closed(controlServer)]); } };
}

/** The counter's settings, each read from its pod's environment (deploy/rehearsal/counter.yaml). */
export const COUNTER_SETTINGS = Object.freeze({
    upstream: 'GENESYSBRAIN_COUNTER_UPSTREAM', releaseUpstream: 'GENESYSBRAIN_COUNTER_RELEASE_UPSTREAM',
    capModel: 'GENESYSBRAIN_COUNTER_CAP_MODEL', capVectors: 'GENESYSBRAIN_COUNTER_CAP_VECTORS',
    cert: 'GENESYSBRAIN_COUNTER_TLS_CERT_FILE', key: 'GENESYSBRAIN_COUNTER_TLS_KEY_FILE',
    port: 'GENESYSBRAIN_COUNTER_PORT', controlPort: 'GENESYSBRAIN_COUNTER_CONTROL_PORT',
});

/** The counter its settings name, started: what its pod runs. A setting it cannot read refuses its start, by the setting's name alone. */
export async function counterFromEnvironment(env: NodeJS.ProcessEnv): Promise<Counter> {
    const S = COUNTER_SETTINGS;
    const given = (name: string, what: string): string => {
        const value = env[name] ?? '';
        if (value === '') throw new Error(`${name}: ${what} is required`);
        return value;
    };
    const whole = (name: string, what: string, holds: (n: number) => boolean): number => {
        const value = given(name, what);
        if (!/^[0-9]+$/.test(value) || !holds(Number(value))) throw new Error(`${name}: ${what} is required`);
        return Number(value);
    };
    const address = (name: string): string => {
        const what = "the provider's https base address, with no user and no query,";
        const value = given(name, what);
        const url = URL.canParse(value) ? new URL(value) : null;
        const reached = url !== null && (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'));
        if (!reached || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') throw new Error(`${name}: ${what} is required`);
        return url.href;
    };
    const cap = (name: string) => whole(name, 'a whole number of calls, one at the least,', isCap);
    const port = (name: string) => whole(name, 'a port', (n) => n > 0 && n < 65_536);
    const upstream = address(S.upstream);
    return startCounter({
        upstream: { core: upstream, masker: upstream, release: (env[S.releaseUpstream] ?? '') === '' ? upstream : address(S.releaseUpstream) },
        caps: { model: cap(S.capModel), vectors: cap(S.capVectors) },
        tls: { cert: readFileSync(given(S.cert, 'a certificate file'), 'utf8'), key: readFileSync(given(S.key, 'a key file'), 'utf8') },
        host: '0.0.0.0', port: port(S.port), controlHost: '127.0.0.1', controlPort: port(S.controlPort),
    });
}
