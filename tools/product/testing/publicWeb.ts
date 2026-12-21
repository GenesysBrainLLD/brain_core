// TEST MATERIAL ONLY. Preloaded by the lesson of the product's processes into each of them, in place of the public web, where the one thing
// the product asks for is a hosted MCP's client document: the host's name resolves to a global address, as a public host's does, and the
// TLS connection to that address lands on the suite's server of documents (services/core/src/oauth/testing/metadataServer.ts), on the
// loopback, its TEST authority's certificate verified. Any other name and any other address go as they would.

import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import tls from 'node:tls';

/** What the preload reads of the environment: the host, the address it resolves to, the server's port and its authority. */
export const PUBLIC_WEB = 'GB_TEST_PUBLIC_WEB';
export type PublicWeb = { readonly host: string; readonly address: string; readonly port: number; readonly authority: string };

const given = process.env[PUBLIC_WEB];
if (given !== undefined) {
    const web = JSON.parse(given) as PublicWeb;
    const { lookup } = dns;
    const { connect } = tls;
    dns.lookup = ((name: string, options: unknown, callback: (...answer: unknown[]) => void) => (name === web.host
        ? callback(null, [{ address: web.address, family: 4 }]) : lookup(name, options as never, callback as never))) as typeof lookup;
    tls.connect = ((options: tls.ConnectionOptions, ...rest: never[]) => (options.host === web.address
        ? connect({ ...options, host: '127.0.0.1', port: web.port, ca: web.authority }) : connect(options, ...rest))) as typeof connect;
    syncBuiltinESMExports();
}
