// TEST MATERIAL ONLY. The MCP hosts a suite's authorization server meets: an HTTPS server on the loopback, its certificate a TEST
// authority's for the hosts' names, serving each client's metadata document as the suite writes it -- and anything else a suite
// asks of a path: a redirect, a slow answer, too many bytes --; and the resolver and the connector the fetch is handed
// (services/core/src/oauth/clientMetadata.ts), so that a name resolves to the addresses the suite says and the connection,
// made to the address checked, lands on this server, the address it was asked for recorded. Every request the server reads is
// recorded, by its path.

import type { ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import tls from 'node:tls';
import { keyPem, testIdentity } from '../../../../../packages/masker-wire/src/testing/certificates.ts';
import type { MetadataConnector, MetadataResolver } from '../clientMetadata.ts';

/** The hosts a suite's documents live on, each a name of the TEST authority's certificate. */
export const HOST = 'mcp-host.suite.example';
export const OTHER_HOST = 'other-host.suite.example';

/** A global address a suite's names resolve to, one refusedAddress admits (addresses.ts): the server answers it on the loopback. */
export const GLOBAL_ADDRESS = '93.184.215.14';

/** What the server answers at a path: a document, or a step of the suite's own. */
export type Served = { readonly document: unknown } | { readonly answer: (response: ServerResponse) => void };

export type MetadataWorld = {
    /** The documents and answers, by path; a suite sets them. */
    readonly paths: Map<string, Served>;
    /** What each name resolves to; a name of none resolves to nothing. */
    readonly names: Map<string, readonly string[]>;
    /** Every path the server was asked, in order. */
    readonly asked: string[];
    /** Every address the fetch connected to, in order, and every name it resolved. */
    readonly connectedTo: string[];
    readonly resolved: string[];
    readonly resolver: MetadataResolver;
    readonly connector: MetadataConnector;
    /** The server's port on the loopback, and its TEST authority: what reaches it from another process than the suite's. */
    readonly port: number;
    readonly authority: string;
    /** The client id of a path on HOST. */
    clientId(path: string): string;
    close(): Promise<void>;
};

/** A document a client of `clientId` serves: its name and its redirect URIs. */
export function clientDocument(clientId: string, redirectUris: readonly string[], extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { client_id: clientId, client_name: 'TEST host', redirect_uris: redirectUris, grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none', ...extra };
}

export async function metadataWorld(): Promise<MetadataWorld> {
    const authority = testIdentity({ commonName: 'TEST metadata authority' });
    const leaf = (dnsName: string) => testIdentity({ commonName: dnsName, issuer: authority, dnsName });
    const identities = new Map([HOST, OTHER_HOST].map((name) => [name, leaf(name)]));
    const paths = new Map<string, Served>();
    const names = new Map<string, readonly string[]>([[HOST, [GLOBAL_ADDRESS]], [OTHER_HOST, [GLOBAL_ADDRESS]]]);
    const asked: string[] = [];
    const connectedTo: string[] = [];
    const resolved: string[] = [];
    const first = identities.get(HOST)!;
    const server: Server = createServer({
        key: keyPem(first), cert: first.certificate,
        SNICallback: (name, done) => {
            const identity = identities.get(name) ?? first;
            done(null, tls.createSecureContext({ key: keyPem(identity), cert: identity.certificate }));
        },
    }, (request, response) => {
        asked.push(request.url ?? '');
        const served = paths.get(request.url ?? '');
        if (served === undefined) {
            response.writeHead(404, { 'content-type': 'application/json' });
            response.end('{}');
            return;
        }
        if ('answer' in served) {
            served.answer(response);
            return;
        }
        const body = JSON.stringify(served.document);
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) });
        response.end(body);
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const port = (server.address() as AddressInfo).port;
    return {
        paths, names, asked, connectedTo, resolved,
        resolver: async (hostname) => {
            resolved.push(hostname);
            return names.get(hostname) ?? [];
        },
        connector: ({ address, servername }) => {
            connectedTo.push(address);
            return tls.connect({ host: '127.0.0.1', port, servername, ca: authority.certificate, minVersion: 'TLSv1.2', ALPNProtocols: ['http/1.1'] });
        },
        port, authority: authority.certificate,
        clientId: (path) => `https://${HOST}${path}`,
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
    };
}
