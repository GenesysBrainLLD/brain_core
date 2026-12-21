// The final proof's relays, its own, on this machine's loopback: one where the product's calls to the models' provider leave the machine,
// one before the core's public port, where the clients' requests reach it. Each forwards every request whole to its own upstream, its
// answer whole back, and records what crossed it, each exchange a record: what a request held, its body as text, and its answer's status.
// TO NO OTHER SERVER: a request whose target is no path of the upstream, one that names a host among them, is answered 400 and sent
// nowhere. NEVER A HEADER: the provider's key travels in one, so no record holds one; a record holding a run of the credential its request
// carried is refused, its bodies and its query left out and its refusal said; and a credential the product mints or is sent in a JSON
// body, a form or a query -- a key, a session, a host's token -- is written [REDACTED] in the record, never kept; a page of HTML is kept
// as it came. NEVER A RELEASE'S OPENING: the masker's random value is checked in memory and a mark stands in its place (ReleaseOpenings).

import { request as httpRequest, createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { holdsRun } from '../../packages/model-client/src/settings.ts';
import { RELEASE_OPENING_BYTES } from '../../services/masker/src/model/release.ts';

/**
 * What crossed a relay once: the request's method, path and body, and its answer's status and, where the relay keeps it, its body. Less
 * where `refused` says why: its bodies and its query left out, where the record would have held a run of the request's credential; its
 * target too, the path empty, where the relay sent the request nowhere and answered 400 itself.
 */
export type Exchange = {
    readonly at: string;
    readonly method: string;
    readonly path: string;
    readonly status: number;
    readonly request: string;
    readonly response: string | null;
    readonly ms: number;
    readonly refused?: string;
    /**
     * Of a release -- one message, its text opened by a line of the masker's random value's form --, its opening as the relay checked it
     * in memory: whether it stands once in the whole body, and whether no earlier release held it; never the value.
     */
    readonly opening?: { readonly once: boolean; readonly unique: boolean };
};

/** A release's opening as the masker writes it: its random bytes in base64url, the one message's first line (services/masker/src/model/release.ts). */
export const OPENING_CHARACTERS = Math.ceil(RELEASE_OPENING_BYTES * 4 / 3);
const OPENING = new RegExp(`^[A-Za-z0-9_-]{${OPENING_CHARACTERS}}(?=\n)`, 'u');
/** What a record holds in an opening's place. */
export const OPENING_KEPT = '[OPENING]';

/**
 * The openings of the releases a relay saw, held in this process's memory alone, never in a record: each release's checked where it
 * stands and against every earlier one, its body recorded with the opening replaced. What the core holds is searched for them before
 * the process ends (run.ts, checkProtections).
 */
export class ReleaseOpenings {
    readonly #seen = new Set<string>();
    get seen(): ReadonlySet<string> { return this.#seen; }
    /** A request's body as a record keeps it, and its opening's check where it is a release's. */
    take(body: string): { readonly body: string; readonly opening?: Exchange['opening'] } {
        let sent: { readonly messages?: ReadonlyArray<{ readonly content?: unknown }> };
        try {
            sent = JSON.parse(body) as typeof sent;
        } catch {
            return { body };
        }
        const content = sent.messages?.length === 1 ? sent.messages[0]?.content : undefined;
        const opened = typeof content === 'string' ? OPENING.exec(content)?.[0] : undefined;
        if (opened === undefined) return { body };
        const unique = !this.#seen.has(opened);
        this.#seen.add(opened);
        const once = body.split(opened).length === 2;
        return { body: body.replaceAll(opened, OPENING_KEPT), opening: { once, unique } };
    }
}

/** The members of a JSON body and the fields of a form that carry a credential: their values never kept in a record. */
const CREDENTIAL_MEMBERS = new Set(['apikey', 'bearer', 'access_token', 'refresh_token', 'id_token', 'token', 'secret', 'client_secret', 'password', 'providertoken']);
const CREDENTIAL_FIELDS = new Set(['code', 'code_verifier', 'consent_token', 'refresh_token', 'access_token', 'client_secret', 'password', 'token']);

/** A JSON value with each credential's member [REDACTED], and whether one was. */
function redactedValue(value: unknown, said: { found: boolean }): unknown {
    if (Array.isArray(value)) return value.map((item) => redactedValue(item, said));
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([name, item]) => {
        if (CREDENTIAL_MEMBERS.has(name.toLowerCase()) && typeof item === 'string') {
            said.found = true;
            return [name, '[REDACTED]'];
        }
        return [name, redactedValue(item, said)];
    }));
}

/** A form's field's name decoded, or as it came where it decodes to none. */
function fieldName(name: string): string {
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
}

/** A body or a query as the record keeps it: a credential the product mints or is sent [REDACTED], the rest as it came. */
export function withoutCredentials(text: string): string {
    try {
        const said = { found: false };
        const value = redactedValue(JSON.parse(text) as unknown, said);
        return said.found ? JSON.stringify(value) : text;
    } catch {
        if (!/^[\w.~%+-]+=/u.test(text)) return text;
        return text.split('&').map((pair) => {
            const [name = '', ...rest] = pair.split('=');
            return rest.length > 0 && CREDENTIAL_FIELDS.has(fieldName(name)) ? `${name}=[REDACTED]` : pair;
        }).join('&');
    }
}

/** The headers a hop owns, never forwarded: each side of the relay makes its own. */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'content-length']);

/** A body as its content's encoding wrote it, decoded for the record alone: what the relay forwards stays the bytes that came. */
function decoded(body: Buffer, encoding: string | readonly string[] | undefined): Buffer {
    const coding = String(encoding ?? '').trim().toLowerCase();
    try {
        return coding === 'gzip' ? gunzipSync(body) : coding === 'br' ? brotliDecompressSync(body) : coding === 'deflate' ? inflateSync(body) : body;
    } catch {
        return body;
    }
}

const bodyOf = (stream: IncomingMessage): Promise<Buffer> => new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
});

/**
 * A request's target at the upstream: the scheme, the host and the port the upstream's alone, the path and the query the target's. Null
 * where the target is no path: `*`, a whole address, or one whose second character is a slash or a backslash, after which a URL reads a
 * host. The slash that ends the host is written here, so that nothing of the target's can be read as part of it.
 */
function addressAt(upstream: URL, target: string): URL | null {
    const path = /^\/(?![/\\])(.*)$/su.exec(target)?.[1];
    return path === undefined ? null : new URL(`${upstream.origin}/${path}`);
}

/**
 * A relay on the loopback to `upstream`, a base address whose path its own repeats: what the product is given in its place is `url`. Each
 * exchange is handed to `record`, the answer's body kept where `keep` says so, a credential in a body [REDACTED]; one that holds a run of
 * the credential its request's authorization carried (packages/model-client, holdsRun) is recorded with no body, and why.
 */
export async function recordingRelay(options: {
    readonly upstream: string;
    readonly keep: 'requests' | 'both';
    readonly record: (exchange: Exchange) => void;
    /** Where the releases' openings are checked and held, the provider's relay's: none recorded. */
    readonly openings?: ReleaseOpenings;
}): Promise<{ readonly url: string; close(): Promise<void> }> {
    const upstream = new URL(options.upstream);
    const send = upstream.protocol === 'https:' ? httpsRequest : httpRequest;
    const server = createServer({ requestTimeout: 0, headersTimeout: 120_000 }, (request: IncomingMessage, response: ServerResponse) => {
        const started = performance.now();
        void (async () => {
            const forwarded = addressAt(upstream, request.url ?? '/');
            if (forwarded === null) {
                response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
                response.end('This relay sends a request to its own upstream alone: ask for a path of it, opened by one slash.\n');
                options.record({
                    at: new Date().toISOString(), method: request.method ?? '', path: '', status: 400, request: '', response: null, ms: Math.round(performance.now() - started),
                    refused: 'a target that is no path of the upstream',
                });
                return;
            }
            const body = await bodyOf(request);
            const headers: Record<string, string | string[]> = {};
            for (const [name, value] of Object.entries(request.headers)) if (value !== undefined && !HOP.has(name)) headers[name] = value;
            const answer = await new Promise<{ status: number; headers: Record<string, string | string[]>; body: Buffer }>((resolve) => {
                const out = send(forwarded, { method: request.method, headers: { ...headers, 'content-length': String(body.length) } }, (reply) => {
                    void bodyOf(reply).then((replied) => {
                        const kept: Record<string, string | string[]> = {};
                        for (const [name, value] of Object.entries(reply.headers)) if (value !== undefined && !HOP.has(name)) kept[name] = value;
                        resolve({ status: reply.statusCode ?? 502, headers: kept, body: replied });
                    }, () => resolve({ status: 502, headers: {}, body: Buffer.alloc(0) }));
                });
                out.on('error', () => resolve({ status: 502, headers: {}, body: Buffer.alloc(0) }));
                out.end(body);
            });
            response.writeHead(answer.status, { ...answer.headers, 'content-length': String(answer.body.length) });
            response.end(answer.body);
            const query = forwarded.search === '' ? '' : `?${withoutCredentials(forwarded.search.slice(1))}`;
            const taken = options.openings?.take(body.toString('utf8')) ?? { body: body.toString('utf8') };
            const exchange: Exchange = {
                at: new Date().toISOString(), method: request.method ?? '', path: forwarded.pathname + query, status: answer.status, request: withoutCredentials(taken.body),
                response: options.keep === 'both' ? withoutCredentials(decoded(answer.body, answer.headers['content-encoding']).toString('utf8')) : null, ms: Math.round(performance.now() - started),
                ...(taken.opening === undefined ? {} : { opening: taken.opening }),
            };
            const credential = /^\S+\s+(\S+)$/.exec(request.headers.authorization ?? '')?.[1];
            if (credential !== undefined && holdsRun(credential, JSON.stringify(exchange))) {
                options.record({ ...exchange, path: forwarded.pathname, request: '', response: null, refused: 'a run of its request\'s credential' });
                return;
            }
            options.record(exchange);
        })().catch((error: unknown) => {
            if (!response.headersSent) response.writeHead(502);
            response.end();
            process.stderr.write(`relay: ${(error as Error).message}\n`);
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as { port: number };
    return {
        url: `http://127.0.0.1:${port}${upstream.pathname === '/' ? '' : upstream.pathname.replace(/\/$/, '')}`,
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
    };
}
