// A client's metadata document (the Client ID Metadata Document draft, -02): what the authorization server knows of an MCP host,
// fetched at its client_id at every authorization and at no renewal, since a family keeps what it was authorized with. THE CLIENT ID
// is an https URL as the draft has one (3): a path, no user, no fragment, no query (which the draft discourages and no client of ours
// needs), written as a URL writes it, so that the byte-for-byte comparison with the document's own client_id compares the one URL a
// reader of either sees. THE FETCH (the draft, 8.6): https alone; every address the name resolves to checked (addresses.ts), one not
// admitted refusing it; the connection made to an address checked, never to the name resolved again; no redirect followed; at most
// CIMD_MAX_BYTES and CIMD_FETCH_MS in all; served as application/json; the resolver, the connector and the timer a suite's to give.
// THE DOCUMENT: a JSON object whose client_id is the URL it was fetched at, byte for byte; a client_name to show and redirect_uris to
// match, as MCP's authorization asks; a public client's, so no secret and no authentication method but none. No URL in it is followed:
// a public client with PKCE needs none, and the consent page loads nothing remote.

import { lookup } from 'node:dns';
import http from 'node:http';
import { isIP } from 'node:net';
import tls, { type TLSSocket } from 'node:tls';
import { SYSTEM_TIMER, type DeadlineTimer } from '../http/server.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import { APP_MCP_CLIENT_ID_MAX, OAUTH_CLIENT_NAME_MAX, OAUTH_REDIRECT_URI_MAX } from '../schema/index.ts';
import { refusedAddress } from './addresses.ts';
import type { MetadataRefusal } from './refusals.ts';

/** The most bytes of a document read: the draft's recommended 5 kilobytes. Provisional, to be fixed with the final benchmark. */
export const CIMD_MAX_BYTES = 5_000;

/** The longest a fetch takes in all, from the name's resolution to the document's last byte, in milliseconds. Provisional. */
export const CIMD_FETCH_MS = 5_000;

/** The most redirect URIs a document may list. */
export const CIMD_REDIRECT_URIS_MAX = 20;

/**
 * What a client's name may not hold: a control character, C0 or C1 (\p{Cc}), the class of the table's CHECK, client_name !~ '[[:cntrl:]]'
 * (identity-access.ts), which Postgres holds to C0 and C1 whatever the cluster's locale, the line and the paragraph separators in neither:
 * a name the route takes is a row the table holds; http/oauthRoutes.test.ts compares the two at every code point.
 */
export const NOT_IN_A_NAME = /\p{Cc}/u;

/** Every address `hostname` resolves to, IPv4 and IPv6 alike, as the connection would choose among them. */
export type MetadataResolver = (hostname: string) => Promise<readonly string[]>;

/** A TLS connection to `address` itself, its certificate verified for `servername`, which it presents in its SNI. */
export type MetadataConnector = (target: { readonly address: string; readonly port: number; readonly servername: string }) => TLSSocket;

/** The system's resolver: every address, in the order the system gives them. */
export const SYSTEM_RESOLVER: MetadataResolver = (hostname) => new Promise((resolve, reject) => {
    lookup(hostname, { all: true, verbatim: true }, (error, found) => (error === null ? resolve(found.map((a) => a.address)) : reject(error)));
});

/** The platform's TLS to the address, verified for the name against the system's authorities, TLS 1.2 at least, as the public web is. */
export const SYSTEM_CONNECTOR: MetadataConnector = ({ address, port, servername }) => tls.connect({ host: address, port, servername, minVersion: 'TLSv1.2', ALPNProtocols: ['http/1.1'] });


/** A client's metadata, as the authorization server reads it: its id, its name, its redirect URIs. */
export type ClientMetadata = { readonly clientId: string; readonly clientName: string; readonly redirectUris: readonly string[] };

export type MetadataFetched = { readonly ok: true; readonly metadata: ClientMetadata } | { readonly ok: false; readonly reason: MetadataRefusal };

/** Whether `clientId` is a client id the draft allows, as this server reads one: null when it is, else why not. */
export function clientIdProblem(clientId: string): string | null {
    if (clientId.length > APP_MCP_CLIENT_ID_MAX || !/^https:\/\/[!-~]+$/.test(clientId)) return 'not an https URL of printable ASCII';
    let url: URL;
    try {
        url = new URL(clientId);
    } catch {
        return 'not a URL';
    }
    if (url.href !== clientId) return 'not written as a URL writes it';
    if (url.username !== '' || url.password !== '') return 'a user';
    if (url.search !== '' || url.hash !== '') return 'a query or a fragment';
    if (url.pathname === '/') return 'no path';
    return null;
}

const refused = (reason: MetadataRefusal): MetadataFetched => ({ ok: false, reason });

/** Resolves when `signal` aborts. */
const aborted = (signal: AbortSignal): Promise<'timeout'> => new Promise((resolve) => {
    if (signal.aborted) resolve('timeout'); else signal.addEventListener('abort', () => resolve('timeout'), { once: true });
});

/** A document's media type is JSON: application/json, its charset UTF-8 or none named. */
function isJson(contentType: string | undefined): boolean {
    if (contentType === undefined) return false;
    const [type, ...parameters] = contentType.split(';').map((part) => part.trim().toLowerCase());
    return type === 'application/json' && parameters.every((p) => !p.startsWith('charset=') || p === 'charset=utf-8' || p === 'charset="utf-8"');
}

/** The document's GET, on the socket the connector made, read up to CIMD_MAX_BYTES: its bytes, a redirect's target, or why none. */
function got(url: URL, socket: TLSSocket, signal: AbortSignal): Promise<{ readonly bytes: Buffer } | { readonly redirect: string } | MetadataRefusal> {
    return new Promise((resolve) => {
        const request = http.request({
            createConnection: () => socket, method: 'GET', host: url.hostname, path: `${url.pathname}${url.search}`,
            headers: { host: url.host, accept: 'application/json' }, signal,
        }, (response) => {
            const status = response.statusCode ?? 0;
            if (status >= 300 && status < 400) { response.destroy(); resolve({ redirect: response.headers.location ?? '' }); return; }
            if (status !== 200) { response.destroy(); resolve('cimd_status'); return; }
            if (!isJson(response.headers['content-type'])) { response.destroy(); resolve('cimd_media_type'); return; }
            const declared = Number(response.headers['content-length'] ?? NaN);
            if (Number.isFinite(declared) && declared > CIMD_MAX_BYTES) { response.destroy(); resolve('cimd_too_large'); return; }
            const chunks: Buffer[] = [];
            let size = 0;
            response.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > CIMD_MAX_BYTES) { response.destroy(); resolve('cimd_too_large'); return; }
                chunks.push(chunk);
            });
            response.on('end', () => resolve({ bytes: Buffer.concat(chunks) }));
            response.on('error', () => resolve(signal.aborted ? 'cimd_timeout' : 'cimd_unreachable'));
        });
        request.on('error', () => resolve(signal.aborted ? 'cimd_timeout' : 'cimd_unreachable'));
        request.end();
    });
}

/** The document's own rules, read off its JSON: its id the one fetched, a name, redirect URIs, a public client's. */
function documentOf(clientId: string, bytes: Buffer): MetadataFetched {
    let document: unknown;
    try {
        document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return refused('cimd_malformed');
    }
    if (document === null || typeof document !== 'object' || Array.isArray(document)) return refused('cimd_malformed');
    const d = document as Record<string, unknown>;
    if (d.client_id !== clientId) return refused('cimd_client_id_mismatch');
    const name = d.client_name;
    const uris = d.redirect_uris;
    if (typeof name !== 'string' || name.length === 0 || [...name].length > OAUTH_CLIENT_NAME_MAX || NOT_IN_A_NAME.test(name) || holdsUnstorableCharacter(name)) return refused('cimd_document_invalid');
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > CIMD_REDIRECT_URIS_MAX
        || !uris.every((u) => typeof u === 'string' && u.length <= OAUTH_REDIRECT_URI_MAX)) return refused('cimd_document_invalid');
    // A public client's: no secret, and no way of authenticating at the token endpoint but none.
    if ('client_secret' in d || (d.token_endpoint_auth_method !== undefined && d.token_endpoint_auth_method !== 'none')) return refused('cimd_document_invalid');
    return { ok: true, metadata: Object.freeze({ clientId, clientName: name, redirectUris: Object.freeze([...uris as string[]]) }) };
}

export type MetadataFetchOptions = {
    readonly resolver?: MetadataResolver;
    readonly connector?: MetadataConnector;
    /** The bound's timer, the boundary's own kind: setTimeout's unless a suite fires its own. */
    readonly timer?: DeadlineTimer;
};

/** Fetches a client's metadata document, by the rules above: the document, or why it is refused. Never throws for the client's sake. */
export type MetadataFetch = (clientId: string) => Promise<MetadataFetched>;

export function createMetadataFetch(options: MetadataFetchOptions = {}): MetadataFetch {
    const resolver = options.resolver ?? SYSTEM_RESOLVER;
    const connector = options.connector ?? SYSTEM_CONNECTOR;
    const timer = options.timer ?? SYSTEM_TIMER;
    return async (clientId) => {
        if (clientIdProblem(clientId) !== null) return refused('cimd_client_id_invalid');
        const url = new URL(clientId);
        const hostname = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
        const bound = new AbortController();
        const disarm = timer(CIMD_FETCH_MS, () => bound.abort());
        let socket: TLSSocket | null = null;
        try {
            let addresses: readonly string[];
            if (isIP(hostname) !== 0) addresses = [hostname];
            else {
                const resolved = await Promise.race([resolver(hostname).catch(() => [] as string[]), aborted(bound.signal)]);
                if (resolved === 'timeout') return refused('cimd_timeout');
                addresses = resolved;
            }
            if (addresses.length === 0) return refused('cimd_unresolved');
            if (addresses.some((address) => refusedAddress(address) !== null)) return refused('cimd_address_refused');
            socket = connector({ address: addresses[0] as string, port: url.port === '' ? 443 : Number(url.port), servername: hostname });
            const answer = await Promise.race([got(url, socket, bound.signal), aborted(bound.signal)]);
            if (answer === 'timeout' || bound.signal.aborted) return refused('cimd_timeout');
            if (typeof answer === 'string') return refused(answer);
            // No redirect is followed (the draft, 5): the document is the one at the client id, or there is none.
            if ('redirect' in answer) return refused('cimd_redirect');
            return documentOf(clientId, answer.bytes);
        } finally {
            disarm();
            socket?.destroy();
        }
    };
}
