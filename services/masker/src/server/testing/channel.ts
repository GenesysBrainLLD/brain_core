// TEST MATERIAL ONLY. The internal channel as the core's side calls it, for the masker's suites: an authority, the masker's certificate, the core's and strangers', and a call on
// node:https. What it returns is what the core would read: a status and a body, or that the connection was refused.

import http from 'node:http';
import https from 'node:https';
import { SERVICE_IDENTITY } from '../../../../../packages/masker-wire/src/index.ts';
import { keyPem, testIdentity, type TestIdentity } from '../../../../../packages/masker-wire/src/testing/certificates.ts';

export type Pki = {
    readonly authority: TestIdentity;
    readonly masker: TestIdentity;
    readonly core: TestIdentity;
};

export function testPki(): Pki {
    const authority = testIdentity({ commonName: 'TEST channel authority' });
    return {
        authority,
        masker: testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: authority, dnsName: SERVICE_IDENTITY.masker }),
        core: testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: authority }),
    };
}

/** The TLS material of the masker's listener. */
export const listenerTls = (pki: Pki) => ({ key: keyPem(pki.masker), cert: pki.masker.certificate, ca: pki.authority.certificate });

export type CallOptions = {
    readonly path: string;
    /** The client's certificate: the core's unless a suite gives another, or none. */
    readonly as?: TestIdentity | null;
    readonly method?: string;
    readonly body?: string | Buffer;
    readonly headers?: Readonly<Record<string, string>>;
    readonly maxVersion?: 'TLSv1.2' | 'TLSv1.3';
    readonly agent?: https.Agent;
};

export type Answer =
    | { readonly refused: false; readonly status: number; readonly body: string; readonly headers: http.IncomingHttpHeaders }
    | { readonly refused: true; readonly error: string };

/** One call: its answer, or how the connection failed. A failure of the client's own -- a handshake, a reset -- answers `refused`. */
export function callMasker(pki: Pki, port: number, options: CallOptions): Promise<Answer> {
    return new Promise((resolve) => {
        const as = options.as === undefined ? pki.core : options.as;
        const request = https.request({
            host: '127.0.0.1', port, path: options.path, method: options.method ?? 'POST', servername: SERVICE_IDENTITY.masker, ca: pki.authority.certificate,
            ...(as === null ? {} : { cert: as.certificate, key: keyPem(as) }),
            ...(options.maxVersion === undefined ? {} : { maxVersion: options.maxVersion }),
            agent: options.agent ?? false,
            headers: { 'content-type': 'application/json', ...options.headers },
        }, (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('end', () => resolve({ refused: false, status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: response.headers }));
            response.on('error', (error) => resolve({ refused: true, error: (error as NodeJS.ErrnoException).code ?? error.message }));
        });
        request.on('error', (error) => resolve({ refused: true, error: (error as NodeJS.ErrnoException).code ?? error.message }));
        if (options.body === undefined) request.end();
        else request.end(options.body);
    });
}

export type { TestIdentity };
