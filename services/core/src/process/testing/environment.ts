// TEST MATERIAL ONLY. An environment the core's two processes start on, for their suites: every setting each reads, its files in a folder of
// the suite's, the certificates and keys made by the call; a mark in every value that can hold one, so that a suite which looks for it in
// what a process writes finds any value that came out. Nothing it names is reached unless a suite stands there.

import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { certify, mintTestAnchor } from '../../../../../packages/anchor/src/testing/testAnchor.ts';
import { SERVICE_IDENTITY } from '../../../../../packages/masker-wire/src/index.ts';
import { testAuthority, type TestAuthority } from '../../../../../packages/masker-wire/src/testing/certificates.ts';
import { MODEL_SETTINGS } from '../../../../../packages/model-client/src/index.ts';
import { EVERY_MODEL } from '../../../../../packages/model-client/src/testing/models.ts';
import { CORE_SETTINGS, IDENTITY_SETTINGS } from '../names.ts';

export type TestEnvironment = {
    readonly environment: Readonly<Record<string, string>>;
    /** What every value that can hold it holds: in no line, on no stream. */
    readonly mark: string;
    /** The channel's authority: what issues another service's identity. */
    readonly authority: TestAuthority;
    /** A file of the folder, written for its owner alone unless told: its path. */
    readonly file: (name: string, text: string, mode?: number) => string;
};

/** The environment, in `folder`, which the suite makes and removes. */
export function testEnvironment(folder: string, databaseUrl = 'postgresql://svc_core:MARK@127.0.0.1:1/MARK'): TestEnvironment {
    const mark = `mark${randomBytes(6).toString('hex')}`;
    const own = join(folder, mark);
    mkdirSync(own, { mode: 0o700 });
    const file = (name: string, text: string, mode = 0o600) => {
        const path = join(own, name);
        writeFileSync(path, text, { mode });
        return path;
    };
    const authority = testAuthority();
    const core = authority.issue(SERVICE_IDENTITY.core);
    const now = Math.floor(Date.now() / 1000);
    const certificate = certify(mintTestAnchor().principal, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: now - 60, exp: now + 3_600 });
    const at = (path: string) => `https://issuer.${mark}.example${path}`;
    const environment: Record<string, string> = {
        [CORE_SETTINGS.databaseUrlFile]: file('database-url', `${databaseUrl.replaceAll('MARK', mark)}\n`),
        [CORE_SETTINGS.poolSize]: '4',
        [CORE_SETTINGS.tlsCertFile]: file('core.pem', core.cert, 0o644),
        [CORE_SETTINGS.tlsKeyFile]: file('core.key', core.key),
        [CORE_SETTINGS.tlsCaFile]: file('ca.pem', authority.ca, 0o644),
        [CORE_SETTINGS.maskerOrigin]: `https://masker.${mark}.example:4443`,
        [CORE_SETTINGS.ownerKeyFile]: file('owner-key', `${mark}${randomBytes(32).toString('base64url')}\n`),
        [CORE_SETTINGS.publicHost]: '127.0.0.1',
        [CORE_SETTINGS.publicPort]: '0',
        [CORE_SETTINGS.internalHost]: '127.0.0.1',
        [CORE_SETTINGS.internalPort]: '0',
        [CORE_SETTINGS.publicOrigins]: `https://api.${mark}.example, https://eu.${mark}.example`,
        [CORE_SETTINGS.maskerCertificatesFile]: file('masker-certificates.json', JSON.stringify({ certificates: [certificate] }), 0o644),
        [CORE_SETTINGS.ticketKeyFile]: file('ticket-key', `${mark}${randomBytes(32).toString('base64url')}\n`),
        [CORE_SETTINGS.authorizationIssuer]: `https://api.${mark}.example`,
        [CORE_SETTINGS.authorizationResource]: `https://edge.${mark}.example/mcp`,
        [CORE_SETTINGS.identityClientSecretFile]: file('identity-client-secret', `TEST${mark}\n`),
        [CORE_SETTINGS.identityAuthorizationUri]: at('/authorize'),
        [CORE_SETTINGS.identityUserStateUriTemplate]: at('/users/{subject}'),
        [IDENTITY_SETTINGS.issuer]: at(''),
        [IDENTITY_SETTINGS.audience]: mark,
        [IDENTITY_SETTINGS.jwksUri]: at('/keys'),
        [IDENTITY_SETTINGS.algorithms]: 'ES256',
        [IDENTITY_SETTINGS.introspectionUri]: at('/introspect'),
        [IDENTITY_SETTINGS.tokenUri]: at('/token'),
        [IDENTITY_SETTINGS.endSessionsUriTemplate]: at('/users/{subject}/logout'),
        [IDENTITY_SETTINGS.clientId]: mark,
        ...EVERY_MODEL,
        [MODEL_SETTINGS.extraction]: `${mark}-model`,
        [MODEL_SETTINGS.baseUrl]: `https://models.${mark}.example/v1`,
        [CORE_SETTINGS.modelKeyFile]: file('models-key', `TEST-${mark}\n`),
    };
    return { environment, mark, authority, file };
}
